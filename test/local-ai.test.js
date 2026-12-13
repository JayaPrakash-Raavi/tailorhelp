// The optional local model for Shop Insights, checked against a stand-in Ollama on this machine:
// no real model runs and nothing leaves the computer.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parse } from '../server/parser.js';
import { SERVICES, CUSTOMERS } from '../server/seed-data.js';

const services = SERVICES.map(([key, kind, price, name_en, , , , keywords], i) => ({ id: i + 1, key, kind, price, name_en, keywords }));
const customers = CUSTOMERS.map(([name, phone], i) => ({ id: i + 1, name, phone }));
const ctx = { customers, services, tailors: [{ id: 1, name: 'Suresh' }], today: '2026-11-27' };

let ollama, base;
const asked = [];
let pickFor = () => ({ kind: 'none' });
let status = 200;
let rephraseReply = '';

before(async () => {
  ollama = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = JSON.parse(raw);
      asked.push(body);
      const q = body.prompt.split('Question: ').pop();
      // Questions get a JSON pick; the older "rephrase" call gets nothing, so it changes nothing.
      const response = body.format === 'json' ? (typeof pickFor(q) === 'string' ? pickFor(q) : JSON.stringify(pickFor(q))) : rephraseReply;
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ response }));
    });
  });
  await new Promise((r) => ollama.listen(0, r));
  base = `http://127.0.0.1:${ollama.address().port}`;
});
after(() => ollama.close());

async function load(env) {
  Object.assign(process.env, { OLLAMA_URL: base, OLLAMA_MODEL: '', GEMINI_API_KEY: '', SARVAM_API_KEY: '', ...env });
  const mod = await import(`../server/local-ai.js?${Math.random()}`);
  for (const k of ['OLLAMA_URL', 'OLLAMA_MODEL', 'GEMINI_API_KEY', 'SARVAM_API_KEY']) delete process.env[k];
  return mod;
}

test('without OLLAMA_URL the model is off and never asked', async () => {
  const ai = await load({ OLLAMA_URL: '' });
  assert.equal(ai.localAiSet(), false);
  const before = asked.length;
  assert.equal(await ai.pickQuestion('Lakshmi ka hisaab kya hai?'), null);
  assert.equal(asked.length, before);
});

test("every pick becomes a question the rules read as that same question", async () => {
  const { questionFrom } = await load();
  const cases = [
    [{ kind: 'due', day: 'friday' }, 'due'], [{ kind: 'ready' }, 'ready'], [{ kind: 'today' }, 'today'],
    [{ kind: 'money', period: 'week' }, 'money'], [{ kind: 'money', period: 'today' }, 'today'],
    [{ kind: 'owe', name: 'Lakshmi' }, 'owe'], [{ kind: 'owe' }, 'owers'], [{ kind: 'owers' }, 'owers'],
    [{ kind: 'late' }, 'late'], [{ kind: 'trials', day: 'tomorrow' }, 'trials'], [{ kind: 'tailorLoad' }, 'tailorLoad'],
    [{ kind: 'tailorLoad', name: 'Suresh' }, 'tailorLoad'], [{ kind: 'topCustomers', period: 'month' }, 'topCustomers'],
    [{ kind: 'history', name: 'Fatima' }, 'history'], [{ kind: 'notPicked' }, 'notPicked'], [{ kind: 'inProgress' }, 'inProgress'],
    [{ kind: 'orderStatus', order: 5 }, 'orderStatus'], [{ kind: 'orderStatus', name: 'Meena' }, 'orderStatus'],
    [{ kind: 'garmentCount', garment: 'blouse', period: 'month' }, 'garmentCount'], [{ kind: 'summary' }, 'summary'],
  ];
  for (const [pick, kind] of cases) {
    const q = questionFrom(pick);
    const d = parse(q, ctx);
    assert.equal(d.intent, 'question', q);
    assert.equal(d.question.kind, kind, q);
  }
  assert.equal(parse(questionFrom({ kind: 'money', period: 'week' }), ctx).question.period, 'week');
  assert.equal(parse(questionFrom({ kind: 'owe', name: 'Lakshmi' }), ctx).customer.name, 'Lakshmi Devi');
});

