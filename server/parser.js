// One spoken sentence in, one draft out. The draft is never saved here: the counter
// checks it on screen first. Works the same for English, Hindi, Telugu, Tamil and mixes.
import { KEYWORDS, MEASURE_FIELDS, NAME_FILLERS, CORRECTIONS } from './lexicon.js';
import { tokenize, groupNumbers, findKw, prepare, findDate, canon, similarity, isNum, mark, normalize } from './text.js';

const K = Object.fromEntries(Object.entries(KEYWORDS).map(([k, v]) => [k, prepare(v)]));
const FILLERS = new Set(NAME_FILLERS.map(normalize));
const STATUS_ORDER = ['cancelled', 'delivered', 'ready', 'stitching', 'cutting'];
const asName = (t) => (/^[a-z]/.test(t) ? t[0].toUpperCase() + t.slice(1) : t);
const MAX_QTY = 100; // the most of one item the server accepts
const SMALL_QTY = 20; // a number not right before its item is a quantity only up to this
const MIN_AMOUNT = 50; // a smaller number is money only when a payment word, method or currency is said
const CURRENCY = /₹|\brs\b|\brupees?\b|\binr\b/i;
// Words that may sit between a measurement field and its number: "chest is 34", "लंबाई की 15", "waist inch 30"
const MEASURE_GLUE = new Set(['inch', 'inches', 'in', 'cm', 'is', 'ka', 'ki', 'ke', 'ku', 'का', 'की', 'के', 'కి', 'size']);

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
  'வுக்கு', 'க்கு', 'வோட', 'வின்', 'கிட்ட', 'டம்', 'जी', 'ji', 'garu'];
const MATCH = 0.85; // how alike two names must sound, 0 to 1
export const SURE = 0.95; // below this the draft shows what was heard, so staff can check

const nameForms = (t) => [t, ...NAME_ENDINGS.filter((e) => t.length > e.length + 1 && t.endsWith(e)).map((e) => t.slice(0, -e.length))];

// A new customer's name without a case ending ("రమ్యకి" -> "రమ్య", "சுனிதாவுக்கு" -> "சுனிதா"). The short
// Telugu endings ది, ను, ని are left alone here: they end real names too (రజని, భాను).
const NEW_NAME_ENDINGS = NAME_ENDINGS.filter((e) => !['ది', 'ను', 'ని'].includes(e)).sort((a, b) => b.length - a.length);
function bareName(t) {
  const e = NEW_NAME_ENDINGS.find((x) => t.endsWith(x) && canon(t.slice(0, -x.length)).length >= 2);
  return e ? t.slice(0, -e.length) : t;
}

