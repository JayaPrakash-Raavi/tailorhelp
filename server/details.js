// What a shop writes on an order besides the items: a mechanic the bike's number and what is wrong
// with it, a phone repairer the model and the fault, a tiffin centre "parcel", a xerox shop "both
// sides", a kirana "home delivery" and where to. Each kind of shop has its own short list; the Counter
// shows them as boxes on the card, and here they are picked out of what was said, in five languages,
// before the counter's rules read the rest ("AP 09 AB 1234" is then never a quantity or money).
//
// They are kept as rows of the order's sheet, each with a key: { key, label, value } for something
// written ("Vehicle number: AP 09 AB 1234"), { key, label, isNote } for something ticked ("Parcel").
import { normalize, findKw, prepare } from './text.js';
import { KEYWORDS, RELATIVE_DAYS, WEEKDAYS, MONTHS, NUMBER_WORDS } from './lexicon.js';
import { isAmountWord } from './quantity.js';
import { withMore } from './more-langs.js';

// A label in every language: the first five as written here, the newer ones from the phrase dictionary
const L = (en, te, hi, ta, kn) => withMore({ en, te, hi, ta, kn });
const same = (w) => L(w, w, w, w, w);

const PROBLEM_CUES = ['problem', 'problems', 'complaint', 'issue', 'trouble', 'fault', 'समस्या', 'शिकायत', 'दिक्कत', 'परेशानी', 'खराबी', 'प्रॉब्लम',
  'సమస్య', 'ప్రాబ్లం', 'ప్రాబ్లమ్', 'కంప్లైంట్', 'பிரச்சனை', 'பிரச்சினை', 'புகார்', 'ப்ராப்ளம்', 'ಸಮಸ್ಯೆ', 'ತೊಂದರೆ', 'ಪ್ರಾಬ್ಲಂ', 'ಕಂಪ್ಲೇಂಟ್'];
const MODEL_CUES = ['model', 'मॉडल', 'माडल', 'మోడల్', 'மாடல்', 'ಮಾಡೆಲ್'];

