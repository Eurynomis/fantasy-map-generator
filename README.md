# Fantasy Map Generator

Generate fantasy world maps for novels and game worldbuilding: one click gives you a complete, believable map that you can then edit and export.

**Live demo:** https://eurynomis.github.io/fantasy-map-generator/

## Features

| Phase | Status | What it does |
| --- | --- | --- |
| 1 — Terrain | ✅ | Seeded heightmap (same seed → same map), map size, water ratio, continent count, elevation bands (deep sea → peaks), rivers that always flow downhill to the sea, lakes |
| 2 — Biomes & details | ✅ | Temperature/rainfall climate model, 13 biomes, capitals / towns / villages placed by rivers and coasts, fantasy names from 8 cultures, kingdoms with borders and colours |
| 3 — Styles & editing | ✅ | Vintage parchment and Vivid styles, blank map, raise/lower/smooth/level brushes, mountain-range and river drawing tools, biome painting, undo/redo, click-to-edit cities / realms / title, add / move / delete settlements, compass, scale bar, title cartouche |
| Map dressing | ✅ | Roads between capitals, towns and villages (major roads dashed, minor ones dotted, bridges over rivers); settlements drawn in a ¾ view (front and side walls, lit and shaded roof slopes, soft ground shadows): a walled castle with round towers and conical roofs for capitals, houses round a tower or church for towns, three to five houses for villages, and grey stone **forts** with four corner towers where realms meet (on the cheapest way between two capitals, so in mountains that is the pass); roof colours follow the realm's culture (red, purple slate, blue slate or brown), several designs per rank, pictures painted back to front; an anchor for ports; curved names for mountain ranges, woods, deserts, lakes, seas, bays and oceans (click to rename); ships and sea serpents in open water |
| Worldbuilding | ✅ | Pins (ruins, cave, tower, battlefield, temple) with a name and a note; free area names written along a curve you draw; a square or hex grid sized in km; a ruler that measures a route in km and days on foot, on horse and by ship; a legend of what is on the map in a free corner. All of it (except the ruler) is part of the map: undoable, saved in the project file and drawn into the PNG |
| Realms & towns | ✅ | Click a realm or town for its card. **Realm**: a coat of arms made from the seed in the style of its culture (Nordic round shields with axes and ships, Desert crescents and suns, Dwarven hammers…, always metal on colour), editable (shield, pattern, emblem, colours, one or three emblems); form of government (read from the name, then the culture, or chosen from a grouped list of 26: Kings & emperors incl. Kingdom and Queendom, Republics & councils incl. Free Cities, Faith, Tribes & warlords incl. Tribal Confederation, and Fantasy: Magocracy, Elven High Court, Dwarven Holds, Necrocracy, Dragon Dominion; *Update name to match* rewrites a generated name to the form — Line + Empire → “Empire of Line”, Kingdom → “Kingdom of Line” — and asks first when you typed the name yourself); estimated population (people in its places plus a countryside estimate from how habitable its land is); capital, land area, places, culture; history notes. **Town**: role (harbour, fortress, market, mining, farming, fishing, holy site…, read from the map until you choose), population, notes. Small arms beside realm names on the map (*Coats of arms* layer) and in the Realms list |
| Noble houses & fiefs | ✅ | Every realm is split into **2–6 fiefs** (more for bigger realms), each centred on a big town that is not the capital; the royal dynasty holds the fief round the capital. Each fief has one ruling **House …**, named in the realm's language, with a leader, notes (history, loyalty, enemies) and arms that share the realm's shield, pattern and colours with an emblem of their own (*New arms* / *Back to the realm's arms*). Vassal ranks come in **five steps** that follow the government (kingdom: Duke > Marquess > Count > Viscount > Baron; sultanate: Grand Emir > Emir > Bey > Agha > Sheikh; shogunate: Great Daimyo … Jizamurai; clans, jarls, khans, republics, theocracies, mages… each their own five; change the government and the titles follow). Ranks are automatic: each fief is given a *weight* (its land, its people and the number and size of its towns, as shares of the realm's vassal fiefs), the heaviest are Dukes and the lightest Barons (a Baron never outweighs a Duke), and a middling fief that borders another realm or holds a fort is a Marquess. The royal house stands above them all. A rank you pick in the house card is never changed again (*Automatic (by size)* hands it back; *Set all ranks to automatic* in the realm card does so for every house of the realm in one undo step). The realm card lists the royal house first, then by rank, then by land. Fiefs are shown as thin dashed lines inside the realm (**Fiefs** layer, on by default, both themes) and, zoomed in, as small fief names (*Duchy of Highmere*); click a name to open the house. **Layers → Map colour** (or <kbd>F</kbd>) switches the colour wash between **Realms**, **Fiefs** (every fief washed with its own shade of its realm's colour, neighbouring fiefs always in clearly different shades; paler on Vintage, stronger on Vivid; the realm border band stays) and **Off**. In Fiefs mode, pointing at a fief lights it and shows a small tip (fief name, house, rank and head, realm, km²); clicking or tapping it (Select tool; towns, pins and names still come first) flies the camera so the fief fills the free part of the screen, lights its outline for a moment and opens the house card. A house in the realm card (now listed biggest fief first, with the fief's shade dot and km²) and a house or fief found by **Find a place** fly there the same way. The realm card lists its houses (click one for its card: name, head of the house, rank, fief name, colour, arms, notes, *Dissolve house*, and *+ Add house*: the new fief is carved out of the realm's biggest fief that still has a free town and is seated at the biggest such town, so it always holds a town of its own; its rank follows its weight; a realm too small to divide says why instead of making an empty house. A realm holds as many houses as its land and towns allow, well over twelve for a big one); a town card shows its fief and house and lets you move the town to another fief of its realm; a house's seat has the role *Seat of House …*; **Find a place** (Ctrl+F or /) finds house and fief names, and, typing a role (*port*, *market*, *mining*, *holy*… or its Thai name), the towns that have it, roles read from the map included (up to 40 hits; a name that matches comes first). In the panel, the **Realms** list has a row of role chips: pick one to see the places of that role grouped by realm (click one to fly there and open its card), *All* goes back to the realms. **Paint realm → Fiefs** paints a house's fief inside one realm (never over another realm's land, and a seat keeps its ground); *Reset fief borders* forgets the painting. Everything is undoable and saved; a new set of realms (*Towns and realms*, *Re-roll realms*) makes new houses, and moving realm borders makes the fiefs follow. Old maps get houses when opened, without changing anything that was saved |
| Names & languages | ✅ | Per realm (card → *Names*): the language its places are named in (8 cultures, each with its own sounds, plus Siamese chosen by hand), or **your own list** pasted as text (one per line or comma-separated), used *in order* (then new names like them) or *as a model*: a letter-level Markov chain (orders 3→1) trained on the list makes new names with the list's beginnings, clusters and endings, never a copy. A preview shows the next names; *Rename its places* renames the realm's towns, villages and forts in one undo step. New towns and the 🎲 name buttons follow the realm's choice. Changing the language keeps the realm's arms and government (it does change roof colours) |
| Thai language | ✅ | **Interface**: a *ไทย / English* switch at the top of the panel translates every label, tip, card, dialog, toast and canvas text (default from the browser language; remembered). The fixed fantasy terms are in [`docs/glossary-th.md`](docs/glossary-th.md) (Realm = อาณาจักร, Fief = แคว้น, Noble house = ตระกูลขุนนาง, Capital = เมืองหลวง, Biome = ชีวนิเวศ…) and a test keeps the dictionary to them. **Names on the map** are a separate setting (*Look → Names on the map*, English or Thai): the stored names stay English and are written in Thai when drawn, by rule (*Gozkaikadur* → กอซไกคาดูร์; *Kingdom of X* → ราชอาณาจักร…, *Empire* → จักรวรรดิ…, *Sultanate* → รัฐสุลต่าน…, *House X* → ตระกูล X, *Lake* → ทะเลสาบ…, *…Mountains* → เทือกเขา…). In the cards of a town, realm, house, fief, map title and region there is a **Thai name** field next to the English one (empty = automatic, shown in grey); the two are stored apart, are undoable and are saved in the project file. **Siamese** is a ninth culture, chosen by hand per realm (never drawn by the generator): นคร…, เวียง…, กรุง…, …บุรี, …ปุระ. Thai lettering on the map: Charmonman, Srisakdi, Charm, Noto Serif Thai or Sarabun, chosen per Vintage / Vivid (*Look → Thai lettering*), all embedded. Search (Ctrl+F, /) finds a place by its Thai or its English name; PNG and PDF export draw Thai, and the PDF title is stored as Unicode |
| 4 — Export | ✅ | High-res PNG (up to 9600 px wide), print-ready PDF (A4 / A3 / A2, 300 dpi, margin), 16-bit grayscale heightmap PNG, **My maps**: every edited map kept in the browser (IndexedDB) with a picture and the date, open / rename / duplicate / delete; download / open project `.json` |

