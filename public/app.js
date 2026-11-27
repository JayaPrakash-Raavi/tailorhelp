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

const S = {
  lang: LANGS[remember('lang')] ? remember('lang') : 'te',
  mode: remember('mode') === 'local' ? 'local' : 'browser',
  tab: 'counter',
  orderFilter: 'all',
  orderQuery: '',
  customerQuery: '',
  data: null,
  draft: null,
  rec: null,
  listening: false,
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
const isOpen = (o) => !['delivered', 'cancelled'].includes(o.status);
const initials = (name) => name.trim().split(/\s+/).slice(0, 2).map((w) => [...w][0] ?? '').join('').toUpperCase();
const MEASURE_FIELDS = ['chest', 'waist', 'length', 'shoulder', 'sleeve', 'neck', 'hip'];
const SAVABLE = ['new_order', 'measurement', 'payment', 'status'];

// "save" / "సేవ్" / "रद्द" said on its own while a draft is open. Anything longer is a new sentence.
function voiceCommand(text) {
  const n = text.toLowerCase().replace(/[.,!?।|]/g, ' ').replace(/\s+/g, ' ').trim();
  return VOICE.save.includes(n) ? 'save' : VOICE.cancel.includes(n) ? 'cancel' : null;
}

// ---------------------------------------------------------------- icons
// Line icons drawn on a 24-unit grid, after Lucide (ISC licence). Inline, so nothing is downloaded.
const ICONS = {
  mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/>',
  orders: '<rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4M12 16h4M8 11h.01M8 16h.01"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  tag: '<path d="M12.59 2.59A2 2 0 0 0 11.17 2H4a2 2 0 0 0-2 2v7.17a2 2 0 0 0 .59 1.42l8.7 8.7a2.43 2.43 0 0 0 3.42 0l6.58-6.58a2.43 2.43 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r="1"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20M2 12h20"/>',
  waves: '<path d="M2 10v3M6 6v11M10 3v18M14 8v7M18 5v13M22 10v3"/>',
  quote: '<path d="M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"/><path d="M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"/>',
  keyboard: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"/>',
  send: '<path d="M14.54 21.69a.5.5 0 0 0 .94-.03l6.5-19a.5.5 0 0 0-.64-.64l-19 6.5a.5.5 0 0 0-.03.94l7.93 3.18a2 2 0 0 1 1.11 1.11z"/><path d="m21.85 2.15-10.94 10.94"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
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
async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || String(res.status)), { body: json, status: res.status });
  return json;
}

function toast(msg, ms = 4000) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, ms);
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

// ---------------------------------------------------------------- where the counter is: speak, check, save
function setStage(stage) {
  const order = ['speak', 'check', 'save'];
  $$('.steps li').forEach((li) => {
    if (li.dataset.step === stage) li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
    li.classList.toggle('done', order.indexOf(li.dataset.step) < order.indexOf(stage));
  });
}
const setConsole = (state) => { $('#console').dataset.state = state; };

// ---------------------------------------------------------------- today at a glance
const dueToday = () => S.data.orders.filter((o) => isOpen(o) && o.dueDate === todayISO() && o.status !== 'ready');
const readyNow = () => S.data.orders.filter((o) => isOpen(o) && o.status === 'ready');

function renderStats() {
  const open = S.data.orders.filter(isOpen);
  const tiles = [
    ['clock', 'bg-amber', dueToday().length, t('dueToday')],
    ['check-circle', 'bg-green', readyNow().length, t('readyCollect')],
    ['orders', 'bg-blue', open.length, t('openOrders')],
    ['rupee', 'bg-wine', money(S.data.collectedToday), t('collectedToday')],
  ];
  $('#stats').innerHTML = tiles.map(([ic, bg, value, label]) => `<div class="stat">
    <span class="tile ${bg}">${icon(ic)}</span>
    <div><div class="value">${esc(value)}</div><div class="label">${esc(label)}</div></div></div>`).join('');
}

