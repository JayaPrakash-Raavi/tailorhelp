// What each kind of shop notes on an order besides the items: picked out of what was said, in five
// languages, before the Counter's rules read the rest. And a lock code is never passed on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readDetails, withoutSecrets, detailKeys, detailKind, isSecret, publicDetails, detailsForTools, secretDetails, detailNames, rowsFrom, mergeDetails, detailsLine, saysMore } from '../server/details.js';
import { BUSINESSES } from '../server/businesses.js';

const servicesOf = (key) => BUSINESSES.find((b) => b.key === key).catalog.map(([k, kind, price, name_en, , , , keywords], i) => ({ id: i + 1, key: k, kind, price, name_en, keywords }));
const rowsText = (rows) => rows.map((r) => (r.isNote ? `[${r.label}]` : `${r.label} = ${r.value}`)).join(' | ') || '-';
const read = (business, lang, text) => { const { rows, rest } = readDetails(text, business, servicesOf(business), lang); return [rowsText(rows), rest]; };

test('every kind of shop has its own short list, and only that list', () => {
  const KEPT = { mechanic: 'vehicle model km problem urgent', petrol: 'vehicle fill', mobile: 'device problem lock urgent', electrician: 'address work time urgent', carpenter: 'address work time',
    laundry: 'clothes urgent', tiffin: 'parcel table', pharmacy: 'doctor', stationery: 'sides colour paper', kirana: 'delivery address', vegetables: 'delivery address',
    flowers: 'delivery address', dairy: 'delivery address', tailor: '', salon: 'time' };
  assert.equal(BUSINESSES.length, Object.keys(KEPT).length);
  for (const b of BUSINESSES) {
    assert.equal(detailKeys(b).join(' '), KEPT[b.key], b.key);
    assert.equal(detailKeys(b.key).join(' '), KEPT[b.key], `${b.key} by its key`);
    // the card's boxes carry a name in all five languages, and no reading rules
    for (const d of publicDetails(b.key)) {
      assert.ok(['text', 'flag', 'choice'].includes(d.kind) && ['en', 'te', 'hi', 'ta', 'kn'].every((l) => d.label[l]), `${b.key}/${d.key}`);
      assert.ok(!('cues' in d) && !('read' in d), `${b.key}/${d.key} gives away no rules`);
      if (d.kind === 'choice') assert.ok(d.options.length >= 2 && d.options.every((o) => o.key && o.label.kn && !('cues' in o)), `${b.key}/${d.key} options`);
    }
  }
  assert.deepEqual(['vehicle', 'fill', 'sides', 'lock', 'nope'].map((k) => [detailKind(k), isSecret(k)]), [['text', false], ['flag', false], ['choice', false], ['text', true], ['', false]]);
});

