import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseVoiceBill, mergeVoiceBill } from '../server/voice-bill.js';
import { SERVICES, CUSTOMERS } from '../server/seed-data.js';

const services = SERVICES.map(([key, kind, price, , , , , keywords, , ], i) => ({
  id: i + 1, key, kind, price, name_en: SERVICES[i][3], keywords,
}));
const customers = CUSTOMERS.map(([name, phone], i) => ({ id: i + 1, name, phone }));
const today = '2026-11-29';
const ctx = { customers, services, today };

test('Telugu customer name only phrase creates bill draft with name', () => {
  const b = parseVoiceBill('పేరు కస్టమర్ పేరు వచ్చేసి శ్రీరామ్', ctx);
  assert.equal(b.customerName, 'శ్రీరామ్');
  assert.equal(b.phone, '');
  assert.equal(b.fields.length, 0);
});

test('Telugu mixed measurements, oka filler and phone number', () => {
  const b = parseVoiceBill(
    'Customer name is శ్రీరామ్. నడుము 4 cm, భుజం 5 cm, sleeve ఒక 8 cm. Phone number వచ్చేసి 9000965325.',
    ctx,
  );
  assert.equal(b.customerName, 'శ్రీరామ్');
  assert.equal(b.phone, '9000965325');
  assert.deepEqual(
    b.fields.map(({ key, label, value, unit }) => ({ key, label, value, unit })),
    [
      { key: 'waist', label: 'నడుము', value: '4', unit: 'cm' },
      { key: 'shoulder', label: 'భుజం', value: '5', unit: 'cm' },
      { key: 'sleeve', label: 'Sleeve', value: '8', unit: 'cm' },
    ],
  );
});

test('Hesitation / clause connector splitting and Telugu plurals preserve spoken order', () => {
  const b = parseVoiceBill(
    'Sriram, knee length వచ్చేసి sleeve four centimeters, నడుము ఐదు centimeters లు, భుజం ఏడు centimeters',
    ctx,
  );
  assert.equal(b.customerName, 'Sriram');
  assert.deepEqual(
    b.fields.map((f) => [f.label, f.value, f.unit]),
    [
      ['Knee length', '', 'cm'],
      ['Sleeve', '4', 'cm'],
      ['నడుము', '5', 'cm'],
      ['భుజం', '7', 'cm'],
    ],
  );
});

test('Mixed spaced phone, garments, custom fields, boat neck note, date and advance', () => {
  const b = parseVoiceBill(
    'Ramesh 98765 43210, 2 blouses, chest 38 inches, front neck deep 6.5 inch, collar 15, boat neck, delivery Friday, advance 500',
    ctx,
  );
  assert.equal(b.customerName, 'Ramesh');
  assert.equal(b.phone, '9876543210');
  assert.equal(b.dueDate, '2026-12-04');
  assert.equal(b.advance, 500);
  assert.equal(b.items[0].key, 'blouse');
  assert.equal(b.items[0].qty, 2);
  assert.deepEqual(
    b.fields.map((f) => [f.label, f.value, f.unit]),
    [
      ['Chest', '38', 'in'],
      ['Front neck deep', '6.5', 'in'],
      ['Collar', '15', 'in'],
      ['Boat neck', 'Yes', ''],
    ],
  );
});

test('Self-corrections and duplicate field mentions keep latest value', () => {
  const b = parseVoiceBill('Sriram, భుజం 4 కాదు 7 cm, నడుము 30 నడుము 32 cm', ctx);
  assert.equal(b.customerName, 'Sriram');
  assert.deepEqual(
    b.fields.map((f) => [f.key, f.value, f.unit]),
    [
      ['shoulder', '7', 'cm'],
      ['waist', '32', 'cm'],
    ],
  );
});

test('Updating existing bill keeps untouched fields, updates matching keys, and adds new custom fields', () => {
  const base = parseVoiceBill(
    'Sriram, knee length వచ్చేసి sleeve four centimeters, నడుము ఐదు centimeters లు, భుజం ఏడు centimeters',
    ctx,
  );
  const patch = parseVoiceBill('update knee length 22 cm, waist 6 cm, back neck deep 8 cm, phone 9000965325', ctx);
  assert.equal(patch.explicitUpdate, true);
  const merged = mergeVoiceBill(base, patch);
  assert.equal(merged.customerName, 'Sriram');
  assert.equal(merged.phone, '9000965325');
  assert.deepEqual(
    merged.fields.map((f) => [f.key, f.value, f.unit]),
    [
      ['knee_length', '22', 'cm'],
      ['sleeve', '4', 'cm'],
      ['waist', '6', 'cm'],
      ['shoulder', '7', 'cm'],
      ['back_neck_deep', '8', 'cm'],
    ],
  );
});

