// How much of an item was asked for, in the words shops use: "half kg sugar", "పావు కేజీ చక్కెర",
// "डेढ़ किलो चावल", "250 grams dal", "500 ml oil", "half dozen bananas", "petrol for 500 rupees",
// "20 pages 3 copies xerox". The item's own unit comes from the price list ("Sugar (kg)"), and the
// quantity is worked out in that unit: a quarter kilo is 0.25, 100 grams is 0.1, and 500 rupees of
// petrol at 105 a litre is 4.762 litres.
//
// Plain counts ("two blouses", "3 soap") are left to the counter's own rules in parser.js: this file
// only speaks up when a unit, a part of one, or money for an item was said.
import { normalize, isNum } from './text.js';
import { unitOf, stepOf, cleanQty, round3, lineTotal } from '../public/units.js';

const set = (list) => new Set(list.map(normalize));
const stemsOf = (list) => list.map(normalize);

// [the unit it measures, how many of that unit one of these is, exact words, word beginnings (for
// languages that add endings: కేజీలు, கிலோவுக்கு, ಕೆಜಿಗೆ)]
const SAID_UNITS = [
  ['kg', 1, ['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms', 'किलो', 'किलोग्राम', 'केजी'], ['కేజీ', 'కిలో', 'கிலோ', 'ಕೆಜಿ', 'ಕೇಜಿ', 'ಕಿಲೋ']],
  ['kg', 0.001, ['g', 'gm', 'gms', 'gram', 'grams', 'ग्राम'], ['గ్రామ', 'గ్రాము', 'கிராம', 'ಗ್ರಾಂ', 'ಗ್ರಾಮ']],
  ['litre', 1, ['l', 'ltr', 'ltrs', 'litre', 'litres', 'liter', 'liters', 'लीटर', 'लिटर'], ['లీటర', 'లీటరు', 'லிட்டர', 'ಲೀಟರ']],
  ['litre', 0.001, ['ml', 'mili', 'milli', 'millilitre', 'millilitres', 'milliliter', 'milliliters', 'मिली', 'एमएल', 'मिलीलीटर'], ['మిల్లీ', 'ఎంఎల', 'மில்லி', 'எம்எல', 'ಮಿಲಿ', 'ಎಂಎಲ']],
  ['dozen', 1, ['dozen', 'dozens', 'darjan', 'darzan', 'darjen', 'दर्जन', 'ডজন', 'डझन', 'ડઝન', 'ഡസൻ', 'ਦਰਜਨ', 'ଡଜନ'], ['డజన', 'டஜன', 'ಡಜನ']],
  // a box, a tin, a carton: a count however it is packed ("2 peti tel", "10 dibba paracetamol")
  ['box', 1, ['box', 'boxes', 'peti', 'petti', 'dibba', 'dibbe', 'dabba', 'dabbe', 'carton', 'cartons', 'पेटी', 'डिब्बा', 'डिब्बे', 'डब्बा', 'डब्बे'], ['డబ్బా', 'பெட்டி', 'ಡಬ್ಬ']],
  ['packet', 1, ['packet', 'packets', 'pack', 'packs', 'पैकेट'], ['ప్యాకెట', 'பாக்கெட', 'ಪ್ಯಾಕೆಟ']],
  ['plate', 1, ['plate', 'plates', 'प्लेट'], ['ప్లేట', 'பிளேட', 'ಪ್ಲೇಟ']],
  ['page', 1, ['page', 'pages', 'पेज', 'पन्ना', 'पन्ने'], ['పేజీ', 'పేజ', 'பக்க', 'ಪೇಜ', 'ಪುಟ']],
  // "కట్టారు" and "கட்டினாங்க" (paid) begin like the word for a bunch, so these are whole words only
  ['bunch', 1, ['bunch', 'bunches', 'गड्डी', 'కట్ట', 'కట్టలు', 'కట్టల', 'கட்டு', 'கட்டுகள்', 'ಕಟ್ಟು', 'ಕಟ್ಟುಗಳು'], []],
  ['moora', 1, ['moora', 'mooras', 'mora', 'moras', 'mura', 'muram', 'muzham', 'mozham', 'molam', 'मूरा', 'गजरा'], ['మూర', 'முழ', 'ಮೊಳ']],
  ['piece', 1, ['piece', 'pieces', 'pcs', 'पीस', 'नग'], ['పీస', 'பீஸ', 'ಪೀಸ']],
  ['bottle', 1, ['bottle', 'bottles', 'बोतल'], ['బాటిల', 'பாட்டில', 'ಬಾಟಲ']],
  ['strip', 1, ['strip', 'strips', 'patta', 'patte', 'pattaa', 'पत्ता', 'पत्ते'], ['స్ట్రిప', 'ஸ்ட்ரிப', 'ಸ್ಟ್ರಿಪ']],
].map(([unit, f, exact, stems]) => ({ unit, f, exact: set(exact), stems: stemsOf(stems) }));

