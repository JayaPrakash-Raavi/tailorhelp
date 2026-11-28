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
  Object.assign(process.env, { OLLAMA_URL: base, OLLAMA_MODEL: '', ...env });
  const mod = await import(`../server/local-ai.js?${Math.random()}`);
  for (const k of ['OLLAMA_URL', 'OLLAMA_MODEL']) delete process.env[k];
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
    env: { ...process.env, NODE_ENV: 'production', PORT: String(PORT), DATA_DIR: dataDir, TZ: 'Asia/Kolkata', OLLAMA_URL: base, WHISPER_URL: '', SARVAM_API_KEY: '' },
  });
  const ask = async (text) => (await (await fetch(`http://localhost:${PORT}/api/parse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) })).json()).draft;
  try {
    for (let i = 0; i < 50; i++) { try { await fetch(`http://localhost:${PORT}/api/health`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    assert.equal((await (await fetch(`http://localhost:${PORT}/api/health`)).json()).localAi, true);

    pickFor = (q) => (/hisaab/.test(q) ? { kind: 'owe', name: '' } : /vaaram/.test(q) ? { kind: 'money', period: 'today' } : /joke/.test(q) ? { kind: 'none' } : { kind: 'summary' });
    // The name comes from the rules, not the model
    let d = await ask('Lakshmi ka hisaab kya hai?');
    assert.equal(d.intent, 'question');
    assert.equal(d.question.kind, 'owe');
    assert.equal(d.customer.name, 'Lakshmi Devi');
    assert.equal(d.via, 'local-ai');
    assert.equal(d.answer.key, 'rOwe');
    assert.equal(d.answer.readAs, 'how much does Lakshmi Devi owe?');
    assert.equal(d.text, 'Lakshmi ka hisaab kya hai?');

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
