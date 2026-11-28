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
  tab: 'home',
  theme: ['light', 'dark'].includes(remember('theme')) ? remember('theme') : 'auto',
  orderFilter: 'all',
  orderQuery: '',
  customerFilter: 'all',
  customerQuery: '',
  sheet: null, // { kind: 'order' | 'customer' | 'payments', id, owed? }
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
  ? new Intl.DateTimeFormat(LANGS[S.lang].locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`))
  : '—');
const longToday = () => new Intl.DateTimeFormat(LANGS[S.lang].locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
const serviceName = (s) => (s ? s[`name_${S.lang}`] || s.name_en : '');
const serviceById = (id) => S.data.services.find((s) => s.id === Number(id));
const serviceByKey = (key) => S.data.services.find((s) => s.key === key);
const customerById = (id) => S.data.customers.find((c) => c.id === Number(id));
const orderById = (id) => S.data.orders.find((o) => o.id === Number(id));
const isOpen = (o) => !['delivered', 'cancelled'].includes(o.status);
// Money still to come in: an order handed over unpaid still owes it.
const owes = (o) => o.status !== 'cancelled' && o.balance > 0;
const isLate = (o) => isOpen(o) && o.status !== 'ready' && o.dueDate && o.dueDate < todayISO();
const owedBy = (customerId) => S.data.orders.filter((o) => o.customerId === customerId && owes(o)).reduce((s, o) => s + o.balance, 0);
const phone10 = (p) => String(p ?? '').replace(/\D/g, '').slice(-10);
const fmtPhone = (p) => { const d = phone10(p); return d.length === 10 ? `${d.slice(0, 5)} ${d.slice(5)}` : String(p ?? ''); };
const waLink = (p, text) => `https://wa.me/91${encodeURIComponent(phone10(p))}?text=${encodeURIComponent(text)}`;
const todaysPayments = () => (S.data.payments ?? []).filter((p) => p.paidOn === todayISO());
const MEASURE_FIELDS = ['chest', 'waist', 'length', 'shoulder', 'sleeve', 'neck', 'hip'];
const STAGES = ['received', 'cutting', 'stitching', 'ready', 'delivered'];
const SAVABLE = ['new_order', 'edit_order', 'measurement', 'payment', 'status'];
const HAS_ITEMS = ['new_order', 'edit_order'];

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
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  'theme-auto': '<circle cx="12" cy="12" r="9"/><path d="M12 3v18a9 9 0 0 0 0-18Z" fill="currentColor"/>',
  pencil: '<path d="M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/>',
};
const icon = (name, cls = '') => `<span class="ico ${cls}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] ?? ''}</svg></span>`;
const hydrateIcons = (root = document) => $$('[data-icon]', root).forEach((el) => {
  el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[el.dataset.icon] ?? ''}</svg>`;
});

const INTENT_ICON = { new_order: 'bag', edit_order: 'pencil', measurement: 'ruler', payment: 'wallet', status: 'refresh', question: 'speaker', unknown: 'help' };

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

// The toast lives in the top layer (a popover), inside the open dialog when there is one,
// so it shows above an open panel and its Undo button can still be tapped.
function toast(msg, opts = {}) {
  const { ms = 4000, action } = typeof opts === 'number' ? { ms: opts } : opts;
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
  toast.timer = setTimeout(hideToast, ms);
}
function hideToast() {
  const el = $('#toast');
  clearTimeout(toast.timer);
  try { if (el.matches(':popover-open')) el.hidePopover(); } catch { /* no popover support */ }
  el.hidden = true;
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
      status: b.status ? stageWord(b.status) : '',
      balance: b.balance === undefined ? '' : num(b.balance),
      paid: b.paid === undefined ? '' : num(b.paid),
    });
  }
  return t('tryAgainLater');
}

// Stops anything being said: the screen moved on, so the words would be about something else.
const hush = () => { try { window.speechSynthesis?.cancel(); } catch { /* no speech here */ } };

function speak(text) {
  hush();
  if (!('speechSynthesis' in window) || !text) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = LANGS[S.lang].speech;
  const voice = speechSynthesis.getVoices().find((v) => v.lang.replace('_', '-').toLowerCase().startsWith(S.lang));
  if (voice) u.voice = voice;
  speechSynthesis.speak(u);
}

// A stage named inside a sentence: "Order 2 is now delivered". Only English has capitals to drop.
const stageWord = (s) => (S.lang === 'en' ? t(`st_${s}`).toLowerCase() : t(`st_${s}`));

// A reply key from the server, put into words in the current language.
function replyText({ key, params = {} }) {
  const p = { ...params };
  if (p.date) p.date = fmtDate(p.date);
  if (p.status) p.status = stageWord(p.status);
  for (const k of ['amount', 'balance', 'price', 'paid']) if (typeof p[k] === 'number') p[k] = num(p[k]);
  if (key === 'rOrder' && params.date) key = 'rOrderDue';
  if (['rDue', 'rReady', 'rOwers'].includes(key) && Number(params.n) === 1) key = `${key}1`;
  if (key === 'rPrice' && params.key) p.name = serviceName(serviceByKey(params.key)) || p.name;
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
    const { reply, ...data } = await api('/api/commit', { draft, today: todayISO() });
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
const itemsText = (o) => o.items.map((i) => `${i.qty}× ${serviceName(serviceById(i.serviceId))}`).join(', ');
// Work in hand carries no colour, only how far along it is; colour is kept for ready, owed and late.
const PIPS = { received: 1, cutting: 2, stitching: 3 };
const badge = (status) => `<span class="badge st-${esc(status)}">${PIPS[status]
  ? `<span class="pips" aria-hidden="true">${[1, 2, 3].map((i) => `<i${i <= PIPS[status] ? ' class="on"' : ''}></i>`).join('')}</span>` : ''}${esc(t(`st_${status}`))}</span>`;
const empty = (msg, ic = 'inbox', big = false) => `<div class="empty${big ? ' big' : ''}">${icon(ic)}<span>${esc(msg)}</span></div>`;
const dateText = (o) => (o.dueDate ? `<span class="${isLate(o) ? 'late' : ''}">${esc(t('readyOnDate', { date: fmtDate(o.dueDate) }))}${isLate(o) ? ` <span class="late-tag">${esc(t('late'))}</span>` : ''}</span>` : '<span></span>');

function orderLi(o) {
  return `<li><button type="button" class="row-btn" data-open-order="${o.id}">
    <span class="row-main"><span class="oid">#${o.id}</span><span class="who">${esc(o.customer)}</span>${badge(o.status)}</span>
    <span class="row-sub">${esc(itemsText(o))}</span>
    <span class="row-meta">${dateText(o)}${owes(o) ? `<span class="owed">${esc(t('dueAmount', { amount: num(o.balance) }))}</span>` : ''}</span>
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
};
// Today's money, counted here from today's payments, so it is "today" by this phone's clock.
const moneyToday = () => todaysPayments().reduce((s, p) => s + p.amount, 0);

