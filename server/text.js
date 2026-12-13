// Turning spoken text into tokens the parser can match: normalising scripts and digits,
// reading number words, transliterating Indian scripts so names match across them,
// and finding keywords and dates.
import {
  NUMBER_WORDS, HALF_ENDINGS, ENGLISH_UNITS, ENGLISH_TENS, RELATIVE_DAYS, WEEKDAYS, DATE_SUFFIX, MONTHS, DAYS_WORDS, AFTER_WORDS,
} from './lexicon.js';

const ZERO_WIDTH = /[​-‍﻿]/g;
// Devanagari, Telugu, Tamil, Kannada, Bengali, Gurmukhi, Gujarati, Odia, Malayalam
const DIGIT_ZEROS = [0x0966, 0x0c66, 0x0be6, 0x0ce6, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0d66];

export function normalize(raw) {
  let s = String(raw ?? '').normalize('NFC').replace(ZERO_WIDTH, '').toLowerCase();
  s = s.replace(/[०-९౦-౯௦-௯೦-೯০-৯੦-੯૦-૯୦-୯൦-൯]/g, (c) => {
    const cp = c.codePointAt(0);
    return String(cp - DIGIT_ZEROS.find((z) => cp >= z && cp <= z + 9));
  });
  s = s.replace(/'s\b/g, '').replace(/₹|\brs\b|\brupees?\b/g, ' ');
  // Thousands separators, Western (1,500,000) or Indian (1,50,000), are dropped. Other commas stay
  // and split the numbers: "34,30" is two numbers.
  // A numbered list, as a dictation app (Wispr Flow) writes one: "1. Two kurtis 2. One lehenga". The numbers
  // that count the lines are not quantities, so they go when a "1." and a "2." both start lines or phrases.
  if (/(^|[\s:;])1[.)]\s+[^\d\s]/.test(s) && /(^|\s)2[.)]\s+[^\d\s]/.test(s)) s = s.replace(/(^|[\s:;])\d{1,2}[.)](?=\s+[^\d\s])/g, '$1');
  // (a full stop just after the number, ending a sentence as "₹1,000." does, is not a decimal point)
  s = s.replace(/(?<![\d.])\d{1,3}(?:,\d{2,3})+(?!\d|\.\d)/g, (m) => {
    const g = m.split(',');
    const western = g.slice(1).every((x) => x.length === 3);
    const indian = g.at(-1).length === 3 && g.slice(1, -1).every((x) => x.length === 2);
    return western || indian ? g.join('') : m;
  });
  // "1.5k", "2k": thousands, as money is often said
  s = s.replace(/(?<![\d.])(\d+(?:\.\d+)?)k(?![\p{L}\d])/gu, (m, n) => String(Math.round(Number(n) * 1000)));
  // "15/12", "15-12-2026": a day and a month in figures become the day and the month's name, read like "15 December"
  // ("1/2", "3/4" are fractions, left alone)
  s = s.replace(/(?<![\d.])(\d{1,2})\/(\d{1,2})(?:\/(?:\d{4}|\d{2}))?(?![\d.])/g, (m, d, mo) => (Number(d) >= 1 && Number(d) <= 31 && Number(mo) >= 1 && Number(mo) <= 12 && !(Number(d) < Number(mo) && Number(mo) <= 4) ? `${Number(d)} ${MONTHS[Number(mo) - 1][0]}` : m));
  // A full stop is punctuation unless it sits between two digits (34.5).
  s = s.replace(/(?<!\d)\.|\.(?!\d)/g, ' ');
  s = s.replace(/[,;:!?"'()[\]{}\-–—/\\|*+=<>“”‘’…।॥]/g, ' ');
  // Split digits from letters: "300కి" -> "300 కి", "15th" -> "15 th".
  s = s.replace(/(\d)([^\d\s.])/g, '$1 $2').replace(/([^\d\s.])(\d)/g, '$1 $2');
  return s.replace(/\s+/g, ' ').trim();
}

export const tokenize = (raw) => normalize(raw).split(' ').filter(Boolean);
export const isNum = (t) => /^\d+(\.\d+)?$/.test(t ?? '');

// A number word, including Telugu "నాలుగున్నర" and Tamil "நான்கரை" (four and a half).
// The nukta dot (U+093C) is left out by some keyboards and recognisers. After NFC, ज़ ड़ ढ़ फ़ are base + nukta.
export const stripNukta = (s) => String(s ?? '').replace(/़/g, '');
const NUMBER_WORDS_PLAIN = new Map([...NUMBER_WORDS].map(([k, v]) => [stripNukta(k), v]));

function numberWord(t) {
  const w = NUMBER_WORDS.get(t) ?? NUMBER_WORDS_PLAIN.get(stripNukta(t));
  if (w) return w;
  for (const h of HALF_ENDINGS) {
    if (t.length <= h.end.length + 1 || !t.endsWith(h.end)) continue;
    const base = NUMBER_WORDS.get(t.slice(0, -h.end.length) + h.add);
    if (base?.type === 'add' && Number.isInteger(base.v) && base.v < 100) return { type: 'add', v: base.v + 0.5 };
  }
  return null;
}

// The smallest place a number fills: 30 -> 10, 500 -> 100, 2000 -> 1000, 34 -> 1.
function place(n) {
  if (!Number.isInteger(n) || n === 0) return 1;
  let p = 1;
  while (n % (p * 10) === 0) p *= 10;
  return p;
}

const MULTIPLIERS = new Set(['hundred', 'big']);
const WITH_BEFORE = new Set(['ke', 'ki', 'ka', 'uske', 'unke', 'iske', 'inke', 'mere', 'tere', 'hamare', 'tumhare', 'apne', 'aapke', 'sab', 'sabke']);
// ("discount do", "chhoot do": give a discount; "wapas do": give it back)
const VERBS_BEFORE_DO = new Set(['kar', 'de', 'le', 'bata', 'likh', 'bana', 'bhej', 'mangwa', 'manga', 'dikha', 'discount', 'chhoot', 'chhut', 'choot', 'wapas', 'vapas', 'lauta',
  'कर', 'दे', 'ले', 'बता', 'लिख', 'बना', 'भेज', 'मंगवा', 'मंगा', 'दिखा', 'डिस्काउंट', 'छूट', 'वापस', 'लौटा']);

// Collapse runs of number words into one numeric token: ["muppai", "nalugu"] -> ["34"].
// Also "5 thousand" -> 5000, "saade teen sau" -> 350, "two fifty" -> 250, "34 and a half" -> 34.5.
export function groupNumbers(tokens) {
  const out = [];
  let cur = 0, total = 0, open = false, enUnit = false, frac = null, lastAdd = null;
  const flush = () => {
    if (open) out.push(String(Math.round((total + cur) * 100) / 100));
    cur = 0; total = 0; open = false; enUnit = false; lastAdd = null;
  };
  const dropFrac = () => { if (frac) { out.push(frac.t); frac = null; } };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (isNum(t)) {
      const v = Number(t) + (frac?.v ?? 0);
      const scaled = frac || MULTIPLIERS.has(NUMBER_WORDS.get(tokens[i + 1])?.type);
      flush(); frac = null;
      // A digit before "hundred", "हजार", "వేలు": the digit is multiplied, not dropped.
      if (scaled) { open = true; cur = v; } else out.push(t);
      continue;
    }
    // "one hundred and fifty": the "and" joins, it does not split. Not before a small number, which is
    // more likely a count: "five hundred and two blouses".
    const nextWord = numberWord(tokens[i + 1] ?? '');
    if (t === 'and' && open && (total > 0 || (cur > 0 && cur % 100 === 0)) && nextWord?.type === 'add' && nextWord.v >= 10) continue;
    // "kar do", "दे दो": after a verb, "do" means "do it", not two. "Meena ke saat", "uske saat": "saat" written for
    // "saath" (with) is no seven; seven is said before what is counted ("saat kilo", "saat blouse", "saat sau").
    const w = ((t === 'do' || t === 'दो') && VERBS_BEFORE_DO.has(tokens[i - 1])) || (t === 'saat' && (WITH_BEFORE.has(tokens[i - 1]) || i === tokens.length - 1))
      ? null : numberWord(t);
    if (!w) { flush(); dropFrac(); out.push(t); continue; }
    if (w.type === 'frac') { flush(); dropFrac(); frac = { v: w.v, t }; continue; }
    if (w.type === 'add') {
      const v = w.v + (frac?.v ?? 0);
      frac = null;
      if (open && enUnit && total === 0 && ENGLISH_TENS.has(t)) {
        cur = cur * 100 + v; // "two fifty" is 250, the way prices are said
      } else {
        // Words only join when the new one fills a smaller place: 30 + 4, 500 + 50, but "do teen" stays 2 and 3.
        if (open && cur !== 0 && !(v < place(cur))) flush();
        open = true;
        enUnit = ENGLISH_UNITS.has(t) && cur === 0 && total === 0;
        lastAdd = cur === 0 ? null : v; // the word added onto hundreds already said ("700 ... 3")
        cur += v;
        continue;
      }
    } else if (frac && !open) { open = true; cur = (1 + frac.v) * (w.type === 'hundred' ? 100 : w.v); // "sawa sau" = 125
    } else if (w.type === 'hundred') {
      // "सात सौ, तीन सौ" ("seven hundred, three hundred"): two sums, never 70,300. A hundred said after hundreds and a small
      // number starts a new sum with that number.
      if (open && cur >= 100 && lastAdd !== null && lastAdd < 100 && cur - lastAdd >= 100) {
        const first = total + cur - lastAdd;
        out.push(String(first)); total = 0; cur = lastAdd * 100;
      } else cur = (cur || 1) * 100;
      open = true;
    } else {
      // "5 thousand, 2 thousand": a thousand said after thousands starts a new sum too
      if (open && total > 0 && place(total) <= w.v) { out.push(String(total)); total = 0; }
      open = true; total += (cur || 1) * w.v; cur = 0;
    }
    lastAdd = null;
    frac = null;
    enUnit = false;
  }
  flush();
  dropFrac();
  // "thirty four and a half", "34 and half", "thirty four point five"
  for (let i = 0; i < out.length; i++) {
    if (!isNum(out[i])) continue;
    if (out[i + 1] === 'and' && out[i + 2] === 'a' && out[i + 3] === 'half') out.splice(i, 4, String(Number(out[i]) + 0.5));
    else if (out[i + 1] === 'and' && out[i + 2] === 'half') out.splice(i, 3, String(Number(out[i]) + 0.5));
    else if (out[i + 1] === 'point' && /^\d$/.test(out[i + 2] ?? '') && /^\d+$/.test(out[i])) out.splice(i, 3, `${out[i]}.${out[i + 2]}`);
  }
  return out;
}

