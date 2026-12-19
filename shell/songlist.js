// Songs (bottom right): My songs and the samples, + Add (PDF, MusicXML, a link), and home's
// Next-up card (the song open last). Choosing a song makes it the open song the way Sing does
// (resonate.sing.song) and opens it in place (songview.js, set by boot.js): with Sing, or — a PDF
// not converted yet — with the Score on its PDF.
// v90 (docs/LIBRARY.md §4): a PDF added is a song at once (its PDF only: no 5-minute wait); each
// row's ⋯ converts it (or reads it again with the newest engine) and deletes it; the header converts
// them all. The conversions run one after another in the tray (tray.js: its queue), each row says
// what its song is and where it is: "PDF only · 2d", "PDF · 2d" (converted), "queued", "converting
// 3/7" — and, only when a newer engine would read it again, a quiet "v9 → v10" beside that.
import { listSongs, addSong, addPdfSong, listPdfIds } from "../library.js?v=231";
import { SAMPLES, songInfo } from "../catalog.js?v=231";
import { readScoreFile, parseMusicXml } from "../musicxml.js?v=231";
import { spaceChanged } from "../nav.js?v=231";
import { forgetSong } from "../forget.js?v=231";
import { titleFromFileName } from "../omr/importer.js?v=231";
import { staleness, engineLabel, ENGINE_LABEL } from "../omr/engine.js?v=231";
import { ic, fic, esc, openOverlay, closeOverlay, overlayOpen } from "./chrome.js?v=231";
import { offers, takeOffer, listLinks, createLink, removeLink, copyShared } from "../shared.js?v=231";
import { savedUser } from "../auth.js?v=231";
import { folderList, addFolder, renameFolder, removeFolder, moveFolder, fileSongs, cleanName } from "./folders.js?v=231";
// (the sync's record of what reached the cloud — read once the sheet draws; the sync is running by then)
let syncMod = null;
const syncState = async (songs) => { try { syncMod ||= import("../sync.js?v=231"); return (await syncMod).songSyncState(songs); } catch { return null; } };

const SONG_KEY = "resonate.sing.song";
const $ = (id) => document.getElementById(id);
const openSongId = () => { try { return localStorage.getItem(SONG_KEY); } catch { return null; } };
// (DATA_KEYS: not written after another tab switched whose data this device shows — as sing.js store)
export function setOpenSong(id, { newSong = false } = {}) {
  if (spaceChanged()) return;
  try {
    localStorage.setItem(SONG_KEY, id);
    if (newSong) localStorage.removeItem("resonate.sing.verse"); // (as Sing's import)
  } catch {}
}
// When each song was last opened on this device (v215: the lists go most recent first; device-only,
// the 200 newest kept) — never opened: when it was added.
const SEEN_KEY = "resonate.songs.seen";
const seenMap = () => { try { return JSON.parse(localStorage.getItem(SEEN_KEY) || "{}") || {}; } catch { return {}; } };
export function markSeen(id) {
  if (!id) return;
  try {
    const m = seenMap();
    m[id] = Date.now();
    const keep = Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 200);
    localStorage.setItem(SEEN_KEY, JSON.stringify(Object.fromEntries(keep)));
  } catch {}
}
const byRecent = (list, seen, at = (s) => s.added || 0) => list.slice().sort((a, b) => (seen[b.id] || at(b)) - (seen[a.id] || at(a)));
let opener = null; // (boot.js: the song in place — Sing, the Score; opts { sing, score }: shown for it — set before any UI exists)
export const setOpener = (fn) => { opener = fn; };
export function openSong(id, opts = {}) {
  setOpenSong(id);
  opener?.(id, opts);
}

