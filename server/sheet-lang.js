// A dictated sheet in one language. People mix languages while they speak ("Top measurements వచ్చేసి
// నడుము ఐదు cm"), but the sheet they read back should be in one: every heading, measurement name and
// style word is put into the language of the speaker. Words this file does not know (a name, a brand,
// an unusual part) are left exactly as they were said, so nothing is ever lost or invented.
import { KEYWORDS, MEASURE_FIELDS } from './lexicon.js';
import { normalize, findKw, prepare } from './text.js';

export const SHEET_LANGS = ['en', 'te', 'hi', 'ta', 'kn'];

// The 10 measurements the app knows, named as the rest of the screen names them.
const FIELD_NAMES = {
  chest: ['Chest', 'ఛాతీ', 'छाती', 'மார்பு'],
  waist: ['Waist', 'నడుము', 'कमर', 'இடுப்பு'],
  length: ['Length', 'పొడవు', 'लंबाई', 'நீளம்'],
  shoulder: ['Shoulder', 'భుజం', 'कंधा', 'தோள்'],
  sleeve: ['Sleeve', 'స్లీవ్', 'आस्तीन', 'ஸ்லீவ்'],
  neck: ['Neck', 'మెడ', 'गला', 'கழுத்து'],
  hip: ['Hip', 'హిప్', 'कूल्हा', 'ஹிப்'],
  thigh: ['Thigh', 'తొడ', 'जांघ', 'தொடை'],
  knee: ['Knee', 'మోకాలు', 'घुटना', 'முழங்கால்'],
  bottom: ['Bottom', 'మోరీ', 'मोहरी', 'மோரி'],
};

