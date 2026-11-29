// TailorHelp server: plain Node, no framework, no dependencies.
import http from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { rmSync } from 'node:fs';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import * as db from './db.js';
import * as parser from './parser.js';
import { mergeVoiceBill, parseVoicePricing } from './voice-bill.js';
import { refineVoiceBill, aiRefinerAvailable, getAiRefinerConfig } from './ai-refiner.js';
import { transcribe, rephrase, pickQuestion, questionFrom, localSpeechSet, localAiSet, aiProvider } from './local-ai.js';
import { STATUSES, MEASURE_FIELDS } from './lexicon.js';
import { transcribeSarvam, synthesizeSarvam, sarvamSet } from './sarvam.js';
import { canon } from './text.js';

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(import.meta.dirname, '..', 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp',
};
const PHOTO_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
// A real calendar day, not just the right shape: 2026-02-30 is refused.
const realDate = (v) => {
  if (typeof v !== 'string' || !ISO_DATE.test(v)) return false;
  const d = new Date(`${v}T00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
};
const MAX_QTY = 100;

class Problem extends Error {
  constructor(status, code, extra = {}) { super(code); this.status = status; this.code = code; this.extra = extra; }
}

const state = () => ({
  services: db.listServices().map(({ keywords, ...s }) => s),
  customers: db.listCustomers(),
  orders: db.listOrders(),
  measurements: db.latestMeasurements(),
  payments: db.listPayments(),
  tailors: db.listTailors(),
  owner: { pinSet: Boolean(db.getSetting('owner_pin')) },
  collectedToday: db.paymentsOn(db.localToday()),
  features: { localSpeech: localSpeechSet(), localAi: localAiSet(), sarvam: sarvamSet(), sarvamTTS: sarvamSet(), aiRefiner: aiRefinerAvailable() },
});

// The phone's own date is "today", so a phone a few hours ahead of the shop computer still agrees
// with its own screen. It is believed only within a day of the server's clock: otherwise a request
// could claim an old date to undo an old payment or order, or book money on a past day.
const today = (body) => {
  const server = db.localToday();
  const said = body?.today;
  if (!realDate(said)) return server;
  return Math.abs(Date.parse(`${said}T00:00:00Z`) - Date.parse(`${server}T00:00:00Z`)) <= 864e5 ? said : server;
};

async function understand(body) {
  const text = String(body?.text ?? '').slice(0, 500);
  const ctx = { customers: db.listCustomers(), services: db.listServices(), tailors: db.listTailors().map(({ id, name }) => ({ id, name })), today: today(body) };
  // With a card open, a short sentence like "advance 500" or "Friday" changes just that field.
  const current = body?.current && typeof body.current === 'object' && !Array.isArray(body.current) ? body.current : null;
  const amended = current ? parser.amend(text, current, ctx) : null;
  if (amended) return { draft: withTailor(withBalance(amended.draft), ctx), changed: amended.changed };
  let draft = parser.parse(text, ctx);
  // A sentence the rules could not read, or read with gaps (no customer, no items, numbers left over),
  // gets a second try: the model rewrites it as one plain command and the rules read that. Its reading
  // is kept only when it fills more of the card, so the model can never make a good card worse.
  if (gaps(draft) > 0 && localAiSet()) {
    const plain = await rephrase(text, ctx.services.map((s) => s.name_en.replace(/ stitching/i, '').toLowerCase()));
    const second = plain ? parser.parse(plain, ctx) : null;
    if (second && gaps(second) < gaps(draft) && (draft.intent === 'unknown' || second.intent === draft.intent)) {
      // A phone number the rules heard is kept even if the rewrite dropped it
      if (second.newCustomer && !second.newCustomer.phone && draft.newCustomer?.phone) second.newCustomer.phone = draft.newCustomer.phone;
      draft = { ...second, text, via: 'local-ai', rephrased: plain };
    }
  }
  if (draft.intent === 'question' && draft.question?.kind === 'unsure' && localAiSet()) draft = await askModel(text, draft, ctx);
  if (draft.intent === 'question') draft.answer = answer(draft, ctx.today);
  if (draft.answer && draft.via === 'local-ai') draft.answer.readAs = draft.rephrased; // shown, so a wrong guess is seen
  return { draft: withTailor(withRepeat(withBalance(draft)), ctx) };
}

// How much of a card the rules could not fill: 0 is a complete card (or one the model cannot help with,
// such as a question or a stage change), Infinity is a sentence not understood at all.
function gaps(d) {
  if (d.intent === 'unknown') return Infinity;
  if (!['new_order', 'payment', 'measurement'].includes(d.intent)) return 0;
  return (d.missing?.length ?? 0) + (d.unused?.length ?? 0);
}

// A question the rules could not place: the local model picks which of the shop's questions it is,
// and the rules read that pick as a plain question. Anything odd keeps the rules' "not sure".
async function askModel(text, draft, ctx) {
  const pick = await pickQuestion(text, ctx.services.map((s) => s.key));
  if (!pick) return draft;
  // The rules' own reading of names, periods and garments beats the model's; the model only fills gaps.
  const heard = draft.question;
  const plain = questionFrom({
    ...pick,
    name: draft.customer?.name || String(pick.name ?? '').trim(),
    period: heard.period ?? (['money', 'today'].includes(pick.kind) ? 'today' : 'all'),
    garment: heard.serviceKey ?? pick.garment,
  });
  if (!plain) return draft;
  const second = parser.parse(plain, ctx);
  if (second.intent !== 'question' || second.question?.kind === 'unsure') return draft;
  return { ...second, text, via: 'local-ai', rephrased: plain };
}

// "Same as last time": the items of the customer's last order that was not cancelled, at today's prices.
function withRepeat(draft) {
  if (!draft?.repeat || draft.intent !== 'new_order' || !draft.customer?.id) return draft;
  const last = db.listOrders().filter((o) => o.customerId === draft.customer.id && o.status !== 'cancelled').sort((a, b) => b.id - a.id)[0];
  const missing = (draft.missing ?? []).filter((m) => m !== 'items');
  if (!last) return { ...draft, missing: [...missing, 'items'] };
  const services = db.listServices();
  const items = last.items.map((it) => {
    const s = services.find((x) => x.id === it.serviceId);
    return { serviceId: it.serviceId, key: it.key, kind: s?.kind, qty: it.qty, price: s?.price ?? it.price };
  });
  return { ...draft, items, repeatOf: last.id, missing };
}

// A tailor named in the sentence becomes the tailor's id on the card.
function withTailor(draft, ctx) {
  if (!draft?.tailorName || draft.tailorId) return draft;
  const t = ctx.tailors.find((x) => x.name.toLowerCase() === String(draft.tailorName).toLowerCase());
  return t ? { ...draft, tailorId: t.id } : draft;
}

// "Paid the full balance": the amount is what the order a save would pick still owes,
// the given order, else the customer's first order that owes.
function withBalance(draft) {
  if (!draft?.fullBalance || draft.amount) return draft;
  const owing = owingOrders().filter((o) => (draft.orderId ? o.id === draft.orderId : o.customerId === draft.customer?.id));
  if (owing[0]) draft.amount = owing[0].balance;
  else if ((draft.customer || draft.orderId) && Array.isArray(draft.missing)) draft.missing.push('amount');
  return draft;
}

// Orders with money still to come: open ones first, then delivered ones handed over unpaid.
const owingOrders = () => {
  const all = db.listOrders().filter((o) => o.status !== 'cancelled' && o.balance > 0);
  return [...all.filter((o) => o.status !== 'delivered'), ...all.filter((o) => o.status === 'delivered')];
};

function answer(draft, day) {
  const orders = db.listOrders();
  const open = orders.filter((o) => !['delivered', 'cancelled'].includes(o.status));
  const q = draft.question;
  if (q.kind === 'due') {
    const due = open.filter((o) => o.dueDate === q.date && o.status !== 'ready'); // ready ones are "ready to collect", as on Home
    return { key: due.length ? 'rDue' : 'rDueNone', params: { n: due.length, date: q.date }, orderIds: due.map((o) => o.id) };
  }
  if (q.kind === 'ready') {
    const ready = open.filter((o) => o.status === 'ready');
    return { key: 'rReady', params: { n: ready.length }, orderIds: ready.map((o) => o.id) };
  }
  if (q.kind === 'today') return { key: 'rToday', params: { amount: db.paymentsOn(day) }, orderIds: [] };
  if (q.kind === 'owe' && draft.customer) {
    const mine = owingOrders().filter((o) => o.customerId === draft.customer.id);
    return { key: 'rOwe', params: { name: draft.customer.name, amount: mine.reduce((s, o) => s + o.balance, 0) }, orderIds: mine.map((o) => o.id) };
  }
  if (q.kind === 'owers') {
    const owing = owingOrders().sort((a, b) => b.balance - a.balance);
    const n = new Set(owing.map((o) => o.customerId)).size;
    return { key: n === 1 ? 'rOwers1' : 'rOwers', params: { n, amount: owing.reduce((s, o) => s + o.balance, 0) }, orderIds: owing.map((o) => o.id) };
  }
  if (q.kind === 'owe') return { key: 'whichOne', params: {}, orderIds: [] };
  const more = moreAnswers(draft, q, day, orders, open);
  if (more) return more;
  return { key: 'rSummary', params: { n: open.length }, orderIds: open.map((o) => o.id) };
}

// The first day of a period, counted back from `day`: this week starts on Monday, this month on the 1st.
function periodStart(period, day) {
  const d = new Date(`${day}T00:00Z`);
  if (period === 'yesterday') return new Date(d.getTime() - 864e5).toISOString().slice(0, 10);
  if (period === 'week') return new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10);
  if (period === 'month') return `${day.slice(0, 8)}01`;
  if (period === 'all') return '0000-01-01';
  return day;
}

// The Ask panel's questions. Every number is worked out here from the shop's own data.
function moreAnswers(draft, q, day, orders, open) {
  const ids = (list) => list.map((o) => o.id);
  const from = periodStart(q.period ?? 'today', day);
  const to = q.period === 'yesterday' ? from : day;
  const inPeriod = (date) => date >= from && date <= to;

  if (q.kind === 'money') {
    const pays = db.paymentsBetween(from, to);
    const sum = (m) => pays.filter((p) => !m || p.method === m).reduce((s, p) => s + p.amount, 0);
    return { key: 'rMoney', params: { amount: sum(), period: q.period ?? 'today', cash: sum('cash'), upi: sum('upi'), card: sum('card'), n: pays.length }, orderIds: [] };
  }
  if (q.kind === 'garmentCount') {
    if (!q.serviceKey) return { key: 'askWhich', params: { what: 'garment' }, orderIds: [] };
    const taken = orders.filter((o) => o.status !== 'cancelled' && inPeriod(o.createdOn) && o.items.some((i) => i.key === q.serviceKey));
    const n = taken.reduce((s, o) => s + o.items.filter((i) => i.key === q.serviceKey).reduce((a, i) => a + i.qty, 0), 0);
    return { key: 'rGarmentCount', params: { n, orders: taken.length, key: q.serviceKey, period: q.period ?? 'month' }, orderIds: ids(taken) };
  }
  if (q.kind === 'tailorLoad') {
    const tailors = db.listTailors();
    const rows = tailors.map((t) => ({ label: t.name, value: t.open, tailorId: t.id })).sort((a, b) => b.value - a.value);
    const unassigned = open.filter((o) => !o.tailorId).length;
    if (unassigned) rows.push({ label: '', value: unassigned, tailorId: null });
    return { key: 'rTailorLoad', params: { n: tailors.length }, orderIds: [], rows };
  }
  if (q.kind === 'history') {
    if (!draft.customer) return { key: 'askWhich', params: { what: 'customer' }, orderIds: [] };
    const mine = orders.filter((o) => o.customerId === draft.customer.id && o.status !== 'cancelled').sort((a, b) => b.id - a.id);
    return { key: 'rHistory', params: { name: draft.customer.name, n: mine.length, total: mine.reduce((s, o) => s + o.total, 0) }, orderIds: ids(mine) };
  }
  if (q.kind === 'notPicked') {
    const ready = open.filter((o) => o.status === 'ready').sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
    return { key: 'rNotPicked', params: { n: ready.length }, orderIds: ids(ready) };
  }
  if (q.kind === 'topCustomers') {
    const byCustomer = new Map();
    for (const o of orders) {
      if (o.status === 'cancelled' || !inPeriod(o.createdOn)) continue;
      const c = byCustomer.get(o.customerId) ?? { label: o.customer, value: 0, customerId: o.customerId };
      c.value += o.total;
      byCustomer.set(o.customerId, c);
    }
    const rows = [...byCustomer.values()].sort((a, b) => b.value - a.value).slice(0, 5);
    return { key: 'rTopCustomers', params: { n: rows.length, period: q.period ?? 'all' }, orderIds: [], rows };
  }
  if (q.kind === 'late') {
    const late = open.filter((o) => o.status !== 'ready' && o.dueDate && o.dueDate < day);
    return { key: 'rLate', params: { n: late.length }, orderIds: ids(late) };
  }
  if (q.kind === 'trials') {
    const date = q.date || day;
    const trials = open.filter((o) => o.trialDate === date);
    return { key: 'rTrials', params: { n: trials.length, date }, orderIds: ids(trials) };
  }
  if (q.kind === 'orderStatus') {
    const o = orders.find((x) => x.id === int(q.orderId ?? draft.orderId))
      ?? (draft.customer ? open.filter((x) => x.customerId === draft.customer.id).sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))[0] : undefined);
    if (!o) return { key: 'rNoOrder', params: { id: int(q.orderId ?? draft.orderId) || '' }, orderIds: [] };
    const late = !['ready', 'delivered', 'cancelled'].includes(o.status) && Boolean(o.dueDate) && o.dueDate < day;
    return { key: 'rOrderStatus', params: { id: o.id, name: o.customer, status: o.status, due: o.dueDate || '', balance: o.balance, late }, orderIds: [o.id] };
  }
  if (q.kind === 'inProgress') return { key: 'rInProgress', params: { n: open.length }, orderIds: ids(open) };
  if (q.kind === 'unsure') return { key: 'rNotSure', params: {}, orderIds: [] };
  return null;
}

const int = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : NaN);

function customerFor(d, missing) {
  if (d.customer?.id) {
    const c = db.listCustomers().find((x) => x.id === int(d.customer.id));
    if (c) return c;
  }
  if (String(d.newCustomer?.name ?? '').trim()) return null; // created inside the transaction
  missing.push('customer');
  return undefined;
}

function orderFor(d, customer, missing, { active }) {
  const orders = db.listOrders();
  if (d.orderId) {
    const o = orders.find((x) => x.id === int(d.orderId));
    if (o) return o;
    missing.push('order');
    return undefined;
  }
  const mine = orders.filter((o) => customer && o.customerId === customer.id && !['delivered', 'cancelled'].includes(o.status));
  // A payment can also settle an order already handed over unpaid.
  const pick = active === 'balance'
    ? mine.find((o) => o.balance > 0) ?? owingOrders().find((o) => customer && o.customerId === customer.id) ?? mine[0]
    : mine[0];
  if (!pick) missing.push('order');
  return pick;
}

const MAX_MONEY = 1e7;
const money = (v) => { const n = int(v); return n >= 0 && n < MAX_MONEY ? n : NaN; };
const CLOSED = ['delivered', 'cancelled'];

// The items of an order draft, checked against the price list. Any bad row refuses the lot.
function itemsFrom(d, missing) {
  const services = db.listServices();
  const items = (Array.isArray(d.items) ? d.items : []).map((it) => {
    const s = services.find((x) => x.id === int(it?.serviceId));
    const qty = int(it?.qty);
    const price = it?.price === undefined || it?.price === null || it?.price === '' ? s?.price : money(it.price);
    return s && qty > 0 && qty <= MAX_QTY && Number.isFinite(price) ? { serviceId: s.id, qty, price } : null;
  }).filter(Boolean);
  if (!items.length || items.length !== (d.items ?? []).length) missing.push('items');
  return items;
}

// Discount ("give 50 less" or "650 final"), trial date and tailor on an order draft.
function extrasFrom(d, items, missing, order = null) {
  const itemsTotal = items.reduce((s, it) => s + it.qty * it.price, 0);
  let discount = 0;
  if (d.finalPrice !== undefined && d.finalPrice !== null && d.finalPrice !== '') {
    const final = money(d.finalPrice);
    discount = Number.isFinite(final) ? itemsTotal - final : NaN;
  } else if (d.discount) discount = money(d.discount);
  if (!(discount >= 0 && discount <= itemsTotal)) missing.push('discount');
  if (d.trialDate && !realDate(d.trialDate)) missing.push('trial');
  const tailors = db.listTailors();
  let tailorId = order ? order.tailorId : null;
  if (d.tailorId !== undefined) tailorId = d.tailorId === null || d.tailorId === '' ? null : tailors.find((t) => t.id === int(d.tailorId))?.id ?? NaN;
  else if (d.tailorName) tailorId = tailors.find((t) => t.name.toLowerCase() === String(d.tailorName).toLowerCase())?.id ?? tailorId;
  if (Number.isNaN(tailorId)) missing.push('tailor');
  return { discount: Number.isFinite(discount) ? discount : 0, trialDate: d.trialDate || null, tailorId: Number.isNaN(tailorId) ? null : tailorId };
}

// PINs are kept as a salted scrypt hash, never as digits.
function hashPin(pin) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(pin, salt, 32).toString('hex')}`;
}
function pinMatches(pin) {
  const stored = db.getSetting('owner_pin');
  if (!stored) return true;
  const [salt, hash] = stored.split(':');
  const got = scryptSync(String(pin ?? ''), salt, 32);
  return timingSafeEqual(got, Buffer.from(hash, 'hex'));
}
const OWNER_ONLY = new Set(['set_price', 'edit_order', 'remove_photo', 'set_pin', 'clear_pin']);
// Five wrong PINs in a row lock PIN checks for a minute, so a 4-digit PIN cannot simply be guessed.
const PIN_TRIES = 5;
const PIN_LOCK_MS = 60_000;
const pinGuard = { wrong: 0, until: 0 };
function requireOwner(req) {
  if (!db.getSetting('owner_pin')) return;
  const wait = pinGuard.until - Date.now();
  if (wait > 0) throw new Problem(429, 'pin_locked', { seconds: Math.ceil(wait / 1000) });
  if (pinMatches(req.headers['x-owner-pin'])) { pinGuard.wrong = 0; return; }
  if (req.headers['x-owner-pin'] !== undefined && ++pinGuard.wrong >= PIN_TRIES) {
    pinGuard.wrong = 0;
    pinGuard.until = Date.now() + PIN_LOCK_MS;
  }
  throw new Problem(403, 'pin_needed');
}

// Inside a transaction: the existing customer, or the new one created now.
const customerIdFor = (d, customer) => (customer ? customer.id
  : db.createCustomer(String(d.newCustomer.name).trim().slice(0, 80), String(d.newCustomer.phone ?? '').replace(/[^\d+ ]/g, '').slice(0, 15)));

function commit(body) {
  const d = body.draft && typeof body.draft === 'object' ? body.draft : {};
  const day = today(body);
  const missing = [];
  const spoken = String(d.text ?? '').slice(0, 500);

  if (d.intent === 'new_order') {
    const customer = customerFor(d, missing);
    const items = itemsFrom(d, missing);
    const advance = d.advance ? money(d.advance) : 0;
    if (!Number.isFinite(advance)) missing.push('advance');
    if (d.dueDate && !realDate(d.dueDate)) missing.push('due');
    const extras = extrasFrom(d, items, missing);
    if (missing.length) throw new Problem(400, 'missing', { fields: [...new Set(missing)] });
    const total = items.reduce((s, it) => s + it.qty * it.price, 0) - extras.discount;
    if (advance > total) throw new Problem(409, 'overpaid', { balance: total });
    return db.tx(() => {
      const customerId = customerIdFor(d, customer);
      const name = customer ? customer.name : String(d.newCustomer.name).trim();
      const id = db.createOrder({ customerId, items, dueDate: d.dueDate || null, spoken, today: day });
      db.setOrderExtras(id, extras);
      if (extras.tailorId) db.setTailor(id, extras.tailorId);
      if (advance > 0) db.addPayment(id, advance, 'cash', day);
      db.log('order.create', { id, customerId, items, advance, spoken, ...extras }, id);
      return { key: 'rOrder', params: { id, name, date: d.dueDate || '' } };
    });
  }

  if (d.intent === 'measurement') {
    const customer = customerFor(d, missing);
    const garments = db.listServices().filter((s) => s.kind === 'garment').map((s) => s.key);
    if (!garments.includes(d.garment)) missing.push('garment');
    const given = MEASURE_FIELDS.filter((f) => d.values?.[f] !== undefined && d.values[f] !== null && d.values[f] !== '');
    const values = Object.fromEntries(given.map((f) => [f, Number(d.values[f])]));
    // A value out of range is refused, not dropped, so a misheard number is never saved quietly.
    if (!given.length || given.some((f) => !(values[f] > 0 && values[f] < 200))) missing.push('values');
    if (!customer) missing.push('customer');
    if (missing.length) throw new Problem(400, 'missing', { fields: [...new Set(missing)] });
    return db.tx(() => {
      const version = db.addMeasurement({ customerId: customer.id, garment: d.garment, unit: d.unit === 'cm' ? 'cm' : 'in', values, today: day });
      db.log('measurement.add', { customerId: customer.id, garment: d.garment, values, version });
      return { key: 'rMeasure', params: { name: customer.name, version } };
    });
  }

  if (d.intent === 'payment') {
    const customer = d.orderId ? null : customerFor(d, missing);
    const order = orderFor(d, customer, missing, { active: 'balance' });
    const amount = money(d.amount);
    if (!(amount > 0)) missing.push('amount');
    const method = ['cash', 'upi', 'card'].includes(d.method) ? d.method : 'cash';
    if (missing.length) throw new Problem(400, 'missing', { fields: [...new Set(missing)] });
    if (order.status === 'cancelled') throw new Problem(409, 'order_closed', { id: order.id, status: order.status });
    if (amount > order.balance) throw new Problem(409, 'overpaid', { balance: order.balance, id: order.id });
    return db.tx(() => {
      const paymentId = db.addPayment(order.id, amount, method, day);
      db.log('payment.add', { orderId: order.id, amount, method, paymentId }, order.id);
      return { key: 'rPayment', params: { name: order.customer, amount, balance: order.balance - amount, id: order.id, paymentId } };
    });
  }

  // A payment taken by mistake: only today's can be taken back, so the day's cash still adds up.
  if (d.intent === 'undo_payment') {
    const p = db.listPayments().find((x) => x.id === int(d.paymentId));
    if (!p) throw new Problem(400, 'missing', { fields: ['amount'] });
    if (p.paidOn !== day) throw new Problem(409, 'too_old', { id: p.orderId });
    return db.tx(() => {
      db.deletePayment(p.id);
      db.log('payment.undo', p, p.orderId);
      return { key: 'rPaymentUndone', params: { amount: p.amount, name: p.customer, id: p.orderId } };
    });
  }

  // Fix a saved order: who it is for, its items and its due date. Money already paid stays.
  if (d.intent === 'edit_order') {
    const order = db.listOrders().find((o) => o.id === int(d.orderId));
    if (!order) throw new Problem(400, 'missing', { fields: ['order'] });
    if (order.status === 'cancelled') throw new Problem(409, 'order_closed', { id: order.id, status: order.status });
    const customer = customerFor(d, missing);
    const items = itemsFrom(d, missing);
    if (d.dueDate && !realDate(d.dueDate)) missing.push('due');
    const extras = extrasFrom(d, items, missing, order);
    if (missing.length) throw new Problem(400, 'missing', { fields: [...new Set(missing)] });
    const total = items.reduce((s, it) => s + it.qty * it.price, 0) - extras.discount;
    if (total < order.paid) throw new Problem(409, 'below_paid', { paid: order.paid, id: order.id });
    return db.tx(() => {
      const customerId = customerIdFor(d, customer);
      db.updateOrder(order.id, { customerId, dueDate: d.dueDate || null, items });
      db.setOrderExtras(order.id, extras);
      db.setTailor(order.id, extras.tailorId);
      db.log('order.edit', {
        orderId: order.id,
        before: { customerId: order.customerId, items: order.items, dueDate: order.dueDate, discount: order.discount, trialDate: order.trialDate },
        after: { customerId, items, dueDate: d.dueDate || null, ...extras },
      }, order.id);
      return { key: 'rEdited', params: { id: order.id } };
    });
  }

  if (d.intent === 'assign_tailor') {
    const order = db.listOrders().find((o) => o.id === int(d.orderId));
    if ((d.tailorId == null || d.tailorId === '') && d.tailorName) {
      d.tailorId = db.listTailors().find((t) => t.name.toLowerCase() === String(d.tailorName).toLowerCase())?.id ?? -1;
    }
    const tailor = d.tailorId == null || d.tailorId === '' ? null : db.listTailors().find((t) => t.id === int(d.tailorId));
    if (!order) missing.push('order');
    if (d.tailorId != null && d.tailorId !== '' && !tailor) missing.push('tailor');
    if (missing.length) throw new Problem(400, 'missing', { fields: missing });
    return db.tx(() => {
      db.setTailor(order.id, tailor?.id ?? null);
      db.log('order.tailor', { orderId: order.id, from: order.tailor, to: tailor?.name ?? null }, order.id);
      return { key: 'rTailor', params: { id: order.id, tailor: tailor?.name ?? '' } };
    });
  }

  if (d.intent === 'add_tailor') {
    const name = String(d.name ?? '').trim().slice(0, 40);
    if (!name) throw new Problem(400, 'missing', { fields: ['name'] });
    if (db.listTailors().some((t) => t.name.toLowerCase() === name.toLowerCase())) throw new Problem(409, 'tailor_exists', { name });
    return db.tx(() => {
      db.addTailor(name);
      db.log('tailor.add', { name });
      return { key: 'rTailorAdded', params: { name } };
    });
  }

  // The "ready" WhatsApp was sent for these orders today.
  if (d.intent === 'mark_notified') {
    const ids = new Set((Array.isArray(d.orderIds) ? d.orderIds : []).map(int));
    const orders = db.listOrders().filter((o) => ids.has(o.id));
    if (!orders.length) throw new Problem(400, 'missing', { fields: ['order'] });
    return db.tx(() => {
      for (const o of orders) { db.setNotified(o.id, day); db.log('order.notified', { orderId: o.id, status: o.status }, o.id); }
      return { key: 'rNotified', params: { n: orders.length } };
    });
  }

  if (d.intent === 'remove_photo') {
    const p = db.getPhoto(int(d.photoId));
    if (!p) throw new Problem(400, 'missing', { fields: ['photo'] });
    return db.tx(() => {
      db.deletePhoto(p.id);
      rmSync(path.join(db.photoDir, path.basename(p.file)), { force: true });
      db.log('order.photo', { orderId: p.orderId, removed: p.file }, p.orderId);
      return { key: 'rPhotoRemoved', params: { id: p.orderId } };
    });
  }

  // The owner PIN guards prices, order edits, photo removal, backups and the reset button.
  if (d.intent === 'set_pin') {
    const pin = String(d.pin ?? '');
    if (!/^\d{4,6}$/.test(pin)) throw new Problem(400, 'missing', { fields: ['pin'] });
    db.setSetting('owner_pin', hashPin(pin));
    db.log('owner.pin', { set: true });
    return { key: 'rPinSet', params: {} };
  }
  if (d.intent === 'clear_pin') {
    db.setSetting('owner_pin', null);
    db.log('owner.pin', { set: false });
    return { key: 'rPinCleared', params: {} };
  }

  // The owner changes a rate. Orders already taken keep the price they were taken at.
  if (d.intent === 'set_price') {
    const s = db.listServices().find((x) => x.id === int(d.serviceId));
    const price = money(d.price);
    if (!s) missing.push('items');
    if (!(price > 0)) missing.push('amount');
    if (missing.length) throw new Problem(400, 'missing', { fields: missing });
    return db.tx(() => {
      db.setPrice(s.id, price);
      db.log('price.set', { serviceId: s.id, from: s.price, to: price });
      return { key: 'rPrice', params: { name: s.name_en, key: s.key, price } };
    });
  }

  if (d.intent === 'status') {
    const customer = d.orderId ? null : customerFor(d, missing);
    const order = orderFor(d, customer, missing, { active: 'open' });
    if (!STATUSES.includes(d.status)) missing.push('status');
    if (missing.length) throw new Problem(400, 'missing', { fields: [...new Set(missing)] });
    // A delivered or cancelled order is reopened only by a deliberate tap on its panel, never by a stray sentence.
    if (CLOSED.includes(order.status) && order.status !== d.status && d.reopen !== true) {
      throw new Problem(409, 'order_closed', { id: order.id, status: order.status });
    }
    // Handing over clothes with money still due needs a second, deliberate yes, so the debt is not forgotten.
    if (d.status === 'delivered' && order.status !== 'delivered' && order.balance > 0 && d.allowOwed !== true) {
      throw new Problem(409, 'still_owed', { id: order.id, balance: order.balance });
    }
    return db.tx(() => {
      db.setStatus(order.id, d.status);
      db.log('order.status', { orderId: order.id, from: order.status, to: d.status }, order.id);
      return { key: 'rStatus', params: { id: order.id, status: d.status, name: order.customer, phone: order.phone } };
    });
  }

  // Undo right after saving: only an order taken today and not yet worked on can vanish.
  if (d.intent === 'undo_order') {
    const order = db.listOrders().find((o) => o.id === int(d.orderId));
    if (!order) throw new Problem(400, 'missing', { fields: ['order'] });
    if (order.createdOn !== day || order.status !== 'received') throw new Problem(409, 'order_closed', { id: order.id, status: order.status });
    return db.tx(() => {
      db.deleteOrder(order.id);
      db.log('order.undo', { orderId: order.id, spoken: order.spoken }, order.id);
      return { key: 'rUndone', params: { id: order.id } };
    });
  }

  throw new Problem(400, 'nothing_to_save');
}

// Reads a request body up to `limit` bytes. A body over the limit is read to the end and thrown
// away, so the client gets a clean 413 instead of a dropped connection; one far over the limit
// is cut off at once.
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit * 20) req.destroy();
      else if (size <= limit) chunks.push(c);
    });
    req.on('end', () => (size > limit ? reject(new Problem(413, 'too_large')) : resolve(Buffer.concat(chunks))));
    req.on('close', () => { if (!req.complete) reject(new Problem(413, 'too_large')); });
    req.on('error', reject);
  });
}