// ---------------------------------------------------------------- lists
const itemsText = (o) => o.items.map((i) => `${i.qty}× ${serviceName(serviceById(i.serviceId))}`).join(', ');
const badge = (status) => `<span class="badge st-${esc(status)}">${esc(t(`st_${status}`))}</span>`;
const empty = (msg, ic = 'inbox') => `<div class="empty">${icon(ic)}<span>${esc(msg)}</span></div>`;

function orderLi(o) {
  return `<li>
    <div class="row-main"><span class="oid">#${o.id}</span><span class="who">${esc(o.customer)}</span>${badge(o.status)}</div>
    <div class="row-sub">${esc(itemsText(o))}</div>
    <div class="row-meta"><span>${esc(t('due'))}: ${esc(fmtDate(o.dueDate))}</span>${o.balance > 0 ? `<span class="owed">${esc(t('balance'))} ${money(o.balance)}</span>` : ''}</div>
  </li>`;
}
const listOrEmpty = (orders) => (orders.length ? orders.map(orderLi).join('') : `<li>${empty(t('noOrders'))}</li>`);

function renderLists() {
  const due = dueToday(), ready = readyNow();
  $('#due-today').innerHTML = listOrEmpty(due);
  $('#ready').innerHTML = listOrEmpty(ready);
  $('#count-due').textContent = due.length || '';
  $('#count-ready').textContent = ready.length || '';
  $('#count-orders').textContent = S.data.orders.filter(isOpen).length || '';
}

function table(head, rows) {
  return `<table class="data"><thead><tr>${head.map(([h, cls = '']) => `<th class="${cls}">${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map(([c, cls = ''], i) => `<td class="${cls}" data-label="${esc(head[i][0])}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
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
    [[t('order')], [t('items')], [t('due')], [t('stage')], [t('total'), 'num'], [t('paid'), 'num'], [t('balance'), 'num']],
    orders.map((o) => [
      [`<div class="person"><span class="avatar">${esc(initials(o.customer))}</span><div><div><span class="oid">#${o.id}</span> <strong>${esc(o.customer)}</strong></div><div class="sub">${esc(o.phone)}</div></div></div>`, 'lead'],
      [esc(itemsText(o))], [esc(fmtDate(o.dueDate))], [badge(o.status)],
      [money(o.total), 'num'], [money(o.paid), 'num'], [o.balance > 0 ? `<span class="owed">${money(o.balance)}</span>` : money(0), 'num'],
    ]),
  ) : empty(t('noResults'), 'search');
}

function renderCustomers() {
  const q = S.customerQuery.trim().toLowerCase();
  const customers = S.data.customers.filter((c) => !q || c.name.toLowerCase().includes(q) || c.phone.includes(q));
  $('#customers-table').innerHTML = customers.length ? table(
    [[t('name')], [t('measured')], [t('orders'), 'num'], [t('balance'), 'num']],
    customers.map((c) => {
      const m = S.data.measurements.filter((x) => x.customerId === c.id).map((x) => `<span class="mchip"><b>${esc(serviceName(serviceByKey(x.garment)))}</b> v${x.version} · `
        + Object.entries(x.values).map(([k, v]) => `${esc(t(`f_${k}`))} ${v}`).join(', ') + '</span>').join('');
      const open = S.data.orders.filter((o) => o.customerId === c.id && isOpen(o));
      const owed = open.reduce((s, o) => s + o.balance, 0);
      return [
        [`<div class="person"><span class="avatar">${esc(initials(c.name))}</span><div><strong>${esc(c.name)}</strong><div class="sub">${esc(c.phone)}</div></div></div>`, 'lead'],
        [m ? `<div class="mchips">${m}</div>` : '<span class="muted">—</span>'],
        [String(open.length), 'num'], [owed > 0 ? `<span class="owed">${money(owed)}</span>` : money(0), 'num'],
      ];
    }),
  ) : empty(t('noResults'), 'search');
}

function renderPrices() {
  $('#prices-table').innerHTML = S.data.services.map((s) => `<div class="card price-card">
    <div class="top-row"><span class="kind ${s.kind === 'garment' ? 'bg-wine' : 'bg-blue'}">${esc(t(`kind_${s.kind}`))}</span><span class="amount">${money(s.price)}</span></div>
    <h3>${esc(serviceName(s))}</h3>
    <div class="names">${esc([s.name_en, s.name_te, s.name_hi, s.name_ta].filter((n) => n !== serviceName(s)).join(' · '))}</div>
  </div>`).join('');
}

