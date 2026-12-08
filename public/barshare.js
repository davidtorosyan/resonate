// The original PDF, cut into its systems, for assistants (v188; the owner, 2026-12-07: "an AI could
// offline inspect it … even if I don't have the app open"). An assistant auditing a song compares the
// print with the notes bar by bar; it can read the notes from the cloud (get_score_xml) but the PDF
// only as a file most assistants can't look at. So a device that holds a converted song's PDF cuts it
// into its systems — where each bar sits on the page is known from the song's own layout (pdfmap.js,
// the map Play's 📄 uses) — and puts each system up as a JPEG labelled with its bar numbers in
// public.score_bars, one row a PDF page (read_resonate bars hands them out).
//
// Only for a signed-in, approved account with sync on and an assistant connected (assist.js ready /
// hasAssistant), only songs converted from a PDF, one song at a time while the page is shown. A row
// carries `sha` = the stored MusicXML it was mapped from (sync's sha256 of it): a Reconvert or a quick
// update makes it stale, and the next pass cuts the song again. Nothing in the song changes.
import * as lib from "./library.js?v=198";
import { ready, hasAssistant } from "./assist.js?v=198";
import { readLayout, sheetPages, focusRects, musicPages } from "./pdfmap.js?v=198";

export const BARS_V = 1;
const PDFJS = new URL("./omr/pdfjs/", import.meta.url).href;
const DPI = 150, MAX_W = 1600, QUALITY = 0.72;
const SPLIT = 0.7;
const ABOVE = 4, BELOW = 9; // interlines kept above a system (chord names, tempo) and below it (its lyrics, stacked verses) — trimmed by SPLIT

