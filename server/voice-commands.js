// The rest of a day at the counter, by voice. The Counter's rules (parser.js) read orders, payments, stages,
// questions and moving around; these are the other things an owner says with busy hands:
//   take back the last save      "undo", "that was wrong", "गलत हो गया", "వెనక్కి తీసుకో", "cancel the last payment"
//   change a saved order          "change order 3 to Saturday", "ऑर्डर 3 बदलो", "ఆర్డర్ 3 మార్చు"
//   a new price                   "blouse price 600", "चीनी का रेट 45 करो", "బ్లౌజ్ ధర 600"
//   the language                  "speak Hindi", "हिंदी में बोलो", "తెలుగులో మాట్లాడు"
//   the pages the rules do not reach   "open supplies", "सामान दिखाओ", "assistant", "reports"
//   finding or calling a customer      "find Lakshmi", "Lakshmi ka number", "లక్ష్మికి ఫోన్"
//   supplies ordered from the Counter  "order 2 reels black thread", "काला धागा 2 रील मंगाओ"
//   choosing between two customers     "Reddy", "the second one", "दूसरी वाली", "రెండో ఆవిడ"
// Each is read from the whole sentence and only when nothing else was said with it, so an order or a payment
// that happens to have one of these words in it is never taken for one. Nothing here saves anything: each
// becomes a card (or a move, or a change of language) and the owner's yes still does the saving.
import { KEYWORDS } from './lexicon.js';
import { tokenize, groupNumbers, findKw, prepare, isNum, canon, similarity } from './text.js';

const P = prepare;
// The places in the sentence these word lists cover
function covered(tokens, lists, exact = []) {
  const at = new Set();
  for (const l of lists) for (const h of findKw(tokens, l)) for (let j = 0; j < h.n; j++) at.add(h.i + j);
  tokens.forEach((t, i) => { if (exact.includes(t)) at.add(i); });
  return at;
}
const all = (tokens, at) => tokens.every((_, i) => at.has(i));
const words = (text) => groupNumbers(tokenize(text));

// ---------------------------------------------------------------- "undo", "that was wrong"
// Said on its own: the last thing saved is taken back (after a yes). With "last" and a verb ("cancel the last
// order", "पिछला पेमेंट हटाओ") it can also say which kind.
const UNDO = P(['undo', 'undo it', 'revert', 'take it back', 'take that back', 'take back', 'that was wrong', 'it was wrong', 'that is wrong', 'thats wrong',
  'wrong entry', 'wrong', 'mistake', 'my mistake', 'by mistake',
  'अनडू', 'अन्डू', 'वापस', 'वापिस', 'wapas', 'vapas', 'wapis', 'vapis', 'गलत', 'galat', 'गलती', 'galti', 'galthi',
  'అన్డూ', 'అండూ', 'తప్ప', 'వెనక్క', 'tappu', 'tappayindi', 'venakki',
  'அன்டூ', 'தப்பு', 'தப்பா', 'தவறு', 'திரும்ப', 'thappu', 'ಅನ್ಡೂ', 'ತಪ್ಪಾಯ', 'ತಪ್ಪು', 'ವಾಪಸ', 'tappaytu']);
const UNDO_VERB = P(['cancel', 'delete', 'remove', 'erase', 'scrap', 'हटाओ', 'हटा', 'मिटाओ', 'मिटा', 'रद्द', 'कैंसल', 'डिलीट', 'hatao', 'hata', 'mitao', 'radd', 'delete karo',
  'తీసేయ', 'తీసెయ', 'తీసివేయ', 'రద్దు', 'క్యాన్సల', 'డిలీట', 'teeseyi', 'நீக்கு', 'ரத்து', 'அழி', 'ತೆಗೆ', 'ರದ್ದು', 'ಅಳಿಸ']);
const LAST = P(['last', 'previous', 'just now', 'just saved', 'पिछला', 'पिछली', 'पिछले', 'आखिरी', 'आख़िरी', 'pichla', 'pichli', 'pichle', 'pichhla', 'aakhri', 'akhri',
  'చివరి', 'ఇందాక', 'ఆఖరి', 'chivari', 'indaka', 'கடைசி', 'kadaisi', 'ಕೊನೆಯ', 'koneya']);
