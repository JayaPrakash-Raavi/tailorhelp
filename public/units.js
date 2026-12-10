// How things on a price list are counted, shared by the server and the page.
//
// An item says its own unit in its English name: "Rice (kg)", "Petrol (litre)", "Idli (plate)",
// "Xerox (page)". Rice at 60 for a kilo is then 15 for a quarter kilo and 6 for 100 grams: the
// quantity is kept in the item's own unit (0.25, 0.1) and the money is worked out from it, to the
// nearest rupee, the same way everywhere.
const NAMES = {
  kg: ['kg', 'kgs', 'kilo', 'kilogram'],
  litre: ['litre', 'liter', 'ltr', 'l'],
  metre: ['metre', 'meter', 'm'],
  dozen: ['dozen'],
  plate: ['plate'],
  moora: ['moora'],
  packet: ['packet', 'pack'],
  page: ['page'],
  bunch: ['bunch'],
  piece: ['piece', 'pc', 'pcs'],
  bottle: ['bottle'],
  strip: ['strip'],
};
// The smallest part of one unit that can be sold. Anything not listed is sold whole.
const STEP = { kg: 0.001, litre: 0.001, metre: 0.01, dozen: 0.25, plate: 0.5, moora: 0.5 };

// "Rice (kg)" -> 'kg'; "Soap" -> ''
export function unitOf(nameEn) {
  const said = /\(([^)]+)\)\s*$/.exec(String(nameEn ?? ''))?.[1]?.trim().toLowerCase();
  if (!said) return '';
  return Object.keys(NAMES).find((u) => NAMES[u].includes(said)) ?? '';
}
export const stepOf = (unit) => STEP[unit] ?? 1;
export const partly = (unit) => stepOf(unit) < 1; // can be sold in parts: half a kilo, half a plate
export const maxQty = (unit) => (unit === 'page' ? 5000 : 100);
export const round3 = (n) => Math.round(Number(n) * 1000) / 1000;

// A quantity that can be sold of this unit, or NaN: 0.25 kg yes, 0.25 soap no.
export function cleanQty(value, unit = '') {
  const q = round3(value);
  if (!(q > 0) || q > maxQty(unit)) return NaN;
  const steps = q / stepOf(unit);
  return Math.abs(steps - Math.round(steps)) < 1e-6 ? q : NaN;
}

// What one line costs, to the nearest rupee. Thousandths are whole numbers here, so the page and the
// database always agree: 0.35 kg at 30 is 11, never 10.
export const lineTotal = (qty, price) => Math.round((Math.round(Number(qty) * 1000) * Number(price)) / 1000);
export const itemsTotal = (items) => (items ?? []).reduce((sum, it) => sum + lineTotal(it.qty, it.price), 0);
// The same sum inside SQLite (order_items.qty, order_items.price)
export const SQL_LINE_TOTAL = 'CAST(ROUND(ROUND(qty * 1000) * price / 1000.0) AS INTEGER)';

// "Rice (kg)" -> "Rice"; the unit word in the language of the name: "బియ్యం (కేజీ)" -> "కేజీ"
export const baseName = (name) => String(name ?? '').replace(/\s*\([^)]*\)\s*$/, '').trim() || String(name ?? '');
export const unitWord = (name) => /\(([^)]+)\)\s*$/.exec(String(name ?? ''))?.[1]?.trim() ?? '';

