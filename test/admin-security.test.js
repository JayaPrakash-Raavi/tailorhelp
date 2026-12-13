// VyapariHelp's dashboard (/admin) is opened by a sign-in, not by a PIN sent with every request: the
// passphrase is asked once, the browser keeps only an HttpOnly, SameSite=Strict session cookie, and the
// session ends on sign-out or after its time. Wrong passphrases lock the caller, and many from anywhere lock
// all sign-in. A short ADMIN_PIN turns remote access off. Changes are refused from other sites.
// The passphrase never comes back in any answer, and never reaches the server's log.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

const PASS = 'test admin passphrase 7'; // made up for the test
const WEAK = 'abc1234'; // 7 characters: too short
const seen = []; // every answer's headers and body, to check the passphrase is in none of them

async function server(port, extra) {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-admin-'));
  const { SINGLE_SHOP, ...env } = process.env;
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: path.join(import.meta.dirname, '..'),
    env: { ...env, PORT: String(port), DATA_DIR: dataDir, TZ: 'Asia/Kolkata', OLLAMA_URL: '', WHISPER_URL: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '', ADMIN_SESSION_SECONDS: '', TRUST_PROXY: '1', ...extra },
  });
  const log = { text: '' };
  child.stdout.on('data', (b) => { log.text += b; });
  child.stderr.on('data', (b) => { log.text += b; });
  for (let i = 0; i < 100 && !log.text.includes('running on'); i++) await new Promise((r) => setTimeout(r, 100));
  const B = `http://localhost:${port}`;
  // A request as a browser (its own cookie) behind a proxy naming the caller, or straight from this computer
  const client = (from = '', base = {}) => {
    let cookie = '';
    const ask = async (method, p, body, headers = {}) => {
      const r = await fetch(B + p, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...(from ? { 'x-forwarded-for': from } : {}), ...base, ...headers },
        body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined });
      const set = r.headers.get('set-cookie');
      if (set?.startsWith('vh_admin=')) cookie = /Max-Age=0\b/.test(set) ? '' : set.split(';')[0];
      const text = await r.text();
      seen.push(JSON.stringify([...r.headers]) + text);
      let json = {}; try { json = JSON.parse(text); } catch { /* a page */ }
      return { status: r.status, json, text, headers: r.headers, set };
    };
    ask.cookie = () => cookie;
    ask.setCookie = (c) => { cookie = c; };
    return ask;
  };
  return { child, log, client, stop: async () => { child.kill(); await new Promise((done) => (child.exitCode !== null ? done() : child.once('exit', done))); rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } };
}

