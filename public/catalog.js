// The songs the Sing and Play pages offer: the bundled samples and My songs (library.js), and a
// song's MusicXML as the pages read it — as stored.
import { listSongs, getSong, isMusicXml } from "./library.js?v=199";
import { applyCorr, startCorr } from "./corrections.js?v=199";

if (typeof document !== "undefined") startCorr(); // (the account's corrections, kept fresh: corrections.js)

// Bundled sample scores (songs/README.md). sing.html also lists them in its Samples optgroup.
export const SAMPLES = { "amazing-grace": { title: "Amazing Grace", url: "songs/amazing-grace.musicxml" } };

// A saved song's MusicXML, as stored — final: the clean-ups ran when it was converted (omr/importer.js),
// nothing changes it when it loads (CLAUDE.md "Conversion fixes go in the engine"; until v151 the
// clean-ups ran again here, cached per version, and the PDF's text was read on open). null for a
// PDF-only song (not converted yet: docs/LIBRARY.md) — and for one holding text that isn't MusicXML
// (a v89 device's "null": library.js isMusicXml), which is a PDF only too.
// With its corrections (v161, corrections.js: bars an assistant corrected, kept beside it) unless they're
// hidden on this device — raw: as stored, always.
export function songXml(song, { raw = false } = {}) {
  return isMusicXml(song?.xml) ? applyCorr(song.id, song.xml, { raw }) : null;
}

// A song by id (a sample's key or a library id) → { id, title, xml, source, rev, pdfOnly, engine, fing } —
// xml as the pages read it (null: a PDF only, not converted yet — pdfOnly), source "sample" or the
// library's ("pdf", "file", "link"… or null), rev the library's (a new one each time its MusicXML is
// replaced: its PDF read again) or null, engine the number of the engine that converted it (null:
// unknown — before v90, or not converted from a PDF), fing its stored piano fingering (fingering.js;
// null: none, a sample's is kept in memory) — or null when there's no such song. Throws when it
// couldn't be read (a sample that didn't download).
export async function loadSong(id) {
  if (!id) return null;
  if (SAMPLES[id]) {
    const res = await fetch(SAMPLES[id].url);
    if (!res.ok) throw new Error(`couldn't load (${res.status})`);
    return { id, title: SAMPLES[id].title, xml: applyCorr(id, await res.text()), source: "sample", rev: null, pdfOnly: false, engine: null, fing: null };
  }
  const song = await getSong(id);
  if (!song) return null;
  const xml = songXml(song);
  return { id, title: song.title, xml, source: song.source ?? null, rev: song.rev ?? null, pdfOnly: xml == null, engine: song.engine?.n ?? null, fing: song.fing ?? null };
}

// What the index knows of a song, without reading it: { id, title, added, rev?, k, eng?, fail? }
// (library.js; k "pdf" = a PDF only, "conv" = converted from a PDF — eng its engine number, 0 before
// v90 —, "xml"), { id, title, k: "sample" } for a sample, null for no such song.
export async function songInfo(id) {
  if (!id) return null;
  if (SAMPLES[id]) return { id, title: SAMPLES[id].title, k: "sample" };
  return (await listSongs()).find((x) => x.id === id) || null;
}

// A library song's rev as the index has it (no XML read): null for a sample, a song never replaced
// or one that isn't there (undefined).
export async function songRev(id) {
  if (!id || SAMPLES[id]) return null;
  const e = (await listSongs()).find((x) => x.id === id);
  return e ? e.rev ?? null : undefined;
}

// What a song menu lists: { samples: [{ id, title }], mine: [{ id, title, added, rev?, k, eng?, fail? }]
// (newest first; k "pdf": a PDF only — not something Sing or Play's notes can open yet).
export async function songChoices() {
  return {
    samples: Object.entries(SAMPLES).map(([id, s]) => ({ id, title: s.title })),
    mine: await listSongs(),
  };
}
