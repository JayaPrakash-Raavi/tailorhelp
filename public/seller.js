// The partner sellers' page: sign in, take up the orders VyapariHelp shops send, deliver them, and see the
// month's sales and the commission owed to VyapariHelp on them.
import { LANGS, LANG_KEYS, t as translate } from './i18n.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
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
      try { new Notification(t('sp_newOrder', { shop: o.shopName, amount: money(o.total) }), { body: o.items.map((i) => `${i.name}\u00a0×\u00a0${i.qty}`).join(', '), icon: '/icon-192.png', tag: `order-${o.id}` }); } catch { /* not allowed here */ }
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
  // The language menu, as on the front door: each language in its own script, with its English name beside it
  $('#langs').setAttribute('aria-label', t('sp_navLanguage'));
  $('#langs').innerHTML = LANG_KEYS.map((k) => `<button type="button" data-lang="${k}" lang="${k}" aria-pressed="${k === lang}">${esc(LANGS[k].label)}<small>${esc(LANGS[k].english)}</small></button>`).join('');
  $('#lang-name').textContent = LANGS[lang].label;
  $('#lang-btn').setAttribute('aria-label', `${t('sp_navLanguage')}: ${LANGS[lang].english}`);
  $$('[data-s]').forEach((el) => { el.textContent = t(el.dataset.s); });
  $('#signed-out').hidden = Boolean(me);
  $('#signed-in').hidden = !me;
  const pct = me?.ledger.pct ?? 5;
  $('#lede').textContent = t('sp_lede', { pct });
  $('#get3d').textContent = t('sp_get3d', { pct });
  // The bar: signed out, a way to sign in; signed in, who is signed in and a way out
  for (const id of ['#nav-signin', '#sheet-signin']) $(id).hidden = Boolean(me);
  for (const id of ['#nav-who', '#sheet-who', '#nav-signout', '#sheet-signout']) $(id).hidden = !me;
  if (demo?.sellers.length) {
    $('#demo-card').hidden = false;
    $('#demo').hidden = false;
    $('#demo-note').textContent = t('sp_demoNote', { pin: demo.pin });
    $('#demo').innerHTML = demo.sellers.map((s) => `<button type="button" class="s-chip" data-demo="${esc(s.phone)}"><span class="w-av" aria-hidden="true">${esc([...s.name][0] ?? '')}</span><span>${esc(s.name)}</span></button>`).join('');
  }
  if (!me) return;
  const { seller, orders, ledger } = me;
  $('#seller-name').textContent = seller.name;
  $$('.w-who').forEach((el) => { el.querySelector('.w-av').textContent = [...seller.name][0] ?? ''; el.querySelector('.w-who-name').textContent = seller.name; el.title = seller.name; });
  $('#alerts').hidden = alertsOn;
  if (alertsOn && !$('.s-alerts-on')) $('#alerts').insertAdjacentHTML('afterend', `<span class="s-alerts-on"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5 9-10"/></svg>${esc(t('sp_alertsReady'))}</span>`);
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
      <div class="muted">${esc(o.items.map((i) => `${i.name}\u00a0×\u00a0${i.qty}`).join(', '))}</div>
      <div class="muted">${esc(t(o.pay === 'upi' ? 'payUpi' : 'payCod'))} · ${esc(when)} · ${esc(t(`supplyStatus_${o.status}`))}${o.said ? ` · “${esc(o.said)}”` : ''}</div>
      <div class="s-actions">${step.map(([to, label, cls]) => `<button type="button" class="btn small ${cls}" data-move="${o.id}" data-to="${to}">${esc(t(label))}</button>`).join('')}
        ${o.shopPhone ? `<a class="btn small" href="tel:+91${esc(String(o.shopPhone).replace(/\D/g, '').slice(-10))}">${esc(t('sp_call'))} ${esc(fmtPhone(o.shopPhone))}</a>` : ''}</div>
    </div>`;
  };
  const col = (list) => (list.length ? list.map(card).join('') : `<p class="muted">${esc(t('sp_none'))}</p>`);
  const lists = {
    new: orders.filter((o) => o.status === 'placed'),
    going: orders.filter((o) => ['accepted', 'out'].includes(o.status)),
    done: orders.filter((o) => ['delivered', 'cancelled'].includes(o.status)).slice(0, 20),
  };
  for (const [k, list] of Object.entries(lists)) {
    $(`#col-${k}`).innerHTML = col(list);
    $(`#n-${k}`).textContent = String(list.length);
    $(`#n-${k}`).classList.toggle('on', k === 'new' && list.length > 0);
  }
}

