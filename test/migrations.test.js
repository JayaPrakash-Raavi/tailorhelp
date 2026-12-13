// Databases made by the versions before numbers were kept (owners, shops and orders without AUTOINCREMENT, share
// links not tied to their orders): the new server starts on them, keeps every row, and from then on never hands
// out a number used before — not the highest ones still there, nor ones named only in a link, a folder, the
// history or a supply order. Port 3666.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, existsSync } from 'node:fs';
import { randomBytes, scryptSync } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';

const appDir = path.join(import.meta.dirname, '..');
const PORT = 3666;
const hashPin = (pin) => { const salt = randomBytes(16).toString('hex'); return `${salt}:${scryptSync(String(pin), salt, 32).toString('hex')}`; };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// accounts.db as the old accounts.js made it (its CREATE statements and the columns it added later)
function oldAccounts(dataDir) {
  const d = new DatabaseSync(path.join(dataDir, 'accounts.db'));
  d.exec(`CREATE TABLE IF NOT EXISTS owners (
      id INTEGER PRIMARY KEY, phone TEXT NOT NULL UNIQUE, pin_hash TEXT NOT NULL, shop_name TEXT NOT NULL,
      business TEXT NOT NULL, demo INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS shops (
      id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES owners (id) ON DELETE CASCADE, name TEXT NOT NULL,
      business TEXT NOT NULL, demo INTEGER NOT NULL DEFAULT 1, dir TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES owners (id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
    ALTER TABLE sessions ADD COLUMN shop_id INTEGER;
    ALTER TABLE owners ADD COLUMN last_shop INTEGER;
    ALTER TABLE owners ADD COLUMN trial INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE owners ADD COLUMN last_seen INTEGER;
    CREATE TABLE IF NOT EXISTS share_links (
      token TEXT PRIMARY KEY, shop_dir TEXT NOT NULL, order_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')));`);
  return d;
}
// A shop's tailorhelp.db as the old db.js made it (the tables this test fills; the server adds the rest)
function oldShop(dir) {
  mkdirSync(path.join(dir, 'photos'), { recursive: true });
  const d = new DatabaseSync(path.join(dir, 'tailorhelp.db'));
  d.exec(`CREATE TABLE IF NOT EXISTS customers (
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
    CREATE TABLE IF NOT EXISTS history (
      id INTEGER PRIMARY KEY, at TEXT NOT NULL DEFAULT (datetime('now')), action TEXT NOT NULL, detail TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS share_tokens (
      id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
      token TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    ALTER TABLE orders ADD COLUMN discount INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE orders ADD COLUMN trial_date TEXT;
    ALTER TABLE history ADD COLUMN order_id INTEGER;`);
  return d;
}

async function start(dataDir) {
  const { SINGLE_SHOP, TRUST_PROXY, DEMO_IDLE_MINUTES, ...env } = process.env;
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: appDir, env: { ...env, PORT: String(PORT), DATA_DIR: dataDir, TZ: 'Asia/Kolkata', WHISPER_URL: '', OLLAMA_URL: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '' },
  });
  let out = '';
  child.stdout.on('data', (b) => { out += b; });
  child.stderr.on('data', (b) => { out += b; });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${out}`)), 15_000);
    child.stdout.on('data', () => { if (out.includes(`localhost:${PORT}`)) { clearTimeout(timer); resolve(); } });
    child.on('exit', () => { clearTimeout(timer); reject(new Error(`server exited:\n${out}`)); });
  });
  const stop = () => new Promise((r) => { if (child.exitCode !== null || child.signalCode) r(); else { child.on('exit', r); child.kill(); } });
  const visitor = () => {
    let cookie = '';
    const call = async (method, p, body) => {
      const r = await fetch(`http://127.0.0.1:${PORT}${p}`, { method, redirect: 'manual', headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
      const set = r.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const text = await r.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* a page */ }
      return { status: r.status, text, json };
    };
    return { call, get: (p) => call('GET', p) };
  };
  return { stop, visitor, out: () => out };
}
const autoinc = (file, table) => /AUTOINCREMENT/.test(new DatabaseSync(file).prepare("SELECT sql FROM sqlite_master WHERE name = ?").get(table).sql);

