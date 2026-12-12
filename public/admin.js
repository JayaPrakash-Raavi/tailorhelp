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

async function load() {
  const res = await fetch('/api/admin/stats', { headers: pin ? { 'x-admin-pin': pin } : {} }).catch(() => null);
  if (!res) return;
  if (res.status === 403) {
    const why = (await res.clone().json().catch(() => ({}))).error;
    $('#main').hidden = true;
    $('#pin-form').hidden = false;
    $('#pin-note').hidden = why !== 'admin_pin_not_set';
    $('#pin').focus();
    return;
  }
  if (res.ok) render(await res.json());
}
$('#pin-form').addEventListener('submit', (e) => { e.preventDefault(); pin = $('#pin').value; try { sessionStorage.setItem('adminPin', pin); } catch { /* private window */ } load(); });
load();
setInterval(() => { if (document.visibilityState === 'visible') load(); }, 30000);