async function refresh() {
  try { me = await call('GET', '/api/supplier'); } catch { me = null; }
  if (me) announceNew();
  render();
}

// Menus open and close from their button; Escape closes them and gives the focus back
function toggleMenu(menu, btn, open) {
  const m = $(menu); const b = $(btn);
  const show = open ?? m.hidden;
  m.hidden = !show;
  b.setAttribute('aria-expanded', String(show));
  if (show && menu === '#langs') m.querySelector('[aria-pressed="true"]')?.focus();
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('#langs').hidden) { toggleMenu('#langs', '#lang-btn', false); $('#lang-btn').focus(); }
  if (!$('#sheet').hidden) { toggleMenu('#sheet', '#menu-btn', false); $('#menu-btn').focus(); }
});
// Up and down move through the languages
$('#langs').addEventListener('keydown', (e) => {
  if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
  e.preventDefault();
  const items = $$('#langs button');
  const at = items.indexOf(document.activeElement);
  items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
});
// The bar gets a line under it once the page is scrolled
const onScroll = () => $('#nav').classList.toggle('scrolled', scrollY > 8);
addEventListener('scroll', onScroll, { passive: true });
onScroll();
$('#signin').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  $('#error').textContent = '';
  try { me = await call('POST', '/api/supplier/session', { phone: f.phone.value, pin: f.pin.value }); seen = null; announceNew(); render(); } catch (err) {
    $('#error').textContent = err.body?.error === 'signin_locked' ? t('sp_locked', { minutes: Math.ceil((err.body.seconds ?? 600) / 60) }) : t('sp_wrong');
  }
});
document.addEventListener('click', async (e) => {
  // The language menu and the phone menu; the choice is kept under the same 'lang' as the rest of the site
  const langBtn = e.target.closest('[data-lang]');
  if (langBtn) { lang = langBtn.dataset.lang; remember('lang', lang); toggleMenu('#langs', '#lang-btn', false); render(); $('#lang-btn').focus(); return; }
  if (e.target.closest('#lang-btn')) { toggleMenu('#langs', '#lang-btn'); return; }
  if (e.target.closest('#menu-btn')) { toggleMenu('#sheet', '#menu-btn'); return; }
  if (!e.target.closest('#langs')) toggleMenu('#langs', '#lang-btn', false);
  if (e.target.closest('#sheet a, #sheet button')) toggleMenu('#sheet', '#menu-btn', false);
  // Sign in, from the bar: straight to the form
  if (e.target.closest('#nav-signin, #sheet-signin')) {
    const f = $('#signin').elements;
    f.phone.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'center' });
    (f.phone.value ? f.pin : f.phone).focus({ preventScroll: true });
    return;
  }
  const d = e.target.closest('[data-demo]');
  if (d) { $('#signin').elements.phone.value = d.dataset.demo; $('#signin').elements.pin.value = demo.pin; $('#signin').requestSubmit(); return; }
  const m = e.target.closest('[data-move]');
  if (m) {
    m.disabled = true;
    try { me = await call('PATCH', `/api/supplier/orders/${Number(m.dataset.move)}`, { status: m.dataset.to }); } catch { await refresh(); }
    render();
    return;
  }
  if (e.target.closest('#signout, #nav-signout, #sheet-signout')) { await call('DELETE', '/api/supplier/session', {}).catch(() => {}); me = null; seen = null; document.title = TITLE; render(); }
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