const age = (t) => {
  const d = (Date.now() - t) / 864e5;
  return d < 1 ? "new" : d < 7 ? `${Math.floor(d)}d` : d < 60 ? `${Math.floor(d / 7)}w` : `${Math.floor(d / 30)}mo`;
};
// A song's title without reading it: the library's index, or a sample's.
export async function titleOf(id) {
  if (SAMPLES[id]) return SAMPLES[id].title;
  try { return (await listSongs()).find((s) => s.id === id)?.title || null; } catch { return null; }
}
// The engine that read a converted song — shown only when it's older than this release's (Reconvert
// would read it again, fully or only its clean-ups — omr/engine.js staleness): "v19.0 → v20.1"
// (index eng 0: before v90, unrecorded — "≤v9").
const isOld = (s) => !!staleness(s);
const isPdfFile = (f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf";
const MORE = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5.5" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.7" fill="currentColor" stroke="none"/></svg>';
const PEN = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>';
const AGAIN = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4v4.5H15"/></svg>';
const BIN = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5"/></svg>';
const FOLDER = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/></svg>';
const PLUS = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
const NOCLOUD = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 18h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9.2 4.5 4.5 0 0 0 7 18z"/><path d="M4 4l16 16"/></svg>';
const LINK = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>';
const RC = 2 * Math.PI * 18;
const ring = (f) => `<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="2.5"/><circle class="arc" cx="20" cy="20" r="18" fill="none" stroke="#ffe6a0" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="${(RC * Math.max(0.02, f || 0)).toFixed(1)} ${RC.toFixed(1)}" transform="rotate(-90 20 20)"/></svg>`;

// tray: tray.js's mount (the queue); view(): songview.js's (the song open, closeSong); onDeleted(id):
// a song deleted (boot.js: Next-up again).
export function mountSongs({ tray, view = () => null, onDeleted = () => {} }) {
  const sheet = $("songs"), body = $("songs-body"), addBtn = $("add-btn"), addMenu = $("add-menu");
  const linkRow = $("link-form"), linkInput = $("link-url"), msg = $("songs-msg");
  const xmlInput = $("xml-input"), pdfInput = $("pdf-input"), songsBtn = $("songs-btn"), rowMenu = $("row-menu");

  function say(text, kind = "") {
    msg.textContent = text;
    msg.dataset.kind = kind;
    msg.hidden = !text;
  }

  // --- the list ----------------------------------------------------------------------------
  // What a row says, in few words: what the song is and where its conversion is.
  const runningFact = (q) => (q.paused ? "stopped" : `converting${q.page && q.of ? ` ${q.page}/${q.of}` : ""}`);
  function factOf(s, q) {
    if (q.running === s.id) return runningFact(q);
    const when = q.ids.includes(s.id) ? "queued" : age(s.added);
    if (s.k === "pdf") return `PDF only · ${s.fail && when !== "queued" ? "couldn't read" : when}`;
    if (s.k === "conv") return `PDF · ${when}`;
    return `${s.c ? "Written here" : "MusicXML"} · ${age(s.added)}`;
  }
  let syncProg = window.resonateSyncProg || { active: false, done: 0, of: 0 };
  let rendering = 0;
  let known = new Map(); // id → index entry (the list as drawn: the menu's choices)
  let writtenAll = []; // (the written songs as drawn: the folders' contents)
  let pdfIds = new Set();
  // A render asked for while a row's ⋯ menu is open (the tray at a song's start or end, the sync, a
  // library write) waits until it closes: the menu stays where it is — an armed Delete too — and its
  // row isn't redrawn under it (the confirming tap would land on the row below and open that song).
  let stale = false;
  const syncText = () => syncProg.of ? `Getting your songs · ${Math.min(syncProg.done + 1, syncProg.of)}/${syncProg.of}` : "Getting your songs…";
  const syncLine = () => syncProg.active ? `<div class="syncline mono" role="status"><span class="spin" aria-hidden="true"></span>${syncText()}</div>` : "";
  // Each section folds (v216, the owner): a tap on its name; which are folded is this device's
  // (`resonate.songs.fold` = [written | mine | shared | samples]).
  const FOLD_KEY = "resonate.songs.fold";
  const folded = () => { try { return new Set(JSON.parse(localStorage.getItem(FOLD_KEY) || "[]")); } catch { return new Set(); } };
  const CHEV = '<svg class="chev" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const section = (key, label, count, rows, acts = "") => {
    const shut = folded().has(key);
    return `<div class="sec" data-sec="${key}"${shut ? " data-folded" : ""}><button class="sh" type="button" data-act="fold" data-sec="${key}" aria-expanded="${!shut}">${CHEV}${label}${count ? ` <span class="mono">${count}</span>` : ""}</button>${acts && !shut ? `<span class="sacts">${acts}</span>` : ""}</div><div class="rows" data-sec="${key}"${shut ? " hidden" : ""}>${rows}</div>`;
  };
  const samplesHtml = () => section("samples", "Samples", 0, Object.entries(SAMPLES).map(([id, s]) => `<div class="songrow" data-id="${esc(id)}"><button class="song" type="button" data-id="${esc(id)}"><span class="tile" data-src="sample">${ic("score")}</span><span class="mid"><span class="t">${esc(s.title)}</span></span></button></div>`).join(""));
  async function render() {
    const gen = ++rendering;
    // (v207: an empty sheet is drawn at once — the sync's writes can hold the library's read back
    // for a while on a new device, and the sheet showed nothing at all meanwhile)
    if (!body.firstChild) body.innerHTML = syncLine() + samplesHtml();
    let mine = [], pdfs = new Set(), shared = [];
    try { mine = await listSongs(); } catch (err) { console.warn("songs", err); }
    const seen = seenMap();
    shared = byRecent(mine.filter((s) => s.sh), seen);
    const written = byRecent(mine.filter((s) => !s.sh && s.c), seen);
    mine = byRecent(mine.filter((s) => !s.sh && !s.c), seen);
    try { pdfs = new Set(await listPdfIds()); } catch {}
    const ss = (await syncState([...mine, ...written])) || {};
    if (gen !== rendering) return;
    if (!rowMenu.hidden) { stale = true; return; }
    stale = false;
    known = new Map([...mine, ...written, ...shared].map((s) => [s.id, s]));
    const off = offers();
    pdfIds = pdfs;
    const cur = openSongId();
    const q = tray.queueInfo();
    // (old: the engine's badge after the fact — "v9 → v10")
    // (v229: a song not in the cloud says so — the owner: songs written on the iPad never reached the iPhone)
    const NOSYNC = { full: ["This device only · cloud full", "The cloud has no room for it: it stays on this device. Delete a song to make room."], large: ["This device only · too large", "Over the cloud's 10 MB a file: it stays on this device."], waiting: ["Not synced yet", "It goes up with the next sync."] };
    const row = (id, title, { src = "xml", fact = "", menu = true, old = null, conv = false, f = 0 } = {}) => `<div class="songrow" data-id="${esc(id)}"><button class="song" type="button" data-id="${esc(id)}" ${id === cur ? "data-current" : ""} ${old ? "data-old" : ""}>
      <span class="tile" data-src="${conv ? "reading" : src}">${conv ? ring(f) : ""}${ic(src === "pdf" ? "doc" : "score")}</span>
      <span class="mid"><span class="t">${esc(title)}</span>${fact ? `<span class="sl"><span class="s mono">${esc(fact)}</span>${ss[id] ? `<span class="nos" data-why="${ss[id]}" title="${esc(NOSYNC[ss[id]][1])}">${NOCLOUD}${esc(NOSYNC[ss[id]][0])}</span>` : ""}${off[id] ? `<span class="shr" title="A newer conversion of this PDF is shared — on the ⋯">${off[id].kind === "fixes" ? "fixes" : "newer"}</span>` : ""}${old ? `<span class="eng mono" title="Read by an older engine — Reconvert reads it with ${ENGINE_LABEL}">${esc(old)} → ${ENGINE_LABEL}</span>` : ""}</span>` : ""}</span></button>${menu ? `<button class="more" type="button" data-act="menu" aria-label="Song options" aria-haspopup="menu" aria-expanded="false">${MORE}</button>` : ""}</div>`;
    const reading = tray.readingRow();
    const rowOf = (s) => row(s.id, s.title, {
      src: s.k === "pdf" ? "pdf" : s.k === "conv" ? "conv" : "xml", fact: factOf(s, q),
      old: isOld(s) && q.running !== s.id ? engineLabel(s.eng, s.engm) : null, conv: q.running === s.id, f: q.fraction,
    });
    const mineHtml = mine.map(rowOf).join("");
    // Written by you: each folder its own block (folds on its own), then the songs in none.
    writtenAll = written;
    const fl = folderList(written), shut = folded();
    const fgroup = (name) => {
      const in_ = written.filter((s) => s.fo === name), key = `f:${name}`, off = shut.has(key);
      return `<div class="fgrp"${off ? " data-folded" : ""}><div class="fhead"><button class="fh" type="button" data-act="ffold" data-f="${esc(name)}" aria-expanded="${!off}">${CHEV}<span class="fi">${FOLDER}</span><span class="fn">${esc(name)}</span><span class="fc mono">${in_.length || ""}</span></button><button class="fplus" type="button" data-act="fnew" data-f="${esc(name)}" aria-label="New song in ${esc(name)}">${PLUS}</button></div><div class="frows"${off ? " hidden" : ""}>${in_.length ? in_.map(rowOf).join("") : `<div class="fempty">Empty — + writes a song here, or ⋯ › Move to folder</div>`}</div></div>`;
    };
    const loose = written.filter((s) => !s.fo || !fl.includes(s.fo));
    const writtenHtml = fl.map(fgroup).join("") + (fl.length && loose.length ? `<div class="floose">Not in a folder</div>` : "") + loose.map(rowOf).join("");
    // The header: convert them all — or, while a queue runs, where it is and Stop.
    const waiting = new Set([...q.ids, q.running].filter(Boolean));
    const nConv = mine.filter((s) => s.k === "pdf" && !s.fail && !waiting.has(s.id) && pdfs.has(s.id)).length;
    const nRe = mine.filter((s) => isOld(s) && !waiting.has(s.id) && pdfs.has(s.id)).length;
    const acts = waiting.size
      ? `<span class="qstat mono">Converting${q.total > 1 ? ` ${Math.min(q.done + 1, q.total)}/${q.total}` : ""}</span><button class="secbtn" type="button" data-act="stop">Stop</button>`
      : (nConv ? `<button class="secbtn" type="button" data-act="convert-all">Convert all · ${nConv}</button>` : "") +
        (nRe ? `<button class="secbtn" type="button" data-act="reconvert-all">Reconvert all · ${nRe}</button>` : "");
    // (a row's ⋯ focused — the menu closed with Escape — keeps the focus across the redraw)
    const fa = document.activeElement, refocus = fa?.matches?.(".songrow .more") && body.contains(fa) ? fa.closest(".songrow").dataset.id : null;
    const sp = syncLine();
    const samples = Object.entries(SAMPLES).map(([id, s], i) => ({ id, title: s.title, i }));
    body.innerHTML = sp +
      (written.length || fl.length ? section("written", "Written by you", written.length, writtenHtml, `<button class="secbtn" type="button" data-act="folders">${FOLDER}Folders</button>`) : "") +
      (reading || mine.length ? section("mine", "My songs", mine.length, reading + mineHtml, acts) : "") +
      (shared.length ? section("shared", "Shared with you", shared.length, shared.map((s) => row(s.id, s.title, {
        src: s.k === "pdf" ? "pdf" : s.k === "conv" ? "conv" : "xml",
        fact: `Shared · ${s.exp ? `until ${new Date(s.exp).toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : "no end"}`,
      })).join("")) : "") +
      section("samples", "Samples", samples.length, byRecent(samples, seen, (s) => -s.i).map((s) => row(s.id, s.title, { src: "sample", menu: false })).join(""));
    if (refocus) body.querySelector(`.songrow[data-id="${CSS.escape(refocus)}"] .more`)?.focus({ preventScroll: true });
    drawFolders();
  }
  // The song being converted: its row's words and ring every second (not the whole list).
  function tick() {
    const q = tray.queueInfo();
    if (!q.running) return;
    const b = body.querySelector(`.song[data-id="${CSS.escape(q.running)}"]`);
    if (!b) return;
    const s = b.querySelector(".s"), text = runningFact(q);
    if (s && s.textContent !== text) s.textContent = text;
    b.querySelector(".tile .arc")?.setAttribute("stroke-dasharray", `${(RC * Math.max(0.02, q.fraction || 0)).toFixed(1)} ${RC.toFixed(1)}`);
  }
  setInterval(() => { if (!sheet.hidden) tick(); }, 1000);

  body.addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]");
    if (act) { onAct(act.dataset.act, act); return; }
    if (e.target.closest(".song.reading")) { closeOverlay({ keepHistory: true }); tray.expand(); return; }
    const b = e.target.closest(".song[data-id]");
    if (b) openSong(b.dataset.id);
  });
  function onAct(act, el) {
    if (act === "fold") {
      const key = el.dataset.sec, f = folded();
      if (f.has(key)) f.delete(key); else f.add(key);
      try { localStorage.setItem(FOLD_KEY, JSON.stringify([...f])); } catch {}
      const shut = f.has(key);
      body.querySelector(`.rows[data-sec="${key}"]`)?.toggleAttribute("hidden", shut);
      el.closest(".sec").toggleAttribute("data-folded", shut);
      el.setAttribute("aria-expanded", String(!shut));
      if (key === "mine") render(); // (its Convert all / Stop go with it)
      return;
    }
    if (act === "ffold") {
      const key = `f:${el.dataset.f}`, f = folded();
      if (f.has(key)) f.delete(key); else f.add(key);
      try { localStorage.setItem(FOLD_KEY, JSON.stringify([...f])); } catch {}
      const off = f.has(key), g = el.closest(".fgrp");
      g.toggleAttribute("data-folded", off);
      g.querySelector(".frows").toggleAttribute("hidden", off);
      el.setAttribute("aria-expanded", String(!off));
      return;
    }
    if (act === "fnew") { newSong(el.dataset.f); return; }
    if (act === "folders") { openFolders(); return; }
    if (act === "menu") {
      const id = el.closest(".songrow")?.dataset.id;
      if (rowMenu.dataset.id === id && !rowMenu.hidden) closeMenu();
      else openMenu(id, el);
    } else if (act === "convert-all" || act === "reconvert-all") {
      const q = tray.queueInfo(), waiting = new Set([...q.ids, q.running].filter(Boolean));
      const ids = [...known.values()].filter((s) => !waiting.has(s.id) && pdfIds.has(s.id) &&
        (act === "convert-all" ? s.k === "pdf" && !s.fail : isOld(s))).map((s) => s.id);
      tray.convert(ids); // (in the tap: the screen stays awake)
      render();
    } else if (act === "stop") tray.cancelQueue().finally(render);
  }

  // --- a row's ⋯: Convert / Reconvert, Delete (a popover in the sheet, beside the row) ----------
  let armed = null;
  function closeMenu() {
    if (rowMenu.hidden) return;
    rowMenu.hidden = true;
    clearTimeout(armed);
    armed = null;
    body.querySelector(`.more[aria-expanded="true"]`)?.setAttribute("aria-expanded", "false");
    delete rowMenu.dataset.id;
    if (stale) render(); // (what changed while it was open)
  }
  function openMenu(id, btn) {
    const s = known.get(id);
    if (!s) return;
    closeAdd();
    closeMenu();
    const q = tray.queueInfo();
    const waiting = q.running === id || q.ids.includes(id);
    const item = (act, lead, text) => `<button class="prow" type="button" role="menuitem" data-act="${act}"><span class="lead ${lead}">${act === "delete" || act === "unshare" ? BIN : act === "convert" ? ic("score") : act === "edit" ? PEN : act === "move" ? FOLDER : act === "share" || act === "copy" ? LINK : AGAIN}</span><span class="pl">${text}</span></button>`;
    const items = [];
    if (s.sh) { // (a song shared with this device: make it mine, or let it go)
      items.push(item("copy", "l-xml", "Copy to my songs"), item("unshare", "l-del", "Remove"));
      return showMenu(id, btn, items);
    }
    const o = offers()[id];
    if (o && !waiting) items.push(item("take", "l-xml", o.kind === "fixes" ? `Take ${o.fixes} fix${o.fixes === 1 ? "" : "es"}` : `Use newer conversion · v${o.n}.${o.m}${o.fixes ? ` + ${o.fixes} fix${o.fixes === 1 ? "" : "es"}` : ""}`));
    if (!waiting && (pdfIds.has(id) || s.k !== "xml")) { // (v198: a PDF not here yet is fetched first)
      if (s.k === "pdf") items.push(item("convert", "l-pdf", "Convert"));
      else if (s.k === "conv") items.push(item("reconvert", "l-xml", "Reconvert"));
    }
    if (s.c) items.push(item("edit", "l-xml", "Edit"), item("move", "l-xml", s.fo ? `Move to folder<small>in ${esc(s.fo)}</small>` : "Move to folder"));
    if (savedUser()) items.push(item("share", "l-xml", "Share…"));
    items.push(item("delete", "l-del", "Delete"));
    showMenu(id, btn, items);
  }
  function showMenu(id, btn, items) {
    rowMenu.innerHTML = items.join("");
    rowMenu.dataset.id = id;
    rowMenu.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    // beside the row: below it, or above when the sheet has no room under it
    const sr = sheet.getBoundingClientRect(), br = btn.getBoundingClientRect(), mh = rowMenu.offsetHeight;
    let top = br.bottom - sr.top + 4;
    if (top + mh > sr.height - 8) top = Math.max(8, br.top - sr.top - mh - 4);
    rowMenu.style.top = `${Math.round(top)}px`;
    rowMenu.style.right = `${Math.max(8, Math.round(sr.right - br.right))}px`;
    rowMenu.querySelector(".prow")?.focus({ preventScroll: true });
  }
  rowMenu.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]"), id = rowMenu.dataset.id;
    if (!b || !id) return;
    const act = b.dataset.act;
    if (act === "share") { openShare(id); return; }
    if (act === "move") { // (the menu turns into the folders to choose from)
      const s = known.get(id), fl = folderList(writtenAll);
      const opt = (name, label, lead) => `<button class="prow" type="button" role="menuitem" data-act="to" data-f="${esc(name)}"${(s?.fo || "") === name ? ' aria-current="true"' : ""}><span class="lead ${lead}">${name ? FOLDER : "–"}</span><span class="pl">${label}</span>${(s?.fo || "") === name ? '<span class="pv">✓</span>' : ""}</button>`;
      rowMenu.innerHTML = fl.map((n) => opt(n, esc(n), "l-xml")).join("") + opt("", "No folder", "l-plain") + `<button class="prow" type="button" role="menuitem" data-act="tonew"><span class="lead l-plain">${PLUS}</span><span class="pl">New folder…</span></button>`;
      rowMenu.querySelector(".prow")?.focus({ preventScroll: true });
      return;
    }
    if (act === "to" || act === "tonew") {
      let name = b.dataset.f || "";
      if (act === "tonew") { name = cleanName(prompt("New folder", "") || ""); if (!name) return; }
      closeMenu();
      fileSongs([id], name, writtenAll).then(render);
      return;
    }
    if (act === "copy") {
      closeMenu();
      copyShared(id).then((nid) => { say("✓ Copied to my songs", "ok"); render(); openSong(nid); }).catch((err) => say(err.message || "Couldn't copy it.", "error"));
      return;
    }
    if (act === "unshare") { closeMenu(); del(id); return; }
    if (act === "take") {
      closeMenu();
      say("Taking the shared conversion…");
      takeOffer(id).then((r) => { if (r === true) { say("✓ Updated", "ok"); render(); } else say(r, "error"); });
      return;
    }
    if (act === "edit") {
      closeMenu();
      editSong(id);
    } else if (act === "convert" || act === "reconvert") {
      closeMenu();
      if (pdfIds.has(id)) {
        tray.convert([id], { force: true }); // (in the tap: the screen stays awake)
        render();
        return;
      }
      say("Getting its PDF…");
      import("../sync.js?v=231").then((m) => m.fetchPdf(id)).catch(() => false).then((ok) => {
        if (!ok) return say("Its PDF isn't on this device — sign in with sync on to get it.", "error");
        say("");
        tray.convert([id], { force: true });
        render();
      });
    } else if (act === "delete") {
      if (!b.hasAttribute("data-armed")) { // (two taps, as the Reader's ✕: a stray one never deletes)
        b.toggleAttribute("data-armed", true);
        b.querySelector(".pl").textContent = "Delete?";
        clearTimeout(armed);
        armed = setTimeout(() => { b.removeAttribute("data-armed"); b.querySelector(".pl").textContent = "Delete"; }, 3000);
        return;
      }
      closeMenu();
      del(id);
    }
  });
  body.addEventListener("scroll", closeMenu, { passive: true });

  // --- Share (v199, shared.js): a sheet over Songs — the song's live links (when each ends, how many
  // people opened it, Copy, ✕ off with a second tap) and + for a new one: a day, a week or no end, made
  // and copied in one tap. Anyone with a link sees the song as it is here, signed in or not.
  const fmtDay = (ms) => new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const ends = (l) => (l.expires_at ? `Ends <em>${esc(new Date(l.expires_at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))}</em>` : "<em>No end</em>");
  const opened = (l) => (typeof l.opens !== "number" ? "" : ` · ${l.opens ? `opened by ${l.opens}` : "not opened"}`);
  let share = null, shareId = null, toastT = 0;
  function shareEl() {
    if (share) return share;
    share = document.createElement("div");
    share.className = "shareback";
    share.hidden = true;
    share.innerHTML = `<div class="sharesheet" role="dialog" aria-modal="true" aria-labelledby="sh-title">
      <div class="sh-head"><div class="sh-t"><h3 id="sh-title"></h3><small>Anyone with the link can open it</small></div>
        <button type="button" class="sh-plus" data-sh="plus" aria-label="New link" aria-expanded="false">+</button>
        <button type="button" class="sh-x" data-sh="close" aria-label="Close">✕</button></div>
      <div class="sh-list"></div><div class="sh-toast" role="status"></div></div>
      <div class="sh-new" role="menu" hidden><div class="sh-lbl">Link lasts</div>
        <button type="button" role="menuitem" data-sh="new" data-h="24">1 day <small></small></button>
        <button type="button" role="menuitem" data-sh="new" data-h="168">1 week <small></small></button>
        <button type="button" role="menuitem" data-sh="new" data-h="0">No end <small></small></button></div>`;
    sheet.append(share);
    share.addEventListener("click", (e) => {
      e.stopPropagation();
      const b = e.target.closest("[data-sh]");
      if (!b) {
        if (!share.querySelector(".sh-new").hidden) plusMenu(false);
        else if (e.target === share) closeShare();
        return;
      }
      const act = b.dataset.sh;
      if (act === "close") closeShare();
      else if (act === "plus") plusMenu(share.querySelector(".sh-new").hidden);
      else if (act === "new") { plusMenu(false); newLink(shareId, Number(b.dataset.h) || 0); }
      else if (act === "copy") copyText(b.dataset.url);
      else if (act === "off") {
        if (!b.hasAttribute("data-armed")) {
          b.toggleAttribute("data-armed", true);
          b.textContent = "Off?";
          setTimeout(() => { if (b.isConnected) { b.removeAttribute("data-armed"); b.textContent = "✕"; } }, 3000);
          return;
        }
        b.disabled = true;
        removeLink(b.dataset.t).then(() => loadLinks(shareId)).catch((err) => toast(err.message || "Couldn't turn it off."));
      }
    });
    share.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (!share.querySelector(".sh-new").hidden) plusMenu(false);
      else closeShare();
    });
    return share;
  }
  function plusMenu(on) {
    const m = share.querySelector(".sh-new"), p = share.querySelector(".sh-plus");
    if (on) {
      const day = 864e5;
      const sm = m.querySelectorAll("small");
      sm[0].textContent = fmtDay(Date.now() + day);
      sm[1].textContent = fmtDay(Date.now() + 7 * day);
      // (above the +: the sheet sits at the screen's foot)
      const sr = share.getBoundingClientRect(), pr = p.getBoundingClientRect();
      m.style.bottom = `${Math.round(sr.bottom - pr.top + 8)}px`;
      m.style.right = `${Math.round(sr.right - pr.right)}px`;
    }
    m.hidden = !on;
    p.setAttribute("aria-expanded", String(on));
    if (on) m.querySelector("button").focus({ preventScroll: true });
  }
  function toast(t) {
    const el = share?.querySelector(".sh-toast");
    if (!el) return;
    el.textContent = t;
    el.toggleAttribute("data-on", !!t);
    clearTimeout(toastT);
    if (t) toastT = setTimeout(() => el.removeAttribute("data-on"), 2600);
  }
  function openShare(id) {
    closeMenu();
    shareId = id;
    const el = shareEl();
    el.querySelector("#sh-title").textContent = `Share “${known.get(id)?.title || "this song"}”`;
    plusMenu(false);
    toast("");
    el.hidden = false;
    el.querySelector(".sh-plus").focus({ preventScroll: true });
    loadLinks(id);
  }
  function closeShare() {
    if (!share || share.hidden) return;
    share.hidden = true;
    const id = shareId;
    shareId = null;
    body.querySelector(`.songrow[data-id="${CSS.escape(id || "")}"] .more`)?.focus({ preventScroll: true });
  }
  async function loadLinks(id) {
    const list = share.querySelector(".sh-list");
    if (!list.children.length) list.innerHTML = `<div class="sh-empty">…</div>`;
    let links;
    try { links = await listLinks(id); } catch (err) { if (shareId === id) list.innerHTML = `<div class="sh-empty">${esc(err.message || "Couldn't reach the cloud.")}</div>`; return; }
    if (shareId !== id) return;
    if (!links) { list.innerHTML = `<div class="sh-empty">Sign in with sync on to share.</div>`; return; }
    list.innerHTML = links.length
      ? links.map((l) => `<div class="sh-link"><div class="u"><b>…/?s=${esc(l.token.slice(0, 5))}…</b><span>${ends(l)}${opened(l)}</span></div>
          <button type="button" class="sh-copy" data-sh="copy" data-url="${esc(l.url)}">Copy</button>
          <button type="button" class="sh-off" data-sh="off" data-t="${esc(l.token)}" aria-label="Turn this link off">✕</button></div>`).join("")
        + `<div class="sh-note">✕ turns a link off — it stops opening right away</div>`
      : `<div class="sh-empty">No links yet — tap + to make one</div>`;
  }
  async function newLink(id, hours) {
    toast("Making a link…");
    try {
      const url = await createLink(id, known.get(id)?.title || "", hours);
      await loadLinks(id);
      await copyText(url);
    } catch (err) { toast(err.message || "Couldn't make a link."); }
  }
  async function copyText(url) {
    let ok = false;
    try { await navigator.clipboard.writeText(url); ok = true; } catch {}
    if (!ok && navigator.share) { try { await navigator.share({ url }); ok = true; } catch {} }
    toast(ok ? "✓ Link copied" : url);
  }

  // Delete: its conversion stopped, the song closed if it's the one open (Songs comes back), then
  // everything kept for it (forget.js); the list again.
  const popped = () => new Promise((r) => {
    const t = setTimeout(r, 500);
    addEventListener("popstate", () => { clearTimeout(t); setTimeout(r, 0); }, { once: true });
  });
  let deleting = null;
  async function del(id) {
    if (deleting || SAMPLES[id]) return;
    deleting = id;
    try {
      try { await tray.forget(id); } catch (err) { console.warn("forget", err); }
      const v = view();
      const wasOpen = !!v && v.current === id;
      if (wasOpen) { const back = popped(); await v.closeSong(id); await back; } // (its history entry goes, the sheet's with it)
      try { window.resonatePlay?.forget?.(id); } catch {} // (the Score doesn't write its record back)
      try { await forgetSong(id); }
      catch (err) { console.warn("delete", err); say(`Couldn't delete: ${err.message}`, "error"); }
      if (wasOpen) open(); else render();
      try { onDeleted(id); } catch {}
    } finally { deleting = null; }
  }

  function open() {
    say("");
    closeAdd();
    render();
    sheet.hidden = false;
    songsBtn.setAttribute("aria-expanded", "true");
    openOverlay("songs", () => { sheet.hidden = true; closeAdd(); closeMenu(); closeFolders(); songsBtn.setAttribute("aria-expanded", "false"); });
  }
  songsBtn.addEventListener("click", () => (overlayOpen("songs") ? closeOverlay() : open()));
  addEventListener("resonate:data", () => { if (!sheet.hidden) render(); });
  // (v198: the sync's first pull on a new device — the sheet and the Songs button say it's working)
  songsBtn.toggleAttribute("data-syncing", !!syncProg.active);
  addEventListener("resonate:syncprogress", (e) => {
    const was = syncProg.active;
    syncProg = e.detail || { active: false };
    songsBtn.toggleAttribute("data-syncing", !!syncProg.active);
    if (sheet.hidden) return;
    const line = body.querySelector(".syncline");
    if (line && syncProg.active) line.lastChild.textContent = syncText();
    else if (was !== !!syncProg.active || syncProg.active) render();
  });
  addEventListener("resonate:remote", (e) => { if (!sheet.hidden && (e.detail?.songs || e.detail?.replaced)) render(); });

  // --- + Add ------------------------------------------------------------------------------
  function closeAdd() {
    addMenu.hidden = true;
    linkRow.hidden = true;
    addBtn.setAttribute("aria-expanded", "false");
  }
  addBtn.addEventListener("click", () => {
    const show = addMenu.hidden;
    closeAdd();
    closeMenu();
    addMenu.hidden = !show;
    addBtn.setAttribute("aria-expanded", String(show));
  });
  sheet.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!rowMenu.hidden) { e.preventDefault(); const id = rowMenu.dataset.id; closeMenu(); body.querySelector(`.songrow[data-id="${CSS.escape(id || "")}"] .more`)?.focus(); }
    else if (!addMenu.hidden || !linkRow.hidden) { e.preventDefault(); closeAdd(); }
  });
  sheet.addEventListener("click", (e) => {
    if (!addMenu.hidden && !e.target.closest("#add-menu, #add-btn")) closeAdd();
  });
  // A tap outside an open ⋯ menu only closes it (LIBRARY.md: "closes on outside tap"): the row, the
  // header's Convert all / Stop or + Add under the finger isn't acted on — a dismissing tap. Another
  // row's ⋯ goes to that row's menu.
  sheet.addEventListener("click", (e) => {
    if (rowMenu.hidden || e.target.closest("#row-menu, [data-act=menu]")) return;
    e.preventDefault();
    e.stopPropagation();
    closeMenu();
  }, true);
  // iOS opens a file picker only from a direct tap: each row is its own button.
  $("add-pdf").addEventListener("click", () => { closeAdd(); pdfInput.click(); });
  $("add-xml").addEventListener("click", () => { closeAdd(); xmlInput.click(); });
  // New: a song written here — saved at once (empty), opened in the Score in edit mode (play.js)
  $("add-new")?.addEventListener("click", () => { closeAdd(); newSong(""); });
  async function newSong(folder) {
    if (spaceChanged()) return;
    try {
      const { buildScore } = await import("../composer.js?v=231");
      const n = (await listSongs()).filter((x) => /^New song( \d+)?$/.test(x.title)).length;
      const title = n ? `New song ${n + 1}` : "New song";
      const id = await addSong(title, buildScore({ title }).xml, { source: "compose", folder });
      setOpenSong(id, { newSong: true });
      editSong(id);
    } catch (err) { console.warn("new song", err); say("Couldn't make a new song.", "error"); }
  }

  // --- Folders (v229): a sheet over Songs to manage them — make, rename, order, delete (its songs
  // stay, in no folder) — and every written song with the folder it's in, to file many at once.
  let fsheet = null;
  function foldersEl() {
    if (fsheet) return fsheet;
    fsheet = document.createElement("div");
    fsheet.className = "shareback";
    fsheet.hidden = true;
    fsheet.innerHTML = `<div class="sharesheet fsheet" role="dialog" aria-modal="true" aria-labelledby="fo-title">
      <div class="sh-head"><div class="sh-t"><h3 id="fo-title">Folders</h3><small>For the songs you write</small></div>
        <button type="button" class="sh-plus" data-fo="add" aria-label="New folder">+</button>
        <button type="button" class="sh-x" data-fo="close" aria-label="Close">✕</button></div>
      <div class="fo-body"></div></div>`;
    sheet.append(fsheet);
    fsheet.addEventListener("click", async (e) => {
      e.stopPropagation();
      const b = e.target.closest("[data-fo]");
      if (!b) { if (e.target === fsheet) closeFolders(); return; }
      const act = b.dataset.fo, name = b.dataset.f;
      if (act === "close") return closeFolders();
      if (act === "add") { const n = prompt("New folder", ""); if (cleanName(n)) { addFolder(n, writtenAll); drawFolders(); render(); } return; }
      if (act === "up" || act === "down") { moveFolder(name, act === "up" ? -1 : 1, writtenAll); drawFolders(); render(); return; }
      if (act === "rename") {
        const n = prompt("Rename folder", name);
        if (cleanName(n) && cleanName(n) !== name) {
          const shut = folded(); // (folded stays folded under its new name)
          if (shut.delete(`f:${name}`)) { shut.add(`f:${cleanName(n)}`); try { localStorage.setItem(FOLD_KEY, JSON.stringify([...shut])); } catch {} }
          await renameFolder(name, n, writtenAll);
          drawFolders();
          render();
        }
        return;
      }
      if (act === "del") {
        if (!b.hasAttribute("data-armed")) {
          b.toggleAttribute("data-armed", true);
          b.textContent = "Delete?";
          setTimeout(() => { if (b.isConnected) { b.removeAttribute("data-armed"); b.textContent = "✕"; } }, 3000);
          return;
        }
        await removeFolder(name, writtenAll);
        drawFolders();
        render();
      }
    });
    fsheet.addEventListener("change", (e) => {
      const sel = e.target.closest("select[data-song]");
      if (!sel) return;
      if (sel.value === "__new__") {
        const n = cleanName(prompt("New folder", "") || "");
        if (!n) { sel.value = known.get(sel.dataset.song)?.fo || ""; return; }
        sel.value = "";
        fileSongs([sel.dataset.song], n, writtenAll);
        return;
      }
      fileSongs([sel.dataset.song], sel.value, writtenAll);
    });
    fsheet.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeFolders(); } });
    return fsheet;
  }
  function drawFolders() {
    if (!fsheet || fsheet.hidden) return;
    const fl = folderList(writtenAll);
    const count = (n) => writtenAll.filter((s) => s.fo === n).length;
    const folders = fl.length
      ? fl.map((n, i) => `<div class="fo-row"><span class="fi">${FOLDER}</span><button type="button" class="fo-name" data-fo="rename" data-f="${esc(n)}" title="Rename">${esc(n)}<small>${count(n) ? `${count(n)} song${count(n) === 1 ? "" : "s"}` : "empty"} · rename</small></button>
          <button type="button" class="fo-b" data-fo="up" data-f="${esc(n)}" aria-label="Move up"${i ? "" : " disabled"}>↑</button><button type="button" class="fo-b" data-fo="down" data-f="${esc(n)}" aria-label="Move down"${i < fl.length - 1 ? "" : " disabled"}>↓</button>
          <button type="button" class="sh-off" data-fo="del" data-f="${esc(n)}" aria-label="Delete folder — its songs stay">✕</button></div>`).join("")
      : `<div class="sh-empty">No folders yet — tap + to make one</div>`;
    const opts = (cur) => `<option value=""${cur ? "" : " selected"}>No folder</option>` + fl.map((n) => `<option value="${esc(n)}"${cur === n ? " selected" : ""}>${esc(n)}</option>`).join("") + `<option value="__new__">New folder…</option>`;
    const songs = writtenAll.length
      ? writtenAll.slice().sort((a, b) => a.title.localeCompare(b.title)).map((s) => `<label class="fo-song"><span class="t">${esc(s.title)}</span><select data-song="${esc(s.id)}" aria-label="Folder for ${esc(s.title)}">${opts(s.fo && fl.includes(s.fo) ? s.fo : "")}</select></label>`).join("")
      : `<div class="sh-empty">No songs written yet</div>`;
    fsheet.querySelector(".fo-body").innerHTML = `<div class="fo-lbl">Folders</div>${folders}<div class="fo-lbl">Songs</div><div class="fo-songs">${songs}</div><div class="sh-note">✕ deletes a folder — its songs stay, in no folder</div>`;
  }
  function openFolders() {
    closeMenu();
    const el = foldersEl();
    el.hidden = false;
    drawFolders();
    el.querySelector(".sh-plus").focus({ preventScroll: true });
  }
  function closeFolders() { if (fsheet && !fsheet.hidden) { fsheet.hidden = true; body.querySelector('[data-act="folders"]')?.focus({ preventScroll: true }); } }
  $("add-link").addEventListener("click", () => {
    closeAdd();
    linkRow.hidden = false;
    say("");
    linkInput.focus();
  });
  // PDFs: each a song at once (its PDF only — converting it is a tap on its ⋯, or Convert all); one
  // opens in place on its PDF.
  pdfInput.addEventListener("change", () => {
    const files = [...pdfInput.files];
    pdfInput.value = "";
    if (files.length) addPdfs(files);
  });
  async function addPdfs(files) {
    const pdfs = files.filter(isPdfFile), others = files.length - pdfs.length;
    if (!pdfs.length) return say(files.length > 1 ? "Those aren't PDFs." : "That isn't a PDF.", "error");
    say(pdfs.length > 1 ? `Adding ${pdfs.length} PDFs…` : `Adding “${pdfs[0].name}”…`);
    const ids = [];
    let failed = 0;
    for (const f of pdfs) {
      try { ids.push(await addPdfSong(await f.arrayBuffer(), { name: f.name, title: titleFromFileName(f.name) })); }
      catch (err) { console.warn("add pdf", err); failed++; }
    }
    if (ids.length === 1 && files.length === 1) {
      say("");
      setOpenSong(ids[0], { newSong: true });
      openSong(ids[0], { score: true });
      return;
    }
    render();
    const bits = [ids.length ? `✓ ${ids.length} added` : "Not added", failed && ids.length ? `${failed} not added` : "", others ? `${others} not PDF${others === 1 ? "" : "s"}` : ""];
    say(bits.filter(Boolean).join(" · "), ids.length ? "ok" : "error");
  }
  xmlInput.addEventListener("change", () => {
    const f = xmlInput.files[0];
    xmlInput.value = "";
    if (f) importFile(f);
  });
  $("link-form").addEventListener("submit", (e) => { e.preventDefault(); importLink(linkInput.value); });

  // A song written here, opened in the Score in edit mode (play.js reads the flag once it's shown).
  function editSong(id) {
    try { sessionStorage.setItem("resonate.play.edit", id); } catch {}
    openSong(id, { score: true });
    // (already open in the Score: edit at once)
    setTimeout(() => { const P = window.resonatePlay; if (P?.state?.()?.song === id && P.state().ready && P.edit) { try { sessionStorage.removeItem("resonate.play.edit"); } catch {} P.edit(true); } }, 400);
  }

  // Validate, save to My songs, open it (sing.js importXml).
  async function importXml(xml, name, source) {
    const sc = parseMusicXml(xml, name);
    const id = await addSong(sc.title, xml, { source });
    setOpenSong(id, { newSong: true });
    say(`✓ ${sc.title}`, "ok");
    openSong(id);
  }
  async function importFile(file) {
    say(`Opening “${file.name}”…`);
    try {
      const hint = formatHint(file.name);
      if (hint) throw new Error(hint);
      if (file.size > 20 * 1024 * 1024) throw new Error("over 20 MB — not a song score");
      await importXml(await readScoreFile(file), file.name, "file");
    } catch (err) {
      console.warn(err);
      say(`Couldn't open “${file.name}”: ${err.message}`, "error");
    }
  }
  async function importLink(raw) {
    if (!raw || !raw.trim()) return;
    let url;
    try { url = normalizeLink(raw.trim()); } catch { return say("Not a link.", "error"); }
    const name = decodeURIComponent(new URL(url).pathname.split("/").pop() || "Linked song");
    say(`Downloading ${name}…`);
    try {
      const hint = formatHint(name);
      if (hint) throw new Error(hint);
      let res;
      try { res = await fetch(url); } catch { throw new Error("the site blocks this — download the file and use MusicXML."); }
      if (!res.ok) throw new Error(`the link returned ${res.status}`);
      const xml = await readScoreFile(new File([await res.blob()], name));
      if (/^\s*<!doctype html|^\s*<html/i.test(xml)) throw new Error("that's a web page — use the direct download link.");
      await importXml(xml, name, "link");
    } catch (err) {
      console.warn(err);
      say(`Couldn't load the link: ${err.message}`, "error");
    }
  }

  addEventListener("resonate:offers", () => { if (!sheet.hidden) render(); });
  addEventListener("resonate:syncdone", () => { if (!sheet.hidden) render(); });
  return { open, render, notice: say, folders: openFolders, close: () => overlayOpen("songs") && closeOverlay(), debug: () => ({ menu: rowMenu.hidden ? null : rowMenu.dataset.id || null, deleting }) };
}

