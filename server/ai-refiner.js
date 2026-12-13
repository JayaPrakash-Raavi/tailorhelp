// Two-stage AI speech refiner & structured bill converter.
// Stage 1 refines noisy STT / code-mixed Indian speech into concise tailor slip lines.
// Stage 2 converts that refined meaning into structured order items & categorized fields,
// then grounds all prices, IDs, and customer links strictly against the shop database.
import { findDate, normalize, tokenize, groupNumbers, isNum, canon, similarity } from './text.js';
import { KEYWORDS } from './lexicon.js';
import { take } from './usage.js';
import { rest, awake, wake, whyFailed, jsonBody, restingNow } from './rest.js';
import { LANGS } from '../public/i18n.js';
import {
  parseVoiceBill,
  fieldKeyFor,
  formatLabel,
  upsertField,
  resolveServiceItem,
  buildFallbackRefinedText,
  matchExistingCustomer,
  cleanCustomerName,
  tidySpeech,
  TOP_WORDS,
  PANT_WORDS,
  GLUE_WORDS,
  CASE_MARKERS,
  CLAUSE_BREAKERS,
  META_SECTION_WORDS,
  GROUP_NAMES,
} from './voice-bill.js';

const LANG_NAMES = Object.fromEntries(Object.entries(LANGS).map(([k, v]) => [k, v.english]));

const BARE_DUMMY_LABELS = new Set([
  'measurement', 'measurements', 'details', 'size', 'sizes', 'field', 'item', 'item 1',
  'కొలత', 'కొలతలు', 'వివరాలు', 'नाप', 'माप', 'विवरण', 'அளவு', 'அளவுகள்',
  'saree', 'చీర', 'साड़ी', 'சேலை', 'blouse', 'బ్లౌజ్', 'ब्लाउज', 'பிளவுஸ்',
  'dress', 'డ్రెస్', 'ड्रेस', 'டிரஸ்', 'top', 'టాప్', 'pant', 'ప్యాంట్',
  'ಅಳತೆ', 'ಅಳತೆಗಳು', 'ವಿವರಗಳು', 'ಸೀರೆ', 'ಬ್ಲೌಸ್', 'ಡ್ರೆಸ್', 'ಟಾಪ್', 'ಪ್ಯಾಂಟ್',
  'mobile number update', 'phone number update', 'fall stitching', 'saree fall stitching',
].map(normalize));

export function getAiRefinerConfig() {
  if (process.env.AI_REFINER === 'off') return null;
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (geminiKey) {
    return {
      kind: 'gemini',
      key: geminiKey,
      model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite', // 2.5 is retired: new keys get 404 from it
      url: (process.env.GEMINI_URL || 'https://generativelanguage.googleapis.com').replace(/\/$/, ''),
    };
  }
  const sarvamKey = (process.env.SARVAM_API_KEY || '').trim();
  if (sarvamKey) {
    return {
      kind: 'sarvam',
      key: sarvamKey,
      model: process.env.SARVAM_CHAT_MODEL || 'sarvam-105b-conversations',
      url: (process.env.SARVAM_URL || 'https://api.sarvam.ai').replace(/\/$/, ''),
    };
  }
  const ollamaUrl = (process.env.OLLAMA_URL || '').trim().replace(/\/$/, '');
  if (ollamaUrl) {
    return {
      kind: 'ollama',
      model: process.env.OLLAMA_MODEL || 'qwen2.5:3b',
      url: ollamaUrl,
    };
  }
  return null;
}

export const aiRefinerAvailable = () => Boolean(getAiRefinerConfig());

