// A spoken sentence is not lost when cloud speech fails: the same audio goes once to this computer's Whisper,
// the answer says which engine wrote it down and why, and with no Whisper the page is told to let the phone
// listen. Checked against stand-ins for Sarvam and Whisper on this machine: nothing is sent anywhere.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const appDir = path.join(import.meta.dirname, '..');

// The stand-in Sarvam does what `sarvam.mode` says: answer, fail with a 500, never answer, run out of credit,
// or send back no words. The stand-in Whisper always writes the sentence down. Every call is counted.
const sarvam = { mode: 'ok', calls: 0 };
const whisper = { calls: 0 };
let sarvamServer, whisperServer, sarvamUrl, whisperUrl;
const drain = (req) => new Promise((r) => { req.on('data', () => {}); req.on('end', r); });
before(async () => {
  sarvamServer = http.createServer(async (req, res) => {
    await drain(req);
    sarvam.calls++;
    const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (sarvam.mode === 'hang') return; // never answers: the server's timeout must give up on it
    if (sarvam.mode === 'down') return json(500, { error: { message: 'internal error' } });
    if (sarvam.mode === 'quota') return json(429, { error: { message: 'quota', code: 'insufficient_quota_error' } });
    if (sarvam.mode === 'empty') return json(200, { transcript: '' });
    if (sarvam.mode === 'bad') return json(400, { error: { message: 'Audio duration exceeds the maximum limit of 30 seconds' } });
    json(200, { transcript: 'Lakshmi blouse ready Friday' });
  });
  whisperServer = http.createServer(async (req, res) => {
    await drain(req);
    whisper.calls++;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ text: ' Lakshmi blouse ready Friday, heard here ' }));
  });
  await Promise.all([new Promise((r) => sarvamServer.listen(0, r)), new Promise((r) => whisperServer.listen(0, r))]);
  sarvamUrl = `http://127.0.0.1:${sarvamServer.address().port}`;
  whisperUrl = `http://127.0.0.1:${whisperServer.address().port}`;
});
after(() => { sarvamServer.closeAllConnections?.(); sarvamServer.close(); whisperServer.close(); });

// Our own server on a fresh database, with Sarvam pointed at the stand-in and, when asked, Whisper too.
async function start(port, env = {}) {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-speech-'));
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: appDir,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, SINGLE_SHOP: '1', TZ: 'Asia/Kolkata', OLLAMA_URL: '', GEMINI_API_KEY: '',
      SARVAM_API_KEY: 'test-key', SARVAM_URL: sarvamUrl, SARVAM_STT_TIMEOUT_MS: '700', WHISPER_URL: '', ...env },
  });
  let out = '';
  child.stdout.on('data', (b) => { out += b; });
  child.stderr.on('data', (b) => { out += b; });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${out}`)), 10_000);
    child.stdout.on('data', () => { if (out.includes(`localhost:${port}`)) { clearTimeout(timer); resolve(); } });
    child.on('exit', () => { clearTimeout(timer); reject(new Error(`server exited:\n${out}`)); });
  });
  const hear = async (engine = 'cloud') => {
    const r = await fetch(`http://localhost:${port}/api/transcriptions?lang=en${engine === 'cloud' ? '&engine=cloud' : ''}`, {
      method: 'POST', headers: { 'content-type': 'audio/webm' }, body: Buffer.alloc(800, 1),
    });
    return { status: r.status, json: await r.json() };
  };
  const health = async () => (await fetch(`http://localhost:${port}/api/health`)).json();
  const stop = () => new Promise((r) => { if (child.exitCode !== null || child.signalCode) r(); else { child.on('exit', r); child.kill(); } });
  return { hear, health, stop, log: () => out, cleanup: () => rmSync(dataDir, { recursive: true, force: true }) };
}
const run = async (port, env, fn) => {
  const app = await start(port, env);
  try { await fn(app); } finally { await app.stop(); app.cleanup(); }
};

test('cloud speech that answers says so: engine cloud, and no fallback', () => run(3621, { WHISPER_URL: '' }, async (app) => {
  sarvam.mode = 'ok';
  const { status, json } = await app.hear();
  assert.equal(status, 200);
  assert.deepEqual(json, { text: 'Lakshmi blouse ready Friday', engine: 'cloud' });
}));

test('a failing cloud (500) hands the same audio to Whisper once, says why, and rests the cloud for a while', () => run(3622, { WHISPER_URL: whisperUrl }, async (app) => {
  sarvam.mode = 'down'; sarvam.calls = 0; whisper.calls = 0;
  let { status, json } = await app.hear();
  assert.equal(status, 200);
  assert.deepEqual(json, { text: 'Lakshmi blouse ready Friday, heard here', engine: 'local', fellFrom: 'cloud', why: 'down' });
  assert.equal(sarvam.calls, 1);
  assert.equal(whisper.calls, 1, 'one hop, never a loop');
  // The next sentence does not wait on the dead cloud first: it goes straight to Whisper
  sarvam.mode = 'ok';
  ({ status, json } = await app.hear());
  assert.equal(status, 200);
  assert.deepEqual(json, { text: 'Lakshmi blouse ready Friday, heard here', engine: 'local', fellFrom: 'cloud', why: 'resting' });
  assert.equal(sarvam.calls, 1, 'the resting cloud is not asked');
  assert.match(app.log(), /cloud speech: sarvam_error; resting it for 2 minutes/);
}));

