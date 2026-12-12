// A partner seller's board, by voice. The seller says what they want done with the orders shops send them,
// or with their price list, in their own words and language; this reads it into one proposed action (a card)
// with a line to say back, in their language. Nothing here changes anything: the page asks "yes?", and only
// after the yes does it call the same routes a tap uses (PATCH /api/supplier/orders/:id, PUT /api/supplier/price-list).
//   an order moved on        "accept order 12", "ऑर्डर 12 ले लो", "ఆర్డర్ 12 తీసుకో", "order 12 is out for delivery",
//                            "delivered order 12", "Lakshmi Tailors' order delivered", "decline order 12"
//   the orders read out      "what are my new orders?", "read my orders", "मेरे नए ऑर्डर बताओ", "నా ఆర్డర్లు చదువు"
//   the month's sales        "how much did I sell this month?", "my commission", "मेरा हिसाब", "నా కమీషన్ ఎంత"
//   a shop rung              "call Lakshmi Tailors" (the page shows the Call button: a phone starts a call only on a tap)
//   the price list           "thread price 35", "black thread is now 35 rupees", "add zip packet 20 rupees", "stop selling buttons"
//   new orders read aloud    "read new orders aloud", "stop reading new orders"
// The rules know English, Hindi and Telugu (and numbers in every script and in words). A sentence they cannot
// read, in any language, may be rewritten into a plain English command by the AI (local-ai.js) when one is set,
// and that command is read by the same rules. Every order, shop, item and status is checked against the seller's
// own orders and price list: an order that is not theirs is "not found", and nothing is ever made up.
import { tokenize, groupNumbers, findKw, prepare, isNum, canon, similarity } from './text.js';
import { KEYWORDS } from './lexicon.js';
import { t, LANG_KEYS } from '../public/i18n.js';
import { BUSINESSES } from './businesses.js';

const P = prepare;
const words = (text) => groupNumbers(tokenize(text));
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const hits = (tokens, list) => findKw(tokens, list);
const has = (tokens, list) => hits(tokens, list).length > 0;
// The places in the sentence these word lists cover
function covered(tokens, lists) {
  const at = new Set();
  for (const l of lists) for (const h of findKw(tokens, l)) for (let j = 0; j < h.n; j++) at.add(h.i + j);
  return at;
}

// An order can move on one step at a time (market.js); said "delivered" while it is only accepted, the steps
// between are taken too, after the one yes: accepted -> out -> delivered.
const NEXT = { placed: ['accepted', 'cancelled'], accepted: ['out', 'cancelled'], out: ['delivered'], delivered: [], cancelled: [] };
export function stepsTo(from, to) {
  if (to === 'cancelled') return NEXT[from]?.includes('cancelled') ? ['cancelled'] : null;
  const line = ['placed', 'accepted', 'out', 'delivered'];
  const a = line.indexOf(from), b = line.indexOf(to);
  return a >= 0 && b > a ? line.slice(a + 1, b + 1) : null;
}

