// The rest of a day at the counter by voice, with no AI key (the rules alone), in English, Hindi and Telugu:
// take back the last save, change a saved order, a new price, the language, the pages the Counter's words
// did not reach, finding or calling a customer, supplies ordered from the Counter, choosing between two
// customers, and a count said again on an open card. Then one sentence in a newer language through a
// stand-in model's rewrite. Nothing here is saved without the card's own yes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { undoSaid, languageSaid, pageSaid, suppliesAsked, editSaid, priceSaid, priceOnly, candidatePicked } from '../server/voice-commands.js';

const appDir = path.join(import.meta.dirname, '..');
// Other suites run at the same time: each server here gets a port nobody is using
const freePort = () => new Promise((r) => { const srv = net.createServer().listen(0, () => { const { port } = srv.address(); srv.close(() => r(port)); }); });

// ---------------------------------------------------------------- the words alone
test('undo: said in three languages, alone; never with a name or a number', () => {
  for (const s of ['undo', 'undo that', 'that was wrong', 'take it back', 'no that was wrong', 'galat ho gaya', 'गलत हो गया', 'वापस लो', 'गलती हो गई',
    'తప్పు అయింది', 'వెనక్కి తీసుకో', 'అది తప్పయింది']) {
    assert.deepEqual(undoSaid(s), { intent: 'undo', what: null }, s);
  }
  assert.equal(undoSaid('cancel the last payment').what, 'payment');
  assert.equal(undoSaid('पिछला पेमेंट हटाओ').what, 'payment');
  assert.equal(undoSaid('చివరి ఆర్డర్ రద్దు చేయి').what, 'order');
  for (const s of ['cancel', 'no', 'Meena galat naap', 'undo 500', 'order 3 cancel', 'wrong size blouse for Lakshmi']) assert.equal(undoSaid(s), null, s);
});

test('the language: named with a cue, or alone', () => {
  const cases = { 'speak Hindi': 'hi', 'switch to English': 'en', 'हिंदी में बोलो': 'hi', 'तेलुगु में बात करो': 'te', 'తెలుగులో మాట్లాడు': 'te', 'Telugu': 'te',
    'ఇంగ్లీష్ లో మాట్లాడు': 'en', 'বাংলায় বলো': 'bn', 'मराठी': 'mr', 'speak Malayalam': 'ml' };
  for (const [s, lang] of Object.entries(cases)) assert.deepEqual(languageSaid(s), { intent: 'set_language', lang }, s);
  for (const s of ['Lakshmi Telugu', 'Hindi teacher 2 blouses', 'speak']) assert.equal(languageSaid(s), null, s);
});

test('the pages the Counter did not reach: Supplies, the Assistant, the reports', () => {
  const cases = { 'open supplies': 'supplies', supplies: 'supplies', 'सामान दिखाओ': 'supplies', 'సరుకులు చూపించు': 'supplies', assistant: 'assistant',
    'असिस्टेंट खोलो': 'assistant', 'అసిస్టెంట్ తెరువు': 'assistant', 'go to reports': 'insights', 'रिपोर्ट दिखाओ': 'insights', 'రిపోర్ట్ చూపించు': 'insights' };
  for (const [s, target] of Object.entries(cases)) assert.deepEqual(pageSaid(s), { intent: 'navigate', target }, s);
  assert.equal(pageSaid('stock of rice'), null);
});