test('a pick that cannot be used gives nothing, so the rules stay in charge', async () => {
  const { questionFrom } = await load();
  for (const pick of [null, 'owe', {}, { kind: 'none' }, { kind: 'weather' }, { kind: 'history' }, { kind: 'orderStatus' }, { kind: 'garmentCount' }, { kind: '__proto__' }]) {
    assert.equal(questionFrom(pick), null, JSON.stringify(pick));
  }
  // odd values are cleaned, not passed through
  assert.equal(questionFrom({ kind: 'due', day: 'someday' }), 'what is due today?');
  assert.equal(questionFrom({ kind: 'owe', name: 'Lakshmi"; drop <b>' }), 'how much does Lakshmi drop b owe?');
});

test('asks the local model for JSON, remembers the answer, and survives a bad reply', async () => {
  const ai = await load({ OLLAMA_MODEL: 'tiny' });
  pickFor = () => ({ kind: 'owe', name: 'Lakshmi' });
  assert.deepEqual(await ai.pickQuestion('Lakshmi ka hisaab kya hai?', ['blouse', 'shirt']), { kind: 'owe', name: 'Lakshmi' });
  const sent = asked.at(-1);
  assert.equal(sent.model, 'tiny');
  assert.equal(sent.format, 'json');
  assert.equal(sent.options.temperature, 0);
  assert.match(sent.prompt, /blouse\/shirt/);
  assert.match(sent.prompt, /Question: Lakshmi ka hisaab kya hai\?$/);

  const n = asked.length;
  await ai.pickQuestion('  LAKSHMI ka hisaab kya hai?  ');
  assert.equal(asked.length, n, 'the same words asked again do not call the model');

  pickFor = () => 'not json at all';
  assert.equal(await ai.pickQuestion('something else'), null);
  pickFor = () => ({ kind: 'weather' });
  assert.equal(await ai.pickQuestion('will it rain'), null);
  status = 500;
  pickFor = () => ({ kind: 'ready' });
  assert.equal(await ai.pickQuestion('what is ready now'), null);
  status = 200;
  const off = await load({ OLLAMA_URL: 'http://127.0.0.1:9' });
  assert.equal(await off.pickQuestion('Lakshmi ka hisaab'), null, 'an unreachable model is the same as no model');
});

test('the older rephrase step can say NONE, which changes nothing', async () => {
  const ai = await load();
  rephraseReply = 'NONE';
  assert.equal(await ai.rephrase('tell me a joke', ['blouse']), null);
  rephraseReply = 'none of these';
  assert.equal(await ai.rephrase('tell me a joke', ['blouse']), null);
  rephraseReply = 'Lakshmi 2 blouse ready friday advance 500';
  assert.equal(await ai.rephrase('lakshmi ki do blouse shukravar', ['blouse']), 'Lakshmi 2 blouse ready friday advance 500');
  assert.match(asked.at(-1).prompt, /reply NONE/);
  rephraseReply = '';
});