## Getting started

Requires **Node.js 20+** (22 recommended).

```bash
npm install
npm run dev        # http://localhost:5173
```

Other scripts:

```bash
npm test           # unit tests (vitest)
npm run build      # type-check + production build into dist/
npm run preview    # serve the production build
```

## Controls

| Action | Input |
| --- | --- |
| New world | **Generate** button or <kbd>G</kbd> |
| Start from an empty ocean | **Blank map** |
| Rebuild with a typed seed | type the seed, press <kbd>Enter</kbd> or ↻ |
| Zoom | mouse wheel / pinch / <kbd>+</kbd> <kbd>−</kbd> |
| Pan | drag (Select tool), right/middle-drag or <kbd>Space</kbd>+drag (any tool), arrow keys |
| Fit map to screen | <kbd>0</kbd> |
| Find a place | <kbd>Ctrl</kbd>+<kbd>F</kbd> or <kbd>/</kbd>, or the magnifier at the top of the tool rail: type part of a name (towns, realms, mountain ranges, woods, deserts, lakes, seas, pins, area names; accents and case don't matter, letters in order also match). <kbd>↑</kbd> <kbd>↓</kbd> and <kbd>Enter</kbd>, or tap a result: the map glides there and rings the place for a few seconds |
| Grid and legend | **Grid and legend** in the side panel: grid (none, squares or hexes) and its size in km, legend on or off |
| Undo / redo | <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> (or <kbd>Ctrl</kbd>+<kbd>Y</kbd>) |

### Tools (the rail on the left of the map)

Tools are grouped by what they change: **Terrain**, **Water**, **Climate**, **Settlements** and **Worldbuilding**.
Hover a tool (or tab to it) for its name, its key and what it does; the card that opens beside the rail
names the tool, says how to use it and explains every setting (click its title to fold it away). Press
<kbd>?</kbd> or *Shortcuts and help* at the foot of the panel for every tool and shortcut. On the first
visit a four-step tour shows where things are (skip it any time; *Show the getting-started tour* in the
help brings it back). The side panel's sections fold, remember whether they were open, and keep the
less-used settings under *More options*.


| Tool | Key | What it does |
| --- | --- | --- |
| Select & move | <kbd>V</kbd> | Click a settlement, realm, the title or the name of a range, wood, lake or sea to edit it; drag a settlement to move it; <kbd>Delete</kbd> removes the selected settlement |
| Sketch land | <kbd>D</kbd> | Drag round the shape of a continent or island and let go: the outline closes itself and becomes land with a natural coast (bays and capes; **Coast roughness** slider), mountains inland, rivers, lakes, woods, towns and realms. **Cut sea** carves a bay, strait or inland sea the same way. **Mountain spine**: drag lines first and the next outline puts its main range along them. Each shape is one undo step; works on blank and generated maps |
| Raise land | <kbd>R</kbd> | Brush that lifts terrain (works out of the sea too). Size and strength are adjustable; <kbd>[</kbd> <kbd>]</kbd> resize. Within one drag a spot is never lifted twice (the stroke keeps the highest value), so overlapping dabs make a smooth ridge, not bumps; painting over a lake fills it |
| Lower land | <kbd>L</kbd> | Brush that sinks terrain, e.g. to cut bays and straits |
| Smooth | <kbd>S</kbd> | Softens bumps and sharp edges |
| Level ground | <kbd>E</kbd> | A height eyedropper: <kbd>Alt</kbd>+click (or **Pick height**, then click) takes the height under the cursor, shown in metres with its map colour. Dragging then brings ground up or down to exactly that height and never past it, so mountains flatten into plain (their pictures go too) and hollows fill. If the flattened ground ends up below the hills round it, a narrow outlet is cut through the lowest part of the rim so the water runs away as a river instead of making a lake. Untick **Dig a drainage channel** (remembered in this browser) to keep the bowl instead: no channel is cut and a lake is seeded in the flat, in the same undo step. With nothing picked, a drag levels to the height where it starts |
| Mountain range | <kbd>M</kbd> | Drag a line; a ridge with individual peaks rises along it |
| River | <kbd>I</kbd> | Drag from a source towards the sea. Terrain along the line is forced downhill: where the line goes up, a gorge is carved |
| Lake | <kbd>K</kbd> | Click a lake to drain it (its basin is filled level). Click or drag on land to dig a lake there; hand-made lakes always hold water |
| Paint biome | <kbd>B</kbd> | Paint forest, desert, tundra, … over the climate's choice; ⌫ swatch restores the natural biome. *Clear painted biomes* wipes all your painting at once (one undo step). Like every terrain edit, the painted map is re-derived in the worker when you let go (trees appear, realm borders follow the new forest) |
| Add settlement | <kbd>C</kbd> | Click on land to add a town, village or fort, named in the local culture (the inspector can turn any settlement into a fort and back) |
| Lock area | <kbd>X</kbd> | Paint land you want to keep: a re-roll leaves locked ground exactly as it is (heights and biomes, even when the climate or the sliders change) and blends the new ground into its edge. Locked land shows as faint diagonal lines while this tool is active (*Lock* / *Unlock* mode, adjustable brush); *Clear locks* unlocks everything. One undo step per drag, saved in the project file; works by touch. Limits: rivers are worked out for the whole map, so a river through locked ground can still move; *Towns and realms* ignores locks; a locked biome stays as it was when you locked, even if you reshape the ground there later |
| Paint realm | <kbd>W</kbd> | Pick a realm (or *No owner*) and drag over land to give it that realm: its border, colour, name label and area (km²) follow, and towns standing on the painted land change realm. Only dry land is painted, and a capital keeps its own ground (to move a capital, turn another town into one). Painted borders are remembered: terrain edits, *Re-roll terrain* and moving a capital do not recompute them; a new set of realms (*Towns and realms*, *Re-roll realms*) clears them, with a warning, and Ctrl+Z brings them back. *Reset borders* forgets all painting. A **Fiefs** switch paints a house's fief instead (pick a realm, then a house; only that realm's land is painted). Each drag is one undo step, saved in the project file; works by touch |
| Pin | <kbd>P</kbd> | Pick a kind (ruins, cave, tower, battlefield, temple) and click the map. Click a pin to name it, change its kind or write a note; drag it (also with Select) to move it; <kbd>Delete</kbd> removes the selected pin |
| Area name | <kbd>T</kbd> | Drag a curve along an area (a plain, a march, a sea route) and type its name: spaced capitals follow your curve and grow with the map. Click it (Select) to rename, resize or delete it (its card opens on the far side of the screen so it never covers the name), and drag the round dots that appear along its curve to bend it (one undo step per drag; works by touch too) |
| Re-roll on this coastline | panel → World | Tick what to draw again, then press *Re-roll terrain on this coastline*: **ground inland** (mountains and heights; rivers and lakes follow), **climate and biomes** (new latitudes and wind belts), **towns and realms**. The sea and every island stay exactly as they are, ground you shaped by hand (brush, ridge, river, level, sketch) stays and blends into the new ground, and painted biomes, drawn rivers and lakes, pins and names are kept. *Keep what I painted* (on by default) keeps the biomes you painted and the ground you shaped by hand; off clears both and draws everything again (a note says so; drawn rivers and lakes, pins, names and painted borders stay either way). Each press is one undo step; press again for another try. **Shape the result** adds sliders (each with its explanation shown under it, so it reads on a phone too): *Mountain amount*, *Mountain height*, *World temperature* (±10 °C), *Moisture*, *Rivers and lakes*, *Forest density*, and the *Main range direction* (random, north–south, east–west), plus *Dark volcanic rock*. The ground sliders only work when *Mountains and ground inland* is ticked (they are greyed out otherwise); temperature, moisture, rivers and forest apply even with nothing else ticked. **Themes** (Temperate, Frozen North, Desert Realm, Tropical, Volcanic) just set the sliders, which stay editable; the values are saved in the project file with the map and the sliders follow undo. **Show 4 options** draws four small pictures from four different seeds in a background worker (the page stays responsive; ≈ 6 s on a Huge map); click one to apply exactly that picture (one undo step). Changing a slider, a tick, the look or the map drops the pictures. Needs no towns: the pictures show ground only |
| Ruler | <kbd>U</kbd> | Click the points of a route; double-click or <kbd>Enter</kbd> finishes, <kbd>Esc</kbd> clears. Shows the length in km and the travel time on foot (30 km a day), on horse (60) and by ship (150), counting 10 hours of travel a day. Not saved |

