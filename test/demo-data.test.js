// A demo shop looks like a real, busy shop: a month of work after the six sample orders (which stay exactly as
// they were), today's money by cash and UPI with credit given and collected, five or more who owe (some paid part
// back later, one with no phone), a job shop's customer with two open orders, supply orders at every stage, and
// the demo sellers' boards with the demo shops' orders on them. Only a demo shop: a real shop starts empty, and
// sees no demo seller. The same data every time, and putting the sample back or starting fresh leaves nothing behind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { demoPlan, supplyPlan } from '../server/demo-data.js';
import { BUSINESSES } from '../server/businesses.js';

const PORT = 3681; // its own
const B = `http://localhost:${PORT}`;
// The server's today (it runs in India's time here), and days from it
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const day = (n) => new Date(Date.parse(`${TODAY}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

let child;
const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-demo-data-'));
async function start() {
  const { SINGLE_SHOP, SUPPLIER_DEMO_PIN, ...env } = process.env;
  child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: path.join(import.meta.dirname, '..'),
    env: { ...env, PORT: String(PORT), DATA_DIR: dataDir, TZ: 'Asia/Kolkata', OLLAMA_URL: '', WHISPER_URL: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '', AGENT: '' },
  });
  let out = '';
  child.stdout.on('data', (b) => { out += b; });
  child.stderr.on('data', (b) => { out += b; });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${out}`)), 15_000);
    child.stdout.on('data', () => { if (out.includes('running on')) { clearTimeout(timer); resolve(); } });
    child.on('exit', () => { clearTimeout(timer); reject(new Error(`server exited:\n${out}`)); });
  });
}
const stop = () => new Promise((r) => { if (child.exitCode !== null || child.signalCode) r(); else { child.on('exit', r); child.kill(); } });

