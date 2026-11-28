// TailorHelp server: plain Node, no framework, no keys.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import * as db from './db.js';
import { parse } from './parser.js';
import { transcribe, rephrase, localSpeechSet, localAiSet } from './local-ai.js';
import { STATUSES, MEASURE_FIELDS } from './lexicon.js';
import { transcribeSarvam, sarvamSet } from './sarvam.js';

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(import.meta.dirname, '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json' };
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

class Problem extends Error {
  constructor(status, code, extra = {}) { super(code); this.status = status; this.code = code; this.extra = extra; }
}

const state = () => ({
  services: db.listServices().map(({ keywords, ...s }) => s),
  customers: db.listCustomers(),
  orders: db.listOrders(),
  measurements: db.latestMeasurements(),
  collectedToday: db.paymentsOn(db.localToday()),
  features: { localSpeech: localSpeechSet(), localAi: localAiSet(), sarvam: sarvamSet() },
});

const today = (body) => (ISO_DATE.test(body?.today ?? '') ? body.today : db.localToday());

// ---------------------------------------------------------------- understanding
async function understand(body) {
  const text = String(body.text ?? '').slice(0, 500);
  const ctx = { customers: db.listCustomers(), services: db.listServices(), today: today(body) };
  let draft = parse(text, ctx);
  if (draft.intent === 'unknown' && localAiSet()) {
    const plain = await rephrase(text);
    if (plain) {
      const second = parse(plain, ctx);
      if (second.intent !== 'unknown') draft = { ...second, text, via: 'local-ai', rephrased: plain };
    }
  }
  if (draft.intent === 'question') draft.answer = answer(draft, ctx.today);
  if (draft.fullBalance) {
    // The same order a save would pick: the given one, else the customer's first open order that still owes.
    const owing = db.listOrders().filter((o) => !['delivered', 'cancelled'].includes(o.status) && o.balance > 0
      && (draft.orderId ? o.id === draft.orderId : o.customerId === draft.customer?.id));
    if (owing[0]) draft.amount = owing[0].balance;
    else if (draft.customer || draft.orderId) draft.missing.push('amount');
  }
  return { draft };
}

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
    const mine = open.filter((o) => o.customerId === draft.customer.id && o.balance > 0);
    return { key: 'rOwe', params: { name: draft.customer.name, amount: mine.reduce((s, o) => s + o.balance, 0) }, orderIds: mine.map((o) => o.id) };
  }
  if (q.kind === 'owe') return { key: 'whichOne', params: {}, orderIds: [] };
  return { key: 'rSummary', params: { n: open.length }, orderIds: open.map((o) => o.id) };
}

// ---------------------------------------------------------------- saving a checked draft
const int = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : NaN);

function customerFor(d, missing) {
  if (d.customer?.id) {
    const c = db.listCustomers().find((x) => x.id === int(d.customer.id));
    if (c) return c;
  }
  if (d.newCustomer?.name?.trim()) return null; // created inside the transaction
  missing.push('customer');
  return undefined;
}

function orderFor(d, customer, missing, { active }) {
  const orders = db.listOrders();
  if (d.orderId) {
    const o = orders.find((x) => x.id === int(d.orderId));
    if (o) return o;
  }
  const mine = orders.filter((o) => customer && o.customerId === customer.id && !['delivered', 'cancelled'].includes(o.status));
  const pick = active === 'balance' ? mine.find((o) => o.balance > 0) ?? mine[0] : mine[0];
  if (!pick) missing.push('order');
  return pick;
}

