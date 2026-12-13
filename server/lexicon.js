// Words the counter listens for, in English, Hindi, Telugu, Tamil and Kannada (plus common
// romanised Hindi). Telugu, Tamil and Kannada entries are stems, matched at the start of a
// word, because those languages add endings: బ్లౌజ matches బ్లౌజ్ and బ్లౌజులు.
// Devanagari and Latin entries must match a whole word.

export const KEYWORDS = {
  question: ['what', 'how', 'which', 'who', 'when', 'kitna', 'kitne', 'kitni', 'kya', 'kaun', 'kab', 'kaunse', 'kaunsa',
    'entha', 'enta', 'enni', 'emiti', 'eppudu', 'evaru',
    'evlo', 'evvalavu', 'evalavu', 'ethana', 'ethanai', 'eththanai', 'eppo', 'yaaru',
    'क्या', 'कितना', 'कितने', 'कितनी', 'कौन', 'कब',
    'ఎంత', 'ఏమి', 'ఏవి', 'ఎన్ని', 'ఎవరు', 'ఎప్పుడు',
    'எவ்வளவு', 'என்ன', 'எந்த', 'எத்தனை', 'யார்', 'எப்போ'],
  owe: ['owe', 'balance', 'pending', 'baaki', 'baki', 'hisaab', 'hisab', 'hisaab kitab', 'हिसाब',
    'बाकी', 'बाक़ी', 'बकाया',
    'బాకీ', 'బకాయి', 'మిగిలిన',
    'பாக்கி', 'மீதி', 'நிலுவை'],
  collection: ['collection', 'collect', 'collected', 'came in', 'come in', 'earned', 'income', 'kamai', 'bikri', 'bikree', 'bikri hui', 'sales', 'बिक्री', 'बिकी',
    'paisa aaya', 'paise aaye', 'paisa aya', 'paise aye', 'vachindi', 'vachchindi', 'vandhuchu', 'vanduchu', 'vandhudhu',
    'कलेक्शन', 'कमाई', 'आमदनी', 'पैसे', 'पैसा आया',
    'కలెక్షన', 'వసూల', 'ఆదాయ', 'డబ్బు', 'వచ్చింది',
    'கலெக்ஷன', 'வசூல', 'வருமான', 'பணம்', 'வந்துச்சு', 'வந்தது'],
  advance: ['advance', 'एडवांस', 'एडवान्स', 'అడ్వాన్స', 'அட்வான்ஸ', 'முன்பணம'],
  paid: ['paid', 'pay', 'payment', 'gave', 'received', 'jama', 'diye', 'diya', 'kattaru', 'kattesaru', 'icharu', 'ichaaru',
    'koduthanga', 'kuduthanga', 'kattinanga',
    'दिया', 'दिए', 'दिये', 'जमा', 'भुगतान', 'पेमेंट',
    'కట్టార', 'కట్టింద', 'కట్టేశ', 'ఇచ్చార', 'ఇచ్చింద', 'చెల్లించ', 'చెల్లింప', 'పేమెంట',
    'கொடுத்தா', 'கட்டினா', 'கட்டிட்ட', 'செலுத்தின', 'பேமெண்ட'],
  // A currency word makes a small number money: "50 rupaye diye"
  currency: ['rupaye', 'rupaiye', 'rupay', 'rupaya', 'रुपये', 'रुपए', 'रुपया', 'रुपय', 'రూపాయ', 'ரூபா'],
  cash: ['cash', 'nakad', 'नकद', 'नगद', 'कैश', 'క్యాష', 'నగదు', 'கேஷ', 'ரொக்கம'],
  upi: ['upi', 'gpay', 'g pay', 'googlepay', 'google pay', 'google pe', 'phonepe', 'phonepay', 'phone pe', 'phone pay',
    'paytm', 'pay tm', 'bhim',
    'यूपीआई', 'गूगल पे', 'फोनपे', 'फ़ोनपे', 'फोन पे', 'फ़ोन पे', 'जीपे', 'जी पे', 'पेटीएम',
    'యూపీఐ', 'యుపిఐ', 'గూగుల్ పే', 'ఫోన్ పే', 'ఫోన్పే', 'జీపే', 'జీ పే', 'పేటీఎం',
    'யுபிஐ', 'யூபிஐ', 'கூகுள் பே', 'ஜிபே', 'ஜி பே', 'போன்பே', 'போன் பே', 'பேடிஎம்'],
  card: ['card', 'कार्ड', 'కార్డ', 'கார்டு'],
  cm: ['cm', 'centimeter', 'centimetre', 'सेंटीमीटर', 'సెంటీమీటర', 'சென்டிமீட்டர'],
  order: ['order', 'ऑर्डर', 'आर्डर', 'ఆర్డర', 'ஆர்டர'],
  // "Paid the full balance": the amount is whatever is still owed.
  full: ['full', 'fully', 'whole', 'entire', 'poora', 'pura', 'poori', 'पूरा', 'पूरे', 'पूरी',
    'పూర్తి', 'మొత్తం', 'முழு', 'மொத்த'],
  phone: ['phone', 'number', 'mobile', 'फोन', 'फ़ोन', 'नंबर', 'ఫోన', 'నంబర', 'நம்பர', 'போன'],

  // Order stages
  cutting: ['cutting', 'cut', 'कटिंग', 'కటింగ', 'கட்டிங'],
  stitching: ['stitching', 'stitched', 'silai', 'silayi', 'सिलाई', 'सिल', 'కుట్టు', 'కుట్టడ', 'కుట్టార', 'కుడుత',
    // Tamil "தைக்கணும்" (has to be stitched) is how an order is placed, so only the ongoing forms of தைக்க are here.
    'தையல', 'தைச்சா', 'தைச்சு', 'தைக்கிற', 'தைக்கற', 'தைக்கிட்டு', 'ஸ்டிச்சிங'],
  ready: ['ready', 'taiyar', 'taiyaar', 'tayyar', 'tayar', 'तैयार', 'रेडी', 'రెడీ', 'సిద్ధ', 'తయార', 'தயார', 'ரெடி',
    // the work said to be done: "Kavya ka chain ka kaam ho gaya" is ready, not another order
    'kaam ho gaya', 'kaam ho gayi', 'kaam ho gya', 'kaam hogaya', 'kaam khatam', 'kaam pura', 'kaam poora', 'काम हो गया', 'काम हो गई', 'काम पूरा',
    'work done', 'work is done', 'pani aipoyindi', 'pani ayipoyindi', 'పని అయిపోయింది', 'வேலை முடிஞ்சது', 'வேலை முடிந்தது'],
  // "collected" is not here: "collected 500 from Meena" is money (see handedOver).
  delivered: ['delivered', 'deliver', 'picked up', 'le gaya', 'le gayi', 'le gai', 'le gaye', 'le gyi',
    'डिलीवर', 'ले गए', 'ले गई', 'ले गया', 'ले गयी',
    'delivery aachu', 'delivery achu', 'delivery ayipoyindi', 'delivery ayindi', 'delivery aindi', 'delivery ho gaya',
    'delivery ho gayi', 'delivery ho gai', 'delivery done',
    'డెలివర', 'తీసుకెళ్ల', 'ఇచ్చేశా', 'டெலிவர', 'எடுத்துட்டு', 'கொடுத்தாச்சு', 'வாங்கிட்டு போ', 'வாங்கிட்டுப் போ',
    'எடுத்துட்டுப் போ'],
  // Handing a named garment over, without money: "Meena ko blouse de diya", "Meena collected her blouse".
  handedOver: ['collected', 'de diya', 'de di', 'de diye', 'दे दिया', 'दे दी', 'दे दिए', 'दे दिये'],
  // Words that start a yes/no question in English: "is Fatima's order ready"
  questionStart: ['is', 'are', 'has', 'have', 'did', 'does', 'was', 'will', 'can', 'any'],
  cancelled: ['cancel', 'cancelled', 'canceled', 'radd', 'रद्द', 'कैंसल', 'कैंसिल',
    'క్యాన్సల', 'క్యాన్సిల', 'రద్దు', 'கேன்சல', 'ரத்து'],

  // Measurements. When two fields overlap ("கை நீளம்" is sleeve, "நீளம்" alone is length) the longer wins.
  chest: ['chest', 'bust', 'chhati', 'chati', 'chhaati', 'chaati', 'seena', 'छाती', 'सीना', 'चेस्ट', 'ఛాతీ', 'ఛాతి', 'చాతీ', 'చాతి', 'மார்பு'],
  waist: ['waist', 'kamar', 'कमर', 'నడు', 'இடுப்பு'],
  length: ['length', 'lambai', 'lambaai', 'lambayi', 'लंबाई', 'लम्बाई', 'लेंथ', 'పొడవు', 'నిడివి', 'நீளம'],
  shoulder: ['shoulder', 'kandha', 'kandhe', 'कंधा', 'कंधे', 'शोल्डर', 'భుజ', 'தோள'],
  sleeve: ['sleeve', 'aasteen', 'asteen', 'baju', 'baaju', 'banh', 'आस्तीन', 'बाजू', 'बांह', 'बाँह', 'स्लीव',
    'స్లీవ', 'చేతి', 'చేతి పొడవ', 'చేయి', 'చెయ్యి', 'చేతు', 'ஸ்லீவ',
    'கை', 'கை நீளம'],
  neck: ['neck', 'collar', 'gala', 'gale', 'गला', 'गले', 'कॉलर', 'कालर', 'మెడ', 'కాలర', 'கழுத்து', 'காலர'],
  hip: ['hip', 'seat', 'हिप', 'कूल्हा', 'सीट', 'హిప', 'సీట', 'ஹிப', 'சீட்'],
  thigh: ['thigh', 'jangh', 'jaangh', 'जांघ', 'जाँघ', 'తొడ', 'தொடை'],
  knee: ['knee', 'ghutna', 'ghutne', 'घुटना', 'घुटने', 'మోకాలు', 'మోకాలి', 'முழங்கால்'],
  // Trousers and pyjamas: mohri is the width at the ankle
  bottom: ['bottom', 'mohri', 'mohari', 'moheri', 'मोहरी', 'బాటమ', 'మోహరి', 'பாட்டம்'],
  // Words for "measurements" itself: with a field and a number, the sentence is a measurement.
  measureWord: ['naap', 'maap', 'measurement', 'measurements', 'measure', 'नाप', 'माप', 'కొలత', 'அளவு'],
  // "who owes money", "kiska paisa baaki hai", "ఎవరెవరు డబ్బు ఇవ్వాలి", "யார் பணம் தரணும்": asking for everyone who owes.
  whoWord: ['who', 'whose', 'kiska', 'kiski', 'kiske', 'kis kis', 'kaun kaun', 'किसका', 'किसकी', 'किसके', 'किस किस', 'कौन कौन',
    'ఎవరు', 'ఎవరెవరు', 'ఎవరి', 'evaru', 'evarevaru', 'யார்', 'யாரு', 'யாருக்கு', 'யார் யார்', 'yaaru', 'yaar'],
  money: ['money', 'paisa', 'paise', 'paisaa', 'पैसा', 'पैसे', 'డబ్బు', 'dabbu', 'பணம்', 'panam', 'kaasu', 'காசு'],
  // "has to give": only with a money word, because "ఇవ్వాలి" alone is also "orders to give tomorrow"
  oweVerb: ['ivvali', 'ఇవ్వాలి', 'tharanum', 'தரணும்', 'கொடுக்கணும்', 'dena', 'dene', 'देना', 'देने'],
  // Earning words that make a question about today's money: "aaj kitna aaya", "how much did we make today"
  earnWord: ['aaya', 'aaye', 'aya', 'came', 'make', 'made', 'kamaya', 'आया', 'आए', 'आये', 'कमाया'],
  // "Meena still has to pay": a question about the balance, not a payment.
  owePhrase: ['have to pay', 'has to pay', 'yet to pay', 'still to pay', 'needs to pay', 'kattali', 'kattaali', 'kattanum',
    'hasn t paid', 'hasnt paid', 'has not paid', 'haven t paid', 'havent paid', 'have not paid', 'didn t pay', 'didnt pay', 'did not pay', 'not paid', 'not yet paid',
    'nahi diya', 'nahi diye', 'paise nahi diye', 'नहीं दिया', 'नहीं दिए',
    'కట్టాలి', 'చెల్లించాలి', 'கட்டணும்', 'கட்டனும்'],

  // Goods brought back and money given back: "Meena returned the blouse, refund 350", "paisa wapas 150", "लौटाया",
  // "వాపస్", "திருப்பி". Never a sale and never a payment (voice-commands.js refundSaid).
  refundWord: ['return', 'returned', 'returns', 'returning', 'refund', 'refunded', 'refunds', 'refun', 'refand', 'rifund', 'ritarn', 'ritern',
    'wapas', 'wapis', 'vapas', 'vapis', 'waapas', 'vaapas', 'paisa wapas', 'paise wapas', 'paisa vapas', 'lauta', 'lautaya', 'lautaye', 'lauta diya', 'lauta di',
    'वापस', 'वापिस', 'पैसा वापस', 'पैसे वापस', 'लौटा', 'लौटाया', 'लौटाये', 'लौटा दिया', 'लौटा दी', 'रिटर्न', 'रिफंड', 'रिफ़ंड',
    'తిరిగి', 'వాపస', 'వాపసు', 'రిటర్న', 'రీఫండ', 'రిఫండ', 'వెనక్కి ఇచ్చ', 'తిరిగి ఇచ్చ', 'thirigi', 'tirigi', 'vapasu', 'venakki ichcha',
    'திருப்பி', 'திரும்ப', 'ரிட்டர்ன', 'ரீஃபண்ட', 'ரீபண்ட', 'ரிபண்ட', 'thiruppi', 'thirumba', 'ವಾಪಸ', 'ಹಿಂತಿರುಗಿಸ', 'ರಿಟರ್ನ', 'ರೀಫಂಡ', 'ರಿಫಂಡ'],
  // Price changes on an order: "give 50 less", "50 discount", "50 kam karo", "650 final"
  discountWord: ['discount', 'discaunt', 'diskount', 'less', 'off', 'kam', 'kum', 'chhoot', 'chhut', 'choot', 'chut', 'chhoot do', 'chhut do', 'kam karo', 'kam kar do',
    'discount do', 'discount de do', 'कम', 'छूट', 'छूट दो', 'कम करो', 'डिस्काउंट', 'डिस्काउंट दो',
    'తగ్గించ', 'తగ్గింపు', 'తగ్గించండి', 'thagginchandi', 'taggincandi', 'డిస్కౌంట', 'குறை', 'kurachu', 'kuraichu', 'டிஸ்கவுண்ட'],
  finalWord: ['final', 'total', 'फाइनल', 'फ़ाइनल', 'टोटल', 'ఫైనల', 'టోటల', 'பைனல', 'ஃபைனல', 'டோட்டல'],
  // "trial Wednesday", "ట్రయల్ బుధవారం": a fitting date, apart from the due date
  trialWord: ['trial', 'fitting', 'ट्रायल', 'ट्राइल', 'फिटिंग', 'ట్రయల', 'ట్రైల', 'ఫిట్టింగ', 'டிரயல', 'ட்ரயல', 'டிரையல', 'பிட்டிங'],
  // "Lakshmi same as last time": repeat the customer's last order
  repeat: ['same as last time', 'same as before', 'like last time', 'same as last', 'last time jaisa', 'pichli baar jaisa',
    'pichhli baar jaisa', 'pichli bar jaisa', 'pichli baar wala', 'pichli baar ki tarah', 'पिछली बार जैसा', 'पिछली बार जैसे',
    'पिछली बार की तरह', 'पिछली बार वाला', 'munupatilage', 'munupati laage', 'mundu laage', 'మునుపటిలాగ', 'మునుపటి లాగ',
    'ముందులాగ', 'ముందు లాగ', 'pona thadava maadhiri', 'pona thadava madhiri', 'போன தடவை மாதிரி', 'போன தடவ மாதிரி',
    'போன முறை மாதிரி', 'முன்ன மாதிரி'],

  // Moving around the app: "open order 5", "show late orders", "go home", "settings"
  showWord: ['show', 'open', 'go to', 'go', 'display', 'see', 'dikhao', 'dikhaao', 'dikha', 'dikha do', 'kholo', 'khol', 'dekho',
    'दिखाओ', 'दिखा', 'दिखाइए', 'खोलो', 'खोल', 'देखो', 'chupinchu', 'choopinchu', 'chupu', 'teruvu', 'theruvu',
    'చూపించ', 'చూపు', 'తెరువ', 'తెరవ', 'kaattu', 'kaatu', 'kaami', 'thira', 'காட்டு', 'காமி', 'திற'],
  homePage: ['home', 'home page', 'main screen', 'होम', 'హోమ', 'ஹோம'],
  counterPage: ['counter', 'काउंटर', 'కౌంటర', 'கவுண்டர'],
  customersPage: ['customers', 'customer list', 'grahak', 'ग्राहकों', 'కస్టమర్లు', 'కస్టమర్ల', 'வாடிக்கையாளர்கள்', 'கஸ்டமர்ஸ்'],
  pricesPage: ['price list', 'prices', 'price', 'rate list', 'rates', 'rate card', 'daam', 'दाम', 'रेट', 'रेट लिस्ट',
    'ధరల', 'ధరలు', 'రేట', 'விலை', 'ரேட்'],
  settingsPage: ['settings', 'setting', 'सेटिंग', 'सेटिंग्स', 'సెట్టింగ', 'செட்டிங'],
  lateWord: ['late', 'overdue', 'delayed', 'deri', 'der', 'derr', 'देरी', 'देर', 'लेट', 'ఆలస్య', 'లేట', 'aalasyam', 'லேட்', 'தாமத'],
  progressWord: ['in progress', 'progress', 'chal rahe', 'pending work', 'चल रहे', 'జరుగుతున్న', 'நடக்கிற'],

  // Sending a customer the bill and the tracking link: "send Lakshmi's bill on WhatsApp", "Lakshmi ko bill bhejo"
  sendWord: ['send', 'share', 'forward', 'bhejo', 'bhej do', 'bhejdo', 'bhejiye', 'bhej', 'भेजो', 'भेज दो', 'भेजिए', 'भेजें', 'भेज',
    'pampu', 'pampinchu', 'pampandi', 'పంప', 'anuppu', 'anupu', 'anuppunga', 'அனுப்ப'],
  billWord: ['bill', 'receipt', 'invoice', 'whatsapp', 'link', 'tracking', 'rasid', 'raseed', 'बिल', 'रसीद', 'व्हाट्सएप', 'व्हाट्सऐप', 'लिंक',
    'billu', 'బిల్', 'రసీదు', 'వాట్సాప', 'వాట్సప', 'లింక', 'பில', 'ரசீது', 'வாட்ஸ்அப', 'வாட்ஸப', 'லிங்க'],

  // The Ask panel's questions
  periodWeek: ['this week', 'week', 'is hafte', 'iss hafte', 'is hafta', 'hafte', 'इस हफ्ते', 'इस हफ़्ते', 'हफ्ते', 'हफ़्ते',
    'ee vaaram', 'ee varam', 'ఈ వారం', 'ఈ వారంలో', 'ఆ వారం', 'ఆ వారంలో', 'వారంలో', 'ee vaaram lo', 'is hafte tak', 'इस हफ्ते तक', 'इस हफ़्ते तक',
    'end of the week', 'end of this week', 'by the weekend', 'intha vaaram', 'indha vaaram', 'இந்த வாரம', 'இந்த வாரத்துக்குள்', 'ಈ ವಾರ', 'ಈ ವಾರದಲ್ಲಿ'],
  periodMonth: ['this month', 'month', 'is mahine', 'iss mahine', 'mahine', 'is mahina', 'इस महीने', 'महीने', 'ee nela', 'ఈ నెల',
    'intha maasam', 'indha maasam', 'இந்த மாசம', 'இந்த மாதம'],
  periodYesterday: ['yesterday', 'ninna', 'nethu', 'nettu', 'నిన్న', 'நேத்து', 'நேற்று'],
  allTime: ['all time', 'ever', 'overall', 'so far', 'ab tak', 'abhi tak', 'अब तक', 'ippati varaku', 'ippativaraku', 'ippo varai', 'இதுவரை'],
  // How many: a count, not an amount
  countWord: ['how many', 'kitne', 'kitni', 'कितने', 'कितनी', 'enni', 'ఎన్ని', 'ethana', 'ethanai', 'எத்தனை'],
  howMuch: ['how much', 'kitna', 'कितना', 'entha', 'ఎంత', 'evlo', 'evvalavu', 'எவ்வளவு'],
  tailorWord: ['tailor', 'tailors', 'darzi', 'darji', 'karigar', 'दर्जी', 'कारीगर', 'టైలర', 'డర్జీ', 'దర్జీ', 'దర్జి', 'டெய்லர',
    'தையல்காரர', 'தையல்கார'],
  workWord: ['work', 'load', 'busy', 'kaam', 'काम', 'pani', 'panulu', 'పని', 'పనుల', 'velai', 'வேலை'],
  topWord: ['best customers', 'best customer', 'top customers', 'top customer', 'most orders', 'biggest customers', 'most work',
    'most business', 'brings most', 'biggest customer', 'sabse bada', 'sabse bade', 'sabse badi', 'सबसे बड़ा', 'सबसे बड़े',
    'sabse zyada', 'sabse jyada', 'sabse acche', 'सबसे ज़्यादा', 'सबसे ज्यादा', 'ఎక్కువ', 'అత్యధిక', 'அதிகம', 'அதிகமா'],
  historyWord: ['ordered', 'old orders', 'past orders', 'previous orders', 'history', 'purane', 'pichle', 'pehle', 'पुराने', 'पिछले',
    'पहले', 'paata', 'పాత', 'intaku mundu', 'ఇంతకు ముందు', 'ఇంతకుముందు', 'pazhaya', 'பழைய', 'munnadi', 'முன்னாடி'],
  // "when" for an order ("Kavya ka order kab tak")
  whenWord: ['when', 'kab', 'कब', 'eppudu', 'ఎప్పుడు', 'eppo', 'எப்போ', 'எப்ப'],
  // "is Meena's order ready" asked with a question ending: "ready hua", "రెడీనా", "ரெடியா"
  askEnding: ['hua', 'hui', 'हुआ', 'हुई'],
  notPicked: ['not picked', 'not picked up', 'not collected', 'not taken', 'nahi le gaye', 'nahi le gayi', 'nahi le gaya', 'nahi liya',
    'nahin le gaye', 'नहीं ले गए', 'नहीं ले गई', 'नहीं ले गया', 'teesukellaledu', 'తీసుకెళ్లలేదు', 'తీసుకోలేదు',
    'edukkala', 'vaangala', 'எடுக்கல', 'எடுக்கவில்லை', 'வாங்கல'],
  whereWord: ['where', 'status', 'kahan', 'kahaan', 'कहाँ', 'कहां', 'ekkada', 'ఎక్కడ', 'enga', 'engey', 'எங்கே', 'எங்க'],
  inHand: ['in hand', 'on hand', 'open orders', 'haath mein', 'हाथ में', 'chetilo', 'చేతిలో', 'kaiyila', 'கையில'],
};