// Other words of a tailoring sheet: [English, Telugu, Hindi, Tamil, ...other ways it is said or written].
// A row may be more than one word ("full hands"); the longest match wins.
const WORDS = [
  // garments and headings
  ['Dress', 'డ్రెస్', 'ड्रेस', 'டிரஸ்', 'dresses', 'డ్రెస్సు', 'డ్రెస్సులు'],
  ['Blouse', 'బ్లౌజ్', 'ब्लाउज', 'பிளவுஸ்', 'blouses', 'బ్లౌజు', 'ब्लाउज़', 'ப்ளவுஸ்'],
  ['Top', 'టాప్', 'टॉप', 'டாப்', 'tops'],
  ['Total', 'మొత్తం', 'कुल', 'மொத்த'],
  ['All', 'అన్ని', 'सभी', 'எல்லா'],
  ['Maximum', 'గరిష్టం', 'अधिकतम', 'அதிகபட்சம்', 'max'],
  ['Minimum', 'కనీసం', 'न्यूनतम', 'குறைந்தபட்சம்', 'min'],
  ['Height', 'ఎత్తు', 'ऊँचाई', 'உயரம்', 'హైట్', 'हाइट'],
  ['Pant', 'ప్యాంట్', 'पैंट', 'பேண்ட்', 'pants', 'ప్యాంటు', 'பேன்ட்'],
  ['Kurti', 'కుర్తీ', 'कुर्ती', 'குர்தி', 'kurthi', 'కుర్తి'],
  ['Kurta', 'కుర్తా', 'कुर्ता', 'குர்தா', 'kurtha'],
  ['Shirt', 'షర్ట్', 'शर्ट', 'சட்டை', 'shirts', 'షర్టు', 'చొక్కా', 'ஷர்ட்'],
  ['Saree', 'చీర', 'साड़ी', 'சேலை', 'sari', 'sarees'],
  ['Lehenga', 'లెహంగా', 'लहंगा', 'லெஹங்கா', 'langa', 'లంగా'],
  ['Frock', 'ఫ్రాక్', 'फ्रॉक', 'ஃப்ராக்'],
  ['Measurements', 'కొలతలు', 'नाप', 'அளவுகள்', 'measurement', 'కొలత', 'माप', 'அளவு'],
  ['Numbers', 'నంబర్లు', 'नंबर', 'எண்கள்'],
  ['Note', 'గమనిక', 'नोट', 'குறிப்பு', 'descriptive note'],
  // the ten measurements, as English words written in Indian letters
  ['Neck', 'మెడ', 'गला', 'கழுத்து', 'నెక్', 'नेक', 'நெக்'],
  ['Length', 'పొడవు', 'लंबाई', 'நீளம்', 'లెంత్', 'लेंथ', 'லெந்த்', 'लम्बाई'],
  ['Waist', 'నడుము', 'कमर', 'இடுப்பு', 'వెయిస్ట్', 'वेस्ट', 'வெயிஸ்ட்'],
  ['Chest', 'ఛాతీ', 'छाती', 'மார்பு', 'చెస్ట్', 'चेस्ट', 'செஸ்ட்'],
  ['Shoulder', 'భుజం', 'कंधा', 'தோள்', 'షోల్డర్', 'शोल्डर', 'ஷோல்டர்', 'భుజాలు'],
  ['Sleeve', 'స్లీవ్', 'आस्तीन', 'ஸ்லீவ்', 'स्लीव', 'sleeves'],
  // where on the garment
  ['Back', 'వెనుక', 'पीछे', 'பின்புறம்', 'బ్యాక్', 'बैक', 'பேக்', 'backside'],
  ['Front', 'ముందు', 'सामने', 'முன்புறம்', 'ఫ్రంట్', 'फ्रंट', 'ஃப்ரண்ட்'],
  ['Side', 'సైడ్', 'साइड', 'சைடு', 'పక్క'],
  ['Upper', 'పై', 'ऊपर', 'மேல்', 'అప్పర్'],
  ['Lower', 'కింది', 'नीचे', 'கீழ்', 'లోయర్'],
  ['Full', 'ఫుల్', 'फुल', 'ஃபுல்', 'పూర్తి', 'पूरा', 'முழு'],
  ['Half', 'హాఫ్', 'हाफ', 'ஹாஃப்', 'సగం', 'आधा', 'அரை'],
  ['Round', 'రౌండ్', 'राउंड', 'ரவுண்ட்', 'గుండ్రం', 'गोल'],
  // parts
  ['Hands', 'చేతులు', 'बाजू', 'கை', 'hand', 'హ్యాండ్స్', 'హాండ్స్', 'చేతి', 'చేయి', 'हाथ', 'बांह'],
  ['Collar', 'కాలర్', 'कॉलर', 'காலர்', 'कालर'],
  ['Cuff', 'కఫ్', 'कफ', 'கஃப்', 'கப்'],
  ['Armhole', 'ఆర్మ్‌హోల్', 'आर्महोल', 'ஆர்ம்ஹோல்', 'arm hole', 'ఆర్మ్ హోల్', 'चंद्रा'],
  ['Arm', 'ఆర్మ్', 'बांह', 'கை', 'arms'],
  ['Wrist', 'మణికట్టు', 'कलाई', 'மணிக்கட்டு'],
  ['Elbow', 'మోచేయి', 'कोहनी', 'முழங்கை'],
  ['Ankle', 'చీలమండ', 'टखना', 'கணுக்கால்', 'ఆంకిల్', 'टखने'],
  ['Palm', 'అరిచేయి', 'हथेली', 'உள்ளங்கை'],
  ['Floor', 'నేల', 'ज़मीन', 'தரை', 'ఫ్లోర్', 'जमीन'],
  ['Bust', 'బస్ట్', 'बस्ट', 'பஸ்ட்'],
  ['Pocket', 'పాకెట్', 'जेब', 'பாக்கெட்', 'pockets', 'జేబు', 'पॉकेट'],
  ['Zip', 'జిప్', 'ज़िप', 'ஜிப்', 'zipper', 'जिप'],
  ['Lining', 'లైనింగ్', 'लाइनिंग', 'லைனிங்', 'అస్తరు', 'अस्तर'],
  ['Piping', 'పైపింగ్', 'पाइपिंग', 'பைப்பிங்', 'பைப்'],
  ['Slit', 'స్లిట్', 'स्लिट', 'ஸ்லிட்', 'కట్', 'चाक'],
  ['Flare', 'ఫ్లేర్', 'घेर', 'ஃப்ளேர்', 'flair', 'ఘేరా', 'घेरा'],
  ['Yoke', 'యోక్', 'योक', 'யோக்'],
  ['Dart', 'డార్ట్', 'डार्ट', 'டார்ட்', 'darts'],
  ['Design', 'డిజైన్', 'डिज़ाइन', 'டிசைன்', 'डिजाइन'],
  ['Thread', 'దారం', 'धागा', 'நூல்', 'threads', 'థ్రెడ్', 'దారాలు'],
  ['Tassels', 'కుచ్చులు', 'लटकन', 'குஞ்சம்', 'tassel', 'latkan', 'కుచ్చు', 'టాసల్స్', 'टसल्स'],
  ['Hooks', 'హుక్స్', 'हुक', 'ஹூக்', 'hook', 'హుక్కులు'],
  ['Buttons', 'బటన్లు', 'बटन', 'பட்டன்', 'button', 'బటన్', 'గుండీలు'],
  ['Rise', 'రైజ్', 'आसन', 'ரைஸ்'],
  // how it should be
  ['deep', 'డీప్', 'गहरा', 'ஆழம்', 'depth', 'లోతు', 'లోతుగా', 'डीप', 'गहरी', 'டீப்', 'ஆழமான'],
  ['boat', 'బోట్', 'बोट', 'போட்'],
  ['square', 'స్క్వేర్', 'चौकोर', 'சதுரம்', 'स्क्वेयर', 'ஸ்கொயர்'],
  ['puff', 'పఫ్', 'पफ', 'பஃப்', 'பப்'],
  ['sleeveless', 'స్లీవ్‌లెస్', 'स्लीवलेस', 'ஸ்லீவ்லெஸ்', 'స్లీవ్ లెస్'],
  ['backless', 'బ్యాక్‌లెస్', 'बैकलेस', 'பேக்லெஸ்'],
  ['umbrella', 'అంబ్రెల్లా', 'अम्ब्रेला', 'அம்ப்ரெல்லா'],
  ['straight', 'స్ట్రెయిట్', 'सीधा', 'நேராக', 'స్ట్రైట్', 'स्ट्रेट'],
  ['plain', 'ప్లెయిన్', 'सादा', 'பிளைன்', 'ప్లేన్', 'प्लेन'],
  ['heavy', 'హెవీ', 'भारी', 'ஹெவி', 'हेवी'],
  ['tight', 'టైట్', 'टाइट', 'டைட்', 'బిగుతుగా', 'कसा'],
  ['loose', 'లూజ్', 'ढीला', 'லூஸ்', 'వదులుగా', 'लूज़', 'लूज'],
  ['high', 'హై', 'ऊंचा', 'உயரம்', 'ఎత్తు', 'हाई'],
  ['wide', 'వెడల్పు', 'चौड़ा', 'அகலம்', 'వైడ్'],
  ['narrow', 'సన్నగా', 'पतला', 'குறுகிய', 'నారో'],
  ['long', 'పొడుగు', 'लंबा', 'நீளமான', 'లాంగ్', 'लम्बा'],
  ['short', 'పొట్టి', 'छोटा', 'குட்டை', 'షార్ట్', 'शॉर्ट'],
  ['little', 'కొంచెం', 'थोड़ा', 'கொஞ்சம்', 'కొంచం', 'slightly'],
];

