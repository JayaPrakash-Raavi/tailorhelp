# TailorHelp

TailorHelp keeps orders, measurements and what each customer still owes for a small tailoring shop. This repository is its voice-first counter. Staff tap one button and say what is happening at the counter: a new order, a customer's measurements, a payment, an order that is ready, or a question. They can speak Telugu, Hindi, Tamil, English, or a mix of these. TailorHelp fills in a card, shows it for a quick check, and saves it with one tap or the word "save". It answers questions out loud in the same language.

Built for **India Runs on Voice** (Scaler × Wispr Flow), theme **Livelihoods and small business**. TailorHelp's order book already runs at a working tailoring shop; this repository is the voice counter, built during the hackathon, with made-up demo data only.

## Start it

```bash
docker compose up --build
```

Open **http://localhost:3000**. No keys, accounts or `.env` file are needed.

Without Docker (Node 22.13 or newer, no packages to install):

```bash
npm start
```

## Try it

Use **Chrome or Edge** for speech. Pick a language at the top, tap the microphone and speak. With no microphone, type a sentence, or open **What can I say?** under the microphone and tap an example.

| Say | What happens |
| --- | --- |
| *Lakshmi, two blouses, one with zig zag, ready Friday, advance 300* | A new order for Lakshmi: 2 blouses and zig zag at the shop's prices, ready next Friday, with ₹300 advance |
| *Arjun two shirts and a pant, Saturday, advance 500* | A menswear order: 2 shirts and 1 pant, ready Saturday, ₹500 advance |
| *ప్రియా రెడ్డి బ్లౌజ్ ఛాతీ 34 నడుము 30 పొడవు 15 భుజం 14* | Priya Reddy's blouse measurements, saved as a new version beside the old one |
| *फातिमा ने 500 यूपीआई से दिए* | ₹500 by UPI against Fatima's open order, with the balance read back |
| *ஆர்டர் 2 டெலிவரி ஆச்சு* | Order 2 moves to Delivered |
| *How much does Meena owe?* | Spoken answer: what Meena still owes |
| *Priya paid 200* | Two customers are called Priya, so it asks which one |
| *मीना ने पूरा पैसा दे दिया* | Meena pays her full balance: the amount is filled in from what she owes |
| *Fatima paid 1200 no wait 1000* | A payment of ₹1000: the number after "no wait" replaces the one before it |
| *Lakshmi same as last time* | A new order with the items of Lakshmi's last order, at today's prices |
| *ऑर्डर 3 रद्द करो* | Order 3 is cancelled |
| *show late orders* / *open order 3* / *settings* | Goes to that page or order |
| *save* / *సేవ్* / *सेव करो* / *சேவ்* | Said while a card is open, saves it. *cancel* / *రద్దు* / *रद्द* / *ரத்து* drops it |

While a card is open, a short sentence changes only what it names: *no, advance 600*, *make it 700*, *fall vaddu* (take the saree fall off), *chest 36*, *రేపు* (tomorrow). An order sentence can also carry a discount (*give 50 less*, *650 final*), a trial date (*trial Wednesday*) and a tailor (*Ravi will stitch*).

A link can open the counter with a sentence already said, which is useful for demos:
`http://localhost:3000/?lang=hi&say=मीना का कितना बाकी है?`

## The app

On the first visit TailorHelp asks which language you speak and shows a short welcome once. Each page has its own address (`#orders`, `#customers`, ...), so Back works and a refresh stays put.

- **Home**: today's money, split into cash, UPI and card; counts of late, due-today, ready and tomorrow's orders; who still owes; ready orders the customer has not been told about, each with a WhatsApp Send; the latest orders and payments. **Take an order** goes to the Counter and starts listening.
- **Counter**: the microphone (with the listening language beside it), the card to check, and today's work alongside. Tap **₹X today** to see the day's payments and undo one taken by mistake. The mic keeps listening through pauses until it is tapped again, so a tailor can dictate a whole order in one go: *"Swathi, two dresses. First dress top length 15, waist 30, sleeve 10, back neck deep. Second dress top length 40, shoulder 14."* The card then also shows the measurements and style notes grouped by dress (Dress 1, Dress 2, Top, Pant), each one correctable or removable before Save.
- **Orders**: search, and filter by stage or tailor. Tap an order to change its stage with one tap (with Undo), take a payment, edit it, assign a tailor, add photos of the cloth or design (made smaller on the phone before upload), see its history and what was said when it was taken, read it out loud, or call or WhatsApp the customer. Handing over an order that still owes money asks first. An order taken by dictation shows its measurements and notes, and **Bill / Invoice** makes the customer's bill (items and money only, no measurements) to print, copy or send on WhatsApp.
- **Customers**: search, filter to those who owe, and open a customer to see their orders and latest measurements for each garment.
- **Price list**: women's garments, menswear (shirt, pant, kurta, pyjama, Nehru jacket, blazer, sherwani) and extra work such as fall, pico and embroidery. Tap a price to change it; orders already taken keep their price.
- **Settings**: listening engine, theme (light by default, or dark; also switchable from the header), text size, tailors, an owner PIN, backup and restore, Install app, and **Sample data → Reset sample data**, which puts the made-up customers and orders back.

