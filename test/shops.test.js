// Owners, their shops, and the other kinds of business: sign-in, one shop's data closed to every other,
// sales and credit, and every business's price list understood in all five languages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as parser from '../server/parser.js';
import { BUSINESSES, examplesFor } from '../server/businesses.js';

const appDir = path.join(import.meta.dirname, '..');

// A server with sign-in on (no SINGLE_SHOP), on a fresh data folder and its own port (3578, 3581-3589).
async function start(port, dataDir) {
  const { SINGLE_SHOP, ...env } = process.env;
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: appDir,
    env: { ...env, PORT: String(port), DATA_DIR: dataDir, TZ: 'Asia/Kolkata', WHISPER_URL: '', OLLAMA_URL: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '' },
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
  const base = `http://localhost:${port}`;
  // One browser: it keeps the cookie it is given, as a browser would
  const visitor = () => {
    let cookie = '';
    const call = async (method, p, body) => {
      const r = await fetch(base + p, {
        method, redirect: 'manual',
        headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const set = r.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const type = r.headers.get('content-type') ?? '';
      return { status: r.status, location: r.headers.get('location'), setCookie: set, json: type.includes('json') ? await r.json() : null };
    };
    return { get: (p) => call('GET', p), post: (p, body) => call('POST', p, body ?? {}), send: (method, p, body) => call(method, p, body ?? {}), forget: () => { cookie = ''; }, cookie: () => cookie };
  };
  return { stop, visitor, out: () => out };
}

test('Without signing in the shop is closed; each owner gets a shop no other owner can see', async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'tailorhelp-shops-'));
  const app = await start(3581, dataDir);
  try {
    const nobody = app.visitor();
    const door = await nobody.get('/');
    assert.equal(door.status, 200); // the front door itself, at /
    assert.equal((await nobody.get('/welcome.html')).status, 301);
    for (const p of ['/api/state', '/api/orders/1/history', '/api/backup', '/photos/x.jpg']) assert.equal((await nobody.get(p)).status, 401, p);
    assert.equal((await nobody.post('/api/counter/understand', { text: 'Lakshmi two blouses' })).status, 401);
    assert.equal((await nobody.post('/api/counter/save', { draft: { intent: 'new_order' } })).status, 401);
    const list = (await nobody.get('/api/businesses')).json;
    assert.equal(list.businesses.length, 15);
    assert.ok(list.businesses.every((b) => b.name.en && b.name.te && b.name.hi && b.name.ta && b.line.te && !('catalog' in b)));
    assert.deepEqual((await nobody.get('/api/health')).json.ok, true);

    // Signing up needs a real mobile number, a PIN, a shop name and a business
    const bad = await nobody.post('/api/accounts', { phone: '12345', pin: '12', shopName: '', business: 'spaceport' });
    assert.equal(bad.status, 400);
    assert.deepEqual(bad.json.fields.sort(), ['business', 'phone', 'pin', 'shopName']);

    const kirana = app.visitor();
    const up = await kirana.post('/api/accounts', { phone: '98765 00011', pin: '4321', shopName: 'Sri Lakshmi Kirana', business: 'kirana', demo: true });
    assert.equal(up.status, 200);
    assert.match(up.setCookie, /HttpOnly/);
    assert.match(up.setCookie, /SameSite=Lax/);
    let st = (await kirana.get('/api/state')).json;
    assert.equal(st.business.key, 'kirana');
    assert.equal(st.business.flow, 'sale');
    assert.equal(st.shop.name, 'Sri Lakshmi Kirana');
    assert.equal(st.services.filter((s) => s.key !== 'goods').length, 10, 'its price list (the Goods line of a sum on credit is not on it)');
    assert.equal(st.customers.length, 21, 'a shop that asks for the sample starts with sample customers (the eight, and more regulars for a month of work)');
    assert.ok(st.services.every((s) => !('keywords' in s)));
    assert.ok(st.business.examples.te.length >= 5 && st.business.text.hi.new_order);
    assert.equal((await kirana.get('/')).status, 200);

    // A second owner, another business, no sample data
    const tailor = app.visitor();
    assert.equal((await tailor.post('/api/accounts', { phone: '9876500012', pin: '111111', shopName: 'Swathi Tailors', business: 'tailor', demo: false })).status, 200);
    st = (await tailor.get('/api/state')).json;
    assert.equal(st.business.key, 'tailor');
    assert.equal(st.services.length, 18);
    assert.equal(st.customers.length, 0);
    assert.equal(st.orders.length, 0);
    assert.equal(st.business.examples.en, null);

    // A sale: handed over and paid at once
    let r = await kirana.post('/api/counter/understand', { text: 'Lakshmi 2 kg rice 1 kg sugar', lang: 'en' });
    assert.equal(r.json.draft.intent, 'new_order');
    assert.equal(r.json.draft.sale, true);
    assert.equal(r.json.draft.customer.name, 'Lakshmi Devi');
    assert.deepEqual(r.json.draft.items.map((i) => [i.key, i.qty]), [['rice', 2], ['sugar', 1]]);
    assert.equal(r.json.draft.advance, 165);
    assert.equal(r.json.draft.text, 'Lakshmi 2 kg rice 1 kg sugar');
    let saved = await kirana.post('/api/counter/save', { draft: r.json.draft });
    assert.equal(saved.status, 200);
    let order = saved.json.orders.find((o) => o.id === saved.json.reply.params.id);
    assert.equal(order.status, 'delivered');
    assert.equal(order.balance, 0);

    // On credit, said in Telugu, for someone new: saved as owed, and it shows in "who owes money"
    r = await kirana.post('/api/counter/understand', { text: 'రమేష్ రెండు కేజీల బియ్యం ఒక లీటర్ నూనె అప్పు', lang: 'te' });
    assert.equal(r.json.draft.intent, 'new_order');
    assert.equal(r.json.draft.credit, true);
    assert.equal(r.json.draft.newCustomer.name, 'రమేష్');
    assert.deepEqual(r.json.draft.items.map((i) => [i.key, i.qty]), [['rice', 2], ['oil', 1]]);
    assert.equal(r.json.draft.advance ?? null, null);
    saved = await kirana.post('/api/counter/save', { draft: r.json.draft });
    assert.equal(saved.status, 200);
    order = saved.json.orders.find((o) => o.id === saved.json.reply.params.id);
    assert.equal(order.status, 'delivered');
    assert.equal(order.balance, 270);
    r = await kirana.post('/api/counter/understand', { text: 'Who owes money?', lang: 'en' });
    assert.equal(r.json.draft.intent, 'question');
    assert.ok(r.json.draft.answer.orderIds.includes(order.id));
    // ...and paid off later by voice
    r = await kirana.post('/api/counter/understand', { text: 'రమేష్ 270 కట్టారు', lang: 'te' });
    assert.equal(r.json.draft.intent, 'payment');
    saved = await kirana.post('/api/counter/save', { draft: r.json.draft });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.orders.find((o) => o.id === order.id).balance, 0);

    // No name at a busy counter: a walk-in sale, paid by UPI
    r = await kirana.post('/api/counter/understand', { text: 'three soap on upi', lang: 'en' });
    assert.equal(r.json.draft.newCustomer.name, 'Walk-in');
    assert.deepEqual(r.json.draft.missing, []);
    assert.equal(r.json.draft.advance, 120);
    saved = await kirana.post('/api/counter/save', { draft: r.json.draft });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.payments.find((p) => p.orderId === saved.json.reply.params.id).method, 'upi');
    r = await kirana.post('/api/counter/understand', { text: 'one salt', lang: 'en' });
    assert.equal(r.json.draft.customer?.name, 'Walk-in', 'the same walk-in customer the next time');

    // The tailor's shop saw none of it, and cannot name the kirana's customers or orders
    st = (await tailor.get('/api/state')).json;
    assert.equal(st.orders.length, 0);
    assert.equal(st.customers.length, 0);
    assert.equal(st.payments.length, 0);
    const theirs = (await kirana.get('/api/state')).json;
    const stolen = await tailor.post('/api/counter/save', { draft: { intent: 'payment', orderId: theirs.orders[0].id, amount: 10, method: 'cash' } });
    assert.equal(stolen.status, 400);
    const blouse = st.services.find((s) => s.key === 'blouse');
    const foreign = await tailor.post('/api/counter/save', { draft: { intent: 'new_order', customer: { id: theirs.customers[0].id }, items: [{ serviceId: blouse.id, qty: 1 }] } });
    assert.equal(foreign.status, 400);
    assert.deepEqual(foreign.json.fields, ['customer']);
    // A tailor's sentence in the tailor's shop still works as before, measurements and all
    r = await tailor.post('/api/counter/understand', { text: 'Swathi one blouse neck deep, sleeve 10', lang: 'en' });
    assert.equal(r.json.draft.sale, undefined);
    assert.deepEqual(r.json.draft.sheet.map((f) => [f.label, f.value]), [['Neck', 'deep'], ['Sleeve', '10']]);

    // Signing in: the right PIN opens the same shop again; a wrong one, or an unknown number, says the same thing
    const again = app.visitor();
    assert.equal((await again.post('/api/session', { phone: '9876500011', pin: '0000' })).status, 403);
    assert.equal((await again.post('/api/session', { phone: '9876599999', pin: '4321' })).json.error, 'signin_wrong');
    assert.equal((await again.post('/api/session', { phone: '+91 98765 00011', pin: '4321' })).status, 200);
    assert.equal((await again.get('/api/state')).json.orders.length, theirs.orders.length);
    assert.equal((await again.post('/api/accounts', { phone: '9876500011', pin: '9999', shopName: 'Copy', business: 'kirana' })).status, 409);
    // Signing out closes it, on that browser only
    assert.equal((await again.send('DELETE', '/api/session')).status, 200);
    assert.equal((await again.get('/api/state')).status, 401);
    assert.equal((await kirana.get('/api/state')).status, 200);
    // A made-up cookie opens nothing
    const forged = await fetch(`http://localhost:3581/api/state`, { headers: { cookie: 'th_session=abc123' } });
    assert.equal(forged.status, 401);
  } finally {
    await app.stop();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('One mobile number runs several businesses, each with its own customers and orders', async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'tailorhelp-multi-'));
  const app = await start(3583, dataDir);
  try {
    // Nobody signed in: no list, no adding
    const nobody = app.visitor();
    assert.equal((await nobody.get('/api/shops')).status, 401);
    assert.equal((await nobody.post('/api/shops', { shopName: 'X Stores', business: 'kirana' })).status, 401);
    assert.equal((await nobody.send('PUT', '/api/me/shop', { id: 1 })).status, 401);

    const owner = app.visitor();
    assert.equal((await owner.post('/api/accounts', { phone: '9876500041', pin: '4321', shopName: 'Sri Lakshmi Kirana', business: 'kirana', demo: false })).status, 200);
    let me = (await owner.get('/api/me')).json;
    assert.equal(me.phone, '9876500041');
    assert.deepEqual(me.shops.map((x) => [x.name, x.business, x.current]), [['Sri Lakshmi Kirana', 'kirana', true]]);
    // A sale in the kirana store
    let r = await owner.post('/api/counter/understand', { text: 'Ramesh two rice one sugar on credit', lang: 'en' });
    assert.equal((await owner.post('/api/counter/save', { draft: r.json.draft })).status, 200);
    assert.equal((await owner.get('/api/state')).json.orders.length, 1);

    // The same owner adds a petrol bunk: it opens at once, empty, with its own price list and words
    const bad = await owner.post('/api/shops', { shopName: '', business: 'nothing' });
    assert.equal(bad.status, 400);
    assert.deepEqual(bad.json.fields, ['shopName', 'business']);
    assert.equal((await owner.post('/api/shops', { shopName: 'sri lakshmi kirana', business: 'dairy' })).json.error, 'shop_exists');
    const added = await owner.post('/api/shops', { shopName: 'Lakshmi Fuels', business: 'petrol', demo: false });
    assert.equal(added.status, 200);
    assert.equal(added.setCookie, null, 'the sign-in stays the same one');
    let st = (await owner.get('/api/state')).json;
    assert.equal(st.business.key, 'petrol');
    assert.equal(st.shop.name, 'Lakshmi Fuels');
    assert.equal(st.shop.phone, '9876500041');
    assert.equal(st.orders.length, 0, 'the kirana sale is not in the petrol bunk');
    assert.equal(st.customers.length, 0);
    assert.ok(st.services.some((x) => x.key === 'petrol') && !st.services.some((x) => x.key === 'rice'));
    r = await owner.post('/api/counter/understand', { text: 'Suresh two petrol', lang: 'en' });
    assert.deepEqual(r.json.draft.items.map((i) => i.key), ['petrol']);
    assert.equal((await owner.post('/api/counter/save', { draft: r.json.draft })).status, 200);

    // Both are listed under the one number; the petrol bunk is the open one
    const list = (await owner.get('/api/shops')).json.shops;
    assert.deepEqual(list.map((x) => [x.name, x.business, x.current]), [['Sri Lakshmi Kirana', 'kirana', true].with(2, false), ['Lakshmi Fuels', 'petrol', true]]);
    assert.ok(list.every((x) => x.icon && x.kind.en && x.kind.te && x.kind.kn));

    // Back to the kirana store: its sale is still there, the petrol sale is not
    assert.equal((await owner.send('PUT', '/api/me/shop', { id: list[0].id })).status, 200);
    st = (await owner.get('/api/state')).json;
    assert.equal(st.business.key, 'kirana');
    assert.deepEqual(st.customers.map((c) => c.name), ['Ramesh']);
    assert.equal(st.orders.length, 1);

    // Signing in again, on another phone, opens the business used last, with both still listed
    const again = app.visitor();
    assert.equal((await again.post('/api/session', { phone: '9876500041', pin: '4321' })).status, 200);
    assert.equal((await again.get('/api/state')).json.business.key, 'kirana');
    assert.equal((await again.send('PUT', '/api/me/shop', { id: list[1].id })).status, 200);
    assert.equal((await again.get('/api/state')).json.business.key, 'petrol');
    assert.equal((await owner.get('/api/state')).json.business.key, 'kirana', 'each sign-in keeps the business it has open');

    // Another owner can neither see nor open them
    const other = app.visitor();
    assert.equal((await other.post('/api/accounts', { phone: '9876500042', pin: '1357', shopName: 'Ravi Bike Point', business: 'mechanic', demo: false })).status, 200);
    assert.deepEqual((await other.get('/api/shops')).json.shops.map((x) => x.name), ['Ravi Bike Point']);
    const steal = await other.send('PUT', '/api/me/shop', { id: list[1].id });
    assert.equal(steal.status, 404);
    assert.equal((await other.get('/api/state')).json.business.key, 'mechanic');
    // ...and may use a name the first owner has taken
    assert.equal((await other.post('/api/shops', { shopName: 'Lakshmi Fuels', business: 'petrol', demo: true })).status, 200);
    st = (await other.get('/api/state')).json;
    assert.equal(st.shop.name, 'Lakshmi Fuels');
    assert.ok(st.orders.length > 0 && !st.customers.some((c) => c.name === 'Suresh'), 'sample data, and nothing of the first owner');

    // Signed out, the list is closed again
    await owner.send('DELETE', '/api/session');
    assert.equal((await owner.get('/api/shops')).status, 401);

    // No more than twelve businesses under one number
    for (let i = 0; i < 10; i++) assert.equal((await again.post('/api/shops', { shopName: `Branch ${i}`, business: 'tiffin', demo: false })).status, 200);
    const tooMany = await again.post('/api/shops', { shopName: 'One more', business: 'tiffin', demo: false });
    assert.equal(tooMany.status, 400);
    assert.equal(tooMany.json.error, 'too_many_shops');
  } finally {
    await app.stop();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('An owner adds their own item at their own price, sells it by voice, and it stays in that one shop', async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'tailorhelp-items-'));
  const app = await start(3584, dataDir);
  try {
    const owner = app.visitor();
    assert.equal((await owner.post('/api/accounts', { phone: '9876500061', pin: '4321', shopName: 'Roopa Beauty Salon', business: 'salon', demo: false })).status, 200);
    const before = (await owner.get('/api/state')).json.services.length;
    const add = (draft) => owner.post('/api/counter/save', { draft: { intent: 'add_service', ...draft } });

    // A name and a price are both needed, and a number alone is not a name
    let r = await add({ name: '', price: 0 });
    assert.equal(r.status, 400);
    assert.deepEqual(r.json.fields, ['itemName', 'price']);
    assert.deepEqual((await add({ name: '500', price: 500 })).json.fields, ['itemName']);
    assert.deepEqual((await add({ name: 'Keratin treatment', price: -5 })).json.fields, ['price']);

    r = await add({ name: '  Keratin   treatment ', price: 2500 });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.reply, { key: 'rItemAdded', params: { name: 'Keratin treatment', price: 2500 } });
    let own = r.json.services.find((x) => x.key === 'own_1');
    assert.equal(r.json.services.length, before + 1);
    assert.deepEqual([own.name_en, own.name_te, own.name_hi, own.name_ta, own.name_kn, own.price], ['Keratin treatment', 'Keratin treatment', 'Keratin treatment', 'Keratin treatment', 'Keratin treatment', 2500]);

    // The same name again, or the name of something already on the list, is refused
    assert.equal((await add({ name: 'keratin TREATMENT', price: 100 })).json.error, 'item_exists');
    const ready = r.json.services.find((x) => !x.key.startsWith('own_'));
    assert.equal((await add({ name: ready.name_en, price: 100 })).json.error, 'item_exists');

    // Said at the counter, in each language: the card carries the name and the price, and "yes" saves it
    const SAID = [
      ['en', 'Add item bridal mehndi 1500', 'Bridal mehndi', 1500],
      ['en', 'new item nail art for 350 rupees', 'Nail art', 350],
      ['te', 'కొత్త ఐటమ్ నెయిల్ పాలిష్ 200', 'నెయిల్ పాలిష్', 200],
      ['hi', 'नया आइटम दुल्हन मेकअप 5000', 'दुल्हन मेकअप', 5000],
      ['ta', 'புதிய ஐட்டம் முடி வண்ணம் 800', 'முடி வண்ணம்', 800],
      ['kn', 'ಹೊಸ ಐಟಂ ಕೈ ಮಸಾಜ್ 300', 'ಕೈ ಮಸಾಜ್', 300],
    ];
    for (const [lang, text, name, price] of SAID) {
      const p = (await owner.post('/api/counter/understand', { text, lang })).json;
      assert.deepEqual([p.draft.intent, p.draft.name, p.draft.price], ['add_service', name, price], text);
      assert.equal(p.lang, lang, text);
      assert.equal((await owner.post('/api/counter/save', { draft: p.draft })).status, 200, text);
    }
    // No price said: the card opens and asks for it; then "600" alone fills it in
    let p = (await owner.post('/api/counter/understand', { text: 'add item hair botox', lang: 'en' })).json;
    assert.deepEqual([p.draft.intent, p.draft.name, p.draft.price, p.draft.missing], ['add_service', 'Hair botox', null, ['price']]);
    assert.deepEqual((await owner.post('/api/counter/save', { draft: p.draft })).json.fields, ['price']);
    p = (await owner.post('/api/counter/understand', { text: 'price six hundred', lang: 'en', current: p.draft })).json;
    assert.deepEqual([p.draft.name, p.draft.price, p.changed], ['Hair botox', 600, ['price']]);
    assert.equal((await owner.post('/api/counter/save', { draft: p.draft })).status, 200);

    // The new item is understood in a sale like any other, at the owner's price
    p = (await owner.post('/api/counter/understand', { text: 'Divya one keratin treatment and two bridal mehndi', lang: 'en' })).json;
    assert.equal(p.draft.intent, 'new_order');
    assert.deepEqual(p.draft.items.map((i) => [i.key, i.qty, i.price]), [['own_1', 1, 2500], ['own_2', 2, 1500]]);
    assert.equal((await owner.post('/api/counter/save', { draft: p.draft })).status, 200);
    p = (await owner.post('/api/counter/understand', { text: 'లక్ష్మి రెండు నెయిల్ పాలిష్', lang: 'te' })).json;
    assert.deepEqual(p.draft.items.map((i) => [i.key, i.qty, i.price]), [['own_4', 2, 200]]);

    // Its price is changed like any other price
    own = (await owner.get('/api/state')).json.services.find((x) => x.key === 'own_1');
    assert.equal((await owner.post('/api/counter/save', { draft: { intent: 'set_price', serviceId: own.id, price: 2800 } })).status, 200);

    // Taking items off, one or several chosen together. An own item no order has is gone for good.
    const nail = (await owner.get('/api/state')).json.services.find((x) => x.name_en === 'Nail art');
    r = await owner.post('/api/counter/save', { draft: { intent: 'remove_service', serviceId: nail.id } });
    assert.deepEqual(r.json.reply, { key: 'rItemRemoved', params: { name: 'Nail art', key: nail.key } });
    assert.equal(r.json.services.some((x) => x.id === nail.id), false);
    p = (await owner.post('/api/counter/understand', { text: 'Divya one nail art', lang: 'en' })).json;
    assert.equal((p.draft.items ?? []).length, 0, 'a removed item is no longer heard');
    // An item an order has, and a ready-made one, leave the list but stay known to the old orders
    r = await owner.post('/api/counter/save', { draft: { intent: 'remove_service', serviceIds: [own.id, ready.id, 999999] } });
    assert.deepEqual(r.json.reply, { key: 'rItemsRemoved', params: { n: 2 } });
    assert.deepEqual(r.json.services.filter((x) => x.hidden && x.key !== 'goods').map((x) => x.id).sort(), [own.id, ready.id].sort());
    assert.equal(r.json.orders[0].items.some((i) => i.serviceId === own.id), true, 'the old order keeps its line');
    p = (await owner.post('/api/counter/understand', { text: 'Divya one keratin treatment', lang: 'en' })).json;
    assert.equal((p.draft.items ?? []).some((i) => i.key === 'own_1'), false, 'an item off the list is not heard in a new order');
    assert.equal((await owner.post('/api/counter/save', { draft: { intent: 'remove_service', serviceIds: [own.id] } })).status, 400, 'already off the list');
    // Put back with a tap, or by adding the same name again (at the new price)
    r = await owner.post('/api/counter/save', { draft: { intent: 'restore_service', serviceId: ready.id } });
    assert.deepEqual(r.json.reply, { key: 'rItemRestored', params: { name: ready.name_en, key: ready.key } });
    r = await add({ name: 'Keratin Treatment', price: 3000 });
    assert.deepEqual(r.json.reply, { key: 'rItemAdded', params: { name: 'Keratin treatment', key: 'own_1', price: 3000 } });
    assert.equal(r.json.services.some((x) => x.hidden && x.key !== 'goods'), false);
    p = (await owner.post('/api/counter/understand', { text: 'Divya one keratin treatment', lang: 'en' })).json;
    assert.deepEqual(p.draft.items.map((i) => [i.key, i.price]), [['own_1', 3000]]);
    // Everything at once is refused: a price list needs one item
    r = await owner.post('/api/counter/save', { draft: { intent: 'remove_service', serviceIds: r.json.services.map((x) => x.id) } });
    assert.deepEqual([r.status, r.json.error], [409, 'last_item']);

    // With an owner PIN set, the price list is the owner's: no PIN, no new item
    assert.equal((await owner.post('/api/counter/save', { draft: { intent: 'set_pin', pin: '2468' } })).status, 200);
    r = await add({ name: 'Foot spa', price: 400 });
    assert.deepEqual([r.status, r.json.error], [403, 'pin_needed']);

    // The owner's other business, and another owner, see none of it
    assert.equal((await owner.post('/api/shops', { shopName: 'Roopa Flowers', business: 'flowers', demo: false })).status, 200);
    assert.equal((await owner.get('/api/state')).json.services.some((x) => x.key.startsWith('own_')), false);
    const other = app.visitor();
    assert.equal((await other.post('/api/accounts', { phone: '9876500062', pin: '1111', shopName: 'Style Salon', business: 'salon', demo: false })).status, 200);
    assert.equal((await other.get('/api/state')).json.services.some((x) => x.key.startsWith('own_')), false);
    p = (await other.post('/api/counter/understand', { text: 'Divya one keratin treatment', lang: 'en' })).json;
    assert.equal((p.draft.items ?? []).some((i) => String(i.key).startsWith('own_')), false);
    assert.ok(!/server_error|TypeError|ReferenceError/.test(app.out()), app.out());
  } finally {
    await app.stop();
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

test('Five wrong PINs lock sign-in for that number for a while', async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'tailorhelp-lock-'));
  const app = await start(3582, dataDir);
  try {
    const owner = app.visitor();
    assert.equal((await owner.post('/api/accounts', { phone: '9876500021', pin: '2468', shopName: 'Ravi Bike Point', business: 'mechanic', demo: true })).status, 200);
    const guesser = app.visitor();
    for (let i = 0; i < 5; i++) assert.equal((await guesser.post('/api/session', { phone: '9876500021', pin: String(1000 + i) })).status, 403);
    const locked = await guesser.post('/api/session', { phone: '9876500021', pin: '2468' });
    assert.equal(locked.status, 429);
    assert.equal(locked.json.error, 'signin_locked');
    assert.ok(locked.json.seconds > 0);
    // Someone else on the same network (one Wi-Fi, one address) is not locked out by it
    const neighbour = app.visitor();
    assert.equal((await neighbour.post('/api/accounts', { phone: '9876500022', pin: '1357', shopName: 'Next Door Kirana', business: 'kirana' })).status, 200);
    assert.equal((await app.visitor().post('/api/session', { phone: '9876500022', pin: '1357' })).status, 200);
    // The owner, already signed in, is not put out by it
    const st = (await owner.get('/api/state')).json;
    assert.equal(st.business.key, 'mechanic');
    assert.ok(st.orders.length > 40, 'the sample orders and a month of work');
    assert.ok(st.orders.some((o) => o.status === 'ready') && st.orders.some((o) => o.balance > 0));
    // A job, not a sale: it waits to be done and collected, and takes an advance
    const r = await owner.post('/api/counter/understand', { text: 'Arjun one general service one puncture ready Friday advance 200', lang: 'en' });
    assert.equal(r.json.draft.intent, 'new_order');
    assert.equal(r.json.draft.sale, undefined);
    assert.deepEqual(r.json.draft.items.map((i) => [i.key, i.qty]), [['service', 1], ['puncture', 1]]);
    assert.equal(r.json.draft.advance, 200);
    const saved = await owner.post('/api/counter/save', { draft: r.json.draft });
    assert.equal(saved.json.orders.find((o) => o.id === saved.json.reply.params.id).status, 'received');
  } finally {
    await app.stop();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('A shop signed up for, or added, starts empty unless the sample is asked for; a demo shop always has it', async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'tailorhelp-empty-'));
  const app = await start(3578, dataDir);
  try {
    const empty = (st, what) => {
      assert.equal(st.orders.length, 0, `${what}: no orders`);
      assert.equal(st.customers.length, 0, `${what}: no customers`);
      assert.equal(st.sample, false, `${what}: nothing made up to clear`);
    };
    // No word about the sample: an empty shop, with its price list (and, for a shop that sells, the hidden Goods line)
    const plain = app.visitor();
    assert.equal((await plain.post('/api/accounts', { phone: '9876500061', pin: '4321', shopName: 'Empty Kirana', business: 'kirana' })).status, 200);
    let st = (await plain.get('/api/state')).json;
    empty(st, 'a sign-up');
    assert.equal(st.services.filter((s) => s.key !== 'goods').length, 10, 'its price list');
    assert.ok(st.services.some((s) => s.key === 'goods'), 'the Goods line a sum on credit is written against');
    // Anything but an explicit true is no sample either
    for (const [i, demo] of [[2, false], [3, 'yes'], [4, 1]]) {
      const v = app.visitor();
      assert.equal((await v.post('/api/accounts', { phone: `987650006${i}`, pin: '4321', shopName: `Shop ${i}`, business: 'tailor', demo })).status, 200);
      empty((await v.get('/api/state')).json, `a sign-up with demo: ${JSON.stringify(demo)}`);
    }
    // Asked for: the sample customers, orders and money
    const sampled = app.visitor();
    assert.equal((await sampled.post('/api/accounts', { phone: '9876500066', pin: '4321', shopName: 'Sample Tailors', business: 'tailor', demo: true })).status, 200);
    st = (await sampled.get('/api/state')).json;
    assert.ok(st.orders.length > 0 && st.customers.length > 0 && st.sample, 'a sign-up that asked for the sample has it');
    assert.equal(st.services.length, 18);

    // A shop added under the same number: the same rule
    assert.equal((await plain.post('/api/shops', { shopName: 'Empty Tailors', business: 'tailor' })).status, 200);
    st = (await plain.get('/api/state')).json;
    assert.equal(st.shop.name, 'Empty Tailors');
    empty(st, 'an added shop');
    assert.equal(st.services.length, 18, 'its price list');
    assert.equal((await plain.post('/api/shops', { shopName: 'Sample Bikes', business: 'mechanic', demo: true })).status, 200);
    st = (await plain.get('/api/state')).json;
    assert.ok(st.orders.length > 0 && st.customers.length > 0 && st.sample, 'an added shop that asked for the sample has it');

    // An empty shop can be given the sample later (Settings → Reset sample data), and cleared again
    const back = await plain.send('PUT', '/api/sample-data');
    assert.equal(back.status, 200);
    assert.ok(back.json.orders.length > 0 && back.json.sample);
    const cleared = await plain.send('DELETE', '/api/sample-data');
    assert.equal(cleared.status, 200);
    empty(cleared.json, 'started fresh');

    // The one-tap demo shop (no sign-up) always comes with the sample
    const demo = app.visitor();
    assert.equal((await demo.post('/api/demo-shops', { business: 'kirana' })).status, 200);
    st = (await demo.get('/api/state')).json;
    assert.equal(st.shop.demo, true);
    assert.ok(st.orders.length > 0 && st.customers.length > 0 && st.sample, 'a demo shop has the sample data');
  } finally {
    await app.stop();
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
});

