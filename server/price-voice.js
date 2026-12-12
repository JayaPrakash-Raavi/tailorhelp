// The shop's own price list, by voice. The things an owner says about what the shop sells:
//   new items, one or several    "add maggi 14 rupees", "start selling parle-g at 10", "we now sell basmati rice 120 a kilo",
//                                "add maggi 14, parle-g 10 and good day 30", "मैगी भी बेचते हैं 14 का", "కొత్తగా మ్యాగీ అమ్ముతున్నాం 14"
//   an item already on the list   "add blouse 600" is that item's new price, and the card says so
//   taking one off                "stop selling maggi", "मैगी हटाओ", "మ్యాగీ అమ్మడం ఆపు"
//   bringing it back              "sell maggi again", "मैगी फिर से बेचो", "మ్యాగీ మళ్ళీ అమ్ము"
//   a new name                    "rename maggi to maggi noodles", "मैगी का नाम मैगी नूडल्स करो", "మ్యాగీ పేరు మ్యాగీ నూడుల్స్ గా మార్చు"
// Each is read only when the whole sentence is one: a word left over that is no name, no price and none of
// these words, a customer, an advance or a date, and it is not this (the Counter reads it as before). Nothing
// here saves anything: each becomes a card, and the owner's yes saves it, with the owner PIN where it needs one.
import { KEYWORDS } from './lexicon.js';
import { tokenize, groupNumbers, findKw, prepare, isNum, normalize, canon, similarity, findDate } from './text.js';
import { unitSaid } from './quantity.js';
import { baseName } from '../public/units.js';
import { allNames } from './more-langs.js';

const P = prepare;
// Said with something new for the list. Removed wherever they are said: "maggi 14 rupees, new item".
const ADD = P([
  'add', 'add new', 'add a new', 'add item', 'add items', 'add product', 'add products', 'new', 'new item', 'new items', 'new product', 'new products',
  'start selling', 'started selling', 'begin selling', 'we now sell', 'now we sell', 'we sell', 'we also sell', 'also sell', 'now selling',
  'also selling', 'we are selling', 'we are now selling', 'selling now', 'now sell', 'we now have', 'now we have',
  'to the list', 'to list', 'to the price list', 'to price list', 'to my list', 'on the list', 'to the menu', 'put on the list',
  'jodo', 'jod do', 'jodiye', 'add karo', 'add kar do', 'naya', 'nayi', 'naya saman', 'naya samaan', 'bhi bechte hain', 'bechna shuru',
  'जोड़ो', 'जोड़ें', 'जोड़िए', 'जोड़ दो', 'जोड़', 'जोडो', 'जोड दो', 'एड करो', 'ऐड करो', 'ऐड कर दो', 'एड', 'ऐड', 'नया', 'नई', 'नए', 'नया सामान', 'नई चीज़',
  'नया आइटम', 'भी बेचते हैं', 'भी बेचते', 'बेचते हैं', 'अब बेचते हैं', 'बेचना शुरू', 'बेचना शुरू करो', 'बेचेंगे', 'भी रखते हैं', 'लिस्ट में जोड़ो',
  'लिस्ट में डालो', 'लिस्ट में',
  'యాడ్', 'యాడ్ చెయ్యి', 'యాడ్ చేయి', 'యాడ్ చేయండి', 'చేర్చ', 'కొత్త', 'అమ్ముతున్నా', 'అమ్ముతాం', 'అమ్ముతాము', 'అమ్మడం మొదలు', 'లిస్ట్ లో',
  'కూడా అమ్ము', 'పెడుతున్నా',
  'சேர்', 'புதிய', 'புது', 'விற்கிறோம்', 'ಸೇರಿಸ', 'ಹೊಸ', 'ಮಾರುತ್ತೇವೆ',
]);
// Words around a name and a price that are neither: "parle-g at 10", "14 का", "14 రూపాయలు యాడ్ చెయ్యి"
const GLUE = new Set(['for', 'at', 'is', 'to', 'of', 'please', 'price', 'rate', 'cost', 'costs', 'named', 'called', 'name', 'with', 'the', 'a', 'an',
  'item', 'items', 'product', 'products', 'it', 'also', 'now', 'we', 'too', 'only', 'each', 'piece', 'its', 'and', 'our', 'my', 'list', 'from', 'today', 'onwards',
  'rs', 'inr', 'rupee', 'rupees', 'rupaye', 'rupay', 'rupaya', 'ka', 'ki', 'ke', 'ko', 'mein', 'me', 'hai', 'hain', 'karo', 'kar', 'bhi', 'ab', 'aur',
  'का', 'की', 'के', 'को', 'में', 'है', 'हैं', 'नाम', 'दाम', 'कीमत', 'रेट', 'करो', 'कर', 'दीजिए', 'कीजिए', 'भी', 'अब', 'सिर्फ', 'वाला', 'वाली', 'और', 'रुपये', 'रुपए', 'रुपया', 'रु',
  'కి', 'కు', 'పేరు', 'ధర', 'రేటు', 'రేట్', 'చెయ్యి', 'చేయి', 'చేయండి', 'చెయ్', 'పెట్టు', 'పెట్టండి', 'కూడా', 'ఇప్పుడు', 'ఇక', 'గా', 'మరియు', 'ఇంకా', 'రూపాయలు', 'రూపాయిలు', 'రూపాయలకు', 'రూపాయి',
  'விலை', 'ரூபாய்', 'மற்றும்', 'ಬೆಲೆ', 'ರೂಪಾಯಿ', 'ಮತ್ತು']);
