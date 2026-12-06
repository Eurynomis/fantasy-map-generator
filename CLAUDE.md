# CLAUDE.md

กฎประจำโปรเจกต์ Fantasy Map Generator สำหรับ Claude ทุก session

## การทำงาน
- push และ deploy ทุกครั้งที่ทำส่วนย่อยเสร็จ (push ขึ้น `main` แล้ว GitHub Actions จะ build และ deploy ขึ้น Pages เอง
  ตรวจว่า workflow "Deploy to GitHub Pages" ผ่าน: https://eurynomis.github.io/fantasy-map-generator/)
- แคปจอปรับเองไม่เกิน 3 รอบต่องาน แล้วส่งภาพก่อน/หลังให้ดู
- seed สำหรับทดสอบ: `winter-crown-1228` (Medium), `northern-shore-7583` (Huge), `ember-vale-5894` (Medium)
- ห้ามทำให้ซูม/เลื่อนช้าลง วัด fps ก่อน/หลังทุกครั้งที่แก้ส่วนวาด
- ทุกฟีเจอร์ต้องทำทั้งธีม Vintage และ Vivid
- ฟีเจอร์ใหม่ต้องเพิ่มเทสต์ และเช็กว่าเทสต์จับปัญหาได้จริง (ลองทำให้โค้ดพังชั่วคราวแล้วดูว่าเทสต์ fail)
- ฉันสื่อสารภาษาไทย ให้สรุปงานเป็นภาษาไทย (ข้อความใน UI และ README เป็นภาษาอังกฤษ)

## สกิลที่ต้องใช้
- ก่อนเริ่มฟีเจอร์ใหม่: `superpowers:brainstorming` แล้วตามด้วย `superpowers:writing-plans`
  ส่งแผนให้ฉันดูก่อนเขียนโค้ด
- เจอบั๊ก: `superpowers:systematic-debugging` หาสาเหตุให้เจอก่อนแก้
- งาน UI หรือหน้าตา: `frontend-design`
- ก่อนบอกว่างานเสร็จ: `superpowers:verification-before-completion`
- รีวิวหน้าตาหลังแก้ดีไซน์: `design:design-critique`
- ถ้าสกิลไหนไม่มีในเครื่อง ให้บอกฉัน แล้วทำงานต่อโดยไม่ต้องรอ

## คำสั่งที่ใช้บ่อย
```bash
npm run dev        # Vite dev server
npm test           # vitest (ต้องผ่านก่อน push; CI รันด้วย)
npm run typecheck  # tsc --noEmit
npm run build      # typecheck + vite build ลง dist/
```
- Playwright + Chromium ติดตั้งไว้ในเครื่อง cloud แล้ว (`require('playwright')`) ใช้แคปจอและวัด fps
- วิธีวัด fps: เปิดแอปด้วย viewport 1400×900, ใส่ seed ใน `#in-seed` แล้วกด Enter, เก็บ timestamp
  จาก `requestAnimationFrame` และ long task ระหว่าง (1) ลากแผนที่ด้วยปุ่มกลาง ~120 ครั้ง
  (2) หมุนล้อซูมเข้า 60 ครั้ง/ออก 60 ครั้ง (3) ลากแผนที่ตอนซูม 6 เท่า เทียบกับ build ของ commit ก่อนหน้า
  (สร้างด้วย `git worktree` แล้ว serve ที่พอร์ตอื่น) บนแผนที่ Huge
- `scratch/` ถูก gitignore ไว้ ใช้เก็บสคริปต์แคปจอ/วัดผลและภาพชั่วคราว (session ใหม่อาจไม่มีไฟล์เดิม)

## ภาพรวมโปรเจกต์

แอปสร้างแผนที่โลกแฟนตาซีบนเบราว์เซอร์ (Vite + TypeScript + Canvas 2D ไม่มี framework)
แผนที่เป็นกริดสี่เหลี่ยม (Medium 576×384, Huge 1024×683 เซลล์) เก็บเป็น typed array แบบ row-major
seed เดียวกันได้แผนที่เดียวกันเสมอ: `core/random.ts` แยก stream ด้วย `fork(label)` ต่อขั้นตอน
การเพิ่มการสุ่มในขั้นหนึ่งจึงไม่กระทบขั้นอื่น

### โครงสร้างโฟลเดอร์
```
src/
  core/     grid helpers, binary heap, seeded RNG
  gen/      สร้างโลก (pure, ไม่มี DOM รันใน worker และใน test ได้)
  edit/     เครื่องมือแก้ภูมิประเทศ/การเมือง + undo history
  render/   วาดแผนที่ (sprite atlas, labels, layers, renderer)
  ui/       กล้อง (pan/zoom), เครื่องมือ, inspector card
  io/       บันทึก/เปิดโปรเจกต์, My maps (IndexedDB), export PNG
  worker/   Web Worker สำหรับงานหนัก
  main.ts   ต่อทุกอย่างเข้ากับ DOM (แผง Generate, Layers, Style, toolbar)
tests/      vitest
.github/workflows/deploy.yml   test + build + deploy GitHub Pages
```

### ลำดับการสร้างโลก (`gen/world.ts` → `generateWorld`)
1. **Heightmap** (`gen/heightmap.ts`): วางศูนย์กลางทวีปด้วย Mitchell best-candidate,
   domain-warp แล้วเอากรวยทวีปที่สูงสุด, เติม fBm (เกาะ/อ่าว) และ ridged noise (เทือกเขา) เฉพาะบนบก,
   ค่อย ๆ จมเป็นทะเลที่ขอบ, ตั้งระดับน้ำทะเลจาก percentile ของ `waterRatio` (ทะเล −1…0, บก 0…1)
2. **Climate** (`gen/climate.ts`): อุณหภูมิตามละติจูดและความสูง (lapse rate 6.5 °C/km),
   ลมประจำตาม circulation cell พาความชื้นข้ามแต่ละแถว, ฝนภูเขา + เงาฝน, แถบแห้งที่ ~27°
3. **Hydrology** (`gen/hydrology.ts`): ทะเล = ที่ต่ำกว่าระดับน้ำที่ต่อถึงขอบ, Priority-Flood
   (Barnes 2014) เติมแอ่ง, ไหลตาม steepest descent, แอ่งที่ลึกและกว้างพอเป็นทะเลสาบ
   (ที่ตื้นกว่า `LAKE_MIN_DEPTH` ถูก breach ให้ไหลออก), flow accumulation → แม่น้ำ
   และสาขา; รองรับต้นน้ำ/ทะเลสาบที่ผู้ใช้วาด (`springs`, `lakeSeeds`)
4. **Biomes** (`gen/biomes.ts`): Whittaker จากอุณหภูมิ×ความชื้น + override ตามความสูง
   (alpine, glacier) + wetland บนที่ราบชื้นติดแม่น้ำ; `biomeOverride` คือไบโอมที่ผู้ใช้ทาสีทับ
5. **Settlements & kingdoms** (`gen/political.ts`): ให้คะแนนความเหมาะสมทุกเซลล์ (ไบโอม, แม่น้ำ,
   ชายฝั่ง/อ่าว, ริมทะเลสาบ, หักความสูง/ความชัน) แล้วเลือกเมืองหลวง → เมือง → หมู่บ้าน
   โดยเว้นระยะ, เลือกวัฒนธรรมตามสภาพแวดล้อม, ขยายอาณาเขตด้วย multi-source Dijkstra บนต้นทุนเดินทาง
   (ชายแดนจึงตามสันเขา แม่น้ำ ช่องแคบ), ระบายสีแบบ greedy ไม่ให้เพื่อนบ้านสีซ้ำ
6. **Names** (`gen/names.ts`): หลายวัฒนธรรม (sylvan, nordic, imperial, desert, eastern, saxon,
   dwarven, dark) แต่ละแบบมี phonology ของตัวเอง (พยางค์ onset+vowel+coda + คำลงท้าย
   หรือ root + suffix) ชื่อในอาณาจักรเดียวกันจึงฟังเป็นภาษาเดียวกัน; อาณาจักรมีรายชื่อของผู้ใช้ได้
   (`k.customNames`, `k.nameMode` = ใช้ตามลำดับ หรือ `NameModel` Markov chain สร้างชื่อคล้ายกัน)
7. **Features** (`gen/features.ts`, คำนวณตอน render): หาเทือกเขา ป่าใหญ่ ทะเลทราย ทะเลสาบใหญ่
   และแบ่งทะเลเป็น ocean/sea/bay ด้วย watershed, ตั้งชื่อแบบ deterministic ไม่ใช้คำซ้ำ,
   เส้นวางชื่อจาก PCA, ตำแหน่งเรือ/งูทะเล; ชื่อที่ผู้ใช้แก้เก็บใน `world.featureNames`
8. **Roads** (`gen/roads.ts`, คำนวณใน worker): A* บน cost grid (แพงบนที่สูง/ชัน, ข้ามน้ำไม่ได้,
   ข้ามแม่น้ำมีค่าปรับ → สะพาน), ถนนหลักเชื่อมเมืองหลวง/เมืองด้วย MST, ถนนรองจากหมู่บ้าน

`World` แยก **source data** (params, heights, biomeOverride, springs, lakeSeeds, settlements,
kingdoms, featureNames ซึ่งเป็นสิ่งที่ undo และไฟล์บันทึกเก็บ) กับ **derived** (climate, hydro,
biome, territory ซึ่งคำนวณใหม่ได้เสมอ)

### ไฟล์ไหนทำอะไร
| ไฟล์ | หน้าที่ |
| --- | --- |
| `core/grid.ts` | offset 4/8 ทิศ, clamp, smoothstep |
| `core/pqueue.ts` | MinHeap ใช้ใน Priority-Flood, Dijkstra, A* |
| `core/slices.ts` | time slicing: งานวาด/คำนวณยาวเขียนเป็น generator ที่ `yield` เป็นช่วง ๆ; `SliceRunner` เดินทีละ ~5 ms ต่อ task (`drain` = รันรวดเดียวได้ผลเท่ากัน); ใช้กับเฟรมคมหลัง pan/zoom, world cache, โครงเส้นอาณาจักร/ศักดินา, การคำนวณอาณาเขตเบื้องหลัง |
| `core/random.ts` | cyrb128 + sfc32, `createRng(seed).fork(label)` |
| `gen/params.ts` | `MapParams` และขนาดแผนที่ (Small…Huge) |
| `gen/params.ts` (Tuning, THEMES), `ui/tuning-panel.ts`, `worker/preview.ts`, `render/preview.ts` | แถบปรับของ Re-roll (`params.tuning`, ทุกช่องเป็นกลางเมื่อไม่มีค่า → ไม่กระทบแผนที่เดิม), ธีม, "Show 4 options" (worker แยกต่างหากตัวที่สอง คำนวณ `rerollNatural` แล้ววาดภาพย่อ; กด apply = รัน re-roll ด้วย key เดิม) |
| `edit/lock-edit.ts` | แปรง Lock area (`world.locks`: 1 = ล็อก, b+2 = ล็อกพร้อม biome b; `rerollHeights` ตัดเซลล์ที่ล็อกออกจาก pool; อยู่ใน undo + ไฟล์โปรเจกต์; ลายเส้นวาดลง canvas ครั้งเดียวต่อการเปลี่ยน) |
| `gen/reroll.ts` | สุ่มภูมิประเทศ/ภูมิอากาศ/อาณาจักรใหม่โดยคงชายฝั่งเป๊ะ (ทำใน worker, op `reroll`); เซลล์ที่ผู้ใช้ปั้นเองเก็บใน `world.sculpt` (ตั้งใน `MapDoc.record/replace`, undo และไฟล์โปรเจกต์เก็บด้วย) |
| `gen/world.ts` | ประกอบโลก, `deriveNatural`, `blankWorld`, ชื่อแผนที่ |
| `gen/noise.ts` | simplex noise จาก seed, fBm, ridged |
| `edit/history.ts` | `MapDoc`: begin/commit เป็น diff ของ typed array, undo/redo, kind ของการเปลี่ยน (terrain/political/meta/all) |
| `edit/terrain-tools.ts` | แปรงยก/กด/เกลี่ย, วาดแม่น้ำ/ทะเลสาบ, ทาไบโอม (คืน rect ที่แก้) |
| `edit/political-edit.ts` | เพิ่ม/ย้าย/ลบเมือง, แก้อาณาจักร แล้วคำนวณอาณาเขตใหม่; `paintClaims`/`resetClaims` สำหรับเครื่องมือ Paint realm (`world.claims` ต่อเซลล์: 0 อัตโนมัติ, −1 ไม่มีเจ้าของ, k+1 อาณาจักร k; `applyClaims` ใน gen/political.ts ทับผล Dijkstra ใน `retarget`; เลขอาณาจักรเลื่อนใน `removeKingdom`; อยู่ใน undo และไฟล์โปรเจกต์) |
| `render/renderer.ts` | คลาส `Renderer`: layer visibility, frame cache (pan/zoom แค่ composite รูปที่ cache ไว้ วาดเต็มเมื่อหยุด), วาดถนน/ทะเล/สัญลักษณ์, overlay ป้ายชื่อใน screen space |
| `render/build.ts` | ข้อมูลที่ renderer ต้องใช้ (raster, contour, ตำแหน่งสัญลักษณ์) คำนวณใน worker |
| `render/style.ts` | ธีม `vivid` และ `vintage`: สี, ฟอนต์, สีของ glyph |
| `render/terrain.ts` | raster ภูมิประเทศ, shading, signed field ของชายฝั่ง |
| `render/contours.ts` | marching squares → เส้นชายฝั่ง/คอนทัวร์ |
| `render/vectors.ts` | เส้นชายฝั่งและแม่น้ำเป็น Path2D (ความกว้างแม่น้ำตาม flux) |
| `render/glyphs.ts` | แคตตาล็อก glyph (ภูเขา, เนิน, ต้นไม้, ปราสาท, เมือง, หมู่บ้าน, สมอ, เรือ, งูทะเล) |
| `render/sprites.ts` | sprite atlas: วาด glyph ครั้งเดียวต่อธีม/ความละเอียด แล้ว `drawImage` |
| `render/sprites-places.ts` | วาดรูปเมือง/ปราสาท/หมู่บ้าน/สมอ/เรือ/งูทะเลลง atlas |
| `render/symbols.ts` | เลือกตำแหน่ง glyph ภูเขา/ป่า (pure data) |
| `render/labels.ts` | วาดเมืองและป้ายชื่อเมือง/อาณาจักร พร้อมหลบกัน |
| `render/feature-labels.ts` | ชื่อภูมิประเทศ/ทะเลแบบตัวอักษรโค้งตามเส้น, หลบป้ายอื่น |
| `render/political.ts` | ขอบเขตและตำแหน่งชื่ออาณาจักร |
| `render/decorations.ts` | ชื่อแผนที่, เข็มทิศ, แถบมาตราส่วน, กรอบ |
| `ui/camera.ts` | pan/zoom/pinch, แปลงพิกัด |
| `ui/tools.ts` | เครื่องมือ `select`, `raise`, `lower`, `smooth`, `ridge`, `river`, `lake`, `biome`, `city` + hit-test |
| `ui/inspector.ts` | การ์ดแก้ชื่อ/ข้อมูลเมือง อาณาจักร (ตรา, การปกครอง, ประชากร, ภาษา/รายชื่อเอง, บันทึก) และชื่อภูมิประเทศ |
| `gen/heraldry.ts`, `render/heraldry.ts` | ตราประจำอาณาจักร: ค่าเริ่มต้นจาก seed+วัฒนธรรม (`k.arms` เมื่อผู้ใช้แก้), วาดด้วย Path2D + bitmap cache |
| `gen/realm-info.ts` | การปกครอง (จากชื่อ→วัฒนธรรม), ประมาณประชากร, บทบาทเมือง (`s.role`) |
| `gen/search.ts`, `ui/search.ts` | ค้นหาสถานที่ (Ctrl+F, /): index ชื่อทั้งหมด + จัดอันดับ, `renderer.flyTo`/`markPlace` |
| `io/pdf.ts` | layout กระดาษ A4/A3/A2 ที่ 300 dpi และเขียน PDF หน้าเดียว (JPEG) เอง ไม่ใช้ไลบรารี |
| `io/project.ts` | รูปแบบไฟล์โปรเจกต์ (มีเวอร์ชันและ `migrate`) |
| `io/library.ts`, `ui/library.ts` | My maps: เก็บหลายแผนที่ใน IndexedDB (meta+ภาพย่อ แยกกับไฟล์โปรเจกต์), หน้ารวมแผนที่; `world.mapId` แยกแต่ละแผนที่ และการเปลี่ยนแผนที่ (Generate/Blank/Open) เรียก `doc.reset` ล้างประวัติ undo/redo ทั้งหมด |
| `io/codec.ts`, `io/png16.ts`, `io/download.ts` | บีบอัด, export heightmap 16-bit PNG, ดาวน์โหลด |
| `worker/*` | รัน generate/derive/build/roads นอก main thread (fallback ทำบนหน้าเว็บถ้าไม่มี worker) |

### ข้อควรระวัง
- งานหนักต้องอยู่ใน worker หรือ cache ไว้ อย่าเพิ่มงานต่อเฟรมในเส้นทาง pan/zoom
- ป้ายชื่อห้ามถูกบัง: สัญลักษณ์ใหม่ต้องหลบป้ายชื่อ ชื่อแผนที่ เข็มทิศ และมาตราส่วน
- ข้อมูลใหม่ที่ผู้ใช้แก้ได้ต้องเข้า undo history (`edit/history.ts`) และไฟล์โปรเจกต์ (`io/project.ts`)
- อัปเดต README เมื่อเพิ่มฟีเจอร์
