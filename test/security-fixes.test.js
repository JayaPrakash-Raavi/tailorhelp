// What a security review found and what keeps it fixed, each on a real server (ports 3661-3664):
// receipt links that came to show another customer's order (an order's number given out again after an undo,
// sample data cleared, a backup put back), a removed demo shop's number, links and supply orders passed to the
// next shop, disk filled with photos and demo shops, forwarding headers believed from anyone, one shop's
// double-save answer handed to another, pages without a Content-Security-Policy, and connections closed under
// the host's proxy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

const appDir = path.join(import.meta.dirname, '..');

async function start(port, dataDir, extra = {}) {
  const { SINGLE_SHOP, TRUST_PROXY, DEMO_IDLE_MINUTES, DEMO_SHOPS_PER_HOUR, ...env } = process.env;
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: appDir,
    env: { ...env, PORT: String(port), DATA_DIR: dataDir, TZ: 'Asia/Kolkata', WHISPER_URL: '', OLLAMA_URL: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '', ...extra },
  });
  let out = '';
  child.stdout.on('data', (b) => { out += b; });
  child.stderr.on('data', (b) => { out += b; });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${out}`)), 15_000);
    child.stdout.on('data', () => { if (out.includes(`localhost:${port}`)) { clearTimeout(timer); resolve(); } });
    child.on('exit', () => { clearTimeout(timer); reject(new Error(`server exited:\n${out}`)); });
  });
  const stop = () => new Promise((r) => { if (child.exitCode !== null || child.signalCode) r(); else { child.on('exit', r); child.kill(); } });
  const base = `http://127.0.0.1:${port}`;
  // One browser, keeping its cookie; from: the address a proxy would name for it
  const visitor = (from) => {
    let cookie = '';
    const call = async (method, p, body, headers = {}) => {
      const raw = body instanceof Uint8Array;
      const r = await fetch(base + p, {
        method, redirect: 'manual',
        headers: { ...(body !== undefined && !raw ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...(from ? { 'x-forwarded-for': from } : {}), ...headers },
        ...(body !== undefined ? { body: raw ? body : JSON.stringify(body) } : {}),
      });
      const set = r.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const text = await r.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* a page */ }
      return { status: r.status, headers: r.headers, text, json };
    };
    const order = async (text) => {
      const u = await call('POST', '/api/counter/understand', { text, lang: 'en' });
      return call('POST', '/api/counter/save', { draft: u.json.draft });
    };
    return { call, order, get: (p, h) => call('GET', p, undefined, h), cookie: () => cookie };
  };
  return { stop, visitor, base, out: () => out };
}
const customerOn = (page) => page.text.match(/<div class="customer">(.*?)<\/div>/)?.[1];

