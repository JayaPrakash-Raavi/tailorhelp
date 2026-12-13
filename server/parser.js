// One spoken sentence in, one draft out. The draft is never saved here: the counter
// checks it on screen first. Works the same for English, Hindi, Telugu, Tamil and mixes.
import {
  KEYWORDS, MEASURE_FIELDS, NAME_FILLERS, NOT_NAMES, ORDER_VERBS, CORRECTIONS, AMEND_FILLERS, ADD_WORDS, REMOVE_BEFORE, REMOVE_AFTER, NUMBER_WORDS,
} from './lexicon.js';
import {
  tokenize, groupNumbers, findKw, prepare, findDate, canon, similarity, isNum, mark, normalize, addDays, stripNukta,
} from './text.js';
import { readQuantities, quantityWords, bareQuantity, isUnitSaid } from './quantity.js';
import { unitOf, cleanQty, partly } from '../public/units.js';
import { allNames } from './more-langs.js';

const K = Object.fromEntries(Object.entries(KEYWORDS).map(([k, v]) => [k, prepare(v)]));
const FILLERS = new Set(NAME_FILLERS.map(normalize));
const NOT_A_NAME = new Set(NOT_NAMES.map(normalize));
// Word sequences matched whole (no stems), longest first; seqAt gives the length of the one starting at tokens[i], or 0.
// Hindi with or without the nukta dot is the same word here.
const seqs = (words) => words.map((w) => stripNukta(normalize(w)).split(' ')).filter((s) => s[0]).sort((a, b) => b.length - a.length);
const seqAt = (tokens, i, list) => list.find((s) => s.every((w, k) => stripNukta(tokens[i + k]) === w))?.length ?? 0;
const STATUS_ORDER = ['cancelled', 'delivered', 'ready', 'stitching', 'cutting'];
const asName = (t) => (/^[a-z]/.test(t) ? t[0].toUpperCase() + t.slice(1) : t);
const MAX_QTY = 100; // the most of one item the server accepts
const SMALL_QTY = 20; // a number not right before its item is a quantity only up to this
const MIN_AMOUNT = 50; // a smaller number is money only when a payment word, method or currency is said
const CURRENCY = /₹|\brs\b|\brupees?\b|\binr\b/i;
// Small words that may come with a page name: "the orders page", "settings lo", "baaki wale"
const NAV_GLUE = new Set(['page', 'screen', 'the', 'me', 'my', 'list', 'all', 'to', 'ka', 'ki', 'ke', 'का', 'की', 'के', 'wale', 'vale',
  'वाले', 'lo', 'లో', 'la', 'ல'].map(normalize));
const ORDER_VERB = new Set(ORDER_VERBS.map(normalize));
// Words that mark the customer's name: "for Sarita", "named Sarita", "Sarita ke liye", "Sarita kosam", "சரிதாவுக்காக".
// Money said with "today" right after or before it: the day it is paid, never the day the work is due.
const PAID_TODAY = /(advance|pay|paid|paying|give|gave|giving|rupees|rs\.?|₹|dunga|dungi|denge|diya|ఇస్తా|ఇచ్చా|కడతా|दूंगा|दूंगी|दिया|दे)\W+(?:\S+\W+){0,3}(today|aaj|ivvala|ఈ ?రోజు|ఇవాళ|आज|இன்று|ಇಂದು)\b|(today|aaj|ఈ ?రోజు|ఇవాళ|आज|இன்று|ಇಂದು)\W+(?:\S+\W+){0,2}(advance|pay|paid|give|₹|\d+\s*(?:rupees|rs))/i;
const READY_TODAY = /(ready|tayyar|taiyar|redy|రెడీ|तैयार|தயார்|ರೆಡಿ|due|deliver|delivery|kavali|chahiye|వాలి|चाहिए)\W+(?:\S+\W+){0,1}(today|aaj|ఈ ?రోజు|ఇవాళ|आज|இன்று|ಇಂದು)\b|(aaj|ఈ ?రోజు|ఇవాళ|आज|இன்று|ಇಂದು)\W+(kavali|కావాలి|chahiye|चाहिए|வேண்டும்|ಬೇಕು)/i;
const WANT_WORDS = /(wants?|wanted|needs?|chahiye|chaahiye|kavali|kaavali|kaavaali|venum|veenum|beku|karwana|karvana|kuttali|kuttinchali)|కావాలి|కుట్టాలి|चाहिए|வேண்டும்|வேணும்|ಬೇಕು/i;
const NUMBER_WORD_SET = new Set(['one', 'two', 'three', 'four', 'five', 'a', 'an', 'ek', 'do', 'teen', 'okati', 'rendu', 'moodu', 'oru', 'rendu', 'ondu', 'eradu']);
// Words between an item and its price: "door for 5000", "blouse ki 500", "door rupees 5000"
const PRICE_GLUE = new Set(['for', 'at', 'ki', 'ka', 'ke', 'ku', 'rs', 'rupees', 'rupaye', 'price', 'rate', 'cost', 'charge', 'కి', 'కు', 'का', 'की', 'के']);
const NAME_CUE_BEFORE = new Set(['for', 'named', 'customer', 'naam', 'peru', 'नाम', 'పేరు', 'ಹೆಸರು', 'hesaru'].map(normalize));
// The word "name" itself says outright what follows, so it wins over a looser cue: in "new customer
// details enter చెయ్. ఆ పేరు Ravi" the name is Ravi, not the word after "customer".
const NAME_CUE_STRONG = new Set(['name', 'named', 'naam', 'peru', 'nam', 'नाम', 'పేరు', 'ಹೆಸರು', 'hesaru', 'பெயர்', 'peyar'].map(normalize));
const NAME_CUE_AFTER = seqs(['ke liye', 'ki liye', 'के लिए', 'kosam', 'kosame', 'కోసం', 'க்காக', 'kaaga', 'ku', 'ki', 'కి', 'కు', 'ಗಾಗಿ', 'ಗೆ']);
const NEW_WORDS = new Set(['new', 'naya', 'nayi', 'नया', 'नई', 'नयी', 'కొత్త', 'kotha', 'kottha', 'புது', 'புதிய', 'pudhu', 'puthu', 'ಹೊಸ', 'hosa'].map(normalize));
// Cloth a customer hands in. Not on the price list (a saree's work is fall, pico, ...), so its count is not money.
const CLOTH = prepare(['saree', 'sarees', 'sari', 'saris', 'cheera', 'cheeralu', 'చీర', 'साड़ी', 'साडी', 'साड़ियां', 'சேலை', 'புடவை',
  'cloth', 'kapda', 'kapde', 'कपड़ा', 'कपड़े', 'బట్ట', 'துணி', 'ಸೀರೆ', 'ಬಟ್ಟೆ']);
// Words that may sit between a measurement field and its number: "chest is 34", "लंबाई की 15", "waist inch 30"
const EVENING = prepare(['this evening', 'evening', 'tonight', 'by evening', 'in the evening', 'shaam tak', 'shaam ko', 'aaj shaam', 'शाम तक', 'शाम को',
  'సాయంత్రం', 'சாயங்காலம்', 'ಸಂಜೆ']);
// What a job shop hands back, named instead of the order: "Anjali ki gaadi de di", "phone de diya"
const HANDED_THINGS = prepare(['gaadi', 'gadi', 'gaddi', 'bike', 'scooter', 'scooty', 'car', 'phone', 'mobile', 'kapde', 'kapda', 'saaman', 'samaan',
  'गाड़ी', 'गाडी', 'बाइक', 'फोन', 'फ़ोन', 'मोबाइल', 'कपड़े', 'सामान']);
// How many people the services are for: "iddariki cutting shaving" is two haircuts and two shaves
const PEOPLE = new Map([['iddariki', 2], ['iddaru', 2], ['ఇద్దరికి', 2], ['ఇద్దరు', 2], ['mugguriki', 3], ['mugguru', 3], ['ముగ్గురికి', 3], ['ముగ్గురు', 3],
  ['dono', 2], ['donon', 2], ['dono ke', 2], ['दोनों', 2], ['இரண்டு பேருக்கு', 2], ['ரெண்டு பேருக்கு', 2], ['ಇಬ್ಬರಿಗೆ', 2], ['ಇಬ್ಬರು', 2]].map(([w, v]) => [normalize(w), v]));
// "uh", "umm", "hmm": a pause said aloud
const HESITATION = /^(u+h+|u+m+|h+m+|a+h+|e+r+m*|o+h+)$/;
// A greeting alone, asked or not ("hello?"), is nothing to answer
const GREETING = new Set(['hello', 'hi', 'hey', 'helo', 'hallo', 'namaste', 'namaskar', 'vanakkam', 'नमस्ते', 'హలో', 'ஹலோ', 'ಹಲೋ', 'anybody', 'there']);
const MEASURE_GLUE = new Set(['inch', 'inches', 'in', 'cm', 'is', 'ka', 'ki', 'ke', 'ku', 'का', 'की', 'के', 'కి', 'size']);
// "book Kavya ...", "Kavya ka likho ...": the words that open a booking
const BOOKING = new Set(['book', 'booking', 'likho', 'likh', 'लिखो', 'लिख', 'రాయండి', 'రాయి', 'రాసుకో', 'எழுது', 'எழுதுங்க', 'ಬರೆಯಿರಿ', 'ಬರೆ'].map(normalize));

// A time of day said with an order: "5 baje", "4 pm", "10 o'clock", "5:30 baje", "shaam 5", "subah 10", "at 4", "शाम 5 बजे",
// "సాయంత్రం 5 గంటలకు", "மாலை 5 மணிக்கு". Never a count or money. (Where the shop notes a time, details.js has already
// taken it onto the card; this keeps it out of the counts everywhere else.) A part of the day or "at" before a number
// makes it a time only when nothing counted follows: "subah 2 litre doodh" is two litres.
const CLOCK_AFTER = new Set(['baje', 'bje', 'baj', 'pm', 'am', 'oclock', 'बजे', 'बजकर', 'గంటలకు', 'గంటలకి', 'గంటకు', 'గంటల', 'மணிக்கு', 'மணி', 'ಗಂಟೆಗೆ', 'ಗಂಟೆ'].map(normalize));
const DAY_PART = new Set(['shaam', 'sham', 'subah', 'subha', 'dopahar', 'raat', 'morning', 'evening', 'afternoon', 'night', 'at', 'around',
  'सुबह', 'शाम', 'दोपहर', 'रात', 'ఉదయం', 'పొద్దున', 'సాయంత్రం', 'మధ్యాహ్నం', 'రాత్రి', 'காலை', 'மாலை', 'மதியம்', 'இரவு', 'ಬೆಳಿಗ್ಗೆ', 'ಸಂಜೆ', 'ಮಧ್ಯಾಹ್ನ', 'ರಾತ್ರಿ'].map(normalize));
function readTimes(tokens, used, itemStarts) {
  const counted = new Set(quantityWords(tokens, itemStarts));
  const hour = (j) => isNum(tokens[j]) && !used.has(j) && Number.isInteger(Number(tokens[j])) && Number(tokens[j]) >= 0 && Number(tokens[j]) <= 23;
  const clockAt = (j) => (CLOCK_AFTER.has(tokens[j]) ? 1 : (tokens[j] === 'o' && tokens[j + 1] === 'clock') || (['a', 'p'].includes(tokens[j]) && tokens[j + 1] === 'm') ? 2 : 0);
  for (let j = 0; j < tokens.length; j++) {
    if (!hour(j)) continue;
    // "5 30 baje" (5:30): the minutes between the hour and the clock word
    const mins = isNum(tokens[j + 1]) && Number(tokens[j + 1]) < 60 && clockAt(j + 2) ? 1 : 0;
    const clock = clockAt(j + 1 + mins);
    const before = DAY_PART.has(tokens[j - 1]) && Number(tokens[j]) >= 1 && Number(tokens[j]) <= 12
      && !itemStarts.has(j + 1) && !counted.has(j + 1) && !isNum(tokens[j + 1]);
    if (!clock && !before) continue;
    if (DAY_PART.has(tokens[j - 1])) used.add(j - 1);
    for (let k = j; k <= j + mins + clock; k++) used.add(k);
  }
}

