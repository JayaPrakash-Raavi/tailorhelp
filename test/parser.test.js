import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../server/parser.js';
import { canon, groupNumbers, tokenize, findDate } from '../server/text.js';
import { SERVICES, CUSTOMERS } from '../server/seed-data.js';

const services = SERVICES.map(([key, kind, price, , , , , keywords], i) => ({ id: i + 1, key, kind, price, keywords }));
const customers = CUSTOMERS.map(([name, phone], i) => ({ id: i + 1, name, phone }));
const today = '2026-11-27'; // a Friday
const ctx = { customers, services, today };
const p = (text) => parse(text, ctx);
const itemKeys = (d) => Object.fromEntries(d.items.map((i) => [i.key, i.qty]));

test('names sound the same across scripts', () => {
  for (const n of ['Lakshmi', 'लक्ष्मी', 'లక్ష్మి', 'லக்ஷ்மி']) assert.equal(canon(n), canon('Lakshmi'), n);
  for (const n of ['Fatima', 'फातिमा', 'ఫాతిమా', 'பாத்திமா']) assert.equal(canon(n), canon('Fatima'), n);
  for (const n of ['Meena', 'मीना', 'మీనా', 'மீனா']) assert.equal(canon(n), canon('Meena'), n);
});

test('number words in four languages', () => {
  const n = (s) => groupNumbers(tokenize(s)).join(' ');
  assert.equal(n('thirty four'), '34');
  assert.equal(n('ముప్పై నాలుగు'), '34');
  assert.equal(n('चौंतीस'), '34');
  assert.equal(n('முப்பத்து நான்கு'), '34');
  assert.equal(n('ఐదు వందల యాభై'), '550');
  assert.equal(n('दो हज़ार'), '2000');
  assert.equal(n('१५००'), '1500');
});

test('dates', () => {
  const d = (s) => findDate(groupNumbers(tokenize(s)), today);
  assert.equal(d('ready friday'), '2026-12-04'); // the next Friday, not today
  assert.equal(d('శుక్రవారం'), '2026-12-04');
  assert.equal(d('कल'), '2026-11-28');
  assert.equal(d('day after tomorrow'), '2026-11-29');
  assert.equal(d('நாளை மறுநாள்'), '2026-11-29');
  assert.equal(d('on the 15th'), '2026-12-15');
  // A day the next month does not have moves on to the first month that does.
  const on = (s, day) => findDate(groupNumbers(tokenize(s)), day);
  assert.equal(on('on the 31st', '2026-11-27'), '2026-12-31');
  assert.equal(on('on the 30th', '2027-01-31'), '2027-03-30');
});

const orders = {
  en: 'Lakshmi, two blouses, one with zig zag, ready Friday, advance 300',
  te: 'లక్ష్మి రెండు బ్లౌజులు ఒకటి జిగ్ జాగ్ శుక్రవారం రెడీ అడ్వాన్స్ 300',
  hi: 'लक्ष्मी दो ब्लाउज, एक में ज़िग ज़ैग, शुक्रवार को तैयार, एडवांस 300',
  ta: 'லக்ஷ்மி இரண்டு பிளவுஸ் ஒன்றில் ஜிக் ஜாக் வெள்ளிக்கிழமை ரெடி அட்வான்ஸ் 300',
};
for (const [lang, text] of Object.entries(orders)) {
  test(`new order (${lang})`, () => {
    const d = p(text);
    assert.equal(d.intent, 'new_order');
    assert.equal(d.customer?.name, 'Lakshmi Devi');
    assert.deepEqual(itemKeys(d), { blouse: 2, zigzag: 1 });
    assert.equal(d.dueDate, '2026-12-04');
    assert.equal(d.advance, 300);
  });
}

const measures = {
  en: 'Priya Reddy blouse chest 34 waist 30 length 15 shoulder 14',
  te: 'ప్రియా రెడ్డి బ్లౌజ్ ఛాతీ 34 నడుము 30 పొడవు 15 భుజం 14',
  hi: 'प्रिया रेड्डी ब्लाउज छाती 34 कमर 30 लंबाई 15 कंधा 14',
  ta: 'பிரியா ரெட்டி பிளவுஸ் மார்பு 34 இடுப்பு 30 நீளம் 15 தோள் 14',
};
for (const [lang, text] of Object.entries(measures)) {
  test(`measurements (${lang})`, () => {
    const d = p(text);
    assert.equal(d.intent, 'measurement');
    assert.equal(d.customer?.name, 'Priya Reddy');
    assert.equal(d.garment, 'blouse');
    assert.deepEqual(d.values, { chest: 34, waist: 30, length: 15, shoulder: 14 });
  });
}

const payments = {
  en: 'Fatima paid 500 on UPI',
  te: 'ఫాతిమా 500 యూపీఐ లో కట్టారు',
  hi: 'फातिमा ने 500 यूपीआई से दिए',
  ta: 'பாத்திமா 500 யுபிஐ ல கட்டினாங்க',
};
for (const [lang, text] of Object.entries(payments)) {
  test(`payment (${lang})`, () => {
    const d = p(text);
    assert.equal(d.intent, 'payment');
    assert.equal(d.customer?.name, 'Fatima Begum');
    assert.equal(d.amount, 500);
    assert.equal(d.method, 'upi');
  });
}

