// A demo shop: one tap and no details, its own sample data, kept apart from every other shop, and
// removed once nobody has used it for the idle time (a day, here a second or two).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BUSINESSES } from '../server/businesses.js';
import { SELLERS } from '../server/supplies-data.js';

const PORT = 3594;
const B = `http://localhost:${PORT}`;
const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-demo-'));
let child;
async function start(env = {}) {
  const { SINGLE_SHOP, ...rest } = process.env;
  child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: path.join(import.meta.dirname, '..'),
    env: { ...rest, PORT: String(PORT), DATA_DIR: dataDir, TZ: 'Asia/Kolkata', OLLAMA_URL: '', WHISPER_URL: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '', ...env },
  });
  let out = ''; child.stdout.on('data', (b) => { out += b; });
  for (let i = 0; i < 100 && !out.includes('running on'); i++) await new Promise((r) => setTimeout(r, 100));
}
const stop = () => new Promise((r) => { if (child.exitCode !== null) r(); else { child.on('exit', r); child.kill(); } });
const browser = () => {
  let cookie = '';
  return async (method, p, body) => {
    const r = await fetch(B + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };
};

test('a demo shop opens with one tap, is its own, and is removed after going unused', async () => {
  await start({ DEMO_IDLE_MINUTES: '0.02' }); // 1.2 seconds
  try {
    const judge = browser();
    let r = await judge('POST', '/api/demo-shops', { business: 'kirana', shopName: 'Kirana store (demo)' });
    assert.equal(r.status, 200);
    let st = (await judge('GET', '/api/state')).json;
    assert.deepEqual([st.business.key, st.shop.demo, st.sample, st.customers.length > 0], ['kirana', true, true, true]);
    assert.equal((await judge('GET', '/api/me')).json.shop.demo, true);
    // Still a visitor who may sign up for real: /signup is the front door's sign-up, not Add a business
    assert.equal((await judge('GET', '/signup')).status, 200);
    // It works like any shop: a sale is saved
    const d = (await judge('POST', '/api/counter/understand', { text: '2 kg rice' })).json.draft;
    assert.equal((await judge('POST', '/api/counter/save', { draft: d })).status, 200);
    // Another judge's demo is a shop of its own
    const other = browser();
    await other('POST', '/api/demo-shops', { business: 'kirana' });
    assert.equal((await other('GET', '/api/state')).json.orders.length, st.orders.length);
    // A wrong kind of business is refused; an ordinary owner is not a demo
    assert.equal((await browser()('POST', '/api/demo-shops', { business: 'bakery' })).status, 400);
    const owner = browser();
    await owner('POST', '/api/accounts', { phone: '9000077777', pin: '1234', shopName: 'Real Shop', business: 'tailor', demo: true });
    assert.equal((await owner('GET', '/api/state')).json.shop.demo, false);
    // Unused for longer than the idle time, the demo shops are gone at the next start; the real one stays
    await new Promise((r) => setTimeout(r, 1800));
    await stop(); await start({ DEMO_IDLE_MINUTES: '0.02' });
    assert.equal((await judge('GET', '/api/state')).status, 401);
    assert.equal((await owner('GET', '/api/state')).status, 200);
    assert.equal(readdirSync(path.join(dataDir, 'shops')).length, 1);
  } finally {
    await stop();
  }
});

test('every kind of shop has a demo: its own price list, sample customers and orders, and only demo sellers', async () => {
  await start();
  try {
    assert.equal(BUSINESSES.length, 15);
    for (const b of BUSINESSES) {
      const visitor = browser();
      const r = await visitor('POST', '/api/demo-shops', { business: b.key, shopName: `${b.name.en} (demo)` });
      assert.equal(r.status, 200, b.key);
      assert.deepEqual([r.json.shop.business, r.json.shop.demo], [b.key, true], b.key);
      const st = (await visitor('GET', '/api/state')).json;
      assert.deepEqual([st.business.key, st.shop.demo, st.sample], [b.key, true, true], b.key);
      // its own price list (the business's catalogue, not another's), and a month of sample work
      const keys = new Set(st.services.map((s) => s.key));
      assert.ok(b.catalog.every((row) => keys.has(row[0])), `${b.key}: its price list`);
      assert.ok(st.customers.length >= 10 && st.orders.length >= 20 && st.payments.length > 0, `${b.key}: sample customers, orders and payments`);
      // Supplies: the made-up demo sellers of its kind and nobody else; a kind with none (a petrol bunk) is "coming soon"
      const sup = (await visitor('GET', '/api/supplies')).json;
      const demoSellers = SELLERS.filter((s) => s.business === b.key || s.businesses?.includes(b.key)).map((s) => s.name);
      assert.ok(sup.sellers.every((s) => demoSellers.includes(s.name)), `${b.key}: only demo sellers (${sup.sellers.map((s) => s.name)})`);
      if (demoSellers.length) assert.ok(sup.sellers.length > 0 && sup.orders.length > 0, `${b.key}: its demo seller and sample supply orders`);
      else assert.deepEqual([sup.comingSoon, sup.sellers.length, sup.orders.length], [true, 0, 0], `${b.key}: supplies coming soon`);
    }
  } finally {
    await stop();
  }
});

test('opening demo shops is limited per address, so a public link cannot fill the disk', async () => {
  await start();
  try {
    const statuses = [];
    for (let i = 0; i < 32; i++) statuses.push((await browser()('POST', '/api/demo-shops', { business: 'salon' })).status);
    assert.equal(statuses.filter((s) => s === 200).length, 30);
    assert.equal(statuses.at(-1), 429);
  } finally {
    await stop();
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