// kind: 'text' is written, 'flag' is ticked, 'choice' is one of a few. The readers are below.
const DEFS = {
  vehicle: { kind: 'text', read: 'plate', label: L('Vehicle number', 'బండి నంబర్', 'गाड़ी नंबर', 'வண்டி எண்', 'ಗಾಡಿ ನಂಬರ್') },
  model: { kind: 'text', read: 'bike', label: L('Vehicle', 'బండి', 'गाड़ी', 'வண்டி', 'ಗಾಡಿ'), cues: MODEL_CUES, max: 4, numbers: true },
  km: { kind: 'text', read: 'km', label: L('Km reading', 'కి.మీ. రీడింగ్', 'किलोमीटर रीडिंग', 'கி.மீ. ரீடிங்', 'ಕಿ.ಮೀ. ರೀಡಿಂಗ್') },
  problem: { kind: 'text', read: 'text', wide: true, label: L('Problem', 'సమస్య', 'समस्या', 'பிரச்சனை', 'ಸಮಸ್ಯೆ'), cues: PROBLEM_CUES, max: 10, back: true, overItems: true },
  work: { kind: 'text', read: 'text', wide: true, label: L('Work details', 'పని వివరాలు', 'काम का विवरण', 'வேலை விவரம்', 'ಕೆಲಸದ ವಿವರ'),
    cues: [...PROBLEM_CUES, 'work details', 'details', 'विवरण', 'వివరాలు', 'விவரம்', 'ವಿವರ'], max: 10, back: true, overItems: true },
  device: { kind: 'text', read: 'phone', label: L('Phone model', 'ఫోన్ మోడల్', 'फोन मॉडल', 'போன் மாடல்', 'ಫೋನ್ ಮಾಡೆಲ್'), cues: MODEL_CUES, max: 4, numbers: true },
  lock: { kind: 'text', read: 'code', secret: true, label: L('Lock code', 'లాక్ కోడ్', 'लॉक कोड', 'லாக் கோடு', 'ಲಾಕ್ ಕೋಡ್'),
    cues: ['lock code', 'unlock code', 'screen lock', 'password', 'passcode', 'pass code', 'pattern', 'lock', 'पासवर्ड', 'पैटर्न', 'लॉक', 'లాక్ కోడ్', 'పాస్వర్డ్', 'పాస్‌వర్డ్', 'ప్యాటర్న్', 'లాక్',
      'பாஸ்வேர்ட்', 'பேட்டர்ன்', 'லாக்', 'ಪಾಸ್ವರ್ಡ್', 'ಪಾಸ್‌ವರ್ಡ್', 'ಪ್ಯಾಟರ್ನ್', 'ಲಾಕ್'] },
  address: { kind: 'text', read: 'text', wide: true, label: L('Address', 'చిరునామా', 'पता', 'முகவரி', 'ವಿಳಾಸ'),
    cues: ['site address', 'delivery address', 'address', 'पता', 'एड्रेस', 'చిరునామా', 'అడ్రస్', 'అడ్రెస్', 'முகவரி', 'அட்ரஸ்', 'ವಿಳಾಸ', 'ಅಡ್ರೆಸ್'], max: 14, numbers: true, commas: true },
  doctor: { kind: 'text', read: 'name', label: L('Doctor', 'డాక్టర్', 'डॉक्टर', 'டாக்டர்', 'ಡಾಕ್ಟರ್'), cues: ['doctor', 'dr', 'डॉक्टर', 'डाक्टर', 'డాక్టర్', 'டாக்டர்', 'ಡಾಕ್ಟರ್'], max: 3 },
  table: { kind: 'text', read: 'number', label: L('Table', 'టేబుల్', 'टेबल', 'டேபிள்', 'ಟೇಬಲ್'),
    cues: ['table number', 'table no', 'table', 'टेबल नंबर', 'टेबल', 'టేబుల్ నంబర్', 'టేబుల్', 'டேபிள்', 'மேசை', 'ಟೇಬಲ್'] },
  clothes: { kind: 'text', read: 'pieces', wide: true, label: L('Clothes', 'బట్టలు', 'कपड़े', 'துணிகள்', 'ಬಟ್ಟೆಗಳು') },
  // "5 baje", "4 pm", "shaam 5", "subah 10", "at 4": the time of an appointment or a visit, never a count or money
  time: { kind: 'text', read: 'time', label: L('Time', 'సమయం', 'समय', 'நேரம்', 'ಸಮಯ') },
  fill: { kind: 'flag', label: L('Full tank', 'ఫుల్ ట్యాంక్', 'फुल टैंक', 'ஃபுல் டேங்க்', 'ಫುಲ್ ಟ್ಯಾಂಕ್'),
    cues: ['full tank', 'tank full', 'fulltank', 'फुल टैंक', 'टैंक फुल', 'फुल टंकी', 'टंकी फुल', 'ఫుల్ ట్యాంక్', 'ట్యాంక్ ఫుల్', 'ఫుల్ టాంక్', 'ஃபுல் டேங்க்', 'புல் டேங்க்', 'டேங்க் ஃபுல்',
      'ಫುಲ್ ಟ್ಯಾಂಕ್', 'ಟ್ಯಾಂಕ್ ಫುಲ್'] },
  parcel: { kind: 'flag', label: L('Parcel', 'పార్సిల్', 'पार्सल', 'பார்சல்', 'ಪಾರ್ಸೆಲ್'),
    cues: ['parcel', 'parcels', 'takeaway', 'take away', 'packing', 'पार्सल', 'पैकिंग', 'పార్సిల్', 'పార్సెల్', 'ప్యాకింగ్', 'பார்சல்', 'பேக்கிங்', 'ಪಾರ್ಸೆಲ್', 'ಪಾರ್ಸಲ್', 'ಪ್ಯಾಕಿಂಗ್'] },
  urgent: { kind: 'flag', label: L('Urgent', 'అర్జెంట్', 'अर्जेंट', 'அவசரம்', 'ಅರ್ಜೆಂಟ್'),
    cues: ['urgent', 'urgently', 'express', 'emergency', 'अर्जेंट', 'अर्जेन्ट', 'जल्दी चाहिए', 'तुरंत', 'అర్జెంట్', 'అర్జంట్', 'அவசரம்', 'அர்ஜென்ட்', 'ಅರ್ಜೆಂಟ್', 'ತುರ್ತು'] },
  delivery: { kind: 'flag', label: L('Home delivery', 'హోమ్ డెలివరీ', 'होम डिलीवरी', 'ஹோம் டெலிவரி', 'ಹೋಮ್ ಡೆಲಿವರಿ'),
    cues: ['home delivery', 'door delivery', 'deliver home', 'deliver to home', 'deliver at home', 'होम डिलीवरी', 'घर पर डिलीवरी', 'घर डिलीवरी', 'డోర్ డెలివరీ', 'హోమ్ డెలివరీ', 'ఇంటికి డెలివరీ',
      'ஹோம் டெலிவரி', 'டோர் டெலிவரி', 'வீட்டுக்கு டெலிவரி', 'ಹೋಮ್ ಡೆಲಿವರಿ', 'ಡೋರ್ ಡೆಲಿವರಿ', 'ಮನೆಗೆ ಡೆಲಿವರಿ'] },
  sides: { kind: 'choice', label: L('Sides', 'వైపులు', 'साइड', 'பக்கம்', 'ಬದಿ'), options: [
    { key: 'both', label: L('Both sides', 'రెండు వైపులా', 'दोनों तरफ', 'இரு பக்கமும்', 'ಎರಡೂ ಬದಿ'),
      cues: ['both sides', 'both side', 'double side', 'double sided', 'two side', 'two sided', 'back to back', 'front and back', 'front back', 'दोनों तरफ', 'दोनों साइड', 'डबल साइड',
        'రెండు వైపులా', 'రెండు వైపుల', 'డబుల్ సైడ్', 'இரண்டு பக்கமும்', 'இரு பக்கமும்', 'டபுள் சைடு', 'ಎರಡೂ ಬದಿ', 'ಎರಡು ಬದಿ', 'ಡಬಲ್ ಸೈಡ್'] },
    { key: 'one', label: L('One side', 'ఒక వైపు', 'एक तरफ', 'ஒரு பக்கம்', 'ಒಂದು ಬದಿ'),
      cues: ['single side', 'single sided', 'one side', 'one sided', 'एक तरफ', 'एक साइड', 'सिंगल साइड', 'ఒక వైపు', 'సింగిల్ సైడ్', 'ஒரு பக்கம்', 'சிங்கிள் சைடு', 'ಒಂದು ಬದಿ', 'ಸಿಂಗಲ್ ಸೈಡ್'] },
  ] },
  colour: { kind: 'choice', label: L('Print', 'ప్రింట్', 'प्रिंट', 'பிரிண்ட்', 'ಪ್ರಿಂಟ್'), options: [
    { key: 'colour', label: L('Colour', 'కలర్', 'रंगीन', 'கலர்', 'ಕಲರ್'), cues: ['colour', 'color', 'coloured', 'colored', 'कलर', 'रंगीन', 'కలర్', 'கலர்', 'ಕಲರ್'] },
    { key: 'bw', label: L('Black & white', 'బ్లాక్ & వైట్', 'ब्लैक एंड व्हाइट', 'கருப்பு வெள்ளை', 'ಕಪ್ಪು ಬಿಳುಪು'),
      cues: ['black and white', 'black white', 'black & white', 'ब्लैक एंड व्हाइट', 'ब्लैक व्हाइट', 'బ్లాక్ అండ్ వైట్', 'బ్లాక్ వైట్', 'பிளாக் அண்ட் ஒயிட்', 'கருப்பு வெள்ளை', 'ಬ್ಲಾಕ್ ಅಂಡ್ ವೈಟ್', 'ಕಪ್ಪು ಬಿಳುಪು'] },
  ] },
  paper: { kind: 'choice', label: L('Paper', 'పేపర్', 'पेपर', 'பேப்பர்', 'ಪೇಪರ್'), options: [
    { key: 'a4', label: same('A4'), cues: ['a4', 'a 4 size', 'a4 size'] },
    { key: 'a3', label: same('A3'), cues: ['a3', 'a 3 size', 'a3 size'] },
    { key: 'legal', label: L('Legal size', 'లీగల్ సైజ్', 'लीगल साइज़', 'லீகல் சைஸ்', 'ಲೀಗಲ್ ಸೈಜ್'), cues: ['legal size', 'legal', 'लीगल', 'లీగల్', 'லீகல்', 'ಲೀಗಲ್'] },
  ] },
};

