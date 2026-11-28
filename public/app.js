// TailorHelp in the browser: listen, show the draft, save on "save" or a tap, answer out loud.
import { LANGS, EXAMPLES, VOICE, t as translate } from './i18n.js';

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
  tab: 'counter',
  orderFilter: 'all',
  orderQuery: '',
  customerQuery: '',
  sheet: null, // { kind: 'order' | 'customer', id }
  data: null,
  draft: null,
  rec: null,
  listening: false,
  busy: false, // a sentence is being understood
  saving: false, // a save is on its way to the server
};

const t = (key, params) => translate(S.lang, key, params);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const fmtDate = (iso) => (iso
  ? new Intl.DateTimeFormat(LANGS[S.lang].locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`))
  : '—');
const longToday = () => new Intl.DateTimeFormat(LANGS[S.lang].locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
const serviceName = (s) => (s ? s[`name_${S.lang}`] || s.name_en : '');
const serviceById = (id) => S.data.services.find((s) => s.id === Number(id));
const serviceByKey = (key) => S.data.services.find((s) => s.key === key);
const customerById = (id) => S.data.customers.find((c) => c.id === Number(id));
const orderById = (id) => S.data.orders.find((o) => o.id === Number(id));
const isOpen = (o) => !['delivered', 'cancelled'].includes(o.status);
const initials = (name) => name.trim().split(/\s+/).slice(0, 2).map((w) => [...w][0] ?? '').join('').toUpperCase();
const phone10 = (p) => String(p ?? '').replace(/\D/g, '').slice(-10);
const waLink = (p, text) => `https://wa.me/91${encodeURIComponent(phone10(p))}?text=${encodeURIComponent(text)}`;
const MEASURE_FIELDS = ['chest', 'waist', 'length', 'shoulder', 'sleeve', 'neck', 'hip'];
const STAGES = ['received', 'cutting', 'stitching', 'ready', 'delivered'];
const SAVABLE = ['new_order', 'measurement', 'payment', 'status'];

// "save" / "సేవ్" / "रद्द" said on its own while a draft is open. Anything longer is a new sentence.
function voiceCommand(text) {
  const n = text.toLowerCase().replace(/[.,!?।|]/g, ' ').replace(/\s+/g, ' ').trim();
  return VOICE.save.includes(n) ? 'save' : VOICE.cancel.includes(n) ? 'cancel' : null;
}

// ---------------------------------------------------------------- icons
// Line icons on a 24-unit grid, after Lucide (ISC licence). Inline, so nothing is downloaded.
const ICONS = {
  mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/>',
  orders: '<rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4M12 16h4M8 11h.01M8 16h.01"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  tag: '<path d="M12.59 2.59A2 2 0 0 0 11.17 2H4a2 2 0 0 0-2 2v7.17a2 2 0 0 0 .59 1.42l8.7 8.7a2.43 2.43 0 0 0 3.42 0l6.58-6.58a2.43 2.43 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r="1"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20M2 12h20"/>',
  waves: '<path d="M2 10v3M6 6v11M10 3v18M14 8v7M18 5v13M22 10v3"/>',
  keyboard: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"/>',
  send: '<path d="M14.54 21.69a.5.5 0 0 0 .94-.03l6.5-19a.5.5 0 0 0-.64-.64l-19 6.5a.5.5 0 0 0-.03.94l7.93 3.18a2 2 0 0 1 1.11 1.11z"/><path d="m21.85 2.15-10.94 10.94"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  'check-circle': '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  reset: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  rupee: '<path d="M6 3h12M6 8h12M6 13l8.5 8M6 13h3M9 13c6.67 0 6.67-10 0-10"/>',
  bag: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18M16 10a4 4 0 0 1-8 0"/>',
  ruler: '<path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z"/><path d="m14.5 12.5 2-2M11.5 9.5l2-2M8.5 6.5l2-2M17.5 15.5l2-2"/>',
  wallet: '<rect width="20" height="12" x="2" y="6" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01M18 12h.01"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  speaker: '<path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6A1.4 1.4 0 0 1 5.4 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z"/><path d="M16 9a5 5 0 0 1 0 6M19.36 18.36a9 9 0 0 0 0-12.72"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
  chat: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
};
const icon = (name, cls = '') => `<span class="ico ${cls}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] ?? ''}</svg></span>`;
const hydrateIcons = (root = document) => $$('[data-icon]', root).forEach((el) => {
  el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[el.dataset.icon] ?? ''}</svg>`;
});

const INTENT_LOOK = {
  new_order: ['bag', 'bg-wine'], measurement: ['ruler', 'bg-violet'], payment: ['wallet', 'bg-green'],
  status: ['refresh', 'bg-blue'], question: ['speaker', 'bg-amber'], unknown: ['help', 'bg-amber'],
};

// ---------------------------------------------------------------- talking to the server
// fetch() only throws when the server could not be reached at all (stopped, or the network is down).
async function reach(path, init) {
  try { return await fetch(path, init); } catch (e) { throw Object.assign(e, { offline: true }); }
}

async function api(path, body) {
  const res = await reach(path, body === undefined ? {} : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || String(res.status)), { body: json, status: res.status });
  return json;
}

// Tells a screen reader what just happened. Emptied first so the same words are read again.
function announce(msg) {
  const el = $('#announce');
  el.textContent = '';
  clearTimeout(announce.timer);
  announce.timer = setTimeout(() => { el.textContent = msg; }, 60);
}

function toast(msg, ms = 4000) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  announce(msg);
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, ms);
}

// Server problems that already have words of their own elsewhere.
const ERR_ALIAS = {
  local_speech_not_set: 'localNotSet', sarvam_not_set: 'sarvamNotSet',
  sarvam_unreachable: 'speechFailed', sarvam_key: 'speechFailed', sarvam_quota: 'speechFailed', sarvam_error: 'speechFailed',
};
const hasText = (key) => translate('en', key) !== key; // t() gives the key back when there is no text for it

// Any failure, in the shop's language. Never a raw "Failed to fetch".
function problemText(e) {
  if (e?.offline) return t('offline');
  const b = e?.body ?? {};
  const fields = b.fields?.map((f) => t(`e_${f}`)).join(', ');
  if (fields) return `${t('missing')} ${fields}`;
  if (ERR_ALIAS[b.error]) return t(ERR_ALIAS[b.error]);
  if (b.error && hasText(`err_${b.error}`)) {
    return t(`err_${b.error}`, {
      ...b,
      status: b.status ? t(`st_${b.status}`) : '',
      balance: b.balance === undefined ? '' : Number(b.balance).toLocaleString('en-IN'),
    });
  }
  return t('tryAgainLater');
}

function speak(text) {
  if (!('speechSynthesis' in window) || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = LANGS[S.lang].speech;
  const voice = speechSynthesis.getVoices().find((v) => v.lang.replace('_', '-').toLowerCase().startsWith(S.lang));
  if (voice) u.voice = voice;
  speechSynthesis.speak(u);
}

// A reply key from the server, put into words in the current language.
function replyText({ key, params = {} }) {
  const p = { ...params };
  if (p.date) p.date = fmtDate(p.date);
  if (p.status) p.status = t(`st_${p.status}`);
  if (key === 'rOrder' && params.date) key = 'rOrderDue';
  return t(key, p);
}

// Saves a change made by tapping (an order's stage, a payment) the same way a spoken one is saved.
// Says whether it worked. A second tap while the first is on its way is ignored.
async function commitTap(draft, btn) {
  if (S.saving) return false;
  S.saving = true;
  if (btn) btn.disabled = true;
  try {
    const { reply, ...data } = await api('/api/commit', { draft, today: todayISO() });
    S.data = data;
    renderData();
    if (S.sheet) openSheet(S.sheet.kind, S.sheet.id);
    toast(replyText(reply));
    return true;
  } catch (e) {
    toast(problemText(e));
    return false;
  } finally {
    S.saving = false;
    if (btn?.isConnected) btn.disabled = false;
  }
}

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
const itemsText = (o) => o.items.map((i) => `${i.qty}× ${serviceName(serviceById(i.serviceId))}`).join(', ');
const badge = (status) => `<span class="badge st-${esc(status)}">${esc(t(`st_${status}`))}</span>`;
const empty = (msg, ic = 'inbox', big = false) => `<div class="empty${big ? ' big' : ''}">${icon(ic)}<span>${esc(msg)}</span></div>`;

function orderLi(o) {
  return `<li><button type="button" class="row-btn" data-open-order="${o.id}">
    <span class="row-main"><span class="oid">#${o.id}</span><span class="who">${esc(o.customer)}</span>${badge(o.status)}</span>
    <span class="row-sub">${esc(itemsText(o))}</span>
    <span class="row-meta"><span>${esc(t('due'))}: ${esc(fmtDate(o.dueDate))}</span>${o.balance > 0 ? `<span class="owed">${esc(t('balance'))} ${money(o.balance)}</span>` : ''}</span>
  </button></li>`;
}
const listOrEmpty = (orders) => (orders.length ? orders.map(orderLi).join('') : `<li>${empty(t('noOrders'))}</li>`);

const dueToday = () => S.data.orders.filter((o) => isOpen(o) && o.dueDate === todayISO() && o.status !== 'ready');
const readyNow = () => S.data.orders.filter((o) => isOpen(o) && o.status === 'ready');

function renderToday() {
  const due = dueToday(), ready = readyNow();
  $('#due-today').innerHTML = listOrEmpty(due);
  $('#ready').innerHTML = listOrEmpty(ready);
  $('#count-due').textContent = due.length || '';
  $('#count-ready').textContent = ready.length || '';
  $('#today-money').textContent = money(S.data.collectedToday).replace('₹', '');
  $('#count-orders').textContent = S.data.orders.filter(isOpen).length || '';
}

function table(head, rows, attr) {
  return `<table class="data"><thead><tr>${head.map(([h, cls = '']) => `<th class="${cls}">${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r, n) => `<tr ${attr(n)} tabindex="0">${r.map(([c, cls = ''], i) => `<td class="${cls}" data-label="${esc(head[i][0])}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

const ORDER_FILTERS = {
  all: () => true, open: (o) => isOpen(o) && o.status !== 'ready', ready: (o) => o.status === 'ready', done: (o) => !isOpen(o),
};

function renderOrders() {
  const q = S.orderQuery.trim().toLowerCase();
  const orders = S.data.orders.filter(ORDER_FILTERS[S.orderFilter]).filter((o) => !q
    || o.customer.toLowerCase().includes(q) || o.phone.includes(q) || String(o.id) === q.replace(/^#/, ''));
  $$('#order-filter [data-filter]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filter === S.orderFilter)));
  $('#orders-table').innerHTML = orders.length ? table(
    [[t('order')], [t('items')], [t('due')], [t('stage')], [t('total'), 'num'], [t('balance'), 'num'], ['', 'chev']],
    orders.map((o) => [
      [`<div class="person"><span class="avatar">${esc(initials(o.customer))}</span><div><div><span class="oid">#${o.id}</span> <strong>${esc(o.customer)}</strong></div><div class="sub">${esc(o.phone)}</div></div></div>`, 'lead'],
      [esc(itemsText(o))], [esc(fmtDate(o.dueDate))], [badge(o.status)],
      [money(o.total), 'num'], [o.balance > 0 ? `<span class="owed">${money(o.balance)}</span>` : money(0), 'num'], [icon('chevron'), 'chev'],
    ]),
    (n) => `data-open-order="${orders[n].id}"`,
  ) : empty(t('noResults'), 'search', true);
}

function renderCustomers() {
  const q = S.customerQuery.trim().toLowerCase();
  const customers = S.data.customers.filter((c) => !q || c.name.toLowerCase().includes(q) || c.phone.includes(q));
  $('#customers-table').innerHTML = customers.length ? table(
    [[t('name')], [t('measured')], [t('openOrders'), 'num'], [t('balance'), 'num'], ['', 'chev']],
    customers.map((c) => {
      const m = S.data.measurements.filter((x) => x.customerId === c.id)
        .map((x) => `<span class="mchip"><b>${esc(serviceName(serviceByKey(x.garment)))}</b> · ${Object.keys(x.values).length}</span>`).join('');
      const open = S.data.orders.filter((o) => o.customerId === c.id && isOpen(o));
      const owed = open.reduce((s, o) => s + o.balance, 0);
      return [
        [`<div class="person"><span class="avatar">${esc(initials(c.name))}</span><div><strong>${esc(c.name)}</strong><div class="sub">${esc(c.phone)}</div></div></div>`, 'lead'],
        [m ? `<div class="mchips">${m}</div>` : '<span class="muted">—</span>'],
        [String(open.length), 'num'], [owed > 0 ? `<span class="owed">${money(owed)}</span>` : money(0), 'num'], [icon('chevron'), 'chev'],
      ];
    }),
    (n) => `data-open-customer="${customers[n].id}"`,
  ) : empty(t('noResults'), 'search', true);
}

function renderPrices() {
  $('#prices-table').innerHTML = S.data.services.map((s) => `<div class="card price-card">
    <div class="top-row"><span class="kind ${s.kind === 'garment' ? 'bg-wine' : 'bg-blue'}">${esc(t(`kind_${s.kind}`))}</span><span class="amount">${money(s.price)}</span></div>
    <h3>${esc(serviceName(s))}</h3>
    <div class="names">${esc([s.name_en, s.name_te, s.name_hi, s.name_ta].filter((n) => n !== serviceName(s)).join(' · '))}</div>
  </div>`).join('');
}

function renderSettings() {
  const ai = S.data.features.localAi;
  $('#ai-status').textContent = t(ai ? 'statusOn' : 'statusOff');
  $('#ai-status').classList.toggle('on', ai);
}

const PAGE_SUB = {
  counter: () => longToday(),
  orders: () => t('ordersSub', { n: S.data.orders.length, open: S.data.orders.filter(ORDER_FILTERS.open).length }),
  customers: () => t('nCustomers', { n: S.data.customers.length }),
  prices: () => t('nServices', { n: S.data.services.length }),
  settings: () => '',
};
function renderHeader() {
  $('#page-title').textContent = t(S.tab);
  $('#page-sub').textContent = S.data ? PAGE_SUB[S.tab]() : '';
}

function showTab(tab) {
  S.tab = tab;
  $$('.tabs [data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x.dataset.tab === tab)));
  $$('.tab-panel').forEach((p) => { p.hidden = p.id !== `tab-${tab}`; });
  renderHeader();
  window.scrollTo({ top: 0 });
}

// ---------------------------------------------------------------- what can I say
// EXAMPLES come in the same order in every language: order, measurements, payment, stage, two questions.
const EXAMPLE_KINDS = ['new_order', 'measurement', 'payment', 'status', 'question', 'question'];
function renderExamples() {
  const groups = [];
  EXAMPLES[S.lang].forEach((ex, i) => {
    const kind = EXAMPLE_KINDS[i];
    const g = groups.find((x) => x.kind === kind) ?? (groups.push({ kind, list: [] }), groups.at(-1));
    g.list.push(ex);
  });
  $('#examples').innerHTML = groups.map(({ kind, list }) => {
    const [ic, bg] = INTENT_LOOK[kind];
    return `<div class="example-group"><div class="label"><span class="tile ${bg}">${icon(ic)}</span>${esc(t(kind === 'question' ? 'ask' : kind))}</div>
      <div class="chips">${list.map((ex) => `<button type="button" class="chip">${esc(ex)}</button>`).join('')}</div></div>`;
  }).join('');
}

// ---------------------------------------------------------------- an order, a customer
function sheetHead(title, sub) {
  return `<div class="sheet-head"><h2 id="sheet-title">${title}${sub ? `<div class="sub">${sub}</div>` : ''}</h2>
    <button type="button" class="x-btn" data-close aria-label="${esc(t('close'))}">${icon('x')}</button></div>`;
}

function contactButtons(c, message) {
  if (!c?.phone) return '';
  return `<div class="sheet-actions">
    <a class="btn small" href="tel:${esc(phone10(c.phone))}">${icon('phone')}${esc(t('call'))}</a>
    <a class="btn small wa" href="${waLink(c.phone, message)}" target="_blank" rel="noopener">${icon('chat')}WhatsApp</a>
  </div>`;
}

function orderSheet(o) {
  const c = customerById(o.customerId);
  const at = STAGES.indexOf(o.status);
  const message = o.status === 'ready' ? t('readyMsg', { name: o.customer, id: o.id }) : t('waGeneric', { name: o.customer, id: o.id });
  return `${sheetHead(`${esc(t('order'))} #${o.id} ${badge(o.status)}`, `<button type="button" class="link-btn" data-open-customer="${o.customerId}">${esc(o.customer)}</button> · ${esc(o.phone)}`)}
    <div class="sheet-section">
      <h3>${esc(t('stage'))}</h3>
      ${o.status === 'cancelled' ? `<p class="cancelled-note">${esc(t('cancelledNote'))}</p>` : ''}
      <div class="stepper">${STAGES.map((s, i) => `<button type="button" data-set-stage="${s}" class="${s === o.status ? 'current' : i < at ? 'done' : ''}"${s === o.status ? ' aria-current="step"' : ''}><span class="pip"></span>${esc(t(`st_${s}`))}</button>`).join('')}</div>
      ${contactButtons(c, message)}
    </div>
    <div class="sheet-section">
      <h3>${esc(t('items'))}</h3>
      <div class="lines">
        ${o.items.map((i) => `<div class="line"><span>${i.qty}× ${esc(serviceName(serviceById(i.serviceId)))}</span><span class="num">${money(i.qty * i.price)}</span></div>`).join('')}
        <div class="line sum"><span>${esc(t('total'))}</span><span class="num">${money(o.total)}</span></div>
        <div class="line"><span>${esc(t('paid'))}</span><span class="num">${money(o.paid)}</span></div>
        <div class="line big"><span>${esc(t('balance'))}</span><span class="num${o.balance > 0 ? ' owed' : ''}">${money(o.balance)}</span></div>
      </div>
      <div class="line"><span class="muted">${esc(t('due'))}</span><span>${esc(fmtDate(o.dueDate))}</span></div>
    </div>
    ${o.balance > 0 && isOpen(o) ? `<div class="sheet-section">
      <h3>${esc(t('recordPayment'))}</h3>
      <form class="pay-form" data-pay="${o.id}">
        <label class="field"><span>${esc(t('amount'))}</span><input name="amount" type="number" min="1" inputmode="numeric" value="${o.balance}"></label>
        <label class="field"><span>${esc(t('method'))}</span><select name="method">${['cash', 'upi', 'card'].map((m) => `<option value="${m}">${esc(t(`m_${m}`))}</option>`).join('')}</select></label>
        <button type="submit" class="btn primary">${icon('check')}${esc(t('save'))}</button>
      </form>
    </div>` : ''}
    ${o.spoken ? `<div class="sheet-section"><h3>${esc(t('takenByVoice'))}</h3><blockquote class="spoken">${esc(o.spoken)}</blockquote></div>` : ''}
    ${isOpen(o) ? `<div class="sheet-section"><button type="button" class="link-btn quiet danger" data-set-stage="cancelled">${icon('x')}<span class="label">${esc(t('cancelOrder'))}</span></button></div>` : ''}`;
}

function customerSheet(c) {
  const orders = S.data.orders.filter((o) => o.customerId === c.id);
  const owed = orders.filter(isOpen).reduce((s, o) => s + o.balance, 0);
  const measures = S.data.measurements.filter((m) => m.customerId === c.id);
  return `${sheetHead(`<span class="person"><span class="avatar lg">${esc(initials(c.name))}</span><span>${esc(c.name)}<div class="sub">${esc(c.phone)}</div></span></span>`)}
    <div class="sheet-section">
      <dl class="kv">
        <div><dt>${esc(t('openOrders'))}</dt><dd>${orders.filter(isOpen).length}</dd></div>
        <div><dt>${esc(t('balance'))}</dt><dd class="${owed > 0 ? 'owed' : ''}">${money(owed)}</dd></div>
      </dl>
      ${contactButtons(c, t('waHello', { name: c.name }))}
    </div>
    <div class="sheet-section">
      <h3>${esc(t('measured'))}</h3>
      ${measures.length ? measures.map((m) => `<div class="measure-card">
        <div class="line"><strong>${esc(serviceName(serviceByKey(m.garment)))}</strong><span class="meta">${esc(t('version'))} ${m.version} · ${esc(fmtDate(m.takenOn))} · ${esc(m.unit)}</span></div>
        <dl class="kv">${Object.entries(m.values).map(([k, v]) => `<div><dt>${esc(t(`f_${k}`))}</dt><dd>${v}</dd></div>`).join('')}</dl>
      </div>`).join('') : `<p class="muted">${esc(t('noMeasurements'))}</p>`}
    </div>
    <div class="sheet-section">
      <h3>${esc(t('orders'))}</h3>
      ${orders.length ? `<ul class="order-list">${orders.map(orderLi).join('')}</ul>` : `<p class="muted">${esc(t('noOrders'))}</p>`}
    </div>`;
}

function openSheet(kind, id) {
  const thing = kind === 'order' ? orderById(id) : customerById(id);
  if (!thing) return;
  S.sheet = { kind, id: Number(id) };
  $('#sheet-body').innerHTML = kind === 'order' ? orderSheet(thing) : customerSheet(thing);
  const dlg = $('#sheet');
  if (!dlg.open) dlg.showModal();
  $('#sheet-body').focus({ preventScroll: true });
}

// ---------------------------------------------------------------- the draft card
const fieldWrap = (label, control) => `<label class="field"><span>${esc(label)}</span>${control}</label>`;
const callout = (msg) => `<p class="callout warn">${icon('alert')}<span>${esc(msg)}</span></p>`;

function customerField() {
  const d = S.draft;
  const selected = d.customer?.id ?? (d.newCustomer ? 'new' : '');
  const first = new Set(d.candidates?.map((c) => c.id));
  const ordered = [...S.data.customers].sort((a, b) => (first.has(b.id) - first.has(a.id)) || a.name.localeCompare(b.name));
  const options = [
    `<option value="">${esc(t('pick'))}</option>`,
    d.intent === 'new_order' ? `<option value="new"${selected === 'new' ? ' selected' : ''}>+ ${esc(t('newCustomer'))}${d.heardName ? ` · ${esc(d.heardName)}` : ''}</option>` : '',
    ...ordered.map((c) => `<option value="${c.id}"${c.id === selected ? ' selected' : ''}>${first.has(c.id) ? '★ ' : ''}${esc(c.name)} · ${esc(c.phone)}</option>`),
  ].join('');
  return `
    ${d.candidates?.length && !d.customer ? callout(t('whichOne')) : ''}
    ${d.heardName && d.customer ? callout(t('checkName', { heard: d.heardName, name: d.customer.name })) : ''}
    ${fieldWrap(t('customer'), `<select data-k="customer" data-rerender>${options}</select>`)}
    ${selected === 'new' ? `<div class="grid-2">
      ${fieldWrap(t('name'), `<input data-k="newName" value="${esc(d.newCustomer?.name)}">`)}
      ${fieldWrap(t('phone'), `<input data-k="newPhone" inputmode="tel" value="${esc(d.newCustomer?.phone)}">`)}
    </div>` : ''}`;
}

function orderField(preferBalance) {
  const d = S.draft;
  const mine = S.data.orders.filter((o) => (d.customer && o.customerId === d.customer.id && isOpen(o)) || o.id === Number(d.orderId));
  const pick = d.orderId ?? (preferBalance ? mine.find((o) => o.balance > 0) : mine[0])?.id;
  return fieldWrap(t('order'), `<select data-k="orderId">
    <option value="">${esc(t('pick'))}</option>
    ${mine.map((o) => `<option value="${o.id}"${o.id === Number(pick) ? ' selected' : ''}>#${o.id} · ${esc(itemsText(o))} · ${esc(t('balance'))} ${money(o.balance)}</option>`).join('')}
  </select>`);
}

const select = (k, values, current, label) => `<select data-k="${k}">${values.map((v) => `<option value="${esc(v)}"${v === current ? ' selected' : ''}>${esc(label(v))}</option>`).join('')}</select>`;

function itemsField() {
  const rows = (S.draft.items ?? []).map((it, i) => {
    const s = serviceById(it.serviceId);
    return `<tr data-row="${i}">
      <td>${select('serviceId', S.data.services.map((x) => String(x.id)), String(it.serviceId), (id) => `${serviceName(serviceById(id))} · ${money(serviceById(id).price)}`)}</td>
      <td class="qty-cell"><input data-k="qty" type="number" min="1" max="100" value="${esc(it.qty)}" class="qty" aria-label="${esc(t('qty'))}"></td>
      <td class="num">${money((s?.price ?? 0) * it.qty)}</td>
      <td><button type="button" class="x-btn" data-action="remove-item" data-i="${i}" aria-label="${esc(t('remove'))}">${icon('x')}</button></td>
    </tr>`;
  }).join('');
  const total = (S.draft.items ?? []).reduce((sum, it) => sum + (serviceById(it.serviceId)?.price ?? 0) * it.qty, 0);
  return `<div class="field"><span>${esc(t('items'))}</span>
    <table class="items"><tbody>${rows}</tbody>
      <tfoot><tr><td colspan="2"><button type="button" class="link-btn" data-action="add-item">${icon('plus')}${esc(t('addItem'))}</button></td><td class="num total">${money(total)}</td><td></td></tr></tfoot>
    </table></div>`;
}

function bodyFor(d) {
  if (d.intent === 'new_order') {
    return `${customerField()}${itemsField()}
      <div class="grid-2">
        ${fieldWrap(dueLabel(d.dueDate), `<input data-k="dueDate" type="date" value="${esc(d.dueDate)}">`)}
        ${fieldWrap(t('advance'), `<input data-k="advance" type="number" min="0" inputmode="numeric" value="${esc(d.advance)}">`)}
      </div>`;
  }
  if (d.intent === 'measurement') {
    const garments = S.data.services.filter((s) => s.kind === 'garment');
    return `${customerField()}
      <div class="grid-2">
        ${fieldWrap(t('garment'), select('garment', garments.map((g) => g.key), d.garment ?? garments[0].key, (k) => serviceName(serviceByKey(k))))}
        ${fieldWrap(t('unit'), select('unit', ['in', 'cm'], d.unit ?? 'in', (u) => t(`unit_${u}`)))}
      </div>
      <div class="measure-grid">${MEASURE_FIELDS.map((f) => fieldWrap(t(`f_${f}`),
        `<input data-k="m_${f}" type="number" step="0.25" min="0" inputmode="decimal" value="${esc(d.values?.[f])}">`)).join('')}</div>`;
  }
  if (d.intent === 'payment') {
    return `${d.orderId ? '' : customerField()}${orderField(true)}
      <div class="grid-2">
        ${fieldWrap(t('amount'), `<input data-k="amount" type="number" min="1" inputmode="numeric" value="${esc(d.amount)}">`)}
        ${fieldWrap(t('method'), select('method', ['cash', 'upi', 'card'], d.method ?? 'cash', (m) => t(`m_${m}`)))}
      </div>`;
  }
  if (d.intent === 'status') {
    return `${d.orderId ? '' : customerField()}${orderField(false)}
      ${fieldWrap(t('stage'), select('status', ['received', 'cutting', 'stitching', 'ready', 'delivered', 'cancelled'], d.status, (s) => t(`st_${s}`)))}`;
  }
  if (d.intent === 'question') {
    const orders = S.data.orders.filter((o) => d.answer?.orderIds?.includes(o.id));
    return `<p class="answer">${esc(replyText(d.answer))}</p>${orders.length ? `<ul class="order-list answer-list">${orders.map(orderLi).join('')}</ul>` : ''}`;
  }
  return `<p class="answer">${esc(t('rUnknown'))}</p>
    <div class="retry">
      <button type="button" class="btn primary" data-action="listen">${icon('mic')}${esc(t('tryAgain'))}</button>
      <button type="button" class="link-btn" data-action="examples">${icon('help')}${esc(t('whatCanISay'))}</button>
    </div>`;
}

// A date box shows 12/04/2026, which reads two ways; the label says the day in words.
const dueLabel = (iso) => (iso ? `${t('due')} · ${fmtDate(iso)}` : t('due'));

function renderDraft() {
  const d = S.draft;
  const el = $('#draft');
  $('#console').classList.toggle('compact', Boolean(d));
  if (!d) { el.hidden = true; el.innerHTML = ''; return; }
  const canSave = SAVABLE.includes(d.intent);
  const [ic, bg] = INTENT_LOOK[d.intent] ?? INTENT_LOOK.unknown;
  el.innerHTML = `
    <div class="draft-head">
      <span class="intent-tile ${bg}">${icon(ic)}</span>
      <div class="titles"><h2>${esc(t(d.intent))}</h2><p class="heard">${esc(t('heard'))}: <q>${esc(d.text)}</q></p></div>
      ${d.via === 'local-ai' ? `<span class="pill">${esc(t('viaAi'))}</span>` : ''}
    </div>
    <form id="draft-form">
      <div class="draft-body">${bodyFor(d)}</div>
      <div class="draft-foot">
        ${canSave ? `<p class="hint"><button type="button" class="icon-btn${S.listening ? ' listening' : ''}" data-action="listen" aria-label="${esc(t('speakNow'))}">${icon('mic')}</button><span>${esc(t('sayToSave'))}</span></p>` : ''}
        <div class="actions">
          <button type="button" class="btn" data-action="close">${esc(canSave ? t('cancel') : t('close'))}</button>
          ${canSave ? `<button type="submit" class="btn primary">${icon('check')}${esc(t('save'))}</button>` : ''}
        </div>
      </div>
    </form>`;
  el.hidden = false;
}

// Copy what is on screen back into the draft, so edits survive a re-render and reach the server.
function readDraft() {
  const d = S.draft;
  const val = (k, root = $('#draft')) => $(`[data-k="${k}"]`, root)?.value;
  const cust = val('customer');
  if (cust !== undefined) {
    if (cust === 'new') { d.customer = null; d.newCustomer = { name: val('newName') ?? d.newCustomer?.name ?? d.heardName ?? '', phone: val('newPhone') ?? '' }; }
    else if (cust) { const c = customerById(cust); d.customer = c ? { id: c.id, name: c.name, phone: c.phone } : null; d.newCustomer = null; }
    else { d.customer = null; d.newCustomer = null; }
  }
  if (d.intent === 'new_order') {
    d.items = $$('#draft tr[data-row]').map((row) => ({ serviceId: Number(val('serviceId', row)), qty: Number(val('qty', row)) || 1 }));
    d.dueDate = val('dueDate') || null;
    d.advance = val('advance') ? Number(val('advance')) : null;
  }
  if (d.intent === 'measurement') {
    d.garment = val('garment');
    d.unit = val('unit');
    d.values = Object.fromEntries(MEASURE_FIELDS.map((f) => [f, val(`m_${f}`)]).filter(([, v]) => v !== '' && v !== undefined).map(([f, v]) => [f, Number(v)]));
  }
  if (d.intent === 'payment') { d.amount = Number(val('amount')) || null; d.method = val('method'); }
  if (d.intent === 'status') d.status = val('status');
  if (val('orderId') !== undefined) d.orderId = val('orderId') ? Number(val('orderId')) : null;
}

// The server names what is missing; these are the boxes on the card that hold it.
const FIELD_CONTROLS = {
  customer: ['newName', 'customer'], items: ['serviceId', 'qty'], order: ['orderId'], amount: ['amount'],
  garment: ['garment'], values: MEASURE_FIELDS.map((f) => `m_${f}`), status: ['status'], due: ['dueDate'], advance: ['advance'],
};
const PROBLEM_FIELDS = { overpaid: ['amount', 'advance'], order_closed: ['order', 'status'] };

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
    const { reply, ...data } = await api('/api/commit', { draft: S.draft, today: todayISO() });
    S.data = data;
    const text = replyText(reply);
    speak(text);
    renderAfterSave(reply, text);
    renderData();
    announce(text);
    $('#draft .saved [data-action="close"]')?.focus({ preventScroll: spoken });
  } catch (e) {
    const msg = problemText(e);
    toast(msg);
    speak(msg);
    markProblems(e);
  } finally {
    S.saving = false;
    if (btn?.isConnected) btn.disabled = false;
  }
}

function renderAfterSave(reply, text) {
  S.draft = null;
  const el = $('#draft');
  const p = reply.params ?? {};
  const wa = reply.key === 'rStatus' && p.status === 'ready' && p.phone ? waLink(p.phone, t('readyMsg', { name: p.name, id: p.id })) : null;
  el.innerHTML = `<div class="saved">
    <span class="seal">${icon('check')}</span>
    <p class="answer">${esc(text)}</p>
    <div class="actions">
      ${wa ? `<a class="btn wa" href="${wa}" target="_blank" rel="noopener">${icon('chat')}${esc(t('sendWhatsApp'))}</a>` : ''}
      ${p.id ? `<button type="button" class="btn" data-open-order="${Number(p.id)}">${icon('orders')}${esc(t('openOrder', { id: p.id }))}</button>` : ''}
      <button type="button" class="btn primary" data-action="close">${icon('mic')}${esc(t('newEntry'))}</button>
    </div>
    ${reply.key === 'rOrder' && p.id ? `<button type="button" class="link-btn quiet" data-action="undo" data-id="${Number(p.id)}">${icon('reset')}${esc(t('undo'))}</button>` : ''}
  </div>`;
  el.hidden = false;
  el.removeAttribute('aria-busy');
  $('#console').classList.add('compact');
}

// While a sentence is being understood: the typing box waits, and the card shows that work is going on.
function setBusy(on) {
  S.busy = on;
  $$('#type-form input, #type-form button').forEach((c) => { c.disabled = on; });
  const el = $('#draft');
  if (!on) { el.removeAttribute('aria-busy'); return; }
  el.setAttribute('aria-busy', 'true');
  el.innerHTML = `<div class="loading"><span class="spinner"></span><span>${esc(t('micWorking'))}</span></div>
    <div class="skeleton"><span></span><span></span><span class="short"></span></div>`;
  el.hidden = false;
}

function showDraft() {
  const r = $('#draft').getBoundingClientRect();
  if (r.top < 70 || r.top > window.innerHeight * 0.5) $('#draft').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function closeDraft() {
  const hadFocus = $('#draft').contains(document.activeElement);
  S.draft = null;
  renderDraft();
  if (hadFocus) $('#mic').focus({ preventScroll: true });
  $('#type-input').value = '';
  $('#transcript').textContent = '';
}

// spoken: the sentence came from the mic, so problems are said out loud too.
// typed: it came from the typing box, so the cursor goes on to Save.
async function understand(text, { spoken = false, typed = false } = {}) {
  if (S.busy || S.saving) return; // the card is being replaced or saved: a "save" now would read the wrong card
  const command = S.draft && SAVABLE.includes(S.draft.intent) ? voiceCommand(text) : null;
  if (command === 'save') { $('#type-input').value = ''; return save({ spoken }); }
  if (command === 'cancel') { closeDraft(); return; }
  $('#transcript').textContent = text;
  setConsole('working');
  $('#mic-label').textContent = t('micWorking');
  if (S.draft) readDraft(); // keep edits made on the card, in case this sentence is not understood
  setBusy(true);
  let draft = null;
  try {
    ({ draft } = await api('/api/parse', { text, lang: S.lang, today: todayISO() }));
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
  S.draft = draft;
  $('#type-input').value = '';
  renderDraft();
  showDraft();
  let said = '';
  if (draft.intent === 'question') said = replyText(draft.answer);
  else if (draft.intent === 'unknown') said = t('rUnknown');
  else if (draft.candidates?.length && !draft.customer) said = t('whichOne');
  speak(said);
  announce([`${t(draft.intent)}.`, `${t('heard')}: ${text}.`, said].filter(Boolean).join(' '));
  if (typed) ($('#draft button[type=submit]') ?? $('#type-input')).focus({ preventScroll: true });
}

// ---------------------------------------------------------------- listening
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const setConsole = (state) => { $('#console').dataset.state = state; };

function setListening(on) {
  S.listening = on;
  setConsole(on ? 'listening' : 'idle');
  $('#mic').setAttribute('aria-pressed', String(on));
  $$('[data-action="listen"]').forEach((b) => b.classList.toggle('listening', on));
  $('#mic-label').textContent = t(on ? 'micListening' : 'micIdle');
}

function listenInBrowser() {
  if (!Recognition) { toast(t('noSpeech'), 7000); $('#type-input').focus(); return; }
  const rec = new Recognition();
  rec.lang = LANGS[S.lang].speech;
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  let finalText = '';
  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
      else interim += e.results[i][0].transcript;
    }
    $('#transcript').textContent = finalText + interim;
  };
  rec.onerror = (e) => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast(t('micBlocked'), 7000);
    else if (!['no-speech', 'aborted'].includes(e.error)) toast(t('speechFailed'), 7000);
  };
  rec.onend = () => {
    setListening(false);
    const text = finalText.trim() || $('#transcript').textContent.trim();
    if (text) understand(text, { spoken: true });
  };
  $('#transcript').textContent = '';
  S.rec = rec;
  rec.start();
  setListening(true);
}

// Engines that record here and send the audio to the server: local Whisper, or Sarvam (cloud).
const RECORDED = {
  local: { ready: () => S.data.features.localSpeech, notSet: 'localNotSet', query: '' },
  sarvam: { ready: () => S.data.features.sarvam, notSet: 'sarvamNotSet', query: '&engine=sarvam' },
};
const MAX_RECORDING_MS = 28000; // Sarvam refuses audio longer than 30 s

async function listenRecorded(engine) {
  if (!engine.ready()) {
    toast(t(engine.notSet), 7000);
    setMode('browser');
    return listenInBrowser();
  }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { toast(t('micBlocked'), 7000); return; }
  const chunks = [];
  const rec = new MediaRecorder(stream);
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const limit = setTimeout(() => { if (rec.state === 'recording') rec.stop(); }, MAX_RECORDING_MS);
  rec.onstop = async () => {
    clearTimeout(limit);
    stream.getTracks().forEach((tr) => tr.stop());
    setListening(false);
    setConsole('working');
    $('#mic-label').textContent = t('micWorking');
    const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
    try {
      // The server takes only audio/*; a recorder that names no type still records WebM.
      const res = await reach(`/api/transcribe?lang=${S.lang}${engine.query}`, { method: 'POST', headers: { 'content-type': blob.type || 'audio/webm' }, body: blob });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw Object.assign(new Error(body.error || String(res.status)), { body, status: res.status });
      if (body.text) await understand(body.text, { spoken: true });
    } catch (e) {
      const msg = e.status === 502 && !ERR_ALIAS[e.body?.error] ? t('speechFailed') : problemText(e);
      toast(msg, 7000);
      speak(msg);
    } finally {
      setConsole('idle');
      $('#mic-label').textContent = t('micIdle');
    }
  };
  $('#transcript').textContent = '';
  S.rec = rec;
  rec.start();
  setListening(true);
}

function toggleMic() {
  if (S.listening) { S.rec?.stop(); return; }
  window.speechSynthesis?.cancel();
  if (RECORDED[S.mode]) listenRecorded(RECORDED[S.mode]);
  else listenInBrowser();
}

function setMode(mode) {
  S.mode = mode;
  remember('mode', mode);
  $('#speech-mode').value = mode;
}

// ---------------------------------------------------------------- page
function applyText() {
  document.documentElement.lang = S.lang;
  $$('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); });
  $$('[data-t-placeholder]').forEach((el) => { el.placeholder = t(el.dataset.tPlaceholder); });
  $('#mic').setAttribute('aria-label', t('micIdle'));
  renderExamples();
}

function renderData() {
  renderToday(); renderOrders(); renderCustomers(); renderSettings(); renderHeader();
}

function renderAll() {
  applyText();
  renderData(); renderPrices();
  if (S.draft) renderDraft();
  if (S.sheet && $('#sheet').open) openSheet(S.sheet.kind, S.sheet.id);
}

function wire() {
  hydrateIcons();
  $('#lang').innerHTML = Object.entries(LANGS).map(([k, v]) => `<option value="${k}"${k === S.lang ? ' selected' : ''}>${v.label}</option>`).join('');
  $('#lang').addEventListener('change', (e) => { if (S.draft) readDraft(); S.lang = e.target.value; remember('lang', S.lang); renderAll(); });
  $('#speech-mode').value = S.mode;
  $('#speech-mode').addEventListener('change', (e) => {
    setMode(e.target.value);
    const engine = RECORDED[S.mode];
    if (engine && !engine.ready()) { toast(t(engine.notSet), 7000); setMode('browser'); }
  });
  $('#mic').addEventListener('click', toggleMic);
  $('#type-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('#type-input').value.trim();
    if (text) understand(text, { typed: true });
  });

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
  $$('dialog').forEach((dlg) => dlg.addEventListener('click', (e) => {
    const r = dlg.getBoundingClientRect();
    const outside = e.target === dlg && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
    if (outside || e.target.closest('[data-close]')) dlg.close();
  }));
  $('#sheet').addEventListener('close', () => { S.sheet = null; });

  // An order or a customer opens from any list on the page
  document.addEventListener('click', (e) => {
    const o = e.target.closest('[data-open-order]');
    const c = e.target.closest('[data-open-customer]');
    if (o) openSheet('order', o.dataset.openOrder);
    else if (c) openSheet('customer', c.dataset.openCustomer);
  });
  document.addEventListener('keydown', (e) => {
    const row = e.target.closest?.('tr[data-open-order], tr[data-open-customer]');
    if (row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); row.click(); }
    // Escape in a box only leaves the box (a date picker, a select); it does not throw the card away.
    if (e.key === 'Escape' && S.draft && !$('dialog[open]') && !e.target.matches?.('input, select, textarea')) closeDraft();
  });
  $('#sheet').addEventListener('click', (e) => {
    const stage = e.target.closest('[data-set-stage]');
    if (!stage || S.sheet?.kind !== 'order') return;
    const status = stage.dataset.setStage;
    if (status === 'cancelled' && !confirmed(stage, $('.label', stage), 'cancelConfirm', 'cancelOrder')) return;
    // A tap on the panel is deliberate, so it may also reopen a delivered or cancelled order.
    commitTap({ intent: 'status', orderId: S.sheet.id, status, reopen: true }, stage);
  });
  $('#sheet').addEventListener('submit', (e) => {
    const form = e.target.closest('[data-pay]');
    if (!form) return;
    e.preventDefault();
    commitTap({ intent: 'payment', orderId: Number(form.dataset.pay), amount: Number(form.amount.value), method: form.method.value }, $('[type=submit]', form));
  });

  $$('.tabs [data-tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
  $('#order-filter').addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (b) { S.orderFilter = b.dataset.filter; renderOrders(); }
  });
  $('#order-search').addEventListener('input', (e) => { S.orderQuery = e.target.value; renderOrders(); });
  $('#customer-search').addEventListener('input', (e) => { S.customerQuery = e.target.value; renderCustomers(); });

  const draft = $('#draft');
  draft.addEventListener('submit', (e) => { e.preventDefault(); save(); });
  draft.addEventListener('input', (e) => e.target.removeAttribute?.('aria-invalid'));
  draft.addEventListener('change', (e) => {
    if (!S.draft) return;
    e.target.removeAttribute('aria-invalid');
    readDraft();
    if (e.target.matches('[data-rerender], [data-k="serviceId"], [data-k="qty"]')) renderDraft();
    else if (e.target.matches('[data-k="dueDate"]')) $('span', e.target.closest('.field')).textContent = dueLabel(S.draft.dueDate);
  });
  draft.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    const action = btn?.dataset.action;
    if (!action) return;
    if (action === 'listen') { toggleMic(); return; }
    if (action === 'examples') { examples.showModal(); return; }
    if (action === 'close') { closeDraft(); return; }
    // Undo a new order just saved by mistake: it is removed with its advance, as if never taken.
    if (action === 'undo') {
      if (await commitTap({ intent: 'undo_order', orderId: Number(btn.dataset.id) }, btn)) closeDraft();
      return;
    }
    if (!S.draft) return;
    readDraft();
    if (action === 'add-item') S.draft.items.push({ serviceId: S.data.services[0].id, qty: 1 });
    if (action === 'remove-item') S.draft.items.splice(Number(e.target.closest('[data-i]').dataset.i), 1);
    renderDraft();
  });

  // Reset asks once more before wiping: the first tap arms it, a second within a few seconds resets.
  $('#reset').addEventListener('click', async () => {
    const btn = $('#reset');
    if (!confirmed(btn, $('#reset-label'), 'resetConfirm', 'reset')) return;
    try { S.data = await api('/api/reset', {}); } catch (e) { toast(problemText(e)); return; }
    S.draft = null;
    renderAll();
    renderDraft();
    toast(t('resetDone'));
  });

  // The bottom tab bar on a phone grows when a label takes two lines; Save sits just above it.
  if (window.ResizeObserver) {
    new ResizeObserver(() => {
      document.documentElement.style.setProperty('--tabbar-h', `${Math.ceil($('.side').getBoundingClientRect().height)}px`);
    }).observe($('.side'));
  }
}

// A link can open the counter in a language with a sentence already said:
// /?lang=hi&say=फातिमा ने 500 यूपीआई से दिए  (handy for demos and for trying it without a mic)
const query = new URLSearchParams(location.search);
if (LANGS[query.get('lang')]) S.lang = query.get('lang');

wire();
try {
  S.data = await api('/api/state');
} catch (e) {
  applyText();
  toast(problemText(e), 600000);
  throw e;
}
if (RECORDED[S.mode] && !RECORDED[S.mode].ready()) setMode('browser');
renderAll();
if (query.get('say')) understand(query.get('say').slice(0, 500));
