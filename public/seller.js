// The partner sellers' page: sign in, take up the orders VyapariHelp shops send, deliver them, and see the
// month's sales and the commission owed to VyapariHelp on them.
import { LANGS, LANG_KEYS, t as translate } from './i18n.js';

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const remember = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { /* private window */ } return null; };
let lang = LANGS[remember('lang')] ? remember('lang') : 'en';
const t = (key, params) => translate(lang, key, params);
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const fmtPhone = (p) => { const d = String(p ?? '').replace(/\D/g, '').slice(-10); return d.length === 10 ? `${d.slice(0, 5)} ${d.slice(5)}` : d; };
let me = null;
let demo = null;
// New-order alerts: the orders already seen, and whether the seller turned sound and notifications on
let seen = null;
let fresh = new Set();
let alertsOn = false;
let audio = null;
const TITLE = document.title;

// A short two-note chime, made in the page (nothing to download)
function chime() {
  if (!audio) return;
  const now = audio.currentTime;
  for (const [i, f] of [[0, 880], [1, 1175]]) {
    const o = audio.createOscillator(); const g = audio.createGain();
    o.frequency.value = f; o.type = 'sine';
    g.gain.setValueAtTime(0.0001, now + i * 0.18); g.gain.exponentialRampToValueAtTime(0.25, now + i * 0.18 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.18 + 0.35);
    o.connect(g).connect(audio.destination); o.start(now + i * 0.18); o.stop(now + i * 0.18 + 0.4);
  }
}
// Orders that were not there at the last look: a chime, a notification each, and the count in the tab's title
function announceNew() {
  const placed = me.orders.filter((o) => o.status === 'placed');
  document.title = placed.length ? `(${placed.length}) ${TITLE}` : TITLE;
  const ids = new Set(me.orders.map((o) => o.id));
  if (seen === null) { seen = ids; return; } // the first look after signing in: nothing is new yet
  const arrived = placed.filter((o) => !seen.has(o.id));
  seen = ids;
  fresh = new Set(arrived.map((o) => o.id));
  if (!arrived.length || !alertsOn) return;
  chime();
  if ('Notification' in window && Notification.permission === 'granted') {
    for (const o of arrived) {
      try { new Notification(t('sp_newOrder', { shop: o.shopName, amount: money(o.total) }), { body: o.items.map((i) => `${i.name} × ${i.qty}`).join(', '), icon: '/icon-192.png', tag: `order-${o.id}` }); } catch { /* not allowed here */ }
    }
  }
}

async function call(method, path, body) {
  const res = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error ?? res.status), { status: res.status, body: out });
  return out;
}