// Parts of one: a half, a quarter, three quarters.
const PARTS = new Map([
  [0.5, ['half', 'aadha', 'adha', 'aadhi', 'ara', 'arai', 'ardha', 'आधा', 'आधी', 'आधे', 'अर्धा', 'అర', 'అర్ధ', 'அரை', 'ಅರ್ಧ']],
  [0.25, ['quarter', 'quarters', 'fourth', 'paav', 'pav', 'pau', 'pao', 'paavu', 'pavu', 'kaal', 'kaalu', 'पाव', 'पौवा', 'పావు', 'கால்', 'ಕಾಲು', 'ಪಾವು']],
  [0.75, ['muppavu', 'mukkal', 'mukkaal', 'pauna', 'paun', 'paune', 'पौन', 'पौना', 'पौने', 'ముప్పావు', 'முக்கால்', 'ಮುಕ್ಕಾಲು']],
  [1.25, ['sawa', 'sava', 'सवा']], // "सवा किलो": one and a quarter ("सवा दो" is already 2.25 as a number)
].flatMap(([v, words]) => words.map((w) => [normalize(w), v])));
// Said as one word with the unit: "అరకేజీ", "పావుకిలో", "அரைக்கிலோ", "ಅರ್ಧಕೆಜಿ"
const GLUED_PARTS = [...PARTS].filter(([w]) => /[^\x00-\x7f]/.test(w)).sort((a, b) => b[0].length - a[0].length);
const HALF_MORE = normalize('న్నర'); // "కేజీన్నర": a kilo and a half

const CURRENCY_WORDS = set(['rs', 'rupee', 'rupees', 'inr', 'rupaye', 'rupaiye', 'rupay', 'rupaya', 'rupai']);
const CURRENCY_STEMS = stemsOf(['रुपय', 'रुपए', 'रुपया', 'రూపాయ', 'ரூபா', 'ರೂಪಾಯ', 'টাকা', 'રૂપિય', 'രൂപ', 'ਰੁਪਏ', 'ଟଙ୍କା']);
// "500 ka petrol", "सौ की चीनी", "500 కి petrol", "100 க்கு", "100 ಕ್ಕೆ": that much money's worth
const WORTH = set(['ka', 'ki', 'ke', 'का', 'की', 'के', 'కి', 'కు', 'க்கு', 'ಕ್ಕೆ', 'worth']);
const GLUE_BEFORE = set(['of', 'worth', 'ka', 'ki', 'ke', 'का', 'की', 'के', 'wala', 'wali', 'वाला', 'वाली', 'కి', 'కు', 'க்கு', 'ಕ್ಕೆ']);
const GLUE_AFTER = set(['for', 'worth', 'of', 'కి', 'కు']);
const A = set(['a', 'an']);
const COPIES = set(['copy', 'copies', 'set', 'sets', 'कॉपी', 'कापी', 'प्रति', 'प्रतियां', 'प्रतियाँ', 'కాపీ', 'కాపీలు', 'காப்பி', 'காப்பிகள்', 'ಕಾಪಿ', 'ಕಾಪಿಗಳು', 'ಪ್ರತಿ', 'ಪ್ರತಿಗಳು']);

const unitFor = (t) => {
  if (!t) return null;
  const hit = SAID_UNITS.find((u) => u.exact.has(t)) ?? SAID_UNITS.find((u) => u.stems.some((s) => t.startsWith(s)));
  return hit ? { unit: hit.unit, f: hit.f, half: t.endsWith(HALF_MORE) } : null;
};
const partOf = (t) => PARTS.get(t) ?? null;
const isCurrency = (t) => Boolean(t) && (CURRENCY_WORDS.has(t) || CURRENCY_STEMS.some((s) => t.startsWith(s)));
function glued(t) {
  if (!t) return null;
  for (const [w, v] of GLUED_PARTS) {
    if (t.length <= w.length || !t.startsWith(w)) continue;
    const unit = unitFor(t.slice(w.length)) ?? unitFor(t.slice(w.length).replace(/^க்/, ''));
    if (unit) return { v, unit };
  }
  return null;
}

