// Drives headless Chrome (or Edge) through a spoken sentence when cloud speech fails: the page says so in a
// few words, this phone's own speech listens at once, the owner only repeats it, and the card's "How this
// was understood" says who heard it and why. A stand-in plays a Sarvam that never answers (no Whisper is
// set), and the page's microphone, recorder and speech recognition are stand-ins too: headless has no mic.
// Usage: npm run test:browser   (or: node test/browser-speech.mjs [appDir] [port])
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const appDir = process.argv[2] || path.join(import.meta.dirname, '..');
const PORT = Number(process.argv[3] || 3462);
const DEBUG_PORT = Number(process.env.DEBUG_PORT || 9336); // another run at the same time can set its own
const CHROME = [process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].find((p) => p && existsSync(p));
if (!CHROME) { console.log('No Chrome or Edge found: set CHROME_PATH. Skipping the browser test.'); process.exit(0); }
const BASE = `http://localhost:${PORT}`;
const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-speech-ui-'));
const profile = mkdtempSync(path.join(tmpdir(), 'vyapari-chrome-'));
let pass = 0, fail = 0;
const ok = (c, n, x = '') => { if (c) pass++; else { fail++; console.log(`FAIL ${n} ${x}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The stand-in Sarvam: speech-to-text never answers (the server gives up after its timeout); its voice fails. Its chat
// model reads one sentence for the Counter (Sunil's), with three blouses where the rules heard two; any other fails.
const sarvam = { stt: 0 };
const standIn = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (req.url.includes('/speech-to-text')) { sarvam.stt++; return; } // hangs
    if (req.url.includes('chat/completions') && body.includes('Sunil two blouses')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ kind: 'order', name: 'Sunil', items: [{ id: 1, qty: 3 }, { id: 3, qty: 1 }], advance: 300 }) } }] }));
    }
    res.writeHead(500, { 'content-type': 'application/json' });
    res.end('{}');
  });
});
await new Promise((r) => standIn.listen(0, r));

const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
  cwd: appDir, env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, SINGLE_SHOP: '1', OWNER_PIN: '', TZ: 'Asia/Kolkata', WHISPER_URL: '', OLLAMA_URL: '', GEMINI_API_KEY: '',
    SARVAM_API_KEY: 'test-key', SARVAM_URL: `http://127.0.0.1:${standIn.address().port}`, SARVAM_STT_TIMEOUT_MS: '800' },
});
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1280,1400',
  ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank',
]);

