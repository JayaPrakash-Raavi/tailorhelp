// Demo and real kept apart in the supplies marketplace. The made-up demo sellers have a public PIN (shown on
// /suppliers), so they serve only demo shops: a signed-up shop never sees them (the list, running low, a
// sentence read at the Counter or on the Supplies tab, the Assistant), hears "Supplies coming soon" until a
// real seller is approved for its kind, and an order from it to a demo seller is refused by the server. A
// demo seller's sign-in never shows a real shop's order, name or phone, even one put in the database by hand;
// ledgers and the dashboard keep demo and real apart; and a new SUPPLIER_DEMO_PIN takes effect on restart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const PORT = 3651, MODEL = 3652;
const B = `http://localhost:${PORT}`;
const ADMIN_PASS = 'test dashboard passphrase'; // made up for the test
const NOTE = '[Note from the app';

// A browser of its own (its own cookie)
const browser = () => {
  let cookie = '';
  return async (method, p, body) => {
    const r = await fetch(B + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };
};

// A stand-in for the Assistant's chat model: asked anything, it calls supplies_catalog once, then repeats what it was told
const told = [];
const model = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (b) => { raw += b; });
  req.on('end', () => {
    const body = JSON.parse(raw);
    const at = body.messages.findLastIndex((m) => m.role === 'user' && !m.content.startsWith(NOTE));
    const tools = body.messages.slice(at).filter((m) => m.role === 'tool').map((m) => m.content);
    told.push(...tools);
    const message = tools.length ? { role: 'assistant', content: `TOLD ${tools.join(' ;; ')}` }
      : { role: 'assistant', content: '', tool_calls: [{ id: `c${told.length}`, type: 'function', function: { name: 'supplies_catalog', arguments: '{}' } }] };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }] }));
  });
});

