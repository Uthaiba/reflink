// Only an explicitly armed, open form can send. Persist no unlock material.
export function monitorQueuedReferral(host, ticket, send, pause) {
  let stopped = false;
  let running = false;
  let timer;
  let delay = 5000;
  function resume() {
    if (host.document?.visibilityState === "visible") check();
  }
  function current() {
    if (stopped || Date.now() >= ticket.expiresAt) return false;
    try { return host.localStorage.getItem(ticket.slot) === ticket.raw; }
    catch { return false; }
  }
  function stop() {
    stopped = true;
    host.clearTimeout(timer);
    host.document?.removeEventListener("visibilitychange", resume);
    host.removeEventListener("online", check);
    host.removeEventListener("storage", check);
    host.removeEventListener("pageshow", check);
  }
  async function check() {
    if (stopped || running) return;
    host.clearTimeout(timer);
    if (!current()) {
      stop();
      pause();
      return;
    }
    if (host.navigator.onLine === false) {
      timer = host.setTimeout(check, 15000);
      return;
    }
    running = true;
    // Never automatically replay a write with an uncertain outcome.
    // Only a failed connectivity check before submission can retry.
    let retry = false;
    try { retry = await send(current) === "retry"; }
    catch { if (!stopped) pause(); }
    finally {
      running = false;
      if (!stopped && retry) {
        timer = host.setTimeout(check, delay);
        delay = Math.min(60000, delay * 2);
      }
      else stop();
    }
  }
  host.document?.addEventListener("visibilitychange", resume);
  host.addEventListener("online", check);
  host.addEventListener("storage", check);
  host.addEventListener("pageshow", check);
  timer = host.setTimeout(check, 0);
  return stop;
}

export function checkQueuedAccount(ticket, user, profile) {
  if (!ticket.owner || !ticket.facility || user?.id !== ticket.owner ||
      profile?.id !== ticket.owner || profile.facility_id !== ticket.facility ||
      profile.role !== "phc_staff") {
    throw new Error("Sending stopped. Check your PHC account and facility before retrying.");
  }
}

// Only for the profile read that precedes any submission.
export function transientProfileFailure(status) {
  return [0, 408, 502, 503, 504].includes(status);
}