// "Fatima paid 1200 no wait 1000": the number after one of these replaces the number before it.
export const CORRECTIONS = ['no wait', 'no no', 'wait', 'sorry', 'i mean', 'actually', 'correction', 'not',
  'nahi nahi', 'nahin nahin', 'nahi', 'nahin', 'matlab', 'नहीं नहीं', 'नही नही', 'नहीं', 'मतलब',
  'kaadu kaadu', 'kadu kadu', 'kaadu', 'కాదు కాదు', 'కాదు', 'అంటే',
  'illa illa', 'illai illai', 'illa', 'illai', 'இல்ல இல்ல', 'இல்லை இல்லை', 'இல்ல', 'இல்லை'];

// Correcting an open card ("no, advance 600", "make it 700", "fall vaddu").
// Words that carry no field and are dropped before the sentence is read:
export const AMEND_FILLERS = ['no', 'wait', 'sorry', 'i mean', 'actually', 'correction', 'make it', 'make', 'it', 'change to',
  'change', 'change it to', 'to', 'set', 'instead', 'please', 'ok', 'okay', 'haan', 'the', 'is', 'should be', 'be', 'it is',
  'nahi', 'nahin', 'नहीं', 'कर दो', 'कर दीजिए', 'करो', 'kar do', 'kar dijiye', 'karo', 'kar', 'kardo', 'hai', 'है',
  'matlab', 'मतलब', 'ko', 'को', 'ka', 'ke', 'का', 'के', 'की', 'tak', 'तक', 'se', 'से', 'for', 'on', 'by', 'till', 'only',
  'sirf', 'सिर्फ', 'hona', 'होना', 'chahiye', 'चाहिए', 'kiya', 'kiye', 'किया', 'किए', 'किये', 'chesaru', 'చేశారు', 'చేసారు',
  'pannanga', 'பண்ணாங்க', 'give', 'de do', 'dijiye', 'दे दो', 'दीजिए',
  'ye', 'yeh', 'ise', 'ये', 'यह', 'इसे', 'idi', 'ఇది', 'దీన్ని', 'idhai', 'இதை', 'இத',
  'kaadu', 'కాదు', 'చేయండి', 'చెయ్యండి', 'cheyandi', 'cheyyi', 'ante', 'అంటే', 'ki', 'కి', 'lo', 'లో', 'varaku', 'వరకు',
  'ga', 'గా', 'undali', 'ఉండాలి',
  'illa', 'illai', 'இல்ல', 'இல்லை', 'பண்ணுங்க', 'pannunga', 'pannu', 'பண்ணு', 'ku', 'la', 'ல', 'kulla', 'குள்ள'];