function start(dataDir, extra = {}) {
  const { SINGLE_SHOP, SUPPLIER_DEMO_PIN, ...env } = process.env;
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: path.join(import.meta.dirname, '..'),
    env: { ...env, PORT: String(PORT), DATA_DIR: dataDir, TZ: 'Asia/Kolkata', OLLAMA_URL: '', WHISPER_URL: '', GEMINI_API_KEY: '', AGENT: '', AGENT_DEBUG: '',
      SARVAM_API_KEY: 'test-key', SARVAM_URL: `http://127.0.0.1:${MODEL}`, ADMIN_PIN: ADMIN_PASS, ...extra },
  });
  let out = '';
  child.stdout.on('data', (b) => { out += b; });
  child.stderr.on('data', (b) => { out += b; });
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${out}`)), 15_000);
    child.stdout.on('data', () => { if (out.includes('running on')) { clearTimeout(timer); resolve(); } });
    child.on('exit', () => { clearTimeout(timer); reject(new Error(`server exited:\n${out}`)); });
  });
  const stop = () => new Promise((r) => { if (child.exitCode !== null || child.signalCode) r(); else { child.on('exit', r); child.kill(); } });
  return { ready, stop, out: () => out };
}

test('demo sellers serve only demo shops; real shops see only approved real sellers', async () => {
  await new Promise((r) => model.listen(MODEL, r));
  const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-demo-sellers-'));
  let app = start(dataDir);
  try {
    await app.ready;

    // ---- A demo shop: the demo seller, and it can order
    const demoShop = browser();
    assert.equal((await demoShop('POST', '/api/demo-shops', { business: 'tailor', shopName: 'Demo Tailors' })).status, 200);
    let r = await demoShop('GET', '/api/supplies');
    const D = r.json;
    assert.deepEqual([D.sellers.map((s) => s.name), D.comingSoon], [['Sri Lakshmi Tailoring Materials'], false]);
    const demoThread = D.items.find((i) => i.key === 'thread_black');
    assert.ok(D.low.length > 0, 'running low, from the sample orders');
    // It comes with made-up supply orders of its own (demo-data.js), at every stage: on the demo seller's board and in
    // their ledger (the delivered ones), and in the dashboard's demo figures
    const made = D.orders.map((o) => o.id);
    const madeDone = D.orders.filter((o) => o.status === 'delivered');
    const madeSales = madeDone.reduce((n, o) => n + o.total, 0);
    const madeCommission = madeDone.reduce((n, o) => n + Math.round(o.total * 5 / 100), 0);
    assert.ok(made.length >= 4 && madeDone.length >= 1);
    r = await demoShop('POST', '/api/supply-orders', { lines: [{ supplyId: demoThread.id, qty: 2 }], pay: 'cod' });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const demoOrder = r.json.ids[0];

    // ---- A signed-up tailor with no approved real seller: nothing, and "coming soon", everywhere
    const real = browser();
    assert.equal((await real('POST', '/api/accounts', { phone: '9123400081', pin: '1234', shopName: 'Real Test Tailors', business: 'tailor', demo: true })).status, 200);
    r = await real('GET', '/api/supplies');
    assert.deepEqual([r.json.sellers, r.json.items, r.json.low, r.json.comingSoon, r.json.kind.en, r.json.kind.te], [[], [], [], true, 'Tailor shop', 'టైలర్ షాప్']);
    // a sentence on the Supplies tab
    assert.deepEqual((await real('POST', '/api/supplies/understand', { text: '2 reels black thread' })).json.lines, []);
    // at the Counter: the Supplies page, with nothing in the order (it says "Supplies coming soon")
    for (const [text, lang] of [['order 2 reels black thread', 'en'], ['काला धागा 2 रील मंगाओ', 'hi']]) {
      r = await real('POST', '/api/counter/understand', { text, lang });
      assert.equal(r.status, 200, text);
      assert.deepEqual([r.json.draft.intent, r.json.draft.lines, r.json.draft.comingSoon], ['supplies', [], true], text);
    }
    // the demo shop at the Counter still gets its thread
    r = await demoShop('POST', '/api/counter/understand', { text: 'order 2 reels black thread', lang: 'en' });
    assert.deepEqual(r.json.draft.lines, [{ supplyId: demoThread.id, qty: 2 }]);
    // the Assistant, in the owner's language
    for (const [lang, text, said] of [['en', 'what can I order?', 'Supplies coming soon for Tailor shop.'], ['te', 'ఏ సరుకులు తెప్పించవచ్చు?', 'టైలర్ షాప్ కోసం సరుకులు త్వరలో వస్తాయి.'],
      ['hi', 'कौन सा सामान मँगा सकते हैं?', 'टेलर की दुकान के लिए सामान जल्द ही आ रहा है।']]) {
      const mark = told.length;
      r = await real('POST', '/api/assistant/messages', { text, lang });
      assert.equal(r.status, 200);
      const note = told.slice(mark).join(' ');
      assert.ok(note.includes(said), note);
      assert.doesNotMatch(note, /Sri Lakshmi/);
      await real('DELETE', '/api/assistant/conversation', {});
    }
    // an order to the demo seller, sent as it is: refused by the server, and nothing made
    r = await real('POST', '/api/supply-orders', { lines: [{ supplyId: demoThread.id, qty: 1 }], pay: 'cod' });
    assert.deepEqual([r.status, r.json.error], [403, 'supply_wrong_seller']);
    assert.equal((await real('GET', '/api/supplies')).json.orders.length, 0);

    // ---- A real seller for tailors signs up; approved, the signed-up shop sees them and only them
    const seller = browser();
    r = await seller('POST', '/api/suppliers', { name: 'Real Thread Co', ownerName: 'Test Owner', phone: '9123400082', pin: '2468', pinAgain: '2468', area: 'Test Bazaar, Test City', businesses: ['tailor'], agree: true });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const sellerId = r.json.seller.id;
    assert.equal(r.json.seller.demo, false, 'a sign-up is never a demo seller');
    assert.equal((await real('GET', '/api/supplies')).json.comingSoon, true, 'pending: still coming soon');
    const admin = browser();
    assert.equal((await admin('POST', '/api/admin/session', { pin: ADMIN_PASS })).status, 200);
    assert.equal((await admin('PATCH', `/api/admin/sellers/${sellerId}`, { status: 'approved' })).status, 200);
    r = await real('GET', '/api/supplies');
    const R = r.json;
    assert.deepEqual([R.sellers.map((s) => s.name), R.comingSoon], [['Real Thread Co'], false]);
    assert.ok(R.items.every((it) => it.sellerId === sellerId));
    assert.ok(R.low.every((l) => R.items.some((it) => it.id === l.supplyId)), 'running low, from their list only');
    const realThread = R.items.find((i) => i.key === 'thread_black');
    assert.deepEqual((await real('POST', '/api/supplies/understand', { text: '2 reels black thread' })).json.lines, [{ supplyId: realThread.id, qty: 2 }]);
    assert.deepEqual((await real('POST', '/api/counter/understand', { text: 'order 2 reels black thread', lang: 'en' })).json.draft.lines, [{ supplyId: realThread.id, qty: 2 }]);
    let mark = told.length;
    await real('POST', '/api/assistant/messages', { text: 'what can I order?', lang: 'en' });
    const catalog = JSON.parse(told.slice(mark).find((x) => x.includes('"available"')));
    assert.deepEqual([catalog.available, catalog.sellers.map((s) => s.name)], [true, ['Real Thread Co']]);
    // and the demo shop still sees only the demo seller, and cannot order from the real one
    r = await demoShop('GET', '/api/supplies');
    assert.deepEqual(r.json.sellers.map((s) => s.name), ['Sri Lakshmi Tailoring Materials']);
    assert.equal((await demoShop('POST', '/api/supply-orders', { lines: [{ supplyId: realThread.id, qty: 1 }], pay: 'cod' })).status, 403);
    // still refused when mixed with an item it may order
    assert.equal((await real('POST', '/api/supply-orders', { lines: [{ supplyId: realThread.id, qty: 1 }, { supplyId: demoThread.id, qty: 1 }], pay: 'cod' })).status, 403);
    // the real order, delivered
    r = await real('POST', '/api/supply-orders', { lines: [{ supplyId: realThread.id, qty: 4 }], pay: 'upi' });
    assert.equal(r.status, 200);
    const realOrder = r.json.ids[0];
    let board = (await seller('GET', '/api/supplier')).json;
    assert.deepEqual(board.orders.map((o) => [o.id, o.shopName, o.shopPhone]), [[realOrder, 'Real Test Tailors', '9123400081']]);
    for (const status of ['accepted', 'out', 'delivered']) assert.equal((await seller('PATCH', `/api/supplier/orders/${realOrder}`, { status })).status, 200);

    // ---- A real shop's order to the demo seller, put in the database by hand (as one placed before the two
    // were kept apart): the demo seller's sign-in never shows it, its name or phone, nor can move it
    const market = new DatabaseSync(path.join(dataDir, 'market.db'));
    const demoSellerId = market.prepare("SELECT id FROM sellers WHERE phone = '9000000101'").get().id;
    const now = Date.now();
    const insert = market.prepare(`INSERT INTO supply_orders (shop, shop_name, shop_phone, seller_id, items_json, total, commission, pay, status, said, created_at, updated_at, shop_demo)
      VALUES (?, 'Real Test Tailors', '9123400081', ?, '[]', ?, ?, 'cod', ?, '', ?, ?, ?)`);
    const planted = [
      Number(insert.run('shop:9', demoSellerId, 500, 25, 'placed', now, now, 0).lastInsertRowid),
      Number(insert.run('shop:9', demoSellerId, 700, 35, 'delivered', now, now, 0).lastInsertRowid),
      Number(insert.run('shop:9', demoSellerId, 900, 45, 'placed', now, now, null).lastInsertRowid), // from before: its kind not known yet
    ];
    market.close();
    const demoSeller = browser();
    r = await demoSeller('POST', '/api/supplier/session', { phone: '9000000101', pin: '1234' });
    assert.equal(r.status, 200);
    const seen = JSON.stringify(r.json);
    assert.ok(!seen.includes('Real Test Tailors') && !seen.includes('9123400081'), 'no real shop name or phone');
    assert.deepEqual(r.json.orders.map((o) => o.id), [demoOrder, ...made]);
    assert.deepEqual([r.json.ledger.pct, r.json.ledger.orders, r.json.ledger.sales, r.json.ledger.commission], [5, madeDone.length, madeSales, madeCommission]);
    assert.ok(r.json.ledger.monthSales <= madeSales);
    for (const id of planted) assert.equal((await demoSeller('PATCH', `/api/supplier/orders/${id}`, { status: 'accepted' })).status, 404);
    // the demo shop's own order moves as before, into the demo seller's ledger only
    for (const status of ['accepted', 'out', 'delivered']) assert.equal((await demoSeller('PATCH', `/api/supplier/orders/${demoOrder}`, { status })).status, 200);
    r = await demoSeller('GET', '/api/supplier');
    assert.deepEqual([r.json.ledger.orders, r.json.ledger.sales, r.json.ledger.commission], [madeDone.length + 1, madeSales + 60, madeCommission + 3]);
    assert.ok(!JSON.stringify(r.json).includes('9123400081'));
    // the real seller's ledger: their real sale only
    r = await seller('GET', '/api/supplier');
    assert.deepEqual([r.json.ledger.orders, r.json.ledger.sales], [1, 120]);
    // a demo shop's order planted on the real seller's board is not on it either
    const m2 = new DatabaseSync(path.join(dataDir, 'market.db'));
    const crossed = Number(m2.prepare(`INSERT INTO supply_orders (shop, shop_name, shop_phone, seller_id, items_json, total, commission, pay, status, said, created_at, updated_at, shop_demo)
      VALUES ('shop:1', 'Demo Tailors', '', ?, '[]', 300, 15, 'cod', 'delivered', '', ?, ?, 1)`).run(sellerId, now, now).lastInsertRowid);
    m2.close();
    board = (await seller('GET', '/api/supplier')).json;
    assert.deepEqual([board.orders.map((o) => o.id), board.ledger.sales], [[realOrder], 120]);

    // ---- The dashboard: real earnings are real orders only; demo (and the planted crossings) apart
    r = await admin('GET', '/api/admin/stats');
    const m = r.json.market;
    assert.deepEqual([m.orders, m.sales, m.commission, m.byStatus.delivered], [1, 120, 6, 1]);
    assert.deepEqual(m.sellers.map((s) => [s.name, s.demo, s.sales]), [['Real Thread Co', false, 120]]);
    assert.deepEqual(m.recent.map((o) => o.id), [realOrder]);
    assert.deepEqual([m.demo.orders, m.demo.sales, m.demo.commission], [made.length + 1 + planted.length + 1, madeSales + 60 + 700 + 300, madeCommission + 3 + 35 + 15]);
    const pending = (await admin('GET', '/api/admin/sellers?status=approved')).json.sellers;
    assert.equal(pending.find((s) => s.id === sellerId).demo, false);
    assert.equal(pending.find((s) => s.id === demoSellerId).demo, true);

    // ---- Restarted: the order whose kind was not known is marked (a real shop, shop:9 is no demo) and, open
    // across the two, called off; and a new SUPPLIER_DEMO_PIN takes over from 1234, signing out the demo seller
    await app.stop();
    app = start(dataDir, { SUPPLIER_DEMO_PIN: '8642' });
    await app.ready;
    assert.match(app.out(), /2 open order\(s\) between a demo and a real side called off/);
    const check = new DatabaseSync(path.join(dataDir, 'market.db'));
    assert.deepEqual(planted.map((id) => check.prepare('SELECT status, shop_demo FROM supply_orders WHERE id = ?').get(id)).map((o) => [o.status, o.shop_demo]),
      [['cancelled', 0], ['delivered', 0], ['cancelled', 0]]);
    check.close();
    assert.equal((await demoSeller('GET', '/api/supplier')).status, 401, 'signed out by the new PIN');
    assert.equal((await browser()('POST', '/api/supplier/session', { phone: '9000000101', pin: '1234' })).status, 403);
    assert.equal((await browser()('POST', '/api/supplier/session', { phone: '9000000102', pin: '8642' })).status, 200);
    r = await browser()('GET', '/api/supplier/demo-accounts');
    assert.deepEqual([r.json.pin, r.json.sellers], [null, []], 'the page no longer lists the demo sign-ins');
    assert.equal((await browser()('POST', '/api/supplier/session', { phone: '9123400082', pin: '2468' })).status, 200, 'a real seller\'s PIN is untouched');
    // the real shop's own order is as it was
    assert.deepEqual((await real('GET', '/api/supplies')).json.orders.find((o) => o.id === realOrder).status, 'delivered');
    // Back to the default: 1234 again
    await app.stop();
    app = start(dataDir);
    await app.ready;
    assert.equal((await browser()('POST', '/api/supplier/session', { phone: '9000000101', pin: '1234' })).status, 200);
    assert.equal((await browser()('GET', '/api/supplier/demo-accounts')).json.pin, '1234');
    void crossed;
  } finally {
    await app.stop();
    model.close();
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