// Before the page's own scripts: a microphone that hears a voice for 0.6 s, a recorder that gives a clip,
// a meter that follows that voice, a voice that finishes at once, and the browser's speech recognition
// saying the next of window.__says. ?norec: a browser with no speech recognition at all. ?nomic: the mic is blocked
// (the browser refuses the microphone, and its speech recognition answers "not-allowed").
const STUBS = `(() => {
  window.__log = { recognised: 0, recorded: 0 };
  window.__says = [];
  window.__loudUntil = 0;
  const stream = { getTracks: () => [{ stop() {} }] };
  const blocked = location.search.includes('nomic');
  try { Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => { if (blocked) throw new DOMException('Permission denied', 'NotAllowedError'); window.__loudUntil = performance.now() + 600; return stream; } }, configurable: true }); } catch {}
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
    close() { return Promise.resolve(); }
  };
  speechSynthesis.speak = (u) => setTimeout(() => u.onend?.(), 20);
  if (location.search.includes('norec')) { window.SpeechRecognition = undefined; window.webkitSpeechRecognition = undefined; return; }
  window.SpeechRecognition = window.webkitSpeechRecognition = class {
    // One sentence each time it is started. Kept open (continuous) it waits to be stopped, as Chrome does.
    start() {
      window.__log.recognised++;
      if (blocked) { setTimeout(() => { this.onerror?.({ error: 'not-allowed' }); this.end(); }, 30); return; }
      const said = window.__says.shift() ?? '';
      this.ended = false;
      setTimeout(() => {
        this.onspeechstart?.();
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
  await send('Network.enable', {}, s);
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1400, deviceScaleFactor: 1, mobile: false }, s);
  await send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Kolkata' }, s);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: STUBS }, s);
  const evalJs = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, s)).result?.value;
  // The failing stand-in answers 502 for speech and voice: those are expected; anything else is a page error.
  const errorsSince = (n) => events.slice(n).filter((e) => e.method === 'Runtime.exceptionThrown'
    || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error')
    || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error' && !/api\/(speech|transcriptions)/.test(e.params.entry.url ?? '')));
  const open = async (url) => {
    const n = events.length;
    await send('Page.navigate', { url }, s);
    await sleep(1000);
    for (let i = 0; i < 40 && !(await evalJs(`document.querySelector('#speech-mode')?.value === 'sarvam'`)); i++) await sleep(200); // the page has its data
    return n;
  };
  const until = async (expr, ms = 15000) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(200)) if (await evalJs(expr)) return true; return false; };

  for (let i = 0; i < 40; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { await sleep(250); } }

  // 1. The Counter's mic, with cloud speech chosen: the cloud never answers, so the phone listens and the owner repeats it
  let n = await open(`${BASE}/?lang=en#counter`);
  ok(await until(`document.querySelector('#speech-mode')?.value === 'sarvam'`, 8000), 'cloud speech is the chosen engine', await evalJs(`document.querySelector('#speech-mode')?.value`));
  const ordersBefore = (await (await fetch(`${BASE}/api/state`)).json()).orders.length;
  await evalJs(`window.__says = ['Lakshmi 2 blouses Friday advance 300', 'stop']; document.querySelector('#mic').click()`);
  ok(await until(`!!document.querySelector('#notice-counter-speech')`), 'a notice says the cloud did not answer');
  const notice = await evalJs(`document.querySelector('#notice-counter-speech')?.textContent ?? ''`);
  ok(/Cloud speech didn't answer \(no reply in time\)/.test(notice) && /this phone's own speech is listening/i.test(notice), 'in plain words, with the reason', notice);
  ok(await until(`!document.querySelector('#draft').hidden && /Lakshmi/.test(document.querySelector('#draft').textContent)`), 'the sentence said once more becomes the card');
  const log = await evalJs(`window.__log`);
  // the sentence, the stop, and then the yes it listens for after reading the card back: all by the phone
  ok(log.recorded === 1 && log.recognised >= 2, 'one recording went to the cloud; the phone heard the sentence and the stop', JSON.stringify(log));
  ok(sarvam.stt === 1, 'the cloud was asked once', String(sarvam.stt));
  const how = await evalJs(`document.querySelector('#draft').textContent`);
  ok(how.includes('Heard by this phone: cloud speech did not answer (no reply in time)'), 'the card says the phone heard it, and why', how.slice(-600));
  ok((await (await fetch(`${BASE}/api/state`)).json()).orders.length === ordersBefore, 'nothing is saved before the yes');
  ok(!errorsSince(n).length, 'counter: no page errors', JSON.stringify(errorsSince(n).map((e) => e.params)).slice(0, 600));

  // 2. Within the rest, the Supplies mic goes straight to the phone: the failing cloud is not asked again
  await evalJs(`document.querySelector('[data-tab="supplies"]')?.click()`);
  await sleep(800);
  await evalJs(`window.__says = ['2 reels black thread']; document.querySelector('#supply-mic').click()`);
  await sleep(800);
  await evalJs(`document.querySelector('#supply-mic').click()`); // the owner taps the mic to finish, as with the phone's own speech always
  ok(await until(`/Black thread/i.test(document.querySelector('#supplies-cart')?.textContent ?? '')`), 'the supplies said reach the order');
  ok(sarvam.stt === 1 && (await evalJs(`window.__log.recorded`)) === 1, 'heard by the phone, without a recording to the cloud', JSON.stringify([sarvam.stt, await evalJs(`window.__log`)]));

  // 3. A fresh page (no rest yet), the Supplies mic: it records for the cloud, which fails, so the phone hears it, said in a toast there
  n = await open(`${BASE}/supplies?lang=en`);
  await evalJs(`window.__says = ['3 reels white thread']; document.querySelector('#supply-mic').click()`);
  ok(await until(`/didn't answer/.test(document.querySelector('#toast .toast-text')?.textContent ?? '')`, 12000), 'away from the Counter, a toast says it', await evalJs(`document.querySelector('#toast .toast-text')?.textContent`));
  ok(await until(`window.__log.recognised === 1`), 'the phone listens by itself');
  await sleep(500);
  await evalJs(`document.querySelector('#supply-mic').click()`);
  ok(await until(`/White thread/i.test(document.querySelector('#supplies-cart')?.textContent ?? '')`), 'and hears what was said', await evalJs(`document.querySelector('#supplies-heard')?.textContent`));
  const log3 = await evalJs(`window.__log`);
  ok(log3.recognised >= 1 && log3.recorded >= 1, 'after one try on the server (the cloud is resting there now, so it answers at once)', JSON.stringify([sarvam.stt, log3]));
  ok(!errorsSince(n).length, 'supplies: no page errors', JSON.stringify(errorsSince(n).map((e) => e.params)).slice(0, 600));

  // 4. A browser with no speech recognition of its own: the type box is ready, with the same few words
  await evalJs(`sessionStorage.clear()`); // the card from the first part is kept in the tab: a fresh Counter
  n = await open(`${BASE}/?lang=en&norec=1#counter`);
  await evalJs(`document.querySelector('#mic').click()`);
  ok(await until(`/Speech didn't come through/.test(document.querySelector('#notice-counter-speech')?.textContent ?? '')`), 'it says speech did not come through',
    await evalJs(`JSON.stringify([document.querySelector('#notice-counter')?.textContent, document.querySelector('#toast')?.textContent, window.__log, document.querySelector('#transcript')?.textContent, typeof window.webkitSpeechRecognition])`));
  ok(await until(`document.activeElement?.id === 'type-input'`), 'and the type box is ready', await evalJs(`document.activeElement?.id`));
  ok(!errorsSince(n).length, 'no recognition: no page errors', JSON.stringify(errorsSince(n).map((e) => e.params)).slice(0, 600));

  // 5. In Telugu, the words are Telugu
  await evalJs(`sessionStorage.clear()`);
  n = await open(`${BASE}/?lang=te#counter`);
  await evalJs(`window.__says = ['లక్ష్మి రెండు బ్లౌజులు శుక్రవారం', 'ఆపు']; document.querySelector('#mic').click()`);
  ok(await until(`/జవాబివ్వలేదు/.test(document.querySelector('#notice-counter-speech')?.textContent ?? '')`), 'the notice is in Telugu', await evalJs(`document.querySelector('#notice-counter-speech')?.textContent`));
  ok(await until(`/ఈ ఫోన్ విన్నది/.test(document.querySelector('#draft')?.textContent ?? '')`), "and so is the card's disclosure");

  // The way of listening: only Settings remembers a choice; a fallback never does. The page is ready once its data is drawn.
  const openReady = async (url) => {
    const k = events.length;
    await send('Page.navigate', { url }, s);
    await sleep(800);
    await until(`!document.documentElement.classList.contains('sk-loading') && !!document.querySelector('#mic')`, 10000);
    await sleep(300);
    return k;
  };
  // Recordings the page sent to cloud speech since an event index (the server may answer at once while the cloud rests there)
  const cloudPosts = (k) => events.slice(k).filter((e) => e.method === 'Network.requestWillBeSent' && /\/api\/transcriptions\?.*engine=cloud/.test(e.params.request?.url ?? '')).length;
  const cloudPosted = async (k, ms = 8000) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(150)) if (cloudPosts(k) > 0) return true; return false; };

  // 7. A phone that saved 'browser' as a fallback before choices were kept apart (no 'modeChosen'): the cloud is back by
  // itself on the next load, and the Counter's mic records for it again
  await evalJs(`sessionStorage.clear(); localStorage.setItem('mode', 'browser'); localStorage.removeItem('modeChosen')`);
  n = await openReady(`${BASE}/?lang=en#counter`);
  ok(await until(`document.querySelector('#speech-mode')?.value === 'sarvam'`, 5000), 'a stale "browser" fallback is healed: cloud speech is the engine again', await evalJs(`document.querySelector('#speech-mode')?.value`));
  ok((await evalJs(`localStorage.getItem('mode')`)) === null, 'the stale fallback is forgotten, nothing is remembered as chosen', String(await evalJs(`localStorage.getItem('mode')`)));
  ok(await evalJs(`document.querySelector('#speech-standin')?.hidden === true`), 'no stand-in line under the Settings box');
  const rec7 = await evalJs(`window.__log.recorded`);
  const k7 = events.length;
  await evalJs(`window.__says = ['Lakshmi one blouse', 'stop']; document.querySelector('#mic').click()`);
  ok(await until(`window.__log.recorded > ${rec7}`), 'the Counter mic records for the cloud');
  ok(await cloudPosted(k7), 'and the recording goes to /api/transcriptions?engine=cloud', String(cloudPosts(k7)));
  ok(await until(`!document.querySelector('#draft').hidden && /Lakshmi/.test(document.querySelector('#draft').textContent)`), 'the sentence becomes the card');
  ok((await evalJs(`localStorage.getItem('mode')`)) === null, "the cloud's failure on that sentence did not write 'browser' as a choice");
  ok(!errorsSince(n).length, 'healed mode: no page errors', JSON.stringify(errorsSince(n).map((e) => e.params)).slice(0, 600));

  // 8. The phone's own speech chosen outright in Settings stays chosen: the cloud is not asked
  await evalJs(`sessionStorage.clear(); localStorage.setItem('mode', 'browser'); localStorage.setItem('modeChosen', '1')`);
  n = await openReady(`${BASE}/?lang=en#counter`);
  ok((await evalJs(`document.querySelector('#speech-mode')?.value`)) === 'browser', 'the Settings box shows the choice', await evalJs(`document.querySelector('#speech-mode')?.value`));
  ok(await evalJs(`document.querySelector('#speech-standin')?.hidden === true`), 'nothing stands in for a choice that is ready');
  const rec8 = await evalJs(`window.__log.recorded`);
  const stt8 = sarvam.stt;
  const heard8 = await evalJs(`window.__log.recognised`);
  await evalJs(`window.__says = ['Lakshmi one blouse', 'stop']; document.querySelector('#mic').click()`);
  ok(await until(`window.__log.recognised > ${heard8}`), 'the Counter mic listens with the phone');
  ok(await until(`!document.querySelector('#draft').hidden && /Lakshmi/.test(document.querySelector('#draft').textContent)`), 'and the sentence becomes the card');
  ok((await evalJs(`window.__log.recorded`)) === rec8 && sarvam.stt === stt8, 'nothing was recorded for the cloud', JSON.stringify([rec8, await evalJs(`window.__log.recorded`), stt8, sarvam.stt]));
  ok((await evalJs(`localStorage.getItem('mode')`)) === 'browser', 'the choice is kept');

  // 9. Cloud speech off for a moment when the page loads (the day's room used up, say): the phone stands in, says so under
  // the Settings box, and nothing is remembered, so the next load has the cloud back
  await evalJs(`sessionStorage.clear(); localStorage.removeItem('mode'); localStorage.removeItem('modeChosen')`);
  await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/state*', requestStage: 'Response' }] }, s);
  const seen9 = events.length;
  await send('Page.navigate', { url: `${BASE}/?lang=en#settings` }, s);
  let paused = null;
  for (let i = 0; i < 100 && !paused; i++) { paused = events.slice(seen9).find((e) => e.method === 'Fetch.requestPaused'); if (!paused) await sleep(100); }
  ok(Boolean(paused), 'the state request was held to be changed');
  if (paused) {
    const body = await send('Fetch.getResponseBody', { requestId: paused.params.requestId }, s);
    const json = JSON.parse(Buffer.from(body.body, body.base64Encoded ? 'base64' : 'utf8').toString('utf8'));
    json.features.sarvam = false;
    await send('Fetch.fulfillRequest', { requestId: paused.params.requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'application/json' }], body: Buffer.from(JSON.stringify(json)).toString('base64') }, s);
  }
  await send('Fetch.disable', {}, s);
  await until(`!document.documentElement.classList.contains('sk-loading') && !!document.querySelector('#mic')`, 10000);
  await sleep(300);
  ok((await evalJs(`document.querySelector('#speech-mode')?.value`)) === 'browser', 'with the cloud off, the phone listens for now', await evalJs(`document.querySelector('#speech-mode')?.value`));
  ok(await until(`document.querySelector('#speech-standin')?.hidden === false && /listening for now/.test(document.querySelector('#speech-standin')?.textContent ?? '')`, 3000),
    'and a line under the box says so', await evalJs(`document.querySelector('#speech-standin')?.outerHTML`));
  ok((await evalJs(`localStorage.getItem('mode')`)) === null, 'a stand-in is not remembered as a choice', String(await evalJs(`localStorage.getItem('mode')`)));
  n = await openReady(`${BASE}/?lang=en#counter`);
  ok(await until(`document.querySelector('#speech-mode')?.value === 'sarvam'`, 5000), 'the next load has the cloud back', await evalJs(`document.querySelector('#speech-mode')?.value`));
  ok(!errorsSince(n).length, 'stand-in mode: no page errors', JSON.stringify(errorsSince(n).map((e) => e.params)).slice(0, 600));

  // 10. The Counter's mic and the Assistant's mic, tapped in turn with the cloud available: both record for the cloud,
  // and the Counter's card says who heard it, as the Assistant's page does
  const k10 = events.length;
  await evalJs(`window.__says = ['Lakshmi one blouse', 'stop']; document.querySelector('#mic').click()`);
  ok(await cloudPosted(k10), "the Counter's mic posts to the cloud", String(cloudPosts(k10)));
  ok(await until(`!document.querySelector('#draft').hidden && /Lakshmi/.test(document.querySelector('#draft').textContent)`), 'the Counter has its card');
  ok(/Heard by this phone: cloud speech did not answer/.test(await evalJs(`document.querySelector('#draft').textContent`)), "the card says who heard it, and why");
  // (a fresh page: on the one above, the phone now stands in for the cloud that failed, for both mics alike)
  await evalJs(`sessionStorage.clear()`);
  await openReady(`${BASE}/?lang=en#assistant`);
  await until(`!document.querySelector('#agent-mic')?.disabled`, 5000);
  const k10b = events.length;
  await evalJs(`window.__says = ['how much does Lakshmi owe']; document.querySelector('#agent-mic').click()`);
  ok(await cloudPosted(k10b), "the Assistant's mic posts to the cloud the same way", String(cloudPosts(k10b)));
  await evalJs(`document.querySelector('#agent-mic').click()`); // stop talking
  ok((await evalJs(`localStorage.getItem('mode')`)) === null, 'neither mic remembered a mode');

  // 11. The mic blocked: every mic says so where it was pressed. Supplies, the Price list and Home's Ask said nothing
  // (their failure went to the Counter's notice, on a tab not shown); now the notice at the top of the page and a toast.
  for (const [where, url, mic] of [['Supplies', '/supplies', '#supply-mic'], ['the Price list', '/prices', '#price-mic'], ['Home', '/', '#ask-mic']]) {
    await evalJs(`sessionStorage.clear()`);
    const k = await openReady(`${BASE}${url}?lang=en&nomic=1`);
    await evalJs(`document.querySelector('${mic}').click()`);
    ok(await until(`/microphone can't be used/i.test(document.querySelector('#notice-top-mic')?.textContent ?? '') && !!document.querySelector('#notice-top-mic')?.offsetParent`, 8000),
      `${where}: a blocked mic says so on the page`, await evalJs(`JSON.stringify([location.pathname, document.querySelector('#notice-top')?.textContent, document.querySelector('#notice-counter')?.textContent, window.__log])`));
    ok(await until(`/microphone can't be used/i.test(document.querySelector('#toast .toast-text')?.textContent ?? '')`, 3000), `${where}: and in a toast`, await evalJs(`document.querySelector('#toast .toast-text')?.textContent`));
    ok(!(await evalJs(`Boolean(document.querySelector('#notice-counter-mic'))`)), `${where}: not on the Counter's hidden notice`);
    // (a reply still coming back to the Assistant's mic of the part above, from the failing stand-in, is not this page's)
    const errs = errorsSince(k).filter((e) => !/api\/assistant/.test(e.params?.entry?.url ?? ''));
    ok(!errs.length, `${where} blocked mic: no page errors`, JSON.stringify(errs.map((e) => e.params)).slice(0, 600));
  }
  // The Counter's own mic keeps its own notice
  await evalJs(`sessionStorage.clear()`);
  await openReady(`${BASE}/?lang=en&nomic=1#counter`);
  await evalJs(`document.querySelector('#mic').click()`);
  ok(await until(`/microphone can't be used/i.test(document.querySelector('#notice-counter-mic')?.textContent ?? '')`, 8000), "the Counter's blocked mic says so on the Counter",
    await evalJs(`document.querySelector('#notice-counter')?.textContent`));

  // 12. Two readings that differ on a count, neither sure (the rules left a number over): the card is amber, says
  // "Two readings: pick one", and a spoken yes does not save it; once one is picked, it is a plain card again
  await evalJs(`sessionStorage.clear(); localStorage.setItem('mode', 'browser'); localStorage.setItem('modeChosen', '1')`);
  const k12 = await openReady(`${BASE}/?lang=en#counter`);
  const before12 = (await (await fetch(`${BASE}/api/state`)).json()).orders.length;
  await evalJs(`window.__says = ['Sunil two blouses and one kurti please, advance 300, and 45', 'stop', 'yes']; document.querySelector('#mic').click()`);
  ok(await until(`!document.querySelector('#draft').hidden && /Sunil/.test(document.querySelector('#draft').textContent)`, 12000), 'the card for Sunil opens');
  ok(await until(`/Two readings: pick one/.test(document.querySelector('#draft .story-tag.warn')?.textContent ?? '')`, 5000), 'the card is amber: two readings, pick one',
    await evalJs(`document.querySelector('#draft .story')?.textContent`));
  ok(await evalJs(`Boolean(document.querySelector('#draft .also-heard.torn p.warn [data-action="use-doubt"]'))`), "the other reading is beside it, amber, one tap away");
  ok(await until(`/heard this two ways/.test(document.querySelector('#toast .toast-text')?.textContent ?? '')`, 10000), 'a spoken yes is answered "I heard this two ways"',
    await evalJs(`JSON.stringify([document.querySelector('#toast .toast-text')?.textContent, window.__log, window.__says])`));
  await sleep(600);
  ok((await (await fetch(`${BASE}/api/state`)).json()).orders.length === before12, 'and nothing is saved');
  await evalJs(`document.querySelector('#draft [data-action="use-doubt"]').click()`);
  ok(await until(`!document.querySelector('#draft .story-tag.warn') && /3 × Blouse|Blouse × 3|3 Blouse/i.test(document.querySelector('#draft .story')?.textContent ?? '')`, 4000), 'one picked: no longer amber, with the reading picked',
    await evalJs(`document.querySelector('#draft .story')?.textContent`));
  ok(!errorsSince(k12).length, 'two readings: no page errors', JSON.stringify(errorsSince(k12).map((e) => e.params)).slice(0, 600));

  // 13. An advance more than the order comes to (the server refuses it: 409 overpaid): the card says so first, in amber,
  // and the warning goes once the advance is put right
  await evalJs(`sessionStorage.clear()`);
  const k13 = await openReady(`${BASE}/?lang=en&say=${encodeURIComponent('Lakshmi one blouse advance 900')}`);
  ok(await until(`/₹900 is more than this order's ₹350/.test(document.querySelector('#draft .story-over')?.textContent ?? '')`, 8000), 'an advance above the total: an amber line on the card',
    await evalJs(`document.querySelector('#draft .story')?.textContent`));
  ok(/Check the amount/.test(await evalJs(`document.querySelector('#draft .story-over .story-tag.warn')?.textContent ?? ''`)), 'with an amber chip');
  await evalJs(`(() => { const a = document.querySelector('#draft [data-k="advance"]'); a.value = '300'; a.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  ok(await until(`!document.querySelector('#draft .story-over')`, 3000), 'put right, the warning goes');
  ok(!errorsSince(k13).length, 'overpaid: no page errors', JSON.stringify(errorsSince(k13).map((e) => e.params)).slice(0, 600));

  // 14. The Price list's own mic (last: the item it saves stays on this shop's list): what is said there is read
  // as the Counter would, shown under the form, and saved on the yes, all on the Price list
  await evalJs(`sessionStorage.clear()`);
  n = await open(`${BASE}/prices?lang=en`);
  await evalJs(`window.__says = ['hair spa 500']; document.querySelector('#price-mic').click()`);
  ok(await until(`window.__log.recognised >= 1`), 'the Price list mic listens with the phone');
  await sleep(500);
  await evalJs(`document.querySelector('#price-mic').click()`); // the owner taps it to finish
  ok(await until(`/Hair spa/i.test(document.querySelector('#price-heard')?.textContent ?? '') && !!document.querySelector('[data-price-yes]')`, 12000), 'the item said is shown under the form, with Add',
    await evalJs(`JSON.stringify([location.pathname, document.querySelector('#price-heard')?.textContent])`));
  ok(/500/.test(await evalJs(`document.querySelector('#price-heard').textContent`)), 'with its price');
  ok(!(await evalJs(`document.querySelector('#tab-prices').hidden`)), 'and the Price list stays open');
  ok(!(await (await fetch(`${BASE}/api/state`)).json()).services.some((s) => /hair spa/i.test(s.name_en ?? '')), 'nothing is on the list before the yes');
  await evalJs(`document.querySelector('[data-price-yes]').click()`);
  ok(await until(`/hair spa/i.test(document.querySelector('#prices-table')?.textContent ?? '')`, 8000), 'Add puts it on the list, on this page',
    await evalJs(`JSON.stringify([location.pathname, document.querySelector('#price-heard')?.textContent])`));
  ok(!errorsSince(n).length, 'price list mic: no page errors', JSON.stringify(errorsSince(n).map((e) => e.params)).slice(0, 600));
  // and a sentence with no item in it is said so on the Price list itself, which stays open
  n = await open(`${BASE}/prices?lang=en`);
  await evalJs(`window.__says = ['hello there']; document.querySelector('#price-mic').click()`);
  ok(await until(`/Listening/.test(document.querySelector('#price-heard')?.textContent ?? '')`), 'the line under the form says it is listening');
  ok(await until(`window.__log.recognised >= 1`, 12000), 'and the phone listens');
  await sleep(500);
  await evalJs(`document.querySelector('#price-mic').click()`);
  ok(await until(`/Didn.t catch an item/.test(document.querySelector('#price-heard')?.textContent ?? '') && !document.querySelector('#tab-prices').hidden`, 12000), 'a miss is said under the form, and the Price list stays',
    await evalJs(`JSON.stringify([document.querySelector('#price-heard')?.textContent, location.pathname])`));
  ok(!errorsSince(n).length, 'price list miss: no page errors', JSON.stringify(errorsSince(n).map((e) => e.params)).slice(0, 600));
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
