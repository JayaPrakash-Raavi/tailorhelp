// Every page loads under its Content-Security-Policy with not one violation: the front door, the sign-in and
// businesses windows, the shop app and each of its tabs, the partner sellers' page (signed out and in), the
// dashboard, under the hood, a customer's receipt and tracking pages (and their buttons), and a missing page.
// Usage: node test/browser-csp.mjs [appDir] [port]   (DEBUG_PORT for Chrome's own port; CHROME_PATH if needed)
import { spawn } from 'node:child_process';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const appDir = process.argv[2] || path.join(import.meta.dirname, '..');
const PORT = Number(process.argv[3] || 3957);
const CHROME = [process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].find((p) => p && existsSync(p));
if (!CHROME) { console.log('No Chrome or Edge found: set CHROME_PATH. Skipping the browser test.'); process.exit(0); }
const BASE = `http://localhost:${PORT}`;
const DEBUG_PORT = Number(process.env.DEBUG_PORT || 9339);
let pass = 0, fail = 0;
const ok = (c, n, x = '') => { if (c) pass++; else { fail++; console.log(`FAIL ${n} ${x}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { SINGLE_SHOP, ADMIN_PIN, TRUST_PROXY, ...env } = process.env;
const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
  cwd: appDir, env: { ...env, PORT: String(PORT), DATA_DIR: mkdtempSync(path.join(tmpdir(), 'vyapari-csp-')), TZ: 'Asia/Kolkata', WHISPER_URL: '', OLLAMA_URL: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '' },
});
let serverOut = '';
server.stdout.on('data', (b) => { serverOut += b; });
server.stderr.on('data', (b) => { serverOut += b; });
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${mkdtempSync(path.join(tmpdir(), 'vyapari-csp-chrome-'))}`,
  '--no-first-run', '--window-size=1280,1000', ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank']);

let ws, id = 0;
const pending = new Map();
const events = [];
const send = (method, params = {}, sessionId) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });

try {
  for (let i = 0; i < 40 && !serverOut.includes(`localhost:${PORT}`); i++) await sleep(250);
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
  // Every violation the page sees is kept on the page (scripts the debugger adds are not under the page's CSP)
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + (e.blockedURI || 'inline') + ' ' + (e.sample || '')));` }, s);
  const evalJs = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, s)).result?.value;
  const cspProblems = (from) => events.slice(from).filter((e) => (e.method === 'Log.entryAdded' && /Content Security Policy|Refused to/i.test(e.params.entry.text))
    || (e.method === 'Runtime.consoleAPICalled' && e.params.args?.some((a) => /Content Security Policy|Refused to/i.test(String(a.value ?? '')))))
    .map((e) => e.params.entry?.text ?? e.params.args.map((a) => a.value).join(' '));
  const errors = (from) => events.slice(from).filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => e.params.exceptionDetails?.exception?.description ?? e.params.exceptionDetails?.text);
  const visit = async (url, name, { wait = 1800, then } = {}) => {
    const n = events.length;
    await send('Page.navigate', { url }, s);
    await sleep(wait);
    if (then) { await evalJs(then); await sleep(1200); }
    const seen = (await evalJs('window.__csp')) ?? [];
    const logged = cspProblems(n);
    ok(!seen.length && !logged.length, `${name}: no CSP violations`, JSON.stringify([...seen, ...logged]).slice(0, 600));
    ok(!errors(n).length, `${name}: no script errors`, JSON.stringify(errors(n)).slice(0, 400));
    return n;
  };
  const header = async (p) => (await fetch(BASE + p)).headers.get('content-security-policy') ?? '';

  // Signed out: the front door and its windows, under the hood, the sellers' page, the dashboard (this computer)
  for (const [p, name] of [['/', 'home'], ['/signin', 'sign-in window'], ['/signup', 'sign-up window'], ['/businesses', 'businesses'], ['/under-the-hood', 'under the hood'],
    ['/suppliers', 'sellers signed out'], ['/admin', 'dashboard'], ['/no-such-page', 'page not found']]) {
    await visit(BASE + p, name);
  }
  ok(/script-src 'self' 'sha256-/.test(await header('/')), 'the home page has a hashed script-src');
  // The page's own module scripts ran under it (the home page's kinds of shop are drawn by welcome.js)
  const n0 = await visit(`${BASE}/`, 'home (again)', { wait: 4000 });
  ok(await evalJs("document.querySelectorAll('.w-kind').length > 0"), 'the home page module script ran',
    JSON.stringify(events.slice(n0).filter((e) => /Log.entryAdded|exceptionThrown|consoleAPICalled/.test(e.method)).map((e) => e.params.entry?.text ?? e.params.exceptionDetails?.text ?? e.params.args?.map((x) => x.value).join(' '))).slice(0, 1500));
  // The menu on under the hood is an inline script: it must run (its hash is allowed)
  await visit(`${BASE}/under-the-hood`, 'under the hood menu', { then: "document.getElementById('menu-btn')?.click()" });
  ok(await evalJs("document.getElementById('sheet') ? document.getElementById('sheet').hidden === false || getComputedStyle(document.getElementById('menu-btn')).display === 'none' : true"), 'the inline menu script ran');

  // A demo shop, opened from the page as a visitor would, then every tab of the app
  await visit(`${BASE}/businesses`, 'businesses (again)');
  ok((await evalJs("fetch('/api/demo-shops', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ business: 'tailor' }) }).then((r) => r.status)")) === 200, 'demo shop opened');
  for (const tab of ['', 'counter', 'assistant', 'orders', 'customers', 'prices', 'supplies', 'settings']) await visit(`${BASE}/${tab}`, `app ${tab || 'home'}`, { wait: 2200 });
  ok(await evalJs("!document.documentElement.classList.contains('sk-loading') || typeof window.skDone === 'function'"), 'the app\'s inline skeleton script ran');

  // A customer's receipt and tracking pages, and their buttons (inline handlers moved to hashed scripts)
  const order = await evalJs("fetch('/api/state').then((r) => r.json()).then((d) => d.orders[0].id)");
  const token = await evalJs(`fetch('/api/orders/${order}/share-links', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then((r) => r.json()).then((d) => d.token)`);
  ok(Boolean(token), 'share link made');
  await visit(`${BASE}/receipt/${token}`, 'receipt', { then: "window.print = () => { window.__printed = true; }; document.getElementById('print').click()" });
  ok(await evalJs('window.__printed === true'), 'the receipt\'s print button works');
  await visit(`${BASE}/track/${token}`, 'tracking', { then: "sessionStorage.setItem('before', '1'); document.getElementById('refresh').click()" });
  ok(await evalJs("performance.getEntriesByType('navigation')[0]?.type === 'reload'"), 'the tracking page\'s refresh button works');
  await visit(`${BASE}/receipt/not-a-real-token`, 'link not found');
  ok(/Link not found/.test(await evalJs('document.body.innerText')), 'the friendly link-not-found page');

  // A partner seller (demo), signed in, on their board
  await visit(`${BASE}/suppliers`, 'sellers (again)');
  ok((await evalJs("fetch('/api/supplier/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: '9000000101', pin: '1234' }) }).then((r) => r.status)")) === 200, 'demo seller signed in');
  await visit(`${BASE}/suppliers`, 'sellers signed in', { wait: 2200 });
} catch (e) {
  fail++;
  console.log('FAIL', e.stack);
} finally {
  chrome.kill(); server.kill();
}
console.log(`browser CSP: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
