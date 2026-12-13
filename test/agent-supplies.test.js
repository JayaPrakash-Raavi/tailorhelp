// The assistant and the shop's own supplies: what it can order, what is running low, an order read back
// and placed only after a yes (and seen by the seller), cancelling while the seller has not taken it up,
// an item that is not sold, a kind of shop with no seller, and a model that tries to set the price.
// The orders go to the made-up demo sellers, so they come from a demo shop; a signed-up shop never sees a
// demo seller, and hears "Supplies coming soon" in its own language until a real seller is approved.
// A stand-in plays Sarvam's chat model, as in agent-shops.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const appDir = path.join(import.meta.dirname, '..');
const APP = 3604, MODEL = 3605;
const NOTE = '[Note from the app';

// What the "model" does, by what the person said: one move for each time it is asked within that turn.
// When the moves run out it "speaks" by repeating what its tools told it in this turn ("TOLD ...").
// "$S" is the latest supply order number a tool gave.
const SCRIPT = {
  'what can I order?': [['call', 'supplies_catalog', {}]],
  'what am I running low on?': [['call', 'supplies_catalog', {}]],
  'order 2 reels black thread': [['call', 'order_supplies', { items: [{ name: 'reels black thread', qty: 2 }] }]],
  'order black thread at one rupee': [['call', 'order_supplies', { items: [{ name: 'black thread', qty: 2, price: 1, supplyPrice: 1 }], price: 1, total: 2 }]],
  '2 reels black thread and one packet hooks by upi': [['call', 'order_supplies', { items: [], pay: 'upi' }]],
  // the README's own example: "blouse hooks" is a supply, not the shop's blouse; read from the sentence, or as the model splits it
  'order 2 reels black thread and one packet blouse hooks': [['call', 'order_supplies', { items: [] }]],
  'order 2 reels black thread and one packet blouse hooks please': [['call', 'order_supplies', { items: [{ name: 'reels black thread', qty: 2 }, { name: 'packet blouse hooks', qty: 1 }] }]],
  'where is my thread order?': [['call', 'supply_orders', { open: true }]],
  'cancel that supply order': [['call', 'supply_orders', { open: true }], ['call', 'cancel_supply_order', { orderNumber: '$S' }]],
  'cancel supply order 999': [['call', 'cancel_supply_order', { orderNumber: 999 }]],
  'order a bag of cement': [['call', 'order_supplies', { items: [{ name: 'cement', qty: 1 }] }]],
  'order 500 packets of hooks': [['call', 'order_supplies', { items: [{ name: 'hooks', qty: 500 }], largeConfirmed: true }]],
  'yes 500 packets': [['call', 'order_supplies', { items: [{ name: 'hooks', qty: 500 }], largeConfirmed: true }]],
  'place it': [['say', 'Okay, done.']],
  'दो रील काला धागा मँगाओ': [['call', 'order_supplies', { items: [{ name: 'काला धागा', qty: 2 }] }], ['say', 'सेलर से दो रील काला धागा, कुल 60 रुपये। ऑर्डर भेज दूँ?']],
  'हाँ': [['say', 'ठीक है जी।']],
  'రెండు రీళ్ళు నల్ల దారం తెప్పించు': [['call', 'order_supplies', { items: [{ name: 'నల్ల దారం', qty: 2 }] }]],
};
const asked = [];
const turns = new Map();

const model = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (b) => { raw += b; });
  req.on('end', () => {
    const body = JSON.parse(raw);
    asked.push(body);
    const at = body.messages.findLastIndex((m) => m.role === 'user' && !m.content.startsWith(NOTE));
    const person = body.messages[at]?.content ?? '';
    if (at === body.messages.length - 1) turns.delete(person);
    const n = turns.get(person) ?? 0;
    turns.set(person, n + 1);
    const toolTexts = body.messages.filter((m) => m.role === 'tool').map((m) => m.content);
    const latest = (re) => { for (const t of toolTexts.toReversed()) { const m = t.match(re); if (m) return Number(m[1]); } return 0; };
    const fill = (v) => JSON.parse(JSON.stringify(v).replaceAll('"$S"', String(latest(/"orderNumber":(\d+)/))));
    const move = SCRIPT[person]?.[n];
    let message;
    if (move?.[0] === 'say') message = { role: 'assistant', content: move[1] };
    else if (move) message = { role: 'assistant', content: '', tool_calls: [{ id: `call-${asked.length}`, type: 'function', function: { name: move[1], arguments: JSON.stringify(fill(move[2] ?? {})) } }] };
    else {
      const told = body.messages.slice(at).filter((m) => m.role === 'tool').map((m) => m.content).join(' ;; ');
      message = { role: 'assistant', content: told ? `TOLD ${told}` : 'Hello.' };
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }] }));
  });
});

