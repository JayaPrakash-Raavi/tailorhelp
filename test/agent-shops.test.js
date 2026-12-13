// The assistant in the other kinds of shop, and the checks the app keeps on what the model does.
// A stand-in plays Sarvam's chat model and makes, on cue, each mistake the real one has been seen to
// make: talking of a sale without taking it down, a total of its own, tea for coffee, a tick nobody
// asked for, the wrong language, "anything else?". What is saved and said must be right all the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const appDir = path.join(import.meta.dirname, '..');
const APP = 3588, MODEL = 3589;
const NOTE = '[Note from the app';

// What the "model" does, by what the person said: one move for each time it is asked within that turn.
//   ['call', tool, args]   ['calls', [tool, args], [tool, args]]   ['say', words]
// When the moves run out it "speaks" by repeating what its tools told it in this turn ("TOLD ...").
// "$C" is the customerId and "$O" the orderId in the latest tool result; "@Soap" is that item's itemId.
// A key ending in … stands for any sentence that begins that way.
const SCRIPT = {
  // ---- a kirana store
  'two soaps and half kg sugar': [['call', 'new_order', { items: [{ itemId: '@Soap', qty: 2 }, { itemId: '@Sugar (kg)', qty: 0.5 }] }]],
  '100 rupees of sugar': [['call', 'new_order', { items: [{ itemId: '@Sugar (kg)', rupees: 100 }] }]],
  '100 rupees of soap': [['call', 'new_order', { items: [{ itemId: '@Soap', rupees: 100 }] }]],
  'half a soap': [['call', 'new_order', { items: [{ itemId: '@Soap', qty: 0.5 }] }]],
  'Ravi one kg rice on credit': [['call', 'search_customers', { query: 'Ravi' }], ['call', 'new_order', { newCustomerName: 'Ravi', items: [{ itemId: '@Rice (kg)', qty: 1 }], onCredit: true }]],
  'how is the shop doing': [['call', 'shop_summary', {}]],
  // a sum on credit with no items: the model first works items out from it ("8.333 kg rice"), and is sent back
  'Ravi 500 udhaar': [['call', 'search_customers', { query: 'Ravi' }], ['call', 'new_order', { customerId: '$C', customerName: 'Ravi', items: [{ itemId: '@Rice (kg)', rupees: 500 }], onCredit: true }],
    ['call', 'new_order', { customerId: '$C', customerName: 'Ravi', creditAmount: 500 }]],
  'two biscuits for Ravi': [['call', 'search_customers', { query: 'Ravi' }], ['call', 'new_order', { items: [{ itemId: '@Biscuits', qty: 2 }] }]],
  'three eggs for Meena': [['call', 'search_customers', { query: 'Meena' }], ['call', 'new_order', { items: [{ itemId: '@Egg', qty: 3 }] }]],
  'Sita wants one salt': [['call', 'new_order', { customerName: 'Sita', items: [{ itemId: '@Salt (packet)', qty: 1 }] }]],
  'Ravi two kg sugar paid 50 by upi': [['call', 'search_customers', { query: 'Ravi' }], ['call', 'new_order', { customerId: '$C', customerName: 'Ravi', items: [{ itemId: '@Sugar (kg)', qty: 2 }], advance: 50, paidBy: 'upi' }]],
  'how much is half a kilo of sugar?': [['call', 'price_of', { items: [{ itemId: '@Sugar (kg)', qty: 0.5 }] }]],
  'half kg sugar': [['call', 'price_of', { items: [{ itemId: '@Sugar (kg)', qty: 0.5 }] }], ['call', 'new_order', { items: [{ itemId: '@Sugar (kg)', qty: 0.5 }] }]],
  'two soaps and one kg rice': [['say', 'Okay, two soaps and a kilo of rice. Shall I save it?']],
  'what does one soap cost?': [['say', 'One soap is 55 rupees.'], ['call', 'price_of', { items: [{ itemId: '@Soap', qty: 1 }] }]],
  'what is the price of sugar?': [['say', 'Sugar is 45 rupees a kilo. Is there anything else you need?']],
  'चीनी का दाम क्या है?': [['say', 'Sugar is 45 rupees a kilo.'], ['say', 'चीनी ₹45 किलो है। और कुछ चाहिए?']],
  'one egg': [['call', 'new_order', { items: [{ itemId: '@Egg', qty: 1 }] }]],
  okay: [['say', 'One egg for 7 rupees, for the walk-in customer.']],
  'two soaps': [['call', 'new_order', { items: [{ itemId: '@Soap', qty: 2 }] }]],
  'one kg rice': [['say', 'Sure, one kilo of rice.'], ['say', 'Okay, one kilo of rice. Shall I save it?']],
  'three soaps': [['call', 'new_order', { items: [{ itemId: '@Soap', qty: 2 }] }], ['call', 'new_order', { items: [{ itemId: '@Soap', qty: 3 }] }]],
  'add Kiran and give him two soaps': [['calls', ['add_customer', { name: 'Kiran', phone: '90000 00009' }], ['new_order', { newCustomerName: 'Kiran', items: [{ itemId: '@Soap', qty: 2 }] }]]],
  'add ragi at 60 rupees a kilo': [['call', 'add_price_item', { name: 'Ragi', price: 60, unit: 'kg' }]],
  'half kg ragi': [['say', 'Half a kilo of ragi. Shall I save it?']],
  'Ravi one soap': [['call', 'search_customers', { query: 'Ravi' }], ['call', 'new_order', { customerId: '$C', customerName: 'Ravi', items: [{ itemId: '@Soap', qty: 1 }] }]],
  'change soap to 45': [['call', 'change_price', { itemId: '@Soap', price: 45 }]],
  'find Ravi then save it': [['call', 'search_customers', { query: 'Ravi' }], ['call', 'confirm_save', {}]],
  'yes and add one more soap': [['say', 'Okay.']],
  'दो साबुन': [['call', 'new_order', { items: [{ itemId: '@Soap', qty: 2 }] }], ['say', 'दो साबुन, कुल ₹80। Shall I save it?']],
  'yes please': [['say', 'One egg for 7 rupees. Shall I save it?']],
  sure: [['say', 'Shall I save it?']],
  // ---- a tiffin centre
  'two dosa': [['call', 'new_order', { items: [{ itemId: '@Dosa', qty: 2 }], details: { parcel: true } }]],
  'two dosa parcel': [['call', 'new_order', { items: [{ itemId: '@Dosa', qty: 2 }] }]],
  'two dosa one coffee': [['call', 'new_order', { items: [{ itemId: '@Dosa', qty: 2 }, { itemId: '@Tea', qty: 1 }] }], ['call', 'new_order', { items: [{ itemId: '@Dosa', qty: 2 }, { itemId: '@Coffee', qty: 1 }] }]],
  'டேபிள் நாலுக்கு ரெண்டு தோசை ஒரு காபி': [['say', 'சரி, சேமிக்கட்டுமா?']],
  'table 4 two dosa': [['call', 'new_order', { items: [{ itemId: '@Dosa', qty: 2 }] }]],
  'table 4 two dosa for table 6': [['call', 'new_order', { items: [{ itemId: '@Dosa', qty: 2 }], details: { table: '6' } }]],
  // ---- a phone repairer
  'Ravi Redmi Note 10 screen replacement…': [['call', 'search_customers', { query: 'Ravi' }],
    ['call', 'new_order', { newCustomerName: 'Ravi', items: [{ itemId: '@Screen replacement', qty: 1 }], advance: 500, details: { device: 'Redmi Note 10' } }]],
  // ---- a mechanic
  'whose bike is 1234': [['call', 'list_orders', { search: '1234' }]],
  'it is urgent': [['call', 'edit_order', { orderId: '$O', details: { urgent: true } }]],
  'note the problem as brake noise': [['call', 'edit_order', { orderId: '$O', details: { problem: 'brake noise', urgent: false } }]],
  'it is not urgent any more': [['call', 'edit_order', { orderId: '$O', details: { urgent: false } }]],
  'add a note that the chain is loose': [['call', 'edit_order', { orderId: '$O', details: { problem: 'chain loose' } }], ['say', 'I have added chain loose to order 1. Shall I save it?']],
  'and the horn too': [['say', 'I have added the horn to the order. Shall I save it?'], ['say', 'I have added the horn too. Shall I save it?']],
  'Kiran puncture bike number TS 08 EF 4321 urgent': [['call', 'search_customers', { query: 'Kiran' }], ['call', 'new_order', { newCustomerName: 'Kiran', items: [{ itemId: '@Puncture', qty: 1 }] }]],
};
const asked = []; // every request the app made to the model
const turns = new Map(); // how many times the model has been asked in the turn that began with these words

