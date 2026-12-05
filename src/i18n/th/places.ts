/** The words of generated place names (gen/features.ts WORDS, realm and title forms) in Thai. */

// Words of the mountain names. A name is "{pre}{mid} {end}" (Ironfang Peaks) or "{pre} {end}".
export const RANGE_PRE: Record<string, string> = {
  Grey: 'เทา', Iron: 'เหล็ก', Frost: 'เยือกแข็ง', Storm: 'พายุ', Ash: 'เถ้า', Raven: 'อีกา', Wolf: 'หมาป่า', Dragon: 'มังกร', Thunder: 'สายฟ้า',
  Silver: 'เงิน', Black: 'ดำ', Cloud: 'เมฆ', Giant: 'ยักษ์', Broken: 'แตกร้าว', Howling: 'หอน', Ember: 'ถ่านไฟ', Bone: 'กระดูก', Winter: 'เหมันต์',
  Eagle: 'อินทรี', Shadow: 'เงา', Crown: 'มงกุฎ', Sky: 'ฟ้า', Hollow: 'กลวง', Red: 'แดง',
};
export const RANGE_MID: Record<string, string> = {
  spine: 'สันหลัง', fang: 'เขี้ยว', tooth: 'ฟัน', crest: 'ยอด', horn: 'เขา', peak: 'ยอด', helm: 'หมวกเกราะ', shield: 'โล่', wall: 'กำแพง', tusk: 'งา', claw: 'กรงเล็บ', stone: 'หิน',
};
export const RANGE_END: Record<string, string> = {
  Mountains: 'เทือกเขา', Peaks: 'ยอดเขา', Range: 'แนวเขา', Heights: 'เนินสูง', Spires: 'ยอดแหลม', Crags: 'ผาหิน', Teeth: 'เขี้ยวเขา', Fells: 'ทิวเขา', Highlands: 'ที่ราบสูง',
};
export const FOREST_ADJ: Record<string, string> = {
  Whispering: 'กระซิบ', Silent: 'เงียบงัน', Darkling: 'มืดมิด', Elder: 'เฒ่า', Mistveil: 'ม่านหมอก', Old: 'เก่าแก่', Deep: 'ลึก', Tangled: 'พันกัน', Moonlit: 'แสงจันทร์',
  Hollow: 'โพรง', Thorn: 'หนาม', Wild: 'รกชัฏ', Shaded: 'ร่มเงา', Gloaming: 'สนธยา', Weeping: 'ร่ำไห้', Amber: 'อำพัน', Wyrm: 'งูยักษ์', Fae: 'นางฟ้า',
  'Hunter’s': 'นักล่า', Green: 'เขียว', Sleeping: 'หลับใหล', Murmuring: 'พึมพำ',
};
export const FOREST_END: Record<string, string> = {
  Woods: 'ป่า', Forest: 'ป่า', Wood: 'ป่าไม้', Weald: 'ป่าดง', Thicket: 'พงไพร', Holt: 'ดงไม้', Wildwood: 'ป่าดิบ', Greenwood: 'ป่าเขียว', Boughs: 'ดงกิ่งไม้',
};
export const DESERT_ADJ: Record<string, string> = {
  Burning: 'แผดเผา', Red: 'แดง', Glass: 'แก้ว', Bone: 'กระดูก', Endless: 'ไร้สิ้นสุด', Sunscorched: 'แดดเผา', Amber: 'อำพัน', Shifting: 'เคลื่อนที่', Golden: 'สีทอง',
  Thirsting: 'กระหายน้ำ', Pale: 'ซีดจาง', Copper: 'ทองแดง', Silent: 'เงียบงัน', Salt: 'เกลือ',
};
export const DESERT_END: Record<string, string> = {
  Wastes: 'ดินแดนรกร้าง', Sands: 'ผืนทราย', Barrens: 'แดนแห้งแล้ง', Dunes: 'เนินทราย', Desert: 'ทะเลทราย', Expanse: 'ทุ่งกว้าง', Flats: 'ที่ราบเรียบ',
};
/** "Sea of {adj}", "Lake of {adj}" — the thing the water is named for. */
export const WATER_OF: Record<string, string> = {
  Storms: 'พายุ', Mists: 'หมอก', Sorrows: 'ความโศก', Whispers: 'เสียงกระซิบ', Pearls: 'ไข่มุก', Serpents: 'งูยักษ์', Tides: 'กระแสน้ำ', Stars: 'ดวงดาว', Shadows: 'เงามืด',
  Glass: 'แก้ว', Gulls: 'นกนางนวล', Echoes: 'เสียงสะท้อน', Dawn: 'อรุณรุ่ง', Wrecks: 'ซากเรือ', Kings: 'กษัตริย์', Silence: 'ความเงียบ',
};
/** "The {col} Sea", "{col} Bay". */
export const WATER_COL: Record<string, string> = {
  Amber: 'อำพัน', Sapphire: 'ไพลิน', Grey: 'เทา', Silver: 'เงิน', Sunken: 'จมใต้น้ำ', Shimmering: 'ระยิบระยับ', Restless: 'ไม่สงบ', Iron: 'เหล็ก', Jade: 'หยก', Cold: 'เยือกเย็น',
  Windward: 'ต้นลม', Twilight: 'สนธยา', Pale: 'ซีดจาง', Crimson: 'แดงเข้ม', Emerald: 'มรกต', Northern: 'เหนือ', Southern: 'ใต้', Western: 'ตะวันตก', Eastern: 'ตะวันออก',
};
/** "{lake} Lake", "{lake}mere". */
export const WATER_LAKE: Record<string, string> = {
  Mirror: 'กระจก', Still: 'นิ่งสงบ', Glimmer: 'ระยิบ', Long: 'ยาว', Deep: 'ลึก', Swan: 'หงส์', Heron: 'นกกระสา', Moon: 'จันทร์', Reed: 'อ้อ', Crystal: 'คริสตัล',
  Silver: 'เงิน', Wyvern: 'ไวเวิร์น', Lantern: 'โคมไฟ', Black: 'ดำ',
};

