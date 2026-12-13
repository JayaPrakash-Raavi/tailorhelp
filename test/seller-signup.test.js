// A partner seller signs up on /suppliers: checked fields, a price list started from what their kinds of shop
// usually buy, then waiting for VyapariHelp's approval, unseen by shops, until approved on the dashboard.
// Approved, they reach the signed-up shops (never the demo sellers, who serve only demo shops), their lower
// prices win, and the shops' orders reach their board; rejected, they are gone.
// Sign-ups are limited per caller, and asking which numbers are already sellers is limited too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const PORT = 3599; // its own: 3597 and 3598 are secrets.test.js
const B = `http://localhost:${PORT}`;
// A browser of its own (its own cookie), optionally behind a proxy that names another caller
const browser = (from = '') => {
  let cookie = '';
  return async (method, p, body, headers = {}) => {
    const r = await fetch(B + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...(from ? { 'x-forwarded-for': from } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const text = await r.text();
    let json = {}; try { json = JSON.parse(text); } catch { /* a page */ }
    return { status: r.status, json, text };
  };
};
const ADMIN = {}; // the admin browser below signs in once; its session cookie goes with each request
const ADMIN_PASS = 'test dashboard passphrase'; // made up for the test
// Made-up details: no real person or number
const form = (over = {}) => ({ name: 'Test Thread Traders', ownerName: 'Test Owner', phone: '9123400051', pin: '2468', pinAgain: '2468', area: 'Test Bazaar, Test City',
  businesses: ['tailor', 'kirana'], upi: 'testtraders@okbank', agree: true, ...over });

test('a partner seller signs up, waits for approval, and then reaches the shops', async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-sellers-'));
  const { SINGLE_SHOP, ...env } = process.env;
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: path.join(import.meta.dirname, '..'),
    env: { ...env, PORT: String(PORT), DATA_DIR: dataDir, TZ: 'Asia/Kolkata', OLLAMA_URL: '', WHISPER_URL: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '', ADMIN_PIN: ADMIN_PASS, SELLER_SIGNUPS_PER_HOUR: '3', TRUST_PROXY: '1' },
  });
  let out = ''; child.stdout.on('data', (b) => { out += b; });
  try {
    for (let i = 0; i < 100 && !out.includes('running on'); i++) await new Promise((r) => setTimeout(r, 100));

    // The sign-up window has its own clean address, the sellers' page itself
    let r = await browser()('GET', '/suppliers/signup');
    assert.equal(r.status, 200);
    assert.ok(r.text.includes('id="signup-dlg"') && /src="\/seller\.js(\?v=[0-9a-f]+)?"/.test(r.text), 'the page, with its files from the site root');

    // Each wrong field is named, and nothing is made
    const seller = browser('10.1.0.1');
    const fieldsOf = async (over) => { const x = await seller('POST', '/api/suppliers', form(over)); assert.equal(x.status, 400, JSON.stringify(over)); return x.json.fields; };
    assert.deepEqual(await fieldsOf({ phone: '12345' }), ['phone']);
    assert.deepEqual(await fieldsOf({ phone: '1234567890' }), ['phone']); // an Indian mobile starts 6 to 9
    assert.deepEqual(await fieldsOf({ pin: '12', pinAgain: '12' }), ['pin']);
    assert.deepEqual(await fieldsOf({ pin: '123456789', pinAgain: '123456789' }), ['pin']);
    assert.deepEqual(await fieldsOf({ pinAgain: '2469' }), ['pinAgain']);
    assert.deepEqual(await fieldsOf({ agree: false }), ['agree']);
    assert.deepEqual(await fieldsOf({ agree: 'yes' }), ['agree']);
    assert.deepEqual(await fieldsOf({ businesses: [] }), ['businesses']);
    assert.deepEqual(await fieldsOf({ businesses: ['spaceship'] }), ['businesses']);
    assert.deepEqual(await fieldsOf({ upi: 'not a upi' }), ['upi']);
    assert.deepEqual(await fieldsOf({ name: ' ', ownerName: '', area: 'x' }), ['name', 'ownerName', 'area']);
    // A demo seller's number is taken
    assert.equal((await seller('POST', '/api/suppliers', form({ phone: '9000000101' }))).status, 409);
    assert.equal((await seller('GET', '/api/supplier')).status, 401);

    // Signed up: waiting, signed in at once, and the price list started for both kinds of shop
    r = await seller('POST', '/api/suppliers', form({ phone: '91234 00051' }));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual([r.json.seller.status, r.json.seller.name, r.json.seller.ownerName, r.json.seller.upi, r.json.seller.businesses], ['pending', 'Test Thread Traders', 'Test Owner', 'testtraders@okbank', ['tailor', 'kirana']]);
    assert.equal(r.json.seller.commissionPct, 5);
    assert.ok(!('pin_hash' in r.json.seller) && !JSON.stringify(r.json).includes('2468'), 'the PIN is never sent back');
    let list = r.json.priceList.items;
    assert.equal(list.length, 8 + 6, 'the usual 8 tailor and 6 kirana items');
    assert.ok(list.every((it) => it.on && !it.own && ['tailor', 'kirana'].includes(it.business)));
    const thread = list.find((it) => it.key === 'thread_black' && it.business === 'tailor');
    assert.equal(thread.price, 30);
    assert.ok(thread.names.te && thread.names.hi && thread.names.te !== thread.names.en, 'named in the seller\'s language');
    assert.equal((await seller('GET', '/api/supplier')).json.seller.status, 'pending');
    // The same number again is refused
    assert.equal((await browser('10.1.0.2')('POST', '/api/suppliers', form())).status, 409);

    // Not approved yet: no shop sees them, and a signed-up shop has no seller at all yet (never the demo one)
    const shop = browser();
    await shop('POST', '/api/accounts', { phone: '9123400061', pin: '1234', shopName: 'Test Tailors', business: 'tailor', demo: true });
    r = await shop('GET', '/api/supplies');
    assert.deepEqual([r.json.sellers.length, r.json.items.length, r.json.comingSoon, r.json.kind.en], [0, 0, true, 'Tailor shop']);
    const mineId = (await seller('GET', '/api/supplier')).json.seller.id;

    // Signs out and back in with the PIN they chose
    assert.equal((await seller('DELETE', '/api/supplier/session')).status, 200);
    assert.equal((await seller('GET', '/api/supplier/price-list')).status, 401);
    assert.equal((await seller('POST', '/api/supplier/session', { phone: '9123400051', pin: '1111' })).status, 403);
    assert.equal((await seller('POST', '/api/supplier/session', { phone: '9123400051', pin: '2468' })).status, 200);

    // The price list: a lower price for black thread, hooks not sold, one item of their own
    list = (await seller('GET', '/api/supplier/price-list')).json.items;
    const edited = list.map((it) => ({ id: it.id, price: it.key === 'thread_black' && it.business === 'tailor' ? 25 : it.price, on: it.key !== 'hooks' }));
    r = await seller('PUT', '/api/supplier/price-list', { items: [...edited, { name: 'Bad row', price: 0 }] });
    assert.equal(r.status, 400);
    assert.deepEqual(r.json.rows, [edited.length]);
    assert.equal((await seller('PUT', '/api/supplier/price-list', { items: [{ id: 999999, price: 5 }] })).status, 400, 'another seller\'s item');
    r = await seller('PUT', '/api/supplier/price-list', { items: [...edited, { name: 'Embroidery thread', unit: 'box', price: 200, business: 'tailor' }] });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    list = r.json.items;
    const own = list.find((it) => it.own);
    assert.deepEqual([own.names.en, own.price, own.on, own.business], ['Embroidery thread (box)', 200, true, 'tailor']);
    assert.equal(list.find((it) => it.key === 'hooks').on, false);
    assert.equal(list.find((it) => it.key === 'thread_black').price, 25);
    // Renamed, and kept off; a second own item removed by leaving it out
    r = await seller('PUT', '/api/supplier/price-list', { items: [...list.map((it) => ({ id: it.id, price: it.price, on: it.on, ...(it.own ? { name: 'Embroidery thread', unit: 'box of 10' } : {}) })), { name: 'Gone soon', price: 10 }] });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const gone = r.json.items.find((it) => it.names.en === 'Gone soon');
    r = await seller('PUT', '/api/supplier/price-list', { items: r.json.items.filter((it) => it !== gone).map((it) => ({ id: it.id, price: it.price, on: it.on })) });
    assert.equal(r.json.items.length, 15);
    assert.ok(r.json.items.some((it) => it.names.en === 'Embroidery thread (box of 10)'));
    // Still waiting: still unseen
    assert.ok((await shop('GET', '/api/supplies')).json.items.every((it) => it.sellerId !== mineId));

    // VyapariHelp's dashboard lists them, once signed in with the admin passphrase
    const admin = browser();
    assert.equal((await admin('GET', '/api/admin/sellers?status=pending')).status, 401);
    assert.equal((await admin('PATCH', `/api/admin/sellers/${mineId}`, { status: 'approved' })).status, 401);
    assert.equal((await admin('POST', '/api/admin/session', { pin: '0000' })).status, 401);
    assert.equal((await admin('GET', '/api/admin/sellers?status=pending')).status, 401);
    assert.equal((await admin('POST', '/api/admin/session', { pin: ADMIN_PASS })).status, 200);
    r = await admin('GET', '/api/admin/sellers?status=pending', null, ADMIN);
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.sellers.map((s) => [s.name, s.phone, s.items.length]), [['Test Thread Traders', '9123400051', 14]]);
    assert.deepEqual(r.json.counts, { pending: 1, approved: 14, rejected: 0 });
    assert.equal((await admin('GET', '/api/admin/sellers?status=everything', null, ADMIN)).status, 400);
    assert.equal((await admin('PATCH', `/api/admin/sellers/${mineId}`, { status: 'maybe' }, ADMIN)).status, 400);
    assert.equal((await admin('PATCH', '/api/admin/sellers/999999', { status: 'approved' }, ADMIN)).status, 404);
    r = await admin('PATCH', `/api/admin/sellers/${mineId}`, { status: 'approved' }, ADMIN);
    assert.deepEqual([r.status, r.json.seller.status, r.json.counts.pending], [200, 'approved', 0]);
    // and who decided, and when, is kept
    const decided = (await admin('GET', '/api/admin/sellers?status=approved')).json.sellers.find((s) => s.id === mineId);
    assert.ok(decided.decidedAt > 0 && /^admin \(session [0-9a-f]{8}\)$/.test(decided.decidedBy), JSON.stringify(decided.decidedBy));
    assert.equal((await seller('GET', '/api/supplier')).json.seller.status, 'approved');

    // Approved: the signed-up shop sees them, and only them; a demo shop still sees only the demo seller
    r = await shop('GET', '/api/supplies');
    assert.deepEqual([r.json.sellers.map((s) => s.name), r.json.comingSoon], [['Test Thread Traders'], false]);
    assert.ok(!r.json.items.some((it) => it.names.en === 'Blouse hooks (packet)'), 'hooks they do not sell');
    const demoShop = browser();
    await demoShop('POST', '/api/demo-shops', { business: 'tailor' });
    r = await demoShop('GET', '/api/supplies');
    assert.deepEqual(r.json.sellers.map((s) => s.name), ['Sri Lakshmi Tailoring Materials']);
    assert.ok(r.json.items.every((it) => it.sellerId !== mineId));
    // A second real seller for tailors, approved: the shop sees one list, each item from the seller asking least
    // for it (a tie stays with the one who joined first)
    const second = browser('10.1.0.6');
    r = await second('POST', '/api/suppliers', form({ phone: '9123400055', name: 'Second Thread House', businesses: ['tailor'] }));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const secondId = r.json.seller.id;
    assert.equal((await admin('PATCH', `/api/admin/sellers/${secondId}`, { status: 'approved' }, ADMIN)).status, 200);
    r = await shop('GET', '/api/supplies');
    const S = r.json;
    assert.deepEqual(S.sellers.map((s) => s.name), ['Test Thread Traders', 'Second Thread House']);
    const named = (en) => S.items.filter((it) => it.names.en === en);
    assert.deepEqual(named('Black thread (reel)').map((it) => [it.sellerId, it.price]), [[mineId, 25]]);
    assert.deepEqual(named('White thread (reel)').map((it) => it.sellerId), [mineId]);
    assert.deepEqual(named('Blouse hooks (packet)').map((it) => it.sellerId), [secondId]);
    assert.deepEqual(named('Embroidery thread (box of 10)').map((it) => [it.sellerId, it.price]), [[mineId, 200]]);
    assert.ok(!S.items.some((it) => it.names.en === 'Rice (25 kg bag)'), 'their kirana items are for kirana shops');
    // Said as a sentence, it is their thread
    r = await shop('POST', '/api/supplies/understand', { text: '2 reels black thread' });
    assert.deepEqual(r.json.lines, [{ supplyId: named('Black thread (reel)')[0].id, qty: 2 }]);

    // An order to each of them from one basket: each reaches its own seller's board
    r = await shop('POST', '/api/supply-orders', { lines: [{ supplyId: named('White thread (reel)')[0].id, qty: 2 }, { supplyId: named('Embroidery thread (box of 10)')[0].id, qty: 1 }, { supplyId: named('Blouse hooks (packet)')[0].id, qty: 1 }], pay: 'upi' });
    assert.equal(r.status, 200);
    assert.equal(r.json.ids.length, 2);
    const board = (await seller('GET', '/api/supplier')).json;
    assert.equal(board.orders.length, 1);
    assert.deepEqual([board.orders[0].shopName, board.orders[0].shopPhone, board.orders[0].total, board.orders[0].commission, board.orders[0].items.map((i) => i.name)], ['Test Tailors', '9123400061', 260, 13, ['White thread (reel)', 'Embroidery thread (box of 10)']]);
    assert.deepEqual((await second('GET', '/api/supplier')).json.orders.map((o) => o.total), [40]);
    for (const status of ['accepted', 'out', 'delivered']) assert.equal((await seller('PATCH', `/api/supplier/orders/${board.orders[0].id}`, { status })).status, 200);
    assert.deepEqual((await seller('GET', '/api/supplier')).json.ledger.sales, 260);

    // A kirana shop: their kirana list, and never the demo kirana seller
    const kirana = browser();
    await kirana('POST', '/api/accounts', { phone: '9123400062', pin: '1234', shopName: 'Test Stores', business: 'kirana' });
    r = await kirana('GET', '/api/supplies');
    assert.deepEqual(r.json.sellers.map((s) => s.name), ['Test Thread Traders']);

    // Rejected: gone from the shops at once; their own board still opens, and says so
    r = await admin('PATCH', `/api/admin/sellers/${mineId}`, { status: 'rejected' }, ADMIN);
    assert.equal(r.json.seller.status, 'rejected');
    r = await shop('GET', '/api/supplies');
    assert.deepEqual(r.json.sellers.map((s) => s.name), ['Second Thread House']);
    assert.ok(r.json.items.every((it) => it.sellerId !== mineId));
    assert.equal(r.json.items.find((it) => it.names.en === 'Black thread (reel)').price, 30);
    assert.equal((await seller('GET', '/api/supplier')).json.seller.status, 'rejected');
    assert.deepEqual((await admin('GET', '/api/admin/sellers?status=rejected', null, ADMIN)).json.sellers.map((s) => s.name), ['Test Thread Traders']);
    r = await kirana('GET', '/api/supplies');
    assert.deepEqual([r.json.sellers.length, r.json.comingSoon], [0, true]);

    // Sign-ups are limited per caller: this one has made one, and may make two more this hour
    const many = browser('10.1.0.1');
    for (const n of [2, 3]) assert.equal((await many('POST', '/api/suppliers', form({ phone: `912340005${n}` }))).status, 200, `sign-up ${n}`);
    r = await many('POST', '/api/suppliers', form({ phone: '9123400054' }));
    assert.equal(r.status, 429);
    assert.equal(r.json.error, 'signin_locked');
    assert.ok(r.json.seconds > 0);
    assert.equal((await browser('10.1.0.3')('POST', '/api/suppliers', form({ phone: '9123400054' }))).status, 200, 'another caller is not held up');
    // Asking which numbers are sellers: twenty tries, then the same lockout as wrong sign-ins
    const prober = browser('10.1.0.4');
    for (let i = 0; i < 20; i++) assert.equal((await prober('POST', '/api/suppliers', form({ phone: '9000000102' }))).status, 409);
    assert.equal((await prober('POST', '/api/suppliers', form({ phone: '9000000102' }))).status, 429);
    // and wrong PINs lock a seller's sign-in after five
    const guesser = browser('10.1.0.5');
    for (let i = 0; i < 5; i++) assert.equal((await guesser('POST', '/api/supplier/session', { phone: '9123400052', pin: `000${i}` })).status, 403);
    assert.equal((await guesser('POST', '/api/supplier/session', { phone: '9123400052', pin: '2468' })).status, 429);
  } finally {
    child.kill();
    await new Promise((r) => child.on('exit', r));
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