test('a receipt link never shows another order: not after an undo, sample data cleared, or a backup put back', async () => {
  const app = await start(3661, mkdtempSync(path.join(tmpdir(), 'vyapari-sec-links-')));
  try {
    const a = app.visitor();
    assert.equal((await a.call('POST', '/api/accounts', { phone: '9876511001', pin: '4321', shopName: 'Shop B', business: 'tailor', demo: false })).status, 200);
    const o1 = (await a.order('Ravi 9876543210 2 blouse')).json.orders.at(-1);
    const { token } = (await a.call('POST', `/api/orders/${o1.id}/share-links`, {})).json;
    const nobody = app.visitor();
    assert.equal(customerOn(await nobody.get(`/receipt/${token}`)), 'Ravi');
    // the same link again for the same order
    assert.equal((await a.call('POST', `/api/orders/${o1.id}/share-links`, {})).json.token, token);
    // undone, and the next order taken: it gets a new number, and the old link opens nothing
    const u = await a.call('POST', '/api/counter/understand', { text: 'undo', lang: 'en' });
    assert.equal(u.json.draft.intent, 'undo_order');
    assert.equal((await a.call('POST', '/api/counter/save', { draft: u.json.draft })).status, 200);
    const o2 = (await a.order('Sunita 9123456780 1 blouse')).json.orders.at(-1);
    assert.ok(o2.id > o1.id, `order number ${o2.id} given out again`);
    for (const kind of ['receipt', 'track']) {
      const page = await nobody.get(`/${kind}/${token}`);
      assert.equal(page.status, 404, kind);
      assert.match(page.text, /Link not found/);
      assert.equal(customerOn(page), undefined);
    }

    // A backup put back: links made before it open nothing (the orders are the backup's now)
    const t2 = (await a.call('POST', `/api/orders/${o2.id}/share-links`, {})).json.token;
    assert.equal(customerOn(await nobody.get(`/receipt/${t2}`)), 'Sunita');
    const backup = await a.get('/api/backup');
    assert.equal(backup.status, 200);
    assert.equal((await a.call('PUT', '/api/backup', backup.json)).status, 200);
    assert.equal((await nobody.get(`/receipt/${t2}`)).status, 404);
    // a new link for the restored order works
    const t3 = (await a.call('POST', `/api/orders/${o2.id}/share-links`, {})).json.token;
    assert.notEqual(t3, t2);
    assert.equal(customerOn(await nobody.get(`/receipt/${t3}`)), 'Sunita');

    // Sample data cleared: a sample order's link opens nothing, and the first real order has a new number
    const d = app.visitor();
    await d.call('POST', '/api/accounts', { phone: '9876511002', pin: '4321', shopName: 'Shop C', business: 'tailor', demo: true });
    const sample = (await d.get('/api/state')).json.orders;
    const ts = (await d.call('POST', `/api/orders/${sample[0].id}/share-links`, {})).json.token;
    assert.equal((await nobody.get(`/receipt/${ts}`)).status, 200);
    assert.equal((await d.call('DELETE', '/api/sample-data', {})).status, 200);
    const real = (await d.order('Real Customer 9000000001 2 blouse')).json.orders.at(-1);
    assert.ok(real.id > Math.max(...sample.map((o) => o.id)), 'a sample order\'s number given to a real order');
    assert.equal((await nobody.get(`/receipt/${ts}`)).status, 404);
    // Samples put back (the one time numbers start again): a link to a sample order made before opens nothing
    // afterwards, though an order with that number is there again
    assert.equal((await d.call('PUT', '/api/sample-data', {})).status, 200);
    const again = (await d.get('/api/state')).json.orders[0];
    const ta = (await d.call('POST', `/api/orders/${again.id}/share-links`, {})).json.token;
    assert.equal((await nobody.get(`/receipt/${ta}`)).status, 200);
    assert.equal((await d.call('PUT', '/api/sample-data', {})).status, 200);
    assert.ok((await d.get('/api/state')).json.orders.some((o) => o.id === again.id));
    assert.equal((await nobody.get(`/receipt/${ta}`)).status, 404);

    // The double-save answer is per shop: two shops' cards with the same token both save
    const b = app.visitor();
    await b.call('POST', '/api/accounts', { phone: '9876511003', pin: '4321', shopName: 'Shop NB', business: 'tailor', demo: false });
    const ua = await a.call('POST', '/api/counter/understand', { text: 'Secret Alice 9000000009 2 blouse', lang: 'en' });
    const sa = await a.call('POST', '/api/counter/save', { draft: { ...ua.json.draft, nonce: 'shared-nonce-1' } });
    assert.equal(sa.json.reply.params.name, 'Secret Alice');
    const ub = await b.call('POST', '/api/counter/understand', { text: 'Bob 9000000008 1 blouse', lang: 'en' });
    const sb = await b.call('POST', '/api/counter/save', { draft: { ...ub.json.draft, nonce: 'shared-nonce-1' } });
    assert.equal(sb.json.reply.params.name, 'Bob', 'shop B was given shop A\'s answer');
    assert.equal(sb.json.orders.length, 1);
    assert.ok(!sb.text.includes('Secret Alice'));
    assert.ok(!/TypeError|ReferenceError|server_error/.test(app.out()), app.out());
  } finally { await app.stop(); }
});