test('a mechanic: the number plate, the bike, the reading and what is wrong, in any order and language', () => {
  const SAID = [
    ['en', 'Ravi general service, bike number AP 09 AB 1234', 'Vehicle number = AP 09 AB 1234', 'Ravi general service,'],
    ['en', 'Ravi general service ts08ef4321 problem engine noise and smoke. ready tomorrow', 'Vehicle number = TS 08 EF 4321 | Problem = engine noise and smoke', 'Ravi general service ready tomorrow'],
    ['en', 'Ravi 22 BH 1234 AA general service', 'Vehicle number = 22 BH 1234 AA', 'Ravi general service'],
    ['en', 'Ravi puncture bike number 4321 urgent', 'Vehicle number = 4321 | [Urgent]', 'Ravi puncture'],
    ['en', 'Suresh Honda Activa 6G oil change, 12500 km, starting problem, advance 200', 'Vehicle = Honda Activa 6G | Km reading = 12500 km | Problem = starting problem', 'Suresh oil change, advance 200'],
    // "150" belongs to the bike, "2" to the punctures
    ['en', 'Ravi Pulsar 150 2 puncture', 'Vehicle = Pulsar 150', 'Ravi 2 puncture'],
    ['en', 'Ravi Splendor Plus brake work complaint is rear brake weak advance 100', 'Vehicle = Splendor Plus | Problem = rear brake weak', 'Ravi brake work advance 100'],
    ['te', 'రవి బైక్ TS 08 EF 4321 కి puncture', 'బండి నంబర్ = TS 08 EF 4321', 'రవి కి puncture'],
    ['hi', 'रवि की गाड़ी का नंबर MH 12 DE 1433 जनरल सर्विस, समस्या ब्रेक नहीं लग रहा', 'गाड़ी नंबर = MH 12 DE 1433 | समस्या = ब्रेक नहीं लग रहा', 'रवि की जनरल सर्विस,'],
    ['ta', 'ரவி பைக் நம்பர் TN 09 BC 1234 பஞ்சர்', 'வண்டி எண் = TN 09 BC 1234', 'ரவி பஞ்சர்'],
    ['kn', 'ರವಿ ಗಾಡಿ ನಂಬರ್ KA 01 AB 1234 ಜನರಲ್ ಸರ್ವಿಸ್', 'ಗಾಡಿ ನಂಬರ್ = KA 01 AB 1234', 'ರವಿ ಜನರಲ್ ಸರ್ವಿಸ್'],
    // nothing to note: the sentence is left exactly as it was
    ['en', 'Ravi water wash', '-', 'Ravi water wash'],
    ['en', 'how much does Ravi owe', '-', 'how much does Ravi owe'],
  ];
  for (const [lang, text, rows, rest] of SAID) assert.deepEqual(read('mechanic', lang, text), [rows, rest], text);
});

