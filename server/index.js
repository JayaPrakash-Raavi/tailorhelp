// VyapariHelp server: plain Node, no framework, no dependencies.
import http from 'node:http';
import { readFile, writeFile, stat } from 'node:fs/promises';
import { brotliCompress, brotliCompressSync, gzip, gzipSync, constants as ZLIB } from 'node:zlib';
import { promisify } from 'node:util';
import { rmSync } from 'node:fs';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import path from 'node:path';
import * as db from './db.js';
import * as parser from './parser.js';
import { parseVoiceBill } from './voice-bill.js';
import { presentSheet, spokenLang, SHEET_LANGS } from './sheet-lang.js';
import { refineVoiceBill, aiRefinerAvailable, getAiRefinerConfig, placeBySpeech } from './ai-refiner.js';
import { transcribe, rephrase, rephraseSeller, pickQuestion, questionFrom, localSpeechSet, localAiSet, aiProvider, readCard, lastAnswered, trusted, counterDeadline } from './local-ai.js';
import { take, roomLeft, withCaller } from './usage.js';
import { cardPrompt, cleanCard, mergeCards, wordCount, LONG_WORDS, cardFields, changedFields } from './second-read.js';
import { STATUSES, MEASURE_FIELDS } from './lexicon.js';
import { transcribeSarvam, synthesizeSarvam, sarvamSet } from './sarvam.js';
import * as accounts from './accounts.js';
import { converse, forget as forgetTalk, agentSet } from './agent.js';
import { BUSINESSES, publicBusiness, examplesFor, businessOf } from './businesses.js';
import { KEYWORDS, NUMBER_WORDS, NOT_NAMES, NAME_FILLERS } from './lexicon.js';
import { normalize, isNum, findKw, prepare, tokenize, groupNumbers, canon, similarity, findDate, addDays } from './text.js';
import { sayFractions, isWeightWord, unitSaid } from './quantity.js';
import { readDetails, mergeDetails, saysMore, isSecret } from './details.js';
import { unitOf, cleanQty, lineTotal, itemsTotal, baseName } from '../public/units.js';
import { readPriceList, pricePhotoSet } from './price-photo.js';
import { LANG_KEYS, MODEL_FIRST } from '../public/i18n.js';
import { allNames } from './more-langs.js';
import { receiptPage, trackingPage } from './share-pages.js';
// Cloud services resting after a failure (rest.js): told to the page, so it uses what works without them
import { rest as restService, awake as serviceAwake, restingNow } from './rest.js';
import { ttsResting } from './sarvam.js';
import { agentResting } from './agent.js';
import { pricePhotoResting } from './price-photo.js';
import { refinerResting } from './ai-refiner.js';
import { counterAiResting } from './local-ai.js';
import * as market from './market.js';
import * as admin from './admin.js';
import { SELLERS, COMMISSION_PCT } from './supplies-data.js';
import { tr } from './more-langs.js';
import { understandSeller, readSignup, SELLER_COMMANDS } from './seller-voice.js';
import { priceListSaid } from './price-voice.js';
import { undoSaid, languageSaid, pageSaid, suppliesAsked, supplyCueSaid, customerAsked, editSaid, priceSaid, priceOnly, candidatePicked, moneyAsked, closeSaid, remindSaid, changeSaid, refundSaid } from './voice-commands.js';

// SINGLE_SHOP=1: one shop on one computer, no sign-in (as before, and what the tests use).
// Otherwise every owner signs in and gets a shop of their own.
const SINGLE = process.env.SINGLE_SHOP === '1';

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(import.meta.dirname, '..', 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8',
};
const PHOTO_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
// A real calendar day, not just the right shape: 2026-02-30 is refused.
const realDate = (v) => {
  if (typeof v !== 'string' || !ISO_DATE.test(v)) return false;
  const d = new Date(`${v}T00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
};
const MAX_QTY = 100;
const BACKUP_MAX = 15e6; // a backup file put back (a busy shop's year is well under 2 MB)

class Problem extends Error {
  constructor(status, code, extra = {}) { super(code); this.status = status; this.code = code; this.extra = extra; }
}

// Why a speech engine did not write a sentence down, in the words the card uses ("How this was understood"):
// 'slow' no answer in time, 'down' unreachable or failing, 'limit' out of credit, 'empty' no words came back,
// 'off' not set up. The cloud rests like every other cloud service (rest.js): out of credit or refused for 10 minutes,
// down or slow for 2, so later sentences do not wait on a dead call first. A miss on one clip does not rest it.
const SPEECH_WHY = { sarvam_slow: 'slow', local_speech_slow: 'slow', sarvam_quota: 'limit', sarvam_key: 'down', sarvam_unreachable: 'down',
  local_speech_unreachable: 'down', sarvam_error: 'down', local_speech_error: 'down', sarvam_empty: 'empty', sarvam_not_set: 'off', local_speech_not_set: 'off' };
const speechWhy = (e) => SPEECH_WHY[e?.code] ?? 'down';
let cloudSpeechCause = null; // why cloud speech was rested last ('sarvam_slow'), said again while it rests

// The paid cloud services are reported off a little before the day's limit (usage.js): the page then uses
// the browser's own speech and the rules, and nothing in progress is refused.
// A service resting after a failure is reported off too, with `resting` saying which and for how many seconds more,
// so the page uses the phone's voice, the rules' reading or the Counter meanwhile instead of waiting on it.
// (Cloud speech stays on: the page keeps the owner's choice, and hears with the phone while it rests.)
function restingServices() {
  const all = { stt: restingNow('stt'), tts: ttsResting(), agent: agentResting(), photo: pricePhotoResting(), refiner: refinerResting(), counterAi: counterAiResting() };
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v));
}
const features = () => {
  const room = roomLeft();
  const resting = restingServices();
  return { localSpeech: localSpeechSet(), localAi: localAiSet(), sarvam: sarvamSet() && room, sarvamTTS: sarvamSet() && room && !resting.tts,
    aiRefiner: aiRefinerAvailable() && !resting.refiner, agent: agentSet() && room && !resting.agent, pricePhoto: pricePhotoSet() && room && !resting.photo,
    ...(Object.keys(resting).length ? { resting } : {}) };
};
// The kind of shop, with its own words and example sentences in every language.
function businessState() {
  const b = db.currentBusiness();
  return { ...publicBusiness(b), text: b.text, examples: Object.fromEntries(SHEET_LANGS.map((l) => [l, examplesFor(b, l)])) };
}

const state = () => ({
  business: businessState(),
  shop: SINGLE ? null : { name: db.currentShop().owner?.shopName ?? '', phone: db.currentShop().owner?.phone ?? '', demo: Boolean(db.currentShop().owner?.trial) },
  services: db.listServices().map(({ keywords, ...s }) => s),
  customers: db.listCustomers(),
  orders: db.listOrders(),
  measurements: db.latestMeasurements(),
  payments: db.listPayments(),
  tailors: db.listTailors(),
  owner: { pinSet: Boolean(db.getSetting('owner_pin')) },
  sample: db.hasSample(), // the made-up customers and orders are still in the shop
  collectedToday: db.paymentsOn(db.localToday()),
  features: features(),
});

// The phone's own date is "today", so a phone a few hours ahead of the shop computer still agrees
// with its own screen. It is believed only within a day of the server's clock: otherwise a request
// could claim an old date to undo an old payment or order, or book money on a past day.
const today = (body) => {
  const server = db.localToday();
  const said = body?.today;
  if (!realDate(said)) return server;
  return Math.abs(Date.parse(`${said}T00:00:00Z`) - Date.parse(`${server}T00:00:00Z`)) <= 864e5 ? said : server;
};

// Words between a number and what is sold that only say how it is counted: "2 kg rice", "ఒక లీటర్ పాలు".
const UNIT_WORDS = ['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms', 'litre', 'litres', 'liter', 'liters', 'ltr', 'packet', 'packets', 'pack', 'packs',
  'piece', 'pieces', 'pcs', 'bottle', 'bottles', 'plate', 'plates', 'bunch', 'bunches', 'strip', 'strips', 'page', 'pages', 'moora',
  'किलो', 'लीटर', 'पैकेट', 'पीस', 'प्लेट', 'बोतल', 'गड्डी', 'पेज'].map(normalize);
const UNIT_STEMS = ['కేజీ', 'కిలో', 'లీటర', 'ప్యాకెట', 'పీస', 'ప్లేట', 'బాటిల', 'మూర', 'కట్ట', 'పేజీ',
  'கிலோ', 'லிட்டர', 'பாக்கெட', 'பீஸ', 'பிளேட', 'பாட்டில', 'முழ', 'கட்டு', 'பக்க',
  'ಕೆಜಿ', 'ಕೇಜಿ', 'ಕಿಲೋ', 'ಲೀಟರ', 'ಪ್ಯಾಕೆಟ', 'ಪೀಸ', 'ಪ್ಲೇಟ', 'ಬಾಟಲ', 'ಮೊಳ', 'ಕಟ್ಟು', 'ಪೇಜ', 'ಡಜನ'].map(normalize);
const isUnitWord = (n) => UNIT_WORDS.includes(n) || UNIT_STEMS.some((u) => n.startsWith(u));
const isCount = (n) => isNum(n) || NUMBER_WORDS.has(n);
// "On credit", in the words shops use: the sale is saved with the money still owed.
const CREDIT = prepare(['on credit', 'credit', 'udhar', 'udhaar', 'udhari', 'khata', 'khate', 'baki', 'baaki', 'appu', 'kadan',
  'বাকি', 'বাকিতে', 'ধার', 'ধারে', 'খাতা', 'खाते', 'उधारी', 'ઉધાર', 'ઉધારે', 'ખાતે', 'കടം', 'പറ്റ്', 'ਉਧਾਰ', 'ਖਾਤੇ', 'ଉଧାର', 'ବାକି',
  'उधार', 'उधारी', 'खाता', 'खाते', 'बाकी', 'అప్పు', 'ఖాతా', 'అరువు', 'கடன', 'கணக்கில', 'ಸಾಲ', 'ಉದ್ರಿ', 'ಖಾತೆ', 'ಲೆಕ್ಕಕ್ಕೆ', 'saala', 'udri',
  // Paying later, said outright: "paise baad mein", "paise kal degi", "Meena ke naam pe likh do", "pay later", "తర్వాత ఇస్తా".
  // (The whole phrase is taken out, so the "kal" in "paise kal degi" is never read as a date the work is due.)
  'paise baad mein', 'paise baad me', 'paisa baad mein', 'paisa baad me', 'baad mein dega', 'baad mein degi', 'baad mein denge', 'baad mein', 'baad me',
  'paise kal', 'paisa kal', 'kal dega', 'kal degi', 'kal denge', 'kal de dega', 'kal de degi', 'kal de denge',
  'पैसे बाद में', 'बाद में देगा', 'बाद में देगी', 'बाद में देंगे', 'बाद में', 'पैसे कल', 'कल देगा', 'कल देगी', 'कल देंगे',
  'naam pe likh do', 'naam pe likh', 'naam par likh', 'naam pe likho', 'naam par likho', 'naam se likh', 'naam likh do', 'naam likh lo',
  'khate mein likh', 'khate me likh', 'khata mein likh', 'likh do', 'likh lo', 'likh dena', 'likh lena',
  'नाम पे लिख', 'नाम पर लिख', 'नाम लिख', 'खाते में लिख', 'लिख दो', 'लिख लो', 'लिख देना',
  'pay later', 'paying later', 'will pay later', 'pays later', 'later pay', 'pay tomorrow', 'will pay tomorrow', 'pay next week',
  'తర్వాత ఇస్తా', 'తరువాత ఇస్తా', 'తర్వాత ఇస్తార', 'తర్వాత కడతా', 'తర్వాత కడతార', 'రేపు ఇస్తా', 'రేపు కడతా', 'tarvata istha', 'tarvata ista', 'taruvata istha',
  'அப்புறம் தர்றேன்', 'அப்புறம் தருவ', 'அப்புறம் தர', 'அப்புறம் கொடுக்', 'பிறகு தர', 'நாளைக்கு தர', 'appuram tharen', 'appuram tharren',
  'ಆಮೇಲೆ ಕೊಡ', 'ನಾಳೆ ಕೊಡ', 'ಬಾಕಿ ಇಡ', 'বাকি রইল', 'বাকি থাকল', 'পরে দেবে', 'পরে দেব', 'नंतर देईल', 'પછી આપશે', 'പിന്നെ തരാം', 'ਬਾਅਦ ਵਿੱਚ', 'ପରେ ଦେବ']);
const WALK_IN = 'Walk-in';
const ASKING = prepare([...KEYWORDS.question, ...KEYWORDS.whoWord, ...KEYWORDS.howMuch, ...KEYWORDS.countWord]);

// A sentence as the counter's rules should read it, for a shop that sells by the kilo or the litre:
// counting words after a number are dropped, and "on credit" is noted and taken out.
function shopWords(text, business, customers = []) {
  if (business.measures) return { said: text, credit: false, method: null };
  const words = sayFractions(text).split(/\s+/).filter(Boolean);
  const norms = words.map((w) => normalize(w));
  const sale = business.flow === 'sale';
  // "Appu" and "Baki" are names too: a saved customer called that is the customer, not "on credit"
  const firstNames = new Set(customers.map((c) => normalize(String(c.name ?? '').split(/\s+/)[0])).filter(Boolean));
  let named = false; // only one of them is the name: "Appu 2 soap appu" is Appu, on credit
  // "kiska kitna udhaar baaki hai" asks who owes: its credit words stay, for the question to be read
  const asking = /\?/.test(text) || findKw(norms, ASKING).length > 0;
  const creditAt = new Set(sale && !asking ? findKw(norms, CREDIT).filter((h) => !(h.n === 1 && !named && firstNames.has(norms[h.i]) && (named = true)))
    .flatMap((h) => Array.from({ length: h.n }, (_, k) => h.i + k)) : []);
  const kept = words.filter((w, i) => !creditAt.has(i) && !(i > 0 && isUnitWord(norms[i]) && !isWeightWord(norms[i]) && isCount(norms[i - 1])));
  const method = ['upi', 'card'].find((m) => findKw(norms, prepare(KEYWORDS[m])).length > 0) ?? null;
  return { said: kept.join(' '), credit: creditAt.size > 0, method };
}

// A sale at the counter: handed over now and, unless it is on credit, paid in full now. Without a name
// it is a walk-in customer, so a quick sale never waits for one.
function asSale(draft, words, ctx, business) {
  if (business.flow !== 'sale' || draft.intent !== 'new_order') return draft;
  const d = { ...draft, sale: true };
  if ((words.credit || d.credit) && !d.customer && !d.candidates?.length && !d.newCustomer?.name) {
    // Money owed has to be someone's: a sale on credit with no name asks who it is for
    if (!d.missing?.includes('customer')) d.missing = [...(d.missing ?? []), 'customer'];
  } else if (!d.customer && !d.candidates?.length && !d.newCustomer?.name) {
    const walkIn = ctx.customers.find((c) => c.name === WALK_IN);
    if (walkIn) d.customer = walkIn; else d.newCustomer = { name: WALK_IN, phone: '' };
    d.missing = (d.missing ?? []).filter((m) => m !== 'customer');
  }
  if (words.credit) d.credit = true;
  if (words.method) d.payMethod = words.method;
  const priced = (d.items ?? []).every((it) => Number.isFinite(Number(it.price ?? ctx.services.find((s) => s.id === it.serviceId)?.price)));
  if (!d.credit && (d.advance === null || d.advance === undefined) && d.items?.length && priced) {
    const sum = d.items.reduce((s, it) => s + lineTotal(it.qty, it.price ?? ctx.services.find((x) => x.id === it.serviceId)?.price), 0);
    const total = d.finalPrice !== undefined && d.finalPrice !== null ? Number(d.finalPrice) : sum - (Number(d.discount) || 0);
    if (total > 0) d.advance = total;
  }
  return d;
}

// "Lakshmi 500 udhaar", "लक्ष्मी 500 उधार", "write 500 in Lakshmi's khata", "Lakshmi took goods worth 500 on credit":
// a sum said on credit with no items is credit given, money she now owes. It is never a payment: the card is a sale
// on credit of one "Goods" line of that sum, nothing made up about what was taken. Money said with a payment word
// stays a payment ("Fatima ne 150 de diye udhaar ka" paid off her udhaar), unless it was given to her ("ko ... diya").
const PAID_WORDS = prepare(KEYWORDS.paid);
const GAVE_TO = new Set(['ko', 'को', 'కి', 'కు', 'க்கு', 'ಗೆ']);
const PAID_BY = new Set(['ne', 'ने']);
function creditForGoods(d, words, said, business) {
  if (business.flow !== 'sale' || !words.credit || d.intent !== 'payment' || !(Number(d.amount) > 0) || d.orderId || d.fullBalance) return d;
  const tokens = groupNumbers(tokenize(said));
  if (findKw(tokens, PAID_WORDS).length && !(tokens.some((tk) => GAVE_TO.has(tk)) && !tokens.some((tk) => PAID_BY.has(tk)))) return d;
  const goods = db.goodsService();
  const { amount, method, fullBalance, ...rest } = d;
  return { ...rest, intent: 'new_order', items: [{ serviceId: goods, key: db.GOODS, kind: 'garment', qty: 1, price: Number(amount) }],
    dueDate: null, advance: null, credit: true, missing: (d.missing ?? []).filter((m) => m !== 'amount') };
}

// A counter sale that was paid in full stays paid in full when the card is corrected ("make it 1 kg"):
// the money follows the new total, unless the money itself was what changed.
const draftTotal = (d, ctx) => {
  const sum = itemsTotal((d.items ?? []).map((it) => ({ qty: it.qty, price: it.price ?? ctx.services.find((x) => x.id === it.serviceId)?.price })));
  return d.finalPrice !== undefined && d.finalPrice !== null ? Number(d.finalPrice) : sum - (Number(d.discount) || 0);
};
function paidInFull(before, after, changed, ctx) {
  if (!before.sale || before.credit || after.intent !== 'new_order' || changed.includes('advance')) return after;
  if (Number(before.advance) !== draftTotal(before, ctx)) return after;
  const total = draftTotal(after, ctx);
  return total > 0 && total !== Number(after.advance) ? { ...after, advance: total } : after;
}

// ---------------------------------------------------------------- the owner's own items
// "Add item hair spa 500": a new line on the price list, said in any of the five languages.
const ADD_ITEM = prepare([
  'add item', 'add an item', 'add new item', 'add a new item', 'add one item', 'new item', 'add service', 'add a service', 'add new service',
  'add a new service', 'new service', 'add to price list', 'add to the price list', 'add product', 'new product',
  'नया आइटम', 'नई आइटम', 'आइटम जोड़ो', 'आइटम जोड़ें', 'आइटम जोड़िए', 'आइटम जोड़', 'नया काम जोड़ो', 'नया काम जोड़ें', 'नई सेवा', 'नया सामान जोड़ो', 'नई चीज़ जोड़ो',
  'కొత్త ఐటమ్', 'కొత్త ఐటం', 'ఐటమ్ చేర్చ', 'ఐటం చేర్చ', 'ఐటమ్ యాడ్', 'ఐటం యాడ్', 'కొత్త పని చేర్చ', 'కొత్త సేవ', 'కొత్త వస్తువు',
  'புதிய ஐட்டம்', 'புது ஐட்டம்', 'ஐட்டம் சேர்', 'புதிய பொருள்', 'புது பொருள்', 'பொருள் சேர்', 'புதிய வேலை சேர்', 'புதிய சேவை',
  'ಹೊಸ ಐಟಂ', 'ಹೊಸ ಐಟಮ್', 'ಐಟಂ ಸೇರಿಸ', 'ಐಟಮ್ ಸೇರಿಸ', 'ಹೊಸ ಕೆಲಸ ಸೇರಿಸ', 'ಹೊಸ ಸೇವೆ', 'ಹೊಸ ವಸ್ತು',
]);
// Words around the name and the price that belong to neither.
const ITEM_FILLERS = new Set(['for', 'at', 'is', 'to', 'of', 'please', 'price', 'rate', 'cost', 'costs', 'named', 'called', 'name', 'with', 'add', 'item',
  'का', 'की', 'के', 'को', 'में', 'है', 'नाम', 'दाम', 'कीमत', 'रेट', 'रुपये', 'रुपए', 'रुपया', 'जोड़ो', 'जोड़ें', 'जोड़िए', 'करो', 'कीजिए',
  'కి', 'కు', 'పేరు', 'ధర', 'రేటు', 'రూపాయలు', 'రూపాయిలు', 'రూపాయలకు', 'చేర్చు', 'చేర్చండి', 'చేయి', 'చేయండి',
  'க்கு', 'பெயர்', 'விலை', 'ரேட்', 'ரூபாய்', 'ரூபாய்க்கு', 'சேர்', 'சேர்க்கவும்', 'சேருங்கள்',
  'ಗೆ', 'ಹೆಸರು', 'ಬೆಲೆ', 'ರೇಟ್', 'ದರ', 'ರೂಪಾಯಿ', 'ರೂಪಾಯಿಗೆ', 'ಸೇರಿಸು', 'ಸೇರಿಸಿ', 'ಮಾಡಿ']);
const OWN_MAX = 60;
// "60 rupees per kg", "a kilo", "ఒక కేజీ": the word before the unit an item is sold by
const PER = new Set(['per', 'a', 'an', 'each', 'every', 'one', '1', 'प्रति', 'हर', 'एक', 'ఒక', 'ஒரு', 'ಒಂದು', 'ಪ್ರತಿ']);
const MEASURES = new Set(['kg', 'litre', 'dozen']); // said with a price, these are never part of the name

// The item's name as the owner gave it: a few words with at least one letter, not only a number.
function ownItemName(raw) {
  const name = String(raw ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).trim();
  const toks = tokenize(name);
  if ([...name].length < 2 || !/\p{L}/u.test(name) || !toks.length) return '';
  if (toks.every((tk) => isNum(tk) || NUMBER_WORDS.has(tk))) return '';
  return name;
}

// The sentence as an "add item" card, or null when it is not one. With that card already open,
// a bare number ("600", "price 600") changes its price.
function addItemSaid(text, current) {
  if (current && current.intent !== 'add_service') return null; // another card is open: the sentence is about that card
  const tokens = groupNumbers(tokenize(text));
  const hits = findKw(tokens, ADD_ITEM);
  const used = new Set();
  for (const h of hits) for (let j = 0; j < h.n; j++) used.add(h.i + j);
  const rest = tokens.map((tk, i) => ({ tk, i })).filter(({ i }) => !used.has(i));
  const lastNum = rest.findLast(({ tk }) => isNum(tk));
  const price = lastNum ? Math.round(Number(lastNum.tk)) : null;
  let words = rest.filter((x) => x !== lastNum).map(({ tk }) => tk);
  // What it is sold by ("ragi 60 rupees per kg", "tomato kg 40") goes in the name's brackets: "Ragi (kg)".
  // Half a kilo and 100 grams of it are then worked out like any other item sold by weight.
  const unitAt = hits.length ? words.findIndex((w, i) => unitSaid(w) && (PER.has(words[i - 1]) || MEASURES.has(unitSaid(w)))) : -1;
  const unit = unitAt >= 0 ? unitSaid(words[unitAt]) : '';
  if (unit) words = words.filter((w, i) => i !== unitAt && !(i === unitAt - 1 && PER.has(w)));
  while (words.length && ITEM_FILLERS.has(words[0])) words = words.slice(1);
  while (words.length && ITEM_FILLERS.has(words.at(-1))) words = words.slice(0, -1);
  if (!hits.length) {
    if (!current || !(price > 0) || words.length) return null;
    return { draft: { ...current, price }, changed: ['price'] };
  }
  // The name keeps the capitals it was typed with, when it can be found in the sentence as it was.
  let name = words.join(' ');
  const at = name ? text.toLowerCase().indexOf(name) : -1;
  if (at >= 0) name = text.slice(at, at + name.length);
  if (/^[a-z]/.test(name)) name = name[0].toUpperCase() + name.slice(1);
  name = ownItemName(name);
  if (name && unit) name = `${name.slice(0, 40 - unit.length - 3).trim()} (${unit})`;
  const missing = [...(name ? [] : ['itemName']), ...(price > 0 ? [] : ['price'])];
  return { draft: { intent: 'add_service', name, price: price > 0 ? price : null, text: text.trim(), missing } };
}

// "Add maggi 14 rupees", "start selling parle-g at 10", "stop selling maggi", "rename maggi to maggi noodles": the
// price list by voice (price-voice.js). An item already on the list is a new price for it, and the card says so.
// Never with another card open, and never when a customer is named: "Lakshmi add 2 blouses" is an order.
const PRICE_CARDS = ['add_service', 'set_price', 'remove_service', 'restore_service', 'rename_service'];
function priceListCard(text, said, ctx, current) {
  if (current && !PRICE_CARDS.includes(current.intent)) return null;
  const strong = findKw(groupNumbers(tokenize(text)), ADD_ITEM).length > 0;
  const card = priceListSaid(text, db.listServices().filter((s) => s.key !== db.GOODS), { strong, also: ADD_ITEM });
  if (!card) return null;
  const p = parser.parse(said, ctx);
  if (p.customer || p.candidates?.length) return null;
  return card;
}

// The Counter's own reading of a sentence, when it reads as an order with at least one thing on it
// (null when it does not): `heard` is what on the price list was heard in it. The assistant uses it to
// notice an order it was asked for and only talked about, and an item it swapped for another. When
// nothing in the reading is unsure, `args` is that order as the assistant's new_order takes it, and
// `sheet` the details said with it: the order can then be prepared as the Counter would.
function saysAnOrder(text, lang, day) {
  const business = db.currentBusiness();
  const services = db.listServices().filter((s) => !s.hidden);
  const ctx = { lang, customers: db.listCustomers(), services, tailors: [], today: day, measures: business.measures, bareMoney: Boolean(business.bareMoney), jobs: business.flow === 'job' };
  try {
    if (addItemSaid(text, null) || priceListCard(text, text, ctx, null)) return null;
    const det = readDetails(text, business, services, lang);
    const words = shopWords(det.rest, business, ctx.customers);
    const d = asSale(creditForGoods(parser.parse(words.said, ctx), words, words.said, business), words, ctx, business);
    if (d.intent !== 'new_order' || !(d.items ?? []).length) return null;
    // "Lakshmi 500 udhaar": a sum on her account, with no items to check the model's against
    const lump = d.items.length === 1 && d.items[0].key === db.GOODS ? d.items[0].price : null;
    const none = (v) => v === undefined || v === null || v === '' || v === false;
    const sure = !d.missing?.length && !d.unused?.length && !d.candidates?.length && (d.customer?.id || d.newCustomer?.name)
      && [d.finalPrice, d.trialDate, d.tailorName, d.repeat].every(none);
    const heard = lump ? [] : [...new Set(d.items.map((it) => it.serviceId))]; // the things on the price list that were heard in it
    if (!sure) return { heard };
    const who = d.customer?.id ? { customerId: d.customer.id, customerName: d.customer.name }
      : d.newCustomer.name === WALK_IN ? {} : { newCustomerName: d.newCustomer.name, ...(d.newCustomer.phone ? { newCustomerPhone: d.newCustomer.phone } : {}) };
    const listed = (it) => services.find((s) => s.id === it.serviceId)?.price;
    return {
      heard,
      args: { ...who, ...(lump ? { creditAmount: lump } : { items: d.items.map((it) => ({ itemId: it.serviceId, qty: it.qty, ...(none(it.price) || it.price === listed(it) ? {} : { price: it.price }) })) }),
        ...(d.dueDate ? { dueDate: d.dueDate } : {}), ...(d.discount ? { discount: d.discount } : {}), ...(none(d.advance) ? {} : { advance: d.advance }),
        ...(d.credit ? { onCredit: true } : {}), ...(d.payMethod ? { paidBy: d.payMethod } : {}) },
      sheet: det.rows.filter((r) => !isSecret(r.key)),
    };
  } catch { return null; }
}

// The card, with `how` it was read: which steps ran (the shop's word lists, the dictation reader, the
// model's second read, a rewrite) and what each added, so the owner can see why the card says what it says.
async function understand(body) {
  const started = Date.now();
  const how = {};
  const out = await readSentence(body, how);
  if (out.draft?.intent === 'share') out.draft = shareTarget(out.draft);
  how.why ??= how.amended ? 'card' : 'clear';
  how.learned = db.countCorrections(); // corrections this shop's owner made before saving, kept in its own database // a change to the open card, or a new item for the price list: the rules alone
  out.draft = { ...out.draft, how: { ...how, ms: Date.now() - started } };
  tally(out.draft.how);
  return out;
}

// ---------------------------------------------------------------- what the counter did today, in all
// Counts only, across every shop on this server, since it started today: how many sentences were read, by
// which reader, and how many corrections were learned. Shown on /under-the-hood. Nothing of any one shop is
// kept here: no words, no names, no shop.
const TALLY_KEYS = ['sentences', 'rulesAlone', 'aiRead', 'aiAgreed', 'aiMissed', 'dictation', 'rewrites', 'corrections'];
let counted = { day: '', ...Object.fromEntries(TALLY_KEYS.map((k) => [k, 0])), times: [] };
const STARTED = new Date().toISOString();
function tallyDay() {
  const day = new Date().toISOString().slice(0, 10);
  if (counted.day !== day) counted = { day, ...Object.fromEntries(TALLY_KEYS.map((k) => [k, 0])), times: [] };
  return counted;
}
function tally(how) {
  const c = tallyDay();
  c.sentences += 1;
  if (how.model?.answered) { c.aiRead += 1; if (!how.model.doubts?.length) c.aiAgreed += 1; } else if (how.dictation === undefined && !how.rewrite?.kept) c.rulesAlone += 1;
  if (how.model && !how.model.replied) c.aiMissed += 1;
  if (how.dictation !== undefined) c.dictation += 1;
  if (how.rewrite?.kept) c.rewrites += 1;
  c.times.push(how.ms);
  if (c.times.length > 500) c.times.shift();
}
const middle = (list) => { if (!list.length) return null; const s = [...list].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
function underTheHood() {
  const c = tallyDay();
  const ai = aiProvider();
  return {
    day: c.day, since: STARTED > `${c.day}T00:00:00` ? STARTED : `${c.day}T00:00:00.000Z`,
    ...Object.fromEntries(TALLY_KEYS.map((k) => [k, c[k]])), medianMs: middle(c.times),
    // What this server has switched on: kinds only, never a key or an address
    on: { rules: true, ai: ai?.kind ?? null, cloudSpeech: sarvamSet(), localSpeech: localSpeechSet(), assistant: agentSet(), dictationAi: getAiRefinerConfig()?.kind ?? null },
    businesses: BUSINESSES.length, languages: LANG_KEYS.length, aiFirstLanguages: MODEL_FIRST.length,
  };
}

// An order's receipt and tracking links, for the customer: made for the Counter's "send Lakshmi's bill",
// the order's own Send button, and the Assistant alike.
function shareLinks(req, orderId) {
  const order = db.getOrder(orderId);
  if (!order) throw new Problem(404, 'not_found');
  const owner = SINGLE ? null : accounts.ownerFor(cookieOf(req));
  const shopDir = SINGLE ? 'single' : (owner?.dir ?? '');
  if (!SINGLE && !shopDir) throw new Problem(401, 'signin_needed');
  // The token lives in the shop's own database, tied to the order's row (gone with the order); with several
  // shops it is also named in accounts.db, which says which shop's folder to open for it
  const token = db.shareToken(order.id);
  if (!SINGLE) accounts.createShareLink(shopDir, order.id, token);
  return { token, receiptUrl: `/receipt/${token}`, trackUrl: `/track/${token}` };
}

// "Send Lakshmi's bill": the order said, or else that customer's latest order that was not cancelled.
function shareTarget(d) {
  const orders = db.listOrders().filter((o) => o.status !== 'cancelled');
  const order = d.orderId !== undefined ? orders.find((o) => o.id === int(d.orderId))
    : d.customer?.id ? orders.filter((o) => o.customerId === d.customer.id).sort((a, b) => b.id - a.id)[0] : null;
  if (!order) return { ...d, orderId: null, missing: d.missing?.length ? d.missing : ['order'] };
  return { ...d, orderId: order.id, customer: { id: order.customerId, name: order.customer, phone: order.phone }, candidates: [], missing: [] };
}

// ---------------------------------------------------------------- the rest of the day by voice
// What voice-commands.js hears (undo, a new price, the language, a page, supplies, a saved order changed,
// which of two customers) turned into a card, a move or a change of language. Like every card, nothing is
// saved here: the owner's yes saves it, with the owner PIN where the save needs one.
const CARD_INTENTS = ['new_order', 'edit_order', 'measurement', 'payment', 'status', 'assign_tailor', 'add_service', 'set_price', 'undo_order', 'undo_payment', 'remove_service', 'restore_service', 'rename_service'];
const UNDOABLE = ['order.create', 'payment.add', 'order.status', 'price.set'];
// "Undo": the last change saved, as a card that takes it back. The latest change only (or the latest of the
// kind named: "cancel the last payment"); one already taken back is passed over.
function undoCard(what, day) {
  const orders = db.listOrders();
  for (const h of db.recentChanges(30)) {
    if (!UNDOABLE.includes(h.action)) continue;
    if (what === 'order' && h.action !== 'order.create') continue;
    if (what === 'payment' && h.action !== 'payment.add') continue;
    const d = h.detail ?? {};
    if (h.action === 'order.create') {
      const o = orders.find((x) => x.id === int(d.id ?? h.orderId));
      if (!o) continue; // already taken back
      const events = o.status === 'delivered' ? db.orderHistory(o.id) : [];
      const untouchedSale = events.length === 1 && events[0].action === 'order.create' && events[0].detail?.sale === true;
      if (o.createdOn !== day || !(o.status === 'received' || untouchedSale)) return { intent: 'say', key: 'undoTooLate', params: { id: o.id } };
      return { intent: 'undo_order', orderId: o.id, customer: { id: o.customerId, name: o.customer, phone: o.phone }, total: o.total, paid: o.paid, missing: [] };
    }
    if (h.action === 'payment.add') {
      const p = db.listPayments().find((x) => x.id === int(d.paymentId));
      if (!p) continue;
      if (p.paidOn !== day) return { intent: 'say', key: 'err_too_old', params: {} };
      return { intent: 'undo_payment', paymentId: p.id, orderId: p.orderId, amount: p.amount, method: p.method, customer: { id: p.customerId, name: p.customer }, missing: [] };
    }
    if (h.action === 'order.status') {
      const o = orders.find((x) => x.id === int(d.orderId));
      if (!o || o.status !== d.to || !STATUSES.includes(d.from)) continue;
      return { intent: 'status', orderId: o.id, status: d.from, reopen: true, allowOwed: true, undoing: true,
        customer: { id: o.customerId, name: o.customer, phone: o.phone }, candidates: [], missing: [] };
    }
    if (h.action === 'price.set') {
      const sv = db.listServices().find((x) => x.id === int(d.serviceId));
      if (!sv || sv.price !== d.to || !(d.from > 0)) continue;
      return { intent: 'set_price', serviceId: sv.id, key: sv.key, name: sv.name_en, price: d.from, from: sv.price, undoing: true, missing: [] };
    }
  }
  return { intent: 'say', key: 'undoNothing', params: {} };
}
// "Lakshmi ko 50 rupaye discount do", "Meena 100 chhoot", "give Ravi 50 less": a discount said with nothing bought goes on
// that customer's open order (one still being worked on, or one that still owes) as its edit card, the discount on it;
// with several it asks which. Never money paid. An order that still owes at least that much is the one meant; one
// already paid in full is offered only when there is no other (its card then warns that what was paid is more).
function discountCard(d, said, ctx) {
  if (!d.customer) return { intent: 'say', key: d.candidates?.length ? 'whichOne' : 'discountWho', params: {}, text: said, missing: [] };
  const open = db.listOrders().filter((o) => o.customerId === d.customer.id && o.status !== 'cancelled' && (!CLOSED.includes(o.status) || o.balance > 0))
    .sort((a, b) => b.id - a.id);
  if (!open.length) return { intent: 'say', key: 'noOpenOrder', params: { name: d.customer.name }, text: said, missing: [] };
  const owing = open.filter((o) => o.balance >= d.discount);
  const pick = owing.length ? owing : open;
  const cardFor = (o) => {
    const card = editCard('', { orderId: o.id, rest: '' }, ctx);
    return card.intent !== 'edit_order' ? card : { ...card, text: said, discount: d.discount, changedOnOpen: ['discount'] };
  };
  if (pick.length > 1) {
    return { intent: 'pick_order', text: said, customer: d.customer, candidates: [], missing: [], choices: pick.slice(0, 6).map(cardFor).filter((c) => c.intent === 'edit_order') };
  }
  return cardFor(pick[0]);
}

// "2 kg sugar 1 litre oil 5 maggi": a count said before a word that is on no line of the price list. The card names it
// ("Maggi isn't on your price list") and offers to add it, instead of only "Heard 5 but didn't use it".
const ALL_KEYWORDS = prepare(Object.values(KEYWORDS).flat());
const NOT_ITEM = new Set(NOT_NAMES.map(normalize));
function notListed(d, said, text, ctx) {
  if (d?.intent !== 'new_order' || !d.unused?.length) return d;
  const tokens = groupNumbers(tokenize(said));
  const listed = new Set();
  for (const sv of ctx.services) for (const h of findKw(tokens, prepare(sv.keywords))) for (let k = 0; k < h.n; k++) listed.add(h.i + k);
  const people = new Set(ctx.customers.flatMap((c) => normalize(c.name).split(' ')));
  const unlisted = [];
  const left = [];
  const seen = new Set();
  for (const n of d.unused) {
    const i = tokens.findIndex((t, k) => t === n && !seen.has(k));
    if (i >= 0) seen.add(i);
    const w = tokens[i + 1];
    const plain = w && /^\p{L}[\p{L}\p{M}-]*$/u.test(w) && w.length >= 2 && !listed.has(i + 1) && !NUMBER_WORDS.has(w) && !NOT_ITEM.has(w) && !people.has(w)
      && !unitSaid(w) && !findKw([w], ALL_KEYWORDS).length;
    if (!plain) { left.push(n); continue; }
    // the word as it was typed or heard, capitals and all ("Maggi", "Parle-G")
    const asSaid = String(text).match(new RegExp(`(?<![\\p{L}\\p{M}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{M}])`, 'iu'))?.[0] ?? w;
    unlisted.push({ name: /^[a-z]/.test(asSaid) ? asSaid[0].toUpperCase() + asSaid.slice(1) : asSaid, qty: Number(n) });
  }
  // "book Kavya for bridal makeup on 20th december, 5000 advance 2000": nothing on the list, one sum left over, and words
  // that are nobody and nothing else ("bridal makeup"): the thing booked, with its price, offered for the price list
  if (!unlisted.length && !(d.items ?? []).length && d.unused.length === 1 && Number(d.unused[0]) >= 50 && !/^\d{10}$/.test(d.unused[0])) {
    const dateAt = new Set();
    findDate(tokens, ctx.today, dateAt);
    const fillers = new Set(NAME_FILLERS.map(normalize));
    const plain = (w, i) => w && /^\p{L}[\p{L}\p{M}-]*$/u.test(w) && w.length >= 2 && !listed.has(i) && !dateAt.has(i) && !NUMBER_WORDS.has(w) && !NOT_ITEM.has(w) && !fillers.has(w)
      && !people.has(w) && !unitSaid(w) && !findKw([w], ALL_KEYWORDS).length;
    let best = []; let run = [];
    tokens.forEach((w, i) => { if (plain(w, i)) { run.push(w); if (run.length > best.length) best = [...run]; } else run = []; });
    if (best.length && best.length <= 3) {
      const asSaid = String(text).match(new RegExp(`(?<![\\p{L}\\p{M}])${best.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')}(?![\\p{L}\\p{M}])`, 'iu'))?.[0] ?? best.join(' ');
      const name = /^[a-z]/.test(asSaid) ? asSaid[0].toUpperCase() + asSaid.slice(1) : asSaid;
      const { unused, ...rest } = d;
      return { ...rest, unlisted: [{ name, qty: 1, price: Number(d.unused[0]) }] };
    }
  }
  if (!unlisted.length) return d;
  const { unused, ...rest } = d;
  return { ...rest, unlisted, ...(left.length ? { unused: left } : {}) };
}

