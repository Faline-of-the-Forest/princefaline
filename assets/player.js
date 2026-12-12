/* Prince Faline's RPG Diaries — the floating music player.
   Plays the Spotify theme songs attached to campaign episodes: one campaign at a time,
   in episode order, looping forever. It lives outside <main>, so once something is
   playing, links between pages swap only the page content (see "page swaps" below) and
   the music carries on. Spotify's embed iFrame API does the actual playback.
   Look and feel: the CSS under "floating music player" in site.css (every colour and
   size is a --w-* variable on .pfp). */
(function () {
  "use strict";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var KEY = "pf-player";
  var MOBILE = "(max-width:600px)";
  var I = {
    play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4.2" height="14" rx="1.2"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.2"/></svg>',
    prev: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="2.4" height="14" rx="1"/><path d="M19 6.2v11.6a1 1 0 0 1-1.55.83L9.2 12.83a1 1 0 0 1 0-1.66l8.25-5.8A1 1 0 0 1 19 6.2z"/></svg>',
    next: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="16.6" y="5" width="2.4" height="14" rx="1"/><path d="M5 6.2v11.6a1 1 0 0 0 1.55.83l8.25-5.8a1 1 0 0 0 0-1.66l-8.25-5.8A1 1 0 0 0 5 6.2z"/></svg>',
    loop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12"/><path d="M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/></svg>',
    min: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 12h12"/></svg>',
    grip: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>',
    books: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="4" height="16" rx="1"/><rect x="10" y="4" width="4" height="16" rx="1"/><path d="M16.5 5.2l3.6-1 3 15.4-3.6 1z" transform="translate(-2 0)"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    expand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
    note: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9 17.5V6.2l11-2.7V15" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="6.5" cy="17.5" r="3"/><circle cx="17.5" cy="15.5" r="3"/></svg>',
    c: {
      tl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><rect x="5.5" y="5.5" width="6" height="5" rx="1" fill="currentColor"/></svg>',
      tr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><rect x="12.5" y="5.5" width="6" height="5" rx="1" fill="currentColor"/></svg>',
      bl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><rect x="5.5" y="13.5" width="6" height="5" rx="1" fill="currentColor"/></svg>',
      br: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><rect x="12.5" y="13.5" width="6" height="5" rx="1" fill="currentColor"/></svg>'
    }
  };
  var CORNER = { tl: "top left", tr: "top right", bl: "bottom left", br: "bottom right" };
  function CW() { return document.documentElement.clientWidth; }
  function mobile() { return window.matchMedia(MOBILE).matches; }

  // ---------- saved state ----------
  function loadSaved() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
  var saved = loadSaved();
  var st = {
    mode: saved.mode === "open" || saved.mode === "min" ? saved.mode : (mobile() ? "min" : "open"),
    r: typeof saved.r === "number" ? saved.r : null,      // distance from the right edge
    y: typeof saved.y === "number" ? saved.y : null,      // distance from the top
    camp: saved.camp || "", ep: saved.ep || 0,
    view: saved.view === "browse" ? "browse" : "queue",
    noHint: !!saved.noHint,
    playing: false, started: false, tries: 0, pos: 0, dur: 0
  };
  function save() { try { localStorage.setItem(KEY, JSON.stringify({ mode: st.mode, r: st.r, y: st.y, camp: st.camp, ep: st.ep, view: st.view, noHint: st.noHint })); } catch (e) {} }

  // ---------- playlists ----------
  var lists = [], listsP = null;
  function loadLists() {
    return listsP || (listsP = fetch("/playlists.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; }).then(function (d) { lists = d || []; render(); return lists; }));
  }
  function camp() { return lists.filter(function (c) { return c.slug === st.camp; })[0] || null; }
  function trackIdx(c) {
    if (!c) return -1;
    for (var i = 0; i < c.tracks.length; i++) if (c.tracks[i].ep === st.ep) return i;
    return c.tracks.length ? 0 : -1;
  }
  function track() { var c = camp(), i = trackIdx(c); return c && i >= 0 ? c.tracks[i] : null; }

  // ---------- Spotify ----------
  var api = null, apiWait = [], ctl = null, ctlMaking = false, ended = false, loadedAt = 0, wantPlay = false;
  function loadApi(cb) {
    if (api !== null) return cb(api);
    apiWait.push(cb);
    if (apiWait.length > 1) return;
    var done = false;
    var finish = function (a) { if (done) return; done = true; api = a; apiWait.splice(0).forEach(function (f) { f(a); }); };
    window.onSpotifyIframeApiReady = function (A) { finish(A); };
    var sc = document.createElement("script");
    sc.src = "https://open.spotify.com/embed/iframe-api/v1"; sc.async = true;
    sc.onerror = function () { finish(false); };
    document.head.appendChild(sc);
    setTimeout(function () { finish(false); }, 8000);
  }
  var ALLOW = "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture";
  function setProgress() { if (root) root.style.setProperty("--p", (st.dur > 0 ? Math.min(100, st.pos / st.dur * 100) : 0) + "%"); }
  function onUpdate(e) {
    var d = (e && e.data) || {};
    var was = st.playing;
    st.playing = !d.isPaused; st.pos = d.position || 0; st.dur = d.duration || 0;
    setProgress();
    if (Date.now() - loadedAt > 1500 && d.duration > 0) {
      // the song ran out: Spotify reports the position at the very end (and may still say "playing")
      if (d.position >= d.duration - 400 && !ended) { ended = true; step(1); return; }
      if (d.position < d.duration - 2500) ended = false;
    }
    if (was !== st.playing) render();
  }
  function startTrack(t, quiet) {
    ended = false; loadedAt = Date.now(); st.tries++; st.pos = 0; setProgress();
    var me = st.tries;
    if (ctl) {
      try { ctl.loadUri(t.uri); if (!quiet) ctl.play(); } catch (e) {}
      // if the browser refused to autoplay the next song, leave it paused and visible
      setTimeout(function () { if (me === st.tries && !st.playing) render(); }, 2500);
      return;
    }
    if (ctlMaking) { wantPlay = !quiet; return; }
    ctlMaking = true; wantPlay = !quiet;
    loadApi(function (A) {
      var slot = $("#pfp .pfp-slot");
      if (!A || !slot) {
        ctlMaking = false;
        // no Spotify API: a plain embed the visitor presses play on themselves
        if (slot) slot.innerHTML = '<iframe title="Spotify player" src="https://open.spotify.com/embed/' + t.uri.split(":")[1] + "/" + t.uri.split(":")[2] + '" allow="' + ALLOW + '" height="80" style="border:0;width:100%"></iframe>';
        return;
      }
      slot.innerHTML = "<div></div>";
      try {
        A.createController(slot.firstChild, { uri: t.uri, width: "100%", height: 80 }, function (c) {
          ctl = c; ctlMaking = false;
          var f = $("#pfp iframe"); if (f) f.setAttribute("allow", ALLOW);
          c.addListener("playback_update", onUpdate);
          c.addListener("ready", function () { if (wantPlay) { wantPlay = false; loadedAt = Date.now(); c.play(); } });
        });
      } catch (err) { ctlMaking = false; }
    });
  }
  function playIndex(c, i) {
    if (!c || !c.tracks[i]) return;
    st.camp = c.slug; st.ep = c.tracks[i].ep; st.started = true; st.playing = true;
    save(); render();
    startTrack(c.tracks[i]);
  }
  function step(d) {
    var c = camp(); if (!c) return;
    var n = c.tracks.length, i = trackIdx(c);
    playIndex(c, (i + d + n) % n);   // always loops
  }
  function toggle() {
    if (ctl) { try { ctl.togglePlay(); } catch (e) {} return; }
    var c = camp(); if (c) playIndex(c, Math.max(0, trackIdx(c)));
  }
  // previous: more than 3 seconds in, restart the song; otherwise go back one
  function prev() {
    if (ctl && st.pos > 3000) { try { ctl.seek(0); ctl.play(); } catch (e) {} ended = false; loadedAt = Date.now(); st.pos = 0; setProgress(); return; }
    step(-1);
  }
  // a song pill on a campaign page
  function playPill(b) {
    var slug = b.dataset.camp, ep = +b.dataset.ep;
    var go = function () {
      var c = lists.filter(function (x) { return x.slug === slug; })[0];
      var i = c ? c.tracks.map(function (t) { return t.ep; }).indexOf(ep) : -1;
      if (i < 0) return false;
      if (st.camp === slug && st.ep === ep && ctl) { toggle(); return true; }
      playIndex(c, i); return true;
    };
    if (go()) return;
    loadLists().then(function () { go(); });
  }

  // ---------- the widget ----------
  var root;
  function ib(a, label, icon, extra) { return '<button type="button" class="ib' + (extra || "") + '" data-a="' + a + '" data-k="' + a + '" aria-label="' + label + '">' + icon + "</button>"; }
  function build() {
    root = document.createElement("div");
    root.id = "pfp"; root.className = "pfp";
    root.innerHTML =
      '<section class="pfp-card" role="region" aria-label="Music player">' +
        '<div class="pfp-grab" aria-hidden="true"></div>' +
        '<header class="pfp-bar" data-drag>' +
          ib("grip", "Move player. Use arrow keys to move, or the dock buttons below", I.grip) +
          '<span class="t">Music player</span>' +
          '<button type="button" class="ib" data-a="browse" data-k="browse" aria-pressed="false" aria-label="Browse campaigns">' + I.books + "</button>" +
          '<button type="button" class="ib" data-a="min" data-k="min" aria-label="Minimize player">' + I.min + "</button>" +
          ib("expand", "Expand player", I.expand) +
        "</header>" +
        '<div class="pfp-mini">' +
          '<span class="pfp-art" aria-hidden="true"></span>' +
          ib("toggle", "Play", I.play, " play").replace('data-k="toggle"', 'data-k="mtoggle"') +
          '<span class="tx"><b class="mb"></b><span class="ms"></span></span>' +
          ib("next", "Next song", I.next).replace('data-k="next"', 'data-k="mnext"') +
          ib("expand", "Expand player", I.expand).replace('data-k="expand"', 'data-k="mexpand"') +
        "</div>" +
        '<div class="pfp-now"><span class="pfp-art" aria-hidden="true"></span><div><p class="kick"></p><p class="ep"></p><p class="sub"></p></div></div>' +
        '<div class="pfp-empty"><div class="disc" aria-hidden="true"></div><h3>Pick a campaign playlist</h3></div>' +
        '<div class="pfp-slot" aria-label="Spotify player"></div>' +
        '<p class="pfp-hint"><span class="ht">Hearing 30-second clips? <a href="https://accounts.spotify.com/login" target="_blank" rel="noopener">Log in to Spotify</a> for full songs.</span>' + ib("nohint", "Dismiss", I.close) + "</p>" +
        '<div class="pfp-ctl"><span class="pfp-pos"></span>' +
          ib("prev", "Previous song", I.prev) + ib("toggle", "Play", I.play, " play") + ib("next", "Next song", I.next) +
          '<span class="pfp-loop" title="Playlist loops">' + I.loop + "Loops</span></div>" +
        '<div class="pfp-tabs" role="tablist">' +
          '<button type="button" role="tab" data-a="vq" data-k="vq" aria-selected="true">Queue</button>' +
          '<button type="button" role="tab" data-a="vb" data-k="vb" aria-selected="false">Browse campaigns</button></div>' +
        '<ul class="pfp-list"></ul>' +
        '<div class="pfp-foot"><span class="grow">Dock to</span>' +
          ["tl", "tr", "bl", "br"].map(function (k) { return '<button type="button" class="ib" data-a="dock" data-c="' + k + '" data-k="d' + k + '" aria-label="Dock to ' + CORNER[k] + ' corner">' + I.c[k] + "</button>"; }).join("") + "</div>" +
        '<div class="pfp-prog" aria-hidden="true"><i></i></div>' +
      "</section>";
    document.body.appendChild(root);

    var moved = false;
    // a drag that started on a bar button must not also click it
    root.addEventListener("click", function (e) { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
    root.addEventListener("click", function (e) {
      var b = e.target.closest("[data-a]");
      if (b) {
        var a = b.dataset.a;
        if (a === "toggle") toggle();
        else if (a === "next") step(1);
        else if (a === "prev") prev();
        else if (a === "min") { setMode("min"); focusKey(["expand", "mexpand"]); }
        else if (a === "expand") { setMode("open"); focusKey(["min", "browse"]); }
        else if (a === "browse") { if (camp()) { st.view = st.view === "browse" ? "queue" : "browse"; save(); render(); } }
        else if (a === "vq") { st.view = "queue"; save(); render(); }
        else if (a === "vb") { st.view = "browse"; save(); render(); }
        else if (a === "dock") dock(b.dataset.c);
        else if (a === "nohint") { st.noHint = true; save(); render(); }
        return;
      }
      var q = e.target.closest("[data-ti]"); if (q) { var c = camp(); if (c) playIndex(c, +q.dataset.ti); return; }
      var r = e.target.closest("[data-ci]"); if (r) {
        var cc = lists[+r.dataset.ci]; if (!cc) return;
        if (cc.slug === st.camp) { st.view = "queue"; save(); render(); }
        else { st.view = "queue"; playIndex(cc, 0); }
      }
    });
    initDrag(function () { moved = true; }, function () { moved = false; });
    addEventListener("resize", place);
    window.matchMedia(MOBILE).addEventListener("change", function () { render(); place(); });
  }
  function focusKey(keys) {
    for (var i = 0; i < keys.length; i++) { var f = $('[data-k="' + keys[i] + '"]', root); if (f && f.offsetParent !== null) { f.focus(); return; } }
  }
  function setMode(m) { st.mode = m; save(); render(); place(); }

  function artHtml(c) { return c && c.art ? '<img src="' + esc(c.art) + '" alt="">' : I.note; }
  function eq(p) { return '<span class="eq' + (p ? "" : " paused") + '" aria-hidden="true"><i></i><i></i><i></i></span>'; }
  function render() {
    if (!root) return;
    var fk = document.activeElement && root.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    var c = camp(), t = track(), mob = mobile(), browse = st.view === "browse" || !c;
    root.dataset.mode = st.mode; root.dataset.has = c && t ? "1" : "0";
    $$(".pfp-now .pfp-art, .pfp-mini .pfp-art", root).forEach(function (a) { var u = t && t.img || c && c.art || ""; if (a.dataset.u !== u) { a.dataset.u = u; a.innerHTML = artHtml({ art: u }); } });
    $(".kick", root).textContent = c && t ? c.name + " · Episode " + t.ep : "";
    $(".ep", root).textContent = t ? (t.epTitle || "Episode " + t.ep) : "";
    $(".sub", root).textContent = t ? t.title + " · " + t.artist : "";
    $(".mb", root).textContent = t ? (mob ? t.title : (t.epTitle || "Episode " + t.ep)) : "Music player";
    $(".ms", root).textContent = t ? (mob ? c.name + " · Ep " + t.ep : c.name + " · Ep " + t.ep) : "Pick a campaign playlist";
    $(".pfp-pos", root).textContent = c ? (trackIdx(c) + 1) + " / " + c.tracks.length : "";
    $$('[data-a="toggle"]', root).forEach(function (b) { b.innerHTML = st.playing ? I.pause : I.play; b.setAttribute("aria-label", st.playing ? "Pause" : "Play"); });
    var mb = $('[data-a="min"]', root); mb.innerHTML = mob ? I.down : I.min; mb.setAttribute("aria-label", mob ? "Collapse player" : "Minimize player");
    var bb = $('[data-a="browse"]', root); bb.setAttribute("aria-pressed", c && browse ? "true" : "false");
    $$(".pfp-tabs button", root).forEach(function (b) { b.setAttribute("aria-selected", String((b.dataset.a === "vb") === browse)); });
    $(".pfp-hint", root).hidden = st.noHint || !c;
    var list = $(".pfp-list", root);
    list.setAttribute("aria-label", browse ? "Campaigns with songs" : "Queue for " + (c ? c.name : ""));
    if (browse) {
      list.innerHTML = lists.length ? lists.map(function (x, i) {
        var cur = x.slug === st.camp;
        return '<li><button type="button" class="row" data-ci="' + i + '" data-k="c' + i + '"' + (cur ? ' aria-current="true"' : "") + '><span class="pfp-art" aria-hidden="true">' + artHtml(x) + '</span><span class="tx"><b>' + esc(x.name) + "</b><span>" + x.tracks.length + (x.tracks.length === 1 ? " song" : " songs") + (cur ? " · Now playing" : "") + "</span></span>" + (cur ? eq(st.playing) : "") + "</button></li>";
      }).join("") : '<li><p style="padding:10px;color:var(--w-muted)">No songs yet.</p></li>';
    } else {
      list.innerHTML = c.tracks.map(function (x, i) {
        var cur = t && x.ep === t.ep;
        return '<li><button type="button" class="row" data-ti="' + i + '" data-k="q' + i + '"' + (cur ? ' aria-current="true"' : "") + '><span class="n">' + (cur ? eq(st.playing) : x.ep) + '</span><span class="tx"><b>' + esc(x.epTitle || "Episode " + x.ep) + "</b><span>" + esc(x.title) + " · " + esc(x.artist) + "</span></span></button></li>";
      }).join("");
    }
    if (fk) { var f = $('[data-k="' + fk + '"]', root); if (f && f !== document.activeElement && f.offsetParent !== null) f.focus(); }
    paintPills(); place();
  }
  // pills on the page: red while their song plays
  function paintPills() {
    var t = track();
    $$(".song-btn[data-camp]").forEach(function (b) {
      var on = !!(t && st.playing && b.dataset.camp === st.camp && +b.dataset.ep === t.ep);
      b.classList.toggle("on", on); b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  // ---------- position and dragging ----------
  // Saved as distances from the right and top edges, then clamped into the viewport.
  function clampPos(r, y) {
    var w = root.offsetWidth, h = root.offsetHeight;
    return { r: Math.max(8, Math.min(CW() - w - 8, r)), y: Math.max(72, Math.min(innerHeight - h - 8, y)) };
  }
  function place() {
    if (!root) return;
    if (mobile()) { root.style.left = root.style.right = root.style.top = ""; return; }
    var p = clampPos(st.r == null ? 16 : st.r, st.y == null ? 80 : st.y);
    root.style.left = "auto"; root.style.right = p.r + "px"; root.style.top = p.y + "px";
  }
  function dock(c) {
    var w = root.offsetWidth, h = root.offsetHeight;
    st.r = c.charAt(1) === "l" ? CW() - w - 16 : 16;
    st.y = c.charAt(0) === "t" ? 80 : innerHeight - h - 16;
    save(); place();
  }
  function initDrag(onMove, onEnd) {
    var drag = null;
    root.addEventListener("pointerdown", function (e) {
      var bar = e.target.closest("[data-drag]");
      if (!bar || mobile() || e.button) return;
      var btn = e.target.closest("button"); if (btn && btn.dataset.a !== "grip") return;
      var rc = root.getBoundingClientRect();
      drag = { dx: e.clientX - rc.left, dy: e.clientY - rc.top, sx: e.clientX, sy: e.clientY, bar: bar, id: e.pointerId, on: false };
    });
    root.addEventListener("pointermove", function (e) {
      if (!drag) return;
      if (!drag.on) {
        if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return;
        drag.on = true; onMove(); root.classList.add("dragging");
        try { drag.bar.setPointerCapture(drag.id); } catch (x) {}
      }
      var w = root.offsetWidth;
      var p = clampPos(CW() - (e.clientX - drag.dx + w), e.clientY - drag.dy);
      st.r = p.r; st.y = p.y; place();
    });
    function end() {
      if (!drag) return;
      var was = drag.on; drag = null; root.classList.remove("dragging");
      if (was) { save(); setTimeout(onEnd, 0); }
    }
    root.addEventListener("pointerup", end); root.addEventListener("pointercancel", end);
    root.addEventListener("keydown", function (e) {
      if (!e.target.dataset || e.target.dataset.a !== "grip") return;
      var d = { ArrowLeft: [24, 0], ArrowRight: [-24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24] }[e.key];
      if (!d) return;
      e.preventDefault();
      var rc = root.getBoundingClientRect();
      var p = clampPos(CW() - rc.right + d[0], rc.top + d[1]);
      st.r = p.r; st.y = p.y; save(); place();
    });
  }

  // ---------- page swaps ----------
  // Once something has played, ordinary links fetch the next page and replace only <main>
  // (plus the title and the nav highlight), so the player, and its music, never reload.
  // Anything unusual (other asset versions, the Pile, the game apps, errors) falls back
  // to a normal page load, which stops the music.
  var curUrl = location.pathname + location.search;
  function assetSet(doc) {
    return $$('link[rel="stylesheet"][href], script[src]', doc.head).map(function (n) { return n.getAttribute("href") || n.getAttribute("src"); }).sort().join("|");
  }
  var mySet = assetSet(document);
  function eligible(a, e) {
    if (!st.started || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
    if (a.target && a.target !== "_self") return false;
    if (a.hasAttribute("download") || a.closest("[data-nopjax]")) return false;
    if (a.matches("a.shot[data-shot]")) return false;
    var u = new URL(a.href, location.href);
    if (u.origin !== location.origin) return false;
    if (u.pathname === location.pathname && u.search === location.search) return false;   // same page / anchor
    if (/^\/(pile|admin|api|games\/(tokyo|dont))/.test(u.pathname) || /\.[a-z0-9]{2,5}$/i.test(u.pathname)) return false;
    return u;
  }
  function swap(u, push) {
    return fetch(u.pathname + u.search, { headers: { accept: "text/html" } }).then(function (res) {
      if (!res.ok || !/text\/html/.test(res.headers.get("content-type") || "")) throw new Error("no");
      return res.text().then(function (html) { return { html: html, url: new URL(res.url) }; });
    }).then(function (r) {
      var doc = new DOMParser().parseFromString(r.html, "text/html");
      var main = $("#app", doc);
      if (!main || assetSet(doc) !== mySet || $("script[src]", main)) throw new Error("different page shell");
      document.title = doc.title;
      var nav = $(".nav"), nn = $(".nav", doc); if (nav && nn) nav.innerHTML = nn.innerHTML;
      var cur = $("#app"); cur.innerHTML = main.innerHTML;
      if (push) history.pushState({ pf: 1 }, "", r.url.pathname + r.url.search + r.url.hash);
      curUrl = r.url.pathname + r.url.search;
      var h = r.url.hash && document.getElementById(decodeURIComponent(r.url.hash.slice(1)));
      if (h) h.scrollIntoView(); else window.scrollTo(0, 0);
      if (window.pfPageInit) window.pfPageInit();
      paintPills();
      var s = $("#results"); if (s) s.hidden = true;
      document.dispatchEvent(new CustomEvent("pf:navigated"));
      if (!lists.length) loadLists();
    }).catch(function () { location.href = u.href; });
  }
  document.addEventListener("click", function (e) {
    var pill = e.target.closest && e.target.closest(".song-btn[data-camp]");
    if (pill) { e.preventDefault(); playPill(pill); return; }
    var a = e.target.closest && e.target.closest("a[href]");
    if (!a) return;
    var u = eligible(a, e);
    if (!u) return;
    e.preventDefault();
    swap(u, true);
  });
  addEventListener("popstate", function () {
    if (!st.started) return;
    if (location.pathname + location.search === curUrl) return;   // only the #hash changed
    swap(new URL(location.href), false);
  });

  // ---------- go ----------
  function init() {
    build();
    render(); place();
    // restore the last song, loaded but paused (browsers need a click before sound)
    loadLists().then(function () { var t = track(); if (t && !st.started) startTrack(t, true); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();

  window.pfPlayer = { play: playPill, state: st };
})();