The inspector that opens on click lets you:
- rename anything (🎲 suggests a name),
- change a settlement's rank (making a town a capital moves its realm's capital, or founds a new kingdom),
- found or dissolve kingdoms,
- recolour a realm.

Every action is a single undo step. **Re-roll realms** keeps your terrain and regenerates the kingdoms and settlements on it, which is handy after drawing a world on a blank map.

The current seed, settings and map style are kept in the URL hash (e.g. `#seed=ember-vale-5894&size=medium&…&style=vivid`), so you can bookmark or share a map link and it opens in the same style. Editing the hash by hand takes effect at once: a new `style=` repaints, a new seed or setting makes that map.

## Saving and exporting (panel → *Save and export*)

| Action | Result |
| --- | --- |
| **My maps…** (<kbd>O</kbd>, also beside *Blank sea*) | Every map you have edited, kept in this browser, with a picture, its name and when it was last edited. **Open**, **Rename**, **Duplicate** (to try ideas on a copy) or **Delete** (click twice) each one |
| **Save now** (<kbd>Ctrl</kbd>+<kbd>S</kbd>) | Keeps the map in My maps right away (it happens by itself 1.5 s after each edit anyway) |
| **Download project file** | Downloads `<title>.fmg.json` with everything: settings, title, terrain, painted biomes, drawn rivers, settlements, kingdoms and the chosen style. About 1 MB for a medium map. Use it for backups and to move a map to another computer |
| **Open file…** (or drop a `.json` on the page) | Loads a project and adds it to My maps. The file is validated first. A file that is not a map, or whose ground cannot be read, or that comes from a newer version, is refused with a message, leaving your map untouched; smaller faults (a repeated settlement number, a settlement outside the map, a layer that will not decode…) are repaired while it opens, and a message lists what was repaired. Opening starts a fresh undo history |
| **Print (PDF)** | A one-page PDF for paper: **A4 / A3 / A2**, landscape or portrait (the map's shape picks the default), and a white **margin** (none, 5–20 mm; home printers can't print the last few mm). The map is rendered at **300 dpi** to the biggest size that fits inside the margin, centred (A4 landscape with 10 mm: 27.7 × 18.5 cm, 3272 × 2181 px; A2: 57.4 × 38.3 cm). The PDF is written directly (one JPEG image, no library); print at 100 % / "actual size". Phones and tablets, which cannot make canvases over ~16 MP, print large sheets at a lower dpi and say so |
| **Download PNG** | Renders the map again at 2400 / 4800 / 9600 px wide with the current style and layers. Vectors and text are drawn at the target resolution, so they stay sharp. Large sizes take a few seconds (9600 px ≈ 100 MB file, ≈ 13 s) |
| **Download 16-bit heightmap** | Grayscale PNG with 65 536 height levels (a normal canvas export has only 256) |

