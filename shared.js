// Sharing (v198). Two things, both through the cloud (supabase/migrations/20261208020000_sharing.sql):
//
// Share links — a song of mine opened by anyone with the link, signed in or not. A link is live: the
// viewer gets the song as it is in my account now (its MusicXML with my corrections, its PDF), read
// again each time it's opened or the page comes back; turned off (or ended), the viewer's copy goes
// the next time. The viewer's copy is kept on their device as a song marked shared (library.js index
// `sh`: never synced, never converted, never shared on), listed under "Shared with you" with when the
// link ends; Copy to my songs makes it theirs (a plain song: two versions from then on).
//
// Shared conversions — everyone holding the same PDF (by its sha256) sees the best conversion anyone
// approved has made of it: a newer engine's, or the same notes with more corrections (the AI's fixes).
// Each signed-in device offers its own conversions (the server keeps the best) and notes, per song,
// what's on offer: Songs shows it on the row's ⋯ — "Use newer conversion" / "Take N fixes" — never
// applied by itself.
import { listSongs, getSong, putSong, replaceSong, getPdf, putPdf, addSong, addPdfSong, isMusicXml } from "./library.js?v=202";
import { ready } from "./assist.js?v=202";
import { supabase, savedUser } from "./auth.js?v=202";
import { activeSpace } from "./space.js?v=202";
import { minorOf } from "./omr/engine.js?v=202";

const BUCKET = "songs";
const SHA_KEY = "resonate.pdfsha";   // device: { songId: { rev, sha (the PDF's), x (the MusicXML's) } }
const OFFER_KEY = "resonate.offers"; // device: { space, at, list: { songId: { kind conv|fixes, n, m, fixes } } }
const readJ = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || "null") ?? d; } catch { return d; } };
const writeJ = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const fire = (name, detail) => { try { dispatchEvent(new CustomEvent(name, { detail })); } catch {} };

