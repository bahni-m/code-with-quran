'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const qt = require('../src/quran-text');
const quran = require('../src/quran');
const render = require('../src/render');

const DATA = path.join(__dirname, '..', 'data', 'quranenc');

test('bundled QuranEnc data: 6,236 ayat in each file, versions recorded', () => {
  for (const name of ['arabic', ...qt.TRANSLATION_KEYS]) {
    const d = JSON.parse(fs.readFileSync(path.join(DATA, `${name}.json`), 'utf8'));
    let total = 0;
    for (let s = 1; s <= 114; s++) {
      assert.equal(d.ayat[s].length, quran.surah(s).ayahs, `${name} surah ${s}`);
      total += d.ayat[s].length;
    }
    assert.equal(total, 6236);
    assert.equal(d.meta.source, 'QuranEnc.com');
    if (name !== 'arabic') assert.match(d.meta.version, /^\d+\.\d+\.\d+$/);
  }
  assert.deepEqual(qt.TRANSLATION_KEYS, ['english_saheeh', 'indonesian_affairs']);
});

test('basmalah is Al-Fatihah 1 as given, and not repeated inside ayah 1 elsewhere', () => {
  assert.equal(qt.BASMALAH, qt.ayahText(1, 1));
  assert.ok(!qt.ayahText(2, 1).includes(qt.BASMALAH));
});

test('translation is returned whole, footnotes kept', () => {
  const tr = qt.translation(2, 255, 'english_saheeh');
  assert.match(tr.text, /^All.h - there is no deity except Him/);
  assert.match(tr.text, /\[98\]/);
  assert.match(tr.footnotes, /^\[98\] /);
  assert.ok(qt.translation(2, 255, 'indonesian_affairs').text.length > 0);
  assert.equal(qt.translation(2, 255, 'off'), null);
});

test('source line names the translation, QuranEnc and the version', () => {
  const v = qt.translationMeta('english_saheeh').version;
  assert.equal(qt.sourceLine('english_saheeh'), `Translation: Saheeh International (Noor International Center), QuranEnc.com, v${v}`);
  assert.match(qt.sourceLine('indonesian_affairs'), /^Translation: Kemenag RI .*QuranEnc\.com, v\d/);
  assert.equal(qt.sourceLine('off'), 'Qur\u2019an text: QuranEnc.com (Hafs)');
});

test('report link points at the ayah on QuranEnc', () => {
  assert.equal(qt.reportUrl(2, 255, 'indonesian_affairs'), 'https://quranenc.com/en/browse/indonesian_affairs/2#ayah-255');
  assert.equal(qt.reportUrl(1, 1, 'off'), 'https://quranenc.com/en/browse/english_saheeh/1#ayah-1');
  assert.equal(quran.buildUrl({ surah: 2, ayah: 255 }, 'quranenc'), 'https://quranenc.com/en/browse/english_saheeh/2#ayah-255');
});

test('terminal frame shows the translation and the source line; off hides the translation', () => {
  const on = render.frame({ cols: 100, rows: 60, position: { surah: 1, ayah: 2 } }).map(render.stripAnsi).join('\n');
  assert.match(on, /\[All\] praise is \[due\] to All.h/);
  assert.match(on, /Translation: Saheeh International .*QuranEnc\.com/);
  const off = render.frame({ cols: 100, rows: 60, position: { surah: 1, ayah: 2 }, translation: 'off' })
    .map(render.stripAnsi).join('\n');
  assert.doesNotMatch(off, /praise is/);
  assert.match(off, /Qur.an text: QuranEnc\.com/);
});

test('web frame carries translation, source and report link; config can switch it', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cwq-qe-'));
  const prev = process.env.CODE_WITH_QURAN_HOME;
  process.env.CODE_WITH_QURAN_HOME = home;
  try {
    delete require.cache[require.resolve('../src/web-reader')];
    const web = require('../src/web-reader');
    const { saveConfig, loadConfig } = require('../src/config');
    let d = web.frameData(1);
    assert.equal(d.translation.key, 'english_saheeh');
    assert.match(d.source, /QuranEnc\.com/);
    assert.match(d.reportUrl, /^https:\/\/quranenc\.com\/en\/browse\/english_saheeh\//);
    saveConfig({ ...loadConfig(), translation: 'indonesian_affairs' });
    d = web.frameData(1);
    assert.equal(d.translation.key, 'indonesian_affairs');
    assert.equal(d.translation.language, 'id');
    saveConfig({ ...loadConfig(), translation: 'off' });
    assert.equal(web.frameData(1).translation, null);
    saveConfig({ ...loadConfig(), translation: 'klingon' });
    assert.equal(loadConfig().translation, 'english_saheeh'); // unknown key refused, default kept
  } finally {
    if (prev === undefined) delete process.env.CODE_WITH_QURAN_HOME;
    else process.env.CODE_WITH_QURAN_HOME = prev;
  }
});

test('a short pane never cuts the translation silently', () => {
  for (const [cols, rows] of [[80, 24], [40, 20]]) {
    const lines = render.frame({ cols, rows, position: { surah: 2, ayah: 255 } }).map(render.stripAnsi);
    assert.ok(lines.length <= rows);
    assert.ok(lines.some((l) => /… more/.test(l)), `${cols}x${rows} should say the text continues`);
  }
  const tall = render.frame({ cols: 100, rows: 80, position: { surah: 2, ayah: 255 } }).map(render.stripAnsi);
  assert.ok(!tall.some((l) => /… more/.test(l)));
  assert.ok(tall.some((l) => l.includes('[103] Whose greatness is unlimited')));
});

test('narrow pane keeps the version in the source line', () => {
  const v = qt.translationMeta('english_saheeh').version;
  const lines = render.frame({ cols: 40, rows: 20, position: { surah: 1, ayah: 1 } }).map(render.stripAnsi);
  assert.ok(lines.some((l) => l.includes(`QuranEnc.com v${v}`)));
});

test('quranenc browser link follows the configured translation', () => {
  assert.equal(quran.buildUrl({ surah: 2, ayah: 255 }, 'quranenc', 'indonesian_affairs'),
    'https://quranenc.com/en/browse/indonesian_affairs/2#ayah-255');
  assert.equal(quran.buildUrl({ surah: 2, ayah: 255 }, 'quranenc', 'off'),
    'https://quranenc.com/en/browse/english_saheeh/2#ayah-255');
});