// ---------------------------------------------------------------- the words
const ORDER = P([...KEYWORDS.order, 'orders', 'ఆర్డరు', 'ఆర్డర్లు', 'ऑर्डरों', 'অর্ডার', 'ઓર્ડર', 'ਆਰਡਰ', 'ഓർഡർ', 'ଅର୍ଡର', 'ऑर्डर्स']);
const NUMBER_WORD = new Set(['number', 'no', 'num', 'nambar', 'नंबर', 'नम्बर', 'నంబర్', 'నెంబర్', 'నంబరు', '#']);
// What to do with an order. Asked in this order: a decline wins over all ("can't deliver, cancel order 12"),
// "out for delivery" over "delivered" (it says delivery too).
const MOVES = [
  ['cancelled', P(['decline', 'declined', 'reject', 'rejected', 'refuse', 'cancel', 'cancelled', 'can not', 'cannot', 'cant do', 'not possible', 'cant take',
    'मना', 'रद्द', 'कैंसल', 'कैन्सल', 'रिजेक्ट', 'नहीं ले', 'नामंजूर', 'नामंज़ूर', 'mana', 'radd', 'cancel karo',
    'రద్దు', 'తిరస్కరి', 'క్యాన్సల', 'కుదరదు', 'వద్దు', 'రిజెక్ట', 'tiraskarinchu', 'vaddu'])],
  ['out', P(['out for delivery', 'out', 'dispatch', 'dispatched', 'sent', 'send', 'on the way', 'shipped', 'left', 'sending', 'gone out', 'on its way',
    'निकल', 'निकला', 'निकली', 'भेज', 'भेजा', 'भेजो', 'भेज दिया', 'रास्ते', 'डिस्पैच', 'रवाना', 'nikal', 'nikla', 'bhej', 'bheja', 'raste',
    'బయలుదేర', 'బయల్దేర', 'పంపించ', 'పంపా', 'పంపు', 'పంపి', 'దారిలో', 'బయటికి', 'బయటకు', 'డిస్పాచ', 'అవుట్', 'pampinchu', 'pampa'])],
  ['delivered', P(['delivered', 'deliver', 'handed over', 'handed', 'given', 'gave', 'reached', 'complete', 'completed', 'done', 'finished',
    'डिलीवर', 'डिलीवरी', 'डिलिवर', 'डिलिवरी', 'पहुंच', 'पहुँच', 'पहुंचा', 'पहुँचा', 'पहुंचाया', 'पहुँचाया', 'दे दिया', 'pahunch', 'pahuncha', 'de diya',
    'డెలివర', 'డెలివరీ', 'ఇచ్చేశ', 'ఇచ్చేస', 'ఇచ్చా', 'అందింద', 'అందజేశ', 'చేరింద', 'చేర్చా', 'ichesa', 'ichha'])],
  ['accepted', P(['accept', 'accepted', 'take', 'take it', 'take up', 'confirm', 'approve', 'okay order', 'ok order',
    'स्वीकार', 'ले लो', 'ले लीजिए', 'ले लिया', 'लेलो', 'मंजूर', 'मंज़ूर', 'एक्सेप्ट', 'कन्फर्म', 'कबूल', 'le lo', 'accept karo', 'manjoor', 'svikar',
    'తీసుక', 'అంగీకరి', 'ఒప్పుకో', 'ఒప్పుకుంటా', 'యాక్సెప్ట', 'కన్ఫర్మ', 'teesuko', 'tisuko', 'oppuko'])],
];
const READ = P(['read', 'tell', 'what', 'which', 'show', 'list', 'any', 'how many', 'say', 'give',
  'पढ़ो', 'पढ़', 'पढो', 'बताओ', 'बताइए', 'बता', 'क्या', 'कौन', 'कितने', 'सुनाओ', 'दिखाओ', 'padho', 'batao', 'kya', 'kaun', 'kitne',
  'చదువు', 'చదవ', 'చెప్పు', 'చెప్ప', 'ఏమి', 'ఏం', 'ఏవి', 'ఎన్ని', 'వినిపించ', 'చూపించ', 'చూపు', 'chaduvu', 'cheppu', 'enni']);
const NEW = P(['new', 'fresh', 'latest', 'incoming', 'नए', 'नया', 'नई', 'नये', 'naye', 'naya', 'కొత్త', 'kotta']);
const GOING = P(['pending', 'open', 'to deliver', 'waiting', 'accepted', 'बाकी', 'पेंडिंग', 'पड़े', 'baaki', 'पెండింగ', 'మిగిలిన', 'ఉన్న', 'pending lo']);
const LEDGER = P(['sell', 'sold', 'sales', 'sale', 'commission', 'earn', 'earned', 'earning', 'earnings', 'ledger', 'account', 'accounts', 'hisaab', 'hisab', 'income', 'business', 'kamai', 'bikri',
  'बेचा', 'बेचे', 'बिक्री', 'बिका', 'कमीशन', 'हिसाब', 'हिसाब', 'कमाई', 'कमाया', 'आमदनी', 'अकाउंट',
  'అమ్మా', 'అమ్మక', 'అమ్మిన', 'కమీషన', 'కమిషన', 'లెక్క', 'సంపాద', 'ఆదాయ', 'ammanu', 'ammakalu', 'lekka']);
const CALL = P(['call', 'ring', 'phone', 'dial', 'कॉल', 'फोन', 'फ़ोन', 'phone karo', 'call karo', 'ఫోన', 'కాల్', 'కాల్ చేయి', 'phone cheyi']);
const PRICE = P(['price', 'rate', 'cost', 'costs', 'daam', 'dam', 'keemat', 'दाम', 'कीमत', 'क़ीमत', 'रेट', 'ధర', 'రేట', 'విలువ', 'dhara']);
const ADD = P(['add', 'new item', 'include', 'jodo', 'jod do', 'add karo', 'जोड़ो', 'जोड़', 'जोड़ दो', 'जोड़िए', 'डालो','జోడించ', 'జత చేయ', 'కలుపు', 'చేర్చు', 'యాడ్', 'add cheyi']);
const STOP_SELL = P(['stop selling', 'stop', 'not selling', 'no more', 'remove', 'take off', 'out of stock', 'not available', 'unavailable', 'finished', 'over', 'dont sell', 'do not sell',
  'बंद', 'हटाओ', 'हटा', 'नहीं बेच', 'खत्म', 'ख़त्म', 'स्टॉक नहीं', 'नहीं है', 'band', 'hatao', 'khatam',
  'ఆపు', 'ఆపేయ', 'ఆపండి', 'తీసేయ', 'అయిపోయ', 'అమ్మను', 'అమ్మం', 'అమ్మడం ఆప', 'లేదు', 'aapu', 'apeyi']);
