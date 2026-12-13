// Daily limits on the paid cloud services (Sarvam speech, Gemini), so a public link cannot run up the
// bill. Counted per shop, per caller (an internet address) and, if set, for the whole server, per day.
// Running out never breaks anything: a little before a limit the app reports the cloud service as off,
// so the page quietly uses the browser's own speech and the built-in rules instead.
//   AI_SHOP_DAILY    calls a day for one shop (default 500)
//   AI_CALLER_DAILY  calls a day from one address (default 3000: a market's or a hall's Wi-Fi is one address)
//   AI_ALL_DAILY     calls a day for the whole server (default 0: no limit; render.yaml sets 20000, a cap on the
//                    day's bill whatever the number of shops and addresses: each call is one speech clip, one
//                    voice reply or one AI reading)
// A day runs midnight to midnight in India (Asia/Kolkata).
import { AsyncLocalStorage } from 'node:async_hooks';

const num = (v, d) => (Number.isFinite(Number(v)) && String(v ?? '').trim() !== '' ? Math.max(0, Math.floor(Number(v))) : d);
const LIMITS = { shop: num(process.env.AI_SHOP_DAILY, 500), ip: num(process.env.AI_CALLER_DAILY, 3000), all: num(process.env.AI_ALL_DAILY, 0) };
const EARLY = 20; // this many calls before a limit, the service is reported off, so nothing in progress is refused

const caller = new AsyncLocalStorage();
const counts = new Map(); // `${key}|${day}` -> calls

// Everything a request does runs inside this, so a call deep in the code knows whose it is
export const withCaller = (who, fn) => caller.run(who, fn);

// A day is India's day (Asia/Kolkata), whatever the server's own clock is set to: the limits start afresh at
// midnight for the shops, not at 05:30 (midnight UTC)
const IST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
export const dayOf = (ms = Date.now()) => IST.format(new Date(ms));
const day = () => dayOf();
const keysOf = (who) => [['shop', `shop:${who.shop}`], ['ip', `ip:${who.ip}`], ['all', 'all']].filter(([kind]) => LIMITS[kind] > 0);
const used = (key) => counts.get(`${key}|${day()}`) ?? 0;

// One call to a paid service: true (and counted) while every limit allows it, false once one is reached
export function take() {
  const who = caller.getStore();
  if (!who) return true; // not inside a request (a test of one module, a script)
  const keys = keysOf(who);
  if (keys.some(([kind, key]) => used(key) >= LIMITS[kind])) return false;
  for (const [, key] of keys) counts.set(`${key}|${day()}`, used(key) + 1);
  if (counts.size > 20000) { const today = day(); for (const k of counts.keys()) if (!k.endsWith(today)) counts.delete(k); }
  return true;
}

// Whether there is room left for more than a few calls: the page is told the cloud is off before it runs out
export function roomLeft() {
  const who = caller.getStore();
  if (!who) return true;
  return keysOf(who).every(([kind, key]) => used(key) < LIMITS[kind] - Math.min(EARLY, Math.floor(LIMITS[kind] / 10)));
}
