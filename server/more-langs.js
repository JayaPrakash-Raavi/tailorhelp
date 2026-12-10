// The languages added later (Bengali, Marathi, Gujarati, Malayalam, Punjabi, Odia) take their words from
// one dictionary per language, keyed by the English phrase (lang-more.js, made by scripts/translate.mjs).
// Anything not in it stays English, so a screen is never empty, only plainer.
import { MODEL_FIRST } from '../public/i18n.js';
import { PHRASES } from './lang-more.js';

export const NEW_LANGS = MODEL_FIRST;
export const tr = (lang, en) => (typeof en === 'string' && PHRASES[lang]?.[en]) || en;
// { en, te, hi, ta, kn } with the newer languages added from the dictionary
export const withMore = (names) => (names && typeof names === 'object' && typeof names.en === 'string'
  ? { ...names, ...Object.fromEntries(NEW_LANGS.filter((l) => !names[l]).map((l) => [l, tr(l, names.en)])) } : names);
// Every name of a price-list item, in every language (for matching what was said or written)
export const allNames = (s) => Object.keys(s ?? {}).filter((k) => k.startsWith('name_')).map((k) => s[k]).filter(Boolean);
