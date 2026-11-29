import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseVoiceBill, mergeVoiceBill, parseVoicePricing } from '../server/voice-bill.js';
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
    'Customer name is శ్రీరామ్. నడుము 4 cm, భుజం 5 cm, sleeve ఒక 8 cm. Phone number వచ్చేసి 9000000003.',
    ctx,
  );
  assert.equal(b.customerName, 'శ్రీరామ్');
  assert.equal(b.phone, '9000000003');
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
  const patch = parseVoiceBill('update knee length 22 cm, waist 6 cm, back neck deep 8 cm, phone 9000000003', ctx);
  assert.equal(patch.explicitUpdate, true);
  const merged = mergeVoiceBill(base, patch);
  assert.equal(merged.customerName, 'Sriram');
  assert.equal(merged.phone, '9000000003');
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
  const te = parseVoiceBill('శ్రీరామ్ mobile number update చేయి. 9000000003.', ctx);
  assert.equal(te.customerName, 'శ్రీరామ్');
  assert.equal(te.phone, '9000000003');
  assert.equal(te.explicitUpdate, true);
  assert.equal(te.fields.length, 0);

  const en = parseVoiceBill('Sriram update phone number. 9000000003.', ctx);
  assert.equal(en.customerName, 'Sriram');
  assert.equal(en.phone, '9000000003');
  assert.equal(en.explicitUpdate, true);
  assert.equal(en.fields.length, 0);

  const hi = parseVoiceBill('श्रीराम मोबाइल नंबर अपडेट करो. 9000000003.', ctx);
  assert.equal(hi.customerName, 'श्रीराम');
  assert.equal(hi.phone, '9000000003');
  assert.equal(hi.explicitUpdate, true);
  assert.equal(hi.fields.length, 0);

  const ta = parseVoiceBill('ஸ்ரீராம் மொபைல் நம்பர் மாற்று. 9000000003.', ctx);
  assert.equal(ta.customerName, 'ஸ்ரீராம்');
  assert.equal(ta.phone, '9000000003');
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

test('Speech with subcategory declaration and pronouns parses cleanly without dummy fields', () => {
  const b = parseVoiceBill(
    'ఒక కొత్త order create చెయ్. పేరు వచ్చేసి శ్రీరామ్, number 900965325. And అతని sleeve length 4 cm, భుజం 5 cm. And pant లో, pant అనేది ఒక sub category. Pant కింద, pant నీ నుంచి అరకాళ్ళ దాకా పొడుగు ఒక 7.',
    ctx,
  );
  assert.equal(b.customerName, 'శ్రీరామ్');
  assert.equal(b.phone, '900965325');
  assert.equal(b.fields.some((f) => f.key.startsWith('item_')), false);
  assert.equal(b.fields.some((f) => f.key === 'pant' && f.value === '1'), false);
  const sleeve = b.fields.find((f) => f.key === 'sleeve_length');
  assert.ok(sleeve);
  assert.equal(sleeve.label, 'Sleeve length');
  assert.equal(sleeve.value, '4');
  const ankle = b.fields.find((f) => f.label.includes('అరకాళ్ళ దాకా'));
  assert.ok(ankle);
  assert.equal(ankle.subCategory, 'Pant');
  assert.equal(ankle.value, '7');
});

