// Drives headless Chrome (or Edge) through a partner seller's first day on /suppliers: the sign-up window at
// /suppliers/signup (opened from the page, reached directly, closed with Back), its checks in the seller's
// language, the price list it starts, waiting for approval, VyapariHelp approving them on /admin, and a shop's
// order arriving on their board. At 1300 and 390 wide (and 360, for sideways scrolling), with the phone's
// keyboard up. With SHOTS=<folder> it also saves screenshots, light and dark, English and Telugu.
// Usage: node test/browser-sellers.mjs [appDir] [port]     (DEBUG_PORT=... for a second run at the same time)
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const appDir = process.argv[2] || path.join(import.meta.dirname, '..');
const PORT = Number(process.argv[3] || 3461);
const DEBUG_PORT = Number(process.env.DEBUG_PORT || 9336);
const SHOTS = process.env.SHOTS || '';
const CHROME = [process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].find((p) => p && existsSync(p));
if (!CHROME) { console.log('No Chrome or Edge found: set CHROME_PATH. Skipping the browser test.'); process.exit(0); }
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const BASE = `http://localhost:${PORT}`;
const ADMIN_PASS = 'test admin passphrase'; // made up for the test
const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-sellers-ui-'));
const profile = mkdtempSync(path.join(tmpdir(), 'vyapari-chrome-'));
let pass = 0, fail = 0;
const ok = (c, n, x = '') => { if (c) pass++; else { fail++; console.log(`FAIL ${n} ${x}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
  cwd: appDir, env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, SINGLE_SHOP: '', OWNER_PIN: '', TZ: 'Asia/Kolkata', WHISPER_URL: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '', OLLAMA_URL: '', ADMIN_PIN: ADMIN_PASS },
});
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1300,900',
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
  const evalJs = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, s)).result?.value;
  // Expected along the way: 401 (nobody signed in yet), 400 and 409 (the wrong details tried), 403 (the dashboard before its PIN)
  const errorsSince = (n) => events.slice(n).filter((e) => e.method === 'Runtime.exceptionThrown'
    || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error')
    || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error' && !/\b(401|400|409|403)\b/.test(e.params.entry.text)));
  const size = (width, height = width > 600 ? 900 : 844) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: width > 600 ? 1 : 2, mobile: width <= 600 }, s);
  // The sellers' page says when it has drawn itself (html[data-ready]); other pages are given a moment
  const open = async (url, wait = 1500) => {
    const n = events.length;
    await send('Page.navigate', { url }, s);
    if (!url.includes('/suppliers')) { await sleep(wait); return n; }
    for (let i = 0; i < 100 && !(await evalJs('document.documentElement.dataset.ready === "1"')); i++) await sleep(100);
    await sleep(150);
    return n;
  };
  const prefs = (lang, theme) => evalJs(`localStorage.setItem('lang', '${lang}'); localStorage.setItem('theme', '${theme}')`);
  const until = async (expr, ms = 8000) => { for (let t = 0; t < ms; t += 100) { if (await evalJs(expr)) return true; await sleep(100); } return false; };
  const shot = async (name) => {
    if (!SHOTS) return;
    await sleep(250);
    const { data } = await send('Page.captureScreenshot', { format: 'png' }, s);
    writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
  };
  const noSideways = () => evalJs(`document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('dialog[open] .s-dlg-body, #prices')].every((el) => el.scrollWidth <= el.clientWidth + 1)`);
  const empties = () => evalJs(`[...document.querySelectorAll('[data-s], [data-w]')].filter((e) => !e.textContent.trim()).map((e) => e.dataset.s ?? e.dataset.w)`);
  const tab = async () => {
    for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }, s);
    await sleep(60);
  };
  const focused = () => evalJs(`(() => { const a = document.activeElement; return a ? (a.id || a.getAttribute('href') || a.className) : ''; })()`);
  const links = (sel) => evalJs(`[...document.querySelectorAll('${sel}')].map((a) => [a.textContent.trim(), a.getAttribute('href'), a.getAttribute('aria-current')])`);
  const shopColumn = () => evalJs(`(() => { const c = document.querySelector('.w-footer-col'); return [c.querySelector('h3').textContent.trim(), ...[...c.querySelectorAll('a')].map((a) => a.textContent.trim())]; })()`);
  const fillSignup = (v) => evalJs(`(() => { const f = document.querySelector('#signup-form').elements;
    for (const [k, x] of Object.entries(${JSON.stringify(v)})) { if (k === 'kinds') continue; if (k === 'agree') f.agree.checked = x; else f[k].value = x; }
    for (const k of ${JSON.stringify(v.kinds ?? [])}) document.querySelector('#kind-grid input[value="' + k + '"]').checked = true;
    document.querySelector('#signup-form').requestSubmit(); })()`);
  const SELLER = { name: 'Test Thread Traders', ownerName: 'Test Owner', phone: '9123400071', area: 'Test Bazaar, Test City', pin: '2468', pinAgain: '2468', upi: 'testtraders@okbank', agree: true, kinds: ['tailor', 'kirana'] };

  // 1. The sellers' page offers sign-up in the bar, the hero and the sign-in card
  await size(1300);
  let n = await open(`${BASE}/suppliers`);
  await prefs('en', 'light');
  n = await open(`${BASE}/suppliers`);
  const ways = await evalJs(`['#nav-signup', '#hero-signup', '#card-signup'].map((s) => { const el = document.querySelector(s); return el && el.offsetParent !== null && el.getAttribute('href'); })`);
  ok(ways.every((h) => h === '/suppliers/signup'), 'sign-up offered in the bar, hero and sign-in card', JSON.stringify(ways));
  ok(!(await empties()).length, 'the page is fully worded', JSON.stringify(await empties()));

  // 1b. The menu is the front door's own: How it works, Businesses, For suppliers, in the same words in each
  // language, on one line in the bar and in the phone menu; the footer's shop column is worded as the front door's
  const MENU = [['/#how', null], ['/businesses', null], ['/suppliers', 'page']];
  for (const [lang, theme] of [['en', 'light'], ['te', 'light'], ['en', 'dark'], ['te', 'dark']]) {
    await prefs(lang, theme);
    await size(1280);
    await open(`${BASE}/`, 1800);
    const front = await links('.w-links a');
    const frontFoot = await shopColumn();
    const navN = await open(`${BASE}/suppliers`);
    const bar = await links('.w-links a');
    ok(bar.length === 3 && bar.every(([, href, cur], i) => href === MENU[i][0] && cur === MENU[i][1]), `${lang}: the bar has How it works, Businesses and For suppliers (this page)`, JSON.stringify(bar));
    ok(JSON.stringify(bar.map(([w]) => w)) === JSON.stringify(front.map(([w]) => w)) && bar.every(([w]) => w), `${lang}: the bar's words are the front door's`, JSON.stringify([bar, front]));
    if (lang === 'en') ok(JSON.stringify(bar.map(([w]) => w)) === '["How it works","Businesses","For suppliers"]' && !/For shops/.test(await evalJs(`document.querySelector('#nav').textContent`)), 'en: How it works, Businesses, For suppliers; no "For shops"');
    const one = await evalJs(`(() => { const r = [...document.querySelectorAll('.w-links a, #nav-signin, #nav-signup, #lang-btn')].map((e) => e.getBoundingClientRect()); const mid = r[0].top + r[0].height / 2; const inner = document.querySelector('.w-nav-in'); return r.every((x) => Math.abs(x.top + x.height / 2 - mid) < 4 && x.height < 48) && inner.scrollWidth <= inner.clientWidth; })()`);
    ok(one, `${lang} 1280: the bar is on one line, nothing wraps or spills over`);
    ok(await noSideways(), `${lang} 1280: no sideways scroll`);
    ok(!(await empties()).length, `${lang} 1280: fully worded`, JSON.stringify(await empties()));
    const foot = await shopColumn();
    const footHrefs = await evalJs(`[...document.querySelector('.w-footer-col').querySelectorAll('a')].map((a) => a.getAttribute('href'))`);
    ok(foot[0] === frontFoot[0] && frontFoot.slice(1).every((w) => foot.includes(w)), `${lang}: the footer's shop column has the front door's heading and links`, JSON.stringify([foot, frontFoot]));
    ok(JSON.stringify(footHrefs) === '["/","/#how","/businesses","/signup","/signin","/under-the-hood"]', `${lang}: the footer's shop links go to the right pages`, JSON.stringify(footHrefs));
    // Keyboard: from the brand, the three links in order, then the language
    if (theme === 'light') {
      await evalJs(`document.querySelector('.w-brand').focus()`);
      const order = [];
      for (let i = 0; i < 4; i++) { await tab(); order.push(await focused()); }
      ok(JSON.stringify(order) === '["/#how","/businesses","/suppliers","lang-btn"]', `${lang} 1280: Tab goes through the menu in order`, JSON.stringify(order));
      await evalJs('document.activeElement.blur()');
    }
    await evalJs('scrollTo(0, 0)');
    await shot(`nav-1280-${lang}-${theme}`);
    // The phone: the menu button opens the sheet with the same links, then Sign in and Sign up; Escape closes it
    await size(390);
    await open(`${BASE}/suppliers`);
    ok(await evalJs(`(() => { const inner = document.querySelector('.w-nav-in'); return inner.scrollWidth <= inner.clientWidth && document.querySelector('#menu-btn').offsetParent !== null && document.querySelector('.w-links').offsetParent === null; })()`), `${lang} 390: the bar fits, with the menu button`);
    ok(await noSideways(), `${lang} 390: no sideways scroll`);
    await evalJs('scrollTo(0, 0)');
    await shot(`nav-390-${lang}-${theme}`);
    await evalJs(`document.querySelector('#menu-btn').focus(); document.querySelector('#menu-btn').click()`);
    await sleep(200);
    ok(await evalJs(`!document.querySelector('#sheet').hidden && document.querySelector('#menu-btn').getAttribute('aria-expanded') === 'true'`), `${lang} 390: the menu opens`);
    const sheet = await links('#sheet > a:not(.w-cta)');
    ok(JSON.stringify(sheet) === JSON.stringify(bar), `${lang} 390: the phone menu has the same three links`, JSON.stringify(sheet));
    ok(await evalJs(`[...document.querySelectorAll('#sheet > a, #sheet > button')].filter((e) => e.offsetParent !== null).every((e) => e.scrollWidth <= e.clientWidth + 1)`), `${lang} 390: nothing in the phone menu spills over`);
    if (theme === 'light') {
      const order = [];
      for (let i = 0; i < 5; i++) { await tab(); order.push(await focused()); }
      ok(JSON.stringify(order) === '["/#how","/businesses","/suppliers","sheet-signin","sheet-signup"]', `${lang} 390: Tab goes from the menu button through the phone menu in order`, JSON.stringify(order));
      await evalJs('document.activeElement.blur()');
    }
    await shot(`nav-390-menu-${lang}-${theme}`);
    await evalJs(`document.querySelector('#menu-btn').focus()`);
    for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, s);
    await sleep(200);
    ok(await evalJs(`document.querySelector('#sheet').hidden && document.querySelector('#menu-btn').getAttribute('aria-expanded') === 'false' && document.activeElement?.id === 'menu-btn'`), `${lang} 390: Escape closes the menu, the focus back on its button`);
    await evalJs(`document.querySelector('#menu-btn').click()`);
    await sleep(150);
    await evalJs(`document.querySelector('#menu-btn').click()`);
    await sleep(150);
    ok(await evalJs(`document.querySelector('#sheet').hidden`), `${lang} 390: the menu button closes it again`);
    ok(!errorsSince(navN).length, `${lang}: no page errors on the sellers' page`, JSON.stringify(errorsSince(navN)).slice(0, 400));
  }
  // The links lead where they say
  await prefs('en', 'light');
  await size(1280);
  for (const [i, want] of [[0, '/#how'], [1, '/businesses']]) {
    await open(`${BASE}/suppliers`);
    await evalJs(`document.querySelectorAll('.w-links a')[${i}].click()`);
    ok(await until(`location.pathname + location.hash === '${want}'`), `the bar's link goes to ${want}`, await evalJs('location.href'));
  }
  await size(390);
  await open(`${BASE}/suppliers`);
  await evalJs(`document.querySelector('#menu-btn').click()`);
  await sleep(150);
  await evalJs(`document.querySelectorAll('#sheet > a')[1].click()`);
  ok(await until(`location.pathname === '/businesses'`), 'the phone menu\'s Businesses goes to /businesses');

  // 1c. The demo sellers, as a directory: every one, each with its kind of shop's drawing and name and its area,
  // sorted by kind as /businesses lists them; a row signs in as that seller and opens their board
  const demoApi = await (await fetch(`${BASE}/api/supplier/demo-accounts`)).json();
  const kindList = (await (await fetch(`${BASE}/api/businesses`)).json()).businesses;
  const kindOrder = [...kindList.filter((k) => k.flow === 'job'), ...kindList.filter((k) => k.flow !== 'job')].map((k) => k.key);
  for (const [lang, w] of [['en', 1280], ['te', 1280], ['en', 390]]) {
    await prefs(lang, 'light');
    await size(w);
    await open(`${BASE}/suppliers`);
    const rows = await evalJs(`[...document.querySelectorAll('#demo .s-seller')].map((b) => ({ phone: b.dataset.demo, svg: !!b.querySelector('svg'), name: b.querySelector('strong').textContent, meta: b.querySelector('small').textContent, label: b.getAttribute('aria-label'), described: document.getElementById(b.getAttribute('aria-describedby'))?.textContent, h: b.getBoundingClientRect().height, letter: !!b.querySelector('.w-av') }))`);
    ok(rows.length === demoApi.sellers.length && rows.length >= 10, `${lang} ${w}: every demo seller is listed`, `${rows.length} of ${demoApi.sellers.length}`);
    const byPhone = Object.fromEntries(demoApi.sellers.map((x) => [x.phone, x]));
    const kindNameOf = (key) => { const b = kindList.find((k) => k.key === key); return b.name[lang] ?? b.name.en; };
    ok(rows.every((r) => r.svg && !r.letter && r.name === byPhone[r.phone]?.name && r.meta === `${kindNameOf(byPhone[r.phone].business)} · ${byPhone[r.phone].area}` && r.described === r.meta),
      `${lang} ${w}: each row has its kind's drawing, its name, and "kind · area" in the page's language`, JSON.stringify(rows.slice(0, 2)));
    ok(rows.every((r) => r.label.includes(r.name) && r.label !== r.name && r.h >= 44), `${lang} ${w}: each row is one button, named for opening that seller's board, at least 44 px tall`, JSON.stringify(rows.map((r) => [r.label, r.h]).slice(0, 2)));
    const ranks = rows.map((r) => kindOrder.indexOf(byPhone[r.phone].business));
    ok(ranks.every((x, i) => i === 0 || x >= ranks[i - 1]), `${lang} ${w}: sorted by kind of shop, as /businesses lists them`, JSON.stringify(ranks));
    ok(await evalJs(`/1234/.test(document.querySelector('#demo-note').textContent) && document.querySelector('#demo-note').previousElementSibling.id === 'demo-title'`), `${lang} ${w}: the note, with the PIN, is under the heading`);
    const cols = await evalJs(`new Set([...document.querySelectorAll('#demo .s-seller')].map((b) => Math.round(b.getBoundingClientRect().left))).size`);
    ok(cols === (w > 860 ? 2 : 1), `${lang} ${w}: ${w > 860 ? 'two columns' : 'one column'}`, String(cols));
    ok(await noSideways(), `${lang} ${w}: no sideways scroll with the demo sellers`);
  }
  await prefs('en', 'light');
  await size(1280);
  await open(`${BASE}/suppliers`);
  const pick = demoApi.sellers.find((x) => x.business === 'kirana') ?? demoApi.sellers[0];
  await evalJs(`document.querySelector('#demo .s-seller[data-demo="${pick.phone}"]').click()`);
  ok(await until(`!document.querySelector('#signed-in').hidden && document.querySelector('#nav-who .w-who-name').textContent === ${JSON.stringify(pick.name)}`), 'a demo seller\'s row opens their board, signed in as them', await evalJs(`document.querySelector('#nav-who .w-who-name').textContent`));
  await evalJs(`document.querySelector('#nav-signout').click()`);
  ok(await until(`!document.querySelector('#signed-out').hidden`), 'and signs out again');
  await size(1300);
  await open(`${BASE}/suppliers`);

  // 2. Opened from the page: its own address, Back closes it
  await evalJs(`document.querySelector('#hero-signup').click()`);
  await sleep(400);
  ok((await evalJs('location.pathname')) === '/suppliers/signup' && (await evalJs(`document.querySelector('#signup-dlg').open`)), 'the hero button opens the sign-up window at /suppliers/signup');
  ok((await evalJs(`document.activeElement?.name`)) === 'name', 'the first field has the focus');
  const kinds = await evalJs(`[...document.querySelectorAll('#kind-grid .s-kind')].map((k) => [k.querySelector('input').value, !!k.querySelector('svg'), k.textContent.trim().length > 2])`);
  ok(kinds.length === 15 && kinds.every(([, svg, named]) => svg && named), 'all 15 kinds of shop, each with its drawing and name', JSON.stringify(kinds).slice(0, 200));
  await evalJs('history.back()');
  await sleep(500);
  ok((await evalJs('location.pathname')) === '/suppliers' && !(await evalJs(`document.querySelector('#signup-dlg').open`)), 'Back closes it');
  // Escape closes it too
  await evalJs(`document.querySelector('#nav-signup').click()`);
  await sleep(300);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, s);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, s);
  await sleep(500);
  ok((await evalJs('location.pathname')) === '/suppliers' && !(await evalJs(`document.querySelector('#signup-dlg').open`)), 'Escape closes it and the address goes back');

  // 3. Reached at its address: open at once; wrong details are named field by field, in the seller's language
  for (const [lang, theme] of [['en', 'light'], ['te', 'light'], ['en', 'dark'], ['te', 'dark']]) {
    await prefs(lang, theme);
    for (const w of [1300, 390]) {
      await size(w);
      await open(`${BASE}/suppliers/signup`);
      ok(await evalJs(`document.querySelector('#signup-dlg').open`), `${lang} ${w}: /suppliers/signup opens the window`);
      ok(!(await empties()).length, `${lang} ${w}: sign-up fully worded`, JSON.stringify(await empties()));
      ok(await noSideways(), `${lang} ${w}: no sideways scrolling`);
      await shot(`signup-${w}-${lang}-${theme}`);
      if (theme === 'light') {
        await fillSignup({ phone: '12345', pin: '12', pinAgain: '12' });
        await sleep(400);
        const errs = await evalJs(`({ phone: document.querySelector('#e-phone').textContent, pin: document.querySelector('#e-pin').textContent, kinds: document.querySelector('#e-businesses').textContent,
          agree: document.querySelector('#e-agree').textContent, invalid: document.querySelector('#signup-form [name=phone]').getAttribute('aria-invalid'), summary: document.querySelector('#signup-error').textContent,
          focus: document.activeElement?.name })`);
        ok(errs.phone && errs.pin && errs.kinds && errs.agree && errs.invalid === 'true' && errs.summary && errs.focus === 'name', `${lang} ${w}: each wrong field is named, the first one focused`, JSON.stringify(errs));
        if (lang === 'te') ok(/[\u0C00-\u0C7F]/.test(errs.phone + errs.agree), 'te: the messages are in Telugu', JSON.stringify(errs));
        await shot(`signup-errors-${w}-${lang}-${theme}`);
      }
    }
  }
  // On a phone the window is the whole screen, and with the keyboard up its button is still in reach
  await prefs('en', 'light');
  await size(390);
  await open(`${BASE}/suppliers/signup`);
  const phone = await evalJs(`(() => { const d = document.querySelector('#signup-dlg').getBoundingClientRect(); const b = document.querySelector('#signup-submit').getBoundingClientRect();
    return { w: Math.round(d.width), h: Math.round(d.height), btn: b.bottom <= innerHeight && b.top >= 0, iw: innerWidth, ih: innerHeight }; })()`);
  ok(phone.w === phone.iw && phone.h === phone.ih && phone.btn, 'on a phone: full screen, Sign up in view', JSON.stringify(phone));
  await size(390, 430); // the keyboard takes half the screen
  await evalJs(`document.querySelector('[name=area]').focus()`);
  await sleep(700);
  const typing = await evalJs(`(() => { const b = document.querySelector('#signup-submit').getBoundingClientRect(); const f = document.querySelector('[name=area]').getBoundingClientRect();
    return { btn: b.bottom <= innerHeight + 1 && b.top >= 0, field: f.top >= 0 && f.bottom <= innerHeight, ih: innerHeight }; })()`);
  ok(typing.btn && typing.field, 'with the keyboard up: the field and Sign up both in view', JSON.stringify(typing));
  await shot('signup-keyboard-390-en-light');
  await size(360);
  await open(`${BASE}/suppliers/signup`);
  ok(await noSideways(), 'at 360 wide, the sign-up window does not scroll sideways');
  await open(`${BASE}/suppliers`);
  ok(await noSideways(), 'at 360 wide, the sellers\' page does not scroll sideways');

  // 4. Signing up: a demo seller's number is taken ("sign in" offered), then a new number goes through
  await size(1300);
  await open(`${BASE}/suppliers/signup`);
  n = events.length;
  await fillSignup({ ...SELLER, phone: '9000000101' });
  await until(`!!document.querySelector('#signin-instead')`);
  ok(/sign in/i.test(await evalJs(`document.querySelector('#e-phone').textContent`)) && (await evalJs(`!!document.querySelector('#signin-instead')`)), 'a number already a seller: told to sign in, with the button');
  await open(`${BASE}/suppliers/signup`);
  await fillSignup(SELLER);
  await until(`location.pathname === '/suppliers' && !document.querySelector('#signed-in').hidden && document.querySelectorAll('#price-groups .s-pr').length > 0`);
  const after = await evalJs(`({ path: location.pathname, open: document.querySelector('#signup-dlg').open, board: !document.querySelector('#signed-in').hidden,
    banner: !document.querySelector('#status-banner').hidden && document.querySelector('#status-title').textContent, prices: !document.querySelector('#prices').hidden,
    rows: document.querySelectorAll('#price-groups .s-pr').length, groups: document.querySelectorAll('#price-groups .s-group').length, msg: document.querySelector('#price-msg').textContent,
    focus: document.activeElement?.id })`);
  ok(after.path === '/suppliers' && !after.open && after.board, 'signed up: on the board at /suppliers', JSON.stringify(after));
  ok(after.banner === 'Waiting for VyapariHelp to approve you', 'waiting for approval is said', JSON.stringify(after));
  ok(after.prices && after.rows === 14 && after.groups === 2 && after.msg && after.focus === 'prices-title', 'the price list is open: the usual tailor and kirana items', JSON.stringify(after));
  ok(!errorsSince(n).length, 'no page errors signing up', JSON.stringify(errorsSince(n)).slice(0, 400));
  // Accessibility: the page's title says the state; the board's columns read "New orders, 0"; signing in with a box
  // empty names that box (marked, and tied to the message); signed in, the focus goes to the board's heading
  ok(/^Test Thread Traders · Your orders · VyapariHelp$/.test(await evalJs('document.title')), 'signed in: the title names the seller and the board', await evalJs('document.title'));
  ok((await evalJs(`document.querySelector('#col-new').previousElementSibling.textContent`)) === 'New orders, 0', 'a column heading reads "New orders, 0", not "New orders0"', await evalJs(`document.querySelector('#col-new').previousElementSibling.textContent`));
  await evalJs(`document.querySelector('#nav-signout').click()`);
  await until(`!document.querySelector('#signed-out').hidden`);
  ok(/^Partner sellers · VyapariHelp$/.test(await evalJs('document.title')), 'signed out: the title is the sellers\' page', await evalJs('document.title'));
  const tryIn = async (phone, pin) => {
    await evalJs(`(() => { const f = document.querySelector('#signin').elements; f.phone.value = '${phone}'; f.pin.value = '${pin}'; document.querySelector('#signin').requestSubmit(); })()`);
    await sleep(500);
    return evalJs(`(() => { const f = document.querySelector('#signin').elements; return { error: document.querySelector('#error').textContent, phone: f.phone.getAttribute('aria-invalid'), pin: f.pin.getAttribute('aria-invalid'),
      described: [f.phone, f.pin].filter((x) => x.getAttribute('aria-describedby') === 'error').map((x) => x.name).join(), focus: document.activeElement?.name ?? document.activeElement?.id }; })()`);
  };
  const noPhone = await tryIn('', '');
  ok(noPhone.error === 'Write a 10-digit mobile number.' && noPhone.phone === 'true' && noPhone.pin === null && noPhone.described === 'phone' && noPhone.focus === 'phone', 'seller sign-in: an empty number is named, marked and focused', JSON.stringify(noPhone));
  const noPin = await tryIn(SELLER.phone, '');
  ok(noPin.error === 'Enter your PIN.' && noPin.pin === 'true' && noPin.phone === null && noPin.described === 'pin' && noPin.focus === 'pin', 'seller sign-in: an empty PIN is named, marked and focused', JSON.stringify(noPin));
  const wrongPin = await tryIn(SELLER.phone, '9999');
  ok(/do not match/.test(wrongPin.error) && wrongPin.phone === 'true' && wrongPin.pin === 'true', 'seller sign-in: a wrong PIN marks both boxes', JSON.stringify(wrongPin));
  const signedBack = await tryIn(SELLER.phone, SELLER.pin);
  ok(signedBack.focus === 'board-title' && (await evalJs(`!document.querySelector('#signed-in').hidden`)), 'seller sign-in: signed in, the focus is on the board\'s heading', JSON.stringify(signedBack));

  // 5. The price list: a lower price, an item not sold, one of their own; saved
  await evalJs(`(() => { const rows = [...document.querySelectorAll('#price-groups .s-pr')];
    const price = rows[0].querySelector('[data-f=price]'); price.value = '25'; price.dispatchEvent(new Event('input', { bubbles: true }));
    const off = rows[2].querySelector('[data-f=on]'); off.click();
    const f = document.querySelector('#price-add').elements; f.addName.value = 'Embroidery thread'; f.addUnit.value = 'box'; f.addPrice.value = '200';
    document.querySelector('#price-add-btn').click(); })()`);
  await sleep(300);
  ok((await evalJs(`document.querySelectorAll('#price-groups .s-pr.own').length`)) === 1, 'their own item is on the list');
  await evalJs(`document.querySelector('#price-save').click()`);
  await sleep(900);
  const saved = await evalJs(`fetch('/api/supplier/price-list').then((r) => r.json())`);
  ok(saved.items.find((it) => it.key === 'thread_black').price === 25 && saved.items.filter((it) => !it.on).length === 1 && saved.items.some((it) => it.own && it.names.en === 'Embroidery thread (box)'),
    'the price list is saved', JSON.stringify(saved.items.slice(0, 3)));
  ok(/Saved/.test(await evalJs(`document.querySelector('#price-msg').textContent`)), 'and says so');
  // A price that is not one is pointed out, and nothing is sent
  await evalJs(`(() => { const p = document.querySelector('#price-groups .s-pr [data-f=price]'); p.value = 'abc'; p.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#price-save').click(); })()`);
  await sleep(300);
  ok((await evalJs(`document.activeElement?.getAttribute('aria-invalid')`)) === 'true', 'a wrong price is marked and focused');
  await evalJs(`(() => { const p = document.querySelector('#price-groups .s-pr [data-f=price]'); p.value = '25'; p.dispatchEvent(new Event('input', { bubbles: true })); })()`);

  // 6. The waiting board and its price list, in each look
  for (const [lang, theme] of [['en', 'light'], ['te', 'light'], ['en', 'dark'], ['te', 'dark']]) {
    await prefs(lang, theme);
    for (const w of [1300, 390]) {
      await size(w);
      await open(`${BASE}/suppliers`);
      ok(!(await evalJs(`document.querySelector('#status-banner').hidden`)) && !(await evalJs(`document.querySelector('#prices').hidden`)), `${lang} ${w}: waiting, with the price list open`);
      ok(!(await empties()).length, `${lang} ${w}: board fully worded`, JSON.stringify(await empties()));
      ok(await noSideways(), `${lang} ${w}: the board does not scroll sideways`);
      await evalJs('scrollTo(0, 0)');
      await shot(`pending-${w}-${lang}-${theme}`);
      await evalJs(`document.querySelector('#prices').scrollIntoView({ block: 'start', behavior: 'instant' })`);
      await shot(`pricelist-${w}-${lang}-${theme}`);
      if (lang === 'te' && w === 1300 && theme === 'light') {
        ok(/[\u0C00-\u0C7F]/.test(await evalJs(`document.querySelector('#price-groups .s-pr-name strong').textContent`)), 'te: the usual items are named in Telugu');
      }
    }
  }
  await size(360);
  await open(`${BASE}/suppliers`);
  ok(await noSideways(), 'at 360 wide, the price list does not scroll sideways');

  // 7. VyapariHelp approves them on /admin, after signing in. A wrong passphrase is refused on the card;
  // the page runs under its Content-Security-Policy without a single refused script.
  await prefs('en', 'light');
  await size(1300);
  let an = await open(`${BASE}/admin`);
  ok(!(await evalJs(`document.querySelector('#pin-form').hidden`)) && (await evalJs(`document.querySelector('#main').hidden`)), 'admin: the sign-in card, no numbers');
  ok((await evalJs(`document.querySelector('#pin').autocomplete`)) === 'current-password' && (await evalJs(`document.querySelector('#signout').hidden`)), 'admin: a password field, no Sign out yet');
  await evalJs(`document.querySelector('#pin').value = 'not the passphrase'; document.querySelector('#pin-form').requestSubmit()`);
  ok(await until(`/not right/.test(document.querySelector('#pin-msg').textContent)`), 'admin: a wrong passphrase is refused', await evalJs(`document.querySelector('#pin-msg').textContent`));
  ok((await evalJs(`document.querySelector('#pin').value`)) === '', 'admin: the field is emptied');
  ok((await evalJs(`document.querySelector('#pin').getAttribute('aria-invalid') === 'true' && document.querySelector('#pin').getAttribute('aria-describedby') === 'pin-msg' && document.title === 'Sign in · Dashboard · VyapariHelp'`)), 'admin: the wrong passphrase box is marked and tied to the message; the title says signing in');
  await evalJs(`document.querySelector('#pin').value = '${ADMIN_PASS}'; document.querySelector('#pin-form').requestSubmit()`);
  ok(await until(`!document.querySelector('#main').hidden && document.activeElement?.id === 'dash-title'`), 'admin: signed in, the focus goes to the dashboard\'s heading', await evalJs('document.activeElement?.id'));
  ok(await evalJs(`document.title === 'Dashboard · VyapariHelp' && document.querySelector('#dash-title').tagName === 'H1' && !document.querySelector('#new-sellers').hasAttribute('aria-live') && document.querySelector('#a-say').getAttribute('aria-live') === 'polite'`),
    'admin: its own title and heading; the sellers\' list is not a live region (only the change is said)');
  await evalJs(`document.querySelector('#signout').click()`);
  await until(`!document.querySelector('#pin-form').hidden`);
  await shot('admin-signin-1300-light');
  for (const theme of ['light', 'dark']) {
    await prefs('en', theme);
    for (const w of [1300, 390]) {
      await size(w);
      await open(`${BASE}/admin`);
      if (!(await evalJs(`document.querySelector('#pin-form').hidden`))) {
        await evalJs(`document.querySelector('#pin').value = '${ADMIN_PASS}'; document.querySelector('#pin-form').requestSubmit()`);
        await until(`!document.querySelector('#main').hidden && document.querySelector('#n-pending').textContent !== ''`);
      }
      const row = await evalJs(`({ rows: document.querySelectorAll('#new-sellers tbody tr').length, name: document.querySelector('#new-sellers tbody tr b')?.textContent, waiting: document.querySelector('#n-pending').textContent })`);
      ok(row.rows === 1 && row.name === 'Test Thread Traders' && row.waiting === '1', `admin ${w} ${theme}: the new seller waits in the table`, JSON.stringify(row));
      ok((await evalJs('document.documentElement.dataset.theme')) === theme, `admin ${w} ${theme}: the page's own theme script runs under its Content-Security-Policy`);
      ok(await evalJs('document.documentElement.scrollWidth <= innerWidth'), `admin ${w}: no sideways scrolling`);
      await evalJs(`document.querySelector('#new-title').scrollIntoView({ block: 'start', behavior: 'instant' })`);
      await shot(`admin-${w}-${theme}`);
    }
  }
  await size(1300);
  await prefs('en', 'light');
  await open(`${BASE}/admin`);
  await evalJs(`document.querySelector('[data-decide][data-to="approved"]').click()`);
  await sleep(1000);
  ok((await evalJs(`document.querySelectorAll('#new-sellers tbody tr').length`)) === 0 && (await evalJs(`document.querySelector('#n-approved').textContent`)) === '15', 'Approve takes them off the waiting list');
  ok((await evalJs(`document.querySelector('#a-say').textContent`)) === 'Seller approved', 'and only "Seller approved" is said', await evalJs(`document.querySelector('#a-say').textContent`));
  await evalJs(`document.querySelector('[data-status="approved"]').click()`);
  await sleep(600);
  await evalJs(`document.querySelector('#new-title').scrollIntoView({ block: 'start', behavior: 'instant' })`);
  await shot('admin-approved-1300-light');
  // Signed in: the data shows, the passphrase is nowhere in the page's storage, the cookie out of the page's reach
  an = await open(`${BASE}/admin`);
  ok(await until(`!document.querySelector('#main').hidden && document.querySelectorAll('#earn .a-tile').length === 5 && /Demo supply orders/.test(document.querySelector('#earn').textContent)`), 'admin: still signed in after a reload, the numbers show (demo supplies on a tile of their own)');
  ok(!(await evalJs(`document.querySelector('#signout').hidden`)), 'admin: Sign out in the header');
  ok(await evalJs(`!JSON.stringify({ ...sessionStorage, ...localStorage }).includes('${ADMIN_PASS}') && !document.cookie.includes('vh_admin')`), 'admin: no passphrase kept, no cookie a script can read');
  await evalJs(`document.querySelector('[data-status="approved"]').click()`);
  ok(await until(`/Approved on \\d/.test(document.querySelector('#new-sellers').textContent)`), 'admin: when each seller was approved');
  ok(!errorsSince(an).length, 'admin: no page errors (nothing refused by its Content-Security-Policy)', JSON.stringify(errorsSince(an)).slice(0, 400));
  // Sign out: back to the card, and a reload stays there
  await evalJs(`document.querySelector('#signout').click()`);
  ok(await until(`!document.querySelector('#pin-form').hidden && document.querySelector('#main').hidden`), 'admin: Sign out goes back to the card');
  await open(`${BASE}/admin`);
  ok(await until(`!document.querySelector('#pin-form').hidden`) && (await evalJs(`document.querySelector('#main').hidden`)), 'admin: signed out for good, after a reload too');
  ok((await (await fetch(`${BASE}/api/admin/stats`)).status) === 401, 'admin: the numbers are closed without a session');

  // 8. Approved: the board says nothing more about waiting; a tailor shop sees their lower price, and orders it
  await open(`${BASE}/suppliers`);
  ok(await evalJs(`document.querySelector('#status-banner').hidden && document.querySelector('#prices').hidden`), 'approved: no waiting notice, the price list behind its button');
  await evalJs(`document.querySelector('#price-btn').click()`);
  await sleep(500);
  ok(!(await evalJs(`document.querySelector('#prices').hidden`)) && (await evalJs(`document.querySelector('#price-btn').getAttribute('aria-expanded')`)) === 'true', 'My price list opens it again');
  const shop = await fetch(`${BASE}/api/accounts`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: '9123400072', pin: '1234', shopName: 'Test Tailors', business: 'tailor', demo: true }) });
  const cookie = shop.headers.get('set-cookie').split(';')[0];
  const sup = await (await fetch(`${BASE}/api/supplies`, { headers: { cookie } })).json();
  const thread = sup.items.find((it) => it.names.en === 'Black thread (reel)');
  ok(thread.price === 25 && sup.sellers.map((x) => x.name).join() === 'Test Thread Traders', 'the signed-up shop sees them, and never the demo seller', JSON.stringify(sup.sellers));
  await fetch(`${BASE}/api/supply-orders`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ lines: [{ supplyId: thread.id, qty: 4 }], pay: 'cod' }) });
  await open(`${BASE}/suppliers`);
  ok(/Test Tailors/.test(await evalJs(`document.querySelector('#col-new').textContent`)), 'the first order is on their board');
  await shot('first-order-1300-en-light');
  // A second real seller for tailors, signed up and approved: the shop's Supplies page names the seller on each item now that there are two
  const second = await (await fetch(`${BASE}/api/suppliers`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Second Thread House', ownerName: 'Test Owner Two', phone: '9123400073', area: 'Test Market, Test City', pin: '1357', pinAgain: '1357', businesses: ['tailor'], agree: true }) })).json();
  const adminCookie = (await fetch(`${BASE}/api/admin/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin: ADMIN_PASS }) })).headers.get('set-cookie').split(';')[0];
  const approved = await fetch(`${BASE}/api/admin/sellers/${second.seller.id}`, { method: 'PATCH', headers: { cookie: adminCookie, 'content-type': 'application/json' }, body: JSON.stringify({ status: 'approved' }) });
  ok(approved.status === 200, 'a second seller is approved', String(approved.status));
  await send('Network.enable', {}, s);
  await send('Network.setCookie', { name: cookie.split('=')[0], value: cookie.split('=')[1], url: BASE }, s);
  n = await open(`${BASE}/supplies`, 2500);
  await evalJs(`document.querySelector('[data-welcome="skip"]')?.click()`);
  await sleep(300);
  await evalJs(`document.querySelector('.tabs [data-tab="supplies"]').click()`);
  await sleep(1200);
  const tiles = await evalJs(`[...document.querySelectorAll('#supplies-list .sup-item-text')].map((x) => x.textContent)`);
  ok(tiles.some((x) => x.includes('Test Thread Traders')) && tiles.some((x) => x.includes('Second Thread House')) && !tiles.some((x) => x.includes('Sri Lakshmi')), 'the shop\'s Supplies page says whose each item is', JSON.stringify(tiles.slice(0, 3)));
  await shot('shop-supplies-1300-en-light');
  ok(!errorsSince(n).length, 'no page errors on the shop\'s Supplies page', JSON.stringify(errorsSince(n)).slice(0, 400));
  // A signed-up petrol bunk: no real seller for it yet, so "Supplies coming soon", never the demo seller
  const petrol = await fetch(`${BASE}/api/accounts`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: '9123400074', pin: '1234', shopName: 'Test Fuels', business: 'petrol', demo: true }) });
  const petrolCookie = petrol.headers.get('set-cookie').split(';')[0];
  await send('Network.setCookie', { name: petrolCookie.split('=')[0], value: petrolCookie.split('=')[1], url: BASE }, s);
  n = await open(`${BASE}/supplies`, 2500);
  await evalJs(`document.querySelector('[data-welcome="skip"]')?.click()`);
  await sleep(300);
  await evalJs(`document.querySelector('.tabs [data-tab="supplies"]').click()`);
  ok(await until(`document.querySelector('#supplies-from')?.textContent.trim() === 'Supplies coming soon for Petrol bunk.'`), 'a signed-up shop with no real seller: Supplies coming soon',
    await evalJs(`document.querySelector('#supplies-from')?.textContent`));
  ok(await evalJs(`document.querySelector('#supplies-list').hidden && document.querySelector('#supply-form').hidden`), 'and nothing to order');
  await shot('shop-supplies-soon-1300-en-light');
  ok(!errorsSince(n).length, 'no page errors on the coming-soon Supplies page', JSON.stringify(errorsSince(n)).slice(0, 400));
} catch (e) {
  fail++;
  console.log('FAIL browser run:', e.stack ?? e);
} finally {
  try { ws?.close(); } catch { /* already closed */ }
  chrome.kill(); server.kill();
  await sleep(700);
  for (const dir of [dataDir, profile]) { try { rmSync(dir, { recursive: true, force: true }); } catch { /* still held by the browser */ } }
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
