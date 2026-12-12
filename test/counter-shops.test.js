// The Counter in every kind of shop, through the real server: half a kilo and 250 grams, money's worth,
// pages and copies, what each shop notes on an order, and what is said to a card that is already open.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { itemsTotal } from '../public/units.js';

const appDir = path.join(import.meta.dirname, '..');
const PORT = 3587;

// One server with sign-in on, on a fresh data folder; each kind of shop signs up as its own owner.
async function start() {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-counter-'));
  const { SINGLE_SHOP, ...env } = process.env;
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: appDir,
    env: { ...env, PORT: String(PORT), DATA_DIR: dataDir, TZ: 'Asia/Kolkata', WHISPER_URL: '', OLLAMA_URL: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '' },
  });
  let out = '';
  child.stdout.on('data', (b) => { out += b; });
  child.stderr.on('data', (b) => { out += b; });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${out}`)), 10_000);
    child.stdout.on('data', () => { if (out.includes(`localhost:${PORT}`)) { clearTimeout(timer); resolve(); } });
    child.on('exit', () => { clearTimeout(timer); reject(new Error(`server exited:\n${out}`)); });
  });
  const stop = async () => {
    await new Promise((r) => { if (child.exitCode !== null || child.signalCode) r(); else { child.on('exit', r); child.kill(); } });
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  let owners = 0;
  // A shop of one kind, with its sample customers: say() is the Counter hearing a sentence.
  const shop = async (business, { demo = true } = {}) => {
    let cookie = '';
    const call = async (method, p, body) => {
      const r = await fetch(`http://localhost:${PORT}${p}`, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const set = r.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      return { status: r.status, json: await r.json().catch(() => ({})) };
    };
    const up = await call('POST', '/api/accounts', { phone: `90001${String(10000 + ++owners).slice(-5)}`, pin: '4321', shopName: `Test ${business}`, business, demo });
    assert.equal(up.status, 200, `${business} signs up`);
    const state = async () => (await call('GET', '/api/state')).json;
    const services = (await state()).services;
    const keyOf = (id) => services.find((s) => s.id === id)?.key;
    const say = async (lang, text, current) => {
      const r = await call('POST', '/api/counter/understand', { text, lang, ...(current ? { current } : {}) });
      assert.equal(r.status, 200, text);
      return { ...r.json, draft: r.json.draft ?? {} };
    };
    // what the card shows: "0.5 sugar, 2 soap = 103"
    const line = (d) => `${(d.items ?? []).map((i) => `${i.qty} ${keyOf(i.serviceId)}`).join(', ') || 'no items'} = ${itemsTotal((d.items ?? []).map((i) => ({ qty: i.qty, price: i.price ?? services.find((s) => s.id === i.serviceId)?.price })))}`;
    const sheet = (rows) => (rows ?? []).map((r) => (r.isNote ? `[${r.label}]` : `${r.label} = ${r.value}`)).join(' | ') || '-';
    const commit = async (draft) => {
      const r = await call('POST', '/api/counter/save', { draft });
      assert.equal(r.status, 200, `saving: ${JSON.stringify(r.json).slice(0, 300)}`);
      return r.json.orders.find((o) => o.id === r.json.reply.params.id);
    };
    // each sentence gives the card wanted
    const all = async (cases) => { for (const [lang, text, want] of cases) assert.equal(line((await say(lang, text)).draft), want, `${business} [${lang}] "${text}"`); };
    return { call, state, say, line, sheet, commit, all, services };
  };
  return { stop, shop, out: () => out };
}

