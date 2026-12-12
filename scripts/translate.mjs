// Puts every English text of the app into the languages added later (Bengali, Marathi, Gujarati,
// Malayalam, Punjabi, Odia) with Gemini, and writes them to public/i18n-more.js (screens, welcome page,
// examples) and server/lang-more.js (business names, price lists, details). Each translation is checked:
// the same {placeholders} and markup as the English, a sensible length. One that fails stays English and
// is listed. What is already translated is kept, so running it again only fills the gaps.
//   node --env-file=.env scripts/translate.mjs [bn,mr,...]     (needs GEMINI_API_KEY)
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { LANGS, LANG_KEYS, MODEL_FIRST, SOURCE_TEXT, HAND_WRITTEN, EXAMPLES } from '../public/i18n.js';
import { SELLERS } from '../server/supplies-data.js';
import { MORE, WELCOME_MORE, EXAMPLES_MORE } from '../public/i18n-more.js';
import { W } from '../public/welcome-text.js';
import { PHRASES } from '../server/lang-more.js';
import { englishPhrases } from '../server/businesses.js';
import { detailPhrases } from '../server/details.js';

const KEY = (process.env.GEMINI_API_KEY || '').trim();
if (!KEY) { console.error('GEMINI_API_KEY is needed (node --env-file=.env scripts/translate.mjs)'); process.exit(1); }
const URL_BASE = (process.env.GEMINI_URL || 'https://generativelanguage.googleapis.com').replace(/\/$/, '');
const MODELS = [process.env.TRANSLATE_MODEL || 'gemini-3.5-flash', 'gemini-3.1-flash-lite'];
// Every language but English: the newer six in full; the first four (written by hand) only where they lack something
const ALL = LANG_KEYS.filter((l) => l !== 'en');
const langs = (process.argv[2] ? process.argv[2].split(',') : ALL).filter((l) => ALL.includes(l));
const appDir = path.join(import.meta.dirname, '..');

const STYLE = {
  te: 'everyday spoken Telugu as used in Andhra Pradesh and Telangana shops',
  hi: 'everyday spoken Hindi as used in North Indian shops',
  ta: 'everyday spoken Tamil as used in Tamil Nadu shops',
  kn: 'everyday spoken Kannada as used in Karnataka shops',
  bn: 'everyday spoken Bengali (চলিত ভাষা) as used in West Bengal shops',
  mr: 'everyday spoken Marathi as used in Maharashtra shops',
  gu: 'everyday spoken Gujarati as used in Gujarat shops',
  ml: 'everyday spoken Malayalam as used in Kerala shops',
  pa: 'everyday spoken Punjabi in Gurmukhi script as used in Punjab shops',
  or: 'everyday spoken Odia as used in Odisha shops',
};