const PAYMENT_WORD = P(['payment', 'paise', 'paisa', 'पेमेंट', 'भुगतान', 'पैसे', 'पैसा', 'పేమెంట', 'చెల్లింపు', 'డబ్బ', 'பேமெண்ட', 'பணம', 'ಪೇಮೆಂಟ', 'ಪಾವತಿ']);
const ORDER_WORD = P([...KEYWORDS.order, 'sale', 'bill', 'entry', 'बिल', 'बिक्री', 'బిల్', 'అమ్మకం', 'பில', 'ಬಿಲ']);
const UNDO_SMALL = P(['the', 'that', 'this', 'it', 'one', 'please', 'just', 'now', 'what', 'i', 'did', 'saved', 'save', 'was', 'is', 'a', 'my', 'again', 'do', 'go', 'back',
  'and', 'sorry', 'oh', 'no', 'ok', 'okay', 'made', 'thing', 'last', 'very', 'all', 'of', 'you',
  'करो', 'कर', 'दो', 'दीजिए', 'कीजिए', 'हो', 'गया', 'गई', 'गयी', 'है', 'था', 'थी', 'ये', 'यह', 'वो', 'वह', 'ले', 'लो', 'लीजिए', 'का', 'की', 'के', 'को', 'अभी', 'वाला', 'वाली',
  'अरे', 'सॉरी', 'भाई', 'जी', 'karo', 'kar', 'do', 'ho', 'gaya', 'gayi', 'gai', 'hai', 'tha', 'ye', 'yeh', 'lo', 'le', 'ka', 'ki', 'ke', 'ko', 'abhi', 'wala', 'wali', 'arey', 'are',
  'అయింద', 'అయ్యింద', 'జరిగింద', 'చేశా', 'చేసా', 'తీసుక', 'తీస్క', 'అది', 'ఇది', 'దాన్ని', 'దీన్ని', 'చేయ', 'చెయ', 'సారీ', 'అయ్యో', 'ayindi', 'teesuko', 'chey', 'cheyyi',
  'போச்சு', 'ஆயிடுச்சு', 'ஆச்சு', 'எடு', 'அது', 'இது', 'பண்ணு', 'செய்', 'ಆಯ್ತು', 'ತಗೊ', 'ತಗೋ', 'ಮಾಡಿ', 'ಅದು', 'ಇದು']);
const UNDO_EXACT = ['ఆ', 'ఈ', 'அந்த', 'ಆ'];

// null, or { intent: 'undo', what: 'order' | 'payment' | null }
// "undo the last one", "cancel that last one": the "one" there names the thing saved, it is no number
const ONE_AFTER = new Set(['last', 'that', 'this', 'previous', 'the']);
export function undoSaid(text) {
  const tokens = groupNumbers(tokenize(text).filter((t, i, a) => !(t === 'one' && ONE_AFTER.has(a[i - 1]))));
  if (!tokens.length || tokens.length > 9 || tokens.some(isNum)) return null;
  const strong = findKw(tokens, UNDO).length > 0;
  const verb = findKw(tokens, UNDO_VERB).length > 0 && findKw(tokens, LAST).length > 0;
  if (!strong && !verb) return null;
  if (!all(tokens, covered(tokens, [UNDO, UNDO_VERB, LAST, PAYMENT_WORD, ORDER_WORD, UNDO_SMALL], UNDO_EXACT))) return null;
  const what = findKw(tokens, PAYMENT_WORD).length ? 'payment' : findKw(tokens, ORDER_WORD).length ? 'order' : null;
  return { intent: 'undo', what };
}

// ---------------------------------------------------------------- "speak Hindi", "తెలుగులో మాట్లాడు"
const LANG_NAMES = {
  en: ['english', 'angrezi', 'angreji', 'अंग्रेज़ी', 'अंग्रेजी', 'इंग्लिश', 'ఇంగ్లీష', 'ఇంగ్లిష', 'ஆங்கில', 'இங்கிலீஷ', 'ಇಂಗ್ಲಿಷ', 'ಇಂಗ್ಲೀಷ'],
  hi: ['hindi', 'हिंदी', 'हिन्दी', 'హిందీ', 'హింది', 'ஹிந்தி', 'இந்தி', 'ಹಿಂದಿ'],
  te: ['telugu', 'तेलुगु', 'तेलगु', 'తెలుగ', 'தெலுங்க', 'ತೆಲುಗ'],
  ta: ['tamil', 'तमिल', 'తమిళ', 'தமிழ', 'ತಮಿಳ'],
  kn: ['kannada', 'कन्नड़', 'कन्नड', 'కన్నడ', 'கன்னட', 'ಕನ್ನಡ'],
  bn: ['bengali', 'bangla', 'बंगाली', 'बांग्ला', 'বাংলা', 'বাংলায়', 'బెంగాలీ', 'বাঙালি'],
  mr: ['marathi', 'मराठी', 'మరాఠీ', 'மராத்தி', 'ಮರಾಠಿ'],
  gu: ['gujarati', 'गुजराती', 'ગુજરાતી', 'గుజరాతీ', 'குஜராத்தி', 'ಗುಜರಾತಿ'],
  ml: ['malayalam', 'मलयालम', 'മലയാള', 'మలయాళ', 'மலையாள', 'ಮಲಯಾಳ'],
  pa: ['punjabi', 'panjabi', 'पंजाबी', 'ਪੰਜਾਬੀ', 'పంజాబీ', 'பஞ்சாபி', 'ಪಂಜಾಬಿ'],
  or: ['odia', 'oriya', 'ओड़िया', 'उड़िया', 'ओडिया', 'ଓଡ଼ିଆ', 'ଓଡିଆ', 'ఒడియా', 'ஒடியா', 'ಒಡಿಯಾ'],
};
const LANG_LISTS = Object.entries(LANG_NAMES).map(([k, list]) => [k, P(list)]);
const LANG_CUE = P(['switch', 'switch to', 'change', 'change to', 'language', 'speak', 'speak in', 'talk', 'talk in', 'in', 'to', 'use', 'set', 'please', 'me', 'the',
  'reply', 'answer', 'now', 'from now', 'on', 'and', 'make', 'it', 'only', 'with', 'bolo', 'boliye', 'baat', 'karo', 'kar', 'mein', 'bhasha', 'mai',
  'में', 'मे', 'बोलो', 'बोलिए', 'बोलिये', 'बात', 'करो', 'कीजिए', 'करें', 'भाषा', 'बदलो', 'बदल', 'दो', 'अब', 'से', 'चलाओ', 'कर', 'आप',
  'లో', 'మాట్లాడ', 'భాష', 'మార్చ', 'పెట్ట', 'చెప్ప', 'ఇప్పుడు', 'ఇక', 'కి', 'మీరు', 'பேசு', 'பேசுங்க', 'மொழி', 'மாற்று', 'மாத்து', 'இனி',
  'ಮಾತಾಡ', 'ಮಾತನಾಡ', 'ಭಾಷೆ', 'ಬದಲಿಸ', 'ಲ್ಲಿ', 'বলো', 'বলুন', 'ভাষা', 'बोला', 'ਬੋਲੋ', 'ବୋଲ', 'ବୋଲନ୍ତୁ', 'બોલો', 'സംസാരിക്കൂ']);