// "Arjun's shirt change to 3 shirts", "Kavya ka lehenga 2 din late hoga", "Fatima's churidar will be late, make it Monday",
// "Kavya's order ready on 25th": a saved order changed by the customer's name. Her open order (the one with the item
// said, when an item is said) becomes an edit card with the change on it: a new count, or a new ready date (a day, a
// date, or so many days later). With several open orders the card asks which one. null when the sentence is not one
// of these, or she has no open order: it is then read as before.
function editByName(said, p, ctx) {
  if (!p.customer?.id) return null;
  const cue = changeSaid(said);
  if (!cue) return null;
  const tokens = groupNumbers(tokenize(said));
  // A change word inside an item's own name ("oil change", "battery change") is the item, not a change
  const itemAt = new Set();
  const named = ctx.services.filter((s) => {
    const hits = findKw(tokens, prepare(s.keywords));
    for (const h of hits) for (let k = 0; k < h.n; k++) itemAt.add(h.i + k);
    return hits.length > 0;
  }).map((s) => s.key);
  const cueOutside = [...cue.at].some((i) => !itemAt.has(i));
  if (!cueOutside) return null;
  const dateAt = new Set();
  const date = findDate(tokens, ctx.today, dateAt);
  // the count it is changed to: "change to 3 shirts", "shirt badal ke 3 karo", "షర్ట్ 3 కి మార్చు" (one item, one number)
  const nums = tokens.map((t, i) => (isNum(t) && !dateAt.has(i) && !(cue.days && Number(t) === cue.days) ? i : -1)).filter((i) => i >= 0);
  const itemWord = [...itemAt].sort((a, b) => a - b).map((i) => tokens[i]).join(' ');
  const qtyRest = !cue.edit ? '' : /\d/.test(cue.after) && named.length && findKw(groupNumbers(tokenize(cue.after)), prepare(ctx.services.flatMap((x) => x.keywords))).length ? cue.after
    : named.length === 1 && nums.length === 1 ? `${tokens[nums[0]]} ${itemWord}` : '';
  // what each kind of change needs: a change word with something to change to; "late"; a ready date for the order or an
  // item said without a count ("Kavya's order ready on 25th", never "Meena 2 blouse ready Friday", a new order)
  const counted = tokens.some((t, i) => isNum(t) && itemAt.has(i + 1));
  const readyOn = cue.readyOn && date && !cue.edit && !cue.late && (cue.order || (named.length && !counted));
  if (!(cue.edit && (qtyRest || date)) && !cue.late && !readyOn) return null;
  const open = db.listOrders().filter((o) => o.customerId === p.customer.id && !CLOSED.includes(o.status));
  const mine = named.length ? open.filter((o) => o.items.some((i) => named.includes(i.key))) : open;
  if (!open.length) return null;
  // (none with that item: "Meena 2 blouses ..." may be a new order, and is read as one)
  if (!mine.length) return counted ? null : { intent: 'say', key: 'noOpenOrder', params: { name: p.customer.name } };
  const cardFor = (o) => {
    // the count said goes on the card as a correction of it
    const card = editCard(said, { orderId: o.id, rest: qtyRest }, ctx);
    if (card.intent !== 'edit_order') return card;
    const due = cue.late && cue.days ? addDays(o.dueDate && o.dueDate > ctx.today ? o.dueDate : ctx.today, cue.days) : date;
    if (!due || due === card.dueDate) return { ...card, text: said, changedOnOpen: card.changedOnOpen ?? [] };
    return { ...card, text: said, dueDate: due, changedOnOpen: [...new Set([...(card.changedOnOpen ?? []), 'dueDate'])] };
  };
  if (mine.length > 1) {
    return { intent: 'pick_order', text: said, customer: p.customer, candidates: [], missing: [], choices: mine.slice(0, 6).map(cardFor).filter((c) => c.intent === 'edit_order') };
  }
  return cardFor(mine[0]);
}

// "Arjun 3 shirts" when Arjun already has an open order with shirts on it: the new order card asks "Arjun already has
// order #6. Change it, or a new order?", with that order's edit card (what was said put on it) one tap away.
function sameOpenOrder(d, ctx, business) {
  if (business.flow === 'sale' || d?.intent !== 'new_order' || !d.customer?.id || d.repeat || !(d.items ?? []).length) return d;
  const keys = new Set(d.items.map((it) => it.key));
  const order = db.listOrders().filter((o) => o.customerId === d.customer.id && !CLOSED.includes(o.status) && o.items.some((i) => keys.has(i.key)))
    .sort((a, b) => b.id - a.id)[0];
  if (!order) return d;
  const card = editCard('', { orderId: order.id, rest: '' }, ctx);
  if (card.intent !== 'edit_order') return d;
  const items = card.items.map((i) => { const said = d.items.find((x) => x.key === i.key); return said ? { ...i, qty: said.qty } : i; });
  for (const it of d.items) if (!items.some((i) => i.key === it.key)) items.push({ serviceId: it.serviceId, key: it.key, qty: it.qty, price: it.price ?? ctx.services.find((s) => s.id === it.serviceId)?.price });
  const changed = ['items', ...(d.dueDate && d.dueDate !== card.dueDate ? ['dueDate'] : [])];
  return { ...d, sameOpen: { orderId: order.id, edit: { ...card, text: d.text, items, ...(d.dueDate ? { dueDate: d.dueDate } : {}), changedOnOpen: changed } } };
}

// "Change order 3 to Saturday": the saved order as an edit card (as its Edit button makes it), with what was
// said to change already on it. The customer's latest open order when only a name was said.
function editCard(said, e, ctx) {
  const orders = db.listOrders().filter((o) => o.status !== 'cancelled');
  const who = e.orderId === undefined ? parser.parse(said, ctx) : null;
  const order = e.orderId !== undefined ? orders.find((o) => o.id === e.orderId)
    : who?.customer ? orders.filter((o) => o.customerId === who.customer.id && o.status !== 'delivered').sort((a, b) => b.id - a.id)[0] : null;
  if (!order && who?.customer) return { intent: 'say', key: 'noOpenOrder', params: { name: who.customer.name } };
  if (!order) return { intent: 'say', key: 'noSuchOrder', params: { id: e.orderId ?? '' } };
  const card = {
    intent: 'edit_order', orderId: order.id, text: said,
    customer: { id: order.customerId, name: order.customer, phone: order.phone }, candidates: [], missing: [],
    items: order.items.map((i) => ({ serviceId: i.serviceId, key: i.key, qty: i.qty, price: i.price })),
    dueDate: order.dueDate, discount: order.discount || 0, trialDate: order.trialDate ?? null, tailorId: order.tailorId ?? null,
    ...(Array.isArray(order.sheet) && order.sheet.length ? { sheet: order.sheet } : {}),
  };
  // what is left once the order is found is the change: "Saturday", "3 blouses", "advance 500"
  const nameWords = who?.customer ? new Set(normalize(who.customer.name).split(' ')) : new Set();
  const rest = e.rest.split(' ').filter((w) => w && !nameWords.has(w) && !nameWords.has(w.replace(/(ka|ki|ke|का|की|के)$/, ''))).join(' ');
  const changed = rest ? parser.amend(rest, card, ctx) : null;
  return changed ? { ...changed.draft, changedOnOpen: changed.changed } : card;
}
// "Lakshmi ki do blouse, 700, advance 300": a sum said with the items and left over is what they cost. One line: its
// price for each (₹350 each for two at 700), unless the sum is the price of one as listed; several lines: the total.
function saidTotal(d, ctx) {
  // A sum said that is exactly what the card comes to ("bridal makeup ... 5000" listed at 5000) is that total, said aloud:
  // nothing left over to point out
  if (d.intent === 'new_order' && d.items?.length && d.unused?.length) {
    const listed = (it) => it.price ?? ctx.services.find((x) => x.id === it.serviceId)?.price ?? 0;
    const total = d.items.reduce((s, it) => s + (Number(it.qty) || 0) * Number(listed(it)), 0) - (Number(d.discount) || 0);
    const k = d.unused.indexOf(String(total));
    if (total > 0 && k >= 0) { d = { ...d, unused: d.unused.filter((_, i) => i !== k) }; if (!d.unused.length) delete d.unused; }
  }
  // (over the counter a sum said with an item is money's worth or a question for the model; this is for orders of work)
  if (!(ctx.measures || ctx.jobs) || d.intent !== 'new_order' || !d.items?.length || d.unused?.length !== 1 || d.finalPrice != null || Number(d.discount) > 0) return d;
  const sum = Number(d.unused[0]);
  if (!Number.isFinite(sum) || sum < 50 || /^\d{10}$/.test(d.unused[0])) return d;
  const listed = (it) => it.price ?? ctx.services.find((x) => x.id === it.serviceId)?.price;
  const rest = { ...d };
  delete rest.unused;
  if (d.items.length === 1) {
    const it = d.items[0];
    const each = EACH.test(String(d.text ?? '')) ? sum : sum / (Number(it.qty) || 1);
    if (sum === listed(it) || !Number.isInteger(each)) return { ...rest, items: [{ ...it, price: sum === listed(it) ? sum : it.price }], ...(Number.isInteger(each) ? {} : { finalPrice: sum }) };
    return { ...rest, items: [{ ...it, price: each }] };
  }
  return { ...rest, finalPrice: sum };
}