function renderToday() {
  const groups = { late: 'late', 'due-today': 'dueToday', tomorrow: 'tomorrow', ready: 'ready' };
  const lists = Object.fromEntries(Object.entries(groups).map(([id, f]) => [id, S.data.orders.filter(DAY_FILTERS[f])]));
  for (const [id, list] of Object.entries(lists)) $(`#${id}`).innerHTML = listOrEmpty(list);
  $('#count-late').textContent = lists.late.length || '';
  $('#count-due').textContent = lists['due-today'].length || '';
  $('#count-tomorrow').textContent = lists.tomorrow.length || '';
  $('#count-ready').textContent = lists.ready.length || '';
  // Late and tomorrow show only when there is something in them
  $('#sec-late').hidden = !lists.late.length;
  $('#sec-tomorrow').hidden = !lists.tomorrow.length;
  $('#money-today').textContent = t('moneyToday', { amount: num(moneyToday()) });
  $('#count-orders').textContent = S.data.orders.filter(isOpen).length || '';
}

// Home: one way in to the counter, today's money, the day's work in four counts, who owes, and what just happened.
function renderHome() {
  $('#home-money').textContent = t('moneyCollected', { amount: num(moneyToday()) });
  const tiles = [['late', 'late'], ['dueToday', 'dueToday'], ['ready', 'readyCollect'], ['tomorrow', 'tomorrow']];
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
    <tbody>${rows.map((r, n) => `<tr ${attr(n)} tabindex="0">${r.map(([c, cls = ''], i) => `<td class="${cls}" data-label="${esc(head[i][0])}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

const ORDER_FILTERS = {
  all: () => true, open: isOpen, ready: (o) => o.status === 'ready',
  delivered: (o) => o.status === 'delivered', cancelled: (o) => o.status === 'cancelled',
  late: DAY_FILTERS.late, dueToday: DAY_FILTERS.dueToday, tomorrow: DAY_FILTERS.tomorrow,
};
// Filters reached from Home rather than the row of buttons; shown as a chip that clears them.
const CHIP_FILTERS = { late: 'late', dueToday: 'dueToday', tomorrow: 'tomorrow' };
const dueCell = (amount) => (amount > 0 ? `<span class="owed">${money(amount)}</span>` : `<span class="muted">${money(0)}</span>`);

function renderOrders() {
  const q = S.orderQuery.trim().toLowerCase();
  const orders = S.data.orders.filter(ORDER_FILTERS[S.orderFilter]).filter((o) => !q
    || o.customer.toLowerCase().includes(q) || o.phone.includes(q) || String(o.id) === q.replace(/^#/, ''));
  $$('#order-filter [data-filter]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filter === S.orderFilter)));
  const chip = $('#order-chip');
  chip.hidden = !CHIP_FILTERS[S.orderFilter];
  chip.innerHTML = CHIP_FILTERS[S.orderFilter] ? `${esc(t(CHIP_FILTERS[S.orderFilter]))}${icon('x')}` : '';
  chip.setAttribute('aria-label', t('showAll'));
  $('#orders-table').innerHTML = orders.length ? table(
    [[t('order'), 'lead'], [t('items'), 'items-col'], [t('readyOn'), 'date'], [t('stage'), 'stage'], [t('total'), 'num total-col'], [t('due'), 'num due']],
    orders.map((o) => [
      [`<span class="oid">#${o.id}</span> <strong>${esc(o.customer)}</strong>`, 'lead'],
      [esc(itemsText(o)), 'items-col'],
      [`<span class="${isLate(o) ? 'late' : ''}">${esc(fmtDate(o.dueDate))}</span>${isLate(o) ? ` <span class="late-tag">${esc(t('late'))}</span>` : ''}`, 'date'],
      [badge(o.status), 'stage'],
      [money(o.total), 'num total-col'], [dueCell(owes(o) ? o.balance : 0), 'num due'],
    ]),
    (n) => `data-open-order="${orders[n].id}"`,
  ) : empty(t('noResults'), 'search', true);
}

function renderCustomers() {
  const q = S.customerQuery.trim().toLowerCase();
  const withOwed = S.data.customers.map((c) => ({ ...c, owed: owedBy(c.id) }));
  let customers = withOwed.filter((c) => !q || c.name.toLowerCase().includes(q) || c.phone.includes(q));
  if (S.customerFilter === 'owes') customers = customers.filter((c) => c.owed > 0).sort((a, b) => b.owed - a.owed);
  $$('#customer-filter [data-filter]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filter === S.customerFilter)));
  const totalOwed = withOwed.reduce((s, c) => s + c.owed, 0);
  $('#owed-total').textContent = S.customerFilter === 'owes' ? t('owedTotal', { amount: num(totalOwed) }) : '';
  $('#customers-table').innerHTML = customers.length ? table(
    [[t('name'), 'lead'], [t('measured'), 'meas'], [t('openOrders'), 'num'], [t('due'), 'num due']],
    customers.map((c) => {
      const m = S.data.measurements.filter((x) => x.customerId === c.id)
        .map((x) => `<span class="mchip">${esc(serviceName(serviceByKey(x.garment)))}</span>`).join('');
      const open = S.data.orders.filter((o) => o.customerId === c.id && isOpen(o));
      return [
        [`<strong>${esc(c.name)}</strong><div class="sub">${esc(fmtPhone(c.phone))}</div>`, 'lead'],
        [m ? `<div class="mchips">${m}</div>` : '<span class="muted none">—</span>', 'meas'],
        [String(open.length), 'num'], [dueCell(c.owed), 'num due'],
      ];
    }),
    (n) => `data-open-customer="${customers[n].id}"`,
  ) : empty(t('noResults'), 'search', true);
}

// The rate list: two groups, a name and its price. Tapping a price lets it be changed.
function renderPrices() {
  $('#prices-table').innerHTML = ['garment', 'addon'].map((kind) => `<section class="rate-group">
    <h2>${esc(t(`kind_${kind}`))}</h2>
    <ul>${S.data.services.filter((s) => s.kind === kind).map((s) => `<li class="rate">
      <span class="rate-name">${esc(serviceName(s))}</span>
      <button type="button" class="rate-price" data-price-of="${s.id}" aria-label="${esc(t('priceOf', { name: serviceName(s) }))}">${money(s.price)}${icon('pencil')}</button>
    </li>`).join('')}</ul>
  </section>`).join('');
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

// The title says the tab, except on Home, which greets with the date under it.
function renderHeader() {
  const counter = S.tab === 'counter';
  $('#page-title').textContent = S.tab === 'home' ? greeting() : t(S.tab);
  $('#page-sub').textContent = S.tab === 'home' || counter ? longToday()
    : S.data && S.tab === 'orders' ? t('ordersSub', { open: S.data.orders.filter(isOpen).length }) : '';
  $('#money-today').hidden = !counter || !S.data;
  // On the counter the mic's own language button is the one to use
  $('#lang-wrap').hidden = counter;
}

// Each tab has its own address (#orders), so Back and Forward move between tabs and a refresh stays put.
const TABS = ['home', 'counter', 'orders', 'customers', 'prices', 'settings'];
const tabFromHash = () => (TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : null);

function showTab(tab, { history: how = 'push' } = {}) {
  if (!TABS.includes(tab)) tab = 'home';
  const changed = S.tab !== tab;
  S.tab = tab;
  hideToast();
  if (changed) hush();
  $('#lang-menu').hidden = true;
  $$('.tabs [data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x.dataset.tab === tab)));
  $$('.tab-panel').forEach((p) => { p.hidden = p.id !== `tab-${tab}`; });
  if (how !== 'none' && location.hash !== `#${tab}`) history[how === 'replace' ? 'replaceState' : 'pushState'](null, '', `#${tab}`);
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
  const at = STAGES.indexOf(o.status);
  const message = o.status === 'ready' ? t('readyMsg', { name: o.customer, id: o.id }) : t('waGeneric', { name: o.customer, id: o.id });
  return `${sheetHead(`${esc(t('order'))} #${o.id} ${badge(o.status)}`,
    `<button type="button" class="link-btn" data-open-customer="${o.customerId}">${esc(o.customer)}</button><span>${esc(fmtPhone(o.phone))}</span>`,
    contactButtons(c, message))}
    <div class="sheet-section">
      <h3>${esc(t('stage'))}</h3>
      ${o.status === 'cancelled' ? `<p class="cancelled-note">${esc(t('cancelledNote'))}</p>` : ''}
      <div class="stepper">${STAGES.map((s, i) => `<button type="button" data-set-stage="${s}" class="${s === o.status ? 'current' : i < at ? 'done' : ''}"${s === o.status ? ' aria-current="step"' : ''}><span class="pip"></span><span class="step-label">${esc(t(`st_${s}`))}</span></button>`).join('')}</div>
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
        ${o.items.map((i) => `<div class="line"><span>${i.qty}× ${esc(serviceName(serviceById(i.serviceId)))}</span><span class="num">${money(i.qty * i.price)}</span></div>`).join('')}
        <div class="line sum"><span>${esc(t('total'))}</span><span class="num">${money(o.total)}</span></div>
        <div class="line"><span>${esc(t('paid'))}</span><span class="num">${money(o.paid)}</span></div>
        <div class="line big"><span>${esc(t('balance'))}</span><span class="num${owes(o) ? ' owed' : ''}">${money(o.balance)}</span></div>
      </div>
      <div class="line"><span class="muted">${esc(t('readyOn'))}</span><span class="${isLate(o) ? 'late' : ''}">${esc(fmtDate(o.dueDate))}${isLate(o) ? ` <span class="late-tag">${esc(t('late'))}</span>` : ''}</span></div>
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
    <div class="sheet-section sheet-foot">
      ${o.status !== 'cancelled' ? `<button type="button" class="btn small" data-action="edit-order">${icon('pencil')}${esc(t('edit'))}</button>` : ''}
      ${isOpen(o) ? `<button type="button" class="link-btn quiet danger" data-set-stage="cancelled">${icon('x')}<span class="label">${esc(t('cancelOrder'))}</span></button>` : ''}
    </div>`;
}

function customerSheet(c) {
  const orders = S.data.orders.filter((o) => o.customerId === c.id);
  const owed = owedBy(c.id);
  const measures = S.data.measurements.filter((m) => m.customerId === c.id);
  return `${sheetHead(esc(c.name), `<span>${esc(fmtPhone(c.phone))}</span>`, contactButtons(c, t('waHello', { name: c.name })))}
    <div class="sheet-section">
      <dl class="kv summary">
        <div><dt>${esc(t('openOrders'))}</dt><dd>${orders.filter(isOpen).length}</dd></div>
        <div><dt>${esc(t('due'))}</dt><dd class="${owed > 0 ? 'owed' : ''}">${money(owed)}</dd></div>
      </dl>
    </div>
    <div class="sheet-section">
      <h3>${esc(t('measured'))}</h3>
      ${measures.length ? measures.map((m) => `<div class="measure-card">
        <div class="line"><strong>${esc(serviceName(serviceByKey(m.garment)))}</strong><span class="meta">${esc(t('measTaken', { date: fmtDate(m.takenOn), unit: t(`unit_${m.unit}`) }))}</span></div>
        <dl class="kv">${Object.entries(m.values).map(([k, v]) => `<div><dt>${esc(t(`f_${k}`))}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      </div>`).join('') : `<p class="muted">${esc(t('noMeasurements'))}</p>`}
    </div>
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
      <div class="line big pay-total"><span>${esc(t('total'))}</span><span class="num">${money(list.reduce((s, p) => s + p.amount, 0))}</span></div>`
    : `<p class="muted">${esc(t('noPaymentsToday'))}</p>`}
    </div>`;
}

function openSheet(kind, id, extra = {}) {
  let html;
  if (kind === 'payments') html = paymentsSheet();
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
const draftTotal = (d) => (d.items ?? []).reduce((sum, it) => sum + itemPrice(it) * it.qty, 0);

function itemsField() {
  const rows = (S.draft.items ?? []).map((it, i) => `<tr data-row="${i}" data-sid="${esc(it.serviceId)}" data-price="${it.price ?? ''}">
      <td>${select('serviceId', S.data.services.map((x) => String(x.id)), String(it.serviceId), (id) => `${serviceName(serviceById(id))} — ${money(serviceById(id).price)}`)}</td>
      <td class="qty-cell"><input data-k="qty" type="number" min="1" max="100" value="${esc(it.qty)}" class="qty" aria-label="${esc(t('qty'))}"></td>
      <td class="num">${money(itemPrice(it) * it.qty)}</td>
      <td><button type="button" class="x-btn" data-action="remove-item" data-i="${i}" aria-label="${esc(t('remove'))}">${icon('x')}</button></td>
    </tr>`).join('');
  return `<div class="field"><span>${esc(t('items'))}</span>
    <table class="items"><tbody>${rows}</tbody>
      <tfoot><tr><td colspan="2"><button type="button" class="link-btn" data-action="add-item">${icon('plus')}${esc(t('addItem'))}</button></td><td class="num total">${money(draftTotal(S.draft))}</td><td></td></tr></tfoot>
    </table></div>`;
}

// A date box shows 12/04/2026, which reads two ways; the label says the day in words.
const dueLabel = (iso) => (iso ? t('readyOnDate', { date: fmtDate(iso) }) : t('readyOn'));
const dueField = (d) => fieldWrap(dueLabel(d.dueDate), `<input data-k="dueDate" type="date" value="${esc(d.dueDate)}">`);

function bodyFor(d) {
  if (d.intent === 'new_order') {
    return `${customerField()}${itemsField()}
      <div class="grid-2">
        ${dueField(d)}
        ${fieldWrap(t('advance'), `<input data-k="advance" type="number" min="0" inputmode="numeric" value="${esc(d.advance)}">`)}
      </div>`;
  }
  if (d.intent === 'edit_order') return `${customerField()}${itemsField()}<div class="grid-2">${dueField(d)}</div>`;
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
    return `${d.orderId ? whoField(d) : customerField()}${orderField(true)}
      <div class="grid-2">
        ${fieldWrap(t('amount'), `<input data-k="amount" type="number" min="1" inputmode="numeric" value="${esc(d.amount)}">`)}
        ${fieldWrap(t('method'), select('method', ['cash', 'upi', 'card'], d.method ?? 'cash', (m) => t(`m_${m}`)))}
      </div>`;
  }
  if (d.intent === 'status') {
    return `${d.orderId ? whoField(d) : customerField()}${orderField(false)}
      ${fieldWrap(t('stage'), select('status', ['received', 'cutting', 'stitching', 'ready', 'delivered', 'cancelled'], d.status, (s) => t(`st_${s}`)))}`;
  }
  if (d.intent === 'question') {
    const orders = (d.answer?.orderIds ?? []).map(orderById).filter(Boolean);
    return `<p class="answer">${esc(replyText(d.answer))}</p>${orders.length ? `<ul class="order-list answer-list">${orders.map(orderLi).join('')}</ul>` : ''}`;
  }
  return `<p class="answer">${esc(t('unknownHint'))}</p>
    <div class="retry">
      <button type="button" class="btn primary" data-action="listen">${icon('mic')}${esc(t('tryAgain'))}</button>
      <button type="button" class="link-btn" data-action="examples">${icon('help')}${esc(t('whatCanISay'))}</button>
    </div>
    ${S.mode === 'sarvam' ? '' : `<div class="retry-langs"><span>${esc(t('tryAgainIn'))}</span>${Object.entries(LANGS).filter(([k]) => k !== S.lang)
    .map(([k, v]) => `<button type="button" class="lang-choice" data-action="retry-lang" data-lang="${k}" lang="${k}">${esc(v.label)}</button>`).join('')}</div>`}`;
}

// What Save will save, kept in view on a phone beside the Save button. Each part stays whole
// (never "₹30…"), and the line may take two rows.
const draftSummaryHtml = (d) => draftSummary(d).map((p) => `<span class="nb">${esc(p)}</span>`).join(', ');
function draftSummary(d) {
  const who = d.customer?.name ?? d.newCustomer?.name ?? (d.orderId ? orderById(d.orderId)?.customer : '');
  const parts = [who];
  if (HAS_ITEMS.includes(d.intent)) {
    const n = (d.items ?? []).reduce((s, it) => s + Number(it.qty || 0), 0);
    parts.push(n === 1 ? t('itemsCount1') : t('itemsCount', { n }), money(draftTotal(d)));
    if (d.advance) parts.push(t('advanceAmt', { amount: num(d.advance) }));
    if (d.dueDate) parts.push(fmtDate(d.dueDate));
  }
  if (d.intent === 'measurement') {
    parts.push(serviceName(serviceByKey(d.garment)), t('measCount', { n: Object.keys(d.values ?? {}).length }));
  }
  if (d.intent === 'payment') parts.push(d.amount ? money(d.amount) : '', d.method ? t(`m_${d.method}`) : '', d.orderId ? `#${d.orderId}` : '');
  if (d.intent === 'status') parts.push(d.orderId ? `#${d.orderId}` : '', d.status ? t(`st_${d.status}`) : '');
  return parts.filter(Boolean);
}

function draftTitle(d) {
  return d.intent === 'edit_order' ? t('edit_order', { id: d.orderId }) : t(d.intent);
}

function renderDraft() {
  const d = S.draft;
  const el = $('#draft');
  $('#console').classList.toggle('compact', Boolean(d));
  if (!d) { el.hidden = true; el.innerHTML = ''; return; }
  const canSave = SAVABLE.includes(d.intent);
  el.innerHTML = `
    <div class="draft-head">
      <span class="intent-tile">${icon(INTENT_ICON[d.intent] ?? 'help')}</span>
      <div class="titles"><h2>${esc(draftTitle(d))}</h2>${d.text ? `<p class="heard">${esc(t('heard'))}: <q>${esc(d.text)}</q></p>` : ''}</div>
    </div>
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
        <p class="hint"><button type="button" class="icon-btn${S.listening ? ' listening' : ''}" data-action="listen" aria-label="${esc(t('speakNow'))}">${icon('mic')}</button><span>${esc(t('sayToSave'))}</span></p>` : ''}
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
    if (cust === 'new') { d.customer = null; d.newCustomer = { name: val('newName') ?? d.newCustomer?.name ?? d.heardName ?? '', phone: val('newPhone') ?? d.newCustomer?.phone ?? '' }; }
    else if (cust) { const c = customerById(cust); d.customer = c ? { id: c.id, name: c.name, phone: c.phone } : null; d.newCustomer = null; }
    else { d.customer = null; d.newCustomer = null; }
  }
  if (HAS_ITEMS.includes(d.intent)) {
    d.items = $$('#draft tr[data-row]').map((row) => {
      const serviceId = Number(val('serviceId', row));
      const keep = row.dataset.price !== '' && Number(row.dataset.sid) === serviceId;
      const s = serviceById(serviceId); // key and kind let a spoken correction find this line again
      return { serviceId, key: s?.key, kind: s?.kind, qty: Number(val('qty', row)) || 1, ...(keep ? { price: Number(row.dataset.price) } : {}) };
    });
    d.dueDate = val('dueDate') || null;
  }
  if (d.intent === 'new_order') d.advance = val('advance') ? Number(val('advance')) : null;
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
    const { reply, ...data } = await api('/api/commit', { draft, today: todayISO() });
    S.data = data;
    const text = replyText(reply);
    speak(text);
    renderAfterSave(reply, text);
    renderData();
    announce(text);
    $('#draft .saved [data-action="close"]')?.focus({ preventScroll: spoken });
  } catch (e) {
    const msg = problemText(e);
    speak(msg);
    if (e.body?.error === 'still_owed' && S.draft) {
      // Handing over an order that still owes money: ask, on the card, rather than refuse.
      S.draft.owedAsk = { id: e.body.id, balance: e.body.balance };
      renderDraft();
      announce(msg);
      $('#draft [data-action="take-payment"]')?.focus();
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
    `TailorHelp — ${t('orderNo')} ${o.id}`,
    o.customer,
    ...o.items.map((i) => `${i.qty}× ${serviceName(serviceById(i.serviceId))}`),
    o.dueDate ? t('readyOnDate', { date: fmtDate(o.dueDate) }) : '',
    t('slipMoney', { total: num(o.total), paid: num(o.paid), due: num(o.balance) }),
  ];
  return waLink(o.phone, lines.filter(Boolean).join('\n'));
}

function renderAfterSave(reply, text) {
  S.draft = null;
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
      ${p.id ? `<button type="button" class="btn" data-open-order="${Number(p.id)}">${icon('orders')}${esc(t('openOrder'))}</button>` : ''}
      ${wa ? `<a class="btn wa" href="${wa}" target="_blank" rel="noopener">${icon('chat')}${esc(waLabel)}</a>` : ''}
    </div>
    ${undo}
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
    dueDate: o.dueDate,
  };
  $('#sheet').close();
  showTab('counter');
  renderDraft();
  showDraft();
  $('#draft [data-k="serviceId"]')?.focus({ preventScroll: true });
  if (before) toast(t('cardPutAside'), { ms: 8000, action: { label: t('undo'), run: () => { S.draft = before; renderDraft(); showDraft(); } } });
}

// The card said back in a few words, so it can be checked without looking: "Lakshmi, 2 Blouse
// stitching, Fri, 4 Dec, advance ₹300. Say save." After a correction, only what changed is said.
const AMENDABLE = ['new_order', 'edit_order', 'payment', 'measurement', 'status'];
function readBack(d, changed, prev) {
  const name = d.customer?.name ?? d.newCustomer?.name ?? '';
  const valuesSaid = (only) => Object.entries(d.values ?? {}).filter(([k, v]) => !only || prev?.values?.[k] !== v)
    .map(([k, v]) => `${t(`f_${k}`)} ${v}`).join(', ');
  const part = {
    customer: name,
    phone: d.newCustomer?.phone ? `${t('phone')} ${d.newCustomer.phone}` : '',
    items: (d.items ?? []).map((it) => `${it.qty} ${serviceName(serviceById(it.serviceId))}`).join(', '),
    dueDate: d.dueDate ? t('rbReady', { date: fmtDate(d.dueDate) }) : '',
    advance: d.advance ? t('advanceAmt', { amount: num(d.advance) }) : '',
    amount: d.amount ? money(d.amount) : '',
    method: d.method ? t(`m_${d.method}`) : '',
    values: valuesSaid(Boolean(changed)),
    unit: d.unit ? t(`unit_${d.unit}`) : '',
    garment: serviceName(serviceByKey(d.garment)),
    status: d.status ? stageWord(d.status) : '',
    orderId: d.orderId ? `${t('order')} ${d.orderId}` : '',
  };
  part.fullBalance = part.amount;
  let parts;
  if (changed) parts = [...new Set(changed)].map((c) => part[c]);
  else if (d.intent === 'new_order') parts = [name, part.items, part.dueDate, part.advance];
  else if (d.intent === 'payment') parts = [name, part.amount, part.method];
  else if (d.intent === 'measurement') parts = [`${name} ${part.garment}`.trim(), valuesSaid(false)];
  else if (d.intent === 'status') parts = [d.orderId ? t('rbStatus', { id: d.orderId, status: part.status }) : `${name} ${part.status}`];
  else return '';
  const said = [...new Set(parts.filter(Boolean))].join(', ');
  return said ? `${said}. ${t('saySave')}` : '';
}

// The boxes a correction changed light up for a moment, so the eye goes to them.
const CHANGED_KEYS = {
  advance: ['advance'], dueDate: ['dueDate'], items: ['serviceId', 'qty'], customer: ['customer', 'newName'], phone: ['newPhone'],
  amount: ['amount'], method: ['method'], fullBalance: ['amount'], values: MEASURE_FIELDS.map((f) => `m_${f}`),
  unit: ['unit'], garment: ['garment'], status: ['status'], orderId: ['orderId'],
};
function flashChanged(changed) {
  const boxes = new Set(changed.flatMap((c) => CHANGED_KEYS[c] ?? []).flatMap((k) => $$(`#draft [data-k="${k}"]`))
    .map((el) => el.closest('.field, tr[data-row]') ?? el));
  boxes.forEach((b) => { b.classList.add('changed'); setTimeout(() => b.classList.remove('changed'), 2500); });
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
  const prev = S.draft;
  // With a card open, the server may read the sentence as a change to it ("advance 500").
  let current;
  if (prev && AMENDABLE.includes(prev.intent)) {
    const { owedAsk, ...card } = prev; // a question on the card is not part of it
    current = card;
  }
  setBusy(true);
  let draft = null, changed = null;
  try {
    ({ draft, changed } = await api('/api/parse', { text, lang: S.lang, today: todayISO(), ...(current ? { current } : {}) }));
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
  $('#type-input').value = '';
  if (changed?.length && prev) {
    // A correction: the same card with those fields changed, and only they are said back
    S.draft = { ...draft, ...(prev.allowOwed ? { allowOwed: true } : {}) };
    renderDraft();
    flashChanged(changed);
    const said = readBack(S.draft, changed, prev);
    if (spoken) speak(said);
    announce(said || draftTitle(S.draft));
    if (typed) ($('#draft button[type=submit]') ?? $('#type-input')).focus({ preventScroll: true });
    return;
  }
  S.draft = draft;
  renderDraft();
  showDraft();
  let said = '';
  if (draft.intent === 'question') said = replyText(draft.answer);
  else if (draft.intent === 'unknown') said = t('rUnknown');
  else if (draft.candidates?.length && !draft.customer) said = t('whichOne');
  else if (spoken) said = readBack(draft);
  speak(said);
  announce([`${draftTitle(draft)}.`, `${t('heard')}: ${text}.`, said].filter(Boolean).join(' '));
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
      // Sarvam works out the language itself, so it is told nothing and hears any of them.
      const res = await reach(`/api/transcribe?lang=${S.mode === 'sarvam' ? 'auto' : S.lang}${engine.query}`, { method: 'POST', headers: { 'content-type': blob.type || 'audio/webm' }, body: blob });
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
  renderMicLang();
}

// ---------------------------------------------------------------- language
// The screen and the listening language are one choice, made from the header, the mic, or a retry.
function setLang(lang) {
  if (!LANGS[lang]) return;
  if (S.draft) readDraft();
  S.lang = lang;
  remember('lang', lang);
  $('#lang').value = lang;
  $('#lang-menu').hidden = true;
  $('#lang-pill').setAttribute('aria-expanded', 'false');
  renderAll();
}

const langButtons = (except) => Object.entries(LANGS).filter(([k]) => k !== except)
  .map(([k, v]) => `<button type="button" class="lang-choice" data-pick-lang="${k}" lang="${k}"${k === S.lang ? ' aria-pressed="true"' : ''}>${esc(v.label)}</button>`).join('');

// Beside "Tap and speak": the language being listened for, in its own script. Sarvam hears any of them.
function renderMicLang() {
  const any = S.mode === 'sarvam';
  $('#lang-pill-text').textContent = any ? t('anyLanguage') : LANGS[S.lang].label;
  $('#lang-pill').setAttribute('aria-label', t('speakLang', { lang: any ? t('anyLanguage') : LANGS[S.lang].label }));
  $('#lang-menu').innerHTML = langButtons();
}

// First run: nothing remembered and nothing in the link, so ask once, in every language.
function askLanguage() {
  const dlg = $('#lang-pick');
  $('#lang-pick-title').textContent = translate(browserLang(), 'whichLang');
  $('#lang-pick-q').innerHTML = ['te', 'hi', 'ta', 'en'].map((k) => `<p lang="${k}">${esc(translate(k, 'whichLang'))}</p>`).join('');
  $('#lang-pick-buttons').innerHTML = ['te', 'hi', 'ta', 'en'].map((k) => `<button type="button" class="lang-big" data-pick-lang="${k}" lang="${k}">${esc(LANGS[k].label)}</button>`).join('');
  dlg.addEventListener('cancel', (e) => e.preventDefault()); // a choice is needed; Escape does not skip it
  dlg.showModal();
  $(`#lang-pick [data-pick-lang="${browserLang()}"]`)?.focus();
}

// Welcome, once: what it does, three steps, two sentences to try.
function showWelcome() {
  remember('welcomed', '1');
  $('#welcome-examples').innerHTML = [EXAMPLES[S.lang][0], EXAMPLES[S.lang][4]].map((ex) => `<button type="button" class="chip">${esc(ex)}</button>`).join('');
  $('#welcome').showModal();
  $('#welcome [data-welcome="start"]').focus();
}

// ---------------------------------------------------------------- theme
const THEMES = ['auto', 'light', 'dark'];
const THEME_ICON = { auto: 'theme-auto', light: 'sun', dark: 'moon' };
function setTheme(mode, save = true) {
  S.theme = THEMES.includes(mode) ? mode : 'auto';
  const root = document.documentElement;
  if (S.theme === 'auto') delete root.dataset.theme; else root.dataset.theme = S.theme;
  if (save) { try { if (S.theme === 'auto') localStorage.removeItem('theme'); else localStorage.setItem('theme', S.theme); } catch { /* not remembered */ } }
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
  $('#mic').setAttribute('aria-label', t('micIdle'));
  $('#lang').value = S.lang;
  renderExamples();
  renderMicLang();
  renderTheme();
}

function renderData() {
  renderToday(); renderHome(); renderOrders(); renderCustomers(); renderPrices(); renderHeader();
}

function renderAll() {
  applyText();
  renderData();
  if (S.draft) renderDraft();
  if (S.sheet && $('#sheet').open) openSheet(S.sheet.kind, S.sheet.id);
}

function wire() {
  hydrateIcons();
  $('#lang').innerHTML = Object.entries(LANGS).map(([k, v]) => `<option value="${k}"${k === S.lang ? ' selected' : ''}>${v.label}</option>`).join('');
  $('#lang').addEventListener('change', (e) => setLang(e.target.value));
  $('#lang-pill').addEventListener('click', () => {
    const menu = $('#lang-menu');
    menu.hidden = !menu.hidden;
    $('#lang-pill').setAttribute('aria-expanded', String(!menu.hidden));
    if (!menu.hidden) $('[data-pick-lang]', menu)?.focus();
  });
  $('#lang-menu').addEventListener('click', (e) => { const b = e.target.closest('[data-pick-lang]'); if (b) setLang(b.dataset.pickLang); });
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
    if (chip) { showTab('counter'); understand(chip.textContent); } else showTab('home');
  });

  // Theme: the header button steps Automatic, Light, Dark; Settings has the same choice
  $('#theme-btn').addEventListener('click', () => setTheme(THEMES[(THEMES.indexOf(S.theme) + 1) % THEMES.length]));
  $('#theme-mode').addEventListener('change', (e) => setTheme(e.target.value));

  // Home
  $('#take-order').addEventListener('click', () => { showTab('counter'); toggleMic(); });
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
  $('#settings-btn').addEventListener('click', () => showTab('settings'));
  window.addEventListener('popstate', () => showTab(tabFromHash() ?? 'home', { history: 'none' }));
  $('#speech-mode').value = S.mode;
  $('#speech-mode').addEventListener('change', (e) => {
    setMode(e.target.value);
    const engine = RECORDED[S.mode];
    if (engine && !engine.ready()) { toast(t(engine.notSet), 7000); setMode('browser'); }
  });
  $('#mic').addEventListener('click', toggleMic);
  $('#type-form').addEventListener('submit', (e) => {
    e.preventDefault();
    hush();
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
  $$('dialog').forEach((dlg) => {
    dlg.addEventListener('click', (e) => {
      const r = dlg.getBoundingClientRect();
      const outside = e.target === dlg && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
      if (outside || e.target.closest('[data-close]')) dlg.close();
    });
    // A toast shown inside a dialog moves back out when the dialog closes, so it is not lost with it.
    dlg.addEventListener('close', () => {
      const el = $('#toast');
      if (!dlg.contains(el)) return;
      const showing = !el.hidden;
      try { if (el.matches(':popover-open')) el.hidePopover(); } catch { /* no popover support */ }
      document.body.append(el);
      if (showing) try { el.showPopover(); } catch { /* no popover support */ }
    });
  });
  $('#sheet').addEventListener('close', () => { S.sheet = null; });

  // An order or a customer opens from any list on the page; the day's money from the header
  document.addEventListener('click', (e) => {
    const o = e.target.closest('[data-open-order]');
    const c = e.target.closest('[data-open-customer]');
    if (o) openSheet('order', o.dataset.openOrder);
    else if (c) openSheet('customer', c.dataset.openCustomer);
    else if (e.target.closest('#money-today, #home-money')) openSheet('payments');
  });
  document.addEventListener('keydown', (e) => {
    const row = e.target.closest?.('tr[data-open-order], tr[data-open-customer]');
    if (row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); row.click(); }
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
    if (S.sheet?.kind !== 'order') return;
    const orderId = S.sheet.id;
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action === 'take-payment') { openSheet('order', orderId); focusPayment(); return; }
    if (action === 'deliver-anyway') { setStage(orderId, 'delivered', e.target.closest('button'), { allowOwed: true }); return; }
    if (action === 'edit-order') { editOrder(orderById(orderId)); return; }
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
    commitTap({ intent: 'payment', orderId: Number(form.dataset.pay), amount: Number(form.amount.value), method: form.method.value },
      $('[type=submit]', form), { undo: paymentUndo });
  });

  $$('.tabs [data-tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
  $('#order-filter').addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (b) { S.orderFilter = b.dataset.filter; renderOrders(); }
  });
  $('#customer-filter').addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (b) { S.customerFilter = b.dataset.filter; renderCustomers(); }
  });
  $('#order-search').addEventListener('input', (e) => { S.orderQuery = e.target.value; renderOrders(); });
  $('#customer-search').addEventListener('input', (e) => { S.customerQuery = e.target.value; renderCustomers(); });
  $('#prices-table').addEventListener('click', (e) => {
    const b = e.target.closest('[data-price-of]');
    if (b) editPrice(b);
  });

  const draft = $('#draft');
  draft.addEventListener('submit', (e) => { e.preventDefault(); save(); });
  draft.addEventListener('input', (e) => e.target.removeAttribute?.('aria-invalid'));
  draft.addEventListener('change', (e) => {
    if (!S.draft) return;
    e.target.removeAttribute('aria-invalid');
    readDraft();
    if (e.target.matches('[data-rerender], [data-k="serviceId"], [data-k="qty"], [data-k="newPhone"]')) renderDraft();
    else {
      if (e.target.matches('[data-k="dueDate"]')) $('span', e.target.closest('.field')).textContent = dueLabel(S.draft.dueDate);
      const sum = $('#draft .draft-sum');
      if (sum) sum.innerHTML = draftSummaryHtml(S.draft);
    }
  });
  draft.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    const action = btn?.dataset.action;
    if (!action) return;
    if (action === 'listen') { toggleMic(); return; }
    // Said in another language than the one set: switch to it and listen again straight away
    if (action === 'retry-lang') { setLang(btn.dataset.lang); toggleMic(); return; }
    if (action === 'examples') { examples.showModal(); return; }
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
    if (action === 'deliver-anyway') {
      readDraft();
      S.draft.allowOwed = true;
      delete S.draft.owedAsk;
      save();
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
const firstRun = !LANGS[remember('lang')] && !LANGS[query.get('lang')];
// The welcome shows once, on a first visit; a link with ?lang= or ?say= (demos, tests) goes straight in.
const needWelcome = !remember('welcomed') && !query.has('lang') && !query.has('say');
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
// A sentence in the link lands on the counter; otherwise the address says the tab, or it is Home.
showTab(query.get('say') ? 'counter' : tabFromHash() ?? 'home', { history: 'replace' });
if (firstRun) askLanguage();
else if (needWelcome) showWelcome();
// A sentence in the link is treated as said aloud: the card is read back, as it would be at the counter.
if (query.get('say')) understand(query.get('say').slice(0, 500), { spoken: true });