// null, or { intent: 'set_language', lang }
export function languageSaid(text) {
  const tokens = words(text);
  if (!tokens.length || tokens.length > 7 || tokens.some(isNum)) return null;
  const named = LANG_LISTS.filter(([, l]) => findKw(tokens, l).length).map(([k]) => k);
  if (named.length !== 1) return null;
  if (!all(tokens, covered(tokens, [...LANG_LISTS.map(([, l]) => l), LANG_CUE]))) return null;
  return { intent: 'set_language', lang: named[0] };
}

// ---------------------------------------------------------------- the pages the rules do not reach
const PAGES = {
  supplies: P(['supplies', 'supply', 'supplies page', 'stock', 'saamaan', 'samaan', 'saman', 'सामान', 'सप्लाई', 'माल', 'సరుకుల', 'సరుకు', 'సప్లై', 'సామాన్ల',
    'சப்ளை', 'சரக்கு', 'ಸಪ್ಲೈ', 'ಸಾಮಾನು']),
  assistant: P(['assistant', 'helper', 'sahayak', 'सहायक', 'असिस्टेंट', 'అసిస్టెంట', 'సహాయక', 'அசிஸ்டன்ட', 'உதவியாளர', 'ಅಸಿಸ್ಟೆಂಟ', 'ಸಹಾಯಕ']),
  insights: P(['insights', 'shop insights', 'report', 'reports', 'रिपोर्ट', 'इनसाइट्स', 'రిపోర్ట', 'ரிப்போர்ட', 'ಇನ್‌ಸೈಟ', 'ರಿಪೋರ್ಟ']),
};
const SHOW = P(KEYWORDS.showWord);
const NAV_SMALL = P(['page', 'screen', 'tab', 'the', 'me', 'my', 'to', 'please', 'now', 'go', 'take', 'list', 'ka', 'ki', 'ke', 'wala', 'vala', 'का', 'की', 'के', 'वाला', 'पेज',
  'पर', 'जाओ', 'चलो', 'पేజీ', 'పేజ', 'కి', 'వెళ్ళ', 'వెళ్ల', 'పద', 'பக்க', 'போ', 'ಪುಟ', 'ಹೋಗ', 'और', 'and', 'jao', 'chalo', 'par']);

// null, or { intent: 'navigate', target }
export function pageSaid(text) {
  const tokens = words(text);
  if (!tokens.length || tokens.length > 6 || tokens.some(isNum)) return null;
  const page = Object.entries(PAGES).find(([, l]) => findKw(tokens, l).length)?.[0];
  if (!page) return null;
  if (!all(tokens, covered(tokens, [PAGES[page], SHOW, NAV_SMALL]))) return null;
  return { intent: 'navigate', target: page };
}

// ---------------------------------------------------------------- supplies from the Counter
// "order 2 reels black thread", "supplies: one packet hooks", "काला धागा 2 रील मंगाओ", "నల్ల దారం 2 రీళ్లు తెప్పించు"
const SUPPLY_CUE = P(['supplies', 'supply', 'order supplies', 'restock', 'from the seller', 'from seller', 'from supplier', 'supplier se', 'seller se', 'wholesale se',
  'mangao', 'mangwao', 'mangvao', 'manga do', 'mangwa do', 'mangwa lo', 'manga lo', 'mangana', 'mangwana', 'mangwa', 'mangva', 'mangvado', 'mangwado', 'mangado',
  'bhejo supplier', 'order karo supplier', 'सप्लायर से', 'मंगवा दो', 'मंगा दो', 'मंगवा लो',
  'मंगाओ', 'मंगवाओ', 'मँगाओ', 'मंगा', 'मंगवा', 'मंगवाना', 'मंगाना', 'मंगवाइए', 'मंगाइए', 'सप्लाई', 'తెప్పించ', 'తెప్పిం', 'సప్లై', 'teppinchu', 'teppinchandi',
  'வரவழை', 'சப்ளை', 'ತರಿಸ', 'ಸಪ್ಲೈ']);
