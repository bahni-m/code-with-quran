'use strict';

const fs = require('fs');
const path = require('path');
const { clampPosition } = require('./quran');

const TEXT = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'data', 'quran-uthmani.json'), 'utf8')
);

/**
 * The opening basmalah, shown as an unnumbered header (not stored per-ayah).
 * Taken verbatim from Al-Fatihah 1:1 of the same text, so it matches the source.
 */
const BASMALAH = TEXT[1][0];

/**
 * Uthmani text of one ayah.
 * @param {number} surah
 * @param {number} ayah
 * @returns {string}
 */
function ayahText(surah, ayah) {
  const pos = clampPosition({ surah, ayah });
  return TEXT[pos.surah][pos.ayah - 1];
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

module.exports = { BASMALAH, ayahText, hasOpeningBasmalah, toArabicDigits };
