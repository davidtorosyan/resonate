// What a song's PDF says in its text layer that the OMR export lost or never had (vector PDFs
// only — a scan has no text layer): the road map — segno signs (Musicnotes' text font draws
// them as "%", "%%"), D.S. / D.S.S. / D.C. … al Coda I / II / al Fine, To Coda I / II (the sign
// "Þ"), the Coda headings "CODA I" / "CODA II", Fine — and verses printed as a paragraph after
// the music ("2. See additional lyrics" under the tune, "Verse 2:" and its lines at the end:
// Killing Me Softly). Audiveris reads the signs as text it can't place ("D.S. 55 al Coda I"),
// moves headings to page credits or drops them, and drops the paragraph (it isn't on a staff).
//
// Each mark is placed on a bar with the song's own layout (pdfmap.js: where Audiveris saw each
// bar on the page): a mark printed above a staff belongs to that system — the segno and a Coda
// heading at the bar they start, D.S. / To Coda / Fine at the bar they end.
//
//   readExtras(doc (pdf.js), xml (the song's stored MusicXML), { pages }) →
//     { v, marks: [{ kind: segno | coda | ds | dc | tocoda | fine, name?, al?, bar }],
//       verses: [{ n, text (lines joined by "\n"), bar (the anchor's: "See additional lyrics"),
//                  label }] }
//   bar = the MusicXML measure number. fixscore.js applyExtras writes them into the score.
//   songExtras(song, getPdf) → the song's (computed once per song and version: the caller saves).

import { readLayout, sheetPages, musicPages } from "./pdfmap.js?v=144";

export const EXTRAS_V = 1;

const roman = (s) => ({ i: 1, ii: 2, iii: 3, "1": 1, "2": 2, "3": 3 })[String(s || "").toLowerCase()] || null;

// A page's text as rows of phrases: items sharing a baseline, split where the gap is wide.
function phrases(items) {
  const rows = [];
  for (const it of items) {
    let row = rows.find((r) => Math.abs(r.y - it.y) < Math.max(0.003, it.size * 0.25));
    if (!row) rows.push((row = { y: it.y, items: [] }));
    row.items.push(it);
  }
  const out = [];
  for (const r of rows) {
    r.items.sort((a, b) => a.x - b.x);
    let cur = null;
    for (const it of r.items) {
      if (cur && it.x - (cur.x1) < 0.025) { cur.text += (it.x - cur.x1 > 0.002 ? " " : "") + it.str; cur.x1 = it.x + it.w; cur.parts.push(it); }
      else out.push((cur = { y: r.y, x0: it.x, x1: it.x + it.w, text: it.str, parts: [it], size: it.size }));
    }
  }
  return out;
}

// The marks a phrase spells: [{ kind, name, al, at: "start" | "end", x }].
function marksOf(ph) {
  const t = ph.text.replace(/\s+/g, " ").trim(), out = [];
  let m;
  if ((m = /\bD\.\s?S\.\s?S\.|\bD\.\s?S\.\s*(%%)/i.exec(t))) {
    const al = /al\s+Coda\s*(II|I|2|1)?\b/i.exec(t), fine = /al\s+Fine/i.test(t);
    out.push({ kind: "ds", name: 2, al: al ? roman(al[1]) || 1 : null, fine, at: "end", x: ph.x1 });
  } else if (/\bD\.\s?S\./i.test(t) || /\bdal\s+segno\b/i.test(t)) {
    const al = /al\s+Coda\s*(II|I|2|1)?\b/i.exec(t), fine = /al\s+Fine/i.test(t);
    out.push({ kind: "ds", name: 1, al: al ? roman(al[1]) || 1 : null, fine, at: "end", x: ph.x1 });
  } else if (/\bD\.\s?C\./i.test(t) || /\bda\s+capo\b/i.test(t)) {
    const al = /al\s+Coda\s*(II|I|2|1)?\b/i.exec(t), fine = /al\s+Fine/i.test(t);
    out.push({ kind: "dc", al: al ? roman(al[1]) || 1 : null, fine, at: "end", x: ph.x1 });
  } else if ((m = /\bTo\s+Coda\s*(II|I|2|1)?\b\s*(Þ+)?/i.exec(t))) {
    out.push({ kind: "tocoda", name: roman(m[1]) || (m[2] ? m[2].length : 1), at: "end", x: ph.x1 });
  } else if ((m = /^(?:Þ+\s*)?CODA\s*(II|I|2|1)?\s*(Þ+)?$/i.exec(t))) {
    out.push({ kind: "coda", name: roman(m[1]) || (m[2] ? m[2].length : 1), at: "start", x: ph.x0 });
  } else if (/^fine$/i.test(t)) {
    out.push({ kind: "fine", at: "end", x: ph.x1 });
  } else {
    // a segno sign, alone or before a heading ("% Verse", "%% Chorus")
    const first = ph.parts[0];
    if (first && /^%{1,2}$/.test(first.str.trim())) out.push({ kind: "segno", name: first.str.trim().length, at: "start", x: first.x });
  }
  return out;
}

