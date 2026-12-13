// VyapariHelp's own dashboard: the shops, the work going through them, and the supplies marketplace with
// the commission it earns. Refreshes every 30 seconds while signed in. With ADMIN_PIN set on the server, it asks
// for it once: the server answers with an HttpOnly session cookie, and the passphrase is kept nowhere here.
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const count = (n) => Number(n || 0).toLocaleString('en-IN');
try { sessionStorage.removeItem('adminPin'); } catch { /* left by an older version of this page */ }
let signedIn = false;

const tile = (value, label, note = '', key = false) => `<div class="a-tile${key ? ' key' : ''}"><b>${esc(value)}</b><span>${esc(label)}</span>${note ? `<small>${esc(note)}</small>` : ''}</div>`;
const STATUS = { placed: 'Sent', accepted: 'Accepted', out: 'Out for delivery', delivered: 'Delivered', cancelled: 'Cancelled' };

function render(d) {
  showSignedIn();
  $('#when').textContent = `Updated ${new Date(d.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
  const m = d.market;
  $('#model').innerHTML = `The app is free for shops. VyapariHelp earns <b>${d.commissionPct}% commission</b> from partner sellers on every delivered supply order (thread for tailors, spare parts for mechanics, stock for kiranas), ordered by voice from inside the app.`;
  $('#earn').innerHTML = [
    tile(money(m.commission), 'Commission earned', `${money(m.monthCommission)} this month`, true),
    tile(money(m.sales), 'Supplies sold (delivered)', `${money(m.monthSales)} this month`),
    tile(money(m.pipeline), 'On the way now', `${money(m.pipelineCommission)} commission when delivered`),
    tile(count(m.orders), 'Supply orders', `${count(m.shopsBuying)} shops buying · ${count(m.byStatus.delivered)} delivered`),
    // Demo shops ordering from the demo sellers: shown apart, never counted as earnings
    tile(count(m.demo?.orders), 'Demo supply orders', `${money(m.demo?.commission)} demo commission, not counted`),
  ].join('');
  $('#shops').innerHTML = [
    tile(count(d.shops.real), 'Shops signed up', `${count(d.shops.newThisWeek)} new this week`),
    tile(count(d.shops.demo), 'Demo shops tried', 'one tap, no sign-up'),
    tile(count(d.shops.byBusiness.length), 'Kinds of business', 'of 15 offered'),
    tile(count(d.real.customers), 'Their customers', 'in signed-up shops'),
  ].join('');
  $('#work').innerHTML = [
    tile(count(d.real.orders + d.demo.orders), 'Orders and sales taken', `${count(d.real.ordersWeek + d.demo.ordersWeek)} this week`),
    tile(money(d.real.collected + d.demo.collected), 'Money collected by shops', `${money(d.real.collectedWeek + d.demo.collectedWeek)} this week`),
    tile(count(d.real.orders), 'In signed-up shops', `${count(d.real.ordersWeek)} this week`),
    tile(count(d.demo.orders), 'In demo shops', `${count(d.demo.ordersWeek)} this week`),
  ].join('');
  $('#sellers').innerHTML = m.sellers.length ? `<table><thead><tr><th>Seller</th><th class="n">Orders</th><th class="n">Sold</th><th class="n">Commission</th></tr></thead><tbody>${
    m.sellers.map((s) => `<tr><td>${esc(s.name)}</td><td class="n">${count(s.orders)}</td><td class="n">${money(s.sales)}</td><td class="n">${money(s.commission)}</td></tr>`).join('')}</tbody></table>`
    : '<p class="a-empty">No supply orders yet.</p>';
  $('#kinds').innerHTML = d.shops.byBusiness.length ? `<table><thead><tr><th>Kind of shop</th><th class="n">Shops</th></tr></thead><tbody>${
    d.shops.byBusiness.map((b) => `<tr><td>${esc(b.name)}</td><td class="n">${count(b.n)}</td></tr>`).join('')}</tbody></table>`
    : '<p class="a-empty">No shops signed up yet.</p>';
  $('#recent').innerHTML = m.recent.length ? `<table><thead><tr><th>#</th><th>Shop</th><th>Seller</th><th>Status</th><th class="n">Amount</th><th class="n">Commission</th></tr></thead><tbody>${
    m.recent.map((o) => `<tr><td>${o.id}</td><td>${esc(o.shop)}</td><td>${esc(o.seller)}</td><td>${esc(STATUS[o.status] ?? o.status)}</td><td class="n">${money(o.total)}</td><td class="n">${money(o.commission)}</td></tr>`).join('')}</tbody></table>`
    : '<p class="a-empty">No supply orders yet.</p>';
}

// ---- admin sign-in (begin): the sign-in card, Sign out, and going back to the card when the session ends
const NOTES = {
  admin_pin_not_set: 'This dashboard opens only on the server\'s own computer until ADMIN_PIN is set on the server (on Render: Environment → ADMIN_PIN, a passphrase of 8 or more characters).',
  admin_pin_weak: 'ADMIN_PIN on the server is shorter than 8 characters, so signing in from here is turned off. Set a passphrase of 8 or more characters and restart the server.',
};
// Skeleton loading: the first look shows the dashboard's shape; it ends at the first answer, and a refresh never shows it
const loaded = () => window.skDone?.();
function showSignIn(why = null, msg = '') {
  loaded();
  signedIn = false;
  document.title = 'Sign in · Dashboard · VyapariHelp';
  if (msg) $('#pin').setAttribute('aria-invalid', 'true'); else $('#pin').removeAttribute('aria-invalid');
  $('#main').hidden = true;
  $('#signout').hidden = true;
  $('#when').textContent = '';
  $('#pin-form').hidden = false;
  const note = NOTES[why];
  $('#pin-note').hidden = !note;
  $('#pin-note').textContent = note ?? '';
  for (const el of [$('#pin'), $('#pin-go')]) el.disabled = Boolean(note);
  $('#pin-msg').textContent = msg;
  if (!note) $('#pin').focus();
}
function showSignedIn(local = null) {
  signedIn = true;
  document.title = 'Dashboard · VyapariHelp';
  $('#pin').removeAttribute('aria-invalid');
  $('#pin-form').hidden = true;
  $('#main').hidden = false;
  if (local !== null) $('#signout').hidden = local; // opened on the server's own computer: nothing to sign out of
}
const minutes = (s) => { const m = Math.max(1, Math.ceil(Number(s || 0) / 60)); return `${m} minute${m === 1 ? '' : 's'}`; };
// A dashboard request: the session cookie goes with it by itself. Signed out (or the session ended), back to the card.
async function call(path, opts = {}) {
  const res = await fetch(path, { credentials: 'same-origin', cache: 'no-store', ...opts }).catch(() => null);
  if (res && (res.status === 401 || res.status === 403)) {
    const why = (await res.clone().json().catch(() => ({}))).error;
    showSignIn(why, why === 'admin_signin_needed' && signedIn ? 'Signed out: the session ended. Sign in again.' : '');
    return null;
  }
  return res;
}
async function start() {
  const res = await fetch('/api/admin/session', { credentials: 'same-origin', cache: 'no-store' }).catch(() => null);
  const s = res?.ok ? await res.json() : null;
  if (!s) { loaded(); $('#when').textContent = 'Could not reach the server. Reload to try again.'; return; }
  if (!s.signedIn) { showSignIn(s.remote ? null : s.reason); return; }
  showSignedIn(s.local);
  load();
}
$('#pin-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pin = $('#pin').value;
  if (!pin) { $('#pin-msg').textContent = 'Type the dashboard passphrase.'; $('#pin').setAttribute('aria-invalid', 'true'); $('#pin').focus(); return; }
  $('#pin-go').disabled = true;
  $('#pin-msg').textContent = '';
  const res = await fetch('/api/admin/session', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin }) }).catch(() => null);
  $('#pin').value = ''; // not kept in the page either
  $('#pin-go').disabled = false;
  const d = res ? await res.json().catch(() => ({})) : {};
  if (res?.ok) { showSignedIn(false); $('#dash-title').focus(); load(); return; }
  if (res?.status === 429) showSignIn(null, `Too many wrong tries. Sign-in is locked; try again in ${minutes(d.seconds)}.`);
  else if (res?.status === 401) showSignIn(null, 'That passphrase is not right.');
  else if (res?.status === 403 && NOTES[d.error]) showSignIn(d.error);
  else showSignIn(null, 'Could not sign in. Try again.');
});
$('#signout').addEventListener('click', async () => {
  await fetch('/api/admin/session', { method: 'DELETE', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => null);
  $('#pin').value = '';
  showSignIn(null, '');
});
// ---- admin sign-in (end)

async function load() {
  const res = await call('/api/admin/stats');
  loaded();
  if (res?.ok) { render(await res.json()); loadSellers(); }
  else if (!res && !signedIn) $('#when').textContent = 'Could not reach the server. Trying again…';
}

// ---- New partner sellers: each one is checked (a call to the number, a look at the price list) and approved
// here before any shop is shown them; a rejected seller is never shown to shops.
let sellerTab = 'pending';
let kindNames = {};
const day = (ms) => (ms ? new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const phone = (p) => (String(p).length === 10 ? `${p.slice(0, 5)} ${p.slice(5)}` : p);
function renderSellers(d) {
  for (const st of ['pending', 'approved', 'rejected']) $(`#n-${st}`).textContent = count(d.counts[st]);
  for (const b of document.querySelectorAll('#seller-tabs button')) b.setAttribute('aria-pressed', String(b.dataset.status === sellerTab));
  if (!d.sellers.length) {
    $('#new-sellers').innerHTML = `<p class="a-empty">${{ pending: 'No new sellers waiting.', approved: 'No approved sellers.', rejected: 'No rejected sellers.' }[sellerTab]}</p>`;
    return;
  }
  const act = (s) => [
    s.status !== 'approved' && `<button type="button" class="btn small primary" data-decide="${s.id}" data-to="approved" aria-label="Approve ${esc(s.name)}">Approve</button>`,
    s.status !== 'rejected' && `<button type="button" class="btn small danger" data-decide="${s.id}" data-to="rejected" aria-label="Reject ${esc(s.name)}">Reject</button>`,
  ].filter(Boolean).join('');
  const decided = (s) => (s.status === 'pending' ? '<small class="a-pending">Waiting</small>' : s.decidedAt
    ? `<small>${s.status === 'approved' ? 'Approved' : 'Rejected'} on ${esc(day(s.decidedAt))}${s.decidedBy ? ` by ${esc(s.decidedBy)}` : ''}</small>` : '');
  $('#new-sellers').innerHTML = `<div class="a-scroll"><table><thead><tr><th>Seller</th><th>Supplies</th><th>Price list</th><th>Signed up</th><th class="n">Decide</th></tr></thead><tbody>${
    d.sellers.map((s) => `<tr>
      <td><b>${esc(s.name)}</b>${s.demo ? ' <small>demo seller</small>' : ''}<small>${esc([s.ownerName, phone(s.phone)].filter(Boolean).join(' · '))}</small><small>${esc(s.area)}</small>${s.upi ? `<small>UPI ${esc(s.upi)}</small>` : ''}</td>
      <td>${esc(s.businesses.map((k) => kindNames[k] ?? k).join(', '))}</td>
      <td>${count(s.items.length)} items on sale<div class="a-items">${esc(s.items.slice(0, 6).map((i) => `${i.name} ${money(i.price)}`).join(' · '))}${s.items.length > 6 ? ' …' : ''}</div></td>
      <td>${esc(day(s.createdAt))}${decided(s)}</td>
      <td class="n"><div class="a-act">${act(s)}</div></td></tr>`).join('')}</tbody></table></div>`;
}
const SELLER_ROWS = $('#new-sellers').innerHTML; // its skeleton, shown again while another list comes
async function loadSellers({ sketch = false } = {}) {
  const box = $('#new-sellers');
  if (sketch) { box.setAttribute('aria-busy', 'true'); box.innerHTML = SELLER_ROWS; }
  const res = await call(`/api/admin/sellers?status=${sellerTab}`);
  if (res?.ok) renderSellers(await res.json());
  else if (box.hasAttribute('aria-busy')) box.innerHTML = '<p class="a-empty">Could not load the sellers. Try again.</p>';
  box.removeAttribute('aria-busy');
}
document.addEventListener('click', async (e) => {
  const tab = e.target.closest('#seller-tabs [data-status]');
  if (tab) { sellerTab = tab.dataset.status; loadSellers({ sketch: true }); return; }
  const b = e.target.closest('[data-decide]');
  if (!b) return;
  b.disabled = true;
  const res = await call(`/api/admin/sellers/${Number(b.dataset.decide)}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: b.dataset.to }),
  });
  if (!res?.ok) { b.disabled = false; return; }
  await loadSellers();
  $('#new-title').focus(); // the row is gone from this list: the focus goes back to the heading
  say(b.dataset.to === 'approved' ? 'Seller approved' : 'Seller rejected'); // only the change is read, not the whole list again
});

// Says what just changed to a screen reader (#a-say is a polite live region)
function say(msg) { const el = $('#a-say'); el.textContent = ''; setTimeout(() => { el.textContent = msg; }, 60); }

// The kinds of shop by their English names, for the sellers' table
$('#sk-status').textContent = 'Loading…';
fetch('/api/businesses').then((r) => r.json()).then((d) => { kindNames = Object.fromEntries(d.businesses.map((b) => [b.key, b.name.en])); }).catch(() => {}).finally(start);
setInterval(() => { if (signedIn && document.visibilityState === 'visible') load(); }, 30000);