// A quantity said from tokens[s] on: { n, said: the unit said (or null), money, end } or null.
function phraseAt(tokens, s, free) {
  const ok = (j) => j < tokens.length && free(j);
  if (!ok(s)) return null;
  let i = s;
  let n = null;
  let said = null;
  const one = glued(tokens[i]);
  if (one) { n = one.v; said = one.unit; i++; }
  else {
    if (isNum(tokens[i])) {
      n = Number(tokens[i]);
      i++;
      // "do paav", "3 quarters": so many quarters. "1 and a quarter", "2 and half".
      if (ok(i) && Number.isInteger(n) && n <= 20 && partOf(tokens[i]) === 0.25) { n *= 0.25; i++; }
      else if (ok(i) && tokens[i] === 'and' && Number.isInteger(n)) {
        const k = ok(i + 1) && A.has(tokens[i + 1]) ? i + 2 : i + 1;
        if (ok(k) && partOf(tokens[k]) !== null) { n += partOf(tokens[k]); i = k + 1; }
      } else if (ok(i) && Number.isInteger(n) && partOf(tokens[i]) === 0.5 && ok(i + 1) && unitFor(tokens[i + 1])) { n += 0.5; i++; } // "1 1/2 kg"
    } else if (partOf(tokens[i]) !== null) { n = partOf(tokens[i]); i++; }
    else if (A.has(tokens[i]) && ok(i + 1) && unitFor(tokens[i + 1])) { n = 1; i++; } // "a kg of sugar"
    else if (unitFor(tokens[i])?.half) n = 1; // "కేజీన్నర": a kilo and a half; the half comes with the unit below
    else return null;
    if (ok(i) && A.has(tokens[i]) && ok(i + 1) && unitFor(tokens[i + 1])) i++; // "half a kg"
    const unit = ok(i) ? unitFor(tokens[i]) : null;
    if (unit) { said = unit; i++; if (unit.half) n += 0.5; }
  }
  // "1 kg 500 grams"
  if (said && said.f === 1 && ok(i) && isNum(tokens[i]) && ok(i + 1)) {
    const small = unitFor(tokens[i + 1]);
    if (small && small.unit === said.unit && small.f < 1) { n += Number(tokens[i]) * small.f; i += 2; }
  }
  let money = false;
  if (!said && ok(i) && isCurrency(tokens[i])) { money = true; i++; }
  return { n, said, money, end: i };
}

// The quantity of this item that the phrase means, in the item's own unit, or null when it does not
// say one (a plain count), or cannot be one (grams of something sold by the packet).
// opts.money false: money is never a quantity here ("Ravi paid 100 for sugar" is a payment).
// opts.wholeMoney: money just before something sold whole counts when it buys a whole number of them
//   ("20 rupees coriander" at 10 a bunch is 2 bunches).
// opts.bareMoney: at a fuel pump a bare number of 50 or more is rupees ("petrol 500"), not litres.
function resolve(p, service, worth = false, opts = {}) {
  const unit = unitOf(service.name_en);
  const byWeight = stepOf(unit) <= 0.001;
  const bare = !p.said && !p.money && Number.isInteger(p.n);
  if (p.money || (worth && bare && p.n >= 10) || (opts.bareMoney && byWeight && bare && p.n >= 50)) {
    if (opts.money === false || !(service.price > 0)) return null;
    // loose things: whatever the money buys ("100 rupees sugar")
    if (!byWeight && !opts.wholeMoney) return null;
    // shown sensibly: 2.22 kg for ₹100 of sugar at 45, not 2.222, when the line still comes to the money said
    const near = Math.round((p.n / service.price) * 100) / 100;
    const q = cleanQty(unit === 'kg' && lineTotal(near, service.price) === p.n ? near : p.n / service.price, unit); // fuel stays to the millilitre, as a pump shows it
    return Number.isFinite(q) ? q : null;
  }
  let q;
  if (p.said) {
    if (p.said.unit === unit) q = p.n * p.said.f;
    else if (p.said.unit === 'dozen') q = p.n * 12; // "2 dozen eggs", "ek darjan ande": eggs are sold one by one, 12 to a dozen
    else if (p.said.f === 1) q = p.n; // "2 packets sugar", "3 bottles water": a count, however it is packed
    else return null; // "100 grams tea" when tea is sold by the packet
  } else if (Number.isInteger(p.n)) return null; // a plain count
  else q = p.n; // "half sugar", "1.5 rice"
  q = cleanQty(q, unit);
  return Number.isFinite(q) ? q : null;
}

