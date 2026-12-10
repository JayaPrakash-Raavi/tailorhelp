import { LANGS } from '../public/i18n.js';
// Optional speech-to-text through Sarvam (docs.sarvam.ai). Off unless SARVAM_API_KEY is set.
// The browser sends audio to this server, which adds the key, so the key never reaches the page.
//   SARVAM_MODEL  saaras:v4 by default; it also takes customer and service names as hints
//   SARVAM_MODE   codemix by default: Indian words in their own script, English words in English

const KEY = process.env.SARVAM_API_KEY || '';
const MODEL = process.env.SARVAM_MODEL || 'saaras:v4';
const MODE = process.env.SARVAM_MODE || 'codemix';
const URL_BASE = (process.env.SARVAM_URL || 'https://api.sarvam.ai').replace(/\/$/, ''); // tests point this at a stand-in

export const sarvamSet = () => Boolean(KEY);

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
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw fail(502, 'sarvam_unreachable', 'Could not reach Sarvam. Check the internet, or switch Listening to the browser.');
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 403) throw fail(502, 'sarvam_key', 'Sarvam refused the key. Check SARVAM_API_KEY in .env.');
    if (res.status === 402 || res.status === 429) throw fail(502, 'sarvam_quota', 'Sarvam credit or rate limit reached. Switch Listening to the browser for now.');
    const said = body.error?.message || body.detail || `status ${res.status}`;
    throw fail(502, 'sarvam_error', `Sarvam could not read that: ${String(said).slice(0, 200)}`);
  }
  return String(body.transcript ?? '').trim();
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

  let res;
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
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    throw fail(502, 'sarvam_unreachable', `Could not reach Sarvam TTS: ${err.message}`);
  }

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw fail(502, 'sarvam_error', body.error?.message || `Status ${res.status}`);
  }

  return body.audios?.[0] || null;
}


