// How things are counted and what they come to: half a kilo, 250 grams, a quarter dozen, 500 rupees of
// petrol. The page, the server and the database all use these same sums.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unitOf, stepOf, partly, maxQty, cleanQty, lineTotal, itemsTotal, qtyText, qtySaid, lineLabel, lineSaid, baseName, unitWord } from '../public/units.js';
import { unitSaid, sayFractions, isAmountWord, isUnitSaid, isWeightWord } from '../server/quantity.js';

test('an item says what it is sold by in its own name', () => {
  const UNITS = { 'Rice (kg)': 'kg', 'Ragi (Kilo)': 'kg', 'Petrol (litre)': 'litre', 'Cloth (metre)': 'metre', 'Banana (dozen)': 'dozen', 'Idli (plate)': 'plate', 'Jasmine (moora)': 'moora',
    'Xerox (page)': 'page', 'Tea powder (packet)': 'packet', Soap: '', 'Odd (thing)': '' };
  for (const [name, unit] of Object.entries(UNITS)) assert.equal(unitOf(name), unit, name);
  assert.deepEqual([baseName('Rice (kg)'), baseName('Soap'), unitWord('బియ్యం (కేజీ)'), unitWord('Soap')], ['Rice', 'Soap', 'కేజీ', '']);
  // what can be sold in parts, and the smallest part
  assert.deepEqual(['kg', 'litre', 'metre', 'dozen', 'plate', 'moora', 'packet', 'page', ''].map((u) => [stepOf(u), partly(u)]),
    [[0.001, true], [0.001, true], [0.01, true], [0.25, true], [0.5, true], [0.5, true], [1, false], [1, false], [1, false]]);
  assert.deepEqual([maxQty('kg'), maxQty(''), maxQty('page')], [100, 100, 5000]);
});

test('a quantity is one that can really be sold of that thing', () => {
  const OK = [[0.25, 'kg', 0.25], [0.1, 'kg', 0.1], [2.2222, 'kg', 2.222], [100, 'kg', 100], [2, '', 2], [0.5, 'plate', 0.5], [1.5, 'moora', 1.5], [0.25, 'dozen', 0.25], [0.05, 'metre', 0.05], [5000, 'page', 5000]];
  for (const [value, unit, want] of OK) assert.equal(cleanQty(value, unit), want, `${value} ${unit}`);
  // half a soap, a quarter plate, a tenth of a dozen, nothing, less than nothing, too much, not a number
  const NO = [[0.5, ''], [0.25, 'plate'], [0.1, 'dozen'], [0, 'kg'], [-1, ''], [101, 'kg'], [5001, 'page'], ['abc', 'kg']];
  for (const [value, unit] of NO) assert.ok(Number.isNaN(cleanQty(value, unit)), `${value} ${unit}`);
});

test('a line comes to the nearest rupee, the same way everywhere', () => {
  const SUMS = [[0.5, 45, 23], [0.25, 45, 11], [0.1, 45, 5], [1.5, 45, 68], [0.35, 30, 11], [0.75, 140, 105], [2.5, 105, 263], [60, 2, 120],
    // money's worth: 500 rupees of petrol at 105 is 4.762 litres, and 4.762 litres is 500 rupees again
    [4.762, 105, 500], [2.222, 45, 100]];
  for (const [qty, price, want] of SUMS) assert.equal(lineTotal(qty, price), want, `${qty} × ${price}`);
  assert.equal(itemsTotal([{ qty: 0.5, price: 45 }, { qty: 2, price: 40 }]), 103);
  assert.equal(itemsTotal([]), 0);
  assert.equal(itemsTotal(undefined), 0);
});

test('a quantity is written and said the way people say it, in the language shown', () => {
  const WRITTEN = [[[0.25, 'kg'], '250 g'], [[1, 'kg'], '1 kg'], [[1.5, 'kg'], '1½ kg'], [[2.25, 'kg'], '2¼ kg'], [[0.5, 'dozen'], '½ dozen'], [[0.75, 'dozen'], '¾ dozen'], [[0.5, 'plate'], '½ plate'],
    [[4.762, 'litre'], '4.762 litre'], [[2, ''], '2'], [[0.5, 'litre', '', 'te'], '500 మి.లీ'], [[1.5, 'kg', 'కేజీ', 'te'], '1½ కేజీ']];
  for (const [args, want] of WRITTEN) assert.equal(qtyText(...args), want, args.join(' '));
  const SAID = [[[0.25, 'kg'], '250 grams'], [[0.5, 'dozen'], 'half dozen'], [[1.5, 'kg'], '1.5 kg'], [[4.762, 'litre'], '4.762 litre'], [[2, ''], '2'],
    [[0.25, 'kg', '', 'te'], '250 గ్రాములు'], [[0.5, 'plate', 'ప్లేట్', 'te'], 'అర ప్లేట్'], [[0.5, 'litre', '', 'hi'], '500 मिलीलीटर'], [[0.75, 'dozen', 'दर्जन', 'hi'], 'पौना दर्जन']];
  for (const [args, want] of SAID) assert.equal(qtySaid(...args), want, args.join(' '));
  assert.deepEqual([lineLabel(0.5, 'Sugar (kg)'), lineLabel(2, 'Soap'), lineLabel(1.5, 'బియ్యం (కేజీ)', 'Rice (kg)', 'te'), lineLabel(0.5, 'Idli (plate)')],
    ['500 g Sugar', '2× Soap', '1½ కేజీ బియ్యం', '½ plate Idli']);
  assert.deepEqual([lineSaid(0.25, 'చక్కెర (కేజీ)', 'Sugar (kg)', 'te'), lineSaid(2, 'Soap'), lineSaid(0.5, 'Idli (plate)')], ['250 గ్రాములు చక్కెర', '2 Soap', 'half plate Idli']);
});

test('the words for a unit are known in five languages; fractions typed with a slash are read', () => {
  for (const word of ['kg', 'kilo', 'కేజీ', 'किलो', 'கிலோ', 'ಕೆಜಿ']) assert.equal(unitSaid(word), 'kg', word);
  assert.deepEqual(['page', 'pages', 'litre', 'dozen', 'plate'].map(unitSaid), ['page', 'page', 'litre', 'dozen', 'plate']);
  // grams and ml are parts of a unit, not what an item is sold by; "soap" is no unit at all
  assert.deepEqual(['grams', 'ml', 'soap'].map(unitSaid), ['', '', '']);
  assert.deepEqual(['1/2 kg sugar', '1 1/2 kg sugar', '3/4 kg sugar', '2 kg rice', '12/2026'].map(sayFractions), ['half kg sugar', '1.5 kg sugar', '3 quarter kg sugar', '2 kg rice', '12/2026']);
  assert.deepEqual(['half', 'kg', '250', 'అరకేజీ', 'soap'].map(isAmountWord), [true, true, true, true, false]);
  assert.deepEqual(['copies', 'kg', 'soap'].map(isUnitSaid), [true, true, false]);
  assert.deepEqual(['kg', 'grams', 'litre', 'page', 'plate', 'dozen'].map(isWeightWord), [true, true, true, true, false, false]);
});