test('Multi-dress count and garment category grouping with style notes', () => {
  const b = parseVoiceBill(
    'Okay, ఒక కొత్త order తీసుకో. కొత్త order కి names వేయాలి. మొత్తం 2 dresses. First dress యొక్క top length 5 centimeters. నడుము length 15 centimeters. sleeve length 5 centimeters. And neck in depth, neck in depth ఉండాలి. And back side.',
    ctx,
  );
  assert.equal(b.fields.some((f) => f.key.startsWith('item_')), false);
  assert.equal(b.fields.some((f) => f.key === 'motam'), false);
  const dressItem = b.items.find((it) => it.key === 'churidar');
  assert.ok(dressItem);
  assert.equal(dressItem.qty, 2);

  const topLen = b.fields.find((f) => f.key.startsWith('top_length'));
  assert.ok(topLen);
  assert.equal(topLen.category, 'Dress 1');
  assert.equal(topLen.value, '5');

  const neckDepth = b.fields.find((f) => f.key.startsWith('neck_depth'));
  assert.ok(neckDepth);
  assert.equal(neckDepth.category, 'Dress 1');
  assert.equal(neckDepth.isNote, true);
  assert.equal(neckDepth.unit, '');

  const backSide = b.fields.find((f) => f.key.startsWith('back_side'));
  assert.ok(backSide);
  assert.equal(backSide.category, 'Dress 1');
  assert.equal(backSide.isNote, true);
});

test('Saree fall service items recognized in all 4 languages', () => {
  const te = parseVoiceBill('శ్రీరామ్ చీర ఫాల్స్ కుట్టాలి', ctx);
  assert.equal(te.items.some((i) => i.key === 'fall'), true);

  const en = parseVoiceBill('Sriram saree fall stitching', ctx);
  assert.equal(en.items.some((i) => i.key === 'fall'), true);

  const hi = parseVoiceBill('श्रीराम साड़ी फॉल सिलाई', ctx);
  assert.equal(hi.items.some((i) => i.key === 'fall'), true);

  const ta = parseVoiceBill('ஸ்ரீராம் சேலை ஃபால் தையல்', ctx);
  assert.equal(ta.items.some((i) => i.key === 'fall'), true);
});

test('Customer invoice voice pricing parses item costs and advance across 4 languages', () => {
  const sampleItems = [{ name: 'Dress 1' }, { name: 'Dress 2' }];

  const en = parseVoicePricing('Dress 1 500, Dress 2 450, advance 200', sampleItems);
  assert.equal(en.items[0].price, 500);
  assert.equal(en.items[1].price, 450);
  assert.equal(en.advance, 200);
  assert.equal(en.subtotal, 950);
  assert.equal(en.balance, 750);

  const te = parseVoicePricing('డ్రెస్ 1 ఐదు వందలు, డ్రెస్ 2 నాలుగు వందల యాభై, అడ్వాన్స్ రెండు వందలు', sampleItems);
  assert.equal(te.items[0].price, 500);
  assert.equal(te.items[1].price, 450);
  assert.equal(te.advance, 200);
  assert.equal(te.subtotal, 950);
  assert.equal(te.balance, 750);

  const hi = parseVoicePricing('ड्रेस 1 पांच सौ, ड्रेस 2 चार सौ पचास, एडवांस दो सौ', sampleItems);
  assert.equal(hi.items[0].price, 500);
  assert.equal(hi.items[1].price, 450);
  assert.equal(hi.advance, 200);
  assert.equal(hi.subtotal, 950);
  assert.equal(hi.balance, 750);

  const ta = parseVoicePricing('டிரஸ் 1 500, டிரஸ் 2 450, அட்வான்ஸ் 200', sampleItems);
  assert.equal(ta.items[0].price, 500);
  assert.equal(ta.items[1].price, 450);
  assert.equal(ta.advance, 200);
  assert.equal(ta.subtotal, 950);
  assert.equal(ta.balance, 750);
});

