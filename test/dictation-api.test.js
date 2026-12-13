import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const appDir = path.join(import.meta.dirname, '..');

// A server of our own on a fresh database, with no model and no cloud keys: the rules alone.
// Test files run at the same time, so the port is outside the others' (local-ai uses 3490-3539),
// and we wait for our own server's "running" line rather than for whatever answers on the port.
async function start(port, dataDir) {
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: appDir,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, SINGLE_SHOP: '1', TZ: 'Asia/Kolkata', WHISPER_URL: '', OLLAMA_URL: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '' },
  });
  let out = '';
  child.stdout.on('data', (b) => { out += b; });
  child.stderr.on('data', (b) => { out += b; });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${out}`)), 10_000);
    child.stdout.on('data', () => { if (out.includes(`localhost:${port}`)) { clearTimeout(timer); resolve(); } });
    child.on('exit', () => { clearTimeout(timer); reject(new Error(`server exited:\n${out}`)); });
  });
  const stop = () => new Promise((r) => { if (child.exitCode !== null || child.signalCode) r(); else { child.on('exit', r); child.kill(); } });
  const post = async (p, body) => {
    const r = await fetch(`http://localhost:${port}${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, json: await r.json() };
  };
  const state = async () => (await fetch(`http://localhost:${port}/api/state`)).json();
  return { stop, post, state };
}

