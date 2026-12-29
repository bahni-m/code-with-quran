#!/usr/bin/env node
'use strict';

/*
 * Builds data/quran-uthmani.json from QuranEnc.com (an IslamHouse.com project),
 * the Arabic Hafs text served by the QuranEnc API with every translation.
 *
 * This runs at build time only. The reader itself stays zero-dependency and
 * fully offline: it reads the bundled JSON and never calls the network.
 *
 * Output shape: { "<surahNumber>": ["<ayah 1>", "<ayah 2>", ...], ... }
 * Provenance (translation key, version, fetch date) goes to
 * data/quran-text-source.json.
 *
 * The text is stored verbatim, exactly as QuranEnc serves it (IslamHouse terms:
 * used whole and unchanged). QuranEnc does not prepend the opening basmalah to
 * ayah 1, so no stripping is needed: the reader shows the basmalah as an
 * unnumbered header using Al-Fatihah 1:1 from the same text.
 *
 * Usage:
 *   node scripts/build-quran-text.js            # fetch all 114 surahs from the API
 *   node scripts/build-quran-text.js --check    # fetch and compare, write nothing
 *   QURANENC_KEY=english_saheeh node scripts/build-quran-text.js
 */

const fs = require('fs');
const path = require('path');

const API = 'https://quranenc.com/api/v1';
// The Arabic text is the same for every translation key; the key only picks
// which translation record the request goes through (and its version stamp).
const KEY = process.env.QURANENC_KEY || 'english_saheeh';
const CHECK = process.argv.includes('--check');
const DATA = path.join(__dirname, '..', 'data');

async function getJson(url, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (i >= tries) throw new Error(`${url}: ${err.message}`);
      await new Promise((r) => setTimeout(r, 500 * i));
    }
  }
}

async function main() {
  const surahs = JSON.parse(fs.readFileSync(path.join(DATA, 'surahs.json'), 'utf8'));
  if (surahs.length !== 114) throw new Error('data/surahs.json must list 114 surahs');

  const list = await getJson(`${API}/translations/list`);
  const meta = (list.translations || []).find((t) => t.key === KEY);
  if (!meta) throw new Error(`QuranEnc translation key not found: ${KEY}`);

  const out = {};
  let total = 0;
  for (const s of surahs) {
    const { result } = await getJson(`${API}/translation/sura/${KEY}/${s.number}`);
    if (!Array.isArray(result) || result.length !== s.ayahs) {
      throw new Error(`Surah ${s.number}: expected ${s.ayahs} ayat, got ${result && result.length}`);
    }
    out[s.number] = result.map((a, i) => {
      if (Number(a.sura) !== s.number || Number(a.aya) !== i + 1) {
        throw new Error(`Surah ${s.number}: out-of-order record ${a.sura}:${a.aya}`);
      }
      if (typeof a.arabic_text !== 'string' || !a.arabic_text.trim()) {
        throw new Error(`Empty arabic_text at ${s.number}:${i + 1}`);
      }
      return a.arabic_text;
    });
    total += result.length;
  }
  if (total !== 6236) throw new Error(`Ayah total mismatch: got ${total}, expected 6236`);

  const textPath = path.join(DATA, 'quran-uthmani.json');
  const body = JSON.stringify(out) + '\n';
  if (CHECK) {
    const same = fs.readFileSync(textPath, 'utf8') === body;
    console.log(same ? 'OK: bundled text matches QuranEnc byte for byte' : 'DIFF: bundled text differs from QuranEnc');
    process.exit(same ? 0 : 1);
  }

  fs.writeFileSync(textPath, body);
  const source = {
    provider: 'QuranEnc.com (IslamHouse.com)',
    api: `${API}/translation/sura/${KEY}/{surah}`,
    field: 'arabic_text',
    translationKey: KEY,
    translationVersion: meta.version,
    translationLastUpdate: new Date(meta.last_update * 1000).toISOString().slice(0, 10),
    fetched: new Date().toISOString().slice(0, 10),
    surahs: 114,
    ayat: total,
  };
  fs.writeFileSync(path.join(DATA, 'quran-text-source.json'), JSON.stringify(source, null, 2) + '\n');
  const kb = Math.round(fs.statSync(textPath).size / 1024);
  console.log(`Wrote ${total} ayat (${kb} KB) from QuranEnc ${KEY} v${meta.version} to ${textPath}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