// The system a point on a page belongs to: text above a staff is that staff's (marks, headings);
// `below`: text under a staff is the staff above's (a lyric). → [measures of that system] | null
function systemAt(ms, y, below = false) {
  const sys = new Map();
  for (const m of ms) { const k = m.sys; if (!sys.has(k)) sys.set(k, []); sys.get(k).push(m); }
  let best = null, bd = Infinity;
  for (const list of sys.values()) {
    const y0 = list[0].y0, y1 = list[0].y1;
    const d = y < y0 ? (y0 - y) * (below ? 3 : 1) : y > y1 ? (y - y1) * (below ? 1 : 3) : 0;
    if (d < bd) { bd = d; best = list; }
  }
  return best && bd < 0.12 ? best : null;
}
function barAt(list, x) {
  if (!list) return null;
  let best = list[0], bd = Infinity;
  for (const m of list) {
    const d = x < m.x0 ? m.x0 - x : x > m.x1 ? x - m.x1 : 0;
    if (d < bd) { bd = d; best = m; }
  }
  return best;
}

const FOOTER = /authori[sz]ed for use|©|copyright|rights reserved|international copyright|used by permission/i;

export async function readExtras(doc, xml, { pages = null } = {}) {
  const out = { v: EXTRAS_V, marks: [], verses: [] };
  const layout = readLayout(xml);
  if (!layout) return out;
  // every page's text first: a scan (none) or a PDF with nothing of the kind costs no more
  const texts = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const [vx0, vy0, vx1, vy1] = page.view, W = vx1 - vx0, H = vy1 - vy0;
    const content = await page.getTextContent();
    const items = [];
    for (const it of content.items || []) {
      const str = it.str || "";
      if (!str.trim() || !it.transform) continue;
      const size = (Math.hypot(it.transform[2], it.transform[3]) || it.height || 0) / H;
      items.push({ str, x: (it.transform[4] - vx0) / W, y: 1 - (it.transform[5] - vy0) / H, w: (it.width || 0) / W, size });
    }
    texts.push(items);
  }
  const all = texts.flat().map((i) => i.str).join(" ");
  if (!/D\.\s?[SC]\.|\bcoda\b|\bfine\b|%|additional\s+lyric|\bverse\s*\d/i.test(all)) return out;
  let music = null;
  if (!(Array.isArray(pages) && pages.length) && doc.numPages !== Math.max(...layout.sheets)) {
    // (no record of the sheets' pages: the PDF's pages with staves, as PDF → Song chose them)
    const { findStaves } = await import("./omr/pdfprep.js?v=144");
    music = await musicPages(doc, findStaves, { need: Math.max(...layout.sheets) });
  }
  const pdfPages = sheetPages(layout, { pages, numPages: doc.numPages, music });
  const anchors = [], labels = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const items = texts[p - 1];
    const k = pdfPages.indexOf(p);
    const ms = k >= 0 ? layout.measures.filter((m) => m.page === k) : [];
    const phs = phrases(items);
    for (const ph of phs) {
      for (const mk of marksOf(ph)) {
        if (!ms.length) continue;
        const bar = barAt(systemAt(ms, ph.y), mk.at === "end" ? mk.x - 0.003 : mk.x + 0.003);
        if (bar) out.marks.push({ kind: mk.kind, ...(mk.name ? { name: mk.name } : {}), ...(mk.al ? { al: mk.al } : {}), ...(mk.fine ? { fine: true } : {}), bar: bar.n });
      }
      // "2. See additional lyrics" under the tune: where verse 2 starts
      const a = /^(?:(\d)\s*\.\s*)?see\s+additional\s+lyrics?/i.exec(ph.text.trim());
      if (a && ms.length) {
        // (the verse number is a phrase of its own just left of it, often)
        let n = a[1] ? Number(a[1]) : null;
        if (!n) {
          const left = phs.find((q) => q !== ph && Math.abs(q.y - ph.y) < 0.004 && q.x1 <= ph.x0 + 0.002 && ph.x0 - q.x1 < 0.03 && /^\d\s*\.$/.test(q.text.trim()));
          if (left) n = Number(left.text.trim()[0]);
        }
        const bar = barAt(systemAt(ms, ph.y, true), ph.x0 + 0.003);
        if (bar) anchors.push({ n: n || 2, bar: bar.n });
      }
      // "Verse 2:", "Additional Lyrics" — a heading outside the music, its lines under it
      const l = /^(?:(?:verse|stanza)\s*(\d)|additional\s+lyrics?)\s*:?$/i.exec(ph.text.trim());
      if (l) {
        const inMusic = ms.some((m) => ph.y > m.y0 - 0.02 && ph.y < m.y1 + 0.02);
        if (inMusic) continue;
        const rows = phs.filter((q) => q.y > ph.y + 0.004 && q.x0 < ph.x1 + 0.05 && q.x1 > ph.x0 - 0.15).sort((a, b) => a.y - b.y);
        const lines = [];
        let lastY = ph.y;
        for (const q of rows) {
          const t = q.text.replace(/\s+/g, " ").trim();
          if (FOOTER.test(t) || /^\d+$/.test(t)) break;
          if (/^(?:(?:verse|stanza|chorus|bridge)\s*\d*|additional\s+lyrics?)\s*:?$/i.test(t)) break;
          if (q.y - lastY > 0.06) break;
          if (!/\p{L}/u.test(t)) continue;
          lines.push(t);
          lastY = q.y;
        }
        if (lines.length) labels.push({ n: l[1] ? Number(l[1]) : null, label: ph.text.trim().replace(/:$/, ""), text: lines.join("\n") });
      }
    }
  }
  // dedupe marks (a mark spelled twice in one phrase)
  const seen = new Set();
  out.marks = out.marks.filter((m) => { const k = `${m.kind}|${m.name}|${m.bar}`; if (seen.has(k)) return false; seen.add(k); return true; });
  // verses: each labelled paragraph with the anchor of its number (else the only anchor)
  for (const lb of labels) {
    const n = lb.n || anchors[0]?.n || 2;
    const anchor = anchors.find((a) => a.n === n) || (anchors.length === 1 ? anchors[0] : null);
    out.verses.push({ n, label: lb.label, text: lb.text, bar: anchor ? anchor.bar : null });
  }
  return out;
}

