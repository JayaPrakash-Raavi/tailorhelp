// TailorHelp in the browser: listen, show the draft, save on one tap, answer out loud.
import { LANGS, EXAMPLES, VOICE, t as translate } from './i18n.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const remember = (k, v) => {
  try {
    if (v === undefined) return localStorage.getItem(k);
    localStorage.setItem(k, v);
  } catch { /* private window: settings just aren't remembered */ }
  return null;
};

const S = {
  lang: LANGS[remember('lang')] ? remember('lang') : 'te',
  mode: remember('mode') === 'local' ? 'local' : 'browser',
  data: null,
  draft: null,
  rec: null,
  listening: false,
};

const t = (key, params) => translate(S.lang, key, params);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const fmtDate = (iso) => (iso
  ? new Intl.DateTimeFormat(LANGS[S.lang].locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`))
  : '—');
const serviceName = (s) => (s ? s[`name_${S.lang}`] || s.name_en : '');
const serviceById = (id) => S.data.services.find((s) => s.id === Number(id));
const serviceByKey = (key) => S.data.services.find((s) => s.key === key);
const customerById = (id) => S.data.customers.find((c) => c.id === Number(id));
const isOpen = (o) => !['delivered', 'cancelled'].includes(o.status);
const MEASURE_FIELDS = ['chest', 'waist', 'length', 'shoulder', 'sleeve', 'neck', 'hip'];
const SAVABLE = ['new_order', 'measurement', 'payment', 'status'];
// "save" / "సేవ్" / "रद्द" said on its own while a draft is open. Anything longer is a new sentence.
function voiceCommand(text) {
  const n = text.toLowerCase().replace(/[.,!?।|]/g, ' ').replace(/\s+/g, ' ').trim();
  return VOICE.save.includes(n) ? 'save' : VOICE.cancel.includes(n) ? 'cancel' : null;
}

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || String(res.status)), { body: json, status: res.status });
  return json;
}

function toast(msg, ms = 4000) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, ms);
}

function speak(text) {
  if (!('speechSynthesis' in window) || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = LANGS[S.lang].speech;
  const voice = speechSynthesis.getVoices().find((v) => v.lang.replace('_', '-').toLowerCase().startsWith(S.lang));
  if (voice) u.voice = voice;
  speechSynthesis.speak(u);
}

// A reply key from the server, put into words in the current language.
function replyText({ key, params = {} }) {
  const p = { ...params };
  if (p.date) p.date = fmtDate(p.date);
  if (p.status) p.status = t(`st_${p.status}`);
  if (key === 'rOrder' && params.date) key = 'rOrderDue';
  return t(key, p);
}

// ---------------------------------------------------------------- lists
const itemsText = (o) => o.items.map((i) => `${i.qty}× ${serviceName(serviceById(i.serviceId))}`).join(', ');
const badge = (status) => `<span class="badge st-${esc(status)}">${esc(t(`st_${status}`))}</span>`;

function orderLi(o) {
  return `<li>
    <div class="row-main"><strong>#${o.id} ${esc(o.customer)}</strong> ${badge(o.status)}</div>
    <div class="row-sub">${esc(itemsText(o))}</div>
    <div class="row-sub muted">${esc(t('due'))}: ${esc(fmtDate(o.dueDate))} · ${esc(t('balance'))}: ${money(o.balance)}</div>
  </li>`;
}

const listOrEmpty = (orders) => (orders.length ? orders.map(orderLi).join('') : `<li class="muted">${esc(t('noOrders'))}</li>`);

function renderLists() {
  const open = S.data.orders.filter(isOpen);
  $('#due-today').innerHTML = listOrEmpty(open.filter((o) => o.dueDate === todayISO() && o.status !== 'ready'));
  $('#ready').innerHTML = listOrEmpty(open.filter((o) => o.status === 'ready'));
}

function table(head, rows) {
  return `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

function renderOrders() {
  $('#orders-table').innerHTML = table(
    ['#', t('customer'), t('items'), t('due'), t('stage'), t('total'), t('paid'), t('balance')],
    S.data.orders.map((o) => [o.id, esc(o.customer), esc(itemsText(o)), esc(fmtDate(o.dueDate)), badge(o.status), money(o.total), money(o.paid), money(o.balance)]),
  );
}

function renderCustomers() {
  $('#customers-table').innerHTML = table(
    [t('name'), t('phone'), t('measured'), t('balance')],
    S.data.customers.map((c) => {
      const m = S.data.measurements.filter((x) => x.customerId === c.id).map((x) => `${esc(serviceName(serviceByKey(x.garment)))} (${esc(t('version'))} ${x.version}): `
        + Object.entries(x.values).map(([k, v]) => `${esc(t(`f_${k}`))} ${v}`).join(', ')).join('<br>');
      const owed = S.data.orders.filter((o) => o.customerId === c.id && isOpen(o)).reduce((s, o) => s + o.balance, 0);
      return [esc(c.name), esc(c.phone), m || '<span class="muted">—</span>', money(owed)];
    }),
  );
}

function renderPrices() {
  $('#prices-table').innerHTML = table(
    [t('items'), 'English · తెలుగు · हिन्दी · தமிழ்', t('price')],
    S.data.services.map((s) => [`<strong>${esc(serviceName(s))}</strong>`, `<span class="muted">${esc([s.name_en, s.name_te, s.name_hi, s.name_ta].join(' · '))}</span>`, money(s.price)]),
  );
}

// ---------------------------------------------------------------- the draft card
function customerField() {
  const d = S.draft;
  const selected = d.customer?.id ?? (d.newCustomer ? 'new' : '');
  const first = new Set(d.candidates?.map((c) => c.id));
  const ordered = [...S.data.customers].sort((a, b) => (first.has(b.id) - first.has(a.id)) || a.name.localeCompare(b.name));
  const options = [
    `<option value="">${esc(t('pick'))}</option>`,
    d.intent === 'new_order' ? `<option value="new"${selected === 'new' ? ' selected' : ''}>+ ${esc(t('newCustomer'))}</option>` : '',
    ...ordered.map((c) => `<option value="${c.id}"${c.id === selected ? ' selected' : ''}>${first.has(c.id) ? '★ ' : ''}${esc(c.name)} · ${esc(c.phone)}</option>`),
  ].join('');
  return `
    ${d.candidates?.length && !d.customer ? `<p class="warn">${esc(t('whichOne'))}</p>` : ''}
    ${d.heardName && d.customer ? `<p class="warn">${esc(t('checkName', { heard: d.heardName, name: d.customer.name }))}</p>` : ''}
    <label class="field"><span>${esc(t('customer'))}</span><select data-k="customer" data-rerender>${options}</select></label>
    ${selected === 'new' ? `<div class="grid-2 tight">
      <label class="field"><span>${esc(t('name'))}</span><input data-k="newName" value="${esc(d.newCustomer?.name)}"></label>
      <label class="field"><span>${esc(t('phone'))}</span><input data-k="newPhone" inputmode="tel" value="${esc(d.newCustomer?.phone)}"></label>
    </div>` : ''}`;
}

function orderField(preferBalance) {
  const d = S.draft;
  const mine = S.data.orders.filter((o) => (d.customer && o.customerId === d.customer.id && isOpen(o)) || o.id === Number(d.orderId));
  const pick = d.orderId ?? (preferBalance ? mine.find((o) => o.balance > 0) : mine[0])?.id;
  return `<label class="field"><span>${esc(t('order'))}</span><select data-k="orderId">
    <option value="">${esc(t('pick'))}</option>
    ${mine.map((o) => `<option value="${o.id}"${o.id === Number(pick) ? ' selected' : ''}>#${o.id} · ${esc(itemsText(o))} · ${esc(t('balance'))} ${money(o.balance)}</option>`).join('')}
  </select></label>`;
}

const select = (k, values, current, label) => `<select data-k="${k}">${values.map((v) => `<option value="${esc(v)}"${v === current ? ' selected' : ''}>${esc(label(v))}</option>`).join('')}</select>`;

function itemsField() {
  const rows = (S.draft.items ?? []).map((it, i) => {
    const s = serviceById(it.serviceId);
    return `<tr data-row="${i}">
      <td>${select('serviceId', S.data.services.map((x) => String(x.id)), String(it.serviceId), (id) => `${serviceName(serviceById(id))} · ${money(serviceById(id).price)}`)}</td>
      <td><input data-k="qty" type="number" min="1" max="100" value="${esc(it.qty)}" class="qty"></td>
      <td class="num">${money((s?.price ?? 0) * it.qty)}</td>
      <td><button type="button" class="link" data-action="remove-item" data-i="${i}" aria-label="${esc(t('remove'))}">✕</button></td>
    </tr>`;
  }).join('');
  const total = (S.draft.items ?? []).reduce((sum, it) => sum + (serviceById(it.serviceId)?.price ?? 0) * it.qty, 0);
  return `<div class="field"><span>${esc(t('items'))}</span>
    <table class="items"><tbody>${rows}</tbody>
      <tfoot><tr><td><button type="button" class="link" data-action="add-item">+ ${esc(t('addItem'))}</button></td><td></td><td class="num"><strong>${money(total)}</strong></td><td></td></tr></tfoot>
    </table></div>`;
}

function bodyFor(d) {
  if (d.intent === 'new_order') {
    return `${customerField()}${itemsField()}
      <div class="grid-2 tight">
        <label class="field"><span>${esc(t('due'))}</span><input data-k="dueDate" type="date" value="${esc(d.dueDate)}"></label>
        <label class="field"><span>${esc(t('advance'))}</span><input data-k="advance" type="number" min="0" value="${esc(d.advance)}"></label>
      </div>`;
  }
  if (d.intent === 'measurement') {
    const garments = S.data.services.filter((s) => s.kind === 'garment');
    return `${customerField()}
      <div class="grid-2 tight">
        <label class="field"><span>${esc(t('garment'))}</span>${select('garment', garments.map((g) => g.key), d.garment ?? garments[0].key, (k) => serviceName(serviceByKey(k)))}</label>
        <label class="field"><span>${esc(t('unit'))}</span>${select('unit', ['in', 'cm'], d.unit ?? 'in', (u) => u)}</label>
      </div>
      <div class="measure-grid">${MEASURE_FIELDS.map((f) => `<label class="field"><span>${esc(t(`f_${f}`))}</span>
        <input data-k="m_${f}" type="number" step="0.25" min="0" value="${esc(d.values?.[f])}"></label>`).join('')}</div>`;
  }
  if (d.intent === 'payment') {
    return `${d.orderId ? '' : customerField()}${orderField(true)}
      <div class="grid-2 tight">
        <label class="field"><span>${esc(t('amount'))}</span><input data-k="amount" type="number" min="1" value="${esc(d.amount)}"></label>
        <label class="field"><span>${esc(t('method'))}</span>${select('method', ['cash', 'upi', 'card'], d.method ?? 'cash', (m) => t(`m_${m}`))}</label>
      </div>`;
  }
  if (d.intent === 'status') {
    return `${d.orderId ? '' : customerField()}${orderField(false)}
      <label class="field"><span>${esc(t('stage'))}</span>${select('status', ['received', 'cutting', 'stitching', 'ready', 'delivered', 'cancelled'], d.status, (s) => t(`st_${s}`))}</label>`;
  }
  if (d.intent === 'question') {
    const orders = S.data.orders.filter((o) => d.answer?.orderIds?.includes(o.id));
    return `<p class="answer">${esc(replyText(d.answer))}</p>${orders.length ? `<ul class="order-list">${orders.map(orderLi).join('')}</ul>` : ''}`;
  }
  return `<p class="answer">${esc(t('rUnknown'))}</p>`;
}

function renderDraft() {
  const d = S.draft;
  const el = $('#draft');
  if (!d) { el.hidden = true; el.innerHTML = ''; return; }
  const canSave = SAVABLE.includes(d.intent);
  el.innerHTML = `
    <div class="draft-head">
      <h2>${esc(t(d.intent))}</h2>
      ${d.via === 'local-ai' ? `<span class="pill">${esc(t('viaAi'))}</span>` : ''}
    </div>
    <p class="heard"><span class="muted">${esc(t('heard'))}:</span> “${esc(d.text)}”</p>
    <form id="draft-form">${bodyFor(d)}
      <div class="actions">
        ${canSave ? `<button type="submit" class="btn primary">${esc(t('save'))}</button>` : ''}
        <button type="button" class="btn" data-action="close">${esc(canSave ? t('cancel') : t('close'))}</button>
      </div>
      ${canSave ? `<p class="muted hint">${esc(t('sayToSave'))}</p>` : ''}
    </form>`;
  el.hidden = false;
}

// Copy what is on screen back into the draft, so edits survive a re-render and reach the server.
function readDraft() {
  const d = S.draft;
  const val = (k, root = $('#draft')) => $(`[data-k="${k}"]`, root)?.value;
  const cust = val('customer');
  if (cust !== undefined) {
    if (cust === 'new') { d.customer = null; d.newCustomer = { name: val('newName') ?? d.newCustomer?.name ?? d.heardName ?? '', phone: val('newPhone') ?? '' }; }
    else if (cust) { const c = customerById(cust); d.customer = c ? { id: c.id, name: c.name, phone: c.phone } : null; d.newCustomer = null; }
    else { d.customer = null; d.newCustomer = null; }
  }
  if (d.intent === 'new_order') {
    d.items = $$('#draft tr[data-row]').map((row) => ({ serviceId: Number(val('serviceId', row)), qty: Number(val('qty', row)) || 1 }));
    d.dueDate = val('dueDate') || null;
    d.advance = val('advance') ? Number(val('advance')) : null;
  }
  if (d.intent === 'measurement') {
    d.garment = val('garment');
    d.unit = val('unit');
    d.values = Object.fromEntries(MEASURE_FIELDS.map((f) => [f, val(`m_${f}`)]).filter(([, v]) => v !== '' && v !== undefined).map(([f, v]) => [f, Number(v)]));
  }
  if (d.intent === 'payment') { d.amount = Number(val('amount')) || null; d.method = val('method'); }
  if (d.intent === 'status') d.status = val('status');
  if (val('orderId') !== undefined) d.orderId = val('orderId') ? Number(val('orderId')) : null;
}

async function save() {
  readDraft();
  try {
    const out = await api('/api/commit', { draft: S.draft, today: todayISO() });
    const { reply, ...data } = out;
    S.data = data;
    const text = replyText(reply);
    speak(text);
    renderAfterSave(reply, text);
    renderLists(); renderOrders(); renderCustomers();
  } catch (e) {
    const fields = e.body?.fields?.map((f) => t(`e_${f}`)).join(', ');
    toast(fields ? `${t('missing')} ${fields}` : String(e.message));
  }
}

function renderAfterSave(reply, text) {
  S.draft = null;
  const el = $('#draft');
  const p = reply.params ?? {};
  const wa = reply.key === 'rStatus' && p.status === 'ready' && p.phone
    ? `https://wa.me/91${encodeURIComponent(p.phone.replace(/\D/g, '').slice(-10))}?text=${encodeURIComponent(t('readyMsg', { name: p.name, id: p.id }))}`
    : null;
  el.innerHTML = `<div class="saved">
    <p class="answer">✓ ${esc(text)}</p>
    ${wa ? `<a class="btn" href="${wa}" target="_blank" rel="noopener">${esc(t('sendWhatsApp'))}</a>` : ''}
    <button type="button" class="btn" data-action="close">${esc(t('close'))}</button>
  </div>`;
  el.hidden = false;
}

async function understand(text) {
  $('#transcript').textContent = text;
  const command = S.draft && SAVABLE.includes(S.draft.intent) ? voiceCommand(text) : null;
  if (command === 'save') return save();
  if (command === 'cancel') { S.draft = null; renderDraft(); return; }
  $('#mic-label').textContent = t('micWorking');
  try {
    const { draft } = await api('/api/parse', { text, lang: S.lang, today: todayISO() });
    S.draft = draft;
    renderDraft();
    $('#draft').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    if (draft.intent === 'question') speak(replyText(draft.answer));
    else if (draft.intent === 'unknown') speak(t('rUnknown'));
    else if (draft.candidates?.length && !draft.customer) speak(t('whichOne'));
  } catch (e) {
    toast(String(e.message));
  } finally {
    $('#mic-label').textContent = t('micIdle');
  }
}

// ---------------------------------------------------------------- listening
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

function setListening(on) {
  S.listening = on;
  $('#mic').classList.toggle('on', on);
  $('#mic-label').textContent = t(on ? 'micListening' : 'micIdle');
}

function listenInBrowser() {
  if (!Recognition) { toast(t('noSpeech'), 7000); $('#type-input').focus(); return; }
  const rec = new Recognition();
  rec.lang = LANGS[S.lang].speech;
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  let finalText = '';
  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
      else interim += e.results[i][0].transcript;
    }
    $('#transcript').textContent = finalText + interim;
  };
  rec.onerror = (e) => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast(t('micBlocked'), 7000);
    else if (!['no-speech', 'aborted'].includes(e.error)) toast(e.error);
  };
  rec.onend = () => {
    setListening(false);
    const text = finalText.trim() || $('#transcript').textContent.trim();
    if (text) understand(text);
  };
  $('#transcript').textContent = '';
  S.rec = rec;
  rec.start();
  setListening(true);
}

