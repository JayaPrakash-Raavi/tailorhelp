// Parses free-form multilingual voice notes into a customer-specific dynamic bill.
// Keeps whatever customer name, phone, garments, standard measurements, AND custom
// spoken fields (like "knee length", "front neck deep", "collar") the user says.
import {
  KEYWORDS, MEASURE_FIELDS, NAME_FILLERS, CORRECTIONS, NUMBER_WORDS, HALF_ENDINGS,
} from './lexicon.js';
import {
  normalize, isNum, groupNumbers, findKw, prepare, findDate, canon, similarity, stripNukta,
} from './text.js';

const UNIT_CM = new Set([
  'cm', 'cms', 'centimeter', 'centimeters', 'centimetre', 'centimetres',
  'సెంటీమీటర్', 'సెంటీమీటర్లు', 'సెంటీమీటరు', 'సెంమీ', 'సెం.మీ', 'సెం',
  'सेंटीमीटर', 'सेमी', 'सेंमी', 'सें.मी', 'சென்டிமீட்டர்', 'சென்டிமீட்டர்கள்', 'செ.மீ', 'செமீ', 'ಸೆಂಮೀ', 'ಸೆಂ.ಮೀ', 'ಸೆಂಟಿಮೀಟರ್',
].map(normalize));

const UNIT_IN = new Set([
  'in', 'inch', 'inches', 'ఇంచు', 'ఇంచులు', 'ఇంచి', 'అంగుళం', 'అంగుళాలు', 'అంగుళాల',
  'इंच', 'இன்ச்',
].map(normalize));

const TELUGU_PLURAL = new Set(['లు', 'lu']);

const PHONE_CUES = new Set([
  // English
  'phone', 'mobile', 'cell', 'contact', 'whatsapp', 'ph', 'number', 'no',
  // Telugu
  'ఫోన్', 'ఫోను', 'నెంబర్', 'నంబర్', 'నెంబరు', 'నంబరు', 'మొబైల్', 'సెల్', 'కాంటాక్ట్',
  // Hindi
  'फोन', 'फ़ोन', 'मोबाइल', 'नंबर', 'सम्पर्क', 'संपर्क', 'वाट्सएप', 'सेल',
  // Tamil
  'போன்', 'நம்பர்', 'எண்', 'தொலைபேசி', 'செல்பேசி', 'கைபேசி', 'வாட்ஸ்அப்', 'மொபைல்',
].map(normalize));

const INTRO_PRE = new Set([
  'customer', 'client', 'grahak', 'person', 'new', 'my', 'our', 'their', 'the',
  'కస్టమర్', 'గ్రాహక్', 'కొత్త', 'నా', 'माय', 'ग्राहक', 'नया', 'नई', 'கஸ்டமர்', 'புதிய',
].map(normalize));

const INTRO_KEYS = new Set([
  'name', 'naam', 'नाम', 'పేరు', 'பெயர்',
].map(normalize));

const DATE_CUES = new Set([
  'delivery', 'deliver', 'due', 'ready', 'date', 'on', 'by',
  'డెలివరీ', 'డెలివరి', 'రెడీ', 'తయార',
  'डिलीवरी', 'तैयार', 'तारीख',
  'டெலிவரி', 'தயார்', 'தேதி',
].map(normalize));

const STYLE_MODIFIERS = new Set([
  // English
  'boat', 'round', 'v', 'u', 'square', 'sweetheart', 'keyhole', 'mandarin', 'chinese', 'peter',
  'puff', 'mega', 'bell', 'cap', 'sleeveless', 'cold', 'zip', 'backless', 'lining', 'piping', 'pocket', 'pockets',
  'deep', 'depth', 'back', 'front', 'side', 'design', 'umbrella', 'straight', 'slit', 'collar', 'potli', 'tassels', 'latkan', 'plain', 'heavy',
  // Telugu
  'బోట్', 'రౌండ్', 'పఫ్', 'పైపింగ్', 'లైనింగ్', 'జిప్', 'పాకెట్', 'స్లీవ్‌లెస్',
  'డీప్', 'లోతు', 'బ్యాక్', 'ఫ్రంట్', 'సైడ్', 'డిజైన్', 'అంబ్రెల్లా', 'స్ట్రెయిట్', 'కాలర్', 'కుచ్చులు', 'కుచ్చు', 'టాసల్స్',
  // Hindi
  'बोट', 'राउंड', 'पफ', 'पाइपिंग', 'लाइनिंग', 'ज़िप', 'जिप', 'पॉकेट', 'स्लीवलेस', 'गला',
  'गहरा', 'डीप', 'पीछे', 'सामने', 'साइड', 'डिजाइन', 'अम्ब्रेला', 'कॉलर', 'टसल्स',
  // Tamil
  'போட்', 'ரவுண்ட்', 'பப்', 'பைப்', 'லைனிங்', 'ஜிப்', 'பாக்கெட்', 'ஸ்லீவ்லெஸ்', 'கழுத்து',
  'ஆழமான', 'டீப்', 'பின்புறம்', 'முன்புறம்', 'சைடு', 'டிசைன்', 'காலர்',
].map(normalize));

const PRONOUN_FILLERS = new Set([
  // Telugu
  'అతని', 'అతడి', 'ఆమె', 'ఆవిడ', 'నా', 'మా', 'వారి', 'తన',
  'దానికి', 'దీనికి', 'దాని', 'దీని', 'వాటికి', 'వీటికి', 'అతనికి', 'ఆమెకు', 'తనకు',
  // Hindi
  'उसका', 'उसकी', 'उसके', 'इसका', 'इसकी', 'इसके', 'उनका', 'उनकी', 'मेरा', 'हमारा',
  'उसको', 'इसको', 'उसमें', 'इसमें',
  // Tamil
  'அவன்', 'அவள்', 'அவரது', 'என்', 'எங்கள்', 'அவனுடைய', 'அதற்கு', 'இதற்கு', 'அதன்', 'இதன்',
  // English
  'his', 'her', 'their', 'my', 'our', 'its', 'that', 'this',
].map(normalize));

const FILLER_QUALIFIERS = new Set([
  // Telugu
  'కొంచెం', 'కొంచం', 'ఏదైనా', 'కొద్దిగా', 'ఒకవేళ', 'వీలైతే', 'ప్లస్', 'కూడా', 'plus',
  // Hindi
  'थोड़ा', 'कुछ', 'भी', 'प्लस',
  // Tamil
  'கொஞ்சம்', 'ஏதாவது', 'கூட',
  // English
  'some', 'any', 'a little', 'slightly', 'plus', 'also',
].map(normalize));

const REQUIREMENT_VERBS = new Set([
  // Telugu
  'పెట్టొచ్చు', 'పెట్టచ్చు', 'పెట్టాలి', 'పెట్టు', 'ఉండాలి', 'ఉండొచ్చు', 'చేయాలి', 'చేయొచ్చు', 'వేయాలి', 'ఉంచాలి', 'రాయాలి', 'చూడాలి',
  // Hindi
  'होना चाहिए', 'होना', 'होनी', 'होने', 'चाहिए', 'रखना', 'लगाना', 'देना', 'सकते हैं', 'सकता है',
  // Tamil
  'வேண்டும்', 'வேணும்', 'வைக்கலாம்', 'போடலாம்', 'இருக்க வேண்டும்', 'இருக்க', 'இருக்கணும்',
  // English
  'put', 'need', 'should', 'can put', 'have to', 'be',
].map(normalize));

const EXPLANATION_CUES = new Set([
  // Telugu
  'అంటే', 'అంటేనే', 'ante', 'antene',
  // Hindi
  'मतलब', 'matlab', 'यानी',
  // Tamil
  'அதாவது', 'athavathu',
  // English
  'meaning', 'that is', 'ie',
].map(normalize));

const GENITIVE_MARKERS = new Set([
  // Telugu
  'యొక్క', 'యొక',
  // Hindi
  'का', 'की', 'के',
  // Tamil
  'இன்', 'உடைய',
  // English
  "'s", 'of',
].map(normalize));

export const CASE_MARKERS = new Set([
  // Telugu
  'కి', 'కు', 'లో', 'తో', 'యొక్క', 'దాకా', 'కోసం', 'నుంచి', 'వద్ద', 'అనేది',
  // Hindi
  'के', 'की', 'को', 'का', 'में', 'से', 'लिए', 'तक', 'पर',
  // Tamil
  'க்கு', 'இல்', 'ல', 'ல்', 'லே', 'உக்கு', 'இன்', 'வரை', 'இருந்து',
  // English
  'for', 'to', 'in', 'of', 'till', 'from', 'with', 'at', 'is', 'a',
].map(normalize));

export const META_SECTION_WORDS = new Set([
  'measurement', 'measurements', 'details', 'size', 'sizes',
  'కొలత', 'కొలతలు', 'వివరాలు', 'సైజు',
  'नाप', 'विवरण', 'माप', 'साइज',
  'அளவு', 'அளவுகள்', 'விவரம்',
].map(normalize));

const TOTAL_QTY_WORDS = new Set([
  'మొత్తం', 'మొత్తము', 'టోటల్', 'total', 'all', 'kul', 'कुल', 'पूरा', 'மொத்தம்', 'முழுவதும்',
].map(normalize));

const NUMBER_ONE_WORDS = new Set([
  '1', 'one', 'a', 'an', 'ఒక', 'ఒకటి', 'ఒకరు', 'एक', 'ஒரு', 'ஒன்று',
].map(normalize));

const ORDER_INTRO_FILLERS = new Set([
  'okay', 'ok', 'yes', 'సరే', 'హలో', 'నమస్కారం', 'theek', 'hai', 'சரி', 'வணக்கம்',
].map(normalize));

const ORDER_START_VERBS = new Set([
  // English
  'create', 'take', 'start', 'make', 'add', 'begin', 'open',
  // Telugu
  'తీసుకో', 'తీసుకోండి', 'చేయి', 'చెయ్', 'క్రియేట్', 'చేయండి', 'చెయ్యి', 'వేయాలి', 'రాయి', 'రాయండి', 'రాసుకో', 'రాసుకోండి',
  // Hindi
  'बनाओ', 'बनाएं', 'लो', 'लीजिए', 'डालो', 'करो', 'लिखो', 'शुरू',
  // Tamil
  'எடு', 'எடுங்கள்', 'போடு', 'செய்', 'பண்ணு', 'எழுது', 'ஆரம்பி',
].map(normalize));

const ORDINAL_MAP = {
  // 1st
  'first': 1, '1st': 1, 'ఒకటో': 1, 'మొదటి': 1, 'ఫస్ట్': 1, 'पहला': 1, 'पहली': 1, 'முதல்': 1, 'ஒன்றாவது': 1,
  // 2nd
  'second': 2, '2nd': 2, 'రెండో': 2, 'రెండవ': 2, 'సెకండ్': 2, 'రెండు': 2, 'दूसरा': 2, 'दूसरी': 2, 'இரண்டாவது': 2,
  // 3rd
  'third': 3, '3rd': 3, 'మూడో': 3, 'మూడవ': 3, 'తీస్రా': 3, 'तीसरा': 3, 'तीसरी': 3, 'மூன்றாவது': 3,
};

const GARMENT_PLURALS_MAP = {
  'dresses': { key: 'dress', name: 'Dress stitching', price: 450 },
  'dress': { key: 'dress', name: 'Dress stitching', price: 450 },
  'డ్రెస్సులు': { key: 'dress', name: 'Dress stitching', price: 450 },
  'డ్రెస్సెస్': { key: 'dress', name: 'Dress stitching', price: 450 },
  'డ్రెస్': { key: 'dress', name: 'Dress stitching', price: 450 },
  'ड्रेस': { key: 'dress', name: 'Dress stitching', price: 450 },
  'ड्रेसेस': { key: 'dress', name: 'Dress stitching', price: 450 },
  'டிரஸ்': { key: 'dress', name: 'Dress stitching', price: 450 },
  'டிரஸ்கள்': { key: 'dress', name: 'Dress stitching', price: 450 },
  'உடைகள்': { key: 'dress', name: 'Dress stitching', price: 450 },
  'blouses': { key: 'blouse', name: 'Blouse stitching', price: 350 },
  'blouse': { key: 'blouse', name: 'Blouse stitching', price: 350 },
  'బ్లౌజులు': { key: 'blouse', name: 'Blouse stitching', price: 350 },
  'బ్లౌజ్': { key: 'blouse', name: 'Blouse stitching', price: 350 },
  'ब्लाउज': { key: 'blouse', name: 'Blouse stitching', price: 350 },
  'பிளவுஸ்கள்': { key: 'blouse', name: 'Blouse stitching', price: 350 },
  'பிளவுஸ்': { key: 'blouse', name: 'Blouse stitching', price: 350 },
  'sarees': { key: 'saree', name: 'Saree work', price: 150 },
  'saree': { key: 'saree', name: 'Saree work', price: 150 },
  'చీరలు': { key: 'saree', name: 'Saree work', price: 150 },
  'చీర': { key: 'saree', name: 'Saree work', price: 150 },
  'साड़ी': { key: 'saree', name: 'Saree work', price: 150 },
  'साड़ियां': { key: 'saree', name: 'Saree work', price: 150 },
  'சேலைகள்': { key: 'saree', name: 'Saree work', price: 150 },
  'சேலை': { key: 'saree', name: 'Saree work', price: 150 },
  'pants': { key: 'pant', name: 'Pant stitching', price: 550 },
  'pant': { key: 'pant', name: 'Pant stitching', price: 550 },
  'ప్యాంట్లు': { key: 'pant', name: 'Pant stitching', price: 550 },
  'ప్యాంట్': { key: 'pant', name: 'Pant stitching', price: 550 },
  'पैंट': { key: 'pant', name: 'Pant stitching', price: 550 },
  'பேண்ட்கள்': { key: 'pant', name: 'Pant stitching', price: 550 },
  'பேண்ட்': { key: 'pant', name: 'Pant stitching', price: 550 },
  'shirts': { key: 'shirt', name: 'Shirt stitching', price: 450 },
  'shirt': { key: 'shirt', name: 'Shirt stitching', price: 450 },
  'షర్టులు': { key: 'shirt', name: 'Shirt stitching', price: 450 },
  'షర్ట్': { key: 'shirt', name: 'Shirt stitching', price: 450 },
  'शर्ट': { key: 'shirt', name: 'Shirt stitching', price: 450 },
  'சட்டைகள்': { key: 'shirt', name: 'Shirt stitching', price: 450 },
  'சட்டை': { key: 'shirt', name: 'Shirt stitching', price: 450 },
  'tops': { key: 'top', name: 'Top stitching', price: 300 },
  'top': { key: 'top', name: 'Top stitching', price: 300 },
  'టాప్': { key: 'top', name: 'Top stitching', price: 300 },
  'టాప్స్': { key: 'top', name: 'Top stitching', price: 300 },
  'टॉप': { key: 'top', name: 'Top stitching', price: 300 },
  'டாப்': { key: 'top', name: 'Top stitching', price: 300 },
};

