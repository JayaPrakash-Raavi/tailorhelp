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

const n = (s) => groupNumbers(tokenize(s)).join(' ');
const pay = (s, name, amount, method) => {
  const d = p(s);
  assert.equal(d.intent, 'payment', s);
  if (name !== undefined) assert.equal(d.customer?.name, name, s);
  assert.equal(d.amount, amount, s);
  if (method) assert.equal(d.method, method, s);
};

test('romanised number words', () => {
  assert.equal(n('aidu vandalu'), '500');
  assert.equal(n('moodu vandalu'), '300');
  assert.equal(n('do hazaar'), '2000');
  assert.equal(n('munnooru'), '300');
  assert.equal(n('chauntees'), '34');
  assert.deepEqual(itemKeys(p('Lakshmi ki do blouse Friday tak')), { blouse: 2 });
  assert.deepEqual(itemKeys(p('Anjali ku moonu churidar Monday')), { churidar: 3 });
  pay('Fatima garu aidu vandalu kattaru', 'Fatima Begum', 500);
  // Number words that do not belong together stay apart.
  assert.equal(n('do teen'), '2 3');
});

test('halves and Indian amount idioms', () => {
  assert.equal(n('saade teen sau'), '350');
  assert.equal(n('साढ़े चौंतीस'), '34.5');
  assert.equal(n('dedh hazaar'), '1500');
  assert.equal(n('डेढ़ हज़ार'), '1500');
  assert.equal(n('ढाई सौ'), '250');
  assert.equal(n('sawa sau'), '125');
  assert.equal(n('paune do sau'), '175');
  assert.equal(n('ముప్పై నాలుగున్నర'), '34.5');
  assert.equal(n('రెండున్నర వేలు'), '2500');
  assert.equal(n('முப்பத்தி நான்கரை'), '34.5');
  assert.equal(n('thirty four and a half'), '34.5');
  assert.equal(n('thirty four point five'), '34.5');
  assert.equal(n('two fifty'), '250');
  assert.equal(n('one twenty five'), '125');
  assert.equal(n('one hundred and fifty'), '150');
  assert.equal(n('saade'), 'saade'); // with no number after it, the word stays
  pay('Fatima paid two fifty', 'Fatima Begum', 250);
  pay('अंजलि ने ढाई सौ दिए', 'Anjali Verma', 250);
  pay('Kavya ne saade teen sau diye', 'Kavya Rao', 350);
});

test('Tamil number forms that join the next number', () => {
  assert.equal(n('ஐநூறு'), '500');
  assert.equal(n('இருநூற்று ஐம்பது'), '250');
  assert.equal(n('ஆயிரத்து ஐநூறு'), '1500');
  assert.equal(n('முப்பத்தி நான்கு'), '34');
  assert.equal(n('ரெண்டாயிரம் ஐநூறு'), '2500');
  pay('பாத்திமா ஆயிரத்து ஐநூறு ஜிபே', 'Fatima Begum', 1500, 'upi');
});

test('digits with hundred, thousand and lakh words, and comma grouping', () => {
  assert.equal(n('5 thousand'), '5000');
  assert.equal(n('5 हजार'), '5000');
  assert.equal(n('2 వేలు'), '2000');
  assert.equal(n('2 hundred'), '200');
  assert.equal(n('do lakh'), '200000');
  assert.equal(n('1 लाख'), '100000');
  assert.equal(n('ஒரு லட்சம்'), '100000');
  assert.equal(n('1,50,000'), '150000');
  assert.equal(n('1,500,000'), '1500000');
  assert.equal(n('12,500'), '12500');
  assert.equal(n('34,30'), '34 30'); // not a thousands separator
  pay('Fatima paid 1,50,000', 'Fatima Begum', 150000);
  pay('ఫాతిమా 2 వేలు కట్టారు', 'Fatima Begum', 2000);
});

test('a stage change with more than one item is still a stage change', () => {
  for (const s of ["Lakshmi's two blouses are ready", 'లక్ష్మి రెండు బ్లౌజులు రెడీ', 'लक्ष्मी के दो ब्लाउज तैयार हैं']) {
    const d = p(s);
    assert.equal(d.intent, 'status', s); assert.equal(d.status, 'ready', s); assert.equal(d.customer?.name, 'Lakshmi Devi', s);
  }
  // With a date it is still a new order.
  assert.equal(p('Lakshmi two blouses ready Friday').intent, 'new_order');
});

