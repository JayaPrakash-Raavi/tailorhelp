// Voice Bill tab: mic-first dynamic customer bill & custom fields UI.

export function createVoiceBillController(deps) {
  const {
    $, $$, api, toast, t, esc, num, fmtDate, fmtPhone, waLink, icon, phone10, todayISO,
    getState, startMic, closeLangMenus, onCustomers, speak, hush,
  } = deps;

  const vb = {
    bills: [],
    activeId: null,
    mode: 'create',
    query: '',
    changedKeys: [],
    busy: false,
    loaded: false,
    pendingConfirm: null,
    currentInvoice: null,
  };

  const activeBill = () => vb.bills.find((b) => b.id === vb.activeId) ?? null;

  function deriveInvoiceItems(bill) {
    if (!bill) return [];
    if (bill.items?.length) {
      return bill.items.map((it) => ({
        name: it.name,
        qty: it.qty || 1,
        price: it.price || 0,
      }));
    }
    const categories = new Set();
    for (const f of bill.fields ?? []) {
      if (f.category) categories.add(f.category);
    }
    if (categories.size > 0) {
      return [...categories].map((cat) => ({
        name: cat,
        qty: 1,
        price: 0,
      }));
    }
    const labels = (bill.fields ?? []).map((f) => (f.label || '').toLowerCase());
    if (labels.some((l) => l.includes('blouse') || l.includes('బ్లౌజ్') || l.includes('ब्लाउज') || l.includes('பிளவுஸ்'))) {
      return [{ name: 'Blouse stitching', qty: 1, price: 350 }];
    }
    return [{ name: t('vbItemName'), qty: 1, price: 0 }];
  }

  function renderFieldRows(fields, changedSet) {
    if (!fields?.length) {
      return `<p class="muted vb-empty-fields">${esc(t('vbNoFields'))}</p>`;
    }
    let currentCategory = undefined;
    let currentSubCategory = undefined;
    const out = [];

    fields.forEach((f, idx) => {
      if (f.category !== currentCategory) {
        currentCategory = f.category;
        currentSubCategory = undefined;
        if (currentCategory) {
          const iconEmoji = currentCategory.toLowerCase().includes('blouse') ? '👚' : '👗';
          out.push(`
            <div class="vb-group-header">
              <span class="vb-group-title">${iconEmoji} ${esc(currentCategory)}</span>
            </div>
          `);
        }
      }
      if (f.subCategory !== currentSubCategory) {
        currentSubCategory = f.subCategory;
        if (currentSubCategory) {
          const iconEmoji = currentSubCategory.toLowerCase().includes('pant') ? '👖' : '✂️';
          out.push(`
            <div class="vb-subgroup-header">
              <span class="vb-subgroup-title">${iconEmoji} ${esc(currentSubCategory)}</span>
            </div>
          `);
        }
      }
      out.push(`
        <div class="vb-row${changedSet.has(f.key) ? ' changed' : ''}${f.isNote ? ' vb-row-note' : ''}" data-vb-row="${idx}">
          <div class="vb-label-wrap">
            <input class="vb-row-label" type="text" value="${esc(f.label)}" data-vb-col="label" aria-label="${esc(t('vbFieldLabel'))}">
            ${f.isNote ? `<span class="vb-note-badge">${esc(t('vbStyleNote'))}</span>` : ''}
          </div>
          <input class="vb-row-val${f.value === '' ? ' is-empty' : ''}" type="text" value="${esc(f.value)}" data-vb-col="value" placeholder="—" aria-label="${esc(t('vbFieldValue'))}">
          <select data-vb-col="unit" aria-label="${esc(t('unit'))}">
            <option value=""${f.unit === '' ? ' selected' : ''}>${esc(t('vbUnitNone'))}</option>
            <option value="cm"${f.unit === 'cm' ? ' selected' : ''}>cm</option>
            <option value="in"${f.unit === 'in' ? ' selected' : ''}>in</option>
          </select>
          <button type="button" class="x-btn" data-vb-remove-row="${idx}" aria-label="${esc(t('remove'))}">${icon('x')}</button>
        </div>
      `);
    });

    return out.join('');
  }

  const billTextSummary = (b) => {
    const lines = [b.customerName || t('customer')];
    if (b.phone) lines.push(fmtPhone(b.phone));
    if (b.items?.length) lines.push(b.items.map((it) => `${it.qty}x ${it.name}`).join(', '));
    for (const f of b.fields ?? []) {
      const val = f.value ? `${f.value}${f.unit ? ` ${f.unit}` : ''}` : '—';
      lines.push(`${f.label}: ${val}`);
    }
    if (b.dueDate) lines.push(`${t('readyOn')}: ${fmtDate(b.dueDate)}`);
    if (b.advance > 0) lines.push(`${t('advance')}: ₹${num(b.advance)}`);
    return lines.join('\n');
  };

  function customerSavedExtras(bill) {
    if (!bill) return [];
    const haveKeys = new Set((bill.fields ?? []).map((f) => f.key));
    const whoName = bill.customerName?.trim().toLowerCase();
    const whoPhone = phone10(bill.phone);
    const seen = new Map();
    for (const other of vb.bills) {
      if (other.id === bill.id) continue;
      const sameId = bill.customerId && other.customerId === bill.customerId;
      const sameName = whoName && other.customerName?.trim().toLowerCase() === whoName;
      const samePhone = whoPhone.length === 10 && phone10(other.phone) === whoPhone;
      if (!sameId && !sameName && !samePhone) continue;
      for (const f of other.fields ?? []) {
        if (!haveKeys.has(f.key) && !seen.has(f.key)) {
          seen.set(f.key, { key: f.key, label: f.label, value: f.value, unit: f.unit });
        }
      }
    }
    return [...seen.values()];
  }

  function renderExamples() {
    const el = $('#vb-examples');
    if (!el) return;
    el.innerHTML = ['vbExample1', 'vbExample2', 'vbExample3']
      .map((k) => `<button type="button" class="chip" data-vb-example="${esc(t(k))}">${esc(t(k))}</button>`)
      .join('');
  }

  function renderMode() {
    $$('#vb-mode [data-vb-mode]').forEach((b) => {
      const target = b.dataset.vbMode;
      b.setAttribute('aria-pressed', String(target === vb.mode));
      if (target === 'update') b.disabled = !activeBill();
    });
  }

  function renderActive() {
    const el = $('#vb-active');
    if (!el) return;
    if (vb.pendingConfirm) {
      el.innerHTML = `
        <div class="vb-confirm-card" id="vb-confirm-card">
          <div class="vb-confirm-head">
            ${icon('help')}
            <span class="vb-confirm-title">${esc(vb.pendingConfirm.customerName || t('customer'))}</span>
          </div>
          <p class="vb-confirm-prompt">${esc(vb.pendingConfirm.promptText)}</p>
          <div class="vb-confirm-actions">
            <button type="button" class="btn primary" data-vb-confirm-choice="update">
              ${icon('pencil')} <span>${esc(t('vbBtnUpdateOrder', { id: vb.pendingConfirm.existingBillId }))}</span>
            </button>
            <button type="button" class="btn secondary" data-vb-confirm-choice="create">
              ${icon('plus')} <span>${esc(t('vbBtnNewOrder'))}</span>
            </button>
            <button type="button" class="btn quiet" data-vb-confirm-choice="cancel">
              ${esc(t('cancel'))}
            </button>
          </div>
        </div>
      `;
      return;
    }
    const b = activeBill();
    if (!b) {
      el.innerHTML = `<div class="vb-empty">${esc(t('vbEmpty'))}</div>`;
      return;
    }
    const d10 = phone10(b.phone);
    const msg = billTextSummary(b);
    const extras = customerSavedExtras(b);
    const changedSet = new Set(vb.changedKeys);
    const isCardMic = getState().listening && getState().listenFor === 'vb-card';

    el.innerHTML = `
      <article class="vb-bill" data-bill-id="${b.id}">
        <div class="vb-head">
          <div class="vb-cust">
            <div class="vb-badge-row">
              <span class="vb-id">${esc(t('vbBillTitle', { id: b.id }))}</span>
              <span class="vb-date">${esc(fmtDate(b.createdOn))}</span>
            </div>
            <input class="vb-name-input" type="text" value="${esc(b.customerName)}" data-vb-prop="customerName" aria-label="${esc(t('name'))}" placeholder="${esc(t('customer'))}">
            <div class="vb-phone-row">
              ${icon('phone')}
              <input class="vb-phone-input" type="tel" inputmode="tel" value="${esc(b.phone)}" data-vb-prop="phone" aria-label="${esc(t('phone'))}" placeholder="${esc(t('phone'))}">
              ${d10.length === 10 ? `<a class="btn small" href="tel:${esc(d10)}">${icon('phone')}${esc(t('call'))}</a>
                <a class="btn small wa" href="${waLink(b.phone, msg)}" target="_blank" rel="noopener">${icon('chat')}WhatsApp</a>` : ''}
            </div>
          </div>
          <div class="vb-head-actions">
            <button type="button" class="btn primary small vb-update-mic${isCardMic ? ' listening' : ''}" data-vb-card-mic>
              ${icon('mic')}<span>${esc(t(isCardMic ? 'micListening' : 'vbUpdateVoice'))}</span>
            </button>
            <button type="button" class="btn small primary vb-bill-btn" data-vb-open-invoice>
              🧾 <span>${esc(t('vbGenerateBill'))}</span>
            </button>
            <button type="button" class="btn small" data-vb-copy>${esc(t('vbCopyBill'))}</button>
            <button type="button" class="link-btn quiet danger" data-vb-delete="${b.id}"><span class="label">${esc(t('remove'))}</span></button>
          </div>
        </div>
        ${b.spoken ? `<p class="vb-heard">${esc(t('heard'))}: <q>${esc(b.spoken)}</q></p>` : ''}
        ${b.refinedText ? `<div class="vb-refined"><span class="vb-refined-tag">${b.refinedBy ? `✨ ${esc(t('vbRefinedLabel'))}` : esc(t('vbSummaryLabel'))}</span><pre class="vb-refined-body">${esc(b.refinedText)}</pre></div>` : ''}
        ${b.items?.length || b.dueDate || b.advance > 0 ? `<div class="vb-items-strip">
          ${(b.items ?? []).map((it) => `<span class="vb-item-chip">${esc(it.qty)}× ${esc(it.name)} — ₹${num(it.price * it.qty)}</span>`).join('')}
          ${b.dueDate ? `<span class="vb-item-chip">${esc(t('readyOnDate', { date: fmtDate(b.dueDate) }))}</span>` : ''}
          ${b.advance > 0 ? `<span class="vb-item-chip">${esc(t('advanceAmt', { amount: num(b.advance) }))}</span>` : ''}
        </div>` : ''}
        <div class="vb-rows">
          ${renderFieldRows(b.fields, changedSet)}
        </div>
        <div class="vb-card-tools">
          <button type="button" class="link-btn" data-vb-add-field>${icon('plus')}${esc(t('vbAddField'))}</button>
          ${extras.length ? `<button type="button" class="link-btn" data-vb-load-extras>${icon('refresh')}${esc(t('vbLoadFields', { name: b.customerName }))} (${extras.length})</button>` : ''}
        </div>
        ${b.fields?.length ? `<div class="vb-preview">${esc(msg)}</div>` : ''}
      </article>
    `;
  }

  function renderList() {
    const el = $('#vb-list');
    if (!el) return;
    const q = vb.query.trim().toLowerCase();
    const list = vb.bills.filter((b) => !q
      || b.customerName.toLowerCase().includes(q)
      || b.phone.includes(q)
      || (b.fields ?? []).some((f) => f.label.toLowerCase().includes(q) || String(f.value).toLowerCase().includes(q)));
    if (!list.length) {
      el.innerHTML = `<div class="empty big">${icon('inbox')}<span>${esc(t(vb.bills.length ? 'noResults' : 'noOrders'))}</span></div>`;
      return;
    }
    el.innerHTML = list.map((b) => `<button type="button" class="vb-card-item" data-vb-pick="${b.id}"${b.id === vb.activeId ? ' aria-current="true"' : ''}>
      <span class="vb-card-top">
        <span class="vb-id">#${b.id}</span>
        <span class="who">${esc(b.customerName || t('customer'))}</span>
        ${b.phone ? `<span class="sub">${esc(fmtPhone(b.phone))}</span>` : ''}
        <span class="sub vb-card-date">${esc(fmtDate(b.createdOn))}</span>
      </span>
      ${b.fields?.length ? `<span class="vb-card-lines">${b.fields.map((f) => `<span class="vb-chip-val">${esc(f.label)}: ${esc(f.value || '—')}${f.unit ? ` ${esc(f.unit)}` : ''}</span>`).join('')}</span>` : ''}
    </button>`).join('');
  }

  function render() {
    renderExamples();
    renderMode();
    renderActive();
    renderList();
  }

  async function load() {
    try {
      const { bills = [] } = await api('/api/voice-bills');
      vb.bills = bills;
      vb.loaded = true;
      if (!activeBill() && vb.bills.length) vb.activeId = vb.bills[0].id;
      render();
    } catch {
      /* handled softly on active view */
    }
  }

  function readActiveFromDom() {
    const b = activeBill();
    if (!b) return null;
    const root = $('#vb-active .vb-bill');
    if (!root) return b;
    const customerName = root.querySelector('[data-vb-prop="customerName"]')?.value.trim() || b.customerName;
    const phone = root.querySelector('[data-vb-prop="phone"]')?.value.trim() ?? b.phone;
    const fields = $$('[data-vb-row]', root).map((row) => {
      const idx = Number(row.dataset.vbRow);
      const prev = b.fields?.[idx];
      const label = row.querySelector('[data-vb-col="label"]')?.value.trim() ?? '';
      const value = row.querySelector('[data-vb-col="value"]')?.value.trim() ?? '';
      const unit = row.querySelector('[data-vb-col="unit"]')?.value ?? '';
      return {
        key: prev?.key || label.toLowerCase().replace(/\s+/g, '_'),
        label,
        value,
        unit,
        category: prev?.category ?? null,
        subCategory: prev?.subCategory ?? null,
        ...(prev?.isNote ? { isNote: true } : {}),
      };
    }).filter((f) => f.label);
    return { ...b, customerName, phone, fields };
  }

  async function persistBill(updated) {
    if (!updated) return;
    try {
      const { bill, bills, customers } = await api('/api/voice-bills/update', updated);
      vb.bills = bills;
      vb.activeId = bill.id;
      if (customers) onCustomers(customers);
      render();
    } catch (e) {
      toast(e?.body?.message || e.message);
    }
  }

  async function executeConfirmChoice(choice) {
    if (!vb.pendingConfirm) return;
    const pending = vb.pendingConfirm;
    vb.pendingConfirm = null;
    render();
    const lang = getState().lang || 'te';
    try {
      const res = await api('/api/voice-bills', {
        text: pending.text,
        confirmChoice: choice,
        billId: pending.existingBillId,
        today: todayISO(),
      });
      vb.bills = res.bills;
      vb.activeId = res.bill.id;
      vb.changedKeys = res.changedKeys ?? [];
      if (res.customers) onCustomers(res.customers);
      $('#vb-input').value = '';
      const voiceFeedback = choice === 'update'
        ? t('vbUpdatedVoice', { name: res.bill.customerName })
        : t('vbCreatedVoice', { name: res.bill.customerName });
      speak(voiceFeedback, { lang });
      toast(t(res.action === 'updated' ? 'vbUpdated' : 'vbCreated', { id: res.bill.id, name: res.bill.customerName }));
      render();
      setTimeout(() => { vb.changedKeys = []; }, 2500);
    } catch (e) {
      toast(e?.body?.message || t('tryAgainLater'));
    }
  }

  async function submitSpeech(text, { forceUpdate = false } = {}) {
    text = String(text ?? '').trim();
    if (!text || vb.busy) return;

    if (vb.pendingConfirm) {
      const norm = text.toLowerCase();
      const isUpdate = ['update', 'మార్చు', 'మార్చండి', 'బదలో', 'माற்று', 'ఉన్నది', 'yes', 'అవును', 'हाँ', 'சரி'].some((w) => norm.includes(w));
      const isNew = ['new', 'కొత్త', 'నయా', 'புது', 'కొత్తది', 'create'].some((w) => norm.includes(w));
      const isCancel = ['cancel', 'వద్దు', 'రద్దు', 'नहीं', 'வேண்டாம்'].some((w) => norm.includes(w));
      if (isUpdate) return executeConfirmChoice('update');
      if (isNew) return executeConfirmChoice('create');
      if (isCancel) {
        vb.pendingConfirm = null;
        render();
        return;
      }
      vb.pendingConfirm = null;
    }

    vb.busy = true;
    $('#vb-console').dataset.state = 'working';
    $('#vb-mic-label').textContent = t(getState().data?.features?.aiRefiner ? 'vbAiWorking' : 'micWorking');
    $('#vb-transcript').textContent = text;
    try {
      const mode = forceUpdate ? 'update' : vb.mode;
      const res = await api('/api/voice-bills', { text, mode, billId: vb.activeId, today: todayISO() });
      if (res.needsConfirmation) {
        const lang = getState().lang || 'te';
        const promptText = res.prompt?.[lang] || res.prompt?.en || t('vbAskDuplicate', { name: res.customerName, id: res.existingBillId });
        vb.pendingConfirm = {
          text,
          existingBillId: res.existingBillId,
          customerName: res.customerName,
          promptText,
        };
        render();
        // The AI speaks naturally in human voice (Telugu, Hindi, Tamil, English)
        speak(promptText, { lang });
        return;
      }
      vb.bills = res.bills;
      vb.activeId = res.bill.id;
      vb.changedKeys = res.changedKeys ?? [];
      if (res.customers) onCustomers(res.customers);
      $('#vb-input').value = '';
      const lang = getState().lang || 'te';
      const voiceFeedback = res.action === 'updated'
        ? t('vbUpdatedVoice', { name: res.bill.customerName })
        : t('vbCreatedVoice', { name: res.bill.customerName });
      speak(voiceFeedback, { lang });
      toast(t(res.action === 'updated' ? 'vbUpdated' : 'vbCreated', { id: res.bill.id, name: res.bill.customerName }));
      render();
      setTimeout(() => { vb.changedKeys = []; }, 2500);
    } catch (e) {
      toast(e?.body?.message || t('tryAgainLater'));
    } finally {
      vb.busy = false;
      $('#vb-console').dataset.state = 'idle';
      $('#vb-mic-label').textContent = t('micIdle');
    }
  }

  function formatInvoiceText(bill, inv) {
    const lines = [
      `🧾 ${t('vbInvoiceTitle')} #${bill.id}`,
      `${t('customer')}: ${bill.customerName || t('customer')}`,
    ];
    if (bill.phone) lines.push(`${t('phone')}: ${fmtPhone(bill.phone)}`);
    lines.push(`${t('date')}: ${fmtDate(bill.createdOn)}`);
    lines.push('------------------------');
    for (const it of inv.items) {
      lines.push(`${it.qty}x ${it.name} — ₹${num(it.price * it.qty)}`);
    }
    lines.push('------------------------');
    lines.push(`${t('vbSubtotal')}: ₹${num(inv.subtotal)}`);
    if (inv.advance > 0) lines.push(`${t('vbAdvance')}: ₹${num(inv.advance)}`);
    lines.push(`${t('vbBalanceDue')}: ₹${num(inv.balance)}`);
    lines.push('------------------------');
    lines.push('Thank you!');
    return lines.join('\n');
  }

  function renderInvoiceModal() {
    const inv = vb.currentInvoice;
    if (!inv) return;
    const b = vb.bills.find((x) => x.id === inv.billId) || activeBill();
    if (!b) return;

    inv.subtotal = inv.items.reduce((sum, it) => sum + (Number(it.price) || 0) * (Number(it.qty) || 1), 0);
    inv.balance = Math.max(0, inv.subtotal - (Number(inv.advance) || 0));

    const body = $('#vb-invoice-body');
    if (!body) return;

    const d10 = phone10(b.phone);
    const invoiceTxt = formatInvoiceText(b, inv);
    const isPriceMic = getState().listening && getState().listenFor === 'vb-price';

    body.innerHTML = `
      <div class="vb-invoice-sheet">
        <div class="sheet-head">
          <div>
            <h2 id="vb-invoice-title">${esc(t('vbInvoiceTitle'))} #${b.id}</h2>
            <p class="muted sheet-lede">${esc(t('vbInvoiceSub'))}</p>
          </div>
          <button type="button" class="x-btn" data-vb-close-invoice>${icon('x')}</button>
        </div>

        <div class="vb-invoice-customer-summary">
          <span class="who">👤 <strong>${esc(b.customerName || t('customer'))}</strong></span>
          ${b.phone ? `<span class="phone">📞 ${esc(fmtPhone(b.phone))}</span>` : ''}
          <span class="date">📅 ${esc(fmtDate(b.createdOn))}</span>
        </div>

        <div class="vb-voice-price-row">
          <button type="button" class="btn primary small vb-voice-price-btn${isPriceMic ? ' listening' : ''}" data-vb-voice-price>
            ${icon('mic')} <span>${esc(t(isPriceMic ? 'micListening' : 'vbSpeakPrices'))}</span>
          </button>
          <span class="sub muted">${esc(t('vbPriceVoicePrompt', { name: b.customerName || t('customer') }))}</span>
        </div>

        <div class="vb-invoice-table-wrap">
          <table class="vb-invoice-table">
            <thead>
              <tr>
                <th>${esc(t('vbItemName'))}</th>
                <th class="vb-col-qty">${esc(t('vbQty'))}</th>
                <th class="vb-col-price">${esc(t('vbCost'))}</th>
                <th class="vb-col-x"><span class="sr-only">${esc(t('remove'))}</span></th>
              </tr>
            </thead>
            <tbody id="vb-invoice-items-body">
              ${inv.items.map((it, idx) => `
                <tr class="vb-invoice-row" data-vb-inv-row="${idx}">
                  <td>
                    <input type="text" class="vb-inv-name" value="${esc(it.name)}" data-vb-inv-col="name" placeholder="${esc(t('vbItemName'))}">
                  </td>
                  <td>
                    <input type="number" class="vb-inv-qty" value="${it.qty || 1}" min="1" data-vb-inv-col="qty">
                  </td>
                  <td>
                    <div class="vb-price-input-wrap">
                      <span class="currency">₹</span>
                      <input type="number" class="vb-inv-price" value="${it.price || 0}" min="0" data-vb-inv-col="price">
                    </div>
                  </td>
                  <td>
                    <button type="button" class="x-btn" data-vb-remove-inv-item="${idx}">${icon('x')}</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
          <button type="button" class="link-btn small" data-vb-add-invoice-item>+ ${esc(t('vbItemName'))}</button>
        </div>

        <div class="vb-invoice-totals">
          <div class="vb-tot-row">
            <span>${esc(t('vbSubtotal'))}</span>
            <span id="vb-inv-subtotal">₹${num(inv.subtotal)}</span>
          </div>
          <div class="vb-tot-row">
            <span>${esc(t('vbAdvance'))}</span>
            <div class="vb-price-input-wrap" style="width: 120px;">
              <span class="currency">₹</span>
              <input type="number" id="vb-inv-advance" value="${inv.advance || 0}" min="0">
            </div>
          </div>
          <div class="vb-tot-row balance">
            <strong>${esc(t('vbBalanceDue'))}</strong>
            <strong id="vb-inv-balance">₹${num(inv.balance)}</strong>
          </div>
        </div>

        <div class="vb-invoice-actions">
          <button type="button" class="btn small" data-vb-print-invoice>🖨️ Print</button>
          <button type="button" class="btn small" data-vb-copy-invoice>📋 Copy</button>
          ${d10.length === 10 ? `<a class="btn small wa" href="${waLink(b.phone, invoiceTxt)}" target="_blank" rel="noopener">${icon('chat')} WhatsApp</a>` : ''}
          <button type="button" class="btn primary small" data-vb-save-invoice>${esc(t('save'))}</button>
        </div>
      </div>
    `;
  }

  function openInvoiceModal(bill) {
    if (!bill) return;
    vb.currentInvoice = {
      billId: bill.id,
      items: deriveInvoiceItems(bill),
      advance: bill.advance || 0,
      subtotal: 0,
      balance: 0,
    };
    renderInvoiceModal();
    const dlg = $('#vb-invoice-modal');
    if (dlg && !dlg.open) dlg.showModal();
    const lang = getState().lang || 'te';
    speak(t('vbPriceVoicePrompt', { name: bill.customerName || t('customer') }), { lang });
  }

  function closeInvoiceModal() {
    const dlg = $('#vb-invoice-modal');
    if (dlg?.open) dlg.close();
    vb.currentInvoice = null;
  }

  async function submitVoicePricing(text) {
    text = String(text ?? '').trim();
    if (!text || !vb.currentInvoice) return;
    const lang = getState().lang || 'te';
    try {
      const res = await api('/api/voice-bills/pricing', {
        text,
        items: vb.currentInvoice.items,
      });
      vb.currentInvoice.items = res.items;
      if (res.advance > 0) vb.currentInvoice.advance = res.advance;
      renderInvoiceModal();
      const feedback = lang === 'te'
        ? `ధరలు అప్‌డేట్ అయ్యాయి. మొత్తం ₹${num(res.total)}`
        : `Prices updated. Total ₹${num(res.total)}`;
      speak(feedback, { lang });
      toast(feedback);
    } catch (e) {
      toast(e?.body?.message || e.message);
    }
  }

  function wire() {
    $('#vb-mic')?.addEventListener('click', () => startMic('vb'));
    $('#vb-type-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      submitSpeech($('#vb-input').value);
    });
    $('#vb-mode')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-vb-mode]');
      if (!btn || btn.disabled) return;
      vb.mode = btn.dataset.vbMode;
      renderMode();
    });
    $('#vb-examples')?.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-vb-example]');
      if (chip) submitSpeech(chip.dataset.vbExample);
    });
    $('#vb-search')?.addEventListener('input', (e) => {
      vb.query = e.target.value;
      renderList();
    });
    $('#vb-list')?.addEventListener('click', (e) => {
      const pick = e.target.closest('[data-vb-pick]');
      if (!pick) return;
      vb.activeId = Number(pick.dataset.vbPick);
      vb.changedKeys = [];
      render();
      $('#vb-active')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });

    const activeEl = $('#vb-active');
    activeEl?.addEventListener('change', (e) => {
      if (e.target.matches('[data-vb-prop], [data-vb-col]')) persistBill(readActiveFromDom());
    });
    activeEl?.addEventListener('click', async (e) => {
      const confBtn = e.target.closest('[data-vb-confirm-choice]');
      if (confBtn) {
        const choice = confBtn.dataset.vbConfirmChoice;
        if (choice === 'cancel') {
          vb.pendingConfirm = null;
          render();
          return;
        }
        executeConfirmChoice(choice);
        return;
      }
      if (e.target.closest('[data-vb-card-mic]')) { startMic('vb-card'); return; }
      if (e.target.closest('[data-vb-open-invoice]')) {
        const b = readActiveFromDom();
        openInvoiceModal(b);
        return;
      }
      if (e.target.closest('[data-vb-copy]')) {
        const b = readActiveFromDom();
        if (b && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(billTextSummary(b)).catch(() => {});
          toast(t('vbCopied'));
        }
        return;
      }
      if (e.target.closest('[data-vb-add-field]')) {
        const b = readActiveFromDom();
        if (!b) return;
        const fields = [...(b.fields ?? []), { key: `custom_${Date.now()}`, label: 'Custom field', value: '', unit: 'cm' }];
        await persistBill({ ...b, fields });
        const lastInput = $$('#vb-active .vb-row-label').at(-1);
        lastInput?.focus();
        lastInput?.select();
        return;
      }
      if (e.target.closest('[data-vb-load-extras]')) {
        const b = readActiveFromDom();
        const extras = customerSavedExtras(b);
        if (!b || !extras.length) return;
        await persistBill({ ...b, fields: [...(b.fields ?? []), ...extras] });
        return;
      }
      const rem = e.target.closest('[data-vb-remove-row]');
      if (rem) {
        const b = readActiveFromDom();
        if (!b) return;
        const idx = Number(rem.dataset.vbRemoveRow);
        const fields = (b.fields ?? []).filter((_, i) => i !== idx);
        await persistBill({ ...b, fields });
        return;
      }
      const del = e.target.closest('[data-vb-delete]');
      if (del) {
        if (!del.classList.contains('armed')) {
          del.classList.add('armed');
          del.querySelector('.label').textContent = t('vbDeleteConfirm');
          setTimeout(() => { if (del.isConnected) { del.classList.remove('armed'); del.querySelector('.label').textContent = t('remove'); } }, 4000);
          return;
        }
        const id = Number(del.dataset.vbDelete);
        const { bills } = await api('/api/voice-bills/delete', { id });
        vb.bills = bills;
        if (vb.activeId === id) {
          vb.activeId = bills[0]?.id ?? null;
          if (!vb.activeId) vb.mode = 'create';
        }
        toast(t('vbDeleted'));
        render();
      }
    });

    // Invoice modal event listeners
    const invDlg = $('#vb-invoice-modal');
    invDlg?.addEventListener('click', async (e) => {
      if (e.target.closest('[data-vb-close-invoice]')) {
        closeInvoiceModal();
        return;
      }
      if (e.target.closest('[data-vb-voice-price]')) {
        startMic('vb-price');
        return;
      }
      if (e.target.closest('[data-vb-add-invoice-item]')) {
        if (vb.currentInvoice) {
          vb.currentInvoice.items.push({ name: t('vbItemName'), qty: 1, price: 0 });
          renderInvoiceModal();
        }
        return;
      }
      const remItem = e.target.closest('[data-vb-remove-inv-item]');
      if (remItem && vb.currentInvoice) {
        const idx = Number(remItem.dataset.vbRemoveInvItem);
        vb.currentInvoice.items = vb.currentInvoice.items.filter((_, i) => i !== idx);
        renderInvoiceModal();
        return;
      }
      if (e.target.closest('[data-vb-copy-invoice]')) {
        const b = activeBill();
        if (b && vb.currentInvoice && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(formatInvoiceText(b, vb.currentInvoice)).catch(() => {});
          toast(t('vbCopied'));
        }
        return;
      }
      if (e.target.closest('[data-vb-print-invoice]')) {
        window.print();
        return;
      }
      if (e.target.closest('[data-vb-save-invoice]')) {
        const b = activeBill();
        if (b && vb.currentInvoice) {
          const items = vb.currentInvoice.items.map((it) => ({
            serviceId: 99,
            key: it.name.toLowerCase().replace(/\s+/g, '_'),
            name: it.name,
            qty: Number(it.qty) || 1,
            price: Number(it.price) || 0,
          }));
          const advance = Number(vb.currentInvoice.advance) || 0;
          const total = items.reduce((s, it) => s + it.qty * it.price, 0);
          await persistBill({ ...b, items, advance, total });
          closeInvoiceModal();
          toast(t('saved'));
        }
        return;
      }
    });

    invDlg?.addEventListener('input', (e) => {
      if (!vb.currentInvoice) return;
      const row = e.target.closest('[data-vb-inv-row]');
      if (row) {
        const idx = Number(row.dataset.vbInvRow);
        const item = vb.currentInvoice.items[idx];
        if (item) {
          const col = e.target.dataset.vbInvCol;
          if (col === 'name') item.name = e.target.value;
          if (col === 'qty') item.qty = Number(e.target.value) || 1;
          if (col === 'price') item.price = Number(e.target.value) || 0;
        }
      }
      if (e.target.id === 'vb-inv-advance') {
        vb.currentInvoice.advance = Number(e.target.value) || 0;
      }
      vb.currentInvoice.subtotal = vb.currentInvoice.items.reduce((s, it) => s + (Number(it.price) || 0) * (Number(it.qty) || 1), 0);
      vb.currentInvoice.balance = Math.max(0, vb.currentInvoice.subtotal - (Number(vb.currentInvoice.advance) || 0));
      const subEl = $('#vb-inv-subtotal');
      if (subEl) subEl.textContent = `₹${num(vb.currentInvoice.subtotal)}`;
      const balEl = $('#vb-inv-balance');
      if (balEl) balEl.textContent = `₹${num(vb.currentInvoice.balance)}`;
    });

    // Language pill beside the Voice Bill mic shares the same language menu logic
    $('#vb-lang-pill')?.addEventListener('click', () => {
      const menu = $('#vb-lang-menu');
      menu.hidden = !menu.hidden;
      $('#vb-lang-pill').setAttribute('aria-expanded', String(!menu.hidden));
      if (!menu.hidden) $('[data-pick-lang]', menu)?.focus();
    });
    $('#vb-lang-menu')?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pick-lang]');
      if (b) deps.setLang(b.dataset.pickLang);
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('#vb-lang-menu, #vb-lang-pill')) closeLangMenus();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !$('#vb-lang-menu')?.hidden) { e.preventDefault(); closeLangMenus(); $('#vb-lang-pill')?.focus(); }
    });
  }

  return { wire, load, render, submitSpeech, submitVoicePricing };
}