**Heightmap options.**
- *Full range* maps the sea floor to the peaks, with **sea level at exactly 32768**. This is the "zero" game engines expect (e.g. Unreal landscapes).
- *Land only* sets sea level to 0 and the highest possible peak to 65535.
- The scale is written into the PNG's text metadata (`Description`).
- *2× / 4× smoothed* resample the grid bilinearly to `(W−1)·s+1` pixels, which matches engine-friendly sizes. They add no new detail.

**Not losing work.**
- Each map you edit has its own place in **My maps** (IndexedDB, which holds far more than the old 5 MB `localStorage` copy). Edits are kept 1.5 s after you make them, and when the tab is hidden. Generating, opening a file or opening another map never overwrites a kept map. Each of these also starts a fresh undo history (steps of one map are never applied to another), so an accidental *Generate* is not undone with Ctrl+Z: open the earlier map again from My maps. No copies pile up for a seed link: if My maps already holds a map made from exactly the same seed and settings that has not been edited since (a kept entry carries `key`, the settings as in the URL, and `edited`), opening that link, or pressing Generate with those settings, opens the kept one instead of making another. Once edited, a map is a different map, so a fresh one is generated as before. A kept map never goes back to "untouched" (pressing *Save now* on an edited map keeps it edited).
- **Backup and trouble.** *Download all maps* in My maps saves every kept map as one file (the stored text of each, even maps this version cannot read); open that file with *Open file…* to add them back as new maps, nothing is overwritten. If a map will not open, a card says why and offers *Download raw data*; the stored map itself is never changed or deleted. When the sea takes a realm's capital (lowering land, cutting a sketch), the seat passes to the realm's biggest remaining town; a realm with nothing left stays on the list without a seat. Maps saved by older versions in that state open again with the realm seatless.
- A freshly generated map you have not touched is not kept (no clutter); any edit (a rename, a town, a pin, a brush stroke) keeps it.
- On the next visit a small card in the bottom-left corner offers to continue the last map; it hides itself after 12 seconds (hovering holds it).
- **Safety nets.** A map from My maps that needed repairs is opened repaired but left as stored until you edit it, and its text as kept is first put aside as its own map, "… (before repair)", so a repair can never lose something for good. If the same map is changed in two tabs, the tab that saves second does not overwrite the first: its work is kept as a separate copy in My maps and a message says so. Saves happen one at a time, in order, and each holds one moment of the map even if you keep editing while it is written. Before Generate, Blank sea or Open replaces a map whose edits could not be kept (storage full), you are asked first. A map holds at most 64 realms and 20 000 settlements (far above anything generated); files with up to 126 realms still open. Tests: `tests/fuzz-roundtrip.test.ts` runs random edits with undo and redo and checks that the map stays consistent and opens again unchanged (`FUZZ_SEEDS=100 npx vitest run tests/fuzz-roundtrip.test.ts` for a bigger run); see also `docs/tech-debt.md`.

A ● in the status bar and tab title means an edit is not stored yet; closing the tab then triggers the browser's "leave site?" prompt. If the browser refuses storage, the panel says so: use *Download project file*.
- The single recovery copy older versions kept in `localStorage` becomes a map in the list on the first visit.

**Project file format (version 1).** It is JSON with `format`, `version`, `savedAt`, `style`, `params`, `title`, `springs`, `settlements`, `kingdoms`, optional `lakeSeeds` and `featureNames` (renamed ranges, woods, seas…), and two compressed arrays:
- `heights`: Float32, deflated, base64. It is lossless, so carved river channels survive.
- `biomeOverride`: the same encoding, as bytes.

A kingdom may carry `arms` (`shape`, `division`, `field` [two tinctures], `charge`, `chargeTincture`, `count`), `government`, `nameEdited` (true once the user typed the realm's name), `notes`, `customNames` and `nameMode`; a settlement may carry `role` and `notes`. Optional `houses` lists the noble houses (`id`, `kingdom`, `seat` [settlement id], `name`, `leader`, `royal`, `tier` [0 = Duke … 4 = Baron, the government's five ranks], `tierSet` [true when the user chose it; otherwise it is worked out from the fief's weight when the map opens], `domain` [fief name], `arms`, `color`, `notes`) and optional `fiefClaims` is the painted fief borders (Int16, deflated, base64; house id + 1, 0 = none). Older files hold `rank` (0–2, three ranks) instead of `tier`: it is read as the nearest of the five (the same title where the government's ladder still has it, else top / middle / bottom) and counts as chosen; the file itself is not rewritten. Each is optional: a realm without `arms` shows the arms made from the seed, and a malformed value is dropped (unknown parts of `arms` fall back to plain ones) rather than refusing the file. A file without `houses` (made before they existed) gets houses and fiefs generated when it is opened; the saved towns and realms are not touched.

Derived layers (climate, rivers, biomes, borders, roads, region names) are recomputed on load, so they are always consistent with the terrain. A newer file version is refused, and older ones will go through a `migrate` step.

## Touch screens

The main tools respond to touch (one-finger pan, pinch zoom, tools via the toolbar, inspector, undo/redo). It was **not** designed for phones yet, and some things don't work well. Known gaps found in an audit with emulated touch, none fixed yet:
- On a phone (either way up) the side panel starts folded away on the first visit (the map comes first; after that it opens the way you left it). The tool rail becomes a bar docked at the bottom with Select, Find, one chip per group (Terrain, Water, …) and Undo/Redo; tap a group chip to open a tray of its labelled tools above the bar, tap a tool to pick it (the tray closes and the chip lights up). Its options card folds away with a tap on its title, held upright the map fills the screen's height (swipe sideways for the rest; `0` fits again), and the status line sits top right (hidden sideways, where there is no room). Names are a little smaller there, where the whole map is small.
- Starting a pinch with a brush tool selected paints one stray dab, and a one-finger drag paints instead of panning (pan with two fingers).
- Settlement touch targets are 19–22 px, so dragging a town or capital with a finger often misses it.
- There is no on-screen "fit map" or zoom button (they are keyboard shortcuts), and some hints still say "click".
- Very large PNG sizes can fail on iOS Safari (canvas size limit); choose Standard there.