test('the other shops: full tank, parcel and table, clothes, doctor, sides and paper, home delivery and address', () => {
  const SAID = [
    ['petrol', 'en', 'full tank petrol', '[Full tank]', 'petrol'],
    ['petrol', 'en', 'petrol 500 AP 09 AB 1234', 'Vehicle number = AP 09 AB 1234', 'petrol 500'],
    ['petrol', 'en', 'Ravi diesel 2000 on credit lorry number AP 16 TY 4455', 'Vehicle number = AP 16 TY 4455', 'Ravi diesel 2000 on credit'],
    ['petrol', 'hi', 'फुल टैंक डीज़ल गाड़ी नंबर UP 32 AB 1234', 'गाड़ी नंबर = UP 32 AB 1234 | [फुल टैंक]', 'डीज़ल'],
    ['petrol', 'te', 'ఫుల్ ట్యాంక్ పెట్రోల్', '[ఫుల్ ట్యాంక్]', 'పెట్రోల్'],
    ['electrician', 'en', 'Ravi fan repair address 12-3 Gandhi Nagar, Guntur. advance 200', 'Address = 12-3 Gandhi Nagar Guntur', 'Ravi fan repair advance 200'],
    ['electrician', 'en', 'Ravi wiring work urgent address 4th cross Indiranagar tomorrow', 'Address = 4th cross Indiranagar | [Urgent]', 'Ravi wiring work tomorrow'],
    ['electrician', 'hi', 'रवि पंखा रिपेयर पता गांधी नगर गली 4', 'पता = गांधी नगर गली 4', 'रवि पंखा रिपेयर'],
    ['tiffin', 'en', '2 plate idli 1 dosa parcel', '[Parcel]', '2 plate idli 1 dosa'],
    ['tiffin', 'te', 'రెండు ఇడ్లీ పార్సిల్', '[పార్సిల్]', 'రెండు ఇడ్లీ'],
    ['tiffin', 'hi', 'दो डोसा पार्सल', '[पार्सल]', 'दो डोसा'],
    ['tiffin', 'en', 'table 12 parcel 2 idli', '[Parcel] | Table = 12', '2 idli'],
    ['laundry', 'en', 'Ravi 5 shirts 2 pants ironing', 'Clothes = 5 shirts, 2 pants', 'Ravi 7 ironing'],
    ['laundry', 'en', 'Ravi 5 shirts ironing and 2 sarees dry cleaning urgent', '[Urgent] | Clothes = 5 shirts, 2 sarees', 'Ravi 5 ironing and 2 dry cleaning'],
    ['laundry', 'en', 'Ravi ironing 3 shirts and 4 pants', 'Clothes = 3 shirts, 4 pants', 'Ravi ironing 7'],
    ['laundry', 'te', 'రవి 5 షర్ట్లు 2 ప్యాంట్లు ఇస్త్రీ', 'బట్టలు = 5 షర్ట్లు, 2 ప్యాంట్లు', 'రవి 7 ఇస్త్రీ'],
    ['laundry', 'en', 'Ravi 2 blanket wash', '-', 'Ravi 2 blanket wash'],
    ['pharmacy', 'en', 'Ravi 2 paracetamol doctor Rao', 'Doctor = Rao', 'Ravi 2 paracetamol'],
    ['pharmacy', 'en', 'paracetamol and cough syrup Dr. Suresh Kumar', 'Doctor = Suresh Kumar', 'paracetamol and cough syrup'],
    ['pharmacy', 'hi', 'डॉक्टर शर्मा पैरासिटामोल', 'डॉक्टर = शर्मा', 'पैरासिटामोल'],
    ['stationery', 'en', 'xerox 20 pages 3 copies both sides', '[Both sides]', 'xerox 20 pages 3 copies'],
    ['stationery', 'en', 'colour print 5 pages A3', '[Colour] | [A3]', 'print 5 pages'],
    ['stationery', 'en', '10 pages print black and white single side', '[One side] | [Black & white]', '10 pages print'],
    ['stationery', 'te', 'జిరాక్స్ 10 పేజీలు రెండు వైపులా', '[రెండు వైపులా]', 'జిరాక్స్ 10 పేజీలు'],
    ['kirana', 'en', 'Ravi 2 kg rice 1 soap home delivery address 4th cross Indiranagar', '[Home delivery] | Address = 4th cross Indiranagar', 'Ravi 2 kg rice 1 soap'],
    ['kirana', 'en', 'Ravi home delivery address Gandhi Nagar 2 kg rice 1 soap', '[Home delivery] | Address = Gandhi Nagar', 'Ravi 2 kg rice 1 soap'],
    ['kirana', 'hi', 'रवि 1 किलो चीनी होम डिलीवरी', '[होम डिलीवरी]', 'रवि 1 किलो चीनी'],
    ['kirana', 'en', 'half kg sugar', '-', 'half kg sugar'],
    // a tailor's shop keeps none of these: nothing is taken out of the sentence
    ['tailor', 'en', 'Lakshmi 2 blouse AP 09 AB 1234 parcel urgent', '-', 'Lakshmi 2 blouse AP 09 AB 1234 parcel urgent'],
  ];
  for (const [business, lang, text, rows, rest] of SAID) assert.deepEqual(read(business, lang, text), [rows, rest], `${business}: ${text}`);
});

test('a table is heard as its number however the number is said', () => {
  const SAID = [['en', 'table 4 two dosa one coffee', 'Table = 4', 'two dosa one coffee'], ['en', 'table four two dosa one coffee', 'Table = 4', 'two dosa one coffee'],
    ['en', 'two dosa for table number 7', 'Table = 7', 'two dosa for'], ['te', 'టేబుల్ నాలుగుకి రెండు దోశ', 'టేబుల్ = 4', 'రెండు దోశ'], ['hi', 'टेबल चार पर दो डोसा', 'टेबल = 4', 'पर दो डोसा'],
    ['ta', 'டேபிள் நாலுக்கு ரெண்டு தோசை', 'டேபிள் = 4', 'ரெண்டு தோசை'], ['kn', 'ಟೇಬಲ್ ನಾಲ್ಕಕ್ಕೆ ಎರಡು ದೋಸೆ', 'ಟೇಬಲ್ = 4', 'ಎರಡು ದೋಸೆ'], ['en', 'two dosa', '-', 'two dosa']];
  for (const [lang, text, rows, rest] of SAID) assert.deepEqual(read('tiffin', lang, text), [rows, rest], text);
});