test('supplies, a saved order changed, a new price, and which of two customers', () => {
  assert.equal(suppliesAsked('order 2 reels black thread'), '2 reels black thread');
  assert.equal(suppliesAsked('काला धागा 2 रील मंगाओ'), 'काला धागा 2 रील');
  assert.equal(suppliesAsked('నల్ల దారం 2 రీళ్లు తెప్పించు'), 'నల్ల దారం 2 రీళ్లు');
  assert.equal(suppliesAsked('order 2 rice', { shopItems: true }), null); // the shop's own item: a sale
  assert.equal(suppliesAsked('Lakshmi 2 blouses'), null);

  assert.deepEqual(editSaid('change order 3 to Saturday'), { orderId: 3, rest: 'saturday' });
  assert.deepEqual(editSaid('ऑर्डर 3 बदलो शनिवार'), { orderId: 3, rest: 'शनिवार' });
  assert.deepEqual(editSaid('ఆర్డర్ 3 మార్చు శనివారం'), { orderId: 3, rest: 'శనివారం' });
  assert.equal(editSaid('Arjun ka order badlo 3 shirts').orderId, undefined); // 3 is a count, not the order
  assert.equal(editSaid('order 3 ready'), null);

  const services = [{ id: 1, key: 'blouse', name_en: 'Blouse', price: 350, keywords: ['blouse', 'ब्लाउज', 'బ్లౌజ'] }, { id: 2, key: 'sugar', name_en: 'Sugar', price: 45, keywords: ['sugar', 'चीनी', 'పంచదార'] }];
  for (const s of ['blouse price 600', 'change blouse price to 600', 'ब्लाउज का रेट 600 करो', 'బ్లౌజ్ ధర 600', 'బ్లౌజ్ ధర 600 చేయి']) assert.equal(priceSaid(s, services)?.price, 600, s);
  assert.equal(priceSaid('चीनी का दाम 48 रुपये किलो', services)?.serviceId, 2);
  for (const s of ['Lakshmi blouse price 600', '2 blouse price 600', 'blouse 600', 'blouse price']) assert.equal(priceSaid(s, services), null, s);
  assert.equal(priceOnly('make it 650'), 650);
  assert.equal(priceOnly('रेट 650'), 650);
  assert.equal(priceOnly('Lakshmi 650'), null);

  const two = [{ id: 3, name: 'Priya Reddy' }, { id: 2, name: 'Priya Sharma' }];
  for (const [s, id] of [['Reddy', 3], ['sharma', 2], ['the second one', 2], ['first', 3], ['दूसरी वाली', 2], ['पहली', 3], ['రెండో ఆవిడ', 2], ['రెడ్డి', 3]]) {
    assert.equal(candidatePicked(s, two)?.id, id, s);
  }
  assert.equal(candidatePicked('Priya', two), null); // both are Priya
});

// ---------------------------------------------------------------- through the real server, rules only
let child, dataDir, PORT;
const call = async (method, p, body) => {
  const r = await fetch(`http://localhost:${PORT}${p}`, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => ({})) };
};
const say = async (text, current, lang = 'en') => {
  const r = await call('POST', '/api/counter/understand', { text, lang, ...(current ? { current } : {}) });
  assert.equal(r.status, 200, text);
  return r.json;
};
const save = async (draft) => {
  const r = await call('POST', '/api/counter/save', { draft });
  assert.equal(r.status, 200, `saving ${JSON.stringify(draft).slice(0, 120)}: ${JSON.stringify(r.json).slice(0, 200)}`);
  return r.json;
};