## How it works

The project is Vite + TypeScript with no UI framework. All generation code in `src/gen/` is pure (no DOM) and unit-tested.

```
src/
  core/      random (seeded PRNG), grid helpers, priority queue
  gen/       heightmap, hydrology, climate, biomes, names, political, world pipeline (pure functions)
  edit/      terrain tools, settlement/kingdom edits, undo/redo history (pure, DOM-free)
  io/        project file (validate / migrate), My maps library (IndexedDB), codec, 16-bit PNG writer, download
  render/    terrain raster, contours, rivers, borders, symbols, labels, decorations, styles, renderer
  ui/        camera (pan/zoom), tool rail & tools, inspector, help and first-run tour
  worker/    Web Worker: world generation / re-derivation and render data off the page
  main.ts    wires panel, tools, document and renderer together
tests/       vitest specs (determinism, rivers, biomes, kingdoms, editing tools, history, project files, PNG)
```

**Why Canvas and not SVG?** The terrain is coloured and hill-shaded per pixel, which SVG can't do efficiently. A full map would also need tens of thousands of SVG nodes, which makes panning, zooming and brush edits slow. Canvas also makes high-resolution PNG export trivial. Rivers, coastlines and (later) borders and labels are still vector paths, drawn on top every frame, so they stay sharp when you zoom.

**Determinism.** The text seed is hashed with `cyrb128` into an `sfc32` PRNG. Each stage uses its own forked stream (`rng.fork('terrain')`, `rng.fork('rain')`, …), so changes to one stage never shift another stage's random numbers.

**Heightmap.**
- Continent centres are placed by best-candidate sampling.
- Each cell's position is domain-warped with noise, and the cell takes the strongest continent "cone". This gives ragged coastlines.
- fBm simplex noise adds detail, and ridged noise adds mountain chains inside landmasses.
- Sea level is the water-ratio percentile, so the requested water percentage is exact.

**Rivers and lakes.**
1. *Priority-Flood* (Barnes et al. 2014) fills every closed depression up to its spill point, so every cell can drain to the sea.
2. Each cell drains to its steepest neighbour on the filled surface.
3. Lakes: a basin holds water only if it is at least `LAKE_MIN_DEPTH` deep (≈ 190 m) and `lakeMinArea` cells large, or if it was dug with the Lake tool. Every other depression is drained on a working copy of the terrain: a shallow one gets a shallow outlet dug from its lowest point through the rim along the way out (*depression breaching*); a small deep one is filled. A second Priority-Flood then routes water over that surface. The saved heightmap is never changed by this, so undo stays exact.
   With **Lakes form in hollows by themselves** off (World → More options; `lakes=0` in the URL), only hand-made lakes exist.
4. Flow accumulation follows rainfall; cells above a flux threshold are rivers.
5. Rivers are traced so the larger branch is always the main stem, then smoothed (Chaikin) and given a slight meander.

**Climate and biomes.**
- Temperature depends on latitude (each world covers a random band of latitudes) and drops 6.5 °C per km of altitude.
- **Climate model 2** (maps made from now on; `params.climateModel = 2`, share links carry `cm=2`): moisture fades with distance in km (not in cells), plants and soil recycle it back over green, warm, damp land, the dry belt is gentler, tropical grassland sits between desert and savanna and temperate grassland is a broader band. On the default Temperate setting desert is about 11% of the land (was about 30%) and grassland about 18% (was about 6%). Saved maps, older share links and older seeds keep the original climate; only Generate, a new link and *Re-roll climate* use model 2.
- Rainfall comes from prevailing winds that follow real circulation cells: trade winds, westerlies and polar easterlies. Each row of the map is swept in the wind direction, carrying moisture.
  - The ocean refills the air with moisture, and land slowly rains it out.
  - Rising terrain wrings out heavy rain, which leaves dry *rain shadows* behind mountain ranges.
  - A dry subtropical belt sits around 26°.
- Biomes follow a Whittaker-style temperature × moisture table. Altitude overrides it (alpine, glacier), and flat, wet, river-fed lowlands become wetlands.

**Settlements.**
- Every land cell gets a suitability score:
  - Habitability of its biome.
  - Fresh water, scored higher for bigger rivers. Desert rivers become oases.
  - Coast, with bonuses for sheltered bays and river mouths.
  - Lake shores.
  - Penalties for altitude and steep slopes.
- Capitals, towns and villages are then picked greedily from the best sites, with a minimum spacing for each tier.

**Kingdoms.**
- Territory grows from the capitals with a multi-source Dijkstra over travel cost. Hard biomes, climbs, big rivers and sea crossings cost more, so borders settle along ridges, rivers and straits. Remote land stays unclaimed.
- Colours come from greedy graph colouring, so neighbouring kingdoms never share a colour.
- Borders are smooth contours (marching squares) of each kingdom's territory, clipped to the coastline.

**Names.** Each kingdom picks a culture that fits its capital's surroundings (Nordic in the cold, Desert in arid lands, Dwarven in highlands, …). Each culture has its own onsets, vowels, codas, endings and state titles, so every town in a realm sounds like the same language.

**Editing model.** A world has *source data*:
- params, title and heightmap,
- painted biomes,
- the sources of drawn rivers,
- settlements and kingdoms.

Everything else (climate, rivers, lakes, biomes, borders) is *derived* and rebuilt after an edit.
- While a brush stroke is in progress, only the touched part of the terrain raster is repainted for instant feedback. The full rebuild runs once, when you release the mouse.
- Undo/redo stores sparse diffs of the heightmap and the painted biomes, plus small JSON snapshots of everything else, so long editing sessions stay light on memory.

**Drawn rivers.** The stroke is rasterised into an 8-connected cell path. Each cell is then set strictly lower than the previous one *and* lower than all its off-path neighbours, so steepest descent has to follow the line. Where the line runs uphill, this carves a gorge. A "spring" at the start adds enough flow for the channel to show as a river, and the normal hydrology carries it on to the sea.

