// Drives headless Chrome (or Edge) through the front door: the home page and the businesses page, opening a shop,
// a sale said in the shop's own words, signing out, and signing back in.
// Usage: npm run test:browser   (or: node test/browser-shops.mjs [appDir] [port])
// Set CHROME_PATH if Chrome or Edge is not in a usual place.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';

const appDir = process.argv[2] || path.join(import.meta.dirname, '..');
const PORT = Number(process.argv[3] || 3459);
const DEBUG_PORT = Number(process.env.DEBUG_PORT || 9334); // another run at the same time can set its own
const CHROME = [process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].find((p) => p && existsSync(p));
if (!CHROME) { console.log('No Chrome or Edge found: set CHROME_PATH. Skipping the browser test.'); process.exit(0); }
const BASE = `http://localhost:${PORT}`;
const dataDir = mkdtempSync(path.join(tmpdir(), 'tailorhelp-shops-ui-'));
const profile = mkdtempSync(path.join(tmpdir(), 'tailorhelp-chrome-'));
let pass = 0, fail = 0;
const ok = (c, n, x = '') => { if (c) pass++; else { fail++; console.log(`FAIL ${n} ${x}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A stand-in for the photo reader on this machine: the photographed price list never leaves the test.
// It reads back one new item written in Telugu, and one item the shop already sells, at a new price.
const geminiSeen = [];
const gemini = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    geminiSeen.push({ url: req.url, mime: body.contents?.[0]?.parts?.[1]?.inline_data?.mime_type ?? '' });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ items: [
      { name: 'సీటు కవరు', lang: 'te', price: 300, unit: '', names: { en: 'Seat cover', te: 'సీటు కవరు', hi: 'सीट कवर', ta: 'சீட் கவர்', kn: 'ಸೀಟ್ ಕವರ್' } },
      { name: 'Chain cleaning', lang: 'en', price: 180, unit: '', names: { en: 'Chain cleaning', te: 'చైన్ క్లీనింగ్', hi: 'चेन सफाई', ta: 'செயின் சுத்தம்', kn: 'ಚೈನ್ ಕ್ಲೀನಿಂಗ್' } },
    ] }) }] } }] }));
  });
});
const GEMINI_PORT = Number(process.env.GEMINI_PORT || 3474); // another run at the same time can set its own
gemini.listen(GEMINI_PORT, '127.0.0.1');

const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
  cwd: appDir, env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, SINGLE_SHOP: '', OWNER_PIN: '', TZ: 'Asia/Kolkata', WHISPER_URL: '', SARVAM_API_KEY: '',
    GEMINI_API_KEY: 'test-key', GEMINI_URL: `http://127.0.0.1:${GEMINI_PORT}`, GEMINI_MODEL: 'g-test' },
});
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1280,1400',
  ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank',
]);

let ws, id = 0;
const pending = new Map();
const events = [];
const send = (method, params = {}, sessionId) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params, sessionId }));
});

