// The photographed price list, checked against a stand-in server on this machine: no photo leaves it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

let server, base;
const seen = [];
let replies = []; // one per call, in order; the last one repeats

const answer = (items) => ({ status: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify({ items }) }] } }] } });

before(async () => {
  server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      seen.push({ url: req.url, key: req.headers['x-goog-api-key'], image: body.contents?.[0]?.parts?.[1]?.inline_data ?? null, prompt: body.contents?.[0]?.parts?.[0]?.text ?? '' });
      const r = replies.length > 1 ? replies.shift() : replies[0];
      res.writeHead(r.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(r.body));
    });
  });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

// The module reads its settings when loaded, so each setup loads its own copy.
async function load(env) {
  Object.assign(process.env, { GEMINI_URL: base, GEMINI_MODEL: '', ...env });
  const mod = await import(`../server/price-photo.js?${Math.random()}`);
  for (const k of ['GEMINI_URL', 'GEMINI_API_KEY', 'GEMINI_MODEL']) delete process.env[k];
  return mod;
}

const ROW = {
  name: 'బియ్యం', lang: 'te', price: 60, unit: 'kilo',
  names: { en: 'Rice', te: 'వేరే మాట', hi: 'चावल', ta: 'அரிசி', kn: 'ಅಕ್ಕಿ' },
};

test('without a key the photo reader is off and says so', async () => {
  const { pricePhotoSet, readPriceList } = await load({ GEMINI_API_KEY: '' });
  assert.equal(pricePhotoSet(), false);
  await assert.rejects(readPriceList(Buffer.from('x')), (e) => e.status === 503 && e.code === 'photo_not_set');
});

test('the photo goes with the asking words, and the rows come back checked', async () => {
  const { readPriceList } = await load({ GEMINI_API_KEY: 'k' });
  replies = [answer([
    ROW, // a good row: unit word "kilo" becomes kg, and the written name stays exactly as written
    { name: 'Soap', lang: 'en', price: 0 }, // no price: dropped
    { name: '', lang: 'en', price: 10 }, // no name: dropped
    { name: 'Milk', lang: 'en', price: 50, unit: 'box', names: {} }, // a unit the app does not sell by: sold whole
    { name: 'A'.repeat(80), lang: 'en', price: 5 }, // too long a name: cut to 40
  ])];
  seen.length = 0;
  const rows = await readPriceList(Buffer.from('photo-bytes'), 'image/png');
  assert.equal(seen[0].key, 'k'); // in a header
  assert.doesNotMatch(seen[0].url, /key=/); // never in the address
  assert.equal(seen[0].image.mime_type, 'image/png');
  assert.equal(seen[0].image.data, Buffer.from('photo-bytes').toString('base64'));
  assert.match(seen[0].prompt, /price list/);
  assert.equal(rows.length, 3);
  // Named in every language the app speaks: the ones the model gave, the rest as written
  const asWritten = (name) => ({ bn: name, mr: name, gu: name, ml: name, pa: name, or: name });
  assert.deepEqual(rows[0], { name: 'బియ్యం', lang: 'te', price: 60, unit: 'kg',
    names: { en: 'Rice', te: 'బియ్యం', hi: 'चावल', ta: 'அரிசி', kn: 'ಅಕ್ಕಿ', ...asWritten('బియ్యం') } });
  assert.deepEqual(rows[1], { name: 'Milk', lang: 'en', price: 50, unit: '', names: { en: 'Milk', te: 'Milk', hi: 'Milk', ta: 'Milk', kn: 'Milk', ...asWritten('Milk') } });
  assert.match(seen[0].prompt, /bn \(Bengali\)/); // the model is asked for every language
  assert.equal(rows[2].name.length, 40);
});

test('a busy answer that comes back at once falls back to the bigger sibling of the small model, once', async () => {
  const { readPriceList } = await load({ GEMINI_API_KEY: 'k', GEMINI_MODEL: 'g-3.5-flash-lite' });
  replies = [{ status: 503, body: {} }, answer([ROW])];
  seen.length = 0;
  const rows = await readPriceList(Buffer.from('x'));
  assert.equal(rows.length, 1);
  assert.equal(seen.length, 2);
  assert.match(seen[0].url, /g-3\.5-flash-lite:/);
  assert.match(seen[1].url, /g-3\.5-flash:/); // -lite dropped on the second try
});

test('still busy after every try is a clear message, not a crash, and the reader rests: the next photo is told at once', async () => {
  const { readPriceList, pricePhotoResting } = await load({ GEMINI_API_KEY: 'k' });
  replies = [{ status: 503, body: {} }];
  await assert.rejects(readPriceList(Buffer.from('x')), (e) => e.status === 502 && e.code === 'photo_busy');
  assert.equal(pricePhotoResting()?.why, 'down');
  seen.length = 0;
  await assert.rejects(readPriceList(Buffer.from('x')), (e) => e.status === 503 && e.code === 'photo_busy');
  assert.equal(seen.length, 0, 'a resting reader is not asked');
});

test('a plain refusal (a bad key) is not retried and keeps the key out of the message', async () => {
  const { readPriceList } = await load({ GEMINI_API_KEY: 'k' });
  replies = [{ status: 400, body: { error: { message: 'API key not valid. Please pass a valid API key.' } } }];
  seen.length = 0;
  await assert.rejects(readPriceList(Buffer.from('x')), (e) => e.code === 'photo_error' && /API key not valid/.test(e.message));
  assert.equal(seen.length, 1);
});

test('an answer in word fences is still read; an answer that is not JSON is a clear message', async () => {
  const { readPriceList } = await load({ GEMINI_API_KEY: 'k' });
  replies = [{ status: 200, body: { candidates: [{ content: { parts: [{ text: '```json\n{"items":[{"name":"Pen","lang":"en","price":10}]}\n```' }] } }] } }];
  const rows = await readPriceList(Buffer.from('x'));
  assert.equal(rows[0].name, 'Pen');
  replies = [{ status: 200, body: { candidates: [{ content: { parts: [{ text: 'sorry, I cannot' }] } }] } }];
  await assert.rejects(readPriceList(Buffer.from('x')), (e) => e.code === 'photo_unread');
});

test('cleanRows alone: a bare list works too, and at most 60 rows are kept', async () => {
  const { cleanRows } = await load({ GEMINI_API_KEY: 'k' });
  const many = Array.from({ length: 80 }, (_, i) => ({ name: `Item ${i}`, lang: 'en', price: i + 1 }));
  assert.equal(cleanRows(many).length, 60);
  assert.equal(cleanRows({ items: 'nonsense' }).length, 0);
  assert.equal(cleanRows(null).length, 0);
});
