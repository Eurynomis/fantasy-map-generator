# Thai glossary (for review)

The fixed Thai words of the interface and of generated names. Generated from `src/i18n/glossary.ts`;
a test checks that the Thai dictionary keeps to them. Change a word there, run `FMG_WRITE=1 npx vitest run tests/i18n-glossary.test.ts`, and review the diff.

| English | Thai | Other words considered | Note |
| --- | --- | --- | --- |
| Realm | อาณาจักร |  | Any state on the map, whatever its government |
| Kingdom | ราชอาณาจักร |  | The form of government; “Kingdoms” as a count says อาณาจักร |
| Fief | แคว้น | ขัณฑสีมา, เขตศักดินา | The land a noble house holds inside a realm |
| Noble house | ตระกูลขุนนาง |  | Short form in cards: ตระกูล |
| House | ตระกูล |  |  |
| Capital | เมืองหลวง |  |  |
| Town | เมือง |  |  |
| Village | หมู่บ้าน |  |  |
| Fort | ป้อมปราการ |  |  |
| Settlement | ชุมชน |  |  |
| Biome | ชีวนิเวศ | ภูมิประเทศ (kept for Terrain), เขตนิเวศ |  |
| Terrain | ภูมิประเทศ |  |  |
| Seed | ซีด |  | The code that makes the same world every time |
| Re-roll | สุ่มใหม่ |  |  |
| Pin | หมุด |  |  |
| Ruler | ไม้บรรทัด |  |  |
| Lock | ล็อก |  |  |
| Undo | ย้อนกลับ |  |  |
| Redo | ทำซ้ำ |  |  |
| Coast | ชายฝั่ง |  |  |
| Sea | ทะเล |  |  |
| Lake | ทะเลสาบ |  |  |
| River | แม่น้ำ |  |  |
| Mountain range | เทือกเขา |  | Also the prefix of named ranges: เทือกเขา… |
| Forest | ป่า |  |  |
| Desert | ทะเลทราย |  |  |
| Brush | แปรง |  |  |
| My maps | แผนที่ของฉัน |  |  |
| Legend | คำอธิบายสัญลักษณ์ |  |  |
| Culture | วัฒนธรรม |  |  |
| Government | การปกครอง |  |  |
| Heightmap | แผนที่ความสูง |  |  |
| Layers | ชั้นแผนที่ |  |  |
| Coat of arms | ตราประจำอาณาจักร |  |  |
| Empire | จักรวรรดิ |  |  |
| Sultanate | รัฐสุลต่าน |  |  |

## Titles and land words of the governments