// "add fall", "fall bhi", "plus pico", "ఫాల్ కూడా", "ஃபால் கூட"
export const ADD_WORDS = ['add', 'plus', 'also', 'and', 'more', 'another', 'extra', 'bhi', 'aur', 'jodo', 'भी', 'और', 'जोड़ो', 'kooda', 'kuda', 'inka',
  'కూడా', 'ఇంకా', 'ఇంకో', 'మరో', 'கூட', 'கூடவே', 'இன்னும்', 'இன்னொரு'];
// Said before an item to take it off ("no fall", "remove pico") or after it ("fall vaddu", "fall nahi", "ஃபால் வேண்டாம்")
export const REMOVE_BEFORE = ['no', 'remove', 'without', 'not', 'drop', 'hatao', 'हटाओ', 'बिना', 'bina'];
export const REMOVE_AFTER = ['nahi', 'nahin', 'mat', 'hatao', 'hata do', 'remove', 'vaddu', 'venda', 'vendam', 'nahi chahiye',
  'नहीं', 'मत', 'हटाओ', 'हटा दो', 'नहीं चाहिए', 'వద్దు', 'తీసేయండి', 'తీసేయి', 'வேண்டாம்', 'வேணாம்', 'எடுத்துடுங்க'];

// Said before a new customer's name and never part of it: "umm", "new customer", "Mrs", "అంటే".
// Asking for an order to be taken: "take / book / write an order", "order likho", "ఆర్డర్ రాయండి", "ஆர்டர் எழுதுங்க".
export const ORDER_VERBS = ['take', 'book', 'write', 'create', 'make', 'add', 'start', 'note', 'put', 'register', 'enter',
  'likho', 'likh', 'banao', 'bana', 'लिखो', 'लिख', 'बनाओ', 'बना',
  'rayandi', 'rayi', 'rasuko', 'teesuko', 'tisuko', 'teesukondi', 'రాయండి', 'రాయి', 'రాసుకో', 'రాసుకోండి', 'తీసుకో', 'తీసుకోండి',
  'ezhuthu', 'ezhudhu', 'edu', 'எழுது', 'எழுதுங்க', 'எடு', 'எடுங்க'];

export const NAME_FILLERS = ['umm', 'um', 'uh', 'hmm', 'ok', 'okay', 'so', 'please', 'i', 'new', 'customer', 'naya', 'nayi',
  // words about filling in the form, never a name: "new customer details enter చెయ్"
  'details', 'detail', 'enter', 'entry', 'info', 'information', 'data', 'basically', 'actually', 'chey', 'cheyi', 'చెయ్', 'చేయ్', 'చేయి', 'చేయండి', 'ఆ', 'ఈ',
  'mrs', 'mr', 'ms', 'miss', 'madam', 'mam', 'maam', 'sir', 'akka', 'amma', 'didi', 'behen', 'bhabhi', 'aunty', 'anna',
  'garu', 'gaaru', 'ji', 'for', 'kotha', 'kottha', 'pudhu', 'puthu', 'matlab', 'yani', 'ante', 'athavathu', 'the', 'a',
  'मतलब', 'यानी', 'नया', 'नई', 'नयी', 'ग्राहक', 'जी', 'दीदी', 'बहन', 'मैडम',
  'అంటే', 'కొత్త', 'కస్టమర్', 'గారు', 'గారికి', 'గారి', 'అక్క', 'అమ్మ', 'మేడం',
  'పేరు', 'వచ్చేసి', 'వచ్చింది', 'ఉంది', 'అయింది', 'అని', 'లో', 'కి', 'కు',
  'அதாவது', 'புதிய', 'புது', 'கஸ்டமர்', 'அக்கா', 'அம்மா', 'மேடம்',
  // Words asking for an order to be taken ("take a new order for Sarita") are never the customer's name.
  ...ORDER_VERBS, 'can', 'could', 'would', 'will', 'you', 'an', 'let', 'lets', 'us', 'me', 'one', 'another', 'name', 'named', 'naam'];
