// Two-stage AI speech refiner & structured bill converter.
// Stage 1 refines noisy STT / code-mixed Indian speech into concise tailor slip lines.
// Stage 2 converts that refined meaning into structured order items & categorized fields,
// then grounds all prices, IDs, and customer links strictly against the shop database.
import { findDate, normalize } from './text.js';
import {
  parseVoiceBill,
  fieldKeyFor,
  formatLabel,
  upsertField,
  resolveServiceItem,
  buildFallbackRefinedText,
  matchExistingCustomer,
  cleanCustomerName,
} from './voice-bill.js';

const BARE_DUMMY_LABELS = new Set([
  'measurement', 'measurements', 'details', 'size', 'sizes', 'field', 'item', 'item 1',
  'కొలత', 'కొలతలు', 'వివరాలు', 'नाप', 'माप', 'विवरण', 'அளவு', 'அளவுகள்',
  'saree', 'చీర', 'साड़ी', 'சேலை', 'blouse', 'బ్లౌజ్', 'ब्लाउज', 'பிளவுஸ்',
  'dress', 'డ్రెస్', 'ड्रेस', 'டிரஸ்', 'top', 'టాప్', 'pant', 'ప్యాంట్',
  'mobile number update', 'phone number update', 'fall stitching', 'saree fall stitching',
].map(normalize));

export function getAiRefinerConfig() {
  if (process.env.AI_REFINER === 'off') return null;
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (geminiKey) {
    return {
      kind: 'gemini',
      key: geminiKey,
      model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
      url: (process.env.GEMINI_URL || 'https://generativelanguage.googleapis.com').replace(/\/$/, ''),
    };
  }
  const sarvamKey = (process.env.SARVAM_API_KEY || '').trim();
  if (sarvamKey) {
    return {
      kind: 'sarvam',
      key: sarvamKey,
      model: process.env.SARVAM_CHAT_MODEL || 'sarvam-105b-conversations',
      url: (process.env.SARVAM_URL || 'https://api.sarvam.ai').replace(/\/$/, ''),
    };
  }
  const ollamaUrl = (process.env.OLLAMA_URL || '').trim().replace(/\/$/, '');
  if (ollamaUrl) {
    return {
      kind: 'ollama',
      model: process.env.OLLAMA_MODEL || 'qwen2.5:3b',
      url: ollamaUrl,
    };
  }
  return null;
}

export const aiRefinerAvailable = () => Boolean(getAiRefinerConfig());