// The first number within `ahead` tokens after a hit, else within `behind` before it.
function numberNear(tokens, hit, used, ahead = 3, behind = 2, skip = () => false) {
  const tryAt = (j) => {
    if (j < 0 || j >= tokens.length || used.has(j) || !isNum(tokens[j]) || skip(j)) return null;
    used.add(j);
    return Number(tokens[j]);
  };
  for (let j = hit.i + hit.n; j < hit.i + hit.n + ahead; j++) { const v = tryAt(j); if (v !== null) return v; }
  for (let j = hit.i - 1; j >= hit.i - behind; j--) { const v = tryAt(j); if (v !== null) return v; }
  return null;
}

// Telugu and Tamil attach case endings to a name (లక్ష్మికి "for Lakshmi", மீனாவுக்கு "for Meena"),
// and people add a respectful "ji" or "garu". Only these known endings are taken off: anything
// else has to match the name itself, so "Meenakshi" is never read as "Meena".
const NAME_ENDINGS = ['గారికి', 'గారు', 'కి', 'కు', 'ది', 'ను', 'ని', 'తో',
  'ের', 'এর', 'चा', 'ची', 'चे', 'ने', 'ે', 'નો', 'ની', 'ના', 'ਦਾ', 'ਦੀ', 'ਨੇ',
  'வுக்கு', 'க்கு', 'வோட', 'வின்', 'கிட்ட', 'டம்', 'जी', 'ji', 'garu',
  'ಅವರಿಗೆ', 'ಅವರು', 'ಅವರ', 'ನಿಗೆ', 'ಳಿಗೆ', 'ಗೆ']; // Kannada: ಲಕ್ಷ್ಮಿಗೆ "for Lakshmi", ರಮೇಶನಿಗೆ, ಮೀನಾಳಿಗೆ
const MATCH = 0.85; // how alike two names must sound, 0 to 1
const SURE = 0.95; // below this the draft shows what was heard, so staff can check

const nameForms = (t) => [t, ...NAME_ENDINGS.filter((e) => t.length > e.length + 1 && t.endsWith(e)).map((e) => t.slice(0, -e.length))];

// A new customer's name without a case ending ("రమ్యకి" -> "రమ్య", "சுனிதாவுக்கு" -> "சுனிதா"). The short
// Telugu endings ది, ను, ని are left alone here: they end real names too (రజని, భాను).
const NEW_NAME_ENDINGS = NAME_ENDINGS.filter((e) => !['ది', 'ను', 'ని'].includes(e)).sort((a, b) => b.length - a.length);
function bareName(t) {
  const e = NEW_NAME_ENDINGS.find((x) => t.endsWith(x) && canon(t.slice(0, -x.length)).length >= 2);
  return e ? t.slice(0, -e.length) : t;
}

function matchCustomer(tokens, customers, skip) {
  const scored = [];
  for (const c of customers) {
    const parts = c.name.split(/\s+/);
    const first = canon(parts[0]);
    const full = canon(c.name);
    let best = 0, at = -1;
    tokens.forEach((t, i) => {
      if (skip.has(i)) return;
      if (isPhone(t)) {
        if (phoneOf(t).length === 10 && c.phone.replace(/\D/g, '').endsWith(phoneOf(t))) { best = 1.2; at = i; }
        return;
      }
      if (isNum(t)) return;
      if (canon(t).length < 2) return;
      let s = Math.max(...nameForms(t).map((f) => similarity(canon(f), first)));
      if (parts.length > 1) {
        // The full name beats a first name alone, said as two words or run together ("Lakshmidevi").
        const both = tokens[i + 1] && !skip.has(i + 1) ? similarity(canon(t + tokens[i + 1]), full) : 0;
        const glued = similarity(canon(t), full);
        if (Math.max(both, glued) >= 0.85) s = Math.max(s, Math.max(both, glued) + 0.1);
      }
      if (s > best) { best = s; at = i; }
    });
    if (best >= MATCH) scored.push({ c, best, at });
  }
  scored.sort((a, b) => b.best - a.best);
  if (!scored.length) return { customer: null, candidates: [], at: -1, best: 0 };
  const top = scored.filter((x) => x.best >= scored[0].best - 0.02);
  if (top.length === 1) return { customer: top[0].c, candidates: [], at: top[0].at, best: top[0].best };
  return { customer: null, candidates: top.map((x) => x.c), at: top[0].at, best: top[0].best };
}

function findItems(tokens, services, used, opts = {}) {
  const all = [];
  for (const s of services) for (const hit of findKw(tokens, prepare(s.keywords))) all.push({ s, hit });
  all.sort((a, b) => a.hit.i - b.hit.i || b.hit.n - a.hit.n);
  const found = [];
  for (const x of all) {
    if ([...Array(x.hit.n).keys()].some((k) => used.has(x.hit.i + k))) continue;
    mark(used, x.hit);
    found.push(x);
  }
  // "half kg sugar", "250 grams dal", "petrol for 500 rupees": worked out in the item's own unit
  readQuantities(tokens, found, used, opts);
  // Hindi and Telugu often put the count after the item: "blouse do, kurta teen". The style is decided
  // once per sentence: if the first item has a number right after it and none before it, every item's
  // count is the number after it. When the last item has no number after it ("blouse 2 kurti"), the
  // sentence is not consistent, so the usual number-before reading is kept.
  const countAfter = (x) => {
    const j = x.hit.i + x.hit.n;
    const v = Number(tokens[j]);
    return !used.has(j) && isNum(tokens[j]) && Number.isInteger(v) && v >= 1 && v <= SMALL_QTY ? j : -1;
  };
  const first = found[0];
  const numberBefore = first && first.hit.i > 0 && !used.has(first.hit.i - 1) && isNum(tokens[first.hit.i - 1]);
  if (first && !numberBefore && countAfter(first) >= 0 && countAfter(found.at(-1)) >= 0) {
    for (const x of found) {
      if (x.fixed) continue;
      const j = countAfter(x);
      if (j >= 0) { x.qty = Number(tokens[j]); used.add(j); }
    }
    return mergeItems(alteredOnly(found));
  }
  const itemAt = new Set(found.map((x) => x.hit.i));
  // "2 sarees, chudidar": the 2 counts the sarees handed in, so a cloth word ends the look back
  const clothAt = new Set(findKw(tokens, CLOTH).flatMap((h) => [...Array(h.n).keys()].map((k) => h.i + k)));
  for (const x of found) {
    if (x.fixed) continue;
    const { hit } = x;
    // A number just before the item is its quantity: "two blouses", "రెండు బ్లౌజులు". One or two words
    // further back it has to be small, so a price or an amount is never taken for a quantity.
    for (let j = hit.i - 1; j >= Math.max(0, hit.i - 3); j--) {
      if (used.has(j)) break;
      // "2 sarees, chudidar": the 2 counts the sarees handed in; but "ek saree fall", "2 saree pico" count the work on them
      if (clothAt.has(j)) { if (x.s.kind === 'addon' && j === hit.i - 1) continue; break; }
      const v = Number(tokens[j]);
      if (isNum(tokens[j]) && Number.isInteger(v) && v > 0 && v <= (j === hit.i - 1 ? MAX_QTY : SMALL_QTY)) {
        x.qty = v; used.add(j); break;
      }
      // The recogniser writes "two" as "to" or "too": only right before a plural item ("too blouses").
      const said = tokens[hit.i + hit.n - 1];
      const plural = said !== normalize(hit.word).split(' ').at(-1);
      if (j === hit.i - 1 && (tokens[j] === 'to' || tokens[j] === 'too') && plural) { x.qty = 2; used.add(j); break; }
    }
  }
  for (const x of found) {
    // Or just after it, the way Hindi and Telugu often say it: "blouse do", "kurta 3".
    const j = x.hit.i + x.hit.n;
    const v = Number(tokens[j]);
    if (x.qty || used.has(j) || !isNum(tokens[j]) || !Number.isInteger(v) || v < 1 || v > SMALL_QTY || itemAt.has(j + 1)) continue;
    x.qty = v; used.add(j);
  }
  return mergeItems(alteredOnly(found));
}

// "2 pant alteration", "blouse alteration": the garment named is the one to alter, not one more to stitch. The
// alteration takes the garment's count, and the garment goes.
function alteredOnly(found) {
  const out = [...found];
  for (const x of found) {
    if (x.s.key !== 'alteration') continue;
    const k = out.findIndex((y) => y.s.kind === 'garment' && y.s.key !== 'alteration' && y.hit.i + y.hit.n === x.hit.i);
    if (k < 0) continue;
    if (x.qty === undefined && out[k].qty !== undefined) x.qty = out[k].qty;
    out.splice(k, 1);
  }
  return out;
}

// The same thing named again without a count ("one computer embroidery, 2 blouses. Computer embroidery
// design 1500") is the same thing talked about again, not another one; every mention's end is kept, so a
// price said after any of them is found.
function mergeItems(found) {
  const items = new Map();
  for (const { s, hit, qty } of found) {
    const prev = items.get(s.id);
    const end = hit.i + hit.n - 1;
    items.set(s.id, {
      serviceId: s.id, key: s.key, kind: s.kind, price: s.price, qty: prev ? prev.qty + (qty ?? 0) : qty ?? 1,
      at: prev?.at ?? hit.i, end, ends: [...(prev?.ends ?? []), end], said: Boolean(prev?.said || qty),
    });
  }
  return [...items.values()].sort((a, b) => a.at - b.at);
}

// "Fatimapaid 500": the recogniser ran a name into "paid" or "gave".
const unglue = (tokens) => tokens.flatMap((t) => {
  const m = /^([a-z]{3,})(paid|gave)$/.exec(t);
  return m ? [m[1], m[2]] : [t];
});

// A phone number said in parts, "98765 12345" or "987 651 2345", becomes one 10-digit token.
function joinPhone(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const shape = [[5, 5], [3, 3, 4]].find((parts) => /^[6-9]/.test(tokens[i])
      && parts.every((len, k) => /^\d+$/.test(tokens[i + k] ?? '') && tokens[i + k].length === len));
    if (shape) {
      out.push(tokens.slice(i, i + shape.length).join(''));
      i += shape.length - 1;
    } else out.push(tokens[i]);
  }
  return out;
}

const PREPARED_CORRECTIONS = prepare(CORRECTIONS);

