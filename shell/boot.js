// Resonate on one page — the site's root since v92 (index.html; the old pages land here, away.js):
// the shell's entry. Home is the full tuner, Next-up a chip above Songs; Songs (bottom right) holds
// the song list and + Add, the module toggles (Sing · Score · Piano) sit beside it; a PDF is a song
// as soon as it's added, converted in the background (one song after another: the Reader tray); the
// avatar (top right) opens the account menu. nav.js ran first, so whose data the device shows is
// settled before anything here reads it.
import { spaceChanged, handing } from "../nav.js?v=203";
import { mountTuner, tunerHtml } from "./tuner.js?v=203";
import { mountSongs, mountNextUp, openSong, setOpener } from "./songlist.js?v=203";
import { mountSongView } from "./songview.js?v=203";
import { mountTray } from "./tray.js?v=203";
import { mountAccount } from "./account-menu.js?v=203";
import { ic, fic, device, overlayOpen, setUnderWay } from "./chrome.js?v=203";
import { fadeIn } from "./motion.js?v=203";
import { mountPlaces } from "./places.js?v=203";
import { mountRemote } from "./remote.js?v=203";
import { songInfo } from "../catalog.js?v=203";
import { readFlag } from "../omr/jobs.js?v=203";
import { activeSpace, activeDb } from "../space.js?v=203";
import "./vercheck.js?v=203";

// An email link at the root, handed to account.html (nav.js): nothing here starts. (nav.js waits
// forever then, which holds this module back in Chromium — not in WebKit, which runs a module whose
// import another <script> started.)
if (handing) await new Promise(() => {});

const $ = (id) => document.getElementById(id);
const version = $("version").textContent.trim();

// --- what the address asks for -------------------------------------------------------------------
// The old pages land here (away.js: sing.html → ./?open=sing, play.html → score, record.html,
// voice.html, assistants.html → their place, pdf-import.html → import — with its own ?reprocess= /
// ?pdf=); the address loses them at once (before any sheet or song takes a history entry), so a
// reload or Back comes home instead of doing it again.
const params = new URLSearchParams(location.search);
const want = params.get("open"), reprocessId = params.get("reprocess"), testPdf = params.get("pdf"), shareToken = params.get("s");
if (["open", "reprocess", "pdf", "s"].some((k) => params.has(k))) {
  for (const k of ["open", "reprocess", "pdf", "s"]) params.delete(k);
  const q = params.toString();
  try { history.replaceState(history.state, "", location.pathname + (q ? `?${q}` : "") + location.hash); } catch {}
}

// --- the tuner and the dock's main button ------------------------------------------------------
const tunerEl = $("tuner");
tunerEl.innerHTML = tunerHtml();
const main = $("main-btn");
const WORD = { off: "Start", starting: "Starting…", listening: "Listening", blocked: "Start", noanswer: "Start", error: "Start" };
const tuner = mountTuner(tunerEl, {
  onState: (s) => {
    main.dataset.mic = s;
    main.querySelector(".b").innerHTML = s === "listening" || s === "starting" ? '<span class="sq"></span>' : ic(s === "blocked" ? "micoff" : "mic");
    main.querySelector(".l").textContent = WORD[s] || "Start";
    main.setAttribute("aria-label", s === "listening" ? "Listening — tap to stop" : s === "starting" ? "Starting the mic — tap to cancel" : "Start listening");
    main.setAttribute("aria-pressed", String(s === "listening"));
  },
});
main.addEventListener("click", () => tuner.toggle());
$("rec-btn").querySelector(".b").innerHTML = fic("rec");

// --- songs, the import tray, the account corner -------------------------------------------------
const tray = mountTray({ version, spaceChanged, openSong: (id, opts) => openSong(id, opts), onChange: () => songs.render(), onReplaced: (id) => song.reload(id) });
const songs = mountSongs({ tray, view: () => song, onDeleted: () => showNextUp() });
const nextUp = $("nextup");
let nextUpShown = 0;
const showNextUp = () => {
  const n = ++nextUpShown;
  return mountNextUp(nextUp).then(() => {
    if (n !== nextUpShown || song?.isOpen) { nextUp.hidden = true; return; }
    if (!nextUp.hidden) fadeIn(nextUp, { from: "translateY(6px)" });
  }).catch(() => { nextUp.hidden = true; });
};
showNextUp();
mountAccount({ version });