// The heading a garment gets when its measurements are said one garment at a time ("first blouse", "second dress").
export const GROUP_NAMES = {
  dress: 'Dress', 'డ్రెస్': 'Dress', 'ड्रेस': 'Dress', 'டிரஸ்': 'Dress',
  blouse: 'Blouse', 'బ్లౌజ్': 'Blouse', 'ब्लाउज': 'Blouse', 'பிளவுஸ்': 'Blouse',
  kurti: 'Kurti', 'కుర్తీ': 'Kurti', 'कुर्ती': 'Kurti',
  shirt: 'Shirt', 'షర్ట్': 'Shirt', 'शर्ट': 'Shirt',
  pant: 'Pant', 'ప్యాంట్': 'Pant',
};
export const TOP_WORDS = new Set(['top', 'టాప్', 'కుర్తా', 'कुर्ता', 'टॉप', 'டாப்'].map(normalize));
export const PANT_WORDS = new Set(['pant', 'ప్యాంట్', 'पैंट', 'பேண்ட்', 'bottom', 'బాటమ్', 'ಪ್ಯಾಂಟ್', 'ಬಾಟಮ್'].map(normalize));

// Words that describe a part rather than name it: "neck deep" is the neck, and it is deep.
// A style note is shown as "Neck: (deep)", so the part and how it should be are read apart.
const DESCRIPTORS = new Set([
  'deep', 'round', 'boat', 'square', 'sweetheart', 'keyhole', 'mandarin', 'chinese', 'puff', 'mega', 'bell', 'cap',
  'sleeveless', 'backless', 'umbrella', 'straight', 'plain', 'heavy', 'tight', 'loose', 'high', 'wide', 'narrow', 'long', 'short',
  'డీప్', 'లోతు', 'లోతుగా', 'రౌండ్', 'బోట్', 'పఫ్', 'స్లీవ్‌లెస్', 'అంబ్రెల్లా', 'స్ట్రెయిట్', 'టైట్', 'లూజ్', 'స్క్వేర్',
  'गहरा', 'गहरी', 'डीप', 'राउंड', 'बोट', 'पफ', 'स्लीवलेस', 'अम्ब्रेला', 'टाइट', 'लूज़', 'लूज', 'चौकोर',
  'ஆழமான', 'ஆழம்', 'டீப்', 'ரவுண்ட்', 'போட்', 'பப்', 'ஸ்லீவ்லெஸ்', 'டைட்', 'லூஸ்',
].map(normalize));

// "Back neck deep" -> the part ("Back neck") and how it should be ("deep"). null when it is not that shape.
export function splitStyle(words) {
  const desc = words.filter((w) => DESCRIPTORS.has(normalize(w)));
  const part = words.filter((w) => !DESCRIPTORS.has(normalize(w)));
  return desc.length && part.length ? { part, desc } : null;
}

export const GLUE_WORDS = new Set([
  // Telugu
  'వచ్చేసి', 'వచ్చి', 'వచ్చింది', 'అనేది', 'అని', 'అంటే', 'ఏమో', 'కి', 'కు', 'లో', 'ను', 'ని', 'ది', 'గా',
  'కొరకు', 'కోసం', 'ఉంది', 'ఉన్నది', 'ఉంటది', 'అయింది', 'ఒక', 'oka',
  'ఉండాలి', 'ఉండాలండి', 'ఉండాలిగా', 'ఉండాలిలే', 'ఉండాలట', 'ఉండొచ్చు', 'ఉండాలిని', 'ఉండాలని', 'ఉండాలంట', 'ఉండాలిట',
  'చెయ్యి', 'చేయండి', 'చెయ్యండి', 'చేయి', 'చేయాలి', 'చేసుకో', 'చేసుకోండి',
  'పెట్టు', 'పెట్టండి', 'పెట్టాలి', 'పెట్టండిగా', 'పెట్టుకో', 'పెట్టుకోండి',
  'కావాలి', 'కావాలండి', 'కావాలట', 'తీసుకో', 'తీసుకోండి', 'ఇవ్వండి', 'ఇవ్వు', 'రాయండి', 'రాసుకో',
  'యొక్క', 'లాగా', 'లాగ', 'లాంటి', 'విధంగా', 'కింద',

  // Hindi
  'hai', 'h', 'hain', 'tha', 'thi', 'the', 'ka', 'ki', 'ke', 'ko', 'me', 'mein', 'se', 'par',
  'waala', 'waali', 'waale', 'wala', 'wali', 'wale', 'ek', 'ekdam',
  'होना चाहिए', 'चाहिए', 'चाहिये', 'हो', 'रहेगा', 'रहो', 'रहना',
  'करो', 'करें', 'करना', 'करदो', 'रखो', 'रखिए', 'रखना', 'दो', 'दीजिए', 'देना', 'लगाओ', 'लगाइए', 'लिखो', 'लिखिए', 'ले लो', 'डालो',
  'जैसा', 'जैसे', 'जैसी', 'तरह', 'लिए', 'वास्ते', 'का', 'की', 'के', 'को', 'में', 'से', 'पर', 'है', 'हैं', 'था', 'थी', 'थे',

  // Tamil
  'ஆக', 'ஆன', 'என்று', 'என', 'உடைய', 'இன்', 'இல்', 'க்கு', 'க்காக', 'போல்', 'மாதிரி', 'ஒரு', 'oru',
  'வந்து', 'இருந்து', 'இருக்கு', 'இருக்குது', 'இருந்தது',
  'இருக்க வேண்டும்', 'இருக்கவேண்டும்', 'இருக்கணும்', 'வேண்டும்', 'வேணும்',
  'செய்', 'செய்யுங்கள்', 'பண்ணு', 'பண்ணுங்கள்', 'வை', 'வைங்க', 'வையுங்கள்', 'போடு', 'போடுங்கள்', 'எழுது', 'எழுதுங்கள்', 'கொடு', 'கொடுங்கள்', 'எடு', 'எடுங்கள்',

  // English
  'is', 'was', 'are', 'be', 'should', 'must', 'have', 'has', 'keep', 'put', 'make', 'do', 'set', 'want', 'need',
  'comes', 'come', 'came', 'equals', 'around', 'about', 'roughly', 'nearly', 'at', 'of', 'the', 'a', 'an', 'for', 'to', 'by', 'on', 'with', 'like', 'as',
  // the small words of someone thinking aloud: "and", "now it's", "okay", "ah"
  'and', 'now', 'then', 'so', 'it', 'its', 'it s', 's', 'this', 'that', 'ah', 'uh', 'um', 'hmm', 'ok', 'okay', 'yes', 'well', 'next',
  'లోకి', 'లోకి వచ్చేసరికి', 'వచ్చేసరికి', 'వచ్చేసరికి', 'తీసుకొని', 'తీసుకుని', 'ఇంకా', 'మరి', 'ఇప్పుడు', 'తర్వాత', 'సరే', 'ఆ',
  'अब', 'और', 'फिर', 'तो', 'ठीक', 'अच्छा', 'இப்போ', 'அப்புறம்', 'சரி', 'மற்றும்', 'ಈಗ', 'ಮತ್ತೆ', 'ಸರಿ', 'ಮತ್ತು',
  ...NAME_FILLERS.map(normalize),
]);

const ORDER_START_WORDS = new Set([
  // English
  'order', 'bill',
  // Telugu
  'ఆర్డర్', 'ఆర్డరు', 'బిల్లు',
  // Hindi
  'ऑर्डर', 'आर्डर', 'बिल',
  // Tamil
  'ஆர்டர்', 'பில்',
].map(normalize));

const ORDER_PRE_WORDS = new Set([
  // English
  'next', 'new', 'fresh', 'create', 'another', 'start',
  // Telugu
  'నెక్స్ట్', 'కొత్త', 'మరో', 'ఇంకో', 'తదుపరి',
  // Hindi
  'अगला', 'अगली', 'नया', 'नई', 'दूसरा', 'दूसरी', 'और',
  // Tamil
  'அடுத்த', 'புதிய', 'புது', 'இன்னொரு',
].map(normalize));

export const CLAUSE_BREAKERS = new Set([
  // Telugu
  'వచ్చేసి', 'వచ్చింది', 'అంటే', 'అలాగే', 'మరియు', 'ఇంకా', 'కూడా', 'కాదు', 'కాని',
  // Hindi
  'aur', 'bhi', 'nahi', 'nahin', 'और', 'भी', 'नहीं', 'मगर', 'लेकिन',
  // Tamil
  'illa', 'illai', 'மற்றும்', 'கூட', 'இல்லை', 'ஆனால்',
  // English
  'and', 'plus', 'also', 'then', 'is', 'are', 'was', 'comes', 'equals', 'not',
].map(normalize));

const UPDATE_WORDS = new Set([
  // English
  'update', 'edit', 'modify', 'change', 'add', 'append', 'replace', 'set', 'correct', 'fix',
  // Telugu
  'అప్డేట్', 'మార్చు', 'మార్చండి', 'మార్చాలి', 'చేర్చు', 'చేర్చండి', 'పెట్టు', 'పెట్టండి', 'చేయి', 'చేయండి', 'చెయ్యి', 'చెయ్యండి', 'సవరించు',
  // Hindi
  'अपडेट', 'बदलो', 'बदलें', 'बदलना', 'जोड़ो', 'जोड़ें', 'करो', 'करें', 'करना', 'लगाओ', 'लगाइए', 'डालो', 'रखो',
  // Tamil
  'அப்டேட்', 'மாற்று', 'மாற்றுங்கள்', 'சேர்', 'சேருங்கள்', 'செய்', 'செய்யுங்கள்', 'பண்ணு', 'பண்ணுங்கள்', 'போடு', 'போடுங்கள்', 'வை',
].map(normalize));

const EXTRA_PART_HINTS = new Set([
  // English
  'collar', 'cuff', 'armhole', 'arm', 'wrist', 'pocket', 'pockets', 'hem', 'flare', 'flair', 'yoke', 'slit', 'dot',
  'point', 'dart', 'front', 'back', 'upper', 'lower', 'full', 'half', 'round', 'deep', 'high', 'low', 'elbow', 'ankle',
  'thigh', 'rise', 'inseam', 'outseam', 'crotch', 'bicep', 'belly', 'tummy', 'bust', 'apex', 'blouse', 'kurti', 'shirt',
  'pant', 'churidar', 'lehenga', 'frock', 'saree', 'gown', 'salwar', 'kameez', 'pajama', 'pyjama', 'trouser', 'skirt',
  'knee', 'hand', 'hands',
  // Telugu
  'ఫ్రంట్', 'బ్యాక్', 'కాలర్', 'కఫ్', 'పాకెట్', 'ఆర్మ్', 'మోకాలు', 'మోచేయి', 'నడుం', 'చొక్కా', 'ప్యాంటు', 'హాండ్స్', 'హ్యాండ్స్', 'చేతులు',
  // Hindi
  'कॉलर', 'कफ', 'पॉकेट', 'जेब', 'गला', 'सामने', 'पीछे', 'आस्तीन', 'बाजू', 'हाथ', 'कलाई', 'कोहनी', 'घुटना', 'घुटने', 'कमर', 'छाती', 'कुर्ता', 'कुर्ती', 'ब्लाउज', 'सलवार', 'कमीज', 'पैंट',
  // Tamil
  'காலர்', 'கப்', 'பாக்கெட்', 'கை', 'முழங்கை', 'முழங்கால்', 'மணிக்கட்டு', 'இடுப்பு', 'மார்பு', 'நீளம்', 'பிளவுஸ்', 'குர்த்தி', 'சட்டை', 'பேண்ட்',
]);

