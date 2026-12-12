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
  'ಹೌದು', 'ಸರಿ', 'ಓಕೆ', 'ಆಯ್ತು', 'ಸೇವ್', 'ಮಾಡಿ', 'ಮಾಡು', 'ಉಳಿಸಿ', 'ಉಳಿಸು',
  // Bengali, Marathi, Gujarati, Malayalam, Punjabi, Odia (and as typed in English letters)
  'হ্যাঁ', 'হাঁ', 'হ্যা', 'ঠিক', 'আছে', 'আচ্ছা', 'সেভ', 'করো', 'করুন', 'hyan', 'thik ache', 'accha',
  'हो', 'होय', 'बरं', 'चालेल', 'आहे', 'कर', 'करा', 'ho', 'hoy', 'chalel',
  'હા', 'હાં', 'બરાબર', 'ઠીક', 'છે', 'સેવ', 'કરો', 'barabar',
  'അതെ', 'ശരി', 'ഓക്കെ', 'ഉവ്വ്', 'സേവ്', 'ചെയ്യൂ', 'ചെയ്യുക', 'athe', 'sheri', 'uvvu',
  'ਹਾਂ', 'ਹਾਂਜੀ', 'ਜੀ', 'ਠੀਕ', 'ਹੈ', 'ਸੇਵ', 'ਕਰੋ', 'haanji',
  'ହଁ', 'ଠିକ୍', 'ଅଛି', 'ଆଚ୍ଛା', 'ସେଭ୍', 'କର', 'କରନ୍ତୁ'];
const NO = ['no', 'nope', 'nah', 'cancel', 'dont', 'do not', 'not now', 'leave it', 'never mind', 'nevermind', 'close',
  'vaddu', 'kaadu', 'nahi', 'nahin', 'mat', 'vendam', 'venda', 'illa', 'illai', 'beda', 'raddu',
  'వద్దు', 'కాదు', 'రద్దు', 'नहीं', 'नही', 'मत', 'रद्द', 'रहने दो', 'कैंसल', 'வேண்டாம்', 'வேணாம்', 'இல்லை', 'ரத்து', 'கேன்சல்', 'ಬೇಡ', 'ಇಲ್ಲ', 'ರದ್ದು', 'ಕ್ಯಾನ್ಸಲ್',
  'না', 'থাক', 'বাদ', 'বাতিল', 'লাগবে', 'নাহ', 'নাহি', 'নাহ্', 'नाही', 'नको', 'राहू', 'nako', 'nahi re',
  'ના', 'નહીં', 'રહેવા', 'દો', 'રદ', 'nathi', 'വേണ്ട', 'ഇല്ല', 'റദ്ദ്', 'venda', 'ਨਹੀਂ', 'ਨਾ', 'ਰਹਿਣ', 'ਦਿਓ', 'ਰੱਦ', 'ନା', 'ନାହିଁ', 'ବାତିଲ', 'ଦରକାର'];
// Words that add nothing to an answer: "save IT", "THE ORDER", "PLEASE", "ठीक है", "ఆర్డర్ సేవ్ చేయి"
const SMALL = ['it', 'this', 'that', 'thats', 'the', 'order', 'sale', 'bill', 'please', 'and', 'then', 'now', 'just', 'so', 'is', 'its', 'all', 'i', 'said', 'you', 'can', 'for', 'me',
  'thank', 'thanks', 'hmm', 'um', 'uh', 'oh', 'ah', 'well', 'hai', 'ise', 'isko', 'ab',
  'దాన్ని', 'దీన్ని', 'ఇది', 'అది', 'ఆర్డర్', 'బిల్', 'ఇక', 'ఇప్పుడు', 'దయచేసి',
  'है', 'हैं', 'इसे', 'इसको', 'यह', 'ये', 'ऑर्डर', 'बिल', 'अब', 'तो', 'ही', 'कृपया',
  'இதை', 'அதை', 'ஆர்டர்', 'பில்', 'இப்போ', 'தயவுசெய்து',
  'ಇದನ್ನು', 'ಅದನ್ನು', 'ಆರ್ಡರ್', 'ಬಿಲ್', 'ಈಗ', 'ದಯವಿಟ್ಟು',
  'এটা', 'অর্ডার', 'বিল', 'এখন', 'দয়া', 'করে', 'हे', 'ऑर्डर', 'आता', 'कृपया', 'આ', 'ઓર્ડર', 'બિલ', 'હવે', 'મહેરબાની',
  'ഇത്', 'ഓർഡർ', 'ബിൽ', 'ഇപ്പോൾ', 'ദയവായി', 'ਇਹ', 'ਆਰਡਰ', 'ਬਿੱਲ', 'ਹੁਣ', 'ਕਿਰਪਾ', 'ଏହା', 'ଅର୍ଡର', 'ବିଲ୍', 'ଏବେ', 'ଦୟାକରି'];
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