// Kannada for every row above, keyed by the row's English word: [Kannada, ...other ways it is said or written].
const KANNADA_WORDS = {
  Total: ['ಒಟ್ಟು'], All: ['ಎಲ್ಲಾ'], Maximum: ['ಗರಿಷ್ಠ'], Minimum: ['ಕನಿಷ್ಠ'], Height: ['ಎತ್ತರ', 'ಹೈಟ್'],
  Dress: ['ಡ್ರೆಸ್', 'ಡ್ರೆಸ್ಸು', 'ಡ್ರೆಸ್‌ಗಳು'], Blouse: ['ಬ್ಲೌಸ್', 'ಬ್ಲೌಸು', 'ರವಿಕೆ'], Top: ['ಟಾಪ್'], Pant: ['ಪ್ಯಾಂಟ್', 'ಪ್ಯಾಂಟು'],
  Kurti: ['ಕುರ್ತಿ'], Kurta: ['ಕುರ್ತಾ'], Shirt: ['ಶರ್ಟ್', 'ಶರ್ಟು', 'ಅಂಗಿ'], Saree: ['ಸೀರೆ'], Lehenga: ['ಲೆಹೆಂಗಾ', 'ಲಂಗ'], Frock: ['ಫ್ರಾಕ್'],
  Measurements: ['ಅಳತೆಗಳು', 'ಅಳತೆ'], Numbers: ['ಸಂಖ್ಯೆಗಳು'], Note: ['ಸೂಚನೆ'],
  Neck: ['ಕುತ್ತಿಗೆ', 'ನೆಕ್', 'ಕತ್ತು'], Length: ['ಉದ್ದ', 'ಲೆಂಥ್'], Waist: ['ಸೊಂಟ', 'ವೇಸ್ಟ್'], Chest: ['ಎದೆ', 'ಚೆಸ್ಟ್'],
  Shoulder: ['ಭುಜ', 'ಶೋಲ್ಡರ್'], Sleeve: ['ತೋಳು', 'ಸ್ಲೀವ್'],
  Back: ['ಹಿಂದಿನ', 'ಬ್ಯಾಕ್', 'ಹಿಂದೆ', 'ಹಿಂಭಾಗ'], Front: ['ಮುಂದಿನ', 'ಫ್ರಂಟ್', 'ಮುಂದೆ', 'ಮುಂಭಾಗ'], Side: ['ಸೈಡ್', 'ಪಕ್ಕ'],
  Upper: ['ಮೇಲಿನ', 'ಅಪ್ಪರ್'], Lower: ['ಕೆಳಗಿನ', 'ಲೋವರ್'], Full: ['ಫುಲ್', 'ಪೂರ್ತಿ'], Half: ['ಹಾಫ್', 'ಅರ್ಧ'], Round: ['ರೌಂಡ್', 'ದುಂಡು'],
  Hands: ['ಕೈಗಳು', 'ಕೈ', 'ಹ್ಯಾಂಡ್ಸ್'], Collar: ['ಕಾಲರ್'], Cuff: ['ಕಫ್'], Armhole: ['ಆರ್ಮ್‌ಹೋಲ್', 'ಆರ್ಮ್ ಹೋಲ್'], Arm: ['ಆರ್ಮ್'],
  Wrist: ['ಮಣಿಕಟ್ಟು'], Elbow: ['ಮೊಣಕೈ'], Ankle: ['ಕಣಕಾಲು', 'ಆಂಕಲ್'], Palm: ['ಅಂಗೈ'], Floor: ['ನೆಲ', 'ಫ್ಲೋರ್'], Bust: ['ಬಸ್ಟ್'],
  Pocket: ['ಪಾಕೆಟ್', 'ಜೇಬು'], Zip: ['ಜಿಪ್'], Lining: ['ಲೈನಿಂಗ್', 'ಅಸ್ತರ'], Piping: ['ಪೈಪಿಂಗ್'], Slit: ['ಸ್ಲಿಟ್'], Flare: ['ಫ್ಲೇರ್', 'ಘೇರಾ'],
  Yoke: ['ಯೋಕ್'], Dart: ['ಡಾರ್ಟ್'], Design: ['ಡಿಸೈನ್'], Thread: ['ದಾರ', 'ಥ್ರೆಡ್'], Tassels: ['ಕುಚ್ಚು', 'ಗೊಂಡೆ', 'ಟ್ಯಾಸಲ್ಸ್'],
  Hooks: ['ಹುಕ್ಸ್', 'ಹುಕ್'], Buttons: ['ಬಟನ್‌ಗಳು', 'ಬಟನ್', 'ಗುಂಡಿ'], Rise: ['ರೈಸ್'],
  deep: ['ಡೀಪ್', 'ಆಳ', 'ಆಳವಾಗಿ'], boat: ['ಬೋಟ್'], square: ['ಸ್ಕ್ವೇರ್', 'ಚೌಕ'], puff: ['ಪಫ್'], sleeveless: ['ಸ್ಲೀವ್‌ಲೆಸ್', 'ಸ್ಲೀವ್ ಲೆಸ್'],
  backless: ['ಬ್ಯಾಕ್‌ಲೆಸ್'], umbrella: ['ಅಂಬ್ರೆಲಾ'], straight: ['ಸ್ಟ್ರೈಟ್', 'ನೇರ'], plain: ['ಪ್ಲೇನ್'], heavy: ['ಹೆವಿ'],
  tight: ['ಟೈಟ್', 'ಬಿಗಿ'], loose: ['ಲೂಸ್', 'ಸಡಿಲ'], high: ['ಹೈ', 'ಎತ್ತರ'], wide: ['ಅಗಲ', 'ವೈಡ್'], narrow: ['ಕಿರಿದು'],
  long: ['ಉದ್ದನೆಯ', 'ಲಾಂಗ್'], short: ['ಚಿಕ್ಕ', 'ಶಾರ್ಟ್'], little: ['ಸ್ವಲ್ಪ'],
};
for (const row of WORDS) {
  const said = KANNADA_WORDS[row[0]];
  row.kn = said ? said[0] : row[0];
  if (said) row.push(...said);
}
const KANNADA_FIELDS = { chest: 'ಎದೆ', waist: 'ಸೊಂಟ', length: 'ಉದ್ದ', shoulder: 'ಭುಜ', sleeve: 'ತೋಳು', neck: 'ಕುತ್ತಿಗೆ', hip: 'ಹಿಪ್',
  thigh: 'ತೊಡೆ', knee: 'ಮೊಣಕಾಲು', bottom: 'ಬಾಟಮ್' };
