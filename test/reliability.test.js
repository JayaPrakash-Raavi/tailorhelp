// A cloud service that hangs, fails, runs out of credit or stalls half-way through its answer never holds
// the shop up: every call has a time limit, a failing service is rested (2 minutes, 10 when out of credit,
// here made short), /api/health says so, the next request is answered at once without asking it, and it is
// asked again once the rest is over. Also: a fingerprinted address is kept for good only when it names the
// file as it is now, a backup too big to parse safely is refused plainly, and a cold start packs nothing.
// Everything runs against stand-ins on this machine: nothing is sent anywhere.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, utimesSync, statSync } from 'node:fs';
import { brotliCompressSync, brotliDecompressSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import path from 'node:path';

const appDir = path.join(import.meta.dirname, '..');
const REST_MS = 7000; // the short rest in these tests; the long one is five times it
const LIMIT = { stt: 600, tts: 600, round: 600, turn: 1500, refiner: 600, photo: 800 };

// The stand-in plays Sarvam (speech to text, voice, chat) and Gemini (the dictation reader, the photo reader).
// mode: 'ok', 'hang' (never answers), '500', '429', 'stall' (headers, then half a body, then nothing),
// 'slowRounds' (the chat answers each round in a little under its limit, always with one more tool call).
const cloud = { mode: 'ok', hits: [] };
let standIn, cloudUrl;
const PHOTO_ROWS = { candidates: [{ content: { parts: [{ text: '{"items":[{"name":"Pen","lang":"en","price":10}]}' }] } }] };
before(async () => {
  standIn = http.createServer((req, res) => {
    req.on('data', () => {});
    req.on('end', () => {
      const what = req.url.includes('speech-to-text') ? 'stt' : req.url.includes('text-to-speech') ? 'tts' : req.url.includes('chat/completions') ? 'chat' : 'gemini';
      cloud.hits.push(what);
      const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
      if (cloud.mode === 'hang') return;
      if (cloud.mode === '500') return json(500, { error: { message: 'boom' } });
      if (cloud.mode === '429') return json(429, { error: { message: 'quota' } });
      if (cloud.mode === 'stall') { res.writeHead(200, { 'content-type': 'application/json' }); res.write('{"choices":'); return; }
      if (cloud.mode === 'slowRounds' && what === 'chat') {
        return setTimeout(() => json(200, { choices: [{ message: { content: '', tool_calls: [{ id: `c${cloud.hits.length}`, type: 'function', function: { name: 'list_orders', arguments: '{}' } }] } }] }), LIMIT.round / 2);
      }
      if (what === 'stt') return json(200, { transcript: 'Lakshmi blouse ready Friday' });
      if (what === 'tts') return json(200, { audios: ['UklGRg=='] });
      if (what === 'chat') return json(200, { choices: [{ message: { content: 'Lakshmi has nothing waiting.' } }] });
      return json(200, PHOTO_ROWS);
    });
  });
  await new Promise((r) => standIn.listen(0, r));
  cloudUrl = `http://127.0.0.1:${standIn.address().port}`;
});
after(() => { standIn.closeAllConnections?.(); standIn.close(); });

async function start(port, env = {}) {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-rel-'));
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: appDir,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, SINGLE_SHOP: '1', OWNER_PIN: '', TZ: 'Asia/Kolkata', OLLAMA_URL: '', WHISPER_URL: '',
      SARVAM_API_KEY: 'test-key', SARVAM_URL: cloudUrl, GEMINI_API_KEY: 'test-key', GEMINI_URL: cloudUrl, COUNTER_AI: 'off',
      SERVICE_REST_MS: String(REST_MS), SARVAM_STT_TIMEOUT_MS: String(LIMIT.stt), SARVAM_TTS_TIMEOUT_MS: String(LIMIT.tts),
      AGENT_ROUND_MS: String(LIMIT.round), AGENT_TURN_MS: String(LIMIT.turn), REFINER_TIMEOUT_MS: String(LIMIT.refiner), PHOTO_TIMEOUT_MS: String(LIMIT.photo), ...env },
  });
  let out = '';
  child.stdout.on('data', (b) => { out += b; });
  child.stderr.on('data', (b) => { out += b; });
  const t0 = performance.now();
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${out}`)), 15_000);
    child.stdout.on('data', () => { if (out.includes(`localhost:${port}`)) { clearTimeout(timer); resolve(); } });
    child.on('exit', () => { clearTimeout(timer); reject(new Error(`server exited:\n${out}`)); });
  });
  const base = `http://localhost:${port}`;
  // One request, timed: { status, json, ms }
  const call = async (method, p, body, headers = {}) => {
    const t = performance.now();
    const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body) });
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: r.status, json, ms: performance.now() - t, headers: r.headers, text };
  };
  const stop = () => new Promise((r) => { if (child.exitCode !== null || child.signalCode) r(); else { child.on('exit', r); child.kill(); } });
  return { base, call, startedMs: performance.now() - t0, health: async () => (await call('GET', '/api/health')).json, stop, log: () => out, cleanup: () => rmSync(dataDir, { recursive: true, force: true }) };
}
const run = async (port, env, fn) => {
  const app = await start(port, env);
  try { await fn(app); } finally { await app.stop(); app.cleanup(); }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Each feature that reaches a cloud service, asked once
const DICTATION = 'Swathi, two dresses. First dress top length 15, waist 30, sleeve 10, back neck deep. Second dress top length 40, shoulder 14';
const ask = {
  stt: (app) => app.call('POST', '/api/transcriptions?lang=en&engine=cloud', Buffer.alloc(800, 1), { 'content-type': 'audio/webm' }),
  tts: (app) => app.call('POST', '/api/speech', { text: 'Order saved', lang: 'en' }),
  agent: (app) => app.call('POST', '/api/assistant/messages', { text: 'how much does Lakshmi owe', lang: 'en' }),
  refiner: (app) => app.call('POST', '/api/counter/understand', { text: DICTATION, lang: 'en' }),
  photo: (app) => app.call('POST', '/api/prices/from-photo', Buffer.alloc(900, 1), { 'content-type': 'image/jpeg' }),
};
// How long each may take at most when its service does not answer: its own limit, and a little for the work around it
const BOUND = { stt: LIMIT.stt, tts: LIMIT.tts, agent: LIMIT.round, refiner: LIMIT.refiner, photo: LIMIT.photo };
const SERVICE = { stt: 'stt', tts: 'tts', agent: 'chat', refiner: 'gemini', photo: 'gemini' };
const FLAG = { tts: 'sarvamTTS', agent: 'agent', refiner: 'aiRefiner', photo: 'pricePhoto' };

// Every feature against one failing stand-in: bounded, rested, told in /api/health, and not asked again while it rests
async function failingAll(app, mode, why) {
  cloud.mode = mode;
  for (const name of Object.keys(ask)) {
    const first = await ask[name](app);
    assert.ok(first.ms < BOUND[name] + 1500, `${mode} ${name}: answered in ${Math.round(first.ms)} ms`);
    if (name === 'stt') assert.deepEqual([first.status, first.json.fallback], [502, 'browser'], `${mode} stt`);
    if (name === 'tts') assert.deepEqual([first.status, first.json.audio], [200, null], `${mode} tts`);
    if (name === 'agent') assert.ok([502, 503].includes(first.status) && /^agent_/.test(first.json.error), `${mode} agent: ${first.text}`);
    if (name === 'refiner') assert.equal(first.status, 200, `${mode} refiner: the rules' reading stands`);
    if (name === 'photo') assert.equal(first.json.error, 'photo_busy', `${mode} photo`);
  }
  const health = await app.health();
  for (const name of Object.keys(ask)) {
    assert.equal(health.resting?.[name]?.why, why, `${mode}: ${name} is resting (${JSON.stringify(health.resting)})`);
    if (FLAG[name]) assert.equal(health[FLAG[name]], false, `${mode}: health reports ${FLAG[name]} off while it rests`);
  }
  assert.equal(health.sarvam, true, "cloud speech stays the owner's choice; the page hears with the phone while it rests");
  // While resting: answered at once, and the service is not asked (reading a long dictation by the rules alone takes a moment of its own)
  cloud.hits = [];
  for (const name of Object.keys(ask)) {
    const again = await ask[name](app);
    assert.ok(again.ms < (name === 'refiner' ? 1500 : 400), `${mode} ${name} while resting: ${Math.round(again.ms)} ms`);
    if (name === 'stt') assert.equal(again.json.why, 'resting');
    if (name === 'agent') assert.deepEqual([again.status, again.json.error], [503, 'agent_slow']);
    if (name === 'tts') assert.deepEqual(again.json, { audio: null, resting: true });
  }
  assert.deepEqual(cloud.hits, [], `${mode}: nothing was sent to a resting service`);
  return health;
}

test('a service that never answers: every feature gives up within its limit, rests, and comes back after the rest', () => run(3681, {}, async (app) => {
  const health = await failingAll(app, 'hang', 'slow');
  assert.ok(health.resting.stt.seconds <= REST_MS / 1000 + 1);
  // After the rest every service is asked again, and answers
  cloud.mode = 'ok';
  await sleep(REST_MS + 200);
  const back = await app.health();
  assert.equal(back.resting, undefined, 'nothing resting');
  assert.deepEqual([back.agent, back.sarvamTTS, back.pricePhoto, back.aiRefiner], [true, true, true, true]);
  cloud.hits = [];
  assert.equal((await ask.stt(app)).json.text, 'Lakshmi blouse ready Friday');
  assert.equal((await ask.tts(app)).json.audio, 'UklGRg==');
  assert.equal((await ask.agent(app)).status, 200);
  assert.equal((await ask.photo(app)).json.rows?.[0]?.name, 'Pen');
  await ask.refiner(app);
  assert.deepEqual([...new Set(cloud.hits)].sort(), ['chat', 'gemini', 'stt', 'tts']);
  assert.match(app.log(), /cloud speech: sarvam_slow; resting it for 0\.12 minutes/);
}));

test('a service that fails (500) rests briefly; out of credit (429) rests five times as long', async () => {
  await run(3682, {}, async (app) => {
    const health = await failingAll(app, '500', 'down');
    assert.ok(health.resting.tts.seconds <= REST_MS / 1000 + 1);
  });
  await run(3683, {}, async (app) => {
    const health = await failingAll(app, '429', 'limit');
    for (const name of Object.keys(ask)) assert.ok(health.resting[name].seconds > REST_MS / 1000 + 1, `${name} rests long`);
  });
});

test('an answer that starts and then stalls is a slow service, not an empty one: rested, never "no words" for every clip', () => run(3684, {}, async (app) => {
  const health = await failingAll(app, 'stall', 'slow');
  assert.ok(health.resting.stt);
  const log = app.log();
  assert.match(log, /cloud speech: sarvam_slow/);
  assert.doesNotMatch(log, /sarvam_empty/);
}));

test("the Assistant's turn has one time limit for all its rounds: a slow model gets a friendly answer, and is not rested for being slow", () => run(3685, {}, async (app) => {
  cloud.mode = 'slowRounds';
  cloud.hits = [];
  const r = await ask.agent(app);
  assert.ok(r.ms < LIMIT.turn + 800, `${Math.round(r.ms)} ms`);
  assert.deepEqual([r.status, r.json.error], [503, 'agent_slow']);
  assert.match(r.json.message, /slow just now/);
  assert.ok(cloud.hits.filter((h) => h === 'chat').length >= 2, `several rounds were taken: ${cloud.hits} ${app.log().slice(-600)}`);
  assert.equal((await app.health()).resting?.agent, undefined, 'answering slowly is not failing');
}));

// The Counter waits 2.5 s in all for its AI readers on one sentence (the card reader and any rewrite after it), so the
// rules' card is on the screen fast; a reader that hangs is cut off then, and rests with every model of its service.
test("the counter's AI readers share one short wait per sentence (2.5 s), and rest together when the service hangs", () => run(3686, { COUNTER_AI: 'on', AI_REFINER: 'off' }, async (app) => {
  cloud.mode = 'hang';
  const first = await app.call('POST', '/api/counter/understand', { text: 'Suresh three blouses 900 advance 200 tomorrow and one more saree fall for Lakshmi with 150 paid by upi', lang: 'en' });
  assert.equal(first.status, 200);
  assert.ok(first.ms < 2500 + 1000, `the first sentence waits at most the Counter's 2.5 s, not 5 s per reader: ${Math.round(first.ms)} ms`);
  assert.equal(first.json.draft.how?.model?.miss, 'slow', "the card says the AI was too slow, and shows the rules' reading");
  // Gemini (every model of it) rests; the next sentence gives Sarvam its turn, within the same short wait
  const second = await app.call('POST', '/api/counter/understand', { text: 'Kavya two kurtis and one churidar ready on monday with 600 advance and her phone 9876500077', lang: 'en' });
  assert.ok(second.ms < 2500 + 1000, `${Math.round(second.ms)} ms`);
  assert.ok((await app.health()).resting?.counterAi, 'every reader resting');
  const next = await app.call('POST', '/api/counter/understand', { text: 'Ramesh two shirts and one pant ready next friday advance 500 phone 9876543210', lang: 'en' });
  assert.ok(next.ms < 500, `${Math.round(next.ms)} ms`);
  assert.equal(next.json.draft.how?.model?.miss ?? next.json.draft.how?.rewrite?.miss ?? 'resting', 'resting');
}));

test('a fingerprinted address is kept for good only when its fingerprint is the file as it is now', () => run(3687, { SARVAM_API_KEY: '', GEMINI_API_KEY: '' }, async (app) => {
  const page = (await app.call('GET', '/')).text;
  const at = /src="(\/app\.js\?v=(\w+))"/.exec(page);
  assert.ok(at, 'the page names app.js by its fingerprint');
  const current = await app.call('GET', at[1]);
  assert.equal(current.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  // An old page (from before a deploy) asking for a fingerprint that is not the file's now: sent, but not kept for good
  const stale = await app.call('GET', '/app.js?v=0123456789');
  assert.equal(stale.status, 200);
  assert.equal(stale.headers.get('cache-control'), 'no-cache');
  assert.equal(stale.text, current.text);
  assert.equal((await app.call('GET', '/app.js')).headers.get('cache-control'), 'no-cache');
}));

test('a backup too big to put back safely is refused with a clear reason, and the server stays up', () => run(3688, { SARVAM_API_KEY: '', GEMINI_API_KEY: '' }, async (app) => {
  const big = Buffer.alloc(16e6, 0x20);
  big.write('{"app":"VyapariHelp","data":{"services":[{"x":"');
  big.write('"}]}}', big.length - 5);
  const r = await app.call('PUT', '/api/backup', big);
  assert.deepEqual([r.status, r.json.error, r.json.mb], [413, 'backup_too_large', 15]);
  assert.equal((await app.call('GET', '/api/health')).status, 200);
}));

test('a cold start packs nothing: the first pages are answered at once, packed copies made at build time are sent as they are', async () => {
  // a packed copy of one file, as the Docker build makes them (scripts/precompress.mjs); taken away after
  const file = path.join(appDir, 'public', 'units.js');
  const packedCopy = `${file}.br`;
  const hadOne = existsSync(packedCopy);
  const marker = brotliCompressSync(readFileSync(file));
  if (!hadOne) writeFileSync(packedCopy, marker);
  try {
    await run(3689, { SARVAM_API_KEY: '', GEMINI_API_KEY: '' }, async (app) => {
      const t0 = performance.now();
      const page = (await app.call('GET', '/', undefined, { 'accept-encoding': 'br' })).text;
      const assets = [...page.matchAll(/(?:href|src)="(\/[\w.-]+\?v=\w+)"/g)].map((m) => m[1]);
      assert.ok(assets.length >= 5);
      // Every asset at once, as a phone asks for them: answered packed, quickly, with nothing packed before
      const raw = (p) => new Promise((resolve, reject) => http.get(`${app.base}${p}`, { headers: { 'accept-encoding': 'br' } }, (res) => {
        const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => resolve({ enc: res.headers['content-encoding'], body: Buffer.concat(chunks) }));
      }).on('error', reject));
      const got = await Promise.all(assets.map(raw));
      const firstMs = performance.now() - t0;
      assert.ok(got.every((g) => g.enc === 'br'), 'packed');
      assert.ok(firstMs < 3000, `page and ${assets.length} assets in ${Math.round(firstMs)} ms`);
      // The build's packed copy is sent exactly as it is
      if (!hadOne) assert.deepEqual((await raw('/units.js')).body, marker);
      // A file with none is packed quickly at first, then well in the background: the same words, no bigger
      const first = await raw('/app.js');
      await sleep(1500);
      const later = await raw('/app.js');
      assert.equal(brotliDecompressSync(later.body).toString(), readFileSync(path.join(appDir, 'public', 'app.js'), 'utf8'));
      assert.ok(later.body.length <= first.body.length, `${first.body.length} -> ${later.body.length}`);
      assert.doesNotMatch(app.log(), /Error/);
    });
  } finally {
    if (!hadOne) rmSync(packedCopy, { force: true });
  }
});

test('a packed copy older than its file is not used: the file as it is now is sent', async () => {
  const file = path.join(appDir, 'public', 'answers.js');
  const packedCopy = `${file}.br`;
  if (existsSync(packedCopy)) return; // a real build's copy is here: leave it alone
  writeFileSync(packedCopy, brotliCompressSync(Buffer.from('export const stale = 1;\n')));
  // older than the file itself, however long ago the file was last changed
  const old = new Date(statSync(file).mtimeMs - 3600_000);
  utimesSync(packedCopy, old, old);
  try {
    await run(3690, { SARVAM_API_KEY: '', GEMINI_API_KEY: '' }, async (app) => {
      const r = await fetch(`${app.base}/answers.js`, { headers: { 'accept-encoding': 'br' } });
      assert.equal(await r.text(), readFileSync(file, 'utf8'));
    });
  } finally { rmSync(packedCopy, { force: true }); }
});