// --- a song opens in place; Sing, the Score and the Piano on or off beside Songs ----------------
let places = null, remoteHome = null;
const song = mountSongView({ tuner, version, onLoad: hooks, onLeave: showNextUp, reprocess: (id) => tray.reprocess(id) });
setOpener((id, opts) => song.open(id, opts));
function hooks() { // (sing.js, play.js, record.js… set their own when they load: the shell's go back on top, with theirs inside)
  window.resonateBusy = () => tray.busy() || song.busy(); // (nav.js: a reload for another tab's sign-in/out waits for it)
  window.resonateDebug = () => {
    const sc = song.scoreDebug();
    return {
      device: device(), tuner: tuner.debug(), import: tray.debug(), eventList: tray.eventList, songs: songs.debug(), song: song.debug(), sing: song.singDebug(), score: sc, piano: song.pianoDebug(),
      play: sc?.play, // (the Score's, as play.html's resonateDebug().play: the suites read it alike — docs/CLEANUP-PHASE8.md §2)
      place: places?.debug(), remote: remoteHome?.debug(),
      overlay: document.querySelector("body > .sheet:not([hidden]), #places > .sheet:not([hidden]), .pop:not([hidden])")?.id || (overlayOpen("tuner") ? "tuner" : null),
    };
  };
  remoteHome?.adopt(); // (Sing just loaded: its remote hooks go inside the shell's)
}

// --- Record, Voice and Assistants in place; the AI button from home -------------------------------
places = mountPlaces({
  onBefore: () => { tuner.park(); song.stopAll(); }, // (Record and Voice: the mic is theirs)
  onLoad: hooks,
  idle: () => tuner.state === "off" && !song.busy(),
  onClose: (what) => { // (a profile changed in Voice: the tuner's range, Sing's key menu)
    if (what !== "profiles") return;
    tuner.refresh();
    dispatchEvent(new CustomEvent("resonate:remote", { detail: { profiles: true } }));
  },
});
remoteHome = mountRemote({ sing: song.sing, song, places });
// (each converted song's PDF cut into its systems for assistants auditing it — barshare.js; only with one connected)
import("../barshare.js?v=203").then((m) => m.startBars()).catch((err) => console.info("bars:", err?.message || err));
hooks();

