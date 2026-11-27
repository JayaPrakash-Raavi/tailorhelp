// One spoken sentence in, one draft out. The draft is never saved here: the counter
// checks it on screen first. Works the same for English, Hindi, Telugu, Tamil and mixes.
import { KEYWORDS, MEASURE_FIELDS } from './lexicon.js';
import { tokenize, groupNumbers, findKw, prepare, findDate, canon, similarity, isNum, mark } from './text.js';

const K = Object.fromEntries(Object.entries(KEYWORDS).map(([k, v]) => [k, prepare(v)]));
const STATUS_ORDER = ['cancelled', 'delivered', 'ready', 'stitching', 'cutting'];
const asName = (t) => (/^[a-z]/.test(t) ? t[0].toUpperCase() + t.slice(1) : t);

// The first number within `ahead` tokens after a hit, else within `behind` before it.
function numberNear(tokens, hit, used, ahead = 3, behind = 2) {
  const tryAt = (j) => {
    if (j < 0 || j >= tokens.length || used.has(j) || !isNum(tokens[j])) return null;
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
      if (parts.length > 1 && tokens[i + 1] && !skip.has(i + 1)) {
        const both = similarity(canon(t + tokens[i + 1]), full);
        if (both >= 0.85) s = Math.max(s, both + 0.1); // the full name beats a first name alone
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
  const items = new Map();
  for (const s of services) {
    for (const hit of findKw(tokens, prepare(s.keywords))) {
      if ([...Array(hit.n).keys()].some((k) => used.has(hit.i + k))) continue;
      mark(used, hit);
      // A small number just before the item is its quantity: "two blouses", "రెండు బ్లౌజులు".
      let qty = 1;
      for (let j = hit.i - 1; j >= Math.max(0, hit.i - 3); j--) {
        if (used.has(j)) break;
        if (isNum(tokens[j]) && Number.isInteger(Number(tokens[j])) && Number(tokens[j]) > 0 && Number(tokens[j]) <= 20) {
          qty = Number(tokens[j]); used.add(j); break;
        }
      }
      const prev = items.get(s.id);
      items.set(s.id, { serviceId: s.id, key: s.key, kind: s.kind, price: s.price, qty: (prev?.qty ?? 0) + qty, at: hit.i });
    }
  }
  return [...items.values()].sort((a, b) => a.at - b.at);
}

export function parse(raw, { customers, services, today }) {
  const tokens = groupNumbers(tokenize(raw));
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
  // A close but not exact match ("Kavitha" for Kavya): keep what was heard so the screen can ask.
  if (who.customer && who.best < SURE) draft.heardName = asName(tokens[who.at]);

  const isQuestion = /\?/.test(String(raw)) || has('question');
  const statusHit = STATUS_ORDER.map((s) => ({ s, h: hits(s)[0] })).filter((x) => x.h).sort((a, b) => a.h.i - b.h.i)[0];

  // ---- questions read data and change nothing
  if (isQuestion) {
    draft.intent = 'question';
    if (has('owe')) draft.question = { kind: 'owe' };
    else if (has('collection') && statusHit?.s !== 'ready') draft.question = { kind: 'today' };
    else if (statusHit?.s === 'ready') draft.question = { kind: 'ready' };
    else if (dueDate) draft.question = { kind: 'due', date: dueDate };
    else draft.question = { kind: 'summary' };
    if (draft.question.kind === 'owe' && !draft.customer) draft.missing.push('customer');
    return draft;
  }

  // ---- measurements: two or more fields with numbers
  const values = {};
  for (const f of MEASURE_FIELDS) {
    const h = hits(f)[0];
    if (!h) continue;
    const v = numberNear(tokens, h, used, 3, 1);
    if (v !== null) values[f] = v;
  }
  const garments = services.filter((s) => s.kind === 'garment');
  if (Object.keys(values).length >= 2) {
    draft.intent = 'measurement';
    draft.values = values;
    draft.unit = has('cm') ? 'cm' : 'in';
    draft.garment = garments.find((g) => findKw(tokens, prepare(g.keywords)).length)?.key ?? null;
    if (!draft.customer) draft.missing.push('customer');
    if (!draft.garment) draft.missing.push('garment');
    return draft;
  }

  const advanceHit = hits('advance')[0];
  const advance = advanceHit ? numberNear(tokens, advanceHit, used, 3, 2) : null;
  const items = findItems(tokens, services, used);

  // ---- a stage change names a stage and no new date or money: "Lakshmi's blouse is ready"
  if (statusHit && !dueDate && advance === null && (!items.length || items.every((i) => i.qty === 1))) {
    draft.intent = 'status';
    draft.status = statusHit.s;
    if (!draft.customer && !draft.orderId) draft.missing.push('customer');
    return draft;
  }

  // ---- a new order lists items
  if (items.length) {
    draft.intent = 'new_order';
    draft.items = items.map(({ at, ...rest }) => rest);
    draft.dueDate = dueDate;
    draft.advance = advance;
    if (!draft.customer && !draft.candidates.length) {
      // An unknown name at the start of the sentence becomes a new customer.
      const first = tokens.findIndex((t, i) => !keywordTokens.has(i) && !isNum(t) && !used.has(i));
      if (first >= 0 && first <= 1) {
        draft.newCustomer = { name: asName(tokens[first]), phone: '' };
      } else draft.missing.push('customer');
    }
    return draft;
  }

  // ---- a payment names money: "Fatima paid 500 on UPI", "ఫాతిమా 500 కట్టారు"
  const amountAt = tokens.findIndex((t, i) => isNum(t) && !used.has(i) && Number(t) > 0);
  const method = has('upi') ? 'upi' : has('card') ? 'card' : has('cash') ? 'cash' : null;
  if (amountAt >= 0 && (has('paid') || method || draft.customer || draft.orderId)) {
    draft.intent = 'payment';
    draft.amount = Number(tokens[amountAt]);
    draft.method = method ?? 'cash';
    if (!draft.customer && !draft.orderId) draft.missing.push('customer');
    return draft;
  }

  // ---- "Meena paid the full balance": the server fills in what is still owed
  if (has('full') && (has('paid') || method)) {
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
