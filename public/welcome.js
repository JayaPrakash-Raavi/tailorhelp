// The door of the app: choose your kind of business (by tapping it or saying it), open a shop with a
// mobile number and a PIN, or sign in to the one you have. In Telugu, Hindi, Tamil, Kannada and English.
import { LANGS } from './i18n.js';
import { bizIcon } from './biz-icons.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const remember = (k, v) => {
  try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { /* private window */ }
  return null;
};

const W = {
  en: {
    heroTitle: 'Run your shop <em>by voice</em>.',
    heroSub: 'Say the order, the sale or the payment the way you would say it to a helper. It is written down for you, in your language, and nothing is saved until you say yes.',
    step1: 'Speak', step1d: '“Lakshmi, two kilos of rice and one oil, on credit.”',
    step2: 'Check', step2d: 'You see what you said, what was understood, and the filled form.',
    step3: 'Say “yes”', step3d: 'It asks “Shall I save it?” and listens for your answer.',
    groupJob: 'Work taken in, handed back later', groupSale: 'Sold over the counter',
    pickTitle: 'What is your business?', pickSub: 'Each one comes with its own price list and words. You can change prices later.',
    sayBusiness: 'Say your business', listening: 'Listening…', notHeard: 'Did not catch that. Tap a business below.', noSpeech: 'This browser cannot listen. Tap a business below.',
    heardAs: 'Heard: {text}',
    tryDemo: "Try a demo shop", tryDemoNote: "No sign-up: a shop with sample customers opens at once.", justTry: "Just try it, no sign-up", demoWord: "demo",
    signupTitle: 'Open your {business}', shopName: 'Shop name', phone: 'Mobile number', pin: 'PIN', newPin: 'Choose a PIN (4 to 8 digits)',
    demo: 'Start with sample customers and orders (you can remove them later)', openShop: 'Open my shop', cancel: 'Cancel',
    signinTitle: 'Already have a shop? Sign in', signIn: 'Sign in',
    addHero: "Add another business", addNote: "It is added under your mobile number {phone}, with its own customers, orders and money.",
    addTitle: "{business}: add this business", addShop: "Add this business",
    e_shop_exists: "You already have a business with this name. Give it another name.", e_too_many_shops: "No more businesses can be added under one number.",
    continueTo: 'You are signed in to {shop}.', goShop: 'Go to my shop', signOut: 'Sign out',
    privacy: 'Each owner signs in to a shop of their own. Your customers, orders and money are kept apart from every other shop and are seen only with your sign-in.',
    e_phone: 'Enter a 10-digit mobile number.', e_pin: 'The PIN must be 4 to 8 digits.', e_shopName: 'Enter your shop’s name.', e_business: 'Choose a business.',
    e_phone_taken: 'This number already has a shop. Sign in below.', e_signin_wrong: 'The number or the PIN is not right.',
    e_signin_locked: 'Too many tries. Try again in {minutes} minutes.', e_other: 'Could not do that just now. Try again.',
  },
  te: {
    heroTitle: 'మీ షాప్‌ను <em>మాటతో</em> నడపండి.',
    heroSub: 'ఆర్డర్, అమ్మకం, లేదా కట్టిన డబ్బు, సహాయకుడికి చెప్పినట్టే చెప్పండి. అది మీ భాషలో రాసి చూపిస్తుంది, మీరు “అవును” అనే వరకు ఏదీ సేవ్ కాదు.',
    step1: 'చెప్పండి', step1d: '“లక్ష్మి, రెండు కేజీల బియ్యం, ఒక నూనె, అప్పు.”',
    step2: 'చూసుకోండి', step2d: 'మీరు అన్నది, అర్థమైనది, నింపిన ఫారం కనిపిస్తాయి.',
    step3: '“అవును” అనండి', step3d: '“సేవ్ చేయమంటారా?” అని అడిగి, మీ జవాబు వింటుంది.',
    groupJob: 'పని తీసుకుని, తర్వాత ఇచ్చేవి', groupSale: 'కౌంటర్ మీద అమ్మేవి',
    pickTitle: 'మీ వ్యాపారం ఏది?', pickSub: 'ప్రతి దానికి దాని ధరల పట్టిక, దాని మాటలు ఉంటాయి. ధరలు తర్వాత మార్చుకోవచ్చు.',
    sayBusiness: 'మీ వ్యాపారం చెప్పండి', listening: 'వింటున్నాను…', notHeard: 'అర్థం కాలేదు. కింద ఒక వ్యాపారాన్ని నొక్కండి.', noSpeech: 'ఈ బ్రౌజర్ వినలేదు. కింద ఒక వ్యాపారాన్ని నొక్కండి.',
    heardAs: 'విన్నది: {text}',
    tryDemo: "డెమో షాప్ ప్రయత్నించండి", tryDemoNote: "సైన్ అప్ అక్కర్లేదు: నమూనా కస్టమర్లతో షాప్ వెంటనే తెరుచుకుంటుంది.", justTry: "సైన్ అప్ లేకుండా ప్రయత్నించండి", demoWord: "డెమో",
    signupTitle: 'మీ {business} తెరవండి', shopName: 'షాప్ పేరు', phone: 'మొబైల్ నంబర్', pin: 'పిన్', newPin: 'పిన్ ఎంచుకోండి (4 నుంచి 8 అంకెలు)',
    demo: 'నమూనా కస్టమర్లు, ఆర్డర్లతో మొదలుపెట్టండి (తర్వాత తీసేయవచ్చు)', openShop: 'నా షాప్ తెరవండి', cancel: 'రద్దు',
    signinTitle: 'ఇప్పటికే షాప్ ఉందా? సైన్ ఇన్ చేయండి', signIn: 'సైన్ ఇన్',
    addHero: "మరో వ్యాపారం చేర్చండి", addNote: "ఇది మీ మొబైల్ నంబర్ {phone} కిందే చేరుతుంది. దీనికి సొంత కస్టమర్లు, ఆర్డర్లు, డబ్బు లెక్క ఉంటాయి.",
    addTitle: "{business}: ఈ వ్యాపారం చేర్చండి", addShop: "ఈ వ్యాపారం చేర్చండి",
    e_shop_exists: "ఈ పేరుతో మీకు ఇప్పటికే ఒక వ్యాపారం ఉంది. వేరే పేరు ఇవ్వండి.", e_too_many_shops: "ఒక నంబర్ కింద ఇంతకంటే ఎక్కువ వ్యాపారాలు చేర్చలేరు.",
    continueTo: 'మీరు {shop} లో సైన్ ఇన్ అయి ఉన్నారు.', goShop: 'నా షాప్‌కు వెళ్ళండి', signOut: 'సైన్ అవుట్',
    privacy: 'ప్రతి యజమాని తన సొంత షాప్‌లోకి సైన్ ఇన్ అవుతారు. మీ కస్టమర్లు, ఆర్డర్లు, డబ్బు వివరాలు మిగతా షాపుల నుంచి వేరుగా ఉంటాయి; మీ సైన్ ఇన్‌తో మాత్రమే కనిపిస్తాయి.',
    e_phone: '10 అంకెల మొబైల్ నంబర్ ఇవ్వండి.', e_pin: 'పిన్ 4 నుంచి 8 అంకెలు ఉండాలి.', e_shopName: 'మీ షాప్ పేరు ఇవ్వండి.', e_business: 'ఒక వ్యాపారాన్ని ఎంచుకోండి.',
    e_phone_taken: 'ఈ నంబర్‌కు ఇప్పటికే షాప్ ఉంది. కింద సైన్ ఇన్ చేయండి.', e_signin_wrong: 'నంబర్ లేదా పిన్ సరిగ్గా లేదు.',
    e_signin_locked: 'చాలా సార్లు ప్రయత్నించారు. {minutes} నిమిషాల తర్వాత మళ్ళీ ప్రయత్నించండి.', e_other: 'ఇప్పుడు కుదరలేదు. మళ్ళీ ప్రయత్నించండి.',
  },
  hi: {
    heroTitle: 'अपनी दुकान <em>बोलकर</em> चलाइए।',
    heroSub: 'ऑर्डर, बिक्री या मिला हुआ पैसा, जैसे किसी सहायक से कहते हैं वैसे ही बोलिए। वह आपकी भाषा में लिखकर दिखाता है, और जब तक आप “हाँ” न कहें कुछ सेव नहीं होता।',
    step1: 'बोलिए', step1d: '“लक्ष्मी, दो किलो चावल और एक तेल, उधार।”',
    step2: 'देख लीजिए', step2d: 'आपने क्या कहा, क्या समझा गया, और भरा हुआ फॉर्म दिखता है।',
    step3: '“हाँ” बोलिए', step3d: 'वह पूछता है “सेव कर दूँ?” और आपका जवाब सुनता है।',
    groupJob: 'काम लेकर, बाद में लौटाने वाले', groupSale: 'काउंटर पर बेचने वाले',
    pickTitle: 'आपका काम क्या है?', pickSub: 'हर काम की अपनी रेट लिस्ट और अपने शब्द हैं। रेट बाद में बदल सकते हैं।',
    sayBusiness: 'अपना काम बोलिए', listening: 'सुन रहा हूँ…', notHeard: 'समझ नहीं आया। नीचे से चुन लीजिए।', noSpeech: 'यह ब्राउज़र सुन नहीं सकता। नीचे से चुन लीजिए।',
    heardAs: 'सुना: {text}',
    tryDemo: "डेमो दुकान आज़माएँ", tryDemoNote: "साइन अप की ज़रूरत नहीं: नमूना ग्राहकों वाली दुकान तुरंत खुलती है।", justTry: "बिना साइन अप आज़माएँ", demoWord: "डेमो",
    signupTitle: '{business}: अपनी दुकान खोलिए', shopName: 'दुकान का नाम', phone: 'मोबाइल नंबर', pin: 'पिन', newPin: 'पिन चुनिए (4 से 8 अंक)',
    demo: 'नमूना ग्राहकों और ऑर्डर के साथ शुरू करें (बाद में हटा सकते हैं)', openShop: 'मेरी दुकान खोलें', cancel: 'रद्द',
    signinTitle: 'पहले से दुकान है? साइन इन कीजिए', signIn: 'साइन इन',
    addHero: "एक और व्यापार जोड़ें", addNote: "यह आपके मोबाइल नंबर {phone} के तहत जुड़ेगा, अपने अलग ग्राहक, ऑर्डर और हिसाब के साथ।",
    addTitle: "{business}: यह व्यापार जोड़ें", addShop: "यह व्यापार जोड़ें",
    e_shop_exists: "इस नाम का व्यापार आपके पास पहले से है। कोई और नाम दें।", e_too_many_shops: "एक नंबर पर इससे ज़्यादा व्यापार नहीं जोड़े जा सकते।",
    continueTo: 'आप {shop} में साइन इन हैं।', goShop: 'मेरी दुकान पर जाएं', signOut: 'साइन आउट',
    privacy: 'हर मालिक अपनी दुकान में साइन इन करता है। आपके ग्राहक, ऑर्डर और पैसे बाकी दुकानों से अलग रहते हैं और सिर्फ आपके साइन इन से दिखते हैं।',
    e_phone: '10 अंकों का मोबाइल नंबर डालिए।', e_pin: 'पिन 4 से 8 अंकों का होना चाहिए।', e_shopName: 'अपनी दुकान का नाम डालिए।', e_business: 'एक काम चुनिए।',
    e_phone_taken: 'इस नंबर की दुकान पहले से है। नीचे साइन इन कीजिए।', e_signin_wrong: 'नंबर या पिन सही नहीं है।',
    e_signin_locked: 'बहुत बार कोशिश हुई। {minutes} मिनट बाद फिर कोशिश कीजिए।', e_other: 'अभी नहीं हो पाया। फिर कोशिश कीजिए।',
  },
  ta: {
    heroTitle: 'உங்கள் கடையை <em>குரலால்</em> நடத்துங்கள்.',
    heroSub: 'ஆர்டர், விற்பனை அல்லது வந்த பணம், உதவியாளரிடம் சொல்வது போலவே சொல்லுங்கள். அது உங்கள் மொழியில் எழுதிக் காட்டும்; நீங்கள் “ஆமா” சொல்லும் வரை எதுவும் சேமிக்கப்படாது.',
    step1: 'சொல்லுங்கள்', step1d: '“லக்ஷ்மி, இரண்டு கிலோ அரிசி, ஒரு எண்ணெய், கடன்.”',
    step2: 'சரிபாருங்கள்', step2d: 'நீங்கள் சொன்னது, புரிந்தது, நிரப்பிய படிவம் தெரியும்.',
    step3: '“ஆமா” சொல்லுங்கள்', step3d: '“சேமிக்கட்டுமா?” என்று கேட்டு, உங்கள் பதிலைக் கேட்கும்.',
    groupJob: 'வேலை வாங்கி, பிறகு திருப்பித் தருபவை', groupSale: 'கவுண்டரில் விற்பவை',
    pickTitle: 'உங்கள் தொழில் எது?', pickSub: 'ஒவ்வொன்றுக்கும் அதன் விலைப் பட்டியலும் சொற்களும் உண்டு. விலைகளைப் பிறகு மாற்றலாம்.',
    sayBusiness: 'உங்கள் தொழிலைச் சொல்லுங்கள்', listening: 'கேட்கிறேன்…', notHeard: 'புரியவில்லை. கீழே ஒரு தொழிலைத் தட்டுங்கள்.', noSpeech: 'இந்த உலாவியால் கேட்க முடியாது. கீழே ஒரு தொழிலைத் தட்டுங்கள்.',
    heardAs: 'கேட்டது: {text}',
    tryDemo: "டெமோ கடையை முயற்சிக்கவும்", tryDemoNote: "பதிவு தேவையில்லை: மாதிரி வாடிக்கையாளர்களுடன் கடை உடனே திறக்கும்.", justTry: "பதிவு இல்லாமல் முயற்சிக்கவும்", demoWord: "டெமோ",
    signupTitle: 'உங்கள் {business} திறக்கவும்', shopName: 'கடையின் பெயர்', phone: 'மொபைல் எண்', pin: 'பின்', newPin: 'பின் தேர்வு செய்யுங்கள் (4 முதல் 8 இலக்கங்கள்)',
    demo: 'மாதிரி வாடிக்கையாளர்கள், ஆர்டர்களுடன் தொடங்கு (பிறகு நீக்கலாம்)', openShop: 'என் கடையைத் திற', cancel: 'ரத்து',
    signinTitle: 'ஏற்கனவே கடை உள்ளதா? உள்நுழையுங்கள்', signIn: 'உள்நுழை',
    addHero: "இன்னொரு வியாபாரம் சேர்", addNote: "இது உங்கள் மொபைல் எண் {phone} இன் கீழ் சேரும். இதற்கு தனி வாடிக்கையாளர்கள், ஆர்டர்கள், பணக் கணக்கு இருக்கும்.",
    addTitle: "{business}: இந்த வியாபாரத்தைச் சேர்", addShop: "இந்த வியாபாரத்தைச் சேர்",
    e_shop_exists: "இந்தப் பெயரில் உங்களிடம் ஏற்கனவே ஒரு வியாபாரம் உள்ளது. வேறு பெயர் கொடுங்கள்.", e_too_many_shops: "ஒரு எண்ணின் கீழ் இதற்கு மேல் வியாபாரங்களைச் சேர்க்க முடியாது.",
    continueTo: 'நீங்கள் {shop} இல் உள்நுழைந்துள்ளீர்கள்.', goShop: 'என் கடைக்குச் செல்', signOut: 'வெளியேறு',
    privacy: 'ஒவ்வொரு உரிமையாளரும் தம் சொந்தக் கடையில் உள்நுழைகிறார். உங்கள் வாடிக்கையாளர்கள், ஆர்டர்கள், பணம் மற்ற கடைகளிலிருந்து தனியாக இருக்கும்; உங்கள் உள்நுழைவில் மட்டுமே தெரியும்.',
    e_phone: '10 இலக்க மொபைல் எண்ணை உள்ளிடுங்கள்.', e_pin: 'பின் 4 முதல் 8 இலக்கங்கள் இருக்க வேண்டும்.', e_shopName: 'உங்கள் கடையின் பெயரை உள்ளிடுங்கள்.', e_business: 'ஒரு தொழிலைத் தேர்வு செய்யுங்கள்.',
    e_phone_taken: 'இந்த எண்ணுக்கு ஏற்கனவே கடை உள்ளது. கீழே உள்நுழையுங்கள்.', e_signin_wrong: 'எண் அல்லது பின் சரியில்லை.',
    e_signin_locked: 'பல முறை முயன்றீர்கள். {minutes} நிமிடங்களுக்குப் பிறகு முயலுங்கள்.', e_other: 'இப்போது முடியவில்லை. மீண்டும் முயலுங்கள்.',
  },
  kn: {
    heroTitle: 'ನಿಮ್ಮ ಅಂಗಡಿಯನ್ನು <em>ಮಾತಿನಿಂದ</em> ನಡೆಸಿ.',
    heroSub: 'ಆರ್ಡರ್, ಮಾರಾಟ ಅಥವಾ ಬಂದ ಹಣ, ಸಹಾಯಕರಿಗೆ ಹೇಳುವ ಹಾಗೆಯೇ ಹೇಳಿ. ಅದನ್ನು ನಿಮ್ಮ ಭಾಷೆಯಲ್ಲಿ ಬರೆದು ತೋರಿಸುತ್ತದೆ; ನೀವು “ಹೌದು” ಎನ್ನುವವರೆಗೆ ಏನೂ ಸೇವ್ ಆಗುವುದಿಲ್ಲ.',
    step1: 'ಹೇಳಿ', step1d: '“ಲಕ್ಷ್ಮಿ, ಎರಡು ಕೆಜಿ ಅಕ್ಕಿ, ಒಂದು ಎಣ್ಣೆ, ಸಾಲ.”',
    step2: 'ನೋಡಿಕೊಳ್ಳಿ', step2d: 'ನೀವು ಹೇಳಿದ್ದು, ಅರ್ಥವಾದದ್ದು, ತುಂಬಿದ ಫಾರ್ಮ್ ಕಾಣಿಸುತ್ತವೆ.',
    step3: '“ಹೌದು” ಎನ್ನಿ', step3d: '“ಸೇವ್ ಮಾಡಲೇ?” ಎಂದು ಕೇಳಿ, ನಿಮ್ಮ ಉತ್ತರ ಕೇಳುತ್ತದೆ.',
    groupJob: 'ಕೆಲಸ ತೆಗೆದುಕೊಂಡು, ಆಮೇಲೆ ಹಿಂತಿರುಗಿಸುವವು', groupSale: 'ಕೌಂಟರ್‌ನಲ್ಲಿ ಮಾರುವವು',
    pickTitle: 'ನಿಮ್ಮ ವ್ಯಾಪಾರ ಯಾವುದು?', pickSub: 'ಪ್ರತಿಯೊಂದಕ್ಕೂ ಅದರದೇ ಬೆಲೆ ಪಟ್ಟಿ, ಅದರದೇ ಮಾತುಗಳು ಇರುತ್ತವೆ. ಬೆಲೆಗಳನ್ನು ಆಮೇಲೆ ಬದಲಿಸಬಹುದು.',
    sayBusiness: 'ನಿಮ್ಮ ವ್ಯಾಪಾರ ಹೇಳಿ', listening: 'ಕೇಳುತ್ತಿದ್ದೇನೆ…', notHeard: 'ಅರ್ಥವಾಗಲಿಲ್ಲ. ಕೆಳಗೆ ಒಂದು ವ್ಯಾಪಾರವನ್ನು ಒತ್ತಿ.', noSpeech: 'ಈ ಬ್ರೌಸರ್ ಕೇಳಲಾರದು. ಕೆಳಗೆ ಒಂದು ವ್ಯಾಪಾರವನ್ನು ಒತ್ತಿ.',
    heardAs: 'ಕೇಳಿಸಿದ್ದು: {text}',
    tryDemo: "ಡೆಮೊ ಅಂಗಡಿ ಪ್ರಯತ್ನಿಸಿ", tryDemoNote: "ಸೈನ್ ಅಪ್ ಬೇಡ: ಮಾದರಿ ಗ್ರಾಹಕರಿರುವ ಅಂಗಡಿ ತಕ್ಷಣ ತೆರೆಯುತ್ತದೆ.", justTry: "ಸೈನ್ ಅಪ್ ಇಲ್ಲದೆ ಪ್ರಯತ್ನಿಸಿ", demoWord: "ಡೆಮೊ",
    signupTitle: '{business}: ನಿಮ್ಮ ಅಂಗಡಿ ತೆರೆಯಿರಿ', shopName: 'ಅಂಗಡಿ ಹೆಸರು', phone: 'ಮೊಬೈಲ್ ನಂಬರ್', pin: 'ಪಿನ್', newPin: 'ಪಿನ್ ಆರಿಸಿ (4 ರಿಂದ 8 ಅಂಕಿಗಳು)',
    demo: 'ಮಾದರಿ ಕಸ್ಟಮರ್‌ಗಳು, ಆರ್ಡರ್‌ಗಳೊಂದಿಗೆ ಶುರು ಮಾಡಿ (ಆಮೇಲೆ ತೆಗೆಯಬಹುದು)', openShop: 'ನನ್ನ ಅಂಗಡಿ ತೆರೆಯಿರಿ', cancel: 'ರದ್ದು',
    signinTitle: 'ಈಗಾಗಲೇ ಅಂಗಡಿ ಇದೆಯೇ? ಸೈನ್ ಇನ್ ಮಾಡಿ', signIn: 'ಸೈನ್ ಇನ್',
    addHero: "ಇನ್ನೊಂದು ವ್ಯಾಪಾರ ಸೇರಿಸಿ", addNote: "ಇದು ನಿಮ್ಮ ಮೊಬೈಲ್ ನಂಬರ್ {phone} ಅಡಿಯಲ್ಲೇ ಸೇರುತ್ತದೆ. ಇದಕ್ಕೆ ಅದರದೇ ಕಸ್ಟಮರ್‌ಗಳು, ಆರ್ಡರ್‌ಗಳು, ಹಣದ ಲೆಕ್ಕ ಇರುತ್ತದೆ.",
    addTitle: "{business}: ಈ ವ್ಯಾಪಾರ ಸೇರಿಸಿ", addShop: "ಈ ವ್ಯಾಪಾರ ಸೇರಿಸಿ",
    e_shop_exists: "ಈ ಹೆಸರಿನ ವ್ಯಾಪಾರ ನಿಮ್ಮ ಬಳಿ ಈಗಾಗಲೇ ಇದೆ. ಬೇರೆ ಹೆಸರು ಕೊಡಿ.", e_too_many_shops: "ಒಂದು ನಂಬರ್ ಅಡಿಯಲ್ಲಿ ಇದಕ್ಕಿಂತ ಹೆಚ್ಚು ವ್ಯಾಪಾರ ಸೇರಿಸಲು ಆಗುವುದಿಲ್ಲ.",
    continueTo: 'ನೀವು {shop} ಗೆ ಸೈನ್ ಇನ್ ಆಗಿದ್ದೀರಿ.', goShop: 'ನನ್ನ ಅಂಗಡಿಗೆ ಹೋಗಿ', signOut: 'ಸೈನ್ ಔಟ್',
    privacy: 'ಪ್ರತಿ ಮಾಲೀಕರು ತಮ್ಮದೇ ಅಂಗಡಿಗೆ ಸೈನ್ ಇನ್ ಆಗುತ್ತಾರೆ. ನಿಮ್ಮ ಕಸ್ಟಮರ್‌ಗಳು, ಆರ್ಡರ್‌ಗಳು, ಹಣದ ವಿವರಗಳು ಬೇರೆ ಅಂಗಡಿಗಳಿಂದ ಬೇರೆಯಾಗಿ ಇರುತ್ತವೆ; ನಿಮ್ಮ ಸೈನ್ ಇನ್‌ನಿಂದ ಮಾತ್ರ ಕಾಣಿಸುತ್ತವೆ.',
    e_phone: '10 ಅಂಕಿಗಳ ಮೊಬೈಲ್ ನಂಬರ್ ಹಾಕಿ.', e_pin: 'ಪಿನ್ 4 ರಿಂದ 8 ಅಂಕಿಗಳು ಇರಬೇಕು.', e_shopName: 'ನಿಮ್ಮ ಅಂಗಡಿ ಹೆಸರು ಹಾಕಿ.', e_business: 'ಒಂದು ವ್ಯಾಪಾರವನ್ನು ಆರಿಸಿ.',
    e_phone_taken: 'ಈ ನಂಬರ್‌ಗೆ ಈಗಾಗಲೇ ಅಂಗಡಿ ಇದೆ. ಕೆಳಗೆ ಸೈನ್ ಇನ್ ಮಾಡಿ.', e_signin_wrong: 'ನಂಬರ್ ಅಥವಾ ಪಿನ್ ಸರಿಯಿಲ್ಲ.',
    e_signin_locked: 'ತುಂಬಾ ಸಲ ಪ್ರಯತ್ನಿಸಿದ್ದೀರಿ. {minutes} ನಿಮಿಷಗಳ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.', e_other: 'ಈಗ ಆಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  },
};

const query = new URLSearchParams(location.search);
const browserLang = () => { const l = String(navigator.language ?? '').slice(0, 2).toLowerCase(); return LANGS[l] ? l : 'en'; };
let lang = LANGS[query.get('lang')] ? query.get('lang') : LANGS[remember('lang')] ? remember('lang') : browserLang();
let businesses = [];
let chosen = null;
let me = null;

const w = (key, params = {}) => String(W[lang][key] ?? W.en[key] ?? key).replace(/\{(\w+)\}/g, (m, k) => params[k] ?? '');

function render() {
  document.documentElement.lang = lang;
  $('#langs').innerHTML = ['te', 'hi', 'ta', 'kn', 'en'].map((k) => `<button type="button" data-lang="${k}" lang="${k}" aria-pressed="${k === lang}">${esc(LANGS[k].label)}</button>`).join('');
  $('#hero-title').innerHTML = w('heroTitle'); // our own text, with one <em>
  $('#hero-sub').textContent = w('heroSub');
  $$('[data-w]').forEach((el) => { el.textContent = w(el.dataset.w); });
  // Two plain lists, by how the shop works; each business shows what its price list starts with
  const money = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
  const row = (b) => `<button type="button" class="w-card" data-business="${esc(b.key)}"><span class="w-icon">${bizIcon(b.key)}</span><strong>${esc(b.name[lang])}</strong>
    <small>${(b.sample?.[lang] ?? []).map((x) => `<span>${esc(x.name)} <b>${money(x.price)}${x.unit ? `/${esc(x.unit)}` : ''}</b></span>`).join('')}</small></button>`;
  $('#grid').innerHTML = [['job', 'groupJob'], ['sale', 'groupSale']].map(([flow, title]) => {
    const list = businesses.filter((b) => b.flow === flow);
    return list.length ? `<div class="w-group"><h3>${esc(w(title))}</h3><div class="w-list">${list.map(row).join('')}</div></div>` : '';
  }).join('');
  const signedIn = Boolean(me?.shop);
  const owner = signedIn && !me.shop.demo; // in a demo shop the page is still the way to sign up for real
  $('#continue').hidden = !signedIn;
  $('#signin-section').hidden = owner;
  $('#demo-row').hidden = owner;
  if (signedIn) {
    $('#continue-text').textContent = w('continueTo', { shop: me.shop.name });
    $('#continue-go').textContent = w('goShop');
    $('#signout').textContent = w('signOut');
  }
  if (owner) {
    // Signed in already: choosing a business here adds it under the same mobile number
    $('#pick-title').textContent = w('addHero');
    $('#pick-sub').textContent = w('addNote', { phone: fmtPhone(me.phone) });
    // The owner's other businesses, one tap away
    const others = (me.shops ?? []).filter((s) => !s.current);
    $('#continue-shops').hidden = !others.length;
    $('#continue-shops').innerHTML = others.map((s) => `<button type="button" class="btn w-shop-btn" data-open-shop="${s.id}">${bizIcon(s.business)}${esc(s.name)}</button>`).join('');
  }
  if (chosen) fillSignup();
}

const fmtPhone = (p) => { const d = String(p ?? '').replace(/\D/g, '').slice(-10); return d.length === 10 ? `${d.slice(0, 5)} ${d.slice(5)}` : ''; };
function fillSignup() {
  const adding = Boolean(me?.shop && !me.shop.demo); // signed in: the number and PIN are known, only the new shop's name is asked
  $('#signup-demo').hidden = adding;
  $('#signup-title').innerHTML = `<span class="w-icon">${bizIcon(chosen.key)}</span><span>${esc(w(adding ? 'addTitle' : 'signupTitle', { business: chosen.name[lang] }))}</span>`;
  $('#signup-line').textContent = adding ? `${chosen.line[lang]} ${w('addNote', { phone: fmtPhone(me.phone) })}` : chosen.line[lang];
  const f = $('#signup-form').elements;
  for (const el of [f.phone, f.pin]) { el.closest('label').hidden = adding; el.disabled = adding; }
  $('#signup-form button[type=submit]').textContent = w(adding ? 'addShop' : 'openShop');
}

function choose(key) {
  chosen = businesses.find((b) => b.key === key) ?? null;
  if (!chosen) return;
  fillSignup();
  $('#signup-error').textContent = '';
  const dlg = $('#signup');
  if (!dlg.open) dlg.showModal();
  $('#signup-form [name=shopName]').focus();
}

async function post(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error ?? String(res.status)), { body: out, status: res.status });
  return out;
}

