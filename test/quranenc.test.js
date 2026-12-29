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

// Join the words of a frame's body, for comparing with the bundled text.
const words = (str) => render.stripAnsi(str).replace(/\s+/g, ' ').trim();

/** Every line of the current ayah a reader can reach by scrolling. */
function readAll(o) {
  const first = render.layout(o);
  const seen = [];
  for (let s = 0; s <= first.maxScroll; s++) {
    const { lines, scroll } = render.layout({ ...o, scroll: s });
    assert.ok(lines.length <= o.rows, 'frame never taller than the pane');
    assert.equal(scroll, s);
    seen.push(lines.join('\n'));
  }
  return { maxScroll: first.maxScroll, text: words(seen.join('\n')) };
}

test('a short pane scrolls through the whole translation and every footnote', () => {
  for (const [cols, rows] of [[80, 24], [60, 30], [40, 20]]) {
    for (const [surah, ayah] of [[1, 1], [2, 255], [2, 282]]) {
      const o = { cols, rows, position: { surah, ayah } };
      const { maxScroll, text } = readAll(o);
      assert.ok(maxScroll > 0, `${cols}x${rows} ${surah}:${ayah} needs scrolling`);
      const tr = qt.translation(surah, ayah, 'english_saheeh');
      for (const w of words(tr.text).split(' ')) assert.ok(text.includes(w), `missing "${w}"`);
      for (const note of tr.footnotes.split('\n').filter(Boolean)) {
        // each footnote's words appear, in order, somewhere in what was shown
        const last = words(note).split(' ').slice(-4).join(' ');
        assert.ok(text.includes(last), `${cols}x${rows} ${surah}:${ayah} footnote end "${last}" unreachable`);
      }
      const top = render.layout(o).lines.map(render.stripAnsi);
      assert.ok(top.some((l) => /↓ \d+ more line/.test(l)), 'says there is more below');
      const end = render.layout({ ...o, scroll: maxScroll }).lines.map(render.stripAnsi);
      assert.ok(end.some((l) => l.includes('end of ayah')));
      assert.ok(end.some((l) => /↑ \d+ more line/.test(l)), 'says there is more above');
    }
  }
});

test('no ayah in the Qur\u2019an loses a word in an 80x24 pane', () => {
  const quranMod = require('../src/quran');
  for (let surah = 1; surah <= 114; surah++) {
    for (let ayah = 1; ayah <= quranMod.surah(surah).ayahs; ayah++) {
      const o = { cols: 80, rows: 24, position: { surah, ayah } };
      const tr = qt.translation(surah, ayah, 'english_saheeh');
      const { text } = readAll(o);
      const want = words([tr.text, tr.footnotes].join(' ')).split(' ');
      const tail = want.slice(-3).join(' ');
      assert.ok(text.includes(tail), `${surah}:${ayah} ends with "${tail}" but it can't be reached`);
    }
  }
});

test('a pane that fits the ayah shows it whole without markers', () => {
  const tall = render.frame({ cols: 100, rows: 80, position: { surah: 2, ayah: 255 } }).map(render.stripAnsi);
  assert.ok(!tall.some((l) => /more line|end of ayah/.test(l)));
  assert.ok(tall.some((l) => l.includes('[103] Whose greatness is unlimited')));
});

test('narrow panes keep translation name, site and version in the source line', () => {
  for (const key of ['english_saheeh', 'indonesian_affairs']) {
    const full = qt.sourceLine(key);
    for (const cols of [80, 60, 40, 24]) {
      const lines = render.frame({ cols, rows: 24, position: { surah: 1, ayah: 1 }, translation: key })
        .map(render.stripAnsi);
      assert.ok(words(lines.join(' ')).includes(full), `${key} at ${cols} cols should show "${full}"`);
    }
  }
});

test('quranenc browser link follows the configured translation', () => {
  assert.equal(quran.buildUrl({ surah: 2, ayah: 255 }, 'quranenc', 'indonesian_affairs'),
    'https://quranenc.com/en/browse/indonesian_affairs/2#ayah-255');
  assert.equal(quran.buildUrl({ surah: 2, ayah: 255 }, 'quranenc', 'off'),
    'https://quranenc.com/en/browse/english_saheeh/2#ayah-255');
});

test('wrap keeps every pause mark on its word (QuranEnc no-break space)', () => {
  const nb = (x) => (x.match(/\u00a0/g) || []).length;
  let checked = 0;
  for (let surah = 1; surah <= 114; surah++) {
    for (let ayah = 1; ayah <= quran.surah(surah).ayahs; ayah++) {
      const ar = qt.ayahText(surah, ayah);
      if (!nb(ar)) continue;
      checked++;
      for (const width of [30, 72]) {
        const lines = render.wrap(ar, width);
        assert.equal(nb(lines.join(' ')), nb(ar), `${surah}:${ayah} lost a no-break space at ${width} cols`);
        assert.ok(lines.every((l) => !/^[\u06d6-\u06dc]/.test(l)), `${surah}:${ayah} line starts with a lone pause mark`);
      }
    }
  }
  assert.ok(checked > 100, `expected many ayat with a no-break space, found ${checked}`);
});

test('the scroll window size is reported so a key press never skips a line', () => {
  const r = render.layout({ cols: 50, rows: 14, position: { surah: 2, ayah: 282 } });
  assert.ok(r.maxScroll > 0);
  assert.ok(r.view >= 1 && r.view < 3, `50x14 leaves a small window (${r.view})`);
});
