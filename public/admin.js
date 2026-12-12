// VyapariHelp's own dashboard: the shops, the work going through them, and the supplies marketplace with
// the commission it earns. Refreshes every 30 seconds. With ADMIN_PIN set on the server, it asks for it.
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const count = (n) => Number(n || 0).toLocaleString('en-IN');
let pin = sessionStorage.getItem('adminPin') ?? '';

const tile = (value, label, note = '', key = false) => `<div class="a-tile${key ? ' key' : ''}"><b>${esc(value)}</b><span>${esc(label)}</span>${note ? `<small>${esc(note)}</small>` : ''}</div>`;
const STATUS = { placed: 'Sent', accepted: 'Accepted', out: 'Out for delivery', delivered: 'Delivered', cancelled: 'Cancelled' };

function render(d) {
  $('#pin-form').hidden = true;
  $('#main').hidden = false;
  $('#when').textContent = `Updated ${new Date(d.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
  const m = d.market;
  $('#model').innerHTML = `The app is free for shops. VyapariHelp earns <b>${d.commissionPct}% commission</b> from partner sellers on every delivered supply order (thread for tailors, spare parts for mechanics, stock for kiranas), ordered by voice from inside the app.`;
  $('#earn').innerHTML = [
    tile(money(m.commission), 'Commission earned', `${money(m.monthCommission)} this month`, true),
    tile(money(m.sales), 'Supplies sold (delivered)', `${money(m.monthSales)} this month`),
    tile(money(m.pipeline), 'On the way now', `${money(m.pipelineCommission)} commission when delivered`),
    tile(count(m.orders), 'Supply orders', `${count(m.shopsBuying)} shops buying · ${count(m.byStatus.delivered)} delivered`),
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

// Skeleton loading (admin.html): the first look shows the dashboard's shape; a refresh never does
const loaded = () => window.skDone?.();
async function load() {
  const res = await fetch('/api/admin/stats', { headers: pin ? { 'x-admin-pin': pin } : {} }).catch(() => null);
  if (!res) {
    if (document.documentElement.classList.contains('sk-loading')) { loaded(); $('#when').textContent = 'Could not reach the server. Trying again…'; }
    return;
  }
  loaded();
  if (res.status === 403) {
    const why = (await res.clone().json().catch(() => ({}))).error;
    $('#main').hidden = true;
    $('#pin-form').hidden = false;
    $('#pin-note').hidden = why !== 'admin_pin_not_set';
    $('#pin').focus();
    return;
  }
  if (res.ok) { render(await res.json()); loadSellers(); }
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
  const decided = (s) => (s.status === 'pending' ? '<small class="a-pending">Waiting</small>' : s.decidedAt ? `<small>${s.status === 'approved' ? 'Approved' : 'Rejected'} ${esc(day(s.decidedAt))}</small>` : '');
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
  const res = await fetch(`/api/admin/sellers?status=${sellerTab}`, { headers: pin ? { 'x-admin-pin': pin } : {} }).catch(() => null);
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
  const res = await fetch(`/api/admin/sellers/${Number(b.dataset.decide)}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json', ...(pin ? { 'x-admin-pin': pin } : {}) }, body: JSON.stringify({ status: b.dataset.to }),
  }).catch(() => null);
  if (!res?.ok) { b.disabled = false; return; }
  await loadSellers();
  $('#new-title').focus(); // the row is gone from this list: the focus goes back to the heading
});

$('#pin-form').addEventListener('submit', (e) => { e.preventDefault(); pin = $('#pin').value; try { sessionStorage.setItem('adminPin', pin); } catch { /* private window */ } load(); });
// The kinds of shop by their English names, for the sellers' table
$('#sk-status').textContent = 'Loading…';
fetch('/api/businesses').then((r) => r.json()).then((d) => { kindNames = Object.fromEntries(d.businesses.map((b) => [b.key, b.name.en])); }).catch(() => {}).finally(load);
setInterval(() => { if (document.visibilityState === 'visible') load(); }, 30000);
