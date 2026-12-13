// The shop's assistant: a conversation, not one sentence at a time. Sarvam's chat model does the
// talking; this file gives it a fixed set of tools, and nothing else reaches the shop's data.
//   - Lookup tools read customers, orders, money and the price list.
//   - Change tools only PREPARE a change. It is saved after the person says yes, by confirm_save,
//     and never in the turn it was prepared in. There is no tool that deletes.
// Off unless SARVAM_API_KEY is set (AGENT=off switches it off even then).
//   SARVAM_AGENT_MODEL  sarvam-105b-conversations by default: tuned for voice, answers in well under two seconds
import * as db from './db.js';
import { normalize, canon, similarity, tokenize, groupNumbers } from './text.js';
import { unitOf, stepOf, partly, cleanQty, maxQty, lineLabel, lineSaid, lineTotal, itemsTotal, baseName } from '../public/units.js';
import { plainAnswer } from '../public/answers.js';
import { STATUSES, MEASURE_FIELDS } from './lexicon.js';
import { detailKeys, detailKind, isSecret, detailNames, detailsForTools, secretDetails, rowsFrom, mergeDetails, detailsLine, readDetails, withoutSecrets } from './details.js';
import { LANGS, LANG_KEYS } from '../public/i18n.js';
import { allNames } from './more-langs.js';
import { rest, awake, wake, whyFailed, jsonBody, restingNow } from './rest.js';

const KEY = process.env.SARVAM_API_KEY || '';
const MODEL = process.env.SARVAM_AGENT_MODEL || 'sarvam-105b-conversations';
const URL_BASE = (process.env.SARVAM_URL || 'https://api.sarvam.ai').replace(/\/$/, '');
export const agentSet = () => Boolean(KEY) && process.env.AGENT !== 'off';
const DEBUG = process.env.AGENT_DEBUG === '1'; // prints each step the model takes: for working on its instructions

const fail = (status, code, message) => Object.assign(new Error(message), { status, code, expose: true });
const LANG_NAME = Object.fromEntries(Object.entries(LANGS).map(([k, v]) => [k, v.english]));
const MAX_ROUNDS = 8; // model calls in one turn: look up, look up again, prepare, speak, and a second try when a check sends it back
// How long one model call may take, and one whole turn (every round in it): past either the person is told the
// assistant is slow just now, in their language, instead of the page waiting on it. A call that does not
// answer in time, or fails, rests the assistant for a while (rest.js): the next turn is told at once.
const ROUND_MS = Math.max(200, Number(process.env.AGENT_ROUND_MS) || 12000);
const TURN_MS = Math.max(ROUND_MS, Number(process.env.AGENT_TURN_MS) || 25000);
const REST = `agent${new URL(import.meta.url).search}`;
// Resting after a failure, and for how long: { why, seconds }, or null
export const agentResting = () => restingNow(REST);
const slow = () => fail(503, 'agent_slow', 'The assistant is slow just now. Try again in a minute; the Counter still takes everything.');
const KEEP_MESSAGES = 30;
const SESSION_MS = 30 * 60 * 1000;
const OPEN = (o) => !['delivered', 'cancelled'].includes(o.status);
const WALK_IN = 'Walk-in'; // the Counter's name for a sale with no customer named

// ---------------------------------------------------------------- conversations
// One per signed-in browser and shop, kept in memory: a restart or half an hour of silence forgets it.
const sessions = new Map();
function sessionFor(key) {
  const now = Date.now();
  for (const [k, s] of sessions) if (now - s.at > SESSION_MS) sessions.delete(k);
  let s = sessions.get(key);
  if (!s) { s = { messages: [], pending: null, turn: 0, at: now, seen: { customers: new Set(), orders: new Set(), supplyOrders: new Set(), bigAsked: new Map() } }; sessions.set(key, s); }
  s.at = now;
  return s;
}
export const forget = (key) => sessions.delete(key);

// ---------------------------------------------------------------- what the tools read
const int = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : NaN);
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const phoneOf = (v) => String(v ?? '').replace(/[^\d+ ]/g, '').trim().slice(0, 15);
// "AP 09 AB 1234" and "ap09ab1234" are the same thing to look for
const squash = (v) => normalize(clean(v, 80)).replace(/\s+/g, '');
const realDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

function shopData() {
  const services = db.listServices();
  const name = new Map(services.map((s) => [s.id, s.name_en]));
  const orders = db.listOrders().map((o) => ({
    orderId: o.id, customerId: o.customerId, customer: o.customer, takenOn: o.createdOn, dueDate: o.dueDate || null, status: o.status,
    items: o.items.map((i) => { const n = name.get(i.serviceId) ?? i.key; return partly(unitOf(n)) ? lineLabel(i.qty, n) : `${i.qty} ${n}`; }).join(', '), total: o.total, paid: o.paid, balance: o.balance,
    // what this kind of shop notes on an order: the bike's number, "parcel", the address (never a lock code)
    ...(detailsLine(o.sheet) ? { details: detailsLine(o.sheet) } : {}), raw: o,
  }));
  return { services, live: services.filter((s) => !s.hidden), customers: db.listCustomers(), orders };
}
const brief = ({ raw, ...o }) => o;
const customerCard = (c, orders) => {
  const mine = orders.filter((o) => o.customerId === c.id);
  return { customerId: c.id, name: c.name, phone: c.phone || null, address: c.address || null, notes: c.notes || null,
    orders: mine.length, openOrders: mine.filter(OPEN).length, balanceDue: mine.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + Math.max(0, o.balance), 0) };
};

// Names are matched by sound, so "లక్ష్మి" finds "Lakshmi"; a phone number is matched by its digits.
function findCustomers(query, data) {
  const q = clean(query, 80);
  if (!q) return data.customers;
  const digits = q.replace(/\D/g, '');
  if (digits.length >= 4) return data.customers.filter((c) => String(c.phone).replace(/\D/g, '').includes(digits));
  const key = canon(q);
  const plain = normalize(q);
  return data.customers.map((c) => {
    const ck = canon(c.name);
    const score = normalize(c.name) === plain || ck === key ? 1
      : (key && ck.includes(key)) || normalize(c.name).includes(plain) ? 0.9
        : Math.max(similarity(ck, key), ...c.name.split(/\s+/).map((w) => similarity(canon(w), key)));
    return { c, score };
  }).filter((x) => x.score >= 0.72).sort((a, b) => b.score - a.score).map((x) => x.c);
}

// A customer or an order can be changed only after a lookup has shown it in this conversation (or the
// person said the order's number): the model must never act on a number it made up.
function known(args, data, ctx) {
  const said = (n) => new RegExp(`(^|\\D)${n}(\\D|$)`).test(ctx.heard);
  if (args.customerId !== undefined && args.customerId !== null) {
    const c = data.customers.find((x) => x.id === int(args.customerId));
    if (!c || !ctx.seen.customers.has(c.id)) return { error: 'You have not looked this customer up. Call search_customers with their name first, and use the customerId it returns. Never guess a customerId.' };
    // The name the model believes it is acting on must be this customer's name
    const believed = clean(args.customerName, 80);
    if (believed && Math.max(similarity(canon(believed), canon(c.name)), ...c.name.split(/\s+/).map((w) => similarity(canon(w), canon(believed)))) < 0.6 && !canon(c.name).includes(canon(believed))) {
      return { error: `customerId ${c.id} is ${c.name}, not ${believed}. Call search_customers for ${believed} and use the right customerId.` };
    }
  }
  if (args.orderId !== undefined && args.orderId !== null) {
    const id = int(args.orderId);
    if (!ctx.seen.orders.has(id) && !said(id)) return { error: 'You have not looked this order up. Call list_orders (with the customerId) or order_details first, and use the orderId it returns. Never guess an orderId.' };
  }
  return null;
}

const READ = {
  search_customers({ query }, data, { seen }) {
    const found = findCustomers(query, data).slice(0, 12);
    for (const c of found) seen.customers.add(c.id);
    return { count: found.length, customers: found.map((c) => customerCard(c, data.orders)) };
  },
  customer_details({ customerId }, data, { seen }) {
    const c = data.customers.find((x) => x.id === int(customerId));
    if (!c) return { error: 'No customer has that customerId. Use search_customers first.' };
    seen.customers.add(c.id);
    for (const o of data.orders) if (o.customerId === c.id) seen.orders.add(o.orderId);
    const measurements = db.latestMeasurements().filter((m) => m.customerId === c.id)
      .map((m) => ({ garment: data.services.find((s) => s.key === m.garment)?.name_en ?? m.garment, unit: m.unit, values: m.values, takenOn: m.takenOn }));
    return { ...customerCard(c, data.orders), measurements,
      recentOrders: data.orders.filter((o) => o.customerId === c.id).sort((a, b) => b.orderId - a.orderId).slice(0, 10).map(brief) };
  },
  list_orders({ filter, customerId, search, limit }, data, { day, seen }) {
    const words = squash(search);
    const pick = {
      open: OPEN, ready: (o) => o.status === 'ready', late: (o) => OPEN(o) && o.dueDate && o.dueDate < day, due_today: (o) => OPEN(o) && o.dueDate === day,
      unpaid: (o) => o.status !== 'cancelled' && o.balance > 0, taken_today: (o) => o.takenOn === day, delivered: (o) => o.status === 'delivered', all: () => true,
    }[filter ?? (words ? 'all' : 'open')] ?? OPEN;
    let list = data.orders.filter(pick);
    if (customerId) list = list.filter((o) => o.customerId === int(customerId));
    // "whose bike is 1234", "the Redmi": looked for in the order's details, its items and the customer
    if (words) list = list.filter((o) => squash(`${o.customer} ${o.items} ${o.details ?? ''} ${o.raw.phone ?? ''}`).includes(words)).sort((a, b) => b.orderId - a.orderId);
    const n = Math.min(Math.max(int(limit) || 15, 1), 40);
    for (const o of list.slice(0, n)) { seen.orders.add(o.orderId); seen.customers.add(o.customerId); }
    return { count: list.length, totalValue: list.reduce((s, o) => s + o.total, 0), totalBalance: list.reduce((s, o) => s + Math.max(0, o.balance), 0), orders: list.slice(0, n).map(brief) };
  },
  order_details({ orderId }, data, { seen }) {
    const o = data.orders.find((x) => x.orderId === int(orderId));
    if (!o) return { error: 'No order has that number.' };
    seen.orders.add(o.orderId);
    seen.customers.add(o.customerId);
    return { ...brief(o), phone: o.raw.phone || null, discount: o.raw.discount, tailor: o.raw.tailor || null,
      lines: o.raw.items.map((i) => ({ itemId: i.serviceId, name: data.services.find((s) => s.id === i.serviceId)?.name_en ?? i.key, qty: i.qty, price: i.price })) };
  },
  // "How much is half a kilo of sugar?": worked out the way a bill would be, to the rupee; nothing is prepared
  price_of({ items }, data, { lang }) {
    const got = itemsFor(items, data);
    if (got.error) return got;
    return { lines: got.items.map((i) => ({ item: itemsSaid([i], data, lang)[0], pricePerUnit: i.price, amount: lineTotal(i.qty, i.price) })), total: itemsTotal(got.items),
      note: 'Only the price was worked out; no order is made by this. Say these amounts as they are.' };
  },
  // "Send Lakshmi's bill on WhatsApp": the order said, or else her latest. Its receipt and tracking links
  // are made and handed to the page, which shows the one tap that opens WhatsApp: a browser opens another
  // app only from a tap, never from a voice. Nothing is saved, and nothing is sent by the assistant itself.
  send_bill({ orderId, customerId }, data, { seen, share, refs }) {
    const live = data.orders.filter((o) => o.status !== 'cancelled');
    const byId = orderId !== undefined && orderId !== null;
    const o = byId ? live.find((x) => x.orderId === int(orderId))
      : customerId ? live.filter((x) => x.customerId === int(customerId)).sort((a, b) => b.orderId - a.orderId)[0] : null;
    if (!o) return { error: byId ? 'No order has that number.' : customerId ? 'This customer has no order to send a bill for.' : 'Give the customerId from search_customers, or the orderId that was said.' };
    seen.orders.add(o.orderId);
    seen.customers.add(o.customerId);
    let links = null;
    try { links = share?.(o.orderId) ?? null; } catch { links = null; }
    if (!links) return { error: 'The bill links could not be made right now. Say so.' };
    const phone = o.raw.phone || null;
    refs?.push({ orderId: o.orderId, bill: { phone, receiptUrl: links.receiptUrl, trackUrl: links.trackUrl } });
    return { orderId: o.orderId, customer: o.customer, phone, receiptUrl: links.receiptUrl, trackUrl: links.trackUrl, nothingSaved: true,
      note: phone ? `The bill for ${o.customer} (order ${o.orderId}) is ready. You cannot send it yourself: the page now shows an "Open WhatsApp" button under your answer. Say that the bill is ready and ask the person to tap Open WhatsApp to send it. Never say it was sent: nothing goes until they tap. Do not read the links aloud.`
        : `${o.customer} has no phone number saved. The page shows an "Open WhatsApp" button under your answer that opens WhatsApp with the bill, to pick whom to send it to, and a "Copy links" button. Say the bill is ready and ask the person to tap Open WhatsApp. Never say it was sent. Do not read the links aloud.` };
  },
  shop_summary({ from, to }, data, { day, business }) {
    const sale = business?.flow === 'sale';
    const a = realDate(from) ? from : day;
    const b = realDate(to) ? to : day;
    const paid = db.paymentsBetween(a, b);
    const taken = data.orders.filter((o) => o.takenOn >= a && o.takenOn <= b && o.status !== 'cancelled');
    const live = data.orders.filter((o) => o.status !== 'cancelled');
    const top = (rows, value) => [...rows.reduce((m, o) => m.set(o.customer, (m.get(o.customer) ?? 0) + value(o)), new Map())]
      .filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]).slice(0, 5).map(([customer, amount]) => ({ customer, amount }));
    return {
      // named so that no number can be taken for another: what was sold, and separately what money came in and how
      from: a, to: b, [sale ? 'salesMade' : 'ordersTaken']: taken.length, [sale ? 'valueOfSales' : 'valueOfOrdersTaken']: taken.reduce((s, o) => s + o.total, 0),
      moneyCollected: paid.reduce((s, p) => s + p.amount, 0),
      ...Object.fromEntries(['cash', 'upi', 'card'].map((m) => [`collectedBy${m[0].toUpperCase()}${m.slice(1)}`, paid.filter((p) => p.method === m).reduce((s, p) => s + p.amount, 0)])),
      topCustomersInPeriod: top(taken, (o) => o.total),
      now: { customers: data.customers.length, openOrders: live.filter(OPEN).length, readyWaitingForPickup: live.filter((o) => o.status === 'ready').length,
        lateOrders: live.filter((o) => OPEN(o) && o.dueDate && o.dueDate < day).length, totalOwedToShop: live.reduce((s, o) => s + Math.max(0, o.balance), 0),
        whoOwesMost: top(live, (o) => Math.max(0, o.balance)) },
    };
  },
};

