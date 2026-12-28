import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspectBuildAssets } from "../scripts/check-build-assets.mjs";
import { formatPatientAge, normalizePatientAgeToMonths, getStatusLabel } from "../src/lib/referralLabels.js";

function fixture(t) {
  const dist = mkdtempSync(join(tmpdir(), "reflink-build-"));
  t.after(() => rmSync(dist, { recursive: true, force: true }));
  mkdirSync(join(dist, "assets"));
  const paths = ["/index.html", "/reflink-logo.png", "/reflink-symbol.png",
    "/assets/index-entry.js", "/assets/NewReferralForm-abc.js",
    "/assets/PHCStaffDashboard-def.js", "/assets/ReceivingDashboard-ghi.js", "/assets/index.css"];
  for (const path of paths) writeFileSync(join(dist, path.slice(1)), "synthetic file");
  writeFileSync(join(dist, "index.html"), '<script type="module" crossorigin src="/assets/index-entry.js"></script>');
  const worker = paths => writeFileSync(join(dist, "reflink-sw.js"), `const STATIC_PATHS = ${JSON.stringify(paths)};`);
  worker(paths);
  return { dist, paths, worker };
}
test("compiled route chunks and styles are included in the offline static inventory", t => {
  const { dist } = fixture(t);
  const result = inspectBuildAssets(dist);
  assert.equal(result.routeAssets.length, 3);
  assert.equal(result.assets.length, 5);
  assert.equal(result.budgetPassed, true);
});
test("missing lazy offline assets and unexpected API paths are rejected", t => {
  const { dist, paths, worker } = fixture(t);
  worker(paths.filter(path => !path.includes("ReceivingDashboard")));
  assert.throws(() => inspectBuildAssets(dist), /missing .*ReceivingDashboard/);
  worker([...paths, "/rest/v1/referrals"]);
  assert.throws(() => inspectBuildAssets(dist), /Unexpected offline inventory path/);
});
test("budget measures actual entry bytes rather than individual lazy chunk bytes", t => {
  const { dist } = fixture(t);
  writeFileSync(join(dist, "assets/NewReferralForm-abc.js"), Buffer.alloc(510_000));
  assert.equal(inspectBuildAssets(dist).budgetPassed, true);
  writeFileSync(join(dist, "assets/index-entry.js"), Buffer.alloc(500_001));
  assert.equal(inspectBuildAssets(dist).budgetPassed, false);
});
test("shared clinical labels preserve existing age and workflow presentation", () => {
  assert.equal(formatPatientAge(13), "1 year 1 month");
  assert.equal(formatPatientAge(24), "2 years");
  assert.equal(normalizePatientAgeToMonths("2", "years"), 24);
  assert.equal(normalizePatientAgeToMonths("", "months"), null);
  assert.equal(getStatusLabel("referred_again"), "Re-referred");
  assert.equal(getStatusLabel("cancelled"), "Cancelled");
});
