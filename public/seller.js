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
    return `<div class="s-order">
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
  try { me = await call('GET', '/api/seller/me'); } catch { me = null; }
  render();
}

$('#lang').addEventListener('change', (e) => { lang = e.target.value; remember('lang', lang); render(); });
$('#signin').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  $('#error').textContent = '';
  try { me = await call('POST', '/api/seller/signin', { phone: f.phone.value, pin: f.pin.value }); render(); } catch (err) {
    $('#error').textContent = err.body?.error === 'signin_locked' ? t('sp_locked', { minutes: Math.ceil((err.body.seconds ?? 600) / 60) }) : t('sp_wrong');
  }
});
document.addEventListener('click', async (e) => {
  const d = e.target.closest('[data-demo]');
  if (d) { $('#signin').elements.phone.value = d.dataset.demo; $('#signin').elements.pin.value = demo.pin; $('#signin').requestSubmit(); return; }
  const m = e.target.closest('[data-move]');
  if (m) {
    m.disabled = true;
    try { me = await call('POST', '/api/seller/move', { id: Number(m.dataset.move), status: m.dataset.to }); } catch { await refresh(); }
    render();
    return;
  }
  if (e.target.closest('#signout')) { await call('POST', '/api/seller/signout', {}).catch(() => {}); me = null; render(); }
});

try { demo = await call('GET', '/api/seller/demo'); } catch { demo = null; }
await refresh();
// New orders arrive without a reload
setInterval(() => { if (me && document.visibilityState === 'visible') refresh(); }, 15000);
