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
  ok(await evalJs(`document.querySelector('#speech-mode').value === 'browser' && /Not set up/.test(document.querySelector('#toast').textContent)`), 'Sarvam without a key falls back to Browser');
  ok(await evalJs(`[...document.querySelectorAll('#speech-mode option')].map(o => o.textContent).join('|').includes('Sarvam')`), 'Sarvam is listed in Settings');
  // Mic with no speech support in headless Chrome must not crash
  await evalJs(`document.querySelector('#mic').click()`);
  await sleep(500);
  ok(!errorsSince(n).filter((e) => !JSON.stringify(e).includes('speech')).length, 'no errors in typing/tabs/lang/reset/mic', JSON.stringify(errorsSince(n).map((e) => e.params)).slice(0, 800));

  // ---- The flows added with the redesign. The data was just reset: order 2 (Anjali) is ready and owes 500.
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
  ok(paySheet.open && paySheet.rows >= 1 && paySheet.text.includes('Meena') && paySheet.money.includes('₹50'), "today's payments sheet lists the payment", JSON.stringify(paySheet));
  await evalJs(`document.querySelector('#sheet [data-undo-payment]').click()`);
  await sleep(800);
  ok((await state()).collectedToday === 0 && await evalJs(`document.querySelectorAll('#sheet .pay-list li').length === 0`), "undo from today's payments sheet");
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

  // Dark mode: the wine buttons keep readable text
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }, s);
  await open(`${BASE}/?lang=en&say=${encodeURIComponent('Lakshmi two blouses ready Friday advance 300')}`);
  const contrast = await evalJs(`(() => {
    const rgb = (c) => c.match(/[\\d.]+/g).slice(0, 3).map(Number);
    const lum = (c) => { const [r, g, b] = rgb(c).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const ratio = (el) => { const c = getComputedStyle(el); const a = lum(c.color), b = lum(c.backgroundColor); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
    return { save: ratio(document.querySelector('#draft button[type=submit]')), mic: ratio(document.querySelector('#mic')), dark: getComputedStyle(document.body).backgroundColor };
  })()`);
  ok(contrast.save >= 4.5 && contrast.mic >= 4.5 && contrast.dark !== 'rgb(245, 243, 244)', 'dark mode: primary button text contrast at least 4.5:1', JSON.stringify(contrast));
  await shot('dark-draft');
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] }, s);
  const flowErrs = errorsSince(n).filter((e) => e.params.entry?.source !== 'network');
  ok(!flowErrs.length, 'no page errors in the new flows', JSON.stringify(flowErrs.map((e) => e.params)).slice(0, 600));

  // ---- For staff who are not looking at the screen. What is "said" is caught instead of played.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.__said = []; speechSynthesis.speak = (u) => window.__said.push(u.text);' }, s);

  // A spoken card is read back with the name, ending with "say save"
  n = await open(`${BASE}/?lang=en&say=${encodeURIComponent('Fatima paid 500 on UPI')}`);
  const readBackSaid = await evalJs(`window.__said.join(' | ')`);
  ok(/Fatima/.test(readBackSaid) && /save/i.test(readBackSaid) && readBackSaid.includes('500'), 'card is read back after a spoken sentence', readBackSaid);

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
  ok(await evalJs(`document.documentElement.lang === 'ta' && document.querySelector('#lang-pill').textContent.trim() === 'தமிழ்' && document.querySelector('#lang').value === 'ta'`), 'mic language switch changes the language');

  // Not understood: try again in another language
  await open(`${BASE}/?lang=en&say=${encodeURIComponent('the weather is lovely')}`);
  const retry = await evalJs(`[...document.querySelectorAll('#draft .retry-langs [data-lang]')].map(b => b.dataset.lang).join(',')`);
  await evalJs(`document.querySelector('#draft .retry-langs [data-lang="te"]').click()`);
  await sleep(300);
  ok(retry === 'te,hi,ta' && await evalJs(`document.documentElement.lang === 'te' && localStorage.getItem('lang') === 'te'`), '"Try again in" switches the language', retry);

  // ---- Home, navigation, theme
  await fetch(`${BASE}/api/reset`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  await open(`${BASE}/?lang=en`);
  ok(await evalJs(`location.hash === '#home' && !document.querySelector('#tab-home').hidden && document.querySelector('#page-title').textContent.startsWith('Good')`), 'Home is the first page, with a greeting');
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
  const dueList = await evalJs(`({ tab: !document.querySelector('#tab-orders').hidden, hash: location.hash, chip: !document.querySelector('#order-chip').hidden, rows: document.querySelectorAll('#orders-table tbody tr').length })`);
  ok(dueList.tab && dueList.hash === '#orders' && dueList.chip && dueList.rows === dueNow && tileN === dueNow, 'Due today count opens the due-today orders', JSON.stringify({ dueNow, tileN, ...dueList }));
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
  ok(await evalJs(`location.hash === '#orders' && !document.querySelector('#tab-orders').hidden && document.querySelector('.tabs [data-tab="orders"]').getAttribute('aria-selected') === 'true'`), 'Back goes to the previous tab');
  await open(`${BASE}/?lang=en#settings`);
  ok(await evalJs(`!document.querySelector('#tab-settings').hidden && document.querySelector('#page-title').textContent === 'Settings'`), 'a #settings link opens Settings');
  await open(`${BASE}/?lang=en&say=${encodeURIComponent('Meena paid 50')}#orders`);
  ok(await evalJs(`!document.querySelector('#tab-counter').hidden && location.hash === '#counter' && !!document.querySelector('#draft h2')`), 'a ?say= link lands on the Counter');
  // Theme: the header button steps Automatic, Light, Dark, and the choice is kept
  await open(`${BASE}/?lang=en`);
  const bg = () => evalJs(`getComputedStyle(document.documentElement).getPropertyValue('--bg').trim().toUpperCase()`);
  const bgAuto = await bg();
  await evalJs(`document.querySelector('#theme-btn').click(); document.querySelector('#theme-btn').click()`);
  const bgDark = await bg();
  await open(`${BASE}/?lang=en`);
  const kept = { theme: await evalJs(`document.documentElement.dataset.theme`), bg: await bg(), select: await evalJs(`document.querySelector('#theme-mode').value`) };
  ok(bgAuto === '#F5F3F4' && bgDark === '#1D191C' && kept.theme === 'dark' && kept.bg === '#1D191C' && kept.select === 'dark', 'theme switch changes the colours and is kept after reload', JSON.stringify({ bgAuto, bgDark, kept }));
  await evalJs(`(() => { const m = document.querySelector('#theme-mode'); m.value = 'auto'; m.dispatchEvent(new Event('change')); })()`);
  ok(await evalJs(`!document.documentElement.dataset.theme && localStorage.getItem('theme') === null`), 'Automatic theme forgets the choice');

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
  ok(pick.open && pick.n === 4 && await evalJs(`!document.querySelector('#lang-pick').open && document.documentElement.lang === 'hi' && localStorage.getItem('lang') === 'hi'`), 'first run asks the language and a tap sets it', JSON.stringify(pick));
  const welcome = await evalJs(`({ open: document.querySelector('#welcome').open, steps: document.querySelectorAll('#welcome .steps li').length, tries: document.querySelectorAll('#welcome-examples .chip').length })`);
  await evalJs(`document.querySelector('#welcome [data-welcome="start"]').click()`);
  await sleep(200);
  ok(welcome.open && welcome.steps === 3 && welcome.tries === 2 && await evalJs(`!document.querySelector('#welcome').open && !document.querySelector('#tab-home').hidden`), 'welcome shows after the language, Start goes Home', JSON.stringify(welcome));
  await open(`${BASE}/`);
  ok(await evalJs(`!document.querySelector('#lang-pick').open && !document.querySelector('#welcome').open && document.documentElement.lang === 'hi'`), 'the language and the welcome are asked only once');
  const voiceErrs = errorsSince(n).filter((e) => e.params.entry?.source !== 'network' && !JSON.stringify(e).includes('speech'));
  ok(!voiceErrs.length, 'no page errors in the voice and language checks', JSON.stringify(voiceErrs.map((e) => e.params)).slice(0, 600));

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
} finally {
  try { ws?.close(); } catch {}
  chrome.kill(); server.kill();
  await sleep(800);
  rmSync(dataDir, { recursive: true, force: true });
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