// "Stop": the Assistant closes its microphone on it, however it is worded and however the recogniser
// spelt it: "okay stop", "stop it please", "ఇంక ఆపేసి", "bas karo", "நிறுத்துங்க", "nillisu". Like a yes,
// it is a stop only when nothing else was said with it: "stop at 500" or "bas do blouse" is not one.
// Indian scripts are compared by their consonant skeleton (the vowel signs taken off), so "ఆ పీసీ", the
// recogniser's spelling of "ఆపేసి" with a space in it, is still heard as the word it was.
const STOP_PHRASES = ['stop', 'stop it', 'stop now', 'stop listening', 'stop talking', 'please stop', 'enough', 'that is all', 'thats all', 'thats it', 'that is it',
  'bye', 'bye bye', 'goodbye', 'good bye', 'quit', 'exit', 'pause', 'finish', 'finished', 'done', 'im done', 'i am done', 'no more', 'nothing else', 'nothing more', 'end'];
const STOP_WORDS = [
  // as typed or heard in English letters
  'aapu', 'apu', 'aapey', 'aapeyi', 'aapesi', 'aapesey', 'apesi', 'apeyi', 'aapandi', 'apandi', 'aapinchu', 'aagu', 'aagandi', 'chaalu', 'chalu', 'challe',
  'bas', 'bass', 'ruko', 'ruk', 'rukiye', 'rukho', 'band', 'bandh', 'roko', 'chup', 'khatam', 'khatm', 'tham', 'thamb', 'thamba', 'pure',
  'niruthu', 'niruttu', 'nirutu', 'nirudhu', 'niruthunga', 'niruthungal', 'podhum', 'pothum', 'podum', 'nillisu', 'nillisi', 'nillu', 'saaku', 'saku',
  'thamo', 'thamun', 'bondho', 'thobho', 'atko', 'nirthu', 'nirth', 'mathi', 'mati',
  // Telugu, Hindi, Tamil, Kannada
  'ఆపు', 'ఆపేయ్', 'ఆపేయి', 'ఆపెయ్', 'ఆపెయ్యి', 'ఆపేసి', 'ఆపేసెయ్', 'ఆపేసేయ్', 'ఆపేయండి', 'ఆపండి', 'ఆపించు', 'ఆపించండి', 'ఆగు', 'ఆగండి', 'చాలు', 'చాల్లే', 'చాలండి',
  'बस', 'रुको', 'रुक', 'रुकिए', 'रुकिये', 'बंद', 'रोको', 'चुप', 'खत्म', 'ख़त्म', 'थम', 'थमो',
  'நிறுத்து', 'நிறுத்துங்க', 'நிறுத்துங்கள்', 'நிறுத்த', 'போதும்', 'போதுங்க',
  'ನಿಲ್ಲಿಸು', 'ನಿಲ್ಲಿಸಿ', 'ನಿಲ್ಲು', 'ಸಾಕು',
  // Bengali, Marathi, Gujarati, Malayalam, Punjabi, Odia
  'থামো', 'থামুন', 'থাম', 'বাস', 'বস', 'যথেষ্ট', 'বন্ধ', 'শেষ',
  'थांब', 'थांबा', 'पुरे', 'बास',
  'બસ', 'રોકો', 'થોભો', 'બંધ', 'અટકો', 'પૂરતું',
  'നിർത്തൂ', 'നിർത്തുക', 'നിർത്ത്', 'നിറുത്ത്', 'നിർത്തണം', 'മതി',
  'ਬੱਸ', 'ਬਸ', 'ਰੁਕੋ', 'ਰੁਕ', 'ਬੰਦ', 'ਰੋਕੋ', 'ਚੁੱਪ',
  'ବନ୍ଦ', 'ଥାଅ', 'ବସ୍', 'ବସ', 'ରୁହ', 'ଯଥେଷ୍ଟ'];
