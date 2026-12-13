// A second reader for long sentences. The counter's rules are quick and exact with short commands, but
// natural speech ("new customer details enter చెయ్. ఆ పేరు Ravi Shankar ... ఆ వారంలో కావాలంట")
// can trip them up while the card still looks complete. So a long order sentence is also read by the
// model (Gemini, or a local Ollama), straight into the card's fields, and the two readings are merged:
//   - what the rules left empty is filled from the model;
//   - where they disagree, the card keeps one reading and shows the other beside it as "also heard",
//     one tap from being used, so a wrong guess is never presented as certain.
// Everything the model says is checked here: items only from the shop's own price list, a phone of
// ten digits, a real date from today on, whole rupees. Anything else is dropped.

import { canon, similarity, addDays } from './text.js';
import { unitOf, cleanQty } from '../public/units.js';

// A sentence this long or longer (natural speech, not a clipped command) is read by the model as well, and its
// reading is the one the card shows: the rules check it against the shop's lists, fill what it left out, and
// keep their own reading one tap away. A shorter command ("Lakshmi 2 blouse Friday", "advance 500", "order 12
// ready") is quick and exact with the rules alone, and goes to the model only when the rules left a gap in it.
export const LONG_WORDS = 8;

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const realDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

// What the model is shown of the shop: each item's number, its name in English and in the shop's
// language, and how it is sold.
export function priceLines(services, lang) {
  const local = lang && lang !== 'en' ? `name_${lang}` : null;
  return services.map((s) => [s.id, s.name_en, local && s[local] && s[local] !== s.name_en ? s[local] : ''].filter(Boolean).join('|')).join('\n');
}

export function cardPrompt(text, { services, lang, today, business, examples = [] }) {
  const day = WEEKDAYS[new Date(`${today}T00:00:00Z`).getUTCDay()];
  // Readings this shop's owner corrected before: how this shop's people talk, and how to read them
  const learned = examples.length ? `\nBefore, this shop's owner corrected the reading of these sentences. Read the same way:\n${
    examples.map((x) => `Said on ${x.saidOn}: ${JSON.stringify(x.said)} -> ${JSON.stringify(asReply(x.saved))}`).join('\n')}\n` : '';
  return `You read one sentence said at the counter of a small Indian shop (${business}). It can be in any Indian language (Telugu, Hindi, Tamil, Kannada, Bengali, Marathi, Gujarati, Malayalam, Punjabi, Odia) mixed with English, and speech recognition wrote it down, so words may be misspelt or split.
Today is ${day}, ${today}.
The shop's price list, one item a line (id|name|name in the shop's language):
${priceLines(services, lang)}

${learned}
Sentence: ${JSON.stringify(String(text).slice(0, 1200))}

Reply with only this JSON: {"kind":"order","name":"","phone":"","items":[{"id":0,"qty":1,"price":0}],"ready":"","advance":0,"credit":false}
- kind: "order" when something is ordered, bought, or handed in for work; "payment" when money is paid against what is owed; "other" for anything else (a question, a status, a greeting, or adding, removing or renaming something on the shop's own price list: "add maggi 14 rupees").
- name: the customer's name as said, in the script it was said in, without titles (Mr, Mrs, garu, ji, akka, amma) and never words like customer, details, enter, new, order, name. "" if no name was said.
- phone: the 10-digit mobile number if one was said, else "".
- items: only ids from the price list above, each with the quantity said (1 if none; decimals allowed for kg or litre). Never add an item that was not said. Cloth handed in (a saree, cloth) is not an item unless work on it is said. An item named twice ("one embroidery ... the embroidery is 1500") is one item, said again to give its price.
- price: the rupees said for that one item (its rate, "blouse 400", "embroidery ki 1500"), as a whole number; 0 when no price was said for it. A price is not an advance.
- ready: the date the work is wanted by, as YYYY-MM-DD, worked out from today: a weekday is the next one after today ("Friday" is the coming Friday; when today is Saturday, "Saturday" is today + 7, never today), "tomorrow" is today + 1, "this week" or "within the week" is the coming Saturday. "" if no time was said.
- advance: rupees handed over now, with the order (advance, "500 ichindi", "paid 500 now"), as a whole number; 0 if none. An item's price or a total is never the advance.
- credit: true only when it is said to go on the customer's account, unpaid (credit, khata, udhaar, baki, ধার, बाकी, ઉધાર, കടം, ਉਧਾਰ, ଉଧାର).`;
}

