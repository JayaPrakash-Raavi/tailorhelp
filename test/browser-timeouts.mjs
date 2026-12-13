// Drives headless Chrome (or Edge) through requests that never come back. A request from the page that hangs is
// given up on at its time limit: the spinner stops, the owner reads "That took too long" in the shop's language
// (not "no connection"), and the next try works. And with a Sarvam stand-in that never answers, the Assistant
// says it is slow just now (no endless dots), rests, and is back by itself once the rest is over.
// Usage: node test/browser-timeouts.mjs [appDir] [port]
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const appDir = process.argv[2] || path.join(import.meta.dirname, '..');
const PORT = Number(process.argv[3] || 3466);
const DEBUG_PORT = Number(process.env.DEBUG_PORT || 9337);
const CHROME = [process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].find((p) => p && existsSync(p));
if (!CHROME) { console.log('No Chrome or Edge found: set CHROME_PATH. Skipping the browser test.'); process.exit(0); }
const BASE = `http://localhost:${PORT}`;
const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-timeouts-ui-'));
const profile = mkdtempSync(path.join(tmpdir(), 'vyapari-chrome-'));
let pass = 0, fail = 0;
const ok = (c, n, x = '') => { if (c) pass++; else { fail++; console.log(`FAIL ${n} ${x}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const REST_MS = 6000;

// The stand-in Sarvam: nothing it is asked ever answers
const asked = { chat: 0, tts: 0 };
const standIn = http.createServer((req, res) => {
  req.on('data', () => {});
  req.on('end', () => { if (req.url.includes('chat')) asked.chat++; if (req.url.includes('text-to-speech')) asked.tts++; });
});
await new Promise((r) => standIn.listen(0, r));

const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
  cwd: appDir, env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, SINGLE_SHOP: '1', OWNER_PIN: '', TZ: 'Asia/Kolkata', WHISPER_URL: '', OLLAMA_URL: '', GEMINI_API_KEY: '',
    COUNTER_AI: 'off', SARVAM_API_KEY: 'test-key', SARVAM_URL: `http://127.0.0.1:${standIn.address().port}`, SERVICE_REST_MS: String(REST_MS),
    AGENT_ROUND_MS: '1200', AGENT_TURN_MS: '3000', SARVAM_TTS_TIMEOUT_MS: '800', SARVAM_STT_TIMEOUT_MS: '800' },
});
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1280,1400',
  ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank',
]);