const ORDER = P([...KEYWORDS.order, 'অর্ডার', 'ઓર્ડર', 'ਆਰਡਰ', 'ഓർഡർ', 'ଅର୍ଡର']);
// The sentence asks for supplies: a supply word ("mangao", "తెప్పించు"), or it starts with "order" and names no
// customer and nothing the shop sells. `text` is then what to read against the sellers' lists (the cue taken out).
// A supply verb itself was said ("mangao", "mangwa do", "from the supplier"): never a sale, whatever else was said
export const supplyCueSaid = (text) => findKw(words(text), SUPPLY_CUE).length > 0;
export function suppliesAsked(text, { shopItems = false, named = false } = {}) {
  const tokens = words(text);
  if (!tokens.length) return null;
  const cue = findKw(tokens, SUPPLY_CUE);
  const lead = findKw(tokens, ORDER).find((h) => h.i === 0);
  if (!cue.length && !(lead && !shopItems && !named)) return null;
  const drop = new Set();
  for (const h of [...cue, ...findKw(tokens, ORDER)]) for (let j = 0; j < h.n; j++) drop.add(h.i + j);
  return tokens.filter((_, i) => !drop.has(i)).join(' ');
}

// ---------------------------------------------------------------- finding or calling a customer
const FIND = P(['find', 'search', 'search for', 'look up', 'lookup', 'look for', 'dhundo', 'dhoondo', 'khojo', 'ढूंढो', 'ढूँढो', 'खोजो', 'ढूंढ', 'ढूंढिए',
  'వెతుక', 'వెతక', 'vetuku', 'தேடு', 'ಹುಡುಕ', 'details', 'detail', 'profile', 'info', 'विवरण', 'వివరాల', 'விவரம']);
const CALL = P(['call', 'ring', 'dial', 'phone', 'phone karo', 'call karo', 'कॉल', 'फोन', 'फ़ोन', 'ఫోన', 'కాల', 'போன', 'கால', 'ಫೋನ', 'ಕಾಲ']);
const NUMBER = P(['number', 'phone number', 'mobile', 'mobile number', 'contact', 'नंबर', 'नम्बर', 'मोबाइल', 'నంబర', 'నెంబర', 'మొబైల', 'நம்பர', 'மொபைல', 'ನಂಬರ', 'ಮೊಬೈಲ']);
// A sentence the rules read as nothing but a customer's name, with one of these words: the customer's page
export function customerAsked(text, draft) {
  if (draft?.intent !== 'unknown' || !(draft.customer || draft.candidates?.length)) return null;
  const tokens = words(text);
  if (tokens.some(isNum)) return null;
  const call = findKw(tokens, CALL).length > 0 || findKw(tokens, NUMBER).length > 0;
  if (!call && !findKw(tokens, FIND).length) return null;
  const show = call ? 'phone' : 'details';
  if (draft.customer) return { intent: 'navigate', target: 'customers', customer: { id: draft.customer.id, name: draft.customer.name }, show };
  return { intent: 'navigate', target: 'customers', query: draft.candidates[0].name.split(/\s+/)[0] };
}

// ---------------------------------------------------------------- "Meena returned the blouse, refund 350"
// Goods brought back and money given back. Such a sentence names an item and a sum the way a sale does, and was
// read as a new sale (and the sum as money received), saved on one "yes". A return or refund word anywhere in it
// makes it a return instead. Returns are not taken by voice yet: the Counter says so and saves nothing (the order
// is changed on its own page), so a return never becomes a new order or a payment. True when one was said.
const REFUND = P(KEYWORDS.refundWord);
export function refundSaid(text) {
  const tokens = words(text);
  return tokens.length > 0 && tokens.length <= 30 && findKw(tokens, REFUND).length > 0;
}

// ---------------------------------------------------------------- "change order 3 to Saturday"
const EDIT = P(['edit', 'change', 'modify', 'correct', 'update', 'fix', 'make it', 'badlo', 'badal do', 'badal', 'badlna', 'sudharo', 'बदलो', 'बदल', 'बदलना', 'बदलिए', 'सुधारो', 'एडिट',
  'మార్చ', 'మార్పు', 'ఎడిట', 'సరిచేయ', 'marchu', 'மாற்று', 'மாத்து', 'எடிட', 'ಬದಲಿಸ', 'ಎಡಿಟ',
  'बदला', 'बदल करा', 'বদলা', 'বদল', 'બદલો', 'બદલ', 'ਬਦਲੋ', 'ਬਦਲ', 'മാറ്റ', 'ବଦଳା', 'ବଦଳ']);