const SMALL = {
  kg: { en: 'g', te: 'గ్రా', hi: 'ग्राम', ta: 'கிராம்', kn: 'ಗ್ರಾಂ', bn: 'গ্রাম', mr: 'ग्रॅम', gu: 'ગ્રામ', ml: 'ഗ്രാം', pa: 'ਗ੍ਰਾਮ', or: 'ଗ୍ରାମ' },
  litre: { en: 'ml', te: 'మి.లీ', hi: 'मिली', ta: 'மி.லி', kn: 'ಮಿ.ಲೀ', bn: 'মিলি', mr: 'मिली', gu: 'મિલી', ml: 'മി.ലി', pa: 'ਮਿ.ਲੀ', or: 'ମି.ଲି' },
};
const SMALL_SAID = {
  kg: { en: 'grams', te: 'గ్రాములు', hi: 'ग्राम', ta: 'கிராம்', kn: 'ಗ್ರಾಂ', bn: 'গ্রাম', mr: 'ग्रॅम', gu: 'ગ્રામ', ml: 'ഗ്രാം', pa: 'ਗ੍ਰਾਮ', or: 'ଗ୍ରାମ' },
  litre: { en: 'millilitres', te: 'మిల్లీ లీటర్లు', hi: 'मिलीलीटर', ta: 'மில்லி லிட்டர்', kn: 'ಮಿಲಿ ಲೀಟರ್', bn: 'মিলিলিটার', mr: 'मिलीलीटर', gu: 'મિલીલીટર', ml: 'മില്ലിലിറ്റർ', pa: 'ਮਿਲੀਲੀਟਰ', or: 'ମିଲିଲିଟର' },
};
const GLYPH = { 0.25: '¼', 0.5: '½', 0.75: '¾' };
const PART_SAID = {
  0.25: { en: 'quarter', te: 'పావు', hi: 'पाव', ta: 'கால்', kn: 'ಕಾಲು', bn: 'পোয়া', mr: 'पाव', gu: 'પા', ml: 'കാൽ', pa: 'ਪਾਈਆ', or: 'ପା' },
  0.5: { en: 'half', te: 'అర', hi: 'आधा', ta: 'அரை', kn: 'ಅರ್ಧ', bn: 'আধা', mr: 'अर्धा', gu: 'અડધો', ml: 'അര', pa: 'ਅੱਧਾ', or: 'ଅଧା' },
  0.75: { en: 'three quarter', te: 'ముప్పావు', hi: 'पौना', ta: 'முக்கால்', kn: 'ಮುಕ್ಕಾಲು', bn: 'পৌনে', mr: 'पाऊण', gu: 'પોણો', ml: 'മുക്കാൽ', pa: 'ਪੌਣਾ', or: 'ତିନି ପା' },
};

// How much, as it is written on the card and the bill: "250 g", "1½ kg", "4.762 litre", "½ dozen".
// word: the unit in the language shown (from the item's own name); it falls back to the English unit.
export function qtyText(qty, unit, word = '', lang = 'en') {
  const q = round3(qty);
  if (!unit) return String(q);
  if (SMALL[unit] && q < 1) return `${Math.round(q * 1000)} ${SMALL[unit][lang] ?? SMALL[unit].en}`;
  const whole = Math.floor(q);
  const part = round3(q - whole);
  return `${GLYPH[part] ? `${whole || ''}${GLYPH[part]}` : q} ${word || unit}`;
}
// The same for the voice: "250 grams", "half dozen", "1.5 kg"
export function qtySaid(qty, unit, word = '', lang = 'en') {
  const q = round3(qty);
  if (!unit) return String(q);
  if (SMALL_SAID[unit] && q < 1) return `${Math.round(q * 1000)} ${SMALL_SAID[unit][lang] ?? SMALL_SAID[unit].en}`;
  if (PART_SAID[q]) return `${PART_SAID[q][lang] ?? PART_SAID[q].en} ${word || unit}`;
  return `${q} ${word || unit}`;
}

// One line of an order in words. name: the item in the language shown; nameEn: its English name,
// which carries the unit. Things sold by weight, volume or part read "500 g Sugar"; the rest "2× Soap".
export function lineLabel(qty, name, nameEn = name, lang = 'en') {
  const unit = unitOf(nameEn);
  return partly(unit) ? `${qtyText(qty, unit, unitWord(name), lang)} ${baseName(name)}` : `${round3(qty)}× ${name}`;
}
export function lineSaid(qty, name, nameEn = name, lang = 'en') {
  const unit = unitOf(nameEn);
  return partly(unit) ? `${qtySaid(qty, unit, unitWord(name), lang)} ${baseName(name)}` : `${round3(qty)} ${name}`;
}