test('All 4 user screenshot scenarios parse without dummy or corrupted fields', () => {
  // Screenshot 1: Blouse landmark and full hands without duplicate verbs or Yes dropdowns
  const s1 = parseVoiceBill('Next order. పేరు వచ్చేసి శ్రీరాము. భుజం 4 centimeters. Sleeve ఒక 8 centimeters. కింద అరిచేయి... Blouse యొక్క పొడుగు అరిచేయి దాకా పెట్టు. Full hands, full hands ఉండాలి. Full hands 5 centimeters ఉండాలి.', ctx);
  assert.equal(s1.customerName, 'శ్రీరామ్');
  assert.equal(s1.fields.some((f) => f.label === 'కింద అరిచేయి'), false);
  assert.equal(s1.fields.some((f) => f.label === 'ఉండాలి'), false);
  const blouseLen = s1.fields.find((f) => f.key === 'plousepotuku');
  assert.ok(blouseLen);
  assert.equal(blouseLen.value, 'అరిచేయి దాకా');
  assert.equal(blouseLen.isNote, true);

  // Screenshot 2: Mobile number update command never becomes a dummy measurement
  const s2 = parseVoiceBill('శ్రీరామ్ mobile number update చేయి. 9000000003.', ctx);
  assert.equal(s2.customerName, 'శ్రీరామ్');
  assert.equal(s2.phone, '9000000003');
  assert.equal(s2.fields.length, 0);

  // Screenshot 3: Subcategory and pronoun cleaning without Item 1: 1 cm or Pant: 1 cm
  const s3 = parseVoiceBill('ఒక కొత్త order create చెయ్. పేరు వచ్చేసి శ్రీరామ్, number 900965325. And అతని sleeve length 4 cm, భుజం 5 cm. And pant లో, pant అనేది ఒక sub category. Pant కింద, pant నీ నుంచి అరకాళ్ళ దాకా పొడుగు ఒక 7.', ctx);
  assert.equal(s3.customerName, 'శ్రీరామ్');
  assert.equal(s3.phone, '900965325');
  assert.equal(s3.fields.some((f) => f.label === 'Item 1'), false);
  assert.equal(s3.fields.some((f) => f.label === 'Pant' && f.value === '1'), false);
  const pantField = s3.fields.find((f) => f.subCategory === 'Pant');
  assert.ok(pantField);
  assert.equal(pantField.value, '7');

  // Screenshot 4: 2 dresses count and qualitative style notes
  const s4 = parseVoiceBill('Okay, ఒక కొత్త order తీసుకో. కొత్త order కి names వేయాలి. మొత్తం 2 dresses. First dress యొక్క top length 5 centimeters. నడుము length 15 centimeters. sleeve length 5 centimeters. And neck in depth, neck in depth ఉండాలి. And back side.', ctx);
  assert.equal(s4.items.some((i) => i.name === 'Dress stitching' && i.qty === 2), true);
  assert.equal(s4.fields.some((f) => f.label === 'Item 1'), false);
  assert.equal(s4.fields.some((f) => f.label === 'మొత్తం'), false);
  const dress1Fields = s4.fields.filter((f) => f.category === 'Dress 1');
  assert.ok(dress1Fields.length >= 3);

  // Screenshot 5: Incomplete trailing category declaration never creates a dummy 'Field', strips pronouns, and captures style explanation
  const s5 = parseVoiceBill('ఒక కొత్త order తీసుకో. తన పేరు వచ్చేసి శ్రీరామ్. మొత్తం 2 dresses. First dress యొక్క top length 5 centimeters, నడుము length 15 centimeters, sleeve length 5 centimeters. And దానికి neck in-depth ఉండాలి. Plus back side కొంచెం ఏదైనా design పెట్టొచ్చు, అంటే threads like structure పెట్టాలి. And second dress కి...', ctx);
  assert.equal(s5.customerName, 'శ్రీరామ్');
  assert.equal(s5.items.some((i) => i.name === 'Dress stitching' && i.qty === 2), true);
  assert.equal(s5.fields.some((f) => f.label === 'Field'), false);
  assert.equal(s5.fields.some((f) => f.label.includes('దానికి')), false);
  assert.equal(s5.fields.some((f) => f.label.includes('కొంచెం')), false);
  const backDesign = s5.fields.find((f) => f.key.startsWith('back_side_design'));
  assert.ok(backDesign);
  assert.equal(backDesign.value, 'threads like structure');
  assert.equal(backDesign.category, 'Dress 1');

  // Completed multi-dress sentence: Dress 1 and Dress 2 separate measurements correctly
  const s5Complete = parseVoiceBill('ఒక కొత్త order తీసుకో. తన పేరు వచ్చేసి శ్రీరామ్. మొత్తం 2 dresses. First dress యొక్క top length 5 centimeters, నడుము length 15 centimeters, sleeve length 5 centimeters. And దానికి neck in-depth ఉండాలి. Plus back side కొంచెం ఏదైనా design పెట్టొచ్చు, అంటే threads like structure పెట్టాలి. And second dress కి top length 6 centimeters, నడుము length 16 centimeters.', ctx);
  const d1 = s5Complete.fields.filter((f) => f.category === 'Dress 1');
  const d2 = s5Complete.fields.filter((f) => f.category === 'Dress 2');
  assert.equal(d1.length, 5);
  assert.equal(d2.length, 2);
  assert.equal(d2.find((f) => f.key === 'top_length_dress_2')?.value, '6');
  assert.equal(d2.find((f) => f.key === 'natumulenkt_dress_2')?.value, '16');
});