// Small English words left over around the items ("half a plate of idli more", "and one kilo of rice also",
// "no, make it one kilo", "change the price") are never taken for a new customer's name. Kept apart from
// the fillers above, which also decide where a sentence starts (a question starts on "is" or "how").
export const NOT_NAMES = ['of', 'and', 'or', 'no', 'not', 'more', 'also', 'too', 'with', 'to', 'in', 'on', 'at', 'is', 'are', 'was', 'it', 'its', 'this', 'that', 'these', 'those',
  'remove', 'removed', 'return', 'returned', 'returns', 'delete', 'deleted', 'drop', 'without', 'minus', 'less', 'hatao', 'hata',
  'change', 'give', 'gave', 'want', 'wants', 'wanted', 'need', 'needs', 'get', 'got', 'some', 'any', 'each', 'plus', 'then', 'now', 'just', 'only', 'extra',
  'here', 'there', 'my', 'your', 'his', 'her', 'their', 'our', 'we', 'he', 'she', 'they', 'them', 'him', 'yes', 'yeah', 'hello', 'hi', 'hey',
  'how', 'what', 'which', 'when', 'where', 'who', 'why', 'much', 'many', 'both', 'all', 'from', 'by', 'as', 'if', 'but', 'do', 'does', 'did', 'have', 'has', 'had',
  'be', 'been', 'am', 'sale', 'sell', 'sold', 'buy', 'bought', 'bring', 'send', 'pack', 'same', 'again', 'instead', 'about', 'table', 'price', 'rate', 'cost', 'costs',
  // what is said to close a sentence or to answer the read-back ("save the order", "go ahead", "done", "thank you"):
  // with a card open, such a word must never replace the customer's name
  'save', 'saved', 'done', 'thanks', 'thank', 'sorry', 'next', 'correct', 'right', 'wrong', 'fine', 'sure', 'stop', 'wait', 'ahead', 'go', 'finish', 'finished', 'enough',
  'bill', 'confirm', 'cancel', 'close', 'thats', 'bye', 'welcome', 'quick', 'quickly', 'fast', 'alright', 'nothing', 'else', 'over',
  // "sari" is okay in Kannada and Tamil, and a saree everywhere: said alone it is never somebody's name
  'sari', 'saris', 'saree', 'sarees', 'mat',
  'అంతే', 'చాలు', 'ధన్యవాదాలు', 'థాంక్స్', 'సేవ్', 'కరెక్ట్', 'సరే', 'ఓకే', 'ఆగు', 'ఆగండి', 'సారీ', 'చెయ్', 'చెయ్యి', 'చేసేయ్', 'చేసెయ్', 'చేసేయండి',
  'धन्यवाद', 'शुक्रिया', 'थैंक्स', 'सेव', 'सही', 'ठीक', 'ओके', 'रुको', 'रुकिए', 'सॉरी', 'इतना', 'ही', 'करो', 'कीजिए', 'करिए', 'दीजिये',
  'போதும்', 'நன்றி', 'தேங்க்ஸ்', 'சேவ்', 'சேமி', 'சரி', 'ஓகே', 'அவ்வளவுதான்', 'சாரி', 'செய்', 'பண்ணு', 'பண்ணுங்க', 'செய்யுங்க', 'செய்யுங்கள்', 'சேமிக்கவும்',
  'ಸಾಕು', 'ಅಷ್ಟೇ', 'ಧನ್ಯವಾದ', 'ಧನ್ಯವಾದಗಳು', 'ಥ್ಯಾಂಕ್ಸ್', 'ಸೇವ್', 'ಸರಿ', 'ಓಕೆ', 'ಸಾರಿ', 'ಮಾಡಿ', 'ಮಾಡು', 'ಉಳಿಸಿ', 'ಉಳಿಸು',
  // the same small words in the other four languages: "टेबल चार पर दो डोसा", "ఇంకా ఒక టీ", "இன்னும் ஒரு காபி"
  'पर', 'में', 'को', 'का', 'की', 'के', 'से', 'और', 'भी', 'ने', 'है', 'हैं', 'था', 'थी', 'यह', 'वह', 'ये', 'वो', 'साथ', 'बस', 'अब', 'फिर', 'तो', 'नहीं', 'हाँ', 'हां',
  'देना', 'दे', 'दीजिए', 'चाहिए', 'लेना', 'करना', 'कर', 'टेबल', 'दाम', 'भाव', 'कीमत', 'वाला', 'वाली', 'इसे', 'उसे', 'इसको', 'उसको', 'कितना', 'कितने', 'कितनी', 'क्या',
  'లో', 'తో', 'మరియు', 'కూడా', 'ఇంకా', 'ఇవ్వు', 'ఇవ్వండి', 'కావాలి', 'వద్దు', 'అవును', 'ఇది', 'అది', 'ఇప్పుడు', 'టేబుల్', 'ధర', 'ఎంత', 'ఏమిటి', 'చేయి', 'చేయండి',
  'மற்றும்', 'கூட', 'இன்னும்', 'வேண்டும்', 'வேணும்', 'கொடு', 'கொடுங்க', 'ஆமாம்', 'இல்லை', 'இது', 'அது', 'இப்போ', 'டேபிள்', 'மேசை', 'விலை', 'எவ்வளவு', 'என்ன',
  'ಮತ್ತು', 'ಕೂಡ', 'ಇನ್ನೂ', 'ಬೇಕು', 'ಕೊಡಿ', 'ಕೊಡು', 'ಹೌದು', 'ಇಲ್ಲ', 'ಇದು', 'ಅದು', 'ಈಗ', 'ಟೇಬಲ್', 'ಬೆಲೆ', 'ಎಷ್ಟು', 'ಏನು'];

// Months for "Dec 3", "पांच दिसंबर", "డిసెంబర్ ఐదు", "டிசம்பர் 5". Index 0 is January.
export const MONTHS = [
  ['january', 'jan', 'जनवरी', 'జనవరి', 'ஜனவரி'],
  ['february', 'feb', 'फरवरी', 'फ़रवरी', 'ఫిబ్రవరి', 'பிப்ரவரி'],
  ['march', 'mar', 'मार्च', 'మార్చి', 'மார்ச்'],
  ['april', 'apr', 'अप्रैल', 'ఏప్రిల్', 'ஏப்ரல்'],
  ['may', 'मई', 'మే', 'மே'],
  ['june', 'jun', 'जून', 'జూన్', 'ஜூன்'],
  ['july', 'jul', 'जुलाई', 'జూలై', 'జులై', 'ஜூலை'],
  ['august', 'aug', 'अगस्त', 'ఆగస్టు', 'ఆగస్ట్', 'ஆகஸ்ட்'],
  ['september', 'sep', 'sept', 'सितंबर', 'सितम्बर', 'సెప్టెంబర్', 'செப்டம்பர்'],
  ['october', 'oct', 'अक्टूबर', 'अक्तूबर', 'అక్టోబర్', 'அக்டோபர்'],
  ['november', 'nov', 'नवंबर', 'नवम्बर', 'నవంబర్', 'நவம்பர்'],
  ['december', 'dec', 'दिसंबर', 'दिसम्बर', 'డిసెంబర్', 'டிசம்பர்'],
];

// "in 3 days", "teen din baad", "3 రోజుల్లో", "3 நாளில்": a count of days from today.
export const DAYS_WORDS = ['days', 'day', 'din', 'दिन', 'రోజుల', 'రోజు', 'நாள', 'naal', 'rojulu', 'rojullo'];
export const AFTER_WORDS = ['baad', 'bad', 'later', 'after', 'mein', 'me', 'बाद', 'में', 'తర్వాత', 'లో', 'கழித்து', 'பிறகு'];

export const MEASURE_FIELDS = ['chest', 'waist', 'length', 'shoulder', 'sleeve', 'neck', 'hip', 'thigh', 'knee', 'bottom'];
export const STATUSES = ['received', 'cutting', 'stitching', 'ready', 'delivered', 'cancelled'];

// Relative days, checked longest phrase first so "day after tomorrow" wins over "tomorrow".
export const RELATIVE_DAYS = [
  { days: 2, words: ['day after tomorrow', 'parson', 'parso', 'parsoon', 'ellundi', 'nalai marunal', 'naalai marunaal',
    'परसों', 'ఎల్లుండి', 'நாளை மறுநாள்', 'நாளன்னைக்கு'] },
  { days: 7, words: ['next week', 'agle hafte', 'vachche vaaram', 'vache varam', 'adutha vaaram', 'adutha varam',
    'अगले हफ्ते', 'अगले हफ़्ते', 'వచ్చే వారం', 'அடுத்த வாரம'] },
  { days: 0, words: ['today', 'aaj', 'ivala', 'ivvala', 'eeroju', 'ee roju', 'inniki', 'innaikku', 'innikku', 'indru',
    'आज', 'ఈరోజు', 'ఈ రోజు', 'இன்று', 'இன்னைக்கு'] },
  { days: 1, words: ['tomorrow', 'kal', 'repu', 'naalai', 'nalai', 'naalaikku', 'nalaikku', 'naalaiku', 'nalaiku',
    'कल', 'రేపు', 'நாளை'] },
];

// Index 0 is Sunday, matching Date#getUTCDay.
export const WEEKDAYS = [
  ['sunday', 'ravivar', 'itvaar', 'itwar', 'aadivaaram', 'adivaram', 'nyayiru', 'रविवार', 'इतवार', 'ఆదివార', 'ஞாயிறு'],
  ['monday', 'somvar', 'somavaaram', 'somavaram', 'thingal', 'सोमवार', 'సోమవార', 'திங்கள'],
  ['tuesday', 'mangalvar', 'mangalavaaram', 'mangalavaram', 'sevvai', 'मंगलवार', 'మంగళవార', 'செவ்வாய'],
  ['wednesday', 'budhvar', 'budhavaaram', 'budhavaram', 'budhan', 'बुधवार', 'బుధవార', 'புதன'],
  ['thursday', 'guruvar', 'guruvaaram', 'guruvaram', 'viyazhan', 'गुरुवार', 'గురువార', 'வியாழ'],
  ['friday', 'shukravar', 'sukravaaram', 'sukravaram', 'shukravaram', 'velli', 'शुक्रवार', 'శుక్రవార', 'வெள்ளி'],
  ['saturday', 'shanivar', 'shanivaaram', 'shanivaram', 'sanivaram', 'शनिवार', 'శనివార', 'சனி'],
];

export const DATE_SUFFIX = ['th', 'st', 'nd', 'rd', 'tarikh', 'तारीख', 'तारीख़', 'తేదీ', 'తారీఖు', 'தேதி'];

