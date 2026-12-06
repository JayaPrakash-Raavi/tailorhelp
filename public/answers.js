// A plain yes or no to what is waiting to be saved, however it is worded: "yes, save it", "okay go
// ahead", "అవును save చేయి", "हाँ कर दो", "வேண்டாம்". Used by the page (the Counter's card) and by the
// server (the Assistant), so both hear an answer the same way.
//
// It is an answer only when nothing else was said. "Yes, and two more soaps", "make it two" or
// "दो कर दो" is a change to what is waiting, never a yes: anything with a number, a number word, a name
// or any other word in it is left for the rest of the app to read.

const YES = ['yes', 'yeah', 'yep', 'yup', 'ya', 'ok', 'okay', 'sure', 'save', 'confirm', 'correct', 'right', 'fine', 'alright', 'all right', 'go ahead', 'do it', 'please do',
  'avunu', 'sare', 'haan', 'han', 'haa', 'ji', 'theek', 'thik', 'sahi', 'karo', 'kar do', 'kardo', 'aama', 'aamaam', 'sari', 'seri', 'houdu', 'haudu', 'aytu', 'maadi', 'madi',
  'అవును', 'ఔను', 'సరే', 'హా', 'ఓకే', 'సేవ్', 'చేయి', 'చెయ్యి', 'చెయ్', 'చేయండి', 'చేసేయ్', 'చేసెయ్', 'చేసేయండి', 'కరెక్ట్',
  'हाँ', 'हां', 'हा', 'जी', 'ठीक', 'सही', 'सेव', 'ओके', 'कर दो', 'कर दीजिए', 'कर दीजिये', 'करो', 'कीजिए', 'करिए', 'बिल्कुल', 'बिलकुल',
  'ஆமாம்', 'ஆமா', 'சரி', 'ஓகே', 'சேமி', 'சேவ்', 'செய்', 'பண்ணு', 'பண்ணுங்க', 'செய்யுங்க', 'செய்யுங்கள்', 'சேமிக்கவும்',
  'ಹೌದು', 'ಸರಿ', 'ಓಕೆ', 'ಆಯ್ತು', 'ಸೇವ್', 'ಮಾಡಿ', 'ಮಾಡು', 'ಉಳಿಸಿ', 'ಉಳಿಸು'];
const NO = ['no', 'nope', 'nah', 'cancel', 'dont', 'do not', 'not now', 'leave it', 'never mind', 'nevermind', 'close',
  'vaddu', 'kaadu', 'nahi', 'nahin', 'mat', 'vendam', 'venda', 'illa', 'illai', 'beda', 'raddu',
  'వద్దు', 'కాదు', 'రద్దు', 'नहीं', 'नही', 'मत', 'रद्द', 'रहने दो', 'कैंसल', 'வேண்டாம்', 'வேணாம்', 'இல்லை', 'ரத்து', 'கேன்சல்', 'ಬೇಡ', 'ಇಲ್ಲ', 'ರದ್ದು', 'ಕ್ಯಾನ್ಸಲ್'];
// Words that add nothing to an answer: "save IT", "THE ORDER", "PLEASE", "ठीक है", "ఆర్డర్ సేవ్ చేయి"
const SMALL = ['it', 'this', 'that', 'thats', 'the', 'order', 'sale', 'bill', 'please', 'and', 'then', 'now', 'just', 'so', 'is', 'its', 'all', 'i', 'said', 'you', 'can', 'for', 'me',
  'thank', 'thanks', 'hmm', 'um', 'uh', 'oh', 'ah', 'well', 'hai', 'ise', 'isko', 'ab',
  'దాన్ని', 'దీన్ని', 'ఇది', 'అది', 'ఆర్డర్', 'బిల్', 'ఇక', 'ఇప్పుడు', 'దయచేసి',
  'है', 'हैं', 'इसे', 'इसको', 'यह', 'ये', 'ऑर्डर', 'बिल', 'अब', 'तो', 'ही', 'कृपया',
  'இதை', 'அதை', 'ஆர்டர்', 'பில்', 'இப்போ', 'தயவுசெய்து',
  'ಇದನ್ನು', 'ಅದನ್ನು', 'ಆರ್ಡರ್', 'ಬಿಲ್', 'ಈಗ', 'ದಯವಿಟ್ಟು'];
// Said like this, an answer word is doing other work, and it is no answer at all: "correct it" asks
// for a change, "close the bill" may mean finish it, "the sari" is a saree and "the mat" a mat.
const OTHER_USE = [/ correct (it|this|that|the|my|order|sale|bill) /, / close (the|this|that|my|order|sale|bill) /,
  / (the|a|an|and|for|with|my|this|that|one) (sari|mat) /, / (sari|mat) (is|and|for|with) /];
const longestFirst = (list) => [...list].sort((a, b) => b.length - a.length);
const [YES_WORDS, NO_WORDS, SMALL_WORDS] = [YES, NO, SMALL].map(longestFirst);
const MAX_WORDS = 8;

export function plainAnswer(text) {
  let n = ` ${String(text ?? '').toLowerCase().replace(/['’‘]/g, '').replace(/[.,!?।|"“”;:()]/g, ' ').replace(/\s+/g, ' ').trim()} `;
  if (/\d/.test(n) || n.trim().split(' ').length > MAX_WORDS) return undefined;
  if (OTHER_USE.some((re) => re.test(n))) return undefined;
  const take = (list) => {
    let any = false;
    for (const w of list) while (n.includes(` ${w} `)) { n = n.replace(` ${w} `, ' '); any = true; }
    return any;
  };
  const no = take(NO_WORDS);
  const yes = take(YES_WORDS);
  take(SMALL_WORDS);
  if (n.trim()) return undefined; // more was said: a correction, a question, a new sentence
  return no ? 'no' : yes ? 'yes' : undefined;
}