test('Spoken measurements without amounts and unparsed tailoring notes are captured in notes section', () => {
  const b = parseVoiceBill('శ్రీరామ్, sleeve 5 cm, knee length, కస్టమర్ లైనింగ్ ఇచ్చారు, జిప్ క్వాలిటీ బాగుండాలి', ctx);
  assert.equal(b.customerName, 'శ్రీరామ్');

  // Sleeve has amount 5 cm
  const sleeve = b.fields.find((f) => f.key.startsWith('sleeve'));
  assert.ok(sleeve);
  assert.equal(sleeve.value, '5');
  assert.equal(sleeve.unit, 'cm');

  // Knee length was spoken without an amount: added with empty value and cm unit for user to fill
  const knee = b.fields.find((f) => f.key.startsWith('knee_length'));
  assert.ok(knee);
  assert.equal(knee.value, '');
  assert.equal(knee.unit, 'cm');

  // Unrecognized tailoring instructions added as notes
  const lining = b.fields.find((f) => f.label.includes('లైనింగ్'));
  assert.ok(lining);
  assert.equal(lining.isNote, true);

  const zip = b.fields.find((f) => f.label.includes('జిప్'));
  assert.ok(zip);
  assert.equal(zip.isNote, true);
});

test('Sarita multi-item Telugu speech does not double-count dresses or create bare garment/measurement dummy rows', () => {
  const b = parseVoiceBill(
    'Okay, ఒక కొత్త order తీసుకో. పేరు వచ్చేసి Sarita. మొత్తం 2 dress-లు, ఒక చీర. చీర plus blouse కూడా. 2 dress-లు measurements. First dress-కి top వచ్చేసి నడుము 4 cm. భుజాలు కొంచెం ఆదితో పోలిస్తే, వాళ్ళు ఇచ్చిన ఆదితో పోలిస్తే కొంచెం tight-గా ఉండాలి. And neck deep ఉండాలి. Dress యొక్క back side design thread thread.',
    ctx,
  );
  assert.equal(b.customerName, 'Sarita');
  assert.equal(b.isNewOrder, true);
  // 2 dress-లు + "2 dress-లు measurements" must stay qty 2, never 4!
  const dressItem = b.items.find((i) => i.key === 'churidar');
  assert.ok(dressItem);
  assert.equal(dressItem.qty, 2);
  // Bare garment/meta headers must never become empty field rows
  assert.equal(b.fields.some((f) => ['చీర', 'Blouse', 'Measurements', 'Top'].includes(f.label)), false);
  // Stutter "thread thread" collapses and leading "Dress యొక్క" is stripped
  assert.equal(b.fields.some((f) => f.label === 'Back side design thread'), true);
  assert.ok(b.refinedText.includes('Sarita'));
});




