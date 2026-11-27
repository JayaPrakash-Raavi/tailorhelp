// Turning spoken text into tokens the parser can match: normalising scripts and digits,
// reading number words, transliterating Indian scripts so names match across them,
// and finding keywords and dates.
import { NUMBER_WORDS, RELATIVE_DAYS, WEEKDAYS, DATE_SUFFIX } from './lexicon.js';

const ZERO_WIDTH = /[​-‍﻿]/g;
const DIGIT_ZEROS = [0x0966, 0x0c66, 0x0be6]; // Devanagari, Telugu, Tamil

export function normalize(raw) {
  let s = String(raw ?? '').normalize('NFC').replace(ZERO_WIDTH, '').toLowerCase();
  s = s.replace(/[०-९౦-౯௦-௯]/g, (c) => {
    const cp = c.codePointAt(0);
    return String(cp - DIGIT_ZEROS.find((z) => cp >= z && cp <= z + 9));
  });
  s = s.replace(/'s\b/g, '').replace(/₹|\brs\b|\brupees?\b/g, ' ');
  s = s.replace(/(\d),(?=\d{3}\b)/g, '$1'); // 1,500 -> 1500
  // A full stop is punctuation unless it sits between two digits (34.5).
  s = s.replace(/(?<!\d)\.|\.(?!\d)/g, ' ');
  s = s.replace(/[,;:!?"'()[\]{}\-–—/\\|*+=<>“”‘’…।॥]/g, ' ');
  // Split digits from letters: "300కి" -> "300 కి", "15th" -> "15 th".
  s = s.replace(/(\d)([^\d\s.])/g, '$1 $2').replace(/([^\d\s.])(\d)/g, '$1 $2');
  return s.replace(/\s+/g, ' ').trim();
}

export const tokenize = (raw) => normalize(raw).split(' ').filter(Boolean);
export const isNum = (t) => /^\d+(\.\d+)?$/.test(t ?? '');

// Collapse runs of number words into one numeric token: ["muppai", "nalugu"] -> ["34"].
export function groupNumbers(tokens) {
  const out = [];
  let cur = 0, total = 0, open = false;
  const flush = () => {
    if (open) out.push(String(total + cur));
    cur = 0; total = 0; open = false;
  };
  for (const t of tokens) {
    if (isNum(t)) { flush(); out.push(t); continue; }
    const w = NUMBER_WORDS.get(t);
    if (!w) { flush(); out.push(t); continue; }
    open = true;
    if (w.type === 'add') cur += w.v;
    else if (w.type === 'hundred') cur = (cur || 1) * 100;
    else { total += (cur || 1) * 1000; cur = 0; }
  }
  flush();
  return out;
}

// ---------------------------------------------------------------- transliteration
// Devanagari (U+0900), Tamil (U+0B80) and Telugu (U+0C00) share one layout inside
// their blocks, inherited from ISCII, so one table keyed by offset reads all three.
const BLOCKS = [0x0900, 0x0b80, 0x0c00];
const DEVANAGARI = 0x0900;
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

export function translit(word) {
  const chars = [...String(word)];
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const cp = chars[i].codePointAt(0);
    const base = BLOCKS.find((b) => cp >= b && cp < b + 0x80);
    if (base === undefined) { out += chars[i]; continue; }
    const off = cp - base;
    if (CONSONANTS[off] !== undefined) {
      out += CONSONANTS[off];
      let j = i + 1;
      let next = offsetIn(chars[j], base);
      if (next === NUKTA) next = offsetIn(chars[++j], base);
      if (next === VIRAMA) { i = j; continue; }
      if (SIGNS[next] !== undefined) { out += SIGNS[next]; i = j; continue; }
      // Inherent vowel. Hindi drops it at the end of a word: राकेश is "rakesh", not "rakesha".
      if (!(base === DEVANAGARI && j >= chars.length)) out += 'a';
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
// Voiced and unvoiced pairs are merged because Tamil script writes both with one letter.
export function canon(s) {
  return translit(s).toLowerCase().replace(/[^a-z]/g, '').replace(/x/g, 'ks')
    .replace(/ee/g, 'i').replace(/oo/g, 'u')
    .replace(/([kgcjtdpb])h/g, '$1').replace(/sh/g, 's').replace(/ph|f/g, 'p')
    .replace(/w/g, 'v').replace(/z/g, 'j').replace(/q/g, 'k').replace(/y/g, 'i')
    .replace(/g/g, 'k').replace(/d/g, 't').replace(/b/g, 'p').replace(/j/g, 'c')
    .replace(/(.)\1+/g, '$1');
}

export function levenshtein(a, b) {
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

// ---------------------------------------------------------------- keywords
const isLatin = (s) => /^[a-z0-9 .]+$/.test(s);
const isDevanagari = (s) => /[ऀ-ॿ]/.test(s);

export function prepare(words) {
  return words.map((w) => {
    const n = normalize(w);
    return { word: w, toks: n.split(' '), mode: isLatin(n) ? 'latin' : isDevanagari(n) ? 'exact' : 'stem' };
  });
}

function tokenMatches(tok, kt, mode) {
  if (!tok) return false;
  if (mode === 'latin') return tok === kt || tok === `${kt}s` || tok === `${kt}es`;
  if (mode === 'exact') return tok === kt;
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

// ---------------------------------------------------------------- dates
const PREPARED_RELATIVE = RELATIVE_DAYS.map((r) => ({ days: r.days, words: prepare(r.words) }));
const PREPARED_WEEKDAYS = WEEKDAYS.map(prepare);
const PREPARED_SUFFIX = prepare(DATE_SUFFIX);

const toUTC = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const fromUTC = (ms) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (iso, n) => fromUTC(toUTC(iso) + n * 86400000);

// The date a sentence names, as YYYY-MM-DD, counted from `today`. Marks the tokens it used.
export function findDate(tokens, today, used = new Set()) {
  for (const r of PREPARED_RELATIVE) {
    const hit = findKw(tokens, r.words)[0];
    if (hit) { mark(used, hit); return addDays(today, r.days); }
  }
  const todayDow = new Date(toUTC(today)).getUTCDay();
  for (let dow = 0; dow < 7; dow++) {
    const hit = findKw(tokens, PREPARED_WEEKDAYS[dow])[0];
    if (hit) {
      mark(used, hit);
      return addDays(today, ((dow - todayDow + 7) % 7) || 7); // the next one, never today
    }
  }
  for (let i = 0; i < tokens.length - 1; i++) {
    if (!isNum(tokens[i]) || !findKw([tokens[i + 1]], PREPARED_SUFFIX).length) continue;
    const day = Number(tokens[i]);
    if (day < 1 || day > 31) continue;
    used.add(i); used.add(i + 1);
    const [y, m, d] = today.split('-').map(Number);
    const month = day >= d ? m - 1 : m; // this month if still ahead, otherwise next
    return fromUTC(Date.UTC(y, month, day));
  }
  return null;
}

export function mark(used, hit) {
  for (let k = 0; k < hit.n; k++) used.add(hit.i + k);
}
