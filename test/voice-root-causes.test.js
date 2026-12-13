// One test for each cause the voice audit found behind a dangerous or wrong reading (A to L), and for the
// misreadings a judge found on the live site. The parser's own steps are checked in-process; what the server adds
// (credit in a sale, supplies, a sum said with the items, an order with its measurements) through the real server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parse } from '../server/parser.js';
import { businessOf } from '../server/businesses.js';
import { CUSTOMERS } from '../server/seed-data.js';
import { undoSaid, editSaid, supplyCueSaid } from '../server/voice-commands.js';
import { groupNumbers, tokenize, canon, similarity } from '../server/text.js';
import { cleanCard, mergeCards } from '../server/second-read.js';

const TODAY = '2026-12-12'; // a Saturday
const customers = CUSTOMERS.map(([name, phone], i) => ({ id: i + 1, name, phone }));
const servicesOf = (key) => businessOf(key).catalog.map((r, i) => ({ id: i + 1, key: r[0], kind: r[1], price: r[2], name_en: r[3], keywords: r[7] }));
const read = (business, text) => {
  const b = businessOf(business);
  return parse(text, { customers, services: servicesOf(business), tailors: [], today: TODAY, measures: b.measures, bareMoney: Boolean(b.bareMoney), jobs: b.flow === 'job' });
};
const items = (d) => (d.items ?? []).map((i) => `${i.key}x${i.qty}`).join(' ');
const nums = (s) => groupNumbers(tokenize(s)).join(' ');

test('A: in a salon "cutting" is a haircut, never a tailoring stage', () => {
  assert.equal(items(read('salon', 'ek cutting ek dadi')), 'haircutx1 shavex1');
  assert.equal(items(read('salon', 'do bacchon ki cutting')), 'kids_cutx2');
  assert.equal(items(read('salon', 'hair cut plus beard')), 'haircutx1 beardx1');
  assert.equal(items(read('salon', 'dadi bana do aur champi')), 'shavex1 massagex1', '"bana do" is "do it", not two');
  assert.equal(items(read('salon', 'iddariki cutting shaving')), 'haircutx2 shavex2', 'for two people, each service twice');
  assert.equal(read('tailor', 'Lakshmi blouse cutting').status, 'cutting', 'a tailor still has a cutting stage');
});

test('D: "to", dozens, boxes and strips are counted', () => {
  assert.equal(items(read('kirana', 'to kilo rice one kilo sugar')), 'ricex2 sugarx1');
  assert.equal(items(read('tiffin', 'to idly to vada')), 'idlix2 vadax2');
  assert.equal(items(read('pharmacy', 'paracetamol to strip')), 'paracetamolx2');
  assert.equal(items(read('tailor', 'Lakshmi to blouse')), 'blousex2');
  assert.equal(items(read('kirana', '2 dozen eggs and 3 soap')), 'eggx24 soapx3');
  assert.equal(items(read('kirana', 'ek darjan ande')), 'eggx12');
  assert.equal(items(read('mechanic', 'punk char and water wash for kavya')), 'puncturex1 washx1', '"char" in "punk char" is no four');
  assert.equal(items(read('tailor', 'change to blouse')), 'blousex1', 'an ordinary "to" after a verb stays');
});

test('E: a number word, a unit word or a word between a count and an item is never the customer', () => {
  for (const [biz, s] of [['kirana', 'দুই কেজি চাল এক কেজি চিনি'], ['kirana', 'दोन किलो तांदूळ एक किलो साखर'], ['kirana', 'બે કિલો ચોખા એક કિલો ખાંડ'],
    ['kirana', 'രണ്ട് കിലോ അരി ഒരു കിലോ പഞ്ചസാര'], ['kirana', 'ਦੋ ਕਿਲੋ ਚੌਲ ਇੱਕ ਕਿਲੋ ਖੰਡ'], ['kirana', 'ଦୁଇ କିଲୋ ଚାଉଳ ଏକ କିଲୋ ଚିନି'],
    ['tiffin', 'uh 2 masala dosa and one filter coffee'], ['kirana', 'ek darjan ande'], ['kirana', '2 peti tel']]) {
    const d = read(biz, s);
    assert.equal(d.newCustomer?.name ?? null, null, `${s}: no customer named (${d.newCustomer?.name})`);
  }
  assert.equal(items(read('kirana', 'দুই কেজি চাল এক কেজি চিনি')), 'ricex2 sugarx1');
});