**High-resolution PNG.** The terrain is painted in horizontal bands straight into the output canvas (so a 9600 px export does not hold two full-size images in memory) and the event loop is released between bands so the page stays responsive. Coastlines, rivers, borders, symbols and text are then drawn as vectors at the output scale. Label sizes are scaled as if the map were shown at a typical fit-to-window zoom, so an export looks like the screen, just sharper. Labels are kept inside the frame.

**16-bit heightmap.** Canvas can only write 8-bit PNGs, so the encoder is hand-written: PNG signature, `IHDR` (16-bit, grayscale), a `tEXt` chunk, `IDAT` (Sub-filtered, which suits smooth terrain, then zlib-compressed with the built-in `CompressionStream`) and `IEND`. Tests decode the file independently with Node's `zlib` and compare every sample.

**Styles.** *Vintage* bakes a paper texture into the raster and draws pen-and-ink symbols, coastal ripple lines, an ornate frame, a compass rose and a scale bar. *Vivid* uses biome colours with muted watercolour woods and a calm sea, and draws the same symbols in colour with black ink.

**Hand-drawn look.** Both styles keep hillshading faint (relief comes from the linework, as on a drawn map). The raster adds a narrow shadow just inside every shore, a slightly darker band of water along the coast, paper stains and a soft vignette at the map edge. Coastlines are heavy ink with four ripple lines offshore (dark in Vintage, light foam lines on the Vivid blue); the ink thickens with the zoom but is capped at about 3.4 px on screen (ripples 1.5 px), so shores never turn into black bands up close. Realm names are dark on a firm halo and keep clear of castles, towns, the title, compass and scale bar (they move a little up or down, and are left out rather than pushed off the map). Settlement names grow past the zoom where villages appear (∝ zoom^0.3, up to ×2), so they keep up with the pictures up close. A long realm name that is too wide for its realm goes on two lines broken near the middle (or a little smaller), never out into the sea. Up close the ground gets pen texture from the sprite atlas: short hatching on slopes facing away from the light (south-east) and dot stipple on open ground, densest on sand; grass tufts and dots gather in clumps rather than an even spread. Roads are red dashes; borders are a dark dash-dot line over a band of the kingdom's colour, so the two never look alike. The title, compass and scale bar are placed in the corners with the most open sea.

**Symbols** — hand-drawn mountains, hills, woods, grass and reeds.
- *Sprite atlas* (`render/glyphs.ts`, `render/sprites.ts`). 60 glyph variants are drawn once with vector pen strokes into a bitmap atlas per style and per resolution tier (5 / 12 / 28 / 56 px per cell, built lazily), then stamped with `drawImage`. Each sprite is taken from the tier just above its on-screen size, so it is never shrunk more than ~2× and cheap bilinear sampling stays crisp. Mountains have their own atlas.
- *Mountains*: 12 shapes (sharp, leaning, broad, dome, double dome, twin, twin with a shoulder, crag, escarpment with a sheer face, mesa (both with a few short, uneven, wavy strata lines, some broken in two, at irregular heights; `strataPlan` in `render/sprites.ts`), three-peak ridge, spire), each also with a snow cap for high peaks. Light comes from the north-west: the east face gets a wash and dense pen hatching that runs down the fall line from the ridge; the lit west face carries spur ridges, each with a narrow hatched shadow, and a few slope ticks. Outlines are bold, and the foot of each glyph is left open and fades into the ground. Bodies are opaque, so peaks hide the ground and the peaks behind them.
- *Ranges*: peaks are sized by terrain height (6 → 25 cells wide) and packed in overlapping rows, drawn back to front. A row may only be placed where the peaks behind it still show their upper ~third, so a range reads as layered ridges rather than a pile. Every major summit gets its own peak first (lesser summits on its flanks are dropped), so the highest point carries the biggest mountain. Size fades toward the edges of a range into simple arc *hills*, and rows of foothills step down from every range for about seven cells, smaller the further out. High ground too small to be a range becomes a group of big hills, and a peak with no other peak near it is drawn as a hill, so no mountain stands alone on the plain. Ground that stands clearly above its surroundings (more than 0.06 above a ~25-cell box blur) gets hills too, even below the hill level: a rise raised by hand on the plains always shows, while gently rolling land stays plain.
- *Woods* (`render/symbols.ts`): conifers (dark, pointed, hatched) in taiga, round hatched crowns in temperate forest, big layered clumps in rainforest, sparse acacias plus grass on savanna, reeds in wetlands, grass tufts dotted over open plains. Every tree has a ground shadow and is light on top, dark below. Every wood is first filled as one mass: its outline (the forest cells, softened and traced with marching squares) is painted in a canopy colour with a soft shadow on the south-east edge, then the crowns are stamped on top, so a wood reads as solid with a clear edge at any zoom. Inside, the crowns overlap; within the outer ~2.5 cells they thin out and shrink, and single trees stand only within about two cells outside a wood.
- *Level of detail*: three placements (few big trees for the overview, more medium ones, many small ones up close); the zoom picks one. Mountains are shown 10% larger in the overview, where only the bigger foothills are kept; pen texture (hatching, stipple) starts at the middle level.
- *Names stay readable*: before drawing, the labels are laid out on a scratch canvas and every glyph whose body would touch a settlement icon or its label is skipped (a big mountain is first tried at less than half its size, so a range next to a town keeps its shape). Because of this the placement never depends on towns, and adding or moving a town needs no rebuild.
- Symbols are drawn after rivers and the coastline (nearer peaks hide them), under borders and labels.

**Sketch land** (`gen/sketch.ts`, run in the Web Worker). The outline is a polygon in cells. Each cell near it gets a signed distance to the outline (+ inside), measured at a position warped by noise and plus fine noise, both scaled to the shape's size and the roughness: the coast wanders into bays and capes instead of following the drawn line. Inside, heights rise from low coastal plains; ridged noise (as in Generate) is weighted by distance from the coast so ranges sit inland, and peaks scale with the shape (an islet gets hills, a continent high mountains). A spine line becomes the main range (a ridge profile along it; other ridges are kept lower). Add blends with `max`, so land is never lowered, with a shallow shelf round the new coast; Cut sets the inside to sea floor. Then the world is re-derived as for any edit. Existing towns and realms stay; towns on land that became sea are removed, the way Delete removes them: a drowned capital's biggest remaining town is crowned, and a realm left with no towns is dissolved. Cut only turns land into sea (open water inside the outline is left alone), and a sketch that changes nothing adds no undo step. New land of 8–299 cells that touches no old land (an islet, a small island), or of 30–299 cells added to an existing coast, gets one village on its best spot when there is room: at least 10 cells from other towns and on a cell with at least 4 dry cells in its 3 × 3 (no village on a one-cell spit), so a speck under 8 cells gets none; new land of at least 300 cells is settled by the normal placement rules run on the new land alone, with realms in proportion to its share of a full map's land; a piece joined to existing land and too small for a realm of its own joins its neighbours. The whole sketch is one undo step (the world's height diff and towns, like Generate), and the same outline on the same map always gives the same land.