// Devanagari (U+0900), Tamil (U+0B80), Telugu (U+0C00) and Kannada (U+0C80) share one layout inside
// their blocks, inherited from ISCII, so one table keyed by offset reads all four.
// Bengali (U+0980), Gurmukhi (U+0A00), Gujarati (U+0A80), Odia (U+0B00) and Malayalam (U+0D00) keep the same layout too.
const BLOCKS = [0x0900, 0x0980, 0x0a00, 0x0a80, 0x0b00, 0x0b80, 0x0c00, 0x0c80, 0x0d00];
const DEVANAGARI = 0x0900;
const GURMUKHI = 0x0a00;
// (Bengali and Odia names are said without it too: রমেশ is Ramesh, ଅର୍ଜୁନ is Arjun)
const SCHWA_DROPPED = new Set([DEVANAGARI, GURMUKHI, 0x0a80, 0x0980, 0x0b00]);
// Malayalam's chillu letters, a consonant with no vowel at all: അർജുൻ is "arjun"
const CHILLU = { 0x7a: 'n', 0x7b: 'n', 0x7c: 'r', 0x7d: 'l', 0x7e: 'l', 0x7f: 'k' };
const CONSONANTS = {
  0x15: 'k', 0x16: 'kh', 0x17: 'g', 0x18: 'gh', 0x19: 'n', 0x1a: 'ch', 0x1b: 'chh', 0x1c: 'j', 0x1d: 'jh', 0x1e: 'ny',
  0x1f: 't', 0x20: 'th', 0x21: 'd', 0x22: 'dh', 0x23: 'n', 0x24: 't', 0x25: 'th', 0x26: 'd', 0x27: 'dh', 0x28: 'n',
  0x29: 'n', 0x2a: 'p', 0x2b: 'ph', 0x2c: 'b', 0x2d: 'bh', 0x2e: 'm', 0x2f: 'y', 0x30: 'r', 0x31: 'r', 0x32: 'l',
  0x33: 'l', 0x34: 'zh', 0x35: 'v', 0x36: 'sh', 0x37: 'sh', 0x38: 's', 0x39: 'h',
  0x58: 'k', 0x59: 'kh', 0x5a: 'g', 0x5b: 'z', 0x5c: 'r', 0x5d: 'rh', 0x5e: 'f', 0x5f: 'y',
};
const VOWELS = {
  0x05: 'a', 0x06: 'aa', 0x07: 'i', 0x08: 'ii', 0x09: 'u', 0x0a: 'uu', 0x0b: 'ru', 0x0c: 'lu',
  0x0d: 'e', 0x0e: 'e', 0x0f: 'e', 0x10: 'ai', 0x11: 'o', 0x12: 'o', 0x13: 'o', 0x14: 'au',
};
const SIGNS = {
  0x3e: 'aa', 0x3f: 'i', 0x40: 'ii', 0x41: 'u', 0x42: 'uu', 0x43: 'ru', 0x44: 'ruu', 0x45: 'e', 0x46: 'e',
  0x47: 'e', 0x48: 'ai', 0x49: 'o', 0x4a: 'o', 0x4b: 'o', 0x4c: 'au',
};
const VIRAMA = 0x4d, NUKTA = 0x3c, ANUSVARA = 0x02;
const LABIALS = new Set([0x2a, 0x2b, 0x2c, 0x2d, 0x2e]);