test('old databases: every row kept, AUTOINCREMENT added, and no number used before is handed out again', async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-migrate-'));
  const acc = oldAccounts(dataDir);
  // Owners 1 and 2 (3 was removed). Elsewhere: owner 5's folder named by a link, 7's folder left on disk,
  // and 9's (a demo removed long ago) named by a supply order
  acc.prepare("INSERT INTO owners (id, phone, pin_hash, shop_name, business, demo, last_shop) VALUES (1, '9876500101', ?, 'Old Tailors', 'tailor', 0, 1)").run(hashPin('4321'));
  acc.prepare("INSERT INTO owners (id, phone, pin_hash, shop_name, business, demo, last_shop) VALUES (2, '9876500102', ?, 'Old Kirana', 'kirana', 0, 2)").run(hashPin('4321'));
  acc.exec("INSERT INTO shops (id, owner_id, name, business, demo, dir) VALUES (1, 1, 'Old Tailors', 'tailor', 0, '1'), (2, 2, 'Old Kirana', 'kirana', 0, '2')");
  const linkDay = new Date().toISOString().slice(0, 19).replace('T', ' ');
  acc.prepare('INSERT INTO share_links (token, shop_dir, order_id, created_at) VALUES (?, ?, ?, ?)').run('legacyGood', '1', 1, linkDay); // its order is still there
  acc.prepare('INSERT INTO share_links (token, shop_dir, order_id, created_at) VALUES (?, ?, ?, ?)').run('legacyGone', '1', 3, linkDay); // its order was undone
  acc.prepare('INSERT INTO share_links (token, shop_dir, order_id, created_at) VALUES (?, ?, ?, ?)').run('legacyReused', '1', 2, '2001-01-01 10:00:00'); // order 2 came later
  acc.prepare('INSERT INTO share_links (token, shop_dir, order_id, created_at) VALUES (?, ?, ?, ?)').run('legacyNoShop', '5', 1, linkDay);
  acc.close();
  mkdirSync(path.join(dataDir, 'shops', '7'), { recursive: true });
  const market = new DatabaseSync(path.join(dataDir, 'market.db'));
  market.exec(`CREATE TABLE supply_orders (
      id INTEGER PRIMARY KEY, shop TEXT NOT NULL, shop_name TEXT NOT NULL, shop_phone TEXT NOT NULL, seller_id INTEGER NOT NULL,
      items_json TEXT NOT NULL, total INTEGER NOT NULL, commission INTEGER NOT NULL, pay TEXT NOT NULL, status TEXT NOT NULL,
      said TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, shop_demo INTEGER);
    INSERT INTO supply_orders (shop, shop_name, shop_phone, seller_id, items_json, total, commission, pay, status, said, created_at, updated_at, shop_demo)
      VALUES ('shop:9', 'Demo shop', '', 1, '[]', 100, 5, 'cod', 'placed', 'a removed demo''s words', 0, 0, 1);`);
  market.close();
  // Owner 1's shop: orders 1 and 2 (3 was undone; the history still names it)
  const shop = oldShop(path.join(dataDir, 'shops', '1'));
  shop.exec(`INSERT INTO services (id, key, kind, price, name_en, name_te, name_hi, name_ta, keywords, sort) VALUES (1, 'blouse', 'garment', 300, 'Blouse', 'Blouse', 'Blouse', 'Blouse', '["blouse"]', 0);
    INSERT INTO customers (id, name, phone) VALUES (1, 'Lakshmi Old', '9000000001'), (2, 'Ravi Old', '9000000002');
    INSERT INTO orders (id, customer_id, status, due_date, created_on, discount) VALUES (1, 1, 'received', NULL, '${today()}', 0), (2, 2, 'ready', NULL, '${today()}', 50);
    INSERT INTO order_items (order_id, service_id, qty, price) VALUES (1, 1, 2, 300), (2, 1, 1, 300);
    INSERT INTO payments (order_id, amount, method, paid_on) VALUES (1, 100, 'cash', '${today()}');
    INSERT INTO history (action, detail, order_id) VALUES ('order.create', '{"id":3}', 3);`);
  shop.close();

  let app = await start(dataDir);
  try {
    // every row is still there, as it was
    const owner = app.visitor();
    assert.equal((await owner.call('POST', '/api/session', { phone: '9876500101', pin: '4321' })).status, 200);
    let st = (await owner.get('/api/state')).json;
    assert.deepEqual(st.orders.map((o) => [o.id, o.customer, o.total, o.paid]).sort(), [[1, 'Lakshmi Old', 600, 100], [2, 'Ravi Old', 250, 0]]);
    assert.equal(st.customers.length, 2);
    // the old links: one whose order is there opens it; the others open nothing, and make no folder
    const nobody = app.visitor();
    assert.match((await nobody.get('/receipt/legacyGood')).text, /Lakshmi Old/);
    for (const t of ['legacyGone', 'legacyReused', 'legacyNoShop']) assert.equal((await nobody.get(`/receipt/${t}`)).status, 404, t);
    assert.ok(!existsSync(path.join(dataDir, 'shops', '5')));
    // a new order is numbered above everything used before (3, named in the history), and after an undo the
    // number is still never given again
    const say = async (text) => { const u = await owner.call('POST', '/api/counter/understand', { text, lang: 'en' }); return owner.call('POST', '/api/counter/save', { draft: u.json.draft }); };
    const o4 = (await say('Sita 9000000004 1 blouse')).json.orders.find((o) => o.customer === 'Sita');
    assert.equal(o4.id, 4);
    const undo = await owner.call('POST', '/api/counter/understand', { text: 'undo', lang: 'en' });
    assert.equal(undo.json.draft.orderId, 4);
    await owner.call('POST', '/api/counter/save', { draft: undo.json.draft });
    assert.equal((await say('Gita 9000000005 1 blouse')).json.orders.find((o) => o.customer === 'Gita').id, 5);
    // a new owner is numbered above every folder named anywhere (9, by the supply order), and the removed demo's
    // supply order is gone
    const fresh = app.visitor();
    assert.equal((await fresh.call('POST', '/api/accounts', { phone: '9876500103', pin: '4321', shopName: 'New Shop', business: 'tailor', demo: false })).status, 200);
    assert.ok(existsSync(path.join(dataDir, 'shops', '10')), 'the new shop is folder 10');
    assert.deepEqual(new DatabaseSync(path.join(dataDir, 'market.db')).prepare('SELECT shop FROM supply_orders').all(), []);
  } finally { await app.stop(); }
  for (const [file, table] of [['accounts.db', 'owners'], ['accounts.db', 'shops'], [path.join('shops', '1', 'tailorhelp.db'), 'orders']]) {
    assert.ok(autoinc(path.join(dataDir, file), table), `${table} has AUTOINCREMENT`);
  }

  // A second start finds nothing to do and loses nothing; the bound old link still opens
  app = await start(dataDir);
  try {
    const owner = app.visitor();
    assert.equal((await owner.call('POST', '/api/session', { phone: '9876500101', pin: '4321' })).status, 200);
    const st = (await owner.get('/api/state')).json;
    assert.deepEqual(st.orders.map((o) => o.id).sort(), [1, 2, 5]);
    assert.match((await app.visitor().get('/receipt/legacyGood')).text, /Lakshmi Old/);
    assert.equal((await owner.call('POST', '/api/session', { phone: '9876500102', pin: '4321' })).status, 200);
    assert.ok(!/TypeError|ReferenceError|server_error|cannot add AUTOINCREMENT/.test(app.out()), app.out());
  } finally { await app.stop(); }
});
