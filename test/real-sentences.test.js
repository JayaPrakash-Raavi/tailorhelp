// Real sentences, as shops said them and speech recognition wrote them, with the reading each must
// give. Every mistake that was ever reported or corrected comes here, so it can never come back.
// New cases are collected from the owners' own corrections by `npm run corrections` (see README).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from '../server/parser.js';
import { businessOf } from '../server/businesses.js';
import { CUSTOMERS } from '../server/seed-data.js';

const cases = JSON.parse(readFileSync(path.join(import.meta.dirname, 'real-sentences.json'), 'utf8'));
const customers = CUSTOMERS.map(([name, phone], i) => ({ id: i + 1, name, phone }));
const servicesOf = (key) => businessOf(key).catalog.map((r, i) => ({ id: i + 1, key: r[0], kind: r[1], price: r[2], name_en: r[3], name_te: r[4], name_hi: r[5], name_ta: r[6], keywords: r[7], name_kn: r[10] ?? '' }));

// What the reading gave, in the shape the cases are written in
function reading(c) {
  const b = businessOf(c.business);
  const services = servicesOf(c.business);
  const d = parse(c.said, { customers, services, tailors: [], today: c.today, measures: b.measures, bareMoney: Boolean(b.bareMoney) });
  const keyOf = (id) => services.find((s) => s.id === id)?.key;
  return {
    name: d.customer?.name ?? d.newCustomer?.name ?? '',
    phone: d.newCustomer?.phone ?? '',
    items: (d.items ?? []).map((i) => [keyOf(i.serviceId), Number(i.qty)]),
    dueDate: d.dueDate ?? null,
    advance: d.advance ?? null,
  };
}

for (const c of cases) {
  test(`${c.business}: ${c.said.slice(0, 70)}${c.note ? `  (${c.note})` : ''}`, () => {
    const got = reading(c);
    // Only the fields a case names are checked: what it says nothing about may read either way
    const want = Object.fromEntries(Object.keys(c.expect).map((k) => [k, got[k]]));
    assert.deepEqual(want, c.expect);
  });
}