export function buildRefinePrompt(rawText, ctx = {}) {
  const serviceList = (ctx.services ?? []).map((s) => `${s.key} (${s.name_en})`).join(', ');
  const customerList = (ctx.customers ?? []).slice(0, 30).map((c) => c.name).filter(Boolean).join(', ');

  return `You are an expert multilingual tailoring shop AI assistant for India (fluent in Telugu, Hindi, Tamil, English, and all regional Indian languages + code-mixed speech).
Speech-to-text (STT) transcripts often have noise: repeated stutters ("thread thread", "full hands, full hands"), STT homophone errors ("to 5" -> "5", "for" -> "4", "false" -> "fall"), redundant prefix words ("sleeve naram = to 5" -> "naram = 5", "top length = twice" -> under Top: "length = twice"), hyphenated Indian suffixes ("dress-లు", "dress-కి", "tight-గా"), and filler phrases ("పేరు వచ్చేసి", "వచ్చేసి", "యొక్క", "కొంచెం ఏదైనా", "2 dress-లు measurements").

${customerList ? `Shop customers: ${customerList}\n` : ''}Shop services: ${serviceList || 'blouse, churidar, kurti, lehenga, shirt, pant, kurta, pyjama, fall, pico, zigzag, embroidery, alteration'}, saree (Saree work)

Perform TWO steps in JSON:
STEP 1 — "refinedText":
Rewrite the COMPLETE spoken input into clean, concise line-by-line key=value tailor slip notes containing customer, garments, and ALL measurements/fit/style instructions (do NOT drop any detail!).
- Fix STT noise and stutters ("= to 5" -> "5", "thread thread" -> "Thread").
- Remove conversational fillers, case markers, redundant bare garment/measurements headers without measurements (do NOT add lines like "Saree: చీర" or "Blouse: blouse" after items if they have no measurements), and redundant category prefixes from lines.
- Preserve the speaker's script/language naturally (NEVER mix two scripts inside a single word!).

STEP 2 — Structured Order Data (derived from Step 1):
- "customerName": Clean customer name ONLY as spoken by the user in their exact script (do NOT replace a spoken name like "Anitha Devi" with a shorter catalog name; only normalize obvious case/honorific suffixes like garu, ji, avarkal, యొక్క). Empty "" if none spoken.
- "phone": 10-digit mobile number if spoken, else "".
- "intent": "new_order" if creating/taking a new order, "update" if updating an existing order or mobile number, else "auto".
- "items": ONLY actual stitched garments/services with TOTAL qty. NEVER double-count repeated mentions before measurements (e.g. "2 dress-లు ... 2 dress-లు measurements" = 1 entry qty 2, NEVER 4!). Use matching shop service keys above ("churidar" for dresses/churidar, "saree" for plain saree). Leave [] if no garments billed (e.g. mobile update only).
- "fields": ONLY real measurements or tailoring/fit/style instructions!
  - Keep each field "label" in the EXACT language/script used in "refinedText" (keep "నడుము", "భుజాలు", "कमर", "இடுப்பு" in their native script — do NOT translate them to English AND do NOT mix two scripts inside one word!).
  - Do NOT repeat category names like "Dress 1" inside field "label". Put grouping cleanly in "category" ("Dress 1", "Dress 2", "Blouse", "Saree", etc. — NEVER put "stitching" in category) and optional "subCategory" ("Top", "Pant", or null). Only set "subCategory" when a multi-part outfit has distinct sub-sections; for a standalone Blouse or Saree fall, set "subCategory": null.
  - NEVER invent empty dummy rows for bare garments, services already in "items", or meta words ("చీర", "Blouse", "Measurements", "Top", "Fall stitching", "Mobile number update").
  - Merge split/hesitant fit clauses into ONE clear field (e.g. "భుజాలు కొంచెం ఆదితో పోలిస్తే, వాళ్ళు ఇచ్చిన ఆదితో పోలిస్తే కొంచెం tight-గా ఉండాలి" -> label: "భుజాలు", value: "ఆది కన్నా కొంచెం tight", unit: "", isNote: true).
  - Landmark lengths ("అరిచేయి దాకా" / "elbow length" / "முழங்கை வரை") ARE descriptive values: put them in "value", set "unit": "", "isNote": true.
  - Separate key & style descriptions cleanly (e.g. "Neck" -> "Deep", "Back side design" -> "Thread").
  - Only set "value": "", "unit": "cm", "isNote": false when a measurement body part is spoken WITHOUT any number or landmark (e.g. just "knee length").
  - If "value" is words/descriptive ("Twice", "Deep", "Thread", "Yes", "Tight"), set "unit": "" and "isNote": true. If numeric ("4", "5", "32.5"), set "unit": "cm" or "in" (default "cm" if no unit spoken for metric tailoring counts like "naram 5"), "isNote": false.
- "dueDateText": Spoken delivery day/date phrase if any, else null.
- "advance": Number if advance paid spoken, else 0.

Output VALID JSON ONLY (no markdown fences):
{
  "refinedText": "...",
  "customerName": "...",
  "phone": "...",
  "intent": "new_order|update|auto",
  "items": [{ "key": "...", "name": "...", "qty": 1 }],
  "fields": [{ "label": "...", "value": "...", "unit": "cm|in|", "category": "...|null", "subCategory": "...|null", "isNote": false }],
  "dueDateText": null,
  "advance": 0
}

Spoken transcript:
"""${rawText}"""`;
}

async function callProvider(cfg, prompt) {
  const timeout = AbortSignal.timeout(12000);
  let raw = '';
  if (cfg.kind === 'gemini') {
    const res = await fetch(`${cfg.url}/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
      }),
      signal: timeout,
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => ({}));
    raw = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  } else if (cfg.kind === 'sarvam') {
    const res = await fetch(`${cfg.url}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'api-subscription-key': cfg.key,
        Authorization: `Bearer ${cfg.key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: cfg.model,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.1,
      }),
      signal: timeout,
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => ({}));
    raw = data.choices?.[0]?.message?.content ?? '';
  } else if (cfg.kind === 'ollama') {
    const res = await fetch(`${cfg.url}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: cfg.model,
        prompt,
        format: 'json',
        stream: false,
        options: { temperature: 0 },
      }),
      signal: timeout,
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => ({}));
    raw = data.response ?? '';
  }

  const m = String(raw).trim().match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    return JSON.parse(m[0]);
  } catch {
    return null;
  }
}

function cleanCategoryLabel(rawCat) {
  const s = String(rawCat ?? '').trim();
  if (!s || s.toLowerCase() === 'null') return null;
  return s.replace(/\s*(stitching|కుట్టు|सिलाई|தையல்)\s*$/i, '').trim().slice(0, 40) || null;
}

function isPureNumeric(val) {
  return /^\d+(?:\.\d+)?$/.test(String(val ?? '').trim());
}