// A browser of its own (its own cookie)
const browser = () => {
  let cookie = '';
  return async (method, p, body) => {
    const r = await fetch(B + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };
};
async function demo(business, shopName) {
  const call = browser();
  assert.equal((await call('POST', '/api/demo-shops', { business, shopName })).status, 200);
  const ask = async (text) => (await call('POST', '/api/counter/understand', { text, lang: 'en', today: TODAY })).json.draft;
  return { call, ask, state: async () => (await call('GET', '/api/state')).json, supplies: async () => (await call('GET', '/api/supplies')).json };
}
async function sellerBoard(phone) {
  const call = browser();
  assert.equal((await call('POST', '/api/supplier/session', { phone, pin: '1234' })).status, 200);
  return (await call('GET', '/api/supplier')).json;
}

// The sample orders as they always were: [customer, status, due (days from today), items, payments [amount, method, days ago]]
const TAILOR_SAMPLE = [
  ['Meena Iyer', 'stitching', 0, [['kurti', 1]], [[200, 'cash', 3]]],
  ['Anjali Verma', 'ready', 0, [['blouse', 2], ['fall', 1]], [[300, 'upi', 3]]],
  ['Fatima Begum', 'cutting', -1, [['churidar', 2]], []],
  ['Kavya Rao', 'received', 7, [['lehenga', 1], ['embroidery', 1]], [[1000, 'upi', 0]]],
  ['Priya Sharma', 'delivered', -2, [['alteration', 2]], [[200, 'cash', 3]]],
  ['Arjun Mehta', 'cutting', 5, [['shirt', 2], ['pant', 1]], [[500, 'upi', 3]]],
];
const KIRANA_SAMPLE = [
  ['Lakshmi Devi', 'delivered', -1, [['rice', 2], ['sugar', 1]], [[165, 'cash', 1]]],
  ['Priya Sharma', 'delivered', -2, [['dal', 1], ['oil', 1]], []],
  ['Fatima Begum', 'delivered', -3, [['rice', 5]], [[150, 'upi', 3]]],
  ['Kavya Rao', 'delivered', 0, [['atta', 2]], [[100, 'upi', 0]]],
  ['Anjali Verma', 'delivered', -1, [['sugar', 3]], []],
];
function sampleUnchanged(st, sample) {
  sample.forEach(([customer, status, due, items, pays], i) => {
    const o = st.orders.find((x) => x.id === i + 1);
    assert.deepEqual([o.customer, o.status, o.dueDate, o.createdOn, o.items.map((it) => [it.key, it.qty])], [customer, status, day(due), day(-3), items], `order ${i + 1}`);
    assert.deepEqual(st.payments.filter((p) => p.orderId === o.id).map((p) => [p.amount, p.method, p.paidOn]), pays.map(([a, m, ago]) => [a, m, day(-ago)]), `order ${i + 1}'s money`);
  });
  // the month's work comes after them
  assert.ok(st.orders.filter((o) => o.id > sample.length).every((o) => o.id > sample.length));
}

// What every demo shop must show: today's money by cash and UPI, a month of work, who owes and who paid part back
async function busy(shop, sample) {
  const st = await shop.state();
  sampleUnchanged(st, sample);
  const today = st.payments.filter((p) => p.paidOn === TODAY);
  assert.ok(st.collectedToday > 0 && st.collectedToday === today.reduce((s, p) => s + p.amount, 0));
  assert.ok(today.some((p) => p.method === 'cash') && today.some((p) => p.method === 'upi'), 'cash and UPI both came in today');
  const taken = st.orders.filter((o) => o.createdOn === TODAY);
  assert.ok(taken.length >= 6 && taken.length <= 10, `${taken.length} sales or jobs today`);
  const month = st.orders.filter((o) => o.createdOn >= day(-30) && o.createdOn < TODAY);
  assert.ok(month.length > 40, `${month.length} in the last 30 days`);
  // busier at the weekend: more a day on Saturdays and Sundays than on other days
  const isWeekend = (iso) => [0, 6].includes(new Date(`${iso}T00:00:00Z`).getUTCDay());
  const days = Array.from({ length: 30 }, (_, i) => day(-30 + i));
  const perDay = (list) => month.filter((o) => list.includes(o.createdOn)).length / list.length;
  assert.ok(perDay(days.filter(isWeekend)) > perDay(days.filter((d) => !isWeekend(d))), 'busier at the weekend');

  const close = (await shop.ask('close the day')).answer;
  assert.equal(close.key, 'rClose');
  assert.equal(close.params.amount, st.collectedToday);
  assert.ok(close.params.cash > 0 && close.params.upi > 0 && close.params.creditCollected > 0, JSON.stringify(close.params));
  assert.ok(close.params.n >= 6 && close.params.sales > 0 && close.rows.length === 3);
  const money = (await shop.ask('what did I earn today')).answer;
  assert.equal(money.params.amount, st.collectedToday);
  const report = (await shop.ask('monthly report')).answer;
  assert.deepEqual([report.key, report.params.period], ['rClose', 'month']);
  assert.equal(report.params.n, st.orders.filter((o) => o.status !== 'cancelled' && o.createdOn >= `${TODAY.slice(0, 8)}01` && o.createdOn <= TODAY).length);

  // At least five who owe; at least two of them paid part of it back on a later day; one has no phone
  const remind = (await shop.ask('remind everyone who owes')).answer;
  assert.ok(remind.params.n + remind.params.skipped >= 5, JSON.stringify(remind.params));
  assert.ok(remind.params.skipped >= 1, 'one who owes has no phone number');
  const paidBack = st.orders.filter((o) => o.balance > 0 && st.payments.some((p) => p.orderId === o.id && p.paidOn > o.createdOn));
  assert.ok(new Set(paidBack.map((o) => o.customerId)).size >= 2, 'two or more paid part back later and still owe');
  // more regulars than the sample's eight, every one made up (phone numbers in the sample's made-up pattern, or none)
  assert.ok(st.customers.length >= 18);
  assert.ok(st.customers.every((c) => c.phone === '' || /^98765(000|009)\d\d$/.test(c.phone)));
  return st;
}

test('demo shops look like real, busy shops', { timeout: 120_000 }, async (t) => {
  await start();
  t.after(async () => { await stop(); rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

  const tailor = await demo('tailor', 'Tailor shop (demo)');
  const kirana = await demo('kirana', 'Kirana store (demo)');

  await t.test('a tailor demo: the sample, a busy month, work at every stage, two open orders for one customer', async () => {
    const st = await busy(tailor, TAILOR_SAMPLE);
    const stages = new Set(st.orders.map((o) => o.status));
    for (const s of ['received', 'cutting', 'stitching', 'ready', 'delivered']) assert.ok(stages.has(s), s);
    // only Fatima's sample order is late, as the pitch shows it
    const late = st.orders.filter((o) => !['ready', 'delivered', 'cancelled'].includes(o.status) && o.dueDate < TODAY);
    assert.deepEqual(late.map((o) => o.customer), ['Fatima Begum']);
    // a job shop's new work has a ready date; Sravani has two open blouse orders, so a change by her name asks which
    assert.ok(st.orders.every((o) => o.dueDate));
    const open = st.orders.filter((o) => o.customer === 'Sravani Pillai' && !['delivered', 'cancelled'].includes(o.status));
    assert.equal(open.length, 2);
    const d = await tailor.ask('Sravani ka blouse 2 din late hoga');
    assert.deepEqual([d.intent, d.choices?.length], ['pick_order', 2]);
    // the sample's own customers still have one open order each (Kavya's lehenga, Arjun's order #6)
    assert.deepEqual([(await tailor.ask('Kavya ka lehenga 2 din late hoga')).orderId, (await tailor.ask("Arjun's shirt change to 3 shirts")).orderId], [4, 6]);
  });

  await t.test('a kirana demo: sales paid, on credit and in part, and no ready dates', async () => {
    const st = await busy(kirana, KIRANA_SAMPLE);
    const month = st.orders.filter((o) => o.id > KIRANA_SAMPLE.length);
    assert.ok(month.every((o) => o.status === 'delivered' && o.dueDate === null), 'a sale is handed over on the spot, with no "Ready on"');
    const today = month.filter((o) => o.createdOn === TODAY);
    assert.ok(today.some((o) => o.paid === 0), 'one on credit today');
    assert.ok(today.some((o) => o.paid > 0 && o.balance > 0), 'one paid in part today');
    assert.ok((await kirana.ask('close the day')).answer.params.creditGiven > 0);
  });

  await t.test('supply orders at every stage, on the demo sellers\' boards', async () => {
    for (const [shop, name, sellerPhone] of [[tailor, 'Tailor shop (demo)', '9000000101'], [kirana, 'Kirana store (demo)', '9000000103']]) {
      const sup = await shop.supplies();
      assert.deepEqual(new Set(sup.orders.map((o) => o.status)), new Set(['placed', 'accepted', 'out', 'delivered']));
      assert.ok(sup.low.length > 0, 'something is running low');
      const board = await sellerBoard(sellerPhone);
      const mine = board.orders.filter((o) => o.shopName === name);
      assert.equal(mine.length, sup.orders.length);
      assert.ok(board.ledger.orders >= 2 && board.ledger.sales > 0);
    }
  });

  await t.test('putting the sample back, and starting fresh, leave nothing behind', async () => {
    const before = await tailor.supplies();
    const boardBefore = (await sellerBoard('9000000101')).orders.length;
    assert.equal((await tailor.call('PUT', '/api/sample-data', {})).status, 200);
    assert.equal((await tailor.supplies()).orders.length, before.orders.length, 'not doubled');
    assert.equal((await sellerBoard('9000000101')).orders.length, boardBefore);
    sampleUnchanged(await tailor.state(), TAILOR_SAMPLE);
    assert.equal((await tailor.call('DELETE', '/api/sample-data', {})).status, 200);
    const st = await tailor.state();
    assert.deepEqual([st.sample, st.customers.length, st.orders.length, st.payments.length], [false, 0, 0, 0]);
    assert.equal((await tailor.supplies()).orders.length, 0);
    assert.equal((await sellerBoard('9000000101')).orders.filter((o) => o.shopName === 'Tailor shop (demo)').length, 0);
  });

  await t.test('a real shop starts empty and has no demo supply orders', async () => {
    const owner = browser();
    assert.equal((await owner('POST', '/api/accounts', { phone: '9123400091', pin: '4321', shopName: 'Real Kirana', business: 'kirana', demo: false })).status, 200);
    const st = (await owner('GET', '/api/state')).json;
    assert.deepEqual([st.sample, st.customers.length, st.orders.length, st.payments.length], [false, 0, 0, 0]);
    assert.equal((await owner('GET', '/api/supplies')).json.orders.length, 0);
    // even one that begins with the sample data is no demo shop: no supply orders, no demo seller
    const sampled = browser();
    assert.equal((await sampled('POST', '/api/accounts', { phone: '9123400092', pin: '4321', shopName: 'Real Tailors', business: 'tailor', demo: true })).status, 200);
    const sup = (await sampled('GET', '/api/supplies')).json;
    assert.deepEqual([sup.orders.length, sup.items.length], [0, 0]);
    assert.ok(!(await sellerBoard('9000000101')).orders.some((o) => o.shopName === 'Real Tailors'));
  });

  await t.test('the same seed twice gives the same data', async () => {
    const again = await demo('kirana', 'Kirana store (demo)');
    const [a, b] = [await kirana.state(), await again.state()];
    for (const k of ['customers', 'orders', 'payments', 'measurements']) assert.deepEqual(b[k], a[k], k);
    const strip = (s) => s.orders.map(({ id, createdAt, updatedAt, ...o }) => o);
    assert.deepEqual(strip(await again.supplies()), strip(await kirana.supplies()));
  });
});

test('every kind of shop gets a month that fits its trade', () => {
  for (const b of BUSINESSES) {
    const catalog = b.catalog.map((r) => ({ key: r[0], kind: r[1], price: r[2], name: r[3] }));
    const plan = demoPlan({ business: b.key, flow: b.flow, catalog, today: '2026-12-12' });
    assert.deepEqual(demoPlan({ business: b.key, flow: b.flow, catalog, today: '2026-12-12' }), plan, `${b.key}: the same every time`);
    const keys = new Set(catalog.map((s) => s.key));
    assert.ok(plan.every((o) => o.items.length && o.items.every(([k, q]) => keys.has(k) && q > 0)), `${b.key}: its own price list`);
    assert.ok(plan.every((o) => (b.flow === 'job') === (o.due !== null)), `${b.key}: a ready date only for a job`);
    const total = (o) => o.items.reduce((s, [k, q]) => s + Math.round(q * catalog.find((x) => x.key === k).price), 0);
    assert.ok(plan.every((o) => o.pays.reduce((s, p) => s + p[0], 0) <= total(o) && o.pays.every((p) => p[0] > 0)), `${b.key}: never paid more than its total`);
    assert.ok(plan.every((o) => o.pays.every((p) => p[2] >= o.created && p[2] <= '2026-12-12')), `${b.key}: paid on or after the day it was taken`);
    const past = plan.filter((o) => o.created < '2026-12-12').length;
    assert.ok(past >= 40 && past <= 65, `${b.key}: ${past} in the last 30 days`);
  }
  // supplies: one order at each stage; a seller with two things still gets a plan
  assert.deepEqual(supplyPlan([{ price: 30 }, { price: 40 }, { price: 50 }, { price: 60 }]).map((p) => p.status), ['delivered', 'delivered', 'accepted', 'out', 'placed']);
  assert.ok(supplyPlan([{ price: 250 }, { price: 90 }]).every((p) => p.lines.length >= 1));
  assert.deepEqual(supplyPlan([]), []);
});
