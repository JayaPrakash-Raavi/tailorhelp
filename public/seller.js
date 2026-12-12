// The partner sellers' page: sign up (at /suppliers/signup) or sign in, set the price list shops order from,
// take up the orders VyapariHelp shops send, deliver them, and see the month's sales and the commission owed
// to VyapariHelp on them. A new seller waits for VyapariHelp's approval before any shop sees them.
import { LANGS, LANG_KEYS, t as translate } from './i18n.js';
import { bizIcon } from './biz-icons.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const remember = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { /* private window */ } return null; };
let lang = LANGS[remember('lang')] ? remember('lang') : 'en';
const t = (key, params) => translate(lang, key, params);
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const fmtPhone = (p) => { const d = String(p ?? '').replace(/\D/g, '').slice(-10); return d.length === 10 ? `${d.slice(0, 5)} ${d.slice(5)}` : d; };
const smooth = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth');
let me = null;
let demo = null;
let kinds = []; // the kinds of shop, from /api/businesses: a seller picks the ones they supply
// The seller's price list, as being edited: { businesses, items: [{ id, key, price, business, own, on, names, name, unit, priceText }] }
let PL = null;
let pricesOpen = null; // shown on the board: at first for a seller still waiting for approval, then by "My price list"
// New-order alerts: the orders already seen, and whether the seller turned sound and notifications on
let seen = null;
let fresh = new Set();
let alertsOn = false;
let audio = null;
const TITLE = document.title;
const SIGNUP_PATH = '/suppliers/signup';
const HOME_PATH = '/suppliers';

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
      try { new Notification(t('sp_newOrder', { shop: o.shopName, amount: money(o.total) }), { body: o.items.map((i) => `${i.name} × ${i.qty}`).join(', '), icon: '/icon-192.png', tag: `order-${o.id}` }); } catch { /* not allowed here */ }
    }
  }
}

async function call(method, path, body) {
  const res = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error ?? res.status), { status: res.status, body: out });
  return out;
}

const kindName = (key) => { const b = kinds.find((k) => k.key === key); return b ? (b.name[lang] ?? b.name.en) : key; };
const ICONS = {
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  ban: '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
};
const icon = (name, size = 22) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;