// Which of them each kind of shop keeps, in the order shown on the card.
const BY_BUSINESS = {
  mechanic: ['vehicle', 'model', 'km', 'problem', 'urgent'],
  petrol: ['vehicle', 'fill'],
  mobile: ['device', 'problem', 'lock', 'urgent'],
  electrician: ['address', 'work', 'time', 'urgent'],
  carpenter: ['address', 'work', 'time'],
  laundry: ['clothes', 'urgent'],
  tiffin: ['parcel', 'table'],
  pharmacy: ['doctor'],
  stationery: ['sides', 'colour', 'paper'],
  salon: ['time'],
  kirana: ['delivery', 'address'],
  vegetables: ['delivery', 'address'],
  flowers: ['delivery', 'address'],
  dairy: ['delivery', 'address'],
};
export const detailKeys = (business) => BY_BUSINESS[business?.key ?? business] ?? [];
export const isSecret = (key) => Boolean(DEFS[key]?.secret);
export const detailKind = (key) => DEFS[key]?.kind ?? ''; // 'text', 'flag' or 'choice'

// For the page: what to show on the card. No reading rules.
// Every English label and option of the details, for scripts/translate.mjs
export const detailPhrases = () => [...new Set(Object.values(DEFS).flatMap((d) => [d.label?.en, ...(d.options ?? []).map((o) => o.label?.en)]))].filter(Boolean);
export const publicDetails = (business) => detailKeys(business).map((key) => {
  const d = DEFS[key];
  return { key, kind: d.kind, label: d.label, ...(d.options ? { options: d.options.map((o) => ({ key: o.key, label: o.label })) } : {}), ...(d.secret ? { secret: true } : {}), ...(d.wide ? { wide: true } : {}) };
});

const text40 = (v, n = 80) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n).trim();
const lab = (label, lang) => label[lang] ?? label.en;
const noteRow = (key, label, lang) => ({ key, category: '', label: lab(label, lang), value: '', unit: '', isNote: true });
const textRow = (key, value, lang) => ({ key, category: '', label: lab(DEFS[key].label, lang), value: text40(value), unit: '' });

// Rows from plain values, for the assistant and for tests: { vehicle: 'AP 09 AB 1234', parcel: true, sides: 'both' }.
// Anything the shop does not keep, or that is empty, is left out.
// The same details as the assistant's tools are told about them: what each is, and what may be given.
// A lock code is never among them: it is typed on the card, and is not sent to the model.
export function detailsForTools(business) {
  const props = {};
  for (const key of detailKeys(business)) {
    const d = DEFS[key];
    if (d.secret) continue;
    props[key] = d.kind === 'flag' ? { type: 'boolean', description: `${d.label.en}: true when it was asked for` }
      : d.kind === 'choice' ? { type: 'string', enum: d.options.map((o) => o.key), description: `${d.label.en}: ${d.options.map((o) => `${o.key} = ${o.label.en}`).join(', ')}` }
        : { type: 'string', description: key === 'vehicle' ? 'Vehicle number plate, as said: "AP 09 AB 1234"' : d.label.en };
  }
  return props;
}
export const secretDetails = (business) => detailKeys(business).filter((k) => DEFS[k].secret).map((k) => DEFS[k].label.en);
export const detailNames = (business) => detailKeys(business).filter((k) => !DEFS[k].secret).map((k) => [k, DEFS[k].label.en]);

export function rowsFrom(values, business, lang = 'en', { secrets = true } = {}) {
  const rows = [];
  for (const key of detailKeys(business)) {
    const d = DEFS[key];
    const v = values?.[key];
    if (v === undefined || v === null || v === '' || v === false || (d.secret && !secrets)) continue;
    if (d.kind === 'flag') { if (v === true || /^(yes|true|1)$/i.test(String(v).trim())) rows.push(noteRow(key, d.label, lang)); continue; }
    if (d.kind === 'choice') {
      const said = normalize(String(v));
      const o = d.options.find((x) => x.key === said || Object.values(x.label).some((l) => normalize(l) === said) || prepare(x.cues).some((c) => c.toks.join(' ') === said));
      if (o) rows.push(noteRow(key, o.label, lang));
      continue;
    }
    const value = key === 'vehicle' ? (plateIn(String(v))?.value ?? text40(v, 20).toUpperCase()) : text40(v);
    if (value) rows.push(textRow(key, value, lang));
  }
  return rows;
}

// New rows replace the ones with the same key; the rest of the sheet stays, details first.
export function mergeDetails(sheet, rows) {
  const keys = new Set(rows.map((r) => r.key));
  const old = (Array.isArray(sheet) ? sheet : []).filter((f) => !(f?.key && keys.has(f.key)));
  const order = Object.keys(DEFS);
  const keyed = [...old.filter((f) => f?.key), ...rows].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key)); // always in the card's order
  return [...keyed, ...old.filter((f) => !f?.key)];
}

// ---------------------------------------------------------------- vehicle numbers
// "AP 09 AB 1234", "ts08ef4321", "KA-01-M-123", and the BH series "22 BH 1234 AA". The state has to be
// a real one, so "at 10 am 1500" is never a number plate.
const STATES = new Set(['AP', 'AR', 'AS', 'BR', 'CG', 'CH', 'DD', 'DL', 'DN', 'GA', 'GJ', 'HP', 'HR', 'JH', 'JK', 'KA', 'KL', 'LA', 'LD', 'MH', 'ML', 'MN', 'MP', 'MZ', 'NL',
  'OD', 'OR', 'PB', 'PY', 'RJ', 'SK', 'TG', 'TN', 'TR', 'TS', 'UK', 'UP', 'WB', 'AN']);