The owner PIN (4 to 6 digits, stored as a salted scrypt hash) is asked before price changes, order edits, photo removal, backup, restore and reset. Backup downloads one JSON file with all orders, customers, payments and measurements; photo files are not in it.

TailorHelp installs as an app on a phone or computer (a web app manifest and a service worker). The screen opens without a connection; saving needs the shop computer running the server.

**With Wispr Flow or any dictation app:** click the typing box, dictate, and press Enter. The box takes whatever a dictation tool types, so a shop that already dictates with Wispr Flow can use it instead of the browser's speech recognition.

## How it works

1. **Hear.** The browser's speech recognition turns speech into text in the chosen language (`te-IN`, `hi-IN`, `ta-IN`, `en-IN`). Optionally, local Whisper (audio stays on the machine) or Sarvam (cloud, best for mixed Indian languages) does this instead.
2. **Understand.** A rule-based parser written for this project reads the sentence in any of the four languages, including mixed sentences:
   - **Numbers** in digits or words: *muppai nalugu*, *ముప్పై నాలుగు*, *चौंतीस*, *முப்பத்து நான்கு* and *thirty-four* all become 34. *ఐదు వందల యాభై* is 550.
   - **Dates**: *Friday*, *శుక్రవారం*, *कल*, *நாளை மறுநாள்*, *the 15th*, *in 3 days*.
   - **Items** from the shop's own price list, in every language the list has.
   - **Customer names across scripts**: Telugu, Devanagari and Tamil script are transliterated and compared by sound, so *లక్ష్మి*, *लक्ष्मी*, *லக்ஷ்மி* and *Laxmi* all find *Lakshmi Devi*, and *లక్ష్మికి* ("for Lakshmi") does too. When two customers match, it asks. When a name is only close, it shows what it heard and offers a new customer, so *Meenakshi* is never booked to *Meena*.
   - **What kind of sentence it is**: an order, measurements, a payment, a stage change, a question, a correction to the open card, or a move to another page.
3. **Check.** The draft opens as a card, already filled in. Nothing is saved until the person at the counter says "save" or taps Save. Anything can be corrected by tapping it or by saying it again.
4. **Save and answer.** The server checks the draft again, saves it in one transaction, and the app speaks a short reply in the same language. When an order becomes ready, it offers a WhatsApp message to the customer.

Optionally, a local model through Ollama gets a second try at what the rules could not read:

- **A sentence the rules could not read** is rephrased into one plain command. Customers, prices and dates are still matched by the rules, so the model cannot invent a customer or a price. Anything off-topic gets `NONE` and changes nothing.
- **A Shop Insights question the rules could not place** ("Lakshmi ka hisaab kya hai?", "kaun se kapde abhi tak liye nahi?", "how was business this week?"). The model only picks which of the shop's fixed questions it is (what is due, who owes, money this week, top customers and so on). That pick becomes a plain question for the rules, and every number is worked out from the shop's own data. Names, periods and garments the rules heard take priority over the model's, and the answer shows **Understood as: …** so a wrong guess is easy to see. A question that is none of these still gets an honest "not sure".

Questions the rules already understand never reach the model. Picks are remembered for repeated wording, a request gives up after 15 seconds, and a missing or slow model leaves the rules' answer unchanged.

## Optional speech and Ollama

All three are off by default, so the app starts with nothing to download and no key.

**Local speech (Whisper)**, so audio never leaves your machine:

```bash
cp .env.example .env          # then set WHISPER_URL=http://whisper:9000
docker compose --profile local-speech up --build
```

Then choose **Settings → Listening → This computer (Whisper)**. The first run downloads the Whisper model. Without a graphics card, the `small` model takes a few seconds per sentence; set `WHISPER_MODEL` to trade speed for accuracy.

**Sarvam speech (cloud)**, the most accurate for Telugu, Tamil, Hindi and English mixed in one sentence:

```bash
cp .env.example .env          # then set SARVAM_API_KEY=<your key from dashboard.sarvam.ai>
docker compose up --build
```

Then choose **Settings → Listening → Sarvam (internet)**. It uses Sarvam's `saaras:v4` model in `codemix` mode (Indian words in their own script, English words in English letters, which the rules read directly). The shop's customer and service names are sent with each sentence as hints, so names come out right. `npm start` also reads `.env`. The key stays on the server; the browser sends the recorded sentence to TailorHelp, which passes it to Sarvam. This option needs internet and costs about ₹30 per hour of audio (a busy shop speaks about 4 hours a month). If the key is missing, the credit runs out, or Sarvam is unreachable, the app says so and the browser speech still works.

