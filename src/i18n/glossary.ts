/**
 * Fixed Thai terms for the fantasy words of the interface. One list, used three ways: the dictionary files keep to
 * it (a test checks that a Thai text which names one of these things uses the agreed word), docs/glossary-th.md is
 * generated from it for review, and the map-name layer takes its prefixes from the same words.
 */
export interface Term {
  en: string;
  th: string;
  /** Other words that were considered; shown in the review file. */
  alt?: string;
  note?: string;
}

export const GLOSSARY: readonly Term[] = [
  { en: 'Realm', th: 'อาณาจักร', note: 'Any state on the map, whatever its government' },
  { en: 'Kingdom', th: 'ราชอาณาจักร', note: 'The form of government; “Kingdoms” as a count says อาณาจักร' },
  { en: 'Fief', th: 'แคว้น', alt: 'ขัณฑสีมา, เขตศักดินา', note: 'The land a noble house holds inside a realm' },
  { en: 'Noble house', th: 'ตระกูลขุนนาง', note: 'Short form in cards: ตระกูล' },
  { en: 'House', th: 'ตระกูล' },
  { en: 'Capital', th: 'เมืองหลวง' },
  { en: 'Town', th: 'เมือง' },
  { en: 'Village', th: 'หมู่บ้าน' },
  { en: 'Fort', th: 'ป้อมปราการ' },
  { en: 'Settlement', th: 'ชุมชน' },
  { en: 'Biome', th: 'ชีวนิเวศ', alt: 'ภูมิประเทศ (kept for Terrain), เขตนิเวศ' },
  { en: 'Terrain', th: 'ภูมิประเทศ' },
  { en: 'Seed', th: 'ซีด', note: 'The code that makes the same world every time' },
  { en: 'Re-roll', th: 'สุ่มใหม่' },
  { en: 'Pin', th: 'หมุด' },
  { en: 'Ruler', th: 'ไม้บรรทัด' },
  { en: 'Lock', th: 'ล็อก' },
  { en: 'Undo', th: 'ย้อนกลับ' },
  { en: 'Redo', th: 'ทำซ้ำ' },
  { en: 'Coast', th: 'ชายฝั่ง' },
  { en: 'Sea', th: 'ทะเล' },
  { en: 'Lake', th: 'ทะเลสาบ' },
  { en: 'River', th: 'แม่น้ำ' },
  { en: 'Mountain range', th: 'เทือกเขา', note: 'Also the prefix of named ranges: เทือกเขา…' },
  { en: 'Forest', th: 'ป่า' },
  { en: 'Desert', th: 'ทะเลทราย' },
  { en: 'Brush', th: 'แปรง' },
  { en: 'My maps', th: 'แผนที่ของฉัน' },
  { en: 'Legend', th: 'คำอธิบายสัญลักษณ์' },
  { en: 'Culture', th: 'วัฒนธรรม' },
  { en: 'Government', th: 'การปกครอง' },
  { en: 'Heightmap', th: 'แผนที่ความสูง' },
  { en: 'Layers', th: 'ชั้นแผนที่' },
  { en: 'Coat of arms', th: 'ตราประจำอาณาจักร' },
  { en: 'Empire', th: 'จักรวรรดิ' },
  { en: 'Sultanate', th: 'รัฐสุลต่าน' },
];