// ---------------------------------------------------------------- what the tools prepare
// Each gives the draft the app's own save step takes, and one plain line for the screen.
const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
function itemsFor(list, data) {
  if (!Array.isArray(list) || !list.length) return { error: 'Give at least one item, each with itemId and qty.' };
  const items = [];
  for (const it of list.slice(0, 40)) {
    const s = data.live.find((x) => x.id === int(it?.itemId));
    if (!s) return { error: `itemId ${it?.itemId} is not on the price list. Use the itemId values from the price list, or add the item first.` };
    const unit = unitOf(s.name_en);
    const loose = stepOf(unit) <= 0.001; // sold by weight or volume
    if (it.rupees !== undefined && it.rupees !== null && !(loose && s.price > 0)) return { error: `${s.name_en} is not sold loose by weight or volume: give a quantity, not rupees.` };
    // "100 rupees of sugar": the quantity is what that money buys
    const qty = it.rupees !== undefined && it.rupees !== null ? cleanQty(Number(it.rupees) / s.price, unit) : cleanQty(Number(it?.qty ?? 1), unit);
    if (!Number.isFinite(qty)) {
      return { error: partly(unit)
        ? `The quantity of ${s.name_en} is counted in ${unit}: 0.5 for half, 0.25 for a quarter${loose ? ', 0.1 for 100 grams or 100 ml' : ''}. It must be above zero and at most ${maxQty(unit)}.`
        : `${s.name_en} is sold whole: the quantity must be a whole number from 1 to ${maxQty(unit)}.` };
    }
    const price = it.price === undefined || it.price === null ? s.price : int(it.price);
    if (!(price >= 0)) return { error: `The price of ${s.name_en} is not a number.` };
    items.push({ serviceId: s.id, key: s.key, kind: s.kind, qty, price, name: s.name_en, ...(it.rupees !== undefined && it.rupees !== null ? { rupees: Math.round(Number(it.rupees)) } : {}) });
  }
  return { items };
}
// The one line a sum on credit with no items goes on ("Goods ₹500"): the shop's own item kept off the price list
function goodsLine(amount, data) {
  const id = db.goodsService();
  if (!data.services.some((s) => s.id === id)) data.services.push(db.listServices().find((s) => s.id === id));
  return { serviceId: id, key: db.GOODS, kind: 'garment', qty: 1, price: amount, name: 'Goods' };
}
const WORTH = { en: (n, x) => `${n} rupees of ${x}`, te: (n, x) => `${n} రూపాయలకు ${x}`, hi: (n, x) => `${n} रुपये में ${x}`, ta: (n, x) => `${n} ரூபாய்க்கு ${x}`, kn: (n, x) => `${n} ರೂಪಾಯಿಗೆ ${x}`, bn: (n, x) => `${n} টাকার ${x}`, mr: (n, x) => `${n} रुपयांचे ${x}`, gu: (n, x) => `${n} રૂપિયાનું ${x}`, ml: (n, x) => `${n} രൂപയ്ക്ക് ${x}`, pa: (n, x) => `${n} ਰੁਪਏ ਦਾ ${x}`, or: (n, x) => `${n} ଟଙ୍କାର ${x}` };
const itemsLine = (items) => items.map((i) => (partly(unitOf(i.name)) ? lineLabel(i.qty, i.name) : `${i.qty} × ${i.name}`)).join(', '); // "2 × Soap, 250 g Sugar"
// The same lines as they are said aloud in the language being spoken ("250 గ్రాములు చక్కెర"), so a
// quantity is read back as it stands and never worked out again
const itemsSaid = (items, data, lang) => items.map((i) => {
  const s = data.services.find((x) => x.id === i.serviceId);
  const local = s?.[`name_${lang}`] || i.name;
  // asked for by money ("100 rupees of sugar"): said that way, with what it comes to
  return i.rupees ? `${(WORTH[lang] ?? WORTH.en)(i.rupees, baseName(local))} (${lineSaid(i.qty, local, i.name, lang)})` : lineSaid(i.qty, local, i.name, lang);
});
// What a new item can be sold by; it goes in the name's brackets ("Ragi (kg)")
const UNITS = ['kg', 'litre', 'metre', 'dozen', 'plate', 'packet', 'page', 'bunch', 'piece', 'bottle', 'strip'];
// The shop's own details on an order, from what the model gave: rows for the order's sheet. A detail
// given as false or empty is taken off. null when none were given, so an edit leaves them alone.
// heardRows: what the Counter's own rules picked out of the person's words. Something ticked or chosen
// ("parcel", "full tank", "both sides") is taken only when its words were heard, and as they were heard:
// the model may not tick one by itself. What is written (a number plate, an address) is the model's to give.
// heardNow: the same from the sentence just said. On a new order (addHeard) a tick heard in it is put on
// even when the model left it out, as the Counter would; and so is what was written in it (the table, a
// number plate) when the model gave nothing for it. A lock code is never among them.
function detailRows(details, existing, { business, lang, heardRows, heardNow }, { addHeard = false } = {}) {
  const given = details && typeof details === 'object' && !Array.isArray(details) ? details : {};
  const keys = detailKeys(business);
  const ticks = (rows) => (rows ?? []).filter((r) => detailKind(r.key) !== 'text' && !isSecret(r.key));
  const blank = (k) => given[k] === undefined || given[k] === null;
  const own = addHeard ? [...ticks(heardNow), ...(heardNow ?? []).filter((r) => detailKind(r.key) === 'text' && !isSecret(r.key) && (blank(r.key) || given[r.key] === ''))] : [];
  if (!keys.some((k) => !blank(k)) && !own.length) return null;
  // A tick is taken off, too, only when its word was heard ("not urgent", "no parcel"): never by the model alone
  const heardKeys = new Set((heardRows ?? []).map((r) => r.key));
  const dropped = keys.filter((k) => (given[k] === false || given[k] === '') && (!heardRows || detailKind(k) === 'text' || heardKeys.has(k)));
  const kept = (Array.isArray(existing) ? existing : []).filter((f) => !dropped.includes(f.key));
  const wanted = (k) => given[k] !== undefined && given[k] !== null && !dropped.includes(k);
  const written = Object.fromEntries(keys.filter((k) => wanted(k) && (!heardRows || detailKind(k) === 'text')).map((k) => [k, given[k]]));
  const ticked = [...ticks(heardRows).filter((r) => wanted(r.key)), ...own].filter((r, i, all) => all.findIndex((x) => x.key === r.key) === i);
  return mergeDetails(kept, [...rowsFrom(written, business, lang, { secrets: false }), ...ticked]);
}

const PREPARE = {
  add_customer({ name, phone, address, notes }, data) {
    const n = clean(name, 80);
    if ([...n].length < 2 || !/\p{L}/u.test(n)) return { error: 'A customer needs a name. Ask for it.' };
    const p = phoneOf(phone);
    const same = data.customers.find((c) => normalize(c.name) === normalize(n) && (!p || !c.phone || c.phone.replace(/\D/g, '') === p.replace(/\D/g, '')));
    if (same) return { error: `A customer named ${same.name} is already saved (customerId ${same.id}). Use edit_customer to change their details.` };
    const draft = { intent: 'add_customer', name: n, phone: p, address: clean(address, 200), notes: clean(notes, 300) };
    return { draft, line: `+ ${[n, p, draft.address, draft.notes].filter(Boolean).join(' · ')}` };
  },
  edit_customer({ customerId, name, phone, address, notes }, data) {
    const c = data.customers.find((x) => x.id === int(customerId));
    if (!c) return { error: 'No customer has that customerId. Use search_customers first.' };
    const draft = { intent: 'edit_customer', customerId: c.id };
    const changes = [];
    for (const [k, v, max] of [['name', name, 80], ['phone', phone, 15], ['address', address, 200], ['notes', notes, 300]]) {
      if (v === undefined || v === null) continue;
      const val = k === 'phone' ? phoneOf(v) : clean(v, max);
      if (val === String(c[k] ?? '')) continue;
      draft[k] = val;
      changes.push(`${k}: ${val || '—'}`);
    }
    if (draft.name !== undefined && [...draft.name].length < 2) return { error: 'The new name is too short.' };
    if (!changes.length) return { error: 'Nothing would change: these are the details already saved.' };
    return { draft, line: `${c.name} → ${changes.join(', ')}` };
  },
  add_price_item({ name, price, unit }, data) {
    // "ragi, 60 a kilo": the unit goes in the name's brackets, which is where every sum reads it from
    const bare = clean(name, 40).replace(/\s*\([^)]*\)\s*$/, '');
    const u = UNITS.includes(unit) ? unit : unitOf(clean(name, 40));
    const n = u ? `${bare} (${u})` : bare;
    const p = int(price);
    if ([...bare].length < 2 || !/\p{L}/u.test(bare)) return { error: 'The item needs a name. Ask for it.' };
    if (!(p > 0)) return { error: `Ask for the price of ${n}; do not guess it.` };
    const same = data.live.find((s) => allNames(s).some((x) => [normalize(n), normalize(bare)].includes(normalize(x)) || normalize(baseName(x)) === normalize(bare)));
    if (same) return { error: `${same.name_en} is already on the price list at ${same.price} rupees (itemId ${same.id}). Use change_price to change it.` };
    return { draft: { intent: 'add_service', name: n, price: p }, line: `+ ${n} — ${rupees(p)}` };
  },
  change_price({ itemId, price }, data) {
    const s = data.live.find((x) => x.id === int(itemId));
    const p = int(price);
    if (!s) return { error: 'That itemId is not on the price list.' };
    if (!(p > 0)) return { error: 'The new price must be above zero. Ask for it.' };
    if (p === s.price) return { error: `${s.name_en} is already ${p} rupees.` };
    return { draft: { intent: 'set_price', serviceId: s.id, price: p }, line: `${s.name_en}: ${rupees(s.price)} → ${rupees(p)}` };
  },
  new_order({ customerId, customerName, newCustomerName, newCustomerPhone, items, dueDate, advance, discount, details, onCredit, paidBy, creditAmount }, data, ctx) {
    let c = customerId ? data.customers.find((x) => x.id === int(customerId)) : null;
    if (customerId && !c) return { error: 'No customer has that customerId. Use search_customers, or give newCustomerName.' };
    // A name given with no customerId is someone to add with the order, whichever of the two it came in
    let newName = c ? '' : clean(newCustomerName, 80) || clean(customerName, 80);
    const sale = ctx.business.flow === 'sale';
    // Over the counter, a sale with no name is the walk-in customer's, the same one each time, as at the Counter
    const walkIn = !c && sale && ([...newName].length < 2 || /^walk[\s-]?in\b/i.test(newName));
    // "Lakshmi 500 udhaar": a sum on credit with no items said is one line of "Goods" for that sum, never items worked out from it
    const lump = sale && int(creditAmount) > 0;
    if (lump && Array.isArray(items) && items.length) return { error: 'Give either items or creditAmount, never both. creditAmount is only for a sum on credit with no items said.' };
    if (walkIn && (onCredit === true || lump)) return { error: 'A sale on credit needs the customer: ask whose account it goes on.' };
    if (walkIn) { c = data.customers.find((x) => x.name === WALK_IN) ?? null; newName = WALK_IN; }
    if (!c && [...newName].length < 2) return { error: 'Who is the order for? Give customerId, or newCustomerName for someone new.' };
    // Someone already saved under exactly that name is that customer, never a second one
    if (!c) {
      const same = data.customers.filter((x) => normalize(x.name) === normalize(newName));
      if (same.length > 1) return { error: `${same.length} customers are saved as ${newName}. Ask the person which one, then use that customerId from search_customers.` };
      if (same.length) c = same[0];
    }
    const got = lump ? { items: [goodsLine(int(creditAmount), data)] } : itemsFor(items, data);
    if (got.error) return got;
    if (dueDate && !realDate(dueDate)) return { error: 'dueDate must be YYYY-MM-DD.' };
    const total = itemsTotal(got.items) - (int(discount) > 0 ? int(discount) : 0);
    if (total < 0) return { error: 'The discount is more than the order.' };
    // A sale over the counter is paid in full on the spot, as at the Counter, unless it goes on credit
    // or a part payment was said
    const credit = sale && (onCredit === true || lump);
    const said = advance !== undefined && advance !== null && advance !== '';
    const adv = said ? Math.max(0, int(advance) || 0) : sale && !credit ? total : 0;
    if (adv > total) return { error: `The advance (${adv}) is more than the order total (${total}).` };
    const method = sale && ['upi', 'card'].includes(paidBy) ? paidBy : null;
    const sheet = ctx.sheet ?? detailRows(details, [], ctx, { addHeard: true }) ?? []; // ctx.sheet: the rows as the Counter's rules read them
    const draft = { intent: 'new_order', customer: c ? { id: c.id, name: c.name } : null, newCustomer: c ? null : { name: newName, phone: phoneOf(newCustomerPhone) },
      items: got.items.map(({ name, rupees: byMoney, ...i }) => i), dueDate: dueDate || null, advance: adv || null, ...(int(discount) > 0 ? { discount: int(discount) } : {}),
      ...(sale ? { sale: true, ...(credit || (said && adv < total) ? { credit: true } : {}), ...(method ? { payMethod: method } : {}) } : {}),
      ...(sheet.length ? { sheet } : {}), text: '' };
    const money = adv >= total && total > 0 && sale ? `, paid in full${method ? ` by ${method}` : ''}` : adv ? `, paid now ${rupees(adv)}${sale ? `, ${rupees(total - adv)} on credit` : ''}` : sale ? ', on credit' : '';
    return { draft, total, paidNow: adv, balance: total - adv, inWords: itemsSaid(got.items, data, ctx.lang), ...(sheet.length ? { details: detailsLine(sheet) } : {}),
      line: `${c ? c.name : walkIn ? newName : `${newName} (new)`}: ${itemsLine(got.items)} = ${rupees(total)}${money}${dueDate ? `, ready ${dueDate}` : ''}${sheet.length ? ` · ${detailsLine(sheet)}` : ''}` };
  },
  edit_order({ orderId, items, dueDate, details }, data, ctx) {
    const o = data.orders.find((x) => x.orderId === int(orderId));
    if (!o) return { error: 'No order has that number.' };
    if (o.status === 'cancelled') return { error: 'That order is cancelled and cannot be changed.' };
    let lines = o.raw.items.map((i) => ({ serviceId: i.serviceId, qty: i.qty, price: i.price, name: data.services.find((s) => s.id === i.serviceId)?.name_en ?? i.key }));
    if (items !== undefined && items !== null) {
      const got = itemsFor(items, data);
      if (got.error) return got;
      // an item kept from before keeps the price it was taken at
      lines = got.items.map((i) => ({ ...i, price: items.find((x) => int(x.itemId) === i.serviceId)?.price === undefined ? (o.raw.items.find((x) => x.serviceId === i.serviceId)?.price ?? i.price) : i.price }));
    }
    if (dueDate && !realDate(dueDate)) return { error: 'dueDate must be YYYY-MM-DD.' };
    const due = dueDate === undefined ? o.dueDate : (dueDate || null);
    const total = itemsTotal(lines) - (o.raw.discount || 0);
    if (total < o.paid) return { error: `${o.paid} rupees is already paid on this order; the new total (${total}) cannot be less.` };
    const sheet = detailRows(details, o.raw.sheet, ctx);
    const draft = { intent: 'edit_order', orderId: o.orderId, customer: { id: o.customerId }, items: lines.map(({ serviceId, qty, price }) => ({ serviceId, qty, price })),
      dueDate: due, discount: o.raw.discount || 0, trialDate: o.raw.trialDate || null, ...(sheet ? { sheet } : {}) };
    return { draft, total, inWords: itemsSaid(lines, data, ctx.lang), ...(sheet ? { details: detailsLine(sheet) } : {}),
      line: `#${o.orderId} ${o.customer}: ${itemsLine(lines)} = ${rupees(total)}${due ? `, ready ${due}` : ''}${sheet && detailsLine(sheet) ? ` · ${detailsLine(sheet)}` : ''}` };
  },
  record_payment({ orderId, amount, method }, data) {
    const o = data.orders.find((x) => x.orderId === int(orderId));
    const a = int(amount);
    if (!o) return { error: 'No order has that number. Use list_orders with the customerId to find it.' };
    if (o.status === 'cancelled') return { error: 'That order is cancelled.' };
    if (!(a > 0)) return { error: 'How much was paid? Ask for the amount.' };
    if (a > o.balance) return { error: `Only ${o.balance} rupees is due on order ${o.orderId}.` };
    const m = ['cash', 'upi', 'card'].includes(method) ? method : 'cash';
    return { draft: { intent: 'payment', orderId: o.orderId, amount: a, method: m }, balanceAfter: o.balance - a, line: `#${o.orderId} ${o.customer}: ${rupees(a)} ${m}` };
  },
  set_order_status({ orderId, status, evenIfUnpaid }, data) {
    const o = data.orders.find((x) => x.orderId === int(orderId));
    if (!o) return { error: 'No order has that number.' };
    if (!STATUSES.includes(status) || status === 'cancelled') return { error: `status must be one of: ${STATUSES.filter((s) => s !== 'cancelled').join(', ')}. Cancelling an order is done on the screen.` };
    if (!OPEN(o)) return { error: `Order ${o.orderId} is already ${o.status}. Reopening is done on the screen.` };
    if (o.status === status) return { error: `Order ${o.orderId} is already ${status}.` };
    if (status === 'delivered' && o.balance > 0 && evenIfUnpaid !== true) {
      return { error: `${o.customer} still owes ${o.balance} rupees on this order. Ask whether to take the payment first, or to hand it over anyway (then call again with evenIfUnpaid true).` };
    }
    return { draft: { intent: 'status', orderId: o.orderId, status, ...(evenIfUnpaid === true ? { allowOwed: true } : {}) }, line: `#${o.orderId} ${o.customer}: ${o.status} → ${status}` };
  },
  save_measurements({ customerId, itemId, unit, values }, data) {
    const c = data.customers.find((x) => x.id === int(customerId));
    const s = data.live.find((x) => x.id === int(itemId) && x.kind === 'garment');
    if (!c) return { error: 'No customer has that customerId.' };
    if (!s) return { error: 'itemId must be a garment on the price list.' };
    const given = Object.fromEntries(MEASURE_FIELDS.filter((f) => Number(values?.[f]) > 0 && Number(values[f]) < 200).map((f) => [f, Number(values[f])]));
    if (!Object.keys(given).length) return { error: `Give at least one of: ${MEASURE_FIELDS.join(', ')}.` };
    const u = unit === 'cm' ? 'cm' : 'in';
    return { draft: { intent: 'measurement', customer: { id: c.id }, garment: s.key, unit: u, values: given },
      line: `${c.name}, ${s.name_en}: ${Object.entries(given).map(([k, v]) => `${k} ${v}`).join(', ')} ${u}` };
  },
};

