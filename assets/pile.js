/* The Pile — Prince Faline's RPG Diaries.
   Admin-only reading list: every book that caught my eye, which table it is
   bound for, and what I thought of it. The page itself is public but empty;
   the data comes from /api/pile with the sign-in token, so only a signed-in
   admin ever sees it.

   Shelf link: a reviewed material IS a Shelf review (content/reviews/*.json).
   Reviews are read from, and written back to, the same /api/review endpoint the
   Shelf's own edit form uses, so the two never drift apart. Everything else
   (owned, read, passed, campaigns, the log) lives in content/pile.json. */
(function () {
  "use strict";
  var TOKEN_KEY = "pf-admin-token", UIKEY = "pf-pile-ui";
  var root = document.getElementById("pile");
  if (!root) return;

  /* ---------- constants ---------- */
  var TYPES = ["Core Rulebook", "Setting", "Module", "Supplement", "Bestiary", "Toolkit / GM Aid", "Player Option", "Zine", "Quickstart", "Other"];
  var OWN = ["Physical", "Google Drive", "DriveThruRPG", "itch.io"];
  var LENGTHS = [["One-Shot", "1 session"], ["Short", "3–5 sessions"], ["Medium", "6–8 sessions"], ["Long", "9–15 sessions"], ["Epic", "16–30 sessions"]];
  var LORD = LENGTHS.map(function (l) { return l[0]; });
  var ST = ["unread", "read", "assigned", "used", "passed"];
  var ST_COL = { unread: "#a99b78", read: "#6f9bbd", assigned: "#9fbf6c", used: "#d1a84a", passed: "#6d6650" };
  // The Shelf only knows four kinds of material; the Pile keeps its finer one alongside.
  var TO_SHELF = { "Core Rulebook": "System", Setting: "Supplement", Module: "Module", Supplement: "Supplement", Bestiary: "Supplement", "Toolkit / GM Aid": "Resource", "Player Option": "Supplement", Zine: "Resource", Quickstart: "Module", Other: "Resource" };
  var FROM_SHELF = { System: "Core Rulebook", Module: "Module", Supplement: "Supplement", Resource: "Toolkit / GM Aid" };
  var ICON = {
    grid: '<svg viewBox="0 0 16 16" fill="currentColor"><rect x="1" y="1" width="6" height="6" rx="1"/><rect x="9" y="1" width="6" height="6" rx="1"/><rect x="1" y="9" width="6" height="6" rx="1"/><rect x="9" y="9" width="6" height="6" rx="1"/></svg>',
    list: '<svg viewBox="0 0 16 16" fill="currentColor"><rect x="1" y="2" width="14" height="2" rx="1"/><rect x="1" y="7" width="14" height="2" rx="1"/><rect x="1" y="12" width="14" height="2" rx="1"/></svg>'
  };

  /* ---------- state ---------- */
  var db = { materials: [], campaigns: [], log: [] };
  var site = [];                  // real campaigns + one-shots from the site (not stored in the pile file)
  var shelf = {};                 // slug -> review record, as the Shelf has it
  var loaded = false, dirty = false, saveT = 0, saving = false;
  var ui = Object.assign({
    view: "materials",
    m: { layout: "grid", f: {}, type: "", system: "", engine: "", sort: "added", dir: -1, q: "" },
    c: { layout: "grid", filter: "all", kind: "", length: "", sort: "added", dir: -1, q: "" }
  }, JSON.parse(localStorage.getItem(UIKEY) || "{}"));
  function saveUI() { try { localStorage.setItem(UIKEY, JSON.stringify(ui)); } catch (e) {} }

  /* ---------- helpers ---------- */
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var uid = function () { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); };
  var token = function () { try { return localStorage.getItem(TOKEN_KEY) || ""; } catch (e) { return ""; } };
  var mat = function (id) { return db.materials.find(function (m) { return m.id === id; }); };
  var camps = function () { return site.concat(db.campaigns); };
  var campsFor = function (id) { return camps().filter(function (c) { return c.items.some(function (i) { return i.id === id; }); }); };
  var revOf = function (m) { return m.shelf ? shelf[m.shelf] : null; };
  var isRev = function (m) { return !!revOf(m); };
  function status(m) {
    if (m.pass) return "passed";
    var cs = campsFor(m.id);
    if (cs.some(function (c) { return c.status === "completed"; })) return "used";
    if (cs.length) return "assigned";
    return m.read || isRev(m) ? "read" : "unread";
  }
  var stars = function (n) { n = n || 0; return '<span class="pl-stars">' + "★".repeat(n) + '<span class="o">' + "★".repeat(5 - n) + "</span></span>"; };
  var pill = function (s, label) { return '<span class="pl-pill ' + s + '">' + esc(label || s) + "</span>"; };
  var fmtD = function (t) { return new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" }); };
  var curMonth = function () { var d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 7); };
  function addLog(t) { db.log.unshift({ t: t, at: Date.now() }); db.log = db.log.slice(0, 80); }
  var toastEl, toastT;
  function toast(t, ms) {
    if (!toastEl) { toastEl = document.createElement("div"); toastEl.className = "pf-toast"; document.body.appendChild(toastEl); }
    toastEl.textContent = t; toastEl.classList.add("on");
    clearTimeout(toastT); toastT = setTimeout(function () { toastEl.classList.remove("on"); }, ms || 2400);
  }
  function cov(m, cls) {
    return '<div class="pl-cov ' + (cls || "") + '" ' + (m ? 'data-m="' + m.id + '"' : "") + ' title="' + esc(m && m.title) + '">' +
      (m && m.img ? '<img src="' + esc(m.img) + '" alt="">' : esc(((m && m.title) || "").slice(0, 24))) + "</div>";
  }

  /* ---------- API ---------- */
  async function api(method, url, body) {
    var res = await fetch(url, {
      method: method,
      headers: Object.assign({ authorization: "Bearer " + token() }, body ? { "content-type": "application/json" } : {}),
      body: body ? JSON.stringify(body) : undefined
    });
    var out = await res.json().catch(function () { return {}; });
    if (res.status === 401) {
      var so = document.getElementById("pf-signout"); if (so) so.click();
      throw new Error("Your sign-in has expired. Sign in again.");
    }
    if (!res.ok || out.error) throw new Error(out.error || res.status + " error");
    return out;
  }
  function fileToBase64(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result).split(",")[1]); };
      r.onerror = reject; r.readAsDataURL(file);
    });
  }
  // Covers are shrunk before upload so the repo doesn't fill up with phone-camera originals.
  function shrinkToBase64(file, max) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onerror = reject;
      fr.onload = function () {
        var im = new Image();
        im.onerror = reject;
        im.onload = function () {
          var s = Math.min(1, max / Math.max(im.width, im.height));
          var c = document.createElement("canvas");
          c.width = Math.round(im.width * s); c.height = Math.round(im.height * s);
          c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
          resolve(c.toDataURL("image/jpeg", 0.85).split(",")[1]);
        };
        im.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }
  async function uploadCover(file, title) {
    var name = "pile-" + String(title || "cover").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + ".jpg";
    var up = await api("POST", "/api/upload-image", { filename: name, base64: await shrinkToBase64(file, 700) });
    return up.path;
  }

  /* ---------- persistence: the pile file, batched so one burst of clicks is one commit ---------- */
  function setSync(t) { var e = $("#pl-sync"); if (e) e.textContent = t; }
  function saveSoon() { dirty = true; setSync("Unsaved…"); clearTimeout(saveT); saveT = setTimeout(flush, 1800); }
  async function flush() {
    clearTimeout(saveT);
    if (saving) { saveT = setTimeout(flush, 600); return; }
    if (!dirty) return;
    saving = true; dirty = false; setSync("Saving…");
    try {
      await api("POST", "/api/pile", { pile: { materials: db.materials, campaigns: db.campaigns, log: db.log } });
      setSync(dirty ? "Unsaved…" : "Saved");
    } catch (e) { dirty = true; setSync("Not saved"); lockPage(e.message); }
    saving = false;
    if (dirty && !saveT && !$("#pl-lock")) saveT = setTimeout(flush, 1800);
  }
  // The first failed save freezes the page. Nothing more can be added until the save goes through,
  // so unsaved work can never pile up silently. Keep this tab open: it holds the only copy.
  function lockPage(msg) {
    clearTimeout(saveT); saveT = 0;
    $$("dialog.pl-dlg").forEach(function (d) { if (d.open) d.close(); }); // an open dialog would sit above the lock
    var o = $("#pl-lock");
    if (!o) { o = document.createElement("div"); o.id = "pl-lock"; o.className = "pl-lock"; document.body.appendChild(o); }
    o.innerHTML = '<div class="pl-lockbox"><h2>Your last change did not save</h2><p>' + esc(msg || "Unknown error") + "</p>" +
      "<p>Editing is paused so nothing else is lost. <b>Do not close or reload this tab.</b> Your work is held here until it saves.</p>" +
      '<div class="pl-foot-row"><button type="button" class="pl-btn ghost" id="pl-dl">Download my work</button><button type="button" class="pl-btn" id="pl-retry-save">Retry save</button></div></div>';
    $("#pl-dl").onclick = function () {
      var a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify({ materials: db.materials, campaigns: db.campaigns, log: db.log }, null, 2)], { type: "application/json" }));
      a.download = "pile-unsaved-" + Date.now() + ".json"; a.click();
    };
    $("#pl-retry-save").onclick = async function () {
      var b = this; b.disabled = true; b.textContent = "Saving…";
      saving = true;
      try { await api("POST", "/api/pile", { pile: { materials: db.materials, campaigns: db.campaigns, log: db.log } }); dirty = false; saving = false; o.remove(); setSync("Saved"); toast("Saved"); }
      catch (e) { saving = false; b.disabled = false; b.textContent = "Retry save"; $("#pl-lock p").textContent = e.message; }
    };
  }
  addEventListener("beforeunload", function (e) { if (dirty || saving) { e.preventDefault(); e.returnValue = ""; } });

  /* ---------- boot ---------- */
  function gate() {
    loaded = false;
    root.innerHTML = '<header class="page-h"><h1>The Pile</h1><p>The reading list behind the Shelf. Private: sign in to open it.</p>' +
      '<button type="button" class="pl-btn" id="pl-gate">Sign in</button></header>';
    $("#pl-gate").onclick = function () { var b = document.getElementById("pf-signin"); if (b) b.click(); };
  }
  async function boot() {
    if (!document.body.classList.contains("admin") || !token()) return gate();
    if (loaded) return;
    root.innerHTML = '<header class="page-h"><h1>The Pile</h1><p>Opening…</p></header>';
    try {
      var got = await Promise.all([api("GET", "/api/pile"), api("GET", "/api/list?type=reviews&full=1"), api("GET", "/api/list?type=sessions")]);
      sync(got[0].pile || {}, got[1].items || []);
      syncSite(got[2].campaigns || [], got[2].items || []);
      loaded = true;
      shell(); render();
      if (dirty) saveSoon();
    } catch (e) {
      root.innerHTML = '<header class="page-h"><h1>The Pile</h1><p>' + esc(e.message) + '</p><button type="button" class="pl-btn" id="pl-retry">Try again</button></header>';
      $("#pl-retry").onclick = boot;
    }
  }
  // Reviews win for what they own (title, edition, system, blurb, cover, stars, thoughts);
  // the pile file owns the rest. Shelf entries with no pile record get one; a pile record
  // whose review was deleted from the Shelf simply becomes an unreviewed material.
  function sync(pile, reviews) {
    shelf = {};
    reviews.forEach(function (r) { shelf[r.slug] = r; });
    db.materials = (pile.materials || []).map(function (m) { if (m.shelf && !shelf[m.shelf]) delete m.shelf; return m; });
    db.campaigns = (pile.campaigns || []).map(function (c) { c.status = c.status || "planned"; c.items = c.items || []; return c; });
    db.log = pile.log || [];
    var linked = {};
    db.materials.forEach(function (m) { if (m.shelf) linked[m.shelf] = m; });
    reviews.forEach(function (r) {
      var m = linked[r.slug];
      if (!m) {
        m = { id: "s-" + r.slug, shelf: r.slug, own: [], ownLinks: {}, read: true, added: Date.parse(String(r.date || "").slice(0, 7) + "-01") || Date.now() };
        db.materials.push(m); dirty = true;
      }
      m.title = r.t; m.edition = r.ed || ""; m.system = r.sys || ""; m.engine = r.engine || "";
      m.desc = r.verdict || ""; m.img = r.cover || m.img || "";
      if (!m.type || TO_SHELF[m.type] !== r.type) m.type = FROM_SHELF[r.type] || "Other";
    });
  }
  // Real campaigns and one-shots, with the materials each already lists on the site. Names that match no
  // pile material are kept aside (extra) so saving never drops them.
  function syncSite(campaigns, sessions) {
    var find = function (name) { return db.materials.find(function (m) { return m.title.trim().toLowerCase() === String(name).trim().toLowerCase(); }); };
    var link = function (names) {
      var items = [], extra = [];
      (names || []).forEach(function (n) { var m = find(n); if (m) { if (!items.some(function (i) { return i.id === m.id; })) items.push({ id: m.id, role: m.type === "Core Rulebook" ? "core" : "supp" }); } else extra.push(n); });
      return { items: items, extra: extra };
    };
    var last = {};
    sessions.forEach(function (x) { if (x.campaignSlug) last[x.campaignSlug] = Math.max(last[x.campaignSlug] || 0, Date.parse(x.d) || 0); });
    site = campaigns.map(function (c) {
      var l = link(c.materials), running = c.status === "running";
      return { id: "c:" + c.slug, site: true, kind: "campaign", slug: c.slug, name: c.name, sys: c.sys + (c.ed ? " " + c.ed : ""), status: running ? "running" : "completed", label: "", added: last[c.slug] || 0, items: l.items, extra: l.extra };
    }).concat(sessions.filter(function (x) { return !x.campaignSlug; }).map(function (x) {
      var l = link(x.materials);
      return { id: "o:" + x.n, site: true, kind: "oneshot", n: x.n, name: x.t, sys: x.s + (x.ed ? " " + x.ed : ""), status: "completed", label: "one-shot", added: Date.parse(x.d) || 0, href: x.slug ? "/one-shots/" + x.slug + "/" : "/one-shots/", items: l.items, extra: l.extra };
    }));
  }
  function shell() {
    root.innerHTML = '<nav class="pl-tabs" id="pl-tabs">' + [["materials", "Materials"], ["assign", "Assign"], ["campaigns", "Campaigns"], ["passed", "Passed"], ["log", "Log"]].map(function (t) { return '<button type="button" data-v="' + t[0] + '">' + t[1] + "</button>"; }).join("") + "</nav>" +
      '<div id="pl-view"></div>';
    $("#pl-tabs").onclick = function (e) { var b = e.target.closest("button"); if (!b) return; ui.view = b.dataset.v; saveUI(); render(); };
  }

  /* ---------- routing / hero ---------- */
  function counts() {
    var c = { unread: 0, read: 0, assigned: 0, used: 0, passed: 0 };
    db.materials.forEach(function (m) { c[status(m)]++; });
    c.unused = c.unread + c.read + c.assigned;
    c.reviewed = db.materials.filter(isRev).length;
    c.usedNoRev = db.materials.filter(function (m) { return status(m) === "used" && !isRev(m); }).length;
    return c;
  }
  function render() {
    if (!loaded) return;
    $$("#pl-tabs button").forEach(function (b) { b.classList.toggle("on", b.dataset.v === ui.view); });
    ({ materials: vMaterials, assign: vAssign, campaigns: vCampaigns, passed: vPassed, log: vLog })[ui.view]();
  }

  /* ---------- shared controls ---------- */
  var seg = function (cur) { return '<div class="pl-seg" id="pl-layout"><button type="button" data-l="grid" class="' + (cur === "grid" ? "on" : "") + '" title="Grid">' + ICON.grid + '</button><button type="button" data-l="list" class="' + (cur === "list" ? "on" : "") + '" title="List">' + ICON.list + "</button></div>"; };
  var opt = function (v, l, cur) { return '<option value="' + esc(v) + '" ' + (cur === v ? "selected" : "") + ">" + esc(l) + "</option>"; };
  function sortBy(list, key, dir, get) { return list.sort(function (a, b) { var x = get(a, key), y = get(b, key); return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * dir; }); }
  function wireCommon(state, rerender) {
    $("#pl-layout").onclick = function (e) { var b = e.target.closest("button"); if (b) { state.layout = b.dataset.l; saveUI(); rerender(); } };
    $("#pl-q").oninput = function (e) { state.q = e.target.value; var p = e.target.selectionStart; rerender(); var n = $("#pl-q"); n.focus(); n.setSelectionRange(p, p); };
    $("#pl-sort").onchange = function (e) { var kd = e.target.value.split("|"); state.sort = kd[0]; state.dir = +kd[1]; saveUI(); rerender(); };
    $$("th[data-k]").forEach(function (th) { th.onclick = function () { var k = th.dataset.k; if (state.sort === k) state.dir *= -1; else { state.sort = k; state.dir = 1; } saveUI(); rerender(); }; });
  }
  var th = function (state, k, l, cls) { return '<th data-k="' + k + '" class="' + (cls || "") + " " + (state.sort === k ? "s" + (state.dir > 0 ? " asc" : "") : "") + '">' + l + "</th>"; };

  /* ---------- materials ---------- */
  function mGet(m, k) {
    return { added: m.added, title: m.title.toLowerCase(), system: (m.system || "~").toLowerCase(), type: TYPES.indexOf(m.type), status: ST.indexOf(status(m)), rev: isRev(m) ? (revOf(m).stars || 0) + 1 : 0, camps: campsFor(m.id).length }[k];
  }
  // Four independent questions, each optional; click a chip again to drop it.
  var hasCamp = function (m, done) { return campsFor(m.id).some(function (c) { return done === undefined || (c.status === "completed") === done; }); };
  var FILTERS = {
    use: { used: { label: "Used", test: function (m) { return status(m) === "used"; } }, unused: { label: "Unused", test: function (m) { return status(m) !== "used"; } } },
    read: { read: { label: "Read", test: function (m) { return m.read || isRev(m); } }, unread: { label: "Unread", test: function (m) { return !(m.read || isRev(m)); } } },
    asg: { unassigned: { label: "Unassigned", test: function (m) { return !hasCamp(m); } }, assigned: { label: "Assigned", test: function (m) { return hasCamp(m) && !hasCamp(m, true); } }, inuse: { label: "Used", test: function (m) { return hasCamp(m, true); } } },
    own: { owned: { label: "Owned", test: function (m) { return !!(m.own && m.own.length); } }, unowned: { label: "Unowned", test: function (m) { return !(m.own && m.own.length); } } },
    rev: { reviewed: { label: "Reviewed", test: isRev }, notrev: { label: "Not reviewed", test: function (m) { return !isRev(m); } } }
  };
  var sel = {};   // ids ticked for bulk assignment
  function vMaterials() {
    var s = ui.m, cnt = counts();
    s.f = s.f || {};
    var live = db.materials.filter(function (m) { return !m.pass; });   // passed ones have their own tab
    var list = live.filter(function (m) { return Object.keys(s.f).every(function (g) { return !s.f[g] || FILTERS[g][s.f[g]].test(m); }); });
    if (s.type) list = list.filter(function (m) { return m.type === s.type; });
    if (s.system) list = list.filter(function (m) { return m.system === s.system; });
    if (s.engine) list = list.filter(function (m) { return m.engine === s.engine; });
    if (s.q) { var q = s.q.toLowerCase(); list = list.filter(function (m) { return [m.title, m.system, m.engine, m.edition].join(" ").toLowerCase().indexOf(q) >= 0; }); }
    sortBy(list, s.sort, s.dir, mGet);
    var engines = db.materials.map(function (m) { return m.engine; }).filter(function (v, i, a) { return v && a.indexOf(v) === i; }).sort();
    var systems = db.materials.map(function (m) { return m.system; }).filter(function (v, i, a) { return v && a.indexOf(v) === i; }).sort();
    var groupsHtml = Object.keys(FILTERS).map(function (g) {
      return '<div class="pl-fgroup" data-g="' + g + '">' + Object.keys(FILTERS[g]).map(function (k) {
        return '<button type="button" class="pl-chip ' + (s.f[g] === k ? "on" : "") + '" data-k="' + k + '">' + FILTERS[g][k].label + '<span class="c">' + live.filter(FILTERS[g][k].test).length + "</span></button>";
      }).join("") + "</div>";
    }).join("");
    var body;
    if (!list.length) body = '<div class="pl-empty">' + (db.materials.length ? "Nothing matches these filters." : "The pile is empty. Add the first book that caught your eye.") + "</div>";
    else if (s.layout === "grid") body = '<div class="pl-grid">' + list.map(tome).join("") + "</div>";
    else body = '<table class="pl-list"><thead><tr><th class="pl-sel"><input type="checkbox" id="pl-ckall" title="Select everything shown"></th><th></th>' + th(s, "title", "Title") + th(s, "type", "Type", "hide-m") + th(s, "system", "Game", "hide-m") + '<th class="hide-m">Engine</th>' + '<th class="hide-m">Owned</th>' + th(s, "camps", "Campaigns", "hide-m") + th(s, "status", "Status") + th(s, "rev", "Review") + th(s, "added", "Added", "hide-m") + "</tr></thead><tbody>" +
      list.map(function (m) {
        var r = revOf(m);
        return '<tr class="r" data-id="' + m.id + '"><td class="pl-sel"><input type="checkbox" class="pl-ck" data-ck="' + m.id + '" ' + (sel[m.id] ? "checked" : "") + '></td><td>' + (m.img ? '<img class="thumb" src="' + esc(m.img) + '" alt="">' : '<span class="thumb"></span>') + '</td><td class="t">' + esc(m.title) + '</td><td class="hide-m">' + esc(m.type) + '</td><td class="hide-m">' + esc(m.system) + '</td><td class="hide-m">' + esc(m.engine) + '</td><td class="hide-m">' + (esc((m.own || []).join(", ")) || "—") + '</td><td class="hide-m">' + (campsFor(m.id).map(function (c) { return esc(c.name); }).join(", ") || "—") + "</td><td>" + pill(status(m)) + "</td><td>" + (r ? stars(r.stars) : '<span class="pl-dim">—</span>') + '</td><td class="hide-m">' + fmtD(m.added) + "</td></tr>";
      }).join("") + "</tbody></table>";
    $("#pl-view").innerHTML =
      '<div class="pl-head"><h2>Materials</h2><button type="button" class="pl-btn dash" id="pl-add">+ New material</button><span class="grow"></span>' + seg(s.layout) + "</div>" +
      '<div class="pl-filters" id="pl-chips">' + groupsHtml + '</div><div class="pl-controls">' +
      '<span class="grow"></span><select id="pl-tf">' + opt("", "All types", s.type) + TYPES.map(function (t) { return opt(t, t, s.type); }).join("") + "</select>" +
      '<select id="pl-sf">' + opt("", "All games", s.system) + systems.map(function (t) { return opt(t, t, s.system); }).join("") + "</select>" +
      (engines.length ? '<select id="pl-ef">' + opt("", "All engines", s.engine) + engines.map(function (t) { return opt(t, t, s.engine); }).join("") + "</select>" : "") +
      '<select id="pl-sort">' + [["added|-1", "Newest"], ["added|1", "Oldest"], ["title|1", "Title A–Z"], ["system|1", "Game"], ["type|1", "Type"], ["status|1", "Status"], ["rev|-1", "Rating"]].map(function (o) { return opt(o[0], o[1], s.sort + "|" + s.dir); }).join("") + "</select>" +
      '<input type="search" id="pl-q" placeholder="Search…" value="' + esc(s.q) + '"></div>' + body +
      (Object.keys(sel).length ? '<div class="pl-selbar"><b>' + Object.keys(sel).length + ' selected</b><button type="button" class="pl-btn" id="pl-bulk">Assign to…</button><button type="button" class="pl-btn ghost" id="pl-selnone">Clear</button></div>' : "");
    $$("#pl-view .pl-ck").forEach(function (c) { c.onclick = function (e) { e.stopPropagation(); if (c.checked) sel[c.dataset.ck] = 1; else delete sel[c.dataset.ck]; vMaterials(); }; });
    $$("#pl-view .pl-sel").forEach(function (c) { c.onclick = function (e) { e.stopPropagation(); }; });
    if ($("#pl-ckall")) $("#pl-ckall").onclick = function () { var on = this.checked; list.forEach(function (m) { if (on) sel[m.id] = 1; else delete sel[m.id]; }); vMaterials(); };
    if ($("#pl-selnone")) $("#pl-selnone").onclick = function () { sel = {}; vMaterials(); };
    if ($("#pl-bulk")) $("#pl-bulk").onclick = function () { bulkAssign(Object.keys(sel)); };
    $("#pl-add").onclick = function () { editMaterial(); };
    $("#pl-chips").onclick = function (e) {
      var b = e.target.closest(".pl-chip"); if (!b) return;
      var g = b.parentNode.dataset.g, k = b.dataset.k;
      s.f[g] = s.f[g] === k ? "" : k;   // click again to clear
      saveUI(); vMaterials();
    };
    $("#pl-tf").onchange = function (e) { s.type = e.target.value; saveUI(); vMaterials(); };
    if ($("#pl-ef")) $("#pl-ef").onchange = function (e) { s.engine = e.target.value; saveUI(); vMaterials(); };
    $("#pl-sf").onchange = function (e) { s.system = e.target.value; saveUI(); vMaterials(); };
    wireCommon(s, vMaterials);
    $$("#pl-view [data-id]").forEach(function (t) { t.onclick = function () { showMaterial(t.dataset.id); }; });
  }
  function tome(m) {
    var s = status(m), r = revOf(m);
    return '<div class="pl-tome ' + (s === "passed" ? "dim" : "") + '" data-id="' + m.id + '"><div class="tile"><label class="pl-sel pl-selt"><input type="checkbox" class="pl-ck" data-ck="' + m.id + '" ' + (sel[m.id] ? "checked" : "") + '></label>' + (m.img ? '<img src="' + esc(m.img) + '" alt="" loading="lazy">' : '<div class="ph">' + esc(m.title) + "</div>") + pill(s) + (r ? '<span class="pl-revb">★ ' + (r.stars || "–") + " Shelf</span>" : "") + "</div>" +
      "<h3>" + esc(m.title) + (m.edition ? ' <span class="pl-ed">' + esc(m.edition) + "</span>" : "") + '</h3><div class="meta">' + esc(m.type) + (m.system ? " · " + esc(m.system) : "") + "</div></div>";
  }

  /* ---------- material detail ---------- */
  var row = function (k, v, raw) { return v ? "<dt>" + k + "</dt><dd>" + (raw ? v : esc(v)) + "</dd>" : ""; };
  function showMaterial(id) {
    var m = mat(id), s = status(m), cs = campsFor(id), r = revOf(m);
    open('<button type="button" class="x" data-close>×</button>' +
      '<div class="pl-detail"><div><div class="tile">' + (m.img ? '<img src="' + esc(m.img) + '" alt="">' : '<div class="ph">' + esc(m.title) + "</div>") + "</div></div>" +
      "<div>" + pill(s) + "<h2>" + esc(m.title) + (m.edition ? ' <span class="pl-ed">' + esc(m.edition) + "</span>" : "") + "</h2>" +
      '<dl class="pl-kv">' + row("Type", m.type) + row("Game", m.system) + row("Engine", m.engine) +
      row("Owned", m.own && m.own.length ? m.own.map(function (o) { return m.ownLinks && m.ownLinks[o] ? '<a href="' + esc(m.ownLinks[o]) + '" target="_blank" rel="noopener">' + esc(o) + " ↗</a>" : esc(o); }).join(", ") : "Wishlist", true) +
      (m.link ? row("Link", '<a href="' + esc(m.link) + '" target="_blank" rel="noopener">' + esc(m.link.replace(/^https?:\/\//, "").slice(0, 46)) + "</a>", true) : "") +
      row("Used in", cs.map(function (c) { return esc(c.name) + " " + pill(c.status, c.label); }).join("<br>"), true) +
      (m.pass ? row("Passed", m.pass.why) : "") + "</dl>" +
      (r ? '<div class="pl-revbox"><div class="top"><span class="pl-pill shelf">On the Shelf</span>' + stars(r.stars) + '<span class="pl-dim">' + esc(r.date) + '</span><a href="/reviews/' + esc(r.slug) + '/" class="pl-shelf-link">Open it on the Shelf ↗</a></div>' + (r.body ? '<div class="body">' + esc(r.body) + "</div>" : "") + "</div>" : "") +
      (m.desc ? '<div class="pl-desc">' + esc(m.desc) + "</div>" : "") +
      '<div class="pl-acts">' + (m.pass ? '<button type="button" class="pl-btn ghost sm" id="unpass">Un-pass</button>' :
        '<button type="button" class="pl-btn sm" id="assign">Add to campaign</button>' +
        (r ? "" : '<button type="button" class="pl-btn ghost sm" id="readt">' + (m.read ? "Mark unread" : "Mark read") + "</button>") +
        '<button type="button" class="pl-btn ghost sm" id="pass">Pass on it</button>') + "</div></div></div>" +
      '<div class="pl-foot-row"><button type="button" class="pl-btn ghost sm l" id="del">Delete</button><button type="button" class="pl-btn ghost" id="edit">' + (r ? "Edit" : "Edit / Review") + "</button></div>");
    bind("#edit", function () { editMaterial(m); });
    bind("#del", function () { deleteMaterial(m); });
    bind("#readt", function () { m.read = !m.read; addLog("Marked <b>" + esc(m.title) + "</b> " + (m.read ? "read" : "unread")); saveSoon(); render(); showMaterial(id); });
    bind("#pass", function () { passMaterial(m); });
    bind("#unpass", function () { delete m.pass; addLog("Reconsidered <b>" + esc(m.title) + "</b>"); saveSoon(); render(); showMaterial(id); });
    bind("#assign", function () { assignTo(m); });
  }
  async function deleteMaterial(m) {
    var msg = 'Delete "' + m.title + '"? It will also be removed from campaigns.' + (m.shelf ? "\n\nIt has a Shelf review, which is deleted too (it stays recoverable in the GitHub history)." : "");
    if (!confirm(msg)) return;
    try { if (m.shelf) { await api("DELETE", "/api/review?slug=" + encodeURIComponent(m.shelf)); delete shelf[m.shelf]; } }
    catch (e) { toast("Couldn't remove the Shelf review: " + e.message, 6000); return; }
    db.materials = db.materials.filter(function (x) { return x.id !== m.id; });
    db.campaigns.forEach(function (c) { c.items = c.items.filter(function (i) { return i.id !== m.id; }); });
    addLog("Removed <b>" + esc(m.title) + "</b>"); saveSoon(); close(); render();
    if (m.shelf) toast("Deleted. The Shelf updates once the site rebuilds.", 6000);
  }

  /* ---------- material form ---------- */
  function editMaterial(m) {
    var e = m || { own: [], type: TYPES[0] }, r = m ? revOf(m) : null, img = e.img || "", file = null;
    open('<button type="button" class="x" data-close>×</button><h2>' + (m ? "Edit material" : "New material") + "</h2>" +
      '<form class="pl-form" id="mf" novalidate>' +
      '<label class="f full">Title<input type="text" name="title" value="' + esc(e.title) + '"></label>' +
      '<label class="f">Type<select name="type">' + TYPES.map(function (t) { return opt(t, t, e.type); }).join("") + "</select></label>" +
      '<label class="f">Game<input type="text" name="system" list="pl-systems" value="' + esc(e.system) + '"></label>' +
      '<label class="f">Engine<input type="text" name="engine" list="pl-engines" value="' + esc(e.engine) + '" placeholder="e.g. PbtA, Chronicles of Darkness"></label>' +
      '<label class="f">Edition<input type="text" name="edition" value="' + esc(e.edition) + '"></label>' +
      '<label class="f">Link<input type="url" name="link" value="' + esc(e.link) + '" placeholder="Store page, review…"></label>' +
      '<div class="full"><span class="lbl">Cover image</span><div class="pl-imgpick"><div class="prev" id="prev">' + (img ? '<img src="' + esc(img) + '">' : "") + "</div>" +
      '<div class="col"><input type="url" id="imgurl" placeholder="Paste an image URL…" value="' + esc(img) + '"><div><input type="file" id="imgfile" accept="image/*"> <button type="button" class="pl-btn ghost sm" id="imgclr">Clear</button></div><small>Uploads are shrunk and saved with the site.</small></div></div></div>' +
      '<label class="f full">Description<textarea name="desc" rows="4" placeholder="What the book is…">' + esc(e.desc) + "</textarea></label>" +
      '<div class="pl-revsec"><h3>Review <small>fill this in to put it on the Shelf</small></h3>' +
      '<label class="f">Stars<select name="rating">' + opt("", "—", String(r ? r.stars || "" : "")) + [5, 4, 3, 2, 1].map(function (n) { return opt(String(n), "★".repeat(n), String(r ? r.stars || "" : "")); }).join("") + "</select></label>" +
      '<label class="f">Reviewed<input type="month" name="rdate" value="' + esc(r ? String(r.date || "").slice(0, 7) : "") + '"></label>' +
      '<label class="f full">Thoughts<textarea name="thoughts" rows="6" placeholder="Your review. Blank line between paragraphs.">' + esc(r && r.body) + "</textarea></label></div>" +
      '<div class="full"><span class="lbl">Owned? Where?</span><div class="pl-ownrows">' + OWN.map(function (o) { return '<div class="ownrow"><label><input type="checkbox" name="own" value="' + o + '" ' + (e.own && e.own.indexOf(o) >= 0 ? "checked" : "") + "> " + o + '</label><input type="url" name="ol_' + o + '" placeholder="' + (o === "Physical" ? "Link (optional)" : "Link to it in " + o + " (optional)") + '" value="' + esc(e.ownLinks && e.ownLinks[o]) + '"></div>'; }).join("") + "</div></div>" +
      '<div class="full pl-checks"><label><input type="checkbox" name="read" ' + (e.read || r ? "checked" : "") + "> I've read it</label></div>" +
      '<datalist id="pl-engines">' + db.materials.map(function (x) { return x.engine; }).filter(function (v, i, a) { return v && a.indexOf(v) === i; }).map(function (s) { return '<option value="' + esc(s) + '">'; }).join("") + "</datalist>" +
      '<datalist id="pl-systems">' + db.materials.map(function (x) { return x.system; }).filter(function (v, i, a) { return v && a.indexOf(v) === i; }).map(function (s) { return '<option value="' + esc(s) + '">'; }).join("") + "</datalist></form>" +
      '<div class="pl-foot-row"><span class="pl-err" id="pl-err"></span><button type="button" class="pl-btn ghost" data-close>Cancel</button><button type="button" class="pl-btn" id="savem">' + (m ? "Save" : "Add to the pile") + "</button></div>");
    function setPrev() { $("#prev").innerHTML = img ? '<img src="' + esc(img) + '">' : ""; }
    $("#imgurl").oninput = function (ev) { img = ev.target.value.trim(); file = null; setPrev(); };
    $("#imgclr").onclick = function () { img = ""; file = null; $("#imgurl").value = ""; $("#imgfile").value = ""; setPrev(); };
    $("#imgfile").onchange = function (ev) { var f = ev.target.files[0]; if (!f) return; file = f; img = URL.createObjectURL(f); $("#imgurl").value = ""; setPrev(); };
    $("#savem").onclick = async function () {
      var btn = this, fm = $("#mf"), d = new FormData(fm), err = $("#pl-err");
      var title = (d.get("title") || "").trim();
      if (!title) { err.textContent = "Give it a title."; $("[name=title]", fm).focus(); return; }
      var rt = +d.get("rating") || 0, thoughts = (d.get("thoughts") || "").trim(), rdate = d.get("rdate") || "";
      var wantRev = !!(rt || thoughts);
      if (!wantRev && r && !confirm('Clearing the review takes "' + title + '" off the Shelf and deletes its review. Continue?')) return;
      btn.disabled = true; err.textContent = "";
      try {
        var o = Object.assign({ id: uid(), added: Date.now() }, m || {});
        ["title", "type", "system", "engine", "edition", "link", "desc"].forEach(function (k) { o[k] = (d.get(k) || "").trim(); });
        if (file) img = await uploadCover(file, title);
        o.img = img;
        o.own = d.getAll("own"); o.ownLinks = {};
        OWN.forEach(function (k) { var v = (d.get("ol_" + k) || "").trim(); if (v) { o.ownLinks[k] = v; if (o.own.indexOf(k) < 0) o.own.push(k); } });
        o.read = !!d.get("read") || wantRev;
        if (wantRev) {
          var prev = o.shelf ? shelf[o.shelf] : null;
          var data = { slug: o.shelf || "", t: o.title, ed: o.edition, sys: o.system || o.title, engine: o.engine, type: TO_SHELF[o.type] || "Resource", stars: rt, date: rdate || curMonth(),
            tags: ((prev && prev.tags) || []).join(", "), verdict: o.desc, body: thoughts, cover: o.img };
          var out = await api("POST", "/api/review", data);
          o.shelf = out.slug;
          shelf[out.slug] = Object.assign({}, prev || {}, data, { slug: out.slug, tags: (prev && prev.tags) || [], cover: data.cover || (prev && prev.cover) || "" });
        } else if (o.shelf) {
          await api("DELETE", "/api/review?slug=" + encodeURIComponent(o.shelf));
          delete shelf[o.shelf]; delete o.shelf;
        }
        if (m) Object.assign(m, o); else db.materials.push(o);
        addLog((m ? "Edited" : "Added") + " <b>" + esc(o.title) + "</b>" + (wantRev ? " (on the Shelf)" : ""));
        saveSoon(); close(); render();
        toast(wantRev ? "Saved. The Shelf updates once the site rebuilds." : m ? "Saved" : "Added to the pile", wantRev ? 6000 : 2400);
      } catch (x) { err.textContent = x.message; btn.disabled = false; }
    };
  }

  /* ---------- pass (one line) ---------- */
  function passMaterial(m) {
    open('<button type="button" class="x" data-close>×</button><h2>Pass on “' + esc(m.title) + "”</h2>" +
      '<label class="f">Why, in one line<input type="text" id="pw" maxlength="160" placeholder="e.g. Too crunchy for my table"></label>' +
      '<div class="pl-foot-row"><button type="button" class="pl-btn ghost" data-close>Cancel</button><button type="button" class="pl-btn" id="pok">Pass</button></div>');
    function go() {
      var why = $("#pw").value.trim();
      if (!why) { $("#pw").focus(); toast("Give one line of reason"); return; }
      m.pass = { why: why, at: Date.now() };
      var cs = campsFor(m.id).filter(function (c) { return !c.site; }); cs.forEach(function (c) { c.items = c.items.filter(function (i) { return i.id !== m.id; }); });
      addLog("Passed on <b>" + esc(m.title) + "</b> — " + esc(why)); saveSoon(); close(); render();
      toast("Passed" + (cs.length ? " and removed from campaigns" : ""));
    }
    $("#pok").onclick = go; $("#pw").onkeydown = function (e) { if (e.key === "Enter") go(); };
    setTimeout(function () { $("#pw").focus(); }, 50);
  }

  /* ---------- assign ---------- */
  // One pick list serves both directions: "add this book to some tables" and "which books did this table use".
  function pickRow(c, it) {
    var core = !c.site && it && it.role === "core";
    return '<label data-t="' + esc((c.name + " " + (c.sys || "")).toLowerCase()) + '"><input type="checkbox" data-c="' + c.id + '" ' + (it ? "checked" : "") + "><span>" + esc(c.name) + " <small>· " + esc(c.label || c.length) + (c.sys && c.site ? " · " + esc(c.sys) : "") + "</small></span>" +
      (c.site ? "<i></i>" : '<select data-r="' + c.id + '"><option value="core" ' + (core ? "selected" : "") + '>Core rules</option><option value="supp" ' + (!core ? "selected" : "") + ">Supplement</option></select>") + "</label>";
  }
  function assignTo(m) {
    var cs = camps();
    open('<button type="button" class="x" data-close>×</button><h2>Add “' + esc(m.title) + "” to…</h2>" +
      (cs.length ? '<input type="search" id="pl-cf2" placeholder="Filter campaigns and one-shots…" style="margin-bottom:8px"><div class="pl-pick two">' + cs.map(function (c) { return pickRow(c, c.items.find(function (i) { return i.id === m.id; })); }).join("") + "</div>" : '<div class="pl-empty">No campaigns yet.</div>') +
      '<div class="pl-foot-row"><button type="button" class="pl-btn dash l" id="newc">+ New planned campaign with this</button><button type="button" class="pl-btn dash" id="newo">Make a one-shot</button><button type="button" class="pl-btn ghost" data-close>Cancel</button>' + (cs.length ? '<button type="button" class="pl-btn" id="aok">Save</button>' : "") + "</div>");
    var f = $("#pl-cf2"); if (f) f.oninput = function (e) { var q = e.target.value.toLowerCase(); $$("#pl-sheet .pl-pick label").forEach(function (l) { l.style.display = l.dataset.t.indexOf(q) >= 0 ? "" : "none"; }); };
    bind("#newc", function () { editCampaign(null, [{ id: m.id, role: m.type === "Core Rulebook" ? "core" : "supp" }]); });
    bind("#newo", function () {
      var o = { id: uid(), added: Date.now(), name: m.title, length: "One-Shot", status: "planned", pitch: "", items: [{ id: m.id, role: m.type === "Core Rulebook" ? "core" : "supp" }] };
      db.campaigns.push(o); addLog("Planned <b>" + esc(o.name) + "</b> (One-Shot)");
      saveSoon(); close(); render(); toast("One-shot created: " + o.name);
    });
    bind("#aok", async function () {
      var changed = [];
      cs.forEach(function (c) {
        var box = $('[data-c="' + c.id + '"]'), on = box.checked, sel = $('[data-r="' + c.id + '"]'), role = sel ? sel.value : (m.type === "Core Rulebook" ? "core" : "supp");
        var has = c.items.find(function (i) { return i.id === m.id; });
        if (on && !has) { c.items.push({ id: m.id, role: role }); addLog("Assigned <b>" + esc(m.title) + "</b> to <b>" + esc(c.name) + "</b>"); changed.push(c); }
        else if (on && has) { if (has.role !== role) { has.role = role; changed.push(c); } }
        else if (!on && has) { c.items = c.items.filter(function (i) { return i.id !== m.id; }); changed.push(c); }
      });
      close(); render(); toast("Saving…");
      for (var k = 0; k < changed.length; k++) await commitItems(changed[k]);
      saveSoon(); toast("Used in updated");
    });
  }
  // Tick many materials, then drop them all into an existing campaign or one-shot, or into a brand-new one.
  async function bulkInto(c, ids) {
    var n = 0;
    ids.forEach(function (id) { if (!c.items.some(function (i) { return i.id === id; })) { var m = mat(id); c.items.push({ id: id, role: m && m.type === "Core Rulebook" ? "core" : "supp" }); n++; } });
    if (n) addLog("Assigned <b>" + n + "</b> materials to <b>" + esc(c.name) + "</b>");
    if (c.site) await commitItems(c);
    return n;
  }
  function bulkAssign(ids) {
    var cs = camps().slice().sort(function (a, b) { return a.name.localeCompare(b.name); }), len = "Short";
    open('<button type="button" class="x" data-close>×</button><h2>Assign ' + ids.length + " material" + (ids.length === 1 ? "" : "s") + " to…</h2>" +
      '<input type="search" id="bf" placeholder="Filter campaigns and one-shots…" style="margin-bottom:8px"><div class="pl-bulklist">' +
      cs.map(function (c) { return '<button type="button" class="pl-bulkrow" data-c="' + c.id + '" data-t="' + esc((c.name + " " + (c.sys || "")).toLowerCase()) + '"><span>' + esc(c.name) + "</span><small>" + esc(c.site ? (c.label || "campaign") : c.length) + " · " + c.items.length + "</small></button>"; }).join("") + "</div>" +
      '<h3 style="margin:14px 0 6px">Or start a new one</h3><div class="pl-form"><label class="f full">Name<input type="text" id="bn" placeholder="Working title…"></label>' +
      '<div class="full"><span class="lbl">Length</span><div class="pl-chips" id="bl">' + LENGTHS.map(function (l) { return '<button type="button" class="pl-chip ' + (len === l[0] ? "on" : "") + '" data-l="' + l[0] + '">' + l[0] + "</button>"; }).join("") + "</div></div></div>" +
      '<div class="pl-foot-row"><button type="button" class="pl-btn ghost" data-close>Cancel</button><button type="button" class="pl-btn" id="bnew">Create + assign</button></div>');
    $("#bf").oninput = function (e) { var q = e.target.value.toLowerCase(); $$(".pl-bulkrow").forEach(function (b) { b.style.display = b.dataset.t.indexOf(q) >= 0 ? "" : "none"; }); };
    $("#bl").onclick = function (e) { var b = e.target.closest(".pl-chip"); if (!b) return; len = b.dataset.l; $$("#bl .pl-chip").forEach(function (x) { x.classList.toggle("on", x === b); }); };
    $$(".pl-bulkrow").forEach(function (b) {
      b.onclick = async function () {
        var c = camps().find(function (x) { return x.id === b.dataset.c; });
        close(); sel = {}; toast("Saving…");
        var n = await bulkInto(c, ids); render(); saveSoon(); toast("Added " + n + " to " + c.name);
      };
    });
    $("#bnew").onclick = async function () {
      var name = $("#bn").value.trim(); if (!name) { $("#bn").focus(); toast("Give it a name"); return; }
      var o = { id: uid(), added: Date.now(), name: name, length: len, status: "planned", pitch: "", items: [] };
      db.campaigns.push(o); addLog("Planned <b>" + esc(name) + "</b> (" + len + ")");
      close(); sel = {}; await bulkInto(o, ids); render(); saveSoon(); toast("Created " + name + " with " + ids.length);
    };
  }
  /* ---------- assign: drag materials (left) onto campaigns (right) ---------- */
  var asel = {};
  // A new campaign needs a length, so dropping on "+ New campaign" asks for it. One-shots need nothing, so they stay one drag.
  function newCampaignFrom(ids) {
    var len = "Short", first = mat(ids[0]).title;
    open('<button type="button" class="x" data-close>×</button><h2>New campaign</h2><p class="pl-dim">' + ids.length + " material" + (ids.length === 1 ? "" : "s") + ' go in it.</p><div class="pl-form"><label class="f full">Name<input type="text" id="nn" value="' + esc(first) + '"></label>' +
      '<div class="full"><span class="lbl">Planned length</span><div class="pl-chips" id="nl">' + LENGTHS.filter(function (l) { return l[0] !== "One-Shot"; }).map(function (l) { return '<button type="button" class="pl-chip ' + (len === l[0] ? "on" : "") + '" data-l="' + l[0] + '">' + l[0] + ' <span class="c">' + l[1] + "</span></button>"; }).join("") + "</div></div></div>" +
      '<div class="pl-foot-row"><button type="button" class="pl-btn ghost" data-close>Cancel</button><button type="button" class="pl-btn" id="nok">Create</button></div>');
    $("#nl").onclick = function (e) { var b = e.target.closest(".pl-chip"); if (!b) return; len = b.dataset.l; $$("#nl .pl-chip").forEach(function (x) { x.classList.toggle("on", x === b); }); };
    $("#nn").select();
    var go = async function () {
      var name = $("#nn").value.trim(); if (!name) { $("#nn").focus(); return; }
      var c = { id: uid(), added: Date.now(), name: name, length: len, status: "planned", pitch: "", items: [] };
      db.campaigns.push(c); addLog("Planned <b>" + esc(name) + "</b> (" + len + ")");
      close(); asel = {};
      var n = await bulkInto(c, ids); saveSoon(); vAssign(); toast("Created “" + name + "” with " + n);
    };
    $("#nok").onclick = go; $("#nn").onkeydown = function (e) { if (e.key === "Enter") go(); };
  }
  function vAssign() {
    var a = ui.a = Object.assign({ q: "", cq: "", ck: "", only: "un", type: "" }, ui.a || {});
    var pl = $("#pl-al") ? $("#pl-al").scrollTop : 0, pr = $("#pl-ar") ? $("#pl-ar").scrollTop : 0;
    var live = db.materials.filter(function (m) { return !m.pass; });
    var left = live.filter(function (m) { return (a.only !== "un" || !hasCamp(m)) && (!a.type || m.type === a.type) && (!a.q || [m.title, m.system, m.engine].join(" ").toLowerCase().indexOf(a.q.toLowerCase()) >= 0); })
      .sort(function (x, y) { return (x.system || "~").toLowerCase().localeCompare((y.system || "~").toLowerCase()) || x.title.localeCompare(y.title); });
    var todo = live.filter(function (m) { return !hasCamp(m); }).length;
    var right = camps().filter(function (c) { return (!a.ck || kindOf(c) === a.ck) && (!a.cq || (c.name + " " + (c.sys || "")).toLowerCase().indexOf(a.cq.toLowerCase()) >= 0); })
      .sort(function (x, y) { return x.name.localeCompare(y.name); });
    var nsel = Object.keys(asel).length;
    $("#pl-view").innerHTML = '<div class="pl-head"><h2>Assign</h2><span class="pl-dim">' + todo + ' materials not in any campaign yet. Drag from the left onto the right.</span></div>' +
      '<div class="pl-asg"><div class="pl-acol"><div class="pl-actl"><input type="search" id="pl-aq" placeholder="Search materials…" value="' + esc(a.q) + '"><select id="pl-at">' + opt("", "All types", a.type) + TYPES.map(function (t) { return opt(t, t, a.type); }).join("") + '</select><select id="pl-ao">' + opt("un", "Unassigned only", a.only) + opt("all", "Everything", a.only) + "</select></div>" +
      '<div class="pl-anote">' + left.length + " shown" + (nsel ? " · " + nsel + " ticked (drag any one to move them all) · <a href=\"#\" id=\"pl-aclr\">clear</a>" : " · click rows to tick several, then drag") + '</div><div class="pl-alist" id="pl-al">' +
      (left.length ? left.map(function (m) { return '<div class="pl-arow ' + (asel[m.id] ? "on" : "") + '" draggable="true" data-id="' + m.id + '"><b>' + esc(m.title) + (m.edition ? " " + esc(m.edition) : "") + "</b><small>" + esc([m.type, m.system].filter(Boolean).join(" · ")) + "</small></div>"; }).join("") : '<div class="pl-empty">Nothing left here.</div>') + "</div></div>" +
      '<div class="pl-acol"><div class="pl-azones"><div class="pl-zone" data-new="campaign">+ New campaign<small>drop to create</small></div><div class="pl-zone" data-new="oneshot">+ New one-shot<small>drop to create</small></div></div>' +
      '<div class="pl-actl"><input type="search" id="pl-acq" placeholder="Search campaigns and one-shots…" value="' + esc(a.cq) + '"><select id="pl-ack">' + KINDS.map(function (k) { return opt(k[0], k[1], a.ck); }).join("") + '</select></div><div class="pl-alist" id="pl-ar">' +
      right.map(function (c) { return '<div class="pl-arow pl-drop" data-c="' + c.id + '"><button type="button" class="pl-btn ghost pl-aedit" data-e="' + c.id + '">Edit</button><b>' + esc(c.name) + "</b><small>" + esc(c.site ? (c.label || "campaign") : c.length + " · " + c.status) + " · " + c.items.length + " material" + (c.items.length === 1 ? "" : "s") + "</small></div>"; }).join("") + "</div></div></div>";
    $("#pl-al").scrollTop = pl; $("#pl-ar").scrollTop = pr;
    $("#pl-aq").oninput = function (e) { a.q = e.target.value; var p = e.target.selectionStart; vAssign(); var n = $("#pl-aq"); n.focus(); n.setSelectionRange(p, p); };
    $("#pl-acq").oninput = function (e) { a.cq = e.target.value; var p = e.target.selectionStart; vAssign(); var n = $("#pl-acq"); n.focus(); n.setSelectionRange(p, p); };
    $("#pl-at").onchange = function (e) { a.type = e.target.value; saveUI(); vAssign(); };
    $("#pl-ao").onchange = function (e) { a.only = e.target.value; saveUI(); vAssign(); };
    $("#pl-ack").onchange = function (e) { a.ck = e.target.value; saveUI(); vAssign(); };
    if ($("#pl-aclr")) $("#pl-aclr").onclick = function (e) { e.preventDefault(); asel = {}; vAssign(); };
    $$("#pl-al .pl-arow").forEach(function (r) {
      r.onclick = function () { if (asel[r.dataset.id]) delete asel[r.dataset.id]; else asel[r.dataset.id] = 1; vAssign(); };
      r.ondragstart = function (e) {
        var ids = asel[r.dataset.id] ? Object.keys(asel) : [r.dataset.id];
        e.dataTransfer.setData("text/plain", ids.join(",")); e.dataTransfer.effectAllowed = "move";
        r.classList.add("drag");
      };
      r.ondragend = function () { r.classList.remove("drag"); };
    });
    $$("#pl-ar .pl-aedit").forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); editCampaign(camps().find(function (x) { return x.id === b.dataset.e; })); }; });
    $$("#pl-view .pl-drop, #pl-view .pl-zone").forEach(function (t) {
      t.ondragover = function (e) { e.preventDefault(); t.classList.add("over"); };
      t.ondragleave = function () { t.classList.remove("over"); };
      t.ondrop = async function (e) {
        e.preventDefault(); t.classList.remove("over");
        var ids = (e.dataTransfer.getData("text/plain") || "").split(",").filter(function (id) { return mat(id); });
        if (!ids.length) return;
        var c;
        if (t.dataset.new === "campaign") { newCampaignFrom(ids); return; }
        if (t.dataset.new) {
          var first = mat(ids[0]).title, one = true, len = "One-Shot";
          c = { id: uid(), added: Date.now(), name: first, length: len, status: "planned", pitch: "", items: [] };
          db.campaigns.push(c); addLog("Planned <b>" + esc(first) + "</b> (" + len + ")");
        } else c = camps().find(function (x) { return x.id === t.dataset.c; });
        asel = {};
        var n = await bulkInto(c, ids); saveSoon(); vAssign();
        toast((t.dataset.new ? "Created “" + c.name + "” with " : "Added ") + n + (t.dataset.new ? "" : " to “" + c.name + "”"));
      };
    });
  }
  // Pile-only tables live in the pile file; real campaigns and one-shots keep their materials on the site itself,
  // which is what the Shelf's "Featured in" reads.
  async function commitItems(c) {
    if (!c.site) return;
    var names = c.items.map(function (i) { return mat(i.id); }).filter(Boolean).map(function (x) { return x.title; }).concat(c.extra || []);
    try { await api("POST", "/api/materials", { kind: c.kind, id: c.kind === "campaign" ? c.slug : c.n, materials: names }); }
    catch (e) { toast("Couldn't save to the site: " + e.message, 6000); }
  }

  /* ---------- campaigns ---------- */
  var KINDS = [["", "Everything"], ["campaign", "Campaigns"], ["oneshot", "One-shots"], ["planned", "Planned tables"]];
  var PHASES = [["running", "Running"], ["planned", "Planned"], ["completed", "Completed"]];
  var NEXT = { planned: ["running", "Start running"], running: ["completed", "Mark completed"], completed: ["planned", "Reopen"] };
  var kindOf = function (c) { return c.site ? c.kind : "planned"; };
  function cGet(c, k) { return { length: LORD.indexOf(c.length), name: c.name.toLowerCase(), added: c.added || 0, count: c.items.length }[k]; }
  function vCampaigns() {
    var s = ui.c, all = camps();
    var list = all.filter(function (c) { return s.filter === "all" || c.status === s.filter; });
    if (s.kind) list = list.filter(function (c) { return kindOf(c) === s.kind; });
    if (s.length) list = list.filter(function (c) { return c.length === s.length; });
    if (s.q) { var q = s.q.toLowerCase(); list = list.filter(function (c) { return (c.name + " " + (c.pitch || "") + " " + (c.sys || "") + " " + c.items.map(function (i) { var x = mat(i.id); return x ? x.title : ""; }).join(" ")).toLowerCase().indexOf(q) >= 0; }); }
    sortBy(list, s.sort, s.dir, cGet);
    var n = function (k) { return all.filter(function (c) { return c.status === k; }).length; };
    var items = function (c) { return c.items.slice().sort(function (a, b) { return (a.role === "core" ? 0 : 1) - (b.role === "core" ? 0 : 1); }); };
    var sub = function (c) { return c.site ? esc(c.sys || "") : (c.length ? esc(c.length) + " · " + esc((LENGTHS.find(function (l) { return l[0] === c.length; }) || [])[1] || "") : ""); };
    var link = function (c) { return c.site ? '<a class="pl-shelf-link" href="' + (c.kind === "campaign" ? "/campaigns/" + esc(c.slug) + "/" : c.href) + '">Open ↗</a>' : ""; };
    function cards(g) {
      return '<div class="pl-camps">' + g.map(function (c) {
        return '<div class="pl-camp ' + c.status + '"><div class="band"></div><div class="in"><div class="tagrow">' + pill(c.status, c.label) + "<span>" + sub(c) + "</span>" + '<span class="grow"></span>' + link(c) + "</div><h3>" + esc(c.name) + "</h3>" + (c.pitch ? "<p>" + esc(c.pitch) + "</p>" : "") +
          '<div class="covers">' + (items(c).map(function (i) { return cov(mat(i.id), i.role === "core" ? "core" : ""); }).join("") || '<span class="pl-dim">No materials yet</span>') + '</div></div><div class="acts">' +
          (c.site ? '<button type="button" class="pl-btn sm" data-e="' + c.id + '">Materials</button>' :
            '<button type="button" class="pl-btn sm ' + (c.status === "completed" ? "ghost" : "") + '" data-t="' + c.id + '">' + NEXT[c.status][1] + '</button><span class="grow"></span><button type="button" class="pl-btn ghost sm" data-e="' + c.id + '">Edit</button><button type="button" class="pl-btn ghost sm" data-d="' + c.id + '">Delete</button>') + "</div></div>";
      }).join("") + "</div>";
    }
    function table(g) {
      return '<table class="pl-list"><thead><tr>' + th(s, "name", "Campaign") + '<th class="hide-m">Game</th><th class="hide-m">Length</th><th class="hide-m">Core</th>' + th(s, "count", "Materials", "n") + th(s, "added", "Latest", "hide-m") + "<th></th></tr></thead><tbody>" +
        g.map(function (c) {
          var core = c.items.filter(function (i) { return i.role === "core"; }).map(function (i) { var x = mat(i.id); return x && x.title; }).filter(Boolean);
          return '<tr class="r" data-e="' + c.id + '"><td class="t">' + esc(c.name) + (c.label ? ' <span class="pl-dim">' + esc(c.label) + "</span>" : "") + '</td><td class="hide-m">' + (c.site ? esc(c.sys || "") : "") + '</td><td class="hide-m">' + esc(c.length || "") + '</td><td class="hide-m">' + (esc(core.join(", ")) || "—") + '</td><td class="n">' + c.items.length + '</td><td class="hide-m">' + (c.added ? fmtD(c.added) : "—") + '</td><td style="text-align:right">' + (c.site ? "" : '<button type="button" class="pl-btn ghost sm" data-t="' + c.id + '">' + NEXT[c.status][1] + "</button>") + "</td></tr>";
        }).join("") + "</tbody></table>";
    }
    var body = !list.length ? '<div class="pl-empty">' + (all.length ? "Nothing matches these filters." : "No campaigns yet.") + "</div>" :
      PHASES.map(function (ph) {
        var g = list.filter(function (c) { return c.status === ph[0]; });
        return g.length ? '<section class="pl-phase ' + ph[0] + '"><h3>' + ph[1] + ' <span class="c">' + g.length + "</span></h3>" + (s.layout === "grid" ? cards(g) : table(g)) + "</section>" : "";
      }).join("");
    $("#pl-view").innerHTML =
      '<div class="pl-head"><h2>Campaigns</h2><button type="button" class="pl-btn dash" id="pl-addc">+ New planned campaign</button><span class="grow"></span>' + seg(s.layout) + "</div>" +
      '<div class="pl-controls"><div class="pl-chips" id="pl-chips">' + [["all", "All", all.length]].concat(PHASES.map(function (p) { return [p[0], p[1], n(p[0])]; })).map(function (f) { return '<button type="button" class="pl-chip ' + (s.filter === f[0] ? "on" : "") + '" data-f="' + f[0] + '">' + f[1] + '<span class="c">' + f[2] + "</span></button>"; }).join("") + "</div>" +
      '<span class="grow"></span><select id="pl-kf">' + KINDS.map(function (k) { return opt(k[0], k[1], s.kind || ""); }).join("") + "</select>" +
      '<select id="pl-lf" title="Planned length">' + opt("", "Any length", s.length) + LENGTHS.map(function (l) { return opt(l[0], l[0] + " · " + l[1], s.length); }).join("") + "</select>" +
      '<select id="pl-sort">' + [["added|-1", "Newest"], ["added|1", "Oldest"], ["name|1", "Name A–Z"], ["length|1", "Length, short first"], ["length|-1", "Length, long first"], ["count|-1", "Most materials"]].map(function (o) { return opt(o[0], o[1], s.sort + "|" + s.dir); }).join("") + "</select>" +
      '<input type="search" id="pl-q" placeholder="Search…" value="' + esc(s.q) + '"></div>' + body;
    $("#pl-addc").onclick = function () { editCampaign(); };
    $("#pl-chips").onclick = function (e) { var b = e.target.closest(".pl-chip"); if (b) { s.filter = b.dataset.f; saveUI(); vCampaigns(); } };
    $("#pl-kf").onchange = function (e) { s.kind = e.target.value; saveUI(); vCampaigns(); };
    $("#pl-lf").onchange = function (e) { s.length = e.target.value; saveUI(); vCampaigns(); };
    wireCommon(s, vCampaigns);
    var C = function (id) { return camps().find(function (c) { return c.id === id; }); };
    $$("#pl-view [data-e]").forEach(function (b) { b.onclick = function () { editCampaign(C(b.dataset.e)); }; });
    $$("#pl-view [data-t]").forEach(function (b) { b.onclick = function (ev) { ev.stopPropagation(); advance(C(b.dataset.t)); }; });
    $$("#pl-view [data-d]").forEach(function (b) {
      b.onclick = function () {
        var c = C(b.dataset.d);
        if (confirm('Delete campaign "' + c.name + '"? Materials stay in the pile.')) { db.campaigns = db.campaigns.filter(function (x) { return x !== c; }); addLog("Scrapped campaign <b>" + esc(c.name) + "</b>"); saveSoon(); render(); }
      };
    });
    $$("#pl-view .covers [data-m]").forEach(function (l) { l.onclick = function () { showMaterial(l.dataset.m); }; });
  }
  // planned -> running -> completed -> (reopen) planned
  function advance(c) {
    var nx = NEXT[c.status][0];
    c.status = nx;
    if (nx === "completed") c.done = Date.now(); else delete c.done;
    addLog((nx === "running" ? "Started" : nx === "completed" ? "Completed" : "Reopened") + " <b>" + esc(c.name) + "</b>");
    toast(nx === "running" ? "Running" : nx === "completed" ? "Completed · " + c.items.length + " marked used" : "Back to planned");
    saveSoon(); render();
  }
  function editCampaign(c, preset) {
    var isSite = !!(c && c.site);
    var items = c ? c.items.map(function (i) { return Object.assign({}, i); }) : (preset || []);
    var avail = db.materials.filter(function (m) { return !m.pass; }).sort(function (a, b) { return (a.type === "Core Rulebook" ? 0 : 1) - (b.type === "Core Rulebook" ? 0 : 1) || a.title.localeCompare(b.title); });
    var len = (c && c.length) || "Short", st = (c && c.status) || "planned";
    var pick = '<div class="full"><span class="lbl">Materials <small>' + (isSite ? "saved on the site; the Shelf shows this table under “Featured in”" : "one core rulebook and any number of supplements") + '</small></span><input type="search" id="cf" placeholder="Filter…" style="margin:6px 0"><div class="pl-pick" id="cpick">' +
      (avail.length ? avail.map(function (m) {
        var it = items.find(function (i) { return i.id === m.id; });
        return '<label data-t="' + esc((m.title + " " + (m.system || "")).toLowerCase()) + '"><input type="checkbox" value="' + m.id + '" ' + (it ? "checked" : "") + ">" + cov(m) + "<span>" + esc(m.title) + " <small>" + esc(m.type) + "</small></span>" +
          (isSite ? "<i></i>" : '<select data-r="' + m.id + '"><option value="core" ' + ((it ? it.role === "core" : m.type === "Core Rulebook") ? "selected" : "") + '>Core rules</option><option value="supp" ' + ((it ? it.role === "supp" : m.type !== "Core Rulebook") ? "selected" : "") + ">Supplement</option></select>") + "</label>";
      }).join("") : '<p class="pl-dim" style="padding:10px">Add materials first.</p>') + "</div></div>";
    open('<button type="button" class="x" data-close>×</button><h2>' + (isSite ? esc(c.name) : c ? "Edit campaign" : "New planned campaign") + "</h2>" +
      '<div class="pl-form">' + (isSite ? '<p class="full pl-dim">' + esc(c.label) + (c.sys ? " · " + esc(c.sys) : "") + ' · <a class="pl-shelf-link" href="' + (c.kind === "campaign" ? "/campaigns/" + esc(c.slug) + "/" : c.href) + '">Open on the site ↗</a></p>' :
        '<label class="f full">Name<input type="text" id="cn" value="' + esc(c && c.name) + '" placeholder="Working title…"></label>' +
        '<div class="full"><span class="lbl">Length</span><div class="pl-chips" id="cl">' + LENGTHS.map(function (l) { return '<button type="button" class="pl-chip ' + (len === l[0] ? "on" : "") + '" data-l="' + l[0] + '">' + l[0] + ' <span class="c">' + l[1] + "</span></button>"; }).join("") + "</div></div>" +
        '<div class="full"><span class="lbl">Status</span><div class="pl-chips" id="cs">' + ["planned", "running", "completed"].map(function (k) { return '<button type="button" class="pl-chip ' + (st === k ? "on" : "") + '" data-s="' + k + '">' + k[0].toUpperCase() + k.slice(1) + "</button>"; }).join("") + "</div></div>" +
        '<label class="f full">Pitch<textarea id="cp" rows="2">' + esc(c && c.pitch) + "</textarea></label>") + pick + "</div>" +
      '<div class="pl-foot-row"><button type="button" class="pl-btn ghost" data-close>Cancel</button><button type="button" class="pl-btn" id="csave">' + (c ? "Save" : "Create") + "</button></div>");
    if ($("#cl")) $("#cl").onclick = function (e) { var b = e.target.closest(".pl-chip"); if (!b) return; len = b.dataset.l; $$("#cl .pl-chip").forEach(function (x) { x.classList.toggle("on", x === b); }); };
    if ($("#cs")) $("#cs").onclick = function (e) { var b = e.target.closest(".pl-chip"); if (!b) return; st = b.dataset.s; $$("#cs .pl-chip").forEach(function (x) { x.classList.toggle("on", x === b); }); };
    $("#cf").oninput = function (e) { var q = e.target.value.toLowerCase(); $$("#cpick label").forEach(function (l) { l.style.display = l.dataset.t.indexOf(q) >= 0 ? "" : "none"; }); };
    $("#csave").onclick = async function () {
      var sel = $$("#cpick input:checked").map(function (i) { var r = $('[data-r="' + i.value + '"]'); var m = mat(i.value); return { id: i.value, role: r ? r.value : (m && m.type === "Core Rulebook" ? "core" : "supp") }; });
      if (isSite) {
        var before = {}; c.items.forEach(function (i) { before[i.id] = 1; });
        sel.filter(function (i) { return !before[i.id]; }).forEach(function (i) { addLog("Assigned <b>" + esc(mat(i.id).title) + "</b> to <b>" + esc(c.name) + "</b>"); });
        c.items = sel; close(); render(); toast("Saving…"); await commitItems(c); saveSoon(); toast("Saved. The Shelf updates once the site rebuilds.", 6000);
        return;
      }
      var name = $("#cn").value.trim();
      if (!name) { $("#cn").focus(); toast("Give it a name"); return; }
      var o = Object.assign({ id: uid(), added: Date.now() }, c || {}, { name: name, length: len, status: st, pitch: $("#cp").value.trim(), items: sel });
      if (st === "completed" && !o.done) o.done = Date.now();
      if (st === "planned") delete o.done;
      if (c) {
        var bf = {}; c.items.forEach(function (i) { bf[i.id] = 1; });
        sel.filter(function (i) { return !bf[i.id]; }).forEach(function (i) { addLog("Assigned <b>" + esc(mat(i.id).title) + "</b> to <b>" + esc(name) + "</b>"); });
        if (c.status !== st) addLog("Now " + st + ": <b>" + esc(name) + "</b>");
        Object.assign(c, o);
      } else { db.campaigns.push(o); addLog("Planned <b>" + esc(name) + "</b> (" + len + ")"); }
      saveSoon(); close(); render(); toast("Campaign saved");
    };
  }

  /* ---------- passed ---------- */
  function vPassed() {
    var list = db.materials.filter(function (m) { return m.pass; }).sort(function (a, b) { return b.pass.at - a.pass.at; });
    $("#pl-view").innerHTML = '<div class="pl-head"><h2>Passed on</h2></div>' +
      (list.length ? list.map(function (m) { return '<div class="pl-passrow" data-id="' + m.id + '">' + cov(m) + "<div><b>" + esc(m.title) + '</b> <span class="pl-dim">' + esc([m.type, m.system].filter(Boolean).join(" · ")) + '</span><div class="why">' + esc(m.pass.why || "") + "</div></div><time>" + fmtD(m.pass.at) + "</time></div>"; }).join("") : '<div class="pl-empty">Nothing passed on yet.</div>');
    $$("#pl-view .pl-passrow").forEach(function (r) { r.onclick = function () { showMaterial(r.dataset.id); }; });
  }

  /* ---------- log ---------- */
  function vLog() {
    var M = db.materials, c = counts(), tot = M.length || 1, owned = M.filter(function (m) { return m.own && m.own.length; }).length;
    var sysCount = {}; M.forEach(function (m) { if (m.system) sysCount[m.system] = (sysCount[m.system] || 0) + 1; });
    var topSys = Object.keys(sysCount).map(function (k) { return [k, sysCount[k]]; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 6), maxS = topSys[0] ? topSys[0][1] : 1;
    var byLen = LENGTHS.map(function (l) { return [l[0], db.campaigns.concat(site.filter(function (x) { return x.kind === 'oneshot'; }).map(function (x) { return { length: 'One-Shot' }; })).filter(function (x) { return x.length === l[0]; }).length]; }), maxL = Math.max.apply(null, [1].concat(byLen.map(function (x) { return x[1]; })));
    var byType = TYPES.map(function (t) { var r = { t: t }; ST.forEach(function (s) { r[s] = 0; }); M.filter(function (m) { return m.type === t; }).forEach(function (m) { r[status(m)]++; }); return r; }).filter(function (r) { return ST.some(function (s) { return r[s]; }); });
    var z = function (v) { return v ? "<td>" + v + "</td>" : '<td class="z">·</td>'; };
    $("#pl-view").innerHTML =
      '<div class="pl-band"><h2>State of the pile</h2><div class="pl-record"><div class="pl-rec">' +
      "<div><b>" + M.length + "</b><span>in the pile</span></div><div class=\"u\"><b>" + c.unread + "</b><span>unread</span></div><div class=\"a\"><b>" + c.unused + "</b><span>unused</span></div><div class=\"us\"><b>" + c.used + "</b><span>used</span></div><div class=\"us\"><b>" + c.reviewed + "</b><span>on the Shelf · " + c.usedNoRev + " used, not reviewed</span></div><div class=\"p\"><b>" + c.passed + "</b><span>passed</span></div><div><b>" + owned + "</b><span>owned · " + (M.length - owned) + " wishlist</span></div></div>" +
      '<div><h4>By status</h4><div class="pl-stack">' + ST.map(function (s) { return '<i style="width:' + c[s] / tot * 100 + "%;background:" + ST_COL[s] + '" title="' + s + ": " + c[s] + '"></i>'; }).join("") + '</div><div class="pl-legend">' + ST.map(function (s) { return '<span><i style="background:' + ST_COL[s] + '"></i>' + s + " " + c[s] + "</span>"; }).join("") + "</div>" +
      '<div class="pl-bars2"><div><h4>Top games</h4>' + (topSys.map(function (p) { return '<div class="pl-brow"><span>' + esc(p[0]) + '</span><span class="n">' + p[1] + '</span><div class="pl-track"><i style="width:' + p[1] / maxS * 100 + '%"></i></div></div>'; }).join("") || '<span style="opacity:.6;font-size:14px">No games yet</span>') + "</div>" +
      "<div><h4>Campaigns by length</h4>" + byLen.map(function (p) { return '<div class="pl-brow"><span>' + p[0] + '</span><span class="n">' + p[1] + '</span><div class="pl-track"><i style="width:' + p[1] / maxL * 100 + '%"></i></div></div>'; }).join("") + "</div></div></div></div></div>" +
      '<div class="pl-lowlog"><div><h3>By type</h3>' + (byType.length ? '<table class="pl-tt"><thead><tr><th>Type</th>' + ST.map(function (s) { return "<th>" + s + "</th>"; }).join("") + "</tr></thead><tbody>" + byType.map(function (r) { return "<tr><td>" + r.t + "</td>" + ST.map(function (s) { return z(r[s]); }).join("") + "</tr>"; }).join("") + "</tbody></table>" : '<p class="pl-dim">Nothing yet.</p>') + "</div>" +
      '<div><h3>Recent entries</h3><ul class="pl-feed">' + (db.log.slice(0, 20).map(function (l) { return "<li><time>" + fmtD(l.at) + "</time><span>" + l.t + "</span></li>"; }).join("") || '<li class="pl-dim">The log is blank.</li>') + "</ul></div></div>";
  }

  /* ---------- modal ---------- */
  var dlg = document.createElement("dialog");
  dlg.className = "pl-dlg"; dlg.innerHTML = '<div class="sheet" id="pl-sheet"></div>';
  document.body.appendChild(dlg);
  function open(html) { $("#pl-sheet").innerHTML = html; if (!dlg.open) dlg.showModal(); $("#pl-sheet").scrollTop = 0; $$("#pl-sheet [data-close]").forEach(function (b) { b.onclick = close; }); }
  function close() { dlg.close(); }
  function bind(sel, fn) { var e = $(sel, $("#pl-sheet")); if (e) e.onclick = fn; }
  dlg.addEventListener("click", function (e) { if (e.target === dlg) close(); });

  /* ---------- go ---------- */
  new MutationObserver(function () {
    var on = document.body.classList.contains("admin");
    if (on && !loaded) boot(); else if (!on && loaded) { clearTimeout(saveT); dirty = false; if (dlg.open) dlg.close(); gate(); }
  }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  // edit.js decides who is signed in once it has loaded; give it a moment, then show whichever page fits.
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { setTimeout(boot, 0); }); else setTimeout(boot, 0);
})();
