// Corrections (v161): bars an assistant corrected — kept beside a song, never in its stored MusicXML
// (the owner, 2026-12-05: "a corrections layer… managed by AI"; no editing UI). An assistant connected
// to the account audits a song (the PDF against the notes, bar by bar) and writes whole corrected
// `<measure>`s through control_resonate correct_bars; they live in public.score_corrections (one row a
// song: { v, items: [{ id, part, measure, xml, was, why, by, at }] }), are cached here per space
// (`resonate.corr`, a DATA_KEY) and applied wherever a page reads the song (catalog.js songXml /
// loadSong). `was` = the bar as the assistant read it: when the stored bar differs now (Reconvert, a
// quick update, another device's edit) the correction still applies but is *stale* — the Score says
// to have the assistant check it against the new version. Hidden per song on this device
// (`resonate.corr.off` = { songId: 1 }: the song as converted). Signed out / sync off: none.

// (assist.js and space.js only when the cloud is asked: the pure part runs in node — tools/corrcases.mjs)
const cloud = () => Promise.all([import("./assist.js?v=198"), import("./space.js?v=198")]).then(([a, s]) => ({ ready: a.ready, activeSpace: s.activeSpace }));

const KEY = "resonate.corr";      // { songId: { items, at } } — this space's, as the cloud last said
const OFF = "resonate.corr.off";  // { songId: 1 } — device pref: shown as converted
const read = (k) => { try { const v = JSON.parse(localStorage.getItem(k) || "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };
const write = (k, v) => { try { if (Object.keys(v).length) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k); } catch {} };

export const corrItems = (id) => (id && Array.isArray(read(KEY)[id]?.items) ? read(KEY)[id].items : []);
export const corrHidden = (id) => !!read(OFF)[id];
export function setCorrHidden(id, off) {
  const o = read(OFF);
  if (off) o[id] = 1; else delete o[id];
  write(OFF, o);
  changed([id]);
}
// One bar shown as converted on this device (v189: the Score's card — Original / Corrected): the
// items skipped, per song (`resonate.corr.skip` = { songId: [itemId] }, device only).
const SKIP = "resonate.corr.skip";
export const corrSkipped = (id) => new Set(Array.isArray(read(SKIP)[id]) ? read(SKIP)[id] : []);
export function setCorrSkip(id, itemIds, skip, { bar } = {}) {
  const o = read(SKIP), now = new Set(Array.isArray(o[id]) ? o[id] : []);
  for (const x of itemIds) { if (skip) now.add(x); else now.delete(x); }
  const keep = [...now].filter((x) => corrItems(id).some((it) => it.id === x));
  if (keep.length) o[id] = keep; else delete o[id];
  write(SKIP, o);
  changed([id], bar != null ? { bar } : null);
}
// (what a page compares to see the song's corrections changed: items, and whether they're shown)
export const corrSig = (id) => { const it = corrItems(id); return it.length ? `${corrHidden(id) ? "off" : "on"}:${[...corrSkipped(id)].join("+")}:${it.map((x) => `${x.id}@${x.at}`).join(",")}` : ""; };

// --- Applying them -----------------------------------------------------------------------------------
const PART_RE = /<part(?=[\s>])[^>]*>[\s\S]*?<\/part>/g;
const MEASURE_RE = /<measure(?=[\s>])[^>]*>[\s\S]*?<\/measure>/g;
export const norm = (s) => String(s || "").replace(/>\s+</g, "><").replace(/\s+/g, " ").trim();
const attr = (open, name) => new RegExp(`\\b${name}="([^"]*)"`).exec(open)?.[1] ?? null;

// xml with the items put in (each replaces its part's measure of that number — the first with it)
// → { xml, applied: [{ id, part, measure, stale, why }], missing: [...] }. stale: the bar in xml isn't
// the one the assistant corrected (was). Pure (no storage): tools/corrcases.mjs.
export function applyItems(xml, items) {
  const out = { xml, applied: [], missing: [] };
  if (typeof xml !== "string" || !items?.length) return out;
  const want = new Map(); // part → measure → item (the latest wins)
  for (const it of items) {
    if (!it || typeof it.xml !== "string" || !/^\s*<measure[\s>]/.test(it.xml)) continue;
    const p = String(it.part || ""), m = String(it.measure ?? "");
    if (!want.has(p)) want.set(p, new Map());
    want.get(p).set(m, it);
  }
  const done = new Set();
  let first = true;
  out.xml = xml.replace(PART_RE, (part) => {
    const id = attr(/^<part[^>]*>/.exec(part)[0], "id") || "";
    // (an item with no part: the first part's — a single-part song)
    const mine = new Map([...(first ? want.get("") || [] : []), ...(want.get(id) || [])]);
    first = false;
    if (!mine.size) return part;
    const seen = new Set();
    return part.replace(MEASURE_RE, (ms) => {
      const n = attr(/^<measure[^>]*>/.exec(ms)[0], "number") ?? "";
      const it = mine.get(n);
      if (!it || seen.has(n)) return ms;
      seen.add(n);
      done.add(it);
      out.applied.push({ id: it.id, part: id, measure: n, stale: it.was != null && norm(it.was) !== norm(ms), why: it.why || "" });
      return it.xml.trim();
    });
  });
  for (const it of items) if (it && !done.has(it) && typeof it.xml === "string") out.missing.push({ id: it.id, part: it.part, measure: it.measure });
  // (a corrected bar that doesn't parse would break the whole song: then the song as converted)
  if (out.applied.length && typeof DOMParser === "function") {
    const doc = new DOMParser().parseFromString(out.xml, "application/xml");
    if (doc.getElementsByTagName("parsererror").length) { console.warn("corrections: not well-formed — shown as converted"); return { xml, applied: [], missing: out.missing, broken: true }; }
  }
  return out;
}

const last = new Map(); // songId → the last applyCorr's report (for the Score's marks and menu)
// The song's MusicXML with its corrections, unless hidden (raw: always as stored).
export function applyCorr(id, xml, { raw = false } = {}) {
  const items = corrItems(id);
  if (!items.length || typeof xml !== "string") { last.delete(id); return xml; }
  const r = applyItems(xml, items);
  const skip = corrSkipped(id), byId = new Map(items.map((it) => [it.id, it]));
  // (each applied bar with what the card shows: why, by whom, when, and whether it's shown as converted)
  const applied = r.applied.map((a) => ({ ...a, by: byId.get(a.id)?.by || "", at: byId.get(a.id)?.at || "", skipped: skip.has(a.id) }));
  last.set(id, { ...r, applied, xml: undefined, hidden: corrHidden(id), n: items.length });
  if (raw || corrHidden(id)) return xml;
  return skip.size ? applyItems(xml, items.filter((it) => !skip.has(it.id))).xml : r.xml;
}
// → { n, hidden, applied, missing, stale } for the song as last loaded, or null with none
export function corrReport(id) {
  const r = last.get(id);
  if (!r || !corrItems(id).length) return null;
  return { n: r.n, hidden: corrHidden(id), applied: r.applied, missing: r.missing, stale: r.applied.filter((a) => a.stale).length, broken: !!r.broken };
}

// --- From the cloud ----------------------------------------------------------------------------------
function changed(ids, more = null) {
  if (ids.length) window.dispatchEvent(new CustomEvent("resonate:corrections", { detail: { songs: new Set(ids), ...more } }));
}
let busy = null;
export function refreshCorr() {
  busy ||= (async () => {
    const { ready, activeSpace } = await cloud();
    const c = await ready();
    if (!c) return;
    const space = activeSpace();
    const { data, error } = await c.sb.from("score_corrections").select("song,data,updated_at");
    if (error || activeSpace() !== space) return;
    const before = read(KEY), now = {};
    for (const r of data || []) {
      const items = Array.isArray(r.data?.items) ? r.data.items : [];
      if (items.length) now[r.song] = { items, at: r.updated_at };
    }
    const ids = [...new Set([...Object.keys(before), ...Object.keys(now)])].filter((id) => (before[id]?.at || "") !== (now[id]?.at || ""));
    if (!ids.length) return;
    write(KEY, now);
    changed(ids);
  })().catch((err) => console.warn("corrections:", err)).finally(() => { busy = null; });
  return busy;
}
// Undo corrections (the Score's card): the items taken out of the song's row in the cloud (the row
// deleted when none is left), then read again — every device shows the bars as converted. → true | the
// reason it couldn't.
export async function undoCorr(songId, itemIds) {
  try {
    const { ready } = await cloud();
    const c = await ready();
    if (!c) return "Sign in with sync on to undo a correction.";
    const { data, error } = await c.sb.from("score_corrections").select("data").eq("song", songId).maybeSingle();
    if (error) return error.message || "Couldn't reach the cloud.";
    const items = Array.isArray(data?.data?.items) ? data.data.items : [];
    const left = items.filter((it) => !itemIds.includes(it.id));
    const r = left.length
      ? await c.sb.from("score_corrections").update({ data: { ...data.data, items: left } }).eq("song", songId)
      : await c.sb.from("score_corrections").delete().eq("song", songId);
    if (r.error) return r.error.message || "Couldn't undo it.";
    await refreshCorr();
    return true;
  } catch (err) { return err?.message || "Couldn't undo it."; }
}
// The song is gone (forget.js): its corrections go too (best effort).
export async function dropCorr(id) {
  try { const { ready } = await cloud(); const c = await ready(); if (c) await c.sb.from("score_corrections").delete().eq("song", id); } catch {}
}
let started = false;
export function startCorr() {
  if (started) return;
  started = true;
  refreshCorr();
  setInterval(() => { if (!document.hidden) refreshCorr(); }, 120000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshCorr(); });
  addEventListener("resonate:corrections-ping", () => refreshCorr()); // (assist.js: the Realtime event)
}

// --- Download: both versions ------------------------------------------------------------------------
// How many bars the corrected song differs in (bars, not items: a correction equal to the bar is none).
export function barsDiffering(id, xml) {
  const r = applyItems(xml, corrItems(id));
  return r.applied.length ? new Set(r.applied.map((a) => a.measure)).size : 0;
}
// A small chooser → "fixed" | "raw" | null (dismissed).
export function chooseVersion(bars) {
  return new Promise((done) => {
    const bg = document.createElement("div");
    bg.className = "corr-choose";
    bg.style.cssText = "position:fixed;inset:0;z-index:90;background:rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;padding:16px";
    const box = document.createElement("div");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Download");
    box.style.cssText = "background:#fff;color:#222;border-radius:12px;padding:16px;max-width:320px;width:100%;font:15px system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.25)";
    box.innerHTML = `<div style="margin-bottom:12px">Corrections: ${bars} bar${bars === 1 ? "" : "s"} differ${bars === 1 ? "s" : ""}</div>`;
    const btn = (label, v, main) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.style.cssText = `display:block;width:100%;min-height:44px;margin-top:8px;border-radius:8px;font:inherit;cursor:pointer;border:1px solid #5e2fb8;${main ? "background:#5e2fb8;color:#fff" : "background:#fff;color:#5e2fb8"}`;
      b.onclick = (e) => { e.stopPropagation(); bg.remove(); done(v); };
      box.append(b);
    };
    btn("With corrections", "fixed", true);
    btn("As converted", "raw", false);
    bg.onclick = (e) => { if (e.target === bg) { bg.remove(); done(null); } };
    bg.append(box);
    document.body.append(bg);
    box.querySelector("button").focus();
  });
}
