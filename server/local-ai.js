// Optional helpers. All are off unless set, and the app works fully without them:
// the browser does speech, the rule parser does the rest.
//   WHISPER_URL     a local Whisper speech service (see docker-compose.yml, profile local-speech)
//   GEMINI_API_KEY  Google Gemini (cloud): reads order sentences into the card, rewrites ones the rules could not read, picks questions
//   SARVAM_API_KEY  Sarvam's chat model does the same when Gemini is not set or has run out for the day
//   OLLAMA_URL      a local Ollama, used for the same when no cloud key answers (nothing leaves the machine)
// Everything a model says is checked by the rules against the shop's own data: items only from the price
// list, a real phone number, a real date, whole rupees, and a customer matched the way the rules match one.

import { take } from './usage.js';
import { rest, awake as awakeNamed, whyFailed, restingNow } from './rest.js';

const WHISPER_URL = (process.env.WHISPER_URL || '').replace(/\/$/, '');
const OLLAMA_URL = (process.env.OLLAMA_URL || '').replace(/\/$/, '');
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'qwen2.5:3b';
const GEMINI_KEY = (process.env.GEMINI_API_KEY || '').trim();
// GEMINI_COUNTER_MODEL sets the counter's model on its own; otherwise GEMINI_MODEL, which the voice bill also uses.
const GEMINI_MODEL = process.env.GEMINI_COUNTER_MODEL || process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite';
const GEMINI_URL = (process.env.GEMINI_URL || 'https://generativelanguage.googleapis.com').replace(/\/$/, '');
const COUNTER_AI = process.env.COUNTER_AI !== 'off';
// Sarvam's chat model (the one the voice bill and the Assistant use) reads for the counter too, after Gemini.
const SARVAM_KEY = (process.env.SARVAM_API_KEY || '').trim();
const SARVAM_URL = (process.env.SARVAM_URL || 'https://api.sarvam.ai').replace(/\/$/, '');
const SARVAM_CHAT = process.env.SARVAM_CHAT_MODEL || 'sarvam-105b-conversations';
// The model asked for, then ones that still answer when it is retired (404) or its quota is spent (429).
const GEMINI_MODELS = [...new Set([GEMINI_MODEL, 'gemini-3.1-flash-lite', 'gemini-3.5-flash'])]; // (3.5-flash-lite refuses this request shape: not a fallback)
// Every way the counter can be read, in the order they are tried: the Gemini models, then Sarvam's chat
// model, then a local Ollama. One that is retired, out of quota, down or not answering (404, 429, 5xx,
// no reply in time) is rested for a while and the next one answers, so every sentence does not pay for a
// dead call first, and a spent quota on the day never turns the AI off while another key still works.
// Retired or out of quota for the day: rested long. Down, unreachable or slow: rested briefly, it may be back
// (rest.js, shared with every other cloud feature). A service that does not answer at all (no reply in time,
// unreachable) rests with all its models: the next model of the same service would only hang the same way.
const RESTING = [404, 429, 500, 502, 503, 504];
// COUNTER_AI_ORDER puts them in another order ("sarvam,gemini": Sarvam first, Gemini when it is resting).
const BY_KIND = {
  gemini: GEMINI_KEY ? GEMINI_MODELS.map((model) => ({ kind: 'gemini', model, paid: true })) : [],
  sarvam: SARVAM_KEY ? [{ kind: 'sarvam', model: SARVAM_CHAT, paid: true }] : [],
  ollama: OLLAMA_URL ? [{ kind: 'ollama', model: OLLAMA_MODEL, paid: false }] : [],
};
const ORDER = [...new Set([...(process.env.COUNTER_AI_ORDER || '').split(',').map((k) => k.trim()).filter((k) => BY_KIND[k]), 'gemini', 'sarvam', 'ollama'])];
const ROUTES = !COUNTER_AI ? [] : ORDER.flatMap((k) => BY_KIND[k]);
const nameOf = (r) => `${r.kind}:${r.model}`;
const restName = (r) => `counter${new URL(import.meta.url).search}:${nameOf(r)}`;
const awake = (r) => awakeNamed(restName(r));
// Every reader resting now (none set up is not resting): the counter's rules read alone meanwhile.
// { why, seconds } of the first to wake, or null.
export const counterAiResting = () => (ROUTES.length && !ROUTES.some(awake)
  ? ROUTES.map((r) => restingNow(restName(r))).filter(Boolean).sort((a, b) => a.seconds - b.seconds)[0] ?? null : null);