test('G: an order with its price and money given is an order; a thing handed over is delivered; work done is ready', () => {
  const o = read('mechanic', 'uh battery change for Arjun, uh, 1200, he gave thousand');
  assert.equal(o.intent, 'new_order');
  assert.equal(o.items[0].price, 1200);
  assert.equal(o.advance, 1000);
  for (const s of ['Anjali ka order de diya', 'Anjali ki gaadi de di']) {
    const d = read(s.includes('gaadi') ? 'mechanic' : 'tailor', s);
    assert.equal(d.intent, 'status', s);
    assert.equal(d.status, 'delivered', s);
  }
  const r = read('mechanic', 'Kavya ka chain ka kaam ho gaya');
  assert.equal(r.intent, 'status');
  assert.equal(r.status, 'ready');
  assert.equal(read('tailor', 'Arjun ne paanch sau de diye').intent, 'payment', 'money given is still a payment');
});

test('H: "the last one" is undo, not a number', () => {
  for (const s of ['no no cancel that last one', 'remove the last one', 'undo the last one']) assert.ok(undoSaid(s), s);
  assert.equal(undoSaid('cancel 1 blouse'), null);
});

test('I: Telugu and Tamil hundreds; sums said one after another stay apart', () => {
  assert.equal(nums('నూట యాభై'), '150');
  assert.equal(nums('முன்னூறு'), '300');
  assert.equal(nums('सात सौ, तीन सौ एडवांस'), '700 300 एडवांस');
  assert.equal(nums('seven hundred three hundred'), '700 300');
  assert.equal(nums('two thousand three hundred'), '2300');
  assert.equal(nums('ek hazaar paanch sau'), '1500');
  assert.equal(nums('two lakh fifty thousand'), '250000');
  assert.equal(read('kirana', 'ఫాతిమా నూట యాభై ఇచ్చింది').amount, 150);
});

test('J: Hinglish days, "evening", and a date changed with "kar do"', () => {
  assert.equal(read('tailor', 'Suresh bhai ka 2 shirt 1 pant stitching, 500 advance, somvar ko dena hai').dueDate, '2026-12-14', '"somvar ko dena" is a day, not a tailor');
  assert.equal(read('mechanic', 'Suresh splendor general service and brake work, evening ready, 300 advance').dueDate, TODAY);
  assert.equal(read('tailor', 'Lakshmi 2 blouse kal shaam tak').dueDate, '2026-12-13', '"kal" still wins over "shaam"');
  const e = editSaid('order 4 ki date monday kar do');
  assert.equal(e?.orderId, 4);
  assert.equal(e.rest, 'monday');
});

test('K: questions about the day\'s sales and who owes', () => {
  assert.equal(read('kirana', 'aaj ki bikri kitni hui').question?.kind, 'today');
  assert.equal(read('pharmacy', 'आज कितनी बिक्री हुई').question?.kind, 'today');
  assert.equal(read('mechanic', 'who hasn\'t paid').question?.kind, 'owers');
  assert.equal(read('kirana', 'Arjun ka hisaab kitna hai').question?.kind, 'owe');
  assert.equal(read('mobile', 'kitne phone pending hai').question?.kind, 'inProgress');
  assert.equal(read('mobile', 'hello?').intent, 'unknown');
});

test('L: words shops use for things on their lists', () => {
  assert.equal(items(read('mechanic', 'Ramesh ki gaadi ka puncture aur washing')), 'puncturex1 washx1');
  assert.equal(items(read('kirana', 'rendu kilo biyyam oka kilo chakkera')), 'ricex2 sugarx1');
  assert.equal(items(read('pharmacy', 'do patta crocin aur ek khansi ki dawai')), 'paracetamolx2 cough_syrupx1');
  assert.equal(items(read('tailor', 'Fatima 2 pant alteration hundred each')), 'alterationx2', '"pant alteration" is one service');
});

test('names across scripts: Tamil ட்ச, Punjabi without virama, Malayalam chillu, Gujarati and Bengali endings', () => {
  const sure = (a, b) => similarity(canon(a), canon(b)) >= 0.85;
  assert.ok(sure('லட்சுமி', 'Lakshmi'));
  assert.ok(sure('ਲਕਸ਼ਮੀ', 'Lakshmi'));
  assert.ok(sure('അർജുൻ', 'Arjun'));
  assert.ok(sure('ଅର୍ଜୁନ', 'Arjun'));
  assert.equal(read('mechanic', 'અર્જુને પાંચસો આપ્યા').customer?.name, 'Arjun Mehta');
  assert.equal(read('tailor', 'ਲਕਸ਼ਮੀ ਦੋ ਬਲਾਊਜ਼ ਕੱਲ੍ਹ ਪੰਜ ਸੌ ਐਡਵਾਂਸ').customer?.name, 'Lakshmi Devi');
  assert.equal(read('tailor', 'ଲକ୍ଷ୍ମୀ ଦୁଇଟି ବ୍ଲାଉଜ୍ କାଲି ପାଞ୍ଚଶହ ଆଡଭାନ୍ସ').dueDate, '2026-12-13', 'Odia କାଲି is tomorrow');
});

