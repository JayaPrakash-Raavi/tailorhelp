// A yes or a no to what is waiting to be saved: heard in the words people use, in five languages, and
// only when nothing else was said. The Counter's card and the Assistant both use this one reader.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plainAnswer, stopSaid } from '../public/answers.js';
import * as parser from '../server/parser.js';
import { BUSINESSES } from '../server/businesses.js';

test('a yes, however it is worded', () => {
  const YES = ['Yes.', 'yes yes', 'Yeah', 'ok', 'Okay!', 'save', 'Save it.', 'yes, save it', 'please save', 'ok save it', 'save the order', 'save this', 'go ahead',
    'Okay, go ahead and save it.', 'yes that is correct', "that's right", 'correct', 'fine', 'sure', 'confirm', 'do it', 'alright',
    'avunu', 'haan', 'haan save karo', 'theek hai', 'sari', 'houdu', 'save maadi',
    'అవును', 'సరే', 'అవును save చేయి', 'సేవ్ చేయండి', 'సేవ్ చేసేయ్', 'ఆర్డర్ సేవ్ చేయి', 'సరే సేవ్ చేయండి', 'అవును కరెక్ట్',
    'हाँ', 'हां जी', 'हाँ, कर दो', 'ठीक है', 'सेव कर दीजिए', 'ऑर्डर सेव करो', 'ठीक है सेव करो', 'हाँ सही है', 'बिल्कुल',
    'ஆமாம்', 'சரி', 'ஆமாம், சேமி', 'சேவ் பண்ணுங்க', 'சரி சேமி', 'ஆர்டர் சேமி',
    'ಹೌದು', 'ಸರಿ', 'ಹೌದು, ಸೇವ್ ಮಾಡಿ', 'ಸರಿ ಸೇವ್ ಮಾಡಿ', 'ಆರ್ಡರ್ ಸೇವ್ ಮಾಡಿ', 'ಆಯ್ತು'];
  for (const said of YES) assert.equal(plainAnswer(said), 'yes', said);
});

test('a no, however it is worded; a no with "save" in it is still a no', () => {
  const NO = ['No.', 'no no', 'nope', 'cancel', 'cancel it', "no, don't save", 'do not save it', "don't", 'not now', 'leave it', 'never mind', 'close',
    'vaddu', 'nahi', 'vendam', 'beda',
    'వద్దు', 'కాదు', 'సేవ్ వద్దు', 'రద్దు చేయి', 'नहीं', 'मत करो', 'रहने दो', 'रद्द करो', 'வேண்டாம்', 'இல்லை', 'ரத்து', 'ಬೇಡ', 'ಸೇವ್ ಬೇಡ', 'ರದ್ದು ಮಾಡಿ'];
  for (const said of NO) assert.equal(plainAnswer(said), 'no', said);
});

test('anything more than an answer is not an answer: a correction, a question, a new sentence', () => {
  const OTHER = ['', '   ', 'yes but advance 500', 'make it 3 blouses', 'make it two', 'yes and add two more soaps', 'yes and one more', 'ok how much is it', 'no make it three',
    'no, Ramesh', 'save it for Ramesh', 'who owes me money', 'thank you', 'done', 'the order', 'Lakshmi', 'two', 'ok two kg rice',
    'Add an order for Lakshmi with two blouses and one saree fall please',
    // "do" and "make" are also how a number is changed: "make it two" in each language is never a yes
    'రెండు చేయి', 'బ్లౌజ్ రెండు చేయండి', 'दो कर दो', 'तीन कर दीजिए', 'இரண்டு பண்ணுங்க', 'ಎರಡು ಮಾಡಿ', 'అవును ఇంకో రెండు సబ్బులు', 'हाँ और दो साबुन', 'వద్దు మూడు చేయి'];
  for (const said of OTHER) assert.equal(plainAnswer(said), undefined, said);
});

