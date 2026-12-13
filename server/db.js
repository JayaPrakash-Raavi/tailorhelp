// A small SQLite database built into Node (node:sqlite), so the app needs no
// database server and no keys. Starts with made-up demo customers and orders.
//
// Every shop has its own database file. A request runs "inside" its owner's shop (inShop), and every
// function below then reads and writes that shop alone: there is no query that could reach another
// shop's customers or orders, because they are not in the same file. With SINGLE_SHOP=1 (one shop on
// one computer, no sign-in) the one shop is the file in the data folder, as it always was.
import { DatabaseSync } from 'node:sqlite';
import { AsyncLocalStorage } from 'node:async_hooks';
import { SQL_LINE_TOTAL, itemsTotal, baseName } from '../public/units.js';
import { normalize } from './text.js';
import { mkdirSync, readdirSync, rmSync, existsSync, statSync } from 'node:fs';
import { makeAutoincrement, raiseSequence } from './keep-ids.js';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { CUSTOMERS, MORE_CUSTOMERS } from './seed-data.js';
import { demoPlan } from './demo-data.js';
import { businessOf } from './businesses.js';
import { canon } from './text.js';
import { NEW_LANGS } from './more-langs.js';

const dataDir = process.env.DATA_DIR || path.join(import.meta.dirname, '..', 'data');
mkdirSync(dataDir, { recursive: true });

