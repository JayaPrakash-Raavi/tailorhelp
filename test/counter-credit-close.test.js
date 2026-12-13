// Money owed, money in, and orders changed by name, through the real server with the rules alone:
//   - "Lakshmi 500 udhaar" is credit given (a Goods line on her account), never a payment; "Lakshmi paid 500" stays one
//   - an item not on the price list is named on the card, not only "heard 5"
//   - "close the day", "monthly report", "remind everyone who owes" answer from the shop's own numbers
//   - "Kavya ka lehenga 2 din late hoga" moves her order's date; several open orders ask which one; a new order of
//     something she already has open asks "change it, or a new order?"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const appDir = path.join(import.meta.dirname, '..');
const PORT = 3671; // its own
const TODAY = '2026-12-12';
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

async function start() {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-credit-close-'));
  const { SINGLE_SHOP, ...env } = process.env;
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: appDir,
    env: { ...env, PORT: String(PORT), DATA_DIR: dataDir, TZ: 'Asia/Kolkata', WHISPER_URL: '', OLLAMA_URL: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '' },
  });
  let out = '';
  child.stdout.on('data', (b) => { out += b; });
  child.stderr.on('data', (b) => { out += b; });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${out}`)), 15_000);
    child.stdout.on('data', () => { if (out.includes(`localhost:${PORT}`)) { clearTimeout(timer); resolve(); } });
    child.on('exit', () => { clearTimeout(timer); reject(new Error(`server exited:\n${out}`)); });
  });
  return async () => {
    await new Promise((r) => { if (child.exitCode !== null || child.signalCode) r(); else { child.on('exit', r); child.kill(); } });
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
}

const base = `http://localhost:${PORT}`;
async function shop(business) {
  const r = await fetch(`${base}/api/demo-shops`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ business }) });
  assert.equal(r.status, 200);
  const h = { 'content-type': 'application/json', cookie: r.headers.get('set-cookie').split(';')[0] };
  const post = async (p, body) => (await fetch(base + p, { method: 'POST', headers: h, body: JSON.stringify(body) })).json();
  const read = async (text, lang = 'en') => (await post('/api/counter/understand', { text, lang, today: TODAY })).draft;
  const save = (draft) => post('/api/counter/save', { draft, today: TODAY });
  const state = async () => (await fetch(`${base}/api/state`, { headers: h })).json();
  return { read, save, state };
}

