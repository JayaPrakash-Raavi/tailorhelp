// Optional local services. Both are off unless their address is set, and the app
// works fully without them: the browser does speech, the rule parser does the rest.
//   WHISPER_URL  a local Whisper speech service (see docker-compose.yml, profile local-speech)
//   OLLAMA_URL   a local Ollama, used only for sentences the rules could not read

const WHISPER_URL = (process.env.WHISPER_URL || '').replace(/\/$/, '');
const OLLAMA_URL = (process.env.OLLAMA_URL || '').replace(/\/$/, '');
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3.2';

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
    return out || null;
  } catch {
    return null; // a missing or slow local model never breaks the counter
  }
}