const shops = new Map(); // folder -> { db, photoDir, business }
const active = new AsyncLocalStorage();
let single = null;
// The shop this piece of work belongs to; outside any shop it is the single shop in the data folder.
const current = () => active.getStore() ?? (single ??= openShop(dataDir, 'tailor'));
// `db` is whichever shop's database is current, so the functions below need not know about shops.
export const db = new Proxy({}, {
  get(_, k) {
    const d = current().db;
    const v = d[k];
    return typeof v === 'function' ? v.bind(d) : v;
  },
});
export const inShop = (shop, fn) => active.run(shop, fn);
// A shop that is gone (a demo nobody used for a day): its database closed and its folder removed
export function removeShopFolder(dir) {
  if (!/^\d+(-\d+)?$/.test(String(dir ?? ''))) return;
  const key = path.resolve(path.join(dataDir, 'shops', String(dir)));
  const open = shops.get(key);
  if (open) { try { open.db.close(); } catch { /* already closed */ } shops.delete(key); }
  rmSync(key, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
}
export function shopOf(owner) {
  // Each of an owner's businesses has a folder of its own: "7" for their first, "7-12" for one added later.
  const dir = /^\d+(-\d+)?$/.test(String(owner.dir ?? '')) ? String(owner.dir) : String(Number(owner.id));
  const shop = openShop(path.join(dataDir, 'shops', dir), owner.business, { demo: owner.demo });
  shop.owner = { shopName: owner.shopName, phone: owner.phone, trial: Boolean(owner.trial), dir: String(owner.dir ?? owner.id) };
  return shop;
}
// A shop that is already there, for a share link (no sign-in): opened as it is, or null when its folder is gone.
// Never makes a folder or a database, and never changes who the open shop's owner is.
export function existingShop(dir, business) {
  if (!/^\d+(-\d+)?$/.test(String(dir ?? ''))) return null;
  const key = path.resolve(path.join(dataDir, 'shops', String(dir)));
  if (shops.has(key)) return shops.get(key);
  if (!existsSync(path.join(key, 'tailorhelp.db'))) return null;
  return openShop(key, business, { demo: false });
}
export const currentShop = () => current();
export const currentBusiness = () => businessOf(current().business);
// Order photos live beside the shop's database.
export const photoDir = () => current().photoDir;
const catalog = () => currentBusiness().catalog;

function openShop(dir, business, { demo = true } = {}) {
  const key = path.resolve(dir);
  if (shops.has(key)) return shops.get(key);
  mkdirSync(path.join(key, 'photos'), { recursive: true });
  const shop = { db: new DatabaseSync(path.join(key, 'tailorhelp.db')), photoDir: path.join(key, 'photos'), business: businessOf(business).key };
  shops.set(key, shop);
  try {
    active.run(shop, () => {
      db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
      db.exec(SCHEMA);
      addColumns();
      keepOrderIds(shop.db, path.join(key, 'photos'));
      if (!db.prepare('SELECT COUNT(*) AS n FROM services').get().n) {
        if (demo) seed();
        else tx(() => catalog().forEach((row, i) => insertService(row, i)));
      } else syncServices();
      if (businessOf(business).flow === 'sale') goodsService(); // there before any card can carry it (see goodsService)
      // Bills left from before the Voice Bill tab was folded into the Counter become orders now.
      tx(() => migrateVoiceBills());
    });
  } catch (e) {
    shops.delete(key);
    shop.db.close();
    throw e;
  }
  return shop;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, kind TEXT NOT NULL CHECK (kind IN ('garment', 'addon')),
  price INTEGER NOT NULL CHECK (price >= 0), name_en TEXT NOT NULL, name_te TEXT NOT NULL, name_hi TEXT NOT NULL,
  name_ta TEXT NOT NULL, keywords TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER NOT NULL REFERENCES customers (id),
  status TEXT NOT NULL DEFAULT 'received'
    CHECK (status IN ('received', 'cutting', 'stitching', 'ready', 'delivered', 'cancelled')),
  due_date TEXT, created_on TEXT NOT NULL, spoken TEXT);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  service_id INTEGER NOT NULL REFERENCES services (id), qty INTEGER NOT NULL CHECK (qty > 0),
  price INTEGER NOT NULL CHECK (price >= 0));
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount > 0), method TEXT NOT NULL CHECK (method IN ('cash', 'upi', 'card')),
  paid_on TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS measurements (
  id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers (id), garment TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'in' CHECK (unit IN ('in', 'cm')), values_json TEXT NOT NULL,
  version INTEGER NOT NULL, taken_on TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS history (
  id INTEGER PRIMARY KEY, at TEXT NOT NULL DEFAULT (datetime('now')), action TEXT NOT NULL, detail TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tailors (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS photos (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  file TEXT NOT NULL, taken_on TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- A token that lets a customer see one order without signing in: its receipt and its live status.
-- (Looked up through the global share_links table in accounts.db so the token resolves without a session.)
CREATE TABLE IF NOT EXISTS share_tokens (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT (datetime('now')));
-- What the counter read from a sentence, and what the owner saved after correcting it. Kept quietly, in
-- the shop's own database: the latest few teach the model this shop's way of speaking (second-read.js).
CREATE TABLE IF NOT EXISTS corrections (
  id INTEGER PRIMARY KEY, said TEXT NOT NULL, lang TEXT, said_on TEXT NOT NULL, read_json TEXT NOT NULL,
  saved_json TEXT NOT NULL, fields TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS voice_bills (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER REFERENCES customers (id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  fields_json TEXT NOT NULL DEFAULT '[]',
  items_json TEXT NOT NULL DEFAULT '[]',
  due_date TEXT,
  advance INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  spoken TEXT NOT NULL DEFAULT '',
  created_on TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

// An order's number is never given out again (keep-ids.js): a receipt link, a photo or a line in the history made
// for an order that was undone must never come to show the next order. A shop database from before this has its
// orders table rebuilt once, every row kept, and its count starts above every number it has used anywhere.
function keepOrderIds(handle, photos) {
  if (!makeAutoincrement(handle, 'orders')) return;
  const most = (sql) => Number(handle.prepare(sql).get()?.n ?? 0) || 0;
  let photoMost = 0;
  try { for (const f of readdirSync(photos)) photoMost = Math.max(photoMost, Number(/^(\d+)-/.exec(f)?.[1] ?? 0)); } catch { /* no photos yet */ }
  raiseSequence(handle, 'orders', Math.max(most('SELECT MAX(id) AS n FROM orders'), most('SELECT MAX(order_id) AS n FROM history'),
    most('SELECT MAX(order_id) AS n FROM share_tokens'), most('SELECT MAX(order_id) AS n FROM photos'), photoMost));
}

// Columns added after the first release: added in place, so an existing shop database keeps its data.
const addColumn = (table, column, type) => {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
};
function addColumns() {
addColumn('orders', 'discount', 'INTEGER NOT NULL DEFAULT 0');
addColumn('orders', 'trial_date', 'TEXT');
addColumn('orders', 'tailor_id', 'INTEGER REFERENCES tailors (id)');
addColumn('orders', 'notified_on', 'TEXT');
addColumn('history', 'order_id', 'INTEGER');
addColumn('services', 'wear', "TEXT NOT NULL DEFAULT 'all'");
addColumn('services', 'fields', "TEXT NOT NULL DEFAULT '[]'");
addColumn('customers', 'address', "TEXT NOT NULL DEFAULT ''");
addColumn('customers', 'notes', "TEXT NOT NULL DEFAULT ''");
addColumn('services', 'hidden', 'INTEGER NOT NULL DEFAULT 0'); // taken off the price list by the owner; old orders keep their lines
addColumn('services', 'name_kn', "TEXT NOT NULL DEFAULT ''"); // Kannada came later than the other four languages
  for (const l of NEW_LANGS) addColumn('services', `name_${l}`, "TEXT NOT NULL DEFAULT ''"); // and these later still
// A long dictation's measurements and style notes, grouped by dress: [{ category, label, value, unit, isNote }]
addColumn('orders', 'sheet_json', "TEXT NOT NULL DEFAULT '[]'");
// voice_bills is from the old Voice Bill tab. Its rows become orders at start-up (migrateVoiceBills),
// and the table stays so an older backup can still be restored.
addColumn('voice_bills', 'refined_text', "TEXT NOT NULL DEFAULT ''");
}

export function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const shift = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

// The newer languages' names sit on the row as row.more (businesses.js); each has its own column
const MORE_COLS = NEW_LANGS.map((l) => `name_${l}`);
const moreNames = (row) => NEW_LANGS.map((l) => String(row.more?.[l] || row[3]));
function insertService(row, sort) {
  const [key, kind, price, en, te, hi, ta, kw, wear = 'all', fields = [], kn = ''] = row;
  db.prepare(`INSERT INTO services (key, kind, price, name_en, name_te, name_hi, name_ta, name_kn, ${MORE_COLS.join(', ')}, keywords, sort, wear, fields) VALUES (${Array(12 + MORE_COLS.length).fill('?').join(', ')})`)
    .run(key, kind, price, en, te, hi, ta, kn, ...moreNames(row), JSON.stringify(kw), sort, wear, JSON.stringify(fields));
}

// A shop that started on an older version gets new garments added, and the words and fields of
// existing ones refreshed. Its own prices are left as they are.
function syncServices() {
  const have = new Map(db.prepare('SELECT key, id FROM services').all().map((s) => [s.key, s.id]));
  const update = db.prepare(`UPDATE services SET name_en = ?, name_te = ?, name_hi = ?, name_ta = ?, name_kn = ?, ${MORE_COLS.map((c) => `${c} = ?`).join(', ')}, keywords = ?, sort = ?, wear = ?, fields = ? WHERE key = ?`);
  catalog().forEach((row, i) => {
    const [key, , , en, te, hi, ta, kw, wear = 'all', fields = [], kn = ''] = row;
    if (have.has(key)) update.run(en, te, hi, ta, kn, ...moreNames(row), JSON.stringify(kw), i, wear, JSON.stringify(fields), key);
    else insertService(row, i);
  });
}

export function seed() {
  const today = localToday();
  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM share_tokens; DELETE FROM voice_bills; DELETE FROM payments; DELETE FROM photos; DELETE FROM order_items; DELETE FROM orders; DELETE FROM tailors; DELETE FROM measurements; DELETE FROM customers; DELETE FROM services; DELETE FROM history;');
    for (const f of readdirSync(photoDir())) rmSync(path.join(photoDir(), f), { force: true });
    // Putting the samples back is the one time order numbers start again from 1 (the samples are always orders
    // 1 to 6): everything that could name an old order (its receipt links, history, photos, payments) has just
    // gone with it, and a link from before links were tied to their orders is refused once its shop was renumbered.
    db.prepare("DELETE FROM sqlite_sequence WHERE name = 'orders'").run();
    setSetting('orders_renumbered_at', db.prepare("SELECT datetime('now') AS t").get().t);
    const addTailor = db.prepare('INSERT INTO tailors (name) VALUES (?)');
    const tailorIds = ['Ravi', 'Salma'].map((n) => Number(addTailor.run(n).lastInsertRowid));
    catalog().forEach((row, i) => insertService(row, i));
    if (currentBusiness().flow === 'sale') goodsService();
    const addCustomer = db.prepare('INSERT INTO customers (name, phone) VALUES (?, ?)');
    const ids = CUSTOMERS.map(([n, p]) => Number(addCustomer.run(n, p).lastInsertRowid));
    const sid = Object.fromEntries(db.prepare('SELECT key, id, price FROM services').all().map((s) => [s.key, s]));

    const business = currentBusiness();
    const keys = catalog().map((row) => row[0]);
    const k = (i) => keys[i % keys.length];
    const priceOf = (items) => items.reduce((sum, [key, qty]) => sum + sid[key].price * qty, 0);
    const part = (items, share) => Math.round(priceOf(items) * share);
    // Another kind of shop gets the same people with its own goods: jobs at every stage, or sales with
    // some paid and some on credit, so the first screen and "who owes money?" have something to show.
    const jobs = (rows) => rows.map(([c, status, due, items, share, method, tailor, ago]) => [ids[c], status, due, items, part(items, share), method, tailor === null ? null : tailorIds[tailor], ago]);
    const general = business.flow === 'job' ? jobs([
      [4, 'stitching', 0, [[k(0), 1]], 0.5, 'cash', 0, 3],
      [5, 'ready', 0, [[k(1), 2], [k(2), 1]], 0.5, 'upi', 1, 3],
      [3, 'cutting', -1, [[k(3), 1]], 0, 'cash', 0, 3],
      [6, 'received', 7, [[k(4), 1]], 0.5, 'upi', null, 0],
      [1, 'delivered', -2, [[k(5), 2]], 1, 'cash', 1, 3],
    ]) : jobs([
      [0, 'delivered', -1, [[k(0), 2], [k(1), 1]], 1, 'cash', null, 1],
      [1, 'delivered', -2, [[k(2), 1], [k(3), 1]], 0, 'cash', null, 2],
      [3, 'delivered', -3, [[k(0), 5]], 0.5, 'upi', null, 3],
      [6, 'delivered', 0, [[k(4), 2]], 1, 'upi', null, 0],
      [5, 'delivered', -1, [[k(1), 3]], 0, 'cash', null, 1],
    ]);
    const demo = business.key !== 'tailor' ? general : [
      // customer, status, due in days, items, paid, paid by, tailor, paid how many days ago
      // Fatima's order is a day late and Kavya paid today, so the first screen has something to show.
      [ids[4], 'stitching', 0, [['kurti', 1]], 200, 'cash', tailorIds[0], 3],
      [ids[5], 'ready', 0, [['blouse', 2], ['fall', 1]], 300, 'upi', tailorIds[1], 3],
      [ids[3], 'cutting', -1, [['churidar', 2]], 0, 'cash', tailorIds[0], 3],
      [ids[6], 'received', 7, [['lehenga', 1], ['embroidery', 1]], 1000, 'upi', null, 0],
      [ids[1], 'delivered', -2, [['alteration', 2]], 200, 'cash', tailorIds[1], 3],
      ...(ids[7] && sid.shirt && sid.pant ? [[ids[7], 'cutting', 5, [['shirt', 2], ['pant', 1]], 500, 'upi', tailorIds[0], 3]] : []),
    ];
    for (const [cid, status, due, items, paid, method, tailor, paidAgo] of demo) {
      const oid = Number(db.prepare('INSERT INTO orders (customer_id, status, due_date, created_on, tailor_id) VALUES (?, ?, ?, ?, ?)')
        .run(cid, status, shift(today, due), shift(today, -3), tailor).lastInsertRowid);
      for (const [key, qty] of items) {
        db.prepare('INSERT INTO order_items (order_id, service_id, qty, price) VALUES (?, ?, ?, ?)').run(oid, sid[key].id, qty, sid[key].price);
      }
      if (paid) db.prepare('INSERT INTO payments (order_id, amount, method, paid_on) VALUES (?, ?, ?, ?)').run(oid, paid, method, shift(today, -paidAgo));
    }
    if (business.measures) db.prepare('INSERT INTO measurements (customer_id, garment, unit, values_json, version, taken_on) VALUES (?, ?, ?, ?, ?, ?)')
      .run(ids[0], 'blouse', 'in', JSON.stringify({ chest: 34, waist: 30, length: 14, shoulder: 14 }), 1, shift(today, -30));
    if (business.measures && ids[7] && sid.shirt) {
      db.prepare('INSERT INTO measurements (customer_id, garment, unit, values_json, version, taken_on) VALUES (?, ?, ?, ?, ?, ?)')
        .run(ids[7], 'shirt', 'in', JSON.stringify({ chest: 40, waist: 36, length: 29, shoulder: 18, sleeve: 24, neck: 15.5 }), 1, shift(today, -60));
    }
    // After the samples above (orders 1 to 6, as they always were): a month of the shop's work, with more regulars
    // (demo-data.js). The same every time for the same kind of shop on the same day.
    const people = [...ids, ...MORE_CUSTOMERS.map(([n, p]) => Number(addCustomer.run(n, p).lastInsertRowid))];
    const addOrder = db.prepare('INSERT INTO orders (customer_id, status, due_date, created_on, tailor_id) VALUES (?, ?, ?, ?, ?)');
    const addLine = db.prepare('INSERT INTO order_items (order_id, service_id, qty, price) VALUES (?, ?, ?, ?)');
    const addPay = db.prepare('INSERT INTO payments (order_id, amount, method, paid_on) VALUES (?, ?, ?, ?)');
    const plan = demoPlan({ business: business.key, flow: business.flow, today,
      catalog: catalog().map((row) => ({ key: row[0], kind: row[1], price: sid[row[0]].price, name: row[3] })) });
    for (const o of plan) {
      const oid = Number(addOrder.run(people[o.c], o.status, o.due, o.created, o.worker === null ? null : tailorIds[o.worker]).lastInsertRowid);
      for (const [key, qty] of o.items) addLine.run(oid, sid[key].id, qty, sid[key].price);
      for (const [amount, method, day] of o.pays) addPay.run(oid, amount, method, day);
    }
    if (business.measures) {
      const measure = db.prepare('INSERT INTO measurements (customer_id, garment, unit, values_json, version, taken_on) VALUES (?, ?, ?, ?, ?, ?)');
      measure.run(people[13], 'blouse', 'in', JSON.stringify({ chest: 36, waist: 31, length: 15, shoulder: 14.5, sleeve: 11, neck: 7 }), 1, shift(today, -3));
      if (sid.shirt) measure.run(people[12], 'shirt', 'in', JSON.stringify({ chest: 42, waist: 38, length: 30, shoulder: 18.5, sleeve: 25, neck: 16 }), 1, shift(today, -40));
    }
    setSetting('sample_supplies', 'due'); // its supply orders to the demo sellers, put in by the server (a demo shop's only)
    setSetting('sample', '1'); // what is in the shop now is made up, until the owner starts fresh
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}


// The owner's own item is asked for by its name without the unit in brackets: "Ragi (kg)" is "half kg ragi".
// (Worked out as the list is read, so an item added before this was known is heard too.)
const heardAs = (s) => {
  const words = JSON.parse(s.keywords);
  const plain = s.key.startsWith('own_') ? normalize(baseName(s.name_en)) : '';
  return plain && !words.includes(plain) ? [plain, ...words] : words;
};
export const listServices = () => db.prepare('SELECT * FROM services ORDER BY sort').all()
  .map((s) => ({ ...s, keywords: heardAs(s), fields: JSON.parse(s.fields || '[]') }));

export const listCustomers = () => db.prepare('SELECT id, name, phone, address, notes FROM customers ORDER BY name').all();

export function listOrders() {
  const orders = db.prepare(`
    SELECT o.id, o.status, o.due_date AS dueDate, o.created_on AS createdOn, o.spoken,
           o.discount, o.trial_date AS trialDate, o.tailor_id AS tailorId, t.name AS tailor, o.notified_on AS notifiedOn,
           o.sheet_json AS sheetJson, c.id AS customerId, c.name AS customer, c.phone,
           COALESCE((SELECT SUM(${SQL_LINE_TOTAL}) FROM order_items WHERE order_id = o.id), 0) - o.discount AS total,
           COALESCE((SELECT SUM(amount) FROM payments WHERE order_id = o.id), 0) AS paid
    FROM orders o JOIN customers c ON c.id = o.customer_id LEFT JOIN tailors t ON t.id = o.tailor_id
    ORDER BY o.status IN ('delivered', 'cancelled'), o.due_date IS NULL, o.due_date, o.id DESC`).all();
  const items = db.prepare(`SELECT i.order_id AS orderId, i.qty, i.price, s.key, s.id AS serviceId
    FROM order_items i JOIN services s ON s.id = i.service_id ORDER BY i.id`).all();
  const photos = db.prepare('SELECT id, order_id AS orderId, file FROM photos ORDER BY id').all();
  return orders.map(({ sheetJson, ...o }) => ({
    ...o, sheet: JSON.parse(sheetJson || '[]'), balance: o.total - o.paid, items: items.filter((i) => i.orderId === o.id),
    photos: photos.filter((p) => p.orderId === o.id).map((p) => ({ id: p.id, url: `/photos/${p.file}` })),
  }));
}

export const listTailors = () => db.prepare(`SELECT t.id, t.name,
  (SELECT COUNT(*) FROM orders o WHERE o.tailor_id = t.id AND o.status NOT IN ('delivered', 'cancelled')) AS open
  FROM tailors t ORDER BY t.name`).all();
export const addTailor = (name) => Number(db.prepare('INSERT INTO tailors (name) VALUES (?)').run(name).lastInsertRowid);
export const setTailor = (orderId, tailorId) => db.prepare('UPDATE orders SET tailor_id = ? WHERE id = ?').run(tailorId, orderId);
export const setNotified = (orderId, day) => db.prepare('UPDATE orders SET notified_on = ? WHERE id = ?').run(day, orderId);
export const setOrderExtras = (orderId, { discount, trialDate }) =>
  db.prepare('UPDATE orders SET discount = ?, trial_date = ? WHERE id = ?').run(discount, trialDate || null, orderId);

export const addPhoto = (orderId, file, day) => Number(db.prepare('INSERT INTO photos (order_id, file, taken_on) VALUES (?, ?, ?)').run(orderId, file, day).lastInsertRowid);
export const getPhoto = (id) => db.prepare('SELECT id, order_id AS orderId, file FROM photos WHERE id = ?').get(id);
export const photoCount = (orderId) => Number(db.prepare('SELECT COUNT(*) AS n FROM photos WHERE order_id = ?').get(orderId).n);
// The bytes the shop's photos take on disk
export function photoBytes() {
  let n = 0;
  for (const f of readdirSync(photoDir())) { try { n += statSync(path.join(photoDir(), f)).size; } catch { /* removed meanwhile */ } }
  return n;
}
export const deletePhoto = (id) => db.prepare('DELETE FROM photos WHERE id = ?').run(id);

// Starting for real: the made-up customers, orders, money, measurements, staff and photos go; the
// price list stays as the owner has it (prices changed, items added), and so does the owner PIN.
export function clearSample() {
  tx(() => {
    db.exec('DELETE FROM share_tokens; DELETE FROM voice_bills; DELETE FROM payments; DELETE FROM photos; DELETE FROM order_items; DELETE FROM orders; DELETE FROM measurements; DELETE FROM customers; DELETE FROM tailors; DELETE FROM history;');
    setSetting('sample', '0');
  });
  for (const f of readdirSync(photoDir())) rmSync(path.join(photoDir(), f), { force: true });
}
// Whether the shop still holds the sample data. A shop filled before this was noted is known by the
// sample customers' made-up numbers.
export function hasSample() {
  const noted = getSetting('sample');
  if (noted !== null) return noted === '1';
  return Boolean(db.prepare("SELECT 1 FROM customers WHERE phone = '9876500001' LIMIT 1").get());
}
// A reading the owner corrected before saving. Only the latest 200 are kept.
const KEEP_CORRECTIONS = 200;
export function addCorrection({ said, lang = null, saidOn, read, saved, fields }) {
  db.prepare('INSERT INTO corrections (said, lang, said_on, read_json, saved_json, fields) VALUES (?, ?, ?, ?, ?, ?)')
    .run(String(said).slice(0, 1500), lang, saidOn, JSON.stringify(read), JSON.stringify(saved), fields.join(','));
  db.prepare('DELETE FROM corrections WHERE id NOT IN (SELECT id FROM corrections ORDER BY id DESC LIMIT ?)').run(KEEP_CORRECTIONS);
}
export const countCorrections = () => Number(db.prepare('SELECT COUNT(*) AS n FROM corrections').get().n);
export const listCorrections = (limit = 20) => db.prepare('SELECT * FROM corrections ORDER BY id DESC LIMIT ?').all(limit)
  .map((r) => ({ id: r.id, said: r.said, lang: r.lang, saidOn: r.said_on, read: JSON.parse(r.read_json), saved: JSON.parse(r.saved_json), fields: r.fields.split(',').filter(Boolean) }));

// A share token for one order: created on demand, reused if one already exists.
// One order with everything needed for a receipt or tracking page.
export function getOrder(orderId) {
  const o = db.prepare(`
    SELECT o.id, o.status, o.due_date AS dueDate, o.created_on AS createdOn, o.discount,
           c.name AS customer, c.phone,
           COALESCE((SELECT SUM(${SQL_LINE_TOTAL}) FROM order_items WHERE order_id = o.id), 0) - o.discount AS total,
           COALESCE((SELECT SUM(amount) FROM payments WHERE order_id = o.id), 0) AS paid
    FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id = ?`).get(orderId);
  if (!o) return null;
  const items = db.prepare(`SELECT i.qty, i.price, s.name_en, s.name_te, s.name_hi, s.name_ta, s.name_kn
    FROM order_items i JOIN services s ON s.id = i.service_id WHERE i.order_id = ? ORDER BY i.id`).all(orderId);
  const payments = db.prepare('SELECT amount, method, paid_on FROM payments WHERE order_id = ? ORDER BY id').all(orderId);
  return { ...o, balance: o.total - o.paid, items, payments };
}

export function shareToken(orderId) {
  const row = db.prepare('SELECT token FROM share_tokens WHERE order_id = ?').get(orderId);
  if (row) return row.token;
  const token = randomBytes(16).toString('base64url');
  db.prepare('INSERT INTO share_tokens (order_id, token) VALUES (?, ?)').run(orderId, token);
  return token;
}
// A link made before tokens were kept with their order (see serveSharePage), tied to its order from now on
export const bindShareToken = (orderId, token) => db.prepare('INSERT OR IGNORE INTO share_tokens (order_id, token) VALUES (?, ?)').run(orderId, token);
export function orderByToken(token) {
  const row = db.prepare('SELECT order_id FROM share_tokens WHERE token = ?').get(token);
  return row ? row.order_id : null;
}

export const getSetting = (key) => db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? null;
export const setSetting = (key, value) => (value === null
  ? db.prepare('DELETE FROM settings WHERE key = ?').run(key)
  : db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value));

// The latest changes, newest first: what "undo" by voice looks back through
export const recentChanges = (limit = 20) => db.prepare('SELECT id, at, action, detail, order_id AS orderId FROM history ORDER BY id DESC LIMIT ?').all(limit)
  .map((h) => ({ ...h, detail: JSON.parse(h.detail) }));

export const orderHistory = (orderId) => db.prepare('SELECT at, action, detail FROM history WHERE order_id = ? ORDER BY id').all(orderId)
  .map((h) => ({ at: h.at, action: h.action, detail: JSON.parse(h.detail) }));

// After a restore, photo files that no order points to any more are removed.
export function prunePhotoFiles() {
  const keep = new Set(db.prepare('SELECT file FROM photos').all().map((p) => p.file));
  for (const f of readdirSync(photoDir())) if (!keep.has(f)) rmSync(path.join(photoDir(), f), { force: true });
}

// Everything a shop has, for a backup file; and putting it back.
const TABLES = ['services', 'customers', 'tailors', 'orders', 'order_items', 'payments', 'measurements', 'photos', 'history', 'voice_bills'];
export const dump = () => Object.fromEntries(TABLES.map((t) => [t, db.prepare(`SELECT * FROM ${t}`).all()]));
const SAFE_FILE = /^[\w-]+\.(jpg|png|webp)$/;
export function load(data) {
  // A backup is a file someone hands us: a photo row may only name a plain file in the photo folder.
  if ((data.photos ?? []).some((p) => !SAFE_FILE.test(String(p?.file ?? '')))) throw new Error('bad photo file name');
  db.exec('DELETE FROM share_tokens'); // links given out before the restore open nothing: the orders are the backup's now
  for (const t of [...TABLES].reverse()) db.exec(`DELETE FROM ${t}`);
  for (const t of TABLES) {
    const rows = Array.isArray(data[t]) ? data[t] : [];
    const cols = db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
    for (const row of rows) {
      const keys = cols.filter((c) => c in row);
      db.prepare(`INSERT INTO ${t} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...keys.map((k) => row[k]));
    }
  }
  migrateVoiceBills(); // a backup from before the merge may still hold bills
}

export function latestMeasurements() {
  return db.prepare(`SELECT m.* FROM measurements m
    WHERE m.version = (SELECT MAX(version) FROM measurements WHERE customer_id = m.customer_id AND garment = m.garment)
    ORDER BY m.customer_id, m.garment`).all()
    .map((m) => ({ customerId: m.customer_id, garment: m.garment, unit: m.unit, values: JSON.parse(m.values_json), version: m.version, takenOn: m.taken_on }));
}

export const paymentsOn = (date) => db.prepare('SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE paid_on = ?').get(date).total;

export function tx(fn) {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export const log = (action, detail, orderId = null) =>
  db.prepare('INSERT INTO history (action, detail, order_id) VALUES (?, ?, ?)').run(action, JSON.stringify(detail), orderId);

export function createCustomer(name, phone, address = '', notes = '') {
  return Number(db.prepare('INSERT INTO customers (name, phone, address, notes) VALUES (?, ?, ?, ?)').run(name, phone || '', address || '', notes || '').lastInsertRowid);
}
export const updateCustomer = (id, { name, phone, address, notes }) =>
  db.prepare('UPDATE customers SET name = ?, phone = ?, address = ?, notes = ? WHERE id = ?').run(name, phone, address, notes, id);

export function createOrder({ customerId, items, dueDate, spoken, today, sheet = [] }) {
  const id = Number(db.prepare('INSERT INTO orders (customer_id, due_date, created_on, spoken, sheet_json) VALUES (?, ?, ?, ?, ?)')
    .run(customerId, dueDate || null, today, spoken || null, JSON.stringify(cleanSheet(sheet))).lastInsertRowid);
  const add = db.prepare('INSERT INTO order_items (order_id, service_id, qty, price) VALUES (?, ?, ?, ?)');
  for (const it of items) add.run(id, it.serviceId, it.qty, it.price);
  return id;
}

export const addPayment = (orderId, amount, method, today) =>
  Number(db.prepare('INSERT INTO payments (order_id, amount, method, paid_on) VALUES (?, ?, ?, ?)').run(orderId, amount, method, today).lastInsertRowid);

export const listPayments = () => db.prepare(`
  SELECT p.id, p.order_id AS orderId, p.amount, p.method, p.paid_on AS paidOn, c.id AS customerId, c.name AS customer
  FROM payments p JOIN orders o ON o.id = p.order_id JOIN customers c ON c.id = o.customer_id
  ORDER BY p.paid_on DESC, p.id DESC LIMIT 500`).all();

// Every payment in a period, for totals. Not capped like listPayments, so a busy month adds up.
export const paymentsBetween = (from, to) => db.prepare(
  'SELECT amount, method FROM payments WHERE paid_on >= ? AND paid_on <= ?').all(from, to);

// Payments in a period with the day their order was taken: money for an earlier day's sale is credit collected
export const paymentsWithOrders = (from, to) => db.prepare(`SELECT p.amount, p.method, p.paid_on AS paidOn, o.created_on AS createdOn, p.order_id AS orderId
  FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.paid_on >= ? AND p.paid_on <= ?`).all(from, to);
// What each order had paid on the day it was taken: the rest of it was given on credit
export const paidOnTheDay = () => new Map(db.prepare(`SELECT p.order_id AS id, SUM(p.amount) AS n FROM payments p JOIN orders o ON o.id = p.order_id
  WHERE p.paid_on = o.created_on GROUP BY p.order_id`).all().map((r) => [r.id, Number(r.n)]));

export const deletePayment =(id) => db.prepare('DELETE FROM payments WHERE id = ?').run(id);

// Changes who the order is for, its due date and its items. Payments stay with the order.
export function updateOrder(orderId, { customerId, dueDate, items, sheet }) {
  db.prepare('UPDATE orders SET customer_id = ?, due_date = ? WHERE id = ?').run(customerId, dueDate || null, orderId);
  if (sheet !== undefined) db.prepare('UPDATE orders SET sheet_json = ? WHERE id = ?').run(JSON.stringify(cleanSheet(sheet)), orderId);
  db.prepare('DELETE FROM order_items WHERE order_id = ?').run(orderId);
  const add = db.prepare('INSERT INTO order_items (order_id, service_id, qty, price) VALUES (?, ?, ?, ?)');
  for (const it of items) add.run(orderId, it.serviceId, it.qty, it.price);
}

export const setPrice = (serviceId, price) => db.prepare('UPDATE services SET price = ? WHERE id = ?').run(price, serviceId);

// The owner's own items: work or goods the ready-made list does not have. Their key starts with
// "own_", the name is the same in every language (it is the owner's word), and a later version of
// the ready-made list never touches them.
export const OWN_ITEM = 'own_';
export function addService(name, price, keywords, names = null) {
  const rows = db.prepare('SELECT key, sort FROM services').all();
  const top = rows.reduce((m, r) => Math.max(m, r.sort), 0);
  const last = rows.filter((r) => r.key.startsWith(OWN_ITEM)).reduce((m, r) => Math.max(m, Number(r.key.slice(OWN_ITEM.length)) || 0), 0);
  const key = `${OWN_ITEM}${last + 1}`;
  // From a photographed price list the item carries its name in each language; said or typed, one name serves all.
  const n = { en: name, te: name, hi: name, ta: name, kn: name, ...(names ?? {}) };
  const row = [key, 'garment', price, n.en, n.te, n.hi, n.ta, keywords, 'all', [], n.kn];
  row.more = Object.fromEntries(NEW_LANGS.map((l) => [l, n[l] || name]));
  insertService(row, top + 1);
  return db.prepare('SELECT id FROM services WHERE key = ?').get(key).id;
}
// "Lakshmi 500 udhaar": money owed with no items named goes on the customer's account as one line of "Goods" for
// that sum. The line's item is made the first time it is needed and kept off the price list (hidden, and never
// offered back), so it is never heard in a sentence or sold by itself.
export const GOODS = 'goods';
const GOODS_NAMES = { en: 'Goods', te: 'సామాను', hi: 'सामान', ta: 'பொருட்கள்', kn: 'ಸಾಮಾನು', bn: 'জিনিসপত্র', mr: 'सामान', gu: 'સામાન', ml: 'സാധനങ്ങൾ', pa: 'ਸਾਮਾਨ', or: 'ଜିନିଷପତ୍ର' };
export function goodsService() {
  const have = db.prepare('SELECT id FROM services WHERE key = ?').get(GOODS);
  if (have) return have.id;
  const top = Number(db.prepare('SELECT COALESCE(MAX(sort), 0) AS n FROM services').get().n);
  const n = GOODS_NAMES;
  const row = [GOODS, 'garment', 0, n.en, n.te, n.hi, n.ta, [], 'all', [], n.kn];
  row.more = Object.fromEntries(NEW_LANGS.map((l) => [l, n[l]]));
  insertService(row, top + 1);
  db.prepare('UPDATE services SET hidden = 1 WHERE key = ?').run(GOODS);
  return db.prepare('SELECT id FROM services WHERE key = ?').get(GOODS).id;
}
// The owner's own item under a new name: one name serves every language, as when it was added.
export function renameService(serviceId, name, keywords) {
  db.prepare(`UPDATE services SET name_en = ?, name_te = ?, name_hi = ?, name_ta = ?, name_kn = ?, ${MORE_COLS.map((c) => `${c} = ?`).join(', ')}, keywords = ? WHERE id = ?`)
    .run(name, name, name, name, name, ...MORE_COLS.map(() => name), JSON.stringify(keywords), serviceId);
}
// An item that is on an order (or has measurements) stays, so old orders keep their lines.
export const serviceInUse = (s) => Boolean(db.prepare('SELECT 1 FROM order_items WHERE service_id = ? LIMIT 1').get(s.id)
  || db.prepare('SELECT 1 FROM measurements WHERE garment = ? LIMIT 1').get(s.key));
export const removeService = (serviceId) => db.prepare('DELETE FROM services WHERE id = ?').run(serviceId);
export const setHidden = (serviceId, hidden) => db.prepare('UPDATE services SET hidden = ? WHERE id = ?').run(hidden ? 1 : 0, serviceId);

export const setStatus = (orderId, status) => db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, orderId);

// A new version keeps the fields that were not said again, so "length 15" alone does not
// wipe the chest and waist taken last time. A change of unit starts afresh.
export function addMeasurement({ customerId, garment, unit, values, today }) {
  const last = db.prepare('SELECT unit, values_json, version FROM measurements WHERE customer_id = ? AND garment = ? ORDER BY version DESC LIMIT 1').get(customerId, garment);
  const merged = last && last.unit === unit ? { ...JSON.parse(last.values_json), ...values } : values;
  const v = (last?.version ?? 0) + 1;
  db.prepare('INSERT INTO measurements (customer_id, garment, unit, values_json, version, taken_on) VALUES (?, ?, ?, ?, ?, ?)')
    .run(customerId, garment, unit, JSON.stringify(merged), v, today);
  return v;
}

// Undo of an order taken by mistake: removes it with its items and payments, as if never said.
export function deleteOrder(orderId) {
  db.prepare('DELETE FROM share_tokens WHERE order_id = ?').run(orderId); // its receipt and tracking links open nothing now
  db.prepare('DELETE FROM payments WHERE order_id = ?').run(orderId);
  db.prepare('DELETE FROM order_items WHERE order_id = ?').run(orderId);
  db.prepare('DELETE FROM orders WHERE id = ?').run(orderId);
}

// What a dictation sheet may hold: short strings only, and not too many rows.
export function cleanSheet(list) {
  const str = (v, n) => (['string', 'number'].includes(typeof v) ? String(v) : '').trim().slice(0, n);
  return (Array.isArray(list) ? list : []).slice(0, 80).map((f) => ({
    category: str(f?.category, 40), label: str(f?.label, 60), value: str(f?.value, 80),
    unit: ['in', 'cm'].includes(f?.unit) ? f.unit : '', ...(f?.isNote ? { isNote: true } : {}),
    // a shop's own details ("vehicle", "parcel") carry their key, so the card finds them again
    ...(/^[a-z_]{2,24}$/.test(String(f?.key ?? '')) ? { key: f.key } : {}),
  })).filter((f) => f.label);
}

// A customer for a name and phone said in a dictation: matched by phone, then by name in any script, or created.
export function syncVoiceCustomer(name, phone) {
  const cleanName = String(name ?? '').trim().slice(0, 80);
  const cleanPhone = String(phone ?? '').replace(/[^\d+ ]/g, '').slice(0, 15);
  const p10 = cleanPhone.replace(/\D/g, '').slice(-10);
  const all = listCustomers();
  const byPhone = p10.length === 10 ? all.find((c) => c.phone.replace(/\D/g, '').slice(-10) === p10) : null;
  const cleanCanon = cleanName ? canon(cleanName).replace(/u$/, '') : '';
  const byName = cleanName
    ? all.find((c) => c.name.trim().toLowerCase() === cleanName.toLowerCase()
      || (cleanCanon.length >= 2 && canon(c.name).replace(/u$/, '') === cleanCanon))
    : null;
  const hit = byPhone || byName;
  if (hit) {
    if (cleanPhone && !hit.phone) db.prepare('UPDATE customers SET phone = ? WHERE id = ?').run(cleanPhone, hit.id);
    return hit.id;
  }
  if (!cleanName) return null;
  return createCustomer(cleanName, cleanPhone);
}

// Bills from the old Voice Bill tab become ordinary orders, so they show in Orders, dues, payments and
// Shop Insights. Each bill's measurements and notes go onto the order, and its advance becomes a payment.
export function migrateVoiceBills() {
  const rows = db.prepare('SELECT * FROM voice_bills ORDER BY id').all();
  const serviceIds = new Set(db.prepare('SELECT id FROM services').all().map((s) => s.id));
  for (const r of rows) {
    const items = JSON.parse(r.items_json || '[]')
      .filter((it) => serviceIds.has(Number(it?.serviceId)) && Number(it?.qty) > 0)
      .map((it) => ({ serviceId: Number(it.serviceId), qty: Math.max(1, Math.round(Number(it.qty))), price: Math.max(0, Math.round(Number(it.price) || 0)) }));
    const known = r.customer_id && db.prepare('SELECT id FROM customers WHERE id = ?').get(r.customer_id)?.id;
    const customerId = known || syncVoiceCustomer(r.customer_name, r.phone) || createCustomer('Walk-in Customer', '');
    const day = r.created_on || localToday();
    const id = createOrder({ customerId, items, dueDate: r.due_date, spoken: r.spoken, today: day, sheet: JSON.parse(r.fields_json || '[]') });
    const total = itemsTotal(items);
    const advance = Math.min(Math.max(0, Math.round(Number(r.advance) || 0)), total);
    if (advance > 0) addPayment(id, advance, 'cash', day);
    log('order.create', { id, customerId, items, advance, spoken: r.spoken, fromBill: r.id }, id);
    db.prepare('DELETE FROM voice_bills WHERE id = ?').run(r.id);
  }
  return rows.length;
}

