// Speaking and hearing in the browser, shared by the shop app (app.js) and the partner sellers' page (seller.js).
// Speaking: Sarvam's natural voice when the server has it, else the phone's own voice for that language (never
// an American voice reading Telugu). Hearing: the same fallback chain as the Counter. The words are recorded
// here and sent to the server, which asks cloud speech (Sarvam) and, when that fails, this computer's Whisper;
// when neither could write them down, the server says so (fallback: 'browser'), the page says it in a few words,
// and the phone's own speech recognition listens at once, so only the sentence is said again. With none of
// these, the box to type in (where Wispr Flow or a voice keyboard types too) is the way in.

const recognition = () => window.SpeechRecognition || window.webkitSpeechRecognition;

// A browser loads its voices a moment after the page: asked too early the list is empty, and the first
// reply in Telugu, Hindi or Tamil would be lost. So the list is waited for, briefly.
export const browserVoices = () => new Promise((resolve) => {
  const have = speechSynthesis.getVoices();
  if (have.length) { resolve(have); return; }
  let done = false;
  const finish = () => { if (!done) { done = true; resolve(speechSynthesis.getVoices()); } };
  speechSynthesis.addEventListener('voiceschanged', finish, { once: true });
  setTimeout(finish, 1200);
});
// The clearest voice this device has for a language: an Indian one, and a natural-sounding one, first.
export function bestVoice(voices, lang) {
  const mine = voices.filter((v) => v.lang.replace('_', '-').toLowerCase().startsWith(lang));
  const score = (v) => (/-in$/i.test(v.lang.replace('_', '-')) ? 4 : 0) + (/natural|neural|online/i.test(v.name) ? 2 : 0) + (/google/i.test(v.name) ? 1 : 0);
  return mine.sort((a, b) => score(b) - score(a))[0] ?? null;
}