**Roads** (`gen/roads.ts`, computed in the Web Worker). Every land cell has a travel cost: 1 on flat ground, rising steeply with height above the foothills (so routes go round ranges and through passes), more in wetland, glacier and forest; water cannot be walked. Each step also pays for the climb. Crossing a river cell costs extra, which is a bridge, so roads cross rivers rarely and straight across.
- *Major roads*: on each landmass the capitals and towns are joined by a minimum spanning tree (by straight distance), plus each capital to its nearest other capital. Each link is found with A* on the cost grid, capital links first; cells already on a road are cheaper, so later roads join earlier ones instead of running beside them.
- *Minor roads*: each village, largest first, runs a Dijkstra search to the nearest road or settlement (within a cost limit).
- The used cell links are traced into polylines and smoothed (Chaikin). Major roads are drawn dashed, minor roads dotted and only once zoomed in. Each river crossing gets a bridge: stone arches where the river carries at least four times the river threshold, a plank deck with rails over smaller streams.
- *Ferries*: landmasses that have towns are linked across their narrowest straits (at most 8 cells of open water, measured by a breadth-first search over the water from each shore), shortest first, without redundant crossings. Each landing gets a road to the nearest road or town on its side; the crossing is drawn dotted with a small boat half way. Roads are laid again (off the page) when settlements are added, moved, deleted or change rank; the old network stays visible until the new one arrives. A Huge map takes about 0.2 s.

**Settlement pictures.** Capitals are castles (four designs: a keep with two to four round towers, pennants, a curtain wall with its gate) ringed by houses inside and outside the walls, the biggest picture on the map. Towns are crowds of houses behind a wall with corner towers, or round a tower and a church (four designs). Villages are two to four gabled or long houses at odd angles (five designs). Roofs alternate red and brown and walls grey and cream; Vintage draws them in brown ink and sepia, Vivid in black ink. Each place gets its design from a hash of the seed and its id, so neighbours rarely match. Every picture on the map is sized in map cells on one reference scale (`render/scale.ts`): capital castle 18 > town 12 > a typical mountain (~8.5) > village 6 ≈ ship 6 > windmill and church (~4–4.6) > tree (2–3.5), so everything grows with the zoom at the same rate as the land. Castles seen larger than the finest sprite tier are drawn as vectors so they stay sharp; villages appear from 1.7×. A port gets a wooden jetty running from the picture towards the nearest water, with an anchor at its end. All pictures are laid out first, then the names: each sits beside its picture (right, left, above, then below) and never on any picture or another name; zoomed out, a village with no room for its name is left out, and a village never stands on another place's picture. Woods and mountains keep a clearing a quarter wider than each picture.

**Landmarks** (`gen/landmarks.ts`). Windmills on open plains near villages and towns, churches just outside towns, lone watchtowers on hills and ruins in empty country (at least ten cells from any settlement). They are placed from the seed in the same worker job as the roads, since both follow the settlements, keep a cell clear of roads and four cells from each other, and are drawn once zoomed in a little, never on any name. **Moving and deleting them.** With the Select tool, click a windmill, church, tower, ruin, ship or sea serpent to open its card (Delete, and Put back once moved), or drag it to move it: windmills and the like stay on dry land, ships and serpents on water. One undo step each. They are still generated from the seed, so the edit is stored as `notes.decor` — a list of `{ kind, ox, oy, x?, y? }` (where the generator put it, and where it stands now; no `x`/`y` means deleted) — a deletion whose decoration is no longer generated just matches nothing, and a *moved* decoration the generator stops making is still drawn where you put it (the edit keeps its look: `v` picture, `s` width and `f` facing for ships). Adding or deleting a town re-rolls some landmarks (about 15–20% of them in a test), so a deleted church can come back and a move can lose its link to its original; the moved picture itself stays. Only what is drawn can be picked: windmills and the like appear once zoomed in, and ones hidden behind a name or a town cannot be clicked; a drop that would be hidden that way is refused with a message.