test('the dashboard: sign-in, session cookie, lockouts, sign-out, and no other site', async () => {
  const s = await server(3641, { ADMIN_PIN: PASS });
  try {
    // The page: never cached, never indexed, and only its own scripts may run
    const page = await s.client('1.2.3.4')('GET', '/admin');
    assert.equal(page.status, 200);
    assert.equal(page.headers.get('cache-control'), 'no-store');
    assert.match(page.headers.get('x-robots-tag'), /noindex/);
    const csp = page.headers.get('content-security-policy');
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/);
    const inline = [...page.text.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    assert.ok(inline.length >= 2, 'the theme script and the import map');
    for (const js of inline) assert.ok(csp.includes(`'sha256-${createHash('sha256').update(js).digest('base64')}'`), 'each inline script is allowed by its hash');
    assert.ok(!/x-admin-pin|sessionStorage\.setItem/.test(page.text));

    // Nothing without a session, and the PIN as a header opens nothing either
    const nobody = s.client('1.2.3.4');
    for (const [m, p, b] of [['GET', '/api/admin/stats'], ['GET', '/api/admin/sellers?status=pending'], ['PATCH', '/api/admin/sellers/1', { status: 'rejected' }]]) {
      assert.equal((await nobody(m, p, b)).status, 401, `${m} ${p}`);
      assert.equal((await nobody(m, p, b, { 'x-admin-pin': PASS })).status, 401, `${m} ${p} with the header`);
    }
    // Not even from this computer, once ADMIN_PIN is set
    assert.equal((await s.client()('GET', '/api/admin/stats')).status, 401);
    assert.deepEqual((await nobody('GET', '/api/admin/session')).json, { signedIn: false, local: false, remote: true, reason: null, expiresAt: null });
    // A made-up cookie is nobody
    nobody.setCookie('vh_admin=' + 'x'.repeat(43));
    assert.equal((await nobody('GET', '/api/admin/stats')).status, 401);

    // Wrong passphrases: 4 are refused, the 5th locks this caller for 15 minutes, even with the right one
    const guesser = s.client('10.9.0.1');
    for (let i = 1; i <= 4; i++) {
      const r = await guesser('POST', '/api/admin/session', { pin: `wrong guess ${i}` });
      assert.deepEqual([r.status, r.json.error, r.set ?? null], [401, 'wrong_pin', null]);
    }
    let r = await guesser('POST', '/api/admin/session', { pin: 'wrong guess 5' });
    assert.equal(r.status, 429);
    assert.equal(r.json.error, 'signin_locked');
    assert.ok(r.json.seconds > 890 && r.json.seconds <= 900, String(r.json.seconds));
    r = await guesser('POST', '/api/admin/session', { pin: PASS });
    assert.deepEqual([r.status, r.json.error, r.set ?? null], [429, 'signin_locked', null]);
    assert.match(s.log.text, /\[admin\] \S+ wrong PIN from 10\.9\.0\.1/);
    assert.match(s.log.text, /sign-in locked for 10\.9\.0\.1 for 15 minutes/);

    // Signing in on another caller: an HttpOnly, SameSite=Strict cookie, for the dashboard's requests only,
    // Secure when the visit came over https
    const me = s.client('10.9.0.2', { 'x-forwarded-proto': 'https', 'sec-fetch-site': 'same-origin' });
    r = await me('POST', '/api/admin/session', { pin: PASS });
    assert.equal(r.status, 200);
    assert.equal(r.json.signedIn, true);
    const parts = r.set.split(';').map((x) => x.trim());
    assert.match(parts[0], /^vh_admin=[A-Za-z0-9_-]{43}$/);
    for (const want of ['HttpOnly', 'SameSite=Strict', 'Secure', 'Path=/api/admin', 'Max-Age=28800']) assert.ok(parts.includes(want), `${want} in ${parts.slice(1).join('; ')}`);
    const plain = s.client('10.9.0.3');
    r = await plain('POST', '/api/admin/session', { pin: `  ${PASS} ` }); // spaces around it, as pasted, are fine
    assert.equal(r.status, 200);
    assert.ok(!/Secure/.test(r.set) && /HttpOnly/.test(r.set) && /SameSite=Strict/.test(r.set), 'no Secure over plain http (this computer)');

    // The session opens the numbers and the sellers
    assert.equal((await me('GET', '/api/admin/stats')).status, 200);
    r = await me('GET', '/api/admin/sellers?status=approved');
    assert.ok(r.status === 200 && r.json.sellers.length > 0);
    const s1 = await me('GET', '/api/admin/session');
    assert.ok(s1.json.signedIn && !s1.json.local && s1.json.expiresAt > Date.now() + 7.9 * 3600e3 && s1.json.expiresAt <= Date.now() + 8 * 3600e3);

    // Changes: never from another site (or a sister site), only as JSON
    const target = r.json.sellers[0];
    assert.equal((await me('PATCH', `/api/admin/sellers/${target.id}`, { status: 'rejected' }, { 'sec-fetch-site': 'cross-site' })).status, 403);
    assert.equal((await me('PATCH', `/api/admin/sellers/${target.id}`, { status: 'rejected' }, { 'sec-fetch-site': 'same-site' })).status, 403);
    assert.equal((await me('PATCH', `/api/admin/sellers/${target.id}`, 'status=rejected', { 'content-type': 'application/x-www-form-urlencoded' })).status, 415);
    assert.equal((await me('PATCH', `/api/admin/sellers/${target.id}`, 'status=rejected', { 'content-type': 'text/plain' })).status, 415);
    assert.equal((await s.client('10.9.0.4')('POST', '/api/admin/session', { pin: PASS }, { 'sec-fetch-site': 'cross-site' })).status, 403);
    assert.equal((await s.client('10.9.0.4')('POST', '/api/admin/session', { pin: PASS }, { 'sec-fetch-site': 'same-site' })).status, 403);
    assert.equal((await me('GET', '/api/admin/sellers?status=approved')).json.sellers.find((x) => x.id === target.id).status, 'approved', 'nothing changed');
    // From its own page it works, and who decided is kept with the time
    r = await me('PATCH', `/api/admin/sellers/${target.id}`, { status: 'rejected' });
    assert.equal(r.status, 200);
    const decided = (await me('GET', '/api/admin/sellers?status=rejected')).json.sellers.find((x) => x.id === target.id);
    assert.ok(decided.decidedAt > Date.now() - 60000 && /^admin \(session [0-9a-f]{8}\)$/.test(decided.decidedBy), decided.decidedBy);
    assert.match(s.log.text, new RegExp(`seller ${target.id} rejected by admin \\(session [0-9a-f]{8}\\) from 10\\.9\\.0\\.2`));
    assert.equal((await me('PATCH', `/api/admin/sellers/${target.id}`, { status: 'approved' })).status, 200);

    // Signing out ends the session on the server: the old cookie opens nothing
    const old = me.cookie();
    r = await me('DELETE', '/api/admin/session', {});
    assert.equal(r.status, 200);
    assert.match(r.set, /^vh_admin=; Path=\/api\/admin; HttpOnly; SameSite=Strict; Max-Age=0/);
    assert.equal((await me('GET', '/api/admin/stats')).status, 401);
    me.setCookie(old);
    assert.equal((await me('GET', '/api/admin/stats')).status, 401, 'a signed-out token is dead');
    assert.equal((await plain('GET', '/api/admin/stats')).status, 200, 'another session is untouched');

    // Guessing spread over many addresses: 30 wrong in an hour from anyone locks all sign-in for 15 minutes
    // (5 so far, from 10.9.0.1). A session already open keeps working.
    let n = 5;
    let lockedAt = 0;
    for (let i = 1; i <= 40 && !lockedAt; i++) {
      r = await s.client(`10.7.0.${i}`)('POST', '/api/admin/session', { pin: `spread guess ${i}` });
      n += 1;
      if (r.status === 429) lockedAt = n;
      else assert.equal(r.status, 401);
    }
    assert.equal(lockedAt, 30);
    r = await s.client('10.6.0.1')('POST', '/api/admin/session', { pin: PASS });
    assert.equal(r.status, 429, 'a fresh address with the right passphrase waits too');
    assert.ok(r.json.seconds > 890 && r.json.seconds <= 900);
    assert.match(s.log.text, /all admin sign-in locked for 15 minutes/);
    assert.equal((await plain('GET', '/api/admin/stats')).status, 200);

    // The passphrase is in no answer, and not in the log
    for (const text of seen) assert.ok(!text.includes(PASS), 'the passphrase never comes back');
    assert.ok(!s.log.text.includes(PASS) && !/wrong guess|spread guess/.test(s.log.text), 'no tried passphrase is logged');
  } finally { await s.stop(); }
});

