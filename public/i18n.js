// Screen text and spoken replies. Each language a shop picks has its own set.
// {name}-style placeholders are filled in by t().

export const LANGS = {
  te: { label: 'తెలుగు', speech: 'te-IN', locale: 'te-IN' },
  hi: { label: 'हिन्दी', speech: 'hi-IN', locale: 'hi-IN' },
  ta: { label: 'தமிழ்', speech: 'ta-IN', locale: 'ta-IN' },
  en: { label: 'English', speech: 'en-IN', locale: 'en-IN' },
};

export const EXAMPLES = {
  en: ['Lakshmi, two blouses, one with zig zag, ready Friday, advance 300', 'Priya Reddy blouse chest 34 waist 30 length 15 shoulder 14',
    'Fatima paid 500 on UPI', 'Order 2 is delivered', 'What is due today?', 'How much does Meena owe?'],
  te: ['లక్ష్మి రెండు బ్లౌజులు ఒకటి జిగ్ జాగ్ శుక్రవారం రెడీ అడ్వాన్స్ 300', 'ప్రియా రెడ్డి బ్లౌజ్ ఛాతీ 34 నడుము 30 పొడవు 15 భుజం 14',
    'ఫాతిమా 500 యూపీఐ లో కట్టారు', 'ఆర్డర్ 2 డెలివరీ అయింది', 'ఈరోజు ఏమి ఇవ్వాలి?', 'మీనా ఎంత బాకీ ఉంది?'],
  hi: ['लक्ष्मी दो ब्लाउज, एक में ज़िग ज़ैग, शुक्रवार को तैयार, एडवांस 300', 'प्रिया रेड्डी ब्लाउज छाती 34 कमर 30 लंबाई 15 कंधा 14',
    'फातिमा ने 500 यूपीआई से दिए', 'ऑर्डर 2 डिलीवर हो गया', 'आज क्या देना है?', 'मीना का कितना बाकी है?'],
  ta: ['லக்ஷ்மி இரண்டு பிளவுஸ் ஒன்றில் ஜிக் ஜாக் வெள்ளிக்கிழமை ரெடி அட்வான்ஸ் 300', 'பிரியா ரெட்டி பிளவுஸ் மார்பு 34 இடுப்பு 30 நீளம் 15 தோள் 14',
    'பாத்திமா 500 யுபிஐ ல கட்டினாங்க', 'ஆர்டர் 2 டெலிவரி ஆச்சு', 'இன்று என்ன கொடுக்கணும்?', 'மீனா எவ்வளவு பாக்கி?'],
};