// "Fatima paid 1200 no wait 1000", "chest 34 sorry chest 36", "2 blouses nahi nahi 3 blouses": the number
// after a correction word replaces the last number before it, in its place, and the repeat is dropped.
function applyCorrections(tokens) {
  let out = tokens;
  for (let round = 0; round < 5; round++) {
    const hit = findKw(out, PREPARED_CORRECTIONS).find((h) => {
      const after = out.slice(h.i + h.n, h.i + h.n + 3).findIndex(isNum);
      const before = out.slice(Math.max(0, h.i - 4), h.i).some((t) => isNum(t) && !/^\d{10}$/.test(t));
      return after >= 0 && before;
    });
    if (!hit) break;
    const n2 = hit.i + hit.n + out.slice(hit.i + hit.n, hit.i + hit.n + 3).findIndex(isNum);
    let n1 = hit.i - 1;
    while (!isNum(out[n1]) || /^\d{10}$/.test(out[n1])) n1--;
    let end = n2 + 1;
    if (out[end] !== undefined && out[end] === out[n1 + 1]) end++; // "3 blouses" after "2 blouses"
    out = [...out.slice(0, n1), out[n2], ...out.slice(n1 + 1, hit.i), ...out.slice(end)];
  }
  return out;
}

// Handing an order to a tailor: "Ravi will stitch", "Ravi ko do", "రవికి ఇవ్వండి", "ரவிக்கு கொடு", "tailor Ravi".
const HAND_OVER = ['give it to', 'give this to', 'give that to', 'hand it to', 'hand this to', 'hand over to', 'handover to',
  'hand it over to'];
const TAILOR_AFTER = seqs(['will stitch', 'will sew', 'will do it', 'stitches', 'ko do', 'ko de', 'ko dena', 'ko de do', 'ko dedo',
  'को दो', 'को दे', 'को देना', 'को दे दो', 'silega', 'silegi', 'सिलेगा', 'सिलेगी',
  'ఇవ్వండి', 'ఇవ్వు', 'కి ఇవ్వండి', 'కు ఇవ్వండి', 'కుడతాడు', 'కుడుతుంది',
  'கொடு', 'கொடுங்க', 'க்கு கொடு', 'க்கு கொடுங்க', 'தைப்பார்', 'தைப்பாங்க',
  'ಕೊಡಿ', 'ಕೊಡು', 'ಗೆ ಕೊಡಿ', 'ಹೊಲಿಯುತ್ತಾರೆ', 'ಹೊಲಿಯುತ್ತಾನೆ', 'ಹೊಲಿಯುತ್ತಾಳೆ']);
const TAILOR_BEFORE = seqs(['tailor', 'darzi', 'karigar', 'दर्जी', 'कारीगर', 'assign to', 'give to', 'టైలర్', 'டெய்லர்', 'ಟೈಲರ್', ...HAND_OVER]);
// "give it to Salma": handing the work over. The name after it is never the customer, even when unknown.
const HAND_OVER_SEQS = seqs(HAND_OVER);

// Takes a tailor's name and its cue words out of the sentence, before numbers are read (so "ko do" is not 2).
// An unknown name with a cue is dropped too, so it never becomes a new customer.
function takeTailor(tokens, tailors, customers, services) {
  const firstName = (n) => canon(String(n).split(/\s+/)[0]);
  const sounds = (t, name) => nameForms(t).some((f) => similarity(canon(f), firstName(name)) >= MATCH);
  const itemAt = (i) => services.some((s) => findKw(tokens.slice(i, i + 3), prepare(s.keywords)).some((h) => h.i === 0));
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (isNum(t) || canon(t).length < 2 || FILLERS.has(t)) continue;
    const tailor = tailors.find((x) => sounds(t, x.name));
    const customer = customers.some((c) => sounds(t, c.name));
    let after = seqAt(tokens, i + 1, TAILOR_AFTER);
    if (after && itemAt(i + 1 + after)) after = 0; // "Meena ko do blouse" is two blouses for Meena
    const before = TAILOR_BEFORE.find((s) => s.every((w, k) => stripNukta(tokens[i - s.length + k]) === w))?.length ?? 0;
    if (tailor && (after || before)) {
      return { tokens: [...tokens.slice(0, i - before), ...tokens.slice(i + 1 + after)], tailorName: tailor.name };
    }
    // (a day is never a tailor: "somvar ko dena hai" is due on Monday)
    if (!tailor && !customer && after && !findKw([t], Object.values(K).flat()).length && !itemAt(i) && !findDate([t], '2026-01-01')) {
      return { tokens: [...tokens.slice(0, i), ...tokens.slice(i + 1 + after)], tailorName: null };
    }
    const handOver = HAND_OVER_SEQS.find((s) => s.every((w, k) => stripNukta(tokens[i - s.length + k]) === w))?.length ?? 0;
    if (!tailor && handOver && !itemAt(i)) {
      return { tokens: [...tokens.slice(0, i - handOver), ...tokens.slice(i + 1)], tailorName: null };
    }
  }
  return { tokens, tailorName: null };
}

// A phone number becomes one "tel…" token, so it is never read as money, a count or an order number.
// 8 to 13 digits is never an amount at a tailoring counter. "+91 98765 43210" and "098765 43210" lose
// the prefix; any other length is kept as heard, for the card to show and the counter to check.
const PHONE = /^tel(\d+)$/;
export const isPhone = (t) => PHONE.test(t ?? '');
const phoneOf = (t) => PHONE.exec(t ?? '')?.[1] ?? '';
const asPhone = (tokens) => tokens.flatMap((t, i) => {
  if (t === '91' && /^\d{10}$/.test(tokens[i + 1] ?? '')) return []; // "+91 98765 43210"
  if (!/^\d{8,13}$/.test(t)) return [t];
  const d = t.length === 12 && t.startsWith('91') ? t.slice(2) : t.length === 11 && t.startsWith('0') ? t.slice(1) : t;
  return [`tel${d}`];
});

// "order-u", "blouse-lu", "advance-ki": a Telugu ending written onto an English word (as Sarvam's codemix
// writes it) is dropped, so the ending is not read as a word of its own, such as a customer's name.
const unhyphen = (raw) => String(raw ?? '').replace(/([a-z])-(u|lu|ni|nu|ki|ku|lo|tho)(?![a-z])/gi, '$1');

// What the recogniser writes for a word it heard wrong, put right before numbers are read: "punk char" is a
// puncture (its "char" is no four), "to"/"too" right before an item or a unit is two ("to kilo rice",
// "paracetamol to strip", "to idly to vada"), unless a verb says it is the ordinary "to" ("change to blouse").
const MISHEARD = [[['punk', 'char'], 'puncture'], [['punk', 'chur'], 'puncture'], [['punch', 'char'], 'puncture'], [['punk', 'chair'], 'puncture']];
const TO_NOT_TWO_AFTER = new Set(['change', 'changed', 'changing', 'it', 'make', 'add', 'added', 'go', 'goes', 'back', 'up', 'come', 'came', 'went', 'want', 'wants',
  'need', 'needs', 'talk', 'give', 'gave', 'given', 'next', 'send', 'sent', 'due', 'from', 'belongs', 'order', 'close', 'same', 'similar', 'equal', 'went', 'move', 'moved',
  'switch', 'shift', 'set', 'is', 'was', 'and', 'or', 'way', 'how', 'welcome', 'used', 'have', 'has', 'had', 'going']);
function heardRight(tokens, services) {
  let out = tokens;
  for (const [seq, word] of MISHEARD) {
    for (let i = 0; i + seq.length <= out.length; i++) if (seq.every((w, k) => out[i + k] === w)) out = [...out.slice(0, i), word, ...out.slice(i + seq.length)];
  }
  if (!out.some((t) => t === 'to' || t === 'too')) return out;
  const hits = services.flatMap((s) => findKw(out, prepare(s.keywords ?? [])));
  const starts = new Set(hits.map((h) => h.i));
  const startOf = new Map(hits.map((h) => [h.i + h.n - 1, h.i]));
  const counted = (t) => isNum(t ?? '') || NUMBER_WORDS.has(t ?? '') || t === 'to' || t === 'too';
  // ("add pico to blouse": between two items it is the ordinary "to", unless the item before was itself counted: "to idly to vada")
  return out.map((t, i) => ((t === 'to' || t === 'too') && !TO_NOT_TWO_AFTER.has(out[i - 1]) && !isNum(out[i - 1] ?? '') && !NUMBER_WORDS.has(out[i - 1] ?? '')
    && (isUnitSaid(out[i + 1] ?? '') || (starts.has(i + 1) && (!startOf.has(i - 1) || counted(out[startOf.get(i - 1) - 1])))) ? '2' : t));
}

// Spoken text to tokens, with numbers read, phone numbers joined, a tailor taken out and "no wait"
// corrections applied.
function read(raw, { customers = [], services = [], tailors = [] } = {}) {
  const taken = takeTailor(unglue(joinPhone(heardRight(tokenize(unhyphen(raw)), services ?? []))), tailors ?? [], customers, services);
  return { tokens: applyCorrections(asPhone(groupNumbers(taken.tokens))), tailorName: taken.tailorName };
}

// "give 50 less", "50 discount", "50 kam karo", "50 తగ్గించండి", "650 final", "make it 650", "650 mein kar do".
const PRICE_WORDS = new Set(['price', 'rate', 'amount', 'daam', 'dam', 'keemat', 'kimat', 'दाम', 'कीमत', 'रेट', 'ధర', 'రేటు', 'விலை', 'ரேட்', 'ಬೆಲೆ', 'ರೇಟ್', 'ರೇಟು', 'ದರ']
  .map(normalize));
const FINAL_AFTER = seqs(['mein kar do', 'mein karo', 'me kar do', 'mein kar dijiye', 'में कर दो', 'में करो', 'में कर दीजिए',
  'కి చేయండి', 'కి చెయ్యండి', 'ki cheyandi', 'க்கு பண்ணுங்க', 'க்கு பண்ணு', 'ku pannunga', 'ಕ್ಕೆ ಮಾಡಿ', 'ಗೆ ಮಾಡಿ']);
const PRICE_GLUE_BEFORE = new Set(['rupaye', 'rupaiye', 'rupay', 'rupees', 'rupee', 'rs', 'ka', 'ki', 'ke', 'रुपये', 'रुपए', 'रुपया', 'का', 'की', 'के', 'రూపాయలు', 'రూపాయల', 'ரூபாய்', 'ರೂಪಾಯಿ']);
function readPrice(tokens, used) {
  let discount = null, finalPrice = null;
  const numAt = (j) => (j >= 0 && j < tokens.length && !used.has(j) && isNum(tokens[j]) && Number(tokens[j]) > 0 ? j : -1);
  const near = (h) => {
    let j = numAt(h.i - 1);
    for (let k = h.i - 1; j < 0 && k >= h.i - 2 && PRICE_GLUE_BEFORE.has(tokens[k]); k--) j = numAt(k - 1); // "50 rupaye discount", "50 rupaye ki chhoot"
    if (j < 0) j = numAt(h.i + h.n);
    if (j < 0 && ['of', 'ka', 'ki', 'का', 'की', 'is'].includes(tokens[h.i + h.n])) j = numAt(h.i + h.n + 1);
    return j;
  };
  for (const h of findKw(tokens, K.discountWord)) {
    const j = near(h);
    if (j >= 0) { discount = Number(tokens[j]); used.add(j); mark(used, h); break; }
  }
  for (const h of findKw(tokens, K.finalWord)) {
    // "final price 1300", "1300 final price", "1300 price final": the price word sits beside "final"
    const priceAfter = PRICE_WORDS.has(tokens[h.i + h.n]) ? 1 : 0;
    const priceBefore = PRICE_WORDS.has(tokens[h.i - 1]) ? 1 : 0;
    let j = priceAfter ? numAt(h.i + h.n + 1) : -1;
    // "idli 2, poori 1, total 125": a small count just before "total" is the last item's, and the sum is the one after
    const smallBefore = j < 0 && numAt(h.i - 1 - priceBefore) >= 0 && Number(tokens[h.i - 1 - priceBefore]) <= SMALL_QTY
      && numAt(h.i + h.n + priceAfter) >= 0 && Number(tokens[h.i + h.n + priceAfter]) > SMALL_QTY;
    if (j < 0 && !smallBefore) j = numAt(h.i - 1 - priceBefore);
    if (j < 0) j = numAt(h.i + h.n + priceAfter);
    if (j < 0) j = near(h);
    if (j >= 0) {
      finalPrice = Number(tokens[j]); used.add(j); mark(used, h);
      if (priceAfter) used.add(h.i + h.n);
      if (priceBefore) used.add(h.i - 1);
      break;
    }
  }
  for (let i = 0; i < tokens.length && finalPrice === null; i++) {
    if (tokens[i] === 'make' && tokens[i + 1] === 'it' && numAt(i + 2) >= 0 && Number(tokens[i + 2]) > SMALL_QTY && !isUnitSaid(tokens[i + 3])) {
      finalPrice = Number(tokens[i + 2]); used.add(i); used.add(i + 1); used.add(i + 2);
    } else if (numAt(i) >= 0 && seqAt(tokens, i + 1, FINAL_AFTER)) {
      const n = seqAt(tokens, i + 1, FINAL_AFTER);
      finalPrice = Number(tokens[i]);
      for (let k = 0; k <= n; k++) used.add(i + k);
    }
  }
  return { discount, finalPrice };
}

