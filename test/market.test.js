// Supplies: a shop orders what it uses from a partner seller (said, tapped, or suggested from its own
// orders), the seller delivers and is paid, and VyapariHelp's commission is counted on each delivered sale.
// Each shop sees only its own orders and never the commission; each seller sees only the orders sent to it.
// The made-up demo sellers (public PIN 1234) serve only demo shops, so the flow runs in demo shops here; a
// signed-up shop and the demo sellers are kept apart (test/demo-sellers.test.js has the rest of that).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const PORT = 3596;
const B = `http://localhost:${PORT}`;
const browser = () => {
  let cookie = '';
  return async (method, p, body) => {
    const r = await fetch(B + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };
};

test('a shop orders supplies, the seller delivers, and the commission is counted', async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-market-'));
  const { SINGLE_SHOP, ...env } = process.env;
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: path.join(import.meta.dirname, '..'),
    env: { ...env, PORT: String(PORT), DATA_DIR: dataDir, TZ: 'Asia/Kolkata', OLLAMA_URL: '', WHISPER_URL: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '', ADMIN_PIN: 'test dashboard passphrase' },
  });
  let out = ''; child.stdout.on('data', (b) => { out += b; });
  try {
    for (let i = 0; i < 100 && !out.includes('running on'); i++) await new Promise((r) => setTimeout(r, 100));
    const shop = browser();
    assert.equal((await shop('POST', '/api/demo-shops', { shopName: 'Lakshmi Tailors', business: 'tailor' })).status, 200);
    let r = await shop('GET', '/api/supplies');
    assert.equal(r.status, 200);
    const S = r.json;
    assert.deepEqual(S.sellers.map((s) => s.name), ['Sri Lakshmi Tailoring Materials']);
    assert.equal(S.commissionPct, 5);
    const byKey = (k) => S.items.find((i) => i.key === k);
    // A demo shop comes with made-up supply orders of its own (demo-data.js), at every stage: they are on the demo
    // seller's board and ledger and in the dashboard's demo figures, beside what this test orders
    const figures = (list) => {
      const done = list.filter((o) => o.status === 'delivered');
      const open = list.filter((o) => ['placed', 'accepted', 'out'].includes(o.status));
      const cut = (o) => Math.round(o.total * 5 / 100);
      return { orders: list.length, sales: done.reduce((n, o) => n + o.total, 0), commission: done.reduce((n, o) => n + cut(o), 0), delivered: done.length,
        pipeline: open.reduce((n, o) => n + o.total, 0), pipelineCommission: open.reduce((n, o) => n + cut(o), 0),
        byStatus: (st) => list.filter((o) => o.status === st).length };
    };
    const made = figures(S.orders);
    assert.ok(made.orders >= 4 && made.delivered >= 1);
    assert.ok(byKey('thread_black') && byKey('hooks'));
    for (const l of ['te', 'hi', 'bn']) assert.ok(byKey('thread_black').names[l], `named in ${l}`);
    // Running low: the sample orders' blouses and garments use up thread and lining
    assert.ok(S.low.some((l) => l.supplyId === byKey('thread_black').id), JSON.stringify(S.low));
    // Said as a sentence
    r = await shop('POST', '/api/supplies/understand', { text: '2 reels black thread and one packet blouse hooks' });
    assert.deepEqual(r.json.lines, [{ supplyId: byKey('thread_black').id, qty: 2 }, { supplyId: byKey('hooks').id, qty: 1 }]);
    r = await shop('POST', '/api/supplies/understand', { text: 'a bag of cement' });
    assert.deepEqual(r.json.lines, []);
    // Ordered: priced from the seller's list, whatever the page sent
    r = await shop('POST', '/api/supply-orders', { lines: [{ supplyId: byKey('thread_black').id, qty: 2, price: 1 }, { supplyId: byKey('hooks').id, qty: 1 }], pay: 'cod', said: '2 reels black thread' });
    assert.equal(r.status, 200);
    const [id] = r.json.ids;
    const mine = r.json.orders.find((o) => o.id === id);
    assert.deepEqual([mine.total, mine.status, mine.pay], [100, 'placed', 'cod']);
    assert.equal('commission' in mine, false); // the shop never sees the commission
    // Thread on its way is not suggested again
    assert.equal(r.json.low.some((l) => l.supplyId === byKey('thread_black').id), false);
    // Bad orders are refused
    assert.equal((await shop('POST', '/api/supply-orders', { lines: [], pay: 'cod' })).status, 400);
    assert.equal((await shop('POST', '/api/supply-orders', { lines: [{ supplyId: 99999, qty: 1 }], pay: 'cod' })).status, 400);
    assert.equal((await shop('POST', '/api/supply-orders', { lines: [{ supplyId: byKey('hooks').id, qty: 1 }], pay: 'bitcoin' })).status, 400);

    // The seller: signs in, moves the order along one step at a time
    const seller = browser();
    assert.equal((await seller('POST', '/api/supplier/session', { phone: '9000000101', pin: '9999' })).status, 403);
    r = await seller('POST', '/api/supplier/session', { phone: '90000 00101', pin: '1234' });
    assert.equal(r.status, 200);
    const sent = r.json.orders.find((o) => o.id === id);
    assert.deepEqual([sent.shopName, sent.total, sent.commission, sent.said], ['Lakshmi Tailors', 100, 5, '2 reels black thread']);
    assert.equal((await seller('PATCH', `/api/supplier/orders/${id}`, { status: 'delivered' })).status, 409); // no skipping steps
    for (const status of ['accepted', 'out', 'delivered']) assert.equal((await seller('PATCH', `/api/supplier/orders/${id}`, { status })).status, 200, status);
    assert.equal((await seller('PATCH', `/api/supplier/orders/${id}`, { status: 'cancelled' })).status, 409);
    r = await seller('GET', '/api/supplier');
    assert.deepEqual([r.json.ledger.pct, r.json.ledger.orders, r.json.ledger.sales, r.json.ledger.commission], [5, made.delivered + 1, made.sales + 100, made.commission + 5]);
    assert.ok(r.json.ledger.monthSales >= 100 && r.json.ledger.monthCommission >= 5);
    assert.equal((await shop('GET', '/api/supplies')).json.orders.find((o) => o.id === id).status, 'delivered');

    // A shop can call off an order not yet taken up, not one the seller has accepted
    r = await shop('POST', '/api/supply-orders', { lines: [{ supplyId: byKey('zips').id, qty: 1 }], pay: 'upi' });
    const second = r.json.ids[0];
    assert.equal((await shop('PATCH', `/api/supply-orders/${second}`, { status: 'cancelled' })).status, 200);
    r = await shop('POST', '/api/supply-orders', { lines: [{ supplyId: byKey('zips').id, qty: 1 }], pay: 'upi' });
    const third = r.json.ids[0];
    await seller('PATCH', `/api/supplier/orders/${third}`, { status: 'accepted' });
    assert.equal((await shop('PATCH', `/api/supply-orders/${third}`, { status: 'cancelled' })).status, 409);

    // Kept apart: another seller, another shop, and a shop's sign-in on the sellers' side
    const mechanicSeller = browser();
    await mechanicSeller('POST', '/api/supplier/session', { phone: '9000000102', pin: '1234' });
    assert.equal((await mechanicSeller('GET', '/api/supplier')).json.orders.length, 0);
    assert.equal((await mechanicSeller('PATCH', `/api/supplier/orders/${third}`, { status: 'out' })).status, 404);
    const other = browser();
    await other('POST', '/api/demo-shops', { shopName: 'Ravi Bikes', business: 'mechanic' });
    r = await other('GET', '/api/supplies');
    assert.deepEqual([r.json.sellers[0].name, r.json.orders.some((o) => [id, second, third].includes(o.id))], ['Ravi Auto Spares', false]);
    const theirs = figures(r.json.orders); // its own made-up ones only
    assert.equal((await other('PATCH', `/api/supply-orders/${third}`, { status: 'cancelled' })).status, 404);
    // A signed-up shop: no demo seller, and its order to one is refused
    const real = browser();
    await real('POST', '/api/accounts', { phone: '9123400032', pin: '1234', shopName: 'Ravi Bikes Real', business: 'mechanic', demo: true }); // the sample asked for, so the dashboard has a real shop's orders to count
    r = await real('GET', '/api/supplies');
    assert.deepEqual([r.json.sellers.length, r.json.items.length, r.json.comingSoon], [0, 0, true]);
    assert.equal((await real('POST', '/api/supply-orders', { lines: [{ supplyId: byKey('zips').id, qty: 1 }], pay: 'cod' })).status, 403);
    assert.equal((await shop('GET', '/api/supplier')).status, 401);
    assert.equal((await browser()('GET', '/api/supplies')).status, 401);
    // VyapariHelp's own dashboard: behind a sign-in with ADMIN_PIN, and it counts what happened above
    assert.equal((await fetch(`${B}/api/admin/stats`)).status, 401);
    assert.equal((await fetch(`${B}/api/admin/stats`, { headers: { 'x-admin-pin': 'test dashboard passphrase' } })).status, 401, 'the PIN as a header opens nothing');
    const admin = browser();
    assert.equal((await admin('POST', '/api/admin/session', { pin: 'test dashboard passphrase' })).status, 200);
    const stats = (await admin('GET', '/api/admin/stats')).json;
    // Demo shops with demo sellers: counted apart, never as earnings
    assert.deepEqual([stats.shops.real, stats.shops.demo, stats.commissionPct, stats.market.sales, stats.market.commission, stats.market.orders], [1, 2, 5, 0, 0, 0]);
    const demo = stats.market.demo;
    assert.deepEqual([demo.sales, demo.commission, demo.orders, demo.shopsBuying],
      [100 + made.sales + theirs.sales, 5 + made.commission + theirs.commission, 3 + made.orders + theirs.orders, 2]);
    const both = (st) => made.byStatus(st) + theirs.byStatus(st);
    assert.deepEqual(demo.byStatus, { placed: both('placed'), accepted: 1 + both('accepted'), out: both('out'), delivered: 1 + both('delivered'), cancelled: 1 + both('cancelled') });
    assert.deepEqual([demo.pipeline, demo.pipelineCommission], [120 + made.pipeline + theirs.pipeline, 6 + made.pipelineCommission + theirs.pipelineCommission]);
    assert.deepEqual([stats.market.sellers.length, stats.market.recent.length], [0, 0]);
    assert.ok(stats.real.orders > 0 && stats.real.customers > 0);
    assert.deepEqual(stats.shops.byBusiness.map((b) => b.key).sort(), ['mechanic']);

    // The page's own files travel compressed, and arrive as they are
    const packed = await fetch(`${B}/app.js`, { headers: { 'accept-encoding': 'br' } });
    assert.equal(packed.headers.get('content-encoding'), 'br');
    const plain = await fetch(`${B}/app.js`, { headers: { 'accept-encoding': 'identity' } });
    assert.equal(plain.headers.get('content-encoding'), null);
    assert.equal(await packed.text(), await plain.text());
    assert.equal((await fetch(`${B}/style.css`, { headers: { 'accept-encoding': 'gzip' } })).headers.get('content-encoding'), 'gzip');

    // The demo sellers are listed for the sellers' page while their PIN is the demo one
    r = await browser()('GET', '/api/supplier/demo-accounts');
    assert.equal(r.json.pin, '1234');
    assert.ok(r.json.sellers.length >= 10);
  } finally {
    child.kill();
    await new Promise((r) => child.on('exit', r));
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
