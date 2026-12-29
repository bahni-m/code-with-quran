'use strict';

/*
 * The bundled Qur'an text and translations, from QuranEnc.com (IslamHouse).
 * Fetched at build time by scripts/fetch-quranenc.js and stored verbatim in
 * data/quranenc/, so the reader works offline. Their terms (data/QURANENC-TERMS.md):
 * text whole and unchanged with footnotes, source + version shown wherever the
 * text appears, errors reported back to them. Never edit the data by hand.
 */

const fs = require('fs');
const path = require('path');
const { clampPosition } = require('./quran');

const DATA_DIR = path.join(__dirname, '..', 'data', 'quranenc');
const load = (name) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, `${name}.json`), 'utf8'));

const ARABIC = load('arabic');
const TEXT = ARABIC.ayat;

/** Translations bundled in data/quranenc/ (any file other than arabic.json). */
const TRANSLATION_KEYS = fs
  .readdirSync(DATA_DIR)
  .filter((f) => f.endsWith('.json') && f !== 'arabic.json')
  .map((f) => f.slice(0, -5))
  .sort();

const DEFAULT_TRANSLATION = 'english_saheeh';

/** Short display names (the publisher's own title stays in meta.title). */
const SHORT_NAMES = {
  english_saheeh: 'Saheeh International (Noor International Center)',
  indonesian_affairs: 'Kemenag RI (Ministry of Religious Affairs)',
};

const cache = new Map();
function data(key) {
  if (!TRANSLATION_KEYS.includes(key)) return null;
  if (!cache.has(key)) cache.set(key, load(key));
  return cache.get(key);
}

/** The opening basmalah, as QuranEnc gives it (Al-Fatihah 1). Shown as an
 *  unnumbered header above ayah 1 of every other surah except At-Tawbah. */
const BASMALAH = TEXT[1][0];

/**
 * Arabic (Hafs) text of one ayah, verbatim.
 * @param {number} surah
 * @param {number} ayah
 * @returns {string}
 */
function ayahText(surah, ayah) {
  const pos = clampPosition({ surah, ayah });
  return TEXT[pos.surah][pos.ayah - 1];
}

/**
 * One ayah of a bundled translation, verbatim, footnotes kept.
 * @param {number} surah
 * @param {number} ayah
 * @param {string} key  e.g. "english_saheeh"; "off" or unknown -> null
 * @returns {{ text: string, footnotes: string } | null}
 */
function translation(surah, ayah, key = DEFAULT_TRANSLATION) {
  const d = data(key);
  if (!d) return null;
  const pos = clampPosition({ surah, ayah });
  const [text, footnotes] = d.ayat[pos.surah][pos.ayah - 1];
  return { text, footnotes };
}

/** Meta for a bundled translation (title, version, ...), or null. */
function translationMeta(key) {
  const d = data(key);
  return d ? { ...d.meta, name: SHORT_NAMES[key] || d.meta.title } : null;
}

/**
 * The attribution QuranEnc asks for, shown wherever the text appears.
 * @param {string} key  translation key, or "off" for Arabic only
 */
function sourceLine(key) {
  const m = translationMeta(key);
  return m
    ? `Translation: ${m.name}, QuranEnc.com, v${m.version}`
    : 'Qur\u2019an text: QuranEnc.com (Hafs)';
}

/**
 * Where a reader reports an error in this ayah: the ayah on QuranEnc, which
 * has a "send a note on this translation" button that goes to the translators.
 */
function reportUrl(surah, ayah, key) {
  const pos = clampPosition({ surah, ayah });
  const k = TRANSLATION_KEYS.includes(key) ? key : DEFAULT_TRANSLATION;
  return `https://quranenc.com/en/browse/${k}/${pos.surah}#ayah-${pos.ayah}`;
}

/**
 * Does this surah open with an (unnumbered) basmalah?
 * Every surah except Al-Fatihah (1, where it is ayah 1) and At-Tawbah (9, none).
 * @param {number} surah
 */
function hasOpeningBasmalah(surah) {
  return surah !== 1 && surah !== 9;
}

/** Convert 255 -> "٢٥٥" (Arabic-Indic digits), for the ۝ ayah marker. */
function toArabicDigits(n) {
  return String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
}

module.exports = {
  BASMALAH,
  DEFAULT_TRANSLATION,
  TRANSLATION_KEYS,
  ayahText,
  translation,
  translationMeta,
  sourceLine,
  reportUrl,
  hasOpeningBasmalah,
  toArabicDigits,
};