function problem(e, form) {
  $$('[aria-invalid]', form).forEach((el) => el.removeAttribute('aria-invalid'));
  const body = e.body ?? {};
  if (body.error === 'missing' && Array.isArray(body.fields)) {
    const first = ['shopName', 'phone', 'pin', 'business'].find((f) => body.fields.includes(f));
    body.fields.forEach((f) => form.elements[f]?.setAttribute('aria-invalid', 'true'));
    form.elements[first]?.focus();
    return w(`e_${first}`);
  }
  if (body.error === 'signin_locked') return w('e_signin_locked', { minutes: Math.max(1, Math.ceil((body.seconds ?? 60) / 60)) });
  if (['phone_taken', 'signin_wrong', 'shop_exists', 'too_many_shops'].includes(body.error)) return w(`e_${body.error}`);
  if (body.error === 'signin_needed') { me = null; render(); }
  return w('e_other');
}

// A shop is opened (signed up, signed in, added or switched to): nothing of the one open before it may
// show in it, not the card left unsaved (its customer and item numbers are that shop's) nor the questions asked
const forgetCard = () => { try { sessionStorage.removeItem('draft'); sessionStorage.removeItem('askThread'); } catch { /* nothing kept */ } };
const enter = () => { remember('lang', lang); forgetCard(); location.href = '/'; };
const endDemo = () => { try { localStorage.removeItem('demoBusiness'); } catch { /* private window */ } };

