// A phone's lock code said at the counter is kept on the order's own card, for the person doing the repair,
// and is never sent to an AI reader, whichever way the sentence is read (an order, not an order, a long one).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const PORT = 3597;
const MODEL_PORT = 3598;
const B = `http://localhost:${PORT}`;

test('a lock code never reaches an AI reader', async () => {
  // A stand-in for the AI: it notes everything it is sent and answers with nothing useful
  const seen = [];
  const model = http.createServer((req, res) => {
    let body = '';
    req.on('data', (b) => { body += b; });
    req.on('end', () => {
      seen.push(body);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{}' }] } }] }));
    });
  });
  await new Promise((r) => model.listen(MODEL_PORT, r));
  const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-secrets-'));
  const { SINGLE_SHOP, ...env } = process.env;
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: path.join(import.meta.dirname, '..'),
    env: { ...env, PORT: String(PORT), DATA_DIR: dataDir, TZ: 'Asia/Kolkata', OLLAMA_URL: '', WHISPER_URL: '', SARVAM_API_KEY: '',
      GEMINI_API_KEY: 'test-key', GEMINI_URL: `http://127.0.0.1:${MODEL_PORT}` },
  });
  let out = ''; child.stdout.on('data', (b) => { out += b; });
  try {
    for (let i = 0; i < 100 && !out.includes('running on'); i++) await new Promise((r) => setTimeout(r, 100));
    let cookie = '';
    const call = async (p, body) => {
      const r = await fetch(B + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
      const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
      return { status: r.status, json: await r.json().catch(() => ({})) };
    };
    await call('/api/accounts', { phone: '9123400041', pin: '1234', shopName: 'Ravi Mobiles', business: 'mobile', demo: true });
    const sentences = [
      'Ravi phone screen broken, lock code 4321, ready tomorrow, 1500', // an order with the code in it
      'lock code is 4321 for Ravi', // not an order: the path that used to send the whole sentence
      'Suresh came in this morning and said his Redmi phone is not charging at all and the screen flickers, the pattern lock code is 4321, he wants it back by Saturday evening and will pay 800', // long: the AI is asked
    ];
    for (const text of sentences) {
      const r = await call('/api/counter/understand', { text, lang: 'en', today: '2026-12-12' });
      assert.equal(r.status, 200, text);
    }
    assert.ok(seen.length > 0, 'the AI reader was asked at least once (else this test proves nothing)');
    for (const body of seen) assert.ok(!body.includes('4321'), `a lock code reached the AI: ${body.slice(0, 200)}`);
  } finally {
    child.kill();
    await new Promise((r) => child.on('exit', r));
    await new Promise((r) => model.close(r));
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