test('the counter answers a question the rules could not place, and says how it read it', async () => {
  const PORT = 3490 + Math.floor(Math.random() * 50);
  const dataDir = mkdtempSync(path.join(tmpdir(), 'tailorhelp-ai-'));
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: path.join(import.meta.dirname, '..'),
    env: { ...process.env, NODE_ENV: 'production', PORT: String(PORT), DATA_DIR: dataDir, SINGLE_SHOP: '1', TZ: 'Asia/Kolkata', OLLAMA_URL: base, WHISPER_URL: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '' },
  });
  const ask = async (text) => (await (await fetch(`http://localhost:${PORT}/api/counter/understand`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) })).json()).draft;
  try {
    for (let i = 0; i < 50; i++) { try { await fetch(`http://localhost:${PORT}/api/health`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    assert.equal((await (await fetch(`http://localhost:${PORT}/api/health`)).json()).localAi, true);

    // ("hisaab" is the rules' own word for what is owed now, so the model is asked about "lena dena")
    pickFor = (q) => (/lena dena/.test(q) ? { kind: 'owe', name: '' } : /vaaram/.test(q) ? { kind: 'money', period: 'today' } : /joke/.test(q) ? { kind: 'none' } : { kind: 'summary' });
    // The name comes from the rules, not the model
    let d = await ask('Lakshmi ka lena dena kya hai?');
    assert.equal(d.intent, 'question');
    assert.equal(d.question.kind, 'owe');
    assert.equal(d.customer.name, 'Lakshmi Devi');
    assert.equal(d.via, 'local-ai');
    assert.equal(d.answer.key, 'rOwe');
    assert.equal(d.answer.readAs, 'how much does Lakshmi Devi owe?');
    assert.equal(d.text, 'Lakshmi ka lena dena kya hai?');

    // The period comes from the rules ("this week"), even when the model says today
    pickFor = () => ({ kind: 'money', period: 'today' });
    d = await ask('how did business go this week');
    assert.equal(d.question.kind, 'money');
    assert.equal(d.question.period, 'week');

    // "none" keeps the honest "not sure"
    pickFor = () => ({ kind: 'none' });
    d = await ask('tell me a joke?');
    assert.equal(d.answer.key, 'rNotSure');
    assert.equal(d.via, undefined);

    // A card with a gap (no customer) gets a second try, kept because it fills the gap
    rephraseReply = 'new order Sarita 2 blouse';
    d = await ask('2 blouses kuttali');
    assert.equal(d.intent, 'new_order');
    assert.equal(d.newCustomer?.name, 'Sarita');
    assert.equal(d.via, 'local-ai');
    assert.equal(d.rephrased, 'new order Sarita 2 blouse');
    // A rewrite that turns it into another kind of card is not used
    rephraseReply = 'Sarita paid 500';
    d = await ask('2 blouses kuttali');
    assert.equal(d.intent, 'new_order');
    assert.equal(d.via, undefined);
    // A complete card never reaches the model
    const r = asked.filter((b) => b.format !== 'json').length;
    d = await ask('Lakshmi 2 blouses Friday advance 300');
    assert.equal(d.intent, 'new_order');
    assert.equal(asked.filter((b) => b.format !== 'json').length, r);
    rephraseReply = '';

    // Questions the rules already understand never reach the model
    const n = asked.filter((b) => b.format === 'json').length;
    d = await ask('what is ready?');
    assert.equal(d.question.kind, 'ready');
    assert.equal(asked.filter((b) => b.format === 'json').length, n);
  } finally {
    child.kill();
    await new Promise((r) => child.on('exit', r));
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('over the counter: no name is no gap for the model, and its rewrite is read like the sentence', async () => {
  const PORT = 3592;
  const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-ai-sale-'));
  const { SINGLE_SHOP, ...env } = process.env;
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: path.join(import.meta.dirname, '..'),
    env: { ...env, NODE_ENV: 'production', PORT: String(PORT), DATA_DIR: dataDir, TZ: 'Asia/Kolkata', OLLAMA_URL: base, WHISPER_URL: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '' },
  });
  try {
    for (let i = 0; i < 50; i++) { try { await fetch(`http://localhost:${PORT}/api/health`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    const up = await fetch(`http://localhost:${PORT}/api/accounts`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: '9000012345', pin: '4321', shopName: 'Kirana', business: 'kirana' }) });
    const cookie = up.headers.get('set-cookie').split(';')[0];
    const ask = async (text) => (await (await fetch(`http://localhost:${PORT}/api/counter/understand`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ text }) })).json()).draft;
    // A sale with no name is the walk-in customer's: the model is not asked
    const n = asked.filter((b) => b.format !== 'json').length;
    let d = await ask('2 kg rice');
    assert.deepEqual([d.customer?.name ?? d.newCustomer?.name, d.advance, d.via], ['Walk-in', 120, undefined]);
    // On credit with no name: the model's rewrite puts "udhaar" where a name goes, and it is still "on credit"
    rephraseReply = 'new order udhaar 2 kg rice';
    d = await ask('2 kg rice udhaar 50');
    assert.equal(d.newCustomer?.name, undefined);
    assert.equal(d.credit, true);
    assert.ok(d.missing.includes('customer')); // asks whose account it goes on
    assert.equal(asked.filter((b) => b.format !== 'json').length, n + 1); // only the sentence with a number left over was sent
  } finally {
    rephraseReply = '';
    child.kill();
    await new Promise((r) => child.on('exit', r));
    rmSync(dataDir, { recursive: true, force: true });
  }
});