// Written small these are everyday words ("or", "an", "as", "up", "ka"): they count only in capitals
const WORDLIKE = new Set(['OR', 'AN', 'AS', 'UP', 'KA']);
const PLATE = /(?<![A-Za-z0-9])([A-Za-z])\s?([A-Za-z])[\s.-]{0,2}(\d)\s?(\d)?[\s.-]{0,2}((?:[A-Za-z]\s?){0,3})[\s.-]{0,2}(\d)\s?(\d)\s?(\d)\s?(\d)(?![A-Za-z0-9])/g;
const PLATE_BH = /(?<![A-Za-z0-9])(\d\d)[\s.-]{0,2}(BH)[\s.-]{0,2}(\d{4})[\s.-]{0,2}([A-Za-z]{1,2})(?![A-Za-z0-9])/gi;
function plateIn(text) {
  for (const m of text.matchAll(PLATE_BH)) return { value: `${m[1]} BH ${m[3]} ${m[4].toUpperCase()}`, start: m.index, end: m.index + m[0].length };
  for (const m of text.matchAll(PLATE)) {
    const state = (m[1] + m[2]).toUpperCase();
    if (!STATES.has(state) || (WORDLIKE.has(state) && m[1] + m[2] !== state)) continue;
    const series = m[5].replace(/\s/g, '').toUpperCase();
    const value = [state, `${m[4] ? m[3] + m[4] : `0${m[3]}`}`, series, `${m[6]}${m[7]}${m[8]}${m[9]}`].filter(Boolean).join(' ');
    return { value, start: m.index, end: m.index + m[0].trimEnd().length };
  }
  return null;
}
const VEHICLE_WORDS = prepare(['bike', 'scooter', 'scooty', 'car', 'auto', 'vehicle', 'gaadi', 'gadi', 'bandi', 'vandi', 'lorry', 'truck', 'tractor', 'बाइक', 'गाड़ी', 'गाडी', 'स्कूटर', 'स्कूटी', 'कार', 'ऑटो',
  'బైక్', 'బండి', 'స్కూటర్', 'కారు', 'ఆటో', 'వెహికల్', 'பைக்', 'வண்டி', 'ஸ்கூட்டர்', 'கார்', 'ஆட்டோ', 'ಬೈಕ್', 'ಗಾಡಿ', 'ಸ್ಕೂಟರ್', 'ಕಾರು', 'ಆಟೋ', 'ವಾಹನ']);
const NUMBER_CUES = prepare(['number plate', 'registration number', 'registration', 'number', 'num', 'नंबर', 'नम्बर', 'నంబర్', 'నెంబర్', 'நம்பர்', 'எண்', 'ಸಂಖ್ಯೆ', 'ನಂಬರ್']);
const CUE_GLUE = new Set(['is', 'ka', 'ki', 'ke', 'का', 'की', 'के', 'of', 'no'].map(normalize));

// ---------------------------------------------------------------- bikes and phones
// Names people say with no cue: "Ravi Activa general service", "Redmi Note 10 screen replacement".
const BIKES = prepare(['royal enfield', 'hf deluxe', 'ct 100', 'xl 100', 'tvs xl', 'hero', 'honda', 'bajaj', 'tvs', 'yamaha', 'suzuki', 'enfield', 'splendor', 'splendour', 'passion', 'glamour', 'activa', 'dio',
  'unicorn', 'pulsar', 'platina', 'avenger', 'dominar', 'chetak', 'apache', 'jupiter', 'ntorq', 'scooty', 'gixxer', 'burgman', 'fz', 'r15', 'fascino', 'bullet', 'himalayan', 'ktm', 'duke', 'yezdi',
  'jawa', 'vespa', 'aviator', 'maestro', 'destini', 'xpulse', 'karizma', 'ather', 'shine', 'swift', 'alto', 'innova', 'wagon r', 'wagonr', 'maruti', 'hyundai', 'i10', 'i20',
  'स्प्लेंडर', 'एक्टिवा', 'पल्सर', 'पैशन', 'बुलेट', 'स्कूटी', 'अपाचे', 'होंडा', 'बजाज', 'हीरो', 'స్ప్లెండర్', 'యాక్టివా', 'పల్సర్', 'ప్యాషన్', 'బుల్లెట్', 'స్కూటీ', 'అపాచీ', 'హోండా', 'బజాజ్', 'హీరో',
  'ஸ்ப்ளெண்டர்', 'ஆக்டிவா', 'பல்சர்', 'புல்லட்', 'ஸ்கூட்டி', 'அப்பாச்சி', 'ஹோண்டா', 'பஜாஜ்', 'ஹீரோ', 'ಸ್ಪ್ಲೆಂಡರ್', 'ಆಕ್ಟಿವಾ', 'ಪಲ್ಸರ್', 'ಬುಲೆಟ್', 'ಸ್ಕೂಟಿ', 'ಅಪಾಚೆ', 'ಹೋಂಡಾ', 'ಬಜಾಜ್', 'ಹೀರೋ']);
const PHONES = prepare(['google pixel', 'samsung', 'galaxy', 'redmi', 'xiaomi', 'realme', 'oppo', 'vivo', 'iphone', 'oneplus', 'one plus', 'nokia', 'motorola', 'moto', 'poco', 'infinix', 'tecno', 'lava',
  'micromax', 'honor', 'huawei', 'pixel', 'iqoo', 'itel', 'jio phone', 'jiophone',
  'सैमसंग', 'रेडमी', 'रियलमी', 'ओप्पो', 'वीवो', 'आईफोन', 'वनप्लस', 'नोकिया', 'సామ్‌సంగ్', 'శాంసంగ్', 'రెడ్మీ', 'రియల్‌మీ', 'ఒప్పో', 'వివో', 'ఐఫోన్', 'వన్‌ప్లస్', 'నోకియా',
  'சாம்சங்', 'ரெட்மி', 'ரியல்மி', 'ஒப்போ', 'விவோ', 'ஐபோன்', 'ஒன்பிளஸ்', 'நோக்கியா', 'ಸ್ಯಾಮ್‌ಸಂಗ್', 'ರೆಡ್ಮಿ', 'ರಿಯಲ್‌ಮಿ', 'ಒಪ್ಪೋ', 'ವಿವೋ', 'ಐಫೋನ್', 'ಒನ್‌ಪ್ಲಸ್', 'ನೋಕಿಯಾ']);
