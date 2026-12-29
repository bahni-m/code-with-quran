#!/usr/bin/env node
'use strict';

/*
 * Fetches the Qur'an text and translations from QuranEnc.com (IslamHouse) at
 * build time and bundles them in data/, so the reader stays offline-first.
 *
 *   node scripts/fetch-quranenc.js            # (re)write data/quranenc/*.json
 *   node scripts/fetch-quranenc.js --check    # fresh fetch, byte-compare with data/
 *
 * Output:
 *   data/quranenc/arabic.json          { meta, ayat: { "<sura>": ["<ayah 1>", ...] } }
 *   data/quranenc/<translation>.json   { meta, ayat: { "<sura>": [[translation, footnotes], ...] } }
 *
 * QuranEnc terms (see data/QURANENC-TERMS.md): text whole and unchanged
 * (footnotes kept), source + version shown where the text appears, free for
 * users, errors reported back to them, no AI on their text. This script stores
 * every field exactly as the API returns it: no trimming, no normalising.
 */

const fs = require('fs');
const path = require('path');

const API = 'https://quranenc.com/api/v1';
// The Arabic (Hafs, King Fahd Complex) comes with every translation; it is
// taken from the first key and checked identical across the others.
const TRANSLATIONS = ['english_saheeh', 'indonesian_affairs'];
const OUT_DIR = path.join(__dirname, '..', 'data', 'quranenc');
const SURAHS = 114;
const TOTAL = 6236;

async function get(url, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (i >= tries) throw new Error(`${url}: ${err.message}`);
      await new Promise((r) => setTimeout(r, 1000 * i));
    }
  }
}

async function listing() {
  const langs = [...new Set(TRANSLATIONS.map((k) => k.split('_')[0]))];
  const iso = { english: 'en', indonesian: 'id' };
  const all = [];
  for (const l of langs) {
    const r = await get(`${API}/translations/list/${iso[l] || l}`);
    all.push(...r.translations);
  }
  return all;
}

async function build() {
  const list = await listing();
  const out = {};
  let arabic = null;
  for (const key of TRANSLATIONS) {
    const info = list.find((t) => t.key === key);
    if (!info) throw new Error(`QuranEnc has no translation "${key}"`);
    const ayat = {};
    const ar = {};
    let total = 0;
    for (let s = 1; s <= SURAHS; s++) {
      const { result } = await get(`${API}/translation/sura/${key}/${s}`);
      result.forEach((r, i) => {
        if (Number(r.sura) !== s || Number(r.aya) !== i + 1) {
          throw new Error(`${key} ${s}: out-of-order ayah ${r.sura}:${r.aya}`);
        }
      });
      ayat[s] = result.map((r) => [r.translation, r.footnotes || '']);
      ar[s] = result.map((r) => r.arabic_text);
      total += result.length;
    }
    if (total !== TOTAL) throw new Error(`${key}: ${total} ayat, expected ${TOTAL}`);
    if (!arabic) {
      arabic = ar;
    } else if (JSON.stringify(arabic) !== JSON.stringify(ar)) {
      throw new Error(`${key}: Arabic text differs from ${TRANSLATIONS[0]}`);
    }
    out[key] = {
      meta: {
        key,
        title: info.title,
        description: info.description,
        language: info.language_iso_code,
        direction: info.direction,
        version: info.version,
        last_update: info.last_update,
        source: 'QuranEnc.com',
        url: `https://quranenc.com/en/browse/${key}`,
      },
      ayat,
    };
  }
  out.arabic = {
    meta: {
      key: 'arabic',
      title: 'Qur\u2019an text (Hafs), King Fahd Complex, as served by QuranEnc.com',
      source: 'QuranEnc.com',
      via: TRANSLATIONS[0],
      url: 'https://quranenc.com',
    },
    ayat: arabic,
  };
  return out;
}

const serialise = (obj) => JSON.stringify(obj) + '\n';

async function main() {
  const fresh = await build();
  if (process.argv.includes('--check')) {
    const fails = [];
    for (const [name, obj] of Object.entries(fresh)) {
      const file = path.join(OUT_DIR, `${name}.json`);
      const have = fs.existsSync(file) ? fs.readFileSync(file) : Buffer.alloc(0);
      if (!have.equals(Buffer.from(serialise(obj), 'utf8'))) {
        fails.push(`${name}.json${have.length ? '' : ' (missing)'}`);
        if (have.length) {
          const old = JSON.parse(have.toString('utf8')).meta || {};
          if (old.version !== obj.meta.version) {
            fails.push(`  version ${old.version} -> ${obj.meta.version}: rerun without --check`);
          }
        }
      }
    }
    console.log(
      fails.length ? `byte-compare: MISMATCH\n${fails.join('\n')}` : 'byte-compare: OK, all files identical to QuranEnc'
    );
    process.exit(fails.length ? 1 : 0);
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const [name, obj] of Object.entries(fresh)) {
    const file = path.join(OUT_DIR, `${name}.json`);
    fs.writeFileSync(file, serialise(obj));
    const kb = Math.round(fs.statSync(file).size / 1024);
    console.log(`wrote ${path.relative(process.cwd(), file)} (${kb} KB)${obj.meta.version ? ` v${obj.meta.version}` : ''}`);
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