// Latin spellings the recogniser bends: "stopped", "aapeyyi", "niruthunga", "nillisree"
const STOP_STARTS = ['stop', 'aape', 'aapi', 'apes', 'apey', 'niru', 'nillis', 'thamb', 'bandh', 'podh', 'poth'];
// Words that add nothing to a stop: "okay stop NOW", "ఇంక ఆపేసి", "bas KARO", "conversation ని ఆపు"
const STOP_SMALL = ['ok', 'okay', 'please', 'now', 'then', 'and', 'the', 'this', 'that', 'it', 'me', 'ni', 'nu', 'ko', 'ab', 'bhi', 'hai', 'yaar', 'ji', 'kar', 'karo', 'kardo', 'kar do', 'do', 'de', 'jao', 'ja', 'na',
  'bye', 'thanks', 'thank', 'you', 'listening', 'talking', 'conversation', 'chat', 'mic', 'microphone', 'recording', 'assistant',
  'inka', 'inkaa', 'ika', 'ippudu', 'sare', 'sari', 'seri', 'cheyyi', 'cheyi', 'chey', 'cheyandi', 'cheseyi', 'chesey', 'pannu', 'pannunga', 'maadi', 'maadu', 'madi', 'madu',
  'ఇంక', 'ఇంకా', 'ఇక', 'ఇప్పుడు', 'సరే', 'ఓకే', 'దయచేసి', 'అంతే', 'ఇంతే', 'చేయి', 'చెయ్', 'చెయ్యి', 'చేయండి', 'చేసేయ్', 'చేసెయ్', 'ని', 'ను', 'మాట్లాడటం', 'వినడం', 'ధన్యవాదాలు',
  'करो', 'कर', 'दो', 'दे', 'जाओ', 'जा', 'है', 'अब', 'भी', 'ठीक', 'ओके', 'यार', 'प्लीज़', 'प्लीज', 'कृपया', 'धन्यवाद', 'ना',
  'பண்ணு', 'பண்ணுங்க', 'செய்', 'சரி', 'இப்போ', 'தயவுசெய்து', 'நன்றி', 'ஓகே',
  'ಮಾಡು', 'ಮಾಡಿ', 'ಸರಿ', 'ಈಗ', 'ಇನ್ನು', 'ಇನ್ನೂ', 'ಧನ್ಯವಾದ', 'ಓಕೆ',
  'করো', 'করুন', 'এখন', 'ঠিক', 'আছে', 'कर', 'करा', 'आता', 'ठीक', 'કરો', 'હવે', 'ઠીક', 'ചെയ്യൂ', 'ഇപ്പോൾ', 'ശരി', 'ਕਰੋ', 'ਹੁਣ', 'ਠੀਕ', 'କର', 'କରନ୍ତୁ', 'ବର୍ତ୍ତମାନ', 'ଠିକ୍'];
const [STOP_PHRASE_LIST, STOP_SMALL_LIST] = [STOP_PHRASES, STOP_SMALL].map(longestFirst);
const skeleton = (w) => w.normalize('NFC').replace(/\p{M}/gu, '');
const STOP_SKELETONS = new Set(STOP_WORDS.map(skeleton));
const isStopWord = (w) => STOP_SKELETONS.has(skeleton(w)) || STOP_STARTS.some((p) => w.startsWith(p));

export function stopSaid(text) {
  let n = ` ${String(text ?? '').toLowerCase().replace(/['’‘]/g, '').replace(/[.,!?।|"“”;:()]/g, ' ').replace(/\s+/g, ' ').trim()} `;
  if (!n.trim() || /\d/.test(n) || n.trim().split(' ').length > 6) return false;
  let stop = false;
  for (const p of STOP_PHRASE_LIST) while (n.includes(` ${p} `)) { n = n.replace(` ${p} `, ' '); stop = true; }
  for (const w of STOP_SMALL_LIST) while (n.includes(` ${w} `)) n = n.replace(` ${w} `, ' ');
  const rest = n.trim().split(' ').filter(Boolean);
  if (!rest.length) return stop;
  if (rest.every(isStopWord)) return true;
  // the recogniser put a space inside the word: "ఆ పీసీ" is "ఆపేసి"
  return rest.length <= 3 && STOP_SKELETONS.has(skeleton(rest.join('')));
}
