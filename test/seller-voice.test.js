// A partner seller's board by voice: what they say in English, Hindi or Telugu (numbers in words too) becomes one
// proposed action with a line to say back in their language, checked against their own orders and price list:
// another seller's order is "not found", a price is only ever for an item on their list, a shop is found by its
// name however it is spelt. Nothing changes until the page acts on the seller's yes. One sentence fills sign-up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { understandSeller, readSignup, stepsTo } from '../server/seller-voice.js';
import { tr } from '../server/more-langs.js';
import { SELLERS } from '../server/supplies-data.js';
import { LANG_KEYS } from '../public/i18n.js';

// ---------------------------------------------------------------- the rules, on a made-up board
const names = (en) => Object.fromEntries(LANG_KEYS.map((l) => [l, l === 'en' ? en : tr(l, en)]));
const ITEMS = SELLERS[0].items.map(([key, name, price], i) => ({ id: i + 1, key, price, on: key !== 'needles', own: false, names: names(name) }));
const ORDERS = [
  { id: 12, shopName: 'Lakshmi Tailors', shopPhone: '9123400072', items: [{ name: 'Black thread (reel)', qty: 4 }], total: 120, pay: 'cod', status: 'placed' },
  { id: 13, shopName: 'Ravi Tailors', shopPhone: '9123400073', items: [{ name: 'Blouse hooks (packet)', qty: 2 }], total: 80, pay: 'upi', status: 'out' },
  { id: 14, shopName: 'Meena Boutique', shopPhone: '', items: [{ name: 'Zips (dozen)', qty: 1 }], total: 120, pay: 'upi', status: 'delivered' },
  { id: 15, shopName: 'Ravi Tailors', shopPhone: '9123400073', items: [{ name: 'Lining cloth (metre)', qty: 3 }], total: 210, pay: 'cod', status: 'accepted' },
];
const LEDGER = { pct: 5, monthSales: 1200, monthCommission: 60, sales: 3000, orders: 7 };
const read = (text, lang = 'en', over = {}) => understandSeller(text, { lang, orders: ORDERS, items: ITEMS, ledger: LEDGER, itemName: (en, l) => names(en)[l], ...over });

test('an order moved on: accept, out for delivery, delivered, decline, in English, Hindi and Telugu', () => {
  for (const [text, lang, id, status] of [
    ['accept order 12', 'en', 12, 'accepted'], ['ऑर्डर 12 ले लो', 'hi', 12, 'accepted'], ['ఆర్డర్ 12 తీసుకో', 'te', 12, 'accepted'],
    ['order twelve accept', 'en', 12, 'accepted'], ['ఆర్డర్ పన్నెండు తీసుకో', 'te', 12, 'accepted'], ['ऑर्डर बारह स्वीकार करो', 'hi', 12, 'accepted'],
    ['order 15 is out for delivery', 'en', 15, 'out'], ['ऑर्डर 15 भेज दिया', 'hi', 15, 'out'], ['ఆర్డర్ 15 పంపించాను', 'te', 15, 'out'],
    ['delivered order 13', 'en', 13, 'delivered'], ['ऑर्डर 13 डिलीवर हो गया', 'hi', 13, 'delivered'], ['ఆర్డర్ 13 డెలివరీ అయింది', 'te', 13, 'delivered'],
    ['decline order 12', 'en', 12, 'cancelled'], ['ऑर्डर 12 रद्द करो', 'hi', 12, 'cancelled'], ['ఆర్డర్ 12 రద్దు చేయి', 'te', 12, 'cancelled'],
  ]) {
    const c = read(text, lang);
    assert.equal(c.kind, 'move', text);
    assert.equal(c.orderId, id, text);
    assert.equal(c.status, status, text);
    assert.equal(c.confirm, true, `${text}: waits for a yes`);
  }
  // read back in the seller's language, with the shop and the amount
  assert.equal(read('delivered order 13').say, 'Order 13 from Ravi Tailors, ₹80. Mark it delivered? Say yes or no.');
  assert.match(read('ఆర్డర్ 13 డెలివరీ అయింది', 'te').say, /^Ravi Tailors నుండి ఆర్డర్ 13, ₹80\. డెలివరీ అయిందని పెట్టనా\?/);
  assert.match(read('ऑर्डर 13 डिलीवर हो गया', 'hi').say, /^Ravi Tailors का ऑर्डर 13, ₹80। डिलीवर हो गया लिख दें\?/);
  // said "out" while still new: both steps, after one yes
  assert.deepEqual(read('order 12 is out for delivery').steps, ['accepted', 'out']);
  assert.deepEqual(stepsTo('placed', 'delivered'), ['accepted', 'out', 'delivered']);
  assert.equal(stepsTo('delivered', 'out'), null);
  assert.equal(stepsTo('out', 'cancelled'), null);
});