function render() {
  document.documentElement.lang = lang;
  $('#lang').innerHTML = LANG_KEYS.map((k) => `<option value="${k}"${k === lang ? ' selected' : ''}>${esc(LANGS[k].label)}</option>`).join('');
  document.querySelectorAll('[data-s]').forEach((el) => { el.textContent = t(el.dataset.s); });
  $('#signed-out').hidden = Boolean(me);
  $('#signed-in').hidden = !me;
  $('#lede').textContent = t('sp_lede', { pct: me?.ledger.pct ?? 5 });
  if (demo?.sellers.length) {
    $('#demo').hidden = false;
    $('#demo').innerHTML = `${esc(t('sp_demo', { pin: demo.pin }))}<br>${demo.sellers.map((s) => `<button type="button" class="btn small" data-demo="${esc(s.phone)}">${esc(s.name)}</button>`).join('')}`;
  }
  if (!me) return;
  const { seller, orders, ledger } = me;
  $('#seller-name').textContent = seller.name;
  $('#alerts').hidden = alertsOn;
  if (alertsOn && !$('.s-alerts-on')) $('#alerts').insertAdjacentHTML('afterend', `<span class="s-alerts-on">${esc(t('sp_alertsReady'))}</span>`);
  $('#seller-area').textContent = `${seller.area} · ${fmtPhone(seller.phone)}`;
  $('#stats').innerHTML = [
    [t('sp_monthSales'), money(ledger.monthSales), ''],
    [t('sp_monthCommission', { pct: ledger.pct }), money(ledger.monthCommission), 'wine'],
    [t('sp_keep'), money(ledger.monthSales - ledger.monthCommission), ''],
    [t('sp_delivered'), String(ledger.orders), ''],
  ].map(([label, value, cls]) => `<div class="s-stat ${cls}"><b>${esc(value)}</b><span>${esc(label)}</span></div>`).join('');
  const card = (o) => {
    const when = new Date(o.createdAt).toLocaleString(LANGS[lang].locale, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    const step = { placed: [['accepted', 'sp_accept', 'primary'], ['cancelled', 'sp_decline', '']], accepted: [['out', 'sp_outBtn', 'primary'], ['cancelled', 'sp_decline', '']], out: [['delivered', 'sp_deliveredBtn', 'primary']] }[o.status] ?? [];
    return `<div class="s-order${fresh.has(o.id) ? ' fresh' : ''}">
      <div class="row"><strong>#${o.id} · ${esc(o.shopName)}</strong><strong>${money(o.total)}</strong></div>
      <div class="muted">${esc(o.items.map((i) => `${i.name} × ${i.qty}`).join(', '))}</div>
      <div class="muted">${esc(t(o.pay === 'upi' ? 'payUpi' : 'payCod'))} · ${esc(when)} · ${esc(t(`supplyStatus_${o.status}`))}${o.said ? ` · “${esc(o.said)}”` : ''}</div>
      <div class="s-actions">${step.map(([to, label, cls]) => `<button type="button" class="btn small ${cls}" data-move="${o.id}" data-to="${to}">${esc(t(label))}</button>`).join('')}
        ${o.shopPhone ? `<a class="btn small" href="tel:+91${esc(String(o.shopPhone).replace(/\D/g, '').slice(-10))}">${esc(t('sp_call'))} ${esc(fmtPhone(o.shopPhone))}</a>` : ''}</div>
    </div>`;
  };
  const col = (list) => (list.length ? list.map(card).join('') : `<p class="muted">${esc(t('sp_none'))}</p>`);
  $('#col-new').innerHTML = col(orders.filter((o) => o.status === 'placed'));
  $('#col-going').innerHTML = col(orders.filter((o) => ['accepted', 'out'].includes(o.status)));
  $('#col-done').innerHTML = col(orders.filter((o) => ['delivered', 'cancelled'].includes(o.status)).slice(0, 20));
}

async function refresh() {
  try { me = await call('GET', '/api/supplier'); } catch { me = null; }
  if (me) announceNew();
  render();
}

$('#lang').addEventListener('change', (e) => { lang = e.target.value; remember('lang', lang); render(); });
$('#signin').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  $('#error').textContent = '';
  try { me = await call('POST', '/api/supplier/session', { phone: f.phone.value, pin: f.pin.value }); seen = null; announceNew(); render(); } catch (err) {
    $('#error').textContent = err.body?.error === 'signin_locked' ? t('sp_locked', { minutes: Math.ceil((err.body.seconds ?? 600) / 60) }) : t('sp_wrong');
  }
});
document.addEventListener('click', async (e) => {
  const d = e.target.closest('[data-demo]');
  if (d) { $('#signin').elements.phone.value = d.dataset.demo; $('#signin').elements.pin.value = demo.pin; $('#signin').requestSubmit(); return; }
  const m = e.target.closest('[data-move]');
  if (m) {
    m.disabled = true;
    try { me = await call('PATCH', `/api/supplier/orders/${Number(m.dataset.move)}`, { status: m.dataset.to }); } catch { await refresh(); }
    render();
    return;
  }
  if (e.target.closest('#signout')) { await call('DELETE', '/api/supplier/session', {}).catch(() => {}); me = null; seen = null; document.title = TITLE; render(); }
  // Sound and notifications need one tap from the seller before a browser allows them
  if (e.target.closest('#alerts')) {
    // switched on at once; the sound and the notification permission are made ready alongside, never waited on
    alertsOn = true;
    try { audio ??= new (window.AudioContext || window.webkitAudioContext)(); audio.resume().catch(() => {}); } catch { audio = null; }
    if ('Notification' in window && Notification.permission === 'default') { try { Notification.requestPermission().catch(() => {}); } catch { /* refused */ } }
    chime();
    render();
  }
});

try { demo = await call('GET', '/api/supplier/demo-accounts'); } catch { demo = null; }
await refresh();
// New orders arrive without a reload, also while the page is in the background (the chime and the notification say so)
setInterval(() => { if (me) refresh(); }, 10000);