test('a removed demo shop leaves nothing behind: its number, links and supply orders never reach the next shop', async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-sec-demo-'));
  let app = await start(3662, dataDir);
  const tokens = [];
  try {
    const demo = app.visitor();
    assert.equal((await demo.call('POST', '/api/demo-shops', { business: 'tailor', shopName: 'Demo' })).status, 200);
    for (const o of (await demo.get('/api/state')).json.orders.slice(0, 3)) tokens.push((await demo.call('POST', `/api/orders/${o.id}/share-links`, {})).json.token);
    const item = (await demo.get('/api/supplies')).json.items[0];
    assert.equal((await demo.call('POST', '/api/supply-orders', { lines: [{ supplyId: item.id, qty: 2 }], pay: 'cod', said: 'demo secret words' })).status, 200);
    assert.equal((await app.visitor().get(`/receipt/${tokens[0]}`)).status, 200);
  } finally { await app.stop(); }
  // Restarted with demos removed after a moment unused: the demo goes at start
  app = await start(3662, dataDir, { DEMO_IDLE_MINUTES: '0.001' });
  try {
    assert.deepEqual(readdirSync(path.join(dataDir, 'shops')), [], 'the demo\'s folder is removed');
    const real = app.visitor();
    assert.equal((await real.call('POST', '/api/accounts', { phone: '9811122233', pin: '5555', shopName: 'Real Shop', business: 'tailor', demo: false })).status, 200);
    await real.order('Victim Person 9000011111 2 blouse');
    assert.deepEqual(readdirSync(path.join(dataDir, 'shops')), ['2'], 'the demo\'s number (1) is not given out again');
    assert.deepEqual((await real.get('/api/supplies')).json.orders, [], 'the real shop sees no demo supply orders');
    for (const t of tokens) {
      const page = await app.visitor().get(`/receipt/${t}`);
      assert.equal(page.status, 404);
      assert.match(page.text, /Link not found/);
      assert.ok(!page.text.includes('Victim'));
    }
    assert.ok(!existsSync(path.join(dataDir, 'shops', '1')), 'a link to a removed shop never makes its folder again');
  } finally { await app.stop(); }
});

test('disk: photos per order and per shop are capped, and so are demo shops from everyone', async () => {
  const app = await start(3663, mkdtempSync(path.join(tmpdir(), 'vyapari-sec-disk-')), { TRUST_PROXY: '1', DEMO_SHOPS_PER_HOUR: '3' });
  try {
    const a = app.visitor('7.7.200.7');
    assert.equal((await a.call('POST', '/api/demo-shops', { business: 'tailor' })).status, 200);
    const [first, second] = (await a.get('/api/state')).json.orders;
    const small = new Uint8Array(1000);
    for (let i = 0; i < 6; i++) assert.equal((await a.call('POST', `/api/orders/${first.id}/photos`, small, { 'content-type': 'image/png' })).status, 200, `photo ${i + 1}`);
    const seventh = await a.call('POST', `/api/orders/${first.id}/photos`, small, { 'content-type': 'image/png' });
    assert.deepEqual([seventh.status, seventh.json.error], [413, 'too_many_photos']);
    // a demo shop holds 10 MB of photos
    const big = new Uint8Array(3.9e6);
    const codes = [];
    for (let i = 0; i < 3; i++) codes.push((await a.call('POST', `/api/orders/${second.id}/photos`, big, { 'content-type': 'image/png' })).status);
    assert.deepEqual(codes, [200, 200, 413]);
    // demo shops from many addresses: 3 an hour here (DEMO_SHOPS_PER_HOUR), whatever the address
    const made = [];
    for (let i = 0; i < 4; i++) made.push((await app.visitor(`7.7.${i}.7`).call('POST', '/api/demo-shops', { business: 'kirana' })).status);
    assert.deepEqual(made, [200, 200, 429, 429]);
  } finally { await app.stop(); }
});