**Local model (Ollama)**, for unusual phrasing and Shop Insights questions the rules cannot place:

```bash
# in .env: OLLAMA_URL=http://ollama:11434
docker compose --profile local-ai up --build
docker compose exec ollama ollama pull qwen2.5:3b
```

The default model is `qwen2.5:3b` (about 2 GB; about half a second per question on our test laptop once loaded, longer for the first question while it loads). It reads Hindi, Telugu and Tamil in Latin letters better than `llama3.2`, which picked "summary" for most questions in our test. Set `OLLAMA_MODEL` to use another. Nothing is sent outside the machine and there is no per-question cost.

When one of these is not set, the app says so and carries on without it.

## What it depends on

| Part | Default | If it gets costly or stops working |
| --- | --- | --- |
| Speech recognition | The browser's built-in recognition (Chrome, Edge). Free, no key | Switch to local Whisper (open source, runs on the shop's own machine), or type |
| Better Indian-language speech & AI refinement | Optional Sarvam (`saaras:v4` STT, `bulbul:v3` TTS, `sarvam-105b-conversations` refiner) or Gemini (`GEMINI_API_KEY`), needs a key | Falls back automatically to built-in rules, browser speech, and browser TTS with no key needed |
| Understanding | Rules written for this project, no outside service | Nothing external to lose |
| Unusual phrasing and Shop Insights questions | Optional local Ollama model (`qwen2.5:3b`), free, on the shop's own machine | Turned off, the rules still answer the common questions and say "not sure" for the rest |
| Spoken replies | Browser text-to-speech (or optional Sarvam `bulbul:v3`) | Silent, the answer is still on screen |
| Database | SQLite built into Node | Nothing external |

The default setup uses no paid service and no key. Cloud API keys (`SARVAM_API_KEY`, `GEMINI_API_KEY`) are optional and off by default unless added to `.env`.

## Privacy

- Audio is never stored by TailorHelp. With local Whisper it never leaves the machine. Browser speech in Chrome sends audio to Google (Edge to Microsoft), and the Sarvam option sends it to Sarvam.
- The shop's customers, measurements, money and order photos stay on the shop's own machine, in `data/` (or `DATA_DIR`).
- Demo data is made up. No real customers are included.
- There is no login: TailorHelp is meant to run on the shop's own computer or a trusted shop network. The owner PIN keeps prices, edits and backups with the owner. The server accepts changes only as JSON from its own page, so another website open in the same browser cannot change the shop's data.

## Tests

```bash
npm test               # 128 tests: parser, dictation reader, AI refiner, Sarvam, and Ollama against stand-in servers
npm run test:e2e       # starts the server on a fresh database and checks every API route (200 checks)
npm run test:browser   # drives headless Chrome or Edge through the page in all four languages (233 checks)
npm run test:all       # all three
```

On GitHub, every push runs the tests on Node 22.13 and 24, builds the Docker image, starts it with `docker compose up` and checks that port 3000 answers.

## Project layout

```
server/
  index.js       HTTP server, API, owner PIN, photos, backup, saving a checked draft
  parser.js      sentence -> draft (order, measurements, payment, stage, question, page), and corrections to an open card
  voice-bill.js  dictation reader: measurements grouped by dress, any measurement name, and style notes, in four languages
  ai-refiner.js  optional clean-up of a long dictation by a model (Gemini / Sarvam / Ollama); the rules are the fallback
  text.js        normalising, number words, transliteration, keyword and date matching
  lexicon.js     the words it listens for, in four languages
  local-ai.js    optional local Whisper and Ollama
  sarvam.js      optional Sarvam speech-to-text & natural Indian voice TTS
  db.js          SQLite tables, queries and demo orders; bills from the old Voice Bill tab become orders at start-up
  seed-data.js   the demo price list and made-up customers
public/
  index.html, app.js, i18n.js, style.css                  pages, the customer bill, and screen text in four languages
  sw.js, manifest.webmanifest, icon-*                     install and offline start
test/
  parser.test.js          unit tests for the parser
  voice-bill.test.js      unit tests for the dictation reader in four languages
  dictation-api.test.js   a dictation on the Counter, saved as an order; old bills becoming orders
  ai-refiner.test.js      two-stage AI refiner tests against stand-in Sarvam, Gemini & Ollama servers
  sarvam.test.js          Sarvam speech, against a stand-in server
  local-ai.test.js        the optional local model, against a stand-in Ollama
  e2e.mjs                 the server, end to end
  browser.mjs             the page, in a real browser
```

## License

MIT