const JOIN = new Set(['and', 'aur', 'और', 'మరియు', 'ఇంకా', 'also', 'then', 'மற்றும்', 'ಮತ್ತು', 'plus']);
const CURRENCY = /^(rs|inr|rupee|rupees|rupaye|rupay|rupaya|rupai|रुपय|रुपए|रुपया|रुपये|रु|రూపాయ|రూపాయి|ரூபா|ரூபாய்|ರೂಪಾಯ)/;
const isCurrency = (t) => CURRENCY.test(t ?? '');
// The word before the unit an item is sold by: "120 a kilo", "60 per dozen", "14 रुपये एक पैकेट", "ఒక కేజీ"
const PER = new Set(['per', 'a', 'an', 'each', 'every', '1', 'प्रति', 'हर', 'एक', 'ఒక', 'ఒక్క', 'ஒரு', 'ಒಂದು', 'ಪ್ರತಿ', 'ek', 'har', 'oka']);
const AFTER_PRICE = new Set(['ka', 'ki', 'ke', 'का', 'की', 'के', 'కి', 'కు', 'only', 'each', 'में', 'mein']);
// What a sold-by unit is called, beside the ones quantity.js hears: a metre of cloth or ribbon
const METRE = /^(metre|metres|meter|meters|mtr|mtrs|मीटर|మీటర|மீட்டர|ಮೀಟರ)/;
const unitOfWord = (t) => (METRE.test(t ?? '') ? 'metre' : unitSaid(t));
// Never part of an item's name: a sentence with one of these is an order, a payment or a question
const NOT_ITEMS = P([...KEYWORDS.order, ...KEYWORDS.advance, ...KEYWORDS.owe, ...KEYWORDS.measureWord,
  'paid', 'payment', 'pay', 'balance', 'udhaar', 'udhar', 'credit', 'khata', 'bill', 'customer', 'discount', 'advance', 'due',
  'उधार', 'खाता', 'बिल', 'ग्राहक', 'छूट', 'डिस्काउंट', 'जमा', 'भुगतान', 'पेमेंट', 'दिए', 'दिया',
  'అప్పు', 'ఖాతా', 'బిల్', 'కస్టమర', 'డిస్కౌంట', 'కట్టార', 'ఇచ్చార', 'పేమెంట', 'చెల్లించ']);
const MAX_PRICE = 500000;

// "parle g" -> "Parle-g", found in the sentence as it was written, with its capitals and hyphen
function asWritten(toks, text) {
  const plain = toks.join(' ');
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let name = plain;
  try {
    const m = new RegExp(toks.map(esc).join('[\\s\\-_.,\'’]*'), 'iu').exec(String(text).normalize('NFC'));
    if (m) name = m[0];
  } catch { /* the words as they are */ }
  name = name.replace(/\s+/g, ' ').trim().slice(0, 40).trim();
  return /^[a-z]/.test(name) ? name[0].toUpperCase() + name.slice(1) : name;
}
const realName = (name) => [...name].length >= 2 && /\p{L}/u.test(name);

// The places a word list covers
function coveredBy(tokens, lists) {
  const at = new Set();
  for (const l of lists) for (const h of findKw(tokens, l)) for (let j = 0; j < h.n; j++) at.add(h.i + j);
  return at;
}

