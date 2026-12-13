// The door of the app, in two pages served from welcome.html: the home page (/, and the /signin and /signup
// windows over it), which tells what the app does; and the businesses (/businesses), where a visitor finds
// their kind of shop (by typing or saying it) and opens a shop for it or tries its demo, and an owner adds
// another. Both have the same bar, language menu, footer and sign-in and sign-up windows. In eleven languages.
import { LANGS, LANG_KEYS } from './i18n.js';
import { WELCOME_MORE } from './i18n-more.js';
import { W as WORDS } from './welcome-text.js';
import { bizIcon } from './biz-icons.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const remember = (k, v) => {
  try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { /* private window */ }
  return null;
};

// Every language has its set: the first five written in welcome-text.js, the newer ones made by
// scripts/translate.mjs (i18n-more.js). A word missing in a language falls back to English.
const W = Object.fromEntries(LANG_KEYS.map((k) => [k, { ...(WELCOME_MORE[k] ?? {}), ...(WORDS[k] ?? {}) }]));

// Which page this is (the server sets it), and the address the sign-in and sign-up windows close back to
const PAGE = document.documentElement.dataset.page === 'businesses' ? 'businesses' : 'home';
const HOME = PAGE === 'businesses' ? '/businesses' : '/';
// An old link to the businesses on the home page (/#businesses) now goes to their own page
const toBusinesses = () => { if (PAGE === 'home' && location.hash === '#businesses') location.replace(`/businesses${location.search}`); };
toBusinesses();
addEventListener('hashchange', toBusinesses);
// The home page shows a few kinds of shop, and leads to all of them
const TEASER = ['tailor', 'kirana', 'mechanic', 'dairy', 'tiffin', 'pharmacy', 'salon', 'mobile'];

const query = new URLSearchParams(location.search);
const browserLang = () => { const l = String(navigator.language ?? '').slice(0, 2).toLowerCase(); return LANGS[l] ? l : 'en'; };
let lang = LANGS[query.get('lang')] ? query.get('lang') : LANGS[remember('lang')] ? remember('lang') : browserLang();
let businesses = [];
let chosen = null;
let matched = null; // the business last said, marked on the page
let me = null;

const w = (key, params = {}) => String(W[lang][key] ?? W.en[key] ?? key).replace(/\{(\w+)\}/g, (m, k) => params[k] ?? '');
const signedIn = () => Boolean(me?.shop);
const isOwner = () => signedIn() && !me.shop.demo; // in a demo shop the page is still the way to sign up for real
const setText = (sel, text) => { const el = $(sel); if (el) el.textContent = text; };
const show = (sel, on) => { const el = $(sel); if (el) el.hidden = !on; };