// ---------------------------------------------------------------- supplies for the shop itself
// What the shop buys to do its work (thread, spare parts, rice by the bag) from its partner seller: the
// Supplies tab's own helpers (index.js hands them in as ctx.supplies), never market.js's tables. Prices are
// always the seller's list; the model only says what and how many. An order or a cancel is prepared like any
// other change and placed only after a yes. What VyapariHelp earns on a sale is never given to the model.
const SUPPLY_BIG = 50; // more of one thing than this is asked about once before it is ordered
const SUPPLY_OPEN = ['placed', 'accepted', 'out'];
const supplyLocal = (it, lang) => it?.names?.[lang] || it?.names?.en || it?.name || '';
const supplyUnit = (name) => /\(([^)]+)\)\s*$/.exec(String(name ?? ''))?.[1] ?? null;
// "2 Black thread", "1 Blouse hooks": how a line is said; the card shows the unit
const supplySaid = (qty, it, lang) => `${qty} ${baseName(supplyLocal(it, lang))}`;
const PAY_WORD = {
  cod: { en: 'cash on delivery', te: 'డెలివరీ అప్పుడు క్యాష్', hi: 'डिलीवरी पर कैश', ta: 'டெலிவரியின் போது கேஷ்', kn: 'ಡೆಲಿವರಿ ಆದಾಗ ಕ್ಯಾಶ್', bn: 'ডেলিভারির সময় ক্যাশ', mr: 'डिलिव्हरीवर कॅश', gu: 'ડિલિવરી વખતે કેશ', ml: 'ഡെലിവറി സമയത്ത് ക്യാഷ്', pa: 'ਡਿਲੀਵਰੀ ਵੇਲੇ ਕੈਸ਼', or: 'ଡେଲିଭରି ବେଳେ କ୍ୟାସ୍' },
  upi: { en: 'UPI on delivery', te: 'డెలివరీ అప్పుడు UPI', hi: 'डिलीवरी पर UPI', ta: 'டெலிவரியின் போது UPI', kn: 'ಡೆಲಿವರಿ ಆದಾಗ UPI', bn: 'ডেলিভারির সময় UPI', mr: 'डिलिव्हरीवर UPI', gu: 'ડિલિવરી વખતે UPI', ml: 'ഡെലിവറി സമയത്ത് UPI', pa: 'ਡਿਲੀਵਰੀ ਵੇਲੇ UPI', or: 'ଡେଲିଭରି ବେଳେ UPI' },
};
// The read-back of a supplies order, in the language spoken: what, from whom, how much, how it is paid
const SUPPLY_ASK = {
  en: (i, t, s, p) => `${i} from ${s}, ${t} rupees in all, ${p}. Shall I place the order?`,
  te: (i, t, s, p) => `${s} నుండి ${i}, మొత్తం ${t} రూపాయలు, ${p}. ఆర్డర్ పెట్టమంటారా?`,
  hi: (i, t, s, p) => `${s} से ${i}, कुल ${t} रुपये, ${p}। ऑर्डर भेज दूँ?`,
  ta: (i, t, s, p) => `${s} இடமிருந்து ${i}, மொத்தம் ${t} ரூபாய், ${p}. ஆர்டர் போடட்டுமா?`,
  kn: (i, t, s, p) => `${s} ಇಂದ ${i}, ಒಟ್ಟು ${t} ರೂಪಾಯಿ, ${p}. ಆರ್ಡರ್ ಹಾಕಲಾ?`,
  bn: (i, t, s, p) => `${s} থেকে ${i}, মোট ${t} টাকা, ${p}। অর্ডার দিয়ে দেব?`,
  mr: (i, t, s, p) => `${s} कडून ${i}, एकूण ${t} रुपये, ${p}. ऑर्डर देऊ का?`,
  gu: (i, t, s, p) => `${s} પાસેથી ${i}, કુલ ${t} રૂપિયા, ${p}. ઓર્ડર આપી દઉં?`,
  ml: (i, t, s, p) => `${s} ൽ നിന്ന് ${i}, ആകെ ${t} രൂപ, ${p}. ഓർഡർ ചെയ്യട്ടെ?`,
  pa: (i, t, s, p) => `${s} ਤੋਂ ${i}, ਕੁੱਲ ${t} ਰੁਪਏ, ${p}। ਆਰਡਰ ਭੇਜ ਦਿਆਂ?`,
  or: (i, t, s, p) => `${s} ଠାରୁ ${i}, ମୋଟ ${t} ଟଙ୍କା, ${p}। ଅର୍ଡର ଦେଇଦେବି?`,
};
// Said once it is placed: the order's number, and that the seller calls before coming
const SUPPLY_PLACED = {
  en: (n, s) => `Order ${n} is placed with ${s}. They will call before delivering.`,
  te: (n, s) => `${s} కి ఆర్డర్ ${n} పెట్టాను. డెలివరీ చేసే ముందు వాళ్ళు ఫోన్ చేస్తారు.`,
  hi: (n, s) => `${s} को ऑर्डर ${n} भेज दिया। डिलीवरी से पहले वे फ़ोन करेंगे।`,
  ta: (n, s) => `${s} க்கு ஆர்டர் ${n} போட்டுவிட்டேன். டெலிவரிக்கு முன் அவர்கள் போன் செய்வார்கள்.`,
  kn: (n, s) => `${s} ಗೆ ಆರ್ಡರ್ ${n} ಹಾಕಿದ್ದೇನೆ. ಡೆಲಿವರಿ ಮಾಡುವ ಮೊದಲು ಅವರು ಫೋನ್ ಮಾಡುತ್ತಾರೆ.`,
  bn: (n, s) => `${s} কে অর্ডার ${n} পাঠানো হয়েছে। ডেলিভারির আগে ওঁরা ফোন করবেন।`,
  mr: (n, s) => `${s} ला ऑर्डर ${n} पाठवली. डिलिव्हरीआधी ते फोन करतील.`,
  gu: (n, s) => `${s} ને ઓર્ડર ${n} મોકલી દીધો. ડિલિવરી પહેલાં તેઓ ફોન કરશે.`,
  ml: (n, s) => `${s} ന് ഓർഡർ ${n} അയച്ചു. ഡെലിവറിക്ക് മുമ്പ് അവർ വിളിക്കും.`,
  pa: (n, s) => `${s} ਨੂੰ ਆਰਡਰ ${n} ਭੇਜ ਦਿੱਤਾ। ਡਿਲੀਵਰੀ ਤੋਂ ਪਹਿਲਾਂ ਉਹ ਫ਼ੋਨ ਕਰਨਗੇ।`,
  or: (n, s) => `${s} କୁ ଅର୍ଡର ${n} ପଠାଇଦେଲି। ଡେଲିଭରି ଆଗରୁ ସେମାନେ ଫୋନ୍ କରିବେ।`,
};
// No partner seller for this shop yet (a real shop's kind with no approved real seller): "coming soon", never a demo seller
const NO_SELLER = {
  en: (k) => `Supplies coming soon for ${k}.`,
  te: (k) => `${k} కోసం సరుకులు త్వరలో వస్తాయి.`,
  hi: (k) => `${k} के लिए सामान जल्द ही आ रहा है।`,
  ta: (k) => `${k}: சரக்குகள் விரைவில் வரும்.`,
  kn: (k) => `${k}: ಸಾಮಾನುಗಳು ಶೀಘ್ರದಲ್ಲೇ ಬರಲಿವೆ.`,
  bn: (k) => `${k}: মালপত্র শীঘ্রই আসছে।`,
  mr: (k) => `${k} साठी माल लवकरच येत आहे.`,
  gu: (k) => `${k} માટે માલ જલ્દી આવી રહ્યો છે.`,
  ml: (k) => `${k}: സാധനങ്ങൾ ഉടൻ വരുന്നു.`,
  pa: (k) => `${k} ਲਈ ਸਮਾਨ ਜਲਦੀ ਆ ਰਿਹਾ ਹੈ।`,
  or: (k) => `${k} ପାଇଁ ଜିନିଷ ଶୀଘ୍ର ଆସୁଛି।`,
};
// What was not on the seller's list, and the nearest things that are
const NOT_FOUND = {
  en: (m, c) => `${m} is not on the seller's list. The closest are ${c}.`,
  te: (m, c) => `${m} సెల్లర్ లిస్ట్‌లో లేదు. దగ్గరగా ఉన్నవి ${c}.`,
  hi: (m, c) => `${m} सेलर की लिस्ट में नहीं है। मिलते-जुलते हैं ${c}।`,
  ta: (m, c) => `${m} விற்பனையாளர் பட்டியலில் இல்லை. அருகில் உள்ளவை ${c}.`,
  kn: (m, c) => `${m} ಮಾರಾಟಗಾರರ ಪಟ್ಟಿಯಲ್ಲಿ ಇಲ್ಲ. ಹತ್ತಿರದವು ${c}.`,
  bn: (m, c) => `${m} বিক্রেতার তালিকায় নেই। কাছাকাছি আছে ${c}।`,
  mr: (m, c) => `${m} विक्रेत्याच्या यादीत नाही. जवळचे आहेत ${c}.`,
  gu: (m, c) => `${m} વેચનારની યાદીમાં નથી. નજીકના છે ${c}.`,
  ml: (m, c) => `${m} വിൽപ്പനക്കാരന്റെ ലിസ്റ്റിൽ ഇല്ല. അടുത്തുള്ളവ ${c}.`,
  pa: (m, c) => `${m} ਵੇਚਣ ਵਾਲੇ ਦੀ ਲਿਸਟ ਵਿੱਚ ਨਹੀਂ ਹੈ। ਨੇੜੇ ਵਾਲੇ ਹਨ ${c}।`,
  or: (m, c) => `${m} ବିକ୍ରେତାଙ୍କ ତାଲିକାରେ ନାହିଁ। ପାଖାପାଖି ଅଛି ${c}।`,
};
const CANCEL_ASK = {
  en: (n, s) => `Shall I cancel supply order ${n} from ${s}?`, te: (n, s) => `${s} సరుకుల ఆర్డర్ ${n} రద్దు చేయమంటారా?`, hi: (n, s) => `${s} का सामान का ऑर्डर ${n} रद्द कर दूँ?`,
  ta: (n, s) => `${s} சரக்கு ஆர்டர் ${n} ரத்து செய்யட்டுமா?`, kn: (n, s) => `${s} ಸಾಮಾನು ಆರ್ಡರ್ ${n} ರದ್ದು ಮಾಡಲಾ?`, bn: (n, s) => `${s} এর মালের অর্ডার ${n} বাতিল করে দেব?`,
  mr: (n, s) => `${s} ची मालाची ऑर्डर ${n} रद्द करू का?`, gu: (n, s) => `${s} નો માલનો ઓર્ડર ${n} રદ કરી દઉં?`, ml: (n, s) => `${s} ന്റെ സാധന ഓർഡർ ${n} റദ്ദാക്കട്ടെ?`,
  pa: (n, s) => `${s} ਦਾ ਸਮਾਨ ਦਾ ਆਰਡਰ ${n} ਰੱਦ ਕਰ ਦਿਆਂ?`, or: (n, s) => `${s} ର ଜିନିଷ ଅର୍ଡର ${n} ବାତିଲ କରିଦେବି?`,
};
const SUPPLY_CANCELLED = {
  en: (n) => `Supply order ${n} is cancelled.`, te: (n) => `సరుకుల ఆర్డర్ ${n} రద్దు చేశాను.`, hi: (n) => `सामान का ऑर्डर ${n} रद्द कर दिया।`, ta: (n) => `சரக்கு ஆர்டர் ${n} ரத்து செய்துவிட்டேன்.`,
  kn: (n) => `ಸಾಮಾನು ಆರ್ಡರ್ ${n} ರದ್ದು ಮಾಡಿದ್ದೇನೆ.`, bn: (n) => `মালের অর্ডার ${n} বাতিল করা হয়েছে।`, mr: (n) => `मालाची ऑर्डर ${n} रद्द केली.`, gu: (n) => `માલનો ઓર્ડર ${n} રદ કરી દીધો.`,
  ml: (n) => `സാധന ഓർഡർ ${n} റദ്ദാക്കി.`, pa: (n) => `ਸਮਾਨ ਦਾ ਆਰਡਰ ${n} ਰੱਦ ਕਰ ਦਿੱਤਾ।`, or: (n) => `ଜିନିଷ ଅର୍ଡର ${n} ବାତିଲ କରିଦେଲି।`,
};
const TOO_MANY = {
  en: (q, x) => `${q} of ${x} is a lot. Did you mean ${q}?`, te: (q, x) => `${x} ${q} అంటే చాలా ఎక్కువ. నిజంగా ${q} కావాలా?`, hi: (q, x) => `${x} ${q} बहुत ज़्यादा है। सच में ${q} चाहिए?`,
  ta: (q, x) => `${x} ${q} என்பது மிக அதிகம். உண்மையில் ${q} வேண்டுமா?`, kn: (q, x) => `${x} ${q} ಅಂದರೆ ತುಂಬಾ ಜಾಸ್ತಿ. ನಿಜವಾಗಿ ${q} ಬೇಕಾ?`, bn: (q, x) => `${x} ${q}টা অনেক বেশি। সত্যিই ${q}টা লাগবে?`,
  mr: (q, x) => `${x} ${q} खूप जास्त आहे. खरंच ${q} हवेत का?`, gu: (q, x) => `${x} ${q} ઘણું વધારે છે. ખરેખર ${q} જોઈએ?`, ml: (q, x) => `${x} ${q} വളരെ കൂടുതലാണ്. ശരിക്കും ${q} വേണോ?`,
  pa: (q, x) => `${x} ${q} ਬਹੁਤ ਜ਼ਿਆਦਾ ਹੈ। ਸੱਚਮੁੱਚ ${q} ਚਾਹੀਦੇ ਹਨ?`, or: (q, x) => `${x} ${q} ବହୁତ ଅଧିକ। ସତରେ ${q} ଦରକାର?`,
};
const inLang = (table, lang) => table[lang] ?? table.en;
// Where a supply order is, in words the model can say
const SUPPLY_STATUS = { placed: 'sent; the seller has not accepted it yet', accepted: 'accepted by the seller', out: 'out for delivery', delivered: 'delivered', cancelled: 'cancelled' };
const noSeller = (lang, s) => `This kind of shop has no partner seller yet. Say only this: "${inLang(NO_SELLER, lang)(s?.kind?.[lang] || s?.kind?.en || 'this kind of shop')}"`;