const EDIT_GLUE = new Set(['to', 'it', 'the', 'ko', 'को', 'ka', 'ki', 'ke', 'का', 'की', 'के', 'ని', 'ను', 'చేయి', 'చేయండి', 'చెయ్', 'కరో', 'करो', 'karo', 'kar', 'do', 'दो', 'कर',
  'please', 'number', 'no', 'नंबर', 'నంబర్', 'make', 'is', 'my', 'please']);
const ORDER_NO = new Set(['number', 'no', 'num', 'nambar', 'नंबर', 'नम्बर', 'నంబర్', 'నెంబర్', 'எண்', 'நம்பர்', 'ಸಂಖ್ಯೆ', 'ನಂಬರ್']);
// null, or { orderId?, rest }: the order named (by number, else the customer's) and what was said to change on it
// "order 4 ki date monday kar do", "Meena ke order ki tarikh Friday karo": the date said to be made another
const DATE_WORD = P(['date', 'due date', 'tarikh', 'tareekh', 'tarik', 'din', 'तारीख', 'तारीख़', 'डेट', 'తేదీ', 'డేట్', 'தேதி', 'டேட்', 'ದಿನಾಂಕ', 'ಡೇಟ್']);
const MAKE_IT = P(['kar do', 'kardo', 'karo', 'kar dijiye', 'kar dena', 'कर दो', 'करो', 'कर दीजिए', 'कर देना', 'set', 'set karo', 'chey', 'cheyyi', 'cheyandi', 'చేయి', 'చేయండి', 'பண்ணு', 'பண்ணுங்க', 'ಮಾಡಿ']);
export function editSaid(text) {
  const tokens = words(text);
  const dateChange = findKw(tokens, DATE_WORD).length > 0 && findKw(tokens, MAKE_IT).length > 0;
  const edit = [...findKw(tokens, EDIT), ...(dateChange ? [...findKw(tokens, DATE_WORD), ...findKw(tokens, MAKE_IT)] : [])];
  const order = findKw(tokens, ORDER)[0];
  if (!edit.length || !order) return null;
  const drop = new Set();
  for (const h of edit) for (let j = 0; j < h.n; j++) drop.add(h.i + j);
  for (let j = 0; j < order.n; j++) drop.add(order.i + j);
  // the order's number, right after "order" ("order 3", "order number 3", "ऑर्डर नंबर 3"); a number further on is a count
  let orderId;
  const after = order.i + order.n;
  const j = ORDER_NO.has(tokens[after]) ? after + 1 : after;
  if (isNum(tokens[j]) && Number.isInteger(Number(tokens[j]))) { orderId = Number(tokens[j]); drop.add(j); drop.add(after); }
  const rest = tokens.filter((t, i) => !drop.has(i) && !EDIT_GLUE.has(t)).join(' ');
  return { orderId, rest };
}

// ---------------------------------------------------------------- "blouse price 600"
const PRICE = P(['price', 'rate', 'cost', 'daam', 'dam', 'keemat', 'kimat', 'दाम', 'कीमत', 'क़ीमत', 'रेट', 'ధర', 'రేట', 'విలువ', 'விலை', 'ரேட', 'ಬೆಲೆ', 'ರೇಟ', 'ದರ']);
const PRICE_GLUE = P(['change', 'set', 'make', 'make it', 'to', 'new', 'is', 'of', 'the', 'now', 'from', 'please', 'should', 'be', 'per', 'each', 'rs', 'rupees', 'rupee', 'kg', 'kilo', 'litre', 'liter',
  'karo', 'kar', 'do', 'kar do', 'ka', 'ki', 'ke', 'naya', 'nayi', 'ab', 'se', 'rupaye', 'rupay', 'badlo', 'badal', 'rakho',
  'करो', 'कर', 'दो', 'कर दो', 'का', 'की', 'के', 'नया', 'नई', 'अब', 'से', 'रुपये', 'रुपए', 'रुपया', 'बदलो', 'बदल', 'रखो', 'है', 'किलो', 'लीटर', 'प्रति',
  'ని', 'కి', 'ను', 'చేయ', 'చెయ', 'పెట్ట', 'మార్చ', 'ఉంచ', 'కొత్త', 'ఇప్పుడు', 'రూపాయ', 'కిలో', 'లీటర', 'ఒక', 'గా',
  'மாற்று', 'மாத்து', 'புதிய', 'ரூபாய', 'கிலோ', 'வை', 'பண்ணு', 'ಬದಲಿಸ', 'ಹೊಸ', 'ರೂಪಾಯ', 'ಕೆಜಿ', 'ಮಾಡಿ', 'ಇಡಿ']);