// The trial (fitting) date said next to "trial": "trial Wednesday", "ట్రయల్ బుధవారం", "Wednesday trial".
function readTrial(tokens, today, used) {
  const h = findKw(tokens, K.trialWord)[0];
  if (!h) return null;
  const tryRange = (from, to) => {
    if (from < 0 || to > tokens.length || from >= to) return null;
    const local = new Set();
    const date = findDate(tokens.slice(from, to), today, local);
    if (!date || [...local].some((k) => used.has(from + k))) return null;
    for (const k of local) used.add(from + k);
    return date;
  };
  const start = h.i + h.n;
  for (let len = 1; len <= 3; len++) { const d = tryRange(start, start + len); if (d) { mark(used, h); return d; } }
  for (let len = 1; len <= 3; len++) { const d = tryRange(h.i - len, h.i); if (d) { mark(used, h); return d; } }
  return null;
}

// Each number belongs to the field word just before it (a unit or a small joining word may sit between).
// With any other word in between it is left out, rather than given to the wrong field. Fills `values`,
// adds the numbers it took to `taken`, and returns the token positions of the field words.
function readMeasures(tokens, taken, values) {
  const fieldHits = MEASURE_FIELDS.flatMap((f) => findKw(tokens, K[f]).map((h) => ({ f, h })))
    .sort((a, b) => a.h.i - b.h.i || b.h.n - a.h.n);
  const words = new Set();
  for (const { f, h } of fieldHits) {
    if ([...Array(h.n).keys()].some((k) => words.has(h.i + k))) continue; // "கை நீளம்" is sleeve, not length
    mark(words, h);
    let j = h.i + h.n;
    while (MEASURE_GLUE.has(tokens[j])) j++;
    let at = isNum(tokens[j]) && !taken.has(j) ? j : -1;
    // "sleeve ఒక 8": groupNumbers turns ఒక → 1; if we got 1 and the very next token is a
    // larger number, that 1 is a Telugu/Hindi filler ("one [about] 8") — skip it.
    if (at >= 0 && Number(tokens[at]) === 1 && isNum(tokens[at + 1]) && !taken.has(at + 1) && Number(tokens[at + 1]) > 1) {
      at = at + 1;
    }
    if (at < 0 && isNum(tokens[h.i - 1]) && !taken.has(h.i - 1)) at = h.i - 1; // "34 chest"
    if (at < 0) continue;
    taken.add(at);
    values[f] ??= Number(tokens[at]); // a field said twice keeps the first; "sorry" corrections are handled earlier
  }
  return words;
}

// The tailor a word sounds like, when it sounds like no customer ("show Ravi orders").
function tailorAt(t, tailors, customers) {
  const sounds = (name) => !isNum(t) && canon(t).length >= 2
    && nameForms(t).some((f) => similarity(canon(f), canon(String(name).split(/\s+/)[0])) >= MATCH);
  return customers.some((c) => sounds(c.name)) ? null : tailors.find((x) => sounds(x.name)) ?? null;
}

// "top" is a garment only when it is counted ("a top", "two tops", "top 2"). In "top customers" and
// "top length 15" it is an ordinary word, so for those sentences the price list is read without it.
const ONE_OF = new Set(['a', 'an', 'ఒక', 'एक', 'ஒரு', 'ಒಂದು']);
function countedTop(raw, ctx) {
  const top = ctx?.services?.find((s) => s.key === 'top');
  if (!top) return ctx;
  const toks = normalize(unhyphen(raw)).split(' ');
  const small = (t) => (isNum(t) ? Number(t) : NUMBER_WORDS.get(t)) >= 1 && (isNum(t) ? Number(t) : NUMBER_WORDS.get(t)) <= SMALL_QTY;
  const counted = findKw(toks, prepare(top.keywords)).some((h) => {
    const prev = toks[h.i - 1] ?? '';
    return isNum(prev) || NUMBER_WORDS.has(prev) || ONE_OF.has(prev) || small(toks[h.i + h.n] ?? '');
  });
  return counted ? ctx : { ...ctx, services: ctx.services.filter((s) => s !== top) };
}

