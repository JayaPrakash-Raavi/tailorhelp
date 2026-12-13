// Wrong PINs, for shop owners and partner sellers: a stranger cannot keep an owner out of their own shop, guessing
// spread over many addresses is still capped per number, later tries never stretch a lock, and an unknown number
// takes as long to answer as a wrong PIN. Also: the paid services' day is India's day. Runs the modules in this
// process (on a data folder of its own), with the clock under the test's control.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'vyapari-signin-'));
const accounts = await import('../server/accounts.js');
const market = await import('../server/market.js');
const { dayOf } = await import('../server/usage.js');

const MIN = 60 * 1000;
const code = (fn) => { try { fn(); return 200; } catch (e) { return e.status; } };

test('an owner: 5 wrong PINs lock only the address they came from; 20 from anywhere lock the number for the hour, never longer', () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-01T10:00:00Z') });
  try {
    const phone = '9876543001';
    accounts.signUp({ phone, pin: '4321', shopName: 'Lock Shop', business: 'tailor', demo: false }, 'owner-home');
    // A stranger tries 5 wrong PINs from 5 addresses, then 5 more from one: only that one address is locked
    for (let i = 0; i < 5; i++) assert.equal(code(() => accounts.signIn({ phone, pin: String(1000 + i) }, `10.0.0.${i}`)), 403);
    assert.equal(code(() => accounts.signIn({ phone, pin: '4321' }, '10.9.9.9')), 200, 'the owner is not locked out by a stranger');
    for (let i = 0; i < 5; i++) code(() => accounts.signIn({ phone, pin: String(2000 + i) }, '6.6.6.6'));
    assert.equal(code(() => accounts.signIn({ phone, pin: '4321' }, '6.6.6.6')), 429, 'the guessing address is locked');
    assert.equal(code(() => accounts.signIn({ phone, pin: '4321' }, 'owner-home')), 200, 'the owner, elsewhere, still signs in');

    // Spread over many addresses: 20 wrong in the hour lock the number everywhere...
    const phone2 = '9876543002';
    accounts.signUp({ phone: phone2, pin: '4321', shopName: 'Spread Shop', business: 'tailor', demo: false }, 'x');
    for (let i = 0; i < 20; i++) assert.equal(code(() => accounts.signIn({ phone: phone2, pin: String(3000 + i) }, `20.0.${i}.1`)), 403, `try ${i}`);
    assert.equal(code(() => accounts.signIn({ phone: phone2, pin: String(3999) }, '20.1.0.1')), 429);
    assert.equal(code(() => accounts.signIn({ phone: phone2, pin: '4321' }, '20.2.0.1')), 429, 'distributed guessing is capped');
    // ...tries in the 59th minute do not stretch it...
    mock.timers.tick(59 * MIN);
    for (let i = 0; i < 5; i++) assert.equal(code(() => accounts.signIn({ phone: phone2, pin: String(4000 + i) }, `30.0.${i}.1`)), 429);
    // ...so an hour after the first wrong try the number opens again
    mock.timers.tick(2 * MIN);
    assert.equal(code(() => accounts.signIn({ phone: phone2, pin: '4321' }, '20.3.0.1')), 200, 'the lock ends on time, however much was tried');
  } finally { mock.timers.reset(); }
});

test('a seller: 20 wrong PINs from anywhere cap the number for an hour, not stretched; one address gets 5', () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-01T10:00:00Z') });
  try {
    const phone = '9000000102'; // a demo seller (PIN 1234)
    assert.equal(code(() => market.sellerSignIn({ phone, pin: '1234' }, '1.1.1.1')), 200);
    for (let i = 0; i < 5; i++) code(() => market.sellerSignIn({ phone, pin: String(5000 + i) }, '7.7.7.7'));
    assert.equal(code(() => market.sellerSignIn({ phone, pin: '1234' }, '7.7.7.7')), 429);
    assert.equal(code(() => market.sellerSignIn({ phone, pin: '1234' }, '1.1.1.2')), 200, 'one address locks only itself');
    for (let i = 0; i < 15; i++) assert.equal(code(() => market.sellerSignIn({ phone, pin: String(6000 + i) }, `9.9.${i}.1`)), 403, `try ${i}`);
    assert.equal(code(() => market.sellerSignIn({ phone, pin: '1234' }, '9.9.200.1')), 429, 'guessing from many addresses is capped per number');
    mock.timers.tick(59 * MIN);
    assert.equal(code(() => market.sellerSignIn({ phone, pin: '1111' }, '9.9.201.1')), 429);
    mock.timers.tick(2 * MIN);
    assert.equal(code(() => market.sellerSignIn({ phone, pin: '1234' }, '9.9.202.1')), 200);
  } finally { mock.timers.reset(); }
});

test('an unknown number takes as long to answer as a wrong PIN, for owners and sellers', () => {
  accounts.signUp({ phone: '9876543003', pin: '4321', shopName: 'Timing Shop', business: 'tailor', demo: false }, 't');
  const median = (fn) => {
    const times = [];
    for (let i = 0; i < 7; i++) { const t = performance.now(); try { fn(i); } catch { /* wrong */ } times.push(performance.now() - t); }
    return times.sort((a, b) => a - b)[3];
  };
  const ownerKnown = median((i) => accounts.signIn({ phone: '9876543003', pin: '1111' }, `t-k-${i}`));
  const ownerUnknown = median((i) => accounts.signIn({ phone: `98765440${10 + i}`, pin: '1111' }, `t-u-${i}`));
  assert.ok(ownerUnknown > ownerKnown * 0.5, `owner: unknown ${ownerUnknown.toFixed(1)} ms vs known ${ownerKnown.toFixed(1)} ms`);
  const sellerKnown = median((i) => market.sellerSignIn({ phone: '9000000103', pin: '1111' }, `s-k-${i}`));
  const sellerUnknown = median((i) => market.sellerSignIn({ phone: `90000009${10 + i}`, pin: '1111' }, `s-u-${i}`));
  assert.ok(sellerUnknown > sellerKnown * 0.5, `seller: unknown ${sellerUnknown.toFixed(1)} ms vs known ${sellerKnown.toFixed(1)} ms`);
});

test('the paid services\' day is India\'s day: it turns at midnight IST, not at 05:30', () => {
  assert.equal(dayOf(Date.parse('2026-01-01T18:29:00Z')), '2026-01-01'); // 23:59 IST
  assert.equal(dayOf(Date.parse('2026-01-01T18:31:00Z')), '2026-01-02'); // 00:01 IST, still 1 January in UTC
});