// Number words. 'add' values are summed, 'hundred' and 'big' multiply what came before:
// "ఐదు వందల యాభై" = 5 × 100 + 50 = 550, "muppai nalugu" = 30 + 4 = 34.
// 'frac' words (saade, sawa, paune) change the number that follows: "saade teen sau" = 3.5 × 100.
const add = (pairs) => pairs.map(([w, v]) => [w, { type: 'add', v }]);
export const ENGLISH_UNITS = new Set(['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']);
export const ENGLISH_TENS = new Set(['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']);
export const NUMBER_WORDS = new Map([
  ...add([
    ['one', 1], ['two', 2], ['three', 3], ['four', 4], ['five', 5], ['six', 6], ['seven', 7], ['eight', 8], ['nine', 9],
    ['ten', 10], ['eleven', 11], ['twelve', 12], ['thirteen', 13], ['fourteen', 14], ['fifteen', 15], ['sixteen', 16],
    ['seventeen', 17], ['eighteen', 18], ['nineteen', 19], ['twenty', 20], ['thirty', 30], ['forty', 40], ['fifty', 50],
    ['sixty', 60], ['seventy', 70], ['eighty', 80], ['ninety', 90],
    // Romanised Hindi ("saath" is left out: it also means "with")
    ['ek', 1], ['do', 2], ['teen', 3], ['char', 4], ['chaar', 4], ['paanch', 5], ['panch', 5], ['chhe', 6], ['chhah', 6],
    ['saat', 7], ['aath', 8], ['nau', 9], ['das', 10], ['gyarah', 11], ['barah', 12], ['baarah', 12], ['terah', 13],
    ['chaudah', 14], ['pandrah', 15], ['pandra', 15], ['solah', 16], ['satrah', 17], ['atharah', 18], ['unnis', 19],
    ['bees', 20], ['ikkees', 21], ['bais', 22], ['baees', 22], ['teis', 23], ['chaubees', 24], ['pachees', 25],
    ['pachchees', 25], ['chhabbees', 26], ['sattaees', 27], ['athaees', 28], ['atthaees', 28], ['untees', 29],
    ['tees', 30], ['iktees', 31], ['battees', 32], ['batees', 32], ['taintees', 33], ['tetees', 33], ['chauntees', 34],
    ['chautees', 34], ['paintees', 35], ['pentees', 35], ['chhattees', 36], ['chattees', 36], ['saintees', 37],
    ['adtees', 38], ['artees', 38], ['untalees', 39], ['chalees', 40], ['chalis', 40], ['chaalis', 40], ['chaalees', 40],
    ['iktalees', 41], ['bayalees', 42], ['taintalees', 43], ['chavalees', 44], ['paintalees', 45],
    ['pachaas', 50], ['pachas', 50], ['sattar', 70], ['assi', 80], ['nabbe', 90],
    // The spellings people type and recognisers write: "dus kilo aata", "chhe blouse", "pachpan rupaye"
    // ("saath" and "sath" stay out: they are "with"; "saat" is 7)
    ['dus', 10], ['dush', 10], ['dass', 10], ['chah', 6], ['cheh', 6], ['chhey', 6], ['aat', 8], ['nav', 9], ['gyaara', 11], ['baara', 12],
    ['chauda', 14], ['sola', 16], ['satra', 17], ['athara', 18], ['unnees', 19], ['pachis', 25], ['battis', 32], ['paintis', 35],
    ['chalish', 40], ['satar', 70], ['navve', 90],
    ['ikyavan', 51], ['bavan', 52], ['tirpan', 53], ['chauvan', 54], ['pachpan', 55], ['chhappan', 56], ['sattavan', 57], ['atthavan', 58], ['unsath', 59],
    ['iksath', 61], ['basath', 62], ['tirsath', 63], ['chausath', 64], ['painsath', 65], ['chhiyasath', 66], ['sadsath', 67], ['adsath', 68], ['unhattar', 69],
    ['ikhattar', 71], ['bahattar', 72], ['tihattar', 73], ['chauhattar', 74], ['pachhattar', 75], ['pachattar', 75], ['chhihattar', 76], ['sattattar', 77], ['athhattar', 78], ['unyasi', 79],
    ['ikyasi', 81], ['bayasi', 82], ['tirasi', 83], ['chaurasi', 84], ['pachasi', 85], ['chhiyasi', 86], ['sattasi', 87], ['atthasi', 88], ['navasi', 89],
    ['ikyanve', 91], ['banve', 92], ['tiranve', 93], ['chauranve', 94], ['pachanve', 95], ['chhiyanve', 96], ['sattanve', 97], ['atthanve', 98], ['ninyanve', 99],
    ['dedh', 1.5], ['dedhh', 1.5], ['dhai', 2.5], ['dhaai', 2.5], ['adhai', 2.5],
    // Romanised Telugu
    ['okati', 1], ['oka', 1], ['rendu', 2], ['moodu', 3], ['mudu', 3], ['naalugu', 4], ['nalugu', 4], ['aidu', 5],
    ['aidhu', 5], ['ayidu', 5], ['aaru', 6], ['eedu', 7], ['enimidi', 8], ['tommidi', 9], ['padi', 10],
    ['padakondu', 11], ['pannendu', 12], ['padamoodu', 13], ['padnaalugu', 14], ['padihenu', 15], ['padahaaru', 16],
    ['padihedu', 17], ['paddenimidi', 18], ['pandommidi', 19], ['iravai', 20], ['muppai', 30], ['nalabhai', 40],
    ['nalabai', 40], ['yabhai', 50], ['yaabhai', 50], ['yabai', 50], ['aravai', 60], ['debbai', 70], ['enabhai', 80],
    ['tombhai', 90],
    ['okka', 1], ['yedu', 7], ['yenimidi', 8], ['thommidi', 9], ['padhi', 10], ['iruvai', 20], ['thombhai', 90], ['tombai', 90],
    // Romanised Tamil
    ['onnu', 1], ['oru', 1], ['moonu', 3], ['munu', 3], ['naalu', 4], ['nalu', 4], ['anju', 5], ['ainthu', 5],
    ['ezhu', 7], ['ettu', 8], ['onbadhu', 9], ['ombodhu', 9], ['pathu', 10], ['patthu', 10], ['irubathu', 20],
    ['muppathu', 30], ['naarpathu', 40], ['aimbathu', 50],
    ['onbathu', 9], ['ombathu', 9], ['irubadhu', 20], ['muppadhu', 30], ['naappadhu', 40], ['narpadhu', 40], ['ambadhu', 50], ['aimbadhu', 50],
    ['arubadhu', 60], ['ezhubadhu', 70], ['enbadhu', 80],
    // Romanised Tamil teens, tens and the forms tens take before another number ("muppathi aaru" = 36)
    ['pathinonnu', 11], ['pannendu', 12], ['panirendu', 12], ['pathimoonu', 13], ['pathinaalu', 14], ['pathinanju', 15],
    ['pathinaaru', 16], ['pathinezhu', 17], ['pathinettu', 18], ['pathonbathu', 19],
    ['irubathi', 20], ['irupathu', 20], ['irupathi', 20], ['muppathi', 30], ['mupathu', 30], ['mupathi', 30],
    ['naarpathi', 40], ['narpathu', 40], ['narpathi', 40], ['aimbathi', 50], ['ambathu', 50], ['ambathi', 50],
    ['arubathu', 60], ['arubathi', 60], ['ezhubathu', 70], ['ezhubathi', 70], ['enbathu', 80], ['enbathi', 80],
    ['thonnooru', 90], ['thonnootri', 90], ['naangu', 4], ['moondru', 3], ['irandu', 2], ['onru', 1],
    ['irunooru', 200], ['munnooru', 300], ['naanooru', 400],
    ['ainooru', 500], ['anjooru', 500], ['arunooru', 600], ['ezhunooru', 700], ['ennooru', 800], ['thollayiram', 900],
    // Hindi
    ['एक', 1], ['दो', 2], ['तीन', 3], ['चार', 4], ['पांच', 5], ['पाँच', 5], ['छह', 6], ['छः', 6], ['छे', 6], ['सात', 7],
    ['आठ', 8], ['नौ', 9], ['दस', 10], ['ग्यारह', 11], ['बारह', 12], ['तेरह', 13], ['चौदह', 14], ['पंद्रह', 15], ['पन्द्रह', 15],
    ['सोलह', 16], ['सत्रह', 17], ['अठारह', 18], ['उन्नीस', 19], ['बीस', 20], ['इक्कीस', 21], ['बाईस', 22], ['तेईस', 23],
    ['चौबीस', 24], ['पच्चीस', 25], ['छब्बीस', 26], ['सत्ताईस', 27], ['अट्ठाईस', 28], ['उनतीस', 29], ['तीस', 30],
    ['इकतीस', 31], ['बत्तीस', 32], ['तैंतीस', 33], ['चौंतीस', 34], ['पैंतीस', 35], ['छत्तीस', 36], ['सैंतीस', 37],
    ['अड़तीस', 38], ['उनतालीस', 39], ['चालीस', 40], ['इकतालीस', 41], ['बयालीस', 42], ['तैंतालीस', 43], ['चवालीस', 44],
    ['पैंतालीस', 45], ['पचास', 50], ['साठ', 60], ['सत्तर', 70], ['अस्सी', 80], ['नब्बे', 90], ['छ', 6],
    ['इक्यावन', 51], ['बावन', 52], ['तिरपन', 53], ['चौवन', 54], ['पचपन', 55], ['छप्पन', 56], ['सत्तावन', 57], ['अट्ठावन', 58], ['उनसठ', 59],
    ['इकसठ', 61], ['बासठ', 62], ['तिरसठ', 63], ['चौंसठ', 64], ['पैंसठ', 65], ['छियासठ', 66], ['सड़सठ', 67], ['अड़सठ', 68], ['उनहत्तर', 69],
    ['इकहत्तर', 71], ['बहत्तर', 72], ['तिहत्तर', 73], ['चौहत्तर', 74], ['पचहत्तर', 75], ['छिहत्तर', 76], ['सतहत्तर', 77], ['अठहत्तर', 78], ['उनासी', 79],
    ['इक्यासी', 81], ['बयासी', 82], ['तिरासी', 83], ['चौरासी', 84], ['पचासी', 85], ['छियासी', 86], ['सतासी', 87], ['अठासी', 88], ['नवासी', 89],
    ['इक्यानवे', 91], ['बानवे', 92], ['तिरानवे', 93], ['चौरानवे', 94], ['पचानवे', 95], ['छियानवे', 96], ['सत्तानवे', 97], ['अट्ठानवे', 98], ['निन्यानवे', 99],
    ['डेढ़', 1.5], ['डेढ', 1.5], ['ढाई', 2.5], ['अढ़ाई', 2.5],
    // Telugu
    ['ఒకటి', 1], ['ఒక', 1], ['రెండు', 2], ['మూడు', 3], ['నాలుగు', 4], ['ఐదు', 5], ['అయిదు', 5], ['ఆరు', 6], ['ఏడు', 7],
    ['ఎనిమిది', 8], ['తొమ్మిది', 9], ['పది', 10], ['పదకొండు', 11], ['పన్నెండు', 12], ['పదమూడు', 13], ['పద్నాలుగు', 14],
    ['పదిహేను', 15], ['పదహారు', 16], ['పదిహేడు', 17], ['పద్దెనిమిది', 18], ['పందొమ్మిది', 19], ['ఇరవై', 20],
    ['ముప్పై', 30], ['నలభై', 40], ['యాభై', 50], ['అరవై', 60], ['డెబ్బై', 70], ['ఎనభై', 80], ['తొంభై', 90],
    ['రెండొందలు', 200], ['మూడొందలు', 300], ['నాలుగొందలు', 400], ['ఐదొందలు', 500], ['ఆరొందలు', 600],
    ['ఏడొందలు', 700], ['ఎనిమిదొందలు', 800], ['తొమ్మిదొందలు', 900],
    ['ఒక్క', 1], ['ఒక్కటి', 1], ['ఏబై', 50], ['యాబై', 50],
    // Tamil
    ['ஒன்று', 1], ['ஒரு', 1], ['இரண்டு', 2], ['ரெண்டு', 2], ['மூன்று', 3], ['மூணு', 3], ['நான்கு', 4], ['நாலு', 4],
    ['ஐந்து', 5], ['அஞ்சு', 5], ['ஆறு', 6], ['ஏழு', 7], ['எட்டு', 8], ['ஒன்பது', 9], ['பத்து', 10],
    ['இருபது', 20], ['இருபத்து', 20], ['முப்பது', 30], ['முப்பத்து', 30], ['நாற்பது', 40], ['நாற்பத்து', 40],
    ['ஐம்பது', 50], ['ஐம்பத்து', 50], ['அறுபது', 60], ['எழுபது', 70], ['எண்பது', 80], ['தொண்ணூறு', 90],
    ['இருநூறு', 200], ['முந்நூறு', 300], ['நானூறு', 400], ['ஐந்நூறு', 500], ['அறுநூறு', 600], ['எழுநூறு', 700],
    ['எண்ணூறு', 800], ['தொள்ளாயிரம்', 900],
    ['ஒண்ணு', 1], ['ஒன்னு', 1], ['அம்பது', 50],
    // Tamil numbers change form when another number follows: "இருநூற்று ஐம்பது" = 250, "முப்பத்தி நான்கு" = 34
    ['பதினொன்று', 11], ['பன்னிரண்டு', 12], ['பதிமூன்று', 13], ['பதினான்கு', 14], ['பதினைந்து', 15], ['பதினாறு', 16],
    ['பதினேழு', 17], ['பதினெட்டு', 18], ['பத்தொன்பது', 19],
    ['இருபத்தி', 20], ['முப்பத்தி', 30], ['நாற்பத்தி', 40], ['ஐம்பத்தி', 50], ['அறுபத்து', 60], ['அறுபத்தி', 60],
    ['எழுபத்து', 70], ['எழுபத்தி', 70], ['எண்பத்து', 80], ['எண்பத்தி', 80], ['தொண்ணூற்று', 90],
    ['ஐநூறு', 500], ['இருநூற்று', 200], ['முந்நூற்று', 300], ['நானூற்று', 400], ['ஐந்நூற்று', 500], ['ஐநூற்று', 500],
    ['அறுநூற்று', 600], ['எழுநூற்று', 700], ['எண்ணூற்று', 800], ['தொள்ளாயிரத்து', 900],
    ['இரண்டாயிரம்', 2000], ['ரெண்டாயிரம்', 2000], ['இரண்டாயிரத்து', 2000], ['ரெண்டாயிரத்து', 2000],
    ['மூவாயிரம்', 3000], ['மூவாயிரத்து', 3000], ['நாலாயிரம்', 4000], ['ஐயாயிரம்', 5000], ['பத்தாயிரம்', 10000],
  ]),
  ...['hundred', 'sau', 'सौ', 'vanda', 'vandalu', 'vandala', 'nooru', 'వంద', 'వందలు', 'వందల', 'నూరు', 'நூறு', 'நூற்று']
    .map((w) => [w, { type: 'hundred' }]),
  ...['thousand', 'hazaar', 'hazar', 'hajar', 'veyyi', 'velu', 'vela', 'aayiram', 'ayiram',
    'हज़ार', 'हजार', 'వెయ్యి', 'వేలు', 'వేల', 'ஆயிரம்', 'ஆயிரத்து'].map((w) => [w, { type: 'big', v: 1000 }]),
  ...['lakh', 'lakhs', 'lac', 'lacs', 'लाख', 'లక్ష', 'లక్షలు', 'లక్షల', 'லட்சம்', 'லட்சத்து'].map((w) => [w, { type: 'big', v: 100000 }]),
  // saade = and a half, sawa = and a quarter, paune = less a quarter
  ...[['saade', 0.5], ['sade', 0.5], ['saadhe', 0.5], ['साढ़े', 0.5], ['साढे', 0.5], ['sawa', 0.25], ['सवा', 0.25],
    ['paune', -0.25], ['पौने', -0.25]].map(([w, v]) => [w, { type: 'frac', v }]),
].map(([w, v]) => [w.normalize('NFC'), v]));

