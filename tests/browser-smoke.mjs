// Synthetic-only browser checks. No hosted API, account or patient records.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { createServer, preview } from "vite";
import { inspectBuildAssets } from "../scripts/check-build-assets.mjs";

execFileSync(process.execPath, [process.env.npm_execpath, "run", "build"], { stdio: "pipe", env: { ...process.env,
  VITE_SUPABASE_URL: "https://reflink-synthetic.invalid", VITE_SUPABASE_ANON_KEY: "synthetic-public-client",
  VITE_PWA_ENABLED: "true",
} });
const buildAssets = inspectBuildAssets();
assert.ok(buildAssets.budgetPassed, "HTML entry-script budget exceeded");
const production = await preview({ preview: { host: "127.0.0.1", port: 4179, strictPort: true } });
const harness = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1" /></head><body><div id="root"></div><script type="module">
import React from 'react';
import { createRoot } from 'react-dom/client';
import AggregateChart from '/src/components/dashboards/AggregateChart.jsx';
import '/src/aggregate-reporting.css';
const dataset = {title:'Synthetic facility activity', columns:['facility_label','referral_count','completed_count'],rows:[{facility_label:'Synthetic facility A',referral_count:12,completed_count:8},{facility_label:'Synthetic facility B',referral_count:null,completed_count:null}]};
createRoot(document.getElementById('root')).render(React.createElement(AggregateChart,{dataset}));
</script></body></html>`;
const mobileHarness = harness.slice(0, harness.indexOf("import AggregateChart")) + `
import HospitalFeedback from '/src/components/HospitalFeedback.jsx';
import PhcFollowUp from '/src/components/PhcFollowUp.jsx';
import '/src/index.css';
import '/src/App.css';
import '/src/reflink-theme-professional.css';
import '/src/reflink-clinical-accessibility.css';
createRoot(document.getElementById('root')).render(React.createElement('main', {},
  React.createElement(HospitalFeedback, {referral:{id:'synthetic',status:'discharged'},onComplete:()=>{}}),
  React.createElement(PhcFollowUp, {referralId:'synthetic'})));
</script></body></html>`;
const adminHarness = harness.slice(0,harness.indexOf("import AggregateChart")) + `
import AdminDashboard from '/src/components/dashboards/AdminDashboard.jsx';
import '/src/index.css';
import '/src/App.css';
import '/src/reflink-theme-professional.css';
import '/src/admin-dashboard-modern.css';
import '/src/reflink-clinical-accessibility.css';
import '/src/referral-print.css';
import '/src/reflink-logo.css';
import '/src/workspace-ui.css';
import '/src/clinical-layout.css';
createRoot(document.getElementById('root')).render(React.createElement('div',{className:'app-v24'},
  React.createElement(AdminDashboard,{profile:{id:'admin-fixture',role:'administrator'}})));