const model = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (b) => { raw += b; });
  req.on('end', () => {
    const body = JSON.parse(raw);
    asked.push(body);
    const system = body.messages[0].content;
    const at = body.messages.findLastIndex((m) => m.role === 'user' && !m.content.startsWith(NOTE));
    const person = body.messages[at]?.content ?? '';
    if (at === body.messages.length - 1) turns.delete(person); // a new turn: its script starts again
    const n = turns.get(person) ?? 0;
    turns.set(person, n + 1);
    const toolTexts = body.messages.filter((m) => m.role === 'tool').map((m) => m.content);
    const latest = (re) => { for (const t of toolTexts.toReversed()) { const m = t.match(re); if (m) return Number(m[1]); } return 0; };
    const itemId = (name) => Number(system.match(new RegExp(`\\n(\\d+)\\|${name.replace(/[()]/g, '\\$&')}[| ]`))?.[1] ?? 0);
    const fill = (v) => JSON.parse(JSON.stringify(v).replaceAll('"$C"', String(latest(/"customerId":(\d+)/))).replaceAll('"$O"', String(latest(/"orderId":(\d+)/)))
      .replace(/"@([^"]+)"/g, (_, name) => String(itemId(name))));
    const key = Object.keys(SCRIPT).find((k) => person === k || (k.endsWith('…') && person.startsWith(k.slice(0, -1))));
    const move = SCRIPT[key]?.[n];
    let message;
    if (move?.[0] === 'say') message = { role: 'assistant', content: move[1] };
    else if (move) {
      const calls = move[0] === 'calls' ? move.slice(1) : [move.slice(1)];
      message = { role: 'assistant', content: '', tool_calls: calls.map(([name, args], i) => ({ id: `call-${asked.length}-${i}`, type: 'function', function: { name, arguments: JSON.stringify(fill(args ?? {})) } })) };
    } else {
      const told = body.messages.slice(at).filter((m) => m.role === 'tool').map((m) => m.content).join(' ;; ');
      message = { role: 'assistant', content: told ? `TOLD ${told}` : 'Hello.' };
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }] }));
  });
});

