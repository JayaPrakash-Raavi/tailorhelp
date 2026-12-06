// What a dictation is written down as: the garments exactly as counted, numbers that were said with no
// name kept apart as a note, a style ("neck deep") as "Neck: deep", and the whole sheet in one language.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseVoiceBill } from '../server/voice-bill.js';
import { spokenLang, phraseIn, presentSheet } from '../server/sheet-lang.js';
import { SERVICES } from '../server/seed-data.js';

const services = SERVICES.map(([key, kind, price, , , , , keywords], i) => ({ id: i + 1, key, kind, price, name_en: SERVICES[i][3], keywords }));
const ctx = { customers: [], services, today: '2026-12-06' };
const LATIN = /[A-Za-z]{2,}/;

test('The language of the reply is the language that was spoken', () => {
  assert.equal(spokenLang('Top measurements వచ్చేసి నడుము ఐదు cm', 'en'), 'te');
  assert.equal(spokenLang('दो ब्लाउज शुक्रवार को', 'en'), 'hi');
  assert.equal(spokenLang('இரண்டு பிளவுஸ்', 'te'), 'ta');
  assert.equal(spokenLang('ಎರಡು ಬ್ಲೌಸ್ ಶುಕ್ರವಾರ', 'en'), 'kn');
  assert.equal(spokenLang('two blouses ready Friday', 'te'), 'te', 'Latin letters alone keep the screen language');
  assert.equal(spokenLang('two blouses ready Friday', 'en'), 'en');
});

test('Measurement and style words are known in all four languages', () => {
  assert.deepEqual(['en', 'te', 'hi', 'ta'].map((l) => phraseIn('neck', l, { capital: true })), ['Neck', 'మెడ', 'गला', 'கழுத்து']);
  assert.deepEqual(['en', 'te', 'hi', 'ta'].map((l) => phraseIn('waist', l, { capital: true })), ['Waist', 'నడుము', 'कमर', 'இடுப்பு']);
  assert.equal(phraseIn('deep', 'hi'), 'गहरा');
  assert.deepEqual(['neck', 'waist', 'deep', 'back neck'].map((w) => phraseIn(w, 'kn', { capital: true })), ['ಕುತ್ತಿಗೆ', 'ಸೊಂಟ', 'ಡೀಪ್', 'ಹಿಂದಿನ ಕುತ್ತಿಗೆ']);
});

test('"A dress and a top" is one dress and one top, never doubled', () => {
  const b = parseVoiceBill('Lakshmi a dress and a top. Top measurements వచ్చేసి నడుము ఐదు cm, నాలుగు cm. neck deep', ctx);
  assert.deepEqual(b.items.map((i) => [i.key, i.qty]), [['dress', 1], ['top', 1]]);
});

test('"One dress only" with top measurements is one dress: the top is its part, not a second garment', () => {
  const b = parseVoiceBill('Sarita one dress. Top measurements 4 5 34. blouse neck deep', ctx);
  assert.deepEqual(b.items.map((i) => [i.key, i.qty]), [['dress', 1]]);
});

test('A mixed Telugu and English dictation comes out wholly in Telugu', () => {
  const b = parseVoiceBill('Lakshmi a dress and a top. Top measurements వచ్చేసి నడుము ఐదు cm, నాలుగు cm. neck deep', ctx);
  const sheet = presentSheet(b.fields, 'te');
  const waist = sheet.find((f) => f.key.startsWith('waist'));
  assert.deepEqual([waist.label, waist.value, waist.unit, waist.category], ['నడుము', '5', 'cm', 'టాప్']);
  // The second number had no name: it is not guessed into a measurement, it is kept as a note of its own
  const loose = sheet.find((f) => f.key.startsWith('numbers'));
  assert.deepEqual([loose.label, loose.value, loose.isNote], ['నంబర్లు', '4', true]);
  // "neck deep" is the neck, and deep is what is said about it
  const neck = sheet.find((f) => f.key.startsWith('neck'));
  assert.deepEqual([neck.label, neck.value, neck.isNote], ['మెడ', 'డీప్', true]);
  for (const f of sheet) assert.ok(!LATIN.test(`${f.label} ${f.value} ${f.category ?? ''}`), `no English left in ${JSON.stringify(f)}`);
});