for (const [f, name] of Object.entries(KANNADA_FIELDS)) FIELD_NAMES[f].kn = name;

// Where a language's word sits in a row (Kannada is held under its own name, set just above).
const IX = { en: 0, te: 1, hi: 2, ta: 3, kn: 'kn' };

// Every way a row is said -> the row. Longest first, so "arm hole" is read before "arm".
const ROWS = [];
for (const row of WORDS) for (const said of row) ROWS.push({ words: normalize(said).split(' ').filter(Boolean), row });
ROWS.sort((a, b) => b.words.length - a.words.length);
const FIELD_KW = MEASURE_FIELDS.filter((f) => FIELD_NAMES[f]).map((f) => ({ f, p: prepare(KEYWORDS[f]) }));

const UP_TO_BEFORE = [['up', 'to'], ['down', 'to'], ['upto'], ['till'], ['until']];
const UP_TO_AFTER = new Set(['దాకా', 'వరకు', 'వరకూ', 'तक', 'तलक', 'வரை', 'வரையிலும்', 'ವರೆಗೆ', 'ವರೆಗೂ', 'ತನಕ'].map(normalize));
const UP_TO = { en: (x) => `up to ${x}`, te: (x) => `${x} వరకు`, hi: (x) => `${x} तक`, ta: (x) => `${x} வரை`, kn: (x) => `${x} ವರೆಗೆ` };

