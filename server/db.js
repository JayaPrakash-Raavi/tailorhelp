// A small SQLite database built into Node (node:sqlite), so the app needs no
// database server and no keys. Starts with made-up demo customers and orders.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { SERVICES, CUSTOMERS } from './seed-data.js';
import { canon } from './text.js';

const dataDir = process.env.DATA_DIR || path.join(import.meta.dirname, '..', 'data');
mkdirSync(dataDir, { recursive: true });
export const db = new DatabaseSync(path.join(dataDir, 'tailorhelp.db'));
db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');

db.exec(`
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, kind TEXT NOT NULL CHECK (kind IN ('garment', 'addon')),
  price INTEGER NOT NULL CHECK (price >= 0), name_en TEXT NOT NULL, name_te TEXT NOT NULL, name_hi TEXT NOT NULL,
  name_ta TEXT NOT NULL, keywords TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers (id),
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
`);

// Columns added after the first release: added in place, so an existing shop database keeps its data.
const addColumn = (table, column, type) => {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
};
addColumn('orders', 'discount', 'INTEGER NOT NULL DEFAULT 0');
addColumn('orders', 'trial_date', 'TEXT');
addColumn('orders', 'tailor_id', 'INTEGER REFERENCES tailors (id)');
addColumn('orders', 'notified_on', 'TEXT');
addColumn('history', 'order_id', 'INTEGER');
addColumn('services', 'wear', "TEXT NOT NULL DEFAULT 'all'");
addColumn('services', 'fields', "TEXT NOT NULL DEFAULT '[]'");
// A long dictation's measurements and style notes, grouped by dress: [{ category, label, value, unit, isNote }]
addColumn('orders', 'sheet_json', "TEXT NOT NULL DEFAULT '[]'");
// voice_bills is from the old Voice Bill tab. Its rows become orders at start-up (migrateVoiceBills),
// and the table stays so an older backup can still be restored.
addColumn('voice_bills', 'refined_text', "TEXT NOT NULL DEFAULT ''");

export const photoDir = path.join(dataDir, 'photos');
mkdirSync(photoDir, { recursive: true });

export function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const shift = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