export function parse(raw, context) {
  const ctx = countedTop(raw, context);
  const { customers, services, today } = ctx;
  const tailors = ctx.tailors ?? [];
  const { tokens, tailorName } = read(raw, ctx);
  const used = new Set();
  const hits = (k) => findKw(tokens, K[k]);
  const has = (k) => hits(k).length > 0;
  const draft = { intent: 'unknown', text: String(raw ?? '').trim(), missing: [] };
  if (!tokens.length || tokens.every((t) => GREETING.has(t) || FILLERS.has(t))) return draft;

  // Words that are clearly keywords are never read as a customer's name. A tailor's name said without a
  // cue ("Ravi Kumar 9000011111 two shirts") is an ordinary word and can be a customer's name.
  const keywordTokens = new Set();
  for (const k of Object.keys(K)) for (const h of hits(k)) mark(keywordTokens, h);
  for (const s of services) for (const h of findKw(tokens, prepare(s.keywords))) mark(keywordTokens, h);

  // "order 12" names an order. "new order", "नया ऑर्डर", "కొత్త ఆర్డర్", "புது ஆர்டர்" starts one, and a
  // number right before an item ("ఆర్డర్ రమ్య రెండు బ్లౌజులు") is that item's count, never an order number.
  const itemStarts = new Set(services.flatMap((s) => findKw(tokens, prepare(s.keywords)).map((h) => h.i)));
  for (const i of quantityWords(tokens, itemStarts)) keywordTokens.add(i); // "half", "kg", "grams": never a customer's name
  const orderHit = hits('order')[0];
  // "take / book / write an order", "order likho", "ఆర్డర్ రాయండి": asking for an order is a new one too.
  const newOrder = orderHit && (NEW_WORDS.has(tokens[orderHit.i - 1])
    || tokens.slice(Math.max(0, orderHit.i - 3), orderHit.i + orderHit.n + 2).some((t) => ORDER_VERB.has(t)));
  if (orderHit && !newOrder) {
    // "order 12 blouse ready" is order 12; "ఆర్డర్ రమ్య రెండు బ్లౌజులు" has a name between, so 2 is a count.
    const id = numberNear(tokens, orderHit, used, 2, 0, (j) => j > orderHit.i + orderHit.n && itemStarts.has(j + 1));
    if (id !== null) draft.orderId = id;
  }
  // ---- "order 3 give to Ravi", "order 3 Ravi ko do", "ఆర్డర్ 3 రవికి ఇవ్వండి": hand an existing order to a tailor
  if (tailorName && draft.orderId !== undefined && !itemStarts.size) {
    return { intent: 'assign_tailor', text: draft.text, missing: [], orderId: draft.orderId, tailorName };
  }
  const trialDate = readTrial(tokens, today, used); // read first, so the due date is the other date said
  const dueDate = findDate(tokens, today, used);
  readTimes(tokens, used, itemStarts);
  for (const i of used) keywordTokens.add(i);
  tokens.forEach((t, i) => { if (DAY_PART.has(t) && !['at', 'around'].includes(t)) keywordTokens.add(i); }); // "subah", "shaam": never a name

  const who = matchCustomer(tokens, customers, keywordTokens);
  if (who.at >= 0) used.add(who.at);
  draft.customer = who.customer ? { id: who.customer.id, name: who.customer.name, phone: who.customer.phone } : null;
  draft.candidates = who.candidates.map((c) => ({ id: c.id, name: c.name, phone: c.phone }));
  // A close but not exact match ("Kavita" for Kavya): keep what was heard so the screen can ask.
  if (who.customer && who.best < SURE) draft.heardName = asName(tokens[who.at]);
  // The right first name with another surname ("Lakshmi Narayan" when the shop knows Lakshmi Devi) may
  // be someone new: keep the whole name heard so the screen asks instead of choosing.
  if (who.customer && who.best < 1.05 && who.customer.name.includes(' ')) {
    const next = tokens[who.at + 1];
    const capitalised = new Set((String(raw).match(/\b[A-Z][a-z]+/g) ?? []).map((w) => w.toLowerCase()));
    const surname = canon(who.customer.name.split(/\s+/).slice(1).join(''));
    if (next && capitalised.has(next) && !keywordTokens.has(who.at + 1) && !FILLERS.has(next) && canon(next).length >= 3
      && similarity(canon(next), surname) < 0.85
      && !customers.some((c) => similarity(canon(next), canon(c.name.split(/\s+/)[0])) >= 0.85)) {
      draft.heardName = `${asName(tokens[who.at])} ${asName(next)}`;
      used.add(who.at + 1);
    }
  }

  // Numbers said that went into no field, so the screen can point them out ("chest 34 blah 36": 36).
  // Only set for measurements, new orders and payments, and only when there are some. Phone numbers are left out.
  const noteUnused = (taken) => {
    const left = tokens.filter((t, i) => isNum(t) && !taken.has(i) && !/^\d{10}$/.test(t));
    if (left.length) draft.unused = left;
  };

  // Tamil "தையல்காரர்" (tailor) starts like "தையல்" (stitching): a tailor word is not a stage word.
  const tailorWordAt = new Set(hits('tailorWord').map((h) => h.i));
  // "one pant stitched", "blouse stitch karna": stitching said right after an item is the work wanted, not a stage
  // ... when the sentence asks for it ("wants", "chahiye", "కావాలి") or counts the item ("one pant stitched").
  const itemHits = services.flatMap((s) => findKw(tokens, prepare(s.keywords)));
  const asksFor = WANT_WORDS.test(String(raw ?? ''));
  const workWanted = (s, h) => s === 'stitching' && draft.orderId === undefined && itemHits.some((x) => x.i + x.n - 1 === h.i - 1
    && (asksFor || isNum(tokens[x.i - 1]) || NUMBER_WORD_SET.has(tokens[x.i - 1])));
  // Over the counter (a salon, a kirana) nothing is cut or stitched in stages: "ek cutting ek dadi" is a haircut and a shave
  const stageless = ctx.jobs === false;
  const statusHit = STATUS_ORDER.filter((s) => !(stageless && (s === 'cutting' || s === 'stitching')))
    .map((s) => ({ s, h: hits(s).find((h) => !tailorWordAt.has(h.i) && !workWanted(s, h)) }))
    .filter((x) => x.h).sort((a, b) => a.h.i - b.h.i)[0];
  const method = has('upi') ? 'upi' : has('card') ? 'card' : has('cash') ? 'cash' : null;
  const paidWord = has('paid');
  const currency = CURRENCY.test(String(raw ?? '')) || has('currency');
  const freeNumber = () => tokens.some((t, i) => isNum(t) && !used.has(i) && Number(t) > 0);
  // "is Fatima's order ready": an English question can start without a question word.
  const firstWord = tokens.findIndex((t) => !FILLERS.has(t));
  const startsQuestion = findKw([tokens[firstWord]], K.questionStart).length > 0;
  // "Meena balance", "Lakshmi ka baaki", "Meena owes 500", "Meena still has to pay": asking about what is
  // owed. A number said with it is the balance, never a payment to save.
  const named = draft.customer || draft.candidates.length;
  const owePhrase = has('owePhrase') && named;
  const asksOwed = owePhrase || (has('owe') && !paidWord && !has('full') && !has('advance') && !method);
  // "aaj paisa aaya", "ivala entha vachindi": the day's money, with no name and no amount.
  const asksCollection = has('collection') && !named && !freeNumber() && !paidWord && !statusHit;
  // The Ask panel's questions said without a question word: "order 5 kahan tak aaya", "Lakshmi ke purane orders",
  // "best customers", "orders in hand", "trials today". Never with items or loose numbers, which are instructions.
  const plain = !freeNumber() && !itemStarts.size && !paidWord && !method;
  // A stage word asked as a question: "ready hua", "రెడీనా", "ரெடியா"
  // Telugu ending నా (U+0C28 U+0C3E), Tamil ending யா (U+0BAF U+0BBE), Kannada ನಾ or ಯಾ ("ರೆಡಿನಾ", "ರೆಡಿಯಾ")
  const stageAsked = statusHit && (has('askEnding') || /(నా|யா|ನಾ|ಯಾ)$/.test(tokens[statusHit.h.i + statusHit.h.n - 1]));
  const tailorNamed = has('workWord') ? tokens.map((t) => tailorAt(t, tailors, customers)).find(Boolean) : null;
  const asksMore = has('notPicked') || (has('whereWord') && draft.orderId !== undefined && !statusHit)
    || (named && has('order') && stageAsked && draft.orderId === undefined)
    || (plain && (has('inHand') || (has('historyWord') && named) || (has('tailorWord') && has('workWord'))
      || has('topWord') || (has('trialWord') && !named) || (named && has('order') && !statusHit && !dueDate && draft.orderId === undefined)
      || (has('workWord') && !named) || tailorNamed));
  // "Can you take a new order for Sarita?" asks for work to be done, not for an answer.
  // Only with an order verb and no stage word: "is Meena's new order ready?" stays a question.
  const asksForOrder = newOrder && tokens.some((t) => ORDER_VERB.has(t)) && !statusHit && !has('question') && !has('whoWord');
  const isQuestion = !asksForOrder
    && (/\?/.test(String(raw)) || has('question') || has('whoWord') || startsQuestion || asksOwed || asksCollection || asksMore);

  // "send Lakshmi's bill on WhatsApp", "order 5 ka bill bhejo", "లక్ష్మికి బిల్లు పంపు": the customer gets the bill and
  // the tracking link. Items or money with it make it an order or a payment, never a send.
  if (has('sendWord') && has('billWord') && !/\?/.test(String(raw)) && !itemStarts.size && !paidWord && !method && !has('advance')) {
    const known = draft.customer || draft.orderId !== undefined;
    return { intent: 'share', text: draft.text, missing: known || draft.candidates.length ? [] : ['customer'],
      ...(draft.orderId !== undefined ? { orderId: draft.orderId } : {}), customer: draft.customer, candidates: draft.candidates };
  }

  // moving around the app: "open order 5", "show late orders", "Lakshmi ka naap dikhao", "settings".
  // Only with a show/open/go word, a page name said on its own, or a customer's measurements asked for.
  // Money, items or loose numbers with it mean it is an instruction, not a move.
  if (!/\?/.test(String(raw))) {
    const page = has('homePage') ? 'home' : has('counterPage') ? 'counter' : has('settingsPage') ? 'settings'
      : has('pricesPage') ? 'prices' : has('customersPage') ? 'customers' : null;
    const navWords = new Set();
    for (const k of ['homePage', 'counterPage', 'settingsPage', 'pricesPage', 'customersPage', 'showWord']) for (const h of hits(k)) mark(navWords, h);
    const barePage = page && tokens.every((t, i) => navWords.has(i) || FILLERS.has(t) || NAV_GLUE.has(t));
    const looseNumber = tokens.some((t, i) => isNum(t) && !used.has(i));
    const show = has('showWord');
    const measureAsk = draft.customer && has('measureWord') && !looseNumber && !statusHit && !dueDate;
    const asInstruction = paidWord || method || has('advance') || looseNumber || (itemStarts.size && !measureAsk);
    let nav = null;
    if (!asInstruction && (show || barePage || measureAsk)) {
      const filter = has('lateWord') ? 'late' : statusHit?.s === 'ready' ? 'ready' : statusHit?.s === 'delivered' ? 'delivered'
        : statusHit?.s === 'cancelled' ? 'cancelled'
          : has('progressWord') || statusHit?.s === 'cutting' || statusHit?.s === 'stitching' ? 'progress'
            : dueDate === today ? 'today' : dueDate === addDays(today, 1) ? 'tomorrow' : null;
      const person = draft.customer ? { id: draft.customer.id, name: draft.customer.name } : null;
      // "show Ravi orders", "Ravi ke orders dikhao": one tailor's orders
      const tailor = show && has('order') && !person ? tokens.map((t) => tailorAt(t, tailors, customers)).find(Boolean) : null;
      if (show && draft.orderId !== undefined) nav = { target: 'orders', orderId: draft.orderId };
      else if (tailor) nav = { target: 'orders', tailor: tailor.name, ...(filter ? { filter } : {}) };
      else if (measureAsk) nav = { target: 'customers', customer: person, show: 'measurements' };
      else if (show && (has('owe') || has('owePhrase'))) nav = { target: 'customers', filter: 'owes' };
      else if (page) nav = { target: page };
      else if (show && (has('order') || filter)) nav = { target: 'orders', ...(filter ? { filter } : {}) };
      else if (show && person) nav = { target: 'customers', customer: person };
    }
    if (nav) return { intent: 'navigate', text: draft.text, missing: [], ...nav };
  }

  // A customer named and nothing of the shop's heard: a word may have been mis-heard or mis-typed ("tree blouzes,
  // redy friday"). Read once more with the nearest words the shop uses; kept only when that makes it an order, a
  // payment or a stage, so a name, an item and a day never become a question.
  function readNear() {
    if (!named || context?.fuzzed || /\?/.test(String(raw)) || has('question') || has('whoWord') || itemStarts.size) return null;
    const fixed = nearestWords(String(raw), services);
    if (!fixed) return null;
    const again = parse(fixed, { ...context, fuzzed: true });
    return ['unknown', 'question', 'navigate'].includes(again.intent) ? null : { ...again, text: draft.text, readAs: fixed };
  }

  // questions read data and change nothing
  if (isQuestion) {
    const near = readNear();
    if (near) return near;
    draft.intent = 'question';
    const oweSignal = has('owe') || has('owePhrase') || (has('money') && has('oweVerb'));
    // "who owes money", "किसका पैसा बाकी है", "ఎవరెవరు డబ్బు ఇవ్వాలి": everyone who owes, when no one is named
    // A period said for money or counts; "next week" is a date, already taken, so it is not a period.
    const freeHit = (k) => hits(k).some((h) => !used.has(h.i));
    const period = has('periodYesterday') || (dueDate === addDays(today, 1) && (has('earnWord') || has('collection'))) ? 'yesterday'
      : freeHit('periodWeek') ? 'week' : freeHit('periodMonth') ? 'month' : null;
    const service = services.find((s) => findKw(tokens, prepare(s.keywords)).length);
    const moneyAsk = has('howMuch') || has('collection') || has('earnWord') || has('money');
    if (has('whoWord') && oweSignal && !draft.customer) { draft.question = { kind: 'owers' }; draft.candidates = []; }
    // "which ready orders are not picked up", "kaun se tayyar order nahi le gaye"
    else if (has('notPicked')) draft.question = { kind: 'notPicked' };
    // "where is order 5", "order 5 kahan tak aaya", "ఆర్డర్ 5 ఎక్కడ ఉంది"
    else if (draft.orderId !== undefined) draft.question = { kind: 'orderStatus', orderId: draft.orderId };
    // "is Meena order ready", "Meena ka order ready hua", "మీనా ఆర్డర్ రెడీనా", "Kavya ka order kab tak": her open order
    else if (named && (has('order') || itemStarts.size) && (statusHit || has('whereWord') || has('whenWord'))) {
      draft.question = { kind: 'orderStatus' };
    }
    // "how much work does Ravi have", "Ravi ke paas kitna kaam", "రవి దగ్గర ఎన్ని పనులు"
    else if (tailorNamed) draft.question = { kind: 'tailorLoad', tailor: tailorNamed.name };
    // "any trials today", "kal kiska trial hai"
    else if (has('trialWord')) { draft.question = { kind: 'trials', date: trialDate ?? dueDate ?? today }; draft.candidates = []; }
    // "which tailor has most work", "kis darzi ke paas kitna kaam", "ఏ టైలర్ దగ్గర ఎంత పని"
    else if (has('tailorWord') && (has('workWord') || has('topWord') || has('question'))) draft.question = { kind: 'tailorLoad' };
    // "best customers", "sabse zyada kaun deta hai", "top customers this month"
    else if (has('topWord') && !oweSignal) draft.question = { kind: 'topCustomers', period: period === 'month' ? 'month' : 'all' };
    // "what has Lakshmi ordered", "Lakshmi ke purane orders", "లక్ష్మి పాత ఆర్డర్లు"
    // "what did Lakshmi order", "Lakshmi's orders", "Priya history" (both Priyas stay as candidates to choose from)
    else if (named && (has('historyWord') || (has('order') && !statusHit))) draft.question = { kind: 'history' };
    // "which orders are late", "deri wale order kitne"
    else if (has('lateWord')) draft.question = { kind: 'late' };
    // "how many blouses this month", "is mahine kitne blouse"
    else if (service && has('countWord') && !statusHit) {
      draft.question = { kind: 'garmentCount', serviceKey: service.key, period: period === 'week' || period === 'month' ? period : 'all' };
    }
    // "how many orders in hand", "kitne order chal rahe hain"
    else if (has('progressWord') || has('inHand')) draft.question = { kind: 'inProgress' };
    // A general look at the work: "what's pending", "kitna kaam baaki", "how many orders", "aaj ka kaam"
    // "kitne phone pending hai", "how many pending": the work in hand, not money
    else if (has('countWord') && tokens.includes('pending') && !has('money') && !named) draft.question = { kind: 'inProgress' };
    else if ((has('workWord') && !named) || (has('countWord') && has('order') && !period && !dueDate && !statusHit)
      || (has('owe') && !named && !dueDate && !has('money') && !has('howMuch'))) draft.question = { kind: 'summary' };
    // "pending on Friday" with no name asks what is due that day
    else if ((has('owe') || owePhrase) && !named && dueDate) draft.question = { kind: 'due', date: dueDate };
    else if (has('owe') || owePhrase) draft.question = { kind: 'owe' };
    // "how much this week", "is hafte kitna aaya", "ఈ వారం ఎంత వచ్చింది", "kal kitna aaya" (yesterday). Today stays 'today'.
    else if (period && moneyAsk && !has('order')) draft.question = { kind: 'money', period };
    // "how much today": the day's money ("what is due today" has no how-much word and stays a due question)
    else if (has('howMuch') && dueDate === today && !has('order') && !statusHit && !tokens.includes('due')) draft.question = { kind: 'today' };
    else if (has('collection') && statusHit?.s !== 'ready') draft.question = { kind: 'today' };
    // "aaj kitna aaya", "how much did we make today": money in, unless it is orders that came in
    else if (has('earnWord') && !has('order') && !statusHit) draft.question = { kind: 'today' };
    else if (statusHit?.s === 'ready') draft.question = { kind: 'ready' };
    else if (dueDate) draft.question = { kind: 'due', date: dueDate };
    // Not understood: say so honestly rather than answer something else. What the words did show
    // (a period, a garment) goes along, for the optional local model to use.
    else draft.question = { kind: 'unsure', ...(period && { period }), ...(service && { serviceKey: service.key }) };
    if (draft.question.kind === 'owe' && !draft.customer) draft.missing.push('customer');
    return draft;
  }

  // measurements: two or more fields with numbers, or one field changed ("Meena blouse length 15")
  const values = {};
  const unit = has('cm') ? 'cm' : 'in';
  const measureUsed = new Set(used); // kept apart until we know a single field is not a measurement
  readMeasures(tokens, measureUsed, values);
  const garments = services.filter((s) => s.kind === 'garment');
  const fields = Object.keys(values);
  const inRange = fields.every((f) => values[f] >= 3 && values[f] <= (unit === 'cm' ? 200 : 80));
  const oneField = fields.length === 1 && inRange
    && (draft.customer || draft.candidates.length) && !paidWord && !method && !currency && !has('advance') && !dueDate && !statusHit;
  // "naap", "नाप", "కొలత", "அளவு" say outright that these are measurements.
  if (fields.length >= 2 || oneField || (fields.length && inRange && has('measureWord'))) {
    draft.intent = 'measurement';
    draft.values = values;
    draft.unit = unit;
    draft.garment = garments.find((g) => findKw(tokens, prepare(g.keywords)).length)?.key ?? null;
    if (!draft.customer) draft.missing.push('customer');
    if (!draft.garment) draft.missing.push('garment');
    noteUnused(measureUsed);
    return draft;
  }
  // A number said with a field word ("sleeve 11") is never an amount or a quantity.
  for (const i of measureUsed) used.add(i);
  // "Lakshmi same as last time": a new order whose items the server copies from her last one
  const repeat = has('repeat');
  // A discount or final price only counts on an order; otherwise its number stays free ("paid 500 total").
  const priceUsed = new Set(used);
  const price = readPrice(tokens, priceUsed);
  const priced = price.discount !== null || price.finalPrice !== null;
  if (priced && (itemStarts.size || repeat)) for (const i of priceUsed) used.add(i);
  const advanceHit = hits('advance')[0];
  // A number right before an item is its count, not the advance: "five hundred advance two blouses".
  const advance = advanceHit ? numberNear(tokens, advanceHit, used, 3, 2, (j) => itemStarts.has(j + 1)) : null;
  // money a known customer paid is a payment, never a quantity: "Ravi ne 100 rupaye sugar ke diye"
  const items = findItems(tokens, services, used, { bareMoney: ctx.bareMoney, money: !(paidWord && (draft.customer || draft.orderId)) });
  const peopleAt = tokens.findIndex((t, i) => PEOPLE.has(t) && !used.has(i));
  if (peopleAt >= 0 && items.length && !items.some((it) => it.said)) {
    for (const it of items) it.qty = PEOPLE.get(tokens[peopleAt]);
    used.add(peopleAt); keywordTokens.add(peopleAt);
  }
  // A job's own price, said with it: "door work 5000", "screen replacement 2500", "blouse 500". Only where
  // work is taken in (a sale's "sugar 50" can be money's worth), only for one of a thing, and never a
  // number that is the next item's count.
  if (ctx.jobs || !ctx.bareMoney) {
    // "Fan repair for Sunil 300": a couple of words (the customer's name) may come between, but never
    // another item, a number, or a money word ("advance", "paid")
    const moneyWordAt = new Set([...hits('advance'), ...hits('paid')].flatMap((h) => [...Array(h.n).keys()].map((k) => h.i + k)));
    for (const it of items) {
      if (it.qty !== 1) continue;
      // Over the counter ("Meena hair colour 800, 100 discount"): only with a discount or a final said, or the listed price said
      // aloud, and never for what is sold by the kilo or the litre, where "sugar 50" is money's worth
      const sv = ctx.jobs ? null : services.find((x) => x.id === it.serviceId);
      if (!ctx.jobs && (!sv || partly(unitOf(sv.name_en ?? '')))) continue;
      for (const end of it.ends ?? []) {
        let j = end + 1;
        // ("uh", "umm" said on the way are not counted)
        for (let skipped = 0; j < tokens.length && !isNum(tokens[j]) && skipped < 3; skipped += HESITATION.test(tokens[j]) || j === who.at ? 0 : 1, j++) {
          if (itemStarts.has(j) || moneyWordAt.has(j) || isPhone(tokens[j])) { j = tokens.length; break; }
        }
        const v = Number(tokens[j]);
        if (used.has(j) || !isNum(tokens[j]) || !Number.isInteger(v) || v < 20 || v > 500000 || itemStarts.has(j + 1)) continue;
        if (!ctx.jobs && !priced && v !== it.price) continue;
        it.price = v;
        it.priced = true; // a price said with it makes it an order, not just a name and a garment
        used.add(j);
        break;
      }
    }
  }
  // "2 చీరలు ఇచ్చారు" (gave 2 sarees): a number right before a cloth word counts cloth handed in, never money.
  // It stays unused, so the card still points it out.
  const clothCount = new Set(findKw(tokens, CLOTH).map((h) => h.i - 1).filter((j) => isNum(tokens[j]) && !used.has(j)));
  // The first number still free is the money said, if any.
  const freeAt = tokens.map((t, i) => (isNum(t) && !used.has(i) && !clothCount.has(i) && Number(t) > 0 ? i : -1)).filter((i) => i >= 0);
  // "the tall one, gave something like hundred fifty": a lone small number before a real sum is no money (nor is a
  // count with no item); the sum is
  const bigger = freeAt.find((i) => Number(tokens[i]) >= MIN_AMOUNT);
  const amountAt = !items.length && freeAt.length > 1 && Number(tokens[freeAt[0]]) < 10 && bigger !== undefined ? bigger : (freeAt[0] ?? -1);
  const amount = amountAt >= 0 ? Number(tokens[amountAt]) : null;
  const moneySaid = amount !== null && (paidWord || method || currency || amount >= MIN_AMOUNT);

  // "Lakshmi ko 50 rupaye discount do", "Meena 100 chhoot", "give Ravi 50 less": a discount said with nothing bought is for
  // that customer's open order (index.js puts it on the order's edit card, or asks whose). It is never a payment of that sum.
  if (price.discount !== null && !itemStarts.size && !repeat && !paidWord && !method && advance === null && !statusHit) {
    draft.intent = 'discount';
    draft.discount = price.discount;
    for (const i of priceUsed) used.add(i);
    noteUnused(used);
    return draft;
  }

  // a garment handed over: "Meena ko blouse de diya", "Meena collected her blouse"
  if (items.length && has('handedOver') && !dueDate && advance === null && amount === null && !has('full')) {
    draft.intent = 'status';
    draft.status = 'delivered';
    if (!draft.customer && !draft.orderId) draft.missing.push('customer');
    return draft;
  }

  // "Anjali ka order de diya", "Anjali ki gaadi de di", "Ramesh ka phone de diya": the order handed over, with no money
  // said. Never a payment with no amount.
  if (!items.length && has('handedOver') && (has('order') || findKw(tokens, HANDED_THINGS).length) && amount === null && advance === null && !dueDate
    && !has('full') && !method && (draft.customer || draft.candidates.length || draft.orderId !== undefined)) {
    draft.intent = 'status';
    draft.status = 'delivered';
    if (!draft.customer && !draft.orderId) draft.missing.push('customer');
    return draft;
  }

  // a stage change names a stage and no new date or money: "Lakshmi's two blouses are ready"
  // ("2 blouse stitching" names the item on the price list: its "stitching" is no stage, when a count was said)
  const stageInItemName = statusHit && items.some((i) => { const sv = i.said && services.find((x) => x.id === i.serviceId || x.key === i.key);
    return sv && allNames(sv).some((n) => n && normalize(n).split(' ').includes(tokens[statusHit.h.i])); });
  if (statusHit && !stageInItemName && !dueDate && advance === null && !(paidWord && moneySaid)) {
    // "cancel" said with no one and no order named cancels nothing: the card would have nothing to act on
    if (statusHit.s === 'cancelled' && !draft.customer && !draft.candidates.length && draft.orderId === undefined && !items.length) return draft;
    draft.intent = 'status';
    draft.status = statusHit.s;
    if (!draft.customer && !draft.orderId) draft.missing.push('customer');
    return draft;
  }

  // money paid for something already ordered: "Meena gave one fifty for the pico". Payment wording
  // wins when the item has no count and no date, so it reads as an existing order, not a new one.
  const known = draft.customer || draft.orderId;
  // (an item said with its own price is new work: "battery change for Arjun, 1200, he gave thousand" is an order of 1200 with 1000 paid)
  const payForItem = items.length && paidWord && moneySaid && advance === null && !dueDate && known && !items.some((i) => i.said || i.priced);

  // a known customer and a garment, nothing else ("Fatima ka churidar", "Fatima churidar naap"): not
  // enough for a new order. Unknown lets the screen ask instead of saving a guess.
  // (Only where measurements are taken: in any other shop "Ravi puncture" can only be an order.)
  if (ctx.measures !== false && items.length && named && items.every((i) => i.kind === 'garment' && !i.said && !i.priced) && !dueDate && advance === null
    && amount === null && !paidWord && !repeat && !priced && !trialDate && !tailorName) {
    return draft;
  }

  // "book Kavya for bridal makeup on 20th december, 5000 advance 2000": a booking with a day or an advance, and nothing
  // on the price list in it, is an order whose item is still to be filled in (index.js names the unlisted one), never
  // a payment of the sum said
  const booked = tokens.slice(0, Math.max(firstWord, 0) + 1).some((t) => BOOKING.has(t)) && !items.length && !paidWord && !method && (dueDate || advance !== null);
  // a new order lists items, or repeats the last one. "new order" said outright is one even when no item
  // on the price list was heard: the card opens with the items to fill in, never as a payment.
  if ((items.length && !payForItem) || repeat || (newOrder && !payForItem) || booked) {
    draft.intent = 'new_order';
    draft.items = items.map(({ at, end, ends, said, priced, ...rest }) => rest);
    if (!items.length && !repeat) draft.missing.push('items');
    // "this week", "ఈ వారంలో", "इस हफ्ते तक", with no day said: ready by the end of the week (Saturday;
    // asked on a Saturday it is that day). The card shows the date, so it is easy to change.
    const weekHit = !dueDate && hits('periodWeek').find((h) => !used.has(h.i));
    if (weekHit) mark(used, weekHit);
    draft.dueDate = dueDate ?? (weekHit ? addDays(today, (6 - new Date(`${today}T00:00:00Z`).getUTCDay() + 7) % 7) : null);
    // "evening ready", "by tonight", with no day said: an order wanted today
    const eveningHit = !draft.dueDate && findKw(tokens, EVENING).find((h) => !used.has(h.i));
    if (eveningHit) { mark(used, eveningHit); draft.dueDate = today; }
    // "I can give 1000 advance today", "aaj 500 dunga": today is when the money is paid, not when the work is wanted
    // (the day said after it, "... Friday", is the one); "ready today" stays today
    if (draft.dueDate === today && PAID_TODAY.test(String(raw)) && !READY_TODAY.test(String(raw))) draft.dueDate = findDate(tokens, today, new Set(used));
    if (repeat) draft.repeat = true;
    if (itemStarts.size || repeat) {
      if (price.discount !== null) draft.discount = price.discount;
      if (price.finalPrice !== null) draft.finalPrice = price.finalPrice;
    }
    if (trialDate) draft.trialDate = trialDate;
    if (tailorName) draft.tailorName = tailorName;
    // "Meena paid 500 for 2 blouses": money paid with a new order is its advance.
    draft.advance = advance ?? (paidWord && moneySaid ? amount : null);
    if (advance === null && draft.advance !== null) used.add(amountAt);
    if (!draft.customer && !draft.candidates.length) {
      // An unknown name at the start of the sentence becomes a new customer.
      // Fillers and respect words ("umm", "new customer", "Mrs", "అంటే") are skipped, not taken for the name.
      // A word between a count and an item describes the item ("2 masala dosa", "3 plain dosa"), and a unit word is no name
      const describes = (i) => isNum(tokens[i - 1] ?? '') && itemStarts.has(i + 1);
      const free = (t, i) => !keywordTokens.has(i) && !isNum(t) && !isPhone(t) && !used.has(i) && !FILLERS.has(t) && !NOT_A_NAME.has(t)
        && !NUMBER_WORDS.has(t) && !isUnitSaid(t) && !describes(i);
      // A name said with a cue wins over the first free word: "order for Sarita", "Sarita ke liye", "Sarita kosam".
      const strong = tokens.findIndex((t, i) => free(t, i) && NAME_CUE_STRONG.has(tokens[i - 1]));
      const cued = strong >= 0 ? strong : tokens.findIndex((t, i) => free(t, i) && (NAME_CUE_BEFORE.has(tokens[i - 1]) || seqAt(tokens, i + 1, NAME_CUE_AFTER) > 0));
      const first = cued >= 0 ? cued : tokens.findIndex(free);
      const before = cued >= 0 ? 0 : tokens.slice(0, Math.max(first, 0)).filter((t) => !FILLERS.has(t)).length;
      const name = first >= 0 ? bareName(tokens[first]) : '';
      if (first >= 0 && before <= 1 && canon(name).length >= 2) {
        const phone = phoneOf(tokens.find(isPhone));
        // A capitalised second word right after it is the surname: "Ravi Kumar 9000011111 two shirts"
        const capitalised = new Set((String(raw).match(/\b[A-Z][a-z]+/g) ?? []).map((w) => w.toLowerCase()));
        const next = tokens[first + 1];
        const surname = name === tokens[first] && capitalised.has(tokens[first]) && next && capitalised.has(next)
          && free(next, first + 1) && canon(next).length >= 2 ? ` ${asName(next)}` : '';
        draft.newCustomer = { name: asName(name) + surname, phone };
      } else draft.missing.push('customer');
    }
    noteUnused(used);
    return draft;
  }

  // a payment names money: "Fatima paid 500 on UPI", "ఫాతిమా 500 కట్టారు"
  // A small number with no payment word ("Meena 2 bluzes") is not money.
  if (amount !== null && (paidWord || method || currency || (known && amount >= MIN_AMOUNT))) {
    draft.intent = 'payment';
    draft.amount = amount;
    draft.method = method ?? 'cash';
    if (!draft.customer && !draft.orderId) draft.missing.push('customer');
    used.add(amountAt);
    noteUnused(used);
    return draft;
  }

  // "Kavya paid 500 advance", with no items: the advance is a payment
  if (advance !== null && (paidWord || method || currency || known)) {
    draft.intent = 'payment';
    draft.amount = advance;
    draft.method = method ?? 'cash';
    if (!draft.customer && !draft.orderId) draft.missing.push('customer');
    return draft;
  }

  // "Meena paid the full balance", "Meena paid the balance", "బాకీ కట్టేశారు": the server fills in what is still owed
  if ((has('full') || has('owe')) && (paidWord || method)) {
    draft.intent = 'payment';
    draft.amount = null;
    draft.fullBalance = true;
    draft.method = method ?? 'cash';
    if (!draft.customer && !draft.orderId) draft.missing.push('customer');
    return draft;
  }

  // "Lakshmi paid", with no sum said: a payment card that asks how much
  if (paidWord && known && amount === null && advance === null && !items.length && !dueDate && !statusHit) {
    draft.intent = 'payment';
    draft.amount = null;
    draft.method = method ?? 'cash';
    draft.missing.push('amount');
    return draft;
  }

  const near = readNear();
  if (near) return near;

  // a day and nothing else to do with it is a question: "రేపు ఏ ఆర్డర్లు ఇవ్వాలి" (which orders tomorrow)
  if (dueDate) {
    draft.intent = 'question';
    draft.question = { kind: 'due', date: dueDate };
  }

  return draft;
}

