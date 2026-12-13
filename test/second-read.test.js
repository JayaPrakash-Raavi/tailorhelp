// The second reader for long sentences: what the model says is checked against the shop, the two
// readings are merged, and where they differ the other reading is kept beside the card.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { cleanCard, mergeCards, cardPrompt, wordCount } from '../server/second-read.js';

const services = [
  { id: 1, key: 'blouse', kind: 'garment', price: 350, name_en: 'Blouse stitching', name_te: 'బ్లౌజ్ కుట్టు' },
  { id: 2, key: 'pant', kind: 'garment', price: 550, name_en: 'Pant stitching', name_te: 'ప్యాంట్ కుట్టు' },
  { id: 3, key: 'fall', kind: 'work', price: 100, name_en: 'Saree fall', name_te: 'చీర ఫాల్' },
];
const today = '2026-12-09';

test('the model is shown the price list and today, and asked for JSON', () => {
  const p = cardPrompt('Ravi two pants', { services, lang: 'te', today, business: 'Tailor shop' });
  assert.match(p, /Today is Wednesday, 2026-12-09/);
  assert.match(p, /2\|Pant stitching\|ప్యాంట్ కుట్టు/);
  assert.match(p, /"Ravi two pants"/);
  assert.equal(wordCount('  a b  c '), 3);
});

test('what the model says is checked: only real items, phones, dates and sums', () => {
  const c = cleanCard(JSON.stringify({ kind: 'order', name: 'Mrs. Kavitha', phone: '+91 98765 43210', items: [{ id: 2, qty: 2 }, { id: 99, qty: 1 }, { id: 1, qty: -1 }, { id: 2, qty: 1 }], ready: '2026-12-12', advance: 300.4 }), { services, today });
  assert.deepEqual(c, { kind: 'order', credit: false, name: 'Kavitha', phone: '9876543210', items: [{ serviceId: 2, key: 'pant', kind: 'garment', price: 550, qty: 3 }], ready: '2026-12-12', advance: 300 });
  const bad = cleanCard('```json\n{"kind":"order","name":"x","phone":"12345","items":"many","ready":"2020-01-01","advance":"lots"}\n```', { services, today });
  assert.deepEqual(bad, { kind: 'order', credit: false, name: '', phone: '', items: [], ready: null, advance: null });
  assert.equal(cleanCard('not json', { services, today }), null);
  assert.equal(cleanCard('[1,2]', { services, today }), null);
  assert.equal(cleanCard('{"kind":"weather"}', { services, today }).kind, 'other');
});

const who = (name) => (name === 'Lakshmi' ? { customer: { id: 1, name: 'Lakshmi Devi' } } : { newCustomer: { name, phone: '' } });
const rulesCard = (over) => ({ intent: 'new_order', text: '', customer: null, candidates: [], items: [], dueDate: null, advance: null, missing: [], ...over });
const model = (over) => ({ kind: 'order', name: '', phone: '', items: [], ready: null, advance: null, ...over });

test('what the rules left empty is filled from the model', () => {
  const out = mergeCards(rulesCard({ newCustomer: { name: 'Ravi', phone: '' }, items: [{ serviceId: 2, qty: 2 }] }),
    model({ name: 'Ravi Shankar', phone: '9000000001', items: [{ serviceId: 2, qty: 2 }], ready: '2026-12-12', advance: 200 }), who);
  assert.deepEqual(out.newCustomer, { name: 'Ravi Shankar', phone: '9000000001' }); // the surname the rules missed
  assert.equal(out.dueDate, '2026-12-12');
  assert.equal(out.advance, 200);
  assert.equal(out.doubts, undefined);
  assert.deepEqual(out.checked, ['phone', 'dueDate', 'advance']);
});

test('a different name the model heard is used, and the rules\' guess kept beside it when it could be a name', () => {
  // As the rules read it: "Details" after "customer"; the model heard Ravi
  let out = mergeCards(rulesCard({ text: 'new customer Details enter, name Ravi', newCustomer: { name: 'Details', phone: '9000000001' } }), model({ name: 'Ravi' }), who);
  assert.deepEqual(out.newCustomer, { name: 'Ravi', phone: '9000000001' }); // the phone the rules heard stays
  assert.deepEqual(out.doubts, { name: { name: 'Details' } });
  // "So basically ..." gave "Basically": no one is called that, so it is not offered back
  out = mergeCards(rulesCard({ text: 'So basically the customer is Ramesh Babu', newCustomer: { name: 'Basically', phone: '' } }), model({ name: 'Ramesh Babu' }), who);
  assert.equal(out.newCustomer.name, 'Ramesh Babu');
  assert.equal(out.doubts, undefined);
  // A name the model heard that is a saved customer becomes that customer
  out = mergeCards(rulesCard({ text: 'okay Lakshmi', newCustomer: { name: 'Okay', phone: '' } }), model({ name: 'Lakshmi' }), who);
  assert.deepEqual(out.customer, { id: 1, name: 'Lakshmi Devi' });
  assert.equal(out.newCustomer, undefined);
});