export function reconcileAiBill(rawText, aiJson, ctx, fallback) {
  const { customers = [], services = [], today } = ctx;

  // 1. Customer & Phone
  let customerName = String(aiJson.customerName ?? '').trim().slice(0, 80);
  if (customerName) customerName = cleanCustomerName(customerName.split(/\s+/));
  if (!customerName && fallback.customerName) customerName = fallback.customerName;

  const rawPhoneDigits = String(aiJson.phone ?? '').replace(/\D/g, '');
  let phone = '';
  if (rawPhoneDigits.length >= 10) {
    const p10 = rawPhoneDigits.slice(-10);
    if (/^[6-9]\d{9}$/.test(p10)) phone = p10;
  }
  if (!phone) phone = fallback.phone || '';

  const cleanP10 = phone.replace(/\D/g, '').slice(-10);
  const matchedCustomer = (cleanP10.length === 10 && customers.find((c) => c.phone.replace(/\D/g, '').slice(-10) === cleanP10))
    || matchExistingCustomer(customerName, customers);
  const finalPhone = phone || matchedCustomer?.phone || '';
  const resolvedName = customerName || matchedCustomer?.name || '';

  // 2. Intent
  const intent = String(aiJson.intent ?? '').toLowerCase();
  const isNewOrder = intent === 'new_order' || fallback.isNewOrder;
  const explicitUpdate = intent === 'update' || fallback.explicitUpdate;

  // 3. Items grounded in real shop service prices
  const items = [];
  if (Array.isArray(aiJson.items)) {
    for (const rawIt of aiJson.items) {
      if (!rawIt || typeof rawIt !== 'object') continue;
      const resolved = resolveServiceItem(rawIt, services);
      if (!resolved.name) continue;
      const prev = items.find((x) => x.key === resolved.key && x.name === resolved.name);
      if (prev) prev.qty = Math.max(prev.qty, resolved.qty);
      else items.push(resolved);
    }
  } else {
    items.push(...(fallback.items ?? []));
  }

  // 4. Fields & Style notes validated & keyed cleanly
  const fields = [];
  if (Array.isArray(aiJson.fields)) {
    for (const f of aiJson.fields) {
      if (!f || typeof f !== 'object') continue;
      const rawLabel = String(f.label ?? '').trim().slice(0, 60);
      if (!rawLabel) continue;
      const label = formatLabel(rawLabel.split(/\s+/));
      const value = String(f.value ?? '').trim().slice(0, 80);
      const labelNorm = normalize(label);

      // Guard against leftover dummy empty/generic rows
      if (BARE_DUMMY_LABELS.has(labelNorm) && (!value || /^yes$/i.test(value))) continue;
      if (items.some((it) => normalize(it.name) === labelNorm) && (!value || /^yes$/i.test(value))) continue;

      const numericVal = isPureNumeric(value);
      const rawUnit = ['cm', 'in'].includes(String(f.unit ?? '').toLowerCase()) ? String(f.unit).toLowerCase() : '';
      const isNote = numericVal ? false : (Boolean(f.isNote) || value !== '');
      const unit = numericVal ? (rawUnit || 'cm') : (value === '' && !isNote ? (rawUnit || 'cm') : '');

      const category = cleanCategoryLabel(f.category);
      const subCategory = cleanCategoryLabel(f.subCategory);
      upsertField(fields, {
        key: fieldKeyFor(label),
        label,
        value,
        unit,
        category,
        subCategory,
        ...(isNote ? { isNote: true } : {}),
      });
    }
  } else {
    fields.push(...(fallback.fields ?? []));
  }

  // 5. Due date & Advance
  let dueDate = fallback.dueDate ?? null;
  if (aiJson.dueDateText && today) {
    const dtToks = normalize(String(aiJson.dueDateText)).split(' ').filter(Boolean);
    const parsedDate = findDate(dtToks, today, new Set());
    if (parsedDate) dueDate = parsedDate;
  }
  const advance = Math.max(0, Math.round(Number(aiJson.advance) || 0)) || fallback.advance || 0;
  const total = items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.price) || 0), 0);

  const refinedText = String(aiJson.refinedText ?? '').trim()
    || buildFallbackRefinedText({ customerName: resolvedName, phone: finalPhone, items, fields, dueDate, advance });

  return {
    text: rawText,
    refinedText,
    explicitUpdate,
    isNewOrder,
    customerId: matchedCustomer?.id ?? null,
    customerName: resolvedName,
    phone: finalPhone,
    fields,
    items,
    dueDate,
    advance,
    total,
  };
}

export async function refineVoiceBill(raw, ctx = {}) {
  const text = String(raw ?? '').trim();
  const fallback = parseVoiceBill(text, ctx);
  const cfg = getAiRefinerConfig();
  if (!cfg || !text) return fallback;

  try {
    const prompt = buildRefinePrompt(text, ctx);
    const aiJson = await callProvider(cfg, prompt);
    if (!aiJson || typeof aiJson !== 'object') return fallback;
    return { ...reconcileAiBill(text, aiJson, ctx, fallback), aiProvider: cfg.kind };
  } catch {
    return fallback;
  }
}