test('a shop found by its name, however it is spelt; two of its orders are asked about', () => {
  for (const [text, lang] of [["Ravi Tailors' order delivered", 'en'], ['రవి టైలర్స్ ఆర్డర్ డెలివరీ అయింది', 'te'], ['रवि टेलर्स का ऑर्डर पहुंच गया', 'hi'], ['ravi tailor order delivered', 'en']]) {
    const c = read(text, lang);
    assert.equal(c.kind, 'move', text);
    assert.equal(c.orderId, 13, `${text}: the one of Ravi's orders that can be delivered`);
  }
  // "tailors" alone names two shops: not enough to choose
  assert.notEqual(read('tailors order delivered').kind, 'move');
  // two of Ravi's orders could be declined? only 15 can (13 is out): it is chosen; Lakshmi's one order by name
  assert.equal(read('decline Ravi Tailors order').orderId, 15);
  assert.equal(read('accept Lakshmi order').orderId, 12);
  const two = read('Ravi Tailors order delivered', 'en', { orders: [...ORDERS, { ...ORDERS[1], id: 16 }] });
  assert.equal(two.kind, 'ask');
  assert.deepEqual(two.orderIds, [13, 16]);
  // "accept the new order" with one new order: that one
  assert.equal(read('accept the new order').orderId, 12);
});

test('an order that is not theirs, or cannot take that step, is refused and changes nothing', () => {
  for (const [text, lang] of [['accept order 99', 'en'], ['ऑर्डर 99 ले लो', 'hi'], ['ఆర్డర్ 99 తీసుకో', 'te']]) {
    const c = read(text, lang);
    assert.equal(c.kind, 'refuse', text);
    assert.equal(c.reason, 'no_order');
    assert.equal(c.confirm, false);
  }
  assert.equal(read('accept order 99').say, "Order 99 isn't one of your orders.");
  const done = read('order 14 delivered');
  assert.equal(done.kind, 'refuse');
  assert.equal(done.reason, 'step');
  assert.equal(read('decline order 13').reason, 'step', 'an order on its way cannot be declined');
});

test('orders read out, the month read out, and a shop to call', () => {
  for (const [text, lang, which] of [['what are my new orders?', 'en', 'new'], ['read my orders', 'en', 'open'], ['मेरे नए ऑर्डर बताओ', 'hi', 'new'], ['నా కొత్త ఆర్డర్లు చదువు', 'te', 'new'], ['నా ఆర్డర్లు చదువు', 'te', 'open']]) {
    const c = read(text, lang);
    assert.equal(c.kind, 'read_orders', text);
    assert.equal(c.which, which, text);
    assert.equal(c.confirm, false);
  }
  assert.equal(read('what are my new orders?').say, 'New orders: 1. Order 12, Lakshmi Tailors: Black thread × 4. ₹120, Cash on delivery, Sent.');
  assert.match(read('read my orders').say, /^Orders waiting: 3\./);
  assert.match(read('నా కొత్త ఆర్డర్లు చదువు', 'te').say, /కొత్త ఆర్డర్లు: 1\. ఆర్డర్ 12, Lakshmi Tailors: నల్ల దారం × 4/);
  assert.equal(read('what are my new orders?', 'en', { orders: [] }).say, 'You have no new orders.');
  for (const [text, lang] of [['how much did I sell this month?', 'en'], ['my commission', 'en'], ['इस महीने कितना बेचा', 'hi'], ['ఈ నెల ఎంత అమ్మాను', 'te'], ['నా కమీషన్ ఎంత', 'te']]) {
    assert.equal(read(text, lang).kind, 'ledger', text);
  }
  assert.equal(read('my commission').say, "This month you sold ₹1,200. VyapariHelp's commission is ₹60, so you keep ₹1,140. Delivered so far: 7 orders, ₹3,000.");
  for (const [text, lang] of [['call Lakshmi Tailors', 'en'], ['లక్ష్మి టైలర్స్ కి ఫోన్ చేయి', 'te'], ['लक्ष्मी टेलर्स को फोन करो', 'hi'], ['call order 12', 'en']]) {
    const c = read(text, lang);
    assert.equal(c.kind, 'call', text);
    assert.equal(c.phone, '9123400072', text);
  }
  assert.equal(read('call Meena Boutique').reason, 'no_phone');
});