test('a price said for an item goes on it, whichever reader heard it; a count it placed is no longer left over', () => {
  // The model heard "embroidery ... 1500": that is the item's price, not the shop's 100
  const m = cleanCard(JSON.stringify({ kind: 'order', name: 'Sriram', items: [{ id: 3, qty: 1, price: 1500 }, { id: 1, qty: 2, price: 0 }, { id: 2, qty: 1, price: 'lots' }] }), { services, today });
  assert.deepEqual(m.items.map((i) => [i.key, i.qty, i.price, i.priced]), [['fall', 1, 1500, true], ['blouse', 2, 350, undefined], ['pant', 1, 550, undefined]]);
  // The same items read by both: the said price the rules left over fills in. The total now differs from the rules'
  // reading, so theirs is kept beside it and the items are unsure (amber; a spoken yes asks which)
  const sameRules = rulesCard({ newCustomer: { name: 'Sriram', phone: '' }, items: [{ serviceId: 3, qty: 1, price: 100 }, { serviceId: 1, qty: 2, price: 350 }, { serviceId: 2, qty: 1, price: 550 }], unused: ['1500'] });
  const same = mergeCards(sameRules, m, who);
  assert.deepEqual(same.items.map((i) => [i.key ?? i.serviceId, i.qty, i.price]), [[3, 1, 1500], [1, 2, 350], [2, 1, 550]]);
  assert.deepEqual(same.checked, ['price']);
  assert.equal(same.unused, undefined);
  assert.deepEqual(same.doubts, { items: { items: sameRules.items } });
  assert.deepEqual(same.unsure, ['items']);
  // The model read first (preferModel): its count wins, a price only the rules heard stays on the item, and
  // the rules' reading is kept beside it; the "1" the rules could not place was a count the model placed
  const rules = rulesCard({ newCustomer: { name: 'Sriram', phone: '' }, items: [{ serviceId: 3, qty: 2, price: 1500 }, { serviceId: 1, qty: 2, price: 350 }], unused: ['1', '7'] });
  const first = mergeCards(rules, cleanCard(JSON.stringify({ kind: 'order', name: 'Sriram', items: [{ id: 3, qty: 1 }, { id: 1, qty: 2 }] }), { services, today }), who, { preferModel: true });
  assert.deepEqual(first.items.map((i) => [i.key, i.qty, i.price, i.priced]), [['fall', 1, 1500, undefined], ['blouse', 2, 350, undefined]]);
  assert.deepEqual(first.doubts, { items: { items: rules.items } });
  assert.equal(first.unused, undefined); // the rules' leftovers belong to their reading, which is now the doubt
  // The model read first, but says "today" (Saturday, when "by Saturday" was said) against the rules' next Saturday: the rules' date is kept
  const dated = mergeCards(rulesCard({ customer: { id: 1, name: 'Lakshmi Devi' }, items: [{ serviceId: 1, qty: 1 }], dueDate: '2026-12-19' }), model({ name: 'Lakshmi', items: [{ serviceId: 1, qty: 1 }], ready: '2026-12-12' }), who, { preferModel: true, today: '2026-12-12' });
  assert.deepEqual([dated.dueDate, dated.doubts], ['2026-12-19', { dueDate: { dueDate: '2026-12-12' } }]);
  const later = mergeCards(rulesCard({ customer: { id: 1, name: 'Lakshmi Devi' }, items: [{ serviceId: 1, qty: 1 }], dueDate: '2026-12-19' }), model({ name: 'Lakshmi', items: [{ serviceId: 1, qty: 1 }], ready: '2026-12-14' }), who, { preferModel: true, today: '2026-12-12' });
  assert.deepEqual([later.dueDate, later.doubts], ['2026-12-14', { dueDate: { dueDate: '2026-12-19' } }]);
  // Read second (the rules preferred): the rules' count stays and the model's is the doubt, with the rules' price on it
  const second = mergeCards(rules, cleanCard(JSON.stringify({ kind: 'order', name: 'Sriram', items: [{ id: 3, qty: 1 }, { id: 1, qty: 2 }] }), { services, today }), who);
  assert.deepEqual(second.items, rules.items);
  assert.deepEqual(second.doubts.items.items.map((i) => [i.key, i.qty, i.price]), [['fall', 1, 1500], ['blouse', 2, 350]]);
});