// Kannada, for every list above (kept together so the language can be read and corrected in one place).
{
  const kannada = (set, words) => { for (const w of words) set.add(normalize(w)); };
  kannada(UNIT_CM, ['ಸೆಂಟಿಮೀಟರ್', 'ಸೆಂಟಿಮೀಟರ್‌ಗಳು', 'ಸೆಂಟಿಮೀಟರು', 'ಸೆಂಮೀ', 'ಸೆಂ.ಮೀ', 'ಸೆಂ']);
  kannada(UNIT_IN, ['ಇಂಚು', 'ಇಂಚುಗಳು', 'ಇಂಚ್', 'ಅಂಗುಲ']);
  kannada(PHONE_CUES, ['ಫೋನ್', 'ಫೋನು', 'ನಂಬರ್', 'ನಂಬರು', 'ಮೊಬೈಲ್', 'ಸೆಲ್', 'ವಾಟ್ಸಾಪ್']);
  kannada(INTRO_PRE, ['ಕಸ್ಟಮರ್', 'ಗ್ರಾಹಕ', 'ಹೊಸ', 'ನನ್ನ']);
  kannada(INTRO_KEYS, ['ಹೆಸರು']);
  kannada(DATE_CUES, ['ಡೆಲಿವರಿ', 'ರೆಡಿ', 'ತಯಾರ', 'ದಿನಾಂಕ']);
  kannada(STYLE_MODIFIERS, ['ಬೋಟ್', 'ರೌಂಡ್', 'ಪಫ್', 'ಪೈಪಿಂಗ್', 'ಲೈನಿಂಗ್', 'ಜಿಪ್', 'ಪಾಕೆಟ್', 'ಸ್ಲೀವ್‌ಲೆಸ್', 'ಡೀಪ್', 'ಆಳ',
    'ಬ್ಯಾಕ್', 'ಫ್ರಂಟ್', 'ಸೈಡ್', 'ಡಿಸೈನ್', 'ಅಂಬ್ರೆಲಾ', 'ಸ್ಟ್ರೈಟ್', 'ಕಾಲರ್', 'ಕುಚ್ಚು', 'ಹಿಂದೆ', 'ಮುಂದೆ', 'ಹಿಂದಿನ', 'ಮುಂದಿನ']);
  kannada(PRONOUN_FILLERS, ['ಅವನ', 'ಅವಳ', 'ಅವರ', 'ನನ್ನ', 'ನಮ್ಮ', 'ಅದಕ್ಕೆ', 'ಇದಕ್ಕೆ', 'ಅದರ', 'ಇದರ']);
  kannada(FILLER_QUALIFIERS, ['ಸ್ವಲ್ಪ', 'ಏನಾದರೂ', 'ಕೂಡ', 'ಪ್ಲಸ್']);
  kannada(REQUIREMENT_VERBS, ['ಇರಬೇಕು', 'ಬೇಕು', 'ಇಡಬೇಕು', 'ಹಾಕಬೇಕು', 'ಮಾಡಬೇಕು', 'ಹಾಕಿ', 'ಇಡಿ', 'ಇರಲಿ']);
  kannada(EXPLANATION_CUES, ['ಅಂದರೆ', 'andre']);
  kannada(CASE_MARKERS, ['ಗೆ', 'ಅಲ್ಲಿ', 'ವರೆಗೆ', 'ಗಾಗಿ', 'ಇಂದ']);
  kannada(META_SECTION_WORDS, ['ಅಳತೆ', 'ಅಳತೆಗಳು', 'ವಿವರ', 'ವಿವರಗಳು', 'ಸೈಜ್']);
  kannada(TOTAL_QTY_WORDS, ['ಒಟ್ಟು', 'ಟೋಟಲ್']);
  kannada(NUMBER_ONE_WORDS, ['ಒಂದು']);
  kannada(ORDER_INTRO_FILLERS, ['ಸರಿ', 'ನಮಸ್ಕಾರ', 'ಹಲೋ']);
  kannada(ORDER_START_VERBS, ['ತಗೊಳ್ಳಿ', 'ತೆಗೆದುಕೊಳ್ಳಿ', 'ಮಾಡಿ', 'ಮಾಡು', 'ಬರೆಯಿರಿ', 'ಬರೆ', 'ಹಾಕಿ', 'ಶುರು']);
  Object.assign(ORDINAL_MAP, {
    'ಮೊದಲ': 1, 'ಮೊದಲನೇ': 1, 'ಮೊದಲನೆಯ': 1, 'ಒಂದನೇ': 1, 'ಫಸ್ಟ್': 1,
    'ಎರಡನೇ': 2, 'ಎರಡನೆಯ': 2, 'ಸೆಕೆಂಡ್': 2, 'ಮೂರನೇ': 3, 'ಮೂರನೆಯ': 3,
  });
  const garment = (words, def) => { for (const w of words) GARMENT_PLURALS_MAP[normalize(w)] = def; };
  garment(['ಡ್ರೆಸ್', 'ಡ್ರೆಸ್‌ಗಳು', 'ಡ್ರೆಸ್ಸು', 'ಡ್ರೆಸ್ಸುಗಳು'], GARMENT_PLURALS_MAP.dress);
  garment(['ಬ್ಲೌಸ್', 'ಬ್ಲೌಸ್‌ಗಳು', 'ಬ್ಲೌಸು', 'ಬ್ಲೌಸುಗಳು'], GARMENT_PLURALS_MAP.blouse);
  garment(['ಸೀರೆ', 'ಸೀರೆಗಳು'], GARMENT_PLURALS_MAP.saree);
  garment(['ಪ್ಯಾಂಟ್', 'ಪ್ಯಾಂಟ್‌ಗಳು', 'ಪ್ಯಾಂಟು', 'ಪ್ಯಾಂಟುಗಳು'], GARMENT_PLURALS_MAP.pant);
  garment(['ಶರ್ಟ್', 'ಶರ್ಟ್‌ಗಳು', 'ಶರ್ಟು', 'ಶರ್ಟುಗಳು'], GARMENT_PLURALS_MAP.shirt);
  garment(['ಟಾಪ್', 'ಟಾಪ್‌ಗಳು'], GARMENT_PLURALS_MAP.top);
  Object.assign(GROUP_NAMES, { 'ಡ್ರೆಸ್': 'Dress', 'ಬ್ಲೌಸ್': 'Blouse', 'ಕುರ್ತಿ': 'Kurti', 'ಶರ್ಟ್': 'Shirt', 'ಪ್ಯಾಂಟ್': 'Pant' });
  kannada(TOP_WORDS, ['ಟಾಪ್', 'ಕುರ್ತಾ']);
  kannada(PANT_WORDS, ['ಪ್ಯಾಂಟ್', 'ಬಾಟಮ್']);
  kannada(DESCRIPTORS, ['ಡೀಪ್', 'ಆಳ', 'ಆಳವಾಗಿ', 'ರೌಂಡ್', 'ಬೋಟ್', 'ಪಫ್', 'ಸ್ಲೀವ್‌ಲೆಸ್', 'ಅಂಬ್ರೆಲಾ', 'ಸ್ಟ್ರೈಟ್', 'ಟೈಟ್', 'ಲೂಸ್',
    'ಚೌಕ', 'ಬಿಗಿ', 'ಸಡಿಲ']);
  kannada(GLUE_WORDS, ['ಅಂದರೆ', 'ಅಂತ', 'ಗೆ', 'ಅಲ್ಲಿ', 'ಆಗಿ', 'ಇದೆ', 'ಇರಬೇಕು', 'ಇರಲಿ', 'ಮಾಡಿ', 'ಮಾಡು', 'ಮಾಡಬೇಕು', 'ಇಡಿ', 'ಹಾಕಿ',
    'ಹಾಕಬೇಕು', 'ಬೇಕು', 'ತಗೊಳ್ಳಿ', 'ಕೊಡಿ', 'ಬರೆಯಿರಿ', 'ಹಾಗೆ', 'ತರಹ', 'ಕೆಳಗೆ', 'ಒಂದು', 'ondu']);
  kannada(ORDER_START_WORDS, ['ಆರ್ಡರ್', 'ಆರ್ಡರು', 'ಬಿಲ್', 'ಬಿಲ್ಲು']);
  kannada(ORDER_PRE_WORDS, ['ಹೊಸ', 'ಮುಂದಿನ', 'ಇನ್ನೊಂದು', 'ಮತ್ತೊಂದು']);
  kannada(CLAUSE_BREAKERS, ['ಅಂದರೆ', 'ಮತ್ತು', 'ಇನ್ನೂ', 'ಕೂಡ', 'ಅಲ್ಲ', 'ಆದರೆ', 'ಹಾಗೆಯೇ']);
  kannada(UPDATE_WORDS, ['ಅಪ್ಡೇಟ್', 'ಅಪ್‌ಡೇಟ್', 'ಬದಲಾಯಿಸಿ', 'ಬದಲಿಸಿ', 'ಸೇರಿಸಿ', 'ಮಾಡಿ', 'ಹಾಕಿ']);
  for (const w of ['ಫ್ರಂಟ್', 'ಬ್ಯಾಕ್', 'ಕಾಲರ್', 'ಕಫ್', 'ಪಾಕೆಟ್', 'ಆರ್ಮ್', 'ಮೊಣಕಾಲು', 'ಮೊಣಕೈ', 'ಸೊಂಟ', 'ಎದೆ', 'ಉದ್ದ', 'ಭುಜ', 'ತೋಳು',
    'ಕುತ್ತಿಗೆ', 'ಕೈ', 'ಮಣಿಕಟ್ಟು', 'ಹಿಂದೆ', 'ಮುಂದೆ', 'ಹಿಂದಿನ', 'ಮುಂದಿನ']) EXTRA_PART_HINTS.add(w);
}

const K = Object.fromEntries(Object.entries(KEYWORDS).map(([k, v]) => [k, prepare(v)]));
const MEASURE_WORD_PREPARED = MEASURE_FIELDS.map((f) => ({ f, p: K[f] }));
const ITEM_MEAS_STOP = new Set(MEASURE_FIELDS.flatMap((f) => KEYWORDS[f].map(normalize)));
const NON_NAME_WORDS = new Set([
  ...UNIT_CM, ...UNIT_IN, ...PHONE_CUES, ...EXTRA_PART_HINTS, ...UPDATE_WORDS, ...DATE_CUES,
  ...Object.values(KEYWORDS).flat().map(normalize),
]);

const DIGIT_ZEROS = [0x0966, 0x0c66, 0x0be6, 0x0ce6, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0d66];
const CLEAN_PUNC_TRIM = /^[,;:!?"'()[\]{}\-–—/\\|*+=<>“”‘’…।॥.]+|[,;:!?"'()[\]{}\-–—/\\|*+=<>“”‘’…।॥.]+$/g;
const NAME_HONORIFICS = [
  // Telugu
  'గారికి', 'గారిని', 'గారు', 'గారి',
  // Hindi
  'जी', 'साहब', 'साहिब', 'ji',
  // Tamil
  'அவர்கள்', 'அவர்களே', 'சார்',
  // English
  'sir', 'madam', 'mr', 'mrs', 'ms', 'garu', 'gaaru',
  // Kannada
  'ಅವರಿಗೆ', 'ಅವರು', 'ಅವರ', 'ಸರ್', 'ಮೇಡಂ',
];
const TE_ENDINGS = [
  // Telugu
  'కి', 'కు', 'గారికి', 'గారు', 'వ్వు',
  // Hindi
  'को', 'का', 'की', 'के',
  // Tamil
  'க்கு', 'ற்கு', 'இடம்', 'உடைய',
  // Kannada
  'ನಿಗೆ', 'ಳಿಗೆ', 'ಗೆ',
];

function cleanDigitsAndScripts(s) {
  return String(s ?? '').normalize('NFC').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/[०-९౦-౯௦-௯೦-೯০-৯੦-੯૦-૯୦-୯൦-൯]/g, (c) => {
    const cp = c.codePointAt(0);
    return String(cp - DIGIT_ZEROS.find((z) => cp >= z && cp <= z + 9));
  });
}

function splitRawClauses(raw) {
  let s = cleanDigitsAndScripts(raw);
  // Protect Telugu/Latin abbreviated cm units like "సెం.మీ." or "c.m." before splitting sentence periods.
  s = s.replace(/సెం\.\s*మీ\.?/g, 'cm').replace(/ಸೆಂ\.\s*ಮೀ\.?/g, 'cm').replace(/செ\.\s*மீ\.?/g, 'cm').replace(/से[ंं]?\.\s*मी\.?/g, 'cm').replace(/\bc\.\s*m\.?/gi, 'cm');
  // Preserve decimal points inside numbers (34.5) while splitting on sentence periods and dashes.
  // "length 40. Pant ..." ends a sentence too: only a point between two digits is a decimal point.
  s = s.replace(/(?<!\d)\.|\.(?!\d)/g, '\n');
  s = s.replace(/(?<![\d])\s*[,;!?—–।॥\r\n]+\s*|\s*[,;!?—–।॥\r\n]+\s*(?![\d])/g, '\n');
  // Split thousands commas only when not valid Indian/Western grouping; single trailing commas inside text become splits.
  s = s.replace(/,(?!\d{2,3}\b)/g, '\n');
  // Separate digit/letter boundaries ("4cm" -> "4 cm", "9000000004కి" -> "9000000004 కి") while keeping decimals intact.
  s = s.replace(/(\d)([^\d\s.,])/g, '$1 $2').replace(/([^\d\s.,])(\d)/g, '$1 $2');
  return s.split('\n').map((c) => c.trim()).filter(Boolean);
}

function stripUnitPlural(normTok) {
  if (UNIT_CM.has(normTok) || UNIT_IN.has(normTok)) return normTok;
  if (normTok.length > 3 && normTok.endsWith('లు')) return normTok.slice(0, -2);
  if (normTok.length > 3 && normTok.endsWith('lu')) return normTok.slice(0, -2);
  return normTok;
}

function parseUnitToken(normTok) {
  const s = stripUnitPlural(normTok);
  if (UNIT_CM.has(s)) return 'cm';
  if (UNIT_IN.has(s)) return 'in';
  return null;
}

function numberWordValue(t) {
  const w = NUMBER_WORDS.get(t) ?? NUMBER_WORDS.get(stripNukta(t));
  if (w) return w;
  for (const h of HALF_ENDINGS) {
    if (t.length <= h.end.length + 1 || !t.endsWith(h.end)) continue;
    const base = NUMBER_WORDS.get(t.slice(0, -h.end.length) + h.add);
    if (base?.type === 'add' && Number.isInteger(base.v) && base.v < 100) return { type: 'add', v: base.v + 0.5 };
  }
  return null;
}

function tokenizeClauses(raw, correctionsPrepared) {
  const clauses = splitRawClauses(raw);
  const out = [];
  clauses.forEach((clauseText, clauseIdx) => {
    const rawParts = clauseText.split(/\s+/).map((w) => w.replace(CLEAN_PUNC_TRIM, '')).filter(Boolean);
    const items = [];
    for (let i = 0; i < rawParts.length; i++) {
      const r = rawParts[i];
      const n = normalize(r);
      if (!n) continue;
      // Split normalized words if clean punctuation inside (e.g., slash or currency) produced multiple sub-tokens.
      const sub = n.split(' ').filter(Boolean);
      if (sub.length === 1) items.push({ raw: r, norm: sub[0], clause: clauseIdx });
      else for (const s of sub) items.push({ raw: s, norm: s, clause: clauseIdx });
    }
    // Drop Telugu/Hindi filler "ఒక / oka / ek / oru" ONLY when immediately followed by another number < 100 (e.g. "sleeve ఒక 8 cm").
    const cleaned = [];
    for (let i = 0; i < items.length; i++) {
      const cur = items[i];
      const next = items[i + 1];
      if (['ఒక', 'oka', 'ek', 'oru', 'ಒಂದು', 'ondu'].includes(cur.norm) && next) {
        const nextIsDigit = isNum(next.norm) && Number(next.norm) < 100;
        const nextWord = numberWordValue(next.norm);
        const nextIsSmallWord = nextWord?.type === 'add' && nextWord.v < 100;
        if (nextIsDigit || nextIsSmallWord) continue;
      }
      cleaned.push(cur);
    }
    // Group number words per contiguous numeric run inside this clause while keeping original tokens for non-numbers.
    const grouped = groupClauseNumbers(cleaned);
    out.push(...applyClauseCorrections(grouped, correctionsPrepared));
  });
  return out;
}

