# Bolo Counter

**A voice-first counter for small shops, in Indian languages.**

Staff at a tailoring shop tap one button and say what is happening at the counter: a new order, a customer's measurements, a payment, an order that is ready, or a question. They can speak Telugu, Hindi, Tamil, English, or a mix of these. Bolo Counter fills in the form, shows it for a quick check, and saves it with one tap. It answers questions out loud in the same language.

*Bolo* means "speak". Built for **India Runs on Voice** (Scaler × Wispr Flow), theme **Livelihoods and small business**.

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

Use **Chrome or Edge** for speech. Pick a language at the top, tap the microphone and speak. With no microphone, type a sentence or tap one of the examples under "Try saying".

| Say | What happens |
| --- | --- |
| *Lakshmi, two blouses, one with zig zag, ready Friday, advance 300* | A new order for Lakshmi: 2 blouses and zig zag at the shop's prices, ready next Friday, with ₹300 advance |
| *ప్రియా రెడ్డి బ్లౌజ్ ఛాతీ 34 నడుము 30 పొడవు 15 భుజం 14* | Priya Reddy's blouse measurements, saved as a new version beside the old one |
| *फातिमा ने 500 यूपीआई से दिए* | ₹500 by UPI against Fatima's open order, with the balance read back |
| *ஆர்டர் 2 டெலிவரி ஆச்சு* | Order 2 moves to Delivered |
| *How much does Meena owe?* | Spoken answer: what Meena still owes |
| *Priya paid 200* | Two customers are called Priya, so it asks which one |

A link can also open the counter with a sentence already said, which is handy for demos:
`http://localhost:3000/?lang=hi&say=मीना का कितना बाकी है?`

**Reset demo data** at the bottom of the page puts the made-up customers and orders back.

## How it works

1. **Hear.** The browser's speech recognition turns speech into text in the chosen language (`te-IN`, `hi-IN`, `ta-IN`, `en-IN`). Optionally, a local Whisper service does this instead, so audio never leaves the machine.
2. **Understand.** A rule-based parser written for this project reads the sentence in any of the four languages, including mixed sentences:
   - **Numbers** in digits or words: *muppai nalugu*, *ముప్పై నాలుగు*, *चौंतीस*, *முப்பத்து நான்கு* and *thirty-four* all become 34. *ఐదు వందల యాభై* is 550.
   - **Dates**: *Friday*, *శుక్రవారం*, *कल*, *நாளை மறுநாள்*, *the 15th*.
   - **Items** from the shop's own price list, in every language the list has.
   - **Customer names across scripts**: Telugu, Devanagari and Tamil script are transliterated and compared by sound, so *లక్ష్మి*, *लक्ष्मी* and *லக்ஷ்மி* all find *Lakshmi Devi*. When two customers match, it asks.
   - **What kind of sentence it is**: an order, measurements, a payment, a stage change or a question.
3. **Check.** The draft opens as a normal form, already filled in. Nothing is saved until the person at the counter taps Save. Anything can be corrected by tapping it or by saying it again.
4. **Save and answer.** The server checks the draft again, saves it in one transaction, and the app speaks a short reply in the same language. When an order becomes ready, it offers a WhatsApp message to the customer.

Optionally, a local AI model through Ollama gets a second try at sentences the rules could not read. It only rephrases the sentence into a plain command; customers, prices and dates are still matched by the rules, so the model cannot invent a customer or a price.

## Optional: fully local speech and AI

Both are off by default, so the app always starts with nothing to download.

**Local speech (Whisper)**, so audio never leaves your machine:

```bash
cp .env.example .env          # then set WHISPER_URL=http://whisper:9000
docker compose --profile local-speech up --build
```

Then choose **Speech: Local Whisper** at the top of the page. The first run downloads the Whisper model. Without a graphics card, the `small` model takes a few seconds per sentence; set `WHISPER_MODEL` to trade speed for accuracy.

**Local AI (Ollama)**, for unusual phrasing:

```bash
# in .env: OLLAMA_URL=http://ollama:11434
docker compose --profile local-ai up --build
docker compose exec ollama ollama pull llama3.2
```

When either is not set, the app says so and carries on without it.

## What it depends on

| Part | Default | If it gets costly or stops working |
| --- | --- | --- |
| Speech recognition | The browser's built-in recognition (Chrome, Edge). Free, no key | Switch to local Whisper (open source, runs on the shop's own machine), or type |
| Understanding | Rules written for this project, no AI service | Nothing external to lose |
| Unusual phrasing | Optional local Ollama model | Turned off, the rules still work |
| Spoken replies | The browser's text-to-speech | Silent, the answer is still on screen |
| Database | SQLite built into Node | Nothing external |

No paid API and no secret key anywhere.

## Privacy

- Audio is never stored. With local Whisper it never leaves the machine.
- The shop's customers, measurements and money stay in a database on the shop's own machine.
- Demo data is made up. No real customers are included.

## Tests

```bash
npm test
```

20 tests cover numbers, dates and name matching across scripts, and orders, measurements, payments, stage changes and questions in English, Telugu, Hindi and Tamil.

## Project layout

```
server/
  index.js       HTTP server, API, saving a checked draft
  parser.js      sentence -> draft (order, measurements, payment, stage, question)
  text.js        normalising, number words, transliteration, keyword and date matching
  lexicon.js     the words it listens for, in four languages
  local-ai.js    optional local Whisper and Ollama
  db.js          SQLite tables, queries and demo data
  seed-data.js   the demo price list and made-up customers
public/
  index.html, app.js, i18n.js, style.css   the counter screen
test/
  parser.test.js
```

## License

MIT