function commit(body) {
  const d = body.draft ?? {};
  const day = today(body);
  const missing = [];

  if (d.intent === 'new_order') {
    const customer = customerFor(d, missing);
    const services = db.listServices();
    const items = (d.items ?? []).map((it) => {
      const s = services.find((x) => x.id === int(it.serviceId));
      const qty = int(it.qty);
      return s && qty > 0 && qty <= 100 ? { serviceId: s.id, qty, price: Number.isFinite(int(it.price)) && int(it.price) >= 0 ? int(it.price) : s.price } : null;
    }).filter(Boolean);
    if (!items.length) missing.push('items');
    const advance = d.advance ? int(d.advance) : 0;
    if (!(advance >= 0)) missing.push('advance');
    if (d.dueDate && !ISO_DATE.test(d.dueDate)) missing.push('due');
    if (missing.length) throw new Problem(400, 'missing', { fields: missing });
    return db.tx(() => {
      const customerId = customer ? customer.id : db.createCustomer(d.newCustomer.name.trim().slice(0, 80), String(d.newCustomer.phone ?? '').replace(/[^\d+ ]/g, '').slice(0, 15));
      const name = customer ? customer.name : d.newCustomer.name.trim();
      const id = db.createOrder({ customerId, items, dueDate: d.dueDate, spoken: d.text?.slice(0, 500), today: day });
      if (advance > 0) db.addPayment(id, advance, 'cash', day);
      db.log('order.create', { id, customerId, items, advance, spoken: d.text });
      return { key: 'rOrder', params: { id, name, date: d.dueDate || '' } };
    });
  }

  if (d.intent === 'measurement') {
    const customer = customerFor(d, missing);
    const garments = db.listServices().filter((s) => s.kind === 'garment').map((s) => s.key);
    if (!garments.includes(d.garment)) missing.push('garment');
    const values = Object.fromEntries(MEASURE_FIELDS.filter((f) => Number(d.values?.[f]) > 0 && Number(d.values[f]) < 200).map((f) => [f, Number(d.values[f])]));
    if (!Object.keys(values).length) missing.push('values');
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
    const amount = int(d.amount);
    if (!(amount > 0 && amount < 1e7)) missing.push('amount');
    const method = ['cash', 'upi', 'card'].includes(d.method) ? d.method : 'cash';
    if (missing.length) throw new Problem(400, 'missing', { fields: [...new Set(missing)] });
    return db.tx(() => {
      db.addPayment(order.id, amount, method, day);
      db.log('payment.add', { orderId: order.id, amount, method });
      return { key: 'rPayment', params: { name: order.customer, amount, balance: order.balance - amount, id: order.id } };
    });
  }

  if (d.intent === 'status') {
    const customer = d.orderId ? null : customerFor(d, missing);
    const order = orderFor(d, customer, missing, { active: 'open' });
    if (!STATUSES.includes(d.status)) missing.push('status');
    if (missing.length) throw new Problem(400, 'missing', { fields: [...new Set(missing)] });
    return db.tx(() => {
      db.setStatus(order.id, d.status);
      db.log('order.status', { orderId: order.id, from: order.status, to: d.status });
      return { key: 'rStatus', params: { id: order.id, status: d.status, name: order.customer, phone: order.phone } };
    });
  }

  throw new Problem(400, 'nothing_to_save');
}

// ---------------------------------------------------------------- http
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

const json = async (req) => {
  try { return JSON.parse((await readBody(req, 1e6)).toString('utf8') || '{}'); } catch (e) {
    if (e instanceof Problem) throw e;
    throw new Problem(400, 'bad_json');
  }
};

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function serveStatic(req, res) {
  const url = new URL(req.url, 'http://x');
  const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 404, { error: 'not_found' });
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff' });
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
  'POST /api/reset': () => { db.seed(); return state(); },
  'POST /api/transcribe': async (req, url) => {
    const audio = await readBody(req, 15e6);
    const type = req.headers['content-type'];
    const lang = url.searchParams.get('lang');
    if (url.searchParams.get('engine') === 'sarvam') {
      const hints = [...db.listCustomers().map((c) => c.name), ...db.listServices().map((s) => s.name_en)];
      return { text: await transcribeSarvam(audio, type, lang, hints) };
    }
    return { text: await transcribe(audio, type, lang) };
  },
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const route = routes[`${req.method} ${url.pathname}`];
  if (!route) return url.pathname.startsWith('/api/') ? send(res, 404, { error: 'not_found' }) : serveStatic(req, res);
  try {
    send(res, 200, await route(req, url));
  } catch (e) {
    const status = e.status ?? 500;
    const known = Boolean(e.code); // our own errors carry a code and a message safe to show
    if (!known) console.error(e);
    send(res, status, { error: e.code ?? 'server_error', message: known ? e.message : undefined, ...(e.extra ?? {}) });
  }
});

server.listen(PORT, () => {
  console.log(`TailorHelp is running on http://localhost:${PORT}`);
  console.log(`  local speech (Whisper): ${localSpeechSet() ? 'on' : 'not set, the browser does speech'}`);
  console.log(`  local AI (Ollama):      ${localAiSet() ? 'on' : 'not set, rules only'}`);
  console.log(`  Sarvam speech (cloud):  ${sarvamSet() ? `on (${process.env.SARVAM_MODEL || 'saaras:v3'})` : 'not set'}`);
});