function render() {
  document.documentElement.lang = lang;
  // The language menu: each language in its own script, with its English name beside it
  $('#langs').setAttribute('aria-label', w('navLanguage'));
  $('#langs').innerHTML = LANG_KEYS.map((k) => `<button type="button" data-lang="${k}" lang="${k}" aria-pressed="${k === lang}">${esc(LANGS[k].label)}<small>${esc(LANGS[k].english)}</small></button>`).join('');
  $('#lang-name').textContent = LANGS[lang].label;
  $('#lang-btn').setAttribute('aria-label', `${w('navLanguage')}: ${LANGS[lang].english}`);
  setText('#mock-av', [...w('mockCustomer')][0] ?? '');
  if ($('#hero-title')) $('#hero-title').innerHTML = w('heroTitle'); // our own text, with one <em>
  setText('#hero-sub', w('heroSub'));
  $$('[data-w]').forEach((el) => { el.textContent = w(el.dataset.w); });
  // The page being looked at is marked in the bar, the phone menu and the footer
  $$('[data-nav]').forEach((a) => { if (a.dataset.nav === PAGE) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (PAGE === 'home') renderKinds(); else renderGrid();
  renderPicker();
  renderDemoList();
  $$('.w-x').forEach((b) => b.setAttribute('aria-label', w('close')));
  $('#pick-find').placeholder = w('findHint');
  if ($('#biz-find')) $('#biz-find').placeholder = w('bizFindHint');
  const owner = isOwner();
  // Signing up: Sign up in the bar (until a shop is open, when the bar leads back to it), the phone menu, the
  // hero, the sign-in card and the footer; an owner already has a shop, so they see Add a business instead
  $('#nav-signup').hidden = signedIn();
  $('#sheet-signup').hidden = owner;
  $$('.w-foot-signup, .w-su-signin-line').forEach((a) => { a.hidden = owner; });
  $('#pick-step').textContent = owner ? '' : w('stepOf', { n: 1 });
  $('#form-step').textContent = owner ? '' : w('stepOf', { n: 2 });
  $('#continue').hidden = !signedIn();
  // The bar's ways in: signed in, straight back to the shop; otherwise sign in, or a demo with no sign-up
  $('#nav-go').hidden = !signedIn();
  $('#nav-demo').hidden = signedIn();
  $('#nav-signin').hidden = owner;
  $('#sheet-demo').hidden = signedIn();
  $$('.w-sheet-signin').forEach((a) => { a.hidden = owner; });
  $('#signin-section').hidden = owner;
  show('#demo-row', !owner);
  // Signed in, / is the shop itself, so How it works is not offered from the businesses
  $$('.w-to-how').forEach((a) => { a.hidden = PAGE !== 'home' && signedIn(); });
  if (signedIn()) {
    $('#continue-text').textContent = w('continueTo', { shop: me.shop.name });
    $('#continue-go').textContent = w('goShop');
    $('#signout').textContent = w('signOut');
  }
  if (owner) {
    // Signed in already: choosing a business here adds it under the same mobile number
    if (PAGE === 'businesses') {
      $('#pick-title').textContent = w('addHero');
      $('#pick-sub').textContent = w('addNote', { phone: fmtPhone(me.phone) });
    }
    // The owner's other businesses, one tap away
    const others = (me.shops ?? []).filter((s) => !s.current);
    $('#continue-shops').hidden = !others.length;
    $('#continue-shops').innerHTML = others.map((s) => `<button type="button" class="btn w-shop-btn" data-open-shop="${s.id}">${bizIcon(s.business)}${esc(s.name)}</button>`).join('');
  }
  if (chosen) fillSignup();
}

// The home page's few kinds of shop: each leads to its card on /businesses
function renderKinds() {
  setText('#see-all-text', w('seeAll', { n: businesses.length || 15 }));
  const list = $('#kinds-list');
  if (!list || !businesses.length) return; // its skeleton stays until the businesses come
  list.innerHTML = TEASER.map((k) => businesses.find((b) => b.key === k)).filter(Boolean)
    .map((b) => `<li><a class="w-kind" href="/businesses?show=${esc(b.key)}"><span class="w-icon">${bizIcon(b.key)}</span><span>${esc(b.name[lang])}</span></a></li>`).join('');
}

// The businesses page: two groups, by how the shop works. Each business shows what its price list starts
// with, what it notes on an order, how its work goes, and the two ways to start: open a shop, or its demo.
// On a phone a card is short (what it is, the start of its price list, the two ways to start): what it notes
// and how its work goes are under "More about <business>", which is open from the start on a wider screen,
// and on the card shown from home (mark).
const money = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
const WIDE = matchMedia('(min-width: 701px)');
const CHEVRON = '<svg class="w-more-chev" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
function card(b, owner) {
  const id = `b-${b.key}`;
  const prices = (b.sample?.[lang] ?? b.sample?.en ?? []).map((x) => `<span>${esc(x.name)} <b>${money(x.price)}${x.unit ? `/${esc(x.unit)}` : ''}</b></span>`).join('');
  const notes = [...(b.measures ? [w('factMeasures')] : []), ...(b.details ?? []).map((d) => d.label?.[lang] ?? d.label?.en)].filter(Boolean);
  const flow = `${w(b.flow === 'job' ? 'flowJob' : 'flowSale')}${b.byMoney ? ` ${w('flowByMoney')}` : ''}`;
  return `<article class="w-card${b.key === matched ? ' match' : ''}" data-business="${esc(b.key)}" aria-labelledby="${id}">
    <div class="w-card-top"><span class="w-icon">${bizIcon(b.key)}</span><div><h3 id="${id}">${esc(b.name[lang])}</h3><p class="w-card-line">${esc(b.line?.[lang] ?? b.line?.en ?? '')}</p></div></div>
    <div class="w-facts">
      <dl><div><dt>${esc(w('factPrices'))}</dt><dd class="w-prices">${prices}</dd></div></dl>
      <details class="w-more"${WIDE.matches || b.key === matched ? ' open' : ''}><summary>${esc(w('moreAbout', { name: b.name[lang] }))}${CHEVRON}</summary>
        <dl>
          ${notes.length ? `<div><dt>${esc(w('factNotes'))}</dt><dd>${notes.map(esc).join(' · ')}</dd></div>` : ''}
          <div><dt>${esc(w('factFlow'))}</dt><dd>${esc(flow)}</dd></div>
        </dl>
      </details>
    </div>
    <div class="w-card-go">
      <button type="button" class="w-cta" data-choose="${esc(b.key)}" aria-describedby="${id}">${esc(w(owner ? 'addShop' : 'openThis'))}</button>
      ${owner ? '' : `<button type="button" class="w-ghost" data-demo="${esc(b.key)}" aria-describedby="${id}">${esc(w('tryThis'))}</button>`}
    </div>
  </article>`;
}
function renderGrid() {
  const grid = $('#grid');
  // (while the list is on its way, its skeleton stays: see the end of this file)
  if (!grid || (!businesses.length && grid.hasAttribute('aria-busy'))) return;
  const owner = isOwner();
  grid.innerHTML = [['job', 'groupJob'], ['sale', 'groupSale']].map(([flow, title]) => {
    const list = businesses.filter((b) => b.flow === flow);
    return list.length ? `<section class="w-group" aria-labelledby="g-${flow}"><h2 id="g-${flow}">${esc(w(title))}</h2><div class="w-list">${list.map((b) => card(b, owner)).join('')}</div></section>` : '';
  }).join('');
  filterGrid();
}
WIDE.addEventListener('change', renderGrid); // a phone turned, a window made wider: the cards open or close to suit
// Found by any part of its name, what it does, or what it sells, in any language
const fold = (x) => String(x ?? '').toLowerCase().normalize('NFC');
const haystack = (b) => fold([b.key, ...Object.values(b.name ?? {}), ...Object.values(b.line ?? {}),
  ...Object.values(b.sample ?? {}).flat().map((x) => x.name)].join(' '));
function filterGrid() {
  const input = $('#biz-find');
  if (!input) return 0;
  const words = fold(input.value).split(/[\s/,]+/).filter(Boolean);
  let shown = 0;
  for (const el of $$('#grid .w-card[data-business]')) {
    const b = businesses.find((x) => x.key === el.dataset.business);
    el.hidden = !b || !words.every((x) => haystack(b).includes(x));
    if (!el.hidden) shown++;
  }
  $$('#grid .w-group').forEach((g) => { g.hidden = !g.querySelector('.w-card:not([hidden])'); });
  $('#biz-empty').hidden = shown > 0 || !businesses.length;
  return shown;
}
// The business said or linked to: shown and marked on the page
function mark(key) {
  const el = () => $(`#grid .w-card[data-business="${CSS.escape(key)}"]`);
  if (!el()) return null;
  matched = key;
  if (el().hidden) { $('#biz-find').value = ''; filterGrid(); }
  $$('#grid .w-card.match').forEach((c) => c.classList.remove('match'));
  el().classList.add('match');
  el().querySelector('.w-more')?.setAttribute('open', ''); // all of it shown
  el().scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'center' });
  return el();
}