// What may follow the name and still be part of it: "Note 10 Pro", "A52", "150", "6G", "Plus"
const VARIANT_WORDS = new Set(['note', 'pro', 'max', 'plus', 'ultra', 'lite', 'mini', 'prime', 'neo', 'narzo', 'nord', 'edge', 'play', 'power', 'se', 'gt', 'ns', 'rs', 'abs', 'deluxe', 'classic', 'electric', 'fi']);
const PHONE_WORDS = prepare(['phone', 'mobile', 'cell', 'फोन', 'फ़ोन', 'मोबाइल', 'ఫోన్', 'మొబైల్', 'போன்', 'மொபைல்', 'ಫೋನ್', 'ಮೊಬೈಲ್']);
const isVariant = (t) => VARIANT_WORDS.has(t) || /^[a-z]{0,2}\d{1,4}[a-z]{0,2}$/.test(t);

// Words that end something written freely: money, dates, stages, and what the order is about.
const STOPS = prepare([...['advance', 'paid', 'cash', 'upi', 'card', 'order', 'ready', 'delivered', 'discountWord', 'finalWord', 'trialWord', 'currency', 'full'].flatMap((k) => KEYWORDS[k] ?? []),
  ...RELATIVE_DAYS.flatMap((d) => d.words), ...WEEKDAYS.flat(), ...MONTHS.flat(), 'today', 'tomorrow', 'aaj', 'kal', 'आज', 'कल', 'ఈరోజు', 'రేపు', 'இன்று', 'நாளை', 'ಇಂದು', 'ನಾಳೆ']);
// Words that say what is wrong, which may come before "problem": "starting problem", "charging issue"
const TROUBLE = new Set(['starting', 'start', 'noise', 'sound', 'mileage', 'clutch', 'gear', 'engine', 'smoke', 'leak', 'leakage', 'self', 'kick', 'horn', 'heating', 'overheating', 'pickup', 'vibration',
  'display', 'touch', 'speaker', 'mic', 'camera', 'network', 'signal', 'sim', 'hanging', 'hang', 'water', 'power', 'button', 'restart', 'slow', 'wifi', 'bluetooth', 'short', 'circuit', 'sparking',
  'tripping', 'voltage', 'earthing', 'low', 'no', 'not', 'working', 'coming']);
// Clothes handed in at a laundry: "5 shirts 2 pants ironing" is seven pieces to iron
const GARMENTS = prepare(['shirt', 'shirts', 'tshirt', 'tshirts', 't shirt', 't shirts', 'pant', 'pants', 'trouser', 'trousers', 'jeans', 'saree', 'sarees', 'sari', 'saris', 'dress', 'dresses', 'kurta', 'kurtas',
  'kurti', 'kurtis', 'blouse', 'blouses', 'lungi', 'lungis', 'dhoti', 'dhotis', 'towel', 'towels', 'bedsheet', 'bedsheets', 'bed sheet', 'bed sheets', 'curtain', 'curtains', 'coat', 'coats', 'suit', 'suits',
  'sweater', 'sweaters', 'jacket', 'jackets', 'uniform', 'uniforms', 'nighty', 'nighties', 'salwar', 'dupatta', 'pillow cover', 'pillow covers', 'clothes', 'pieces',
  'शर्ट', 'पैंट', 'साड़ी', 'साडी', 'साड़ियां', 'कुर्ता', 'कुर्ते', 'चादर', 'तौलिया', 'जींस', 'कोट', 'सूट', 'पर्दा', 'पर्दे', 'कपड़े', 'ड्रेस',
  'షర్ట్', 'ప్యాంట్', 'చీర', 'డ్రెస్', 'కుర్తా', 'టవల్', 'బెడ్ షీట్', 'జీన్స్', 'పంచె', 'లుంగీ', 'కోటు', 'బట్టలు',
  'சட்டை', 'பேண்ட்', 'சேலை', 'புடவை', 'வேட்டி', 'லுங்கி', 'துண்டு', 'ஜீன்ஸ்', 'டிரஸ்', 'துணி',
  'ಶರ್ಟ್', 'ಪ್ಯಾಂಟ್', 'ಸೀರೆ', 'ಡ್ರೆಸ್', 'ಪಂಚೆ', 'ಟವೆಲ್', 'ಬೆಡ್ ಶೀಟ್', 'ಜೀನ್ಸ್', 'ಲುಂಗಿ', 'ಬಟ್ಟೆ']);
const GENERIC = prepare(['clothes', 'pieces', 'कपड़े', 'బట్టలు', 'துணி', 'ಬಟ್ಟೆ']);
const JOINERS = new Set(['and', 'aur', 'और', 'మరియు', 'மற்றும்', 'ಮತ್ತು'].map(normalize));
const KM = /(?<![\d.])(\d{1,3}(?:,\d{2,3})+|\d{3,7})\s*(?:kms?|kilomet(?:er|re)s?|किलोमीटर|कि\.?\s?मी\.?|కిలోమీటర్లు|కిలోమీటర్ల|కిలోమీటర్|కి\.?\s?మీ\.?|கிலோமீட்டர்|கி\.?\s?மீ\.?|ಕಿಲೋಮೀಟರ್|ಕಿ\.?\s?ಮೀ\.?)(?![\p{L}\p{M}])/giu;

// The number said after "table": digits ("4", "4-க்கு"), or a number word with or without its case
// ending ("four", "நாலுக்கு", "నాలుగుకి", "ನಾಲ್ಕಕ್ಕೆ"). Telugu, Tamil and Kannada words are matched by
// their stem, since the ending changes the last vowel.
const VOWEL_SIGNS = /[ா-்ా-్ಾ-್]+$/u;
const COUNT_STEMS = [...NUMBER_WORDS].filter(([k, v]) => v.type === 'add' && Number.isInteger(v.v) && v.v >= 1 && v.v <= 99 && /[஀-೿]/u.test(k))
  .map(([k, v]) => [k.replace(VOWEL_SIGNS, ''), v.v]).filter(([k]) => [...k].length >= 2).sort((a, b) => b[0].length - a[0].length);