test('a cloud that hangs is given up on after its timeout, and Whisper hears it', () => run(3623, { WHISPER_URL: whisperUrl }, async (app) => {
  sarvam.mode = 'hang';
  const t0 = Date.now();
  const { status, json } = await app.hear();
  assert.ok(Date.now() - t0 < 5000, 'not left spinning');
  assert.equal(status, 200);
  assert.equal(json.engine, 'local');
  assert.equal(json.fellFrom, 'cloud');
  assert.equal(json.why, 'slow');
}));

test('no words back from the cloud is a miss: Whisper hears it, and the cloud is not rested for one clip', () => run(3624, { WHISPER_URL: whisperUrl }, async (app) => {
  sarvam.mode = 'empty'; sarvam.calls = 0;
  let { json } = await app.hear();
  assert.deepEqual([json.engine, json.fellFrom, json.why], ['local', 'cloud', 'empty']);
  sarvam.mode = 'ok';
  ({ json } = await app.hear());
  assert.deepEqual(json, { text: 'Lakshmi blouse ready Friday', engine: 'cloud' });
  assert.equal(sarvam.calls, 2);
}));

test('a clip the cloud cannot read (a 400) is heard by Whisper, and says nothing about the cloud: it is not rested', () => run(3632, { WHISPER_URL: whisperUrl }, async (app) => {
  sarvam.mode = 'bad'; sarvam.calls = 0;
  let { json } = await app.hear();
  assert.deepEqual([json.engine, json.fellFrom, json.why], ['local', 'cloud', 'down']);
  sarvam.mode = 'ok';
  ({ json } = await app.hear());
  assert.equal(json.engine, 'cloud');
  assert.equal(sarvam.calls, 2);
}));

test("the day's paid limit sends the sentence to Whisper instead of failing, and Whisper does not use up the limit", () => run(3625, { WHISPER_URL: whisperUrl, AI_SHOP_DAILY: '2' }, async (app) => {
  sarvam.calls = 0; whisper.calls = 0;
  // 1: the cloud is asked (one paid call) and sends back nothing; Whisper hears it, free
  sarvam.mode = 'empty';
  let { json } = await app.hear();
  assert.deepEqual([json.engine, json.why], ['local', 'empty']);
  // 2: had Whisper been counted, the limit (2) would be reached now; the cloud still answers
  sarvam.mode = 'ok';
  ({ json } = await app.hear());
  assert.deepEqual(json, { text: 'Lakshmi blouse ready Friday', engine: 'cloud' });
  // 3: the limit is reached: Whisper hears it, the cloud is not asked
  const { status, json: third } = await app.hear();
  assert.equal(status, 200);
  assert.deepEqual(third, { text: 'Lakshmi blouse ready Friday, heard here', engine: 'local', fellFrom: 'cloud', why: 'limit' });
  assert.equal(sarvam.calls, 2);
  // Whisper chosen in Settings is free whatever the limit says
  for (let i = 0; i < 3; i++) assert.deepEqual((await app.hear('local')).json, { text: 'Lakshmi blouse ready Friday, heard here', engine: 'local' });
  assert.equal(whisper.calls, 5);
}));

test('with no Whisper, a failing cloud tells the page to let the phone listen, with the reason', () => run(3626, { WHISPER_URL: '' }, async (app) => {
  sarvam.mode = 'hang';
  let { status, json } = await app.hear();
  assert.equal(status, 502);
  assert.deepEqual(json, { error: 'sarvam_slow', message: 'Sarvam did not answer within 0.7 seconds.', fallback: 'browser', from: 'cloud', why: 'slow', cause: 'sarvam_slow' });
  // While it rests, the answer comes at once instead of after another timeout
  const t0 = Date.now();
  ({ status, json } = await app.hear());
  assert.ok(Date.now() - t0 < 500);
  assert.equal(status, 502);
  assert.deepEqual([json.fallback, json.why], ['browser', 'resting']);
}));

test("with no Whisper, Sarvam's own credit running out, and the day's limit, both say 'limit' and point to the phone", async () => {
  await run(3627, { WHISPER_URL: '' }, async (app) => {
    sarvam.mode = 'quota';
    const { status, json } = await app.hear();
    assert.equal(status, 502);
    assert.deepEqual([json.error, json.fallback, json.why], ['sarvam_quota', 'browser', 'limit']);
  });
  await run(3628, { WHISPER_URL: '', AI_SHOP_DAILY: '1' }, async (app) => {
    sarvam.mode = 'ok';
    assert.equal((await app.hear()).json.engine, 'cloud');
    const { status, json } = await app.hear();
    assert.equal(status, 429);
    assert.deepEqual(json, { error: 'speech_limit', message: 'speech_limit', fallback: 'browser', from: 'cloud', why: 'limit' });
  });
});

test('Whisper chosen but not there, or not answering, points to the phone too', () => run(3629, { WHISPER_URL: '' }, async (app) => {
  let { status, json } = await app.hear('local');
  assert.equal(status, 503);
  assert.deepEqual([json.error, json.fallback, json.from, json.why], ['local_speech_not_set', 'browser', 'local', 'off']);
  await app.stop();
  const down = await start(3630, { WHISPER_URL: 'http://127.0.0.1:1' });
  try {
    ({ status, json } = await down.hear('local'));
    assert.equal(status, 502);
    assert.deepEqual([json.error, json.fallback, json.from, json.why], ['local_speech_unreachable', 'browser', 'local', 'down']);
  } finally { await down.stop(); down.cleanup(); }
}));
