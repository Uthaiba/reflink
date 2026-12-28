// Inspect only compiled static files. Never loads the deployed application,
// reads environment secrets, or connects to a database.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const ENTRY_BUDGET = 500_000;
const ROUTES = ["NewReferralForm", "PHCStaffDashboard", "ReceivingDashboard"];

export function inspectBuildAssets(dist = "dist") {
  const html = readFileSync(join(dist, "index.html"), "utf8");
  const scriptTags = html.match(/<script\b[^>]*>/gi) || [];
  const entries = scriptTags.filter(tag => /\btype=["']module["']/i.test(tag))
    .map(tag => tag.match(/\bsrc=["']([^"']+)["']/i)?.[1]).filter(Boolean);
  if (!entries.length) throw new Error("No module entry found in dist/index.html");

  const assets = readdirSync(join(dist, "assets"), { withFileTypes: true })
    .filter(entry => entry.isFile() && /\.(?:js|css)$/.test(entry.name))
    .map(entry => "/assets/" + entry.name);
  const assetSet = new Set(assets);
  const entryPaths = entries.map(entry => entry.startsWith("/") ? entry : "/" + entry.replace(/^\.\//, ""));
  for (const entry of entryPaths) {
    if (!assetSet.has(entry) || !entry.endsWith(".js")) throw new Error("Unexpected module entry: " + entry);
  }
  const worker = readFileSync(join(dist, "reflink-sw.js"), "utf8");
  const inventory = worker.match(/\bconst\s+STATIC_PATHS\s*=\s*(\[[\s\S]*?\])\s*;/);
  if (!inventory) throw new Error("Generated worker has no static inventory");
  const parsed = JSON.parse(inventory[1]);
  if (!Array.isArray(parsed) || parsed.some(path => typeof path !== "string")) throw new Error("Invalid worker inventory");
  const allowed = new Set(parsed);
  for (const path of ["/index.html", "/reflink-logo.png", "/reflink-symbol.png", ...assets]) {
    if (!allowed.has(path)) throw new Error("Offline inventory is missing " + path);
  }
  const allowedPublic = new Set(["/index.html", "/reflink-logo.png", "/reflink-symbol.png", "/reflink-icon.svg", "/manifest.webmanifest"]);
  for (const path of allowed) {
    if (!allowedPublic.has(path) && !assetSet.has(path)) throw new Error("Unexpected offline inventory path: " + path);
    if (!statSync(join(dist, path.slice(1))).isFile()) throw new Error("Missing static file: " + path);
  }
  const routeAssets = ROUTES.map(name => {
    const paths = assets.filter(path => path.startsWith("/assets/" + name + "-") && path.endsWith(".js"));
    if (paths.length !== 1 || entryPaths.includes(paths[0])) throw new Error("Expected a separate lazy bundle for " + name);
    return paths[0];
  });
  const entry = entryPaths.map(path => {
    const data = readFileSync(join(dist, path.slice(1)));
    return { path, bytes: data.length, gzipBytes: gzipSync(data).length };
  });
  const entryBytes = entry.reduce((total, item) => total + item.bytes, 0);
  return { entry, entryBytes, budgetBytes: ENTRY_BUDGET, budgetPassed: entryBytes <= ENTRY_BUDGET, routeAssets, assets, cachedPaths: [...allowed] };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = inspectBuildAssets(process.argv[2] || "dist");
    console.log("REFLINK BUILD ASSET REVIEW");
    for (const entry of result.entry) {
      console.log(`${entry.path}: ${(entry.bytes / 1000).toFixed(2)} kB (gzip ${(entry.gzipBytes / 1000).toFixed(2)} kB)`);
    }
    console.log(`HTML entry scripts: ${(result.entryBytes / 1000).toFixed(2)} kB / ${result.budgetBytes / 1000} kB budget`);
    console.log(`Independent clinical route bundles: ${result.routeAssets.length}/3`);
    console.log(`Offline script/style inventory: ${result.assets.length}/${result.assets.length}`);
    console.log("This measures HTML entry scripts, not total initial downloads or offline precache transfer.");
    if (!result.budgetPassed) throw new Error("Entry-script budget exceeded");
    console.log("BUILD ASSET CHECK PASSED");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
