// End-to-end check of TailorHelp's server, run the way the Docker image runs it:
// a fresh data folder, production mode, India time. Starts the server, calls every API route.
// Usage: npm run test:e2e   (or: node test/e2e.mjs [appDir] [port])
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const appDir = process.argv[2] || path.join(import.meta.dirname, '..');
const portArg = process.argv[3];
const PORT = Number(portArg || 3456);
const BASE = `http://localhost:${PORT}`;
const dataDir = mkdtempSync(path.join(tmpdir(), 'tailorhelp-e2e-'));
let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) pass++; else { fail++; console.log(`FAIL ${name} ${extra}`); } };

const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
  cwd: appDir, env: { ...process.env, NODE_ENV: 'production', PORT: String(PORT), DATA_DIR: dataDir, TZ: 'Asia/Kolkata', WHISPER_URL: '', OLLAMA_URL: '', SARVAM_API_KEY: '' },
});
let log = '';
child.stdout.on('data', (d) => { log += d; });
child.stderr.on('data', (d) => { log += d; });

const get = async (p) => { const r = await fetch(BASE + p); return { status: r.status, type: r.headers.get('content-type'), body: await r.text() }; };
const post = async (p, body, raw) => {
  const r = await fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw ?? JSON.stringify(body) });
  return { status: r.status, json: await r.json() };
};

