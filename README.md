# VyapariHelp

**Live app:** https://vyaparihelp.onrender.com (tap **Try a demo shop**: no sign-up). The free host sleeps when idle, so the first visit can take up to a minute.

VyapariHelp runs a small shop by voice. It began as the order book of a tailoring shop, and now opens for fifteen kinds of small business: tailor, kirana store, petrol bunk, bike mechanic, laundry, electrician, flower shop, dairy, tiffin centre, pharmacy, stationery, mobile repair, vegetable shop, salon and carpenter. The owner or the customer says what is happening at the counter: a new order or sale, measurements, a payment, something given on credit, a job that is ready, or a question. They can speak Telugu, Hindi, Tamil, Kannada, Bengali, Marathi, Gujarati, Malayalam, Punjabi, Odia, English, or a mix of these. VyapariHelp shows what it heard, what it understood, and the filled-in form, reads it back in the language that was spoken, and asks "say yes to save". The answer is taken by voice.

Each owner signs in with a phone number and a PIN, and gets a shop of their own: its customers, orders and money are in a separate database that no other owner can open.

One mobile number can run several businesses (a kirana store and a petrol bunk, say). **My businesses**, in the sidebar, in Settings and under More on a phone, lists them, opens another with one tap, and adds a new one; each business keeps its own customers, orders, price list and money. **Sign out** is beside it on every page.

Every shop does work the ready-made price list does not have. **Add your own item**, at the top of the Price list, takes a name and a price; or tap the mic beside that form, or say it at the Counter ("Add item hair spa 500", in any of the five languages): the Counter reads it back as a card, and answering "yes" saves it. From then on the item is heard, sold and billed like any other, its price is changed the same way, and its price is the owner's to change. Any item, ready-made or own, can be taken off the list: press and hold it (or tap **Select**), tick more or **Select all**, then **Delete**. Old orders keep their lines, and removed items wait under **Removed items** to be put back. Own items belong to that one business, and with an owner PIN set only the owner can add or remove them. With a Gemini key set, **Add from a photo** beside the form reads a photographed price list — even handwritten, in any of the five languages — into a sheet of items and prices for the owner to check, correct and tick before anything is saved: a new item is added in the language it was written in (and named in all five), and an item already on the list becomes a price change, shown with its price today.

**Two readers, the AI first.** A sentence of about eight words or more (natural speech), or any order sentence the rules left a gap in, is read by the model (Gemini; Sarvam's chat model when Gemini is not set or has run out for the day; or a local Ollama) straight into the card's fields: the customer, the phone, each item with its count and the price said for it, the date, the advance. Its reading is the one the card shows, after the server checks every field against the shop (items only from the price list, a 10-digit phone, a real date, whole rupees, the customer matched the way the rules match one) and the rules fill in whatever it left empty. Where the two readings differ, the rules' reading is kept in an **Also heard** box at the top (*Ready on: Sat, 12 Dec — Use this*), so a wrong guess is never presented as certain: one tap swaps them, and a second tap swaps back. Where they differ on a count or on money (an item's count or price, the advance), the rules' reading is shown first when they placed every number said; otherwise the card turns amber (*Two readings: pick one*) and a spoken "yes" is answered "I heard this two ways" instead of saving. An advance or payment above what the order comes to is marked amber on the card before the save would be refused. The Counter waits at most 2.5 s for the AI on a sentence (`COUNTER_AI_WAIT_MS`): past that the rules' card stands, and a late reading is dropped. A short command (*Lakshmi 2 blouses Friday advance 300*, *advance 500*, *order 12 ready*) is read by the built-in rules alone: instant, exact and free. A reading costs about ₹0.03. A model that is retired or out of quota (it answered 404 or 429) is rested for ten minutes, and one that is down or slow (a 5xx, unreachable, or no reply in time) for two; the next one answers meanwhile. When none answers, the rules' card stands and the card says so.

**The card has a mic of its own.** Once an order is on the card, **Change this by voice** at its foot listens for the change: *Sriram, phone 9000000009, one churidar and two shirts by Monday* puts the customer, the items and the day on that card and lights up the boxes it changed; *blouses 3* sets the count; *advance 500* fills the box; *yes* saves. What is said to the card's mic never takes the card's place: a sentence that was no change to it (a payment, a question) leaves the card as it was and says so. The big mic, tapped while a card is still open, does not start over an unsaved order either: it asks whether to change this card by voice (and lights the card's mic), to save it and then take the next order, or to go back to the card.

**It learns from the owner's corrections, with nothing to do.** When a card is saved after the owner changed the name, items, date or advance (by typing, by saying *make it Saturday*, or with **Use this**), the shop's own database quietly keeps the sentence, what was read, and what was saved. The latest few are shown to the model as examples of how this shop talks, so the next reading of a sentence like it is right. Nothing is asked of the owner, and nothing extra appears on the screen.

For developers: `npm run corrections` collects those corrections from every shop on the machine into `test/real-sentences.new.json` (phone numbers replaced, names kept: look them over). Move the good ones into `test/real-sentences.json`; `npm test` then checks every one, so a mistake that was corrected once can never come back. `npm run accuracy` reads that file (and any others passed to it) through the rules alone and prints how many were read right, by kind of shop and by language, with the ones that were not; `node --env-file=.env scripts/accuracy.mjs --ai` reads them three ways, the rules alone, the AI alone, and the two together (the card the counter shows), and lists the sentences only one of them got right.

**Every card says how it was read.** At the foot of the card, one quiet line, closed until tapped, says who read it and how long it took (*Understood by: rules + Gemini (agreed), in 1.4 s*). Opened, it lists, for that one sentence: the speech engine that heard it (and, when another engine stood in for the chosen one, which and why: *Heard by this phone: cloud speech did not answer (no reply in time)*) and the language, found from the words or taken from the screen; what the shop's own rules for this kind of business read, or left out; whether the AI reader was asked and why (*natural speech*, *a gap*, *Bengali is read by AI first*), or why not (*a short, clear sentence*, *not set up here*); what it filled in or disagrees on; why it did not answer when it did not (*today's limit*, *no reply in time*, *could not be reached*, *resting after a failed try*); the dictation reader's groups; whose reading is shown first and why; how many corrections this shop has taught and how many were shown to the AI for this sentence; and the time on the shop computer. Nothing is saved until the owner presses Save, and the panel says so. **Under the hood** (`/under-the-hood`, linked from the front door's footer, the suppliers' page and Settings) explains the whole path for a visitor, with today's counts for the server (sentences read by the rules alone, by the AI too, AI misses, corrections learned: counts only, nothing of any one shop) from `GET /api/under-the-hood`.

## The Assistant

The **Assistant** page is a conversation, not one sentence at a time. "Send Lakshmi's bill" makes her receipt and tracking links and puts an **Open WhatsApp** button under the answer (a browser opens WhatsApp only from a tap, never from a voice); without a phone number saved, the button copies the links instead. Tap **Start talking** and speak; she answers aloud in the language you spoke and listens again, until you say "stop" in any language, however it comes out ("ఇంక ఆపేసి", "bas karo", "நிறுத்துங்க", "nillisi"; a stop is heard only when nothing else was said with it), or until four seconds pass with nothing said, when she says she has stopped listening and a tap starts her again. It runs on Sarvam end to end: speech-to-text, the chat model that thinks (`sarvam-105b-conversations`), and a woman's voice for each of the five languages.