// Only application/json is accepted, so a page on another site cannot post here with a plain form
// or a "simple" fetch: the browser would have to ask first, and this server never says yes.
const json = async (req) => {
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) throw new Problem(415, 'json_only');
  let body;
  try { body = JSON.parse((await readBody(req, 1e6)).toString('utf8') || '{}'); } catch (e) {
    if (e instanceof Problem) throw e;
    throw new Problem(400, 'bad_json');
  }
  return body && typeof body === 'object' ? body : {};
};

const SECURITY = { 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' };

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SECURITY });
  res.end(JSON.stringify(body));
}

async function serveStatic(req, res) {
  const url = new URL(req.url, 'http://x');
  let rel;
  try { rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname); } catch { return send(res, 404, { error: 'not_found' }); }
  // Order photos live beside the database, not in public/.
  const photo = rel.startsWith('/photos/');
  const root = photo ? db.photoDir : PUBLIC;
  const file = path.normalize(path.join(root, photo ? rel.slice('/photos'.length) : rel));
  if (!file.startsWith(root + path.sep)) return send(res, 404, { error: 'not_found' });
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', ...SECURITY });
    res.end(body);
  } catch {
    send(res, 404, { error: 'not_found' });
  }
}

const routes = {
  'GET /api/state': () => state(),
  'GET /api/health': () => ({ ok: true, ...state().features }),
  'GET /api/voice-bills': () => ({ bills: db.listVoiceBills() }),
  'POST /api/tts': async (req) => {
    const body = await json(req);
    const text = String(body?.text ?? '').trim().slice(0, 500);
    const lang = String(body?.lang ?? 'te').toLowerCase();
    if (!text) return { audio: null };
    try {
      const audio = await synthesizeSarvam(text, lang);
      return { audio };
    } catch (e) {
      return { audio: null, error: e.message };
    }
  },
  'POST /api/voice-bills': async (req) => {
    const body = await json(req);
    const text = String(body?.text ?? '').trim().slice(0, 2500);
    if (!text) throw new Problem(400, 'nothing_to_save');
    const day = today(body);
    const ctx = { customers: db.listCustomers(), services: db.listServices(), today: day };
    // Stage 1 + Stage 2: AI refines noisy multilingual speech into clean lines, then converts to structured bill form (falls back smoothly to built-in rules)
    const parsed = await refineVoiceBill(text, ctx);

    const mode = body?.mode === 'update' ? 'update' : 'create';
    const targetId = Number(body?.billId);
    let existing = Number.isInteger(targetId) && targetId > 0 ? db.getVoiceBill(targetId) : null;
    if (mode !== 'update' && parsed.explicitUpdate && !existing && parsed.customerName) {
      const target = parsed.customerName.trim().toLowerCase();
      const targetCanon = canon(parsed.customerName).replace(/u$/, '');
      existing = db.listVoiceBills().find((b) => {
        const bName = b.customerName.trim().toLowerCase();
        return bName === target || canon(b.customerName).replace(/u$/, '') === targetCanon;
      });
    }

    // Check for existing bills with the same customer name or phone
    const cleanName = parsed.customerName ? parsed.customerName.trim().toLowerCase() : '';
    const cleanCanon = parsed.customerName ? canon(parsed.customerName).replace(/u$/, '') : '';
    const p10 = parsed.phone ? parsed.phone.replace(/\D/g, '').slice(-10) : '';
    const allBills = db.listVoiceBills();
    const matchingBills = allBills.filter((b) => {
      const bP10 = b.phone ? b.phone.replace(/\D/g, '').slice(-10) : '';
      if (p10 && p10.length === 10 && bP10 === p10) return true;
      if (cleanName && (b.customerName.trim().toLowerCase() === cleanName || canon(b.customerName).replace(/u$/, '') === cleanCanon)) return true;
      return false;
    });

    const confirmChoice = body?.confirmChoice; // 'update' | 'create'
    const targetBill = existing || matchingBills[0];

    // If matching bill exists and this is not an explicit update or explicit new order, ask user before duplicating!
    if (!confirmChoice && mode !== 'update' && !parsed.explicitUpdate && !parsed.isNewOrder && targetBill) {
      const custName = targetBill.customerName || parsed.customerName || 'Customer';
      return {
        needsConfirmation: true,
        action: 'ask_duplicate',
        customerName: custName,
        existingBillId: targetBill.id,
        parsed,
        prompt: {
          en: `${custName} already has an existing order (#${targetBill.id}). Would you like to update the existing order, or create a new order?`,
          te: `${custName} గారి ఆర్డర్ (#${targetBill.id}) ఇప్పటికే ఉంది. ఉన్న ఆర్డర్ మార్చమంటారా, లేదా కొత్త ఆర్డర్ తీసుకోవాలా?`,
          hi: `${custName} का ऑर्डर (#${targetBill.id}) पहले से मौजूद है। क्या आप मौजूदा ऑर्डर बदलना चाहते हैं या नया ऑर्डर बनाना चाहते हैं?`,
          ta: `${custName} இன் ஆர்டர் (#${targetBill.id}) ஏற்கனவே உள்ளது. இருக்கும் ஆர்டரை மாற்ற வேண்டுமா அல்லது புதிய ஆர்டர் எடுக்க வேண்டுமா?`,
        },
      };
    }

    const doUpdate = (mode === 'update' || parsed.explicitUpdate || confirmChoice === 'update') && targetBill;
    return db.tx(() => {
      if (doUpdate && targetBill) {
        const merged = mergeVoiceBill(targetBill, parsed);
        const customerId = db.syncVoiceCustomer(merged.customerName, merged.phone) ?? merged.customerId;
        // The merged summary is rebuilt by the rules, so it is no longer the model's wording.
        const bill = db.updateVoiceBill(targetBill.id, { ...merged, customerId, refinedBy: '' });
        return { action: 'updated', changedKeys: merged.changedKeys, bill, bills: db.listVoiceBills(), customers: db.listCustomers() };
      }
      const fallbackName = parsed.customerName || 'Walk-in Customer';
      const customerId = parsed.customerName ? (db.syncVoiceCustomer(fallbackName, parsed.phone) ?? parsed.customerId) : null;
      const bill = db.createVoiceBill({ ...parsed, customerId, customerName: fallbackName, spoken: parsed.text, refinedBy: parsed.aiProvider ?? '', today: day });
      return { action: 'created', changedKeys: (bill.fields ?? []).map((f) => f.key), bill, bills: db.listVoiceBills(), customers: db.listCustomers() };
    });
  },
  'POST /api/voice-bills/update': async (req) => {
    const body = await json(req);
    const id = int(body?.id);
    const existing = Number.isInteger(id) ? db.getVoiceBill(id) : null;
    if (!existing) throw new Problem(400, 'missing', { fields: ['order'] });
    const customerName = String(body.customerName ?? existing.customerName).trim().slice(0, 80) || existing.customerName;
    const phone = String(body.phone ?? '').replace(/[^\d+ ]/g, '').slice(0, 20);
    const fields = Array.isArray(body.fields)
      ? body.fields.map((f) => ({
          key: String(f?.key ?? '').trim().slice(0, 60) || String(f?.label ?? 'field').trim().toLowerCase().replace(/\s+/g, '_').slice(0, 60),
          label: String(f?.label ?? '').trim().slice(0, 60),
          value: String(f?.value ?? '').trim().slice(0, 80),
          unit: ['cm', 'in', ''].includes(f?.unit) ? f.unit : '',
          ...(f?.category ? { category: String(f.category).slice(0, 40) } : {}),
          ...(f?.subCategory ? { subCategory: String(f.subCategory).slice(0, 40) } : {}),
          ...(f?.isNote ? { isNote: true } : {}),
        })).filter((f) => f.label)
      : existing.fields;
    const items = Array.isArray(body.items) ? body.items : existing.items;
    const total = items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.price) || 0), 0);
    const dueDate = body.dueDate && realDate(body.dueDate) ? body.dueDate : (body.dueDate === null ? null : existing.dueDate);
    const advance = Number.isFinite(Number(body.advance)) ? Math.max(0, Math.round(Number(body.advance))) : existing.advance;
    return db.tx(() => {
      const customerId = db.syncVoiceCustomer(customerName, phone) ?? existing.customerId;
      const bill = db.updateVoiceBill(id, { customerId, customerName, phone, fields, items, dueDate, advance, total, spoken: existing.spoken });
      return { bill, bills: db.listVoiceBills(), customers: db.listCustomers() };
    });
  },
  'POST /api/voice-bills/delete': async (req) => {
    const body = await json(req);
    const id = int(body?.id);
    if (!Number.isInteger(id) || !db.getVoiceBill(id)) throw new Problem(400, 'missing', { fields: ['order'] });
    db.deleteVoiceBill(id);
    return { bills: db.listVoiceBills() };
  },
  'POST /api/voice-bills/pricing': async (req) => {
    const body = await json(req);
    const text = String(body?.text ?? '').trim().slice(0, 1000);
    const items = Array.isArray(body?.items) ? body.items : [];
    return parseVoicePricing(text, items);
  },
  'POST /api/parse': async (req) => understand(await json(req)),
  'POST /api/commit': async (req) => {
    const body = await json(req);
    if (OWNER_ONLY.has(body.draft?.intent)) requireOwner(req);
    return { reply: commit(body), ...state() };
  },
  'POST /api/reset': async (req) => { await json(req); requireOwner(req); db.seed(); return state(); },
  'GET /api/history': (req, url) => ({ events: db.orderHistory(int(url.searchParams.get('orderId'))) }),
  // A photo of the cloth or the design, taken at the counter. Kept next to the database, never sent anywhere.
  'POST /api/photo': async (req, url) => {
    const ext = PHOTO_TYPES[String(req.headers['content-type'] ?? '').split(';')[0].toLowerCase()];
    if (!ext) throw new Problem(415, 'image_only');
    const order = db.listOrders().find((o) => o.id === int(url.searchParams.get('orderId')));
    if (!order) throw new Problem(400, 'missing', { fields: ['order'] });
    const image = await readBody(req, 4e6);
    if (!image.length) throw new Problem(400, 'missing', { fields: ['photo'] });
    const file = `${order.id}-${Date.now()}-${randomBytes(4).toString('hex')}${ext}`;
    await writeFile(path.join(db.photoDir, file), image);
    db.tx(() => {
      db.addPhoto(order.id, file, db.localToday());
      db.log('order.photo', { orderId: order.id, added: file }, order.id);
    });
    return state();
  },
  'GET /api/backup': (req, url, res) => {
    requireOwner(req);
    const body = JSON.stringify({ app: 'TailorHelp', version: 1, savedAt: new Date().toISOString(), data: db.dump() });
    res.writeHead(200, {
      'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SECURITY,
      'content-disposition': `attachment; filename="tailorhelp-backup-${db.localToday()}.json"`,
    });
    res.end(body);
  },
  // Puts a backup file back. Photos themselves are files beside the database and are not in the backup.
  'POST /api/restore': async (req) => {
    requireOwner(req);
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) throw new Problem(415, 'json_only');
    let backup;
    try { backup = JSON.parse((await readBody(req, 50e6)).toString('utf8')); } catch (e) {
      if (e instanceof Problem) throw e;
      throw new Problem(400, 'bad_json');
    }
    const data = backup?.data;
    if (backup?.app !== 'TailorHelp' || !data || !Array.isArray(data.services) || !data.services.length || !Array.isArray(data.customers) || !Array.isArray(data.orders)) throw new Problem(400, 'not_a_backup');
    try { db.tx(() => db.load(data)); } catch { throw new Problem(400, 'not_a_backup'); }
    db.prunePhotoFiles();
    db.log('backup.restore', { savedAt: backup.savedAt ?? null });
    return state();
  },
  'POST /api/transcribe': async (req, url) => {
    const type = req.headers['content-type'] ?? '';
    if (!/^audio\//i.test(type)) throw new Problem(415, 'audio_only');
    const audio = await readBody(req, 15e6);
    const lang = url.searchParams.get('lang');
    if (url.searchParams.get('engine') === 'sarvam') {
      const hints = [...db.listCustomers().map((c) => c.name), ...db.listServices().map((s) => s.name_en)];
      return { text: await transcribeSarvam(audio, type, lang, hints) };
    }
    return { text: await transcribe(audio, type, lang) };
  },
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    const route = routes[`${req.method} ${url.pathname}`];
    if (!route) return url.pathname.startsWith('/api/') ? send(res, 404, { error: 'not_found' }) : await serveStatic(req, res);
    // Another website open in the same browser must not be able to change the shop's data.
    if (req.method === 'POST' && req.headers['sec-fetch-site'] === 'cross-site') throw new Problem(403, 'cross_site');
    const out = await route(req, url, res);
    if (!res.headersSent) send(res, 200, out); // a download writes its own answer
  } catch (e) {
    // Only our own errors are shown as they are; anything else is logged and reported plainly.
    const known = e instanceof Problem || e.expose === true;
    if (!known) console.error(e);
    if (res.headersSent) return res.end();
    send(res, known ? e.status : 500, { error: known ? e.code : 'server_error', message: known ? e.message : undefined, ...(known ? e.extra : {}) });
  }
});

server.listen(PORT, () => {
  console.log(`TailorHelp is running on http://localhost:${PORT}`);
  console.log(`  local speech (Whisper): ${localSpeechSet() ? 'on' : 'not set, the browser does speech'}`);
  const counterAi = aiProvider();
  console.log(`  counter AI:             ${counterAi ? `on (${counterAi.kind}: ${counterAi.model})` : 'not set, rules only'}`);
  const refiner = getAiRefinerConfig();
  console.log(`  Sarvam speech (cloud):  ${sarvamSet() ? `on (${process.env.SARVAM_MODEL || 'saaras:v4'})` : 'not set'}`);
  console.log(`  AI speech refiner:      ${refiner ? `on (${refiner.kind}: ${refiner.model})` : 'not set, built-in rules'}`);
});