export function buildRefinePrompt(rawText, ctx = {}) {
  const serviceList = (ctx.services ?? []).map((s) => `${s.key} (${s.name_en})`).join(', ');
  const customerList = (ctx.customers ?? []).slice(0, 30).map((c) => c.name).filter(Boolean).join(', ');

  return `You are an expert multilingual tailoring shop AI assistant for India (fluent in Telugu, Hindi, Tamil, Kannada, English, and all regional Indian languages + code-mixed speech).
Speech-to-text (STT) transcripts often have noise: repeated stutters ("thread thread", "full hands, full hands"), STT homophone errors ("to 5" -> "5", "for" -> "4", "false" -> "fall"), redundant prefix words ("sleeve naram = to 5" -> "naram = 5", "top length = twice" -> under Top: "length = twice"), hyphenated Indian suffixes ("dress-లు", "dress-కి", "tight-గా"), and filler phrases ("పేరు వచ్చేసి", "వచ్చేసి", "యొక్క", "కొంచెం ఏదైనా", "2 dress-లు measurements").

${customerList ? `Shop customers: ${customerList}\n` : ''}Shop services: ${serviceList || 'blouse, churidar, kurti, lehenga, shirt, pant, kurta, pyjama, fall, pico, zigzag, embroidery, alteration'}, saree (Saree work)

Perform TWO steps in JSON:
STEP 1 — "refinedText":
Rewrite the COMPLETE spoken input into clean, concise line-by-line key=value tailor slip notes containing customer, garments, and ALL measurements/fit/style instructions (do NOT drop any detail!).
- Fix STT noise and stutters ("= to 5" -> "5", "thread thread" -> "Thread").
- Remove conversational fillers, case markers, redundant bare garment/measurements headers without measurements (do NOT add lines like "Saree: చీర" or "Blouse: blouse" after items if they have no measurements), and redundant category prefixes from lines.
- Preserve the speaker's script/language naturally (NEVER mix two scripts inside a single word!).

STEP 2 — Structured Order Data (derived from Step 1):
- "customerName": Clean customer name ONLY as spoken by the user in their exact script (do NOT replace a spoken name like "Anitha Devi" with a shorter catalog name; only normalize obvious case/honorific suffixes like garu, ji, avarkal, యొక్క). Empty "" if none spoken.
- "phone": 10-digit mobile number if spoken, else "".
- "intent": "new_order" if creating/taking a new order, "update" if updating an existing order or mobile number, else "auto".
- "items": ONLY actual stitched garments/services with TOTAL qty. NEVER double-count repeated mentions before measurements (e.g. "2 dress-లు ... 2 dress-లు measurements" = 1 entry qty 2, NEVER 4!). Use matching shop service keys above ("dress" for a dress, "top" for a top, "churidar" only when churidar or salwar is said, "saree" for plain saree). "a dress", "one dress only" is qty 1. Leave [] if no garments billed (e.g. mobile update only).
- "fields": ONLY real measurements or tailoring/fit/style instructions!
  - Keep each field "label" in the EXACT language/script used in "refinedText" (keep "నడుము", "భుజాలు", "कमर", "இடுப்பு" in their native script — do NOT translate them to English AND do NOT mix two scripts inside one word!).
  - Do NOT repeat category names like "Dress 1" inside field "label". Put grouping cleanly in "category" ("Dress 1", "Dress 2", "Blouse", "Saree", etc. — NEVER put "stitching" in category) and optional "subCategory" ("Top", "Pant", or null). Only set "subCategory" when a multi-part outfit has distinct sub-sections; for a standalone Blouse or Saree fall, set "subCategory": null.
  - NEVER invent empty dummy rows for bare garments, services already in "items", or meta words ("చీర", "Blouse", "Measurements", "Top", "Fall stitching", "Mobile number update").
  - Merge split/hesitant fit clauses into ONE clear field (e.g. "భుజాలు కొంచెం ఆదితో పోలిస్తే, వాళ్ళు ఇచ్చిన ఆదితో పోలిస్తే కొంచెం tight-గా ఉండాలి" -> label: "భుజాలు", value: "ఆది కన్నా కొంచెం tight", unit: "", isNote: true).
  - Landmark lengths ("అరిచేయి దాకా" / "elbow length" / "முழங்கை வரை") ARE descriptive values: put them in "value", set "unit": "", "isNote": true.
  - Separate key & style descriptions cleanly (e.g. "Neck" -> "Deep", "Back side design" -> "Thread").
  - NEVER invent a measurement name that was not spoken. A number said right after only a section name ("top 5 cm") has NO measurement name.
  - When several numbers follow one measurement name ("height 5, 15, 2"), keep them ALL in that field's "value", in order, comma separated.
  - A section word inside the measurements ("top", "pant") is NOT an item; "items" are only garments the speaker counted or ordered.
  - Numbers spoken with NO measurement name ("4, 5, 34, 36") are the tailor reading the tape: NEVER guess which body part they are and NEVER read them as a quantity. Put them, in the order spoken, in ONE field: "label": "Numbers", "value": "4, 5, 34, 36", "isNote": true.${ctx.lang && LANG_NAMES[ctx.lang] ? `
  - Write every field "label", descriptive "value" and "category" in ${LANG_NAMES[ctx.lang]} (its own script), whatever language each word was spoken in. Keep customer names and digits as spoken.` : ''}
  - Only set "value": "", "unit": "cm", "isNote": false when a measurement body part is spoken WITHOUT any number or landmark (e.g. just "knee length").
  - If "value" is words/descriptive ("Twice", "Deep", "Thread", "Yes", "Tight"), set "unit": "" and "isNote": true. If numeric ("4", "5", "32.5"), set "unit": "cm" or "in" (default "cm" if no unit spoken for metric tailoring counts like "naram 5"), "isNote": false.
- "dueDateText": Spoken delivery day/date phrase if any, else null.
- "advance": Number if advance paid spoken, else 0.

Output VALID JSON ONLY (no markdown fences):
{
  "refinedText": "...",
  "customerName": "...",
  "phone": "...",
  "intent": "new_order|update|auto",
  "items": [{ "key": "...", "name": "...", "qty": 1 }],
  "fields": [{ "label": "...", "value": "...", "unit": "cm|in|", "category": "...|null", "subCategory": "...|null", "isNote": false }],
  "dueDateText": null,
  "advance": 0
}

Spoken transcript:
"""${rawText}"""`;
}