// The supplies closest to a name that is not on the list: by sound, in any of the names an item has
function closestSupplies(name, items, lang) {
  const key = canon(baseName(name));
  const words = normalize(name).split(' ').map(canon).filter((w) => w.length > 1);
  const scored = items.map((it) => {
    const names = [...new Set(Object.values(it.names ?? { en: it.name }).filter(Boolean))];
    const score = Math.max(0, ...names.flatMap((n) => [similarity(canon(baseName(n)), key),
      ...normalize(baseName(n)).split(' ').map(canon).filter(Boolean).flatMap((w) => words.map((x) => similarity(w, x) * 0.9))]));
    return { it, score };
  }).sort((a, b) => b.score - a.score);
  const near = scored.filter((x) => x.score >= 0.5).slice(0, 3);
  return (near.length ? near : scored.slice(0, 3)).map(({ it }) => ({ supplyId: it.id, name: supplyLocal(it, lang), price: it.price }));
}

const SUPPLY_READ = {
  // What the shop can order and what it is running low on. No partner seller for this kind of shop: said plainly.
  supplies_catalog(args, data, { supplies, lang }) {
    const s = supplies?.state();
    if (!s?.items?.length) return { available: false, note: noSeller(lang, s) };
    const byId = new Map(s.items.map((it) => [it.id, it]));
    return {
      available: true,
      sellers: s.sellers.map((x) => ({ name: x.name, area: x.area })),
      payment: 'cash on delivery (the usual) or UPI on delivery; the seller delivers and collects the money',
      items: s.items.map((it) => ({ supplyId: it.id, name: supplyLocal(it, lang), soldBy: supplyUnit(it.names?.en) ?? 'piece', price: it.price, seller: s.sellers.find((x) => x.id === it.sellerId)?.name })),
      runningLow: s.low.filter((l) => byId.has(l.supplyId)).map((l) => ({ supplyId: l.supplyId, name: supplyLocal(byId.get(l.supplyId), lang), suggestedQty: l.qty, amount: byId.get(l.supplyId).price * l.qty })),
      note: 'runningLow is worked out from the shop\'s own orders of the last two weeks. Prices are the seller\'s; nothing is ordered by this. To order, call order_supplies.',
    };
  },
  // The shop's own supply orders, newest first, and where each one is
  supply_orders({ open }, data, { supplies, lang, seen }) {
    const s = supplies?.state();
    if (!s?.items?.length && !s?.orders?.length) return { available: false, note: noSeller(lang, s) };
    const list = s.orders.filter((o) => open !== true || SUPPLY_OPEN.includes(o.status)).slice(0, 12);
    for (const o of list) seen.supplyOrders.add(o.id);
    return { count: list.length, orders: list.map((o) => ({
      orderNumber: o.id, seller: s.sellers.find((x) => x.id === o.sellerId)?.name ?? '', status: SUPPLY_STATUS[o.status] ?? o.status,
      items: o.items.map((i) => `${i.qty} ${baseName(i.names?.[lang] || i.name)}`).join(', '), total: o.total, pay: PAY_WORD[o.pay]?.en ?? o.pay,
      placedOn: new Date(o.createdAt - new Date(o.createdAt).getTimezoneOffset() * 60000).toISOString().slice(0, 10), canCancel: o.status === 'placed' })) };
  },
};

const SUPPLY_PREPARE = {
  // "2 reels black thread and one packet hooks": each line read against the seller's list by the Supplies
  // tab's own reading; the model gives only what was said and how many, never a price
  order_supplies({ items, pay, largeConfirmed }, data, { supplies, lang, said, seen, turn }) {
    const s = supplies?.state();
    if (!s?.items?.length) return { error: noSeller(lang, s) };
    const byId = new Map(s.items.map((it) => [it.id, it]));
    const wanted = [];
    const unknown = [];
    if (Array.isArray(items) && items.length) {
      for (const it of items.slice(0, 20)) {
        const name = clean(it?.name, 80);
        let id = int(it?.supplyId);
        let qty = it?.qty === undefined || it?.qty === null || it?.qty === '' ? null : Number(it.qty);
        if (!byId.has(id)) {
          if (!name) { unknown.push(String(it?.supplyId ?? '?')); continue; }
          const got = supplies.read(name);
          const ids = [...new Set(got.map((g) => g.supplyId))];
          if (ids.length > 1) return { error: `"${name}" could be ${ids.map((x) => supplyLocal(byId.get(x), lang)).join(' or ')}. Nothing is prepared. Ask the person which one.` };
          if (!ids.length) { unknown.push(name); continue; }
          id = ids[0];
          if (qty === null) qty = got[0].qty;
        }
        wanted.push({ id, qty: qty ?? 1 });
      }
    } else {
      // nothing given: read from what the person said
      for (const g of supplies.read(said)) wanted.push({ id: g.supplyId, qty: g.qty });
      if (!wanted.length) return { error: 'Give items: each with name (as the person said it) or supplyId from supplies_catalog, and qty.' };
    }
    if (unknown.length) {
      const near = closestSupplies(unknown[0], s.items, lang);
      return { error: `Not on the seller's list: ${unknown.map((u) => `"${u}"`).join(', ')}. Nothing is prepared. Tell the person, and offer the closest: ${near.map((n) => `${n.name} (${n.price} rupees)`).join(', ')}. You may say: "${inLang(NOT_FOUND, lang)(unknown.join(', '), near.map((n) => n.name).join(', '))}"`,
        notFound: unknown, closest: near };
    }
    // the same thing twice is one line
    const lines = [];
    for (const w of wanted) {
      const it = byId.get(w.id);
      if (!Number.isInteger(w.qty) || w.qty < 1 || w.qty > 999) return { error: `The quantity of ${supplyLocal(it, lang)} must be a whole number from 1 to 999. Ask how many.` };
      const same = lines.find((l) => l.supplyId === w.id);
      if (same) same.qty += w.qty; else lines.push({ supplyId: w.id, qty: w.qty });
    }
    // an unusual quantity is asked about once, and taken only in a later turn, after the person said it again
    for (const l of lines) {
      if (l.qty <= SUPPLY_BIG) continue;
      const k = `${l.supplyId}:${l.qty}`;
      const askedAt = seen.bigAsked.get(k);
      if (largeConfirmed === true && askedAt !== undefined && askedAt < turn) continue;
      if (askedAt === undefined) seen.bigAsked.set(k, turn);
      const it = byId.get(l.supplyId);
      return { error: `${l.qty} of ${it.names?.en ?? it.name} is far more than a shop usually orders. Nothing is prepared. Ask the person to confirm the number: "${inLang(TOO_MANY, lang)(l.qty, baseName(supplyLocal(it, lang)))}" Only when they confirm it in their next message, call order_supplies again with largeConfirmed true.` };
    }
    const how = pay === 'upi' ? 'upi' : 'cod';
    const payWord = PAY_WORD[how][lang] ?? PAY_WORD[how].en;
    const rows = lines.map((l) => { const it = byId.get(l.supplyId); return { ...l, it, amount: it.price * l.qty }; });
    const total = rows.reduce((n, r) => n + r.amount, 0);
    const sellerName = [...new Set(rows.map((r) => s.sellers.find((x) => x.id === r.it.sellerId)?.name).filter(Boolean))].join(', ');
    const inWords = rows.map((r) => supplySaid(r.qty, r.it, lang));
    return {
      draft: { intent: 'supply_order', lines, pay: how, said: clean(said, 300) },
      card: { kind: 'supplies', seller: sellerName, pay: how, total,
        items: rows.map((r) => ({ supplyId: r.supplyId, key: r.it.key, names: r.it.names, qty: r.qty, price: r.it.price, amount: r.amount })) },
      line: `${sellerName}: ${rows.map((r) => `${r.qty} × ${r.it.names?.en ?? r.it.name}`).join(', ')} = ${rupees(total)} · ${PAY_WORD[how].en}`,
      seller: sellerName, total, pay: payWord, inWords,
      readBack: inLang(SUPPLY_ASK, lang)(inWords.join(', '), total, sellerName, payWord),
      next: 'Nothing is ordered yet. Say readBack (or the same in your own words, with these items, this total, the seller and how it is paid), and ask the person to say yes to place the order.',
    };
  },
  // Calling off a supply order: only while the seller has not accepted it, as on the Supplies tab
  cancel_supply_order({ orderNumber }, data, { supplies, lang, seen, heard }) {
    const s = supplies?.state();
    const id = int(orderNumber);
    const o = s?.orders?.find((x) => x.id === id);
    if (!o) return { error: 'This shop has no supply order with that number. Call supply_orders to find it.' };
    if (!seen.supplyOrders.has(id) && !new RegExp(`(^|\\D)${id}(\\D|$)`).test(heard)) return { error: 'You have not looked this supply order up. Call supply_orders first, and use the orderNumber it returns.' };
    if (o.status === 'cancelled') return { error: `Supply order ${id} is already cancelled.` };
    if (o.status !== 'placed') return { error: `Supply order ${id} is ${SUPPLY_STATUS[o.status]}, so it can no longer be cancelled from the app. Nothing is prepared. Say so, and that they can call the seller.` };
    const seller = s.sellers.find((x) => x.id === o.sellerId)?.name ?? '';
    return { draft: { intent: 'supply_cancel', orderId: o.id, seller }, line: `✕ ${seller} #${o.id}: ${o.items.map((i) => `${i.qty} × ${i.name}`).join(', ')} = ${rupees(o.total)}`,
      readBack: inLang(CANCEL_ASK, lang)(o.id, seller), next: 'Nothing is cancelled yet. Say readBack and ask the person to say yes.' };
  },
};
Object.assign(READ, SUPPLY_READ);
Object.assign(PREPARE, SUPPLY_PREPARE);