async function gemini(prompt) {
  for (const model of MODELS) {
    for (let attempt = 0; attempt < 3; attempt++) {
      let res;
      try {
        res = await fetch(`${URL_BASE}/v1beta/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY },
          body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2, responseMimeType: 'application/json', maxOutputTokens: 16000 } }),
          signal: AbortSignal.timeout(120000),
        });
      } catch { await new Promise((r) => setTimeout(r, 2000 * (attempt + 1))); continue; }
      if (res.status === 404) break; // no such model on this key: try the next
      if ([429, 500, 503].includes(res.status)) { await new Promise((r) => setTimeout(r, 4000 * (attempt + 1))); continue; }
      if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const body = await res.json();
      const text = (body?.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('');
      try { return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { continue; }
    }
  }
  return null;
}

const holes = (s) => (String(s).match(/\{\w+\}/g) ?? []).sort().join(',');
const tags = (s) => (String(s).match(/<\/?[a-z]+>/gi) ?? []).sort().join(',');
// A translation that keeps what the app needs from the English
function good(en, out) {
  if (typeof out !== 'string' || !out.trim()) return false;
  if (holes(en) !== holes(out) || tags(en) !== tags(out)) return false;
  return out.length <= en.length * 4 + 40;
}

// One language, one set of { id: english }, in chunks; what is already done is skipped
async function translate(lang, entries, what, done = {}) {
  const todo = Object.entries(entries).filter(([id, en]) => !good(en, done[id]));
  const out = { ...done };
  const failed = [];
  const size = 60;
  const chunks = [];
  for (let i = 0; i < todo.length; i += size) chunks.push(Object.fromEntries(todo.slice(i, i + size)));
  let n = 0;
  await Promise.all(Array.from({ length: Math.min(4, chunks.length) }, async () => {
    while (chunks.length) {
      const chunk = chunks.shift();
      const prompt = `Translate the values of this JSON object from English into ${LANGS[lang].english}, for the screens of a voice app that small shop owners in India use at the counter (tailors, kirana stores, mechanics, petrol bunks...).
Write ${STYLE[lang]}: short, plain words a shopkeeper uses. Where shop people normally say the English word (order, advance, bill, delivery, item, stock, UPI, PIN, WhatsApp), write it in ${LANGS[lang].english} script as they say it.
Rules:
- Keep every key exactly. Reply with only the JSON object, values translated.
- Keep every {placeholder} exactly as it is, e.g. {name}, {amount}.
- Keep markup like <em>...</em> and symbols like ₹ as they are; keep numbers as digits.
- Keep these names unchanged: VyapariHelp, Wispr Flow, Sarvam, Gemini, Whisper, Ollama, Chrome, Edge.
- A person's name in an example (Lakshmi, Ravi, Fatima...) is written in ${LANGS[lang].english} script.
- Keep it about as short as the English. Do not add explanations.
${what}
JSON:
${JSON.stringify(chunk)}`;
      const reply = await gemini(prompt);
      for (const [id, en] of Object.entries(chunk)) {
        if (good(en, reply?.[id])) out[id] = reply[id].trim(); else failed.push(id);
      }
      process.stdout.write(`\r  ${lang} ${what.slice(0, 40)}: ${++n} chunk(s)   `);
    }
  }));
  if (chunks.length === 0) process.stdout.write('\n');
  return { out, failed };
}

const report = [];
const screenMore = { ...MORE };
const welcomeMore = { ...WELCOME_MORE };
const examplesMore = { ...EXAMPLES_MORE };
const phrasesMore = { ...PHRASES };
const supplyList = [...new Set(SELLERS.flatMap((s) => s.items.map((i) => i[1])))];
const phraseList = [...new Set([...englishPhrases(), ...detailPhrases(), ...supplyList])];
const asObject = (list) => Object.fromEntries(list.map((s, i) => [String(i), s]));
const lacking = (all, have) => Object.fromEntries(Object.entries(all).filter(([k]) => !have?.[k]));

for (const lang of langs) {
  console.log(`${LANGS[lang].english}:`);
  const handMade = !MODEL_FIRST.includes(lang); // the first four: only what their hand-written text lacks
  const screen = await translate(lang, handMade ? lacking(SOURCE_TEXT, HAND_WRITTEN[lang]) : SOURCE_TEXT, 'These are the app\'s screen texts and spoken replies.', MORE[lang]);
  screenMore[lang] = { ...(MORE[lang] ?? {}), ...screen.out };
  const welcome = await translate(lang, handMade ? lacking(W.en, W[lang]) : W.en, 'These are the texts of the app\'s welcome and sign-up page.', WELCOME_MORE[lang]);
  welcomeMore[lang] = { ...(WELCOME_MORE[lang] ?? {}), ...welcome.out };
  const ex = handMade ? { out: {}, failed: [] } : await translate(lang, asObject(EXAMPLES.en), 'These are example sentences a shop owner says to the app; keep them sounding spoken.', asObject(EXAMPLES_MORE[lang] ?? []));
  if (!handMade) examplesMore[lang] = EXAMPLES.en.map((en, i) => ex.out[String(i)] ?? en);
  // Phrases are keyed by the English itself; the first four have the business data by hand, so only the supplies are new to them
  const list = handMade ? supplyList : phraseList;
  const doneBefore = Object.fromEntries(list.map((p, i) => [String(i), PHRASES[lang]?.[p]]).filter(([, v]) => v));
  const ph = await translate(lang, asObject(list), 'These are kinds of shop, what each shop sells or does (a price list: keep units in brackets, e.g. "Rice (kg)"), stage names of a job, labels of boxes on an order, and short words.', doneBefore);
  phrasesMore[lang] = { ...(PHRASES[lang] ?? {}), ...Object.fromEntries(list.map((p, i) => [p, ph.out[String(i)]]).filter(([, v]) => v)) };
  report.push({ lang, screen: screen.failed.length, welcome: welcome.failed.length, examples: ex.failed.length, phrases: ph.failed.length,
    failedKeys: [...screen.failed.map((k) => `screen:${k}`), ...welcome.failed.map((k) => `welcome:${k}`)].slice(0, 20) });
}

const header = '// Screen text for the languages added later: Bengali, Marathi, Gujarati, Malayalam, Punjabi, Odia.\n// Made from the English set by scripts/translate.mjs (and looked over); a key missing here falls back to English.\n';
const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => LANG_KEYS.indexOf(a) - LANG_KEYS.indexOf(b)));
writeFileSync(path.join(appDir, 'public', 'i18n-more.js'), `${header}export const MORE = ${JSON.stringify(sorted(screenMore), null, 1)};\nexport const WELCOME_MORE = ${JSON.stringify(sorted(welcomeMore), null, 1)};\nexport const EXAMPLES_MORE = ${JSON.stringify(sorted(examplesMore), null, 1)};\n`);
writeFileSync(path.join(appDir, 'server', 'lang-more.js'), `// Every English phrase of the business data (business names and lines, price-list items, stage and screen\n// words, detail labels, example words) in the languages added later. Made by scripts/translate.mjs;\n// a phrase missing here is shown in English.\nexport const PHRASES = ${JSON.stringify(sorted(phrasesMore), null, 1)};\n`);
console.log('\nLeft in English (failed the checks):');
for (const r of report) console.log(`  ${r.lang}: screen ${r.screen}, welcome ${r.welcome}, examples ${r.examples}, phrases ${r.phrases}${r.failedKeys.length ? `  e.g. ${r.failedKeys.slice(0, 6).join(' ')}` : ''}`);