async function sha256(data) {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data instanceof ArrayBuffer ? new Uint8Array(data) : data;
  const h = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const pdfBytes = async (rec) => {
  const p = rec?.pdf;
  if (!p) return null;
  return p instanceof Blob ? new Uint8Array(await p.arrayBuffer()) : ArrayBuffer.isView(p) ? new Uint8Array(p.buffer, p.byteOffset, p.byteLength) : new Uint8Array(p);
};
// A song's PDF sha and MusicXML sha, read once a revision (cached on the device).
async function shasOf(entry) {
  const all = readJ(SHA_KEY, {}), rev = entry.rev || String(entry.added);
  if (all[entry.id]?.rev === rev && all[entry.id].sha) return all[entry.id];
  const [song, rec] = await Promise.all([getSong(entry.id), getPdf(entry.id)]);
  const pb = await pdfBytes(rec);
  if (!song || !pb || !isMusicXml(song.xml)) return null;
  const v = { rev, sha: await sha256(pb), x: await sha256(song.xml) };
  const now = readJ(SHA_KEY, {});
  now[entry.id] = v;
  writeJ(SHA_KEY, now);
  return v;
}
const engOf = (s) => ({ n: s.eng || 0, m: minorOf(s.eng || 0, s.engm) });
const newer = (a, b) => a.n > b.n || (a.n === b.n && a.m > b.m);

// --- Shared conversions --------------------------------------------------------------------------------
export function offers() {
  const o = readJ(OFFER_KEY, null);
  return o && o.space === activeSpace() ? o.list || {} : {};
}
let passing = null, lastPass = 0, passAgain = false;
// (asked for while one runs: one more after it — the songs it read may be older than the ask)
export function conversionPass() {
  if (passing) { passAgain = true; return passing.then(() => (passAgain ? (passAgain = false, conversionPass()) : undefined)); }
  passing = (async () => {
    const c = await ready();
    if (!c) return;
    const space = activeSpace();
    const { corrItems } = await import("./corrections.js?v=202");
    const list = {};
    for (const s of (await listSongs()).filter((x) => x.k === "conv" && !x.sh)) {
      if (activeSpace() !== space) return;
      try {
        const h = await shasOf(s);
        if (!h) continue;
        const mine = engOf(s), corr = corrItems(s.id);
        const { data: off, error } = await c.sb.rpc("conversion_offer", { p_pdf_sha: h.sha });
        if (error) { console.info("shared:", error.message); continue; }
        const theirs = off ? { n: off.n || 0, m: off.m || 0 } : null;
        // Mine is the better one (none there, a newer engine, the same notes with more fixes): offered.
        const better = !off || newer(mine, theirs) || (off.xml_sha === h.x && corr.length > off.corr_n);
        if (better) {
          const song = await getSong(s.id);
          if (song?.xml) await c.sb.rpc("conversion_share", { p_pdf_sha: h.sha, p_xml: song.xml, p_n: mine.n, p_m: mine.m, p_corr: corr, p_title: s.title });
          continue;
        }
        if (off.xml_sha !== h.x && newer(theirs, mine)) list[s.id] = { kind: "conv", n: theirs.n, m: theirs.m, fixes: off.corr_n || 0 };
        else if (off.xml_sha === h.x && off.corr_n > corr.length) list[s.id] = { kind: "fixes", fixes: off.corr_n - corr.length };
      } catch (err) { console.info("shared:", s.id, err?.message || err); }
    }
    if (activeSpace() !== space) return;
    const before = JSON.stringify(offers());
    writeJ(OFFER_KEY, { space, at: Date.now(), list });
    if (JSON.stringify(list) !== before) fire("resonate:offers", { list });
  })().catch((err) => console.info("shared:", err?.message || err)).finally(() => { passing = null; lastPass = Date.now(); });
  return passing;
}
// Take what's offered for a song: the conversion (its MusicXML under the same id, the engine it was
// made with) and its corrections — the cloud's corrections row for the song replaced by them, every
// device of mine then shows them. → true | the reason it couldn't.
export async function takeOffer(id) {
  try {
    const c = await ready();
    if (!c) return "Sign in with sync on to take it.";
    const s = (await listSongs()).find((x) => x.id === id);
    const h = s && (await shasOf(s));
    if (!h) return "Its PDF isn't on this device.";
    const { data: got, error } = await c.sb.rpc("conversion_get", { p_pdf_sha: h.sha });
    if (error || !got?.xml) return error?.message || "Nothing to take any more.";
    if (got.xml_sha !== h.x) {
      const old = await getSong(id);
      const done = await replaceSong(id, got.xml, {
        engine: { n: got.n || 0, m: got.m || 0, id: "shared", at: Date.now() },
        ...(Array.isArray(old?.pages) ? { pages: old.pages } : {}), // (the same PDF: the same pages)
      });
      if (!done) return "The song is gone.";
      fire("resonate:remote", { replaced: new Set([id]) });
    }
    const corr = Array.isArray(got.corr) ? got.corr : [];
    const r = corr.length
      ? await c.sb.from("score_corrections").upsert({ user_id: c.uid, song: id, data: { v: 1, items: corr } })
      : got.xml_sha !== h.x ? await c.sb.from("score_corrections").delete().eq("song", id) : { error: null };
    if (r.error) console.warn("shared: corrections", r.error);
    (await import("./corrections.js?v=202")).refreshCorr();
    const o = readJ(OFFER_KEY, null);
    if (o?.list) { delete o.list[id]; writeJ(OFFER_KEY, o); fire("resonate:offers", { list: o.list }); }
    return true;
  } catch (err) { return err?.message || "Couldn't take it."; }
}

// --- Share links (the owner) -----------------------------------------------------------------------------
const token = () => {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
export const linkUrl = (t) => `${location.origin}${location.pathname.replace(/[^/]*$/, "")}?s=${t}`;
// This browser's viewer id: a person counted once per link however often they open it (device-only).
function viewer() {
  try {
    let v = localStorage.getItem("resonate.viewer");
    if (!/^[A-Za-z0-9_-]{8,40}$/.test(v || "")) { v = token(); localStorage.setItem("resonate.viewer", v); }
    return v;
  } catch { return null; }
}
// The song's links, newest first: [{ token, created_at, expires_at, opens (people), url }]. null: not signed in / synced.
export async function listLinks(id) {
  const c = await ready();
  if (!c) return null;
  const { data, error } = await c.sb.from("share_links").select("token,created_at,expires_at,disabled,opens").eq("song", id).order("created_at", { ascending: false });
  if (error) throw error;
  const now = Date.now();
  return (data || []).filter((l) => !l.disabled && (!l.expires_at || Date.parse(l.expires_at) > now)).map((l) => ({ ...l, url: linkUrl(l.token) }));
}
// hours: 24, 168, or 0 (no end). Only a song in the cloud can be shared (the viewer reads its files there).
export async function createLink(id, title, hours) {
  const c = await ready();
  if (!c) throw new Error("Sign in with sync on to share.");
  const { data: row } = await c.sb.from("sync_items").select("id").eq("kind", "song").eq("id", id).eq("deleted", false).maybeSingle();
  if (!row) throw new Error("Not in the cloud yet — try again after it syncs.");
  const t = token();
  const { error } = await c.sb.from("share_links").insert({ token: t, song: id, title: String(title || "").slice(0, 300), expires_at: hours ? new Date(Date.now() + hours * 3600e3).toISOString() : null });
  if (error) throw error;
  return linkUrl(t);
}
// Turned off: the row goes; whoever opens it next is told it's off, and their copy goes.
export async function removeLink(t) {
  const c = await ready();
  if (!c) throw new Error("Sign in to turn it off.");
  const { error } = await c.sb.from("share_links").delete().eq("token", t);
  if (error) throw error;
}

// --- Share links (the viewer) ------------------------------------------------------------------------------
const localId = async (t) => `v${(await sha256(`share:${t}`)).slice(0, 12)}`;
async function gunzip(buf) {
  const ds = new DecompressionStream("gzip");
  return new Response(new Blob([buf]).stream().pipeThrough(ds)).text();
}
// Open a link: → { id } (the song to open — the shared copy, or my own when it's my link) | { error }.
export async function openShared(t) {
  try {
    if (!/^[A-Za-z0-9_-]{16,40}$/.test(t || "")) return { error: "That link isn't right." };
    const sb = await supabase();
    const { data: r, error } = await sb.rpc("share_open", { p_token: t, p_viewer: viewer() });
    const id = await localId(t);
    if (error) return { error: navigator.onLine === false ? "No connection." : "Couldn't open the link." };
    if (!r) {
      await dropShared(id);
      return { error: "This link has ended or was turned off." };
    }
    if (r.mine && savedUser() && (await getSong(r.song))) return { id: r.song };
    await storeShared(sb, t, id, r);
    return { id };
  } catch (err) {
    console.warn("share link", err);
    return { error: "Couldn't open the link." };
  }
}
async function storeShared(sb, t, id, r) {
  const items = Array.isArray(r.corrections) ? r.corrections : [];
  const sig = `${r.sha || ""}|${items.length}|${items.map((x) => x.id + (x.at || "")).join(",")}`;
  const have = await getSong(id);
  const shared = { token: t, exp: r.expires_at ? Date.parse(r.expires_at) : 0, sig, from: r.song, at: Date.now() };
  if (have?.shared?.sig === sig) {
    if (have.shared.exp !== shared.exp) await putSong({ ...have, shared: { ...have.shared, exp: shared.exp } });
    return;
  }
  let xml = null;
  if (r.xml) {
    const f = await sb.storage.from(BUCKET).download(r.xml);
    if (f.error) throw f.error;
    xml = await gunzip(await f.data.arrayBuffer());
    if (!isMusicXml(xml)) xml = null;
    else if (items.length) {
      const { applyItems } = await import("./corrections.js?v=202");
      xml = applyItems(xml, items).xml || xml;
    }
  }
  if (r.pdf && !(await getPdf(id))?.pdf) {
    const f = await sb.storage.from(BUCKET).download(r.pdf);
    if (!f.error) await putPdf(id, await f.data.arrayBuffer(), String(r.pdf_name || ""), { quiet: true });
  }
  if (!xml && !(await getPdf(id))?.pdf) throw new Error("nothing to show");
  const eng = r.engine && typeof r.engine === "object" ? { n: r.engine.n || 0, m: r.engine.m || 0, id: "shared", at: Date.now() } : null;
  const song = {
    id, title: String(r.title || "Song").slice(0, 300), xml, added: have?.added || Date.now(),
    ...(xml ? { source: r.source === "pdf" ? "pdf" : r.source || "shared" } : { source: "pdf" }),
    ...(eng && xml ? { engine: eng } : {}), shared, ...(have ? { rev: `r${Date.now().toString(36)}` } : {}),
  };
  await putSong(song);
  if (have) fire("resonate:remote", { replaced: new Set([id]) });
}
async function dropShared(id) {
  if (!(await getSong(id))?.shared) return false;
  const { forgetSong } = await import("./forget.js?v=202");
  await forgetSong(id);
  return true;
}
// Every shared copy on this device read again (opened, the page back): the owner's changes come, an
// ended link's copy goes. → [titles gone].
let refreshing = null, lastRefresh = 0;
export function refreshShared() {
  refreshing ||= (async () => {
    const gone = [];
    const list = (await listSongs()).filter((s) => s.sh);
    if (!list.length) return gone;
    const sb = await supabase();
    for (const s of list) {
      const song = await getSong(s.id);
      const t = song?.shared?.token;
      if (!t) continue;
      const { data: r, error } = await sb.rpc("share_open", { p_token: t, p_viewer: viewer() });
      if (error) continue; // (offline: kept as it is)
      if (!r) { if (await dropShared(s.id)) gone.push(s.title); continue; }
      try { await storeShared(sb, t, s.id, r); } catch (err) { console.info("shared:", err?.message || err); }
    }
    if (gone.length) fire("resonate:shared-gone", { titles: gone });
    return gone;
  })().catch((err) => { console.info("shared:", err?.message || err); return []; }).finally(() => { refreshing = null; lastRefresh = Date.now(); });
  return refreshing;
}
// The shared copy made mine: a plain song (its PDF too), the shared one left as it is.
export async function copyShared(id) {
  const song = await getSong(id);
  if (!song?.shared) throw new Error("Not a shared song.");
  const rec = await getPdf(id);
  if (!song.xml) {
    if (!rec?.pdf) throw new Error("Nothing to copy.");
    return addPdfSong(rec.pdf, { name: rec.name || "", title: song.title });
  }
  return addSong(song.title, song.xml, {
    source: song.source || "file", ...(rec?.pdf ? { pdf: rec.pdf, pdfName: rec.name } : {}),
    ...(song.engine ? { engine: { ...song.engine, id: "shared" } } : {}),
  });
}

// --- Started from the shell (boot.js) ----------------------------------------------------------------------
let started = false;
export function startShared() {
  if (started) return;
  started = true;
  setTimeout(() => { conversionPass(); refreshShared(); }, 15000);
  setInterval(() => { if (!document.hidden) conversionPass(); }, 600000);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    if (Date.now() - lastRefresh > 60000) refreshShared();
    if (Date.now() - lastPass > 600000) conversionPass();
  });
  let soon = null; // (a song converted or corrected: offered again)
  const later = () => { clearTimeout(soon); soon = setTimeout(conversionPass, 30000); };
  addEventListener("resonate:corrections", later);
  addEventListener("resonate:remote", (e) => { if (e.detail?.replaced || e.detail?.songs) later(); });
}