test('a saved customer the rules found stays; where the readings differ, the other is shown', () => {
  const rules = rulesCard({ customer: { id: 1, name: 'Lakshmi Devi' }, items: [{ serviceId: 1, qty: 2 }], dueDate: '2026-12-11', advance: 300 });
  const out = mergeCards(rules, model({ name: 'Meena', items: [{ serviceId: 1, qty: 3 }], ready: '2026-12-12', advance: 500 }), who);
  assert.deepEqual(out.customer, { id: 1, name: 'Lakshmi Devi' });
  assert.deepEqual([out.items, out.dueDate, out.advance], [[{ serviceId: 1, qty: 2 }], '2026-12-11', 300]);
  assert.deepEqual(out.doubts, { name: { name: 'Meena' }, items: { items: [{ serviceId: 1, qty: 3 }] }, dueDate: { dueDate: '2026-12-12' }, advance: { advance: 500 } });
  // The same reading twice is no doubt at all
  assert.equal(mergeCards(rules, model({ name: 'Lakshmi', items: [{ serviceId: 1, qty: 2 }], ready: '2026-12-11', advance: 300 }), who).doubts, undefined);
});

test('a sentence the rules could not read becomes the model\'s order; a question or payment is left alone', () => {
  const out = mergeCards({ intent: 'unknown', text: 'x', missing: [] }, model({ name: 'Sunita', items: [{ serviceId: 2, qty: 1 }] }), who);
  assert.equal(out.intent, 'new_order');
  assert.deepEqual([out.newCustomer.name, out.items.length, out.missing], ['Sunita', 1, []]);
  // A long sentence the rules took for a stage change, with no order to change, is the model's order
  const st = mergeCards({ intent: 'status', status: 'stitching', missing: ['customer'], text: 'x' }, model({ name: 'Kavitha', items: [{ serviceId: 2, qty: 1 }] }), who);
  assert.deepEqual([st.intent, st.newCustomer?.name, st.status, st.missing], ['new_order', 'Kavitha', undefined, []]);
  const known = { intent: 'status', status: 'ready', orderId: 4, missing: [] };
  assert.equal(mergeCards(known, model({ name: 'Kavitha' }), who), known);
  const q = { intent: 'question', question: { kind: 'owe' } };
  assert.equal(mergeCards(q, model({ name: 'Sunita' }), who), q);
  const r = rulesCard({ newCustomer: { name: 'Ravi', phone: '' } });
  assert.equal(mergeCards(r, model({ kind: 'payment', name: 'Ravi' }), who), r);
  assert.equal(mergeCards(r, null, who), r);
});