// Before the page's own scripts: every time limit a tenth as long (the Counter's 25 s is 2.5 s), and a voice
// that finishes at once (headless has none)
const STUBS = `(() => {
  window.__requestScale = 0.1;
  speechSynthesis.speak = (u) => setTimeout(() => u.onend?.(), 20);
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
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1400, deviceScaleFactor: 1, mobile: false }, s);
  await send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Kolkata' }, s);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: STUBS }, s);
  const evalJs = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, s)).result?.value;
  // Requests given up on, the Assistant's 503 and the voice's failures are expected; anything else is a page error.
  const errorsSince = (n) => events.slice(n).filter((e) => e.method === 'Runtime.exceptionThrown'
    || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error')
    || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error' && !/\/api\//.test(e.params.entry.url ?? '')));
  const open = async (url) => {
    const n = events.length;
    await send('Page.navigate', { url }, s);
    await sleep(1000);
    for (let i = 0; i < 40 && !(await evalJs(`Boolean(document.querySelector('#type-input'))`)); i++) await sleep(200);
    await sleep(500);
    return n;
  };
  const until = async (expr, ms = 15000) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(150)) if (await evalJs(expr)) return true; return false; };
  for (let i = 0; i < 40; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { await sleep(250); } }

  // 1. The Counter: the server's answer to a typed sentence never comes (held here, in the browser)
  let n = await open(`${BASE}/?lang=en#counter`);
  await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/counter/understand*' }] }, s); // paused, and never let go
  const t0 = Date.now();
  await evalJs(`document.querySelector('#type-input').value = 'Lakshmi 2 blouses Friday'; document.querySelector('#type-form').requestSubmit()`);
  ok(await until(`document.querySelector('#draft')?.getAttribute('aria-busy') === 'true'`, 2000), 'the card shows it is working');
  ok(await until(`/That took too long/.test(document.querySelector('#toast')?.textContent ?? '')`, 8000), 'the owner is told it took too long',
    await evalJs(`document.querySelector('#toast')?.textContent`));
  const gaveUp = Date.now() - t0;
  ok(gaveUp < 6000, `given up on at its limit, not left spinning (${gaveUp} ms)`);
  ok(await evalJs(`document.querySelector('#draft').getAttribute('aria-busy') !== 'true' && !document.querySelector('#draft .spinner') && !document.querySelector('#type-input').disabled`),
    'the spinner is gone and the type box can be used again');
  ok(!(await evalJs(`Boolean(document.querySelector('#notice-top-offline'))`)), 'a slow answer is not called "no connection"');
  // The next try, with the server answering again, works
  await send('Fetch.disable', {}, s);
  await evalJs(`document.querySelector('#type-input').value = 'Lakshmi 2 blouses Friday'; document.querySelector('#type-form').requestSubmit()`);
  ok(await until(`!document.querySelector('#draft').hidden && /Lakshmi/.test(document.querySelector('#draft').textContent)`, 8000), 'the same sentence, sent again, becomes the card');
  ok(!errorsSince(n).length, 'counter: no page errors', JSON.stringify(errorsSince(n).map((e) => e.params)).slice(0, 600));

  // 2. The same in Telugu: the words are the shop's language
  await evalJs(`sessionStorage.clear()`);
  n = await open(`${BASE}/?lang=te#counter`);
  await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/counter/understand*' }] }, s);
  await evalJs(`document.querySelector('#type-input').value = 'లక్ష్మి రెండు బ్లౌజులు'; document.querySelector('#type-form').requestSubmit()`);
  ok(await until(`/చాలా సమయం పట్టింది/.test(document.querySelector('#toast')?.textContent ?? '')`, 8000), 'told in Telugu', await evalJs(`document.querySelector('#toast')?.textContent`));
  await send('Fetch.disable', {}, s);

  // 3. The Assistant, with a Sarvam that never answers: told it is slow just now, the dots stop, it rests, and comes back
  await evalJs(`sessionStorage.clear()`);
  n = await open(`${BASE}/?lang=en#assistant`);
  ok(await until(`document.querySelector('#agent-lede')?.textContent.length > 0`, 5000), 'the Assistant is on');
  const a0 = Date.now();
  await evalJs(`(() => { document.querySelector('#agent-input').value = 'how much does Lakshmi owe'; document.querySelector('#agent-form').requestSubmit(); })()`);
  ok(await until(`/slow just now/.test(document.querySelector('#agent-log .agent-msg.bot')?.textContent ?? '')`, 10000), 'the answer says the Assistant is slow just now',
    await evalJs(`document.querySelector('#agent-log')?.textContent`));
  ok(Date.now() - a0 < 6000, `within the server's limit for one round (${Date.now() - a0} ms)`);
  ok(await until(`!document.querySelector('#agent-log .agent-wait')`, 3000), 'the dots are gone');
  ok(await until(`/slow just now/.test(document.querySelector('#notice-assistant-off')?.textContent ?? '')`, 3000), 'a card says it is resting, and that the Counter still takes everything',
    await evalJs(`document.querySelector('#notice-assistant')?.textContent`));
  const health = await (await fetch(`${BASE}/api/health`)).json();
  ok(health.agent === false && health.resting?.agent?.why === 'slow', '/api/health says it is resting', JSON.stringify(health));
  const chats = asked.chat;
  // Asked again while it rests: answered at once, without asking Sarvam
  await evalJs(`(() => { document.querySelector('#agent-input').value = 'and who is late'; document.querySelector('#agent-form').requestSubmit(); })()`);
  await sleep(1500);
  ok(asked.chat === chats, 'a resting Assistant is not asked', `${chats} -> ${asked.chat}`);
  // When the rest is over the page asks again by itself, and the Assistant is back
  ok(await until(`!document.querySelector('#notice-assistant-off')`, REST_MS + 6000), 'back by itself once the rest is over');
  ok(!errorsSince(n).length, 'assistant: no page errors', JSON.stringify(errorsSince(n).map((e) => e.params)).slice(0, 600));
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