async function submit(form, path, extra, errorEl) {
  const btn = form.querySelector('button[type=submit]');
  if (btn.disabled) return;
  btn.disabled = true;
  errorEl.textContent = '';
  try {
    const f = form.elements;
    await post(path, { ...(f.phone && !f.phone.disabled ? { phone: f.phone.value, pin: f.pin.value } : {}), ...extra() });
    if (path !== '/api/shops') endDemo(); // signed up or in for real: no demo to bring back
    enter();
  } catch (e) {
    errorEl.textContent = problem(e, form);
    btn.disabled = false;
  }
}

// "Kirana", "పాల బూత్", "बाइक मैकेनिक": the business whose name, in any language, was said.
function matchBusiness(text) {
  const said = ` ${String(text).toLowerCase().replace(/[.,!?/]/g, ' ').replace(/\s+/g, ' ')} `;
  let best = null;
  let bestScore = 0;
  for (const b of businesses) {
    const words = new Set(Object.values(b.name).flatMap((n) => n.toLowerCase().split(/[\s/]+/)).filter((x) => x.length >= 3 && !['shop', 'store', 'షాప్', 'దుకాణం', 'दुकान', 'கடை', 'ಅಂಗಡಿ', 'ಶಾಪ್', 'centre'].includes(x)));
    words.add(b.key);
    let score = 0;
    for (const x of words) if (said.includes(x)) score += x.length;
    if (score > bestScore) { best = b; bestScore = score; }
  }
  return best;
}