function render() {
  document.documentElement.lang = lang;
  // The language menu, as on the front door: each language in its own script, with its English name beside it
  $('#langs').setAttribute('aria-label', t('sp_navLanguage'));
  $('#langs').innerHTML = LANG_KEYS.map((k) => `<button type="button" data-lang="${k}" lang="${k}" aria-pressed="${k === lang}">${esc(LANGS[k].label)}<small>${esc(LANGS[k].english)}</small></button>`).join('');
  $('#lang-name').textContent = LANGS[lang].label;
  $('#lang-btn').setAttribute('aria-label', `${t('sp_navLanguage')}: ${LANGS[lang].english}`);
  $$('[data-s]').forEach((el) => { el.textContent = t(el.dataset.s); });
  $$('[data-label]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.label)); });
  $('#signed-out').hidden = Boolean(me);
  $('#signed-in').hidden = !me;
  const pct = me?.ledger.pct ?? demo?.commissionPct ?? 5; // what a new seller agrees to is the server's own figure
  $('#lede').textContent = t('sp_lede', { pct });
  $('#get3d').textContent = t('sp_get3d', { pct });
  $('#agree-text').textContent = t('sp_fAgree', { pct });
  renderKinds();
  // The bar: signed out, ways to sign up and in; signed in, who is signed in and a way out
  for (const id of ['#nav-signin', '#sheet-signin', '#nav-signup', '#sheet-signup']) $(id).hidden = Boolean(me);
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
  // Waiting for VyapariHelp, or not approved: said at the top; approved sellers just get on with it
  const status = seller.status ?? 'approved';
  $('#seller-status').className = `s-status ${status}`;
  $('#seller-status').textContent = status === 'approved' ? '' : t(`sp_status_${status}`);
  $('#status-banner').hidden = status === 'approved';
  $('#status-banner').classList.toggle('no', status === 'rejected');
  $('#status-ico').innerHTML = icon(status === 'rejected' ? 'ban' : 'clock');
  $('#status-title').textContent = status === 'approved' ? '' : t(status === 'rejected' ? 'sp_rejectedTitle' : 'sp_pendingTitle');
  $('#status-text').textContent = status === 'approved' ? '' : t(status === 'rejected' ? 'sp_rejectedText' : 'sp_pendingText');
  $('#prices').hidden = !pricesOpen;
  $('#price-btn').setAttribute('aria-expanded', String(Boolean(pricesOpen)));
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
      <div class="muted">${esc(o.items.map((i) => `${i.name} × ${i.qty}`).join(', '))}</div>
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

// ---------------------------------------------------------------- signing up
// The kinds of shop to pick from, each with its drawing; what is ticked stays ticked when the language changes
function renderKinds() {
  const grid = $('#kind-grid');
  const ticked = new Set($$('#kind-grid input:checked').map((i) => i.value));
  grid.innerHTML = kinds.map((b) => `<label class="s-kind"><input type="checkbox" name="businesses" value="${esc(b.key)}"${ticked.has(b.key) ? ' checked' : ''}>${bizIcon(b.key)}<span>${esc(b.name[lang] ?? b.name.en)}</span></label>`).join('');
}

// Signing up is a window with its own address, /suppliers/signup: Back closes it, and a link to it opens it
let signupPushed = false; // opened by a tap on this page (so Back is the way to close it), not by arriving at the address
function route() {
  const dlg = $('#signup-dlg');
  if (location.pathname === SIGNUP_PATH) {
    if (me) { history.replaceState(null, '', HOME_PATH + location.search); signupPushed = false; if (dlg.open) dlg.close(); return; }
    toggleMenu('#sheet', '#menu-btn', false);
    if (!dlg.open) { dlg.showModal(); $('#signup-body').scrollTop = 0; }
    $('#signup-form').elements.name.focus();
  } else {
    signupPushed = false;
    if (dlg.open) dlg.close();
  }
}
function openSignup() {
  if (location.pathname !== SIGNUP_PATH) { history.pushState(null, '', SIGNUP_PATH + location.search); signupPushed = true; }
  route();
}
function closeSignup() {
  if (location.pathname !== SIGNUP_PATH) { $('#signup-dlg').close(); return; }
  if (signupPushed) history.back(); // back to where it was opened from
  else { history.replaceState(null, '', HOME_PATH + location.search); route(); }
}
addEventListener('popstate', route);
$('#signup-dlg').addEventListener('cancel', (e) => { e.preventDefault(); closeSignup(); }); // Escape
$('#signup-dlg').addEventListener('click', (e) => { if (e.target === $('#signup-dlg')) closeSignup(); }); // a tap outside
$('#signup-close').addEventListener('click', closeSignup);
$('#signup-cancel').addEventListener('click', closeSignup);
// On a phone the keyboard covers half the screen: the field being typed in is brought into view above it
$('#signup-body').addEventListener('focusin', (e) => {
  if (!matchMedia('(max-width: 600px)').matches || !e.target.matches('input')) return;
  setTimeout(() => e.target.scrollIntoView({ block: 'center', behavior: smooth() }), 320);
});

const SIGNUP_FIELDS = ['name', 'ownerName', 'phone', 'area', 'pin', 'pinAgain', 'businesses', 'upi', 'agree'];
const SIGNUP_ERRORS = { name: 'sp_errName', ownerName: 'sp_errOwner', phone: 'sp_errPhone', area: 'sp_errArea', pin: 'sp_errPin', pinAgain: 'sp_errPinAgain', businesses: 'sp_errKinds', upi: 'sp_errUpi', agree: 'sp_errAgree' };
const fieldBox = (k) => (k === 'businesses' ? $('#kinds') : k === 'agree' ? $('#agree-box') : $('#signup-form').elements[k]);
function showSignupErrors(errs, summary = t('sp_errFix')) {
  for (const k of SIGNUP_FIELDS) {
    const box = fieldBox(k);
    if (errs[k]) box.setAttribute('aria-invalid', 'true'); else box.removeAttribute('aria-invalid');
    $(`#e-${k}`).textContent = errs[k] ? t(errs[k]) : '';
  }
  $('#signup-error').textContent = Object.keys(errs).length ? summary : '';
  const first = SIGNUP_FIELDS.find((k) => errs[k]);
  if (!first) return;
  const el = first === 'businesses' ? $('#kind-grid input') : first === 'agree' ? $('#agree-box input') : fieldBox(first);
  el?.focus();
  el?.scrollIntoView({ block: 'center', behavior: smooth() });
}
// What is wrong, in the seller's language, before anything is sent
function signupProblems(f) {
  const errs = {};
  const text = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
  if (text(f.name.value).length < 2) errs.name = SIGNUP_ERRORS.name;
  if (text(f.ownerName.value).length < 2) errs.ownerName = SIGNUP_ERRORS.ownerName;
  if (!/^[6-9]\d{9}$/.test(f.phone.value.replace(/\D/g, '').slice(-10)) || f.phone.value.replace(/\D/g, '').length < 10) errs.phone = SIGNUP_ERRORS.phone;
  if (text(f.area.value).length < 2) errs.area = SIGNUP_ERRORS.area;
  if (!/^\d{4,8}$/.test(f.pin.value)) errs.pin = SIGNUP_ERRORS.pin;
  else if (f.pinAgain.value !== f.pin.value) errs.pinAgain = SIGNUP_ERRORS.pinAgain;
  if (!$$('#kind-grid input:checked').length) errs.businesses = SIGNUP_ERRORS.businesses;
  const upi = f.upi.value.replace(/\s/g, '');
  if (upi && !/^[a-z0-9][a-z0-9._-]{1,255}@[a-z][a-z0-9]{1,63}$/i.test(upi)) errs.upi = SIGNUP_ERRORS.upi;
  if (!f.agree.checked) errs.agree = SIGNUP_ERRORS.agree;
  return errs;
}
$('#signup-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  const errs = signupProblems(f);
  if (Object.keys(errs).length) { showSignupErrors(errs); return; }
  showSignupErrors({});
  const btn = $('#signup-submit');
  btn.disabled = true;
  try {
    const out = await call('POST', '/api/suppliers', {
      name: f.name.value, ownerName: f.ownerName.value, phone: f.phone.value, area: f.area.value, pin: f.pin.value, pinAgain: f.pinAgain.value,
      businesses: $$('#kind-grid input:checked').map((i) => i.value), upi: f.upi.value.replace(/\s/g, ''), agree: f.agree.checked,
    });
    const { priceList: list, ...state } = out;
    me = state; seen = null; announceNew();
    PL = shapePrices(list);
    pricesOpen = true;
    history.replaceState(null, '', HOME_PATH + location.search);
    signupPushed = false;
    $('#signup-dlg').close();
    e.target.reset();
    render();
    renderPrices();
    $('#price-msg').classList.remove('bad');
    $('#price-msg').textContent = t('sp_signedUp');
    $('#prices').scrollIntoView({ behavior: smooth(), block: 'start' });
    $('#prices-title').focus({ preventScroll: true });
  } catch (err) {
    const b = err.body ?? {};
    if (err.status === 409) {
      showSignupErrors({ phone: 'sp_errTaken' }, t('sp_errTaken'));
      $('#signup-error').insertAdjacentHTML('beforeend', ` <button type="button" class="btn small" id="signin-instead">${esc(t('sp_signin'))}</button>`);
    } else if (err.status === 400 && Array.isArray(b.fields)) {
      showSignupErrors(Object.fromEntries(b.fields.filter((k) => SIGNUP_ERRORS[k]).map((k) => [k, SIGNUP_ERRORS[k]])));
    } else if (err.status === 429) {
      showSignupErrors({}); $('#signup-error').textContent = t('sp_locked', { minutes: Math.ceil((b.seconds ?? 600) / 60) });
    } else {
      showSignupErrors({}); $('#signup-error').textContent = t('sp_errNet');
    }
  }
  btn.disabled = false;
});
// A field put right loses its mark as soon as it is changed
$('#signup-form').addEventListener('input', (e) => {
  const k = e.target.name === 'businesses' ? 'businesses' : e.target.name;
  if (!SIGNUP_ERRORS[k]) return;
  fieldBox(k).removeAttribute('aria-invalid');
  $(`#e-${k}`).textContent = '';
});

// ---------------------------------------------------------------- the seller's price list
// "Black thread (reel)" -> name "Black thread", unit "reel"
const splitName = (n) => { const m = String(n ?? '').match(/^(.*?)\s*[(（]([^)）]+)[)）]\s*$/); return m ? { name: m[1], unit: m[2] } : { name: String(n ?? ''), unit: '' }; };
function shapePrices(list) {
  if (!list) return null;
  return { businesses: list.businesses ?? [], items: list.items.map((it) => ({ ...it, ...(it.own ? splitName(it.names.en) : {}), priceText: String(it.price) })) };
}
async function loadPrices() {
  try { PL = shapePrices(await call('GET', '/api/supplier/price-list')); } catch { PL = null; }
  renderPrices();
}
const itemName = (it) => splitName(it.names?.[lang] || it.names?.en || '');
function countPrices() {
  if (!PL) return;
  $('#price-count').textContent = t('sp_priceCount', { on: PL.items.filter((it) => it.on).length, all: PL.items.length });
}
function renderPrices() {
  if (!PL) { $('#price-groups').innerHTML = ''; return; }
  const several = PL.businesses.length > 1;
  const first = PL.businesses[0] ?? '';
  const usualRow = (it) => {
    const i = PL.items.indexOf(it);
    const { name, unit } = itemName(it);
    return `<div class="s-pr${it.on ? '' : ' off'}" data-i="${i}">
      <label class="s-pr-on"><input type="checkbox" data-f="on"${it.on ? ' checked' : ''}><span class="s-pr-name"><strong>${esc(name)}</strong>${unit ? `<small>${esc(unit)}</small>` : ''}</span></label>
      <span class="s-money"><span aria-hidden="true">₹</span><input type="text" inputmode="numeric" maxlength="8" data-f="price" value="${esc(it.priceText)}" aria-label="${esc(t('sp_pricePrice', { item: name }))}"></span>
    </div>`;
  };
  const ownRow = (it) => {
    const i = PL.items.indexOf(it);
    const label = it.name || t('sp_priceItemName');
    return `<div class="s-pr own${it.on ? '' : ' off'}" data-i="${i}">
      <input type="checkbox" data-f="on"${it.on ? ' checked' : ''} aria-label="${esc(t('sp_priceSell', { item: label }))}">
      <input type="text" class="s-n" data-f="name" maxlength="60" value="${esc(it.name)}" aria-label="${esc(t('sp_priceItemName'))}">
      <input type="text" class="s-u" data-f="unit" maxlength="24" value="${esc(it.unit)}" aria-label="${esc(t('sp_priceUnit'))}" placeholder="${esc(t('sp_priceUnit'))}">
      <span class="s-money"><span aria-hidden="true">₹</span><input type="text" inputmode="numeric" maxlength="8" data-f="price" value="${esc(it.priceText)}" aria-label="${esc(t('sp_pricePrice', { item: label }))}"></span>
      <button type="button" class="s-rm" data-remove="${i}" aria-label="${esc(t('sp_priceRemove', { item: label }))}">${icon('x', 18)}</button>
      ${several && it.business ? `<small class="s-kindtag">${esc(kindName(it.business))}</small>` : ''}
    </div>`;
  };
  const groups = (PL.businesses.length ? PL.businesses : ['']).map((k) => {
    const list = PL.items.filter((it) => !it.own && (it.business === k || (!it.business && k === first)));
    return `<div class="s-group"><h3>${bizIcon(k)}<span>${esc(kindName(k))}</span></h3>${list.length ? list.map(usualRow).join('') : `<p class="muted">${esc(t('sp_priceNoUsual'))}</p>`}</div>`;
  });
  const own = PL.items.filter((it) => it.own);
  if (own.length) groups.push(`<div class="s-group"><h3><span>${esc(t('sp_priceOwnHead'))}</span></h3>${own.map(ownRow).join('')}</div>`);
  $('#price-groups').innerHTML = groups.join('');
  // An item of their own can be for one of their kinds of shop, or all of them
  $('#add-kind-field').hidden = !several;
  $('#price-add').classList.toggle('kinds', several);
  const sel = $('#price-add').elements.addKind;
  const was = sel.value;
  sel.innerHTML = [`<option value="">${esc(t('sp_priceAllKinds'))}</option>`, ...PL.businesses.map((k) => `<option value="${esc(k)}">${esc(kindName(k))}</option>`)].join('');
  sel.value = was;
  $('#price-add').elements.addUnit.placeholder = t('sp_priceUnitHint');
  countPrices();
}
const priceOk = (v) => /^\d{1,8}$/.test(String(v).trim()) && Number(v) >= 1;
$('#price-groups').addEventListener('input', (e) => {
  const row = e.target.closest('[data-i]');
  if (!row || !PL) return;
  const it = PL.items[Number(row.dataset.i)];
  const f = e.target.dataset.f;
  if (f === 'price') it.priceText = e.target.value;
  if (f === 'name') it.name = e.target.value;
  if (f === 'unit') it.unit = e.target.value;
  if (f === 'on') { it.on = e.target.checked; row.classList.toggle('off', !it.on); countPrices(); }
  e.target.removeAttribute('aria-invalid');
  $('#price-msg').textContent = '';
});
$('#price-groups').addEventListener('click', (e) => {
  const rm = e.target.closest('[data-remove]');
  if (!rm || !PL) return;
  PL.items.splice(Number(rm.dataset.remove), 1);
  renderPrices();
  $('#price-add').elements.addName.focus();
});
function addOwnItem() {
  const f = $('#price-add').elements;
  const name = f.addName.value.replace(/[()]/g, '').replace(/\s+/g, ' ').trim();
  const ok = name.length >= 2;
  const priced = priceOk(f.addPrice.value);
  f.addName.setAttribute('aria-invalid', String(!ok));
  f.addPrice.setAttribute('aria-invalid', String(!priced));
  if (!ok || !priced) {
    $('#price-msg').classList.add('bad');
    $('#price-msg').textContent = t('sp_priceAddBad');
    (ok ? f.addPrice : f.addName).focus();
    return;
  }
  PL.items.push({ own: true, on: true, name, unit: f.addUnit.value.replace(/[()]/g, '').trim(), priceText: String(Number(f.addPrice.value)), business: f.addKind.value, names: { en: name } });
  f.addName.value = ''; f.addUnit.value = ''; f.addPrice.value = '';
  renderPrices();
  $('#price-msg').classList.remove('bad');
  $('#price-msg').textContent = t('sp_priceAdded', { item: name });
  f.addName.focus();
}
$('#price-add-btn').addEventListener('click', addOwnItem);
$('#price-add').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); addOwnItem(); } });
$('#price-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!PL) return;
  // Every row needs a price (and an own item a name); the first one that does not is pointed out
  let firstBad = null;
  for (const row of $$('#price-groups [data-i]')) {
    const it = PL.items[Number(row.dataset.i)];
    const bad = [!priceOk(it.priceText) && row.querySelector('[data-f="price"]'), it.own && it.name.trim().length < 2 && row.querySelector('[data-f="name"]')].filter(Boolean);
    for (const el of row.querySelectorAll('input[type="text"]')) el.setAttribute('aria-invalid', String(bad.includes(el)));
    firstBad ??= bad[0] ?? null;
  }
  const msg = $('#price-msg');
  if (firstBad) { msg.classList.add('bad'); msg.textContent = t('sp_priceBad'); firstBad.focus(); return; }
  const btn = $('#price-save');
  btn.disabled = true;
  try {
    const out = await call('PUT', '/api/supplier/price-list', { items: PL.items.map((it) => (it.id
      ? { id: it.id, price: Number(it.priceText), on: it.on, ...(it.own ? { name: it.name, unit: it.unit } : {}) }
      : { name: it.name, unit: it.unit, price: Number(it.priceText), on: it.on, business: it.business })) });
    PL = shapePrices(out);
    renderPrices();
    msg.classList.remove('bad');
    msg.textContent = t('sp_priceSaved', { n: PL.items.filter((it) => it.on).length });
  } catch (err) {
    msg.classList.add('bad');
    msg.textContent = err.status === 400 ? t('sp_priceBad') : t('sp_errNet');
  }
  btn.disabled = false;
});