// Two customers named, each with their own items: the first order, and the words of the rest to read next.
const JOINERS = new Set(['and', 'aur', 'और', 'mariyu', 'మరియు', 'inka', 'ఇంకా', 'then', 'phir', 'फिर', 'also', 'next', 'matrum', 'மற்றும்', 'mattu', 'ಮತ್ತು']);
function splitOrders(said, d, ctx) {
  if (d.intent !== 'new_order' || d.customer || (d.candidates?.length ?? 0) < 2) return null;
  const tokens = tokenize(said);
  const at = new Map(); // first name (by sound) -> where it is first said
  for (const c of d.candidates) {
    const first = canon(String(c.name).split(/\s+/)[0]);
    if (at.has(first)) continue;
    const i = tokens.findIndex((tk) => canon(tk).length >= 3 && similarity(canon(tk), first) >= 0.85);
    if (i >= 0) at.set(first, i);
  }
  const starts = [...new Set(at.values())].sort((a, b) => a - b);
  if (starts.length < 2 || starts[0] !== tokens.findIndex((tk) => !JOINERS.has(tk))) return null;
  let cut = starts[1];
  const firstWords = tokens.slice(0, cut);
  while (firstWords.length && JOINERS.has(firstWords.at(-1))) firstWords.pop();
  const first = parser.parse(firstWords.join(' '), ctx);
  if (first.intent !== 'new_order' || !first.customer || !first.items?.length) return null;
  const next = tokens.slice(cut).join(' ');
  return { first, next };
}

// A long sentence (talk, then the order at its end) that reads as a question or nothing: its last part that is an order,
// a payment or a stage is what was asked for ("... anyway, add one alteration for Lakshmi ready tomorrow, 100").
function actionableTail(text, d, ctx) {
  if (!['question', 'unknown'].includes(d.intent) || wordCount(text) < 25) return d;
  const parts = String(text).split(/[.!?।\n]+/).map((x) => x.trim()).filter(Boolean);
  const words = String(text).split(/\s+/).filter(Boolean);
  const tries = [...(parts.length > 1 ? [parts.at(-1), parts.slice(-2).join('. ')] : []), ...[20, 15, 12, 10, 8].map((n) => words.slice(-n).join(' '))];
  for (const tail of tries) {
    const p = parser.parse(tail, ctx);
    if (['new_order', 'payment', 'status', 'measurement'].includes(p.intent) && (p.customer || p.newCustomer?.name) && !(p.missing ?? []).includes('items')) {
      return { ...p, text: String(text).trim(), tail };
    }
  }
  return d;
}

// "2 blouses 700": a price on a line of more than one, said without "each", is what the line costs in all, the way
// the rules read a left-over sum (the model may put it on the line as each one's price).
const EACH = /\b(each|per|apiece|har ek|harek|ek ka|ek ki|okkokati|okkokka)\b|प्रति|हर एक|एक का|एक की|ఒక్కొక్క|ఒక్కో|ஒவ்வொன்|ಒಂದಕ್ಕೆ|ಪ್ರತಿ|\d\s*(?:wala|wali|wale|vala|vali|waala|waali|waale)\b|\d\s*(?:वाला|वाली|वाले)/i; // "400 wala": the price of one
function saidAsTotal(d, text, ctx) {
  if (!(ctx.measures || ctx.jobs) || d?.intent !== 'new_order' || !d.items?.length || EACH.test(String(text))) return d;
  const said = new Set(groupNumbers(tokenize(text)).filter(isNum).map(Number));
  const items = d.items.map((it) => {
    const listed = ctx.services.find((x) => x.id === it.serviceId)?.price;
    const qty = Number(it.qty);
    const p = Number(it.price);
    if (!(qty > 1) || !Number.isInteger(qty) || !said.has(p) || p === listed || !Number.isInteger(p / qty)) return it;
    return { ...it, price: p / qty };
  });
  return items.some((it, i) => it !== d.items[i]) ? { ...d, items } : d;
}

// null when the sentence is none of these
function commandSaid(text, said, ctx, current) {
  const open = current && CARD_INTENTS.includes(current.intent);
  // "Undo" with a card still unsaved: nothing was saved, so it is that card that goes
  const undo = undoSaid(text);
  if (undo && open) return { draft: { intent: 'undo', open: true } };
  // "Reddy", "the second one": which of the two customers the open card is for
  if (open && current.candidates?.length && !current.customer) {
    const c = candidatePicked(text, current.candidates);
    if (c) return { draft: { ...current, customer: c, candidates: [], missing: (current.missing ?? []).filter((m) => m !== 'customer') }, changed: ['customer'] };
  }
  // "650" on a price card
  if (current?.intent === 'set_price') {
    const price = priceOnly(text);
    if (price) return { draft: { ...current, price }, changed: ['price'] };
  }
  if (undo) return { draft: undoCard(undo.what, ctx.today) };
  const lang = languageSaid(text);
  if (lang) return { draft: lang };
  const page = pageSaid(text);
  if (page) return { draft: page };
  // "Meena returned the blouse, refund 350", "paisa wapas 150": a return or refund word anywhere, and it is neither a sale
  // nor a payment. Returns are not taken by voice yet: said plainly, nothing saved, the order changed on its own page.
  if (refundSaid(said) || refundSaid(text)) return { draft: { intent: 'say', key: 'returnNotByVoice', params: {}, text: text.trim(), missing: [] } };
  // (with an order card open, "blouse price 600" is that line's price, read as a change to the card)
  const price = open && ['new_order', 'edit_order'].includes(current.intent) ? null : priceSaid(said, ctx.services);
  if (price) return { draft: { ...price, missing: [] } };
  const p = parser.parse(said, ctx);
  // "close the day", "monthly report", "remind everyone who owes", "what did I earn today", "aaj ka hisaab": answered from
  // the shop's own numbers. A customer named makes "Arjun ka hisaab" what Arjun owes, read by the rules as before.
  const nobody = !p.customer && !p.candidates?.length;
  const money = closeSaid(text) ?? remindSaid(text)
    ?? (nobody && !(p.intent === 'question' && ['today', 'money'].includes(p.question?.kind)) ? moneyAsked(text) : null);
  if (money && (nobody || money.kind === 'remind')) {
    const q = { intent: 'question', text: text.trim(), question: money, customer: money.kind === 'remind' ? p.customer ?? null : null, candidates: [], missing: [] };
    return { draft: { ...q, answer: answer(q, ctx.today) } };
  }
  const e = editSaid(said);
  if (!e && !['payment', 'status', 'assign_tailor', 'share', 'navigate', 'measurement'].includes(p.intent)) {
    const byName = editByName(said, p, ctx);
    if (byName) return { draft: byName };
  }
  if (e && !['status', 'payment', 'assign_tailor', 'share', 'navigate', 'measurement'].includes(p.intent) && (e.orderId !== undefined || p.customer)) return { draft: editCard(said, e, ctx) };
  const named = Boolean(p.customer || p.candidates?.length);
  let shopItems = (p.items ?? []).length > 0 || p.intent === 'measurement';
  // "order 2 reels black thread and one packet blouse hooks": "blouse" there is only a part of "blouse hooks", a supply's
  // name ("fall" in "one roll saree fall" too). When every one of the shop's items the rules heard sits inside such a
  // longer supply name, nothing the shop sells was said: the sentence is supplies.
  const inSupplies = shopItems && !named && p.intent !== 'measurement' ? supplyNamesOut(said, ctx) : null;
  const onlySupplies = Boolean(inSupplies?.inside && !(parser.parse(inSupplies.rest, ctx).items ?? []).length);
  if (onlySupplies) shopItems = false;
  // with no supply verb said, it is still supplies when a supply that is nothing the shop sells is named with it ("black thread")
  const rest = suppliesAsked(said, { shopItems, named }) ?? (onlySupplies && inSupplies.own ? said : null);
  if (rest !== null) {
    const lines = readSupplies(rest);
    if (lines.length) return { draft: { intent: 'supplies', lines, missing: [] } };
    // No partner seller for this shop yet, and what was said is what such a shop buys (read against the usual
    // items for its kind, only to know it was supplies; nothing of any seller is used): "Supplies coming soon for …"
    const key = db.currentBusiness().key;
    if (!market.catalogFor(key, shopDemo()).items.length && readSupplies(rest, market.catalogFor(key, true).items).length) {
      return { draft: { intent: 'supplies', lines: [], comingSoon: true, missing: [] } };
    }
    // "10 kilo chawal mangao supplier se", "2 peti tel mangwa do": a supply verb was said, so this is never a sale at
    // the counter, even when nothing on the seller's list was heard in it. The Supplies page opens, its cart as it was.
    if (supplyCueSaid(said) || supplyCueSaid(text)) return { draft: { intent: 'supplies', lines: [], said: rest, missing: [] } };
  }
  return null;
}

async function readSentence(body, how) {
  const text = String(body?.text ?? '').slice(0, 1500);
  const business = db.currentBusiness();
  // The language the sheet is written in: the one that was spoken, else the screen's.
  const lang = spokenLang(text, body?.lang);
  how.lang = lang ?? null;
  // Found from the sentence's own letters, or taken from the language the screen is in
  how.langFrom = lang && lang !== body?.lang ? 'words' : 'screen';
  const ctx = { lang, customers: db.listCustomers(), services: db.listServices().filter((s) => !s.hidden), tailors: db.listTailors().map(({ id, name }) => ({ id, name })), today: today(body),
    measures: business.measures, bareMoney: Boolean(business.bareMoney), jobs: business.flow === 'job' };
  // What this kind of shop notes on an order (the bike's number, "parcel", an address) is taken out
  // first: the counter's rules then read only the rest, and "AP 09 AB 1234" is never a quantity.
  const det = readDetails(text, business, ctx.services, lang);
  if (det.rows.length) how.details = det.rows.length;
  let heard = det.rest;
  // What any AI reader may see: the sentence with a secret said in it (a phone's lock code) masked. The shop's
  // own rules, on this computer, read the real words; nothing secret ever leaves for a model.
  const forModel = det.hidden?.length
    ? [...det.hidden].sort((a, b) => b.start - a.start).reduce((t, s) => `${t.slice(0, s.start)}[hidden]${t.slice(s.end)}`, text)
    : text;
  let words = shopWords(heard, business, ctx.customers);
  let said = words.said;
  // With a card open, a short sentence like "advance 500" or "Friday" changes just that field.
  const sent = body?.current && typeof body.current === 'object' && !Array.isArray(body.current) ? body.current : null;
  // The card as sent, with its lists as lists: a made-up body must not reach the rules as anything else
  const current = sent && { ...sent,
    ...(sent.items !== undefined ? { items: Array.isArray(sent.items) ? sent.items.filter((it) => it && typeof it === 'object') : [] } : {}),
    ...(sent.sheet !== undefined ? { sheet: Array.isArray(sent.sheet) ? sent.sheet : [] } : {}) };
  const listed = priceListCard(text, said, ctx, current);
  if (listed) { how.rules = listed.intent; return { draft: { ...listed, text: text.trim() }, lang }; }
  const own = addItemSaid(text, current);
  if (own) { how.rules = own.draft.intent; if (own.changed) how.amended = own.changed; }
  if (own) return own.changed ? own : { ...own, lang };
  const cmd = commandSaid(text, said, ctx, current);
  if (cmd) { how.rules = cmd.draft.intent; if (cmd.changed) how.amended = cmd.changed; return cmd.changed ? cmd : { ...cmd, lang }; }
  // With an order card open, a detail said by itself ("bike number AP 09 AB 1234", "parcel") goes on that card
  const onCard = det.rows.length && current && ['new_order', 'edit_order'].includes(current.intent);
  const withRows = (d) => ({ draft: withTailor(withBalance({ ...d, sheet: db.cleanSheet(mergeDetails(d.sheet, det.rows)) }), ctx), changed: ['sheet'] });
  if (onCard && !saysMore(heard)) { how.rules = current.intent; how.amended = ['sheet']; return withRows(current); }
  const amended = current && current.intent !== 'add_service' ? parser.amend(said, current, ctx) : null;
  if (amended) {
    const kept = paidInFull(current, amended.draft, amended.changed, ctx);
    const out = { draft: withTailor(withBalance(kept), ctx), changed: kept === amended.draft ? amended.changed : [...amended.changed, 'advance'] };
    how.rules = current.intent;
    how.amended = onCard ? [...out.changed, 'sheet'] : out.changed;
    return onCard ? { draft: withRows(out.draft).draft, changed: [...out.changed, 'sheet'] } : out;
  }
  let draft = { ...parser.parse(said, ctx), text: text.trim() };
  // "Lakshmi ko 50 rupaye discount do": for her open order, never money paid
  if (draft.intent === 'discount') { how.rules = 'discount'; return { draft: discountCard(draft, said, ctx), lang }; }
  if (det.rows.length && draft.intent !== 'new_order') {
    // Not an order: the details go on the card that is open, or else the whole sentence is read as it
    // was said, the way it always was.
    if (onCard) { how.rules = current.intent; how.amended = ['sheet']; return withRows(current); }
    delete how.details;
    heard = text;
    words = shopWords(heard, business, ctx.customers);
    said = words.said;
    draft = { ...parser.parse(said, ctx), text: text.trim() };
  }
  // "Find Lakshmi", "call Lakshmi", "Lakshmi ka number": her page, with her number to call
  const lookup = customerAsked(said, draft);
  if (lookup) { how.rules = lookup.intent; return { draft: lookup, lang }; }
  draft = saidTotal(actionableTail(text, draft, ctx), ctx);
  // "Meena two blouses and Kavya one kurti": two orders. The first is on the card; the rest is read after its yes.
  const two = splitOrders(said, draft, ctx);
  if (two) draft = { ...saidTotal(two.first, ctx), text: text.trim(), next: two.next };
  how.rules = draft.intent;
  // A long dictation ("Swathi, two dresses, first dress top length 15 ... back neck deep") becomes a new
  // order that also carries its measurements and style notes, grouped by dress.
  // "Anjali ka churidar, 450, kal tak, chest 34 length 40": an order and its measurements in one breath. The order is
  // read as an order (its garment, price and day) and the measurements go on its sheet, in the unit said.
  const sized = business.measures ? orderWithSizes(said, draft, ctx) : null;
  if (sized) draft = { ...sized, text: text.trim() };
  const dictated = business.measures && !sized ? await dictation(text, draft, ctx, forModel) : null;
  if (dictated) {
    how.dictation = dictated.sheet?.length ?? 0;
    how.why = 'dictation';
    if (dictated.sheetBy) how.dictationBy = dictated.sheetBy; // an AI tidied the measurements; else the dictation rules alone
    return { draft: withRead(withTailor(withRepeat(withBalance(dictated)), ctx)), lang };
  }
  // Over the counter no name is needed (the walk-in customer), so that alone is no gap for the model to fill.
  const sale = business.flow === 'sale';
  // An order sentence is read by the model (Gemini, Sarvam or a local Ollama) straight into the card, and the
  // two readings are merged (second-read.js): the model's reading is the one shown, checked against the shop's
  // own lists, with what it left empty filled by the rules, and the rules' own reading kept beside any field
  // the two disagree on, one tap from being used. The rules alone read a short command ("Lakshmi 2 blouse",
  // "advance 500"), which they read exactly and at once, unless they left a gap in it. When no model answers
  // (no key, the day's limit, a quota spent, no internet), the rules' reading stands and the card says so.
  let readTwice = false;
  let modelKind = null;
  // The Counter waits at most COUNTER_AI_WAIT (2.5 s) for every AI reader together on this sentence (local-ai.js)
  const aiUntil = counterDeadline();
  // The words a model is given: what the rules read, with any secret masked when that is the whole sentence
  const modelHeard = heard === text ? forModel : heard;
  const modelFirst = MODEL_FIRST.includes(lang); // a language the built-in word lists do not know yet (Bengali, Marathi, ...)
  const orderLike = ['new_order', 'unknown'].includes(draft.intent) || (draft.intent === 'status' && draft.missing?.includes('customer'));
  // Nothing to read into (a blank, digits alone, "hello", "thank you") is not sent to a model: it would only make something up
  const worthAsking = /\p{L}/u.test(heard) && !NOISE_ONLY.test(heard.trim());
  // Why the AI reader was asked, or why not: the card's "How this was understood" says it in plain words.
  // 'lang' a language the rules do not know yet, 'long' natural speech, 'gap' the rules left something out;
  // 'clear' a short command the rules read in full, 'notOrder' not an order (a payment, a question, a stage),
  // 'nothing' nothing in it to read, 'noAi' the AI would have helped but none is set up.
  const askFor = modelFirst ? 'lang' : wordCount(heard) >= LONG_WORDS ? 'long' : gaps(draft, sale) > 0 ? 'gap' : null;
  how.why = !worthAsking ? 'nothing' : !orderLike ? 'notOrder' : !askFor ? 'clear' : localAiSet() ? askFor : 'noAi';
  if (how.why === 'noAi') how.wanted = askFor;
  if (localAiSet() && worthAsking && orderLike && askFor) {
    // The latest readings the owner corrected, as examples of how this shop talks
    const examples = db.listCorrections(12).filter((x) => wordCount(x.said) >= LONG_WORDS).slice(0, 5);
    const note = {};
    const reply = await readCard(cardPrompt(modelHeard, { services: ctx.services, lang: lang ?? 'en', today: ctx.today, business: business.name?.en ?? business.key, examples }), note, aiUntil);
    const model = reply ? cleanCard(reply, { services: ctx.services, today: ctx.today, bareMoney: ctx.bareMoney, said: new Set(groupNumbers(tokenize(heard)).filter(isNum).map(Number)) }) : null;
    modelKind = model?.kind ?? null;
    // Who answered, and whether its reading is shown over the rules' own (Gemini) or beside it (Sarvam, Ollama)
    const reader = reply ? (note.by ? { kind: note.by, model: note.model } : lastAnswered()) : aiProvider();
    const preferModel = modelFirst || trusted(reader);
    how.model = { by: reader?.kind ?? null, model: reader?.model ?? null, first: preferModel, examples: examples.length, replied: Boolean(reply), answered: model?.kind === 'order' };
    // Why its reading is shown first ('lang', 'trusted') or only fills gaps ('helper'); and why it did not answer
    how.model.trust = modelFirst ? 'lang' : preferModel ? 'trusted' : 'helper';
    if (!reply && note.miss) how.model.miss = note.miss;
    if (reply && model?.kind !== 'order') how.model.saw = model ? model.kind : 'unclear'; // read as no order: the rules' card stands
    if (model?.kind === 'order') {
      // A name is matched the way the rules match one: said with something the shop sells
      const anchor = ctx.services.find((x) => /^[a-z]+$/.test(x.key))?.key ?? '';
      const whoIs = (name) => {
        const d = parser.parse(`${name} ${anchor}`, ctx);
        return d.customer ? { customer: d.customer } : d.candidates?.length ? { candidates: d.candidates } : { newCustomer: { name, phone: '' } };
      };
      draft = { ...mergeCards(draft, model, whoIs, { preferModel, today: ctx.today, sale: business.flow === 'sale', credit: words.credit, rulesRead: !modelFirst }), text: text.trim() };
      readTwice = true;
      // (shown first were the rules', who placed every number said, where the two differed on a count or on money)
      if (draft.rulesFirst) { how.model.first = false; how.model.trust = 'helper'; delete draft.rulesFirst; }
      how.model.filled = draft.checked ?? [];
      how.model.doubts = Object.keys(draft.doubts ?? {});
    }
  }
  // A sentence the rules could not read, or read with gaps (no customer, no items, numbers left over), that
  // the model did not read into the card gets one more try: the model rewrites it as one plain command and
  // the rules read that. Its reading is kept only when it fills more of the card, so it can never make a good card worse.
  // (not when the rules read nothing and the model has already read it as none of the shop's business: a rewrite would only repeat that, slowly)
  // (in a language the rules do not read, the rewrite is the only way a stage, an undo or a page is understood)
  if (!readTwice && gaps(draft, sale) > 0 && localAiSet() && worthAsking && !(modelKind === 'other' && draft.intent === 'unknown' && !modelFirst)) {
    const note = {};
    const plain = await rephrase(modelHeard, ctx.services.map((s) => s.name_en.replace(/ stitching/i, '').toLowerCase()), note, aiUntil);
    // read the way the sentence itself was: "udhaar" in the rewrite is "on credit", never a name
    const plainSaid = plain ? shopWords(plain, business, ctx.customers).said : '';
    const listedAs = plain && !draft.customer && !draft.candidates?.length ? priceListCard(plain, plainSaid, ctx, null) : null; // never in place of a customer the rules heard
    const second = listedAs ?? (plain ? (commandSaid(plain, plainSaid, ctx, null)?.draft ?? customerAsked(plainSaid, parser.parse(plainSaid, ctx)) ?? parser.parse(plainSaid, ctx)) : null);
    how.rewrite = { by: note.by ?? aiProvider()?.kind ?? null, kept: false, ...(!plain && note.miss ? { miss: note.miss } : {}) };
    // (an item for the price list, said in a language the rules do not read, is kept as the rewrite reads it)
    if (second && gaps(second, sale) < gaps(draft, sale) && (draft.intent === 'unknown' || second.intent === draft.intent || listedAs)) {
      how.rewrite = { ...how.rewrite, kept: true, as: plain };
      // A phone number the rules heard is kept even if the rewrite dropped it
      if (second.newCustomer && !second.newCustomer.phone && draft.newCustomer?.phone) second.newCustomer.phone = draft.newCustomer.phone;
      draft = { ...second, text, via: 'local-ai', rephrased: plain };
    }
  }
  if (draft.intent === 'question' && draft.question?.kind === 'unsure' && localAiSet() && worthAsking) {
    draft = await askModel(forModel, draft, ctx, aiUntil);
    how.rewrite = { by: aiProvider()?.kind ?? null, kept: draft.via === 'local-ai', ...(draft.rephrased ? { as: draft.rephrased } : {}) };
  }
  if (draft.intent === 'question') draft.answer = answer(draft, ctx.today);
  if (draft.answer && draft.via === 'local-ai') draft.answer.readAs = draft.rephrased; // shown, so a wrong guess is seen
  if (det.rows.length && heard !== text && draft.intent === 'new_order') draft.sheet = db.cleanSheet(mergeDetails(draft.sheet, det.rows));
  // Said into the card's own mic ("change this by voice"): a sentence read as a whole new order changes the card
  // that is open instead of taking its place. The people, items, date and money it names go on that card.
  if (body?.amend && current && ['new_order', 'edit_order'].includes(current.intent) && draft.intent === 'new_order') {
    const merged = mergeIntoCard(current, draft, ctx);
    if (merged) { how.rules = current.intent; how.amended = merged.changed; return { draft: withTailor(withBalance(merged.draft), ctx), changed: merged.changed, lang }; }
  }
  // Items said with no one named while an order card is open ("3 blouses", "ek kurti aur"): a change to that card,
  // never a second order with no customer in its place
  if (!body?.amend && current && ['new_order', 'edit_order'].includes(current.intent) && draft.intent === 'new_order' && draft.items?.length
    && !draft.customer && !draft.candidates?.length && !draft.newCustomer?.name && !draft.repeat) {
    const merged = mergeIntoCard(current, draft, ctx);
    if (merged) {
      const kept = paidInFull(current, merged.draft, merged.changed, ctx);
      how.rules = current.intent; how.amended = merged.changed;
      return { draft: withTailor(withBalance(kept), ctx), changed: kept === merged.draft ? merged.changed : [...merged.changed, 'advance'], lang };
    }
  }
  draft = notListed(sameOpenOrder(creditForGoods(draft, words, said, business), ctx, business), said, text, ctx);
  return { draft: withRead(asSale(withTailor(withRepeat(withBalance(saidAsTotal(openOrderFor(draft), heard, ctx))), ctx), words, ctx, business)), lang };
}