test('credit, the close of the day, and orders changed by name', { timeout: 120_000 }, async (t) => {
  const stop = await start();
  t.after(stop);
  const k = await shop('kirana');
  const before = await k.state();
  const lakshmi = before.customers.find((c) => c.name.startsWith('Lakshmi'));
  const owedBefore = before.orders.filter((o) => o.customerId === lakshmi.id).reduce((s, o) => s + o.balance, 0);

  await t.test('a sum on credit is credit given, never a payment', async () => {
    for (const said of ['Lakshmi 500 udhaar', 'लक्ष्मी 500 उधार', "write 500 in Lakshmi's khata", 'Lakshmi took goods worth 500 on credit']) {
      const d = await k.read(said);
      assert.equal(d.intent, 'new_order', said);
      assert.equal(d.credit, true, said);
      assert.deepEqual(d.items.map((i) => [i.key, i.qty, i.price]), [['goods', 1, 500]], said);
      assert.ok(!d.advance, `${said}: nothing paid`);
    }
    for (const said of ['Lakshmi paid 500', 'Lakshmi ne 500 diye', 'Fatima ne 150 de diye udhaar ka']) assert.equal((await k.read(said)).intent, 'payment', said);
    const saved = await k.save(await k.read('Lakshmi 500 udhaar'));
    assert.equal(saved.reply.key, 'rOrder');
    const order = saved.orders.find((o) => o.id === saved.reply.params.id);
    assert.deepEqual([order.total, order.paid, order.balance], [500, 0, 500]);
    assert.equal(saved.orders.filter((o) => o.customerId === lakshmi.id).reduce((s, o) => s + o.balance, 0), owedBefore + 500, 'she owes 500 more');
    // the Goods line is never on the price list, nor offered back as an item taken off it
    assert.ok(saved.services.find((s) => s.key === 'goods').hidden);
    const owe = await k.read('how much does Lakshmi owe');
    assert.equal(owe.answer.params.amount, owedBefore + 500);
  });

  await t.test("the home page's sentence works in the demo its Try a demo shop opens", async () => {
    const hero = readFileSync(path.join(appDir, 'public', 'welcome-text.js'), 'utf8').match(/step1d: '“([^”]+)\.”'/)[1];
    assert.equal(hero, 'Lakshmi, two kilos of rice and one oil, on credit');
    assert.match(readFileSync(path.join(appDir, 'public', 'welcome.js'), 'utf8'), /const FIRST_DEMO = 'kirana';/); // first in the chooser, and focused
    const d = await k.read(hero);
    assert.deepEqual([d.intent, d.customer?.name, d.credit, d.items.map((i) => [i.key, i.qty])], ['new_order', lakshmi.name, true, [['rice', 2], ['oil', 1]]]);
  });

  await t.test('an item not on the price list is named', async () => {
    const d = await k.read('2 kg sugar 1 litre oil 5 maggi');
    assert.deepEqual(d.items.map((i) => i.key), ['sugar', 'oil']);
    assert.deepEqual(d.unlisted, [{ name: 'Maggi', qty: 5 }]);
    assert.ok(!d.unused, 'the 5 is explained by Maggi');
  });

  await t.test('the money questions, the close of the day and the month, and reminders', async () => {
    for (const said of ['what did I earn today', "today's total", 'aaj ka hisaab', 'galla kitna hua', 'kitna kamaya']) {
      const d = await k.read(said);
      assert.equal(d.intent, 'question', said);
      assert.ok(['today', 'money'].includes(d.question.kind), `${said}: ${d.question.kind}`);
    }
    const s = await k.state();
    const today = s.payments.filter((p) => p.paidOn === TODAY);
    for (const said of ['close the day', 'din band karo', 'aaj ka hisaab batao']) {
      const d = await k.read(said);
      assert.equal(d.answer.key, 'rClose', said);
      const p = d.answer.params;
      assert.equal(p.period, 'today');
      assert.equal(p.amount, today.reduce((x, y) => x + y.amount, 0));
      assert.equal(p.cash + p.upi + p.card, p.amount);
      assert.ok(p.creditGiven >= 500, 'the 500 on credit is in it');
      assert.ok(d.answer.rows.length <= 3 && d.answer.rows.every((r, i, all) => i === 0 || all[i - 1].value >= r.value));
    }
    const month = await k.read('monthly report');
    assert.deepEqual([month.answer.key, month.answer.params.period], ['rClose', 'month']);
    assert.ok(month.answer.params.sales >= (await k.read('close the day')).answer.params.sales);
    const remind = await k.read('remind everyone who owes');
    assert.equal(remind.answer.key, 'rRemind');
    const owing = new Set(s.orders.filter((o) => o.balance > 0 && o.status !== 'cancelled' && o.customer !== 'Walk-in').map((o) => o.customerId));
    assert.equal(remind.answer.params.n + remind.answer.params.skipped, owing.size);
    assert.ok(remind.answer.rows.every((r) => r.phone && r.value > 0));
  });

  const tl = await shop('tailor');
  await t.test('an order changed by name: a count, a day, days late, a date', async () => {
    const s = await tl.state();
    const kavya = s.orders.find((o) => o.customer.startsWith('Kavya') && o.items.some((i) => i.key === 'lehenga'));
    let d = await tl.read("Arjun's shirt change to 3 shirts");
    assert.deepEqual([d.intent, d.orderId, d.items.find((i) => i.key === 'shirt').qty], ['edit_order', 6, 3]);
    d = await tl.read('Kavya ka lehenga 2 din late hoga');
    assert.deepEqual([d.intent, d.orderId, d.dueDate], ['edit_order', kavya.id, addDays(kavya.dueDate > TODAY ? kavya.dueDate : TODAY, 2)]);
    assert.deepEqual(d.items.map((i) => i.qty), kavya.items.map((i) => i.qty), 'the 2 is days, not lehengas');
    d = await tl.read("Fatima's churidar will be late, make it Monday");
    assert.deepEqual([d.intent, d.dueDate], ['edit_order', '2026-12-14']);
    d = await tl.read("Kavya's order ready on 25th");
    assert.deepEqual([d.intent, d.orderId, d.dueDate], ['edit_order', kavya.id, '2026-12-25']);
    // a question stays a question
    assert.equal((await tl.read("is Kavya's order ready on 25th?")).intent, 'question');
    // saved, the change is on the order
    const saved = await tl.save(await tl.read('Kavya ka lehenga 2 din late hoga'));
    assert.equal(saved.reply.key, 'rEdited');
  });

  await t.test('several open orders: which one; the same thing ordered again: change it, or a new order', async () => {
    // Arjun has order 6 with shirts: a new order of shirts asks
    let d = await tl.read('Arjun 2 shirts');
    assert.equal(d.intent, 'new_order');
    assert.equal(d.sameOpen.orderId, 6);
    assert.deepEqual([d.sameOpen.edit.intent, d.sameOpen.edit.orderId, d.sameOpen.edit.items.find((i) => i.key === 'shirt').qty], ['edit_order', 6, 2]);
    // a second open order for Kavya: the change asks which
    await tl.save(await tl.read('Kavya one kurti Friday'));
    d = await tl.read("Kavya's order ready on 25th");
    assert.equal(d.intent, 'pick_order');
    assert.equal(d.choices.length, 2);
    assert.ok(d.choices.every((c) => c.intent === 'edit_order' && c.dueDate === '2026-12-25'));
    // with the item said, only the order that has it
    d = await tl.read('Kavya ka kurti 3 din late');
    assert.deepEqual([d.intent, d.items.map((i) => i.key)], ['edit_order', ['kurti']]);
  });
});