// A stand-in Gemini: answers generateContent like Google does, and records what it was sent.
test('with GEMINI_API_KEY the counter asks Gemini (key in a header), and falls back quietly on errors', async () => {
  const seen = [];
  let reply = 'new order Sarita phone 9000000002 2 blouse';
  let code = 200;
  const gemini = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      seen.push({ url: req.url, key: req.headers['x-goog-api-key'], body: JSON.parse(raw) });
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: reply }] } }] }));
    });
  });
  await new Promise((r) => gemini.listen(0, r));
  const url = `http://127.0.0.1:${gemini.address().port}`;
  try {
    const ai = await load({ OLLAMA_URL: base, GEMINI_API_KEY: 'test-key', GEMINI_URL: url, GEMINI_MODEL: 'gemini-3.1-flash-lite' });
    for (const k of ['GEMINI_API_KEY', 'GEMINI_URL', 'GEMINI_MODEL']) delete process.env[k];
    assert.deepEqual(ai.aiProvider(), { kind: 'gemini', model: 'gemini-3.1-flash-lite' }); // Gemini wins over Ollama
    const ollamaBefore = asked.length;
    assert.equal(await ai.rephrase('saritha ki rendu blouse', ['blouse']), reply);
    assert.equal(asked.length, ollamaBefore); // Ollama not asked
    const call = seen.at(-1);
    assert.equal(call.url, '/v1beta/models/gemini-3.1-flash-lite:generateContent');
    assert.equal(call.key, 'test-key');
    assert.ok(!call.url.includes('test-key')); // never in the URL
    assert.equal(call.body.generationConfig.thinkingConfig.thinkingBudget, 0);
    // JSON picks ask for JSON
    reply = JSON.stringify({ kind: 'ready' });
    assert.equal((await ai.pickQuestion('kya taiyar hai bhai')).kind, 'ready');
    assert.equal(seen.at(-1).body.generationConfig.responseMimeType, 'application/json');
    // Empty slots the model left in are dropped, so "phone 2 kurti" keeps 2 as the count
    reply = 'new order Kavitha phone 2 kurti ready Sunday advance';
    assert.equal(await ai.rephrase('Kavitha ki rendu kurti'), 'new order Kavitha 2 kurti ready Sunday');
    reply = 'Meena order is ready';
    assert.equal(await ai.rephrase('Meena order ayyindi'), 'Meena order is ready');
    // An error or NONE changes nothing
    code = 500;
    assert.equal(await ai.rephrase('anything'), null);
    code = 200; reply = 'NONE';
    assert.equal(await ai.rephrase('tell me a joke'), null);
    // COUNTER_AI=off turns it off
    const off = await load({ GEMINI_API_KEY: 'test-key', COUNTER_AI: 'off' });
    for (const k of ['GEMINI_API_KEY', 'COUNTER_AI']) delete process.env[k];
    assert.equal(off.localAiSet(), false);
  } finally {
    gemini.close();
  }
});