// A server with sign-in on and the stand-in as its model; each kind of shop signs up as its own owner.
async function start() {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-agent-shops-'));
  const { SINGLE_SHOP, ...env } = process.env;
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: appDir,
    env: { ...env, PORT: String(APP), DATA_DIR: dataDir, TZ: 'Asia/Kolkata', WHISPER_URL: '', OLLAMA_URL: '', GEMINI_API_KEY: '', AGENT: '', AGENT_DEBUG: '', SARVAM_API_KEY: 'test-key', SARVAM_URL: `http://127.0.0.1:${MODEL}` },
  });
  let out = '';
  child.stdout.on('data', (b) => { out += b; });
  child.stderr.on('data', (b) => { out += b; });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${out}`)), 10_000);
    child.stdout.on('data', () => { if (out.includes(`localhost:${APP}`)) { clearTimeout(timer); resolve(); } });
    child.on('exit', () => { clearTimeout(timer); reject(new Error(`server exited:\n${out}`)); });
  });
  const stop = async () => {
    await new Promise((r) => { if (child.exitCode !== null || child.signalCode) r(); else { child.on('exit', r); child.kill(); } });
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  let owners = 0;
  const shop = async (business) => {
    let cookie = '';
    const raw = (p, body, headers = {}, method = 'POST') => fetch(`http://localhost:${APP}${p}`, body === undefined ? { headers: { cookie } }
      : { method, headers: { 'content-type': 'application/json', cookie, ...headers }, body: JSON.stringify(body) });
    const call = async (p, body, headers, method) => {
      const r = await raw(p, body, headers, method);
      const set = r.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      return { status: r.status, json: await r.json().catch(() => ({})) };
    };
    assert.equal((await call('/api/accounts', { phone: `90002${String(10000 + ++owners).slice(-5)}`, pin: '4321', shopName: `Test ${business}`, business, demo: false })).status, 200);
    const say = (text, extra = {}, headers) => call('/api/assistant/messages', { text, lang: 'en', ...extra }, headers);
    // the same turn, told step by step as it happens: the lines of the answer
    const stream = async (text, headers) => {
      const r = await raw('/api/assistant/messages', { text, lang: 'en', stream: true }, headers);
      const type = r.headers.get('content-type') ?? '';
      const textBody = await r.text();
      return { status: r.status, type, lines: type.includes('ndjson') ? textBody.trim().split('\n').map((l) => JSON.parse(l)) : null, json: type.includes('ndjson') ? null : JSON.parse(textBody) };
    };
    return { call, say, stream, state: async () => (await call('/api/state')).json, reset: () => call('/api/assistant/conversation', {}, {}, 'DELETE') };
  };
  return { stop, shop, out: () => out };
}
// what the model was given back by its tools, and the notes the app sent it, since a mark in `asked`
const since = (mark, role) => asked.slice(mark).flatMap((b) => b.messages.filter((m) => m.role === role).map((m) => m.content));
const sheetOf = (o) => (o.sheet ?? []).map((r) => (r.isNote ? `[${r.label}]` : `${r.label} = ${r.value}`)).join(' | ') || '-';