// Words said a little wrong, put right: an item's name ("blouzes"), a stage ("redy"), a count ("tree").
const NEAR_FIXED = { tree: 'three', thre: 'three', tow: 'two', fore: 'four', fiv: 'five', redy: 'ready', reddy: 'ready', delivred: 'delivered' };
const COMMON = new Set(['wants', 'want', 'needs', 'need', 'make', 'made', 'with', 'from', 'have', 'will', 'this', 'that', 'there', 'then', 'them', 'they',
  'today', 'please', 'paid', 'give', 'gave', 'take', 'took', 'also', 'more', 'some', 'same', 'send', 'when', 'what', 'which', 'where', 'here', 'like',
  'shirts', 'short', 'sweet', 'sheet', 'sharp', 'bless', 'blows', 'pens', 'kurta', 'keep', 'kept', 'done', 'good', 'fine', 'okay', 'only', 'just', 'both',
  ...Object.values(KEYWORDS).flat().filter((w) => /^[a-z]{4,}$/.test(w))]);
function nearestWords(raw, services) {
  const known = [...new Set(services.flatMap((s) => (s.keywords ?? []).map((k) => normalize(k))).filter((k) => /^[a-z]{4,}$/.test(k)))];
  let changed = false;
  const out = String(raw).split(/(\s+|[,.;!])/).map((w) => {
    const low = w.toLowerCase();
    if (NEAR_FIXED[low]) { changed = true; return NEAR_FIXED[low]; }
    if (!/^[a-z]{4,}$/.test(low) || known.includes(low)) return w;
    const bare = low.replace(/(es|s|lu)$/, '');
    if (known.includes(bare)) return w;
    let best = null;
    // spelt the way it sounds: z for s, a letter doubled, "ee" for "i"
    const sound = (x) => x.replace(/z/g, 's').replace(/ee/g, 'i').replace(/(.)\1+/g, '$1');
    for (const k of known) {
      if (k[0] !== low[0] || COMMON.has(low)) continue; // "wants" is never "pants"
      const sim = Math.max(...[k, `${k}s`, `${k}es`].map((f) => similarity(sound(low), sound(f))), similarity(canon(bare), canon(k)));
      if (sim >= 0.8 && (!best || sim > best.sim)) best = { k, sim };
    }
    if (!best) return w;
    changed = true;
    return low.endsWith('s') ? `${best.k}s` : best.k;
  });
  return changed ? out.join('') : null;
}

