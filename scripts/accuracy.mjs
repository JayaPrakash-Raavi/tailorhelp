// How well the counter reads real shop sentences: test/real-sentences.json and any other files of the same
// shape, by kind of shop and by language. A number for the demo, and the sentences that fail.
//   npm run accuracy                                 the rules alone (no AI, no key needed)
//   npm run accuracy -- --ai                         the rules, the AI's own reading, and the two together (the card
//                                                    the counter shows); needs GEMINI_API_KEY or SARVAM_API_KEY in .env:
//                                                    node --env-file=.env scripts/accuracy.mjs --ai
//   npm run accuracy -- test/real-sentences.new.json more.json
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from '../server/parser.js';
import { businessOf } from '../server/businesses.js';
import { CUSTOMERS } from '../server/seed-data.js';
import { LANGS, langOfScript } from '../public/i18n.js';
import { cardPrompt, cleanCard, mergeCards, wordCount, LONG_WORDS } from '../server/second-read.js';
import { readCard, aiProvider, localAiSet, lastAnswered, trusted } from '../server/local-ai.js';

const appDir = path.join(import.meta.dirname, '..');
const args = process.argv.slice(2);
const withAi = args.includes('--ai');
const files = [path.join(appDir, 'test', 'real-sentences.json'), ...args.filter((a) => !a.startsWith('--')).map((f) => path.resolve(f))];
const cases = files.flatMap((f) => JSON.parse(readFileSync(f, 'utf8')).map((c) => ({ ...c, file: path.basename(f) })));
if (withAi && !localAiSet()) { console.error('--ai needs GEMINI_API_KEY or SARVAM_API_KEY: node --env-file=.env scripts/accuracy.mjs --ai'); process.exit(1); }

const customers = CUSTOMERS.map(([name, phone], i) => ({ id: i + 1, name, phone }));
const servicesOf = (key) => businessOf(key).catalog.map((r, i) => ({ id: i + 1, key: r[0], kind: r[1], price: r[2], name_en: r[3], name_te: r[4], name_hi: r[5], name_ta: r[6], keywords: r[7], name_kn: r[10] ?? '' }));
const ctxOf = (c) => { const b = businessOf(c.business); return { customers, services: servicesOf(c.business), tailors: [], today: c.today, measures: b.measures, bareMoney: Boolean(b.bareMoney), jobs: b.flow === 'job' }; };

// A card as the corpus writes one: name, phone, items as [key, qty], the date, the advance
const fields = (d, services) => {
  const keyOf = (id) => services.find((s) => s.id === id)?.key;
  return {
    name: d.customer?.name ?? d.newCustomer?.name ?? '',
    phone: d.newCustomer?.phone ?? '',
    items: (d.items ?? []).map((i) => [keyOf(i.serviceId), Number(i.qty)]),
    dueDate: d.dueDate ?? null,
    advance: d.advance ?? null,
  };
};