const en = {
  tagline: 'Speak. Check. Save.', counter: 'Counter', orders: 'Orders', customers: 'Customers', prices: 'Price list',
  micIdle: 'Tap and speak', micListening: 'Listening… tap to stop', micWorking: 'Understanding…',
  typeHere: 'Or type what you would say', go: 'Go', tryThese: 'Try saying',
  dueToday: 'Due today', readyCollect: 'Ready to collect', allOrders: 'All orders', noOrders: 'No orders',
  new_order: 'New order', measurement: 'Measurements', payment: 'Payment', status: 'Update order', question: 'Answer', unknown: 'Not understood',
  customer: 'Customer', newCustomer: 'New customer', name: 'Name', phone: 'Phone', items: 'Items', qty: 'Qty', price: 'Price',
  due: 'Ready on', advance: 'Advance', amount: 'Amount', method: 'Paid by', stage: 'Stage', garment: 'Garment', unit: 'Unit',
  order: 'Order', total: 'Total', paid: 'Paid', balance: 'Balance', measured: 'Measurements', version: 'version',
  save: 'Save', cancel: 'Cancel', close: 'Close', addItem: 'Add item', remove: 'Remove', reset: 'Reset demo data',
  pick: 'Choose…', heard: 'Heard', viaAi: 'Understood with local AI', speech: 'Speech', browser: 'Browser', local: 'Local Whisper',
  whichOne: 'Two customers match. Which one?', missing: 'Please fill in:', savedOk: 'Saved',
  noSpeech: "This browser can't hear speech. Use Chrome or Edge, or type below.",
  localNotSet: 'Local speech is not set up, so the browser is used. See the README to switch it on.',
  micBlocked: 'The microphone is blocked. Allow it in the browser, or type below.',
  sendWhatsApp: 'Tell the customer on WhatsApp', readyMsg: 'Hello {name}, your order {id} is ready to collect.',
  st_received: 'Received', st_cutting: 'Cutting', st_stitching: 'Stitching', st_ready: 'Ready', st_delivered: 'Delivered', st_cancelled: 'Cancelled',
  m_cash: 'Cash', m_upi: 'UPI', m_card: 'Card',
  f_chest: 'Chest', f_waist: 'Waist', f_length: 'Length', f_shoulder: 'Shoulder', f_sleeve: 'Sleeve', f_neck: 'Neck', f_hip: 'Hip',
  rOrder: 'Order {id} saved for {name}.', rOrderDue: 'Order {id} saved for {name}, ready {date}.',
  rMeasure: 'Measurements saved for {name}.', rPayment: '{amount} rupees received from {name}. Balance {balance}.',
  rStatus: 'Order {id} is now {status}.', rDue: '{n} orders due {date}.', rDueNone: 'No orders due {date}.',
  rOwe: '{name} owes {amount} rupees.', rReady: '{n} orders are ready to collect.', rToday: '{amount} rupees came in today.',
  rSummary: '{n} orders are in progress.', rUnknown: "Sorry, I didn't understand. Please say it again.",
  e_customer: 'customer', e_items: 'items', e_order: 'order', e_amount: 'amount', e_garment: 'garment', e_values: 'measurements', e_status: 'stage', e_due: 'date', e_advance: 'advance',
  localData: 'Runs on this machine. Demo data, made-up customers.',
  checkName: 'Heard “{heard}”. Is that {name}? If not, choose + New customer.',
  sayToSave: 'Say “save” or tap Save. Say “cancel” to drop it.',
};