test('Every kind of shop hears how much was asked for, and what it comes to', async (t) => {
  const app = await start();
  try {
    await t.test('a kirana store: parts of a kilo and a litre, in five languages', async () => {
      const k = await app.shop('kirana');
      await k.all([
        ['en', 'Ravi half kg sugar', '0.5 sugar = 23'],
        ['en', 'Ravi quarter kg dal and 100 grams sugar', '0.25 dal, 0.1 sugar = 40'],
        ['en', 'Ravi 250 grams sugar', '0.25 sugar = 11'],
        ['en', 'paav kg sugar', '0.25 sugar = 11'],
        ['en', 'pav kilo rice, aadha kilo dal', '0.25 rice, 0.5 dal = 85'],
        ['en', 'one and a half kg rice', '1.5 rice = 90'],
        ['en', '1.5 kg rice 2 soap', '1.5 rice, 2 soap = 170'],
        ['en', '2 kg 500 grams rice', '2.5 rice = 150'],
        ['en', 'rice 2 kg sugar 1 kg', '2 rice, 1 sugar = 165'],
        ['en', 'sugar half kg, rice quarter kg', '0.5 sugar, 0.25 rice = 38'],
        ['en', '500 ml oil', '0.5 oil = 75'],
        ['en', 'half litre oil and 3 eggs', '0.5 oil, 3 egg = 96'],
        ['en', '2 packets salt', '2 salt = 50'],
        ['en', '1/2 kg sugar', '0.5 sugar = 23'],
        ['en', '1 1/2 kg sugar', '1.5 sugar = 68'],
        ['en', '3/4 kg sugar', '0.75 sugar = 34'],
        ['en', 'three quarter kg sugar', '0.75 sugar = 34'],
        ['en', 'a kg of sugar', '1 sugar = 45'],
        ['en', 'half a kg of sugar', '0.5 sugar = 23'],
        ['en', 'Ravi soap', '1 soap = 40'],
        // a soap is sold whole: half of one is not taken down as half
        ['en', 'half soap', '1 soap = 40'],
        ['te', 'రవి పావు కేజీ చక్కెర, అర కేజీ బియ్యం', '0.25 sugar, 0.5 rice = 41'],
        ['te', 'అరకేజీ పంచదార', '0.5 sugar = 23'],
        ['te', 'కేజీన్నర బియ్యం', '1.5 rice = 90'],
        ['te', 'ముప్పావు కేజీ కందిపప్పు', '0.75 dal = 105'],
        ['te', '250 గ్రాములు పంచదార', '0.25 sugar = 11'],
        ['te', 'రెండున్నర కేజీలు బియ్యం', '2.5 rice = 150'],
        ['te', 'ఒకటిన్నర కేజీ బియ్యం', '1.5 rice = 90'],
        ['hi', 'रवि पाव किलो चीनी, आधा किलो दाल, डेढ़ किलो चावल', '0.25 sugar, 0.5 dal, 1.5 rice = 171'],
        ['hi', 'ढाई किलो चावल', '2.5 rice = 150'],
        ['hi', 'सवा किलो चीनी', '1.25 sugar = 56'],
        ['hi', 'पौने दो किलो चीनी', '1.75 sugar = 79'],
        ['hi', 'सवा दो किलो चीनी', '2.25 sugar = 101'],
        ['hi', 'पौने किलो चीनी', '0.75 sugar = 34'],
        ['hi', 'साढ़े तीन किलो चावल', '3.5 rice = 210'],
        ['hi', '200 ग्राम चीनी', '0.2 sugar = 9'],
        ['ta', 'ரவி கால் கிலோ சர்க்கரை, அரை கிலோ அரிசி', '0.25 sugar, 0.5 rice = 41'],
        ['ta', 'முக்கால் கிலோ சர்க்கரை', '0.75 sugar = 34'],
        ['ta', 'ஒன்றரை கிலோ அரிசி', '1.5 rice = 90'],
        ['ta', 'இரண்டரை கிலோ அரிசி', '2.5 rice = 150'],
        ['kn', 'ರವಿ ಕಾಲು ಕೆಜಿ ಸಕ್ಕರೆ, ಅರ್ಧ ಕೆಜಿ ಅಕ್ಕಿ', '0.25 sugar, 0.5 rice = 41'],
        ['kn', 'ಮುಕ್ಕಾಲು ಕೆಜಿ ಸಕ್ಕರೆ', '0.75 sugar = 34'],
        ['kn', 'ಒಂದೂವರೆ ಕೆಜಿ ಅಕ್ಕಿ', '1.5 rice = 90'],
        ['kn', 'ಎರಡೂವರೆ ಕೆಜಿ ಅಕ್ಕಿ', '2.5 rice = 150'],
      ]);
      // Money's worth: the quantity is what that money buys, and it comes back to that money
      await k.all([
        ['en', '100 rupees sugar', '2.222 sugar = 100'],
        ['en', 'sugar for 50 rupees', '1.111 sugar = 50'],
        ['en', '₹20 sugar', '0.444 sugar = 20'],
        ['en', 'Rs. 100 of rice', '1.667 rice = 100'],
        ['te', '100 రూపాయల పంచదార', '2.222 sugar = 100'],
        ['hi', 'सौ रुपये की चीनी', '2.222 sugar = 100'],
        ['hi', '50 रुपये का तेल', '0.333 oil = 50'],
        ['ta', '100 ரூபாய்க்கு சர்க்கரை', '2.222 sugar = 100'],
        ['kn', '100 ರೂಪಾಯಿ ಸಕ್ಕರೆ', '2.222 sugar = 100'],
      ]);
      // ...but money a customer paid is a payment, never a quantity
      for (const [lang, text] of [['en', 'Ravi paid 500 rupees'], ['hi', 'रवि ने 100 रुपये दिए']]) assert.equal((await k.say(lang, text)).draft.intent, 'payment', text);

      // Saved as it was said: half a kilo at 45 is 23 rupees, paid in full, nothing owed
      const half = (await k.say('en', 'Ravi half kg sugar')).draft;
      assert.deepEqual([half.sale, half.advance, half.newCustomer?.name], [true, 23, 'Ravi']);
      let order = await k.commit(half);
      assert.deepEqual([order.total, order.paid, order.balance, order.status, order.items.map((i) => [i.qty, i.price])], [23, 23, 0, 'delivered', [[0.5, 45]]]);
      // With no name it is the walk-in customer's, the same one every time
      order = await k.commit((await k.say('en', 'paav kg sugar')).draft);
      assert.deepEqual([order.customer, order.total, order.balance], ['Walk-in', 11, 0]);
      order = await k.commit((await k.say('en', '100 rupees sugar')).draft);
      assert.deepEqual([order.customer, order.total, order.items[0].qty], ['Walk-in', 100, 2.222]);
      assert.equal((await k.state()).customers.filter((c) => c.name === 'Walk-in').length, 1);
      // A sale taken by mistake can be undone the same day, like any order
      let r = await k.call('POST', '/api/counter/save', { draft: { intent: 'undo_order', orderId: order.id } });
      assert.equal(r.status, 200, `undo a sale: ${JSON.stringify(r.json).slice(0, 200)}`);
      assert.ok(!r.json.orders.some((o) => o.id === order.id));
      // ...but not once more money was taken on it
      order = await k.commit((await k.say('en', 'Ravi 2 kg rice on credit')).draft);
      await k.commit((await k.say('en', `Ravi paid 50`)).draft);
      r = await k.call('POST', '/api/counter/save', { draft: { intent: 'undo_order', orderId: order.id } });
      assert.equal(r.status, 409);
      // Money owed has to be someone's: on credit with no name asks who, never the walk-in customer
      const owed = (await k.say('en', '2 kg rice udhaar')).draft;
      assert.deepEqual([owed.credit, owed.customer, owed.missing], [true, null, ['customer']]);
      // A saved customer named Appu (a common nickname) is that customer, not "on credit"
      await k.call('POST', '/api/counter/save', { draft: { intent: 'add_customer', name: 'Appu', phone: '' } });
      const appu = (await k.say('en', 'Appu 2 soap')).draft;
      assert.deepEqual([appu.customer?.name, appu.credit, appu.advance], ['Appu', undefined, 80]);
      assert.equal((await k.say('en', 'Appu 2 soap appu')).draft.credit, true);
      // The server refuses a quantity that cannot be sold, whoever sends it
      const soap = k.services.find((s) => s.key === 'soap');
      const sugar = k.services.find((s) => s.key === 'sugar');
      for (const [id, qty] of [[soap.id, 0.5], [sugar.id, 0], [sugar.id, -1], [sugar.id, 500]]) {
        const r = await k.call('POST', '/api/counter/save', { draft: { intent: 'new_order', newCustomer: { name: 'Test Person' }, items: [{ serviceId: id, qty }] } });
        assert.equal(r.status, 400, `qty ${qty} is refused`);
      }
    });

    await t.test('vegetables, dairy, flowers and a tiffin centre: dozens, bunches, mooras and plates', async () => {
      const v = await app.shop('vegetables');
      await v.all([
        ['en', 'half kg tomato, 250 grams green chilli, half dozen banana', '0.5 tomato, 0.25 chilli, 0.5 banana = 60'],
        ['en', '2 bunches coriander and 1 kg onion', '2 coriander, 1 onion = 55'],
        ['en', 'half bunch coriander', '1 coriander = 10'],
        ['te', 'అర కేజీ టమాటా, పావు కేజీ పచ్చిమిర్చి', '0.5 tomato, 0.25 chilli = 35'],
        ['hi', 'आधा दर्जन केला', '0.5 banana = 25'],
        // money for something sold whole counts when it buys a whole number of them
        ['en', '20 rupees coriander', '2 coriander = 20'],
        ['hi', '20 का धनिया', '2 coriander = 20'],
      ]);
      // 25 rupees does not buy a whole number of 10-rupee bunches: the number is shown as not understood, not guessed
      const odd = (await v.say('en', '25 rupees coriander')).draft;
      assert.deepEqual([v.line(odd), odd.unused], ['1 coriander = 10', ['25']]);
      const order = await v.commit((await v.say('en', 'half kg tomato, 250 grams green chilli, half dozen banana')).draft);
      assert.deepEqual([order.total, order.paid, order.items.map((i) => i.qty)], [60, 60, [0.5, 0.25, 0.5]]);

      const d = await app.shop('dairy');
      await d.all([
        ['en', 'half litre milk', '0.5 milk = 30'],
        ['en', '250 ml milk and 100 grams ghee', '0.25 milk, 0.1 ghee = 75'],
        ['en', '2 litres milk, quarter kg curd', '2 milk, 0.25 curd = 138'],
        ['hi', 'आधा लीटर दूध, पाव किलो दही', '0.5 milk, 0.25 curd = 48'],
        ['te', 'అర లీటర్ పాలు', '0.5 milk = 30'],
        ['ta', 'அரை லிட்டர் பால்', '0.5 milk = 30'],
        ['kn', 'ಅರ್ಧ ಲೀಟರ್ ಹಾಲು', '0.5 milk = 30'],
      ]);

      const f = await app.shop('flowers');
      await f.all([
        ['en', 'half moora jasmine, 250 grams marigold', '0.5 jasmine, 0.25 marigold = 35'],
        ['en', '2 moora jasmine 5 rose', '2 jasmine, 5 rose = 110'],
        ['en', '2 mora jasmine', '2 jasmine = 60'], // a spelling speech recognition writes; never a customer named Mora
        ['te', 'అర మూర మల్లెపూలు', '0.5 jasmine = 15'],
        ['ta', 'அரை முழம் மல்லிகை', '0.5 jasmine = 15'],
      ]);

      const tf = await app.shop('tiffin');
      await tf.all([
        ['en', 'half plate idli, 2 dosa, 1 tea', '0.5 idli, 2 dosa, 1 tea = 132'],
        ['en', '2 plates idli', '2 idli = 80'],
        ['en', 'one and a half plate poori', '1.5 poori = 68'],
        ['en', 'half dosa', '1 dosa = 50'],
        ['te', 'అర ప్లేట్ ఇడ్లీ', '0.5 idli = 20'],
        ['hi', 'आधा प्लेट इडली', '0.5 idli = 20'],
      ]);
    });

    await t.test('a petrol bunk: a number said with a fuel is money, unless litres were said', async () => {
      const p = await app.shop('petrol');
      await p.all([
        ['en', 'petrol for 500 rupees', '4.762 petrol = 500'],
        ['en', '500 ka petrol', '4.762 petrol = 500'],
        ['en', 'petrol 500', '4.762 petrol = 500'],
        ['en', '200 petrol', '1.905 petrol = 200'],
        ['en', 'petrol 2', '2 petrol = 210'],
        ['en', '2 litres petrol', '2 petrol = 210'],
        ['en', '2.5 litres petrol', '2.5 petrol = 263'],
        ['en', 'diesel 1000 rupees', '10.753 diesel = 1000'],
        ['en', 'diesel 2000 and 1 engine oil', '21.505 diesel, 1 engine_oil = 2350'],
        ['hi', '500 का पेट्रोल', '4.762 petrol = 500'],
        ['hi', 'पांच सौ रुपये का डीज़ल', '5.376 diesel = 500'],
        ['te', '300 రూపాయల పెట్రోల్', '2.857 petrol = 300'],
        ['te', '500 కి పెట్రోల్', '4.762 petrol = 500'],
        ['ta', '200 ரூபாய்க்கு பெட்ரோல்', '1.905 petrol = 200'],
        ['kn', '300 ರೂಪಾಯಿ ಪೆಟ್ರೋಲ್', '2.857 petrol = 300'],
      ]);
      // "Full tank": the card opens with the tick, and the pump's reading fills it in
      const full = await p.say('en', 'full tank petrol AP 09 AB 1234');
      assert.deepEqual([p.sheet(full.draft.sheet), full.draft.customer?.name ?? full.draft.newCustomer?.name], ['Vehicle number = AP 09 AB 1234 | [Full tank]', 'Walk-in']);
      for (const [text, want] of [['3360 rupees', '32 petrol = 3360'], ['3360', '32 petrol = 3360'], ['30 litres', '30 petrol = 3150']]) {
        const next = await p.say('en', text, full.draft);
        assert.equal(p.line(next.draft), want, text);
        assert.equal(p.sheet(next.draft.sheet), 'Vehicle number = AP 09 AB 1234 | [Full tank]', `${text}: the details stay`);
      }
      const filled = await p.say('en', '3360 rupees', full.draft);
      assert.deepEqual([filled.draft.advance, filled.changed.includes('items')], [3360, true]);
      const order = await p.commit(filled.draft);
      assert.deepEqual([order.customer, order.total, order.paid, order.balance, p.sheet(order.sheet)], ['Walk-in', 3360, 3360, 0, 'Vehicle number = AP 09 AB 1234 | [Full tank]']);
    });

    await t.test('a carpenter and an electrician: the price said with a job is its price', async () => {
      const c = await app.shop('carpenter');
      let d = (await c.say('en', 'Raju new door 5000 advance 2000')).draft;
      assert.deepEqual([c.line(d), d.advance, d.unused ?? []], ['1 door = 5000', 2000, []]);
      const order = await c.commit(d);
      assert.deepEqual([order.total, order.paid, order.balance], [5000, 2000, 3000]);
      const e = await app.shop('electrician');
      d = (await e.say('en', 'Fan repair for Sunil 300')).draft;
      assert.deepEqual([e.line(d), d.newCustomer?.name], ['1 fan = 300', 'Sunil']);
    });

    await t.test('a xerox shop: pages and copies multiply', async () => {
      const s = await app.shop('stationery');
      await s.all([
        ['en', 'xerox 20 pages 3 copies', '60 xerox = 120'],
        ['en', '5 copies of 12 pages xerox', '60 xerox = 120'],
        ['en', 'xerox 3 copies', '3 xerox = 6'],
        ['en', '100 pages xerox', '100 xerox = 200'],
        ['en', '250 pages print', '250 print = 2500'],
        ['en', '2 pens 1 notebook', '2 pen, 1 notebook = 60'],
        ['te', 'జిరాక్స్ 10 పేజీలు 2 కాపీలు', '20 xerox = 40'],
        ['hi', 'फोटोकॉपी 10 पेज 2 कॉपी', '20 xerox = 40'],
      ]);
      const both = await s.say('en', 'xerox 20 pages 3 copies both sides');
      assert.deepEqual([s.line(both.draft), s.sheet(both.draft.sheet)], ['60 xerox = 120', '[Both sides]']);
      const order = await s.commit(both.draft);
      assert.deepEqual([order.total, order.paid, s.sheet(order.sheet)], [120, 120, '[Both sides]']);
      const a3 = await s.say('en', 'colour print 5 pages A3');
      assert.deepEqual([s.line(a3.draft), s.sheet(a3.draft.sheet)], ['5 print = 50', '[Colour] | [A3]']);
    });
    assert.ok(!/server_error|TypeError|ReferenceError/.test(app.out()), app.out());
  } finally { await app.stop(); }
});