// Endings that add a half: Telugu "నాలుగున్నర" and Tamil "நான்கரை" are both four and a half.
export const HALF_ENDINGS = [{ end: 'న్నర', add: '' }, { end: 'nnara', add: '' }, { end: 'ரை', add: 'ு' },
  { end: 'arai', add: 'u' }]; // romanised Tamil "naalarai" = naalu + arai

// ---------------------------------------------------------------------------------------------
// Kannada. Like Telugu and Tamil, Kannada entries are stems matched at the start of a word, because
// Kannada adds endings: ಬ್ಲೌಸ matches ಬ್ಲೌಸ್ and ಬ್ಲೌಸ್‌ಗಳು. Kept together here so the language can be
// read (and corrected) in one place; the words join the same lists as the other languages.
const KANNADA = {
  question: ['ಎಷ್ಟು', 'ಏನು', 'ಯಾವ', 'ಯಾರು', 'ಯಾವಾಗ', 'eshtu', 'estu', 'yenu', 'yaava', 'yaavaga', 'yavaga'],
  owe: ['ಬಾಕಿ', 'ಉಳಿದ'],
  collection: ['ಕಲೆಕ್ಷನ', 'ವಸೂಲ', 'ಆದಾಯ', 'ದುಡ್ಡು', 'ಬಂತು', 'ಬಂದಿದೆ', 'bantu', 'banthu', 'bandide'],
  advance: ['ಅಡ್ವಾನ್ಸ', 'ಮುಂಗಡ'],
  paid: ['ಕಟ್ಟಿದ', 'ಕಟ್ಟಿದ್ದ', 'ಕೊಟ್ಟರು', 'ಕೊಟ್ಟಿದ್ದ', 'ಕೊಟ್ಟಳು', 'ಕೊಟ್ಟನು', 'ಪಾವತಿ', 'ಪೇಮೆಂಟ',
    'kottaru', 'kottidare', 'kottidaare', 'kattidaru', 'kattidare', 'kattidaare'],
  currency: ['ರೂಪಾಯ'],
  cash: ['ಕ್ಯಾಶ', 'ನಗದು'],
  upi: ['ಯುಪಿಐ', 'ಯೂಪಿಐ', 'ಗೂಗಲ್ ಪೇ', 'ಫೋನ್ ಪೇ', 'ಫೋನ್ಪೇ', 'ಜಿಪೇ', 'ಜಿ ಪೇ', 'ಪೇಟಿಎಂ'],
  card: ['ಕಾರ್ಡ'],
  cm: ['ಸೆಂಟಿಮೀಟರ', 'ಸೆಂಟಿ ಮೀಟರ'],
  order: ['ಆರ್ಡರ'],
  full: ['ಪೂರ್ತಿ', 'ಒಟ್ಟು', 'ಪೂರಾ'],
  phone: ['ಫೋನ', 'ನಂಬರ'],
  cutting: ['ಕಟಿಂಗ', 'ಕಟ್ಟಿಂಗ'],
  // "ಹೊಲಿಯಬೇಕು" (has to be stitched) is how an order is placed, so only the ongoing forms are here.
  stitching: ['ಹೊಲಿಗೆ', 'ಹೊಲಿಯುತ್ತ', 'ಹೊಲಿತಾ', 'ಸ್ಟಿಚಿಂಗ'],
  ready: ['ರೆಡಿ', 'ಸಿದ್ಧ', 'ತಯಾರ'],
  delivered: ['ಡೆಲಿವರ', 'ತಗೊಂಡು ಹೋ', 'ತೆಗೆದುಕೊಂಡು ಹೋ', 'ಕೊಟ್ಟಾಯ್ತು', 'delivery aaytu', 'delivery aytu', 'delivery aagide', 'delivery agide'],
  askEnding: ['ಆಯ್ತಾ', 'ಆಗಿದೆಯಾ', 'ಆಗಿದ್ಯಾ', 'aayta', 'aaytha', 'aytha'],
  cancelled: ['ಕ್ಯಾನ್ಸಲ', 'ರದ್ದು'],
  chest: ['ಎದೆ', 'ಚೆಸ್ಟ', 'ede'],
  waist: ['ಸೊಂಟ', 'sonta'],
  length: ['ಉದ್ದ', 'ಲೆಂಥ', 'udda'],
  shoulder: ['ಭುಜ', 'ಶೋಲ್ಡರ', 'bhuja'],
  sleeve: ['ತೋಳ', 'ಸ್ಲೀವ', 'ಕೈ ಉದ್ದ', 'tolu', 'tholu'],
  neck: ['ಕುತ್ತಿಗೆ', 'ಕತ್ತು', 'ಕಾಲರ', 'ನೆಕ್', 'kuttige'],
  hip: ['ಹಿಪ', 'ಸೀಟ'],
  thigh: ['ತೊಡೆ'],
  knee: ['ಮೊಣಕಾಲ', 'ಮಂಡಿ'],
  bottom: ['ಬಾಟಮ', 'ಮೊಹರಿ'],
  measureWord: ['ಅಳತೆ', 'alate', 'alathe'],
  whoWord: ['ಯಾರು', 'ಯಾರ', 'ಯಾರ್ಯಾರು', 'yaara'],
  money: ['ದುಡ್ಡು', 'ಕಾಸು', 'ರೊಕ್ಕ', 'duddu'],
  oweVerb: ['ಕೊಡಬೇಕು', 'kodabeku'],
  owePhrase: ['ಕಟ್ಟಬೇಕು', 'ಕೊಡಬೇಕಿದೆ', 'kattabeku'],
  discountWord: ['ಕಡಿಮೆ', 'ಡಿಸ್ಕೌಂಟ', 'ರಿಯಾಯಿತಿ', 'kadime'],
  finalWord: ['ಫೈನಲ', 'ಟೋಟಲ'],
  trialWord: ['ಟ್ರಯಲ', 'ಟ್ರೈಲ', 'ಫಿಟ್ಟಿಂಗ'],
  repeat: ['ಹೋದ ಸಲದ ಹಾಗೆ', 'ಹೋದ ಸಲದಂತೆ', 'ಕಳೆದ ಸಲದ ಹಾಗೆ', 'ಕಳೆದ ಬಾರಿಯಂತೆ', 'ಮೊದಲಿನ ಹಾಗೆ', 'hoda salada haage', 'hoda salada hage', 'modalina haage'],
  showWord: ['ತೋರಿಸ', 'ತೆರೆಯ', 'torisu', 'thorisu', 'torisi', 'thorisi'],
  homePage: ['ಹೋಮ'],
  counterPage: ['ಕೌಂಟರ'],
  customersPage: ['ಕಸ್ಟಮರ್ಸ', 'ಕಸ್ಟಮರ್ಗಳು', 'ಗ್ರಾಹಕರು'],
  pricesPage: ['ಬೆಲೆ', 'ರೇಟ'],
  settingsPage: ['ಸೆಟ್ಟಿಂಗ'],
  lateWord: ['ಲೇಟ', 'ತಡವಾ', 'tadavagi'],
  progressWord: ['ನಡೆಯುತ್ತಿರುವ'],
  sendWord: ['ಕಳುಹಿಸ', 'ಕಳಿಸ', 'kalisu', 'kalsu', 'kaluhisu'],
  billWord: ['ಬಿಲ', 'ರಸೀದಿ', 'ವಾಟ್ಸಾಪ', 'ಲಿಂಕ'],
  periodWeek: ['ಈ ವಾರ', 'ee vaara', 'ee vara'],
  periodMonth: ['ಈ ತಿಂಗಳ', 'ee tingalu', 'ee thingalu', 'ee tingala'],
  periodYesterday: ['ನಿನ್ನೆ', 'ninne'],
  allTime: ['ಇಲ್ಲಿಯವರೆಗ', 'ಇದುವರೆಗ', 'illiyavaregu'],
  // Kannada asks both "how many" and "how much" with ಎಷ್ಟು
  howMuch: ['ಎಷ್ಟು', 'eshtu', 'estu'],
  // 'staff' is what every other kind of shop calls its tailors
  tailorWord: ['ಟೈಲರ', 'ದರ್ಜಿ', 'ಸಿಬ್ಬಂದಿ', 'staff', 'staff member', 'स्टाफ', 'సిబ్బంది', 'பணியாளர'],
  workWord: ['ಕೆಲಸ', 'kelasa'],
  topWord: ['ಹೆಚ್ಚು', 'ಜಾಸ್ತಿ', 'ಅತಿ ಹೆಚ್ಚು', 'ಒಳ್ಳೆಯ ಕಸ್ಟಮರ'],
  historyWord: ['ಹಳೆಯ', 'ಹಳೇ', 'ಹಿಂದಿನ', 'haleya', 'hale'],
  whenWord: ['ಯಾವಾಗ', 'yaavaga', 'yavaga'],
  notPicked: ['ತಗೊಂಡು ಹೋಗಿಲ್ಲ', 'ತೆಗೆದುಕೊಂಡು ಹೋಗಿಲ್ಲ', 'ತೆಗೆದುಕೊಂಡಿಲ್ಲ', 'ತಗೊಂಡಿಲ್ಲ', 'tagondilla'],
  whereWord: ['ಎಲ್ಲಿ', 'elli'],
  inHand: ['ಕೈಯಲ್ಲಿ', 'kaiyalli'],
};
for (const [key, words] of Object.entries(KANNADA)) KEYWORDS[key].push(...words);