// "Priya Sharma ka order ready hai" when all her orders are delivered or cancelled: there is nothing to move, so it is
// said plainly instead of a card that cannot be saved
function openOrderFor(d) {
  if (d?.intent !== 'status' || !d.customer?.id || d.orderId !== undefined && d.orderId !== null) return d;
  const open = db.listOrders().some((o) => o.customerId === d.customer.id && !CLOSED.includes(o.status));
  return open ? d : { intent: 'say', key: 'noOpenOrder', params: { name: d.customer.name }, text: d.text, missing: [] };
}

const MEASURE_WORDS = prepare(MEASURE_FIELDS.flatMap((f) => KEYWORDS[f] ?? []));
const SIZE_GLUE = new Set(['is', 'inch', 'inches', 'in', 'cm', 'ka', 'ki', 'ke', 'का', 'की', 'के', 'size']);
function orderWithSizes(said, d, ctx) {
  if (d.intent !== 'measurement' || !d.garment || !d.customer) return null;
  const tokens = groupNumbers(tokenize(said));
  const out = new Set();
  for (const h of findKw(tokens, MEASURE_WORDS)) {
    for (let k = 0; k < h.n; k++) out.add(h.i + k);
    let j = h.i + h.n;
    while (SIZE_GLUE.has(tokens[j])) out.add(j++);
    if (isNum(tokens[j])) out.add(j);
  }
  const o = parser.parse(tokens.filter((_, i) => !out.has(i)).join(' '), ctx);
  // Only when the rest is plainly an order of that garment: a price, a day or an advance said with it
  if (o.intent !== 'new_order' || o.items?.length !== 1 || o.items[0].key !== d.garment || o.customer?.id !== d.customer.id) return null;
  if (!(o.dueDate || o.advance != null || o.items[0].price !== ctx.services.find((x) => x.id === o.items[0].serviceId)?.price)) return null;
  const fields = Object.entries(d.values ?? {}).map(([key, v]) => ({ key, label: key[0].toUpperCase() + key.slice(1), value: String(v), unit: d.unit === 'cm' ? 'cm' : 'in' }));
  return { ...o, sheet: db.cleanSheet(presentSheet(fields, ctx.lang)) };
}

// What a new reading adds to the card that is open: a customer named again replaces the one on it, an item named
// again takes the count (and a price) said now, a new item joins the list, and a date or sum said fills or
// replaces the box. What was not said stays as it was. null when the sentence changes nothing.
function mergeIntoCard(cur, d, ctx) {
  const out = { ...cur };
  const changed = [];
  if (d.customer || d.candidates?.length || d.newCustomer?.name) {
    const phone = d.newCustomer?.phone || cur.newCustomer?.phone || '';
    out.customer = d.customer ?? null;
    out.candidates = d.candidates ?? [];
    if (d.newCustomer?.name) out.newCustomer = { name: d.newCustomer.name, phone }; else delete out.newCustomer;
    changed.push('customer');
    if (d.newCustomer?.phone) changed.push('phone');
  } else if (d.newCustomer?.phone && out.newCustomer && out.newCustomer.phone !== d.newCustomer.phone) {
    out.newCustomer = { ...out.newCustomer, phone: d.newCustomer.phone };
    changed.push('phone');
  }
  if (d.items?.length) {
    const items = [...(cur.items ?? [])];
    for (const it of d.items) {
      const shop = ctx.services.find((s) => s.id === it.serviceId)?.price;
      const i = items.findIndex((x) => x.serviceId === it.serviceId);
      if (i < 0) items.push(it);
      else items[i] = { ...items[i], qty: it.qty, ...(it.price !== shop ? { price: it.price } : {}) }; // a price said now; else the card's
    }
    if (JSON.stringify(items) !== JSON.stringify(cur.items ?? [])) { out.items = items; changed.push('items'); }
  }
  for (const k of ['dueDate', 'advance', 'trialDate', 'discount', 'finalPrice', 'tailorId', 'tailorName']) {
    if (d[k] !== null && d[k] !== undefined && d[k] !== cur[k]) { out[k] = d[k]; changed.push(k); }
  }
  if (d.credit && !cur.credit) { out.credit = true; changed.push('credit'); }
  if (d.sheet?.length) { out.sheet = db.cleanSheet(mergeDetails(cur.sheet, d.sheet)); changed.push('sheet'); }
  if (!changed.length) return null;
  out.missing = (cur.missing ?? []).filter((m) => !(m === 'customer' && (out.customer || out.candidates?.length || out.newCustomer?.name)) && !(m === 'items' && out.items?.length));
  delete out.unused; delete out.doubts; delete out.checked;
  return { draft: out, changed: [...new Set(changed)] };
}

// A greeting, a thank-you or a filler alone, in any of the languages: nothing in it for a model to read
const NOISE_ONLY = /^(?:(?:hello|hi|hey|ok|okay|yes|no|yeah|haan|nahi|thank you|thanks|thankyou|sorry|hmm|umm|um|uh|bye|goodbye|please|namaste|namaskar|vanakkam|నమస్కారం|నమస్తే|ధన్యవాదాలు|सरे|సరే|सरी|ठीक है|नमस्ते|धन्यवाद|நன்றி|சரி|வணக்கம்|ಧನ್ಯವಾದ|ಸರಿ|ನಮಸ್ಕಾರ)[\s.,!]*)+$/iu;

// A new order card carries what was first read from the sentence. Whatever the owner then changes (by
// typing, by saying "make it Saturday", or with "Use this") is compared with it when the card is saved.
const withRead = (d) => (d?.intent === 'new_order' && d.text && !d.read ? { ...d, read: cardFields(d) } : d);

// The dictation reader (voice-bill.js) catches what the counter's own rules leave out: measurements
// grouped by dress, any measurement name, and style notes. It is used for a sentence that is
// an order with such details, or measurements the rules could not place on one garment and person.
// A short "Meena blouse chest 34 waist 30" stays a plain measurement card.
// Words that say measurements are being given: the body parts, and "naap" / "measurements" itself.
// Without one, a long sentence is an ordinary order ("Lakshmi wants two blouses stitched, she will
// collect them Friday evening"), not a dictation to be broken into notes like "Wants" and "Evening".
const MEASURE_SAID = prepare([...MEASURE_FIELDS.flatMap((f) => KEYWORDS[f] ?? []), ...(KEYWORDS.measureWord ?? []),
  'length', 'neck', 'hand', 'hands', 'armhole', 'seat', 'round', 'cuff', 'collar', 'yoke', 'top', 'kameez', 'inch', 'inches', 'cm',
  'పొడవు', 'చేతులు', 'మెడ', 'కొలతలు', 'లంబాయి', 'लंबाई', 'बाजू', 'गला', 'நீளம்', 'கை', 'கழுத்து', 'ಉದ್ದ', 'ತೋಳು', 'ಕುತ್ತಿಗೆ']);
const saysMeasures = (text) => findKw(tokenize(text), MEASURE_SAID).length > 0;

async function dictation(text, rules, ctx, forModel = text) {
  if (!['new_order', 'measurement', 'unknown'].includes(rules.intent)) return null;
  // Numbers read out with no names ("blouse 4, 5, 34") are a dictation too, without a body part said
  if (rules.intent !== 'measurement' && !saysMeasures(text) && !/\d+\s*,\s*\d+\s*,\s*\d+/.test(text)) return null;
  let bill = parseVoiceBill(text, ctx);
  const sizes = bill.fields.filter((f) => !f.isNote && f.value);
  const grouped = bill.fields.some((f) => f.category);
  const notes = bill.fields.some((f) => f.isNote);
  // Numbers read out with no names ("blouse 4, 5, 34"), kept as one note, and style notes ("neck deep")
  const loose = bill.fields.find((f) => f.kind === 'numbers');
  const looseCount = bill.fields.filter((f) => f.kind === 'numbers').reduce((n, f) => n + f.value.split(',').length, 0);
  const styled = bill.fields.some((f) => f.isNote && f.value && f.kind !== 'numbers');
  // An order the rules read in full ("two blouses, give 50 less") has no number left over, and stays theirs.
  const leftOver = rules.unused?.length > 0 || rules.missing?.length > 0;
  const use = rules.intent === 'new_order' ? (sizes.length > 0 && leftOver) || grouped || styled || looseCount > 1
    // (a garment not said is no reason: "Lakshmi chest 34 waist 30" is her measurements, the garment picked on the card)
    : rules.intent === 'measurement' ? ((rules.missing?.some((m) => m !== 'garment') || rules.unused?.length > 0 || grouped || notes) && sizes.length > 0) || looseCount > 2
      : sizes.length > 1 || looseCount > 2;
  if (!use) return null;
  // With a model set up, it cleans up the dictation first; the rules' reading is kept if it fails.
  const ruleBill = bill;
  if (aiRefinerAvailable()) bill = await refineVoiceBill(forModel, ctx); // a model never sees a secret
  bill = { ...bill, fields: placeBySpeech(text, bill.fields) };
  // The customer: the counter's own matching (names across scripts, "two people match, which one?")
  // on the whole sentence, or else on the name the dictation reader found.
  let who = rules.customer || rules.candidates?.length || rules.newCustomer?.name ? rules : null;
  if (!who && bill.customerName) {
    const byName = parser.parse(`${bill.customerName} blouse`, ctx);
    if (byName.customer || byName.candidates?.length || byName.newCustomer?.name) who = byName;
  }
  if (who?.newCustomer?.name && !who.customer && bill.customerName && normalize(bill.customerName).startsWith(`${normalize(who.newCustomer.name)} `)) {
    who = { ...who, newCustomer: { ...who.newCustomer, name: bill.customerName } };
  }
  if (who?.newCustomer?.name && !who.customer) {
    const first = who.newCustomer.name;
    const next = text.split(/[\s]+/).map((w) => w.replace(/^[,.!?]+|[,!?]+$/g, '')).find((w, i, all) => i > 0 && normalize(all[i - 1]) === normalize(first) && /\.$/.test(w));
    // the rules could not place that word: it is no measurement, garment or filler
    const isStray = (f) => f.isNote && !f.value && !f.category && normalize(f.label) === normalize(next);
    if (next && ruleBill.fields.some(isStray)) {
      bill = { ...bill, fields: bill.fields.filter((f) => !isStray(f)) };
      who = { ...who, newCustomer: { ...who.newCustomer, name: `${first} ${next.replace(/\.$/, '')}` } };
    }
  }
  const phone = bill.phone || rules.newCustomer?.phone || '';
  // With loose numbers the dictation reader's items are kept: the counter's rules would read "blouse 4, 5, 34" as four blouses.
  const items = rules.items?.length && !loose ? rules.items : bill.items.map((it) => {
    const s = ctx.services.find((x) => x.id === Number(it.serviceId));
    return s ? { serviceId: s.id, key: s.key, kind: s.kind, price: Number(it.price) || s.price, qty: Number(it.qty) || 1 } : null;
  }).filter(Boolean);
  const draft = {
    intent: 'new_order', text,
    customer: who?.customer ?? null, candidates: who?.candidates ?? [],
    ...(!who?.customer && who?.newCustomer ? { newCustomer: { ...who.newCustomer, phone: who.newCustomer.phone || phone } } : {}),
    items, dueDate: rules.dueDate ?? bill.dueDate ?? null, advance: rules.advance ?? (bill.advance || null),
    sheet: db.cleanSheet(presentSheet(bill.fields, ctx.lang)),
    ...(bill.aiProvider ? { sheetBy: bill.aiProvider } : {}),
  };
  draft.missing = [...(!draft.customer && !draft.candidates.length && !draft.newCustomer?.name ? ['customer'] : []), ...(items.length ? [] : ['items'])];
  return draft;
}

// How much of a card the rules could not fill: 0 is a complete card (or one the model cannot help with,
// such as a question or a stage change), Infinity is a sentence not understood at all.
function gaps(d, sale = false) {
  if (d.intent === 'unknown') return Infinity;
  if (!['new_order', 'payment', 'measurement'].includes(d.intent)) return 0;
  const missing = (d.missing ?? []).filter((m) => !(sale && d.intent === 'new_order' && m === 'customer'));
  return missing.length + (d.unused?.length ?? 0);
}

// A question the rules could not place: the local model picks which of the shop's questions it is,
// and the rules read that pick as a plain question. Anything odd keeps the rules' "not sure".
async function askModel(text, draft, ctx, until) {
  const pick = await pickQuestion(text, ctx.services.map((s) => s.key), until);
  if (!pick) return draft;
  // The rules' own reading of names, periods and garments beats the model's; the model only fills gaps.
  const heard = draft.question;
  const plain = questionFrom({
    ...pick,
    name: draft.customer?.name || String(pick.name ?? '').trim(),
    period: heard.period ?? (['money', 'today'].includes(pick.kind) ? 'today' : 'all'),
    garment: heard.serviceKey ?? pick.garment,
  });
  if (!plain) return draft;
  const second = parser.parse(plain, ctx);
  if (second.intent !== 'question' || second.question?.kind === 'unsure') return draft;
  return { ...second, text, via: 'local-ai', rephrased: plain };
}

// "Same as last time": the items of the customer's last order that was not cancelled, at today's prices.
function withRepeat(draft) {
  if (!draft?.repeat || draft.intent !== 'new_order' || !draft.customer?.id) return draft;
  const last = db.listOrders().filter((o) => o.customerId === draft.customer.id && o.status !== 'cancelled').sort((a, b) => b.id - a.id)[0];
  const missing = (draft.missing ?? []).filter((m) => m !== 'items');
  if (!last) return { ...draft, missing: [...missing, 'items'] };
  const services = db.listServices();
  const items = last.items.map((it) => {
    const s = services.find((x) => x.id === it.serviceId);
    return { serviceId: it.serviceId, key: it.key, kind: s?.kind, qty: it.qty, price: s?.price ?? it.price };
  });
  return { ...draft, items, repeatOf: last.id, missing };
}

// A tailor named in the sentence becomes the tailor's id on the card.
function withTailor(draft, ctx) {
  if (!draft?.tailorName || draft.tailorId) return draft;
  const t = ctx.tailors.find((x) => x.name.toLowerCase() === String(draft.tailorName).toLowerCase());
  return t ? { ...draft, tailorId: t.id } : draft;
}

// "Paid the full balance": the amount is what the order a save would pick still owes,
// the given order, else the customer's first order that owes.
function withBalance(draft) {
  if (!draft?.fullBalance || draft.amount) return draft;
  const owing = owingOrders().filter((o) => (draft.orderId ? o.id === draft.orderId : o.customerId === draft.customer?.id));
  if (owing[0]) draft.amount = owing[0].balance;
  else if ((draft.customer || draft.orderId) && Array.isArray(draft.missing)) draft.missing.push('amount');
  return draft;
}

// Orders with money still to come: open ones first, then delivered ones handed over unpaid.
const owingOrders = () => {
  const all = db.listOrders().filter((o) => o.status !== 'cancelled' && o.balance > 0);
  return [...all.filter((o) => o.status !== 'delivered'), ...all.filter((o) => o.status === 'delivered')];
};

function answer(draft, day) {
  const orders = db.listOrders();
  const open = orders.filter((o) => !['delivered', 'cancelled'].includes(o.status));
  const q = draft.question;
  if (q.kind === 'due') {
    const due = open.filter((o) => o.dueDate === q.date && o.status !== 'ready'); // ready ones are "ready to collect", as on Home
    return { key: due.length ? 'rDue' : 'rDueNone', params: { n: due.length, date: q.date }, orderIds: due.map((o) => o.id) };
  }
  if (q.kind === 'ready') {
    const ready = open.filter((o) => o.status === 'ready');
    return { key: 'rReady', params: { n: ready.length }, orderIds: ready.map((o) => o.id) };
  }
  if (q.kind === 'today') return { key: 'rToday', params: { amount: db.paymentsOn(day) }, orderIds: [] };
  if (q.kind === 'owe' && draft.customer) {
    const mine = owingOrders().filter((o) => o.customerId === draft.customer.id);
    return { key: 'rOwe', params: { name: draft.customer.name, amount: mine.reduce((s, o) => s + o.balance, 0) }, orderIds: mine.map((o) => o.id) };
  }
  if (q.kind === 'owers') {
    const owing = owingOrders().sort((a, b) => b.balance - a.balance);
    const n = new Set(owing.map((o) => o.customerId)).size;
    return { key: n === 1 ? 'rOwers1' : 'rOwers', params: { n, amount: owing.reduce((s, o) => s + o.balance, 0) }, orderIds: owing.map((o) => o.id) };
  }
  if (q.kind === 'owe') return { key: 'whichOne', params: {}, orderIds: [] };
  const more = moreAnswers(draft, q, day, orders, open);
  if (more) return more;
  return { key: 'rSummary', params: { n: open.length }, orderIds: open.map((o) => o.id) };
}

// The first day of a period, counted back from `day`: this week starts on Monday, this month on the 1st.
function periodStart(period, day) {
  const d = new Date(`${day}T00:00Z`);
  if (period === 'yesterday') return new Date(d.getTime() - 864e5).toISOString().slice(0, 10);
  if (period === 'week') return new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10);
  if (period === 'month') return `${day.slice(0, 8)}01`;
  if (period === 'all') return '0000-01-01';
  return day;
}

// The Ask panel's questions. Every number is worked out here from the shop's own data.
function moreAnswers(draft, q, day, orders, open) {
  const ids = (list) => list.map((o) => o.id);
  const from = periodStart(q.period ?? 'today', day);
  const to = q.period === 'yesterday' ? from : day;
  const inPeriod = (date) => date >= from && date <= to;

  if (q.kind === 'money') {
    const pays = db.paymentsBetween(from, to);
    const sum = (m) => pays.filter((p) => !m || p.method === m).reduce((s, p) => s + p.amount, 0);
    return { key: 'rMoney', params: { amount: sum(), period: q.period ?? 'today', cash: sum('cash'), upi: sum('upi'), card: sum('card'), n: pays.length }, orderIds: [] };
  }
  if (q.kind === 'garmentCount') {
    if (!q.serviceKey) return { key: 'askWhich', params: { what: 'garment' }, orderIds: [] };
    const taken = orders.filter((o) => o.status !== 'cancelled' && inPeriod(o.createdOn) && o.items.some((i) => i.key === q.serviceKey));
    const n = taken.reduce((s, o) => s + o.items.filter((i) => i.key === q.serviceKey).reduce((a, i) => a + i.qty, 0), 0);
    return { key: 'rGarmentCount', params: { n, orders: taken.length, key: q.serviceKey, period: q.period ?? 'month' }, orderIds: ids(taken) };
  }
  if (q.kind === 'tailorLoad') {
    const tailors = db.listTailors();
    const rows = tailors.map((t) => ({ label: t.name, value: t.open, tailorId: t.id })).sort((a, b) => b.value - a.value);
    const unassigned = open.filter((o) => !o.tailorId).length;
    if (unassigned) rows.push({ label: '', value: unassigned, tailorId: null });
    return { key: 'rTailorLoad', params: { n: tailors.length }, orderIds: [], rows };
  }
  if (q.kind === 'history') {
    if (!draft.customer) return { key: 'askWhich', params: { what: 'customer' }, orderIds: [] };
    const mine = orders.filter((o) => o.customerId === draft.customer.id && o.status !== 'cancelled').sort((a, b) => b.id - a.id);
    return { key: 'rHistory', params: { name: draft.customer.name, n: mine.length, total: mine.reduce((s, o) => s + o.total, 0) }, orderIds: ids(mine) };
  }
  if (q.kind === 'notPicked') {
    const ready = open.filter((o) => o.status === 'ready').sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
    return { key: 'rNotPicked', params: { n: ready.length }, orderIds: ids(ready) };
  }
  if (q.kind === 'topCustomers') {
    const byCustomer = new Map();
    for (const o of orders) {
      if (o.status === 'cancelled' || !inPeriod(o.createdOn)) continue;
      const c = byCustomer.get(o.customerId) ?? { label: o.customer, value: 0, customerId: o.customerId };
      c.value += o.total;
      byCustomer.set(o.customerId, c);
    }
    const rows = [...byCustomer.values()].sort((a, b) => b.value - a.value).slice(0, 5);
    return { key: 'rTopCustomers', params: { n: rows.length, period: q.period ?? 'all' }, orderIds: [], rows };
  }
  if (q.kind === 'late') {
    const late = open.filter((o) => o.status !== 'ready' && o.dueDate && o.dueDate < day);
    return { key: 'rLate', params: { n: late.length }, orderIds: ids(late) };
  }
  if (q.kind === 'trials') {
    const date = q.date || day;
    const trials = open.filter((o) => o.trialDate === date);
    return { key: 'rTrials', params: { n: trials.length, date }, orderIds: ids(trials) };
  }
  if (q.kind === 'orderStatus') {
    const o = orders.find((x) => x.id === int(q.orderId ?? draft.orderId))
      ?? (draft.customer ? open.filter((x) => x.customerId === draft.customer.id).sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))[0] : undefined);
    if (!o) return { key: 'rNoOrder', params: { id: int(q.orderId ?? draft.orderId) || '' }, orderIds: [] };
    const late = !['ready', 'delivered', 'cancelled'].includes(o.status) && Boolean(o.dueDate) && o.dueDate < day;
    return { key: 'rOrderStatus', params: { id: o.id, name: o.customer, status: o.status, due: o.dueDate || '', balance: o.balance, late }, orderIds: [o.id] };
  }
  if (q.kind === 'inProgress') return { key: 'rInProgress', params: { n: open.length }, orderIds: ids(open) };
  if (q.kind === 'close') return dayClose(q.period === 'month' ? 'month' : 'today', day, orders);
  if (q.kind === 'remind') return reminders(draft.customer);
  if (q.kind === 'unsure') return { key: 'rNotSure', params: {}, orderIds: [] };
  return null;
}

// Who owes, one row each with what they owe in all, most first. The walk-in customer is no one to remind.
function owers() {
  const by = new Map();
  for (const o of owingOrders()) {
    if (o.customer === WALK_IN) continue;
    const c = by.get(o.customerId) ?? { label: o.customer, value: 0, customerId: o.customerId, phone: o.phone ?? '' };
    c.value += o.balance;
    by.set(o.customerId, c);
  }
  return [...by.values()].sort((a, b) => b.value - a.value);
}

