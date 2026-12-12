/* Prince Faline's RPG Diaries — the theme-song player.
   On a campaign page, clicking an episode's song pill opens a small player in the top right
   corner. It plays that campaign's songs one after another, in episode order, and loops.
   The songs come straight from the pills on the page. Spotify's embed does the playback
   (play, pause, seek), so the player only adds the song list. Leaving the page ends it.
   Look: the CSS under "theme-song player" in site.css (--w-* variables on .pfp). */
(function () {
  "use strict";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var HINT_KEY = "pf-player-hint";
  var ALLOW = "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture";
  var I = {
    min: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 12h12"/></svg>',
    expand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'
  };

  var root = null, ctl = null, making = false, wantPlay = false;
  var list = [], idx = 0, slug = "", playing = false, minimized = false, ended = false, loadedAt = 0, hint = true;
  try { hint = localStorage.getItem(HINT_KEY) !== "1"; } catch (e) {}

  // the page's song pills, in episode order
  function pagePills() { return $$(".song-btn[data-camp]"); }
  function readList() {
    return pagePills().map(function (b) {
      var m = (b.dataset.embed || "").match(/embed\/(track|album|playlist)\/([A-Za-z0-9]+)/);
      var li = b.closest("li");
      var h = li && $("h3", li), img = li && $(".pic img, img", li);
      return { ep: +b.dataset.ep, uri: m ? "spotify:" + m[1] + ":" + m[2] : "", title: b.dataset.title || "", artist: b.dataset.artist || "",
        epTitle: h ? h.textContent.trim() : "", img: img ? img.getAttribute("src") : "", btn: b };
    }).filter(function (t) { return t.uri; });
  }

  // ---------- Spotify ----------
  var api = null, apiWait = [];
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
  function onUpdate(e) {
    var d = (e && e.data) || {};
    var was = playing;
    playing = !d.isPaused;
    if (Date.now() - loadedAt > 1500 && d.duration > 0) {
      // the song ran out: Spotify reports the position at the very end (and may still say "playing")
      if (d.position >= d.duration - 400 && !ended) { ended = true; go((idx + 1) % list.length); return; }
      if (d.position < d.duration - 2500) ended = false;
    }
    if (was !== playing) render();
  }
  function load(t) {
    ended = false; loadedAt = Date.now();
    if (ctl) { try { ctl.loadUri(t.uri); ctl.play(); } catch (e) {} return; }
    if (making) { wantPlay = true; return; }
    making = true; wantPlay = true;
    loadApi(function (A) {
      var slot = root && $(".pfp-slot", root);
      if (!slot) { making = false; return; }
      if (!A) {   // no Spotify API: a plain embed the visitor presses play on themselves
        making = false;
        var p = t.uri.split(":");
        slot.innerHTML = '<iframe title="Spotify player" src="https://open.spotify.com/embed/' + p[1] + "/" + p[2] + '" allow="' + ALLOW + '" height="80"></iframe>';
        return;
      }
      slot.innerHTML = "<div></div>";
      try {
        A.createController(slot.firstChild, { uri: t.uri, width: "100%", height: 80 }, function (c) {
          making = false;
          if (!root) { try { c.destroy(); } catch (e) {} return; }   // closed while it was loading
          ctl = c;
          var f = $("iframe", root); if (f) f.setAttribute("allow", ALLOW);
          c.addListener("playback_update", onUpdate);
          c.addListener("ready", function () { if (wantPlay) { wantPlay = false; loadedAt = Date.now(); c.play(); } });
        });
      } catch (err) { making = false; }
    });
  }
  function go(i) {
    if (!list[i]) return;
    idx = i; playing = true; render(); load(list[i]);
  }

  // ---------- the widget ----------
  function open() {
    if (root) return;
    root = document.createElement("div");
    root.id = "pfp"; root.className = "pfp";
    root.innerHTML =
      '<section class="pfp-card" role="region" aria-label="Theme songs">' +
        '<header class="pfp-bar"><span class="t">Theme songs</span>' +
          '<button type="button" class="ib" data-a="min" aria-label="Minimize player">' + I.min + "</button>" +
          '<button type="button" class="ib" data-a="close" aria-label="Close player and stop the music">' + I.close + "</button></header>" +
        '<div class="pfp-now"><span class="pfp-art" aria-hidden="true"></span><div><p class="kick"></p><p class="ep"></p><p class="sub"></p></div></div>' +
        '<div class="pfp-slot" aria-label="Spotify player"></div>' +
        '<p class="pfp-hint"><span class="ht">Hearing 30-second clips? <a href="https://accounts.spotify.com/login" target="_blank" rel="noopener">Log in to Spotify</a> for full songs.</span>' +
          '<button type="button" class="ib" data-a="nohint" aria-label="Dismiss">' + I.close + "</button></p>" +
        '<ul class="pfp-list" aria-label="Songs in this campaign"></ul>' +
      "</section>";
    document.body.appendChild(root);
    root.addEventListener("click", function (e) {
      var b = e.target.closest("[data-a]");
      if (b) {
        var a = b.dataset.a;
        if (a === "min") { minimized = !minimized; render(); var m = $('[data-a="min"]', root); if (m) m.focus(); }
        else if (a === "close") close();
        else if (a === "nohint") { hint = false; try { localStorage.setItem(HINT_KEY, "1"); } catch (x) {} render(); }
        return;
      }
      var r = e.target.closest("[data-i]"); if (r) go(+r.dataset.i);
    });
  }
  function close() {
    if (ctl) { try { ctl.destroy(); } catch (e) {} }
    ctl = null; making = false; wantPlay = false; playing = false; list = []; slug = "";
    if (root) root.remove();
    root = null; paintPills();
  }
  function render() {
    if (!root) return;
    var t = list[idx]; if (!t) return;
    var fk = document.activeElement && root.contains(document.activeElement) ? document.activeElement.dataset.i : null;
    root.dataset.mode = minimized ? "min" : "open";
    var m = $('[data-a="min"]', root);
    m.innerHTML = minimized ? I.expand : I.min; m.setAttribute("aria-label", minimized ? "Expand player" : "Minimize player");
    var cname = document.title.split(" \u2014 ")[0];
    $(".kick", root).textContent = (cname ? cname.trim() + " · " : "") + "Episode " + t.ep;
    $(".ep", root).textContent = t.epTitle || "Episode " + t.ep;
    $(".sub", root).textContent = t.title + " · " + t.artist;
    var art = $(".pfp-art", root);
    if (art.dataset.u !== t.img) { art.dataset.u = t.img; art.innerHTML = t.img ? '<img src="' + esc(t.img) + '" alt="">' : ""; }
    $(".pfp-hint", root).hidden = !hint;
    $(".pfp-list", root).innerHTML = list.map(function (x, i) {
      var cur = i === idx;
      return '<li><button type="button" class="row" data-i="' + i + '"' + (cur ? ' aria-current="true"' : "") + '><span class="n">' +
        (cur ? '<span class="eq' + (playing ? "" : " paused") + '" aria-hidden="true"><i></i><i></i><i></i></span>' : x.ep) +
        '</span><span class="tx"><b>' + esc(x.epTitle || "Episode " + x.ep) + "</b><span>" + esc(x.title) + " · " + esc(x.artist) + "</span></span></button></li>";
    }).join("");
    if (fk != null) { var f = $('[data-i="' + fk + '"]', root); if (f) f.focus(); }
    paintPills();
  }
  // pills on the page: red while their song plays
  function paintPills() {
    var cur = root && list[idx];
    pagePills().forEach(function (b) {
      var on = !!(cur && playing && +b.dataset.ep === cur.ep);
      b.classList.toggle("on", on); b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  // a song pill on the campaign page
  document.addEventListener("click", function (e) {
    var pill = e.target.closest && e.target.closest(".song-btn[data-camp]");
    if (!pill) return;
    e.preventDefault();
    var cs = pill.dataset.camp, ep = +pill.dataset.ep;
    if (root && ctl && slug === cs && list[idx] && list[idx].ep === ep) { try { ctl.togglePlay(); } catch (x) {} return; }
    var fresh = readList();
    var i = fresh.map(function (t) { return t.ep; }).indexOf(ep);
    if (i < 0) return;
    list = fresh; slug = cs; open(); minimized = false; go(i);
  });
})();