const PAGE_SUB = {
  counter: () => longToday(),
  orders: () => t('nOrders', { n: S.data.orders.length }),
  customers: () => t('nCustomers', { n: S.data.customers.length }),
  prices: () => t('nServices', { n: S.data.services.length }),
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
        ${fieldWrap(t('due'), `<input data-k="dueDate" type="date" value="${esc(d.dueDate)}">`)}
        ${fieldWrap(t('advance'), `<input data-k="advance" type="number" min="0" inputmode="numeric" value="${esc(d.advance)}">`)}
      </div>`;
  }
  if (d.intent === 'measurement') {
    const garments = S.data.services.filter((s) => s.kind === 'garment');
    return `${customerField()}
      <div class="grid-2">
        ${fieldWrap(t('garment'), select('garment', garments.map((g) => g.key), d.garment ?? garments[0].key, (k) => serviceName(serviceByKey(k))))}
        ${fieldWrap(t('unit'), select('unit', ['in', 'cm'], d.unit ?? 'in', (u) => u))}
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
  return `<p class="answer">${esc(t('rUnknown'))}</p>`;
}

function renderDraft() {
  const d = S.draft;
  const el = $('#draft');
  $('#console').classList.toggle('compact', Boolean(d));
  if (!d) { el.hidden = true; el.innerHTML = ''; setStage('speak'); return; }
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
  setStage(canSave ? 'check' : 'speak');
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

async function save() {
  readDraft();
  try {
    const out = await api('/api/commit', { draft: S.draft, today: todayISO() });
    const { reply, ...data } = out;
    S.data = data;
    const text = replyText(reply);
    speak(text);
    renderAfterSave(reply, text);
    renderData();
  } catch (e) {
    const fields = e.body?.fields?.map((f) => t(`e_${f}`)).join(', ');
    toast(fields ? `${t('missing')} ${fields}` : String(e.message));
  }
}

function renderAfterSave(reply, text) {
  S.draft = null;
  const el = $('#draft');
  const p = reply.params ?? {};
  const wa = reply.key === 'rStatus' && p.status === 'ready' && p.phone
    ? `https://wa.me/91${encodeURIComponent(p.phone.replace(/\D/g, '').slice(-10))}?text=${encodeURIComponent(t('readyMsg', { name: p.name, id: p.id }))}`
    : null;
  el.innerHTML = `<div class="saved">
    <span class="seal">${icon('check')}</span>
    <p class="answer">${esc(text)}</p>
    <div class="actions">
      ${wa ? `<a class="btn wa" href="${wa}" target="_blank" rel="noopener">${icon('chat')}${esc(t('sendWhatsApp'))}</a>` : ''}
      <button type="button" class="btn primary" data-action="close">${icon('mic')}${esc(t('newEntry'))}</button>
    </div>
  </div>`;
  el.hidden = false;
  $('#console').classList.add('compact');
  setStage('save');
}

function showDraft() {
  const r = $('#draft').getBoundingClientRect();
  if (r.top < 70 || r.top > window.innerHeight * 0.45) $('#draft').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function understand(text) {
  $('#transcript').textContent = text;
  const command = S.draft && SAVABLE.includes(S.draft.intent) ? voiceCommand(text) : null;
  if (command === 'save') return save();
  if (command === 'cancel') { S.draft = null; renderDraft(); return; }
  setConsole('working');
  $('#mic-label').textContent = t('micWorking');
  try {
    const { draft } = await api('/api/parse', { text, lang: S.lang, today: todayISO() });
    S.draft = draft;
    renderDraft();
    showDraft();
    if (draft.intent === 'question') speak(replyText(draft.answer));
    else if (draft.intent === 'unknown') speak(t('rUnknown'));
    else if (draft.candidates?.length && !draft.customer) speak(t('whichOne'));
  } catch (e) {
    toast(String(e.message));
  } finally {
    setConsole('idle');
    $('#mic-label').textContent = t('micIdle');
  }
}

// ---------------------------------------------------------------- listening
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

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
    else if (!['no-speech', 'aborted'].includes(e.error)) toast(e.error);
  };
  rec.onend = () => {
    setListening(false);
    const text = finalText.trim() || $('#transcript').textContent.trim();
    if (text) understand(text);
  };
  $('#transcript').textContent = '';
  S.rec = rec;
  rec.start();
  setListening(true);
}

