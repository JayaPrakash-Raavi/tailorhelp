// Drives headless Chrome (or Edge) through a partner seller's board by voice on /suppliers: "accept order N" is said,
// read back as a card, and done only after "yes" (the order moves to On the way); "read my orders" is answered aloud;
// "black thread is now 35 rupees" reaches the price list after the yes; an order not theirs is refused and "no" drops a
// card; Telugu is understood and answered in Telugu; new orders can be read aloud as they come; one sentence fills the
// sign-up form (never the PIN). Speech follows the shop app's chain: a stand-in Sarvam that never answers makes the
// first sentence fall back to the phone's own recognition. Mic, recorder and recognition are stand-ins (headless has no mic).
// At 1300 and 390 wide (and 360, for sideways scrolling); with SHOTS=<folder> it saves screenshots, light and dark,
// English and Telugu.
// Usage: node test/browser-seller-voice.mjs [appDir] [port]     (DEBUG_PORT=... for a second run at the same time)
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const appDir = process.argv[2] || path.join(import.meta.dirname, '..');
const PORT = Number(process.argv[3] || 3463);
const DEBUG_PORT = Number(process.env.DEBUG_PORT || 9337);
const SHOTS = process.env.SHOTS || '';
const CHROME = [process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].find((p) => p && existsSync(p));
if (!CHROME) { console.log('No Chrome or Edge found: set CHROME_PATH. Skipping the browser test.'); process.exit(0); }
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const BASE = `http://localhost:${PORT}`;
const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-seller-voice-'));
const profile = mkdtempSync(path.join(tmpdir(), 'vyapari-chrome-'));
let pass = 0, fail = 0;
const ok = (c, n, x = '') => { if (c) pass++; else { fail++; console.log(`FAIL ${n} ${x}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The stand-in Sarvam: speech-to-text never answers (the server gives up after its timeout); its voice fails.
const sarvam = { stt: 0 };
const standIn = http.createServer((req, res) => {
  req.on('data', () => {});
  req.on('end', () => {
    if (req.url.includes('/speech-to-text')) { sarvam.stt++; return; } // hangs
    res.writeHead(500, { 'content-type': 'application/json' });
    res.end('{}');
  });
});
await new Promise((r) => standIn.listen(0, r));

const { SINGLE_SHOP, ...env } = process.env;
const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
  cwd: appDir, env: { ...env, PORT: String(PORT), DATA_DIR: dataDir, OWNER_PIN: '', TZ: 'Asia/Kolkata', WHISPER_URL: '', OLLAMA_URL: '', GEMINI_API_KEY: '',
    SARVAM_API_KEY: 'test-key', SARVAM_URL: `http://127.0.0.1:${standIn.address().port}`, SARVAM_STT_TIMEOUT_MS: '800' },
});
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1300,900',
  ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank',
]);

