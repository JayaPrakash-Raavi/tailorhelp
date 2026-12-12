// The supplies marketplace: a shop orders what it needs (thread, engine oil, rice by the bag) from a
// partner seller, the seller delivers and collects the money, and pays VyapariHelp a commission on each
// sale. It has a database of its own beside accounts.db (market.db), as it spans shops: an order holds
// which shop it is for, and each shop sees only its own; each seller sees only the orders sent to it.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import path from 'node:path';
import { SELLERS, COMMISSION_PCT } from './supplies-data.js';

const dataDir = process.env.DATA_DIR || path.join(import.meta.dirname, '..', 'data');
const DEMO_PIN = String(process.env.SUPPLIER_DEMO_PIN || '1234'); // the made-up sellers' PIN, for the demo
const fail = (status, code, extra = {}) => Object.assign(new Error(code), { status, code, expose: true, extra });
export const STATUSES = ['placed', 'accepted', 'out', 'delivered', 'cancelled'];
const NEXT = { placed: ['accepted', 'cancelled'], accepted: ['out', 'cancelled'], out: ['delivered'], delivered: [], cancelled: [] };

let handle = null;
function db() {
  if (handle) return handle;
  mkdirSync(dataDir, { recursive: true });
  handle = new DatabaseSync(path.join(dataDir, 'market.db'));
  handle.exec(`PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS sellers (
      id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, business TEXT NOT NULL, name TEXT NOT NULL, area TEXT NOT NULL,
      phone TEXT NOT NULL UNIQUE, pin_hash TEXT NOT NULL, commission_pct REAL NOT NULL);
    CREATE TABLE IF NOT EXISTS supplies (
      id INTEGER PRIMARY KEY, seller_id INTEGER NOT NULL REFERENCES sellers (id), key TEXT NOT NULL, name_en TEXT NOT NULL,
      price INTEGER NOT NULL, use_json TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, UNIQUE (seller_id, key));
    CREATE TABLE IF NOT EXISTS supply_orders (
      id INTEGER PRIMARY KEY, shop TEXT NOT NULL, shop_name TEXT NOT NULL, shop_phone TEXT NOT NULL, seller_id INTEGER NOT NULL REFERENCES sellers (id),
      items_json TEXT NOT NULL, total INTEGER NOT NULL, commission INTEGER NOT NULL, pay TEXT NOT NULL, status TEXT NOT NULL,
      said TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS seller_sessions (token_hash TEXT PRIMARY KEY, seller_id INTEGER NOT NULL, expires_at INTEGER NOT NULL);`);
  seedSellers();
  return handle;
}

const hashPin = (pin) => { const salt = randomBytes(16).toString('hex'); return `${salt}:${scryptSync(String(pin), salt, 32).toString('hex')}`; };
function pinMatches(pin, stored) {
  const [salt, hash] = String(stored).split(':');
  const want = Buffer.from(hash ?? '', 'hex');
  const got = scryptSync(String(pin ?? ''), salt ?? '', 32);
  return want.length === got.length && timingSafeEqual(got, want);
}
const tokenHash = (t) => createHash('sha256').update(String(t)).digest('hex');