try {
  for (let i = 0; i < 50; i++) { try { await fetch(`${BASE}/api/health`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  ok(/running on http:\/\/localhost/.test(log), 'startup log', log);
  ok(!/ExperimentalWarning|Error/.test(log), 'no warnings or errors at startup', log);

  // The exact HEALTHCHECK command from the Dockerfile (port swapped).
  try {
    execFileSync(process.execPath, ['-e', `fetch('${BASE}/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))`]);
    ok(true, 'healthcheck');
  } catch { ok(false, 'healthcheck'); }

  // Static files
  for (const [p, type] of [['/', 'text/html'], ['/app.js', 'text/javascript'], ['/i18n.js', 'text/javascript'], ['/style.css', 'text/css'], ['/icon.svg', 'image/svg+xml']]) {
    const r = await get(p);
    ok(r.status === 200 && r.type.startsWith(type), `static ${p}`, `${r.status} ${r.type}`);
  }
  ok((await get('/nope.html')).status === 404, 'static 404');
  ok((await get('/..%2fpackage.json')).status === 404, 'path traversal blocked (encoded)');
  ok((await get('/%2e%2e/server/db.js')).status === 404, 'path traversal blocked (dots)');
  ok((await get('/api/nope')).status === 404, 'unknown api 404');

  // Health and state
  const health = JSON.parse((await get('/api/health')).body);
  ok(health.ok === true && health.localSpeech === false && health.localAi === false && health.sarvam === false, 'health body', JSON.stringify(health));
  const st = JSON.parse((await get('/api/state')).body);
  ok(st.services.length === 9 && st.customers.length === 7 && st.orders.length === 5 && st.measurements.length === 1, 'seeded state');
  ok(st.services.every((s) => !('keywords' in s)), 'keywords hidden from state');

  // Every on-screen example in every language gives the expected kind of draft
  const { EXAMPLES } = await import(new URL(`file:///${path.resolve(appDir, 'public/i18n.js').replace(/\\/g, '/')}`));
  const expected = ['new_order', 'measurement', 'payment', 'status', 'question', 'question'];
  for (const [lang, list] of Object.entries(EXAMPLES)) {
    for (const [i, text] of list.entries()) {
      const r = await post('/api/parse', { text, lang });
      const d = r.json.draft;
      ok(r.status === 200 && d.intent === expected[i], `example ${lang}#${i} intent`, `${d?.intent} for "${text}"`);
      if (i === 0) {
        ok(d.customer?.name === 'Lakshmi Devi', `example ${lang}#0 customer`, JSON.stringify(d.customer));
        const blouse = d.items?.find((x) => x.key === 'blouse');
        ok(blouse?.qty === 2 && d.items.some((x) => x.key === 'zigzag') && d.advance === 300 && d.dueDate, `example ${lang}#0 fields`, JSON.stringify(d));
      }
      if (i === 1) ok(d.customer?.name === 'Priya Reddy' && d.values.chest === 34 && d.values.waist === 30 && d.garment === 'blouse', `example ${lang}#1 fields`, JSON.stringify(d));
      if (i === 2) ok(d.customer?.name === 'Fatima Begum' && d.amount === 500 && d.method === 'upi', `example ${lang}#2 fields`, JSON.stringify(d));
      if (i === 3) ok(d.orderId === 2 && d.status === 'delivered', `example ${lang}#3 fields`, JSON.stringify(d));
      if (i === 4) ok(d.question?.kind === 'due' && d.answer?.key, `example ${lang}#4 answer`, JSON.stringify(d));
      if (i === 5) ok(d.customer?.name === 'Meena Iyer' && d.answer?.key === 'rOwe' && d.answer.params.amount === 200, `example ${lang}#5 owe`, JSON.stringify(d.answer));
    }
  }

  // Ambiguity and unknowns
  let d = (await post('/api/parse', { text: 'Priya paid 200' })).json.draft;
  ok(d.customer === null && d.candidates.length === 2, 'two Priyas offered', JSON.stringify(d));
  d = (await post('/api/parse', { text: 'hello there' })).json.draft;
  ok(d.intent === 'unknown', 'unknown sentence');
  d = (await post('/api/parse', {})).json.draft;
  ok(d.intent === 'unknown', 'empty body');

  // Save each kind of draft, check the reply and the data
  d = (await post('/api/parse', { text: EXAMPLES.en[0] })).json.draft;
  let r = await post('/api/commit', { draft: d });
  ok(r.status === 200 && r.json.reply.key === 'rOrder' && r.json.orders.length === 6, 'commit new order', JSON.stringify(r.json.reply ?? r.json));
  const newOrder = r.json.orders.find((o) => o.id === r.json.reply.params.id);
  ok(newOrder && newOrder.total === 2 * 350 + 80 && newOrder.paid === 300 && newOrder.status === 'received', 'new order totals', JSON.stringify(newOrder));

  d = (await post('/api/parse', { text: 'Rekha one kurti tomorrow advance 100' })).json.draft;
  ok(d.newCustomer?.name === 'Rekha', 'unknown name becomes new customer', JSON.stringify(d));
  r = await post('/api/commit', { draft: d });
  ok(r.status === 200 && r.json.customers.some((c) => c.name === 'Rekha'), 'commit with new customer');

  d = (await post('/api/parse', { text: EXAMPLES.te[1] })).json.draft;
  r = await post('/api/commit', { draft: d });
  ok(r.status === 200 && r.json.reply.key === 'rMeasure' && r.json.reply.params.version === 1, 'commit measurement', JSON.stringify(r.json));
  r = await post('/api/commit', { draft: d });
  ok(r.json.reply?.params.version === 2, 'measurement versions go up');

  d = (await post('/api/parse', { text: EXAMPLES.hi[2] })).json.draft;
  r = await post('/api/commit', { draft: d });
  ok(r.status === 200 && r.json.reply.key === 'rPayment' && r.json.reply.params.amount === 500, 'commit payment', JSON.stringify(r.json));

  d = (await post('/api/parse', { text: 'Meena kurti is ready' })).json.draft;
  r = await post('/api/commit', { draft: d });
  ok(r.status === 200 && r.json.reply.key === 'rStatus' && r.json.reply.params.status === 'ready' && r.json.reply.params.phone, 'commit status ready', JSON.stringify(r.json.reply ?? r.json));

  d = (await post('/api/parse', { text: EXAMPLES.ta[3] })).json.draft;
  r = await post('/api/commit', { draft: d });
  // Order 2 still owes money, so handing it over needs the deliberate yes the screen asks for.
  ok(r.status === 409 && r.json.error === 'still_owed', 'delivering order 2 asks first: money still due', JSON.stringify(r.json));
  r = await post('/api/commit', { draft: { ...d, allowOwed: true } });
  ok(r.status === 200 && r.json.orders.find((o) => o.id === 2).status === 'delivered', 'commit status by order number');

  // Cancelling, and paying the full balance by voice
  d = (await post('/api/parse', { text: 'ऑर्डर 3 रद्द करो' })).json.draft;
  r = await post('/api/commit', { draft: d });
  ok(r.status === 200 && r.json.orders.find((o) => o.id === 3).status === 'cancelled', 'commit cancel (hi)', JSON.stringify(r.json.reply ?? r.json));
  d = (await post('/api/parse', { text: 'मीना ने पूरा पैसा दे दिया' })).json.draft;
  ok(d.intent === 'payment' && d.amount === 200, 'full balance fills the amount (hi)', JSON.stringify(d));
  r = await post('/api/commit', { draft: d });
  ok(r.status === 200 && r.json.reply.params.balance === 0, 'full balance leaves nothing owed', JSON.stringify(r.json.reply ?? r.json));
  d = (await post('/api/parse', { text: 'Meena paid the full balance' })).json.draft;
  ok(d.intent === 'payment' && d.amount == null && d.missing.includes('amount'), 'nothing left to pay is flagged', JSON.stringify(d));

  // A name close to a customer's is shown for checking; a longer name is a new customer
  d = (await post('/api/parse', { text: 'Fathimah paid 300' })).json.draft;
  ok(d.customer?.name === 'Fatima Begum' && d.heardName === 'Fathimah', 'close name kept for checking', JSON.stringify(d));
  d = (await post('/api/parse', { text: 'मीनाक्षी दो ब्लाउज कल' })).json.draft;
  ok(d.customer === null && d.newCustomer?.name === 'मीनाक्षी', 'Meenakshi is not Meena (hi)', JSON.stringify(d));

  d = (await post('/api/parse', { text: 'how much came in today?' })).json.draft;
  ok(d.answer?.key === 'rToday' && d.answer.params.amount >= 1000, 'today collection includes new money', JSON.stringify(d.answer));

  // Refusals: nothing saved without the needed fields
  const before = JSON.parse((await get('/api/state')).body);
  r = await post('/api/commit', { draft: { intent: 'new_order', items: [] } });
  ok(r.status === 400 && r.json.error === 'missing' && r.json.fields.includes('customer') && r.json.fields.includes('items'), 'new order missing fields', JSON.stringify(r.json));
  r = await post('/api/commit', { draft: { intent: 'payment', customer: { id: 1 }, amount: -5 } });
  ok(r.status === 400 && r.json.fields.includes('amount'), 'negative payment refused', JSON.stringify(r.json));
  r = await post('/api/commit', { draft: { intent: 'status', orderId: 1, status: 'flying' } });
  ok(r.status === 400 && r.json.fields.includes('status'), 'bad status refused');
  r = await post('/api/commit', { draft: { intent: 'measurement', customer: { id: 1 }, garment: 'blouse', values: { chest: 900 } } });
  ok(r.status === 400 && r.json.fields.includes('values'), 'silly measurement refused');
  r = await post('/api/commit', { draft: { intent: 'question' } });
  ok(r.status === 400 && r.json.error === 'nothing_to_save', 'question cannot be saved');
  r = await post('/api/commit', null, '{not json');
  ok(r.status === 400 && r.json.error === 'bad_json', 'bad json');
  // An oversized body gets a clean 413, not a dropped connection.
  const big = await post('/api/commit', null, JSON.stringify({ x: 'a'.repeat(1.1e6) })).catch((e) => ({ status: e.cause?.code ?? e.message }));
  ok(big.status === 413, 'body too large', String(big.status));
  ok((await get('/api/health')).status === 200, 'server still answers after a refused upload');

  // Money and stages that make no sense are refused, not saved
  const open = before.orders.find((o) => !['delivered', 'cancelled'].includes(o.status) && o.balance > 0);
  const delivered = before.orders.find((o) => o.status === 'delivered');
  r = await post('/api/commit', { draft: { intent: 'payment', orderId: open.id, amount: open.balance + 1 } });
  ok(r.status === 409 && r.json.error === 'overpaid' && r.json.balance === open.balance, 'paying more than is owed refused', JSON.stringify(r.json));
  r = await post('/api/commit', { draft: { intent: 'payment', orderId: delivered.id, amount: 500 } });
  ok(r.status === 409 && r.json.error === 'overpaid', 'paying a settled order refused', JSON.stringify(r.json));
  r = await post('/api/commit', { draft: { intent: 'status', orderId: delivered.id, status: 'ready' } });
  ok(r.status === 409 && r.json.error === 'order_closed' && r.json.status === 'delivered', 'a sentence cannot reopen a delivered order', JSON.stringify(r.json));
  r = await post('/api/commit', { draft: { intent: 'new_order', customer: { id: 1 }, items: [{ serviceId: before.services[0].id, qty: 1 }], advance: 99999 } });
  ok(r.status === 409 && r.json.error === 'overpaid', 'advance above the order total refused', JSON.stringify(r.json));
  r = await post('/api/commit', { draft: { intent: 'new_order', customer: { id: 1 }, items: [{ serviceId: before.services[0].id, qty: 1 }], dueDate: '2026-02-30' } });
  ok(r.status === 400 && r.json.fields.includes('due'), 'impossible date refused', JSON.stringify(r.json));
  r = await post('/api/commit', { draft: { intent: 'new_order', customer: { id: 1 }, items: [{ serviceId: before.services[0].id, qty: 1, price: 1e300 }] } });
  ok(r.status === 400 && r.json.fields.includes('items'), 'absurd price refused', JSON.stringify(r.json));
  r = await post('/api/commit', { draft: { intent: 'measurement', customer: { id: 1 }, garment: 'blouse', values: { chest: 34, hip: 300 } } });
  ok(r.status === 400 && r.json.fields.includes('values'), 'one bad measurement refuses the lot, nothing dropped quietly', JSON.stringify(r.json));
  for (const raw of ['null', '5', '"x"']) {
    r = await post('/api/commit', null, raw);
    ok(r.status === 400 && r.json.error === 'nothing_to_save', `body ${raw} is refused cleanly`, JSON.stringify(r.json));
  }
  r = await post('/api/parse', { text: 5 });
  ok(r.status === 200, 'a number as text is read, not a crash');

  // Other websites cannot change the shop's data
  let x = await fetch(`${BASE}/api/reset`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' });
  ok(x.status === 415, 'reset without JSON refused', String(x.status));
  x = await fetch(`${BASE}/api/commit`, { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' }, body: '{}' });
  ok(x.status === 403, 'cross-site post refused', String(x.status));
  x = await fetch(`${BASE}/api/transcribe`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' });
  ok(x.status === 415, 'transcribe takes only audio', String(x.status));
  x = await fetch(`${BASE}/`);
  ok(x.headers.get('x-frame-options') === 'DENY', 'page cannot be framed');

  r = await post('/api/commit', { draft: { intent: 'new_order', customer: { id: 1 }, items: [{ serviceId: before.services[0].id, qty: 1 }], dueDate: '2026-13-45' } });
  ok(r.status === 400 && r.json.fields.includes('due'), 'nonsense date refused cleanly, not a crash', JSON.stringify(r.json));

  // A single measurement said again keeps the others
  const m0 = before.measurements.find((m) => m.garment === 'blouse');
  r = await post('/api/commit', { draft: { intent: 'measurement', customer: { id: m0.customerId }, garment: 'blouse', unit: m0.unit, values: { length: 15 } } });
  const m1 = r.json.measurements?.find((m) => m.customerId === m0.customerId && m.garment === 'blouse');
  ok(r.status === 200 && m1.values.length === 15 && Object.keys(m1.values).length === Object.keys({ ...m0.values, length: 15 }).length, 'one field updated, the rest kept', JSON.stringify(m1));

  // Undo removes a just-made order and its advance; an older order cannot be undone
  const made = await post('/api/commit', { draft: { intent: 'new_order', customer: { id: 1 }, items: [{ serviceId: before.services[0].id, qty: 1 }], advance: 100 } });
  const madeId = made.json.reply.params.id;
  const money0 = made.json.collectedToday;
  r = await post('/api/commit', { draft: { intent: 'undo_order', orderId: madeId } });
  ok(r.status === 200 && r.json.reply.key === 'rUndone' && !r.json.orders.some((o) => o.id === madeId) && r.json.collectedToday === money0 - 100, 'undo removes the order and its advance', JSON.stringify(r.json.reply));
  r = await post('/api/commit', { draft: { intent: 'undo_order', orderId: delivered.id } });
  ok(r.status === 409, 'an old order cannot be undone', JSON.stringify(r.json));

  // A short correction to an open card changes only that field; a new instruction starts a new card
  const card = (await post('/api/parse', { text: 'Lakshmi two blouses ready Friday advance 300' })).json.draft;
  r = await post('/api/parse', { text: 'advance 500', current: card });
  ok(r.json.draft.advance === 500 && r.json.draft.items[0].qty === 2 && r.json.draft.dueDate === card.dueDate && r.json.changed?.includes('advance'), 'voice correction changes one field', JSON.stringify(r.json));
  r = await post('/api/parse', { text: 'Wednesday', current: { ...card, intent: 'edit_order', orderId: 1 } });
  ok(r.json.draft.intent === 'edit_order' && r.json.draft.orderId === 1 && r.json.changed?.includes('dueDate'), 'an edit card takes voice corrections too', JSON.stringify(r.json));
  r = await post('/api/parse', { text: 'Meena paid 500', current: card });
  ok(r.json.draft.intent === 'payment' && !r.json.changed, 'a new instruction is not a correction', JSON.stringify(r.json.draft));

  // A malformed address must not stop the server
  for (const bad of ['/%', '/%E0%A4%A', '/api/%']) ok([400, 404].includes((await get(bad)).status), `malformed ${bad} answered`);
  ok((await get('/api/health')).status === 200, 'server still up after malformed addresses');

  const after = JSON.parse((await get('/api/state')).body);
  ok(JSON.stringify(before.orders) === JSON.stringify(after.orders), 'refusals saved nothing');

  // Handing over with money due needs a deliberate yes; the debt then still counts
  let s2 = JSON.parse((await get("/api/state")).body);
  const owing = s2.orders.find((o) => !['delivered', 'cancelled'].includes(o.status) && o.balance > 0);
  r = await post('/api/commit', { draft: { intent: 'status', orderId: owing.id, status: 'delivered' } });
  ok(r.status === 409 && r.json.error === 'still_owed' && r.json.balance === owing.balance, 'delivering with money due asks first', JSON.stringify(r.json));
  r = await post('/api/commit', { draft: { intent: 'status', orderId: owing.id, status: 'delivered', allowOwed: true } });
  ok(r.status === 200, 'deliver anyway when confirmed', JSON.stringify(r.json.reply ?? r.json));
  d = (await post('/api/parse', { text: `How much does ${owing.customer.split(' ')[0]} owe?` })).json.draft;
  ok(d.answer?.params.amount >= owing.balance, 'a delivered order still unpaid is still owed', JSON.stringify(d.answer));
  r = await post('/api/commit', { draft: { intent: 'payment', customer: { id: owing.customerId }, amount: owing.balance } });
  ok(r.status === 200 && r.json.reply.params.id === owing.id && r.json.reply.params.balance === 0, 'paying later settles the delivered order', JSON.stringify(r.json.reply ?? r.json));

  // A payment taken today can be undone; it leaves the day's total and the order owes again
  const payId = r.json.reply.params.paymentId;
  ok(Number.isInteger(payId) && r.json.payments.some((p) => p.id === payId && p.amount === owing.balance), 'payment reply and list carry the payment', String(payId));
  const cash0 = r.json.collectedToday;
  r = await post('/api/commit', { draft: { intent: 'undo_payment', paymentId: payId } });
  ok(r.status === 200 && r.json.reply.key === 'rPaymentUndone' && r.json.collectedToday === cash0 - owing.balance
    && r.json.orders.find((o) => o.id === owing.id).balance === owing.balance, 'payment undone', JSON.stringify(r.json.reply ?? r.json));
  const oldPay = r.json.payments.find((p) => p.paidOn !== r.json.payments[0].paidOn) ?? r.json.payments.at(-1);
  r = await post('/api/commit', { draft: { intent: 'undo_payment', paymentId: oldPay.id } });
  ok(r.status === 409 && r.json.error === 'too_old', 'an older payment cannot be undone', JSON.stringify(r.json));

  // Edit an order: new customer and items; the total cannot drop below what was paid
  s2 = JSON.parse((await get("/api/state")).body);
  const paidOrder = s2.orders.find((o) => o.status !== 'cancelled' && o.paid > 0);
  const cheap = [...s2.services].sort((a, b) => a.price - b.price)[0];
  r = await post('/api/commit', { draft: { intent: 'edit_order', orderId: paidOrder.id, customer: { id: paidOrder.customerId }, items: [{ serviceId: cheap.id, qty: 1, price: 1 }] } });
  ok(r.status === 409 && r.json.error === 'below_paid' && r.json.paid === paidOrder.paid, 'edit cannot drop the total below what was paid', JSON.stringify(r.json));
  const other = s2.customers.find((c) => c.id !== paidOrder.customerId);
  r = await post('/api/commit', { draft: { intent: 'edit_order', orderId: paidOrder.id, customer: { id: other.id }, items: [{ serviceId: s2.services[0].id, qty: 3 }], dueDate: '2027-01-15' } });
  const edited = r.json.orders?.find((o) => o.id === paidOrder.id);
  ok(r.status === 200 && r.json.reply.key === 'rEdited' && edited.customerId === other.id && edited.items[0].qty === 3 && edited.dueDate === '2027-01-15' && edited.paid === paidOrder.paid,
    'order edited, payments kept', JSON.stringify(edited));

  // The owner changes a price; orders already taken keep theirs
  const svc = s2.services[0];
  r = await post('/api/commit', { draft: { intent: 'set_price', serviceId: svc.id, price: svc.price + 50 } });
  ok(r.status === 200 && r.json.services.find((s) => s.id === svc.id).price === svc.price + 50
    && r.json.orders.find((o) => o.id === paidOrder.id).items[0].price === svc.price, 'price changed, old orders keep theirs', JSON.stringify(r.json.reply ?? r.json));
  r = await post('/api/commit', { draft: { intent: 'set_price', serviceId: svc.id, price: -5 } });
  ok(r.status === 400, 'a negative price is refused');


  // No speech engine is set up: transcribe says which one is missing
  const tr = await fetch(`${BASE}/api/transcribe?lang=te`, { method: 'POST', headers: { 'content-type': 'audio/webm' }, body: new Uint8Array(10) });
  const trb = await tr.json();
  ok(tr.status === 503 && trb.error === 'local_speech_not_set', 'transcribe off', JSON.stringify(trb));
  const ts = await fetch(`${BASE}/api/transcribe?lang=te&engine=sarvam`, { method: 'POST', headers: { 'content-type': 'audio/webm' }, body: new Uint8Array(10) });
  const tsb = await ts.json();
  ok(ts.status === 503 && tsb.error === 'sarvam_not_set' && /SARVAM_API_KEY/.test(tsb.message), 'Sarvam off without a key', JSON.stringify(tsb));

  // Reset
  r = await post('/api/reset', {});
  ok(r.status === 200 && r.json.orders.length === 5 && r.json.customers.length === 7, 'reset restores demo data');

  ok(!/server_error|TypeError|ReferenceError/.test(log), 'no server errors logged', log);
} finally {
  child.kill();
  await new Promise((res) => child.on('exit', res));
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