- **Ask anything about the shop:** who owes the most, what was collected today or this month, a customer's phone, address, measurements and orders, which orders are ready or late, any price.
- **Tell her to add or change:** a customer (name, phone, address, notes), items on the price list and their prices, an order for a customer, a payment, an order's stage, measurements.
- **Nothing is saved without a yes.** Every change is shown on the page, and read aloud by the speaker button when asked; "yes" (said, typed or tapped) saves it, "no" drops it. The model cannot save in the same turn it prepared a change, and with an owner PIN set, price-list changes and order edits still ask for the PIN.
- **She only says "saved" when it is saved.** A yes in your own words counts ("okay, go ahead", "అవును save చేయి", "हाँ कर दो"). If the model claims a save that did not happen, the app asks it again, and failing that tells you plainly that nothing is saved yet. What a turn saved shows under her reply as a chip that opens the order or the customer.
- **Cut in whenever you like.** While she is speaking the microphone stays open; start talking and she stops at once and listens. (Needs Sarvam speech; with the browser's own speech she finishes first.)
- **She speaks the way you spoke.** English gets English; Telugu with English words mixed in gets the same mix. The voice starts on the first sentence while the rest is prepared, and speaks a little briskly (`SARVAM_PACE`, default 1.2).
- **She cannot delete.** There is no action for deleting or cancelling anything; she says it is done on the screen.
- **She cannot make numbers up.** She only reaches the shop through a fixed set of lookups and actions ([server/agent.js](server/agent.js)), and may only change a customer or order she has actually looked up in that conversation.
- **You can see her working.** The ring around the microphone moves with your voice. A strip shows where she is: **Hear → Understand → Answer**. Under what you said it writes **Heard in Telugu + English** (the language your voice was heard in), and above her answer what she did on the way: *Looked up "Ravi": 1 found*, *Worked out the price*, *Got it ready, not saved yet*, *Saved*. The sentence being spoken is lit as she says it.
- **She works in every kind of shop.** In a shop that sells over the counter, *two soaps and half a kilo of sugar* is a walk-in sale paid in full; *Ravi, one kilo rice, on credit* goes on Ravi's account; *100 rupees of sugar* is worked out in kilos. In a mechanic's or a phone repairer's shop she notes the bike number, the phone model or the problem with the job, and finds a job again by its number plate.

### How a sentence travels

1. **The microphone.** The browser records while you speak. A level meter, many times a second, moves the ring on the screen and decides when your voice has stopped (and, while she is talking, whether you have cut in).
2. **Speech to text.** The recording goes to the server and on to Sarvam (`saaras:v4`), which writes it down in the language spoken, mixed languages included. With no Sarvam speech, the browser's own recognition does this. When Sarvam fails on a sentence, the same fallback chain as the Counter's takes over (see **Speech fallback** below): she says so in a few words and listens again with the phone's own speech, so the sentence is only said once more.
3. **Understanding.** The sentence, the shop's price list and the conversation so far go to the chat model with a fixed set of tools: look-ups (customers, orders, the day's money, what something costs) and *prepare* tools (an order or sale, a payment, a customer, a price). A prepare tool saves nothing: it returns the change in words, with the amounts already worked out by the app.
4. **Checks, before anything is said.** The server reads the reply first. "Saved" may only be said when this turn saved something. A rupee amount must be one a tool gave. An order that was only talked about is taken down the way the Counter's rules read it. An item put in place of the one that was said (tea for coffee) is sent back. A tick such as *urgent* or *parcel* is kept, or taken off, only when its word was heard, and a table or number plate said with an order is noted even when the model leaves it out. A reply in the wrong language is asked for again, and "shall I save it?" is asked in the language spoken. Once something is saved, that question is not asked again. A trailing "anything else?" is dropped. A lock code or password that was said is removed before the sentence reaches the model.
5. **Yes, then save.** Only a yes in a later turn saves, through the same checked save as the Counter. A yes is a yes only when nothing else was said with it: *yes, and one more soap* is a correction, not a yes.
6. **The voice.** The reply is split into sentences and sent to Sarvam's voice (`bulbul:v3`) one at a time, so she starts speaking on the first sentence while the rest is prepared.

The Assistant needs `SARVAM_API_KEY` and the internet; customer names and phone numbers it looks up are sent to Sarvam to form the answer. Without the key the page says so in a card ("The Assistant is resting": what still works, and a button to the Counter), and the Counter works as before with its built-in rules. Everything of ours that cannot be used on a phone is told the same way, in a card that stays rather than a toast that goes: a blocked microphone or a browser without speech (with typing offered), cloud speech not set up, used up for the day, or not answering a sentence (the phone's own speech listens), the Assistant off or done for the day, and the shop's computer out of reach (with a Try again). `SARVAM_AGENT_MODEL` changes the model, `SARVAM_VOICE` sets one voice for every language, `AGENT=off` switches the Assistant off, and `AGENT_DEBUG=1` prints each step the model takes in the server log.

Built for **India Runs on Voice** (Scaler × Wispr Flow), theme **Livelihoods and small business**. Our first user is our mother, Saritha Raavi, who runs a tailoring shop in Kandukur, Andhra Pradesh, and keeps her orders in a paper book; she has said an order to the app in Telugu, and it worked. This repository is the voice counter, built during the hackathon, with made-up demo data only.

## Start it

```bash
docker compose up --build
```

Open **http://localhost:3000**. No keys or `.env` file are needed. The first page lists the businesses: pick one (or tap the microphone and say it), give the shop a name, a phone number and a PIN, and the shop opens empty, with its price list ready (tick **Start with sample customers and orders** to begin with made-up ones instead).

To run it the old way, as one tailoring shop with no sign-in (and to keep using a `data/tailorhelp.db` from before), start it with `SINGLE_SHOP=1`.

Without Docker (Node 22.13 or newer, no packages to install):

```bash
npm start
```

## Languages

Eleven: **Telugu, Hindi, Tamil, Kannada, English**, and since December **Bengali, Marathi, Gujarati, Malayalam, Punjabi and Odia**, about nine in ten people in India. Every screen, the welcome page, all fifteen kinds of shop with their price lists, the detail boxes, the yes and no, and Sarvam's voice work in each, and a sentence can mix any of them with English.

The first five have the built-in word lists, so they are understood even with no model at all. The six newer ones are **read by the model first** (Gemini, or a local Ollama): a sentence in one goes to the model whatever its length, which fills the order card from the shop's own price list, or rewrites a payment, a stage change or a question as a plain command for the rules. The rules still catch what they can on their own (the price list's names in that language, numbers in any script). Without a model, those six show and speak in their own language, but a sentence in them is understood only partly; word lists for them can be added the way the first five have them.

The newer languages' text is made by `node --env-file=.env scripts/translate.mjs` from the English (it keeps what is already done, checks every placeholder and tag, and leaves anything doubtful in English): `public/i18n-more.js` for the screens and `server/lang-more.js` for the business data. Marathi is told from Hindi by the language the screen is set to, as they share a script.

## Try it without signing up