const range = (a, b) => Array.from({ length: Math.max(0, b - a) }, (_, k) => a + k);

// found: the items heard, in the order said, each { s: the price-list row, hit: { i, n } }.
// Those with a quantity said in a unit, a part, or money get .qty and .fixed, and the words used are
// marked. People put the amount before the item or after it, but the same way through a sentence:
// it is "after" only when the first item has none before it and both the first and the last have one after.
export function readQuantities(tokens, found, used, opts = {}) {
  if (!found.length) return;
  // "फोटोकॉपी 10 पेज 2 कॉपी": a "copy" is also a notebook, but after "10 pages 2 ..." it is the copies
  for (let k = found.length - 1; k > 0; k--) {
    const j = found[k].hit.i;
    const prev = found[k - 1];
    if (found[k].hit.n === 1 && COPIES.has(tokens[j]) && unitOf(prev.s.name_en) === 'page' && j - 3 >= prev.hit.i + prev.hit.n
      && isNum(tokens[j - 1]) && unitFor(tokens[j - 2])?.unit === 'page' && isNum(tokens[j - 3])) {
      used.delete(j);
      found.splice(k, 1);
    }
  }
  const inItem = new Set(found.flatMap((x) => range(x.hit.i, x.hit.i + x.hit.n)));
  const starts = new Set(found.map((x) => x.hit.i));
  const free = (j) => j >= 0 && j < tokens.length && !used.has(j) && !inItem.has(j);

  const before = (x) => {
    let endAt = x.hit.i;
    let worth = false;
    for (let g = 0; g <= 2; g++) {
      if (g > 0) {
        const j = x.hit.i - g;
        if (!free(j) || !GLUE_BEFORE.has(tokens[j])) break;
        if (WORTH.has(tokens[j])) worth = true;
        endAt = j;
      }
      for (let s = Math.max(0, endAt - 6); s < endAt; s++) { // the longest phrase first
        const p = phraseAt(tokens, s, free);
        if (!p || p.end !== endAt) continue;
        const qty = resolve(p, x.s, worth, { ...opts, wholeMoney: true });
        if (qty !== null) return { qty, used: range(s, x.hit.i) };
      }
    }
    return null;
  };
  const after = (x) => {
    let s = x.hit.i + x.hit.n;
    if (free(s) && GLUE_AFTER.has(tokens[s])) s++;
    const p = phraseAt(tokens, s, free);
    if (!p) return null;
    let { end } = p;
    let worth = false;
    if (!p.said && !p.money && free(end) && WORTH.has(tokens[end]) && !starts.has(end + 1)) { worth = true; end++; } // "petrol 500 ka"
    const qty = resolve(p, x.s, worth, opts);
    return qty === null ? null : { qty, used: range(x.hit.i + x.hit.n, end), end };
  };
  const take = (x, q) => { x.qty = q.qty; x.fixed = true; for (const j of q.used) used.add(j); };

  // Xerox and prints: "20 pages 3 copies" is 60 pages
  found.forEach((x, k) => {
    if (unitOf(x.s.name_en) !== 'page') return;
    const from = k > 0 ? found[k - 1].hit.i + found[k - 1].hit.n : 0;
    const to = k + 1 < found.length ? found[k + 1].hit.i : tokens.length;
    const copyAt = range(from, to).find((j) => free(j) && COPIES.has(tokens[j]) && free(j - 1) && isNum(tokens[j - 1]) && Number.isInteger(Number(tokens[j - 1])));
    if (copyAt === undefined) return;
    const copies = Number(tokens[copyAt - 1]);
    const numbers = range(from, to).filter((j) => j !== copyAt - 1 && free(j) && isNum(tokens[j]) && Number.isInteger(Number(tokens[j])));
    const pagesAt = numbers.find((j) => unitFor(tokens[j + 1])?.unit === 'page') ?? numbers[0];
    const pages = pagesAt === undefined ? 1 : Number(tokens[pagesAt]);
    const qty = cleanQty(pages * copies, 'page');
    if (!Number.isFinite(qty)) return;
    const taken = [copyAt - 1, copyAt, ...(pagesAt === undefined ? [] : [pagesAt, ...(unitFor(tokens[pagesAt + 1])?.unit === 'page' ? [pagesAt + 1] : [])])];
    take(x, { qty, used: taken });
  });

  const open = found.filter((x) => !x.fixed);
  if (!open.length) return;
  const first = open[0];
  const last = open.at(-1);
  if (!before(first) && after(first) && after(last)) {
    for (const x of open) { const q = after(x); if (q) take(x, q); }
    return;
  }
  for (const x of open) { const q = before(x); if (q) take(x, q); }
  for (const x of open) {
    if (x.fixed) continue;
    const q = after(x);
    if (q && !starts.has(q.end)) take(x, q); // not the amount of the item that follows
  }
}