// The three readings the counter can make of a sentence: the rules alone, the model alone, and the card
// the counter shows (the model's reading checked and completed by the rules, the way server/index.js does it)
async function readings(c) {
  const ctx = ctxOf(c);
  const rules = parse(c.said, ctx);
  const out = { rules: fields(rules, ctx.services) };
  if (!withAi) return out;
  const lang = langOfScript(c.said, 'en');
  const reply = await readCard(cardPrompt(c.said, { services: ctx.services, lang, today: c.today, business: businessOf(c.business).name?.en ?? c.business }));
  const model = reply ? cleanCard(reply, { services: ctx.services, today: c.today }) : null;
  const anchor = ctx.services.find((x) => /^[a-z]+$/.test(x.key))?.key ?? '';
  const whoIs = (name) => { const d = parse(`${name} ${anchor}`, ctx); return d.customer ? { customer: d.customer } : d.candidates?.length ? { candidates: d.candidates } : { newCustomer: { name, phone: '' } }; };
  out.ai = model?.kind === 'order' ? fields({ ...whoIs(model.name || ''), newCustomer: model.name ? (whoIs(model.name).newCustomer ?? undefined) : undefined, items: model.items, dueDate: model.ready, advance: model.advance, ...(model.phone ? { newCustomer: { name: model.name, phone: model.phone } } : {}) }, ctx.services) : null;
  if (out.ai && whoIs(model.name || '').customer) out.ai.name = whoIs(model.name).customer.name;
  const gated = wordCount(c.said) >= LONG_WORDS || (rules.missing?.length ?? 0) + (rules.unused?.length ?? 0) > 0 || rules.intent === 'unknown';
  out.card = fields(gated && model?.kind === 'order' ? mergeCards(rules, model, whoIs, { preferModel: trusted(lastAnswered()), today: c.today }) : rules, ctx.services);
  return out;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const wrongIn = (got, expect) => (got ? Object.keys(expect).filter((k) => !same(got[k], expect[k])) : Object.keys(expect));
const results = [];
for (const c of cases) {
  const got = await readings(c);
  const lang = langOfScript(c.said, 'en');
  results.push({ ...c, got, wrong: Object.fromEntries(Object.entries(got).map(([k, v]) => [k, wrongIn(v, c.expect)])), lang: /[a-z]/i.test(c.said) && lang !== 'en' ? `${lang}+en` : lang });
}

const READERS = withAi ? [['rules', 'Rules alone'], ['ai', `AI alone (${aiProvider()?.kind} · ${aiProvider()?.model})`], ['card', 'Together (the card shown)']] : [['rules', 'Rules alone (no AI)']];
const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : '-');
const right = (r, reader) => !r.wrong[reader].length;
const table = (title, key) => {
  const groups = new Map();
  for (const r of results) { const g = groups.get(r[key]) ?? { n: 0, ok: Object.fromEntries(READERS.map(([k]) => [k, 0])) }; g.n++; for (const [k] of READERS) if (right(r, k)) g.ok[k]++; groups.set(r[key], g); }
  console.log(`\n${title}${READERS.length > 1 ? `  (${READERS.map(([, l]) => l.split(' (')[0]).join(' / ')})` : ''}`);
  for (const [k, g] of [...groups].sort((a, b) => b[1].n - a[1].n)) {
    const label = key === 'lang' ? (LANGS[k.split('+')[0]]?.english ?? k) + (k.includes('+') ? ' mixed with English' : '') : businessOf(k).name?.en ?? k;
    console.log(`  ${label.padEnd(28)} ${READERS.map(([r]) => `${String(g.ok[r]).padStart(3)} / ${String(g.n).padEnd(3)} ${pct(g.ok[r], g.n).padEnd(5)}`).join('  ')}`);
  }
};

console.log(`Real sentences: ${results.length}`);
for (const [k, label] of READERS) { const ok = results.filter((r) => right(r, k)).length; console.log(`  ${label.padEnd(44)} ${ok} / ${results.length} right (${pct(ok, results.length)})`); }
table('By kind of shop', 'business');
table('By language', 'lang');
const shown = withAi ? 'card' : 'rules';
const failed = results.filter((r) => !right(r, shown));
if (failed.length) {
  console.log(`\nRead wrong${withAi ? ' on the card' : ''}:`);
  for (const r of failed) {
    console.log(`  [${r.business}] ${r.said}`);
    for (const k of r.wrong[shown]) console.log(`      ${k}: got ${JSON.stringify(r.got[shown][k])}, wanted ${JSON.stringify(r.expect[k])}`);
  }
}
if (withAi) {
  const aiOnly = results.filter((r) => !right(r, 'rules') && right(r, 'ai'));
  const rulesOnly = results.filter((r) => right(r, 'rules') && !right(r, 'ai'));
  if (aiOnly.length) console.log(`\nOnly the AI read right (${aiOnly.length}):\n${aiOnly.map((r) => `  [${r.business}] ${r.said}`).join('\n')}`);
  if (rulesOnly.length) console.log(`\nOnly the rules read right (${rulesOnly.length}):\n${rulesOnly.map((r) => `  [${r.business}] ${r.said}\n      AI: ${r.got.ai ? r.wrong.ai.map((k) => `${k} ${JSON.stringify(r.got.ai[k])}`).join(', ') : 'no answer'}`).join('\n')}`);
}
console.log(`\nMore sentences: npm run corrections (from the shops' own corrections), then pass the file here.`);