// One reading may take this long; past it the rules' own reading stands (and the model rests a while).
const REFINER_TIMEOUT = Math.max(200, Number(process.env.REFINER_TIMEOUT_MS) || 8000);
const REST = `refiner${new URL(import.meta.url).search}`;
// Resting after a failure, and for how long: { why, seconds }, or null
export const refinerResting = () => restingNow(REST);

// One reading, or null. A model that fails, stalls or is out of credit is rested (rest.js), so the next
// dictation is read by the rules at once instead of waiting on it again.
async function callProvider(cfg, prompt) {
  if (!awake(REST)) return null;
  if (!take()) return null; // the day's limit for paid services: the rules read it instead
  try {
    const raw = await askProvider(cfg, prompt);
    if (raw === null) return null;
    wake(REST);
    const m = String(raw).trim().match(/\{[\s\S]*\}/);
    if (!m) return null;
    try { return JSON.parse(m[0]); } catch { return null; }
  } catch (error) {
    rest(REST, error.status ? whyFailed({ status: error.status }) : whyFailed({ error }));
    return null;
  }
}

// The model's text; null for a request refused as ours (a 4xx); it throws (with .status) for one that should rest
async function askProvider(cfg, prompt) {
  const timeout = AbortSignal.timeout(REFINER_TIMEOUT);
  const check = (res) => {
    if (res.ok) return true;
    if (whyFailed({ status: res.status })) throw Object.assign(new Error(`status ${res.status}`), { status: res.status });
    return false;
  };
  let raw = '';
  if (cfg.kind === 'gemini') {
    // the key goes in a header, never in the address, where proxies and logs would keep it
    const res = await fetch(`${cfg.url}/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json' },
      }),
      signal: timeout,
    });
    if (!check(res)) return null;
    const data = await jsonBody(res);
    raw = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  } else if (cfg.kind === 'sarvam') {
    const res = await fetch(`${cfg.url}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'api-subscription-key': cfg.key,
        Authorization: `Bearer ${cfg.key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: cfg.model,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0,
      }),
      signal: timeout,
    });
    if (!check(res)) return null;
    const data = await jsonBody(res);
    raw = data.choices?.[0]?.message?.content ?? '';
  } else if (cfg.kind === 'ollama') {
    const res = await fetch(`${cfg.url}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: cfg.model,
        prompt,
        format: 'json',
        stream: false,
        options: { temperature: 0 },
      }),
      signal: timeout,
    });
    if (!check(res)) return null;
    const data = await jsonBody(res);
    raw = data.response ?? '';
  }

  return raw;
}

function cleanCategoryLabel(rawCat) {
  const s = String(rawCat ?? '').trim();
  if (!s || s.toLowerCase() === 'null') return null;
  return s.replace(/\s*(stitching|కుట్టు|सिलाई|தையல்|ಹೊಲಿಗೆ)\s*$/i, '').trim().slice(0, 40) || null;
}