async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const b64 = async (blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// A song's systems on its PDF: [{ page (PDF, 1-based), measures: [number], rect: { x0, y0, x1, y1 } }]
// — rects as fractions of the page, padded, and clamped to halfway to the systems above and below.
export async function systemsOf(xml, doc, songId) {
  const layout = readLayout(xml);
  if (!layout) return null;
  let rec = null;
  try { rec = await lib.getPages(songId); } catch {}
  const n = doc.numPages, last = Math.max(...layout.sheets);
  let music = null;
  if (!(Array.isArray(rec) && rec.length) && n !== last) {
    const { findStaves } = await import("./omr/pdfprep.js?v=198");
    music = await musicPages(doc, findStaves, { need: last });
  }
  const pdfPages = sheetPages(layout, { pages: Array.isArray(rec) && rec.length ? rec : null, numPages: n, music });
  const groups = new Map();
  layout.measures.forEach((m, j) => {
    const key = `${m.page}|${m.sys}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(j);
  });
  const out = [];
  for (const idx of groups.values()) {
    const bare = focusRects(layout, idx, pdfPages, 0)[0];
    if (!bare) continue;
    const sz = layout.pages?.[layout.measures[idx[0]].page] || { w: layout.sheetW, h: layout.sheetH };
    const il = 10 / sz.h; // an interline, as a fraction of the page's height
    const rect = { ...bare, y0: Math.max(0, bare.y0 - ABOVE * il), y1: Math.min(1, bare.y1 + BELOW * il) };
    out.push({ page: bare.page, measures: idx.map((j) => layout.measures[j].n), rect, bare });
  }
  // (no system's picture reaches into the next one: the gap between two is split 70 / 30 — a line's
// lyrics hang below it, the next line's chord names and marks sit just above that one)
  const byPage = new Map();
  for (const s of out) { if (!byPage.has(s.page)) byPage.set(s.page, []); byPage.get(s.page).push(s); }
  for (const list of byPage.values()) {
    list.sort((a, b) => a.bare.y0 - b.bare.y0);
    list.forEach((s, i) => {
      if (i > 0) s.rect.y0 = Math.max(s.rect.y0, list[i - 1].bare.y1 + SPLIT * (s.bare.y0 - list[i - 1].bare.y1));
      if (i < list.length - 1) s.rect.y1 = Math.min(s.rect.y1, s.bare.y1 + SPLIT * (list[i + 1].bare.y0 - s.bare.y1));
      s.rect.x0 = Math.max(0, s.rect.x0 - 0.02); s.rect.x1 = Math.min(1, s.rect.x1 + 0.02);
    });
  }
  return out.map(({ bare, ...s }) => s);
}

// Each PDF page drawn once, its systems cut out as JPEG (base64). → [{ page, measures, systems: [{ measures, img, w, h }] }]
export async function cutSystems(doc, systems) {
  const pages = [...new Set(systems.map((s) => s.page))].sort((a, b) => a - b);
  const out = [];
  for (const p of pages) {
    const pg = await doc.getPage(p);
    const v1 = pg.getViewport({ scale: 1 });
    const scale = Math.min(DPI / 72, MAX_W / v1.width);
    const vp = pg.getViewport({ scale });
    const page = document.createElement("canvas");
    page.width = Math.round(vp.width); page.height = Math.round(vp.height);
    const crop = document.createElement("canvas");
    try {
      const ctx = page.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, page.width, page.height);
      await pg.render({ canvasContext: ctx, viewport: vp }).promise;
      const row = { page: p, measures: [], systems: [] };
      for (const s of systems.filter((x) => x.page === p)) {
        const x = Math.round(s.rect.x0 * page.width), y = Math.round(s.rect.y0 * page.height);
        const w = Math.max(1, Math.round((s.rect.x1 - s.rect.x0) * page.width)), h = Math.max(1, Math.round((s.rect.y1 - s.rect.y0) * page.height));
        crop.width = w; crop.height = h;
        const c = crop.getContext("2d");
        c.fillStyle = "#fff";
        c.fillRect(0, 0, w, h);
        c.drawImage(page, x, y, w, h, 0, 0, w, h);
        const blob = await new Promise((res) => crop.toBlob(res, "image/jpeg", QUALITY));
        if (!blob) continue;
        row.systems.push({ measures: s.measures, img: await b64(blob), w, h });
        row.measures.push(...s.measures);
      }
      out.push(row);
    } finally {
      page.width = page.height = 0;
      crop.width = crop.height = 0;
      pg.cleanup?.();
    }
    await pause(30); // (the page's other work in between)
  }
  return out;
}

async function openPdf(id) {
  const rec = await lib.getPdf(id);
  if (!rec?.pdf) return null;
  const src = rec.pdf;
  const data = src instanceof Blob ? new Uint8Array(await src.arrayBuffer())
    : ArrayBuffer.isView(src) ? new Uint8Array(src.buffer.slice(src.byteOffset, src.byteOffset + src.byteLength))
    : new Uint8Array(src.slice(0));
  const pdfjs = await import("./omr/pdfjs/pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc ||= PDFJS + "pdf.worker.min.mjs";
  return pdfjs.getDocument({ data, wasmUrl: PDFJS + "wasm/", standardFontDataUrl: PDFJS + "standard_fonts/", iccUrl: PDFJS + "iccs/" }).promise;
}

// One song cut and put up. → "done" | "skip" (no layout / PDF) | "gone"
const state = { running: false, last: null, log: [] };
export async function shareSong(c, id) {
  const song = await lib.getSong(id);
  if (!song?.xml) return "skip";
  const sha = await sha256(song.xml);
  const doc = await openPdf(id);
  if (!doc) return "skip";
  const t0 = performance.now();
  try {
    const systems = await systemsOf(song.xml, doc, id);
    if (!systems?.length) return "skip";
    const rows = await cutSystems(doc, systems);
    const at = new Date().toISOString();
    for (const r of rows) {
      const { error } = await c.sb.from("score_bars").upsert({ song: id, page: r.page, sha, measures: r.measures, data: { v: BARS_V, systems: r.systems }, updated_at: at }, { onConflict: "user_id,song,page" });
      if (error) throw new Error(error.message || String(error));
    }
    const keep = rows.map((r) => r.page);
    await c.sb.from("score_bars").delete().eq("song", id).not("page", "in", `(${keep.join(",")})`);
    state.log.push({ id, pages: rows.length, systems: rows.reduce((a, r) => a + r.systems.length, 0), ms: Math.round(performance.now() - t0) });
    return "done";
  } finally {
    doc.destroy?.();
  }
}

// A pass: every converted song whose rows are missing or stale, one at a time.
const shas = new Map(); // "id|rev" → sha (a song's text read once a revision)
const tried = new Map(); // id → sha this page already failed on (not again until it changes)
export async function shareBars() {
  if (state.running || document.hidden) return state;
  state.running = true;
  try {
    const c = await ready();
    if (!c || !(await hasAssistant())) return state;
    const { data: have, error } = await c.sb.from("score_bars").select("song,sha");
    if (error) return state;
    const up = new Map();
    for (const r of have || []) up.set(r.song, r.sha);
    const list = (await lib.listSongs()).filter((s) => s.k === "conv" && !s.sh);
    for (const s of list) {
      if (document.hidden) break;
      const ck = `${s.id}|${s.rev ?? ""}`;
      let sha = shas.get(ck);
      if (sha === undefined) {
        const song = await lib.getSong(s.id);
        sha = song?.xml ? await sha256(song.xml) : null;
        shas.set(ck, sha);
      }
      if (!sha) continue;
      if (up.get(s.id) === sha || tried.get(s.id) === sha) continue;
      try {
        const r = await shareSong(c, s.id);
        if (r !== "done") tried.set(s.id, sha);
      } catch (err) {
        tried.set(s.id, sha);
        console.warn("bars:", s.id, err?.message || err);
      }
      await pause(1500);
    }
    state.last = Date.now();
    return state;
  } catch (err) {
    console.warn("bars:", err?.message || err);
    return state;
  } finally {
    state.running = false;
  }
}

// The song is gone (forget.js): its rows go too, and an assistant's progress on it. Best effort.
export async function dropBars(id) {
  try {
    const c = await ready();
    if (!c) return;
    await c.sb.from("score_bars").delete().eq("song", id);
    await c.sb.from("score_audit").delete().eq("song", id);
  } catch {}
}

let started = false, soon = 0;
export function startBars() {
  if (started || typeof document === "undefined") return;
  started = true;
  const later = (ms) => { clearTimeout(soon); soon = setTimeout(() => shareBars(), ms); };
  later(20000);
  setInterval(() => { if (!document.hidden) shareBars(); }, 10 * 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - (state.last || 0) > 10 * 60000) later(5000); });
  addEventListener("resonate:data", () => later(30000)); // (a song converted, replaced, added)
  addEventListener("resonate:remote", () => later(30000));
  window.resonateBars = { state, run: shareBars, song: async (id) => shareSong(await ready(), id) };
}