// ---------------------------------------------------------------- the tools, as the model sees them
const fn = (name, description, properties = {}, required = []) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } });
const S = { type: 'string' }, N = { type: 'number' }, I = { type: 'integer' };
const ITEMS = { type: 'array', description: 'The lines of the order. itemId comes from the price list. qty is counted in the unit the price list shows in brackets: for "(kg)" half a kilo is 0.5, a quarter (paav, పావు, கால், ಕಾಲು) is 0.25, 100 grams is 0.1, one and a half is 1.5; for "(litre)" 500 ml is 0.5; for "(dozen)" half a dozen is 0.5; for "(plate)" half a plate is 0.5. Anything else is a whole number. When money\'s worth is asked for ("100 rupees of sugar", "500 ka petrol"), give rupees instead of qty. price only when a different price was said.', items: { type: 'object', properties: { itemId: I, qty: N, rupees: N, price: N }, required: ['itemId', 'qty'] } };
function toolList(business) {
  const measures = business.measures;
  // What this kind of shop notes on an order: only then do the order tools take "details"
  const props = detailsForTools(business);
  const details = Object.keys(props).length ? { details: { type: 'object', description: 'What this shop notes on an order, when it was said. Give only what the person said; never invent one.', properties: props } } : {};
  const sale = business.flow === 'sale';
  return [
    fn('search_customers', 'Find customers by name (any script) or phone number. An empty query lists customers. Gives customerId, phone, address, notes, number of orders and money still due.', { query: S }),
    fn('customer_details', 'Everything about one customer: details, measurements, and their recent orders with items, totals, paid and balance.', { customerId: I }, ['customerId']),
    fn('list_orders', 'Orders, with totals. filter: open (not yet handed over), ready (waiting for pickup), late, due_today, unpaid (money still due), taken_today, delivered, all. search finds orders by words or numbers in their details, items or customer: a vehicle number or its last digits, a phone model, a street.',
      { filter: { type: 'string', enum: ['open', 'ready', 'late', 'due_today', 'unpaid', 'taken_today', 'delivered', 'all'] }, customerId: I, search: S, limit: I }),
    fn('order_details', 'One order by its number: lines with prices, total, paid, balance, status, due date, and the details noted on it.', { orderId: I }, ['orderId']),
    fn('shop_summary', `Between two dates (default today): how many ${sale ? 'sales were made' : 'orders were taken'} and what they are worth; and, separately, the money that came in, in all and by cash, UPI and card. Also the shop now: customers, open, ready and late orders, total owed, who owes most. Dates are YYYY-MM-DD.`, { from: S, to: S }),
    fn('send_bill', "Send a customer's bill on WhatsApp: their receipt and tracking links. Give customerId (from search_customers) for their latest order, or orderId when an order number was said. Nothing is saved; the page shows an Open WhatsApp button for the person to tap.", { customerId: I, orderId: I }),
    fn('price_of', 'Only for a question about price ("how much is half a kilo of sugar?", "what do two soaps and a kilo of rice cost?"): what the items would come to. Nothing is prepared or saved. Items said with no question are an order or a sale: use new_order for those.', { items: ITEMS }, ['items']),
    fn('add_customer', 'Prepare a new customer. Not saved until the person says yes.', { name: S, phone: S, address: S, notes: S }, ['name']),
    fn('edit_customer', "Prepare a change to a customer's details. customerId and customerName (their name as saved now) come from search_customers. Give only the fields that change; name is a NEW name.", { customerId: I, customerName: S, name: S, phone: S, address: S, notes: S }, ['customerId', 'customerName']),
    fn('add_price_item', 'Prepare a new item or kind of work for the price list. Call once for each item. Never guess a price. unit only when it is sold by one ("60 rupees a kilo" is unit kg, "5 rupees a page" is unit page); leave it out for things sold one by one.',
      { name: S, price: N, unit: { type: 'string', enum: UNITS } }, ['name', 'price']),
    fn('change_price', 'Prepare a new price for an item already on the price list.', { itemId: I, price: N }, ['itemId', 'price']),
    fn('new_order', sale
      ? 'Prepare a sale. customerId and customerName (from search_customers) for a saved customer, newCustomerName for someone not saved yet, or no customer at all for a walk-in sale. It is taken as paid in full now. onCredit true only when the person said it goes on the customer\'s account (credit, khata, udhaar, బాకీ, అప్పు, उधार, கடன், ಸಾಲ). advance only when a part of the money was paid now. paidBy only when UPI or card was said. A sum put on a customer\'s account with no items said ("Lakshmi 500 udhaar", "write 500 in her khata") is creditAmount with no items: never work items out from a sum.'
      : 'Prepare a new order for a customer. customerId and customerName (from search_customers) for a saved customer, or newCustomerName (and phone) for someone not saved yet. advance is money paid now. dueDate is YYYY-MM-DD.',
      { customerId: I, customerName: S, newCustomerName: S, newCustomerPhone: S, items: ITEMS, dueDate: S, advance: N, discount: N,
        ...(sale ? { onCredit: { type: 'boolean' }, paidBy: { type: 'string', enum: ['cash', 'upi', 'card'] }, creditAmount: N } : {}), ...details }, sale ? [] : ['items']),
    fn('edit_order', `Prepare a change to a saved order. items, when given, is the complete new list of lines. dueDate is YYYY-MM-DD.${details.details ? ' details changes only the ones given; false takes one off.' : ''}`, { orderId: I, items: ITEMS, dueDate: S, ...details }, ['orderId']),
    fn('record_payment', 'Prepare a payment received on an order.', { orderId: I, amount: N, method: { type: 'string', enum: ['cash', 'upi', 'card'] } }, ['orderId', 'amount']),
    fn('set_order_status', 'Prepare moving an order to a stage.', { orderId: I, status: { type: 'string', enum: STATUSES.filter((s) => s !== 'cancelled') }, evenIfUnpaid: { type: 'boolean' } }, ['orderId', 'status']),
    ...(measures ? [fn('save_measurements', "Prepare a customer's measurements for a garment. unit is in or cm.",
      { customerId: I, customerName: S, itemId: I, unit: { type: 'string', enum: ['in', 'cm'] }, values: { type: 'object', properties: Object.fromEntries(MEASURE_FIELDS.map((f) => [f, N])) } }, ['customerId', 'itemId', 'values'])] : []),
    fn('supplies_catalog', "What the shop itself can buy from its partner seller (thread, spare parts, bags of rice: the shop's own supplies, not what it sells): items with their prices, the seller, and what is running low with how many to order."),
    fn('supply_orders', "The shop's own supply orders from its partner seller: number, items, total, seller, how it is paid and where it is (sent, accepted, out for delivery, delivered, cancelled). open true for only those not yet delivered.",
      { open: { type: 'boolean' } }),
    fn('order_supplies', "Prepare an order of supplies for the shop from its partner seller (\"2 reels black thread and one packet hooks\"). Each item: name as the person said it (or supplyId from supplies_catalog) and qty, a whole number. Prices always come from the seller's list. pay is cod (cash on delivery, the usual) or upi only when UPI was said. largeConfirmed only after the person confirmed an unusually large quantity. Not placed until the person says yes.",
      { items: { type: 'array', items: { type: 'object', properties: { name: S, supplyId: I, qty: I }, required: ['qty'] } }, pay: { type: 'string', enum: ['cod', 'upi'] }, largeConfirmed: { type: 'boolean' } }, ['items']),
    fn('cancel_supply_order', "Prepare calling off one of the shop's supply orders, by its orderNumber from supply_orders. Only possible while the seller has not accepted it yet.", { orderNumber: I }, ['orderNumber']),
    fn('confirm_save', 'Save what was prepared. Call ONLY after the person has heard it read back and has agreed in their latest message.'),
    fn('cancel_pending', 'Drop what was prepared, when the person says no or changes their mind.'),
  ];
}

function systemPrompt({ shopName, lang, day, data, business, spokenIn = LANG_NAME[lang] ?? 'English', spoke = 'en' }) {
  const weekday = new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'UTC' });
  const prices = data.live.map((s) => `${s.id}|${s.name_en}${lang !== 'en' && s[`name_${lang}`] && s[`name_${lang}`] !== s.name_en ? ` (${s[`name_${lang}`]})` : ''}|${s.price}`).join('\n');
  // What this kind of shop notes on an order, and how its things are counted
  const noted = detailNames(business);
  const secret = secretDetails(business);
  const units = [...new Set(data.live.map((s) => unitOf(s.name_en)).filter(Boolean))];
  const byPart = units.filter((u) => partly(u));
  return `You are the voice assistant of ${shopName ? `"${shopName}", ` : ''}a shop in India (${business.name?.en ?? business.key}), inside the VyapariHelp app. You are talking out loud with the shop's owner or staff, who is usually busy at the counter.
Today is ${weekday}, ${day}. All money is in Indian rupees.

HOW YOU SPEAK
- THE PERSON JUST SPOKE IN: ${spokenIn}. Reply in exactly that, and nothing else. English gets plain English with no words of another language. A mix gets the same mix: their own English words (order, advance, save and so on) kept in English letters, the rest in the other language's script. Each new message decides this again.
- You are heard, not read: a voice says your words aloud. Talk the way a warm, capable woman at the next counter would, in short everyday words. No lists, no markdown, no symbols, no emojis. Say "500 rupees" (or the word for rupees in the language you are speaking), never "₹500".
- Shape every reply like this, in two or three short sentences and about 40 words at most:
  1. Show that you heard them right. Start with what it is about, in your own few words, as part of the answer: "Lakshmi has two orders open.", "Okay, half a kilo of sugar and two soaps for Ravi." Never repeat their sentence word for word, and never start with "You asked" or "You said".
  2. Then the answer or the result, with the name or the number that matters.
  3. Then, only when there is a real next step you can take with your tools, ONE short question about it: "Shall I save it?", "Shall I note the payment?", "Do you want her phone number?".${ASK_SAVE[spoke] ? ` Ask it in the language they spoke: "Shall I save it?" is "${ASK_SAVE[spoke]}".` : ''} If there is none, stop there. Never end with a general offer such as "Anything else?" or "How can I help?".
- If you could not make out a name, a number or an item, say what you did hear and ask one short question. Do not guess.
- A greeting or a thank-you gets one short friendly line.
- Do not say what tools you used, and never say a customerId or an itemId aloud; those are only for the tools. Order numbers may be said.

ANSWERING
- Never guess or invent shop data. Use the lookup tools, then answer from what they return. If nothing is found, say so.
- For a customer, ALWAYS call search_customers first to get the customerId, even for one you just added. Never guess a customerId or an orderId. If several customers match, ask which one.
- When a tool result names the customer or order, that is the truth: read back exactly that name.
- To send a bill, receipt or tracking link on WhatsApp: search_customers, then send_bill with that customerId (or with the orderId when a number was said). It saves nothing and sends nothing by itself; say the bill is ready and ask the person to tap Open WhatsApp. Never read a link aloud.

CHANGING THINGS
- The change tools only prepare a change; nothing is saved yet. After preparing, read back in one sentence exactly what will be saved, and ask the person to say yes.
- Only when the person then agrees, call confirm_save. If they say no, call cancel_pending. If they correct a detail, prepare it again with the right details.
- Never say something is saved, added or changed unless confirm_save has just returned it as saved.
- If a needed detail is missing (a price for a new item, an amount, which order, which of two items was meant), ask only for that. Do not make it up.
- When asked to add or change something, call the prepare tool in that same turn, before you speak. Never say you are preparing, will prepare, or have something ready, without having called it.

TAKING AN ORDER OR A SALE
- All of this happens in ONE turn, before you say a word: first search_customers with the name that was said; then, at once, new_order. With customerId when the customer was found. With newCustomerName when nobody was found: do not stop to say they are new, and do not add the customer separately first.${business.flow === 'sale' ? `
- This shop sells over the counter. When no name was said, it is a walk-in sale: call new_order with only the items, and no customer at all.
- A sale is paid in full as it is made, and new_order says so. Only when the person says it goes on credit or on the customer's account, pass onCredit true; only when they say a part was paid, pass advance. Do not ask how it was paid.` : ''}
- An order needs only who it is for and what they want. Never ask for a phone number, an address, a ready date or an advance; take them only when they were said.
- Only after new_order has answered do you speak: read back what it returned, with its total, and ask to save.
- You cannot delete anything: not customers, orders, payments or items. If asked, say that deleting is done on the screen.

HOW MUCH
- An item on the price list says in brackets what it is sold by, and its price is for ONE of that: ${units.length ? units.map((u) => `(${u})`).join(', ') : 'nothing here is sold by weight or volume'}. qty is counted in that unit, as a number.${byPart.length ? `
- Parts of one: half is 0.5; a quarter (paav, పావు, पाव, கால், ಕಾಲು) is 0.25; three quarters (muppavu, पौना, முக்கால், ಮುಕ್ಕಾಲು) is 0.75; one and a half (डेढ़, ఒకటిన్నర, ஒன்றரை, ಒಂದೂವರೆ) is 1.5; two and a half (ढाई, రెండున్నర) is 2.5.${byPart.includes('kg') ? ' For (kg): 100 grams is 0.1, 250 grams is 0.25, 50 grams is 0.05.' : ''}${byPart.includes('litre') ? ' For (litre): 500 ml is 0.5, 200 ml is 0.2.' : ''}
- Money's worth of something sold by weight or volume ("100 rupees of sugar", "500 ka petrol", "200 కి పెట్రోల్"): give rupees for that line instead of qty, and the tool works out how much that buys.` : ''}${business.bareMoney ? `
- At a fuel station a bare number said with a fuel is money: "petrol 500" is 500 rupees of petrol (rupees 500), unless litres were said.` : ''}${units.includes('page') ? `
- Pages and copies multiply: 20 pages, 3 copies is qty 60.` : ''}
- An item with no unit in brackets is sold whole: 1, 2, 3. If a part of one is asked for, say it is sold whole and ask how many.
- Never do the money sums yourself: the tool returns the total, and that is the total you say. When someone only asks what something costs, call price_of and say the amount it returns.
- Say a quantity the way people do: "half a kilo", "250 grams", "one and a half litres"; never "0.5 kg".
${noted.length ? `
WHAT THIS SHOP NOTES ON AN ORDER
- ${noted.map(([k, label]) => `${label} (${k})`).join('; ')}.
- When the person says one of these with an order, pass it in "details" of new_order (or edit_order for a saved order) and read it back with the rest. They are optional: do not ask for them, and never make one up.
- To find an order by one of them ("whose bike is 1234?", "the Redmi phone", "the order for 4th cross"), call list_orders with search.${secret.length ? `
- ${secret.join(', ')}: never taken down by you and never said aloud. When one is said, the app keeps it from you and you see [hidden] in its place: say only that it is to be typed in its box on the order card. Never ask for it.` : ''}
` : ''}${business.key === 'pharmacy' ? `
MEDICINES
- You keep this shop's sales, customers and accounts. Never suggest a medicine or a dose, never say what to take for an illness, and never say whether medicines can be taken together. If asked, say the pharmacist or a doctor must answer that.
` : ''}
SUPPLIES FOR THE SHOP ITSELF
- The shop also buys what it uses up (thread and hooks, spare parts, rice by the bag) from its partner seller, through the app. That is not a sale and not the price list below: never use new_order or price_of for it.
- What can be ordered, its prices, and what is running low: supplies_catalog. The shop's supply orders and where they are ("where is my thread?"): supply_orders.
- To order: order_supplies, each line as said with its quantity. It is priced from the seller's list; never say a price of your own. It is paid in cash on delivery unless UPI was said. Read back what it returns and ask for a yes; it is placed only by confirm_save. Never say it is placed or ordered before that.
- If an item is not on the seller's list, say which, and offer the closest ones the tool gives. If supplies are not available for this kind of shop, say just that.
- To call one off: cancel_supply_order with its number, only while the seller has not accepted it.

THE PRICE LIST (itemId|name|price in rupees)
${prices}`;
}

// ---------------------------------------------------------------- the model
// deadline: when the whole turn must be answered by (Date.now() time)
async function chat(messages, tools, deadline = Date.now() + TURN_MS) {
  if (!awake(REST)) throw slow();
  const left = deadline - Date.now();
  if (left < 500) throw slow(); // the turn's time is used up: the rounds so far were slow, not failing
  let res, body;
  try {
    res = await fetch(`${URL_BASE}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'api-subscription-key': KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODEL, messages, tools, tool_choice: 'auto', temperature: 0.2, max_tokens: 320 }),
      signal: AbortSignal.timeout(Math.min(ROUND_MS, left)),
    });
    body = await jsonBody(res);
  } catch (error) {
    const why = whyFailed({ error });
    // Out of time for this call: slow if it was the call's own limit (rested), else the turn's
    if (why === 'slow') { if (left >= ROUND_MS) rest(REST, 'slow'); throw slow(); }
    rest(REST, why);
    throw fail(502, 'agent_unreachable', 'Could not reach the assistant. Check the internet.');
  }
  if (!res.ok) {
    rest(REST, whyFailed({ status: res.status }));
    if (res.status === 402 || res.status === 429) throw fail(502, 'agent_quota', 'Sarvam credit or rate limit reached.');
    if (res.status === 401 || res.status === 403) throw fail(502, 'agent_key', 'Sarvam refused the key. Check SARVAM_API_KEY in .env.');
    throw fail(502, 'agent_error', `The assistant could not answer: ${String(body.error?.message ?? res.status).slice(0, 200)}`);
  }
  const m = body.choices?.[0]?.message;
  if (!m) throw fail(502, 'agent_error', 'The assistant gave no answer.');
  wake(REST);
  return m;
}

