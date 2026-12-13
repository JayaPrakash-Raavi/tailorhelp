import { LANGS } from '../public/i18n.js';
import { rest, awake, wake, whyFailed, jsonBody, restingNow } from './rest.js';
// Optional speech-to-text through Sarvam (docs.sarvam.ai). Off unless SARVAM_API_KEY is set.
// The browser sends audio to this server, which adds the key, so the key never reaches the page.
//   SARVAM_MODEL  saaras:v4 by default; it also takes customer and service names as hints
//   SARVAM_MODE   codemix by default: Indian words in their own script, English words in English

const KEY = process.env.SARVAM_API_KEY || '';
const MODEL = process.env.SARVAM_MODEL || 'saaras:v4';
const MODE = process.env.SARVAM_MODE || 'codemix';
const URL_BASE = (process.env.SARVAM_URL || 'https://api.sarvam.ai').replace(/\/$/, ''); // tests point this at a stand-in
// How long one sentence may take to come back. Sarvam answers in a second or two; a hung request is given
// up on so the sentence can go to Whisper or the phone's own speech instead of spinning (server/index.js).
const STT_TIMEOUT = Math.max(200, Number(process.env.SARVAM_STT_TIMEOUT_MS) || 12000);
// The voice is only worth waiting for briefly: past this the phone's own voice says the words instead.
const TTS_TIMEOUT = Math.max(200, Number(process.env.SARVAM_TTS_TIMEOUT_MS) || 6000);

export const sarvamSet = () => Boolean(KEY);
const TTS = `tts${new URL(import.meta.url).search}`; // (a test's fresh copy of this file rests on its own)
// The voice resting after a failure, and for how long: { why, seconds }, or null
export const ttsResting = () => restingNow(TTS);

// A locked language is passed straight through, so Telugu is heard as Telugu. "auto" (and anything unknown)
// is left to Sarvam to detect, which is what "Any language" sends.
const LANG = Object.fromEntries(Object.entries(LANGS).map(([k, v]) => [k, v.sarvam]));

const fail = (status, code, message) => Object.assign(new Error(message), { status, code, expose: true });

export async function transcribeSarvam(audio, contentType, lang, hints = []) {
  if (!KEY) throw fail(503, 'sarvam_not_set', 'Sarvam is not set up. Add SARVAM_API_KEY to .env.');
  const type = (contentType || 'audio/webm').split(';')[0];
  const form = new FormData();
  form.append('file', new Blob([audio], { type }), `speech.${type.split('/')[1] || 'webm'}`);
  form.append('model', MODEL);
  form.append('mode', MODE);
  form.append('language_code', LANG[lang] ?? 'unknown');
  if (MODEL.startsWith('saaras:v4')) {
    const terms = [...new Set(hints.map((h) => String(h).trim().slice(0, 64)).filter(Boolean))].slice(0, 50); // Sarvam's limits
    if (terms.length) form.append('keyterms', JSON.stringify(terms));
  }
  let res;
  try {
    res = await fetch(`${URL_BASE}/speech-to-text`, {
      method: 'POST',
      headers: { 'api-subscription-key': KEY },
      body: form,
      signal: AbortSignal.timeout(STT_TIMEOUT),
    });
  } catch (e) {
    if (e?.name === 'TimeoutError') throw fail(502, 'sarvam_slow', `Sarvam did not answer within ${STT_TIMEOUT / 1000} seconds.`);
    throw fail(502, 'sarvam_unreachable', 'Could not reach Sarvam. Check the internet, or switch Listening to the browser.');
  }
  let body;
  // Headers in time and then a body that stalls is the same slow service, not "no words"
  try { body = await jsonBody(res); } catch { throw fail(502, 'sarvam_slow', `Sarvam did not answer within ${STT_TIMEOUT / 1000} seconds.`); }
  if (!res.ok) {
    if (res.status === 403) throw fail(502, 'sarvam_key', 'Sarvam refused the key. Check SARVAM_API_KEY in .env.');
    if (res.status === 402 || res.status === 429) throw fail(502, 'sarvam_quota', 'Sarvam credit or rate limit reached. Switch Listening to the browser for now.');
    const said = body.error?.message || body.detail || `status ${res.status}`;
    throw Object.assign(fail(502, 'sarvam_error', `Sarvam could not read that: ${String(said).slice(0, 200)}`), { upstream: res.status });
  }
  // Audio with a voice in it (the page sends nothing else) that comes back with no words at all is a miss,
  // not a silence. (Words that are only Sarvam's noise, cut below, are a silence: '' is returned.)
  if (!String(body.transcript ?? '').trim()) throw fail(502, 'sarvam_empty', 'Sarvam sent back no words.');
  return cleanTranscript(body.transcript, lang);
}