before(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-voice-'));
  PORT = await freePort();
  child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: appDir, env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, SINGLE_SHOP: '1', TZ: 'Asia/Kolkata', WHISPER_URL: '', OLLAMA_URL: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '' },
  });
  for (let i = 0; i < 80; i++) { try { await fetch(`http://localhost:${PORT}/api/health`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
});
after(async () => {
  await new Promise((r) => { if (child.exitCode !== null) r(); else { child.on('exit', r); child.kill(); } });
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('undo by voice: the order, the payment, the stage and the price just saved, each after a yes', async () => {
  // an order taken, then "undo": a card that takes it back; nothing goes until it is saved
  const order = (await say('Lakshmi 2 blouses Friday advance 300')).draft;
  const id = (await save(order)).reply.params.id;
  let d = (await say('undo')).draft;
  assert.deepEqual([d.intent, d.orderId, d.customer.name], ['undo_order', id, 'Lakshmi Devi']);
  assert.ok((await call('GET', '/api/state')).json.orders.some((o) => o.id === id), 'still there before the yes');
  assert.equal((await save(d)).reply.key, 'rUndone');
  assert.ok(!(await call('GET', '/api/state')).json.orders.some((o) => o.id === id));

  // a payment, then "गलत हो गया" (Hindi)
  const pay = (await save((await say('Fatima paid 200')).draft)).reply.params.paymentId;
  d = (await say('गलत हो गया', null, 'hi')).draft;
  assert.deepEqual([d.intent, d.paymentId, d.amount], ['undo_payment', pay, 200]);
  assert.equal((await save(d)).reply.key, 'rPaymentUndone');

  // a stage, then "తప్పు అయింది" (Telugu): the stage it was before
  await save({ ...(await say('order 2 delivered')).draft, allowOwed: true });
  d = (await say('తప్పు అయింది', null, 'te')).draft;
  assert.deepEqual([d.intent, d.orderId, d.status, d.reopen], ['status', 2, 'ready', true]);
  await save(d);
  assert.equal((await call('GET', '/api/state')).json.orders.find((o) => o.id === 2).status, 'ready');

  // the kind can be named: "cancel the last payment" passes over the stage change after it
  await save((await say('Meena paid 100')).draft);
  await save((await say('order 1 ready')).draft);
  d = (await say('cancel the last payment')).draft;
  assert.deepEqual([d.intent, d.amount], ['undo_payment', 100]);

  // an order already taken back is passed over; one from another day is not taken back, and it says so
  d = (await say('undo the last order')).draft;
  assert.ok(d.intent === 'say' || (d.intent === 'undo_order' && d.orderId !== id), JSON.stringify(d));
  // with a card still open, "undo" drops that card: nothing was saved
  const open = (await say('Meena 2 blouses Friday')).draft;
  assert.deepEqual((await say('that was wrong', open)).draft.intent, 'undo');
  assert.equal((await say('that was wrong', open)).draft.open, true);
});

test('a saved order changed by voice, and a new price, behind the yes (and the owner PIN where set)', async () => {
  let d = (await say('change order 3 to Saturday')).draft;
  assert.deepEqual([d.intent, d.orderId, d.customer.name], ['edit_order', 3, 'Fatima Begum']);
  assert.equal(new Date(`${d.dueDate}T00:00:00Z`).getUTCDay(), 6, 'a Saturday');
  d = (await say('ऑर्डर 3 बदलो 3 चूड़ीदार', null, 'hi')).draft;
  assert.deepEqual([d.intent, d.orderId, d.items[0].qty], ['edit_order', 3, 3]);
  d = (await say('ఆర్డర్ 3 మార్చు శనివారం', null, 'te')).draft;
  assert.deepEqual([d.intent, d.orderId], ['edit_order', 3]);
  d = (await say("Arjun ka order badlo 3 shirts", null, 'hi')).draft;
  assert.deepEqual([d.intent, d.customer.name, d.items.find((i) => i.key === 'shirt').qty], ['edit_order', 'Arjun Mehta', 3]);
  assert.equal((await say('change order 99 to Friday')).draft.key, 'noSuchOrder');

  // "blouse price 600" (Hindi, Telugu too): a price card; "make it 650" changes it; the yes saves it
  d = (await say('blouse price 600')).draft;
  assert.deepEqual([d.intent, d.key, d.price], ['set_price', 'blouse', 600]);
  assert.equal((await say('ब्लाउज का रेट 600 करो', null, 'hi')).draft.intent, 'set_price');
  assert.equal((await say('బ్లౌజ్ ధర 600', null, 'te')).draft.intent, 'set_price');
  const out = await say('make it 650', d);
  assert.deepEqual([out.draft.price, out.changed], [650, ['price']]);
  assert.equal((await save(out.draft)).reply.key, 'rPrice');
  // with an order card open, "blouse price 600" is that line's price, not the price list's
  const card = (await say('Meena 2 blouses Friday')).draft;
  assert.equal((await say('blouse price 600', card)).draft.intent, 'new_order');
  // and the price change can be taken back
  d = (await say('undo')).draft;
  assert.deepEqual([d.intent, d.price], ['set_price', 350]);
  await save(d);
});

test('the language, the pages, a customer found or called, and supplies, said at the Counter', async () => {
  assert.deepEqual((await say('speak Hindi')).draft.lang, 'hi');
  assert.deepEqual((await say('తెలుగులో మాట్లాడు', null, 'te')).draft.lang, 'te');
  assert.deepEqual((await say('सामान दिखाओ', null, 'hi')).draft.target, 'supplies');
  assert.deepEqual((await say('open assistant')).draft.target, 'assistant');
  let d = (await say('call Lakshmi')).draft;
  assert.deepEqual([d.intent, d.customer.name, d.show], ['navigate', 'Lakshmi Devi', 'phone']);
  assert.equal((await say('लक्ष्मी का नंबर', null, 'hi')).draft.show, 'phone');
  assert.equal((await say('లక్ష్మి నంబర్', null, 'te')).draft.show, 'phone');
  assert.equal((await say('find Priya')).draft.query, 'Priya'); // two Priyas: the list, searched
  for (const [s, lang] of [['order 2 reels black thread', 'en'], ['काला धागा 2 रील मंगाओ', 'hi'], ['నల్ల దారం 2 రీళ్లు తెప్పించు', 'te']]) {
    d = (await say(s, null, lang)).draft;
    assert.equal(d.intent, 'supplies', s);
    assert.equal(d.lines[0].qty, 2, s);
  }
  // what the Counter read before stays as it was
  assert.equal((await say('order 3 ready')).draft.intent, 'status');
  assert.equal((await say('send Fatima bill')).draft.intent, 'share');
  assert.equal((await say('Lakshmi 2 blouses Friday')).draft.intent, 'new_order');
});

test('supplies whose names hold a word the shop sells ("blouse hooks", "saree fall"): every line, never an order', async () => {
  // the README's own example was read as a new order for one blouse
  const BOTH = [{ key: 'thread_black', qty: 2 }, { key: 'hooks', qty: 1 }];
  const { items } = await call('GET', '/api/supplies').then((r) => r.json);
  const keyOf = (id) => items.find((it) => it.id === id)?.key;
  for (const [s, lang, want] of [
    ['order 2 reels black thread and one packet blouse hooks', 'en', BOTH],
    ['2 reels black thread and one packet blouse hooks', 'en', BOTH], // no verb, but black thread is nothing the shop sells
    ['order 2 packets blouse hooks', 'en', [{ key: 'hooks', qty: 2 }]],
    ['order one roll saree fall and 2 packets blouse hooks', 'en', [{ key: 'fall_roll', qty: 1 }, { key: 'hooks', qty: 2 }]],
    ['do reel kaala dhaga aur ek packet blouse hook mangao', 'hi', BOTH],
    ['do reel kaala dhaga aur ek packet hook mangao', 'hi', BOTH],
    ['दो रील काला धागा और एक पैकेट ब्लाउज हुक मंगाओ', 'hi', BOTH],
    ['ऑर्डर 2 रील काला धागा और 1 पैकेट ब्लाउज हुक', 'hi', BOTH],
    ['ఆర్డర్ 2 రీళ్లు నల్ల దారం మరియు ఒక ప్యాకెట్ బ్లౌజ్ హుక్స్', 'te', BOTH],
    ['2 రీళ్లు నల్ల దారం మరియు ఒక ప్యాకెట్ బ్లౌజ్ హుక్స్ తెప్పించు', 'te', BOTH],
  ]) {
    const d = (await say(s, null, lang)).draft;
    assert.equal(d.intent, 'supplies', s);
    assert.deepEqual(d.lines.map((l) => ({ key: keyOf(l.supplyId), qty: l.qty })), want, s);
  }
  // the Supplies tab's own reading too: "order 2" there is no order's number
  const lines = (await call('POST', '/api/supplies/understand', { text: 'order 2 reels black thread and one packet blouse hooks' })).json.lines;
  assert.deepEqual(lines.map((l) => ({ key: keyOf(l.supplyId), qty: l.qty })), BOTH);
  // a customer's order with the same words stays an order
  for (const [s, lang] of [['Lakshmi 2 blouse stitching 700', 'en'], ['Lakshmi 2 blouse and saree fall', 'en'], ['लक्ष्मी 2 ब्लाउज 700', 'hi'], ['లక్ష్మి 2 బ్లౌజ్ 700', 'te'], ['order fall', 'en']]) {
    const d = (await say(s, null, lang)).draft;
    assert.equal(d.intent, 'new_order', s);
  }
  const d = (await say('Lakshmi 2 blouse stitching 700')).draft;
  assert.deepEqual([d.customer.name, d.items[0].key, d.items[0].qty], ['Lakshmi Devi', 'blouse', 2]);
});

test('which of two customers, and a count said again on an open card', async () => {
  const card = (await say('Priya paid 200')).draft;
  assert.equal(card.candidates.length, 2);
  for (const [s, lang, name] of [['Reddy', 'en', 'Priya Reddy'], ['the second one', 'en', 'Priya Sharma'], ['दूसरी वाली', 'hi', 'Priya Sharma'], ['రెడ్డి', 'te', 'Priya Reddy']]) {
    const out = await say(s, card, lang);
    assert.deepEqual([out.draft.customer?.name, out.changed], [name, ['customer']], s);
    assert.equal(out.draft.amount, 200);
  }
  const order = (await say('Meena 2 blouses Friday')).draft;
  for (const [s, lang] of [['3 blouses', 'en'], ['3 ब्लाउज', 'hi'], ['3 బ్లౌజులు', 'te']]) {
    const out = await say(s, order, lang);
    assert.deepEqual([out.draft.customer?.name, out.draft.items[0].qty, out.changed], ['Meena Iyer', 3, ['items']], s);
  }
});

// ---------------------------------------------------------------- a newer language, through the model's rewrite
test('in a language the rules do not read, the model rewrites it and the same command is understood', async () => {
  let rewrite = 'undo';
  const ollama = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = JSON.parse(raw);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ response: body.format === 'json' ? JSON.stringify({ kind: 'other' }) : rewrite }));
    });
  });
  await new Promise((r) => ollama.listen(0, r));
  const AI = await freePort();
  const dir = mkdtempSync(path.join(tmpdir(), 'vyapari-voice-ai-'));
  const app = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: appDir, env: { ...process.env, PORT: String(AI), DATA_DIR: dir, SINGLE_SHOP: '1', TZ: 'Asia/Kolkata', OLLAMA_URL: `http://127.0.0.1:${ollama.address().port}`, WHISPER_URL: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '' },
  });
  try {
    for (let i = 0; i < 80; i++) { try { await fetch(`http://localhost:${AI}/api/health`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    const ask = async (text, lang) => { const j = await (await fetch(`http://localhost:${AI}/api/counter/understand`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, lang }) })).json(); assert.ok(j.draft, JSON.stringify(j)); return j.draft; };
    // Bengali "that was wrong, take it back": nothing to take back yet, and it says so
    let d = await ask('ভুল হয়ে গেছে, ফিরিয়ে নাও', 'bn');
    assert.deepEqual([d.intent, d.key], ['say', 'undoNothing']);
    rewrite = 'open supplies';
    d = await ask('জিনিসপত্রের পাতা খোলো', 'bn');
    assert.deepEqual([d.intent, d.target], ['navigate', 'supplies']);
    rewrite = 'change order 3 saturday';
    d = await ask('ऑर्डर 3 शनिवारी करा', 'mr');
    assert.deepEqual([d.intent, d.orderId], ['edit_order', 3]);
  } finally {
    await new Promise((r) => { app.on('exit', r); app.kill(); });
    ollama.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

// ---------------------------------------------------------------- what an off-script try at the Counter found
test('off-script: a saved order changed by name, a total said, measurements alone, typos, two orders, a long talk', async () => {
  // 1. "change Arjun's order to 3 shirts": his open order #6, never a second order
  let d = (await say("change Arjun's order to 3 shirts")).draft;
  assert.deepEqual([d.intent, d.orderId, d.items.find((i) => i.key === 'shirt').qty], ['edit_order', 6, 3]);
  assert.deepEqual([(await say('अर्जुन का ऑर्डर बदलो 3 शर्ट', null, 'hi')).draft.orderId, (await say('అర్జున్ ఆర్డర్ మార్చు 3 షర్టులు', null, 'te')).draft.orderId], [6, 6]);
  assert.deepEqual((await say("change Kavya's order to 2 blouses")).draft.intent, 'edit_order');
  // with no open order it says so, and nothing new is made
  const none = (await say("change Lakshmi's order to 3 blouses")).draft;
  if (none.intent === 'say') assert.equal(none.key, 'noOpenOrder');
  else assert.equal(none.intent, 'edit_order');

  // 2. "do blouse, 700": 700 is what the two cost (350 each), in English, Hindi words for the number, and Telugu
  for (const [s, lang] of [['Lakshmi ki do blouse, 700, advance 300', 'en'], ['लक्ष्मी की दो ब्लाउज, सात सौ रुपये, एडवांस 300', 'hi'], ['లక్ష్మి రెండు బ్లౌజులు 700 అడ్వాన్స్ 300', 'te']]) {
    d = (await say(s, null, lang)).draft;
    assert.deepEqual([d.items[0].qty, d.items[0].qty * d.items[0].price, d.advance, d.unused], [2, 700, 300, undefined], s);
  }
  d = (await say('Lakshmi 2 blouses 900')).draft;
  assert.equal(d.items[0].qty * d.items[0].price, 900);
  d = (await say('Lakshmi 2 blouses 400 each')).draft;
  assert.equal(d.items[0].price, 400);

  // 3. measurements alone are a measurements card, in inches, and save to her
  for (const [s, lang] of [['Lakshmi measurements: chest 34, waist 30, length 38', 'en'], ['लक्ष्मी का नाप छाती 34 कमर 30 लंबाई 38', 'hi'], ['లక్ష్మి కొలతలు ఛాతీ 34 నడుము 30 పొడవు 38', 'te']]) {
    d = (await say(s, null, lang)).draft;
    assert.deepEqual([d.intent, d.customer?.name, d.unit, d.values], ['measurement', 'Lakshmi Devi', 'in', { chest: 34, waist: 30, length: 38 }], s);
  }
  assert.equal((await save({ ...d, garment: 'blouse' })).reply.key.startsWith('rMeas'), true);

  // 5. a name, an item and a day, mis-spelt, are an order, never a question
  d = (await say('Meena wants tree blouzes, redy friday')).draft;
  assert.deepEqual([d.intent, d.customer?.name, d.items?.[0]?.key, d.items?.[0]?.qty], ['new_order', 'Meena Iyer', 'blouse', 3]);
  assert.equal((await say('Meena two bluzes friday')).draft.intent, 'new_order');
  assert.equal((await say('what is due friday')).draft.intent, 'question'); // a real question stays one

  // 6. two customers, each with their items: the first order, and the second said next
  for (const [s, lang] of [['Meena two blouses and Kavya one kurti', 'en'], ['मीना दो ब्लाउज और काव्या एक कुर्ती', 'hi'], ['మీనా రెండు బ్లౌజులు మరియు కావ్య ఒక కుర్తీ', 'te']]) {
    d = (await say(s, null, lang)).draft;
    assert.deepEqual([d.customer?.name, d.items.length, d.items[0].qty], ['Meena Iyer', 1, 2], s);
    const second = (await say(d.next, null, lang)).draft;
    assert.deepEqual([second.customer?.name, second.items[0].key], ['Kavya Rao', 'kurti'], s);
  }

  // 7. a long talk that ends in an order: the order
  d = (await say('I had such a long day today, the electricity went off twice and the boy did not come, my back hurts, and the rates of everything are going up every week, what can one do, anyway, the main thing is, add one alteration for Lakshmi ready tomorrow, 100')).draft;
  assert.deepEqual([d.intent, d.customer?.name, d.items?.[0]?.key], ['new_order', 'Lakshmi Devi', 'alteration']);
});

test('off-script: a name in another script is the same customer (Ravi, রবি, రవి, ਰਵੀ)', async () => {
  const { parse } = await import('../server/parser.js');
  const ctx = { customers: [{ id: 9, name: 'Ravi', phone: '' }], services: [{ id: 1, key: 'shirt', kind: 'garment', price: 450, name_en: 'Shirt', keywords: ['shirt', 'শার্ট'] }], tailors: [], today: '2026-12-12' };
  for (const name of ['রবি', 'రవి', 'ਰਵੀ', 'રવિ', 'രവി', 'रवि']) assert.equal(parse(`${name} shirt`, ctx).customer?.id, 9, name);
});