async function listenLocally() {
  if (!S.data.features.localSpeech) {
    toast(t('localNotSet'), 7000);
    setMode('browser');
    return listenInBrowser();
  }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { toast(t('micBlocked'), 7000); return; }
  const chunks = [];
  const rec = new MediaRecorder(stream);
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.onstop = async () => {
    stream.getTracks().forEach((tr) => tr.stop());
    setListening(false);
    setConsole('working');
    $('#mic-label').textContent = t('micWorking');
    const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
    try {
      const res = await fetch(`/api/transcribe?lang=${S.lang}`, { method: 'POST', headers: { 'content-type': blob.type }, body: blob });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message || body.error);
      if (body.text) await understand(body.text);
    } catch (e) {
      toast(String(e.message));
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
  (S.mode === 'local' ? listenLocally : listenInBrowser)();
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
  $('#transcript').dataset.empty = t('transcriptEmpty');
  $('#examples').innerHTML = EXAMPLES[S.lang].map((ex) => `<button type="button" class="chip">${esc(ex)}</button>`).join('');
}

function renderData() {
  renderStats(); renderLists(); renderOrders(); renderCustomers(); renderHeader();
}

function renderAll() {
  applyText();
  renderData(); renderPrices();
  if (S.draft) renderDraft();
}

function wire() {
  hydrateIcons();
  $('#lang').innerHTML = Object.entries(LANGS).map(([k, v]) => `<option value="${k}"${k === S.lang ? ' selected' : ''}>${v.label}</option>`).join('');
  $('#lang').addEventListener('change', (e) => { if (S.draft) readDraft(); S.lang = e.target.value; remember('lang', S.lang); renderAll(); });
  $('#speech-mode').value = S.mode;
  $('#speech-mode').addEventListener('change', (e) => {
    setMode(e.target.value);
    if (S.mode === 'local' && !S.data.features.localSpeech) { toast(t('localNotSet'), 7000); setMode('browser'); }
  });
  $('#mic').addEventListener('click', toggleMic);
  $('#type-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('#type-input').value.trim();
    if (text) understand(text);
  });
  $('#examples').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (chip) { $('#type-input').value = chip.textContent; understand(chip.textContent); }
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
  draft.addEventListener('change', (e) => {
    if (!S.draft) return;
    readDraft();
    if (e.target.matches('[data-rerender], [data-k="serviceId"], [data-k="qty"]')) renderDraft();
  });
  draft.addEventListener('click', (e) => {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (!action) return;
    if (action === 'listen') { toggleMic(); return; }
    if (action === 'close') { S.draft = null; renderDraft(); $('#type-input').value = ''; $('#transcript').textContent = ''; return; }
    readDraft();
    if (action === 'add-item') S.draft.items.push({ serviceId: S.data.services[0].id, qty: 1 });
    if (action === 'remove-item') S.draft.items.splice(Number(e.target.closest('[data-i]').dataset.i), 1);
    renderDraft();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && S.draft) { S.draft = null; renderDraft(); }
  });
  $('#reset').addEventListener('click', async () => {
    S.data = await api('/api/reset', {});
    S.draft = null;
    renderAll();
    renderDraft();
    toast(t('savedOk'));
  });
}

// A link can open the counter in a language with a sentence already said:
// /?lang=hi&say=फातिमा ने 500 यूपीआई से दिए  (handy for demos and for trying it without a mic)
const query = new URLSearchParams(location.search);
if (LANGS[query.get('lang')]) S.lang = query.get('lang');

wire();
S.data = await api('/api/state');
if (S.mode === 'local' && !S.data.features.localSpeech) setMode('browser');
renderAll();
setStage('speak');
if (query.get('say')) understand(query.get('say').slice(0, 500));