// Sarvam fills the silence and room noise after a sentence with invented words, often in another script
// altogether ("પેશી" and "आप हो" after a Telugu order), and "Sorry", "Thank you" or "Next" at the edges.
// Once the writing switches to a second Indian script, the rest is noise and is cut there. English words
// stay: a Telugu order is said with English in it. A one-word reply ("haan", "ok") is kept whole.
const SCRIPTS = Object.entries(LANGS).filter(([k]) => k !== 'en').map(([k, v]) => [k, new RegExp(v.script)]);
const scriptOf = (word) => SCRIPTS.find(([, re]) => re.test(word))?.[0] ?? null;
const sameScript = (a, b) => a === b || (['hi', 'mr'].includes(a) && ['hi', 'mr'].includes(b)); // one script, two languages
// Words Sarvam makes up out of silence: never said at a counter, dropped even when they are all there is
const NOISE = new Set(['sorry', 'apologies', 'apology', 'thank you', 'thanks', 'thankyou', 'next', 'hmm', 'um', 'uh', 'bye', 'goodbye',
  'धन्यवाद', 'ధన్యవాదాలు', 'நன்றி', 'ಧನ್ಯವಾದ']);
// A yes said in passing at the edge of a sentence; kept when it is the whole reply
const REPLY = new Set(['ok', 'okay', 'haan', 'हाँ', 'हां', 'ठीक है', 'సరే', 'சரி', 'ಸರಿ']);
const bare = (w) => w.toLowerCase().replace(/^[.,!?।;:'"-]+|[.,!?।;:'"-]+$/g, '');
export function cleanTranscript(text, lang) {
  let words = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  const locked = Boolean(LANGS[lang]?.script) && lang !== 'en';
  const own = locked ? lang : words.map(scriptOf).find(Boolean);
  const cut = own ? words.findIndex((w) => { const s = scriptOf(w); return s && !sameScript(s, own); }) : -1;
  if (cut === 0 && locked) return ''; // Telugu was asked for and only another script came back: nothing real was said
  if (cut > 0) {
    words = words.slice(0, cut);
    // what was left dangling right before the switch ("ta,") is the start of the same noise
    while (words.length > 1 && /^[a-z]{1,2}[.,;:!?]*$/i.test(words.at(-1))) words.pop();
  }
  const inSet = (set, i, n) => i >= 0 && i + n <= words.length && set.has(words.slice(i, i + n).map(bare).join(' '));
  for (let again = true; again && words.length;) {
    again = false;
    for (const n of [2, 1]) {
      if (inSet(NOISE, 0, n)) { words = words.slice(n); again = true; }
      if (inSet(NOISE, words.length - n, n)) { words = words.slice(0, -n); again = true; }
      if (words.length > n && inSet(REPLY, 0, n)) { words = words.slice(n); again = true; }
      if (words.length > n && inSet(REPLY, words.length - n, n)) { words = words.slice(0, -n); again = true; }
    }
  }
  return words.join(' ').replace(/[\s,;:-]+$/, '').trim();
}

const TTS_LANG_MAP = LANG; // the same codes, every language the app speaks

// One clear woman's voice per language (bulbul:v3 speakers). SARVAM_VOICE sets the same one for all.
const TTS_SPEAKER_MAP = {
  te: 'kavitha',
  hi: 'simran',
  ta: 'shruti',
  kn: 'kavya',
  en: 'priya',
  // the newer languages: Sarvam's voices speak every one of its languages
  bn: 'shreya', mr: 'roopa', gu: 'ishita', ml: 'kavitha', pa: 'simran', or: 'priya',
};
const VOICE = (process.env.SARVAM_VOICE || '').trim().toLowerCase();
// How fast the voice speaks: 1 is the voice's own pace. A little quicker suits a busy counter.
const PACE = Math.min(2, Math.max(0.5, Number(process.env.SARVAM_PACE) || 1.2));

export async function synthesizeSarvam(text, lang = 'te') {
  if (!KEY) throw fail(503, 'sarvam_not_set', 'Sarvam is not set up. Add SARVAM_API_KEY to .env.');
  const target_language_code = TTS_LANG_MAP[lang] || 'te-IN';
  const speaker = VOICE || TTS_SPEAKER_MAP[lang] || 'kavitha';
  const cleanText = String(text ?? '').trim().slice(0, 500);
  if (!cleanText) return null;

  // Resting after a failure: the phone's own voice says it at once, instead of after another wait
  if (!awake(TTS)) throw fail(503, 'tts_resting', 'Sarvam voice is resting after a failure.');
  let res, body;
  try {
    res = await fetch(`${URL_BASE}/text-to-speech`, {
      method: 'POST',
      headers: {
        'api-subscription-key': KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        inputs: [cleanText],
        target_language_code,
        speaker,
        pace: PACE,
        model: 'bulbul:v3',
      }),
      signal: AbortSignal.timeout(TTS_TIMEOUT),
    });
    body = await jsonBody(res);
  } catch (err) {
    rest(TTS, whyFailed({ error: err }));
    throw fail(502, 'sarvam_unreachable', `Could not reach Sarvam TTS: ${err.message}`);
  }
  if (!res.ok) {
    rest(TTS, whyFailed({ status: res.status }));
    throw fail(502, 'sarvam_error', body.error?.message || `Status ${res.status}`);
  }
  wake(TTS);
  return body.audios?.[0] || null;
}