const SCRIPTS = { te: /[ఀ-౿]/g, hi: /[ऀ-ॿ]/g, ta: /[஀-௿]/g, kn: /[ಀ-೿]/g };

// The language a sentence was spoken in: the Indian script most of it is written in. A sentence in Latin
// letters alone says nothing (English, or any language typed in English letters), so the screen's language stands.
export function spokenLang(text, fallback = null) {
  const s = String(text ?? '');
  let best = null;
  let most = 0;
  for (const [lang, re] of Object.entries(SCRIPTS)) {
    const n = (s.match(re) ?? []).length;
    if (n > most) { most = n; best = lang; }
  }
  return most >= 2 ? best : (SHEET_LANGS.includes(fallback) ? fallback : null);
}

// One phrase, word by word, into `lang`. Numbers and unknown words stay as they are.
export function phraseIn(phrase, lang, { capital = false } = {}) {
  const ix = IX[lang];
  const raw = String(phrase ?? '').trim().split(/\s+/).filter(Boolean);
  if (ix === undefined || !raw.length) return String(phrase ?? '').trim();
  const norms = raw.map((w) => normalize(w));
  const out = [];
  let i = 0;
  while (i < raw.length) {
    // "up to knee" / "మోకాలు వరకు": the same thing, said the way this language says it
    const before = UP_TO_BEFORE.find((cue) => cue.every((w, k) => norms[i + k] === w) && i + cue.length < raw.length);
    if (before) {
      out.push(UP_TO[lang](phraseIn(raw.slice(i + before.length).join(' '), lang).toLowerCase()));
      break;
    }
    const after = norms.findIndex((n, k) => k > i && UP_TO_AFTER.has(n));
    if (after > i && after === raw.length - 1) {
      out.push(UP_TO[lang](phraseIn(raw.slice(i, after).join(' '), lang).toLowerCase()));
      break;
    }
    const hit = ROWS.find((r) => r.words.length && r.words.every((w, k) => norms[i + k] === w));
    if (hit) {
      out.push(lang === 'en' ? hit.row[ix].toLowerCase() : hit.row[ix]);
      i += hit.words.length;
      continue;
    }
    const field = norms[i] && FIELD_KW.find(({ p }) => findKw([norms[i]], p).some((h) => h.i === 0 && h.n === 1));
    if (field) {
      out.push(lang === 'en' ? FIELD_NAMES[field.f][ix].toLowerCase() : FIELD_NAMES[field.f][ix]);
      i += 1;
      continue;
    }
    out.push(raw[i]);
    i += 1;
  }
  let s = out.join(' ').replace(/\s+/g, ' ').trim();
  if (capital && /^[a-z]/.test(s)) s = s[0].toUpperCase() + s.slice(1);
  return s;
}

