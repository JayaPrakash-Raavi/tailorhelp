// The languages added later (Bengali, Marathi, Gujarati, Malayalam, Punjabi, Odia): every screen and
// welcome text in each, with the English placeholders; every business and price-list item named; the
// language told from the script; yes and no heard; and a sentence in one read by the model first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { LANGS, LANG_KEYS, MODEL_FIRST, SOURCE_TEXT, EXAMPLES, langOfScript, t } from '../public/i18n.js';
import { MORE, WELCOME_MORE } from '../public/i18n-more.js';
import { W } from '../public/welcome-text.js';
import { plainAnswer } from '../public/answers.js';
import { BUSINESSES, publicBusiness } from '../server/businesses.js';
import { publicDetails } from '../server/details.js';

const holes = (s) => (String(s).match(/\{\w+\}/g) ?? []).sort().join(',');

test('eleven languages, six of them read by the model first', () => {
  assert.deepEqual(LANG_KEYS, ['te', 'hi', 'ta', 'kn', 'bn', 'mr', 'gu', 'ml', 'pa', 'or', 'en']);
  assert.deepEqual(MODEL_FIRST, ['bn', 'mr', 'gu', 'ml', 'pa', 'or']);
  for (const k of LANG_KEYS) assert.ok(LANGS[k].label && LANGS[k].speech && LANGS[k].sarvam && LANGS[k].english, k);
});

test('every screen and welcome text is in each new language, with the same placeholders', () => {
  for (const l of MODEL_FIRST) {
    const missing = Object.keys(SOURCE_TEXT).filter((k) => !MORE[l]?.[k]);
    assert.deepEqual(missing, [], `${l}: screen texts still in English`);
    const wrong = Object.keys(SOURCE_TEXT).filter((k) => holes(SOURCE_TEXT[k]) !== holes(MORE[l][k]));
    assert.deepEqual(wrong, [], `${l}: placeholders differ`);
    assert.deepEqual(Object.keys(W.en).filter((k) => !WELCOME_MORE[l]?.[k]), [], `${l}: welcome texts still in English`);
    assert.equal(EXAMPLES[l]?.length, EXAMPLES.en.length, `${l}: examples`);
    // and t() gives the language's own text, filled in
    assert.notEqual(t(l, 'takeOrder'), SOURCE_TEXT.takeOrder);
    assert.match(t(l, 'moneyCollected', { amount: 500 }), /500/);
  }
});

test('every kind of shop, its line, its price list and its detail boxes are named in each new language', () => {
  for (const l of MODEL_FIRST) {
    for (const b of BUSINESSES) {
      const p = publicBusiness(b);
      assert.notEqual(p.name[l], p.name.en, `${l}: ${b.key} name`);
      assert.notEqual(p.line[l], p.line.en, `${l}: ${b.key} line`);
      const english = b.catalog.filter((row) => !row.more?.[l] || row.more[l] === row[3]).map((row) => row[3]);
      assert.ok(english.length <= 2, `${l}: ${b.key} items left in English: ${english.join(', ')}`); // a brand name may stay as it is
      for (const d of publicDetails(b.key)) assert.ok(d.label[l], `${l}: ${b.key} ${d.key}`);
    }
  }
});

test('the language is told from the letters; Marathi from the screen, as it shares Hindi\'s', () => {
  const said = { bn: 'লক্ষ্মী দুটো ব্লাউজ', gu: 'લક્ષ્મી બે બ્લાઉઝ', ml: 'ലക്ഷ്മി രണ്ട് ബ്ലൗസ്', pa: 'ਲਕਸ਼ਮੀ ਦੋ ਬਲਾਊਜ਼', or: 'ଲକ୍ଷ୍ମୀ ଦୁଇଟି ବ୍ଲାଉଜ୍', te: 'లక్ష్మి రెండు', ta: 'லக்ஷ்மி இரண்டு', kn: 'ಲಕ್ಷ್ಮಿ ಎರಡು' };
  for (const [l, text] of Object.entries(said)) assert.equal(langOfScript(text), l, l);
  assert.equal(langOfScript('लक्ष्मी दोन ब्लाउज', 'mr'), 'mr');
  assert.equal(langOfScript('लक्ष्मी दो ब्लाउज', 'en'), 'hi');
  assert.equal(langOfScript('Lakshmi two blouses', 'gu'), 'gu'); // English letters: the screen's language stands
});