const te = {
  tagline: 'మాట్లాడండి. చూడండి. సేవ్ చేయండి.', counter: 'కౌంటర్', orders: 'ఆర్డర్లు', customers: 'కస్టమర్లు', prices: 'ధరల పట్టిక',
  micIdle: 'నొక్కి మాట్లాడండి', micListening: 'వింటున్నాను… ఆపడానికి నొక్కండి', micWorking: 'అర్థం చేసుకుంటున్నాను…',
  typeHere: 'లేదా ఇక్కడ టైప్ చేయండి', go: 'సరే', tryThese: 'ఇలా చెప్పి చూడండి',
  dueToday: 'ఈరోజు ఇవ్వాల్సినవి', readyCollect: 'తీసుకెళ్లడానికి రెడీ', allOrders: 'అన్ని ఆర్డర్లు', noOrders: 'ఆర్డర్లు లేవు',
  new_order: 'కొత్త ఆర్డర్', measurement: 'కొలతలు', payment: 'చెల్లింపు', status: 'ఆర్డర్ అప్‌డేట్', question: 'సమాధానం', unknown: 'అర్థం కాలేదు',
  customer: 'కస్టమర్', newCustomer: 'కొత్త కస్టమర్', name: 'పేరు', phone: 'ఫోన్', items: 'ఐటమ్స్', qty: 'సంఖ్య', price: 'ధర',
  due: 'ఇచ్చే తేదీ', advance: 'అడ్వాన్స్', amount: 'మొత్తం', method: 'చెల్లింపు విధానం', stage: 'దశ', garment: 'దుస్తు', unit: 'కొలమానం',
  order: 'ఆర్డర్', total: 'మొత్తం', paid: 'కట్టింది', balance: 'బాకీ', measured: 'కొలతలు', version: 'వెర్షన్',
  save: 'సేవ్', cancel: 'రద్దు', close: 'మూసివేయి', addItem: 'ఐటమ్ చేర్చండి', remove: 'తీసివేయి', reset: 'డెమో డేటా రీసెట్',
  pick: 'ఎంచుకోండి…', heard: 'విన్నది', viaAi: 'లోకల్ AI తో అర్థం చేసుకున్నాం', speech: 'స్పీచ్', browser: 'బ్రౌజర్', local: 'లోకల్ Whisper',
  whichOne: 'ఇద్దరు కస్టమర్లు సరిపోయారు. ఎవరు?', missing: 'ఇవి నింపండి:', savedOk: 'సేవ్ అయింది',
  noSpeech: 'ఈ బ్రౌజర్ మాట వినలేదు. Chrome లేదా Edge వాడండి, లేదా కింద టైప్ చేయండి.',
  localNotSet: 'లోకల్ స్పీచ్ సెట్ కాలేదు, కాబట్టి బ్రౌజర్ వాడుతున్నాం.',
  micBlocked: 'మైక్ బ్లాక్ అయింది. బ్రౌజర్‌లో అనుమతించండి, లేదా కింద టైప్ చేయండి.',
  sendWhatsApp: 'కస్టమర్‌కు WhatsApp లో చెప్పండి', readyMsg: 'నమస్తే {name}, మీ ఆర్డర్ {id} రెడీగా ఉంది.',
  st_received: 'తీసుకున్నాం', st_cutting: 'కటింగ్', st_stitching: 'కుట్టు', st_ready: 'రెడీ', st_delivered: 'ఇచ్చేశాం', st_cancelled: 'రద్దు',
  m_cash: 'నగదు', m_upi: 'UPI', m_card: 'కార్డ్',
  f_chest: 'ఛాతీ', f_waist: 'నడుము', f_length: 'పొడవు', f_shoulder: 'భుజం', f_sleeve: 'స్లీవ్', f_neck: 'మెడ', f_hip: 'హిప్',
  rOrder: '{name} కోసం ఆర్డర్ {id} సేవ్ అయింది.', rOrderDue: '{name} కోసం ఆర్డర్ {id} సేవ్ అయింది, {date} కి రెడీ.',
  rMeasure: '{name} కొలతలు సేవ్ అయ్యాయి.', rPayment: '{name} నుండి {amount} రూపాయలు వచ్చాయి. బాకీ {balance}.',
  rStatus: 'ఆర్డర్ {id} ఇప్పుడు {status}.', rDue: '{date} కి {n} ఆర్డర్లు ఇవ్వాలి.', rDueNone: '{date} కి ఆర్డర్లు లేవు.',
  rOwe: '{name} బాకీ {amount} రూపాయలు.', rReady: '{n} ఆర్డర్లు తీసుకెళ్లడానికి రెడీగా ఉన్నాయి.', rToday: 'ఈరోజు {amount} రూపాయలు వచ్చాయి.',
  rSummary: '{n} ఆర్డర్లు పనిలో ఉన్నాయి.', rUnknown: 'క్షమించండి, అర్థం కాలేదు. మళ్ళీ చెప్పండి.',
  e_customer: 'కస్టమర్', e_items: 'ఐటమ్స్', e_order: 'ఆర్డర్', e_amount: 'మొత్తం', e_garment: 'దుస్తు', e_values: 'కొలతలు', e_status: 'దశ', e_due: 'తేదీ', e_advance: 'అడ్వాన్స్',
  localData: 'ఈ కంప్యూటర్‌లోనే నడుస్తుంది. డెమో డేటా, కల్పిత కస్టమర్లు.',
  checkName: '“{heard}” అని విన్నాను. {name} గారేనా? కాకపోతే + కొత్త కస్టమర్ ఎంచుకోండి.',
  sayToSave: '“సేవ్” అని చెప్పండి లేదా సేవ్ నొక్కండి. వద్దంటే “రద్దు” అనండి.',
};