test('live: a lone "one" is never the money when a real sum was said; plain "cancel" cancels nothing', () => {
  const d = read('tailor', 'umm that guy from yesterday, the tall one, gave something like hundred fifty maybe');
  assert.equal(d.intent, 'payment');
  assert.equal(d.amount, 150);
  assert.equal(read('tailor', 'cancel').intent, 'unknown');
  assert.equal(read('tailor', 'Lakshmi ka order cancel').status, 'cancelled', 'with a name it is still a cancel card');
});

test('C: a supply verb is a supply request', () => {
  for (const s of ['10 kilo chawal mangao supplier se', '2 peti tel mangwa do', '10 dibba paracetamol mangao', '2 reel kala dhaga mangao']) assert.ok(supplyCueSaid(s), s);
  assert.equal(supplyCueSaid('Meena 2 blouse'), false);
});

test('AI path: a total said for several, money\'s worth at a pump, a walk-in\'s sale, run-together sums, credit', () => {
  const tailor = servicesOf('tailor');
  const blouse = tailor.find((s) => s.key === 'blouse');
  // "लक्ष्मी की दो ब्लाउज़, सात सौ": the model put 700 on each of two blouses listed at 350
  const m = cleanCard({ kind: 'order', name: 'लक्ष्मी', items: [{ id: blouse.id, qty: 2, price: 700 }], advance: 300 }, { services: tailor, today: TODAY });
  assert.equal(m.items[0].price, 350);
  const each = cleanCard({ kind: 'order', items: [{ id: blouse.id, qty: 2, price: 400 }] }, { services: tailor, today: TODAY });
  assert.equal(each.items[0].price, 400, '400 each, near the list price, stays each one\'s price');
  // "পাঁচশো টাকার পেট্রোল" read as 500 litres
  const petrol = servicesOf('petrol');
  const p = cleanCard({ kind: 'order', items: [{ id: 1, qty: 500 }] }, { services: petrol, today: TODAY, bareMoney: true, said: new Set([500]) });
  assert.ok(Math.abs(p.items[0].qty * p.items[0].price - 500) < 1, `₹500 of petrol, not ${p.items[0].qty} litres`);
  // In a sale shop the rules' guess "দুই" with no name from the model: a walk-in
  const rules = { intent: 'new_order', text: 'দুই কেজি চাল', items: [], newCustomer: { name: 'দুই', phone: '' }, customer: null, candidates: [], missing: [] };
  const merged = mergeCards(rules, { kind: 'order', name: '', phone: '', items: [{ serviceId: 1, key: 'rice', qty: 2, price: 60 }], ready: null, advance: null }, () => ({}), { sale: true, preferModel: true });
  assert.equal(merged.newCustomer, undefined);
  // 70,300 against 300: never an "also heard"
  const run = mergeCards({ intent: 'new_order', text: '', items: [{ serviceId: blouse.id, key: 'blouse', qty: 2, price: 350 }], customer: { id: 1, name: 'Lakshmi Devi' }, candidates: [], advance: 70300, missing: [] },
    { kind: 'order', name: '', phone: '', items: [{ serviceId: blouse.id, key: 'blouse', qty: 2, price: 350 }], ready: null, advance: 300 }, () => ({}), { preferModel: true });
  assert.equal(run.advance, 300);
  assert.equal(run.doubts?.advance, undefined);
  // On credit (বাকি রইল): no "paid now"
  const credit = mergeCards({ intent: 'new_order', text: '', items: [], customer: null, candidates: [], newCustomer: { name: 'রবি', phone: '' }, missing: [] },
    { kind: 'order', name: 'রবি', phone: '', items: [{ serviceId: 1, key: 'rice', qty: 2, price: 60 }], ready: null, advance: 120 }, (name) => ({ newCustomer: { name, phone: '' } }), { sale: true, credit: true, preferModel: true });
  assert.equal(credit.credit, true);
  assert.equal(credit.advance ?? null, null);
});