/** The words in front of a realm's name ("Kingdom of X"), longest first when matched. Thai writes the title and the name together. */
export const REALM_BEFORE: Record<string, string> = {
  'Realm of': 'อาณาจักร', 'Kingdom of': 'ราชอาณาจักร', 'Queendom of': 'ราชินีอาณาจักร', 'Empire of': 'จักรวรรดิ', 'Principality of': 'อาณาเขตเจ้าชาย', 'Duchy of': 'ดัชชี',
  'Sultanate of': 'รัฐสุลต่าน', 'Shogunate of': 'รัฐโชกุน', 'Republic of': 'สาธารณรัฐ', 'Merchant League of': 'สันนิบาตพ่อค้า', 'Council of': 'สภาแห่ง',
  'Free Cities of': 'นครเสรี', 'Theocracy of': 'รัฐศาสนา', 'Jarldom of': 'จาร์ลดอม', 'Thanedom of': 'เธนดอม', 'Khanate of': 'คานาเตะ', 'Dominion of': 'ดินแดนใต้อำนาจ',
  'Tribal Confederation of': 'สมาพันธ์เผ่า', 'Magocracy of': 'จอมเวทาธิปไตย', 'High Court of': 'ราชสำนักสูงสุดแห่ง', 'Dragon Dominion of': 'ดินแดนมังกร',
  'Necrocracy of': 'รัฐอมตะมรณะ', 'Caliphate of': 'รัฐเคาะลีฟะฮ์', 'County of': 'เคาน์ตี', 'Imperium of': 'จักรวรรดิ', 'Elvenhold of': 'ปราการเอลฟ์',
  'Elven High Court of': 'ราชสำนักเอลฟ์', 'Confederation of': 'สมาพันธ์', 'Mountain Kingdom of': 'ราชอาณาจักรบนภูเขา', 'Under-realm of': 'อาณาจักรใต้พิภพ',
  'Dread Realm of': 'อาณาจักรแห่งความสะพรึง', 'Warlands of': 'แดนสงคราม', Celestial: 'แดนสวรรค์',
};
/** The words after a realm's name ("X Clans"). */
export const REALM_AFTER: Record<string, string> = {
  Dynasty: 'ราชวงศ์', Clans: 'เผ่า', Horde: 'ฮอร์ด', Holds: 'ปราการ', Emirate: 'เอมิเรต', Vale: 'หุบเขา', Empire: 'จักรวรรดิ',
};

/** Forms of the map title (gen/world.ts TITLE_FORMS), with {n} for the name. */
export const TITLE_FORMS_TH: Record<string, string> = {
  'Uncharted Realms': 'อาณาจักรที่ยังไม่ถูกสำรวจ',
  'The Realms of {n}': 'อาณาจักรแห่ง{n}',
  'The Known World of {n}': 'โลกที่รู้จักแห่ง{n}',
  'Lands of {n}': 'ดินแดนแห่ง{n}',
  'Map of {n}': 'แผนที่แห่ง{n}',
  'The {n} Chronicles': 'พงศาวดาร{n}',
  'The Continent of {n}': 'ทวีป{n}',
  'The Shores of {n}': 'ชายฝั่ง{n}',
};