test('a session ends after its time', async () => {
  const s = await server(3642, { ADMIN_PIN: PASS, ADMIN_SESSION_SECONDS: '1' });
  try {
    const me = s.client('10.5.0.1');
    const r = await me('POST', '/api/admin/session', { pin: PASS });
    assert.match(r.set, /Max-Age=1\b/);
    assert.equal((await me('GET', '/api/admin/stats')).status, 200);
    await new Promise((done) => setTimeout(done, 1300));
    assert.equal((await me('GET', '/api/admin/stats')).status, 401);
    assert.equal((await me('GET', '/api/admin/session')).json.signedIn, false);
  } finally { await s.stop(); }
});

test('a short ADMIN_PIN turns remote access off; this computer still opens it', async () => {
  const s = await server(3643, { ADMIN_PIN: WEAK });
  try {
    assert.match(s.log.text, /ADMIN_PIN is shorter than 8 characters, so remote access to \/admin stays OFF/);
    assert.ok(!s.log.text.includes(WEAK));
    const far = s.client('10.4.0.1');
    let r = await far('POST', '/api/admin/session', { pin: WEAK });
    assert.deepEqual([r.status, r.json.error, r.set ?? null], [403, 'admin_pin_weak', null]);
    assert.deepEqual([(await far('GET', '/api/admin/stats')).status, (await far('GET', '/api/admin/stats')).json.error], [403, 'admin_pin_weak']);
    assert.deepEqual((await far('GET', '/api/admin/session')).json, { signedIn: false, local: false, remote: false, reason: 'admin_pin_weak', expiresAt: null });
    // On the server's own computer (no proxy in between) it opens, with nothing to sign in to
    const here = s.client();
    r = await here('GET', '/api/admin/session');
    assert.deepEqual([r.json.signedIn, r.json.local], [true, true]);
    assert.equal((await here('GET', '/api/admin/stats')).status, 200);
    r = await here('PATCH', '/api/admin/sellers/1', { status: 'approved' });
    assert.equal(r.status, 200);
    assert.equal((await here('GET', '/api/admin/sellers?status=approved')).json.sellers.find((x) => x.id === 1).decidedBy, 'admin (this computer)');
    assert.equal((await here('PATCH', '/api/admin/sellers/1', { status: 'approved' }, { 'sec-fetch-site': 'cross-site' })).status, 403);
    for (const text of seen) assert.ok(!text.includes(WEAK));
  } finally { await s.stop(); }
});
