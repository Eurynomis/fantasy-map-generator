/**
 * Thai for the titles and land words of every government's court (gen/realm-info.ts GOV_TITLES). Used by the
 * interface dictionary (rank lists in a realm's card) and by the map-name layer (a fief called "Duchy of Valmar").
 */
export const TITLE_WORDS: Record<string, string> = {
  // rulers
  King: 'กษัตริย์', Queen: 'ราชินี', Emperor: 'จักรพรรดิ', Prince: 'เจ้าชาย', Duke: 'ดยุก', Sultan: 'สุลต่าน', Shogun: 'โชกุน',
  Consul: 'กงสุล', 'Prime Magnate': 'เศรษฐีเอก', 'First Elder': 'ผู้อาวุโสสูงสุด', 'First Magistrate': 'ประธานผู้พิพากษา',
  'High Priest': 'มหาปุโรหิต', Warchief: 'หัวหน้าสงคราม', 'High Jarl': 'จาร์ลสูงสุด', 'High Thane': 'เธนสูงสุด', Khan: 'ข่าน',
  Warlord: 'จอมสงคราม', Tyrant: 'ทรราช', 'Paramount Chief': 'หัวหน้าสูงสุด', Archmage: 'มหาจอมเวท', 'High King': 'มหากษัตริย์',
  'Lich King': 'ราชาลิช', 'Great Dragon': 'มังกรเฒ่า',
  // ranks
  Count: 'เคานต์', Baron: 'บารอน', Duchess: 'ดัชเชส', Countess: 'เคาน์เตส', Baroness: 'บารอเนส', 'Grand Duke': 'แกรนด์ดยุก',
  Marquis: 'มาร์ควิส', Lord: 'ลอร์ด', Viscount: 'ไวส์เคานต์', Emir: 'เอมีร์', Bey: 'เบย์', Agha: 'อากา', 'Great Daimyo': 'ไดเมียวใหญ่',
  Daimyo: 'ไดเมียว', Hatamoto: 'ฮาตาโมโตะ', Governor: 'ผู้ว่าการ', Magistrate: 'ผู้พิพากษา', Warden: 'ผู้พิทักษ์',
  Magnate: 'เศรษฐี', 'Merchant Prince': 'เจ้าพ่อการค้า', Guildmaster: 'นายสมาคม', Elder: 'ผู้อาวุโส', Steward: 'ข้าหลวง',
  Mayor: 'นายกเทศมนตรี', Syndic: 'ซินดิก', Archbishop: 'อัครสังฆราช', Bishop: 'สังฆราช', Abbot: 'เจ้าอาวาส',
  'Great Chieftain': 'หัวหน้าเผ่าใหญ่', Chieftain: 'หัวหน้าเผ่า', 'Clan Elder': 'ผู้เฒ่าตระกูล', Jarl: 'จาร์ล', Hersir: 'เฮอร์เซอร์',
  Thegn: 'เธน', Thane: 'เธน', Reeve: 'รีฟ', Noyan: 'โนยอน', Beg: 'เบก', Bahadur: 'บาฮาดูร์', Captain: 'กัปตัน', Satrap: 'ซาแทรป',
  Overseer: 'ผู้กำกับดูแล', Magus: 'จอมเวท', 'Warden-Mage': 'จอมเวทผู้พิทักษ์', Adept: 'ผู้ชำนาญเวท', Necromancer: 'เนโครแมนเซอร์',
  'Revenant Lord': 'เจ้าผู้คืนชีพ', Wight: 'ไวต์', 'Drake Lord': 'จอมเดรก', 'Wyrm Knight': 'อัศวินไวร์ม', 'Scale-Warden': 'ผู้พิทักษ์เกล็ด',
  // lands
  Duchy: 'ดัชชี', County: 'เคาน์ตี', Barony: 'บารอนี', 'Grand Duchy': 'แกรนด์ดัชชี', Principality: 'อาณาเขตเจ้าชาย', March: 'เขตชายแดน',
  Manor: 'คฤหาสน์', Viscounty: 'ไวส์เคาน์ตี', Emirate: 'เอมิเรต', Beylik: 'เบย์ลิก', Aghalik: 'อากาลิก', 'Great Domain': 'แคว้นใหญ่',
  Domain: 'แคว้น', Estate: 'ที่ดินศักดินา', Province: 'มณฑล', District: 'เขต', Ward: 'ย่าน', Syndicate: 'สหภาพการค้า',
  Concession: 'เขตสัมปทาน', Quarter: 'ย่าน', Circle: 'วงสภา', Holding: 'เขตปกครอง', 'Free City': 'นครเสรี', Borough: 'เขตเมือง',
  Archdiocese: 'อัครมณฑลสงฆ์', Diocese: 'มณฑลสงฆ์', Abbey: 'อาราม', 'Greater Clanlands': 'ดินแดนตระกูลใหญ่', Clanlands: 'ดินแดนตระกูล',
  Glen: 'หุบเขาตระกูล', Jarldom: 'จาร์ลดอม', Hundred: 'ฮันเดรด', Thanedom: 'เธนดอม', Shire: 'เชียร์', Ulus: 'อูลุส', Tumen: 'ทูเมน',
  Ail: 'ไอล์', 'Great Warband': 'กองรบใหญ่', Warband: 'กองรบ', Camp: 'ค่าย', Satrapy: 'ซาแทรปี', 'Great Tribe': 'เผ่าใหญ่',
  Tribe: 'เผ่า', Band: 'กลุ่มเผ่า', Arcanate: 'มณฑลเวท', Spire: 'หอคอยเวท', Princedom: 'รัฐเจ้าชาย', Lordship: 'แคว้นลอร์ด',
  Wardenship: 'แคว้นผู้พิทักษ์', 'Great Hold': 'มหาปราการ', Hold: 'ปราการ', Hall: 'โถงปราการ', Necropolis: 'นครแห่งความตาย',
  Barrow: 'เนินฝังศพ', Crypt: 'สุสานใต้ดิน', Roost: 'รังพัก', Eyrie: 'รังผา', Lair: 'ถ้ำมังกร',
  // the royal house's own land
  'Crown Lands': 'ดินแดนราชบัลลังก์', 'Imperial Domain': 'ดินแดนจักรพรรดิ', 'Princely Lands': 'ดินแดนเจ้าชาย', 'Ducal Lands': 'ดินแดนดยุก',
  'Sultan’s Domain': 'ดินแดนสุลต่าน', 'Shogun’s Domain': 'ดินแดนโชกุน', 'Capital District': 'เขตเมืองหลวง', 'Holy See': 'สันตะสำนัก',
  Homeland: 'แผ่นดินเกิด', 'Khan’s Horde': 'ฮอร์ดของข่าน', Warcamp: 'ค่ายสงคราม', 'Tyrant’s Domain': 'ดินแดนทรราช',
  'Arcane Heartland': 'ใจกลางแดนเวท', 'Court Lands': 'ดินแดนราชสำนัก', 'Throne Hold': 'ปราการบัลลังก์', Deathlands: 'แดนมรณะ',
  'Dragon’s Hoard': 'คลังสมบัติมังกร',
};
