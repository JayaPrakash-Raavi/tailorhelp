// What each kind of shop buys to do its work, from the partner sellers who sell it: thread and hooks for
// a tailor, engine oil and brake pads for a mechanic, rice by the bag for a kirana. A seller pays
// VyapariHelp a commission on each sale (COMMISSION_PCT); the shop pays the seller's price.
//
// An item: [key, name in English (with its unit in brackets), price, use]
// use says how fast the shop's own work uses it up, so the app can say when it is running low:
//   { of: [the shop's price-list keys], per: how many of those use up one of this }
//   { of: 'all', per: n }: any of the shop's work
// The sellers are made-up businesses for the demo; real partners replace them.

const GARMENTS = ['blouse', 'churidar', 'kurti', 'lehenga', 'dress', 'top', 'shirt', 'pant', 'kurta', 'pyjama', 'nehru', 'blazer', 'sherwani'];

export const SELLERS = [
  { key: 'tailor', business: 'tailor', name: 'Sri Lakshmi Tailoring Materials', area: 'Begum Bazaar, Hyderabad', phone: '9000000101', items: [
    ['thread_black', 'Black thread (reel)', 30, { of: GARMENTS, per: 8 }],
    ['thread_white', 'White thread (reel)', 30, { of: GARMENTS, per: 10 }],
    ['hooks', 'Blouse hooks (packet)', 40, { of: ['blouse'], per: 10 }],
    ['buttons', 'Buttons (packet of 100)', 60, { of: ['shirt', 'kurta', 'blazer', 'sherwani', 'nehru'], per: 12 }],
    ['zips', 'Zips (dozen)', 120, { of: ['churidar', 'dress', 'pant', 'lehenga'], per: 12 }],
    ['lining', 'Lining cloth (metre)', 70, { of: ['blouse'], per: 2 }],
    ['fall_roll', 'Saree fall (roll)', 150, { of: ['fall'], per: 10 }],
    ['needles', 'Machine needles (packet)', 50, { of: GARMENTS, per: 40 }],
  ] },
  { key: 'mechanic', business: 'mechanic', name: 'Ravi Auto Spares', area: 'Kukatpally, Hyderabad', phone: '9000000102', items: [
    ['engine_oil', 'Engine oil (litre)', 380, { of: ['oil_change', 'service'], per: 1 }],
    ['brake_pads', 'Brake pads (set)', 260, { of: ['service', 'brakes'], per: 4 }],
    ['spark_plug', 'Spark plug', 120, { of: ['service'], per: 3 }],
    ['tube', 'Tyre tube', 220, { of: ['puncture'], per: 6 }],
    ['chain_lube', 'Chain lube (bottle)', 180, { of: ['service', 'chain'], per: 10 }],
    ['air_filter', 'Air filter', 150, { of: ['service'], per: 5 }],
  ] },
  { key: 'kirana', business: 'kirana', name: 'Sharma Wholesale Traders', area: 'Osmangunj, Hyderabad', phone: '9000000103', items: [
    ['rice_bag', 'Rice (25 kg bag)', 1350, { of: ['rice'], per: 25 }],
    ['sugar_bag', 'Sugar (50 kg bag)', 2100, { of: ['sugar'], per: 50 }],
    ['dal_bag', 'Toor dal (30 kg bag)', 3900, { of: ['dal'], per: 30 }],
    ['oil_tin', 'Cooking oil (15 litre tin)', 2100, { of: ['oil'], per: 15 }],
    ['atta_bag', 'Wheat flour (25 kg bag)', 900, { of: ['atta'], per: 25 }],
    ['soap_box', 'Soap (box of 72)', 2400, { of: ['soap'], per: 72 }],
  ] },
  { key: 'laundry', business: 'laundry', name: 'Clean Supplies Co.', area: 'Ameerpet, Hyderabad', phone: '9000000104', items: [
    ['detergent', 'Detergent (5 kg)', 650, { of: 'all', per: 60 }],
    ['hangers', 'Hangers (100)', 400, { of: 'all', per: 150 }],
    ['covers', 'Plastic covers (100)', 180, { of: 'all', per: 100 }],
    ['starch', 'Starch (1 kg)', 120, { of: ['iron', 'starch'], per: 40 }],
  ] },
  { key: 'salon', business: 'salon', name: 'Style Salon Supplies', area: 'Dilsukhnagar, Hyderabad', phone: '9000000105', items: [
    ['blades', 'Blades (box of 100)', 250, { of: ['shave', 'haircut'], per: 100 }],
    ['shaving_cream', 'Shaving cream (tube)', 90, { of: ['shave'], per: 30 }],
    ['shampoo', 'Shampoo (1 litre)', 300, { of: ['haircut', 'kids_haircut', 'hair_wash'], per: 40 }],
    ['towels', 'Towels (dozen)', 600, { of: 'all', per: 300 }],
  ] },
  { key: 'tiffin', business: 'tiffin', name: 'Annapurna Bulk Foods', area: 'Malakpet, Hyderabad', phone: '9000000106', items: [
    ['rice_bag', 'Rice (25 kg bag)', 1350, { of: ['meals', 'rice'], per: 120 }],
    ['oil_tin', 'Cooking oil (15 litre tin)', 2100, { of: 'all', per: 400 }],
    ['parcel_boxes', 'Parcel boxes (100)', 350, { of: 'all', per: 100 }],
    ['idli_rava', 'Idli rava (25 kg bag)', 1100, { of: ['idli', 'dosa'], per: 300 }],
  ] },
  { key: 'mobile', business: 'mobile', name: 'Mobile Spares Hub', area: 'Jagdish Market, Hyderabad', phone: '9000000107', items: [
    ['tempered_glass', 'Tempered glass (pack of 50)', 750, { of: ['glass', 'tempered'], per: 50 }],
    ['battery', 'Phone battery', 450, { of: ['battery'], per: 1 }],
    ['charging_port', 'Charging port', 120, { of: ['port', 'charging'], per: 1 }],
    ['back_covers', 'Back covers (pack of 20)', 800, { of: 'all', per: 60 }],
  ] },
  { key: 'electrician', business: 'electrician', name: 'Power Electricals', area: 'Secunderabad', phone: '9000000108', items: [
    ['wire_roll', 'Wire roll (90 metres)', 1800, { of: 'all', per: 40 }],
    ['switches', 'Switches (box of 20)', 500, { of: ['switch', 'switchboard'], per: 20 }],
    ['tape', 'Insulation tape (10 rolls)', 150, { of: 'all', per: 30 }],
    ['fan_capacitor', 'Fan capacitor', 60, { of: ['fan'], per: 2 }],
  ] },
  { key: 'carpenter', business: 'carpenter', name: 'Timber & Hardware Mart', area: 'Bholakpur, Hyderabad', phone: '9000000109', items: [
    ['nails', 'Nails (kg)', 120, { of: 'all', per: 4 }],
    ['fevicol', 'Wood glue (1 kg)', 320, { of: 'all', per: 5 }],
    ['sandpaper', 'Sandpaper (pack of 20)', 160, { of: 'all', per: 10 }],
    ['hinges', 'Hinges (dozen)', 360, { of: ['door', 'window', 'cupboard'], per: 6 }],
  ] },
  { key: 'stationery', business: 'stationery', name: 'Book & Paper Depot', area: 'Koti, Hyderabad', phone: '9000000110', items: [
    ['a4_ream', 'A4 paper (ream of 500)', 280, { of: ['xerox', 'print', 'colour'], per: 500 }],
    ['toner', 'Toner cartridge', 1600, { of: ['xerox', 'print'], per: 2000 }],
    ['pens_box', 'Pens (box of 50)', 250, { of: ['pen'], per: 50 }],
    ['notebooks', 'Notebooks (dozen)', 360, { of: ['notebook'], per: 12 }],
  ] },
  { key: 'flowers', business: 'flowers', name: 'Gudimalkapur Flower Market Agent', area: 'Gudimalkapur, Hyderabad', phone: '9000000111', items: [
    ['garland_thread', 'Garland thread (roll)', 80, { of: ['garland', 'jasmine'], per: 20 }],
    ['carry_bags', 'Carry bags (100)', 120, { of: 'all', per: 100 }],
    ['banana_fibre', 'Banana fibre (bundle)', 60, { of: ['jasmine', 'kanakambaram'], per: 30 }],
  ] },
  { key: 'vegetables', business: 'vegetables', name: 'Bowenpally Market Wholesale', area: 'Bowenpally, Hyderabad', phone: '9000000112', items: [
    ['carry_bags', 'Carry bags (100)', 120, { of: 'all', per: 100 }],
    ['crates', 'Plastic crates', 350, { of: 'all', per: 500 }],
    ['scale_battery', 'Weighing scale battery', 150, { of: 'all', per: 1000 }],
  ] },
  { key: 'dairy', business: 'dairy', name: 'Dairy Packaging Supplies', area: 'Uppal, Hyderabad', phone: '9000000113', items: [
    ['curd_cups', 'Curd cups (100)', 250, { of: ['curd'], per: 100 }],
    ['milk_covers', 'Milk covers (100)', 90, { of: ['milk'], per: 100 }],
  ] },
  { key: 'pharmacy', business: 'pharmacy', name: 'MedPack Supplies', area: 'Koti, Hyderabad', phone: '9000000114', items: [
    ['paper_bags', 'Medicine paper bags (500)', 300, { of: 'all', per: 500 }],
    ['bill_rolls', 'Bill paper rolls (10)', 250, { of: 'all', per: 400 }],
  ] },
];

export const COMMISSION_PCT = Number(process.env.COMMISSION_PCT) > 0 ? Number(process.env.COMMISSION_PCT) : 5;