test('Trailing Telugu update verb sets explicitUpdate and omits verb from fields', () => {
  const u = parseVoiceBill('శ్రీరామ్ నడుము 6 cm అప్డేట్ చెయ్యి', ctx);
  assert.equal(u.explicitUpdate, true);
  assert.equal(u.customerName, 'శ్రీరామ్');
  assert.deepEqual(u.fields.map((f) => [f.key, f.value, f.unit]), [['waist', '6', 'cm']]);
});

test('Telugu abbreviated సెం.మీ. unit parses as cm without breaking sentence split', () => {
  const b = parseVoiceBill('కస్టమర్ పేరు శ్రీరామ్. భుజం 5 సెం.మీ. నడుము 4 సెం.మీ.', ctx);
  assert.equal(b.customerName, 'శ్రీరామ్');
  assert.deepEqual(
    b.fields.map((f) => [f.label, f.value, f.unit]),
    [
      ['భుజం', '5', 'cm'],
      ['నడుము', '4', 'cm'],
    ],
  );
});

test('Telugu qualitative landmark, stutters, and auxiliary verbs are cleaned', () => {
  const b = parseVoiceBill(
    'Next order. పేరు వచ్చేసి శ్రీరాము. భుజం 4 centimeters. Sleeve ఒక 8 centimeters. కింద అరిచేయి... Blouse యొక్క పొడుగు అరిచేయి దాకా పెట్టు. Full hands, full hands ఉండాలి. Full hands 5 centimeters ఉండాలి.',
    ctx,
  );
  assert.equal(b.isNewOrder, true);
  assert.equal(b.customerName, 'శ్రీరామ్');
  assert.deepEqual(
    b.fields.map((f) => [f.label, f.value, f.unit, Boolean(f.isNote)]),
    [
      ['భుజం', '4', 'cm', false],
      ['Sleeve', '8', 'cm', false],
      ['Blouse పొడుగు', 'అరిచేయి దాకా', '', true],
      ['Full hands', '5', 'cm', false],
    ],
  );
});

test('Phone number update commands in 4 languages never create dummy measurement fields', () => {
  const te = parseVoiceBill('శ్రీరామ్ mobile number update చేయి. 9000965325.', ctx);
  assert.equal(te.customerName, 'శ్రీరామ్');
  assert.equal(te.phone, '9000965325');
  assert.equal(te.explicitUpdate, true);
  assert.equal(te.fields.length, 0);

  const en = parseVoiceBill('Sriram update phone number. 9000965325.', ctx);
  assert.equal(en.customerName, 'Sriram');
  assert.equal(en.phone, '9000965325');
  assert.equal(en.explicitUpdate, true);
  assert.equal(en.fields.length, 0);

  const hi = parseVoiceBill('श्रीराम मोबाइल नंबर अपडेट करो. 9000965325.', ctx);
  assert.equal(hi.customerName, 'श्रीराम');
  assert.equal(hi.phone, '9000965325');
  assert.equal(hi.explicitUpdate, true);
  assert.equal(hi.fields.length, 0);

  const ta = parseVoiceBill('ஸ்ரீராம் மொபைல் நம்பர் மாற்று. 9000965325.', ctx);
  assert.equal(ta.customerName, 'ஸ்ரீராம்');
  assert.equal(ta.phone, '9000965325');
  assert.equal(ta.explicitUpdate, true);
  assert.equal(ta.fields.length, 0);
});

test('Qualitative landmark measurements and requirement verbs across English, Telugu, Hindi, and Tamil', () => {
  const en = parseVoiceBill('Sriram blouse length up to wrist, shoulder 4 cm should be', ctx);
  assert.deepEqual(en.fields.map((f) => [f.label, f.value, f.unit]), [
    ['Blouse length', 'up to wrist', ''],
    ['Shoulder', '4', 'cm'],
  ]);

  const te = parseVoiceBill('శ్రీరామ్ బ్లౌజ్ పొడుగు అరిచేయి దాకా, భుజం 4 cm ఉండాలి', ctx);
  assert.deepEqual(te.fields.map((f) => [f.label, f.value, f.unit]), [
    ['బ్లౌజ్ పొడుగు', 'అరిచేయి దాకా', ''],
    ['భుజం', '4', 'cm'],
  ]);

  const hi = parseVoiceBill('श्रीराम ब्लाउज लंबाई कलाई तक, कंधा 4 cm होना चाहिए', ctx);
  assert.deepEqual(hi.fields.map((f) => [f.label, f.value, f.unit]), [
    ['ब्लाउज लंबाई', 'कलाई तक', ''],
    ['कंधा', '4', 'cm'],
  ]);

  const ta = parseVoiceBill('ஸ்ரீராம் பிளவுஸ் நீளம் மணிக்கட்டு வரை, தோள் 4 cm இருக்க வேண்டும்', ctx);
  assert.deepEqual(ta.fields.map((f) => [f.label, f.value, f.unit]), [
    ['பிளவுஸ் நீளம்', 'மணிக்கட்டு வரை', ''],
    ['தோள்', '4', 'cm'],
  ]);
});