Every one of the fifteen kinds of shop has a demo. **Try a demo shop** on the welcome page (the hero, the bar, the phone menu and the foot of the page) opens a chooser of all fifteen, each with its icon and its name in the screen's language; the kirana store is first and has the focus, as the home page's sentence is a kirana's and works there as it is. Each card on `/businesses` has its own **Try its demo**, **Just try it, no sign-up** opens a demo of the business chosen in the sign-up form, and inside a demo shop the banner on Home offers **Try another kind of shop** (the same chooser, at `/businesses?demo`). Whichever way, it is a shop with sample customers and orders at once: nothing to fill in, which suits a hackathon judge or a curious shopkeeper. A demo looks like a busy shop of its kind: after the six sample orders, a month of work for about twenty regulars (busier at the weekend; a job shop's work at every stage, one customer with two orders open), today's sales paid by cash and UPI with one on credit and one paid in part, a few who owe and some who paid part of it back, and supply orders to the demo sellers at every stage, so "close the day", "monthly report", "remind everyone who owes", the Supplies tab and the sellers' boards all have something true to show. It is dated from today and made the same way every time (`server/demo-data.js`). A shop that signs up with the sample unticked starts empty, and only a demo shop has made-up supply orders. A demo never stops halfway: it is removed only after a day without use (`DEMO_IDLE_MINUTES`), and if the server restarts and loses its files (Render's free plan does), the page quietly opens a fresh demo instead of the sign-up page. While the app is open in view, it knocks every ten minutes so a free host does not fall asleep. Opening demo shops is limited per address (30 in ten minutes) and for the whole server (`DEMO_SHOPS_PER_HOUR`, 300 an hour), and photos are capped (6 to an order; 40 MB to a shop, 10 MB to a demo shop), so a public link cannot fill the disk. A removed demo takes its share links and supply orders with it, and its shop number is never given to another shop.

**Spending limits.** Sarvam and Gemini are paid. Each shop gets 500 cloud calls a day and each internet address 3,000 (`AI_SHOP_DAILY`, `AI_CALLER_DAILY`, and `AI_ALL_DAILY` for the whole server, which `render.yaml` sets to 20,000 a day). A day is India's day: the limits start afresh at midnight IST. A little before a limit the app reports the cloud services as off, so the page uses the browser's own speech and the built-in rules: nothing in progress fails. A sentence sent to cloud speech once the limit is reached goes to local Whisper instead when one is set (Whisper is never counted), or the phone's own speech hears it again.

**A job's own price.** Where work is taken in (tailor, mechanic, carpenter, repairs), a price said with one thing is its price: *door work 5000*, *Fan repair for Sunil 300*, *Lakshmi blouse 500*. A number that belongs to *advance* stays the advance, and in a shop that sells over the counter *sugar 50* is never read as a price.

## A shop owner's first day

1. **Open the link** (Chrome or Edge on a phone or computer). Pick your language at the top, then tap your kind of business, or tap **Say your business** and say it.
2. **Sign up**: the shop's name, your mobile number and a PIN of 4 to 8 digits. That number and PIN are how you sign in from any phone. The shop starts empty, with only its price list: tick **Start with sample customers and orders** (unticked to begin with) to try things out on made-up customers first. The same box is there when adding another business, and the server puts the sample in only when it is ticked.
3. **Try it**: on the Counter, tap the microphone and say an order or a sale the way you would tell a helper (*Lakshmi, two blouses, ready Friday, advance 300* / *Ramesh, 2 kg rice, on credit*). Check the card and say *yes*. With no microphone, type the sentence, or tap **Fill by typing**.
4. **Make it yours**: on the **Price list**, tap any price to change it, or add your own items (or say *add item hair spa 500*). With a Gemini key, **Add from a photo** reads your paper price list.
5. **Go live**: while the sample data is there, Home says so. Tap **Start using it for real** (twice, to be sure): the sample customers, orders and money go, and your price list stays as you set it. **Settings → Sample data** has the same button.
6. **Every day**: take orders and sales at the Counter, mark jobs ready on **Orders**, take payments (*Fatima paid 500*), and ask questions (*who owes money?*, *how much came in today?*). Home shows the day at a glance.
7. **Staff on the same phone**: set an **Owner PIN** in Settings. Price changes, edits, photo removal, backup, restore and reset then ask for it. It is separate from your sign-in PIN.
8. **More than one business**: **My businesses** adds another (a kirana and a petrol bunk under one number) and moves between them; each keeps its own customers, prices and money.
9. **Keep it safe**: **Settings → Backup** downloads everything as one file, and **Restore** puts it back. **Settings → Sign-in PIN** changes your PIN and signs out every other phone. **Sign out** is in the sidebar (under More on a phone).

A wrong PIN five times locks that number for ten minutes; others on the same Wi-Fi can still sign in. There is no PIN recovery by SMS yet, so keep the PIN somewhere safe.

## Try it

Use **Chrome or Edge** for speech. Pick a language at the top, tap the microphone and speak. With no microphone, type the same sentence in the box under it, or open **What can I say?** and tap an example. And for no sentence at all, the **Fill by typing** button beside the microphone (and **New order** on the Orders page) opens the same card blank, to fill in by hand: in a shop that sells over the counter it starts as a walk-in sale, paid in full. Spoken, typed or tapped, it is one card, checked and saved the same way. The examples there are made from the shop's own price list, so a kirana store sees sales of rice and oil, and a mechanic sees services and repairs. The table below is a tailor's.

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
| *send Lakshmi's bill on WhatsApp* / *लक्ष्मी को बिल भेजो* / *లక్ష్మికి బిల్లు పంపండి* / *order 3 ka bill bhejo* | Her latest order's bill and tracking links are made ready, with one tap to open WhatsApp (a browser opens WhatsApp only from a tap, never from speech). The **Send** column on the Orders page does the same |
| *yes* / *అవును* / *हाँ* / *ஆமாம்* (or *save*) | Once the card is on the screen, VyapariHelp listens for the answer by itself: *yes* saves it. *no* / *cancel* / *రద్దు* / *रद्द* / *ரத்து* drops it |
| *undo* / *that was wrong* / *गलत हो गया* / *తప్పు అయింది* / *cancel the last payment* | The last thing saved (an order taken today, a payment, a stage, a price) comes up as a card that takes it back; *yes* does it. With a card still unsaved, it drops that card |
| *change order 3 to Saturday* / *ऑर्डर 3 बदलो शनिवार* / *ఆర్డర్ 3 మార్చు శనివారం* / *Arjun ka order badlo 3 shirts* | The saved order opens as its edit card with the change already on it; *yes* saves it (with the owner PIN, where one is set) |
| *blouse price 600* / *चीनी का रेट 48 करो* / *బ్లౌజ్ ధర 600* | A price card for the price list; *make it 650* changes it, *yes* saves it (owner PIN where set). With an order card open, it is that order's price instead |
| *Reddy* / *the second one* / *दूसरी वाली* / *రెండో ఆవిడ* | When two customers match (*Priya paid 200*), the card asks aloud which one, and this answers it |
| *3 blouses* / *3 ब्लाउज* (with an order card open) | Said with no name, it changes the count on the open card instead of starting another |
| *take payment* / *deliver anyway* / *पैसे लो* / *ऐसे ही दे दो* / *డబ్బు తీసుకో* / *అలాగే ఇచ్చేయ్* | The answer to "still due: take payment first, or deliver anyway?". *Take payment* puts up the payment for what is due, and after its yes, the handing over |
| *speak Hindi* / *हिंदी में बोलो* / *తెలుగులో మాట్లాడు* | The screen, the voice and the listening change language |
| *open supplies* / *assistant* / *reports* / *सामान दिखाओ* / *సరుకులు చూపించు* | Goes to Supplies, the Assistant, or Shop Insights |
| *call Lakshmi* / *find Lakshmi* / *लक्ष्मी का नंबर* / *లక్ష్మి నంబర్* | Her page, with her number said aloud (the Call button is one tap: a browser rings only from a tap) |
| *order 2 reels black thread* / *काला धागा 2 रील मंगाओ* / *నల్ల దారం 2 రీళ్లు తెప్పించు* | The Supplies page with them in the order, read back; *yes* (or *place the order*) sends it, *no* empties it |
| *Meena two blouses and Kavya one kurti* | Two orders: Meena's card first; after its *yes* (or *no*), Kavya's |
| *Lakshmi ki do blouse, 700, advance 300* | A sum said with the items is what they cost: 2 blouses at ₹350 each (*400 each* is each) |
| *read it back* / *మళ్ళీ చెప్పు* / *ऑर्डर बताओ* / *ஆர்டர் சொல்* / *ಆರ್ಡರ್ ಹೇಳಿ* | The open card is said again in full, measurements included, and the answer is listened for. After a save, the order just saved is told back. Nothing changes, so the next sentence is simply the next order. The card and the saved panel also have a **Read to me** button |
| *Kavya's order ready on 25th* / *Kavya ka lehenga 2 din late hoga* / *Arjun's shirt change to 3 shirts* | Her open order (the one with the item said) opens as its edit card, with the new date or count on it. With several open orders it asks which one. A new order of something the customer already has open asks "Arjun already has order #6. Change it, or a new order?" |
| *what did I earn today* / *aaj ka hisaab* / *galla kitna hua* | The money that came in today, cash and UPI apart |
| *close the day* / *din band karo* / *monthly report* | The day's close (or the month's), as a card and spoken: sales, cash and UPI, credit given and collected, and the three who owe the most |
| *remind everyone who owes* | Everyone who owes, each with a WhatsApp reminder one tap away, and how many were left out for want of a phone number |