CORRECTIONS.push('ಅಲ್ಲ ಅಲ್ಲ', 'ಇಲ್ಲ ಇಲ್ಲ', 'ಅಲ್ಲ', 'ಇಲ್ಲ', 'ಅಂದರೆ', 'alla alla', 'alla');
AMEND_FILLERS.push('ಅಲ್ಲ', 'ಇಲ್ಲ', 'ಮಾಡಿ', 'ಮಾಡು', 'ಅಂದರೆ', 'ಇದು', 'ಇದನ್ನು', 'ವರೆಗೆ', 'ಇರಬೇಕು', 'ಆಗಬೇಕು', 'alla', 'maadi', 'andre');
ADD_WORDS.push('ಕೂಡ', 'ಸಹ', 'ಇನ್ನೂ', 'ಮತ್ತು', 'mattu', 'saha');
REMOVE_AFTER.push('ಬೇಡ', 'ತೆಗೆಯಿರಿ', 'ತೆಗೆದುಬಿಡಿ', 'beda', 'bedi');
const KANNADA_ORDER_VERBS = ['ಬರೆಯಿರಿ', 'ಬರೆ', 'ಬರ್ಕೊಳ್ಳಿ', 'ಬರೆದುಕೊಳ್ಳಿ', 'ತಗೊಳ್ಳಿ', 'ತೆಗೆದುಕೊಳ್ಳಿ', 'bareyiri', 'barkolli', 'tagolli'];
ORDER_VERBS.push(...KANNADA_ORDER_VERBS);
NAME_FILLERS.push('ಅಂದರೆ', 'ಹೊಸ', 'ಕಸ್ಟಮರ್', 'ಗ್ರಾಹಕ', 'ಅವರು', 'ಅವರಿಗೆ', 'ಅವರ', 'ಅಕ್ಕ', 'ಅಮ್ಮ', 'ಮೇಡಂ', 'ಹೆಸರು', 'ಅಂತ',
  'ಇದೆ', 'ಆಯ್ತು', 'ಆಗಿದೆ', 'ಗೆ', 'hosa', 'avaru', 'avarige', 'hesaru', ...KANNADA_ORDER_VERBS);

[['ಜನವರಿ'], ['ಫೆಬ್ರವರಿ', 'ಫೆಬ್ರುವರಿ'], ['ಮಾರ್ಚ್'], ['ಏಪ್ರಿಲ್'], ['ಮೇ'], ['ಜೂನ್'], ['ಜುಲೈ', 'ಜೂಲೈ'], ['ಆಗಸ್ಟ್'],
  ['ಸೆಪ್ಟೆಂಬರ್'], ['ಅಕ್ಟೋಬರ್'], ['ನವೆಂಬರ್'], ['ಡಿಸೆಂಬರ್']].forEach((words, m) => MONTHS[m].push(...words));
DAYS_WORDS.push('ದಿನ', 'dina', 'dinagalu');
AFTER_WORDS.push('ನಂತರ', 'ಆಮೇಲೆ', 'ಬಿಟ್ಟು');
const kannadaDay = (days, words) => RELATIVE_DAYS.find((r) => r.days === days).words.push(...words);
kannadaDay(2, ['ನಾಡಿದ್ದು', 'naadiddu', 'nadiddu']);
kannadaDay(7, ['ಮುಂದಿನ ವಾರ', 'mundina vaara', 'mundina vara']);
kannadaDay(0, ['ಇಂದು', 'ಇವತ್ತು', 'ಈ ದಿನ', 'ivattu', 'ivathu']);
kannadaDay(1, ['ನಾಳೆ', 'naale']);
[['ಭಾನುವಾರ', 'ರವಿವಾರ', 'bhanuvara', 'bhaanuvaara'], ['ಸೋಮವಾರ', 'somavara', 'somavaara'], ['ಮಂಗಳವಾರ', 'mangalavara', 'mangalavaara'],
  ['ಬುಧವಾರ', 'budhavara', 'budhavaara'], ['ಗುರುವಾರ', 'guruvara', 'guruvaara'], ['ಶುಕ್ರವಾರ', 'shukravara', 'shukravaara', 'sukravara'],
  ['ಶನಿವಾರ', 'shanivara', 'shanivaara']].forEach((words, d) => WEEKDAYS[d].push(...words));
DATE_SUFFIX.push('ತಾರೀಖು', 'ತಾರೀಕು', 'ದಿನಾಂಕ');

