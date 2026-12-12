// An owner's whole journey through the real server, on a fresh data folder, as a real shop would go:
// signing up (and the mistakes people make doing it), a day at the counter, signing out and in, a second
// business, someone else trying to get in, the server restarting twice, PIN guessing, backup and restore,
// a shop that started with sample data going live, and changing the sign-in PIN.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const APP = path.join(import.meta.dirname, '..');
const PORT = 3577;
const DATA = mkdtempSync(path.join(tmpdir(), 'journey-'));
const B = `http://localhost:${PORT}`;
let server;
let logs = ''; // what the server said on stderr, shown if a step fails
const failed = []; // every check that did not hold, reported together at the end
const ok = (cond, label, extra = '') => { if (!cond) failed.push(`${label} ${extra}`.trim()); };
const note = () => {}; // the step headings, kept as reading marks

async function start() {
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: APP, env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, TZ: 'Asia/Kolkata', SARVAM_API_KEY: '', GEMINI_API_KEY: '', OLLAMA_URL: '', SINGLE_SHOP: '' },
  });
  let out = ''; server.stdout.on('data', (b) => { out += b; }); server.stderr.on('data', (b) => { out += b; logs += b; });
  for (let i = 0; i < 100 && !out.includes('running on'); i++) await new Promise((r) => setTimeout(r, 100));
  if (!out.includes('running on')) throw new Error(`server did not start:
${out}`);
}
async function stop() { await new Promise((r) => { if (server.exitCode !== null || server.signalCode) r(); else { server.on('exit', r); server.kill(); } }); }