test('The assistant in other kinds of shop: sales, parts of a kilo, what a shop notes, and the checks on the model', async (t) => {
  await new Promise((r) => model.listen(MODEL, r));
  const app = await start();
  try {
    await t.test('a kirana store: a counter sale is taken down as the Counter would, and saved only after a yes', async () => {
      const k = await app.shop('kirana');
      // The model is told this is a shop that sells over the counter, by weight, and what its tools take
      let r = await k.say('hello there');
      assert.equal(r.json.reply, 'Hello.');
      const first = asked.at(-1);
      assert.match(first.messages[0].content, /\d+\|Sugar \(kg\)\|45/);
      assert.match(first.messages[0].content, /walk-in sale/);
      assert.match(first.messages[0].content, /100 grams is 0\.1/);
      const tool = (name) => first.tools.find((x) => x.function.name === name).function;
      assert.deepEqual(Object.keys(tool('new_order').parameters.properties.details.properties), ['delivery', 'address']);
      assert.ok(tool('new_order').parameters.properties.onCredit && tool('new_order').parameters.properties.paidBy && tool('price_of') && !first.tools.some((x) => x.function.name === 'save_measurements'));

      // Two soaps and half a kilo of sugar, nobody named: a walk-in sale, paid in full, to the rupee
      let mark = asked.length;
      r = await k.say('two soaps and half kg sugar');
      assert.deepEqual([r.json.pending, r.json.saved], [['Walk-in: 2 × Soap, 500 g Sugar = ₹103, paid in full'], false]);
      assert.deepEqual(r.json.steps, [{ tool: 'new_order', line: 'Walk-in: 2 × Soap, 500 g Sugar = ₹103, paid in full' }]);
      assert.deepEqual(r.json.heard, { lang: 'en', mixed: false });
      // it is given the amounts in words to read back, so it never works them out itself
      const prepared = JSON.parse(since(mark, 'tool').at(-1));
      assert.deepEqual([prepared.total, prepared.paidNow, prepared.balance, prepared.inWords], [103, 103, 0, ['2 Soap', '500 grams Sugar']]);
      assert.match(prepared.next, /amounts as inWords gives them/);
      assert.equal((await k.state()).orders.length, 0, 'nothing is saved yet');
      r = await k.say('yes');
      assert.deepEqual([r.json.saved, r.json.pending, r.json.steps], [true, null, [{ tool: 'confirm_save', saved: 1 }]]);
      let order = r.json.state.orders.find((o) => o.id === r.json.refs[0].orderId);
      assert.deepEqual([order.customer, order.total, order.paid, order.balance, order.status, order.items.map((i) => i.qty)], ['Walk-in', 103, 103, 0, 'delivered', [2, 0.5]]);

      // Money's worth of something sold loose; and not of something sold whole
      mark = asked.length;
      r = await k.say('100 rupees of sugar');
      assert.deepEqual(r.json.pending, ['Walk-in: 2.222 kg Sugar = ₹100, paid in full']);
      assert.deepEqual(JSON.parse(since(mark, 'tool').at(-1)).inWords, ['100 rupees of Sugar (2.222 kg Sugar)']);
      r = await k.say('no', { answer: 'no' });
      assert.deepEqual([r.json.pending, r.json.saved], [null, false]);
      r = await k.say('100 rupees of soap');
      assert.match(r.json.reply, /Soap is not sold loose by weight or volume/);
      assert.equal(r.json.pending, null);
      r = await k.say('half a soap');
      assert.match(r.json.reply, /Soap is sold whole/);
      assert.deepEqual([r.json.pending, r.json.steps], [null, [{ tool: 'new_order', failed: true }]]);

      // On credit, for someone not saved yet: one step, no separate "add customer"
      r = await k.say('Ravi one kg rice on credit');
      assert.deepEqual(r.json.pending, ['Ravi (new): 1 kg Rice = ₹60, on credit']);
      assert.deepEqual(r.json.steps, [{ tool: 'search_customers', query: 'Ravi', count: 0 }, { tool: 'new_order', line: 'Ravi (new): 1 kg Rice = ₹60, on credit' }]);
      r = await k.say('ok save');
      assert.equal(r.json.saved, true);
      order = r.json.state.orders.find((o) => o.id === r.json.refs[0].orderId);
      assert.deepEqual([order.customer, order.total, order.paid, order.balance, order.status], ['Ravi', 60, 0, 60, 'delivered']);
      const ravi = r.json.state.customers.find((c) => c.name === 'Ravi');
      // What was sold and what money came in are told apart, so cash is never called sales
      mark = asked.length;
      await k.say('how is the shop doing');
      const sum = JSON.parse(since(mark, 'tool').at(-1));
      assert.deepEqual([sum.salesMade, sum.valueOfSales, sum.moneyCollected, sum.collectedByCash, sum.collectedByUpi, sum.collectedByCard, sum.now.totalOwedToShop, sum.now.whoOwesMost],
        [2, 163, 103, 103, 0, 0, 60, [{ customer: 'Ravi', amount: 60 }]]);
      assert.ok(!('ordersTaken' in sum), 'a shop that sells has sales, not orders taken');

      // A sale with nobody named, in a turn where a name was looked up, is for that name: found, or new
      r = await k.say('two biscuits for Ravi');
      assert.deepEqual(r.json.pending, ['Ravi: 2 × Biscuits = ₹20, paid in full']);
      await k.say('no', { answer: 'no' });
      r = await k.say('three eggs for Meena');
      assert.deepEqual(r.json.pending, ['Meena (new): 3 × Egg = ₹21, paid in full']);
      await k.say('no', { answer: 'no' });
      // A name given with no customerId is someone new, never the walk-in customer
      r = await k.say('Sita wants one salt');
      assert.deepEqual(r.json.pending, ['Sita (new): 1 × Salt (packet) = ₹25, paid in full']);
      await k.say('no', { answer: 'no' });
      // Part paid now, by UPI: the rest goes on the customer's account
      r = await k.say('Ravi two kg sugar paid 50 by upi');
      assert.deepEqual(r.json.pending, ['Ravi: 2 kg Sugar = ₹90, paid now ₹50, ₹40 on credit']);
      r = await k.say('yes save it');
      order = r.json.state.orders.find((o) => o.id === r.json.refs[0].orderId);
      assert.deepEqual([order.customerId, order.paid, order.balance, r.json.state.payments.find((p) => p.orderId === order.id).method], [ravi.id, 50, 40, 'upi']);
      assert.equal(r.json.state.customers.filter((c) => c.name === 'Ravi').length, 1);
      // "Ravi 500 udhaar": credit given with no items, never items made up from the sum
      mark = asked.length;
      r = await k.say('Ravi 500 udhaar');
      assert.deepEqual(r.json.pending, ['Ravi: 1 × Goods = ₹500, on credit']);
      assert.ok(since(mark, 'tool').some((c) => /named no items\. Call new_order with creditAmount 500/.test(c)), 'the made-up kilos of rice are sent back');
      r = await k.say('yes save it');
      order = r.json.state.orders.find((o) => o.id === r.json.refs[0].orderId);
      assert.deepEqual([order.customerId, order.total, order.paid, order.balance, order.items.map((i) => [i.key, i.qty, i.price])], [ravi.id, 500, 0, 500, [['goods', 1, 500]]]);

      // A question about price is answered by the app's own sum; nothing is prepared
      mark = asked.length;
      r = await k.say('how much is half a kilo of sugar?');
      assert.deepEqual([r.json.pending, r.json.steps], [null, [{ tool: 'price_of' }]]);
      const cost = JSON.parse(since(mark, 'tool').at(-1));
      assert.deepEqual([cost.lines, cost.total], [[{ item: '500 grams Sugar', pricePerUnit: 45, amount: 23 }], 23]);
      // ...but things said with no question are a sale: the price tool is refused, quietly, and the sale is prepared
      mark = asked.length;
      r = await k.say('half kg sugar');
      assert.deepEqual(r.json.pending, ['Walk-in: 500 g Sugar = ₹23, paid in full']);
      assert.deepEqual(r.json.steps, [{ tool: 'new_order', line: 'Walk-in: 500 g Sugar = ₹23, paid in full' }], 'the refused look-up is not shown as a step');
      assert.ok(since(mark, 'tool').some((c) => /did not ask what it costs/.test(c)));
      await k.say('no', { answer: 'no' });

      // The same thing prepared twice in one turn is a correction of the first, never a second sale
      r = await k.say('three soaps');
      assert.deepEqual(r.json.pending, ['Walk-in: 3 × Soap = ₹120, paid in full']);
      await k.say('no', { answer: 'no' });
      // A customer added and given a sale in one breath is one customer, not two
      r = await k.say('add Kiran and give him two soaps');
      assert.deepEqual(r.json.pending, ['+ Kiran · 90000 00009', 'Kiran (new): 2 × Soap = ₹80, paid in full']);
      r = await k.say('yes');
      assert.equal(r.json.saved, true);
      const kirans = r.json.state.customers.filter((c) => c.name === 'Kiran');
      assert.equal(kirans.length, 1);
      assert.deepEqual(r.json.refs.map((x) => Object.keys(x).filter((key) => key !== 'line')[0]), ['customerId', 'orderId']);
      assert.equal(r.json.state.orders.find((o) => o.id === r.json.refs[1].orderId).customerId, kirans[0].id);
      assert.ok(!/server_error|TypeError|ReferenceError/.test(app.out()), app.out());
    });

    await t.test('what the model gets wrong is put right before anything is said or saved', async () => {
      const k = await app.shop('kirana');
      const orders = async () => (await k.state()).orders.length;

      // It only talks ("Shall I save it?") and takes nothing down: the sale is prepared the way the Counter reads it
      let mark = asked.length;
      let r = await k.say('two soaps and one kg rice');
      assert.deepEqual(r.json.pending, ['Walk-in: 2 × Soap, 1 kg Rice = ₹140, paid in full']);
      assert.deepEqual(r.json.steps, [{ tool: 'new_order', line: 'Walk-in: 2 × Soap, 1 kg Rice = ₹140, paid in full' }]);
      assert.match(r.json.reply, /^TOLD \{"prepared":"Walk-in: 2 × Soap, 1 kg Rice = 140 rupees, paid in full"/, 'what is read back is what was prepared');
      assert.equal(await orders(), 0);
      r = await k.say('yes');
      assert.equal(r.json.saved, true);
      assert.deepEqual(r.json.state.orders.map((o) => [o.customer, o.total, o.balance]), [['Walk-in', 140, 0]]);

      // It says an amount of its own: sent back with a note, and the amount said is the app's
      await k.reset();
      mark = asked.length;
      r = await k.say('what does one soap cost?');
      assert.ok(since(mark, 'user').some((c) => c.startsWith(NOTE) && /You said 55 rupees, an amount no tool gave you/.test(c)));
      assert.match(r.json.reply, /"amount":40/);
      assert.doesNotMatch(r.json.reply, /55/);
      assert.equal(r.json.pending, null);

      // "Anything else?" at the end is left unsaid
      r = await k.say('what is the price of sugar?');
      assert.equal(r.json.reply, 'Sugar is 45 rupees a kilo.');
      // Asked in Hindi and answered in English: it is asked again, and the answer is in Hindi (and ends on the
      // answer); a rupee sign in it is said in Hindi too
      mark = asked.length;
      r = await k.say('चीनी का दाम क्या है?');
      assert.deepEqual([r.json.reply, r.json.lang, r.json.heard], ['चीनी 45 रुपये किलो है।', 'hi', { lang: 'hi', mixed: false }]);
      assert.ok(since(mark, 'user').some((c) => c.startsWith(NOTE) && /The person spoke in Hindi, and your answer was not in that/.test(c)));
      assert.match(asked.at(-1).messages[0].content, /THE PERSON JUST SPOKE IN: Hindi\./);
      // A Hindi read-back that ends on an English "Shall I save it?": the question is asked in Hindi
      r = await k.say('दो साबुन');
      assert.deepEqual([r.json.reply, r.json.pending], ['दो साबुन, कुल 80 रुपये। सेव कर दूँ?', ['Walk-in: 2 × Soap = ₹80, paid in full']]);
      assert.match(asked.at(-1).messages[0].content, /"Shall I save it\?" is "सेव कर दूँ\?"/);
      await k.say('नहीं');

      // A save is always said, even when the model's words leave it out
      await k.reset();
      r = await k.say('one egg');
      assert.deepEqual(r.json.pending, ['Walk-in: 1 × Egg = ₹7, paid in full']);
      r = await k.say('okay');
      assert.deepEqual([r.json.saved, r.json.reply], [true, 'Saved. One egg for 7 rupees, for the walk-in customer.']);
      // ...and once it is saved, the model's "Shall I save it?" is left unsaid: a yes to it would have nothing to save
      await k.say('one egg');
      r = await k.say('yes please');
      assert.deepEqual([r.json.saved, r.json.reply, r.json.pending], [true, 'Saved. One egg for 7 rupees.', null]);
      await k.say('one egg');
      r = await k.say('sure');
      assert.deepEqual([r.json.saved, r.json.reply, r.json.pending], [true, 'Saved.', null]);

      // A new sale said while an older one is still waiting, and only talked about: the older one is let go,
      // so a "yes" to "Shall I save it?" can never save something else
      await k.reset();
      const before = await orders();
      r = await k.say('two soaps');
      assert.deepEqual(r.json.pending, ['Walk-in: 2 × Soap = ₹80, paid in full']);
      mark = asked.length;
      r = await k.say('one kg rice');
      assert.deepEqual([r.json.reply, r.json.pending], ['Okay, one kilo of rice. Shall I save it?', null]);
      assert.ok(since(mark, 'user').some((c) => c.startsWith(NOTE) && /reads like a sale to take down, and new_order has not been called/.test(c)));
      r = await k.say('yes');
      assert.equal(r.json.saved, false);
      assert.equal(await orders(), before, 'nothing was saved by that yes');

      // "Yes, and one more soap" is not a plain yes: nothing is saved by the app on its own
      await k.reset();
      r = await k.say('two soaps');
      assert.equal(r.json.pending.length, 1);
      r = await k.say('yes and add one more soap');
      assert.equal(r.json.saved, false);
      assert.equal(await orders(), before);
      await k.say('no', { answer: 'no' });

      // An item added with what it is sold by, and then sold in parts by its plain name
      await k.reset();
      r = await k.say('add ragi at 60 rupees a kilo');
      assert.deepEqual(r.json.pending, ['+ Ragi (kg) — ₹60']);
      r = await k.say('yes');
      assert.deepEqual(r.json.state.services.filter((s) => s.key.startsWith('own_')).map((s) => [s.name_en, s.price]), [['Ragi (kg)', 60]]);
      r = await k.say('half kg ragi');
      assert.deepEqual(r.json.pending, ['Walk-in: 500 g Ragi = ₹30, paid in full']);
      await k.say('no', { answer: 'no' });
      assert.ok(!/server_error|TypeError|ReferenceError/.test(app.out()), app.out());
    });

    await t.test('each step is told as it happens, and the owner PIN still guards the price list', async () => {
      const k = await app.shop('kirana');
      await k.say('Ravi one kg rice on credit');
      await k.say('yes');
      let s = await k.stream('Ravi one soap');
      assert.equal(s.status, 200);
      assert.match(s.type, /^application\/x-ndjson/);
      assert.deepEqual(s.lines.slice(0, 2), [{ step: { tool: 'search_customers', query: 'Ravi', count: 1 } }, { step: { tool: 'new_order', line: 'Ravi: 1 × Soap = ₹40, paid in full' } }]);
      assert.equal(s.lines.length, 3);
      const done = s.lines[2].done;
      assert.deepEqual([done.pending, done.saved, done.steps.length, done.heard], [['Ravi: 1 × Soap = ₹40, paid in full'], false, 2, { lang: 'en', mixed: false }]);
      s = await k.stream('yes');
      assert.deepEqual(s.lines[0], { step: { tool: 'confirm_save', saved: 1 } });
      assert.deepEqual([s.lines[1].done.saved, s.lines[1].done.state.orders.length], [true, 2], 'the page is given the fresh data with the answer');
      // refused before anything was done: an ordinary error, not a stream
      s = await k.stream('');
      assert.deepEqual([s.status, s.json.error, s.lines], [400, 'nothing_said', null]);

      // With an owner PIN set, a price change waits for it: asked at once when the yes is the first thing...
      assert.equal((await k.call('/api/counter/save', { draft: { intent: 'set_pin', pin: '2468' } })).status, 200);
      let r = await k.say('change soap to 45');
      assert.deepEqual(r.json.pending, ['Soap: ₹40 → ₹45']);
      s = await k.stream('yes');
      assert.deepEqual([s.status, s.json.error, s.lines], [403, 'pin_needed', null]);
      // ...and the model can never save by itself: "find Ravi then save it" is not a plain yes, so its own
      // confirm_save is refused (nothing saved, nothing asked for) and the change still waits for the person's yes
      s = await k.stream('find Ravi then save it');
      assert.deepEqual(s.lines.slice(0, 2).map((l) => l.step), [{ tool: 'search_customers', query: 'Ravi', count: 1 }, { tool: 'confirm_save', saved: 0, failed: true }]);
      assert.equal(s.lines.at(-1).done.saved, false);
      assert.deepEqual(s.lines.at(-1).done.pending, ['Soap: ₹40 → ₹45']);
      assert.equal((await k.state()).services.find((x) => x.name_en === 'Soap').price, 40);
      // nothing was lost: the same yes with the PIN saves it
      r = await k.say('yes', {}, { 'x-owner-pin': '2468' });
      assert.equal(r.json.saved, true);
      assert.equal(r.json.state.services.find((x) => x.name_en === 'Soap').price, 45);
      assert.ok(!/server_error|TypeError|ReferenceError/.test(app.out()), app.out());
    });

    await t.test('a tiffin centre: a tick only when its word was heard, coffee is not tea, and a table in Tamil', async () => {
      const f = await app.shop('tiffin');
      // The model ticks "parcel" by itself: not taken
      let r = await f.say('two dosa');
      assert.deepEqual(r.json.pending, ['Walk-in: 2 × Dosa = ₹100, paid in full']);
      await f.say('no', { answer: 'no' });
      // "Parcel" was said and the model left it out: put on, as the Counter would
      r = await f.say('two dosa parcel');
      assert.deepEqual(r.json.pending, ['Walk-in: 2 × Dosa = ₹100, paid in full · Parcel']);
      r = await f.say('yes');
      assert.equal(sheetOf(r.json.state.orders.find((o) => o.id === r.json.refs[0].orderId)), '[Parcel]');
      // The table was said and the model left it out: noted all the same; a table the model gives is the model's
      r = await f.say('table 4 two dosa');
      assert.deepEqual(r.json.pending, ['Walk-in: 2 × Dosa = ₹100, paid in full · Table 4']);
      await f.say('no', { answer: 'no' });
      r = await f.say('table 4 two dosa for table 6');
      assert.deepEqual(r.json.pending, ['Walk-in: 2 × Dosa = ₹100, paid in full · Table 6']);
      await f.say('no', { answer: 'no' });
      // Tea put in place of the coffee that was said: sent back once, without a word to the person
      let mark = asked.length;
      r = await f.say('two dosa one coffee');
      assert.deepEqual(r.json.pending, ['Walk-in: 2 × Dosa, 1 × Coffee = ₹115, paid in full']);
      assert.equal(r.json.steps.length, 1);
      assert.ok(since(mark, 'tool').some((c) => /Check the items against what the person said\. The app heard Coffee \(itemId \d+\) in it, and this order has Tea \(itemId \d+\) instead/.test(c)));
      await f.say('no', { answer: 'no' });
      // Said in Tamil, with the table, and the model only asks whether to save: prepared as the Counter reads it
      await f.reset();
      mark = asked.length;
      r = await f.say('டேபிள் நாலுக்கு ரெண்டு தோசை ஒரு காபி', { lang: 'ta' });
      assert.deepEqual(r.json.pending, ['Walk-in: 2 × Dosa, 1 × Coffee = ₹115, paid in full · டேபிள் 4']);
      assert.deepEqual(r.json.heard, { lang: 'ta', mixed: false });
      assert.deepEqual(JSON.parse(since(mark, 'tool').at(-1)).inWords, ['2 தோசை', '1 காபி'], 'read back in the language spoken');
      r = await f.say('ஆமாம், சேமி', { lang: 'ta' });
      assert.equal(r.json.saved, true);
      const order = r.json.state.orders.find((o) => o.id === r.json.refs[0].orderId);
      assert.deepEqual([order.customer, order.total, order.balance, sheetOf(order)], ['Walk-in', 115, 0, 'டேபிள் = 4']);
      assert.ok(!/server_error|TypeError|ReferenceError/.test(app.out()), app.out());
    });

    await t.test('a phone repairer: a lock code that was said never reaches the model', async () => {
      const m = await app.shop('mobile');
      const mark = asked.length;
      let r = await m.say('Ravi Redmi Note 10 screen replacement, the lock code is 4826, advance 500');
      assert.deepEqual(r.json.pending, ['Ravi (new): 1 × Screen replacement = ₹1,500, paid now ₹500 · Phone model Redmi Note 10']);
      const sent = JSON.stringify(asked.slice(mark));
      assert.ok(asked.length > mark && !sent.includes('4826'), 'the code is in nothing that was sent');
      assert.match(sent, /the lock code is \[hidden\]/);
      assert.match(asked[mark].messages[0].content, /Lock code: never taken down by you and never said aloud/);
      assert.ok(!('lock' in asked[mark].tools.find((x) => x.function.name === 'new_order').function.parameters.properties.details.properties));
      r = await m.say('yes');
      const order = r.json.state.orders.find((o) => o.id === r.json.refs[0].orderId);
      // work taken in: an advance, a balance, and it waits to be done; the code is typed on the card, not saved by voice
      assert.deepEqual([order.customer, order.total, order.paid, order.balance, order.status, sheetOf(order)], ['Ravi', 1500, 500, 1000, 'received', 'Phone model = Redmi Note 10']);
      // and it is not in the talk that is kept for the next turn either
      await m.say('hello again');
      assert.ok(!JSON.stringify(asked.at(-1)).includes('4826'));
      assert.ok(!/server_error|TypeError|ReferenceError/.test(app.out()), app.out());
    });

    await t.test('a mechanic: an order is found by its number plate, and a detail is changed on a saved order', async () => {
      const g = await app.shop('mechanic');
      // taken at the Counter, with the bike's number
      const p = await g.call('/api/counter/understand', { text: 'Ravi general service, bike number AP 09 AB 1234', lang: 'en' });
      assert.equal((await g.call('/api/counter/save', { draft: p.json.draft })).status, 200);
      let mark = asked.length;
      let r = await g.say('whose bike is 1234');
      assert.deepEqual(r.json.steps, [{ tool: 'list_orders', filter: 'all', query: '1234', count: 1 }]);
      const found = JSON.parse(since(mark, 'tool').at(-1));
      assert.deepEqual([found.count, found.orders[0].customer, found.orders[0].details, found.orders[0].items], [1, 'Ravi', 'Vehicle number AP 09 AB 1234', '1 General service']);
      // "urgent" was said: ticked on the saved order, and the number plate stays
      r = await g.say('it is urgent');
      assert.equal(r.json.pending.length, 1);
      assert.match(r.json.pending[0], /^#\d+ Ravi: 1 × General service = ₹600 · Vehicle number AP 09 AB 1234; Urgent$/);
      r = await g.say('yes');
      assert.equal(sheetOf(r.json.state.orders[0]), 'Vehicle number = AP 09 AB 1234 | [Urgent]');
      // what is written is taken from the model; a tick it tries to take off by itself is left alone
      r = await g.say('note the problem as brake noise');
      assert.match(r.json.pending[0], /Vehicle number AP 09 AB 1234; Problem brake noise; Urgent$/);
      r = await g.say('yes');
      assert.equal(sheetOf(r.json.state.orders[0]), 'Vehicle number = AP 09 AB 1234 | Problem = brake noise | [Urgent]');
      // ...and taken off when the person says so
      r = await g.say('it is not urgent any more');
      assert.match(r.json.pending[0], /Vehicle number AP 09 AB 1234; Problem brake noise$/);
      r = await g.say('yes');
      assert.equal(sheetOf(r.json.state.orders[0]), 'Vehicle number = AP 09 AB 1234 | Problem = brake noise');
      // "I have added … Shall I save it?" about what was prepared in this turn is its read-back, said as it is
      mark = asked.length;
      r = await g.say('add a note that the chain is loose');
      assert.equal(r.json.reply, 'I have added chain loose to order 1. Shall I save it?');
      assert.match(r.json.pending[0], /Problem chain loose$/);
      assert.ok(!since(mark, 'user').some((c) => c.startsWith(NOTE)), 'not sent back to be said again');
      // ...but the same words about something that was never prepared are not let through: a yes would save the older change without it
      mark = asked.length;
      r = await g.say('and the horn too');
      assert.equal(r.json.reply, 'It is ready, but not saved yet. Say yes and I will save it.');
      assert.ok(since(mark, 'user').some((c) => c.startsWith(NOTE) && /Nothing has been saved in this turn/.test(c)));
      await g.say('no', { answer: 'no' });
      // A new job said with its number plate, and the model takes down only the work: the plate and "urgent" are noted
      r = await g.say('Kiran puncture bike number TS 08 EF 4321 urgent');
      assert.deepEqual(r.json.pending, ['Kiran (new): 1 × Puncture = ₹100 · Vehicle number TS 08 EF 4321; Urgent']);
      await g.say('no', { answer: 'no' });
      assert.ok(!/server_error|TypeError|ReferenceError/.test(app.out()), app.out());
    });
  } finally {
    await app.stop();
    await new Promise((r) => model.close(r));
  }
});