const START_SELL = P(['start selling', 'sell again', 'start', 'back in stock', 'available again', 'resume', 'again', 'चालू', 'फिर से', 'शुरू', 'दोबारा', 'chalu', 'phir se',
  'మళ్ళీ', 'మళ్లీ', 'మొదలు', 'అందుబాటు', 'malli']);
const ALOUD = P(['aloud', 'out loud', 'loud', 'when they come', 'as they come', 'when it comes', 'when they arrive', 'as they arrive', 'announce', 'speak new',
  'बोलकर', 'ज़ोर से', 'जोर से', 'आते ही', 'सुनाना', 'बोल कर', 'zor se', 'aate hi', 'బిగ్గరగా', 'గట్టిగా', 'వచ్చినప్పుడు', 'రాగానే', 'వచ్చిన వెంటనే']);
const OFF = P(['stop', 'dont', 'do not', 'off', 'no need', 'never', 'mat', 'मत', 'बंद', 'नहीं', 'band', 'వద్దు', 'ఆపు', 'ఆపేయ', 'ఆపండి', 'అక్కర్లేదు']);
const RUPEES = P(['rupaye', 'rupaya', 'rupay', 'rs', 'रुपये', 'रुपए', 'रुपया', 'रुपय', 'రూపాయ', 'రూ']);
const UNITS = ['packet', 'packets', 'box', 'boxes', 'kg', 'kilo', 'dozen', 'reel', 'reels', 'metre', 'meter', 'litre', 'liter', 'bottle', 'piece', 'pieces', 'roll', 'bag', 'tin', 'set', 'pack', 'tube',
  'पैकेट', 'डिब्बा', 'किलो', 'दर्जन', 'रील', 'मीटर', 'लीटर', 'बोतल', 'पीस', 'थैला', 'ప్యాకెట్', 'డబ్బా', 'కిలో', 'డజన్', 'రీల్', 'మీటర్', 'లీటర్', 'సీసా'];
// Small words around a command, in the three languages the rules know
const GLUE = P(['the', 'a', 'an', 'my', 'me', 'to', 'is', 'it', 'its', 'of', 'for', 'from', 'please', 'now', 'this', 'that', 'and', 'as', 'at', 'are', 'was', 'has', 'been', 'be', 'make', 'mark',
  'set', 'change', 'i', 'have', 'did', 'do', 'all', 'month', 'this month', 'today', 'how', 'much', 'can', 'you', 'will', 'should', 'just', 'ok', 'okay', 'yes', 'item', 'per', 'each', 'new price', 'price of',
  'का', 'की', 'के', 'को', 'है', 'हैं', 'था', 'गया', 'गई', 'गयी', 'हो', 'कर', 'करो', 'दो', 'दिया', 'अब', 'मेरे', 'मेरा', 'मेरी', 'इस', 'महीने', 'कितना', 'से', 'में', 'पर', 'जी', 'ये', 'यह', 'वाला',
  'ka', 'ki', 'ke', 'ko', 'hai', 'ho', 'gaya', 'karo', 'ab', 'mera', 'mere', 'is', 'mahine', 'kitna',
  'నా', 'ఈ', 'నెల', 'ఎంత', 'ని', 'ను', 'కి', 'గా', 'అయింది', 'అయ్యింది', 'చేయి', 'చేయండి', 'చెయ్', 'ఇప్పుడు', 'ఇక', 'ఆ', 'ది', 'మా', 'నేను', 'నెలలో', 'చేసాను', 'అండి']);

// ---------------------------------------------------------------- matching the seller's own things
const GENERIC = new Set(['tailors', 'tailor', 'shop', 'store', 'stores', 'traders', 'trader', 'centre', 'center', 'works', 'mart', 'and', 'sons', 'the', 'co', 'enterprises', 'general', 'kirana']
  .map(canon));