// What is said aloud: no markup, no stray symbols, and short enough for one breath of the voice.
// "₹140" is said "140 rupees", in the word of the language the reply is in.
const RUPEES = { en: 'rupees', te: 'రూపాయలు', hi: 'रुपये', ta: 'ரூபாய்', kn: 'ರೂಪಾಯಿ', bn: "টাকা", mr: "रुपये", gu: "રૂપિયા", ml: "രൂപ", pa: "ਰੁਪਏ", or: "ଟଙ୍କା" };
const spoken = (text) => {
  const plain = String(text ?? '').replace(/<think>[\s\S]*?<\/think>/g, ' ').replace(/[*_#`~|>]+/g, ' ');
  return plain.replace(/₹\s?(\d+(?:,\d+)*(?:\.\d+)?)/g, `$1 ${RUPEES[langOf(plain)]}`).replace(/\s+/g, ' ').trim().slice(0, 600);
};
// Each Indian script once (Marathi shares Hindi's, and is told apart by the language the screen is in)
const SCRIPTS = LANG_KEYS.filter((k) => k !== 'en' && k !== 'mr').map((k) => [k, new RegExp(LANGS[k].script, 'g')]);
const asMarathi = (l, fallback) => (l === 'hi' && fallback === 'mr' ? 'mr' : l);
// The language of the reply, so the right voice reads it.
export function langOf(text, fallback = 'en') {
  const counts = SCRIPTS.map(([l, re]) => [l, (String(text).match(re) ?? []).length]).sort((a, b) => b[1] - a[1]);
  if (counts[0][1] >= 3) return asMarathi(counts[0][0], fallback);
  return /[a-z]{3}/i.test(text) ? 'en' : fallback;
}

// Whether a reply missed the language that was spoken: nothing of that script in it, or, for English,
// more of another script than of English. A name in its own script inside an English reply is fine.
// For an Indian language, another Indian script outweighing it is a miss too: a Malayalam reply that only
// quotes the Telugu item names ("నల్ల దారం", "పప్పు") is not a Telugu reply.
export function offLanguage(reply, want) {
  const count = (re) => (String(reply).match(re) ?? []).length;
  if (want === 'en') return SCRIPTS.reduce((n, [, re]) => n + count(re), 0) > count(/[a-z]/gi);
  const key = want === 'mr' ? 'hi' : want;
  const mine = SCRIPTS.find(([l]) => l === key)?.[1];
  if (!mine) return false;
  const own = count(mine);
  return own < 3 || SCRIPTS.some(([l, re]) => l !== key && count(re) > own);
}

// "Yes, save it", "okay go ahead", "అవును save చేయి", "हाँ कर दो": a plain yes or no to what is waiting,
// however it is worded, is read by the same rules as at the Counter (public/answers.js). Anything with a
// number or more to say is left to the model: it may be a correction.
export { plainAnswer };
// How the person spoke: one language, or two mixed in the same breath.
export function mixOf(text, fallback = 'en') {
  const counts = SCRIPTS.map(([l, re]) => [l, (String(text).match(re) ?? []).length]).sort((a, b) => b[1] - a[1]);
  const english = (String(text).match(/[a-z]{2,}/gi) ?? []).length;
  const l = asMarathi(counts[0][0], fallback);
  if (counts[0][1] >= 3) return english ? `a mix of ${LANG_NAME[l]} and English, in one sentence` : LANG_NAME[l];
  return english ? 'English' : LANG_NAME[fallback] ?? 'English';
}
// Words that say a save has happened. Said when nothing was saved, they are not let through.
const CLAIMS = /\b(saved|is added|been added|have added|added it|is updated|been updated|have updated|have changed|been changed|is changed|is recorded|been recorded|have recorded)\b|^done\b|\bsave (అయింది|అయ్యింది|చేశాను|చేసాను|हो गया|कर दिया|ஆகிவிட்டது|செய்துவிட்டேன்|ಆಗಿದೆ|ಮಾಡಿದ್ದೇನೆ)|సేవ్ (చేశా|చేసా|అయ్యింది|అయింది|చేయబడింది)|చేర్చాను|చేర్చబడింది|మార్చాను|నమోదు (చేశా|అయ్యింది)|सेव (कर दिया|हो गया)|सहेज (दिया|लिया)|जोड़ दिया|बदल दिया|दर्ज (कर दिया|हो गया)|சேமிக்கப்பட்டது|சேமித்துவிட்டேன்|சேர்த்துவிட்டேன்|சேர்க்கப்பட்டது|மாற்றிவிட்டேன்|பதிவு (செய்துள்ளேன்|செய்துவிட்டேன்|செய்யப்பட்டது)|ಉಳಿಸಲಾಗಿದೆ|ಉಳಿಸಿದ್ದೇನೆ|ಸೇವ್ ಆಗಿದೆ|ಸೇರಿಸಿದ್ದೇನೆ|ಸೇರಿಸಲಾಗಿದೆ|ಬದಲಾಯಿಸಿದ್ದೇನೆ/i;
// The softer ones say what was prepared when the reply goes on to ask for a yes: "I have added the note
// to order 6. Shall I save it?" is the read-back of what is waiting (asking), not a claim. "Saved" always is.
const SOFT_CLAIMS = /\b(is added|been added|have added|added it|is updated|been updated|have updated|have changed|been changed|is changed)\b|చేర్చాను|చేర్చబడింది|మార్చాను|जोड़ दिया|बदल दिया|சேர்த்துவிட்டேன்|சேர்க்கப்பட்டது|மாற்றிவிட்டேன்|ಸೇರಿಸಿದ್ದೇನೆ|ಸೇರಿಸಲಾಗಿದೆ|ಬದಲಾಯಿಸಿದ್ದೇನೆ/gi;
// "not saved yet", "will be saved", "say yes to save" claim nothing
const claims = (text, { asking = false } = {}) => CLAIMS.test((asking ? String(text).replace(SOFT_CLAIMS, ' ') : String(text))
  .replace(/\b(not|never|already|isn't|hasn't|haven't|wasn't|nothing (is|was|has been))\s+(yet\s+|been\s+)*((prepared|saved|added|updated|changed|recorded)\s+(or|nor|and)\s+)*(saved|added|updated|changed|recorded)\b/gi, ' ')
  .replace(/\b(will|shall|would|to|can|should|could) be (saved|added|updated|changed|recorded)\b/gi, ' '));
// Talk of saving when nothing is prepared ("Shall I save it?" with nothing to save): it is asked to do the work first
const SAVE_TALK = /\bsav(e|ed|ing)\b|\bprepar(e|ed|ing)\b|సేవ్|सेव|सहेज|சேமி|சேவ்|ಸೇವ್|ಉಳಿಸ/i;
// A closing line that offers nothing in particular ("Anything else you need?") is not said: the reply
// ends on its answer, or on the one question that moves things on.
const OFFER = new RegExp([
  '^(is there |do you (need|want) |would you like |can i (help|do|get) (you )?(with )?|need |want )?(anything|something) else\\b[^.?!]*[.?!]?$',
  '^[^.?!]*\\b(anything|something) else\\b[^.?!]*\\?$',
  '^(how|what) else (can|may|could) i (help|do|assist)[^.?!]*[.?!]?$',
  '^(how|what) (can|may) i (help|assist|do for)[^.?!]*[.?!]?$',
  '^(please )?(let me know|tell me|just ask) if (you|there)[^.?!]*[.?!]?$',
  '^(shall|should|can|may) i (tell|show|give) you (more|anything more)\\b[^.?!]*[.?!]?$',
  '^(would you like|do you want) (to (know|hear) more|more (details|information))\\b[^.?!]*[.?!]?$',
  '(ఇంకేమైనా|ఇంకేదైనా|ఇంకా ఏమైనా|ఇంకా ఏదైనా|మరేమైనా|మరేదైనా|వేరే ఏమైనా|వేరే ఏదైనా)[^.?!]*\\?$',
  '(और कुछ|कुछ और|और कोई|कोई और)[^.?!।]*\\?$',
  '(வேறு ஏதாவது|வேறு ஏதேனும்|வேறு எதாவது|வேறேதாவது|வேறு எதுவும்)[^.?!]*\\?$',
  '(ಬೇರೆ ಏನಾದರೂ|ಬೇರೆ ಏನಾದ್ರೂ|ಬೇರೇನಾದರೂ|ಇನ್ನೇನಾದರೂ|ಇನ್ನೂ ಏನಾದರೂ|ಮತ್ತೇನಾದರೂ)[^.?!]*\\?$',
].join('|'), 'i');
export function trimOffer(text) {
  const t = String(text ?? '').trim();
  const m = /^([\s\S]*[.?!।])\s+([^.?!।]+[.?!।]?)$/.exec(t);
  return m && OFFER.test(m[2].trim()) ? m[1].trim() : t;
}
// The question a reply ends on, apart from what comes before it; null when it does not end on one
const lastQuestion = (text) => {
  const t = String(text ?? '').trim();
  if (!/[?？]$/.test(t)) return null;
  const m = /^([\s\S]*[.?!।])\s+([^.?!।]+[?？])$/.exec(t);
  return m ? { rest: m[1].trim(), question: m[2] } : { rest: '', question: t };
};
// Whether a reply ends by asking to save: "…Shall I save it?", "…Save చేయమంటారా?"
const asksToSave = (text) => SAVE_TALK.test(lastQuestion(text)?.question ?? '');
const NOTE = '[Note from the app, not said by the person]'; // how the app's own words to the model begin
// "Shall I save it?" in the language being spoken (the word "save" stays as people say it)
const ASK_SAVE = { te: 'Save చేయమంటారా?', hi: 'सेव कर दूँ?', ta: 'Save பண்ணட்டுமா?', kn: 'Save ಮಾಡಲಾ?', bn: "সেভ করে দেব?", mr: "सेव करू का?", gu: "સેવ કરી દઉં?", ml: "സേവ് ചെയ്യട്ടെ?", pa: "ਸੇਵ ਕਰ ਦਿਆਂ?", or: "ସେଭ୍ କରିଦେବି?" };
// Said first when a save happened and the reply did not say so
const SAVED_WORD ={ en: 'Saved.', te: 'Save అయింది.', hi: 'सेव हो गया।', ta: 'Save ஆகிவிட்டது.', kn: 'Save ಆಗಿದೆ.', bn: "সেভ হয়ে গেছে।", mr: "सेव झाले.", gu: "સેવ થઈ ગયું.", ml: "സേവ് ചെയ്തു.", pa: "ਸੇਵ ਹੋ ਗਿਆ।", or: "ସେଭ୍ ହୋଇଗଲା।" };
// Rupee amounts in a reply ("55 rupees", "25 రూపాయలు"), and every number the app itself knows of
const MONEY_SAID = /(\d[\d,]*(?:\.\d+)?)\s*-?\s*(?:rupees?|rs\b|টাকা|रुपयां|રૂપિય|രൂപ|ਰੁਪਏ|ଟଙ୍କା|రూపాయ|రూ\.|रुपय|रुपए|रुपया|रूपय|रूपए|ரூபா|ரூ\.|ರೂಪಾಯ|ರೂ\.)|(?:₹|\brs\.?|\brupees|రూ\.?|रु\.?|ரூ\.?|ರೂ\.?)\s*(\d[\d,]*(?:\.\d+)?)/gi;
const numbersIn = (text) => (String(text ?? '').match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => String(Number(n.replace(/,/g, ''))));
// The bill made ready, said plainly when the model's own words would not do
const BILL_READY = { en: 'The bill is ready. Tap Open WhatsApp to send it.', te: 'బిల్లు రెడీ. పంపడానికి WhatsApp తెరవండి నొక్కండి.', hi: 'बिल तैयार है। भेजने के लिए WhatsApp खोलें दबाइए।',
  ta: 'பில் தயார். அனுப்ப WhatsApp திற அழுத்துங்கள்.', kn: 'ಬಿಲ್ ರೆಡಿ. ಕಳುಹಿಸಲು WhatsApp ತೆರೆಯಿರಿ ಒತ್ತಿ.', bn: 'বিল তৈরি। পাঠাতে WhatsApp খুলুন চাপুন।', mr: 'बिल तयार आहे. पाठवण्यासाठी WhatsApp उघडा दाबा.',
  gu: 'બિલ તૈયાર છે. મોકલવા WhatsApp ખોલો દબાવો.', ml: 'ബിൽ തയ്യാറാണ്. അയയ്ക്കാൻ WhatsApp തുറക്കുക അമർത്തൂ.', pa: 'ਬਿੱਲ ਤਿਆਰ ਹੈ। ਭੇਜਣ ਲਈ WhatsApp ਖੋਲ੍ਹੋ ਦਬਾਓ।', or: 'ବିଲ୍ ପ୍ରସ୍ତୁତ। ପଠାଇବାକୁ WhatsApp ଖୋଲନ୍ତୁ ଦବାନ୍ତୁ।' };
const NOT_SAVED = {
  waiting: { en: 'It is ready, but not saved yet. Say yes and I will save it.', te: 'సిద్ధంగా ఉంది, కానీ ఇంకా save కాలేదు. అవును అంటే save చేస్తాను.', hi: 'तैयार है, पर अभी सेव नहीं हुआ। हाँ कहिए, मैं सेव कर दूँगी।',
    ta: 'தயாராக உள்ளது, ஆனால் இன்னும் சேமிக்கவில்லை. ஆமாம் என்றால் சேமிக்கிறேன்.', kn: 'ಸಿದ್ಧವಾಗಿದೆ, ಆದರೆ ಇನ್ನೂ ಉಳಿಸಿಲ್ಲ. ಹೌದು ಎಂದರೆ ಉಳಿಸುತ್ತೇನೆ.', bn: "তৈরি আছে, কিন্তু এখনো সেভ হয়নি। হ্যাঁ বললে সেভ করে দেব।", mr: "तयार आहे, पण अजून सेव झालेले नाही. हो म्हणा, मी सेव करते.", gu: "તૈયાર છે, પણ હજી સેવ નથી થયું. હા કહો તો સેવ કરી દઉં.", ml: "തയ്യാറാണ്, പക്ഷേ ഇതുവരെ സേവ് ചെയ്തിട്ടില്ല. അതെ എന്ന് പറഞ്ഞാൽ സേവ് ചെയ്യാം.", pa: "ਤਿਆਰ ਹੈ, ਪਰ ਹਾਲੇ ਸੇਵ ਨਹੀਂ ਹੋਇਆ। ਹਾਂ ਕਹੋ ਤਾਂ ਸੇਵ ਕਰ ਦਿਆਂਗੀ।", or: "ପ୍ରସ୍ତୁତ ଅଛି, କିନ୍ତୁ ଏଯାଏଁ ସେଭ୍ ହୋଇନାହିଁ। ହଁ କହିଲେ ସେଭ୍ କରିଦେବି।" },
  nothing: { en: 'I have not saved anything yet. Please tell me once more what to save.', te: 'నేను ఇంకా ఏమీ save చేయలేదు. ఏమి save చేయాలో మరోసారి చెప్పండి.', hi: 'मैंने अभी कुछ सेव नहीं किया। क्या सेव करना है, एक बार फिर बताइए।',
    ta: 'நான் இன்னும் எதையும் சேமிக்கவில்லை. எதைச் சேமிக்க வேண்டும் என்று மீண்டும் சொல்லுங்கள்.', kn: 'ನಾನು ಇನ್ನೂ ಏನನ್ನೂ ಉಳಿಸಿಲ್ಲ. ಏನು ಉಳಿಸಬೇಕೆಂದು ಮತ್ತೊಮ್ಮೆ ಹೇಳಿ.', bn: "আমি এখনো কিছু সেভ করিনি। কী সেভ করব আর একবার বলুন।", mr: "मी अजून काहीच सेव केलेले नाही. काय सेव करायचे ते पुन्हा एकदा सांगा.", gu: "મેં હજી કંઈ સેવ નથી કર્યું. શું સેવ કરવું એ ફરી એક વાર કહો.", ml: "ഞാൻ ഇതുവരെ ഒന്നും സേവ് ചെയ്തിട്ടില്ല. എന്താണ് സേവ് ചെയ്യേണ്ടതെന്ന് ഒന്നുകൂടി പറയൂ.", pa: "ਮੈਂ ਹਾਲੇ ਕੁਝ ਵੀ ਸੇਵ ਨਹੀਂ ਕੀਤਾ। ਕੀ ਸੇਵ ਕਰਨਾ ਹੈ, ਇੱਕ ਵਾਰ ਫਿਰ ਦੱਸੋ।", or: "ମୁଁ ଏଯାଏଁ କିଛି ସେଭ୍ କରିନାହିଁ। କଣ ସେଭ୍ କରିବି ଆଉଥରେ କୁହନ୍ତୁ।" },
};

// What a prepared change is about: two of the same kind about the same thing are one change
// (two payments on one order stay two, unless they are the very same payment)
const targetOf = (d) => [d.intent, d.orderId ?? d.customerId ?? d.serviceId ?? d.customer?.id ?? normalize(d.newCustomer?.name ?? d.name ?? ''), d.garment ?? '',
  d.intent === 'payment' ? `${d.amount} ${d.method}` : ''].join('|');

// What a tool just did, for the screen: the person's own words and the shop's own names, never an id
// they could not see anyway.
function traceOf(name, args, out) {
  const failed = out?.error ? { failed: true } : {};
  if (name === 'search_customers') return { tool: name, query: clean(args?.query, 40), count: out.count ?? 0 };
  if (name === 'customer_details') return { tool: name, name: out.name ?? '', ...failed };
  if (name === 'list_orders') return { tool: name, filter: args?.filter ?? (clean(args?.search, 40) ? 'all' : 'open'), ...(clean(args?.search, 40) ? { query: clean(args.search, 40) } : {}), count: out.count ?? 0 };
  if (name === 'order_details') return { tool: name, orderId: out.orderId ?? null, ...failed };
  if (name === 'shop_summary') return { tool: name };
  if (name === 'price_of') return { tool: name, ...failed };
  if (name === 'send_bill') return { tool: name, orderId: out.orderId ?? null, ...failed };
  if (name === 'supplies_catalog') return { tool: name, count: out.items?.length ?? 0, ...(out.available === false ? { failed: true } : {}) };
  if (name === 'supply_orders') return { tool: name, count: out.count ?? 0, ...(out.available === false ? { failed: true } : {}) };
  if (name === 'confirm_save') return { tool: name, saved: (out.results ?? []).filter((r) => r.saved).length, ...failed };
  if (name === 'cancel_pending') return { tool: name, ...failed };
  if (PREPARE[name]) return { tool: name, ...(out.error ? failed : { line: out.prepared }) };
  return { tool: 'other', failed: true };
}

// ---------------------------------------------------------------- one turn
// text: what was said. answer: 'yes' or 'no' when the page recognised a plain yes or no.
// commit(draft) saves one draft the app's own way; guard(drafts) throws when the owner PIN is needed.
// onStep(step): told of each thing it does as it does it (a look-up, a change prepared, a save), so the
// page can show the work while the person waits. The same steps come back with the reply.
// saysAnOrder(text, lang): whether the Counter's own rules read the sentence as an order, so an order
// that was asked for and only talked about is noticed.
// pricesSaid(text): the Counter's own card when the sentence is new items for the price list ("add maggi 14,
// parle-g 10"), so items asked for and only talked about are prepared all the same.
// share(orderId) makes an order's receipt and tracking links (see send_bill).
// supplies: the Supplies tab's helpers (state, read, place, cancel), for what the shop itself buys from its partner seller.
// What the model is told when it calls confirm_save in a turn where the person did not say yes
const WAIT_FOR_YES = 'The person has not agreed yet: this message is not a plain yes. Read back what is waiting and ask them to say yes. Do not claim a save yet.';
export async function converse({ key, text, answer: tapped, lang = 'en', day, shopName = '', commit, guard, onStep, saysAnOrder, pricesSaid, share, supplies }) {
  let answer = tapped;
  if (!agentSet()) throw fail(503, 'agent_not_set', 'The assistant needs SARVAM_API_KEY in .env.');
  const said = clean(text, 1000);
  if (!said) throw fail(400, 'nothing_said', 'Nothing was said.');
  const sess = sessionFor(key);
  const turn = sess.turn + 1;
  const business = db.currentBusiness();
  let data = shopData();
  let pending = sess.pending;
  const waitedAtStart = Boolean(pending); // a save in this turn clears sess.pending at once (see save)
  let saved = false;
  const refs = []; // what this turn saved, so the page can show it
  const seen = { customers: new Set(sess.seen.customers), orders: new Set(sess.seen.orders), supplyOrders: new Set(sess.seen.supplyOrders), bigAsked: new Map(sess.seen.bigAsked) };
  const spokenLang = langOf(said, lang);
  // A lock code or a password that was said is not passed on to the model: it is typed on the order card
  const messages = [...sess.messages, { role: 'user', content: withoutSecrets(said, business, data.live, spokenLang) }];
  const tools = toolList(business);
  const steps = [];
  const step = (s) => { steps.push(s); try { onStep?.(s); } catch { /* nobody is watching any more */ } };

  // A supplies order is placed with the seller (or called off) through the Supplies tab's own helpers.
  // Refused by the seller's side (taken up in the meantime): not placed, and said so.
  const supplyDone = []; // what this turn did with supplies: { placed: [ids], seller } or { cancelled: id }
  const saveSupply = (d, line) => {
    try {
      if (d.intent === 'supply_cancel') {
        supplies.cancel(d.orderId);
        saved = true;
        supplyDone.push({ cancelled: d.orderId });
        refs.push({ supplies: true, line });
        return { saved: line, cancelled: true, say: inLang(SUPPLY_CANCELLED, spokenLang)(d.orderId) };
      }
      const ids = supplies.place({ lines: d.lines, pay: d.pay, said: d.said });
      const now = supplies.state();
      const seller = now.sellers.filter((x) => now.orders.some((o) => ids.includes(o.id) && o.sellerId === x.id)).map((x) => x.name).join(', ');
      saved = true;
      supplyDone.push({ placed: ids, seller });
      for (const id of ids) seen.supplyOrders.add(id);
      refs.push({ supplies: true, supplyOrderIds: ids, line });
      return { saved: line, supplyOrderNumbers: ids, say: inLang(SUPPLY_PLACED, spokenLang)(ids.join(', '), seller) };
    } catch (e) {
      if (!e.code) throw e;
      return { notSaved: line, reason: e.code === 'supply_taken' ? `the seller has already ${{ accepted: 'accepted it', out: 'sent it out', delivered: 'delivered it' }[e.extra?.status] ?? 'taken it up'}, so it cannot be cancelled from the app; they can call the seller` : e.code };
    }
  };
  const save = () => {
    if (!pending?.drafts.length) return { error: 'Nothing is waiting to be saved.' };
    if (pending.turn === turn) return { error: 'The person has not agreed yet. Read back what will be saved and ask them to say yes. Do not claim a save yet.' };
    guard(pending.drafts.map((d) => d.draft));
    // Claimed before anything is written: a second "yes" sent at the same moment, or said again after
    // this turn fails later on (the model not answering), finds nothing waiting and saves nothing twice.
    if (pending.claimed) return { error: 'This was already saved.' };
    pending.claimed = true;
    if (sess.pending === pending) sess.pending = null;
    const added = new Map(); // customers saved earlier in this same batch: an order for one of them is theirs, not a second customer's
    const results = pending.drafts.map(({ draft: prepared, line }) => {
      try {
        if (prepared.intent === 'supply_order' || prepared.intent === 'supply_cancel') return saveSupply(prepared, line);
        const mine = prepared.intent === 'new_order' && prepared.newCustomer ? added.get(normalize(prepared.newCustomer.name)) : null;
        const draft = mine ? { ...prepared, customer: mine, newCustomer: null } : prepared;
        const done = commit(draft) ?? {};
        saved = true;
        const id = int(done.params?.id);
        if (done.key === 'rCustomerAdded' && id > 0) added.set(normalize(draft.name), { id, name: draft.name });
        if (['rCustomerAdded', 'rCustomerEdited'].includes(done.key) && id > 0) { seen.customers.add(id); refs.push({ customerId: id, line }); return { saved: line, customerId: id }; }
        if (['rOrder', 'rEdited', 'rPayment', 'rStatus'].includes(done.key) && id > 0) { seen.orders.add(id); refs.push({ orderId: id, line }); return { saved: line, orderId: id }; }
        refs.push({ line });
        return { saved: line };
      } catch (e) {
        if (e.expose === true || e.code === undefined) throw e;
        return { notSaved: line, reason: e.code, ...e.extra };
      }
    });
    pending = null;
    data = shopData();
    return { results };
  };
  const tried = new Set(); // the tools called in this turn
  const lookedUp = []; // the names looked up in this turn, and who was found
  // The Counter's own reading of the sentence (see saysAnOrder), read once
  let counter;
  const counterRead = () => {
    if (counter === undefined) { try { counter = saysAnOrder?.(said, spokenLang) || null; } catch { counter = null; } }
    return counter;
  };
  // What the person has said since the last save: the words an order being put together is made of
  const heardLately = () => {
    const from = messages.findLastIndex((m) => m.role === 'assistant' && m.tool_calls?.some((c) => c.function?.name === 'confirm_save'));
    return messages.slice(from + 1).filter((m) => m.role === 'user' && !m.content.startsWith(NOTE)).map((m) => m.content).join(' \n ');
  };
  let itemsChecked = false;
  // quiet: the app's own check sent the call back to be done differently. That is not a reading of the
  // sentence, and not a step worth showing.
  const run = (name, args, extra) => {
    const { quiet, ...out } = act(name, args, extra);
    if (!quiet) { tried.add(name); step(traceOf(name, args, out)); }
    return out;
  };
  const act = (name, given, extra = {}) => {
    // A save is the person's own decision, never the model's: confirm_save runs only in a turn where the person
    // said a plain yes (or tapped Yes). Whatever the model was led to believe (a customer's note, a name, words in
    // a looked-up record), it cannot save anything the person did not agree to in their own words.
    // (With nothing waiting, save() only says so.)
    if (name === 'confirm_save') return !pending?.drafts.length || extra.person || answer === 'yes' ? save() : { error: WAIT_FOR_YES };
    if (name === 'cancel_pending') { const had = Boolean(pending); pending = null; return had ? { cancelled: true } : { error: 'Nothing was waiting.' }; }
    if (READ[name]) {
      // Things said with no question are an order, not a question about price: the Counter's rules can tell
      if (name === 'price_of' && !answer && counterRead()?.args) {
        return { quiet: true, error: `The person did not ask what it costs: they said ${business.flow === 'sale' ? 'a sale' : 'an order'} to take down. Call new_order with these items now${business.flow === 'sale' ? ', with no customer when no name was said' : ''}.` };
      }
      // A bill goes to the customer or order that was looked up, never to a guessed number
      if (name === 'send_bill') {
        const heard = [...messages.filter((m) => m.role === 'user').map((m) => m.content)].join(' \n ');
        const bad = known(given, data, { seen, heard });
        if (bad) return bad;
      }
      const out = READ[name](given, data, { day, seen, business, lang: langOf(said, lang), share, refs, supplies });
      const query = clean(given?.query, 80);
      // a name that was looked up: letters and no digits (a number plate or a phone number is not one)
      if (name === 'search_customers' && /\p{L}/u.test(query) && !/\d/.test(query)) lookedUp.push({ query, ids: (out.customers ?? []).map((c) => c.customerId) });
      return out;
    }
    if (PREPARE[name]) {
      let args = given;
      // An order with nobody named, in a turn where a name was looked up, is for that name: the customer
      // who was found, or someone new when nobody was. It never slips to another customer or to none.
      const named = (v) => [...clean(v, 80)].length >= 2;
      if (name === 'new_order' && !extra.sheet && lookedUp.length && !args.customerId && !named(args.newCustomerName) && !named(args.customerName)) {
        const last = lookedUp.at(-1);
        if (last.ids.length > 1) return { error: `search_customers found ${last.ids.length} customers for "${last.query}". Ask the person which one is meant, then call new_order with that customerId.` };
        args = last.ids.length ? { ...args, customerId: last.ids[0] } : { ...args, newCustomerName: last.query };
      }
      // "Lakshmi 500 udhaar": a sum on credit with no items said. Items worked out from the sum ("8.333 kg rice") are sent back
      const lump = name === 'new_order' && !extra.sheet && !(int(args.creditAmount) > 0) && Array.isArray(args.items) && args.items.length ? counterRead()?.args?.creditAmount : null;
      if (lump) return { quiet: true, error: `The person put ${lump} rupees on the customer's account and named no items. Call new_order with creditAmount ${lump} and no items. Never work items out from a sum.` };
      // An item put in place of the one that was said (tea for coffee) is sent back once, to be looked at again
      const read =name === 'new_order' && !extra.sheet && !itemsChecked && Array.isArray(args.items) ? counterRead() : null;
      if (read?.heard?.length) {
        const mine = new Set(args.items.map((i) => int(i?.itemId)));
        const missed = read.heard.filter((id) => !mine.has(id));
        const swapped = [...mine].filter((id) => !read.heard.includes(id));
        const label = (ids) => ids.map((id) => `${data.services.find((s) => s.id === id)?.name_en ?? 'an unknown item'} (itemId ${id})`).join(', ');
        if (missed.length && swapped.length) {
          itemsChecked = true;
          return { quiet: true, error: `Check the items against what the person said. The app heard ${label(missed)} in it, and this order has ${label(swapped)} instead. Use the itemId of what was said. If the order is right as it is, call new_order again exactly the same.` };
        }
      }
      const heard = [...messages.filter((m) => m.role === 'user').map((m) => m.content)].join(' \n ');
      // What the Counter's rules hear of this shop's own details in the person's words: a tick is taken only when heard
      const about = ['new_order', 'edit_order'].includes(name) && detailKeys(business).length
        ? { heardRows: readDetails(heardLately(), business, data.live, spokenLang).rows, heardNow: readDetails(said, business, data.live, spokenLang).rows } : {};
      const out = known(args, data, { seen, heard }) ?? PREPARE[name](args, data, { day, business, lang: spokenLang, supplies, said, seen, turn, heard, ...about, ...extra });
      if (out.error) return out;
      // What is prepared in a new turn replaces what was waiting; several in one turn are saved together.
      // The same thing prepared twice in one turn is a correction of the first, never a second copy.
      if (!pending || pending.turn !== turn) pending = { turn, drafts: [] };
      pending.drafts = pending.drafts.filter((p) => targetOf(p.draft) !== targetOf(out.draft));
      pending.drafts.push({ draft: out.draft, line: out.line, ...(out.card ? { card: out.card } : {}) });
      const { draft, line, card, ...facts } = out;
      return { prepared: line, ...facts, next: facts.next ?? `Not saved yet. Read this back in one natural sentence${facts.inWords ? ', with the amounts as inWords gives them (never converted or rounded)' : ''}, and ask the person to say yes.` };
    }
    return { error: `There is no tool named ${name}.` };
  };
  // A plain yes or no to what is waiting is acted on at once; the model then only says what happened.
  if (pending && !answer) answer = plainAnswer(said);
  if (pending && (answer === 'yes' || answer === 'no')) {
    const name = answer === 'yes' ? 'confirm_save' : 'cancel_pending';
    const id = `call-answer-${turn}`;
    messages.push({ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name, arguments: '{}' } }] });
    messages.push({ role: 'tool', tool_call_id: id, content: JSON.stringify(run(name, {}, { person: true })) });
  }

  let rounds = 0;
  const deadline = Date.now() + TURN_MS; // every round of this turn, together
  const think = async () => {
    for (; rounds < MAX_ROUNDS; rounds++) {
      const system = { role: 'system', content: systemPrompt({ shopName, lang, day, data, business, spokenIn: mixOf(said, lang), spoke: spokenLang }) };
      const m = await chat([system, ...messages], tools, deadline);
      const calls = Array.isArray(m.tool_calls) ? m.tool_calls.filter((c) => c?.function?.name) : [];
      if (DEBUG) console.log(`[agent] ${calls.length ? calls.map((c) => `${c.function.name}(${c.function.arguments})`).join(' ; ') : `says: ${m.content}`}`);
      if (!calls.length) { rounds++; const words = spoken(m.content); messages.push({ role: 'assistant', content: words }); return words; }
      messages.push({ role: 'assistant', content: m.content ?? '', tool_calls: calls });
      for (const c of calls) {
        let args = {};
        try { args = JSON.parse(c.function.arguments || '{}') ?? {}; } catch { /* the tool says what is missing */ }
        messages.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(run(c.function.name, typeof args === 'object' ? args : {})) });
      }
    }
    return '';
  };
  let reply = await think();
  if (!reply) throw fail(502, 'agent_error', 'The assistant did not finish its answer. Please say it again.');
  // The reply is checked before it is said. A check that fails sends it back once, with a note saying why:
  //   - "saved" is said only when this turn saved something, and saving is offered only for what is prepared;
  //   - an order that was asked for is prepared, not only talked about;
  //   - a rupee amount is one the app gave, never the model's own sum.
  const sale = business.flow === 'sale';
  // Looking a name up (or adding the customer by themselves) is how an order starts; any other tool
  // means the sentence was taken as something else, and that reading is left alone.
  const onlyStarted = () => !saved && [...tried].every((t) => t === 'search_customers' || t === 'add_customer');
  const nobodyFound = () => lookedUp.length > 0 && !lookedUp.at(-1).ids.length;
  const asked = !answer && onlyStarted() ? counterRead() : null; // the Counter's reading, when the sentence reads as an order
  // Every number the app itself gave or was given in this talk: tool results, the person's words, the price list
  const madeUp = (text) => {
    const known = new Set([...messages.filter((m) => m.role === 'tool' || (m.role === 'user' && !m.content.startsWith(NOTE))).flatMap((m) => numbersIn(m.content)),
      ...numbersIn(groupNumbers(tokenize(said)).join(' ')), ...data.live.map((s) => String(s.price))]);
    return [...String(text).matchAll(MONEY_SAID)].map((m) => String(Number((m[1] ?? m[2]).replace(/,/g, '')))).filter((n) => !known.has(n));
  };
  // "Saved" (or "added", "changed") said when nothing was saved. What was prepared in this very turn and is
  // read back with "Shall I save it?" may be called added or changed: the question says it is not saved yet.
  // A bill made ready this turn ("Done, Ravi's bill is ready") is no claim of a save, unless it says saved
  const billReady = () => refs.find((r) => r.bill && !r.saved);
  const falselyClaims = (text) => !saved && claims(text, { asking: pending?.turn === turn && asksToSave(text) })
    && !(billReady() && !pending && !/\bsaved\b|सेव|సేవ్|சேமி|ಉಳಿಸ/i.test(text));
  const faults = (text) => ({ claimed: falselyClaims(text), idle: !saved && !pending && SAVE_TALK.test(text), made: madeUp(text) });

  // The Counter's reading can stand in for the model's only where the sentence stands by itself: nothing
  // was waiting, it does not answer a question, and it is for the one the model looked up (a new name the
  // model looked up too; nobody at all only when the model looked nobody up).
  const lastSaid = sess.messages.findLast((m) => m.role === 'assistant' && !m.tool_calls)?.content ?? '';
  const sameName = (a, b) => Boolean(canon(a)) && (similarity(canon(a), canon(b)) >= 0.72 || canon(b).includes(canon(a)));
  const sameWho = (a) => {
    if (a.newCustomerName) return lookedUp.some((l) => sameName(l.query, a.newCustomerName));
    const walkIn = !a.customerId || data.customers.find((c) => c.id === a.customerId)?.name === WALK_IN;
    return walkIn ? !lookedUp.length : !lookedUp.length || lookedUp.some((l) => l.ids.includes(a.customerId));
  };
  const standsAlone = Boolean(asked?.args) && !waitedAtStart && !/[?？]\s*$/.test(lastSaid) && sameWho(asked.args);
  // Plainly an order, and it was only talked about (or given a total of the model's own): it is prepared
  // the way the Counter's rules read it, and the model reads back what was prepared.
  const asTheCounterReads = async () => {
    // Over the counter, things said with no question are a sale, as at the Counter. Where work is taken in
    // for a customer, the model must also have stopped short: asked to save, found nobody, or made up a total.
    const hesitated = sale || claims(reply) || SAVE_TALK.test(reply) || nobodyFound() || madeUp(reply).length > 0;
    if (!standsAlone || !onlyStarted() || !hesitated) return false;
    if (asked.args.customerId) seen.customers.add(asked.args.customerId);
    const out = run('new_order', asked.args, { sheet: asked.sheet ?? [] });
    if (out.error) return false;
    if (messages.at(-1)?.role === 'assistant' && !messages.at(-1).tool_calls) messages.pop();
    const id = `call-counter-${turn}`;
    messages.push({ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name: 'new_order', arguments: JSON.stringify(asked.args) } }] });
    messages.push({ role: 'tool', tool_call_id: id, content: JSON.stringify(out) });
    const readBack = await think().catch(() => '');
    if (readBack && !falselyClaims(readBack)) reply = readBack;
    else {
      if (readBack) messages.pop();
      reply = NOT_SAVED.waiting[spokenLang] ?? NOT_SAVED.waiting.en;
      messages.push({ role: 'assistant', content: reply });
    }
    return true;
  };
  // "Add maggi 14 rupees", "add maggi 14, parle-g 10 and good day 30": items for the price list, plainly said, that the
  // model did not prepare (it talked, or looked a price up) are prepared the way the Counter reads them: each new
  // one with add_price_item, one already on the list with change_price. Then the model reads back what is waiting.
  const asThePriceListReads = async () => {
    if (saved || answer || waitedAtStart || [...tried].some((t) => PREPARE[t])) return false;
    let card = null;
    try { card = pricesSaid?.(said) ?? null; } catch { card = null; }
    if (!['add_service', 'set_price'].includes(card?.intent)) return false;
    const rows = card.list ?? [card];
    const calls = rows.map((r) => (r.serviceId ? ['change_price', { itemId: r.serviceId, price: r.price }] : ['add_price_item', { name: r.name, price: r.price }]));
    const results = calls.map(([name, args]) => run(name, args));
    if (results.some((o) => o.error)) { pending = null; return false; }
    if (messages.at(-1)?.role === 'assistant' && !messages.at(-1).tool_calls) messages.pop();
    const ids = calls.map((_, i) => `call-list-${turn}-${i}`);
    messages.push({ role: 'assistant', content: '', tool_calls: calls.map(([name, args], i) => ({ id: ids[i], type: 'function', function: { name, arguments: JSON.stringify(args) } })) });
    results.forEach((o, i) => messages.push({ role: 'tool', tool_call_id: ids[i], content: JSON.stringify(o) }));
    const readBack = await think().catch(() => '');
    if (readBack && !falselyClaims(readBack)) reply = readBack;
    else {
      if (readBack) messages.pop();
      reply = NOT_SAVED.waiting[spokenLang] ?? NOT_SAVED.waiting.en;
      messages.push({ role: 'assistant', content: reply });
    }
    return true;
  };
  const wantsOrder = Boolean(asked?.args) || (Boolean(asked) && nobodyFound());
  const fault = faults(reply);
  if (!(await asThePriceListReads()) && !(await asTheCounterReads()) && (fault.claimed || fault.idle || fault.made.length || wantsOrder)) {
    const first = reply;
    messages.pop();
    const told = [];
    if (!saved) told.push(`Nothing has been saved in this turn${pending ? '; a change is prepared and is waiting for the person to say yes' : ', and nothing is prepared: no prepare tool has been called'}. Do not say anything is saved, added or changed${pending ? '' : ', and do not offer to save what is not prepared'}.`);
    if (fault.made.length) told.push(`You said ${fault.made.join(' and ')} rupees, an amount no tool gave you: it was worked out or guessed. Never do that. Call the tool that gives the amount (price_of for what something costs, new_order for an order or a sale, list_orders or shop_summary for totals) and say the amount it returns. If no tool gives it, leave the amount out.`);
    if (asked) told.push(`The person's last message reads like ${sale ? 'a sale' : 'an order'} to take down, and new_order has not been called in this turn. If it is one, call new_order now, before you speak: with customerId when search_customers found the customer; with newCustomerName when it found nobody (never add the customer separately first)${sale ? '; with no customer at all when no name was said, which makes it a walk-in sale' : ''}.${pending ? ' If they are correcting or adding to what is waiting, call new_order again with the whole order as it should now be.' : ''} Do not ask for a phone number, an address, a date or an advance. Only if you cannot tell which item, or which of several customers, was meant, ask one short question about just that. If it is not ${sale ? 'a sale' : 'an order'} after all, just answer it.`);
    else if (!saved) told.push(pending ? 'Read back what is waiting and ask them to say yes.' : 'If the person asked for a change, call the prepare tool now; otherwise just answer them.');
    const note = { role: 'user', content: `${NOTE} ${told.join(' ')}` };
    messages.push(note);
    const again = await think().catch(() => '');
    messages.splice(messages.indexOf(note), 1);
    const after = again ? faults(again) : null;
    if (again && !after.claimed && after.made.length <= fault.made.length) reply = again;
    else {
      if (again) messages.pop();
      reply = billReady() && !pending ? BILL_READY[spokenLang] ?? BILL_READY.en
        : fault.claimed ? NOT_SAVED[pending ? 'waiting' : 'nothing'][spokenLang] ?? NOT_SAVED.nothing.en : first;
      messages.push({ role: 'assistant', content: reply });
    }
    await asTheCounterReads(); // still only talk, after being told
  }
  // A new order was said while an older change was still waiting, and nothing was prepared for it: the
  // older one is let go, so that a "yes" to this reply can never save something else.
  if (pending && pending.turn !== turn && asked && SAVE_TALK.test(reply)) pending = null;

  // The reply is in the language that was just spoken, whatever the talk before it was in. If it is not,
  // it is asked to say the same thing again in that language.
  if (offLanguage(reply, spokenLang)) {
    const note = { role: 'user', content: `${NOTE} The person spoke in ${mixOf(said, lang)}, and your answer was not in that. Say the same thing again, sentence for sentence, in ${mixOf(said, lang)}, with the same names and numbers, and nothing else. Do not call any tool.` };
    const at = messages.length - 1; // the reply being said again
    messages.push(note);
    const again = await think().catch(() => '');
    messages.splice(messages.indexOf(note), 1);
    if (again && !offLanguage(again, spokenLang) && !falselyClaims(again) && madeUp(again).length <= madeUp(reply).length) { messages.splice(at, 1); reply = again; }
    else if (again) messages.pop();
  }
  // What is said last of all, as the conversation will remember it
  const sayInstead = (words) => {
    const last = messages.findLast((m) => m.role === 'assistant' && !m.tool_calls && m.content === reply);
    if (last) last.content = words;
    reply = words;
  };
  // "Anything else you need?" at the end is left unsaid
  const ending = trimOffer(reply);
  if (ending && ending !== reply) sayInstead(ending);
  // A reply in Telugu, Hindi, Tamil or Kannada does not end on an English "Shall I save it?": that
  // question is put in the language that was spoken
  const closing = pending && ASK_SAVE[spokenLang] ? lastQuestion(reply) : null;
  if (closing?.rest && SAVE_TALK.test(closing.question) && !SCRIPTS.some(([, re]) => (closing.question.match(re) ?? []).length)) sayInstead(`${closing.rest} ${ASK_SAVE[spokenLang]}`);
  // Saved in this turn with nothing new waiting, and the reply still ends by asking whether to save:
  // that question is left unsaid (a "yes" to it would have nothing to save)
  const asks = saved && !pending ? lastQuestion(reply) : null;
  if (asks && SAVE_TALK.test(asks.question)) sayInstead(asks.rest);
  // A supplies order placed (or called off) is said with its number, and that the seller calls before coming,
  // whatever the model made of it; that sentence is the news, and needs no "Saved." before it
  const supplyNews = supplyDone.map((x) => (x.placed ? inLang(SUPPLY_PLACED, spokenLang)(x.placed.join(', '), x.seller) : inLang(SUPPLY_CANCELLED, spokenLang)(x.cancelled)));
  const numbered = (n) => new RegExp(`(^|\\D)${n}(\\D|$)`).test(reply);
  if (supplyNews.length && supplyDone.some((x) => !(x.placed ?? [x.cancelled]).every((n) => numbered(n)))) sayInstead(supplyNews.join(' '));
  // A save is always said, so nobody is left wondering whether it happened
  // (talk of saving with nothing new waiting is that save being told, however it is worded)
  else if (saved && !supplyDone.length && !claims(reply) && (pending || !SAVE_TALK.test(reply))) sayInstead([SAVED_WORD[langOf(reply, spokenLang)] ?? SAVED_WORD.en, reply].filter(Boolean).join(' '));

  // Only now is the conversation moved on: a turn that failed (or stopped for the owner PIN) can be said again.
  let keep = messages.slice(-KEEP_MESSAGES);
  while (keep.length && keep[0].role !== 'user') keep = keep.slice(1);
  Object.assign(sess, { messages: keep, pending, turn, seen });
  // A supplies order waiting is shown as a card of its own: cards[i] goes with pending[i] (null for a plain line)
  const cards = pending?.drafts.some((d) => d.card) ? pending.drafts.map((d) => d.card ?? null) : null;
  return { reply, lang: langOf(reply, lang), saved, refs, pending: pending ? pending.drafts.map((d) => d.line) : null, ...(cards ? { cards } : {}), steps,
    heard: { lang: langOf(said, lang), mixed: /^a mix/.test(mixOf(said, lang)) } };
}