const hi = {
  tagline: 'बोलिए. देखिए. सेव कीजिए.', counter: 'काउंटर', orders: 'ऑर्डर', customers: 'ग्राहक', prices: 'रेट लिस्ट',
  micIdle: 'दबाकर बोलिए', micListening: 'सुन रहा हूँ… रोकने के लिए दबाइए', micWorking: 'समझ रहा हूँ…',
  typeHere: 'या यहाँ टाइप कीजिए', go: 'ठीक', tryThese: 'ऐसे बोलकर देखिए',
  dueToday: 'आज देने हैं', readyCollect: 'ले जाने के लिए तैयार', allOrders: 'सभी ऑर्डर', noOrders: 'कोई ऑर्डर नहीं',
  new_order: 'नया ऑर्डर', measurement: 'नाप', payment: 'भुगतान', status: 'ऑर्डर अपडेट', question: 'जवाब', unknown: 'समझ नहीं आया',
  customer: 'ग्राहक', newCustomer: 'नया ग्राहक', name: 'नाम', phone: 'फ़ोन', items: 'आइटम', qty: 'संख्या', price: 'दाम',
  due: 'तैयार होने की तारीख', advance: 'एडवांस', amount: 'रकम', method: 'भुगतान का तरीका', stage: 'स्थिति', garment: 'कपड़ा', unit: 'इकाई',
  order: 'ऑर्डर', total: 'कुल', paid: 'दिए', balance: 'बाकी', measured: 'नाप', version: 'संस्करण',
  save: 'सेव', cancel: 'रद्द', close: 'बंद करें', addItem: 'आइटम जोड़ें', remove: 'हटाएँ', reset: 'डेमो डेटा रीसेट',
  pick: 'चुनिए…', heard: 'सुना', viaAi: 'लोकल AI से समझा', speech: 'स्पीच', browser: 'ब्राउज़र', local: 'लोकल Whisper',
  whichOne: 'दो ग्राहक मिले। कौन से?', missing: 'ये भरिए:', savedOk: 'सेव हो गया',
  noSpeech: 'यह ब्राउज़र आवाज़ नहीं सुन सकता। Chrome या Edge इस्तेमाल करें, या नीचे टाइप करें।',
  localNotSet: 'लोकल स्पीच सेट नहीं है, इसलिए ब्राउज़र इस्तेमाल हो रहा है।',
  micBlocked: 'माइक ब्लॉक है। ब्राउज़र में अनुमति दें, या नीचे टाइप करें।',
  sendWhatsApp: 'ग्राहक को WhatsApp पर बताएँ', readyMsg: 'नमस्ते {name}, आपका ऑर्डर {id} तैयार है।',
  st_received: 'मिला', st_cutting: 'कटिंग', st_stitching: 'सिलाई', st_ready: 'तैयार', st_delivered: 'दे दिया', st_cancelled: 'रद्द',
  m_cash: 'नकद', m_upi: 'UPI', m_card: 'कार्ड',
  f_chest: 'छाती', f_waist: 'कमर', f_length: 'लंबाई', f_shoulder: 'कंधा', f_sleeve: 'आस्तीन', f_neck: 'गला', f_hip: 'कूल्हा',
  rOrder: '{name} का ऑर्डर {id} सेव हो गया।', rOrderDue: '{name} का ऑर्डर {id} सेव हो गया, {date} को तैयार।',
  rMeasure: '{name} का नाप सेव हो गया।', rPayment: '{name} से {amount} रुपये मिले। बाकी {balance}।',
  rStatus: 'ऑर्डर {id} अब {status} है।', rDue: '{date} को {n} ऑर्डर देने हैं।', rDueNone: '{date} को कोई ऑर्डर नहीं है।',
  rOwe: '{name} के {amount} रुपये बाकी हैं।', rReady: '{n} ऑर्डर ले जाने के लिए तैयार हैं।', rToday: 'आज {amount} रुपये आए।',
  rSummary: '{n} ऑर्डर काम में हैं।', rUnknown: 'माफ़ कीजिए, समझ नहीं आया। फिर से बोलिए।',
  e_customer: 'ग्राहक', e_items: 'आइटम', e_order: 'ऑर्डर', e_amount: 'रकम', e_garment: 'कपड़ा', e_values: 'नाप', e_status: 'स्थिति', e_due: 'तारीख', e_advance: 'एडवांस',
  localData: 'इसी कंप्यूटर पर चलता है। डेमो डेटा, काल्पनिक ग्राहक।',
  checkName: '“{heard}” सुना। क्या ये {name} हैं? नहीं तो + नया ग्राहक चुनिए।',
  sayToSave: '“सेव” बोलिए या सेव दबाइए। हटाना हो तो “रद्द” बोलिए।',
};