**Named regions** (`gen/features.ts`, `render/feature-labels.ts`).
- *Finding them*: connected areas of high ground (ranges), forest biomes (woods) and desert, plus lakes, each above a minimum size scaled to the map. The sea is split into basins with a watershed on the distance-to-land field: basins merge unless the strait between them is narrow compared with their open water. A large basin touching the map edge is an ocean, a medium deep one a sea, the rest bays.
- *Shape*: each region gets a spine, a curve along its long axis (principal axis, then the region's middle in bins along it, smoothed and with a limited bend); seas use only their open water, ranges their high ground. Names come from word lists ("Whispering Woods", "The Raventusk Peaks", "Sea of Tides", "Bay of" + nearest town…), seeded by position, with no two names sharing a telling word.
- *Drawing*: names are set letter by letter along the spine (resampled and blurred on screen so the text bends smoothly), land names in spaced small serif, water names in italics. The size follows the region and the zoom; a name is shrunk to fit, then tried at the middle of the spine, above or below it, and further along it, and skipped at this zoom if it would cross a town, its name, the title, compass or another label, bend too sharply, or (for water) leave the water. They are drawn after town names, so they never cover one.
- *Renaming*: a renamed region stores `{kind, x, y, name}` at a cell inside it, so the name survives undo/redo, saving and terrain edits that do not remove the region.

**Thai text** (`src/i18n/`, `src/render/text.ts`). English text is the key of the dictionary (`tr()` for code, a DOM walker for the page; `{0}` holes keep names and numbers, `{t0}` holes are translated); data (names, notes) is marked `translate="no"`. Map names are made at draw time (`mapnames.ts`: the user's Thai name if there is one, else `translit.ts`, a rule-based transliterator with word lists for English, Norse and Saxon endings, plus the word lists in `th/places.ts`). Curved names are cut into **grapheme clusters** (`Intl.Segmenter`), so a vowel or tone mark never leaves its consonant; Thai gets no letter spacing, no italics and a slightly larger size range. Canvas does not fetch fonts by itself, so the Thai faces are loaded explicitly (`render/fonts.ts`) before the first Thai frame and before an export.

**Ships and sea serpents.** A few are spread over the open sea (far from land, apart from each other and from sea names); serpents only in the deepest water. They are drawn under the symbols and skip the title, compass and scale bar. The *Roads*, *Place names* and *Ships & monsters* layers turn each part off.

**Rivers and the coast.** The hydrology traces a river to the centre of the first water cell, and meander plus smoothing move points further, so a raw river line pokes into the sea. Rivers are therefore cut at the shoreline contour (the same field the coast is drawn from), split where they skim an inlet, given a slightly wider last stretch as an estuary, and finally clipped to land when drawn so stroke width and round caps can never spill into the sea at any zoom. This also applies to rivers drawn with the River tool.

## Performance

**First load.** The page starts with a tiny stand-in world (only the real settings), so nothing heavy runs before the first real map. The worker sends the ground (terrain, coast, rivers) first and the rest (glyph placement, roads and landmarks, region names) in a second message; the very first frame leaves out the glyphs, which follow a moment later. Paper stains are sampled per cell rather than per pixel, and every font weight the map uses is preloaded.


Measured with `scratch`-style Playwright scripts in headless Chromium **without a GPU** (all canvas work on the CPU, so these are pessimistic), seed `winter-crown-1228`, Medium map (576 × 384). "Mobile" = 390 × 844 screen at DPR 3 with the CPU slowed down 4×. Figures are frames per second while the action runs, and the longest main-thread task.

| Action | Desktop before → after | Mobile before → after |
|---|---|---|
| Pan (whole map) | 17 → 59 fps | 4 → 57 fps |
| Zoom (wheel) | 38 → 60 fps (worst frame 167 → 50 ms) | 5 → 58 fps |
| Pan zoomed in (6×) | 18 → 59 fps | 2 → 60 fps |
| Brush drag | 29 → 60 fps | 9 → 42 fps |
| Brush release (rivers recomputed) | page frozen 1.1 s → longest task 92 ms | 0.5 s → 0.3 s |
| Generate | page frozen 1.3 s → longest task 97 ms | 5.4 s → 0.5 s |

Huge map (`northern-shore-7583`, 1024 × 683), the same headless setup, both looks. Frame time is the 95th percentile of the gap between animation frames during the gesture; "none" = no task over 50 ms; otherwise the longest main-thread task from the start of a drag or wheel gesture until the page is quiet again (including the sharp redraw after it).

| | Normal CPU, before → after | CPU 4× slower, before → after |
|---|---|---|
| p95 frame time while panning / zooming | 1.4–2.1 → 1.4–2.2 ms | 9.5–18 → 10–17 ms (not improved: frames were already composited from cached layers) |
| Longest task, drag (first frame included) | Vintage 167 → none; Vivid 124 → none | Vintage 790 → 63 ms; Vivid 560 → 58 ms |
| Longest task, zoom | Vintage 116 → none; Vivid 93 → none | Vintage 560 → none; Vivid 479 → 52 ms |
| Longest task, quick second drag | Vintage 82 → none; Vivid 68 → none | Vintage 338 → none; Vivid 301 → none |
| Longest task after releasing Paint realm | Vintage 408 → 124 ms; Vivid 377 → 123 ms | Vintage 1415 → 596 ms; Vivid 1513 → 532 ms |

How:
- **Pan and zoom draw nothing.** After a sharp frame the map is kept as a snapshot. During a gesture the map canvas is cleared to transparent, and only the CSS transforms of two cached layers change, which the browser composites on the GPU: the last sharp frame, and a low-resolution image of the whole map (built when the page is idle) that fills the areas a gesture uncovers. A sharp frame is drawn 140 ms after the gesture stops.
- **Overlay-only redraws.** Moving the brush cursor or drawing a stroke preview reuses the snapshot instead of redrawing the map. The renderer distinguishes *content* changes (`requestDraw`), *camera* changes (`requestView`) and *overlay* changes (`requestOverlay`).
- **Brush strokes are regional.** Each dab recomputes the terrain fields only in a window around it (`updateTerrainFields`, exact: a test compares it with a full recompute), repaints those raster pixels, and redraws only that part of the screen, with a coastline contoured locally. Rivers, climate and borders are recomputed once, when the stroke ends.
- **Heavy work in a Web Worker** (`src/worker/`). World generation, re-derivation after edits and undo, and everything the renderer derives from a world (terrain raster, contours, river geometry, symbol placement) run in a worker, which returns plain typed arrays (transferred, not copied). The page only adopts the result. Slow steps run through a queue, and editing pauses until they finish, while panning keeps working.
- **The sharp redraw is sliced** (`src/core/slices.ts`). The frame drawn after a gesture, and the idle job that builds the whole-map cache, are generators that `yield` between operations (a river, a run of sprites, a label). A `SliceRunner` steps them for about 5 ms per task and gives the page back to input and frames in between, and it parks them while a new gesture is going on. The operations and their order are the same as in the blocking routine, so the pixels are too; the finished frame is swapped in whole, and hit-test and label keep-out data are published only at that swap. Because Chromium defers canvas rasterisation to the end of a task, a small *flusher* forces the pending work out inside each slice, otherwise one big hidden raster step would reappear after the last slice. The tree canopy is cut into horizontal bands with a pixel-aligned clip (the only step that is not operation-for-operation identical; the difference is limited to seams, at most 5/255 per channel).
- **Painting realms and fiefs.** When a stroke ends, the realms without painted land are already known: they are worked out beside the stroke, a few milliseconds at a time (`primeTerritory`), and remembered under a fingerprint of everything the expansion reads (ground, rivers, biomes, realm settings, capitals), so an edit of any of those always works them out again. The realm and fief outlines are then rebuilt in slices (`rebuildPoliticalSliced`) while the old ones stay up, and the map is redrawn from the last frame in slices (`requestDraw(true)`, a soft draw) instead of in one go. The painted cells stay up as the wash until the frame with the new borders is swapped in (`afterPoliticalFrame`), so the old borders never show for a moment. Same pixels as before. What is left at the end of a stroke is its own bookkeeping, which runs in one task: the houses and fiefs (`settleHouses`, about 60 ms at 1×) and the undo step (about 40 ms); the autosave about 1.5 s later costs a further ~55 ms task.
- **Visible-only drawing.** Glyph sprites are culled to the view (sorted by row, binary-searched), labels are culled by the label layout, and the canvas resolution is capped at 2× device pixels.

## Deployment

`.github/workflows/deploy.yml` runs the tests, builds, and publishes `dist/` to GitHub Pages on every push to `main`.

One-time setup: in the GitHub repo, go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
