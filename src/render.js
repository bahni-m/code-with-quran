'use strict';

const quran = require('./quran');
const qt = require('./quran-text');
const arabic = require('./arabic');

/* ─── ANSI ─────────────────────────────────────────────────────────────── */

const ANSI = {
  reset: '\x1b[0m',
  dim: '\x1b[2m',
  bold: '\x1b[1m',
  italic: '\x1b[3m',
  fg: (n) => `\x1b[38;5;${n}m`,
};

const ANSI_RE = /\x1b\[[0-9;]*m/g;

// Arabic combining marks + bidi / zero-width joiners: no printable column.
//   U+0610-061A, U+064B-065F, U+0670, U+06D6-06DC, U+06DF-06E4, U+06E7-06E8,
//   U+06EA-06ED, U+200B-200F, U+FEFF
const ZERO_WIDTH_RE =
  /[ؐ-ًؚ-ٰٟۖ-ۜ۟-۪ۤۧۨ-ۭ​-‏﻿]/g;

function stripAnsi(str) {
  return String(str).replace(ANSI_RE, '');
}

/** Best-effort printable column width (Arabic combining marks count as 0). */
function displayWidth(str) {
  return [...stripAnsi(str).replace(ZERO_WIDTH_RE, '')].length;
}

/* ─── text layout ──────────────────────────────────────────────────────── */

/**
 * Greedy word-wrap to `width` columns. Returns an array of lines.
 * Splits on whitespace except U+00A0: QuranEnc's Arabic uses a no-break space to keep a pause mark (e.g. ۚ) on its word.
 */
function wrap(text, width) {
  const words = String(text).trim().split(/[^\S\u00a0]+/).filter(Boolean);
  if (!words.length) return [''];
  const lines = [];
  let line = '';
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (displayWidth(candidate) > width && line) {
      lines.push(line);
      line = w;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Pad a line to `width` columns. align: 'left' | 'right' | 'center'. */
function pad(line, width, align) {
  const slack = Math.max(0, width - displayWidth(line));
  if (align === 'right') return ' '.repeat(slack) + line;
  if (align === 'center') {
    const left = Math.floor(slack / 2);
    return ' '.repeat(left) + line + ' '.repeat(slack - left);
  }
  return line + ' '.repeat(slack);
}

function progressBar(percent, width) {
  const filled = Math.max(0, Math.min(width, Math.round((percent / 100) * width)));
  return '█'.repeat(filled) + '░'.repeat(width - filled);
}

/* ─── the frame ────────────────────────────────────────────────────────── */

/**
 * Build the reader frame as an array of at most `rows` strings.
 * Pure: no I/O, no terminal calls.
 *
 * @param {object} o
 * @param {number} o.cols
 * @param {number} o.rows
 * @param {{surah:number,ayah:number}} o.position
 * @param {boolean} [o.following]  follow-mode indicator
 * @param {boolean} [o.paused]     activation is off / disabled
 * @param {'logical'|'visual'} [o.direction]  'logical' (default) emits raw text
 *        for the terminal to shape/reorder; 'visual' reshapes and reverses it
 *        itself, for a bare terminal with no bidi.
 * @param {string} [o.translation]  QuranEnc translation key shown under the
 *        current ayah (with its footnotes), or 'off'. Default english_saheeh.
 * @param {number} [o.scroll]  line offset inside a current ayah too long for
 *        the pane (clamped).
 * @returns {{lines: string[], scroll: number, maxScroll: number, view: number}}
 */
function layout(o) {
  const cols = Math.max(24, o.cols || 80);
  const rows = Math.max(10, o.rows || 24);
  const shape = o.direction === 'visual' ? arabic.toVisual : (s) => s;
  const pos = quran.clampPosition(o.position);
  const s = quran.surah(pos.surah);
  const contentW = Math.min(cols - 4, 72);
  const margin = Math.floor((cols - contentW) / 2);
  const indent = (l) => ' '.repeat(margin) + l;
  const idx = quran.absoluteIndex(pos);
  const percent = Math.round((idx / quran.TOTAL_AYAT) * 1000) / 10;

  /* header (3 lines) */
  const flag = o.paused
    ? ANSI.fg(179) + 'paused' + ANSI.reset
    : o.following
      ? ANSI.fg(108) + '● following' + ANSI.reset
      : ANSI.fg(245) + '○ manual' + ANSI.reset;
  const title = ANSI.dim + 'code-with-quran' + ANSI.reset;
  const gap = Math.max(1, cols - displayWidth(title) - displayWidth(flag));
  const header = [
    title + ' '.repeat(gap) + flag,
    '',
    ANSI.dim +
      pad(
        `${s.name} · ${shape(s.arabic)} · ${s.meaning} · ${s.revelationPlace}`,
        cols,
        'center'
      ) +
      ANSI.reset,
  ];

  /* footer (3 lines): progress, source (QuranEnc's terms), keys */
  const key = o.translation === undefined ? qt.DEFAULT_TRANSLATION : o.translation;
  const meter = `${progressBar(percent, 20)}  ${percent}%   ${idx} / ${quran.TOTAL_AYAT}`;
  // QuranEnc's terms: translation name, site and version always shown. On a
  // narrow pane the line wraps onto more rows; nothing is dropped.
  const sourceLines = wrap(qt.sourceLine(key), cols).map(
    (l) => ANSI.dim + pad(l, cols, 'center') + ANSI.reset
  );
  const footer = [
    ANSI.dim + pad(meter, cols, 'center') + ANSI.reset,
    ...sourceLines,
    ...wrap('j/k ayah · space/u scroll · g goto · f follow · q quit', cols).map(
      (l) => ANSI.dim + pad(l, cols, 'center') + ANSI.reset
    ),
  ];

  /* body: current ayah bright, neighbours dim, packed to fill the middle */
  const bodyRows = Math.max(1, rows - header.length - footer.length - 2);
  const blocks = buildBlocks(pos, contentW, bodyRows, shape, key);

  // A short pane can't hold a long ayah with its translation and footnotes.
  // Never cut it: QuranEnc's terms ask for the text whole. Show a window of
  // the current ayah that the reader scrolls (space/d down, u up), with a
  // marker saying there is more above or below.
  let scroll = 0;
  let maxScroll = 0;
  let view = bodyRows;
  const cur = blocks.find((b) => b.current);
  if (cur && cur.lines.length > bodyRows) {
    const all = cur.lines;
    view = Math.max(1, bodyRows - 2); // 1 row for each marker
    maxScroll = Math.max(0, all.length - view);
    scroll = Math.max(0, Math.min(maxScroll, o.scroll || 0));
    // long form if it fits, else just the arrow and count
    const mark = (t) =>
      ANSI.reset + ANSI.fg(179) + pad(displayWidth(t) <= contentW ? t : t.replace(/ more.*$/, ''), contentW, 'left');
    const shown = all.slice(scroll, scroll + view);
    const below = all.length - scroll - shown.length;
    cur.lines = [
      mark(scroll > 0 ? `↑ ${scroll} more line${scroll === 1 ? '' : 's'} · u` : ''),
      ...shown,
      mark(below > 0 ? `↓ ${below} more line${below === 1 ? '' : 's'} · space` : '— end of ayah —'),
    ];
    blocks.length = 0;
    blocks.push(cur);
  }

  const bodyLines = [];
  for (const b of blocks) {
    for (const l of b.lines) {
      bodyLines.push(indent((b.current ? ANSI.bold : ANSI.dim) + l + ANSI.reset));
    }
    bodyLines.push('');
  }
  if (bodyLines[bodyLines.length - 1] === '') bodyLines.pop();

  const padTop = Math.max(0, Math.floor((bodyRows - bodyLines.length) / 2));
  const body = [...Array(padTop).fill(''), ...bodyLines].slice(0, bodyRows);
  while (body.length < bodyRows) body.push('');

  return { lines: [...header, '', ...body, '', ...footer].slice(0, rows), scroll, maxScroll, view };
}

/** The reader frame as an array of at most `rows` strings (see layout). */
function frame(o) {
  return layout(o).lines;
}

/**
 * The current ayah plus as many neighbours as fit in `maxRows`, current one
 * roughly centred in the stack.
 */
function buildBlocks(pos, width, maxRows, shape = (s) => s, key = 'off') {
  const make = (p) => {
    const withMarker = `${qt.ayahText(p.surah, p.ayah)} ۝${qt.toArabicDigits(p.ayah)}`;
    const current = p.surah === pos.surah && p.ayah === pos.ayah;
    const lines = wrap(withMarker, width).map((l) => pad(shape(l), width, 'right'));
    const tr = current ? qt.translation(p.surah, p.ayah, key) : null;
    if (tr) {
      // QuranEnc's terms: the translation whole, footnotes kept.
      lines.push('', ...wrap(tr.text, width).map((l) => pad(l, width, 'left')));
      const notes = tr.footnotes.split('\n').filter(Boolean);
      if (notes.length) lines.push('');
      for (const note of notes) {
        lines.push(...wrap(note, width).map((l) => ANSI.reset + ANSI.dim + pad(l, width, 'left')));
      }
    }
    return { lines, current };
  };

  const current = make(pos);
  const blocks = [current];
  let used = current.lines.length + 1;
  let before = pos;
  let after = pos;

  for (let step = 0; used < maxRows && step < 60; step++) {
    let added = false;
    if (step % 2 === 0) {
      const p = quran.rewind(before, 1, false);
      if ((p.surah !== before.surah || p.ayah !== before.ayah)) {
        const b = make(p);
        if (used + b.lines.length + 1 <= maxRows) {
          blocks.unshift(b);
          used += b.lines.length + 1;
          before = p;
          added = true;
        }
      }
    } else {
      const p = quran.advance(after, 1, false);
      if ((p.surah !== after.surah || p.ayah !== after.ayah)) {
        const b = make(p);
        if (used + b.lines.length + 1 <= maxRows) {
          blocks.push(b);
          used += b.lines.length + 1;
          after = p;
          added = true;
        }
      }
    }
    if (!added && step > 3) break;
  }
  return blocks;
}

module.exports = { ANSI, stripAnsi, displayWidth, wrap, pad, progressBar, frame, layout };
