// The engine's number, as a person reads it: the version of the whole conversion — Audiveris with
// our patches (omr-build/patches/00NN) *and* everything around it that shapes what a conversion
// stores. Two numbers, major.minor (the owner, 2026-12-04: nothing changes a song when it loads —
// what's stored is final, so every fix reaches a stored song through a conversion):
//   ENGINE_N (major): Audiveris with our patches, page prep, the OCR (language, the worker's
//     Tesseract) — what the engine outputs. A song read by an older major needs a full ⟳ Reconvert.
//   CLEAN_N (minor): the JS after the engine — omr/fixscore.js's clean-ups, the PDF's text (extras.js),
//     the title and mode. A song read by this major keeps the engine's raw output (library.js `raw`),
//     so a newer minor is applied in seconds from it (importer.js updateSong), no Java.
// A song converted from a PDF records both (library.js `engine` { n, m }), so the song list can say
// which engine read it and offer to read again what an older one read (docs/LIBRARY.md).
// tools/jobstore.cjs checks ENGINE_N is at least the newest patch's number.
// Its own module, apart from omr.js: the song list reads it without loading the engine's page side.
//   19  patches 0016–0019 (Nov 21)
//   20  OCR language found per book — Russian lyrics (v143; the Audiveris build unchanged)
//   21  patch 0020: a stem's flags counted in the image (Killing Me Softly's 16ths, v153)
//   26  patches 0021–0026: ledgers, an eighth's flag, a sharp in the lyrics, overlapping heads,
//       short stems (the Russian romance, v154; the number follows the newest patch)
//   28  patches 0027–0028: a cue head an octave from its partner (Piano Man's left-hand octaves),
//       a rest inside a lyric or along a slanted line dropped (v155)
//   30  patches 0029–0030: a natural the key implies, ledgers the print broke (v156)
//   31  patch 0031: a dot on a staff line, a natural glued to a ledger stub (v157)
//   32  patch 0032: lyrics — hyphens drawn low (the romance's "мол _ чал"), a syllable the page's OCR
//       dropped read on its own, a lone digit on a Cyrillic line kept (v158)
//   33  patch 0032 again: a dropped syllable whose letters print a little apart is one hole
//       (the browser's "ли" in the romance's bar 13 read as two halves, and refused) (v159)
//   34  OCR: a book not in English also read by Tesseract's LSTM engine, its spelling taken for
//       the legacy engine's words of the same length ("пой" → "лой", "пет" → "лет") (v160)
//   35  OCR: Armenian — the LSTM's hye+eng words on Armenian lyric lines, the legacy engine
//       reading in English for the rest; patch 0033: a word the text font can't draw sized as
//       Latin, not dropped as too big ("Siro Yerg", v196)
export const ENGINE_N = 35;
// The minor counts the clean-ups' versions on its own (a new major doesn't reset it): v21.1 = engine
// 21 with the clean-ups of v152.
//   1  the first minor kept (v152): every clean-up up to v151's, extras.js's text, at conversion only
//   2  a lone "3" in Russian lyrics is "э" (v158)
export const CLEAN_N = 2;

// A song (its index entry: eng = major, engm = minor, raw = 1 when it keeps the engine's output) →
// what bringing it up to date takes: "full" (the engine again), "quick" (the clean-ups again, from
// its raw output), or null (current). Only for songs converted from a PDF (k "conv").
export function staleness(e) {
  if (!e || e.k !== "conv") return null;
  const n = e.eng || 0, m = e.engm || 0;
  if (n < ENGINE_N) return "full";
  if (m < CLEAN_N) return e.raw ? "quick" : "full";
  return null;
}
// "v20.1" (a song's engine: unknown → "≤v9"; before minors → "v20.0").
export const engineLabel = (n, m) => (n ? `v${n}.${m || 0}` : "≤v9");
export const ENGINE_LABEL = engineLabel(ENGINE_N, CLEAN_N);