test('romanised and spoken stage words', () => {
  const cases = [['Kavya ka kurta taiyar hai', 'ready'], ['Kavya ki kurti ki silai shuru', 'stitching'],
    ['order number 7 deliver ho gaya', 'delivered'], ['మీనా గారి బ్లౌజ్ కుడుతున్నాం', 'stitching'],
    ['Lakshmi blouse le gayi', 'delivered'], ['Meena ko blouse de diya', 'delivered']];
  for (const [s, status] of cases) {
    const d = p(s);
    assert.equal(d.intent, 'status', s); assert.equal(d.status, status, s);
  }
  // "de diya" about money is still a payment.
  assert.equal(p('मीना ने पूरा पैसा दे दिया').intent, 'payment');
});

test('"collected" with money is a payment, with a garment a delivery', () => {
  pay('Collected 500 from Meena', 'Meena Iyer', 500);
  const d = p('Meena collected her blouse');
  assert.equal(d.intent, 'status'); assert.equal(d.status, 'delivered');
  assert.equal(p('What is ready to collect?').question.kind, 'ready');
});

test('a small number before an unknown word is not money', () => {
  for (const s of ['Meena 2 bluzes', 'Fatima 34', 'Lakshmi 3 din']) assert.notEqual(p(s).intent, 'payment', s);
  pay('Fatima ne 20 rupaye diye', 'Fatima Begum', 20);
  pay('Fatima 500', 'Fatima Begum', 500);
});

test('Hindi plural and oblique item words', () => {
  let d = p('लक्ष्मी के दो ब्लाउजों की सिलाई शुक्रवार तक');
  assert.equal(d.intent, 'new_order'); assert.deepEqual(itemKeys(d), { blouse: 2 }); assert.equal(d.dueDate, '2026-12-04');
  d = p('मीना के दो कुर्ते कल तक');
  assert.equal(d.intent, 'new_order'); assert.deepEqual(itemKeys(d), { kurti: 2 });
  d = p('மீனாவுக்கு ரெண்டு ப்ளவுஸ் சனிக்கிழமை');
  assert.equal(d.intent, 'new_order'); assert.deepEqual(itemKeys(d), { blouse: 2 });
});

test('questions without a question mark', () => {
  for (const [s, name] of [['Meena balance', 'Meena Iyer'], ['Lakshmi ka baaki', 'Lakshmi Devi'], ['Kavya entha baaki undi', 'Kavya Rao'],
    ['Kavya evvalavu baaki', 'Kavya Rao']]) {
    const d = p(s);
    assert.equal(d.intent, 'question', s); assert.equal(d.question.kind, 'owe', s); assert.equal(d.customer?.name, name, s);
  }
  let d = p("is Fatima's order ready");
  assert.equal(d.intent, 'question'); assert.equal(d.question.kind, 'ready'); assert.equal(d.customer?.name, 'Fatima Begum');
  assert.equal(p('Lakshmi ka blouse kab ready hoga').intent, 'question');
  // Paying the balance is not a question.
  assert.equal(p('Meena paid the full balance').intent, 'payment');
  d = p('Meena balance 200 paid');
  assert.equal(d.intent, 'payment'); assert.equal(d.amount, 200);
});

test('romanised Telugu and Tamil question and day words', () => {
  assert.deepEqual(p('repu enni orders ivvali').question, { kind: 'due', date: '2026-11-28' });
  assert.deepEqual(p('naalaikku evlo orders').question, { kind: 'due', date: '2026-11-28' });
  assert.equal(p('ivala collection entha').question.kind, 'today');
  assert.equal(p('Priya Reddy ki churidar ellundi ki').dueDate, '2026-11-29');
  assert.equal(p('Lakshmi ka lehenga parso tak').dueDate, '2026-11-29');
});