function groupClauseNumbers(items) {
  const result = [];
  let i = 0;
  while (i < items.length) {
    const cur = items[i];
    const w = numberWordValue(cur.norm);
    const startsNum = isNum(cur.norm) || Boolean(w);
    if (!startsNum) {
      result.push(cur);
      i++;
      continue;
    }
    // Collect maximal run of number/connector words inside the clause.
    let end = i + 1;
    while (end < items.length) {
      const tok = items[end].norm;
      if (isNum(tok) || numberWordValue(tok)) { end++; continue; }
      if (tok === 'and' && ['a', 'half'].includes(items[end + 1]?.norm)) { end += items[end + 1].norm === 'a' && items[end + 2]?.norm === 'half' ? 3 : 2; continue; }
      if (tok === 'and' && numberWordValue(items[end + 1]?.norm)) { end++; continue; }
      if (tok === 'point' && /^\d$/.test(items[end + 1]?.norm ?? '')) { end += 2; continue; }
      break;
    }
    const slice = items.slice(i, end);
    const nums = groupNumbers(slice.map((x) => x.norm));
    if (nums.length === 1 && isNum(nums[0])) {
      result.push({ raw: nums[0], norm: nums[0], clause: cur.clause, fromWords: !isNum(cur.norm) });
    } else if (nums.length === slice.length) {
      for (let k = 0; k < nums.length; k++) {
        result.push({ raw: isNum(nums[k]) ? nums[k] : slice[k].raw, norm: nums[k], clause: cur.clause, fromWords: !isNum(slice[k].norm) });
      }
    } else {
      for (const n of nums) result.push({ raw: n, norm: n, clause: cur.clause, fromWords: true });
    }
    i = end;
  }
  return result;
}

function applyClauseCorrections(items, correctionsPrepared) {
  let out = items;
  for (let round = 0; round < 5; round++) {
    const hit = findKw(out.map((x) => x.norm), correctionsPrepared).find((h) => {
      const nList = out.map((x) => x.norm);
      const after = nList.slice(h.i + h.n, h.i + h.n + 3).findIndex(isNum);
      const before = nList.slice(Math.max(0, h.i - 4), h.i).some((t) => isNum(t) && !/^\d{10}$/.test(t));
      return after >= 0 && before;
    });
    if (!hit) break;
    const nList = out.map((x) => x.norm);
    const n2 = hit.i + hit.n + nList.slice(hit.i + hit.n, hit.i + hit.n + 3).findIndex(isNum);
    let n1 = hit.i - 1;
    while (n1 >= 0 && (!isNum(nList[n1]) || /^\d{10}$/.test(nList[n1]))) n1--;
    if (n1 < 0) break;
    out = [...out.slice(0, n1), out[n2], ...out.slice(n1 + 1, hit.i), ...out.slice(n2 + 1)];
  }
  return out;
}

function extractPhone(tokens, used) {
  // First check joined consecutive digit chunks in the same clause forming a 10-digit mobile number.
  let phone = '';
  for (let i = 0; i < tokens.length; i++) {
    if (used.has(i) || !/^\d+$/.test(tokens[i].norm)) continue;
    // Direct 10-digit or +91 prefixed 12-digit
    const t = tokens[i].norm;
    if (/^[6-9]\d{9}$/.test(t)) {
      phone = t;
      used.add(i);
      markAdjacentPhoneCues(tokens, i, i, used);
      break;
    }
    if (/^91[6-9]\d{9}$/.test(t)) {
      phone = t.slice(2);
      used.add(i);
      markAdjacentPhoneCues(tokens, i, i, used);
      break;
    }
    // Spaced digits like "90009 65325", "900 096 5325", "98 76 54 32 10", or "+91 90009 65325"
    let start = i;
    if (t === '91' && i + 1 < tokens.length && /^\d+$/.test(tokens[i + 1].norm) && tokens[i + 1].clause === tokens[i].clause) start = i + 1;
    let combined = '', j = start;
    while (j < tokens.length && !used.has(j) && tokens[j].clause === tokens[start].clause && /^\d+$/.test(tokens[j].norm) && combined.length < 10) {
      combined += tokens[j].norm;
      j++;
    }
    if (/^[6-9]\d{9}$/.test(combined)) {
      phone = combined;
      for (let k = i; k < j; k++) used.add(k);
      markAdjacentPhoneCues(tokens, i, j - 1, used);
      break;
    }
    // If preceded by explicit phone cue in same clause and 8-12 digits, still capture it.
    if (t.length >= 8 && t.length <= 12 && hasPhoneCueNear(tokens, i)) {
      phone = t.length === 12 && t.startsWith('91') ? t.slice(2) : t;
      used.add(i);
      markAdjacentPhoneCues(tokens, i, i, used);
      break;
    }
  }
  return phone;
}

function hasPhoneCueNear(tokens, idx) {
  for (let k = idx - 1; k >= Math.max(0, idx - 6); k--) {
    if (PHONE_CUES.has(tokens[k].norm)) return true;
  }
  for (let k = idx + 1; k <= Math.min(tokens.length - 1, idx + 4); k++) {
    if (PHONE_CUES.has(tokens[k].norm)) return true;
  }
  return false;
}

function markAdjacentPhoneCues(tokens, fromIdx, toIdx, used) {
  let sawCue = false;
  // Walk backward from phone number across cue words, update words and connector glue
  // even across sentence breaks ("mobile number update చేయి. 9000000003")
  for (let k = fromIdx - 1; k >= Math.max(0, fromIdx - 10); k--) {
    if (used.has(k)) continue;
    const n = tokens[k].norm;
    if (PHONE_CUES.has(n)) {
      sawCue = true;
      used.add(k);
      continue;
    }
    if (UPDATE_WORDS.has(n)) {
      sawCue = true;
      used.add(k);
      continue;
    }
    if (GLUE_WORDS.has(n) || n === 'number' || n === 'no') {
      const hasCueFurtherLeft = tokens.slice(Math.max(0, k - 4), k).some((x) => PHONE_CUES.has(x.norm) || UPDATE_WORDS.has(x.norm));
      if (sawCue || hasCueFurtherLeft) {
        used.add(k);
        continue;
      }
    }
    break;
  }
  // Walk forward for trailing "number" or update words ("9000000003 phone number update kardo")
  for (let k = toIdx + 1; k <= Math.min(tokens.length - 1, toIdx + 6); k++) {
    if (used.has(k)) continue;
    const n = tokens[k].norm;
    if (PHONE_CUES.has(n) || UPDATE_WORDS.has(n) || GLUE_WORDS.has(n)) {
      used.add(k);
    } else {
      break;
    }
  }
}

export function cleanCustomerName(rawWords) {
  const words = [...rawWords];
  while (words.length && NAME_HONORIFICS.includes(normalize(words.at(-1)))) words.pop();
  if (!words.length) return '';
  const normalizeSingle = (w) => {
    let s = w;
    const te = TE_ENDINGS.find((e) => s.endsWith(e) && canon(s.slice(0, -e.length)).length >= 2);
    if (te) s = s.slice(0, -te.length);
    if (s.endsWith('ము') && canon(s.slice(0, -1)).length >= 2) {
      s = s.replace(/ము$/, 'మ్');
    }
    return /^[a-z]/.test(s) ? s[0].toUpperCase() + s.slice(1) : s;
  };
  if (words.length === 1) return normalizeSingle(words[0]);
  return words.map(normalizeSingle).join(' ');
}

function isFieldOrStopWord(normTok) {
  if (isNum(normTok)) return true;
  if (NON_NAME_WORDS.has(normTok)) return true;
  if (NAME_FILLERS.map(normalize).includes(normTok)) return true;
  // Also check Telugu/Tamil stems for measurement fields & services
  if (MEASURE_WORD_PREPARED.some(({ p }) => findKw([normTok], p).length > 0)) return true;
  return false;
}

export function matchExistingCustomer(nameStr, customers) {
  if (!nameStr || !customers?.length) return null;
  const target = canon(nameStr);
  if (target.length < 2) return null;
  const targetTrim = target.replace(/u$/, '');
  let best = null, bestScore = 0;
  for (const c of customers) {
    const full = canon(c.name);
    const first = canon(c.name.split(/\s+/)[0]);
    const fullTrim = full.replace(/u$/, '');
    const firstTrim = first.replace(/u$/, '');
    if (targetTrim === fullTrim || targetTrim === firstTrim) return c;
    const score = Math.max(similarity(target, full), similarity(target, first));
    if (score >= 0.85 && score > bestScore) { bestScore = score; best = c; }
  }
  return best;
}

function extractCustomer(tokens, customers, services, used) {
  const serviceSet = new Set(services.flatMap((s) => prepare(s.keywords).map((p) => p.toks).flat()));
  const isBlockedForName = (tok) => isFieldOrStopWord(tok.norm) || serviceSet.has(tok.norm);

  // 1) Explicit intro cue anywhere: "Customer name is శ్రీరామ్", "పేరు కస్టమర్ పేరు వచ్చేసి శ్రీరామ్", "పేరు శ్రీరామ్"
  for (let i = 0; i < tokens.length; i++) {
    if (used.has(i)) continue;
    const cl = tokens[i].clause;
    const isCueHead = INTRO_PRE.has(tokens[i].norm) || INTRO_KEYS.has(tokens[i].norm);
    if (!isCueHead) continue;
    let j = i, sawKey = INTRO_KEYS.has(tokens[i].norm);
    while (j < tokens.length && !used.has(j) && tokens[j].clause === cl) {
      const n = tokens[j].norm;
      if (INTRO_KEYS.has(n)) { sawKey = true; j++; continue; }
      if (INTRO_PRE.has(n)) { j++; continue; }
      if (sawKey && GLUE_WORDS.has(n)) { j++; continue; }
      break;
    }
    if (!sawKey || j >= tokens.length || used.has(j) || tokens[j].clause !== cl) continue;
    if (isBlockedForName(tokens[j])) {
      // Even if name missing after cue, don't let "Customer name is" turn into a bill field if next clause starts normally.
      for (let k = i; k < j; k++) used.add(k);
      continue;
    }
    const nameRaw = [];
    let k = j;
    while (k < tokens.length && !used.has(k) && tokens[k].clause === cl && nameRaw.length < 2) {
      if (isBlockedForName(tokens[k])) {
        if (NAME_HONORIFICS.includes(tokens[k].norm)) { used.add(k); k++; }
        break;
      }
      nameRaw.push(tokens[k].raw);
      used.add(k);
      k++;
    }
    if (nameRaw.length) {
      for (let p = i; p < j; p++) used.add(p);
      return cleanCustomerName(nameRaw);
    }
  }

  // 2) Implicit customer name at the start of the first clause:
  //    e.g. "Sriram, knee length..." or "Sriram నడుము 4 cm" or "Ravi Kumar chest 38"
  let idx = 0;
  const firstClause = tokens[0]?.clause ?? 0;
  // Skip already-consumed leading tokens (e.g. "update") and leading fillers / honorifics.
  while (idx < tokens.length && tokens[idx].clause === firstClause) {
    const n = tokens[idx].norm;
    if (used.has(idx) || GLUE_WORDS.has(n) || INTRO_PRE.has(n)) { used.add(idx); idx++; continue; }
    break;
  }
  if (idx < tokens.length && !used.has(idx) && tokens[idx].clause === firstClause && !isBlockedForName(tokens[idx])) {
    const nameRaw = [];
    let k = idx;
    while (k < tokens.length && !used.has(k) && tokens[k].clause === firstClause && nameRaw.length < 2) {
      if (isBlockedForName(tokens[k])) {
        if (NAME_HONORIFICS.includes(tokens[k].norm)) { used.add(k); k++; }
        break;
      }
      if (nameRaw.length === 1 && !/^[A-Z]/.test(tokens[k].raw)) {
        // Two lowercase/Telugu words without punctuation: only combine if second matches an existing full customer name!
        const two = `${nameRaw[0]} ${tokens[k].raw}`;
        if (!matchExistingCustomer(two, customers)) break;
      }
      nameRaw.push(tokens[k].raw);
      used.add(k);
      k++;
    }
    if (nameRaw.length) return cleanCustomerName(nameRaw);
  }
  return '';
}

function consumeOrderCues(tokens, used) {
  for (let i = 0; i < Math.min(tokens.length, 12); i++) {
    if (used.has(i)) continue;
    const t0 = tokens[i].norm;
    if (ORDER_START_WORDS.has(t0) || (ORDER_PRE_WORDS.has(t0) && ORDER_START_WORDS.has(tokens[i + 1]?.norm))) {
      const startIdx = ORDER_START_WORDS.has(t0) ? i : i + 1;
      const cl = tokens[startIdx].clause;
      used.add(startIdx);
      // Consume backwards within the same clause (e.g., "Okay, ఒక కొత్త order")
      for (let b = startIdx - 1; b >= 0 && tokens[b].clause === cl; b--) {
        const bn = tokens[b].norm;
        if (ORDER_PRE_WORDS.has(bn) || NUMBER_ONE_WORDS.has(bn) || ORDER_INTRO_FILLERS.has(bn) || GLUE_WORDS.has(bn)) {
          used.add(b);
        } else break;
      }
      // Consume forwards within the same clause (e.g., "order తీసుకో", "order create చెయ్", "order కి names వేయాలి")
      for (let f = startIdx + 1; f < tokens.length && tokens[f].clause === cl; f++) {
        const fn = tokens[f].norm;
        if (ORDER_START_VERBS.has(fn) || GLUE_WORDS.has(fn) || ['name', 'names', 'పేర్లు', 'పేరు', 'नाम', 'பெயர்', 'ಹೆಸರು'].includes(fn)) {
          used.add(f);
        } else break;
      }
      return true;
    }
  }
  return false;
}

