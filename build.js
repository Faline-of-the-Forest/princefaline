const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { createSite } = require("./site-render.js");

const ROOT = __dirname;
const CONTENT = path.join(ROOT, "content");
const DIST = path.join(ROOT, "dist");

const readJson = (...p) => JSON.parse(fs.readFileSync(path.join(CONTENT, ...p), "utf8"));
const readDir = d => fs.readdirSync(path.join(CONTENT, d)).filter(f => f.endsWith(".json")).map(f => readJson(d, f));
const assetVer = f => crypto.createHash("md5").update(fs.readFileSync(path.join(ROOT, "assets", f))).digest("hex").slice(0, 8);

// ---------- run ----------
const site = createSite({
  sessions: readJson("sessions.json").sessions,
  dashboards: readJson("dashboards.json").dashboards,
  campaigns: readDir("campaigns"),
  reviews: readDir("reviews"),
  ver: Object.fromEntries(["site.css", "edit.js", "site.js", "player.js", "pile.js", "pile.css"].map(f => [f, assetVer(f)])),
});
const pages = site.renderAll();
fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });
for (const [rel, html] of Object.entries(pages)) {
  const full = path.join(DIST, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, html);
}

// copy static assets
function copyDir(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name), d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else if (keepUpload(src, entry.name)) fs.copyFileSync(s, d);
  }
}
// Skip spreadsheets, and PNG/JPG originals only when a .webp of the same name
// replaces them. Images uploaded from Admin mode (often PNG/JPG) must ship.
function keepUpload(dir, name) {
  if (/\.xlsx$/i.test(name)) return false;
  if (!/\.(png|jpe?g)$/i.test(name)) return true;
  return !fs.existsSync(path.join(dir, name.replace(/\.(png|jpe?g)$/i, ".webp")));
}
copyDir(path.join(ROOT, "uploads"), path.join(DIST, "uploads"));
copyDir(path.join(ROOT, "assets"), path.join(DIST, "assets"));
copyDirAll(path.join(ROOT, "app-icons"), path.join(DIST, "app-icons"));
copyDirAll(path.join(ROOT, "app-logo"), path.join(DIST, "app-logo"));
if (fs.existsSync(path.join(ROOT, "admin"))) copyDir(path.join(ROOT, "admin"), path.join(DIST, "admin"));

// copyDirAll: unlike copyDir above, copies every file verbatim (including
// .png/.jpg) — used for app bundles that ship their own art with no webp
// pipeline, where copyDir's image filter would silently drop them.
function copyDirAll(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name), d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirAll(s, d);
    else fs.copyFileSync(s, d);
  }
}
copyDirAll(path.join(ROOT, "Games", "Tokyo Brain Pop", "app"), path.join(DIST, "games", "tokyo-brain-pop"));
copyDirAll(path.join(ROOT, "Games", "Dont Rest Your Head", "app"), path.join(DIST, "games", "dont-rest-your-head"));
copyDirAll(path.join(ROOT, "Games", "Budget", "app"), path.join(DIST, "budget"));

console.log("Built", Object.keys(pages).filter(p => /^campaigns\/.+\//.test(p)).length + 1, "campaign pages,", Object.keys(pages).filter(p => /^reviews\/.+\//.test(p)).length + 1, "review pages, home, games.");