// Words that only say how much: they are never a customer's name.
export function quantityWords(tokens, itemStarts) {
  const at = new Set();
  tokens.forEach((t, i) => {
    const prev = tokens[i - 1];
    if (glued(t)) at.add(i);
    else if (partOf(t) !== null && (unitFor(tokens[i + 1]) || itemStarts.has(i + 1) || A.has(tokens[i + 1]))) at.add(i);
    else if ((unitFor(t) || COPIES.has(t)) && (isNum(prev) || partOf(prev) !== null || A.has(prev))) at.add(i);
    else if (isCurrency(t) && isNum(prev)) at.add(i);
  });
  return at;
}

// A quantity said by itself, for the one item on an open card: "half kg", "make it 250 grams", "500 rupees".
export function bareQuantity(tokens, used, service, opts = {}) {
  const free = (j) => j >= 0 && j < tokens.length && !used.has(j);
  for (let s = 0; s < tokens.length; s++) {
    const p = phraseAt(tokens, s, free);
    // money said alone is a payment, not an amount of the item; except at a fuel pump, where it is the fill
    if (!p || (p.money && !opts.bareMoney)) continue;
    const qty = resolve(p, service, false, opts);
    if (qty !== null) return { qty, used: range(s, p.end) };
  }
  return null;
}

// A word that is part of saying how much: a number, "half", "kg", "అరకేజీ"
export const isAmountWord = (t) => isNum(t) || partOf(t) !== null || Boolean(unitFor(t)) || Boolean(glued(t));

// A word that says how something is counted: "kg", "grams", "plates", "copies"
export const isUnitSaid = (t) => Boolean(unitFor(t)) || COPIES.has(t);
// The unit a word names when it is a whole one ("kg", "కేజీ", "plate"), else '': for "60 rupees per kg"
export const unitSaid = (t) => { const u = unitFor(t); return u && u.f === 1 && !u.half ? u.unit : ''; };

// "kg", "grams", "litre", "ml", "pages": the amount is worked out from these, so they stay in the sentence
export const isWeightWord = (t) => ['kg', 'litre', 'page'].includes(unitFor(t)?.unit);

// Before the words are read: "1/2 kg", "½ kg", "1 1/2 litre" as they are said. "₹500", "Rs. 500" and
// "500 rupees" become "500 rupaye": the reader drops the English words for money, and here the money
// is the quantity ("petrol for 500 rupees").
export function sayFractions(text) {
  return String(text ?? '')
    .replace(/(\d+)\s*(?:½|\s1\/2)(?!\d)/g, '$1.5').replace(/(\d+)\s*(?:¼|\s1\/4)(?!\d)/g, '$1.25').replace(/(\d+)\s*(?:¾|\s3\/4)(?!\d)/g, '$1.75')
    .replace(/(?<![\d/])1\/2(?!\d)|½/g, ' half ').replace(/(?<![\d/])1\/4(?!\d)|¼/g, ' quarter ').replace(/(?<![\d/])3\/4(?!\d)|¾/g, ' 3 quarter ')
    .replace(/(?:₹|\brs\b\.?)\s?(\d[\d,]*(?:\.\d+)?)/gi, '$1 rupaye ')
    .replace(/₹|\b(?:rupees?|rs|inr)\b\.?/gi, ' rupaye ')
    .replace(/\s+/g, ' ').trim();
}
export { round3 };
