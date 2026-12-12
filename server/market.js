// The supplies marketplace: a shop orders what it needs (thread, engine oil, rice by the bag) from a
// partner seller, the seller delivers and collects the money, and pays VyapariHelp a commission on each
// sale. It has a database of its own beside accounts.db (market.db), as it spans shops: an order holds
// which shop it is for, and each shop sees only its own; each seller sees only the orders sent to it.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import path from 'node:path';
import { SELLERS, COMMISSION_PCT } from './supplies-data.js';
import { isBusiness } from './businesses.js';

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
  // Sellers who sign up themselves: who runs it, their UPI ID, every kind of shop they supply (businesses,
  // comma-separated; business stays the first of them), and whether VyapariHelp has approved them yet.
  // The sellers made before this are the demo ones, and count as approved.
  const has = (table, column) => handle.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
  const add = (table, column, type) => { if (!has(table, column)) handle.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`); };
  add('sellers', 'status', "TEXT NOT NULL DEFAULT 'approved'");
  add('sellers', 'owner_name', "TEXT NOT NULL DEFAULT ''");
  add('sellers', 'upi', "TEXT NOT NULL DEFAULT ''");
  add('sellers', 'businesses', "TEXT NOT NULL DEFAULT ''");
  add('sellers', 'created_at', 'INTEGER NOT NULL DEFAULT 0');
  add('sellers', 'decided_at', 'INTEGER');
  // Who approved or rejected them: 'admin (session 1a2b3c4d)' (the server's log ties a session to the address
  // it signed in from) or 'admin (this computer)'
  add('sellers', 'decided_by', "TEXT NOT NULL DEFAULT ''");
  // An item on a seller's list is for one of their kinds of shop (business; '' for all of them), and is
  // either from the usual list for that kind (own = 0: its price can change, its name stays, so it is
  // named in every language) or one the seller added (own = 1: name, unit and price all theirs).
  add('supplies', 'business', "TEXT NOT NULL DEFAULT ''");
  add('supplies', 'own', 'INTEGER NOT NULL DEFAULT 0');
  seedSellers();
  handle.exec("UPDATE sellers SET businesses = business WHERE businesses = ''");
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
      const id = Number(handle.prepare("INSERT INTO sellers (key, business, businesses, name, area, phone, pin_hash, commission_pct, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?)")
        .run(s.key, s.business, s.business, s.name, s.area, s.phone, hashPin(DEMO_PIN), COMMISSION_PCT, Date.now()).lastInsertRowid);
      row = { id };
    }
    for (const [key, name, price, use] of s.items) {
      handle.prepare(`INSERT INTO supplies (seller_id, key, name_en, price, use_json) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (seller_id, key) DO UPDATE SET name_en = excluded.name_en, use_json = excluded.use_json`)
        .run(row.id, key, name, price, JSON.stringify(use));
    }
  }
}

const kindsOf = (row) => String(row.businesses || row.business).split(',').filter(Boolean);
const sellerOf = (row) => row && ({
  id: row.id, key: row.key, business: row.business, businesses: kindsOf(row), name: row.name, ownerName: row.owner_name ?? '', area: row.area, phone: row.phone,
  upi: row.upi ?? '', status: row.status ?? 'approved', createdAt: row.created_at ?? 0, commissionPct: row.commission_pct,
});
// A new seller's usual items are kept as "tailor.thread_black" (one seller may supply two kinds of shop that
// both buy rice); the item itself is "thread_black", which is what its drawing and the shop's page know.
const itemKey = (key) => String(key).slice(String(key).indexOf('.') + 1);
const supplyOf = (row) => ({ id: row.id, sellerId: row.seller_id, key: itemKey(row.key), name: row.name_en, price: row.price, use: JSON.parse(row.use_json),
  business: row.business ?? '', own: Boolean(row.own), active: Boolean(row.active) });
// The same thing from two sellers: the same name, whatever its case and spacing
const sameItem = (it) => it.name.toLowerCase().replace(/\s+/g, ' ').trim();
const orderOf = (row) => ({
  id: row.id, shopName: row.shop_name, shopPhone: row.shop_phone, sellerId: row.seller_id, items: JSON.parse(row.items_json),
  total: row.total, commission: row.commission, pay: row.pay, status: row.status, said: row.said ?? '', createdAt: row.created_at, updatedAt: row.updated_at,
});

// The sellers and price lists for a kind of shop. Only sellers VyapariHelp has approved are ever shown to shops.
// More than one seller for the same kind of shop: the shop still sees one list, not one per seller. Each item
// comes from the seller who asks the least for it (on a tie, the one who joined first), and the sellers named
// on the page are those with something on that list. So the Supplies page stays one short list, an order is
// split per seller as before (placeOrder), and a new seller wins a shop's orders with a better price.
export function catalogFor(business) {
  const approved = db().prepare("SELECT * FROM sellers WHERE status = 'approved' AND (',' || businesses || ',') LIKE ? ORDER BY id")
    .all(`%,${String(business).replace(/[%_,]/g, '')},%`).map(sellerOf);
  const offers = approved.flatMap((s) => db().prepare("SELECT * FROM supplies WHERE seller_id = ? AND active = 1 AND (business = '' OR business = ?) ORDER BY id")
    .all(s.id, business).map(supplyOf));
  const best = new Map();
  for (const it of offers) { const b = best.get(sameItem(it)); if (!b || it.price < b.price) best.set(sameItem(it), it); }
  const items = offers.filter((it) => best.get(sameItem(it)) === it);
  const sellers = approved.filter((s) => items.some((it) => it.sellerId === s.id));
  return { sellers, items };
}

// What is running low: the shop's own work in the last two weeks, against how fast each supply is used.
// Not suggested again while an order with it is on its way, or was delivered in the last week.
export function runningLow(business, shop, soldItems) {
  const { items } = catalogFor(business);
  const recent = db().prepare("SELECT items_json, status, updated_at FROM supply_orders WHERE shop = ? AND status != 'cancelled'").all(shop)
    .filter((o) => o.status !== 'delivered' || Date.now() - o.updated_at < 7 * 864e5)
    .flatMap((o) => JSON.parse(o.items_json).map((i) => i.supplyId));
  return items.filter((it) => it.use?.per > 0).map((it) => { // a seller's own item has no rate of use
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
const startSellerSession = (sellerId) => {
  const token = randomBytes(32).toString('base64url');
  db().prepare('INSERT INTO seller_sessions (token_hash, seller_id, expires_at) VALUES (?, ?, ?)').run(tokenHash(token), sellerId, Date.now() + 30 * 864e5);
  return token;
};

// ------------------------------------------------------------------ a seller signs up
// The usual items for a kind of shop, from the demo sellers' lists: a new seller's list starts from these
export const usualItems = (business) => SELLERS.filter((s) => s.business === business).flatMap((s) => s.items);
const clean = (v, most = 60) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, most);
const goodPhone = (p) => /^[6-9]\d{9}$/.test(p);
const goodPin = (v) => /^\d{4,8}$/.test(String(v ?? ''));
const goodUpi = (v) => /^[a-z0-9][a-z0-9._-]{1,255}@[a-z][a-z0-9]{1,63}$/i.test(v);
// Sign-ups are limited per caller (an internet address): SELLER_SIGNUPS_PER_HOUR new sellers an hour, so a
// script cannot fill the approval list. Asking which numbers are already sellers (a sign-up with a taken
// number) counts toward the same lockout as wrong sign-ins, per caller.
const SIGNUPS_PER_HOUR = Number(process.env.SELLER_SIGNUPS_PER_HOUR) > 0 ? Number(process.env.SELLER_SIGNUPS_PER_HOUR) : 5;
const PROBES = 20;
const signups = new Map(); // caller -> { n, until }
function locked(map, key, most) {
  const w = map.get(key);
  if (w && w.until > Date.now() && w.n >= most) throw fail(429, 'signin_locked', { seconds: Math.ceil((w.until - Date.now()) / 1000) });
}
function counted(map, key, ms) {
  const w = map.get(key);
  map.set(key, w && w.until > Date.now() ? { n: w.n + 1, until: w.until } : { n: 1, until: Date.now() + ms });
  if (map.size > 5000) for (const [k, v] of map) if (v.until <= Date.now()) map.delete(k);
}

// A new partner seller: waits for VyapariHelp's approval before any shop sees them; their price list starts
// as the usual items for the kinds of shop they supply, which they then price and trim (setPriceList).
export function sellerSignUp(body, caller = '') {
  const b = body ?? {};
  locked(signups, caller, SIGNUPS_PER_HOUR);
  const phone = String(b.phone ?? '').replace(/\D/g, '').slice(-10);
  const name = clean(b.name);
  const ownerName = clean(b.ownerName);
  const area = clean(b.area, 80);
  const kinds = [...new Set(Array.isArray(b.businesses) ? b.businesses.map(String) : [])].filter(isBusiness);
  const upi = clean(b.upi, 120).replace(/\s/g, '');
  const fields = [
    ...(name.length >= 2 ? [] : ['name']), ...(ownerName.length >= 2 ? [] : ['ownerName']), ...(goodPhone(phone) ? [] : ['phone']),
    ...(goodPin(b.pin) ? [] : ['pin']), ...(b.pinAgain === undefined || String(b.pinAgain) === String(b.pin) ? [] : ['pinAgain']),
    ...(area.length >= 2 ? [] : ['area']), ...(kinds.length ? [] : ['businesses']), ...(!upi || goodUpi(upi) ? [] : ['upi']), ...(b.agree === true ? [] : ['agree']),
  ];
  if (fields.length) throw fail(400, 'missing', { fields });
  locked(tries, `probe|${caller}`, PROBES);
  if (db().prepare('SELECT id FROM sellers WHERE phone = ?').get(phone)) {
    counted(tries, `probe|${caller}`, 600000);
    throw fail(409, 'phone_taken');
  }
  const now = Date.now();
  db().exec('BEGIN');
  let id;
  try {
    id = Number(db().prepare(`INSERT INTO sellers (key, business, businesses, name, owner_name, area, phone, pin_hash, commission_pct, upi, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`)
      .run(`p-${randomBytes(6).toString('hex')}`, kinds[0], kinds.join(','), name, ownerName, area, phone, hashPin(b.pin), COMMISSION_PCT, upi, now).lastInsertRowid);
    for (const kind of kinds) {
      for (const [key, itemName, price, use] of usualItems(kind)) {
        db().prepare('INSERT INTO supplies (seller_id, key, name_en, price, use_json, business, own) VALUES (?, ?, ?, ?, ?, ?, 0)')
          .run(id, `${kind}.${key}`, itemName, price, JSON.stringify(use), kind);
      }
    }
    db().exec('COMMIT');
  } catch (e) { db().exec('ROLLBACK'); throw e; }
  counted(signups, caller, 3600000);
  return { seller: sellerOf(db().prepare('SELECT * FROM sellers WHERE id = ?').get(id)), token: startSellerSession(id) };
}

// ------------------------------------------------------------------ a seller's own price list
export const priceList = (sellerId) => db().prepare('SELECT * FROM supplies WHERE seller_id = ? ORDER BY id').all(sellerId).map(supplyOf);

// The whole list as the seller left it: [{ id, price, on }] for what is on it already (an own item may also
// change its name and unit), and [{ name, unit, price, business }] for an item of their own. A usual item
// left out is switched off (never removed: its name and rate of use stay); an own item left out is removed.
// Nothing is saved unless every row is right; the rows that are not are named.
export function setPriceList(seller, rows) {
  if (!Array.isArray(rows) || rows.length > 300) throw fail(400, 'missing', { fields: ['items'] });
  const mine = new Map(priceList(seller.id).map((it) => [it.id, it]));
  const bad = [];
  const plan = rows.map((r, i) => {
    const price = Math.round(Number(r?.price));
    const was = r?.id != null ? mine.get(Number(r.id)) : null;
    if (r?.id != null && !was) { bad.push(i); return null; }
    const naming = !was || (was.own && r?.name !== undefined); // an own item sent without a name keeps the one it has
    const name = clean(r?.name, 60).replace(/[()（）]/g, '');
    const unit = clean(r?.unit, 24).replace(/[()（）]/g, '');
    if (!(price >= 1 && price <= 1e7) || (naming && name.length < 2)) { bad.push(i); return null; }
    const business = seller.businesses.includes(String(r?.business)) ? String(r.business) : (was?.business ?? '');
    return { was, price, on: r?.on !== false, nameEn: naming ? (unit ? `${name} (${unit})` : name) : null, business };
  });
  if (bad.length) throw fail(400, 'missing', { fields: ['items'], rows: bad });
  db().exec('BEGIN');
  try {
    const kept = new Set();
    for (const p of plan) {
      if (p.was) {
        kept.add(p.was.id);
        db().prepare('UPDATE supplies SET price = ?, active = ?, name_en = COALESCE(?, name_en) WHERE id = ?').run(p.price, p.on ? 1 : 0, p.nameEn, p.was.id);
      } else {
        db().prepare("INSERT INTO supplies (seller_id, key, name_en, price, use_json, active, business, own) VALUES (?, ?, ?, ?, 'null', ?, ?, 1)")
          .run(seller.id, `own-${randomBytes(5).toString('hex')}`, p.nameEn, p.price, p.on ? 1 : 0, p.business);
      }
    }
    for (const it of mine.values()) {
      if (kept.has(it.id)) continue;
      if (it.own) db().prepare('DELETE FROM supplies WHERE id = ?').run(it.id);
      else db().prepare('UPDATE supplies SET active = 0 WHERE id = ?').run(it.id);
    }
    db().exec('COMMIT');
  } catch (e) { db().exec('ROLLBACK'); throw e; }
  return priceList(seller.id);
}

// ------------------------------------------------------------------ VyapariHelp approves new sellers
export const SELLER_STATUSES = ['pending', 'approved', 'rejected'];
export function sellersByStatus(status) {
  if (!SELLER_STATUSES.includes(status)) throw fail(400, 'missing', { fields: ['status'] });
  return db().prepare('SELECT * FROM sellers WHERE status = ? ORDER BY created_at DESC, id DESC LIMIT 200').all(status).map((row) => {
    const items = priceList(row.id).filter((it) => it.active);
    const { phone, ...rest } = sellerOf(row);
    return { ...rest, phone, decidedAt: row.decided_at ?? null, decidedBy: row.decided_by || null, demo: SELLERS.some((s) => s.key === row.key), items: items.map(({ name, price, business, own }) => ({ name, price, business, own })) };
  });
}
export function setSellerStatus(id, status, by = '') {
  if (!SELLER_STATUSES.includes(status) || status === 'pending') throw fail(400, 'missing', { fields: ['status'] });
  const row = db().prepare('SELECT * FROM sellers WHERE id = ?').get(Number(id));
  if (!row) throw fail(404, 'not_found');
  db().prepare('UPDATE sellers SET status = ?, decided_at = ?, decided_by = ? WHERE id = ?').run(status, Date.now(), String(by).slice(0, 80), row.id);
  return sellerOf(db().prepare('SELECT * FROM sellers WHERE id = ?').get(row.id));
}
export const sellerCounts = () => Object.fromEntries(SELLER_STATUSES.map((st) => [st, db().prepare('SELECT COUNT(*) AS n FROM sellers WHERE status = ?').get(st).n]));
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
    sellers, partners: sellerCounts(),
    recent: rows.slice(0, 8).map((r) => ({ id: r.id, shop: r.shop_name, seller: r.seller_name, total: r.total, commission: r.commission, status: r.status, at: r.created_at })),
  };
}