try {
  await sleep(1500);
  // A loaded machine starts the server slowly: the first page is asked for only once it answers
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { await sleep(250); } }
  let wsUrl;
  for (let i = 0; i < 60 && !wsUrl; i++) {
    try { wsUrl = (await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`)).json()).webSocketDebuggerUrl; } catch { await sleep(500); }
  }
  if (!wsUrl) throw new Error(`Chrome did not start (${CHROME})`);
  ws = new WebSocket(wsUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  ws.addEventListener('message', (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result ?? msg); pending.delete(msg.id); } else events.push(msg);
  });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Runtime.enable', {}, s);
  await send('Page.enable', {}, s);
  await send('Log.enable', {}, s);
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1400, deviceScaleFactor: 1, mobile: false }, s);
  await send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Kolkata' }, s);
  const evalJs = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, s)).result?.value;
  // A 401 from /api/me on the front door is how it learns nobody is signed in: that one is expected.
  const errorsSince = (n) => events.slice(n).filter((e) => e.method === 'Runtime.exceptionThrown'
    || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error')
    || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error' && !/\b401\b/.test(e.params.entry.text)
      && !(/\b400\b/.test(e.params.entry.text) && e.params.entry.url?.endsWith('/api/accounts'))
      && !(/\b409\b/.test(e.params.entry.text) && e.params.entry.url?.endsWith('/api/shops')))); // the bad details tried below
  const open = async (url) => { const n = events.length; await send('Page.navigate', { url }, s); await sleep(1500); return n; };
  const fill = (form, values) => evalJs(`(() => { const f = document.querySelector(${JSON.stringify(form)});
    for (const [k, v] of Object.entries(${JSON.stringify(values)})) f.elements[k].value = v;
    f.requestSubmit(); })()`);

  // 1. Nobody is signed in: the app's address leads to the home page, which shows a few kinds of shop and leads to all of them
  let n = await open(`${BASE}/`);
  // The very first page of a fresh browser and server can take a while on a busy machine: wait for it to be ready
  for (let i = 0; i < 60 && !(await evalJs(`document.querySelectorAll('.w-kind').length`)); i++) await sleep(250);
  ok((await evalJs('location.pathname')) === '/' && (await evalJs('!!document.querySelector(".w-hero")')), 'unsigned visit lands on the front door', await evalJs('location.href'));
  const teaser = await evalJs(`({ kinds: [...document.querySelectorAll('#kinds-list a.w-kind')].map(a => [a.getAttribute('href'), !!a.querySelector('svg'), a.textContent.trim().length > 3]),
    all: document.querySelector('#see-all')?.getAttribute('href'), allText: document.querySelector('#see-all')?.textContent.trim(), cards: document.querySelectorAll('.w-card').length,
    why: document.querySelectorAll('#why li').length, how: document.querySelectorAll('#how li').length, page: document.documentElement.dataset.page, title: document.title,
    nav: document.querySelector('.w-links [data-nav="businesses"]').getAttribute('href'), current: document.querySelectorAll('[aria-current="page"]').length,
    toHow: document.querySelector('.w-links .w-to-how').getAttribute('href') })`);
  ok(teaser.page === 'home' && teaser.kinds.length === 8 && teaser.kinds.every(([href, svg, named]) => href.startsWith('/businesses?show=') && svg && named) && teaser.cards === 0,
    'home shows a handful of businesses, each leading to its card on /businesses, and not the whole list', JSON.stringify(teaser));
  ok(teaser.all === '/businesses' && teaser.allText === 'See all 15 businesses' && teaser.nav === '/businesses' && teaser.toHow === '/#how' && teaser.current === 0,
    'with See all 15 businesses, and the bar leading to /businesses (no page marked current on home)', JSON.stringify(teaser));
  ok(teaser.why === 4 && teaser.how === 3 && /by voice/.test(teaser.title), 'home has how it works, why voice and its own title', JSON.stringify(teaser));
  // Every word on both pages, in every language, and nothing scrolls sideways
  for (const page of ['/', '/businesses']) {
    await open(`${BASE}${page}`);
    for (let i = 0; i < 40 && !(await evalJs(`document.querySelectorAll('.w-kind, .w-card').length`)); i++) await sleep(250);
    for (const lang of ['te', 'hi', 'ta', 'kn', 'bn', 'en']) {
      await evalJs(`document.querySelector('[data-lang="${lang}"]').click()`);
      const empty = await evalJs(`[...document.querySelectorAll('[data-w]')].filter(e => !e.textContent.trim()).map(e => e.dataset.w)`);
      ok(!empty.length, `${lang} ${page} fully worded`, JSON.stringify(empty));
      ok((await evalJs(`document.querySelector('#hero-title, #pick-title').textContent.trim().length`)) > 5, `${lang} ${page} has its heading`);
      ok((await evalJs('document.documentElement.scrollWidth <= window.innerWidth')), `${lang} ${page} does not scroll sideways`);
    }
  }
  // /businesses: its own top, every business with its price list and the ways to start, a search in any language, and the mic
  n = await open(`${BASE}/businesses?lang=en`);
  const dir = await evalJs(`({ page: document.documentElement.dataset.page, title: document.title, h1: document.querySelector('h1')?.textContent,
    cards: [...document.querySelectorAll('.w-card[data-business]')].map(c => c.dataset.business),
    full: [...document.querySelectorAll('.w-card[data-business]')].every(c => c.querySelector('.w-prices span') && c.querySelector('[data-choose]') && c.querySelector('[data-demo]') && c.querySelector('h3 + .w-card-line')),
    groups: [...document.querySelectorAll('.w-group > h2')].map(h => h.textContent), mic: !!document.querySelector('#say'), find: !!document.querySelector('#biz-find'),
    current: [...document.querySelectorAll('[data-nav="businesses"]')].map(a => a.getAttribute('aria-current')),
    bike: document.querySelector('.w-card[data-business="mechanic"] .w-facts')?.textContent ?? '', tailor: document.querySelector('.w-card[data-business="tailor"] .w-facts')?.textContent ?? '',
    hero: !!document.querySelector('.w-hero'), kinds: !!document.querySelector('#kinds-list') })`);
  ok(dir.page === 'businesses' && dir.h1 === 'Which business do you run?' && /^Businesses/.test(dir.title) && !dir.hero && !dir.kinds, '/businesses is its own page, with its own heading and title', JSON.stringify(dir).slice(0, 300));
  ok(dir.cards.length === 15 && dir.cards.includes('kirana') && dir.cards.includes('petrol') && dir.cards.includes('mechanic') && dir.full, 'all 15 businesses, each with its price list, what it does, Open and Try its demo', JSON.stringify(dir.cards));
  ok(dir.groups.join('|') === 'Work taken in, handed back later|Sold over the counter' && dir.bike.includes('Vehicle number') && dir.tailor.includes('Measurements'), 'grouped by how the shop works, each saying what it notes', JSON.stringify([dir.groups, dir.bike, dir.tailor]));
  ok(dir.mic && dir.find && dir.current.length === 3 && dir.current.every((c) => c === 'page'), 'with the search and the mic; the bar, menu and footer mark Businesses as the page', JSON.stringify(dir.current));
  const findCards = async (text) => evalJs(`(() => { const i = document.querySelector('#biz-find'); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input'));
    return [...document.querySelectorAll('#grid .w-card[data-business]:not([hidden])')].map(b => b.dataset.business).join(); })()`);
  ok((await findCards('puncture')) === 'mechanic', 'the search finds a business by what it sells');
  ok((await findCards('కిరాణా')) === 'kirana' && (await findCards('दूध')) === 'dairy', 'in any language');
  ok((await findCards('zzzz')) === '' && await evalJs(`!document.querySelector('#biz-empty').hidden && document.querySelectorAll('#grid .w-group:not([hidden])').length === 0`), 'and says so when nothing matches');
  await evalJs(`document.querySelector('#biz-clear').click()`);
  ok((await evalJs(`document.querySelectorAll('#grid .w-card:not([hidden])').length`)) === 15, 'Show all brings them all back');
  // On a wide screen each card has "More about…" open; on a phone it is closed, so a card is short (what it is, the start of
  // its price list, the two ways to start), and opening it shows what the business notes and how its work goes
  ok(await evalJs(`(() => { const d = [...document.querySelectorAll('.w-card[data-business] details.w-more')]; return d.length === 15 && d.every((x) => x.open); })()`), 'on a wide screen every card shows all of it');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, s);
  await open(`${BASE}/businesses?lang=en`);
  for (let i = 0; i < 40 && !(await evalJs(`document.querySelectorAll('.w-card[data-business]').length`)); i++) await sleep(250);
  const compact = await evalJs(`(() => { const c = document.querySelector('.w-card[data-business="mechanic"]'); const d = c.querySelector('details.w-more');
    const was = { open: d.open, h: Math.round(c.getBoundingClientRect().height), notes: d.querySelector('dd').checkVisibility(), page: document.documentElement.scrollHeight,
      shown: [...c.querySelectorAll('.w-prices span')].filter((x) => x.getClientRects().length).length, go: !!c.querySelector('[data-choose]').getClientRects().length && !!c.querySelector('[data-demo]').getClientRects().length };
    c.querySelector('.w-more > summary').click();
    return { ...was, opened: d.open, notesAfter: d.querySelector('dd').checkVisibility(), hAfter: Math.round(c.getBoundingClientRect().height), signup: document.querySelector('#signup').open,
      sum: c.querySelector('.w-more > summary').textContent.trim(), spill: document.documentElement.scrollWidth - innerWidth }; })()`);
  ok(!compact.open && !compact.notes && compact.h < 320 && compact.page < 6500 && compact.shown >= 1 && compact.go && compact.spill <= 0, 'phone: each business card is short, with its price list begun and both ways to start', JSON.stringify(compact));
  ok(compact.opened && compact.notesAfter && compact.hAfter > compact.h && !compact.signup && compact.sum === 'More about Bike mechanic', 'phone: More about… opens what it notes and its work, and does not choose the business', JSON.stringify(compact));
  ok((await findCards('puncture')) === 'mechanic', 'phone: the search still finds it');
  await evalJs(`document.querySelector('#biz-clear').click()`);
  await open(`${BASE}/businesses?lang=en&show=dairy`);
  await sleep(800);
  const shownPhone = await evalJs(`({ match: [...document.querySelectorAll('.w-card.match')].map((c) => c.dataset.business).join(), open: document.querySelector('.w-card.match details.w-more')?.open,
    others: [...document.querySelectorAll('.w-card:not(.match) details.w-more')].some((d) => d.open), seen: (() => { const r = document.querySelector('.w-card.match')?.getBoundingClientRect(); return !!r && r.top < innerHeight && r.bottom > 0; })() })`);
  ok(shownPhone.match === 'dairy' && shownPhone.open && !shownPhone.others && shownPhone.seen, 'phone: a business shown from home opens with all of it', JSON.stringify(shownPhone));
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1400, deviceScaleFactor: 1, mobile: false }, s);
  // A kind of shop tapped on home opens /businesses at its card, the address clean again
  await open(`${BASE}/?lang=en`);
  await evalJs(`document.querySelector('#kinds-list a[href="/businesses?show=dairy"]').click()`);
  await sleep(1800);
  const shownCard = await evalJs(`({ path: location.pathname + location.search, match: [...document.querySelectorAll('.w-card.match')].map(c => c.dataset.business), focus: document.activeElement?.dataset.choose })`);
  ok(shownCard.path === '/businesses' && shownCard.match.join() === 'dairy' && shownCard.focus === 'dairy', 'a kind of shop on home opens its card on /businesses', JSON.stringify(shownCard));
  // How it works, from /businesses, goes back to that part of home
  await evalJs(`document.querySelector('.w-links .w-to-how').click()`);
  await sleep(1800);
  ok((await evalJs('location.pathname + location.hash')) === '/' && (await evalJs(`document.querySelector('#how').getBoundingClientRect().top < innerHeight`)), 'How it works on /businesses opens home at it, the address clean', await evalJs('location.href'));
  // An old link to the list on home (/#businesses) goes to the businesses page
  await open(`${BASE}/#businesses`);
  await sleep(800);
  ok((await evalJs('location.pathname + location.hash')) === '/businesses', 'an old /#businesses link opens /businesses', await evalJs('location.href'));

  // 1b. Sign up is everywhere a visitor looks, and has its own address, /signup: first the business, then the shop
  const signupNow = () => evalJs(`({ path: location.pathname, open: document.querySelector('#signup').open, signin: document.querySelector('#signin-dlg').open,
    picking: !document.querySelector('#signup-pick').hidden, form: !document.querySelector('#signup-form').hidden,
    items: document.querySelectorAll('#pick-list [data-pick]:not([hidden])').length, title: document.querySelector('#signup-title').textContent,
    focusIn: !!document.activeElement?.closest('#signup') })`);
  const shown = (sel) => evalJs(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && !e.closest('[hidden]') && e.getClientRects().length > 0; })()`);
  const pressEscape = async () => {
    for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, s);
    await sleep(500);
  };
  n = await open(`${BASE}/?lang=en`);
  ok(await shown('#nav-signup') && (await evalJs(`document.querySelector('#nav-signup').textContent.trim()`)) === 'Sign up' && await shown('#nav-signin'), 'the bar has Sign up beside Sign in');
  ok(await shown('#hero-signup') && await shown('#try-demo'), 'the hero offers Open your shop beside Try a demo shop');
  ok(await shown('.w-card-signup') && await shown('.w-foot-signup'), 'the sign-in card and the footer offer signing up too');
  await evalJs(`document.querySelector('#nav-signup').click()`);
  await sleep(500);
  let su = await signupNow();
  ok(su.path === '/signup' && su.open && su.picking && !su.form && su.items === 15 && su.focusIn, 'Sign up in the bar opens /signup at the choice of business', JSON.stringify(su));
  await evalJs('history.back()');
  await sleep(600);
  su = await signupNow();
  ok(su.path === '/' && !su.open, 'Back closes it, staying on the front door', JSON.stringify(su));
  // On a phone: Sign up in the bar and in the menu; Escape closes the window
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, s);
  await open(`${BASE}/?lang=en`);
  ok(await shown('#nav-signup') && await evalJs('document.documentElement.scrollWidth <= window.innerWidth'), 'on a phone, Sign up stays in the bar, nothing scrolls sideways');
  await evalJs(`document.querySelector('#menu-btn').click()`);
  ok(await shown('#sheet-signup') && await shown('#sheet-demo'), 'the phone menu has Sign up and the demo');
  await evalJs(`document.querySelector('#sheet-signup').click()`);
  await sleep(500);
  su = await signupNow();
  ok(su.path === '/signup' && su.open && su.picking && await evalJs(`document.querySelector('#sheet').hidden`), 'Sign up in the phone menu opens it, the menu closed', JSON.stringify(su));
  await pressEscape();
  su = await signupNow();
  ok(su.path === '/' && !su.open, 'Escape closes it', JSON.stringify(su));
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1400, deviceScaleFactor: 1, mobile: false }, s);
  // From /businesses too: Sign up opens /signup over it, and Back returns there
  await open(`${BASE}/businesses?lang=en`);
  await evalJs(`document.querySelector('#nav-signup').click()`);
  await sleep(500);
  su = await signupNow();
  ok(su.path === '/signup' && su.open && su.picking && su.items === 15, 'Sign up on /businesses opens /signup at the choice of business', JSON.stringify(su));
  await evalJs('history.back()');
  await sleep(600);
  su = await signupNow();
  ok(su.path === '/businesses' && !su.open, 'Back closes it, staying on /businesses', JSON.stringify(su));
  // Open this shop on a card: the form for that business, the address staying /businesses; Cancel closes it
  await evalJs(`document.querySelector('.w-card[data-business="laundry"] [data-choose]').click()`);
  su = await signupNow();
  ok(su.path === '/businesses' && su.open && su.form && su.title.includes('Laundry'), 'Open this shop on a card opens the form for that business', JSON.stringify(su));
  await evalJs(`document.querySelector('#signup-cancel').click()`);
  ok(!(await signupNow()).open, 'and Cancel closes it');
  // A link to /signup, pasted: the businesses to choose from, found by typing, then the form with the one chosen
  n = await open(`${BASE}/signup`);
  su = await signupNow();
  ok(su.path === '/signup' && su.open && su.picking && su.items === 15 && (await evalJs('document.documentElement.dataset.page')) === 'home', 'a pasted /signup opens the choice of business, over the home page', JSON.stringify(su));
  const findBiz = async (text) => evalJs(`(() => { const i = document.querySelector('#pick-find'); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input'));
    return [...document.querySelectorAll('#pick-list [data-pick]:not([hidden])')].map(b => b.dataset.pick).join(); })()`);
  ok((await findBiz('medic')) === 'pharmacy', 'typing finds the business');
  ok((await findBiz('కిరాణా')) === 'kirana', 'in any language');
  ok((await findBiz('zzzz')) === '' && await shown('#pick-empty'), 'and says so when nothing matches');
  await findBiz('');
  await evalJs(`document.querySelector('#pick-list [data-pick="tailor"]').click()`);
  su = await signupNow();
  ok(su.path === '/signup' && su.open && su.form && !su.picking && su.title.includes('Tailor shop') && (await evalJs(`document.activeElement?.name`)) === 'shopName', 'choosing one continues to the form, naming it', JSON.stringify(su));
  await evalJs(`document.querySelector('#signup-change').click()`);
  su = await signupNow();
  ok(su.picking && !su.form && (await evalJs(`document.activeElement?.dataset.pick`)) === 'tailor', 'Change goes back to the businesses, the one chosen marked', JSON.stringify(su));
  await evalJs(`document.querySelector('#pick-list [data-pick="flowers"]').click()`);
  ok((await signupNow()).title.includes('Flower shop'), 'and another can be chosen');
  // The sign-in window's Sign up switches to signing up, and back
  await open(`${BASE}/signin`);
  await evalJs(`document.querySelector('#signin-to-signup').click()`);
  await sleep(400);
  su = await signupNow();
  ok(su.path === '/signup' && su.open && !su.signin && su.picking, "the sign-in window's Sign up switches to signing up", JSON.stringify(su));
  await evalJs(`document.querySelector('#signup-pick .w-switch a[href="/signin"]').click()`);
  await sleep(400);
  su = await signupNow();
  ok(su.path === '/signin' && su.signin && !su.open, 'and Sign in there switches back', JSON.stringify(su));
  // Signing up through /signup lands in the shop; signed in, /signup is adding a business
  await open(`${BASE}/signup`);
  await evalJs(`document.querySelector('#pick-list [data-pick="flowers"]').click()`);
  const sampleBox = await evalJs(`(() => { const box = document.querySelector('#signup-form').elements.demo; return { shown: box.offsetHeight > 0, ticked: box.checked, label: box.closest('label').textContent.trim() }; })()`);
  ok(sampleBox.shown && !sampleBox.ticked && sampleBox.label.includes('sample'), 'Start with sample customers and orders is offered, unticked, when the form opens', JSON.stringify(sampleBox));
  await fill('#signup-form', { shopName: 'Rose Flowers', phone: '9876500033', pin: '2468' });
  await sleep(2500);
  const rose = await evalJs(`fetch('/api/state').then(r => r.json()).then(s => ({ shop: s.shop?.name, business: s.business?.key, orders: s.orders.length, customers: s.customers.length, prices: s.services.length }))`);
  ok((await evalJs('location.pathname')) === '/' && rose.shop === 'Rose Flowers' && rose.business === 'flowers', 'signing up from /signup lands in the new shop', JSON.stringify(rose));
  ok(rose.orders === 0 && rose.customers === 0 && rose.prices > 5, 'left unticked, it starts empty, with its price list', JSON.stringify(rose));
  await open(`${BASE}/signup`);
  ok((await evalJs('location.pathname')) === '/businesses' && !(await evalJs(`document.querySelector('#signup').open`)) && (await evalJs(`document.querySelector('#pick-title').textContent`)) === 'Add another business',
    'a signed-in owner at /signup is sent to the businesses, to add one', await evalJs('location.href'));
  const ownerView = await evalJs(`({ add: [...document.querySelectorAll('.w-card [data-choose]')].every(b => b.textContent === 'Add this business'), demos: document.querySelectorAll('.w-card [data-demo]').length,
    how: [...document.querySelectorAll('.w-to-how')].every(a => a.hidden), go: !document.querySelector('#nav-go').hidden })`);
  ok(ownerView.add && ownerView.demos === 0 && ownerView.how && ownerView.go, 'each business offers Add this business (no demo), and the bar leads back to the shop', JSON.stringify(ownerView));
  ok(!errorsSince(n).length, 'no page errors while signing up', JSON.stringify(errorsSince(n)).slice(0, 400));
  await evalJs(`fetch('/api/session', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: '{}' }).then(r => r.status)`);
  await open(`${BASE}/businesses?lang=en`);

  // 2. Open a kirana shop from /businesses: wrong details are refused with a message, right ones open the shop
  await evalJs(`document.querySelector('.w-card[data-business="kirana"]').click()`);
  ok(await evalJs(`document.querySelector('#signup').open`), 'choosing a business opens the form');
  await fill('#signup-form', { shopName: 'Sri Lakshmi Stores', phone: '12345', pin: '12' });
  await sleep(600);
  ok((await evalJs(`document.querySelector('#signup-error').textContent.trim().length`)) > 3, 'a bad phone or PIN is explained');
  ok((await evalJs('location.pathname')) === '/businesses' && (await evalJs('!!document.querySelector(".w-bhero")')), 'and the shop is not opened');
  // This owner ticks Start with sample customers and orders: the rest of this walk-through sells to them
  await evalJs(`document.querySelector('#signup-form').elements.demo.click()`);
  await fill('#signup-form', { shopName: 'Sri Lakshmi Stores', phone: '9876500011', pin: '4321' });
  await sleep(2500);
  ok((await evalJs('location.pathname')) === '/', 'a new owner lands in their shop', await evalJs('location.href'));
  ok(!errorsSince(n).length, 'no page errors on the way in', JSON.stringify(errorsSince(n)).slice(0, 400));
  const home = await evalJs(`({ shop: document.querySelector('#shop-name').textContent, sub: document.querySelector('#page-sub').textContent,
    untranslated: [...document.querySelectorAll('[data-t]')].filter(e => !e.textContent.trim()).map(e => e.dataset.t) })`);
  ok(home.shop === 'Sri Lakshmi Stores' && home.sub.includes('Sri Lakshmi Stores'), 'the shop is named on the page', JSON.stringify(home));
  ok(!home.untranslated.length, 'all labels have words', JSON.stringify(home.untranslated));

  // 3. A sale by voice, in the shop's own words, in each language: card, voice story, save
  const state = await evalJs(`fetch('/api/state').then(r => r.json())`);
  ok(state.business?.key === 'kirana' && state.shop?.name === 'Sri Lakshmi Stores', 'the page is given its shop and business');
  ok(state.sample && state.orders.length > 0 && state.customers.length > 0, 'ticked, the shop starts with the sample customers and orders', `${state.orders.length} orders`);
  for (const lang of ['en', 'te', 'hi', 'ta', 'kn']) {
    const sale = state.business.examples[lang].find(([kind]) => kind === 'new_order')[1];
    n = await open(`${BASE}/?lang=${lang}&say=${encodeURIComponent(sale)}`);
    const card = await evalJs(`({ shown: !document.querySelector('#draft').hidden, title: document.querySelector('#draft h2')?.textContent,
      story: document.querySelector('#draft .story')?.textContent ?? '', save: !!document.querySelector('#draft button[type=submit]'),
      untranslated: [...document.querySelectorAll('[data-t]')].filter(e => !e.textContent.trim()).map(e => e.dataset.t) })`);
    ok(card.shown && card.save, `${lang} sale card shown`, JSON.stringify(card));
    ok(card.story.includes(sale), `${lang} sale card starts with what was said`, card.story.slice(0, 200));
    ok(!card.untranslated.length, `${lang} shop labels have words`, JSON.stringify(card.untranslated));
    ok(!errorsSince(n).length, `${lang} no page errors`, JSON.stringify(errorsSince(n)).slice(0, 400));
    const before = (await evalJs(`fetch('/api/state').then(r => r.json())`)).orders.length;
    await evalJs(`document.querySelector('#draft button[type=submit]').click()`);
    await sleep(900);
    const after = (await evalJs(`fetch('/api/state').then(r => r.json())`)).orders;
    ok(after.length === before + 1, `${lang} sale saved`, `${before} -> ${after.length}`);
    ok((await evalJs(`document.querySelector('#draft .saved .answer')?.textContent?.trim().length ?? 0`)) > 5, `${lang} sale answered`);
  }

  // 3b. Parts of a kilo on the card, priced to the rupee; and the read-back answered in the person's own words
  const cardNow = () => evalJs(`(() => { const d = document.querySelector('#draft'); return {
    open: !d.hidden && !!d.querySelector('button[type=submit]'), name: d.querySelector('[data-k="newName"]')?.value ?? '',
    rows: [...d.querySelectorAll('table.items tr[data-row]')].map(r => [r.querySelector('[data-k=serviceId]').selectedOptions[0].textContent.split(' — ')[0], r.querySelector('[data-k=qty]').value,
      r.querySelector('.qty-unit')?.textContent ?? '', r.querySelector('td.num').textContent].filter(Boolean).join(' ')),
    pills: [...d.querySelectorAll('tr.qty-quick .pill')].map(b => b.textContent + (b.classList.contains('on') ? '*' : '')).join(' | '),
    total: d.querySelector('[data-total]')?.textContent ?? '', paid: d.querySelector('[data-k=advance]')?.value ?? '', saved: !!d.querySelector('.saved'),
    toast: document.querySelector('.toast')?.textContent ?? '' }; })()`);
  const typeSay = async (text) => { await evalJs(`document.querySelector('#type-input').value = ${JSON.stringify(text)}; document.querySelector('#type-form').requestSubmit()`); await sleep(1000); };
  const shopState = () => evalJs(`fetch('/api/state').then(r => r.json())`);
  n = await open(`${BASE}/?lang=en&say=${encodeURIComponent('Gopal two soaps and half kg sugar')}`);
  let card = await cardNow();
  ok(card.open && card.name === 'Gopal' && JSON.stringify(card.rows) === JSON.stringify(['Soap 2 ₹80', 'Sugar (kg) 0.5 kg ₹23']) && card.total === '₹103' && card.paid === '103',
    'half a kilo is half a kilo on the card, priced to the rupee and paid in full', JSON.stringify(card));
  ok(card.pills === '250 g | 500 g* | 1 kg | 2 kg', 'the amounts asked for most are one tap away, the one said lit', card.pills);
  await evalJs(`[...document.querySelectorAll('#draft tr.qty-quick .pill')].find(b => b.textContent === '250 g').click()`);
  await sleep(300);
  card = await cardNow();
  ok(card.rows[1] === 'Sugar (kg) 0.25 kg ₹11' && card.total === '₹91' && card.paid === '91' && card.pills.startsWith('250 g*'), 'a tap on 250 g changes the line, the total and the money taken', JSON.stringify(card));
  // What closes a sentence is never the customer's name, and never a change to the card
  // ("correct it" asks for a change and "close the bill" may mean finish it: neither saves nor drops the card)
  for (const words of ['thank you', 'done', 'that is all', 'correct it', 'close the bill']) {
    await typeSay(words);
    card = await cardNow();
    ok(card.open && !card.saved && card.name === 'Gopal' && card.total === '₹91', `"${words}" leaves the card as it was`, JSON.stringify(card));
  }
  ok(card.toast.includes('Your order is still here'), 'and says the order is still there', card.toast);
  // A yes in the person's own words saves the card as it stands
  let sold = (await shopState()).orders.length;
  await typeSay('go ahead and save the order');
  let shopAfter = await shopState();
  const gopal = shopAfter.orders.find((o) => o.customer === 'Gopal');
  ok(shopAfter.orders.length === sold + 1 && gopal?.total === 91 && gopal?.paid === 91 && gopal?.items.map((i) => i.qty).join() === '2,0.25', '"go ahead and save the order" saves it',
    JSON.stringify(gopal ?? shopAfter.orders.length));
  ok(shopAfter.customers.filter((c) => /^(gopal|ahead|save|thank|done|order)/i.test(c.name)).map((c) => c.name).join() === 'Gopal', 'and no customer was made out of those words',
    JSON.stringify(shopAfter.customers.map((c) => c.name)));
  ok((await cardNow()).saved, 'the card says it is saved');
  // The saved sale reads the same way, and a shop that sells has no cutting or stitching stage
  await evalJs(`location.hash = '#orders'`);
  await sleep(500);
  await evalJs(`document.querySelector('[data-open-order="${gopal?.id}"]')?.click()`);
  await sleep(500);
  const sale = await evalJs(`({ stages: [...document.querySelectorAll('#sheet .stepper [data-set-stage]')].map(b => b.dataset.setStage).join(' '),
    lines: [...document.querySelectorAll('#sheet .lines .line')].slice(0, 3).map(l => [...l.children].map(c => c.textContent.trim()).join(' ')).join(' | ') })`);
  ok(sale?.stages === 'received ready delivered', 'a sale has no workshop stages', JSON.stringify(sale));
  ok(sale?.lines.startsWith('2× Soap ₹80 | 250 g Sugar ₹11'), 'and its lines say 250 g, not 0.25', JSON.stringify(sale));
  await evalJs(`document.querySelector('#sheet [data-close]')?.click()`);
  // A no in the person's own words closes the card and saves nothing
  await open(`${BASE}/?lang=en&say=${encodeURIComponent('Gopal one soap')}`);
  sold = (await shopState()).orders.length;
  await typeSay('no, leave it');
  ok(await evalJs(`document.querySelector('#draft').hidden`) && (await shopState()).orders.length === sold, '"no, leave it" closes the card and saves nothing');
  // "One more" adds one to the only thing on the card; a bare number is never money on a sale
  await open(`${BASE}/?lang=en&say=${encodeURIComponent('two soaps')}`);
  await typeSay('one more');
  card = await cardNow();
  ok(card.open && card.rows.join() === 'Soap 3 ₹120' && card.total === '₹120' && card.paid === '120', '"one more" makes two soaps three, still paid in full', JSON.stringify(card));
  await typeSay('cancel');
  // Typed words not understood are never "didn't hear": the card asks for other words, with no mic to try again
  await typeSay('zxqv blorp');
  const typedMiss = await evalJs(`({ title: document.querySelector('#draft h2')?.textContent ?? '', hint: document.querySelector('#draft .answer')?.textContent ?? '', mic: !!document.querySelector('#draft .retry [data-action="listen"]') })`);
  ok(typedMiss.title === "Couldn't understand that" && typedMiss.hint.includes('try rewording') && !typedMiss.mic, 'typed and not understood: "try rewording", not "say it again"', JSON.stringify(typedMiss));
  await evalJs(`document.querySelector('#draft [data-action="close"]')?.click()`);
  // A sum on credit is a Goods line on the customer's account: never a payment, nothing made up, no ready date or tailor
  await typeSay('Gopal 300 udhaar');
  const credit = await evalJs(`({ rows: [...document.querySelectorAll('#draft table.items tr[data-row]')].map(r => r.querySelector('[data-k=serviceId]').selectedOptions[0].textContent + ' ' + r.querySelector('td.num').textContent),
    due: !!document.querySelector('#draft [data-k="dueDate"]'), tailor: !!document.querySelector('#draft [data-k="tailorId"]'), paid: document.querySelector('#draft [data-k=advance]')?.value ?? '' })`);
  ok(credit.rows.join() === 'Goods ₹300' && !credit.paid && !credit.due && !credit.tailor, '"Gopal 300 udhaar" is ₹300 of goods on credit, with no ready date or tailor on a sale', JSON.stringify(credit));
  sold = (await shopState()).orders.length;
  await evalJs(`document.querySelector('#draft button[type=submit]').click()`);
  await sleep(900);
  shopAfter = await shopState();
  const owed = shopAfter.orders.filter((o) => o.customer === 'Gopal').reduce((s, o) => s + o.balance, 0);
  ok(shopAfter.orders.length === sold + 1 && owed === 300, 'saved, Gopal owes ₹300', String(owed));
  await evalJs(`document.querySelector('#draft [data-action="close"]')?.click()`);
  // An item that is not on the price list is named, and one tap opens it for the price list
  await typeSay('2 kg sugar 1 litre oil 5 maggi');
  const unlisted = await evalJs(`document.querySelector('#draft .confirm.unlisted')?.textContent ?? ''`);
  ok(unlisted.includes("Maggi isn't on your price list") && unlisted.includes('Add Maggi to the price list'), 'Maggi is named as not on the price list', unlisted);
  await evalJs(`document.querySelector('#draft [data-action="add-unlisted"]').click()`);
  await sleep(300);
  const addingMaggi = await evalJs(`({ name: document.querySelector('#draft [data-k="itemName"]')?.value ?? '', price: !!document.querySelector('#draft [data-k="price"]') })`);
  ok(addingMaggi.name === 'Maggi' && addingMaggi.price, 'and the price list card opens for Maggi, asking its price', JSON.stringify(addingMaggi));
  await evalJs(`document.querySelector('#draft [data-action="close"]')?.click()`);
  // The close of the day: a card with the money by cash and UPI, credit given and collected, and who owes most
  await typeSay('close the day');
  const close = await evalJs(`({ answer: document.querySelector('#draft .answer')?.textContent ?? '', lines: document.querySelectorAll('#draft .close-box .line').length, owe: [...document.querySelectorAll('#draft .ask-rows .who')].map(w => w.textContent) })`);
  // (the demo's own day is in it too: its sales, money in and credit, Gopal's 300 on credit in what was given, and the three who owe most)
  const given = Number(/₹([\d,]+) given on credit/.exec(close.answer)?.[1].replace(/,/g, '') ?? 0);
  ok(close.answer.startsWith('Today: sales') && given >= 300 && close.lines >= 5 && close.owe.length === 3, '"close the day" shows and says the day\'s money', JSON.stringify(close));
  // Reminders: everyone who owes and has a phone, a WhatsApp message each; Gopal has no phone, so he is counted as left out
  await typeSay('remind everyone who owes');
  const remind = await evalJs(`({ answer: document.querySelector('#draft .answer')?.textContent ?? '', links: [...document.querySelectorAll('#draft .remind-list a.wa')].map(a => a.href) })`);
  ok(remind.answer.includes('no phone number') && remind.links.every((h) => h.startsWith('https://wa.me/')), 'reminders say who was left out for want of a phone', JSON.stringify(remind));
  await evalJs(`document.querySelector('#draft [data-action="close"]')?.click()`);
  ok(!errorsSince(n).length, 'the counter in a kirana shop: no page errors', JSON.stringify(errorsSince(n)).slice(0, 400));

  // 4. A shop that does not measure has no measurement column, and its own examples
  await open(`${BASE}/?lang=en#customers`);
  const heads = await evalJs(`[...document.querySelectorAll('#customers-table th')].map(h => h.className)`);
  ok(heads.length >= 3 && !heads.includes('meas'), 'no measurement column in a kirana shop', JSON.stringify(heads));

  // 5. Settings names the shop; signing out closes it; signing in opens it again
  await open(`${BASE}/?lang=en#settings`);
  const row = await evalJs(`({ hidden: document.querySelector('#shop-row').hidden, title: document.querySelector('#shop-title').textContent,
    desc: document.querySelector('#shop-desc').textContent, btn: document.querySelector('#signout-btn').textContent })`);
  ok(!row.hidden && row.title === 'Sri Lakshmi Stores' && row.desc.includes('98765 00011') && row.btn.trim(), 'Settings shows the shop and Sign out', JSON.stringify(row));
  await evalJs(`document.querySelector('#signout-btn').click()`);
  await sleep(1500);
  ok((await evalJs('location.pathname')) === '/' && (await evalJs('!!document.querySelector(".w-hero")')), 'signing out leads to the front door');
  ok((await evalJs(`fetch('/api/state').then(r => r.status)`)) === 401, 'and the shop is closed again');
  // Accessibility: the window has its own title; a box left empty is named before anything is sent, marked and tied to the message
  await open(`${BASE}/signin`);
  ok((await evalJs('document.title')) === 'Sign in · VyapariHelp', 'the sign-in window has its own title', await evalJs('document.title'));
  const emptyIn = async (phone) => {
    await evalJs(`(() => { const f = document.querySelector('#signin-form').elements; f.phone.value = '${phone}'; f.pin.value = ''; document.querySelector('#signin-form').requestSubmit(); })()`);
    await sleep(300);
    return evalJs(`(() => { const f = document.querySelector('#signin-form').elements; return { error: document.querySelector('#signin-error').textContent, phone: f.phone.getAttribute('aria-invalid'), pin: f.pin.getAttribute('aria-invalid'),
      described: [f.phone, f.pin].filter((x) => x.getAttribute('aria-describedby') === 'signin-error').map((x) => x.name).join(), focus: document.activeElement?.name }; })()`);
  };
  const noNumber = await emptyIn('');
  ok(noNumber.error === 'Enter a 10-digit mobile number.' && noNumber.phone === 'true' && noNumber.pin === null && noNumber.described === 'phone' && noNumber.focus === 'phone', 'sign-in: an empty number is named, marked and focused', JSON.stringify(noNumber));
  const noPin = await emptyIn('9876500011');
  ok(noPin.error === 'Enter your PIN.' && noPin.pin === 'true' && noPin.phone === null && noPin.described === 'pin' && noPin.focus === 'pin', 'sign-in: an empty PIN is named, marked and focused', JSON.stringify(noPin));
  await fill('#signin-form', { phone: '9876500011', pin: '0000' });
  await sleep(700);
  ok((await evalJs(`document.querySelector('#signin-error').textContent.trim().length`)) > 3, 'a wrong PIN is explained');
  ok(await evalJs(`['phone', 'pin'].every((k) => document.querySelector('#signin-form').elements[k].getAttribute('aria-invalid') === 'true' && document.querySelector('#signin-form').elements[k].getAttribute('aria-describedby') === 'signin-error')`), 'a wrong number or PIN marks both boxes, tied to the message');
  await fill('#signin-form', { phone: '9876500011', pin: '4321' });
  await sleep(2500);
  ok((await evalJs('location.pathname')) === '/', 'the right PIN opens the shop again');
  ok((await evalJs(`document.querySelector('#shop-name').textContent`)) === 'Sri Lakshmi Stores', 'and it is the same shop');

  // 6. A second owner, in another kind of shop, sees none of the first shop's customers
  await evalJs(`fetch('/api/session', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: '{}' }).then(r => r.status)`);
  await open(`${BASE}/businesses`);
  await evalJs(`document.querySelector('.w-card[data-business="mechanic"]').click()`);
  ok(!(await evalJs(`document.querySelector('#signup-form').elements.demo.checked`)), 'the sample is unticked again for the next sign-up');
  await fill('#signup-form', { shopName: 'Ravi Bike Works', phone: '9876500022', pin: '8765' });
  await sleep(2500);
  const other = await evalJs(`fetch('/api/state').then(r => r.json())`);
  ok(other.business?.key === 'mechanic' && other.shop?.name === 'Ravi Bike Works', 'a second owner gets their own shop', JSON.stringify(other.shop));
  ok(other.orders.length === 0 && other.customers.length === 0, 'which starts empty, with none of the first shop in it', `${other.orders.length} orders`);
  ok(other.services.length > 5, 'and has its own price list');

  // 6b. The owner's own item at the owner's own price: typed on the price list, or said at the counter
  n = await open(`${BASE}/?lang=en#prices`);
  const itemForm = await evalJs(`({ shown: !document.querySelector('#tab-prices').hidden && document.querySelector('#add-item-form').offsetHeight > 0,
    title: document.querySelector('#add-item-title').textContent, labels: [...document.querySelectorAll('#add-item-form .field > span')].map(e => e.textContent).join('|'),
    btn: document.querySelector('#add-item-btn').textContent.trim(), hint: document.querySelector('#add-item-hint').textContent })`);
  ok(itemForm.shown && itemForm.title === 'Add your own item' && itemForm.labels === 'Item or work|Price (₹)' && itemForm.btn === 'Add', 'the price list has an Add your own item form', JSON.stringify(itemForm));
  ok(/tap the mic/i.test(itemForm.hint), 'which says it can be spoken too', itemForm.hint);
  await evalJs(`(() => { document.querySelector('#add-item-name').value = 'Chain cleaning'; document.querySelector('#add-item-price').value = '150';
    document.querySelector('#add-item-form').requestSubmit(); })()`);
  await sleep(900);
  let rates = await evalJs(`({ group: document.querySelector('#prices-table .rate-group h2')?.textContent,
    first: document.querySelector('#prices-table .rate-group .rate')?.textContent.replace(/\\s+/g, ' ').trim(),
    bar: document.querySelector('#prices-table .rate-bar')?.textContent.replace(/\\s+/g, ' ').trim(), boxes: document.querySelectorAll('#prices-table input[type=checkbox]').length,
    cleared: document.querySelector('#add-item-name').value === '' && document.querySelector('#add-item-price').value === '',
    toast: document.querySelector('.toast')?.textContent ?? '' })`);
  ok(rates.group === 'Your own items' && rates.first?.includes('Chain cleaning') && rates.first?.includes('150'), 'the new item is on the list, under Your own items', JSON.stringify(rates));
  ok(rates.bar?.includes('Press and hold') && rates.bar?.endsWith('Select') && rates.boxes === 0, 'the list says how to select items, and shows no boxes until then', JSON.stringify(rates));
  ok(rates.cleared, 'and the form is ready for the next one');
  ok(!errorsSince(n).length, 'adding an item: no page errors', JSON.stringify(errorsSince(n)).slice(0, 400));

  // Said at the counter: a card with the name and the price, what was said first, then saved
  n = await open(`${BASE}/?lang=en&say=${encodeURIComponent('Add item engine wash 250')}`);
  const itemCard = await evalJs(`({ shown: !document.querySelector('#draft').hidden, title: document.querySelector('#draft h2')?.textContent,
    name: document.querySelector('#draft [data-k="itemName"]')?.value, price: document.querySelector('#draft [data-k="price"]')?.value,
    story: document.querySelector('#draft .story')?.textContent ?? '', sum: document.querySelector('#draft .draft-sum')?.textContent ?? '',
    save: !!document.querySelector('#draft button[type=submit]') })`);
  ok(itemCard.shown && itemCard.title === 'New item' && itemCard.name === 'Engine wash' && itemCard.price === '250' && itemCard.save, 'a spoken "add item" opens a New item card', JSON.stringify(itemCard));
  ok(itemCard.story.includes('Add item engine wash 250') && itemCard.story.includes('Engine wash') && itemCard.sum.includes('250'), 'with what was said, and what was understood', JSON.stringify(itemCard));
  await evalJs(`document.querySelector('#draft button[type=submit]').click()`);
  await sleep(900);
  let shopNow = await evalJs(`fetch('/api/state').then(r => r.json())`);
  ok(shopNow.services.filter((x) => x.key.startsWith('own_')).map((x) => `${x.name_en} ${x.price}`).join('|') === 'Chain cleaning 150|Engine wash 250', 'and saving it puts it on the price list',
    JSON.stringify(shopNow.services.filter((x) => x.key.startsWith('own_'))));
  ok((await evalJs(`document.querySelector('#draft .saved .answer')?.textContent ?? ''`)).includes('Engine wash'), 'the answer names the item');
  ok(!errorsSince(n).length, 'the spoken item: no page errors', JSON.stringify(errorsSince(n)).slice(0, 400));

  // The new item is then heard in an order like any other
  n = await open(`${BASE}/?lang=en&say=${encodeURIComponent('Suresh two chain cleaning and one engine wash')}`);
  ok((await evalJs(`document.querySelector('#draft .draft-sum')?.textContent ?? ''`)).includes('550'), 'an order with the new items adds up at the owner\'s prices',
    await evalJs(`document.querySelector('#draft .draft-sum')?.textContent ?? ''`));
  await evalJs(`document.querySelector('#draft button[type=submit]').click()`);
  await sleep(900);
  shopNow = await evalJs(`fetch('/api/state').then(r => r.json())`);
  ok(shopNow.orders.length === 1 && shopNow.orders[0].total === 550, 'and is saved', JSON.stringify(shopNow.orders.map((o) => o.total)));
  ok(!errorsSince(n).length, 'the order with own items: no page errors', JSON.stringify(errorsSince(n)).slice(0, 400));

  // In another language the item keeps the owner's name for it; an unused item can be taken off
  n = await open(`${BASE}/?lang=te#prices`);
  await evalJs(`(() => { document.querySelector('#add-item-name').value = 'Seat cover'; document.querySelector('#add-item-price').value = '300';
    document.querySelector('#add-item-form').requestSubmit(); })()`);
  await sleep(900);
  rates = await evalJs(`({ group: document.querySelector('#prices-table .rate-group h2')?.textContent,
    names: [...document.querySelectorAll('#prices-table .rate-group:first-of-type .rate-name')].map(e => e.textContent).join('|'),
    title: document.querySelector('#add-item-title').textContent })`);
  ok(rates.group === 'మీ సొంత ఐటమ్స్' && rates.names === 'Chain cleaning|Engine wash|Seat cover' && rates.title === 'మీ సొంత ఐటమ్ చేర్చండి', 'the Telugu price list keeps the owner\'s names', JSON.stringify(rates));
  ok(!errorsSince(n).length, 'the Telugu price list: no page errors', JSON.stringify(errorsSince(n)).slice(0, 400));

  // Press and hold an item to start selecting; tick more, or all; delete the selected ones together
  n = await open(`${BASE}/?lang=en#prices`);
  const rowBox = (name) => evalJs(`(() => { const li = [...document.querySelectorAll('#prices-table .rate[data-row]')].find(l => l.querySelector('.rate-name').textContent === ${JSON.stringify(name)});
    const r = li.getBoundingClientRect(); li.scrollIntoView({ block: 'center' }); const q = li.getBoundingClientRect(); return { x: q.left + 40, y: q.top + q.height / 2 }; })()`);
  const pickState = () => evalJs(`({ picking: !!document.querySelector('#prices-table .rate-bar.picking'), count: document.querySelector('.rate-bar-count')?.textContent ?? '',
    on: [...document.querySelectorAll('#prices-table .rate.pick.on .rate-name')].map(e => e.textContent).join('|'), boxes: document.querySelectorAll('#prices-table input[type=checkbox]').length,
    rows: document.querySelectorAll('#prices-table .rate[data-row]').length, del: document.querySelector('[data-pick-delete]')?.textContent ?? '', delOff: document.querySelector('[data-pick-delete]')?.disabled,
    all: document.querySelector('[data-pick-all]')?.textContent ?? '', pencils: document.querySelectorAll('#prices-table [data-price-of]').length })`);
  let at = await rowBox('Seat cover');
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', clickCount: 1 }, s);
  await sleep(200);
  ok(!(await pickState()).picking, 'a short press does not start selecting');
  await sleep(600);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', clickCount: 1 }, s);
  await sleep(200);
  let pk = await pickState();
  ok(pk.picking && pk.on === 'Seat cover' && pk.count === '1 selected' && pk.boxes === pk.rows && pk.pencils === 0, 'press and hold selects that item and shows a box on every row', JSON.stringify(pk));
  ok(pk.del === 'Delete (1)' && pk.delOff === false && pk.all === 'Select all', 'with Select all, Delete and Cancel', JSON.stringify(pk));
  at = await rowBox('Engine wash');
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', clickCount: 1 }, s);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', clickCount: 1 }, s);
  await sleep(200);
  pk = await pickState();
  ok(pk.on === 'Engine wash|Seat cover' && pk.del === 'Delete (2)', 'a tap adds another item to the selection', JSON.stringify(pk));
  await evalJs(`document.querySelector('#prices-table .rate.pick.on input').click()`);
  await sleep(200);
  ok((await pickState()).on === 'Seat cover', 'a tap on its box takes it out again');
  await evalJs(`document.querySelector('[data-pick-all]').click()`);
  pk = await pickState();
  ok(pk.count === `${pk.rows} selected` && pk.all === 'Select none', 'Select all selects every item', JSON.stringify(pk));
  await evalJs(`document.querySelector('[data-pick-all]').click()`);
  pk = await pickState();
  ok(pk.count === '0 selected' && pk.delOff === true, 'Select none clears it, and nothing can be deleted', JSON.stringify(pk));
  await evalJs(`document.querySelector('[data-pick-cancel]').click()`);
  pk = await pickState();
  ok(!pk.picking && pk.boxes === 0 && pk.pencils === pk.rows, 'Cancel goes back to the plain list', JSON.stringify(pk));
  // The Select button does the same as a long press; delete an unused own item, a used one and a ready-made one
  const readyName = await evalJs(`document.querySelector('#prices-table .rate-group:nth-of-type(2) .rate-name').textContent`);
  await evalJs(`document.querySelector('[data-pick-start]').click()`);
  for (const name of ['Seat cover', 'Chain cleaning', readyName]) {
    await evalJs(`[...document.querySelectorAll('#prices-table .rate.pick')].find(l => l.querySelector('.rate-name').textContent === ${JSON.stringify(name)}).click()`);
  }
  ok((await pickState()).del === 'Delete (3)', 'three items selected after tapping Select', JSON.stringify(await pickState()));
  await evalJs(`document.querySelector('[data-pick-delete]').click()`);
  await sleep(900);
  const afterDel = await evalJs(`({ picking: !!document.querySelector('#prices-table .rate-bar.picking'),
    own: [...document.querySelectorAll('#prices-table .rate-group:first-of-type .rate-name')].map(e => e.textContent).join('|'),
    gone: [...document.querySelectorAll('#prices-table .rate-gone .rate-name')].map(e => e.textContent).join('|'),
    live: [...document.querySelectorAll('#prices-table .rate[data-row] .rate-name')].map(e => e.textContent), toast: document.querySelector('.toast')?.textContent ?? '' })`);
  ok(!afterDel.picking && afterDel.own === 'Engine wash' && !afterDel.live.includes(readyName), 'Delete takes all three off the list', JSON.stringify(afterDel).slice(0, 400));
  ok(afterDel.gone === `${readyName}|Chain cleaning` || afterDel.gone === `Chain cleaning|${readyName}`, 'the used and the ready-made item wait under Removed items; the unused own item is gone', afterDel.gone);
  ok(afterDel.toast.includes('3 items removed'), 'and it says so', afterDel.toast);
  shopNow = await evalJs(`fetch('/api/state').then(r => r.json())`);
  ok(shopNow.orders[0].total === 550 && shopNow.orders[0].items.length === 2, 'the old order still has its lines', JSON.stringify(shopNow.orders[0].items));
  await evalJs(`[...document.querySelectorAll('#prices-table .rate-gone .rate')].find(l => l.textContent.includes('Chain cleaning')).querySelector('[data-restore-item]').click()`);
  await sleep(900);
  ok((await evalJs(`[...document.querySelectorAll('#prices-table .rate-group:first-of-type .rate-name')].map(e => e.textContent).join('|')`)) === 'Chain cleaning|Engine wash', 'Put back returns an item to the list');
  ok(!errorsSince(n).length, 'selecting and deleting: no page errors', JSON.stringify(errorsSince(n)).slice(0, 400));

  // 6c. A photographed price list: the photo goes out once, shrunk; what was read comes back to be
  // checked; a save adds the new item in the written language and turns the known one into a price change
  n = await open(`${BASE}/?lang=en#prices`);
  ok(!(await evalJs(`document.querySelector('#photo-item-btn').hidden`))
    && (await evalJs(`document.querySelector('#photo-item-btn').textContent`)).includes('Add from a photo'), 'the price list offers Add from a photo when the reader is set');
  geminiSeen.length = 0;
  await evalJs(`(async () => { const c = document.createElement('canvas'); c.width = 40; c.height = 20;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 40, 20); x.fillStyle = '#000'; x.fillText('60', 4, 12);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'prices.png', { type: 'image/png' }));
    const input = document.querySelector('#photo-item-file'); input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(1800);
  const photoRead = await evalJs(`({ open: document.querySelector('#photo-items').open, title: document.querySelector('#photo-items-title').textContent,
    rows: [...document.querySelectorAll('#photo-items-rows .photo-row')].map(r => [r.querySelector('[data-pp-name]').value,
      r.querySelector('[data-pp-price]').value, r.querySelector('.photo-tag')?.textContent ?? ''].join(' ~ ')) })`);
  ok(geminiSeen.length === 1 && geminiSeen[0].mime === 'image/jpeg', 'the photo goes to the reader once, shrunk to a JPEG', JSON.stringify(geminiSeen));
  ok(photoRead.open && photoRead.title === 'Check what was read', 'what was read opens to be checked, nothing saved yet', JSON.stringify(photoRead).slice(0, 300));
  ok(JSON.stringify(photoRead.rows) === JSON.stringify(['సీటు కవరు ~ 300 ~ ', 'Chain cleaning ~ 180 ~ on the list as Chain cleaning, ₹150 now']),
    'a new item in Telugu as written, and a known one marked with its price today', JSON.stringify(photoRead.rows));
  await evalJs(`document.querySelector('#photo-items-save').click()`);
  await sleep(1800);
  shopNow = await evalJs(`fetch('/api/state').then(r => r.json())`);
  const ownNow = shopNow.services.filter((x) => x.key.startsWith('own_')).map((x) => `${x.name_en} ${x.price}`).sort().join('|');
  ok(ownNow === 'Chain cleaning 180|Engine wash 250|Seat cover 300', 'saving adds the new item and changes the known price', ownNow);
  const seat = shopNow.services.find((x) => x.name_en === 'Seat cover');
  ok(seat?.name_te === 'సీటు కవరు' && seat?.name_hi === 'सीट कवर', 'the new item keeps its written Telugu name, with the other languages behind it', JSON.stringify(seat).slice(0, 300));
  ok(!(await evalJs(`document.querySelector('#photo-items').open`)), 'the check sheet closes');
  ok((await evalJs(`document.querySelector('.toast')?.textContent ?? ''`)).includes('1 added, 1 prices changed'), 'and says what was done');
  ok(!errorsSince(n).length, 'the photographed price list: no page errors', JSON.stringify(errorsSince(n)).slice(0, 400));

  // 6d. What a mechanic notes on a job: said with it, shown in its own boxes on the card, and kept on the order
  n = await open(`${BASE}/?lang=en&say=${encodeURIComponent('Kiran puncture bike number AP 09 AB 1234 urgent')}`);
  const noted = () => evalJs(`(() => { const d = document.querySelector('#draft'); return {
    boxes: [...d.querySelectorAll('.details-box input')].map(i => i.dataset.k.replace('detail_', '') + '=' + i.value).join(' | '),
    labels: [...d.querySelectorAll('.details-box .field > span')].map(e => e.textContent).join(' | '),
    ticks: [...d.querySelectorAll('.details-box [data-action="tick-detail"]')].map(b => b.dataset.key + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(' '),
    items: [...d.querySelectorAll('table.items tr[data-row]')].map(r => r.querySelector('[data-k=serviceId]').selectedOptions[0].textContent.split(' — ')[0] + ' ' + r.querySelector('[data-k=qty]').value).join(),
    name: d.querySelector('[data-k="newName"]')?.value ?? '' }; })()`);
  let det = await noted();
  ok(det.name === 'Kiran' && det.items === 'Puncture 1', 'the job is read without the number plate in it', JSON.stringify(det));
  ok(det.boxes === 'vehicle=AP 09 AB 1234 | model= | km= | problem=' && det.ticks === 'urgent*', 'the number plate and the "urgent" that were said are in their own boxes', JSON.stringify(det));
  ok(det.labels === 'Vehicle number | Vehicle | Km reading | Problem', 'each box says what it is for', det.labels);
  await evalJs(`(() => { const i = document.querySelector('#draft [data-k="detail_problem"]'); i.value = 'rear brake weak';
    i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector('#draft [data-action="tick-detail"][data-key="urgent"]').click(); })()`);
  await sleep(300);
  det = await noted();
  ok(det.ticks === 'urgent' && det.boxes === 'vehicle=AP 09 AB 1234 | model= | km= | problem=rear brake weak', 'a box can be typed in, and a tick taken off with a tap', JSON.stringify(det));
  await evalJs(`document.querySelector('#draft button[type=submit]').click()`);
  await sleep(900);
  shopNow = await evalJs(`fetch('/api/state').then(r => r.json())`);
  const job = shopNow.orders.find((o) => o.customer === 'Kiran');
  const jobSheet = (job?.sheet ?? []).map((r) => (r.isNote ? `[${r.label}]` : `${r.label} = ${r.value}`)).join(' | ');
  ok(job?.total === 100 && jobSheet === 'Vehicle number = AP 09 AB 1234 | Problem = rear brake weak', 'the order keeps what was noted, and nothing that was taken off', JSON.stringify([job?.total, jobSheet]));
  // In Telugu the boxes are worded in Telugu, and a Telugu sentence fills them
  await open(`${BASE}/?lang=te&say=${encodeURIComponent('రవి బైక్ TS 08 EF 4321 కి puncture')}`);
  det = await noted();
  ok(det.boxes.startsWith('vehicle=TS 08 EF 4321') && det.labels.startsWith('బండి నంబర్') && det.items.endsWith(' 1'), 'the same in Telugu', JSON.stringify(det));
  await typeSay('వద్దు');
  ok(await evalJs(`document.querySelector('#draft').hidden`), 'and a Telugu "no" closes the card');
  ok(!errorsSince(n).length, 'what a mechanic notes: no page errors', JSON.stringify(errorsSince(n)).slice(0, 400));

  // 6e. An order with no sentence at all: the same card, opened blank and filled by hand
  n = await open(`${BASE}/?lang=en#counter`);
  const newBtn = await evalJs(`({ label: document.querySelector('.type-open-label').textContent,
    size: document.querySelector('#new-order-btn').getBoundingClientRect().height,
    besideMic: Math.abs(document.querySelector('#new-order-btn').getBoundingClientRect().top - document.querySelector('#mic').getBoundingClientRect().top) < 60 })`);
  ok(newBtn.label === 'Fill by typing' && newBtn.size >= 80 && newBtn.besideMic, 'a big Fill by typing button sits beside the mic', JSON.stringify(newBtn));
  await evalJs(`document.querySelector('#new-order-btn').click()`);
  await sleep(400);
  card = await cardNow();
  ok(card.open && !card.saved && (await evalJs(`document.querySelector('#draft h2').textContent`)).trim().length > 2, 'a tap opens a blank order card', JSON.stringify(card).slice(0, 200));
  ok(await evalJs(`document.querySelector('.way-type').offsetHeight === 0`), 'and the button steps back while the card is open');
  ok((await evalJs(`!!document.querySelector('#draft .story')`)) === false, 'with no voice story, since nothing was said');
  ok(await evalJs(`!!document.querySelector('#draft .steps-strip')`), 'the four steps guide a hand-filled card too');
  ok(await evalJs(`document.querySelector('#draft [data-k="newName"]') === document.activeElement`), 'and the cursor waits in the name box');
  const handSid = Number(await evalJs(`document.querySelector('#draft [data-k="serviceId"]').value`));
  await evalJs(`(() => { document.querySelector('#draft [data-k="newName"]').value = 'Manual Mani';
    document.querySelector('#draft [data-k="qty"]').value = '2'; })()`);
  await evalJs(`document.querySelector('#draft button[type=submit]').click()`);
  await sleep(900);
  shopNow = await shopState();
  const mani = shopNow.orders.find((o) => o.customer === 'Manual Mani');
  const handPrice = shopNow.services.find((s) => s.id === handSid)?.price ?? 0;
  ok(mani && mani.total === 2 * handPrice && mani.items.length === 1, 'filled by hand, it saves like any order', JSON.stringify(mani ?? shopNow.orders.length).slice(0, 200));
  // The Orders page has the same door, in the shop's language
  await open(`${BASE}/?lang=te#orders`);
  ok((await evalJs(`document.querySelector('#orders-new span[data-t]').textContent`)).trim().length > 2, 'Orders offers it too, worded in Telugu');
  await evalJs(`document.querySelector('#orders-new').click()`);
  await sleep(400);
  ok(await evalJs(`!document.querySelector('#draft').hidden && !!document.querySelector('#draft [data-k="newName"]')`), 'and it opens the blank card at the Counter');
  await evalJs(`document.querySelector('#draft [data-action="close"]').click()`);
  await sleep(300);
  ok(!errorsSince(n).length, 'an order by hand: no page errors', JSON.stringify(errorsSince(n)).slice(0, 400));

  // 7. The same owner adds a second business from inside the app, and moves between the two
  n = await open(`${BASE}/?lang=en`);
  ok(await evalJs(`!document.querySelector('#side-account').hidden && getComputedStyle(document.querySelector('#side-account')).display !== 'none'`), 'the sidebar shows the account on every page');
  ok((await evalJs(`[...document.querySelectorAll('#side-account button')].map(b => b.textContent.trim()).join('|')`)) === 'My businesses|Sign out', 'with My businesses and Sign out');
  await evalJs(`document.querySelector('#side-account [data-shops-open]').click()`);
  await sleep(700);
  let listed = await evalJs(`({ open: document.querySelector('#shops-dialog').open, lede: document.querySelector('#shops-lede').textContent,
    rows: [...document.querySelectorAll('#shops-list [data-shop]')].map(b => [b.querySelector('strong').textContent, b.getAttribute('aria-current')]) })`);
  ok(listed.open && listed.lede.includes('98765 00022') && JSON.stringify(listed.rows) === JSON.stringify([['Ravi Bike Works', 'true']]), 'My businesses lists the shop under the mobile number', JSON.stringify(listed));
  await evalJs(`document.querySelector('#shops-add').click()`);
  await sleep(1500);
  ok((await evalJs('location.pathname + location.search')) === '/businesses', 'Add a business (/add-business) leads to the businesses page');
  const adding = await evalJs(`({ title: document.querySelector('#pick-title').textContent, signin: document.querySelector('#signin-section').hidden,
    sub: document.querySelector('#pick-sub').textContent })`);
  ok(adding.title === 'Add another business' && adding.signin && adding.sub.includes('98765 00022'), 'which now offers to add one under the same number', JSON.stringify(adding));
  await evalJs(`document.querySelector('.w-card[data-business="salon"]').click()`);
  const form = await evalJs(`(() => { const f = document.querySelector('#signup-form').elements; return { open: document.querySelector('#signup').open,
    phoneHidden: f.phone.closest('label').hidden, pinHidden: f.pin.closest('label').hidden, button: document.querySelector('#signup-form button[type=submit]').textContent }; })()`);
  ok(form.open && form.phoneHidden && form.pinHidden && form.button === 'Add this business', 'the form asks only for the new shop, not the number or PIN again', JSON.stringify(form));
  await fill('#signup-form', { shopName: 'Ravi Bike Works' });
  await sleep(700);
  ok((await evalJs(`document.querySelector('#signup-error').textContent.trim().length`)) > 3 && (await evalJs('location.pathname')) === '/businesses', 'a name already used is explained');
  await fill('#signup-form', { shopName: 'Ravi Hair Studio' });
  await sleep(2500);
  let now = await evalJs(`fetch('/api/state').then(r => r.json())`);
  ok((await evalJs('location.pathname')) === '/' && now.business?.key === 'salon' && now.shop?.name === 'Ravi Hair Studio', 'the new business opens', JSON.stringify(now.shop));
  ok(now.orders.length === 0 && now.customers.length === 0 && now.services.length > 5, 'empty, with its price list, as the sample was left unticked', `${now.orders.length} orders`);
  ok((await evalJs(`document.querySelector('#shop-name').textContent`)) === 'Ravi Hair Studio', 'and is named on the page');
  ok(!errorsSince(n).length, 'no page errors while adding a business', JSON.stringify(errorsSince(n)).slice(0, 400));

  // A card left unsaved in one business must not appear in the other
  await open(`${BASE}/?lang=en&say=${encodeURIComponent('Lakshmi one haircut')}`);
  ok(await evalJs(`!document.querySelector('#draft').hidden`), 'a card is open in the salon');
  await open(`${BASE}/?lang=en#settings`);
  await evalJs(`document.querySelector('#shops-btn').click()`);
  await sleep(700);
  listed = await evalJs(`[...document.querySelectorAll('#shops-list [data-shop]')].map(b => [b.querySelector('strong').textContent, b.querySelector('small').textContent, b.getAttribute('aria-current')])`);
  ok(JSON.stringify(listed) === JSON.stringify([['Ravi Bike Works', 'Bike mechanic', 'false'], ['Ravi Hair Studio', 'Salon / barber', 'true']]), 'both businesses are listed, the open one marked', JSON.stringify(listed));
  await evalJs(`document.querySelector('#shops-list [data-shop][aria-current="false"]').click()`);
  await sleep(2500);
  now = await evalJs(`fetch('/api/state').then(r => r.json())`);
  ok(now.business?.key === 'mechanic' && (await evalJs(`document.querySelector('#shop-name').textContent`)) === 'Ravi Bike Works', 'a tap opens the other business', JSON.stringify(now.shop));
  ok(await evalJs(`document.querySelector('#draft').hidden && sessionStorage.getItem('draft') === null`), 'and the salon card did not follow');

  // 8. Sign out from the sidebar; signing in again returns to the business used last, with the other one tap away
  await evalJs(`document.querySelector('#side-account [data-signout]').click()`);
  await sleep(1500);
  ok((await evalJs('location.pathname')) === '/' && (await evalJs('!!document.querySelector(".w-hero")')) && (await evalJs(`fetch('/api/state').then(r => r.status)`)) === 401, 'Sign out in the sidebar closes the shop');
  await fill('#signin-form', { phone: '9876500022', pin: '8765' });
  await sleep(2500);
  ok((await evalJs(`fetch('/api/state').then(r => r.json()).then(s => s.business.key)`)) === 'mechanic', 'signing in returns to the business used last');
  await open(`${BASE}/add-business`);
  ok((await evalJs('location.pathname')) === '/businesses' && (await evalJs(`document.querySelector('#pick-title').textContent`)) === 'Add another business', "an owner's /add-business still opens the businesses, to add one");
  const chips = await evalJs(`[...document.querySelectorAll('#continue-shops [data-open-shop]')].map(b => b.textContent.trim())`);
  ok(chips.length === 1 && chips[0].includes('Ravi Hair Studio'), 'the front door offers the other business', JSON.stringify(chips));
  await evalJs(`document.querySelector('#continue-shops [data-open-shop]').click()`);
  await sleep(2500);
  ok((await evalJs('location.pathname')) === '/' && (await evalJs(`fetch('/api/state').then(r => r.json()).then(s => s.business.key)`)) === 'salon', 'and a tap opens it');

  // 9. At a petrol bunk things are asked for by money: "petrol 500" is 500 rupees of petrol
  ok((await evalJs(`fetch('/api/shops', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ shopName: 'Ravi Fuels', business: 'petrol', demo: false }) }).then(r => r.status)`)) === 200,
    'the owner adds a petrol bunk');
  n = await open(`${BASE}/?lang=en&say=${encodeURIComponent('petrol 500')}`);
  card = await cardNow();
  ok(card.open && card.rows.join() === 'Petrol (litre) 4.762 litre ₹500' && card.total === '₹500' && card.paid === '500', '"petrol 500" is 500 rupees of petrol, in litres to the millilitre', JSON.stringify(card));
  ok(card.pills.split(' | ').length === 4 && card.pills.includes('₹500*') && card.pills.startsWith('₹100 | ₹200'), 'and the amounts on offer are in rupees, the one said lit', card.pills);
  await evalJs(`[...document.querySelectorAll('#draft tr.qty-quick .pill')].find(b => b.textContent === '₹200').click()`);
  await sleep(300);
  card = await cardNow();
  ok(card.rows.join() === 'Petrol (litre) 1.905 litre ₹200' && card.total === '₹200' && card.paid === '200' && card.pills.includes('₹200*'), 'a tap on ₹200 makes it 200 rupees of petrol', JSON.stringify(card));
  await typeSay('yes, save it');
  const fuel = (await shopState()).orders;
  ok(fuel.length === 1 && fuel[0].total === 200 && fuel[0].paid === 200 && fuel[0].items[0].qty === 1.905 && fuel[0].status === 'delivered', 'and a spoken yes saves the sale, paid and handed over', JSON.stringify(fuel).slice(0, 300));
  // A sale by hand: the blank card opens as a walk-in sale, paid in full, the money following the lines
  await evalJs(`document.querySelector('#new-order-btn').click()`);
  await sleep(400);
  const pickedWho = await evalJs(`document.querySelector('#draft [data-k="customer"]').selectedOptions[0].textContent`);
  card = await cardNow();
  ok(card.open && pickedWho.startsWith('Walk-in') && card.paid !== '0' && card.total === '₹' + card.paid, 'the blank card is a walk-in sale, paid in full', `${pickedWho} | ${JSON.stringify(card).slice(0, 200)}`);
  await evalJs(`(() => { const q = document.querySelector('#draft [data-k="qty"]'); q.value = '2'; q.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(300);
  card = await cardNow();
  ok(card.paid !== '0' && card.total === '₹' + card.paid, 'the money follows the lines, still paid in full', JSON.stringify(card).slice(0, 200));
  sold = (await shopState()).orders.length;
  await typeSay('yes, save it');
  const handSale = (await shopState()).orders.find((o) => o.customer === 'Walk-in');
  ok((await shopState()).orders.length === sold + 1 && handSale?.status === 'delivered' && handSale?.paid === handSale?.total, 'a typed yes saves the hand-opened sale, sold and paid', JSON.stringify(handSale ?? '').slice(0, 200));
  ok(!errorsSince(n).length, 'the petrol bunk: no page errors', JSON.stringify(errorsSince(n)).slice(0, 400));

  // On a phone the account is under More
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, s);
  await open(`${BASE}/?lang=en`);
  await evalJs(`document.querySelector('#more-btn').click()`);
  const more = await evalJs(`({ shops: !document.querySelector('#more-shops').hidden, out: !document.querySelector('#more-signout').hidden,
    side: getComputedStyle(document.querySelector('#side-account')).display, wide: document.documentElement.scrollWidth <= window.innerWidth })`);
  ok(more.shops && more.out && more.side === 'none' && more.wide, 'on a phone, My businesses and Sign out are under More', JSON.stringify(more));
  await evalJs(`document.querySelector('#more-signout').click()`);
  await sleep(1500);
  ok((await evalJs('location.pathname')) === '/' && (await evalJs('!!document.querySelector(".w-hero")')), 'and Sign out there works too');

  // Try a demo shop: every kind of shop has one. The hero's button (and the bar's, the phone menu's, the foot of home's)
  // opens the chooser of all fifteen, the kirana store first; one tap opens that kind's demo, with its own price list and
  // sample orders; inside a demo, "Try another kind of shop" opens the same chooser.
  const kinds = (await (await fetch(`${BASE}/api/businesses`)).json()).businesses;
  const chooser = () => evalJs(`({ open: document.querySelector('#demo-dlg').open, items: [...document.querySelectorAll('#demo-list [data-demo]')].map(b => b.dataset.demo),
    names: [...document.querySelectorAll('#demo-list [data-demo]')].map(b => b.textContent.trim()), icons: [...document.querySelectorAll('#demo-list [data-demo]')].every(b => b.querySelector('.w-icon svg')),
    focus: document.activeElement?.dataset?.demo ?? null, sheet: document.querySelector('#sheet').hidden, wide: document.documentElement.scrollWidth <= window.innerWidth,
    fits: (() => { const r = document.querySelector('#demo-dlg').getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth; })() })`);
  const inDemo = async (kind) => {
    for (let i = 0; i < 60 && !(await evalJs(`location.pathname === '/' && !!document.querySelector('#tab-home') && !document.querySelector('#sample-note').hidden`)); i++) await sleep(250);
    const st = await shopState();
    const own = kinds.find((b) => b.key === kind).sample.en.map((x) => x.name);
    return { business: st.business?.key, demo: st.shop?.demo, sample: st.sample, items: st.services.filter((x) => !x.hidden).map((x) => x.name_en), orders: st.orders.length, customers: st.customers.length,
      ownPrices: own.every((name) => st.services.some((x) => x.name_en.split(' (')[0] === name)), other: await shown('#demo-other') }; // ("Rice", sold by the kg, is "Rice (kg)")
  };
  // On a phone: the menu's Try a demo shop
  await open(`${BASE}/?lang=en`);
  for (let i = 0; i < 40 && !(await evalJs(`document.querySelectorAll('#demo-list [data-demo]').length`)); i++) await sleep(250);
  await evalJs(`document.querySelector('#menu-btn').click()`);
  await evalJs(`document.querySelector('#sheet-demo').click()`);
  let ch = await chooser();
  ok(ch.open && ch.sheet && ch.items.length === 15 && ch.items[0] === 'kirana' && ch.focus === 'kirana' && ch.icons && ch.wide && ch.fits,
    'on a phone, Try a demo shop in the menu opens the chooser: all 15 kinds, the kirana store first and focused, nothing sideways', JSON.stringify(ch));
  ok(JSON.stringify([...ch.items].sort()) === JSON.stringify(kinds.map((b) => b.key).sort()) && ch.names.join() === ch.items.map((k) => kinds.find((b) => b.key === k).name.en).join(),
    'every kind of shop on /api/businesses is in it, by its name', JSON.stringify(ch.names));
  await evalJs(`document.querySelector('[data-lang="hi"]').click()`);
  ch = await chooser();
  ok(ch.open && ch.names.join() === ch.items.map((k) => kinds.find((b) => b.key === k).name.hi).join() && (await evalJs(`document.querySelector('#demo-dlg h2').textContent`)) !== 'Try a demo shop',
    'in the screen\'s language: Hindi names', JSON.stringify(ch.names.slice(0, 3)));
  await evalJs(`document.querySelector('[data-lang="en"]').click()`);
  await pressEscape();
  ok(!(await chooser()).open, 'Escape closes the chooser');
  // On a wide screen: the hero's and the foot of home's buttons open it
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }, s);
  await open(`${BASE}/?lang=en`);
  for (let i = 0; i < 40 && !(await evalJs(`document.querySelectorAll('#demo-list [data-demo]').length`)); i++) await sleep(250);
  await evalJs(`document.querySelector('#end-demo').click()`);
  ch = await chooser();
  ok(ch.open && ch.items.length === 15 && ch.fits, 'the foot of home\'s Try a demo shop opens it too', JSON.stringify(ch));
  await evalJs(`document.querySelector('#demo-close').click()`);
  await evalJs(`document.querySelector('#try-demo').click()`);
  ch = await chooser();
  ok(ch.open && ch.focus === 'kirana', 'and the hero\'s, the kirana store focused', JSON.stringify(ch));
  // One tap: a kirana store's demo, with its own price list and a month of sample orders
  n = events.length;
  await evalJs(`document.querySelector('#demo-list [data-demo="kirana"]').click()`);
  let demo = await inDemo('kirana');
  ok(demo.business === 'kirana' && demo.demo && demo.sample && demo.ownPrices && demo.items.includes('Rice (kg)') && demo.orders >= 20 && demo.customers >= 10,
    'the kirana store tapped opens a kirana demo: its price list, its sample customers and orders', JSON.stringify(demo).slice(0, 300));
  // Inside it: Try another kind of shop, the same chooser
  ok(demo.other && (await evalJs(`document.querySelector('#demo-other').textContent.trim()`)) === 'Try another kind of shop', 'the demo banner offers Try another kind of shop');
  await evalJs(`document.querySelector('#demo-other').click()`);
  for (let i = 0; i < 40 && !(await evalJs(`document.querySelector('#demo-dlg')?.open`)); i++) await sleep(250);
  ch = await chooser();
  ok(ch.open && ch.items.length === 15 && (await evalJs('location.pathname + location.search')) === '/businesses', 'and it opens the chooser of all 15 (the address put back clean)', JSON.stringify(ch));
  await evalJs(`document.querySelector('#demo-list [data-demo="salon"]').click()`);
  demo = await inDemo('salon');
  ok(demo.business === 'salon' && demo.demo && demo.ownPrices && demo.items.includes('Haircut') && !demo.items.includes('Rice (kg)') && demo.orders >= 20,
    'a salon chosen there: a salon demo, with a salon\'s price list and orders', JSON.stringify(demo).slice(0, 300));
  // And a card's own Try its demo, on /businesses, on a phone
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, s);
  await open(`${BASE}/businesses?lang=en`);
  for (let i = 0; i < 40 && !(await evalJs(`document.querySelectorAll('.w-card [data-demo]').length`)); i++) await sleep(250);
  ok((await evalJs(`[...document.querySelectorAll('.w-card [data-demo]')].filter(b => b.getClientRects().length).length`)) === 15, 'on a phone, every card on /businesses has its Try its demo');
  await evalJs(`document.querySelector('.w-card[data-business="mechanic"] [data-demo]').click()`);
  demo = await inDemo('mechanic');
  ok(demo.business === 'mechanic' && demo.demo && demo.ownPrices && demo.items.includes('Puncture') && demo.orders >= 20, 'a card\'s Try its demo opens that kind: a bike mechanic\'s', JSON.stringify(demo).slice(0, 300));
  ok(!errorsSince(n).length, 'the demos: no page errors', JSON.stringify(errorsSince(n)).slice(0, 400));
} catch (e) {
  fail++;
  console.log('FAIL browser run:', e.stack ?? e);
} finally {
  try { ws?.close(); } catch { /* already closed */ }
  chrome.kill(); server.kill(); gemini.close();
  await sleep(700);
  for (const dir of [dataDir, profile]) { try { rmSync(dir, { recursive: true, force: true }); } catch { /* still held by the browser */ } }
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
