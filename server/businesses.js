// The kinds of shop this app runs. Every business is the same counter (speak, check, say yes) with its
// own price list, its own words for the stages of a job, and its own example sentences. All five
// languages are filled in for each, so a shop never sees a half-translated screen.
//
// flow: 'job'  - work is taken in, done, and handed over later (tailor, mechanic, laundry, repairs)
//       'sale' - goods or a service handed over on the spot (kirana, petrol bunk, tiffin, salon): a sale is
//                saved as delivered and paid, unless it is said to be on credit ("udhaar", "khata", "అప్పు")
// measures: true only where measurements are dictated (tailoring)
// A catalogue row is a price-list row as in seed-data.js:
//   [key, kind, price, name_en, name_te, name_hi, name_ta, keywords, wear, fields, name_kn]
// (the Kannada name was added later, so it sits at the end: index 10)
import { SERVICES } from './seed-data.js';
import { publicDetails } from './details.js';
import { NEW_LANGS, tr } from './more-langs.js';

const LANGS = ['en', 'te', 'hi', 'ta', 'kn'];
const base = (name) => String(name).replace(/\s*\(.*?\)\s*/g, ' ').trim(); // "Rice (kg)" is said as "rice"

// One thing a shop sells or does. Its own names are keywords too, so the words on the price list are always understood.
const item = (key, price, en, te, hi, ta, kn, kw = []) => [key, 'garment', price, en, te, hi, ta,
  [...new Set([...[en, te, hi, ta, kn].map(base), ...kw])].sort((a, b) => b.split(' ').length - a.split(' ').length), 'all', [], kn];

// Words for the two middle stages of a job, by the kind of work. (The others, Received, Ready and
// Delivered, fit every shop as they are.)
const stages = (rows) => Object.fromEntries(LANGS.map((l, i) => [l, {
  st_cutting: rows[0][i], st_stitching: rows[1][i], stIn_stitching: rows[2][i],
}]));
const REPAIR = stages([
  ['Checking', 'చెకింగ్', 'जांच', 'சோதனை', 'ಚೆಕಿಂಗ್'],
  ['Repairing', 'రిపేర్', 'मरम्मत', 'பழுது பார்த்தல்', 'ರಿಪೇರಿ'],
  ['being repaired', 'రిపేర్‌లో', 'मरम्मत में', 'பழுது பார்க்கப்படுகிறது', 'ರಿಪೇರಿಯಲ್ಲಿ'],
]);
const WASH = stages([
  ['Washing', 'ఉతకడం', 'धुलाई', 'துவைத்தல்', 'ಒಗೆಯುವುದು'],
  ['Ironing', 'ఇస్త్రీ', 'इस्त्री', 'இஸ்திரி', 'ಇಸ್ತ್ರಿ'],
  ['being ironed', 'ఇస్త్రీలో', 'इस्त्री में', 'இஸ்திரியில்', 'ಇಸ್ತ್ರಿಯಲ್ಲಿ'],
]);
const WORK = stages([
  ['Started', 'మొదలైంది', 'शुरू', 'தொடங்கியது', 'ಶುರುವಾಗಿದೆ'],
  ['Working', 'పని జరుగుతోంది', 'काम चालू', 'வேலை நடக்கிறது', 'ಕೆಲಸ ನಡೆಯುತ್ತಿದೆ'],
  ['being worked on', 'పనిలో', 'काम में', 'வேலையில்', 'ಕೆಲಸದಲ್ಲಿ'],
]);
const NONE = Object.fromEntries(LANGS.map((l) => [l, {}]));

// Screen words that say "tailor" or "garment", for every other kind of shop.
const GENERAL = {
  en: {
    garment: 'Item', tailor: 'Staff', tailors: 'Staff', addTailor: 'Add staff', tailorName: 'Staff name', allTailors: 'All staff',
    assign_tailor: 'Give to staff', askChip_tailor: 'Staff work', askQ_tailor: 'Which staff member has the most work?',
    wearWomen: 'Price list', sheetTitle: 'Details', vbInvoiceSub: 'Items and charges', vbItemName: 'Item',
  },
  te: {
    garment: 'ఐటమ్', tailor: 'సిబ్బంది', tailors: 'సిబ్బంది', addTailor: 'సిబ్బందిని చేర్చండి', tailorName: 'సిబ్బంది పేరు', allTailors: 'అందరు సిబ్బంది',
    assign_tailor: 'సిబ్బందికి ఇవ్వండి', askChip_tailor: 'సిబ్బంది పని', askQ_tailor: 'ఏ సిబ్బందికి ఎక్కువ పని ఉంది?',
    wearWomen: 'ధరల పట్టిక', sheetTitle: 'వివరాలు', vbInvoiceSub: 'ఐటమ్‌లు, ఛార్జీలు', vbItemName: 'ఐటమ్',
  },
  hi: {
    garment: 'आइटम', tailor: 'स्टाफ', tailors: 'स्टाफ', addTailor: 'स्टाफ जोड़ें', tailorName: 'स्टाफ का नाम', allTailors: 'सभी स्टाफ',
    assign_tailor: 'स्टाफ को दें', askChip_tailor: 'स्टाफ का काम', askQ_tailor: 'किस स्टाफ के पास सबसे ज़्यादा काम है?',
    wearWomen: 'रेट लिस्ट', sheetTitle: 'विवरण', vbInvoiceSub: 'आइटम और शुल्क', vbItemName: 'आइटम',
  },
  ta: {
    garment: 'பொருள்', tailor: 'பணியாளர்', tailors: 'பணியாளர்கள்', addTailor: 'பணியாளரைச் சேர்', tailorName: 'பணியாளர் பெயர்', allTailors: 'எல்லா பணியாளர்கள்',
    assign_tailor: 'பணியாளரிடம் கொடு', askChip_tailor: 'பணியாளர் வேலை', askQ_tailor: 'எந்தப் பணியாளருக்கு அதிக வேலை?',
    wearWomen: 'விலைப் பட்டியல்', sheetTitle: 'விவரங்கள்', vbInvoiceSub: 'பொருட்கள், கட்டணங்கள்', vbItemName: 'பொருள்',
  },
  kn: {
    garment: 'ಐಟಂ', tailor: 'ಸಿಬ್ಬಂದಿ', tailors: 'ಸಿಬ್ಬಂದಿ', addTailor: 'ಸಿಬ್ಬಂದಿ ಸೇರಿಸಿ', tailorName: 'ಸಿಬ್ಬಂದಿ ಹೆಸರು', allTailors: 'ಎಲ್ಲಾ ಸಿಬ್ಬಂದಿ',
    assign_tailor: 'ಸಿಬ್ಬಂದಿಗೆ ಕೊಡಿ', askChip_tailor: 'ಸಿಬ್ಬಂದಿ ಕೆಲಸ', askQ_tailor: 'ಯಾವ ಸಿಬ್ಬಂದಿಗೆ ಹೆಚ್ಚು ಕೆಲಸ ಇದೆ?',
    wearWomen: 'ಬೆಲೆ ಪಟ್ಟಿ', sheetTitle: 'ವಿವರಗಳು', vbInvoiceSub: 'ಐಟಂಗಳು, ಚಾರ್ಜ್‌ಗಳು', vbItemName: 'ಐಟಂ',
  },
};
// A sale is paid at the counter: the box that is "Advance" on an order is what was paid now.
const SALE = {
  en: { new_order: 'New sale', advance: 'Paid now', vbAdvance: 'Paid', advanceAmt: 'paid ₹{amount}', readyOn: 'Ready on', rOrder: 'Sale {id} saved for {name}.', rOrderNoDate: 'Sale {id} saved for {name}.' },
  te: { new_order: 'కొత్త అమ్మకం', advance: 'ఇప్పుడు కట్టింది', vbAdvance: 'కట్టింది', advanceAmt: 'కట్టింది ₹{amount}', rOrder: '{name} అమ్మకం {id} సేవ్ అయింది.', rOrderNoDate: '{name} అమ్మకం {id} సేవ్ అయింది.' },
  hi: { new_order: 'नई बिक्री', advance: 'अभी दिया', vbAdvance: 'दिया', advanceAmt: 'दिया ₹{amount}', rOrder: '{name} की बिक्री {id} सेव हो गई।', rOrderNoDate: '{name} की बिक्री {id} सेव हो गई।' },
  ta: { new_order: 'புதிய விற்பனை', advance: 'இப்போது கட்டியது', vbAdvance: 'கட்டியது', advanceAmt: 'கட்டியது ₹{amount}', rOrder: '{name} விற்பனை {id} சேமிக்கப்பட்டது.', rOrderNoDate: '{name} விற்பனை {id} சேமிக்கப்பட்டது.' },
  kn: { new_order: 'ಹೊಸ ಮಾರಾಟ', advance: 'ಈಗ ಕಟ್ಟಿದ್ದು', vbAdvance: 'ಕಟ್ಟಿದ್ದು', advanceAmt: 'ಕಟ್ಟಿದ್ದು ₹{amount}', rOrder: '{name} ಮಾರಾಟ {id} ಸೇವ್ ಆಗಿದೆ.', rOrderNoDate: '{name} ಮಾರಾಟ {id} ಸೇವ್ ಆಗಿದೆ.' },
};
const merge = (...sets) => Object.fromEntries(LANGS.map((l) => [l, Object.assign({}, ...sets.map((s) => s[l] ?? {}))]));