// A song's extras, read from its stored PDF with pdf.js (null: no PDF here, or not an Audiveris
// export, or it failed). The caller keeps them with the song.
let pdfLib = null;
async function pdfjs() {
  if (!pdfLib) {
    const lib = await import("./omr/pdfjs/pdf.min.mjs");
    lib.GlobalWorkerOptions.workerSrc = new URL("./omr/pdfjs/pdf.worker.min.mjs", import.meta.url).href;
    pdfLib = lib;
  }
  return pdfLib;
}
export async function songExtras(song, getPdf) {
  if (typeof song?.xml !== "string" || !/<software>\s*Audiveris/.test(song.xml.slice(0, 4000))) return null;
  let rec = null;
  try { rec = await getPdf(song.id); } catch {}
  const src = rec?.pdf;
  if (!src) return null;
  const data = src instanceof Blob ? new Uint8Array(await src.arrayBuffer())
    : ArrayBuffer.isView(src) ? new Uint8Array(src.buffer.slice(src.byteOffset, src.byteOffset + src.byteLength))
    : new Uint8Array(src.slice(0));
  const lib = await pdfjs();
  const base = new URL("./omr/pdfjs/", import.meta.url).href;
  const task = lib.getDocument({ data, wasmUrl: base + "wasm/", standardFontDataUrl: base + "standard_fonts/", iccUrl: base + "iccs/" });
  try {
    const doc = await task.promise;
    return await readExtras(doc, song.xml, { pages: Array.isArray(song.pages) ? song.pages : null });
  } finally {
    task.destroy();
  }
}