test('through the server: a long sentence is read twice, a short one only by the rules', async () => {
  const asked = [];
  let reply = {};
  const gemini = http.createServer((req, res) => {
    let raw = ''; req.on('data', (b) => { raw += b; });
    req.on('end', () => {
      const body = JSON.parse(raw);
      asked.push({ url: req.url, key: req.headers['x-goog-api-key'], prompt: body.contents[0].parts[0].text, json: body.generationConfig?.responseMimeType });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }));
    });
  });
  await new Promise((r) => gemini.listen(0, r));
  const PORT = 3591;
  const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-second-'));
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: path.join(import.meta.dirname, '..'),
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, SINGLE_SHOP: '1', TZ: 'Asia/Kolkata', OLLAMA_URL: '', WHISPER_URL: '', SARVAM_API_KEY: '', GEMINI_API_KEY: 'test-key', GEMINI_URL: `http://127.0.0.1:${gemini.address().port}`, GEMINI_COUNTER_MODEL: 'g-test', COUNTER_AI: '' },
  });
  const ask = async (text) => (await (await fetch(`http://localhost:${PORT}/api/counter/understand`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) })).json()).draft;
  try {
    for (let i = 0; i < 60; i++) { try { await fetch(`http://localhost:${PORT}/api/health`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    const st = await (await fetch(`http://localhost:${PORT}/api/state`)).json();
    const pant = st.services.find((s) => s.key === 'pant');
    // The rules read "So basically ..." as a name; the model heard the customer and the advance
    reply = { kind: 'order', name: 'Ramesh Babu', phone: '', items: [{ id: pant.id, qty: 2 }], ready: '', advance: 400 };
    let d = await ask('So basically please write a new order, the customer is Ramesh Babu from Ameerpet, two pants, he paid four hundred');
    assert.equal(asked.length, 1);
    assert.equal(asked[0].key, 'test-key');
    assert.equal(asked[0].json, 'application/json');
    assert.match(asked[0].prompt, new RegExp(`${pant.id}\\|Pant stitching`));
    assert.equal(d.intent, 'new_order');
    assert.equal(d.newCustomer?.name, 'Ramesh Babu');
    assert.deepEqual(d.items.map((i) => [i.key, i.qty]), [['pant', 2]]);
    assert.equal(d.advance, 400);
    // A short command never waits for the model
    d = await ask('Lakshmi 2 blouses Friday advance 300');
    assert.equal(asked.length, 1);
    assert.equal(d.customer.name, 'Lakshmi Devi');
    // A model that answers nonsense, or not at all, leaves the rules' card as it was
    reply = 'garbage';
    d = await ask('Lakshmi wants two blouses stitched and she will collect them on Friday evening');
    assert.equal(d.customer.name, 'Lakshmi Devi');
    assert.equal(d.doubts, undefined);
    // An ordinary sentence with no measurements is not broken into dictation notes ("Wants", "Evening")
    assert.deepEqual(d.sheet ?? [], []);
    assert.deepEqual(d.items.map((i) => [i.key, i.qty]), [['blouse', 2]]);

    // The owner corrects the card and saves it: nothing is asked, and the correction is kept quietly
    reply = { kind: 'order', name: 'Kavitha', phone: '', items: [{ id: pant.id, qty: 1 }], ready: '', advance: 0 };
    d = await ask('Kavitha wants one pant stitched, she is going to pick it up later in the week');
    assert.deepEqual(d.read, { name: 'Kavitha', phone: '', items: [[pant.id, 1]], dueDate: d.dueDate, advance: null });
    const fixed = { ...d, items: [{ serviceId: pant.id, qty: 2 }], dueDate: '2026-12-31', advance: 200 };
    const saved = await (await fetch(`http://localhost:${PORT}/api/counter/save`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ draft: fixed }) })).json();
    assert.equal(saved.reply.key, 'rOrder');
    // A card saved as it was read is no correction
    const plain = await ask('Lakshmi 2 blouses Friday advance 300');
    await fetch(`http://localhost:${PORT}/api/counter/save`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ draft: plain }) });
    // The next long sentence shows the model that correction, as an example of how this shop talks
    const before = asked.length;
    await ask('Meena wants one pant stitched, she is going to pick it up sometime next week');
    assert.equal(asked.length, before + 1);
    const prompt = asked.at(-1).prompt;
    assert.match(prompt, /this shop's owner corrected the reading/);
    assert.match(prompt, /Kavitha wants one pant stitched/);
    assert.ok(prompt.includes(`"items":[{"id":${pant.id},"qty":2}],"ready":"2026-12-31","advance":200`), prompt.slice(-900));
    assert.doesNotMatch(prompt, /Lakshmi 2 blouses Friday advance 300/);
  } finally {
    child.kill();
    await new Promise((r) => child.on('exit', r));
    gemini.close();
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

test('past the day\'s limit the rules read alone, nothing fails, and the page is told the cloud is off', async () => {
  let calls = 0;
  const gemini = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      calls++;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"kind":"order","name":"Kavitha","items":[]}' }] } }] }));
    });
  });
  await new Promise((r) => gemini.listen(0, r));
  const PORT = 3593;
  const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-limit-'));
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: path.join(import.meta.dirname, '..'),
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, SINGLE_SHOP: '1', TZ: 'Asia/Kolkata', OLLAMA_URL: '', WHISPER_URL: '', SARVAM_API_KEY: '', GEMINI_API_KEY: 'test-key', GEMINI_URL: `http://127.0.0.1:${gemini.address().port}`, AI_SHOP_DAILY: '3', COUNTER_AI: '' },
  });
  const ask = async (text) => fetch(`http://localhost:${PORT}/api/counter/understand`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
  try {
    for (let i = 0; i < 60; i++) { try { await fetch(`http://localhost:${PORT}/api/health`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    for (let i = 0; i < 6; i++) {
      const r = await ask(`Kavitha wants ${i + 1} blouses stitched and she will collect them on Friday evening`);
      assert.equal(r.status, 200);
      const d = (await r.json()).draft;
      assert.deepEqual(d.items.map((x) => [x.key, x.qty]), [['blouse', i + 1]]); // the rules still read every one
    }
    assert.equal(calls, 3); // the model was asked only as often as the day allows
    const st = await (await fetch(`http://localhost:${PORT}/api/state`)).json();
    assert.equal(st.features.pricePhoto, false); // the page is told the paid services are off for today
  } finally {
    child.kill();
    await new Promise((r) => child.on('exit', r));
    gemini.close();
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

// "lakshmi do blouse ek saree fall teen sau advance": the AI's one blouse was shown first, the rules' right two under
// "Also heard". When the two differ on a count or on money, the rules' reading is shown first if they placed every number
// said; otherwise the other is shown first and the field is unsure (amber, and a spoken yes asks which).
test('readings that differ on a count or money: the rules first when they placed every number, else unsure', () => {
  const lakshmi = { customer: { id: 1, name: 'Lakshmi Devi' } };
  const rules = rulesCard({ ...lakshmi, text: 'lakshmi do blouse ek saree fall teen sau advance', items: [{ serviceId: 1, qty: 2, price: 350 }, { serviceId: 3, qty: 1, price: 100 }], advance: 300 });
  const ai = model({ name: 'Lakshmi', items: [{ serviceId: 1, qty: 1 }, { serviceId: 3, qty: 1 }], advance: 300 });
  for (const preferModel of [true, false]) {
    const out = mergeCards(rules, ai, who, { preferModel });
    assert.deepEqual(out.items.map((i) => [i.serviceId, i.qty]), [[1, 2], [3, 1]], `the rules' two blouses first (preferModel ${preferModel})`);
    assert.deepEqual(out.doubts.items.items.map((i) => [i.serviceId, i.qty]), [[1, 1], [3, 1]], "the AI's reading beside it");
    assert.equal(out.unsure, undefined, 'nothing to pick: the rules placed every number');
    assert.equal(out.rulesFirst, preferModel ? true : undefined, 'and the card says whose reading is first');
  }
  // An advance they differ on, the rules sure: the rules' advance, the AI's beside it
  const adv = mergeCards(rules, model({ name: 'Lakshmi', items: [{ serviceId: 1, qty: 2 }, { serviceId: 3, qty: 1 }], advance: 200 }), who, { preferModel: true });
  assert.deepEqual([adv.advance, adv.doubts, adv.unsure], [300, { advance: { advance: 200 } }, undefined]);
  // A number the rules left over: the trusted reader's reading first, the field unsure
  const loose = { ...rules, unused: ['5'] };
  const unsureItems = mergeCards(loose, ai, who, { preferModel: true });
  assert.deepEqual(unsureItems.items.map((i) => [i.serviceId, i.qty]), [[1, 1], [3, 1]]);
  assert.deepEqual(unsureItems.unsure, ['items']);
  const unsureAdv = mergeCards({ ...loose, items: [{ serviceId: 1, qty: 1, price: 350 }, { serviceId: 3, qty: 1, price: 100 }] }, model({ name: 'Lakshmi', items: [{ serviceId: 1, qty: 1 }, { serviceId: 3, qty: 1 }], advance: 200 }), who, { preferModel: true });
  assert.deepEqual([unsureAdv.advance, unsureAdv.doubts.advance, unsureAdv.unsure], [200, { advance: 300 }, ['advance']]);
  // The helper reader (not preferred) with the rules unsure: the rules' reading stays first, still unsure
  const helper = mergeCards(loose, ai, who);
  assert.deepEqual([helper.items.map((i) => i.qty), helper.unsure], [[2, 1], ['items']]);
  // A language the rules do not read (Bengali): the model first, the field unsure, however the numbers fell
  const bn = mergeCards(rules, ai, who, { preferModel: true, rulesRead: false });
  assert.deepEqual([bn.items.map((i) => i.qty), bn.unsure], [[1, 1], ['items']]);
  // When they agree, nothing changes: no doubt, nothing unsure
  const agreed = mergeCards(rules, model({ name: 'Lakshmi', items: [{ serviceId: 1, qty: 2 }, { serviceId: 3, qty: 1 }], advance: 300 }), who, { preferModel: true });
  assert.deepEqual([agreed.doubts, agreed.unsure, agreed.items.map((i) => i.qty), agreed.advance], [undefined, undefined, [2, 1], 300]);
});