async function listenLocally() {
  if (!S.data.features.localSpeech) {
    toast(t('localNotSet'), 7000);
    setMode('browser');
    return listenInBrowser();
  }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { toast(t('micBlocked'), 7000); return; }
  const chunks = [];
  const rec = new MediaRecorder(stream);
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.onstop = async () => {
    stream.getTracks().forEach((tr) => tr.stop());
    setListening(false);
    $('#mic-label').textContent = t('micWorking');
    const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
    try {
      const res = await fetch(`/api/transcribe?lang=${S.lang}`, { method: 'POST', headers: { 'content-type': blob.type }, body: blob });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message || body.error);
      if (body.text) await understand(body.text);
    } catch (e) {
      toast(String(e.message));
    } finally {
      $('#mic-label').textContent = t('micIdle');
    }
  };
  $('#transcript').textContent = '';
  S.rec = rec;
  rec.start();
  setListening(true);
}

function toggleMic() {
  if (S.listening) { S.rec?.stop(); return; }
  window.speechSynthesis?.cancel();
  (S.mode === 'local' ? listenLocally : listenInBrowser)();
}

function setMode(mode) {
  S.mode = mode;
  remember('mode', mode);
  $('#speech-mode').value = mode;
}

// ---------------------------------------------------------------- page
function applyText() {
  document.documentElement.lang = S.lang;
  $$('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); });
  $$('[data-t-placeholder]').forEach((el) => { el.placeholder = t(el.dataset.tPlaceholder); });
  $('#mic').setAttribute('aria-label', t('micIdle'));
  $('#examples').innerHTML = EXAMPLES[S.lang].map((ex) => `<button type="button" class="chip">${esc(ex)}</button>`).join('');
}

function renderAll() {
  applyText();
  renderLists(); renderOrders(); renderCustomers(); renderPrices();
  if (S.draft) renderDraft();
}

function wire() {
  $('#lang').innerHTML = Object.entries(LANGS).map(([k, v]) => `<option value="${k}"${k === S.lang ? ' selected' : ''}>${v.label}</option>`).join('');
  $('#lang').addEventListener('change', (e) => { if (S.draft) readDraft(); S.lang = e.target.value; remember('lang', S.lang); renderAll(); });
  $('#speech-mode').value = S.mode;
  $('#speech-mode').addEventListener('change', (e) => {
    setMode(e.target.value);
    if (S.mode === 'local' && !S.data.features.localSpeech) { toast(t('localNotSet'), 7000); setMode('browser'); }
  });
  $('#mic').addEventListener('click', toggleMic);
  $('#type-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('#type-input').value.trim();
    if (text) understand(text);
  });
  $('#examples').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (chip) { $('#type-input').value = chip.textContent; understand(chip.textContent); }
  });
  $$('.tabs [data-tab]').forEach((b) => b.addEventListener('click', () => {
    $$('.tabs [data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    $$('.tab-panel').forEach((p) => { p.hidden = p.id !== `tab-${b.dataset.tab}`; });
  }));
  const draft = $('#draft');
  draft.addEventListener('submit', (e) => { e.preventDefault(); save(); });
  draft.addEventListener('change', (e) => {
    if (!S.draft) return;
    readDraft();
    if (e.target.matches('[data-rerender], [data-k="serviceId"], [data-k="qty"]')) renderDraft();
  });
  draft.addEventListener('click', (e) => {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (!action) return;
    if (action === 'close') { S.draft = null; renderDraft(); return; }
    readDraft();
    if (action === 'add-item') S.draft.items.push({ serviceId: S.data.services[0].id, qty: 1 });
    if (action === 'remove-item') S.draft.items.splice(Number(e.target.closest('[data-i]').dataset.i), 1);
    renderDraft();
  });
  $('#reset').addEventListener('click', async () => {
    S.data = await api('/api/reset', {});
    S.draft = null;
    renderAll();
    toast(t('savedOk'));
  });
}

// A link can open the counter in a language with a sentence already said:
// /?lang=hi&say=फातिमा ने 500 यूपीआई से दिए  (handy for demos and for trying it without a mic)
const query = new URLSearchParams(location.search);
if (LANGS[query.get('lang')]) S.lang = query.get('lang');

wire();
S.data = await api('/api/state');
if (S.mode === 'local' && !S.data.features.localSpeech) setMode('browser');
renderAll();
if (query.get('say')) understand(query.get('say').slice(0, 500));