export function fieldKeyFor(label) {
  const toks = normalize(label).split(' ').filter(Boolean);
  if (!toks.length) return 'field';
  // If label corresponds purely to one of the 10 standard fields ("నడుము" / "waist", "భుజం" / "shoulder"), share its canonical key.
  for (const { f, p } of MEASURE_WORD_PREPARED) {
    const hits = findKw(toks, p);
    if (hits.length === 1 && hits[0].i === 0 && hits[0].n === toks.length) return f;
    if (hits.length === 1 && toks.length === 2 && ['blouse', 'kurti', 'shirt', 'pant', 'బ్లౌజ్', 'కుర్తీ'].includes(toks[0])) {
      return `${toks[0]}_${f}`;
    }
  }
  // Otherwise preserve normalized compound phrase (e.g. "knee_length", "back_neck_deep") or transliterated canonical key.
  const latin = toks.every((t) => /^[a-z0-9]+$/.test(t));
  if (latin) return toks.join('_');
  const c = canon(toks.join(''));
  return c || toks.join('_');
}

export function formatLabel(rawWords) {
  // Collapse adjacent repeated STT stutter words (e.g. "thread thread" -> "thread")
  const deduped = rawWords.filter((w, idx) => idx === 0 || normalize(w) !== normalize(rawWords[idx - 1]));
  let joined = deduped.join(' ').trim();
  if (!joined) return 'Field';
  joined = joined.replace(/\bనీ\s+నుంచి\b/g, 'Knee నుంచి');
  return /^[a-z]/.test(joined) ? joined[0].toUpperCase() + joined.slice(1) : joined;
}

export function resolveServiceItem({ key = '', name = '', qty = 1 }, services = []) {
  const cleanQty = Math.max(1, Math.min(100, Math.round(Number(qty) || 1)));
  const kNorm = normalize(key || '');
  const nNorm = normalize(name || '');
  const tokens = nNorm.split(' ').filter(Boolean);

  // 1) Explicit key match against shop catalog
  // "Dress" under an older key: the shop's own Dress row, when it has one
  const asDress = name && /dress|డ్రెస్|ड्रेस|டிரஸ்|ಡ್ರೆಸ್/i.test(name) && kNorm === 'churidar' ? services.find((sv) => sv.key === 'dress') : null;
  const byKey = asDress || (kNorm && services.find((sv) => sv.key === kNorm));
  if (byKey) {
    // Preserve clear user/AI display name when specific ("Dress stitching" vs "Churidar stitching")
    const outName = (name && /dress|డ్రెస్|ड्रेस|டிரஸ்|ಡ್ರೆಸ್/i.test(name)) ? 'Dress stitching' : (byKey.name_en || name || byKey.key);
    return { serviceId: byKey.id, key: byKey.key, name: outName, price: byKey.price, qty: cleanQty };
  }

  // 2) Garment plural/common word lookup ("Dress", "Saree", "Blouse")
  for (const tok of [kNorm, ...tokens]) {
    const gDef = GARMENT_PLURALS_MAP[tok];
    if (gDef) {
      const sv = services.find((s) => s.key === gDef.key);
      return { serviceId: sv?.id ?? 99, key: gDef.key, name: gDef.name, price: sv?.price ?? gDef.price, qty: cleanQty };
    }
  }

  // 3) Keyword match against shop catalog (add-ons like Saree fall, pico, embroidery, menswear)
  for (const sv of services) {
    if (nNorm && sv.name_en && normalize(sv.name_en) === nNorm) {
      return { serviceId: sv.id, key: sv.key, name: sv.name_en, price: sv.price, qty: cleanQty };
    }
    if (tokens.length && sv.keywords?.length && findKw(tokens, prepare(sv.keywords)).length > 0) {
      return { serviceId: sv.id, key: sv.key, name: sv.name_en, price: sv.price, qty: cleanQty };
    }
  }

  return {
    serviceId: 99,
    key: kNorm || fieldKeyFor(name || 'item'),
    name: String(name || 'Custom item').trim().slice(0, 60),
    price: 0,
    qty: cleanQty,
  };
}

function extractAdvance(tokens, used) {
  const norms = tokens.map((x) => x.norm);
  let advance = 0;
  for (const h of findKw(norms, K.advance)) {
    const cl = tokens[h.i].clause;
    let found = -1;
    for (let j = h.i + h.n; j < Math.min(tokens.length, h.i + h.n + 4); j++) {
      if (tokens[j].clause !== cl || used.has(j)) break;
      if (isNum(norms[j]) && Number(norms[j]) > 0) { found = j; break; }
    }
    if (found < 0) {
      for (let j = h.i - 1; j >= Math.max(0, h.i - 3); j--) {
        if (tokens[j].clause !== cl || used.has(j)) break;
        if (isNum(norms[j]) && Number(norms[j]) > 0) { found = j; break; }
      }
    }
    if (found >= 0) {
      advance = Math.round(Number(norms[found]));
      for (let k = h.i; k < h.i + h.n; k++) used.add(k);
      used.add(found);
      break;
    }
  }
  return advance;
}

// Three or more numbers said one after another from tokens[idx], with nothing but units between them
// (in this clause, or carrying on into the next): a tailor reading out measurements without naming them.
function bareNumberRun(tokens, idx, used) {
  const cl = tokens[idx].clause;
  const plain = (list) => list.every((t) => isNum(t.norm) || parseUnitToken(t.norm) || GLUE_WORDS.has(t.norm) || TELUGU_PLURAL.has(t.norm));
  const count = (list) => list.filter((t) => isNum(t.norm)).length;
  const rest = [];
  let j = idx;
  for (; j < tokens.length && tokens[j].clause === cl; j++) if (!used.has(j)) rest.push(tokens[j]);
  if (!plain(rest)) return false;
  let n = count(rest);
  while (j < tokens.length && n < 3) {
    const next = [];
    const nextCl = tokens[j].clause;
    for (; j < tokens.length && tokens[j].clause === nextCl; j++) if (!used.has(j)) next.push(tokens[j]);
    if (!next.length) continue;
    if (!plain(next) || !count(next)) break;
    n += count(next);
  }
  return n >= 3;
}

function extractItems(tokens, services, used) {
  const norms = tokens.map((x) => x.norm);
  const items = [];
  const totalDeclaredKeys = new Set();

  // Pass 0: explicit garment counts like "మొత్తం 2 dresses", "total 3 blouses", "2 dress-లు"
  for (let i = 0; i < tokens.length; i++) {
    if (used.has(i)) continue;
    const cl = tokens[i].clause;
    let qtyIdx = -1;
    let totalPrefixIdx = -1;
    if (TOTAL_QTY_WORDS.has(norms[i])) {
      totalPrefixIdx = i;
      if (i + 1 < tokens.length && !used.has(i + 1) && tokens[i + 1].clause === cl && isNum(norms[i + 1])) {
        qtyIdx = i + 1;
      }
    } else if (isNum(norms[i]) && Number(norms[i]) >= 1 && Number(norms[i]) <= 50) {
      qtyIdx = i;
    }
    if (qtyIdx >= 0) {
      const gIdx = qtyIdx + 1;
      if (gIdx < tokens.length && !used.has(gIdx) && tokens[gIdx].clause === cl) {
        const gn = norms[gIdx];
        const gDef = GARMENT_PLURALS_MAP[gn] || GARMENT_PLURALS_MAP[tokens[gIdx].raw.toLowerCase()];
        if (gDef) {
          const qty = Number(norms[qtyIdx]);
          if (totalPrefixIdx >= 0) {
            used.add(totalPrefixIdx);
            totalDeclaredKeys.add(gDef.key);
          }
          used.add(qtyIdx);
          used.add(gIdx);
          let afterIdx = gIdx + 1;
          while (afterIdx < tokens.length && tokens[afterIdx].clause === cl && (TELUGU_PLURAL.has(norms[afterIdx]) || CASE_MARKERS.has(norms[afterIdx]))) {
            used.add(afterIdx);
            afterIdx++;
          }
          const isMeasIntro = afterIdx < tokens.length && tokens[afterIdx].clause === cl && META_SECTION_WORDS.has(norms[afterIdx]);
          if (isMeasIntro) used.add(afterIdx);

          const s = services.find((sv) => sv.key === gDef.key) || { id: 99, key: gDef.key, name_en: gDef.name, price: gDef.price };
          const prev = items.find((x) => x.key === gDef.key);
          if (prev) {
            if (!isMeasIntro && !totalDeclaredKeys.has(gDef.key)) prev.qty += qty;
          } else {
            items.push({ serviceId: s.id, key: gDef.key, name: gDef.name, price: s.price || gDef.price, qty });
          }
        }
      }
    }
  }

  // Pass 0.5: paired standalone garments joined with connector in non-measurement clauses ("చీర plus blouse కూడా")
  for (let i = 0; i < tokens.length; i++) {
    if (used.has(i)) continue;
    const cl = tokens[i].clause;
    const clIdx = [];
    for (let j = i; j < tokens.length && tokens[j].clause === cl; j++) clIdx.push(j);
    const hasNumInClause = clIdx.some((j) => isNum(norms[j]) || ITEM_MEAS_STOP.has(norms[j]));
    if (!hasNumInClause && GARMENT_PLURALS_MAP[norms[i]]) {
      const nextMeaningful = clIdx.filter((j) => !GLUE_WORDS.has(norms[j]) && !FILLER_QUALIFIERS.has(norms[j]) && !CLAUSE_BREAKERS.has(norms[j]) && !CASE_MARKERS.has(norms[j]));
      // "Top." and then its measurements is a heading for them; "a top" is one more garment
      const whole = tokens.map((t, j) => j).filter((j) => tokens[j].clause === cl);
      const heading = nextMeaningful.length === 1 && (TOP_WORDS.has(norms[i]) || PANT_WORDS.has(norms[i]))
        && !whole.some((j) => NUMBER_ONE_WORDS.has(norms[j]))
        && tokens.some((t, j) => t.clause === cl + 1 && !used.has(j) && isNum(t.norm));
      if (!heading && nextMeaningful.every((j) => Boolean(GARMENT_PLURALS_MAP[norms[j]]))) {
        for (const j of nextMeaningful) {
          const gDef = GARMENT_PLURALS_MAP[norms[j]];
          used.add(j);
          if (!items.some((x) => x.key === gDef.key)) {
            const s = services.find((sv) => sv.key === gDef.key) || { id: 99, key: gDef.key, name_en: gDef.name, price: gDef.price };
            items.push({ serviceId: s.id, key: gDef.key, name: gDef.name, price: s.price || gDef.price, qty: 1 });
          }
        }
      }
    }
  }

  const hits = [];
  for (const s of services) {
    for (const h of findKw(norms, prepare(s.keywords))) hits.push({ s, h });
  }
  hits.sort((a, b) => a.h.i - b.h.i || b.h.n - a.h.n);
  const consumed = new Set();
  for (const { s, h } of hits) {
    if ([...Array(h.n).keys()].some((k) => used.has(h.i + k) || consumed.has(h.i + k))) continue;
    const cl = tokens[h.i].clause;
    const before = h.i > 0 && !used.has(h.i - 1) && tokens[h.i - 1].clause === cl && isNum(norms[h.i - 1]) ? h.i - 1 : -1;
    const afterNum = h.i + h.n < tokens.length && !used.has(h.i + h.n) && tokens[h.i + h.n].clause === cl && isNum(norms[h.i + h.n]) ? h.i + h.n : -1;
    const nextIsMeas = h.i + h.n < tokens.length && tokens[h.i + h.n].clause === cl && (ITEM_MEAS_STOP.has(norms[h.i + h.n]) || EXTRA_PART_HINTS.has(norms[h.i + h.n]));
    // Only treat as billed item if qty spoken, addon kind, or followed by stitching keyword (not compound "blouse length 14").
    // "blouse 4, 5, 34": numbers said one after another are the tailor's own measurements, not four blouses.
    const run = afterNum >= 0 && bareNumberRun(tokens, afterNum, used);
    // "a dress", "an umbrella top": one of them
    const article = h.i > 0 && !used.has(h.i - 1) && tokens[h.i - 1].clause === cl && ['a', 'an'].includes(norms[h.i - 1]) ? h.i - 1 : -1;
    const hasQty = before >= 0 || article >= 0 || run
      || (afterNum >= 0 && Number(norms[afterNum]) >= 1 && Number(norms[afterNum]) <= 20 && !ITEM_MEAS_STOP.has(norms[afterNum + 1] ?? ''));
    const nextTok = norms[h.i + h.n] ?? '';
    const explicitStitch = ['stitching', 'stitch', 'కుట్టు', 'సందడి', 'సెలాయి', 'कुट्टु', 'सिलाई', 'தையல்', 'ಹೊಲಿಗೆ'].some((w) => nextTok.includes(w) || (tokens[h.i + h.n]?.raw ?? '').includes(w));
    if (!hasQty && s.kind !== 'addon' && !explicitStitch) continue;
    if (nextIsMeas && !hasQty) continue;

    let qty = 1;
    if (before >= 0 && Number.isInteger(Number(norms[before])) && Number(norms[before]) <= 100) {
      qty = Number(norms[before]);
      used.add(before);
    } else if (article >= 0) {
      used.add(article);
    } else if (!run && afterNum >= 0 && Number.isInteger(Number(norms[afterNum])) && Number(norms[afterNum]) <= 20) {
      qty = Number(norms[afterNum]);
      used.add(afterNum);
    }
    for (let k = h.i; k < h.i + h.n; k++) { used.add(k); consumed.add(k); }
    if (explicitStitch) used.add(h.i + h.n);
    if (h.i > 0 && ['saree', 'చీర', 'साड़ी', 'சேலை', 'ಸೀರೆ'].includes(norms[h.i - 1])) {
      used.add(h.i - 1);
    }
    const prev = items.find((x) => x.serviceId === s.id);
    if (prev) prev.qty += qty;
    else items.push({ serviceId: s.id, key: s.key, name: s.name_en, price: s.price, qty });
  }
  return items;
}