// Before the page's own scripts: a microphone that hears a voice for 0.6 s, a recorder that gives a clip, a meter that
// follows that voice, a voice that finishes at once (and writes down what it said), and the browser's speech recognition
// saying the next of window.__says.
const STUBS = `(() => {
  window.__log = { recognised: 0, recorded: 0 };
  window.__says = [];
  window.__spoken = [];
  window.__loudUntil = 0;
  const stream = { getTracks: () => [{ stop() {} }] };
  try { Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => { window.__loudUntil = performance.now() + 600; return stream; } }, configurable: true }); } catch {}
  window.MediaRecorder = class {
    constructor() { this.state = 'inactive'; this.mimeType = 'audio/webm'; }
    start() { this.state = 'recording'; window.__log.recorded++; }
    stop() {
      if (this.state !== 'recording') return;
      this.state = 'inactive';
      setTimeout(() => { this.ondataavailable?.({ data: new Blob([new Uint8Array(900).fill(7)], { type: 'audio/webm' }) }); this.onstop?.(); }, 10);
    }
  };
  window.AudioContext = window.webkitAudioContext = class {
    createAnalyser() { return { fftSize: 512, getByteTimeDomainData(buf) { buf.fill(window.__loudUntil > performance.now() ? 220 : 128); } }; }
    createMediaStreamSource() { return { connect() {} }; }
    createOscillator() { return { frequency: {}, connect: (g) => g, start() {}, stop() {} }; }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (x) => x }; }
    get currentTime() { return 0; }
    get destination() { return {}; }
    resume() { return Promise.resolve(); }
    close() { return Promise.resolve(); }
  };
  speechSynthesis.speak = (u) => { window.__spoken.push(u.text); setTimeout(() => u.onend?.(), 20); };
  window.SpeechRecognition = window.webkitSpeechRecognition = class {
    start() {
      window.__log.recognised++;
      const said = window.__says.shift() ?? '';
      this.ended = false;
      setTimeout(() => {
        if (said) this.onspeechstart?.();
        if (said) this.onresult?.({ results: [Object.assign([{ transcript: said }], { isFinal: true })] });
        this.onspeechend?.();
        if (!this.continuous) this.end();
      }, 60);
    }
    end() { if (!this.ended) { this.ended = true; setTimeout(() => this.onend?.(), 10); } }
    stop() { this.end(); }
    abort() { this.end(); }
  };
})();`;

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
  await send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Kolkata' }, s);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: STUBS }, s);
  const evalJs = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, s)).result?.value;
  // Expected: 401 (not signed in yet), and the stand-in's failures on speech
  const errorsSince = (n) => events.slice(n).filter((e) => e.method === 'Runtime.exceptionThrown'
    || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error')
    || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error' && !/\b401\b/.test(e.params.entry.text) && !/supplier\/(transcriptions|speech)/.test(e.params.entry.url ?? '')));
  const size = (width, height = width > 600 ? 900 : 844) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: width > 600 ? 1 : 2, mobile: width <= 600 }, s);
  const open = async (url) => {
    const n = events.length;
    await send('Page.navigate', { url }, s);
    for (let i = 0; i < 100 && !(await evalJs('document.documentElement.dataset.ready === "1"')); i++) await sleep(100);
    await sleep(150);
    return n;
  };
  const prefs = (lang, theme) => evalJs(`localStorage.setItem('lang', '${lang}'); localStorage.setItem('theme', '${theme}')`);
  const until = async (expr, ms = 10000) => { for (let t = 0; t < ms; t += 100) { if (await evalJs(expr)) return true; await sleep(100); } return false; };
  const shot = async (name) => {
    if (!SHOTS) return;
    await sleep(250);
    const { data } = await send('Page.captureScreenshot', { format: 'png' }, s);
    writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
  };
  const noSideways = () => evalJs('document.documentElement.scrollWidth <= innerWidth');
  const empties = () => evalJs(`[...document.querySelectorAll('[data-s]')].filter((e) => !e.textContent.trim()).map((e) => e.dataset.s)`);
  const reply = () => evalJs(`document.querySelector('#sv-reply').textContent`);
  const type = (text) => evalJs(`(() => { const i = document.querySelector('#sv-input'); i.value = ${JSON.stringify(text)}; document.querySelector('#sv-form').requestSubmit(); })()`);
  const spokenSince = async (n) => (await evalJs('window.__spoken')).slice(n).join(' | ');

  for (let i = 0; i < 40; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { await sleep(250); } }

  // A tailor shop orders from the demo tailoring seller (Sri Lakshmi Tailoring Materials): three orders
  const shop = await fetch(`${BASE}/api/demo-shops`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ shopName: 'Lakshmi Tailors', business: 'tailor' }) });
  const cookie = shop.headers.get('set-cookie').split(';')[0];
  const sup = await (await fetch(`${BASE}/api/supplies`, { headers: { cookie } })).json();
  const thread = sup.items.find((it) => it.names.en === 'Black thread (reel)');
  const hooks = sup.items.find((it) => it.names.en === 'Blouse hooks (packet)');
  const order = async (supplyId, qty) => (await (await fetch(`${BASE}/api/supply-orders`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ lines: [{ supplyId, qty }], pay: 'cod' }) })).json()).ids[0];
  const N1 = await order(thread.id, 4);
  const N2 = await order(hooks.id, 2);
  const N3 = await order(hooks.id, 1);
  ok(N1 && N2 && N3, 'the shop placed three orders', JSON.stringify([N1, N2, N3]));
  // A demo shop comes with made-up supply orders of its own (demo-data.js): the open ones wait on the board too, and
  // the delivered ones count in the seller's month (India's month, as the server counts it)
  const madeOpen = sup.orders.filter((o) => ['placed', 'accepted', 'out'].includes(o.status)).length;
  const istMonth = Date.parse(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()).slice(0, 7)}-01T00:00:00+05:30`);
  const madeMonth = sup.orders.filter((o) => o.status === 'delivered' && o.updatedAt >= istMonth).reduce((n, o) => n + o.total, 0).toLocaleString('en-IN');

  // 1. The seller signs in on the page: the board has the mic, labelled, not pressed
  await size(1300);
  await open(`${BASE}/suppliers`);
  await prefs('en', 'light');
  let n = await open(`${BASE}/suppliers`);
  await evalJs(`(() => { const f = document.querySelector('#signin').elements; f.phone.value = '9000000101'; f.pin.value = '1234'; document.querySelector('#signin').requestSubmit(); })()`);
  ok(await until(`!document.querySelector('#signed-in').hidden`), 'signed in');
  const mic = await evalJs(`(() => { const m = document.querySelector('#sv-mic'); return { label: m.getAttribute('aria-label'), pressed: m.getAttribute('aria-pressed'), shown: m.offsetParent !== null,
    live: document.querySelector('#sv-reply').getAttribute('aria-live'), text: document.querySelector('#sv-label').textContent }; })()`);
  ok(mic.label === 'Speak a command' && mic.pressed === 'false' && mic.shown && mic.live === 'polite' && mic.text === 'Tap and speak', 'the big mic: labelled, not pressed, with a live region for replies', JSON.stringify(mic));
  ok(!(await empties()).length, 'the board is fully worded', JSON.stringify(await empties()));
  await shot('board-1300-en-light');

  // 2. "accept order N1", said: the cloud never answers, so the phone hears it; read back as a card; nothing moves yet
  await evalJs(`window.__says = ['accept order ${N1}']; document.querySelector('#sv-mic').click()`);
  ok(await until(`document.querySelector('#sv-mic').getAttribute('aria-pressed') === 'true'`, 3000), 'the mic says it is listening (aria-pressed)');
  ok(await until(`!document.querySelector('#sv-card').hidden`, 15000), 'a read-back card appears', await reply());
  const card = await reply();
  ok(card.includes(`Order ${N1} from Lakshmi Tailors`) && /Accept it\? Say yes or no\./.test(card), 'it says the order, the shop and the amount back, and asks', card);
  ok((await spokenSince(0)).includes(`Order ${N1} from Lakshmi Tailors`), 'and says it aloud', await spokenSince(0));
  ok(/didn't answer/.test(await spokenSince(0)), 'after saying the cloud did not answer and this phone listened', await spokenSince(0));
  ok(sarvam.stt === 1 && (await evalJs('window.__log.recorded')) === 1, 'one recording went to the cloud first', JSON.stringify([sarvam.stt, await evalJs('window.__log')]));
  await until(`document.querySelector('#voice').dataset.state === 'idle'`, 5000); // its own listen for the yes heard nothing
  const statusOf = async (oid) => (await evalJs(`fetch('/api/supplier').then((r) => r.json()).then((j) => j.orders.find((o) => o.id === ${oid})?.status)`));
  ok((await statusOf(N1)) === 'placed', 'nothing changes before the yes');
  await shot('readback-1300-en-light');
  await size(390);
  await evalJs(`document.querySelector('#voice').scrollIntoView({ block: 'start', behavior: 'instant' })`);
  await shot('readback-390-en-light');
  ok(await noSideways(), '390: the card does not scroll sideways');
  await size(1300);
  // "yes", said: the order moves to On the way
  let spoken = (await evalJs('window.__spoken')).length;
  await evalJs(`window.__says = ['yes']; document.querySelector('#sv-mic').click()`);
  ok(await until(`document.querySelector('#col-going').textContent.includes('#${N1}')`), 'after "yes" the order is On the way', await reply());
  ok((await statusOf(N1)) === 'accepted', 'and accepted on the server');
  ok(await until(`/Done\\. Order ${N1} is accepted\\./.test(document.querySelector('#sv-reply').textContent)`), 'it says it is done', await reply());
  ok(sarvam.stt === 1, 'within the rest, the cloud is not asked again', String(sarvam.stt));
  ok(await until(`document.querySelector('#sv-card').hidden`), 'the card is gone');

  // 3. "read my orders": answered aloud, with the shop, the items and the total
  spoken = (await evalJs('window.__spoken')).length;
  await evalJs(`window.__says = ['read my orders']; document.querySelector('#sv-mic').click()`);
  ok(await until(`/Orders waiting: ${3 + madeOpen}\\./.test(document.querySelector('#sv-reply').textContent)`), '"read my orders" is answered', await reply());
  ok(await until(`window.__spoken.slice(${spoken}).join(' ').includes('Order ${N2}, Lakshmi Tailors: Blouse hooks × 2')`), 'and read aloud: shop, items, total, pay', await spokenSince(spoken));
  ok(await evalJs(`document.querySelector('#sv-card').hidden`), 'a question needs no yes');
  // "how much did I sell this month?"
  await type('how much did I sell this month?');
  ok(await until(`/This month you sold ₹${madeMonth}\\./.test(document.querySelector('#sv-reply').textContent)`), 'the month\'s sales are read', await reply());

  // 4. The price list by voice: "black thread is now 35 rupees", read back, yes, and it is on the price list
  spoken = (await evalJs('window.__spoken')).length;
  await evalJs(`window.__says = ['black thread is now 35 rupees', 'yes']; document.querySelector('#sv-mic').click()`);
  ok(await until(`/Black thread is ₹30 now\\. Make it ₹35\\?/.test(document.querySelector('#sv-reply').textContent) || /Done\\. Black thread/.test(document.querySelector('#sv-reply').textContent)`), 'the price is read back', await reply());
  ok(await until(`/Done\\. Black thread is ₹35 now\\./.test(document.querySelector('#sv-reply').textContent)`), 'yes: done', await reply());
  const list = await evalJs(`fetch('/api/supplier/price-list').then((r) => r.json())`);
  ok(list.items.find((it) => it.key === 'thread_black').price === 35, 'the price list has the new price', JSON.stringify(list.items[0]));
  ok(await until(`!document.querySelector('#prices').hidden && [...document.querySelectorAll('#price-groups [data-f=price]')].some((i) => i.value === '35')`), 'and the price list on the page shows it');
  const sup2 = await (await fetch(`${BASE}/api/supplies`, { headers: { cookie } })).json();
  ok(sup2.items.find((it) => it.names.en === 'Black thread (reel)').price === 35, 'shops see it');
  await evalJs(`document.querySelector('#prices').scrollIntoView({ block: 'start', behavior: 'instant' })`);
  await shot('pricelist-voice-1300-en-light');
  await evalJs('scrollTo(0, 0)');

  // 5. An order that is not theirs is refused; "no" drops a card; typed answers work like spoken ones
  const other = await evalJs(`fetch('/api/supplier/understand', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'accept order 99999' }) }).then((r) => r.json())`);
  ok(other.kind === 'refuse' && other.reason === 'no_order', 'an order number not theirs is refused', JSON.stringify(other));
  await type(`decline order ${N2}`);
  ok(await until(`/Decline it\\?/.test(document.querySelector('#sv-reply').textContent)`), 'typed: decline is read back', await reply());
  await type('no');
  ok(await until(`/left it as it was/.test(document.querySelector('#sv-reply').textContent)`), '"no" drops it', await reply());
  ok((await statusOf(N2)) === 'placed', 'and nothing changed');
  // "call Lakshmi Tailors": a demo shop's orders carry no phone (demo and real are kept apart), so it says so and
  // offers no Call button (the tap-to-call card for a shop with a number is covered in test/seller-voice.test.js)
  await type('call Lakshmi Tailors');
  ok(await until(`/gave no phone number/.test(document.querySelector('#sv-reply').textContent)`), 'a shop with no number: it says so', await reply());
  ok(!(await evalJs(`!!document.querySelector('#sv-call')`)), 'and offers no Call button');

  // 6. New orders read aloud as they come, once asked for (by tap here; "read new orders aloud" does the same)
  await evalJs(`document.querySelector('#sv-no')?.click()`);
  await type('read new orders aloud');
  ok(await until(`document.querySelector('#sv-speaknew').getAttribute('aria-pressed') === 'true'`), 'said: reading new orders aloud is on', await reply());
  spoken = (await evalJs('window.__spoken')).length;
  const N4 = await order(thread.id, 2);
  ok(await until(`window.__spoken.slice(${spoken}).join(' ').includes('New order ${N4} from Lakshmi Tailors')`, 15000), 'a new order is read aloud when it arrives', await spokenSince(spoken));
  await evalJs(`document.querySelector('#sv-speaknew').click()`);
  ok((await evalJs(`document.querySelector('#sv-speaknew').getAttribute('aria-pressed')`)) === 'false', 'the toggle turns it off');
  ok(!errorsSince(n).length, 'no page errors on the board', JSON.stringify(errorsSince(n).map((e) => e.params)).slice(0, 600));

  // 7. In Telugu: understood and answered in Telugu; "అవును" does it
  await prefs('te', 'light');
  n = await open(`${BASE}/suppliers`);
  await type(`ఆర్డర్ ${N2} తీసుకో`);
  ok(await until(`/తీసుకోనా\\?/.test(document.querySelector('#sv-reply').textContent)`), 'te: read back in Telugu', await reply());
  ok((await evalJs(`document.querySelector('#sv-label').textContent`)) === 'నొక్కి మాట్లాడండి', 'te: the mic is labelled in Telugu');
  for (const theme of ['light', 'dark']) {
    await prefs('te', theme);
    if (theme === 'dark') { await open(`${BASE}/suppliers`); await type(`ఆర్డర్ ${N2} తీసుకో`); await until(`/తీసుకోనా\\?/.test(document.querySelector('#sv-reply').textContent)`); }
    for (const w of [1300, 390]) {
      await size(w);
      await evalJs(`document.querySelector('#voice').scrollIntoView({ block: 'start', behavior: 'instant' })`);
      await shot(`readback-${w}-te-${theme}`);
      ok(await noSideways(), `te ${theme} ${w}: no sideways scrolling`);
    }
  }
  await size(1300);
  await type('అవును');
  ok(await until(`document.querySelector('#col-going').textContent.includes('#${N2}')`), 'te: "అవును" moves the order', await reply());
  ok(/అయింది/.test(await reply()), 'te: said done in Telugu', await reply());
  const te = await evalJs(`fetch('/api/supplier/understand', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'నల్ల దారం ధర 40', lang: 'te' }) }).then((r) => r.json())`);
  ok(te.kind === 'price' && te.price === 40 && /నల్ల దారం/.test(te.say), 'te: a price said in Telugu', JSON.stringify(te));
  ok(!errorsSince(n).length, 'te: no page errors', JSON.stringify(errorsSince(n).map((e) => e.params)).slice(0, 600));

  // 8. The board with its mic, in each look; at 360 nothing scrolls sideways
  for (const [lang, theme] of [['en', 'light'], ['en', 'dark'], ['te', 'light'], ['te', 'dark']]) {
    await prefs(lang, theme);
    for (const w of [1300, 390]) {
      await size(w);
      await open(`${BASE}/suppliers`);
      ok(!(await empties()).length, `${lang} ${theme} ${w}: fully worded`, JSON.stringify(await empties()));
      ok(await noSideways(), `${lang} ${theme} ${w}: no sideways scrolling`);
      await shot(`board-${w}-${lang}-${theme}`);
    }
  }
  await prefs('en', 'light');
  await size(360);
  await open(`${BASE}/suppliers`);
  await type(`order ${N1} is out for delivery`);
  await until(`!document.querySelector('#sv-card').hidden`);
  ok(await noSideways(), '360: the board and its card do not scroll sideways');
  await shot('readback-360-en-light');
  await type('no');

  // 9. Signing up by voice: one sentence fills the form, the PIN is left to type
  await size(1300);
  await evalJs(`document.querySelector('#signout').click()`);
  await sleep(500);
  n = await open(`${BASE}/suppliers/signup`);
  await evalJs(`(() => { const i = document.querySelector('#su-say'); i.value = 'Test Thread Traders, owner Test Owner, 91234 00099, Test Bazaar Test City, I sell to tailors and salons'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
  ok(await until(`document.querySelector('#signup-form').elements.phone.value.replace(/\\D/g, '') === '9123400099'`), 'the sentence fills the phone');
  const filled = await evalJs(`(() => { const f = document.querySelector('#signup-form').elements; return { name: f.name.value, owner: f.ownerName.value, area: f.area.value, pin: f.pin.value,
    kinds: [...document.querySelectorAll('#kind-grid input:checked')].map((i) => i.value), msg: document.querySelector('#su-voice-msg').textContent, focus: document.activeElement?.name, open: document.querySelector('#signup-dlg').open }; })()`);
  ok(filled.name === 'Test Thread Traders' && filled.owner === 'Test Owner' && filled.area === 'Test Bazaar Test City' && filled.kinds.join() === 'tailor,salon', 'name, owner, area and kinds filled', JSON.stringify(filled));
  ok(filled.pin === '' && filled.focus === 'pin' && filled.open, 'the PIN is left empty and focused, nothing sent', JSON.stringify(filled));
  await shot('signup-voice-1300-en-light');
  await size(390);
  ok(await noSideways(), '390: the sign-up window with its voice box does not scroll sideways');
  await shot('signup-voice-390-en-light');
  ok(!errorsSince(n).length, 'sign-up by voice: no page errors', JSON.stringify(errorsSince(n).map((e) => e.params)).slice(0, 600));
} catch (e) {
  fail++;
  console.log('FAIL browser run:', e.stack ?? e);
} finally {
  try { ws?.close(); } catch { /* already closed */ }
  chrome.kill(); server.kill(); standIn.closeAllConnections?.(); standIn.close();
  await sleep(700);
  for (const dir of [dataDir, profile]) { try { rmSync(dir, { recursive: true, force: true }); } catch { /* still held by the browser */ } }
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
