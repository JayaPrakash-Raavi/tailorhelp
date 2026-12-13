// One place that rests a cloud service after it fails, for every feature that calls one: speech to text,
// the voice, the Assistant, the dictation clean-up, the price-list photo and the counter's AI readers.
// A service that is down, slow or out of reach is rested for 2 minutes; one that is out of credit or refuses
// the key, for 10. While it rests it is not asked at all: the feature answers at once with what works
// without it (the phone's own speech and voice, the rules' own reading), and /api/health says it is resting,
// so the page does not wait on a dead call first, on every sentence.
//   SERVICE_REST_MS  the short rest (2 minutes); the long one is five times it. Tests set it small.

const SHORT = Math.max(50, Number(process.env.SERVICE_REST_MS) || 2 * 60 * 1000);
const LONG = SHORT * 5;
const resting = new Map(); // service name -> { until, why }

// Why a call failed, in the words the rest of the app uses: 'slow' no answer in time, 'down' unreachable
// or failing (5xx), 'limit' out of credit or rate-limited, 'key' the key refused. null: the request itself
// was wrong (a 4xx about this one request), which says nothing about the service, and rests nothing.
export function whyFailed({ status, error } = {}) {
  if (error) return error.name === 'TimeoutError' || error.name === 'AbortError' || error.code === 'slow' ? 'slow' : 'down';
  if (status === 402 || status === 429) return 'limit';
  if (status === 401 || status === 403) return 'key';
  if (status === 404) return 'limit'; // a retired model will not come back in two minutes either
  if (status >= 500 || status === 408) return 'down';
  return null;
}

// Rests a service for the right while. why: 'slow' | 'down' | 'limit' | 'key' (anything else rests nothing).
// said: the start of the line written to the log ("cloud speech: sarvam_slow"); by default the service and why.
const LABEL = { stt: 'cloud speech', tts: 'Sarvam voice', agent: 'assistant', refiner: 'dictation AI', photo: 'price-list photo' };
const WHY = { slow: 'no reply in time', down: 'down', limit: 'out of credit or retired', key: 'key refused' };
export function rest(name, why, said = `${LABEL[name.split('?')[0]] ?? name}: ${WHY[why]}`) {
  const ms = ['limit', 'key'].includes(why) ? LONG : ['slow', 'down'].includes(why) ? SHORT : 0;
  if (!ms) return 0;
  resting.set(name, { until: Date.now() + ms, why });
  console.warn(`${said}; resting it for ${Math.round(ms / 600) / 100} minutes`);
  return ms;
}

// Whether a service may be asked now
export const awake = (name) => !(resting.get(name)?.until > Date.now());
// Why it is resting and for how many seconds more; null when it is not
export function restingNow(name) {
  const r = resting.get(name);
  if (!r) return null;
  const left = r.until - Date.now();
  if (left <= 0) { resting.delete(name); return null; }
  return { why: r.why, seconds: Math.ceil(left / 1000) };
}
// A service that answered is no longer resting
export const wake = (name) => { resting.delete(name); };
// Every service resting now, by name: { stt: { why, seconds }, ... }
export function restingAll() {
  const out = {};
  for (const name of [...resting.keys()]) { const r = restingNow(name); if (r) out[name] = r; }
  return out;
}

// A JSON body read under the same time limit as the call: a reply whose headers came but whose body stalls
// is a slow service, not an empty answer. Gives {} for a body that is not JSON.
export async function jsonBody(res) {
  try { return await res.json(); } catch (e) {
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError') throw e;
    return {};
  }
}