export function upsertField(fields, next) {
  const catKey = next.category ? `_${fieldKeyFor(next.category)}` : '';
  const subKey = next.subCategory ? `_${fieldKeyFor(next.subCategory)}` : '';
  const key = `${next.key}${catKey}${subKey}`;
  const item = { ...next, key };

  // Don't add stutters or duplicates of already captured landmark / note values (e.g. "అరిచేయి" when "అరిచేయి దాకా" exists)
  if (item.isNote && (!item.value || item.value === 'Yes') && fields.some((f) => f.value && typeof f.value === 'string' && (f.value === item.label || f.value.includes(item.label)))) {
    return;
  }

  const idx = fields.findIndex((f) => f.key === item.key);
  if (idx >= 0) {
    // Only overwrite a populated value if the new one actually has a value (never wipe "4" with a trailing stutter fragment).
    if (item.value === '' && fields[idx].value !== '') return;
    fields[idx] = {
      ...fields[idx],
      label: item.value !== '' ? item.label : fields[idx].label,
      value: item.value !== '' ? item.value : fields[idx].value,
      unit: item.unit || fields[idx].unit,
      category: item.category || fields[idx].category,
      subCategory: item.subCategory || fields[idx].subCategory,
      isNote: item.isNote ?? fields[idx].isNote,
    };
    return;
  }
  fields.push(item);
}

function matchCategoryAndSubcategory(words, usedIdx = [], used = null, { allowEmptyAfterSub = false } = {}) {
  let category = null;
  let subCategory = null;

  if (words.length >= 2) {
    const w0 = normalize(words[0]);
    const w1 = normalize(words[1]);
    const ord0 = ORDINAL_MAP[w0];
    const isGarment1 = ['dress', 'blouse', 'kurti', 'pant', 'డ్రెస్', 'బ్లౌజ్', 'కుర్తీ', 'ప్యాంట్', 'ड्रेस', 'ब्लाउज', 'டிரஸ்', 'ಡ್ರೆಸ್', 'ಬ್ಲೌಸ್', 'ಕುರ್ತಿ', 'ಪ್ಯಾಂಟ್'].includes(w1);
    if (ord0 && isGarment1) {
      category = `${GROUP_NAMES[w1] ?? 'Dress'} ${ord0}`;
      if (used && usedIdx.length >= 2) { used.add(usedIdx.shift()); used.add(usedIdx.shift()); }
      words.splice(0, 2);
    } else if (['dress', 'blouse', 'kurti', 'డ్రెస్', 'బ్లౌజ్', 'కుర్తీ', 'ಡ್ರೆಸ್', 'ಬ್ಲೌಸ್', 'ಕುರ್ತಿ'].includes(w0) && isNum(w1)) {
      category = `${GROUP_NAMES[w0] ?? 'Dress'} ${w1}`;
      if (used && usedIdx.length >= 2) { used.add(usedIdx.shift()); used.add(usedIdx.shift()); }
      words.splice(0, 2);
    }
  }

  if (words.length >= 1) {
    const s0 = normalize(words[0]);
    // "top length 15" is one measurement, in any language (Tamil and Telugu keywords are stems, so they are matched as keywords)
    const w1n = words.length > 1 ? normalize(words[1]) : '';
    const isCompoundMeasure = Boolean(w1n) && (ITEM_MEAS_STOP.has(w1n) || MEASURE_WORD_PREPARED.some(({ p }) => findKw([w1n], p).length > 0));
    if (!isCompoundMeasure && ['top', 'టాప్', 'కుర్తా', 'कुर्ता', 'டாப்', 'ಟಾಪ್', 'ಕುರ್ತಾ'].includes(s0)) {
      subCategory = 'Top';
      if (words.length > 1 || allowEmptyAfterSub) {
        if (used && usedIdx.length >= 1) used.add(usedIdx.shift());
        words.shift();
      }
    } else if (!isCompoundMeasure && ['pant', 'ప్యాంట్', 'पैंट', 'பேண்ட்', 'bottom', 'బాటమ్', 'ಪ್ಯಾಂಟ್', 'ಬಾಟಮ್'].includes(s0)) {
      subCategory = 'Pant';
      if (words.length > 1 || allowEmptyAfterSub) {
        if (used && usedIdx.length >= 1) used.add(usedIdx.shift());
        words.shift();
      }
    }
  }

  // Strip possessive markers and pronouns
  while (words.length > 1 && (
    GLUE_WORDS.has(normalize(words[0]))
    || PRONOUN_FILLERS.has(normalize(words[0]))
    || GENITIVE_MARKERS.has(normalize(words[0]))
  )) {
    if (used && usedIdx.length) used.add(usedIdx.shift());
    words.shift();
  }

  return { category, subCategory };
}