test('forwarding headers are believed only behind a proxy, and then the right one', async () => {
  // On its own: X-Forwarded-For is anyone's to send, so it is ignored (every try here is one caller)
  let app = await start(3664, mkdtempSync(path.join(tmpdir(), 'vyapari-sec-xff-')));
  try {
    const owner = app.visitor();
    await owner.call('POST', '/api/accounts', { phone: '9876522001', pin: '4321', shopName: 'XFF Shop', business: 'tailor', demo: false });
    for (let i = 0; i < 5; i++) assert.equal((await app.visitor(`10.0.0.${i}`).call('POST', '/api/session', { phone: '9876522001', pin: String(1000 + i) })).status, 403);
    assert.equal((await app.visitor('10.0.0.99').call('POST', '/api/session', { phone: '9876522001', pin: '4321' })).status, 429, 'a made-up address got around the lock');
    assert.ok(!app.out().includes('caller address'));
  } finally { await app.stop(); }
  // Behind a proxy: True-Client-IP first, else the left-most X-Forwarded-For (Render appends its own hops)
  app = await start(3664, mkdtempSync(path.join(tmpdir(), 'vyapari-sec-xff2-')), { TRUST_PROXY: '1' });
  try {
    const owner = app.visitor();
    await owner.call('POST', '/api/accounts', { phone: '9876522002', pin: '4321', shopName: 'Proxy Shop', business: 'tailor', demo: false });
    for (let i = 0; i < 5; i++) assert.equal((await app.visitor(`1.1.1.1, 10.0.0.${i}`).call('POST', '/api/session', { phone: '9876522002', pin: String(1000 + i) })).status, 403);
    assert.equal((await app.visitor('1.1.1.1, 10.0.0.99').call('POST', '/api/session', { phone: '9876522002', pin: '4321' })).status, 429, 'the proxy\'s own hop was taken for the caller');
    assert.equal((await app.visitor('9.9.9.9').call('POST', '/api/session', { phone: '9876522002', pin: '4321' }, { 'true-client-ip': '1.1.1.1' })).status, 429, 'True-Client-IP comes first');
    // the owner, from their own address, is not locked out by someone else's wrong PINs
    assert.equal((await app.visitor('2.2.2.2, 10.0.0.99').call('POST', '/api/session', { phone: '9876522002', pin: '4321' })).status, 200);
    assert.match(app.out(), /caller address: taken from (x-forwarded-for \(left-most\)|socket|true-client-ip)[^\n]*first was (\d+\.\d+\.\d+\.0\/24|\(none\))/);
    assert.ok(!/first was \d+\.\d+\.\d+\.[1-9]/.test(app.out()), 'the address is cut to its /24 in the log');
  } finally { await app.stop(); }
});

test('every page runs under a strict Content-Security-Policy; connections outlive the proxy\'s', async () => {
  const app = await start(3661, mkdtempSync(path.join(tmpdir(), 'vyapari-sec-csp-')));
  try {
    const a = app.visitor();
    await a.call('POST', '/api/accounts', { phone: '9876533001', pin: '4321', shopName: 'CSP Shop', business: 'tailor', demo: true });
    const order = (await a.get('/api/state')).json.orders[0];
    const { token } = (await a.call('POST', `/api/orders/${order.id}/share-links`, {})).json;
    const nobody = app.visitor();
    const pages = [[nobody, '/'], [nobody, '/signin'], [nobody, '/businesses'], [nobody, '/suppliers'], [nobody, '/under-the-hood'], [nobody, '/admin'],
      [a, '/'], [a, '/orders'], [nobody, `/receipt/${token}`], [nobody, `/track/${token}`], [nobody, '/receipt/nothing-here'], [nobody, '/no-such-page']];
    for (const [who, p] of pages) {
      const r = await who.get(p, { accept: 'text/html' });
      const csp = r.headers.get('content-security-policy') ?? '';
      assert.match(csp, /script-src 'self'/, `${p} has no CSP`);
      assert.match(csp, /object-src 'none'/, p);
      assert.ok(!/unsafe-inline[^;]*;/.test(csp.split(';').find((d) => d.trim().startsWith('script-src')) + ';'), `${p}: inline scripts allowed`);
      for (const [, body] of r.text.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
        assert.ok(csp.includes(`'sha256-${createHash('sha256').update(body.replace(/\r\n?/g, '\n'), 'utf8').digest('base64')}'`), `${p}: an inline script is not allowed by hash`);
      }
      assert.ok(!/\son[a-z]+="/i.test(r.text.replace(/<script[\s\S]*?<\/script>/g, '')), `${p}: an inline event handler would be blocked`);
    }

    // A connection the proxy keeps open is still open after Node's old 5 s keep-alive
    const answers = await new Promise((resolve, reject) => {
      const s = net.connect(3661, '127.0.0.1');
      let got = '';
      const ask = () => s.write('GET /api/health HTTP/1.1\r\nHost: x\r\nConnection: keep-alive\r\n\r\n');
      s.on('data', (c) => { got += c; if ((got.match(/HTTP\/1\.1 200/g) ?? []).length === 2) { s.end(); resolve(2); } });
      s.on('close', () => resolve((got.match(/HTTP\/1\.1 200/g) ?? []).length));
      s.on('error', reject);
      ask();
      setTimeout(ask, 6500);
    });
    assert.equal(answers, 2, 'the connection was closed under the proxy');
  } finally { await app.stop(); }
});
