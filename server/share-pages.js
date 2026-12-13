// Server-rendered pages that work without signing in: a receipt (printable bill) and a tracking
// page (live order status for customers). Both are reached by a share token that proves the link
// was given by the shop owner — no session cookie, no sign-in. Served under a strict Content-Security-Policy:
// the buttons' handlers are small inline scripts (allowed by their hash), never onclick attributes.
import { lineTotal, baseName, unitOf, qtyText } from '../public/units.js';
// Amounts the Indian way: ₹1,25,000
const inr = (n) => Number(n || 0).toLocaleString('en-IN');

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const STATUS_LABEL = {
  received: 'Received', cutting: 'Cutting', stitching: 'Stitching',
  ready: 'Ready for pickup', delivered: 'Delivered', cancelled: 'Cancelled',
};
const STATUS_COLOR = {
  received: '#6f6678', cutting: '#c47a1a', stitching: '#c47a1a',
  ready: '#2e7d32', delivered: '#8c2f4a', cancelled: '#999',
};
const METHOD = { cash: 'Cash', upi: 'UPI', card: 'Card' };

function itemName(item, lang = 'en') {
  const key = `name_${lang}`;
  const name = item[key] || item.name_en;
  return baseName(name);
}

function itemLine(item, lang = 'en') {
  const name = itemName(item, lang);
  const unit = unitOf(item.name_en);
  const qty = unit ? qtyText(item.qty, unit, '', lang) : `${item.qty}×`;
  const total = lineTotal(item.qty, item.price);
  return { qty, name, price: item.price, total };
}

function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

const STYLE = `
<style>
  * { box-sizing: border-box; margin: 0; }
  body { font-family: system-ui, -apple-system, sans-serif; background: #faf8f5; color: #2b2430; padding: 0; }
  .page { max-width: 480px; margin: 0 auto; padding: 24px 16px 40px; }
  .shop-name { font-size: 22px; font-weight: 700; margin-bottom: 2px; }
  .shop-phone { font-size: 13px; color: #6f6678; margin-bottom: 16px; }
  .order-id { font-size: 13px; color: #6f6678; }
  .customer { font-size: 18px; font-weight: 600; margin: 12px 0 4px; }
  .meta { font-size: 13px; color: #6f6678; margin-bottom: 16px; }
  .status { display: inline-block; padding: 3px 10px; border-radius: 12px; font-size: 12px; font-weight: 600; color: #fff; }
  table { width: 100%; border-collapse: collapse; margin: 16px 0; }
  th { text-align: left; font-size: 12px; color: #6f6678; border-bottom: 1px solid #ddd5dc; padding: 6px 4px; }
  th.r, td.r { text-align: right; }
  td { font-size: 14px; padding: 8px 4px; border-bottom: 1px solid #f0eaee; }
  .total-row td { border-top: 2px solid #2b2430; border-bottom: none; font-weight: 700; font-size: 15px; }
  .discount td { color: #2e7d32; font-size: 13px; border-bottom: none; }
  .payments { margin: 16px 0; }
  .payments h3 { font-size: 14px; font-weight: 600; margin-bottom: 8px; }
  .pay-line { font-size: 13px; padding: 4px 0; color: #6f6678; display: flex; justify-content: space-between; }
  .balance { margin-top: 16px; padding: 12px; border-radius: 10px; text-align: center; font-weight: 600; }
  .balance.due { background: #fff3e0; color: #c47a1a; }
  .balance.paid { background: #e8f5e9; color: #2e7d32; }
  .due-date { margin-top: 12px; padding: 10px; border-radius: 10px; background: #f3e2e8; text-align: center; font-size: 14px; }
  .footer { margin-top: 24px; text-align: center; font-size: 12px; color: #a79daf; }
  .print-btn { display: block; margin: 20px auto 0; padding: 10px 24px; background: #8c2f4a; color: #fff; border: none; border-radius: 8px; font-size: 14px; cursor: pointer; }
  @media print { .print-btn { display: none; } .page { padding: 0; } body { background: #fff; } }
</style>`;