test('month names and counted days', () => {
  const d = (s) => findDate(groupNumbers(tokenize(s)), today);
  assert.equal(d('delivery on Dec 3'), '2026-12-03');
  assert.equal(d('5th December'), '2026-12-05');
  assert.equal(d('December 10th'), '2026-12-10');
  assert.equal(d('पांच दिसंबर तक'), '2026-12-05');
  assert.equal(d('డిసెంబర్ ఐదు కి'), '2026-12-05');
  assert.equal(d('டிசம்பர் 5'), '2026-12-05');
  assert.equal(d('on 5 march'), '2027-03-05'); // already past this year
  assert.equal(d('30 feb'), null);
  assert.equal(d('teen din baad'), '2026-11-30');
  assert.equal(d('in 3 days'), '2026-11-30');
  assert.equal(d('3 రోజుల్లో'), '2026-11-30');
  assert.equal(d('3 din'), null); // a bare count of days is not a date
});

test('one measurement changed on its own', () => {
  for (const s of ['Meena blouse length 15', 'मीना के ब्लाउज की लंबाई पंद्रह कर दो', 'మీనా బ్లౌజ్ పొడవు 15', 'மீனா ரவிக்கை நீளம் 15']) {
    const d = p(s);
    assert.equal(d.intent, 'measurement', s); assert.deepEqual(d.values, { length: 15 }, s); assert.equal(d.garment, 'blouse', s);
  }
  assert.deepEqual(p('प्रिया शर्मा की कमर अट्ठाईस और हिप छत्तीस कुर्ती').values, { waist: 28, hip: 36 });
  // A field word with money is not a measurement.
  assert.notEqual(p('Lakshmi blouse sleeve 11 paid 300').intent, 'measurement');
});

test('new customer names skip fillers, case endings and the phone number', () => {
  const nc = (s) => p(s).newCustomer;
  assert.equal(nc('new customer Sunita blouse Friday')?.name, 'Sunita');
  assert.equal(nc('Mrs Sunita two blouses Monday')?.name, 'Sunita');
  assert.equal(nc('umm matlab Sunita ka blouse kal')?.name, 'Sunita');
  assert.equal(nc('అంటే సునీత గారికి చీర ఫాల్ పీకో సోమవారం')?.name, 'సునీత');
  assert.equal(nc('రమ్యకి రెండు బ్లౌజులు')?.name, 'రమ్య');
  assert.equal(nc('சுனிதாவுக்கு சேலை ஃபால் பிக்கோ திங்கள்கிழமை')?.name, 'சுனிதா');
  assert.equal(nc('రజని కుర్తీ సోమవారం')?.name, 'రజని'); // a name ending in ని keeps it
  assert.deepEqual(nc('Sunita 9876512345 blouse Friday'), { name: 'Sunita', phone: '9876512345' });
  assert.equal(nc('I blouse Friday'), undefined);
});

test('"paid 500 advance" with no items is a payment', () => {
  pay('Kavya paid 500 advance', 'Kavya Rao', 500);
  pay('Fatima ne advance 500 diya', 'Fatima Begum', 500);
  // With items it stays the advance of a new order.
  const d = p('Lakshmi blouse advance ₹350');
  assert.equal(d.intent, 'new_order'); assert.equal(d.advance, 350);
});

test('more ways to say UPI', () => {
  for (const s of ['Meena paid 500 g pay', 'Fatima Begum paid 1500 phone pay', 'Kavya paid 500 google pe', 'मीना ने 500 जीपे किए',
    'ఫాతిమా 500 ఫోన్పే చేశారు', 'பாத்திமா 500 போன்பே', 'मीना ने 500 पेटीएम किए']) {
    assert.equal(p(s).method, 'upi', s);
  }
});

test('recogniser slips: "to blouses", glued names', () => {
  assert.deepEqual(itemKeys(p('Lakshmi too blouses Friday advance 300')), { blouse: 2 });
  assert.deepEqual(itemKeys(p('Lakshmi to blouses zigzag Friday')), { blouse: 2, zigzag: 1 });
  assert.deepEqual(itemKeys(p('add pico to blouse')), { pico: 1, blouse: 1 }); // "to" before a single blouse is just "to"
  pay('Fatimapaid 500 cash', 'Fatima Begum', 500, 'cash');
  pay('Lakshmidevi paid 400', 'Lakshmi Devi', 400);
  assert.deepEqual(itemKeys(p('Kavya blouse pico and false')), { blouse: 1, pico: 1, fall: 1 });
  assert.deepEqual(itemKeys(p('Lakshmi chudidar Monday')), { churidar: 1 });
});