The Counter listens like a conversation. Tap the microphone once and talk: each thing it hears lands on the screen in writing, in the same words, and it listens again, so an order can be given in several breaths. Say *stop* (*stop hearing me*, *that is all*, *ఆపు*, *बस*, *நிறுத்து*, *ನಿಲ್ಲಿಸಿ*), or tap the microphone, and everything said becomes one form, quietly — the speaker button (*Read this to me*) or *read it back* says it aloud when asked. Three silences in a row end the listening the same way.

While a card is open, a short sentence changes only what it names: *no, advance 600*, *make it 700*, *fall vaddu* (take the saree fall off), *chest 36*, *రేపు* (tomorrow). An order sentence can also carry a discount (*give 50 less*, *650 final*), a trial date (*trial Wednesday*) and a tailor (*Ravi will stitch*).

In a shop that sells over the counter (kirana, petrol, pharmacy, vegetables and so on), a sentence such as *two kg rice and one litre oil, paid by UPI* is saved as a finished sale, paid in full. *Ramesh, one kg sugar, on credit* is put on Ramesh's account, and *Ramesh paid 200* takes it off. Credit said as a sum, with no items (*Lakshmi 500 udhaar*, *लक्ष्मी 500 उधार*, *write 500 in Lakshmi's khata*), is money she owes, never a payment: a sale on credit of one **Goods** line for that sum, a hidden item every selling shop has and that is never on the price list. Money said with a payment word (*Lakshmi paid 500*, *Lakshmi ne 500 diye*) stays a payment. A sale with no name goes to a walk-in customer. An item the shop does not sell is named on the card (*Maggi isn't on your price list*) with a button that adds it to the price list, and the sentence is read again once it is there.

**How much was asked for.** What is sold loose is sold in parts, in the words people use: *half kg sugar*, *pav kilo rice*, *250 grams*, *one and a half kg*, *पौने दो किलो चीनी*, *అరకేజీ పంచదార*, *கால் கிலோ சர்க்கரை*, *ಮುಕ್ಕಾಲು ಕೆಜಿ ಸಕ್ಕರೆ*, *500 ml oil*, *half dozen banana*, *half plate idli*, *half moora jasmine*. Each line is priced to the nearest rupee (half a kilo at ₹45 is ₹23) and written the way it is said: **250 g**, **1½ kg**. *100 rupees of sugar*, or at a petrol bunk just *petrol 500*, is that much money's worth, worked out in kilos or litres. In a xerox shop *20 pages 3 copies* is 60 pages. What is sold whole stays whole: nobody is sold half a soap. On the card the amounts asked for most are one tap away (250 g, 500 g, 1 kg, 2 kg; at a pump ₹100, ₹200, ₹500, ₹1,000). An item of your own can carry its unit: *add item ragi 60 rupees per kg* is sold as *half kg ragi* from then on.

**What each shop notes.** Besides the items, every kind of shop keeps the few things it needs, said in the same sentence and shown in their own boxes on the card: a mechanic the number plate, the bike, the km reading and the problem (*Ravi puncture, bike number AP 09 AB 1234, urgent*); a petrol bunk the vehicle number and *full tank*; a phone repairer the model, the problem and the lock code (kept on the card only: never read aloud, and never sent to a model); an electrician or carpenter the address and the work; a laundry the count of clothes; a tiffin centre *parcel* and the table; a pharmacy the doctor; a xerox shop *both sides*, colour and paper size; a kirana, vegetable, flower or dairy shop *home delivery* and the address.

**Answering the card.** *yes, save it*, *go ahead*, *हाँ कर दो*, *అవును save చేయి* save the card; *no, leave it* closes it. Words that only close a sentence (*thank you*, *done*, *that's all*) never change the card and never become the customer's name. An answer word doing other work is not an answer: *correct it* asks for a change and *close the bill* may mean finish it, so neither saves nor drops the card. *one more* adds one to the only item on the card.

A long dictation is written down as it was said. *A dress and a top* is one dress and one top. Numbers said with no name (*4, 5, 34*) are not guessed into measurements: they are kept together as a note. *Neck deep* is written as **Neck: (deep)**. The whole sheet is shown in one language, the one that was spoken, even when Telugu and English were mixed.

A link can open the counter with a sentence already said, which is useful for demos (sign in first):
`http://localhost:3000/?lang=hi&say=मीना का कितना बाकी है?`

## The app

On the first visit VyapariHelp asks which language you speak and shows a short welcome once. Every page has a clean address: the front door's home page and the shop are both at `/` (which one depends on being signed in), the fifteen kinds of shop are at `/businesses`, signing in is `/signin`, and the shop's pages are `/orders`, `/customers`, `/supplies` and so on, so Back works and a refresh stays put. Old `.html` and `#tab` links still lead to the right page.

- **Home**: today's money, split into cash, UPI and card; counts of late, due-today, ready and tomorrow's orders; who still owes; ready orders the customer has not been told about, each with a WhatsApp Send; the latest orders and payments. **Take an order** goes to the Counter and starts listening.
- **Counter**: the microphone (with the listening language beside it), the card to check, and today's work alongside. Tap **₹X today** to see the day's payments and undo one taken by mistake. The mic keeps listening through pauses until it is tapped again, so a tailor can dictate a whole order in one go: *"Swathi, two dresses. First dress top length 15, waist 30, sleeve 10, back neck deep. Second dress top length 40, shoulder 14."* The card then also shows the measurements and style notes grouped by dress (Dress 1, Dress 2, Top, Pant), each one correctable or removable before Save.
- **Orders**: search, and filter by stage or tailor. Tap an order to change its stage with one tap (with Undo), take a payment, edit it, assign a tailor, add photos of the cloth or design (made smaller on the phone before upload), see its history and what was said when it was taken, read it out loud, or call or WhatsApp the customer. Handing over an order that still owes money asks first. An order taken by dictation shows its measurements and notes, and **Bill / Invoice** makes the customer's bill (items and money only, no measurements) to print, copy or send on WhatsApp.
- **Customers**: search, filter to those who owe, and open a customer to see their orders and latest measurements for each garment.
- **Price list**: women's garments, menswear (shirt, pant, kurta, pyjama, Nehru jacket, blazer, sherwani) and extra work such as fall, pico and embroidery. Tap a price to change it; orders already taken keep their price.
- **Settings**: listening engine, theme (light by default, or dark; also switchable from the header), text size, tailors, your sign-in PIN, an owner PIN, backup and restore, Install app, and **Sample data**: **Start using it for real** takes the made-up customers and orders out (the price list stays), and **Reset sample data** puts them back.

The owner PIN (4 to 6 digits, stored as a salted scrypt hash) is asked before price changes, order edits, photo removal, backup, restore and reset. Backup downloads one JSON file with all orders, customers, payments and measurements; photo files are not in it.

VyapariHelp installs as an app on a phone or computer (a web app manifest and a service worker). The screen opens without a connection; saving needs the shop computer running the server.

## Supplies: what the shop buys, from partner sellers

A shop also has to buy what its work uses: thread and hooks for a tailor, engine oil and brake pads for a mechanic, rice and oil by the bag for a kirana. **Supplies** (in the side menu, and under More on a phone) lets the owner order them from partner sellers, who deliver and are paid on delivery (UPI or cash). Each seller pays VyapariHelp a commission on every delivered sale (`COMMISSION_PCT`, 5% by default); the shop pays the seller's own price and never sees the commission.

- **Running low:** from the shop's own orders of the last two weeks ("40 blouses: 2 reels of black thread?"), one tap to add.
- **Said or typed:** *2 reels black thread and one packet blouse hooks* fills the order, in any of the eleven languages' item names (and through Wispr Flow). Said at the Counter, with *order* or a supply word (*mangao*, *తెప్పించు*), it opens the Supplies order with every line on it: a supply whose name holds a word that is also on the shop's price list (*blouse hooks*, *saree fall*) is still a supply, never a sale, while *Lakshmi 2 blouse stitching 700* stays a customer's order.
- **Followed to the door:** Sent → Accepted → Out for delivery → Delivered; an order the seller has not taken up yet can be called off.
- **Partner sellers' page** (`/suppliers`): a seller signs in, sees new orders, accepts, sends out and marks them delivered and paid, and sees the month's sales, VyapariHelp's commission and what they keep. Linked from the welcome page.

**Becoming a partner seller:** *Become a partner seller* (in the sellers' page's top bar, its hero, its sign-in card and its footer) opens the sign-up window at `/suppliers/signup` (Back closes it, as `/signin` does for shops). A seller gives their business name, the owner's name, a 10-digit mobile number, a PIN (4 to 8 digits, typed twice), their area and city, which of the 15 kinds of shop they supply, a UPI ID if they like, and ticks that VyapariHelp's commission is 5% of each delivered sale. Each wrong field is named in the seller's own language; a number that is already a seller is told to sign in.

1. **Price list:** signed up, they land on their board with *My price list* open, started from the usual items for the kinds of shop they chose (from `server/supplies-data.js`). They change prices, untick what they do not sell, and add their own items (name, unit, price, and which of their shops it is for). They can change it any time from *My price list*.
2. **Waiting:** a new seller is *pending*. They can sign in and keep pricing, under *Waiting for VyapariHelp to approve you*, but no shop sees them.
3. **Approved:** VyapariHelp approves (or rejects) them under *New partner sellers* on `/admin` (signed in with the same `ADMIN_PIN`). Approved, their items reach the shops of those kinds; rejected, they are hidden from shops again, and their board says so.
4. **First order:** a shop's order for their items arrives on their board, with the chime.

**More than one seller for the same kind of shop:** the shop still sees one short list. Each item comes from the approved seller who asks the least for it (on a tie, the seller who joined first), and when there is more than one seller the item's tile says whose it is. A basket with items from two sellers becomes one order to each. So a new seller wins a shop's orders with a better price, and the Supplies page never doubles up (`catalogFor` in `server/market.js`).

Sign-ups are limited per caller (`SELLER_SIGNUPS_PER_HOUR`, 5 by default); asking which numbers are already sellers (a sign-up with a taken number) is limited like wrong sign-ins, and a seller's PIN is kept as a salted scrypt hash.

**New-order alerts:** on the sellers' page, *Turn on new-order alerts* makes each new order chime and show a notification ("New order from Lakshmi Tailors: ₹100"), with the count in the tab's title, also while the page is in the background. *Read new orders aloud* (off unless chosen, by a tap or by saying "read new orders aloud") also says each one as it arrives, in the seller's language: "New order 12 from Lakshmi Tailors: Black thread × 4. ₹120, Cash on delivery."

### A partner seller's board, by voice

Partner sellers work the way shops do at the Counter: the big mic on their board (or the box beside it, where Wispr Flow or a phone's voice keyboard types; a whole phrase is sent by itself) takes what they say in their own language, reads it back, and acts only after a yes.

| Said | What happens |
|---|---|
| "accept order 12" · "ऑर्डर 12 ले लो" · "ఆర్డర్ 12 తీసుకో" | "Order 12 from Lakshmi Tailors, ₹120. Accept it? Say yes or no." Yes: it moves to *On the way* |
| "order 12 is out for delivery" · "ऑर्डर 12 भेज दिया" · "ఆర్డర్ 12 పంపించాను" | read back; after the yes it is out for delivery (accepted first, if it was still new) |
| "delivered order 12" · "Lakshmi Tailors' order delivered" · "రవి టైలర్స్ ఆర్డర్ డెలివరీ అయింది" | the shop is found by its name, however it is spelt and in whichever script; if two of its orders fit, it asks which number |
| "decline order 12" · "ऑर्डर 12 रद्द करो" · "ఆర్డర్ 12 రద్దు చేయి" | read back, declined after the yes |
| "what are my new orders?" · "read my orders" · "मेरे नए ऑर्डर बताओ" · "నా కొత్త ఆర్డర్లు చదువు" | read aloud: each order's number, shop, items, total and how it is paid |
| "how much did I sell this month?" · "my commission" · "इस महीने कितना बेचा" · "ఈ నెల ఎంత అమ్మాను" | the month's sales, VyapariHelp's commission and what they keep, read aloud |
| "call Lakshmi Tailors" | the card shows *Call Lakshmi Tailors*: a phone dials only on a tap, so it says to tap it |
| "black thread is now 35 rupees" · "काला धागा 35 रुपये" · "నల్ల దారం ధర 35" | "Black thread is ₹30 now. Make it ₹35?" Yes: saved to their price list, which opens to show it. "thread price 35" asks *black or white?* |
| "add zip packet 20 rupees" · "stop selling buttons" · "बटन बंद करो" · "sell buttons again" | an item of their own added (name, unit, price), or one taken off or put back, after the yes |
| "read new orders aloud" · "stop reading new orders aloud" | the read-aloud setting, at once |

"Yes" is any plain yes ("yes", "haan", "అవును", "ok go ahead"; `public/answers.js`, as on the Counter), or the *Yes, do it* button; "no" or *No* leaves everything as it was. After reading a change back, the mic opens by itself for the answer, twice at most. Every reply is shown in a live region and spoken: in Sarvam's voice when the server has it, else the phone's own voice for that language.

How it is understood: `POST /api/supplier/understand` (`server/seller-voice.js`) reads the sentence with rules for English, Hindi and Telugu (numbers in digits of any script or in words, "order twelve", "పన్నెండు"; order numbers; status words; shop names matched by sound across scripts; item names in every language the price list has). A sentence the rules cannot read, or one in another language, is rewritten as a plain English command by the AI when one is set (`rephraseSeller` in `server/local-ai.js`), and the same rules then read that. Either way every order, shop, item and price is checked against the seller's own orders and price list: an order that is another seller's is "not one of your orders", exactly as a number that does not exist; a price is only ever for an item on their list. Nothing is changed by understanding: after the yes the page uses the same routes a tap does (`PATCH /api/supplier/orders/:id`, `PUT /api/supplier/price-list`). A seller may send `SELLER_TURNS_PER_MINUTE` sentences a minute (30 by default).

Hearing follows the shop app's chain: the recording goes to `POST /api/supplier/transcriptions` (cloud speech, with the seller's shop and item names as hints; this computer's Whisper when the cloud fails), and when neither can write it down the page says so in a few words and the phone's own speech recognition listens at once; with none of these, the box is ready to type in. Paid speech is counted against the seller's own day (`AI_SHOP_DAILY`), as a shop's is.

**Signing up by voice:** at the top of the sign-up window, *Fill by voice* (or the box beside it) takes one sentence, "Sri Lakshmi Tailoring Materials, owner Ravi, 90000 12345, Begum Bazaar Hyderabad, I sell to tailors and salons", and fills the business name, owner, mobile number, area and kinds of shop (`POST /api/suppliers/understand`, limited per caller). Every field is still checked as typed ones are, and the PIN is always typed: a PIN said in the sentence is never read. Someone not signed up yet is heard by the phone's own speech (or types or dictates): the paid cloud speech is for signed-in sellers only.

**VyapariHelp's dashboard** (`/admin`, signed in with `ADMIN_PIN`, see Privacy): commission earned and supplies sold (this month and in all), what is on its way and the commission it will bring, shops signed up and demo shops tried, the orders and money going through the shops, each partner seller's sales, the latest supply orders, and the new partner sellers waiting to be approved or rejected (with their kinds of shop and price lists). Refreshes by itself; made for showing how the business earns.

The demo partner sellers and their price lists are in `server/supplies-data.js` (made-up businesses, one per kind of shop that buys, approved from the start, marked `demo` in `market.db`); sellers who sign up are added beside them and are never demo. Sellers, their price lists and the orders live in their own `market.db`, beside the accounts and apart from every shop's data.

**Demo and real are kept apart.** The demo sellers' PIN is public (shown on `/suppliers`), so they serve only demo shops:

- A **demo shop** (*Try a demo shop*, no sign-up) sees and orders from the demo sellers only. So does a `SINGLE_SHOP=1` install: it starts with the sample data, has no sign-in, and its orders carry no shop name or phone.
- A **signed-up shop** sees only approved sellers who signed up. A kind of shop with none yet shows *Supplies coming soon for Tailor shop* (in the owner's language) on the Supplies tab, when supplies are asked for at the Counter, and from the Assistant; never a demo seller.
- The server holds to it when an order is placed (`placeOrder` in `server/market.js`): an item of a seller of the other kind is refused (403, `supply_wrong_seller`), whatever the page sent.
- A seller's board, ledger and order moves cover only orders from shops of their own kind, and a demo seller is never shown a real shop's name or phone.
- Orders from before this (when a signed-up shop could order from a demo seller) are marked with their shop's kind at start; one still open across the two is called off (the shop sees it cancelled: a made-up seller never delivers), and delivered or cancelled ones stay in the shop's own list only. None is on any seller's board or in any ledger.
- The dashboard counts only real orders (a signed-up shop with a real seller) as sales and commission; demo orders have their own tile and are never counted as earnings.

`SUPPLIER_DEMO_PIN` (4 to 8 digits, default 1234) is the demo sellers' PIN, applied at every start: change it and restart to rotate it (whoever was signed in as a demo seller is signed out). The sellers' page lists the demo sign-ins only while it is 1234.

## Works with Wispr Flow

[Wispr Flow](https://wisprflow.ai) types what is said into any box, on a computer and through its keyboard on a phone. VyapariHelp is built to take that as speech:

- **Hands-free.** A whole phrase arriving at once (as Flow, or any voice keyboard, puts it in) is taken as said: a bar runs along the box ("Reading it in a moment…") and it is sent by itself, no Enter. With the card open, a dictated **"Yes."** saves it, and the box is emptied for the next sentence. Typing letter by letter is never sent by itself, and any key pressed during the moment waits instead. This works in the Counter, the Assistant and the question box.
- **Flow as the way of listening.** *Settings → Listening → Wispr Flow*: every microphone button then puts the cursor in the box for Flow (with a one-line hint) instead of opening the browser's listening, and the card no longer listens for the yes itself.
- **Flow's polished writing reads right.** Flow adds punctuation, capitals and formatting, so the counter reads `₹1,000.` and `₹1,50,000.` as the amounts they are, a spoken list turned into `1. Two kurtis 2. One lehenga` or `- 2 shirts` lines without taking the line numbers for quantities, `+91 98765-43210` as a phone, and Hinglish or Telugu-English written in English letters (*Lakshmi ke liye do blouse, Friday tak chahiye*). These are in `test/real-sentences.json`, so they stay right.

Why it fits: Flow's next step in India is beyond Hindi and beyond the office. A small shop's counter is where voice earns its keep every day, in all eleven of VyapariHelp's languages, mixed with English, and often on a phone.

## How it works

1. **Hear.** The browser's speech recognition turns speech into text in the chosen language (`te-IN`, `hi-IN`, `ta-IN`, `en-IN`). Optionally, local Whisper (audio stays on the machine) or Sarvam (cloud, best for mixed Indian languages) does this instead, with a fallback chain when it fails (below).
2. **Understand.** A rule-based parser written for this project reads the sentence in any of the five languages, including mixed sentences:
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

Then choose **Settings → Listening → Sarvam (internet)**. It uses Sarvam's `saaras:v4` model in `codemix` mode (Indian words in their own script, English words in English letters, which the rules read directly). The shop's customer and service names are sent with each sentence as hints, so names come out right. `npm start` also reads `.env`. The key stays on the server; the browser sends the recorded sentence to VyapariHelp, which passes it to Sarvam. This option needs internet and costs about ₹30 per hour of audio (a busy shop speaks about 4 hours a month). If the key is missing, the app says so in a card and the browser's speech listens from the start. `SARVAM_STT_TIMEOUT_MS` (default 12000) is how long one sentence may take before it is given up on.

**Speech fallback.** A spoken sentence is not lost when an engine fails. On the Counter, the card's own mic, the yes after a read-back, Ask, Supplies and the Assistant alike:

1. **Cloud speech fails on a sentence** (no answer within the timeout, unreachable, a 5xx or other error, the key refused, out of Sarvam credit, the day's limit reached, or no words back): the server sends the **same recording** once to local Whisper if `WHISPER_URL` is set, and answers `{ text, engine: 'local', fellFrom: 'cloud', why }` (`why` is `slow`, `down`, `limit`, `empty` or `resting`). One hop, never a loop; Whisper is not counted against the day's limit. A cloud that was down or slow is then rested for 2 minutes (10 when out of credit or the key was refused) and sentences go straight to Whisper; a clip with no words is not rested.
2. **No engine on the server could write it down** (no Whisper, or Whisper failed too): the error carries `fallback: 'browser'`, `from` and `why`. The page shows a short notice and says, in the shop's language, *"Cloud speech didn't answer. Say it once more, this phone will listen."*, and the browser's own recognition starts listening at once: no menu, no typing. For the next 2 minutes (10 after a credit problem) the phone listens first, then the chosen engine is tried again. Whisper chosen in Settings that fails is handled the same way.
3. **This browser cannot listen either:** the same few words, and the type box is focused.

Every card says which engine heard it and why another stood in. Nothing is saved until the owner says yes, whichever engine heard it.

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
| Speech recognition | The browser's built-in recognition (Chrome, Edge). Free, no key | Cloud speech failing on a sentence: the same audio to local Whisper, else the browser listens again at once; then type |
| Better Indian-language speech & AI refinement | Optional Sarvam (`saaras:v4` STT, `bulbul:v3` TTS, `sarvam-105b-conversations` refiner) or Gemini (`GEMINI_API_KEY`), needs a key | Falls back automatically to built-in rules, browser speech, and browser TTS with no key needed |
| Understanding | Rules written for this project, no outside service | Nothing external to lose |
| Unusual phrasing and Shop Insights questions | Optional local Ollama model (`qwen2.5:3b`), free, on the shop's own machine | Turned off, the rules still answer the common questions and say "not sure" for the rest |
| Spoken replies | Browser text-to-speech (or optional Sarvam `bulbul:v3`) | Silent, the answer is still on screen |
| Database | SQLite built into Node | Nothing external |

The default setup uses no paid service and no key. Cloud API keys (`SARVAM_API_KEY`, `GEMINI_API_KEY`) are optional and off by default unless added to `.env`.

## Privacy

- Audio is never stored by VyapariHelp. With local Whisper it never leaves the machine. Browser speech in Chrome sends audio to Google (Edge to Microsoft), and the Sarvam option sends it to Sarvam.
- With Sarvam set up, cloud speech is also sent the shop's customer names and price-list item names as spelling hints, and the Assistant (Sarvam's chat model) is sent what its look-ups return: customers' names, phone numbers, addresses and notes, orders and amounts. They go to Sarvam only to answer that request (under Sarvam's own terms), and to no one else.
- The shop's customers, measurements, money and order photos stay on the shop's own machine, in `data/` (or `DATA_DIR`).
- **Add from a photo** (only with a Gemini key set) sends that one photo — the price list the owner chose to have read — to Google for reading. It is not stored by VyapariHelp, and no other photo leaves the machine.
- Demo data is made up. No real customers are included.
- Each owner signs in with a phone number and a PIN of 4 to 8 digits (stored as a salted scrypt hash). Five wrong PINs from one address lock that number for that address for ten minutes (a stranger cannot lock the owner out), and 20 wrong PINs for one number from anywhere lock it for the rest of that hour; later tries never stretch a lock. An unknown number takes as long to answer as a wrong PIN. Behind a proxy (Render), `TRUST_PROXY=1` takes the caller's address from the proxy's headers; otherwise forwarding headers are ignored. Every shop has its own database and photo folder under `data/shops/`, and every request is answered from the signed-in owner's shop only. Nothing of a shop is served to a visitor who is not signed in.
- Inside a shop, the owner PIN from Settings still keeps prices, edits and backups with the owner. The server accepts changes only as JSON from its own page, so another website open in the same browser cannot change the shop's data.
- **The dashboard** (`/admin`) shows every shop's counts and decides which partner sellers reach the shops, so it is locked apart from the shops. Without `ADMIN_PIN` it opens only on the server's own computer. On a public link (Render) set `ADMIN_PIN` to a passphrase of **at least 8 characters** (words and spaces are fine; it need not be digits). A shorter one is refused at start with a warning, and the dashboard stays closed to everyone but the server's own computer. The passphrase is asked for once: the server answers with a random session token in an `HttpOnly`, `SameSite=Strict` cookie (`Secure` over https) for `/api/admin` only, kept on the server as a hash, in memory, for 8 hours from sign-in (`ADMIN_SESSION_SECONDS`); *Sign out*, or a restart of the server, ends it. Nothing of the passphrase is kept in the browser. Five wrong tries from one address lock that address for 15 minutes, and 30 wrong tries from anywhere in an hour lock all dashboard sign-in for 15 minutes (a session already open keeps working); each wrong try and each lock is logged with the time and address, never what was typed. Changes from the dashboard are refused from any other site, and the page runs under a strict Content-Security-Policy (as do every other page and the customers' receipt and tracking pages: only the page's own scripts run). Who approved or rejected each seller, and when, is kept (`decided_by`: the session, which the log ties to the address it signed in from).
- This is a hackathon build: the sign-in cookie is not marked Secure unless the site is served over HTTPS, and there is no way yet to reset a forgotten PIN.

## Addresses and API

Pages: `/` (the front door's home page, or the shop once signed in), `/signin` and `/signup` (windows over the home page), `/businesses` (every kind of shop, to open one or try its demo; for an owner, to add another; the old `/add-business` leads there), the shop's pages `/counter`, `/assistant`, `/orders`, `/customers`, `/prices`, `/supplies`, `/settings`, the partner sellers' `/suppliers` (and its sign-up window, `/suppliers/signup`), the business dashboard `/admin`, how it works inside `/under-the-hood`, and the links sent to customers, `/receipt/<token>` and `/track/<token>`. Old `.html` and `#tab` addresses still lead to the right page.

The JSON API. Every request with a body sends `content-type: application/json`, and a request from another website that would change anything is refused.

| Area | Routes |
|---|---|
| Account | `POST /api/accounts` (open a shop) · `POST /api/demo-shops` · `POST /api/session` (sign in) · `DELETE /api/session` (sign out) · `GET /api/me` · `PUT /api/me/pin` · `PUT /api/me/shop` (switch business) · `GET`/`POST /api/shops` · `GET /api/businesses` |
| The counter | `GET /api/state` · `POST /api/counter/understand` (a sentence to a card) · `POST /api/counter/save` · `POST /api/transcriptions?lang=&engine=cloud` (audio to text) · `POST /api/speech` (text to audio) · `POST /api/prices/from-photo` |
| Orders | `GET /api/orders/:id/history` · `POST /api/orders/:id/share-links` (receipt and tracking links) · `POST /api/orders/:id/photos` |
| Assistant | `POST /api/assistant/messages` (streams) · `DELETE /api/assistant/conversation` |
| The shop's data | `GET`/`PUT /api/backup` (download, restore) · `PUT /api/sample-data` (put the samples back) · `DELETE /api/sample-data` (start fresh) |
| Supplies (shop) | `GET /api/supplies` · `POST /api/supplies/understand` · `POST /api/supply-orders` · `PATCH /api/supply-orders/:id` (`{ "status": "cancelled" }`) |
| Partner sellers | `POST /api/suppliers` (sign up; pending until approved, signed in at once) · `POST /api/suppliers/understand` (`{ text }` → the sign-up fields it names, never a PIN) · `POST`/`DELETE /api/supplier/session` · `GET /api/supplier` (with `features`: which speech it has) · `GET`/`PUT /api/supplier/price-list` · `PATCH /api/supplier/orders/:id` (`{ "status": … }`) · `GET /api/supplier/demo-accounts` |
| A seller's board by voice | `POST /api/supplier/understand` (`{ text, lang }` → `{ kind, say, confirm, … }`: `move` with `orderId`, `status`, `steps`; `price` / `add_item` / `item_on` with `itemId`, `price`, `name`, `unit`, `on`; `read_orders`, `ledger`, `call` with `phone`, `speak_new`, `ask`, `refuse` with `reason`, `unknown`; it changes nothing) · `POST /api/supplier/transcriptions?lang=&engine=cloud` (audio → `{ text, engine, fellFrom, why }`, or `fallback: "browser"`) · `POST /api/supplier/speech` (`{ text, lang }` → `{ audio }`) |
| VyapariHelp | `GET`/`POST`/`DELETE /api/admin/session` (`{ "pin": "…" }`: is the dashboard signed in, sign in, sign out) · `GET /api/admin/stats` · `GET /api/admin/sellers?status=pending` · `PATCH /api/admin/sellers/:id` (`{ "status": "approved" }` or `"rejected"`) · `GET /api/health` · `GET /api/under-the-hood` (today's counts for the whole server, open) |

## Tests

```bash
npm test               # real sentences shops said, an owner's whole journey (sign-up, a day's work, a second business, restarts, going live, a new PIN), the assistant in every kind of shop, the counter in every kind of shop, quantities and units, what each shop notes, yes and no, parser, dictation reader, sheet language, shops and sign-in, AI refiner, the price-list photo reader, Sarvam, Ollama, the voice audit (351 sentences, 11 languages, 8 kinds of shop: no dangerous misread, exact-reading rates may not fall) and one test per cause it found, credit said as a sum, the day's close and orders changed by name, cloud services that hang or fail, sign-in limits, numbers never reused, older databases, demo and real sellers kept apart, a seller's board and the price list by voice (38 files, 355 tests, 2,779 assertions written)
npm run test:e2e       # starts the server on a fresh database and checks every API route (264 checks)
npm run test:browser   # drives headless Chrome or Edge through the app in five languages (322 checks), through sign-up, sales by weight and by money, what a mechanic notes, your own items, a photographed price list, an order filled by hand with no sentence, selecting and deleting items, a kirana's counter (a typed sentence not understood, credit said as a sum, an item not on the list, the close of the day, reminders), a second business and sign-out (264 checks), through a conversation with the Assistant (41 checks), through cloud speech that never answers, heard again by the phone, a blocked mic on every tab, two readings to pick from and an advance above the total (75 checks), through requests that never come back (17 checks), and through a partner seller's board by voice (68 checks: `node test/browser-seller-voice.mjs`), and every page loaded under its Content-Security-Policy with not one violation (58 checks). A partner seller's first day, sign-up to approval to a first order, is `node test/browser-sellers.mjs` (122 checks)
npm run test:all       # all three
```

**Voice accuracy.** A voice audit read 266 sentences owners say, across 8 kinds of shop and all 11 languages, by the rules alone with no AI key. Dangerous misreads (credit lost, a supply request saved as a sale, wrong money, a payment or a cancel never said) went from 27 to 0, and exact readings from 72% to 99% (263 of 266). Since then 85 sentences have been added (credit said as a sum, orders changed by name, the day's money and its close; then a judge's review: returns and refunds, which must never become a sale or money received, a discount on its own, number words such as *dus* and *pachpan*, and times such as *shaam 5 baje* that are never counts): of all 351, 348 are read exactly right (99%) and none dangerously. Before the review's fixes, 31 of the 42 sentences it added were dangerous misreads. The audit's sentences were used to find and fix the causes, and the 85 since were written with the features they test, so all 351 are the tuning set: 99% says the fixes hold, not how a real shop's sentences through a real microphone fare; that field accuracy is the next thing to measure. The audit is now a regression test (`test/voice-corpus.test.js`).

The Assistant's tests use a stand-in for the chat model that makes, on cue, each mistake the real one has been seen to make (talking of a sale without taking it down, a total of its own, tea for coffee, a tick nobody asked for, the wrong language, "anything else?"), and check that what is saved and said is right all the same.

On GitHub, every push runs the tests on Node 22.13 and 24, builds the Docker image, starts it with `docker compose up`, and checks that port 3000 answers, an owner can sign up, and the Counter understands a sentence.

## Project layout

```
server/
  index.js       HTTP server, API, sign-in, owner PIN, photos, backup, saving a checked draft
  accounts.js    owners: phone and PIN, sign-in sessions, lockout after wrong PINs
  businesses.js  the fifteen kinds of shop: price list, own words and example sentences in five languages
  seller-voice.js  a partner seller's board by voice: orders moved on, read out, the month, a shop called, the price list; sign-up from one sentence
  voice-commands.js  the rest of the day by voice: undo, a saved order changed, a new price, the language, pages, a customer called, supplies, which customer
  agent.js       the Assistant: the model's tools, what it may prepare, and the checks on what it says and saves
  quantity.js    how much was asked for: half a kilo, 250 grams, a quarter dozen, 500 rupees of petrol, pages and copies
  details.js     what each kind of shop notes on an order (number plate, parcel, address, lock code), read from what was said
  sheet-lang.js  which language was spoken, and a dictation's sheet written wholly in that language
  parser.js      sentence -> draft (order, measurements, payment, stage, question, page), and corrections to an open card
  voice-bill.js  dictation reader: measurements grouped by dress, any measurement name, and style notes, in five languages
  ai-refiner.js  optional clean-up of a long dictation by a model (Gemini / Sarvam / Ollama); the rules are the fallback
  admin.js       the dashboard's sign-in: ADMIN_PIN rules, sessions, lockout after wrong passphrases
  market.js      the supplies marketplace: partner sellers, their price lists, orders and commission (market.db)
  supplies-data.js the partner sellers and what each kind of shop buys, with how fast its work uses each up
  second-read.js a long sentence read by the model straight into the card, checked, and merged with the rules' reading;
                 the owner's corrections kept and shown to the model as examples
scripts/
  corrections.mjs collects owners' corrections into new test cases (npm run corrections)
  text.js        normalising, number words, transliteration, keyword and date matching
  lexicon.js     the words it listens for, in five languages
  local-ai.js    optional local Whisper and Ollama
  sarvam.js      optional Sarvam speech-to-text & natural Indian voice TTS
  db.js          one SQLite database per shop, its tables, queries and demo orders
  seed-data.js   the demo price list and made-up customers
public/
  welcome.html, welcome.js                                the front door: home (/) and the businesses (/businesses), opening a shop, signing in
  index.html, app.js, i18n.js, style.css                  pages, the customer bill, and screen text in five languages
  units.js, answers.js                                    used by the page and the server alike: units and line totals; what counts as a yes or a no
  voice.js                                                speaking and hearing, shared by the shop app and the sellers' page: voices, the speech fallback chain, dictation
  seller.html, seller.js                                  the partner sellers' page, with its board by voice
  sw.js, manifest.webmanifest, icon-*                     install and offline start
test/
  parser.test.js          unit tests for the parser
  voice-bill.test.js      unit tests for the dictation reader in five languages
  dictation-api.test.js   a dictation on the Counter, saved as an order; old bills becoming orders
  ai-refiner.test.js      two-stage AI refiner tests against stand-in Sarvam, Gemini & Ollama servers
  sarvam.test.js          Sarvam speech, against a stand-in server
  speech-fallback.test.js a failing cloud speech (500, a hang, out of credit, no words, the day's limit): Whisper hears the same audio, or the page is told to listen
  local-ai.test.js        the optional local model, against a stand-in Ollama
  e2e.mjs                 the server, end to end
  sheet-lang.test.js      a dictation written down as said, in one language
  shops.test.js           sign-up (empty unless the sample is ticked), sign-in, one shop closed to another, sales and credit, every business in five languages
  counter-shops.test.js   the Counter in every kind of shop: quantities, money's worth, details, corrections to an open card
  units.test.js           units, parts of a unit, line totals and how a quantity is written and said
  details.test.js         what each shop notes, read in five languages; a lock code never passed on
  answers.test.js         a yes, a no, and what is neither; closing words never become a customer
  voice-coverage.test.js  undo, a saved order changed, a new price, the language, pages, supplies, which customer: English, Hindi, Telugu, and a newer language through a stand-in model
  agent.test.js           the Assistant against a stand-in model: look-ups, read-back, save only after a yes
  agent-shops.test.js     the Assistant in other kinds of shop, and each check on what the model does
  browser.mjs             the page, in a real browser
  browser-shops.mjs       the front door, a new shop, sales by weight and by money, signing out, in a real browser
  seller-voice.test.js    a seller's board by voice: every command in English, Hindi and Telugu, shops by name, their own orders and items only, nothing before the yes, sign-up from one sentence
  browser-seller-voice.mjs  the board by voice in a real browser: said, read back, yes; orders read aloud; the price list by voice; Telugu; sign-up by voice
  browser-sellers.mjs     a partner seller signs up at /suppliers/signup, prices their list, waits, is approved on /admin, gets an order (1300 and 390 wide)
  admin-security.test.js  the dashboard's sign-in: no session no data, lockouts (per address and for all), cookie attributes, sign-out, expiry, a short ADMIN_PIN, other sites refused, the passphrase never sent back
  seller-signup.test.js   seller sign-up checks, pending and unseen, the price list, approval and rejection, the cheapest seller per item, rate limits
  demo-sellers.test.js    demo sellers serve only demo shops: real shops never see them (list, Counter, Assistant), "coming soon", orders refused, boards, ledgers and the dashboard kept apart, SUPPLIER_DEMO_PIN rotation
  browser-agent.mjs       the Assistant page in a real browser: the conversation, its steps, Yes and No
  browser-speech.mjs      cloud speech that never answers, in a real browser: the phone listens at once, the card says why
  browser-timeouts.mjs    requests that never come back: "That took too long", the spinner stops, the next try works; a hung Assistant rests and returns
  browser-csp.mjs         every page loaded under its Content-Security-Policy with not one violation
  voice-corpus.test.js    the voice audit: 351 sentences (the audit's 266 and 85 since), 11 languages, 8 kinds of shop, rules only; no dangerous misread, exact-reading rates may not fall
  counter-credit-close.test.js  credit said as a sum (never a payment), an item not on the list named, the day's money, its close, the monthly report and reminders, orders changed by the customer's name
  voice-root-causes.test.js  one test for each cause the voice audit found (A to L), and the misreadings found since
  real-sentences.test.js  sentences shops really said and were once read wrong (test/real-sentences.json)
  owner-journey.test.js   an owner's whole journey: sign-up, a day's work, a second business, restarts, PIN guessing, backup and restore
  price-list-voice.test.js  the price list by voice: new items (one or several), new prices, taking off, bringing back, renaming, in English, Hindi and Telugu
  agent-supplies.test.js  the Assistant orders supplies: read back, placed only after a yes, cancelling, an item not sold, no seller yet
  market.test.js          supplies: ordered, delivered and paid; each shop and each seller sees only its own; the commission
  demo.test.js            a demo shop: its own sample data, kept apart, removed once idle
  languages.test.js       the six newer languages: every screen, business and item named, the language told from the script
  reliability.test.js     a cloud service that hangs, fails or runs out of credit: time limits, resting, /api/health, recovery
  security-fixes.test.js  numbers never given out twice, links tied to their orders, a removed demo shop's links and orders gone
  signin-limits.test.js   wrong PINs for owners and sellers: per number and address, per number from anywhere, never stretched
  migrations.test.js      databases from older versions: every row kept, no number used before handed out again
  secrets.test.js         a phone's lock code kept on the order's card, never sent to an AI reader
  second-read.test.js     the AI second reader: its answer checked against the shop, the two readings merged
  price-photo.test.js     the photographed price list, against a stand-in server
```

## License

MIT