export function receiptPage(order, shop = {}) {
  const items = order.items.map((it) => itemLine(it));
  const subtotal = items.reduce((s, it) => s + it.total, 0);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Receipt #${order.id} — ${esc(shop.name || 'VyapariHelp')}</title>
${STYLE}
</head>
<body>
<div class="page">
  <div class="shop-name">${esc(shop.name || 'Shop')}</div>
  ${shop.phone ? `<div class="shop-phone">${esc(shop.phone)}</div>` : ''}
  <div class="order-id">Order #${order.id} &middot; ${formatDate(order.createdOn)}</div>
  <div class="customer">${esc(order.customer)}</div>
  ${order.phone ? `<div class="meta">${esc(order.phone)}</div>` : ''}

  <table>
    <tr><th>Item</th><th>Qty</th><th class="r">Rate</th><th class="r">Amount</th></tr>
    ${items.map((it) => `<tr><td>${esc(it.name)}</td><td>${esc(it.qty)}</td><td class="r">₹${inr(it.price)}</td><td class="r">₹${inr(it.total)}</td></tr>`).join('\n    ')}
    ${order.discount ? `<tr class="discount"><td colspan="3">Discount</td><td class="r">−₹${inr(order.discount)}</td></tr>` : ''}
    <tr class="total-row"><td colspan="3">Total</td><td class="r">₹${inr(order.total)}</td></tr>
  </table>

  ${order.payments.length ? `<div class="payments">
    <h3>Payments</h3>
    ${order.payments.map((p) => `<div class="pay-line"><span>${formatDate(p.paid_on)} · ${METHOD[p.method] || p.method}</span><span>₹${inr(p.amount)}</span></div>`).join('\n    ')}
  </div>` : ''}

  <div class="balance ${order.balance > 0 ? 'due' : 'paid'}">
    ${order.balance > 0 ? `Balance due: ₹${inr(order.balance)}` : 'Fully paid'}
  </div>

  ${order.dueDate ? `<div class="due-date">Due date: ${formatDate(order.dueDate)}</div>` : ''}

  <button class="print-btn" id="print" type="button">Print receipt</button>
  <script>document.getElementById('print').addEventListener('click', function () { window.print(); });</script>
  <div class="footer">Generated by VyapariHelp</div>
</div>
</body>
</html>`;
}

export function trackingPage(order, shop = {}) {
  const items = order.items.map((it) => itemLine(it));
  const statusLabel = STATUS_LABEL[order.status] || order.status;
  const statusColor = STATUS_COLOR[order.status] || '#6f6678';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Order #${order.id} — ${esc(shop.name || 'VyapariHelp')}</title>
${STYLE}
<style>
  .track-status { text-align: center; margin: 20px 0; }
  .track-status .status { font-size: 16px; padding: 6px 18px; }
  .steps { display: flex; justify-content: center; gap: 0; margin: 20px 0 24px; }
  .step { flex: 1; text-align: center; position: relative; }
  .step .dot { width: 14px; height: 14px; border-radius: 50%; margin: 0 auto 6px; border: 2px solid #ddd5dc; background: #fff; }
  .step.done .dot { background: #8c2f4a; border-color: #8c2f4a; }
  .step.active .dot { background: #fff; border-color: #8c2f4a; box-shadow: 0 0 0 3px #f3e2e8; }
  .step .label { font-size: 10px; color: #a79daf; }
  .step.done .label, .step.active .label { color: #2b2430; font-weight: 600; }
  .step::before { content: ''; position: absolute; top: 6px; left: -50%; right: 50%; height: 2px; background: #ddd5dc; z-index: -1; }
  .step:first-child::before { display: none; }
  .step.done::before { background: #8c2f4a; }
  .step.active::before { background: #8c2f4a; }
  .refresh { display: block; margin: 12px auto 0; padding: 8px 20px; background: none; border: 1.5px solid #8c2f4a; color: #8c2f4a; border-radius: 8px; font-size: 13px; cursor: pointer; }
</style>
</head>
<body>
<div class="page">
  <div class="shop-name">${esc(shop.name || 'Shop')}</div>
  ${shop.phone ? `<div class="shop-phone">${esc(shop.phone)}</div>` : ''}
  <div class="order-id">Order #${order.id} &middot; ${formatDate(order.createdOn)}</div>
  <div class="customer">${esc(order.customer)}</div>

  <div class="track-status">
    <span class="status" style="background: ${statusColor}">${statusLabel}</span>
  </div>

  ${order.status !== 'cancelled' ? statusSteps(order.status) : ''}

  <table>
    <tr><th>Item</th><th>Qty</th><th class="r">Amount</th></tr>
    ${items.map((it) => `<tr><td>${esc(it.name)}</td><td>${esc(it.qty)}</td><td class="r">₹${inr(it.total)}</td></tr>`).join('\n    ')}
    ${order.discount ? `<tr class="discount"><td colspan="2">Discount</td><td class="r">−₹${inr(order.discount)}</td></tr>` : ''}
    <tr class="total-row"><td colspan="2">Total</td><td class="r">₹${inr(order.total)}</td></tr>
  </table>

  <div class="balance ${order.balance > 0 ? 'due' : 'paid'}">
    ${order.balance > 0 ? `Balance due: ₹${inr(order.balance)}` : 'Fully paid'}
  </div>

  ${order.dueDate ? `<div class="due-date">Expected by: ${formatDate(order.dueDate)}</div>` : ''}

  <button class="refresh" id="refresh" type="button">Refresh status</button>
  <script>document.getElementById('refresh').addEventListener('click', function () { location.reload(); });</script>
  <div class="footer">Powered by VyapariHelp</div>
</div>
</body>
</html>`;
}

function statusSteps(current) {
  const FLOW = ['received', 'cutting', 'stitching', 'ready', 'delivered'];
  const SHORT = { received: 'Received', cutting: 'Cutting', stitching: 'Stitching', ready: 'Ready', delivered: 'Done' };
  const idx = FLOW.indexOf(current);
  return `<div class="steps">
    ${FLOW.map((s, i) => {
    const cls = i < idx ? 'done' : i === idx ? 'active' : '';
    return `<div class="step ${cls}"><div class="dot"></div><div class="label">${SHORT[s]}</div></div>`;
  }).join('\n    ')}
  </div>`;
}
