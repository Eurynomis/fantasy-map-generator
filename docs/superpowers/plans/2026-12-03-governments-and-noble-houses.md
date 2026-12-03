# Plan: governments (Part A) and noble houses & fiefs (Part B)

> The user skipped plan approval: written and started straight away. Decisions made on the user's
> behalf are listed under **Rulings** and repeated in the final summary.

**Order:** A → B. Commit + push to `claude/elegant-wozniak-9t1cxo` at the end of each part (main is not
touched without permission, so the Pages deploy is not triggered; see Rulings).
**Constraints (CLAUDE.md):** both themes · tests for every feature, shown failing on broken code · pan/zoom fps
on Huge before/after the fief lines · README + help page updated · heavy work cached, none per frame ·
new user data in undo history and in the project file · a given seed must give the same map as before
(new random streams are forked by label, no existing stream is consumed).

## Part A — governments

Files: `src/gen/realm-info.ts`, `src/gen/political.ts` (Kingdom.nameEdited), `src/io/project.ts`,
`src/ui/inspector.ts`, `tests/government.test.ts`.

1. `GOVERNMENTS` gains `kingdom`, `queendom`, `magocracy`, `elvenCourt`, `dwarvenHolds`, `necrocracy`,
   `dragonDominion`, `freeCities`, `tribalConfederation`. `monarchy` stays (saved maps keep their value).
   `GOVERNMENT_GROUPS`: Crowns & empires · Republics & councils · Faith · Tribes & warlords · Fantasy.
2. `defaultGovernment`: "Kingdom of X" → `kingdom`, "Queendom of X" → `queendom`, "X Holds" → `dwarvenHolds`,
   "Elvenhold of X" → `elvenCourt` (derived default only; a stored choice always wins).
3. Name forms: `GOV_NAME_FORM[g] = { before?: string; after?: string }`; `realmCore(name)` strips any known
   form (all governments + all culture state patterns); `nameForGovernment(name, g)` → "Empire of Line".
   `nameLooksGenerated(k)`: false when `k.nameEdited`, else true for a recognised form or a single bare word.
4. Inspector: grouped `<select>` (optgroups) + checkbox "Update name to match" (on). Changing government:
   generated name → renamed in the same undo step; hand-made name → inline "Rename it to …? [Rename] [Keep]"
   (rename is its own undo step). Any rename typed in the card sets `nameEdited`.
5. Tests: forms round-trip for every government and culture pattern; grouped list covers every id exactly once;
   old project (no `nameEdited`) loads; guard: a hand-made name is never changed without the user asking.

## Part B — noble houses & fiefs

Data (all in `world.political`, so history and project file carry it):
- `houses: House[]` — `{ id, kingdom, seat (settlement id), name, leader, royal?, rank (0..2), domain?, arms?, color?, notes? }`.
  One house = one fief. The royal house sits at the capital. Ids are never reused/renumbered.
- `fiefTerritory: Int16Array` (derived): house id per land cell, computed inside each realm by a multi-source
  Dijkstra from the seats (same travel costs as realms), then `world.fiefClaims` (painted, Int16 house id + 1)
  laid over it, only inside the house's own realm.
- `retarget()` = territory → fief territory → `reconcileHouses` (heirs for lost seats, house follows its seat's
  realm, one royal house per realm with a capital, generate the whole set when `houses` is undefined = old file).

Files: `src/gen/houses.ts` (new: generation, titles, reconcile, fief Dijkstra, domain names),
`src/gen/political.ts` (Political type, generatePolitical calls it), `src/gen/world.ts` (retarget, claims),
`src/gen/reroll.ts`, `src/edit/political-edit.ts` (house editing, paintFiefClaims, removeKingdom remap,
foundKingdom), `src/edit/history.ts` (houses in meta JSON; `fiefClaims` diff), `src/io/project.ts`
(read/write, old files), `src/render/fiefs.ts` (new: boundary chains + label anchors), `src/render/renderer.ts`
(layer `fiefs`, dashed line, labels at zoom), `src/render/heraldry.ts`/`gen/heraldry.ts` (cadet arms),
`src/ui/inspector.ts` (house card, realm list, settlement lines), `src/ui/tools.ts` (Paint fief),
`src/gen/search.ts`, `src/gen/realm-info.ts` (roles: "Seat of House X"), `src/main.ts` (layer label),
`src/ui/help.ts`, README, tests.

Titles: `GOV_TITLES[g] = { ruler, ladder:[3], domain:[3] }` (Duke/Count/Baron, Emir/Bey/Agha, Daimyo…).

## Rulings (my calls)
- One house per fief; "add house" founds a fief at the realm's largest un-seated town (village if no town).
- The royal house cannot be deleted. A house with no seat left gets an heir seat; with none, it is dropped (undoable).
- Fief count 2–6 by land area; fewer when a realm has too few towns.
- Fief lines are built from cell edges (each shared edge once) so the dashes are continuous.
