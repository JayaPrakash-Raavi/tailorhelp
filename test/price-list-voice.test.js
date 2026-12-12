// The price list by voice, through the real server with no AI keys (the shop's own rules alone): new items said
// the way owners say them, in English, Hindi and Telugu; an item already on the list becoming a new price for it;
// several items in one sentence; what each is sold by; prices said in words; taking an item off, bringing it back
// and renaming it; the owner PIN where it was needed before; and nothing saved before the yes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const appDir = path.join(import.meta.dirname, '..');
const PORT = 3600;

async function start() {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-pricelist-'));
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
  const shop = async (business) => {
    let cookie = '';
    let pin = null;
    const call = async (method, p, body) => {
      const r = await fetch(`http://localhost:${PORT}${p}`, {
        method, body: body ? JSON.stringify(body) : undefined,
        headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...(pin ? { 'x-owner-pin': pin } : {}) },
      });
      const set = r.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      return { status: r.status, json: await r.json().catch(() => ({})) };
    };
    const up = await call('POST', '/api/accounts', { phone: `90002${String(10000 + ++owners).slice(-5)}`, pin: '4321', shopName: `List ${business}`, business, demo: true });
    assert.equal(up.status, 200, `${business} signs up`);
    const services = async () => (await call('GET', '/api/state')).json.services;
    const say = async (lang, text, current) => {
      const r = await call('POST', '/api/counter/understand', { text, lang, ...(current ? { current } : {}) });
      assert.equal(r.status, 200, text);
      return r.json.draft;
    };
    const save = (draft) => call('POST', '/api/counter/save', { draft });
    return { call, say, save, services, setPin: (p) => { pin = p; } };
  };
  return { stop, shop };
}

// What a card is, in a line: "add Maggi 14", "price Sugar (kg) 45->50", "list [Maggi 14, Parle-g 10]"
function card(d) {
  if (d.intent === 'add_service' && d.list) return `list [${d.list.map((r) => (r.serviceId ? `${r.name} ${r.from}->${r.price}` : `${r.name} ${r.price}`)).join(', ')}]`;
  if (d.intent === 'add_service') return `add ${d.name} ${d.price}${d.similar ? ` ~${d.similar.name}` : ''}${d.restores ? ' (back)' : ''}`;
  if (d.intent === 'set_price') return `price ${d.name} ${d.from}->${d.price}${d.fromAdd ? '' : ' (not from add)'}`;
  if (d.intent === 'remove_service') return `off ${d.name}`;
  if (d.intent === 'restore_service') return `back ${d.name}`;
  if (d.intent === 'rename_service') return `rename ${d.from} -> ${d.name}`;
  if (d.intent === 'say') return `say ${d.key}`;
  return d.intent;
}

