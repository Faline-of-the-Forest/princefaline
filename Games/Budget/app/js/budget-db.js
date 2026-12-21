// Drop-in replacement for the claude.ai `db` object, backed by the site's
// Firestore project. Every path the page uses is namespaced under bud/v1/ so it
// can't collide with the games (the 2-segment prefix keeps doc/collection parity).
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, sendPasswordResetEmail, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-auth.js";
import { getFirestore, doc, collection, setDoc, updateDoc, deleteDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";

const app = initializeApp({
  apiKey: "AIzaSyBtSl-JLAEJZ5dpr5jym6-F11O7arj0Sso",
  authDomain: "princefaline.firebaseapp.com",
  projectId: "princefaline",
  storageBucket: "princefaline.firebasestorage.app",
  messagingSenderId: "432852695636",
  appId: "1:432852695636:web:d9965920d0fa0c7af78bc1"
}, "budget");
const auth = getAuth(app);
const fs = getFirestore(app);
// Email + password sign-in. Only the accounts allowed by firestore.rules can read or write.
const ready = new Promise((res) => {
  let box = null;
  const show = () => {
    if (box) return;
    box = document.createElement("div");
    box.style.cssText = "position:fixed;inset:0;z-index:99;display:grid;place-items:center;padding:24px;background:var(--bg,#fff);color:var(--ink,#0b0b0b);font:16px Inter,system-ui,sans-serif";
    box.innerHTML = '<form style="width:100%;max-width:340px;display:grid;gap:12px"><h1 style="margin:0 0 4px;font-family:\'Space Grotesk\',Inter,sans-serif">Budget</h1>'
      + '<input name="e" type="email" autocomplete="username" placeholder="Email" required style="padding:12px;border:1px solid var(--line,#ddd);border-radius:10px;background:var(--card,#f6f6f6);color:inherit;font:inherit">'
      + '<input name="p" type="password" autocomplete="current-password" placeholder="Password" required style="padding:12px;border:1px solid var(--line,#ddd);border-radius:10px;background:var(--card,#f6f6f6);color:inherit;font:inherit">'
      + '<button style="padding:12px;border:0;border-radius:10px;background:#b8f5d0;color:#0b0b0b;font:600 16px Inter,system-ui,sans-serif">Sign in</button>'
      + '<a href="#" id="bf" style="font-size:14px;color:var(--mut,#6b6b6b)">Forgot password?</a><div id="bm" style="font-size:14px;min-height:20px"></div></form>';
    document.body.appendChild(box);
    const f = box.querySelector("form"), m = box.querySelector("#bm");
    f.onsubmit = async (ev) => {
      ev.preventDefault(); m.textContent = "Signing in…";
      try { await signInWithEmailAndPassword(auth, f.e.value.trim(), f.p.value); }
      catch (e) { m.textContent = "Wrong email or password."; }
    };
    box.querySelector("#bf").onclick = async (ev) => {
      ev.preventDefault();
      if (!f.e.value.trim()) { m.textContent = "Enter your email first."; return; }
      try { await sendPasswordResetEmail(auth, f.e.value.trim()); } catch (e) {}
      m.textContent = "If that account exists, a reset email is on its way.";
    };
  };
  onAuthStateChanged(auth, (u) => { if (u && u.isAnonymous) { signOut(auth); return; } if (u) { if (box) { box.remove(); box = null; } res(u); } else if (document.body) show(); else addEventListener("DOMContentLoaded", show); });
});
const P = (p) => "bud/v1/" + String(p).replace(/^\/+|\/+$/g, "");

window.budgetDb = {
  doc: (p) => ({
    set: async (d) => { await ready; return setDoc(doc(fs, P(p)), d); },
    update: async (d) => { await ready; return updateDoc(doc(fs, P(p)), d); },
    delete: async () => { await ready; return deleteDoc(doc(fs, P(p))); },
    onSnapshot: (cb, err) => { let un = () => {}, dead = false; ready.then(() => { if (!dead) un = onSnapshot(doc(fs, P(p)), { includeMetadataChanges: true }, cb, err || ((e) => console.error("[budget]", p, e))); }); return () => { dead = true; un(); }; }
  }),
  collection: (p) => ({
    onSnapshot: (cb, err) => { let un = () => {}, dead = false; ready.then(() => { if (!dead) un = onSnapshot(collection(fs, P(p)), cb, err || ((e) => console.error("[budget]", p, e))); }); return () => { dead = true; un(); }; }
  })
};
window.dispatchEvent(new Event("budget-db-ready"));
