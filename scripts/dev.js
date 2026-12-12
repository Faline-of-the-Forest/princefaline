// Local preview that rebuilds on every save.
//   node scripts/dev.js           build, serve http://localhost:8125, rebuild + auto-reload on changes
//   node scripts/dev.js --pull    first fetch edits made in the site's admin mode (git pull --rebase --autostash)
// Watches build.js, assets/, content/, uploads/, app-icons/, app-logo/ and the Games apps.
// Nothing here is committed or deployed; it only writes the (git-ignored) dist/ folder.
const fs = require("fs"), path = require("path"), http = require("http"), { spawn, spawnSync } = require("child_process");
const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");
const PORT = +(process.env.PORT || 8125);
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".ico": "image/x-icon", ".mp3": "audio/mpeg", ".csv": "text/csv" };

if (process.argv.includes("--pull")) {
  console.log("Pulling latest from GitHub…");
  const r = spawnSync("git", ["pull", "--rebase", "--autostash"], { cwd: ROOT, stdio: "inherit" });
  if (r.status) console.log("git pull failed; carrying on with what is here.");
}

let version = 0, building = false, again = false, lastErr = "";
function build() {
  if (building) { again = true; return; }
  building = true;
  const t = Date.now();
  const p = spawn(process.execPath, ["build.js"], { cwd: ROOT });
  let out = "";
  p.stdout.on("data", d => out += d); p.stderr.on("data", d => out += d);
  p.on("close", code => {
    building = false;
    if (code === 0) { version++; lastErr = ""; console.log(new Date().toLocaleTimeString() + "  rebuilt in " + (Date.now() - t) + " ms"); }
    else { lastErr = out; console.log(new Date().toLocaleTimeString() + "  BUILD FAILED\n" + out); }
    if (again) { again = false; build(); }
  });
}

let timer;
const kick = () => { clearTimeout(timer); timer = setTimeout(build, 400); };
["build.js", "assets", "content", "uploads", "app-icons", "app-logo", "Games"].forEach(rel => {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) return;
  try { fs.watch(full, { recursive: true }, (_e, f) => { if (f && /(^|[\\/])(\.git|node_modules)([\\/]|$)/.test(f)) return; kick(); }); }
  catch (e) { console.log("Could not watch " + rel + ": " + e.message); }
});

const RELOAD = `<script>(function(){var v;setInterval(function(){fetch("/__dev/v",{cache:"no-store"}).then(function(r){return r.text()}).then(function(t){if(v===undefined)v=t;else if(t!==v)location.reload()}).catch(function(){})},800)})()</script>`;
// While a rebuild is running dist/ is briefly empty, so hold requests until it is done.
const idle = cb => { const t = Date.now(); (function w() { if (!building || Date.now() - t > 15000) cb(); else setTimeout(w, 100); })(); };
http.createServer((req, res) => idle(() => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p === "/__dev/v") { res.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" }); return res.end(String(version)); }
  if (lastErr && /\.html$|\/$/.test(p)) { res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" }); return res.end("Build failed:\n\n" + lastErr + RELOAD.replace(/<\/?script>/g, "")); }
  let f = path.join(DIST, p);
  if (!f.startsWith(DIST)) { res.writeHead(403); return res.end(); }
  try { if (fs.statSync(f).isDirectory()) f = path.join(f, "index.html"); } catch {}
  fs.readFile(f, (e, b) => {
    if (e) { res.writeHead(404, { "Content-Type": "text/plain" }); return res.end("404 (or mid-rebuild, try again)"); }
    const ext = path.extname(f).toLowerCase();
    if (ext === ".html") b = Buffer.from(String(b).replace(/<\/body>/i, RELOAD + "</body>"));
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream", "Cache-Control": "no-store" });
    res.end(b);
  });
})).listen(PORT, () => console.log("Live preview: http://localhost:" + PORT + "  (rebuilds when you save; Ctrl+C to stop)"));
build();