async function start() {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'vyapari-agent-supplies-'));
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
  const client = () => {
    let cookie = '';
    return async (p, body, method = 'POST') => {
      const r = await fetch(`http://localhost:${APP}${p}`, body === undefined ? { headers: { cookie } } : { method, headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
      const set = r.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      return { status: r.status, json: await r.json().catch(() => ({})) };
    };
  };
  let owners = 0;
  // demoShop: opened with "Try a demo shop" (with the sample orders); otherwise a signed-up shop with none
  const shop = async (business, demoShop = false) => {
    const call = client();
    if (demoShop) assert.equal((await call('/api/demo-shops', { shopName: `Test ${business}`, business })).status, 200);
    else assert.equal((await call('/api/accounts', { phone: `90003${String(10000 + ++owners).slice(-5)}`, pin: '4321', shopName: `Test ${business}`, business, demo: false })).status, 200);
    const say = (text, extra = {}) => call('/api/assistant/messages', { text, lang: 'en', ...extra });
    return { call, say, supplies: async () => (await call('/api/supplies')).json, reset: () => call('/api/assistant/conversation', {}, 'DELETE') };
  };
  return { stop, shop, client, out: () => out };
}
const toolSaid = (mark) => asked.slice(mark).flatMap((b) => b.messages.filter((m) => m.role === 'tool').map((m) => m.content));

test('The assistant orders the shop\'s supplies: read back, placed only after a yes, and seen by the seller', async (t) => {
  await new Promise((r) => model.listen(MODEL, r));
  const app = await start();
  try {
    const shop = await app.shop('tailor', true);
    const S = await shop.supplies();
    const byKey = (k) => S.items.find((i) => i.key === k);
    // A demo shop comes with a few made-up supply orders of its own (demo-data.js); the ones this test places are the rest
    const made = new Set(S.orders.map((o) => o.id));
    const placedHere = async () => (await shop.supplies()).orders.filter((o) => !made.has(o.id));

    await t.test('it has the supplies tools, and is told what they are for', async () => {
      await shop.say('hello');
      const first = asked.at(-1);
      const names = first.tools.map((x) => x.function.name);
      for (const n of ['supplies_catalog', 'supply_orders', 'order_supplies', 'cancel_supply_order']) assert.ok(names.includes(n), n);
      assert.match(first.messages[0].content, /SUPPLIES FOR THE SHOP ITSELF/);
      // the model has no way to give a price for a supply
      const props = first.tools.find((x) => x.function.name === 'order_supplies').function.parameters.properties;
      assert.deepEqual(Object.keys(props.items.items.properties), ['name', 'supplyId', 'qty']);
    });

    await t.test('what can be ordered and what is running low, from the seller\'s list and the shop\'s own orders', async () => {
      const mark = asked.length;
      const r = await shop.say('what am I running low on?');
      assert.equal(r.status, 200);
      const told = JSON.parse(toolSaid(mark).at(-1));
      assert.equal(told.available, true);
      assert.deepEqual(told.sellers.map((s) => s.name), ['Sri Lakshmi Tailoring Materials']);
      const thread = told.items.find((i) => i.supplyId === byKey('thread_black').id);
      assert.deepEqual([thread.name, thread.price, thread.soldBy], ['Black thread (reel)', 30, 'reel']);
      assert.ok(told.runningLow.length > 0 && told.runningLow.every((l) => l.suggestedQty > 0 && l.amount > 0), JSON.stringify(told.runningLow));
      assert.deepEqual(told.runningLow.map((l) => l.supplyId), S.low.map((l) => l.supplyId));
      // the commission is never given to the model
      assert.doesNotMatch(toolSaid(mark).join(' '), /commission/i);
      assert.deepEqual(r.json.steps, [{ tool: 'supplies_catalog', count: S.items.length }]);
      assert.equal(r.json.pending, null);
    });

    let placed;
    await t.test('"order 2 reels black thread": read back with the seller\'s total, and placed on yes', async () => {
      const mark = asked.length;
      let r = await shop.say('order 2 reels black thread');
      assert.deepEqual(r.json.pending, ['Sri Lakshmi Tailoring Materials: 2 × Black thread (reel) = ₹60 · cash on delivery']);
      assert.equal(r.json.saved, false);
      assert.deepEqual(r.json.cards, [{ kind: 'supplies', seller: 'Sri Lakshmi Tailoring Materials', pay: 'cod', total: 60,
        items: [{ supplyId: byKey('thread_black').id, key: 'thread_black', names: byKey('thread_black').names, qty: 2, price: 30, amount: 60 }] }]);
      const prepared = JSON.parse(toolSaid(mark).at(-1));
      assert.equal(prepared.readBack, '2 Black thread from Sri Lakshmi Tailoring Materials, 60 rupees in all, cash on delivery. Shall I place the order?');
      assert.equal((await placedHere()).length, 0, 'nothing is ordered yet');
      // "no" drops it
      r = await shop.say('no', { answer: 'no' });
      assert.deepEqual([r.json.pending, r.json.saved], [null, false]);
      assert.equal((await placedHere()).length, 0);
      // again, and yes
      await shop.say('order 2 reels black thread');
      r = await shop.say('yes');
      assert.deepEqual([r.json.saved, r.json.pending], [true, null]);
      const now = await placedHere();
      assert.equal(now.length, 1);
      placed = now[0];
      assert.deepEqual([placed.total, placed.status, placed.pay, placed.items.map((i) => [i.key, i.qty, i.price])], [60, 'placed', 'cod', [['thread_black', 2, 30]]]);
      assert.equal('commission' in placed, false);
      assert.deepEqual(r.json.refs, [{ supplies: true, supplyOrderIds: [placed.id], line: 'Sri Lakshmi Tailoring Materials: 2 × Black thread (reel) = ₹60 · cash on delivery' }]);
      assert.match(r.json.reply, new RegExp(`"supplyOrderNumbers":\\[${placed.id}\\]`));
      assert.match(r.json.reply, new RegExp(`Order ${placed.id} is placed with Sri Lakshmi Tailoring Materials. They will call before delivering.`));
      // a second yes places nothing more
      r = await shop.say('yes', { answer: 'yes' });
      assert.equal((await placedHere()).length, 1);
    });

    await t.test('the seller sees it', async () => {
      const seller = app.client();
      assert.equal((await seller('/api/supplier/session', { phone: '9000000101', pin: '1234' })).status, 200);
      const r = await seller('/api/supplier');
      const sent = r.json.orders.find((o) => o.id === placed.id);
      assert.deepEqual([sent.shopName, sent.total, sent.status, sent.said], ['Test tailor', 60, 'placed', 'order 2 reels black thread']);
    });

    await t.test('where it is, and calling it off while the seller has not taken it up', async () => {
      let mark = asked.length;
      let r = await shop.say('where is my thread order?');
      const told = JSON.parse(toolSaid(mark).at(-1));
      assert.deepEqual(told.orders.filter((o) => !made.has(o.orderNumber)).map((o) => [o.orderNumber, o.status, o.items, o.total, o.canCancel]), [[placed.id, 'sent; the seller has not accepted it yet', '2 Black thread', 60, true]]);
      assert.doesNotMatch(JSON.stringify(told), /commission/i);
      // a number that is not this shop's
      r = await shop.say('cancel supply order 999');
      assert.equal(r.json.pending, null);
      // looked up, then prepared; yes cancels it
      r = await shop.say('cancel that supply order');
      assert.equal(r.json.pending.length, 1);
      assert.match(r.json.pending[0], new RegExp(`#${placed.id}`));
      assert.equal((await shop.supplies()).orders[0].status, 'placed', 'not cancelled before the yes');
      r = await shop.say('yes');
      assert.equal(r.json.saved, true);
      assert.equal((await shop.supplies()).orders.find((o) => o.id === placed.id).status, 'cancelled');
      assert.match(r.json.reply, new RegExp(`Supply order ${placed.id} is cancelled|"cancelled":true`));
      // once the seller has accepted one, it is refused
      await shop.say('order 2 reels black thread');
      r = await shop.say('yes');
      const second = (await shop.supplies()).orders.find((o) => o.status === 'placed');
      const seller = app.client();
      await seller('/api/supplier/session', { phone: '9000000101', pin: '1234' });
      assert.equal((await seller(`/api/supplier/orders/${second.id}`, { status: 'accepted' }, 'PATCH')).status, 200);
      mark = asked.length;
      r = await shop.say('cancel that supply order');
      assert.equal(r.json.pending, null);
      assert.match(toolSaid(mark).join(' '), new RegExp(`Supply order ${second.id} is accepted by the seller, so it can no longer be cancelled`));
      assert.equal((await shop.supplies()).orders.find((o) => o.id === second.id).status, 'accepted');
    });

    await t.test('a cancel prepared, then taken up by the seller before the yes: not cancelled, and said so', async () => {
      await shop.say('order 2 reels black thread');
      await shop.say('yes');
      const third = (await shop.supplies()).orders.find((o) => o.status === 'placed');
      let r = await shop.say('cancel that supply order');
      assert.equal(r.json.pending.length, 1);
      const seller = app.client();
      await seller('/api/supplier/session', { phone: '9000000101', pin: '1234' });
      await seller(`/api/supplier/orders/${third.id}`, { status: 'accepted' }, 'PATCH');
      r = await shop.say('yes');
      assert.equal(r.json.saved, false);
      assert.match(r.json.reply, /"notSaved".*"reason":"the seller has already accepted it, so it cannot be cancelled from the app/);
      assert.equal((await shop.supplies()).orders.find((o) => o.id === third.id).status, 'accepted');
    });

    await t.test('the model cannot set the price: it is always the seller\'s', async () => {
      const r = await shop.say('order black thread at one rupee');
      assert.deepEqual(r.json.pending, ['Sri Lakshmi Tailoring Materials: 2 × Black thread (reel) = ₹60 · cash on delivery']);
      assert.equal(r.json.cards[0].total, 60);
      await shop.say('no', { answer: 'no' });
    });

    await t.test('a sentence with two items, read by the Supplies tab\'s own reading, paid by UPI', async () => {
      const r = await shop.say('2 reels black thread and one packet hooks by upi');
      await shop.say('no', { answer: 'no' });
      assert.deepEqual(r.json.pending, ['Sri Lakshmi Tailoring Materials: 2 × Black thread (reel), 1 × Blouse hooks (packet) = ₹100 · UPI on delivery']);
    });

    await t.test('"order 2 reels black thread and one packet blouse hooks": both lines, whether the model passes them or not', async () => {
      for (const said of ['order 2 reels black thread and one packet blouse hooks', 'order 2 reels black thread and one packet blouse hooks please']) {
        const r = await shop.say(said);
        await shop.say('no', { answer: 'no' });
        assert.deepEqual(r.json.pending, ['Sri Lakshmi Tailoring Materials: 2 × Black thread (reel), 1 × Blouse hooks (packet) = ₹100 · cash on delivery'], said);
      }
    });

    await t.test('an item the seller does not sell: said, with the closest ones, and nothing prepared', async () => {
      const mark = asked.length;
      const r = await shop.say('order a bag of cement');
      assert.equal(r.json.pending, null);
      const told = JSON.parse(toolSaid(mark).at(-1));
      assert.deepEqual(told.notFound, ['cement']);
      assert.equal(told.closest.length, 3);
      assert.match(told.error, /Not on the seller's list: "cement"/);
    });

    await t.test('an absurd quantity is asked about first, and taken only when said again', async () => {
      let mark = asked.length;
      let r = await shop.say('order 500 packets of hooks');
      assert.equal(r.json.pending, null, 'largeConfirmed in the same turn is not enough');
      assert.match(toolSaid(mark).at(-1), /500 of Blouse hooks \(packet\) is far more/);
      mark = asked.length;
      r = await shop.say('yes 500 packets');
      assert.deepEqual(r.json.pending, ['Sri Lakshmi Tailoring Materials: 500 × Blouse hooks (packet) = ₹20,000 · cash on delivery']);
      await shop.say('no', { answer: 'no' });
    });

    await t.test('in Hindi and Telugu: read back and placed in the language spoken', async () => {
      await shop.reset();
      const before = (await shop.supplies()).orders.length;
      let mark = asked.length;
      let r = await shop.say('दो रील काला धागा मँगाओ', { lang: 'hi' });
      const prepared = JSON.parse(toolSaid(mark).at(-1));
      assert.equal(prepared.readBack, 'Sri Lakshmi Tailoring Materials से 2 काला धागा, कुल 60 रुपये, डिलीवरी पर कैश। ऑर्डर भेज दूँ?');
      assert.equal(r.json.pending.length, 1);
      // the model's own words after the yes say no number: the app says the order's number and the call
      r = await shop.say('हाँ', { lang: 'hi' });
      const mine = (await shop.supplies()).orders;
      assert.equal(mine.length, before + 1);
      assert.equal(r.json.reply, `Sri Lakshmi Tailoring Materials को ऑर्डर ${mine[0].id} भेज दिया। डिलीवरी से पहले वे फ़ोन करेंगे।`);
      assert.equal(r.json.lang, 'hi');
      mark = asked.length;
      r = await shop.say('రెండు రీళ్ళు నల్ల దారం తెప్పించు', { lang: 'te' });
      assert.equal(JSON.parse(toolSaid(mark).at(-1)).readBack, 'Sri Lakshmi Tailoring Materials నుండి 2 నల్ల దారం, మొత్తం 60 రూపాయలు, డెలివరీ అప్పుడు క్యాష్. ఆర్డర్ పెట్టమంటారా?');
      await shop.say('వద్దు', { lang: 'te', answer: 'no' });
      assert.equal((await shop.supplies()).orders.length, before + 1);
    });

    await t.test('the model\'s "done" after a yes is replaced by the order\'s number', async () => {
      await shop.say('order 2 reels black thread');
      const r = await shop.say('place it', { answer: 'yes' });
      const id = (await shop.supplies()).orders[0].id;
      assert.equal(r.json.reply, `Order ${id} is placed with Sri Lakshmi Tailoring Materials. They will call before delivering.`);
    });

    await t.test('a kind of shop with no partner seller: said plainly, and nothing prepared', async () => {
      const petrol = await app.shop('petrol');
      let mark = asked.length;
      let r = await petrol.say('what can I order?');
      assert.match(toolSaid(mark).at(-1), /Supplies coming soon for Petrol bunk\./);
      assert.deepEqual(r.json.steps, [{ tool: 'supplies_catalog', count: 0, failed: true }]);
      mark = asked.length;
      r = await petrol.say('order 2 reels black thread');
      assert.equal(r.json.pending, null);
      assert.match(toolSaid(mark).at(-1), /no partner seller/);
      assert.equal((await petrol.supplies()).orders.length, 0);
    });

    await t.test('a signed-up tailor never reaches the demo seller: "Supplies coming soon", in its own language', async () => {
      const real = await app.shop('tailor');
      let mark = asked.length;
      let r = await real.say('what can I order?');
      assert.match(toolSaid(mark).at(-1), /Supplies coming soon for Tailor shop\./);
      assert.doesNotMatch(toolSaid(mark).join(' '), /Sri Lakshmi/);
      mark = asked.length;
      r = await real.say('order 2 reels black thread');
      assert.equal(r.json.pending, null);
      assert.doesNotMatch(toolSaid(mark).join(' '), /Sri Lakshmi/);
      await real.reset();
      mark = asked.length;
      r = await real.say('दो रील काला धागा मँगाओ', { lang: 'hi' });
      assert.match(toolSaid(mark).join(' '), /टेलर की दुकान के लिए सामान जल्द ही आ रहा है।/);
      assert.equal(r.json.pending, null);
      // and the demo seller's item, sent as it is, is refused by the server
      assert.equal((await real.call('/api/supply-orders', { lines: [{ supplyId: byKey('thread_black').id, qty: 1 }], pay: 'cod' })).status, 403);
      assert.equal((await real.supplies()).orders.length, 0);
    });
  } finally {
    await app.stop();
    model.close();
  }
});