const fmtPhone = (p) => { const d = String(p ?? '').replace(/\D/g, '').slice(-10); return d.length === 10 ? `${d.slice(0, 5)} ${d.slice(5)}` : ''; };
function fillSignup() {
  const adding = Boolean(me?.shop && !me.shop.demo); // signed in: the number and PIN are known, only the new shop's name is asked
  $('#signup-demo').hidden = adding;
  $('#signup-title').innerHTML = `<span class="w-icon">${bizIcon(chosen.key)}</span><span>${esc(w(adding ? 'addTitle' : 'signupTitle', { business: chosen.name[lang] }))}</span>`;
  $('#signup-line').textContent = adding ? `${chosen.line[lang]} ${w('addNote', { phone: fmtPhone(me.phone) })}` : chosen.line[lang];
  const f = $('#signup-form').elements;
  for (const el of [f.phone, f.pin]) { el.closest('label').hidden = adding; el.disabled = adding; }
  $('#signup-form button[type=submit]').textContent = w(adding ? 'addShop' : 'openShop');
}

// The sign-up window's first step, when no business has been chosen yet: the fifteen, grouped as on the page,
// found by typing any part of the name in any language, or said, or tapped
function renderPicker() {
  const item = (b) => `<button type="button" class="w-pick-item" data-pick="${esc(b.key)}" aria-current="${b.key === chosen?.key}"><span class="w-icon">${bizIcon(b.key)}</span><span>${esc(b.name[lang])}</span></button>`;
  $('#pick-list').innerHTML = [['job', 'groupJob'], ['sale', 'groupSale']].map(([flow, title]) => {
    const list = businesses.filter((b) => b.flow === flow);
    return list.length ? `<div class="w-pick-group" role="group" aria-label="${esc(w(title))}"><h3 aria-hidden="true">${esc(w(title))}</h3><div class="w-pick-items">${list.map(item).join('')}</div></div>` : '';
  }).join('') + `<p class="w-pick-empty" id="pick-empty" hidden>${esc(w('noMatch'))}</p>`;
  filterPicker();
}
function filterPicker() {
  const words = fold($('#pick-find').value).split(/[\s/,]+/).filter(Boolean);
  let shown = 0;
  for (const btn of $$('#pick-list [data-pick]')) {
    const b = businesses.find((x) => x.key === btn.dataset.pick);
    const hay = fold([b.key, ...Object.values(b.name ?? {})].join(' '));
    btn.hidden = !words.every((x) => hay.includes(x));
    if (!btn.hidden) shown++;
  }
  $$('#pick-list .w-pick-group').forEach((g) => { g.hidden = !g.querySelector('[data-pick]:not([hidden])'); });
  if ($('#pick-empty')) $('#pick-empty').hidden = shown > 0;
}
// One window, two steps: which business, then the shop's name, number and PIN
function showStep(step) {
  const pick = step === 'pick';
  $('#signup-pick').hidden = !pick;
  $('#signup-form').hidden = pick;
  $('#signup').setAttribute('aria-labelledby', pick ? 'pick-dlg-title' : 'signup-title');
  $('#signup').classList.toggle('w-picking', pick);
}
function showPicker() {
  showStep('pick');
  $('#pick-heard').textContent = '';
  const dlg = $('#signup');
  if (!dlg.open) dlg.showModal();
  // The business chosen before keeps the focus; on a phone the keyboard would cover the list, so the window's
  // heading takes it there; with a keyboard and mouse, the search box
  const current = $('#pick-list [aria-current="true"]:not([hidden])');
  if (current) current.focus();
  else if (matchMedia('(pointer: coarse)').matches) { $('#pick-dlg-title').tabIndex = -1; $('#pick-dlg-title').focus(); }
  else $('#pick-find').focus();
}