test('a phone repairer: the model and the fault are noted; a lock code goes on the card and nowhere else', () => {
  const SAID = [
    ['en', 'Ravi Redmi Note 10 screen replacement advance 500', 'Phone model = Redmi Note 10', 'Ravi screen replacement advance 500'],
    ['en', 'Ravi iPhone 13 screen replacement', 'Phone model = iPhone 13', 'Ravi screen replacement'],
    ['en', 'Ravi Redmi Note 10 2 tempered glass', 'Phone model = Redmi Note 10', 'Ravi 2 tempered glass'],
    ['en', 'Ravi Samsung A52 charging problem password 1234', 'Phone model = Samsung A52 | Lock code = 1234', 'Ravi charging'],
    ['en', 'Ravi vivo Y21 battery replacement, problem phone heating, pattern L shape', 'Phone model = vivo Y21 | Problem = phone heating | Lock code = L shape', 'Ravi battery replacement,'],
    ['te', 'రవి సామ్‌సంగ్ ఫోన్ స్క్రీన్ మార్పు', 'ఫోన్ మోడల్ = సామ్‌సంగ్', 'రవి స్క్రీన్ మార్పు'],
    ['en', 'Ravi back cover and tempered glass', '-', 'Ravi back cover and tempered glass'],
  ];
  for (const [lang, text, rows, rest] of SAID) assert.deepEqual(read('mobile', lang, text), [rows, rest], text);

  // What the assistant's model is given: the same sentence with the code cut out
  const services = servicesOf('mobile');
  const HIDDEN = [
    ['en', 'Ravi gave his Redmi Note 10 for a screen replacement, the lock code is 4826, advance 500', 'Ravi gave his Redmi Note 10 for a screen replacement, the lock code is [hidden] advance 500'],
    ['en', 'Ravi Samsung A52 charging problem password 1234', 'Ravi Samsung A52 charging problem password [hidden]'],
    ['en', 'Ravi vivo Y21 battery replacement, problem phone heating, pattern L shape', 'Ravi vivo Y21 battery replacement, problem phone heating, pattern [hidden]'],
    ['hi', 'रवि रेडमी स्क्रीन बदलना है पासवर्ड 4826', 'रवि रेडमी स्क्रीन बदलना है पासवर्ड [hidden]'],
    ['te', 'రవి ఫోన్ స్క్రీన్ మార్పు పాస్వర్డ్ 1234', 'రవి ఫోన్ స్క్రీన్ మార్పు పాస్వర్డ్ [hidden]'],
    ['en', 'Ravi back cover', 'Ravi back cover'],
  ];
  for (const [lang, text, want] of HIDDEN) {
    const out = withoutSecrets(text, 'mobile', services, lang);
    assert.equal(out, want, text);
    assert.ok(!/4826|1234|L shape/.test(out), `no code left in "${out}"`);
  }
  // a shop that keeps no lock code hides nothing
  assert.equal(withoutSecrets('Lakshmi 2 blouse password 1234', 'tailor', servicesOf('tailor'), 'en'), 'Lakshmi 2 blouse password 1234');
  // the assistant's tools are never told a lock code exists as something to give, and the order's line for the voice leaves it out
  assert.deepEqual(Object.keys(detailsForTools('mobile')), ['device', 'problem', 'urgent']);
  assert.deepEqual(secretDetails('mobile'), ['Lock code']);
  assert.deepEqual(detailNames('mobile'), [['device', 'Phone model'], ['problem', 'Problem'], ['urgent', 'Urgent']]);
  assert.equal(detailsLine(rowsFrom({ device: 'Redmi Note 10', lock: '4826', urgent: true }, 'mobile', 'en')), 'Phone model Redmi Note 10; Urgent');
  assert.equal(rowsText(rowsFrom({ device: 'Redmi', lock: '1234' }, 'mobile', 'en', { secrets: false })), 'Phone model = Redmi');
});

