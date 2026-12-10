// Reads a photographed price list, so the owner's handwritten paper becomes items on the Price list.
// Gemini is the one model here that can look at a picture, so this is off unless GEMINI_API_KEY is
// set (the same key the dictation refiner may use). The photo is sent to Google to be read; nothing
// else goes with it. Nothing is saved here: the rows come back for the owner to check and tick.
//   GEMINI_MODEL  gemini-3.5-flash-lite by default
//   GEMINI_URL    points the tests at a stand-in server
import { unitOf } from '../public/units.js';
import { take } from './usage.js';
import { LANG_KEYS, LANGS as LANG_INFO } from '../public/i18n.js';

const KEY = (process.env.GEMINI_API_KEY || '').trim();
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const URL_BASE = (process.env.GEMINI_URL || 'https://generativelanguage.googleapis.com').replace(/\/$/, '');

export const pricePhotoSet = () => Boolean(KEY);

const fail = (status, code, message) => Object.assign(new Error(message), { status, code, expose: true });

const LANGS = LANG_KEYS; // every language the app speaks
const NAMED = LANG_KEYS.map((k) => `${k} (${LANG_INFO[k].english})`).join(', ');
const PROMPT = `This photo is a small Indian shop's price list, often handwritten, in any Indian language or English. Prices are rupees.
Return only JSON: {"items":[{"name":"","lang":"","price":0,"unit":"","names":{${LANG_KEYS.map((k) => `"${k}":""`).join(',')}}}]}
For each line that is an item with a price:
- name: the item exactly as written, in its own script, without the price or any unit word
- lang: the language it is written in, one of: ${NAMED}
- price: the number written beside it, in whole rupees
- unit: "" unless the paper prices it by a measure; then one of: kg, litre, metre, dozen, plate, packet, page, bunch, piece, bottle, strip
- names: the item in every one of those languages. Keep the written one exactly as written. Translate the others when a plain everyday word exists; otherwise write how it is pronounced, in that language's own script. "en" must be in Latin letters.
Skip headings, totals, dates and phone numbers. Nothing but the JSON.`;

async function ask(model, image, type) {
  let res;
  try {
    // the key goes in a header, never in the address, where proxies and logs would keep it
    res = await fetch(`${URL_BASE}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': KEY },
      body: JSON.stringify({
        contents: [{ parts: [{ text: PROMPT }, { inline_data: { mime_type: type, data: image.toString('base64') } }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json' },
      }),
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    return { again: true }; // out of reach or slow: worth one more try
  }
  if ([429, 500, 503].includes(res.status)) return { again: true }; // a busy moment, not a refusal
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw fail(502, 'photo_error', `The photo could not be read: ${String(body.error?.message ?? `status ${res.status}`).slice(0, 160)}`);
  }
  const data = await res.json().catch(() => ({}));
  return { text: data.candidates?.[0]?.content?.parts?.[0]?.text ?? '' };
}

// The rows as the model read them, checked: a short name, a whole-rupee price, a unit the app
// actually sells by (or none), and all five names, each falling back to the name as written.
export function cleanRows(parsed) {
  const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : [];
  const str = (v, n = 40) => (['string', 'number'].includes(typeof v) ? String(v) : '').replace(/\s+/g, ' ').trim().slice(0, n);
  return list.slice(0, 60).map((it) => {
    const name = str(it?.name);
    const price = Math.round(Number(it?.price));
    if (!name || !(price > 0) || price > 1000000) return null;
    const unit = unitOf(`x (${str(it?.unit, 12).toLowerCase()})`); // '' for anything the app does not sell by
    const lang = LANGS.includes(it?.lang) ? it.lang : 'en';
    const names = Object.fromEntries(LANGS.map((l) => [l, str(it?.names?.[l]) || name]));
    names[lang] = name; // the written name is kept exactly as written, whatever the model put there
    return { name, lang, price, unit, names };
  }).filter(Boolean);
}

export async function readPriceList(image, type = 'image/jpeg') {
  if (!KEY) throw fail(503, 'photo_not_set', 'Reading a photo needs GEMINI_API_KEY in .env.');
  if (!take()) throw fail(429, 'photo_limit', 'Photos have been read enough for today. Add the items by hand, or try again tomorrow.');
  // A busy moment is tried once more; the small "-lite" model's busy hour falls back to its bigger sibling.
  const models = [MODEL, MODEL, MODEL.endsWith('-lite') ? MODEL.slice(0, -'-lite'.length) : MODEL];
  let out = null;
  for (const model of models) {
    out = await ask(model, image, type);
    if (!out.again) break;
  }
  if (!out || out.again) throw fail(502, 'photo_busy', 'The reader is busy just now. Try again in a minute.');
  let parsed;
  try {
    parsed = JSON.parse(String(out.text).replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    throw fail(502, 'photo_unread', 'That photo could not be read as a price list. Take it from straight above, in good light.');
  }
  return cleanRows(parsed);
}
