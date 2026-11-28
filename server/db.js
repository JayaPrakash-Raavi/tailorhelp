// A small SQLite database built into Node (node:sqlite), so the app needs no
// database server and no keys. Starts with made-up demo customers and orders.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { SERVICES, CUSTOMERS } from './seed-data.js';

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
`);

export function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const shift = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

export function seed() {
  const today = localToday();
  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM payments; DELETE FROM order_items; DELETE FROM orders; DELETE FROM measurements; DELETE FROM customers; DELETE FROM services; DELETE FROM history;');
    const addService = db.prepare('INSERT INTO services (key, kind, price, name_en, name_te, name_hi, name_ta, keywords, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    SERVICES.forEach(([key, kind, price, en, te, hi, ta, kw], i) => addService.run(key, kind, price, en, te, hi, ta, JSON.stringify(kw), i));
    const addCustomer = db.prepare('INSERT INTO customers (name, phone) VALUES (?, ?)');
    const ids = CUSTOMERS.map(([n, p]) => Number(addCustomer.run(n, p).lastInsertRowid));
    const sid = Object.fromEntries(db.prepare('SELECT key, id, price FROM services').all().map((s) => [s.key, s]));

    const demo = [
      // customer, status, due in days, items, paid
      [ids[4], 'stitching', 0, [['kurti', 1]], 200],
      [ids[5], 'ready', 0, [['blouse', 2], ['fall', 1]], 300],
      [ids[3], 'cutting', 3, [['churidar', 2]], 0],
      [ids[6], 'received', 7, [['lehenga', 1], ['embroidery', 1]], 1000],
      [ids[1], 'delivered', -2, [['alteration', 2]], 200],
    ];
    for (const [cid, status, due, items, paid] of demo) {
      const oid = Number(db.prepare('INSERT INTO orders (customer_id, status, due_date, created_on) VALUES (?, ?, ?, ?)')
        .run(cid, status, shift(today, due), shift(today, -3)).lastInsertRowid);
      for (const [key, qty] of items) {
        db.prepare('INSERT INTO order_items (order_id, service_id, qty, price) VALUES (?, ?, ?, ?)').run(oid, sid[key].id, qty, sid[key].price);
      }
      if (paid) db.prepare('INSERT INTO payments (order_id, amount, method, paid_on) VALUES (?, ?, ?, ?)').run(oid, paid, 'cash', shift(today, -3));
    }
    db.prepare('INSERT INTO measurements (customer_id, garment, unit, values_json, version, taken_on) VALUES (?, ?, ?, ?, ?, ?)')
      .run(ids[0], 'blouse', 'in', JSON.stringify({ chest: 34, waist: 30, length: 14, shoulder: 14 }), 1, shift(today, -30));
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

if (!db.prepare('SELECT COUNT(*) AS n FROM services').get().n) seed();

export const listServices = () => db.prepare('SELECT * FROM services ORDER BY sort').all()
  .map((s) => ({ ...s, keywords: JSON.parse(s.keywords) }));

export const listCustomers = () => db.prepare('SELECT id, name, phone FROM customers ORDER BY name').all();

export function listOrders() {
  const orders = db.prepare(`
    SELECT o.id, o.status, o.due_date AS dueDate, o.created_on AS createdOn, o.spoken,
           c.id AS customerId, c.name AS customer, c.phone,
           COALESCE((SELECT SUM(qty * price) FROM order_items WHERE order_id = o.id), 0) AS total,
           COALESCE((SELECT SUM(amount) FROM payments WHERE order_id = o.id), 0) AS paid
    FROM orders o JOIN customers c ON c.id = o.customer_id
    ORDER BY o.status IN ('delivered', 'cancelled'), o.due_date IS NULL, o.due_date, o.id DESC`).all();
  const items = db.prepare(`SELECT i.order_id AS orderId, i.qty, i.price, s.key, s.id AS serviceId
    FROM order_items i JOIN services s ON s.id = i.service_id ORDER BY i.id`).all();
  return orders.map((o) => ({ ...o, balance: o.total - o.paid, items: items.filter((i) => i.orderId === o.id) }));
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

export const log = (action, detail) => db.prepare('INSERT INTO history (action, detail) VALUES (?, ?)').run(action, JSON.stringify(detail));

export function createCustomer(name, phone) {
  return Number(db.prepare('INSERT INTO customers (name, phone) VALUES (?, ?)').run(name, phone || '').lastInsertRowid);
}

export function createOrder({ customerId, items, dueDate, spoken, today }) {
  const id = Number(db.prepare('INSERT INTO orders (customer_id, due_date, created_on, spoken) VALUES (?, ?, ?, ?)')
    .run(customerId, dueDate || null, today, spoken || null).lastInsertRowid);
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

export const deletePayment = (id) => db.prepare('DELETE FROM payments WHERE id = ?').run(id);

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