// The model's reply, checked against the shop: anything that is not a real item, phone, date or sum is dropped.
// opts.bareMoney (a fuel pump): a count of litres that is one of the sums said and far more than anyone fills
// ("পাঁচশো টাকার পেট্রোল" read as 500 litres) is that many rupees' worth. opts.said: the numbers in the sentence.
export function cleanCard(reply, { services, today, bareMoney = false, said = null }) {
  let j = reply;
  if (typeof j === 'string') { try { j = JSON.parse(j.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { return null; } }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
  const kind = ['order', 'payment', 'other'].includes(j.kind) ? j.kind : 'other';
  const str = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const name = str(j.name, 60).replace(/^(mr|mrs|ms|miss|sri|smt)\.?\s+/i, '');
  const digits = str(j.phone, 20).replace(/\D/g, '').slice(-10);
  const byId = new Map(services.map((s) => [Number(s.id), s]));
  const merged = new Map();
  const prices = new Map(); // a price the model heard said for an item: whole rupees, or nothing
  for (const it of Array.isArray(j.items) ? j.items.slice(0, 30) : []) {
    const s = byId.get(Number(it?.id));
    const qty = Math.round(Number(it?.qty ?? 1) * 1000) / 1000;
    if (!s || !(qty > 0) || qty > 999) continue;
    merged.set(s.id, (merged.get(s.id) ?? 0) + qty);
    const price = Math.round(Number(it?.price));
    if (price > 0 && price < 1e7) prices.set(s.id, price);
  }
  const items = [...merged].map(([id, n]) => {
    const s = byId.get(id);
    let qty = n;
    let price = prices.get(id);
    const unit = unitOf(s.name_en ?? '');
    if (bareMoney && ['litre', 'kg'].includes(unit) && Number.isInteger(qty) && qty >= 50 && s.price > 0 && (!said || said.has(qty))) {
      const worth = cleanQty(qty / s.price, unit);
      if (Number.isFinite(worth)) { qty = worth; if (price === qty * s.price || price === n) price = undefined; }
    }
    // "दो ब्लाउज़, सात सौ": a sum said with a count of more than one, that is the count times the listed price or whose
    // share is near it (and is itself not near it), is what they cost together, never each one's price
    if (price !== undefined && s.price > 0 && Number.isInteger(qty) && qty > 1) {
      const share = price / qty;
      const nearList = (v) => Math.abs(v - s.price) <= 0.25 * s.price;
      if (Number.isInteger(share) && (price === qty * s.price || (nearList(share) && !nearList(price)))) price = share;
    }
    return { serviceId: s.id, key: s.key, kind: s.kind, price: price ?? s.price, qty, ...(price !== undefined ? { priced: true } : {}) };
  });
  const ready = realDate(j.ready) && j.ready >= today && j.ready <= addDays(today, 366) ? j.ready : null;
  const advance = Math.round(Number(j.advance));
  return { kind, credit: j.credit === true, name: name.replace(/[\s.'-]/g, '').length >= 2 ? name : '', phone: /^[6-9]\d{9}$/.test(digits) ? digits : '', items, ready, advance: advance > 0 && advance < 1e7 ? advance : null };
}

const sameItems = (a = [], b = []) => {
  const key = (list) => list.map((i) => `${i.serviceId}x${Number(i.qty)}`).sort().join(',');
  return key(a) === key(b);
};
const sameName = (a, b) => {
  const x = canon(a); const y = canon(b);
  return Boolean(x && y) && (x === y || similarity(x, y) >= 0.85);
};
// Whether the rules' guess could be someone's name: a word in another script may be; an English one
// only if it was written with a capital, as speech recognition writes names.
function mayBeName(guess, said) {
  const first = String(guess).trim().split(/\s+/)[0];
  if (!/^[a-z.'-]+$/i.test(first)) return true;
  const words = String(said ?? '').split(/[^A-Za-z.'-]+/);
  return words.some((w) => w.toLowerCase() === first.toLowerCase() && /^[A-Z]/.test(w));
}
const nameOf = (d) => d.customer?.name ?? d.newCustomer?.name ?? '';

// The two readings made into one card. `whoIs(name)` matches a name against the shop's customers the
// way the rules do: { customer } for a saved one, { candidates } when several match, { newCustomer } otherwise.
// sale: a counter sale, where no name is needed; credit: the rules heard it said to be on credit; rulesRead: the rules
// know the sentence's language (false for one read by the model first: Bengali, Marathi, ...).
export function mergeCards(rules, model, whoIs, { preferModel = false, today = null, sale = false, credit = false, rulesRead = true } = {}) {
  if (!model || model.kind !== 'order') return rules;
  // Not read at all, or read as a stage change for an order nobody could be named for: the model's order is used
  const unsure = rules.intent === 'unknown' || (rules.intent === 'status' && rules.missing?.includes('customer'));
  if (rules.intent !== 'new_order' && !unsure) return rules;
  const out = { ...rules, intent: 'new_order', items: [...(rules.intent === 'new_order' ? rules.items ?? [] : [])] };
  if (unsure) { out.customer = null; out.candidates = []; delete out.newCustomer; out.dueDate = null; out.advance = null; delete out.question; delete out.status; out.missing = []; }
  const doubts = {};
  const filled = [];
  // Where the two differ on a count or on money (the items, a price, the advance, so the total), whose reading the card
  // shows first: the rules', when they placed every number said, in a language they read (a number they left over is
  // their own doubt). Otherwise the preferred reader's, and that field is marked unsure: the page colours it amber and a
  // spoken "yes" is answered with "two readings, pick one" instead of a save. Where the two agree nothing changes.
  const rulesSure = rulesRead && rules.intent === 'new_order' && !rules.unused?.length;
  const doubtful = [];

  // Who: the rules guessing a new name from loose words is the weak spot, so a different name the model
  // heard is used, with the rules' guess kept beside it; a saved customer the rules found stays.
  if (model.name) {
    const heard = whoIs(model.name);
    const current = nameOf(out);
    if (!out.customer && !out.candidates?.length && !out.newCustomer?.name) {
      Object.assign(out, heard); filled.push('customer');
    } else if (out.candidates?.length && !out.customer && heard.customer && out.candidates.some((c) => c.id === heard.customer.id)) {
      out.customer = heard.customer; out.candidates = []; filled.push('customer');
    } else if (out.newCustomer?.name && !out.customer && !sameName(current, model.name)) {
      const phone = out.newCustomer.phone;
      // The rules' guess is offered back only when it could be a name: speech recognition writes an
      // English name with a capital ("So basically ..." gave "Basically", which is no one)
      if (mayBeName(current, rules.text)) doubts.name = { name: current };
      delete out.newCustomer;
      Object.assign(out, { customer: null, candidates: [] }, heard);
      if (out.newCustomer && !out.newCustomer.phone && phone) out.newCustomer = { ...out.newCustomer, phone };
    } else if (out.newCustomer?.name && sameName(current, model.name) && canon(model.name).length > canon(current).length && canon(model.name).startsWith(canon(current))) {
      out.newCustomer = { ...out.newCustomer, name: model.name }; // the surname the rules missed
    } else if (out.customer && !sameName(current, model.name) && !(heard.customer && heard.customer.id === out.customer.id)) {
      doubts.name = { name: heard.customer?.name ?? model.name };
    }
  }
  // Over the counter, a name the rules guessed from a loose word and the model did not hear at all ("দুই", "Masala") is
  // nobody: the sale is a walk-in's, with the guess kept beside it, one tap away
  if (sale && !model.name && out.newCustomer?.name && !out.customer && !out.candidates?.length) {
    if (mayBeName(out.newCustomer.name, rules.text)) doubts.name = { name: out.newCustomer.name };
    delete out.newCustomer;
  }
  if (model.phone && out.newCustomer && !out.newCustomer.phone) { out.newCustomer = { ...out.newCustomer, phone: model.phone }; filled.push('phone'); }

  // What: the model's items are used when the rules found none, and shown beside the rules' when they differ.
  // With preferModel (the model read first: a long sentence, or a language the rules do not know yet), the
  // model's count, date and money win, and the rules' reading is the one kept beside them, one tap away.
  // An item's price: the one said for it, whichever reader heard it; else the shop's.
  if (model.items.length) {
    const ruleItem = (id) => out.items.find((i) => i.serviceId === id);
    const modelItems = model.items.map(({ priced, ...it }) => (priced || ruleItem(it.serviceId)?.price === undefined ? it : { ...it, price: ruleItem(it.serviceId).price }));
    if (!out.items.length) { out.items = modelItems; filled.push('items'); }
    else if (!sameItems(out.items, model.items)) {
      if (preferModel && !rulesSure) { doubts.items = { items: out.items }; out.items = modelItems; delete out.unused; doubtful.push('items'); } // the rules' leftovers belong to their reading, now the doubt
      else { doubts.items = { items: modelItems }; if (!rulesSure) doubtful.push('items'); }
    } else {
      // The same items: a price the model heard said for one goes on it (the rules may have taken the shop's), with the
      // rules' price beside it, unsure; unless the rules placed every number said: then the model's price was never
      // said, and is only shown beside theirs
      const said = new Map(model.items.filter((i) => i.priced).map((i) => [i.serviceId, i.price]));
      if ([...said].some(([id, p]) => ruleItem(id)?.price !== p)) {
        const theirs = out.items.map((i) => (said.has(i.serviceId) ? { ...i, price: said.get(i.serviceId) } : i));
        if (rulesSure) doubts.items = { items: theirs };
        else { doubts.items = { items: out.items }; out.items = theirs; filled.push('price'); doubtful.push('items'); }
      }
    }
  }
  // When: a date only one reader heard fills the empty box. Where they differ, the preferred reader's date is
  // shown; but the model saying "today" against a date the rules worked out is the model's weakest guess (a
  // weekday that is today's), so the rules' date is kept and the model's shown beside it.
  if (model.ready) {
    if (!out.dueDate) { out.dueDate = model.ready; filled.push('dueDate'); }
    else if (out.dueDate !== model.ready) {
      if (preferModel && model.ready !== today) { doubts.dueDate = { dueDate: out.dueDate }; out.dueDate = model.ready; } else doubts.dueDate = { dueDate: model.ready };
    }
  }
  // (said to be on credit, the sale is not paid now, whatever sum the model put down as handed over; and a sum the rules
  // read as the discount said is not an advance: "hair colour 800, 100 discount")
  if (model.advance && !credit && !(Number(rules.discount) > 0 && model.advance === Number(rules.discount))) {
    // A reading 50 times the other is two sums said one after the other and run together ("सात सौ, तीन सौ" as 70,300):
    // never offered as an "also heard"
    const runTogether = (a, b) => Number(a) > 0 && Number(b) > 0 && (Number(a) >= 50 * Number(b) || Number(b) >= 50 * Number(a));
    if (out.advance === null || out.advance === undefined) { out.advance = model.advance; filled.push('advance'); }
    else if (Number(out.advance) !== model.advance) {
      if (runTogether(out.advance, model.advance)) { if (Number(out.advance) > model.advance) out.advance = model.advance; }
      else if (preferModel && !rulesSure) { doubts.advance = { advance: out.advance }; out.advance = model.advance; doubtful.push('advance'); }
      else { doubts.advance = { advance: model.advance }; if (!rulesSure) doubtful.push('advance'); }
    }
  }
  if (model.credit || credit) { out.credit = true; if (sale) out.advance = rules.advance ?? null; } // on the customer's account: a sale is not taken as paid

  // What is still missing, now
  out.missing = (rules.missing ?? []).filter((m) => !(m === 'customer' && (out.customer || out.candidates?.length || out.newCustomer?.name)) && !(m === 'items' && out.items.length));
  if (!out.customer && !out.candidates?.length && !out.newCustomer?.name && !out.missing.includes('customer')) out.missing.push('customer');
  if (!out.items.length && !out.missing.includes('items')) out.missing.push('items');
  // A number the rules could not place that the model did place (the advance, the phone, an item's price or count) is no longer left over
  if (out.unused?.length) {
    const placed = new Set([String(out.advance), out.newCustomer?.phone, ...model.items.flatMap((i) => [i.priced ? String(i.price) : null, preferModel ? String(i.qty) : null])]);
    out.unused = out.unused.filter((u) => !placed.has(u));
    if (!out.unused.length) delete out.unused;
  }
  if (Object.keys(doubts).length) out.doubts = doubts;
  if (doubtful.length) out.unsure = doubtful;
  // The preferred reader was overruled on a count or on money because the rules placed every number: the card says so
  if (preferModel && rulesSure && (doubts.items || doubts.advance)) out.rulesFirst = true;
  if (filled.length || Object.keys(doubts).length || unsure) out.checked = filled;
  return out;
}

export const wordCount = (text) => String(text ?? '').trim().split(/\s+/).filter(Boolean).length;

// ------------------------------------------------------------ learning from the owner's corrections
// The fields of an order card that a correction can change, in one plain shape.
export function cardFields(d) {
  return {
    name: d.customer?.name ?? d.newCustomer?.name ?? '',
    phone: String(d.newCustomer?.phone ?? '').replace(/\D/g, '').slice(-10),
    items: (d.items ?? []).map((i) => [Number(i.serviceId), Number(i.qty) || 1]).sort((a, b) => a[0] - b[0]),
    dueDate: d.dueDate || null,
    advance: Number(d.advance) > 0 ? Number(d.advance) : null,
  };
}
// Which fields differ between what was read and what was saved. A sale's money follows its total by
// itself, so there the advance is not a correction.
export function changedFields(read, saved, { sale = false } = {}) {
  const out = [];
  if (canon(read.name) !== canon(saved.name)) out.push('name');
  if (saved.phone && read.phone !== saved.phone) out.push('phone');
  if (JSON.stringify(read.items) !== JSON.stringify(saved.items)) out.push('items');
  if ((read.dueDate ?? null) !== (saved.dueDate ?? null)) out.push('dueDate');
  if (!sale && (read.advance ?? null) !== (saved.advance ?? null)) out.push('advance');
  return out;
}
// A saved card written the way the model is asked to answer, for the examples above
function asReply(f) {
  return { kind: 'order', name: f.name, phone: f.phone || '', items: f.items.map(([id, qty]) => ({ id, qty })), ready: f.dueDate ?? '', advance: f.advance ?? 0 };
}
