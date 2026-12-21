# Budget app — hand-off for hosting

A two-person (Sam / Melo) monthly budget tracker. Single file: `index.html`. Mobile-first. Keep the UI and behaviour exactly as is; only the data layer needs replacing.

## What must change to run outside claude.ai

The page was built as a claude.ai artifact. It gets its database from the claude.ai runtime:

```js
db = await window.claude?.use?.('db');
```

That API does not exist anywhere else. Provide a drop-in replacement object with the same surface, backed by a real database (Firebase Firestore is the closest match; Supabase also works). The page only uses:

| Call | Meaning |
|---|---|
| `db.doc(path).set(data)` | Create/replace a document |
| `db.doc(path).update(data)` | Merge fields into an existing document |
| `db.doc(path).delete()` | Delete a document |
| `db.doc(path).onSnapshot(cb)` | Live listener; `cb(snap)` with `snap.exists`, `snap.data()`, `snap.metadata.fromCache` |
| `db.collection(path).onSnapshot(cb, errCb)` | Live listener; `cb(snap)` with `snap.docs[]`, each having `.id` and `.data()` |

Firestore's web SDK matches this almost 1:1 (`doc/collection/set/update/delete/onSnapshot`), so a thin wrapper is enough. Also remove the trailing `<script type="module">` that references `self.claude?.hot` (claude.ai-only form restore; harmless but unused).

## Data model (paths)

Sam's data sits at the root, Melo's under `p/melo/`.

| Path | Kind | Fields |
|---|---|---|
| `config/main`, `p/melo/config/main` | doc | `start` ("YYYY-MM"), `cats[]` {id, name, target, fixed?, split?}, `goals[]` {id, name, target, saved} |
| `expenses`, `p/melo/expenses` | collection | date, month, amount, cat, share (1 or 0.5), note, source, createdAt, edited? |
| `income`, `p/melo/income` | collection | date, month, amount, src (work/gov/otherinc), note, createdAt |
| `allocations`, `p/melo/allocations` | collection | date, month, from ("pool" / cat id / "g:goalId"), to, amount, createdAt |
| `shared/data/paybacks` | collection | date, month, from ("sam"/"melo"), to, amount, createdAt |
| `auth/sam`, `auth/melo` | doc | `h` = SHA-256 hex of `"budget-v1:" + person + ":" + 4-digit code` |

`data/export.json` holds the current data, keyed by these paths. Import it before going live. PIN hashes are deliberately not included: each person creates a new code on first login.

## Security — required before putting this online

The 4-digit code is a client-side lock screen only. On a public host it does **not** protect the data: anyone who loads the page could read the database directly. Before deploying:

1. Put real authentication in front of the data (e.g. Firebase Auth with two accounts, Sam and Melo), and lock database rules so only those two accounts can read/write.
2. Keep the PIN screen as a convenience lock on top if wanted, but never rely on it.
3. Serve over HTTPS only.

## Behaviour notes (keep as is)

- Rollover: each category's available = monthly target × months since `start` − past spending + money moved in − moved out. Never resets.
- Split expenses (`share: 0.5`): the payer's half counts in their budget; the other half counts in the other person's budget in the same category id, and feeds the net balance between them.
- "Ready to assign" = income since `start` − monthly targets × months + net moves from the pool.
- Credit card payments are not expenses; they're recorded as a move to the card goal.
