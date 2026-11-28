// TailorHelp server: plain Node, no framework, no keys.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import * as db from './db.js';
import * as parser from './parser.js';
import { transcribe, rephrase, localSpeechSet, localAiSet } from './local-ai.js';
import { STATUSES, MEASURE_FIELDS } from './lexicon.js';
import { transcribeSarvam, sarvamSet } from './sarvam.js';

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(import.meta.dirname, '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json' };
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
  collectedToday: db.paymentsOn(db.localToday()),
  features: { localSpeech: localSpeechSet(), localAi: localAiSet(), sarvam: sarvamSet() },
});

const today = (body) => (realDate(body?.today) ? body.today : db.localToday());

async function understand(body) {
  const text = String(body?.text ?? '').slice(0, 500);
  const ctx = { customers: db.listCustomers(), services: db.listServices(), today: today(body) };
  // With a card open, a short sentence like "advance 500" or "Friday" changes just that field.
  const current = body?.current && typeof body.current === 'object' && !Array.isArray(body.current) ? body.current : null;
  const amended = current && typeof parser.amend === 'function' ? parser.amend(text, current, ctx) : null;
  if (amended) return { draft: withBalance(amended.draft), changed: amended.changed };
  let draft = parser.parse(text, ctx);
  if (draft.intent === 'unknown' && localAiSet()) {
    const plain = await rephrase(text);
    if (plain) {
      const second = parser.parse(plain, ctx);
      if (second.intent !== 'unknown') draft = { ...second, text, via: 'local-ai', rephrased: plain };
    }
  }
  if (draft.intent === 'question') draft.answer = answer(draft, ctx.today);
  return { draft: withBalance(draft) };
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
    const due = open.filter((o) => o.dueDate === q.date);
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
  return { key: 'rSummary', params: { n: open.length }, orderIds: open.map((o) => o.id) };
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
    if (missing.length) throw new Problem(400, 'missing', { fields: missing });
    const total = items.reduce((s, it) => s + it.qty * it.price, 0);
    if (advance > total) throw new Problem(409, 'overpaid', { balance: total });
    return db.tx(() => {
      const customerId = customerIdFor(d, customer);
      const name = customer ? customer.name : String(d.newCustomer.name).trim();
      const id = db.createOrder({ customerId, items, dueDate: d.dueDate || null, spoken, today: day });
      if (advance > 0) db.addPayment(id, advance, 'cash', day);
      db.log('order.create', { id, customerId, items, advance, spoken });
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
      db.log('payment.add', { orderId: order.id, amount, method, paymentId });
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
      db.log('payment.undo', p);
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
    if (missing.length) throw new Problem(400, 'missing', { fields: [...new Set(missing)] });
    const total = items.reduce((s, it) => s + it.qty * it.price, 0);
    if (total < order.paid) throw new Problem(409, 'below_paid', { paid: order.paid, id: order.id });
    return db.tx(() => {
      const customerId = customerIdFor(d, customer);
      db.updateOrder(order.id, { customerId, dueDate: d.dueDate || null, items });
      db.log('order.edit', { orderId: order.id, before: { customerId: order.customerId, items: order.items, dueDate: order.dueDate }, after: { customerId, items, dueDate: d.dueDate || null } });
      return { key: 'rEdited', params: { id: order.id } };
    });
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
      db.log('order.status', { orderId: order.id, from: order.status, to: d.status });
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
      db.log('order.undo', { orderId: order.id, spoken: order.spoken });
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
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 404, { error: 'not_found' });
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
  'POST /api/parse': async (req) => understand(await json(req)),
  'POST /api/commit': async (req) => ({ reply: commit(await json(req)), ...state() }),
  'POST /api/reset': async (req) => { await json(req); db.seed(); return state(); },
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
    send(res, 200, await route(req, url));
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
  console.log(`  local AI (Ollama):      ${localAiSet() ? 'on' : 'not set, rules only'}`);
  console.log(`  Sarvam speech (cloud):  ${sarvamSet() ? `on (${process.env.SARVAM_MODEL || 'saaras:v3'})` : 'not set'}`);
});