// "Close the day", "monthly report": what was sold (and how many sales or orders), the money that came in by cash, UPI and
// card, the credit given on what was sold (left unpaid on the day it was sold) and the credit collected (paid on an
// earlier day's sale), and the three who owe most. Every number is worked out here from the shop's own data.
function dayClose(period, day, orders) {
  const from = periodStart(period, day);
  const sold = orders.filter((o) => o.status !== 'cancelled' && o.createdOn >= from && o.createdOn <= day);
  const pays = db.paymentsWithOrders(from, day);
  const sum = (list) => list.reduce((s, p) => s + p.amount, 0);
  const sameDay = db.paidOnTheDay();
  const creditGiven = sold.reduce((s, o) => s + Math.max(0, o.total - (sameDay.get(o.id) ?? 0)), 0);
  const top = owers().slice(0, 3).map(({ phone, ...r }) => r);
  return { key: 'rClose', params: { period, sales: sum(sold.map((o) => ({ amount: o.total }))), n: sold.length, amount: sum(pays),
    cash: sum(pays.filter((p) => p.method === 'cash')), upi: sum(pays.filter((p) => p.method === 'upi')), card: sum(pays.filter((p) => p.method === 'card')),
    creditGiven, creditCollected: sum(pays.filter((p) => p.paidOn > p.createdOn)), owed: owers().reduce((s, r) => s + r.value, 0) }, orderIds: [], rows: top };
}

// "Remind everyone who owes": each one who owes with a phone number, for a WhatsApp reminder one tap away; those
// with no number are counted, so the owner knows who is left to call
function reminders(customer) {
  const all = owers().filter((r) => !customer || r.customerId === customer.id);
  const rows = all.filter((r) => String(r.phone).replace(/\D/g, '').length >= 10);
  return { key: 'rRemind', params: { n: rows.length, skipped: all.length - rows.length, amount: rows.reduce((s, r) => s + r.value, 0) }, orderIds: [], rows };
}

const int = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : NaN);

function customerFor(d, missing) {
  if (d.customer?.id) {
    const c = db.listCustomers().find((x) => x.id === int(d.customer.id));
    if (c) return c;
  }
  if (String(d.newCustomer?.name ?? '').trim()) return null; // created inside the transaction
  missing.push('customer');
  return undefined;
}

function orderFor(d, customer, missing, { active }) {
  const orders = db.listOrders();
  if (d.orderId) {
    const o = orders.find((x) => x.id === int(d.orderId));
    if (o) return o;
    missing.push('order');
    return undefined;
  }
  const mine = orders.filter((o) => customer && o.customerId === customer.id && !['delivered', 'cancelled'].includes(o.status));
  // A payment can also settle an order already handed over unpaid.
  const pick = active === 'balance'
    ? mine.find((o) => o.balance > 0) ?? owingOrders().find((o) => customer && o.customerId === customer.id) ?? mine[0]
    : mine[0];
  if (!pick) missing.push('order');
  return pick;
}

const MAX_MONEY = 1e7;
const money = (v) => { const n = int(v); return n >= 0 && n < MAX_MONEY ? n : NaN; };
const CLOSED = ['delivered', 'cancelled'];

// The items of an order draft, checked against the price list. Any bad row refuses the lot.
function itemsFrom(d, missing) {
  const services = db.listServices();
  const items = (Array.isArray(d.items) ? d.items : []).map((it) => {
    const s = services.find((x) => x.id === int(it?.serviceId));
    // whole numbers, except what is sold by the kilo, the litre, the dozen or the plate ("Sugar (kg)": 0.25)
    const qty = s ? cleanQty(Number(it?.qty), unitOf(s.name_en)) : NaN;
    const price = it?.price === undefined || it?.price === null || it?.price === '' ? s?.price : money(it.price);
    return s && Number.isFinite(qty) && Number.isFinite(price) ? { serviceId: s.id, qty, price } : null;
  }).filter(Boolean);
  if (!items.length || items.length !== (d.items ?? []).length) missing.push('items');
  return items;
}

// Discount ("give 50 less" or "650 final"), trial date and tailor on an order draft.
function extrasFrom(d, items, missing, order = null) {
  const sum = itemsTotal(items);
  let discount = 0;
  if (d.finalPrice !== undefined && d.finalPrice !== null && d.finalPrice !== '') {
    const final = money(d.finalPrice);
    discount = Number.isFinite(final) ? sum - final : NaN;
  } else if (d.discount) discount = money(d.discount);
  if (!(discount >= 0 && discount <= sum)) missing.push('discount');
  if (d.trialDate && !realDate(d.trialDate)) missing.push('trial');
  const tailors = db.listTailors();
  let tailorId = order ? order.tailorId : null;
  if (d.tailorId !== undefined) tailorId = d.tailorId === null || d.tailorId === '' ? null : tailors.find((t) => t.id === int(d.tailorId))?.id ?? NaN;
  else if (d.tailorName) tailorId = tailors.find((t) => t.name.toLowerCase() === String(d.tailorName).toLowerCase())?.id ?? tailorId;
  if (Number.isNaN(tailorId)) missing.push('tailor');
  return { discount: Number.isFinite(discount) ? discount : 0, trialDate: d.trialDate || null, tailorId: Number.isNaN(tailorId) ? null : tailorId };
}

// PINs are kept as a salted scrypt hash, never as digits.
function hashPin(pin) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(pin, salt, 32).toString('hex')}`;
}
function pinMatches(pin) {
  const stored = db.getSetting('owner_pin');
  if (!stored) return true;
  const [salt, hash] = stored.split(':');
  const got = scryptSync(String(pin ?? ''), salt, 32);
  return timingSafeEqual(got, Buffer.from(hash, 'hex'));
}
const OWNER_ONLY = new Set(['set_price', 'add_service', 'remove_service', 'restore_service', 'rename_service', 'edit_order', 'remove_photo', 'set_pin', 'clear_pin']);
// Five wrong PINs in a row lock PIN checks for a minute, so a 4-digit PIN cannot simply be guessed.
const PIN_TRIES = 5;
const PIN_LOCK_MS = 60_000;
function requireOwner(req) {
  if (!db.getSetting('owner_pin')) return;
  const shop = db.currentShop();
  const pinGuard = (shop.pinGuard ??= { wrong: 0, until: 0 }); // each shop's own count
  const wait = pinGuard.until - Date.now();
  if (wait > 0) throw new Problem(429, 'pin_locked', { seconds: Math.ceil(wait / 1000) });
  if (pinMatches(req.headers['x-owner-pin'])) { pinGuard.wrong = 0; return; }
  if (req.headers['x-owner-pin'] !== undefined && ++pinGuard.wrong >= PIN_TRIES) {
    pinGuard.wrong = 0;
    pinGuard.until = Date.now() + PIN_LOCK_MS;
  }
  throw new Problem(403, 'pin_needed');
}

// Inside a transaction: the existing customer, or the new one created now.
const customerIdFor = (d, customer) => (customer ? customer.id
  : db.createCustomer(String(d.newCustomer.name).trim().slice(0, 80), String(d.newCustomer.phone ?? '').replace(/[^\d+ ]/g, '').slice(0, 15)));

// One item for the price list, checked now and saved by the function given back (inside the save's transaction).
// The unit in brackets ("Ragi (kg)") says how it is sold; it is not part of what it is called. The item is
// asked for, and looked for on the list, by the name alone: "half kg ragi".
function itemToAdd(d, services) {
  const missing = [];
  const name = ownItemName(d.name);
  const price = money(d.price);
  if (!name) missing.push('itemName');
  if (!(price > 0)) missing.push('price');
  if (missing.length) throw new Problem(400, 'missing', { fields: missing });
  const toks = tokenize(baseName(name));
  const same = toks.join(' ');
  const taken = services.find((s) => allNames(s).some((n) => normalize(n) === normalize(name) || normalize(baseName(n)) === same)
    || findKw(toks, prepare(s.keywords)).some((h) => h.i === 0 && h.n === toks.length));
  // An item taken off the list earlier comes back, at the price now given
  if (taken?.hidden) {
    return () => {
      db.setHidden(taken.id, false);
      db.setPrice(taken.id, price);
      db.log('item.restore', { serviceId: taken.id, name: taken.name_en, price });
      return { name: taken.name_en, key: taken.key, price };
    };
  }
  if (taken) throw new Problem(409, 'item_exists', { name: taken.key.startsWith(db.OWN_ITEM) ? taken.name_en : name });
  if (services.filter((s) => s.key.startsWith(db.OWN_ITEM)).length >= OWN_MAX) throw new Problem(400, 'too_many_items');
  // From a photographed price list the item carries its name in all five languages, and how it is
  // sold ("kg"), which lives in brackets in the English name as it does for the ready-made items.
  const given = d.names && typeof d.names === 'object' && !Array.isArray(d.names) ? d.names : null;
  const names = given && Object.fromEntries(LANG_KEYS.map((l) => [l, ownItemName(given[l]) || name]));
  const unit = unitOf(`x (${String(d.unit ?? '').trim().toLowerCase()})`);
  if (names && unit) names.en = `${baseName(names.en)} (${unit})`;
  const kws = [...new Set([name, ...Object.values(names ?? {})].map((v) => tokenize(baseName(v)).join(' ')).filter(Boolean))];
  return () => {
    const id = db.addService(name, price, kws, names);
    db.log('item.add', { serviceId: id, name, price });
    return { name, price };
  };
}

const savedOnce = new Map(); // a card's token -> what saving it answered

function commit(body) {
  const d = body.draft && typeof body.draft === 'object' ? body.draft : {};
  const day = today(body);
  const missing = [];
  const spoken = String(d.text ?? '').slice(0, 500);

  if (d.intent === 'new_order') {
    const customer = customerFor(d, missing);
    const items = itemsFrom(d, missing);
    const advance = d.advance ? money(d.advance) : 0;
    if (!Number.isFinite(advance)) missing.push('advance');
    if (d.dueDate && !realDate(d.dueDate)) missing.push('due');
    const extras = extrasFrom(d, items, missing);
    if (missing.length) throw new Problem(400, 'missing', { fields: [...new Set(missing)] });
    const total = itemsTotal(items) - extras.discount;
    if (advance > total) throw new Problem(409, 'overpaid', { balance: total });
    return db.tx(() => {
      const customerId = customerIdFor(d, customer);
      const name = customer ? customer.name : String(d.newCustomer.name).trim();
      const id = db.createOrder({ customerId, items, dueDate: d.dueDate || null, spoken, today: day, sheet: d.sheet });
      db.setOrderExtras(id, extras);
      if (extras.tailorId) db.setTailor(id, extras.tailorId);
      const sale = d.sale === true && db.currentBusiness().flow === 'sale';
      if (advance > 0) db.addPayment(id, advance, sale && ['upi', 'card'].includes(d.payMethod) ? d.payMethod : 'cash', day);
      if (sale) db.setStatus(id, 'delivered'); // sold over the counter: nothing is waiting to be collected
      // What the owner corrected before saving is kept quietly, to read this shop's sentences better next time
      if (d.read && typeof d.read === 'object' && d.text) {
        const saved = cardFields({ ...d, customer: customer ? { name: customer.name } : null, newCustomer: customer ? null : d.newCustomer, items, advance: sale ? null : advance });
        const read = { ...cardFields({}), ...d.read, items: Array.isArray(d.read.items) ? d.read.items : [] };
        const fields = changedFields({ ...read, advance: sale ? null : read.advance }, saved, { sale });
        if (fields.length) { db.addCorrection({ said: d.text, lang: body?.lang ?? null, saidOn: day, read, saved, fields }); tallyDay().corrections += 1; }
      }
      db.log('order.create', { id, customerId, items, advance, spoken, ...extras, ...(sale ? { sale: true } : {}) }, id);
      return { key: 'rOrder', params: { id, name, date: d.dueDate || '' } };
    });
  }

  if (d.intent === 'measurement') {
    const customer = customerFor(d, missing);
    const garments = db.listServices().filter((s) => s.kind === 'garment' && !s.hidden).map((s) => s.key);
    if (!garments.includes(d.garment)) missing.push('garment');
    const given = MEASURE_FIELDS.filter((f) => d.values?.[f] !== undefined && d.values[f] !== null && d.values[f] !== '');
    const values = Object.fromEntries(given.map((f) => [f, Number(d.values[f])]));
    // A value out of range is refused, not dropped, so a misheard number is never saved quietly.
    if (!given.length || given.some((f) => !(values[f] > 0 && values[f] < 200))) missing.push('values');
    if (!customer) missing.push('customer');
    if (missing.length) throw new Problem(400, 'missing', { fields: [...new Set(missing)] });
    return db.tx(() => {
      const version = db.addMeasurement({ customerId: customer.id, garment: d.garment, unit: d.unit === 'cm' ? 'cm' : 'in', values, today: day });
      db.log('measurement.add', { customerId: customer.id, garment: d.garment, values, version });
      return { key: 'rMeasure', params: { name: customer.name, version } };
    });
  }

  if (d.intent === 'payment') {
    const customer = d.orderId ? null : customerFor(d, missing);
    const order = orderFor(d, customer, missing, { active: 'balance' });
    const amount = money(d.amount);
    if (!(amount > 0)) missing.push('amount');
    const method = ['cash', 'upi', 'card'].includes(d.method) ? d.method : 'cash';
    if (missing.length) throw new Problem(400, 'missing', { fields: [...new Set(missing)] });
    if (order.status === 'cancelled') throw new Problem(409, 'order_closed', { id: order.id, status: order.status });
    if (amount > order.balance) throw new Problem(409, 'overpaid', { balance: order.balance, id: order.id });
    return db.tx(() => {
      const paymentId = db.addPayment(order.id, amount, method, day);
      db.log('payment.add', { orderId: order.id, amount, method, paymentId }, order.id);
      return { key: 'rPayment', params: { name: order.customer, amount, balance: order.balance - amount, id: order.id, paymentId } };
    });
  }

  // A payment taken by mistake: only today's can be taken back, so the day's cash still adds up.
  if (d.intent === 'undo_payment') {
    const p = db.listPayments().find((x) => x.id === int(d.paymentId));
    if (!p) throw new Problem(400, 'missing', { fields: ['amount'] });
    if (p.paidOn !== day) throw new Problem(409, 'too_old', { id: p.orderId });
    return db.tx(() => {
      db.deletePayment(p.id);
      db.log('payment.undo', p, p.orderId);
      return { key: 'rPaymentUndone', params: { amount: p.amount, name: p.customer, id: p.orderId } };
    });
  }

  // Fix a saved order: who it is for, its items and its due date. Money already paid stays.
  if (d.intent === 'edit_order') {
    const order = db.listOrders().find((o) => o.id === int(d.orderId));
    if (!order) throw new Problem(400, 'missing', { fields: ['order'] });
    if (order.status === 'cancelled') throw new Problem(409, 'order_closed', { id: order.id, status: order.status });
    const customer = customerFor(d, missing);
    const items = itemsFrom(d, missing);
    if (d.dueDate && !realDate(d.dueDate)) missing.push('due');
    const extras = extrasFrom(d, items, missing, order);
    if (missing.length) throw new Problem(400, 'missing', { fields: [...new Set(missing)] });
    const total = itemsTotal(items) - extras.discount;
    if (total < order.paid) throw new Problem(409, 'below_paid', { paid: order.paid, id: order.id });
    return db.tx(() => {
      const customerId = customerIdFor(d, customer);
      db.updateOrder(order.id, { customerId, dueDate: d.dueDate || null, items, ...(Array.isArray(d.sheet) ? { sheet: d.sheet } : {}) });
      db.setOrderExtras(order.id, extras);
      db.setTailor(order.id, extras.tailorId);
      db.log('order.edit', {
        orderId: order.id,
        before: { customerId: order.customerId, items: order.items, dueDate: order.dueDate, discount: order.discount, trialDate: order.trialDate },
        after: { customerId, items, dueDate: d.dueDate || null, ...extras },
      }, order.id);
      return { key: 'rEdited', params: { id: order.id } };
    });
  }

  if (d.intent === 'assign_tailor') {
    const order = db.listOrders().find((o) => o.id === int(d.orderId));
    if ((d.tailorId == null || d.tailorId === '') && d.tailorName) {
      d.tailorId = db.listTailors().find((t) => t.name.toLowerCase() === String(d.tailorName).toLowerCase())?.id ?? -1;
    }
    const tailor = d.tailorId == null || d.tailorId === '' ? null : db.listTailors().find((t) => t.id === int(d.tailorId));
    if (!order) missing.push('order');
    if (d.tailorId != null && d.tailorId !== '' && !tailor) missing.push('tailor');
    if (missing.length) throw new Problem(400, 'missing', { fields: missing });
    return db.tx(() => {
      db.setTailor(order.id, tailor?.id ?? null);
      db.log('order.tailor', { orderId: order.id, from: order.tailor, to: tailor?.name ?? null }, order.id);
      return { key: 'rTailor', params: { id: order.id, tailor: tailor?.name ?? '' } };
    });
  }

  if (d.intent === 'add_tailor') {
    const name = String(d.name ?? '').trim().slice(0, 40);
    if (!name) throw new Problem(400, 'missing', { fields: ['name'] });
    if (db.listTailors().some((t) => t.name.toLowerCase() === name.toLowerCase())) throw new Problem(409, 'tailor_exists', { name });
    return db.tx(() => {
      db.addTailor(name);
      db.log('tailor.add', { name });
      return { key: 'rTailorAdded', params: { name } };
    });
  }

  // The "ready" WhatsApp was sent for these orders today.
  if (d.intent === 'mark_notified') {
    const ids = new Set((Array.isArray(d.orderIds) ? d.orderIds : []).map(int));
    const orders = db.listOrders().filter((o) => ids.has(o.id));
    if (!orders.length) throw new Problem(400, 'missing', { fields: ['order'] });
    return db.tx(() => {
      for (const o of orders) { db.setNotified(o.id, day); db.log('order.notified', { orderId: o.id, status: o.status }, o.id); }
      return { key: 'rNotified', params: { n: orders.length } };
    });
  }

  if (d.intent === 'remove_photo') {
    const p = db.getPhoto(int(d.photoId));
    if (!p) throw new Problem(400, 'missing', { fields: ['photo'] });
    return db.tx(() => {
      db.deletePhoto(p.id);
      rmSync(path.join(db.photoDir(), path.basename(p.file)), { force: true });
      db.log('order.photo', { orderId: p.orderId, removed: p.file }, p.orderId);
      return { key: 'rPhotoRemoved', params: { id: p.orderId } };
    });
  }

  // The owner PIN guards prices, order edits, photo removal, backups and the reset button.
  if (d.intent === 'set_pin') {
    const pin = String(d.pin ?? '');
    if (!/^\d{4,6}$/.test(pin)) throw new Problem(400, 'missing', { fields: ['pin'] });
    db.setSetting('owner_pin', hashPin(pin));
    db.log('owner.pin', { set: true });
    return { key: 'rPinSet', params: {} };
  }
  if (d.intent === 'clear_pin') {
    db.setSetting('owner_pin', null);
    db.log('owner.pin', { set: false });
    return { key: 'rPinCleared', params: {} };
  }

  // The owner changes a rate. Orders already taken keep the price they were taken at.
  if (d.intent === 'set_price') {
    const s = db.listServices().find((x) => x.id === int(d.serviceId));
    const price = money(d.price);
    if (!s) missing.push('items');
    if (!(price > 0)) missing.push('amount');
    if (missing.length) throw new Problem(400, 'missing', { fields: missing });
    return db.tx(() => {
      db.setPrice(s.id, price);
      db.log('price.set', { serviceId: s.id, from: s.price, to: price });
      return { key: 'rPrice', params: { name: s.name_en, key: s.key, price } };
    });
  }

  // A customer on their own, before any order: name, phone, address, a note.
  if (d.intent === 'add_customer' || d.intent === 'edit_customer') {
    const tidy = (v, max) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
    const phoneOf = (v) => String(v ?? '').replace(/[^\d+ ]/g, '').trim().slice(0, 15);
    const old = d.intent === 'edit_customer' ? db.listCustomers().find((c) => c.id === int(d.customerId)) : null;
    if (d.intent === 'edit_customer' && !old) throw new Problem(400, 'missing', { fields: ['customer'] });
    const next = {
      name: d.name === undefined && old ? old.name : tidy(d.name, 80),
      phone: d.phone === undefined && old ? old.phone : phoneOf(d.phone),
      address: d.address === undefined && old ? old.address : tidy(d.address, 200),
      notes: d.notes === undefined && old ? old.notes : tidy(d.notes, 300),
    };
    if ([...next.name].length < 2 || !/\p{L}/u.test(next.name)) throw new Problem(400, 'missing', { fields: ['customer'] });
    return db.tx(() => {
      if (old) {
        db.updateCustomer(old.id, next);
        db.log('customer.edit', { customerId: old.id, before: { name: old.name, phone: old.phone, address: old.address, notes: old.notes }, after: next });
        return { key: 'rCustomerEdited', params: { name: next.name, id: old.id } };
      }
      const id = db.createCustomer(next.name, next.phone, next.address, next.notes);
      db.log('customer.add', { customerId: id, ...next });
      return { key: 'rCustomerAdded', params: { name: next.name, id } };
    });
  }

  // The owner's own item, at the owner's own price. From then on it is said, sold and billed like any other.
  // Several said together ("add maggi 14, parle-g 10") come as a list and are saved together, all or none;
  // a line that is an item already on the list carries its id and is that item's new price.
  if (d.intent === 'add_service' && Array.isArray(d.list)) {
    const rows = d.list.slice(0, 20).filter((r) => r && typeof r === 'object');
    if (!rows.length) throw new Problem(400, 'missing', { fields: ['itemName'] });
    const services = db.listServices();
    const seen = new Set();
    const steps = rows.map((r) => {
      if (r.serviceId !== undefined && r.serviceId !== null) {
        const s = services.find((x) => x.id === int(r.serviceId));
        const price = money(r.price);
        if (!s) throw new Problem(400, 'missing', { fields: ['items'] });
        if (!(price > 0)) throw new Problem(400, 'missing', { fields: ['price'] });
        return () => { db.setPrice(s.id, price); db.log('price.set', { serviceId: s.id, from: s.price, to: price }); return { name: s.name_en, price }; };
      }
      const name = ownItemName(r.name);
      if (name && seen.has(normalize(baseName(name)))) throw new Problem(409, 'item_exists', { name });
      seen.add(normalize(baseName(name)));
      return itemToAdd({ name: r.name, price: r.price }, services);
    });
    if (services.filter((s) => s.key.startsWith(db.OWN_ITEM)).length + steps.length > OWN_MAX) throw new Problem(400, 'too_many_items');
    return db.tx(() => {
      const done = steps.map((run) => run());
      return { key: 'rListSaved', params: { n: done.length, names: done.map((x) => `${x.name} ₹${x.price}`).join(', ') } };
    });
  }
  if (d.intent === 'add_service') {
    const run = itemToAdd(d, db.listServices());
    return db.tx(() => {
      const r = run();
      return { key: 'rItemAdded', params: { name: r.name, ...(r.key ? { key: r.key } : {}), price: r.price } };
    });
  }

  // A new name for an item. The owner's own item keeps its id, its price and its unit, and is still heard by its
  // old name too. A ready-made item keeps its name (a newer list would bring it back): it is taken off the list,
  // and an item of the owner's own with the new name takes its place at the same price.
  if (d.intent === 'rename_service') {
    const services = db.listServices();
    const s = services.find((x) => x.id === int(d.serviceId) && !x.hidden);
    const said = ownItemName(d.name);
    if (!s) missing.push('items');
    if (!said) missing.push('itemName');
    if (missing.length) throw new Problem(400, 'missing', { fields: missing });
    const unit = unitOf(s.name_en);
    const name = unit && !unitOf(said) ? `${baseName(said).slice(0, 40 - unit.length - 3).trim()} (${unit})` : said;
    const toks = tokenize(baseName(name)).join(' ');
    const taken = services.find((x) => x.id !== s.id && allNames(x).some((n) => normalize(baseName(n)) === toks));
    if (taken) throw new Problem(409, 'item_exists', { name: taken.name_en });
    return db.tx(() => {
      if (s.key.startsWith(db.OWN_ITEM)) {
        db.renameService(s.id, name, [...new Set([toks, ...s.keywords])].filter(Boolean));
        db.log('item.rename', { serviceId: s.id, from: s.name_en, to: name });
      } else {
        db.setHidden(s.id, true);
        const id = db.addService(name, s.price, [toks]);
        db.log('item.rename', { serviceId: s.id, from: s.name_en, to: name, replacedBy: id });
      }
      return { key: 'rItemRenamed', params: { from: s.name_en, name } };
    });
  }

  if (d.intent === 'remove_service') {
    // One item or several chosen together. An own item no order has is deleted; anything else is only
    // taken off the list, so old orders keep their lines and it can be put back.
    // Taken off by voice ("stop selling maggi") it is only ever hidden, so "sell maggi again" brings it back.
    const ids = new Set((Array.isArray(d.serviceIds) ? d.serviceIds.slice(0, 500) : [d.serviceId]).map(int));
    const all = db.listServices();
    const gone = all.filter((s) => ids.has(s.id) && !s.hidden);
    if (!gone.length) throw new Problem(400, 'missing', { fields: ['items'] });
    if (all.filter((s) => !s.hidden).length - gone.length < 1) throw new Problem(409, 'last_item');
    return db.tx(() => {
      for (const s of gone) {
        if (s.key.startsWith(db.OWN_ITEM) && !db.serviceInUse(s) && d.keep !== true) db.removeService(s.id); else db.setHidden(s.id, true);
        db.log('item.remove', { serviceId: s.id, name: s.name_en, price: s.price });
      }
      return gone.length === 1 ? { key: 'rItemRemoved', params: { name: gone[0].name_en, key: gone[0].key } } : { key: 'rItemsRemoved', params: { n: gone.length } };
    });
  }

  if (d.intent === 'restore_service') {
    const s = db.listServices().find((x) => x.id === int(d.serviceId) && x.hidden && x.key !== db.GOODS);
    if (!s) throw new Problem(400, 'missing', { fields: ['items'] });
    return db.tx(() => {
      db.setHidden(s.id, false);
      db.log('item.restore', { serviceId: s.id, name: s.name_en, price: s.price });
      return { key: 'rItemRestored', params: { name: s.name_en, key: s.key } };
    });
  }

  if (d.intent === 'status') {
    const customer = d.orderId ? null : customerFor(d, missing);
    const order = orderFor(d, customer, missing, { active: 'open' });
    if (!STATUSES.includes(d.status)) missing.push('status');
    if (missing.length) throw new Problem(400, 'missing', { fields: [...new Set(missing)] });
    // A delivered or cancelled order is reopened only by a deliberate tap on its panel, never by a stray sentence.
    if (CLOSED.includes(order.status) && order.status !== d.status && d.reopen !== true) {
      throw new Problem(409, 'order_closed', { id: order.id, status: order.status });
    }
    // Handing over clothes with money still due needs a second, deliberate yes, so the debt is not forgotten.
    if (d.status === 'delivered' && order.status !== 'delivered' && order.balance > 0 && d.allowOwed !== true) {
      throw new Problem(409, 'still_owed', { id: order.id, balance: order.balance });
    }
    return db.tx(() => {
      db.setStatus(order.id, d.status);
      db.log('order.status', { orderId: order.id, from: order.status, to: d.status }, order.id);
      return { key: 'rStatus', params: { id: order.id, status: d.status, name: order.customer, phone: order.phone } };
    });
  }

  // Undo right after saving: only an order taken today and not yet worked on can vanish.
  if (d.intent === 'undo_order') {
    const order = db.listOrders().find((o) => o.id === int(d.orderId));
    if (!order) throw new Problem(400, 'missing', { fields: ['order'] });
    // A sale is saved as delivered at once: it can be undone the same day while nothing else has been done to it
    const events = order.status === 'delivered' ? db.orderHistory(order.id) : [];
    const untouchedSale = events.length === 1 && events[0].action === 'order.create' && events[0].detail?.sale === true;
    if (order.createdOn !== day || !(order.status === 'received' || untouchedSale)) throw new Problem(409, 'order_closed', { id: order.id, status: order.status });
    return db.tx(() => {
      db.deleteOrder(order.id);
      db.log('order.undo', { orderId: order.id, spoken: order.spoken }, order.id);
      return { key: 'rUndone', params: { id: order.id } };
    });
  }

  throw new Problem(400, 'nothing_to_save');
}

// Reads a request body up to `limit` bytes. A body over the limit is read to the end and thrown
// away, so the client gets a clean 413 instead of a dropped connection; one far over the limit
// is cut off at once.
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit * 20) req.destroy();
      else if (size <= limit) chunks.push(c);
    });
    req.on('end', () => (size > limit ? reject(new Problem(413, 'too_large')) : resolve(Buffer.concat(chunks))));
    req.on('close', () => { if (!req.complete) reject(new Problem(413, 'too_large')); });
    req.on('error', reject);
  });
}

// Only application/json is accepted, so a page on another site cannot post here with a plain form
// or a "simple" fetch: the browser would have to ask first, and this server never says yes.
const json = async (req) => {
  // A DELETE (or PUT/PATCH) may come with no body at all: those cannot be sent from another website without
  // the browser asking first, so they need no JSON type to be safe. A POST always says it is JSON.
  if (req.method !== 'POST' && !req.headers['content-type'] && !Number(req.headers['content-length'] ?? 0)) return {};
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) throw new Problem(415, 'json_only');
  let body;
  try { body = JSON.parse((await readBody(req, 1e6)).toString('utf8') || '{}'); } catch (e) {
    if (e instanceof Problem) throw e;
    throw new Problem(400, 'bad_json');
  }
  return body && typeof body === 'object' ? body : {};
};

const SECURITY = { 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' };

// A shop's data is never for search engines, whatever links to it
const PRIVATE = { 'x-robots-tag': 'noindex, nofollow, noarchive' };
// Compressed for the phone: Brotli where the browser takes it, else gzip. The page's own files are packed when
// the image is built (scripts/precompress.mjs writes app.js.br and app.js.gz beside app.js), and those are sent
// as they are while they are newer than the file. A file with no fresh packed copy is packed the first time it
// is asked for: quickly for that answer, then well (Brotli 9) in the background, off the main thread, and kept.
// Nothing is packed at start, so a cold start's first visitors never share the machine with it.
// Replies are packed quickly as they go. ~950 KB of scripts, styles and words travel as ~230 KB.
const COMPRESSIBLE = /^(text\/|application\/(json|javascript|manifest\+json)|image\/svg)/;
const encodingOf = (res) => { const a = String(res.acceptEncoding ?? ''); return /\bbr\b/.test(a) ? 'br' : /\bgzip\b/.test(a) ? 'gzip' : null; };
const squeeze = (buf, enc) => (enc === 'br'
  ? brotliCompressSync(buf, { params: { [ZLIB.BROTLI_PARAM_QUALITY]: 4, [ZLIB.BROTLI_PARAM_SIZE_HINT]: buf.length } })
  : gzipSync(buf, { level: 6 }));
const packed = new Map(); // `${file}|${enc}` -> { mtime, size, body: Promise<Buffer> }
const brotliAsync = promisify(brotliCompress);
const gzipAsync = promisify(gzip);
const PACKED_EXT = { br: '.br', gzip: '.gz' }; // the build's packed copies, beside each file
const pack = (buf, enc, well) => (enc === 'br'
  ? brotliAsync(buf, { params: { [ZLIB.BROTLI_PARAM_QUALITY]: well ? 9 : 4, [ZLIB.BROTLI_PARAM_SIZE_HINT]: buf.length } })
  : gzipAsync(buf, { level: well ? 9 : 6 }));
// A page file packed, off the main thread (zlib's pool), so packing never holds up another request; two asks
// for the same file while it is being packed share the one packing.
async function packedFile(file, enc) {
  const info = await stat(file);
  const key = `${file}|${enc}`;
  let kept = packed.get(key);
  if (!kept || kept.mtime !== info.mtimeMs || kept.size !== info.size) {
    kept = { mtime: info.mtimeMs, size: info.size, best: null };
    kept.quick = (async () => {
      // Packed when the image was built, and newer than the file: sent as it is
      const built = await stat(file + PACKED_EXT[enc]).catch(() => null);
      if (built?.isFile() && built.mtimeMs >= info.mtimeMs) return { body: await readFile(file + PACKED_EXT[enc]), final: true };
      // Else packed quickly for the asks that come now, then well in the background and kept for the rest
      const buf = await readFile(file);
      return { body: await pack(buf, enc, false), buf };
    })();
    kept.quick.then((q) => (q.final ? q.body : pack(q.buf, enc, true)))
      .then((body) => { kept.best = body; kept.quick = null; }, () => packed.delete(key));
    packed.set(key, kept);
  }
  return kept.best ?? (await kept.quick).body;
}

function send(res, status, body) {
  let out = Buffer.from(JSON.stringify(body));
  const enc = out.length > 1400 ? encodingOf(res) : null;
  if (enc) out = squeeze(out, enc);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SECURITY, ...PRIVATE,
    ...(enc ? { 'content-encoding': enc, vary: 'Accept-Encoding' } : {}) });
  res.end(out);
}

// The pages people see at clean addresses: the shop app at / and its tabs (/orders), the front door's home page
// for anyone not signed in (also under the /signin and /signup windows), its businesses at /businesses (where an
// owner adds another business), and the suppliers' and VyapariHelp's own pages.
const APP_TABS = ['counter', 'assistant', 'orders', 'customers', 'prices', 'supplies', 'settings'];
const PAGE_FILES = { '/suppliers': '/seller.html', '/suppliers/signup': '/seller.html', '/admin': '/admin.html', '/under-the-hood': '/under-the-hood.html' };
// Old addresses lead to the new ones, so links already shared keep working
const MOVED = { '/favicon.ico': '/icon.svg', '/seller.html': '/suppliers', '/admin.html': '/admin', '/under-the-hood.html': '/under-the-hood', '/index.html': '/', '/welcome': '/', '/home': '/',
  '/add-business': '/businesses' }; // adding a business is choosing one on /businesses (the shop app still links here)
// Moving between pages must not wait on the network. Each page's scripts and stylesheet are given an address
// with a fingerprint of their content (/i18n.js?v=3f9a12c0), which the browser keeps for good: a file is
// fetched again only once it has changed. The scripts' own imports ('./i18n.js') follow the same addresses
// through an import map, and every module a page needs is asked for at once (modulepreload), not one after
// another as each import is found.
const fingerprints = new Map(); // file -> { mtime, size, v, imports }
async function fingerprint(name) {
  const file = path.join(PUBLIC, name);
  const info = await stat(file);
  const kept = fingerprints.get(name);
  if (kept && kept.mtime === info.mtimeMs && kept.size === info.size) return kept;
  const buf = await readFile(file);
  const text = name.endsWith('.js') ? buf.toString('utf8') : '';
  const imports = [...text.matchAll(/^\s*import\s[^;]*?from\s+['"]\.\/([\w.-]+\.js)['"]/gm)].map((m) => m[1]);
  const found = { mtime: info.mtimeMs, size: info.size, v: createHash('sha1').update(buf).digest('hex').slice(0, 10), imports };
  fingerprints.set(name, found);
  return found;
}
// Every module a page's entry script brings in, the entry first
async function moduleGraph(entry) {
  const seen = new Map();
  const visit = async (name) => {
    if (seen.has(name)) return;
    const fp = await fingerprint(name).catch(() => null);
    if (!fp) return;
    seen.set(name, fp.v);
    for (const dep of fp.imports) await visit(dep);
  };
  await visit(entry);
  return seen;
}
// The page as sent: its entry script, its modules and its stylesheet at their fingerprinted addresses
async function withAssets(html) {
  const entry = /<script type="module" src="\/?([\w.-]+\.js)"><\/script>/.exec(html)?.[1];
  const graph = entry ? await moduleGraph(entry) : new Map();
  const css = await fingerprint('style.css').catch(() => null);
  const at = (name, v) => `/${name}?v=${v}`;
  const map = { imports: Object.fromEntries([...graph].map(([name, v]) => [`/${name}`, at(name, v)])) };
  const head = [
    graph.size ? `<script type="importmap">${JSON.stringify(map)}</script>` : '',
    ...[...graph].map(([name, v]) => `<link rel="modulepreload" href="${at(name, v)}">`),
  ].join('\n  ');
  let out = html;
  if (css) out = out.replace(/<link rel="stylesheet" href="\/?style\.css">/, `<link rel="stylesheet" href="${at('style.css', css.v)}">`);
  if (entry) out = out.replace(/<script type="module" src="\/?[\w.-]+\.js"><\/script>/, `<script type="module" src="${at(entry, graph.get(entry))}"></script>`);
  // before any module script or preload, as an import map must be
  if (head) out = out.replace(/<link rel="stylesheet"/, `${head}\n  <link rel="stylesheet"`);
  return out;
}

// A page's Content-Security-Policy: scripts only from this site, plus its own inline scripts (the theme, and
// the import map withAssets adds) by their exact hash, so a script slipped into the page would not run.
// Styles may be inline (the page's own <style>); nothing is loaded from another site, nothing frames it.
function strictCsp(html) {
  const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    // hashed as the browser sees the script: its parser turns CRLF line ends (a Windows checkout) into LF
    .map((m) => `'sha256-${createHash('sha256').update(m[1].replace(/\r\n?/g, '\n'), 'utf8').digest('base64')}'`);
  return [`default-src 'self'`, `script-src 'self' ${[...new Set(hashes)].join(' ')}`.trim(), `style-src 'self' 'unsafe-inline'`,
    // a photo chosen at the counter is shown from a blob: before it is sent; the shop's voice comes as a data: clip
    `img-src 'self' data: blob:`, `media-src 'self' data: blob:`, `connect-src 'self'`, `worker-src 'self'`, `manifest-src 'self'`,
    `object-src 'none'`, `base-uri 'none'`, `form-action 'self'`, `frame-ancestors 'none'`].join('; ');
}

// The front door is one page with two addresses: welcome.html holds both the home page and the businesses, each
// part marked <!--page:home--> or <!--page:businesses-->; the page sent keeps only its own parts, and says which it is.
const FRONT_PAGES = ['home', 'businesses'];
function frontDoor(html, page) {
  let out = html;
  for (const other of FRONT_PAGES.filter((p) => p !== page)) out = out.replace(new RegExp(`<!--page:${other}-->[\\s\\S]*?<!--/page:${other}-->`, 'g'), '');
  return out.replace(/<!--\/?page:\w+-->/g, '').replace('data-page="home"', `data-page="${page}"`);
}

// as: the file to send in place of the address's own; front: which part of the front door (home or businesses)
async function serveStatic(req, res, as = null, front = 'home') {
  const url = new URL(req.url, 'http://x');
  let rel;
  try { rel = as ?? decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname); } catch { return notFound(req, res); }
  // Which page this is, so the offline copies of the app, the home page and the businesses are never mixed up
  if (rel === '/index.html' || rel === '/welcome.html') {
    res.setHeader('x-page', rel === '/index.html' ? 'app' : front === 'businesses' ? 'businesses' : 'welcome');
    res.setHeader('cache-control', 'no-store'); // never shown again from the browser's memory (Back after signing out)
  }
  // Order photos live beside the database, not in public/.
  const photo = rel.startsWith('/photos/');
  const root = photo ? db.photoDir() : PUBLIC;
  const file = path.normalize(path.join(root, photo ? rel.slice('/photos'.length) : rel));
  if (!file.startsWith(root + path.sep)) return notFound(req, res);
  try {
    const type = TYPES[path.extname(file)] ?? 'application/octet-stream';
    const enc = !photo && COMPRESSIBLE.test(type) ? encodingOf(res) : null;
    let body;
    const page = !photo && file.endsWith('.html');
    if (page) {
      // A page is made fresh each time (it names the current fingerprints), and packed quickly
      const read = (await readFile(file)).toString('utf8');
      const made = await withAssets(rel === '/welcome.html' ? frontDoor(read, FRONT_PAGES.includes(front) ? front : 'home') : read);
      if (rel === '/admin.html') {
        // The dashboard: never kept by the browser or a cache, never indexed
        res.setHeader('cache-control', 'no-store');
        res.setHeader('x-robots-tag', PRIVATE['x-robots-tag']);
      }
      // Every page runs only its own scripts: its files from this site and its inline ones by their hash
      res.setHeader('content-security-policy', strictCsp(made));
      const html = Buffer.from(made);
      body = enc ? squeeze(html, enc) : html;
      if (!res.getHeader('cache-control')) res.setHeader('cache-control', 'no-cache');
    } else {
      // A fingerprinted address never changes what it holds: kept for good. Any other file is checked
      // with the server each time, and answered "not changed" (304) when it is the same. So is an address whose
      // fingerprint is not this file's (a page from before a deploy asking for an old one): what is sent now must
      // not be kept for good under a name that says it is something else.
      const info = await stat(file);
      const tag = `W/"${info.size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}"`;
      const v = photo ? null : url.searchParams.get('v');
      const current = v ? await fingerprint(path.relative(PUBLIC, file).split(path.sep).join('/')).catch(() => null) : null;
      if (!photo) res.setHeader('cache-control', v && current?.v === v ? 'public, max-age=31536000, immutable' : 'no-cache');
      res.setHeader('etag', tag);
      if (req.headers['if-none-match'] === tag) { res.writeHead(304, { ...SECURITY, ...(enc ? { vary: 'Accept-Encoding' } : {}) }); res.end(); return; }
      body = enc ? await packedFile(file, enc) : await readFile(file);
    }
    // An order's photo is the shop's own: never kept by a shared cache, never indexed
    res.writeHead(200, { 'content-type': type, ...SECURITY, ...(photo ? { 'cache-control': 'private, no-store', ...PRIVATE } : {}),
      ...(enc ? { 'content-encoding': enc, vary: 'Accept-Encoding' } : {}) });
    res.end(body);
  } catch {
    notFound(req, res);
  }
}
// A mistyped address in a browser gets a page with the way back; anything else, a short JSON answer
function notFound(req, res) {
  if (!/text\/html/.test(String(req.headers.accept ?? ''))) return send(res, 404, { error: 'not_found' });
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Page not found · VyapariHelp</title><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="/style.css">
<style>body{display:grid;place-items:center;min-height:100vh;margin:0;padding:24px;box-sizing:border-box;text-align:center;background:var(--bg);color:var(--ink)}main{max-width:420px;display:grid;gap:14px;justify-items:center}h1{margin:0;font-size:28px}p{margin:0;color:var(--muted)}.links{display:flex;gap:10px;flex-wrap:wrap;justify-content:center;margin-top:6px}</style>
<script>try{document.documentElement.dataset.theme=localStorage.getItem('theme')==='dark'?'dark':'light'}catch(e){}</script></head>
<body><main><img src="/icon.svg" alt="" width="56" height="56"><h1>Page not found</h1><p>This address is not part of VyapariHelp. It may have been mistyped, or the page has moved.</p>
<div class="links"><a class="btn primary" href="/">Go to VyapariHelp</a><a class="btn" href="/signin">Sign in</a></div></main></body></html>`;
  res.writeHead(404, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...SECURITY, 'content-security-policy': strictCsp(html) });
  res.end(html);
}