test('New items said the way owners say them become an add card, never an order or a payment', async (t) => {
  const app = await start();
  try {
    await t.test('a kirana store, in English, Hindi and Telugu, with the prices in figures and in words', async () => {
      const k = await app.shop('kirana');
      const before = (await k.services()).length;
      const SAID = [
        // the two that read as a payment and an order before
        ['en', 'add maggi 14 rupees', 'add Maggi 14'],
        ['en', 'maggi 14 rupees, new item', 'add Maggi 14'],
        ['en', 'start selling parle-g at 10', 'add Parle-g 10'],
        ['en', 'add maggi fourteen rupees', 'add Maggi 14'],
        ['en', 'Add Maggi 14', 'add Maggi 14'],
        ['hi', 'मैगी 14 रुपये जोड़ो', 'add मैगी 14'],
        ['hi', 'नया सामान मैगी 14', 'add मैगी 14'],
        ['hi', 'मैगी भी बेचते हैं 14 का', 'add मैगी 14'],
        ['hi', 'मैगी चौदह रुपये जोड़ो', 'add मैगी 14'],
        ['te', 'మ్యాగీ 14 రూపాయలు యాడ్ చెయ్యి', 'add మ్యాగీ 14'],
        ['te', 'కొత్తగా మ్యాగీ అమ్ముతున్నాం 14', 'add మ్యాగీ 14'],
        ['te', 'మ్యాగీ పద్నాలుగు రూపాయలు యాడ్ చెయ్యి', 'add మ్యాగీ 14'],
      ];
      for (const [lang, text, want] of SAID) assert.equal(card(await k.say(lang, text)), want, `[${lang}] ${text}`);
      // understanding saves nothing
      assert.equal((await k.services()).length, before);

      // What it is sold by goes in the name's brackets, the way the ready-made items carry it
      const UNITS = [
        ['en', 'we now sell basmati rice 120 a kilo', 'add Basmati rice (kg) 120 ~Rice (kg)'],
        ['en', 'add new product basmati rice 120 per kg', 'add Basmati rice (kg) 120 ~Rice (kg)'],
        ['en', 'add milk 30 per litre', 'add Milk (litre) 30'],
        ['en', 'add bananas 60 a dozen', 'add Bananas (dozen) 60'],
        ['en', 'add chips 10 per packet', 'add Chips (packet) 10'],
        ['en', 'add candle 5 per piece', 'add Candle (piece) 5'],
        ['en', 'add ribbon 20 rupees per metre', 'add Ribbon (metre) 20'],
        ['hi', 'नया सामान जोड़ो बासमती चावल 120 किलो', 'add बासमती चावल (kg) 120 ~Rice (kg)'],
        ['hi', 'चिप्स 10 रुपये प्रति पैकेट जोड़ो', 'add चिप्स (packet) 10'],
        ['te', 'పాలు 30 రూపాయలు ఒక లీటర్ యాడ్ చెయ్యి', 'add పాలు (litre) 30'],
      ];
      for (const [lang, text, want] of UNITS) assert.equal(card(await k.say(lang, text)), want, `[${lang}] ${text}`);

      // Not new items: a quantity, a sale, a payment, a question are read as they always were
      assert.equal((await k.say('en', 'add sugar 2 kg')).intent === 'set_price', false, 'two kilos is how much, not a price');
      assert.equal((await k.say('en', 'Kavya 2 kg sugar')).intent, 'new_order');
      assert.equal((await k.say('en', 'Lakshmi paid 200')).intent, 'payment');
      assert.notEqual((await k.say('en', 'maggi 14 rupees')).intent, 'add_service', 'no word for adding: not an add');
      assert.notEqual((await k.say('en', 'add 500 advance')).intent, 'add_service');
      assert.notEqual((await k.say('en', 'add maggi 14 for Kavya')).intent, 'add_service', 'a customer named: not an add');

      // "yes": Maggi is on the list
      let r = await k.save({ ...(await k.say('en', 'add maggi 14 rupees')) });
      assert.equal(r.status, 200);
      assert.deepEqual(r.json.reply, { key: 'rItemAdded', params: { name: 'Maggi', price: 14 } });
      const maggi = r.json.services.find((s) => s.name_en === 'Maggi');
      assert.equal(maggi.price, 14);

      // Said again with another price: it is that item's new price, and the card says what it is now
      assert.equal(card(await k.say('en', 'add maggi 15 rupees')), 'price Maggi 14->15');
      assert.equal(card(await k.say('en', 'add sugar 50')), 'price Sugar (kg) 45->50');
      assert.equal(card(await k.say('en', 'add maggi 14')), 'say priceAlready');
      // One that looks like it: an add, with a warning naming the one on the list
      assert.equal(card(await k.say('en', 'add maggi masala 20')), 'add Maggi masala 20 ~Maggi');
      // A known customer and a known item stay an order
      const order = await k.say('en', 'Kavya 2 maggi');
      assert.equal(order.intent, 'new_order');
      assert.equal(order.items[0].serviceId, maggi.id);
      assert.equal((await k.say('en', 'add 2 maggi for Kavya')).intent, 'new_order');

      // Several in one sentence: one card listing all, saved together after the yes
      const many = await k.say('en', 'add parle-g 10, good day 30 and maggi 16');
      assert.equal(card(many), 'list [Parle-g 10, Good day 30, Maggi 14->16]');
      assert.equal((await k.services()).length, before + 1, 'nothing saved before the yes');
      r = await k.save(many);
      assert.equal(r.status, 200, JSON.stringify(r.json));
      assert.equal(r.json.reply.key, 'rListSaved');
      assert.equal(r.json.reply.params.n, 3);
      const names = r.json.services.map((s) => `${s.name_en} ${s.price}`);
      for (const n of ['Parle-g 10', 'Good day 30', 'Maggi 16']) assert.ok(names.includes(n), n);
      assert.equal(card(await k.say('hi', 'नया सामान कुरकुरे 10 और पापड़ 20')), 'list [कुरकुरे 10, पापड़ 20]');
      assert.equal(card(await k.say('te', 'కొత్తగా కుర్కురే 10 మరియు అప్పడాలు 20 అమ్ముతున్నాం')), 'list [కుర్కురే 10, అప్పడాలు 20]');
      // all or none: one line that cannot be saved saves none of them
      r = await k.save({ intent: 'add_service', list: [{ name: 'Lays', price: 10 }, { name: 'Parle-g', price: 12 }] });
      assert.equal(r.status, 409);
      assert.ok(!(await k.services()).some((s) => s.name_en === 'Lays'));
    });

    await t.test('a tailor: work said with "add" is a new item, a garment on the list a new price, an order stays an order', async () => {
      const tl = await app.shop('tailor');
      assert.equal(card(await tl.say('en', 'add kurti alteration 150 rupees')), 'add Kurti alteration 150 ~Kurti stitching');
      assert.equal(card(await tl.say('en', 'add kurti alteration 150')), 'add Kurti alteration 150 ~Kurti stitching');
      assert.equal(card(await tl.say('en', 'new: blouse with lining 550')), 'add Blouse with lining 550 ~Blouse stitching');
      assert.equal(card(await tl.say('en', 'add new item lehenga stitching 1200')), 'price Lehenga stitching 1500->1200');
      assert.equal(card(await tl.say('en', 'add blouse 600')), 'price Blouse stitching 350->600');
      assert.equal(card(await tl.say('hi', 'नया आइटम जोड़ो शेरवानी सिलाई 2500')), 'add शेरवानी सिलाई 2500 ~Sherwani');
      assert.equal(card(await tl.say('te', 'కొత్త ఐటమ్ షేర్వానీ కుట్టు 2500')), 'add షేర్వానీ కుట్టు 2500 ~Sherwani');
      assert.equal((await tl.say('en', 'Lakshmi 2 blouse 700')).intent, 'new_order');
      assert.equal((await tl.say('en', 'Lakshmi paid 500')).intent, 'payment');
      const r = await tl.save(await tl.say('en', 'add kurti alteration 150 rupees'));
      assert.equal(r.status, 200);
      assert.ok(r.json.services.some((s) => s.name_en === 'Kurti alteration' && s.price === 150));
    });

    await t.test('taking an item off, bringing it back and renaming it, in three languages', async () => {
      const k = await app.shop('kirana');
      for (const text of ['add maggi 14', 'पापड़ 20 रुपये जोड़ो', 'అప్పడాలు 20 రూపాయలు యాడ్ చెయ్యి']) assert.equal((await k.save(await k.say('en', text))).status, 200, text);
      const id = async (name) => (await k.services()).find((s) => s.name_en === name);

      for (const [lang, off, back, item] of [
        ['en', 'stop selling maggi', 'sell maggi again', 'Maggi'],
        ['hi', 'पापड़ हटाओ', 'पापड़ फिर से बेचो', 'पापड़'],
        ['te', 'అప్పడాలు అమ్మడం ఆపు', 'అప్పడాలు మళ్ళీ అమ్ము', 'అప్పడాలు'],
      ]) {
        const d = await k.say(lang, off);
        assert.equal(card(d), `off ${item}`, off);
        assert.equal((await id(item)).hidden, 0, 'nothing changes before the yes');
        assert.equal((await k.save(d)).status, 200);
        assert.equal((await id(item)).hidden, 1, `${item} is off the list, and kept to come back`);
        assert.equal(card(await k.say(lang, off)), 'say itemAlreadyOff');
        const b = await k.say(lang, back);
        assert.equal(card(b), `back ${item}`, back);
        assert.equal((await k.save(b)).status, 200);
        assert.equal((await id(item)).hidden, 0, `${item} is back`);
      }
      assert.equal(card(await k.say('en', 'stop selling soap')), 'off Soap');
      assert.equal(card(await k.say('en', 'remove biscuits from the list')), 'off Biscuits');
      assert.equal(card(await k.say('en', 'sell soap again')), 'say itemAlreadyOn');
      // "remove the last payment" is still an undo, not an item
      assert.notEqual((await k.say('en', 'remove the last payment')).intent, 'remove_service');
      // off the list, then said with a price: it comes back at that price
      await k.save(await k.say('en', 'stop selling maggi'));
      assert.equal(card(await k.say('en', 'add maggi 18')), 'add Maggi 18 (back)');

      // A new name: the same item, its price and its unit kept
      const maggi = await id('Maggi');
      for (const [lang, text, from, to] of [
        ['en', 'rename maggi to maggi noodles', 'Maggi', 'Maggi noodles'],
        ['hi', 'पापड़ का नाम मसाला पापड़ करो', 'पापड़', 'मसाला पापड़'],
        ['te', 'అప్పడాలు పేరు మసాలా అప్పడాలు గా మార్చు', 'అప్పడాలు', 'మసాలా అప్పడాలు'],
      ]) {
        if (from === 'Maggi') await k.save(await k.say('en', 'sell maggi again'));
        const d = await k.say(lang, text);
        assert.equal(card(d), `rename ${from} -> ${to}`, text);
        const r = await k.save(d);
        assert.equal(r.status, 200, JSON.stringify(r.json));
        assert.equal(r.json.reply.key, 'rItemRenamed');
        assert.ok(r.json.services.some((s) => s.name_en === to && s.name_hi === to && !s.hidden), to);
      }
      const renamed = await id('Maggi noodles');
      assert.equal(renamed.id, maggi.id);
      assert.equal((await k.say('en', 'Kavya 2 maggi noodles')).items[0].serviceId, maggi.id);
      // a ready-made item keeps its own name: one of the owner's own takes its place at the same price
      const r = await k.save(await k.say('en', 'rename soap to bath soap'));
      assert.equal(r.status, 200);
      const soap = r.json.services.find((s) => s.key === 'soap');
      assert.equal(soap.hidden, 1);
      assert.ok(r.json.services.some((s) => s.name_en === 'Bath soap' && s.price === soap.price && !s.hidden));
      // a unit stays with the item: "Sugar (kg)" renamed is still sold by the kilo
      const sugar = await k.save(await k.say('en', 'rename sugar to white sugar'));
      assert.ok(sugar.json.services.some((s) => s.name_en === 'White sugar (kg)'), 'the unit is kept');
    });

    await t.test('the owner PIN is asked where it was before, and "no" leaves the list as it was', async () => {
      const k = await app.shop('kirana');
      assert.equal((await k.save({ intent: 'set_pin', pin: '2468' })).status, 200);
      const before = await k.services();
      const add = await k.say('en', 'add maggi 14 rupees');
      const many = await k.say('en', 'add parle-g 10 and good day 30');
      const off = await k.say('en', 'stop selling salt');
      const rename = await k.say('en', 'rename soap to bath soap');
      const price = await k.say('en', 'add sugar 50');
      for (const d of [add, many, off, rename, price]) {
        const r = await k.save(d);
        assert.equal(r.status, 403, card(d));
        assert.equal(r.json.error, 'pin_needed');
      }
      assert.deepEqual(await k.services(), before, 'nothing saved without the PIN, and nothing by understanding alone');
      k.setPin('2468');
      for (const d of [add, many, off, rename, price]) assert.equal((await k.save(d)).status, 200, card(d));
    });
  } finally {
    await app.stop();
  }
});