// A browser: keeps its cookie
const browser = () => {
  let cookie = '';
  const call = async (method, p, body, headers = {}) => {
    const r = await fetch(B + p, { method, redirect: 'manual', headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* html */ }
    return { status: r.status, json, text, location: r.headers.get('location'), headers: r.headers };
  };
  const say = async (text) => (await call('POST', '/api/counter/understand', { text })).json?.draft;
  const save = async (draft, headers) => call('POST', '/api/counter/save', { draft }, headers);
  const sayAndSave = async (text) => { const d = await say(text); const r = await save(d); return { d, r }; };
  return { call, say, save, sayAndSave, get cookie() { return cookie; }, set cookie(v) { cookie = v; } };
};

test('An owner signs up, works, signs out and in, adds a business, survives restarts and goes live', async () => {
  try {
  await start();
  const A = browser();

  note('1. First visit: the front door');
  let r = await A.call('GET', '/');
  ok(r.status === 200 && r.text.includes('w-hero'), 'home shows a stranger the front door, at /', `${r.status} ${r.location}`);
  r = await A.call('GET', '/welcome.html'); ok(r.status === 301 && r.location === '/', 'the old address leads to /', `${r.status} ${r.location}`);
  r = await A.call('GET', '/signin'); ok(r.status === 200 && r.text.includes('signin-dlg'), 'signing in has its own address');
  r = await A.call('GET', '/signup'); ok(r.status === 200 && r.headers.get('x-page') === 'welcome' && r.text.includes('signup-pick'), 'and signing up has its own: the front door, opening at the choice of business', `${r.status} ${r.location}`);
  ok(r.text.includes('data-page="home"') && r.text.includes('id="kinds-list"') && !r.text.includes('id="grid"') && !r.text.includes('page:businesses-->'), '/signup opens over the home page, sent without the businesses page', '');
  r = await A.call('GET', '/'); ok(r.text.includes('<link rel="canonical" href="/">') && !r.text.includes('id="grid"') && r.text.includes('href="/businesses"'), 'home has its own title and leads to /businesses');
  r = await A.call('GET', '/businesses');
  ok(r.status === 200 && r.headers.get('x-page') === 'businesses' && r.text.includes('data-page="businesses"') && r.text.includes('id="grid"') && r.text.includes('id="biz-find"') && r.text.includes('id="say"') && !r.text.includes('id="kinds-list"') && !/<!--\/?page:/.test(r.text),
    'a stranger at /businesses gets the businesses page, without the home page parts', `${r.status}`);
  ok(/<title>Businesses[^<]*<\/title>/.test(r.text) && r.text.includes('<link rel="canonical" href="/businesses">') && (r.text.match(/<title>/g) ?? []).length === 1, 'with its own title, description and canonical address');
  r = await A.call('GET', '/add-business'); ok(r.status === 301 && r.location === '/businesses', 'the old /add-business leads to /businesses', `${r.status} ${r.location}`);
  r = await A.call('GET', '/orders'); ok(r.status === 302 && r.location === '/', 'a shop page sends a stranger to the front door', `${r.status} ${r.location}`);
  r = await A.call('GET', '/suppliers'); ok(r.status === 200 && r.text.includes('Partner sellers'), 'the suppliers page is at /suppliers');
  r = await A.call('GET', '/seller.html'); ok(r.status === 301 && r.location === '/suppliers', 'and its old address leads there');
  r = await A.call('GET', '/api/businesses'); ok(r.json?.businesses?.length === 15, '15 businesses offered', r.json?.businesses?.length);

  note('2. Sign-up mistakes people make');
  for (const [body, field] of [
    [{ phone: '12345', pin: '1234', shopName: 'Ravi Kirana', business: 'kirana' }, 'phone'],
    [{ phone: '9876543210', pin: '12', shopName: 'Ravi Kirana', business: 'kirana' }, 'pin'],
    [{ phone: '9876543210', pin: '1234', shopName: 'R', business: 'kirana' }, 'shopName'],
    [{ phone: '9876543210', pin: '1234', shopName: 'Ravi Kirana', business: 'bakery' }, 'business'],
    [{ phone: '9876543210', pin: 'abcd', shopName: 'Ravi Kirana', business: 'kirana' }, 'pin'],
  ]) { r = await A.call('POST', '/api/accounts', body); ok(r.status === 400 && r.json?.fields?.includes(field), `sign-up refuses a bad ${field}`, JSON.stringify(r.json)); }
  // The number typed the way people type it: with +91 and spaces
  r = await A.call('POST', '/api/accounts', { phone: '+91 98765 43210', pin: '4321', shopName: '  Ravi   Kirana  ', business: 'kirana', demo: false });
  ok(r.status === 200, 'sign-up with +91 and spaces works', JSON.stringify(r.json));
  r = await A.call('GET', '/api/me');
  ok(r.json?.signedIn && r.json.phone === '9876543210' && r.json.shop?.name === 'Ravi Kirana', 'signed in as the cleaned number and name', JSON.stringify(r.json));
  r = await A.call('GET', '/');
  ok(r.status === 200 && r.text.includes('app.js'), 'home now opens the app');
  r = await A.call('GET', '/signup'); ok(r.status === 302 && r.location === '/businesses', 'signed in, /signup is adding a business, on /businesses', `${r.status} ${r.location}`);
  r = await A.call('GET', '/signup?lang=te'); ok(r.status === 302 && r.location === '/businesses?lang=te', 'keeping the language asked for', `${r.status} ${r.location}`);
  r = await A.call('GET', '/businesses'); ok(r.status === 200 && r.headers.get('x-page') === 'businesses' && r.text.includes('data-page="businesses"') && r.text.includes('id="grid"'), 'an owner at /businesses gets the businesses, to add one', `${r.status}`);
  r = await A.call('GET', '/add-business?lang=te'); ok(r.status === 301 && r.location === '/businesses?lang=te', 'and /add-business, which the shop links to, leads there', `${r.status} ${r.location}`);

  note('3. A shop started without sample data is empty but has its price list');
  let st = (await A.call('GET', '/api/state')).json;
  ok(st.customers.length === 0 && st.orders.length === 0 && st.payments.length === 0, 'no customers, orders or payments', `${st.customers.length}/${st.orders.length}/${st.payments.length}`);
  ok(st.services.length > 5, 'price list is there', st.services.length);

  note('4. A day at the counter');
  let x = await A.sayAndSave('Ravi 2 kg rice 1 kg sugar');
  ok(x.r.status === 200 && x.d.newCustomer?.name === 'Ravi', 'a sale to a new customer is saved', `${x.r.status} ${JSON.stringify(x.r.json?.error)}`);
  x = await A.sayAndSave('2 soap');
  ok(x.r.status === 200 && x.r.json.reply.params.name === 'Walk-in', 'a nameless sale goes to Walk-in');
  x = await A.sayAndSave('Ravi half kg dal udhaar');
  ok(x.r.status === 200 && x.d.credit === true, 'a credit sale for Ravi');
  x = await A.sayAndSave('Ravi paid 50');
  ok(x.r.status === 200 && x.d.intent === 'payment', 'Ravi pays 50', JSON.stringify(x.r.json?.error ?? x.d.intent));
  const owes = await A.say('How much does Ravi owe?');
  ok(owes?.answer?.params?.amount === 20, 'Ravi owes 70 - 50 = 20', JSON.stringify(owes?.answer));
  const today = await A.say('How much came in today?');
  st = (await A.call('GET', '/api/state')).json;
  ok(st.collectedToday === 165 + 80 + 50 && today?.answer?.params?.amount === st.collectedToday, 'money in today = 165 + 80 + 50', `${st.collectedToday} ${JSON.stringify(today?.answer)}`);
  // Customers: added with a phone, then edited
  r = await A.save({ intent: 'add_customer', name: 'Sunita Rao', phone: '98480 11111' });
  ok(r.status === 200, 'a customer is added by hand');
  const sunita = r.json?.customers?.find((c) => c.name === 'Sunita Rao');
  r = await A.save({ intent: 'edit_customer', customerId: sunita?.id, phone: '9848022222' });
  ok(r.status === 200 && r.json.customers.find((c) => c.id === sunita?.id)?.phone.replace(/\D/g, '') === '9848022222', 'her phone is changed');
  // Prices: one changed, one of the owner's own added
  const rice = st.services.find((s) => s.key === 'rice');
  r = await A.save({ intent: 'set_price', serviceId: rice.id, price: 64 });
  ok(r.status === 200 && r.json.services.find((s) => s.id === rice.id).price === 64, 'rice now 64');
  r = await A.save({ intent: 'add_service', name: 'Groundnut oil', price: 190 });
  ok(r.status === 200 && r.json.services.some((s) => /Groundnut/i.test(s.name_en)), 'own item added', JSON.stringify(r.json?.error));
  x = await A.sayAndSave('Sunita 1 groundnut oil');
  ok(x.r.status === 200 && x.d.customer?.name === 'Sunita Rao' && x.d.items?.[0]?.price === 190, 'the own item is heard and sold at its price', JSON.stringify(x.d.items));
  // Undo a mistaken sale
  const lastId = x.r.json.reply.params.id;
  r = await A.save({ intent: 'undo_order', orderId: lastId });
  ok(r.status === 200, 'a mistaken sale is undone');
  // A spoken price used for the next sale
  x = await A.sayAndSave('Ravi 1 kg rice');
  ok(x.r.status === 200 && x.d.items?.[0]?.price === 64, 'the new rice price is used');

  note('5. Signing out and back in');
  const cookieBefore = A.cookie;
  r = await A.call('DELETE', '/api/session', {});
  ok(r.status === 200, 'sign out');
  r = await A.call('GET', '/api/state'); ok(r.status === 401, 'data closed after sign-out', r.status);
  const stale = browser(); stale.cookie = cookieBefore;
  r = await stale.call('GET', '/api/state'); ok(r.status === 401, 'the old cookie no longer opens the shop', r.status);
  r = await A.call('POST', '/api/session', { phone: '9876543210', pin: '0000' }); ok(r.status === 403, 'wrong PIN refused');
  r = await A.call('POST', '/api/session', { phone: '98765 43210', pin: '4321' }); ok(r.status === 200, 'right PIN, number typed with a space');
  st = (await A.call('GET', '/api/state')).json;
  ok(st.customers.some((c) => c.name === 'Sunita Rao') && st.orders.length === 4, 'everything is still there', `${st.orders.length} orders`);

  note('6. A second business under the same number');
  r = await A.call('POST', '/api/shops', { shopName: 'Ravi Tailors', business: 'tailor', demo: true });
  ok(r.status === 200 && r.json.shops.length === 2, 'tailor shop added', JSON.stringify(r.json?.error));
  st = (await A.call('GET', '/api/state')).json;
  ok(st.business.key === 'tailor' && !st.customers.some((c) => c.name === 'Sunita Rao'), 'it opens, with none of the kirana customers');
  r = await A.call('POST', '/api/shops', { shopName: 'ravi tailors', business: 'tailor' }); ok(r.status === 409, 'the same name twice is refused', r.status);
  x = await A.sayAndSave('Lakshmi 2 blouses Friday advance 300'); ok(x.r.status === 200, 'a tailor order in the second shop');
  const kiranaId = r.json === null ? null : (await A.call('GET', '/api/shops')).json.shops.find((s) => s.business === 'kirana').id;
  r = await A.call('PUT', '/api/me/shop', { id: kiranaId }); ok(r.status === 200, 'switch back to the kirana');
  st = (await A.call('GET', '/api/state')).json; ok(st.business.key === 'kirana' && st.orders.length === 4, 'kirana as it was');

  note('7. Someone else cannot get in');
  const E = browser();
  r = await E.call('POST', '/api/accounts', { phone: '9123456780', pin: '1111', shopName: 'Other Shop', business: 'salon' }); ok(r.status === 200, 'another owner signs up');
  r = await E.call('PUT', '/api/me/shop', { id: kiranaId }); ok(r.status === 404, "the other owner cannot open Ravi's kirana", r.status);
  st = (await E.call('GET', '/api/state')).json; ok(!st.customers.some((c) => c.name === 'Sunita Rao'), 'and sees none of its customers');
  r = await E.call('POST', '/api/accounts', { phone: '9876543210', pin: '9999', shopName: 'Take Over', business: 'kirana' }); ok(r.status === 409, "Ravi's number cannot be signed up again", r.status);

  note('8. The server restarts (a power cut, an update)');
  await stop(); await start();
  r = await A.call('GET', '/api/me');
  ok(r.json?.signedIn && r.json.shop?.name === 'Ravi Kirana', 'still signed in after the restart, in the shop used last', JSON.stringify(r.json?.shop));
  st = (await A.call('GET', '/api/state')).json;
  ok(st.orders.length === 4 && st.services.find((s) => s.key === 'rice').price === 64 && st.collectedToday === 165 + 80 + 50 + 64, 'orders, prices and money all kept', `${st.orders.length} ${st.collectedToday}`);
  r = await A.call('PUT', '/api/me/shop', { id: (await A.call('GET', '/api/shops')).json.shops.find((s) => s.business === 'tailor').id });
  st = (await A.call('GET', '/api/state')).json; ok(st.orders.some((o) => o.customer === 'Lakshmi Devi'), 'the tailor shop kept its order too');
  const shopsDir = path.join(DATA, 'shops');
  ok(existsSync(path.join(DATA, 'accounts.db')) && readdirSync(shopsDir).length === 3, 'one accounts file, one folder per business', readdirSync(shopsDir).join(','));

  note('9. Guessing a PIN');
  const G = browser();
  for (let i = 0; i < 5; i++) await G.call('POST', '/api/session', { phone: '9123456780', pin: String(1000 + i) });
  r = await G.call('POST', '/api/session', { phone: '9123456780', pin: '1111' });
  ok(r.status === 429, 'after 5 wrong tries even the right PIN waits', r.status);

  note('10. Backup and restore in the shop');
  r = await A.call('PUT', '/api/me/shop', { id: kiranaId });
  r = await A.call('GET', '/api/backup');
  ok(r.status === 200 && r.json?.data, 'a backup downloads', r.status);
  const backup = r.json;
  await A.sayAndSave('Ravi 5 soap');
  r = await A.call('PUT', '/api/backup', backup);
  st = (await A.call('GET', '/api/state')).json;
  ok(r.status === 200 && st.orders.length === 4, 'restoring brings back the shop as it was', `${r.status} ${JSON.stringify(r.json?.error)} ${st.orders.length}`);

  note('11. A shop that started with sample data goes live');
  const D = browser();
  r = await D.call('POST', '/api/accounts', { phone: '9000011111', pin: '2468', shopName: 'Demo Tailors', business: 'tailor', demo: true });
  st = (await D.call('GET', '/api/state')).json;
  ok(st.sample === true && st.customers.length > 0, 'a demo shop says it holds sample data', `${st.sample} ${st.customers.length}`);
  const blouse = st.services.find((s) => s.key === 'blouse');
  await D.save({ intent: 'set_price', serviceId: blouse.id, price: 380 });
  await D.save({ intent: 'set_pin', pin: '5555' });
  r = await D.call('DELETE', '/api/sample-data', {});
  ok(r.status === 403 && r.json?.error === 'pin_needed', 'start fresh asks for the owner PIN when one is set', `${r.status} ${JSON.stringify(r.json)}`);
  r = await D.call('DELETE', '/api/sample-data', {}, { 'x-owner-pin': '5555' });
  st = r.json;
  ok(r.status === 200 && st.sample === false && st.customers.length === 0 && st.orders.length === 0 && st.payments.length === 0 && st.tailors.length === 0, 'start fresh empties the shop', `${r.status} ${st?.customers?.length}/${st?.orders?.length}/${st?.tailors?.length}`);
  ok(st.services.find((s) => s.key === 'blouse')?.price === 380 && st.owner.pinSet, 'the changed price and the owner PIN are kept');
  x = await D.sayAndSave('Kavitha 1 blouse Friday advance 100');
  ok(x.r.status === 200 && x.d.newCustomer?.name === 'Kavitha', 'the first real order', JSON.stringify(x.r.json?.error));
  ok(x.r.json.sample === false, 'and the shop still says no sample data');

  note('12. Changing the sign-in PIN');
  const D2 = browser();
  r = await D2.call('POST', '/api/session', { phone: '9000011111', pin: '2468' }); ok(r.status === 200, 'signed in on a second phone too');
  r = await D.call('PUT', '/api/me/pin', { current: '0000', next: '1357' }); ok(r.status === 403 && r.json?.error === 'pin_wrong', 'a wrong current PIN is refused', `${r.status} ${JSON.stringify(r.json)}`);
  r = await D.call('PUT', '/api/me/pin', { current: '2468', next: '12' }); ok(r.status === 400, 'a too-short new PIN is refused', r.status);
  r = await D.call('PUT', '/api/me/pin', { current: '2468', next: '1357' }); ok(r.status === 200, 'PIN changed');
  r = await D.call('GET', '/api/me'); ok(r.json?.signedIn, 'this phone stays signed in');
  r = await D2.call('GET', '/api/state'); ok(r.status === 401, 'the other phone is signed out', r.status);
  r = await D2.call('POST', '/api/session', { phone: '9000011111', pin: '2468' }); ok(r.status === 403, 'the old PIN no longer works');
  r = await D2.call('POST', '/api/session', { phone: '9000011111', pin: '1357' }); ok(r.status === 200, 'the new PIN works');

  note('13. After another restart');
  await stop(); await start();
  st = (await D.call('GET', '/api/state')).json;
  ok(st.sample === false && st.customers.length === 1 && st.orders.length === 1, 'the live shop stays live, with its one real order', `${st.sample} ${st.customers.length} ${st.orders.length}`);

  await stop();
  } finally {
    if (server && server.exitCode === null) await stop();
    rmSync(DATA, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  assert.deepEqual(failed, [], logs);
});