| English | Thai |
| --- | --- |
| King | กษัตริย์ |
| Queen | ราชินี |
| Emperor | จักรพรรดิ |
| Prince | เจ้าชาย |
| Duke | ดยุก |
| Sultan | สุลต่าน |
| Shogun | โชกุน |
| Consul | กงสุล |
| Prime Magnate | เศรษฐีเอก |
| First Elder | ผู้อาวุโสสูงสุด |
| First Magistrate | ประธานผู้พิพากษา |
| High Priest | มหาปุโรหิต |
| Warchief | หัวหน้าสงคราม |
| High Jarl | จาร์ลสูงสุด |
| High Thane | เธนสูงสุด |
| Khan | ข่าน |
| Warlord | จอมสงคราม |
| Tyrant | ทรราช |
| Paramount Chief | หัวหน้าสูงสุด |
| Archmage | มหาจอมเวท |
| High King | มหากษัตริย์ |
| Lich King | ราชาลิช |
| Great Dragon | มังกรเฒ่า |
| Count | เคานต์ |
| Baron | บารอน |
| Duchess | ดัชเชส |
| Countess | เคาน์เตส |
| Baroness | บารอเนส |
| Grand Duke | แกรนด์ดยุก |
| Marquis | มาร์ควิส |
| Lord | ลอร์ด |
| Viscount | ไวเคานต์ |
| Emir | เอมีร์ |
| Bey | เบย์ |
| Agha | อากา |
| Great Daimyo | ไดเมียวใหญ่ |
| Daimyo | ไดเมียว |
| Hatamoto | ฮาตาโมโตะ |
| Governor | ผู้ว่าการ |
| Magistrate | ผู้พิพากษา |
| Warden | ผู้พิทักษ์ |
| Magnate | เศรษฐี |
| Merchant Prince | เจ้าพ่อการค้า |
| Guildmaster | นายสมาคม |
| Elder | ผู้อาวุโส |
| Steward | ข้าหลวง |
| Mayor | นายกเทศมนตรี |
| Syndic | ซินดิก |
| Archbishop | อัครสังฆราช |
| Bishop | สังฆราช |
| Abbot | เจ้าอาวาส |
| Great Chieftain | หัวหน้าเผ่าใหญ่ |
| Chieftain | หัวหน้าเผ่า |
| Clan Elder | ผู้เฒ่าตระกูล |
| Jarl | จาร์ล |
| Hersir | เฮอร์เซอร์ |
| Thegn | เธน |
| Thane | เธน |
| Reeve | รีฟ |
| Noyan | โนยอน |
| Beg | เบก |
| Bahadur | บาฮาดูร์ |
| Captain | กัปตัน |
| Satrap | ซาแทรป |
| Overseer | ผู้กำกับดูแล |
| Magus | จอมเวท |
| Warden-Mage | จอมเวทผู้พิทักษ์ |
| Adept | ผู้ชำนาญเวท |
| Necromancer | เนโครแมนเซอร์ |
| Revenant Lord | เจ้าผู้คืนชีพ |
| Wight | ไวต์ |
| Drake Lord | จอมเดรก |
| Wyrm Knight | อัศวินไวร์ม |
| Scale-Warden | ผู้พิทักษ์เกล็ด |
| Duchy | ดัชชี |
| County | เคาน์ตี |
| Barony | บารอนี |
| Grand Duchy | แกรนด์ดัชชี |
| Principality | อาณาเขตเจ้าชาย |
| March | เขตชายแดน |
| Manor | คฤหาสน์ |
| Viscounty | ไวเคานต์ตี |
| Emirate | เอมิเรต |
| Beylik | เบย์ลิก |
| Aghalik | อากาลิก |
| Great Domain | แคว้นใหญ่ |
| Domain | แคว้น |
| Estate | ที่ดินศักดินา |
| Province | มณฑล |
| District | เขต |
| Ward | ย่าน |
| Syndicate | สหภาพการค้า |
| Concession | เขตสัมปทาน |
| Quarter | ย่าน |
| Circle | วงสภา |
| Holding | เขตปกครอง |
| Free City | นครเสรี |
| Borough | เขตเมือง |
| Archdiocese | อัครมณฑลสงฆ์ |
| Diocese | มณฑลสงฆ์ |
| Abbey | อาราม |
| Greater Clanlands | ดินแดนตระกูลใหญ่ |
| Clanlands | ดินแดนตระกูล |
| Glen | หุบเขาตระกูล |
| Jarldom | จาร์ลดอม |
| Hundred | ฮันเดรด |
| Thanedom | เธนดอม |
| Shire | เชียร์ |
| Ulus | อูลุส |
| Tumen | ทูเมน |
| Ail | ไอล์ |
| Great Warband | กองรบใหญ่ |
| Warband | กองรบ |
| Camp | ค่าย |
| Satrapy | ซาแทรปี |
| Great Tribe | เผ่าใหญ่ |
| Tribe | เผ่า |
| Band | กลุ่มเผ่า |
| Arcanate | มณฑลเวท |
| Spire | หอคอยเวท |
| Princedom | รัฐเจ้าชาย |
| Lordship | แคว้นลอร์ด |
| Wardenship | แคว้นผู้พิทักษ์ |
| Great Hold | มหาปราการ |
| Hold | ปราการ |
| Hall | โถงปราการ |
| Necropolis | นครแห่งความตาย |
| Barrow | เนินฝังศพ |
| Crypt | สุสานใต้ดิน |
| Roost | รังพัก |
| Eyrie | รังผา |
| Lair | ถ้ำมังกร |
| Marquess | มาร์ควิส |
| Marchioness | มาร์เชียเนส |
| Viscountess | ไวเคานต์เทส |
| Earl | เอิร์ล |
| Baronet | บารอเน็ต |
| Grand Emir | เอมีร์ใหญ่ |
| Sheikh | ชีค |
| Gokenin | โกเคนิน |
| Jizamurai | จิซามูไร |
| Prefect | เปรเฟกต์ |
| Factor | ตัวแทนการค้า |
| Broker | นายหน้า |
| High Elder | ผู้อาวุโสสูง |
| Keeper | ผู้ดูแล |
| Lord Mayor | นายกเทศมนตรีใหญ่ |
| Alderman | สมาชิกสภาเมือง |
| Prior | อธิการ |
| Deacon | มัคนายก |
| Tacksman | แท็กส์แมน |
| Kinsman | ญาติหัวหน้า |
| Drengr | เดรงกร์ |
| Karl | คาร์ล |
| Ealdorman | เอลดอร์แมน |
| Ceorl | เซออร์ล |
| Tarkhan | ทาร์คาน |
| Nukur | นูกูร์ |
| Sergeant | จ่า |
| Raider | นักปล้น |
| Grand Satrap | ซาแทรปใหญ่ |
| Taskmaster | นายงาน |
| Headman | ผู้ใหญ่บ้าน |
| Hunter | นายพราน |
| Acolyte | ผู้ฝึกเวท |
| Apprentice | ศิษย์เวท |
| Ranger | เรนเจอร์ |
| Delver | นักขุดเหมือง |
| Ghoul | กูล |
| Thrall | ทาสผี |
| Ember-Keeper | ผู้เฝ้าถ่านไฟ |
| Hoard-Thrall | ทาสคลังสมบัติ |
| Baronetcy | บารอเน็ตซี |
| Earldom | เอิร์ลดอม |
| Grand Emirate | เอมิเรตใหญ่ |
| Sheikhdom | รัฐชีค |
| Stipend Lands | ที่ดินเบี้ยหวัด |
| Homestead | เรือนไร่ |
| Prefecture | จังหวัด |
| Parish | ตำบล |
| Exchange | ตลาดแลกเปลี่ยน |
| Stall | แผงการค้า |
| Great Circle | วงสภาใหญ่ |
| Hearth | เตาผิง |
| City | นคร |
| Precinct | เขตย่อย |
| Priory | อารามย่อย |
| Strath | ลุ่มน้ำกว้าง |
| Croft | ไร่นาเล็ก |
| Steading | สเตดดิง |
| Farmstead | ฟาร์มสเตด |
| Ealdordom | เอลดอร์ดอม |
| Hide | ไฮด์ |
| Great Ulus | อูลุสใหญ่ |
| Mingghan | มิงกัน |
| Company | กองร้อย |
| Pack | ฝูง |
| Grand Satrapy | ซาแทรปีใหญ่ |
| Workyard | ลานงาน |
| Clan | เครือญาติ |
| Sanctum | ห้องศักดิ์สิทธิ์ |
| Study | ห้องศึกษาเวท |
| Glade | ลานป่า |
| Grove | ดงไม้ |
| Deep | ห้วงลึก |
| Delve | เหมืองลึก |
| Ossuary | ห้องกระดูก |
| Grave | หลุมศพ |
| Cinder-Den | โพรงเถ้าถ่าน |
| Nest | รัง |
| Crown Lands | ดินแดนราชบัลลังก์ |
| Imperial Domain | ดินแดนจักรพรรดิ |
| Princely Lands | ดินแดนเจ้าชาย |
| Ducal Lands | ดินแดนดยุก |
| Sultan’s Domain | ดินแดนสุลต่าน |
| Shogun’s Domain | ดินแดนโชกุน |
| Capital District | เขตเมืองหลวง |
| Holy See | สันตะสำนัก |
| Homeland | แผ่นดินเกิด |
| Khan’s Horde | ฮอร์ดของข่าน |
| Warcamp | ค่ายสงคราม |
| Tyrant’s Domain | ดินแดนทรราช |
| Arcane Heartland | ใจกลางแดนเวท |
| Court Lands | ดินแดนราชสำนัก |
| Throne Hold | ปราการบัลลังก์ |
| Deathlands | แดนมรณะ |
| Dragon’s Hoard | คลังสมบัติมังกร |