function smallNumber(word, norm) {
  const digits = /^(\d{1,3})(?!\d)/.exec(word);
  if (digits && !/\d/.test(word.slice(digits[1].length))) return Number(digits[1]);
  const n = NUMBER_WORDS.get(norm);
  if (n?.type === 'add' && Number.isInteger(n.v) && n.v >= 1 && n.v <= 999) return n.v;
  const stem = /[஀-೿]/u.test(norm) ? COUNT_STEMS.find(([k]) => norm.startsWith(k) && [...norm].length - [...k].length <= 6) : null;
  return stem ? stem[1] : null;
}

// A time of day: a small number with a clock word after it ("5 baje", "4 pm", "10 o'clock", "5 గంటలకు") or a part of the
// day before it ("shaam 5", "subah 10", "evening 6"), or "at 4". The part of the day says am or pm when the clock word does not.
const TIME_AFTER = new Set(['am', 'pm', 'a m', 'p m', 'baje', 'bje', 'baj', 'o clock', 'oclock', 'बजे', 'बजकर', 'గంటలకు', 'గంటలకి', 'గంటల', 'గంటకు', 'மணிக்கு', 'மணி', 'ಗಂಟೆಗೆ', 'ಗಂಟೆ']
  .map(normalize));
const TIME_BEFORE = new Map([['at', ''], ['around', ''], ['by', ''], ['shaam', 'pm'], ['sham', 'pm'], ['evening', 'pm'], ['subah', 'am'], ['subha', 'am'], ['morning', 'am'],
  ['dopahar', 'pm'], ['afternoon', 'pm'], ['raat', 'pm'], ['night', 'pm'], ['सुबह', 'am'], ['शाम', 'pm'], ['दोपहर', 'pm'], ['रात', 'pm'],
  ['ఉదయం', 'am'], ['పొద్దున', 'am'], ['సాయంత్రం', 'pm'], ['మధ్యాహ్నం', 'pm'], ['రాత్రి', 'pm'], ['காலை', 'am'], ['மாலை', 'pm'], ['மதியம்', 'pm'], ['இரவு', 'pm'],
  ['ಬೆಳಿಗ್ಗೆ', 'am'], ['ಸಂಜೆ', 'pm'], ['ಮಧ್ಯಾಹ್ನ', 'pm'], ['ರಾತ್ರಿ', 'pm']].map(([w, m]) => [normalize(w), m]));
const TIME_GLUE = new Set(['ko', 'ke', 'ki', 'को', 'के', 'at', 'around', 'about', 'by', 'లో', 'కి', 'ல']);
const MERIDIAN = { am: 'am', pm: 'pm', 'a m': 'am', 'p m': 'pm' };
function clockIn(word, norm) {
  const m = /^(\d{1,2})(?:[:. ](\d{2}))?(?: (am|pm|a m|p m|baje|bje|o clock|oclock|बजे|గంటలకు|గంటలకి|గంటల|மணிக்கு|மணி|ಗಂಟೆಗೆ|ಗಂಟೆ))?$/u.exec(norm);
  if (!m) {
    const n = NUMBER_WORDS.get(norm);
    return n?.type === 'add' && Number.isInteger(n.v) && n.v >= 1 && n.v <= 12 ? { h: n.v, mm: '', after: '' } : null;
  }
  const h = Number(m[1]);
  return h >= 0 && h <= 23 && (!m[2] || Number(m[2]) < 60) ? { h, mm: m[2] ?? '', after: m[3] ?? '' } : null;
}
const timeText = (h, mm, mer) => (mer ? `${h > 12 ? h - 12 : h === 0 ? 12 : h}${mm ? `:${mm}` : ''} ${mer}` : `${h}:${mm || '00'}`);

const PREP = new Map(); // cue lists, prepared once
const prep = (list) => { if (!PREP.has(list)) PREP.set(list, prepare(list)); return PREP.get(list); };
const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, k) => a + k);