test('payment wording wins over an item named without a count', () => {
  pay('Meena gave one fifty for the pico', 'Meena Iyer', 150);
  pay('Meena ne blouse ke 300 diye', 'Meena Iyer', 300);
  // With a count, money paid is the new order's advance.
  const d = p('Meena paid 500 for 2 blouses');
  assert.equal(d.intent, 'new_order'); assert.deepEqual(itemKeys(d), { blouse: 2 }); assert.equal(d.advance, 500);
});

test('quantity after the item, and up to 100 right before it', () => {
  assert.deepEqual(itemKeys(p('Lakshmi blouse do, Friday')), { blouse: 2 });
  assert.deepEqual(itemKeys(p('Lakshmi kurta 3 Friday')), { kurti: 3 });
  assert.deepEqual(itemKeys(p('Lakshmi 30 blouses Friday')), { blouse: 30 });
  // A big number one word away is not a count.
  assert.deepEqual(itemKeys(p('Lakshmi 3 blouses 350 each Friday advance 500')), { blouse: 3 });
});

test('the right first name with another surname is checked', () => {
  let d = p('Lakshmi Narayan blouse Friday');
  assert.equal(d.heardName, 'Lakshmi Narayan');
  d = p('Meena Iyer paid 200');
  assert.equal(d.heardName, undefined); assert.equal(d.customer?.name, 'Meena Iyer');
  assert.equal(p('Lakshmi Devi paid 200').heardName, undefined);
  assert.equal(p('Meena ko blouse de diya').heardName, undefined); // a lowercase word after the name is not a surname
});

test('counts after the items are read the same way for every item', () => {
  assert.deepEqual(itemKeys(p('Meena blouse do kurta teen kal')), { blouse: 2, kurti: 3 });
  assert.deepEqual(itemKeys(p('Lakshmi blouse 3 fall 2')), { blouse: 3, fall: 2 });
  assert.deepEqual(itemKeys(p('Kavya blouse 2, kurti 3')), { blouse: 2, kurti: 3 });
  assert.deepEqual(itemKeys(p('లక్ష్మి బ్లౌజ్ 2 కుర్తీ 3 శుక్రవారం')), { blouse: 2, kurti: 3 });
  // Counts before the items, and an item left without a count after it, keep the usual reading.
  assert.deepEqual(itemKeys(p('Kavya 2 blouse 3 kurti Friday')), { blouse: 2, kurti: 3 });
  assert.deepEqual(itemKeys(p('Lakshmi blouse, 2 kurti')), { blouse: 1, kurti: 2 });
});

test('a correction replaces the number said before it', () => {
  pay('Fatima paid 1200 no wait 1000', 'Fatima Begum', 1000);
  pay('फातिमा ने 1200 नहीं नहीं 1000 दिए', 'Fatima Begum', 1000);
  pay('ఫాతిమా 1200 కాదు కాదు 1000 కట్టారు', 'Fatima Begum', 1000);
  pay('பாத்திமா 1200 இல்ல இல்ல 1000 கொடுத்தாங்க', 'Fatima Begum', 1000);
  pay('Meena ne 500 nahi diye, 200 diye', 'Meena Iyer', 200);
  assert.equal(p('Lakshmi blouse Friday advance 500 sorry 600').advance, 600);
  assert.deepEqual(p('Meena chest 34 sorry chest 36 waist 30').values, { chest: 36, waist: 30 });
  assert.deepEqual(itemKeys(p('Lakshmi 2 blouses I mean 3 blouses Friday')), { blouse: 3 });
  assert.equal(p('Lakshmi blouse 15 tarikh nahi 16 tarikh').dueDate, '2026-12-16');
});

test('a measurement number belongs only to the field just before it', () => {
  assert.deepEqual(p('Meena chest blah 34 waist 30').values, { waist: 30 });
  assert.deepEqual(p('Meena chest 34 inch waist 30').values, { chest: 34, waist: 30 });
  assert.deepEqual(p('மீனா கை நீளம் 15 மார்பு 34').values, { sleeve: 15, chest: 34 }); // not length
  assert.deepEqual(p('మీనా చేతి 15 ఛాతీ 34').values, { sleeve: 15, chest: 34 });
  assert.deepEqual(p('Meena aasteen 15 chhati 34').values, { sleeve: 15, chest: 34 });
  assert.deepEqual(p('Meena kamar 30 lambai 40 kandha 14 gala 7').values, { waist: 30, length: 40, shoulder: 14, neck: 7 });
  assert.deepEqual(p('Meena baju 15 chati 34').values, { sleeve: 15, chest: 34 });
  // "naap" says it is a measurement, even with one field and no customer check
  for (const s of ['Meena naap chest 34', 'मीना का नाप कमर 30', 'మీనా కొలత నడుము 30', 'மீனா அளவு இடுப்பு 30']) assert.equal(p(s).intent, 'measurement', s);
});

