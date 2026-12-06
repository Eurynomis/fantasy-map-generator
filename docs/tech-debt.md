# Tech debt

Found in the code-health check of 2026-12-06 (data safety first, then hidden bugs, then debt). The urgent, easy items were
fixed in the same pass (list at the end); what is below is left for you to choose from.

Score = (Impact + Risk) × (6 − Effort), each 1–5. Higher means do it sooner. Sorted by risk to the user's maps first, then score.

## A. Risk to saved maps or edits

| # | Item | Risk | Impact | Effort | Score |
| --- | --- | --- | --- | --- | --- |
| A1 ✅ | Autosave / safe-to-leave logic lives in `main.ts`, so no test reaches it | 4 | 4 | 3 | 24 |
| A2 | Every per-cell layer is copied by hand in six places (adding one can silently drop it from undo or the file) | 4 | 4 | 3 | 24 |
| A3 | IndexedDB has no `onversionchange` handler | 3 | 3 | 1 | 30 |
| A4 | A repaired map is saved over the stored text on its first edit | 2 | 4 | 2 | 24 |
| A5 | Inspector handlers use `findSettlement(...)!` | 2 | 2 | 1 | 20 |
| A6 | A map deleted in one tab comes back when another tab saves it | 2 | 2 | 2 | 16 |
| A7 | `library.rename` queues the title change before parsing the stored text | 2 | 2 | 1 | 20 |

**A1. (Done: `io/autosave.ts`, `tests/autosave.test.ts`.) The save path had no unit test.** `storeWorld` / `storeNow` / `saveNow` / `safeToLeave` (save queue, conflict copy,
"storage full" prompt, `editSeq`) sit in `main.ts` next to DOM code, so only a browser run exercises them. The library
underneath (`MapLibrary`, conflict check, atomic transaction) is tested. *Proposal:* move the queue, `known` stamps and
`safeToLeave` into `io/autosave.ts` as a class that takes `library`, `getWorld`, `confirm` and `toast`; test it with
`fake-indexeddb` (two instances = two tabs; a library whose `save` rejects with `QuotaExceededError`).

**A2. New per-cell layer = six edits.** `sculpt`, `claims`, `locks`, `fiefClaims` each appear in `World`, `history.ts`
(snapshot, `Entry`, `record`, `replace`, `restored`, a near-identical `…Diff` method each), `project.ts` (save + load),
`rederiveWorld`, `rerollWorld` and `sketchWorld`. Forgetting one gives "not undone" or "not saved" with no error. The
fuzz test (`tests/fuzz-roundtrip.test.ts`) would catch it only if its edit set touches the layer. *Proposal:* a table
`LAYERS = [{ key: 'claims', ctor: Int8Array, … }]` that history, project and the copy-through helpers loop over, plus a
`carry(world)` helper for the `...(world.x ? { x } : {})` spreads in `world.ts`.