function offsetIn(ch, base) {
  if (!ch) return undefined;
  const cp = ch.codePointAt(0);
  return cp >= base && cp < base + 0x80 ? cp - base : undefined;
}

function translit(word) {
  const chars = [...String(word)];
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const cp = chars[i].codePointAt(0);
    const base = BLOCKS.find((b) => cp >= b && cp < b + 0x80);
    if (base === undefined) { out += chars[i]; continue; }
    const off = cp - base;
    if (base === 0x0d00 && CHILLU[off]) { out += CHILLU[off]; continue; }
    if (CONSONANTS[off] !== undefined) {
      out += CONSONANTS[off];
      let j = i + 1;
      let next = offsetIn(chars[j], base);
      if (next === NUKTA) next = offsetIn(chars[++j], base);
      if (next === VIRAMA) { i = j; continue; }
      if (SIGNS[next] !== undefined) { out += SIGNS[next]; i = j; continue; }
      // Inherent vowel. Hindi, Punjabi and Gujarati drop it at the end of a word: राकेश is "rakesh", not "rakesha".
      // Punjabi writes no virama inside a word either: ਲਕਸ਼ਮੀ is "lakshmi", so after the first letter none is added
      // before another consonant.
      const next2 = offsetIn(chars[j], base);
      if (base === GURMUKHI && i > 0 && CONSONANTS[next2] !== undefined) { i = j - 1; continue; }
      if (!(SCHWA_DROPPED.has(base) && j >= chars.length)) out += 'a';
      i = j - 1;
    } else if (VOWELS[off] !== undefined) {
      out += VOWELS[off];
    } else if (off === ANUSVARA) {
      const next = offsetIn(chars[i + 1], base);
      out += next === undefined || LABIALS.has(next) ? 'm' : 'n';
    } else if (off === 0x01) {
      out += 'n';
    } else if (off === 0x03) {
      out += 'h';
    }
  }
  return out;
}