test('What a shop notes on an order is heard with it, changed on the open card, saved, and comes back with the order', async (t) => {
  const app = await start();
  try {
    await t.test('a mechanic: number plate, bike, reading, problem, urgent', async () => {
      const m = await app.shop('mechanic', { demo: false });
      const cards = (await m.state()).business.details.map((d) => `${d.label.en}(${d.kind})`).join(', ');
      assert.equal(cards, 'Vehicle number(text), Vehicle(text), Km reading(text), Problem(text), Urgent(flag)');
      let r = await m.say('en', 'Ravi general service, bike number AP 09 AB 1234');
      assert.deepEqual([m.line(r.draft), m.sheet(r.draft.sheet), r.draft.newCustomer.name, r.draft.sale], ['1 service = 600', 'Vehicle number = AP 09 AB 1234', 'Ravi', undefined]);
      let order = await m.commit(r.draft);
      // work taken in: it waits to be done, and nothing is paid yet
      assert.deepEqual([order.total, order.paid, order.balance, order.status, m.sheet(order.sheet)], [600, 0, 600, 'received', 'Vehicle number = AP 09 AB 1234']);
      r = await m.say('en', 'Suresh Honda Activa 6G oil change, 12500 km, starting problem, advance 200');
      assert.deepEqual([m.line(r.draft), r.draft.advance, m.sheet(r.draft.sheet)], ['1 oil_change = 450', 200, 'Vehicle = Honda Activa 6G | Km reading = 12500 km | Problem = starting problem']);
      order = await m.commit(r.draft);
      assert.deepEqual([order.paid, order.balance, m.sheet(order.sheet)], [200, 250, 'Vehicle = Honda Activa 6G | Km reading = 12500 km | Problem = starting problem']);
      r = await m.say('te', 'రవి బైక్ TS 08 EF 4321 కి puncture');
      assert.deepEqual([m.line(r.draft), m.sheet(r.draft.sheet), r.draft.customer?.name], ['1 puncture = 100', 'బండి నంబర్ = TS 08 EF 4321', 'Ravi']);
      r = await m.say('hi', 'रवि की गाड़ी का नंबर MH 12 DE 1433 जनरल सर्विस, समस्या ब्रेक नहीं लग रहा');
      assert.deepEqual([m.line(r.draft), m.sheet(r.draft.sheet)], ['1 service = 600', 'गाड़ी नंबर = MH 12 DE 1433 | समस्या = ब्रेक नहीं लग रहा']);

      // Said one at a time onto the open card: each goes into its own box, and a new number replaces the old
      let card = (await m.say('en', 'Mahesh puncture')).draft;
      assert.equal(m.sheet(card.sheet), '-');
      r = await m.say('en', 'bike number TS 08 EF 4321', card);
      assert.deepEqual([r.changed, m.sheet(r.draft.sheet)], [['sheet'], 'Vehicle number = TS 08 EF 4321']);
      r = await m.say('en', 'problem front tyre leak', r.draft);
      assert.equal(m.sheet(r.draft.sheet), 'Vehicle number = TS 08 EF 4321 | Problem = front tyre leak');
      r = await m.say('en', 'advance 50 urgent', r.draft);
      assert.deepEqual([r.draft.advance, [...r.changed].sort(), m.sheet(r.draft.sheet)], [50, ['advance', 'sheet'], 'Vehicle number = TS 08 EF 4321 | Problem = front tyre leak | [Urgent]']);
      r = await m.say('en', 'bike number KA 01 AB 9999', r.draft);
      assert.equal(m.sheet(r.draft.sheet), 'Vehicle number = KA 01 AB 9999 | Problem = front tyre leak | [Urgent]');
      assert.deepEqual([r.draft.newCustomer.name, m.line(r.draft), r.draft.advance], ['Mahesh', '1 puncture = 100', 50], 'the rest of the card is untouched');
      order = await m.commit(r.draft);
      assert.deepEqual([order.customer, order.paid, m.sheet(order.sheet)], ['Mahesh', 50, 'Vehicle number = KA 01 AB 9999 | Problem = front tyre leak | [Urgent]']);
      // a question or a payment is still what it was, number plate or not
      assert.equal((await m.say('en', 'how much does Ravi owe')).draft.intent, 'question');
      assert.equal((await m.say('en', 'Ravi paid 300')).draft.intent, 'payment');
    });

    await t.test('a phone repairer, an electrician, a tiffin centre, a laundry, a pharmacy and a kirana store', async () => {
      const mo = await app.shop('mobile', { demo: false });
      let r = await mo.say('en', 'Ravi Redmi Note 10 screen replacement advance 500 password 1234');
      assert.deepEqual([mo.line(r.draft), r.draft.advance, mo.sheet(r.draft.sheet)], ['1 screen = 1500', 500, 'Phone model = Redmi Note 10 | Lock code = 1234']);
      let order = await mo.commit(r.draft);
      // the lock code is kept on the order's own card, for the person doing the repair
      assert.deepEqual([order.total, order.paid, mo.sheet(order.sheet)], [1500, 500, 'Phone model = Redmi Note 10 | Lock code = 1234']);
      r = await mo.say('te', 'రవి సామ్‌సంగ్ ఫోన్ స్క్రీన్ మార్పు');
      assert.deepEqual([mo.line(r.draft), mo.sheet(r.draft.sheet)], ['1 screen = 1500', 'ఫోన్ మోడల్ = సామ్‌సంగ్']);

      const e = await app.shop('electrician', { demo: false });
      r = await e.say('en', 'Ravi fan repair address 12-3 Gandhi Nagar, Guntur. advance 200');
      assert.deepEqual([e.line(r.draft), r.draft.advance, e.sheet(r.draft.sheet)], ['1 fan = 250', 200, 'Address = 12-3 Gandhi Nagar Guntur']);
      order = await e.commit(r.draft);
      assert.deepEqual([order.balance, e.sheet(order.sheet)], [50, 'Address = 12-3 Gandhi Nagar Guntur']);

      const tf = await app.shop('tiffin', { demo: false });
      r = await tf.say('en', '2 plate idli 1 dosa parcel');
      assert.deepEqual([tf.line(r.draft), r.draft.advance, tf.sheet(r.draft.sheet), r.draft.newCustomer?.name], ['2 idli, 1 dosa = 130', 130, '[Parcel]', 'Walk-in']);
      order = await tf.commit(r.draft);
      assert.deepEqual([order.customer, order.total, order.balance, tf.sheet(order.sheet)], ['Walk-in', 130, 0, '[Parcel]']);
      r = await tf.say('en', 'table 4 two dosa one coffee');
      assert.deepEqual([tf.line(r.draft), tf.sheet(r.draft.sheet)], ['2 dosa, 1 coffee = 115', 'Table = 4']);
      r = await tf.say('ta', 'டேபிள் நாலுக்கு ரெண்டு தோசை ஒரு காபி');
      assert.deepEqual([tf.line(r.draft), tf.sheet(r.draft.sheet), r.draft.customer?.name], ['2 dosa, 1 coffee = 115', 'டேபிள் = 4', 'Walk-in'], 'a table is never a customer');
      r = await tf.say('te', 'రెండు ఇడ్లీ పార్సిల్');
      assert.deepEqual([tf.line(r.draft), tf.sheet(r.draft.sheet)], ['2 idli = 80', '[పార్సిల్]']);

      const l = await app.shop('laundry', { demo: false });
      r = await l.say('en', 'Ravi 5 shirts 2 pants ironing');
      assert.deepEqual([l.line(r.draft), l.sheet(r.draft.sheet)], ['7 iron = 56', 'Clothes = 5 shirts, 2 pants']);
      order = await l.commit(r.draft);
      assert.deepEqual([order.total, l.sheet(order.sheet)], [56, 'Clothes = 5 shirts, 2 pants']);
      r = await l.say('en', 'Ravi 5 shirts ironing and 2 sarees dry cleaning urgent');
      assert.deepEqual([l.line(r.draft), l.sheet(r.draft.sheet)], ['5 iron, 2 dryclean = 340', 'Clothes = 5 shirts, 2 sarees | [Urgent]']);

      const ph = await app.shop('pharmacy', { demo: false });
      r = await ph.say('en', 'Ravi 2 paracetamol doctor Rao');
      assert.deepEqual([ph.line(r.draft), ph.sheet(r.draft.sheet)], ['2 paracetamol = 40', 'Doctor = Rao']);
      order = await ph.commit(r.draft);
      assert.deepEqual([order.total, order.balance, ph.sheet(order.sheet)], [40, 0, 'Doctor = Rao']);

      const k = await app.shop('kirana', { demo: false });
      r = await k.say('en', 'Ravi 2 kg rice 1 soap home delivery address 4th cross Indiranagar');
      assert.deepEqual([k.line(r.draft), k.sheet(r.draft.sheet)], ['2 rice, 1 soap = 160', 'Address = 4th cross Indiranagar | [Home delivery]']);
      order = await k.commit(r.draft);
      assert.deepEqual([order.total, order.balance, k.sheet(order.sheet)], [160, 0, 'Address = 4th cross Indiranagar | [Home delivery]']);
      assert.equal(k.sheet((await k.say('en', 'half kg sugar')).draft.sheet), '-');

      // A tailor's shop keeps measurements, not these: "parcel" and a number plate are not picked out
      const ta = await app.shop('tailor', { demo: true });
      assert.deepEqual((await ta.state()).business.details, []);
      r = await ta.say('en', 'Lakshmi 2 blouse');
      assert.deepEqual([ta.line(r.draft), ta.sheet(r.draft.sheet), r.draft.customer.name], ['2 blouse = 700', '-', 'Lakshmi Devi']);
    });
    assert.ok(!/server_error|TypeError|ReferenceError/.test(app.out()), app.out());
  } finally { await app.stop(); }
});