function choose(key) {
  chosen = businesses.find((b) => b.key === key) ?? null;
  if (!chosen) return;
  fillSignup();
  $$('#pick-list [data-pick]').forEach((b) => b.setAttribute('aria-current', String(b.dataset.pick === key)));
  $('#signup-error').textContent = '';
  showStep('form');
  const dlg = $('#signup');
  if (!dlg.open) dlg.showModal();
  $('#signup-form [name=shopName]').focus();
}

async function post(path, body, method = 'POST') {
  const res = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error ?? String(res.status)), { body: out, status: res.status });
  return out;
}

function problem(e, form) {
  clearInvalid(form);
  const body = e.body ?? {};
  if (body.error === 'missing' && Array.isArray(body.fields)) {
    const first = ['shopName', 'phone', 'pin', 'business'].find((f) => body.fields.includes(f));
    body.fields.forEach((f) => form.elements[f]?.setAttribute('aria-invalid', 'true'));
    form.elements[first]?.focus();
    return w(`e_${first}`);
  }
  if (body.error === 'signin_locked') return w('e_signin_locked', { minutes: Math.max(1, Math.ceil((body.seconds ?? 60) / 60)) });
  if (body.error === 'phone_taken') return { html: `${esc(w('e_phone_taken'))}<button type="button" class="w-to-signin">${esc(w('signIn'))}</button>` };
  if (body.error === 'signin_wrong') ['phone', 'pin'].forEach((f) => form.elements[f]?.setAttribute('aria-invalid', 'true'));
  if (['signin_wrong', 'shop_exists', 'too_many_shops'].includes(body.error)) return w(`e_${body.error}`);
  if (body.error === 'signin_needed') { me = null; render(); }
  return w('e_other');
}

// A shop is opened (signed up, signed in, added or switched to): nothing of the one open before it may
// show in it, not the card left unsaved (its customer and item numbers are that shop's) nor the questions asked
const forgetCard = () => { try { sessionStorage.removeItem('draft'); sessionStorage.removeItem('askThread'); } catch { /* nothing kept */ } };
const enter = () => { remember('lang', lang); forgetCard(); location.href = '/'; };
const endDemo = () => { try { localStorage.removeItem('demoBusiness'); } catch { /* private window */ } };

async function submit(form, path, extra, errorEl) {
  const btn = form.querySelector('button[type=submit]');
  if (btn.disabled) return;
  btn.disabled = true;
  errorEl.textContent = '';
  try {
    const f = form.elements;
    await post(path, { ...(f.phone && !f.phone.disabled ? { phone: f.phone.value, pin: f.pin.value } : {}), ...extra() });
    if (path !== '/api/shops') endDemo(); // signed up or in for real: no demo to bring back
    enter();
  } catch (e) {
    const said = problem(e, form);
    if (said?.html) errorEl.innerHTML = said.html; else errorEl.textContent = said;
    describeInvalid(form, errorEl);
    btn.disabled = false;
  }
}