// The new items said: [{ name, price, unit }], or null when the sentence is not only that. `strong`: an
// "add new item" was said, so "120 किलो" right after a price is its unit and not a quantity.
export function itemsSaid(text, { strong = false, also = [] } = {}) {
  if (/[?？]/.test(text)) return null;
  const raw = tokenize(text);
  if (!raw.length || raw.length > 40) return null;
  const cue = coveredBy(raw, [ADD, also]);
  if (!cue.size && !strong) return null;
  const tokens = groupNumbers(raw.filter((_, i) => !cue.has(i)));
  if (!tokens.length || coveredBy(tokens, [NOT_ITEMS]).size) return null;
  if (findDate(tokens, '2026-01-01')) return null;
  const rows = [];
  let name = [];
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (!isNum(t)) {
      if (!(name.length === 0 && (JOIN.has(t) || GLUE.has(t)))) name.push(t);
      i++;
      continue;
    }
    // a price: whole rupees, said after the name
    const price = Number(t);
    while (name.length && GLUE.has(name.at(-1))) name.pop();
    // "basmati rice per kg 120": the unit said before the price
    let unit = '';
    if (name.length >= 2 && unitOfWord(name.at(-1)) && PER.has(name.at(-2))) { unit = unitOfWord(name.at(-1)); name = name.slice(0, -2); }
    while (name.length && GLUE.has(name.at(-1))) name.pop();
    if (!name.length || !Number.isInteger(price) || price < 1 || price > MAX_PRICE) return null;
    i++;
    let money = false;
    let glue = false;
    for (;;) {
      const w = tokens[i];
      if (w === undefined) break;
      if (isCurrency(w)) { money = true; i++; continue; }
      if (!unit && unitOfWord(w)) {
        // "2 kg" right after a number is how much, not what it is sold by, unless a price word came between
        if (!(money || glue || strong || PER.has(tokens[i - 1]))) return null;
        unit = unitOfWord(w); i++; continue;
      }
      if (PER.has(w) && unitOfWord(tokens[i + 1])) { i++; glue = true; continue; }
      if (AFTER_PRICE.has(w) || (GLUE.has(w) && !JOIN.has(w) && !isNum(tokens[i + 1]) && (tokens[i + 1] === undefined || GLUE.has(tokens[i + 1]) || isCurrency(tokens[i + 1]) || unitOfWord(tokens[i + 1]) || JOIN.has(tokens[i + 1])))) { glue = true; i++; continue; }
      break;
    }
    rows.push({ toks: name, price, unit });
    name = [];
  }
  if (name.some((w) => !GLUE.has(w) && !JOIN.has(w))) return null; // words after the last price that are no item
  if (!rows.length) return null;
  const out = [];
  for (const r of rows) {
    if (r.toks.some(isNum)) return null;
    let n = asWritten(r.toks, text);
    if (!realName(n)) return null;
    if (r.unit) n = `${n.slice(0, 40 - r.unit.length - 3).trim()} (${r.unit})`;
    if (out.some((o) => normalize(o.name) === normalize(n))) continue; // said twice
    out.push({ name: n, price: r.price, unit: r.unit, toks: r.toks });
  }
  return out;
}

// ---------------------------------------------------------------- is it on the list already?
// The item a name is, on the list: the same name, or a name every word of which is one of its words. `similar`:
// one that looks like it ("Maggi" and "Maggi noodles"), for a warning, never decided for the owner.
export function onTheList(name, services) {
  const bare = baseName(name);
  const toks = tokenize(bare);
  const same = toks.join(' ');
  const exact = services.find((s) => allNames(s).some((n) => normalize(n) === normalize(name) || normalize(baseName(n)) === same)
    || findKw(toks, P(s.keywords ?? [])).some((h) => h.i === 0 && h.n === toks.length));
  if (exact) return { exact };
  // Words many items share ("stitching", "repair") say nothing about which one it is
  const wordsOf = (s) => new Set([...allNames(s).flatMap((n) => tokenize(baseName(n))), ...(s.keywords ?? []).flatMap((k) => tokenize(k))].map(canon).filter((w) => w.length >= 4));
  const visible = services.filter((s) => !s.hidden);
  const lists = visible.map((s) => [s, wordsOf(s)]);
  const common = new Map();
  for (const [, ws] of lists) for (const w of ws) common.set(w, (common.get(w) ?? 0) + 1);
  const mine = [...new Set(toks.map(canon).filter((w) => w.length >= 4))];
  let best = null;
  for (const [s, ws] of lists) {
    const shared = mine.filter((w) => (common.get(w) ?? 0) < 2 && [...ws].some((x) => x === w || similarity(x, w) >= 0.8)).length;
    const whole = similarity(canon(same), canon(baseName(s.name_en)));
    const score = shared + (whole >= 0.75 ? 1 : 0);
    if (score > 0 && (!best || score > best.score)) best = { s, score };
  }
  return best ? { similar: best.s } : {};
}