test('yes and no are heard in every new language, and "yes, two" is not a yes', () => {
  for (const yes of ['হ্যাঁ', 'হ্যাঁ সেভ করো', 'होय', 'हो', 'હા', 'હા, સેવ કરો', 'അതെ', 'ശരി', 'ਹਾਂ', 'ਹਾਂਜੀ', 'ହଁ']) assert.equal(plainAnswer(yes), 'yes', yes);
  for (const no of ['না', 'नाही', 'नको', 'ના', 'വേണ്ട', 'ਨਹੀਂ', 'ନା']) assert.equal(plainAnswer(no), 'no', no);
  assert.equal(plainAnswer('হ্যাঁ দুটো'), undefined);
  assert.equal(plainAnswer('कर दे'), undefined); // Hindi "do it" is not taken for a Marathi no
});

test('through the server: a Bengali order is read by the model first, and a payment through the plain rewrite', async () => {
  const asked = [];
  const gemini = http.createServer((req, res) => {
    let raw = ''; req.on('data', (b) => { raw += b; });
    req.on('end', () => {
      const prompt = JSON.parse(raw).contents[0].parts[0].text;
      asked.push(prompt);
      // The card reader is asked for JSON; the plain rewrite for one English command
      const blouse = Number(/\n(\d+)\|Blouse stitching/.exec(prompt)?.[1] ?? 1);
      const text = /Reply with only this JSON/.test(prompt)
        ? JSON.stringify(/টাকা দিল/.test(prompt) ? { kind: 'payment', name: 'ফাতিমা' } : { kind: 'order', name: 'সুমিতা', phone: '', items: [{ id: blouse, qty: 2 }], ready: '', advance: 300 })
        : 'Fatima paid 500 upi';
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }));
    });
  });
  await new Promise((r) => gemini.listen(0, r));
  const PORT = 3595;
  const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-langs-'));
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: path.join(import.meta.dirname, '..'),
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, SINGLE_SHOP: '1', TZ: 'Asia/Kolkata', OLLAMA_URL: '', WHISPER_URL: '', SARVAM_API_KEY: '', GEMINI_API_KEY: 'test-key', GEMINI_URL: `http://127.0.0.1:${gemini.address().port}`, COUNTER_AI: '' },
  });
  const ask = async (text, lang) => (await (await fetch(`http://localhost:${PORT}/api/counter/understand`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, lang }) })).json());
  try {
    for (let i = 0; i < 60; i++) { try { await fetch(`http://localhost:${PORT}/api/health`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    // A short Bengali order: short as it is, the model reads it, in the shop's price list
    let r = await ask('সুমিতা দুটো ব্লাউজ, অ্যাডভান্স ৩০০', 'bn');
    assert.equal(r.lang, 'bn');
    assert.equal(r.draft.intent, 'new_order');
    assert.equal(r.draft.newCustomer?.name, 'সুমিতা');
    assert.deepEqual(r.draft.items.map((i) => [i.key, i.qty]), [['blouse', 2]]);
    assert.equal(r.draft.advance, 300);
    assert.match(asked[0], /Bengali/);
    // A Bengali payment: the card reader says "payment", so the plain rewrite reads it for the rules
    r = await ask('ফাতিমা ইউপিআই-তে 500 টাকা দিল', 'bn');
    assert.equal(r.draft.intent, 'payment');
    assert.equal(r.draft.customer?.name, 'Fatima Begum');
    assert.equal(r.draft.amount, 500);
    // The price list carries the item names in the new languages
    const st = await (await fetch(`http://localhost:${PORT}/api/state`)).json();
    const blouse = st.services.find((s) => s.key === 'blouse');
    for (const l of MODEL_FIRST) assert.ok(blouse[`name_${l}`] && blouse[`name_${l}`] !== blouse.name_en, `${l}: blouse name`);
  } finally {
    child.kill();
    await new Promise((r) => child.on('exit', r));
    gemini.close();
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