function insertService([key, kind, price, en, te, hi, ta, kw, wear = 'all', fields = []], sort) {
  db.prepare('INSERT INTO services (key, kind, price, name_en, name_te, name_hi, name_ta, keywords, sort, wear, fields) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(key, kind, price, en, te, hi, ta, JSON.stringify(kw), sort, wear, JSON.stringify(fields));
}

// A shop that started on an older version gets new garments added, and the words and fields of
// existing ones refreshed. Its own prices are left as they are.
function syncServices() {
  const have = new Map(db.prepare('SELECT key, id FROM services').all().map((s) => [s.key, s.id]));
  const update = db.prepare('UPDATE services SET name_en = ?, name_te = ?, name_hi = ?, name_ta = ?, keywords = ?, sort = ?, wear = ?, fields = ? WHERE key = ?');
  SERVICES.forEach((row, i) => {
    const [key, , , en, te, hi, ta, kw, wear = 'all', fields = []] = row;
    if (have.has(key)) update.run(en, te, hi, ta, JSON.stringify(kw), i, wear, JSON.stringify(fields), key);
    else insertService(row, i);
  });
}

export function seed() {
  const today = localToday();
  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM voice_bills; DELETE FROM payments; DELETE FROM photos; DELETE FROM order_items; DELETE FROM orders; DELETE FROM tailors; DELETE FROM measurements; DELETE FROM customers; DELETE FROM services; DELETE FROM history;');
    for (const f of readdirSync(photoDir)) rmSync(path.join(photoDir, f), { force: true });
    const addTailor = db.prepare('INSERT INTO tailors (name) VALUES (?)');
    const tailorIds = ['Ravi', 'Salma'].map((n) => Number(addTailor.run(n).lastInsertRowid));
    SERVICES.forEach((row, i) => insertService(row, i));
    const addCustomer = db.prepare('INSERT INTO customers (name, phone) VALUES (?, ?)');
    const ids = CUSTOMERS.map(([n, p]) => Number(addCustomer.run(n, p).lastInsertRowid));
    const sid = Object.fromEntries(db.prepare('SELECT key, id, price FROM services').all().map((s) => [s.key, s]));

    const demo = [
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
    db.prepare('INSERT INTO measurements (customer_id, garment, unit, values_json, version, taken_on) VALUES (?, ?, ?, ?, ?, ?)')
      .run(ids[0], 'blouse', 'in', JSON.stringify({ chest: 34, waist: 30, length: 14, shoulder: 14 }), 1, shift(today, -30));
    if (ids[7] && sid.shirt) {
      db.prepare('INSERT INTO measurements (customer_id, garment, unit, values_json, version, taken_on) VALUES (?, ?, ?, ?, ?, ?)')
        .run(ids[7], 'shirt', 'in', JSON.stringify({ chest: 40, waist: 36, length: 29, shoulder: 18, sleeve: 24, neck: 15.5 }), 1, shift(today, -60));
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

if (!db.prepare('SELECT COUNT(*) AS n FROM services').get().n) seed();
else syncServices();

export const listServices = () => db.prepare('SELECT * FROM services ORDER BY sort').all()
  .map((s) => ({ ...s, keywords: JSON.parse(s.keywords), fields: JSON.parse(s.fields || '[]') }));

export const listCustomers = () => db.prepare('SELECT id, name, phone FROM customers ORDER BY name').all();

export function listOrders() {
  const orders = db.prepare(`
    SELECT o.id, o.status, o.due_date AS dueDate, o.created_on AS createdOn, o.spoken,
           o.discount, o.trial_date AS trialDate, o.tailor_id AS tailorId, t.name AS tailor, o.notified_on AS notifiedOn,
           o.sheet_json AS sheetJson, c.id AS customerId, c.name AS customer, c.phone,
           COALESCE((SELECT SUM(qty * price) FROM order_items WHERE order_id = o.id), 0) - o.discount AS total,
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
export const deletePhoto = (id) => db.prepare('DELETE FROM photos WHERE id = ?').run(id);

export const getSetting = (key) => db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? null;
export const setSetting = (key, value) => (value === null
  ? db.prepare('DELETE FROM settings WHERE key = ?').run(key)
  : db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value));

export const orderHistory = (orderId) => db.prepare('SELECT at, action, detail FROM history WHERE order_id = ? ORDER BY id').all(orderId)
  .map((h) => ({ at: h.at, action: h.action, detail: JSON.parse(h.detail) }));

// After a restore, photo files that no order points to any more are removed.
export function prunePhotoFiles() {
  const keep = new Set(db.prepare('SELECT file FROM photos').all().map((p) => p.file));
  for (const f of readdirSync(photoDir)) if (!keep.has(f)) rmSync(path.join(photoDir, f), { force: true });
}

// Everything a shop has, for a backup file; and putting it back.
const TABLES = ['services', 'customers', 'tailors', 'orders', 'order_items', 'payments', 'measurements', 'photos', 'history', 'voice_bills'];
export const dump = () => Object.fromEntries(TABLES.map((t) => [t, db.prepare(`SELECT * FROM ${t}`).all()]));
const SAFE_FILE = /^[\w-]+\.(jpg|png|webp)$/;
export function load(data) {
  // A backup is a file someone hands us: a photo row may only name a plain file in the photo folder.
  if ((data.photos ?? []).some((p) => !SAFE_FILE.test(String(p?.file ?? '')))) throw new Error('bad photo file name');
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

export function createCustomer(name, phone) {
  return Number(db.prepare('INSERT INTO customers (name, phone) VALUES (?, ?)').run(name, phone || '').lastInsertRowid);
}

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

export const deletePayment =(id) => db.prepare('DELETE FROM payments WHERE id = ?').run(id);

// Changes who the order is for, its due date and its items. Payments stay with the order.
export function updateOrder(orderId, { customerId, dueDate, items }) {
  db.prepare('UPDATE orders SET customer_id = ?, due_date = ? WHERE id = ?').run(customerId, dueDate || null, orderId);
  db.prepare('DELETE FROM order_items WHERE order_id = ?').run(orderId);
  const add = db.prepare('INSERT INTO order_items (order_id, service_id, qty, price) VALUES (?, ?, ?, ?)');
  for (const it of items) add.run(orderId, it.serviceId, it.qty, it.price);
}

export const setPrice = (serviceId, price) => db.prepare('UPDATE services SET price = ? WHERE id = ?').run(price, serviceId);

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
  db.prepare('DELETE FROM payments WHERE order_id = ?').run(orderId);
  db.prepare('DELETE FROM order_items WHERE order_id = ?').run(orderId);
  db.prepare('DELETE FROM orders WHERE id = ?').run(orderId);
}

// What a dictation sheet may hold: short strings only, and not too many rows.
export function cleanSheet(list) {
  const str = (v, n) => String(v ?? '').trim().slice(0, n);
  return (Array.isArray(list) ? list : []).slice(0, 80).map((f) => ({
    category: str(f?.category, 40), label: str(f?.label, 60), value: str(f?.value, 80),
    unit: ['in', 'cm'].includes(f?.unit) ? f.unit : '', ...(f?.isNote ? { isNote: true } : {}),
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
      .map((it) => ({ serviceId: Number(it.serviceId), qty: Math.round(Number(it.qty)), price: Math.max(0, Math.round(Number(it.price) || 0)) }));
    const known = r.customer_id && db.prepare('SELECT id FROM customers WHERE id = ?').get(r.customer_id)?.id;
    const customerId = known || syncVoiceCustomer(r.customer_name, r.phone) || createCustomer('Walk-in Customer', '');
    const day = r.created_on || localToday();
    const id = createOrder({ customerId, items, dueDate: r.due_date, spoken: r.spoken, today: day, sheet: JSON.parse(r.fields_json || '[]') });
    const total = items.reduce((s, it) => s + it.qty * it.price, 0);
    const advance = Math.min(Math.max(0, Math.round(Number(r.advance) || 0)), total);
    if (advance > 0) addPayment(id, advance, 'cash', day);
    log('order.create', { id, customerId, items, advance, spoken: r.spoken, fromBill: r.id }, id);
    db.prepare('DELETE FROM voice_bills WHERE id = ?').run(r.id);
  }
  return rows.length;
}


// Bills left from before the Voice Bill tab was folded into the Counter become orders now.
tx(() => migrateVoiceBills());
