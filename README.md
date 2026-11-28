# TailorHelp

**Your shop's book, on your phone. Now you can speak to it.**

TailorHelp keeps orders, measurements and what each customer still owes for a tailoring and embroidery shop. This is its voice-first counter. Staff tap one button and say what is happening at the counter: a new order, a customer's measurements, a payment, an order that is ready, or a question. They can speak Telugu, Hindi, Tamil, English, or a mix of these. TailorHelp fills in the form, shows it for a quick check, and saves it with one tap. It answers questions out loud in the same language.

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
| *ప్రియా రెడ్డి బ్లౌజ్ ఛాతీ 34 నడుము 30 పొడవు 15 భుజం 14* | Priya Reddy's blouse measurements, saved as a new version beside the old one |
| *फातिमा ने 500 यूपीआई से दिए* | ₹500 by UPI against Fatima's open order, with the balance read back |
| *ஆர்டர் 2 டெலிவரி ஆச்சு* | Order 2 moves to Delivered |
| *How much does Meena owe?* | Spoken answer: what Meena still owes |
| *Priya paid 200* | Two customers are called Priya, so it asks which one |
| *मीना ने पूरा पैसा दे दिया* | Meena pays her full balance: the amount is filled in from what she owes |
| *ऑर्डर 3 रद्द करो* | Order 3 is cancelled |
| *save* / *సేవ్* / *सेव करो* / *சேவ்* | Said while a draft is open, saves it. *cancel* / *రద్దు* / *रद्द* / *ரத்து* drops it |

A link can also open the counter with a sentence already said, which is handy for demos:
`http://localhost:3000/?lang=hi&say=मीना का कितना बाकी है?`

On the first visit TailorHelp asks which language you speak, then shows a short welcome once. After that it opens on **Home**: today's money, counts of late, due-today, ready and tomorrow's orders, who still owes, and the latest orders and payments, with a **Take an order** button that goes to the **Counter** and starts listening. The Counter is the working page: the mic (with the listening language beside it), the card to check, and today's work alongside. Each tab has its own address (`#orders`, `#customers`…), so Back works and a refresh stays put.

Tap any order or customer, anywhere in the app, to open it: change an order's stage with one tap (with Undo), take a payment, edit the order, see what was said when it was taken, or call or WhatsApp the customer. Handing over an order that still owes money asks first. Tap **₹X today** to see the day's payments and undo one; tap a price in the **Price list** to change it. The header has a light/dark switch (Automatic follows the device; Settings has the same choice). **Settings → Sample data → Reset sample data** puts the made-up customers and orders back.

**With Wispr Flow or any dictation app:** click the typing box, dictate, and press Enter. The box takes whatever a dictation tool types, so a shop that already dictates with Wispr Flow can use it instead of the browser's speech recognition.

## How it works

1. **Hear.** The browser's speech recognition turns speech into text in the chosen language (`te-IN`, `hi-IN`, `ta-IN`, `en-IN`). Optionally, local Whisper (audio stays on the machine) or Sarvam (cloud, best for mixed Indian languages) does this instead.
2. **Understand.** A rule-based parser written for this project reads the sentence in any of the four languages, including mixed sentences:
   - **Numbers** in digits or words: *muppai nalugu*, *ముప్పై నాలుగు*, *चौंतीस*, *முப்பத்து நான்கு* and *thirty-four* all become 34. *ఐదు వందల యాభై* is 550.
   - **Dates**: *Friday*, *శుక్రవారం*, *कल*, *நாளை மறுநாள்*, *the 15th*.
   - **Items** from the shop's own price list, in every language the list has.
   - **Customer names across scripts**: Telugu, Devanagari and Tamil script are transliterated and compared by sound, so *లక్ష్మి*, *लक्ष्मी*, *லக்ஷ்மி* and *Laxmi* all find *Lakshmi Devi*, and *లక్ష్మికి* ("for Lakshmi") does too. When two customers match, it asks. When a name is only close, it shows what it heard and offers a new customer, so *Meenakshi* is never booked to *Meena*.
   - **What kind of sentence it is**: an order, measurements, a payment, a stage change or a question.
3. **Check.** The draft opens as a normal form, already filled in. Nothing is saved until the person at the counter says "save" or taps Save. Anything can be corrected by tapping it or by saying it again.
4. **Save and answer.** The server checks the draft again, saves it in one transaction, and the app speaks a short reply in the same language. When an order becomes ready, it offers a WhatsApp message to the customer.