function listen() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const heard = $('#heard');
  const btn = $('#say');
  if (!Recognition) { heard.textContent = w('noSpeech'); return; }
  if (btn.classList.contains('listening')) return;
  const rec = new Recognition();
  rec.lang = LANGS[lang].speech;
  rec.interimResults = false;
  let text = '';
  btn.classList.add('listening');
  heard.textContent = w('listening');
  rec.onresult = (e) => { text = [...e.results].map((r) => r[0]?.transcript ?? '').join(' ').trim(); };
  rec.onerror = () => { /* handled when it ends */ };
  rec.onend = () => {
    btn.classList.remove('listening');
    const b = text ? matchBusiness(text) : null;
    $$('.w-card.match').forEach((c) => c.classList.remove('match'));
    if (!b) { heard.textContent = text ? `${w('heardAs', { text })} · ${w('notHeard')}` : w('notHeard'); return; }
    heard.textContent = w('heardAs', { text });
    $(`.w-card[data-business="${b.key}"]`)?.classList.add('match');
    choose(b.key);
  };
  try { rec.start(); } catch { btn.classList.remove('listening'); heard.textContent = w('notHeard'); }
}

document.addEventListener('click', (e) => {
  const langBtn = e.target.closest('[data-lang]');
  if (langBtn) { lang = langBtn.dataset.lang; remember('lang', lang); render(); return; }
  const card = e.target.closest('[data-business]');
  if (card) { choose(card.dataset.business); return; }
  if (e.target.closest('#say')) { listen(); return; }
  if (e.target.closest('#signup-cancel')) { $('#signup').close(); return; }
  const other = e.target.closest('[data-open-shop]');
  if (other) { post('/api/shops/switch', { id: Number(other.dataset.openShop) }).then(enter).catch(() => { $('#heard').textContent = w('e_other'); }); return; }
  if (e.target.closest('#signout')) {
    post('/api/signout', {}).catch(() => {}).then(() => {
      forgetCard();
      me = null; if ($('#signup').open) $('#signup').close(); render();
    });
  }
});
// A demo shop: one tap, nothing to fill in. This browser remembers it, so if the shop is ever gone (the free
// server restarted) the app opens a fresh one by itself instead of stopping.
async function openDemo(key, errorEl) {
  const b = businesses.find((x) => x.key === key) ?? businesses[0];
  try {
    await post('/api/demo', { business: b.key, shopName: `${b.name[lang]} (${w('demoWord')})` });
    remember('demoBusiness', b.key);
    enter();
  } catch (e) {
    errorEl.textContent = e?.body?.error === 'signin_locked' ? w('e_signin_locked', { minutes: Math.ceil((e.body.seconds ?? 600) / 60) }) : w('e_other');
  }
}
document.addEventListener('click', (e) => {
  if (e.target.closest('#try-demo')) openDemo('tailor', $('#heard'));
  if (e.target.closest('#signup-demo')) openDemo(chosen?.key, $('#signup-error'));
});
$('#signup').addEventListener('click', (e) => { if (e.target === $('#signup')) $('#signup').close(); }); // a tap outside closes it
$('#signup-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target.elements;
  submit(e.target, me?.shop && !me.shop.demo ? '/api/shops' : '/api/signup', () => ({ shopName: f.shopName.value, business: chosen?.key, demo: f.demo.checked }), $('#signup-error'));
});
$('#signin-form').addEventListener('submit', (e) => {
  e.preventDefault();
  submit(e.target, '/api/signin', () => ({}), $('#signin-error'));
});

render();
try {
  const [list, who] = await Promise.all([fetch('/api/businesses').then((r) => r.json()), fetch('/api/me').then((r) => r.json())]);
  businesses = list.businesses ?? [];
  me = who;
  if (who.single) location.replace('/');
  render();
  if (query.get('business')) choose(query.get('business'));
  else if (query.get('add') && me?.shop) $('#pick-title').scrollIntoView({ block: 'start' });
} catch {
  $('#heard').textContent = w('e_other');
}