// null, or { intent: 'set_price', serviceId, price, name }. Only an item, a price word and one number:
// "Lakshmi blouse 600" (a name) or "2 blouse price 600" (a count) are orders.
export function priceSaid(text, services) {
  const tokens = words(text);
  if (!tokens.length || tokens.length > 10 || !findKw(tokens, PRICE).length) return null;
  const nums = tokens.map((t, i) => (isNum(t) ? i : -1)).filter((i) => i >= 0);
  if (nums.length !== 1) return null;
  const price = Number(tokens[nums[0]]);
  if (!Number.isInteger(price) || price < 1 || price > 500000) return null;
  // the item: the one whose name covers the most words
  let best = null;
  for (const s of services) {
    for (const h of findKw(tokens, P(s.keywords ?? []))) if (!best || h.n > best.h.n) best = { s, h };
  }
  if (!best) return null;
  const at = covered(tokens, [PRICE, PRICE_GLUE]);
  for (let j = 0; j < best.h.n; j++) at.add(best.h.i + j);
  at.add(nums[0]);
  if (!all(tokens, at)) return null;
  return { intent: 'set_price', serviceId: best.s.id, key: best.s.key, name: best.s.name_en, price, from: best.s.price };
}

// ---------------------------------------------------------------- "Reddy", "the second one"
// A card that asks which of two customers: the answer is a part of one name, or first / second.
const ORDINALS = [
  ['first', '1st', 'pehla', 'pehli', 'pehle', 'पहला', 'पहली', 'पहले', 'మొదట', 'ఒకట', 'modati', 'முதல', 'ಮೊದಲ'],
  ['second', '2nd', 'doosra', 'dusra', 'doosri', 'dusri', 'दूसरा', 'दूसरी', 'दूसरे', 'రెండో', 'రెండవ', 'రెండోద', 'rendo', 'இரண்டாவது', 'ರಡನೇ', 'ಎರಡನೇ'],
  ['third', '3rd', 'teesra', 'teesri', 'तीसरा', 'तीसरी', 'మూడో', 'మూడవ', 'மூன்றாவது', 'ಮೂರನೇ'],
].map(P);
export function candidatePicked(text, candidates) {
  if (!candidates?.length) return null;
  // "the second one", "दूसरी वाली": the "one" is no number here
  const tokens = groupNumbers(tokenize(text).filter((t) => !['one', 'wali', 'wala', 'वाली', 'वाला', 'the'].includes(t)));
  if (!tokens.length || tokens.length > 6 || tokens.some(isNum)) return null;
  const nth = ORDINALS.findIndex((l) => findKw(tokens, l).length);
  if (nth >= 0 && candidates[nth]) return candidates[nth];
  // a part of one name only: the surname that tells two Priyas apart
  const parts = candidates.map((c) => String(c.name).split(/\s+/).map(canon).filter((p) => p.length >= 3));
  const hits = candidates.filter((c, k) => tokens.some((t) => canon(t).length >= 3 && parts[k].some((p) => similarity(canon(t), p) >= 0.85
    && !parts.some((other, m) => m !== k && other.some((q) => similarity(canon(t), q) >= 0.85)))));
  return hits.length === 1 ? hits[0] : null;
}

// "650", "make it 650", "रेट 650": the new price, on a price card that is open
export function priceOnly(text) {
  const tokens = words(text);
  const nums = tokens.map((t, i) => (isNum(t) ? i : -1)).filter((i) => i >= 0);
  if (nums.length !== 1 || tokens.length > 6) return null;
  const at = covered(tokens, [PRICE, PRICE_GLUE, P(['no', 'not', 'wait', 'sorry', 'nahi', 'नहीं', 'కాదు', 'இல்ல', 'ಅಲ್ಲ', 'actually'])]);
  at.add(nums[0]);
  const price = Number(tokens[nums[0]]);
  return all(tokens, at) && Number.isInteger(price) && price >= 1 && price <= 500000 ? price : null;
}

// ---------------------------------------------------------------- the day's money, the day's close, reminders
// "what did I earn today", "today's total", "aaj ka hisaab", "galla kitna hua", "kitna kamaya", "ఈ రోజు లెక్క", "இன்றைய கணக்கு":
// the money that came in. Never with a number (an order or a payment), and the caller checks no customer was named
// ("Arjun ka hisaab" is what Arjun owes).
const MONEY_ASK = P(['earn', 'earned', 'earning', 'earnings', 'total', 'hisaab', 'hisab', 'हिसाब', 'हिसाब किताब', 'galla', 'gallah', 'gulla', 'गल्ला', 'गल्ले',
  'kamaya', 'kamai', 'kamaai', 'कमाया', 'कमाई', 'income', 'takings', 'turnover',
  'lekka', 'lekkalu', 'లెక్క', 'లెక్కలు', 'సంపాదన', 'సంపాదించ', 'sampadana', 'గల్లా',
  'கணக்கு', 'கணக்கை', 'சம்பாதி', 'சம்பாத்தியம்', 'வருமானம்', 'kanakku', 'sambadhi',
  'ಲೆಕ್ಕ', 'ಸಂಪಾದ', 'ಗಳಿಕೆ', 'হিসাব', 'হিসেব', 'હિસાબ', 'ਹਿਸਾਬ', 'കണക്ക്', 'ହିସାବ']);