const ta = {
  tagline: 'பேசுங்கள். பாருங்கள். சேமியுங்கள்.', counter: 'கவுண்டர்', orders: 'ஆர்டர்கள்', customers: 'வாடிக்கையாளர்கள்', prices: 'விலைப் பட்டியல்',
  micIdle: 'தட்டிப் பேசுங்கள்', micListening: 'கேட்கிறேன்… நிறுத்த தட்டுங்கள்', micWorking: 'புரிந்துகொள்கிறேன்…',
  typeHere: 'அல்லது இங்கே டைப் செய்யுங்கள்', go: 'சரி', tryThese: 'இப்படிச் சொல்லிப் பாருங்கள்',
  dueToday: 'இன்று கொடுக்க வேண்டியவை', readyCollect: 'எடுத்துச் செல்லத் தயார்', allOrders: 'எல்லா ஆர்டர்களும்', noOrders: 'ஆர்டர்கள் இல்லை',
  new_order: 'புதிய ஆர்டர்', measurement: 'அளவுகள்', payment: 'பணம் செலுத்தல்', status: 'ஆர்டர் நிலை', question: 'பதில்', unknown: 'புரியவில்லை',
  customer: 'வாடிக்கையாளர்', newCustomer: 'புதிய வாடிக்கையாளர்', name: 'பெயர்', phone: 'தொலைபேசி', items: 'பொருட்கள்', qty: 'எண்ணிக்கை', price: 'விலை',
  due: 'தயாராகும் நாள்', advance: 'அட்வான்ஸ்', amount: 'தொகை', method: 'செலுத்திய முறை', stage: 'நிலை', garment: 'உடை', unit: 'அலகு',
  order: 'ஆர்டர்', total: 'மொத்தம்', paid: 'செலுத்தியது', balance: 'பாக்கி', measured: 'அளவுகள்', version: 'பதிப்பு',
  save: 'சேமி', cancel: 'ரத்து', close: 'மூடு', addItem: 'பொருள் சேர்', remove: 'நீக்கு', reset: 'டெமோ தரவை மீட்டமை',
  pick: 'தேர்வு செய்யுங்கள்…', heard: 'கேட்டது', viaAi: 'லோக்கல் AI மூலம் புரிந்தது', speech: 'பேச்சு', browser: 'உலாவி', local: 'லோக்கல் Whisper',
  whichOne: 'இரண்டு வாடிக்கையாளர்கள் பொருந்துகிறார்கள். யார்?', missing: 'இவற்றை நிரப்புங்கள்:', savedOk: 'சேமிக்கப்பட்டது',
  noSpeech: 'இந்த உலாவியால் பேச்சைக் கேட்க முடியாது. Chrome அல்லது Edge பயன்படுத்துங்கள், அல்லது கீழே டைப் செய்யுங்கள்.',
  localNotSet: 'லோக்கல் பேச்சு அமைக்கப்படவில்லை, அதனால் உலாவி பயன்படுகிறது.',
  micBlocked: 'மைக் தடுக்கப்பட்டுள்ளது. உலாவியில் அனுமதியுங்கள், அல்லது கீழே டைப் செய்யுங்கள்.',
  sendWhatsApp: 'வாடிக்கையாளருக்கு WhatsApp இல் சொல்லுங்கள்', readyMsg: 'வணக்கம் {name}, உங்கள் ஆர்டர் {id} தயார்.',
  st_received: 'பெறப்பட்டது', st_cutting: 'வெட்டுதல்', st_stitching: 'தையல்', st_ready: 'தயார்', st_delivered: 'கொடுக்கப்பட்டது', st_cancelled: 'ரத்து',
  m_cash: 'ரொக்கம்', m_upi: 'UPI', m_card: 'கார்டு',
  f_chest: 'மார்பு', f_waist: 'இடுப்பு', f_length: 'நீளம்', f_shoulder: 'தோள்', f_sleeve: 'ஸ்லீவ்', f_neck: 'கழுத்து', f_hip: 'ஹிப்',
  rOrder: '{name} அவர்களின் ஆர்டர் {id} சேமிக்கப்பட்டது.', rOrderDue: '{name} அவர்களின் ஆர்டர் {id} சேமிக்கப்பட்டது, {date} அன்று தயார்.',
  rMeasure: '{name} அவர்களின் அளவுகள் சேமிக்கப்பட்டன.', rPayment: '{name} அவர்களிடமிருந்து {amount} ரூபாய் வந்தது. பாக்கி {balance}.',
  rStatus: 'ஆர்டர் {id} இப்போது {status}.', rDue: '{date} அன்று {n} ஆர்டர்கள் கொடுக்க வேண்டும்.', rDueNone: '{date} அன்று ஆர்டர்கள் இல்லை.',
  rOwe: '{name} {amount} ரூபாய் பாக்கி.', rReady: '{n} ஆர்டர்கள் எடுத்துச் செல்லத் தயார்.', rToday: 'இன்று {amount} ரூபாய் வந்தது.',
  rSummary: '{n} ஆர்டர்கள் வேலையில் உள்ளன.', rUnknown: 'மன்னிக்கவும், புரியவில்லை. மீண்டும் சொல்லுங்கள்.',
  e_customer: 'வாடிக்கையாளர்', e_items: 'பொருட்கள்', e_order: 'ஆர்டர்', e_amount: 'தொகை', e_garment: 'உடை', e_values: 'அளவுகள்', e_status: 'நிலை', e_due: 'தேதி', e_advance: 'அட்வான்ஸ்',
  localData: 'இந்தக் கணினியிலேயே இயங்குகிறது. டெமோ தரவு, கற்பனை வாடிக்கையாளர்கள்.',
  checkName: '“{heard}” என்று கேட்டது. இது {name} தானா? இல்லையென்றால் + புதிய வாடிக்கையாளர் தேர்ந்தெடுங்கள்.',
  sayToSave: '“சேவ்” என்று சொல்லுங்கள் அல்லது சேமி அழுத்துங்கள். வேண்டாமென்றால் “ரத்து” சொல்லுங்கள்.',
};

