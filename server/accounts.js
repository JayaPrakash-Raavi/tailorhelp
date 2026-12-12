// Shop owners, their businesses and their sign-ins. An owner is a mobile number and a PIN. Under that
// number the owner can run several businesses (a kirana store and a petrol bunk, say): each one is a shop
// of its own, and a shop's customers, orders and money live in that shop's own database file (see db.js),
// so one shop can never see another's, not even another shop of the same owner.
//
// PINs are 4 to 8 digits, kept as salted scrypt hashes; sessions are kept as hashes of a random token held
// in an HttpOnly cookie, and remember which of the owner's shops is open. Nothing here leaves the server.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import path from 'node:path';
import { isBusiness } from './businesses.js';

const dataDir = process.env.DATA_DIR || path.join(import.meta.dirname, '..', 'data');
const SESSION_DAYS = 30;
const MAX_SHOPS = 12; // businesses under one mobile number
const fail = (status, code, extra = {}) => Object.assign(new Error(code), { status, code, expose: true, extra });

let handle = null;
function db() {
  if (handle) return handle;
  mkdirSync(dataDir, { recursive: true });
  handle = new DatabaseSync(path.join(dataDir, 'accounts.db'));
  // owners.shop_name / business / demo describe the first shop, as they did when an owner had only one.
  handle.exec(`PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS owners (
      id INTEGER PRIMARY KEY, phone TEXT NOT NULL UNIQUE, pin_hash TEXT NOT NULL, shop_name TEXT NOT NULL,
      business TEXT NOT NULL, demo INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS shops (
      id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES owners (id) ON DELETE CASCADE, name TEXT NOT NULL,
      business TEXT NOT NULL, demo INTEGER NOT NULL DEFAULT 1, dir TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES owners (id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);`);
  const has = (table, column) => handle.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
  if (!has('sessions', 'shop_id')) handle.exec('ALTER TABLE sessions ADD COLUMN shop_id INTEGER');
  if (!has('owners', 'last_shop')) handle.exec('ALTER TABLE owners ADD COLUMN last_shop INTEGER');
  // A demo shop: opened with one tap and no details, and removed once it has gone unused for a day
  // (owners.demo is something else: whether the first shop began with sample data)
  if (!has('owners', 'trial')) handle.exec('ALTER TABLE owners ADD COLUMN trial INTEGER NOT NULL DEFAULT 0');
  if (!has('owners', 'last_seen')) handle.exec('ALTER TABLE owners ADD COLUMN last_seen INTEGER');
  // An owner from before there could be several businesses: their one shop, in the folder it already has.
  handle.exec(`INSERT INTO shops (owner_id, name, business, demo, dir)
    SELECT id, shop_name, business, demo, CAST(id AS TEXT) FROM owners WHERE id NOT IN (SELECT owner_id FROM shops)`);
  // A share link maps a public token to a shop folder and order id, so /receipt and /track
  // work without a session. Kept in accounts.db because the token must resolve before we know the shop.
  handle.exec(`CREATE TABLE IF NOT EXISTS share_links (
    token TEXT PRIMARY KEY, shop_dir TEXT NOT NULL, order_id INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  handle.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  return handle;
}

const phone10 = (v) => String(v ?? '').replace(/\D/g, '').slice(-10);
const goodPhone = (p) => /^[6-9]\d{9}$/.test(p);
const goodPin = (v) => /^\d{4,8}$/.test(String(v ?? ''));
const cleanName = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
const hashPin = (pin) => { const salt = randomBytes(16).toString('hex'); return `${salt}:${scryptSync(String(pin), salt, 32).toString('hex')}`; };
function pinMatches(pin, stored) {
  const [salt, hash] = String(stored).split(':');
  const want = Buffer.from(hash ?? '', 'hex');
  const got = scryptSync(String(pin ?? ''), salt ?? '', 32);
  return want.length === got.length && timingSafeEqual(got, want);
}
const tokenHash = (token) => createHash('sha256').update(String(token)).digest('hex');

// The owner as the rest of the server sees them: who they are, and which of their shops is open.
const asOwner = (o, s) => (o && s ? {
  id: o.id, phone: o.phone, shopId: s.id, shopName: s.name, business: s.business, demo: Boolean(s.demo), dir: s.dir,
  trial: o.trial === 1, // a demo shop, opened without signing up
} : null);
const shopsOf = (ownerId) => db().prepare('SELECT * FROM shops WHERE owner_id = ? ORDER BY id').all(ownerId);
// The shop asked for when it is this owner's; otherwise the one they used last; otherwise their first.
function shopFor(o, wanted) {
  const all = shopsOf(o.id);
  return all.find((s) => s.id === Number(wanted)) ?? all.find((s) => s.id === Number(o.last_shop)) ?? all[0] ?? null;
}

// Wrong PINs are counted per phone number and per caller. Five in ten minutes locks that number for ten
// minutes, so one owner's PIN cannot be guessed by trying them all. A caller (an internet address) gets
// far more: many people share one (a market's Wi-Fi, a hackathon hall, a phone company's network), and
// one of them mistyping must not lock out the rest. Asking which numbers already have a shop (sign-up
// with a taken number) is counted apart from wrong PINs.
const TRIES = { phone: 5, ip: 30, probe: 20, demo: 30 };
const WINDOW_MS = 10 * 60 * 1000;
const wrong = new Map(); // key -> { n, until }
function guard(keys) {
  const now = Date.now();
  for (const k of keys) {
    const w = wrong.get(k);
    const most = TRIES[k.slice(0, k.indexOf(':'))] ?? TRIES.phone;
    if (w && w.until > now && w.n >= most) throw fail(429, 'signin_locked', { seconds: Math.ceil((w.until - now) / 1000) });
  }
}
function countWrong(keys) {
  const now = Date.now();
  for (const k of keys) {
    const w = wrong.get(k);
    wrong.set(k, w && w.until > now ? { n: w.n + 1, until: now + WINDOW_MS } : { n: 1, until: now + WINDOW_MS });
  }
  if (wrong.size > 5000) for (const [k, w] of wrong) if (w.until <= now) wrong.delete(k);
}

function startSession(ownerId, shopId) {
  const token = randomBytes(32).toString('base64url');
  db().prepare('INSERT INTO sessions (token_hash, owner_id, shop_id, expires_at) VALUES (?, ?, ?, ?)')
    .run(tokenHash(token), ownerId, shopId, Date.now() + SESSION_DAYS * 864e5);
  return token;
}

// Several statements that must all happen or none (an owner is never left without a shop).
function together(work) {
  db().exec('BEGIN');
  try { const out = work(); db().exec('COMMIT'); return out; } catch (e) { db().exec('ROLLBACK'); throw e; }
}

export function signUp({ phone, pin, shopName, business, demo = true }, caller = '') {
  const p = phone10(phone);
  const name = cleanName(shopName);
  const fields = [...(goodPhone(p) ? [] : ['phone']), ...(goodPin(pin) ? [] : ['pin']), ...(name.length >= 2 ? [] : ['shopName']), ...(isBusiness(business) ? [] : ['business'])];
  if (fields.length) throw fail(400, 'missing', { fields });
  guard([`probe:${caller}`]);
  if (db().prepare('SELECT id FROM owners WHERE phone = ?').get(p)) {
    countWrong([`probe:${caller}`]); // asking which numbers have a shop is limited too
    throw fail(409, 'phone_taken');
  }
  const { id, shopId } = together(() => {
    const ownerId = Number(db().prepare('INSERT INTO owners (phone, pin_hash, shop_name, business, demo) VALUES (?, ?, ?, ?, ?)')
      .run(p, hashPin(pin), name, business, demo ? 1 : 0).lastInsertRowid);
    const sid = Number(db().prepare('INSERT INTO shops (owner_id, name, business, demo, dir) VALUES (?, ?, ?, ?, ?)')
      .run(ownerId, name, business, demo ? 1 : 0, String(ownerId)).lastInsertRowid);
    db().prepare('UPDATE owners SET last_shop = ? WHERE id = ?').run(sid, ownerId);
    return { id: ownerId, shopId: sid };
  });
  const o = db().prepare('SELECT * FROM owners WHERE id = ?').get(id);
  return { owner: asOwner(o, shopFor(o, shopId)), token: startSession(id, shopId) };
}

export function signIn({ phone, pin }, caller = '') {
  const p = phone10(phone);
  const keys = [`phone:${p}`, `ip:${caller}`];
  guard(keys);
  const row = goodPhone(p) ? db().prepare('SELECT * FROM owners WHERE phone = ?').get(p) : null;
  // The same answer for an unknown number and a wrong PIN, so numbers cannot be probed
  if (!row || !goodPin(pin) || !pinMatches(pin, row.pin_hash)) {
    countWrong(keys);
    throw fail(403, 'signin_wrong');
  }
  wrong.delete(`phone:${p}`);
  const shop = shopFor(row, row.last_shop); // the business they were in last time
  return { owner: asOwner(row, shop), token: startSession(row.id, shop.id) };
}

export function ownerFor(token) {
  if (!token) return null;
  const row = db().prepare(`SELECT o.*, s.shop_id AS open_shop FROM sessions s JOIN owners o ON o.id = s.owner_id
    WHERE s.token_hash = ? AND s.expires_at > ?`).get(tokenHash(token), Date.now());
  if (row?.trial === 1 && Date.now() - (row.last_seen ?? 0) > 5 * 60 * 1000) {
    db().prepare('UPDATE owners SET last_seen = ? WHERE id = ?').run(Date.now(), row.id); // still in use: not removed
  }
  return row ? asOwner(row, shopFor(row, row.open_shop)) : null;
}

// Every business under this owner's mobile number, oldest first.
export const listShops = (ownerId) => shopsOf(ownerId).map((s) => ({ id: s.id, name: s.name, business: s.business }));

function openShopFor(token, owner, shopId) {
  db().prepare('UPDATE sessions SET shop_id = ? WHERE token_hash = ?').run(shopId, tokenHash(token));
  db().prepare('UPDATE owners SET last_shop = ? WHERE id = ?').run(shopId, owner.id);
  return ownerFor(token);
}

// Another business for the owner who is signed in. It becomes the open one.
export function addShop(token, { shopName, business, demo = true }) {
  const owner = ownerFor(token);
  if (!owner) throw fail(401, 'signin_needed');
  const name = cleanName(shopName);
  const fields = [...(name.length >= 2 ? [] : ['shopName']), ...(isBusiness(business) ? [] : ['business'])];
  if (fields.length) throw fail(400, 'missing', { fields });
  const mine = shopsOf(owner.id);
  if (mine.length >= MAX_SHOPS) throw fail(400, 'too_many_shops', { max: MAX_SHOPS });
  // Two businesses with one name could not be told apart in the list
  if (mine.some((s) => s.name.toLowerCase() === name.toLowerCase())) throw fail(409, 'shop_exists');
  const shopId = together(() => {
    const sid = Number(db().prepare('INSERT INTO shops (owner_id, name, business, demo, dir) VALUES (?, ?, ?, ?, ?)')
      .run(owner.id, name, business, demo ? 1 : 0, `new-${randomBytes(8).toString('hex')}`).lastInsertRowid);
    db().prepare('UPDATE shops SET dir = ? WHERE id = ?').run(`${owner.id}-${sid}`, sid); // its own folder, beside the first shop's
    return sid;
  });
  return openShopFor(token, owner, shopId);
}

// Open another of the signed-in owner's businesses. Never one that belongs to someone else.
export function switchShop(token, shopId) {
  const owner = ownerFor(token);
  if (!owner) throw fail(401, 'signin_needed');
  const shop = shopsOf(owner.id).find((s) => s.id === Number(shopId));
  if (!shop) throw fail(404, 'shop_not_found');
  return openShopFor(token, owner, shop.id);
}

// A new sign-in PIN, for the owner who is signed in and knows the one they have. Wrong tries count as
// they do at sign-in. Every other place this number is signed in is signed out; this one stays in.
export function changePin(token, { current, next }) {
  const owner = ownerFor(token);
  if (!owner) throw fail(401, 'signin_needed');
  if (!goodPin(next)) throw fail(400, 'missing', { fields: ['pin'] });
  const keys = [`phone:${owner.phone}`];
  guard(keys);
  const row = db().prepare('SELECT pin_hash FROM owners WHERE id = ?').get(owner.id);
  if (!goodPin(current) || !pinMatches(current, row.pin_hash)) { countWrong(keys); throw fail(403, 'pin_wrong'); }
  together(() => {
    db().prepare('UPDATE owners SET pin_hash = ? WHERE id = ?').run(hashPin(next), owner.id);
    db().prepare('DELETE FROM sessions WHERE owner_id = ? AND token_hash <> ?').run(owner.id, tokenHash(token));
  });
  return { ok: true };
}
// A demo shop of the kind asked for, with its sample customers and orders, and nothing to fill in. Limited
// per caller (30 in ten minutes), so a public link cannot be used to fill the disk.
// removed after a day unused (DEMO_IDLE_MINUTES to change it), never while in use
export const DEMO_IDLE_MS = (Number(process.env.DEMO_IDLE_MINUTES) > 0 ? Number(process.env.DEMO_IDLE_MINUTES) : 24 * 60) * 60 * 1000;
export function demoSignUp({ business, shopName }, caller = '') {
  if (!isBusiness(business)) throw fail(400, 'missing', { fields: ['business'] });
  guard([`demo:${caller}`]);
  countWrong([`demo:${caller}`]);
  const tag = `demo-${randomBytes(6).toString('hex')}`; // not a phone number: a demo cannot be signed in to from elsewhere
  const name = cleanName(shopName) || 'Demo shop';
  const { id, shopId } = together(() => {
    const ownerId = Number(db().prepare('INSERT INTO owners (phone, pin_hash, shop_name, business, demo, trial, last_seen) VALUES (?, ?, ?, ?, 1, 1, ?)')
      .run(tag, hashPin(randomBytes(8).toString('hex')), name, business, Date.now()).lastInsertRowid);
    const sid = Number(db().prepare('INSERT INTO shops (owner_id, name, business, demo, dir) VALUES (?, ?, ?, 1, ?)')
      .run(ownerId, name, business, String(ownerId)).lastInsertRowid);
    db().prepare('UPDATE owners SET last_seen = ?, last_shop = ? WHERE id = ?').run(Date.now(), sid, ownerId);
    return { id: ownerId, shopId: sid };
  });
  const o = db().prepare('SELECT * FROM owners WHERE id = ?').get(id);
  return { owner: asOwner(o, shopFor(o, shopId)), token: startSession(id, shopId) };
}
// Demo shops nobody has used for a day: their folders (to be removed by the caller) once they are gone here
export function staleDemos(now = Date.now()) {
  const old = db().prepare('SELECT id FROM owners WHERE trial = 1 AND COALESCE(last_seen, 0) < ?').all(now - DEMO_IDLE_MS);
  const dirs = [];
  for (const { id } of old) {
    dirs.push(...shopsOf(id).map((s) => s.dir));
    together(() => {
      db().prepare('DELETE FROM sessions WHERE owner_id = ?').run(id);
      db().prepare('DELETE FROM shops WHERE owner_id = ?').run(id);
      db().prepare('DELETE FROM owners WHERE id = ?').run(id);
    });
  }
  return dirs;
}

// Share links: a public token that resolves to a shop folder and order id.
export function createShareLink(shopDir, orderId) {
  const row = db().prepare('SELECT token FROM share_links WHERE shop_dir = ? AND order_id = ?').get(shopDir, orderId);
  if (row) return row.token;
  const token = randomBytes(16).toString('base64url');
  db().prepare('INSERT INTO share_links (token, shop_dir, order_id) VALUES (?, ?, ?)').run(token, shopDir, orderId);
  return token;
}
export function resolveShareLink(token) {
  const row = db().prepare('SELECT shop_dir, order_id FROM share_links WHERE token = ?').get(String(token ?? ''));
  if (!row) return null;
  const shop = db().prepare('SELECT s.*, o.shop_name, o.phone FROM shops s JOIN owners o ON o.id = s.owner_id WHERE s.dir = ?').get(row.shop_dir);
  return { ...row, business: shop?.business ?? 'tailor', shopName: shop?.name ?? shop?.shop_name ?? '', phone: shop ? maskPhone(shop.phone) : '' };
}
const maskPhone = (p) => { const d = String(p ?? '').replace(/\D/g, ''); return d.length >= 10 ? `${d.slice(0, 2)}****${d.slice(-4)}` : ''; };

export const signOut = (token) => { if (token) db().prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token)); };
// Every shop with its owner, for VyapariHelp's own dashboard: which are real and which are demo shops
export const allShops = () => db().prepare(`SELECT s.id, s.name, s.business, s.demo, s.dir, s.created_at AS createdAt, o.id AS ownerId, o.phone,
  o.trial, o.created_at AS ownerCreated FROM shops s JOIN owners o ON o.id = s.owner_id ORDER BY s.id`).all();
export const ownerCount = () => db().prepare('SELECT COUNT(*) AS n FROM owners').get().n;
export const SESSION_SECONDS = SESSION_DAYS * 86400;