const TODAY = P(['today', 'todays', 'aaj', 'aj', 'आज', 'din', 'दिन', 'ఈ రోజు', 'ఈరోజు', 'ఇవాళ', 'ivala', 'eeroju', 'இன்று', 'இன்னைக்கு', 'இன்றைய', 'innaikku',
  'ಇಂದು', 'ಇವತ್ತು', 'ivattu', 'আজ', 'আজকের', 'આજ', 'આજનો', 'ਅੱਜ', 'ഇന്ന്', 'ഇന്നത്തെ', 'ଆଜି', 'ଆଜିର']);
const MONTH = P(['month', 'monthly', 'this month', 'mahine', 'mahina', 'महीने', 'महीना', 'मासिक', 'నెల', 'nela', 'மாத', 'மாசம்', 'மாதம்', 'masam',
  'ತಿಂಗಳ', 'tingala', 'মাস', 'মাসের', 'महिन्या', 'મહિના', 'ਮਹੀਨੇ', 'മാസ', 'ମାସ']);
const WEEK = P(['week', 'weekly', 'hafte', 'hafta', 'हफ्ते', 'हफ़्ते', 'వారం', 'varam', 'வாரம்', 'ವಾರ']);
const ASK_GLUE = P(['what', 'did', 'i', 'we', 'my', 'is', 'was', 'the', 'how', 'much', 'tell', 'me', 'show', 'please', 'so', 'far', 'of', 'for', 'this', 'whats',
  'ka', 'ki', 'ke', 'kya', 'kitna', 'kitni', 'hua', 'huyi', 'hai', 'tha', 'batao', 'bolo', 'abhi', 'tak', 'ab', 'mera', 'apna', 'aaj ka',
  'का', 'की', 'के', 'क्या', 'कितना', 'कितनी', 'हुआ', 'हुई', 'है', 'था', 'बताओ', 'बोलो', 'अब', 'तक', 'मेरा',
  'ఎంత', 'ఏంటి', 'చెప్పు', 'చెప్పండి', 'ఎంతైంది', 'అయింది', 'entha', 'cheppu', 'నా', 'నేను', 'సంపాదించాను', 'ఈ',
  'எவ்வளவு', 'என்ன', 'சொல்லு', 'சொல்லுங்க', 'evvalavu', 'enna', 'நான்', 'ஆச்சு', 'சம்பாதிச்சேன்',
  'ಎಷ್ಟು', 'ಏನು', 'ಹೇಳಿ', 'ಹೇಳು', 'eshtu', 'ಆಯ್ತು', 'ಈ', 'কত', 'হল', 'किती', 'झाला', 'કેટલો', 'ਕਿੰਨਾ', 'എത്ര', 'କେତେ']);
export function moneyAsked(text) {
  const tokens = words(text);
  if (!tokens.length || tokens.length > 9 || tokens.some(isNum) || !findKw(tokens, MONEY_ASK).length) return null;
  if (!all(tokens, covered(tokens, [MONEY_ASK, TODAY, MONTH, WEEK, ASK_GLUE]))) return null;
  const period = findKw(tokens, MONTH).length ? 'month' : findKw(tokens, WEEK).length ? 'week' : 'today';
  return { kind: 'money', period };
}

// "close the day", "din band karo", "aaj ka hisaab batao", "monthly report": the day's (or the month's) close: what was sold,
// cash and UPI, credit given and collected, and who owes most
const CLOSE = P(['close the day', 'close day', 'day close', 'closing', 'end of day', 'end the day', 'day end', 'wrap up', 'report', 'summary',
  'din band', 'din band karo', 'दिन बंद', 'दिन बंद करो', 'dukaan band', 'दुकान बंद', 'hisaab batao', 'hisab batao', 'हिसाब बताओ', 'hisaab bataiye', 'हिसाब बताइए',
  'galla band', 'गल्ला बंद', 'रिपोर्ट',
  'రోజు ముగించు', 'రోజు ముగింపు', 'లెక్క చెప్పు', 'లెక్కలు చెప్పు', 'షాప్ క్లోజ్', 'రిపోర్ట్', 'lekka cheppu',
  'கணக்கு முடி', 'கணக்கு சொல்லு', 'கணக்கு சொல்லுங்க', 'கடை மூடு', 'ரிப்போர்ட்', 'kanakku sollu',
  'ದಿನ ಮುಗಿಸು', 'ಲೆಕ್ಕ ಹೇಳಿ', 'ಲೆಕ್ಕ ಹೇಳು', 'ರಿಪೋರ್ಟ್']);