// Gemini out of quota for the day: Sarvam's chat model reads for the counter, and Gemini is rested, not asked again at once.
test('when every Gemini model is out of quota the counter is read by Sarvam, and a bad request is never retried', async () => {
  const geminiCalls = [];
  const sarvamCalls = [];
  let geminiCode = 429;
  let sarvamCode = 200;
  const gemini = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      geminiCalls.push(req.url);
      res.writeHead(geminiCode, { 'content-type': 'application/json' });
      res.end(JSON.stringify(geminiCode === 200 ? { candidates: [{ content: { parts: [{ text: '{"kind":"order","name":"Gemini"}' }] } }] } : { error: { message: 'quota' } }));
    });
  });
  const sarvam = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      sarvamCalls.push({ url: req.url, key: req.headers['api-subscription-key'], body: JSON.parse(raw) });
      res.writeHead(sarvamCode, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: 'Here it is:\n```json\n{"kind":"order","name":"Sarvam"}\n```' } }] }));
    });
  });
  await Promise.all([new Promise((r) => gemini.listen(0, r)), new Promise((r) => sarvam.listen(0, r))]);
  try {
    const ai = await load({ OLLAMA_URL: '', GEMINI_API_KEY: 'g-key', GEMINI_URL: `http://127.0.0.1:${gemini.address().port}`, GEMINI_COUNTER_MODEL: 'g-one',
      SARVAM_API_KEY: 's-key', SARVAM_URL: `http://127.0.0.1:${sarvam.address().port}`, SARVAM_CHAT_MODEL: 's-chat' });
    for (const k of ['GEMINI_URL', 'GEMINI_COUNTER_MODEL', 'SARVAM_URL', 'SARVAM_CHAT_MODEL']) delete process.env[k];
    assert.deepEqual(ai.aiProvider(), { kind: 'gemini', model: 'g-one' });
    assert.equal(await ai.readCard('read this'), '{"kind":"order","name":"Sarvam"}'); // the words and the fence around the JSON are dropped
    assert.equal(geminiCalls.length, 3, 'the model asked for, then the two that usually still answer');
    assert.match(geminiCalls[0], /g-one:generateContent/);
    assert.equal(sarvamCalls.length, 1);
    assert.deepEqual([sarvamCalls[0].url, sarvamCalls[0].key, sarvamCalls[0].body.model, sarvamCalls[0].body.temperature], ['/v1/chat/completions', 's-key', 's-chat', 0]);
    assert.equal(sarvamCalls[0].body.messages[0].content, 'read this');
    assert.deepEqual(ai.aiProvider(), { kind: 'sarvam', model: 's-chat' }, 'the card says who read it');
    assert.deepEqual(ai.lastAnswered(), { kind: 'sarvam', model: 's-chat' });
    assert.equal(ai.trusted(ai.lastAnswered()), false, "Sarvam's reading fills gaps; Gemini's is shown over the rules' own");
    assert.equal(ai.trusted({ kind: 'gemini', model: 'g-one' }), true);
    // The next sentence goes straight to Sarvam: a spent quota is not paid for again on every sentence
    geminiCode = 200;
    assert.equal(await ai.readCard('again'), '{"kind":"order","name":"Sarvam"}');
    assert.equal(geminiCalls.length, 3);
    assert.equal(sarvamCalls.length, 2);
    // Sarvam down too: nothing answers, nothing breaks, and the rules read alone
    sarvamCode = 503;
    assert.equal(await ai.readCard('once more'), null);
    assert.equal(ai.localAiSet(), true, 'the keys are set: it is tried again later');
    assert.equal(await ai.readCard('and again'), null, 'resting: not even asked');
    assert.equal(sarvamCalls.length, 3);
  } finally {
    gemini.close();
    sarvam.close();
  }
  // A bad request (400) is this app's own mistake, not the model's: no other model is tried for it
  const bad = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(400, { 'content-type': 'application/json' }); res.end('{}'); }); });
  await new Promise((r) => bad.listen(0, r));
  try {
    const ai = await load({ OLLAMA_URL: base, GEMINI_API_KEY: 'g-key', GEMINI_URL: `http://127.0.0.1:${bad.address().port}`, GEMINI_COUNTER_MODEL: 'g-two' });
    for (const k of ['GEMINI_URL', 'GEMINI_COUNTER_MODEL']) delete process.env[k];
    const n = asked.length;
    assert.equal(await ai.readCard('x'), null);
    assert.equal(asked.length, n, 'Ollama was not asked');
    assert.deepEqual(ai.aiProvider(), { kind: 'gemini', model: 'g-two' });
  } finally {
    bad.close();
  }
});

test('COUNTER_AI_ORDER puts Sarvam before Gemini, with Gemini still there behind it', async () => {
  const ai = await load({ OLLAMA_URL: '', GEMINI_API_KEY: 'g-key', SARVAM_API_KEY: 's-key', COUNTER_AI_ORDER: 'sarvam, gemini' });
  delete process.env.COUNTER_AI_ORDER;
  assert.equal(ai.aiProvider().kind, 'sarvam');
  const plain = await load({ OLLAMA_URL: '', GEMINI_API_KEY: 'g-key', SARVAM_API_KEY: 's-key' });
  assert.equal(plain.aiProvider().kind, 'gemini');
  const typo = await load({ OLLAMA_URL: '', GEMINI_API_KEY: 'g-key', SARVAM_API_KEY: 's-key', COUNTER_AI_ORDER: 'nonsense' });
  delete process.env.COUNTER_AI_ORDER;
  assert.equal(typo.aiProvider().kind, 'gemini');
});