const brief = (s) => ({ serviceId: s.id, key: s.key, name: s.name_en, price: s.price });

// The card for new items said: one item, a price changed (it is on the list already), or several together.
export function addCard(items, services) {
  const rows = items.map(({ name, price }) => {
    const { exact, similar } = onTheList(name, services);
    if (exact && !exact.hidden) return { name: exact.name_en, key: exact.key, price, serviceId: exact.id, from: exact.price };
    if (exact) return { name, price, restores: brief(exact) };
    return { name, price, ...(similar ? { similar: brief(similar) } : {}) };
  });
  if (rows.length === 1) {
    const r = rows[0];
    if (r.serviceId) {
      if (r.price === r.from) return { intent: 'say', key: 'priceAlready', params: { name: r.name, key: r.key, price: r.price } };
      return { intent: 'set_price', serviceId: r.serviceId, key: r.key, name: r.name, price: r.price, from: r.from, fromAdd: true, missing: [] };
    }
    return { intent: 'add_service', name: r.name, price: r.price, ...(r.similar ? { similar: r.similar } : {}), ...(r.restores ? { restores: r.restores } : {}), missing: [] };
  }
  return { intent: 'add_service', list: rows, missing: [] };
}

// ---------------------------------------------------------------- off the list, back on it, a new name
const HIDE = P(['stop selling', 'stopped selling', 'no longer sell', 'not selling', 'dont sell', 'do not sell', 'remove', 'hide', 'delete', 'take off', 'take out',
  'off the list', 'from the list', 'from list', 'from the price list', 'from price list', 'off my list',
  'hatao', 'hata do', 'band karo', 'bechna band', 'nahi bechte', 'nikalo', 'nikal do',
  'हटाओ', 'हटा दो', 'हटाइए', 'हटा', 'हटाएं', 'बंद करो', 'बेचना बंद', 'बेचना बंद करो', 'अब नहीं बेचते', 'नहीं बेचते', 'लिस्ट से', 'निकालो', 'निकाल दो',
  'తీసేయ', 'తీసెయ', 'తీసివేయ', 'తొలగించ', 'అమ్మడం ఆప', 'ఆపేయ', 'అమ్మట్లేదు', 'అమ్మడం లేదు', 'లిస్ట్ నుండి', 'లిస్ట్ నుంచి',
  'நீக்கு', 'விற்க வேண்டாம்', 'ತೆಗೆ', 'ಮಾರಾಟ ನಿಲ್ಲಿಸ']);
const RESTORE = P(['sell again', 'selling again', 'start selling again', 'again', 'bring back', 'back on the list', 'back on list', 'put back', 'add back', 'restore', 'unhide',
  'phir se', 'fir se', 'wapas', 'vapas', 'dobara',
  'फिर से', 'फिर से बेचो', 'दोबारा', 'वापस', 'वापस लाओ', 'वापिस',
  'మళ్ళీ', 'మళ్లీ', 'తిరిగి', 'తీసుకురా',
  'மீண்டும்', 'ಮತ್ತೆ']);
const SMALL = new Set(['the', 'a', 'an', 'it', 'please', 'now', 'from', 'list', 'price', 'item', 'my', 'our', 'we', 'anymore', 'any', 'more', 'on', 'to', 'selling', 'sell', 'start',
  'karo', 'kar', 'do', 'dijiye', 'ko', 'se', 'ab', 'करो', 'कर', 'दो', 'दीजिए', 'को', 'से', 'अब', 'की', 'का', 'लिस्ट', 'से', 'लाओ', 'करें',
  'बेचो', 'बेचिए', 'रखो', 'लाओ', 'అమ్ము', 'అమ్మండి', 'పెట్టు', 'పెట్టండి', 'ని', 'ను', 'లో', 'ఇక', 'ఇంక', 'చెయ్యి', 'చేయి', 'చేయండి', 'చెయ్', 'లిస్ట్', 'నుండి', 'నుంచి', 'ఇప్పుడు']);

// The one item the words are, of these services; null when they are not exactly one item
function itemNamed(toks, services) {
  if (!toks.length || toks.some(isNum)) return null;
  const hits = services.filter((s) => {
    const { exact } = onTheList(toks.join(' '), [s]);
    return Boolean(exact);
  });
  return hits.length === 1 ? hits[0] : null;
}