const STRINGS = { en, te, hi, ta };

// Said while a draft is open, these save it or drop it. Only a whole sentence counts,
// so "cancel order 4" is still read as a stage change, not as "drop this draft".
export const VOICE = {
  save: ['save', 'save it', 'yes save', 'ok save', 'okay save', 'confirm', 'yes',
    'సేవ్', 'సేవ్ చేయి', 'సేవ్ చెయ్యి', 'సేవ్ చేయండి', 'అవును', 'అవును సేవ్', 'సరే సేవ్',
    'सेव', 'सेव करो', 'सेव कीजिए', 'सेव कर दो', 'हाँ', 'हां', 'हाँ सेव करो', 'हां सेव करो', 'save karo', 'haan', 'haan save karo',
    'சேமி', 'சேவ்', 'சேவ் பண்ணு', 'சேவ் பண்ணுங்க', 'சேமிக்கவும்', 'ஆமா', 'ஆமாம்'],
  cancel: ['cancel', 'no', 'close', 'వద్దు', 'రద్దు', 'రద్దు చేయి', 'కాదు',
    'रद्द', 'रद्द करो', 'रहने दो', 'नहीं', 'cancel karo', 'கேன்சல்', 'ரத்து', 'வேண்டாம்', 'இல்லை'],
};

export function t(lang, key, params = {}) {
  const s = STRINGS[lang]?.[key] ?? en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (params[k] ?? ''));
}
