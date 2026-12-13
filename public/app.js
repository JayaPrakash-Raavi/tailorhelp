// VyapariHelp in the browser: listen, show the draft, save on "save" or a tap, answer out loud.
import { LANGS, LANG_KEYS, langOfScript, EXAMPLES, VOICE, t as translate, tShort, setOverrides } from './i18n.js';
import { supplyIcon } from './supply-icons.js';
import { unitOf, stepOf, partly, maxQty, cleanQty, round3, lineTotal, lineLabel, lineSaid, qtyText, unitWord } from './units.js';
import { plainAnswer, stopSaid } from './answers.js';
import { bizIcon } from './biz-icons.js';
import { browserVoices, bestVoice, voiceSpans, sendWhenDictated as sendDictated } from './voice.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const remember = (k, v) => {
  try {
    if (v === undefined) return localStorage.getItem(k);
    localStorage.setItem(k, v);
  } catch { /* private window: settings just aren't remembered */ }
  return null;
};

// With nothing remembered, start in the phone's or browser's own language when it is one of ours.
const browserLang = () => {
  const l = String(navigator.language ?? '').slice(0, 2).toLowerCase();
  return LANGS[l] ? l : 'en';
};

const S = {
  lang: LANGS[remember('lang')] ? remember('lang') : browserLang(),
  mode: ['local', 'sarvam'].includes(remember('mode')) ? remember('mode') : 'browser',
  anyLang: remember('anyLang') !== '0', // "Any language": let Sarvam hear any of them (true), or lock it to the chosen one (false)
  groupOrders: remember('groupOrders') === '1', // Orders: a folder for each customer (on), or one list by date (off)
  openFolders: new Set(), // which customer folders are open, kept while the page re-renders
  tab: 'home',
  // The owner's own choice of light or dark; with none made, the phone's own dark setting is followed
  theme: ['light', 'dark'].includes(remember('theme')) ? remember('theme') : (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
  textSize: remember('textSize') === 'large' ? 'large' : 'normal',
  pin: null, // the owner PIN, kept in memory only, until pinUntil
  pinUntil: 0,
  notifySent: new Set(), // orders whose ready message was sent from the "tell customers" list
  installPrompt: null,
  orderFilter: 'all',
  tailorFilter: '',
  orderQuery: '',
  customerFilter: 'all',
  customerQuery: '',
  sheet: null, // { kind: 'order' | 'customer' | 'payments' | 'notify', id, owed? }
  data: null,
  draft: null,
  rec: null,
  listening: false,
  busy: false, // a sentence is being understood
  saving: false, // a save is on its way to the server
};

const t = (key, params) => translate(S.lang, key, params);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = (n) => Number(n || 0).toLocaleString('en-IN');
const money = (n) => `₹${num(n)}`;
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const fmtDate = (iso) => (iso
  ? new Intl.DateTimeFormat(LANGS[S.lang].locale, { weekday: S.lang === 'hi' ? 'long' : 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`))
  : '—');
const longToday = () => new Intl.DateTimeFormat(LANGS[S.lang].locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
const serviceName = (s) => (s ? s[`name_${S.lang}`] || s.name_en : '');
// The garment itself ("Pant", "ప్యాంటు") where measurements are meant, not the stitching job ("Pant stitching").
const STITCH_WORD = { en: /\s*\bstitching\b/i, te: /\s*కుట్టు/u, hi: /\s*सिलाई/u, ta: /\s*தையல்/u, kn: /\s*ಹೊಲಿಗೆ/u , bn: /\s*সেলাই/u, mr: /\s*शिलाई/u, gu: /\s*સિલાઈ/u, ml: /\s*തയ്യൽ/u, pa: /\s*ਸਿਲਾਈ/u, or: /\s*ସିଲେଇ/u };
const garmentName = (s) => { const full = serviceName(s); const short = full.replace(STITCH_WORD[S.lang] ?? STITCH_WORD.en, '').trim(); return short || full; };
const serviceById = (id) => S.data.services.find((s) => s.id === Number(id));
const serviceByKey = (key) => S.data.services.find((s) => s.key === key);
// What is on the price list now. Items the owner took off stay known, for the old orders that have them.
const liveServices = () => S.data.services.filter((s) => !s.hidden);
const customerById = (id) => S.data.customers.find((c) => c.id === Number(id));
const orderById = (id) => S.data.orders.find((o) => o.id === Number(id));

// How much of something: rice by the kilo can be a quarter (0.25), soap is counted whole. One line of
// an order as it is written ("2× Soap", "250 g Sugar", "4.762 litre Petrol") and as it is said.
const unitOfItem = (id) => unitOf(serviceById(id)?.name_en);
const lineOf = (i) => { const s = serviceById(i.serviceId); return lineLabel(i.qty, serviceName(s), s?.name_en ?? '', S.lang); };
const lineWords = (i) => { const s = serviceById(i.serviceId); return lineSaid(i.qty, serviceName(s), s?.name_en ?? '', S.lang); };
const lineQty = (i) => { const s = serviceById(i.serviceId); const u = unitOf(s?.name_en); return u ? qtyText(i.qty, u, unitWord(serviceName(s)), S.lang) : String(i.qty); };
// What was typed in a quantity box, as an amount the item can be sold in
function qtyFor(value, serviceId) {
  const unit = unitOfItem(serviceId);
  const n = Number(value);
  if (Number.isFinite(cleanQty(n, unit))) return cleanQty(n, unit);
  const step = stepOf(unit);
  const near = Number.isFinite(n) && n > 0 ? round3(Math.min(maxQty(unit), Math.max(step, Math.round(n / step) * step))) : 1;
  return Number.isFinite(cleanQty(near, unit)) ? near : 1;
}
// One tap for the amounts asked for most
const QUICK_QTY = { kg: [0.25, 0.5, 1, 2], litre: [0.25, 0.5, 1, 2], metre: [0.5, 1, 2], dozen: [0.5, 1, 2], plate: [0.5, 1, 2], moora: [0.5, 1, 2] };
const QUICK_MONEY = [100, 200, 500, 1000]; // rupees, where things are asked for by money (fuel)

// What this kind of shop notes on an order besides the items: a mechanic the bike's number, a tiffin
// centre "parcel", a xerox shop "both sides". The server sends the list (S.data.business.details);
// on an order they are rows of its sheet that carry a key.
const detailDefs = () => S.data?.business?.details ?? [];
const detailDef = (key) => detailDefs().find((x) => x.key === key);
const inLang = (label) => label?.[S.lang] ?? label?.en ?? '';
const optionsOf = (def) => def.options ?? [{ key: 'on', label: def.label }];
const sameWords = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
// The option a ticked row stands for: its label, in whichever of the five languages it was saved
const optionOf = (def, row) => (row ? optionsOf(def).find((o) => Object.values(o.label).some((l) => sameWords(l, row.label))) : undefined);
const detailRow = (d, key) => (d.sheet ?? []).find((f) => f.key === key);
const isDetail = (f) => Boolean(f?.key && detailDef(f.key));
// A row as it is shown now: a shop's own details read in the language on screen
function shownRow(f) {
  const def = isDetail(f) ? detailDef(f.key) : null;
  if (!def) return f;
  return { ...f, label: (def.kind === 'text' ? inLang(def.label) : inLang(optionOf(def, f)?.label)) || f.label };
}
// value: the words for something written, an option's key for something ticked, '' to take it off
function setDetail(d, key, value) {
  const def = detailDef(key);
  if (!def) return;
  const rest = (d.sheet ?? []).filter((f) => f.key !== key);
  let row = null;
  if (def.kind === 'text') {
    const v = String(value ?? '').trim().slice(0, 80);
    if (v) row = { key, category: '', label: inLang(def.label), value: v, unit: '' };
  } else {
    const o = optionsOf(def).find((x) => x.key === value);
    if (o) row = { key, category: '', label: inLang(o.label), value: '', unit: '', isNote: true };
  }
  const order = detailDefs().map((x) => x.key);
  const mine = [...rest.filter(isDetail), ...(row ? [row] : [])].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  d.sheet = [...mine, ...rest.filter((f) => !isDetail(f))];
}
// said: for the voice, where a vehicle number goes letter by letter and a lock code is never spoken.
// secrets false: for anything that leaves the shop (the bill, a message to the customer).
const detailsOf = (sheet, { said = false, secrets = true } = {}) => (sheet ?? []).filter((f) => isDetail(f) && !((said || !secrets) && detailDef(f.key).secret));
function detailWords(f, said = false) {
  const r = shownRow(f);
  if (r.isNote || !r.value) return r.label;
  return `${r.label} ${said && f.key === 'vehicle' ? [...r.value.replace(/\s+/g, '')].join(' ') : r.value}`;
}
const detailsText = (sheet, opts = {}) => detailsOf(sheet, opts).map((f) => detailWords(f, opts.said)).join(', ');
const detailLines = (sheet) => detailsOf(sheet, { secrets: false }).map((f) => { const r = shownRow(f); return r.isNote || !r.value ? r.label : `${r.label}: ${r.value}`; });
// On a list: the bike or the phone an order is for
const orderTag = (o) => (o.sheet ?? []).filter((f) => ['vehicle', 'model', 'device'].includes(f.key) && f.value).map((f) => f.value).join(' · ');
const squash = (s) => String(s ?? '').toLowerCase().replace(/[\s-]+/g, '');
// Searching orders also looks in their details, so "1234" or "ap09" finds the bike
const detailsMatch = (o, q) => Boolean(squash(q)) && (o.sheet ?? []).some((f) => isDetail(f) && !detailDef(f.key).secret && squash(`${f.label} ${f.value}`).includes(squash(q)));
const isOpen = (o) => !['delivered', 'cancelled'].includes(o.status);
// Money still to come in: an order handed over unpaid still owes it.
const owes = (o) => o.status !== 'cancelled' && o.balance > 0;
const isLate = (o) => isOpen(o) && o.status !== 'ready' && o.dueDate && o.dueDate < todayISO();
const owedBy = (customerId) => S.data.orders.filter((o) => o.customerId === customerId && owes(o)).reduce((s, o) => s + o.balance, 0);
const phone10 = (p) => String(p ?? '').replace(/\D/g, '').slice(-10);
const fmtPhone = (p) => { const d = phone10(p); return d.length === 10 ? `${d.slice(0, 5)} ${d.slice(5)}` : String(p ?? ''); };
const waLink = (p, text) => (phone10(p) ? `https://wa.me/91${encodeURIComponent(phone10(p))}?text=${encodeURIComponent(text)}` : `https://wa.me/?text=${encodeURIComponent(text)}`);
// The message a customer receives with their links: who it is from, which order, and what each link shows
const shareText = (o, r) => {
  const shop = S.data?.shop?.name;
  const p = { name: o.customer, id: `#${o.id}`, shop };
  return [shop ? t('shareMsg', p) : t('shareMsgNoShop', p),
    t('shareBillLine', { url: `${location.origin}${r.receiptUrl}` }),
    t('shareTrackLine', { url: `${location.origin}${r.trackUrl}` })].join('\n');
};
const todaysPayments = () => (S.data.payments ?? []).filter((p) => p.paidOn === todayISO());
const MEASURE_FIELDS = ['chest', 'waist', 'length', 'shoulder', 'sleeve', 'neck', 'hip', 'thigh', 'knee', 'bottom'];
// The boxes a measurement card shows: the chosen garment's own fields, in its order, then any other
// value already said. A garment that names no fields shows them all.
function measureFieldsFor(d) {
  const garment = serviceByKey(d.garment ?? liveServices().find((s) => s.kind === 'garment')?.key);
  const own = garment?.fields?.length ? garment.fields.filter((f) => MEASURE_FIELDS.includes(f)) : MEASURE_FIELDS;
  const said = MEASURE_FIELDS.filter((f) => d.values?.[f] !== undefined && d.values[f] !== null && d.values[f] !== '' && !own.includes(f));
  return [...own, ...said];
}
const STAGES = ['received', 'cutting', 'stitching', 'ready', 'delivered'];
// A shop that sells over the counter has no workshop: its sale is taken, ready, or handed over
const stagesFor = (current) => (S.data?.business?.flow === 'sale' ? STAGES.filter((s) => !['cutting', 'stitching'].includes(s) || s === current) : STAGES);
const SAVABLE = ['new_order', 'edit_order', 'measurement', 'payment', 'status', 'assign_tailor', 'add_service', 'set_price', 'undo_order', 'undo_payment', 'remove_service', 'restore_service', 'rename_service'];
const HAS_ITEMS = ['new_order', 'edit_order'];

// "save" / "సేవ్" / "रद्द" said on its own while a draft is open. Anything longer is a new sentence.
function voiceCommand(text) {
  const n = text.toLowerCase().replace(/[.,!?।|"'“”‘’]/g, ' ').replace(/\s+/g, ' ').trim();
  if (VOICE.readback.includes(n)) return 'readback';
  if (VOICE.save.includes(n)) return 'save';
  if (VOICE.cancel.includes(n)) return 'cancel';
  // "yes yes", "అవును అవును": the same answer said twice is still that answer
  const words = n.split(' ');
  if (words.length === 2 && words[0] === words[1]) return VOICE.save.includes(words[0]) ? 'save' : VOICE.cancel.includes(words[0]) ? 'cancel' : null;
  // A yes or a no in the person's own words ("yes, save it", "go ahead and save the order", "ऑर्डर सेव
  // कर दीजिए"), with nothing else said: never a change to the card, and never a customer's name
  return { yes: 'save', no: 'cancel' }[plainAnswer(text)] ?? null;
}

// ---------------------------------------------------------------- icons
// Line icons on a 24-unit grid, after Lucide (ISC licence). Inline, so nothing is downloaded.
const ICONS = {
  signout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/>',
  camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
  orders: '<rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4M12 16h4M8 11h.01M8 16h.01"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  tag: '<path d="M12.59 2.59A2 2 0 0 0 11.17 2H4a2 2 0 0 0-2 2v7.17a2 2 0 0 0 .59 1.42l8.7 8.7a2.43 2.43 0 0 0 3.42 0l6.58-6.58a2.43 2.43 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r="1"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20M2 12h20"/>',
  waves: '<path d="M2 10v3M6 6v11M10 3v18M14 8v7M18 5v13M22 10v3"/>',
  keyboard: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"/>',
  send: '<path d="M14.54 21.69a.5.5 0 0 0 .94-.03l6.5-19a.5.5 0 0 0-.64-.64l-19 6.5a.5.5 0 0 0-.03.94l7.93 3.18a2 2 0 0 1 1.11 1.11z"/><path d="m21.85 2.15-10.94 10.94"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  reset: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  bag: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18M16 10a4 4 0 0 1-8 0"/>',
  ruler: '<path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z"/><path d="m14.5 12.5 2-2M11.5 9.5l2-2M8.5 6.5l2-2M17.5 15.5l2-2"/>',
  wallet: '<rect width="20" height="12" x="2" y="6" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01M18 12h.01"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  speaker: '<path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6A1.4 1.4 0 0 1 5.4 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z"/><path d="M16 9a5 5 0 0 1 0 6M19.36 18.36a9 9 0 0 0 0-12.72"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
  chat: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  insights: '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M7 16v-4M12 16V8M17 16v-7"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  'theme-auto': '<circle cx="12" cy="12" r="9"/><path d="M12 3v18a9 9 0 0 0 0-18Z" fill="currentColor"/>',
  type: '<path d="M4 7V5h16v2M9 19h6M12 5v14"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
  upload: '<path d="M12 21V9M7 14l5-5 5 5M5 3h14"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  pencil: '<path d="M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor"/>',
  spark: '<path d="M12 3l1.8 5.2a2 2 0 0 0 1.2 1.2L20.2 11.2 15 13a2 2 0 0 0-1.2 1.2L12 19.4l-1.8-5.2A2 2 0 0 0 9 13l-5.2-1.8L9 9.4a2 2 0 0 0 1.2-1.2z"/><path d="M19 3v4M17 5h4"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
};
const icon = (name, cls = '') => `<span class="ico ${cls}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] ?? ''}</svg></span>`;
const hydrateIcons = (root = document) => $$('[data-icon]', root).forEach((el) => {
  el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[el.dataset.icon] ?? ''}</svg>`;
});

const INTENT_ICON = { new_order: 'bag', edit_order: 'pencil', measurement: 'ruler', payment: 'wallet', status: 'refresh', assign_tailor: 'users', add_service: 'tag', set_price: 'tag', remove_service: 'tag', restore_service: 'tag', rename_service: 'pencil',
  undo_order: 'reset', undo_payment: 'reset', question: 'speaker', unknown: 'help', pick_order: 'pencil' };

// ---------------------------------------------------------------- talking to the server
// No request waits for ever: each has a time limit (a little longer than the server's own limit for what it
// asks of a cloud service), and one that runs out ends with "That took too long", the spinner stopped and
// whatever works without it (the phone's own speech, the rules' reading on the card) still there.
const REQUEST_MS = 25000;
const LIMIT_MS = [[/^\/api\/transcriptions/, 45000], [/^\/api\/assistant\/messages/, 35000], [/^\/api\/prices\/from-photo/, 40000],
  [/^\/api\/speech/, 10000], [/^\/api\/backup/, 120000]];
// (a test can make every limit shorter: window.__requestScale)
const limitFor = (path) => (LIMIT_MS.find(([re]) => re.test(path))?.[1] ?? REQUEST_MS) * (Number(globalThis.__requestScale) || 1);
// The error a request that ran out of time ends with. Speech goes on with the phone's own listening.
const timedOut = (path) => Object.assign(new Error('timeout'), { timeout: true, status: 0,
  body: { error: 'timeout', ...(path.startsWith('/api/transcriptions') ? { fallback: 'browser', from: /engine=cloud/.test(path) ? 'cloud' : 'local', why: 'slow' } : {}) } });
const isTimeout = (e) => e?.name === 'TimeoutError' || e?.timeout === true;
// fetch() only throws when the server could not be reached at all (stopped, or the network is down), or
// when the time limit ran out (then the line is up, the answer was only slow: not "no connection").
async function reach(path, init = {}) {
  let res;
  const limit = AbortSignal.timeout(limitFor(path));
  const signal = init.signal && AbortSignal.any ? AbortSignal.any([init.signal, limit]) : init.signal ?? limit;
  try { res = await fetch(path, { ...init, signal }); } catch (e) {
    if (isTimeout(e) || limit.aborted) throw timedOut(path);
    // The shop's computer cannot be reached: said in a card that stays until it can, not a toast that goes
    if (path.startsWith('/api/')) showNotice('top', { key: 'offline', kind: 'offline', title: t('nOfflineTitle'), body: t('nOfflineBody'), action: { label: t('nTryAgain'), run: () => location.reload() } });
    throw Object.assign(e, { offline: true });
  }
  if (path.startsWith('/api/')) hideNotice('top', 'offline');
  // The day's limit for the paid cloud services: from now on this phone's own speech and voice are used
  if (res.status === 429 && path.startsWith('/api/')) {
    const code = (await res.clone().json().catch(() => ({}))).error;
    if (S.data?.features && code === 'speech_limit') { S.data.features.sarvam = false; S.data.features.sarvamTTS = false; S.speechLimit = true; noticeSpeech('nSpeechLimitBody'); renderModeNote(); }
    if (S.data?.features && code === 'agent_limit') { S.data.features.agent = false; S.agentOff = 'limit'; if (S.tab === 'assistant') renderAgent(); }
  }
  return res;
}

// The owner PIN, once given, is sent with every request for 10 minutes. A request the server
// refuses for want of it asks for the PIN and goes again.
const PIN_MS = 10 * 60 * 1000;
const pinHeader = () => (S.pin && Date.now() < S.pinUntil ? { 'x-owner-pin': S.pin } : {});
async function request(path, init = {}, tries = 0) {
  const res = await reach(path, { ...init, headers: { ...(init.headers ?? {}), ...pinHeader() } });
  // Signed out (here or on another tab), or the sign-in has run out: back to the door
  if (res.status === 401 && path.startsWith('/api/')) { forgetShop(); if (!(await demoAgain())) location.replace('/'); return new Promise(() => {}); }
  if (![403, 429].includes(res.status) || tries >= 3) return res;
  const body = await res.clone().json().catch(() => ({}));
  if (!(await pinAsked(res.status, body))) return res;
  return request(path, init, tries + 1);
}
// The server wants the owner PIN (or the one sent was wrong, or there were too many wrong tries):
// asks for it. True when a PIN was given, so the request can go again.
async function pinAsked(status, body) {
  // Too many wrong tries: the server waits a while; the dialog says how long
  const locked = status === 429 && body?.error === 'pin_locked';
  if (body?.error !== 'pin_needed' && !locked) return false;
  const wrong = Boolean(pinHeader()['x-owner-pin']);
  S.pin = null;
  const pin = await askPin(locked ? t('err_pin_locked', { seconds: body.seconds ?? '' }) : t(wrong ? 'pinWrong' : 'pinPrompt'));
  if (!pin) return false;
  S.pin = pin;
  S.pinUntil = Date.now() + PIN_MS;
  return true;
}

// Owner-only actions that open a card first (Edit order) ask for the PIN before, not at Save.
// The PIN is then kept for 10 minutes like any other.
async function ownerFirst() {
  if (!S.data?.owner?.pinSet || pinHeader()['x-owner-pin']) return true;
  const pin = await askPin(t('pinPrompt'));
  if (!pin) return false;
  S.pin = pin;
  S.pinUntil = Date.now() + PIN_MS;
  return true;
}

// A small dialog for the PIN, with the words to show. Gives the digits, or null when it is cancelled.
function askPin(message) {
  const dlg = $('#pin-dialog');
  $('#pin-msg').textContent = message;
  $('#pin-input').value = '';
  return new Promise((resolve) => {
    dlg.addEventListener('close', () => {
      const v = $('#pin-input').value.trim();
      resolve(dlg.returnValue === 'ok' && /^\d{4,6}$/.test(v) ? v : null);
    }, { once: true });
    dlg.returnValue = '';
    dlg.showModal();
    $('#pin-input').focus();
  });
}

// GET when there is no body, else POST; PUT, PATCH or DELETE when said
async function api(path, body, method = body === undefined ? 'GET' : 'POST') {
  const res = await request(path, method === 'GET' ? {} : {
    method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}),
  });
  // (the time limit covers the answer's body too: one cut off half-way is a timeout, never an empty success)
  const json = await res.json().catch((e) => { if (isTimeout(e)) throw timedOut(path); return null; });
  if (!res.ok) throw Object.assign(new Error(json?.error || String(res.status)), { body: json ?? {}, status: res.status });
  return json ?? {};
}

// Cloud services resting after a failure (the server's features.resting): when the first wakes, the page asks
// /api/health again, so the Assistant, the voice and the photo reader come back by themselves.
function wakeLater() {
  clearTimeout(wakeLater.timer);
  const rests = Object.values(S.data?.features?.resting ?? {});
  if (!rests.length) return;
  const ms = Math.min(...rests.map((r) => Number(r.seconds) || 60)) * 1000 + 1000;
  wakeLater.timer = setTimeout(async () => { if (!(await featuresNow())) wakeLater.timer = setTimeout(wakeLater, 60000); }, ms);
}
// What the server has on now, and what is resting (the cheap /api/health), put in place of what the page knew
async function featuresNow() {
  const f = await fetch('/api/health', { cache: 'no-store', signal: AbortSignal.timeout(10000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!f || !S.data) return false;
  const { ok, ...flags } = f;
  S.data.features = { ...S.data.features, ...flags };
  if (!flags.resting) delete S.data.features.resting;
  if (S.tab === 'assistant') renderAgent();
  if ($('#photo-item-btn')) $('#photo-item-btn').hidden = !S.data.features.pricePhoto;
  refreshMode(); // a cloud that is back is listened with again, by itself
  wakeLater();
  return true;
}

// Tells a screen reader what just happened. Emptied first so the same words are read again.
function announce(msg) {
  const el = $('#announce');
  el.textContent = '';
  clearTimeout(announce.timer);
  announce.timer = setTimeout(() => { el.textContent = msg; }, 60);
}

// The toast lives in the top layer (a popover), inside the open dialog when there is one,
// so it shows above an open panel and its Undo button can still be tapped.
function toast(msg, opts = {}) {
  const given = typeof opts === 'number' ? { ms: opts } : opts;
  const { action } = given;
  const ms = Math.max(given.ms ?? 4000, action ? 10000 : 0); // an Undo is never gone before it can be reached
  const el = $('#toast');
  hideToast();
  $('.toast-text', el).textContent = msg;
  const btn = $('.toast-action', el);
  btn.hidden = !action;
  btn.textContent = action?.label ?? '';
  btn.onclick = action ? () => { hideToast(); action.run(); } : null;
  const host = $('dialog[open]') ?? document.body;
  if (el.parentElement !== host) host.append(el);
  el.hidden = false;
  try { el.showPopover(); } catch { /* no popover support: it still shows, under any open panel */ }
  announce(msg);
  toast.ms = ms;
  toast.timer = setTimeout(hideToast, ms);
}
// While the toast is pointed at or has the focus, it waits; it goes a few seconds after it is left
function holdToast(hold) {
  const el = $('#toast');
  if (el.hidden) return;
  clearTimeout(toast.timer);
  if (!hold && !el.matches(':hover, :focus-within')) toast.timer = setTimeout(hideToast, Math.min(toast.ms ?? 4000, 4000));
}
function hideToast() {
  const el = $('#toast');
  clearTimeout(toast.timer);
  try { if (el.matches(':popover-open')) el.hidePopover(); } catch { /* no popover support */ }
  el.hidden = true;
}

// Server problems that already have words of their own elsewhere.
const ERR_ALIAS = {
  local_speech_not_set: 'localNotReady', sarvam_not_set: 'sarvamNotReady', agent_not_set: 'agentNotReady', agent_key: 'agentKeyProblem',
  sarvam_unreachable: 'speechFailed', sarvam_key: 'speechFailed', sarvam_quota: 'speechFailed', sarvam_error: 'speechFailed', sarvam_slow: 'speechFailed', sarvam_empty: 'speechFailed',
};
const hasText = (key) => translate('en', key) !== key; // t() gives the key back when there is no text for it

// Any failure, in the shop's language. Never a raw "Failed to fetch".
// ---------------------------------------------------------------- notices: something of ours cannot be used here
// A toast is gone in four seconds. When a whole feature cannot be used here (the mic, the cloud speech,
// the Assistant, the shop's computer), the person is told in a card that stays: what happened in plain
// words, what still works, and the one thing to do. No error code, and nobody is blamed.
const NOTICE_ICON = { mic: 'mic', speech: 'waves', assistant: 'chat', offline: 'alert', info: 'help' };
function showNotice(where, { key, kind = 'info', title, body, action, hint } = {}) {
  const slot = $(`#notice-${where}`);
  if (!slot) return null;
  const id = `notice-${where}-${key}`;
  document.getElementById(id)?.remove();
  const el = document.createElement('div');
  el.className = `notice notice-${kind}`;
  el.id = id;
  el.setAttribute('role', 'status');
  el.innerHTML = `<span class="notice-ico">${icon(NOTICE_ICON[kind] ?? 'help')}</span><div class="notice-body"><strong>${esc(title)}</strong><p>${esc(body)}</p>${hint ? `<p class="notice-hint">${esc(hint)}</p>` : ''}${action ? `<div class="notice-actions"><button type="button" class="btn small primary notice-act"><span>${esc(action.label)}</span></button></div>` : ''}</div><button type="button" class="icon-btn notice-x" aria-label="${esc(t('close'))}">${icon('x')}</button>`;
  $('.notice-x', el).onclick = () => el.remove();
  if (action) $('.notice-act', el).onclick = () => { el.remove(); action.run(); };
  slot.prepend(el);
  announce(`${title}. ${body}`);
  return el;
}
const hideNotice = (where, key) => document.getElementById(`notice-${where}-${key}`)?.remove();
// The mic cannot be used on this page: told once, with typing offered in its place
const noticeMic = (where, why) => showNotice(where, { key: 'mic', kind: 'mic', title: t('nMicTitle'), body: t(why),
  action: where === 'counter' ? { label: t('nTypeInstead'), run: () => $('#type-input')?.focus() } : { label: t('nTypeInstead'), run: () => $('#agent-input')?.focus() } });
// The mic that was pressed cannot listen (blocked, or no speech in this browser): said where it was pressed. The Counter's
// mics (its big one, the card's) and the Assistant have notice places of their own; Supplies, the Price list and Home's
// Ask use the one at the top of the page, and a toast as well (it shows over an open panel too), with typing offered.
function micTrouble(why) {
  if (S.tab === 'assistant') return noticeMic('assistant', why);
  if (S.tab === 'counter' && ['counter', 'card'].includes(S.listenFor)) return noticeMic('counter', why);
  const box = S.listenFor === 'prices' ? $('#add-item-form input') : S.listenFor === 'ask' ? askInput() : S.listenFor === 'supplies' ? $('#supply-input') : $('#type-input');
  showNotice('top', { key: 'mic', kind: 'mic', title: t('nMicTitle'), body: t(why), action: { label: t('nTypeInstead'), run: () => box?.focus() } });
  toast(`${t('nMicTitle')}. ${t(why)}`, 8000);
  return null;
}
// Cloud speech is not there (not set up, or done for the day): the phone's own speech listens instead
const noticeSpeech = (why) => showNotice('counter', { key: 'speech', kind: 'speech', title: t('nSpeechTitle'), body: t(why) });

// A message under a box (an amount more than is due): tied to the box, so a screen reader reads it with it
function fieldError(input, msg) {
  if (!input) return;
  const id = `${input.form?.dataset.pay ? `pay-${input.form.dataset.pay}` : input.name}-error`;
  let el = document.getElementById(id);
  if (!msg) { el?.remove(); input.removeAttribute('aria-invalid'); input.removeAttribute('aria-describedby'); return; }
  if (!el) { el = document.createElement('p'); el.id = id; el.className = 'field-error'; (input.closest('.field') ?? input).after(el); }
  el.textContent = msg;
  input.setAttribute('aria-invalid', 'true');
  input.setAttribute('aria-describedby', id);
}

function problemText(e) {
  if (e?.offline) return t('offlineNow');
  if (e?.timeout) return t('err_timeout');
  const b = e?.body ?? {};
  const fields = b.fields?.map((f) => t(`e_${f}`)).join(', ');
  if (fields) return `${t('missing')} ${fields}`;
  if (ERR_ALIAS[b.error]) return t(ERR_ALIAS[b.error]);
  if (b.error && hasText(`err_${b.error}`)) {
    return t(`err_${b.error}`, {
      ...b,
      status: b.status ? stageWord(b.status) : '',
      balance: b.balance === undefined ? '' : num(b.balance),
      paid: b.paid === undefined ? '' : num(b.paid),
    });
  }
  return t('tryAgainLater');
}

let currentTtsAudio = null;
let speakSeq = 0; // goes up whenever speech is started or stopped, so older words know they were cut short
// Stops anything being said: the screen moved on, so the words would be about something else.
const hush = () => {
  speakSeq++;
  try {
    if (currentTtsAudio) {
      currentTtsAudio.pause();
      currentTtsAudio.currentTime = 0;
      currentTtsAudio = null;
    }
    window.speechSynthesis?.cancel();
  } catch { /* no speech here */ }
};

// The language a sentence is in, by its letters, so the right voice says it.
function langOfText(text, fallback = S.lang) {
  const found = langOfScript(text, null);
  if (found) return found === 'hi' && fallback === 'mr' ? 'mr' : found; // Marathi shares Hindi's letters
  return /[a-z]{3}/i.test(text) ? 'en' : fallback;
}
// Says the words in the language in use. Resolves when they have been said (or could not be), with
// false when they were cut short, so the mic can open after them and never hears the app's own voice.
// (The voices and the cutting into sentences are shared with the sellers' page: voice.js.)
async function speak(text, opts = {}) {
  hush();
  if (!text) return true;
  const seq = ++speakSeq;
  const lang = opts.lang || S.lang || 'en';
  // Use natural human AI voice (Sarvam bulbul:v3) when available. Not while cloud speech is resting after a
  // failure (the same service would keep the words waiting), nor for `device`: words that must be heard now.
  if (S.data?.features?.sarvam && S.data.features.sarvamTTS !== false && !opts.device && !(SP.until > Date.now() && SP.from === 'sarvam')) {
    try {
      // Sentence by sentence, all asked for at once: the first is heard while the others are still coming
      const parts = voiceSpans(text);
      const clips = parts.map((p) => api('/api/speech', { text: p.say, lang }).catch((e) => ({ failed: e })));
      const first = await clips[0];
      if (first.failed) throw first.failed;
      if (seq !== speakSeq) return false;
      if (first?.audio) {
        for (const [i, clip] of clips.entries()) {
          const res = await clip;
          if (seq !== speakSeq) return false;
          if (!res?.audio) continue;
          const audio = new Audio(`data:audio/wav;base64,${res.audio}`);
          currentTtsAudio = audio;
          opts.onPart?.(i, parts); // the sentence now being said, for the words on the screen
          const ok = await new Promise((resolve) => {
            const end = (fine) => { if (currentTtsAudio === audio) currentTtsAudio = null; resolve(fine && seq === speakSeq); };
            audio.onended = () => end(true);
            audio.onerror = () => end(true);
            audio.onpause = () => { if (!audio.ended) end(false); };
            audio.play().catch(() => end(true));
          });
          if (!ok) return false;
        }
        return true;
      }
    } catch (err) {
      console.warn('Sarvam TTS failed, checking fallback:', err);
      if (seq !== speakSeq) return false;
    }
  }
  if (!('speechSynthesis' in window)) return true;
  // Guard against American voice butchering non-English Indian languages:
  // Only speak via browser speechSynthesis if an actual voice matching the language exists,
  // or if the language is English.
  const voice = bestVoice(await browserVoices(), lang);
  if (seq !== speakSeq) return false;
  if (!voice && lang !== 'en') {
    console.warn(`No native browser voice found for ${lang}; suppressing American accent fallback.`);
    return true;
  }
  const u = new SpeechSynthesisUtterance(text);
  u.lang = LANGS[lang]?.speech || 'en-IN';
  if (voice) u.voice = voice;
  u.rate = 1.08; // brisk, like someone at a counter
  return new Promise((resolve) => {
    let done = false;
    const end = (ok) => { if (!done) { done = true; resolve(ok && seq === speakSeq); } };
    u.onend = () => end(true);
    u.onerror = (e) => end(!['interrupted', 'canceled'].includes(e.error));
    setTimeout(() => end(true), 30000); // some browsers never say when they have finished
    speechSynthesis.speak(u);
  });
}

// A stage named inside a sentence: "Order 2 is now delivered". Only English has capitals to drop.
const stageWord = (s) => (S.lang === 'en' ? t(`st_${s}`).toLowerCase() : t(`st_${s}`));

// Reply keys that have a separate wording for exactly one ("1 order is late").
const SINGULAR = ['rDue', 'rReady', 'rOwers', 'rMoney', 'rRemind', 'rGarmentCount', 'rTailorLoad', 'rHistory', 'rNotPicked', 'rTopCustomers', 'rLate', 'rTrials', 'rInProgress'];
// Where the mic's words go: the Ask thread, or the Counter's card.
const heard = (text) => (S.listenFor === 'ask' ? ask(text, { spoken: true }) : S.listenFor === 'supplies' ? supplyHeard(text) : S.listenFor === 'prices' ? priceHeard(text)
  : understand(text, { spoken: true, mic: true, card: S.listenFor === 'card' }));

// A reply key from the server, put into words in the current language.
function replyText({ key, params = {} }) {
  const p = { ...params };
  if (p.date) p.date = fmtDate(p.date);
  if (p.status) p.status = key === 'rOrderStatus' ? t(`stIn_${params.status}`) : stageWord(p.status);
  for (const k of ['amount', 'balance', 'price', 'paid', 'total', 'sales', 'cash', 'upi', 'card', 'creditGiven', 'creditCollected']) if (typeof p[k] === 'number') p[k] = num(p[k]);
  if (key === 'rClose') key = `rClose_${params.period === 'month' ? 'month' : 'today'}`;
  if (params.period) p.period = t(`period_${params.period}`);
  if (key === 'rGarmentCount' && params.key) p.garment = garmentName(serviceByKey(params.key)) || params.key;
  if (key === 'askWhich') key = `askWhich_${params.what}`;
  if (key === 'rOrder' && params.date) key = 'rOrderDue';
  // Nothing and one get their own sentences: never "0 orders are late"
  if (key === 'rMoney' && Number(params.amount) === 0) key = 'rMoney0';
  else if (Number(params.n) === 0 && hasText(`${key}0`)) key = `${key}0`;
  else if (key === 'rGarmentCount' && Number(params.n) > 1 && Number(params.orders) === 1) key = 'rGarmentCountOne';
  else if (SINGULAR.includes(key) && Number(params.n) === 1) key = `${key}1`;
  if (['rPrice', 'rItemAdded', 'rItemRemoved', 'rItemRestored', 'priceAlready', 'itemAlreadyOn', 'itemAlreadyOff'].includes(key) && params.key) p.name = serviceName(serviceByKey(params.key)) || p.name;
  if (key === 'rTailor' && !params.tailor) key = 'tlUntailor';
  return t(key, p);
}

// Saves a change made by tapping (a stage, a payment, a price) the same way a spoken one is saved.
// Gives back the server's reply, or null when it did not go through. A second tap while the
// first is on its way is ignored. `undo(reply)` may offer a way back on the toast;
// `onError(e)` may handle a refusal itself by returning true.
async function commitTap(draft, btn, { undo, onError } = {}) {
  if (S.saving) return null;
  S.saving = true;
  if (btn) btn.disabled = true;
  try {
    const { reply, ...data } = await api('/api/counter/save', { draft, today: todayISO() });
    S.data = data;
    renderData();
    if (S.sheet && $('#sheet').open) openSheet(S.sheet.kind, S.sheet.id);
    const action = undo?.(reply);
    toast(replyText(reply), action ? { ms: 5000, action } : {});
    refreshCard();
    return reply;
  } catch (e) {
    if (!onError?.(e)) toast(problemText(e));
    return null;
  } finally {
    S.saving = false;
    if (btn?.isConnected) btn.disabled = false;
  }
}

// After a change made elsewhere (the panel, today's payments), the counter card must not go stale:
// a "still due" question is dropped once nothing is owed, and a saved payment whose Undo would
// point at a payment already taken back is closed.
function refreshCard() {
  if (S.draft?.owedAsk) {
    const o = orderById(S.draft.owedAsk.id);
    if (!o || !owes(o) || o.status === 'delivered') { delete S.draft.owedAsk; renderDraft(); }
  }
  const undoBtn = $('#draft .saved [data-action="undo-payment"]');
  if (undoBtn && !(S.data.payments ?? []).some((p) => p.id === Number(undoBtn.dataset.id))) closeDraft();
}

const undoPayment = (paymentId) => commitTap({ intent: 'undo_payment', paymentId });
const paymentUndo = (reply) => (reply?.params?.paymentId ? { label: t('undo'), run: () => undoPayment(reply.params.paymentId) } : null);

// A risky button asks once more: the first tap arms it, a second within a few seconds goes ahead.
function confirmed(btn, label, askKey, restoreKey) {
  clearTimeout(btn.timer);
  if (btn.classList.contains('armed')) { btn.classList.remove('armed'); return true; }
  btn.classList.add('armed');
  label.textContent = t(askKey);
  announce(t(askKey));
  btn.timer = setTimeout(() => { btn.classList.remove('armed'); label.textContent = t(restoreKey); }, 4000);
  return false;
}

// ---------------------------------------------------------------- lists
const itemsText = (o) => o.items.map(lineOf).join(', ');
// The same with what the order is for: "1× General service · AP 09 AB 1234"
const itemsLine = (o) => [itemsText(o), orderTag(o)].filter(Boolean).join(' · ');
// Work in hand carries no colour, only how far along it is; colour is kept for ready, owed and late.
const PIPS = { received: 1, cutting: 2, stitching: 3 };
const badge = (status) => `<span class="badge st-${esc(status)}">${PIPS[status]
  ? `<span class="pips" aria-hidden="true">${[1, 2, 3].map((i) => `<i${i <= PIPS[status] ? ' class="on"' : ''}></i>`).join('')}</span>` : ''}${esc(t(`st_${status}`))}</span>`;
const empty = (msg, ic = 'inbox', big = false) => `<div class="empty${big ? ' big' : ''}">${icon(ic)}<span>${esc(msg)}</span></div>`;
const dateText = (o) => (o.dueDate ? `<span class="${isLate(o) ? 'late' : ''}">${esc(t('readyOnDate', { date: fmtDate(o.dueDate) }))}${isLate(o) ? ` <span class="late-tag">${esc(t('late'))}</span>` : ''}</span>` : '<span></span>');

function orderLi(o) {
  return `<li><button type="button" class="row-btn" data-open-order="${o.id}">
    <span class="row-main"><span class="oid">#${o.id}</span><span class="who">${esc(o.customer)}</span>${isOpen(o) ? badge(o.status) : ''}</span>
    <span class="row-sub">${esc(itemsLine(o))}</span>
    <span class="row-meta">${isOpen(o) ? dateText(o) : `<span class="${o.status === 'cancelled' ? 'owed' : ''}">${esc(t(`st_${o.status}`))}</span>`}${owes(o) ? `<span class="owed">${esc(t('dueAmount', { amount: num(o.balance) }))}</span>` : ''}</span>
  </button></li>`;
}
const listOrEmpty = (orders) => (orders.length ? orders.map(orderLi).join('') : `<li>${empty(t('noOrders'))}</li>`);

// The day's work, the same groups on Home, beside the counter and as Orders filters.
const working = (o) => isOpen(o) && o.status !== 'ready';
const DAY_FILTERS = {
  late: (o) => working(o) && isLate(o),
  dueToday: (o) => working(o) && o.dueDate === todayISO(),
  tomorrow: (o) => working(o) && o.dueDate === addDays(todayISO(), 1),
  ready: (o) => o.status === 'ready',
  trialToday: (o) => isOpen(o) && o.trialDate === todayISO(),
};
// Today's money, counted here from today's payments, so it is "today" by this phone's clock.
const moneyToday = () => todaysPayments().reduce((s, p) => s + p.amount, 0);
// "Cash ₹500, UPI ₹300": only the ways money actually came in today.
const moneySplit = () => ['cash', 'upi', 'card'].map((m) => [m, todaysPayments().filter((p) => p.method === m).reduce((s, p) => s + p.amount, 0)])
  .filter(([, v]) => v > 0).map(([m, v]) => `${t(`m_${m}`)} ${money(v)}`).join(', ');

// Ready orders the customer has not been told about, and ones told 3 or more days ago and not collected.
const notTold = () => S.data.orders.filter((o) => o.status === 'ready' && !o.notifiedOn);
const toRemind = () => S.data.orders.filter((o) => o.status === 'ready' && o.notifiedOn && o.notifiedOn <= addDays(todayISO(), -3));

function renderToday() {
  const groups = { 'trial-today': 'trialToday', late: 'late', 'due-today': 'dueToday', tomorrow: 'tomorrow', ready: 'ready' };
  const lists = Object.fromEntries(Object.entries(groups).map(([id, f]) => [id, S.data.orders.filter(DAY_FILTERS[f])]));
  for (const [id, list] of Object.entries(lists)) $(`#${id}`).innerHTML = listOrEmpty(list);
  $('#count-trial').textContent = lists['trial-today'].length || '';
  $('#sec-trial').hidden = !lists['trial-today'].length;
  $('#count-late').textContent = lists.late.length || '';
  $('#count-due').textContent = lists['due-today'].length || '';
  $('#count-tomorrow').textContent = lists.tomorrow.length || '';
  $('#count-ready').textContent = lists.ready.length || '';
  $('#sec-late').hidden = !lists.late.length;
  $('#sec-tomorrow').hidden = !lists.tomorrow.length;
  $('#money-today').textContent = t('moneyToday', { amount: num(moneyToday()) });
  $('#count-orders').textContent = S.data.orders.filter(isOpen).length || '';
}

// Home: the way in to the counter, today's money, the day's work as counts, who owes, and what just happened.
function renderHome() {
  // A demo shop says so, with the way to a shop of one's own; a real shop with sample data offers to start for real
  const demo = Boolean(S.data?.shop?.demo);
  $('#sample-note').hidden = !S.data?.sample && !demo;
  $('#sample-note p').textContent = t(demo ? 'demoNote' : 'sampleNote');
  $('#start-fresh-home').hidden = demo;
  $('#demo-signup').hidden = !demo;
  $('#demo-other').hidden = !demo; // a demo of another kind of shop: the chooser of all fifteen (welcome.js)
  $('#home-money').textContent = t('moneyCollected', { amount: num(moneyToday()) });
  $('#home-split').textContent = moneySplit();
  const tiles = [['late', 'late'], ['dueToday', 'dueToday'], ['ready', 'readyCollect'], ['tomorrow', 'tomorrow']];
  // A trial today gets its own count, only on days that have one
  if (S.data.orders.some(DAY_FILTERS.trialToday)) tiles.unshift(['trialToday', 'trialToday']);
  $('#home-tiles').style.setProperty('--tiles', tiles.length);
  $('#home-tiles').innerHTML = tiles.map(([f, label]) => {
    const n = S.data.orders.filter(DAY_FILTERS[f]).length;
    return `<button type="button" class="tile${n && f === 'late' ? ' is-late' : ''}${n && f === 'ready' ? ' is-ready' : ''}" data-day-filter="${f}">
      <span class="tile-n">${n}</span><span class="tile-label">${esc(t(label))}</span></button>`;
  }).join('');
  const owers = S.data.customers.map((c) => owedBy(c.id)).filter((x) => x > 0);
  const total = owers.reduce((a, b) => a + b, 0);
  const collect = $('#home-collect');
  collect.textContent = !owers.length ? t('nothingToCollect') : t(owers.length === 1 ? 'toCollect1' : 'toCollect', { amount: num(total), n: owers.length });
  collect.disabled = !owers.length;
  const tell = notTold().length, remind = toRemind().length;
  const notify = $('#home-notify');
  notify.hidden = !tell && !remind;
  notify.textContent = tell ? t(tell === 1 ? 'notTold1' : 'notTold', { n: tell }) : `${t('toRemind')}: ${remind}`;
  // Recent: the latest orders and payments, newest day first
  const events = [
    ...S.data.orders.map((o) => ({ day: o.createdOn, rank: 0, id: o.id, html: orderLi(o) })),
    ...(S.data.payments ?? []).map((p) => ({ day: p.paidOn, rank: 1, id: p.id, html: `<li><button type="button" class="row-btn" data-open-order="${p.orderId}">
      <span class="row-main"><span class="who">${esc(t('paidFrom', { amount: num(p.amount), name: p.customer }))}</span></span>
      <span class="row-meta"><span>${esc(t('order'))} #${p.orderId}, ${esc(t(`m_${p.method}`))}</span><span>${esc(fmtDate(p.paidOn))}</span></span>
    </button></li>` })),
  ].sort((a, b) => (b.day ?? '').localeCompare(a.day ?? '') || a.rank - b.rank || b.id - a.id).slice(0, 5);
  $('#home-recent').innerHTML = events.length ? events.map((e) => e.html).join('') : `<li>${empty(t('noOrders'))}</li>`;
}

function table(head, rows, attr) {
  return `<table class="data"><thead><tr>${head.map(([h, cls = '']) => `<th class="${cls}">${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r, n) => `<tr ${attr(n)}>${r.map(([c, cls = ''], i) => `<td class="${cls}" data-label="${esc(head[i][0])}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

const ORDER_FILTERS = {
  all: () => true, open: isOpen, ready: (o) => o.status === 'ready',
  delivered: (o) => o.status === 'delivered', cancelled: (o) => o.status === 'cancelled',
  late: DAY_FILTERS.late, dueToday: DAY_FILTERS.dueToday, tomorrow: DAY_FILTERS.tomorrow, trialToday: DAY_FILTERS.trialToday,
};
// Filters reached from Home rather than the row of buttons; shown as a chip that clears them.
const CHIP_FILTERS = { late: 'late', dueToday: 'dueToday', tomorrow: 'tomorrow', trialToday: 'trialToday' };
const tailors = () => S.data.tailors ?? [];
const byTailor = (o) => !S.tailorFilter || (S.tailorFilter === 'none' ? !o.tailorId : o.tailorId === Number(S.tailorFilter));
const dueCell = (amount) => (amount > 0 ? `<span class="owed">${money(amount)}</span>` : `<span class="muted">${money(0)}</span>`);

function renderOrders() {
  const q = S.orderQuery.trim().toLowerCase();
  const tf = $('#tailor-filter');
  $('#tailor-filter-wrap').hidden = !tailors().length;
  tf.innerHTML = [['', t('allTailors')], ...tailors().map((x) => [String(x.id), x.name]), ['none', t('notAssigned')]]
    .map(([v, l]) => `<option value="${esc(v)}"${v === S.tailorFilter ? ' selected' : ''}>${esc(l)}</option>`).join('');
  // The order taken last is at the top, in the list and inside each folder
  const orders = S.data.orders.filter(ORDER_FILTERS[S.orderFilter]).filter(byTailor).filter((o) => !q
    || o.customer.toLowerCase().includes(q) || o.phone.includes(q) || String(o.id) === q.replace(/^#/, '') || detailsMatch(o, q))
    .sort((a, b) => (b.createdOn ?? '').localeCompare(a.createdOn ?? '') || b.id - a.id);
  $$('#order-filter [data-filter]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filter === S.orderFilter)));
  const chip = $('#order-chip');
  chip.hidden = !CHIP_FILTERS[S.orderFilter];
  chip.innerHTML = CHIP_FILTERS[S.orderFilter] ? `${esc(t(CHIP_FILTERS[S.orderFilter]))}${icon('x')}` : '';
  chip.setAttribute('aria-label', t('showAll'));
  $('#group-orders').setAttribute('aria-pressed', String(S.groupOrders));
  // A new shop with no orders yet says so, rather than "nothing matches"
  $('#orders-table').innerHTML = orders.length ? (S.groupOrders ? orderFolders(orders) : ordersTable(orders))
    : S.data.orders.length ? empty(t('noResults'), 'search', true) : empty(t('noOrders'), 'inbox', true);
}

// The orders as a table: the whole list, or one customer's inside their folder
const ordersTable = (list) => table(
  [[t('order'), 'lead'], [t('items'), 'items-col'], [t('takenOn'), 'date'], [t('readyOn'), 'date'], [t('stage'), 'stage'], [t('total'), 'num total-col'], [t('due'), 'num due'], [t('sendCol'), 'share-col']],
  list.map((o) => [
    [`<button type="button" class="row-open" data-open-order="${o.id}"><span class="oid">#${o.id}</span> <strong>${esc(o.customer)}</strong></button>`, 'lead'],
    [esc(itemsLine(o)), 'items-col'],
    [`<span class="${o.createdOn === todayISO() ? 'taken-today' : ''}">${esc(fmtDate(o.createdOn))}</span>`, 'date'],
    [`<span class="${isLate(o) ? 'late' : ''}">${esc(fmtDate(o.dueDate))}</span>${isLate(o) ? ` <span class="late-tag">${esc(t('late'))}</span>` : ''}`, 'date'],
    [badge(o.status), 'stage'],
    [money(o.total), 'num total-col'],
    [dueCell(owes(o) ? o.balance : 0), 'num due'],
    [`<button type="button" class="share-row-btn" data-share-row="${o.id}" title="${esc(t('sendToName', { name: o.customer, id: o.id }))}" aria-label="${esc(t('sendToName', { name: o.customer, id: o.id }))}">${icon('chat')}</button>`, 'share-col'],
  ]),
  (n) => `data-open-order="${list[n].id}"`,
);

// A folder for each customer: the name, the phone when there is one, how many orders, and what is still due.
// Folders stand in the order of each customer's newest order, and their orders are newest first inside.
function orderFolders(orders) {
  const groups = [];
  for (const o of orders) {
    const key = String(o.customerId ?? o.customer);
    const g = groups.find((x) => x.key === key) ?? (groups.push({ key, name: o.customer, phone: o.phone, orders: [] }), groups.at(-1));
    g.orders.push(o);
  }
  return groups.map((g) => {
    const due = g.orders.reduce((s, o) => s + (owes(o) ? o.balance : 0), 0);
    return `<details class="order-folder" data-folder="${esc(g.key)}"${S.openFolders.has(g.key) ? ' open' : ''}>
      <summary>
        <span class="folder-name"><strong>${esc(g.name)}</strong>${g.phone ? `<span class="sub">${esc(fmtPhone(g.phone))}</span>` : ''}</span>
        <span class="folder-meta">${esc(g.orders.length === 1 ? t('nOrders1') : t('nOrders', { n: g.orders.length }))}${due > 0 ? `<span class="owed">${money(due)}</span>` : ''}</span>
      </summary>
      ${ordersTable(g.orders)}
    </details>`;
  }).join('');
}

function renderCustomers() {
  const q = S.customerQuery.trim().toLowerCase();
  const withOwed = S.data.customers.map((c) => ({ ...c, owed: owedBy(c.id) }));
  let customers = withOwed.filter((c) => !q || c.name.toLowerCase().includes(q) || c.phone.includes(q));
  if (S.customerFilter === 'owes') customers = customers.filter((c) => c.owed > 0).sort((a, b) => b.owed - a.owed);
  $$('#customer-filter [data-filter]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filter === S.customerFilter)));
  const totalOwed = withOwed.reduce((s, c) => s + c.owed, 0);
  $('#owed-total').textContent = S.customerFilter === 'owes' ? t('owedTotal', { amount: num(totalOwed) }) : '';
  // Only a shop that measures its customers (a tailor's) has that column
  const measured = S.data.business?.measures !== false;
  $('#customers-table').innerHTML = customers.length ? table(
    [[t('name'), 'lead'], ...(measured ? [[t('measured'), 'meas']] : []), [t('openOrders'), 'num'], [t('due'), 'num due']],
    customers.map((c) => {
      const m = S.data.measurements.filter((x) => x.customerId === c.id)
        .map((x) => `<span class="mchip">${esc(garmentName(serviceByKey(x.garment)))}</span>`).join('');
      const open = S.data.orders.filter((o) => o.customerId === c.id && isOpen(o));
      return [
        [`<button type="button" class="row-open" data-open-customer="${c.id}"><strong>${esc(c.name)}</strong></button><div class="sub">${esc(fmtPhone(c.phone))}</div>`, 'lead'],
        ...(measured ? [[m ? `<div class="mchips">${m}</div>` : '<span class="muted none">—</span>', 'meas']] : []),
        [String(open.length), 'num'], [dueCell(c.owed), 'num due'],
      ];
    }),
    (n) => `data-open-customer="${customers[n].id}"`,
  ) : empty(t('noResults'), 'search', true);
}

// The rate list: women's garments, men's garments, extra work; a name and its price.
// Tapping a price lets it be changed. A garment for anyone ('all') sits with the women's.
// The owner's own items come first: they were added here, and here is where they are taken off.
const isOwnItem = (s) => String(s.key).startsWith('own_');
const PRICE_GROUPS = [
  ['ownItems', isOwnItem],
  ['wearWomen', (s) => !isOwnItem(s) && s.kind === 'garment' && s.wear !== 'men'],
  ['wearMen', (s) => !isOwnItem(s) && s.kind === 'garment' && s.wear === 'men'],
  ['kind_addon', (s) => !isOwnItem(s) && s.kind !== 'garment'],
];
function renderPrices() {
  $('#add-item-title').textContent = t('addOwnItem');
  $('#add-item-name-label').textContent = t('itemName');
  $('#add-item-price-label').textContent = t('itemPrice');
  $('#add-item-btn').innerHTML = `${icon('plus')}${esc(t('addItemBtn'))}`;
  $('#add-item-hint').textContent = t('addItemHint');
  // Reading a photographed price list needs the reader's key on the server
  $('#photo-item-btn').hidden = !S.data?.features?.pricePhoto;
  if (!$('#photo-item-btn').disabled) $('#photo-item-btn').innerHTML = `${icon('camera')}${esc(t('addFromPhoto'))}`;
  const live = liveServices();
  const gone = S.data.services.filter((s) => s.hidden && s.key !== 'goods'); // the Goods line of a sum on credit is never on the list
  // Choosing items to delete: press and hold one (or tap Select), tick more or all, then Delete.
  const pick = S.pick;
  if (pick) for (const id of [...pick]) if (!live.some((s) => s.id === id)) pick.delete(id);
  const bar = pick
    ? `<div class="rate-bar picking">
        <span class="rate-bar-count" aria-live="polite">${esc(t('pickedCount', { n: pick.size }))}</span>
        <button type="button" class="btn small" data-pick-all>${esc(t(pick.size === live.length ? 'selectNone' : 'selectAllItems'))}</button>
        <button type="button" class="btn small primary" data-pick-delete ${pick.size ? '' : 'disabled'}>${esc(t('deletePicked', { n: pick.size }))}</button>
        <button type="button" class="btn small" data-pick-cancel>${esc(t('cancel'))}</button>
      </div>`
    : `<div class="rate-bar"><span class="rate-bar-hint">${esc(t('holdToSelect'))}</span><button type="button" class="btn small" data-pick-start>${esc(t('selectItems'))}</button></div>`;
  const row = (s) => (pick
    ? `<li class="rate pick${pick.has(s.id) ? ' on' : ''}" data-row="${s.id}"><input type="checkbox" data-pick="${s.id}" ${pick.has(s.id) ? 'checked' : ''} aria-label="${esc(serviceName(s))}">
      <span class="rate-name">${esc(serviceName(s))}</span><span class="rate-plain">${money(s.price)}</span></li>`
    : `<li class="rate" data-row="${s.id}">
      <span class="rate-name">${esc(serviceName(s))}</span>
      <span class="rate-own"><button type="button" class="rate-price" data-price-of="${s.id}" aria-label="${esc(t('priceOf', { name: serviceName(s) }))}">${money(s.price)}${icon('pencil')}</button></span>
    </li>`);
  $('#prices-table').innerHTML = bar + PRICE_GROUPS.filter(([, has]) => live.some(has)).map(([title, has]) => `<section class="rate-group">
    <h2>${esc(t(title))}</h2>
    <ul>${live.filter(has).map(row).join('')}</ul>
  </section>`).join('') + (gone.length && !pick ? `<section class="rate-group rate-gone">
    <h2>${esc(t('removedItems'))}</h2>
    <ul>${gone.map((s) => `<li class="rate">
      <span class="rate-name">${esc(serviceName(s))}</span>
      <button type="button" class="btn small" data-restore-item="${s.id}" aria-label="${esc(t('putBackItem', { name: serviceName(s) }))}">${esc(t('putBack'))}</button>
    </li>`).join('')}</ul>
  </section>` : '');
}

function startPicking(id) {
  S.pick = new Set(id ? [Number(id)] : []);
  renderPrices();
}
async function deletePicked(btn) {
  const ids = [...(S.pick ?? [])];
  if (!ids.length) return;
  const reply = await commitTap({ intent: 'remove_service', serviceIds: ids }, btn);
  if (reply) { S.pick = null; renderPrices(); }
}

// The form above the list: a name and a price, and the item is on the list.
async function addOwnItem(form) {
  const name = $('#add-item-name').value.trim();
  const price = Math.round(Number($('#add-item-price').value));
  const reply = await commitTap({ intent: 'add_service', name, price }, $('#add-item-btn'));
  if (!reply) return;
  form.reset();
  speak(replyText(reply));
  $('#add-item-name').focus();
}
// The mic beside that form: "add hair spa 500", "maggi is 14 now", "stop selling maggi", "rename maggi to maggi noodles".
// The Counter reads it as it would there (a known item becomes a price change, several items one card), and the card
// it makes is shown at the Counter, read back aloud and saved on the yes. A sentence that made no card leaves this page as it is.
const PRICE_INTENTS = ['add_service', 'set_price', 'remove_service', 'restore_service', 'rename_service'];
// The line under the form: listening, the words as they are heard, then what came of them
function priceStatus(text, kind = '') {
  const el = $('#price-heard');
  if (!el) return;
  el.hidden = !text; el.textContent = text ?? ''; el.dataset.kind = kind;
}
// What is said into the Price list's mic stays on the Price list: the server reads it as the Counter would (a new
// item, a new price, several items, an item hidden or renamed), the card is shown here under the form and read
// back, and a "yes" (said, or Add tapped) puts it on the list. Anything else is said not to be understood, here.
const PRICE = { pending: null };
function priceConfirm(d) {
  const el = $('#price-heard');
  el.hidden = false; el.dataset.kind = 'ok';
  el.innerHTML = `<span class="price-said">${esc(readBack(d).replace(/\s*[^.]*$/, '') || d.text)}</span>
    <span class="price-actions"><button type="button" class="btn small primary" data-price-yes>${icon('check')}${esc(t('save'))}</button>
    <button type="button" class="btn small" data-price-no>${esc(t('cancel'))}</button></span>`;
}
async function priceSave() {
  const d = PRICE.pending;
  if (!d) return;
  PRICE.pending = null;
  const reply = await commitTap(d, $('[data-price-yes]'));
  if (reply) { priceStatus(replyText(reply), 'ok'); speak(replyText(reply)); renderPrices(); }
  else priceStatus('');
}
function priceDrop() { PRICE.pending = null; priceStatus(t('cancelledSaid'), ''); speak(t('cancelledSaid')); }
async function priceHeard(text) {
  if (PRICE.pending) {
    const answer = voiceCommand(text);
    if (answer === 'save') return priceSave();
    if (answer === 'cancel') return priceDrop();
    PRICE.pending = null; // something new was said: read that instead
  }
  priceStatus(t('priceReading', { text }), 'working');
  let draft = null;
  const read = async (said) => (await api('/api/counter/understand', { text: said, lang: S.lang, today: todayISO() })).draft;
  const isPrice = (d) => d && PRICE_INTENTS.includes(d.intent) && !d.missing?.length;
  try {
    draft = await read(text);
    // Here everything said is about the price list: "Kaju Aamrakhand 450" is an item and its price (at the
    // Counter it could be an order), so a sentence that did not read as a price-list change is read as "add …"
    if (!isPrice(draft)) { const again = await read(`add ${text}`); if (isPrice(again)) draft = { ...again, text }; }
  } catch (e) { priceStatus(problemText(e), 'miss'); speak(problemText(e)); return; }
  if (isPrice(draft)) {
    PRICE.pending = draft;
    priceConfirm(draft);
    const ok = await speak(readBack(draft) || t('priceCardReady'));
    // then one listen for the yes, on this page, if nothing else happened meanwhile
    if (ok && PRICE.pending === draft && S.tab === 'prices' && !S.listening && !flowMode()) { S.listenFor = 'prices'; toggleMic(); }
    return;
  }
  priceStatus(t('priceNotCaught'), 'miss');
  speak(t('priceNotCaught'));
}

// ---- A photographed price list: the paper's rows come back to be checked, then saved one by one.
let photoRows = [];
async function pickedPriceListPhoto(file) {
  if (!file) return;
  const btn = $('#photo-item-btn');
  btn.disabled = true;
  btn.innerHTML = `${icon('camera')}${esc(t('photoReading'))}`;
  try {
    const blob = (await shrinkImage(file)) ?? file;
    const res = await request('/api/prices/from-photo', { method: 'POST', headers: { 'content-type': blob.type || 'image/jpeg' }, body: blob });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { toast(body.message || t('photoReadFailed'), 8000); return; }
    openPhotoItems(body.rows ?? []);
  } catch (e) {
    toast(e?.timeout ? t('err_timeout') : t('photoReadFailed'), 8000);
  } finally {
    btn.disabled = false;
    btn.innerHTML = `${icon('camera')}${esc(t('addFromPhoto'))}`;
    $('#photo-item-file').value = '';
  }
}
function openPhotoItems(rows) {
  photoRows = rows;
  $('#photo-items-title').textContent = t('photoCheckTitle');
  $('#photo-items-sub').textContent = rows.length ? t('photoCheckLede') : t('photoNone');
  $('#photo-items-rows').innerHTML = rows.map((r, i) => `<div class="photo-row${r.serviceId ? ' photo-known' : ''}">
      <input type="checkbox" data-pp-tick="${i}" checked aria-label="${esc(t('save'))}">
      <input type="text" value="${esc(r.name)}" maxlength="40" data-pp-name="${i}" lang="${esc(r.lang)}">
      <input type="number" value="${esc(String(r.price))}" min="1" inputmode="numeric" data-pp-price="${i}">
      <span class="photo-unit">${r.unit ? esc(`/ ${r.unit}`) : ''}</span>
      ${r.serviceId ? `<span class="photo-tag">${esc(t('photoPriceChange', { name: r.listedAs, price: num(r.now) }))}</span>` : ''}
    </div>`).join('');
  const save = $('#photo-items-save');
  save.hidden = !rows.length;
  save.innerHTML = `${icon('check')}${esc(t('save'))}`;
  $('#photo-items').showModal();
}
// Each ticked row goes through the same owner-only save as a typed item: new ones are added
// (name in all five languages, unit and all), known ones become a price change.
async function savePhotoItems() {
  const btn = $('#photo-items-save');
  let added = 0, changed = 0, skipped = 0;
  for (const [i, r] of photoRows.entries()) {
    if (!$(`[data-pp-tick="${i}"]`)?.checked) continue;
    const name = $(`[data-pp-name="${i}"]`).value.trim();
    const price = Math.round(Number($(`[data-pp-price="${i}"]`).value));
    if (!name || !(price > 0)) { skipped++; continue; }
    const d = r.serviceId ? { intent: 'set_price', serviceId: r.serviceId, price }
      : { intent: 'add_service', name, price, unit: r.unit, names: { ...r.names, [r.lang]: name } };
    const reply = await commitTap(d, btn);
    if (!reply) { skipped++; continue; }
    if (r.serviceId) changed++; else added++;
  }
  $('#photo-items').close();
  renderPrices();
  toast(t('photoSaved', { added, changed }) + (skipped ? ` (${skipped}×)` : ''), 8000);
}

function editPrice(btn) {
  const s = serviceById(btn.dataset.priceOf);
  const input = document.createElement('input');
  Object.assign(input, { type: 'number', min: 1, inputMode: 'numeric', value: s.price, className: 'rate-input' });
  input.setAttribute('aria-label', t('priceOf', { name: serviceName(s) }));
  btn.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  // Back to the price button afterwards, so the keyboard stays where it was
  const refocus = (move) => { renderPrices(); if (move) $(`#prices-table [data-price-of="${s.id}"]`)?.focus(); };
  const finish = async (keep, move) => {
    if (done) return;
    done = true;
    const price = Math.round(Number(input.value));
    // Nothing is free: an empty box or 0 puts the old price back
    if (keep && input.value !== '' && price >= 1 && price !== s.price) {
      await commitTap({ intent: 'set_price', serviceId: s.id, price });
    }
    refocus(move);
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true, true); }
    if (e.key === 'Escape') { e.preventDefault(); finish(false, true); }
  });
  input.addEventListener('blur', () => finish(true, false));
}

const greeting = () => { const h = new Date().getHours(); return t(h < 12 ? 'goodMorning' : h < 17 ? 'goodAfternoon' : 'goodEvening'); };

// Orders' line under the title: how many are in progress, or with a tailor filter, "Ravi: 3 orders"
function ordersSub() {
  const x = S.tailorFilter && S.tailorFilter !== 'none' ? tailors().find((y) => String(y.id) === S.tailorFilter) : null;
  if (!x) return t('ordersSub', { open: S.data.orders.filter(isOpen).length });
  const n = S.data.orders.filter(ORDER_FILTERS[S.orderFilter]).filter(byTailor).length;
  return t(n === 1 ? 'tailorSub1' : 'tailorSub', { name: x.name, n });
}

// The title says the tab, except on Home, which greets with the date under it.
function renderHeader() {
  const counter = S.tab === 'counter';
  $('#page-title').textContent = S.tab === 'home' ? greeting() : t(S.tab);
  const shop = S.data?.shop?.name;
  $('#page-sub').textContent = S.tab === 'home' ? [shop, longToday()].filter(Boolean).join(' · ') : counter ? longToday() : S.data && S.tab === 'orders' ? ordersSub() : '';
  $('#shop-name').hidden = !shop;
  $('#shop-name').textContent = shop ?? '';
  $('#side-account').hidden = !shop;
  $('#money-today').hidden = !counter || !S.data;
  // On the Counter the mic's own language button is the one to use
  $('#lang-wrap').hidden = counter;
  // The browser tab and a screen reader say which page of which shop this is
  document.title = [t(S.tab), shop, 'VyapariHelp'].filter(Boolean).join(' · ');
}

// Each tab has its own address (/orders; Home is /), so Back and Forward move between tabs and a refresh stays put.
// An old link with #orders still opens the tab, and the address is put the new way.
const TABS = ['home', 'counter', 'assistant', 'orders', 'customers', 'prices', 'supplies', 'settings'];
const tabFromHash = () => {
  const old = location.hash.slice(1);
  if (TABS.includes(old)) return old;
  const p = location.pathname.slice(1);
  return p === '' ? 'home' : TABS.includes(p) ? p : null;
};
const tabPath = (tab) => (tab === 'home' ? '/' : `/${tab}`);

function showTab(tab, { history: how = 'push' } = {}) {
  if (!TABS.includes(tab)) tab = 'home';
  const changed = S.tab !== tab;
  if (changed && S.tab === 'counter' && S.draft && $('#draft-form')) { readDraft(); keepDraft(); }
  S.tab = tab;
  hideToast();
  if (changed) hush();
  $('#lang-menu').hidden = true;
  $$('.tabs [data-tab]').forEach((x) => { if (x.dataset.tab === tab) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
  $$('.tab-panel').forEach((p) => { p.hidden = p.id !== `tab-${tab}`; });
  const at = tabPath(tab) + location.search;
  if (location.hash && TABS.includes(location.hash.slice(1))) history.replaceState(null, '', at); // an old #tab address, put the new way
  else if (how !== 'none' && location.pathname !== tabPath(tab)) history[how === 'replace' ? 'replaceState' : 'pushState'](null, '', at);
  $('.app').dataset.tab = tab;
  if (tab === 'assistant') renderAgent(); else agentStop(); // the assistant listens only while its page is open
  if (tab === 'supplies') loadSupplies();
  if (tab !== 'counter') counterStop();
  renderHeader();
  renderDraftBar();
  window.scrollTo({ top: 0 });
}

// ---------------------------------------------------------------- supplies
// What the shop buys to do its work (thread, engine oil, rice by the bag) from partner sellers, who deliver
// and collect on delivery, and pay VyapariHelp a commission on the sale. Said, typed, tapped or suggested
// from the shop's own orders ("running low"); each order is followed from sent to delivered.
const SUP = { data: null, cart: new Map(), pay: 'upi', said: '', busy: false, drawn: false };
const supplyById = (id) => SUP.data?.items.find((i) => i.id === Number(id));
const supplyName = (it) => it?.names?.[S.lang] || it?.names?.en || '';
const sellerById = (id) => SUP.data?.sellers.find((s) => s.id === Number(id));
setInterval(async () => {
  if (S.tab !== 'supplies' || document.visibilityState !== 'visible' || SUP.busy) return;
  if (!SUP.data?.orders?.some((o) => ['placed', 'accepted', 'out'].includes(o.status))) return;
  try { SUP.data = await api('/api/supplies'); renderSupplies(); } catch { /* the next look will try again */ }
}, 10000);
// Skeleton loading: until Supplies is first drawn, it shows the shape of the sellers and their list
// (written in index.html, kept here to show again if the first look failed) and is aria-busy
const SUP_SKELETON = Object.fromEntries(['from', 'list', 'cart', 'orders'].map((k) => [k, $(`#supplies-${k}`).innerHTML]));
async function loadSupplies() {
  const first = !SUP.drawn;
  const busy = (on) => {
    if (on) $('#tab-supplies').setAttribute('aria-busy', 'true'); else $('#tab-supplies').removeAttribute('aria-busy');
    $('#sk-status').textContent = on ? t('loading') : '';
    if (on) for (const [k, html] of Object.entries(SUP_SKELETON)) $(`#supplies-${k}`).innerHTML = html;
    if (on) $('#supplies-bar').hidden = true;
  };
  if (first) busy(true);
  try { SUP.data = await api('/api/supplies'); } catch (e) {
    if (first && !SUP.drawn) { busy(false); for (const k of Object.keys(SUP_SKELETON)) $(`#supplies-${k}`).innerHTML = ''; }
    toast(problemText(e)); return;
  }
  if (first) busy(false);
  renderSupplies();
}
function addToCart(id, qty = 1) {
  const n = Math.max(0, Math.min(999, (SUP.cart.get(Number(id)) ?? 0) + qty));
  if (n) SUP.cart.set(Number(id), n); else SUP.cart.delete(Number(id));
}
// "Black thread (reel)" -> name "Black thread", unit "reel": the unit is shown small under the name
const supplyParts = (it) => { const n = supplyName(it); const m = n.match(/^(.*?)\s*[(（]([^)）]+)[)）]\s*$/); return m ? { name: m[1], unit: m[2] } : { name: n, unit: '' }; };
// A soft colour per item, the same each time, so the list is easy to scan
const SUPPLY_TINTS = ['wine', 'ready', 'owed', 'late', 'ink'];
const supplyTint = (it) => SUPPLY_TINTS[[...String(it.key ?? it.id)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % SUPPLY_TINTS.length];
// A drawing of the item where there is one, else its first letter
const supplyMark = (it) => { const svg = supplyIcon(it.key); return `<span class="sup-mark t-${supplyTint(it)}" aria-hidden="true">${svg ? `<svg viewBox="0 0 24 24">${svg}</svg>` : esc([...supplyParts(it).name.trim()][0] ?? '')}</span>`; };
// No partner seller for this shop yet: "Supplies coming soon for Tailor shop", in the screen's language
const suppliesSoonText = () => { const k = SUP.data?.kind ?? S.data?.business?.name ?? {}; return t('suppliesSoonFor', { kind: k[S.lang] || k.en || '' }); };
const initials = (name) => String(name ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase();
function renderSupplies() {
  const d = SUP.data;
  if (!d) return;
  SUP.drawn = true; // (no skeleton from now on: loadSupplies)
  if (!d.items.length) {
    $('#supplies-from').innerHTML = `<p class="muted sup-soon">${esc(suppliesSoonText())}</p>`;
    for (const id of ['#supplies-low', '#supplies-cart', '#supplies-list', '#supplies-orders', '#supplies-bar']) $(id).hidden = true;
    $('#supply-form').hidden = true;
    return;
  }
  $('#supply-form').hidden = false;
  for (const id of ['#supplies-cart', '#supplies-list', '#supplies-orders']) $(id).hidden = false;
  const money = (n) => `₹${num(n)}`;
  // Who delivers: the partner seller, with how the shop can pay
  $('#supplies-from').innerHTML = d.sellers.map((s) => `<div class="sup-seller"><span class="sup-avatar" aria-hidden="true">${esc(initials(s.name))}</span>
    <span class="sup-seller-text"><strong>${esc(s.name)}</strong><span>${esc(s.area)}</span></span>
    <span class="sup-pays">${['payUpi', 'payCod'].map((k) => `<span class="sup-chip">${icon(k === 'payUpi' ? 'wallet' : 'bag')}${esc(t(k))}</span>`).join('')}</span></div>`).join('');
  const stepper = (id, qty) => `<span class="qty-step"><button type="button" data-supply-qty="${id}" data-d="-1" aria-label="−">−</button><output>${qty}</output><button type="button" data-supply-qty="${id}" data-d="1" aria-label="+">+</button></span>`;
  // Running low: from the shop's own orders of the last two weeks
  const low = d.low.filter((l) => supplyById(l.supplyId));
  $('#supplies-low').hidden = !low.length;
  $('#supplies-low').innerHTML = low.length ? `<div class="sup-head">${icon('alert')}<h2>${esc(t('suppliesLow'))}<small>${esc(t('suppliesLowWhy'))}</small></h2></div>
    <div class="sup-low-list">${low.map((l) => {
    const it = supplyById(l.supplyId);
    const inCart = SUP.cart.has(it.id);
    return `<div class="sup-low">${supplyMark(it)}<span class="sup-low-text"><strong>${esc(supplyParts(it).name)} × ${l.qty}</strong><span>${money(it.price * l.qty)}</span></span>
      ${inCart ? `<span class="sup-added">${icon('check')}</span>` : `<button type="button" class="btn small primary" data-supply-add="${it.id}" data-q="${l.qty}">${icon('plus')}<span>${esc(t('suppliesAdd'))}</span></button>`}</div>`;
  }).join('')}</div>` : '';
  // The price list: a tile per item, "Add" until it is in the order, then how many. Each item comes from the
  // seller with the lowest price for it (see catalogFor in market.js); with more than one seller, the tile says whose.
  const several = d.sellers.length > 1;
  $('#supplies-list').innerHTML = `<div class="sup-head">${icon('tag')}<h2>${esc(t('suppliesAll'))}</h2></div><div class="sup-grid">${d.items.map((it) => {
    const qty = SUP.cart.get(it.id) ?? 0;
    const { name, unit } = supplyParts(it);
    const from = several ? sellerById(it.sellerId)?.name : '';
    return `<div class="sup-item${qty ? ' in' : ''}">${supplyMark(it)}
      <div class="sup-item-text"><strong>${esc(name)}</strong>${[unit, from].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join('')}</div>
      <div class="sup-item-foot"><b class="sup-price" data-unit="${unit ? esc(` / ${unit}`) : ''}">${money(it.price)}</b>${qty ? stepper(it.id, qty)
        : `<button type="button" class="btn small sup-add" data-supply-qty="${it.id}" data-d="1">${icon('plus')}<span>${esc(t('suppliesAdd'))}</span></button>`}</div></div>`;
  }).join('')}</div>`;
  // The order being made
  const lines = [...SUP.cart].map(([id, qty]) => ({ it: supplyById(id), qty })).filter((l) => l.it);
  const total = lines.reduce((n, l) => n + l.it.price * l.qty, 0);
  const count = lines.reduce((n, l) => n + l.qty, 0);
  $('#supplies-cart').classList.toggle('has', lines.length > 0);
  $('#supplies-cart').innerHTML = `<div class="sup-head">${icon('bag')}<h2>${esc(t('suppliesCart'))}</h2>${count ? `<span class="sup-count">${count}</span>` : ''}</div>${lines.length ? `
    <div class="sup-lines">${lines.map((l) => `<div class="cart-line">${supplyMark(l.it)}<span class="cl-name">${esc(supplyParts(l.it).name)}<small>${l.qty} × ${money(l.it.price)}</small></span><span class="cl-amt">${money(l.it.price * l.qty)}</span></div>`).join('')}</div>
    <div class="cart-total"><span>${esc(t('suppliesTotal'))}</span><span>${money(total)}</span></div>
    <div class="pay-pick" role="group" aria-label="${esc(t('suppliesPay'))}">${['upi', 'cod'].map((p) => `<button type="button" class="seg${SUP.pay === p ? ' on' : ''}" data-supply-pay="${p}" aria-pressed="${SUP.pay === p}">${icon(p === 'upi' ? 'wallet' : 'bag')}<span>${esc(t(p === 'upi' ? 'payUpi' : 'payCod'))}</span></button>`).join('')}</div>
    <button type="button" class="btn primary sup-place" id="supply-place"${SUP.busy ? ' disabled' : ''}>${icon('send')}<span>${esc(t('suppliesPlace'))}</span><b>${money(total)}</b></button>`
    : `<div class="sup-empty">${icon('bag')}<p>${esc(t('suppliesEmptyCart'))}</p></div>`}`;
  renderSupplyBar(count, total);
  // Orders already sent, and where each one is: four named steps
  const STEP = ['placed', 'accepted', 'out', 'delivered'];
  const when = (ms) => new Date(ms).toLocaleString(LANGS[S.lang]?.locale ?? 'en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  $('#supplies-orders').innerHTML = `<div class="sup-head">${icon('orders')}<h2>${esc(t('suppliesOrders'))}</h2></div>${d.orders.length ? d.orders.map((o) => {
    const at = STEP.indexOf(o.status);
    const off = o.status === 'cancelled';
    return `<div class="supply-order st-${o.status}">
      <div class="so-head"><span class="so-title"><strong>${esc(sellerById(o.sellerId)?.name ?? '')}</strong><small>#${o.id}${o.createdAt ? ` · ${esc(when(o.createdAt))}` : ''} · ${esc(t(o.pay === 'upi' ? 'payUpi' : 'payCod'))}</small></span>
        <span class="so-right"><b>${money(o.total)}</b><span class="so-chip">${esc(t(`supplyStatus_${o.status}`))}</span></span></div>
      <div class="so-items">${o.items.map((i) => `<span>${supplyIcon(i.key) ? `<svg viewBox="0 0 24 24" aria-hidden="true">${supplyIcon(i.key)}</svg>` : ''}${esc(i.names?.[S.lang] || i.name)} <b>× ${i.qty}</b></span>`).join('')}</div>
      ${off ? '' : `<ol class="so-steps">${STEP.map((s, i) => `<li class="${i < at ? 'done' : i === at ? 'now' : ''}"><span class="dot">${i <= at ? icon('check') : ''}</span><span class="lbl">${esc(t(`supplyStatus_${s}`))}</span></li>`).join('')}</ol>`}
      ${o.status === 'placed' ? `<div class="so-actions"><button type="button" class="btn small" data-supply-cancel="${o.id}">${icon('x')}<span>${esc(t('suppliesCancel'))}</span></button></div>` : ''}</div>`;
  }).join('') : `<div class="sup-empty">${icon('inbox')}<p>${esc(t('suppliesNone'))}</p></div>`}`;
}
// On a phone the order comes after the price list. While the list is scrolled, a bar just above the tab bar
// keeps it in reach: how many things and the total, and the way to the order (how to pay, Place order).
// It steps aside while the order itself is on the screen (wireSupplies), and is not there at all on a wide
// screen, where the order stays beside the list (style.css). Its words are only changed when they change,
// so a screen reader hears each new count once.
function renderSupplyBar(count, total) {
  const bar = $('#supplies-bar');
  bar.hidden = !count;
  if (!count) return;
  const what = count === 1 ? t('itemsCount1') : t('itemsCount', { n: count });
  const sum = `₹${num(total)}`;
  if ($('#supplies-bar-total').textContent !== sum) $('#supplies-bar-total').textContent = sum;
  if ($('#supplies-bar-count').textContent !== what) $('#supplies-bar-count').textContent = what;
}
// "Review order": the order is brought into view, whole if it fits (else with Place order in sight), and the
// focus goes to its heading, so a screen reader starts at "Your order" and goes on to its lines, how to pay and Place order
function showSupplyCart() {
  const cart = $('#supplies-cart');
  const room = $('.side').getBoundingClientRect().top - $('.top').getBoundingClientRect().bottom;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  cart.scrollIntoView({ behavior: still ? 'instant' : 'smooth', block: cart.getBoundingClientRect().height <= room ? 'start' : 'end' });
  const head = $('.sup-head h2', cart);
  if (head) { head.tabIndex = -1; head.focus({ preventScroll: true }); }
}
// "2 reels black thread, one packet hooks": read against the seller's price list, and added to the order
async function supplyHeard(text) {
  const said = String(text ?? '').trim();
  if (!said) return;
  $('#supply-input').value = '';
  // "Yes" / "place the order" sends what is in the order; "no" empties it. Nothing is sent without that yes.
  const answer = supplyAnswer(said);
  if (answer === 'yes') { await placeSupplies(); return; }
  if (answer === 'no') {
    SUP.cart.clear(); SUP.said = '';
    $('#supplies-heard').textContent = t('suppliesCleared');
    speak(t('suppliesCleared'));
    renderSupplies();
    return;
  }
  let out;
  try { out = await api('/api/supplies/understand', { text: said }); } catch (e) { toast(problemText(e)); return; }
  if (!out.lines.length) { $('#supplies-heard').textContent = t('suppliesNotHeard'); return; }
  for (const l of out.lines) addToCart(l.supplyId, l.qty);
  SUP.said = [SUP.said, said].filter(Boolean).join(' · ');
  $('#supplies-heard').textContent = t('suppliesHeard', { items: out.lines.map((l) => `${supplyName(supplyById(l.supplyId))} × ${l.qty}`).join(', ') });
  renderSupplies();
  // said into the mic: the order is read back, and the yes listened for
  if (S.listenFor === 'supplies' && !flowMode()) { const told = speak(supplyCartSaid()); told?.then?.((ok) => { if (ok) listenForSupplyYes(); }); }
}
async function placeSupplies() {
  if (SUP.busy || !SUP.cart.size) return;
  SUP.busy = true;
  renderSupplies();
  try {
    const out = await api('/api/supply-orders', { lines: [...SUP.cart].map(([supplyId, qty]) => ({ supplyId, qty })), pay: SUP.pay, said: SUP.said });
    const names = [...new Set(out.orders.filter((o) => out.ids.includes(o.id)).map((o) => sellerById(o.sellerId)?.name))].join(', ');
    SUP.data = out; SUP.cart.clear(); SUP.said = '';
    toast(t('suppliesPlaced', { seller: names }));
    speak(t('suppliesPlaced', { seller: names }));
    $('#supplies-heard').textContent = '';
  } catch (e) { toast(problemText(e)); }
  SUP.busy = false;
  renderSupplies();
}
function wireSupplies() {
  $('#supply-form').addEventListener('submit', (e) => { e.preventDefault(); supplyHeard($('#supply-input').value); });
  $('#supply-mic').addEventListener('click', () => {
    S.listenFor = 'supplies';
    if (flowMode()) { flowFocus($('#supply-input')); return; }
    toggleMic();
  });
  $('#tab-supplies').addEventListener('click', async (e) => {
    const q = e.target.closest('[data-supply-qty]');
    if (q) { addToCart(q.dataset.supplyQty, Number(q.dataset.d)); renderSupplies(); return; }
    const add = e.target.closest('[data-supply-add]');
    if (add) { addToCart(add.dataset.supplyAdd, Number(add.dataset.q) || 1); renderSupplies(); return; }
    const pay = e.target.closest('[data-supply-pay]');
    if (pay) { SUP.pay = pay.dataset.supplyPay; renderSupplies(); return; }
    if (e.target.closest('#supply-place')) { placeSupplies(); return; }
    if (e.target.closest('#supplies-bar-go')) { showSupplyCart(); return; }
    const cancel = e.target.closest('[data-supply-cancel]');
    if (cancel) {
      try { SUP.data = await api(`/api/supply-orders/${Number(cancel.dataset.supplyCancel)}`, { status: 'cancelled' }, 'PATCH'); } catch (err) { toast(problemText(err)); }
      renderSupplies();
    }
  });
  // The bar steps aside once the order is on the screen above the tab bar (and the bar's own place)
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([seen]) => { $('#supplies-bar').classList.toggle('away', seen.isIntersecting); }, { rootMargin: '0px 0px -150px 0px' })
      .observe($('#supplies-cart'));
  }
}

// ---------------------------------------------------------------- the assistant
// A conversation: speak, it answers aloud and listens again, until "stop". It looks things up, and
// what it is asked to add or change it reads back first; a yes (said, or tapped) saves it.
// state: idle, listening (the mic is open), hearing (a voice has begun), writing (its words are being
// written down), thinking (the assistant is working: steps holds what it has done so far), speaking, paused.
const AG = { log: [], pending: null, cards: null, busy: false, on: false, state: 'idle', rec: null, silent: 0, steps: [], stops: 0 };
// "Stop", in any language and however the recogniser spelt it (see answers.js): the conversation ends on it
const agentStopSaid = (text) => stopSaid(text);
// Nothing said for this long after it is ready to listen, and it stops listening and says so
const SILENCE_MS = 4000;

// "Send Lakshmi's bill" to the assistant: the links are made on the server, and the tap that opens WhatsApp
// (a browser opens it only from a tap, never from a voice) sits in the answer; with no phone, the links are copied.
function agentBillChip(r) {
  const o = orderById(r.orderId);
  if (!o) return '';
  const text = shareText(o, r.bill);
  // With no number saved, WhatsApp still opens with the bill and asks whom to send it to; the links can be copied too
  return `<a class="chip wa" href="${waLink(r.bill.phone, text)}" target="_blank" rel="noopener">${icon('chat')}${esc(t('openWhatsApp'))}</a>${phone10(r.bill.phone) ? ''
    : `<button type="button" class="chip" data-agent-copy="${esc(text)}">${icon('link')}${esc(t('copyLinks'))}</button>`}`;
}
// What a turn saved, as something to tap: the order or the customer opens, so it can be seen.
function agentRefs(refs) {
  const made = (refs ?? []).map((r) => (r.bill ? agentBillChip(r)
    : r.supplies ? `<button type="button" class="chip" data-open-supplies>${icon('check')}${esc(t('openSupplies'))}${r.supplyOrderIds?.length ? ` #${r.supplyOrderIds.map(Number).join(', #')}` : ''}</button>`
    : r.orderId ? `<button type="button" class="chip" data-open-order="${Number(r.orderId)}">${icon('check')}${esc(t('openOrder'))} #${Number(r.orderId)}</button>`
    : r.customerId ? `<button type="button" class="chip" data-open-customer="${Number(r.customerId)}">${icon('check')}${esc(customerById(r.customerId)?.name ?? t('customer'))}</button>`
      : `<span class="chip saved-line">${icon('check')}${esc(r.line ?? '')}</span>`));
  return made.length ? `<span class="agent-refs">${made.join('')}</span>` : '';
}
// What the assistant did on the way to its answer, one short line each: the person's own words and
// the shop's own names, so it can be seen that the answer came from the shop's books.
const AGENT_STEP_ICON = { search_customers: 'search', customer_details: 'users', list_orders: 'orders', order_details: 'orders', shop_summary: 'wallet', price_of: 'wallet', send_bill: 'chat', confirm_save: 'check', cancel_pending: 'x',
  supplies_catalog: 'bag', supply_orders: 'bag', order_supplies: 'bag', cancel_supply_order: 'bag' };
function agentStepText(s) {
  const n = s.count ?? 0;
  if (s.tool === 'search_customers') return s.query ? t('agentDidFind', { q: s.query, n }) : t('agentDidCustomers', { n });
  if (s.tool === 'list_orders') return s.query ? t('agentDidOrdersFor', { q: s.query, n }) : t('agentDidOrders', { n });
  if (s.tool === 'shop_summary') return t('agentDidSummary');
  if (s.tool === 'price_of' && !s.failed) return t('agentDidPrice');
  if (s.tool === 'send_bill' && !s.failed) return t('agentDidBill', { id: s.orderId });
  if (s.tool === 'confirm_save') return t(s.saved ? 'agentDidSave' : 'agentDidNotSave');
  if (s.tool === 'cancel_pending') return t('agentDidCancel');
  if (s.tool === 'supplies_catalog') return t(s.failed ? 'agentDidNoSupplies' : 'agentDidSupplies', { n });
  if (s.tool === 'supply_orders') return t(s.failed ? 'agentDidNoSupplies' : 'agentDidSupplyOrders', { n });
  if (s.failed) return t('agentDidAsk');
  if (s.tool === 'customer_details') return t('agentDidCustomer', { name: s.name });
  if (s.tool === 'order_details') return t('agentDidOrder', { id: s.orderId });
  return t('agentDidPrepare');
}
const agentSteps = (steps) => (steps ?? []).map((s) => `<span class="agent-step${s.failed ? ' failed' : ''}">${icon(AGENT_STEP_ICON[s.tool] ?? 'pencil')}${esc(agentStepText(s))}</span>`).join('');
// The reply as it is being said: the sentence in the voice's mouth is lit, what is still to come is faint
function agentWords(m) {
  if (m.who !== 'bot' || m.part == null || !m.parts?.length) return esc(m.text);
  return m.parts.map((p, i) => `<span class="${i < m.part ? 'said' : i === m.part ? 'saying' : 'to-say'}">${esc(m.text.slice(p.start, p.end))}</span>`).join('');
}
// "Heard in Telugu + English": the language the voice was heard in, under what was said
const heardIn = (h) => (h?.lang && LANGS[h.lang] ? t('agentHeardIn', { lang: h.mixed && h.lang !== 'en' ? `${LANGS[h.lang].label} + English` : LANGS[h.lang].label }) : '');
const AGENT_FLOW = [['agentFlowHear', 'mic'], ['agentFlowKnow', 'pencil'], ['agentFlowSay', 'speaker']];
const AGENT_AT = { listening: 0, hearing: 0, writing: 0, thinking: 1, speaking: 2 };
function agentLine(m) {
  if (m.who === 'me') {
    return `<p class="agent-msg me">${esc(m.text)}</p>${m.spoken && heardIn(m.heard) ? `<div class="agent-note me">${icon('mic')}${esc(heardIn(m.heard))}</div>` : ''}`;
  }
  return `${m.steps?.length ? `<div class="agent-note bot">${agentSteps(m.steps)}</div>` : ''}
    <p class="agent-msg bot${m.problem ? ' problem' : ''}"${m.lang ? ` lang="${m.lang}"` : ''}>${agentWords(m)}${agentRefs(m.refs)}</p>`;
}
function renderAgent() {
  const ready = Boolean(S.data?.features?.agent);
  $('#agent-lede').textContent = ready ? t('agentHello') : '';
  // Not here today: a card says so kindly, says what still works, and leads to the Counter
  if (!ready) {
    if (!document.getElementById('notice-assistant-off')) {
      const resting = Boolean(S.data?.features?.resting?.agent) && S.agentOff !== 'limit';
      showNotice('assistant', { key: 'off', kind: 'assistant', title: t('nAssistantTitle'), body: t(resting ? 'err_agent_slow' : S.agentOff === 'limit' ? 'nAssistantLimitBody' : 'nAssistantOffBody2'),
        hint: S.agentOff === 'limit' || resting ? '' : t('nAssistantOwnerHint2'), action: { label: t('nGoCounter'), run: () => showTab('counter') } });
    }
  } else hideNotice('assistant', 'off');
  $('#agent-new').textContent = t('agentNew');
  $('#agent-new').hidden = !AG.log.length;
  $('#agent-input').placeholder = t('agentType');
  $('#agent-send').textContent = t('agentSend');
  const log = $('#agent-log');
  // While it works, what it has done so far shows under what was said, with a row of dots for the answer to come
  const working = AG.busy ? `${AG.steps.length ? `<div class="agent-note bot">${agentSteps(AG.steps)}</div>` : ''}<div class="agent-wait agent-wait-sk" aria-hidden="true"><span class="agent-wait-dots"><i></i><i></i><i></i></span><span class="sk" style="--w:92%"></span><span class="sk" style="--w:60%"></span></div>` : '';
  log.innerHTML = AG.log.length
    ? AG.log.map(agentLine).join('') + working
    : `<div class="agent-tries">${['agentTry1', 'agentTry2', 'agentTry3', 'agentTry4'].map((k) => `<button type="button" class="chip" data-agent-try${ready ? '' : ' disabled'}>${esc(t(k))}</button>`).join('')}</div>`;
  log.scrollTop = log.scrollHeight;
  // The stage: where it is between hearing and answering
  $('#tab-assistant .agent').classList.toggle('talking', AG.log.length > 0);
  const stage = $('#agent-stage');
  stage.dataset.state = AG.state;
  if (!['listening', 'hearing'].includes(AG.state)) stage.style.setProperty('--level', '0');
  const at = AGENT_AT[AG.state] ?? -1;
  $('#agent-flow').innerHTML = AGENT_FLOW.map(([label, ic], i) => `<li class="${i === at ? 'on' : i < at ? 'done' : ''}"${i === at ? ' aria-current="step"' : ''}>${icon(i < at ? 'check' : ic)}<span>${esc(t(label))}</span></li>`).join('');
  const pend = $('#agent-pending');
  pend.hidden = !AG.pending?.length;
  // A supplies order waiting is shown as the order it will be: each thing, how many, the seller's price, the total and how it is paid
  const cards = AG.cards ?? [];
  const lines = (AG.pending ?? []).filter((l, i) => !cards[i]);
  const onlySupplies = Boolean(AG.pending?.length) && !lines.length;
  pend.innerHTML = AG.pending?.length ? `<h3>${esc(t('agentToSave'))}</h3>${cards.filter(Boolean).map(agentSupplyCard).join('')}${lines.length ? `<ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
    <div class="actions"><button type="button" class="btn primary small" data-agent-answer="yes" ${AG.busy ? 'disabled' : ''}>${icon('check')}${esc(t(onlySupplies ? 'agentYesOrder' : 'agentYes'))}</button>
    <button type="button" class="btn small" data-agent-answer="no" ${AG.busy ? 'disabled' : ''}>${esc(t('agentNo'))}</button></div>` : '';
  const mic = $('#agent-mic');
  mic.disabled = !ready;
  mic.setAttribute('aria-pressed', String(AG.on));
  mic.classList.toggle('hearing', ['listening', 'hearing'].includes(AG.state));
  $('#agent-mic-label').textContent = t(AG.on ? 'agentStop' : 'agentStart');
  // While it talks with the microphone open, it says so: a voice cuts it short
  const cutIn = AG.on && Boolean(S.data?.features?.sarvam);
  $('#agent-status').textContent = t({ listening: 'agentListening', hearing: 'agentHearing', writing: 'agentWriting', thinking: 'agentThinking',
    speaking: cutIn ? 'agentSpeakingCut' : 'agentSpeaking', paused: 'agentPaused' }[AG.state] ?? 'agentIdle');
  $('#agent-send').disabled = !ready || AG.busy;
}
const agentState = (state) => { AG.state = state; if (S.tab === 'assistant') renderAgent(); };
function agentSupplyCard(c) {
  const money = (n) => `₹${num(n)}`;
  return `<div class="agent-supply" data-supply-card>
    <div class="as-head">${icon('bag')}<span>${esc(t('agentSupplyFrom', { seller: c.seller }))}</span></div>
    <div class="as-lines">${c.items.map((it) => { const { name, unit } = supplyParts(it); return `<div class="cart-line">${supplyMark(it)}<span class="cl-name">${esc(name)}<small>${it.qty}${unit ? ` ${esc(unit)}` : ''} × ${money(it.price)}</small></span><span class="cl-amt">${money(it.amount)}</span></div>`; }).join('')}</div>
    <div class="cart-total"><span>${esc(t('suppliesTotal'))}</span><span>${money(c.total)}</span></div>
    <div class="as-pay">${icon(c.pay === 'upi' ? 'wallet' : 'bag')}${esc(t(c.pay === 'upi' ? 'payUpi' : 'payCod'))}</div></div>`;
}
// The ring around the mic moves with the voice it hears: the proof, on the screen, that it is listening
function agentLevel(level, voiced) {
  $('#agent-stage')?.style.setProperty('--level', Math.min(1, level * 2.4).toFixed(3));
  if (voiced && AG.state === 'listening') agentState('hearing');
}

// One turn of the conversation, sent to the server. It answers a line at a time, each one a JSON
// object: every step the assistant takes as it takes it, then the answer. onStep is told each step.
async function agentTurn(payload, onStep, tries = 0) {
  const res = await request('/api/assistant/messages', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...payload, stream: true }) });
  if (!res.ok || !res.body || !/ndjson/.test(res.headers.get('content-type') ?? '')) {
    const whole = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(whole.error || String(res.status)), { body: whole, status: res.status });
    return whole; // the whole answer at once
  }
  let done = null, problem = null, rest = '';
  const take = (line) => {
    if (!line.trim()) return;
    let o;
    try { o = JSON.parse(line); } catch { return; }
    if (o.step) onStep?.(o.step); else if (o.done) done = o.done; else if (o.error) problem = o.error;
  };
  try {
    const reader = res.body.getReader();
    const utf8 = new TextDecoder();
    for (;;) {
      const { value, done: ended } = await reader.read();
      if (value) {
        rest += utf8.decode(value, { stream: true });
        const lines = rest.split('\n');
        rest = lines.pop();
        lines.forEach(take);
      }
      if (ended) break;
    }
    take(rest);
  } catch (e) {
    if (isTimeout(e)) throw timedOut('/api/assistant/messages');
    throw Object.assign(e, { offline: true }); // the line dropped in the middle of the answer
  }
  if (problem) {
    // A save that needs the owner PIN stops the turn: the PIN is asked for, and the turn is said again
    if (tries < 3 && await pinAsked(problem.status, problem)) return agentTurn(payload, onStep, tries + 1);
    throw Object.assign(new Error(problem.error || 'server_error'), { body: problem, status: problem.status });
  }
  if (!done) throw Object.assign(new Error('cut_short'), { offline: true });
  return done;
}

// One turn: what was said goes to the assistant; its answer is shown and spoken.
// spoken: it came in by the microphone (the page then says which language it was heard in).
async function agentSay(text, answer, { wait = true, spoken = false } = {}) {
  text = String(text ?? '').trim();
  if (!text || AG.busy) return;
  AG.busy = true;
  const mine = { who: 'me', text, spoken };
  const stops = AG.stops;
  AG.log.push(mine);
  AG.steps = [];
  agentState('thinking');
  const heardAs = answer ?? (AG.pending?.length ? { save: 'yes', cancel: 'no' }[voiceCommand(text)] : undefined);
  let reply = '', lang = S.lang, problem = false, refs = [], steps = [];
  try {
    const out = await agentTurn({ text, lang: S.lang, today: todayISO(), ...(heardAs ? { answer: heardAs } : {}) },
      (step) => { AG.steps.push(step); if (S.tab === 'assistant') renderAgent(); });
    if (out.state) { S.data = out.state; renderData(); }
    AG.pending = out.pending;
    AG.cards = out.cards ?? null;
    // a supplies order placed or called off here: the Supplies page reads it afresh
    if ((out.refs ?? []).some((r) => r.supplies)) SUP.data = null;
    refs = out.refs ?? [];
    steps = out.steps ?? AG.steps;
    reply = out.reply;
    lang = out.lang || S.lang;
    mine.heard = out.heard ?? null;
  } catch (e) {
    reply = problemText(e);
    problem = true;
    steps = AG.steps;
    // Slow, or resting after a failure: if it is resting, a card says so, and it comes back by itself when it wakes
    if (e?.body?.error === 'agent_slow' || e?.timeout) featuresNow();
  }
  const bot = { who: 'bot', text: reply, lang, problem, refs, steps };
  AG.steps = [];
  AG.busy = false;
  // "New conversation" was tapped while it was working: this answer belongs to the one that was cleared
  if (!AG.log.includes(mine)) { if (S.tab === 'assistant') renderAgent(); return { done: Promise.resolve() }; }
  AG.log.push(bot);
  announce(reply);
  // Stopped, or the page was left, while it was working: the answer is shown, and not said
  if (stops !== AG.stops) { agentState(AG.state === 'thinking' ? 'idle' : AG.state); return { done: Promise.resolve() }; }
  agentState('speaking');
  const show = () => { if (S.tab === 'assistant') renderAgent(); };
  const done = speak(reply, { lang, onPart: (i, parts) => { bot.parts = parts; bot.part = i; show(); } }).then(() => {
    bot.part = null;
    if (AG.state === 'speaking') agentState(AG.on ? 'listening' : 'idle'); else show();
  });
  if (wait) await done;
  return { done };
}

// Hears one thing said: records until the voice stops, and gives the words. '' when nobody spoke,
// null when there is no microphone to use.
// speaking: the promise of the voice that is talking right now. The microphone is open while it
// talks, the way a person listens while speaking: a voice that keeps going for a third of a second
// cuts the talking off at once and is heard from its first word.
// onLevel(level, voiced): how loud the microphone is right now (0 to 1) and whether a voice has
// begun, many times a second, so the screen can show that it hears. onHeard(): the voice has stopped
// and its words are being written down.
// use: the engine to hear with this once ({ engine, fellFrom, why }), when cloud speech has just failed.
async function agentHear({ speaking = null, onLevel = null, onHeard = null, use = null } = {}) {
  const f = S.data?.features ?? {};
  // Picked afresh each time: the choice when it is ready (Whisper, or the phone chosen outright), else the cloud when
  // the server has it, else the phone. The Counter's big mic hears through here too, so it heals the same way.
  const pick = use ?? speechPick(engineNow());
  if (pick.engine === 'browser') {
    if (!Recognition) return null;
    if (speaking) await speaking;
    return new Promise((resolve) => {
      const rec = new Recognition();
      Object.assign(rec, { continuous: false, interimResults: false, lang: LANGS[S.lang].speech });
      let text = '', done = false, spoke = false;
      const finish = (v) => { if (done) return; done = true; clearTimeout(timer); clearTimeout(quiet); AG.rec = null; resolve(v); };
      rec.onspeechstart = () => { spoke = true; onLevel?.(0.5, true); };
      rec.onspeechend = () => { onLevel?.(0, true); onHeard?.(); };
      rec.onresult = (e) => { text = [...e.results].map((r) => r[0]?.transcript ?? '').join(' ').trim(); };
      rec.onerror = (e) => { if (['not-allowed', 'service-not-allowed', 'audio-capture'].includes(e.error)) finish(null); };
      rec.onend = () => { if (text) S.heardBy = { engine: 'browser', fellFrom: pick.fellFrom ?? null, why: pick.why ?? null }; finish(text); };
      const timer = setTimeout(() => { try { rec.stop(); } catch { finish(text); } }, 15000);
      const quiet = setTimeout(() => { if (!spoke) { try { rec.abort(); } catch { finish(''); } } }, SILENCE_MS); // nobody spoke: a silence
      AG.rec = { stop: () => { try { rec.abort(); } catch { /* already stopped */ } finish(''); } };
      try { rec.start(); } catch { finish(null); }
    });
  }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch { return null; }
  return new Promise((resolve) => {
    let rec = null, chunks = [];
    let guard = Boolean(speaking); // the voice is still talking: only a clear, lasting voice counts
    let started = performance.now();
    let spokeAt = 0, lastLoud = 0, dropped = false, finished = false, meter = null, ctx = null;
    let cand = 0, candLoud = 0; // a sound that may be the person cutting in
    let floor = 12; // what is left of the app's own voice after echo cancelling: followed, not guessed
    const newRec = () => {
      const mine = [];
      const r = new MediaRecorder(stream);
      r.ondataavailable = (e) => { if (e.data.size) mine.push(e.data); };
      r.start();
      rec = r;
      chunks = mine;
    };
    const dropRec = () => {
      if (!rec) return;
      rec.ondataavailable = null;
      rec.onstop = null;
      try { rec.stop(); } catch { /* never started */ }
      rec = null;
    };
    const cleanup = () => {
      clearInterval(meter); clearTimeout(meter);
      stream.getTracks().forEach((tr) => tr.stop());
      ctx?.close().catch(() => {});
      AG.rec = null;
    };
    const finish = () => {
      if (finished) return;
      finished = true;
      const r = rec, mine = chunks;
      if (dropped || !spokeAt || !r) { dropRec(); cleanup(); return resolve(''); }
      r.onstop = async () => {
        cleanup();
        onLevel?.(0, true);
        onHeard?.();
        try {
          const blob = new Blob(mine, { type: r.mimeType || 'audio/webm' });
          // The language chosen at the top is the language heard, as on the Counter; "Any language" lets Sarvam pick
          const got = await transcribeVia(blob, pick.engine, pick);
          if (got.text) S.heardBy = got;
          resolve(got.text);
        } catch (e) {
          // No engine on the server could write it down: this phone hears it once more, after saying so
          const fell = speechFellBack(e, (p, said) => resolve(agentHear({ speaking: said, onLevel, onHeard, use: p })));
          if (fell && !Recognition) { // nothing here can listen either: what was said so far becomes the card, and the box waits
            if (CT.on) counterFinish();
            if (AG.on) { AG.on = false; agentState('idle'); }
          }
          if (!fell || !Recognition) resolve('');
        }
      };
      try { r.stop(); } catch { cleanup(); resolve(''); }
    };
    // The voice finished by itself: from here it is plain listening
    speaking?.then(() => {
      if (!guard || finished) return;
      guard = false;
      started = performance.now();
      if (cand) { spokeAt = cand; lastLoud = performance.now(); } else dropRec();
      if (!rec) newRec();
    });
    if (!guard) newRec();
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Uint8Array(analyser.fftSize);
      meter = setInterval(() => {
        analyser.getByteTimeDomainData(buf);
        let peak = 0;
        for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
        const now = performance.now();
        if (guard) {
          // The echo cancelling leaves only a murmur of the app's own voice. Its level is followed
          // (floor), and a voice clearly above that murmur is the person cutting in. The old fixed bar
          // (30 of 128) was higher than a real voice reaches once echo cancelling and auto gain have
          // pressed it down, so nobody could ever cut in.
          if (!cand) floor = Math.min(45, Math.max(8, floor * 0.9 + peak * 0.1));
          if (peak > Math.max(20, floor * 1.8)) { if (!cand) { cand = now; candLoud = 1; newRec(); } else candLoud++; }
          if (cand && now - cand > 400) {
            if (candLoud >= 2) { guard = false; hush(); spokeAt = cand; lastLoud = now; started = cand; } // cut in: stop talking, keep hearing
            else { dropRec(); cand = 0; candLoud = 0; } // a knock or a cough
          }
          return;
        }
        if (peak > 12) { if (!spokeAt) spokeAt = now; lastLoud = now; }
        onLevel?.(peak / 128, Boolean(spokeAt));
        // a little after the voice stops; give up on silence; never longer than Sarvam takes in one clip
        if ((spokeAt && now - lastLoud > 850) || (!spokeAt && now - started > SILENCE_MS) || now - started > 25000) finish();
      }, 80);
    } catch {
      spokeAt = 1;
      (speaking ?? Promise.resolve()).then(() => { if (!rec) newRec(); meter = setTimeout(finish, 6000); });
    }
    AG.rec = { stop: () => { dropped = true; finish(); } };
  });
}

// Hands-free: listen, answer, listen again. Ends on "stop", a tap, leaving the page, or a silence
// (SILENCE_MS with nothing said once it is ready to listen): it says it stopped, and a tap starts it again.
async function agentLoop() {
  if (flowMode()) { flowFocus($('#agent-input')); return; }
  if (AG.on || AG.busy) return;
  AG.on = true;
  AG.silent = 0;
  hush();
  let speaking = null; // its own voice, still talking: it can be cut in on
  while (AG.on && S.tab === 'assistant' && !document.hidden) {
    if (!speaking) agentState('listening');
    const text = await agentHear({ speaking, onLevel: agentLevel, onHeard: () => { if (AG.on) agentState('writing'); } });
    speaking = null;
    if (!AG.on) break;
    if (text === null) { AG.on = false; agentState('idle'); noticeMic('assistant', 'nMicBlocked2'); return; }
    if (!text) { AG.on = false; agentState('paused'); return; }
    AG.silent = 0;
    if (agentStopSaid(text)) {
      AG.on = false;
      AG.log.push({ who: 'me', text }, { who: 'bot', text: t('agentBye') });
      agentState('idle');
      speak(t('agentBye'));
      return;
    }
    speaking = (await agentSay(text, undefined, { wait: false, spoken: true }))?.done ?? null;
  }
  AG.on = false;
  agentState('idle');
}
function agentStop() {
  if (!AG.on && AG.state === 'idle') return;
  AG.on = false;
  AG.stops++;
  AG.rec?.stop();
  hush();
  AG.state = 'idle';
  if (S.tab === 'assistant') renderAgent();
}
async function agentNew() {
  agentStop();
  AG.log = [];
  AG.pending = null;
  AG.cards = null;
  renderAgent();
  try { await api('/api/assistant/conversation', {}, 'DELETE'); } catch { /* it forgets by itself in half an hour */ }
}
function wireAgent() {
  $('#agent-mic').addEventListener('click', () => (AG.on ? agentStop() : agentLoop()));
  $('#agent-new').addEventListener('click', agentNew);
  $('#agent-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('#agent-input').value;
    $('#agent-input').value = '';
    agentSay(text);
  });
  $('#tab-assistant').addEventListener('click', (e) => {
    const tryIt = e.target.closest('[data-agent-try]');
    if (tryIt) return agentSay(tryIt.textContent);
    const ans = e.target.closest('[data-agent-answer]');
    if (ans) agentSay(ans.textContent.trim() || t(ans.dataset.agentAnswer === 'yes' ? 'agentYes' : 'agentNo'), ans.dataset.agentAnswer);
    if (e.target.closest('[data-open-supplies]')) { showTab('supplies'); return; }
    const copy = e.target.closest('[data-agent-copy]');
    if (copy) navigator.clipboard.writeText(copy.dataset.agentCopy).then(() => toast(t('linkCopied')), () => toast(t('err_share')));
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { agentStop(); counterStop(); } });
}

// ---------------------------------------------------------------- what can I say
// EXAMPLES come in the same order in every language: order, measurements, payment, stage, two questions, order,
// and a long dictation of two dresses (an order with its measurements and notes).
const EXAMPLE_KINDS = ['new_order', 'measurement', 'payment', 'status', 'question', 'question', 'new_order', 'new_order'];
// A shop that is not a tailor's has its own, made from its price list: [kind, sentence] pairs.
const examples = () => S.data?.business?.examples?.[S.lang] ?? EXAMPLES[S.lang].map((ex, i) => [EXAMPLE_KINDS[i], ex]);
function renderExamples() {
  const groups = [];
  examples().forEach(([kind, ex]) => {
    const g = groups.find((x) => x.kind === kind) ?? (groups.push({ kind, list: [] }), groups.at(-1));
    g.list.push(ex);
  });
  $('#examples').innerHTML = groups.map(({ kind, list }) => `<div class="example-group">
    <div class="label">${icon(INTENT_ICON[kind])}${esc(t(kind === 'question' ? 'ask' : kind))}</div>
    <div class="chips">${list.map((ex) => `<button type="button" class="chip">${esc(ex)}</button>`).join('')}</div></div>`).join('');
}

// ---------------------------------------------------------------- an order, a customer, today's money
function sheetHead(title, sub, actions = '') {
  return `<div class="sheet-head">
    <div class="head-text"><h2 id="sheet-title">${title}</h2>${sub ? `<p class="sub">${sub}</p>` : ''}</div>
    <button type="button" class="x-btn" data-close aria-label="${esc(t('close'))}">${icon('x')}</button>
    ${actions ? `<div class="head-actions">${actions}</div>` : ''}
  </div>`;
}

function contactButtons(c, message) {
  if (!phone10(c?.phone)) return '';
  return `<a class="btn small" href="tel:${esc(phone10(c.phone))}">${icon('phone')}${esc(t('call'))}</a>
    <a class="btn small wa" href="${waLink(c.phone, message)}" target="_blank" rel="noopener">${icon('chat')}WhatsApp</a>`;
}

function orderSheet(o, owedAsk) {
  const c = customerById(o.customerId);
  const steps = stagesFor(o.status);
  const at = steps.indexOf(o.status);
  const message = o.status === 'ready' ? t('readyMsg', { name: o.customer, id: o.id }) : t('waGeneric', { name: o.customer, id: o.id });
  return `${sheetHead(`${esc(t('order'))} #${o.id} ${badge(o.status)}`,
    `<button type="button" class="link-btn" data-open-customer="${o.customerId}">${esc(o.customer)}</button><span>${esc(fmtPhone(o.phone))}</span>`,
    `${o.status !== 'cancelled' ? `<button type="button" class="btn small" data-action="edit-order">${icon('pencil')}${esc(t('edit'))}</button>` : ''}${contactButtons(c, message)}`)}
    <div class="sheet-section">
      <h3>${esc(t('stage'))}</h3>
      ${o.status === 'cancelled' ? `<p class="cancelled-note">${esc(t('cancelledNote'))}</p>` : ''}
      <div class="stepper">${steps.map((s, i) => `<button type="button" data-set-stage="${s}" class="${s === o.status ? 'current' : i < at ? 'done' : ''}"${s === o.status ? ' aria-current="step"' : ''}><span class="pip"></span><span class="step-label">${esc(t(`st_${s}`))}</span></button>`).join('')}</div>
      ${owedAsk !== undefined ? `<div class="confirm" role="alert">
        <p>${esc(t('err_still_owed', { balance: num(owedAsk) }))}</p>
        <div class="confirm-actions">
          <button type="button" class="btn primary small" data-action="take-payment">${icon('wallet')}${esc(t('takePayment'))}</button>
          <button type="button" class="btn small" data-action="deliver-anyway">${esc(t('deliverAnyway'))}</button>
        </div></div>` : ''}
    </div>
    <div class="sheet-section">
      <h3>${esc(t('items'))}</h3>
      <div class="lines">
        ${o.items.map((i) => `<div class="line"><span>${esc(lineOf(i))}</span><span class="num">${money(lineTotal(i.qty, i.price))}</span></div>`).join('')}
        ${o.discount > 0 ? `<div class="line"><span>${esc(t('discount'))}</span><span class="num">−${money(o.discount)}</span></div>` : ''}
        <div class="line sum"><span>${esc(t('total'))}</span><span class="num">${money(o.total)}</span></div>
        <div class="line"><span>${esc(t('paid'))}</span><span class="num">${money(o.paid)}</span></div>
        <div class="line big"><span>${esc(t('balance'))}</span><span class="num${owes(o) ? ' owed' : ''}">${money(o.balance)}</span></div>
      </div>
      <div class="line"><span class="muted">${esc(t('readyOn'))}</span><span class="${isLate(o) ? 'late' : ''}">${esc(fmtDate(o.dueDate))}${isLate(o) ? ` <span class="late-tag">${esc(t('late'))}</span>` : ''}</span></div>
      ${o.trialDate ? `<div class="line" data-trial><span class="muted">${esc(t('trialDate'))}</span><span>${esc(fmtDate(o.trialDate))}</span></div>` : ''}
      ${tailors().length ? `<label class="line assign"><span class="muted">${esc(t('assignedTo'))}</span>
        <select data-assign="${o.id}">${[['', t('notAssigned')], ...tailors().map((x) => [String(x.id), x.name])]
          .map(([v, l]) => `<option value="${esc(v)}"${String(o.tailorId ?? '') === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>` : ''}
    </div>
    ${o.sheet?.length ? `<div class="sheet-section"><h3>${esc(t('sheetTitle'))}</h3>${sheetView(o.sheet)}</div>` : ''}
    <div class="sheet-section">
      <h3>${esc(t('photos'))}</h3>
      <div class="thumbs">
        ${(o.photos ?? []).map((p) => `<button type="button" class="thumb" data-photo="${p.id}" data-url="${esc(p.url)}"><img src="${esc(p.url)}" alt="" loading="lazy"></button>`).join('')}
        <label class="thumb add-photo">${icon('plus')}<span>${esc(t('addPhoto'))}</span>
          <input type="file" accept="image/*" capture="environment" data-photo-for="${o.id}" hidden></label>
      </div>
    </div>
    ${owes(o) ? `<div class="sheet-section">
      <h3>${esc(t('recordPayment'))}</h3>
      <form class="pay-form" data-pay="${o.id}">
        <label class="field"><span>${esc(t('amount'))}</span><input name="amount" type="number" min="1" inputmode="numeric" value="${o.balance}"></label>
        <label class="field"><span>${esc(t('method'))}</span><select name="method">${['cash', 'upi', 'card'].map((m) => `<option value="${m}">${esc(t(`m_${m}`))}</option>`).join('')}</select></label>
        <button type="submit" class="btn primary">${icon('check')}${esc(t('save'))}</button>
      </form>
    </div>` : ''}
    ${o.spoken ? `<div class="sheet-section"><h3>${esc(t('takenByVoice'))}</h3><blockquote class="spoken">${esc(o.spoken)}</blockquote></div>` : ''}
    <div class="sheet-section">
      <details class="timeline" data-history="${o.id}"><summary>${esc(t('history'))}</summary><ol class="tl"></ol></details>
    </div>
    <div class="sheet-section share-section">
      <h3>${esc(t('sendToCustomer'))}</h3>
      <p class="muted share-hint">${esc(t('shareHint'))}</p>
      <div class="share-links" data-share-for="${o.id}">
        <button type="button" class="btn small share-btn" data-share-open="receipt">${icon('link')}${esc(t('receiptPage'))}</button>
        <button type="button" class="btn small share-btn" data-share-open="track">${icon('link')}${esc(t('trackPage'))}</button>
        <button type="button" class="btn small share-btn" data-share-copy="both">${icon('link')}${esc(t('copyLinks'))}</button>
      </div>
    </div>
    <div class="sheet-section sheet-foot">
      <button type="button" class="btn small" data-action="read-order">${icon('speaker')}${esc(t('readToMe'))}</button>
      <button type="button" class="btn small" data-action="invoice">${icon('orders')}${esc(t('vbGenerateBill'))}</button>
      ${o.status !== 'cancelled' ? `<button type="button" class="btn small" data-action="edit-order">${icon('pencil')}${esc(t('edit'))}</button>` : ''}
      ${isOpen(o) ? `<button type="button" class="link-btn quiet danger" data-set-stage="cancelled">${icon('x')}<span class="label">${esc(t('cancelOrder'))}</span></button>` : ''}
    </div>`;
}

function customerSheet(c) {
  const orders = S.data.orders.filter((o) => o.customerId === c.id);
  const owed = owedBy(c.id);
  const measures = S.data.measurements.filter((m) => m.customerId === c.id);
  return `${sheetHead(esc(c.name), `<span>${esc(fmtPhone(c.phone))}</span>`, contactButtons(c, t('waHello', { name: c.name })))}
    ${c.address || c.notes ? `<div class="sheet-section"><dl class="kv">
      ${c.address ? `<div><dt>${esc(t('custAddress'))}</dt><dd>${esc(c.address)}</dd></div>` : ''}
      ${c.notes ? `<div><dt>${esc(t('custNotes'))}</dt><dd>${esc(c.notes)}</dd></div>` : ''}
    </dl></div>` : ''}
    <div class="sheet-section">
      <dl class="kv summary">
        <div><dt>${esc(t('openOrders'))}</dt><dd>${orders.filter(isOpen).length}</dd></div>
        <div><dt>${esc(t('due'))}</dt><dd class="${owed > 0 ? 'owed' : ''}">${money(owed)}</dd></div>
      </dl>
    </div>
    ${S.data.business?.measures === false ? '' : `<div class="sheet-section" id="sheet-measures">
      <h3>${esc(t('measured'))}</h3>
      ${measures.length ? measures.map((m) => `<div class="measure-card">
        <div class="line"><strong>${esc(garmentName(serviceByKey(m.garment)))}</strong><span class="meta">${esc(t('measTaken', { date: fmtDate(m.takenOn), unit: t(`unit_${m.unit}`) }))}</span></div>
        <dl class="kv">${Object.entries(m.values).map(([k, v]) => `<div><dt>${esc(t(`f_${k}`))}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      </div>`).join('') : `<p class="muted">${esc(t('noMeasurements'))}</p>`}
    </div>`}
    <div class="sheet-section">
      <h3>${esc(t('orders'))}</h3>
      ${orders.length ? `<ul class="order-list">${orders.map(orderLi).join('')}</ul>` : `<p class="muted">${esc(t('noOrders'))}</p>`}
    </div>`;
}

function paymentsSheet() {
  const list = todaysPayments();
  return `${sheetHead(esc(t('collectedToday')))}
    <div class="sheet-section">
      ${list.length ? `<ul class="pay-list">${list.map((p) => `<li>
        <button type="button" class="row-link" data-open-order="${p.orderId}">
          <span class="who">${esc(p.customer)}</span>
          <span class="sub">${esc(t('order'))} #${p.orderId}, ${esc(t(`m_${p.method}`))}</span>
        </button>
        <span class="num pay-amt">${money(p.amount)}</span>
        <button type="button" class="btn small" data-undo-payment="${p.id}">${esc(t('undo'))}</button>
      </li>`).join('')}</ul>
      <div class="line big pay-total"><span>${esc(t('total'))}</span><span class="num">${money(list.reduce((s, p) => s + p.amount, 0))}</span></div>
      <p class="split" data-split>${esc(moneySplit())}</p>`
    : `<p class="muted">${esc(t('noPaymentsToday'))}</p>`}
    </div>`;
}

// Tell customers their order is ready: one Send per order opens WhatsApp, then it is marked as told.
function notifySheet() {
  const row = (o, remind) => {
    const sent = S.notifySent.has(o.id);
    const text = t(remind ? 'remindMsg' : 'readyMsg', { name: o.customer, id: o.id });
    const action = sent ? `<span class="sent">${icon('check')}${esc(t('sent'))}</span>`
      : phone10(o.phone) ? `<a class="btn small wa" href="${waLink(o.phone, text)}" target="_blank" rel="noopener" data-notify="${o.id}">${icon('chat')}${esc(t(remind ? 'remind' : 'send'))}</a>`
        : `<span class="muted">${esc(t('noPhone'))}</span>`;
    return `<li><button type="button" class="row-link" data-open-order="${o.id}"><span class="who">#${o.id} ${esc(o.customer)}</span>
      <span class="sub">${esc(itemsText(o))}</span></button>${action}</li>`;
  };
  // Rows sent in this sitting stay in the list, ticked
  const tell = S.data.orders.filter((o) => o.status === 'ready' && (!o.notifiedOn || S.notifySent.has(o.id)) && !toRemind().includes(o));
  const remind = toRemind();
  return `${sheetHead(esc(t('tellTitle')))}
    <div class="sheet-section">${tell.length ? `<ul class="pay-list notify-list">${tell.map((o) => row(o, false)).join('')}</ul>` : `<p class="muted">${esc(t('noOrders'))}</p>`}</div>
    ${remind.length ? `<div class="sheet-section"><h3>${esc(t('toRemind'))}</h3><ul class="pay-list notify-list">${remind.map((o) => row(o, true)).join('')}</ul></div>` : ''}`;
}

function openSheet(kind, id, extra = {}) {
  let html;
  if (kind === 'payments') html = paymentsSheet();
  else if (kind === 'notify') html = notifySheet();
  else {
    const thing = kind === 'order' ? orderById(id) : customerById(id);
    if (!thing) return;
    html = kind === 'order' ? orderSheet(thing, extra.owed) : customerSheet(thing);
  }
  S.sheet = { kind, id: id === undefined ? null : Number(id), ...extra };
  $('#sheet-body').innerHTML = html;
  const dlg = $('#sheet');
  if (!dlg.open) { hideToast(); dlg.showModal(); } // news from before belongs to what was on screen before
  $('#sheet-body').focus({ preventScroll: true });
}

// The order panel's payment box, ready to type into.
function focusPayment() {
  const input = $('#sheet [data-pay] input[name=amount]');
  input?.scrollIntoView({ block: 'center' });
  input?.focus();
  input?.select();
}

// ---------------------------------------------------------------- the draft card
const fieldWrap = (label, control, cls = '') => `<label class="field${cls}"><span>${esc(label)}</span>${control}</label>`;
const callout = (msg) => `<p class="callout warn">${icon('alert')}<span>${esc(msg)}</span></p>`;
// "2 kg sugar 1 litre oil 5 maggi" with no Maggi on the list: named, with a tap to add it (the price list's own card)
const unlistedHtml = (d) => (d.unlisted ?? []).map((u) => `<div class="confirm unlisted">
    <p>${esc(t('notOnList', { name: u.name }))}</p>
    <div class="confirm-actions"><button type="button" class="btn small" data-action="add-unlisted" data-name="${esc(u.name)}"${Number(u.price) > 0 ? ` data-price="${Number(u.price)}"` : ''}>${icon('plus')}${esc(t('addToListName', { name: u.name }))}</button></div>
  </div>`).join('');
// "Arjun 3 shirts" when Arjun has order #6 open with shirts on it: change that one, or a new order
const sameOpenHtml = (d) => (d.sameOpen ? `<div class="confirm" role="alert">
    <p>${esc(t('sameOpenAsk', { name: d.customer?.name ?? '', id: d.sameOpen.orderId }))}</p>
    <div class="confirm-actions">
      <button type="button" class="btn primary small" data-action="same-open-edit">${icon('pencil')}${esc(t('sameOpenChange', { id: d.sameOpen.orderId }))}</button>
      <button type="button" class="btn small" data-action="same-open-new">${icon('plus')}${esc(t('sameOpenNew'))}</button>
    </div></div>` : '');

function customerField() {
  const d = S.draft;
  const selected = d.customer?.id ?? (d.newCustomer ? 'new' : '');
  const first = new Set(d.candidates?.map((c) => c.id));
  const ordered = [...S.data.customers].sort((a, b) => (first.has(b.id) - first.has(a.id)) || a.name.localeCompare(b.name));
  // When two names match, say which one has work or money outstanding, so the right one is easy to pick.
  const label = (c) => {
    const base = `${c.name}${phone10(c.phone) ? ` (${fmtPhone(c.phone)})` : ''}`;
    if (!first.has(c.id)) return base;
    const owed = owedBy(c.id);
    if (owed > 0) return `${base} — ${t('optOwes', { amount: num(owed) })}`;
    return S.data.orders.some((o) => o.customerId === c.id && isOpen(o)) ? `${base} — ${t('optOpen')}` : base;
  };
  const canAdd = HAS_ITEMS.includes(d.intent);
  const options = [
    `<option value="">${esc(t('pick'))}</option>`,
    canAdd ? `<option value="new"${selected === 'new' ? ' selected' : ''}>+ ${esc(d.heardName ? t('newCustomerNamed', { name: d.heardName }) : t('newCustomer'))}</option>` : '',
    ...ordered.map((c) => `<option value="${c.id}"${c.id === selected ? ' selected' : ''}>${esc(label(c))}</option>`),
  ].join('');
  return `
    ${d.candidates?.length && !d.customer ? callout(t('whichOne')) : ''}
    ${d.heardName && d.customer ? callout(t('checkName', { name: d.customer.name })) : ''}
    ${fieldWrap(t('customer'), `<select data-k="customer" data-rerender>${options}</select>`)}
    ${selected === 'new' ? `<div class="grid-2">
      ${fieldWrap(t('name'), `<input data-k="newName" value="${esc(d.newCustomer?.name)}">`)}
      ${fieldWrap(t('phone'), `<input data-k="newPhone" type="tel" inputmode="tel" value="${esc(d.newCustomer?.phone)}">`)}
    </div>${phone10(d.newCustomer?.phone) ? '' : `<p class="field-hint">${esc(t('phoneHint'))}</p>`}` : ''}`;
}

// An order named by number still says whose it is, so a wrong number is caught before saving.
function whoField(d) {
  const o = orderById(d.orderId);
  const name = o?.customer ?? d.customer?.name;
  return name ? `<div class="field"><span>${esc(t('customer'))}</span><p class="who-line" data-who>${esc(name)}</p></div>` : '';
}

function orderField(forPayment) {
  const d = S.draft;
  const mine = S.data.orders.filter((o) => (d.customer && o.customerId === d.customer.id && (isOpen(o) || (forPayment && owes(o))))
    || o.id === Number(d.orderId));
  const pick = d.orderId ?? (forPayment ? mine.find(owes) : mine[0])?.id;
  const label = (o) => `#${o.id} ${o.customer}, ${itemsText(o)}${owes(o) ? `, ${t('dueAmount', { amount: num(o.balance) })}` : ''}`;
  return fieldWrap(t('order'), `<select data-k="orderId" data-rerender>
    <option value="">${esc(t('pick'))}</option>
    ${mine.map((o) => `<option value="${o.id}"${o.id === Number(pick) ? ' selected' : ''}>${esc(label(o))}</option>`).join('')}
  </select>`);
}

const select = (k, values, current, label) => `<select data-k="${k}">${values.map((v) => `<option value="${esc(v)}"${v === current ? ' selected' : ''}>${esc(label(v))}</option>`).join('')}</select>`;

// An item keeps the price it was taken at (an order being changed); a new one takes today's price.
const itemPrice = (it) => it.price ?? serviceById(it.serviceId)?.price ?? 0;
const itemsSum = (d) => (d.items ?? []).reduce((sum, it) => sum + lineTotal(it.qty, itemPrice(it)), 0); // each line to the nearest rupee, as the server does
// A counter sale paid in full stays paid in full when a line changes: the money follows the total
const paidInFull = (d) => d?.intent === 'new_order' && d.sale === true && !d.credit && draftTotal(d) > 0 && Number(d.advance) === draftTotal(d);
const draftTotal = (d) => Math.max(0, itemsSum(d) - (Number(d.discount) || 0));
// A final price said aloud ("650 final") becomes the discount that gets there; a tailor's name, the tailor.
function settleDraft(d) {
  if (!d || ![...HAS_ITEMS, 'assign_tailor'].includes(d.intent)) return d;
  if (d.finalPrice != null && Number.isFinite(Number(d.finalPrice))) { d.discount = Math.max(0, itemsSum(d) - Number(d.finalPrice)); delete d.finalPrice; }
  if (d.tailorId == null && d.tailorName) d.tailorId = tailors().find((x) => x.name.toLowerCase() === String(d.tailorName).toLowerCase())?.id ?? null;
  if (d.tailorId != null && !d.tailorName) d.tailorName = tailors().find((x) => x.id === d.tailorId)?.name ?? null;
  return d;
}

function itemsField() {
  const rows = (S.draft.items ?? []).map((it, i) => {
    const s = serviceById(it.serviceId);
    const unit = unitOf(s?.name_en);
    const part = partly(unit); // sold by the kilo, the litre, the dozen, the plate: a part of one can be asked for
    const step = stepOf(unit);
    const word = unitWord(serviceName(s)) || unit;
    // The amounts asked for most, one tap each. At a fuel pump that is money: "petrol for 500".
    const price = itemPrice(it);
    const amounts = !part ? []
      : S.data.business?.byMoney && price > 0 ? QUICK_MONEY.map((m) => ({ q: cleanQty(m / price, unit), label: money(m), on: lineTotal(it.qty, price) === m })).filter((x) => Number.isFinite(x.q))
        : (QUICK_QTY[unit] ?? []).map((q) => ({ q, label: qtyText(q, unit, word, S.lang), on: Number(it.qty) === q }));
    const quick = amounts.length ? `<tr class="qty-quick"><td colspan="4"><span class="pills">${amounts.map((a) => `<button type="button" class="pill${a.on ? ' on' : ''}" data-action="set-qty" data-i="${i}" data-q="${a.q}" aria-pressed="${a.on}">${esc(a.label)}</button>`).join('')}</span></td></tr>` : '';
    return `<tr data-row="${i}" data-sid="${esc(it.serviceId)}" data-price="${it.price ?? ''}"${quick ? ' class="has-quick"' : ''}>
      <td>${select('serviceId', S.data.services.filter((x) => !x.hidden || x.id === Number(it.serviceId)).map((x) => String(x.id)), String(it.serviceId), (id) => (serviceById(id).key === 'goods' ? serviceName(serviceById(id)) : `${serviceName(serviceById(id))} — ${money(serviceById(id).price)}`)).replace('<select ', `<select aria-label="${esc(t('itemLabel'))}" `)}</td>
      <td class="qty-cell"><input data-k="qty" type="number" min="${part ? step : 1}" max="${maxQty(unit)}" step="${part ? (step <= 0.001 ? 'any' : step) : 1}" inputmode="${part ? 'decimal' : 'numeric'}" value="${esc(it.qty)}" class="qty" aria-label="${esc(unit ? `${t('qty')} (${word})` : t('qty'))}">${unit ? `<span class="qty-unit">${esc(word)}</span>` : ''}</td>
      <td class="num">${money(lineTotal(it.qty, itemPrice(it)))}</td>
      <td><button type="button" class="x-btn" data-action="remove-item" data-i="${i}" aria-label="${esc(t('remove'))}">${icon('x')}</button></td>
    </tr>${quick}`;
  }).join('');
  return `<div class="field"><span>${esc(t('items'))}</span>
    <table class="items"><tbody>${rows}</tbody>
      <tfoot><tr><td colspan="2"><button type="button" class="link-btn" data-action="add-item">${icon('plus')}${esc(t('addItem'))}</button></td><td class="num total" data-total>${totalText(S.draft)}</td><td></td></tr></tfoot>
    </table></div>`;
}

// A date box shows 12/04/2026, which reads two ways; the label says the day in words.
const dueLabel = (iso) => (iso ? t('readyOnDate', { date: fmtDate(iso) }) : t('readyOn'));
const dueField = (d) => fieldWrap(dueLabel(d.dueDate), `<input data-k="dueDate" type="date" value="${esc(d.dueDate)}">`);
// Over the counter a sale is handed over at once: no "Ready on" (unless a day was said) and no staff to give it to
const overCounter = () => S.data?.business?.flow === 'sale';
const showDue = (d) => !overCounter() || Boolean(d.dueDate);

// "₹780 − ₹50 = ₹730" once there is a discount, else just the total.
const totalText = (d) => (Number(d.discount) > 0 ? `${money(itemsSum(d))} − ${money(d.discount)} = ${money(draftTotal(d))}` : money(draftTotal(d)));

// Discount, trial date and tailor: shown when they have a value, else behind a small link,
// so a plain order stays a short card.
function orderExtras(d) {
  const showDiscount = Number(d.discount) > 0 || d.showDiscount;
  // A trial is a fitting: only a shop that takes measurements is offered one
  const fitted = S.data.business?.measures !== false;
  const showTrial = Boolean(d.trialDate) || (fitted && d.showTrial);
  const fields = [
    showDiscount ? fieldWrap(t('discount'), `<input data-k="discount" type="number" min="0" inputmode="numeric" value="${esc(d.discount || '')}">`) : '',
    showTrial ? fieldWrap(d.trialDate ? t('trialOn', { date: fmtDate(d.trialDate) }) : t('trialDate'), `<input data-k="trialDate" type="date" value="${esc(d.trialDate)}">`) : '',
    tailors().length && !overCounter() ? fieldWrap(t('tailor'), select('tailorId', ['', ...tailors().map((x) => String(x.id))], String(d.tailorId ?? ''),
      (v) => (v ? tailors().find((x) => String(x.id) === v)?.name : t('notAssigned')))) : '',
  ].filter(Boolean);
  const links = [
    showDiscount ? '' : `<button type="button" class="link-btn" data-action="add-discount">${icon('plus')}${esc(t('addDiscount'))}</button>`,
    showTrial || !fitted ? '' : `<button type="button" class="link-btn" data-action="add-trial">${icon('plus')}${esc(t('addTrial'))}</button>`,
  ].filter(Boolean);
  return `${fields.length ? `<div class="grid-2">${fields.join('')}</div>` : ''}${links.length ? `<div class="add-links">${links.join('')}</div>` : ''}`;
}

// A repeat order says which order it copies; the items stay editable as usual.
const repeatNote = (d) => (d.repeatOf ? `<p class="note">${icon('refresh')}<span>${esc(t('sameAs', { id: d.repeatOf }))}</span></p>` : '');

// A long dictation's measurements and style notes, grouped by dress ("Dress 1", "Dress 2", "Top").
function sheetGroups(sheet, keep = () => true) {
  const groups = new Map();
  sheet.forEach((f, i) => {
    if (!keep(f)) return; // a row left out keeps its place, so the others keep their numbers
    const k = f.category || '';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push([f, i]);
  });
  return [...groups];
}
// A note is the part and, in brackets, how it should be: "Neck: (deep)", "Numbers: (4, 5, 34 cm)".
// A value of just "Yes" (older orders) says nothing more than the label.
const unitText = (u) => (u === 'in' || u === 'cm' ? t(`unit_${u}`) : '');
const noteText = (f) => (f.value && !/^yes$/i.test(f.value) ? `${f.label}: (${f.value}${f.unit ? ` ${unitText(f.unit)}` : ''})` : f.label);
// The whole sheet in a line or two, for the "understood as" story above the form.
// The shop's own details come first; said: as the voice says them (see detailsOf).
const sheetText = (sheet, { said = false } = {}) => [detailsText(sheet, { said }),
  sheetGroups(sheet ?? [], (f) => !isDetail(f)).map(([cat, rows]) => `${cat ? `${cat}: ` : ''}${rows.map(([f]) => (f.isNote ? noteText(f)
    : `${f.label} ${f.value}${f.value && f.unit ? ` ${unitText(f.unit)}` : ''}`.trim())).join(', ')}`).join('; ')].filter(Boolean).join('; ');

// On the card: each measurement can be corrected or removed before Save.
function sheetField(d) {
  const plain = (f) => !isDetail(f); // the shop's own details have their own boxes (detailsField)
  if (!d.sheet?.some(plain)) return '';
  return `<div class="sheet-fields">
    <h3>${esc(t('sheetTitle'))}${d.sheetBy ? ` <span class="vb-refined-tag">${icon('spark')}${esc(t('vbRefinedLabel'))}</span>` : ''}</h3>
    ${sheetGroups(d.sheet, plain).map(([cat, rows]) => `<div class="sheet-group">${cat ? `<h4>${esc(cat)}</h4>` : ''}
      ${rows.map(([f, i]) => `<div class="sheet-row${f.isNote ? ' note' : ''}">
        ${f.isNote ? `<span class="sheet-note">${esc(noteText(f))}</span>`
          : `<span class="sheet-label">${esc(f.label)}</span><input data-k="sheet_${i}" value="${esc(f.value)}" aria-label="${esc(f.label)}"><span class="unit">${esc(unitText(f.unit))}</span>`}
        <button type="button" class="x-btn" data-action="remove-sheet" data-i="${i}" aria-label="${esc(t('remove'))}">${icon('x')}</button>
      </div>`).join('')}</div>`).join('')}
  </div>`;
}

// On the order: the same, to read.
function sheetView(sheet) {
  return sheetGroups(sheet.map(shownRow)).map(([cat, rows]) => `<div class="sheet-group">${cat ? `<h4>${esc(cat)}</h4>` : ''}
    <dl class="kv">${rows.filter(([f]) => !f.isNote).map(([f]) => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}${f.unit ? ` ${esc(unitText(f.unit))}` : ''}</dd></div>`).join('')}</dl>
    ${rows.some(([f]) => f.isNote) ? `<ul class="sheet-notes">${rows.filter(([f]) => f.isNote).map(([f]) => `<li>${esc(noteText(f))}</li>`).join('')}</ul>` : ''}
  </div>`).join('');
}

// The shop's own details on the card: a box for what is written, a button for what is ticked. Each
// can be said ("bike number AP 09 AB 1234", "parcel") or typed; an empty one is simply not kept.
function detailsField(d) {
  const defs = detailDefs();
  if (!defs.length) return '';
  const box = (x) => fieldWrap(inLang(x.label), `<input data-k="detail_${x.key}" value="${esc(detailRow(d, x.key)?.value ?? '')}" maxlength="80" autocomplete="off"${x.key === 'vehicle' ? ' autocapitalize="characters" spellcheck="false"' : ''}>`, x.wide ? ' wide' : '');
  const tick = (x) => {
    const on = optionOf(x, detailRow(d, x.key))?.key;
    return optionsOf(x).map((o) => `<button type="button" class="pill${on === o.key ? ' on' : ''}" data-action="tick-detail" data-key="${x.key}" data-opt="${o.key}" aria-pressed="${on === o.key}">${on === o.key ? icon('check') : ''}${esc(inLang(o.label))}</button>`).join('');
  };
  // Yes-or-no ticks share a row; each either-or ("both sides / one side") keeps a row of its own
  const flags = defs.filter((x) => x.kind === 'flag');
  const ticks = [
    flags.length ? `<div class="pills">${flags.map(tick).join('')}</div>` : '',
    ...defs.filter((x) => x.kind === 'choice').map((x) => `<div class="pills" role="group" aria-label="${esc(inLang(x.label))}">${tick(x)}</div>`),
  ].filter(Boolean);
  const texts = defs.filter((x) => x.kind === 'text');
  return `<div class="details-box">
    <h3>${esc(t('sheetTitle'))}</h3>
    ${ticks.join('')}
    ${texts.length ? `<div class="grid-2">${texts.map(box).join('')}</div>` : ''}
  </div>`;
}

// Where the two readings of a long sentence differ (the rules' and the model's, see second-read.js), the
// other reading sits at the top of the card, one tap from being used; tapping swaps them, so it can go back.
function doubtsHtml(d) {
  const x = d.doubts ?? {};
  const rows = [
    x.name && [t('name'), x.name.name, 'name'],
    x.items?.items?.length && [t('items'), itemsText({ items: x.items.items }), 'items'],
    x.dueDate && [t('readyOn'), fmtDate(x.dueDate.dueDate), 'dueDate'],
    x.advance && [t('advance'), `₹${num(x.advance.advance)}`, 'advance'],
  ].filter(Boolean);
  if (!rows.length) return '';
  const torn = new Set(unsureOf(d));
  return `<div class="also-heard${torn.size ? ' torn' : ''}"><h3>${esc(t(torn.size ? 'twoReadings' : 'alsoHeard'))}</h3>${rows.map(([label, value, field]) => `<p${torn.has(field) ? ' class="warn"' : ''}><span class="muted">${esc(label)}:</span> <strong>${esc(value)}</strong>
    <button type="button" class="link-btn" data-action="use-doubt" data-field="${field}">${esc(t('useThis'))}</button></p>`).join('')}</div>`;
}
function useDoubt(field) {
  const d = S.draft;
  const other = d.doubts?.[field];
  if (!other) return;
  if (d.unsure) d.unsure = d.unsure.filter((f) => f !== field); // one of the two readings picked: no longer unsure
  if (field === 'name') {
    const was = d.customer?.name ?? d.newCustomer?.name ?? '';
    const saved = S.data.customers.find((c) => c.name === other.name);
    const phone = d.newCustomer?.phone ?? '';
    if (saved) { d.customer = { id: saved.id, name: saved.name }; delete d.newCustomer; } else { d.customer = null; d.newCustomer = { name: other.name, phone }; }
    d.candidates = [];
    d.doubts.name = { name: was };
  } else if (field === 'items') {
    const was = d.items;
    d.items = other.items.map((i) => ({ ...i }));
    d.doubts.items = { items: was };
  } else {
    const was = d[field];
    d[field] = other[field];
    if (was === null || was === undefined || was === '') delete d.doubts[field]; else d.doubts[field] = { [field]: was };
  }
}

// ---------------------------------------------------------------- the price list said at the Counter
// The item a price-list card is about, by its name in the screen's language
const listedName = (d) => serviceName(serviceById(d.serviceId)) || d.name || '';
// "Maggi noodles is already on your list at ₹12": add this as a new item anyway, or change that one's price
const lookalike = (sim, i = '') => `<div class="callout warn lookalike" role="note">${icon('alert')}<span>${esc(t('itemLooksLike', { name: serviceName(serviceById(sim.serviceId)) || sim.name, price: num(sim.price) }))}</span>
  <span class="lookalike-acts"><button type="button" class="link-btn" data-action="list-new" data-row="${i}">${esc(t('addAsNew'))}</button>
  <button type="button" class="link-btn" data-action="list-reprice" data-row="${i}">${esc(t('changeItsPrice'))}</button></span></div>`;
// Several items said in one sentence: each line its name and price (an item already on the list: its price now,
// and the new one), saved together after the yes
function priceListRows(d) {
  return `<ul class="price-rows">${d.list.map((r, i) => `<li data-row="${i}">
      ${r.restores ? callout(t('itemComesBack', { name: r.restores.name })) : ''}${r.similar ? lookalike(r.similar, i) : ''}
      <div class="grid-2">
        ${r.serviceId ? `<div class="field"><span>${esc(t('priceNowOf', { price: num(r.from ?? serviceById(r.serviceId)?.price ?? 0) }))}</span><p class="who-line">${esc(serviceName(serviceById(r.serviceId)) || r.name)}</p></div>`
    : fieldWrap(t('itemName'), `<input data-k="itemName_${i}" type="text" maxlength="40" value="${esc(r.name)}">`)}
        ${fieldWrap(r.serviceId ? t('newPrice') : t('itemPrice'), `<input data-k="price_${i}" type="number" min="1" inputmode="numeric" value="${esc(r.price)}">`)}
      </div>
      ${d.list.length > 1 ? `<button type="button" class="link-btn" data-action="list-drop" data-row="${i}">${icon('x')}${esc(t('removeItem', { name: r.name }))}</button>` : ''}
    </li>`).join('')}</ul>`;
}
const priceRowsSaid = (d) => d.list.map((r) => `${r.serviceId ? serviceName(serviceById(r.serviceId)) || r.name : r.name} ${money(r.price ?? 0)}`).join(', ');
// The look-alike's two answers, and a line taken off the list card
function priceListTap(action, row) {
  const d = S.draft;
  const r = d.list ? d.list[row] : d;
  if (!r) return;
  if (action === 'list-drop' && d.list) { d.list.splice(row, 1); if (d.list.length === 1 && !d.list[0].serviceId) { const [one] = d.list; delete d.list; Object.assign(d, one); } return; }
  if (action === 'list-new') { delete r.similar; return; }
  if (action !== 'list-reprice' || !r.similar) return;
  const sim = r.similar;
  if (d.list) { Object.assign(r, { serviceId: sim.serviceId, key: sim.key, name: sim.name, from: sim.price }); delete r.similar; return; }
  S.draft = { intent: 'set_price', serviceId: sim.serviceId, key: sim.key, name: sim.name, price: d.price, from: sim.price, fromAdd: true, text: d.text, nonce: d.nonce, missing: [] };
}

function bodyFor(d) {
  if (d.intent === 'new_order') {
    return `${repeatNote(d)}${sameOpenHtml(d)}${unlistedHtml(d)}${doubtsHtml(d)}${customerField()}${itemsField()}
      <div class="grid-2">
        ${showDue(d) ? dueField(d) : ''}
        ${fieldWrap(t('advance'), `<input data-k="advance" type="number" min="0" inputmode="numeric" value="${esc(d.advance)}">`)}
      </div>${orderExtras(d)}${detailsField(d)}${sheetField(d)}`;
  }
  if (d.intent === 'edit_order') return `${customerField()}${itemsField()}${showDue(d) ? `<div class="grid-2">${dueField(d)}</div>` : ''}${orderExtras(d)}${detailsField(d)}`;
  // "Kavya's order ready on 25th" when Kavya has more than one open order: which one, each a tap
  if (d.intent === 'pick_order') {
    return `<p class="answer">${esc(t('pickOrderAsk', { name: d.customer?.name ?? '', n: d.choices?.length ?? 0 }))}</p>
      <ul class="order-list answer-list pick-list">${(d.choices ?? []).map((c, i) => {
    const o = orderById(c.orderId);
    return `<li><button type="button" class="row-btn pick-row" data-action="pick-order" data-i="${i}"><span class="who">#${Number(c.orderId)} ${esc(o ? itemsText(o) : '')}</span><span class="sub">${esc(o?.dueDate ? t('readyOnDate', { date: fmtDate(o.dueDate) }) : '')}</span></button></li>`;
  }).join('')}</ul>`;
  }
  if (d.intent === 'measurement') {
    const garments = liveServices().filter((s) => s.kind === 'garment');
    return `${customerField()}
      <div class="grid-2">
        ${fieldWrap(t('garment'), select('garment', garments.map((g) => g.key), d.garment ?? garments[0].key, (k) => garmentName(serviceByKey(k))))}
        ${fieldWrap(t('unit'), select('unit', ['in', 'cm'], d.unit ?? 'in', (u) => t(`unit_${u}`)))}
      </div>
      <div class="measure-grid">${measureFieldsFor(d).map((f) => fieldWrap(t(`f_${f}`),
        `<input data-k="m_${f}" type="number" step="0.25" min="0" inputmode="decimal" value="${esc(d.values?.[f])}">`)).join('')}</div>`;
  }
  if (d.intent === 'payment') {
    return `${d.orderId ? whoField(d) : customerField()}${orderField(true)}
      <div class="grid-2">
        ${fieldWrap(t('amount'), `<input data-k="amount" type="number" min="1" inputmode="numeric" value="${esc(d.amount)}">`)}
        ${fieldWrap(t('method'), select('method', ['cash', 'upi', 'card'], d.method ?? 'cash', (m) => t(`m_${m}`)))}
      </div>`;
  }
  if (d.intent === 'add_service' && d.list) return priceListRows(d);
  if (d.intent === 'add_service') {
    return `${d.restores ? callout(t('itemComesBack', { name: d.restores.name })) : ''}${d.similar ? lookalike(d.similar) : ''}<div class="grid-2">
        ${fieldWrap(t('itemName'), `<input data-k="itemName" type="text" maxlength="40" value="${esc(d.name)}">`)}
        ${fieldWrap(t('itemPrice'), `<input data-k="price" type="number" min="1" inputmode="numeric" value="${esc(d.price)}">`)}
      </div>`;
  }
  // "Stop selling maggi", "sell maggi again", "rename maggi to maggi noodles": what the yes will do, said plainly
  if (d.intent === 'remove_service') return `<p class="answer">${esc(t('hideLine', { name: listedName(d), price: num(d.price ?? 0) }))}</p>`;
  if (d.intent === 'restore_service') return `<p class="answer">${esc(t('restoreLine', { name: listedName(d), price: num(d.price ?? 0) }))}</p>`;
  if (d.intent === 'rename_service') {
    return `<div class="field"><span>${esc(t('renameFrom'))}</span><p class="who-line">${esc(listedName(d))}</p></div>
      ${fieldWrap(t('renameTo'), `<input data-k="itemName" type="text" maxlength="40" value="${esc(d.name)}">`)}`;
  }
  // A new price said at the Counter ("blouse price 600"): the item, its price today, and the new one
  if (d.intent === 'set_price') {
    const s = serviceById(d.serviceId);
    return `${d.undoing ? callout(t('undoCardNote')) : ''}${d.fromAdd ? `<p class="answer">${esc(t('addIsPriceChange', { name: serviceName(s) || d.name, from: num(s?.price ?? d.from ?? 0), price: num(d.price ?? 0) }))}</p>` : ''}${fieldWrap(t('itemName'), select('priceItem', liveServices().map((x) => String(x.id)), String(d.serviceId), (v) => serviceName(serviceById(Number(v)))))}
      <div class="grid-2">
        <div class="field"><span>${esc(t('priceNow'))}</span><p class="who-line">${esc(money(s?.price ?? d.from ?? 0))}</p></div>
        ${fieldWrap(t('newPrice'), `<input data-k="price" type="number" min="1" inputmode="numeric" value="${esc(d.price)}">`)}
      </div>`;
  }
  // "Undo": what the yes will take back, said plainly
  if (d.intent === 'undo_order' || d.intent === 'undo_payment') {
    const o = orderById(d.orderId);
    const what = d.intent === 'undo_order' ? t('undoOrderLine', { id: d.orderId, name: d.customer?.name ?? o?.customer ?? '', items: o ? itemsText(o) : '', total: num(d.total ?? o?.total ?? 0) })
      : t('undoPaymentLine', { amount: num(d.amount), method: t(`m_${d.method ?? 'cash'}`), name: d.customer?.name ?? o?.customer ?? '', id: d.orderId });
    return `<p class="answer">${esc(what)}</p>${callout(t('undoCardNote'))}`;
  }
  if (d.intent === 'assign_tailor') {
    return `${d.orderId ? whoField(d) : customerField()}${orderField(false)}
      ${fieldWrap(t('tailor'), select('tailorId', ['', ...tailors().map((x) => String(x.id))], String(d.tailorId ?? ''),
        (v) => (v ? tailors().find((x) => String(x.id) === v)?.name : t('notAssigned'))))}`;
  }
  if (d.intent === 'status') {
    return `${d.undoing ? callout(t('undoCardNote')) : ''}${d.orderId ? whoField(d) : customerField()}${orderField(false)}
      ${fieldWrap(t('stage'), select('status', [...stagesFor(d.status), 'cancelled'], d.status, (s) => t(`st_${s}`)))}`;
  }
  if (d.intent === 'question') {
    const orders = (d.answer?.orderIds ?? []).map(orderById).filter(Boolean);
    return `<p class="answer">${esc(askText(d.answer))}</p>${answerExtrasHtml(d.answer)}${orders.length ? `<ul class="order-list answer-list">${orders.map(orderLi).join('')}</ul>` : ''}
      <button type="button" class="link-btn ask-more" data-action="ask-home">${icon('chat')}${esc(t('askMoreHome'))}</button>`;
  }
  return `<p class="answer">${esc(t(d.typed ? 'unknownHintTyped' : 'unknownHint'))}</p>
    <div class="chips card-examples">${examples().slice(0, 3).map(([, ex]) => `<button type="button" class="chip" data-action="example">${esc(ex)}</button>`).join('')}</div>
    <div class="retry">
      ${d.typed ? '' : `<button type="button" class="btn primary" data-action="listen">${icon('mic')}${esc(t('tryAgain'))}</button>`}
      <button type="button" class="link-btn" data-action="examples">${icon('help')}${esc(t('whatCanISay'))}</button>
    </div>
    ${S.mode === 'sarvam' || d.typed ? '' : `<div class="retry-langs"><span>${esc(t('tryAgainIn'))}</span>${Object.entries(LANGS).filter(([k]) => k !== S.lang)
    .map(([k, v]) => `<button type="button" class="lang-choice" data-action="retry-lang" data-lang="${k}" lang="${k}">${esc(v.label)}</button>`).join('')}</div>`}`;
}

// What Save will save, kept in view on a phone beside the Save button. Each part stays whole
// (never "₹30…"), and the line may take two rows.
const draftSummaryHtml = (d) => draftSummary(d).map((p) => `<span class="nb">${esc(p)}</span>`).join(', ');
function draftSummary(d) {
  const who = d.customer?.name ?? d.newCustomer?.name ?? (d.orderId ? orderById(d.orderId)?.customer : '');
  const parts = [who];
  if (HAS_ITEMS.includes(d.intent)) {
    // half a kilo of sugar is one thing bought, not half of one
    const measured = (u) => partly(u) || u === 'page'; // and 60 pages of photocopy are one job
    const n = (d.items ?? []).reduce((s, it) => s + (measured(unitOfItem(it.serviceId)) ? 1 : Number(it.qty || 0)), 0);
    parts.push(n === 1 ? t('itemsCount1') : t('itemsCount', { n }), money(draftTotal(d)));
    if (Number(d.discount) > 0) parts.push(t('discountAmt', { amount: num(d.discount) }));
    if (d.advance) parts.push(t('advanceAmt', { amount: num(d.advance) }));
    if (d.dueDate) parts.push(fmtDate(d.dueDate));
    const sizes = (d.sheet ?? []).filter((f) => !f.isNote && !isDetail(f)).length;
    if (sizes) parts.push(t('measCount', { n: sizes }));
  }
  if (d.intent === 'measurement') {
    parts.push(serviceName(serviceByKey(d.garment)), t('measCount', { n: Object.keys(d.values ?? {}).length }));
  }
  if (d.intent === 'payment') parts.push(d.amount ? money(d.amount) : '', d.method ? t(`m_${d.method}`) : '', d.orderId ? `#${d.orderId}` : '');
  if (d.intent === 'status') parts.push(d.orderId ? `#${d.orderId}` : '', d.status ? t(`st_${d.status}`) : '');
  if (d.intent === 'assign_tailor') parts.push(d.orderId ? `#${d.orderId}` : '', d.tailorName ?? '');
  if (d.intent === 'add_service' && d.list) parts.push(priceRowsSaid(d));
  else if (d.intent === 'add_service') parts.push(d.name ?? '', d.price ? money(d.price) : '');
  if (d.intent === 'set_price') parts.push(serviceName(serviceById(d.serviceId)), d.price ? money(d.price) : '');
  if (['remove_service', 'restore_service'].includes(d.intent)) parts.push(listedName(d));
  if (d.intent === 'rename_service') parts.push(`${listedName(d)} → ${d.name ?? ''}`);
  if (d.intent === 'undo_order') parts.push(`#${d.orderId}`, money(d.total ?? 0));
  if (d.intent === 'undo_payment') parts.push(money(d.amount ?? 0), `#${d.orderId}`);
  return parts.filter(Boolean);
}

function draftTitle(d) {
  if (d.intent === 'edit_order') return t('edit_order', { id: d.orderId });
  if (d.intent === 'pick_order') return t('pickOrderTitle');
  if (d.intent === 'unknown' && d.typed) return t('unknownTyped');
  if (d.undoing) return t('undoTitle');
  if (d.intent === 'add_service' && d.list) return t('addToList');
  if (d.intent === 'assign_tailor' && d.orderId && d.tailorName) return t('giveOrderTo', { id: d.orderId, name: d.tailorName });
  return t(d.intent);
}

// A new order in four steps, ticked as they are heard or typed, so it is clear what is still to say.
function stepsHtml(d) {
  if (!['new_order', 'edit_order'].includes(d.intent)) return '';
  const steps = [['customer', d.customer || d.newCustomer?.name], ['items', (d.items ?? []).some((i) => i.serviceId)],
    ...(d.sale ? [] : [['readyOn', d.dueDate]]), ['advance', Number(d.advance) > 0]];
  return `<ol class="steps-strip">${steps.map(([k, done]) => `<li class="${done ? 'done' : ''}">${done ? icon('check') : '<span class="dot"></span>'}${esc(t(k))}</li>`).join('')}</ol>`;
}

// An order not saved yet is kept for the session, so a reload or a wrong tap does not lose it, and
// every other page shows a bar that leads back to it. The Counter in the menu gets a dot.
const openDraft = () => (S.draft && SAVABLE.includes(S.draft.intent) ? S.draft : null);
function keepDraft() {
  const d = openDraft();
  try { if (d) sessionStorage.setItem('draft', JSON.stringify(d)); else sessionStorage.removeItem('draft'); } catch { /* not kept */ }
  renderDraftBar();
}
function renderDraftBar() {
  const d = openDraft();
  $$('.tabs [data-tab="counter"]').forEach((b) => b.classList.toggle('has-draft', Boolean(d)));
  const show = Boolean(d) && S.tab !== 'counter';
  $('#draft-bar').hidden = !show;
  if (!show) return;
  $('#draft-bar-icon').innerHTML = icon(INTENT_ICON[d.intent] ?? 'bag');
  $('#draft-bar-title').textContent = `${t('notSaved')}: ${draftTitle(d)}`;
  $('#draft-bar-sum').textContent = draftSummary(d).join(', ');
}
function backToDraft() {
  showTab('counter');
  renderDraft();
  showDraft();
  ($('#draft button[type=submit]') ?? $('#mic')).focus({ preventScroll: true });
}
// Voice first: from anywhere, one tap starts listening on the Counter. An order already on the
// card is never replaced by it: the tap goes back to that card instead.
function startOrder() {
  if (openDraft()) { backToDraft(); return; }
  showTab('counter');
  S.listenFor = 'counter';
  if (!S.listening) toggleMic();
}

// The third way in, beside speaking and typing a sentence: an empty card to fill by hand.
// It is the same card a spoken order opens, so everything on it works the same; there is
// just nothing heard. A sale shop starts it as a walk-in sale, paid in full, like a spoken one.
function blankOrder() {
  if (openDraft()) { backToDraft(); return; }
  const sale = S.data?.business?.flow === 'sale';
  const walkIn = sale ? S.data.customers.find((c) => c.name === 'Walk-in') : null;
  const first = liveServices()[0];
  const d = {
    intent: 'new_order', text: '',
    customer: walkIn ? { id: walkIn.id, name: walkIn.name, phone: walkIn.phone } : null,
    newCustomer: walkIn ? null : { name: '', phone: '' },
    items: [{ serviceId: first.id, qty: 1 }],
  };
  if (sale) { d.sale = true; d.advance = draftTotal(d); }
  d.nonce = newNonce();
  S.draft = d;
  showTab('counter');
  renderDraft();
  showDraft();
  ($('#draft [data-k="newName"]') ?? $('#draft [data-k="serviceId"]'))?.focus({ preventScroll: true });
}

// The voice story, above every card: the words as they were spoken, then what was understood from
// them (marked as AI's when a model cleaned them up), and under it the form itself.
function storyHtml(d) {
  const over = overpaid(d);
  if (!d.text && !over) return '';
  const read = [cardWords(d), d.intent === 'new_order' ? sheetText(d.sheet) : ''].filter(Boolean).join('. ');
  const byAi = Boolean(d.sheetBy) || d.via === 'local-ai';
  // Two readings that differ on a count or on money, neither sure (server/second-read.js `unsure`): amber, never a tick
  const torn = unsureOf(d).length > 0;
  const tag = torn ? `<span class="story-tag warn">${icon('alert')}${esc(t('twoReadings'))}</span>`
    : `<span class="story-tag${byAi ? ' ai' : ''}">${icon(byAi ? 'spark' : 'check')}${esc(t(byAi ? 'vbRefinedLabel' : 'storyUnderstood'))}</span>`;
  return `<div class="story">
    ${d.text ? `<p class="heard story-line"><span class="story-tag">${icon('mic')}${esc(t('heard'))}</span><q>${esc(d.text)}</q></p>` : ''}
    ${read ? `<p class="story-line story-read">${tag}<span>${esc(read)}</span></p>` : ''}
    ${over ? `<p class="story-line story-over" role="alert"><span class="story-tag warn">${icon('alert')}${esc(t('checkAmounts'))}</span><span>${esc(t('moreThanTotal', { paid: num(over.paid), total: num(over.total) }))}</span></p>` : ''}
  </div>`;
}
// The fields the two readings differ on, where neither is sure (amber until one is picked or the card is changed by hand)
const unsureOf = (d) => (d.unsure ?? []).filter((f) => d.doubts?.[f]);
// Money more than the order can take: an advance above the total, a payment above what is owed, or a change that brings
// the total below what was paid. The server refuses such a save (409 overpaid, below_paid); the card says so first.
function overpaid(d) {
  if (!d) return null;
  if (d.intent === 'new_order' && (d.items ?? []).length) {
    const total = draftTotal(d); const adv = Number(d.advance) || 0;
    return adv > total ? { paid: adv, total } : null;
  }
  const o = d.orderId ? orderById(d.orderId) : null;
  if (d.intent === 'payment' && o) return Number(d.amount) > o.balance ? { paid: Number(d.amount), total: Math.max(0, o.balance) } : null;
  if (d.intent === 'edit_order' && o && (d.items ?? []).length) return o.paid > draftTotal(d) ? { paid: o.paid, total: draftTotal(d) } : null;
  return null;
}

// "How this was understood": what the server did with this one sentence (server/index.js understand, its `how`),
// folded away at the foot of the card in one line ("Understood by: rules + Gemini (agreed) · 0.4 s"). Opened, it
// says which speech engine heard it and in what language, which readers ran and what each added, whose reading is
// shown first and why, what this shop's own corrections taught, any fallback taken, and how long it took.
const HOW_FIELD = { customer: 'customer', name: 'name', phone: 'phone', items: 'items', dueDate: 'readyOn', advance: 'advance', discount: 'discount',
  finalPrice: 'discount', trialDate: 'trialDate', tailorId: 'tailor', tailorName: 'tailor', method: 'method', amount: 'amount', status: 'status',
  sheet: 'measured', values: 'measured', garment: 'garment', price: 'amount', itemName: 'itemName' };
const howFields = (list) => [...new Set((list ?? []).map((f) => HOW_FIELD[f]).filter(Boolean))].map((k) => t(k)).join(', ');
const HOW_ENGINE = { sarvam: 'howEngCloud', local: 'howEngLocal', browser: 'howEngBrowser', flow: 'howEngFlow', typed: 'howEngTyped' };
const HOW_MISS = { limit: 'howMissLimit', resting: 'howMissResting', slow: 'howMissSlow', down: 'howMissDown', none: 'howMissNone', empty: 'howMissEmpty', off: 'howMissOff' };
const aiName = (kind) => (kind === 'gemini' ? 'Gemini' : kind === 'sarvam' ? 'Sarvam AI' : kind === 'ollama' ? t('howAiLocal') : 'AI');
function howHtml(d) {
  const h = d.how;
  if (!h) return '';
  const langName = (k) => LANGS[k]?.label ?? '';
  const m = h.model;
  const ai = aiName(m?.by ?? h.rewrite?.by ?? h.dictationBy);
  const answered = Boolean(m?.answered);
  const doubts = m?.doubts?.length ?? 0;
  // The one line: who read it, how that went, and how long it took
  const who = h.dictation !== undefined ? t('howWhoDict')
    : answered || h.rewrite?.kept ? t('howWhoPlus', { ai }) : t('howWhoRules');
  const tag = answered ? (doubts ? t('howTagDiffer', { n: doubts }) : m.filled?.length ? t('howTagFilled') : t('howTagAgreed'))
    : h.rewrite?.kept ? t('howTagRewrote') : m && !m.replied ? t('howTagMiss') : '';
  const secs = Number.isFinite(h.ms) ? (h.ms / 1000).toFixed(h.ms < 100 ? 2 : 1) : '?'; // 0.04 s, 1.2 s
  const summary = t('howSum', { who: tag ? `${who} (${tag})` : who, s: secs });

  const rows = [];
  const row = (ico, label, lines) => { const list = lines.filter(Boolean); if (list.length) rows.push({ ico, label, list }); };
  // Heard: the speech engine (or typed) and the language
  const engine = t(HOW_ENGINE[h.engine] ?? 'howEngTyped');
  const lang = h.lang ? t(h.langFrom === 'words' ? 'howLangWords' : 'howLangScreen', { lang: langName(h.lang) }) : '';
  row(h.engine === 'typed' ? 'keyboard' : 'mic', t('howRowHeard'), [[engine, lang].filter(Boolean).join(', '),
    h.fellFrom && (h.fellWhy // "Heard by this phone: cloud speech did not answer (no reply in time)"
      ? t('howFellBackWhy', { by: t(h.engine === 'local' ? 'howByLocal' : 'howByPhone'), from: t(h.fellFrom === 'local' ? 'howFromLocal' : 'howFromCloud'), why: t(HOW_MISS[h.fellWhy] ?? 'howMissDown') })
      : t('howFellBack', { from: t(HOW_ENGINE[h.fellFrom] ?? 'howEngCloud') }))]);
  // The shop's own rules, for this kind of shop
  const biz = S.data?.business?.name?.[S.lang] ?? S.data?.business?.name?.en ?? '';
  const listed = (S.data?.services ?? []).filter((x) => !x.hidden).length;
  const ruleGaps = (d.missing ?? []).filter((f) => HOW_FIELD[f]);
  row('tag', t('howRowRules'), [biz && t('howRulesRan', { biz, n: listed }),
    h.amended?.length && howFields(h.amended) ? t('howAmended', { fields: howFields(h.amended) })
      : h.rules === 'unknown' ? t('howRulesNone')
        : answered && howFields(m.filled) ? t('howRulesGap', { fields: howFields(m.filled) }) // what the AI filled, the rules had left out
          : ruleGaps.length ? t('howRulesGap', { fields: howFields(ruleGaps) }) : t('howRulesFull'),
    h.details && t('howDetails', { n: h.details })]);
  // The dictation reader: measurements and style notes grouped by dress
  if (h.dictation !== undefined) row('ruler', t('howRowDict'), [t('howDictation', { n: h.dictation }), h.dictationBy ? t('howDictBy', { ai: aiName(h.dictationBy) }) : t('howDictRules')]);
  // The AI reader: asked or not, and why; what it added; or why it did not answer
  const ask = { lang: t('howAskLang', { lang: langName(h.lang) }), long: t('howAskLong', { n: 8 }), gap: t('howAskGap') };
  const would = { lang: t('howWouldLang', { lang: langName(h.lang) }), long: t('howWouldLong'), gap: t('howWouldGap') };
  const aiLines = [];
  if (m) {
    aiLines.push(ask[h.why]);
    if (!m.replied) aiLines.push(t('howAiMiss', { ai, why: t(HOW_MISS[m.miss] ?? 'howMissDown') }));
    else if (!answered) aiLines.push(t('howAiSawNone', { ai }));
    else {
      if (!doubts && !m.filled?.length) aiLines.push(t('howAiAgreed', { ai }));
      if (m.filled?.length && howFields(m.filled)) aiLines.push(t('howModelFilled', { fields: howFields(m.filled) }));
      if (doubts) aiLines.push(t('howModelDoubts', { fields: howFields(m.doubts) }), t('howOtherKept'));
    }
  } else if (h.why === 'noAi') aiLines.push(t('howAiNone'), would[h.wanted]);
  else if (!h.rewrite) aiLines.push(t({ clear: 'howAiClear', notOrder: 'howAiNotOrder', nothing: 'howAiNothing', card: 'howAiCard', dictation: 'howAiDictUsed' }[h.why] ?? 'howAiClear'));
  if (h.rewrite?.kept && h.rewrite.as) aiLines.push(t('howRewrite', { q: h.rewrite.as }));
  else if (h.rewrite && !m) aiLines.push(h.rewrite.miss ? t('howAiMiss', { ai, why: t(HOW_MISS[h.rewrite.miss] ?? 'howMissDown') }) : t('howAiSawNone', { ai }));
  row('spark', t('howRowAi'), aiLines);
  // Whose reading the card shows, and why
  row('check', t('howRowTrust'), [answered ? (m.trust === 'lang' ? t('howTrustLang', { lang: langName(h.lang) }) : m.first ? t('howTrustAi', { ai }) : t('howTrustHelper', { ai }))
    : h.rewrite?.kept ? t('howTrustRewrite') : t('howTrustRules')]);
  // What this shop's own corrections taught
  if (h.learned !== undefined) {
    row('refresh', t('howRowLearned'), [!h.learned ? t('howLearnedNone')
      : m?.examples ? t('howLearnedUsed', { n: h.learned, m: m.examples })
        : S.data?.features?.localAi ? t('howLearnedKept', { n: h.learned }) : t('howLearnedNoAi', { n: h.learned })]);
  }
  row('waves', t('howRowTime'), [Number.isFinite(h.ms) && t('howTook', { s: secs })]);
  return `<details class="how"${S.howOpen ? ' open' : ''}><summary>${icon('help')}<span class="how-sum">${esc(summary)}</span>${icon('chevron', 'how-chev')}</summary>
    <dl class="how-rows">${rows.map((r) => `<div class="how-row">${icon(r.ico)}<dt>${esc(r.label)}</dt><dd>${r.list.map((x) => `<span>${esc(x)}</span>`).join('')}</dd></div>`).join('')}</dl>
    <p class="how-safe">${icon('check')}${esc(t('howSafe'))}</p></details>`;
}

function renderDraft() {
  const d = S.draft;
  const el = $('#draft');
  $('#console').classList.toggle('compact', Boolean(d));
  keepDraft();
  if (!d) { el.hidden = true; el.innerHTML = ''; return; }
  const canSave = SAVABLE.includes(d.intent);
  el.innerHTML = `
    <div class="draft-head">
      <span class="intent-tile">${icon(INTENT_ICON[d.intent] ?? 'help')}</span>
      <div class="titles"><h2>${esc(draftTitle(d))}</h2>${canSave ? '' : (d.text ? `<p class="heard">${esc(t('heard'))}: <q>${esc(d.text)}</q></p>` : '')}${d.via === 'local-ai' && d.rephrased ? `<p class="heard read-as">${esc(t('readAs', { q: d.rephrased }))}</p>` : ''}${stepsHtml(d)}</div>
    </div>
    ${canSave ? storyHtml(d) : ''}
    <form id="draft-form">
      <div class="draft-body">
        ${d.unused?.length ? callout(t('unusedNums', { nums: d.unused.join(', ') })) : ''}
        ${d.owedAsk ? `<div class="confirm" role="alert">
          <p>${esc(t('err_still_owed', { balance: num(d.owedAsk.balance) }))}</p>
          <div class="confirm-actions">
            <button type="button" class="btn primary small" data-action="take-payment" data-id="${Number(d.owedAsk.id)}">${icon('wallet')}${esc(t('takePayment'))}</button>
            <button type="button" class="btn small" data-action="deliver-anyway">${esc(t('deliverAnyway'))}</button>
          </div></div>` : ''}
        ${bodyFor(d)}
      </div>
      <div class="draft-foot">
        ${canSave ? `<p class="draft-sum">${draftSummaryHtml(d)}</p>
        <p class="hint"><button type="button" class="btn card-mic${S.listening && S.listenFor === 'card' ? ' listening' : ''}" data-action="listen" aria-pressed="${Boolean(S.listening && S.listenFor === 'card')}">${icon('mic')}${esc(t('updateByVoice'))}</button><span>${esc(t('sayToSave'))}</span></p>` : ''}
        <div class="actions">
          ${canSave ? `<button type="button" class="btn" data-action="read-card">${icon('speaker')}${esc(t('readToMe'))}</button>` : ''}
          <button type="button" class="btn" data-action="close">${esc(canSave ? t('cancel') : t('close'))}</button>
          ${canSave ? `<button type="submit" class="btn primary">${icon('check')}${esc(t('save'))}</button>` : ''}
        </div>
      </div>
    </form>
    ${howHtml(d)}`;
  el.hidden = false;
  watchDraftFoot();
}
// The card's Save bar sticks above the tab bar on a phone and grows with its words: its height is kept in
// --draft-foot-h, so a field or button reached with Tab is scrolled clear of it (style.css)
const draftFootSize = window.ResizeObserver ? new ResizeObserver((seen) => {
  for (const e of seen) document.documentElement.style.setProperty('--draft-foot-h', `${Math.ceil(e.target.getBoundingClientRect().height)}px`);
}) : null;
function watchDraftFoot() {
  if (!draftFootSize) return;
  draftFootSize.disconnect();
  const foot = $('#draft .draft-foot');
  if (foot) draftFootSize.observe(foot);
}

// Copy what is on screen back into the draft, so edits survive a re-render and reach the server.
function readDraft() {
  const d = S.draft;
  const val = (k, root = $('#draft')) => $(`[data-k="${k}"]`, root)?.value;
  const cust = val('customer');
  if (cust !== undefined) {
    if (cust === 'new') { d.customer = null; d.newCustomer = { name: val('newName') ?? d.newCustomer?.name ?? d.heardName ?? '', phone: val('newPhone') ?? d.newCustomer?.phone ?? '' }; }
    else if (cust) { const c = customerById(cust); d.customer = c ? { id: c.id, name: c.name, phone: c.phone } : null; d.newCustomer = null; }
    else { d.customer = null; d.newCustomer = null; }
  }
  if (HAS_ITEMS.includes(d.intent)) {
    d.items = $$('#draft tr[data-row]').map((row) => {
      const serviceId = Number(val('serviceId', row));
      const keep = row.dataset.price !== '' && Number(row.dataset.sid) === serviceId;
      const s = serviceById(serviceId); // key and kind let a spoken correction find this line again
      return { serviceId, key: s?.key, kind: s?.kind, qty: qtyFor(val('qty', row), serviceId), ...(keep ? { price: Number(row.dataset.price) } : {}) };
    });
    d.dueDate = val('dueDate') || null;
    if (val('discount') !== undefined) d.discount = Math.max(0, Number(val('discount')) || 0);
    if (val('trialDate') !== undefined) d.trialDate = val('trialDate') || null;
    if (val('tailorId') !== undefined) {
      d.tailorId = val('tailorId') ? Number(val('tailorId')) : null;
      d.tailorName = tailors().find((x) => x.id === d.tailorId)?.name ?? null; // the box wins over the name that was said
    }
  }
  if (d.intent === 'new_order') d.advance = val('advance') ? Number(val('advance')) : null;
  if (d.intent === 'new_order' && d.sheet?.length) d.sheet = d.sheet.map((f, i) => (f.isNote ? f : { ...f, value: val(`sheet_${i}`) ?? f.value }));
  // The shop's own details, as typed: a box that was emptied takes its row away
  if (HAS_ITEMS.includes(d.intent)) {
    for (const x of detailDefs().filter((y) => y.kind === 'text')) {
      const v = val(`detail_${x.key}`);
      if (v !== undefined && v.trim() !== (detailRow(d, x.key)?.value ?? '')) setDetail(d, x.key, v);
    }
  }
  if (d.intent === 'measurement') {
    d.garment = val('garment');
    d.unit = val('unit');
    d.values = Object.fromEntries(MEASURE_FIELDS.map((f) => [f, val(`m_${f}`)]).filter(([, v]) => v !== '' && v !== undefined).map(([f, v]) => [f, Number(v)]));
  }
  if (d.intent === 'payment') { d.amount = Number(val('amount')) || null; d.method = val('method'); }
  if (d.intent === 'status') d.status = val('status');
  if (d.intent === 'set_price' && val('priceItem') !== undefined) { d.serviceId = Number(val('priceItem')); d.price = Math.round(Number(val('price'))) || null; }
  if (d.intent === 'add_service' && val('itemName') !== undefined) { d.name = val('itemName').trim(); d.price = Math.round(Number(val('price'))) || null; }
  if (d.intent === 'add_service' && d.list) {
    d.list.forEach((r, i) => {
      if (val(`itemName_${i}`) !== undefined) r.name = val(`itemName_${i}`).trim();
      if (val(`price_${i}`) !== undefined) r.price = Math.round(Number(val(`price_${i}`))) || null;
    });
  }
  if (d.intent === 'rename_service' && val('itemName') !== undefined) d.name = val('itemName').trim();
  if (d.intent === 'assign_tailor' && val('tailorId') !== undefined) {
    d.tailorId = val('tailorId') ? Number(val('tailorId')) : null;
    d.tailorName = tailors().find((x) => x.id === d.tailorId)?.name ?? null;
  }
  if (val('orderId') !== undefined) d.orderId = val('orderId') ? Number(val('orderId')) : null;
}

// The server names what is missing; these are the boxes on the card that hold it.
const FIELD_CONTROLS = {
  customer: ['newName', 'customer'], items: ['serviceId', 'qty'], order: ['orderId'], amount: ['amount'], itemName: ['itemName'], price: ['price'],
  garment: ['garment'], values: MEASURE_FIELDS.map((f) => `m_${f}`), status: ['status'], due: ['dueDate'], advance: ['advance'],
  discount: ['discount'], trial: ['trialDate'], tailor: ['tailorId'],
};
const PROBLEM_FIELDS = { overpaid: ['amount', 'advance'], order_closed: ['order', 'status'], below_paid: ['items'] };

// Marks the boxes that need fixing and puts the cursor in the first one.
function markProblems(e) {
  const fields = e.body?.fields ?? PROBLEM_FIELDS[e.body?.error] ?? [];
  const bad = fields.flatMap((f) => {
    const keys = FIELD_CONTROLS[f] ?? [];
    // A new customer's name box, when there is one, is the thing to fill in rather than the select above it.
    const found = keys.flatMap((k) => $$(`#draft [data-k="${k}"]`));
    return f === 'customer' && found.length > 1 ? found.slice(0, 1) : found;
  });
  bad.forEach((el) => el.setAttribute('aria-invalid', 'true'));
  const first = bad[0] ?? (fields.includes('items') ? $('#draft [data-action="add-item"]') : null);
  first?.focus();
}

async function save({ spoken = false } = {}) {
  if (S.saving || !S.draft) return;
  readDraft();
  S.saving = true;
  const btn = $('#draft button[type=submit]');
  if (btn) btn.disabled = true;
  try {
    const { owedAsk, ...draft } = S.draft;
    const { reply, ...data } = await api('/api/counter/save', { draft, today: todayISO() });
    S.data = data;
    const text = replyText(reply);
    S.lastSaved = { text, orderId: ['rOrder', 'rOrderDue', 'rEdited', 'rPayment', 'rStatus'].includes(reply.key) ? Number(reply.params?.id) || null : null };
    const thenDeliver = draft.intent === 'payment' && draft.thenDeliver && reply.key === 'rPayment' ? Number(draft.thenDeliver) : null;
    if (thenDeliver) { deliverAfterPayment(thenDeliver, text, { spoken }); return; }
    speak(text);
    renderAfterSave(reply, text);
    if (draft.next) understand(draft.next, { spoken, mic: spoken }); // the second of two orders said together
    renderData();
    announce(text);
    $('#draft .saved [data-action="close"]')?.focus({ preventScroll: spoken });
  } catch (e) {
    const msg = problemText(e);
    const told = speak(msg);
    if (e.body?.error === 'still_owed' && S.draft) {
      // Handing over an order that still owes money: ask, on the card, rather than refuse.
      S.draft.owedAsk = { id: e.body.id, balance: e.body.balance };
      renderDraft();
      announce(msg);
      $('#draft [data-action="take-payment"]')?.focus();
      // the question is answered by voice too: "take payment" or "deliver anyway"
      if (spoken) { const card = S.draft; answerTries = 0; told.then((ok) => { if (ok) listenForAnswer(card); }); }
    } else {
      toast(msg);
      markProblems(e);
    }
  } finally {
    S.saving = false;
    if (btn?.isConnected) btn.disabled = false;
  }
}

// The order slip, sent to the customer when the order is taken. Nothing without a phone number.
function slipLink(o) {
  if (!o || !phone10(o.phone)) return null;
  const lines = [
    `VyapariHelp — ${t('orderNo')} ${o.id}`,
    o.customer,
    ...o.items.map(lineOf),
    ...detailLines(o.sheet),
    o.dueDate ? t('readyOnDate', { date: fmtDate(o.dueDate) }) : '',
    t('slipMoney', { total: num(o.total), paid: num(o.paid), due: num(o.balance) }),
  ];
  return waLink(o.phone, lines.filter(Boolean).join('\n'));
}

// The customer's bill for an order: items and money only, never the measurements.
function invoiceText(o) {
  const line = '------------------------';
  return [
    `🧾 ${t('vbInvoiceTitle')} #${o.id}`, `${t('customer')}: ${o.customer}`, o.phone ? `${t('phone')}: ${fmtPhone(o.phone)}` : '',
    o.dueDate ? t('readyOnDate', { date: fmtDate(o.dueDate) }) : '', ...detailLines(o.sheet), line,
    ...o.items.map((i) => `${lineOf(i)} — ₹${num(lineTotal(i.qty, i.price))}`),
    o.discount > 0 ? `${t('discount')}: −₹${num(o.discount)}` : '', line,
    `${t('vbSubtotal')}: ₹${num(o.total)}`, o.paid > 0 ? `${t('vbAdvance')}: ₹${num(o.paid)}` : '', `${t('vbBalanceDue')}: ₹${num(o.balance)}`,
  ].filter(Boolean).join('\n');
}

function openInvoice(o) {
  if (!o) return;
  const dlg = $('#invoice');
  dlg.dataset.order = o.id;
  $('#invoice-body').innerHTML = `<div class="vb-invoice-sheet">
    <div class="sheet-head">
      <div><h2 id="invoice-title">${esc(t('vbInvoiceTitle'))} #${o.id}</h2><p class="muted sheet-lede">${esc(t('vbInvoiceSub'))}</p></div>
      <button type="button" class="x-btn" data-invoice="close" aria-label="${esc(t('close'))}">${icon('x')}</button>
    </div>
    <div class="vb-invoice-customer-summary">
      <span>👤 <strong>${esc(o.customer)}</strong></span>${o.phone ? `<span>📞 ${esc(fmtPhone(o.phone))}</span>` : ''}
      <span>📅 ${esc(fmtDate(o.createdOn))}</span>${o.dueDate ? `<span>${esc(t('readyOnDate', { date: fmtDate(o.dueDate) }))}</span>` : ''}
    </div>
    ${detailLines(o.sheet).length ? `<ul class="vb-invoice-details">${detailLines(o.sheet).map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
    <table class="vb-invoice-table">
      <thead><tr><th>${esc(t('vbItemName'))}</th><th class="vb-col-qty">${esc(t('vbQty'))}</th><th class="vb-col-price">${esc(t('vbCost'))}</th></tr></thead>
      <tbody>${o.items.map((i) => `<tr><td>${esc(serviceName(serviceById(i.serviceId)))}</td><td>${esc(lineQty(i))}</td><td class="num">${money(lineTotal(i.qty, i.price))}</td></tr>`).join('')}</tbody>
    </table>
    <div class="vb-invoice-totals">
      ${o.discount > 0 ? `<div class="vb-tot-row"><span>${esc(t('discount'))}</span><span>−${money(o.discount)}</span></div>` : ''}
      <div class="vb-tot-row"><span>${esc(t('vbSubtotal'))}</span><span>${money(o.total)}</span></div>
      <div class="vb-tot-row"><span>${esc(t('vbAdvance'))}</span><span>${money(o.paid)}</span></div>
      <div class="vb-tot-row balance"><strong>${esc(t('vbBalanceDue'))}</strong><strong>${money(o.balance)}</strong></div>
    </div>
    <div class="vb-invoice-actions">
      <button type="button" class="btn small" data-invoice="print">🖨️ ${esc(t('print'))}</button>
      <button type="button" class="btn small" data-invoice="copy">${icon('link')}${esc(t('copy'))}</button>
      ${phone10(o.phone) ? `<a class="btn small wa" href="${waLink(o.phone, invoiceText(o))}" target="_blank" rel="noopener">${icon('chat')}WhatsApp</a>` : ''}
    </div>
    <div class="vb-invoice-share" data-share-for="${o.id}">
      <p class="share-label">${esc(t('sendToCustomer'))}</p>
      <div class="share-links">
        <button type="button" class="btn small share-btn" data-share-open="receipt">${icon('link')}${esc(t('receiptPage'))}</button>
        <button type="button" class="btn small share-btn" data-share-open="track">${icon('link')}${esc(t('trackPage'))}</button>
        <button type="button" class="btn small share-btn" data-share-copy="both">${icon('link')}${esc(t('copyLinks'))}</button>
      </div>
    </div>
  </div>`;
  if (!dlg.open) dlg.showModal();
}

function renderAfterSave(reply, text) {
  S.draft = null;
  keepDraft();
  const el = $('#draft');
  const p = reply.params ?? {};
  const slip = ['rOrder', 'rEdited'].includes(reply.key) && p.id;
  const wa = reply.key === 'rStatus' && p.status === 'ready' && p.phone ? waLink(p.phone, t('readyMsg', { name: p.name, id: p.id }))
    : reply.key === 'rOrder' ? slipLink(orderById(p.id)) : null;
  const waLabel = reply.key === 'rOrder' ? t('sendSlip') : t('sendWhatsApp');
  const undo = reply.key === 'rOrder' && p.id ? `<button type="button" class="link-btn quiet" data-action="undo" data-id="${Number(p.id)}">${icon('reset')}${esc(t('undo'))}</button>`
    : reply.key === 'rPayment' && p.paymentId ? `<button type="button" class="link-btn quiet" data-action="undo-payment" data-id="${Number(p.paymentId)}">${icon('reset')}${esc(t('undo'))}</button>` : '';
  el.innerHTML = `<div class="saved">
    ${slip ? `<div class="slip"><span class="slip-label">${esc(t('orderNo'))}</span><span class="slip-no">${Number(p.id)}</span></div>`
    : p.id ? '' : `<span class="seal">${icon('check')}</span>`}
    <p class="answer">${esc(text)}</p>
    <div class="actions">
      <button type="button" class="btn primary" data-action="close">${icon('mic')}${esc(t('newEntry'))}</button>
      <button type="button" class="btn" data-action="read-saved">${icon('speaker')}${esc(t('readToMe'))}</button>
      ${p.id ? `<button type="button" class="btn" data-open-order="${Number(p.id)}">${icon('orders')}${esc(t('openOrder'))}</button>` : ''}
      ${wa ? `<a class="btn wa" href="${wa}" target="_blank" rel="noopener">${icon('chat')}${esc(waLabel)}</a>` : ''}
    </div>
    ${undo}
    <p class="saved-hint">${esc(t('sayAgainHint'))}</p>
  </div>`;
  el.hidden = false;
  el.removeAttribute('aria-busy');
  $('#console').classList.add('compact');
  showDraft(); // the order number in full view
}

// While a sentence is being understood: the typing box waits, and the card shows that work is going on.
function setBusy(on) {
  S.busy = on;
  $$('#type-form input, #type-form button').forEach((c) => { c.disabled = on; });
  const el = $('#draft');
  if (!on) { el.removeAttribute('aria-busy'); return; }
  el.setAttribute('aria-busy', 'true');
  el.innerHTML = `<div class="loading"><span class="spinner"></span><span>${esc(t('micWorking'))}</span></div>
    <div class="skeleton sk-card" aria-hidden="true"><span class="sk-title"></span><span></span><span></span><span class="short"></span></div>`;
  el.hidden = false;
}

function showDraft() {
  const r = $('#draft').getBoundingClientRect();
  // On a phone the card goes to the top, so its Save bar can sit above the tab bar with the card in view
  const phone = window.matchMedia('(max-width: 860px)').matches;
  if (r.top < 70 || r.top > (phone ? 90 : window.innerHeight * 0.5)) $('#draft').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// The big mic tapped while a card is still open. Taking the next order over an unsaved card loses it, so
// the tap asks: change this card by voice (with its own mic, which lights up), save it and then take the
// next order, or just go back to the card.
function micChoice() {
  $('#mic-choice')?.remove();
  const el = document.createElement('div');
  el.id = 'mic-choice';
  el.className = 'confirm mic-choice';
  el.setAttribute('role', 'alertdialog');
  el.setAttribute('aria-labelledby', 'mic-choice-title');
  el.innerHTML = `<p id="mic-choice-title"><strong>${esc(t('micChoiceTitle'))}</strong> ${esc(t('micChoiceBody'))}</p>
    <div class="confirm-actions">
      <button type="button" class="btn primary small" data-choice="update">${icon('mic')}${esc(t('micChoiceUpdate'))}</button>
      <button type="button" class="btn small" data-choice="save-new">${icon('check')}${esc(t('micChoiceSaveNew'))}</button>
      <button type="button" class="btn small" data-choice="back">${esc(t('micChoiceBack'))}</button>
    </div>`;
  $('#draft').before(el);
  el.addEventListener('click', async (e) => {
    const choice = e.target.closest('[data-choice]')?.dataset.choice;
    if (!choice) return;
    el.remove();
    if (choice === 'update') { showDraft(); spotlightCardMic(); S.listenFor = 'card'; toggleMic(); return; }
    if (choice === 'save-new') { await save({}); if (!openDraft()) { S.listenFor = 'counter'; toggleMic(); } return; }
    showDraft();
    spotlightCardMic();
  });
  showDraft();
  spotlightCardMic();
  announce(`${t('micChoiceTitle')} ${t('micChoiceBody')}`);
  $('[data-choice="update"]', el).focus({ preventScroll: true });
}
// The card's own mic lights up for a few seconds, so the eye finds it
function spotlightCardMic() {
  const b = $('#draft .card-mic');
  if (!b) return;
  b.classList.add('spotlight');
  b.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  setTimeout(() => b.classList.remove('spotlight'), 5000);
}

function closeDraft() {
  const hadFocus = $('#draft').contains(document.activeElement);
  $('#mic-choice')?.remove();
  hush();
  S.draft = null;
  renderDraft();
  if (hadFocus) $('#mic').focus({ preventScroll: true });
  $('#type-input').value = '';
  $('#transcript').textContent = '';
}

// Turns an order into a card that can be changed and saved again: who, what, and when.
// A card still open on the counter is not lost: the toast offers it back.
function editOrder(o) {
  if (S.draft && SAVABLE.includes(S.draft.intent)) readDraft();
  const before = S.draft && SAVABLE.includes(S.draft.intent) ? S.draft : null;
  S.draft = {
    intent: 'edit_order', orderId: o.id, text: '',
    customer: { id: o.customerId, name: o.customer, phone: o.phone },
    items: o.items.map((i) => ({ serviceId: i.serviceId, qty: i.qty, price: i.price })),
    dueDate: o.dueDate, discount: o.discount || 0, trialDate: o.trialDate ?? null, tailorId: o.tailorId ?? null,
    // its details can be changed with it (the km reading, what was wrong); anything else on the sheet stays as it is
    ...(detailDefs().length ? { sheet: structuredClone(o.sheet ?? []) } : {}),
  };
  $('#sheet').close();
  showTab('counter');
  renderDraft();
  showDraft();
  $('#draft [data-k="serviceId"]')?.focus({ preventScroll: true });
  if (before) toast(t('cardPutAside'), { ms: 8000, action: { label: t('undo'), run: () => { S.draft = before; renderDraft(); showDraft(); } } });
}

// The card said back in a few words, so it can be checked without looking: "Lakshmi, 2 Blouse,
// ready Fri, 4 Dec, advance ₹300. Say save." After a correction, only what changed is said.
const AMENDABLE = ['new_order', 'edit_order', 'payment', 'measurement', 'status', 'add_service', 'set_price', 'undo_order', 'undo_payment', 'assign_tailor'];
function readBack(d, changed, prev) {
  const sizes = changed ? 0 : (d.sheet ?? []).filter((f) => !f.isNote && !isDetail(f)).length;
  // the shop's own details are said in full: there are only a few, and a wrong bike number matters
  const said = [cardWords(d, changed, prev), changed ? '' : detailsText(d.sheet, { said: true }), sizes ? t('measCount', { n: sizes }) : ''].filter(Boolean).join(', ');
  return said ? `${said}. ${t('saySave')}` : '';
}
// The card in words, without the question at the end.
function cardWords(d, changed, prev) {
  const name = d.customer?.name ?? d.newCustomer?.name ?? '';
  const valuesSaid = (only) => Object.entries(d.values ?? {}).filter(([k, v]) => !only || prev?.values?.[k] !== v)
    .map(([k, v]) => `${t(`f_${k}`)} ${v}`).join(', ');
  const part = {
    customer: name,
    phone: d.newCustomer?.phone ? `${t('phone')} ${d.newCustomer.phone}` : '',
    items: (d.items ?? []).map(lineWords).join(', '),
    sheet: detailsText(d.sheet, { said: true }),
    dueDate: d.dueDate ? t('rbReady', { date: fmtDate(d.dueDate) }) : '',
    advance: d.advance ? t('advanceAmt', { amount: num(d.advance) }) : '',
    amount: d.amount ? money(d.amount) : '',
    method: d.method ? t(`m_${d.method}`) : '',
    values: valuesSaid(Boolean(changed)),
    unit: d.unit ? t(`unit_${d.unit}`) : '',
    garment: serviceName(serviceByKey(d.garment)),
    status: d.status ? stageWord(d.status) : '',
    orderId: d.orderId ? `${t('order')} ${d.orderId}` : '',
    discount: Number(d.discount) > 0 ? t('discountAmt', { amount: num(d.discount) }) : '',
    trialDate: d.trialDate ? t('trialOn', { date: fmtDate(d.trialDate) }) : '',
    tailorId: tailors().find((x) => x.id === d.tailorId)?.name ?? '',
  };
  part.itemName = d.intent === 'add_service' ? (d.name ?? '') : '';
  part.price = ['add_service', 'set_price'].includes(d.intent) && d.price ? money(d.price) : '';
  part.fullBalance = part.amount;
  part.finalPrice = part.discount;
  part.tailorName = part.tailorId;
  let parts;
  if (changed) parts = [...new Set(changed)].map((c) => part[c]);
  else if (d.intent === 'new_order' || d.intent === 'edit_order') parts = [name, part.items, part.dueDate, part.discount, part.advance];
  else if (d.intent === 'payment') parts = [name, part.amount, part.method];
  else if (d.intent === 'measurement') parts = [`${name} ${part.garment}`.trim(), valuesSaid(false)];
  else if (d.intent === 'status') parts = [d.orderId ? t('rbStatus', { id: d.orderId, status: part.status }) : `${name} ${part.status}`];
  else if (d.intent === 'assign_tailor') parts = [draftTitle(d)];
  else if (d.intent === 'add_service' && d.list) parts = [t('addToList'), priceRowsSaid(d)];
  else if (d.intent === 'add_service') parts = [t('add_service'), part.itemName, part.price, d.similar ? t('itemLooksLike', { name: serviceName(serviceById(d.similar.serviceId)) || d.similar.name, price: num(d.similar.price) }) : ''];
  else if (d.intent === 'set_price' && d.fromAdd) parts = [t('addIsPriceChange', { name: serviceName(serviceById(d.serviceId)) || d.name, from: num(serviceById(d.serviceId)?.price ?? d.from ?? 0), price: num(d.price ?? 0) })];
  else if (d.intent === 'set_price') parts = [t('setPriceSay', { name: serviceName(serviceById(d.serviceId)), price: num(d.price ?? 0) })];
  else if (d.intent === 'remove_service') parts = [t('hideSay', { name: listedName(d) })];
  else if (d.intent === 'restore_service') parts = [t('restoreSay', { name: listedName(d), price: num(d.price ?? 0) })];
  else if (d.intent === 'rename_service') parts = [t('renameSay', { from: listedName(d), name: d.name ?? '' })];
  else if (d.intent === 'undo_order') parts = [t('undoOrderSay', { id: d.orderId, name: d.customer?.name ?? '' })];
  else if (d.intent === 'undo_payment') parts = [t('undoPaymentSay', { amount: num(d.amount ?? 0), name: d.customer?.name ?? '' })];
  else return '';
  return [...new Set(parts.filter(Boolean))].join(', ');
}

// ---------------------------------------------------------------- the spoken answer
// Nothing is saved by a button alone: after the card is read back, the app asks "Shall I save it?
// Please say yes", and listens for the answer by itself. "Yes" saves, "no" cancels, and anything else
// is taken as a correction ("advance 500"), read back, and asked again. It listens twice at most, then
// waits for a tap on the mic, so a silent shop is never recorded for long.
const ANSWER_TRIES = 2;
let answerTries = 0;
function listenForAnswer(d) {
  if (S.draft !== d || !SAVABLE.includes(d.intent) || S.listening || S.busy || S.saving || S.tab !== 'counter' || document.hidden) return;
  if (S.mode === 'flow') { $('#type-input')?.focus({ preventScroll: true }); return; } // the yes comes through Flow, typed into the box
  if (answerTries >= ANSWER_TRIES) return;
  answerTries++;
  S.listenFor = 'counter';
  answerBySpeech();
}

// by: when this phone listens in place of another engine ({ fellFrom, why }); wait: words being said first
async function answerInBrowser(by = null, wait = null) {
  if (wait) await wait;
  const rec = new Recognition();
  rec.continuous = false;
  rec.interimResults = false;
  rec.lang = LANGS[S.lang].speech;
  let text = '';
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    S.rec = null;
    setListening(false);
    if (text) { S.heardBy = { engine: 'browser', fellFrom: by?.fellFrom ?? null, why: by?.why ?? null }; heard(text); }
  };
  rec.onresult = (e) => { text = [...e.results].map((r) => r[0]?.transcript ?? '').join(' ').trim(); };
  rec.onerror = () => { /* silence, or no mic: the card simply stays, with its buttons */ };
  rec.onend = finish;
  const timer = setTimeout(() => { try { rec.stop(); } catch { finish(); } }, 8000);
  S.rec = { stop: () => { try { rec.stop(); } catch { /* already stopped */ } setTimeout(finish, 400); } };
  setListening(true);
  $('#mic-label').textContent = t('answerListening');
  try { rec.start(); } catch { finish(); }
}

// A short answer ("yes"), heard by the engine in use now: the chosen one, or the one standing in for it
function answerBySpeech() {
  const pick = speechPick(RECORDED[S.mode]?.ready() ? S.mode : 'browser');
  if (pick.engine !== 'browser') answerRecorded(RECORDED[pick.engine], pick);
  else if (Recognition) answerInBrowser(pick);
}

// For Sarvam and local Whisper: records until the speaker stops (or says nothing), then sends it.
async function answerRecorded(engine, pick = {}) {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch { return; }
  const chunks = [];
  const rec = new MediaRecorder(stream);
  let spokeAt = 0;
  let lastLoud = 0;
  let done = false;
  let meter = null;
  let audioCtx = null;
  const started = performance.now();
  const stop = () => { if (rec.state === 'recording') rec.stop(); };
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    audioCtx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Uint8Array(analyser.fftSize);
    meter = setInterval(() => {
      analyser.getByteTimeDomainData(buf);
      let peak = 0;
      for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
      const now = performance.now();
      if (peak > 10) { if (!spokeAt) spokeAt = now; lastLoud = now; }
      // stop a moment after the voice does; give up when nobody speaks; never run long
      if ((spokeAt && now - lastLoud > 1000) || (!spokeAt && now - started > 6000) || now - started > 10000) stop();
    }, 80);
  } catch {
    spokeAt = started; // no meter on this device: record a short answer and send it
    meter = setTimeout(stop, 4000);
  }
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.onstop = async () => {
    if (done) return;
    done = true;
    clearInterval(meter);
    clearTimeout(meter);
    stream.getTracks().forEach((tr) => tr.stop());
    audioCtx?.close().catch(() => {});
    S.rec = null;
    setListening(false);
    if (!spokeAt) return;
    setConsole('working');
    $('#mic-label').textContent = t('micWorking');
    let text = '', fell = false;
    try {
      const got = await transcribeVia(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }), engine.kind, pick);
      text = got.text;
      if (text) S.heardBy = got;
    } catch (e) { // the card stays as it is; when the server says so, this phone hears the answer once more
      fell = speechFellBack(e, (p, said) => answerInBrowser(p, said));
    }
    setConsole('idle');
    if (!fell) $('#mic-label').textContent = t('micIdle');
    if (text) heard(text);
  };
  S.rec = { stop };
  setListening(true);
  $('#mic-label').textContent = t('answerListening');
  rec.start();
}

// The boxes a correction changed light up for a moment, so the eye goes to them.
const CHANGED_KEYS = {
  advance: ['advance'], dueDate: ['dueDate'], items: ['serviceId', 'qty'], customer: ['customer', 'newName'], phone: ['newPhone'],
  amount: ['amount'], method: ['method'], fullBalance: ['amount'], values: MEASURE_FIELDS.map((f) => `m_${f}`),
  unit: ['unit'], garment: ['garment'], status: ['status'], orderId: ['orderId'],
  discount: ['discount'], finalPrice: ['discount'], trialDate: ['trialDate'], tailorName: ['tailorId'], tailorId: ['tailorId'],
};
function flashChanged(changed) {
  const boxes = new Set(changed.flatMap((c) => CHANGED_KEYS[c] ?? []).flatMap((k) => $$(`#draft [data-k="${k}"]`))
    .map((el) => el.closest('.field, tr[data-row]') ?? el));
  if (changed.includes('sheet') && $('#draft .details-box')) boxes.add($('#draft .details-box'));
  boxes.forEach((b) => { b.classList.add('changed'); setTimeout(() => b.classList.remove('changed'), 2500); });
}

// "Read it back": the card that is open is read again and the answer listened for; with no card
// open, the order just saved is read in full (who, what, total, paid, ready date, measurements).
// Nothing changes, so the next thing said is simply the next order.
function savedOrderWords(o) {
  return [orderSpeech(o).replace(/\.$/, ''), `${t('total')} ${money(o.total)}`, o.paid > 0 ? t('advanceAmt', { amount: num(o.paid) }) : '', sheetText(o.sheet, { said: true })]
    .filter(Boolean).join(', ').concat('.');
}
async function readItBack({ mic = false } = {}) {
  $('#type-input').value = '';
  const d = S.draft && SAVABLE.includes(S.draft.intent) ? S.draft : null;
  if (d) {
    readDraft();
    // asked for in full: every measurement is said, not just how many there are
    const words = [[cardWords(d), sheetText(d.sheet, { said: true })].filter(Boolean).join(', '), t('saySave')].filter(Boolean).join('. ');
    announce(words);
    answerTries = 0;
    const ok = await speak(words);
    if (ok && mic) listenForAnswer(d);
    return;
  }
  const o = S.lastSaved?.orderId ? orderById(S.lastSaved.orderId) : null;
  const words = o ? `${t('orderNo')} ${o.id}. ${savedOrderWords(o)}` : S.lastSaved?.text || t('nothingToRead');
  announce(words);
  toast(words, { ms: 9000 });
  speak(words);
}

// spoken: the sentence came from the mic, so problems are said out loud too.
// typed: it came from the typing box, so the cursor goes on to Save.
// mic: it came from the real microphone, so after the card is read back the answer is listened for.
// Every card carries a token of its own: the server saves a card sent twice (a double tap, a retry) once.
// Another card in place of the one open (a choice made on it): shown, with what it changes lit up
function useCard(card) {
  S.draft = { ...card, nonce: newNonce() };
  renderDraft();
  showDraft();
  keepDraft();
  if (card.changedOnOpen?.length) flashChanged(card.changedOnOpen);
  announce(draftTitle(S.draft));
}
const newNonce = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
// `card`: said into the card's own mic, so the sentence changes the card that is open and never takes its place.
// Sentences said (or typed) while one is still being read or saved wait their turn, in the order they came:
// none is dropped, and each is read against the card the one before it left.
const heardQueue = [];
async function understand(text, opts = {}) {
  heardQueue.push([text, opts]);
  if (heardQueue.running) return;
  heardQueue.running = true;
  try {
    while (heardQueue.length) {
      while (S.saving || S.busy) await new Promise((r) => setTimeout(r, 50)); // a save under way finishes first
      const [next, o] = heardQueue.shift();
      await understandNow(next, o);
    }
  } finally { heardQueue.running = false; }
}
async function understandNow(text, { spoken = false, typed = false, mic = false, card = false } = {}) {
  if (S.busy || S.saving) return; // the card is being replaced or saved: a "save" now would read the wrong card
  $('#mic-choice')?.remove();
  const asked = voiceCommand(text);
  if (asked === 'readback') { readItBack({ mic }); return; } // not waited for: the next sentence need not wait for the voice
  const command = S.draft && SAVABLE.includes(S.draft.intent) ? asked : null;
  if (S.draft?.owedAsk && owedAnswer(text, command, { spoken, mic })) return;
  // A spoken yes on a card read two ways (neither sure) is not a save: which one is right is picked with a tap first
  if (command === 'save' && !typed && unsureOf(S.draft).length) {
    $('#type-input').value = '';
    renderDraft();
    $('#draft .also-heard [data-action="use-doubt"]')?.focus({ preventScroll: true });
    const said = t('twoReadingsSay');
    toast(said, 8000); announce(said);
    if (spoken) speak(said);
    return;
  }
  if (command === 'save') { $('#type-input').value = ''; return save({ spoken }); }
  if (command === 'cancel') {
    const next = S.draft.next;
    closeDraft(); if (spoken) speak(t('cancelledSaid')); announce(t('cancelledSaid'));
    if (next) understand(next, { spoken, mic });
    return;
  }
  $('#transcript').textContent = text;
  setConsole('working');
  $('#mic-label').textContent = t('micWorking');
  if (S.draft) readDraft(); // keep edits made on the card, in case this sentence is not understood
  const prev = S.draft;
  // With a card open, the server may read the sentence as a change to it ("advance 500").
  let current;
  if (prev && AMENDABLE.includes(prev.intent)) {
    const { owedAsk, ...card } = prev; // a question on the card is not part of it
    current = card;
  }
  setBusy(true);
  let draft = null, changed = null, lang = null;
  try {
    ({ draft, changed, lang } = await api('/api/counter/understand', { text, lang: S.lang, today: todayISO(), ...(current ? { current, ...(card ? { amend: true } : {}) } : {}) }));
  } catch (e) {
    const msg = problemText(e);
    toast(msg);
    if (spoken) speak(msg);
  } finally {
    setBusy(false);
    setConsole('idle');
    $('#mic-label').textContent = t('micIdle');
  }
  if (!draft) { renderDraft(); return; } // put back whatever was on the card before
  // Which engine wrote these words down, and whether it stood in for another (and why)
  const by = typed ? null : S.heardBy;
  S.heardBy = null;
  if (draft.how) {
    draft.how.engine = typed ? 'typed' : by?.engine ?? S.mode;
    if (by?.fellFrom) { draft.how.fellFrom = by.fellFrom; if (by.why) draft.how.fellWhy = by.why; }
    else if (!typed && draft.how.engine === 'browser' && S.fellFrom) draft.how.fellFrom = S.fellFrom;
  }
  $('#type-input').value = '';
  // The reply is in the language that was spoken: a Telugu sentence on an English screen turns the screen,
  // the sheet and the voice to Telugu. (A sentence in English letters says nothing, and changes nothing.)
  // When a language is locked (not "Any language"), the screen stays in it even if a word is heard as another.
  const locked = S.mode === 'sarvam' && !S.anyLang;
  if (!locked && lang && lang !== S.lang && LANGS[lang] && SAVABLE.includes(draft.intent)) setLang(lang);
  // A line whose item this page has not seen yet (one made on the server since it loaded) is never shown as another item
  if ((draft.items ?? []).some((it) => !serviceById(it.serviceId))) { try { S.data = await api('/api/state'); } catch { /* shown as it can be */ } }
  settleDraft(draft);
  if (typed && draft.intent === 'unknown') draft.typed = true;
  // Said instead of tapped (voice-commands.js on the server): the card that is open stays as it was
  if (sayInstead(draft, prev, { spoken, mic })) return;
  // Asked to go somewhere ("show late orders"): go there, say so, and leave the card as it was
  if (draft.intent === 'navigate') { S.draft = prev ?? null; renderDraft(); navigate(draft, spoken); return; }
  // "Send Lakshmi's bill": the card stays as it was, and WhatsApp is one tap away
  if (draft.intent === 'share') { S.draft = prev ?? null; renderDraft(); sendBill(draft, spoken); return; }
  // With an order open, a sentence not understood (noise, a half word) or a question never takes its
  // place: the card stays, and a question's answer goes to Shop Insights.
  if (prev && SAVABLE.includes(prev.intent) && ['unknown', 'question'].includes(draft.intent)) {
    S.draft = prev;
    renderDraft();
    const said = draft.intent === 'question' && draft.answer ? replyText(draft.answer) : t(typed ? 'notCaughtKeptTyped' : 'notCaughtKept');
    if (draft.intent === 'question' && draft.answer) carryToAsk({ ...draft, text });
    else toast(said, 6000);
    // Only a question is answered out loud; a half-heard pause is a quiet toast, not a speech
    const told = spoken ? speak(draft.intent === 'question' ? said : '') : null;
    if (mic && draft.intent === 'unknown') told?.then((ok) => { if (ok) listenForAnswer(prev); });
    announce(said);
    return;
  }
  if (changed?.length && prev) {
    // A correction: the same card with those fields changed, and only they are said back
    S.draft = { ...draft, nonce: prev.nonce ?? newNonce(), ...(prev.allowOwed ? { allowOwed: true } : {}) };
    renderDraft();
    flashChanged(changed);
    const said = readBack(S.draft, changed, prev);
    answerTries = 0;
    const card = S.draft;
    // The change lands on the card and flashes; it is not spoken. speak('') still cuts short
    // any read-out running, and the mic reopens for the next words or the yes.
    const told = spoken ? speak('') : null;
    if (mic) told?.then((ok) => { if (ok) listenForAnswer(card); });
    announce(said || draftTitle(S.draft));
    if (typed) ($('#draft button[type=submit]') ?? $('#type-input')).focus({ preventScroll: true });
    return;
  }
  // The card's own mic never replaces the card: a sentence that was no change to it leaves it as it was
  if (card && prev && SAVABLE.includes(prev.intent)) {
    S.draft = prev;
    renderDraft();
    toast(t('cardKeptNotChange'), 6000);
    if (spoken) speak('');
    announce(t('cardKeptNotChange'));
    return;
  }
  draft.nonce = newNonce();
  S.draft = draft;
  renderDraft();
  showDraft();
  // A new card in place of one not saved (the next customer spoke too soon): the old one is one tap back
  const putAside = prev && SAVABLE.includes(prev.intent) && SAVABLE.includes(draft.intent);
  if (putAside) toast(t('cardPutAside'), { ms: 8000, action: { label: t('undo'), run: () => { S.draft = prev; renderDraft(); showDraft(); } } });
  // What was said lands on the card in writing; the app only speaks to answer a question.
  // The speaker button on the card ("Read this to me") says the card out loud when asked.
  // An undo, a price, a saved order changed, or "which Priya?": said out loud, since the owner may not be looking
  const which = draft.candidates?.length && !draft.customer;
  const said = draft.intent === 'question' ? (['rClose', 'rRemind'].includes(draft.answer?.key) ? askText(draft.answer) : replyText(draft.answer))
    : draft.intent === 'pick_order' ? t('pickOrderAsk', { name: draft.customer?.name ?? '', n: draft.choices?.length ?? 0 })
    : which ? t('whichOneSay', { names: draft.candidates.map((c) => c.name).join(` ${t('orWord')} `) })
      : SAY_BACK.includes(draft.intent) || draft.undoing ? readBack(draft) : '';
  if (draft.changedOnOpen?.length) flashChanged(draft.changedOnOpen);
  // Two orders in one breath: this card is the first, and the next is read after its yes (or its no)
  if (draft.next) toast(t('nextOrderSaid', { next: draft.next }), 9000);
  answerTries = 0;
  const told = speak(draft.intent === 'question' || spoken || mic ? said : '');
  if (mic && SAVABLE.includes(draft.intent)) told.then((ok) => { if (ok) listenForAnswer(draft); });
  announce([`${draftTitle(draft)}.`, `${t('heard')}: ${text}.`, said || (SAVABLE.includes(draft.intent) ? readBack(draft) : '')].filter(Boolean).join(' '));
  if (typed) ($('#draft button[type=submit]') ?? $('#type-input')).focus({ preventScroll: true });
}

// ---------------------------------------------------------------- listening
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const setConsole = (state) => { $('#console').dataset.state = state; };

function setListening(on) {
  // Each mic says, as well as shows, whether it is listening (aria-pressed, in step with .listening)
  const press = (el, yes) => { if (!el) return; el.classList.toggle('listening', yes); el.setAttribute('aria-pressed', String(yes)); };
  press($('#ask-mic'), on && S.listenFor === 'ask');
  press($('#ask-panel-mic'), on && S.listenFor === 'ask');
  press($('#draft .card-mic'), on && S.listenFor === 'card');
  press($('#supply-mic'), on && S.listenFor === 'supplies');
  press($('#price-mic'), on && S.listenFor === 'prices');
  if (on && S.listenFor === 'prices' && !PRICE.pending) priceStatus(t('priceListening'), 'listening');
  if (!on) $('#price-mic')?.style.setProperty('--level', '0');
  S.listening = on;
  setConsole(on ? 'listening' : 'idle');
  $('#mic').setAttribute('aria-pressed', String(on));
  $('#mic').setAttribute('aria-label', t(on ? 'micListening' : 'micIdle'));
  $$('[data-action="listen"]').forEach((b) => press(b, on));
  $('#mic-label').textContent = t(on ? 'micListening' : 'micIdle');
}

const fmtElapsed = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

function updateMicTimer(elapsedSec) {
  const suffix = ` (${fmtElapsed(elapsedSec)})`;
  if ($('#mic-label')) $('#mic-label').textContent = t('micListening') + suffix;
}

// by: when this phone listens in place of another engine ({ fellFrom, why }); wait: words being said first
async function listenInBrowser(by = null, wait = null) {
  if (wait) await wait;
  if (!Recognition) {
    micTrouble('nNoSpeechBody');
    if (S.tab === 'counter') $('#type-input')?.focus();
    return;
  }
  let committedText = '';
  let sessionFinal = '';
  let sessionInterim = '';
  let manualStop = false;
  let finalized = false;
  let activeRec = null;
  let restartTimer = null;
  let consecutiveErrors = 0;
  let sessionStartMs = 0;
  const startedAt = Date.now();
  const txEl = $('#transcript');
  if (txEl) txEl.textContent = '';

  const tickTimer = setInterval(() => {
    if (S.listening && !manualStop) updateMicTimer(Math.floor((Date.now() - startedAt) / 1000));
  }, 1000);

  const commitSession = () => {
    const piece = [sessionFinal.trim(), sessionInterim.trim()].filter(Boolean).join(' ').trim();
    if (piece) committedText = (committedText ? `${committedText} ` : '') + piece;
    sessionFinal = '';
    sessionInterim = '';
  };

  const renderLiveTranscript = () => {
    const cur = [committedText, sessionFinal.trim(), sessionInterim.trim()].filter(Boolean).join(' ').trim();
    if (txEl) txEl.textContent = cur;
    if (S.listenFor === 'ask') askInput().value = cur;
    if (S.listenFor === 'supplies') $('#supply-input').value = cur;
    if (S.listenFor === 'prices' && cur && S.listening && !PRICE.pending) priceStatus(`“${cur}”`, 'listening');
  };

  const finalize = () => {
    if (finalized) return;
    finalized = true;
    clearTimeout(restartTimer);
    clearInterval(tickTimer);
    commitSession();
    setListening(false);
    const text = committedText.trim() || txEl?.textContent.trim() || '';
    if (text) { S.heardBy = { engine: 'browser', fellFrom: by?.fellFrom ?? null, why: by?.why ?? null }; heard(text); }
  };

  const startSession = () => {
    if (!S.listening || manualStop || finalized) return;
    const rec = new Recognition();
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.lang = LANGS[S.lang].speech;
    sessionStartMs = Date.now();

    rec.onresult = (e) => {
      consecutiveErrors = 0;
      let fin = '';
      let interim = '';
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        const part = res[0]?.transcript ?? '';
        if (res.isFinal) {
          const clean = part.trim();
          if (clean) fin = (fin ? `${fin} ` : '') + clean;
        } else {
          interim += part;
        }
      }
      sessionFinal = fin.trim();
      sessionInterim = interim.trim();
      renderLiveTranscript();
    };

    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        manualStop = true;
        micTrouble('nMicBlocked2');
        finalize();
        return;
      }
      if (!['no-speech', 'aborted', 'network'].includes(e.error)) {
        consecutiveErrors++;
        console.warn('Speech error:', e.error);
      }
    };

    rec.onend = () => {
      if (activeRec !== rec) return;
      activeRec = null;
      commitSession();
      renderLiveTranscript();
      if (S.listening && !manualStop) {
        const quickDrop = Date.now() - sessionStartMs < 400;
        const delay = quickDrop ? Math.min(1000, 200 * ++consecutiveErrors) : 120;
        if (consecutiveErrors > 10) {
          toast(t('speechFailed'), 7000);
          manualStop = true;
          finalize();
          return;
        }
        // Wait briefly before restarting so Chromium releases the previous speech handle cleanly
        restartTimer = setTimeout(startSession, delay);
        return;
      }
      finalize();
    };

    activeRec = rec;
    try {
      rec.start();
    } catch {
      activeRec = null;
      if (S.listening && !manualStop) {
        consecutiveErrors++;
        if (consecutiveErrors <= 10) restartTimer = setTimeout(startSession, 250);
        else { toast(t('speechFailed'), 7000); manualStop = true; finalize(); }
      }
    }
  };

  S.rec = {
    stop: () => {
      manualStop = true;
      clearTimeout(restartTimer);
      clearInterval(tickTimer);
      if (activeRec) {
        try { activeRec.stop(); } catch { finalize(); }
        setTimeout(() => { if (!finalized) finalize(); }, 450);
      } else {
        finalize();
      }
    },
  };

  setListening(true);
  updateMicTimer(0);
  startSession();
}

// Engines that record here and send the audio to the server: local Whisper, or Sarvam (cloud).
const RECORDED = {
  local: { kind: 'local', ready: () => S.data.features.localSpeech, notSet: 'localNotReady', query: '' },
  sarvam: { kind: 'sarvam', ready: () => S.data.features.sarvam, notSet: 'sarvamNotReady', query: '&engine=cloud' },
};

// ---------------------------------------------------------------- when a speech engine fails
// The server tries cloud speech and, when it fails and this computer has Whisper, the same audio once on
// Whisper; its answer says which engine wrote the words down (engine) and why the cloud did not (fellFrom,
// why). When no engine there could, the server says the phone should listen (fallback: 'browser'): the page
// says so in a few words and listens again at once with the browser's own speech, so the owner only repeats
// the sentence. The engine that worked is kept for a while, as the AI readers rest (server/local-ai.js): a
// failing cloud is not asked first on every turn. 2 minutes when it was down or slow, 10 when out of credit.
// A miss on one clip (no words came back) is not rested: only that turn is heard here.
const SPEECH_REST_MS = { limit: 10 * 60 * 1000, down: 2 * 60 * 1000, slow: 2 * 60 * 1000, resting: 2 * 60 * 1000 };
const SP = { until: 0, use: null, from: null, why: null }; // the engine standing in, until when, for which, and why
const ENGINE_OF = { cloud: 'sarvam', local: 'local' }; // the server's names for them, and the page's
// The engine to hear with now: the chosen one, or the one standing in for it while it rests. { engine, fellFrom?, why? }
function speechPick(chosen) {
  const usable = SP.use === 'browser' ? Boolean(Recognition) : SP.use === 'local' ? Boolean(S.data?.features?.localSpeech) : false;
  if (SP.until > Date.now() && usable && SP.from === chosen) return { engine: SP.use, fellFrom: SP.from, why: SP.why };
  return { engine: chosen };
}
function speechRest(use, from, why) {
  const ms = SPEECH_REST_MS[why];
  if (ms) Object.assign(SP, { until: Date.now() + ms, use, from, why });
}
// One recording to the server. { text, engine, fellFrom, why }, or it throws with the server's answer in e.body.
async function transcribeVia(blob, engine, pick = {}) {
  const cloud = engine === 'sarvam';
  const res = await reach(`/api/transcriptions?lang=${cloud && S.anyLang ? 'auto' : S.lang}${cloud ? '&engine=cloud' : ''}`, {
    method: 'POST', headers: { 'content-type': blob.type || 'audio/webm' }, body: blob,
  });
  const body = await res.json().catch((e) => { if (isTimeout(e)) throw timedOut(`/api/transcriptions?${cloud ? 'engine=cloud' : ''}`); return {}; });
  if (!res.ok) throw Object.assign(new Error(body.error || String(res.status)), { body, status: res.status });
  const got = { text: String(body.text ?? '').trim(), engine: ENGINE_OF[body.engine] ?? engine,
    fellFrom: ENGINE_OF[body.fellFrom] ?? pick.fellFrom ?? null, why: body.why ?? pick.why ?? null };
  // The server's Whisper heard it in the cloud's place: for a while it is asked directly
  if (body.fellFrom) speechRest('local', got.fellFrom, got.why);
  return got;
}
// Where this listening's words could be typed instead
const typeBox = () => (S.listenFor === 'ask' ? askInput() : S.listenFor === 'supplies' ? $('#supply-input') : S.tab === 'assistant' ? $('#agent-input') : $('#type-input'));
// The server said no engine there could write it down (e.body.fallback === 'browser'). The owner is told in a
// few words, in the shop's language, and again(pick, said) listens once more with this phone's own speech once
// those words are said. With no speech in this browser, the type box is focused instead. True when handled.
function speechFellBack(e, again) {
  const b = e?.body;
  if (b?.fallback !== 'browser') return false;
  const from = b.from === 'local' ? 'local' : 'sarvam';
  const why = b.why || 'down';
  const words = { from: t(from === 'local' ? 'spFromLocal' : 'spFromCloud'), why: t(HOW_MISS[why] ?? 'howMissDown') };
  const where = S.tab === 'assistant' ? 'assistant' : 'counter';
  const box = typeBox();
  const note = Recognition
    ? showNotice(where, { key: 'speech', kind: 'speech', title: t('nSpeechTitle'), body: t('nSpeechFellBody', words) })
    : showNotice(where, { key: 'speech', kind: 'speech', title: t('nSpeechFailTitle'), body: t('nSpeechTypeBody', words), action: { label: t('nTypeInstead'), run: () => box?.focus() } });
  const say = t(Recognition ? 'spFellSay' : 'spFellType', words);
  if (!note?.offsetParent) toast(say, 7000); // the notice is on another page (Supplies): said in a toast too
  const said = speak(say, { device: true });
  if (!Recognition) { box?.focus({ preventScroll: true }); return true; }
  speechRest('browser', from, why);
  again({ engine: 'browser', fellFrom: from, why }, said);
  return true;
}
// Rotate rolling audio segments every 22s so Sarvam's 30s single-clip limit never cuts off long speeches.
const SEGMENT_MS = 22000;
// A short pause closes the segment so far (its words appear while the mic keeps listening); only a long
// silence ends the turn. Thinking of the next item, or the phone number, is never cut off.
const SEG_QUIET_MS = 1200;
const END_QUIET_MS = 3500;

async function listenRecorded(engine, pick = {}) {
  if (!engine.ready()) {
    noticeSpeech('nSpeechBody2');
    S.fellFrom = S.mode; // the card's "How this was understood" says the browser listened in its place
    refreshMode(); // standing in for now, not chosen: nothing is remembered
    const next = RECORDED[S.mode];
    return next && next !== engine && next.ready() ? listenRecorded(next) : listenInBrowser();
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch {
    micTrouble('nMicBlocked2');
    return;
  }

  let manualStop = false;
  let finalized = false;
  let activeSegRec = null;
  let segTimer = null;
  let segCounter = 0;
  const startedAt = Date.now();
  const transcriptParts = [];
  const uploadPromises = [];
  let fatalErr = null;
  const labelEl = $('#mic-label');
  const txEl = $('#transcript');
  if (txEl) txEl.textContent = '';

  const tickTimer = setInterval(() => {
    if (S.listening && !manualStop) updateMicTimer(Math.floor((Date.now() - startedAt) / 1000));
  }, 1000);

  // The mic follows the voice. The room's own level is tracked (floor), and a voice is what rises clearly
  // above it, so a noisy hall does not count as speech. A short pause closes the segment so far, which is
  // sent while the mic goes on listening: words said during that sending land in the next segment. A long
  // silence ends the turn, so the room's noise after the sentence is never sent (Sarvam turns silence into
  // invented words). A segment in which no voice was heard is not sent at all. A tap still stops it.
  let meterOn = false;
  let meter = null;
  let audioCtx = null;
  let curSeg = null; // the segment being recorded: whether a voice was heard in it
  let rotate = () => {};
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    audioCtx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Uint8Array(analyser.fftSize);
    meterOn = true;
    let spokeAt = 0, lastLoud = 0, floor = 8, loudRun = 0;
    const t0 = performance.now();
    meter = setInterval(() => {
      if (manualStop || finalized) { clearInterval(meter); return; }
      analyser.getByteTimeDomainData(buf);
      let peak = 0;
      for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
      const now = performance.now();
      const loud = peak > Math.max(12, floor * 1.8);
      if (!loud) floor = Math.min(40, Math.max(6, floor * 0.95 + peak * 0.05));
      loudRun = loud ? loudRun + 1 : 0;
      if (loudRun >= 2) { if (!spokeAt) spokeAt = now; lastLoud = now; if (curSeg) curSeg.heard = true; } // two frames: a knock is not a voice
      const quiet = spokeAt ? now - lastLoud : 0;
      if (S.listenFor === 'prices') $('#price-mic')?.style.setProperty('--level', Math.min(1, peak / 50).toFixed(3));
      if (quiet > END_QUIET_MS || (!spokeAt && now - t0 > 8000)) S.rec?.stop();
      else if (quiet > SEG_QUIET_MS && curSeg?.heard) rotate(); // once per pause: the new segment has heard nothing yet
    }, 80);
  } catch { /* no meter: every segment is sent, and the tap stops it */ }

  let heardBy = null; // the engine that wrote the words down, and whether it stood in for another
  const uploadSegment = async (idx, blob) => {
    if (!blob || blob.size < 100) return;
    try {
      const got = await transcribeVia(blob, engine.kind, pick);
      const segText = got.text;
      if (segText) {
        if (!heardBy || got.fellFrom) heardBy = { engine: got.engine, fellFrom: got.fellFrom, why: got.why };
        transcriptParts[idx] = segText;
        if (txEl) txEl.textContent = transcriptParts.filter(Boolean).join(' ');
        if (S.listenFor === 'prices' && !PRICE.pending) priceStatus(`“${transcriptParts.filter(Boolean).join(' ')}”`, 'listening');
      }
    } catch (e) {
      if (!fatalErr) fatalErr = e;
    }
  };

  const finishAll = async () => {
    if (finalized) return;
    finalized = true;
    clearTimeout(segTimer);
    clearInterval(tickTimer);
    clearInterval(meter);
    audioCtx?.close().catch(() => {});
    stream.getTracks().forEach((tr) => tr.stop());
    setListening(false);
    setConsole('working');
    if (labelEl) labelEl.textContent = t('micWorking');
    try {
      await Promise.allSettled(uploadPromises);
      const fullText = transcriptParts.filter(Boolean).join(' ').trim();
      if (txEl && fullText) txEl.textContent = fullText;
      if (fullText) {
        S.heardBy = heardBy;
        await heard(fullText);
      } else if (fatalErr) {
        // no engine on the server could write it down: this phone listens once more, after saying so
        if (!speechFellBack(fatalErr, (p, said) => listenInBrowser(p, said))) throw fatalErr;
      }
    } catch (e) {
      const msg = e.status === 502 && !ERR_ALIAS[e.body?.error] ? t('speechFailed') : problemText(e);
      toast(msg, 7000);
      speak(msg);
    } finally {
      setConsole('idle');
      if (labelEl) labelEl.textContent = t('micIdle');
    }
  };

  const startSegment = () => {
    if (manualStop || finalized) return;
    const idx = segCounter++;
    const segChunks = [];
    const seg = { heard: !meterOn }; // with no meter, every segment counts as heard
    curSeg = seg;
    let resolveSeg;
    uploadPromises.push(new Promise((r) => { resolveSeg = r; }));
    const rec = new MediaRecorder(stream);
    rec.ondataavailable = (e) => { if (e.data.size) segChunks.push(e.data); };
    rec.onstop = () => {
      const blob = new Blob(segChunks, { type: rec.mimeType || 'audio/webm' });
      if (seg.heard) uploadSegment(idx, blob).finally(resolveSeg); else resolveSeg();
      if (manualStop && activeSegRec === rec) {
        finishAll();
      }
    };
    activeSegRec = rec;
    rec.start();
    clearTimeout(segTimer);
    segTimer = setTimeout(rotate, SEGMENT_MS);
  };
  // Start the next segment on the open stream before stopping the previous: a zero-gap handover
  rotate = () => {
    if (manualStop || finalized) return;
    const prevRec = activeSegRec;
    startSegment();
    if (prevRec?.state === 'recording') prevRec.stop();
  };

  S.rec = {
    stop: () => {
      manualStop = true;
      clearTimeout(segTimer);
      clearInterval(tickTimer);
      if (activeSegRec && activeSegRec.state === 'recording') {
        activeSegRec.stop();
        setTimeout(() => { if (!finalized) finishAll(); }, 1500);
      } else {
        finishAll();
      }
    },
  };

  setListening(true);
  updateMicTimer(0);
  startSegment();
}

// ---------------------------------------------------------------- the counter, as a conversation
// Tap the mic once and talk: each thing heard is said back in the same words, and it listens again.
// "Stop" (or "stop hearing me", "that is all", "ఆపు", "बस", ...) ends the listening, and everything
// said is made into one form, read back, with "say yes to save". A tap on the mic does the same.
const CT = { on: false, said: [], silent: 0 };
const CT_STOP = ['stop', 'enough', 'done', 'finished', 'bas', 'ruko', 'ఆపు', 'ఆపేయ్', 'ఆపేయి', 'ఆపండి', 'ఆపేయండి', 'చాలు', 'అంతే', 'అయిపోయింది', 'बस', 'रुको', 'रुकिए', 'बंद', 'हो गया', 'खत्म',
  'நிறுத்து', 'நிறுத்துங்கள்', 'போதும்', 'அவ்வளவுதான்', 'முடிந்தது', 'ನಿಲ್ಲಿಸು', 'ನಿಲ್ಲಿಸಿ', 'ಸಾಕು', 'ಅಷ್ಟೇ', 'ಮುಗಿಯಿತು'];
const CT_STOP_PHRASES = ['that is all', 'thats all', 'that s all', 'हो गया'];
// What was said before "stop", and whether stop was said: "stop hearing me, stop taking them" is only
// a stop; "... thigh 12. Okay, stop it." is the end of an order.
function counterStopIn(text) {
  const plain = (s) => s.toLowerCase().replace(/[.,!?।|"'“”‘’]/g, ' ').replace(/\s+/g, ' ').trim();
  const words = plain(text).split(' ');
  const joined = words.join(' ');
  let at = words.findIndex((w, i) => i >= words.length - 8 && CT_STOP.includes(w));
  for (const p of CT_STOP_PHRASES) { const i = joined.lastIndexOf(p); if (i >= 0 && joined.length - i < 60) { const n = joined.slice(0, i).split(' ').filter(Boolean).length; at = at < 0 ? n : Math.min(at, n); } }
  if (at < 0) return { stop: false, before: text };
  // the order's own words, as they were said, up to the stop. "2.5" and "1,500" are one word as said but
  // two above, so the stop's place is counted again over the words as said.
  const said = text.trim().split(/\s+/);
  let cut = 0;
  for (let n = 0; cut < said.length; cut++) { const more = plain(said[cut]).split(' ').filter(Boolean).length; if (n + more > at) break; n += more; }
  const kept = said.slice(0, cut).join(' ').replace(/[\s,]*(okay|ok|and then|and|ah|uh|సరే|ठीक है|சரி|ಸರಿ)[\s,.]*$/i, '').trim();
  return { stop: true, before: at <= 1 ? '' : kept };
}
const counterCanTalk = () => Boolean(window.__hear || S.data?.features?.sarvam || (S.mode === 'local' && S.data?.features?.localSpeech) || Recognition);
function counterShow() {
  $('#mic').setAttribute('aria-pressed', String(CT.on));
  $('#mic').setAttribute('aria-label', t(CT.on ? 'micListening' : 'micIdle'));
  if (CT.said.length) $('#transcript').textContent = CT.said.join(' ');
}
async function counterLoop() {
  if (CT.on) return;
  CT.on = true;
  CT.said = [];
  CT.silent = 0;
  S.listenFor = 'counter';
  const card = S.draft && SAVABLE.includes(S.draft.intent) ? S.draft : null; // with a card open, one sentence corrects or answers it
  if (!card) { $('#transcript').textContent = t('ctHint'); await speak(t('ctStart')); }
  else hush();
  let speaking = null;
  while (CT.on && S.tab === 'counter' && !document.hidden) {
    setListening(true);
    // the mic glows as wide as the voice is loud: it can be seen to be hearing
    const text = await (window.__hear ?? agentHear)({ speaking, onLevel: (level) => $('#mic').style.setProperty('--level', Math.min(1, level * 2.4).toFixed(3)) });
    $('#mic').style.setProperty('--level', '0');
    speaking = null;
    setListening(false);
    if (!CT.on) return; // stopped by a tap: counterFinish has taken over
    if (text === null) { CT.on = false; counterShow(); noticeMic('counter', 'nMicBlocked2'); return; }
    if (!text) { if (++CT.silent >= 3) break; continue; }
    CT.silent = 0;
    if (card) { CT.on = false; counterShow(); return understand(text, { spoken: true, mic: true }); }
    // "yes" / "read it back" with nothing being dictated are answers, not an order
    if (!CT.said.length && voiceCommand(text)) { CT.on = false; counterShow(); return understand(text, { spoken: true, mic: true }); }
    const { stop, before } = counterStopIn(text);
    if (before) { CT.said.push(before); counterShow(); } // the words land on the screen as they are heard, in writing
    if (stop) break;
    // Not said back: a pause is for breathing, not for being read to. The speaker button reads the card when asked.
  }
  return counterFinish();
}
// Listening ends: what was said becomes the form.
async function counterFinish() {
  if (!CT.on && !CT.said.length) return;
  CT.on = false;
  AG.rec?.stop();
  setListening(false);
  counterShow();
  const all = CT.said.join(' ').trim();
  CT.said = [];
  if (!all) { $('#transcript').textContent = ''; announce(t('ctNothing')); return speak(t('ctNothing')); }
  announce(t('ctMaking'));
  return understand(all, { spoken: true, mic: true });
}
function counterStop() {
  if (!CT.on) return;
  CT.on = false;
  CT.said = [];
  AG.rec?.stop();
  setListening(false);
  counterShow();
}

// A phrase dictated into a box (Wispr Flow, a voice keyboard) is sent by itself: see voice.js. With a card
// open, a whole "Yes." / "నో" / "read it back" said into an empty box goes the same way.
const sendWhenDictated = (input) => sendDictated(input, { soonText: () => t('dictSending'), isAnswer: (text) => Boolean(S.draft && voiceCommand(text)) });
// Wispr Flow (or any dictation app, or a phone's voice keyboard) types what is said into a box. With it chosen
// as the way of listening, a mic button opens the box for it instead of the browser's own listening.
const flowMode = () => S.mode === 'flow';
function flowFocus(input) {
  input?.focus({ preventScroll: false });
  toast(t('flowHint'));
}
function toggleMic() {
  if (flowMode()) { flowFocus(S.listenFor === 'ask' ? ($('#ask-panel-input')?.offsetParent ? $('#ask-panel-input') : $('#ask-input')) : $('#type-input')); return; }
  if (S.listening) { S.rec?.stop(); return; }
  hush();
  refreshMode(); // picked afresh for this listen, the way the Assistant picks: a cloud that is back is used again
  const pick = speechPick(engineNow());
  if (pick.engine !== 'browser') listenRecorded(RECORDED[pick.engine], pick);
  else listenInBrowser(pick);
}

// The way of listening the owner chose in Settings, or null when none was chosen. Only Settings remembers a mode
// (with 'modeChosen' beside it); before that, a fallback could write 'browser' as if it had been chosen, and the
// Counter then stayed on the phone's speech for good. Such a stale 'browser' is not a choice: Flow and Whisper were
// never written by a fallback, so those two count even without the flag.
const chosenMode = () => { const m = remember('mode'); return !m ? null : m === 'flow' || m === 'local' || remember('modeChosen') ? m : null; };
// The engine to hear with now, picked afresh each time (the way the Assistant does): the choice when it is ready,
// else cloud speech when the server has it, else the phone's own. Nothing here is remembered.
function pickMode() {
  const f = S.data?.features ?? {};
  const chosen = chosenMode();
  if (chosen === 'flow') return 'flow';
  if (chosen === 'local' && f.localSpeech) return 'local';
  if (chosen === 'browser') return 'browser';
  return f.sarvam ? 'sarvam' : 'browser';
}
// The one engine every mic hears with now (the Assistant's, the Counter's big mic, the card's, Ask, Supplies and
// the Price list): Flow has no engine of its own, so it hears with the cloud when the server has it, else the phone
function engineNow() {
  const mode = pickMode();
  return mode === 'flow' ? (S.data?.features?.sarvam ? 'sarvam' : 'browser') : mode;
}
// S.mode follows what can be used now; the Settings box shows the choice, and a line under it says when
// something else is standing in for it
function refreshMode() {
  S.mode = pickMode();
  if ($('#speech-mode')) $('#speech-mode').value = chosenMode() ?? S.mode;
  renderMicLang();
  renderModeNote();
}
function setMode(mode, { chosen = false } = {}) {
  if (chosen) { remember('mode', mode); remember('modeChosen', '1'); }
  else S.mode = mode;
  if (chosen) S.mode = pickMode();
  $('#speech-mode').value = chosenMode() ?? S.mode;
  renderMicLang();
  renderModeNote();
}
// "This phone's own speech is listening for now: cloud speech is resting": said under the Settings box
// whenever the engine listening is not the one chosen (or the one the server would give)
function renderModeNote() {
  const el = $('#speech-standin');
  if (!el) return;
  const f = S.data?.features ?? {};
  const chosen = chosenMode() ?? (f.sarvam || f.resting?.stt || S.speechLimit ? 'sarvam' : 'browser');
  const resting = SP.until > Date.now() && SP.from === S.mode;
  if (S.mode === chosen && !resting) { el.hidden = true; return; }
  const why = resting || f.resting?.stt ? 'resting' : S.speechLimit ? 'limit' : 'off';
  el.textContent = t(`modeStandIn_${why}`, { engine: t(S.mode === 'local' ? 'local' : 'browser') });
  el.hidden = false;
}

// ---------------------------------------------------------------- language
// The screen and the listening language are one choice, made from the header, the mic, or a retry.
function setLang(lang) {
  if (!LANGS[lang]) return;
  // Ask keeps what was said before; a thin line marks where the new language starts
  if (lang !== S.lang && $('#ask-thread .bubble')) { const d = document.createElement('p'); d.className = 'ask-divider'; d.lang = lang; d.textContent = translate(lang, 'askLangChanged'); $('#ask-thread').append(d); saveAsk(); }
  if (S.draft) readDraft();
  S.lang = lang;
  remember('lang', lang);
  $('#lang-menu').hidden = true;
  $('#lang-pill').setAttribute('aria-expanded', 'false');
  renderAll();
}

// A pick from the mic's language menu: "Any language" lets Sarvam detect it; a language locks listening to it.
function pickListenLang(pick) {
  if (pick === 'auto') {
    S.anyLang = true;
    remember('anyLang', '1');
    $('#lang-menu').hidden = true;
    $('#lang-pill').setAttribute('aria-expanded', 'false');
    renderAll();
    return;
  }
  if (!LANGS[pick]) return;
  if (S.mode === 'sarvam') { S.anyLang = false; remember('anyLang', '0'); }
  setLang(pick);
}

const langButtons = (except) => Object.entries(LANGS).filter(([k]) => k !== except)
  .map(([k, v]) => `<button type="button" class="lang-choice" data-pick-lang="${k}" lang="${k}"${k === S.lang ? ' aria-pressed="true"' : ''}>${esc(v.label)}</button>`).join('');

// Beside "Tap and speak": the language being listened for, in its own script. In "Any language" mode Sarvam
// hears any of them; pick one language and it is locked, so Telugu is never heard as Hindi or English.
function renderMicLang() {
  const sarvam = S.mode === 'sarvam';
  const any = sarvam && S.anyLang;
  const label = any ? t('anyLanguage') : LANGS[S.lang].label;
  $('#lang-pill-text').textContent = label;
  $('#lang-pill').setAttribute('aria-label', t('speakLang', { lang: label }));
  // Only Sarvam can hear "any"; with the browser or local speech the screen language is the one listened for.
  const anyBtn = `<button type="button" class="lang-choice" data-pick-lang="auto"${any ? ' aria-pressed="true"' : ''}>${esc(t('anyLanguage'))}</button>`;
  $('#lang-menu').innerHTML = sarvam
    ? anyBtn + Object.entries(LANGS).map(([k, v]) => `<button type="button" class="lang-choice" data-pick-lang="${k}" lang="${k}"${!any && k === S.lang ? ' aria-pressed="true"' : ''}>${esc(v.label)}</button>`).join('')
    : langButtons();
}

// First run: nothing remembered and nothing in the link, so ask once, in every language.
function askLanguage() {
  const dlg = $('#lang-pick');
  $('#lang-pick-title').textContent = translate(browserLang(), 'whichLang');
  $('#lang-pick-q').innerHTML = LANG_KEYS.map((k) => `<p lang="${k}">${esc(translate(k, 'whichLang'))}</p>`).join('');
  $('#lang-pick-buttons').innerHTML = LANG_KEYS.map((k) => `<button type="button" class="lang-big" data-pick-lang="${k}" lang="${k}">${esc(LANGS[k].label)}</button>`).join('');
  dlg.addEventListener('cancel', (e) => e.preventDefault()); // a choice is needed; Escape does not skip it
  dlg.showModal();
  $(`#lang-pick [data-pick-lang="${browserLang()}"]`)?.focus();
}

// Welcome, once: what it does, three steps, two sentences to try.
function showWelcome() {
  remember('welcomed', '1');
  $('#welcome-examples').innerHTML = [examples()[0][1], examples().find(([k]) => k === 'question')[1]].map((ex) => `<button type="button" class="chip">${esc(ex)}</button>`).join('')
    + `<button type="button" class="chip ask-chip" data-welcome-ask>${icon('chat')}${esc(t('askQ_money'))}</button>`;
  $('#welcome').showModal();
  $('#welcome [data-welcome="start"]').focus();
}

// ---------------------------------------------------------------- Shop Insights
// One conversation, in one box, shown two ways. On a wide screen the box is always beside the page.
// On a phone or narrow screen it opens as a sheet from the header's Insights button or Home's bar.
// Answers come from the shop's own data; the thread lasts the session, even across a reload.
// Spoken questions get spoken answers.
const ASK_CHIPS = ['money', 'owes', 'late', 'tailor', 'picked', 'best'];
const WIDE = window.matchMedia('(min-width: 1100px)');
const askChipsHtml = () => ASK_CHIPS.map((c) => `<button type="button" class="chip ask-chip" data-ask="${c}">${esc(t(`askChip_${c}`))}</button>`).join('');
const renderAskChips = () => { $('#ask-chips').innerHTML = askChipsHtml(); $('#ask-panel-chips').innerHTML = askChipsHtml(); renderAskEarlier(); };
const askInput = () => (WIDE.matches || $('#ask-panel').open ? $('#ask-panel-input') : $('#ask-input'));

// The box lives in the dock on a wide screen and in the sheet otherwise
function placeAsk() {
  const box = $('#ask-box');
  if (WIDE.matches) {
    if ($('#ask-panel').open) $('#ask-panel').close();
    if (box.parentElement !== $('#ask-dock')) $('#ask-dock').append(box);
  } else if (box.parentElement !== $('#ask-panel')) $('#ask-panel').append(box);
  $('.app').classList.toggle('ask-open', WIDE.matches);
}

const scrollAsk = () => { const th = $('#ask-thread'); th.scrollTop = th.scrollHeight; };

function openAskPanel({ focusInput = true } = {}) {
  if (WIDE.matches) {
    // always open beside the page: just go to the box
  } else if (!$('#ask-panel').open) {
    hideToast();
    $('#ask-panel').showModal();
  }
  if (focusInput) { scrollAsk(); $('#ask-panel-input').focus({ preventScroll: true }); }
}

// The thread is kept for the session, so a reload keeps the conversation
function saveAsk() {
  try { sessionStorage.setItem('askThread', $('#ask-thread').innerHTML); } catch { /* not kept */ }
}
function restoreAsk() {
  try { $('#ask-thread').innerHTML = sessionStorage.getItem('askThread') ?? ''; } catch { /* nothing kept */ }
  $$('#ask-thread .bubble.pending').forEach((b) => b.remove());
  renderAskEarlier();
}

// "3 earlier questions" on Home's bar, once there is something to go back to
function renderAskEarlier() {
  const n = $$('#ask-thread .bubble.q').length;
  const link = $('#ask-earlier');
  link.hidden = !n;
  link.textContent = n ? t(n === 1 ? 'askEarlier1' : 'askEarlier', { n }) : '';
  $('#ask-clear').hidden = !n;
  $('#ask-empty').hidden = Boolean($('#ask-thread .bubble'));
}

function askBubble(who, html) {
  const el = document.createElement('div');
  el.className = `bubble ${who}`;
  el.innerHTML = html;
  $('#ask-thread').append(el);
  return el;
}

// The answer in words; a stage report says when it is due, what is still owed, and if it is late.
function askText(a) {
  let text = replyText(a);
  if (a.key === 'rOrderStatus') {
    if (a.params?.due) text += ` ${t('readyOnDate', { date: fmtDate(a.params.due) })}.`;
    if (a.params?.late) text += ` ${t('itsLate')}`;
    if (a.params?.balance > 0) text += ` ${t('dueAmount', { amount: num(a.params.balance) })}.`;
  }
  // the day's close says who owes most; reminders say who was left out for want of a phone number
  if (a.key === 'rClose' && a.rows?.length) text += ` ${t('closeTopSay', { list: a.rows.map((r) => `${r.label} ${money(r.value)}`).join(', ') })}`;
  if (a.key === 'rRemind' && a.params?.skipped > 0) text += ` ${t(a.params.skipped === 1 ? 'remindSkipped1' : 'remindSkipped', { n: a.params.skipped })}`;
  return text;
}

function answerHtml(a, text) {
  const parts = [`<p class="ans">${esc(text)}</p>`];
  if (a.readAs) parts.unshift(`<p class="read-as">${esc(t('readAs', { q: a.readAs }))}</p>`);
  if (a.key === 'rNotSure') parts.push(`<div class="ask-chips">${askChipsHtml()}</div>`);
  parts.push(answerExtrasHtml(a));
  if (a.rows?.length && !['rClose', 'rRemind'].includes(a.key)) {
    parts.push(`<ul class="ask-rows">${a.rows.map((r) => {
      const value = a.key === 'rTailorLoad' ? t('tailorOpen', { n: r.value }) : money(r.value);
      const target = r.customerId ? `data-open-customer="${Number(r.customerId)}"` : `data-ask-tailor="${r.tailorId ?? 'none'}"`;
      return `<li><button type="button" class="row-btn ask-row" ${target}><span class="who">${esc(r.label || t('notAssigned'))}</span><span class="num">${esc(value)}</span></button></li>`;
    }).join('')}</ul>`);
  }
  const orders = (a.orderIds ?? []).map(orderById).filter(Boolean);
  if (orders.length) parts.push(`<ul class="order-list">${orders.map(orderLi).join('')}</ul>`);
  return parts.join('');
}

// What an answer shows beside its sentence: the day's money by cash, UPI and card; the close of the day as a little
// statement with who owes most; and for reminders, each one who owes with a WhatsApp reminder one tap away
const oweText = (r) => t('oweMsg', { name: r.label, amount: num(r.value), shop: S.data?.shop?.name ?? 'VyapariHelp' });
function answerExtrasHtml(a) {
  if (!a) return '';
  const p = a.params ?? {};
  if (a.key === 'rMoney') {
    const split = ['cash', 'upi', 'card'].filter((m) => p[m] > 0).map((m) => `${t(`m_${m}`)} ${money(p[m])}`).join(', ');
    return split ? `<p class="split">${esc(split)}</p>` : '';
  }
  const who = (r, end = '') => `<li class="close-row"><button type="button" class="row-btn ask-row" data-open-customer="${Number(r.customerId)}"><span class="who">${esc(r.label)}</span><span class="num">${esc(money(r.value))}</span></button>${end}</li>`;
  if (a.key === 'rClose') {
    const line = (label, v, cls = '') => `<div class="line${cls}"><span>${esc(label)}</span><span class="num">${esc(money(v))}</span></div>`;
    const lines = [line(t('closeSales', { n: p.n ?? 0 }), p.sales), line(t('closeIn'), p.amount),
      ...['cash', 'upi', 'card'].filter((m) => m !== 'card' || p.card > 0).map((m) => line(t(`m_${m}`), p[m], ' sub-line')),
      line(t('closeCreditGiven'), p.creditGiven), line(t('closeCreditCollected'), p.creditCollected)];
    return `<div class="close-box">${lines.join('')}</div>${a.rows?.length ? `<p class="close-head">${esc(t('closeTopOwe'))}</p><ul class="ask-rows">${a.rows.map((r) => who(r)).join('')}</ul>` : ''}`;
  }
  if (a.key === 'rRemind' && a.rows?.length) {
    return `<ul class="ask-rows remind-list">${a.rows.map((r) => who(r, `<a class="btn small wa" href="${waLink(r.phone, oweText(r))}" target="_blank" rel="noopener">${icon('chat')}${esc(t('remind'))}</a>`)).join('')}</ul>`;
  }
  return '';
}

// The new question goes to the top of the thread, so a long answer shows from its first line.
// On a wide screen the cursor goes back to the box for the next question; on a phone, to the answer.
function showAnswer(question, answer, said, spoken) {
  const th = $('#ask-thread');
  // A short answer leaves too little below it to scroll by: room is made at the end so the question can reach the top
  th.style.paddingBottom = '';
  const room = question.offsetTop - 8 + th.clientHeight - th.scrollHeight;
  if (room > 0) th.style.paddingBottom = `calc(16px + ${room}px)`;
  th.scrollTop = Math.max(0, question.offsetTop - 8);
  // The answer is read out once, by announce() below. On a wide screen the cursor goes back to the box for
  // the next question; on a phone it stays where it is (moving it onto the answer read the answer twice)
  if (WIDE.matches) $('#ask-panel-input').focus({ preventScroll: true });
  renderAskEarlier();
  saveAsk();
  if (spoken) speak(said);
  announce(said);
}

async function ask(text, { spoken = false } = {}) {
  text = String(text ?? '').trim();
  if (!text) return;
  $('#ask-input').value = '';
  $('#ask-panel-input').value = '';
  openAskPanel({ focusInput: false });
  const question = askBubble('q', `<p>${esc(text)}</p>`);
  const reply = askBubble('a pending', '<span class="spinner"></span>');
  $('#ask-thread').scrollTop = Math.max(0, question.offsetTop - 8);
  let draft;
  try {
    ({ draft } = await api('/api/counter/understand', { text, lang: S.lang, today: todayISO() }));
  } catch (e) {
    reply.classList.remove('pending');
    reply.innerHTML = `<p>${esc(problemText(e))}</p>`;
    showAnswer(question, reply, problemText(e), false);
    return;
  }
  reply.classList.remove('pending');
  let said;
  if (draft.intent === 'question' && draft.answer) {
    said = askText(draft.answer);
    reply.innerHTML = answerHtml(draft.answer, said);
  } else if (draft.intent === 'navigate') {
    // "Show late orders": just go there
    reply.remove();
    question.remove();
    if ($('#ask-panel').open) $('#ask-panel').close();
    saveAsk();
    navigate(draft, spoken);
    return;
  } else if (draft.intent === 'share') {
    reply.remove();
    question.remove();
    if ($('#ask-panel').open) $('#ask-panel').close();
    saveAsk();
    sendBill(draft, spoken);
    return;
  } else if (draft.intent === 'unknown') {
    said = t('askTryChip');
    reply.innerHTML = `<p>${esc(said)}</p><div class="ask-chips">${askChipsHtml()}</div>`;
  } else {
    // An order, a payment, a stage: that is done on the Counter, one tap away
    said = t(HAS_ITEMS.includes(draft.intent) ? 'askLooksOrder' : 'askLooksOther');
    reply.innerHTML = `<p>${esc(said)}</p><button type="button" class="btn small" data-ask-counter>${icon('arrow')}${esc(t('askOpenCounter'))}</button>`;
    $('[data-ask-counter]', reply).dataset.text = text;
  }
  showAnswer(question, reply, said, spoken);
}

// A question answered on the Counter can be carried into Ask to ask more.
function carryToAsk(d) {
  if (!d?.answer) return;
  openAskPanel({ focusInput: false });
  const question = askBubble('q', `<p>${esc(d.text ?? '')}</p>`);
  const said = askText(d.answer);
  showAnswer(question, askBubble('a', answerHtml(d.answer, said)), said, false);
}

// ---------------------------------------------------------------- going somewhere by voice
// "Show late orders", "open order 3", "Lakshmi's measurements": done at once, said back briefly.
const NAV_FILTERS = { late: 'late', today: 'dueToday', tomorrow: 'tomorrow', ready: 'ready', progress: 'open', delivered: 'delivered', cancelled: 'cancelled' };
const FILTER_WORD = { late: 'late', dueToday: 'dueToday', tomorrow: 'tomorrow', ready: 'f_ready', open: 'f_open', delivered: 'st_delivered', cancelled: 'st_cancelled' };
function navigate(d, spoken) {
  // "Reports", "shop insights": the questions panel, on whatever page is open
  if (d.target === 'insights') {
    openAskPanel({ focusInput: false });
    const text = `${t('askLabel')}.`;
    if (spoken) speak(text);
    announce(text);
    return;
  }
  // "Find Priya" with two Priyas: the customer list, searched for her
  if (d.target === 'customers' && d.query) {
    S.customerQuery = String(d.query);
    $('#customer-search').value = S.customerQuery;
    S.customerFilter = 'all';
    renderCustomers();
  }
  let tab = TABS.includes(d.target) ? d.target : 'home';
  let said = [t(tab)];
  if (d.filter === 'owes') {
    tab = 'customers';
    S.customerFilter = 'owes';
    renderCustomers();
    said = [t('customers'), t('owesFilter')];
  } else if (NAV_FILTERS[d.filter]) {
    tab = 'orders';
    S.orderFilter = NAV_FILTERS[d.filter];
    S.orderQuery = '';
    $('#order-search').value = '';
    renderOrders();
    said = [t('orders'), t(FILTER_WORD[S.orderFilter])];
  }
  // "Ravi's orders": the Orders list for that tailor
  const tailor = d.tailor ? tailors().find((x) => x.name.toLowerCase() === String(d.tailor).toLowerCase()) : null;
  if (tailor) {
    tab = 'orders';
    if (!NAV_FILTERS[d.filter]) S.orderFilter = 'all';
    S.tailorFilter = String(tailor.id);
    renderOrders();
    said = [t('orders'), tailor.name];
  }
  showTab(tab);
  $('#type-input').value = '';
  $('#transcript').textContent = '';
  if (d.orderId && orderById(d.orderId)) {
    openSheet('order', d.orderId);
    said = [`${t('order')} ${d.orderId}`];
  } else if (d.customer?.id && customerById(d.customer.id)) {
    openSheet('customer', d.customer.id);
    said = [customerById(d.customer.id).name];
    if (d.show === 'measurements') {
      $('#sheet-measures')?.scrollIntoView({ block: 'start' });
      said.push(t('measured'));
    }
    // "Call Lakshmi", "Lakshmi's number": her number is said, digit by digit; the Call button is on her page
    // (a browser starts a call only from a tap, never from speech)
    const ph = customerById(d.customer.id).phone;
    if (d.show === 'phone') said.push(phone10(ph) ? t('phoneSay', { phone: String(ph).replace(/\D/g, '').slice(-10).split('').join(' ') }) : t('noPhoneSay'));
  }
  const text = `${said.join(', ')}.`;
  if (spoken) speak(text);
  announce(text);
}

// ---------------------------------------------------------------- said instead of tapped
// The server's answers that are not a card: a change of language, a page, supplies, an undo with
// nothing to take back. True when the sentence was one of these (and has been done).
const SAY_BACK = ['set_price', 'undo_order', 'undo_payment', 'edit_order', 'add_service', 'remove_service', 'restore_service', 'rename_service'];
function sayInstead(draft, prev, { spoken, mic }) {
  const keep = () => { S.draft = prev ?? null; renderDraft(); };
  const tell = (said) => { toast(said, 6000); if (spoken) speak(said); announce(said); };
  // "Undo" while a card is still open: nothing was saved, so the card is dropped
  if (draft.intent === 'undo' && draft.open) { closeDraft(); tell(t('cancelledSaid')); return true; }
  // "Nothing to undo", "order 9 is not there": said, and the card stays
  if (draft.intent === 'say' || draft.intent === 'undo') {
    keep();
    tell(replyText({ key: draft.key ?? 'undoNothing', params: draft.params ?? {} }));
    if (mic && prev && SAVABLE.includes(prev.intent)) { answerTries = 0; listenForAnswer(prev); }
    return true;
  }
  // "Speak Hindi", "తెలుగులో మాట్లాడు": the screen, the voice and the listening change language
  if (draft.intent === 'set_language' && LANGS[draft.lang]) {
    keep();
    if (S.mode === 'sarvam') { S.anyLang = false; remember('anyLang', ''); }
    setLang(draft.lang);
    tell(t('langSet', { lang: LANGS[draft.lang].label }));
    return true;
  }
  // "Order 2 reels black thread": the Supplies page, with them in the order, and the yes listened for
  if (draft.intent === 'supplies') {
    keep();
    showTab('supplies');
    suppliesFromCounter(draft.lines, { spoken, mic });
    return true;
  }
  return false;
}

// Supplies asked for at the Counter go into the supplies order. The order is sent only after a yes.
async function suppliesFromCounter(lines, { spoken, mic }) {
  if (!SUP.data || !lines?.length) await loadSupplies();
  if (!SUP.data) return; // could not be loaded: loadSupplies said why
  if (!SUP.data.items.length) { // no partner seller for this shop yet: said so, and nothing is put in an order
    const soon = suppliesSoonText();
    toast(soon, 8000);
    announce(soon);
    if (spoken) speak(soon);
    return;
  }
  for (const l of lines ?? []) addToCart(l.supplyId, l.qty);
  renderSupplies();
  const said = supplyCartSaid();
  $('#supplies-heard').textContent = said;
  toast(said, 8000);
  announce(said);
  const told = spoken ? speak(said) : null;
  if (mic) told?.then((ok) => { if (ok) listenForSupplyYes(); });
}
const supplyCartSaid = () => {
  const items = [...SUP.cart].map(([id, qty]) => `${supplyParts(supplyById(id)).name} × ${qty}`).join(', ');
  const total = [...SUP.cart].reduce((n, [id, qty]) => n + (supplyById(id)?.price ?? 0) * qty, 0);
  return t('suppliesSayPlace', { items, total: num(total) });
};
// Once, after the order is read out: the yes that sends it ("yes", "place the order", "ऑर्डर भेजो")
function listenForSupplyYes() {
  if (S.listening || S.tab !== 'supplies' || document.hidden || !SUP.cart.size) return;
  if (S.mode === 'flow') { $('#supply-input')?.focus({ preventScroll: true }); return; }
  S.listenFor = 'supplies';
  answerBySpeech();
}
// "Place the order", "send it", "ऑर्डर भेज दो", "ఆర్డర్ పంపు": the supplies order is sent
const PLACE_SUPPLIES = /^(place|send|confirm|book)( the| my| this)? ?(order|it)?( now| please)?$|^(order )?(bhejo|bhej do|place karo|kar do)$|^(ऑर्डर )?(भेजो|भेज दो|भेजिए|कर दो|प्लेस करो)$|^(ఆర్డర్ )?(పంపు|పంపండి|పెట్టు|పెట్టండి|చేయి|చేయండి)$|^(ஆர்டர் )?(அனுப்பு|அனுப்புங்க|போடு)$|^(ಆರ್ಡರ್ )?(ಕಳುಹಿಸಿ|ಕಳಿಸಿ|ಮಾಡಿ)$/;
function supplyAnswer(text) {
  if (!SUP.cart.size) return null;
  const n = String(text).toLowerCase().replace(/[.,!?।|"'“”‘’]/g, ' ').replace(/\s+/g, ' ').trim();
  if (PLACE_SUPPLIES.test(n)) return 'yes';
  return plainAnswer(text) ?? null;
}

// "₹500 still due. Take payment first, or deliver anyway?", answered by voice. True when it was an answer.
const DELIVER_ANYWAY = ['deliver anyway', 'give anyway', 'deliver it', 'hand it over', 'hand over', 'just deliver', 'just give', 'deliver', 'give it',
  'aise hi de do', 'aise hi do', 'de do', 'dedo', 'ऐसे ही दे दो', 'ऐसे ही दो', 'वैसे ही दे दो', 'दे दो', 'दे दीजिए', 'डिलीवर कर दो', 'डिलीवर करो',
  'alage ichey', 'icheyi', 'అలాగే ఇచ్చేయ్', 'అలాగే ఇచ్చేయి', 'అలాగే ఇవ్వండి', 'ఇచ్చేయ్', 'ఇచ్చేయి', 'ఇచ్చేయండి', 'డెలివరీ చేయి', 'డెలివరీ చేయండి',
  'அப்படியே கொடு', 'அப்படியே குடு', 'கொடுத்துடு', 'குடுத்துடு', 'ಹಾಗೇ ಕೊಡಿ', 'ಕೊಟ್ಟುಬಿಡಿ', 'ಕೊಡಿ'];
const TAKE_PAYMENT = ['take payment', 'take the payment', 'payment', 'take money', 'take the money', 'collect', 'collect money', 'collect payment', 'payment first',
  'paise lo', 'paisa lo', 'payment lo', 'pehle paise', 'पैसे लो', 'पैसे ले लो', 'पहले पैसे', 'पेमेंट लो', 'पेमेंट', 'पैसे लीजिए',
  'dabbu teesuko', 'డబ్బు తీసుకో', 'డబ్బులు తీసుకో', 'ముందు డబ్బు', 'డబ్బు తీసుకోండి', 'పేమెంట్', 'పేమెంట్ తీసుకో',
  'பணம் வாங்கு', 'பணம் வாங்குங்க', 'முதல்ல பணம்', 'ಹಣ ತಗೊಳ್ಳಿ', 'ಮೊದಲು ಹಣ', 'ಪೇಮೆಂಟ್'];
function owedAnswer(text, command, { spoken, mic }) {
  const n = String(text).toLowerCase().replace(/[.,!?।|"'“”‘’]/g, ' ').replace(/\s+/g, ' ').trim();
  if (/\d/.test(n) || n.split(' ').length > 6) return false;
  const says = (list) => list.some((w) => n === w || n.startsWith(`${w} `) || n.endsWith(` ${w}`));
  const ask = S.draft.owedAsk;
  if (says(TAKE_PAYMENT)) {
    // the payment for what is still due, and then the handing over
    const o = orderById(ask.id);
    S.draft = { intent: 'payment', text, orderId: ask.id, customer: o ? { id: o.customerId, name: o.customer, phone: o.phone } : null, candidates: [], missing: [],
      amount: ask.balance, method: 'cash', thenDeliver: ask.id, nonce: newNonce() };
    renderDraft();
    showDraft();
    const said = readBack(S.draft);
    answerTries = 0;
    const told = speak(spoken || mic ? said : '');
    if (mic) told.then((ok) => { if (ok) listenForAnswer(S.draft); });
    announce(said);
    return true;
  }
  if (says(DELIVER_ANYWAY)) {
    readDraft();
    S.draft.allowOwed = true;
    delete S.draft.owedAsk;
    save({ spoken });
    return true;
  }
  // a plain yes does not say which: ask again, with the two answers
  if (command === 'save') {
    const said = t('owedWhich', { balance: num(ask.balance) });
    toast(said, 6000);
    answerTries = 0;
    const told = speak(said);
    if (mic) told.then((ok) => { if (ok) listenForAnswer(S.draft); });
    announce(said);
    return true;
  }
  return false;
}
// The payment taken, the order is handed over: its card is put up for the yes
async function deliverAfterPayment(orderId, paidText, { spoken }) {
  const o = orderById(orderId);
  S.draft = { intent: 'status', text: '', orderId, status: 'delivered', customer: o ? { id: o.customerId, name: o.customer, phone: o.phone } : null, candidates: [], missing: [], nonce: newNonce() };
  renderData();
  renderDraft();
  showDraft();
  const said = `${paidText} ${readBack(S.draft)}`;
  answerTries = 0;
  const told = speak(said);
  if (spoken) told.then((ok) => { if (ok) listenForAnswer(S.draft); });
  announce(said);
}

// "Send Lakshmi's bill on WhatsApp": the order's receipt and tracking links, made ready to send. A browser
// opens WhatsApp only from a tap, never from speech, so the owner is told and given the one tap that sends it.
async function sendBill(d, spoken) {
  const order = d.orderId ? orderById(d.orderId) : null;
  const tell = (said, opts) => { toast(said, opts); if (spoken) speak(said); };
  if (!order) { tell(t('shareNoOrder'), 8000); return; }
  let r;
  try { r = await api(`/api/orders/${order.id}/share-links`, {}); } catch { tell(t('err_share')); return; }
  const text = shareText(order, r);
  const params = { name: order.customer, id: order.id };
  if (phone10(order.phone)) {
    tell(t('shareReady', params), { ms: 20000, action: { label: t('openWhatsApp'), run: () => window.open(waLink(order.phone, text), '_blank') } });
  } else {
    tell(t('shareNoPhone', params), { ms: 20000, action: { label: t('openWhatsApp'), run: () => window.open(waLink('', text), '_blank') } });
  }
}

// ---------------------------------------------------------------- an order's photos, history, and reading it out
// A phone photo is several MB; it is made about 1280px on the long side, as JPEG, before it goes up.
async function shrinkImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff'; // JPEG has no see-through: a transparent PNG gets white, not black, corners
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.8));
  } finally { URL.revokeObjectURL(url); }
}

async function uploadPhoto(orderId, file) {
  try {
    const blob = await shrinkImage(file);
    const res = await request(`/api/orders/${Number(orderId)}/photos`, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: blob });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(body.error || String(res.status)), { body, status: res.status });
    S.data = body;
    renderData();
    if ($('#sheet').open && S.sheet?.kind === 'order') openSheet('order', S.sheet.id);
    toast(t('photoAdded'));
  } catch (e) {
    toast(e.offline || e.body?.error ? problemText(e) : t('photoFailed'));
  }
}

function showPhoto(btn) {
  $('#photo-full').src = btn.dataset.url;
  $('#photo-remove').dataset.id = btn.dataset.photo;
  $('#photo-view').showModal();
}

// The order's history, plain dated lines, read from the server when it is opened.
const TIMELINE = {
  // The advance is logged with the order, not as a payment, so it is shown as a line of its own
  'order.create': (d) => [t(d.spoken ? 'tlCreatedVoice' : 'tlCreated'), d.advance > 0 ? t('tlPaid', { amount: num(d.advance), method: t('m_cash') }) : ''],
  'order.edit': () => t('tlEdited'),
  'order.status': (d) => t('tlMoved', { status: stageWord(d.to ?? d.status) }),
  'payment.add': (d) => t('tlPaid', { amount: num(d.amount), method: d.method ? t(`m_${d.method}`) : '' }).replace(' ()', ''),
  'payment.undo': (d) => t('tlUnpaid', { amount: num(d.amount) }),
  'order.tailor': (d) => { const name = 'to' in d ? d.to : d.tailor ?? d.name; return name ? t('tlTailor', { name }) : t('tlUntailor'); },
  'order.photo': (d) => t(d.removed ? 'tlPhotoRemoved' : 'tlPhoto'),
  'order.notified': () => t('tlNotified'),
};
// The log's times are SQLite's datetime('now'), in UTC without saying so: read as UTC, shown in local time.
const shortDay = (at) => {
  const when = new Date(`${String(at ?? '').trim().replace(' ', 'T')}Z`);
  return Number.isNaN(when.getTime()) ? ''
    : new Intl.DateTimeFormat(LANGS[S.lang].locale, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(when);
};
async function loadHistory(details) {
  const list = $('.tl', details);
  // Skeleton loading: the shape of the timeline while it comes
  list.setAttribute('aria-busy', 'true');
  list.innerHTML = ['70%', '52%', '62%'].map((w) => `<li aria-hidden="true"><span class="sk sk-soft" style="--w:6em"></span><span class="sk" style="--w:${w}"></span></li>`).join('');
  try {
    const { events = [] } = await api(`/api/orders/${Number(details.dataset.history)}/history`);
    const lines = events.map((e) => {
      let d = e.detail;
      if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = {}; } }
      return [TIMELINE[e.action]?.(d ?? {})].flat().filter(Boolean)
        .map((text) => `<li><span class="tl-date">${esc(shortDay(e.at))}</span><span>${esc(text)}</span></li>`).join('');
    }).filter(Boolean);
    list.innerHTML = lines.length ? lines.join('') : `<li class="muted">${esc(t('noHistory'))}</li>`;
  } catch (e) {
    list.innerHTML = `<li class="muted">${esc(problemText(e))}</li>`;
  }
  list.removeAttribute('aria-busy');
}

// "Read this to me": who, what, where it has got to, when it is ready, and what is still due.
function orderSpeech(o) {
  return [
    o.customer,
    o.items.map(lineWords).join(', '),
    t(`st_${o.status}`),
    o.dueDate ? t('rbReady', { date: fmtDate(o.dueDate) }) : '',
    o.trialDate ? t('trialOn', { date: fmtDate(o.trialDate) }) : '',
    owes(o) ? t('dueAmount', { amount: num(o.balance) }) : '',
  ].filter(Boolean).join(', ').concat('.');
}

// ---------------------------------------------------------------- settings: text size, tailors, PIN, backup, install
function setTextSize(size) {
  S.textSize = size === 'large' ? 'large' : 'normal';
  if (S.textSize === 'large') document.documentElement.dataset.size = 'large';
  else delete document.documentElement.dataset.size;
  remember('textSize', S.textSize);
  $('#text-size').value = S.textSize;
  fitTabs();
}

// Nothing of one shop may show in the next one opened on this tab: the card not yet saved, the questions asked.
function forgetShop() {
  hush();
  try { sessionStorage.removeItem('draft'); sessionStorage.removeItem('askThread'); } catch { /* nothing kept */ }
}
const postJson = (path, body = {}, method = 'POST') => fetch(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
// A demo shop that is gone (the free server restarted and lost its files) never stops a demo halfway:
// a fresh one of the same kind is opened and the page reloads. Not more than once a minute.
async function demoAgain() {
  const kind = remember('demoBusiness');
  let last = 0;
  try { last = Number(sessionStorage.getItem('demoAgainAt')) || 0; } catch { /* private window */ }
  if (!kind || Date.now() - last < 60000) return false;
  try { sessionStorage.setItem('demoAgainAt', String(Date.now())); } catch { /* private window */ }
  const res = await postJson('/api/demo-shops', { business: kind, shopName: S.data?.shop?.name || undefined });
  if (!res?.ok) return false;
  location.reload();
  return true;
}
async function signOut() {
  const res = await postJson('/api/session', {}, 'DELETE');
  if (!res?.ok) { toast(t('offlineNow')); return; } // still signed in: say so instead of pretending
  forgetShop();
  try { localStorage.removeItem('demoBusiness'); } catch { /* private window */ } // signed out on purpose: no demo to bring back
  location.replace('/');
}
// The businesses under this owner's mobile number. The open one is marked; a tap on another opens it.
async function openShops() {
  const res = await fetch('/api/shops').catch(() => null);
  if (res?.status === 401) { location.replace('/'); return; }
  const shops = res?.ok ? (await res.json()).shops ?? [] : null;
  if (!shops) { toast(t('offlineNow')); return; }
  $('#shops-lede').textContent = t('shopsLede', { phone: fmtPhone(S.data?.shop?.phone) });
  $('#shops-list').innerHTML = shops.map((s) => `<button type="button" data-shop="${s.id}" aria-current="${s.current ? 'true' : 'false'}">
    <span class="shop-icon">${bizIcon(s.business)}</span><strong>${esc(s.name)}</strong>
    <small>${esc(s.kind?.[S.lang] ?? s.kind?.en ?? '')}</small>
    <span class="shop-state">${s.current ? `${icon('check')}<span>${esc(t('shopOpenNow'))}</span>` : icon('arrow')}</span></button>`).join('');
  if (!$('#shops-dialog').open) $('#shops-dialog').showModal();
}
async function switchShop(id) {
  const res = await postJson('/api/me/shop', { id }, 'PUT');
  if (!res?.ok) { toast(t('offlineNow')); return; }
  forgetShop();
  location.href = '/'; // the whole page again, in the other business's words and price list
}

function renderSettings() {
  $('#text-size').value = S.textSize;
  renderModeNote();
  $('#tailor-list').innerHTML = tailors().length ? tailors().map((x) => `<li><span>${esc(x.name)}</span><span class="muted">${esc(t('tailorOpen', { n: x.open ?? 0 }))}</span></li>`).join('') : '';
  const shop = S.data?.shop;
  $('#shop-row').hidden = !shop;
  if (shop) {
    $('#shop-title').textContent = shop.name;
    $('#shop-desc').textContent = t('signedInAs', { business: S.data.business?.name?.[S.lang] ?? '', phone: fmtPhone(shop.phone) });
  }
  // The PIN the owner signs in with, changed here (only when owners sign in)
  $('#signin-pin-row').hidden = !shop;
  if (shop) $('#signin-pin-desc').textContent = t('signinPinDesc', { phone: fmtPhone(shop.phone) });
  // While the sample data is in the shop, the way to start for real sits beside "reset"
  const sample = Boolean(S.data?.sample);
  $('#start-fresh').hidden = !sample;
  $('#start-fresh-desc').hidden = !sample;
  const pinSet = Boolean(S.data?.owner?.pinSet);
  $('#pin-save').textContent = t(pinSet ? 'changePin' : 'setPin');
  $('#pin-remove').hidden = !pinSet;
  // Hidden once installed; a browser that cannot prompt gets the menu hint instead (see #install-btn)
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches;
  $('#install-row').hidden = Boolean(standalone);
}

async function downloadBackup(btn) {
  btn.disabled = true;
  try {
    const res = await request('/api/backup');
    if (!res.ok) { const body = await res.json().catch(() => ({})); throw Object.assign(new Error(body.error), { body, status: res.status }); }
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `vyaparihelp-backup-${todayISO()}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (e) {
    toast(problemText(e));
  } finally {
    btn.disabled = false;
  }
}

// Restore: choose the file (first step), then tap the red button that names what happens (second).
let restoreText = null;
const BACKUP_MAX = 15e6; // as the server takes (server/index.js)
async function pickRestore(file) {
  restoreText = null;
  $('#restore-go').hidden = true;
  if (!file) return;
  if (file.size > BACKUP_MAX) { toast(t('restoreTooBig', { mb: BACKUP_MAX / 1e6 })); return; }
  const text = await file.text();
  try {
    const json = JSON.parse(text);
    if (!['VyapariHelp', 'TailorHelp'].includes(json?.app) || typeof json.data !== 'object') throw new Error('not a backup');
    restoreText = text;
    $('#restore-go').hidden = false;
    $('#restore-go').classList.add('armed');
    $('#restore-go').focus();
  } catch {
    toast(t('restoreBad'));
  }
}
async function doRestore(btn) {
  if (!restoreText) return;
  btn.disabled = true;
  try {
    const res = await request('/api/backup', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: restoreText });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(body.error || String(res.status)), { body, status: res.status });
    S.data = body;
    S.draft = null;
    restoreText = null;
    btn.hidden = true;
    $('#restore-file').value = '';
    renderAll();
    renderDraft();
    toast(t('restoreDone'));
  } catch (e) {
    toast(['not_a_backup', 'bad_json'].includes(e.body?.error) ? t('restoreBad') : e.body?.error === 'backup_too_large' ? t('restoreTooBig', { mb: e.body.mb ?? 15 }) : problemText(e));
  } finally {
    btn.disabled = false;
  }
}

// ---------------------------------------------------------------- theme
// Light or dark; light until dark is chosen.
const THEMES = ['light', 'dark'];
const THEME_ICON = { light: 'sun', dark: 'moon' };
function setTheme(mode, save = true) {
  S.theme = THEMES.includes(mode) ? mode : 'light';
  document.documentElement.dataset.theme = S.theme;
  $('#theme-color')?.setAttribute('content', S.theme === 'dark' ? '#1D191C' : '#F5F3F4'); // the phone's browser bar
  if (save) { try { localStorage.setItem('theme', S.theme); } catch { /* not remembered */ } }
  renderTheme();
}
function renderTheme() {
  $('#theme-mode').value = S.theme;
  const btn = $('#theme-btn');
  $('.ico', btn).innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[THEME_ICON[S.theme]]}</svg>`;
  const label = t('themeIs', { theme: t(`theme${S.theme[0].toUpperCase()}${S.theme.slice(1)}`) });
  btn.setAttribute('aria-label', label);
  btn.title = label;
}

// ---------------------------------------------------------------- page
function applyText() {
  document.documentElement.lang = S.lang;
  $$('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); });
  $$('[data-t-placeholder]').forEach((el) => { el.placeholder = t(el.dataset.tPlaceholder); });
  $$('[data-t-label]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.tLabel)); });
  $('#mic').setAttribute('aria-label', t(S.listening ? 'micListening' : 'micIdle'));
  renderLangMenu();
  renderExamples();
  renderAskChips();
  renderMicLang();
  renderTheme();
  renderDraftBar();
  fitTabs();
}

// The bottom tab bar on a phone keeps every label on one line. A page whose name is a long word in the screen's
// language takes its short form there when the full one does not fit (tabShort_<page> in i18n.js, written by hand
// for Telugu, Tamil and Malayalam), the full name kept for a screen reader. If a label still does not fit, the
// bar's labels step down to 11px together; only a label that still does not fit may take a second line.
function fitTabs() {
  const bar = $('.tabs');
  bar.classList.remove('tabs-tight');
  const buttons = $$('.tabs [data-tab]');
  $$('.tabs .tab-full').forEach((x) => x.remove());
  for (const b of buttons) { const l = $('.tab-label', b); l.classList.remove('tab-wrap'); l.removeAttribute('aria-hidden'); if (l.dataset.t) l.textContent = t(l.dataset.t); }
  if (!matchMedia('(max-width: 860px)').matches) return;
  const shown = buttons.map((b) => $('.tab-label', b)).filter((l) => l.offsetWidth && l.dataset.t);
  const over = (l) => l.scrollWidth > l.clientWidth;
  for (const l of shown.filter(over)) {
    const short = tShort(S.lang, l.dataset.t);
    if (!short) continue;
    l.textContent = short;
    l.setAttribute('aria-hidden', 'true');
    l.insertAdjacentHTML('afterend', `<span class="sr-only tab-full">${esc(t(l.dataset.t))}</span>`);
  }
  if (shown.some(over)) bar.classList.add('tabs-tight');
  for (const l of shown.filter(over)) l.classList.add('tab-wrap');
}

// The header's language menu: each language in its own script, with its English name beside it
const LANG_EN = Object.fromEntries(LANG_KEYS.map((k) => [k, LANGS[k].english]));
const langItemHtml = (k, v, attr) => `<button type="button" ${attr}="${k}" lang="${k}" aria-checked="${k === S.lang}" role="menuitemradio">
  <span class="lang-native">${esc(v.label)}</span>${k === 'en' ? '' : `<span class="lang-en" lang="en">${LANG_EN[k]}</span>`}${icon('check', 'lang-tick')}</button>`;
function renderLangMenu() {
  $('#lang-btn-text').textContent = LANGS[S.lang].label;
  $('#lang-btn').setAttribute('aria-label', `${t('language')}: ${LANGS[S.lang].label}`);
  $('#lang-pop').innerHTML = Object.entries(LANGS).map(([k, v]) => langItemHtml(k, v, 'data-pop-lang')).join('');
}
function closeLangPop(focusBtn) {
  if ($('#lang-pop').hidden) return;
  $('#lang-pop').hidden = true;
  $('#lang-btn').setAttribute('aria-expanded', 'false');
  if (focusBtn) $('#lang-btn').focus();
}
function wireLangMenu() {
  const pop = $('#lang-pop');
  $('#lang-btn').addEventListener('click', () => {
    if (!pop.hidden) { closeLangPop(false); return; }
    pop.hidden = false;
    $('#lang-btn').setAttribute('aria-expanded', 'true');
    ($('[aria-checked="true"]', pop) ?? $('button', pop))?.focus();
  });
  pop.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pop-lang]');
    if (!b) return;
    remember('lang', b.dataset.popLang);
    setLang(b.dataset.popLang);
    closeLangPop(true);
  });
  // Up and down move through the list; Escape or a tap elsewhere closes it
  pop.addEventListener('keydown', (e) => {
    const items = $$('button', pop);
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus(); }
    if (e.key === 'Escape') { e.preventDefault(); closeLangPop(true); }
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('#lang-wrap')) closeLangPop(false); });
}

function renderMore() {
  $('#more-langs').innerHTML = Object.entries(LANGS).map(([k, v]) => langItemHtml(k, v, 'data-more-lang')).join('');
  $$('#more-theme [data-theme-pick]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themePick === S.theme)));
  $('#more-shops').hidden = $('#more-signout').hidden = !S.data?.shop;
}

function renderData() {
  wakeLater(); // a service resting now is asked about again when it wakes
  renderToday(); renderHome(); renderOrders(); renderCustomers(); renderPrices(); renderSettings(); renderHeader();
}

function renderAll() {
  applyText();
  renderData();
  if (S.draft) renderDraft();
  if (S.sheet && $('#sheet').open) openSheet(S.sheet.kind, S.sheet.id);
}

function wire() {
  hydrateIcons();
  $('#invoice').addEventListener('click', async (e) => {
    const dlg = $('#invoice');
    const what = e.target.closest('[data-invoice]')?.dataset.invoice;
    if (what === 'close' || e.target === dlg) { dlg.close(); return; }
    if (what === 'print') { window.print(); return; }
    if (what === 'copy') {
      const o = orderById(Number(dlg.dataset.order));
      if (o) await navigator.clipboard?.writeText(invoiceText(o)).then(() => toast(t('vbCopied')), () => {});
    }
  });

  // Share link buttons: appear in both the invoice dialog and the order detail sheet
  document.addEventListener('click', async (e) => {
    const openBtn = e.target.closest('[data-share-open]');
    const copyBtn = e.target.closest('[data-share-copy]');
    if (!openBtn && !copyBtn) return;
    const container = e.target.closest('[data-share-for]');
    if (!container) return;
    const orderId = Number(container.dataset.shareFor);
    try {
      const r = await api(`/api/orders/${orderId}/share-links`, {});
      const base = location.origin;
      if (openBtn) {
        const kind = openBtn.dataset.shareOpen;
        const url = kind === 'receipt' ? `${base}${r.receiptUrl}` : `${base}${r.trackUrl}`;
        window.open(url, '_blank');
      }
      if (copyBtn) {
        const text = shareText(orderById(orderId), r);
        try { await navigator.clipboard.writeText(text); toast(t('linkCopied')); }
        catch { toast(t('err_share')); }
      }
    } catch { toast(t('err_share')); }
  });
  // "How I understood this" stays open or closed across the card's re-renders ('toggle' does not bubble)
  document.addEventListener('toggle', (e) => { if (e.target.matches?.('details.how')) S.howOpen = e.target.open; }, true);
  // Send button in the orders table: opens WhatsApp to the customer with the receipt and
  // tracking links ready to send; with no phone number, the links are copied instead.
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-share-row]');
    if (!btn) return;
    e.stopPropagation();
    const order = orderById(Number(btn.dataset.shareRow));
    // The tab must open while the tap is still fresh, before the network call, or it is blocked
    const wa = phone10(order?.phone) ? window.open('', '_blank') : null;
    try {
      const r = await api(`/api/orders/${order.id}/share-links`, {});
      const text = shareText(order, r);
      if (wa) { wa.location = waLink(order.phone, text); return; }
      await navigator.clipboard.writeText(text);
      toast(t('linkCopied'));
    } catch { wa?.close(); toast(t('err_share')); }
  });
  wireLangMenu();
  $('#lang-pill').addEventListener('click', () => {
    const menu = $('#lang-menu');
    menu.hidden = !menu.hidden;
    $('#lang-pill').setAttribute('aria-expanded', String(!menu.hidden));
    if (!menu.hidden) $('[data-pick-lang]', menu)?.focus();
  });
  $('#lang-menu').addEventListener('click', (e) => { const b = e.target.closest('[data-pick-lang]'); if (b) pickListenLang(b.dataset.pickLang); });
  // The mic's language row closes on Escape or a tap anywhere else
  const closeLangMenu = (focusPill) => {
    if ($('#lang-menu').hidden) return;
    $('#lang-menu').hidden = true;
    $('#lang-pill').setAttribute('aria-expanded', 'false');
    if (focusPill) $('#lang-pill').focus();
  };
  document.addEventListener('click', (e) => { if (!e.target.closest('#lang-menu, #lang-pill')) closeLangMenu(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#lang-menu').hidden) { e.preventDefault(); closeLangMenu(true); } });
  $('#lang-pick').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pick-lang]');
    if (!b) return;
    remember('lang', b.dataset.pickLang);
    $('#lang-pick').close();
    setLang(b.dataset.pickLang);
    if (needWelcome) showWelcome();
  });
  // However the picker closes, a language is kept: the one tapped, else the browser's own
  $('#lang-pick').addEventListener('close', () => { if (!LANGS[remember('lang')]) setLang(browserLang()); });

  // Welcome: Start and Skip both go Home; an example goes to the counter and runs
  $('#welcome').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    const go = e.target.closest('[data-welcome]');
    if (!chip && !go) return;
    $('#welcome').close();
    if (chip?.hasAttribute('data-welcome-ask')) { showTab('home'); ask(t('askQ_money')); }
    else if (chip) { showTab('counter'); understand(chip.textContent); } else showTab('home');
  });

  // Theme: the header button switches between light and dark; Settings has the same choice
  $('#theme-btn').addEventListener('click', () => setTheme(THEMES[(THEMES.indexOf(S.theme) + 1) % THEMES.length]));
  $('#theme-mode').addEventListener('change', (e) => setTheme(e.target.value));
  // Until a theme is chosen here, the phone's own light or dark setting is followed, also when it changes
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', (e) => { if (!['light', 'dark'].includes(remember('theme'))) setTheme(e.matches ? 'dark' : 'light', false); });

  // Home
  $('#take-order').addEventListener('click', startOrder);
  $('#home-tiles').addEventListener('click', (e) => {
    const b = e.target.closest('[data-day-filter]');
    if (!b) return;
    S.orderFilter = b.dataset.dayFilter;
    S.orderQuery = '';
    $('#order-search').value = '';
    renderOrders();
    showTab('orders');
  });
  $('#home-collect').addEventListener('click', () => { S.customerFilter = 'owes'; renderCustomers(); showTab('customers'); });
  $('#order-chip').addEventListener('click', () => { S.orderFilter = 'all'; renderOrders(); $('#order-filter [data-filter="all"]').focus(); });

  // Photos, tailor, tell-customers, and the Settings rows
  $('#sheet').addEventListener('change', (e) => {
    const pick = e.target.closest('[data-photo-for]');
    if (pick?.files?.[0]) { uploadPhoto(pick.dataset.photoFor, pick.files[0]); return; }
    const assign = e.target.closest('[data-assign]');
    if (assign) commitTap({ intent: 'assign_tailor', orderId: Number(assign.dataset.assign), tailorId: assign.value ? Number(assign.value) : null }, assign);
  });
  $('#photo-remove').addEventListener('click', async (e) => {
    if (await commitTap({ intent: 'remove_photo', photoId: Number(e.currentTarget.dataset.id) }, e.currentTarget)) $('#photo-view').close();
  });
  $('#home-notify').addEventListener('click', () => openSheet('notify'));
  $('#tailor-filter').addEventListener('change', (e) => { S.tailorFilter = e.target.value; renderOrders(); renderHeader(); });
  $('#tailor-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#tailor-name').value.trim();
    if (name && await commitTap({ intent: 'add_tailor', name }, $('[type=submit]', e.target))) $('#tailor-name').value = '';
  });
  $('#pin-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pin = $('#pin-new').value.trim();
    if (!/^\d{4,6}$/.test(pin)) { toast(t('pinInvalid')); $('#pin-new').focus(); return; }
    const draft = { intent: 'set_pin', pin, ...(S.pin ? { oldPin: S.pin } : {}) };
    if (await commitTap(draft, $('#pin-save'))) { S.pin = pin; S.pinUntil = Date.now() + PIN_MS; $('#pin-new').value = ''; }
  });
  $('#pin-remove').addEventListener('click', async (e) => {
    const pin = S.pin && Date.now() < S.pinUntil ? S.pin : await askPin(t('pinPrompt'));
    if (!pin) return;
    S.pin = pin; S.pinUntil = Date.now() + PIN_MS;
    if (await commitTap({ intent: 'clear_pin', pin }, e.currentTarget)) S.pin = null;
  });
  // Sign out and My businesses are in the sidebar, in Settings, and under More on a phone
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-signout]')) { signOut(); return; }
    if (e.target.closest('[data-shops-open]')) { if ($('#more-sheet').open) $('#more-sheet').close(); openShops(); return; }
    const shop = e.target.closest('#shops-list [data-shop]');
    if (shop && shop.getAttribute('aria-current') !== 'true') switchShop(Number(shop.dataset.shop));
  });
  $('#text-size').addEventListener('change', (e) => setTextSize(e.target.value));
  $('#backup-download').addEventListener('click', (e) => downloadBackup(e.currentTarget));
  $('#restore-file').addEventListener('change', (e) => pickRestore(e.target.files?.[0]));
  $('#restore-go').addEventListener('click', (e) => doRestore(e.currentTarget));
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); S.installPrompt = e; });
  $('#install-btn').addEventListener('click', async () => {
    if (!S.installPrompt) { toast(t('installHint'), 7000); return; }
    S.installPrompt.prompt();
    await S.installPrompt.userChoice.catch(() => null);
    S.installPrompt = null;
  });
  window.addEventListener('popstate', () => showTab(tabFromHash() ?? 'home', { history: 'none' }));
  $('#speech-mode').value = S.mode;
  $('#speech-mode').addEventListener('change', (e) => {
    S.fellFrom = null; SP.until = 0; // chosen here: no longer a fallback, and no engine stands in for it
    setMode(e.target.value, { chosen: true }); // the one place a choice is remembered
    const engine = RECORDED[e.target.value];
    // Said here on Settings at once, and again on the Counter's page, where the mic is; the choice stays
    // (the line under the box says who listens meanwhile), so the cloud is used again as soon as it is back
    if (engine && !engine.ready()) { toast(t(engine.notSet), 7000); noticeSpeech('nSpeechBody2'); }
  });
  $('#mic').addEventListener('click', () => {
    if (CT.on) return counterFinish();
    // A card still open is never lost by a tap on the big mic: the owner chooses what the tap meant
    if (openDraft() && !S.listening && !flowMode()) return micChoice();
    S.listenFor = 'counter';
    if (flowMode()) { flowFocus($('#type-input')); return; }
    if (counterCanTalk() && !S.listening) counterLoop(); else toggleMic();
  });
  // Ask: open from Home or the Counter; chips, typing and the mic all ask
  // Ask about your shop: Home's bar and chips ask; the panel shows the answers and takes more questions
  $('#tab-home').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-ask]');
    if (chip) { hush(); ask(t(`askQ_${chip.dataset.ask}`)); return; }
    if (e.target.closest('#ask-earlier')) openAskPanel();
  });
  $('#ask-box').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-ask]');
    if (chip) { hush(); ask(t(`askQ_${chip.dataset.ask}`)); return; }
    const counter = e.target.closest('[data-ask-counter]');
    if (counter) { if ($('#ask-panel').open) $('#ask-panel').close(); showTab('counter'); understand(counter.dataset.text); return; }
    const tailor = e.target.closest('[data-ask-tailor]');
    if (tailor) {
      if ($('#ask-panel').open) $('#ask-panel').close();
      S.orderFilter = 'open';
      S.tailorFilter = tailor.dataset.askTailor;
      renderOrders();
      showTab('orders');
      renderHeader();
    }
  });
  $('#ask-clear').addEventListener('click', () => { $('#ask-thread').innerHTML = ''; renderAskEarlier(); saveAsk(); $('#ask-panel-input').focus(); });
  $('#ask-close').addEventListener('click', () => $('#ask-panel').close());
  $('#side-mic').addEventListener('click', startOrder);
  $('#draft-bar-go').addEventListener('click', backToDraft);
  $('#more-btn').addEventListener('click', () => { renderMore(); $('#more-sheet').showModal(); });
  $('#more-sheet').addEventListener('click', (e) => {
    const lang = e.target.closest('[data-more-lang]');
    if (lang) { setLang(lang.dataset.moreLang); remember('lang', lang.dataset.moreLang); renderMore(); return; }
    const theme = e.target.closest('[data-theme-pick]');
    if (theme) { setTheme(theme.dataset.themePick); renderMore(); return; }
    const tab = e.target.closest('[data-more-tab]');
    if (tab) { $('#more-sheet').close(); showTab(tab.dataset.moreTab); }
  });
  $('#ask-head').addEventListener('click', () => openAskPanel());
  WIDE.addEventListener('change', placeAsk);
  $('#ask-form').addEventListener('submit', (e) => { e.preventDefault(); hush(); ask($('#ask-input').value); });
  $('#ask-panel-form').addEventListener('submit', (e) => { e.preventDefault(); hush(); ask($('#ask-panel-input').value); });
  $('#ask-mic').addEventListener('click', () => { S.listenFor = 'ask'; toggleMic(); });
  $('#ask-panel-mic').addEventListener('click', () => { S.listenFor = 'ask'; toggleMic(); });  $('#type-form').addEventListener('submit', (e) => {
    e.preventDefault();
    hush();
    const text = $('#type-input').value.trim();
    if (text) understand(text, { typed: true });
  });

  // What a dictation app types into a box is sent by itself, a moment after it lands
  for (const id of ['#type-input', '#agent-input', '#ask-input', '#ask-panel-input', '#supply-input']) sendWhenDictated($(id));
  wireSupplies();

  // An order by hand, with no sentence at all
  $('#new-order-btn').addEventListener('click', blankOrder);
  $('#orders-new').addEventListener('click', blankOrder);

  // What can I say
  const examples = $('#examples-dialog');
  $('#open-examples').addEventListener('click', () => examples.showModal());
  $('#examples').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    if (examples.open) examples.close();
    $('#type-input').value = chip.textContent;
    understand(chip.textContent);
  });

  // Any dialog closes on its close button or a click outside it
  $$('dialog').forEach((dlg) => {
    dlg.addEventListener('click', (e) => {
      const r = dlg.getBoundingClientRect();
      const outside = e.target === dlg && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
      if (outside || e.target.closest('[data-close]')) dlg.close();
    });
    // A toast shown inside a dialog moves back out when the dialog closes, so it is not lost with it.
    dlg.addEventListener('close', () => {
      const el = $('#toast');
      if (dlg.open || !dlg.contains(el)) return;
      const showing = !el.hidden;
      try { if (el.matches(':popover-open')) el.hidePopover(); } catch { /* no popover support */ }
      document.body.append(el);
      if (showing) try { el.showPopover(); } catch { /* no popover support */ }
    });
  });
  $('#sheet').addEventListener('close', () => { if (!$('#sheet').open) S.sheet = null; });
  for (const [ev, hold] of [['pointerenter', true], ['focusin', true], ['pointerleave', false], ['focusout', false]]) $('#toast').addEventListener(ev, () => holdToast(hold));

  // An order or a customer opens from any list on the page; the day's money from the header
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-share-row]')) return;
    const o = e.target.closest('[data-open-order]');
    const c = e.target.closest('[data-open-customer]');
    if (o) openSheet('order', o.dataset.openOrder);
    else if (c) openSheet('customer', c.dataset.openCustomer);
    else if (e.target.closest('#money-today, #home-money')) openSheet('payments');
  });
  document.addEventListener('keydown', (e) => {
    // Escape in a box only leaves the box (a date picker, a select); it does not throw the card away.
    if (e.key === 'Escape' && S.draft && !$('dialog[open]') && !e.target.matches?.('input, select, textarea')) closeDraft();
  });

  const setStage = (orderId, status, btn, extra = {}) => {
    const prev = orderById(orderId)?.status;
    // A tap on the panel is deliberate, so it may also reopen a delivered or cancelled order.
    return commitTap({ intent: 'status', orderId, status, reopen: true, ...extra }, btn, {
      undo: () => (prev && prev !== status ? { label: t('undo'), run: () => commitTap({ intent: 'status', orderId, status: prev, reopen: true, allowOwed: true }) } : null),
      onError: (e) => {
        if (e.body?.error !== 'still_owed') return false;
        openSheet('order', orderId, { owed: e.body.balance });
        announce(problemText(e));
        $('#sheet [data-action="take-payment"]')?.focus();
        return true;
      },
    });
  };
  $('#sheet').addEventListener('click', (e) => {
    const undoPay = e.target.closest('[data-undo-payment]');
    if (undoPay) { undoPayment(Number(undoPay.dataset.undoPayment)); return; }
    // Tell customers: the WhatsApp link opens, and the order is marked as told
    const notify = e.target.closest('[data-notify]');
    if (notify) {
      const id = Number(notify.dataset.notify);
      S.notifySent.add(id);
      commitTap({ intent: 'mark_notified', orderIds: [id] });
      return;
    }
    if (S.sheet?.kind !== 'order') return;
    const photo = e.target.closest('[data-photo]');
    if (photo) { showPhoto(photo); return; }
    const summary = e.target.closest('.timeline summary');
    if (summary && !summary.parentElement.dataset.loaded) { summary.parentElement.dataset.loaded = '1'; loadHistory(summary.parentElement); return; }
    if (e.target.closest('[data-action="read-order"]')) { speak(orderSpeech(orderById(S.sheet.id))); return; }
    if (e.target.closest('[data-action="invoice"]')) { openInvoice(orderById(S.sheet.id)); return; }
    const orderId = S.sheet.id;
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action === 'take-payment') { openSheet('order', orderId); focusPayment(); return; }
    if (action === 'deliver-anyway') { setStage(orderId, 'delivered', e.target.closest('button'), { allowOwed: true }); return; }
    // Editing is the owner's: with a PIN set, it is asked for here rather than at Save
    if (action === 'edit-order') { ownerFirst().then((go) => { if (go) editOrder(orderById(orderId)); }); return; }
    const stage = e.target.closest('[data-set-stage]');
    if (!stage) return;
    const status = stage.dataset.setStage;
    if (status === 'cancelled' && !confirmed(stage, $('.label', stage), 'cancelConfirm', 'cancelOrder')) return;
    setStage(orderId, status, stage);
  });
  $('#sheet').addEventListener('submit', (e) => {
    const form = e.target.closest('[data-pay]');
    if (!form) return;
    e.preventDefault();
    fieldError(form.amount, '');
    commitTap({ intent: 'payment', orderId: Number(form.dataset.pay), amount: Number(form.amount.value), method: form.method.value },
      $('[type=submit]', form), { undo: paymentUndo, onError: (err) => { if (err.body?.error === 'overpaid') { fieldError(form.amount, problemText(err)); form.amount.focus(); } return false; } });
  });
  $('#sheet').addEventListener('input', (e) => { if (e.target.matches('[data-pay] input[name=amount]')) fieldError(e.target, ''); });

  $$('.tabs [data-tab]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.tab === 'counter' && S.tab === 'counter' && !WIDE.matches && window.matchMedia('(max-width: 860px)').matches && !openDraft()) { S.listenFor = 'counter'; toggleMic(); return; }
    showTab(b.dataset.tab);
  }));
  $('#order-filter').addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (b) { S.orderFilter = b.dataset.filter; renderOrders(); }
  });
  $('#customer-filter').addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (b) { S.customerFilter = b.dataset.filter; renderCustomers(); }
  });
  $('#order-search').addEventListener('input', (e) => { S.orderQuery = e.target.value; renderOrders(); });
  // Folders by customer, or one list by date: the choice is kept on this device
  $('#group-orders').addEventListener('click', () => {
    S.groupOrders = !S.groupOrders;
    remember('groupOrders', S.groupOrders ? '1' : '0');
    renderOrders();
  });
  // Which folders are open survives a re-render (a search, a filter, a save)
  $('#orders-table').addEventListener('toggle', (e) => {
    const d = e.target;
    if (!d?.dataset?.folder) return;
    if (d.open) S.openFolders.add(d.dataset.folder); else S.openFolders.delete(d.dataset.folder);
  }, true);
  $('#customer-search').addEventListener('input', (e) => { S.customerQuery = e.target.value; renderCustomers(); });
  $('#prices-table').addEventListener('click', (e) => {
    const b = e.target.closest('[data-price-of]');
    if (b) return editPrice(b);
    if (e.target.closest('[data-pick-start]')) return startPicking();
    if (e.target.closest('[data-pick-cancel]')) { S.pick = null; return renderPrices(); }
    if (e.target.closest('[data-pick-all]')) {
      const live = liveServices();
      S.pick = new Set(S.pick.size === live.length ? [] : live.map((s) => s.id));
      return renderPrices();
    }
    const del = e.target.closest('[data-pick-delete]');
    if (del) return deletePicked(del);
    const back = e.target.closest('[data-restore-item]');
    if (back) return commitTap({ intent: 'restore_service', serviceId: Number(back.dataset.restoreItem) }, back);
    const picked = S.pick && e.target.closest('.rate.pick');
    if (picked) {
      e.preventDefault(); // the row is the switch; the box inside it only shows the choice
      const id = Number(picked.dataset.row);
      if (S.pick.has(id)) S.pick.delete(id); else S.pick.add(id);
      renderPrices();
    }
  });
  // Press and hold a row to begin choosing (a right-click does the same with a mouse).
  let hold = null;
  const dropHold = () => { clearTimeout(hold?.timer); hold = null; };
  $('#prices-table').addEventListener('pointerdown', (e) => {
    const li = e.target.closest('.rate[data-row]');
    dropHold();
    if (!li || S.pick || e.target.closest('input') || (e.pointerType === 'mouse' && e.button !== 0)) return;
    hold = { x: e.clientX, y: e.clientY, timer: setTimeout(() => { hold = null; startPicking(li.dataset.row); }, 550) };
  });
  $('#prices-table').addEventListener('pointermove', (e) => { if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 10) dropHold(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) $('#prices-table').addEventListener(ev, dropHold);
  $('#prices-table').addEventListener('contextmenu', (e) => {
    const li = e.target.closest('.rate[data-row]');
    if (!li || e.target.closest('input')) return;
    e.preventDefault();
    dropHold();
    if (!S.pick) startPicking(li.dataset.row);
  });
  $('#add-item-form').addEventListener('submit', (e) => { e.preventDefault(); addOwnItem(e.currentTarget); });
  $('#photo-item-btn').addEventListener('click', () => $('#photo-item-file').click());
  $('#price-heard').addEventListener('click', (e) => {
    if (e.target.closest('[data-price-yes]')) priceSave();
    else if (e.target.closest('[data-price-no]')) priceDrop();
  });
  $('#price-mic').addEventListener('click', () => {
    S.listenFor = 'prices';
    if (navigator.userActivation?.isActive) try { navigator.vibrate?.(30); } catch { /* not on this device */ } // a finger's tap only
    if (flowMode()) { showTab('counter'); flowFocus($('#type-input')); return; } // Flow types it into the Counter's box
    toggleMic();
  });
  $('#photo-item-file').addEventListener('change', (e) => pickedPriceListPhoto(e.target.files[0]));
  $('#photo-items-save').addEventListener('click', savePhotoItems);
  wireAgent();

  const draft = $('#draft');
  draft.addEventListener('submit', (e) => { e.preventDefault(); save(); });
  draft.addEventListener('input', (e) => e.target.removeAttribute?.('aria-invalid'));
  draft.addEventListener('change', (e) => {
    if (!S.draft) return;
    e.target.removeAttribute('aria-invalid');
    const full = paidInFull(S.draft) && !e.target.matches('[data-k="advance"]');
    readDraft();
    if (full) S.draft.advance = draftTotal(S.draft) || null;
    // A reading in doubt that the owner sets by hand is settled: no longer amber, and a spoken yes saves it
    const byHand = e.target.matches('[data-k="advance"]') ? 'advance' : e.target.matches('[data-k="serviceId"], [data-k="qty"], [data-k^="price"]') ? 'items' : null;
    if (byHand && S.draft.unsure) S.draft.unsure = S.draft.unsure.filter((f) => f !== byHand);
    if (e.target.matches('[data-rerender], [data-k="serviceId"], [data-k="qty"], [data-k="newPhone"], [data-k="discount"], [data-k="trialDate"], [data-k="garment"], [data-k="tailorId"]')) renderDraft();
    else {
      if (e.target.matches('[data-k="dueDate"]')) $('span', e.target.closest('.field')).textContent = dueLabel(S.draft.dueDate);
      const sum = $('#draft .draft-sum');
      if (sum) sum.innerHTML = draftSummaryHtml(S.draft);
      const steps = $('#draft .steps-strip');
      if (steps) steps.outerHTML = stepsHtml(S.draft);
      const story = $('#draft .story'); // an advance changed: the amber "more than the total" comes or goes with it
      if (story) story.outerHTML = storyHtml(S.draft);
    }
    keepDraft();
  });
  draft.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    const action = btn?.dataset.action;
    if (!action) return;
    if (action === 'listen') { S.listenFor = 'card'; toggleMic(); return; } // the card's own mic: what is said changes this card
    if (action === 'ask-home') { const d = S.draft; closeDraft(); carryToAsk(d); return; }
    // Said in another language than the one set: switch to it and listen again straight away
    if (action === 'retry-lang') { setLang(btn.dataset.lang); toggleMic(); return; }
    if (action === 'examples') { examples.showModal(); return; }
    // A tappable example in the "didn't catch that" card: put it in the box and run it, as if said
    if (action === 'example') { const say = btn.textContent.trim(); $('#type-input').value = say; understand(say); return; }
    if (action === 'read-card' || action === 'read-saved') { readItBack(); return; }
    if (action === 'close') { closeDraft(); return; }
    // Undo a new order just saved by mistake: it is removed with its advance, as if never taken.
    if (action === 'undo') {
      if (await commitTap({ intent: 'undo_order', orderId: Number(btn.dataset.id) }, btn)) closeDraft();
      return;
    }
    if (action === 'undo-payment') {
      if (await commitTap({ intent: 'undo_payment', paymentId: Number(btn.dataset.id) }, btn)) closeDraft();
      return;
    }
    if (action === 'take-payment') { openSheet('order', btn.dataset.id); focusPayment(); return; }
    // which of her open orders to change; the open order of the same thing changed instead of a new one; or a new one after all
    if (action === 'pick-order' && S.draft?.choices?.[Number(btn.dataset.i)]) { useCard(S.draft.choices[Number(btn.dataset.i)]); return; }
    if (action === 'same-open-edit' && S.draft?.sameOpen) { readDraft(); useCard(S.draft.sameOpen.edit); return; }
    if (action === 'same-open-new' && S.draft) { readDraft(); delete S.draft.sameOpen; renderDraft(); keepDraft(); $('#draft button[type=submit]')?.focus({ preventScroll: true }); return; }
    // "Maggi isn't on your price list": its card for the price list, and after it the sentence is read again with Maggi on it
    if (action === 'add-unlisted' && S.draft) {
      readDraft();
      const from = S.draft;
      const price = Number(btn.dataset.price) > 0 ? Number(btn.dataset.price) : null; // "bridal makeup ... 5000": the price said
      useCard({ intent: 'add_service', name: btn.dataset.name, price, missing: price ? [] : ['price'], text: '', ...(from.text ? { next: from.text } : {}) });
      $(price ? '#draft button[type=submit]' : '#draft [data-k="price"]')?.focus();
      return;
    }
    if (action === 'deliver-anyway') {
      readDraft();
      S.draft.allowOwed = true;
      delete S.draft.owedAsk;
      save();
      return;
    }
    if (!S.draft) return;
    const full = paidInFull(S.draft);
    readDraft();
    if (action === 'use-doubt') useDoubt(btn.dataset.field);
    if (['list-new', 'list-reprice', 'list-drop'].includes(action)) priceListTap(action, Number(btn.dataset.row) || 0);
    if (action === 'add-item') S.draft.items.push({ serviceId: liveServices()[0].id, qty: 1 });
    if (action === 'add-discount') S.draft.showDiscount = true;
    if (action === 'add-trial') S.draft.showTrial = true;
    if (action === 'remove-item') S.draft.items.splice(Number(e.target.closest('[data-i]').dataset.i), 1);
    if (action === 'remove-sheet') S.draft.sheet.splice(Number(e.target.closest('[data-i]').dataset.i), 1);
    // "250 g", "½ kg": one tap sets how much
    if (action === 'set-qty' && S.draft.items?.[Number(btn.dataset.i)]) S.draft.items[Number(btn.dataset.i)].qty = Number(btn.dataset.q);
    // "Parcel", "Both sides": a tap ticks it, a second tap takes it off
    if (action === 'tick-detail') {
      const def = detailDef(btn.dataset.key);
      const on = def ? optionOf(def, detailRow(S.draft, def.key))?.key : undefined;
      setDetail(S.draft, btn.dataset.key, on === btn.dataset.opt ? '' : btn.dataset.opt);
    }
    if (full) S.draft.advance = draftTotal(S.draft) || null;
    renderDraft();
    keepDraft();
    if (action === 'set-qty') $(`#draft [data-action="set-qty"][data-i="${btn.dataset.i}"][data-q="${btn.dataset.q}"]`)?.focus({ preventScroll: true });
    if (action === 'tick-detail') $(`#draft [data-action="tick-detail"][data-key="${btn.dataset.key}"][data-opt="${btn.dataset.opt}"]`)?.focus({ preventScroll: true });
    if (action === 'add-discount') $('#draft [data-k="discount"]')?.focus();
    if (action === 'add-trial') $('#draft [data-k="trialDate"]')?.focus();
  });

  // Reset asks once more before wiping: the first tap arms it, a second within a few seconds resets.
  $('#reset').addEventListener('click', async () => {
    const btn = $('#reset');
    if (!confirmed(btn, $('#reset-label'), 'resetConfirm', 'reset')) return;
    try { S.data = await api('/api/sample-data', {}, 'PUT'); } catch (e) { toast(problemText(e)); return; }
    S.draft = null;
    renderAll();
    renderDraft();
    toast(t('resetDone'));
  });

  // Start for real: the sample customers, orders and money go, the price list stays. Asked twice, like reset.
  for (const id of ['#start-fresh', '#start-fresh-home']) {
    $(id).addEventListener('click', async () => {
      const btn = $(id);
      if (!confirmed(btn, btn.querySelector('span'), 'startFreshConfirm', 'startFresh')) return;
      btn.disabled = true;
      try { S.data = await api('/api/sample-data', {}, 'DELETE'); } catch (e) { toast(problemText(e)); return; } finally { btn.disabled = false; }
      S.draft = null;
      forgetShop();
      renderAll();
      renderDraft();
      toast(t('startFreshDone'));
    });
  }

  // A new sign-in PIN: the one in use first, then the new one
  $('#signin-pin-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const now = $('#signin-pin-now');
    const next = $('#signin-pin-next');
    try {
      await api('/api/me/pin', { current: now.value, next: next.value }, 'PUT');
      now.value = ''; next.value = '';
      toast(t('signinPinDone'));
    } catch (err) {
      const code = err?.body?.error;
      toast(code === 'pin_wrong' ? t('pinWrongNow') : code === 'signin_locked' ? t('err_pin_locked', { seconds: err.body.seconds ?? '' }) : problemText(err));
      (code === 'pin_wrong' ? now : next).focus();
    }
  });

  // A free host puts the server to sleep after 15 quiet minutes, and the next visit then waits for it to
  // wake. While the app is open and in view, a light knock every 10 minutes keeps it awake, so a demo or
  // a slow afternoon at the counter never comes back to a sleeping server.
  setInterval(() => { if (document.visibilityState === 'visible') fetch('/api/health', { cache: 'no-store' }).catch(() => {}); }, 10 * 60 * 1000);

  // The bottom tab bar on a phone, and the header on every screen (taller with the bar back to an unsaved order,
  // or with large text): what sits just above the one (Save, the supplies bar) or sticks just under the other
  // (the Price list's select bar, the order beside the supplies) reads their heights. offsetHeight, not the
  // drawn size: large text zooms the page, and the zoom applies to these values again where they are used.
  if (window.ResizeObserver) {
    // Heights of the tab bar and the sticky header, for what must stay clear of them (style.css). offsetHeight, as the
    // large-text zoom would count twice in a drawn size; the bar keeps its height while it steps aside for typing.
    const setH = (names, el) => { const h = el.offsetHeight; if (h > 0) for (const n of names) document.documentElement.style.setProperty(n, `${h}px`); };
    new ResizeObserver(() => setH(['--tabbar-h'], $('.side'))).observe($('.side'));
    new ResizeObserver(() => setH(['--header-h', '--top-h'], $('.top'))).observe($('.top'));
    // a narrower or wider bar (turning the phone, another screen): its labels are fitted again
    let barW = 0;
    new ResizeObserver(() => { const w = $('.tabs').offsetWidth; if (w !== barW) { barW = w; fitTabs(); } }).observe($('.tabs'));
  }
  document.fonts?.ready.then(fitTabs);
}

// A link can open the counter in a language with a sentence already said:
// /?lang=hi&say=फातिमा ने 500 यूपीआई से दिए  (handy for demos and for trying it without a mic)
const query = new URLSearchParams(location.search);
const firstRun = !LANGS[remember('lang')] && !LANGS[query.get('lang')];
// The welcome shows once, on a first visit; a link with ?lang= or ?say= (demos, tests) goes straight in.
const needWelcome = !remember('welcomed') && !query.has('lang') && !query.has('say');
if (LANGS[query.get('lang')]) S.lang = query.get('lang');

wire();
$('#sk-status').textContent = t('loading'); // skeleton loading: said once while the shop's data comes
try {
  S.data = await api('/api/state');
} catch (e) {
  window.skDone?.();
  applyText();
  toast(problemText(e), 600000);
  throw e;
}
setOverrides(S.data.business?.text); // this kind of shop's own words, before anything is drawn
// With a Sarvam key on this computer and no choice made yet, Sarvam listens (it hears every language).
// The choice is not remembered, so it follows the key; a choice made in Settings is kept as it is.
// A phone that saved 'browser' before choices were kept apart from fallbacks (a stale fallback, not a choice)
// is healed here: the cloud is back on this load, with nothing to do.
if (remember('mode') === 'browser' && !remember('modeChosen')) { try { localStorage.removeItem('mode'); } catch { /* not kept */ } }
refreshMode();
// Installable, and starts without the network: the shell is kept by a small service worker.
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
renderAll();
// A sentence in the link lands on the counter; otherwise the address says the tab, or it is Home.
restoreAsk();
placeAsk();
if (query.get('say')) { try { sessionStorage.removeItem('draft'); } catch { /* nothing kept */ } } else {
  try { const kept = JSON.parse(sessionStorage.getItem('draft') ?? 'null'); if (kept && SAVABLE.includes(kept.intent)) { S.draft = kept; renderDraft(); } } catch { /* nothing kept */ }
}
window.skDone?.(); // drawn: the skeletons go (index.html)
showTab(query.get('say') ? 'counter' : tabFromHash() ?? 'home', { history: 'replace' });
if (firstRun) askLanguage();
else if (needWelcome) showWelcome();
// A sentence in the link is treated as said aloud: the card is read back, as it would be at the counter.
if (query.get('say')) understand(query.get('say').slice(0, 500), { spoken: true });

// Shown again from the browser's back/forward memory (Back after signing out): load it fresh from the server
addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