test('Every business has a full price list, and its example sentences are understood in all five languages', () => {
  assert.equal(BUSINESSES.length, 15);
  assert.equal(new Set(BUSINESSES.map((b) => b.key)).size, 15);
  for (const b of BUSINESSES) {
    assert.ok(b.catalog.length >= 5, `${b.key} has a price list`);
    assert.equal(new Set(b.catalog.map((row) => row[0])).size, b.catalog.length, `${b.key}: no item twice`);
    for (const row of b.catalog) {
      assert.ok(row[2] > 0 && row[3] && row[4] && row[5] && row[6] && row[10] && row[7].length, `${b.key}/${row[0]} is complete`);
      assert.ok(['garment', 'addon'].includes(row[1]));
    }
    for (const l of ['en', 'te', 'hi', 'ta', 'kn']) assert.ok(b.name[l] && b.line[l], `${b.key} named in ${l}`);
    if (b.key === 'tailor') continue;
    const services = b.catalog.map(([key, kind, price, name_en, name_te, name_hi, name_ta, keywords], i) => ({ id: i + 1, key, kind, price, name_en, name_te, name_hi, name_ta, keywords }));
    const ctx = { customers: [{ id: 1, name: 'Lakshmi Devi', phone: '9876500001' }], services, tailors: [], today: '2026-12-06' };
    for (const l of ['en', 'te', 'hi', 'ta', 'kn']) {
      const examples = examplesFor(b, l);
      assert.ok(examples.length >= 5);
      const [kind, sentence] = examples[0];
      const d = parser.parse(sentence, ctx);
      assert.equal(d.intent, kind, `${b.key}/${l}: "${sentence}"`);
      assert.deepEqual(d.items.map((i) => [i.key, i.qty]), [[b.catalog[0][0], 2], [b.catalog[1][0], 1]], `${b.key}/${l}: "${sentence}"`);
      assert.equal(d.customer?.name, 'Lakshmi Devi', `${b.key}/${l}: "${sentence}"`);
      assert.deepEqual(d.unused ?? [], [], `${b.key}/${l}: "${sentence}"`);
      // each thing on the price list is understood by its own name, alone, in this language
      const n = { en: 3, te: 4, hi: 5, ta: 6, kn: 10 }[l];
      for (const row of b.catalog) {
        const name = row[n].replace(/\s*\(.*?\)\s*/g, ' ').trim();
        const one = parser.parse(`Lakshmi 3 ${name}`, ctx);
        assert.deepEqual(one.items?.map((i) => [i.key, i.qty]), [[row[0], 3]], `${b.key}/${l}: "Lakshmi 3 ${name}" -> ${JSON.stringify(one.items)} (${one.intent})`);
      }
      for (const [k, s] of examples.slice(b.flow === 'sale' ? 2 : 1)) {
        assert.equal(parser.parse(s, ctx).intent, k, `${b.key}/${l}: "${s}"`);
      }
    }
  }
});