const CLOSE_GLUE = P(['the', 'for', 'of', 'my', 'shop', 'store', 'please', 'do', 'it', 'now', 'give', 'me', 'show', 'tell', 'make', 'todays', 'a', 'whole',
  'karo', 'kar', 'do', 'dijiye', 'kar do', 'ka', 'ki', 'ke', 'करो', 'कर', 'दो', 'दीजिए', 'का', 'की', 'के', 'is', 'इस',
  'చేయి', 'చేయండి', 'இந்த', 'ಈ', 'ఈ']);
export function closeSaid(text) {
  const tokens = words(text);
  if (!tokens.length || tokens.length > 8 || tokens.some(isNum) || !findKw(tokens, CLOSE).length) return null;
  if (!all(tokens, covered(tokens, [CLOSE, CLOSE_GLUE, MONEY_ASK, TODAY, MONTH]))) return null;
  return { kind: 'close', period: findKw(tokens, MONTH).length ? 'month' : 'today' };
}

// "remind everyone who owes", "sabko udhaar ki yaad dilao", "బాకీ ఉన్నవాళ్లందరికీ గుర్తు చేయి": a WhatsApp reminder for each
// customer who owes, one tap each
const REMIND = P(['remind', 'reminder', 'reminders', 'yaad dila', 'yaad dilao', 'yaad dilado', 'याद दिला', 'याद दिलाओ', 'रिमाइंडर', 'tagada', 'तगादा',
  'గుర్తు చేయ', 'గుర్తు చెయ్', 'రిమైండర్', 'gurthu', 'நினைவூட்ட', 'ஞாபகப்படுத்த', 'ரிமைண்டர்', 'ನೆನಪಿಸ', 'ರಿಮೈಂಡರ್']);
export function remindSaid(text) {
  const tokens = words(text);
  if (!tokens.length || tokens.length > 10 || tokens.some(isNum) || !findKw(tokens, REMIND).length) return null;
  return { kind: 'remind' };
}

// ---------------------------------------------------------------- "Arjun's shirt change to 3 shirts", "Kavya ka lehenga 2 din late hoga"
// A saved order changed by the customer's name, with no order number: how it was said to change. null when it was not.
//   edit     a change word ("change", "make it", "badlo", "మార్చు"): the words after it are the change ("to 3 shirts")
//   late     "late", "delay", "der se", "లేట్", "தாமதம்": the ready date moves, by `days` when a count of days was said
//   readyOn  "Kavya's order ready on 25th": a new ready date for her order (never a question: no question word, no "?")
const LATE = P(['late', 'delay', 'delayed', 'postpone', 'postponed', 'der', 'deri', 'der se', 'der hogi', 'der hoga', 'लेट', 'देर', 'देरी',
  'ఆలస్యం', 'ఆలస్యంగా', 'లేట్', 'లేటు', 'லேட்', 'லேட்டா', 'லேட்டாகும்', 'தாமதம்', 'தாமதமா', 'ತಡ', 'ತಡವಾಗ', 'ಲೇಟ್']);
const READY_WORD = P(['ready', 'ready on', 'ready by', 'tayyar', 'taiyar', 'तैयार', 'रेडी', 'రెడీ', 'ரெடி', 'தயார்', 'ರೆಡಿ']);
const DAY_WORD = P(['day', 'days', 'din', 'दिन', 'రోజు', 'రోజులు', 'நாள்', 'நாள', 'நாட்கள்', 'ದಿನ', 'ದಿನಗಳು']);
const ASK_FIRST = new Set(['is', 'are', 'when', 'will', 'does', 'has', 'can', 'kab', 'kya', 'क्या', 'कब', 'eppudu', 'ఎప్పుడు', 'எப்போ', 'ಯಾವಾಗ']);
export function changeSaid(text) {
  if (/\?/.test(String(text))) return null;
  const tokens = words(text);
  if (!tokens.length || tokens.length > 16 || ASK_FIRST.has(tokens[0])) return null;
  const edit = findKw(tokens, EDIT);
  const late = findKw(tokens, LATE);
  const ready = findKw(tokens, READY_WORD);
  if (!edit.length && !late.length && !ready.length) return null;
  // "2 din late", "late by 3 days", "do din der se": how many days later than it is now
  let days = null;
  if (late.length) {
    for (let i = 0; i < tokens.length - 1 && days === null; i++) {
      if (isNum(tokens[i]) && findKw([tokens[i + 1]], DAY_WORD).length && Number.isInteger(Number(tokens[i])) && Number(tokens[i]) >= 1 && Number(tokens[i]) <= 60) days = Number(tokens[i]);
    }
  }
  // the words after the last change word are the change itself: "change to 3 shirts" is "3 shirts"
  const lastEdit = edit.at(-1);
  const after = lastEdit ? tokens.slice(lastEdit.i + lastEdit.n).filter((t) => !EDIT_GLUE.has(t)).join(' ') : '';
  return { edit: edit.length > 0, late: late.length > 0, readyOn: ready.length > 0, days, after, order: findKw(tokens, ORDER).length > 0,
    at: covered(tokens, [EDIT, LATE, READY_WORD]) };
}
