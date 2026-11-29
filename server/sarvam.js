// Optional speech-to-text through Sarvam (docs.sarvam.ai). Off unless SARVAM_API_KEY is set.
// The browser sends audio to this server, which adds the key, so the key never reaches the page.
//   SARVAM_MODEL  saaras:v4 by default; it also takes customer and service names as hints
//   SARVAM_MODE   codemix by default: Indian words in their own script, English words in English

const KEY = process.env.SARVAM_API_KEY || '';
const MODEL = process.env.SARVAM_MODEL || 'saaras:v4';
const MODE = process.env.SARVAM_MODE || 'codemix';
const URL_BASE = (process.env.SARVAM_URL || 'https://api.sarvam.ai').replace(/\/$/, ''); // tests point this at a stand-in

export const sarvamSet = () => Boolean(KEY);

// English screen: let Sarvam detect the language, since staff often still speak Telugu, Hindi or Tamil.
const LANG = { hi: 'hi-IN', te: 'te-IN', ta: 'ta-IN' };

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

const TTS_LANG_MAP = {
  te: 'te-IN',
  hi: 'hi-IN',
  ta: 'ta-IN',
  en: 'en-IN',
};

const TTS_SPEAKER_MAP = {
  te: 'kavitha',
  hi: 'simran',
  ta: 'vijay',
  en: 'aditya',
};

export async function synthesizeSarvam(text, lang = 'te') {
  if (!KEY) throw fail(503, 'sarvam_not_set', 'Sarvam is not set up. Add SARVAM_API_KEY to .env.');
  const target_language_code = TTS_LANG_MAP[lang] || 'te-IN';
  const speaker = TTS_SPEAKER_MAP[lang] || 'kavitha';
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

export async function verifyWithSarvam(text, parsed, ctx = {}) {
  if (!KEY) return null;
  const prompt = `You are an Indian tailoring assistant verifying a customer order transcript.
Languages supported: Telugu, Hindi, Tamil, English, and code-mixed.
Spoken transcript:
"${text}"

Parsed initial structure:
${JSON.stringify({
  customerName: parsed.customerName,
  phone: parsed.phone,
  isNewOrder: parsed.isNewOrder,
  items: parsed.items,
  fields: parsed.fields.map((f) => ({
    label: f.label,
    value: f.value,
    unit: f.unit,
    category: f.category,
    subCategory: f.subCategory,
    isNote: Boolean(f.isNote),
  })),
}, null, 2)}

Review the transcript and verify:
1. Customer name without honorifics or case suffixes (e.g. Sriram).
2. Phone digits (10 digits if present).
3. Garment items & counts (e.g. 2 dresses -> qty 2).
4. Categories (e.g. Dress 1, Dress 2, Blouse, Pant, Top).
5. Fields & Style notes:
   - For measurements without a number (e.g. "knee length"), set value to "" and unit to "cm".
   - For qualitative style requests (e.g. "threads like structure"), preserve exact details in value and set isNote: true.
   - Clean demonstrative pronouns and fillers.

Return a JSON object matching this schema:
{
  "customerName": "...",
  "phone": "...",
  "items": [{ "name": "...", "qty": 1, "price": 0 }],
  "fields": [
    { "label": "...", "value": "...", "unit": "cm|in|", "category": "...", "subCategory": "...", "isNote": false }
  ]
}
Reply with JSON ONLY.`;

  try {
    const res = await fetch(`${URL_BASE}/v2/chat/completions`, {
      method: 'POST',
      headers: {
        'api-subscription-key': KEY,
        'Authorization': `Bearer ${KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'sarvam-105b-conversations',
        messages: [
          { role: 'system', content: 'You are an accurate tailoring parser assistant. Output pure JSON.' },
          { role: 'user', content: prompt },
        ],
        temperature: 0.1,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => ({}));
    const rawContent = data.choices?.[0]?.message?.content?.trim() || '';
    const jsonMatch = rawContent.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    return JSON.parse(jsonMatch[0]);
  } catch {
    return null; // Smooth fallback to rule engine
  }
}


