// Sarvam speech, checked against a stand-in server on this machine: nothing is sent to Sarvam.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

let server, base;
const seen = [];
let reply = { status: 200, body: { request_id: 'r1', transcript: ' లక్ష్మి blouse ready Friday ', language_code: 'te-IN' } };

// Reads the multipart form the app sends, enough to check the field values.
const fields = (raw, boundary) => Object.fromEntries(raw.split(`--${boundary}`).slice(1, -1).map((part) => {
  const [head, ...rest] = part.split('\r\n\r\n');
  return [head.match(/name="([^"]+)"/)[1], rest.join('\r\n\r\n').replace(/\r\n$/, '')];
}));

before(async () => {
  server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const boundary = req.headers['content-type'].match(/boundary=(.+)$/)[1];
      seen.push({ url: req.url, key: req.headers['api-subscription-key'], form: fields(Buffer.concat(chunks).toString('utf8'), boundary) });
      res.writeHead(reply.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

// The module reads its settings when loaded, so each setup loads its own copy.
async function load(env) {
  Object.assign(process.env, { SARVAM_URL: base, SARVAM_MODEL: '', SARVAM_MODE: '', ...env });
  const mod = await import(`../server/sarvam.js?${Math.random()}`);
  for (const k of ['SARVAM_URL', 'SARVAM_API_KEY', 'SARVAM_MODEL', 'SARVAM_MODE']) delete process.env[k];
  return mod;
}

test('without a key Sarvam is off and says so', async () => {
  const { sarvamSet, transcribeSarvam } = await load({ SARVAM_API_KEY: '' });
  assert.equal(sarvamSet(), false);
  await assert.rejects(transcribeSarvam(Buffer.from('x'), 'audio/webm', 'te'), (e) => e.status === 503 && e.code === 'sarvam_not_set');
});

test('saaras:v4 by default, in codemix mode, with the spoken language, the shop names and the key in the header', async () => {
  const { sarvamSet, transcribeSarvam } = await load({ SARVAM_API_KEY: 'test-key' });
  assert.equal(sarvamSet(), true);
  seen.length = 0;
  const text = await transcribeSarvam(Buffer.from('audio'), 'audio/webm;codecs=opus', 'te', ['Lakshmi', 'Blouse']);
  assert.equal(text, 'లక్ష్మి blouse ready Friday');
  const [call] = seen;
  assert.equal(call.url, '/speech-to-text');
  assert.equal(call.key, 'test-key');
  assert.equal(call.form.model, 'saaras:v4');
  assert.equal(call.form.mode, 'codemix');
  assert.equal(call.form.language_code, 'te-IN');
  assert.equal(call.form.file, 'audio');
  assert.deepEqual(JSON.parse(call.form.keyterms), ['Lakshmi', 'Blouse']);
});

test('saaras:v3 can still be chosen, and gets no hints', async () => {
  const { transcribeSarvam } = await load({ SARVAM_API_KEY: 'k', SARVAM_MODEL: 'saaras:v3' });
  seen.length = 0;
  await transcribeSarvam(Buffer.from('a'), 'audio/webm', 'te', ['Lakshmi']);
  assert.equal(seen[0].form.model, 'saaras:v3');
  assert.equal(seen[0].form.keyterms, undefined);
});

test('"Any language" lets Sarvam detect; a locked language is passed straight through', async () => {
  const { transcribeSarvam } = await load({ SARVAM_API_KEY: 'k' });
  seen.length = 0;
  // "Any language" sends auto: Sarvam is left to detect it
  await transcribeSarvam(Buffer.from('a'), 'audio/webm', 'auto');
  assert.equal(seen[0].form.language_code, 'unknown');
  // A locked language, English included, is sent as itself so Telugu is never heard as Hindi or English
  for (const [lang, code] of [['en', 'en-IN'], ['te', 'te-IN'], ['hi', 'hi-IN'], ['ta', 'ta-IN'], ['kn', 'kn-IN']]) {
    seen.length = 0;
    await transcribeSarvam(Buffer.from('a'), 'audio/webm', lang);
    assert.equal(seen[0].form.language_code, code, lang);
  }
});

test('saaras:v4 also gets the shop names as hints, at most 50', async () => {
  const { transcribeSarvam } = await load({ SARVAM_API_KEY: 'k', SARVAM_MODEL: 'saaras:v4' });
  seen.length = 0;
  const names = Array.from({ length: 60 }, (_, i) => `Name${i}`);
  await transcribeSarvam(Buffer.from('a'), 'audio/webm', 'hi', ['Lakshmi', 'Lakshmi', ...names]);
  const terms = JSON.parse(seen[0].form.keyterms);
  assert.equal(seen[0].form.model, 'saaras:v4');
  assert.equal(terms.length, 50);
  assert.equal(terms[0], 'Lakshmi');
  assert.equal(new Set(terms).size, 50);
});

test('Sarvam errors become clear messages, without the key in them', async () => {
  const { transcribeSarvam } = await load({ SARVAM_API_KEY: 'secret-key' });
  for (const [status, body, code] of [
    [403, { error: { message: 'bad key', code: 'invalid_api_key_error' } }, 'sarvam_key'],
    [429, { error: { message: 'quota', code: 'insufficient_quota_error' } }, 'sarvam_quota'],
    [400, { error: { message: 'Audio duration exceeds the maximum limit of 30 seconds', code: 'invalid_request_error' } }, 'sarvam_error'],
    [400, { detail: 'model deprecated' }, 'sarvam_error'],
  ]) {
    reply = { status, body };
    await assert.rejects(transcribeSarvam(Buffer.from('a'), 'audio/webm', 'ta'), (e) => {
      assert.equal(e.code, code);
      assert.equal(e.status, 502);
      assert.ok(!e.message.includes('secret-key'));
      return true;
    });
  }
  reply = { status: 200, body: { transcript: 'ok' } };
});

test('Sarvam out of reach is a clear message', async () => {
  const { transcribeSarvam } = await load({ SARVAM_API_KEY: 'k', SARVAM_URL: 'http://127.0.0.1:1' });
  await assert.rejects(transcribeSarvam(Buffer.from('a'), 'audio/webm', 'te'), (e) => e.code === 'sarvam_unreachable');
});

test('invented words after the sentence (another script, "Sorry", "Next") are cut; English in the order stays', async () => {
  const { cleanTranscript } = await import('../server/sarvam.js');
  // As Sarvam wrote two Telugu orders in "Any language" mode, the room's noise after each turned into words
  assert.equal(cleanTranscript('Next ఈ 2 Blouse stitching Friday-కి ఇవ్వాలి. ta, પેશી. ఆ పింకా. ఆరు అప్ప్లో.', 'auto'), 'ఈ 2 Blouse stitching Friday-కి ఇవ్వాలి.');
  assert.equal(cleanTranscript('లక్ష్మి మొత్తం 2 Blouse stitching. Sorry, આપીશ. అతిశయం. హాఁ పే आप हो।', 'auto'), 'లక్ష్మి మొత్తం 2 Blouse stitching.');
  // A locked language cuts at any other script, even one Sarvam leads with
  assert.equal(cleanTranscript('लक्ष्मी 2 ब्लाउज शुक्रवार तक, ధన్యవాదాలు', 'hi'), 'लक्ष्मी 2 ब्लाउज शुक्रवार तक');
  // Hindi and Marathi share a script: never cut between them
  assert.equal(cleanTranscript('लक्ष्मी 2 ब्लाउज शुक्रवारी', 'mr'), 'लक्ष्मी 2 ब्लाउज शुक्रवारी');
  // English-only and mixed sentences are left alone; a one-word reply is kept whole
  assert.equal(cleanTranscript('Lakshmi 2 blouses Friday advance 500', 'auto'), 'Lakshmi 2 blouses Friday advance 500');
  assert.equal(cleanTranscript('Lakshmi రెండు blouses Friday', 'te'), 'Lakshmi రెండు blouses Friday');
  assert.equal(cleanTranscript('haan', 'auto'), 'haan');
  assert.equal(cleanTranscript('ok.', 'hi'), 'ok.');
  assert.equal(cleanTranscript('', 'auto'), '');
  // As the Assistant heard a Telugu owner's silence: nothing was said
  assert.equal(cleanTranscript('Okay. Thank you. Apologies.', 'te'), '');
  assert.equal(cleanTranscript('Okay. Thank you. Apologies.', 'auto'), '');
  // Telugu asked for, Gujarati came back: nothing real; in "Any language" it cannot be known, and stays
  assert.equal(cleanTranscript('આપે છે ને આ Blouse stitching. Kurta stitching.', 'te'), '');
  assert.equal(cleanTranscript('આપે છે ને આ Blouse stitching. Kurta stitching.', 'auto'), 'આપે છે ને આ Blouse stitching. Kurta stitching.');
});