</script></body></html>`;
const reportHarness = mobileHarness.slice(0,mobileHarness.indexOf("createRoot(document")) + `
import PublicHealthIntelligence from '/src/components/dashboards/PublicHealthIntelligence.jsx';
import {supabase} from '/src/lib/supabase.js';
import '/src/clinical-layout.css';
supabase.auth.getUser = async () => ({data:{user:{id:"synthetic"}}});
createRoot(document.getElementById('root')).render(React.createElement('main',{className:'app-v24'},React.createElement(PublicHealthIntelligence)));
</script></body></html>`;
const development = await createServer({ define: {
  'import.meta.env.VITE_ATOMIC_INVESTIGATIONS_ENABLED': JSON.stringify('true'),
  'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://reflink-synthetic.invalid'),
  'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('synthetic-public-client'),
}, server: { host: "127.0.0.1", port: 4180, strictPort: true }, plugins: [{ name: "synthetic-browser-harness", configureServer(server) {
  server.middlewares.use("/__admin-scope", async (_request,response)=>{
    response.setHeader("Content-Type","text/html");
    response.end(await server.transformIndexHtml("/__admin-scope",adminHarness));
  });
  server.middlewares.use("/__monthly", async (_request,response)=>{
    response.setHeader("Content-Type","text/html");
    response.end(await server.transformIndexHtml("/__monthly",reportHarness));
  });
  server.middlewares.use("/__mobile-continuity", async (_request, response) => {
    response.setHeader("Content-Type", "text/html");
    response.end(await server.transformIndexHtml("/__mobile-continuity", mobileHarness));
  });
  server.middlewares.use("/__synthetic-chart", async (_request, response) => {
    response.setHeader("Content-Type", "text/html");
    response.end(await server.transformIndexHtml("/__synthetic-chart", harness));
  });
} }] });
let browser;
try {
  await development.listen();
  browser = await chromium.launch({ headless: true, ...(process.env.REFLINK_CHROMIUM_PATH ? { executablePath: process.env.REFLINK_CHROMIUM_PATH } : {}) });
  const context = await browser.newContext();
  await context.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
  const page = await context.newPage();
  await page.goto("http://127.0.0.1:4179/");
  await page.waitForFunction(() => document.getElementById("root")?.textContent.includes("REFLINK"));
  const selector = page.getByRole("combobox", {name:/Language|Harshe/});
  assert.deepEqual(await selector.locator("option").allTextContents(), ["English", "Hausa"]);
  await selector.selectOption("ha");
  await page.getByRole("button", {name:"Shiga", exact:true}).waitFor();
  await page.reload();
  assert.equal(await selector.inputValue(), "ha");
  await selector.selectOption("en");
  await page.getByRole("button", {name:"Sign In", exact:true}).first().waitFor();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller != null);
  const cachedPaths = await page.evaluate(async () => {
    const keys = [];
    for (const name of await caches.keys()) for (const request of await (await caches.open(name)).keys()) keys.push(new URL(request.url).pathname);
    return keys;
  });
  assert.ok(cachedPaths.includes("/index.html"));
  for (const asset of ["/reflink-logo.png", "/reflink-symbol.png"]) assert.ok(cachedPaths.includes(asset), asset);
  assert.ok(cachedPaths.every((path) => path === "/index.html" || path === "/manifest.webmanifest" || ["/reflink-icon.svg", "/reflink-logo.png", "/reflink-symbol.png"].includes(path) || /^\/assets\/[^/]+\.(js|css)$/.test(path)));
  for (const asset of buildAssets.assets) assert.ok(cachedPaths.includes(asset), `Offline cache missing ${asset}`);
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => document.getElementById("root")?.textContent.includes("REFLINK"));
  assert.ok((await page.locator("body").textContent()).includes("Connection unavailable"));
  // Evaluate route modules without rendering them or accessing any clinical data.
  // Their dependencies must be available after a fresh offline reload.
  for (const routeAsset of buildAssets.routeAssets) {
    await page.evaluate(async path => { await import(path); }, routeAsset);
  }
  console.log("browser_offline_static_shell_and_cache_boundary_and_lazy_routes: passed");
  await context.setOffline(false);
  await page.goto("http://127.0.0.1:4180/__synthetic-chart");
  await page.getByRole("heading", { name: "Synthetic facility activity visualization" }).waitFor();
  for (const width of [320, 375, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Chart overflow at ${width}px`);
    assert.ok((await page.locator(".aggregate-bars").textContent()).includes("Withheld / unavailable"));
  }
  await page.getByLabel("Count indicator").focus();
  await page.keyboard.press("ArrowDown");
  assert.equal(await page.getByLabel("Count indicator").inputValue(), "completed_count");
  assert.ok((await page.locator(".aggregate-bars").textContent()).includes("8"));
  console.log("browser_aggregate_chart_keyboard_suppression_and_responsive_layout: passed");
  await page.route("https://reflink-synthetic.invalid/**", route => route.fulfill({json: []}));
  await page.goto("http://127.0.0.1:4180/__mobile-continuity");
  await page.getByRole("button", {name: /send final feedback/i}).waitFor();
  await page.getByRole("button", {name: /save follow-up entry/i}).waitFor();
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({width, height: 844});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Continuity form overflow at ${width}px`);
    assert.ok(await page.locator(".continuity-panel fieldset label").evaluateAll(labels =>
      labels.length > 0 && labels.every(label => getComputedStyle(label).display === "grid")));
  }
  console.log("browser_continuity_form_responsive_layout: passed");

  // Simulate a committed handoff followed by a failed read and a lost PHC response.
  let handoff;
  let sendAttempts = 0;
  let feedbackReads = 0;
  await page.route("**/rest/v1/rpc/submit_counter_referral", route => {
    if (++sendAttempts === 1) return route.fulfill({status:400,json:{message:"Synthetic send interruption"}});
    assert.equal(handoff, undefined);
    handoff = route.request().postDataJSON();
    return route.fulfill({json:[{referral_status:"completed",completed_at:"2025-01-01T12:00:00Z"}]});
  });
  await page.route("**/rest/v1/counter_referrals?**", route => {
    if (!handoff) return route.fulfill({json:[]});
    if (++feedbackReads === 1) return route.fulfill({status:400,json:{message:"Synthetic interruption"}});
    return route.fulfill({json:[{final_diagnosis:handoff.p_final_diagnosis,outcome:handoff.p_outcome,
      treatment_provided:handoff.p_treatment_provided,follow_up_instructions:handoff.p_follow_up_instructions,
      referred_further_to:handoff.p_referred_further_to,created_at:"2025-01-01T12:00:00Z"}]});
  });
  const hospital = page.getByRole("region",{name:"Final hospital feedback"});
  await hospital.getByLabel("Final diagnosis").fill("Synthetic diagnosis");
  await hospital.locator("select").selectOption("referred_further");
  await hospital.getByLabel("Referred to").fill("Synthetic destination");
  await hospital.getByLabel("Treatment provided").fill("Synthetic care");
  await hospital.getByLabel("Follow-up instructions").fill("Synthetic follow-up plan");
  await hospital.getByRole("button",{name:/send final feedback/i}).click();
  await hospital.getByRole("button",{name:"Check for saved feedback"}).click();
  await hospital.getByText(/No saved feedback found/).waitFor();
  assert.equal(await hospital.locator('[name="plan"]').inputValue(),"Synthetic follow-up plan");
  await hospital.getByRole("button",{name:/send final feedback/i}).click();
  await hospital.getByText("Final hospital feedback sent.").waitFor();
  assert.equal(sendAttempts,2);
  await hospital.getByRole("button",{name:"Check feedback again"}).click();
  await hospital.getByText("Synthetic follow-up plan",{exact:true}).waitFor();
  await hospital.getByText("Synthetic destination",{exact:true}).waitFor();
  assert.equal(await hospital.locator("form").count(),0);

  const contact = page.getByRole("region",{name:"PHC follow-up"});
  const operations = [];
  await page.route("**/rest/v1/rpc/phc_follow_up_history", route => {
    const fields = route.request().postDataJSON();
    operations.push(fields.p_operation);
    if (operations.length === 1) return route.fulfill({status:400,json:{message:"Synthetic interruption"}});
    return route.fulfill({json:[{kind:fields.p_kind,encounter_at:fields.p_encounter,outcome:fields.p_outcome,next_action:fields.p_next}]});
  });
  await contact.locator("select").selectOption("attempted");
  await contact.locator("input").fill("2025-01-02T12:00");
  await contact.locator('[name="outcome"]').fill("Synthetic attempt");
  await contact.locator('[name="next"]').fill("Synthetic next step");
  await contact.getByRole("button",{name:"Save follow-up entry"}).click();
  await contact.getByText(/Save could not be confirmed/).waitFor();
  await contact.getByRole("button",{name:"Save follow-up entry"}).click();
  await contact.locator(".contact-action").getByText("Latest next action").waitFor();
  assert.equal(operations.length,2);
  assert.ok(operations[0] && operations[0] === operations[1]);
  assert.match(await contact.innerText(), /No completed encounter recorded/);
  await contact.locator("select").selectOption("performed");
  await contact.locator("input").fill("2025-01-03T12:00");
  await contact.locator('[name="outcome"]').fill("Synthetic completed contact");
  await contact.getByRole("button",{name:"Save follow-up entry"}).click();
  await contact.getByText("Follow-up performed",{exact:true}).waitFor();
  assert.notEqual(operations[1],operations[2]);
  await page.unroute("**/rest/v1/rpc/phc_follow_up_history");
  await page.unroute("**/rest/v1/counter_referrals?**");
  await page.unroute("**/rest/v1/rpc/submit_counter_referral");
  console.log("browser_continuity_handoff_read_recovery_and_contact_retry: passed");

  const adminPage=await context.newPage();
  adminPage.setDefaultTimeout(8000);
  let failLoad=false;
  await adminPage.route("**/rest/v1/**",route=>failLoad && route.request().url().includes("/referrals?")
    ? route.fulfill({status:403,json:{message:"Synthetic load failure"}}) : route.fulfill({json:[]}));
  await adminPage.goto("http://127.0.0.1:4180/__admin-scope");
  const scope=adminPage.locator(".admin-scope-note");
  await scope.getByText(/No referrals are visible/).waitFor();
  assert.equal(await adminPage.locator(".admin-executive-strip,.admin-bar-chart").count(),0);
  for(const width of [320,390,768,1366]){
    await adminPage.setViewportSize({width,height:800});
    assert.ok(await adminPage.locator(".admin-modern-topbar").evaluate(bar=>{
      const box=bar.getBoundingClientRect();
      return [...bar.querySelectorAll("input,select,button")].every(control=>{
        const b=control.getBoundingClientRect();
        return b.width>0 && b.top>=box.top-1 && b.bottom<=box.bottom+1 && b.left>=-1 && b.right<=innerWidth+1;
      });
    }),"Admin toolbar at "+width);
  }
  failLoad=true;
  await adminPage.getByTitle("Refresh dashboard").click();
  await scope.getByText(/Unable to load referrals/).waitFor();
  await adminPage.close();
  console.log("browser_admin_scoped_dashboard: passed");

  const reportPage=await context.newPage();
  reportPage.setDefaultTimeout(8000);
  let role="phc_staff", count=20, requests=0;
  await reportPage.route("**/rest/v1/profiles?**",r=>r.fulfill({json:{role}}));
  await reportPage.route("**/rest/v1/rpc/**",r=>{
    requests++;
    const rpc=r.request().url().split("/").pop();
    const date=r.request().postDataJSON().p_start_date;
    const row={referral_count:date==="2026-10-01"?2:count,small_cell_suppressed:false,
      acknowledged_count:12,acknowledged_count_suppressed:false,arrival_confirmed_count:9,arrival_count_suppressed:false,
      assessment_completed_count:8,assessment_count_suppressed:false,referral_completed_count:6,
      completion_count_suppressed:false,chronology_anomaly_count:0,chronology_anomaly_suppressed:false};
    const path={sending_facility_type:"PHC",receiving_facility_type:"Hospital",small_cell_suppressed:false};
    return r.fulfill({json:rpc==="get_admin_referral_volume"?[row]:rpc==="get_admin_referral_pathway_summary"?
      [{...path,referral_count:15},{...path,receiving_facility_type:"Clinic",referral_count:5},
       {...path,receiving_facility_type:"Hidden",referral_count:3}]:[]});
  });
  await reportPage.goto("http://127.0.0.1:4180/__monthly");
  await reportPage.locator("#rphi-month").fill("2026-12");
  const generate=reportPage.getByRole("button",{name:"Generate report"});
  await generate.click();
  await reportPage.getByText(/Authorized reporting access is required/).waitFor();
  assert.equal(requests,0);
  role="administrator";
  await generate.click();
  const charts=reportPage.locator(".report-figures");
  await charts.locator("svg").waitFor();
  assert.equal(await charts.locator("circle").count(),5);
  assert.equal(await charts.locator("line").count(),3);
  assert.equal(await charts.locator(".figure-track").count(),5);
  assert.match(await charts.locator(".pathway-pie").evaluate(el=>getComputedStyle(el).backgroundImage),/conic-gradient/);
  assert.match(await charts.innerText(),/75.0%/);
  assert.doesNotMatch(await charts.innerText(),/Hidden/);
  for(const width of [320,390,768,1366]){
    await reportPage.setViewportSize({width,height:800});
    assert.ok(await charts.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().right<=innerWidth+1),"Chart overflow "+width);
  }
  count=30;
  await reportPage.evaluate(()=>window.dispatchEvent(new Event("online")));
  await charts.locator("article").first().getByText("30",{exact:true}).waitFor();
  await charts.locator("svg").waitFor();
  await reportPage.getByRole("checkbox",{name:/Refresh every minute/}).uncheck();
  const paused=requests;
  await reportPage.evaluate(()=>window.dispatchEvent(new Event("online")));
  await reportPage.waitForTimeout(200);
  assert.equal(requests,paused);
  await reportPage.close();
  console.log("browser_monthly_role_bar_pie_trend_gap_reconnect_pause: passed");

  const user = { id: "00000000-0000-4000-8000-000000000001", email: "phc@example.invalid" };
  const profile = { id: user.id, role: "phc_staff", full_name: "Synthetic tester", facility_id: "test-facility", must_change_password: false };
  const marker = "SYNTHETIC-SIGNOUT-CASE";
  const referral = { id: "test-referral", referral_number: marker, patient_identifier: marker, status: "discharged", urgency: "routine" };
  const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  const token = () => [encode({alg:"HS256",typ:"JWT"}), encode({sub:user.id, exp:Math.floor(Date.now()/1000)+3600}), "dGVzdA"].join(".");
  let addendum;
  const fileBytes = Buffer.from("Synthetic attachment retry fixture");
  let storedPath;
  let reconnect = false;
  let registrations = 0;
  let authorId;
  let logoutReceived = false;
  await page.unroute("https://reflink-synthetic.invalid/**");
  await context.route("https://reflink-synthetic.invalid/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/auth/v1/logout") {
      logoutReceived = true;
      return route.fulfill({status:204});
    }
    if (path === "/rest/v1/rpc/phc_follow_up_history") {
      const fields = route.request().postDataJSON();
      return route.fulfill({json: fields.p_operation ? [{kind:fields.p_kind, encounter_at:fields.p_encounter, outcome:fields.p_outcome}] : []});
    }
    if (path === "/rest/v1/rpc/closed_record_addenda") {
      const fields = route.request().postDataJSON();
      assert.equal(fields.p_referral, referral.id);
      if (fields.p_action === "request") {
        authorId = user.id;
        addendum = {id:fields.p_request, amendment:fields.p_amendment, reason:fields.p_reason,
          requested_at:"2025-01-03T12:00:00Z", status:"pending"};
      } else if (fields.p_action === "approved") {
        assert.notEqual(user.id, authorId);
        assert.equal(fields.p_request, addendum.id);
        addendum.status = "approved";
        addendum.reviewed_at = "2025-01-04T12:00:00Z";
      }
      return route.fulfill({json:addendum ? [{...addendum, can_review:user.id !== authorId && addendum.status === "pending"}] : []});
    }
    if (path.includes("/storage/v1/object/")) {
      const key = path.split("referral-investigation-results/")[1];
      if (route.request().method() === "POST") {
        if (!storedPath) {
          storedPath = key;
          return route.abort();
        }
        assert.equal(key, storedPath);
        return route.fulfill({status:409,json:{message:"Object already exists"}});
      }
      assert.equal(key, storedPath);
      return reconnect ? route.fulfill({body:fileBytes,contentType:"text/plain"}) : route.abort();
    }
    if (path === "/rest/v1/rpc/save_referral_investigation") {
      const fields = route.request().postDataJSON();
      assert.equal(fields.p_patch.result_file_path, storedPath);
      registrations++;
      referral.investigation_records = [{...referral.investigation_records[0], ...fields.p_patch}];
      return route.fulfill({json:{status:"saved",investigation_records:referral.investigation_records}});
    }
    if (path === "/rest/v1/rpc/confirm_escalation_seen") {
      assert.equal(route.request().postDataJSON().p_referral, referral.id);
      referral.receiving_escalation_seen_at = "2025-01-02T00:04:00Z";
      return route.fulfill({json:referral.receiving_escalation_seen_at});
    }
    const responses = {
      "/rest/v1/counter_referrals": [{final_diagnosis:"Synthetic diagnosis", outcome:"improved", created_at:"2025-01-01T12:00:00Z"}],
      "/auth/v1/token": {access_token:token(), refresh_token:"synthetic-refresh", expires_in:3600, token_type:"bearer", user},
      "/auth/v1/user": user,
      "/rest/v1/profiles": profile,
      "/rest/v1/referrals": [referral],
      "/rest/v1/rpc/get_facility_user_count": 1
    };
    return route.fulfill({json:responses[path] ?? []});
  });
  async function signIn(tab) {
    await tab.goto("http://127.0.0.1:4180/");

    const email = tab.locator('#staff-email:visible');
    const password = tab.locator('#staff-password:visible');
    const landing = tab.locator('button.login-button:visible');
    const signOut = tab.getByRole("button", {
      name: "Sign Out", exact: true
    });

    await tab.waitForFunction(() => {
      const visible = el => el && el.getClientRects().length > 0;
      return visible(document.querySelector('#staff-email')) ||
        visible(document.querySelector('button.login-button')) ||
        [...document.querySelectorAll('button')].some(
          el => visible(el) && el.textContent.trim() === 'Sign Out'
        );
    });

    // Session restoration may replace the landing page or form at any action.
    if (await signOut.isVisible()) return;
    try {
      if (!(await email.isVisible())) await landing.click({timeout:5000});
      await email.fill(user.email,{timeout:5000});
      await password.fill(crypto.randomUUID(),{timeout:5000});
      await tab.locator('form.staff-sign-in button[type="submit"]').click({timeout:5000});
    } catch (error) {
      if (error.name !== "TimeoutError" || !(await signOut.isVisible())) throw error;
    }

    await signOut.waitFor({state:"visible"});
  }

await signIn(page);
  async function tabTo(control) {
    for (let tabs = 0; tabs < 100; tabs++) {
      if (await control.evaluate(el => el === document.activeElement)) return;
      await page.keyboard.press("Tab");
    }
    assert.fail("Control was unreachable by Tab");
  }
  const referralButton = page.getByRole("button").filter({hasText:marker});
  await referralButton.waitFor();
  const search = page.getByLabel("Find a referral");
  await search.fill("no-such-synthetic-referral");
  await page.getByText("No referrals match your search in this view.").waitFor();
  assert.equal(await referralButton.count(), 0);
  await search.fill(marker.toLowerCase());
  await referralButton.waitFor();
  await page.getByRole("button", {name:"Clear search", exact:true}).click();
  assert.equal(await search.inputValue(), "");
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({width, height: 840});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `PHC dashboard overflow at ${width}px`);
  }
  await tabTo(referralButton);
  await page.keyboard.press("Enter");
  const feedback = page.getByRole("region", {name:"Final hospital feedback"});
  await feedback.getByText("improved", {exact:true}).waitFor();
  assert.match(await feedback.ariaSnapshot(), /improved/);
  const followUp = page.getByRole("region", {name:"PHC follow-up"});
  const result = followUp.getByRole("combobox", {name:"Contact result"});
  await result.waitFor();
  await tabTo(result);
  await page.keyboard.press("End");
  const time = followUp.getByLabel("Encounter or attempt time");
  await tabTo(time);
  // Chromium's US date control advances after month and day; Tab exits the year segment.
  await page.keyboard.type("01022025");
  await page.keyboard.press("Tab");
  await page.keyboard.type("1200");
  await page.keyboard.press("p");
  assert.equal(await time.inputValue(), "2025-01-02T12:00");
  await tabTo(followUp.getByRole("textbox", {name:"Outcome", exact:true}));
  await page.keyboard.type("Synthetic keyboard encounter");
  await tabTo(followUp.getByRole("button", {name:"Save follow-up entry"}));
  await page.keyboard.press("Enter");
  await followUp.getByRole("status").filter({hasText:"Follow-up entry saved."}).waitFor();
  assert.match(await followUp.ariaSnapshot(), /Encounter performed.*Synthetic keyboard encounter/);
  await page.getByRole("heading", {name:"Referral Timeline"}).waitFor();
  // Create a same-document history entry while the clinical details are open.
  await page.evaluate(() => history.pushState(null, "", "#referral-review"));
  const dashboard = await context.newPage();
  await signIn(dashboard);
  await dashboard.getByRole("button", {name:"Sign Out", exact:true}).click();
  await dashboard.getByRole("button", {name:"Sign In", exact:true}).first().waitFor();
  await page.getByRole("button", {name:"Sign In", exact:true}).first().waitFor();
  assert.ok(logoutReceived);
  assert.equal(await page.getByText(marker, {exact:false}).count(), 0);
  await page.goBack();
  await page.getByRole("button", {name:"Sign In", exact:true}).first().waitFor();
  assert.equal(await page.getByText(marker, {exact:false}).count(), 0);
  assert.equal(await page.getByRole("heading", {name:"Referral Timeline"}).count(), 0);
  console.log("browser_signout_and_same_document_back: passed");

  await signIn(page);
  await page.getByRole("button").filter({hasText:marker}).click();
  await page.getByRole("heading", {name:"Referral Timeline"}).waitFor();
  await page.goto("about:blank");
  await signIn(dashboard);
  await dashboard.getByRole("button", {name:"Sign Out", exact:true}).click();
  await dashboard.getByRole("button", {name:"Sign In", exact:true}).first().waitFor();
  await page.goBack();
  await page.getByRole("button", {name:"Sign In", exact:true}).first().waitFor();
  assert.equal(await page.getByText(marker, {exact:false}).count(), 0);

  // Exercise the persisted path even when Chromium chooses a fresh navigation.
  await signIn(page);
  await page.getByRole("button").filter({hasText:marker}).click();
  await page.getByRole("heading", {name:"Referral Timeline"}).waitFor();
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", {persisted:true})));
  assert.equal(await page.locator("html").evaluate(el => getComputedStyle(el).visibility), "hidden");
  await Promise.all([
    page.waitForNavigation(),
    page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted:true})))
  ]);
  await page.getByRole("button", {name:"Sign In", exact:true}).first().waitFor();
  assert.equal(await page.getByText(marker, {exact:false}).count(), 0);
  console.log("browser_cross_document_back_and_persisted_restore: passed");

  referral.status = "completed";
  async function openCompletedReferral() {
    await signIn(page);
    await page.getByRole("button").filter({hasText:marker}).click();
    await feedback.getByText("improved", {exact:true}).waitFor();
  }
  await openCompletedReferral();
  const timeline = page.getByRole("heading", {name:"Referral Timeline", exact:true});
  assert.equal(await timeline.count(), 1, "PHC referral must have one timeline");
  const completedJourney = page.getByRole("region", {name:"Referral journey"});
  assert.equal(await completedJourney.locator('[aria-current="step"]').count(), 0);
  assert.ok((await completedJourney.textContent()).includes("Not recorded"));
  const addenda = page.getByRole("region", {name:"Clinical addenda"});
  await addenda.locator("summary").click();
  await addenda.getByLabel("Reason for correction").fill("Clarify the recorded outcome");
  await addenda.getByLabel("Proposed addendum", {exact:false}).fill("Synthetic clarification");
  await addenda.getByRole("button", {name:"Request clinical review"}).click();
  await addenda.getByText("Pending review", {exact:true}).waitFor();
  assert.equal(await addenda.getByRole("button", {name:"Approve addendum"}).count(), 0);
  await signIn(dashboard);
  await dashboard.getByRole("button", {name:"Sign Out", exact:true}).click();
  await page.getByRole("button", {name:"Sign In", exact:true}).first().waitFor();
  user.id = "00000000-0000-4000-8000-000000000002";
  user.email = "reviewer@example.invalid";
  profile.id = user.id;
  await openCompletedReferral();
  await addenda.getByRole("button", {name:"Approve addendum"}).click();
  await addenda.getByText("Approved addendum", {exact:true}).waitFor();
  await addenda.getByText("Synthetic clarification", {exact:true}).waitFor();
  await feedback.getByText("improved", {exact:true}).waitFor();
  console.log("browser_independent_addendum_review: passed");

  await signIn(dashboard);
  await dashboard.getByRole("button", {name:"Sign Out", exact:true}).click();
  await page.getByRole("button", {name:"Sign In", exact:true}).first().waitFor();
  profile.role = "receiving_staff";
  referral.status = "sent";
  referral.ack_due_at = "2025-01-02T00:00:00Z";
  referral.receiving_escalated_at = "2025-01-02T00:01:00Z";
  await signIn(page);
  await page.getByText("Acknowledgement overdue", {exact:true}).waitFor();
  await page.getByRole("button", {name:"Mark escalation as seen"}).click();
  await page.getByText(/Seen by receiving staff/).waitFor();
  await page.getByText("Acknowledgement overdue", {exact:true}).waitFor();
  referral.status = "under_assessment";
  await page.setViewportSize({width:390, height:844});
  await signIn(page);
  const assessment = page.getByRole("button", {name:"Continue Clinical Assessment"});
  await assessment.waitFor();
  await page.getByText("Escalation recorded", {exact:true}).waitFor();
  assert.equal(await page.getByText("Acknowledgement overdue", {exact:true}).count(), 0);
  await tabTo(assessment);
  await page.keyboard.press("Enter");
  await timeline.waitFor();
  assert.equal(await timeline.count(), 1, "Receiving referral must have one timeline");
  console.log("browser_single_timeline_both_roles: passed");

  await signIn(dashboard);
  await dashboard.getByRole("button", {name:"Sign Out", exact:true}).click();
  await page.getByRole("button", {name:"Sign In", exact:true}).first().waitFor();
  profile.role = "phc_staff";
  Object.assign(referral, {id:crypto.randomUUID(), status:"sent", referring_user_id:user.id,
    investigation_records:[{investigation:"Synthetic investigation"}]});
  const file = {name:"synthetic-retry.txt",mimeType:"text/plain",buffer:fileBytes};
  async function openSentReferral() {
    await signIn(page);
    await page.getByRole("button").filter({hasText:marker}).click();
  }
  await openSentReferral();
  const picker = page.getByLabel("Attach document for Synthetic investigation");
  await picker.setInputFiles(file);
  await page.getByText(/Attachment could not be confirmed/).waitFor();
  assert.ok(storedPath);
  assert.equal(registrations, 0);
  reconnect = true;
  await openSentReferral();
  await picker.setInputFiles(file);
  await page.getByText("Document attached.", {exact:true}).waitFor();
  await openSentReferral();
  assert.equal(await picker.count(), 0);
  assert.equal(registrations, 1);
  await page.getByText(file.name, {exact:true}).waitFor();
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", {name:"Download document"}).click();
  const download = await downloadEvent;
  assert.equal(download.suggestedFilename(), file.name);
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  assert.deepEqual(Buffer.concat(chunks), fileBytes);
  console.log("browser_phc_reopen_after_interrupted_attachment: passed");

  // The server saves the POST, but both its response and the immediate
  // reconciliation read are lost. Staff retry from the same populated form.
  const destination = crypto.randomUUID();
  let original;
  let writes = 0;
  let lookupAvailable = false;
  await page.route("**/rest/v1/facilities?**", route =>
    route.fulfill({json:[{id:destination,name:"Synthetic receiving facility"}]}));
  await page.route("**/rest/v1/referrals?**", route => {
    const request = route.request();
    const query = new URL(request.url()).searchParams;
    if (request.method() === "POST") {
      writes++;
      original ??= request.postDataJSON();
      return route.abort("connectionreset");
    }
    if (!query.has("offline_client_id")) return route.fallback();
    if (!original) return route.fulfill({json:[]});
    assert.equal(query.get("offline_client_id"), "eq." + original.offline_client_id);
    assert.equal(query.get("referring_user_id"), "eq." + original.referring_user_id);
    if (!lookupAvailable) return route.fulfill({status:400,json:{message:"Synthetic lookup interruption"}});
    return route.fulfill({json:[{id:"synthetic-saved-row",referral_number:original.referral_number}]});
  });
  await signIn(page);
  await page.getByRole("button", {name:/New Referral/,exact:false}).filter({hasText:"+ New Referral"}).click();
  const patient = page.locator('[name="patient_identifier"]');
  await patient.fill("SYNTHETIC-RETRY-PHC");
  await page.locator('[name="patient_age_months"]').fill("30");
  await page.locator('[name="patient_sex"]').selectOption("other");
  await page.locator('[name="chief_complaint"]').fill("Synthetic retry exercise");
  await page.locator('[name="receiving_facility_id"]').selectOption(destination);
  const submit = page.locator('form button[type="submit"]').last();
  await submit.click();
  await page.getByText(/Referral submission could not be confirmed/).waitFor();
  assert.equal(await patient.inputValue(), "SYNTHETIC-RETRY-PHC");
  lookupAvailable = true;
  await submit.click();
  const notice = page.getByText(/This referral was already saved/);
  await notice.waitFor();
  assert.ok((await notice.innerText()).includes("Saved reference: " + original.referral_number + "."));
  assert.equal(writes, 1);
  console.log("browser_phc_retry_shows_original_reference: passed");

  let queuedWrites = 0;
  await page.route("**/rest/v1/referrals?**", route => {
    const request = route.request();
    if (request.method() === "POST") {
      queuedWrites++;
      assert.equal(request.postDataJSON().sync_source, "offline");
      return route.fulfill({json:{id:crypto.randomUUID()}});
    }
    if (new URL(request.url()).searchParams.has("offline_client_id")) return route.fulfill({json:[]});
    return route.fallback();
  });
  await signIn(page);
  await page.getByRole("button", {name:/New Referral/}).filter({hasText:"+ New Referral"}).click();
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({width, height:840});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Referral overflow at " + width);
    assert.equal(await page.locator("details.referral-extra[open]").count(), 0);
    assert.equal(await page.locator("form.clinical-entry :required:not(:visible)").count(), 0);
  }
  await page.setViewportSize({width:320, height:840});
  const urgency = page.getByLabel("Urgency *", {exact:true});
  await urgency.selectOption("emergency");
  assert.ok(await page.locator('[name="physical_findings"]').evaluate(el=>el.required && el.validity.valueMissing));
  await urgency.selectOption("routine");
  const contacts = page.locator("summary").filter({hasText:"Patient and caregiver contacts"});
  await contacts.focus();
  await page.keyboard.press("Enter");
  await page.locator("#patient_address").fill("Synthetic address");
  await contacts.click();
  assert.equal(await page.locator("#patient_address").inputValue(),"Synthetic address");
  const investigations = page.locator("summary").filter({hasText:"Investigations and result attachments"});
  await investigations.click();
  await page.getByText("Imaging",{exact:true}).first().click();
  await page.getByText("Ultrasound",{exact:true}).first().waitFor();
  await investigations.click();
  await page.locator("summary").filter({hasText:"Offline referral"}).click();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Offline controls overflow");
  console.log("browser_compact_referral_emergency_and_optional_fields: passed");
  await patient.fill("SYNTHETIC-QUEUE-PHC");
  await page.locator('[name="patient_age_months"]').fill("30");
  await page.locator('[name="patient_sex"]').selectOption("other");
  await page.locator('[name="chief_complaint"]').fill("Synthetic reconnect exercise");
  await page.locator('[name="receiving_facility_id"]').selectOption(destination);
  await page.context().setOffline(true);
  const phrase = crypto.randomUUID();
  await page.locator("#draft-passphrase").fill(phrase);
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button",{name:"Queue for automatic sending"}).click();
  await page.getByText(/Queued on this device/).waitFor();
  assert.equal(queuedWrites, 0);
  assert.ok(await page.evaluate(secret => {
    const stored = JSON.stringify(localStorage);
    return !stored.includes(secret) && !stored.includes("SYNTHETIC-QUEUE-PHC");
  }, phrase));
  await page.context().setOffline(false);
  await page.evaluate(()=>window.dispatchEvent(new Event("online")));
  await page.getByText(/Referral saved\. REFLINK ID/).first().waitFor();
  assert.equal(queuedWrites, 1);
  console.log("browser_phc_reconnect_once: passed");

} finally {
  await browser?.close();
  await development.close();
  await new Promise((resolve) => production.httpServer.close(resolve));
}

await import("./continuity-export-browser.mjs");