// A rough sound key, so "Lakshmi", "लक्ष्मी", "లక్ష్మి" and "லக்ஷ்மி" all become "laksmi".
// Voiced and unvoiced pairs are merged because Tamil script writes both with one letter; v and b because Bengali does.
export function canon(s) {
  return translit(s).toLowerCase().replace(/[^a-z]/g, '').replace(/x/g, 'ks').replace(/tch|tc/g, 'ks')
    .replace(/ee/g, 'i').replace(/oo/g, 'u')
    .replace(/([kgcjtdpb])h/g, '$1').replace(/sh/g, 's').replace(/ph|f/g, 'p')
    .replace(/w/g, 'v').replace(/v/g, 'b').replace(/z/g, 'j').replace(/q/g, 'k').replace(/y/g, 'i')
    .replace(/g/g, 'k').replace(/d/g, 't').replace(/b/g, 'p').replace(/j/g, 'c')
    .replace(/(.)\1+/g, '$1');
}

function levenshtein(a, b) {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

export function similarity(a, b) {
  if (!a || !b) return 0;
  return 1 - levenshtein(a, b) / Math.max(a.length, b.length);
}

const isLatin = (s) => /^[a-z0-9 .]+$/.test(s);
const isDevanagari = (s) => /[ऀ-ॿ]/.test(s);

export function prepare(words) {
  // A word normalize() removes entirely ("rupees") would match everything, so it is dropped.
  return words.filter((w) => normalize(w) !== '').map((w) => {
    const n = normalize(w);
    return { word: w, toks: n.split(' '), mode: isLatin(n) ? 'latin' : isDevanagari(n) ? 'exact' : 'stem' };
  });
}

// Hindi plural and oblique forms: ब्लाउज -> ब्लाउजों, कुर्ता -> कुर्ते, कुर्ती -> कुर्तियां.
function hindiForms(kt) {
  const last = kt.at(-1);
  const stem = kt.slice(0, -1);
  if (last === 'ा') return [`${stem}े`, `${stem}ों`, `${stem}ाओं`];
  if (last === 'ी') return [`${stem}ियां`, `${stem}ियाँ`, `${stem}ियों`];
  const cp = last.codePointAt(0);
  if ((cp >= 0x0915 && cp <= 0x0939) || cp === 0x093c) return [`${kt}ों`, `${kt}ें`, `${kt}े`];
  return [];
}

function tokenMatches(tok, kt, mode) {
  if (!tok) return false;
  // English plurals, and the Telugu plural -lu on a romanised word ("blouselu", "kurtilu")
  if (mode === 'latin') return tok === kt || tok === `${kt}s` || tok === `${kt}es` || (kt.length >= 4 && tok === `${kt}lu`);
  if (mode === 'exact') {
    // Hindi is written with or without the nukta dot (दर्ज़ी / दर्जी, हज़ार / हजार): both match.
    const a = stripNukta(tok), b = stripNukta(kt);
    return a === b || hindiForms(b).includes(a);
  }
  return tok.startsWith(kt); // Telugu and Tamil: a stem plus any ending
}

// Every place a keyword list matches, as { i: first token, n: token count }.
export function findKw(tokens, prepared) {
  const hits = [];
  for (const p of prepared) {
    for (let i = 0; i + p.toks.length <= tokens.length; i++) {
      if (p.toks.every((kt, j) => tokenMatches(tokens[i + j], kt, p.mode))) hits.push({ i, n: p.toks.length, word: p.word });
    }
  }
  return hits.sort((a, b) => a.i - b.i || b.n - a.n);
}

const PREPARED_RELATIVE = RELATIVE_DAYS.map((r) => ({ days: r.days, words: prepare(r.words) }));
const PREPARED_WEEKDAYS = WEEKDAYS.map(prepare);
const PREPARED_SUFFIX = prepare(DATE_SUFFIX);
const PREPARED_DAYS = prepare(DAYS_WORDS);
const PREPARED_AFTER = prepare(AFTER_WORDS);
const MONTH_WORDS = MONTHS.map((list) => list.map((w) => normalize(w)));

// Month index 0-11, or -1. Telugu and Tamil may add an ending ("డిసెంబర్లో"), but short words like "మే" must match whole.
function monthOf(tok) {
  return MONTH_WORDS.findIndex((list) => list.some((w) => tok === w
    || (!isLatin(w) && !isDevanagari(w) && [...w].length >= 4 && tok.startsWith(w) && tok.length <= w.length + 4)));
}

const toUTC = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const fromUTC = (ms) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (iso, n) => fromUTC(toUTC(iso) + n * 86400000);

// The date a sentence names, as YYYY-MM-DD, counted from `today`. Marks the tokens it used.
export function findDate(tokens, today, used = new Set()) {
  // Words already taken (a trial date read first) are not read again.
  const free = (h) => ![...Array(h.n).keys()].some((k) => used.has(h.i + k));
  for (const r of PREPARED_RELATIVE) {
    const hit = findKw(tokens, r.words).find(free);
    if (hit) { mark(used, hit); return addDays(today, r.days); }
  }
  const todayDow = new Date(toUTC(today)).getUTCDay();
  for (let dow = 0; dow < 7; dow++) {
    const hit = findKw(tokens, PREPARED_WEEKDAYS[dow]).find(free);
    if (hit) {
      mark(used, hit);
      return addDays(today, ((dow - todayDow + 7) % 7) || 7); // the next one, never today
    }
  }
  // "in 3 days", "teen din baad", "3 రోజుల్లో"
  for (let i = 0; i < tokens.length - 1; i++) {
    if (!isNum(tokens[i]) || used.has(i) || !findKw([tokens[i + 1]], PREPARED_DAYS).length) continue;
    const n = Number(tokens[i]);
    if (!Number.isInteger(n) || n < 1 || n > 60) continue;
    const after = tokens[i + 2] !== undefined && findKw([tokens[i + 2]], PREPARED_AFTER).length > 0;
    const inflected = !isLatin(tokens[i + 1]) && /(లో|ల్లో|ில்|ல|ಲ್ಲಿ)$/.test(tokens[i + 1]);
    if (!after && !inflected && tokens[i - 1] !== 'in' && tokens[i - 1] !== 'within') continue;
    used.add(i); used.add(i + 1);
    if (after) used.add(i + 2);
    if (tokens[i - 1] === 'in' || tokens[i - 1] === 'within') used.add(i - 1);
    return addDays(today, n);
  }
  // "Dec 3", "5th December", "पांच दिसंबर", "డిసెంబర్ ఐదు", "டிசம்பர் 5"
  for (let i = 0; i < tokens.length; i++) {
    const month = used.has(i) ? -1 : monthOf(tokens[i]);
    if (month < 0) continue;
    const isSuffix = (k) => k >= 0 && k < tokens.length && findKw([tokens[k]], PREPARED_SUFFIX).length > 0;
    const options = [[i - 1, [i - 1]], [i - 2, isSuffix(i - 1) ? [i - 2, i - 1] : null], [i + 1, isSuffix(i + 2) ? [i + 1, i + 2] : [i + 1]]];
    for (const [j, marks] of options) {
      if (!marks || j < 0 || j >= tokens.length || used.has(j) || !isNum(tokens[j])) continue;
      const day = Number(tokens[j]);
      if (!Number.isInteger(day) || day < 1 || day > 31) continue;
      const [y] = today.split('-').map(Number);
      let at = Date.UTC(y, month, day);
      if (new Date(at).getUTCDate() !== day) continue; // 30 February
      if (at < toUTC(today)) at = Date.UTC(y + 1, month, day);
      used.add(i);
      for (const k of marks) used.add(k);
      return fromUTC(at);
    }
  }
  for (let i = 0; i < tokens.length - 1; i++) {
    if (!isNum(tokens[i]) || used.has(i) || !findKw([tokens[i + 1]], PREPARED_SUFFIX).length) continue;
    const day = Number(tokens[i]);
    if (!Number.isInteger(day) || day < 1 || day > 31) continue; // "1.5th" would never find its month
    used.add(i); used.add(i + 1);
    const [y, m, d] = today.split('-').map(Number);
    let month = day >= d ? m - 1 : m; // this month if still ahead, otherwise next
    while (new Date(Date.UTC(y, month, day)).getUTCDate() !== day) month++; // skip months too short, e.g. the 31st
    return fromUTC(Date.UTC(y, month, day));
  }
  return null;
}

export function mark(used, hit) {
  for (let k = 0; k < hit.n; k++) used.add(hit.i + k);
}