function offOrBack(text, services) {
  const tokens = tokenize(text);
  if (!tokens.length || tokens.length > 10 || /[?？]/.test(text)) return null;
  for (const [list, intent] of [[RESTORE, 'restore_service'], [HIDE, 'remove_service']]) {
    const cue = coveredBy(tokens, [list]);
    if (!cue.size) continue;
    const rest = tokens.filter((t, i) => !cue.has(i) && !SMALL.has(t));
    const s = itemNamed(rest, services);
    if (!s) continue;
    const item = brief(s);
    if (intent === 'restore_service') {
      if (!s.hidden) return { intent: 'say', key: 'itemAlreadyOn', params: { name: item.name, key: item.key } };
      return { intent, ...item, missing: [] };
    }
    if (s.hidden) return { intent: 'say', key: 'itemAlreadyOff', params: { name: item.name, key: item.key } };
    return { intent, ...item, serviceIds: [s.id], keep: true, missing: [] };
  }
  return null;
}

// "rename maggi to maggi noodles", "मैगी का नाम मैगी नूडल्स करो", "మ్యాగీ పేరు మ్యాగీ నూడుల్స్ గా మార్చు"
const NAME_WORD = new Set(['name', 'naam', 'नाम', 'పేరు', 'பெயர்', 'பேர்', 'ಹೆಸರು']);
const OLD_TAIL = new Set(['ka', 'ki', 'ke', 'का', 'की', 'के', 'ని', 'కి', 'యొక్క', 'of', 'the', 'its', 'item']);
const NEW_EDGE = new Set(['to', 'as', 'into', 'be', 'it', 'karo', 'kar', 'do', 'rakho', 'badal', 'badalkar', 'badlo', 'kardo',
  'बदलकर', 'बदल', 'बदलो', 'कर', 'करो', 'कर दो', 'दो', 'रखो', 'रख', 'दीजिए', 'कीजिए', 'के', 'को', 'से',
  'మార్చి', 'మార్చు', 'మార్చండి', 'పెట్టు', 'పెట్టండి', 'గా', 'చెయ్యి', 'చేయి', 'చేయండి', 'అని', 'మార్చేయ్',
  'மாற்று', 'ಬದಲಿಸಿ', 'ಎಂದು']);
function renameSaid(text, services) {
  const raw = tokenize(text);
  if (!raw.length || raw.length > 14 || /[?？]/.test(text)) return null;
  let oldToks;
  let newToks;
  const rename = raw.indexOf('rename');
  const at = raw.findIndex((t) => NAME_WORD.has(t));
  if (rename >= 0 || (at >= 0 && raw.includes('change'))) {
    // English: "rename X to Y", "change the name of X to Y", "change X's name to Y"
    const words = raw.filter((t, i) => i !== rename && !['change', 'name', 'naam', 'the', 'of', 'its', 'item'].includes(t));
    const to = words.findIndex((t) => ['to', 'as', 'into'].includes(t));
    if (to < 1) return null;
    oldToks = words.slice(0, to);
    newToks = words.slice(to + 1);
  } else if (at > 0) {
    // "मैगी का नाम मैगी नूडल्स करो", "మ్యాగీ పేరు మ్యాగీ నూడుల్స్ గా మార్చు"
    oldToks = raw.slice(0, at);
    while (oldToks.length && OLD_TAIL.has(oldToks.at(-1))) oldToks.pop();
    newToks = raw.slice(at + 1);
  } else return null;
  while (newToks.length && NEW_EDGE.has(newToks[0])) newToks = newToks.slice(1);
  while (newToks.length && NEW_EDGE.has(newToks.at(-1))) newToks = newToks.slice(0, -1);
  // "నూడుల్స్‌గా": the "as" written onto the name
  if (newToks.length && /..గా$/.test(newToks.at(-1)) && !/[a-z]/.test(newToks.at(-1))) newToks = [...newToks.slice(0, -1), newToks.at(-1).replace(/గా$/, '')];
  if (!newToks.length || newToks.some(isNum)) return null;
  const s = itemNamed(oldToks, services.filter((x) => !x.hidden));
  if (!s) return null;
  const name = asWritten(newToks, text);
  if (!realName(name) || normalize(name) === normalize(baseName(s.name_en))) return null;
  return { intent: 'rename_service', ...brief(s), from: s.name_en, name, missing: [] };
}

// The card for a sentence about the price list, or null. `services`: all of the shop's items, hidden ones too.
// `also`: more words that say "a new item" (the Counter's own list), `strong` when one of them was said.
export function priceListSaid(text, services, { strong = false, also = [] } = {}) {
  const renamed = renameSaid(text, services);
  if (renamed) return renamed;
  const items = itemsSaid(text, { strong, also });
  if (items) return addCard(items, services);
  return offOrBack(text, services);
}
