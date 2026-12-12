// The door of the app: choose your kind of business (by tapping it or saying it), open a shop with a
// mobile number and a PIN, or sign in to the one you have. In Telugu, Hindi, Tamil, Kannada and English.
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

const query = new URLSearchParams(location.search);
const browserLang = () => { const l = String(navigator.language ?? '').slice(0, 2).toLowerCase(); return LANGS[l] ? l : 'en'; };
let lang = LANGS[query.get('lang')] ? query.get('lang') : LANGS[remember('lang')] ? remember('lang') : browserLang();
let businesses = [];
let chosen = null;
let me = null;

const w = (key, params = {}) => String(W[lang][key] ?? W.en[key] ?? key).replace(/\{(\w+)\}/g, (m, k) => params[k] ?? '');

function render() {
  document.documentElement.lang = lang;
  // The language menu: each language in its own script, with its English name beside it
  $('#langs').setAttribute('aria-label', w('navLanguage'));
  $('#langs').innerHTML = LANG_KEYS.map((k) => `<button type="button" data-lang="${k}" lang="${k}" aria-pressed="${k === lang}">${esc(LANGS[k].label)}<small>${esc(LANGS[k].english)}</small></button>`).join('');
  $('#lang-name').textContent = LANGS[lang].label;
  $('#lang-btn').setAttribute('aria-label', `${w('navLanguage')}: ${LANGS[lang].english}`);
  $('#mock-av').textContent = [...w('mockCustomer')][0] ?? '';
  $('#hero-title').innerHTML = w('heroTitle'); // our own text, with one <em>
  $('#hero-sub').textContent = w('heroSub');
  $$('[data-w]').forEach((el) => { el.textContent = w(el.dataset.w); });
  // Two plain lists, by how the shop works; each business shows what its price list starts with
  const money = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
  const row = (b) => `<button type="button" class="w-card" data-business="${esc(b.key)}"><span class="w-icon">${bizIcon(b.key)}</span><strong>${esc(b.name[lang])}</strong>
    <small>${(b.sample?.[lang] ?? []).map((x) => `<span>${esc(x.name)} <b>${money(x.price)}${x.unit ? `/${esc(x.unit)}` : ''}</b></span>`).join('')}</small></button>`;
  // (while the list is on its way, its skeleton stays: see the end of this file)
  if (businesses.length || !$('#grid').hasAttribute('aria-busy')) $('#grid').innerHTML = [['job', 'groupJob'], ['sale', 'groupSale']].map(([flow, title]) => {
    const list = businesses.filter((b) => b.flow === flow);
    return list.length ? `<div class="w-group"><h3>${esc(w(title))}</h3><div class="w-list">${list.map(row).join('')}</div></div>` : '';
  }).join('');
  renderPicker();
  $('#pick-find').placeholder = w('findHint');
  const signedIn = Boolean(me?.shop);
  const owner = signedIn && !me.shop.demo; // in a demo shop the page is still the way to sign up for real
  // Signing up: Sign up in the bar (until a shop is open, when the bar leads back to it), the phone menu, the
  // hero, the sign-in card and the footer; an owner already has a shop, so they see Add a business instead
  $('#nav-signup').hidden = signedIn;
  $('#sheet-signup').hidden = owner;
  $$('.w-foot-signup, .w-su-signin-line').forEach((a) => { a.hidden = owner; });
  $('#pick-step').textContent = owner ? '' : w('stepOf', { n: 1 });
  $('#form-step').textContent = owner ? '' : w('stepOf', { n: 2 });
  $('#continue').hidden = !signedIn;
  // The bar's ways in: signed in, straight back to the shop; otherwise sign in, or a demo with no sign-up
  $('#nav-go').hidden = !signedIn;
  $('#nav-demo').hidden = signedIn;
  $('#nav-signin').hidden = owner;
  $('#sheet-demo').hidden = signedIn;
  $$('.w-sheet-signin').forEach((a) => { a.hidden = owner; });
  $('#signin-section').hidden = owner;
  $('#demo-row').hidden = owner;
  if (signedIn) {
    $('#continue-text').textContent = w('continueTo', { shop: me.shop.name });
    $('#continue-go').textContent = w('goShop');
    $('#signout').textContent = w('signOut');
  }
  if (owner) {
    // Signed in already: choosing a business here adds it under the same mobile number
    $('#pick-title').textContent = w('addHero');
    $('#pick-sub').textContent = w('addNote', { phone: fmtPhone(me.phone) });
    // The owner's other businesses, one tap away
    const others = (me.shops ?? []).filter((s) => !s.current);
    $('#continue-shops').hidden = !others.length;
    $('#continue-shops').innerHTML = others.map((s) => `<button type="button" class="btn w-shop-btn" data-open-shop="${s.id}">${bizIcon(s.business)}${esc(s.name)}</button>`).join('');
  }
  if (chosen) fillSignup();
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
const fold = (x) => String(x ?? '').toLowerCase().normalize('NFC');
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
  $$('[aria-invalid]', form).forEach((el) => el.removeAttribute('aria-invalid'));
  const body = e.body ?? {};
  if (body.error === 'missing' && Array.isArray(body.fields)) {
    const first = ['shopName', 'phone', 'pin', 'business'].find((f) => body.fields.includes(f));
    body.fields.forEach((f) => form.elements[f]?.setAttribute('aria-invalid', 'true'));
    form.elements[first]?.focus();
    return w(`e_${first}`);
  }
  if (body.error === 'signin_locked') return w('e_signin_locked', { minutes: Math.max(1, Math.ceil((body.seconds ?? 60) / 60)) });
  if (body.error === 'phone_taken') return { html: `${esc(w('e_phone_taken'))}<button type="button" class="w-to-signin">${esc(w('signIn'))}</button>` };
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
    $$('.w-card.match').forEach((c) => c.classList.remove('match'));
    if (!b) { heard.textContent = text ? `${w('heardAs', { text })} · ${w('notHeard')}` : w('notHeard'); return; }
    heard.textContent = w('heardAs', { text });
    $(`.w-card[data-business="${b.key}"]`)?.classList.add('match');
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
  const card = e.target.closest('[data-business]');
  if (card) { choose(card.dataset.business); return; }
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
async function openDemo(key, errorEl) {
  const b = businesses.find((x) => x.key === key) ?? businesses[0];
  try {
    await post('/api/demo-shops', { business: b.key, shopName: `${b.name[lang]} (${w('demoWord')})` });
    remember('demoBusiness', b.key);
    enter();
  } catch (e) {
    errorEl.textContent = e?.body?.error === 'signin_locked' ? w('e_signin_locked', { minutes: Math.ceil((e.body.seconds ?? 600) / 60) }) : w('e_other');
  }
}
document.addEventListener('click', (e) => {
  if (e.target.closest('#try-demo, #nav-demo, #sheet-demo')) openDemo('tailor', $('#heard'));
  if (e.target.closest('#signup-demo')) openDemo(chosen?.key, $('#signup-error'));
});
$('#signup').addEventListener('click', (e) => { if (e.target === $('#signup')) closeWindow(); }); // a tap outside closes it
$('#signup').addEventListener('cancel', (e) => { e.preventDefault(); closeWindow(); }); // Escape
$('#pick-find').addEventListener('input', filterPicker);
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
$('#signin-form').addEventListener('submit', (e) => {
  e.preventDefault();
  submit(e.target, '/api/session', () => ({}), $('#signin-error'));
});

// Signing in and signing up are windows with their own addresses, /signin and /signup: Back closes them, and a
// link to one opens it. The page underneath is the front door (/), or /add-business for an owner adding one.
let HOME_PATH = location.pathname === '/add-business' ? '/add-business' : '/';
const WINDOWS = ['/signin', '/signup'];
let windowPushed = false; // opened by a tap on this page (so Back is the way to close it), not by arriving at its address
function route() {
  const p = location.pathname;
  const si = $('#signin-dlg');
  const su = $('#signup');
  if (WINDOWS.includes(p) && me?.shop && !me.shop.demo) {
    // Signed in already: no signing in again, and signing up is adding a business under the same number
    if (p === '/signup') HOME_PATH = '/add-business';
    history.replaceState(null, '', HOME_PATH + location.search);
    windowPushed = false;
    route();
    if (p === '/signup') $('#pick-title').scrollIntoView({ block: 'start' });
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
  else { history.replaceState(null, '', HOME_PATH + location.search); route(); }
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
  if (href === '/' && a.classList.contains('w-brand') && HOME_PATH === '/' && location.pathname === '/') { e.preventDefault(); scrollTo({ top: 0, behavior: 'smooth' }); return; }
  if (href.startsWith('#')) {
    const el = document.getElementById(href.slice(1));
    if (!el) return;
    e.preventDefault();
    toggleMenu('#sheet', '#menu-btn', false);
    el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
  }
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
// The bar gets a line under it once the page is scrolled, and marks the section being read
const SECTIONS = ['how', 'businesses'];
let spyQueued = false;
function onScroll() {
  $('#nav').classList.toggle('scrolled', scrollY > 8);
  if (spyQueued) return;
  spyQueued = true;
  requestAnimationFrame(() => {
    spyQueued = false;
    const line = 120;
    const nearEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
    let at = '';
    for (const id of SECTIONS) { const el = document.getElementById(id); if (el && el.getBoundingClientRect().top <= line && !el.closest('[hidden]')) at = id; }
    if (nearEnd && !at) at = SECTIONS.at(-1);
    $$('.w-links a').forEach((a) => { if (a.getAttribute('href') === `#${at}`) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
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
// Skeleton loading: a screen reader hears "Loading…" once, in the page's language, while the list comes
if ($('#grid').hasAttribute('aria-busy')) $('#sk-status').textContent = w('loading');
const skDone = () => { $('#grid').removeAttribute('aria-busy'); window.skDone?.(); };
try {
  const [list, who] = await Promise.all([fetch('/api/businesses').then((r) => r.json()), fetch('/api/me').then((r) => r.json())]);
  businesses = list.businesses ?? [];
  me = who;
  skDone();
  if (who.single) location.replace('/');
  render();
  route();
  // An old link to a section (…#businesses) still opens there; the address is then put back clean
  const opened = SECTIONS.find((id) => location.hash === `#${id}`);
  if (opened) { document.getElementById(opened).scrollIntoView({ behavior: 'instant' }); history.replaceState(null, '', location.pathname + location.search); }
  onScroll();
  if (query.get('business')) choose(query.get('business'));
  else if (HOME_PATH === '/add-business' && me?.shop) $('#pick-title').scrollIntoView({ block: 'start' });
} catch {
  skDone();
  render();
  $('#heard').textContent = w('e_other');
}
