// Run from the repository root with a staging preview URL and a synthetic receiving facility.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

const [preview, facility] = process.argv.slice(2);
const url = new URL(preview);
assert.equal(url.protocol, "https:");
assert.match(url.hostname, /^reflink-[a-z0-9]+-uthaibas-projects\.vercel\.app$/);
assert.match(facility ?? "", /^REFLINK (?:TEST|SYNTHETIC) /i);
const api = "rcskuzmvyugbanygizri.supabase.co";
const marker = "SYNTHETIC-RETRY-" + randomUUID();
const browser = await chromium.launch({headless: false});
try {
  const context = await browser.newContext({serviceWorkers: "block"});
  const page = await context.newPage();
  let writes = 0;
  let saved;
  let retry = false;
  let verifiedRead = false;
  await context.route("**/*", async route => {
    const req = route.request();
    const dest = new URL(req.url());
    if (dest.origin === url.origin && req.method() === "GET") return route.continue();
    if (dest.hostname !== api || dest.protocol !== "https:") return route.abort();
    if (dest.pathname !== "/rest/v1/referrals") return route.continue();
    if (req.method() === "POST") {
      const body = req.postDataJSON();
      assert.equal(body.patient_identifier, marker);
      assert.equal(body.receiving_facility_id, await page.locator('[name="receiving_facility_id"]').inputValue());
      assert.ok(body.offline_client_id);
      writes++;
      if (writes > 1) return route.abort();
      const response = await route.fetch({maxRedirects: 0});
      assert.ok(response.ok(), "Staging insert failed: HTTP " + response.status());
      const row = await response.json();
      assert.ok(row.id);
      saved = {id:row.id, reference:body.referral_number, key:body.offline_client_id};
      return route.abort("connectionreset");
    }
    if (saved && dest.searchParams.get("offline_client_id") === "eq." + saved.key) {
      if (!retry) return route.fulfill({status:400,json:{message:"Synthetic confirmation interruption"}});
      const response = await route.fetch({maxRedirects: 0});
      assert.ok(response.ok());
      const result = await response.json();
      const rows = Array.isArray(result) ? result : [result];
      assert.equal(rows.length, 1);
      assert.equal(rows[0].id, saved.id);
      assert.equal(rows[0].referral_number, saved.reference);
      verifiedRead = true;
      return route.fulfill({response});
    }
    return route.continue();
  });
  await page.goto(url.origin);
  console.log("Sign in with the synthetic PHC account in the opened browser.");
  await page.getByRole("button",{name:"+ New Referral",exact:true}).click({timeout:300000});
  const patient = page.locator('[name="patient_identifier"]');
  await patient.fill(marker);
  await page.locator('[name="patient_age_months"]').fill("30");
  await page.locator('[name="patient_sex"]').selectOption("other");
  await page.locator('[name="chief_complaint"]').fill("Synthetic confirmation recovery rehearsal");
  await page.locator('[name="receiving_facility_id"]').selectOption({label:facility});
  const submit = page.locator('form button[type="submit"]').last();
  await submit.click();
  await page.getByText(/Referral submission could not be confirmed/).waitFor();
  assert.equal(await patient.inputValue(), marker);
  assert.ok(saved);
  retry = true;
  await submit.click();
  const notice = page.getByText(/This referral was already saved/);
  await notice.waitFor();
  assert.ok((await notice.innerText()).includes("Saved reference: " + saved.reference + "."));
  assert.ok(verifiedRead);
  assert.equal(writes, 1);
  console.log("PASS: one staging write, one matching row, original reference shown:", saved.reference);
} finally {
  await browser.close();
}