export function matchCustomer(tokens, customers, skip) {
  const scored = [];
  for (const c of customers) {
    const parts = c.name.split(/\s+/);
    const first = canon(parts[0]);
    const full = canon(c.name);
    let best = 0, at = -1;
    tokens.forEach((t, i) => {
      if (skip.has(i)) return;
      if (isNum(t)) {
        if (t.length === 10 && c.phone.replace(/\D/g, '').endsWith(t)) { best = 1.2; at = i; }
        return;
      }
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

function findItems(tokens, services, used) {
  const all = [];
  for (const s of services) for (const hit of findKw(tokens, prepare(s.keywords))) all.push({ s, hit });
  all.sort((a, b) => a.hit.i - b.hit.i || b.hit.n - a.hit.n);
  const found = [];
  for (const x of all) {
    if ([...Array(x.hit.n).keys()].some((k) => used.has(x.hit.i + k))) continue;
    mark(used, x.hit);
    found.push(x);
  }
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
      const j = countAfter(x);
      if (j >= 0) { x.qty = Number(tokens[j]); used.add(j); }
    }
    return mergeItems(found);
  }
  const itemAt = new Set(found.map((x) => x.hit.i));
  for (const x of found) {
    const { hit } = x;
    // A number just before the item is its quantity: "two blouses", "రెండు బ్లౌజులు". One or two words
    // further back it has to be small, so a price or an amount is never taken for a quantity.
    for (let j = hit.i - 1; j >= Math.max(0, hit.i - 3); j--) {
      if (used.has(j)) break;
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
  return mergeItems(found);
}

function mergeItems(found) {
  const items = new Map();
  for (const { s, hit, qty } of found) {
    const prev = items.get(s.id);
    items.set(s.id, {
      serviceId: s.id, key: s.key, kind: s.kind, price: s.price, qty: (prev?.qty ?? 0) + (qty ?? 1),
      at: prev?.at ?? hit.i, said: Boolean(prev?.said || qty),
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

export function parse(raw, { customers, services, today }) {
  const tokens = applyCorrections(groupNumbers(unglue(joinPhone(tokenize(raw)))));
  const used = new Set();
  const hits = (k) => findKw(tokens, K[k]);
  const has = (k) => hits(k).length > 0;
  const draft = { intent: 'unknown', text: String(raw ?? '').trim(), missing: [] };
  if (!tokens.length) return draft;

  // Words that are clearly keywords are never read as a customer's name.
  const keywordTokens = new Set();
  for (const k of Object.keys(K)) for (const h of hits(k)) mark(keywordTokens, h);
  for (const s of services) for (const h of findKw(tokens, prepare(s.keywords))) mark(keywordTokens, h);

  const orderHit = hits('order')[0];
  if (orderHit) {
    const id = numberNear(tokens, orderHit, used, 2, 0);
    if (id !== null) draft.orderId = id;
  }
  const dueDate = findDate(tokens, today, used);
  for (const i of used) keywordTokens.add(i);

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

  const statusHit = STATUS_ORDER.map((s) => ({ s, h: hits(s)[0] })).filter((x) => x.h).sort((a, b) => a.h.i - b.h.i)[0];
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
  const isQuestion = /\?/.test(String(raw)) || has('question') || startsQuestion || asksOwed || asksCollection;

  // ---- questions read data and change nothing
  if (isQuestion) {
    draft.intent = 'question';
    // "pending on Friday" with no name asks what is due that day
    if ((has('owe') || owePhrase) && !named && dueDate) draft.question = { kind: 'due', date: dueDate };
    else if (has('owe') || owePhrase) draft.question = { kind: 'owe' };
    else if (has('collection') && statusHit?.s !== 'ready') draft.question = { kind: 'today' };
    else if (statusHit?.s === 'ready') draft.question = { kind: 'ready' };
    else if (dueDate) draft.question = { kind: 'due', date: dueDate };
    else draft.question = { kind: 'summary' };
    if (draft.question.kind === 'owe' && !draft.customer) draft.missing.push('customer');
    return draft;
  }

  // ---- measurements: two or more fields with numbers, or one field changed ("Meena blouse length 15")
  const values = {};
  const unit = has('cm') ? 'cm' : 'in';
  const measureUsed = new Set(used); // kept apart until we know a single field is not a measurement
  // Each number belongs to the field word just before it (a unit or a small joining word may sit between).
  // With any other word in between it is left out, rather than given to the wrong field.
  const fieldHits = MEASURE_FIELDS.flatMap((f) => hits(f).map((h) => ({ f, h })))
    .sort((a, b) => a.h.i - b.h.i || b.h.n - a.h.n);
  const taken = new Set();
  for (const { f, h } of fieldHits) {
    if ([...Array(h.n).keys()].some((k) => taken.has(h.i + k))) continue; // "கை நீளம்" is sleeve, not length
    mark(taken, h);
    let j = h.i + h.n;
    while (MEASURE_GLUE.has(tokens[j])) j++;
    let at = isNum(tokens[j]) && !measureUsed.has(j) ? j : -1;
    if (at < 0 && isNum(tokens[h.i - 1]) && !measureUsed.has(h.i - 1)) at = h.i - 1; // "34 chest"
    if (at < 0) continue;
    measureUsed.add(at);
    values[f] ??= Number(tokens[at]); // a field said twice keeps the first; "sorry" corrections are handled earlier
  }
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
    return draft;
  }
  // A number said with a field word ("sleeve 11") is never an amount or a quantity.
  for (const i of measureUsed) used.add(i);
  const advanceHit = hits('advance')[0];
  // A number right before an item is its count, not the advance: "five hundred advance two blouses".
  const itemStarts = new Set(services.flatMap((s) => findKw(tokens, prepare(s.keywords)).map((h) => h.i)));
  const advance = advanceHit ? numberNear(tokens, advanceHit, used, 3, 2, (j) => itemStarts.has(j + 1)) : null;
  const items = findItems(tokens, services, used);
  // The first number still free is the money said, if any.
  const amountAt = tokens.findIndex((t, i) => isNum(t) && !used.has(i) && Number(t) > 0 && !/^\d{10}$/.test(t));
  const amount = amountAt >= 0 ? Number(tokens[amountAt]) : null;
  const moneySaid = amount !== null && (paidWord || method || currency || amount >= MIN_AMOUNT);

  // ---- a garment handed over: "Meena ko blouse de diya", "Meena collected her blouse"
  if (items.length && has('handedOver') && !dueDate && advance === null && amount === null && !has('full')) {
    draft.intent = 'status';
    draft.status = 'delivered';
    if (!draft.customer && !draft.orderId) draft.missing.push('customer');
    return draft;
  }

  // ---- a stage change names a stage and no new date or money: "Lakshmi's two blouses are ready"
  if (statusHit && !dueDate && advance === null && !(paidWord && moneySaid)) {
    draft.intent = 'status';
    draft.status = statusHit.s;
    if (!draft.customer && !draft.orderId) draft.missing.push('customer');
    return draft;
  }

  // ---- money paid for something already ordered: "Meena gave one fifty for the pico". Payment wording
  // wins when the item has no count and no date, so it reads as an existing order, not a new one.
  const known = draft.customer || draft.orderId;
  const payForItem = items.length && paidWord && moneySaid && advance === null && !dueDate && known && !items.some((i) => i.said);

  // ---- a known customer and a garment, nothing else ("Fatima ka churidar", "Fatima churidar naap"): not
  // enough for a new order. Unknown lets the screen ask instead of saving a guess.
  if (items.length && named && items.every((i) => i.kind === 'garment' && !i.said) && !dueDate && advance === null
    && amount === null && !paidWord) {
    return draft;
  }

  // ---- a new order lists items
  if (items.length && !payForItem) {
    draft.intent = 'new_order';
    draft.items = items.map(({ at, said, ...rest }) => rest);
    draft.dueDate = dueDate;
    // "Meena paid 500 for 2 blouses": money paid with a new order is its advance.
    draft.advance = advance ?? (paidWord && moneySaid ? amount : null);
    if (!draft.customer && !draft.candidates.length) {
      // An unknown name at the start of the sentence becomes a new customer.
      // Fillers and respect words ("umm", "new customer", "Mrs", "అంటే") are skipped, not taken for the name.
      const free = (t, i) => !keywordTokens.has(i) && !isNum(t) && !used.has(i) && !FILLERS.has(t);
      const first = tokens.findIndex(free);
      const before = tokens.slice(0, Math.max(first, 0)).filter((t) => !FILLERS.has(t)).length;
      const name = first >= 0 ? bareName(tokens[first]) : '';
      if (first >= 0 && before <= 1 && canon(name).length >= 2) {
        const phone = tokens.find((t) => /^[6-9]\d{9}$/.test(t)) ?? '';
        draft.newCustomer = { name: asName(name), phone };
      } else draft.missing.push('customer');
    }
    return draft;
  }

  // ---- a payment names money: "Fatima paid 500 on UPI", "ఫాతిమా 500 కట్టారు"
  // A small number with no payment word ("Meena 2 bluzes") is not money.
  if (amount !== null && (paidWord || method || currency || (known && amount >= MIN_AMOUNT))) {
    draft.intent = 'payment';
    draft.amount = amount;
    draft.method = method ?? 'cash';
    if (!draft.customer && !draft.orderId) draft.missing.push('customer');
    return draft;
  }

  // ---- "Kavya paid 500 advance", with no items: the advance is a payment
  if (advance !== null && (paidWord || method || currency || known)) {
    draft.intent = 'payment';
    draft.amount = advance;
    draft.method = method ?? 'cash';
    if (!draft.customer && !draft.orderId) draft.missing.push('customer');
    return draft;
  }

  // ---- "Meena paid the full balance", "Meena paid the balance", "బాకీ కట్టేశారు": the server fills in what is still owed
  if ((has('full') || has('owe')) && (paidWord || method)) {
    draft.intent = 'payment';
    draft.amount = null;
    draft.fullBalance = true;
    draft.method = method ?? 'cash';
    if (!draft.customer && !draft.orderId) draft.missing.push('customer');
    return draft;
  }

  // ---- a day and nothing else to do with it is a question: "రేపు ఏ ఆర్డర్లు ఇవ్వాలి" (which orders tomorrow)
  if (dueDate) {
    draft.intent = 'question';
    draft.question = { kind: 'due', date: dueDate };
  }

  return draft;
}