// Corrections to an open card: "no, advance 600", "make it 700", "fall vaddu", "chest 36", "రేపు".
// The sentence changes only the fields it names. null means it is not a correction: read it as new.

const AMEND_SKIP = seqs(AMEND_FILLERS);
const ADD = new Set(ADD_WORDS.map(normalize));
const REMOVE_PRE = new Set(REMOVE_BEFORE.map(normalize));
const REMOVE_POST = seqs(REMOVE_AFTER);
const MAX_AMEND_WORDS = 6;

function missingFor(d) {
  const keep = (d.missing ?? []).filter((m) => !['customer', 'garment', 'amount'].includes(m));
  const need = [];
  const someone = d.customer || d.candidates?.length;
  if (d.intent === 'new_order' && !someone && !String(d.newCustomer?.name ?? '').trim()) need.push('customer');
  if ((d.intent === 'payment' || d.intent === 'status') && !d.customer && !d.orderId) need.push('customer');
  if (d.intent === 'measurement') {
    if (!d.customer) need.push('customer');
    if (!d.garment) need.push('garment');
  }
  if (d.intent === 'payment' && d.amount == null && (d.missing ?? []).includes('amount') && d.fullBalance) need.push('amount');
  return [...new Set([...need, ...keep])];
}

export function amend(text, draft, context) {
  // A card that already has a top on it keeps the whole price list
  const ctx = draft?.items?.some((i) => i.key === 'top') ? context : countedTop(text, context);
  // An "edit order" card takes the same corrections as a new order; it keeps its order number.
  if (draft?.intent === 'edit_order') {
    const out = amendCard(text, { ...draft, intent: 'new_order', advance: null }, ctx);
    if (!out || out.changed.includes('advance')) return null; // an edit has no advance to set
    return { ...out, draft: { ...out.draft, intent: 'edit_order', orderId: draft.orderId, advance: draft.advance ?? null } };
  }
  return amendCard(text, draft, ctx);
}

// "name is Lakshmi Prasad", "peru Sunita", "customer is Ravi": the name on an order card, said again
const NAME_SAID = seqs(['name is', 'the name is', 'customer name is', 'customer name', 'customer is', 'the customer is', 'name', 'customer',
  'naam hai', 'naam', 'नाम है', 'नाम', 'peru', 'పేరు', 'per', 'பெயர்', 'hesaru', 'ಹೆಸರು']);
function nameSaid(tokens, draft, ctx) {
  if (draft?.intent !== 'new_order') return null;
  const n = seqAt(tokens, 0, NAME_SAID);
  if (!n) return null;
  const rest = tokens.slice(n).filter((t) => !FILLERS.has(t) && !NOT_A_NAME.has(t));
  if (!rest.length || rest.length > 4 || rest.some((t) => isNum(t) || isPhone(t))) return null;
  const d = structuredClone(draft);
  const phone = d.newCustomer?.phone ?? '';
  const whole = canon(rest.join(''));
  const saved = ctx.customers.find((c) => canon(c.name) === whole) ?? (rest.length === 1 ? (() => { const w = matchCustomer(rest, ctx.customers, new Set()); return w.customer && w.best >= SURE ? w.customer : null; })() : null);
  if (saved) { d.customer = { id: saved.id, name: saved.name, phone: saved.phone }; d.candidates = []; delete d.newCustomer; }
  else { d.customer = null; d.candidates = []; d.newCustomer = { name: rest.map(asName).join(' '), phone }; }
  delete d.heardName;
  return { draft: d, changed: ['customer'] };
}