test('Numbers said with no names go to one note, in the order spoken, and are not counted as garments', () => {
  const b = parseVoiceBill('Sarita one dress. Top measurements 4 5 34. blouse neck deep', ctx);
  const loose = b.fields.find((f) => f.kind === 'numbers');
  assert.equal(loose.value, '4, 5, 34');
  assert.equal(loose.isNote, true);
  assert.ok(!b.fields.some((f) => !f.isNote), 'no measurement is invented for them');
  const neck = b.fields.find((f) => f.key.startsWith('neck'));
  assert.deepEqual([neck.label, neck.value], ['Neck', 'deep'], 'the garment word is not part of the note');
});

test('The same sheet can be shown in Hindi and Tamil with nothing left in English', () => {
  const b = parseVoiceBill('Lakshmi a dress. chest 34 waist 30. back neck deep', ctx);
  const hi = presentSheet(b.fields, 'hi');
  assert.deepEqual(hi.map((f) => [f.label, f.value]), [['छाती', '34'], ['कमर', '30'], ['पीछे गला', 'गहरा']]);
  for (const lang of ['hi', 'ta', 'te', 'kn']) {
    for (const f of presentSheet(b.fields, lang)) assert.ok(!LATIN.test(`${f.label} ${f.value}`), `${lang}: ${JSON.stringify(f)}`);
  }
  assert.deepEqual(presentSheet(b.fields, 'en').map((f) => f.label), ['Chest', 'Waist', 'Back neck']);
});

test('Kannada: numbers, a dictation mixed with English, and the sheet wholly in Kannada', () => {
  const b = parseVoiceBill('Lakshmi a dress and a top. Top measurements ಸೊಂಟ ಐದು cm, ನಾಲ್ಕು cm. neck deep', ctx);
  assert.deepEqual(b.items.map((i) => [i.key, i.qty]), [['dress', 1], ['top', 1]]);
  const sheet = presentSheet(b.fields, 'kn');
  assert.deepEqual(sheet.map((f) => [f.category, f.label, f.value, f.isNote]),
    [['ಟಾಪ್', 'ಸೊಂಟ', '5', false], ['ಟಾಪ್', 'ಸಂಖ್ಯೆಗಳು', '4', true], ['ಟಾಪ್', 'ಕುತ್ತಿಗೆ', 'ಡೀಪ್', true]]);
  for (const f of sheet) assert.ok(!LATIN.test(`${f.label} ${f.value} ${f.category ?? ''}`), `no English left in ${JSON.stringify(f)}`);

  const two = parseVoiceBill('ಸ್ವಾತಿ, ಒಟ್ಟು ಎರಡು ಡ್ರೆಸ್. ಮೊದಲ ಡ್ರೆಸ್ ಟಾಪ್ ಉದ್ದ 15, ಸೊಂಟ 30, ಸ್ಲೀವ್ 10, ಬ್ಯಾಕ್ ನೆಕ್ ಡೀಪ್. ಎರಡನೇ ಡ್ರೆಸ್ ಟಾಪ್ ಉದ್ದ 40, ಭುಜ 14', ctx);
  assert.equal(two.customerName, 'ಸ್ವಾತಿ');
  assert.deepEqual(two.items.map((i) => [i.key, i.qty]), [['dress', 2]]);
  const s2 = presentSheet(two.fields, 'kn');
  assert.equal(s2.filter((f) => f.category === 'ಡ್ರೆಸ್ 1').length, 4);
  assert.equal(s2.filter((f) => f.category === 'ಡ್ರೆಸ್ 2').length, 2);
  assert.ok(s2.some((f) => f.isNote && f.label === 'ಹಿಂದಿನ ಕುತ್ತಿಗೆ' && f.value === 'ಡೀಪ್'));
});