// "Kirana", "పాల బూత్", "बाइक मैकेनिक": the business whose name, in any language, was said.
function matchBusiness(text) {
  const said = ` ${String(text).toLowerCase().replace(/[.,!?/]/g, ' ').replace(/\s+/g, ' ')} `;
  let best = null;
  let bestScore = 0;
  for (const b of businesses) {
    const words = new Set(Object.values(b.name).flatMap((n) => n.toLowerCase().split(/[\s/]+/)).filter((x) => x.length >= 3 && !['shop', 'store', 'షాప్', 'దుకాణం', 'दुकान', 'கடை', 'ಅಂಗಡಿ', 'ಶಾಪ್', 'centre'].includes(x)));
    words.add(b.key);
    let score = 0;
    for (const x of words) if (said.includes(x)) score += x.length;
    if (score > bestScore) { best = b; bestScore = score; }
  }
  return best;
}

function listen(btn = $('#say'), heard = $('#heard')) {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) { heard.textContent = w('noSpeech'); return; }
  if (btn.classList.contains('listening')) return;
  const rec = new Recognition();
  rec.lang = LANGS[lang].speech;
  rec.interimResults = false;
  let text = '';
  btn.classList.add('listening');
  heard.textContent = w('listening');
  rec.onresult = (e) => { text = [...e.results].map((r) => r[0]?.transcript ?? '').join(' ').trim(); };
  rec.onerror = () => { /* handled when it ends */ };
  rec.onend = () => {
    btn.classList.remove('listening');
    const b = text ? matchBusiness(text) : null;
    if (!b) { heard.textContent = text ? `${w('heardAs', { text })} · ${w('notHeard')}` : w('notHeard'); return; }
    heard.textContent = w('heardAs', { text });
    if (PAGE === 'businesses') mark(b.key); // marked on the page too, under the window
    choose(b.key);
  };
  try { rec.start(); } catch { btn.classList.remove('listening'); heard.textContent = w('notHeard'); }
}

