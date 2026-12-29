'use strict';

const fs = require('fs');
const readline = require('readline');
const { statePath } = require('./paths');
const { loadState, saveState } = require('./state');
const { loadConfig } = require('./config');
const quran = require('./quran');
const render = require('./render');
const registry = require('./reader-registry');

const ALT_ON = '\x1b[?1049h';
const ALT_OFF = '\x1b[?1049l';
const CURSOR_HIDE = '\x1b[?25l';
const CURSOR_SHOW = '\x1b[?25h';
const CLEAR = '\x1b[2J\x1b[H';

/**
 * Run the full-screen reader. Resolves when the user quits.
 * In a non-TTY (piped) context it prints one frame and returns.
 * @param {{ input?: NodeJS.ReadStream, output?: NodeJS.WriteStream }} [opts]
 */
function run(opts = {}) {
  const input = opts.input || process.stdin;
  const out = opts.output || process.stdout;

  if (!out.isTTY || !input.isTTY) {
    const st = loadState();
    out.write(
      render
        .frame({
          cols: out.columns || 80,
          rows: out.rows || 24,
          position: { surah: st.surah, ayah: st.ayah },
          following: true,
          direction: loadConfig().direction,
          translation: loadConfig().translation,
        })
        .join('\n') + '\n'
    );
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    let following = true;
    let scroll = 0;
    let maxScroll = 0;
    let view = 3;
    let pos = posFromDisk();
    let lastSelfWrite = 0;
    let watcher = null;

    const heartbeat = registry.announce();
    const hbTimer = setInterval(heartbeat.beat, 5000);
    hbTimer.unref && hbTimer.unref();

    function posFromDisk() {
      const s = loadState();
      return quran.clampPosition({ surah: s.surah, ayah: s.ayah });
    }

    function persist() {
      lastSelfWrite = Date.now();
      const s = loadState();
      saveState({ ...s, surah: pos.surah, ayah: pos.ayah });
    }

    function paint() {
      const cfg = loadConfig();
      const res = render.layout({
        cols: out.columns || 80,
        rows: out.rows || 24,
        position: pos,
        following,
        paused: cfg.enabled === false,
        direction: cfg.direction,
        translation: cfg.translation,
        scroll,
      });
      scroll = res.scroll;
      maxScroll = res.maxScroll;
      view = res.view;
      out.write(CLEAR + res.lines.join('\r\n'));
    }

    // Never scroll past a line: at most one window per press.
    const step = () => Math.max(1, Math.min(3, view));

    // Scroll inside an ayah too long for the pane; space at the end moves on.
    function scrollBy(delta, advanceAtEnd) {
      if (delta > 0 && scroll >= maxScroll) return advanceAtEnd ? move(+1) : undefined;
      if (delta < 0 && scroll <= 0) return undefined;
      scroll = Math.max(0, Math.min(maxScroll, scroll + delta));
      return paint();
    }

    function move(delta) {
      scroll = 0;
      pos =
        delta > 0 ? quran.advance(pos, delta, true) : quran.rewind(pos, -delta, true);
      persist();
      paint();
    }

    function armWatch() {
      try {
        // make sure the file exists so fs.watch has something to watch
        saveState(loadState());
        watcher = fs.watch(statePath(), { persistent: false }, () => {
          if (Date.now() - lastSelfWrite < 400) return;
          const disk = posFromDisk();
          if (disk.surah === pos.surah && disk.ayah === pos.ayah) return;
          if (following) {
            pos = disk;
            scroll = 0;
            paint();
          }
        });
      } catch {
        watcher = null;
      }
    }

    function cleanup() {
      clearInterval(hbTimer);
      if (watcher) watcher.close();
      try {
        input.setRawMode(false);
      } catch {
        /* ignore */
      }
      input.pause();
      input.removeListener('keypress', onKey);
      process.removeListener('SIGWINCH', paint);
      process.removeListener('SIGTERM', cleanup);
      heartbeat.clear();
      out.write(CURSOR_SHOW + ALT_OFF);
      resolve();
    }

    function onKey(str, key) {
      if (!key) return;
      if (key.ctrl && key.name === 'c') return cleanup();
      switch (key.name) {
        case 'q':
        case 'escape':
          return cleanup();
        case 'j':
        case 'n':
        case 'right':
        case 'down':
          return move(+1);
        case 'space':
        case 'pagedown':
          return scrollBy(+step(), key.name === 'space');
        case 'd':
          return scrollBy(+step(), false);
        case 'u':
        case 'pageup':
          return scrollBy(-step(), false);
        case 'k':
        case 'p':
        case 'left':
        case 'up':
          return move(-1);
        case 'f':
          following = !following;
          if (following) pos = posFromDisk();
          scroll = 0;
          return paint();
        case 'r':
          pos = posFromDisk();
          scroll = 0;
          return paint();
        case 'g':
          return promptGoto();
        default:
          return undefined;
      }
    }

    function promptGoto() {
      input.removeListener('keypress', onKey);
      try {
        input.setRawMode(false);
      } catch {
        /* ignore */
      }
      const row = out.rows || 24;
      out.write(
        `${CURSOR_SHOW}\x1b[${row};1H\x1b[2K` +
          render.ANSI.dim +
          'goto (e.g. 2:255, Al-Kahf) › ' +
          render.ANSI.reset
      );
      const rl = readline.createInterface({ input, output: out });
      rl.question('', (answer) => {
        rl.close();
        try {
          if (answer.trim()) {
            pos = quran.parseReference(answer.trim());
            persist();
          }
        } catch {
          /* ignore a bad reference */
        }
        try {
          input.setRawMode(true);
        } catch {
          /* ignore */
        }
        input.resume();
        input.on('keypress', onKey);
        out.write(CURSOR_HIDE);
        paint();
      });
    }

    readline.emitKeypressEvents(input);
    input.setRawMode(true);
    input.resume();
    input.on('keypress', onKey);
    process.on('SIGWINCH', paint);
    process.on('SIGTERM', cleanup);

    armWatch();
    out.write(ALT_ON + CURSOR_HIDE);
    paint();
  });
}

module.exports = { run };
