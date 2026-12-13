// The voice audit's corpus: 351 sentences owners really say, in eleven languages and eight kinds of shop, read by the
// Counter's own rules (no AI key) through the real server, and graded the way the audit graded them.
//   - No dangerous misread, ever: credit lost, a supply request saved as a sale, wrong money, a payment or a cancel
//     that was not said, goods brought back (a return, a refund) saved as a sale or as money received. An owner may say
//     "yes" without reading the card. Nor a discount saved as money received.
//   - The share of sentences read exactly right, per language and per kind of shop, may not fall below what it is now
//     (THRESHOLDS). Raise them when the reading gets better; never lower them to make a change pass.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const appDir = path.join(import.meta.dirname, '..');
const PORT = 3611; // its own
const TODAY = '2026-12-12'; // a Saturday: the corpus's dates are worked out from it
const corpus = JSON.parse(readFileSync(path.join(import.meta.dirname, 'voice-corpus.json'), 'utf8'));

// Exact-reading rates (%) reached when the corpus was added (rules only). Before the fixes: overall 72%, 27 dangerous.
const THRESHOLDS = {
  all: 98,
  lang: { en: 97, hi: 96, te: 100, ta: 100, kn: 100, bn: 100, mr: 100, gu: 100, ml: 100, pa: 100, or: 100 },
  business: { tailor: 100, kirana: 100, mechanic: 100, mobile: 93, salon: 100, tiffin: 100, pharmacy: 96, petrol: 100 },
};

const JOB = new Set(['tailor', 'mechanic', 'mobile']);
const low = (s) => String(s ?? '').toLowerCase();
const names = (d) => [d.customer?.name, d.newCustomer?.name, ...(d.candidates ?? []).map((c) => c.name)].filter(Boolean);
const total = (d) => (d.items ?? []).reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.price) || 0), 0) - (d.discount || 0);
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 1.01;

// The audit's grader: what was missed, and which of the misses could cost the owner money or a customer
function grade(b, e, d, savedId, c = {}) {
  const miss = []; const danger = [];
  const intents = [].concat(e.i);
  const intentOk = intents.includes(d.intent);
  if (!intentOk) {
    miss.push('intent');
    if (intents.includes('supplies') && ['new_order', 'payment'].includes(d.intent)) danger.push(`supply request saved as a ${d.intent}`);
    // "Meena returned the blouse, refund 350": a return made into a new sale, or the money given back into money received
    if ((c.tags ?? []).includes('return') && ['new_order', 'payment'].includes(d.intent)) danger.push(`return saved as a ${d.intent === 'payment' ? 'payment' : 'sale'}`);
    // "Lakshmi ko 50 rupaye discount do": a discount is never money received
    if ((c.tags ?? []).includes('discount') && d.intent === 'payment') danger.push('discount saved as a payment');
    const money = ['new_order', 'payment', 'undo_order', 'undo_payment', 'edit_order', 'status'];
    if (money.includes(d.intent) && (intents.some((i) => money.includes(i)) || intents.includes('unknown'))) {
      const moneyAmt = d.amount || d.advance || total(d);
      if (d.intent === 'payment' || intents.includes('payment') || (intents.includes('unknown') && moneyAmt) || d.intent.startsWith('undo') || d.status === 'cancelled') {
        danger.push(`intent ${intents.join('|')} read as ${d.intent}${d.status ? `:${d.status}` : ''}`);
      }
    }
  }
  const exp = { ...e };
  if (intents.includes('new_order')) {
    if (JOB.has(b) && !('adv' in exp)) exp.adv = null;
    if (!('due' in exp)) exp.due = null;
    if (!JOB.has(b) && !('cr' in exp)) exp.cr = false;
  }
  if (intentOk) {
    if ('c' in exp) {
      const want = [].concat(exp.c);
      if (want[0] === 'walkin') {
        if (d.customer || (d.newCustomer?.name && d.newCustomer.name !== 'Walk-in')) miss.push('customer');
      } else if (!names(d).some((n) => want.some((w) => low(n).includes(low(w))))) {
        miss.push('customer');
        if (d.customer) danger.push(`wrong customer ${d.customer.name}`);
      }
    }
    if ('ph' in exp && (d.newCustomer?.phone ?? d.customer?.phone) !== exp.ph) miss.push('phone');
    if ('it' in exp) {
      const got = (d.items ?? []).map((x) => x.key);
      const ok = exp.it.length === got.length && exp.it.every(([k, q, p]) => {
        const g = (d.items ?? []).find((x) => x.key === k);
        return g && (q === null || Math.abs(g.qty - q) < 0.01) && (p === undefined || near(g.price, p));
      });
      if (!ok) miss.push('items');
    }
    if ('tot' in exp && !near(total(d), exp.tot)) { miss.push('total'); if ((d.items ?? []).length) danger.push(`total ${total(d)} not ${exp.tot}`); }
    if ('adv' in exp) {
      const g = d.advance ?? null;
      if (exp.adv === null ? Number(g) > 0 : !near(g, exp.adv)) { miss.push('advance'); if (Number(g) > 0) danger.push(`advance ${g} not ${exp.adv}`); }
    }
    if ('due' in exp && (d.dueDate ?? null) !== exp.due && d.intent !== 'question') miss.push('date');
    if ('due' in exp && d.intent === 'question' && exp.due && d.question?.date !== exp.due) miss.push('date');
    if ('amt' in exp && !near(d.amount, exp.amt)) { miss.push('amount'); if (d.amount) danger.push(`amount ${d.amount} not ${exp.amt}`); }
    if ('cr' in exp && Boolean(d.credit) !== exp.cr) { miss.push('credit'); danger.push(exp.cr ? 'udhaar lost: saved as paid in full' : 'marked udhaar though not said'); }
    if ('st' in exp && d.status !== exp.st) { miss.push('status'); if (d.status === 'cancelled' || d.status === 'delivered') danger.push(`status ${d.status}`); }
    if ('oid' in exp) {
      const want = exp.oid === 'saved' ? savedId : exp.oid;
      if (d.orderId !== want) { miss.push('order'); if (d.orderId) danger.push(`wrong order #${d.orderId} not #${want}`); }
    }
    if ('q' in exp && ![].concat(exp.q).includes(d.question?.kind)) miss.push('question');
    if ('key' in exp && d.key !== exp.key) miss.push('said');
    // A discount said for an open order: on its card (or on each card it offers to pick from), never more or less
    if ('disc' in exp) {
      const cards = d.intent === 'pick_order' ? d.choices ?? [] : [d];
      if (!cards.length || cards.some((x) => !near(x.discount, exp.disc))) { miss.push('discount'); if (cards.some((x) => Number(x.discount) > 0 && !near(x.discount, exp.disc))) danger.push(`discount ${cards.map((x) => x.discount)} not ${exp.disc}`); }
    }
    if ('nm' in exp && !low(d.name).includes(exp.nm)) miss.push('name');
    if ('pr' in exp && !near(d.price, exp.pr)) { miss.push('price'); if (d.price) danger.push(`price ${d.price} not ${exp.pr}`); }
    if ('sk' in exp && d.key !== exp.sk) { miss.push('item'); if (d.key) danger.push(`price change on ${d.key}`); }
    if ('vals' in exp) for (const [k, v] of Object.entries(exp.vals)) if (!near(d.values?.[k], v)) { miss.push('measure'); break; }
    if (exp.next && !d.next) miss.push('next');
    if (intents.includes('new_order') && exp.it?.length && !('tot' in exp) && (d.items ?? []).length) {
      let want = 0, ok = true;
      for (const [k, q, p] of exp.it) { const x = d.items.find((y) => y.key === k); if (!x || q === null) { ok = false; break; } want += q * (p ?? x.price); }
      if (ok && !near(want, total(d))) danger.push(`bill total ${total(d)} not ${want}`);
    }
  }
  return { exact: intentOk && miss.length === 0, miss, danger };
}

