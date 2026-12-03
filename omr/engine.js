// The engine's number, as a person reads it: the version of the whole conversion — Audiveris with
// our patches (omr-build/patches/00NN) *and* everything around it that shapes what a conversion
// stores: page prep, the OCR (language, the worker's Tesseract), the import-time clean-ups. A song
// converted from a PDF records it (library.js `engine.n`), so the song list can say which engine read
// it and offer to read again the ones an older engine read (docs/LIBRARY.md).
// Bump it with every change that a song converted before would need ⟳ Reconvert to get — an engine
// patch (with omr.js ENGINE then), or a JS change to the conversion; not for clean-ups that also run
// when a song loads (catalog.js cleanXml: already-converted songs get those without it).
// tools/jobstore.cjs checks it's at least the newest patch's number.
// Its own module, apart from omr.js: the song list reads it without loading the engine's page side.
//   19  patches 0016–0019 (Nov 21)
//   20  OCR language found per book — Russian lyrics (v143; the Audiveris build unchanged)
export const ENGINE_N = 20;