// Kannada numbers. Tens and units are said as one word ("ಇಪ್ಪತ್ತೈದು" = 25, "ಮೂವತ್ತನಾಲ್ಕು" = 34), so those are built here.
const kannadaNumber = (w, v, type = 'add') => NUMBER_WORDS.set(w.normalize('NFC'), type === 'hundred' ? { type } : { type, v });
[['ಒಂದು', 1], ['ಎರಡು', 2], ['ಮೂರು', 3], ['ನಾಲ್ಕು', 4], ['ಐದು', 5], ['ಆರು', 6], ['ಏಳು', 7], ['ಎಂಟು', 8], ['ಒಂಬತ್ತು', 9], ['ಹತ್ತು', 10],
  ['ಹನ್ನೊಂದು', 11], ['ಹನ್ನೆರಡು', 12], ['ಹದಿಮೂರು', 13], ['ಹದಿನಾಲ್ಕು', 14], ['ಹದಿನೈದು', 15], ['ಹದಿನಾರು', 16], ['ಹದಿನೇಳು', 17],
  ['ಹದಿನೆಂಟು', 18], ['ಹತ್ತೊಂಬತ್ತು', 19], ['ಇಪ್ಪತ್ತು', 20], ['ಮೂವತ್ತು', 30], ['ನಲವತ್ತು', 40], ['ಐವತ್ತು', 50], ['ಅರವತ್ತು', 60],
  ['ಎಪ್ಪತ್ತು', 70], ['ಎಂಬತ್ತು', 80], ['ತೊಂಬತ್ತು', 90],
  ['ಇನ್ನೂರು', 200], ['ಮುನ್ನೂರು', 300], ['ನಾನೂರು', 400], ['ಐನೂರು', 500], ['ಆರುನೂರು', 600], ['ಏಳುನೂರು', 700], ['ಎಂಟುನೂರು', 800],
  ['ಒಂಬೈನೂರು', 900], ['ಇನ್ನೂರ', 200], ['ಮುನ್ನೂರ', 300], ['ನಾನೂರ', 400], ['ಐನೂರ', 500], ['ಆರುನೂರ', 600], ['ಏಳುನೂರ', 700],
  ['ಎಂಟುನೂರ', 800], ['ಒಂಬೈನೂರ', 900],
  // Romanised Kannada ("aidu" and "aaru" are the same words as in Telugu, and are there already)
  ['ondu', 1], ['eradu', 2], ['yeradu', 2], ['mooru', 3], ['muru', 3], ['nalku', 4], ['naalku', 4], ['elu', 7], ['yelu', 7],
  ['entu', 8], ['yentu', 8], ['ombattu', 9], ['ombatthu', 9], ['hattu', 10], ['hatthu', 10], ['hannondu', 11], ['hanneradu', 12],
  ['ippattu', 20], ['ippatthu', 20], ['moovattu', 30], ['muvattu', 30], ['nalavattu', 40], ['aivattu', 50], ['aravattu', 60],
  ['eppattu', 70], ['embattu', 80], ['tombattu', 90],
].forEach(([w, v]) => kannadaNumber(w, v));
{
  const tens = [['ಇಪ್ಪತ್', 20], ['ಮೂವತ್', 30], ['ನಲವತ್', 40], ['ಐವತ್', 50], ['ಅರವತ್', 60], ['ಎಪ್ಪತ್', 70], ['ಎಂಬತ್', 80], ['ತೊಂಬತ್', 90]];
  // The unit joins the ten's last consonant as a vowel sign (…ತ್ + ತ + ೈದು), or follows it whole (…ತ್ತ + ಮೂರು, …ತ್ + ಮೂರು).
  const joined = [['ೊಂದು', 1], ['ೆರಡು', 2], ['ೈದು', 5], ['ಾರು', 6], ['ೇಳು', 7], ['ೆಂಟು', 8], ['ೊಂಬತ್ತು', 9]];
  const whole = [['ಮೂರು', 3], ['ನಾಲ್ಕು', 4]];
  for (const [ten, t] of tens) {
    for (const [unit, u] of joined) kannadaNumber(`${ten}ತ${unit}`, t + u);
    for (const [unit, u] of whole) { kannadaNumber(`${ten}ತ${unit}`, t + u); kannadaNumber(`${ten}${unit}`, t + u); }
  }
}
for (const w of ['ನೂರು', 'ನೂರ', 'ನೂರಾ']) kannadaNumber(w, 0, 'hundred');
for (const w of ['ಸಾವಿರ', 'ಸಾವಿರದ', 'savira', 'saavira']) kannadaNumber(w, 1000, 'big');
for (const w of ['ಲಕ್ಷ', 'ಲಕ್ಷದ']) kannadaNumber(w, 100000, 'big');
// "ಎರಡೂವರೆ" = two and a half, "ಒಂದೂವರೆ" = one and a half
HALF_ENDINGS.push({ end: 'ೂವರೆ', add: 'ು' });

// ---------------------------------------------------------------------------------------------
// Numbers in the languages the model reads first (Bengali, Marathi, Gujarati, Malayalam, Punjabi, Odia). The
// rules do not read whole sentences in these yet, but a count must never be taken for a customer's name
// ("দুই কেজি চাল" is two kilos of rice for a walk-in, not a sale to "দুই"), and money said in them must be money.
{
  const set = (w, v, type = 'add') => NUMBER_WORDS.set(w.normalize('NFC'), type === 'hundred' ? { type } : { type, v });
  const units = {
    bn: [['এক', 1], ['একটা', 1], ['একটি', 1], ['দুই', 2], ['দুটো', 2], ['দুটি', 2], ['তিন', 3], ['তিনটে', 3], ['তিনটা', 3], ['চার', 4], ['চারটে', 4],
      ['পাঁচ', 5], ['পাঁচটা', 5], ['ছয়', 6], ['সাত', 7], ['আট', 8], ['নয়', 9], ['দশ', 10], ['পঞ্চাশ', 50],
      ['একশো', 100], ['দুশো', 200], ['তিনশো', 300], ['চারশো', 400], ['পাঁচশো', 500], ['ছশো', 600], ['সাতশো', 700], ['আটশো', 800], ['নশো', 900]],
    mr: [['दोन', 2], ['पाच', 5], ['सहा', 6], ['नऊ', 9], ['दहा', 10], ['पन्नास', 50], ['शंभर', 100],
      ['दोनशे', 200], ['तीनशे', 300], ['चारशे', 400], ['पाचशे', 500], ['सहाशे', 600], ['सातशे', 700], ['आठशे', 800], ['नऊशे', 900]],
    gu: [['એક', 1], ['બે', 2], ['ત્રણ', 3], ['ચાર', 4], ['પાંચ', 5], ['છ', 6], ['સાત', 7], ['આઠ', 8], ['નવ', 9], ['દસ', 10], ['પચાસ', 50],
      ['બસો', 200], ['ત્રણસો', 300], ['ચારસો', 400], ['પાંચસો', 500], ['છસો', 600], ['સાતસો', 700], ['આઠસો', 800], ['નવસો', 900]],
    ml: [['ഒന്ന്', 1], ['ഒരു', 1], ['രണ്ട്', 2], ['രണ്ടു', 2], ['മൂന്ന്', 3], ['നാല്', 4], ['അഞ്ച്', 5], ['ആറ്', 6], ['ഏഴ്', 7], ['എട്ട്', 8],
      ['ഒമ്പത്', 9], ['പത്ത്', 10], ['അമ്പത്', 50], ['ഇരുനൂറ്', 200], ['മുന്നൂറ്', 300], ['നാനൂറ്', 400], ['അഞ്ഞൂറ്', 500], ['അറുനൂറ്', 600]],
    pa: [['ਇੱਕ', 1], ['ਇਕ', 1], ['ਦੋ', 2], ['ਤਿੰਨ', 3], ['ਚਾਰ', 4], ['ਪੰਜ', 5], ['ਛੇ', 6], ['ਸੱਤ', 7], ['ਅੱਠ', 8], ['ਨੌਂ', 9], ['ਦਸ', 10], ['ਪੰਜਾਹ', 50]],
    or: [['ଏକ', 1], ['ଏକଟି', 1], ['ଦୁଇ', 2], ['ଦୁଇଟି', 2], ['ତିନି', 3], ['ଚାରି', 4], ['ପାଞ୍ଚ', 5], ['ଛଅ', 6], ['ସାତ', 7], ['ଆଠ', 8], ['ନଅ', 9], ['ଦଶ', 10],
      ['ପଚାଶ', 50], ['ଦୁଇଶହ', 200], ['ତିନିଶହ', 300], ['ଚାରିଶହ', 400], ['ପାଞ୍ଚଶହ', 500]],
    // Telugu and Tamil words for two or three people, and the joining forms of a hundred: "నూట యాభై" = 150, "முன்னூறு" = 300
    more: [['முன்னூறு', 300], ['முன்னூற்று', 300], ['இருநூறு', 200]],
  };
  for (const list of Object.values(units)) for (const [w, v] of list) set(w, v);
  for (const w of ['నూట', 'nuta', 'noota', 'nooti', 'ਸੌ', 'સો', 'ଶହ', 'നൂറ്', 'শো']) set(w, 0, 'hundred');
  for (const w of ['হাজার', 'ਹਜ਼ਾਰ', 'ਹਜਾਰ', 'હજાર', 'ആയിരം', 'ହଜାର']) set(w, 1000, 'big');
}
KEYWORDS.currency.push('টাকা', 'રૂપિય', 'രൂപ', 'ਰੁਪਏ', 'ଟଙ୍କା');
// The few words of an order or a payment in those languages, so a short one is read even with no model to ask
KEYWORDS.advance.push('অ্যাডভান্স', 'অগ্রিম', 'ऍडव्हान्स', 'अ‍ॅडव्हान्स', 'ॲडव्हान्स', 'आगाऊ', 'એડવાન્સ', 'അഡ്വാൻസ', 'ਐਡਵਾਂਸ', 'ଆଡଭାନ୍ସ', 'ଅଗ୍ରିମ');
KEYWORDS.paid.push('দিল', 'দিয়েছে', 'দিলেন', 'दिले', 'दिली', 'આપ્યા', 'આપ્યું', 'આપ્યો', 'തന്നു', 'ਦਿੱਤੇ', 'ਦਿੱਤਾ', 'ଦେଲେ', 'ଦେଇଛନ୍ତି');
RELATIVE_DAYS.find((r) => r.days === 1).words.push('উদ্যা', 'उद्या', 'কাল', 'কালকে', 'આવતીકાલે', 'કાલે', 'നാളെ', 'ਕੱਲ੍ਹ', 'ਕੱਲ', 'କାଲି');
RELATIVE_DAYS.find((r) => r.days === 0).words.push('আজ', 'आज', 'આજે', 'ഇന്ന്', 'ਅੱਜ', 'ଆଜି');
