// VyapariHelp's own dashboard (/admin): who may open it, and for how long.
//
// What it guards: the business's numbers (every shop's counts, the supplies sold, the commission) and the
// approval of partner sellers, which decides who reaches every shop. So:
// - Remote use needs ADMIN_PIN, a passphrase of at least 8 characters. Set but shorter, it is refused at start
//   (a warning is printed) and the dashboard opens only on the server's own computer, as with no ADMIN_PIN.
// - The PIN is asked for once, at sign-in (POST /api/admin/session). What the browser keeps is a random
//   session token in an HttpOnly, SameSite=Strict cookie (vh_admin) that no script on the page can read; the
//   server keeps only its SHA-256, in memory. A session lasts ADMIN_SESSION_HOURS (8) from sign-in, fixed,
//   not extended by use; a restart of the server signs the dashboard out, which is fine.
// - Wrong PINs: 5 from one caller locks that caller for 15 minutes; 30 from anyone in an hour locks all
//   admin sign-in for 15 minutes (guessing spread over many addresses). A session already open keeps working.
//   Each wrong PIN and each lockout is logged with the time and the caller's address, never the PIN.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const fail = (status, code, extra = {}) => Object.assign(new Error(code), { status, code, expose: true, extra });
const sha = (s) => createHash('sha256').update(String(s)).digest();

export const MIN_PIN_LENGTH = 8;
const PIN = String(process.env.ADMIN_PIN ?? '').trim();
// 'on': remote sign-in with ADMIN_PIN; 'off': no ADMIN_PIN; 'weak': ADMIN_PIN too short, so treated as off
export const MODE = !PIN ? 'off' : [...PIN].length < MIN_PIN_LENGTH ? 'weak' : 'on';
if (MODE === 'weak') {
  console.warn(`ADMIN_PIN is shorter than ${MIN_PIN_LENGTH} characters, so remote access to /admin stays OFF (only this computer can open it).`
    + ` Set a passphrase of ${MIN_PIN_LENGTH} or more characters (words and spaces are fine) and restart.`);
}
const WANT = PIN && MODE === 'on' ? sha(PIN) : null;

export const SESSION_SECONDS = Math.max(1, Math.round(Number(process.env.ADMIN_SESSION_SECONDS) || 8 * 3600));
export const LIMITS = { perCaller: 5, all: 30, allWindowMs: 60 * 60 * 1000, lockMs: 15 * 60 * 1000 };

const now = () => Date.now();
const stamp = () => new Date().toISOString();

// ---- sessions: token hash -> { id, expires, ip }
const sessions = new Map();
const MAX_SESSIONS = 50;
function sweep() {
  const t = now();
  for (const [k, s] of sessions) if (s.expires <= t) sessions.delete(k);
  // the oldest go first when there are too many (Map keeps the order they were made in)
  while (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value);
}
export function sessionOf(token) {
  if (!token || typeof token !== 'string' || token.length > 200) return null;
  const key = sha(token).toString('hex');
  const s = sessions.get(key);
  if (!s) return null;
  if (s.expires <= now()) { sessions.delete(key); return null; }
  return s;
}
export function endSession(token) {
  if (token && typeof token === 'string') sessions.delete(sha(token).toString('hex'));
}

// ---- wrong PINs
const perCaller = new Map(); // ip -> { n, until }
let allWrong = []; // times of wrong PINs from anyone, the last hour
let allUntil = 0;
function locked(ip) {
  const t = now();
  if (allUntil > t) return Math.ceil((allUntil - t) / 1000);
  const w = perCaller.get(ip);
  if (w && w.until > t && w.n >= LIMITS.perCaller) return Math.ceil((w.until - t) / 1000);
  return 0;
}
function countWrong(ip) {
  const t = now();
  const w = perCaller.get(ip);
  const n = w && w.until > t ? w.n + 1 : 1;
  perCaller.set(ip, { n, until: t + LIMITS.lockMs });
  if (perCaller.size > 5000) for (const [k, v] of perCaller) if (v.until <= t) perCaller.delete(k);
  console.warn(`[admin] ${stamp()} wrong PIN from ${ip || 'unknown'} (${n} of ${LIMITS.perCaller})`);
  if (n === LIMITS.perCaller) console.warn(`[admin] ${stamp()} sign-in locked for ${ip || 'unknown'} for ${LIMITS.lockMs / 60000} minutes`);
  allWrong = allWrong.filter((x) => x > t - LIMITS.allWindowMs);
  allWrong.push(t);
  if (allWrong.length >= LIMITS.all && allUntil <= t) {
    allUntil = t + LIMITS.lockMs;
    console.warn(`[admin] ${stamp()} ${allWrong.length} wrong PINs in the last hour: all admin sign-in locked for ${LIMITS.lockMs / 60000} minutes (last from ${ip || 'unknown'})`);
  }
}

// Signs in with the PIN: a new session's token (for the cookie) or an error. Never says why beyond right/wrong.
export function signIn(pin, ip = '') {
  if (MODE !== 'on') throw fail(403, MODE === 'weak' ? 'admin_pin_weak' : 'admin_pin_not_set');
  const wait = locked(ip);
  if (wait) {
    console.warn(`[admin] ${stamp()} sign-in refused while locked, from ${ip || 'unknown'}`);
    throw fail(429, 'signin_locked', { seconds: wait });
  }
  // Both sides hashed to the same length first, so the comparison takes the same time whatever was typed
  const given = sha(typeof pin === 'string' ? pin.trim().slice(0, 500) : '');
  if (!timingSafeEqual(given, WANT)) {
    countWrong(ip);
    const after = locked(ip);
    if (after) throw fail(429, 'signin_locked', { seconds: after });
    throw fail(401, 'wrong_pin');
  }
  perCaller.delete(ip);
  sweep();
  const token = randomBytes(32).toString('base64url');
  const s = { id: randomBytes(4).toString('hex'), expires: now() + SESSION_SECONDS * 1000, ip };
  sessions.set(sha(token).toString('hex'), s);
  console.log(`[admin] ${stamp()} signed in from ${ip || 'unknown'} (session ${s.id})`);
  return { token, session: s };
}

// The server's own computer, reached directly (never through a host's proxy, like Render's)
export const isLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket?.remoteAddress ?? '') && !req.headers['x-forwarded-for'];

