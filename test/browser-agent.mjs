// Drives headless Chrome (or Edge) through the Assistant page: a typed conversation, a change read
// back and saved with Yes, and the page in a second language. A stand-in plays Sarvam's chat model.
// Usage: npm run test:browser   (or: node test/browser-agent.mjs [appDir] [port])
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const appDir = process.argv[2] || path.join(import.meta.dirname, '..');
const PORT = Number(process.argv[3] || 3460);
const MODEL_PORT = Number(process.env.MODEL_PORT || 3461); // another run at the same time can set its own
const DEBUG_PORT = Number(process.env.DEBUG_PORT || 9335); // another run at the same time can set its own
const CHROME = [process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].find((p) => p && existsSync(p));
if (!CHROME) { console.log('No Chrome or Edge found: set CHROME_PATH. Skipping the browser test.'); process.exit(0); }
const BASE = `http://localhost:${PORT}`;
const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-agent-ui-'));
const profile = mkdtempSync(path.join(tmpdir(), 'vyapari-chrome-'));
let pass = 0, fail = 0;
const ok = (c, n, x = '') => { if (c) pass++; else { fail++; console.log(`FAIL ${n} ${x}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The stand-in model: a customer to add when asked, a short answer otherwise; text-to-speech has no voice here.
const model = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (b) => { raw += b; });
  req.on('end', () => {
    if (!req.url.includes('/chat/completions')) { res.writeHead(500, { 'content-type': 'application/json' }); return res.end('{}'); }
    const body = JSON.parse(raw);
    const last = body.messages.at(-1);
    let message;
    // supplies: the read-back the tool gives is said as it is; after the yes, a bare "Okay." (the app says the order's number)
    if (last.role === 'tool' && /"readBack"/.test(last.content)) message = { role: 'assistant', content: JSON.parse(last.content).readBack };
    else if (last.role === 'tool' && /"supplyOrderNumbers"/.test(last.content)) message = { role: 'assistant', content: 'Okay.' };
    else if (/black thread/.test(last.content)) message = { role: 'assistant', content: '', tool_calls: [{ id: 'c2', type: 'function', function: { name: 'order_supplies', arguments: JSON.stringify({ items: [{ name: 'black thread', qty: 2 }, { name: 'hooks', qty: 1 }] }) } }] };
    else if (last.role === 'tool') message = { role: 'assistant', content: /"saved"/.test(last.content) ? 'Ravi is saved as a customer.' : /cancelled/.test(last.content) ? 'Okay, I have dropped it.'
      : /"customers"/.test(last.content) ? 'Yes, Kavya Rao is one of your customers.' : 'I will add Ravi, phone 98765 43210. Shall I save it?' };
    else if (/Is Kavya/.test(last.content)) message = { role: 'assistant', content: '', tool_calls: [{ id: 'c0', type: 'function', function: { name: 'search_customers', arguments: JSON.stringify({ query: 'Kavya' }) } }] };
    else if (/Ravi|రవి/.test(last.content)) message = { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'add_customer', arguments: JSON.stringify({ name: 'Ravi', phone: '98765 43210' }) } }] };
    else message = { role: 'assistant', content: /[\u0c00-\u0c7f]/.test(last.content) ? 'ఈ రోజు వెయ్యి రూపాయలు వచ్చాయి.' : 'Kavya Rao owes the most, 1100 rupees.' };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message }] }));
  });
});
await new Promise((r) => model.listen(MODEL_PORT, r));

const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
  cwd: appDir, env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, SINGLE_SHOP: '1', OWNER_PIN: '', TZ: 'Asia/Kolkata', WHISPER_URL: '', OLLAMA_URL: '', GEMINI_API_KEY: '', AGENT: '',
    SARVAM_API_KEY: 'test-key', SARVAM_URL: `http://127.0.0.1:${MODEL_PORT}` },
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
  // The stand-in has no voice, so the page's request for speech fails quietly and it falls back: that is expected.
  const errorsSince = (n) => events.slice(n).filter((e) => e.method === 'Runtime.exceptionThrown'
    || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error')
    || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error' && !/api\/tts/.test(e.params.entry.url ?? '')));
  const open = async (url) => { const n = events.length; await send('Page.navigate', { url }, s); await sleep(1500); return n; };
  const page = () => evalJs(`({ shown: !document.querySelector('#tab-assistant').hidden, lede: document.querySelector('#agent-lede').textContent,
    msgs: [...document.querySelectorAll('#agent-log .agent-msg')].map(e => (e.classList.contains('me') ? 'ME ' : 'BOT ') + e.textContent),
    tries: [...document.querySelectorAll('#agent-log [data-agent-try]')].map(e => e.textContent),
    pending: document.querySelector('#agent-pending').hidden ? null : [...document.querySelectorAll('#agent-pending li')].map(e => e.textContent),
    buttons: [...document.querySelectorAll('#agent-pending button')].map(e => e.textContent.trim()).join('|'),
    mic: document.querySelector('#agent-mic').textContent.trim(), micOff: document.querySelector('#agent-mic').disabled, pressed: document.querySelector('#agent-mic').getAttribute('aria-pressed'),
    status: document.querySelector('#agent-status').textContent, fresh: !document.querySelector('#agent-new').hidden, ph: document.querySelector('#agent-input').placeholder,
    tab: document.querySelector('.tabs [data-tab="assistant"]')?.textContent.trim(),
    untranslated: [...document.querySelectorAll('[data-t]')].filter(e => !e.textContent.trim()).map(e => e.dataset.t) })`);
  const type = async (text) => {
    await evalJs(`(() => { document.querySelector('#agent-input').value = ${JSON.stringify(text)}; document.querySelector('#agent-form').requestSubmit(); })()`);
    await sleep(1200);
  };

  // 1. The Assistant has its own page, beside the Counter
  let n = await open(`${BASE}/?lang=en#assistant`);
  let p = await page();
  ok(p.shown && p.tab === 'Assistant', 'the Assistant has its own page in the menu', JSON.stringify(p).slice(0, 300));
  ok(p.lede.startsWith('Talk to me like a person') && p.mic === 'Start talking' && !p.micOff && p.pressed === 'false', 'it says what it does, with a Start talking button', JSON.stringify(p).slice(0, 400));
  ok(p.tries.length === 4 && p.msgs.length === 0 && !p.fresh && p.pending === null, 'an empty conversation offers things to try', JSON.stringify(p.tries));
  ok(p.status.includes('stop') && p.ph === 'Or type here…', 'and says how to stop', p.status);
  ok(!p.untranslated.length, 'all labels have words', JSON.stringify(p.untranslated));
  ok(await evalJs(`document.querySelector('#agent-input').getAttribute('aria-label') === 'Type to the Assistant' && [...document.querySelectorAll('#agent-log .agent-tries .chip')].every((b) => !b.disabled)`), 'the box has a name of its own, and the things to try can be asked');
  // The stage: where it is between hearing and answering, and what it did on the way
  const stage = () => evalJs(`({ flow: [...document.querySelectorAll('#agent-flow li')].map(li => li.textContent.trim() + (li.classList.contains('on') ? '*' : '')).join(' > '),
    state: document.querySelector('#agent-stage').dataset.state, talking: document.querySelector('#tab-assistant .agent').classList.contains('talking'),
    steps: [...document.querySelectorAll('#agent-log .agent-note.bot')].map(n => [...n.querySelectorAll('.agent-step')].map(e => e.textContent.trim()).join(' + ')),
    heard: document.querySelectorAll('#agent-log .agent-note.me').length })`);
  let st = await stage();
  ok(st.flow === 'Hear > Understand > Answer' && st.state === 'idle' && !st.talking, 'the stage shows Hear, Understand, Answer, with nothing lit before anything is said', JSON.stringify(st));

  // 2. A question, typed: the answer joins the conversation
  await type('Who owes me the most money?');
  p = await page();
  ok(p.msgs.join(' / ') === 'ME Who owes me the most money? / BOT Kavya Rao owes the most, 1100 rupees.', 'a question is answered in the conversation', JSON.stringify(p.msgs));
  ok(p.fresh && p.pending === null, 'New conversation appears once there is one');
  // What it looked up on the way is shown above its answer, in the person's own words
  await type('Is Kavya a customer?');
  p = await page();
  st = await stage();
  ok(p.msgs.at(-1) === 'BOT Yes, Kavya Rao is one of your customers.', 'a look-up is answered', JSON.stringify(p.msgs.slice(-2)));
  ok(st.steps.join(' / ') === 'Looked up “Kavya”: 1 found' && st.talking, 'and the page shows what it looked up, and how many it found', JSON.stringify(st));
  ok(st.heard === 0, 'a typed sentence is not marked as heard by voice');

  // 3. A change: read back, shown with Yes and No, saved only on Yes
  const before = (await evalJs(`fetch('/api/state').then(r => r.json())`)).customers.length;
  await type('Add a customer named Ravi, phone 98765 43210');
  p = await page();
  ok(p.msgs.at(-1) === 'BOT I will add Ravi, phone 98765 43210. Shall I save it?', 'a change is read back first', JSON.stringify(p.msgs.slice(-2)));
  ok(JSON.stringify(p.pending) === '["+ Ravi · 98765 43210"]' && p.buttons === 'Yes, save|No', 'and waits on the page with Yes and No', JSON.stringify([p.pending, p.buttons]));
  ok((await stage()).steps.at(-1) === 'Got it ready, not saved yet', 'the page says it is ready and not saved', JSON.stringify((await stage()).steps));
  ok((await evalJs(`fetch('/api/state').then(r => r.json())`)).customers.length === before, 'nothing is saved yet');
  await evalJs(`document.querySelector('[data-agent-answer="no"]').click()`);
  await sleep(1200);
  p = await page();
  ok(p.pending === null && p.msgs.at(-1) === 'BOT Okay, I have dropped it.', 'No drops it', JSON.stringify(p.msgs.slice(-2)));
  await type('Add a customer named Ravi, phone 98765 43210');
  await type('yes');
  p = await page();
  const after = await evalJs(`fetch('/api/state').then(r => r.json())`);
  ok(p.pending === null && p.msgs.at(-1).startsWith('BOT Ravi is saved as a customer.'), 'a typed yes saves it', JSON.stringify(p.msgs.slice(-2)));
  ok((await stage()).steps.at(-1) === 'Saved', 'and the page says so above the answer', JSON.stringify((await stage()).steps));
  // What was saved can be seen: the reply carries a chip that opens the new customer
  const chip = await evalJs(`(() => { const b = document.querySelector('#agent-log .agent-msg.bot:last-child .agent-refs [data-open-customer]'); if (!b) return null; b.click(); return b.textContent; })()`);
  await sleep(300);
  ok(chip === 'Ravi' && await evalJs(`/Ravi/.test(document.querySelector('#sheet')?.textContent ?? '')`), 'the saved customer opens from the reply', String(chip));
  await evalJs(`document.querySelector('#sheet [data-action="close-sheet"], #sheet .close, #sheet-close')?.click()`);
  ok(after.customers.length === before + 1 && after.customers.some((c) => c.name === 'Ravi' && c.phone === '98765 43210'), 'and the customer is in the shop');
  await evalJs(`location.hash = '#customers'`);
  await sleep(500);
  ok(await evalJs(`document.querySelector('#tab-customers').textContent.includes('Ravi')`), 'the Customers page shows the new customer without a reload');
  ok(!errorsSince(n).length, 'the conversation: no page errors', JSON.stringify(errorsSince(n)).slice(0, 400));

  // 4. New conversation clears it; in Telugu the page and the answer are Telugu
  await evalJs(`location.hash = '#assistant'`);
  await sleep(400);
  ok((await page()).msgs.length === 12, 'the conversation is still there on coming back');
  await evalJs(`document.querySelector('#agent-new').click()`);
  await sleep(600);
  p = await page();
  ok(p.msgs.length === 0 && p.tries.length === 4 && !p.fresh, 'New conversation starts again');
  n = await open(`${BASE}/?lang=te#assistant`);
  p = await page();
  ok(p.tab === 'సహాయకురాలు' && p.mic === 'మాట్లాడటం మొదలుపెట్టండి' && !p.untranslated.length, 'the page is in Telugu', JSON.stringify([p.tab, p.mic, p.untranslated]));
  await evalJs(`document.querySelectorAll('[data-agent-try]')[1].click()`);
  await sleep(1200);
  p = await page();
  ok(p.msgs.join(' / ') === 'ME ఈ రోజు ఎంత డబ్బు వచ్చింది? / BOT ఈ రోజు వెయ్యి రూపాయలు వచ్చాయి.', 'a tap on a suggestion asks it, and the answer is Telugu', JSON.stringify(p.msgs));
  ok(await evalJs(`document.querySelector('#agent-log .agent-msg.bot').lang === 'te'`), 'marked as Telugu for the voice');
  ok(!errorsSince(n).length, 'Telugu: no page errors', JSON.stringify(errorsSince(n)).slice(0, 400));

  // 4b. Supplies for the shop: the order waits as a card with Yes and No, and once placed a chip opens the Supplies page
  n = await open(`${BASE}/?lang=en#assistant`);
  const until = async (expr) => { for (let i = 0; i < 40 && !(await evalJs(expr)); i++) await sleep(250); };
  await until(`Boolean(document.querySelector('#agent-lede').textContent)`);
  await type('Order 2 reels black thread and a packet of hooks');
  await until(`Boolean(document.querySelector('#agent-pending [data-supply-card]'))`);
  p = await page();
  const card = await evalJs(`(() => { const c = document.querySelector('#agent-pending [data-supply-card]'); return c && { head: c.querySelector('.as-head').textContent.trim(),
    lines: [...c.querySelectorAll('.cart-line')].map(l => l.textContent.replace(/\s+/g, ' ').trim()), total: c.querySelector('.cart-total').textContent.replace(/\s+/g, ' ').trim(),
    pay: c.querySelector('.as-pay').textContent.trim() }; })()`);
  ok(p.msgs.at(-1) === 'BOT 2 Black thread, 1 Blouse hooks from Sri Lakshmi Tailoring Materials, 100 rupees in all, cash on delivery. Shall I place the order?', 'a supplies order is read back with the seller, the total and the payment', JSON.stringify(p.msgs.slice(-2)));
  ok(card?.head === 'Supplies from Sri Lakshmi Tailoring Materials' && card.lines.length === 2 && card.total === 'Total₹100' && card.pay === 'Cash on delivery', 'it waits as a supplies card', JSON.stringify(card));
  ok(p.buttons === 'Yes, place order|No' && p.pending?.length === 0, 'with Yes and No', JSON.stringify([p.buttons, p.pending]));
  ok((await evalJs(`fetch('/api/supplies').then(r => r.json())`)).orders.length === 0, 'nothing is ordered before the yes');
  await evalJs(`document.querySelector('[data-agent-answer="yes"]').click()`);
  await until(`Boolean(document.querySelector('#agent-log .agent-msg.bot:last-child [data-open-supplies]'))`);
  p = await page();
  const sup = await evalJs(`fetch('/api/supplies').then(r => r.json())`);
  const placedId = sup.orders[0]?.id;
  ok(sup.orders.length === 1 && sup.orders[0].total === 100 && sup.orders[0].status === 'placed', 'Yes places it with the seller', JSON.stringify(sup.orders));
  ok(p.pending === null && p.msgs.at(-2) === 'ME Yes, place order' && p.msgs.at(-1) === `BOT Order ${placedId} is placed with Sri Lakshmi Tailoring Materials. They will call before delivering.Open Supplies #${placedId}`,
    'and the answer says its number and that the seller will call', JSON.stringify(p.msgs.slice(-2)));
  const supChip = await evalJs(`(() => { const b = document.querySelector('#agent-log .agent-msg.bot:last-child [data-open-supplies]'); if (!b) return null; const t = b.textContent; b.click(); return t; })()`);
  await until(`document.querySelectorAll('#supplies-orders .supply-order').length > 0`);
  ok(supChip === `Open Supplies #${placedId}`, 'an Open Supplies chip is under the answer', String(supChip));
  ok(await evalJs(`location.pathname === '/supplies' && !document.querySelector('#tab-supplies').hidden && [...document.querySelectorAll('#supplies-orders .supply-order')].some(o => o.textContent.includes('#${placedId}'))`),
    'and it opens the Supplies page, with the new order on it', await evalJs(`location.pathname + ' ' + document.querySelector('#supplies-orders')?.textContent.slice(0, 200)`));
  ok(!errorsSince(n).length, 'supplies in the conversation: no page errors', JSON.stringify(errorsSince(n)).slice(0, 400));

  // 5. On a phone the page fits, and the Assistant can be reached
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 2, mobile: true }, s);
  n = await open(`${BASE}/?lang=en#assistant`);
  const phone = await evalJs(`({ shown: !document.querySelector('#tab-assistant').hidden, wide: document.documentElement.scrollWidth <= window.innerWidth + 1,
    mic: document.querySelector('#agent-mic').getBoundingClientRect().width > 100,
    tabs: [...document.querySelectorAll('.tabs [data-tab]')].filter(b => b.offsetWidth > 0).map(b => b.dataset.tab).join(','),
    cut: [...document.querySelectorAll('.tabs [data-tab]')].filter(b => b.offsetWidth > 0 && b.scrollWidth > b.clientWidth + 1).map(b => b.dataset.tab).join(',') })`);
  ok(phone.shown && phone.wide && phone.mic, 'the Assistant fits a phone', JSON.stringify(phone));
  ok(phone.tabs.split(',').includes('assistant') && !phone.cut, 'and is in the phone menu, with no label cut off', JSON.stringify(phone));
  ok(!errorsSince(n).length, 'phone: no page errors', JSON.stringify(errorsSince(n)).slice(0, 400));
} catch (e) {
  fail++;
  console.log('FAIL browser run:', e.stack ?? e);
} finally {
  try { ws?.close(); } catch { /* already closed */ }
  chrome.kill(); server.kill(); model.close();
  await sleep(700);
  for (const dir of [dataDir, profile]) { try { rmSync(dir, { recursive: true, force: true }); } catch { /* still held by the browser */ } }
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
