// Optional local services. Both are off unless their address is set, and the app
// works fully without them: the browser does speech, the rule parser does the rest.
//   WHISPER_URL  a local Whisper speech service (see docker-compose.yml, profile local-speech)
//   OLLAMA_URL   a local Ollama, used only for sentences and questions the rules could not read

const WHISPER_URL = (process.env.WHISPER_URL || '').replace(/\/$/, '');
const OLLAMA_URL = (process.env.OLLAMA_URL || '').replace(/\/$/, '');
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'qwen2.5:3b';

export const localSpeechSet = () => Boolean(WHISPER_URL);
export const localAiSet = () => Boolean(OLLAMA_URL);

const WHISPER_LANG = { en: 'en', hi: 'hi', te: 'te', ta: 'ta' };

const fail = (status, code, message) => Object.assign(new Error(message), { status, code, expose: true });

// Audio from the browser's recorder in, text out. Nothing is stored.
export async function transcribe(audio, contentType, lang) {
  if (!WHISPER_URL) throw fail(503, 'local_speech_not_set', 'Local speech is not set. Set WHISPER_URL to use it.');
  const form = new FormData();
  form.append('audio_file', new Blob([audio], { type: contentType || 'audio/webm' }), 'speech.webm');
  const params = new URLSearchParams({ task: 'transcribe', output: 'json', encode: 'true' });
  if (WHISPER_LANG[lang]) params.set('language', WHISPER_LANG[lang]);
  let res;
  try {
    res = await fetch(`${WHISPER_URL}/asr?${params}`, { method: 'POST', body: form, signal: AbortSignal.timeout(60000) });
  } catch {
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
export async function rephrase(text, items = []) {
  if (!OLLAMA_URL) return null;
  const prompt = `You help a tailoring shop counter in India. Staff speak in any Indian language, often mixed with English.
Rewrite the sentence below as ONE short English command in one of these forms, keeping names as spoken but in Latin letters:
- "<name> <quantity> <item> ready <day> advance <amount>"   (items: ${items.join(', ')})
- "<name> <garment> chest <n> waist <n> length <n> shoulder <n> sleeve <n> neck <n> hip <n> thigh <n> knee <n> bottom <n>" (only the ones said)
- "<name> paid <amount> <cash|upi|card>"
- "<name> order is <cutting|stitching|ready|delivered>"
- "what is due <day>?" / "how much does <name> owe?" / "what is ready?" / "how much came in today?"
If the sentence is not about the shop's orders, money or customers, reply NONE.
Reply with the command only.

Sentence: ${text}`;
  try {
    const res = await fetch(`${OLLAMA_URL}/api/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: OLLAMA_MODEL, prompt, stream: false, options: { temperature: 0 } }),
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) return null;
    const out = String((await res.json()).response ?? '').trim().split('\n')[0].replace(/^["']|["']$/g, '');
    return out && !/^none\b/i.test(out) ? out : null;
  } catch {
    return null; // a missing or slow local model never breaks the counter
  }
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

export async function pickQuestion(text, garments = []) {
  if (!OLLAMA_URL) return null;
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
    const res = await fetch(`${OLLAMA_URL}/api/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: OLLAMA_MODEL, prompt, stream: false, format: 'json', options: { temperature: 0, num_predict: 80 } }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    const pick = JSON.parse(String((await res.json()).response ?? ''));
    if (!pick || typeof pick !== 'object' || !Object.hasOwn(KINDS, pick.kind)) return null;
    if (picks.size >= PICKS_KEPT) picks.delete(picks.keys().next().value);
    picks.set(key, pick);
    return pick;
  } catch {
    return null; // a missing, slow or confused model leaves the rules' answer as it was
  }
}