// ---------------------------------------------------------------- through the server
const PORT = 3612; // its own
async function start() {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-causes-'));
  const { SINGLE_SHOP, ...env } = process.env;
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: path.join(import.meta.dirname, '..'),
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
async function shop(business) {
  const r = await fetch(`http://localhost:${PORT}/api/demo-shops`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ business }) });
  const h = { 'content-type': 'application/json', cookie: r.headers.get('set-cookie').split(';')[0] };
  const call = async (p, body) => (await fetch(`http://localhost:${PORT}${p}`, { method: 'POST', headers: h, body: JSON.stringify(body) })).json();
  return { say: async (text, lang = 'en') => (await call('/api/counter/understand', { text, lang, today: TODAY })).draft, call };
}

test('through the server: credit (B), supplies (C), a sum said with the items (F), and the live site\'s misreadings', { timeout: 120_000 }, async (t) => {
  const stop = await start();
  t.after(stop);
  const kirana = await shop('kirana');
  // B: paying later, said in so many ways, is credit; and "kal" in "paise kal degi" is no due date
  for (const s of ['Kavya ko 1 kilo dal 140 aur 1 litre tel, paise baad mein', 'Meena ko 2 soap, naam pe likh do', 'Arjun 2 soap pay later', 'రవి 2 సబ్బు తర్వాత ఇస్తా']) {
    const d = await kirana.say(s);
    assert.equal(d.credit, true, s);
    assert.ok(!(Number(d.advance) > 0), `${s}: nothing paid now`);
  }
  const salon = await shop('salon');
  const colour = await salon.say('colour lagaya Meena ko, 350, paise kal degi', 'hi');
  assert.equal(colour.credit, true);
  assert.equal(colour.dueDate, null);
  assert.equal((await kirana.say('kiska kitna udhaar baaki hai', 'hi')).question?.kind, 'owers', 'a question about credit keeps its words');
  const bn = await kirana.say('রবি দুই কেজি চাল আর এক লিটার তেল নিল, বাকি রইল', 'bn');
  assert.equal(bn.credit, true);
  assert.equal(items(bn), 'ricex2 oilx1');
  // C: a supply verb is never a sale, even with nothing the seller lists heard
  for (const s of ['10 kilo chawal mangao supplier se', '2 peti tel mangwa do']) assert.equal((await kirana.say(s, 'hi')).intent, 'supplies', s);
  assert.deepEqual((await kirana.say('10 kilo chawal mangao supplier se', 'hi')).lines, [], 'kilos of a thing sold by the bag are not guessed');
  // Live #5: supplies in Latin-script Hinglish
  const tailor = await shop('tailor');
  const lines = (await tailor.call('/api/supplies/understand', { text: '2 reel kaala dhaga aur 1 packet sui bhejo' })).lines;
  assert.equal(lines.length, 2, JSON.stringify(lines));
  assert.equal((await tailor.call('/api/supplies/understand', { text: 'kaala dhaga 2 reel' })).lines[0]?.qty, 2);
  // F: "400 wala" is each one's price; a total said with several lines is the total
  const k = await tailor.say('Kavya ke 2 blouse 400 wala', 'hi');
  assert.equal(k.items[0].price, 400);
  // Live #1: the pitch's headline sentence, in Hindi script and in Hinglish
  for (const s of ['लक्ष्मी की दो ब्लाउज़, सात सौ, तीन सौ एडवांस, शुक्रवार को देना है', 'Lakshmi ki do blouse, 700, advance 300']) {
    const d = await tailor.say(s, 'hi');
    assert.equal(d.items[0].qty * d.items[0].price, 700, s);
    assert.equal(d.advance, 300, s);
  }
  // Live #2: an order and its measurements in one sentence keeps the order, with the sizes in inches on its sheet
  const sized = await tailor.say('Anjali ka churidar, 450, kal tak, chest 34 length 40', 'hi');
  assert.equal(sized.intent, 'new_order');
  assert.equal(items(sized), 'churidarx1');
  assert.equal(sized.items[0].price, 450);
  assert.equal(sized.dueDate, '2026-12-13');
  assert.deepEqual(sized.sheet.map((r) => [r.key, r.value, r.unit]), [['chest', '34', 'in'], ['length', '40', 'in']]);
  // Live #4: a stage for someone with no open order says so, with no card to save
  const none = await tailor.say('Priya Sharma ka order ready hai', 'hi');
  assert.equal(none.intent, 'say');
  assert.equal(none.key, 'noOpenOrder');
  // Live #7 and H through the server
  assert.notEqual((await tailor.say('cancel')).intent, 'status');
});