// ---------------------------------------------------------------- is the model's reading faithful?
// The model writes the slip more cleanly than the rules, but it is believed only where what it wrote
// can be found in what was said: every number, every measurement name, every word of the name.
const countOf = (list) => list.reduce((m, n) => m.set(n, (m.get(n) ?? 0) + 1), new Map());
const within = (small, big) => [...small].every(([n, c]) => (big.get(n) ?? 0) >= c);
const numbersIn = (s) => (normalize(String(s ?? '')).match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
// The numbers said, as spoken ("fifteen" too); a phone number is not a measurement.
const spokenNumbers = (text) => groupNumbers(tokenize(text)).filter((t) => isNum(t) && t.replace(/\D/g, '').length < 7).map(Number);
// "first dress", "రెండో blouse": which of the garments is being measured
const ORDINALS = new Map([
  [1, ['first', 'ఫస్ట్', 'మొదటి', 'మొదటిది', 'ఒకటో', 'पहला', 'पहली', 'पहले', 'முதல்', 'முதலாவது', 'ಮೊದಲ', 'ಮೊದಲನೇ']],
  [2, ['second', 'సెకండ్', 'రెండో', 'రెండవ', 'दूसरा', 'दूसरी', 'दूसरे', 'இரண்டாவது', 'ಎರಡನೇ']],
  [3, ['third', 'థర్డ్', 'మూడో', 'మూడవ', 'तीसरा', 'तीसरी', 'तीसरे', 'மூன்றாவது', 'ಮೂರನೇ']],
  [4, ['fourth', 'నాలుగో', 'నాలుగవ', 'चौथा', 'चौथी', 'நான்காவது', 'ನಾಲ್ಕನೇ']],
].flatMap(([n, words]) => words.map((w) => [normalize(w), n])));
const NUMBERS_LABELS = new Set(['numbers', 'number', 'నంబర్లు', 'సంఖ్యలు', 'नंबर', 'संख्याएँ', 'எண்கள்', 'ಸಂಖ್ಯೆಗಳು', 'ನಂಬರ್‌ಗಳು'].map(normalize));
const WORD_GROUPS = Object.values(KEYWORDS).map((list) => list.map(normalize));
// A measurement name is grounded when one of its words was said, in any script or language
// ("Waist" for "నడుము": the same measurement), or sounds like a word that was said.
function grounded(label, saidTokens, saidCanon) {
  const words = normalize(label).split(' ').filter((w) => w && !isNum(w));
  if (!words.length) return false;
  return words.some((w) => {
    if (saidTokens.has(w)) return true;
    const group = WORD_GROUPS.filter((g) => g.includes(w)).flat();
    if (group.some((k) => k.split(' ').every((part) => saidTokens.has(part) || [...saidTokens].some((t) => t.startsWith(part) && part.length >= 3)))) return true;
    const c = canon(w);
    return c.length >= 3 && saidCanon.some((t) => t === c || (t.length >= 4 && (t.startsWith(c) || c.startsWith(t))) || similarity(t, c) >= 0.8);
  });
}

function isPureNumeric(val) {
  return /^\d+(?:\.\d+)?$/.test(String(val ?? '').trim());
}

// ---- What the words themselves say about where a measurement belongs ----
// "all dresses, same measurements": one heading for all of them
const ALL_WORDS = new Set(['all', 'every', 'each', 'అన్ని', 'అన్నీ', 'అన్నింటికీ', 'అన్నింటికి', 'అన్నిటికీ', 'అన్నిటికి', 'ప్రతి', 'सब', 'सभी', 'सारे', 'सारी', 'हर', 'எல்லா', 'அனைத்து', 'ஒவ்வொரு', 'ಎಲ್ಲಾ', 'ಎಲ್ಲ', 'ಪ್ರತಿ'].map(normalize));
const SAME_WORDS = new Set(['same', 'సేమ్', 'ఒకే', 'ఒకటే', 'सेम', 'समान', 'एक जैसा', 'एक जैसे', 'एक ही', 'சேம்', 'ஒரே', 'ಸೇಮ್', 'ಒಂದೇ'].map(normalize));
// "maximum నడుము 5": the size is 5, and "maximum" is a note on it
const QUALIFIERS = new Map([
  ['Maximum', ['maximum', 'max', 'మ్యాక్సిమం', 'గరిష్టం', 'గరిష్టంగా', 'గరిష్ఠంగా', 'अधिकतम', 'मैक्सिमम', 'அதிகபட்சம்', 'ಗರಿಷ್ಠ', 'ಮ್ಯಾಕ್ಸಿಮಮ್']],
  ['Minimum', ['minimum', 'min', 'మినిమం', 'కనీసం', 'కనిష్టం', 'न्यूनतम', 'मिनिमम', 'குறைந்தபட்சம்', 'ಕನಿಷ್ಠ', 'ಮಿನಿಮಮ್']],
].flatMap(([q, words]) => words.map((w) => [normalize(w), q])));
const GARMENT_NAMES = new Map(Object.entries(GROUP_NAMES).map(([w, g]) => [normalize(w), g]));
const garmentOf = (t) => (t ? GARMENT_NAMES.get(t) ?? GARMENT_NAMES.get(String(t).replace(/(?:es|s)$/, '')) ?? null : null); // "dresses" too
const PLURALS = new Set(['లు', 'ల', 'లకు', 'లకి', 'es', 's', 'கள்', 'ಗಳು', 'ಗಳಿಗೆ']);
const partOf = (c) => (c && TOP_WORDS.has(normalize(c)) ? 'Top' : c && PANT_WORDS.has(normalize(c)) ? 'Pant' : null);

// Every number in the dictation, with what was being talked about when it was said: which garment
// ("second dress"), which part of it ("top", "pant"), and the words around it.
export function speechMap(rawText) {
  const toks = [];
  const ends = new Set(); // tokens after which the speaker paused
  for (const clause of tidySpeech(rawText).split(/(?<!\d)[.,;!?]+|[.,;!?]+(?!\d)/)) {
    toks.push(...groupNumbers(tokenize(clause)));
    if (toks.length) ends.add(toks.length - 1);
  }
  const filler = (t) => t === undefined || GLUE_WORDS.has(t) || CASE_MARKERS.has(t) || CLAUSE_BREAKERS.has(t) || META_SECTION_WORDS.has(t) || PLURALS.has(t)
    || isNum(t) || TOP_WORDS.has(t) || PANT_WORDS.has(t) || QUALIFIERS.has(t);
  const spots = [];
  let part = null;
  let nth = 0;
  let garment = '';
  toks.forEach((tk, i) => {
    if (ORDINALS.has(tk) && toks[i + 1] && !isNum(toks[i + 1])) { // a new garment starts with no part named yet
      nth = ORDINALS.get(tk);
      garment = garmentOf(toks[i + 1]) ?? `${toks[i + 1][0].toUpperCase()}${toks[i + 1].slice(1)}`;
      part = null;
    }
    // "top, ..." and "pant లో తొడ" name the part; "top length 15" is one measurement's name
    if ((TOP_WORDS.has(tk) || PANT_WORDS.has(tk)) && (ends.has(i) || filler(toks[i + 1]))) part = TOP_WORDS.has(tk) ? 'Top' : 'Pant';
    // "4 dresses" is how many garments, not a size
    if (isNum(tk) && tk.replace(/\D/g, '').length < 7) spots.push({ i, n: Number(tk), part, nth, garment, taken: false, count: Boolean(garmentOf(toks[i + 1])) });
  });
  spots.forEach((s, at) => {
    const before = toks.slice((spots[at - 1]?.i ?? -1) + 1, s.i);
    const around = [...before, ...toks.slice(s.i + 1, spots[at + 1]?.i ?? toks.length)].filter((t) => !isNum(t));
    s.around = new Set(around);
    s.aroundCanon = around.map(canon).filter(Boolean);
    s.qualifier = before.map((t) => QUALIFIERS.get(t)).find(Boolean) ?? null;
  });
  // "మొత్తం 4 dress-లు. అన్ని dress-లకు same measurements": one set of sizes, for all four
  let scope = null;
  // ("3 dresses కి same measurements ... first dress" is the same: the first one stands for all three)
  const at = toks.findIndex((t, i) => isNum(t) && Number(t) > 1 && Number(t) < 100 && garmentOf(toks[i + 1]));
  const sameSizes = toks.some((t, i) => SAME_WORDS.has(t) && toks.slice(i + 1, i + 4).some((x) => META_SECTION_WORDS.has(x)));
  if (!spots.some((s) => s.nth > 1) && (sameSizes ? at >= 0 || toks.some((t) => ALL_WORDS.has(t)) : toks.some((t) => ALL_WORDS.has(t)) && toks.some((t) => SAME_WORDS.has(t)))) {
    const named = at >= 0 ? garmentOf(toks[at + 1]) : garmentOf(toks.find((t, i) => garmentOf(t) && toks.slice(Math.max(0, i - 3), i).some((x) => ALL_WORDS.has(x))));
    if (named) scope = { label: `All ${at >= 0 ? `${toks[at]} ` : ''}${named === 'Dress' ? 'Dresses' : `${named}s`}`, garment: named };
  }
  return { toks, spots, scope };
}

// The headings of a sheet, set from where each size was said, whoever read the dictation (the model
// or the rules): the garment it was said for, the part it was said under, "for all of them" as one
// heading, and "maximum" / "minimum" kept as a note beside the size.
export function placeBySpeech(rawText, fields) {
  const { toks, spots, scope } = speechMap(rawText);
  if (!spots.length || !Array.isArray(fields)) return fields;
  const scopeWord = (w) => { const n = normalize(w); return !n || ALL_WORDS.has(n) || SAME_WORDS.has(n) || garmentOf(n) || PLURALS.has(n) || META_SECTION_WORDS.has(n) || GLUE_WORDS.has(n) || CASE_MARKERS.has(n) || isNum(n) || /^(ఇవ్వాలి|ఉండాలి|కావాలి|चाहिए|வேண்டும்|ಬೇಕು)$/.test(n); };
  const dressLike = (c) => /dress|suit|set|డ్రెస్|సూట్|ड्रेस|सूट|டிரஸ்|ಡ್ರೆಸ್/i.test(c ?? '');
  const out = [];
  for (const original of fields) {
    const f = { ...original };
    // "అన్ని dress-లకు same measurements" is the heading now, not a note of its own
    const labelWords = String(f.label ?? '').split(/[\s-]+/);
    if (scope && f.isNote && !String(f.value ?? '').trim()
      && (labelWords.every(scopeWord) || (labelWords.some((w) => ALL_WORDS.has(normalize(w))) && labelWords.some((w) => SAME_WORDS.has(normalize(w)))))) continue;
    const words = String(f.label ?? '').split(/\s+/).filter(Boolean);
    // the name alone: no "maximum", and no stray "in" / "ல" left at its edges
    let plain = words.filter((w) => !QUALIFIERS.has(normalize(w)));
    const edge = (w) => CASE_MARKERS.has(normalize(w)) || GLUE_WORDS.has(normalize(w));
    while (plain.length > 1 && edge(plain[0])) plain = plain.slice(1);
    const nums = numbersIn(f.value);
    let spot = null;
    if (!f.isNote && f.kind !== 'numbers' && nums.length === 1) {
      const said = spots.filter((s) => !s.taken && s.n === nums[0]);
      const open = said.filter((s) => !s.count);
      if (!open.length && said.length && !original.category && !original.subCategory) continue; // only ever said as a count of garments
      spot = open.find((s) => plain.length && grounded(plain.join(' '), s.around, s.aroundCanon)) ?? open[0] ?? null;
      if (spot) spot.taken = true;
    }
    const part = spot?.part ?? partOf(f.subCategory) ?? partOf(f.category);
    if (spot?.nth && !scope) {
      f.category = `${spot.garment} ${spot.nth}`;
      f.subCategory = spot.part ?? f.subCategory ?? null;
    } else if (scope && !(f.isNote && !String(f.value ?? '').trim() && !f.category && !f.subCategory)) { // a stray word is not a size of the dresses
      f.category = scope.label;
      f.subCategory = part;
    } else if (spot?.part) {
      if (!f.category || partOf(f.category)) { f.category = spot.part; f.subCategory = null; }
      else if (dressLike(f.category)) f.subCategory = spot.part;
    }
    const qualifier = spot?.qualifier ?? (plain.length < words.length ? QUALIFIERS.get(normalize(words.find((w) => QUALIFIERS.has(normalize(w))))) : null);
    if (plain.length && plain.length < words.length) f.label = formatLabel(plain);
    out.push(f);
    const noteKey = `${f.key}_style`;
    if (qualifier && !f.isNote && !fields.some((x) => x.key === noteKey) && !out.some((x) => x.key === noteKey)) {
      out.push({ key: noteKey, label: f.label, value: qualifier, unit: '', category: f.category, subCategory: f.subCategory, isNote: true });
    }
  }
  return out;
}

export function reconcileAiBill(rawText, aiJson, ctx, fallback) {
  const { customers = [], services = [], today } = ctx;

  // 1. Customer & Phone
  let customerName = String(aiJson.customerName ?? '').trim().slice(0, 80);
  if (customerName) customerName = cleanCustomerName(customerName.split(/\s+/));
  const saidTokens = new Set(tokenize(rawText));
  if (customerName && !tokenize(customerName).every((w) => saidTokens.has(w))) {
    // the model wrote the name in another script ("Sriram Nehru"): take the words as they were said
    const spokenWords = rawText.split(/[\s,.!?]+/).filter(Boolean);
    const asSaid = customerName.split(/\s+/).map((w) => spokenWords.find((x) => canon(x) && canon(x) === canon(w)));
    customerName = asSaid.every(Boolean) ? cleanCustomerName(asSaid) : '';
  }
  if (!customerName && fallback.customerName) customerName = fallback.customerName;

  const rawPhoneDigits = String(aiJson.phone ?? '').replace(/\D/g, '');
  let phone = '';
  if (rawPhoneDigits.length >= 10) {
    const p10 = rawPhoneDigits.slice(-10);
    if (/^[6-9]\d{9}$/.test(p10)) phone = p10;
  }
  if (!phone) phone = fallback.phone || '';

  const cleanP10 = phone.replace(/\D/g, '').slice(-10);
  const matchedCustomer = (cleanP10.length === 10 && customers.find((c) => c.phone.replace(/\D/g, '').slice(-10) === cleanP10))
    || matchExistingCustomer(customerName, customers);
  const finalPhone = phone || matchedCustomer?.phone || '';
  const resolvedName = customerName || matchedCustomer?.name || '';

  // 2. Intent
  const intent = String(aiJson.intent ?? '').toLowerCase();
  const isNewOrder = intent === 'new_order' || fallback.isNewOrder;
  const explicitUpdate = intent === 'update' || fallback.explicitUpdate;

  // 3. Items grounded in real shop service prices
  // Numbers read out without names are never guessed at: the rules keep them as one note, in the order
  // spoken, and their reading of the garments stands too ("blouse 4, 5, 34" is one blouse, not four).
  const looseNumbers = (fallback.fields ?? []).some((f) => f.kind === 'numbers');
  // The numbers: the model may not use one that was not said, nor leave out one the rules found.
  const said = countOf(spokenNumbers(rawText));
  const aiNumbers = countOf((Array.isArray(aiJson.fields) ? aiJson.fields : []).flatMap((f) => numbersIn(f?.value)));
  const ruleNumbers = countOf((fallback.fields ?? []).flatMap((f) => numbersIn(f.value)));
  const faithful = Array.isArray(aiJson.fields) && aiJson.fields.length > 0 && within(aiNumbers, said) && within(ruleNumbers, aiNumbers);
  const saidCanon = [...saidTokens].map(canon).filter(Boolean);
  const items = [];
  if (Array.isArray(aiJson.items) && !looseNumbers) {
    for (const rawIt of aiJson.items) {
      if (!rawIt || typeof rawIt !== 'object') continue;
      const resolved = resolveServiceItem(rawIt, services);
      if (!resolved.name) continue;
      const prev = items.find((x) => x.key === resolved.key && x.name === resolved.name);
      if (prev) prev.qty = Math.max(prev.qty, resolved.qty);
      else items.push(resolved);
    }
  } else {
    items.push(...(fallback.items ?? []));
  }

  // 4. Fields & Style notes validated & keyed cleanly
  const fields = [];
  // Numbers the model put under a name that was never said, or said after the first under one name
  // ("height 5, 15, 2"), are not guessed at: they go, in order, into the group's Numbers note.
  const looseNote = (category, subCategory, nums, unit) => {
    if (!nums.length) return;
    const key = `numbers${category ? `_${fieldKeyFor(category)}` : ''}${subCategory ? `_${fieldKeyFor(subCategory)}` : ''}`;
    const note = fields.find((x) => x.key === key);
    if (note) note.value += `, ${nums.join(', ')}`;
    else fields.push({ key, label: 'Numbers', value: nums.join(', '), unit: unit || 'cm', category, subCategory, isNote: true, kind: 'numbers' });
  };
  if (faithful && looseNumbers) {
    // Where each number was said: the words around it (back to the number before, on to the number
    // after) and the part of the garment being measured at that point ("top", "pant").
    const { spots } = speechMap(rawText);
    const anyNth = spots.some((x) => x.nth > 0);
    const spotFor = (n) => {
      const s = spots.find((x) => !x.taken && x.n === n);
      if (s) s.taken = true;
      return s ?? null;
    };
    const isPart = (w) => TOP_WORDS.has(w) || PANT_WORDS.has(w);
    for (const f of aiJson.fields) {
      if (!f || typeof f !== 'object') continue;
      // "Pant height" under Pant is "Height": the part is the heading, not the measurement's name
      const rawLabel = String(f.label ?? '').trim().slice(0, 60).split(/\s+/).filter((w, i, all) => !(isPart(normalize(w)) && all.some((x) => !isPart(normalize(x))))).join(' ');
      const rawValue = String(f.value ?? '').trim().slice(0, 80);
      let category = cleanCategoryLabel(f.category);
      let subCategory = cleanCategoryLabel(f.subCategory);
      const unit = ['cm', 'in'].includes(String(f.unit ?? '').toLowerCase()) ? String(f.unit).toLowerCase() : 'cm';
      const nums = numbersIn(rawValue);
      const spot = nums.length ? spotFor(nums[0]) : null;
      nums.slice(1).forEach(spotFor);
      // Which garment ("Dress 2") is what was said ("second dress"), never the model's own counting
      const numbered = category?.match(/^(.*?)\s*(\d+)$/);
      if (numbered && spot) category = `${numbered[1]} ${anyNth ? Math.max(spot.nth, 1) : 1}`;
      // Said under "first dress ... top": the heading is "Dress 1 · Top", however the model grouped it
      if (spot?.nth) {
        category = `${spot.garment} ${spot.nth}`;
        subCategory = spot.part;
      } else if (spot?.part) {
        if (!category || partOf(category)) { category = spot.part; subCategory = null; }
        else if (/dress|suit|set|డ్రెస్|సూట్|ड्रेस|सूट|டிரஸ்|ಡ್ರೆಸ್/i.test(category)) subCategory = spot.part;
      }
      // what is left of the value once its numbers and units are taken out: a style word ("deep")
      const words = rawValue.replace(/\d+(?:\.\d+)?/g, ' ').replace(/\b(cm|cms|centimeters?|centimetres?|in|inch|inches)\b/gi, ' ').replace(/సెం\.?మీ\.?|అంగుళాలు?|सेमी|इंच|செ\.?மீ\.?|ಸೆಂ\.?ಮೀ\.?/g, ' ')
        .replace(/[,;:()]+/g, ' ').replace(/\s+/g, ' ').trim();
      const plain = rawLabel && !NUMBERS_LABELS.has(normalize(rawLabel)) && !BARE_DUMMY_LABELS.has(normalize(rawLabel));
      // With a number, the name must have been said beside that number; without one, anywhere.
      const named = plain && (spot ? grounded(rawLabel, spot.around, spot.aroundCanon) : !nums.length && grounded(rawLabel, saidTokens, saidCanon));
      if (!named) { looseNote(category, subCategory, nums, unit); continue; }
      const label = formatLabel(rawLabel.split(/\s+/));
      if (nums.length) upsertField(fields, { key: fieldKeyFor(label), label, value: String(nums[0]), unit, category, subCategory });
      if (words) upsertField(fields, { key: `${fieldKeyFor(label)}${nums.length ? '_style' : ''}`, label, value: words, unit: '', category, subCategory, isNote: true });
      if (!nums.length && !words) upsertField(fields, { key: fieldKeyFor(label), label, value: '', unit, category, subCategory });
      looseNote(category, subCategory, nums.slice(1), unit);
    }
  } else if (Array.isArray(aiJson.fields) && !looseNumbers) {
    for (const f of aiJson.fields) {
      if (!f || typeof f !== 'object') continue;
      const rawLabel = String(f.label ?? '').trim().slice(0, 60);
      if (!rawLabel) continue;
      const label = formatLabel(rawLabel.split(/\s+/));
      const value = String(f.value ?? '').trim().slice(0, 80);
      const labelNorm = normalize(label);

      // Guard against leftover dummy empty/generic rows
      if (BARE_DUMMY_LABELS.has(labelNorm) && (!value || /^yes$/i.test(value))) continue;
      if (items.some((it) => normalize(it.name) === labelNorm) && (!value || /^yes$/i.test(value))) continue;

      const numericVal = isPureNumeric(value);
      const rawUnit = ['cm', 'in'].includes(String(f.unit ?? '').toLowerCase()) ? String(f.unit).toLowerCase() : '';
      const isNote = numericVal ? false : (Boolean(f.isNote) || value !== '');
      const unit = numericVal ? (rawUnit || 'cm') : (value === '' && !isNote ? (rawUnit || 'cm') : '');

      const category = cleanCategoryLabel(f.category);
      const subCategory = cleanCategoryLabel(f.subCategory);
      upsertField(fields, {
        key: fieldKeyFor(label),
        label,
        value,
        unit,
        category,
        subCategory,
        ...(isNote ? { isNote: true } : {}),
      });
    }
  } else {
    fields.push(...(fallback.fields ?? []));
  }

  // Whoever read it, the headings follow where each size was said
  fields.splice(0, fields.length, ...placeBySpeech(rawText, fields));

  // 5. Due date & Advance
  let dueDate = fallback.dueDate ?? null;
  if (aiJson.dueDateText && today) {
    const dtToks = normalize(String(aiJson.dueDateText)).split(' ').filter(Boolean);
    const parsedDate = findDate(dtToks, today, new Set());
    if (parsedDate) dueDate = parsedDate;
  }
  const advance = Math.max(0, Math.round(Number(aiJson.advance) || 0)) || fallback.advance || 0;
  const total = items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.price) || 0), 0);

  const refinedText = (looseNumbers && !faithful ? '' : String(aiJson.refinedText ?? '').trim())
    || buildFallbackRefinedText({ customerName: resolvedName, phone: finalPhone, items, fields, dueDate, advance });

  return {
    // the model's fields were used (not thrown away for the rules')
    aiFields: looseNumbers ? faithful : Array.isArray(aiJson.fields),
    text: rawText,
    refinedText,
    explicitUpdate,
    isNewOrder,
    customerId: matchedCustomer?.id ?? null,
    customerName: resolvedName,
    phone: finalPhone,
    fields,
    items,
    dueDate,
    advance,
    total,
  };
}

export async function refineVoiceBill(raw, ctx = {}) {
  const text = String(raw ?? '').trim();
  const fallback = parseVoiceBill(text, ctx);
  const cfg = getAiRefinerConfig();
  if (!cfg || !text) return fallback;

  try {
    const prompt = buildRefinePrompt(text, ctx);
    // The model is asked once, within a few seconds (three readings at once cost three times the credit and
    // waited on the slowest). A reading that does not match what was said is dropped, and the rules' reading stands.
    const readings = [await callProvider(cfg, prompt).catch(() => null)]
      .filter((j) => j && typeof j === 'object')
      .map((j) => reconcileAiBill(text, j, ctx, fallback))
      .filter((b) => b.aiFields);
    if (!readings.length) return fallback;
    const namedSizes = (b) => b.fields.filter((f) => !f.isNote && f.value !== '').length;
    const { aiFields, ...bill } = readings.sort((a, b) => namedSizes(b) - namedSizes(a))[0];
    return { ...bill, aiProvider: cfg.kind };
  } catch {
    return fallback;
  }
}