function extractFields(tokens, used) {
  const fields = [];
  const usedUnits = [];
  const clauseCategory = new Map();
  const clauseSubCategory = new Map();

  // Clause-by-clause container & declaration pre-pass
  const clauseMap = new Map();
  for (let i = 0; i < tokens.length; i++) {
    const cl = tokens[i].clause;
    if (!clauseMap.has(cl)) clauseMap.set(cl, []);
    clauseMap.get(cl).push(i);
  }

  for (const [cl, indices] of clauseMap.entries()) {
    const unUsedIndices = indices.filter((idx) => !used.has(idx));
    if (!unUsedIndices.length) continue;
    const clNorms = unUsedIndices.map((idx) => tokens[idx].norm);

    // 1) Explicit category/subcategory declaration: "pant అనేది ఒక sub category", "top is a sub category"
    const hasCategoryWord = clNorms.some((n) => ['category', 'subcategory', 'విభాగం', 'వర్గం'].some((w) => n.includes(w)));
    if (hasCategoryWord) {
      if (clNorms.some((n) => ['pant', 'ప్యాంట్', 'पैंट', 'பேண்ட்', 'bottom', 'బాటమ్', 'ಪ್ಯಾಂಟ್', 'ಬಾಟಮ್'].includes(n))) {
        clauseSubCategory.set(cl, 'Pant');
      } else if (clNorms.some((n) => ['top', 'టాప్', 'కుర్తా', 'कुर्ता', 'ಟಾಪ್', 'ಕುರ್ತಾ'].includes(n))) {
        clauseSubCategory.set(cl, 'Top');
      }
      for (const idx of unUsedIndices) used.add(idx);
      continue;
    }

    // 2) Heading-only container clause like "Pant కింద", "Under pant", "Top కింద"
    if (clNorms.length <= 3 && clNorms.some((n) => ['pant', 'ప్యాంట్', 'पैंट', 'பேண்ட்', 'ಪ್ಯಾಂಟ್'].includes(n))
      && clNorms.some((n) => ['కింద', 'లో', 'under', 'in', 'के नीचे', 'ಕೆಳಗೆ'].includes(n))) {
      clauseSubCategory.set(cl, 'Pant');
      for (const idx of unUsedIndices) used.add(idx);
      continue;
    }

    // 3) Leading garment/category intro before measurements in same clause ("First dress-కి top వచ్చేసి నడుము 4 cm")
    const ord = ORDINAL_MAP[clNorms[0]];
    const isG = clNorms[1] && ['dress', 'blouse', 'kurti', 'pant', 'డ్రెస్', 'బ్లౌజ్', 'కుర్తీ', 'ప్యాంట్', 'ड्रेस', 'ब्लाउज', 'டிரஸ்', 'ಡ್ರೆಸ್', 'ಬ್ಲೌಸ್', 'ಕುರ್ತಿ', 'ಪ್ಯಾಂಟ್'].includes(clNorms[1]);
    if (ord && isG) {
      clauseCategory.set(cl, `${GROUP_NAMES[clNorms[1]] ?? 'Dress'} ${ord}`);
      let k = 2;
      while (k < unUsedIndices.length && (GLUE_WORDS.has(clNorms[k]) || CASE_MARKERS.has(clNorms[k]) || GENITIVE_MARKERS.has(clNorms[k]))) k++;
      const meta = k + 1 < unUsedIndices.length && META_SECTION_WORDS.has(clNorms[k + 1]);
      if (k < unUsedIndices.length && (TOP_WORDS.has(clNorms[k]) || PANT_WORDS.has(clNorms[k]))
        && (k + 1 >= unUsedIndices.length || CLAUSE_BREAKERS.has(clNorms[k + 1]) || meta)) {
        clauseSubCategory.set(cl, TOP_WORDS.has(clNorms[k]) ? 'Top' : 'Pant');
        for (let m = 0; m <= k + (meta ? 1 : 0); m++) used.add(unUsedIndices[m]);
      } else {
        used.add(unUsedIndices[0]);
        used.add(unUsedIndices[1]);
      }
      continue;
    }

    // 4) A part named as a heading for what follows: "Top measurements వచ్చేసి నడుము 5 cm", "Top వచ్చేసి ...", "Pant."
    //    ("top length 15" is one measurement, and is left alone)
    let p = 0;
    // a sentence may open with "and" / "then": that word is not the heading
    while (p < clNorms.length && (GLUE_WORDS.has(clNorms[p]) || PRONOUN_FILLERS.has(clNorms[p])) && (p === 0 || !CLAUSE_BREAKERS.has(clNorms[p]))) p++;
    if (p < clNorms.length && (TOP_WORDS.has(clNorms[p]) || PANT_WORDS.has(clNorms[p]))) {
      const nx = clNorms[p + 1];
      const meta = nx !== undefined && META_SECTION_WORDS.has(nx);
      const breaker = nx !== undefined && CLAUSE_BREAKERS.has(nx) && !isNum(clNorms[p + 2] ?? '');
      // "pant లో వచ్చేసి height 5": "in the pant" opens that part, whatever is measured next
      const inside = nx !== undefined && ['లో', 'కింద', 'में', 'ல்', 'ನಲ್ಲಿ'].map(normalize).includes(nx)
        && !isNum(clNorms.slice(p + 2).find((w) => !GLUE_WORDS.has(w) && !CLAUSE_BREAKERS.has(w)) ?? ''); // "top లో 15" is a bare number, left as it is
      if (nx === undefined || meta || breaker || inside) {
        clauseSubCategory.set(cl, TOP_WORDS.has(clNorms[p]) ? 'Top' : 'Pant');
        for (let m = 0; m <= p + (meta || inside ? 1 : 0); m++) used.add(unUsedIndices[m]);
      }
    }
  }

  const getCategoryForClause = (cl) => {
    let cat = null;
    for (let c = 0; c <= cl; c++) {
      if (clauseCategory.has(c)) cat = clauseCategory.get(c);
    }
    return cat;
  };

  const getSubCategoryForClause = (cl) => {
    // "Top" or "Pant" belongs to the garment it was said under: a new garment starts without one
    let sub = null;
    for (let c = 0; c <= cl; c++) {
      if (clauseCategory.has(c)) sub = null;
      if (clauseSubCategory.has(c)) sub = clauseSubCategory.get(c);
    }
    return sub;
  };

  // Pass 1: numbered measurements / values anywhere in remaining tokens.
  for (let k = 0; k < tokens.length; k++) {
    if (used.has(k) || !isNum(tokens[k].norm)) continue;
    // Skip accidental 1 filler if immediately before a bigger number in the same clause ("1 8").
    if (Number(tokens[k].norm) === 1 && k + 1 < tokens.length && !used.has(k + 1)
      && tokens[k + 1].clause === tokens[k].clause && isNum(tokens[k + 1].norm) && Number(tokens[k + 1].norm) > 1) {
      used.add(k);
      continue;
    }
    const cl = tokens[k].clause;
    let unit = '';
    if (k + 1 < tokens.length && !used.has(k + 1) && tokens[k + 1].clause === cl) {
      const u = parseUnitToken(tokens[k + 1].norm);
      if (u) {
        unit = u;
        usedUnits.push(u);
        used.add(k + 1);
        if (k + 2 < tokens.length && !used.has(k + 2) && tokens[k + 2].clause === cl && TELUGU_PLURAL.has(tokens[k + 2].norm)) {
          used.add(k + 2);
        }
      }
    }

    // Collect label tokens BEFORE k within the same clause.
    let j = k - 1;
    while (j >= 0 && !used.has(j) && tokens[j].clause === cl && GLUE_WORDS.has(tokens[j].norm)) {
      used.add(j);
      j--;
    }
    const revRaw = [];
    const revIndices = [];
    while (j >= 0 && !used.has(j) && tokens[j].clause === cl && !isNum(tokens[j].norm)) {
      if (CLAUSE_BREAKERS.has(tokens[j].norm) || parseUnitToken(tokens[j].norm)) {
        if (revRaw.length > 0) break; // stops cleanly at connector before this label ("knee length వచ్చేసి [sleeve] 4 cm")
        used.add(j);
        j--;
        continue;
      }
      revRaw.push(tokens[j].raw);
      revIndices.push(j);
      j--;
    }
    // Trim leading non-semantic fillers, pronouns, and genitive markers from the front of the label
    const labelRaw = revRaw.reverse();
    const labelIdx = revIndices.reverse();
    while (labelRaw.length > 1 && (
      GLUE_WORDS.has(normalize(labelRaw[0]))
      || PRONOUN_FILLERS.has(normalize(labelRaw[0]))
      || GENITIVE_MARKERS.has(normalize(labelRaw[0]))
    )) {
      used.add(labelIdx.shift());
      labelRaw.shift();
    }

    // Fallback: number-before-label ("34 chest") only if no label tokens preceded the number
    if (!labelRaw.length) {
      let r = k + 1 + (unit ? 1 : 0);
      if (r < tokens.length && !used.has(r) && tokens[r].clause === cl && TELUGU_PLURAL.has(tokens[r].norm)) r++;
      if (r < tokens.length && !used.has(r) && tokens[r].clause === cl && !isNum(tokens[r].norm) && !GLUE_WORDS.has(tokens[r].norm)) {
        labelRaw.push(tokens[r].raw);
        used.add(r);
      }
    }

    for (const ix of labelIdx) used.add(ix);
    used.add(k);

    const catInfo = matchCategoryAndSubcategory(labelRaw, labelIdx, used);
    if (catInfo.category) clauseCategory.set(cl, catInfo.category);
    if (catInfo.subCategory) clauseSubCategory.set(cl, catInfo.subCategory);

    // "Measurements వచ్చి top ఏమో 5 cm": only the part is named, not a measurement, so the number is
    // a bare one under that part.
    if (labelRaw.length && labelRaw.every((w) => { const n = normalize(w); return META_SECTION_WORDS.has(n) || GLUE_WORDS.has(n) || TOP_WORDS.has(n) || PANT_WORDS.has(n); })) {
      labelRaw.length = 0;
    }

    // Numbers said with no name ("4, 5, 34"): a tailor reading the tape aloud. They are kept together,
    // in the order said, as one note under the garment they were said for; nothing is guessed about which is which.
    if (!labelRaw.length) {
      const category = getCategoryForClause(cl);
      const subCategory = getSubCategoryForClause(cl);
      const note = fields.find((f) => f.kind === 'numbers' && f.category === category && f.subCategory === subCategory);
      // a lone "1" is a stray from "one order", never a measurement
      const nextIsNum = tokens.slice(k + 1).find((t, off) => !used.has(k + 1 + off));
      if (Number(tokens[k].norm) === 1 && !note && !(nextIsNum && isNum(nextIsNum.norm))) continue;
      if (note) {
        note.value += `, ${tokens[k].norm}`;
        if (unit) note.units.add(unit);
      } else {
        const catKey = category ? `_${fieldKeyFor(category)}` : '';
        const subKey = subCategory ? `_${fieldKeyFor(subCategory)}` : '';
        fields.push({
          key: `numbers${catKey}${subKey}`, label: 'Numbers', value: tokens[k].norm, unit: '', category, subCategory,
          isNote: true, kind: 'numbers', units: new Set(unit ? [unit] : []), pos: k,
        });
      }
      continue;
    }

    const label = formatLabel(labelRaw);
    const key = fieldKeyFor(label);
    upsertField(fields, {
      key,
      label,
      value: tokens[k].norm,
      unit,
      category: getCategoryForClause(cl),
      subCategory: getSubCategoryForClause(cl),
      pos: labelIdx[0] ?? k,
    });
  }

  // Pass 1.5: Qualitative / descriptive landmark measurements across all 4 languages
  // 1) English prepositions: "up to", "upto", "till", "until", "down to" (landmark comes AFTER preposition)
  // 2) Indian postpositions: "దాకా", "వరకు", "तक", "तलक", "வரை", "வரையிலும்" (landmark comes BEFORE postposition)
  const POST_DESCRIPTIVE_CUES = new Set(['దాకా', 'వరకు', 'तक', 'तलक', 'வரை', 'வரையிலும்', 'மட்டும்', 'ವರೆಗೆ', 'ತನಕ'].map(normalize));
  const PRE_DESCRIPTIVE_CUES = new Set(['till', 'until', 'upto'].map(normalize));

  for (let k = 0; k < tokens.length; k++) {
    if (used.has(k)) continue;
    const cl = tokens[k].clause;

    const isTwoWordPre = (tokens[k].norm === 'up' || tokens[k].norm === 'down') && tokens[k + 1]?.norm === 'to' && tokens[k + 1]?.clause === cl;
    const isOneWordPre = PRE_DESCRIPTIVE_CUES.has(tokens[k].norm);
    const isPost = POST_DESCRIPTIVE_CUES.has(tokens[k].norm);

    if (isTwoWordPre || isOneWordPre) {
      const cueLen = isTwoWordPre ? 2 : 1;
      const cueText = isTwoWordPre ? `${tokens[k].raw} ${tokens[k + 1].raw}` : tokens[k].raw;
      let lmIdx = k + cueLen;
      while (lmIdx < tokens.length && !used.has(lmIdx) && tokens[lmIdx].clause === cl && GLUE_WORDS.has(tokens[lmIdx].norm)) {
        used.add(lmIdx);
        lmIdx++;
      }
      if (lmIdx >= tokens.length || used.has(lmIdx) || tokens[lmIdx].clause !== cl || isNum(tokens[lmIdx].norm)) continue;

      const landmarkRaw = tokens[lmIdx].raw;
      const targetValue = `${cueText} ${landmarkRaw}`;
      for (let c = 0; c < cueLen; c++) used.add(k + c);
      used.add(lmIdx);

      let after = lmIdx + 1;
      while (after < tokens.length && !used.has(after) && tokens[after].clause === cl && GLUE_WORDS.has(tokens[after].norm)) {
        used.add(after);
        after++;
      }

      let j = k - 1;
      const revRaw = [];
      const revIndices = [];
      while (j >= 0 && !used.has(j) && tokens[j].clause === cl) {
        if (CLAUSE_BREAKERS.has(tokens[j].norm) || parseUnitToken(tokens[j].norm)) {
          if (revRaw.length > 0) break;
          used.add(j);
          j--;
          continue;
        }
        if (!GLUE_WORDS.has(tokens[j].norm)) {
          revRaw.push(tokens[j].raw);
          revIndices.push(j);
        } else {
          used.add(j);
        }
        j--;
      }
      for (const ix of revIndices) used.add(ix);

      const labelRaw = revRaw.reverse();
      const labelIdx = revIndices.reverse();
      const catInfo = matchCategoryAndSubcategory(labelRaw, labelIdx, used);
      if (catInfo.category) clauseCategory.set(cl, catInfo.category);
      if (catInfo.subCategory) clauseSubCategory.set(cl, catInfo.subCategory);

      const label = labelRaw.length ? formatLabel(labelRaw) : 'Descriptive Note';
      const key = fieldKeyFor(label);
      upsertField(fields, {
        key,
        label,
        value: targetValue,
        unit: '',
        category: getCategoryForClause(cl),
        subCategory: getSubCategoryForClause(cl),
        isNote: true,
        pos: revIndices[0] ?? k,
      });
      continue;
    }

    if (isPost) {
      let lmIdx = k - 1;
      while (lmIdx >= 0 && !used.has(lmIdx) && tokens[lmIdx].clause === cl && GLUE_WORDS.has(tokens[lmIdx].norm)) {
        used.add(lmIdx);
        lmIdx--;
      }
      if (lmIdx < 0 || used.has(lmIdx) || tokens[lmIdx].clause !== cl || isNum(tokens[lmIdx].norm)) continue;

      const landmarkRaw = tokens[lmIdx].raw;
      const targetValue = `${landmarkRaw} ${tokens[k].raw}`;
      used.add(lmIdx);
      used.add(k);

      let after = k + 1;
      while (after < tokens.length && !used.has(after) && tokens[after].clause === cl && GLUE_WORDS.has(tokens[after].norm)) {
        used.add(after);
        after++;
      }

      let j = lmIdx - 1;
      const revRaw = [];
      const revIndices = [];
      while (j >= 0 && !used.has(j) && tokens[j].clause === cl) {
        if (CLAUSE_BREAKERS.has(tokens[j].norm) || parseUnitToken(tokens[j].norm)) {
          if (revRaw.length > 0) break;
          used.add(j);
          j--;
          continue;
        }
        if (!GLUE_WORDS.has(tokens[j].norm)) {
          revRaw.push(tokens[j].raw);
          revIndices.push(j);
        } else {
          used.add(j);
        }
        j--;
      }
      for (const ix of revIndices) used.add(ix);

      const labelRaw = revRaw.reverse();
      const labelIdx = revIndices.reverse();
      const catInfo = matchCategoryAndSubcategory(labelRaw, labelIdx, used);
      if (catInfo.category) clauseCategory.set(cl, catInfo.category);
      if (catInfo.subCategory) clauseSubCategory.set(cl, catInfo.subCategory);

      const label = labelRaw.length ? formatLabel(labelRaw) : 'Descriptive Note';
      const key = fieldKeyFor(label);
      upsertField(fields, {
        key,
        label,
        value: targetValue,
        unit: '',
        category: getCategoryForClause(cl),
        subCategory: getSubCategoryForClause(cl),
        isNote: true,
        pos: revIndices[0] ?? lmIdx,
      });
    }
  }

  // Pass 2: unclaimed phrases left in any clause (e.g., "knee length" before "వచ్చేసి sleeve 4 cm", or qualitative notes "boat neck")
  let i = 0;
  while (i < tokens.length) {
    if (used.has(i) || GLUE_WORDS.has(tokens[i].norm) || CLAUSE_BREAKERS.has(tokens[i].norm) || parseUnitToken(tokens[i].norm) || TELUGU_PLURAL.has(tokens[i].norm)) {
      used.add(i);
      i++;
      continue;
    }
    const cl = tokens[i].clause;
    const span = [];
    const firstPos = i;
    while (i < tokens.length && !used.has(i) && tokens[i].clause === cl && !CLAUSE_BREAKERS.has(tokens[i].norm)) {
      if (!parseUnitToken(tokens[i].norm) && !TELUGU_PLURAL.has(tokens[i].norm)) span.push(tokens[i]);
      used.add(i);
      i++;
    }
    while (span.length && (
      GLUE_WORDS.has(span[0].norm)
      || PRONOUN_FILLERS.has(span[0].norm)
      || GENITIVE_MARKERS.has(span[0].norm)
      || FILLER_QUALIFIERS.has(span[0].norm)
    )) span.shift();
    while (span.length && (
      GLUE_WORDS.has(span.at(-1).norm)
      || REQUIREMENT_VERBS.has(span.at(-1).norm)
      || FILLER_QUALIFIERS.has(span.at(-1).norm)
    )) span.pop();
    if (!span.length) continue;

    // Never convert pure metadata commands (e.g. "mobile number update చేయి", "phone number update kardo") into dummy fields
    const isMetaCommand = span.every((x) =>
      PHONE_CUES.has(x.norm) || UPDATE_WORDS.has(x.norm) || GLUE_WORDS.has(x.norm) || ORDER_START_WORDS.has(x.norm) || ORDER_PRE_WORDS.has(x.norm)
    );
    if (isMetaCommand) continue;

    // Strip internal conversational filler words (e.g. "కొంచెం ఏదైనా") and verbs from style labels
    const cleanedSpan = span.filter((x, sIdx) => {
      if (sIdx === 0) return true;
      if (FILLER_QUALIFIERS.has(x.norm) || REQUIREMENT_VERBS.has(x.norm)) return false;
      return true;
    });
    if (!cleanedSpan.length) continue;

    // Check if the immediately following clause explains this style note (e.g. ", అంటే threads like structure పెట్టాలి")
    let explanationVal = null;
    let nextIdx = i;
    while (nextIdx < tokens.length && tokens[nextIdx].clause === cl + 1) {
      if (EXPLANATION_CUES.has(tokens[nextIdx].norm)) {
        const explTokens = [];
        let e = nextIdx + 1;
        while (e < tokens.length && tokens[e].clause === cl + 1) {
          if (!REQUIREMENT_VERBS.has(tokens[e].norm)) {
            explTokens.push(tokens[e]);
          }
          used.add(e);
          e++;
        }
        used.add(nextIdx);
        while (explTokens.length && GLUE_WORDS.has(explTokens[0].norm)) explTokens.shift();
        while (explTokens.length && GLUE_WORDS.has(explTokens.at(-1).norm)) explTokens.pop();
        if (explTokens.length) explanationVal = explTokens.map((x) => x.raw).join(' ');
        break;
      }
      nextIdx++;
    }

    const rawWords = cleanedSpan.map((x) => x.raw);
    const catInfo = matchCategoryAndSubcategory(rawWords, [], null, { allowEmptyAfterSub: true });
    if (catInfo.category) clauseCategory.set(cl, catInfo.category);
    if (catInfo.subCategory) clauseSubCategory.set(cl, catInfo.subCategory);

    // Strip leading "Dress యొక్క / Shirt का / Blouse இன்" before stripping genitives
    if (rawWords.length >= 2 && GARMENT_PLURALS_MAP[normalize(rawWords[0])] && GENITIVE_MARKERS.has(normalize(rawWords[1]))) {
      rawWords.splice(0, 2);
    }

    // Strip case endings, genitives, pronouns, and glue words remaining after category extraction
    while (rawWords.length && (
      GLUE_WORDS.has(normalize(rawWords[0]))
      || PRONOUN_FILLERS.has(normalize(rawWords[0]))
      || GENITIVE_MARKERS.has(normalize(rawWords[0]))
      || CASE_MARKERS.has(normalize(rawWords[0]))
      || FILLER_QUALIFIERS.has(normalize(rawWords[0]))
    )) rawWords.shift();
    while (rawWords.length && (
      GLUE_WORDS.has(normalize(rawWords.at(-1)))
      || REQUIREMENT_VERBS.has(normalize(rawWords.at(-1)))
      || GENITIVE_MARKERS.has(normalize(rawWords.at(-1)))
      || CASE_MARKERS.has(normalize(rawWords.at(-1)))
      || FILLER_QUALIFIERS.has(normalize(rawWords.at(-1)))
    )) rawWords.pop();
    if (!rawWords.length) continue;

    // Skip meta headers ("Measurements", "కొలతలు") and standalone unmeasured garment names ("చీర", "Blouse")
    const remainingNorms = rawWords.map(normalize);
    if (remainingNorms.every((n) => META_SECTION_WORDS.has(n))) continue;
    if (!explanationVal && remainingNorms.every((n) => Boolean(GARMENT_PLURALS_MAP[n]) || CASE_MARKERS.has(n))) continue;

    // "neck deep", "back neck round": the part, and how it should be. Shown as "Neck: (deep)".
    // "blouse neck deep": the garment is not part of the part's name
    if (rawWords.length > 2 && GARMENT_PLURALS_MAP[normalize(rawWords[0])] && splitStyle(rawWords.slice(1))) rawWords.shift();
    const style = splitStyle(rawWords);
    const label = formatLabel(style ? style.part : rawWords);
    const key = fieldKeyFor(formatLabel(rawWords));
    // Avoid duplicate or prefix matches (e.g. "Full hands" and "Full hands 5 cm")
    if (fields.some((f) => f.key === key || (!style && f.value !== '' && (f.key.startsWith(key) || key.startsWith(f.key))))) continue;
    const isStyleNote = Boolean(style) || cleanedSpan.some((x) => STYLE_MODIFIERS.has(x.norm) || DESCRIPTORS.has(x.norm));
    const looksLikeMeasureLabel = !isStyleNote
      && cleanedSpan.some((x) => MEASURE_WORD_PREPARED.some(({ p }) => findKw([x.norm], p).length > 0) || EXTRA_PART_HINTS.has(x.norm));
    const isUnrecognizedNote = !isStyleNote && !looksLikeMeasureLabel;

    // Skip if it's purely a single intro filler, glue word, or order cue
    if (isUnrecognizedNote && cleanedSpan.length === 1 && (
      ORDER_INTRO_FILLERS.has(cleanedSpan[0].norm)
      || GLUE_WORDS.has(cleanedSpan[0].norm)
      || ORDER_START_WORDS.has(cleanedSpan[0].norm)
      || ORDER_PRE_WORDS.has(cleanedSpan[0].norm)
      || PRONOUN_FILLERS.has(cleanedSpan[0].norm)
    )) continue;

    upsertField(fields, {
      key,
      label,
      value: style ? [style.desc.join(' ').toLowerCase(), explanationVal].filter(Boolean).join(', ')
        : explanationVal || (looksLikeMeasureLabel || isUnrecognizedNote ? '' : 'Yes'),
      unit: looksLikeMeasureLabel ? 'cm' : '',
      category: getCategoryForClause(cl),
      subCategory: getSubCategoryForClause(cl),
      pos: firstPos,
      isNote: isStyleNote || isUnrecognizedNote,
    });
  }

  // Preserve exact spoken order, then drop temporary sort position.
  fields.sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0));
  for (const f of fields) delete f.pos;

  // If the sentence clearly uses a single unit across fields (e.g. "cm"), inherit it onto bare measurement values.
  const distinctUnits = [...new Set(usedUnits)];
  if (distinctUnits.length === 1) {
    for (const f of fields) {
      if (!f.unit && (!f.isNote || f.kind === 'numbers')) f.unit = distinctUnits[0];
    }
  }
  for (const f of fields) delete f.units;
  return fields;
}