// A reply cut into sentences for the voice; short ones are kept together. Each part knows where it
// sits in the text (start, end), so the screen can light up the words while they are being said.
export function voiceSpans(text) {
  const str = String(text);
  const found = [...str.matchAll(/[^.!?।]+[.!?।]+["')\]]*\s*|[^.!?।]+$/g)].map((m) => ({ say: m[0].trim(), end: m.index + m[0].length })).filter((p) => p.say);
  const out = [];
  for (const p of (found.length ? found : [{ say: str.trim(), end: str.length }])) {
    const last = out.at(-1);
    if (last && (last.say.length < 40 || p.say.length < 25)) { last.say += ` ${p.say}`; last.end = p.end; } else out.push({ ...p });
  }
  // A long answer (a list of who owes) is said to its end; each part is one request, and stays under its 500 letters
  const parts = out.slice(0, 16);
  parts.forEach((p, i) => { p.start = i ? parts[i - 1].end : 0; });
  // the last part takes in what trails after it, but never words that were left unsaid
  if (parts.length && parts.length === out.length) parts.at(-1).end = str.length;
  return parts;
}

// Typing adds a letter at a time; a dictation app (Wispr Flow on a computer, its keyboard or any voice
// keyboard on a phone) puts in a whole phrase at once. Three or more words arriving together are taken as
// said: after a short pause the box is sent by itself, so speaking needs no Enter key. The box shows
// that it is about to go (soonText), and any key pressed in it, or more text, waits instead.
// isAnswer(text): a short whole answer ("Yes.", "నో") said into an empty box, sent the same way.
// send(): what sending is, when it is not submitting the box's own form (a box inside another form).
export const DICTATED_WAIT_MS = 1500;
export function sendWhenDictated(input, { soonText = () => '', isAnswer = () => false, send = null } = {}) {
  if (!input) return;
  const form = send ? input.parentElement : input.closest('form');
  let before = input.value;
  let timer = null;
  const stop = () => { clearTimeout(timer); timer = null; form?.classList.remove('sending-soon'); };
  input.addEventListener('keydown', (e) => { if (timer && !['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) stop(); });
  // what the box held just before this change (the box may have been emptied in between without an input event)
  input.addEventListener('beforeinput', () => { if (!timer) before = input.value; });
  input.addEventListener('input', (e) => {
    const now = input.value;
    const added = now.length - before.length;
    const words = (s) => s.trim().split(/\s+/).filter(Boolean).length;
    const kind = e.inputType ?? '';
    const atOnce = /^(insertFromPaste|insertReplacementText|insertText|insertFromDrop|insertFromYank|)$/.test(kind);
    // a phrase arriving whole, or a whole "Yes." / "నో" / "read it back" said into an empty box
    const chunk = atOnce && ((added >= 12 && words(now) - words(before) >= 3) || (added >= 2 && !before.trim() && isAnswer(now)));
    before = now;
    if (!chunk) { if (timer) stop(); return; }
    stop();
    form?.setAttribute('data-soon', soonText());
    form?.classList.add('sending-soon');
    timer = setTimeout(() => {
      stop();
      // sent, then emptied: the next thing said through Flow ("Yes.") starts a fresh box
      if (input.value.trim()) { if (send) send(input.value); else form?.requestSubmit(); input.value = ''; before = ''; }
    }, DICTATED_WAIT_MS);
  });
  if (!send) form?.addEventListener('submit', () => { stop(); setTimeout(() => { before = input.value; }, 0); });
}

// One page's voice. lang(): the language in use; features(): { sarvam, sarvamTTS, localSpeech } from the server;
// speechUrl: where Sarvam's voice is asked for ({ text, lang } -> { audio }); hearUrl: where a recording is sent
// (?lang=..&engine=cloud for the cloud chain); speechLang(lang): the browser's code for it ("te-IN");
// fellBack({ from, why, listen }): the cloud and Whisper both failed: says so, and resolves once said.
export function makeVoice({ lang, features, speechUrl, hearUrl, speechLang, fellBack = async () => {} }) {
  let seq = 0;
  let playing = null;
  let current = null; // what is listening now: { stop() }
  // After a failure, the phone's own speech stands in for a while, so a failing cloud is not asked first on every turn
  const rest = { until: 0 };

  const hush = () => {
    seq++;
    try {
      if (playing) { playing.pause(); playing.currentTime = 0; playing = null; }
      window.speechSynthesis?.cancel();
    } catch { /* no speech here */ }
  };

  // Resolves when the words have been said (or could not be), with false when they were cut short
  async function speak(text, { device = false, onPart = null } = {}) {
    hush();
    if (!text) return true;
    const mine = ++seq;
    const l = lang();
    if (features().sarvamTTS && !device) {
      try {
        const parts = voiceSpans(text);
        const ask = (p) => fetch(speechUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: p.say, lang: l }), signal: AbortSignal.timeout(10000) })
          .then((r) => r.json()).catch(() => ({}));
        const clips = parts.map(ask); // all asked for at once: the first is heard while the others are still coming
        if ((await clips[0])?.audio) {
          for (const [i, clip] of clips.entries()) {
            const res = await clip;
            if (mine !== seq) return false;
            if (!res?.audio) continue;
            const audio = new Audio(`data:audio/wav;base64,${res.audio}`);
            playing = audio;
            onPart?.(i, parts);
            const ok = await new Promise((resolve) => {
              const end = (fine) => { if (playing === audio) playing = null; resolve(fine && mine === seq); };
              audio.onended = () => end(true);
              audio.onerror = () => end(true);
              audio.onpause = () => { if (!audio.ended) end(false); };
              audio.play().catch(() => end(true));
            });
            if (!ok) return false;
          }
          return true;
        }
      } catch { /* the phone's own voice says it */ }
      if (mine !== seq) return false;
    }
    if (!('speechSynthesis' in window)) return true;
    const voice = bestVoice(await browserVoices(), l);
    if (mine !== seq) return false;
    if (!voice && l !== 'en') return true; // no voice for this language here: shown, not said in the wrong accent
    const u = new SpeechSynthesisUtterance(text);
    u.lang = speechLang(l);
    if (voice) u.voice = voice;
    u.rate = 1.05;
    return new Promise((resolve) => {
      let done = false;
      const end = (ok) => { if (!done) { done = true; resolve(ok && mine === seq); } };
      u.onend = () => end(true);
      u.onerror = (e) => end(!['interrupted', 'canceled'].includes(e.error));
      setTimeout(() => end(true), 30000); // some browsers never say when they have finished
      speechSynthesis.speak(u);
    });
  }

  // The phone's own speech recognition, once: one sentence
  function hearInBrowser({ onLevel = null, by = null } = {}) {
    const Rec = recognition();
    if (!Rec) return Promise.resolve({ error: 'norec' });
    return new Promise((resolve) => {
      const rec = new Rec();
      Object.assign(rec, { continuous: false, interimResults: false, lang: speechLang(lang()) });
      let text = '', done = false, spoke = false;
      const finish = (v) => { if (done) return; done = true; clearTimeout(timer); clearTimeout(quiet); current = null; resolve(v); };
      rec.onspeechstart = () => { spoke = true; onLevel?.(0.5); };
      rec.onspeechend = () => onLevel?.(0);
      rec.onresult = (e) => { text = [...e.results].map((r) => r[0]?.transcript ?? '').join(' ').trim(); };
      rec.onerror = (e) => { if (['not-allowed', 'service-not-allowed', 'audio-capture'].includes(e.error)) finish({ error: 'nomic' }); };
      rec.onend = () => finish({ text, engine: 'browser', fellFrom: by?.from ?? null, why: by?.why ?? null });
      const timer = setTimeout(() => { try { rec.stop(); } catch { finish({ text }); } }, 15000);
      const quiet = setTimeout(() => { if (!spoke) { try { rec.abort(); } catch { finish({ text: '' }); } } }, 7000); // nobody spoke
      current = { stop: () => { try { rec.stop(); } catch { finish({ text }); } } };
      try { rec.start(); } catch { finish({ error: 'nomic' }); }
    });
  }

  // Recorded here until the voice stops, then written down on the server (cloud, else Whisper)
  async function hearRecorded(engine, { onLevel = null, onWorking = null } = {}) {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch { return { error: 'nomic' }; }
    const blob = await new Promise((resolve) => {
      const chunks = [];
      const rec = new MediaRecorder(stream);
      let spokeAt = 0, lastLoud = 0, meter = null, ctx = null, over = false, dropped = false;
      const started = performance.now();
      const finish = () => {
        if (over) return;
        over = true;
        clearInterval(meter); clearTimeout(meter);
        rec.onstop = () => {
          stream.getTracks().forEach((tr) => tr.stop());
          ctx?.close().catch(() => {});
          current = null;
          resolve(spokeAt && !dropped ? new Blob(chunks, { type: rec.mimeType || 'audio/webm' }) : null);
        };
        try { rec.stop(); } catch { rec.onstop(); }
      };
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      rec.start();
      try {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const buf = new Uint8Array(analyser.fftSize);
        meter = setInterval(() => {
          analyser.getByteTimeDomainData(buf);
          let peak = 0;
          for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
          const now = performance.now();
          if (peak > 12) { if (!spokeAt) spokeAt = now; lastLoud = now; }
          onLevel?.(peak / 128);
          // a little after the voice stops; give up on silence; never longer than the cloud takes in one clip
          if ((spokeAt && now - lastLoud > 900) || (!spokeAt && now - started > 7000) || now - started > 25000) finish();
        }, 80);
      } catch {
        spokeAt = 1; // no meter here: a few seconds are recorded, or until the tap
        meter = setTimeout(finish, 6000);
      }
      current = { stop: () => finish(), drop: () => { dropped = true; finish(); } };
    });
    onLevel?.(0);
    if (!blob) return { text: '' };
    onWorking?.();
    let slow = false;
    const res = await fetch(`${hearUrl}?lang=${encodeURIComponent(lang())}${engine === 'cloud' ? '&engine=cloud' : ''}`, { method: 'POST', headers: { 'content-type': blob.type || 'audio/webm' }, body: blob, signal: AbortSignal.timeout(45000) })
      .catch((e) => { slow = e?.name === 'TimeoutError'; return null; });
    const body = await res?.json().catch((e) => { slow ||= e?.name === 'TimeoutError'; return null; }) ?? {};
    if (res?.ok && !slow) return { text: String(body.text ?? '').trim(), engine: body.engine === 'local' ? 'local' : 'sarvam', fellFrom: body.fellFrom ?? null, why: body.why ?? null };
    // Neither the cloud nor Whisper wrote it down (or it took too long): said in a few words, then the phone listens once more at once
    const by = { from: body.from === 'local' ? 'local' : 'cloud', why: slow ? 'slow' : body.why || 'down' };
    rest.until = Date.now() + (by.why === 'limit' ? 10 : 2) * 60 * 1000;
    const canListen = Boolean(recognition());
    await fellBack({ ...by, listen: canListen });
    if (!canListen) return { error: 'norec', fell: true };
    return hearInBrowser({ onLevel, by });
  }

  // One turn of listening, with whichever engine is in use now. Resolves { text, engine, fellFrom, why },
  // { text: '' } when nothing was said, or { error: 'nomic' | 'norec' }.
  function hear(opts = {}) {
    const f = features();
    const engine = rest.until > Date.now() ? 'browser' : f.sarvam ? 'cloud' : f.localSpeech ? 'local' : 'browser';
    return engine === 'browser' ? hearInBrowser(opts) : hearRecorded(engine, opts);
  }
  const stop = () => current?.stop();
  return { speak, hush, hear, stop, listening: () => Boolean(current) };
}
