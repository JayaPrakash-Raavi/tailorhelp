// Optional cloud speech through Sarvam (https://docs.sarvam.ai), built for Indian languages.
// Off unless SARVAM_API_KEY is set; without it the browser does speech as before.
// The key stays on this server: the browser sends audio here, never to Sarvam directly.
//   SARVAM_API_KEY  the key from the Sarvam dashboard
//   SARVAM_MODEL    saaras:v3 (default) or saaras:v4 (v4 also takes the shop's names as hints)
//   SARVAM_MODE     codemix (default): Indian words in their own script, English words in English

const KEY = process.env.SARVAM_API_KEY || '';
const MODEL = process.env.SARVAM_MODEL || 'saaras:v3';
const MODE = process.env.SARVAM_MODE || 'codemix';
const URL_BASE = (process.env.SARVAM_URL || 'https://api.sarvam.ai').replace(/\/$/, ''); // tests point this at a stand-in

export const sarvamSet = () => Boolean(KEY);

// The screen language picks the spoken language; in English the model detects it, since staff
// using an English screen often still speak Telugu, Hindi or Tamil.
const LANG = { hi: 'hi-IN', te: 'te-IN', ta: 'ta-IN' };

const fail = (status, code, message) => Object.assign(new Error(message), { status, code });

// Audio in, text out. `hints` are words to listen for (customer and service names); only
// saaras:v4 accepts them. Nothing is stored here or asked to be stored there.
export async function transcribeSarvam(audio, contentType, lang, hints = []) {
  if (!KEY) throw fail(503, 'sarvam_not_set', 'Sarvam is not set. Set SARVAM_API_KEY to use it.');
  const type = (contentType || 'audio/webm').split(';')[0];
  const form = new FormData();
  form.append('file', new Blob([audio], { type }), `speech.${type.split('/')[1] || 'webm'}`);
  form.append('model', MODEL);
  form.append('mode', MODE);
  form.append('language_code', LANG[lang] ?? 'unknown');
  if (MODEL.startsWith('saaras:v4')) {
    const terms = [...new Set(hints.map((h) => String(h).trim().slice(0, 64)).filter(Boolean))].slice(0, 50);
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
    throw fail(502, 'sarvam_unreachable', 'Could not reach Sarvam. Check the internet, or switch speech to Browser.');
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const said = body.error?.message || body.detail || `status ${res.status}`;
    if (res.status === 403) throw fail(502, 'sarvam_key', 'Sarvam refused the key. Check SARVAM_API_KEY.');
    if (res.status === 429) throw fail(502, 'sarvam_quota', 'Sarvam credit or rate limit reached. Switch speech to Browser for now.');
    throw fail(502, 'sarvam_error', `Sarvam could not read that: ${String(said).slice(0, 200)}`);
  }
  return String(body.transcript ?? '').trim();
}