// --- Sharing (v198: shared.js) ----------------------------------------------------------------------
// A share link (?s=…): the song read from its owner's account — signed out too — and opened with the
// Score; a link that has ended says so. Shared copies are read again now and then (the owner's changes
// come, an ended link's copy goes); this account's conversions offered to others holding the same PDF.
const sharedMod = import("../shared.js?v=203");
sharedMod.then((m) => m.startShared()).catch((err) => console.info("shared:", err?.message || err));
if (shareToken) {
  sharedMod.then(async (m) => {
    songs.notice("Opening the shared song…");
    const r = await m.openShared(shareToken);
    if (r.error) { songs.open(); songs.notice(r.error, "error"); return; }
    songs.notice("");
    openSong(r.id, { score: true });
  }).catch(() => {});
}
addEventListener("resonate:shared-gone", (e) => {
  const t = e.detail?.titles || [];
  if (t.length) { songs.open(); songs.notice(`${t.length > 1 ? `${t.length} shared songs` : `“${t[0]}”`}: the link ended or was turned off.`, "error"); }
});
// The open song shared with this device: a chip under the top bar — whose it is, until when, Copy.
{
  const chip = document.createElement("div");
  chip.id = "shared-chip";
  chip.hidden = true;
  chip.setAttribute("role", "status");
  document.body.append(chip);
  let shownFor = null;
  const paint = async () => {
    const id = song.current;
    let s = null;
    if (id && id[0] === "v") s = (await import("../library.js?v=203").then((l) => l.listSongs()).catch(() => [])).find((x) => x.id === id && x.sh);
    if (!s) { chip.hidden = true; shownFor = null; return; }
    const key = `${id}|${s.exp}`;
    if (shownFor === key && !chip.hidden) return;
    shownFor = key;
    const until = s.exp ? `until ${new Date(s.exp).toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : "no end";
    chip.innerHTML = `<span class="w">Shared with you · ${until}</span><button type="button">Copy to my songs</button>`;
    chip.querySelector("button").onclick = async () => {
      const b = chip.querySelector("button");
      b.disabled = true;
      try {
        const nid = await (await sharedMod).copyShared(id);
        chip.hidden = true;
        openSong(nid, { score: true });
      } catch (err) { b.textContent = "Couldn't copy"; console.warn(err); }
    };
    chip.hidden = false;
  };
  setInterval(paint, 1000);
  addEventListener("resonate:data", paint);
}
// A stale shell's reload (chrome.js staleShell) waits for these — not for the module change or the
// song switch that mounts the page (song.busy() counts those: nav.js's reload waits for them too).
setUnderWay(() => tray.busy() || song.soundBusy() || remoteHome.busy());

// Test hook: read a PDF from a URL (?pdf=…) without the picker; else continue an unfinished import
// — shown when the address asked for it (pdf-import.html, its pill on the old pages), else folded.
// ?reprocess=<song>: that song's PDF read again (the old Play's ⟳), queued as the Score's would be.
if (testPdf) {
  fetch(testPdf).then((r) => r.blob()).then((b) => tray.start(new File([b], testPdf.split("/").pop(), { type: "application/pdf" })));
} else {
  const f = readFlag();
  const pending = !!f?.id && (f.db ? f.db === activeDb() : f.space === activeSpace());
  tray.resumePending({ minimized: want !== "import" });
  if (reprocessId) tray.reprocess(reprocessId);
  if (want === "import" && !pending) songs.open(); // (nothing to show: the songs — a reprocess's row says "converting")
}
// ?open=sing / score: the song open last with Sing / the Score shown for it only (as Next-up), else
// Songs; record / voice / assistants: that place's sheet over home.
if (want === "sing" || want === "score") {
  let id = null;
  try { id = localStorage.getItem("resonate.sing.song"); } catch {}
  (id ? songInfo(id).catch(() => null) : Promise.resolve(null)).then((info) => {
    if (info) openSong(id, { [want]: true });
    else songs.open();
  });
} else if (want === "record" || want === "voice" || want === "assistants") places.open(want);
// A reload with a song open opens it again, with the modules that showed (v164). Written whenever the
// tab is put away, not only at pagehide: iOS often discards a background tab without one, and Safari
// reloads it when it's shown again. This tab's (sessionStorage) first, else the device's last (12 h).
const REOPEN = "resonate.shell.reopen";
if (!want && !reprocessId && !testPdf) {
  let r = null;
  const read = (st) => { try { const v = st.getItem(REOPEN); if (!v) return null; return v[0] === "{" ? JSON.parse(v) : { id: v }; } catch { return null; } };
  r = read(sessionStorage);
  if (!r) { const l = read(localStorage); if (l && Date.now() - (l.at || 0) < 12 * 3600e3) r = l; }
  if (r?.id) songInfo(r.id).catch(() => null).then((info) => { if (info) openSong(r.id, r.mods ? { mods: r.mods } : {}); });
}
function keepPlace() {
  try {
    if (!song.current) { sessionStorage.removeItem(REOPEN); localStorage.removeItem(REOPEN); return; }
    const v = JSON.stringify({ id: song.current, mods: song.mods, at: Date.now() });
    sessionStorage.setItem(REOPEN, v);
    localStorage.setItem(REOPEN, v);
  } catch {}
}
addEventListener("pagehide", keepPlace);
document.addEventListener("visibilitychange", () => { if (document.hidden) keepPlace(); });

// Back from the back/forward cache (a song page's Back): the page as left — sheets closed.
addEventListener("pageshow", (e) => { if (e.persisted) location.reload(); });

// The open song read again on another device (the sync's pull: resonate:remote replaced) — as the
// tray's own conversion does (onReplaced): a PDF only gets its notes and its modules back (Sing
// included), the Piano's range follows. Sing and the Score load the new notes on their own.
addEventListener("resonate:remote", (e) => {
  const r = e.detail?.replaced, id = song.current;
  if (id && r && (typeof r.has === "function" ? r.has(id) : Array.isArray(r) && r.includes(id))) song.reload(id, { self: true });
});