async function refresh() {
  try { me = await call('GET', '/api/supplier'); } catch { me = null; }
  remember('sellerSignedIn', me ? '1' : '0'); // the next visit sketches the board, or the page for signing in
  if (me) announceNew();
  await openBoard();
  render();
}
// Signed in: a seller who is not approved yet starts with their price list open
async function openBoard() {
  if (!me) { PL = null; pricesOpen = null; return; }
  if (pricesOpen === null) pricesOpen = me.seller.status !== 'approved';
  if (pricesOpen && !PL) await loadPrices();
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
  try { me = await call('POST', '/api/supplier/session', { phone: f.phone.value, pin: f.pin.value }); seen = null; announceNew(); pricesOpen = null; PL = null; await openBoard(); render(); renderPrices(); } catch (err) {
    $('#error').textContent = err.body?.error === 'signin_locked' ? t('sp_locked', { minutes: Math.ceil((err.body.seconds ?? 600) / 60) }) : t('sp_wrong');
  }
});
document.addEventListener('click', async (e) => {
  // The language menu and the phone menu; the choice is kept under the same 'lang' as the rest of the site
  const langBtn = e.target.closest('[data-lang]');
  if (langBtn) { lang = langBtn.dataset.lang; remember('lang', lang); toggleMenu('#langs', '#lang-btn', false); render(); renderPrices(); $('#lang-btn').focus(); return; }
  if (e.target.closest('#lang-btn')) { toggleMenu('#langs', '#lang-btn'); return; }
  if (e.target.closest('#menu-btn')) { toggleMenu('#sheet', '#menu-btn'); return; }
  if (!e.target.closest('#langs')) toggleMenu('#langs', '#lang-btn', false);
  if (e.target.closest('#sheet a, #sheet button')) toggleMenu('#sheet', '#menu-btn', false);
  // Becoming a partner seller, from the bar, the hero, the sign-in card or the footer: the sign-up window
  const a = e.target.closest(`a[href="${SIGNUP_PATH}"]`);
  if (a && !(e.button > 0 || e.metaKey || e.ctrlKey || e.shiftKey)) { e.preventDefault(); openSignup(); return; }
  // Sign in, from the bar (or from "this number is already a seller"): straight to the form
  if (e.target.closest('#nav-signin, #sheet-signin, #signin-instead')) {
    const f = $('#signin').elements;
    if (e.target.closest('#signin-instead')) { f.phone.value = $('#signup-form').elements.phone.value; history.replaceState(null, '', HOME_PATH + location.search); signupPushed = false; $('#signup-dlg').close(); }
    f.phone.scrollIntoView({ behavior: smooth(), block: 'center' });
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
  // My price list: opened under the seller's name, and closed again from the same button
  if (e.target.closest('#price-btn')) {
    pricesOpen = !pricesOpen;
    if (pricesOpen && !PL) await loadPrices();
    render();
    if (pricesOpen) { $('#prices').scrollIntoView({ behavior: smooth(), block: 'start' }); $('#prices-title').focus({ preventScroll: true }); }
    return;
  }
  if (e.target.closest('#signout, #nav-signout, #sheet-signout')) { await call('DELETE', '/api/supplier/session', {}).catch(() => {}); me = null; seen = null; PL = null; pricesOpen = null; document.title = TITLE; render(); renderPrices(); }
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

$('#sk-status').textContent = t('loading'); // skeleton loading: said once while the page's data comes
[demo, kinds] = await Promise.all([
  call('GET', '/api/supplier/demo-accounts').catch(() => null),
  call('GET', '/api/businesses').then((r) => r.businesses).catch(() => []),
]);
await refresh();
renderPrices();
route();
document.documentElement.dataset.ready = '1'; // drawn: for the browser test
window.skDone?.(); // and the skeletons go (seller.html)
// New orders (and VyapariHelp's approval) arrive without a reload, also while the page is in the background
setInterval(() => { if (me) refresh(); }, 10000);