export const localSpeechSet = () => Boolean(WHISPER_URL);
// The route that gave the last answer: the card says who read it, and how far that reader is trusted
let lastRoute = null;
export const lastAnswered = () => (lastRoute ? { kind: lastRoute.kind, model: lastRoute.model } : null);
// Gemini's reading is good enough to show on the card over the rules' own; Sarvam's chat model and a small local
// model fill what the rules left empty and are shown beside the rules' reading where they differ.
export const trusted = (route) => route?.kind === 'gemini';
// Which model the counter asks now: the first one that is not resting. None when no key or URL is set.
export const aiProvider = () => { const r = ROUTES.find(awake) ?? ROUTES[0]; return r ? { kind: r.kind, model: r.model } : null; };
export const localAiSet = () => ROUTES.length > 0;

// The JSON in a reply: a model that was asked for JSON alone may still wrap it in a code fence or a word
const jsonOf = (text) => { const s = String(text ?? '').trim(); const a = s.indexOf('{'); const b = s.lastIndexOf('}'); return a >= 0 && b > a ? s.slice(a, b + 1) : s; };

// One route asked once: { text } on an answer, { status } when the route should rest, null when the request itself was wrong.
async function ask(route, prompt, { json, maxTokens, timeout }) {
  const signal = AbortSignal.timeout(timeout);
  if (route.kind === 'gemini') {
    const res = await fetch(`${GEMINI_URL}/v1beta/models/${encodeURIComponent(route.model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': GEMINI_KEY }, // in a header, never in the URL
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0, maxOutputTokens: maxTokens, thinkingConfig: { thinkingBudget: 0 }, ...(json ? { responseMimeType: 'application/json' } : {}) },
      }),
      signal,
    });
    if (!res.ok) return { status: res.status };
    const body = await res.json();
    return { text: (body?.candidates?.[0]?.content?.parts ?? []).map((x) => x.text ?? '').join('').trim() };
  }
  if (route.kind === 'sarvam') {
    const res = await fetch(`${SARVAM_URL}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'api-subscription-key': SARVAM_KEY },
      body: JSON.stringify({ model: route.model, messages: [{ role: 'user', content: prompt }], temperature: 0, max_tokens: maxTokens }),
      signal,
    });
    if (!res.ok) return { status: res.status };
    const body = await res.json();
    return { text: String(body?.choices?.[0]?.message?.content ?? '').trim() };
  }
  const res = await fetch(`${OLLAMA_URL}/api/generate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: route.model, prompt, stream: false, ...(json ? { format: 'json' } : {}), options: { temperature: 0, num_predict: maxTokens } }),
    signal,
  });
  if (!res.ok) return { status: res.status };
  return { text: String((await res.json()).response ?? '').trim() };
}

// One prompt in, the model's text out, or null on any failure: a missing, slow or failing model
// never breaks the counter. Thinking is off and replies are short, so a call costs a fraction of a paisa.
// `note`, when given, is told what happened, for the card's "How this was understood": which reader answered
// (`by`, `model`), or why none did (`miss`: 'limit' the day's limit, 'resting' every reader resting after an
// earlier failure, 'slow' no reply in time, 'down' unreachable or failing).
// timeout: for one reader; budget: for all of them together, so a sentence never waits longer than that
// however many readers fail one after another.
// until: a time (ms) none of it may run past, shared by every reader asked for one sentence (the Counter's wait).
async function generate(prompt, { json = false, maxTokens = 80, timeout = 15000, budget = timeout, note = null, until = Infinity } = {}) {
  const tell = (k) => { if (note) note.miss = k; return null; };
  const routes = ROUTES.filter(awake);
  if (!routes.length) return tell(ROUTES.length ? 'resting' : 'none');
  if (routes.some((r) => r.paid) && !take()) return tell('limit'); // the day's limit for paid services: the rules read it alone
  const deadline = Math.min(Date.now() + budget, until);
  for (const route of routes) {
    if (!awake(route)) continue; // rested just now with another model of the same service
    const left = deadline - Date.now();
    if (left < 250) return tell('slow'); // out of time: the rules' reading stands
    let got;
    try {
      got = await ask(route, prompt, { json, maxTokens, timeout: Math.min(timeout, left) });
    } catch (e) {
      got = { status: e?.name === 'TimeoutError' ? 'no reply in time' : 'unreachable' };
    }
    if (got?.text !== undefined) {
      lastRoute = route;
      if (note) { note.by = route.kind; note.model = route.model; delete note.miss; }
      return json ? jsonOf(got.text) : got.text;
    }
    if (!got || (typeof got.status === 'number' && !RESTING.includes(got.status))) return tell('down'); // a bad request is ours, not the model's
    if (note) note.miss = got.status === 'no reply in time' ? 'slow' : got.status === 429 ? 'limit' : 'down';
    const why = typeof got.status === 'number' ? whyFailed({ status: got.status }) : got.status === 'no reply in time' ? 'slow' : 'down';
    const silent = typeof got.status !== 'number'; // nothing came back at all: every model of this service rests
    for (const r of silent ? ROUTES.filter((x) => x.kind === route.kind) : [route]) rest(restName(r), why, `counter AI: ${nameOf(r)} answered ${got.status}`);
  }
  return null;
}

// A long sentence read straight into the order card's fields (see second-read.js, which writes the
// prompt and checks every field of the reply). The JSON text, or null when there is no model or it fails.
// The Counter waits this long in all for its AI readers on one sentence (COUNTER_AI_WAIT_MS, 2.5 s): the card reader,
// and the rewrite or the question picker after it, share it (counterDeadline). The rules' card is on the screen by
// then whatever the AI does: a reader that has not answered is cut off, its reading dropped (it would come too late to
// be shown), and it rests a while, as any slow reader does. The Assistant keeps its own, longer, budgets (agent.js).
export const COUNTER_AI_WAIT = Number(process.env.COUNTER_AI_WAIT_MS) > 0 ? Number(process.env.COUNTER_AI_WAIT_MS) : 2500;
export const counterDeadline = () => Date.now() + COUNTER_AI_WAIT;
export async function readCard(prompt, note = null, until = counterDeadline()) {
  return generate(prompt, { json: true, maxTokens: 400, timeout: 5000, budget: COUNTER_AI_WAIT, note, until }); // a slow model is not waited for: the rules read it
}

const WHISPER_LANG = { en: 'en', hi: 'hi', te: 'te', ta: 'ta', kn: 'kn', bn: 'bn', mr: 'mr', gu: 'gu', ml: 'ml', pa: 'pa' }; // Whisper has no Odia

const fail = (status, code, message) => Object.assign(new Error(message), { status, code, expose: true });

// Audio from the browser's recorder in, text out. Nothing is stored.
export async function transcribe(audio, contentType, lang, { timeout = 60000 } = {}) {
  if (!WHISPER_URL) throw fail(503, 'local_speech_not_set', 'Local speech is not set. Set WHISPER_URL to use it.');
  const form = new FormData();
  form.append('audio_file', new Blob([audio], { type: contentType || 'audio/webm' }), 'speech.webm');
  const params = new URLSearchParams({ task: 'transcribe', output: 'json', encode: 'true' });
  if (WHISPER_LANG[lang]) params.set('language', WHISPER_LANG[lang]);
  let res;
  try {
    res = await fetch(`${WHISPER_URL}/asr?${params}`, { method: 'POST', body: form, signal: AbortSignal.timeout(timeout) });
  } catch (e) {
    if (e?.name === 'TimeoutError') throw fail(502, 'local_speech_slow', `Local Whisper did not answer within ${timeout / 1000} seconds.`);
    throw fail(502, 'local_speech_unreachable', 'Could not reach local Whisper. Is its container running? Or switch speech to Browser.');
  }
  if (!res.ok) throw fail(502, 'local_speech_error', `Local Whisper answered ${res.status}.`);
  const body = await res.json().catch(() => ({}));
  return String(body.text ?? '').trim();
}

// Rewrites a sentence the rules could not read into one plain English command the
// rules can read. The model only rephrases; matching customers, prices and dates
// stays in the rule parser, so the model cannot invent a customer or a price.
// `items` is the shop's own price list in English, so new garments are known without changing this prompt.
export async function rephrase(text, items = [], note = null, until = counterDeadline()) {
  if (!localAiSet()) return null;
  const prompt = `You help a small shop's counter in India. People speak any Indian language (Telugu, Hindi, Tamil, Kannada, Bengali, Marathi, Gujarati, Malayalam, Punjabi, Odia), often mixed with English.
Rewrite the sentence below as ONE short English command in one of these forms, keeping names as spoken but in Latin letters:
- "new order <name> phone <number> <quantity> <item> ready <day> advance <amount>"   (items: ${items.join(', ')})
- "<name> <garment> chest <n> waist <n> length <n> shoulder <n> sleeve <n> neck <n> hip <n> thigh <n> knee <n> bottom <n>" (only the ones said)
- "<name> paid <amount> <cash|upi|card>"
- "<name> order is <cutting|stitching|ready|delivered>"   or, when an order number was said, "order <number> is <cutting|stitching|ready|delivered>"
- "what is due <day>?" / "how much does <name> owe?" / "what is ready?" / "how much came in today?"
- "undo"   (take back the last thing saved: "that was wrong", "cancel what I just saved")
- "change order <number> <what changes, e.g. saturday, 3 blouses>"   or "change <name> order <what changes>"
- "<item> price <amount>"   (a new price on the shop's price list)
- "add item <item> <price>, <item> <price>"   (new things the shop now sells, one or several, with the price of each; write "per kg", "per litre", "per packet", "per dozen" or "per metre" after a price only when that was said)
- "stop selling <item>"   /   "sell <item> again"   /   "rename <item> to <new name>"
- "send <name> bill"   /   "find <name>"   /   "call <name>"
- "speak <english|hindi|telugu|tamil|kannada|bengali|marathi|gujarati|malayalam|punjabi|odia>"
- "open <orders|customers|prices|settings|home|supplies|assistant|reports>"   or "show <late|ready|due today> orders"
- "order supplies <quantity> <thing the shop buys from its seller>"
Leave out any part that was not said. Keep phone numbers, order numbers and amounts exactly as said, in digits.
The name is the customer's name only, never a word like take, write, book, please or order.
Write "new order" only when a new order is being taken.
If the sentence is not about the shop's orders, money, customers, prices, supplies or this app, reply NONE.
Reply with the command only.

Sentence: ${text}`;
  const reply = await generate(prompt, { maxTokens: 80, timeout: 6000, budget: COUNTER_AI_WAIT, note, until });
  const out = String(reply ?? '').split('\n')[0].trim().replace(/^["'`]+|["'`]+$/g, '')
    // Slots the model left empty ("phone", "advance" with no number) are dropped, so they cannot take another number
    .replace(/\bphone\b(?!\s*\+?\d{7,})/gi, '').replace(/\badvance\b(?!\s*\d)/gi, '')
    .replace(/\bready\b(?=\s+(?:advance\b|\d))/gi, '').replace(/\s{2,}/g, ' ').trim();
  return out && !/^none\b/i.test(out) ? out : null;
}

// The same for a partner seller's board (seller-voice.js): a sentence the rules could not read, in any language,
// rewritten as one plain English command from `commands`. The model only rephrases: the rules then match the
// order, the shop and the item against the seller's own orders and price list, so it cannot invent any of them.
export async function rephraseSeller(text, { commands = [], shops = [], items = [] } = {}, note = null) {
  if (!localAiSet()) return null;
  const prompt = `You help a wholesale seller in India who delivers supplies to small shops. They speak any Indian language (Telugu, Hindi, Tamil, Kannada, Bengali, Marathi, Gujarati, Malayalam, Punjabi, Odia), often mixed with English.
Rewrite the sentence below as ONE short English command in one of these forms:
${commands.map((c) => `- "${c}"`).join('\n')}
Their shops: ${shops.slice(0, 30).join(', ') || 'none yet'}. Their items: ${items.slice(0, 60).join(', ') || 'none yet'}.
Keep order numbers and amounts exactly as said, in digits. Write a shop or item name the way it is listed above when it is one of them.
If the sentence is not about their orders, sales, shops or price list, reply NONE.
Reply with the command only.

Sentence: ${text}`;
  const reply = await generate(prompt, { maxTokens: 60, timeout: 6000, budget: 8000, note });
  const out = String(reply ?? '').split('\n')[0].trim().replace(/^["'`]+|["'`]+$/g, '').trim();
  return out && !/^none\b/i.test(out) ? out.slice(0, 200) : null;
}

// Shop Insights questions the rules could not place. The model only picks which of the
// shop's fixed questions was asked and copies out a name, day or garment. That choice is
// turned back into a plain English question for the rule parser, so customers are matched
// and every number is worked out from the shop's own data, never by the model.
const KINDS = {
  due: 'orders to hand over on a day ("what is due Friday", "repu evari batalu ivvali")',
  ready: 'orders ready to collect ("what is ready")',
  today: 'money that came in today ("aaj kitna aaya", "how much did we collect today")',
  money: 'money or business over a period ("how did we do this week", "is business good this month")',
  owe: 'how much ONE named customer still owes, their account ("Lakshmi ka hisaab", "Ravi balance")',
  owers: 'which customers owe money ("who has not paid", "evaru dabbulu ivvali")',
  late: 'orders past their due date ("anything delayed")',
  trials: 'fittings or trials on a day',
  tailorLoad: 'how busy the tailors are ("which tailor is free")',
  topCustomers: 'customers who spent or ordered the most ("best customers", "evaru ekkuva kharchu chesaru")',
  history: "ONE named customer's past orders",
  notPicked: 'ready clothes nobody has collected yet ("kapde liye nahi", "not taken away")',
  inProgress: 'orders still being made',
  orderStatus: 'where ONE order is, by number or customer ("order 12 status", "Meena blouse ready?")',
  garmentCount: 'how many of one garment were taken ("how many blouses this month")',
  summary: 'a general overview of open work ("give me the summary")',
  none: "not about the shop's orders, money or customers",
};
const DAYS = ['today', 'tomorrow', 'yesterday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const PERIODS = ['today', 'yesterday', 'week', 'month', 'all'];
const clean = (v) => String(v ?? '').replace(/[^\p{L}\p{M}\p{N} .'-]/gu, '').trim().slice(0, 40);

// The model's choice as a question the rules read. null when the choice is unusable.
export function questionFrom(pick) {
  if (!pick || typeof pick !== 'object' || !Object.hasOwn(KINDS, pick.kind) || pick.kind === 'none') return null;
  const name = clean(pick.name);
  const day = DAYS.includes(String(pick.day).toLowerCase()) ? String(pick.day).toLowerCase() : 'today';
  const period = PERIODS.includes(String(pick.period).toLowerCase()) ? String(pick.period).toLowerCase() : null;
  const inPeriod = { today: 'today', yesterday: 'yesterday', week: 'this week', month: 'this month', all: '' };
  const order = Number.isInteger(Number(pick.order)) && Number(pick.order) > 0 ? Number(pick.order) : null;
  const garment = clean(pick.garment).toLowerCase();
  switch (pick.kind) {
    case 'due': return `what is due ${day}?`;
    case 'ready': return 'what is ready?';
    case 'today': return 'how much came in today?';
    case 'money': return period === 'today' || !period ? 'how much came in today?' : `how much money came in ${inPeriod[period] || 'this month'}?`;
    case 'owe': return name ? `how much does ${name} owe?` : 'who owes money?';
    case 'owers': return 'who owes money?';
    case 'late': return 'which orders are late?';
    case 'trials': return `which trials are ${day}?`;
    case 'tailorLoad': return name ? `how much work does ${name} have?` : 'how much work does each tailor have?';
    case 'topCustomers': return `who are the top customers ${period === 'month' ? 'this month' : ''}?`.replace(' ?', '?');
    case 'history': return name ? `show ${name} order history?` : null;
    case 'notPicked': return 'which orders are not picked up?';
    case 'inProgress': return 'which orders are in progress?';
    case 'orderStatus': return order ? `where is order ${order}?` : name ? `where is ${name} order?` : null;
    case 'garmentCount': return garment ? `how many ${garment} ${period && period !== 'all' ? inPeriod[period] : ''}?`.replace(' ?', '?') : null;
    case 'summary': return 'what is pending?';
    default: return null;
  }
}

const picks = new Map(); // the same words asked again skip the model
const PICKS_KEPT = 200;

export async function pickQuestion(text, garments = [], until = counterDeadline()) {
  if (!localAiSet()) return null;
  const key = String(text).trim().toLowerCase();
  if (picks.has(key)) return picks.get(key);
  const prompt = `A tailoring shop owner in India asked a question about the shop, in English, Telugu, Hindi, Tamil or a mix.
Pick which of these questions it is:
${Object.entries(KINDS).map(([k, v]) => `- ${k}: ${v}`).join('\n')}
Reply with JSON only: {"kind": one of the names above, "name": a customer or tailor name as spoken in Latin letters or "", "day": one of ${DAYS.join('/')} or "", "period": one of ${PERIODS.join('/')} or "", "order": an order number or 0, "garment": one of ${garments.join('/')} or ""}

period: "week" for this week, hafta, vaaram, வாரம், వారం; "month" for this month, mahina, nela, maasam, மாதம், నెల; "today" only when they say today.
A question with "how many" and a garment is garmentCount.

Question: ${text}`;
  try {
    const pick = JSON.parse(String(await generate(prompt, { json: true, maxTokens: 80, timeout: 6000, budget: COUNTER_AI_WAIT, until }) ?? ''));
    if (!pick || typeof pick !== 'object' || !Object.hasOwn(KINDS, pick.kind)) return null;
    if (picks.size >= PICKS_KEPT) picks.delete(picks.keys().next().value);
    picks.set(key, pick);
    return pick;
  } catch {
    return null; // a missing, slow or confused model leaves the rules' answer as it was
  }
}