// The date (here, as localToday counts it) a share link was made on: accounts.db keeps it in UTC
const localDateOf = (utc) => {
  const d = new Date(`${String(utc ?? '').replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
// A link that opens nothing (never made, its order undone, its shop gone): said kindly, and nothing is opened or made
function linkGone(res) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>Link not found · VyapariHelp</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;box-sizing:border-box;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:#faf7f9;color:#2b2430;text-align:center}main{max-width:420px;display:grid;gap:12px}h1{margin:0;font-size:24px}p{margin:0;color:#6f6678;line-height:1.5}</style></head>
<body><main><h1>Link not found</h1><p>This receipt or tracking link no longer opens anything. The order may have been changed or removed. Please ask the shop for a new link.</p></main></body></html>`;
  res.writeHead(404, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...SECURITY, ...PRIVATE, 'content-security-policy': strictCsp(html) });
  res.end(html);
}
// A receipt or tracking page. The token must still be the order's own: in the shop's share_tokens, for the very
// order the link was made for. A link from before tokens were tied to orders (bound = 0) is taken once, if its
// order is there and is not newer than the link, and tied to it from then on.
function serveSharePage(res, kind, token) {
  const show = (orderId, shopInfo) => {
    const order = orderId ? db.getOrder(orderId) : null;
    if (!order) return linkGone(res);
    const html = kind === 'receipt' ? receiptPage(order, shopInfo) : trackingPage(order, shopInfo);
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...SECURITY, ...PRIVATE, 'content-security-policy': strictCsp(html) });
    res.end(html);
    return undefined;
  };
  if (SINGLE) return show(db.orderByToken(token), { name: '', phone: '' });
  const link = accounts.resolveShareLink(token);
  const shop = link ? db.existingShop(link.shop_dir, link.business) : null;
  if (!shop) { if (link) accounts.forgetShareLink(token); return linkGone(res); }
  return db.inShop(shop, () => {
    const own = db.orderByToken(token);
    const renumbered = db.getSetting('orders_renumbered_at'); // the samples put back: numbers began again after it
    const legacy = own === null && !link.bound && !(renumbered && String(link.created_at) <= renumbered) && db.getOrder(link.order_id);
    if (legacy && legacy.createdOn <= localDateOf(link.created_at)) {
      db.bindShareToken(link.order_id, token);
      accounts.bindShareLink(token);
    } else if (own === null || own !== link.order_id) {
      accounts.forgetShareLink(token);
      return linkGone(res);
    }
    return show(link.order_id, { name: link.shopName ?? '', phone: link.phone ?? '' });
  });
}

// Words said in Sarvam's voice: for the shop app (/api/speech) and the sellers' page (/api/supplier/speech) alike
async function voiceOf(body) {
  const text = String(body?.text ?? '').trim().slice(0, 500);
  const lang = String(body?.lang ?? 'te').toLowerCase();
  if (!text || !take()) return { audio: null }; // past the day's limit the phone's own voice says it
  try {
    const audio = await synthesizeSarvam(text, lang);
    return { audio };
  } catch (e) {
    return { audio: null, ...(e.code === 'tts_resting' ? { resting: true } : { error: e.message }) };
  }
}

// Photos are kept on the shop's own disk: at most 6 to an order, and 40 MB to a shop (10 MB to a demo shop, which
// anyone can open with one tap), so the server's disk cannot be filled from a public link.
const PHOTOS_PER_ORDER = 6;
const PHOTO_BYTES = { shop: 40e6, demo: 10e6 };