document.addEventListener('click', (e) => {
  const langBtn = e.target.closest('[data-lang]');
  if (langBtn) { lang = langBtn.dataset.lang; remember('lang', lang); toggleMenu('#langs', '#lang-btn', false); render(); $('#lang-btn').focus(); return; }
  if (e.target.closest('#lang-btn')) { toggleMenu('#langs', '#lang-btn'); return; }
  if (e.target.closest('#menu-btn')) { toggleMenu('#sheet', '#menu-btn'); return; }
  if (!e.target.closest('#langs')) toggleMenu('#langs', '#lang-btn', false);
  if (e.target.closest('#sheet a')) toggleMenu('#sheet', '#menu-btn', false);
  if (e.target.closest('#signin-close, #signup-close')) { closeWindow(); return; }
  const pick = e.target.closest('[data-pick]');
  if (pick) { choose(pick.dataset.pick); return; }
  if (e.target.closest('#signup-change')) { showPicker(); return; }
  if (e.target.closest('#pick-say')) { listen($('#pick-say'), $('#pick-heard')); return; }
  // "This number already has a shop": straight to signing in, with the number filled in
  const toSignin = e.target.closest('.w-to-signin');
  if (toSignin) {
    const phone = $('#signup-form').elements.phone.value;
    $('#signup').close();
    $('#signin-form').elements.phone.value = phone;
    openSignin();
    return;
  }
  // A business on /businesses: its demo, or a shop for it (its button, or a tap anywhere else on its card)
  if (e.target.closest('.w-more > summary')) return; // "More about…" opens or closes; it does not choose the business
  const demo = e.target.closest('[data-demo]');
  if (demo) { openDemo(demo.dataset.demo, cardError(demo)); return; }
  const card = e.target.closest('[data-choose], .w-card[data-business]');
  if (card) { choose(card.dataset.choose ?? card.dataset.business); return; }
  if (e.target.closest('#biz-clear')) { $('#biz-find').value = ''; filterGrid(); setText('#heard', ''); $('#biz-find').focus(); return; }
  if (e.target.closest('#say')) { listen(); return; }
  if (e.target.closest('#signup-cancel')) { closeWindow(); return; }
  const other = e.target.closest('[data-open-shop]');
  if (other) { post('/api/me/shop', { id: Number(other.dataset.openShop) }, 'PUT').then(enter).catch(() => { $('#heard').textContent = w('e_other'); }); return; }
  if (e.target.closest('#signout')) {
    post('/api/session', {}, 'DELETE').catch(() => {}).then(() => {
      forgetCard();
      me = null; if ($('#signup').open) $('#signup').close(); render();
    });
  }
});
// A demo shop: one tap, nothing to fill in. This browser remembers it, so if the shop is ever gone (the free
// server restarted) the app opens a fresh one by itself instead of stopping.
// Every kind of shop has one. "Try a demo shop" (the hero, the bar, the phone menu, the foot of home, and a demo
// shop's own "Try another kind of shop") opens the chooser of all fifteen; each card on /businesses opens its own.
// The kirana store comes first, and has the focus: the home page's sentence ("Lakshmi, two kilos of rice and one
// oil, on credit") is a kirana's, so that very sentence works there.
const FIRST_DEMO = 'kirana';
let opening = false; // one demo at a time: a second tap while the first is on its way opens no second shop
async function openDemo(key, errorEl) {
  const b = businesses.find((x) => x.key === key);
  if (!key || opening) return;
  opening = true;
  const list = $('#demo-list');
  list.setAttribute('aria-busy', 'true');
  $$('[data-demo]', list).forEach((x) => x.setAttribute('aria-current', String(x.dataset.demo === key)));
  errorEl.textContent = '';
  try {
    // The kind tapped, never another in its place: the server checks it is one of the fifteen
    await post('/api/demo-shops', { business: key, shopName: b ? `${b.name[lang]} (${w('demoWord')})` : undefined });
    remember('demoBusiness', key);
    enter();
  } catch (e) {
    errorEl.textContent = e?.body?.error === 'signin_locked' ? w('e_signin_locked', { minutes: Math.ceil((e.body.seconds ?? 600) / 60) }) : w('e_other');
    opening = false;
    list.removeAttribute('aria-busy');
  }
}
// The chooser: the fifteen kinds, the kirana store first, each with its icon and its name in the page's language
function renderDemoList() {
  const list = $('#demo-list');
  const kinds = [...businesses].sort((a, b) => (b.key === FIRST_DEMO) - (a.key === FIRST_DEMO));
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', w('tryDemo'));
  list.innerHTML = kinds.map((b) => `<button type="button" class="w-pick-item" data-demo="${esc(b.key)}"><span class="w-icon">${bizIcon(b.key)}</span><span>${esc(b.name[lang])}</span></button>`).join('');
}
function openChooser(focusKey) {
  toggleMenu('#sheet', '#menu-btn', false);
  $('#demo-error').textContent = '';
  const dlg = $('#demo-dlg');
  if (!dlg.open) dlg.showModal();
  ($(`#demo-list [data-demo="${CSS.escape(focusKey || FIRST_DEMO)}"]`) ?? $('#demo-list [data-demo]') ?? $('#demo-close')).focus();
}
const closeChooser = () => { if ($('#demo-dlg').open) $('#demo-dlg').close(); };
// Back from the demo to this page as it was left (the browser's page cache): its buttons work again
addEventListener('pageshow', (e) => { if (e.persisted) { opening = false; $('#demo-list').removeAttribute('aria-busy'); } });
// A demo that could not open says so where the tap was: in the chooser, or on the business's card
function cardError(btn) {
  if (btn.closest('#demo-dlg')) return $('#demo-error');
  const box = btn.closest('.w-card, .w-start') ?? document.body;
  let el = box.querySelector(':scope > .w-error');
  if (!el) { el = document.createElement('p'); el.className = 'w-error'; el.setAttribute('role', 'alert'); box.append(el); }
  return el;
}
document.addEventListener('click', (e) => {
  if (e.target.closest('#try-demo, #nav-demo, #sheet-demo, #end-demo')) openChooser();
  if (e.target.closest('#demo-close')) closeChooser();
  if (e.target.closest('#signup-demo') && chosen) openDemo(chosen.key, $('#signup-error'));
});
$('#demo-dlg').addEventListener('click', (e) => { if (e.target === $('#demo-dlg')) closeChooser(); }); // a tap outside closes it
$('#signup').addEventListener('click', (e) => { if (e.target === $('#signup')) closeWindow(); }); // a tap outside closes it
$('#signup').addEventListener('cancel', (e) => { e.preventDefault(); closeWindow(); }); // Escape
$('#pick-find').addEventListener('input', filterPicker);
// The search on /businesses: the cards narrow as it is typed, and a screen reader hears how many are left
$('#biz-find')?.addEventListener('input', () => {
  const shown = filterGrid();
  setText('#heard', $('#biz-find').value.trim() && businesses.length ? w('bizShown', { n: shown, total: businesses.length }) : '');
});
// Enter takes the first business found; the down arrow moves into the list
$('#pick-find').addEventListener('keydown', (e) => {
  const first = $('#pick-list [data-pick]:not([hidden])');
  if (e.key === 'Enter' && first && $('#pick-find').value.trim()) { e.preventDefault(); choose(first.dataset.pick); }
  if (e.key === 'ArrowDown' && first) { e.preventDefault(); first.focus(); }
});
$('#signup-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target.elements;
  submit(e.target, me?.shop && !me.shop.demo ? '/api/shops' : '/api/accounts', () => ({ shopName: f.shopName.value, business: chosen?.key, demo: f.demo.checked }), $('#signup-error'));
});
// A box that is wrong is marked (aria-invalid) and tied to the words that say why (aria-describedby)
function clearInvalid(form) {
  $$('[aria-invalid]', form).forEach((el) => { el.removeAttribute('aria-invalid'); el.removeAttribute('aria-describedby'); });
}
function describeInvalid(form, errorEl) {
  $$('[aria-invalid="true"]', form).forEach((el) => el.setAttribute('aria-describedby', errorEl.id));
}
// Signing in with a box left empty: the box that is missing is named, before anything is sent
function signinMissing(form, errorEl) {
  const f = form.elements;
  clearInvalid(form);
  const bad = String(f.phone.value).replace(/\D/g, '').length < 10 ? ['phone', 'e_phone'] : !f.pin.value.trim() ? ['pin', 'e_pinEmpty'] : null;
  if (!bad) return false;
  errorEl.textContent = w(bad[1]);
  f[bad[0]].setAttribute('aria-invalid', 'true');
  describeInvalid(form, errorEl);
  f[bad[0]].focus();
  return true;
}
$('#signin-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (signinMissing(e.target, $('#signin-error'))) return;
  submit(e.target, '/api/session', () => ({}), $('#signin-error'));
});