// The dictation reader's fields as the sheet that is shown and saved:
// - the part of a garment ("Top", "Pant") joins its heading: "Dress 1 · Top"
// - "Yes" as a value says nothing; the note's own words are enough
// - with a language, every heading, name and style word is in that language
export function presentSheet(fields, lang) {
  const to = SHEET_LANGS.includes(lang) ? lang : null;
  const say = (s, opts) => (to ? phraseIn(s, to, opts) : String(s ?? '').trim());
  return (fields ?? []).map((f) => {
    // "All 4 Dresses" is already English
    const heading = [f.category, f.subCategory].filter(Boolean).map((h) => (to === 'en' && /^All /.test(h) ? h : say(h, { capital: true }))).join(' · ');
    let value = String(f.value ?? '').trim();
    if (/^yes$/i.test(value)) value = '';
    else if (value && !/^[\d\s.,/]+$/.test(value)) value = say(value);
    const label = f.kind === 'numbers' || f.label === 'Numbers' ? say('Numbers', { capital: true })
      : /^descriptive note$/i.test(f.label ?? '') ? say('Note', { capital: true })
        : say(f.label, { capital: true }).replace(/(^|\s)(\S+)\s+\2(?=\s|$)/g, '$1$2'); // "మొత్తం total length" is "మొత్తం పొడవు", said once
    return {
      key: f.key, label, value, unit: f.unit || '', isNote: Boolean(f.isNote),
      ...(heading ? { category: heading } : {}),
    };
  }).filter((f) => f.label);
}