// Does a word said match a word of a name (in any script)? "లక్ష్మి" = "Lakshmi", "tailors" = "టైలర్స్"
const sameWord = (said, name) => {
  const a = canon(said), b = canon(name);
  if (a.length < 3 || b.length < 3) return a === b && a.length > 0;
  return a === b || similarity(a, b) >= 0.75 || (b.length >= 4 && a.startsWith(b) && a.length - b.length <= 3);
};
// An item's names exist in every language: a word is matched against the name in its own script (a Telugu
// "ప్లగ్" is never "black"); an item of the seller's own, named once, is matched in any script.
const scriptOf = (w) => { const c = String(w ?? '').codePointAt(0) ?? 0; return c < 0x250 ? 'latin' : c >> 7; };
const sameItemWord = (said, name, scripts) => (scriptOf(said) === scriptOf(name) || !scripts.has(scriptOf(said)))
  && (() => { const a = canon(said), b = canon(name); return a.length >= 2 && b.length >= 2 && (a === b || (b.length >= 3 && a.startsWith(b) && a.length - b.length <= 3) || (a.length >= 3 && b.startsWith(a) && b.length - a.length <= 2) || (Math.min(a.length, b.length) >= 4 && similarity(a, b) >= 0.8)); })();
const nameWords = (s) => String(s ?? '').replace(/[(（][^)）]*[)）]/g, ' ').toLowerCase().replace(/['’.,]/g, ' ').split(/\s+/).filter(Boolean);
const baseOf = (s) => String(s ?? '').replace(/\s*[(（][^)）]*[)）]\s*$/, '').trim();

// The shops on the seller's orders that the sentence names: best match first; [] when none is named
function shopsNamed(tokens, used, orders) {
  const shops = [...new Set(orders.map((o) => o.shopName))];
  const common = new Set(); // a word in two shops' names tells them apart from nothing
  const seenWord = new Map();
  for (const s of shops) for (const w of new Set(nameWords(s).map(canon))) seenWord.set(w, (seenWord.get(w) ?? 0) + 1);
  for (const [w, n] of seenWord) if (n > 1) common.add(w);
  const scored = shops.map((shop) => {
    const ws = nameWords(shop);
    let score = 0, telling = 0;
    const at = new Set();
    for (const w of ws) {
      const i = tokens.findIndex((tok, k) => !used.has(k) && !isNum(tok) && sameWord(tok, w));
      if (i < 0) continue;
      at.add(i);
      score++;
      if (!GENERIC.has(canon(w)) && !common.has(canon(w))) telling++;
    }
    return { shop, score, telling, at };
  }).filter((x) => x.telling > 0).sort((a, b) => b.score - a.score || b.telling - a.telling);
  if (!scored.length) return [];
  return scored.filter((x) => x.score === scored[0].score);
}

// The price-list items a sentence names, by their name in any language: best match first
function itemsNamed(tokens, used, items) {
  const scored = items.map((it) => {
    const names = [...new Set(Object.values(it.names ?? {}).map(baseOf).filter(Boolean))];
    const scripts = new Set(names.flatMap(nameWords).map(scriptOf));
    let best = { score: 0, of: 1, at: new Set() };
    for (const n of names) {
      const ws = nameWords(n);
      const at = new Set();
      for (const w of ws) {
        const k = tokens.findIndex((tok, j) => !used.has(j) && !at.has(j) && !isNum(tok) && sameItemWord(tok, w, scripts));
        if (k >= 0) at.add(k);
      }
      // more of the name said wins, then a shorter name (all of "zips" over half of "black thread")
      if (at.size > best.score || (at.size === best.score && at.size && ws.length < best.of)) best = { score: at.size, of: ws.length, at };
    }
    return { it, ...best, whole: best.score === best.of };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || Number(b.whole) - Number(a.whole) || a.of - b.of);
  if (!scored.length) return [];
  const top = scored[0];
  // "thread" names black thread and white thread alike; "black thread" names one
  return scored.filter((x) => x.score === top.score && x.whole === top.whole && x.of === top.of);
}

// ---------------------------------------------------------------- the card
// ctx: { lang, orders, items, ledger, itemName(en, lang) }
// Returns { kind, say, confirm, ... }. kind is one of: move, read_orders, ledger, call, price, add_item,
// item_on, speak_new, ask, refuse, unknown.
export function understandSeller(text, ctx) {
  const lang = LANG_KEYS.includes(ctx.lang) ? ctx.lang : 'en';
  const say = (key, params) => t(lang, key, params);
  const tokens = words(String(text ?? '').slice(0, 400));
  const out = (card) => ({ ...card, say: card.say ?? '', confirm: Boolean(card.confirm) });
  if (!tokens.length) return out({ kind: 'unknown', say: say('sp_vUnknown') });
  const orders = ctx.orders ?? [];
  const items = ctx.items ?? [];
  const nums = tokens.map((tok, i) => (isNum(tok) ? i : -1)).filter((i) => i >= 0);
  const orderAt = hits(tokens, ORDER);
  const itemLabel = (it) => baseOf(it.names?.[lang] || it.names?.en || '');
  const shopOrderLine = (o) => say('sp_vOrderLine', {
    id: o.id, shop: o.shopName, amount: money(o.total), pay: say(o.pay === 'upi' ? 'payUpi' : 'payCod'), status: say(`supplyStatus_${o.status}`),
    items: o.items.map((i) => `${baseOf(ctx.itemName(i.name, lang))} × ${i.qty}`).join(', '),
  });

  // 1. New orders read aloud as they come: on, or off
  if (has(tokens, ALOUD) && (orderAt.length || has(tokens, READ) || has(tokens, NEW))) {
    const on = !has(tokens, OFF);
    return out({ kind: 'speak_new', on, say: say(on ? 'sp_vSpeakNewOn' : 'sp_vSpeakNewOff') });
  }

  // 2. Which order the sentence is about: its number ("order 12", "ऑर्डर नंबर 12", "#12"), else the shop named
  let orderId = null;
  for (const h of orderAt) {
    let j = h.i + h.n;
    if (NUMBER_WORD.has(tokens[j])) j++;
    if (isNum(tokens[j])) { orderId = Number(tokens[j]); break; }
    if (isNum(tokens[h.i - 1]) && !orderId) orderId = Number(tokens[h.i - 1]); // "12 నంబర్ ఆర్డర్", "12 ऑर्डर"
  }
  const hashAt = tokens.indexOf('#');
  if (orderId === null && hashAt >= 0 && isNum(tokens[hashAt + 1])) orderId = Number(tokens[hashAt + 1]);
  const move = MOVES.find(([, list]) => has(tokens, list))?.[0] ?? null;
  const calling = has(tokens, CALL);
  if (orderId === null && (move || calling) && nums.length === 1 && !has(tokens, PRICE) && !has(tokens, ADD)) orderId = Number(tokens[nums[0]]);
  const byShop = shopsNamed(tokens, new Set(nums), orders);

  // 3. Calling a shop: by name or by its order's number. A phone starts a call only on a tap: the card has the button.
  if (calling && (orderId !== null || byShop.length) && !move) {
    const o = orderId !== null ? orders.find((x) => x.id === orderId) : orders.find((x) => x.shopName === byShop[0].shop);
    if (!o) return out({ kind: 'refuse', reason: 'no_order', orderId, say: say('sp_vNoOrder', { id: orderId }) });
    if (byShop.length > 1 && orderId === null) return out({ kind: 'ask', reason: 'which_shop', shops: byShop.map((x) => x.shop), say: say('sp_vWhichShop', { shops: byShop.map((x) => x.shop).join(', ') }) });
    const phone = String(o.shopPhone ?? '').replace(/\D/g, '').slice(-10);
    if (!phone) return out({ kind: 'refuse', reason: 'no_phone', orderId: o.id, shop: o.shopName, say: say('sp_vNoPhone', { shop: o.shopName }) });
    return out({ kind: 'call', orderId: o.id, shop: o.shopName, phone, say: say('sp_vCall', { shop: o.shopName }) });
  }

  // 4. An order moved on: accepted, out for delivery, delivered, or declined
  if (move && (orderId !== null || byShop.length) && !has(tokens, PRICE)) {
    let o = null;
    if (orderId !== null) {
      o = orders.find((x) => x.id === orderId);
      // never another seller's order: theirs is simply not found, as an order that does not exist
      if (!o) return out({ kind: 'refuse', reason: 'no_order', orderId, say: say('sp_vNoOrder', { id: orderId }) });
    } else {
      if (byShop.length > 1) return out({ kind: 'ask', reason: 'which_shop', shops: byShop.map((x) => x.shop), say: say('sp_vWhichShop', { shops: byShop.map((x) => x.shop).join(', ') }) });
      const theirs = orders.filter((x) => x.shopName === byShop[0].shop);
      // the order this is the very next step for ("delivered": the one out for delivery), else any that can get there
      const next = theirs.filter((x) => stepsTo(x.status, move)?.length === 1);
      const can = next.length ? next : theirs.filter((x) => stepsTo(x.status, move));
      if (can.length > 1) return out({ kind: 'ask', reason: 'which_order', shop: byShop[0].shop, orderIds: can.map((x) => x.id), say: say('sp_vWhichOrder', { shop: byShop[0].shop, ids: can.map((x) => x.id).join(', ') }) });
      o = can[0] ?? theirs[0];
    }
    const steps = stepsTo(o.status, move);
    if (!steps) return out({ kind: 'refuse', reason: 'step', orderId: o.id, status: o.status, say: say('sp_vStep', { id: o.id, status: say(`supplyStatus_${o.status}`) }) });
    return out({ kind: 'move', orderId: o.id, status: move, steps, from: o.status, shop: o.shopName, total: o.total, confirm: true,
      say: `${say(`sp_vMove_${move}`, { id: o.id, shop: o.shopName, amount: money(o.total) })} ${say('sp_vYesNo')}` });
  }
  // "accept the new order": with no number and no shop, the one order that can take that step, if there is one
  if (move && orderId === null && orderAt.length && !nums.length && !has(tokens, PRICE)) {
    const can = orders.filter((x) => stepsTo(x.status, move));
    if (can.length === 1) return understandSeller(`order ${can[0].id} ${text}`, ctx);
    if (can.length > 1 && !has(tokens, READ)) return out({ kind: 'ask', reason: 'which_order', orderIds: can.map((x) => x.id), say: say('sp_vWhichNumber', { ids: can.map((x) => x.id).join(', ') }) });
  }
  if (orderId !== null && !orders.some((x) => x.id === orderId) && (orderAt.length || move)) {
    return out({ kind: 'refuse', reason: 'no_order', orderId, say: say('sp_vNoOrder', { id: orderId }) });
  }

  // 5. The orders, read out: new ones, the ones on their way, or all still open
  if (orderAt.length && !nums.length && (has(tokens, READ) || has(tokens, NEW) || has(tokens, GOING) || tokens.length <= 3)) {
    const which = has(tokens, NEW) ? 'new' : has(tokens, GOING) || has(tokens, MOVES[1][1]) ? 'going' : 'open';
    const list = orders.filter((o) => (which === 'new' ? o.status === 'placed' : which === 'going' ? ['accepted', 'out'].includes(o.status) : ['placed', 'accepted', 'out'].includes(o.status)));
    if (!list.length) return out({ kind: 'read_orders', which, orderIds: [], say: say(`sp_vNoOrders_${which}`) });
    const shown = list.slice(0, 5);
    const more = list.length - shown.length;
    return out({ kind: 'read_orders', which, orderIds: list.map((o) => o.id),
      say: [say(`sp_vOrdersCount_${which}`, { n: list.length }), ...shown.map(shopOrderLine), ...(more > 0 ? [say('sp_vOrdersMore', { n: more })] : [])].join(' ') });
  }

  // 6. The price list: a new price, an item of their own, one stopped or sold again
  const itemUsed = new Set();
  const named = itemsNamed(tokens, itemUsed, items);
  const adding = has(tokens, ADD);
  if (adding && nums.length === 1) {
    const price = Number(tokens[nums[0]]);
    const drop = covered(tokens, [ADD, PRICE, GLUE, RUPEES]);
    drop.add(nums[0]);
    let rest = tokens.filter((tok, i) => !drop.has(i));
    // "add zip packet 20": the last word a unit, the rest the name
    let unit = '';
    if (rest.length > 1 && UNITS.includes(rest.at(-1))) unit = rest.pop();
    const name = rest.join(' ').replace(/^\p{Ll}/u, (c) => c.toUpperCase());
    if (!(Number.isInteger(price) && price >= 1 && price <= 1e7) || [...name].length < 2) return out({ kind: 'unknown', say: say('sp_vAddHow') });
    // an item already on the list but not sold, its whole name said and nothing more: back on sale at that price
    const same = named.length === 1 && named[0].whole && !unit && named[0].score === rest.length && !named[0].it.on ? named[0].it : null;
    if (same) return priceCard(same, price);
    return out({ kind: 'add_item', name, unit, price, confirm: true, say: `${say('sp_vAdd', { item: unit ? `${name} (${unit})` : name, price: money(price) })} ${say('sp_vYesNo')}` });
  }
  if (named.length && nums.length === 1 && !orderAt.length) {
    const price = Number(tokens[nums[0]]);
    if (named.length > 1) return out({ kind: 'ask', reason: 'which_item', itemIds: named.map((x) => x.it.id), say: say('sp_vWhichItem', { items: named.map((x) => itemLabel(x.it)).join(', ') }) });
    if (!(Number.isInteger(price) && price >= 1 && price <= 1e7)) return out({ kind: 'unknown', say: say('sp_vUnknown') });
    return priceCard(named[0].it, price);
  }
  if (named.length && !nums.length && !orderAt.length && (has(tokens, STOP_SELL) || has(tokens, START_SELL))) {
    if (named.length > 1) return out({ kind: 'ask', reason: 'which_item', itemIds: named.map((x) => x.it.id), say: say('sp_vWhichItem', { items: named.map((x) => itemLabel(x.it)).join(', ') }) });
    const it = named[0].it;
    const on = !has(tokens, STOP_SELL);
    if (Boolean(it.on) === on) return out({ kind: 'refuse', reason: on ? 'already_on' : 'already_off', itemId: it.id, say: say(on ? 'sp_vAlreadyOn' : 'sp_vAlreadyOff', { item: itemLabel(it) }) });
    return out({ kind: 'item_on', itemId: it.id, item: itemLabel(it), on, price: it.price, confirm: true,
      say: `${say(on ? 'sp_vStart' : 'sp_vStop', { item: itemLabel(it), price: money(it.price) })} ${say('sp_vYesNo')}` });
  }

  // 7. The month's sales and the commission on them
  if (has(tokens, LEDGER) && !nums.length) {
    const l = ctx.ledger ?? { monthSales: 0, monthCommission: 0, sales: 0, orders: 0, pct: 5 };
    return out({ kind: 'ledger', say: say('sp_vLedger', { sales: money(l.monthSales), commission: money(l.monthCommission), keep: money(l.monthSales - l.monthCommission),
      pct: l.pct, orders: l.orders, total: money(l.sales) }) });
  }

  // A price said for something not on the list
  if (nums.length === 1 && (has(tokens, PRICE) || has(tokens, STOP_SELL)) && !orderAt.length) return out({ kind: 'refuse', reason: 'no_item', say: say('sp_vNoItem') });
  return out({ kind: 'unknown', say: say('sp_vUnknown') });

  function priceCard(it, price) {
    const label = itemLabel(it);
    if (it.price === price && it.on) return out({ kind: 'refuse', reason: 'same_price', itemId: it.id, say: say('sp_vPriceSame', { item: label, price: money(price) }) });
    return out({ kind: 'price', itemId: it.id, item: label, price, from: it.price, on: true, confirm: true,
      say: `${say('sp_vPrice', { item: label, from: money(it.price), price: money(price) })} ${say('sp_vYesNo')}` });
  }
}

// What the AI is told the seller may say: plain English commands the rules above read
export const SELLER_COMMANDS = [
  'accept order <number>', 'decline order <number>', 'order <number> is out for delivery', 'order <number> is delivered',
  '<shop name> order is delivered', 'read my new orders', 'read my orders', 'how much did I sell this month',
  'call <shop name>', '<item> price <amount>', 'add <item> <unit> <amount> rupees', 'stop selling <item>', 'start selling <item> again',
  'read new orders aloud', 'stop reading new orders aloud',
];

// ---------------------------------------------------------------- one sentence fills the sign-up form
// "Sri Lakshmi Tailoring Materials, owner Ravi, 90000 12345, Begum Bazaar Hyderabad, I sell to tailors and salons"
// -> { name, ownerName, phone, area, businesses }. Only what was said is filled; every field is still checked
// by the form and by the server when it is sent. A PIN is never read from speech: it is typed.
const OWNER_CUE = /(?:^|\s)(?:owner(?:\s+is)?|owner\s+name(?:\s+is)?|my\s+name\s+is|name\s+is|i\s+am|this\s+is|मालिक(?:\s+का\s+नाम)?|मेरा\s+नाम|नाम|ओनर|मैं|ఓనర్|యజమాని|నా\s+పేరు|పేరు|నేను)\s*[:-]?\s*/iu;
const SELL_CUE = /(?:^|\s)(?:sell|sells|selling|supply|supplies|supplier|deal|deals|for|to)(?=\s|$)|बेच|सप्लाई|के\s+लिए|(?:^|\s)को(?=\s|$)|అమ్ము|సప్లై|కోసం|కు(?=\s|$)|లకు/iu;
const PHONE_CUE = /\b(?:phone|mobile|number|no|contact)\b|फोन|फ़ोन|मोबाइल|नंबर|ఫోన్|మొబైల్|నంబర్|నెంబర్/giu;
const AREA_CUE = /^(?:in|at|area|address|located\s+(?:in|at)|shop\s+(?:is\s+)?(?:in|at)|from|एरिया|पता|में|ఏరియా|అడ్రస్|లో)\s*[:-]?\s*/iu;
// Words for a kind of shop beyond its own name: who a seller says they sell to
const KIND_MORE = { tailor: ['darzi', 'darji', 'दर्ज़ी', 'दर्जी', 'దర్జీ', 'boutique'], salon: ['barber', 'parlour', 'parlor', 'सैलून', 'नाई', 'పార్లర్', 'సెలూన్'],
  kirana: ['grocery', 'groceries', 'किराना', 'కిరాణా'], mechanic: ['garage', 'garages', 'मैकेनिक', 'మెకానిక్'], tiffin: ['hotel', 'hotels', 'mess', 'canteen'],
  mobile: ['mobile', 'phone'], laundry: ['dhobi', 'धोबी', 'చాకలి', 'ironing'] };
// Stricter than names on orders: the same word, or it with an ending ("tailors", "టైలర్లకు")
const sameKindWord = (said, name) => {
  const a = canon(said), b = canon(name);
  return a.length >= 3 && b.length >= 3 && (a === b || (b.length >= 4 && a.startsWith(b) && a.length - b.length <= 4) || (Math.min(a.length, b.length) >= 5 && similarity(a, b) >= 0.85));
};
const KIND_WORDS = BUSINESSES.map((b) => ({ key: b.key, words: [...new Set([b.key, ...(KIND_MORE[b.key] ?? []), ...Object.values(b.name ?? {}).flatMap(nameWords)])]
  .filter((w) => !['shop', 'store', 'bunk', 'centre', 'దుకాణం', 'షాప్', 'దుకాన్', 'दुकान', 'की', 'కి', '/', 'అంగడి'].includes(w) && [...w].length >= 3) }));

export function readSignup(text) {
  const raw = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 400);
  const fields = {};
  if (!raw) return fields;
  // the phone: ten digits however they are grouped ("90000 12345", "९०००० १२३४५", "+91 ..."), starting 6 to 9
  const digitsOf = (s) => tokenize(s).filter(isNum).join('');
  const parts = raw.split(/\s*[,;।\n]+\s*/u).filter(Boolean);
  const rest = [];
  for (const part of parts) {
    const d = digitsOf(part);
    const phone = /(?:91)?([6-9]\d{9})$/.exec(d)?.[1];
    if (phone && !fields.phone) {
      fields.phone = phone;
      const left = part.replace(/[+\d०-९౦-౯\s-]{6,}/gu, ' ').replace(PHONE_CUE, ' ').replace(/\s+/g, ' ').trim();
      if (left.length >= 2 && !OWNER_CUE.test(` ${left}`)) rest.push(left);
      else if (OWNER_CUE.test(` ${left}`)) rest.push(left);
      continue;
    }
    rest.push(part);
  }
  const unread = [];
  for (const part of rest) {
    if (/(?:^|\s)(?:pin|pin code|password)(?=\s|$|\d)|पिन|పిన్|పాస్‌వర్డ్/iu.test(part)) continue; // a PIN said aloud is never read
    const owner = OWNER_CUE.exec(` ${part}`);
    if (owner && !fields.ownerName) {
      const after = ` ${part}`.slice(owner.index + owner[0].length).trim();
      const name = after.split(/\s+(?:and|aur|और|మరియు)(?:\s+|$)/iu)[0].split(/\s+/).slice(0, 3).join(' ').replace(/[.?!]+$/, '');
      if ([...name].length >= 2) { fields.ownerName = name; continue; }
    }
    const tokens = tokenize(part);
    const kinds = KIND_WORDS.filter((k) => k.words.some((w) => tokens.some((tok) => [...tok].length >= 3 && sameKindWord(tok, w)))).map((k) => k.key);
    if (kinds.length && (SELL_CUE.test(part) || kinds.length >= 1 && unread.length >= 1)) {
      fields.businesses = [...new Set([...(fields.businesses ?? []), ...kinds])];
      continue;
    }
    unread.push(part);
  }
  // the first thing said that is none of these is the business's name; the next, where it is
  const clean = (s) => s.replace(/[.?!]+$/, '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (unread[0]) fields.name = clean(unread[0]).slice(0, 60);
  if (unread[1]) fields.area = clean(unread.slice(1).join(', ').replace(AREA_CUE, ''));
  for (const k of Object.keys(fields)) if (typeof fields[k] === 'string' && [...fields[k]].length < 2) delete fields[k];
  return fields;
}