const names = (en, te, hi, ta, kn) => ({ en, te, hi, ta, kn });

export const BUSINESSES = [
  {
    key: 'tailor', icon: '🧵', flow: 'job', measures: true,
    name: names('Tailor shop', 'టైలర్ షాప్', 'टेलर की दुकान', 'தையல் கடை', 'ಟೈಲರ್ ಅಂಗಡಿ'),
    line: names('Orders, measurements, trial and delivery dates', 'ఆర్డర్లు, కొలతలు, ట్రయల్, డెలివరీ తేదీలు', 'ऑर्डर, नाप, ट्रायल और डिलीवरी की तारीख', 'ஆர்டர்கள், அளவுகள், ட்ரையல், டெலிவரி தேதிகள்', 'ಆರ್ಡರುಗಳು, ಅಳತೆಗಳು, ಟ್ರಯಲ್, ಡೆಲಿವರಿ ದಿನಾಂಕಗಳು'),
    text: NONE, catalog: SERVICES,
  },
  {
    key: 'kirana', icon: '🛒', flow: 'sale', measures: false,
    name: names('Kirana store', 'కిరాణా షాప్', 'किराना दुकान', 'மளிகைக் கடை', 'ಕಿರಾಣಿ ಅಂಗಡಿ'),
    line: names('Sales and the khata: who took what on credit', 'అమ్మకాలు, ఖాతా: ఎవరు ఏది అప్పుగా తీసుకున్నారు', 'बिक्री और खाता: किसने क्या उधार लिया', 'விற்பனை, கணக்கு: யார் என்ன கடனாக வாங்கினார்', 'ಮಾರಾಟ ಮತ್ತು ಖಾತೆ: ಯಾರು ಏನನ್ನು ಸಾಲವಾಗಿ ತೆಗೆದುಕೊಂಡರು'),
    catalog: [
      item('rice', 60, 'Rice (kg)', 'బియ్యం (కేజీ)', 'चावल (किलो)', 'அரிசி (கிலோ)', 'ಅಕ್ಕಿ (ಕೆಜಿ)', ['chawal', 'chaval', 'biyyam', 'arisi', 'బియ్య', 'akki']),
      item('sugar', 45, 'Sugar (kg)', 'పంచదార (కేజీ)', 'चीनी (किलो)', 'சர்க்கரை (கிலோ)', 'ಸಕ್ಕರೆ (ಕೆಜಿ)', ['chakkera', 'chakkara', 'chini', 'cheeni', 'panchadara', 'sakkarai', 'शक्कर', 'చక్కెర', 'சக்கரை', 'sakkare']),
      item('dal', 140, 'Toor dal (kg)', 'కందిపప్పు (కేజీ)', 'अरहर दाल (किलो)', 'துவரம் பருப்பு (கிலோ)', 'ತೊಗರಿ ಬೇಳೆ (ಕೆಜಿ)', ['dal', 'daal', 'pappu', 'paruppu', 'दाल', 'పప్పు', 'பருப்பு', 'bele', 'togari', 'ಬೇಳೆ']),
      item('oil', 150, 'Cooking oil (litre)', 'వంట నూనె (లీటర్)', 'खाने का तेल (लीटर)', 'சமையல் எண்ணெய் (லிட்டர்)', 'ಅಡುಗೆ ಎಣ್ಣೆ (ಲೀಟರ್)', ['oil', 'tel', 'nune', 'noone', 'ennai', 'तेल', 'నూనె', 'எண்ணெய்', 'enne', 'ಎಣ್ಣೆ', 'তেল', 'તેલ', 'എണ്ണ', 'ਤੇਲ', 'ତେଲ']),
      item('atta', 50, 'Wheat flour (kg)', 'గోధుమ పిండి (కేజీ)', 'आटा (किलो)', 'கோதுமை மாவு (கிலோ)', 'ಗೋಧಿ ಹಿಟ್ಟು (ಕೆಜಿ)', ['atta', 'aata', 'flour', 'పిండి', 'மாவு', 'hittu', 'ಹಿಟ್ಟ']),
      item('salt', 25, 'Salt (packet)', 'ఉప్పు (ప్యాకెట్)', 'नमक (पैकेट)', 'உப்பு (பாக்கெட்)', 'ಉಪ್ಪು (ಪ್ಯಾಕೆಟ್)', ['namak', 'uppu']),
      item('tea', 120, 'Tea powder (packet)', 'టీ పొడి (ప్యాకెట్)', 'चाय पत्ती (पैकेट)', 'டீ தூள் (பாக்கெட்)', 'ಟೀ ಪುಡಿ (ಪ್ಯಾಕೆಟ್)', ['tea', 'chai', 'chai patti', 'चाय', 'chaha', 'ಚಹಾ']),
      item('soap', 40, 'Soap', 'సబ్బు', 'साबुन', 'சோப்பு', 'ಸೋಪು', ['sabun', 'sabbu', 'soppu', 'சோப்', 'sopu', 'ಸೋಪ', 'ಸಾಬೂನ']),
      item('biscuit', 10, 'Biscuits', 'బిస్కెట్లు', 'बिस्कुट', 'பிஸ்கட்', 'ಬಿಸ್ಕೆಟ್', ['biscuit', 'biskut', 'బిస్కెట', 'ಬಿಸ್ಕೆಟ', 'ಬಿಸ್ಕತ']),
      item('egg', 7, 'Egg', 'గుడ్డు', 'अंडा', 'முட்டை', 'ಮೊಟ್ಟೆ', ['anda', 'ande', 'guddu', 'muttai', 'గుడ్', 'motte']),
    ],
  },
  {
    key: 'petrol', icon: '⛽', flow: 'sale', measures: false, bareMoney: true, // "petrol 500" is 500 rupees of petrol
    name: names('Petrol bunk', 'పెట్రోల్ బంక్', 'पेट्रोल पंप', 'பெட்ரோல் பங்க்', 'ಪೆಟ್ರೋಲ್ ಬಂಕ್'),
    line: names('Fuel sales and credit accounts of regular vehicles', 'ఇంధన అమ్మకాలు, రెగ్యులర్ వాహనాల ఖాతాలు', 'ईंधन की बिक्री और रोज़ की गाड़ियों का खाता', 'எரிபொருள் விற்பனை, வழக்கமான வாகனங்களின் கணக்கு', 'ಇಂಧನ ಮಾರಾಟ, ರೆಗ್ಯುಲರ್ ವಾಹನಗಳ ಖಾತೆಗಳು'),
    catalog: [
      item('petrol', 105, 'Petrol (litre)', 'పెట్రోల్ (లీటర్)', 'पेट्रोल (लीटर)', 'பெட்ரோல் (லிட்டர்)', 'ಪೆಟ್ರೋಲ್ (ಲೀಟರ್)', ['పెట్రోల', 'பெட்ரோல', 'ಪೆಟ್ರೋಲ']),
      item('diesel', 93, 'Diesel (litre)', 'డీజిల్ (లీటర్)', 'डीज़ल (लीटर)', 'டீசல் (லிட்டர்)', 'ಡೀಸೆಲ್ (ಲೀಟರ್)', ['డీజిల', 'డీజల', 'டீசல', 'ಡೀಸೆಲ', 'ಡೀಸಲ']),
      item('engine_oil', 350, 'Engine oil', 'ఇంజిన్ ఆయిల్', 'इंजन ऑयल', 'இன்ஜின் ஆயில்', 'ಇಂಜಿನ್ ಆಯಿಲ್', ['oil', 'ऑयल', 'ఆయిల', 'ஆயில', 'ಆಯಿಲ']),
      item('coolant', 250, 'Coolant', 'కూలెంట్', 'कूलेंट', 'கூலன்ட்', 'ಕೂಲೆಂಟ್', ['కూలెంట', 'கூலன்ட', 'ಕೂಲೆಂಟ', 'ಕೂಲಂಟ']),
      item('air', 10, 'Air check', 'గాలి చెక్', 'हवा चेक', 'காற்று செக்', 'ಗಾಳಿ ಚೆಕ್', ['air', 'hawa', 'gaali', 'हवा', 'గాలి', 'காற்று', 'ಗಾಳಿ']),
      item('water', 20, 'Water bottle', 'నీళ్ల బాటిల్', 'पानी की बोतल', 'தண்ணீர் பாட்டில்', 'ನೀರಿನ ಬಾಟಲ್', ['water', 'पानी', 'నీళ్ల', 'தண்ணீர', 'neeru', 'ನೀರಿನ', 'ನೀರು']),
    ],
  },
  {
    key: 'mechanic', icon: '🏍️', flow: 'job', measures: false, text: REPAIR,
    name: names('Bike mechanic', 'బైక్ మెకానిక్', 'बाइक मैकेनिक', 'பைக் மெக்கானிக்', 'ಬೈಕ್ ಮೆಕ್ಯಾನಿಕ್'),
    line: names('Service jobs, which bike is ready, who has to pay', 'సర్వీస్ పనులు, ఏ బైక్ రెడీ, ఎవరు డబ్బు ఇవ్వాలి', 'सर्विस का काम, कौन सी बाइक तैयार, किसे पैसे देने हैं', 'சர்வீஸ் வேலைகள், எந்த பைக் தயார், யார் பணம் தர வேண்டும்', 'ಸರ್ವಿಸ್ ಕೆಲಸಗಳು, ಯಾವ ಬೈಕ್ ರೆಡಿ, ಯಾರು ಹಣ ಕೊಡಬೇಕು'),
    catalog: [
      item('service', 600, 'General service', 'జనరల్ సర్వీస్', 'जनरल सर्विस', 'ஜெனரல் சர்வீஸ்', 'ಜನರಲ್ ಸರ್ವಿಸ್', ['service', 'सर्विस', 'సర్వీస', 'சர்வீஸ', 'ಸರ್ವಿಸ', 'ಸರ್ವೀಸ', 'সার্ভিস', 'सर्व्हिस', 'સર્વિસ', 'സർവീസ', 'ਸਰਵਿਸ', 'ସର୍ଭିସ']),
      item('puncture', 100, 'Puncture', 'పంక్చర్', 'पंक्चर', 'பஞ்சர்', 'ಪಂಕ್ಚರ್', ['panchar', 'पंचर', 'పంక్చర', 'பஞ்சர', 'ಪಂಕ್ಚರ', 'ಪಂಚರ']),
      item('oil_change', 450, 'Oil change', 'ఆయిల్ చేంజ్', 'ऑयल चेंज', 'ஆயில் சேஞ்ச்', 'ಆಯಿಲ್ ಚೇಂಜ್', ['oil', 'ऑयल', 'ఆయిల', 'ஆயில', 'ಆಯಿಲ']),
      item('brake', 250, 'Brake work', 'బ్రేక్ పని', 'ब्रेक का काम', 'பிரேக் வேலை', 'ಬ್ರೇಕ್ ಕೆಲಸ', ['brake', 'ब्रेक', 'బ్రేక', 'பிரேக', 'ಬ್ರೇಕ']),
      item('chain', 200, 'Chain sprocket', 'చైన్ స్ప్రాకెట్', 'चेन स्प्रोकेट', 'செயின் ஸ்ப்ராக்கெட்', 'ಚೈನ್ ಸ್ಪ್ರಾಕೆಟ್', ['chain', 'चेन', 'చైన', 'செயின', 'ಚೈನ']),
      item('wash', 150, 'Water wash', 'వాటర్ వాష్', 'वॉटर वॉश', 'வாட்டர் வாஷ்', 'ವಾಟರ್ ವಾಶ್', ['wash', 'washing', 'water washing', 'dhulai', 'धुलाई', 'वॉश', 'वाशिंग', 'వాష', 'வாஷ', 'ವಾಶ', 'ವಾಷ']),
      item('battery', 1200, 'Battery', 'బ్యాటరీ', 'बैटरी', 'பேட்டரி', 'ಬ್ಯಾಟರಿ', ['బ్యాటర', 'பேட்டர', 'ಬ್ಯಾಟರ']),
      item('tyre', 1800, 'Tyre change', 'టైర్ మార్పు', 'टायर बदलना', 'டயர் மாற்றம்', 'ಟೈರ್ ಬದಲಾವಣೆ', ['tyre', 'tire', 'टायर', 'టైర', 'டயர', 'ಟೈರ']),
    ],
  },
  {
    key: 'laundry', icon: '👕', flow: 'job', measures: false, text: WASH,
    name: names('Laundry / ironing', 'లాండ్రీ / ఇస్త్రీ', 'लॉन्ड्री / प्रेस', 'சலவை / இஸ்திரி', 'ಲಾಂಡ್ರಿ / ಇಸ್ತ್ರಿ'),
    line: names('Clothes taken in, what is ready, what is not collected', 'తీసుకున్న బట్టలు, ఏవి రెడీ, ఏవి తీసుకెళ్లలేదు', 'लिए गए कपड़े, क्या तैयार है, क्या नहीं ले गए', 'வாங்கிய துணிகள், எது தயார், எது வாங்கிச் செல்லவில்லை', 'ತೆಗೆದುಕೊಂಡ ಬಟ್ಟೆಗಳು, ಯಾವುದು ರೆಡಿ, ಯಾವುದನ್ನು ಇನ್ನೂ ಒಯ್ದಿಲ್ಲ'),
    catalog: [
      item('iron', 8, 'Ironing', 'ఇస్త్రీ', 'प्रेस', 'இஸ்திரி', 'ಇಸ್ತ್ರಿ', ['iron', 'press', 'istri', 'इस्त्री', 'ಇಸ್ತ್ರೀ', 'ಐರನ']),
      item('wash', 20, 'Washing', 'ఉతకడం', 'धुलाई', 'துவைத்தல்', 'ಒಗೆಯುವುದು', ['wash', 'dhulai', 'ఉతక', 'ఉతికి', 'துவை', 'ಒಗೆ']),
      item('dryclean', 150, 'Dry cleaning', 'డ్రై క్లీనింగ్', 'ड्राई क्लीन', 'டிரை கிளீனிங்', 'ಡ್ರೈ ಕ್ಲೀನಿಂಗ್', ['dry clean', 'dryclean', 'ड्राई क्लीनिंग', 'డ్రై క్లీన', 'டிரை கிளீன', 'ಡ್ರೈ ಕ್ಲೀನ']),
      item('saree_press', 60, 'Saree roll press', 'చీర రోల్ ప్రెస్', 'साड़ी रोल प्रेस', 'சேலை ரோல் பிரஸ்', 'ಸೀರೆ ರೋಲ್ ಪ್ರೆಸ್', ['roll press', 'saree press', 'रोल प्रेस', 'రోల్ ప్రెస', 'ரோல் பிரஸ', 'ರೋಲ್ ಪ್ರೆಸ']),
      item('blanket', 120, 'Blanket wash', 'దుప్పటి వాష్', 'कंबल धुलाई', 'போர்வை சலவை', 'ಕಂಬಳಿ ವಾಶ್', ['blanket', 'kambal', 'कंबल', 'దుప్పట', 'போர்வை', 'ಕಂಬಳಿ', 'ಬ್ಲಾಂಕೆಟ', 'ರಗ್ಗು']),
      item('starch', 30, 'Starch', 'గంజి', 'कलफ', 'கஞ்சி', 'ಗಂಜಿ', ['kalaf', 'ganji']),
    ],
  },
  {
    key: 'electrician', icon: '🔧', flow: 'job', measures: false, text: WORK,
    name: names('Electrician / plumber', 'ఎలక్ట్రీషియన్ / ప్లంబర్', 'इलेक्ट्रीशियन / प्लंबर', 'எலக்ட்ரீஷியன் / பிளம்பர்', 'ಎಲೆಕ್ಟ್ರಿಷಿಯನ್ / ಪ್ಲಂಬರ್'),
    line: names('Jobs booked, work done, money still to come', 'బుక్ అయిన పనులు, పూర్తయినవి, రావలసిన డబ్బు', 'बुक हुए काम, पूरे हुए काम, बाकी पैसे', 'பதிவான வேலைகள், முடிந்தவை, வர வேண்டிய பணம்', 'ಬುಕ್ ಆದ ಕೆಲಸಗಳು, ಮುಗಿದ ಕೆಲಸಗಳು, ಬರಬೇಕಾದ ಹಣ'),
    catalog: [
      item('fan', 250, 'Fan repair', 'ఫ్యాన్ రిపేర్', 'पंखा रिपेयर', 'ஃபேன் ரிப்பேர்', 'ಫ್ಯಾನ್ ರಿಪೇರಿ', ['fan', 'pankha', 'पंखा', 'ఫ్యాన', 'ஃபேன', 'ಫ್ಯಾನ']),
      item('switch', 120, 'Switch board work', 'స్విచ్ బోర్డ్ పని', 'स्विच बोर्ड का काम', 'ஸ்விட்ச் போர்டு வேலை', 'ಸ್ವಿಚ್ ಬೋರ್ಡ್ ಕೆಲಸ', ['switch', 'switch board', 'स्विच', 'స్విచ', 'ஸ்விட்ச', 'ಸ್ವಿಚ']),
      item('visit', 200, 'Visit charge', 'విజిట్ ఛార్జ్', 'विजिट चार्ज', 'விசிட் சார்ஜ்', 'ವಿಸಿಟ್ ಚಾರ್ಜ್', ['visit', 'विजिट', 'విజిట', 'விசிட', 'ವಿಸಿಟ']),
      item('wiring', 1500, 'Wiring work', 'వైరింగ్ పని', 'वायरिंग का काम', 'வயரிங் வேலை', 'ವೈರಿಂಗ್ ಕೆಲಸ', ['wiring', 'वायरिंग', 'వైరింగ', 'வயரிங', 'ವೈರಿಂಗ']),
      item('tap', 150, 'Tap work', 'ట్యాప్ పని', 'नल का काम', 'குழாய் வேலை', 'ನಲ್ಲಿ ಕೆಲಸ', ['tap', 'nal', 'नल', 'ట్యాప', 'కుళాయి', 'குழாய', 'ಟ್ಯಾಪ', 'ನಲ್ಲಿ']),
      item('motor', 600, 'Motor repair', 'మోటార్ రిపేర్', 'मोटर रिपेयर', 'மோட்டார் ரிப்பேர்', 'ಮೋಟಾರ್ ರಿಪೇರಿ', ['motor', 'मोटर', 'మోటార', 'மோட்டார', 'ಮೋಟಾರ', 'ಮೋಟರ']),
      item('pipe', 400, 'Pipe leak repair', 'పైప్ లీక్ రిపేర్', 'पाइप लीक रिपेयर', 'பைப் லீக் ரிப்பேர்', 'ಪೈಪ್ ಲೀಕ್ ರಿಪೇರಿ', ['pipe', 'leak', 'पाइप', 'పైప', 'பைப', 'ಪೈಪ']),
      item('light', 100, 'Light work', 'లైట్ పని', 'लाइट का काम', 'லைட் வேலை', 'ಲೈಟ್ ಕೆಲಸ', ['light', 'tube light', 'लाइट', 'లైట', 'லைட', 'ಲೈಟ']),
    ],
  },
  {
    key: 'flowers', icon: '🌸', flow: 'sale', measures: false,
    name: names('Flower shop', 'పూల దుకాణం', 'फूलों की दुकान', 'பூக்கடை', 'ಹೂವಿನ ಅಂಗಡಿ'),
    line: names('Daily sales, garland orders, and regular customers on credit', 'రోజువారీ అమ్మకాలు, దండల ఆర్డర్లు, ఖాతా కస్టమర్లు', 'रोज़ की बिक्री, माला के ऑर्डर, उधार वाले ग्राहक', 'தினசரி விற்பனை, மாலை ஆர்டர்கள், கடன் வாடிக்கையாளர்கள்', 'ದಿನದ ಮಾರಾಟ, ಹಾರದ ಆರ್ಡರುಗಳು, ಖಾತೆ ಗ್ರಾಹಕರು'),
    catalog: [
      item('jasmine', 30, 'Jasmine (moora)', 'మల్లెపూలు (మూర)', 'चमेली (गजरा)', 'மல்லிகை (முழம்)', 'ಮಲ್ಲಿಗೆ (ಮೊಳ)', ['malle', 'mallepoolu', 'chameli', 'mogra', 'malligai', 'मोगरा', 'మల్లె', 'மல்லி', 'mallige']),
      item('rose', 10, 'Rose', 'గులాబీ', 'गुलाब', 'ரோஜா', 'ಗುಲಾಬಿ', ['gulab', 'gulabi', 'roja', 'గులాబ']),
      item('marigold', 80, 'Marigold (kg)', 'బంతిపూలు (కేజీ)', 'गेंदा (किलो)', 'சாமந்தி (கிலோ)', 'ಚೆಂಡು ಹೂವು (ಕೆಜಿ)', ['banthi', 'genda', 'samanthi', 'బంతి', 'chendu', 'ಚೆಂಡು', 'ಚಂಡು']),
      item('garland', 150, 'Garland', 'పూలదండ', 'माला', 'மாலை', 'ಹೂವಿನ ಹಾರ', ['mala', 'maala', 'danda', 'దండ', 'హారం', 'haara', 'ಹಾರ', 'ಮಾಲೆ']),
      item('bouquet', 300, 'Bouquet', 'బొకే', 'गुलदस्ता', 'பூங்கொத்து', 'ಬೊಕೆ', ['boke', 'बुके', 'ಬುಕೆ', 'ಹೂಗುಚ್ಛ']),
      item('loose', 60, 'Loose flowers (kg)', 'విడి పూలు (కేజీ)', 'खुले फूल (किलो)', 'உதிரி பூ (கிலோ)', 'ಬಿಡಿ ಹೂವು (ಕೆಜಿ)', ['flowers', 'phool', 'फूल', 'bidi hoovu']),
    ],
  },
  {
    key: 'dairy', icon: '🥛', flow: 'sale', measures: false,
    name: names('Milk / dairy booth', 'పాల బూత్', 'दूध डेयरी', 'பால் கடை', 'ಹಾಲಿನ ಡೈರಿ'),
    line: names('Daily milk, and each house’s monthly account', 'రోజూ పాలు, ప్రతి ఇంటి నెల ఖాతా', 'रोज़ का दूध और हर घर का महीने का हिसाब', 'தினசரி பால், ஒவ்வொரு வீட்டின் மாதக் கணக்கு', 'ದಿನದ ಹಾಲು, ಪ್ರತಿ ಮನೆಯ ತಿಂಗಳ ಲೆಕ್ಕ'),
    catalog: [
      item('milk', 60, 'Milk (litre)', 'పాలు (లీటర్)', 'दूध (लीटर)', 'பால் (லிட்டர்)', 'ಹಾಲು (ಲೀಟರ್)', ['doodh', 'dudh', 'paalu', 'palu', 'paal', 'haalu', 'halu', 'ಹಾಲಿನ']),
      item('curd', 70, 'Curd (kg)', 'పెరుగు (కేజీ)', 'दही (किलो)', 'தயிர் (கிலோ)', 'ಮೊಸರು (ಕೆಜಿ)', ['dahi', 'perugu', 'thayir', 'పెరుగ', 'தயிர', 'mosaru', 'ಮೊಸರ']),
      item('ghee', 600, 'Ghee (kg)', 'నెయ్యి (కేజీ)', 'घी (किलो)', 'நெய் (கிலோ)', 'ತುಪ್ಪ (ಕೆಜಿ)', ['neyyi', 'nei', 'నెయ్య', 'tuppa', 'thuppa']),
      item('paneer', 90, 'Paneer (packet)', 'పనీర్ (ప్యాకెట్)', 'पनीर (पैकेट)', 'பனீர் (பாக்கெட்)', 'ಪನೀರ್ (ಪ್ಯಾಕೆಟ್)', ['పనీర', 'பனீர', 'ಪನೀರ']),
      item('butter', 55, 'Butter (packet)', 'వెన్న (ప్యాకెట్)', 'मक्खन (पैकेट)', 'வெண்ணெய் (பாக்கெட்)', 'ಬೆಣ್ಣೆ (ಪ್ಯಾಕೆಟ್)', ['makkhan', 'venna', 'vennai', 'benne']),
      item('buttermilk', 20, 'Buttermilk (packet)', 'మజ్జిగ (ప్యాకెట్)', 'छाछ (पैकेट)', 'மோர் (பாக்கெட்)', 'ಮಜ್ಜಿಗೆ (ಪ್ಯಾಕೆಟ್)', ['chaas', 'chhachh', 'majjiga', 'mor', 'majjige']),
    ],
  },
  {
    key: 'tiffin', icon: '🍛', flow: 'sale', measures: false,
    name: names('Tiffin centre / mess', 'టిఫిన్ సెంటర్ / మెస్', 'टिफिन सेंटर / मेस', 'டிபன் கடை / மெஸ்', 'ಟಿಫಿನ್ ಸೆಂಟರ್ / ಮೆಸ್'),
    line: names('Plates sold, and monthly mess accounts', 'అమ్మిన ప్లేట్లు, నెలవారీ మెస్ ఖాతాలు', 'बिकी प्लेटें और महीने का मेस खाता', 'விற்ற பிளேட்டுகள், மாத மெஸ் கணக்கு', 'ಮಾರಿದ ಪ್ಲೇಟುಗಳು, ತಿಂಗಳ ಮೆಸ್ ಖಾತೆಗಳು'),
    catalog: [
      item('idli', 40, 'Idli (plate)', 'ఇడ్లీ (ప్లేట్)', 'इडली (प्लेट)', 'இட்லி (பிளேட்)', 'ಇಡ್ಲಿ (ಪ್ಲೇಟ್)', ['idly', 'ఇడ్లి', 'ಇಡ್ಲೀ']),
      item('dosa', 50, 'Dosa', 'దోశ', 'डोसा', 'தோசை', 'ದೋಸೆ', ['dose', 'dosai', 'దోస', 'ದೋಸಾ']),
      item('vada', 40, 'Vada (plate)', 'వడ (ప్లేట్)', 'वड़ा (प्लेट)', 'வடை (பிளேட்)', 'ವಡೆ (ಪ್ಲೇಟ್)', ['wada', 'vadai', 'वडा', 'vade', 'ವಡಾ']),
      item('poori', 45, 'Poori (plate)', 'పూరీ (ప్లేట్)', 'पूरी (प्लेट)', 'பூரி (பிளேட்)', 'ಪೂರಿ (ಪ್ಲೇಟ್)', ['puri', 'పూరి', 'ಪೂರೀ']),
      item('upma', 35, 'Upma', 'ఉప్మా', 'उपमा', 'உப்புமா', 'ಉಪ್ಪಿಟ್ಟು', ['uppuma', 'uppittu', 'ಉಪ್ಮಾ']),
      item('meals', 90, 'Meals', 'భోజనం', 'थाली', 'சாப்பாடு', 'ಊಟ', ['meal', 'thali', 'bhojanam', 'sappadu', 'భోజన', 'మీల్స', 'மீல்ஸ', 'oota', 'ಮೀಲ್ಸ']),
      item('tea', 12, 'Tea', 'టీ', 'चाय', 'டீ', 'ಟೀ', ['chai', 'chaha', 'ಚಹಾ']),
      item('coffee', 15, 'Coffee', 'కాఫీ', 'कॉफी', 'காபி', 'ಕಾಫಿ', ['kaapi', 'kapi', 'காஃபி', 'ಕಾಫೀ']),
    ],
  },
  {
    key: 'pharmacy', icon: '💊', flow: 'sale', measures: false,
    name: names('Medical shop', 'మెడికల్ షాప్', 'मेडिकल स्टोर', 'மருந்துக் கடை', 'ಮೆಡಿಕಲ್ ಶಾಪ್'),
    line: names('Counter sales, and families who pay at month end', 'కౌంటర్ అమ్మకాలు, నెలాఖరున కట్టే కుటుంబాలు', 'काउंटर की बिक्री और महीने के आखिर में देने वाले परिवार', 'கவுண்டர் விற்பனை, மாத இறுதியில் கட்டும் குடும்பங்கள்', 'ಕೌಂಟರ್ ಮಾರಾಟ, ತಿಂಗಳ ಕೊನೆಗೆ ಕಟ್ಟುವ ಕುಟುಂಬಗಳು'),
    catalog: [
      item('paracetamol', 20, 'Paracetamol', 'పారాసిటమాల్', 'पैरासिटामोल', 'பாராசிட்டமால்', 'ಪ್ಯಾರಸಿಟಮಾಲ್', ['dolo', 'crocin', 'పారాసిటమాల', 'பாராசிட்டமால', 'ಪ್ಯಾರಸಿಟಮಾಲ', 'ಪ್ಯಾರಾಸಿಟಮಾಲ', 'ಡೋಲೋ']),
      item('cough_syrup', 110, 'Cough syrup', 'దగ్గు సిరప్', 'खांसी की दवा', 'இருமல் மருந்து', 'ಕೆಮ್ಮಿನ ಸಿರಪ್', ['khansi ki dawai', 'khansi ki dawa', 'khaansi ki dawai', 'khasi ki dawai', 'cough ki dawai', 'khansi', 'khaansi', 'cough', 'खांसी की दवाई', 'syrup', 'सिरप', 'खांसी', 'దగ్గు', 'సిరప', 'இருமல', 'சிரப', 'ಕೆಮ್ಮ', 'ಸಿರಪ']),
      item('ors', 22, 'ORS', 'ఓఆర్ఎస్', 'ओआरएस', 'ஓஆர்எஸ்', 'ಓಆರ್‌ಎಸ್', ['electral', 'ಓಆರ್ಎಸ']),
      item('bandage', 30, 'Bandage', 'బ్యాండేజ్', 'पट्टी', 'பேண்டேஜ்', 'ಬ್ಯಾಂಡೇಜ್', ['band aid', 'patti', 'బ్యాండేజ', 'பேண்டேஜ', 'ಬ್ಯಾಂಡೇಜ']),
      item('sanitizer', 60, 'Sanitizer', 'శానిటైజర్', 'सैनिटाइज़र', 'சானிடைசர்', 'ಸ್ಯಾನಿಟೈಸರ್', ['sanitiser', 'శానిటైజర', 'சானிடைசர', 'ಸ್ಯಾನಿಟೈಸರ', 'ಸ್ಯಾನಿಟೈಜರ']),
      item('mask', 10, 'Mask', 'మాస్క్', 'मास्क', 'மாஸ்க்', 'ಮಾಸ್ಕ್', ['మాస్క', 'மாஸ்க', 'ಮಾಸ್ಕ']),
      item('vitamin', 45, 'Vitamin tablets', 'విటమిన్ టాబ్లెట్లు', 'विटामिन की गोली', 'வைட்டமின் மாத்திரை', 'ವಿಟಮಿನ್ ಮಾತ್ರೆ', ['vitamin', 'विटामिन', 'విటమిన', 'வைட்டமின', 'ವಿಟಮಿನ', 'ವಿಟಾಮಿನ']),
      item('balm', 45, 'Pain balm', 'నొప్పి బామ్', 'दर्द बाम', 'வலி தைலம்', 'ನೋವಿನ ಬಾಮ್', ['balm', 'zandu', 'बाम', 'బామ', 'தைலம', 'பாம', 'ಬಾಮ', 'ಮುಲಾಮ']),
    ],
  },
  {
    key: 'stationery', icon: '📚', flow: 'sale', measures: false,
    name: names('Stationery / xerox', 'స్టేషనరీ / జిరాక్స్', 'स्टेशनरी / फोटोकॉपी', 'ஸ்டேஷனரி / ஜெராக்ஸ்', 'ಸ್ಟೇಷನರಿ / ಜೆರಾಕ್ಸ್'),
    line: names('Copies, prints and books, with school accounts', 'జిరాక్స్‌లు, ప్రింట్లు, పుస్తకాలు, స్కూల్ ఖాతాలు', 'फोटोकॉपी, प्रिंट और कॉपियां, स्कूल के खाते', 'ஜெராக்ஸ், பிரிண்ட், புத்தகங்கள், பள்ளிக் கணக்குகள்', 'ಜೆರಾಕ್ಸ್, ಪ್ರಿಂಟ್, ಪುಸ್ತಕಗಳು, ಶಾಲೆಯ ಖಾತೆಗಳು'),
    catalog: [
      item('xerox', 2, 'Xerox (page)', 'జిరాక్స్ (పేజీ)', 'फोटोकॉपी (पेज)', 'ஜெராக்ஸ் (பக்கம்)', 'ಜೆರಾಕ್ಸ್ (ಪೇಜ್)', ['photocopy', 'ज़ेरॉक्स', 'जेरॉक्स', 'జిరాక్స', 'ஜெராக்ஸ', 'ಜೆರಾಕ್ಸ', 'ಝೆರಾಕ್ಸ']),
      item('print', 10, 'Printout (page)', 'ప్రింట్ (పేజీ)', 'प्रिंट (पेज)', 'பிரிண்ட் (பக்கம்)', 'ಪ್ರಿಂಟ್ (ಪೇಜ್)', ['print', 'ప్రింట', 'பிரிண்ட', 'ಪ್ರಿಂಟ']),
      item('notebook', 40, 'Notebook', 'నోట్ బుక్', 'नोटबुक', 'நோட்டு புத்தகம்', 'ನೋಟ್ ಬುಕ್', ['note book', 'कॉपी', 'నోట్ బుక', 'நோட்டு', 'ನೋಟ್ ಬುಕ', 'ನೋಟ್ಬುಕ']),
      item('pencil', 5, 'Pencil', 'పెన్సిల్', 'पेंसिल', 'பென்சில்', 'ಪೆನ್ಸಿಲ್', ['పెన్సిల', 'பென்சில', 'ಪೆನ್ಸಿಲ']),
      item('pen', 10, 'Pen', 'పెన్ను', 'पेन', 'பேனா', 'ಪೆನ್ನು', ['कलम', 'పెన్న', 'ಪೆನ್ನ']),
      item('lamination', 30, 'Lamination', 'లామినేషన్', 'लेमिनेशन', 'லேமினேஷன்', 'ಲ್ಯಾಮಿನೇಷನ್', ['laminate', 'లామినేషన', 'லேமினேஷன', 'ಲ್ಯಾಮಿನೇಷನ', 'ಲ್ಯಾಮಿನೇಶನ']),
      item('binding', 50, 'Spiral binding', 'స్పైరల్ బైండింగ్', 'स्पाइरल बाइंडिंग', 'ஸ்பைரல் பைண்டிங்', 'ಸ್ಪೈರಲ್ ಬೈಂಡಿಂಗ್', ['binding', 'बाइंडिंग', 'బైండింగ', 'பைண்டிங', 'ಬೈಂಡಿಂಗ']),
      item('photo', 60, 'Passport photos', 'పాస్‌పోర్ట్ ఫోటోలు', 'पासपोर्ट फोटो', 'பாஸ்போர்ட் போட்டோ', 'ಪಾಸ್‌ಪೋರ್ಟ್ ಫೋಟೋ', ['photo', 'passport photo', 'फोटो', 'ఫోటో', 'போட்டோ', 'ಫೋಟೋ', 'ಫೋಟೊ']),
    ],
  },
  {
    key: 'mobile', icon: '📱', flow: 'job', measures: false, text: REPAIR,
    name: names('Mobile repair / recharge', 'మొబైల్ రిపేర్ / రీఛార్జ్', 'मोबाइल रिपेयर / रिचार्ज', 'மொபைல் ரிப்பேர் / ரீசார்ஜ்', 'ಮೊಬೈಲ್ ರಿಪೇರಿ / ರೀಚಾರ್ಜ್'),
    line: names('Phones taken for repair, which are ready, what is owed', 'రిపేర్‌కు తీసుకున్న ఫోన్లు, ఏవి రెడీ, ఎంత రావాలి', 'रिपेयर के लिए आए फोन, कौन से तैयार, कितना बाकी', 'ரிப்பேருக்கு வந்த போன்கள், எது தயார், எவ்வளவு பாக்கி', 'ರಿಪೇರಿಗೆ ಬಂದ ಫೋನುಗಳು, ಯಾವುದು ರೆಡಿ, ಎಷ್ಟು ಬಾಕಿ'),
    catalog: [
      item('screen', 1500, 'Screen replacement', 'స్క్రీన్ మార్పు', 'स्क्रीन बदलना', 'ஸ்கிரீன் மாற்றம்', 'ಸ್ಕ್ರೀನ್ ಬದಲಾವಣೆ', ['screen', 'display', 'स्क्रीन', 'डिस्प्ले', 'స్క్రీన', 'డిస్ప్లే', 'ஸ்கிரீன', 'டிஸ்ப்ளே', 'ಸ್ಕ್ರೀನ', 'ಡಿಸ್ಪ್ಲೇ']),
      item('glass', 150, 'Tempered glass', 'టెంపర్డ్ గ్లాస్', 'टेम्पर्ड ग्लास', 'டெம்பர்டு கிளாஸ்', 'ಟೆಂಪರ್ಡ್ ಗ್ಲಾಸ್', ['glass', 'screen guard', 'tempered', 'ग्लास', 'గ్లాస', 'கிளாஸ', 'ಗ್ಲಾಸ']),
      item('battery', 800, 'Battery replacement', 'బ్యాటరీ మార్పు', 'बैटरी बदलना', 'பேட்டரி மாற்றம்', 'ಬ್ಯಾಟರಿ ಬದಲಾವಣೆ', ['battery', 'बैटरी', 'బ్యాటర', 'பேட்டர', 'ಬ್ಯಾಟರ']),
      item('charging', 400, 'Charging port repair', 'ఛార్జింగ్ పోర్ట్ రిపేర్', 'चार्जिंग पोर्ट रिपेयर', 'சார்ஜிங் போர்ட் ரிப்பேர்', 'ಚಾರ್ಜಿಂಗ್ ಪೋರ್ಟ್ ರಿಪೇರಿ', ['charging port', 'charging', 'चार्जिंग', 'ఛార్జింగ', 'சார்ஜிங', 'ಚಾರ್ಜಿಂಗ']),
      item('cover', 200, 'Back cover', 'బ్యాక్ కవర్', 'बैक कवर', 'பேக் கவர்', 'ಬ್ಯಾಕ್ ಕವರ್', ['cover', 'कवर', 'కవర', 'கவர', 'ಕವರ']),
      item('recharge', 299, 'Recharge', 'రీఛార్జ్', 'रिचार्ज', 'ரீசார்ஜ்', 'ರೀಚಾರ್ಜ್', ['रीचार्ज', 'రీఛార్జ', 'రీచార్జ', 'ரீசார்ஜ', 'ರೀಚಾರ್ಜ', 'ರಿಚಾರ್ಜ']),
      item('software', 300, 'Software', 'సాఫ్ట్‌వేర్', 'सॉफ्टवेयर', 'சாஃப்ட்வேர்', 'ಸಾಫ್ಟ್‌ವೇರ್', ['flashing', 'సాఫ్ట్వేర', 'சாஃப்ட்வேர', 'ಸಾಫ್ಟ್ವೇರ']),
      item('charger', 350, 'Charger', 'ఛార్జర్', 'चार्जर', 'சார்ஜர்', 'ಚಾರ್ಜರ್', ['ఛార్జర', 'சார்ஜர', 'ಚಾರ್ಜರ']),
    ],
  },
  {
    key: 'vegetables', icon: '🥬', flow: 'sale', measures: false,
    name: names('Vegetable / fruit vendor', 'కూరగాయలు / పండ్లు', 'सब्ज़ी / फल वाला', 'காய்கறி / பழக் கடை', 'ತರಕಾರಿ / ಹಣ್ಣಿನ ಅಂಗಡಿ'),
    line: names('The day’s sales and who will pay tomorrow', 'ఈ రోజు అమ్మకాలు, రేపు ఇస్తామన్న వాళ్లు', 'आज की बिक्री और कल देने वाले', 'இன்றைய விற்பனை, நாளை தருபவர்கள்', 'ಇಂದಿನ ಮಾರಾಟ, ನಾಳೆ ಕೊಡುವವರು'),
    catalog: [
      item('tomato', 30, 'Tomato (kg)', 'టమాటా (కేజీ)', 'टमाटर (किलो)', 'தக்காளி (கிலோ)', 'ಟೊಮೆಟೊ (ಕೆಜಿ)', ['tamatar', 'tamata', 'thakkali', 'టమాట', 'టొమాటో', 'ಟೊಮೆಟ', 'ಟೊಮೇಟ', 'ಟೊಮ್ಯಾಟ', 'ಟೊಮಾಟ']),
      item('onion', 35, 'Onion (kg)', 'ఉల్లిపాయలు (కేజీ)', 'प्याज़ (किलो)', 'வெங்காயம் (கிலோ)', 'ಈರುಳ್ಳಿ (ಕೆಜಿ)', ['pyaz', 'pyaaz', 'ullipaya', 'vengayam', 'प्याज', 'ఉల్లి', 'வெங்காய', 'eerulli', 'irulli', 'ಉಳ್ಳಾಗಡ್ಡ']),
      item('potato', 30, 'Potato (kg)', 'బంగాళదుంపలు (కేజీ)', 'आलू (किलो)', 'உருளைக்கிழங்கு (கிலோ)', 'ಆಲೂಗಡ್ಡೆ (ಕೆಜಿ)', ['aloo', 'alu', 'bangaladumpa', 'urulai', 'బంగాళదుంప', 'బంగాళాదుంప', 'ఆలూ', 'உருளை', 'aloogadde', 'alugadde', 'ಆಲೂಗಡ್ಡ', 'ಆಲುಗಡ್ಡ', 'ಬಟಾಟ']),
      item('chilli', 80, 'Green chilli (kg)', 'పచ్చిమిర్చి (కేజీ)', 'हरी मिर्च (किलो)', 'பச்சை மிளகாய் (கிலோ)', 'ಹಸಿ ಮೆಣಸಿನಕಾಯಿ (ಕೆಜಿ)', ['chilli', 'chili', 'mirchi', 'mirch', 'मिर्च', 'మిర్చి', 'மிளகாய', 'menasinakayi', 'ಮೆಣಸಿನ', 'ಹಸಿಮೆಣಸ']),
      item('brinjal', 40, 'Brinjal (kg)', 'వంకాయలు (కేజీ)', 'बैंगन (किलो)', 'கத்திரிக்காய் (கிலோ)', 'ಬದನೆಕಾಯಿ (ಕೆಜಿ)', ['baingan', 'vankaya', 'kathirikai', 'వంకాయ', 'கத்தரிக்க', 'கத்திரிக்க', 'badanekayi', 'ಬದನೆ']),
      item('greens', 15, 'Leafy greens (bunch)', 'ఆకుకూర (కట్ట)', 'पालक (गड्डी)', 'கீரை (கட்டு)', 'ಸೊಪ್ಪು (ಕಟ್ಟು)', ['greens', 'palak', 'spinach', 'aakukura', 'keerai', 'साग', 'soppu', 'ಪಾಲಕ']),
      item('coriander', 10, 'Coriander (bunch)', 'కొత్తిమీర (కట్ట)', 'धनिया (गड्डी)', 'கொத்தமல்லி (கட்டு)', 'ಕೊತ್ತಂಬರಿ (ಕಟ್ಟು)', ['dhaniya', 'dhania', 'kothimeera', 'kothamalli', 'kottambari', 'kothambari']),
      item('banana', 50, 'Banana (dozen)', 'అరటిపండ్లు (డజన్)', 'केला (दर्जन)', 'வாழைப்பழம் (டஜன்)', 'ಬಾಳೆಹಣ್ಣು (ಡಜನ್)', ['kela', 'arati', 'vazhai', 'అరటి', 'வாழை', 'balehannu', 'ಬಾಳೆ']),
    ],
  },
  {
    key: 'salon', icon: '💈', flow: 'sale', measures: false,
    name: names('Salon / barber', 'సెలూన్ / బార్బర్', 'सैलून / नाई', 'சலூன் / முடி திருத்தகம்', 'ಸಲೂನ್ / ಕ್ಷೌರಿಕ'),
    line: names('Each service done today, and who paid how', 'ఈ రోజు చేసిన ప్రతి సర్వీస్, ఎవరు ఎలా కట్టారు', 'आज की हर सर्विस और किसने कैसे पैसे दिए', 'இன்று செய்த ஒவ்வொரு சேவை, யார் எப்படி கட்டினார்', 'ಇಂದು ಮಾಡಿದ ಪ್ರತಿ ಸರ್ವಿಸ್, ಯಾರು ಹೇಗೆ ಕಟ್ಟಿದರು'),
    catalog: [
      item('kids_cut', 80, 'Kids haircut', 'పిల్లల హెయిర్ కట్', 'बच्चों का हेयर कट', 'குழந்தை ஹேர் கட்', 'ಮಕ್ಕಳ ಹೇರ್ ಕಟ್', ['kids cut', 'child haircut', 'ಮಕ್ಕಳ ಹೇರ್ ಕಟ', 'ಮಕ್ಕಳ ಕಟಿಂಗ',
        'bacchon ki cutting', 'bachchon ki cutting', 'bacchon ka cutting', 'bacche ki cutting', 'bachche ki cutting', 'baccha cutting', 'kids cutting',
        'बच्चों की कटिंग', 'बच्चे की कटिंग', 'pillala cutting', 'పిల్లల కటింగ', 'குழந்தை கட்டிங']),
      item('haircut', 100, 'Haircut', 'హెయిర్ కట్', 'हेयर कट', 'ஹேர் கட்', 'ಹೇರ್ ಕಟ್', ['hair cut', 'హెయిర్ కట', 'ஹேர் கட', 'ಹೇರ್ ಕಟ', 'ಕಟಿಂಗ',
        'cutting', 'hair cutting', 'baal cutting', 'bal cutting', 'baal katna', 'कटिंग', 'बाल कटिंग', 'बाल कटाई', 'కటింగ', 'కటింగ్', 'கட்டிங', 'கட்டிங்', 'চুল কাটা']),
      item('shave', 50, 'Shave', 'షేవింగ్', 'शेव', 'ஷேவிங்', 'ಶೇವಿಂಗ್', ['shaving', 'शेविंग', 'షేవ', 'ஷேவ', 'ಶೇವ', 'ಷೇವ',
        'dadi', 'daadi', 'dadhi', 'daadhi', 'dadi bana', 'daadhi bana', 'दाढ़ी', 'दाढ़ी बनाना', 'gaddam', 'గడ్డం గీయ', 'দাড়ি কামানো', 'দাড়ি']),
      item('beard', 60, 'Beard trim', 'గడ్డం ట్రిమ్', 'दाढ़ी ट्रिम', 'தாடி டிரிம்', 'ಗಡ್ಡ ಟ್ರಿಮ್', ['beard', 'trim', 'ट्रिम', 'ట్రిమ', 'டிரிம', 'ಟ್ರಿಮ', 'dadi trim', 'daadhi trim', 'daadi trim', 'beard trim', 'दाढ़ी ट्रिम']),
      item('facial', 400, 'Facial', 'ఫేషియల్', 'फेशियल', 'ஃபேஷியல்', 'ಫೇಶಿಯಲ್', ['ఫేషియల', 'ஃபேஷியல', 'பேஷியல', 'ಫೇಶಿಯಲ', 'ಫೇಷಿಯಲ']),
      item('colour', 350, 'Hair colour', 'హెయిర్ కలర్', 'हेयर कलर', 'ஹேர் கலர்', 'ಹೇರ್ ಕಲರ್', ['hair color', 'colour', 'color', 'dye', 'कलर', 'కలర', 'கலர', 'ಕಲರ']),
      item('massage', 150, 'Head massage', 'హెడ్ మసాజ్', 'सिर की मालिश', 'தலை மசாஜ்', 'ಹೆಡ್ ಮಸಾಜ್', ['massage', 'malish', 'मालिश', 'मसाज', 'మసాజ', 'மசாஜ', 'ಮಸಾಜ', 'ಮಾಲಿಶ', 'champi', 'chumpi', 'chempi', 'चंपी', 'चम्पी', 'head massage', 'sir ki malish']),
      item('threading', 40, 'Threading', 'థ్రెడింగ్', 'थ्रेडिंग', 'த்ரெட்டிங்', 'ಥ್ರೆಡಿಂಗ್', ['థ్రెడింగ', 'த்ரெட்டிங', 'ಥ್ರೆಡಿಂಗ', 'ತ್ರೆಡಿಂಗ']),
    ],
  },
  {
    key: 'carpenter', icon: '🪚', flow: 'job', measures: false, text: WORK,
    name: names('Carpenter', 'వడ్రంగి', 'बढ़ई', 'தச்சர்', 'ಬಡಗಿ'),
    line: names('Furniture orders, advance taken, delivery dates', 'ఫర్నిచర్ ఆర్డర్లు, తీసుకున్న అడ్వాన్స్, డెలివరీ తేదీలు', 'फर्नीचर के ऑर्डर, लिया हुआ एडवांस, डिलीवरी की तारीख', 'ஃபர்னிச்சர் ஆர்டர்கள், வாங்கிய அட்வான்ஸ், டெலிவரி தேதிகள்', 'ಫರ್ನಿಚರ್ ಆರ್ಡರುಗಳು, ತೆಗೆದುಕೊಂಡ ಅಡ್ವಾನ್ಸ್, ಡೆಲಿವರಿ ದಿನಾಂಕಗಳು'),
    catalog: [
      item('door', 2500, 'Door work', 'తలుపు పని', 'दरवाज़े का काम', 'கதவு வேலை', 'ಬಾಗಿಲು ಕೆಲಸ', ['door', 'darwaza', 'दरवाज़ा', 'दरवाजा', 'తలుపు', 'கதவு', 'bagilu', 'ಬಾಗಿಲ']),
      item('window', 1800, 'Window work', 'కిటికీ పని', 'खिड़की का काम', 'ஜன்னல் வேலை', 'ಕಿಟಕಿ ಕೆಲಸ', ['window', 'khidki', 'खिड़की', 'కిటికీ', 'ஜன்னல', 'kitaki', 'ಕಿಟಕಿ']),
      item('cot', 6000, 'Cot', 'మంచం', 'पलंग', 'கட்டில்', 'ಮಂಚ', ['bed', 'palang', 'మంచ', 'கட்டில', 'mancha']),
      item('table', 3000, 'Table', 'టేబుల్', 'टेबल', 'மேசை', 'ಟೇಬಲ್', ['मेज', 'బల్ల', 'టేబుల', 'டேபிள', 'ಟೇಬಲ', 'ಮೇಜು']),
      item('chair', 1200, 'Chair', 'కుర్చీ', 'कुर्सी', 'நாற்காலி', 'ಕುರ್ಚಿ', ['kursi', 'kurchi', 'ಚೇರ್']),
      item('cupboard', 2000, 'Cupboard', 'అల్మారా', 'अलमारी', 'அலமாரி', 'ಕಪಾಟು', ['shelf', 'almirah', 'almari', 'అల్మార', 'அலமார', 'ಕಪಾಟ', 'ಬೀರು', 'ಅಲ್ಮಾರ', 'ಅಲ್ಮೇರ']),
      item('polish', 1500, 'Polish work', 'పాలిష్ పని', 'पॉलिश का काम', 'பாலிஷ் வேலை', 'ಪಾಲಿಶ್ ಕೆಲಸ', ['polish', 'polishing', 'पॉलिश', 'పాలిష', 'பாலிஷ', 'ಪಾಲಿಶ', 'ಪಾಲಿಷ']),
      item('repair', 300, 'Furniture repair', 'ఫర్నిచర్ రిపేర్', 'फर्नीचर रिपेयर', 'ஃபர்னிச்சர் ரிப்பேர்', 'ಫರ್ನಿಚರ್ ರಿಪೇರಿ', ['repair', 'रिपेयर', 'రిపేర', 'ரிப்பேர', 'ರಿಪೇರ']),
    ],
  },
].map((b) => ({ ...b, text: b.key === 'tailor' ? NONE : merge(GENERAL, b.flow === 'sale' ? SALE : NONE, b.text ?? NONE) }));

