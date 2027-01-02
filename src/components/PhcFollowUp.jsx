import "./continuity-panel.css";
import { registerClinicalDraft } from "../lib/clinicalDraftNavigation.js";
import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase.js";

export default function PhcFollowUp({ referralId, dischargedAt }) {
  const [history, setHistory] = useState(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const operation = useRef(null);
  const saving = useRef(false);
  const dirty = useRef(false);
  const [reload, setReload] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => registerClinicalDraft(window, () => dirty.current || saving.current), []);
  useEffect(() => {
    let active = true;
    setFailed(false);
    async function read() {
      try {
        const {data,error} = await supabase.rpc("phc_follow_up_history", {p_referral:referralId});
        if (!active) return;
        if (error || !Array.isArray(data)) throw Error();
        setHistory(data);
      } catch {
        if (active) setFailed(true);
      }
    }
    read();
    return () => { active = false; };
  }, [referralId,reload]);

  async function save(event) {
    event.preventDefault();
    if (saving.current) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const encounter = new Date(fields.get("time"));
    if (!Number.isFinite(encounter.getTime()) || encounter > new Date() ||
        (dischargedAt && encounter < new Date(dischargedAt))) {
      setMessage("Choose an encounter time after discharge and no later than now. Check the year.");
      form.elements.namedItem("time").focus();
      return;
    }
    if (!fields.get("outcome").trim()) {
      setMessage("Record the outcome of this contact.");
      form.elements.namedItem("outcome").focus();
      return;
    }
    const payload = { p_referral: referralId, p_kind: fields.get("kind"),
      p_encounter: encounter.toISOString(), p_outcome: fields.get("outcome").trim(),
      p_next: fields.get("next").trim() };
    const signature = JSON.stringify(payload);
    if (operation.current?.signature !== signature) operation.current = { signature, id: crypto.randomUUID() };
    saving.current = true;
    setBusy(true);
    try {
      const {data,error} = await supabase.rpc("phc_follow_up_history", {...payload,p_operation:operation.current.id});
      if (error || !Array.isArray(data) || !data.some(row =>
        row.kind === payload.p_kind && Date.parse(row.encounter_at) === encounter.getTime() &&
        row.outcome === payload.p_outcome && (row.next_action ?? "") === payload.p_next
      )) throw Error();
      dirty.current = false;
      setHistory(data); form.reset(); operation.current = null;
      setMessage("Follow-up entry saved.");
    } catch { setMessage("Save could not be confirmed. Retry the same entry."); }
    finally { saving.current = false; setBusy(false); }
  }

  return <section className="continuity-panel" aria-label="PHC follow-up"><h3>PHC follow-up</h3><p role="status">{message}</p>
    {failed ? <div><p role="alert">Follow-up history is unavailable.</p>
      <button type="button" className="secondary-button" onClick={()=>setReload(value=>value+1)}>Retry history</button></div> :
      !history && <p>Checking PHC follow-up history…</p>}
    {history && <><p>{history.some(row => row.kind === "performed") ? "Follow-up performed" :
      history.length ? "Contact attempted · No completed encounter recorded" : "No completed encounter recorded"}</p>
      {history[0]?.next_action && <p className="contact-action"><strong>Latest next action</strong> {history[0].next_action}</p>}
      <ul>{history.map((row,index) => <li key={index}>{new Date(row.encounter_at).toLocaleString()} · {row.kind === "performed" ? "Encounter performed" : "Contact attempted"} · {row.outcome}{row.next_action && <p>Next action: {row.next_action}</p>}</li>)}</ul>
      <form onChange={()=>{dirty.current=true;}} onSubmit={save}><fieldset disabled={busy}><legend>Record PHC contact</legend>
        <label>Contact result<select name="kind" defaultValue="" required><option value="" disabled>Select result</option><option value="attempted">Contact attempted</option><option value="performed">Encounter performed</option></select></label>
        <label>Encounter or attempt time<input type="datetime-local" name="time" required /></label>
        <label>Outcome<textarea name="outcome" required maxLength={2000} /></label>
        <label>Next action (optional)<textarea name="next" placeholder="Include timing and who will follow up" maxLength={2000} /></label>
        <button type="submit">Save follow-up entry</button>
      </fieldset></form></>}
  </section>;
}
