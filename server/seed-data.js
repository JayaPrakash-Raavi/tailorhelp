// Demo price list and customers. Every name and number here is made up.
// A row: [key, kind, price, name_en, name_te, name_hi, name_ta, keywords, wear, fields]
// wear is 'women', 'men' or 'all'; fields are the measurements a garment's card shows, in order (none for add-ons).
// Keywords: English and romanised words match whole words; Telugu and Tamil are stems; Hindi takes plural endings.
export const SERVICES = [
  ['blouse', 'garment', 350, 'Blouse stitching', 'బ్లౌజ్ కుట్టు', 'ब्लाउज सिलाई', 'பிளவுஸ் தையல்',
    // In Telugu and Tamil "జాకెట్" / "ஜாக்கெட்" on its own means a blouse; "blouse jacket" is a blouse style too.
    ['blouse jacket', 'blouse', 'ब्लाउज जैकेट', 'ब्लाउज', 'ब्लाउज़', 'బ్లౌజ జాకెట', 'బ్లౌజ', 'జాకెట', 'பிளவுஸ', 'ப்ளவுஸ', 'ரவிக்கை', 'ஜாக்கெட'],
    'women', ['chest', 'waist', 'length', 'shoulder', 'sleeve', 'neck']],
  ['churidar', 'garment', 450, 'Churidar stitching', 'చుడీదార్ కుట్టు', 'चूड़ीदार सिलाई', 'சுடிதார் தையல்',
    ['churidar', 'chudidar', 'churidhar', 'chudidhar', 'salwar', 'चूड़ीदार', 'चुड़ीदार', 'सलवार', 'చుడీదార', 'చూడీదార', 'సల్వార', 'சுடிதார', 'சல்வார'],
    'women', ['waist', 'hip', 'length', 'thigh', 'knee', 'bottom']],
  // "kurta" is the men's kurta (below); kurti keeps only kurti words.
  ['kurti', 'garment', 400, 'Kurti stitching', 'కుర్తీ కుట్టు', 'कुर्ती सिलाई', 'குர்தி தையல்',
    ['kurti', 'kurthi', 'कुर्ती', 'కుర్తీ', 'కుర్తి', 'குர்தி'],
    'women', ['chest', 'waist', 'hip', 'length', 'shoulder', 'sleeve', 'neck']],
  ['lehenga', 'garment', 1500, 'Lehenga stitching', 'లెహంగా కుట్టు', 'लहंगा सिलाई', 'லெஹங்கா தையல்',
    ['lehenga', 'langa', 'लहंगा', 'लेहंगा', 'లెహంగ', 'లంగ', 'லெஹங்கா', 'பாவாடை'],
    'women', ['waist', 'hip', 'length']],
  ['shirt', 'garment', 450, 'Shirt stitching', 'షర్ట్ కుట్టు', 'शर्ट सिलाई', 'ஷர்ட் தையல்',
    ['shirt', 'shart', 'sharat', 'शर्ट', 'शर्ट्स', 'కమీజు', 'షర్ట', 'షర్టు', 'చొక్కా', 'ஷர்ட', 'சட்டை'],
    'men', ['chest', 'waist', 'length', 'shoulder', 'sleeve', 'neck']],
  ['pant', 'garment', 550, 'Pant stitching', 'ప్యాంట్ కుట్టు', 'पैंट सिलाई', 'பேண்ட் தையல்',
    ['pant', 'pants', 'trouser', 'trousers', 'patloon', 'patlun', 'पैंट', 'पैन्ट', 'पतलून', 'ప్యాంట', 'ప్యాంటు', 'பேண்ட', 'பேன்ட'],
    'men', ['waist', 'hip', 'length', 'thigh', 'knee', 'bottom']],
  ['kurta', 'garment', 600, 'Kurta stitching (men)', 'కుర్తా కుట్టు', 'कुर्ता सिलाई', 'குர்தா தையல்',
    ['kurta', 'kurtha', 'kurte', 'कुर्ता', 'कुर्ते', 'కుర్తా', 'குர்தா'],
    'men', ['chest', 'waist', 'length', 'shoulder', 'sleeve', 'neck']],
  ['pyjama', 'garment', 300, 'Pyjama stitching', 'పైజామా కుట్టు', 'पायजामा सिलाई', 'பைஜாமா தையல்',
    ['pyjama', 'pajama', 'payjama', 'paijama', 'pyjamas', 'pajamas', 'पायजामा', 'पजामा', 'पाजामा', 'పైజామా', 'పైజామ', 'பைஜாமா'],
    'men', ['waist', 'hip', 'length', 'bottom']],
  ['nehru_jacket', 'garment', 1200, 'Nehru jacket', 'నెహ్రూ జాకెట్', 'नेहरू जैकेट', 'நேரு ஜாக்கெட்',
    ['nehru jacket', 'jacket', 'waistcoat', 'नेहरू जैकेट', 'जैकेट', 'నెహ్రూ జాకెట', 'నెహ్రూ', 'நேரு ஜாக்கெட', 'நேரு'],
    'men', ['chest', 'waist', 'length', 'shoulder']],
  ['blazer', 'garment', 2800, 'Blazer / coat', 'బ్లేజర్ / కోటు', 'ब्लेज़र / कोट', 'பிளேசர் / கோட்',
    // "coat" matches the whole word only, so "petticoat" is not a blazer
    ['blazer', 'coat', 'ब्लेज़र', 'ब्लेजर', 'कोट', 'బ్లేజర', 'కోటు', 'பிளேசர', 'ப்ளேசர', 'கோட்'],
    'men', ['chest', 'waist', 'length', 'shoulder', 'sleeve']],
  ['sherwani', 'garment', 4000, 'Sherwani', 'షేర్వాణీ', 'शेरवानी', 'ஷெர்வானி',
    ['sherwani', 'sherwaani', 'शेरवानी', 'షేర్వాణ', 'షేర్వాన', 'ஷெர்வானி', 'செர்வானி'],
    'men', ['chest', 'waist', 'hip', 'length', 'shoulder', 'sleeve', 'neck']],
  ['fall', 'addon', 100, 'Saree fall', 'చీర ఫాల్', 'साड़ी फॉल', 'சேலை ஃபால்',
    // "false" is how the recogniser often writes "fall" in English
    ['fall', 'false', 'फॉल', 'फाल', 'ఫాల', 'ஃபால'],
    'all', []],
  ['pico', 'addon', 60, 'Saree pico', 'చీర పీకో', 'साड़ी पीको', 'சேலை பிக்கோ',
    ['pico', 'picot', 'पीको', 'पिको', 'పీకో', 'పికో', 'பிக்கோ', 'பீக்கோ'],
    'all', []],
  ['zigzag', 'addon', 80, 'Zig zag', 'జిగ్ జాగ్', 'ज़िग ज़ैग', 'ஜிக் ஜாக்',
    ['zig zag', 'zigzag', 'ज़िग ज़ैग', 'जिग जैग', 'जिगजैग', 'ज़िगज़ैग', 'జిగ్ జాగ', 'జిగ్జాగ', 'ஜிக் ஜாக', 'ஜிக்ஜாக'],
    'all', []],
  ['embroidery', 'addon', 600, 'Computer embroidery', 'కంప్యూటర్ ఎంబ్రాయిడరీ', 'कंप्यूटर कढ़ाई', 'கம்ப்யூட்டர் எம்பிராய்டரி',
    ['embroidery', 'कढ़ाई', 'कढाई', 'एम्ब्रॉयडरी', 'ఎంబ్రాయిడర', 'எம்பிராய்டர', 'எம்ப்ராய்டர'],
    'all', []],
  ['alteration', 'addon', 100, 'Alteration', 'ఆల్టరేషన్', 'ऑल्टरेशन', 'ஆல்டரேஷன்',
    ['alteration', 'alter', 'ऑल्टरेशन', 'अल्टर', 'ఆల్టర', 'ஆல்டர'],
    'all', []],
];

export const CUSTOMERS = [
  ['Lakshmi Devi', '9876500001'], ['Priya Sharma', '9876500002'], ['Priya Reddy', '9876500003'],
  ['Fatima Begum', '9876500004'], ['Meena Iyer', '9876500005'], ['Anjali Verma', '9876500006'],
  ['Kavya Rao', '9876500007'], ['Arjun Mehta', '9876500008'],
];