**A3. `onversionchange`.** If `DB_VERSION` is ever raised, an open old tab blocks the upgrade ("the map store is busy in
another tab"). Add `db.onversionchange = () => { db.close(); this.db = null; }` in `MapLibrary.open`. Nothing breaks today.

**A4. First edit after a repaired open overwrites the stored text.** The text as stored is put aside as
"… (before repair)" first (once), so nothing is lost for good, but those copies pile up in My maps if the user never
cleans them. *Proposal:* show them in a "needs a look" group in the list, and offer "Download raw data" on them.

**A5. `findSettlement(...)!`** in `ui/inspector.ts` (lines ~244–282) throws a `TypeError` in a click handler if the
settlement vanished while its card was open (undo behind the card). No data is lost; add a helper that closes the card.

**A6. Deleted elsewhere, resurrected.** `deletedIds` is per tab, so a tab that still holds a deleted map saves it again.
This is the safe direction (work is never lost) but surprising. *Proposal:* when `put` finds no entry for an id this tab
had saved before (`known` has a stamp), fork to a new id instead of reviving it, and say so.

**A7. `rename`.** `meta.put` is queued before `JSON.parse(row.json)`; a damaged stored text leaves the list title changed
and the project title not. Parse first, then write both.

## B. Hidden-bug candidates (not reproduced as data loss)

| # | Item | Risk | Impact | Effort | Score |
| --- | --- | --- | --- | --- | --- |
| B1 | Automatic house ranks can be stale until the next re-derive | 1 | 2 | 2 | 12 |
| B2 | `editRng` is seeded from `Date.now()` | 1 | 2 | 2 | 12 |
| B3 | Page-thread fallback of a failed worker can freeze a Huge map for seconds | 2 | 3 | 3 | 15 |
| B4 | Worker/render background failures are only logged | 2 | 2 | 2 | 16 |

**B1.** Adding a town or changing a town's rank (not a house seat) leaves the automatic ranks of houses as they were; the
next political edit or re-opening the map recomputes them (the file stores them only as a hint). The fuzz test ignores
automatic ranks for this reason. *Proposal:* recompute ranks (`assignTiers`) at the end of those two edits (cheap, no Dijkstra).

**B2.** Names suggested for new towns differ from run to run (`Date.now()`). Redo is safe (it restores stored text), but
no test can replay an edit sequence. *Proposal:* an injectable clock for tests.

**B3.** If the Web Worker dies, `commitAsync` / undo / redo now fall back to `rederiveWorld` on the page (they used to leave
the map half re-derived). On a Huge map that takes a few seconds on the page thread. Acceptable; a "working…" note would help.

**B4.** `renderer.ts` / `worker/client.ts` used to swallow background failures completely; they now `console.warn`. A user
would still see only missing roads/trees. *Proposal:* one toast "Some details could not be drawn — reload the page" once per session.

## C. Size, duplication, tests

| # | Item | Risk | Impact | Effort | Score |
| --- | --- | --- | --- | --- | --- |
| C1 | Four files over 1300 lines: `ui/tools.ts` 2000, `render/renderer.ts` 1740, `main.ts` 1500, `ui/inspector.ts` 1340 | 2 | 4 | 4 | 12 |
| C2 | Slow tests: `houses` 8.9 s, `sketch` 7.9 s, `fuzz` 6 s, `edit-render` 3.2 s, `tuning` 3.2 s | 1 | 3 | 2 | 16 |
| C3 | Big fuzz run is manual only | 2 | 3 | 1 | 25 |
| C4 ✅ | New safety messages have no Thai text | 1 | 2 | 1 | 15 |
| C5 ✅ | `window.confirm` text is not translated | 1 | 1 | 1 | 10 |

**C1.** Split along what already exists: `ui/tools.ts` → one file per tool family (brush, realm/fief, notes, sketch);
`main.ts` → `panel/generate.ts`, `panel/reroll.ts`, `io/autosave.ts` (also fixes A1), `panel/export.ts`; `inspector.ts` →
settlement / realm / house cards; `renderer.ts` → frame cache, overlays, export. Do one file at a time with the test
suite and the fuzz run as the safety net. Not a big-bang refactor.

**C2.** `houses.test.ts` and `sketch.test.ts` generate several 200×140 worlds; share one world per file (`beforeAll`) and
use 128×88 where the size does not matter. The suite takes ~32 s wall / ~70 s CPU.

**C3.** CI runs 3 fuzz seeds. `FUZZ_SEEDS=150 FUZZ_FROM=<n> npx vitest run tests/fuzz-roundtrip.test.ts` (about 5 minutes) is
worth a scheduled weekly CI job with a rotating `FUZZ_FROM`.

**C4/C5. (Done: `tests/i18n-repairs.test.ts` reads the loader's source and fails on a repair note with no Thai text.)** Add Thai strings to `src/i18n/th/main.ts` / `storage.ts` for the repair messages, the "changed in another tab" toast and the
"found at most 64 realms" tooltips (the glossary test enforces the agreed words: realm = อาณาจักร, house = ตระกูล…). Until then
the Thai UI shows these in English.

## D. Dependencies (dev tooling only)

`npm audit`: 4 findings (3 critical, 1 moderate) in `tinypool` / `happy-dom` / `vitest`'s tree. All are test-time packages;
the shipped app depends only on fonts and `simplex-noise`. Fixing needs vitest 5 (breaking) and happy-dom 21; do it as its
own change with the suite as the check. `vite` 6 → 8 and TypeScript 5.9 → 7 are also available.

## Fixed in this pass

1. Moving a town across a border left its realm (and its house's fief) stale; it could be saved in that state.
2. A house whose seat was made a fort stayed seated in the fort until the next edit.
3. A sketch that dissolved a realm renumbered the *old* map's painted borders in place, so undo gave back borders that pointed at the wrong realms (page-thread path; the worker path copies).
4. A sketch of new land ignored painted borders until the next edit.
5. Area names dragged past the map's edge lost points (or vanished) after save and open; pins and moved decorations beyond the edge were dropped.
6. A project file mixed two moments of the map if an edit landed while its layers were being compressed.
7. Two saves could finish out of order (older work over newer); an edit made while a save was running was not counted as pending.
8. Two tabs on one map silently overwrote each other (now: the second saver keeps its work as a separate copy).
9. Generate / Blank sea / Open replaced a map whose edits could not be stored (full storage) while claiming "kept in My maps".
10. The loader refused whole maps for a repeated settlement id, an unknown kind, an out-of-range position, a realm with a wrong number, a missing name, a few NaN heights, and more than 64 realms or 20 000 settlements; the editor could create the last two. Now it repairs and lists what it repaired; the editor stops at 64 / 20 000.
11. A failed worker left the map with new ground and old rivers (commit, undo, redo now fall back to the page).
12. Silent `catch`es around background drawing now log.

## What was checked, and how well

- **Tested, and the test fails when the fix is taken out:** every item in the list above except 12; undo/redo of every edit
  in the fuzz set (settlements, realms, houses, painted borders and fiefs, brushes, rivers, lakes, biome paint, locks, sketch
  and cut sea, re-roll, pins, names) returns exactly the map from before / after that step (hundreds of random edits,
  150 seeds once, 3 in CI); the loader repairs; the two-tab conflict check; maps from the Medium test seeds (both with and
  without the newer defaults) and the Huge seed `northern-shore-7583` open with nothing repaired (the Huge check was a one-off
  run, not part of CI).
- **Seen working in a real browser only (no automated test):** the "changed in another tab" copy, a damaged stored map opening
  with the repair note and a "(before repair)" copy, autosave after an edit.
- **Argued from the code, never exercised:** closing the tab in the middle of a save (a save is one IndexedDB transaction, so it
  should leave the old copy or the new one); the `QuotaExceededError` path (reported, edits kept pending, `beforeunload`
  warns); the "storage failed" confirm before Generate / Blank / Open. These are the first things to test once A1 is done.
- **Decision to review:** the loader says nothing about states older versions of the app produced on purpose (a capital the sea
  took, no houses, three-rank houses, missing optional parts), so a healthy old map opens without a note. It does speak when
  it drops or changes data. "(before repair)" copies are made only for maps that had such a repair.
- Every consumer of a realm's `capital` handles `-1` (read through, not run for each).