function amendCard(text, draft, ctx) {
  const { customers, services, today } = ctx;
  if (!draft || !['new_order', 'payment', 'measurement', 'status'].includes(draft.intent)) return null;
  if (/\?/.test(String(text ?? ''))) return null;
  const { tokens: all, tailorName } = read(text, ctx);
  if (!all.length && !tailorName) return null;
  const renamed = nameSaid(all, draft, ctx);
  if (renamed) return renamed;

  // Price and trial date are read on the whole sentence, before "make it" and "kar do" go as fillers.
  const skip = new Set();
  const order = draft.intent === 'new_order';
  const price = order ? readPrice(all, skip) : { discount: null, finalPrice: null };
  const trialDate = order ? readTrial(all, today, skip) : null;
  const extra = price.discount !== null || price.finalPrice !== null || trialDate || tailorName;
  if (!order && tailorName) return null;

  // Items to take off, read before the filler words go, because "no" and "nahi" are both.
  const removeKeys = new Set();
  for (const s of services) {
    for (const h of findKw(all, prepare(s.keywords))) {
      if (REMOVE_PRE.has(all[h.i - 1])) { removeKeys.add(s.key); skip.add(h.i - 1); }
      const after = seqAt(all, h.i + h.n, REMOVE_POST);
      if (after) { removeKeys.add(s.key); for (let k = 0; k < after; k++) skip.add(h.i + h.n + k); }
    }
  }
  let addWord = false;
  for (let i = 0; i < all.length; i++) {
    if (ADD.has(all[i])) { addWord = true; skip.add(i); continue; }
    const n = seqAt(all, i, AMEND_SKIP);
    for (let k = 0; k < n; k++) skip.add(i + k);
    if (n) i += n - 1;
  }
  const tokens = all.filter((_, i) => !skip.has(i));
  if ((!tokens.length && !extra) || tokens.length > MAX_AMEND_WORDS) return null;

  const used = new Set();
  const hits = (k) => findKw(tokens, K[k]);
  const has = (k) => hits(k).length > 0;
  if (has('question') || has('whoWord') || has('owePhrase')) return null;
  // "balance" on a payment card means all of it ("no, full balance"); anywhere else it starts a question
  const allOwed = has('full') || has('owe');
  if (has('owe') && draft.intent !== 'payment') return null;

  const keywordTokens = new Set();
  for (const k of Object.keys(K)) for (const h of hits(k)) mark(keywordTokens, h);
  for (const s of services) for (const h of findKw(tokens, prepare(s.keywords))) mark(keywordTokens, h);
  tokens.forEach((t, i) => { if (MEASURE_GLUE.has(t)) keywordTokens.add(i); });

  let orderId = null;
  const orderHit = hits('order')[0];
  if (orderHit) orderId = numberNear(tokens, orderHit, used, 2, 0);
  const dueDate = findDate(tokens, today, used);
  for (const i of used) keywordTokens.add(i);
  const who = matchCustomer(tokens, customers, keywordTokens);
  const nameAt = new Set();
  if (who.at >= 0) {
    nameAt.add(who.at);
    const surname = who.customer?.name.split(/\s+/).slice(1).join('');
    if (surname && tokens[who.at + 1] && similarity(canon(tokens[who.at + 1]), canon(surname)) >= 0.85) nameAt.add(who.at + 1);
  }
  for (const i of nameAt) used.add(i);

  const values = {};
  readMeasures(tokens, used, values);
  const fields = Object.keys(values);
  const statusHit = STATUS_ORDER.map((s) => ({ s, h: hits(s)[0] })).filter((x) => x.h).sort((a, b) => a.h.i - b.h.i)[0];
  const method = has('upi') ? 'upi' : has('card') ? 'card' : has('cash') ? 'cash' : null;
  const paidWord = has('paid');
  const advanceHit = hits('advance')[0];
  const itemStarts = new Set(services.flatMap((s) => findKw(tokens, prepare(s.keywords)).map((h) => h.i)));
  const advance = advanceHit ? numberNear(tokens, advanceHit, used, 3, 2, (j) => itemStarts.has(j + 1)) : null;
  const fuel = Boolean(ctx.bareMoney) && !paidWord && !method; // "500" on a petrol card is the fill, unless it was paid
  const items = findItems(tokens, services, used, { bareMoney: fuel });
  // "half kg", "250 grams" said alone: how much of the one item on the card
  const onlyItem = order && !items.length && (draft.items ?? []).length === 1 ? services.find((s) => s.id === draft.items[0].serviceId) : null;
  const bare = onlyItem && advance === null ? bareQuantity(tokens, used, onlyItem, { bareMoney: fuel }) : null;
  if (bare) for (const j of bare.used) used.add(j);
  for (const i of quantityWords(tokens, itemStarts)) keywordTokens.add(i);
  const phoneAt = tokens.findIndex((t, i) => !used.has(i) && isPhone(t));
  if (phoneAt >= 0) used.add(phoneAt);
  const numberAt = tokens.findIndex((t, i) => isNum(t) && !used.has(i) && Number(t) > 0);
  const number = numberAt >= 0 ? Number(tokens[numberAt]) : null;
  if (numberAt >= 0) used.add(numberAt);
  // Words the sentence has that are none of the above
  const leftover = tokens.filter((t, i) => !keywordTokens.has(i) && !used.has(i) && !isNum(t) && !isPhone(t) && !FILLERS.has(t) && !NOT_A_NAME.has(t));

  const someoneSaid = Boolean(who.customer || who.candidates.length);
  const sameCustomer = who.customer && who.customer.id === draft.customer?.id;
  const otherContent = dueDate || items.length || fields.length || advance !== null || number !== null || bare || statusHit
    || method || phoneAt >= 0 || orderId !== null || allOwed || paidWord || extra;
  // A different customer with anything else is a new instruction: "Meena paid 500".
  if (someoneSaid && !sameCustomer && otherContent) return null;
  if (leftover.length > (otherContent || someoneSaid ? 0 : 1)) return null;

  const d = structuredClone(draft);
  const changed = [];
  const set = (field, value) => {
    if (JSON.stringify(d[field]) !== JSON.stringify(value)) { d[field] = value; if (!changed.includes(field)) changed.push(field); }
  };
  if (someoneSaid && !sameCustomer) {
    set('customer', who.customer ? { id: who.customer.id, name: who.customer.name, phone: who.customer.phone } : null);
    d.candidates = who.candidates.map((c) => ({ id: c.id, name: c.name, phone: c.phone }));
    delete d.heardName;
    if (who.customer && who.best < SURE) d.heardName = asName(tokens[who.at]);
    if (d.intent === 'new_order') delete d.newCustomer;
    if (!changed.includes('customer')) changed.push('customer');
  }
  const garmentItems = items.filter((i) => i.kind === 'garment');

  if (d.intent === 'new_order') {
    if ((statusHit && statusHit.s !== 'ready') || fields.length || orderId !== null) return null;
    if (dueDate) set('dueDate', dueDate);
    // A discount and a final price say the same thing two ways: the newer one replaces the other.
    if (price.discount !== null) { set('discount', price.discount); delete d.finalPrice; }
    if (price.finalPrice !== null) {
      set('finalPrice', price.finalPrice);
      // A final price above the items' total cannot replace a discount (the server refuses it): keep the discount.
      const total = (d.items ?? []).reduce((sum, x) => sum + (Number(x.price) || 0) * (Number(x.qty) || 0), 0);
      if (price.finalPrice <= total) delete d.discount;
    }
    if (trialDate) set('trialDate', trialDate);
    if (tailorName) set('tailorName', tailorName);
    if (advance !== null) set('advance', advance);
    const list = (d.items ?? []).map((x) => ({ ...x }));
    for (const it of items) {
      if (removeKeys.has(it.key)) continue;
      const have = list.find((x) => x.key === it.key);
      const qty = Math.min(MAX_QTY, have && addWord && it.said ? have.qty + it.qty : it.qty);
      if (have) { if (it.said) have.qty = qty; } else list.push({ serviceId: it.serviceId, key: it.key, kind: it.kind, price: it.price, qty });
    }
    const kept = list.filter((x) => !removeKeys.has(x.key));
    if (bare && kept.length === 1) kept[0].qty = bare.qty;
    if (number !== null) {
      // A bare number: the count when there is one item and it is small, else the advance
      // ("one more", "3 extra": that many on top of what is there)
      if (!items.length && kept.length === 1 && Number.isInteger(number) && number <= SMALL_QTY && advance === null) kept[0].qty = addWord ? Math.min(MAX_QTY, kept[0].qty + number) : number;
      // "1.5" for something sold by the kilo or the litre
      else if (!items.length && kept.length === 1 && !Number.isInteger(number) && advance === null && onlyItem && partly(unitOf(onlyItem.name_en))
        && Number.isFinite(cleanQty(number, unitOf(onlyItem.name_en)))) kept[0].qty = cleanQty(number, unitOf(onlyItem.name_en));
      // A number by itself is money paid now only where that is plain: a pay word, a real amount, or an advance
      // the person gave before. A counter sale's "paid in full" is the app's own, so "three" is never 3 rupees paid.
      else if (advance === null && !addWord && ((d.advance != null && !d.sale) || paidWord || number >= MIN_AMOUNT)) set('advance', number);
      else return null;
    }
    // "remove blouse" with nothing else on the card: the card stays, empty, and asks for the item
    if (kept.length === 0 && (d.items ?? []).length && !(d.missing ?? []).includes('items')) d.missing = [...(d.missing ?? []), 'items'];
    set('items', kept);
    if (phoneAt >= 0) {
      if (!d.newCustomer) return null; // an existing customer's phone is not changed from here
      if (d.newCustomer.phone !== phoneOf(tokens[phoneAt])) { d.newCustomer = { ...d.newCustomer, phone: phoneOf(tokens[phoneAt]) }; changed.push('phone'); }
    }
    // "no, Sunita": a single unknown word replaces a new customer's name
    if (!otherContent && !someoneSaid && leftover.length === 1 && (d.newCustomer || !d.customer)) {
      const name = bareName(leftover[0]);
      if (canon(name).length < 2) return null;
      if (d.newCustomer?.name === asName(name) && !d.customer) return null;
      d.newCustomer = { name: asName(name), phone: d.newCustomer?.phone ?? '' };
      d.customer = null; d.candidates = []; delete d.heardName;
      if (!changed.includes('customer')) changed.push('customer');
    }
  } else if (d.intent === 'payment') {
    if (items.length || dueDate || statusHit || fields.length || leftover.length) return null;
    const amount = advance ?? number;
    if (allOwed && amount === null) { set('fullBalance', true); set('amount', null); }
    if (amount !== null) { set('amount', amount); if (d.fullBalance) { delete d.fullBalance; } }
    if (method) set('method', method);
    if (orderId !== null) set('orderId', orderId);
  } else if (d.intent === 'measurement') {
    if (paidWord || method || statusHit || dueDate || advance !== null || items.some((i) => i.kind !== 'garment') || leftover.length) return null;
    if (number !== null || orderId !== null) return null; // a number with no field
    if (fields.length) set('values', { ...(d.values ?? {}), ...values });
    if (has('cm')) set('unit', 'cm');
    else if (tokens.some((t) => t === 'inch' || t === 'inches')) set('unit', 'in');
    if (garmentItems.length === 1) set('garment', garmentItems[0].key);
  } else if (d.intent === 'status') {
    if (paidWord || method || advance !== null || dueDate || fields.length || items.some((i) => i.kind !== 'garment') || leftover.length) return null;
    if (statusHit) set('status', statusHit.s);
    if (orderId !== null) set('orderId', orderId);
    if (number !== null && orderId === null) return null;
  }

  if (!changed.length) return null;
  d.missing = missingFor(d);
  d.text = draft.text;
  d.amendedWith = [...(draft.amendedWith ?? []), String(text).trim()];
  return { draft: d, changed };
}