test('romanised Tamil tens before another number', () => {
  assert.equal(n('muppathi aaru'), '36');
  assert.equal(n('irubathi ettu'), '28');
  assert.equal(n('muppathi naalarai'), '34.5');
  assert.deepEqual(p('Meena chest muppathi aaru waist muppathu').values, { chest: 36, waist: 30 });
});

test('a known customer and a bare garment is not a new order', () => {
  for (const s of ['Fatima ka churidar naap', 'Fatima ka churidar', 'Lakshmi blouse', 'లక్ష్మి బ్లౌజ్']) assert.equal(p(s).intent, 'unknown', s);
  // A count, a date or an add-on makes it an order; an unknown name makes it a new customer's order.
  assert.equal(p('Lakshmi blouse Friday').intent, 'new_order');
  assert.equal(p('Lakshmi 2 blouse').intent, 'new_order');
  assert.equal(p('Lakshmi blouse pico').intent, 'new_order');
  assert.equal(p('Sunita blouse').intent, 'new_order');
});

test('more ways to say delivered and stitching', () => {
  for (const [s, status] of [['மீனா ரவிக்கை வாங்கிட்டு போயிட்டாங்க', 'delivered'], ['மீனா ரவிக்கை எடுத்துட்டு போனாங்க', 'delivered'],
    ['Meena blouse delivery aachu', 'delivered'], ['Meena blouse delivery ayipoyindi', 'delivered'],
    ['மீனா ரவிக்கை தைச்சு வச்சிருக்கோம்', 'stitching'], ['மீனா ரவிக்கை தைக்கிறோம்', 'stitching']]) {
    const d = p(s);
    assert.equal(d.intent, 'status', s); assert.equal(d.status, status, s);
  }
  // "has to be stitched" places an order
  assert.equal(p('மீனாவுக்கு ரெண்டு ரவிக்கை தைக்கணும்').intent, 'new_order');
});

test('saying what someone owes is a question, not a payment', () => {
  for (const s of ['Meena owes 500', 'मीना का 500 बाकी है', 'మీనా 500 బాకీ ఉంది', 'Meena still has to pay', 'Lakshmi inka kattali',
    'மீனா இன்னும் கட்டணும்']) {
    const d = p(s);
    assert.equal(d.intent, 'question', s); assert.equal(d.question.kind, 'owe', s); assert.ok(d.customer, s);
  }
});

test('smaller additions', () => {
  // Telugu plural -lu on romanised items
  assert.deepEqual(itemKeys(p('Lakshmi ki rendu blouselu Friday')), { blouse: 2 });
  assert.deepEqual(itemKeys(p('Meena moodu kurtilu repu')), { kurti: 3 });
  // A phone number said in parts
  assert.equal(p('Rekha 98765 12345 blouse Friday').newCustomer?.phone, '9876512345');
  assert.equal(p('Rekha 987 651 2345 blouse Friday').newCustomer?.phone, '9876512345');
  // The day's money
  for (const s of ['aaj paisa aaya', 'ivala entha vachindi', 'innaikku evlo vandhuchu', 'आज पैसा आया']) assert.equal(p(s).question?.kind, 'today', s);
  // Paying "the balance" is paying all of it
  for (const s of ['Meena paid the balance', 'మీనా బాకీ కట్టేశారు', 'Meena ne baaki de diya']) {
    const d = p(s);
    assert.equal(d.intent, 'payment', s); assert.equal(d.fullBalance, true, s);
  }
  // "pending" with a day and no name asks what is due
  assert.deepEqual(p('pending on Friday').question, { kind: 'due', date: '2026-12-04' });
  assert.deepEqual(p('kal ke pending').question, { kind: 'due', date: '2026-11-28' });
  assert.equal(p('Meena pending').question.kind, 'owe');
});