// The languages added later: every name, line, screen word and price-list item from the phrase dictionary
for (const b of BUSINESSES) {
  for (const l of NEW_LANGS) {
    b.name[l] ??= tr(l, b.name.en);
    b.line[l] ??= tr(l, b.line.en);
    if (b.text?.en) b.text[l] ??= Object.fromEntries(Object.entries(b.text.en).map(([k, v]) => [k, tr(l, v)]));
  }
  for (const row of b.catalog) addMore(row);
}
// A price-list row's names in the newer languages (row.more), which are words it is asked for by, too
function addMore(row) {
  if (row.more) return;
  row.more = Object.fromEntries(NEW_LANGS.map((l) => [l, tr(l, row[3])]));
  const said = Object.values(row.more).map(base).filter((n) => n && !row[7].includes(n));
  if (said.length) row[7] = [...row[7], ...new Set(said)];
}
const BY_KEY = new Map(BUSINESSES.map((b) => [b.key, b]));
export const businessOf = (key) => BY_KEY.get(key) ?? BY_KEY.get('tailor');
export const isBusiness = (key) => BY_KEY.has(key);

// Example sentences for the Counter, made from the shop's own price list so each one is understood.
// [kind, sentence]: kind picks the icon beside it.
const WORDS = {
  en: { who: 'Lakshmi', two: 'two', one: 'one', credit: 'on credit', paid: 'Lakshmi paid 200', owe: 'How much does Lakshmi owe?', owers: 'Who owes money?', today: 'How much came in today?', ready: 'ready Friday' },
  te: { who: 'లక్ష్మి', two: 'రెండు', one: 'ఒకటి', credit: 'అప్పు', paid: 'లక్ష్మి 200 కట్టారు', owe: 'లక్ష్మి ఎంత బాకీ ఉంది?', owers: 'ఎవరు డబ్బు ఇవ్వాలి?', today: 'ఈ రోజు ఎంత వచ్చింది?', ready: 'శుక్రవారం రెడీ' },
  hi: { who: 'लक्ष्मी', two: 'दो', one: 'एक', credit: 'उधार', paid: 'लक्ष्मी ने 200 दिए', owe: 'लक्ष्मी का कितना बाकी है?', owers: 'किसके पैसे बाकी हैं?', today: 'आज कितना आया?', ready: 'शुक्रवार को तैयार' },
  kn: { who: 'ಲಕ್ಷ್ಮಿ', two: 'ಎರಡು', one: 'ಒಂದು', credit: 'ಸಾಲ', paid: 'ಲಕ್ಷ್ಮಿ 200 ಕೊಟ್ಟರು', owe: 'ಲಕ್ಷ್ಮಿ ಎಷ್ಟು ಬಾಕಿ?', owers: 'ಯಾರು ದುಡ್ಡು ಕೊಡಬೇಕು?', today: 'ಇಂದು ಎಷ್ಟು ಬಂತು?', ready: 'ಶುಕ್ರವಾರ ರೆಡಿ' },
  ta: { who: 'லக்ஷ்மி', two: 'இரண்டு', one: 'ஒரு', credit: 'கடன்', paid: 'லக்ஷ்மி 200 கட்டினாங்க', owe: 'லக்ஷ்மி எவ்வளவு பாக்கி?', owers: 'யார் பணம் தர வேண்டும்?', today: 'இன்று எவ்வளவு வந்தது?', ready: 'வெள்ளிக்கிழமை ரெடி' },
};
for (const l of NEW_LANGS) WORDS[l] ??= Object.fromEntries(Object.entries(WORDS.en).map(([k, v]) => [k, tr(l, v)]));
// Every English phrase of the business data, for scripts/translate.mjs to put into the newer languages
export function englishPhrases() {
  const out = new Set();
  for (const b of BUSINESSES) {
    out.add(b.name.en); out.add(b.line.en);
    for (const v of Object.values(b.text?.en ?? {})) out.add(v);
    for (const row of b.catalog) out.add(row[3]);
  }
  for (const v of Object.values(WORDS.en)) out.add(v);
  return [...out].filter((x) => typeof x === 'string' && x.trim());
}
export function examplesFor(b, lang) {
  if (b.key === 'tailor') return null; // the tailor's own examples are on the page already
  const w = WORDS[lang] ?? WORDS.en;
  const n = { en: 3, te: 4, hi: 5, ta: 6, kn: 10 }[lang] ?? 3;
  const [a, c] = b.catalog.map((row) => base(NEW_LANGS.includes(lang) ? row.more?.[lang] ?? row[3] : row[n]));
  const order = `${w.who} ${w.two} ${a} ${w.one} ${c}`;
  return [
    ['new_order', b.flow === 'job' ? `${order} ${w.ready}` : order],
    ...(b.flow === 'sale' ? [['new_order', `${order} ${w.credit}`]] : []),
    ['payment', w.paid],
    ['question', w.owe],
    ['question', w.owers],
    ['question', w.today],
  ];
}

// What the pages need to know about a business (no keywords: those stay on the server).
// The first few things on its price list, as the welcome page shows them: "Rice ₹60/kg".
const NAME_AT = { en: 3, te: 4, hi: 5, ta: 6, kn: 10 };
const sampleOf = (b) => Object.fromEntries([...LANGS, ...NEW_LANGS].map((l) => [l, b.catalog.slice(0, 3).map((row) => {
  const name = String((NAME_AT[l] ? row[NAME_AT[l]] : row.more?.[l]) || row[3]);
  return { name: base(name), unit: name.match(/\(([^)]*)\)/)?.[1] ?? '', price: row[2] };
})]));
export const publicBusiness = (b) => ({ key: b.key, icon: b.icon, name: b.name, line: b.line, flow: b.flow, measures: b.measures, byMoney: Boolean(b.bareMoney), details: publicDetails(b.key), sample: sampleOf(b) });