test('the price list by voice: only items on it, a new price, an item of their own, stopped and sold again', () => {
  for (const [text, lang, price] of [['black thread is now 35 rupees', 'en', 35], ['black thread price 35', 'en', 35], ['काला धागा 35 रुपये', 'hi', 35], ['నల్ల దారం ధర 35', 'te', 35], ['black thread price thirty five', 'en', 35]]) {
    const c = read(text, lang);
    assert.equal(c.kind, 'price', text);
    assert.equal(c.itemId, 1, text);
    assert.equal(c.price, price, text);
    assert.equal(c.from, 30);
    assert.equal(c.confirm, true);
  }
  assert.equal(read('black thread is now 35 rupees').say, 'Black thread is ₹30 now. Make it ₹35? Say yes or no.');
  // "thread" names two items: which one is asked, nothing is guessed
  const which = read('thread price 35');
  assert.equal(which.kind, 'ask');
  assert.deepEqual(which.itemIds, [1, 2]);
  // a price for something not on the list is refused; the same price is said to be so
  assert.equal(read('cement price 300').kind, 'refuse');
  assert.equal(read('black thread price 30').reason, 'same_price');
  // their own item: name, unit and price as said
  for (const [text, lang, name, unit] of [['add zip packet 20 rupees', 'en', 'Zip', 'packet'], ['ज़िप पैकेट 20 रुपये जोड़ो', 'hi', 'ज़िप', 'पैकेट'], ['జిప్ ప్యాకెట్ 20 రూపాయలు జోడించు', 'te', 'జిప్', 'ప్యాకెట్']]) {
    const c = read(text, lang);
    assert.equal(c.kind, 'add_item', text);
    assert.equal(c.name, name, text);
    assert.equal(c.unit, unit, text);
    assert.equal(c.price, 20);
  }
  for (const [text, lang] of [['stop selling buttons', 'en'], ['बटन बंद करो', 'hi'], ['బటన్లు అమ్మడం ఆపు', 'te']]) {
    const c = read(text, lang);
    assert.equal(c.kind, 'item_on', text);
    assert.equal(c.itemId, 4);
    assert.equal(c.on, false);
  }
  assert.equal(read('sell machine needles again').on, true);
  assert.equal(read('sell buttons again').reason, 'already_on');
});

test('new orders read aloud, turned on and off by voice; anything else is not guessed', () => {
  assert.deepEqual([read('read new orders aloud').kind, read('read new orders aloud').on], ['speak_new', true]);
  assert.equal(read('stop reading new orders aloud').on, false);
  assert.equal(read('కొత్త ఆర్డర్లు వచ్చినప్పుడు గట్టిగా చదువు', 'te').on, true);
  for (const text of ['hello there', 'what is the weather', '']) assert.equal(read(text).kind, 'unknown', text);
  assert.match(read('hello there', 'te').say, /అర్థం కాలేదు/);
});

test('one sentence fills the sign-up form, never the PIN', () => {
  assert.deepEqual(readSignup('Sri Lakshmi Tailoring Materials, owner Ravi, 90000 12345, Begum Bazaar Hyderabad, I sell to tailors and salons'),
    { phone: '9000012345', ownerName: 'Ravi', businesses: ['tailor', 'salon'], name: 'Sri Lakshmi Tailoring Materials', area: 'Begum Bazaar Hyderabad' });
  const te = readSignup('శ్రీ లక్ష్మి టైలరింగ్ మెటీరియల్స్, ఓనర్ రవి, 90000 12345, బేగం బజార్ హైదరాబాద్, టైలర్లు మరియు సెలూన్లకు అమ్ముతాను');
  assert.deepEqual([te.phone, te.ownerName, te.area, te.businesses], ['9000012345', 'రవి', 'బేగం బజార్ హైదరాబాద్', ['tailor', 'salon']]);
  const hi = readSignup('श्री लक्ष्मी टेलरिंग मटीरियल्स, मालिक रवि, 90000 12345, बेगम बाज़ार हैदराबाद, मैं दर्ज़ियों और सैलून को बेचता हूँ');
  assert.deepEqual([hi.phone, hi.ownerName, hi.businesses], ['9000012345', 'रवि', ['tailor', 'salon']]);
  const pin = readSignup('Ravi Spares, owner Ravi, 98765 43210, PIN 1234, Kukatpally');
  assert.equal(pin.phone, '9876543210');
  assert.ok(!('pin' in pin) && !JSON.stringify(pin).includes('1234'), JSON.stringify(pin));
});