test('A long dictation on the Counter becomes one order with its measurements and notes, grouped by dress', async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'tailorhelp-dict-'));
  const app = await start(3571, dataDir);
  try {
    const text = 'పేరు స్వాతి. మొత్తం రెండు dresses. First dress యొక్క top length పదిహేను inches, నడుము ముప్పై, sleeve పది. '
      + 'Back neck deep ఉండాలి. Second dress కి top length నలభై, భుజం పద్నాలుగు. advance 500';
    const before = (await app.state()).orders.length; // the sample orders
    const { json: { draft } } = await app.post('/api/counter/understand', { text });
    assert.equal(draft.intent, 'new_order');
    assert.equal(draft.newCustomer?.name, 'స్వాతి');
    assert.deepEqual(draft.items.map((i) => [i.key, i.qty]), [['dress', 2]]);
    assert.equal(draft.advance, 500);
    assert.deepEqual(draft.missing, []);
    assert.deepEqual(draft.sheet.map((f) => [f.category, f.label, f.value]), [
      ['డ్రెస్ 1', 'టాప్ పొడవు', '15'], ['డ్రెస్ 1', 'నడుము', '30'], ['డ్రెస్ 1', 'స్లీవ్', '10'], ['డ్రెస్ 1', 'వెనుక మెడ', 'డీప్'],
      ['డ్రెస్ 2', 'టాప్ పొడవు', '40'], ['డ్రెస్ 2', 'భుజం', '14'],
    ]);
    assert.ok(draft.sheet.find((f) => f.label === 'వెనుక మెడ').isNote);
    assert.equal(draft.sheetBy, undefined, 'no model is set, so nothing is labelled as AI');

    // Nothing is saved until Save; then it is an ordinary order, with a corrected value kept
    assert.equal((await app.state()).orders.length, before);
    draft.sheet[1].value = '31';
    const saved = await app.post('/api/counter/save', { draft });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.reply.key, 'rOrder');
    const order = saved.json.orders.find((o) => o.id === saved.json.reply.params.id);
    assert.equal(order.customer, 'స్వాతి');
    assert.equal(order.total, 900);
    assert.equal(order.paid, 500);
    assert.equal(order.balance, 400);
    assert.equal(order.sheet.length, 6);
    assert.equal(order.sheet[1].value, '31');
    assert.equal(order.spoken, text);

    // A sheet from outside is cleaned: unknown units dropped, rows without a label dropped
    const odd = await app.post('/api/counter/save', { draft: { ...draft, sheet: [{ label: 'Chest', value: '34', unit: 'feet' }, { value: '9' }] } });
    assert.deepEqual(odd.json.orders.find((o) => o.id === odd.json.reply.params.id).sheet, [{ category: '', label: 'Chest', value: '34', unit: '' }]);

    // Short sentences keep their own cards
    assert.equal((await app.post('/api/counter/understand', { text: 'Meena blouse chest 34 waist 30 length 15' })).json.draft.intent, 'measurement');
    assert.deepEqual((await app.post('/api/counter/understand', { text: 'Lakshmi two blouses ready Friday advance 500' })).json.draft.sheet, undefined);
    assert.equal((await app.post('/api/counter/understand', { text: 'Kavya paid 200 on UPI' })).json.draft.intent, 'payment');
  } finally {
    await app.stop();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('Bills from the old Voice Bill tab become orders at start-up', async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'tailorhelp-mig-'));
  let app = await start(3572, dataDir);
  await app.stop();
  // A bill as the old tab saved it, for a customer who is not on the list yet
  const raw = new DatabaseSync(path.join(dataDir, 'tailorhelp.db'));
  const dress = raw.prepare("SELECT id FROM services WHERE key = 'dress'").get().id;
  raw.prepare(`INSERT INTO voice_bills (customer_name, phone, fields_json, items_json, due_date, advance, total, spoken, created_on)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run('Sarita', '9000000003',
    JSON.stringify([{ key: 'waist', label: 'Waist', value: '30', unit: 'in', category: 'Dress 1' }, { key: 'note', label: 'Lining given', value: 'Yes', isNote: true }]),
    JSON.stringify([{ serviceId: dress, key: 'dress', name: 'Dress stitching', qty: 2, price: 450 }, { serviceId: 999, name: 'Unknown', qty: 1, price: 50 }]),
    '2026-12-05', 300, 950, 'Sarita two dresses', '2026-11-28');
  raw.close();
  app = await start(3572, dataDir);
  try {
    const s = await app.state();
    const order = s.orders.find((o) => o.customer === 'Sarita');
    assert.ok(order, 'the bill is now an order');
    assert.equal(order.phone, '9000000003');
    assert.deepEqual(order.items.map((i) => [i.key, i.qty, i.price]), [['dress', 2, 450]], 'an item not on the price list is left out');
    assert.equal(order.dueDate, '2026-12-05');
    assert.equal(order.paid, 300);
    assert.equal(order.balance, 600);
    assert.equal(order.createdOn, '2026-11-28');
    assert.deepEqual(order.sheet.map((f) => f.label), ['Waist', 'Lining given']);
    const left = new DatabaseSync(path.join(dataDir, 'tailorhelp.db'));
    assert.equal(left.prepare('SELECT COUNT(*) AS n FROM voice_bills').get().n, 0);
    left.close();
  } finally {
    await app.stop();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('Every reading says how it was read, and "send the bill" finds the customer\'s latest order', async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'tailorhelp-how-'));
  const app = await start(3573, dataDir);
  try {
    const { json: { draft } } = await app.post('/api/counter/understand', { text: 'Lakshmi 2 blouses Friday advance 500', today: '2026-12-12' });
    assert.equal(draft.intent, 'new_order');
    assert.equal(draft.how.rules, 'new_order');
    assert.ok(Number.isFinite(draft.how.ms));
    assert.equal(draft.how.model, undefined); // no model set up: the rules alone, and the card says so

    const saved = await app.post('/api/counter/save', { draft, today: '2026-12-12' });
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    const name = draft.customer?.name ?? draft.newCustomer.name;
    const latest = saved.json.orders.filter((o) => o.customer === name).sort((a, b) => b.id - a.id)[0];
    const { json: { draft: send } } = await app.post('/api/counter/understand', { text: `send ${name.split(' ')[0]}'s bill on WhatsApp` });
    assert.equal(send.intent, 'share');
    assert.equal(send.orderId, latest.id);
    assert.deepEqual(send.missing, []);
    const { json: { draft: nobody } } = await app.post('/api/counter/understand', { text: 'send the bill for order 9999' });
    assert.equal(nobody.orderId, null);
    assert.deepEqual(nobody.missing, ['order']);
  } finally {
    await app.stop();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test("Said into the card's own mic, a whole new reading changes the card that is open instead of replacing it", async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'tailorhelp-cardmic-'));
  const app = await start(3574, dataDir);
  try {
    const today = '2026-12-12';
    const { json: { draft: card } } = await app.post('/api/counter/understand', { text: 'Lakshmi 2 blouses Friday', today });
    assert.equal(card.intent, 'new_order');
    assert.equal(card.customer.name, 'Lakshmi Devi');
    assert.equal(card.dueDate, '2026-12-18');
    // Another customer, more items and another day said to the card: all of it goes on this card
    const { json: { draft: changed, changed: fields } } = await app.post('/api/counter/understand', { text: 'Sriram phone 9000000009, one churidar and two shirts by Monday', today, current: card, amend: true });
    assert.equal(changed.intent, 'new_order');
    assert.deepEqual(changed.newCustomer, { name: 'Sriram', phone: '9000000009' });
    assert.equal(changed.customer, null);
    assert.deepEqual(changed.items.map((i) => [i.key, i.qty]), [['blouse', 2], ['churidar', 1], ['shirt', 2]]);
    assert.equal(changed.dueDate, '2026-12-14');
    assert.deepEqual([...fields].sort(), ['customer', 'dueDate', 'items', 'phone']);
    assert.deepEqual(changed.how.amended.sort(), ['customer', 'dueDate', 'items', 'phone']);
    // An item named again takes the count said now; the rest of the card stays
    const { json: again } = await app.post('/api/counter/understand', { text: 'blouses 3', today, current: changed, amend: true });
    assert.deepEqual(again.draft.items.map((i) => [i.key, i.qty]), [['blouse', 3], ['churidar', 1], ['shirt', 2]]);
    assert.equal(again.draft.newCustomer.name, 'Sriram');
    assert.ok(again.changed.includes('items'));
    // A payment said to an order card is no change to it: the reading comes back as itself, with nothing changed
    const { json: pay } = await app.post('/api/counter/understand', { text: 'Ravi paid 500 cash', today, current: changed, amend: true });
    assert.equal(pay.draft.intent, 'payment');
    assert.equal(pay.changed, undefined);
    // The same new reading without the card's mic takes the card's place, as it always did
    const { json: fresh } = await app.post('/api/counter/understand', { text: 'Sriram phone 9000000009, one churidar and two shirts by Monday', today, current: card });
    assert.equal(fresh.changed, undefined);
    assert.deepEqual(fresh.draft.items.map((i) => [i.key, i.qty]), [['churidar', 1], ['shirt', 2]]);
  } finally {
    await app.stop();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('A card sent twice is saved once, and a blank or a greeting is read at once as nothing', async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'tailorhelp-twice-'));
  const app = await start(3575, dataDir);
  try {
    const { json: { draft } } = await app.post('/api/counter/understand', { text: 'Kavya 2 blouses Friday advance 100', today: '2026-12-13' });
    const before = (await app.state()).orders.length;
    const card = { ...draft, nonce: 'tap-1' };
    const a = await app.post('/api/counter/save', { draft: card, today: '2026-12-13' });
    const b = await app.post('/api/counter/save', { draft: card, today: '2026-12-13' });
    assert.equal(a.json.reply.key, 'rOrder');
    assert.deepEqual(b.json.reply, a.json.reply); // the same answer, not a second order
    assert.equal((await app.state()).orders.length, before + 1);
    const c = await app.post('/api/counter/save', { draft: { ...draft, nonce: 'tap-2' }, today: '2026-12-13' });
    assert.equal(c.json.reply.key, 'rOrder');
    assert.equal((await app.state()).orders.length, before + 2); // another card is another order
    for (const text of ['', '   ', 'hello', 'thank you', 'ధన్యవాదాలు', '123']) {
      const { json: { draft: d } } = await app.post('/api/counter/understand', { text });
      assert.equal(d.intent, 'unknown', JSON.stringify(text));
      assert.ok(d.how.ms < 500, `${JSON.stringify(text)} took ${d.how.ms} ms`);
    }
  } finally {
    await app.stop();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('"How this was understood": the rules alone, with why the AI was not asked, and the open /under-the-hood page and its counts', async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'tailorhelp-hood-'));
  const port = 3576;
  const app = await start(port, dataDir);
  try {
    // A short command the rules read in full: no AI is asked, and the card says so
    const { json: { draft: short } } = await app.post('/api/counter/understand', { text: 'Lakshmi 2 blouses Friday advance 500', lang: 'en', today: '2026-12-12' });
    assert.equal(short.how.rules, 'new_order');
    assert.equal(short.how.why, 'clear');
    assert.equal(short.how.lang, 'en');
    assert.equal(short.how.langFrom, 'screen');
    assert.equal(short.how.learned, 0);
    assert.equal(short.how.model, undefined);
    // Natural speech would have gone to an AI reader, but none is set up: the rules read it alone, and why is said
    const { json: { draft: long } } = await app.post('/api/counter/understand', { text: 'Lakshmi wants two blouses stitched, she will collect them on Friday evening', lang: 'en', today: '2026-12-12' });
    assert.equal(long.how.why, 'noAi');
    assert.equal(long.how.wanted, 'long');
    assert.equal(long.how.model, undefined);
    // A Telugu sentence on an English screen: the language is found from the words
    const { json: { draft: te } } = await app.post('/api/counter/understand', { text: 'లక్ష్మి 2 బ్లౌజులు శుక్రవారం', lang: 'en', today: '2026-12-12' });
    assert.equal(te.how.lang, 'te');
    assert.equal(te.how.langFrom, 'words');
    // A greeting is not worth reading; a question is not an order
    assert.equal((await app.post('/api/counter/understand', { text: 'hello' })).json.draft.how.why, 'nothing');
    assert.equal((await app.post('/api/counter/understand', { text: 'what is ready?' })).json.draft.how.why, 'notOrder');
    // Nothing secret travels with it
    assert.doesNotMatch(JSON.stringify(long.how), /key|token|http/i);

    // A correction the owner made before saving is counted for the next sentence
    const fixed = { ...short, advance: 400 };
    assert.equal((await app.post('/api/counter/save', { draft: fixed, today: '2026-12-12' })).status, 200);
    const { json: { draft: next } } = await app.post('/api/counter/understand', { text: 'Kavya 1 blouse', today: '2026-12-12' });
    assert.equal(next.how.learned, 1);

    // The page at its clean address, and its counts: for the whole server, nothing of any one shop
    const page = await fetch(`http://localhost:${port}/under-the-hood`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Under the hood/);
    const old = await fetch(`http://localhost:${port}/under-the-hood.html`, { redirect: 'manual' });
    assert.equal(old.status, 301);
    assert.equal(old.headers.get('location'), '/under-the-hood');
    const counts = await (await fetch(`http://localhost:${port}/api/under-the-hood`)).json();
    assert.equal(counts.sentences, 6);
    assert.equal(counts.rulesAlone, 6);
    assert.equal(counts.aiRead, 0);
    assert.equal(counts.corrections, 1);
    assert.equal(counts.on.ai, null);
    assert.equal(counts.businesses, 15);
    assert.equal(counts.languages, 11);
    assert.doesNotMatch(JSON.stringify(counts), /Lakshmi|Kavya|blouse/i);
  } finally {
    await app.stop();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