// The partner sellers and their price lists, made once; a price list is brought up to date at each start
function seedSellers() {
  for (const s of SELLERS) {
    let row = handle.prepare('SELECT id FROM sellers WHERE key = ?').get(s.key);
    if (!row) {
      const id = Number(handle.prepare('INSERT INTO sellers (key, business, name, area, phone, pin_hash, commission_pct) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(s.key, s.business, s.name, s.area, s.phone, hashPin(DEMO_PIN), COMMISSION_PCT).lastInsertRowid);
      row = { id };
    }
    for (const [key, name, price, use] of s.items) {
      handle.prepare(`INSERT INTO supplies (seller_id, key, name_en, price, use_json) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (seller_id, key) DO UPDATE SET name_en = excluded.name_en, use_json = excluded.use_json`)
        .run(row.id, key, name, price, JSON.stringify(use));
    }
  }
}

const sellerOf = (row) => row && ({ id: row.id, key: row.key, business: row.business, name: row.name, area: row.area, phone: row.phone, commissionPct: row.commission_pct });
const supplyOf = (row) => ({ id: row.id, sellerId: row.seller_id, key: row.key, name: row.name_en, price: row.price, use: JSON.parse(row.use_json) });
const orderOf = (row) => ({
  id: row.id, shopName: row.shop_name, shopPhone: row.shop_phone, sellerId: row.seller_id, items: JSON.parse(row.items_json),
  total: row.total, commission: row.commission, pay: row.pay, status: row.status, said: row.said ?? '', createdAt: row.created_at, updatedAt: row.updated_at,
});

// The sellers and price lists for a kind of shop
export function catalogFor(business) {
  const sellers = db().prepare('SELECT * FROM sellers WHERE business = ? ORDER BY id').all(business).map(sellerOf);
  const items = sellers.flatMap((s) => db().prepare('SELECT * FROM supplies WHERE seller_id = ? AND active = 1 ORDER BY id').all(s.id).map(supplyOf));
  return { sellers, items };
}

// What is running low: the shop's own work in the last two weeks, against how fast each supply is used.
// Not suggested again while an order with it is on its way, or was delivered in the last week.
export function runningLow(business, shop, soldItems) {
  const { items } = catalogFor(business);
  const recent = db().prepare("SELECT items_json, status, updated_at FROM supply_orders WHERE shop = ? AND status != 'cancelled'").all(shop)
    .filter((o) => o.status !== 'delivered' || Date.now() - o.updated_at < 7 * 864e5)
    .flatMap((o) => JSON.parse(o.items_json).map((i) => i.supplyId));
  return items.map((it) => {
    const used = soldItems.filter((s) => it.use.of === 'all' || it.use.of.includes(s.key)).reduce((n, s) => n + Number(s.qty || 0), 0);
    const need = Math.floor(used / it.use.per);
    return { supplyId: it.id, qty: need, used };
  }).filter((x) => x.qty > 0 && !recent.includes(x.supplyId)).sort((a, b) => b.used - a.used).slice(0, 4);
}

// A shop's order to one or more sellers: one order per seller, each priced from the seller's own list
export function placeOrder({ shop, shopName, shopPhone, business, lines, pay, said = '' }) {
  if (!Array.isArray(lines) || !lines.length) throw fail(400, 'missing', { fields: ['items'] });
  if (!['upi', 'cod'].includes(pay)) throw fail(400, 'missing', { fields: ['pay'] });
  const { items } = catalogFor(business);
  const bySeller = new Map();
  for (const l of lines.slice(0, 40)) {
    const it = items.find((x) => x.id === Number(l?.supplyId));
    const qty = Math.round(Number(l?.qty));
    if (!it || !(qty >= 1 && qty <= 999)) throw fail(400, 'missing', { fields: ['items'] });
    const list = bySeller.get(it.sellerId) ?? [];
    const same = list.find((x) => x.supplyId === it.id);
    if (same) same.qty += qty; else list.push({ supplyId: it.id, key: it.key, name: it.name, price: it.price, qty });
    bySeller.set(it.sellerId, list);
  }
  const now = Date.now();
  const placed = [];
  db().exec('BEGIN');
  try {
    for (const [sellerId, list] of bySeller) {
      const pct = db().prepare('SELECT commission_pct FROM sellers WHERE id = ?').get(sellerId).commission_pct;
      const total = list.reduce((n, x) => n + x.price * x.qty, 0);
      const id = Number(db().prepare(`INSERT INTO supply_orders (shop, shop_name, shop_phone, seller_id, items_json, total, commission, pay, status, said, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'placed', ?, ?, ?)`).run(shop, shopName, shopPhone ?? '', sellerId, JSON.stringify(list), total, Math.round(total * pct / 100), pay, String(said).slice(0, 300), now, now).lastInsertRowid);
      placed.push(id);
    }
    db().exec('COMMIT');
  } catch (e) { db().exec('ROLLBACK'); throw e; }
  return placed;
}

export const shopOrders = (shop) => db().prepare('SELECT * FROM supply_orders WHERE shop = ? ORDER BY id DESC LIMIT 50').all(shop).map(orderOf);

// The shop can call off an order the seller has not taken up yet
export function cancelByShop(shop, id) {
  const row = db().prepare('SELECT * FROM supply_orders WHERE id = ? AND shop = ?').get(Number(id), shop);
  if (!row) throw fail(404, 'not_found');
  if (row.status !== 'placed') throw fail(409, 'supply_taken', { status: row.status });
  db().prepare("UPDATE supply_orders SET status = 'cancelled', updated_at = ? WHERE id = ?").run(Date.now(), row.id);
}

// ------------------------------------------------------------------ the sellers' side
const tries = new Map();
export function sellerSignIn({ phone, pin }, caller = '') {
  const p = String(phone ?? '').replace(/\D/g, '').slice(-10);
  const key = `${p}|${caller}`;
  const w = tries.get(key);
  if (w && w.until > Date.now() && w.n >= 5) throw fail(429, 'signin_locked', { seconds: Math.ceil((w.until - Date.now()) / 1000) });
  const row = db().prepare('SELECT * FROM sellers WHERE phone = ?').get(p);
  if (!row || !pinMatches(pin, row.pin_hash)) {
    tries.set(key, w && w.until > Date.now() ? { n: w.n + 1, until: w.until } : { n: 1, until: Date.now() + 600000 });
    throw fail(403, 'signin_wrong');
  }
  tries.delete(key);
  const token = randomBytes(32).toString('base64url');
  db().prepare('INSERT INTO seller_sessions (token_hash, seller_id, expires_at) VALUES (?, ?, ?)').run(tokenHash(token), row.id, Date.now() + 30 * 864e5);
  return { seller: sellerOf(row), token };
}
export function sellerFor(token) {
  if (!token) return null;
  const s = db().prepare('SELECT seller_id FROM seller_sessions WHERE token_hash = ? AND expires_at > ?').get(tokenHash(token), Date.now());
  return s ? sellerOf(db().prepare('SELECT * FROM sellers WHERE id = ?').get(s.seller_id)) : null;
}
export const sellerSignOut = (token) => { if (token) db().prepare('DELETE FROM seller_sessions WHERE token_hash = ?').run(tokenHash(token)); };
export const sellerOrders = (sellerId) => db().prepare('SELECT * FROM supply_orders WHERE seller_id = ? ORDER BY id DESC LIMIT 100').all(sellerId).map(orderOf);

// An order moves on one step at a time; delivered means delivered and paid
export function sellerMove(sellerId, id, status) {
  const row = db().prepare('SELECT * FROM supply_orders WHERE id = ? AND seller_id = ?').get(Number(id), sellerId);
  if (!row) throw fail(404, 'not_found');
  if (!NEXT[row.status]?.includes(status)) throw fail(409, 'supply_step', { status: row.status });
  db().prepare('UPDATE supply_orders SET status = ?, updated_at = ? WHERE id = ?').run(status, Date.now(), row.id);
  return orderOf(db().prepare('SELECT * FROM supply_orders WHERE id = ?').get(row.id));
}

// What a seller has sold through VyapariHelp, and the commission on it (delivered orders only)
export function sellerLedger(sellerId) {
  const rows = db().prepare("SELECT total, commission, updated_at FROM supply_orders WHERE seller_id = ? AND status = 'delivered'").all(sellerId);
  const month = new Date(); month.setDate(1); month.setHours(0, 0, 0, 0);
  const sum = (list, k) => list.reduce((n, r) => n + r[k], 0);
  const thisMonth = rows.filter((r) => r.updated_at >= month.getTime());
  const pct = db().prepare('SELECT commission_pct FROM sellers WHERE id = ?').get(sellerId).commission_pct;
  return { pct, orders: rows.length, sales: sum(rows, 'total'), commission: sum(rows, 'commission'), monthSales: sum(thisMonth, 'total'), monthCommission: sum(thisMonth, 'commission') };
}
export const DEMO_SELLER_PIN = DEMO_PIN;

// The marketplace as a whole, for VyapariHelp's own dashboard: orders by status, what was sold and the
// commission earned on it (delivered orders), this month and in all, and each seller's share.
export function marketStats() {
  const month = new Date(); month.setDate(1); month.setHours(0, 0, 0, 0);
  const rows = db().prepare('SELECT o.*, s.name AS seller_name, s.business FROM supply_orders o JOIN sellers s ON s.id = o.seller_id ORDER BY o.id DESC').all();
  const delivered = rows.filter((r) => r.status === 'delivered');
  const sum = (list, k) => list.reduce((n, r) => n + r[k], 0);
  const byStatus = Object.fromEntries(STATUSES.map((st) => [st, rows.filter((r) => r.status === st).length]));
  const sellers = db().prepare('SELECT * FROM sellers ORDER BY id').all().map((s) => {
    const mine = delivered.filter((r) => r.seller_id === s.id);
    return { name: s.name, business: s.business, orders: rows.filter((r) => r.seller_id === s.id).length, delivered: mine.length, sales: sum(mine, 'total'), commission: sum(mine, 'commission') };
  }).filter((s) => s.orders > 0).sort((a, b) => b.sales - a.sales);
  const open = rows.filter((r) => ['placed', 'accepted', 'out'].includes(r.status));
  return {
    orders: rows.length, byStatus, shopsBuying: new Set(rows.map((r) => r.shop)).size,
    sales: sum(delivered, 'total'), commission: sum(delivered, 'commission'),
    monthSales: sum(delivered.filter((r) => r.updated_at >= month.getTime()), 'total'),
    monthCommission: sum(delivered.filter((r) => r.updated_at >= month.getTime()), 'commission'),
    pipeline: sum(open, 'total'), pipelineCommission: sum(open, 'commission'),
    sellers,
    recent: rows.slice(0, 8).map((r) => ({ id: r.id, shop: r.shop_name, seller: r.seller_name, total: r.total, commission: r.commission, status: r.status, at: r.created_at })),
  };
}