// Signing in and signing up are windows with their own addresses, /signin and /signup: Back closes them, and a
// link to one opens it. The page underneath is the one they were opened from: home (/) when arrived at
// by their address, or /businesses.
const WINDOWS = ['/signin', '/signup'];
let windowPushed = false; // opened by a tap on this page (so Back is the way to close it), not by arriving at its address
const PAGE_TITLE = document.title; // the page's own (home or businesses); a window open over it has its own
function route() {
  const p = location.pathname;
  document.title = p === '/signin' ? `${w('signIn')} · VyapariHelp` : p === '/signup' ? `${w('openYourShop')} · VyapariHelp` : PAGE_TITLE;
  const si = $('#signin-dlg');
  const su = $('#signup');
  if (WINDOWS.includes(p) && isOwner()) {
    // Signed in already: no signing in again (/ is the shop), and signing up is adding a business, on /businesses
    if (PAGE !== 'businesses') { location.replace((p === '/signup' ? '/businesses' : '/') + location.search); return; }
    history.replaceState(null, '', HOME + location.search);
    windowPushed = false;
    route();
    return;
  }
  if (WINDOWS.includes(p)) toggleMenu('#sheet', '#menu-btn', false);
  if (p === '/signin') {
    if (su.open) su.close();
    if (!si.open) { si.showModal(); $('#signin-error').textContent = ''; }
    const f = $('#signin-form').elements;
    (f.phone.value ? f.pin : f.phone).focus();
  } else if (p === '/signup') {
    if (si.open) si.close();
    if (!su.open) { $('#signup-error').textContent = ''; $('#pick-find').value = ''; filterPicker(); showPicker(); }
  } else {
    windowPushed = false;
    if (si.open) si.close();
    if (su.open) su.close();
  }
}
function openWindow(path) {
  if (location.pathname !== path) {
    if (WINDOWS.includes(location.pathname)) history.replaceState(null, '', path + location.search); // one window gives way to the other; Back still closes it
    else { history.pushState(null, '', path + location.search); windowPushed = true; }
  }
  route();
}
const openSignin = () => openWindow('/signin');
const openSignup = () => openWindow('/signup');
function closeWindow() {
  if (!WINDOWS.includes(location.pathname)) { // the sign-up form opened from a business on the page
    if ($('#signin-dlg').open) $('#signin-dlg').close();
    if ($('#signup').open) $('#signup').close();
    return;
  }
  if (windowPushed) history.back(); // back to the page it was opened from, where it was
  else { history.replaceState(null, '', HOME + location.search); route(); }
}
addEventListener('popstate', route);
$('#signin-dlg').addEventListener('cancel', (e) => { e.preventDefault(); closeWindow(); }); // Escape
$('#signin-dlg').addEventListener('click', (e) => { if (e.target === $('#signin-dlg')) closeWindow(); }); // a tap outside
// Links within the page: Sign in and Sign up open their windows; the sections scroll into view and the address stays clean
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a || e.defaultPrevented || e.button > 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const href = a.getAttribute('href');
  if (href === '/signin') { e.preventDefault(); toggleMenu('#sheet', '#menu-btn', false); openSignin(); return; }
  if (href === '/signup') { e.preventDefault(); toggleMenu('#sheet', '#menu-btn', false); openSignup(); return; }
  const smooth = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
  // The page's own address (the brand on home, Businesses on /businesses): back to its top
  if (href === location.pathname && (href === HOME) && (href !== '/' || a.classList.contains('w-brand'))) { e.preventDefault(); toggleMenu('#sheet', '#menu-btn', false); scrollTo({ top: 0, behavior: smooth }); return; }
  // A section of this page (#main, or /#how on home)
  const id = href.startsWith('#') ? href.slice(1) : PAGE === 'home' && href.startsWith('/#') ? href.slice(2) : null;
  const el = id && document.getElementById(id);
  if (!el) return;
  e.preventDefault();
  toggleMenu('#sheet', '#menu-btn', false);
  el.scrollIntoView({ behavior: smooth, block: 'start' });
  if (id === 'main') el.focus({ preventScroll: true });
});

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
// The bar gets a line under it once the page is scrolled; on home, How it works is marked while it is read
const SECTIONS = PAGE === 'home' ? ['how', 'why', 'kinds', 'start'] : [];
let spyQueued = false;
function onScroll() {
  $('#nav').classList.toggle('scrolled', scrollY > 8);
  if (spyQueued || !SECTIONS.length) return;
  spyQueued = true;
  requestAnimationFrame(() => {
    spyQueued = false;
    let at = '';
    for (const id of SECTIONS) { const el = document.getElementById(id); if (el && el.getBoundingClientRect().top <= 120) at = id; }
    $$('.w-links a.w-to-how').forEach((a) => { if (at === 'how') a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
  });
}
addEventListener('scroll', onScroll, { passive: true });
onScroll();

// Sections ease in as they come into view; anything already in view, or without the observer, just shows
if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  document.documentElement.classList.add('js-reveal');
  const seen = new IntersectionObserver((entries) => {
    for (const en of entries) if (en.isIntersecting) { en.target.classList.add('in'); seen.unobserve(en.target); }
  }, { rootMargin: '0px 0px -8% 0px' });
  $$('.w-reveal').forEach((el) => seen.observe(el));
}

render();
// Skeleton loading: a screen reader hears "Loading…" once, in the page's language, while the businesses come
const region = $('#grid') ?? $('#kinds-list');
if (region?.hasAttribute('aria-busy')) $('#sk-status').textContent = w('loading');
const skDone = () => { region?.removeAttribute('aria-busy'); window.skDone?.(); };
try {
  const [list, who] = await Promise.all([fetch('/api/businesses').then((r) => r.json()), fetch('/api/me').then((r) => r.json())]);
  businesses = list.businesses ?? [];
  me = who;
  skDone();
  if (who.single) location.replace('/');
  render();
  route();
  // A link to a section of home (/#how) opens there; the address is then put back clean
  const opened = SECTIONS.find((id) => location.hash === `#${id}`);
  if (opened) { document.getElementById(opened).scrollIntoView({ behavior: 'instant' }); history.replaceState(null, '', location.pathname + location.search); }
  onScroll();
  // A kind of shop chosen on home (/businesses?show=dairy): its card, marked; the address is then put back clean
  const shown = PAGE === 'businesses' && query.get('show');
  if (shown) {
    mark(shown)?.querySelector('[data-choose]')?.focus({ preventScroll: true });
    query.delete('show');
    history.replaceState(null, '', location.pathname + (query.size ? `?${query}` : ''));
  }
  if (query.get('business')) choose(query.get('business'));
  // /businesses?demo (a demo shop's "Try another kind of shop"), or ?demo=salon: the chooser, open, that kind marked.
  // An owner signed in to a real shop is not offered one: a demo would take the place of their own shop on this phone.
  if (query.has('demo')) {
    const kind = query.get('demo');
    query.delete('demo');
    history.replaceState(null, '', location.pathname + (query.size ? `?${query}` : ''));
    if (!isOwner() && !WINDOWS.includes(location.pathname)) openChooser(kind);
  }
} catch {
  skDone();
  render();
  setText('#heard', w('e_other'));
}
