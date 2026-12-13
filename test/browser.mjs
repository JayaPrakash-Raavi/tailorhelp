// Drives headless Chrome (or Edge) through the real page in all four languages, taps Save,
// checks for page errors and layout problems, and saves screenshots.
// Usage: npm run test:browser   (or: node test/browser.mjs [appDir] [port] [screenshotDir])
// Set CHROME_PATH if Chrome or Edge is not in a usual place.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const appDir = process.argv[2] || path.join(import.meta.dirname, '..');
const PORT = Number(process.argv[3] || 3458);
const outDir = process.argv[4] || mkdtempSync(path.join(tmpdir(), 'tailorhelp-shots-'));
const CHROME = [process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].find((p) => p && existsSync(p));
if (!CHROME) { console.log('No Chrome or Edge found: set CHROME_PATH. Skipping the browser test.'); process.exit(0); }
const BASE = `http://localhost:${PORT}`;
const DEBUG_PORT = Number(process.env.DEBUG_PORT || 9333); // another run at the same time can set its own
mkdirSync(outDir, { recursive: true });
const dataDir = mkdtempSync(path.join(tmpdir(), 'tailorhelp-ui-'));
const profile = mkdtempSync(path.join(tmpdir(), 'tailorhelp-chrome-'));
let pass = 0, fail = 0;
const ok = (c, n, x = '') => { if (c) pass++; else { fail++; console.log(`FAIL ${n} ${x}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
  cwd: appDir, env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, SINGLE_SHOP: '1', TZ: 'Asia/Kolkata', WHISPER_URL: '', SARVAM_API_KEY: '' },
});
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1280,1400',
  ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank', // GitHub's Ubuntu machines block Chrome's sandbox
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
  // A cold Chrome on a CI machine can take several seconds to open its debugging port.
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
  // The page and the server must agree on what "today" is, as they do in a shop in India.
  await send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Kolkata' }, s);
  const evalJs = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, s)).result?.value;
  const shot = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }, s);
    writeFileSync(path.join(outDir, `${name}.png`), Buffer.from(data, 'base64'));
  };
  const key = async (k, shift = false) => {
    const code = { Tab: 9, Enter: 13 }[k];
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k, windowsVirtualKeyCode: code, modifiers: shift ? 8 : 0, text: k === 'Enter' ? '\r' : undefined }, s);
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: code, modifiers: shift ? 8 : 0 }, s);
    await sleep(120);
  };
  // The name a screen reader gives a control, from Chrome's own accessibility tree
  const axName = async (sel) => {
    await send('DOM.enable', {}, s); await send('Accessibility.enable', {}, s);
    const { root } = await send('DOM.getDocument', { depth: 0 }, s);
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: sel }, s);
    if (!nodeId) return null;
    const { nodes } = await send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false }, s);
    return nodes?.[0]?.name?.value ?? '';
  };
  // ---- Accessibility (WCAG 2.2 AA): names, page titles, the navigation, rows, errors, the mic, the Save bar
  async function a11yChecks() {
    // The skip link comes first and leads to the page's content
    await open(`${BASE}/?lang=en`);
    await evalJs(`document.activeElement?.blur(); document.body.focus()`);
    await key('Tab');
    const skip = await evalJs(`({ cls: document.activeElement?.className, text: document.activeElement?.textContent, target: !!document.querySelector(document.activeElement?.getAttribute('href') || 'x') })`);
    ok(/skip-link/.test(skip.cls) && skip.text === 'Skip to the content' && skip.target, 'the first Tab reaches "Skip to the content", which leads to the content', JSON.stringify(skip));
    // Every page says which page of which shop it is; the bar is a named navigation, not tabs
    const titles = {};
    for (const tab of ['home', 'counter', 'orders', 'customers', 'settings']) {
      await evalJs(`document.querySelector('.tabs [data-tab="${tab}"]').click()`);
      await sleep(120);
      titles[tab] = await evalJs('document.title');
    }
    ok(/^Home( · .+)? · VyapariHelp$/.test(titles.home) && titles.orders.startsWith('Orders') && titles.counter.startsWith('Counter') && new Set(Object.values(titles)).size === 5,
      'each page has its own title: page · shop · VyapariHelp', JSON.stringify(titles));
    const nav = await evalJs(`(() => { const n = document.querySelector('nav.tabs'); return { label: n.getAttribute('aria-label'), tabRoles: document.querySelectorAll('[role=tab], [role=tablist], .tabs [aria-selected]').length,
      current: [...n.querySelectorAll('[aria-current="page"]')].map((b) => b.dataset.tab) }; })()`);
    ok(nav.label === 'Pages' && nav.tabRoles === 0 && nav.current.join() === 'settings', 'the bar is a navigation named "Pages", and only the page shown is aria-current', JSON.stringify(nav));
    // Boxes and buttons have names of their own, not only a placeholder or a picture
    const names = {};
    await open(`${BASE}/?lang=en#counter`); // "Fill by typing" shows while no card is open
    names['#new-order-btn'] = await axName('#new-order-btn');
    await open(`${BASE}/?lang=en&say=${encodeURIComponent('Lakshmi two blouses ready Friday advance 300')}`);
    for (const sel of ['#type-input', '#draft select[data-k="serviceId"]', '#mic']) names[sel] = await axName(sel);
    await evalJs(`document.querySelector('.tabs [data-tab="orders"]').click()`); await sleep(150);
    names['#order-search'] = await axName('#order-search');
    await evalJs(`document.querySelector('.tabs [data-tab="customers"]').click()`); await sleep(150);
    names['#customer-search'] = await axName('#customer-search');
    await evalJs(`document.querySelector('.tabs [data-tab="assistant"]').click()`); await sleep(150);
    names['#agent-input'] = await axName('#agent-input');
    const resting = await evalJs(`(() => {
      const rgb = (c) => c.match(/[\\d.]+/g).slice(0, 4).map(Number);
      const lum = (c) => { const [r, g, b] = rgb(c).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (rgb(c)[3] !== 0 && !/rgba\\(.*, 0\\)$/.test(c)) return c; } return getComputedStyle(document.body).backgroundColor; };
      const faded = (el) => { for (let e = el; e; e = e.parentElement) if (Number(getComputedStyle(e).opacity) < 1) return true; return false; };
      const ratio = (el) => { const a = lum(getComputedStyle(el).color), b = lum(bgOf(el)); return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100; };
      const chips = [...document.querySelectorAll('#agent-log .agent-tries .chip')];
      return { off: document.querySelector('#agent-mic').disabled, chips: chips.length, disabled: chips.every((b) => b.disabled), chip: ratio(chips[0]), label: ratio(document.querySelector('#agent-mic-label')),
        send: ratio(document.querySelector('#agent-send')), faded: [chips[0], document.querySelector('#agent-mic-label'), document.querySelector('#agent-send')].some(faded) }; })()`);
    ok(resting.off && resting.chips === 4 && resting.disabled && !resting.faded && resting.chip >= 4.5 && resting.label >= 4.5 && resting.send >= 4.5,
      'the resting Assistant: its things to try cannot be focused, and its words read 4.5:1 or more (not faded)', JSON.stringify(resting));
    await evalJs(`document.querySelector('.tabs [data-tab="supplies"]').click()`); await sleep(400);
    names['#supply-input'] = await axName('#supply-input');
    ok(names['#new-order-btn'] === 'Fill by typing' && names['#type-input'] === 'Type an order, a payment or a question' && names['#draft select[data-k="serviceId"]'] === 'Item'
      && names['#mic'] === 'Tap and speak' && /^Search name/.test(names['#order-search']) && names['#customer-search'] === 'Search name or phone'
      && names['#agent-input'] === 'Type to the Assistant' && names['#supply-input'] === 'Supplies you need', 'boxes and buttons have their own names', JSON.stringify(names));
    // Orders: each row has a real button that opens it (the row itself is not a tab stop), and each Send says whose order
    await evalJs(`document.querySelector('.tabs [data-tab="orders"]').click()`); await sleep(150);
    const rows = await evalJs(`(() => { const trs = [...document.querySelectorAll('#orders-table tbody tr')];
      return { n: trs.length, tabbable: trs.filter((tr) => tr.hasAttribute('tabindex')).length, buttons: trs.filter((tr) => tr.querySelector('td.lead button.row-open[data-open-order]')).length,
        sends: [...document.querySelectorAll('#orders-table [data-share-row]')].map((b) => b.getAttribute('aria-label')) }; })()`);
    ok(rows.n > 0 && rows.tabbable === 0 && rows.buttons === rows.n, 'each order row opens from a button in it; the row is not a tab stop', JSON.stringify(rows).slice(0, 300));
    ok(rows.sends.length === rows.n && new Set(rows.sends).size === rows.n && rows.sends.every((x) => /^Send to .+, order #\d+$/.test(x)), 'each Send says whose order it sends', JSON.stringify(rows.sends.slice(0, 3)));
    await evalJs(`document.querySelector('#orders-table tbody tr .row-open').focus()`);
    await key('Enter');
    await sleep(300);
    ok(await evalJs(`document.querySelector('#sheet').open`), "Enter on an order's button opens it");
    // Paying more than is due: said under the amount, tied to it, as well as in the toast
    const owing = await evalJs(`fetch('/api/state').then((r) => r.json()).then((st) => st.orders.find((o) => o.balance > 0 && o.status !== 'cancelled' && o.status !== 'delivered')?.id)`);
    await evalJs(`document.querySelector('#sheet').close(); document.querySelector('#orders-table [data-open-order="${owing}"].row-open').click()`);
    await sleep(300);
    await evalJs(`(() => { const i = document.querySelector('#sheet [data-pay] input[name=amount]'); i.value = String(Number(i.value) + 100); i.form.requestSubmit(); })()`);
    await sleep(700);
    const over = await evalJs(`(() => { const i = document.querySelector('#sheet [data-pay] input[name=amount]'); const d = i && document.getElementById(i.getAttribute('aria-describedby'));
      return { invalid: i?.getAttribute('aria-invalid'), said: d?.textContent ?? '', cls: d?.className ?? '', focused: document.activeElement === i }; })()`);
    ok(over.invalid === 'true' && /more than/.test(over.said) && over.cls === 'field-error' && over.focused, 'paying more than is due is said under the amount, tied to it', JSON.stringify(over));
    await evalJs(`(() => { const i = document.querySelector('#sheet [data-pay] input[name=amount]'); i.value = '1'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    ok(await evalJs(`!document.querySelector('#sheet .field-error') && !document.querySelector('#sheet [data-pay] input[name=amount]').hasAttribute('aria-invalid')`), 'and the message goes once the amount is changed');
    await evalJs(`document.querySelector('#sheet').close()`);
    // Insights: the answer is read once (by #announce), so the thread is not a live region too
    ok(await evalJs(`!document.querySelector('#ask-thread').hasAttribute('aria-live') && document.querySelector('#announce').getAttribute('aria-live') === 'polite'`), 'Insights answers are announced once, not also by a live thread');
    // The mics say whether they are listening (aria-pressed), and the big one says so in its name
    const fake = await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.SpeechRecognition = class { start() {} stop() { setTimeout(() => this.onend?.(), 0); } abort() { this.stop(); } addEventListener() {} };' }, s);
    await open(`${BASE}/?lang=en`);
    const before = await evalJs(`({ ask: document.querySelector('#ask-mic').getAttribute('aria-pressed'), mic: document.querySelector('#mic').getAttribute('aria-pressed') })`);
    await evalJs(`document.querySelector('#ask-mic').click()`);
    await sleep(400);
    const during = await evalJs(`({ ask: document.querySelector('#ask-mic').getAttribute('aria-pressed'), on: document.querySelector('#ask-mic').classList.contains('listening'), label: document.querySelector('#mic').getAttribute('aria-label') })`);
    await evalJs(`document.querySelector('#ask-mic').click()`);
    await sleep(400);
    const after = await evalJs(`({ ask: document.querySelector('#ask-mic').getAttribute('aria-pressed'), label: document.querySelector('#mic').getAttribute('aria-label') })`);
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: fake.identifier }, s);
    ok(before.ask === 'false' && before.mic === 'false' && during.ask === 'true' && during.on && /Listening/.test(during.label) && after.ask === 'false' && after.label === 'Tap and speak',
      'a mic is aria-pressed while it listens, and the big mic says "Listening"', JSON.stringify({ before, during, after }));
    // The card's Save bar never hides the box or button Tab reaches (a phone, and a small phone at large text)
    for (const [w, h, large] of [[390, 844, false], [360, 640, true]]) {
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true }, s);
      await evalJs(large ? `localStorage.setItem('textSize', 'large')` : `localStorage.removeItem('textSize')`);
      await open(`${BASE}/?lang=en&say=${encodeURIComponent('Lakshmi two blouses ready Friday advance 300')}`);
      await evalJs(`document.querySelector('#draft select').focus()`);
      const hidden = [];
      for (let i = 0; i < 12; i++) {
        const r = await evalJs(`(() => { const a = document.activeElement; const foot = document.querySelector('#draft .draft-foot'); if (!foot || !document.querySelector('#draft').contains(a) || foot.contains(a)) return null;
          const q = a.getBoundingClientRect(), f = foot.getBoundingClientRect(), top = document.querySelector('.top'); const t = getComputedStyle(top).position === 'sticky' ? top.getBoundingClientRect().bottom : 0;
          return { name: (a.getAttribute('aria-label') || a.textContent || a.tagName).trim().slice(0, 20), bottom: Math.round(q.bottom), top: Math.round(q.top), footTop: Math.round(f.top), headBottom: Math.round(t) }; })()`);
        if (r && (r.bottom > r.footTop + 0.5 || r.top < r.headBottom - 0.5)) hidden.push(r);
        await key('Tab');
      }
      ok(!hidden.length, `${w}×${h}${large ? ' large text' : ''}: no focused card field is under the Save bar or the header`, JSON.stringify(hidden));
    }
    await evalJs(`localStorage.removeItem('textSize')`);
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1400, deviceScaleFactor: 1, mobile: false }, s);
  }
  const errorsSince = (n) => events.slice(n).filter((e) => e.method === 'Runtime.exceptionThrown'
    || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error')
    || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error'));
  const open = async (url) => {
    const n = events.length;
    await send('Page.navigate', { url }, s);
    await sleep(1500);
    return n;
  };

  // Counted from the sample data the server starts with, so adding sample customers or orders does not break checks
  const seed = await (await fetch(`${BASE}/api/state`)).json();
  const cases = [
    ['te', 'లక్ష్మి రెండు బ్లౌజులు ఒకటి జిగ్ జాగ్ శుక్రవారం రెడీ అడ్వాన్స్ 300', 'new_order'],
    ['hi', 'फातिमा ने 500 यूपीआई से दिए', 'payment'],
    ['ta', 'பிரியா ரெட்டி பிளவுஸ் மார்பு 34 இடுப்பு 30 நீளம் 15 தோள் 14', 'measurement'],
    ['kn', 'ಲಕ್ಷ್ಮಿ ಎರಡು ಬ್ಲೌಸ್ ಶುಕ್ರವಾರ ರೆಡಿ ಅಡ್ವಾನ್ಸ್ 300', 'new_order'],
    ['en', 'Meena kurti is ready', 'status'],
    ['en', 'Priya paid 200', 'payment-ambiguous'],
    ['hi', 'आज क्या देना है?', 'question'],
  ];
  for (const [lang, say, kind] of cases) {
    const n = await open(`${BASE}/?lang=${lang}&say=${encodeURIComponent(say)}`);
    const info = await evalJs(`({ lang: document.documentElement.lang, shown: !document.querySelector('#draft').hidden,
      title: document.querySelector('#draft h2')?.textContent, save: !!document.querySelector('#draft button[type=submit]'),
      warn: document.querySelector('#draft .warn')?.textContent, rows: document.querySelectorAll('#orders-table tbody tr').length,
      untranslated: [...document.querySelectorAll('[data-t]')].filter(e => !e.textContent.trim()).map(e => e.dataset.t) })`);
    ok(info.lang === lang && info.shown && info.title, `${lang} ${kind} draft shown`, JSON.stringify(info));
    ok(info.rows >= 5, `${lang} ${kind} orders table`, JSON.stringify(info));
    ok(!info.untranslated.length, `${lang} ${kind} all labels translated`, JSON.stringify(info.untranslated));
    const spill = await evalJs(`(() => { const box = document.querySelector('#draft').getBoundingClientRect();
      return [...document.querySelectorAll('#draft input, #draft select')].filter(e => { const r = e.getBoundingClientRect(); return r.right > box.right + 0.5 || r.left < box.left - 0.5; }).map(e => e.dataset.k); })()`);
    ok(!spill.length, `${lang} ${kind} fields stay inside the card`, JSON.stringify(spill));
    if (kind === 'payment-ambiguous') ok(info.warn, 'ambiguous warning shown', JSON.stringify(info));
    await shot(`${lang}-${kind}`);
    if (info.save && kind !== 'payment-ambiguous') {
      await evalJs(`document.querySelector('#draft button[type=submit]').click()`);
      await sleep(800);
      const saved = await evalJs(`document.querySelector('#draft .saved .answer')?.textContent`);
      ok(saved?.trim().length > 5, `${lang} ${kind} saved with a reply`, String(saved));
      if (kind === 'status') ok(await evalJs(`!!document.querySelector('#draft a[href^="https://wa.me/91"]')`), 'WhatsApp link after ready');
      await shot(`${lang}-${kind}-saved`);
    }
    const errs = errorsSince(n);
    ok(!errs.length, `${lang} ${kind} no page errors`, JSON.stringify(errs.map((e) => e.params)).slice(0, 600));
  }

  // Ambiguous Priya: pick one in the select, save
  let n = await open(`${BASE}/?lang=en&say=${encodeURIComponent('Priya paid 200')}`);
  await evalJs(`(() => { const sel = document.querySelector('#draft [data-k=customer]'); sel.value = [...sel.options].find(o => o.text.includes('Priya Sharma')).value; sel.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(300);
  // Priya Sharma has only a delivered order, so there is no open order to pay: Save must be refused with a toast.
  await evalJs(`document.querySelector('#draft button[type=submit]').click()`);
  await sleep(600);
  const toast = await evalJs(`document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').textContent`);
  ok(toast.length > 0, 'refused save shows a toast', toast);

  // Wispr Flow (or a phone's voice keyboard) puts a whole phrase into the box at once: it is sent by itself,
  // and a dictated "Yes." then saves the card. Typing letter by letter is never sent by itself.
  await open(`${BASE}/?lang=en`);
  await evalJs(`document.querySelector('.tabs [data-tab="counter"]').click()`);
  await sleep(200);
  const flowBefore = await evalJs(`fetch('/api/state').then(r => r.json()).then(s => s.orders.length)`);
  const flow = await evalJs(`(async () => {
    const w = (ms) => new Promise((r) => setTimeout(r, ms));
    const i = document.querySelector('#type-input'); i.focus();
    document.execCommand('insertText', false, 'Meena wants two kurtis, ready by Saturday. She paid ₹300 advance.');
    const soon = document.querySelector('#type-form').classList.contains('sending-soon');
    await w(2400);
    const card = document.querySelector('#draft [data-k=advance]')?.value;
    i.focus(); document.execCommand('insertText', false, 'Yes.');
    await w(2400);
    return { soon, card, box: i.value };
  })()`);
  await sleep(500);
  ok(flow.soon && flow.card === '300' && await evalJs(`fetch('/api/state').then(r => r.json()).then(s => s.orders.length)`) === flowBefore + 1,
    'a phrase dictated into the box (Wispr Flow) is read by itself, and a dictated "Yes." saves it', JSON.stringify(flow));
  const typed = await evalJs(`(async () => {
    document.querySelector('.tabs [data-tab="counter"]').click();
    const i = document.querySelector('#type-input'); i.focus(); i.value = '';
    for (const ch of 'Ravi two shirts Friday') document.execCommand('insertText', false, ch);
    await new Promise((r) => setTimeout(r, 2200));
    return { value: i.value, soon: document.querySelector('#type-form').classList.contains('sending-soon') };
  })()`);
  ok(typed.value === 'Ravi two shirts Friday' && !typed.soon, 'typing letter by letter waits for Enter', JSON.stringify(typed));
  await evalJs(`document.querySelector('#type-input').value = ''`);

  // Save tapped twice quickly makes one order, not two
  const orderCount = () => evalJs(`fetch('/api/state').then(r => r.json()).then(s => s.orders.length)`);
  n = await open(`${BASE}/?lang=en&say=${encodeURIComponent('Lakshmi two blouses ready Friday advance 300')}`);
  const before = await orderCount();
  await evalJs(`(() => { const b = document.querySelector('#draft button[type=submit]'); b.click(); b.click(); document.querySelector('#draft-form')?.requestSubmit(); })()`);
  await sleep(1000);
  ok(await orderCount() === before + 1, 'double save makes one order', `${before} -> ${await orderCount()}`);
  const after = await evalJs(`({ open: !!document.querySelector('#draft .saved [data-open-order]'), undo: !!document.querySelector('#draft .saved [data-action=undo]'),
    focus: document.activeElement?.dataset?.action })`);
  ok(after.open && after.undo, 'saved card offers Open order and Undo', JSON.stringify(after));
  ok(after.focus === 'close', 'focus moves to Next customer after save', JSON.stringify(after));
  // The order number to copy onto the cloth tag is shown big, and it is the new order's number
  const slip = await evalJs(`fetch('/api/state').then(r => r.json()).then(s => ({ shown: document.querySelector('#draft .slip-no')?.textContent,
    newest: String(Math.max(...s.orders.map(o => o.id))), seal: !!document.querySelector('#draft .seal') }))`);
  ok(slip.shown === slip.newest && !slip.seal, 'slip number shown after save', JSON.stringify(slip));
  // Undo removes the order just made, and its advance with it
  const moneyBefore = await evalJs(`fetch('/api/state').then(r => r.json()).then(s => s.collectedToday)`);
  await evalJs(`document.querySelector('#draft .saved [data-action=undo]').click()`);
  await sleep(800);
  const undone = await evalJs(`fetch('/api/state').then(r => r.json()).then(s => ({ n: s.orders.length, money: s.collectedToday, toast: document.querySelector('#toast').textContent }))`);
  ok(undone.n === before && undone.money === moneyBefore - 300, 'undo removes the new order and its advance', JSON.stringify(undone));

  // A missing customer is marked on the card itself, with the cursor put there
  n = await open(`${BASE}/?lang=en&say=${encodeURIComponent('Lakshmi two blouses ready Friday advance 300')}`);
  await evalJs(`(() => { const sel = document.querySelector('#draft [data-k=customer]'); sel.value = ''; sel.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(200);
  await evalJs(`document.querySelector('#draft button[type=submit]').click()`);
  await sleep(800);
  const invalid = await evalJs(`({ marked: document.querySelector('#draft [data-k=customer]')?.getAttribute('aria-invalid'), focused: document.activeElement?.dataset?.k,
    announce: document.querySelector('#announce').textContent })`);
  ok(invalid.marked === 'true' && invalid.focused === 'customer', 'missing customer is marked and focused', JSON.stringify(invalid));
  ok(/customer/i.test(invalid.announce), 'missing customer is announced', JSON.stringify(invalid));
  // The refused save above is a 400 on purpose; only script errors count here.
  const scriptErrs = errorsSince(n).filter((e) => e.params.entry?.source !== 'network');
  ok(!scriptErrs.length, 'no page errors in save checks', JSON.stringify(scriptErrs.map((e) => e.params)).slice(0, 600));

  // Saying "save" while a draft is open saves it; "रद्द" drops it. (Typed here: the mic needs a person.)
  for (const [lang, say, word, saves] of [['hi', 'मीना ने 100 रुपये नकद दिए', 'सेव करो', true], ['te', 'మీనా 100 ఇచ్చారు', 'సేవ్', true], ['hi', 'मीना ने 50 दिए', 'रद्द', false]]) {
    n = await open(`${BASE}/?lang=${lang}&say=${encodeURIComponent(say)}`);
    ok(await evalJs(`!!document.querySelector('#draft .hint')`), `${lang} voice hint shown`);
    await evalJs(`document.querySelector('#type-input').value = ${JSON.stringify(word)}; document.querySelector('#type-form').requestSubmit()`);
    await sleep(800);
    const after = await evalJs(`({ saved: !!document.querySelector('#draft .saved'), hidden: document.querySelector('#draft').hidden })`);
    ok(saves ? after.saved : after.hidden, `${lang} "${word}" by voice`, JSON.stringify(after));
  }

  // A close name is shown for checking, and "+ New customer" takes the name that was heard
  n = await open(`${BASE}/?lang=hi&say=${encodeURIComponent('Fathimah ne 300 diye')}`);
  const closeName = await evalJs(`({ warn: document.querySelector('#draft .warn')?.textContent ?? '', name: document.querySelector('#draft [data-k=customer]')?.selectedOptions[0]?.text ?? '',
    heard: document.querySelector('#draft .heard')?.textContent ?? '' })`);
  ok(closeName.warn.includes('Fatima') && closeName.name.startsWith('Fatima') && closeName.heard.includes('Fathimah'), 'close name warning (hi)', JSON.stringify(closeName));
  // On a new order, "+ New customer" carries the name that was heard
  n = await open(`${BASE}/?lang=en&say=${encodeURIComponent('Fathimah one blouse')}`);
  const addNew = await evalJs(`document.querySelector('#draft [data-k=customer] option[value=new]')?.text ?? ''`);
  ok(addNew.includes('Fathimah'), 'new customer option takes the heard name', addNew);

  // Typing box, tabs, language switch, reset
  await evalJs(`sessionStorage.removeItem('draft')`); // no card left open from the checks above
  n = await open(`${BASE}/?lang=en`);
  await evalJs(`document.querySelector('#type-input').value = 'How much does Meena owe?'; document.querySelector('#type-form').requestSubmit()`);
  await sleep(800);
  ok((await evalJs(`document.querySelector('#draft .answer')?.textContent`))?.includes('Meena'), 'typing box works');
  await evalJs(`document.querySelector('#examples .chip').click()`);
  await sleep(800);
  ok((await evalJs(`document.querySelector('#draft h2')?.textContent`)) === 'New order', 'example chip works');
  for (const tab of await evalJs(`[...document.querySelectorAll('.tabs [data-tab]')].map(b => b.dataset.tab)`)) {
    await evalJs(`document.querySelector('.tabs [data-tab="${tab}"]').click()`);
    ok(await evalJs(`!document.querySelector('#tab-${tab}').hidden`), `tab ${tab}`);
    await shot(`tab-${tab}`);
  }
  for (const lang of ['te', 'hi', 'ta', 'kn', 'en']) {
    await evalJs(`document.querySelector('#lang-btn').click(); document.querySelector('#lang-pop [data-pop-lang="${lang}"]').click()`);
    ok(await evalJs(`document.documentElement.lang`) === lang, `switch to ${lang}`);
  }
  // The language menu: each language in its own script with its English name, the current one ticked
  await evalJs(`document.querySelector('.tabs [data-tab="home"]').click(); document.querySelector('#lang-btn').click()`);
  const langMenu = await evalJs(`(() => { const p = document.querySelector('#lang-pop'); const r = p.getBoundingClientRect();
    return { open: !p.hidden, n: p.querySelectorAll('[data-pop-lang]').length, ticked: p.querySelector('[aria-checked="true"]')?.dataset.popLang, te: p.querySelector('[data-pop-lang="te"]').textContent.trim(),
      expanded: document.querySelector('#lang-btn').getAttribute('aria-expanded'), inView: r.right <= innerWidth && r.width > 0, focused: document.activeElement?.dataset.popLang }; })()`);
  await evalJs(`document.querySelector('#lang-pop').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  ok(langMenu.open && langMenu.n === 11 && langMenu.ticked === 'en' && /తెలుగు\s*Telugu/.test(langMenu.te) && langMenu.expanded === 'true' && langMenu.inView && langMenu.focused === 'en'
    && await evalJs(`document.querySelector('#lang-pop').hidden`), 'the language menu lists each language with its English name, ticks the current one, and Escape closes it', JSON.stringify(langMenu));
  // "What can I say?" opens the examples; picking one closes it and runs it
  await evalJs(`document.querySelector('[data-tab="counter"]').click(); document.querySelector('#open-examples').click()`);
  ok(await evalJs(`document.querySelector('#examples-dialog').open`), 'examples dialog opens');
  await evalJs(`[...document.querySelectorAll('#examples .chip')].find(c => c.textContent.includes('paid')).click()`);
  await sleep(800);
  ok(await evalJs(`!document.querySelector('#examples-dialog').open && document.querySelector('#draft h2')?.textContent === 'Payment'`), 'example from dialog runs');

  // An order opens from the Today list; its stage changes with a tap; a payment is recorded
  const firstId = await evalJs(`(() => { const b = document.querySelector('#tab-counter .today [data-open-order]'); b.click(); return b.dataset.openOrder; })()`);
  const paidBefore = await evalJs(`fetch('/api/state').then(r => r.json()).then(s => s.orders.find(o => o.id === ${Number(firstId)}).paid)`);
  await sleep(300);
  const sheetOrder = await evalJs(`({ open: document.querySelector('#sheet').open, stages: document.querySelectorAll('#sheet [data-set-stage]').length, id: ${Number(firstId)} })`);
  ok(sheetOrder.open && sheetOrder.stages >= 5, 'order sheet opens', JSON.stringify(sheetOrder));
  await evalJs(`document.querySelector('#sheet .stepper [data-set-stage="ready"]').click()`);
  await sleep(800);
  ok(await evalJs(`document.querySelector('#sheet .stepper .current')?.dataset.setStage === 'ready'`), 'stage changed by tap');
  ok(await evalJs(`!!document.querySelector('#sheet a.wa[href*="wa.me/91"]')`), 'WhatsApp in order sheet');
  await evalJs(`(() => { const f = document.querySelector('#sheet [data-pay]'); f.amount.value = 50; f.requestSubmit(); })()`);
  await sleep(800);
  const bal = await evalJs(`fetch('/api/state').then(r => r.json()).then(s => s.orders.find(o => o.id === ${Number(sheetOrder.id)}).paid)`);
  ok(bal === paidBefore + 50, 'payment recorded from sheet', `${paidBefore} -> ${bal}`);
  // Cancelling an order takes two taps
  const cancelId = Number(sheetOrder.id);
  const statusOf = (oid) => evalJs(`fetch('/api/state').then(r => r.json()).then(s => s.orders.find(o => o.id === ${oid}).status)`);
  await evalJs(`document.querySelector('#sheet [data-set-stage="cancelled"]').click()`);
  await sleep(500);
  ok(await evalJs(`document.querySelector('#sheet [data-set-stage="cancelled"]').classList.contains('armed')`) && await statusOf(cancelId) !== 'cancelled', 'cancel asks again');
  await evalJs(`document.querySelector('#sheet [data-set-stage="cancelled"]').click()`);
  await sleep(800);
  ok(await statusOf(cancelId) === 'cancelled', 'second tap cancels the order');
  // A tap on the panel may reopen it (a deliberate tap sends reopen)
  await evalJs(`document.querySelector('#sheet .stepper [data-set-stage="stitching"]').click()`);
  await sleep(800);
  ok(await statusOf(cancelId) === 'stitching', 'stage tap reopens a cancelled order');
  await evalJs(`document.querySelector('#sheet [data-close]').click()`);
  ok(await evalJs(`!document.querySelector('#sheet').open`), 'sheet closes');

  // A long dictation on the Counter: one card with each dress's measurements and notes. Saved, the
  // order shows them, and its bill for the customer has the items and money but not the measurements.
  await open(`${BASE}/?lang=te#counter`);
  const dictation = 'స్వాతి, మొత్తం రెండు dresses. First dress top length 15, నడుము 30, sleeve 10, back neck deep. Second dress top length 40, భుజం 14';
  await evalJs(`document.querySelector('#type-input').value = ${JSON.stringify(dictation)}; document.querySelector('#type-form').requestSubmit()`);
  await sleep(900);
  const dict = await evalJs(`({ groups: [...document.querySelectorAll('#draft .sheet-group h4')].map((h) => h.textContent), inputs: document.querySelectorAll('#draft .sheet-row input').length,
    notes: document.querySelectorAll('#draft .sheet-note').length, save: !!document.querySelector('#draft button[type=submit]'),
    note: document.querySelector('#draft .sheet-note')?.textContent ?? '', labels: [...document.querySelectorAll('#draft .sheet-label')].map((l) => l.textContent),
    said: document.querySelector('#draft .story .heard q')?.textContent ?? '', read: document.querySelector('#draft .story-read')?.textContent ?? '',
    hint: document.querySelector('#draft .draft-foot .hint')?.textContent ?? '' })`);
  ok(dict.groups.join() === 'డ్రెస్ 1,డ్రెస్ 2' && dict.inputs === 5 && dict.notes === 1 && dict.save, 'dictation card groups measurements by dress', JSON.stringify(dict));
  // Said half in English, shown wholly in Telugu; a style note is the part and, in brackets, how it should be
  ok(dict.note === 'వెనుక మెడ: (డీప్)' && dict.labels.join() === 'టాప్ పొడవు,నడుము,స్లీవ్,టాప్ పొడవు,భుజం' && !/[a-z]/i.test(dict.labels.join('') + dict.note), 'the sheet is all in the language spoken', JSON.stringify(dict));
  // The voice story: the words as spoken, then what was understood, then the form
  ok(dict.said === dictation && dict.read.includes('స్వాతి') && dict.read.includes('వెనుక మెడ: (డీప్)') && dict.hint.includes('అవును'), 'the card tells the voice story and asks for a spoken yes', JSON.stringify(dict));
  await evalJs(`document.querySelector('#draft .sheet-row input').value = '16'; document.querySelector('#draft .sheet-row.note [data-action="remove-sheet"]').click()`);
  await sleep(200);
  ok(await evalJs(`document.querySelectorAll('#draft .sheet-note').length === 0 && document.querySelector('#draft .sheet-row input').value === '16'`), 'a dictated row can be corrected or removed');
  await evalJs(`document.querySelector('#draft-form').requestSubmit()`);
  await sleep(900);
  await evalJs(`document.querySelector('#draft .saved [data-open-order]').click()`);
  await sleep(400);
  const ord = await evalJs(`({ groups: document.querySelectorAll('#sheet .sheet-group').length, first: document.querySelector('#sheet .sheet-group dd')?.textContent ?? '', bill: !!document.querySelector('#sheet [data-action="invoice"]') })`);
  ok(ord.groups === 2 && ord.first.startsWith('16') && ord.bill, 'saved order shows the dictated measurements', JSON.stringify(ord));
  await evalJs(`document.querySelector('#sheet [data-action="invoice"]').click()`);
  await sleep(300);
  const inv = await evalJs(`(() => { const d = document.querySelector('#invoice'); const r = d.getBoundingClientRect();
    return { open: d.open, rows: d.querySelectorAll('tbody tr').length, measures: d.textContent.includes('Top length'), fits: r.left >= 0 && r.right <= innerWidth + 0.5 }; })()`);
  ok(inv.open && inv.rows === 1 && !inv.measures && inv.fits, 'the bill shows items and money, not measurements', JSON.stringify(inv));
  await evalJs(`document.querySelector('#invoice [data-invoice="close"]').click(); document.querySelector('#sheet').close()`);
  await open(`${BASE}/?lang=en#counter`); // the checks below read English text

  // A customer opens from the Customers table, with measurements
  await evalJs(`document.querySelector('[data-tab="customers"]').click()`);
  await evalJs(`[...document.querySelectorAll('#customers-table tr[data-open-customer]')].find(r => r.textContent.includes('Lakshmi')).click()`);
  await sleep(300);
  ok(await evalJs(`document.querySelector('#sheet').open && document.querySelectorAll('#sheet .kv dd').length >= 6`), 'customer sheet with measurements');
  await evalJs(`document.querySelector('#sheet').close()`);

  // Reset asks for a second tap
  await evalJs(`document.querySelector('[data-tab="settings"]').click(); document.querySelector('#reset').click()`);
  ok(await evalJs(`document.querySelector('#reset').classList.contains('armed')`), 'reset asks again');
  await evalJs(`document.querySelector('#reset').click()`);
  await sleep(800);
  ok(await evalJs(`fetch('/api/state').then(r => r.json()).then(s => s.orders.every(o => o.status !== 'cancelled') && s.orders.length === ${seed.orders.length})`), 'second tap resets');
  // Sarvam without a key: the choice is kept (the cloud is used again once it is there), it says why, and
  // the line under the box says this phone listens meanwhile
  await evalJs(`const m = document.querySelector('#speech-mode'); m.value = 'sarvam'; m.dispatchEvent(new Event('change'))`);
  ok(await evalJs(`document.querySelector('#speech-mode').value === 'sarvam' && /isn't ready, so this phone is listening/.test(document.querySelector('#toast').textContent)`), 'Sarvam without a key: the choice is kept, said in plain words');
  ok(await evalJs(`(() => { const n = document.querySelector('#speech-standin'); return Boolean(n && !n.hidden && n.textContent.trim()); })()`), 'the line under the box says this phone listens meanwhile');
  ok(await evalJs(`[...document.querySelectorAll('#speech-mode option')].map(o => o.textContent).join('|').includes('Sarvam')`), 'Sarvam is listed in Settings');
  // Mic with no speech support in headless Chrome must not crash
  await evalJs(`document.querySelector('#mic').click()`);
  await sleep(500);
  ok(!errorsSince(n).filter((e) => !JSON.stringify(e).includes('speech')).length, 'no errors in typing/tabs/lang/reset/mic', JSON.stringify(errorsSince(n).map((e) => e.params)).slice(0, 800));

  // ---- Money owed, undo, edits and prices. The data was just reset: order 2 (Anjali) is ready and owes 500.
  const state = () => evalJs(`fetch('/api/state').then(r => r.json())`);
  const orderOf = async (oid) => (await state()).orders.find((o) => o.id === oid);
  n = await open(`${BASE}/?lang=en`);

  // Delivering an order that still owes money asks first, inside the panel
  await evalJs(`document.querySelector('#tab-counter .today [data-open-order="2"]').click()`);
  await sleep(300);
  await evalJs(`document.querySelector('#sheet .stepper [data-set-stage="delivered"]').click()`);
  await sleep(700);
  const ask = await evalJs(`({ text: document.querySelector('#sheet .confirm')?.textContent ?? '', take: !!document.querySelector('#sheet [data-action="take-payment"]') })`);
  ok(ask.text.includes('₹500') && ask.take && (await orderOf(2)).status === 'ready', 'deliver with money owed asks first', JSON.stringify(ask));
  await evalJs(`document.querySelector('#sheet [data-action="take-payment"]').click()`);
  await sleep(200);
  ok(await evalJs(`document.activeElement?.name === 'amount' && !!document.activeElement.closest('#sheet [data-pay]')`), 'Take payment goes to the payment box');
  await evalJs(`document.querySelector('#sheet .stepper [data-set-stage="delivered"]').click()`);
  await sleep(700);
  await evalJs(`document.querySelector('#sheet [data-action="deliver-anyway"]').click()`);
  await sleep(800);
  const delivered = await orderOf(2);
  ok(delivered.status === 'delivered' && delivered.balance === 500, 'Deliver anyway delivers and keeps the balance', JSON.stringify(delivered));
  // The toast sits above the open panel, and its Undo puts the stage back
  const toastTop = await evalJs(`(() => { const el = document.querySelector('#toast'); const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { shown: !el.hidden && r.height > 0, inSheet: !!el.closest('#sheet'), onTop: el.contains(hit), undo: !el.querySelector('.toast-action').hidden }; })()`);
  ok(toastTop.shown && toastTop.onTop && toastTop.undo, 'toast shows above the panel with Undo', JSON.stringify(toastTop));
  await evalJs(`document.querySelector('#toast .toast-action').click()`);
  await sleep(800);
  ok((await orderOf(2)).status === 'ready', 'Undo on the toast restores the stage');
  await evalJs(`document.querySelector('#sheet').close()`);

  // The same question from a spoken sentence, on the draft card
  n = await open(`${BASE}/?lang=en&say=${encodeURIComponent('Order 2 is delivered')}`);
  await evalJs(`document.querySelector('#draft button[type=submit]').click()`);
  await sleep(800);
  ok(await evalJs(`!!document.querySelector('#draft .confirm [data-action="deliver-anyway"]')`) && (await orderOf(2)).status === 'ready', 'voice deliver with money owed asks on the card');
  await evalJs(`document.querySelector('#draft [data-action="deliver-anyway"]').click()`);
  await sleep(800);
  ok((await orderOf(2)).status === 'delivered' && await evalJs(`!!document.querySelector('#draft .saved')`), 'voice Deliver anyway saves');

  // Delivered but unpaid still counts as owed: Customers, Owes money filter, total
  await evalJs(`document.querySelector('[data-tab="customers"]').click(); document.querySelector('#customer-filter [data-filter="owes"]').click()`);
  await sleep(200);
  const owesView = await evalJs(`({ rows: [...document.querySelectorAll('#customers-table tbody tr')].map(r => ({ name: r.querySelector('.lead strong').textContent, due: Number(r.querySelector('td.due').textContent.replace(/[^0-9]/g, '')) })),
    total: document.querySelector('#owed-total').textContent })`);
  const dues = owesView.rows.map((r) => r.due);
  ok(owesView.rows.length > 0 && dues.every((d) => d > 0) && dues.every((d, i) => i === 0 || dues[i - 1] >= d)
    && owesView.rows.some((r) => r.name.startsWith('Anjali') && r.due === 500), 'Owes money filter lists owers, largest first, delivered-unpaid included', JSON.stringify(owesView));
  ok(owesView.total.includes(`₹${dues.reduce((a, b) => a + b, 0).toLocaleString('en-IN')}`), 'Owes money shows the total owed', JSON.stringify(owesView));
  await evalJs(`document.querySelector('#customer-filter [data-filter="all"]').click(); document.querySelector('[data-tab="counter"]').click()`);

  // A payment can be undone from the saved card
  const before2 = await state();
  n = await open(`${BASE}/?lang=en&say=${encodeURIComponent('Fatima paid 100')}`);
  await evalJs(`document.querySelector('#draft button[type=submit]').click()`);
  await sleep(800);
  ok(await evalJs(`!!document.querySelector('#draft .saved [data-action="undo-payment"]')`), 'saved payment offers Undo');
  await evalJs(`document.querySelector('#draft .saved [data-action="undo-payment"]').click()`);
  await sleep(800);
  const after2 = await state();
  ok(after2.collectedToday === before2.collectedToday && after2.payments.length === before2.payments.length, 'payment undo takes the money back', `${before2.collectedToday} -> ${after2.collectedToday}`);

  // Today's money opens a list of today's payments, each of which can be undone
  n = await open(`${BASE}/?lang=en&say=${encodeURIComponent('Meena paid 50')}`);
  await evalJs(`document.querySelector('#draft button[type=submit]').click()`);
  await sleep(800);
  await evalJs(`document.querySelector('#money-today').click()`);
  await sleep(300);
  const paySheet = await evalJs(`({ open: document.querySelector('#sheet').open, rows: document.querySelectorAll('#sheet .pay-list li').length,
    text: document.querySelector('#sheet .pay-list')?.textContent ?? '', money: document.querySelector('#money-today').textContent })`);
  ok(paySheet.open && paySheet.rows >= 1 && paySheet.text.includes('Meena') && paySheet.money.includes(`₹${(await state()).collectedToday.toLocaleString('en-IN')}`), "today's payments sheet lists the payment", JSON.stringify(paySheet));
  const sheetMoney = (await state()).collectedToday;
  await evalJs(`document.querySelector('#sheet [data-undo-payment]').click()`); // the newest, Meena's 50
  await sleep(800);
  ok((await state()).collectedToday === sheetMoney - 50 && await evalJs(`document.querySelectorAll('#sheet .pay-list li').length === ${paySheet.rows - 1}`), "undo from today's payments sheet");
  await evalJs(`document.querySelector('#sheet').close()`);

  // Edit an order: its items change, the old ones keep their price
  await evalJs(`document.querySelector('#tab-counter [data-open-order="1"]').click()`);
  await sleep(300);
  await evalJs(`document.querySelector('#sheet [data-action="edit-order"]').click()`);
  await sleep(300);
  ok(await evalJs(`!document.querySelector('#sheet').open && /#1/.test(document.querySelector('#draft h2')?.textContent)`), 'Edit turns the order into a card');
  await evalJs(`document.querySelector('#draft [data-action="add-item"]').click()`);
  await sleep(200);
  await evalJs(`(() => { const sel = [...document.querySelectorAll('#draft [data-k="serviceId"]')].at(-1); sel.value = [...sel.options].find(o => o.text.startsWith('Blouse')).value; sel.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(200);
  await evalJs(`document.querySelector('#draft button[type=submit]').click()`);
  await sleep(800);
  const edited = await orderOf(1);
  ok(edited.items.length === 2 && await evalJs(`document.querySelector('#draft .slip-no')?.textContent === '1'`), 'edit order changes the items', JSON.stringify(edited.items));

  // A price changes with a tap on it; orders already taken keep theirs
  await evalJs(`document.querySelector('[data-tab="prices"]').click()`);
  const kurtiBefore = (await orderOf(1)).items[0].price;
  await evalJs(`document.querySelector('#prices-table [data-price-of]').click()`);
  await evalJs(`(() => { const i = document.querySelector('#prices-table .rate-input'); i.value = '999'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
  await sleep(800);
  const priced = await state();
  ok(priced.services[0].price === 999 && (await orderOf(1)).items[0].price === kurtiBefore && await evalJs(`document.querySelector('#prices-table').textContent.includes('₹999')`), 'price edit saves', String(priced.services[0].price));

  // "Add maggi 14 rupees", typed at the Counter: an add card (never an order or a payment), and after Save the
  // Prices tab lists it. Several in one sentence are one card, saved together.
  await evalJs(`document.querySelector('[data-tab="counter"]').click()`);
  await evalJs(`document.querySelector('#type-input').value = 'add maggi 14 rupees'; document.querySelector('#type-form').requestSubmit()`);
  await sleep(900);
  const addCard = await evalJs(`({ title: document.querySelector('#draft h2')?.textContent, name: document.querySelector('#draft [data-k="itemName"]')?.value, price: document.querySelector('#draft [data-k="price"]')?.value, save: Boolean(document.querySelector('#draft button[type=submit]')) })`);
  ok(addCard.title === 'New item' && addCard.name === 'Maggi' && addCard.price === '14' && addCard.save, '"add maggi 14 rupees" opens an add card', JSON.stringify(addCard));
  ok(!(await state()).services.some((s) => s.name_en === 'Maggi'), 'nothing is on the list before Save');
  await evalJs(`document.querySelector('#draft button[type=submit]').click()`);
  await sleep(900);
  await evalJs(`document.querySelector('[data-tab="prices"]').click()`);
  await sleep(300);
  ok(await evalJs(`document.querySelector('#prices-table').textContent.includes('Maggi') && document.querySelector('#prices-table').textContent.includes('₹14')`), 'after Save the Prices tab lists Maggi at ₹14');
  await evalJs(`document.querySelector('[data-tab="counter"]').click()`);
  await evalJs(`document.querySelector('#type-input').value = 'add parle-g 10 and maggi 16'; document.querySelector('#type-form').requestSubmit()`);
  await sleep(900);
  const listCard = await evalJs(`({ title: document.querySelector('#draft h2')?.textContent, rows: document.querySelectorAll('#draft .price-rows > li').length, body: document.querySelector('#draft .price-rows')?.textContent ?? '' })`);
  ok(listCard.title === 'Add to price list' && listCard.rows === 2 && /Now ₹14/.test(listCard.body), 'several items: one card, the one on the list shown with its price now', JSON.stringify(listCard));
  await evalJs(`document.querySelector('#draft button[type=submit]').click()`);
  await sleep(900);
  const listed = (await state()).services;
  ok(listed.some((s) => s.name_en === 'Parle-g' && s.price === 10) && listed.some((s) => s.name_en === 'Maggi' && s.price === 16), 'both saved together');

  // The look: no capitals-only labels, no letter-spacing, no " · " strings
  const shouting = await evalJs(`[...document.querySelectorAll('body *')].filter(e => { const c = getComputedStyle(e); return c.textTransform === 'uppercase' || (c.letterSpacing !== 'normal' && c.letterSpacing !== '0px'); }).map(e => e.className || e.tagName).slice(0, 10)`);
  ok(!shouting.length, 'no uppercase or letter-spaced text', JSON.stringify(shouting));
  const dots = [];
  for (const [label, url] of [['counter', `${BASE}/?lang=en&say=${encodeURIComponent('Lakshmi two blouses ready Friday advance 300')}`], ['payment', `${BASE}/?lang=en&say=${encodeURIComponent('Priya paid 200')}`]]) {
    await open(url);
    for (const tab of ['home', 'counter', 'orders', 'customers', 'prices', 'settings']) {
      await evalJs(`document.querySelector('.tabs [data-tab="${tab}"]').click()`);
      const txt = await evalJs(`document.body.innerText + [...document.querySelectorAll('option')].map(o => o.text).join('|')`);
      if (txt.includes(' · ')) dots.push(`${label}/${tab}`);
    }
  }
  await evalJs(`document.querySelector('.tabs [data-tab="counter"]').click(); document.querySelector('#tab-counter .today [data-open-order]').click()`);
  await sleep(300);
  if ((await evalJs(`document.querySelector('#sheet').innerText`)).includes(' · ')) dots.push('order panel');
  ok(!dots.length, 'no " · " in visible text (en)', JSON.stringify(dots));
  await evalJs(`document.querySelector('#sheet').close()`);

  // Dark mode: with no theme chosen in the app, the phone's own dark setting is followed (on every page); a theme
  // chosen in the app wins over it. The wine buttons keep readable text.
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }, s);
  await evalJs(`localStorage.removeItem('theme')`);
  await open(`${BASE}/?lang=en`);
  ok(await evalJs(`document.documentElement.dataset.theme === 'dark' && getComputedStyle(document.body).backgroundColor === 'rgb(29, 25, 28)' && document.querySelector('#theme-mode').value === 'dark' && localStorage.getItem('theme') === null`), 'a dark device is followed when no theme is chosen, and nothing is stored for it');
  const otherPages = {};
  for (const page of ['/under-the-hood', '/suppliers', '/admin']) { await open(`${BASE}${page}`); otherPages[page] = await evalJs(`document.documentElement.dataset.theme`); }
  ok(Object.values(otherPages).every((x) => x === 'dark'), 'the other pages follow the dark device too', JSON.stringify(otherPages));
  await evalJs(`localStorage.setItem('theme', 'light')`);
  await open(`${BASE}/?lang=en`);
  ok(await evalJs(`document.documentElement.dataset.theme === 'light' && getComputedStyle(document.body).backgroundColor === 'rgb(245, 243, 244)'`), 'light chosen in the app stays light on a dark device');
  await evalJs(`localStorage.setItem('theme', 'dark')`);
  await open(`${BASE}/?lang=en&say=${encodeURIComponent('Lakshmi two blouses ready Friday advance 300')}`);
  const contrast = await evalJs(`(() => {
    const rgb = (c) => c.match(/[\\d.]+/g).slice(0, 3).map(Number);
    const lum = (c) => { const [r, g, b] = rgb(c).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const ratio = (el) => { const c = getComputedStyle(el); const a = lum(c.color), b = lum(c.backgroundColor); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
    return { save: ratio(document.querySelector('#draft button[type=submit]')), mic: ratio(document.querySelector('#mic')), dark: getComputedStyle(document.body).backgroundColor };
  })()`);
  ok(contrast.save >= 4.5 && contrast.mic >= 4.5 && contrast.dark !== 'rgb(245, 243, 244)', 'dark mode: primary button text contrast at least 4.5:1', JSON.stringify(contrast));
  await shot('dark-draft');
  await evalJs(`localStorage.removeItem('theme')`);
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] }, s);
  const flowErrs = errorsSince(n).filter((e) => e.params.entry?.source !== 'network');
  ok(!flowErrs.length, 'no page errors in the new flows', JSON.stringify(flowErrs.map((e) => e.params)).slice(0, 600));

  // ---- For staff who are not looking at the screen. What is "said" is caught instead of played.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.__said = []; speechSynthesis.speak = (u) => window.__said.push(u.text);' }, s);

  // A spoken sentence makes the card quietly; the speaker button reads it back, asking for a yes
  n = await open(`${BASE}/?lang=en&say=${encodeURIComponent('Fatima paid 500 on UPI')}`);
  ok((await evalJs(`window.__said.join(' | ')`)) === '', 'a spoken sentence makes the card without reading it back', await evalJs(`window.__said.join(' | ')`));
  await evalJs(`document.querySelector('#draft [data-action="read-card"]').click()`);
  await sleep(400);
  const readBackSaid = await evalJs(`window.__said.join(' | ')`);
  ok(/Fatima/.test(readBackSaid) && /save/i.test(readBackSaid) && readBackSaid.includes('500'), 'the speaker button reads the card back, asking for a yes', readBackSaid);

  // "Read it back": the open card is said again in full and nothing changes; after the save, the
  // saved order is said; the sentence after that is simply the next order.
  await open(`${BASE}/?lang=en&say=${encodeURIComponent('Lakshmi, two blouses, ready Friday, advance 300. Chest 34, waist 30')}`);
  const typeIt = async (words) => { await evalJs(`document.querySelector('#type-input').value = ${JSON.stringify(words)}; document.querySelector('#type-form').requestSubmit()`); await sleep(800); };
  const saidBefore = await evalJs(`window.__said.length`);
  const ordersBefore = await orderCount();
  await typeIt('Read it back.');
  const again = await evalJs(`({ n: window.__said.length, last: window.__said.at(-1) ?? '', title: document.querySelector('#draft h2')?.textContent, saved: !!document.querySelector('#draft .saved'),
    button: !!document.querySelector('#draft [data-action="read-card"]') })`);
  ok(again.n === saidBefore + 1 && /Lakshmi/.test(again.last) && /34/.test(again.last) && /30/.test(again.last) && /save/i.test(again.last) && again.title === 'New order' && !again.saved && again.button
    && await orderCount() === ordersBefore, '"read it back" says the open card in full and changes nothing', JSON.stringify(again));
  await evalJs(`document.querySelector('#draft [data-action="read-card"]').click()`);
  await sleep(300);
  ok(await evalJs(`window.__said.length`) === saidBefore + 2, 'the card has a Read to me button');
  await typeIt('save');
  ok(await orderCount() === ordersBefore + 1, 'the card saves after being read back');
  await typeIt('tell me the order');
  const toldBack = await evalJs(`({ last: window.__said.at(-1) ?? '', saved: !!document.querySelector('#draft .saved'), button: !!document.querySelector('#draft .saved [data-action="read-saved"]'),
    hint: document.querySelector('#draft .saved-hint')?.textContent ?? '' })`);
  ok(/Lakshmi/.test(toldBack.last) && /2 /.test(toldBack.last) && /300/.test(toldBack.last) && /34/.test(toldBack.last) && toldBack.saved && toldBack.button && /read it back/i.test(toldBack.hint)
    && await orderCount() === ordersBefore + 1, 'the saved order is told back when asked', JSON.stringify(toldBack));
  await typeIt('Meena, one blouse');
  ok(await evalJs(`document.querySelector('#draft h2')?.textContent === 'New order' && !document.querySelector('#draft .saved')`) && await orderCount() === ordersBefore + 1, 'the next sentence is the next order');
  await evalJs(`document.querySelector('#draft [data-action="close"]')?.click()`);
  await open(`${BASE}/?lang=te#counter`);
  await typeIt('మళ్ళీ చెప్పు');
  ok(await evalJs(`!document.querySelector('#draft h2') || document.querySelector('#draft').hidden`), 'asked with nothing to read, no card is made');

  // The Counter as a conversation: each thing heard lands on the screen in writing — not said back —
  // and it listens again; "stop hearing me" ends it and everything said becomes one form, quietly.
  // (What the mic "hears" is given here; the voice is caught, and finishes at once.)
  const talk = async (heard) => {
    await open(`${BASE}/?lang=en#counter`);
    await evalJs(`document.querySelector('#draft [data-action="close"]')?.click()`); // no card left open from the talk before
    await sleep(200);
    await evalJs(`window.__said = []; speechSynthesis.speak = (u) => { window.__said.push(u.text); setTimeout(() => u.onend?.(), 10); };
      window.__q = ${JSON.stringify(heard)}; window.__hear = async () => { await new Promise((r) => setTimeout(r, 30)); return window.__q.shift() ?? ''; }; document.querySelector('#mic').click()`);
    await sleep(2500);
    return evalJs(`({ said: window.__said, title: document.querySelector('#draft h2')?.textContent ?? '', qty: document.querySelector('#draft [data-k=qty]')?.value ?? '',
      advance: document.querySelector('#draft [data-k=advance]')?.value ?? '', who: document.querySelector('#draft [data-k=customer]')?.selectedOptions[0]?.textContent ?? '',
      pressed: document.querySelector('#mic').getAttribute('aria-pressed'), heard: document.querySelector('#draft .story .heard q')?.textContent ?? '', left: window.__q.length })`);
  };
  const conv = await talk(['Lakshmi, two blouses, ready Friday', 'advance 300', 'Stop hearing me, stop taking them.', 'this is never heard']);
  ok(/listening/i.test(conv.said[0] ?? '') && !conv.said.some((s) => /Lakshmi|advance/i.test(s)), 'the counter listens without saying back what it hears', JSON.stringify(conv.said));
  ok(conv.title === 'New order' && conv.qty === '2' && conv.advance === '300' && /Lakshmi/.test(conv.who) && conv.heard === 'Lakshmi, two blouses, ready Friday advance 300' && conv.pressed === 'false' && conv.left === 1,
    '"stop hearing me" ends the listening and makes one form of all that was said', JSON.stringify(conv));
  ok(!conv.said.some((s) => /save|yes/i.test(s)), 'the form appears in writing, read aloud only when the speaker button asks', JSON.stringify(conv.said));
  const tail = await talk(['Meena, one blouse, advance 200. Okay, stop it.']);
  ok(tail.title === 'New order' && tail.advance === '200' && tail.heard === 'Meena, one blouse, advance 200.', 'an order that ends in "stop" is taken without the stop', JSON.stringify(tail));
  const none = await talk(['stop']);
  ok(none.title === '' && /did not hear/i.test(none.said.at(-1) ?? '') && none.pressed === 'false', 'stop with nothing said makes no form and says so', JSON.stringify(none));
  const quiet = await talk(['Fatima paid 500 on UPI']);
  ok(quiet.title !== '' && !quiet.said.some((s) => /Fatima/.test(s)) && quiet.pressed === 'false', 'silence after speaking ends the listening and makes the form, quietly', JSON.stringify(quiet));

  // A short sentence with a card open corrects that card instead of starting a new one
  await open(`${BASE}/?lang=en&say=${encodeURIComponent('Lakshmi, two blouses, one with zig zag, ready Friday, advance 300')}`);
  const qtyBefore = await evalJs(`[...document.querySelectorAll('#draft [data-k=qty]')].map(i => i.value).join(',')`);
  await evalJs(`document.querySelector('#type-input').value = 'advance 500'; document.querySelector('#type-form').requestSubmit()`);
  await sleep(800);
  const fixed = await evalJs(`({ advance: document.querySelector('#draft [data-k=advance]')?.value, qty: [...document.querySelectorAll('#draft [data-k=qty]')].map(i => i.value).join(','),
    title: document.querySelector('#draft h2')?.textContent, lit: !!document.querySelector('#draft .field.changed [data-k=advance]') })`);
  ok(fixed.advance === '500' && fixed.qty === qtyBefore && fixed.title === 'New order' && fixed.lit, 'a spoken correction changes just that field, highlighted', JSON.stringify({ qtyBefore, ...fixed }));

  // The saved new order offers its slip on WhatsApp, with the order number and what is still due
  await evalJs(`document.querySelector('#draft button[type=submit]').click()`);
  await sleep(800);
  const slipWa = await evalJs(`(() => { const a = document.querySelector('#draft .saved a.wa'); if (!a) return null;
    return { text: new URL(a.href).searchParams.get('text'), id: document.querySelector('#draft .slip-no')?.textContent, label: a.textContent }; })()`);
  const slipDue = slipWa ? (await orderOf(Number(slipWa.id))).balance : null;
  ok(slipWa && slipWa.text.includes(`Order no. ${slipWa.id}`) && slipWa.text.includes(`due ₹${slipDue?.toLocaleString('en-IN')}`) && /slip/i.test(slipWa.label),
    'WhatsApp slip has the order number and the amount due', JSON.stringify({ ...slipWa, slipDue }));

  // The mic shows the listening language and switches it
  await open(`${BASE}/?lang=en`);
  ok(await evalJs(`document.querySelector('#lang-pill').textContent.trim() === 'English' && document.querySelector('#lang-menu').hidden`), 'mic shows the listening language');
  await evalJs(`document.querySelector('#lang-pill').click(); document.querySelector('#lang-menu [data-pick-lang="ta"]').click()`);
  ok(await evalJs(`document.documentElement.lang === 'ta' && document.querySelector('#lang-pill').textContent.trim() === 'தமிழ்' && document.querySelector('#lang-btn-text').textContent === 'தமிழ்'`), 'mic language switch changes the language');

  // Not understood: try again in another language
  await open(`${BASE}/?lang=en&say=${encodeURIComponent('the weather is lovely')}`);
  const retry = await evalJs(`[...document.querySelectorAll('#draft .retry-langs [data-lang]')].map(b => b.dataset.lang).join(',')`);
  await evalJs(`document.querySelector('#draft .retry-langs [data-lang="te"]').click()`);
  await sleep(300);
  ok(retry === 'te,hi,ta,kn,bn,mr,gu,ml,pa,or' && await evalJs(`document.documentElement.lang === 'te' && localStorage.getItem('lang') === 'te'`), '"Try again in" switches the language', retry);

  // ---- Home, navigation, theme
  await fetch(`${BASE}/api/sample-data`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{}' });
  await open(`${BASE}/?lang=en`);
  ok(await evalJs(`location.pathname === '/' && !location.hash && !document.querySelector('#tab-home').hidden && document.querySelector('#page-title').textContent.startsWith('Good')`), 'Home is the first page, with a greeting');
  // Today's money is counted in the page from today's payments
  const moneyCheck = await evalJs(`fetch('/api/state').then(r => r.json()).then(s => { const d = new Date(); const today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const sum = s.payments.filter(p => p.paidOn === today).reduce((a, p) => a + p.amount, 0);
    return { sum, home: document.querySelector('#home-money').textContent, counter: document.querySelector('#money-today').textContent }; })`);
  ok(moneyCheck.home.includes(`₹${moneyCheck.sum.toLocaleString('en-IN')}`) && moneyCheck.counter.includes(`₹${moneyCheck.sum.toLocaleString('en-IN')}`), "today's money is computed from today's payments", JSON.stringify(moneyCheck));
  // Home counts open the matching list
  const dueNow = await evalJs(`fetch('/api/state').then(r => r.json()).then(s => { const d = new Date(); const today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    return s.orders.filter(o => !['delivered', 'cancelled', 'ready'].includes(o.status) && o.dueDate === today).length; })`);
  const tileN = await evalJs(`Number(document.querySelector('#home-tiles [data-day-filter="dueToday"] .tile-n').textContent)`);
  await evalJs(`document.querySelector('#home-tiles [data-day-filter="dueToday"]').click()`);
  const dueList = await evalJs(`({ tab: !document.querySelector('#tab-orders').hidden, path: location.pathname, chip: !document.querySelector('#order-chip').hidden, rows: document.querySelectorAll('#orders-table tbody tr').length })`);
  ok(dueList.tab && dueList.path === '/orders' && dueList.chip && dueList.rows === dueNow && tileN === dueNow, 'Due today count opens the due-today orders', JSON.stringify({ dueNow, tileN, ...dueList }));
  await evalJs(`history.back()`);
  await sleep(300);
  await evalJs(`document.querySelector('#home-tiles [data-day-filter="ready"]').click()`);
  const readyList = await evalJs(`[...document.querySelectorAll('#orders-table tbody tr')].map(r => r.querySelector('.badge').className)`);
  ok(readyList.length > 0 && readyList.every((c) => c.includes('st-ready')), 'Ready count opens the ready orders', JSON.stringify(readyList));
  await evalJs(`document.querySelector('#order-chip')?.click()`);
  await evalJs(`history.back()`);
  await sleep(300);
  await evalJs(`document.querySelector('#home-collect').click()`);
  ok(await evalJs(`!document.querySelector('#tab-customers').hidden && document.querySelector('#customer-filter [data-filter="owes"]').getAttribute('aria-pressed') === 'true'`), 'To collect opens the customers who owe');
  await evalJs(`document.querySelector('#customer-filter [data-filter="all"]').click()`);
  // Back and Forward move between tabs; an address with #tab opens that tab
  await evalJs(`document.querySelector('.tabs [data-tab="orders"]').click(); document.querySelector('.tabs [data-tab="prices"]').click()`);
  await evalJs(`history.back()`);
  await sleep(300);
  ok(await evalJs(`location.pathname === '/orders' && !document.querySelector('#tab-orders').hidden && document.querySelector('.tabs [data-tab="orders"]').getAttribute('aria-current') === 'page'`), 'Back goes to the previous tab');
  await a11yChecks();
  // Orders stand newest arrival first; "By customer" folds them into one folder per customer, and back
  await open(`${BASE}/?lang=en#orders`);
  const newest = await evalJs(`fetch('/api/state').then(r => r.json()).then(s => {
    const want = s.orders.slice().sort((a, b) => (b.createdOn ?? '').localeCompare(a.createdOn ?? '') || b.id - a.id).map(o => o.id);
    const got = [...document.querySelectorAll('#orders-table tbody tr')].map(r => Number(r.dataset.openOrder));
    return { same: JSON.stringify(got) === JSON.stringify(want), got, want };
  })`);
  ok(newest.same, 'Orders stand newest arrival first', JSON.stringify(newest));
  await evalJs(`document.querySelector('#group-orders').click()`);
  const folded = await evalJs(`fetch('/api/state').then(r => r.json()).then(s => {
    const folders = [...document.querySelectorAll('#orders-table .order-folder')];
    const d = folders[0]; d.open = true;
    const id = Number(d.dataset.folder);
    const want = s.orders.filter(o => o.customerId === id).sort((a, b) => (b.createdOn ?? '').localeCompare(a.createdOn ?? '') || b.id - a.id).map(o => o.id);
    const got = [...d.querySelectorAll('tbody tr')].map(r => Number(r.dataset.openOrder));
    return { folders: folders.length, customers: new Set(s.orders.map(o => o.customerId ?? o.customer)).size,
      head: d.querySelector('.folder-name strong').textContent,
      countRight: d.querySelector('.folder-meta').textContent.startsWith(want.length === 1 ? '1 order' : want.length + ' orders'),
      inside: JSON.stringify(got) === JSON.stringify(want), pressed: document.querySelector('#group-orders').getAttribute('aria-pressed') };
  })`);
  ok(folded.folders > 1 && folded.folders === folded.customers && folded.pressed === 'true', 'By customer folds the list into one folder per customer', JSON.stringify(folded));
  ok(folded.head.length > 0 && folded.countRight, "A folder's head shows the name and how many orders", JSON.stringify(folded));
  ok(folded.inside, "Inside a folder are that customer's orders, newest first", JSON.stringify(folded));
  await evalJs(`document.querySelector('#group-orders').click()`);
  ok(await evalJs(`document.querySelectorAll('#orders-table .order-folder').length === 0 && document.querySelectorAll('#orders-table tbody tr').length > 0`), 'Switched off, the one list by date returns');
  await open(`${BASE}/?lang=en#settings`);
  ok(await evalJs(`!document.querySelector('#tab-settings').hidden && document.querySelector('#page-title').textContent === 'Settings'`), 'a #settings link opens Settings');
  await open(`${BASE}/?lang=en&say=${encodeURIComponent('Meena paid 50')}#orders`);
  ok(await evalJs(`!document.querySelector('#tab-counter').hidden && location.pathname === '/counter' && !!document.querySelector('#draft h2')`), 'a ?say= link lands on the Counter');
  // Theme: starts as the device is set (light here), the header button switches light and dark, and the choice is kept
  await open(`${BASE}/?lang=en`);
  const bg = () => evalJs(`getComputedStyle(document.documentElement).getPropertyValue('--bg').trim().toUpperCase()`);
  const bgLight = await bg();
  const startTheme = await evalJs(`document.documentElement.dataset.theme`);
  await evalJs(`document.querySelector('#theme-btn').click()`);
  const bgDark = await bg();
  await open(`${BASE}/?lang=en`);
  const kept = { theme: await evalJs(`document.documentElement.dataset.theme`), bg: await bg(), select: await evalJs(`document.querySelector('#theme-mode').value`) };
  ok(startTheme === 'light' && bgLight === '#F5F3F4' && bgDark === '#1D191C' && kept.theme === 'dark' && kept.bg === '#1D191C' && kept.select === 'dark', 'theme switch changes the colours and is kept after reload', JSON.stringify({ startTheme, bgLight, bgDark, kept }));
  ok(await evalJs(`[...document.querySelectorAll('#theme-mode option')].map((o) => o.value).join() === 'light,dark'`), 'theme offers only light and dark');
  await evalJs(`(() => { const m = document.querySelector('#theme-mode'); m.value = 'light'; m.dispatchEvent(new Event('change')); })()`);
  ok(await evalJs(`document.documentElement.dataset.theme === 'light' && localStorage.getItem('theme') === 'light'`), 'choosing light in Settings is kept');

  // Stale cards: a "still due" question goes once the money is taken in the panel
  await open(`${BASE}/?lang=en&say=${encodeURIComponent('Order 2 is delivered')}`);
  await evalJs(`document.querySelector('#draft button[type=submit]').click()`);
  await sleep(800);
  const asked = await evalJs(`!!document.querySelector('#draft .confirm')`);
  await evalJs(`document.querySelector('#draft [data-action="take-payment"]').click()`);
  await sleep(300);
  await evalJs(`document.querySelector('#sheet [data-pay]').requestSubmit()`);
  await sleep(800);
  ok(asked && await evalJs(`!document.querySelector('#draft .confirm') && !!document.querySelector('#draft h2')`), 'the still-due question goes when the order is paid elsewhere');
  await evalJs(`document.querySelector('#sheet').close()`);
  // ...and a saved payment card closes when that payment is taken back from today's list
  await open(`${BASE}/?lang=en&say=${encodeURIComponent('Fatima paid 100')}`);
  await evalJs(`document.querySelector('#draft button[type=submit]').click()`);
  await sleep(800);
  const payId = await evalJs(`document.querySelector('#draft .saved [data-action="undo-payment"]')?.dataset.id`);
  await evalJs(`document.querySelector('#money-today').click()`);
  await sleep(300);
  await evalJs(`document.querySelector('#sheet [data-undo-payment="${payId}"]').click()`);
  await sleep(800);
  ok(payId && await evalJs(`document.querySelector('#draft').hidden`), 'a saved payment card closes when its payment is undone elsewhere', String(payId));
  await evalJs(`document.querySelector('#sheet').close()`);
  // A card for an order by number says whose it is
  await open(`${BASE}/?lang=en&say=${encodeURIComponent('Order 3 is ready')}`);
  ok((await evalJs(`document.querySelector('#draft [data-who]')?.textContent ?? ''`)).startsWith('Fatima'), 'an order-number card shows the customer');

  // First run: nothing remembered and no ?lang=, so the language is asked once, then the welcome once
  await evalJs(`localStorage.clear()`);
  await open(`${BASE}/`);
  const pick = await evalJs(`({ open: document.querySelector('#lang-pick').open, n: document.querySelectorAll('#lang-pick [data-pick-lang]').length })`);
  await evalJs(`document.querySelector('#lang-pick [data-pick-lang="hi"]').click()`);
  await sleep(200);
  ok(pick.open && pick.n === 11 && await evalJs(`!document.querySelector('#lang-pick').open && document.documentElement.lang === 'hi' && localStorage.getItem('lang') === 'hi'`), 'first run asks the language and a tap sets it', JSON.stringify(pick));
  const welcome = await evalJs(`({ open: document.querySelector('#welcome').open, steps: document.querySelectorAll('#welcome .steps li').length, tries: document.querySelectorAll('#welcome-examples .chip').length })`);
  await evalJs(`document.querySelector('#welcome [data-welcome="start"]').click()`);
  await sleep(200);
  ok(welcome.open && welcome.steps === 3 && welcome.tries === 3 && await evalJs(`!document.querySelector('#welcome').open && !document.querySelector('#tab-home').hidden`), 'welcome shows after the language, Start goes Home', JSON.stringify(welcome));
  await open(`${BASE}/`);
  ok(await evalJs(`!document.querySelector('#lang-pick').open && !document.querySelector('#welcome').open && document.documentElement.lang === 'hi'`), 'the language and the welcome are asked only once');
  const voiceErrs = errorsSince(n).filter((e) => e.params.entry?.source !== 'network' && !JSON.stringify(e).includes('speech'));
  ok(!voiceErrs.length, 'no page errors in the voice and language checks', JSON.stringify(voiceErrs.map((e) => e.params)).slice(0, 600));

  // ---- Voice navigation, order extras, photos, tailors, notifying, settings and install
  await fetch(`${BASE}/api/sample-data`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{}' });
  const st = () => evalJs(`fetch('/api/state').then(r => r.json())`);
  const todayStr = await evalJs(`(() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })()`);
  // A parse reply put in place of the server's, to show what the page does with it
  const stubParse = (draft) => evalJs(`(() => { const f = window.__realFetch ?? window.fetch; window.__realFetch = f;
    window.fetch = (u, i) => String(u).includes('/api/counter/understand') ? Promise.resolve(new Response(JSON.stringify({ draft: ${JSON.stringify(draft)} }), { headers: { 'content-type': 'application/json' } })) : f(u, i); })()`);
  const typeSay = async (text) => { await evalJs(`document.querySelector('#type-input').value = ${JSON.stringify(text)}; document.querySelector('#type-form').requestSubmit()`); await sleep(700); };
  await evalJs(`sessionStorage.removeItem('draft')`);
  n = await open(`${BASE}/?lang=en`);

  // Going somewhere by voice: no card, the list or panel opens
  await stubParse({ intent: 'navigate', target: 'orders', filter: 'ready', text: 'show ready orders' });
  await typeSay('show ready orders');
  ok(await evalJs(`!document.querySelector('#tab-orders').hidden && document.querySelector('#order-filter [data-filter="ready"]').getAttribute('aria-pressed') === 'true' && document.querySelector('#draft').hidden`), 'voice navigation opens the filtered list');
  const lakshmi = (await st()).customers.find((c) => c.name.startsWith('Lakshmi'));
  await stubParse({ intent: 'navigate', target: 'customers', customer: { id: lakshmi.id, name: lakshmi.name }, show: 'measurements', text: 'Lakshmi measurements' });
  await typeSay('Lakshmi measurements');
  ok(await evalJs(`document.querySelector('#sheet').open && !!document.querySelector('#sheet #sheet-measures')`), 'voice navigation opens a customer at the measurements');
  await evalJs(`document.querySelector('#sheet').close()`);

  // A card open, the big mic tapped: the card is not lost. The tap asks what was meant, and the card's own mic lights up.
  const blouse = (await st()).services.find((s) => s.key === 'blouse');
  await stubParse({ intent: 'new_order', text: 'Lakshmi 2 blouses', customer: { id: lakshmi.id, name: lakshmi.name }, candidates: [], items: [{ serviceId: blouse.id, key: 'blouse', kind: 'garment', price: blouse.price, qty: 2 }], dueDate: null, advance: null, missing: [] });
  await typeSay('Lakshmi 2 blouses');
  ok(await evalJs(`!document.querySelector('#draft').hidden && document.querySelector('#draft .card-mic')?.textContent.trim() === 'Change this by voice'`), 'the card carries its own mic, which says what it does');
  await evalJs(`document.querySelector('#mic').click()`);
  await sleep(300);
  const choice = await evalJs(`({ shown: !!document.querySelector('#mic-choice'), text: document.querySelector('#mic-choice p')?.textContent ?? '', lit: document.querySelector('#draft .card-mic')?.classList.contains('spotlight'),
    pressed: document.querySelector('#mic').getAttribute('aria-pressed'), card: !document.querySelector('#draft').hidden, buttons: [...document.querySelectorAll('#mic-choice [data-choice]')].map((b) => b.dataset.choice) })`);
  ok(choice.shown && /A card is still open/.test(choice.text) && /mic on the card/.test(choice.text) && choice.lit && choice.pressed !== 'true' && choice.card && choice.buttons.join() === 'update,save-new,back',
    'the big mic with a card open asks: change it, save then new, or back; the card mic is lit and nothing listens yet', JSON.stringify(choice));
  await evalJs(`document.querySelector('#mic-choice [data-choice="back"]').click()`);
  await sleep(200);
  ok(await evalJs(`!document.querySelector('#mic-choice') && !document.querySelector('#draft').hidden && document.querySelector('#draft [data-k=qty]').value === '2'`), '"back to the card" closes the question and keeps the card');
  await evalJs(`document.querySelector('#mic-choice')?.remove(); document.querySelector('#draft [data-action="close"]').click()`);
  await sleep(200);

  // A repeat order says which order it copies
  await stubParse({ intent: 'new_order', repeatOf: 3, customer: { id: lakshmi.id, name: lakshmi.name, phone: lakshmi.phone }, items: [{ serviceId: 1, qty: 1 }], text: 'Lakshmi same as last time', missing: [] });
  await typeSay('Lakshmi same as last time');
  ok((await evalJs(`document.querySelector('#draft .note')?.textContent ?? ''`)).includes('Same as order #3'), 'repeat card says which order it copies');
  await evalJs(`window.fetch = window.__realFetch`);

  // Discount and trial date on the card, saved with the order
  n = await open(`${BASE}/?lang=en&say=${encodeURIComponent('Lakshmi two blouses ready Friday advance 300')}`);
  await evalJs(`document.querySelector('#draft [data-action="add-discount"]').click()`);
  await evalJs(`(() => { const i = document.querySelector('#draft [data-k="discount"]'); i.value = '50'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(200);
  const totalLine = await evalJs(`document.querySelector('#draft [data-total]').textContent`);
  ok(totalLine === '₹700 − ₹50 = ₹650', 'discount shows as items − discount = total', totalLine);
  await evalJs(`document.querySelector('#draft [data-action="add-trial"]').click()`);
  await evalJs(`(() => { const i = document.querySelector('#draft [data-k="trialDate"]'); i.value = '${todayStr}'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(200);
  const tailorOnCard = await evalJs(`document.querySelectorAll('#draft [data-k="tailorId"] option').length`);
  await evalJs(`document.querySelector('#draft button[type=submit]').click()`);
  await sleep(900);
  const newId = Number(await evalJs(`document.querySelector('#draft .slip-no')?.textContent`));
  const newOrder = (await st()).orders.find((o) => o.id === newId);
  ok(newOrder?.discount === 50 && newOrder.total === 650 && newOrder.trialDate === todayStr, 'discount and trial date are saved', JSON.stringify(newOrder && { d: newOrder.discount, t: newOrder.total, tr: newOrder.trialDate }));
  ok(tailorOnCard >= 3, 'the order card offers the tailors', String(tailorOnCard));
  ok(await evalJs(`!document.querySelector('#sec-trial').hidden && !!document.querySelector('#home-tiles [data-day-filter="trialToday"]')`), 'a trial today shows in Today and on Home');

  // Cash, UPI and card split of today's money
  await evalJs(`document.querySelector('#money-today').click()`);
  await sleep(300);
  // (the 300 in cash taken above, with the sample's own cash taken today)
  const cashToday = (await st()).payments.filter((p) => p.paidOn === todayStr && p.method === 'cash').reduce((n, p) => n + p.amount, 0);
  const cashSaid = `Cash ₹${await evalJs(`(${cashToday}).toLocaleString('en-IN')`)}`;
  ok(cashToday >= 300 && (await evalJs(`document.querySelector('#sheet [data-split]')?.textContent ?? ''`)).includes(cashSaid) && (await evalJs(`document.querySelector('#home-split').textContent`)).includes(cashSaid), "today's money is split by how it was paid", cashSaid);
  await evalJs(`document.querySelector('#sheet').close()`);

  // The order's history, and reading it out
  await evalJs(`document.querySelector('[data-open-order="${newId}"]').click()`);
  await sleep(300);
  ok(await evalJs(`!!document.querySelector('#sheet [data-trial]') && document.querySelector('#sheet .lines').textContent.includes('−₹50')`), 'panel shows the trial date and the discount');
  await evalJs(`document.querySelector('#sheet .timeline summary').click()`);
  await sleep(600);
  const tl = await evalJs(`[...document.querySelectorAll('#sheet .tl li')].map(l => l.textContent)`);
  ok(tl.some((l) => l.includes('Taken by voice')) && tl.some((l) => l.includes('₹300 paid')), 'the order history lists what happened', JSON.stringify(tl));
  await evalJs(`window.__said.length = 0; document.querySelector('#sheet [data-action="read-order"]').click()`);
  const readOut = await evalJs(`window.__said.join(' ')`);
  ok(readOut.includes('Lakshmi') && readOut.includes('Received') && readOut.includes('₹350 due'), 'Read this to me speaks the order', readOut);

  // A photo: made smaller in the page, uploaded, shown, removed
  await evalJs(`(async () => { const c = document.createElement('canvas'); c.width = 3000; c.height = 2000; const x = c.getContext('2d'); x.fillStyle = '#89234b'; x.fillRect(0, 0, 3000, 2000);
    window.__sent = null; const f = window.fetch; window.fetch = (u, i) => { if (String(u).includes('/api/orders/') && String(u).endsWith('/photos')) window.__sent = i.body; return f(u, i); };
    const blob = await new Promise(r => c.toBlob(r, 'image/png')); const dt = new DataTransfer(); dt.items.add(new File([blob], 'cloth.png', { type: 'image/png' }));
    const input = document.querySelector('#sheet [data-photo-for]'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(2000);
  const shrunk = await evalJs(`(async () => { const b = window.__sent; if (!b) return null; const img = await createImageBitmap(b); return { type: b.type, w: img.width, h: img.height }; })()`);
  const withPhoto = (await st()).orders.find((o) => o.id === newId);
  ok(shrunk?.type === 'image/jpeg' && shrunk.w === 1280 && shrunk.h === 853 && withPhoto.photos.length === 1, 'photo is shrunk to 1280px JPEG and saved', JSON.stringify(shrunk));
  await evalJs(`document.querySelector('#sheet [data-photo]').click()`);
  await sleep(300);
  ok(await evalJs(`document.querySelector('#photo-view').open && document.querySelector('#photo-full').src.includes('/photos/')`), 'a thumbnail opens the photo full size');
  await evalJs(`document.querySelector('#photo-remove').click()`);
  await sleep(800);
  ok((await st()).orders.find((o) => o.id === newId).photos.length === 0 && await evalJs(`!document.querySelector('#photo-view').open`), 'a photo can be removed');

  // Tailors: assign in the panel, filter in Orders, add in Settings
  const salma = (await st()).tailors.find((x) => x.name === 'Salma');
  await evalJs(`(() => { const s = document.querySelector('#sheet [data-assign]'); s.value = '${salma.id}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(800);
  ok((await st()).orders.find((o) => o.id === newId).tailorId === salma.id, 'an order is given to a tailor from the panel');
  await evalJs(`document.querySelector('#sheet').close(); document.querySelector('.tabs [data-tab="orders"]').click(); document.querySelector('#order-filter [data-filter="all"]').click()`);
  await evalJs(`(() => { const s = document.querySelector('#tailor-filter'); s.value = '${salma.id}'; s.dispatchEvent(new Event('change')); })()`);
  const salmaRows = await evalJs(`[...document.querySelectorAll('#orders-table tbody tr')].map(r => Number(r.dataset.openOrder))`);
  const salmaOrders = (await st()).orders.filter((o) => o.tailorId === salma.id).map((o) => o.id);
  ok(salmaRows.length === salmaOrders.length && salmaRows.every((id) => salmaOrders.includes(id)), 'Orders can be filtered by tailor', JSON.stringify({ salmaRows, salmaOrders }));
  await evalJs(`(() => { const s = document.querySelector('#tailor-filter'); s.value = ''; s.dispatchEvent(new Event('change')); })()`);
  await evalJs(`document.querySelector('.tabs [data-tab="settings"]').click(); document.querySelector('#tailor-name').value = 'Kiran'; document.querySelector('#tailor-form').requestSubmit()`);
  await sleep(800);
  ok((await st()).tailors.some((x) => x.name === 'Kiran') && (await evalJs(`document.querySelector('#tailor-list').textContent`)).includes('Kiran'), 'a tailor is added in Settings');

  // Tell customers their order is ready: Send opens WhatsApp and marks it
  await evalJs(`document.querySelector('.tabs [data-tab="home"]').click()`);
  const notifyLine = await evalJs(`document.querySelector('#home-notify').hidden ? '' : document.querySelector('#home-notify').textContent`);
  await evalJs(`document.querySelector('#home-notify').click()`);
  await sleep(300);
  const waHref = await evalJs(`document.querySelector('#sheet [data-notify]')?.href ?? ''`);
  await evalJs(`document.addEventListener('click', (e) => e.preventDefault(), { capture: true, once: true }); document.querySelector('#sheet [data-notify]').click()`);
  await sleep(800);
  const told = (await st()).orders.find((o) => o.status === 'ready');
  ok(/ready, not told yet/.test(notifyLine) && waHref.startsWith('https://wa.me/91') && told.notifiedOn === todayStr && await evalJs(`!!document.querySelector('#sheet .sent')`), 'ready orders not told: Send opens WhatsApp and ticks the row', JSON.stringify({ notifyLine, waHref: waHref.slice(0, 30), notified: told.notifiedOn }));
  await evalJs(`document.querySelector('#sheet').close()`);

  // Bigger text is kept
  await evalJs(`document.querySelector('.tabs [data-tab="settings"]').click(); (() => { const s = document.querySelector('#text-size'); s.value = 'large'; s.dispatchEvent(new Event('change')); })()`);
  await open(`${BASE}/?lang=en&fresh=2#settings`);
  ok(await evalJs(`document.documentElement.dataset.size === 'large' && document.querySelector('#text-size').value === 'large'`), 'bigger text is applied and kept');
  await evalJs(`(() => { const s = document.querySelector('#text-size'); s.value = 'normal'; s.dispatchEvent(new Event('change')); })()`);

  // Backup and restore
  const backupText = await evalJs(`fetch('/api/backup').then(r => r.text())`);
  ok(JSON.parse(backupText).app === 'VyapariHelp', 'backup gives a VyapariHelp file');
  await evalJs(`(() => { const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(backupText)}], 'vyaparihelp-backup.json', { type: 'application/json' }));
    const i = document.querySelector('#restore-file'); i.files = dt.files; i.dispatchEvent(new Event('change')); })()`);
  await sleep(300);
  await evalJs(`document.querySelector('#tailor-name').value = 'Temp'; document.querySelector('#tailor-form').requestSubmit()`);
  await sleep(700);
  const beforeRestore = (await st()).tailors.length;
  ok(await evalJs(`!document.querySelector('#restore-go').hidden`), 'a chosen backup file asks before replacing the data');
  await evalJs(`document.querySelector('#restore-go').click()`);
  await sleep(1000);
  const afterRestore = (await st()).tailors;
  ok(beforeRestore === afterRestore.length + 1 && !afterRestore.some((x) => x.name === 'Temp'), 'restore puts the backup back', `${beforeRestore} -> ${afterRestore.length}`);

  // Owner PIN: set it, then an owner-only change asks for it (a wrong one asks again)
  await evalJs(`document.querySelector('#pin-new').value = '1234'; document.querySelector('#pin-form').requestSubmit()`);
  await sleep(800);
  ok((await st()).owner.pinSet === true && await evalJs(`!document.querySelector('#pin-remove').hidden`), 'owner PIN is set from Settings');
  await open(`${BASE}/?lang=en&fresh=1#prices`); // a new page: the PIN given in Settings is no longer in memory
  await evalJs(`document.querySelector('#prices-table [data-price-of]').click()`);
  await evalJs(`(() => { const i = document.querySelector('#prices-table .rate-input'); i.value = '377'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
  await sleep(600);
  const asked1 = await evalJs(`document.querySelector('#pin-dialog').open`);
  await evalJs(`document.querySelector('#pin-input').value = '0000'; document.querySelector('#pin-dialog button[value=ok]').click()`);
  await sleep(600);
  const asked2 = await evalJs(`({ open: document.querySelector('#pin-dialog').open, msg: document.querySelector('#pin-msg').textContent })`);
  await evalJs(`document.querySelector('#pin-input').value = '1234'; document.querySelector('#pin-dialog button[value=ok]').click()`);
  await sleep(800);
  ok(asked1 && asked2.open && /not right/.test(asked2.msg) && (await st()).services[0].price === 377, 'an owner-only change asks for the PIN, again when wrong', JSON.stringify({ asked1, asked2 }));
  // With a PIN set, Edit asks for it when tapped, not at Save
  await open(`${BASE}/?lang=en&fresh=4#counter`);
  await evalJs(`document.querySelector('#tab-counter .today [data-open-order]').click()`);
  await sleep(300);
  await evalJs(`document.querySelector('#sheet [data-action="edit-order"]').click()`);
  await sleep(300);
  const editAsk = await evalJs(`document.querySelector('#pin-dialog').open`);
  await evalJs(`document.querySelector('#pin-input').value = '1234'; document.querySelector('#pin-dialog button[value=ok]').click()`);
  await sleep(500);
  ok(editAsk && (await evalJs(`document.querySelector('#draft h2')?.textContent ?? ''`)).startsWith('Edit order'), 'Edit asks for the owner PIN when tapped');
  await evalJs(`document.querySelector('#draft [data-action="close"]')?.click()`);
  await evalJs(`document.querySelector('.tabs [data-tab="settings"]').click(); document.querySelector('#pin-remove').click()`);
  await sleep(800);
  ok((await st()).owner.pinSet === false, 'owner PIN is removed with the PIN kept for 10 minutes');

  // A tailor said by name: a small card that gives the order to them; "Salma's orders" filters the list
  await open(`${BASE}/?lang=en&fresh=5`);
  await stubParse({ intent: 'assign_tailor', orderId: 3, tailorName: 'Ravi', text: 'give order 3 to Ravi', missing: [] });
  await typeSay('give order 3 to Ravi');
  const assignTitle = await evalJs(`document.querySelector('#draft h2')?.textContent`);
  await evalJs(`document.querySelector('#draft button[type=submit]').click()`);
  await sleep(800);
  const ravi = (await st()).tailors.find((x) => x.name === 'Ravi');
  ok(assignTitle === 'Give order #3 to Ravi' && (await st()).orders.find((o) => o.id === 3).tailorId === ravi.id, 'a spoken "give to Ravi" card saves the tailor', assignTitle);
  await stubParse({ intent: 'navigate', target: 'orders', tailor: 'Salma', text: 'Salma orders' });
  await typeSay('Salma orders');
  ok(await evalJs(`!document.querySelector('#tab-orders').hidden && document.querySelector('#tailor-filter').selectedOptions[0]?.textContent === 'Salma'`), 'voice navigation can filter by tailor');
  await evalJs(`window.fetch = window.__realFetch; (() => { const s = document.querySelector('#tailor-filter'); s.value = ''; s.dispatchEvent(new Event('change')); })()`);
  // Measurements name the garment, not the stitching job
  await evalJs(`document.querySelector('.tabs [data-tab="customers"]').click()`);
  const chips = await evalJs(`[...document.querySelectorAll('#customers-table .mchip')].map(c => c.textContent)`);
  ok(chips.includes('Blouse') && !chips.some((c) => /stitching/i.test(c)), 'measurement tags show the garment only', JSON.stringify(chips));
  // Home: a delivered order says so, not its old ready date
  await evalJs(`document.querySelector('.tabs [data-tab="home"]').click()`);
  // (an order row of one handed over: a busy demo's Recent is today's work, with the job done while the customer waited)
  const handedOver = JSON.stringify((await st()).orders.filter((o) => o.status === 'delivered').map((o) => o.id));
  const deliveredRow = await evalJs(`[...document.querySelectorAll('#home-recent li')].find(li => li.querySelector('.oid') && ${handedOver}.includes(Number(li.querySelector('[data-open-order]').dataset.openOrder)))?.querySelector('.row-meta')?.textContent ?? ''`);
  ok(deliveredRow.includes('Delivered') && !deliveredRow.includes('Ready on'), 'Home recent: a delivered order says Delivered', deliveredRow);
  // A Home filter's chip sits on its own row, so the search box keeps its width
  await evalJs(`document.querySelector('#home-tiles [data-day-filter="dueToday"]').click()`);
  const searchW = await evalJs(`document.querySelector('#order-search').getBoundingClientRect().width`);
  ok(searchW >= 300, 'the Orders search keeps its width with a filter chip', String(searchW));
  await evalJs(`document.querySelector('#order-chip').click()`);

  // Menswear: the price list in three groups, and a measurement card that shows the garment's own fields
  await open(`${BASE}/?lang=en&fresh=3#prices`);
  const groups = await evalJs(`[...document.querySelectorAll('#prices-table .rate-group h2')].map(h => h.textContent)`);
  const menList = await evalJs(`[...document.querySelectorAll('#prices-table .rate-group')][1]?.textContent ?? ''`);
  ok(JSON.stringify(groups) === JSON.stringify(['Women', 'Men', 'Extra work']) && menList.includes('Shirt') && !menList.includes('Blouse'), 'price list is grouped Women, Men, Extra work', JSON.stringify(groups));
  await open(`${BASE}/?lang=en&say=${encodeURIComponent('Priya Reddy blouse chest 34 waist 30 length 15 shoulder 14')}`);
  const blouseKeys = await evalJs(`[...document.querySelectorAll('#draft .measure-grid [data-k]')].map(i => i.dataset.k)`);
  await evalJs(`(() => { const g = document.querySelector('#draft [data-k="garment"]'); g.value = 'pant'; g.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(200);
  const pant = await evalJs(`({ keys: [...document.querySelectorAll('#draft .measure-grid [data-k]')].map(i => i.dataset.k), chest: document.querySelector('#draft [data-k="m_chest"]')?.value,
    labels: [...document.querySelectorAll('#draft .measure-grid .field > span')].map(s => s.textContent) })`);
  ok(!blouseKeys.includes('m_thigh') && pant.keys.slice(0, 6).join() === 'm_waist,m_hip,m_length,m_thigh,m_knee,m_bottom' && pant.chest === '34' && pant.labels.includes('Bottom'),
    "measurement card shows the garment's fields and keeps what was said", JSON.stringify({ blouseKeys, pant }));

  // Installable: manifest, PNG icons, service worker
  const pwa = await evalJs(`(async () => { const m = await fetch('/manifest.webmanifest').then(r => r.json()); const icon = await fetch('/icon-512.png');
    await new Promise(r => setTimeout(r, 500)); const reg = await navigator.serviceWorker.getRegistration();
    return { name: m.name, start: m.start_url, icons: m.icons.length, maskable: m.icons.some(i => i.purpose === 'maskable'), png: icon.headers.get('content-type'), sw: !!reg }; })()`);
  ok(pwa.name === 'VyapariHelp' && pwa.start === '/' && pwa.maskable && pwa.png === 'image/png' && pwa.sw, 'installable: manifest, icons and service worker', JSON.stringify(pwa));
  const extraErrs = errorsSince(n).filter((e) => e.params.entry?.source !== 'network' && !JSON.stringify(e).includes('speech'));
  ok(!extraErrs.length, 'no page errors in the order extras, settings and install checks', JSON.stringify(extraErrs.map((e) => e.params)).slice(0, 600));

  // ---- Shop Insights, on a wide screen: always beside the page
  await fetch(`${BASE}/api/sample-data`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{}' });
  await evalJs(`sessionStorage.clear()`);
  n = await open(`${BASE}/?lang=en&ask=1#home`);
  const dockGeo = () => evalJs(`(() => { const d = document.querySelector('#ask-dock').getBoundingClientRect(); const m = document.querySelector('.main-col').getBoundingClientRect();
    return { dockW: Math.round(d.width), dockLeft: Math.round(d.left), mainRight: Math.round(m.right), right: Math.round(d.right), vw: innerWidth,
      open: document.querySelector('.app').classList.contains('ask-open'), inDock: document.querySelector('#ask-box').parentElement.id === 'ask-dock',
      modal: document.querySelector('#ask-panel').open, homeBar: document.querySelector('.ask-home').getBoundingClientRect().height }; })()`);
  const homeDock = await dockGeo();
  ok(homeDock.open && homeDock.inDock && !homeDock.modal && homeDock.dockW >= 320 && homeDock.dockW <= 360 && homeDock.mainRight <= homeDock.dockLeft + 0.5 && homeDock.right <= homeDock.vw && homeDock.homeBar === 0,
    'wide screen: Ask is docked open on Home beside the page, nothing overlaps, no bar in the middle', JSON.stringify(homeDock));
  const tilesTop = await evalJs(`document.querySelector('#home-tiles').getBoundingClientRect().top`);
  const lastAnswer = `[...document.querySelectorAll('#ask-thread .bubble.a')].at(-1)`;
  const askIn = async (text) => { await evalJs(`document.querySelector('#ask-panel-input').value = ${JSON.stringify(text)}; document.querySelector('#ask-panel-form').requestSubmit()`); await sleep(800); };
  await evalJs(`[...document.querySelectorAll('#ask-panel-chips .ask-chip')].find(c => c.textContent === 'Tailor work').click()`);
  await sleep(800);
  const tailorAns = await evalJs(`(() => { const b = ${lastAnswer}; return { text: b?.querySelector('.ans')?.textContent ?? '', rows: b?.querySelectorAll('.ask-row').length ?? 0, inputFocused: document.activeElement?.id === 'ask-panel-input' }; })()`);
  ok(/Work in hand/.test(tailorAns.text) && tailorAns.rows >= 2 && tailorAns.inputFocused, 'a chip is answered with rows; the cursor goes back to the box', JSON.stringify(tailorAns));
  await askIn('how much this week');
  const moneyAns = await evalJs(`(() => { const b = ${lastAnswer}; return { text: b.querySelector('.ans')?.textContent ?? '', split: b.querySelector('.split')?.textContent ?? '' }; })()`);
  ok(/came in this week/.test(moneyAns.text) && /(Cash|UPI|Card) ₹/.test(moneyAns.split), 'a typed money question answers with the cash/UPI/card split', JSON.stringify(moneyAns));
  await askIn('where is order 2');
  const statusAns = await evalJs(`${lastAnswer}.querySelector('.ans')?.textContent ?? ''`);
  await evalJs(`${lastAnswer}.querySelector('[data-open-order="2"]').click()`);
  await sleep(300);
  ok(/Order 2 for Anjali Verma is ready/.test(statusAns) && await evalJs(`document.querySelector('#sheet').open`), 'an order question answers and its row opens the order', statusAns);
  await evalJs(`document.querySelector('#sheet').close()`);
  await askIn('which orders are late?');
  await askIn('who owes money?');
  // The newest question sits at the top of the thread, so its answer reads from the first line
  const atTop = await evalJs(`(() => { const th = document.querySelector('#ask-thread'); const q = [...th.querySelectorAll('.bubble.q')].at(-1);
    const d = q.getBoundingClientRect().top - th.getBoundingClientRect().top; const f = document.querySelector('#ask-panel-form').getBoundingClientRect();
    return { d: Math.round(d), scrolls: th.scrollHeight > th.clientHeight, formIn: f.bottom <= innerHeight }; })()`);
  ok(atTop.d >= 0 && atTop.d <= 24 && atTop.scrolls && atTop.formIn, 'the new question is scrolled to the top of the thread; the box stays in view', JSON.stringify(atTop));
  ok(await evalJs(`document.querySelector('#home-tiles').getBoundingClientRect().top`) === tilesTop, 'asking does not move Home');
  // Nothing / one wording, and the not-sure answer with its suggestions (answers put in place of the server's)
  await stubParse({ intent: 'question', text: 'money yesterday', answer: { key: 'rMoney', params: { amount: 0, period: 'yesterday', cash: 0, upi: 0, card: 0, n: 0 }, orderIds: [] } });
  await askIn('money yesterday');
  const zero1 = await evalJs(`${lastAnswer}.querySelector('.ans').textContent`);
  await stubParse({ intent: 'question', text: 'trials today', answer: { key: 'rTrials', params: { n: 0, date: todayStr }, orderIds: [] } });
  await askIn('trials today');
  const zero2 = await evalJs(`${lastAnswer}.querySelector('.ans').textContent`);
  await stubParse({ intent: 'question', text: 'blouses', answer: { key: 'rGarmentCount', params: { n: 3, orders: 1, key: 'blouse', period: 'month' }, orderIds: [] } });
  await askIn('blouses');
  const oneOrder = await evalJs(`${lastAnswer}.querySelector('.ans').textContent`);
  ok(zero1 === 'Nothing came in yesterday.' && /^No trials/.test(zero2) && /in 1 order\.$/.test(oneOrder) && ![zero1, zero2, oneOrder].some((x) => /^0 /.test(x)), 'nothing and one get their own wording', JSON.stringify([zero1, zero2, oneOrder]));
  await stubParse({ intent: 'question', text: 'weather', answer: { key: 'rNotSure', params: {}, orderIds: [] } });
  await askIn('how is the weather');
  ok(await evalJs(`/not sure/.test(${lastAnswer}.textContent) && ${lastAnswer}.querySelectorAll('.ask-chip').length === 6`), 'a question it is not sure about offers the suggestions');
  await evalJs(`window.fetch = window.__realFetch`);
  // Always open beside every page on a wide screen, with nothing to close it
  const openOn = [];
  for (const tab of ['home', 'counter', 'orders', 'customers', 'prices', 'settings']) {
    await evalJs(`document.querySelector('.tabs [data-tab="${tab}"]').click()`);
    const g = await dockGeo();
    if (!g.open || g.dockW < 320 || g.mainRight > g.dockLeft + 0.5) openOn.push(tab);
  }
  ok(!openOn.length && !await evalJs(`document.querySelector('#ask-close').getBoundingClientRect().width`), 'wide screen: Shop Insights is open beside every page and has no close button', JSON.stringify(openOn));
  ok(await evalJs(`document.querySelector('#ask-panel-title').textContent === 'Shop Insights' && /orders, payments/.test(document.querySelector('.ask-sub').textContent)`), 'the panel is headed Shop Insights, with where the answers come from');
  await evalJs(`document.querySelector('.tabs [data-tab="orders"]').click()`);
  const ordersFit = await evalJs(`(() => { const w = document.querySelector('#orders-table'); return { side: w.scrollWidth - w.clientWidth, shown: w.clientWidth > 0 }; })()`);
  ok(ordersFit.shown && ordersFit.side <= 0, 'Orders with Ask open fits without sideways scroll', JSON.stringify(ordersFit));
  await open(`${BASE}/?lang=en&ask=2#home`);
  const threadKept = await evalJs(`document.querySelectorAll('#ask-thread .bubble.q').length`);
  ok(threadKept === 9 && await evalJs(`document.querySelector('#ask-empty').hidden`), 'the thread is kept after a reload', String(threadKept));
  // Counter: with the panel open, the card still gets at least 520px
  await evalJs(`document.querySelector('.tabs [data-tab="counter"]').click()`);
  const card = await evalJs(`(() => { const c = document.querySelector('#tab-counter .counter-main').getBoundingClientRect(); const m = document.querySelector('.main-col').getBoundingClientRect(); const d = document.querySelector('#ask-dock').getBoundingClientRect();
    return { card: Math.round(c.width), overlap: m.right > d.left + 0.5 }; })()`);
  ok(card.card >= 520 && !card.overlap, 'Counter: beside Shop Insights the card keeps at least 520px', JSON.stringify(card));
  // An order typed in Ask is taken on the Counter
  await askIn('Lakshmi two blouses ready Friday');
  const looks = await evalJs(`${lastAnswer}.textContent`);
  await evalJs(`${lastAnswer}.querySelector('[data-ask-counter]').click()`);
  await sleep(900);
  ok(/That's an order/.test(looks) && await evalJs(`document.querySelector('#draft h2')?.textContent === 'New order'`), 'an order typed in Ask is taken on the Counter', looks);
  // A question answered on the Counter goes into Ask with "Ask more"
  await open(`${BASE}/?lang=en&say=${encodeURIComponent('Which orders are late?')}`);
  ok(await evalJs(`document.querySelector('#draft [data-action="ask-home"]').textContent.trim() === 'Ask more'`), 'the Counter answer card says "Ask more"');
  await evalJs(`document.querySelector('#draft [data-action="ask-home"]').click()`);
  await sleep(300);
  const carried = await evalJs(`({ open: document.querySelector('.app').classList.contains('ask-open'), q: [...document.querySelectorAll('#ask-thread .bubble.q')].at(-1)?.textContent ?? '' })`);
  ok(carried.open && /late/.test(carried.q), '"Ask more" opens Ask with the question in the thread', JSON.stringify(carried));
  await evalJs(`document.querySelector('#ask-clear').click()`);
  ok(await evalJs(`document.querySelectorAll('#ask-thread .bubble').length === 0 && document.querySelector('#ask-clear').hidden && !document.querySelector('#ask-empty').hidden`), 'Clear empties the thread and the empty note comes back');

  // An order not saved yet is not lost: other pages show a bar back to it, a reload keeps it
  await open(`${BASE}/?lang=en&say=${encodeURIComponent('Lakshmi two blouses advance 300')}`);
  await sleep(600);
  const steps = await evalJs(`[...document.querySelectorAll('#draft .steps-strip li')].map(li => (li.classList.contains('done') ? '+' : '-') + li.textContent).join(' ')`);
  ok(steps === '+Customer +Items -Ready on +Advance', 'the order card shows which steps are heard and which are still to say', steps);
  await evalJs(`document.querySelector('.tabs [data-tab="orders"]').click()`);
  const bar = await evalJs(`({ shown: !document.querySelector('#draft-bar').hidden, text: document.querySelector('#draft-bar').textContent, dot: document.querySelector('.tabs [data-tab="counter"]').classList.contains('has-draft') })`);
  ok(bar.shown && /Not saved yet: New order/.test(bar.text) && /Lakshmi/.test(bar.text) && bar.dot, 'leaving the Counter with an order open shows a bar back to it, and a dot on Counter', JSON.stringify(bar));
  await open(`${BASE}/?lang=en&r=1#customers`);
  ok(await evalJs(`!document.querySelector('#draft-bar').hidden`), 'a reload keeps the order not saved yet');
  await evalJs(`document.querySelector('#draft-bar-go').click()`);
  await sleep(400);
  ok(await evalJs(`location.pathname === '/counter' && document.querySelector('#draft h2')?.textContent === 'New order' && document.querySelector('#draft [data-k="advance"]').value === '300'`), 'Continue goes back to the same card');
  await evalJs(`document.querySelector('#side-mic').click()`);
  ok(await evalJs(`location.pathname === '/counter' && document.querySelector('#draft h2')?.textContent === 'New order'`), 'Take an order with a card open goes back to that card, never over it');
  // Noise or a half word with a card open never takes its place; a question is answered in Shop Insights
  const cardSay = async (text) => { await evalJs(`document.querySelector('#type-input').value = ${JSON.stringify(text)}; document.querySelector('#type-form').requestSubmit()`); await sleep(900); };
  await cardSay('hmm wait one second');
  ok(await evalJs(`document.querySelector('#draft h2')?.textContent === 'New order' && document.querySelector('#draft [data-k="advance"]').value === '300' && /still here/.test(document.querySelector('#toast .toast-text').textContent)`), 'a sentence not understood keeps the order card and says so');
  await cardSay('how much does Fatima owe');
  ok(await evalJs(`document.querySelector('#draft h2')?.textContent === 'New order' && /Fatima/.test([...document.querySelectorAll('#ask-thread .bubble.a')].at(-1)?.textContent ?? '')`), 'a question mid-order is answered in Shop Insights; the card stays');
  // The next customer speaks too soon: a new card, and Undo brings the first one back
  await cardSay('Meena one kurti');
  const aside = await evalJs(`({ who: document.querySelector('#draft [data-k="customer"] option:checked')?.textContent ?? '', undo: document.querySelector('#toast .toast-action').textContent })`);
  await evalJs(`document.querySelector('#toast .toast-action').click()`);
  ok(/Meena/.test(aside.who) && aside.undo === 'Undo' && await evalJs(`/Lakshmi/.test(document.querySelector('#draft [data-k="customer"] option:checked').textContent) && document.querySelector('#draft [data-k="advance"]').value === '300'`),
    'a new order over an unsaved one offers Undo, which brings the first back', JSON.stringify(aside));
  await evalJs(`document.querySelector('#draft [data-action="close"]').click()`);
  ok(await evalJs(`sessionStorage.getItem('draft') === null && !document.querySelector('.tabs [data-tab="counter"]').classList.contains('has-draft')`), 'Cancel clears the kept order');
  const askErrs = errorsSince(n).filter((e) => e.params.entry?.source !== 'network' && !JSON.stringify(e).includes('speech'));
  ok(!askErrs.length, 'no page errors in Ask', JSON.stringify(askErrs.map((e) => e.params)).slice(0, 600));

  // ---- The rest of the day by voice (typed here, as the app takes typed words the same as heard ones)
  {
    const v = events.length;
    await open(`${BASE}/?lang=en#counter`);
    const h2 = () => evalJs(`document.querySelector('#draft h2')?.textContent ?? ''`);
    // a sale or order saved with "yes", then "undo": a card that takes it back, and its yes takes it back
    await cardSay('Lakshmi 2 blouses Friday advance 300');
    await cardSay('yes');
    const savedId = await evalJs(`Number(document.querySelector('#draft .slip-no')?.textContent)`);
    await cardSay('undo');
    ok(await h2() === 'Take back an order' && await evalJs(`/Lakshmi/.test(document.querySelector('#draft .answer')?.textContent ?? '')`), 'saying undo after a save opens a card to take it back', await h2());
    await cardSay('yes');
    const gone = !(await (await fetch(`${BASE}/api/state`)).json()).orders.some((o) => o.id === savedId);
    ok(savedId > 0 && gone, 'its yes takes the order back', String(savedId));
    // two Priyas: the card asks which, and "the second one" answers it
    await cardSay('Priya paid 200');
    await cardSay('the second one');
    ok(await evalJs(`/Priya Sharma/.test(document.querySelector('#draft [data-k="customer"] option:checked')?.textContent ?? '')`), 'which of two customers is answered by voice');
    await cardSay('no');
    // a new price, said; then changed by voice; then dropped by voice
    await cardSay('blouse price 600');
    ok(await h2() === 'New price' && await evalJs(`document.querySelector('#draft [data-k="price"]').value === '600'`), 'a price said at the Counter opens a price card', await h2());
    await cardSay('make it 650');
    ok(await evalJs(`document.querySelector('#draft [data-k="price"]').value === '650'`), 'make it 650 changes the price on the card');
    await cardSay('no');
    ok(await evalJs(`document.querySelector('#draft').hidden`), 'no drops the price card');
    // a saved order changed by voice
    await cardSay('change order 3 to Saturday');
    ok(await h2() === 'Edit order #3', 'change order 3 to Saturday opens its edit card', await h2());
    await cardSay('no');
    // a customer called: her page, her number said
    await cardSay('call Lakshmi');
    ok(await evalJs(`document.querySelector('#sheet').open && /Lakshmi/.test(document.querySelector('#sheet-body').textContent)`), 'call Lakshmi opens her page');
    await evalJs(`document.querySelector('#sheet').close(); document.querySelector('.tabs [data-tab="counter"]').click()`);
    // the language, by voice, and back
    await cardSay('हिंदी में बोलो');
    ok(await evalJs(`document.documentElement.lang`) === 'hi', 'हिंदी में बोलो turns the app to Hindi');
    await cardSay('switch to English');
    ok(await evalJs(`document.documentElement.lang`) === 'en', 'switch to English turns it back');
    // four sentences in quick succession: each is read in turn, none is dropped, and the last is the card
    await evalJs(`(() => { const f = document.querySelector('#type-form'), i = document.querySelector('#type-input'); for (const x of ['Meena 1 kurti', 'Kavya 2 blouses', 'Fatima 1 churidar', 'Arjun 2 shirts']) { i.value = x; f.requestSubmit(); } })()`);
    await sleep(4000);
    ok(await evalJs(`/Arjun/.test(document.querySelector('#draft [data-k="customer"] option:checked')?.textContent ?? '')`), 'sentences said quickly are all read, and the last one wins');
    await cardSay('no');
    // two orders in one breath: the first card, then after its yes, the second
    await cardSay('Meena two blouses and Kavya one kurti');
    ok(await evalJs(`/Meena/.test(document.querySelector('#draft [data-k="customer"] option:checked')?.textContent ?? '')`), 'two orders said together: the first is on the card');
    await cardSay('yes');
    await sleep(1500);
    ok(await evalJs(`/Kavya/.test(document.querySelector('#draft [data-k="customer"] option:checked')?.textContent ?? '')`), 'after its yes, the second order is on the card');
    await cardSay('no');
    // handing over an order that still owes: "take payment", yes, then the handing over, yes
    const owing = (await (await fetch(`${BASE}/api/state`)).json()).orders.find((o) => o.balance > 0 && !['delivered', 'cancelled'].includes(o.status));
    await cardSay(`order ${owing.id} delivered`);
    await cardSay('yes');
    ok(await evalJs(`Boolean(document.querySelector('#draft [data-action="take-payment"]'))`), 'delivering with money due asks first');
    await cardSay('take payment');
    ok(await evalJs(`document.querySelector('#draft [data-k="amount"]')?.value`) === String(owing.balance), 'take payment, said, makes the payment card for what is due');
    await cardSay('yes');
    await sleep(400);
    ok(await h2() === 'Change stage', 'once paid, the handing over is put up for its yes', await h2());
    await cardSay('yes');
    await sleep(300);
    const after = (await (await fetch(`${BASE}/api/state`)).json()).orders.find((o) => o.id === owing.id);
    ok(after.status === 'delivered' && after.balance === 0, 'paid and handed over, all by voice', JSON.stringify([after.status, after.balance]));
    // supplies asked for at the Counter: the Supplies page with them in the order; "yes" sends it
    await cardSay('order 2 reels black thread');
    await sleep(600);
    ok(await evalJs(`location.pathname === '/supplies' && /Black thread/.test(document.querySelector('#supplies-cart').textContent)`), 'supplies said at the Counter go into the supplies order');
    await evalJs(`document.querySelector('#supply-input').value = 'yes'; document.querySelector('#supply-form').requestSubmit()`);
    await sleep(800);
    ok(await evalJs(`!document.querySelector('#supplies-cart .cart-line') && document.querySelectorAll('#supplies-orders .supply-order').length > 0`), 'yes on the Supplies page sends the order');
    const voiceErrs = errorsSince(v).filter((e) => e.params.entry?.source !== 'network' && !JSON.stringify(e).includes('speech'));
    ok(!voiceErrs.length, 'no page errors in the voice paths', JSON.stringify(voiceErrs.map((e) => e.params)).slice(0, 600));
  }

  // Phone width: no sideways scroll
  await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 800, deviceScaleFactor: 2, mobile: true }, s);
  await open(`${BASE}/?lang=te&say=${encodeURIComponent('లక్ష్మి రెండు బ్లౌజులు శుక్రవారం రెడీ అడ్వాన్స్ 300')}`);
  const overflow = await evalJs(`document.documentElement.scrollWidth - window.innerWidth`);
  ok(overflow <= 0, 'phone width has no sideways scroll', String(overflow));
  // Save is on screen, above the tab bar, and nothing covers it
  const saveSeen = await evalJs(`(() => { const b = document.querySelector('#draft button[type=submit]'); const r = b.getBoundingClientRect();
    const bar = document.querySelector('.side').getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { top: r.top, bottom: r.bottom, bar: bar.top, h: innerHeight, covered: !b.contains(hit) }; })()`);
  ok(saveSeen.top >= 0 && saveSeen.bottom <= saveSeen.bar + 0.5 && !saveSeen.covered, 'phone: Save visible with a draft open', JSON.stringify(saveSeen));
  await shot('phone-te');
  // A long one-line summary in the Save bar must not widen the card
  await open(`${BASE}/?lang=en&say=${encodeURIComponent('Lakshmi, two blouses, one with zig zag, ready Friday, advance 300')}`);
  ok(await evalJs(`document.documentElement.scrollWidth - window.innerWidth`) <= 0
    && await evalJs(`document.querySelector('#draft').getBoundingClientRect().right <= window.innerWidth`), 'phone en draft has no sideways scroll');
  for (const lang of ['ta', 'te']) {
    await open(`${BASE}/?lang=${lang}`);
    for (const tab of ['home', 'counter', 'orders', 'customers', 'prices', 'settings']) {
      await evalJs(`document.querySelector('.tabs [data-tab="${tab}"]').click()`);
      await sleep(150);
      const spill = await evalJs(`document.documentElement.scrollWidth - window.innerWidth`);
      ok(spill <= 0, `phone ${lang} ${tab} tab has no sideways scroll`, String(spill));
    }
    await evalJs(`document.querySelector('.tabs [data-tab="orders"]').click()`);
    const cancelledBtn = await evalJs(`(() => { const r = document.querySelector('#order-filter [data-filter="cancelled"]').getBoundingClientRect(); return { l: r.left, r: r.right, w: innerWidth, h: r.height }; })()`);
    ok(cancelledBtn.l >= 0 && cancelledBtn.r <= cancelledBtn.w && cancelledBtn.h > 0, `phone ${lang} Cancelled filter fully visible`, JSON.stringify(cancelledBtn));
    await shot(`phone-${lang}-orders`);
  }
  // Ask on a phone: an Ask button in the header on every page opens the sheet; Home keeps "Take an order" first
  await open(`${BASE}/?lang=en&ask=3#home`);
  const headAsk = [];
  for (const tab of ['home', 'counter', 'orders', 'customers', 'prices', 'settings']) {
    await evalJs(`document.querySelector('.tabs [data-tab="${tab}"]').click()`);
    const seen = await evalJs(`(() => { const b = document.querySelector('#ask-head'); const r = b.getBoundingClientRect(); return r.width > 0 && r.right <= innerWidth && r.top >= 0; })()`);
    if (!seen) headAsk.push(tab);
  }
  await evalJs(`document.querySelector('#ask-head').click()`);
  ok(!headAsk.length && await evalJs(`document.querySelector('#ask-panel').open && document.querySelector('#ask-box').parentElement.id === 'ask-panel'`), 'phone: the header Ask button is on every page and opens the sheet', JSON.stringify(headAsk));
  await evalJs(`document.querySelector('#ask-panel').close(); document.querySelector('.tabs [data-tab="home"]').click()`);
  await evalJs(`document.querySelector('#more-btn').click()`);
  await evalJs(`document.querySelector('#more-sheet [data-more-lang="hi"]').click()`);
  const moreHi = await evalJs(`({ lang: document.documentElement.lang, open: document.querySelector('#more-sheet').open, pressed: document.querySelector('#more-sheet [data-more-lang="hi"]').getAttribute('aria-checked') })`);
  await evalJs(`document.querySelector('#more-sheet [data-more-lang="en"]').click(); document.querySelector('#more-sheet [data-more-tab="settings"]').click()`);
  ok(moreHi.lang === 'hi' && moreHi.open && moreHi.pressed === 'true' && await evalJs(`location.pathname === '/settings' && !document.querySelector('#more-sheet').open`), 'phone: More switches the language and opens Settings', JSON.stringify(moreHi));
  const bar3 = await evalJs(`[...document.querySelectorAll('.tabs button')].filter(b => getComputedStyle(b).display !== 'none').sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left).map(b => b.dataset.tab).join(',')`);
  ok(bar3 === 'home,assistant,counter,orders,customers', 'phone: the Counter mic sits in the middle of the bar', bar3);
  // Something of ours that cannot be used here is said in a card that stays, in plain words, with what still
  // works and one thing to do: this server has no Sarvam key, so the Assistant's page says she is resting
  await open(`${BASE}/?lang=en#assistant`);
  const resting = await evalJs(`(() => { const n = document.querySelector('#notice-assistant .notice'); return n && { title: n.querySelector('strong').textContent, body: n.querySelector('p').textContent, act: n.querySelector('.notice-act')?.textContent, lede: document.querySelector('#agent-lede').textContent, micOff: document.querySelector('#agent-mic').disabled }; })()`);
  ok(resting && resting.title === 'The Assistant is resting' && /Counter still takes/.test(resting.body) && resting.act === 'Go to the Counter' && resting.lede === '' && resting.micOff,
    'the Assistant off: a kind card says so, what still works, and where to go', JSON.stringify(resting));
  await evalJs(`document.querySelector('#notice-assistant .notice-act').click()`);
  await sleep(300);
  ok(await evalJs(`location.pathname === '/counter' && !document.querySelector('#notice-assistant .notice')`), 'its button leads to the Counter and the card goes');
  await open(`${BASE}/?lang=te#assistant`);
  ok(await evalJs(`document.querySelector('#notice-assistant .notice strong')?.textContent`) === 'సహాయకురాలు విశ్రాంతిలో ఉంది', 'the card speaks the screen language');
  await evalJs(`document.querySelector('.tabs [data-tab="home"]').click()`);
  ok(await evalJs(`document.querySelector('#take-order').getBoundingClientRect().top < document.querySelector('.ask-home').getBoundingClientRect().top`), 'phone: Take an order comes before the Ask bar');
  for (const lang of ['te', 'ta']) {
    await open(`${BASE}/?lang=${lang}&ask=2#home`);
    await evalJs(`document.querySelectorAll('#ask-chips .ask-chip')[0].click()`);
    await sleep(800);
    const askFit = await evalJs(`(() => { const r = document.querySelector('#ask-panel').getBoundingClientRect(); const f = document.querySelector('#ask-panel-form').getBoundingClientRect();
      return { l: r.left, r: r.right, top: r.top, w: innerWidth, formIn: f.bottom <= innerHeight, spill: document.documentElement.scrollWidth - innerWidth,
        threadSide: document.querySelector('#ask-thread').scrollWidth - document.querySelector('#ask-thread').clientWidth, answered: document.querySelectorAll('#ask-thread .bubble.a').length,
        answerFocused: document.activeElement?.classList.contains('a'), announced: document.querySelector('#announce').textContent.length > 0 }; })()`);
    ok(askFit.l >= -0.5 && askFit.r <= askFit.w + 0.5 && askFit.top > 0 && askFit.formIn && askFit.spill <= 0 && askFit.threadSide <= 0 && askFit.answered >= 1 && !askFit.answerFocused && askFit.announced,
      `phone ${lang}: the Ask sheet fits, nothing sideways, the answer is announced once (the focus is not moved onto it to read it again)`, JSON.stringify(askFit));
    await shot(`phone-${lang}-ask`);
    await evalJs(`document.querySelector('#ask-panel').close()`);
  }

  // Bigger text on a phone: still nothing sideways, and Save above the tab bar with a card open
  await evalJs(`localStorage.setItem('textSize', 'large')`);
  for (const lang of ['ta', 'te']) {
    await open(`${BASE}/?lang=${lang}`);
    for (const tab of ['home', 'counter', 'orders', 'customers', 'prices', 'settings']) {
      await evalJs(`document.querySelector('.tabs [data-tab="${tab}"]').click()`);
      await sleep(150);
      const spill = await evalJs(`document.documentElement.scrollWidth - window.innerWidth`);
      ok(spill <= 0, `phone large text ${lang} ${tab} has no sideways scroll`, String(spill));
    }
  }
  await open(`${BASE}/?lang=te&say=${encodeURIComponent('లక్ష్మి రెండు బ్లౌజులు శుక్రవారం రెడీ అడ్వాన్స్ 300')}`);
  const bigSave = await evalJs(`(() => { const b = document.querySelector('#draft button[type=submit]'); const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { bottom: r.bottom, h: innerHeight, covered: !b.contains(hit), by: hit ? (hit.closest('button, a, nav, [id]')?.outerHTML ?? hit.outerHTML).slice(0, 60) : '', footH: document.querySelector('.draft-foot').getBoundingClientRect().height, spill: document.documentElement.scrollWidth - innerWidth }; })()`);
  ok(!bigSave.covered && bigSave.bottom <= bigSave.h && bigSave.spill <= 0, 'phone large text: Save visible and nothing sideways', JSON.stringify(bigSave));
  // ...and the panels and dialogs fit the screen at Large too
  for (const lang of ['te', 'ta', 'en']) {
    await open(`${BASE}/?lang=${lang}&big=1#counter`);
    await evalJs(`document.querySelector('#tab-counter .today [data-open-order]').click()`);
    await sleep(300);
    const sheetFit = await evalJs(`(() => { const r = document.querySelector('#sheet').getBoundingClientRect(); return { l: r.left, r: r.right, w: innerWidth }; })()`);
    await evalJs(`document.querySelector('#sheet').close(); document.querySelector('#open-examples').click()`);
    const exFit = await evalJs(`(() => { const r = document.querySelector('#examples-dialog').getBoundingClientRect(); document.querySelector('#examples-dialog').close(); return { l: r.left, r: r.right, w: innerWidth }; })()`);
    await evalJs(`document.querySelector('#pin-dialog').showModal()`);
    const pinFit = await evalJs(`(() => { const r = document.querySelector('#pin-dialog').getBoundingClientRect(); document.querySelector('#pin-dialog').close(); return { l: r.left, r: r.right, w: innerWidth }; })()`);
    const fits = [sheetFit, exFit, pinFit].every((x) => x.l >= -0.5 && x.r <= x.w + 0.5);
    ok(fits, `phone large text ${lang}: order panel and dialogs fit the screen`, JSON.stringify({ sheetFit, exFit, pinFit }));
  }
  await evalJs(`document.querySelector('.tabs [data-tab="orders"]').click()`);
  const filterRows = await evalJs(`(() => { const tops = [...document.querySelectorAll('#order-filter button')].map(b => Math.round(b.getBoundingClientRect().top)); const ws = [...document.querySelectorAll('#order-filter button')].map(b => Math.round(b.getBoundingClientRect().width));
    return { rows: [...new Set(tops)].length, perRow: tops.filter(t => t === tops[0]).length, even: Math.max(...ws) - Math.min(...ws) <= 1 }; })()`);
  ok(filterRows.rows === 2 && filterRows.perRow === 3 && filterRows.even, 'phone Orders filters sit three over two, equal widths', JSON.stringify(filterRows));
  await shot('phone-en-large-orders');
  await shot('phone-te-large');
  await evalJs(`localStorage.removeItem('textSize')`);

  // The bottom bar on a phone: every label on one line, at 11px or more, in Telugu, Malayalam and Tamil at 360, normal
  // and large text; a word shortened for the bar keeps its full name for a screen reader; tap targets stay big
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true }, s);
  for (const size of ['normal', 'large']) {
    await evalJs(size === 'large' ? `localStorage.setItem('textSize', 'large')` : `localStorage.removeItem('textSize')`);
    for (const lang of ['te', 'ml', 'ta']) {
      await open(`${BASE}/orders?lang=${lang}`);
      const labels = await evalJs(`[...document.querySelectorAll('.tabs [data-tab]')].filter((b) => b.offsetWidth).map((b) => { const l = b.querySelector('.tab-label'); const r = b.getBoundingClientRect(); const short = b.querySelector('.tab-full');
        return { tab: b.dataset.tab, text: l.textContent, one: l.scrollWidth <= l.clientWidth && getComputedStyle(l).whiteSpace === 'nowrap', px: parseFloat(getComputedStyle(l).fontSize), tap: Math.min(r.width, r.height),
          named: !short || (l.getAttribute('aria-hidden') === 'true' && short.textContent.length > l.textContent.length) }; })`);
      const bad = labels.filter((x) => !x.one || x.px < 11 || x.tap < 40 || !x.named);
      ok(labels.length === 5 && !bad.length, `phone 360 ${size} ${lang}: the tab bar's labels fit on one line`, JSON.stringify(bad.length ? bad : labels));
    }
  }
  await shot('phone-360-ta-large-tabs');
  await evalJs(`localStorage.removeItem('textSize')`);

  // Supplies on a phone: the order comes after the price list, and only once something is in it; meanwhile a bar above
  // the tab bar (clear of its raised mic) says how many and the total, and leads to the order, where Place order sends it
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, s);
  await open(`${BASE}/supplies?lang=en`);
  for (let i = 0; i < 30 && !(await evalJs(`document.querySelectorAll('#supplies-list .sup-item [data-supply-qty]').length > 3`)); i++) await sleep(200);
  ok(await evalJs(`document.querySelector('#supplies-bar').hidden && getComputedStyle(document.querySelector('#supplies-cart')).display === 'none'`), 'phone supplies: no bar and no empty order before anything is added');
  await evalJs(`document.querySelectorAll('#supplies-list .sup-item')[0].querySelector('[data-supply-qty][data-d="1"]').click()`);
  await evalJs(`document.querySelectorAll('#supplies-list .sup-item')[1].querySelector('[data-supply-qty][data-d="1"]').click()`);
  await evalJs(`document.querySelector('#supplies-list').scrollIntoView({ block: 'start', behavior: 'instant' })`);
  await sleep(500);
  const supBar = await evalJs(`(() => { const b = document.querySelector('#supplies-bar'); const r = b.getBoundingClientRect(); const mic = document.querySelector('.tabs [data-tab="counter"] .ico').getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { shown: !b.hidden && getComputedStyle(b).visibility === 'visible', text: b.textContent.replace(/\\s+/g, ' ').trim(), clear: r.bottom <= mic.top + 0.5, onTop: b.contains(hit),
      live: !!b.querySelector('[aria-live="polite"]'), spill: document.documentElement.scrollWidth - innerWidth }; })()`);
  ok(supBar.shown && /₹/.test(supBar.text) && /2 items/.test(supBar.text) && supBar.clear && supBar.onTop && supBar.live && supBar.spill <= 0, 'phone supplies: the order bar shows how many and the total, above the tab bar and its mic', JSON.stringify(supBar));
  await shot('phone-supplies-bar');
  await evalJs(`document.querySelector('#supplies-bar-go').click()`);
  await sleep(1000);
  const supCart = await evalJs(`(() => { const p = document.querySelector('#supply-place').getBoundingClientRect(); const side = document.querySelector('.side').getBoundingClientRect(); const top = document.querySelector('.top').getBoundingClientRect();
    return { focus: document.activeElement?.tagName === 'H2' && !!document.activeElement.closest('#supplies-cart'), place: p.top >= top.bottom - 0.5 && p.bottom <= side.top + 0.5,
      pay: document.querySelectorAll('#supplies-cart [data-supply-pay]').length, away: document.querySelector('#supplies-bar').classList.contains('away') }; })()`);
  ok(supCart.focus && supCart.place && supCart.pay === 2 && supCart.away, 'phone supplies: Review order brings the order and Place order into view, focus on its heading, the bar out of the way', JSON.stringify(supCart));
  await evalJs(`document.querySelector('#supply-place').click()`);
  await sleep(1000);
  ok(await evalJs(`document.querySelector('#supplies-bar').hidden && !document.querySelector('#supplies-cart .cart-line') && document.querySelectorAll('#supplies-orders .supply-order').length > 0`), 'phone supplies: Place order sends it, and the bar goes');
} finally {
  try { ws?.close(); } catch {}
  chrome.kill(); server.kill();
  await sleep(800);
  rmSync(dataDir, { recursive: true, force: true });
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