test('stage changes', () => {
  let d = p("Lakshmi's blouse is ready");
  assert.equal(d.intent, 'status'); assert.equal(d.status, 'ready'); assert.equal(d.customer?.name, 'Lakshmi Devi');
  d = p('ఆర్డర్ 3 రెడీ');
  assert.equal(d.intent, 'status'); assert.equal(d.orderId, 3);
  d = p('ऑर्डर 2 तैयार है');
  assert.equal(d.intent, 'status'); assert.equal(d.orderId, 2);
  // The on-screen examples
  for (const s of ['Order 2 is delivered', 'ఆర్డర్ 2 డెలివరీ అయింది', 'ऑर्डर 2 डिलीवर हो गया', 'ஆர்டர் 2 டெலிவரி ஆச்சு']) {
    d = p(s);
    assert.equal(d.intent, 'status', s); assert.equal(d.status, 'delivered', s); assert.equal(d.orderId, 2, s);
  }
});

test('"what is due today" in four languages', () => {
  for (const s of ['What is due today?', 'ఈరోజు ఏమి ఇవ్వాలి?', 'आज क्या देना है?', 'இன்று என்ன கொடுக்கணும்?']) {
    assert.deepEqual(p(s).question, { kind: 'due', date: today }, s);
  }
});

test('questions', () => {
  assert.deepEqual(p('What is due this Friday?').question, { kind: 'due', date: '2026-12-04' });
  assert.equal(p('How much does Meena owe?').question.kind, 'owe');
  assert.equal(p('How much does Meena owe?').customer?.name, 'Meena Iyer');
  assert.equal(p('मीना का कितना बाकी है?').question.kind, 'owe');
  assert.equal(p('మీనా ఎంత బాకీ ఉంది?').question.kind, 'owe');
  assert.equal(p('மீனா எவ்வளவு பாக்கி?').question.kind, 'owe');
  assert.equal(p('What is ready to collect?').question.kind, 'ready');
  assert.equal(p('How much came in today?').question.kind, 'today');
});

test('two customers with the same first name are both offered', () => {
  const d = p('Priya paid 200');
  assert.equal(d.customer, null);
  assert.deepEqual(d.candidates.map((c) => c.name).sort(), ['Priya Reddy', 'Priya Sharma']);
});

test('an unknown name becomes a new customer', () => {
  const d = p('Sunita one kurti ready tomorrow');
  assert.equal(d.intent, 'new_order');
  assert.equal(d.newCustomer?.name, 'Sunita');
});

test('a longer name is not read as a shorter customer', () => {
  for (const s of ['Meenakshi paid 200', 'मीनाक्षी ने 200 दिए', 'Priyanka one blouse tomorrow']) {
    const d = p(s);
    assert.notEqual(d.customer?.name, 'Meena Iyer', s);
    assert.equal(d.candidates.length, 0, s);
  }
  assert.equal(p('Priyanka one blouse tomorrow').newCustomer?.name, 'Priyanka');
  assert.equal(p('कविता दो कुर्ती कल').customer, null); // Kavita is not Kavya
});

test('case endings and respect words still find the customer', () => {
  assert.equal(p('లక్ష్మికి రెండు బ్లౌజులు').customer?.name, 'Lakshmi Devi');
  assert.equal(p('மீனாவுக்கு ஒரு குர்தி').customer?.name, 'Meena Iyer');
  assert.equal(p('Meenaji ne 200 diye').customer?.name, 'Meena Iyer');
  assert.equal(p('Laxmi paid 100').customer?.name, 'Lakshmi Devi');
});

test('a close but not exact name is shown for checking', () => {
  const d = p('Fathimah paid 300');
  assert.equal(d.customer?.name, 'Fatima Begum');
  assert.equal(d.heardName, 'Fathimah');
  assert.equal(p('Fatima paid 300').heardName, undefined);
  assert.equal(p('Kaviyaa paid 300').customer?.name, 'Kavya Rao'); // a Tamil spelling of Kavya
});

test('cancelling an order', () => {
  for (const s of ['cancel order 4', 'ऑर्डर 4 रद्द करो', 'ఆర్డర్ 4 క్యాన్సల్', 'ஆர்டர் 4 ரத்து']) {
    const d = p(s);
    assert.equal(d.intent, 'status', s); assert.equal(d.status, 'cancelled', s); assert.equal(d.orderId, 4, s);
  }
});

test('paying the full balance', () => {
  for (const s of ['Meena paid the full balance', 'मीना ने पूरा पैसा दे दिया', 'మీనా మొత్తం కట్టేశారు', 'மீனா முழு பணம் கொடுத்தாங்க']) {
    const d = p(s);
    assert.equal(d.intent, 'payment', s); assert.equal(d.fullBalance, true, s); assert.equal(d.customer?.name, 'Meena Iyer', s);
  }
});

test('"how much did we collect" asks about money, "ready to collect" about orders', () => {
  assert.equal(p('How much did we collect today').question.kind, 'today');
  assert.equal(p('What is ready to collect?').question.kind, 'ready');
});

test('a day on its own asks what is due', () => {
  for (const s of ['రేపు ఏ ఆర్డర్లు ఇవ్వాలి', 'कल के ऑर्डर', 'tomorrow orders']) {
    assert.deepEqual(p(s).question, { kind: 'due', date: '2026-11-28' }, s);
  }
});
