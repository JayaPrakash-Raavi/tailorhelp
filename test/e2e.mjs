// End-to-end check of VyapariHelp's server, run the way the Docker image runs it:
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
  cwd: appDir, env: { ...process.env, NODE_ENV: 'production', PORT: String(PORT), DATA_DIR: dataDir, SINGLE_SHOP: '1', TZ: 'Asia/Kolkata', WHISPER_URL: '', OLLAMA_URL: '', SARVAM_API_KEY: '' },
});
let log = '';
child.stdout.on('data', (d) => { log += d; });
child.stderr.on('data', (d) => { log += d; });

const get = async (p) => { const r = await fetch(BASE + p); return { status: r.status, type: r.headers.get('content-type'), body: await r.text() }; };
const post = async (p, body, raw, method = 'POST') => {
  const r = await fetch(BASE + p, { method, headers: { 'content-type': 'application/json' }, body: raw ?? JSON.stringify(body) });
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
  // the six sample orders, then a month of the shop's work for 21 customers (demo-data.js), and four measurements
  ok(st.services.length === 18 && st.services.filter((s) => s.wear === 'men').length === 7 && st.customers.length === 21 && st.orders.filter((o) => o.id <= 6).length === 6
    && st.orders.length > 40 && st.measurements.length === 4, 'seeded state (with menswear)', JSON.stringify({ s: st.services.length, c: st.customers.length, o: st.orders.length, m: st.measurements.length }));
  const SEED = { orders: st.orders.length, customers: st.customers.length };
  ok(st.services.every((s) => !('keywords' in s)), 'keywords hidden from state');

  // Every on-screen example in every language gives the expected kind of draft
  const { EXAMPLES, MODEL_FIRST } = await import(new URL(`file:///${path.resolve(appDir, 'public/i18n.js').replace(/\\/g, '/')}`));
  // The newer languages are read by the model first (none runs here): their examples must never fail
  for (const lang of MODEL_FIRST) {
    for (const [i, text] of (EXAMPLES[lang] ?? []).entries()) {
      const r = await post('/api/counter/understand', { text, lang });
      ok(r.status === 200 && r.json.lang === lang && typeof r.json.draft?.intent === 'string', `example ${lang}#${i} read without the model`, `${r.status} ${JSON.stringify(r.json).slice(0, 160)}`);
    }
  }
  const expected = ['new_order', 'measurement', 'payment', 'status', 'question', 'question', 'new_order', 'new_order'];
  const DRESS = { en: 'Dress', te: 'డ్రెస్', hi: 'ड्रेस', ta: 'டிரஸ்', kn: 'ಡ್ರೆಸ್' };
  for (const [lang, list] of Object.entries(EXAMPLES).filter(([l]) => !MODEL_FIRST.includes(l))) {
    for (const [i, text] of list.entries()) {
      const r = await post('/api/counter/understand', { text, lang });
      const d = r.json.draft;
      ok(r.status === 200 && d.intent === expected[i], `example ${lang}#${i} intent`, `${d?.intent} for "${text}"`);
      if (i === 0) {
        ok(d.customer?.name === 'Lakshmi Devi', `example ${lang}#0 customer`, JSON.stringify(d.customer));
        const blouse = d.items?.find((x) => x.key === 'blouse');
        ok(blouse?.qty === 2 && d.items.some((x) => x.key === 'zigzag') && d.advance === 300 && d.dueDate, `example ${lang}#0 fields`, JSON.stringify(d));
      }
      // A long dictation: one order, its measurements and notes grouped by dress
      if (i === 7) ok(d.items?.[0]?.qty === 2 && d.sheet?.filter((f) => f.category === `${DRESS[lang]} 1`).length === 4 && d.sheet?.filter((f) => f.category === `${DRESS[lang]} 2`).length === 2 && d.sheet.some((f) => f.isNote && f.value)
        // the whole sheet is in the language of the screen it was said on: no English left in a Telugu, Hindi or Tamil sheet
        && (lang === 'en' || !d.sheet.some((f) => /[a-z]/i.test(`${f.category}${f.label}${f.value}`))), `example ${lang}#7 sheet`, JSON.stringify(d.sheet));
      if (i === 1) ok(d.customer?.name === 'Priya Reddy' && d.values.chest === 34 && d.values.waist === 30 && d.garment === 'blouse', `example ${lang}#1 fields`, JSON.stringify(d));
      if (i === 2) ok(d.customer?.name === 'Fatima Begum' && d.amount === 500 && d.method === 'upi', `example ${lang}#2 fields`, JSON.stringify(d));
      if (i === 3) ok(d.orderId === 2 && d.status === 'delivered', `example ${lang}#3 fields`, JSON.stringify(d));
      if (i === 4) ok(d.question?.kind === 'due' && d.answer?.key, `example ${lang}#4 answer`, JSON.stringify(d));
      if (i === 5) ok(d.customer?.name === 'Meena Iyer' && d.answer?.key === 'rOwe' && d.answer.params.amount === 200, `example ${lang}#5 owe`, JSON.stringify(d.answer));
    }
  }

  // Ambiguity and unknowns
  let d = (await post('/api/counter/understand', { text: 'Priya paid 200' })).json.draft;
  ok(d.customer === null && d.candidates.length === 2, 'two Priyas offered', JSON.stringify(d));
  d = (await post('/api/counter/understand', { text: 'hello there' })).json.draft;
  ok(d.intent === 'unknown', 'unknown sentence');
  d = (await post('/api/counter/understand', {})).json.draft;
  ok(d.intent === 'unknown', 'empty body');

  // Save each kind of draft, check the reply and the data
  d = (await post('/api/counter/understand', { text: EXAMPLES.en[0] })).json.draft;
  let r = await post('/api/counter/save', { draft: d });
  ok(r.status === 200 && r.json.reply.key === 'rOrder' && r.json.orders.length === SEED.orders + 1, 'commit new order', JSON.stringify(r.json.reply ?? r.json));
  const newOrder = r.json.orders.find((o) => o.id === r.json.reply.params.id);
  ok(newOrder && newOrder.total === 2 * 350 + 80 && newOrder.paid === 300 && newOrder.status === 'received', 'new order totals', JSON.stringify(newOrder));

  d = (await post('/api/counter/understand', { text: 'Rekha one kurti tomorrow advance 100' })).json.draft;
  ok(d.newCustomer?.name === 'Rekha', 'unknown name becomes new customer', JSON.stringify(d));
  r = await post('/api/counter/save', { draft: d });
  ok(r.status === 200 && r.json.customers.some((c) => c.name === 'Rekha'), 'commit with new customer');

  d = (await post('/api/counter/understand', { text: EXAMPLES.te[1] })).json.draft;
  r = await post('/api/counter/save', { draft: d });
  ok(r.status === 200 && r.json.reply.key === 'rMeasure' && r.json.reply.params.version === 1, 'commit measurement', JSON.stringify(r.json));
  r = await post('/api/counter/save', { draft: d });
  ok(r.json.reply?.params.version === 2, 'measurement versions go up');

  d = (await post('/api/counter/understand', { text: EXAMPLES.hi[2] })).json.draft;
  r = await post('/api/counter/save', { draft: d });
  ok(r.status === 200 && r.json.reply.key === 'rPayment' && r.json.reply.params.amount === 500, 'commit payment', JSON.stringify(r.json));

  d = (await post('/api/counter/understand', { text: 'Meena kurti is ready' })).json.draft;
  r = await post('/api/counter/save', { draft: d });
  ok(r.status === 200 && r.json.reply.key === 'rStatus' && r.json.reply.params.status === 'ready' && r.json.reply.params.phone, 'commit status ready', JSON.stringify(r.json.reply ?? r.json));

  d = (await post('/api/counter/understand', { text: EXAMPLES.ta[3] })).json.draft;
  r = await post('/api/counter/save', { draft: d });
  // Order 2 still owes money, so handing it over needs the deliberate yes the screen asks for.
  ok(r.status === 409 && r.json.error === 'still_owed', 'delivering order 2 asks first: money still due', JSON.stringify(r.json));
  r = await post('/api/counter/save', { draft: { ...d, allowOwed: true } });
  ok(r.status === 200 && r.json.orders.find((o) => o.id === 2).status === 'delivered', 'commit status by order number');

  // Cancelling, and paying the full balance by voice
  d = (await post('/api/counter/understand', { text: 'ऑर्डर 3 रद्द करो' })).json.draft;
  r = await post('/api/counter/save', { draft: d });
  ok(r.status === 200 && r.json.orders.find((o) => o.id === 3).status === 'cancelled', 'commit cancel (hi)', JSON.stringify(r.json.reply ?? r.json));
  d = (await post('/api/counter/understand', { text: 'मीना ने पूरा पैसा दे दिया' })).json.draft;
  ok(d.intent === 'payment' && d.amount === 200, 'full balance fills the amount (hi)', JSON.stringify(d));
  r = await post('/api/counter/save', { draft: d });
  ok(r.status === 200 && r.json.reply.params.balance === 0, 'full balance leaves nothing owed', JSON.stringify(r.json.reply ?? r.json));
  d = (await post('/api/counter/understand', { text: 'Meena paid the full balance' })).json.draft;
  ok(d.intent === 'payment' && d.amount == null && d.missing.includes('amount'), 'nothing left to pay is flagged', JSON.stringify(d));

  // A name close to a customer's is shown for checking; a longer name is a new customer
  d = (await post('/api/counter/understand', { text: 'Fathimah paid 300' })).json.draft;
  ok(d.customer?.name === 'Fatima Begum' && d.heardName === 'Fathimah', 'close name kept for checking', JSON.stringify(d));
  d = (await post('/api/counter/understand', { text: 'मीनाक्षी दो ब्लाउज कल' })).json.draft;
  ok(d.customer === null && d.newCustomer?.name === 'मीनाक्षी', 'Meenakshi is not Meena (hi)', JSON.stringify(d));

  d = (await post('/api/counter/understand', { text: 'how much came in today?' })).json.draft;
  ok(d.answer?.key === 'rToday' && d.answer.params.amount >= 1000, 'today collection includes new money', JSON.stringify(d.answer));

  // Refusals: nothing saved without the needed fields
  const before = JSON.parse((await get('/api/state')).body);
  r = await post('/api/counter/save', { draft: { intent: 'new_order', items: [] } });
  ok(r.status === 400 && r.json.error === 'missing' && r.json.fields.includes('customer') && r.json.fields.includes('items'), 'new order missing fields', JSON.stringify(r.json));
  r = await post('/api/counter/save', { draft: { intent: 'payment', customer: { id: 1 }, amount: -5 } });
  ok(r.status === 400 && r.json.fields.includes('amount'), 'negative payment refused', JSON.stringify(r.json));
  r = await post('/api/counter/save', { draft: { intent: 'status', orderId: 1, status: 'flying' } });
  ok(r.status === 400 && r.json.fields.includes('status'), 'bad status refused');
  r = await post('/api/counter/save', { draft: { intent: 'measurement', customer: { id: 1 }, garment: 'blouse', values: { chest: 900 } } });
  ok(r.status === 400 && r.json.fields.includes('values'), 'silly measurement refused');
  r = await post('/api/counter/save', { draft: { intent: 'question' } });
  ok(r.status === 400 && r.json.error === 'nothing_to_save', 'question cannot be saved');
  r = await post('/api/counter/save', null, '{not json');
  ok(r.status === 400 && r.json.error === 'bad_json', 'bad json');
  // An oversized body gets a clean 413, not a dropped connection.
  const big = await post('/api/counter/save', null, JSON.stringify({ x: 'a'.repeat(1.1e6) })).catch((e) => ({ status: e.cause?.code ?? e.message }));
  ok(big.status === 413, 'body too large', String(big.status));
  ok((await get('/api/health')).status === 200, 'server still answers after a refused upload');

  // Money and stages that make no sense are refused, not saved
  const open = before.orders.find((o) => !['delivered', 'cancelled'].includes(o.status) && o.balance > 0);
  const delivered = before.orders.find((o) => o.status === 'delivered');
  r = await post('/api/counter/save', { draft: { intent: 'payment', orderId: open.id, amount: open.balance + 1 } });
  ok(r.status === 409 && r.json.error === 'overpaid' && r.json.balance === open.balance, 'paying more than is owed refused', JSON.stringify(r.json));
  r = await post('/api/counter/save', { draft: { intent: 'payment', orderId: delivered.id, amount: 500 } });
  ok(r.status === 409 && r.json.error === 'overpaid', 'paying a settled order refused', JSON.stringify(r.json));
  r = await post('/api/counter/save', { draft: { intent: 'status', orderId: delivered.id, status: 'ready' } });
  ok(r.status === 409 && r.json.error === 'order_closed' && r.json.status === 'delivered', 'a sentence cannot reopen a delivered order', JSON.stringify(r.json));
  r = await post('/api/counter/save', { draft: { intent: 'new_order', customer: { id: 1 }, items: [{ serviceId: before.services[0].id, qty: 1 }], advance: 99999 } });
  ok(r.status === 409 && r.json.error === 'overpaid', 'advance above the order total refused', JSON.stringify(r.json));
  r = await post('/api/counter/save', { draft: { intent: 'new_order', customer: { id: 1 }, items: [{ serviceId: before.services[0].id, qty: 1 }], dueDate: '2026-02-30' } });
  ok(r.status === 400 && r.json.fields.includes('due'), 'impossible date refused', JSON.stringify(r.json));
  r = await post('/api/counter/save', { draft: { intent: 'new_order', customer: { id: 1 }, items: [{ serviceId: before.services[0].id, qty: 1, price: 1e300 }] } });
  ok(r.status === 400 && r.json.fields.includes('items'), 'absurd price refused', JSON.stringify(r.json));
  r = await post('/api/counter/save', { draft: { intent: 'measurement', customer: { id: 1 }, garment: 'blouse', values: { chest: 34, hip: 300 } } });
  ok(r.status === 400 && r.json.fields.includes('values'), 'one bad measurement refuses the lot, nothing dropped quietly', JSON.stringify(r.json));
  for (const raw of ['null', '5', '"x"']) {
    r = await post('/api/counter/save', null, raw);
    ok(r.status === 400 && r.json.error === 'nothing_to_save', `body ${raw} is refused cleanly`, JSON.stringify(r.json));
  }
  r = await post('/api/counter/understand', { text: 5 });
  ok(r.status === 200, 'a number as text is read, not a crash');

  // Other websites cannot change the shop's data
  let x = await fetch(`${BASE}/api/sample-data`, { method: 'PUT', headers: { 'content-type': 'text/plain' }, body: '{}' });
  ok(x.status === 415, 'reset without JSON refused', String(x.status));
  x = await fetch(`${BASE}/api/counter/save`, { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' }, body: '{}' });
  ok(x.status === 403, 'cross-site post refused', String(x.status));
  x = await fetch(`${BASE}/api/transcriptions`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' });
  ok(x.status === 415, 'transcriptions take only audio', String(x.status));
  x = await fetch(`${BASE}/`);
  ok(x.headers.get('x-frame-options') === 'DENY', 'page cannot be framed');

  r = await post('/api/counter/save', { draft: { intent: 'new_order', customer: { id: 1 }, items: [{ serviceId: before.services[0].id, qty: 1 }], dueDate: '2026-13-45' } });
  ok(r.status === 400 && r.json.fields.includes('due'), 'nonsense date refused cleanly, not a crash', JSON.stringify(r.json));

  // A single measurement said again keeps the others
  const m0 = before.measurements.find((m) => m.garment === 'blouse');
  r = await post('/api/counter/save', { draft: { intent: 'measurement', customer: { id: m0.customerId }, garment: 'blouse', unit: m0.unit, values: { length: 15 } } });
  const m1 = r.json.measurements?.find((m) => m.customerId === m0.customerId && m.garment === 'blouse');
  ok(r.status === 200 && m1.values.length === 15 && Object.keys(m1.values).length === Object.keys({ ...m0.values, length: 15 }).length, 'one field updated, the rest kept', JSON.stringify(m1));

  // Undo removes a just-made order and its advance; an older order cannot be undone
  const made = await post('/api/counter/save', { draft: { intent: 'new_order', customer: { id: 1 }, items: [{ serviceId: before.services[0].id, qty: 1 }], advance: 100 } });
  const madeId = made.json.reply.params.id;
  const money0 = made.json.collectedToday;
  r = await post('/api/counter/save', { draft: { intent: 'undo_order', orderId: madeId } });
  ok(r.status === 200 && r.json.reply.key === 'rUndone' && !r.json.orders.some((o) => o.id === madeId) && r.json.collectedToday === money0 - 100, 'undo removes the order and its advance', JSON.stringify(r.json.reply));
  r = await post('/api/counter/save', { draft: { intent: 'undo_order', orderId: delivered.id } });
  ok(r.status === 409, 'an old order cannot be undone', JSON.stringify(r.json));

  // A short correction to an open card changes only that field; a new instruction starts a new card
  const card = (await post('/api/counter/understand', { text: 'Lakshmi two blouses ready Friday advance 300' })).json.draft;
  r = await post('/api/counter/understand', { text: 'advance 500', current: card });
  ok(r.json.draft.advance === 500 && r.json.draft.items[0].qty === 2 && r.json.draft.dueDate === card.dueDate && r.json.changed?.includes('advance'), 'voice correction changes one field', JSON.stringify(r.json));
  r = await post('/api/counter/understand', { text: 'Wednesday', current: { ...card, intent: 'edit_order', orderId: 1 } });
  ok(r.json.draft.intent === 'edit_order' && r.json.draft.orderId === 1 && r.json.changed?.includes('dueDate'), 'an edit card takes voice corrections too', JSON.stringify(r.json));
  r = await post('/api/counter/understand', { text: 'Meena paid 500', current: card });
  ok(r.json.draft.intent === 'payment' && !r.json.changed, 'a new instruction is not a correction', JSON.stringify(r.json.draft));

  // Ask panel: every answer is worked out from the data
  const sAsk = JSON.parse((await get('/api/state')).body);
  const ask = async (text) => (await post('/api/counter/understand', { text })).json.draft;
  const serverToday = (await ask('any trials today')).answer?.params.date;
  d = await ask('how much this week');
  const weekSum = d.answer?.params.amount;
  ok(d.question?.kind === 'money' && d.answer?.key === 'rMoney' && weekSum === d.answer.params.cash + d.answer.params.upi + d.answer.params.card, 'money this week with its cash/UPI/card split', JSON.stringify(d.answer));
  d = await ask('which tailor has most work');
  ok(d.answer?.key === 'rTailorLoad' && d.answer.rows.length >= 2 && d.answer.rows[0].value >= d.answer.rows[1].value, 'tailor workload, most first', JSON.stringify(d.answer));
  d = await ask('where is order 2');
  const o2 = sAsk.orders.find((y) => y.id === 2);
  ok(d.answer?.key === 'rOrderStatus' && d.answer.params.status === o2.status && d.answer.params.balance === o2.balance && d.answer.orderIds[0] === 2, 'where is order 2', JSON.stringify(d.answer));
  d = await ask('where is order 999');
  ok(d.answer?.key === 'rNoOrder', 'an order that does not exist', JSON.stringify(d.answer));
  d = await ask('which orders are late');
  const lateIds = sAsk.orders.filter((y) => !['delivered', 'cancelled', 'ready'].includes(y.status) && y.dueDate && y.dueDate < serverToday).map((y) => y.id);
  ok(serverToday && d.answer?.key === 'rLate' && d.answer.orderIds.join() === lateIds.join(), 'late orders listed', JSON.stringify({ answer: d.answer, lateIds }));
  d = await ask('what has Lakshmi ordered');
  ok(d.answer?.key === 'rHistory' && d.answer.params.n === sAsk.orders.filter((y) => y.customerId === d.customer?.id && y.status !== 'cancelled').length, "a customer's history", JSON.stringify(d.answer));
  d = await ask('best customers');
  ok(d.answer?.key === 'rTopCustomers' && d.answer.rows.length <= 5 && d.answer.rows.every((row, i, a) => i === 0 || a[i - 1].value >= row.value), 'best customers, top 5, largest first', JSON.stringify(d.answer));
  d = await ask('how many orders in hand');
  ok(d.answer?.key === 'rInProgress' && d.answer.params.n === sAsk.orders.filter((y) => !['delivered', 'cancelled'].includes(y.status)).length, 'orders in hand', JSON.stringify(d.answer));
  d = await ask('how many blouses this month');
  ok(d.answer?.key === 'rGarmentCount' && d.answer.params.key === 'blouse', 'how many blouses this month', JSON.stringify(d.answer));
  d = await ask('who is Meena');
  ok(d.answer?.key === 'rNotSure', 'a question it cannot place gets an honest "not sure"', JSON.stringify(d.answer));
  d = await ask('is Meena order ready');
  const meenaOpen = sAsk.orders.find((y) => y.customerId === d.customer?.id && !['delivered', 'cancelled'].includes(y.status));
  ok(d.answer?.key === 'rOrderStatus' && d.answer.orderIds[0] === meenaOpen?.id, "order status by the customer's name", JSON.stringify(d.answer));
  d = await ask('which ready orders are not picked up');
  ok(d.answer?.key === 'rNotPicked' && d.answer.orderIds.every((id) => sAsk.orders.find((y) => y.id === id)?.status === 'ready'), 'ready orders not picked up', JSON.stringify(d.answer));

  // A malformed address must not stop the server
  for (const bad of ['/%', '/%E0%A4%A', '/api/%']) ok([400, 404].includes((await get(bad)).status), `malformed ${bad} answered`);
  ok((await get('/api/health')).status === 200, 'server still up after malformed addresses');

  const after = JSON.parse((await get('/api/state')).body);
  ok(JSON.stringify(before.orders) === JSON.stringify(after.orders), 'refusals saved nothing');

  // Discount, final price, trial date and tailor on a new order
  let s3 = JSON.parse((await get('/api/state')).body);
  const blouse = s3.services.find((s) => s.key === 'blouse');
  const ravi = s3.tailors.find((t) => t.name === 'Ravi');
  ok(s3.tailors.length >= 2 && ravi && s3.owner?.pinSet === false, 'tailors and owner state present', JSON.stringify({ tailors: s3.tailors, owner: s3.owner }));
  r = await post('/api/counter/save', { draft: { intent: 'new_order', customer: { id: 1 }, items: [{ serviceId: blouse.id, qty: 2 }], discount: 50, trialDate: '2027-01-10', tailorName: 'ravi' } });
  let o = r.json.orders?.find((x) => x.id === r.json.reply?.params.id);
  ok(r.status === 200 && o.discount === 50 && o.total === blouse.price * 2 - 50 && o.trialDate === '2027-01-10' && o.tailorId === ravi.id && o.tailor === 'Ravi',
    'order with discount, trial date and tailor', JSON.stringify(o));
  r = await post('/api/counter/save', { draft: { intent: 'new_order', customer: { id: 1 }, items: [{ serviceId: blouse.id, qty: 2 }], finalPrice: 650 } });
  o = r.json.orders?.find((x) => x.id === r.json.reply?.params.id);
  ok(r.status === 200 && o.total === 650 && o.discount === blouse.price * 2 - 650, 'final price sets the discount', JSON.stringify(o));
  r = await post('/api/counter/save', { draft: { intent: 'new_order', customer: { id: 1 }, items: [{ serviceId: blouse.id, qty: 1 }], discount: blouse.price + 1 } });
  ok(r.status === 400 && r.json.fields.includes('discount'), 'discount above the total refused', JSON.stringify(r.json));
  const madeOrder = o.id;

  // Menswear: a shirt and pant order, and pant measurements with men's fields
  d = (await post('/api/counter/understand', { text: 'Arjun 2 shirts 1 pant Saturday advance 500' })).json.draft;
  ok(d.intent === 'new_order' && d.customer?.name === 'Arjun Mehta' && d.items.map((i) => `${i.key}x${i.qty}`).join() === 'shirtx2,pantx1', "men's order understood", JSON.stringify(d));
  d = (await post('/api/counter/understand', { text: 'Arjun pant waist 34 length 40 seat 40 thigh 24 knee 18 mohri 15' })).json.draft;
  r = await post('/api/counter/save', { draft: d });
  const pantM = r.json.measurements?.find((m) => m.garment === 'pant');
  ok(r.status === 200 && pantM?.values.thigh === 24 && pantM.values.knee === 18 && pantM.values.bottom === 15 && pantM.values.hip === 40, "men's pant measurements saved", JSON.stringify(pantM ?? r.json));
  const shirtSvc = JSON.parse((await get('/api/state')).body).services.find((s) => s.key === 'shirt');
  ok(shirtSvc?.wear === 'men' && shirtSvc.fields.join() === 'chest,waist,length,shoulder,sleeve,neck', 'garments carry wear and their measurement fields', JSON.stringify(shirtSvc));

  // "Same as last time" copies the customer's last order at today's prices; a tailor named is put on the card
  d = (await post('/api/counter/understand', { text: 'Lakshmi same as last time' })).json.draft;
  const lastL = JSON.parse((await get('/api/state')).body).orders.filter((y) => y.customerId === d.customer?.id && y.status !== 'cancelled').sort((a, b) => b.id - a.id)[0];
  ok(d.intent === 'new_order' && d.repeat && d.repeatOf === lastL?.id && d.items.length === lastL.items.length && !d.missing.includes('items'), 'repeat order copies the last one', JSON.stringify(d));
  d = (await post('/api/counter/understand', { text: 'Lakshmi two blouses Friday, Ravi will stitch' })).json.draft;
  ok(d.tailorId === ravi.id && d.customer?.name?.startsWith('Lakshmi'), 'tailor named in the sentence is on the card', JSON.stringify(d));

  // Tailors: add one, assign, unassign
  r = await post('/api/counter/save', { draft: { intent: 'add_tailor', name: 'Anil' } });
  ok(r.status === 200 && r.json.tailors.some((t) => t.name === 'Anil'), 'tailor added');
  r = await post('/api/counter/save', { draft: { intent: 'add_tailor', name: 'anil' } });
  ok(r.status === 409 && r.json.error === 'tailor_exists', 'same tailor twice refused');
  const anil = r.json.tailors?.find((t) => t.name === 'Anil') ?? JSON.parse((await get('/api/state')).body).tailors.find((t) => t.name === 'Anil');
  r = await post('/api/counter/save', { draft: { intent: 'assign_tailor', orderId: madeOrder, tailorId: anil.id } });
  ok(r.status === 200 && r.json.orders.find((x) => x.id === madeOrder).tailor === 'Anil' && r.json.tailors.find((t) => t.id === anil.id).open === 1, 'order given to a tailor, open count shown');
  r = await post('/api/counter/save', { draft: { intent: 'assign_tailor', orderId: madeOrder, tailorId: null } });
  ok(r.status === 200 && r.json.orders.find((x) => x.id === madeOrder).tailorId === null, 'tailor taken off the order');

  // WhatsApp marked as sent, and the order's timeline
  r = await post('/api/counter/save', { draft: { intent: 'mark_notified', orderIds: [madeOrder] } });
  ok(r.status === 200 && r.json.reply.params.n === 1 && r.json.orders.find((x) => x.id === madeOrder).notifiedOn, 'WhatsApp marked as sent');
  const hist = JSON.parse((await get(`/api/orders/${madeOrder}/history`)).body).events.map((e) => e.action);
  ok(hist[0] === 'order.create' && hist.includes('order.tailor') && hist.includes('order.notified'), 'order timeline in order', JSON.stringify(hist));

  // A photo: uploaded, served, removed; only images are taken
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  x = await fetch(`${BASE}/api/orders/${madeOrder}/photos`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: png });
  const withPhoto = await x.json();
  const ph = withPhoto.orders?.find((y) => y.id === madeOrder)?.photos?.[0];
  ok(x.status === 200 && ph?.url, 'photo uploaded', JSON.stringify(withPhoto.error ?? ph));
  x = await fetch(BASE + ph.url);
  ok(x.status === 200 && x.headers.get('content-type') === 'image/png' && (await x.arrayBuffer()).byteLength === png.length, 'photo served back');
  ok((await get('/photos/..%2f..%2fpackage.json')).status === 404, 'photo path traversal blocked');
  x = await fetch(`${BASE}/api/orders/${madeOrder}/photos`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' });
  ok(x.status === 415, 'only images are taken as photos');
  r = await post('/api/counter/save', { draft: { intent: 'remove_photo', photoId: ph.id } });
  ok(r.status === 200 && r.json.orders.find((y) => y.id === madeOrder).photos.length === 0 && (await get(ph.url)).status === 404, 'photo removed, file gone');

  // Owner PIN: protects prices, edits, backup and reset; staff actions still work
  r = await post('/api/counter/save', { draft: { intent: 'set_pin', pin: '12' } });
  ok(r.status === 400, 'a too-short PIN is refused');
  r = await post('/api/counter/save', { draft: { intent: 'set_pin', pin: '4321' } });
  ok(r.status === 200 && r.json.owner.pinSet === true, 'PIN set');
  ok(!JSON.stringify(r.json).includes('4321'), 'the PIN never comes back');
  r = await post('/api/counter/save', { draft: { intent: 'set_price', serviceId: blouse.id, price: 999 } });
  ok(r.status === 403 && r.json.error === 'pin_needed', 'price change needs the PIN');
  const pinPost = (p, body, pin, method = 'POST') => fetch(BASE + p, { method, headers: { 'content-type': 'application/json', 'x-owner-pin': pin }, body: JSON.stringify(body) }).then(async (y) => ({ status: y.status, json: await y.json() }));
  ok((await pinPost('/api/counter/save', { draft: { intent: 'set_price', serviceId: blouse.id, price: 999 } }, '0000')).status === 403, 'a wrong PIN is refused');
  ok((await pinPost('/api/counter/save', { draft: { intent: 'set_price', serviceId: blouse.id, price: blouse.price } }, '4321')).status === 200, 'the right PIN works');
  ok((await post('/api/sample-data', {}, undefined, 'PUT')).status === 403, 'reset needs the PIN');
  ok((await get('/api/backup')).status === 403, 'backup needs the PIN');
  r = await post('/api/counter/save', { draft: { intent: 'payment', orderId: madeOrder, amount: 10 } });
  ok(r.status === 200, 'staff can still take payments with a PIN set');

  // Backup and restore bring everything back
  x = await fetch(`${BASE}/api/backup`, { headers: { 'x-owner-pin': '4321' } });
  const backupText = await x.text();
  ok(x.status === 200 && /attachment; filename="vyaparihelp-backup-\d{4}-\d{2}-\d{2}\.json"/.test(x.headers.get('content-disposition')), 'backup downloads as a file');
  const before5 = JSON.parse((await get('/api/state')).body);
  await pinPost('/api/sample-data', {}, '4321', 'PUT');
  ok(JSON.parse((await get('/api/state')).body).orders.length === SEED.orders, 'reset with the PIN works');
  x = await fetch(`${BASE}/api/backup`, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-owner-pin': '4321' }, body: backupText });
  const restored = await x.json();
  ok(x.status === 200 && restored.orders.length === before5.orders.length && restored.payments.length === before5.payments.length
    && restored.orders.find((y) => y.id === madeOrder)?.discount === before5.orders.find((y) => y.id === madeOrder)?.discount, 'restore brings the data back', String(x.status));
  x = await fetch(`${BASE}/api/backup`, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-owner-pin': '4321' }, body: '{"hello":1}' });
  ok(x.status === 400, 'a file that is not a backup is refused');
  ok((await pinPost('/api/counter/save', { draft: { intent: 'clear_pin' } }, '4321')).json.owner?.pinSet === false, 'PIN removed');

  // A backup naming a photo file outside the photo folder is refused; an empty one too
  const bk = JSON.parse(backupText);
  bk.data.photos = [{ id: 99, order_id: bk.data.orders[0].id, file: '../decoy.txt', taken_on: '2026-01-01' }];
  x = await fetch(`${BASE}/api/backup`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(bk) });
  ok(x.status === 400, 'a backup with a bad photo file name is refused', String(x.status));
  x = await fetch(`${BASE}/api/backup`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app: 'VyapariHelp', data: { services: [], customers: [], orders: [] } }) });
  ok(x.status === 400, 'an empty backup is refused', String(x.status));



  // Handing over with money due needs a deliberate yes; the debt then still counts
  let s2 = JSON.parse((await get("/api/state")).body);
  // (one who owes on this order alone, so the payment below can only be for it)
  const owesOn = (o) => s2.orders.filter((x) => x.customerId === o.customerId && x.status !== 'cancelled' && x.balance > 0).length;
  const owing = s2.orders.find((o) => !['delivered', 'cancelled'].includes(o.status) && o.balance > 0 && owesOn(o) === 1);
  r = await post('/api/counter/save', { draft: { intent: 'status', orderId: owing.id, status: 'delivered' } });
  ok(r.status === 409 && r.json.error === 'still_owed' && r.json.balance === owing.balance, 'delivering with money due asks first', JSON.stringify(r.json));
  r = await post('/api/counter/save', { draft: { intent: 'status', orderId: owing.id, status: 'delivered', allowOwed: true } });
  ok(r.status === 200, 'deliver anyway when confirmed', JSON.stringify(r.json.reply ?? r.json));
  d = (await post('/api/counter/understand', { text: `How much does ${owing.customer.split(' ')[0]} owe?` })).json.draft;
  ok(d.answer?.params.amount >= owing.balance, 'a delivered order still unpaid is still owed', JSON.stringify(d.answer));
  r = await post('/api/counter/save', { draft: { intent: 'payment', customer: { id: owing.customerId }, amount: owing.balance } });
  ok(r.status === 200 && r.json.reply.params.id === owing.id && r.json.reply.params.balance === 0, 'paying later settles the delivered order', JSON.stringify(r.json.reply ?? r.json));

  // A payment taken today can be undone; it leaves the day's total and the order owes again
  const payId = r.json.reply.params.paymentId;
  ok(Number.isInteger(payId) && r.json.payments.some((p) => p.id === payId && p.amount === owing.balance), 'payment reply and list carry the payment', String(payId));
  const cash0 = r.json.collectedToday;
  r = await post('/api/counter/save', { draft: { intent: 'undo_payment', paymentId: payId } });
  ok(r.status === 200 && r.json.reply.key === 'rPaymentUndone' && r.json.collectedToday === cash0 - owing.balance
    && r.json.orders.find((o) => o.id === owing.id).balance === owing.balance, 'payment undone', JSON.stringify(r.json.reply ?? r.json));
  const oldPay = r.json.payments.find((p) => p.paidOn !== r.json.payments[0].paidOn) ?? r.json.payments.at(-1);
  r = await post('/api/counter/save', { draft: { intent: 'undo_payment', paymentId: oldPay.id } });
  ok(r.status === 409 && r.json.error === 'too_old', 'an older payment cannot be undone', JSON.stringify(r.json));
  // ...not even by a request that claims the old payment's day is today
  const farBack = r.json.payments?.find((p) => p.paidOn < new Date(Date.parse(`${serverToday}T00:00:00Z`) - 2 * 864e5).toISOString().slice(0, 10))
    ?? JSON.parse((await get('/api/state')).body).payments.find((p) => p.paidOn < new Date(Date.parse(`${serverToday}T00:00:00Z`) - 2 * 864e5).toISOString().slice(0, 10));
  r = await post('/api/counter/save', { today: farBack?.paidOn, draft: { intent: 'undo_payment', paymentId: farBack?.id } });
  ok(farBack && r.status === 409 && r.json.error === 'too_old', 'a made-up "today" cannot undo an old payment', JSON.stringify({ farBack, res: r.json }));

  // Edit an order: new customer and items; the total cannot drop below what was paid
  s2 = JSON.parse((await get("/api/state")).body);
  const paidOrder = s2.orders.find((o) => o.status !== 'cancelled' && o.paid > 0);
  const cheap = [...s2.services].sort((a, b) => a.price - b.price)[0];
  r = await post('/api/counter/save', { draft: { intent: 'edit_order', orderId: paidOrder.id, customer: { id: paidOrder.customerId }, items: [{ serviceId: cheap.id, qty: 1, price: 1 }] } });
  ok(r.status === 409 && r.json.error === 'below_paid' && r.json.paid === paidOrder.paid, 'edit cannot drop the total below what was paid', JSON.stringify(r.json));
  const other = s2.customers.find((c) => c.id !== paidOrder.customerId);
  r = await post('/api/counter/save', { draft: { intent: 'edit_order', orderId: paidOrder.id, customer: { id: other.id }, items: [{ serviceId: s2.services[0].id, qty: 3 }], dueDate: '2027-01-15' } });
  const edited = r.json.orders?.find((o) => o.id === paidOrder.id);
  ok(r.status === 200 && r.json.reply.key === 'rEdited' && edited.customerId === other.id && edited.items[0].qty === 3 && edited.dueDate === '2027-01-15' && edited.paid === paidOrder.paid,
    'order edited, payments kept', JSON.stringify(edited));

  // The owner changes a price; orders already taken keep theirs
  const svc = s2.services[0];
  r = await post('/api/counter/save', { draft: { intent: 'set_price', serviceId: svc.id, price: svc.price + 50 } });
  ok(r.status === 200 && r.json.services.find((s) => s.id === svc.id).price === svc.price + 50
    && r.json.orders.find((o) => o.id === paidOrder.id).items[0].price === svc.price, 'price changed, old orders keep theirs', JSON.stringify(r.json.reply ?? r.json));
  r = await post('/api/counter/save', { draft: { intent: 'set_price', serviceId: svc.id, price: -5 } });
  ok(r.status === 400, 'a negative price is refused');


  // No speech engine is set up: transcribe says which one is missing
  const tr = await fetch(`${BASE}/api/transcriptions?lang=te`, { method: 'POST', headers: { 'content-type': 'audio/webm' }, body: new Uint8Array(10) });
  const trb = await tr.json();
  ok(tr.status === 503 && trb.error === 'local_speech_not_set', 'transcribe off', JSON.stringify(trb));
  const ts = await fetch(`${BASE}/api/transcriptions?lang=te&engine=cloud`, { method: 'POST', headers: { 'content-type': 'audio/webm' }, body: new Uint8Array(10) });
  const tsb = await ts.json();
  ok(ts.status === 503 && tsb.error === 'sarvam_not_set' && /SARVAM_API_KEY/.test(tsb.message), 'Sarvam off without a key', JSON.stringify(tsb));

  // Reset
  r = await post('/api/sample-data', {}, undefined, 'PUT');
  ok(r.status === 200 && r.json.orders.length === SEED.orders && r.json.customers.length === SEED.customers, 'reset restores demo data');

  // Last, because it locks PIN checks for a minute.
  // Wrong PINs: five in a row lock PIN checks for a minute
  await post('/api/counter/save', { draft: { intent: 'set_pin', pin: '2468' } });
  const tries = [];
  for (let i = 0; i < 6; i++) tries.push((await pinPost('/api/counter/save', { draft: { intent: 'set_price', serviceId: blouse.id, price: 999 } }, '0000')).status);
  ok(tries.slice(0, 5).every((s) => s === 403) && tries[5] === 429, 'five wrong PINs lock the PIN for a while', tries.join());
  ok((await pinPost('/api/counter/save', { draft: { intent: 'set_price', serviceId: blouse.id, price: blouse.price } }, '2468')).status === 429, 'even the right PIN waits during the lock');

  ok(!/server_error|TypeError|ReferenceError/.test(log), 'no server errors logged', log);
} finally {
  child.kill();
  await new Promise((res) => child.on('exit', res));
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
