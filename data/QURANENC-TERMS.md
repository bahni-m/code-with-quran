# Qur'an text and translations: QuranEnc.com (IslamHouse)

Everything in `data/quranenc/` comes from the [QuranEnc.com API](https://quranenc.com)
by IslamHouse, fetched by `scripts/fetch-quranenc.js` and stored exactly as returned.

| File | Content | Publisher | Version |
| --- | --- | --- | --- |
| `arabic.json` | Qur'an text, Hafs (King Fahd Complex) | via QuranEnc.com | – |
| `english_saheeh.json` | English translation with footnotes | Noor International Center (Saheeh International) | see `meta.version` |
| `indonesian_affairs.json` | Indonesian translation with footnotes | Ministry of Religious Affairs, Indonesia (Kemenag RI) | see `meta.version` |

## Terms we follow

1. **Whole and unchanged.** No edits, trimming or normalising; footnotes kept.
   `npm run fetch-text -- --check` byte-compares the bundle with a fresh fetch.
   In a pane too short for a long ayah the terminal reader scrolls (`space`/`u`)
   with a "↓ more" / "↑ more" marker, never cuts; a test walks all 6,236 ayat at 80×24.
2. **Source shown where the text appears**, with the version, in both readers and in `now`:
   `Translation: <name>, QuranEnc.com, v<version>`. On a narrow pane the line wraps; nothing is dropped.
3. **Free for users.** code-with-quran is MIT and free.
4. **Errors go back to them.** The web reader's "Report an error" link (and the URL `now` prints) opens the ayah
   on QuranEnc, where "Send a note on this translation" reaches the translators.
   Please don't fix text in this repo.
5. **No AI on their text.** Nothing here translates, summarises, explains or generates
   text from it; it is only shown verbatim.
6. **Keep the version current.** Re-run `npm run fetch-text` when QuranEnc publishes a new version.
