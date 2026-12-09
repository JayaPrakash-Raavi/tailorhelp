// Collects the readings owners corrected before saving (kept in each shop's own database) and writes them
// as test cases to test/real-sentences.new.json, for a developer to look over and move into
// test/real-sentences.json. Phone numbers are replaced with made-up ones; names are kept, so check them
// (and change any real ones) before committing. Nothing is sent anywhere.
//   npm run corrections            (reads DATA_DIR, or ./data)
import { DatabaseSync } from 'node:sqlite';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const appDir = path.join(import.meta.dirname, '..');
const dataDir = process.env.DATA_DIR || path.join(appDir, 'data');
const out = path.join(appDir, 'test', 'real-sentences.new.json');

// Which kind of business each shop folder is
const kinds = new Map();
const accountsFile = path.join(dataDir, 'accounts.db');
if (existsSync(accountsFile)) {
  const acc = new DatabaseSync(accountsFile, { readOnly: true });
  for (const s of acc.prepare('SELECT dir, business FROM shops').all()) kinds.set(String(s.dir), s.business);
  acc.close();
}
const shops = [];
if (existsSync(path.join(dataDir, 'tailorhelp.db'))) shops.push({ file: path.join(dataDir, 'tailorhelp.db'), business: 'tailor' }); // one shop, no sign-in
const shopsDir = path.join(dataDir, 'shops');
if (existsSync(shopsDir)) {
  for (const dir of readdirSync(shopsDir)) {
    const file = path.join(shopsDir, dir, 'tailorhelp.db');
    if (existsSync(file)) shops.push({ file, business: kinds.get(dir) ?? 'tailor' });
  }
}

// Made-up phone numbers, the same one each time for the same real one
const fakes = new Map();
const fakePhone = (p) => { if (!fakes.has(p)) fakes.set(p, `90000${String(fakes.size + 1).padStart(5, '0')}`); return fakes.get(p); };
const maskPhones = (text) => String(text).replace(/(?:\+?91[\s-]?)?[6-9](?:[\s-]?\d){9}/g, (m) => fakePhone(m.replace(/\D/g, '').slice(-10)));

const have = new Set(existsSync(path.join(appDir, 'test', 'real-sentences.json'))
  ? JSON.parse(readFileSync(path.join(appDir, 'test', 'real-sentences.json'), 'utf8')).map((c) => c.said) : []);
const cases = [];
for (const shop of shops) {
  const db = new DatabaseSync(shop.file, { readOnly: true });
  const hasTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'corrections'").get();
  if (hasTable) {
    const keyOf = new Map(db.prepare('SELECT id, key FROM services').all().map((s) => [s.id, s.key]));
    for (const r of db.prepare('SELECT * FROM corrections ORDER BY id').all()) {
      const saved = JSON.parse(r.saved_json);
      const said = maskPhones(r.said);
      if (have.has(said) || cases.some((c) => c.said === said)) continue;
      const expect = {
        name: saved.name,
        ...(saved.phone ? { phone: fakePhone(saved.phone) } : {}),
        items: saved.items.map(([id, qty]) => [keyOf.get(id) ?? `#${id}`, qty]),
        dueDate: saved.dueDate ?? null,
        ...(r.fields.includes('advance') || saved.advance ? { advance: saved.advance ?? null } : {}),
      };
      cases.push({ note: `corrected: ${r.fields}`, business: shop.business, today: r.said_on, said, expect });
    }
  }
  db.close();
}
writeFileSync(out, `${JSON.stringify(cases, null, 2)}\n`);
console.log(`${cases.length} new case(s) from ${shops.length} shop(s) -> ${path.relative(appDir, out)}`);
if (cases.length) console.log('Look them over (names are real), then move the good ones into test/real-sentences.json and run npm test.');