// ---------------------------------------------------------------- the routes
const PORT = 3606; // its own (3604, 3605: agent-supplies.test.js)
const B = `http://localhost:${PORT}`;
const browser = () => {
  let cookie = '';
  return async (method, p, body) => {
    const r = await fetch(B + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };
};

test('the routes: a seller session, their own orders only, nothing changed before the yes, a limit per minute', async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-seller-voice-'));
  const { SINGLE_SHOP, ...env } = process.env;
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: path.join(import.meta.dirname, '..'),
    env: { ...env, PORT: String(PORT), DATA_DIR: dataDir, TZ: 'Asia/Kolkata', OLLAMA_URL: '', WHISPER_URL: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '', SELLER_TURNS_PER_MINUTE: '12' },
  });
  let out = ''; child.stdout.on('data', (b) => { out += b; });
  try {
    for (let i = 0; i < 100 && !out.includes('running on'); i++) await new Promise((r) => setTimeout(r, 100));
    // a tailor shop orders thread from the demo tailoring seller
    const shop = browser();
    assert.equal((await shop('POST', '/api/accounts', { phone: '9123400091', pin: '1234', shopName: 'Lakshmi Tailors', business: 'tailor', demo: true })).status, 200);
    const thread = (await shop('GET', '/api/supplies')).json.items.find((it) => it.names.en === 'Black thread (reel)');
    const N = (await shop('POST', '/api/supply-orders', { lines: [{ supplyId: thread.id, qty: 4 }], pay: 'cod' })).json.ids[0];

    // without a seller session: nothing
    const nobody = browser();
    for (const p of ['/api/supplier/understand', '/api/supplier/speech']) assert.equal((await nobody('POST', p, { text: 'accept order 1' })).status, 401, p);
    assert.equal((await fetch(`${B}/api/supplier/transcriptions?lang=en`, { method: 'POST', headers: { 'content-type': 'audio/webm' }, body: new Uint8Array(200) })).status, 401);

    const tailor = browser();
    const signed = await tailor('POST', '/api/supplier/session', { phone: '9000000101', pin: '1234' });
    assert.equal(signed.status, 200);
    assert.deepEqual(signed.json.features, { sarvam: false, sarvamTTS: false, localSpeech: false, ai: false }, 'the page is told which speech it has');
    let r = await tailor('POST', '/api/supplier/understand', { text: `accept order ${N}`, lang: 'en' });
    assert.equal(r.status, 200);
    assert.equal(r.json.kind, 'move');
    assert.equal(r.json.orderId, N);
    assert.equal(r.json.say, `Order ${N} from Lakshmi Tailors, ₹120. Accept it? Say yes or no.`);
    assert.equal(r.json.by, 'rules');
    r = await tailor('POST', '/api/supplier/understand', { text: `ఆర్డర్ ${N} తీసుకో`, lang: 'te' });
    assert.match(r.json.say, /తీసుకోనా\?/);
    r = await tailor('POST', '/api/supplier/understand', { text: 'black thread is now 35 rupees', lang: 'hi' });
    assert.equal(r.json.kind, 'price');
    assert.match(r.json.say, /^काला धागा अभी ₹30 है। ₹35 कर दें\?/);
    // understanding changed nothing: the order is still new, the price still 30
    const state = (await tailor('GET', '/api/supplier')).json;
    assert.equal(state.orders.find((o) => o.id === N).status, 'placed');
    assert.equal((await tailor('GET', '/api/supplier/price-list')).json.items.find((it) => it.key === 'thread_black').price, 30);
    // the yes: the page uses the routes a tap uses
    assert.equal((await tailor('PATCH', `/api/supplier/orders/${N}`, { status: 'accepted' })).json.orders.find((o) => o.id === N).status, 'accepted');

    // another seller: the tailor's order is not theirs, and is "not found" as any number that does not exist
    const mechanic = browser();
    await mechanic('POST', '/api/supplier/session', { phone: '9000000102', pin: '1234' });
    r = await mechanic('POST', '/api/supplier/understand', { text: `order ${N} delivered` });
    assert.equal(r.json.kind, 'refuse');
    assert.equal(r.json.reason, 'no_order');
    r = await mechanic('POST', '/api/supplier/understand', { text: 'call Lakshmi Tailors' });
    assert.notEqual(r.json.kind, 'call', 'another seller\'s shop is not found by name either');
    r = await mechanic('POST', '/api/supplier/understand', { text: 'black thread price 35' });
    assert.equal(r.json.kind, 'refuse', 'nor another seller\'s item');
    assert.equal((await mechanic('POST', '/api/supplier/understand', { text: '' })).status, 400);

    // a limit per minute, per seller
    let last;
    for (let i = 0; i < 14; i++) last = await mechanic('POST', '/api/supplier/understand', { text: 'read my orders' });
    assert.equal(last.status, 429);
    assert.equal(last.json.error, 'too_fast');
    assert.equal((await tailor('POST', '/api/supplier/understand', { text: 'read my orders' })).status, 200, 'another seller is not held up');

    // sign-up by voice: open (no session), fields only, never a PIN
    r = await nobody('POST', '/api/suppliers/understand', { text: 'Test Traders, owner Test Owner, 91234 00093, PIN 4321, Test Bazaar, I sell to tailors' });
    assert.equal(r.status, 200);
    assert.equal(r.json.fields.phone, '9123400093');
    assert.ok(!JSON.stringify(r.json).includes('4321'));
  } finally {
    child.kill();
    await new Promise((r) => setTimeout(r, 300));
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { /* still held */ }
  }
});