const routes = {
  'GET /api/state': () => state(),
  'GET /api/health': () => ({ ok: true, ...features() }),
  'POST /api/speech': async (req) => voiceOf(await json(req)),
  'POST /api/counter/understand': async (req) => understand(await json(req)),
  'POST /api/counter/save': async (req) => {
    const body = await json(req);
    if (OWNER_ONLY.has(body.draft?.intent)) requireOwner(req);
    // The same card sent twice (a double tap, a retry after the line dropped) is saved once: the page
    // gives each card a token, and a token already saved gets the first save's answer back.
    // Kept per shop (its folder, never given to another shop), so two shops' cards can never share an answer
    const token = typeof body.draft?.nonce === 'string' && body.draft.nonce.length <= 64 ? `${shopKey()}:${body.draft.nonce}` : null;
    if (token && savedOnce.has(token)) return { reply: savedOnce.get(token), ...state() };
    const reply = commit(body);
    if (token) { savedOnce.set(token, reply); if (savedOnce.size > 500) savedOnce.delete(savedOnce.keys().next().value); }
    return { reply, ...state() };
  },
  // The assistant: one turn of the conversation. What it prepares is saved only after a yes,
  // through the same commit as every other save, with the owner PIN where a save needs it.
  'POST /api/assistant/messages': async (req, url, res) => {
    const body = await json(req);
    if (agentSet() && agentResting()) throw new Problem(503, 'agent_slow', { seconds: agentResting().seconds });
    if (!take()) throw new Problem(429, 'agent_limit');
    const turn = (onStep) => converse({
      key: talkKey(req), text: body?.text, answer: ['yes', 'no'].includes(body?.answer) ? body.answer : undefined,
      lang: SHEET_LANGS.includes(body?.lang) ? body.lang : 'en', day: today(body), shopName: SINGLE ? '' : db.currentShop().owner?.shopName ?? '',
      commit: (draft) => commit({ draft, today: body?.today }),
      guard: (drafts) => { if (drafts.some((d) => OWNER_ONLY.has(d.intent))) requireOwner(req); },
      saysAnOrder: (text, lang) => saysAnOrder(text, lang, today(body)),
      pricesSaid: (text) => { const b = db.currentBusiness(); return priceListCard(text, text, { lang: null, customers: db.listCustomers(), services: db.listServices().filter((s) => !s.hidden), tailors: [], today: today(body), measures: b.measures, bareMoney: Boolean(b.bareMoney), jobs: b.flow === 'job' }, null); },
      share: (orderId) => shareLinks(req, orderId),
      supplies: SHOP_SUPPLIES,
      onStep,
    });
    const whole = (out) => ({ ...out, ...(out.saved ? { state: state() } : {}) });
    if (body?.stream !== true) return whole(await turn());
    // The page asked to be told each step as it happens: one JSON object to a line, the answer last.
    // Nothing is written until there is a first step, so a turn refused at once is an ordinary error.
    let begun = false;
    const line = (o) => {
      if (!begun) { begun = true; res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no', ...SECURITY }); }
      res.write(`${JSON.stringify(o)}\n`);
    };
    try {
      const out = await turn((step) => line({ step }));
      line({ done: whole(out) });
    } catch (e) {
      if (!begun) throw e;
      const known = e instanceof Problem || e.expose === true;
      if (!known) console.error(e);
      line({ error: { status: known ? e.status : 500, error: known ? e.code : 'server_error', message: known ? e.message : undefined, ...(known ? e.extra : {}) } });
    }
    res.end();
    return undefined;
  },
  'DELETE /api/assistant/conversation': async (req) => { await json(req); forgetTalk(talkKey(req)); return { ok: true }; },
  // The sample put back. A demo shop's supply orders start again with it (its made-up ones, and any it placed), so the
  // demo sellers' boards never hold an order the shop no longer has, nor the made-up ones twice.
  'PUT /api/sample-data': async (req) => {
    await json(req); requireOwner(req);
    db.seed();
    if (!SINGLE && shopDemo()) market.forgetShop(shopKey());
    sampleSupplies();
    return state();
  },
  // Start for real: the sample customers, orders and money go, the price list stays. So do the made-up supply orders
  // (a demo shop's every supply order: it is all made up; a real shop's real orders stay)
  'DELETE /api/sample-data': async (req) => {
    await json(req); requireOwner(req);
    db.clearSample();
    if (!SINGLE && shopDemo()) market.forgetShop(shopKey()); else market.forgetSample(shopKey());
    return state();
  },
  // ---- Supplies: what the shop buys from partner sellers (market.js). The seller pays a commission on each sale.
  'GET /api/supplies': () => suppliesState(),
  'POST /api/supplies/understand': async (req) => { const body = await json(req); return { lines: readSupplies(String(body?.text ?? '').slice(0, 500)) }; },
  'POST /api/supply-orders': async (req) => {
    const body = await json(req);
    const ids = placeSupplies({ lines: body?.lines, pay: body?.pay, said: body?.said });
    return { ok: true, ids, ...suppliesState() };
  },
  // A shop can call off an order the seller has not taken up yet; that is the one change it can make
  'PATCH /api/supply-orders/:id': async (req) => {
    const body = await json(req);
    if (body?.status !== 'cancelled') throw new Problem(400, 'bad_status');
    market.cancelByShop(shopKey(), req.params.id);
    return suppliesState();
  },
  'GET /api/orders/:id/history': (req) => ({ events: db.orderHistory(req.params.id) }),
  'POST /api/orders/:id/share-links': async (req) => { await json(req); return shareLinks(req, req.params.id); },
  // A photo of the cloth or the design, taken at the counter. Kept next to the database, never sent anywhere.
  // A photographed price list: the photo goes to the reader, and the rows come back for the owner to
  // check. Nothing is saved here; each ticked row is saved through add_service or set_price, PIN and all.
  'POST /api/prices/from-photo': async (req) => {
    const type = String(req.headers['content-type'] ?? '').split(';')[0].toLowerCase();
    if (!PHOTO_TYPES[type]) throw new Problem(415, 'image_only');
    const image = await readBody(req, 6e6);
    if (!image.length) throw new Problem(400, 'missing', { fields: ['photo'] });
    const rows = await readPriceList(image, type);
    // A name already on the list is offered as a price change, never a second copy
    const services = db.listServices().filter((s) => !s.hidden);
    const names = (s) => allNames(s).map((n) => normalize(baseName(n)));
    const match = (row) => services.find((s) => names(s).some((n) => n
      && (n === normalize(baseName(row.name)) || Object.values(row.names).some((v) => n === normalize(baseName(v))))));
    return { rows: rows.map((row) => { const s = match(row); return { ...row, ...(s ? { serviceId: s.id, now: s.price, listedAs: s.name_en } : {}) }; }) };
  },
  'POST /api/orders/:id/photos': async (req) => {
    const ext = PHOTO_TYPES[String(req.headers['content-type'] ?? '').split(';')[0].toLowerCase()];
    if (!ext) throw new Problem(415, 'image_only');
    const order = db.listOrders().find((o) => o.id === req.params.id);
    if (!order) throw new Problem(400, 'missing', { fields: ['order'] });
    if (db.photoCount(order.id) >= PHOTOS_PER_ORDER) throw new Problem(413, 'too_many_photos', { most: PHOTOS_PER_ORDER });
    const image = await readBody(req, 4e6);
    if (!image.length) throw new Problem(400, 'missing', { fields: ['photo'] });
    const most = shopDemo() ? PHOTO_BYTES.demo : PHOTO_BYTES.shop;
    if (image.length > most - db.photoBytes()) throw new Problem(413, 'photos_full', { most });
    const file = `${order.id}-${Date.now()}-${randomBytes(4).toString('hex')}${ext}`;
    await writeFile(path.join(db.photoDir(), file), image);
    db.tx(() => {
      db.addPhoto(order.id, file, db.localToday());
      db.log('order.photo', { orderId: order.id, added: file }, order.id);
    });
    return state();
  },
  'GET /api/backup': (req, url, res) => {
    requireOwner(req);
    const body = JSON.stringify({ app: 'VyapariHelp', version: 1, savedAt: new Date().toISOString(), data: db.dump() });
    res.writeHead(200, {
      'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SECURITY,
      'content-disposition': `attachment; filename="vyaparihelp-backup-${db.localToday()}.json"`,
    });
    res.end(body);
  },
  // Puts a backup file back. Photos themselves are files beside the database and are not in the backup.
  // At most BACKUP_MAX: reading and parsing one takes several times its size in memory, on a small machine.
  'PUT /api/backup': async (req) => {
    requireOwner(req);
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) throw new Problem(415, 'json_only');
    let backup;
    try { backup = JSON.parse((await readBody(req, BACKUP_MAX)).toString('utf8')); } catch (e) {
      if (e instanceof Problem && e.code === 'too_large') throw new Problem(413, 'backup_too_large', { mb: BACKUP_MAX / 1e6 });
      if (e instanceof Problem) throw e;
      throw new Problem(400, 'bad_json');
    }
    const data = backup?.data;
    if (!['VyapariHelp', 'TailorHelp'].includes(backup?.app) || !data || !Array.isArray(data.services) || !data.services.length || !Array.isArray(data.customers) || !Array.isArray(data.orders)) throw new Problem(400, 'not_a_backup');
    try { db.tx(() => db.load(data)); } catch { throw new Problem(400, 'not_a_backup'); }
    db.prunePhotoFiles();
    db.log('backup.restore', { savedAt: backup.savedAt ?? null });
    return state();
  },
  // A recording to words: the shop's customers and price list help the cloud spell what it hears
  'POST /api/transcriptions': (req, url) => hearAudio(req, url, () => [...db.listCustomers().map((c) => c.name), ...db.listServices().filter((s) => !s.hidden).map((s) => s.name_en)]),
};