test('Said to a card that is open: a correction changes only that, and closing words change nothing', async () => {
  const app = await start();
  try {
    const k = await app.shop('kirana', { demo: false });
    // A sale paid in full stays paid in full when the amount of it is corrected
    const half = (await k.say('en', 'half kg sugar')).draft;
    assert.deepEqual([k.line(half), half.advance], ['0.5 sugar = 23', 23]);
    let r = await k.say('en', 'make it 1 kg', half);
    assert.deepEqual([k.line(r.draft), r.draft.advance], ['1 sugar = 45', 45]);
    r = await k.say('en', '250 grams', half);
    assert.deepEqual([k.line(r.draft), r.draft.advance], ['0.25 sugar = 11', 11]);
    r = await k.say('en', 'add 2 soap', half);
    assert.deepEqual([k.line(r.draft), r.draft.advance], ['0.5 sugar, 2 soap = 103', 103]);
    r = await k.say('te', 'ఒక కేజీ చేయండి', half);
    assert.deepEqual([k.line(r.draft), r.draft.advance], ['1 sugar = 45', 45]);

    // What people say after the read-back must leave the card as it is: the page keeps the card, says it
    // did not catch that, and listens again. It is never a new customer called "Save" or "Thank".
    const card = (await k.say('en', 'Ravi 2 kg rice 1 soap')).draft;
    assert.deepEqual([card.newCustomer.name, k.line(card), card.advance], ['Ravi', '2 rice, 1 soap = 160', 160]);
    const CLOSING = [['en', 'save the order'], ['en', 'yes save it'], ['en', 'please save'], ['en', 'go ahead'], ['en', "that's it"], ['en', 'that is all'], ['en', 'done'], ['en', 'thank you'],
      ['en', 'correct'], ['en', 'fine'], ['en', 'stop'], ['en', 'bill it'], ['en', 'make the bill'], ['en', 'hello'], ['en', 'one more'], ['en', 'three'],
      ['te', 'అంతే'], ['te', 'చాలు'], ['te', 'ధన్యవాదాలు'], ['te', 'సేవ్ చేసేయ్'], ['te', 'ఆర్డర్ సేవ్ చేయి'], ['hi', 'बस'], ['hi', 'धन्यवाद'], ['hi', 'सेव कर दीजिए'], ['hi', 'ऑर्डर सेव करो'],
      ['ta', 'போதும்'], ['ta', 'நன்றி'], ['ta', 'சேவ் பண்ணுங்க'], ['kn', 'ಸಾಕು'], ['kn', 'ಅಷ್ಟೇ'], ['kn', 'ಧನ್ಯವಾದ'], ['kn', 'ಆರ್ಡರ್ ಸೇವ್ ಮಾಡಿ']];
    for (const [lang, text] of CLOSING) {
      r = await k.say(lang, text, card);
      assert.deepEqual([r.draft.intent, r.changed ?? null], ['unknown', null], `"${text}" is not a change to the card`);
    }
    // ...while a real correction to the same card still goes through
    r = await k.say('en', 'Ramesh', card);
    assert.deepEqual([r.changed, r.draft.newCustomer.name, k.line(r.draft)], [['customer'], 'Ramesh', '2 rice, 1 soap = 160']);
    r = await k.say('en', 'paid 100', card);
    assert.deepEqual([r.changed, r.draft.advance], [['advance'], 100]);
    r = await k.say('en', 'no soap', card);
    assert.deepEqual([k.line(r.draft), r.draft.advance], ['2 rice = 120', 120]);

    // "one more" adds to the one thing on a card
    const m = await app.shop('mechanic', { demo: false });
    const job = (await m.say('en', 'Mahesh puncture')).draft;
    r = await m.say('en', 'one more', job);
    assert.deepEqual([r.changed, m.line(r.draft), r.draft.newCustomer.name], [['items'], '2 puncture = 200', 'Mahesh']);
    for (const text of ['save the order', 'go ahead', 'done', 'thank you']) assert.equal((await m.say('en', text, job)).draft.intent, 'unknown', text);

    // A new item said with what it is sold by: the unit goes in its name, and parts of it are then worked out
    r = await k.say('en', 'add item ragi 60 rupees per kg');
    assert.deepEqual([r.draft.intent, r.draft.name, r.draft.price, r.draft.missing], ['add_service', 'Ragi (kg)', 60, []]);
    assert.equal((await k.call('POST', '/api/counter/save', { draft: r.draft })).status, 200);
    r = await k.say('en', 'add item green tea 150 a packet');
    assert.deepEqual([r.draft.name, r.draft.price], ['Green tea (packet)', 150]);
    r = await k.say('en', 'add item pickle 80');
    assert.deepEqual([r.draft.name, r.draft.price], ['Pickle', 80]);
    r = await k.say('en', 'half kg ragi');
    assert.deepEqual([r.draft.items.map((i) => [i.key, i.qty, i.price]), r.draft.advance], [[['own_1', 0.5, 60]], 30]);
    const order = await k.commit(r.draft);
    assert.deepEqual([order.total, order.paid, order.items[0].qty], [30, 30, 0.5]);
    assert.ok(!/server_error|TypeError|ReferenceError/.test(app.out()), app.out());
  } finally { await app.stop(); }
});