test("rows from plain values (the assistant's way in), and how new rows join the ones on a card", () => {
  const rows = rowsFrom({ vehicle: 'ap09ab1234', model: 'Honda Activa', urgent: true, km: '', problem: null, parcel: true }, 'mechanic', 'en');
  // the plate is written the standard way; empty ones are left out; "parcel" is not a mechanic's
  assert.equal(rowsText(rows), 'Vehicle number = AP 09 AB 1234 | Vehicle = Honda Activa | [Urgent]');
  assert.deepEqual(rows.map((r) => r.key), ['vehicle', 'model', 'urgent']);
  // a choice is taken by its key or by its name, and written in the language shown
  assert.equal(rowsText(rowsFrom({ sides: 'both', colour: 'Colour', paper: 'A3' }, 'stationery', 'te')), '[రెండు వైపులా] | [కలర్] | [A3]');
  assert.equal(rowsText(rowsFrom({ sides: 'sideways' }, 'stationery', 'en')), '-', 'a choice that is not one of the choices is left out');
  // tools are told what may be given: a tick is a boolean, a choice one of its keys
  const tools = detailsForTools('stationery');
  assert.deepEqual([tools.sides.enum, tools.colour.enum, tools.paper.enum], [['both', 'one'], ['colour', 'bw'], ['a4', 'a3', 'legal']]);
  assert.deepEqual([detailsForTools('petrol').fill.type, detailsForTools('petrol').vehicle.type, Object.keys(detailsForTools('tailor'))], ['boolean', 'string', []]);
  // New rows replace those with the same key; measurements already on the sheet stay, after the details
  const merged = mergeDetails([{ category: 'Blouse', label: 'Chest', value: '34', unit: 'in' }, ...rows], rowsFrom({ vehicle: 'KA 01 AB 9999', problem: 'brake' }, 'mechanic', 'en'));
  assert.equal(rowsText(merged), 'Vehicle number = KA 01 AB 9999 | Vehicle = Honda Activa | Problem = brake | [Urgent] | Chest = 34');
  assert.deepEqual([saysMore('Ravi puncture'), saysMore(''), saysMore(' , ')], [true, false, false]);
});

// "Priya Sharma ka kal shaam 5 baje appointment, threading aur waxing" was read as five threadings. A time of day is a
// time: kept on the card (a salon's appointment, an electrician's or carpenter's visit), never a count or money.
test('a time of day is the time on the card, never a count or money', () => {
  const salon = (lang, text) => read('salon', lang, text);
  assert.deepEqual(salon('hi', 'Priya Sharma ka kal shaam 5 baje appointment, threading aur waxing'), ['समय = 5 pm', 'Priya Sharma ka kal appointment, threading aur waxing']);
  assert.equal(salon('en', 'book Kavya for bridal makeup on 20th december 4 pm, 5000 advance 2000')[0], 'Time = 4 pm');
  assert.equal(salon('en', 'Meena facial at 4')[0], 'Time = 4:00');
  assert.equal(salon('en', 'Meena facial subah 10 baje')[0], 'Time = 10 am');
  assert.equal(salon('en', 'Ravi haircut 5:30 pm')[0], 'Time = 5:30 pm');
  assert.equal(salon('hi', 'प्रिया शाम 5 बजे फेशियल')[0], 'समय = 5 pm');
  assert.equal(salon('te', 'ప్రియ సాయంత్రం 5 గంటలకు ఫేషియల్')[0], 'సమయం = 5 pm');
  assert.equal(salon('ta', 'பிரியா மாலை 5 மணிக்கு ஃபேஷியல்')[0], 'நேரம் = 5 pm');
  // counts and money stay what they are
  assert.equal(salon('en', 'Ravi 2 haircut 200')[0], '-');
  assert.equal(salon('en', 'Meena facial at 400')[0], '-');
  assert.equal(read('electrician', 'en', 'Sunil fan repair kal subah 10 baje')[0].includes('Time = 10 am'), true);
});