// One recording to words, for the shop app and the sellers' page alike (hintsOf: names the cloud should know)
async function hearAudio(req, url, hintsOf = () => []) {
  const type = req.headers['content-type'] ?? '';
  if (!/^audio\//i.test(type)) throw new Problem(415, 'audio_only');
  const audio = await readBody(req, 15e6);
  const lang = url.searchParams.get('lang');
  // This computer's own Whisper, chosen in Settings: it writes it down, or the page is told to let the phone listen
  if (url.searchParams.get('engine') !== 'cloud') {
    try { return { text: await transcribe(audio, type, lang), engine: 'local' }; } catch (e) {
      throw Object.assign(new Problem(e.status ?? 502, e.code ?? 'local_speech_error', { fallback: 'browser', from: 'local', why: speechWhy(e) }), e.expose ? { message: e.message } : {});
    }
  }
  // The cloud speech service (Sarvam). When it fails, the same audio goes once to this computer's Whisper if
  // there is one (free: not counted against the day's paid limit), and the answer says which engine wrote it
  // down and why the cloud did not. With no Whisper, the page is told to let the phone's own speech listen.
  let why, cause, failed = null; // failed: the cloud's own error, whose status and words are kept
  if (!serviceAwake('stt')) [why, cause] = ['resting', cloudSpeechCause ?? 'sarvam_slow'];
  else if (!take()) [why, cause] = ['limit', 'speech_limit'];
  else {
    try {
      const hints = hintsOf();
      return { text: await transcribeSarvam(audio, type, lang, hints), engine: 'cloud' };
    } catch (e) {
      [why, cause, failed] = [speechWhy(e), e.code ?? 'sarvam_error', e.expose ? e : null];
      // A refused key will not mend itself in 2 minutes; a clip Sarvam could not read (a 4xx) says nothing about Sarvam,
      // and neither does a clip it heard no words in ('empty': only a stalled answer, which is 'slow', rests it)
      const restWhy = cause === 'sarvam_key' ? 'key' : cause === 'sarvam_error' && !(e.upstream >= 500) ? null : why;
      if (restService('stt', restWhy, `cloud speech: ${cause}`)) cloudSpeechCause = cause;
    }
  }
  if (localSpeechSet()) {
    try {
      return { text: await transcribe(audio, type, lang, { timeout: 30000 }), engine: 'local', fellFrom: 'cloud', why };
    } catch (e) { cause = `${cause}+${e.code ?? 'local_speech_error'}`; }
  }
  if (cause === 'speech_limit') throw new Problem(429, 'speech_limit', { fallback: 'browser', from: 'cloud', why });
  throw Object.assign(new Problem(failed?.status ?? 502, String(cause).split('+')[0], { fallback: 'browser', from: 'cloud', why, cause }), failed ? { message: failed.message } : {});
}

// ---------------------------------------------------------------- owners and sign-in
const COOKIE = 'th_session';
// A conversation with the assistant belongs to one signed-in browser in one shop.
const talkKey = (req) => (SINGLE ? 'single' : `${cookieOf(req)}|${db.currentShop().owner?.shopId ?? db.currentShop().owner?.shopName ?? ''}`);
const cookieOf = (req) => String(req.headers.cookie ?? '').split(';').map((c) => c.trim().split('='))
  .find(([k]) => k === COOKIE)?.[1] ?? '';
// HttpOnly: the page's own scripts cannot read it. SameSite=Lax: another site cannot send it with a POST.
const setCookie = (req, res, token, seconds) => res.setHeader('set-cookie',
  `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`);
// Who is calling (an internet address), for the sign-in and demo limits and the daily AI limits.
// On its own the server takes the socket's address and ignores forwarding headers, which anyone can send.
// Behind a host's proxy (TRUST_PROXY=1, set in render.yaml) every socket is the proxy's, so the caller is read
// from what the proxy says: True-Client-IP or CF-Connecting-IP when present (set by the edge in front of Render,
// which replaces whatever the caller sent), otherwise the left-most X-Forwarded-For entry. Render appends its own
// hops to X-Forwarded-For, so the right-most entries are Render's proxies, shared by every visitor (taking the
// last one made every visitor one caller); the left-most is the address the request came from. Which header
// was used is logged once, at the first request, with the address cut to its /24, so it can be checked on Render.
const TRUST_PROXY = /^(1|true|yes|on)$/i.test(String(process.env.TRUST_PROXY ?? '').trim());
const CLIENT_HEADERS = ['true-client-ip', 'cf-connecting-ip'];
let callerLogged = false;
const redact = (raw) => {
  const ip = String(raw ?? '').replace(/^::ffff:/i, '');
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return ip.replace(/\.\d+$/, '.0/24');
  return ip.includes(':') ? `${ip.split(':').slice(0, 3).join(':')}::/48` : ip ? '(not an address)' : '(none)';
};
function callerOf(req) {
  const socket = String(req.socket?.remoteAddress ?? '');
  if (!TRUST_PROXY) return socket;
  let from = 'socket', ip = socket;
  const named = CLIENT_HEADERS.find((h) => String(req.headers[h] ?? '').trim());
  if (named) [from, ip] = [named, String(req.headers[named]).split(',')[0].trim()];
  else {
    const left = String(req.headers['x-forwarded-for'] ?? '').split(',').map((x) => x.trim()).find(Boolean);
    if (left) [from, ip] = ['x-forwarded-for (left-most)', left];
  }
  if (!callerLogged) { callerLogged = true; console.log(`caller address: taken from ${from} (TRUST_PROXY on), first was ${redact(ip)}`); }
  return ip.slice(0, 64);
}

function signedOwner(req) {
  if (SINGLE) throw new Problem(400, 'single_shop');
  const owner = accounts.ownerFor(cookieOf(req));
  if (!owner) throw new Problem(401, 'signin_needed');
  return owner;
}
const shopList = (owner) => accounts.listShops(owner.id).map((s) => {
  const b = publicBusiness(businessOf(s.business));
  return { id: s.id, name: s.name, business: s.business, icon: b.icon, kind: b.name, current: s.id === owner.shopId };
});

// Reached without a shop being open: the list of businesses, signing up, in and out, and the owner's own shops.
// ---------------------------------------------------------------- supplies
// The shop this request is in, as the supplies marketplace knows it
const shopKey = () => (SINGLE ? 'single' : `shop:${db.currentShop().owner?.dir ?? ''}`);
// Demo and real are kept apart in the marketplace: a demo shop (opened with "Try a demo shop", no sign-up)
// orders only from the made-up demo sellers, whose PIN is public; a signed-up shop only from approved sellers
// who signed up themselves. SINGLE_SHOP=1 counts as a demo shop: it starts with the sample data, has no
// sign-in, and its orders carry no shop name or phone ('VyapariHelp shop', none), so nothing real can reach
// a demo seller from it, and a single-shop install has no real partner sellers to order from anyway.
const shopDemo = () => (SINGLE ? true : Boolean(db.currentShop().owner?.trial));
// The kind of shop, in every language, for "Supplies coming soon for Tailor shop"
const kindNames = () => ({ ...db.currentBusiness().name });
// A supply named in every language: the newer ones and the first four from the phrase dictionary
const supplyNames = (en) => Object.fromEntries(LANG_KEYS.map((l) => [l, l === 'en' ? en : tr(l, en)]));
function suppliesState() {
  const business = db.currentBusiness().key;
  const { sellers, items } = market.catalogFor(business, shopDemo());
  // the shop's own work in the last two weeks, for what is running low
  const since = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
  const sold = db.listOrders().filter((o) => o.createdOn >= since && o.status !== 'cancelled').flatMap((o) => o.items.map((i) => ({ key: i.key, qty: i.qty })));
  return {
    commissionPct: sellers[0]?.commissionPct ?? null,
    sellers: sellers.map(({ id, name, area }) => ({ id, name, area })),
    items: items.map((it) => ({ id: it.id, sellerId: it.sellerId, key: it.key, price: it.price, names: supplyNames(it.name) })),
    low: market.runningLow(business, shopKey(), sold, shopDemo()),
    orders: market.shopOrders(shopKey()).map(({ commission, shopPhone, ...o }) => ({ ...o, items: o.items.map((i) => ({ ...i, names: supplyNames(i.name) })) })),
    // No seller for this shop yet (a real shop whose kind has no approved real seller): "Supplies coming soon for …"
    comingSoon: !items.length, kind: kindNames(),
  };
}
// A demo shop's made-up supply history (market.sampleOrders), put in once its sample data is (db.seed notes it as due).
// Only a demo shop's, to the demo sellers: a real shop that began with sample data gets none, as its sellers are real.
function sampleSupplies() {
  if (db.getSetting('sample_supplies') !== 'due') return;
  if (!SINGLE && shopDemo()) market.sampleOrders({ shop: shopKey(), shopName: db.currentShop().owner?.shopName || 'VyapariHelp shop', business: db.currentBusiness().key });
  db.setSetting('sample_supplies', 'done');
}
// A shop's order to its partner seller, as the Supplies tab and the assistant both place it: priced from the seller's list
function placeSupplies({ lines, pay, said }) {
  const shop = db.currentShop().owner;
  return market.placeOrder({ shop: shopKey(), shopName: shop?.shopName || 'VyapariHelp shop', shopPhone: /^\d{10}$/.test(shop?.phone ?? '') ? shop.phone : '', business: db.currentBusiness().key,
    lines, pay, said: said ?? '', shopDemo: shopDemo() });
}
// What the assistant may do with supplies: what the Supplies tab does, through the same helpers, and nothing more
const SHOP_SUPPLIES = {
  state: () => suppliesState(),
  read: (text) => readSupplies(String(text ?? '').slice(0, 500)),
  place: (order) => placeSupplies(order),
  cancel: (id) => market.cancelByShop(shopKey(), id),
};
// The words shops say for supplies in Hinglish as it is typed (Wispr Flow, a phone keyboard) and spoken: "kaala dhaga",
// "sui", "astar", "chawal ki bori", "tel ka peepa", "dibba". By the supply's key, the same in every seller's list.
const SUPPLY_SAID = {
  thread_black: ['kala dhaga', 'kaala dhaga', 'kaala dhagaa', 'kala dhagaa', 'kali reel', 'kaali reel', 'काला धागा', 'काले धागे', 'black dhaga'],
  thread_white: ['safed dhaga', 'safed dhagaa', 'sufed dhaga', 'safed reel', 'सफेद धागा', 'सफ़ेद धागा', 'white dhaga'],
  hooks: ['hook', 'hooks', 'huk', 'blouse hook', 'हुक'],
  buttons: ['button', 'buttons', 'batan', 'batton', 'बटन'],
  zips: ['zip', 'zips', 'zipper', 'chain', 'जिप', 'ज़िप', 'चेन'],
  lining: ['astar', 'astar kapda', 'lining', 'अस्तर'],
  fall_roll: ['fall', 'saree fall', 'fall roll', 'फॉल'],
  needles: ['sui', 'suiyan', 'suiyaan', 'needle', 'needles', 'machine sui', 'सुई', 'सुइयां'],
  rice_bag: ['chawal', 'chaval', 'chaawal', 'chawal ki bori', 'bori chawal', 'चावल'],
  sugar_bag: ['chini', 'cheeni', 'shakkar', 'चीनी', 'शक्कर'],
  dal_bag: ['dal', 'daal', 'arhar dal', 'toor dal', 'दाल'],
  oil_tin: ['tel', 'tail', 'tel ka dabba', 'tel ka peepa', 'तेल'],
  atta_bag: ['atta', 'aata', 'gehun ka atta', 'आटा'],
  soap_box: ['sabun', 'saabun', 'साबुन'],
  engine_oil: ['engine oil', 'mobil', 'mobil oil'],
  brake_pads: ['brake pad', 'brake pads', 'break pad'],
  spark_plug: ['plug', 'spark plug'],
  tube: ['tube', 'tyre tube', 'tayar tube'],
  blades: ['blade', 'blades', 'patti', 'ब्लेड'],
  shaving_cream: ['cream', 'shaving cream'],
  shampoo: ['shampoo', 'शैम्पू'],
  towels: ['towel', 'towels', 'tauliya', 'तौलिया'],
};
// The sentence with the supplies' names taken out, where one of the shop's own items is said only inside a longer
// supply name ("blouse" in "blouse hooks", "fall" in "saree fall"). inside: such a name was said; own: a supply that
// is nothing the shop sells was named too ("black thread"). A supply said by just the shop's own word ("rice" at a
// kirana, "fall" alone at a tailor's) is left in: that is the shop's own item, and stays a sale.
function supplyNamesOut(text, ctx) {
  const key = db.currentBusiness().key;
  const seen = new Set();
  const items = [...market.catalogFor(key, shopDemo()).items, ...market.catalogFor(key, true).items].filter((it) => !seen.has(it.key) && seen.add(it.key));
  const toks = tokenize(text);
  const shop = ctx.services.map((s) => prepare(s.keywords ?? []));
  const drop = new Set();
  let inside = false, own = false;
  for (const s of supplyServices(items)) {
    for (const h of findKw(toks, prepare(s.keywords))) {
      const span = toks.slice(h.i, h.i + h.n);
      const shopHit = Math.max(0, ...shop.flatMap((kw) => findKw(span, kw).map((x) => x.n)));
      if (shopHit >= h.n) continue;
      if (shopHit > 0) inside = true; else own = true;
      for (let j = h.i; j < h.i + h.n; j++) drop.add(j);
    }
  }
  return { inside, own, rest: toks.filter((_, i) => !drop.has(i)).join(' ') };
}
// "2 reels black thread, one packet hooks": the supplies in a sentence, read by the counter's own rules
function readSupplies(text, items = market.catalogFor(db.currentBusiness().key, shopDemo()).items) {
  const services = supplyServices(items);
  // "order 2 reels ...": the asking words ("order", "mangao", "supplies") taken out first, so "order 2" is no order's number
  text = suppliesAsked(text) || text;
  return linesOf(text, services, parser.parse(text, { customers: [], services, tailors: [], today: db.localToday() }));
}
// The supplies as the counter's rules read them: each with every way it is said, in every language
function supplyServices(items) {
  // "one packet hooks": the last word of a name ("hooks", "needles") names the item too, when no other item's name ends in it
  const heads = items.map((it) => Object.values(supplyNames(it.name)).map((n) => baseName(n).toLowerCase().trim().split(/\s+/)).filter((w) => w.length > 1).map((w) => w.at(-1)));
  const shared = new Set(heads.flatMap((h, i) => h.filter((w) => heads.some((o, j) => j !== i && o.includes(w)))));
  return items.map((it, i) => {
    const names = Object.values(supplyNames(it.name));
    const said = [...new Set([...names.flatMap((n) => [baseName(n), n]), ...heads[i].filter((w) => !shared.has(w) && [...w].length >= 3), ...(SUPPLY_SAID[it.key] ?? [])].map((n) => n.toLowerCase().trim()).filter(Boolean))];
    return { id: it.id, key: it.key, kind: 'garment', price: it.price, name_en: it.name, keywords: said.sort((a, b) => b.split(' ').length - a.split(' ').length) };
  });
}
// The lines read from a sentence against the supplies
function linesOf(text, services, d) {
  // "10 kilo chawal" against "Rice (25 kg bag)": kilos or litres of something sold by the bag or the tin are not that many
  // bags, so such a line is left for the owner to fill rather than guessed
  const toks = tokenize(text);
  const weighed = toks.some((t, i) => i > 0 && isWeightWord(t) && (isNum(toks[i - 1]) || NUMBER_WORDS.has(toks[i - 1])));
  return (d.items ?? []).filter((i) => !weighed || ['kg', 'litre'].includes(unitOf(services.find((x) => x.id === i.serviceId)?.name_en ?? '')))
    .map((i) => ({ supplyId: i.serviceId, qty: Math.max(1, Math.round(Number(i.qty) || 1)) }));
}
// A partner seller's own sign-in, apart from the shops'
const SELLER_COOKIE = 'vh_seller';
const sellerCookie = (req) => String(req.headers.cookie ?? '').split(';').map((c) => c.trim().split('=')).find(([k]) => k === SELLER_COOKIE)?.[1] ?? '';
const setSellerCookie = (req, res, token, seconds) => res.setHeader('set-cookie',
  `${SELLER_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`);
const signedSeller = (req) => { const s = market.sellerFor(sellerCookie(req)); if (!s) throw new Problem(401, 'signin_needed'); return s; };
const sellerState = (s) => ({ seller: s, orders: market.sellerOrders(s.id), ledger: market.sellerLedger(s.id), demoPin: market.DEMO_SELLER_PIN === '1234' ? '1234' : null });
// A seller's own price list, each usual item named in every language (an item of their own, as they wrote it)
// ---- A seller's board by voice (seller-voice.js): each request is counted against that seller's (and that
// address's) day of paid speech, and a seller may send no more than SELLER_TURNS_PER_MINUTE sentences a minute
const asSeller = (req, fn) => { const s = signedSeller(req); return withCaller({ shop: `seller:${s.id}`, ip: callerOf(req) }, () => fn(s)); };
const sellerFeatures = () => ({ sarvam: sarvamSet() && roomLeft(), sarvamTTS: sarvamSet() && roomLeft() && !ttsResting(), localSpeech: localSpeechSet(), ai: localAiSet() });
const TURNS_PER_MINUTE = Number(process.env.SELLER_TURNS_PER_MINUTE) > 0 ? Number(process.env.SELLER_TURNS_PER_MINUTE) : 30;
const sellerTurns = new Map(); // key -> { n, until }
function oneTurn(key, most = TURNS_PER_MINUTE, ms = 60000) {
  const w = sellerTurns.get(key);
  if (w && w.until > Date.now() && w.n >= most) throw new Problem(429, 'too_fast', { seconds: Math.ceil((w.until - Date.now()) / 1000) });
  sellerTurns.set(key, w && w.until > Date.now() ? { n: w.n + 1, until: w.until } : { n: 1, until: Date.now() + ms });
  if (sellerTurns.size > 5000) for (const [k, v] of sellerTurns) if (v.until <= Date.now()) sellerTurns.delete(k);
}
// What the seller said, as one proposed action with a line to say back. Nothing changes here: the page does
// the change itself after the seller's yes, through the same routes a tap uses.
async function sellerUnderstand(s, body) {
  const lang = LANG_KEYS.includes(body?.lang) ? body.lang : 'en';
  const text = String(body?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 400);
  if (!text) throw new Problem(400, 'missing', { fields: ['text'] });
  const ctx = { lang, orders: market.sellerOrders(s.id), items: priceListOf(s).items, ledger: market.sellerLedger(s.id), itemName: (en, l) => supplyNames(en)[l] || en };
  let card = understandSeller(text, ctx);
  let by = 'rules', plain = null;
  // Not read by the rules (or said in a language they do not know): the AI may rewrite it as a plain English
  // command, which the same rules then read against the seller's own orders and price list
  if (card.kind === 'unknown' && localAiSet()) {
    const note = {};
    plain = await rephraseSeller(text, { commands: SELLER_COMMANDS, shops: [...new Set(ctx.orders.map((o) => o.shopName))], items: ctx.items.map((it) => baseName(it.names.en)) }, note);
    const again = plain ? understandSeller(plain, ctx) : null;
    if (again && again.kind !== 'unknown') { card = again; by = note.by ?? 'ai'; }
  }
  return { ...card, heard: text, lang, by, ...(by !== 'rules' ? { rewrote: plain } : {}) };
}

const priceListOf = (s, items = market.priceList(s.id)) => ({
  businesses: s.businesses,
  items: items.map(({ id, key, name, price, business, own, active }) => ({ id, key, price, business, own, on: active, names: own ? { en: name } : supplyNames(name) })),
});

// ---------------------------------------------------------------- VyapariHelp's own dashboard
// How the business is doing: shops signed up, the work going through them, and the supplies marketplace
// with the commission it earns. Who may open it is settled in admin.js: a signed-in session (ADMIN_PIN, 8 or
// more characters), or with no usable ADMIN_PIN, only the server's own computer.
const ADMIN_COOKIE = 'vh_admin';
const adminCookie = (req) => String(req.headers.cookie ?? '').split(';').map((c) => c.trim().split('=')).find(([k]) => k === ADMIN_COOKIE)?.[1] ?? '';
// HttpOnly: no script on the page can read it. SameSite=Strict: never sent with a request another site starts,
// not even a link followed from it. Path=/api/admin: only the dashboard's own requests carry it.
const setAdminCookie = (req, res, token, seconds) => res.setHeader('set-cookie',
  `${ADMIN_COOKIE}=${token}; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=${seconds}${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`);
// Who is at the dashboard (for the record of who approved a seller), or why nobody may be
function adminWho(req) {
  const s = admin.sessionOf(adminCookie(req));
  if (s) return { by: `admin (session ${s.id})`, session: s };
  if (admin.MODE !== 'on') {
    if (admin.isLocal(req)) return { by: 'admin (this computer)', local: true };
    throw new Problem(403, admin.MODE === 'weak' ? 'admin_pin_weak' : 'admin_pin_not_set');
  }
  throw new Problem(401, 'admin_signin_needed');
}
// A change made from the dashboard: only from its own page (never one another site, even a sister
// subdomain, starts), and only as JSON
function adminWrite(req) {
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') throw new Problem(403, 'cross_site');
  if ((req.method === 'POST' || req.method === 'PATCH') && !/^application\/json\b/i.test(req.headers['content-type'] ?? '')) throw new Problem(415, 'json_only');
}
function adminStats() {
  const weekAgo = Date.now() - 7 * 864e5;
  const since = new Date(weekAgo).toISOString().slice(0, 10);
  const rows = SINGLE ? [{ id: 0, name: 'This shop', business: 'tailor', trial: 0, dir: null }] : accounts.allShops();
  const tally = () => ({ shops: 0, orders: 0, ordersWeek: 0, collected: 0, collectedWeek: 0, customers: 0 });
  const real = tally(); const demo = tally();
  const byBusiness = new Map();
  for (const r of rows) {
    const t = r.trial ? demo : real;
    t.shops++;
    if (!r.trial) byBusiness.set(r.business, (byBusiness.get(r.business) ?? 0) + 1);
    const count = () => {
      const orders = db.listOrders();
      t.orders += orders.length;
      t.ordersWeek += orders.filter((o) => o.createdOn >= since).length;
      t.collected += db.paymentsBetween('0000-01-01', '9999-12-31').reduce((n, p) => n + p.amount, 0);
      t.collectedWeek += db.paymentsBetween(since, '9999-12-31').reduce((n, p) => n + p.amount, 0);
      t.customers += db.listCustomers().length;
    };
    try {
      if (SINGLE) count();
      else db.inShop(db.shopOf({ id: r.ownerId, dir: r.dir, business: r.business, demo: Boolean(r.demo), shopName: r.name, phone: r.phone, trial: Boolean(r.trial) }), count);
    } catch { /* a shop that cannot be opened is left out of the counts */ }
  }
  const newThisWeek = SINGLE ? 0 : rows.filter((r) => !r.trial && Date.parse(`${String(r.createdAt).replace(' ', 'T')}Z`) >= weekAgo).length;
  return {
    at: Date.now(), single: SINGLE, commissionPct: COMMISSION_PCT,
    shops: { real: real.shops, demo: demo.shops, newThisWeek,
      byBusiness: [...byBusiness].map(([key, n]) => ({ key, name: businessOf(key).name.en, n })).sort((a, b) => b.n - a.n) },
    real, demo, market: market.marketStats(),
  };
}

const open = {
  // Counts of what the counter did today across the server, for /under-the-hood: nothing about any one shop
  'GET /api/under-the-hood': () => underTheHood(),
  // ---- VyapariHelp's dashboard: sign in with ADMIN_PIN, see whether signed in, sign out
  'GET /api/admin/session': (req) => {
    let who = null;
    try { who = adminWho(req); } catch { /* not signed in */ }
    return { signedIn: Boolean(who), local: Boolean(who?.local), remote: admin.MODE === 'on',
      reason: admin.MODE === 'on' ? null : admin.MODE === 'weak' ? 'admin_pin_weak' : 'admin_pin_not_set', expiresAt: who?.session?.expires ?? null };
  },
  'POST /api/admin/session': async (req, url, res) => {
    adminWrite(req);
    const body = await json(req);
    const { token, session } = admin.signIn(body?.pin, callerOf(req));
    setAdminCookie(req, res, token, admin.SESSION_SECONDS);
    return { signedIn: true, local: false, remote: true, expiresAt: session.expires };
  },
  'DELETE /api/admin/session': async (req, url, res) => {
    adminWrite(req);
    await json(req);
    const s = admin.sessionOf(adminCookie(req));
    if (s) console.log(`[admin] ${new Date().toISOString()} signed out (session ${s.id})`);
    admin.endSession(adminCookie(req));
    setAdminCookie(req, res, '', 0);
    return { signedIn: false };
  },
  'GET /api/admin/stats': (req) => { adminWho(req); return adminStats(); },
  // New partner sellers wait here until VyapariHelp approves (or rejects) them; only approved ones reach shops
  'GET /api/admin/sellers': (req, url) => {
    adminWho(req);
    return { sellers: market.sellersByStatus(url.searchParams.get('status') || 'pending'), counts: market.sellerCounts() };
  },
  'PATCH /api/admin/sellers/:id': async (req) => {
    const who = adminWho(req);
    adminWrite(req);
    const body = await json(req);
    const seller = market.setSellerStatus(req.params.id, body?.status, who.by);
    console.log(`[admin] ${new Date().toISOString()} seller ${seller.id} ${seller.status} by ${who.by} from ${callerOf(req) || 'unknown'}`);
    return { seller, counts: market.sellerCounts() };
  },
  // ---- A new partner seller signs up: pending until approved, signed in at once to set their price list
  'POST /api/suppliers': async (req, url, res) => {
    const body = await json(req);
    const { seller, token } = market.sellerSignUp(body, callerOf(req));
    setSellerCookie(req, res, token, 30 * 86400);
    return { ...sellerState(seller), priceList: priceListOf(seller) };
  },
  'GET /api/supplier/price-list': (req) => priceListOf(signedSeller(req)),
  'PUT /api/supplier/price-list': async (req) => {
    const s = signedSeller(req);
    const body = await json(req);
    return priceListOf(s, market.setPriceList(s, body?.items));
  },
  // ---- Partner sellers: sign in, see the orders sent to them, move them along, and what they owe in commission
  'POST /api/supplier/session': async (req, url, res) => {
    const body = await json(req);
    const { seller, token } = market.sellerSignIn({ phone: body?.phone, pin: body?.pin }, callerOf(req));
    setSellerCookie(req, res, token, 30 * 86400);
    return { ...sellerState(seller), features: withCaller({ shop: `seller:${seller.id}`, ip: callerOf(req) }, sellerFeatures) };
  },
  // The made-up demo sellers, listed on the sellers' page only while their PIN is still the demo one
  'GET /api/supplier/demo-accounts': () => ({ pin: market.DEMO_SELLER_PIN === '1234' ? '1234' : null, commissionPct: COMMISSION_PCT,
    sellers: market.DEMO_SELLER_PIN === '1234' ? SELLERS.map((s) => ({ name: s.name, business: s.business, area: s.area, phone: s.phone })) : [] }),
  'GET /api/supplier': (req) => asSeller(req, (s) => ({ ...sellerState(s), features: sellerFeatures() })),
  // The board by voice: a sentence in, a proposed action (with the line to say back) out; and the seller's own
  // speech both ways, with the same fallback as the shop app (cloud, this computer's Whisper, the phone's own)
  'POST /api/supplier/understand': async (req) => asSeller(req, async (s) => { oneTurn(`u|${s.id}|${callerOf(req)}`); return sellerUnderstand(s, await json(req)); }),
  'POST /api/supplier/transcriptions': async (req, url) => asSeller(req, (s) => { oneTurn(`t|${s.id}|${callerOf(req)}`); return hearAudio(req, url, () => [
    ...new Set(market.sellerOrders(s.id).map((o) => o.shopName)), ...market.priceList(s.id).map((it) => baseName(it.name))].slice(0, 80)); }),
  'POST /api/supplier/speech': async (req) => asSeller(req, async () => voiceOf(await json(req))),
  // Signing up by voice: one sentence read into the form's fields (never the PIN), limited per caller.
  // Nothing is made here: the form is still checked and sent as typed.
  'POST /api/suppliers/understand': async (req) => {
    oneTurn(`s|${callerOf(req)}`, 20, 10 * 60000);
    const body = await json(req);
    const text = String(body?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 400);
    if (!text) throw new Problem(400, 'missing', { fields: ['text'] });
    return { fields: readSignup(text) };
  },
  'PATCH /api/supplier/orders/:id': async (req) => { const s = signedSeller(req); const body = await json(req); market.sellerMove(s.id, req.params.id, body?.status); return sellerState(s); },
  'DELETE /api/supplier/session': async (req, url, res) => { await json(req); market.sellerSignOut(sellerCookie(req)); setSellerCookie(req, res, '', 0); return { ok: true }; },
  'GET /api/businesses': () => ({ businesses: BUSINESSES.map(publicBusiness), single: SINGLE }),
  'GET /api/me': (req) => {
    const owner = SINGLE ? null : accounts.ownerFor(cookieOf(req));
    return {
      single: SINGLE, signedIn: SINGLE || Boolean(owner), phone: owner?.phone ?? null,
      shop: owner ? { name: owner.shopName, business: owner.business, demo: Boolean(owner.trial) } : null, shops: owner ? shopList(owner) : [],
    };
  },
  // The businesses under the signed-in owner's mobile number: list them, add one, open another.
  'GET /api/shops': (req) => ({ shops: shopList(signedOwner(req)) }),
  'POST /api/shops': async (req) => {
    signedOwner(req);
    const body = await json(req);
    const owner = accounts.addShop(cookieOf(req), { shopName: body.shopName, business: body.business, demo: body.demo === true });
    db.shopOf(owner); // its own database, with its price list, is made now
    return { ok: true, shop: { id: owner.shopId, name: owner.shopName, business: owner.business }, shops: shopList(owner) };
  },
  'PUT /api/me/shop': async (req) => {
    signedOwner(req);
    const body = await json(req);
    const owner = accounts.switchShop(cookieOf(req), body.id);
    return { ok: true, shop: { id: owner.shopId, name: owner.shopName, business: owner.business }, shops: shopList(owner) };
  },
  'POST /api/accounts': async (req, url, res) => {
    if (SINGLE) throw new Problem(400, 'single_shop');
    const body = await json(req);
    const { owner, token } = accounts.signUp({ phone: body.phone, pin: body.pin, shopName: body.shopName, business: body.business, demo: body.demo === true }, callerOf(req));
    db.shopOf(owner); // the shop's own database, with its price list, is made now
    setCookie(req, res, token, accounts.SESSION_SECONDS);
    return { ok: true, shop: { name: owner.shopName, business: owner.business } };
  },
  'POST /api/demo-shops': async (req, url, res) => {
    if (SINGLE) throw new Problem(400, 'single_shop');
    const body = await json(req);
    const { owner, token } = accounts.demoSignUp({ business: body?.business, shopName: body?.shopName }, callerOf(req));
    const made = db.shopOf(owner); // its own database, filled with the sample customers and orders, made now
    db.inShop(made, sampleSupplies); // and its supply orders to the demo sellers
    setCookie(req, res, token, accounts.SESSION_SECONDS);
    return { ok: true, shop: { name: owner.shopName, business: owner.business, demo: true } };
  },
  'POST /api/session': async (req, url, res) => {
    if (SINGLE) throw new Problem(400, 'single_shop');
    const body = await json(req);
    const { owner, token } = accounts.signIn({ phone: body.phone, pin: body.pin }, callerOf(req));
    setCookie(req, res, token, accounts.SESSION_SECONDS);
    return { ok: true, shop: { name: owner.shopName, business: owner.business } };
  },
  'PUT /api/me/pin': async (req) => {
    signedOwner(req);
    const body = await json(req);
    return accounts.changePin(cookieOf(req), { current: body?.current, next: body?.next }, callerOf(req));
  },
  'DELETE /api/session': async (req, url, res) => {
    await json(req);
    accounts.signOut(cookieOf(req));
    setCookie(req, res, '', 0);
    return { ok: true };
  },
};
// A route is found by its method and path; a path may carry an order's number (/api/orders/12/history),
// handed to the route as req.params.id
function findRoute(table, method, pathname) {
  const exact = table[`${method} ${pathname}`];
  if (exact) return exact;
  for (const [k, fn] of Object.entries(table)) {
    if (!k.includes('/:id')) continue;
    const [m, p] = k.split(' ');
    if (m !== method) continue;
    const hit = new RegExp(`^${p.replace('/:id', '/(\\d{1,9})')}$`).exec(pathname);
    if (hit) return (req, ...rest) => { req.params = { id: Number(hit[1]) }; return fn(req, ...rest); };
  }
  return null;
}
const redirect = (res, to, status = 302) => { res.writeHead(status, { location: to, 'cache-control': 'no-store', ...SECURITY }); res.end(); };

const server = http.createServer(async (req, res) => {
  res.acceptEncoding = req.headers['accept-encoding']; // what the replies may be packed with (see send)
  // Behind https (Render and the like), browsers are told to use only https from then on
  if (req.headers['x-forwarded-proto'] === 'https') res.setHeader('strict-transport-security', 'max-age=31536000');
  try {
    const url = new URL(req.url, 'http://x');
    const key = `${req.method} ${url.pathname}`;
    // Another website open in the same browser must not be able to change the shop's data.
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers['sec-fetch-site'] === 'cross-site') throw new Problem(403, 'cross_site');
    const openRoute = findRoute(open, req.method, url.pathname);
    if (openRoute) return send(res, 200, await openRoute(req, url, res));
    if (key === 'GET /api/health') return send(res, 200, routes[key]());
    // Public share pages: receipt and tracking, reached by a token with no sign-in needed.
    const shareMatch = req.method === 'GET' && /^\/(receipt|track)\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
    if (shareMatch) return serveSharePage(res, shareMatch[1], shareMatch[2]);
    const owner = SINGLE ? null : accounts.ownerFor(cookieOf(req));
    const signedIn = SINGLE || Boolean(owner);
    const p = url.pathname;
    if (req.method === 'GET') {
      if (MOVED[p]) return redirect(res, MOVED[p] + url.search, 301);
      if (p === '/welcome.html') {
        const add = url.searchParams.get('add');
        url.searchParams.delete('add');
        return redirect(res, (signedIn && !SINGLE ? '/businesses' : add ? '/businesses' : '/') + (url.search === '?' ? '' : url.search), 301);
      }
      if (PAGE_FILES[p]) return await serveStatic(req, res, PAGE_FILES[p]);
      if (p === '/signin' || p === '/signup') {
        if (SINGLE || (owner && p === '/signin')) return redirect(res, '/');
        // Signing up when signed in already is adding a business under the same number (a demo shop still signs up)
        if (owner && !owner.trial && p === '/signup') return redirect(res, `/businesses${url.search}`);
        return await serveStatic(req, res, '/welcome.html', 'home');
      }
      // Every kind of business: a visitor opens a shop for theirs (or its demo); an owner adds another
      if (p === '/businesses') return SINGLE ? redirect(res, '/') : await serveStatic(req, res, '/welcome.html', 'businesses');
      if (p === '/') return await serveStatic(req, res, signedIn ? '/index.html' : '/welcome.html');
      if (APP_TABS.includes(p.slice(1))) return signedIn ? await serveStatic(req, res, '/index.html') : redirect(res, '/');
    }
    if (!SINGLE && !owner) {
      // Nobody is signed in: the shop's data and photos are closed; the front door is at /.
      if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/photos/')) throw new Problem(401, 'signin_needed');
      return await serveStatic(req, res);
    }
    const work = async () => {
      const route = findRoute(routes, req.method, url.pathname);
      if (!route) return url.pathname.startsWith('/api/') ? send(res, 404, { error: 'not_found' }) : serveStatic(req, res);
      const out = await route(req, url, res);
      if (!res.headersSent) send(res, 200, out); // a download writes its own answer
      return undefined;
    };
    // Everything from here on happens inside this owner's shop, and can reach no other.
    // ...and is counted against that shop's (and that address's) daily limit for the paid services
    const who = { shop: SINGLE ? 'single' : owner.dir ?? String(owner.id), ip: callerOf(req) };
    await withCaller(who, () => (SINGLE ? work() : db.inShop(db.shopOf(owner), work)));
  } catch (e) {
    // Only our own errors are shown as they are; anything else is logged and reported plainly.
    const known = e instanceof Problem || e.expose === true;
    if (!known) console.error(e);
    if (res.headersSent) return res.end();
    send(res, known ? e.status : 500, { error: known ? e.code : 'server_error', message: known ? e.message : undefined, ...(known ? e.extra : {}) });
  }
});

// OWNER_PIN (4 to 6 digits) sets the owner PIN at start when none is set yet, so on a public demo
// link the first visitor cannot pick a PIN and lock everyone else out of prices, edits and reset.
const startPin = String(process.env.OWNER_PIN ?? '').trim();
if (SINGLE) {
  db.listServices(); // opens the shop now, so a problem with its file shows at start and not at the first visit
  if (/^\d{4,6}$/.test(startPin) && !db.getSetting('owner_pin')) db.setSetting('owner_pin', hashPin(startPin));
  else if (startPin && !/^\d{4,6}$/.test(startPin)) console.warn('OWNER_PIN must be 4 to 6 digits; ignored.');
}

// Supply orders from before demo and real were kept apart: each marked with its shop's kind, and any still
// open across the two called off (market.settleOrders). Before the sweep, so a demo shop about to go still counts as one.
try {
  const demoDirs = new Set(accounts.allShops().filter((r) => r.trial === 1).map((r) => `shop:${r.dir}`));
  const settled = market.settleOrders((key) => key === 'single' || demoDirs.has(key));
  if (settled.cancelled) console.log(`supplies: ${settled.cancelled} open order(s) between a demo and a real side called off`);
  // A folder number named by any supply order is never handed to a new shop, and a removed demo shop's orders
  // (left from before they were removed with it) go, so a shop that got its number cannot see them
  accounts.reserveDirs(market.shopKeys());
  const gone = market.forgetGoneDemoOrders((key) => key === 'single' || demoDirs.has(key));
  if (gone) console.log(`supplies: ${gone} order(s) of demo shops no longer here removed`);
} catch (e) { console.error('supplies settle:', e.message); }

// Demo shops nobody has used for a day are removed, at start and every hour (never one in use)
if (!SINGLE) {
  // its folder, its share links (in staleDemos) and its supply orders all go: nothing keyed by it is left behind
  const sweep = () => {
    try {
      for (const dir of accounts.staleDemos()) { market.forgetShop(`shop:${dir}`); db.removeShopFolder(dir); }
    } catch (e) { console.error('demo sweep:', e.message); }
  };
  sweep();
  setInterval(sweep, 60 * 60 * 1000).unref();
}

// Render's proxy keeps connections to the app open and reuses them; Node's own 5 s keep-alive would close them
// under it, and a request sent on a closing connection fails (a 502). The proxy must give up first.
server.keepAliveTimeout = 120000;
server.headersTimeout = 125000;
server.listen(PORT, () => {
  console.log(`VyapariHelp is running on http://localhost:${PORT}`);
  console.log(`  shops:                  ${SINGLE ? 'one shop, no sign-in (SINGLE_SHOP=1)' : 'each owner signs in to a shop of their own'}`);
  console.log(`  local speech (Whisper): ${localSpeechSet() ? 'on' : 'not set, the browser does speech'}`);
  const counterAi = aiProvider();
  console.log(`  counter AI:             ${counterAi ? `on (${counterAi.kind}: ${counterAi.model})` : 'not set, rules only'}`);
  const refiner = getAiRefinerConfig();
  console.log(`  Sarvam speech (cloud):  ${sarvamSet() ? `on (${process.env.SARVAM_MODEL || 'saaras:v4'})` : 'not set'}`);
  console.log(`  AI speech refiner:      ${refiner ? `on (${refiner.kind}: ${refiner.model})` : 'not set, built-in rules'}`);
});