// The details said in a sentence, and the sentence without them.
// services: the price list (its words are never taken for a detail). Returns { rows, rest }.
export function readDetails(text, business, services = [], lang = 'en') {
  const keys = detailKeys(business);
  const raw = String(text ?? '');
  if (!keys.length || !raw.trim()) return { rows: [], rest: raw, hidden: [] };
  const words = [...raw.matchAll(/\S+/g)].map((m) => ({ raw: m[0], start: m.index, end: m.index + m[0].length }));
  const toks = [];
  words.forEach((w, wi) => { w.norm = normalize(w.raw); for (const tk of w.norm.split(' ').filter(Boolean)) toks.push({ t: tk, w: wi }); });
  const T = toks.map((x) => x.t);
  const taken = new Set(); // words that became a detail
  const blocked = new Set(); // words of the price list
  for (const s of services) for (const h of findKw(T, prepare(s.keywords))) for (let k = 0; k < h.n; k++) blocked.add(toks[h.i + k].w);
  const stopAt = new Set(findKw(T, STOPS).map((h) => toks[h.i].w));
  const free = (w) => w >= 0 && w < words.length && !taken.has(w) && !blocked.has(w);
  const hits = (prepared) => findKw(T, prepared).map((h) => ({ from: toks[h.i].w, to: toks[h.i + h.n - 1].w })).filter((r) => range(r.from, r.to).every(free));
  const take = (from, to) => { for (const w of range(from, to)) taken.add(w); };
  const bare = (w) => words[w].raw.replace(/^[("'“‘]+|[)"'”’,.;:!?।]+$/g, '');
  const endsClause = (w, commas) => (commas ? /[.;!?।]$/ : /[,.;!?।]$/).test(words[w].raw);
  const isNumber = (w) => /^\d[\d,.]*$/.test(bare(w));
  const rows = [];
  const hidden = []; // where a secret (a lock code) stands in the sentence, so it can be kept from a model
  const add = (row) => { if (!rows.some((r) => r.key === row.key)) rows.push(row); };

  // The first word of every cue of the details this shop keeps: free text stops there
  const cueStarts = new Set();
  for (const key of keys) {
    const d = DEFS[key];
    for (const list of [d.cues, ...(d.options ?? []).map((o) => o.cues)].filter(Boolean)) for (const h of hits(prep(list))) cueStarts.add(h.from);
  }

  // What follows a cue, as it was said: up to `max` words, to the end of the clause
  // overItems: what is wrong is written as it was said, even where it names something on the price list
  // ("problem brake not working" is a complaint, not an order for brake work)
  const after = (from, { max = 8, numbers = false, commas = false, overItems = false } = {}) => {
    const open = (x) => (overItems ? x >= 0 && x < words.length && !taken.has(x) : free(x));
    let w = from;
    while (open(w) && CUE_GLUE.has(words[w].norm) && w - from < 2) w++;
    const start = w;
    const got = [];
    for (; open(w) && got.length < max; w++) {
      if (stopAt.has(w) || cueStarts.has(w) || (!numbers && isNumber(w))) break;
      got.push(w);
      if (endsClause(w, commas)) break;
    }
    // "… Gandhi Nagar 500 advance", "… Gandhi Nagar 2 kg rice": the amount before the money word or
    // the item belongs to that, not to what was being written
    const next = got.length ? got.at(-1) + 1 : -1;
    if (numbers && next >= 0 && next < words.length && (stopAt.has(next) || blocked.has(next))) {
      while (got.length > 1 && isAmountWord(words[got.at(-1)].norm)) got.pop();
    }
    return got.length ? { start, end: got.at(-1), value: got.map(bare).join(' ') } : null;
  };

  for (const key of keys) {
    const d = DEFS[key];
    if (d.read === 'plate') {
      const p = plateIn(raw);
      if (p) {
        const first = words.findIndex((w) => w.end > p.start);
        const to = words.findLastIndex((w) => w.start < p.end);
        // "bike number", "गाड़ी का नंबर" before it go with it
        const lead = (w) => free(w) && (CUE_GLUE.has(words[w].norm) || [...NUMBER_CUES, ...VEHICLE_WORDS].some((c) => c.toks.length === 1 && findKw([words[w].norm], [c]).length));
        let from = first;
        while (from > 0 && first - from < 3 && lead(from - 1)) from--;
        while (from < first && CUE_GLUE.has(words[from].norm)) from++; // never starts on a stray "ka"
        if (range(from, to).every((w) => !taken.has(w))) { take(from, to); add(textRow(key, p.value, lang)); }
        continue;
      }
      // "bike number 4321": only what was said after the cue, when it has a digit
      for (const h of hits(NUMBER_CUES)) {
        const vehicleBefore = h.from > 0 && free(h.from - 1) && findKw([words[h.from - 1].norm], VEHICLE_WORDS).length > 0;
        const twoBack = h.from > 1 && CUE_GLUE.has(words[h.from - 1].norm) && findKw([words[h.from - 2].norm], VEHICLE_WORDS).length > 0;
        const named = /plate|registration/.test(words[h.from].norm) || h.to > h.from;
        if (!vehicleBefore && !twoBack && !named) continue;
        const got = [];
        for (let w = h.to + 1; free(w) && got.length < 6 && /^[A-Za-z0-9]{1,4}$/.test(bare(w)) && !stopAt.has(w); w++) { got.push(w); if (endsClause(w)) break; }
        const value = got.map(bare).join(' ').toUpperCase();
        if (!/\d/.test(value)) continue;
        take(twoBack ? h.from - 2 : vehicleBefore ? h.from - 1 : h.from, got.at(-1));
        add(textRow(key, value, lang));
        break;
      }
    } else if (d.read === 'km') {
      for (const m of raw.matchAll(KM)) {
        const from = words.findIndex((w) => w.end > m.index);
        const to = words.findLastIndex((w) => w.start < m.index + m[0].length);
        if (!range(from, to).every(free)) continue;
        take(from, to);
        add(textRow(key, `${m[1].replace(/,/g, '')} km`, lang));
        break;
      }
    } else if (d.read === 'bike' || d.read === 'phone') {
      // by name ("Honda Activa 6G", "Redmi Note 10 Pro"), else after "model"
      const first = hits(d.read === 'bike' ? BIKES : PHONES)[0];
      if (first) {
        let to = first.to;
        const more = d.read === 'bike' ? BIKES : PHONES;
        // a bike's number is its engine ("Pulsar 150"): two small digits after it are a count
        const variant = (w) => { const v = words[w].norm.replace(/\s/g, ''); return isVariant(v) && !(d.read === 'bike' && /^\d{1,2}$/.test(v)); };
        while (free(to + 1) && to - first.from < 4 && !stopAt.has(to + 1) && !endsClause(to) && (variant(to + 1) || findKw([words[to + 1].norm], more).length)) to++;
        // "iPhone 13 500 advance", "Redmi Note 10 2 tempered glass": the second number is money or a count
        if (to > first.from && isNumber(to) && (stopAt.has(to + 1) || (to - 1 > first.from && isNumber(to - 1)))) to--;
        let from = first.from;
        if (from > 0 && free(from - 1) && findKw([words[from - 1].norm], prep(d.cues)).length) from--;
        // "Samsung phone", "Activa bike": the word after the name says nothing more
        const tail = free(to + 1) && findKw([words[to + 1].norm], d.read === 'bike' ? VEHICLE_WORDS : PHONE_WORDS).length ? to + 1 : to;
        take(from, tail);
        add(textRow(key, range(first.from, to).map(bare).join(' '), lang));
      } else {
        for (const h of hits(prep(d.cues))) {
          const got = after(h.to + 1, d);
          if (!got) continue;
          take(h.from, got.end);
          add(textRow(key, got.value, lang));
          break;
        }
      }
    } else if (d.read === 'text') {
      for (const h of hits(prep(d.cues))) {
        const got = after(h.to + 1, d);
        if (got) { take(h.from, got.end); add(textRow(key, got.value, lang)); break; }
        if (!d.back) continue;
        // "starting problem", "charging issue": what is wrong, said before the word
        let from = h.from;
        while (from > 0 && free(from - 1) && TROUBLE.has(words[from - 1].norm) && h.from - from < 3 && !endsClause(from - 1)) from--;
        if (from === h.from) {
          // "charging problem": the word before it is the job itself; "problem" adds nothing
          if (h.from > 0 && blocked.has(h.from - 1) && h.to === h.from) take(h.from, h.to);
          continue;
        }
        take(from, h.to);
        add(textRow(key, range(from, h.to).map(bare).join(' '), lang));
        break;
      }
    } else if (d.read === 'name') {
      for (const h of hits(prep(d.cues))) {
        const got = [];
        for (let w = h.to + 1; free(w) && got.length < d.max && !stopAt.has(w) && !cueStarts.has(w) && !isNumber(w); w++) {
          // a name: a capital letter in English, or any word in an Indian script; never the small words after "doctor"
          if (/^[a-z]/.test(bare(w)) || CUE_GLUE.has(words[w].norm) || ['ने', 'को', 'గారు', 'కి'].includes(bare(w))) break;
          got.push(w);
          if (endsClause(w)) break;
        }
        if (!got.length) continue;
        take(h.from, got.at(-1));
        add(textRow(key, got.map(bare).join(' '), lang));
        break;
      }
    } else if (d.read === 'number') {
      for (const h of hits(prep(d.cues))) {
        const w = h.to + 1;
        const n = free(w) ? smallNumber(bare(w), words[w].norm) : null;
        if (n === null) continue;
        take(h.from, w);
        add(textRow(key, String(n), lang));
        break;
      }
    } else if (d.read === 'time') {
      for (let w = 0; w < words.length; w++) {
        if (!free(w)) continue;
        const clock = clockIn(bare(w), words[w].norm);
        if (!clock) continue;
        const next = free(w + 1) && !endsClause(w) && TIME_AFTER.has(words[w + 1].norm) ? w + 1 : -1;
        let b = w - 1;
        if (b >= 0 && free(b) && TIME_GLUE.has(words[b].norm) && !TIME_BEFORE.has(words[b].norm)) b--;
        const before = b >= 0 && free(b) && TIME_BEFORE.has(words[b].norm) && !endsClause(b) ? b : -1;
        const after = clock.after || (next >= 0 ? words[next].norm : '');
        if (!after && before < 0) continue;
        if (!after && clock.h > 12) continue; // "at 60": no time of day
        if (before >= 0 && words[before].norm === 'at' && !after && (w + 1 < words.length && (blocked.has(w + 1) || isNumber(w + 1)))) continue; // "at 2 blouses"
        const mer = MERIDIAN[after] ?? (clock.h > 12 ? 'pm' : TIME_BEFORE.get(words[before >= 0 ? before : -1]?.norm ?? '') || '');
        take(before >= 0 ? before : w, next >= 0 ? next : w);
        add(textRow(key, timeText(clock.h, clock.mm, mer), lang));
        break;
      }
    } else if (d.read === 'code') {
      for (const h of hits(prep(d.cues))) {
        const got = after(h.to + 1, { max: 2, numbers: true });
        if (!got || got.value.length > 20) continue;
        take(h.from, got.end);
        add(textRow(key, got.value, lang));
        if (d.secret) hidden.push({ start: words[got.start].start, end: words[got.end].end }); // where it stands in the sentence
        break;
      }
    } else if (d.kind === 'flag') {
      const h = hits(prep(d.cues))[0];
      if (h) { take(h.from, h.to); add(noteRow(key, d.label, lang)); }
    } else if (d.kind === 'choice') {
      for (const o of d.options) {
        const h = hits(prep(o.cues))[0];
        if (h) { take(h.from, h.to); add(noteRow(key, o.label, lang)); break; }
      }
    }
  }

  // A laundry's pieces: runs of "5 shirts 2 pants" become their total, and are kept as they were said
  const swaps = new Map(); // word -> what to write in its place
  if (keys.includes('clothes')) {
    const countAt = (w) => {
      if (!free(w)) return null;
      if (/^\d{1,3}$/.test(bare(w))) return Number(bare(w));
      const n = NUMBER_WORDS.get(words[w].norm);
      return n?.type === 'add' && Number.isInteger(n.v) && n.v >= 1 && n.v <= 99 ? n.v : null;
    };
    const garmentHits = hits(GARMENTS);
    const garmentAt = (w) => garmentHits.find((h) => h.from === w) ?? null;
    const generic = (g) => findKw(range(g.from, g.to).map((w) => words[w].norm), GENERIC).length > 0; // "10 clothes": counted, not listed
    const said = [];
    for (let w = 0; w < words.length; w++) {
      let total = 0;
      let at = w;
      const first = w;
      const run = [];
      for (;;) {
        const n = countAt(at);
        const g = n === null ? null : garmentAt(at + 1);
        if (!g) break;
        total += n;
        run.push([at, g.to]);
        if (!generic(g)) said.push(range(at, g.to).map(bare).join(' '));
        at = g.to + 1;
        if (endsClause(g.to)) break;
        if (free(at) && JOINERS.has(words[at].norm) && countAt(at + 1) !== null && garmentAt(at + 2)) at++;
      }
      if (!run.length) continue;
      take(first, run.at(-1)[1]);
      swaps.set(first, String(total));
      w = run.at(-1)[1];
    }
    if (said.length) add(textRow('clothes', said.join(', '), lang));
  }

  const rest = words.map((w, i) => (swaps.has(i) ? swaps.get(i) : taken.has(i) ? '' : w.raw)).filter(Boolean).join(' ');
  return { rows, rest, hidden };
}

// The sentence with any secret said in it (a lock code, a password) taken out: what may be passed on to a model.
export function withoutSecrets(text, business, services = [], lang = 'en') {
  const raw = String(text ?? '');
  const spans = readDetails(raw, business, services, lang).hidden.sort((a, b) => b.start - a.start);
  return spans.reduce((t, s) => `${t.slice(0, s.start)}[hidden]${t.slice(s.end)}`, raw);
}

// Words of the rest that still say something (not just "and", "is", "please")
const EMPTY = new Set(['and', 'is', 'the', 'please', 'also', 'with', 'aur', 'hai', 'और', 'है', 'మరియు', 'மற்றும்', 'ಮತ್ತು'].map(normalize));
export const saysMore = (rest) => normalize(rest).split(' ').some((tk) => tk && !EMPTY.has(tk));

// The rows in words, for the assistant and for search: "Vehicle number AP 09 AB 1234; Parcel". Secrets left out.
export const detailsLine = (sheet) => (Array.isArray(sheet) ? sheet : []).filter((f) => f?.key && !isSecret(f.key))
  .map((f) => (f.isNote || !f.value ? f.label : `${f.label} ${f.value}`)).join('; ');