// The common wrong formats, said plainly (sing.js formatHint; a PDF goes to Add → PDF).
function formatHint(name) {
  const ext = (name.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase();
  const hints = {
    mscz: "MuseScore file — in MuseScore: File → Export → MusicXML.",
    mscx: "MuseScore file — in MuseScore: File → Export → MusicXML.",
    mid: "MIDI has no lyrics — export MusicXML instead.",
    midi: "MIDI has no lyrics — export MusicXML instead.",
    pdf: "a PDF — use Add → PDF.",
    sib: "Sibelius file — export it as MusicXML.",
    gp: "Guitar Pro file — export it as MusicXML.",
  };
  return hints[ext] || null;
}
// GitHub page links → the raw file; Dropbox share links → direct download (sing.js normalizeLink).
export function normalizeLink(url) {
  const u = new URL(url);
  if (u.hostname === "github.com") {
    const m = u.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
    if (m) return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`;
  }
  if (u.hostname.endsWith("dropbox.com")) {
    u.searchParams.set("dl", "1");
    return u.toString();
  }
  return u.toString();
}

// Home's Next-up: a small chip just above Songs — "▶ Amazing Grace", the song open last; a tap opens
// it with Sing (it advertises a singing step) — a PDF not converted yet, on its PDF (songview.js).
export async function mountNextUp(el) {
  const id = openSongId();
  const info = id ? await songInfo(id).catch(() => null) : null;
  const title = info?.title || null;
  el.hidden = !title;
  if (!title) return;
  el.innerHTML = `<span class="go">${fic("play")}</span><span class="t"></span>`;
  el.querySelector(".t").textContent = title;
  el.title = title;
  el.setAttribute("aria-label", info.k === "pdf" ? title : `${title} — sing`);
  el.onclick = () => openSong(id, { sing: true });
}
