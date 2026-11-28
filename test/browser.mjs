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
mkdirSync(outDir, { recursive: true });
const dataDir = mkdtempSync(path.join(tmpdir(), 'tailorhelp-ui-'));
const profile = mkdtempSync(path.join(tmpdir(), 'tailorhelp-chrome-'));
let pass = 0, fail = 0;
const ok = (c, n, x = '') => { if (c) pass++; else { fail++; console.log(`FAIL ${n} ${x}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
  cwd: appDir, env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, TZ: 'Asia/Kolkata', WHISPER_URL: '', SARVAM_API_KEY: '' },
});
const chrome = spawn(CHROME, [
  '--headless=new', '--remote-debugging-port=9333', `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1280,1400',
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
  let wsUrl;
  // A cold Chrome on a CI machine can take several seconds to open its debugging port.
  for (let i = 0; i < 60 && !wsUrl; i++) {
    try { wsUrl = (await (await fetch('http://127.0.0.1:9333/json/version')).json()).webSocketDebuggerUrl; } catch { await sleep(500); }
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
  const errorsSince = (n) => events.slice(n).filter((e) => e.method === 'Runtime.exceptionThrown'
    || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error')
    || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error'));
  const open = async (url) => {
    const n = events.length;
    await send('Page.navigate', { url }, s);
    await sleep(1500);
    return n;
  };

  const cases = [
    ['te', 'లక్ష్మి రెండు బ్లౌజులు ఒకటి జిగ్ జాగ్ శుక్రవారం రెడీ అడ్వాన్స్ 300', 'new_order'],
    ['hi', 'फातिमा ने 500 यूपीआई से दिए', 'payment'],
    ['ta', 'பிரியா ரெட்டி பிளவுஸ் மார்பு 34 இடுப்பு 30 நீளம் 15 தோள் 14', 'measurement'],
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
  ok((await evalJs(`document.querySelector('#draft .warn')?.textContent`))?.includes('Fathimah'), 'close name warning (hi)');

  // Typing box, tabs, language switch, reset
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
  for (const lang of ['te', 'hi', 'ta', 'en']) {
    await evalJs(`(() => { const l = document.querySelector('#lang'); l.value = '${lang}'; l.dispatchEvent(new Event('change')); })()`);
    ok(await evalJs(`document.documentElement.lang`) === lang, `switch to ${lang}`);
  }
  // "What can I say?" opens the examples; picking one closes it and runs it
  await evalJs(`document.querySelector('[data-tab="counter"]').click(); document.querySelector('#open-examples').click()`);
  ok(await evalJs(`document.querySelector('#examples-dialog').open`), 'examples dialog opens');
  await evalJs(`document.querySelectorAll('#examples .chip')[2].click()`);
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
  ok(await evalJs(`fetch('/api/state').then(r => r.json()).then(s => s.orders.every(o => o.status !== 'cancelled') && s.orders.length === 5)`), 'second tap resets');
  // Sarvam without a key: choosing it falls back to Browser and says why
  await evalJs(`const m = document.querySelector('#speech-mode'); m.value = 'sarvam'; m.dispatchEvent(new Event('change'))`);
  ok(await evalJs(`document.querySelector('#speech-mode').value === 'browser' && /Sarvam/.test(document.querySelector('#toast').textContent)`), 'Sarvam without a key falls back to Browser');
  ok(await evalJs(`[...document.querySelectorAll('#speech-mode option')].map(o => o.textContent).join('|').includes('Sarvam')`), 'Sarvam is listed in Settings');
  // Mic with no speech support in headless Chrome must not crash
  await evalJs(`document.querySelector('#mic').click()`);
  await sleep(500);
  ok(!errorsSince(n).filter((e) => !JSON.stringify(e).includes('speech')).length, 'no errors in typing/tabs/lang/reset/mic', JSON.stringify(errorsSince(n).map((e) => e.params)).slice(0, 800));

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
  for (const lang of ['ta', 'te']) {
    await open(`${BASE}/?lang=${lang}`);
    for (const tab of ['orders', 'customers', 'prices', 'settings']) {
      await evalJs(`document.querySelector('.tabs [data-tab="${tab}"]').click()`);
      await sleep(150);
      const spill = await evalJs(`document.documentElement.scrollWidth - window.innerWidth`);
      ok(spill <= 0, `phone ${lang} ${tab} tab has no sideways scroll`, String(spill));
    }
    await evalJs(`document.querySelector('.tabs [data-tab="orders"]').click()`);
    await shot(`phone-${lang}-orders`);
  }
} finally {
  try { ws?.close(); } catch {}
  chrome.kill(); server.kill();
  await sleep(800);
  rmSync(dataDir, { recursive: true, force: true });
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