Optionally, a local AI model through Ollama gets a second try at sentences the rules could not read. It only rephrases the sentence into a plain command; customers, prices and dates are still matched by the rules, so the model cannot invent a customer or a price.

## Optional speech and AI

All three are off by default, so the app starts with nothing to download and no key.

**Local speech (Whisper)**, so audio never leaves your machine:

```bash
cp .env.example .env          # then set WHISPER_URL=http://whisper:9000
docker compose --profile local-speech up --build
```

Then choose **Speech: Local Whisper** in Settings. The first run downloads the Whisper model. Without a graphics card, the `small` model takes a few seconds per sentence; set `WHISPER_MODEL` to trade speed for accuracy.

**Sarvam speech (cloud)**, the most accurate for Telugu, Tamil, Hindi and English mixed in one sentence:

```bash
cp .env.example .env          # then set SARVAM_API_KEY=<your key from dashboard.sarvam.ai>
docker compose up --build
```

Then choose **Speech: Sarvam** in Settings. It uses the `saaras:v3` model in `codemix` mode (Indian words in their own script, English words in English letters, which the rules read directly). Set `SARVAM_MODEL=saaras:v4` to use the newer model, which is also given the shop's customer and service names to listen for. The key stays on the server; the browser sends the recorded sentence to TailorHelp, which passes it to Sarvam. This option needs internet and costs about ₹30 per hour of audio (a busy shop speaks about 4 hours a month). If the key is missing, the credit runs out, or Sarvam is unreachable, the app says so and the browser speech still works.

**Local AI (Ollama)**, for unusual phrasing:

```bash
# in .env: OLLAMA_URL=http://ollama:11434
docker compose --profile local-ai up --build
docker compose exec ollama ollama pull llama3.2
```

When one of these is not set, the app says so and carries on without it.

## What it depends on

| Part | Default | If it gets costly or stops working |
| --- | --- | --- |
| Speech recognition | The browser's built-in recognition (Chrome, Edge). Free, no key | Switch to local Whisper (open source, runs on the shop's own machine), or type |
| Better Indian-language speech | Optional Sarvam (cloud, about ₹30 per hour of audio, needs a key) | Switch back to the browser or local Whisper; nothing else changes |
| Understanding | Rules written for this project, no AI service | Nothing external to lose |
| Unusual phrasing | Optional local Ollama model | Turned off, the rules still work |
| Spoken replies | The browser's text-to-speech | Silent, the answer is still on screen |
| Database | SQLite built into Node | Nothing external |

The default setup uses no paid service and no key. Sarvam is the only paid option, and it is off unless you add a key.

## Privacy

- Audio is never stored by TailorHelp. With local Whisper it never leaves the machine. Browser speech in Chrome sends audio to Google (Edge to Microsoft), and the Sarvam option sends it to Sarvam.
- The shop's customers, measurements and money stay in a database on the shop's own machine.
- Demo data is made up. No real customers are included.
- There is no login: TailorHelp is meant to run on the shop's own computer or a trusted shop network. The server accepts changes only as JSON from its own page, so another website open in the same browser cannot change the shop's data.

## Tests

```bash
npm test               # 72 tests: the parser (numbers, dates, names across scripts, every kind of sentence in four languages) and Sarvam speech against a stand-in server
npm run test:e2e       # starts the server on a fresh database and checks every API route (137 checks)
npm run test:browser   # drives headless Chrome or Edge through the page in all four languages (141 checks)
npm run test:all       # all three
```

On GitHub, every push also builds the Docker image, starts it with `docker compose up` and checks that port 3000 answers.

## Project layout

```
server/
  index.js       HTTP server, API, saving a checked draft
  parser.js      sentence -> draft (order, measurements, payment, stage, question)
  text.js        normalising, number words, transliteration, keyword and date matching
  lexicon.js     the words it listens for, in four languages
  local-ai.js    optional local Whisper and Ollama
  sarvam.js      optional Sarvam speech (cloud)
  db.js          SQLite tables, queries and demo data
  seed-data.js   the demo price list and made-up customers
public/
  index.html, app.js, i18n.js, style.css   the counter screen
test/
  parser.test.js   unit tests for the parser
  sarvam.test.js   Sarvam speech, against a stand-in server
  e2e.mjs          the server, end to end
  browser.mjs      the page, in a real browser
```

## License

MIT