test('an answer word doing other work is not an answer: "correct it", "close the bill", "the sari"', () => {
  // "correct it" asks for a change; "close the bill" may mean finish it or drop it, so neither is done
  const NOT = ['correct it', 'correct this', 'correct the order', 'please correct it', 'close the order', 'close the bill', 'close this sale', 'close order',
    // a saree handed in, and a door mat: said with "the" or "and", it is the thing, not "okay" or "don't"
    'the sari', 'and sari', 'for the sari', 'one sari', 'sari and', 'the mat', 'and a mat'];
  for (const said of NOT) assert.equal(plainAnswer(said), undefined, said);
  // ...while the same words as an answer still are one
  for (const said of ['correct', "that's correct", 'yes correct', 'correct, save it', 'sari', 'sari save', 'ok sari']) assert.equal(plainAnswer(said), 'yes', said);
  for (const said of ['close', 'close it', 'mat karo', 'ise mat karo', 'save mat karo']) assert.equal(plainAnswer(said), 'no', said);
});

// With a card open, what is said after the read-back must never become the customer's name.
test('closing words said to an open card are never taken for a new customer', () => {
  const kirana = BUSINESSES.find((b) => b.key === 'kirana');
  const services = kirana.catalog.map(([key, kind, price, name_en, name_te, name_hi, name_ta, keywords, , , name_kn], i) => ({ id: i + 1, key, kind, price, name_en, name_te, name_hi, name_ta, name_kn, keywords }));
  const ctx = { lang: 'en', customers: [{ id: 1, name: 'Lakshmi Devi', phone: '9876500001' }, { id: 2, name: 'Suresh Kumar', phone: '9876500002' }], services, tailors: [], today: '2026-12-07' };
  const card = parser.parse('Ravi 2 kg rice 1 soap', ctx);
  assert.deepEqual([card.intent, card.newCustomer.name, card.items.map((i) => `${i.qty} ${i.key}`)], ['new_order', 'Ravi', ['2 rice', '1 soap']]);
  const CLOSING = ['save the order', 'yes save it', 'please save', 'go ahead', 'thats it', "that's it", 'that is all', 'done', 'thank you', 'thanks', 'correct', 'right', 'fine', 'stop', 'wait', 'hello',
    'bill it', 'make the bill', 'finish', 'enough', 'sorry', 'next', 'one more', 'correct it', 'close the bill', 'close the order', 'the sari', 'and sari', 'the mat',
    'అంతే', 'చాలు', 'ధన్యవాదాలు', 'సేవ్ చేసేయ్', 'ఆర్డర్ సేవ్ చేయి', 'बस', 'धन्यवाद', 'सेव कर दीजिए', 'ऑर्डर सेव करो', 'போதும்', 'நன்றி', 'சேவ் பண்ணுங்க', 'ஆர்டர் சேமி',
    'ಸಾಕು', 'ಅಷ್ಟೇ', 'ಧನ್ಯವಾದ', 'ಸೇವ್ ಮಾಡಿ', 'ಆರ್ಡರ್ ಸೇವ್ ಮಾಡಿ'];
  for (const said of CLOSING) assert.equal(parser.amend(said, card, ctx), null, `"${said}" changes nothing on the card`);
  // ...while a name said by itself still corrects a new customer's name, in any script, and a saved customer is found
  for (const [said, name] of [['Ramesh', 'Ramesh'], ['no Ramesh', 'Ramesh'], ['name is Ramesh', 'Ramesh'], ['రమేష్', 'రమేష్'], ['रमेश', 'रमेश'], ['ரமேஷ்', 'ரமேஷ்'], ['ರಮೇಶ್', 'ರಮೇಶ್']]) {
    const out = parser.amend(said, card, ctx);
    assert.deepEqual([out?.changed, out?.draft.newCustomer?.name], [['customer'], name], said);
  }
  assert.equal(parser.amend('Suresh', card, ctx).draft.customer.name, 'Suresh Kumar');
  // A stray word before the items of a new sentence is not a customer either
  for (const said of ['thanks 1 kg sugar', 'sorry 2 soaps', 'next 1 kg rice', 'bill 2 kg rice', 'ok two kg rice', 'yes 2 soaps']) {
    const d = parser.parse(said, ctx);
    assert.deepEqual([d.intent, d.newCustomer ?? null, d.customer ?? null], ['new_order', null, null], said);
  }
});