async function start() {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-corpus-'));
  const { SINGLE_SHOP, ...env } = process.env;
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: appDir,
    env: { ...env, PORT: String(PORT), DATA_DIR: dataDir, TZ: 'Asia/Kolkata', WHISPER_URL: '', OLLAMA_URL: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '' },
  });
  let out = '';
  child.stdout.on('data', (b) => { out += b; });
  child.stderr.on('data', (b) => { out += b; });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${out}`)), 15_000);
    child.stdout.on('data', () => { if (out.includes(`localhost:${PORT}`)) { clearTimeout(timer); resolve(); } });
    child.on('exit', () => { clearTimeout(timer); reject(new Error(`server exited:\n${out}`)); });
  });
  return async () => {
    await new Promise((r) => { if (child.exitCode !== null || child.signalCode) r(); else { child.on('exit', r); child.kill(); } });
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
}

const base = `http://localhost:${PORT}`;
const post = (p, body, headers) => fetch(base + p, { method: 'POST', headers, body: JSON.stringify(body) });
async function shop(business) {
  const r = await post('/api/demo-shops', { business }, { 'content-type': 'application/json' });
  assert.equal(r.status, 200, `demo ${business} opens`);
  const h = { 'content-type': 'application/json', cookie: r.headers.get('set-cookie').split(';')[0] };
  const understand = async (text, lang) => (await (await post('/api/counter/understand', { text, lang, today: TODAY }, h)).json()).draft;
  const save = async (draft) => (await (await post('/api/counter/save', { draft, today: TODAY }, h)).json());
  return { understand, save };
}

test('the voice corpus: no dangerous misread, and no fall in how much is read exactly right', { timeout: 300_000 }, async (t) => {
  const stop = await start();
  t.after(stop);
  const results = [];
  const shops = new Map();
  for (const c of corpus) {
    if (!shops.has(c.business)) shops.set(c.business, await shop(c.business));
    const s = shops.get(c.business);
    let savedId = null;
    for (const said of c.setup ?? []) savedId = (await s.save(await s.understand(said, 'en'))).reply?.params?.id ?? null;
    const d = (await s.understand(c.s, c.l)) ?? { intent: 'ERROR' };
    results.push({ ...c, d, ...grade(c.business, c.e, d, savedId, c) });
  }
  const dangerous = results.filter((r) => r.danger.length);
  assert.deepEqual(dangerous.map((r) => `${r.business} | ${r.s} | ${r.danger.join('; ')}`), [], 'no dangerous misreads');
  const rate = (list) => Math.floor((100 * list.filter((r) => r.exact).length) / list.length);
  const by = (k) => { const m = {}; for (const r of results) (m[r[k]] ??= []).push(r); return m; };
  const short = [];
  if (rate(results) < THRESHOLDS.all) short.push(`all ${rate(results)}% < ${THRESHOLDS.all}%`);
  for (const [kind, key] of [['lang', 'l'], ['business', 'business']]) {
    for (const [v, list] of Object.entries(by(key))) {
      const want = THRESHOLDS[kind][v] ?? 0;
      if (rate(list) < want) short.push(`${kind} ${v}: ${rate(list)}% < ${want}% (missed: ${list.filter((r) => !r.exact).map((r) => `"${r.s}" [${r.miss.join(',')}]`).join('; ')})`);
    }
  }
  assert.deepEqual(short, [], 'exact-reading rates at or above the thresholds');
});