export function buildFallbackRefinedText({ customerName, phone, items = [], fields = [], dueDate, advance = 0 }) {
  const lines = [];
  const head = [customerName, phone].filter(Boolean).join(' · ');
  if (head) lines.push(head);
  if (items.length) lines.push(items.map((it) => `${it.qty || 1}x ${it.name}`).join(', '));
  let curGroup = '';
  for (const f of fields) {
    const grp = [f.category, f.subCategory].filter(Boolean).join(' - ');
    if (grp && grp !== curGroup) {
      curGroup = grp;
      lines.push(`[${grp}]`);
    }
    const val = f.value ? `${f.value}${f.unit ? ` ${f.unit}` : ''}` : '—';
    lines.push(`${f.label} = ${val}`);
  }
  if (dueDate) lines.push(`Due = ${dueDate}`);
  if (advance > 0) lines.push(`Advance = ₹${advance}`);
  return lines.join('\n');
}

const PREPARED_CORRECTIONS = prepare(CORRECTIONS);

// Speech as it comes, made a little plainer before it is read:
const CLOSING_CHATTER = /(?:^|[\s.,!?])(?:okay|ok|and then|then|and|ah|uh|stop it|stop|i(?:'| wi)?ll take the order|take the order|that'?s it|that'?s all|that is all|done|అంతే|సరే|बस|அவ்வளவுதான்|ಅಷ್ಟೇ)[\s.,!?]*$/i;
export function tidySpeech(raw) {
  let s = String(raw ?? '').trim();
  // the words that end a dictation ("Okay. And then, ah, stop it. I'll take the order.") are not part of the order
  for (let i = 0; i < 10 && CLOSING_CHATTER.test(s); i++) s = s.replace(CLOSING_CHATTER, '').trim();
  // "pant-లోకి వచ్చేసరికి" (coming to the pant) opens the pant's part, the same as "pant-లో"
  s = s.replace(/[-\s]లోకి(?:\s+వచ్చేసరికి)?(?=[\s,.]|$)/g, ' లో');
  // a name said twice while thinking: "pant లో, pant లో"
  s = s.replace(/(\S+ లో)[,.]?\s+\1(?=[\s,.]|$)/g, '$1');
  // a sentence that stops on a measurement's name and gives its number in the next: "height. 5 centimeter"
  s = s.replace(/([^\d\s.,]+)\.\s+(?=\d+(?:\.\d+)?\s*(?:cm|centi|inch|in\b|సెం|అంగు|सेमी|इंच|செ|ಸೆಂ))/gi, '$1 ');
  return s;
}

export function parseVoiceBill(raw, ctx = {}) {
  const { customers = [], services = [], today } = ctx;
  const text = tidySpeech(raw);
  const tokens = tokenizeClauses(text, PREPARED_CORRECTIONS);
  const used = new Set();
  const isNewOrder = consumeOrderCues(tokens, used);

  // Detect explicit update verb anywhere in the utterance ("update collar 15 cm", "శ్రీరామ్ mobile number update చేయి. 9000000003")
  let explicitUpdate = false;
  for (let idx = 0; idx < tokens.length; idx++) {
    if (UPDATE_WORDS.has(tokens[idx].norm)) {
      explicitUpdate = true;
      break;
    }
  }
  const firstMeaningful = tokens.findIndex((t) => !GLUE_WORDS.has(t.norm));
  if (firstMeaningful >= 0 && UPDATE_WORDS.has(tokens[firstMeaningful].norm)) {
    used.add(firstMeaningful);
  }
  for (let idx = tokens.length - 1; idx >= 0; idx--) {
    if (GLUE_WORDS.has(tokens[idx].norm)) continue;
    if (UPDATE_WORDS.has(tokens[idx].norm)) {
      used.add(idx);
      continue;
    }
    break;
  }

  const phone = extractPhone(tokens, used);

  // Extract optional due date & advance before fields so numbers/days don't become measurements.
  const normList = tokens.map((x) => x.norm);
  const beforeDate = new Set([...used]);
  const dueDate = today ? findDate(normList, today, beforeDate) : null;
  if (dueDate) {
    const newDateIdx = [...beforeDate].filter((idx) => !used.has(idx));
    for (const idx of beforeDate) used.add(idx);
    // Consume adjacent date cues like "delivery Friday" or "రెడీ శుక్రవారం"
    for (const idx of newDateIdx) {
      for (let k = idx - 1; k >= Math.max(0, idx - 2); k--) {
        if (tokens[k].clause !== tokens[idx].clause) break;
        if (DATE_CUES.has(tokens[k].norm)) used.add(k);
        else break;
      }
      for (let k = idx + 1; k <= Math.min(tokens.length - 1, idx + 2); k++) {
        if (tokens[k].clause !== tokens[idx].clause) break;
        if (DATE_CUES.has(tokens[k].norm)) used.add(k);
        else break;
      }
    }
  }

  const advance = extractAdvance(tokens, used);
  const items = extractItems(tokens, services, used);

  // Extract customer name (preserving original casing/script when possible).
  let customerName = extractCustomer(tokens, customers, services, used);
  // Only match existing customer by phone or name.
  const cleanPhone10 = phone.replace(/\D/g, '').slice(-10);
  const matchedCustomer = (cleanPhone10.length === 10 && customers.find((c) => c.phone.replace(/\D/g, '').slice(-10) === cleanPhone10))
    || matchExistingCustomer(customerName, customers);
  const finalPhone = phone || (matchedCustomer?.phone ?? '');

  // Check if utterance came right back as an update for an existing customer without repeating explicit name
  const fields = extractFields(tokens, used);
  const total = items.reduce((s, it) => s + it.qty * it.price, 0);
  const resolvedName = customerName || matchedCustomer?.name || '';
  const refinedText = buildFallbackRefinedText({
    customerName: resolvedName, phone: finalPhone, items, fields, dueDate, advance,
  });

  return {
    text,
    refinedText,
    explicitUpdate,
    isNewOrder,
    customerId: matchedCustomer?.id ?? null,
    customerName: resolvedName,
    phone: finalPhone,
    fields,
    items,
    dueDate,
    advance,
    total,
  };
}

// Merge updated parsed data into an existing bill: preserves existing fields unless
// overwritten by matching key, appends any newly spoken custom fields, and updates
// phone/items/dueDate/advance if spoken in the update.
export function mergeVoiceBill(existing, parsed) {
  const fields = (existing.fields ?? []).map((f) => ({ ...f }));
  const changedKeys = [];
  for (const nf of parsed.fields ?? []) {
    const idx = fields.findIndex((f) => f.key === nf.key);
    if (idx >= 0) {
      if (nf.value === '' && fields[idx].value !== '') continue;
      fields[idx] = {
        ...fields[idx],
        label: nf.value !== '' ? nf.label : fields[idx].label,
        value: nf.value !== '' ? nf.value : fields[idx].value,
        unit: nf.unit || fields[idx].unit,
        category: nf.category ?? fields[idx].category,
        subCategory: nf.subCategory ?? fields[idx].subCategory,
        isNote: nf.isNote ?? fields[idx].isNote,
      };
      changedKeys.push(fields[idx].key);
    } else {
      fields.push({ ...nf });
      changedKeys.push(nf.key);
    }
  }
  const items = (existing.items ?? []).map((i) => ({ ...i }));
  for (const ni of parsed.items ?? []) {
    const prev = items.find((i) => i.serviceId === ni.serviceId);
    if (prev) prev.qty += ni.qty;
    else items.push({ ...ni });
  }
  const customerName = parsed.customerName || existing.customerName;
  const phone = parsed.phone || existing.phone || '';
  const dueDate = parsed.dueDate || existing.dueDate || null;
  const advance = parsed.advance > 0 ? parsed.advance : (existing.advance ?? 0);
  const total = items.reduce((s, it) => s + it.qty * it.price, 0);
  const spoken = [existing.spoken, parsed.text].filter(Boolean).join(' | ').slice(0, 2500);
  const refinedText = buildFallbackRefinedText({ customerName, phone, items, fields, dueDate, advance });

  return {
    ...existing,
    customerId: parsed.customerId ?? existing.customerId ?? null,
    customerName,
    phone,
    fields,
    items,
    dueDate,
    advance,
    total,
    spoken,
    refinedText,
    changedKeys,
  };
}

// Parses spoken pricing statements (e.g. "Dress 1 500, Dress 2 450, advance 200")
// into structured item costs and advance across English, Telugu, Hindi, and Tamil.
export function parseVoicePricing(text, targetItems = []) {
  if (!text || typeof text !== 'string') {
    const items = (targetItems ?? []).map((it) => ({
      name: it.name || it.label || 'Item',
      qty: Number(it.qty) || 1,
      price: Number(it.price) || 0,
    }));
    const subtotal = items.reduce((s, it) => s + it.qty * it.price, 0);
    return { items, advance: 0, subtotal, total: subtotal, balance: subtotal };
  }

  const tokens = tokenizeClauses(text, []);
  const used = new Set();
  const norms = tokens.map((x) => x.norm);

  // 1. Advance extraction: check advance cues
  let advance = 0;
  for (let i = 0; i < tokens.length; i++) {
    if (used.has(i)) continue;
    const isAdvCue = ['advance', 'అడ్వాన్స్', 'एडवांस', 'அட்வான்ஸ்', 'ముందస్తు', 'முன்பணம்', 'अग्रिम', 'ಅಡ್ವಾನ್ಸ್', 'ಮುಂಗಡ'].some((w) => norms[i].includes(w) || (tokens[i].raw ?? '').includes(w));
    if (isAdvCue) {
      let numIdx = -1;
      for (let j = i + 1; j < Math.min(tokens.length, i + 4); j++) {
        if (!used.has(j) && isNum(norms[j]) && Number(norms[j]) >= 1) {
          numIdx = j;
          break;
        }
      }
      if (numIdx < 0) {
        for (let j = i - 1; j >= Math.max(0, i - 3); j--) {
          if (!used.has(j) && isNum(norms[j]) && Number(norms[j]) >= 1) {
            numIdx = j;
            break;
          }
        }
      }
      if (numIdx >= 0) {
        advance = Math.round(Number(norms[numIdx]));
        used.add(i);
        used.add(numIdx);
        break;
      }
    }
  }

  // 2. Clone target items
  const items = (targetItems ?? []).map((it) => ({
    name: it.name || it.label || 'Item',
    qty: Number(it.qty) || 1,
    price: Number(it.price) || 0,
  }));

  // Named item matching (e.g. "Dress 1 500", "Dress 2 450", "Blouse 350", "Fall 100")
  for (let idx = 0; idx < items.length; idx++) {
    const it = items[idx];
    const n = normalize(it.name);
    for (let i = 0; i < tokens.length; i++) {
      if (used.has(i)) continue;
      const tok = norms[i];
      const matched = n.includes(tok) || tok.includes(n)
        || (tok === 'dress' && n.includes('dress'))
        || (tok === 'blouse' && n.includes('blouse'))
        || (tok === 'fall' && n.includes('fall'))
        || (tok === 'falls' && n.includes('fall'));
      if (matched) {
        let numIdx = -1;
        for (let j = i + 1; j < Math.min(tokens.length, i + 4); j++) {
          if (!used.has(j) && isNum(norms[j]) && Number(norms[j]) >= 10) {
            numIdx = j;
            break;
          }
        }
        if (numIdx >= 0) {
          it.price = Math.round(Number(norms[numIdx]));
          used.add(i);
          used.add(numIdx);
          break;
        }
      }
    }
  }

  // Fallback: assign remaining numbers sequentially to items that still have price === 0
  const remainingNumbers = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!used.has(i) && isNum(norms[i]) && Number(norms[i]) >= 10) {
      remainingNumbers.push({ idx: i, val: Math.round(Number(norms[i])) });
    }
  }

  let remIdx = 0;
  for (const it of items) {
    if (it.price === 0 && remIdx < remainingNumbers.length) {
      it.price = remainingNumbers[remIdx].val;
      used.add(remainingNumbers[remIdx].idx);
      remIdx++;
    }
  }

  if (advance === 0 && remIdx < remainingNumbers.length) {
    advance = remainingNumbers[remIdx].val;
  }

  const subtotal = items.reduce((s, it) => s + it.qty * it.price, 0);
  const total = subtotal;
  const balance = Math.max(0, total - advance);

  return { items, advance, subtotal, total, balance };
}