test('"one more" adds to the one item on a card; a small number alone is never money paid on a counter sale', () => {
  const tiffin = BUSINESSES.find((b) => b.key === 'tiffin');
  const services = tiffin.catalog.map(([key, kind, price, name_en, name_te, name_hi, name_ta, keywords, , , name_kn], i) => ({ id: i + 1, key, kind, price, name_en, name_te, name_hi, name_ta, name_kn, keywords }));
  const ctx = { lang: 'en', customers: [], services, tailors: [], today: '2026-12-07', measures: false };
  const one = { ...parser.parse('Ravi 2 dosa', ctx), sale: true, advance: 100 };
  assert.deepEqual(parser.amend('one more', one, ctx).draft.items.map((i) => [i.key, i.qty]), [['dosa', 3]]);
  assert.deepEqual(parser.amend('3 more', one, ctx).draft.items.map((i) => [i.key, i.qty]), [['dosa', 5]]);
  assert.deepEqual(parser.amend('make it 4', one, ctx).draft.items.map((i) => [i.key, i.qty]), [['dosa', 4]]);
  assert.deepEqual(parser.amend('2 more dosa', one, ctx).draft.items.map((i) => [i.key, i.qty]), [['dosa', 4]]);
  const two = { ...parser.parse('Ravi 2 dosa 1 coffee', ctx), sale: true, advance: 115 };
  // which of the two items? Not guessed, and above all not written down as "1 rupee paid"
  assert.equal(parser.amend('one more', two, ctx), null);
  assert.equal(parser.amend('three', two, ctx), null);
  // a real amount, or a pay word, is still money paid now
  assert.equal(parser.amend('paid 100', two, ctx).draft.advance, 100);
  assert.equal(parser.amend('100', two, ctx).draft.advance, 100);
  // where work is taken in, an advance the person gave before is corrected by a number alone, as it always was
  const job = { ...parser.parse('Ravi 2 dosa 1 coffee', ctx), advance: 20 };
  assert.equal(parser.amend('30', job, ctx).draft.advance, 30);
});


test('"stop" to the Assistant: in every language, however it is worded or misspelt, and only when nothing else was said', () => {
  const STOP = ['stop', 'Stop.', 'okay stop', 'stop it please', 'please stop now', 'stop listening', 'stop the conversation', 'that is all', "That's all, thanks", 'bye', 'enough', 'stopped',
    'aapu', 'aapesi', 'inka aapesi', 'conversation ni aapesi', 'chaalu', 'inka chalu', 'bas', 'bas karo', 'ruko', 'ruk jao', 'band karo', 'niruthu', 'niruthunga', 'podhum', 'nillisu', 'saaku', 'thamo', 'thamba', 'mathi', 'bund karo'.replace('bund', 'bandh'),
    'ఆపు', 'ఆపేయ్', 'ఆపేసి', 'ఇంక ఆపేసి', 'ఇంకా ఆపేసెయ్', 'ఆపండి', 'ఇక చాలు', 'చాలు', 'conversation ఆపు', 'ఆ పీసీ', 'ఆ పేసి', 'ఆపే సి',
    'बस', 'बस करो', 'रुको', 'रुक जाओ', 'बंद करो', 'अब बंद करो', 'ठीक है बस', 'चुप',
    'நிறுத்து', 'நிறுத்துங்க', 'நிறுத்துங்கள்', 'போதும்', 'சரி போதும்',
    'ನಿಲ್ಲಿಸು', 'ನಿಲ್ಲಿಸಿ', 'ಸಾಕು', 'ಸರಿ ಸಾಕು',
    'থামো', 'থামুন', 'বন্ধ করো', 'थांबा', 'पुरे', 'બસ', 'બંધ કરો', 'નിർത്തൂ'.replace('ન', 'ന'), 'മതി', 'ਬੱਸ', 'ਰੁਕੋ', 'ਬੰਦ ਕਰੋ', 'ବନ୍ଦ କର', 'ଥାଅ'];
  for (const said of STOP) assert.equal(stopSaid(said), true, said);
  const GO_ON = ['', 'stop at 500', 'bas do blouse', 'Lakshmi ki orders kya hain', 'ఆ పని చేయి', 'లక్ష్మి ఆర్డర్ ఆపు', 'रुको मत', 'band ka bill', 'band master order',
    'hello', 'Hello, మీరు?', 'Jan, happy.', 'యెస్', 'save it', 'yes', 'how much does Fatima owe', 'send bill', 'stop the order and add a blouse', 'నిలిపేసిన ఆర్డర్లు చూపు'];
  for (const said of GO_ON) assert.equal(stopSaid(said), false, said);
});
