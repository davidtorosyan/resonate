// Play: a song's piano part as sheet music, one screen at a time, with each note's name on its
// head (All → Some → Off), for reading at the piano on an iPad.
//
//   song (catalog.js) → prepare (playprep.js: parts, views, pitch facts) → buildView (the view's
//   MusicXML, cached per song) → Verovio (one toolkit per page load; one page laid out to the
//   stage's exact size, only the shown pages drawn) → decorate (playnames.js: the badges).
//
// The place is kept by written measure (S.at): rotation, −/+, a hands switch and reopening the
// song all come back to the page holding that bar.
//
// ▶ plays the view (playtime.js: the song's written timeline, Sing's performance order): a
// stretch dragged on the page — once or round after round — or from the page's first bar to the
// end, its notes lit as they sound and the page turning with the music.
//
// A PDF only (added, not converted yet: docs/LIBRARY.md) opens straight into its PDF (📄's view, no
// Verovio): ‹ › and the pedals turn its pages, the keyboard stays under it, ⟳ reads Convert.
import { spaceChanged } from "./nav.js?v=231";
import { SAMPLES, loadSong, songChoices, songRev } from "./catalog.js?v=231";
import { prepare, buildView, VIEW_LABELS, keeps } from "./playprep.js?v=231";
import { decorate, degreeOf, fullName, labelOf } from "./playnames.js?v=231";
import { loadPiano, pianoNow, holdPiano, primeHold, playPiano, keepAlive, pianoBus } from "./piano.js?v=231";
import { parseMusicXml, pickMelody, DEFAULT_TEMPO } from "./musicxml.js?v=231";
import { timeline, track, onsets, nextOnset, barAt } from "./playtime.js?v=231";
import { listPdfIds, getPdf, persistent, dbGen } from "./library.js?v=231";
import * as lib from "./library.js?v=231"; // (getSong; getPages where this library has it)
import { readLayout, matchMeasures, sheetPages, focusRects, musicPages } from "./pdfmap.js?v=231";
import { mountKeyboard } from "./keyboard.js?v=231";
import { chordMoments, romanOf } from "./chords.js?v=231";
import { barsText, sliceMeasures, spanInfo, placeOf, textLegend } from "./scoretext.js?v=231";
import { remote, hasAssistant, shareFocus, shareFingering } from "./assist.js?v=231";
import { fingerText } from "./fingertext.js?v=231";
import { fingeringFor, stats as fingStats } from "./fingering.js?v=231";
import { sungXml } from "./unfoldxml.js?v=231";
import { transposeXml, scoreShift, keyFor, fold, sungIds } from "./transposexml.js?v=231";
import { transposeKey, keyName, keyWords, guessMinor, noteName } from "./music.js?v=231";
import { fitOptions, fitKey as fitKeyOf } from "./fit.js?v=231";
import { activeProfile } from "./profiles.js?v=231";
import { buildScore, readSource } from "./composer.js?v=231";
import { mountEditor } from "./scoreedit.js?v=231";
import { corrReport, setCorrHidden, setCorrSkip, undoCorr, corrItems, applyItems } from "./corrections.js?v=231";

const $ = (id) => document.getElementById(id);
const stage = $("stage"), msgEl = $("msg"), pgEl = $("pg");
const songSel = $("song"), samplesEl = $("samples"), mineEl = $("mine"), handsSel = $("hands");
const namesBtn = $("names"), smallerBtn = $("smaller"), biggerBtn = $("bigger"), prevBtn = $("prev"), nextBtn = $("next");
const pdfBtn = $("pdf"), offerEl = $("offer"), stripEl = $("strip"), bubbleEl = $("bubble"), keysBtn = $("keys"), dockEl = $("dock");
// (▶: the one-page shell hands its own over — Sing's page there has a #play of its own)
const playBtn = window.resonatePlay?.playBtn || $("play"), selbar = $("selbar"), selLoopBtn = $("sel-loop"), speedSel = $("speed"), selClearBtn = $("sel-clear");
const hearEl = $("hear"), chordsBtn = $("chords"), rhythmBtn = $("rhythm");
const selMarkBtn = $("sel-mark"), marksBtn = $("marks"), markList = $("marklist");
const pdfBar = $("pdfbar"), pdfOutBtn = $("pdf-out"), pdfInBtn = $("pdf-in"), pdfFocusBtn = $("pdf-focus"), pdfAgainBtn = $("pdf-again");

const K = {
  play: "resonate.play",        // { songId: { names, view, at, pdfPage, speed, hear, days, marks } } — the account's (space.js DATA_KEYS)
  zoom: "resonate.play.zoom",   // − / +: steps from the default ("+1" … "+8", "-1" … "-8"; none: the default) — this device's (the piano views)
  zoomScore: "resonate.play.zoom.score", // the same for the full score: a size picked for the piano
                                // doesn't change the score, nor the other way round — this device's
  names: "resonate.play.names", // the level a song opened for the first time starts at — this device's
  keys: "resonate.play.keys",   // the keyboard under the music (🎹): "on" | "off" (none: on a tablet or a desktop, off on a phone) — this device's
  bars: "resonate.play.bars", // bar numbers over every bar (v203): "off" hides them (none: on) — this device's
  rhythm: "resonate.play.rhythm", // the beat grid (v179): "beats" | "lengths" (none: off) — this device's
  chords: "resonate.play.chords", // chord names under the piano: "on" | "roman" (names + numerals, v195) | "off" (none: on) — this device's
  gen: "resonate.play.gen",     // the songs' database generation seen at the last visit — this device's
  song: "resonate.sing.song",   // the song open, shared with Sing
  timing: "resonate.sing.timing", // Sing's: { songId: { bpm (a tempo typed or tapped for the song), … } } — read only
  index: "resonate.songs.index", // My songs' index (library.js: [{ id, k, … }]) — read only, before the library answers (pdfHint)
};
// The default on a tablet and a desktop: the printed page's density — PAPER staff spaces across
// the page (margins in), as many bars a system as the printed piano/vocal sheets. Calibrated on the
// owner's five converted songs against their own printed system breaks (Audiveris keeps them:
// <print new-system>): at 90 across, bars a system (mean over each whole song) come out within
// −21%…+9% of print, 0.97× overall — Killing Me Softly 3.14–3.29 (print 3.14), Songbird 4.41
// (4.41), The Longest Time 4.05 (3.71), Piano Man 4.9–5.0 (5.26), Wichita Lineman 2.43 (3.09) —
// and the median the print's on four of five; 100 across put 1.16× print's bars in a system. On
// an 11" iPad Air in portrait that is 9.11 px a staff space, ~1.74 mm: the printed size. The
// width only (rotated, the same density across the long side); a desktop's clamped to DESK; a
// phone — or a tablet window narrower than TABLET_W (Split View, Slide Over: 5 px at 320 wide) —
// shows what fits (PHONE).
const PAPER = 90, DESK = [9.5, 12.5], PHONE = 9.5, TABLET_W = 700;
// Two pages side by side only when each holds a system at about the printed density.
const SPREAD = 110;
// − / +: a step is ×STEP from the default (the size it shows: the printed density, or its fit),
// up to STEPS either way, never under MIN_SP; the default itself is step 0. Kept as steps — the
// same steps from the default in either orientation, on any iPad: "+" in portrait is one step
// bigger in landscape too, not one absolute size (v79's 8 px from portrait made landscape smaller
// than its default, and − / + never came back to the default).
const STEP = 1.15, STEPS = 8, MIN_SP = 5;
const MG = { z: 1, x: 0, y: 0, off: false }, MG_MAX = 6, MG_STEP = 1.25; // (the magnification past the largest layout, v228: "Magnify")
// The smallest name letter on screen (CSS px): − to 6 or 5 px a staff space makes heads ~6 px —
// a pill grows to hold a letter this size where it touches no other pill (playnames growPills).
const MIN_LETTER = 8;
// Two systems a page where the stage allows (in landscape): the default steps down by FIT_STEP,
// not under FIT_FLOOR of the device's portrait density on a tablet (two systems of voice + piano +
// one more staff need ~85 staff spaces of the short side less the bar: about 0.9 of it — Piano Man's
// 4-staff score two a page at 8.85 on an 11" Air, 7.51 on a mini; v79's 0.75 of the landscape size
// stopped at 8.5 on a mini: one system a page, 36 pages), of the default on a desktop; else one
// system a page. The keyboard (🎹) takes part of that height (~10% in landscape): with it on, the
// floor shrinks with the stage — the music gives up a little size, not its second system (Piano
// Man's Full score went to one system a page, 41–42 pages, on every iPad with the floor kept).
const FIT_STEP = 0.93, FIT_FLOOR = { tablet: 0.9, desktop: 0.75 };
// The largest step ≤ x (the smallest step when none is), of a step list.
const stepDown = (x, list) => [...list].reverse().find((s) => s <= x + 0.01) ?? list[0];
const LEVELS = ["all", "deg", "some", "off"]; // (v213: deg = names + each note's degree in the key)
const FIRST = Object.keys(SAMPLES)[0];
// (header "none": "auto" prints every OCR'd credit, "Authorized for use by: …" included.
// spacingStaff / spacingBraceGroup 8 instead of 12: three grand staves on an iPad page in portrait
// at size 16 instead of two — Piano Man 40 → 31 pages; the justification spreads a full page's
// systems over it and keeps a grand staff's two staves together.
// Melody: Verovio packed the words of a narrow bar ~2 px apart — "Forthelong est", a hymn's
// eight verses "taughtmy", "snaresI"; a word space of 3: at 16 on an iPad, The Longest Time 34 →
// 0 crowded pairs, Amazing Grace 18 → 4 touching, at most one more page.)
const VRV = {
  header: "none", footer: "none", breaks: "auto", mnumInterval: 0, adjustPageHeight: false,
  // (note@staff / chord@staff: a cross-staff note's staff; staff@n: each staff's number)
  svgAdditionalAttribute: ["note@pname", "note@oct", "note@oct.ges", "accid@accid", "accid@accid.ges", "note@staff", "chord@staff", "staff@n"],
  pageMarginLeft: 60, pageMarginRight: 60, pageMarginTop: 40, pageMarginBottom: 20,
  spacingStaff: 8, spacingBraceGroup: 8,
  justifyVertically: true, justificationStaff: 0.2, justificationBraceGroup: 0.2,
  lyricWordSpace: 3,
};
// The full score leaves a staff that rests through a whole system out of it, as printed (the voice
// through a piano interlude, an accordion where it doesn't play): Verovio's "auto" condensing,
// which runs only with more than one group symbol (playprep gives each single staff an unmarked
// group; the piano's brace keeps its two staves together). The first system shows every staff
// (condenseFirstPage off — and its marks: the tempo over a piano intro is the voice's), and
// systems with a tempo or a fermata are condensed too (condenseTempoPages on would show every
// staff there, despite its name). A staff keeps a system where it has a note, a clef or a mark
// (playprep keepMarks). No system dividers (Verovio's "auto" draws a heavy "//" between systems
// of more than one group; piano/vocal music has none). The other views: Verovio's defaults.
const CONDENSE = {
  score: { condense: "auto", condenseFirstPage: false, condenseTempoPages: false, systemDivider: "none" },
  other: { condense: "auto", condenseFirstPage: false, condenseTempoPages: false, systemDivider: "auto" },
};

const recall = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const keep = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };
const ms = (t0) => Math.round(performance.now() - t0);
// (Safari has no requestIdleCallback.)
const idle = (f) => (window.requestIdleCallback ? window.requestIdleCallback(f, { timeout: 500 }) : setTimeout(f, 50));
// Let "…" reach the screen before a long synchronous step (a hidden tab has no frames: the timer).
const paint = () => new Promise((resolve) => {
  let done = false;
  const go = () => { if (!done) { done = true; setTimeout(resolve, 0); } };
  requestAnimationFrame(go);
  setTimeout(go, 100);
});

// "tablet" (a coarse pointer, the screen's short side ≥ 700), "phone" (coarse, smaller), "desktop".
function device() {
  if (!matchMedia("(any-pointer: coarse)").matches) return "desktop";
  return Math.min(screen.width, screen.height) >= 700 ? "tablet" : "phone";
}
// The size pref of a view: the full score has its own. → { key, step (− / +: steps from the
// default, 0 = the default) }
const sizeKind = (view) => (view === "score" || view === "vr" || view === "vl" ? "score" : "piano");
function savedSize(kind) {
  const key = kind === "score" ? K.zoomScore : K.zoom, v = recall(key);
  return { key, step: /^[+-][1-8]$/.test(v || "") ? Number(v) : 0 };
}

const S = {
  gen: 0,           // bumped by every song open / hands switch: a newer one wins
  ready: false,     // a song is shown
  failed: null,     // "engine" | "song" | "nopdf" | "pdf" (a PDF only: not on this device, or it didn't open)
  pdfOnly: false,   // the song is a PDF only (not converted yet): shown in the PDF view, no notes
  song: null, title: "", rev: null, // (rev: the library's, of the MusicXML shown — a new one when it's replaced)
  P: null,          // prepare(): { doc, parts, views, facts }
  waiting: false,   // the view waits for the stage to get a size
  view: "both",
  byDefault: false, // the view is the song's default (none chosen for it): a Full score that can't draw gives way to Both
  built: new Map(), // view key → buildView() result (its XML is what Verovio loads)
  v: null,          // the shown view's buildView()
  loaded: null,     // the buildView() result Verovio holds
  st: {},           // the song's own record in resonate.play
  names: LEVELS.includes(recall(K.names)) ? recall(K.names) : "all",
  sizes: { piano: savedSize("piano"), score: savedSize("score") }, // this device's size prefs
  step: 0,          // the shown view's steps from the default (− / +; 0: the default — useSize)
  W: 0, H: 0, spread: false, sp: 0, scale: 0,
  cap: 0,           // the largest staff space the screen allows (≥ 40 across, a whole system a page)
  base: 0,          // the default's staff space before the two-systems fit (the printed density)
  auto: 0,          // the default's staff space (after its fit): what a step is taken from
  mode: "",         // how sp was chosen: "set" (− / +; a phone's piano views), "fit" / "fitted" (the default), "one" (one system a page), "two" (a phone's score), "held" (S.hold)
  hold: null,       // the layout kept while the shell's keyboard comes or goes (holdLayout): { W, H (the stage it's drawn for), from (the stage and layout it was made at), L }
  vrv: null,        // the Verovio page last set: { scale, pageWidth, pageHeight }
  pages: 0, page: 1,
  at: 0,            // written measure index the shown place is anchored to
  from: null,       // the written measure index the layout starts at (a bar step: Verovio's selection, that bar to the end), or null: the whole song
  items: [],        // decorate() items of the shown pages (heads with their facts and boxes)
  counted: new Map(), // page → notes with a head drawn (this layout)
  lgen: 0,          // layout generation: the page cache and prefetches belong to one
  mine: new Set(),  // library song ids
  t: {},            // timings (ms)
  fitLog: [],       // the two-system sizes tried for the default: [{ sp, share }] (tests)
  xml: "",          // the song's MusicXML (as catalog.js gives it: Sing's order is read from it)
  T: null,          // playtime timeline(): every note and rest at its written place (built once a song)
  Tid: null,        // id → its timeline element
  sing: undefined,  // Sing's parse: { order (written bar per played bar) | null, tempo } (null: failed)
  qs: null,         // { view, qs }: the view's onsets (written q) — the columns a stretch is picked by
  sel: null,        // the stretch picked: { q0, q1 (its last onset), end (where it stops) } in written q
  speed: 1,         // ▶'s speed (resonate.play[id].speed)
  showGen: 0,       // bumped by every drawing of the shown pages
  hear: null,       // { P, view, groups }: what ▶ can play in the view, a chip each (hearGroups)
  rhythm: ["beats", "lengths"].includes(recall(K.rhythm)) ? recall(K.rhythm) : "off", // the beat grid (v179)
  barNums: recall(K.bars) !== "off", // (v203) a number over every bar
  chords: recall(K.chords) !== "off", // chord names under the piano (the 𝄢 chord button)
  roman: recall(K.chords) === "roman", // (v195) and each chord's number in the key under its name
  cm: null,         // { P, view, list }: the view's chord moments (chordMoments) — built once a view
};
useSize();
let tk = null;            // the Verovio toolkit (one per page load)
const cache = new Map();  // page → SVG string, for the current layout only

// ---------------------------------------------------------------------------
// The song's record (resonate.play[songId]); written only into this device's own space.

function readPlay() {
  try {
    const o = JSON.parse(recall(K.play) || "{}");
    return o && typeof o === "object" && !Array.isArray(o) ? o : {};
  } catch { return {}; }
}
function writePlay(all) {
  if (spaceChanged()) return;
  keep(K.play, JSON.stringify(all));
}
// (marksMine: the marks are this page's change — editMarks made it on the stored list; else the
// stored marks stay: another tab may have made or removed some since this page read the record)
function saveState(marksMine = false) {
  clearTimeout(saveTimer);
  saveTimer = 0;
  if (!S.song || gone.has(S.song) || spaceChanged()) return;
  const all = readPlay();
  if (!marksMine && adoptMarks(all[S.song]?.marks)) marksChanged();
  if (!Object.keys(S.st).length) return;
  all[S.song] = S.st;
  writePlay(all);
}
let saveTimer = 0;
const saveSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(saveState, 1000); };
// Songs deleted while this page holds them (the shell's Delete — resonatePlay.forget —, another
// tab's, the sync's): their record is never written back — opening the next song saved the open
// one's, and a turn's saveSoon could too.
const gone = new Set();
function forget(id) {
  if (!id) return;
  gone.add(id);
  if (S.song === id) { clearTimeout(saveTimer); saveTimer = 0; S.st = {}; marksChanged(); }
}

// A song's record goes with the song (Sing's ✕ and the sync's deletion remove it). What's left —
// a song deleted in another tab while this one still wrote its record — goes here, only when the
// list can be trusted: the songs are really kept (a library that failed to open lists none) and
// their database is the one seen on the last visit (one the browser cleared starts empty; the
// sync brings its songs back under the same ids).
async function prune() {
  if (spaceChanged() || !(await persistent())) return;
  const gen = dbGen(), seen = recall(K.gen);
  if (spaceChanged()) return;
  keep(K.gen, gen);
  if (!gen || seen !== gen) return;
  const all = readPlay();
  let n = 0;
  for (const id of Object.keys(all)) if (!(id in SAMPLES) && !S.mine.has(id) && id !== S.song) { delete all[id]; n++; }
  if (n) writePlay(all);
}

// ---------------------------------------------------------------------------
// The engine: Verovio, imported in parallel with the song list and the song.

let engineP = null, engineFails = 0, vrvMake = null;
function engine() {
  return (engineP ||= (async () => {
    const t0 = performance.now();
    // (a browser keeps a failed module import for the page's life: a retry asks for a new address)
    const q = engineFails ? `?r=${engineFails}` : "";
    const [{ default: createVerovioModule }, { VerovioToolkit }] = await Promise.all([
      import(`./vendor/verovio-6.4.0/verovio-module.mjs${q}`), import(`./vendor/verovio-6.4.0/verovio.mjs${q}`)]);
    const mod = await createVerovioModule();
    const t = new VerovioToolkit(mod);
    vrvMake = () => new VerovioToolkit(mod); // (a second toolkit on the same module: the compare's)
    t.setOptions({ ...VRV, mnumInterval: S.barNums ? 1 : 0 });
    S.t.engine = ms(t0);
    tk = t;
    return t;
  })().catch((err) => { engineP = null; engineFails++; throw err; }));
}
// A PDF only, as My songs' index says — read at once, so Verovio (7 MB) isn't started for one before
// the library answers. (loadSong decides what opens: an index out of date only starts it later, or
// for nothing.)
function pdfHint(id) {
  if (!id || id in SAMPLES) return false;
  try { return !!JSON.parse(recall(K.index))?.some?.((e) => e?.id === id && e.k === "pdf"); } catch { return false; }
}

// ---------------------------------------------------------------------------
// Songs

const known = (id) => !!id && (id in SAMPLES || S.mine.has(id));

// → true when My songs could be listed.
async function fillSongs() {
  let samples = Object.entries(SAMPLES).map(([id, s]) => ({ id, title: s.title }));
  let mine = [], listed = true;
  try { ({ samples, mine } = await songChoices()); } catch (err) { console.warn("song list", err); listed = false; }
  samplesEl.replaceChildren(...samples.map((s) => new Option(s.title, s.id)));
  // (a PDF only opens as its PDF)
  mineEl.replaceChildren(...mine.map((s) => new Option(s.k === "pdf" ? `${s.title} · PDF` : s.title, s.id)));
  mineEl.hidden = !mine.length;
  if (listed) S.mine = new Set(mine.map((s) => s.id));
  if (S.song) songSel.value = S.song;
  return listed;
}

function setBusy(busy) {
  handsSel.disabled = busy || pdf.on;
  if (busy) {
    pgEl.textContent = "…";
    for (const b of [smallerBtn, biggerBtn, prevBtn, nextBtn, playBtn, marksBtn]) b.disabled = true;
    placeSelbar(); // (the stretch's controls wait for the drawing)
  }
}
function showMsg(text) {
  msgEl.textContent = text || "";
  msgEl.hidden = !text;
}
function clearPages() {
  for (const p of stage.querySelectorAll(".page")) p.remove();
  S.items = [];
}
function fail(kind, err) {
  if (err) console.warn(kind === "engine" ? "music engine" : "song", err);
  stopPlay();
  S.ready = false;
  S.failed = kind;
  renderHear();
  clearPages();
  setBusy(false);
  pgEl.textContent = "";
  showMsg(FAILS[kind] || "Couldn't open this song.");
  placeSelbar();
}
const FAILS = {
  engine: "Couldn't load the music — check the connection.",
  nopdf: "This song's PDF isn't on this device — sign in with sync on to get it.",
  pdf: "Couldn't open the PDF.",
};

async function open(id) {
  const gen = ++S.gen;
  if (S.song && S.song !== id) { saveState(); songClosed(); }
  clearPeek();
  stopPlay();
  if (S.song !== id) popClose(); // (the same song again — its key changed: the panel stays)
  fingReset(id); // (this song's fingering: none yet — worked out, or read, once it's shown)
  S.pdfOnly = false;
  bar.toggleAttribute("data-pdfonly", pdfHint(id)); // (the bar as it will be: no flash of the notes' controls)
  if (pdf.on) pdfOff();
  pdf.has = false;
  pdf.pages = 0; // (the last song's PDF's: this one's are counted when it opens)
  pdfBtn.hidden = true;
  againButton();
  pmap = null; // (where its bars are on its PDF: read again — the song may have been read again)
  S.ready = false;
  S.failed = null;
  S.page = 1; // (the last song's pages: not this one's)
  S.pages = 0;
  S.song = id;
  S.title = "";
  S.rev = null;
  S.P = null;
  S.v = null;
  S.built = new Map();
  S.xml = "";
  S.unf = null; // (the sung view: unfoldxml.js)
  S.written = "";
  S.sungOk = undefined;
  S.shift = 0; // (the key: semitones the Score is moved by — Sing's key when it applies to the score)
  S.comp = null; // (a song made here: its text — composer.js — and ✎ shown)
  if (ED && ED.id !== id) endEdit();
  editBtn.hidden = true;
  S.T = S.Tid = S.qs = S.sel = null;
  S.sing = undefined;
  S.hold = null;
  renderHear();
  placeSelbar();
  S.st = readPlay()[id] || {};
  if (!S.st || typeof S.st !== "object") S.st = {};
  closeMarks();
  const mk = cleanMarks(S.st.marks);
  if (mk.length) S.st.marks = mk; else delete S.st.marks;
  listButton(); // (before the layout: the bar's height is final when the music is laid out)
  S.speed = SPEEDS.includes(S.st.speed) ? S.st.speed : 1;
  speedSel.value = String(S.speed);
  S.at = Number.isInteger(S.st.at) && S.st.at >= 0 ? S.st.at : 0;
  // (a song opened for the first time starts at the level chosen last, and keeps it: a level
  // chosen later on another song leaves this one alone)
  const last = recall(K.names);
  setNames(LEVELS.includes(S.st.names) ? S.st.names : LEVELS.includes(last) ? last : "all");
  const pinned = !LEVELS.includes(S.st.names);
  if (pinned) S.st.names = S.names;
  songSel.value = id;
  handsSel.hidden = true;
  showMsg("");
  clearPages();
  setBusy(true);
  const t0 = performance.now();
  if (!pdfHint(id)) engine().catch(() => {}); // (started at load; a failed one is tried again)
  let song;
  try { song = await loadSong(id); } catch (err) { if (gen === S.gen) fail("song", err); return; }
  if (gen !== S.gen) return;
  if (!song) {
    if (id !== FIRST) return open(FIRST);
    return fail("song");
  }
  S.t.song = ms(t0);
  S.title = song.title;
  S.rev = song.rev ?? null;
  F.stored = song.fing || null;
  if (song.pdfOnly || typeof song.xml !== "string") return openPdf(id, gen, t0, pinned);
  delete bar.dataset.pdfonly; // (converted since the index said otherwise: before the layout)
  // (the sung view — repeats written out, each pass with its own words: unfoldxml.js — when chosen
  // for this song and it has repeats or jumps to write out)
  S.written = song.xml;
  S.comp = readSource(song.xml);
  editBtn.hidden = !S.comp;
  S.unf = S.st.sung && !S.comp ? sungXml(song.xml) : null;
  if (S.st.sung && !S.unf) delete S.st.sung;
  S.sungOk = S.unf ? true : undefined;
  S.wkey = writtenKey(song.xml);
  S.xml = keyed(S.unf ? S.unf.xml : song.xml, id);
  pdfCheck(id, song.source);
  await paint();
  if (gen !== S.gen) return;
  try {
    const t1 = performance.now();
    S.P = prepare(S.xml);
    S.t.prep = ms(t1);
  } catch (err) { return fail("song", err); }
  const views = S.P.views;
  // (the view chosen for this song last, else the Full score — the tune with its words over the
  // piano, as printed — when the song has one, else Both)
  S.view = S.st.view in views ? S.st.view : "score" in views ? "score" : "both";
  S.byDefault = !(S.st.view in views);
  viewMenu();
  showOffer(); // (before the layout: the bar's height is final when the music is laid out)
  try { await engine(); } catch (err) { if (gen === S.gen) fail("engine", err); return; }
  if (gen !== S.gen) return;
  await loadView(gen);
  if (gen !== S.gen || !S.ready) return;
  S.t.open = ms(t0);
  songShown();
  if (S.comp && !ED) {
    // (a new song, or a tab put away while editing — iOS reloads a discarded tab: edit mode back, v164)
    let want = null;
    try { want = sessionStorage.getItem(EDIT_KEY); } catch {}
    if (!want) try { const l = JSON.parse(localStorage.getItem(EDIT_KEY) || "null"); if (l && Date.now() - l.at < 12 * 3600e3) want = l.id; } catch {}
    if (want === id) { try { sessionStorage.removeItem(EDIT_KEY); localStorage.removeItem(EDIT_KEY); } catch {} startEdit(); }
  }
  if (!ac) idle(() => { if (!ac) warmAudio(); }); // (the piano ready for the first press)
  // (what ▶ needs, read while the page waits for a hand: the timeline, Sing's order)
  idle(() => {
    if (S.song !== id || !S.P) return;
    songTime();
    songSing();
    if (S.sungOk === undefined) { S.sungOk = !!songSing()?.order; if (S.sungOk) viewMenu(); }
  });
}

// The view menu: the song's views, then — for a song with repeats or jumps (D.S., To Coda) — how
// they're shown: As printed (the default) or As sung (written out, each pass with its own words:
// unfoldxml.js), kept with the song (resonate.play[id].sung). The view's name says "· sung" then.
function viewMenu() {
  if (!S.P) return;
  const views = S.P.views;
  const tag = (k) => (k !== S.view ? "" : (S.unf ? " · sung" : "") + (S.shift ? ` · ${keyLabel(S.shift)}` : ""));
  const opts = Object.keys(views).map((k) => new Option((VIEW_LABELS[k] || k) + tag(k), k));
  if (S.sungOk) {
    const g = document.createElement("optgroup");
    g.label = "Repeats";
    g.append(new Option((S.unf ? "" : "✓ ") + "As printed", "order:printed"), new Option((S.unf ? "✓ " : "") + "As sung", "order:sung"));
    opts.push(g);
  }
  // The key (Sing's, per song: resonate.sing.keys): the Score in it when it applies to the whole
  // score (resonate.play[id].keyAll), else as printed — Sing alone sings it.
  const sk = scoreShift(singKeys()[S.song]);
  const g = document.createElement("optgroup");
  g.label = "Key";
  for (let s = -6; s <= 6; s++) g.append(new Option((s === S.shift ? "✓ " : "") + (s ? `${s > 0 ? "+" : "−"}${Math.abs(s)} ` : "") + keyLabel(s, true), `key:${s}`));
  const a = document.createElement("optgroup");
  a.label = "Key applies to";
  const all = S.st.keyLink !== false;
  a.append(new Option((all ? "" : "✓ ") + "Singing only" + (!all && sk ? ` (${keyLabel(sk)})` : ""), "keyto:sing"), new Option((all ? "✓ " : "") + "Singing and score", "keyto:all"));
  opts.push(g, a);
  // Corrections (v161, corrections.js): bars an assistant corrected — shown or hidden (the song as
  // converted); stale ones (the song converted again since) named, for the assistant to check.
  const cr = corrReport(S.song);
  if (cr) {
    const c = document.createElement("optgroup");
    c.label = `Corrections · ${cr.n}`;
    c.append(new Option((cr.hidden ? "" : "✓ ") + "Shown", "corr:on"), new Option((cr.hidden ? "✓ " : "") + "Hidden", "corr:off"));
    if (cr.stale) { const o = new Option(`${cr.stale} to recheck — ask your assistant`, "corr:stale"); o.disabled = true; c.append(o); }
    // (v189: each corrected bar — a pick turns to it and opens its card)
    const seen = new Set();
    for (const it of [...cr.applied].sort((x, y) => barNumbers().indexOf(x.measure) - barNumbers().indexOf(y.measure))) {
      if (seen.has(it.measure)) continue;
      seen.add(it.measure);
      const why = (it.why || "").length > 38 ? `${it.why.slice(0, 37)}…` : it.why || "";
      c.append(new Option(`Bar ${it.measure} · ${partName(it.part)}${why ? ` — ${why}` : ""}`, `corrgo:${it.measure}`));
    }
    opts.push(c);
  }
  handsSel.replaceChildren(...opts);
  handsSel.value = S.view;
  handsSel.hidden = false;
  keyBtn.hidden = viewBtn.hidden = false;
  renderPop();
}
// The song's written key ({ fifths, minor } from its first <key>) and a key's name s semitones away
const singKeysKey = "resonate.sing.keys";
function singKeys() { try { const o = JSON.parse(recall(singKeysKey) || "{}"); return o && typeof o === "object" ? o : {}; } catch { return {}; } }
// (v210) the key where the singing starts — an intro in another key (Merry Little Christmas: two bars
// in A♭, then the song in A) isn't the song's key; intro = the first key when it differs
function writtenKey(xml) {
  const clamp = (f) => Math.max(-7, Math.min(7, f));
  try {
    const d = new DOMParser().parseFromString(xml || "", "application/xml");
    const mel = pickMelody(d.documentElement);
    if (mel?.part) {
      let first = null, cur = null;
      const read = (k) => ({ fifths: clamp(Number(k.querySelector("fifths")?.textContent) || 0), minor: k.querySelector("mode")?.textContent.trim() === "minor" });
      out: for (const m of mel.part.querySelectorAll(":scope > measure")) {
        for (const el of m.children) {
          if (el.nodeName === "attributes") { const k = el.querySelector("key"); if (k) { cur = read(k); first ??= cur; } }
          else if (el.nodeName === "note" && el.querySelector(":scope > pitch") && (el.querySelector(":scope > voice")?.textContent.trim() || "1") === mel.voice) break out;
        }
      }
      if (cur) return { ...cur, intro: first && first.fifths !== cur.fifths ? first : null };
    }
  } catch {}
  const m = /<key\b[^>]*>([\s\S]*?)<\/key>/.exec(xml || "");
  const f = m ? Number((/<fifths>\s*(-?\d+)/.exec(m[1]) || [])[1]) || 0 : 0;
  return { fifths: clamp(f), minor: !!m && /<mode>\s*minor/.test(m[1]), intro: null };
}
const keyMinor = () => (S.wkey?.minor || !!songSing()?.minor);
function keyLabel(s, menu = false) {
  const w = S.wkey || { fifths: 0, minor: false };
  const name = keyName(s ? transposeKey(w.fifths, s).fifths : w.fifths, keyMinor());
  return menu && !s ? `As written · ${name}` : name;
}
// "C major" — the key s semitones from the song's, in words
const keyWordsAt = (s) => { const w = S.wkey || { fifths: 0 }; return keyWords(s ? transposeKey(w.fifths, s).fifths : w.fifths, keyMinor()); };
// (v200) Two keys: Sing's (the sung parts: resonate.sing.keys, per song) and the Score's (every
// other part). Linked by default — the Score in Sing's key; unlinked, the Score's own
// (resonate.play[id].keyLink false + pianoKey, −5…+6). The octave is the singer's: the Score shows
// the key folded into −5…+6 (scoreShift).
function keyed(xml, id) {
  const v = scoreShift(singKeys()[id]);
  S.vshift = v;
  S.shift = S.st.keyLink === false ? fold(S.st.pianoKey || 0) : v;
  S.vparts = S.shift !== v ? sungIds(new DOMParser().parseFromString(xml, "application/xml")) : [];
  return transposeXml(xml, S.shift, v);
}
const shiftOf = (part) => (S.vparts?.includes(part) ? S.vshift : S.shift) || 0;
const wantShifts = () => { const v = scoreShift(singKeys()[S.song]); return [S.st.keyLink === false ? fold(S.st.pianoKey || 0) : v, v]; };
function writeSingKey(id, next) {
  const keys = singKeys();
  if (next === 0 || next == null) delete keys[id]; else keys[id] = next;
  if (spaceChanged()) return;
  keep(singKeysKey, JSON.stringify(keys));
  ownKey = true;
  try { window.dispatchEvent(new CustomEvent("resonate:data", { detail: { what: "settings", key: singKeysKey } })); } catch {}
  ownKey = false;
  try { window.dispatchEvent(new CustomEvent("resonate:remote", { detail: { state: [id], local: true } })); } catch {} // (Sing, open beside it in the shell, follows)
}
// The Score opened again when its keys changed, at the same place
function rekey() {
  delete S.st.keyAll;
  saveState();
  const [p, v] = wantShifts();
  if (p === S.shift && v === (S.vshift || 0)) { viewMenu(); renderPop(); return; }
  S.st.at = S.at;
  S.st.view = S.view;
  saveState();
  open(S.song);
}
function stepSing(d) {
  const id = S.song, keys = singKeys();
  if (!id) return;
  writeSingKey(id, d === null ? 0 : keyFor(keys[id], fold(scoreShift(keys[id]) + d)));
  rekey();
}
function stepScore(d) {
  if (S.st.keyLink !== false) return stepSing(d);
  S.st.pianoKey = fold((S.st.pianoKey || 0) + d);
  rekey();
}
function setLink(on) {
  if (on) { delete S.st.keyLink; delete S.st.pianoKey; }
  else { S.st.keyLink = false; S.st.pianoKey = S.shift || 0; }
  rekey();
}
// (the old menu's key options, kept for its callers: a key = Sing's, linked; "singing only" =
// unlinked with the Score as written)
function setKey(v) {
  if (!S.P || !S.song) return viewMenu();
  if (v.startsWith("key:")) { writeSingKey(S.song, keyFor(singKeys()[S.song], Number(v.slice(4)))); delete S.st.keyLink; delete S.st.pianoKey; }
  else if (v === "keyto:all") { delete S.st.keyLink; delete S.st.pianoKey; }
  else { S.st.keyLink = false; S.st.pianoKey = 0; }
  rekey();
}
// Sing's key changed (here — the shell — or in another tab): the score follows when linked
function keyChanged() {
  if (!S.song || !S.P) return;
  const [p, v] = wantShifts();
  if (p === S.shift && v === (S.vshift || 0)) { viewMenu(); renderPop(); return; }
  S.st.at = S.at;
  S.st.view = S.view;
  saveState();
  open(S.song);
}
let ownKey = false;
window.addEventListener("resonate:data", (e) => { if (e.detail?.key === singKeysKey && !ownKey) setTimeout(keyChanged, 0); });
addEventListener("storage", (e) => { if (e.key === singKeysKey) keyChanged(); });
// As sung / as printed: the song opened again in the other form, at the same place (the written bar
// shown first ↔ its first time played).
function setSung(on) {
  if (!S.P || !S.song || !!S.unf === on) { viewMenu(); return; }
  if (on) {
    const u = sungXml(S.written);
    if (!u) { S.sungOk = false; viewMenu(); return; }
    const k = u.origin.indexOf(S.at);
    S.st.at = k >= 0 ? k : 0;
    S.st.sung = true;
  } else {
    S.st.at = S.unf.origin[S.at] ?? 0;
    delete S.st.sung;
  }
  S.st.view = S.view;
  saveState();
  open(S.song);
}

// A PDF only (not converted yet: docs/LIBRARY.md): its pages in the PDF view, no notes — nothing that
// needs them shows (#bar[data-pdfonly]), the keyboard stays under the pages, ⟳ reads Convert. With no
// PDF on this device (a song another device added, its PDF not here yet) it says so.
async function openPdf(id, gen, t0, pinned) {
  S.pdfOnly = true;
  bar.dataset.pdfonly = "";
  listButton();
  if (pinned) delete S.st.names; // (a level is pinned when the song's notes first show, not its PDF)
  hideOffer();
  againButton();
  dock();
  drawKeys(); // (its range: C3–B5 — no notes to take it from)
  let has = false;
  try { has = (await listPdfIds()).includes(id); } catch {}
  if (gen !== S.gen) return;
  if (!has) { // (v198: not here yet — the sync hadn't got to it: fetched now, said meanwhile)
    showMsg("Getting the PDF…");
    has = await cloudPdf(id);
    if (gen !== S.gen) return;
    showMsg("");
  }
  pdf.has = has;
  if (!has) return fail("nopdf");
  setBusy(false);
  await pdfOn();
  if (gen !== S.gen || !pdf.on) return;
  S.t.open = ms(t0);
  holdWake();
  if (!ac) idle(() => { if (!ac) warmAudio(); }); // (the piano ready for the first key)
}

// Load the current view into Verovio (its MusicXML built once per song) and show the anchor's page.
async function loadView(gen, keep = null) {
  let v = S.built.get(S.view);
  if (!v) {
    try {
      const t = performance.now();
      v = buildView(S.P.doc, S.P.views[S.view]);
      S.t.build = ms(t);
    } catch (err) { return viewFailed(err); }
    S.built.set(S.view, v);
  }
  S.v = v;
  S.waiting = false;
  S.hold = null; // (another view or song: laid out for the stage)
  useSize();
  setBusy(true);
  await paint();
  if (gen !== S.gen) return;
  const L = measure();
  if (!L) { S.waiting = true; return; } // no stage yet: the resize observer loads it
  setPageSize(L);
  const t = performance.now();
  let ok = false;
  // (a B♭ clarinet's or a horn's part at the pitch a pianist plays — only where a part transposes:
  // the option moves positioned rests in any score, Songbird's bass rests into the gap above)
  const score = S.P.views[S.view]?.kind === "score";
  const tr = /<transpose\b/.test(v.xml);
  // (the MEI below is already at sounding pitch: loaded without transposing again)
  tk.setOptions({ transposeToSoundingPitch: tr && !v.mei, breaks: "auto", ...(score ? CONDENSE.score : CONDENSE.other) });
  S.evenK = 0;
  S.kept = false;
  S.from = null; // (loading data drops Verovio's selection: the whole song)
  try {
    ok = tk.loadData(v.mei || v.xml);
    // The full score's endings once, over the top staff, as printed: Verovio draws an ending over
    // the first staff of every staff group (the voice's, the piano's, an accordion's) unless the
    // score definition says ending.rend="top", which MusicXML can't say — so a full score with
    // endings goes through MEI once (~5–20 ms out, MEI loads faster than MusicXML; ids kept). With
    // a transposing part the MEI is at sounding pitch (Verovio drops trans.* once it has
    // transposed): it's loaded with transposing off.
    if (ok && score && !v.mei && /<ending\b/.test(v.xml)) {
      let mei = null;
      try { mei = tk.getMEI().replace(/<scoreDef\b/, '<scoreDef ending.rend="top"'); } catch {}
      if (mei) tk.setOptions({ transposeToSoundingPitch: false });
      if (mei && tk.loadData(mei)) v.mei = mei;
      else { tk.setOptions({ transposeToSoundingPitch: tr }); ok = tk.loadData(v.xml); }
    }
  } catch (err) { console.warn("loadData", err); }
  S.t.data = ms(t);
  S.loaded = ok ? v : null;
  if (!ok || !tk.getPageCount()) return viewFailed();
  return placed(keepBreaks(evenLines(settle(L)), keep));
}
// (v172) A song written here: the same number of bars on every line. Verovio's own breaks are
// cautious — the first line carries the clef and the time, so a phone showed bar 1 alone, full
// width, then bars 2–3 half as wide: the same notes at two sizes. Laid out again with a line break
// every k bars (Verovio's "line": the breaks given, the pages its own). Songs from a PDF keep
// Verovio's breaks.
function evenLines(L) {
  S.evenK = 0;
  if (!S.comp || !S.loaded || S.loaded.mei) return L;
  const lines = () => { try { return tk.getMEI({ scoreBased: false }).split(/<system\b/).slice(1).map((x) => (x.match(/<measure\b/g) || []).length); } catch { return []; } };
  // How many bars a line holds comes from a skeleton of the view — the same parts, staves, clefs,
  // key and time, every bar a beat's rests, 24 bars — laid out at this size: never from the notes,
  // so writing (a paste, a dense bar) never changes the lines (the owner: "like typing a word in a
  // doc and seeing less pages as a result"). The first line carries the clef and the time.
  tk.setOptions({ breaks: "auto" });
  let c = [];
  if (tk.loadData(skeletonXml(S.loaded.xml, 24))) c = lines();
  const k = c.length > 2 ? Math.max(...c.slice(1, -1)) : Math.max(1, ...c.slice(1), c.length === 1 ? c[0] : 1);
  tk.setOptions({ breaks: "line" });
  if (tk.loadData(withLines(S.loaded.xml, k))) { S.evenK = k; return L; }
  tk.setOptions({ breaks: "auto" });
  tk.loadData(S.loaded.xml);
  return L;
}
// The view with its notes gone: per part, the attributes and prints kept, each staff a rest per
// beat, `min` bars at least (the last repeated), no ids.
function skeletonXml(xml, min) {
  const TYPE = { 1: "whole", 2: "half", 4: "quarter", 8: "eighth", 16: "16th", 32: "32nd" };
  return xml.replace(/<part((?:\s[^>]*)?)>([\s\S]*?)<\/part>/g, (all, pa, body) => {
    let div = 1, staves = 1, beats = 4, type = 4;
    const ms = body.match(/<measure\b[\s\S]*?<\/measure>/g) || [];
    const out = [];
    const bar = (n, keep) => {
      const d = (div * 4) / type;
      let x = `<measure number="${n}">${keep}`;
      for (let st = 1; st <= staves; st++) {
        if (st > 1) x += `<backup><duration>${d * beats}</duration></backup>`;
        for (let b = 0; b < beats; b++) x += `<note><rest/><duration>${d}</duration><voice>${st}</voice><type>${TYPE[type] || "quarter"}</type><staff>${st}</staff></note>`;
      }
      return x + "</measure>";
    };
    ms.forEach((m, i) => {
      const at = (m.match(/<attributes>[\s\S]*?<\/attributes>/g) || []).join("");
      const pr = (m.match(/<print\b[^>]*\/>|<print\b[\s\S]*?<\/print>/g) || []).filter((p) => !/new-system|new-page/.test(p)).join("");
      const num = (t) => { const r = new RegExp(`<${t}>(\\d+)</${t}>`).exec(at); return r ? Number(r[1]) : 0; };
      div = num("divisions") || div; staves = num("staves") || staves; beats = num("beats") || beats; type = num("beat-type") || type;
      out.push(bar(i + 1, pr + at));
    });
    for (let n = out.length + 1; n <= min; n++) out.push(bar(n, ""));
    return `<part${pa}>${out.join("")}</part>`;
  }).replace(/(<(?:note|measure|rest|direction)\b[^>]*) id="[^"]*"/g, "$1");
}
// (v192) Original ⇄ Corrected on a correction's card keeps every line and page where it was (the owner:
// the flip re-laid the whole song — 33 / 38 pages became 34 / 39, the bar on a line of its own): the
// system and page starts read off the layout before it (`systemStarts`, measure ids), and the new
// data laid out with exactly those breaks (Verovio's "encoded"). A rotation or − / + lets Verovio
// break again (`relayout`).
function systemStarts() {
  if (!tk || S.from != null || S.evenK) return null;
  let mei;
  try { mei = tk.getMEI({ scoreBased: false }); } catch { return null; }
  const out = [];
  mei.split(/<page\b/).slice(1).forEach((pg, p) => {
    pg.split(/<system\b/).slice(1).forEach((sy, s) => {
      const id = /<measure\b[^>]*\bxml:id="([^"]+)"/.exec(sy)?.[1];
      if (id && (p || s)) out.push({ id, page: s === 0 });
    });
  });
  return out.length ? out : null;
}
// The view's data (MusicXML, or the full score's MEI) with only these breaks; null when a start isn't found.
function withBreaks(data, keep) {
  const at = new Map(keep.map((k) => [k.id, k.page]));
  if (!/<score-partwise\b/.test(data)) {
    let found = 0;
    const out = data.replace(/<(?:sb|pb)\b[^>]*\/>/g, "").replace(/<measure\b[^>]*\bxml:id="([^"]+)"/g, (m, id) => {
      if (!at.has(id)) return m;
      found++;
      return (at.get(id) ? "<pb/>" : "<sb/>") + m;
    });
    return found === at.size ? out : null;
  }
  const first = /<part(?:\s[^>]*)?>[\s\S]*?<\/part>/.exec(data)?.[0] || "";
  const idx = new Map();
  let i = 0;
  for (const m of first.matchAll(/<measure\b[^>]*>/g)) {
    const id = /\bid="([^"]+)"/.exec(m[0])?.[1];
    if (id && at.has(id)) idx.set(i, at.get(id));
    i++;
  }
  if (idx.size !== at.size) return null;
  return data.replace(/\bnew-(system|page)="yes"/g, 'new-$1="no"').replace(/<part(?:\s[^>]*)?>[\s\S]*?<\/part>/g, (part) => {
    let j = 0;
    return part.replace(/<measure\b[^>]*>/g, (m) => {
      const k = j++;
      return idx.has(k) ? m + `<print new-${idx.get(k) ? "page" : "system"}="yes"/>` : m;
    });
  });
}
function keepBreaks(L, keep) {
  if (!keep || S.evenK || !S.loaded) return L;
  const src = S.loaded.mei || S.loaded.xml, data = withBreaks(src, keep);
  if (!data) return L;
  tk.setOptions({ breaks: "encoded" });
  try { if (tk.loadData(data)) { S.kept = true; return L; } } catch (err) { console.warn("keepBreaks", err); }
  tk.setOptions({ breaks: "auto" });
  tk.loadData(src);
  return L;
}
const withLines = (xml, k) => xml.replace(/<part(?:\s[^>]*)?>[\s\S]*?<\/part>/g, (part) => {
  let i = 0;
  return part.replace(/<measure\b[^>]*>/g, (m) => (i++ % k === 0 && i > 1 ? m + '<print new-system="yes"/>' : m));
});
// A view that doesn't draw: the song says so — unless it's the Full score a song opened at by
// default (no view chosen for it), which gives way to Both, the view songs opened at before.
function viewFailed(err) {
  if (S.byDefault && S.view !== "both" && S.P?.views.both) {
    if (err) console.warn("view", err);
    S.byDefault = false;
    S.view = handsSel.value = "both";
    viewMenu();
    return loadView(S.gen);
  }
  return fail("song", err);
}

// The shown view's size pref: S.step (steps from the default; 0: the default).
function useSize() {
  S.step = S.sizes[sizeKind(S.view)].step;
}

// Systems' heights in staff spaces, measured on the owner's songs (laid out unjustified, the page
// margins in). The tallest, which a page must hold: 12 a staff in a piano view; a full score's
// 3 staves SCORE_SYS, SCORE_STAFF less for a staff less and SCORE_EXTRA more for each staff beyond
// (the accordion's system, 53 — at 7.5 Piano Man's ran off the foot of the page). Two systems,
// for the default's fit (twoNeed, about the 3rd quartile; the fit checks the real layout): voice +
// piano 61–73 (Songbird's dynamics and hairpins 78), with the accordion 81–93, a hymn or a tune in
// the piano 52–63, a grand staff 38–57, one staff 24–43.
const SCORE_SYS = 38, SCORE_STAFF = 7.5, SCORE_EXTRA = 15;
function tallest(plan) {
  const staves = plan?.staves || 1;
  if (plan?.kind !== "score") return 12 * staves;
  return SCORE_SYS + (staves > 3 ? SCORE_EXTRA : SCORE_STAFF) * (staves - 3);
}
// (a sparse part's staff shows in a few systems only — condensed out of the rest: two systems of
// the staves most show, plan.common; tallest keeps every staff, a page must hold the first system)
function twoNeed(plan) {
  const staves = plan?.common || plan?.staves || 1;
  if (plan?.kind === "score") return 70 + (staves > 3 ? 15 : 8) * (staves - 3);
  return staves > 1 ? 50 : 36;
}
const scaleOf = (sp) => Math.max(5, Math.round(sp / 0.18)); // (Verovio's scale: a whole percent)

// The page size for the stage: the default (none chosen) — on a tablet the printed page's density
// across the stage's width (PAPER), on a desktop the same within DESK, then two systems a page
// where the stage allows (fit — in landscape); a phone, or a tablet window narrower than TABLET_W,
// shows what fits (phoneSize, v78's rules) — or S.step steps from it (stepped: − / +), as two pages
// side by side when each still holds SPREAD staff spaces (zoomed well out, in landscape). Always
// ≥ 40 staff spaces across a system and a whole system on a page (S.cap).
// single: no spread (a view that fits on one page is laid out at the stage's full width).
// → { W, H, spread, pw (page width), cap, sp, scale, mode ("fit" | "fitted" | "set" | the phone's
//   "two" / "one"), base (the default before the fit), auto (stepped: the default's size) }
// The stage's inner size (px, floored).
function stageSize() {
  const cs = getComputedStyle(stage);
  return {
    W: Math.floor(stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)),
    H: Math.floor(stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)),
  };
}
function measure(single = false) {
  const { W, H } = stageSize();
  if (W < 60 || H < 60 || !S.P) return null;
  if (S.hold && Math.abs(W - S.hold.W) < 2 && Math.abs(H - S.hold.H) < 2) return S.hold.L; // (the stage it's held for)
  const plan = S.P.views[S.view];
  const cap = Math.min(W / 40, H / tallest(plan));
  const at = (sp, mode, more) => ({ W, H, spread: false, pw: W, cap, sp, scale: scaleOf(sp), mode, base: sp, ...more });
  const dev = device();
  // (the one-page shell lays the Score out in a region of the window: a Split View is the window's
  // width there, not the region's — an iPad's landscape column keeps the tablet's rules)
  const narrow = (window.resonatePlay?.region ? document.documentElement.clientWidth : W) < TABLET_W;
  let L;
  if (dev === "phone" || (dev === "tablet" && narrow)) L = phoneSize(plan, at, W, H, cap);
  else {
    const paper = W / PAPER;
    const base = Math.min(cap, dev === "tablet" ? Math.max(MIN_SP, paper) : Math.min(DESK[1], Math.max(DESK[0], paper)));
    // (a page size this view was already fitted to: laid out once — a rotation back)
    const hit = S.v?.fit?.get(fitKey(W, H));
    L = hit ? at(hit.sp, "fitted", { base }) : at(base, "fit", { base });
  }
  // (a step from the default needs the default's size: known unless it's still to be fitted)
  return S.step && !needsFit(L) ? stepped(L, single) : L;
}
// The default still to be checked on the layout (fit, phoneFit).
function needsFit(L) {
  if (L.mode === "two") return true;
  return L.mode === "fit" && L.H / L.sp < 1.3 * twoNeed(S.P.views[S.view]);
}
// S.step steps from the default L (laid out, fitted): ×STEP a step, ≥ MIN_SP, ≤ the cap — a spread
// when zoomed out in landscape so far that each half holds SPREAD staff spaces.
function stepped(L, single = false) {
  if (!S.step || L.stepped) return L;
  const want = Math.max(MIN_SP, L.sp * STEP ** S.step);
  const spread = !single && S.step < 0 && L.W > L.H && L.W / 2 / want >= SPREAD;
  const pw = spread ? Math.floor(L.W / 2) : L.W;
  const cap = Math.min(pw / 40, L.H / tallest(S.P.views[S.view]));
  const sp = Math.min(want, cap);
  return { W: L.W, H: L.H, spread, pw, cap, sp, scale: scaleOf(sp), mode: "set", base: L.base, auto: L.sp, stepped: true };
}
// After a layout at L (measure): the default's fit, then the step from it — laid out again when
// the step changes the page.
function settle(L, single = false) {
  L = fit(L);
  const s = stepped(L, single);
  if (s !== L && (s.scale !== L.scale || s.pw !== L.pw)) {
    setPageSize(s);
    tk.redoLayout();
  }
  return s;
}

// A phone (v78's rules, unchanged): PHONE as far as the screen allows; the full score two systems a
// page where that leaves ≥ SCORE_MIN px a staff space (checked on the layout: phoneFit), else one
// as large as fits — or, where one would leave a third of the page blank, two smaller (checked too).
const V78 = [7, 8, 9.5, 11, 12.5, 14, 16, 18, 20, 23], SCORE_OPT = 34, SCORE_MIN = 9.5;
function phoneSize(plan, at, pw, H, cap) {
  const c = Math.min(PHONE, cap);
  if (plan?.kind !== "score") return at(c, "set");
  const more = (plan.staves > 3 ? SCORE_EXTRA : SCORE_STAFF) * (plan.staves - 3);
  const opt = SCORE_OPT + Math.min(0, more), typ = SCORE_SYS + Math.min(0, more);
  const one = Math.min(c, stepDown(H / tallest(plan), V78)), two = Math.min(c, stepDown(H / (2 * opt), V78));
  const hit = S.v?.fit?.get(fitKey(pw, H));
  const L = two >= SCORE_MIN - 0.01 || one * typ < (2 / 3) * H ? at(two, "two", { one, typ }) : at(one, "one");
  return hit && L.mode === "two" ? at(hit.sp, "fitted") : L;
}

const fitKey = (pw, H) => pw + "x" + H;
// The default's two systems a page, checked on the layout just made: Verovio's page-based MEI lists
// each page's systems (~15 ms; no check where two fit with room to spare — in portrait). From the
// estimate (twoNeed) down by FIT_STEP while fewer than 3 pages in 4 (the last aside) hold two, not
// under the floor (FIT_FLOOR); else one system a page at the default. → the layout kept.
function fit(L) {
  S.fitLog = [];
  if (L.mode === "two") return phoneFit(L);
  if (L.mode !== "fit") return L;
  const need = twoNeed(S.P.views[S.view]);
  if (L.H / L.sp >= 1.3 * need) return L;
  const t = performance.now();
  const kb = dockEl.hidden ? shellKeys()?.height?.() || 0 : dockEl.offsetHeight, room = L.H / (L.H + kb); // (the keyboard's share of the height — the one-page shell's Piano there)
  const floor = room * (device() === "tablet" ? Math.min(L.base, FIT_FLOOR.tablet * Math.min(screen.width, screen.height) / PAPER) : FIT_FLOOR.desktop * L.base);
  let sp = Math.max(floor, Math.min(L.sp, L.H / need));
  for (let i = 0; i < 8; i++) {
    if (scaleOf(sp) !== L.scale) {
      L = { ...L, sp, scale: scaleOf(sp) };
      setPageSize(L);
      tk.redoLayout();
    } else L = { ...L, sp };
    const share = twoShare();
    S.fitLog.push({ sp: Math.round(L.sp * 100) / 100, share: Math.round(share * 100) / 100 });
    if (share >= 0.75) break;
    if (sp <= floor + 0.01) {
      // (two don't fit even a little smaller: one a page, at the printed density)
      if (L.scale !== scaleOf(L.base)) {
        L = { ...L, sp: L.base, scale: scaleOf(L.base) };
        setPageSize(L);
        tk.redoLayout();
      }
      L = { ...L, sp: L.base, mode: "one" };
      break;
    }
    sp = Math.max(floor, sp * FIT_STEP);
  }
  return remember(L, t);
}
// v78's full-score fit on a phone: stepped down while fewer than 3 pages in 4 hold two systems,
// not under SCORE_MIN; then one system a page — or, where one would leave a third of the page
// blank, two at the next size down.
function phoneFit(L) {
  const t = performance.now();
  for (;;) {
    const share = twoShare();
    S.fitLog.push({ sp: L.sp, share: Math.round(share * 100) / 100 });
    if (share >= 0.75) break;
    const next = [...V78].reverse().find((s) => s < L.sp - 0.01);
    const sp = next >= SCORE_MIN - 0.01 ? next : L.one * L.typ < (2 / 3) * L.H && next ? next : L.one;
    L = { ...L, sp, scale: scaleOf(sp), mode: next >= SCORE_MIN - 0.01 ? "two" : "one" };
    setPageSize(L);
    tk.redoLayout();
    if (L.mode !== "two") break;
  }
  return remember(L, t);
}
// (remembered for this view and page size: a rotation back lays out once — Piano Man's landscape
// tried three sizes, ~0.4 s, on every rotation)
function remember(L, t) {
  S.t.fit = ms(t);
  if (S.v) (S.v.fit ||= new Map()).set(fitKey(L.pw, L.H), { sp: L.sp });
  return L;
}
// The share of pages (the last aside) holding two systems or more.
function twoShare() {
  let mei;
  try { mei = tk.getMEI({ scoreBased: false }); } catch { return 1; }
  const per = mei.split(/<page\b/).slice(1).map((p) => (p.match(/<system\b/g) || []).length);
  const judged = per.length > 1 ? per.slice(0, -1) : per;
  return judged.length ? judged.filter((n) => n >= 2).length / judged.length : 1;
}
function setPageSize(L) {
  // (floored: the drawing never comes out a pixel larger than the stage; a held layout keeps its
  // Verovio page — the same systems on the same pages — drawn at a smaller scale)
  const o = { scale: L.scale, pageWidth: L.vw ?? Math.floor((L.pw * 100) / L.scale), pageHeight: L.vh ?? Math.floor((L.H * 100) / L.scale) };
  tk.setOptions(o);
  S.vrv = o;
}

// After a layout: pages, the anchor's page (odd in a spread), show.
function placed(L) {
  if (L.spread && tk.getPageCount() === 1) {
    // (one page: no spread — the stage's full width, not a narrow column in its middle)
    L = measure(true) || { ...L, spread: false, pw: L.W };
    setPageSize(L);
    tk.redoLayout();
    L = settle(L, true);
  }
  S.W = L.W; S.H = L.H; S.spread = L.spread; S.sp = L.sp; S.cap = L.cap; S.base = L.base; S.scale = L.scale; S.mode = L.mode;
  S.auto = L.auto ?? L.sp;
  cache.clear();
  PB.pageOf = new Map(); // (the bars' pages: this layout's)
  PB.musicPage = 0;
  S.counted = new Map();
  S.lgen++;
  S.pages = tk.getPageCount();
  stage.classList.toggle("spread", S.spread && S.pages > 1); // (a lone last page stays in its half)
  let p = tk.getPageWithElement("m" + S.v.firstMeasureAtOrAfter(S.at)) || 1;
  if (S.spread && p % 2 === 0) p--;
  S.page = Math.max(1, Math.min(S.pages, p));
  // (a score Verovio loads but draws nothing of — notes kept, no staff on the page: say so, not
  // blank paper with "1 / 1")
  if (S.v?.pitched && !/<g [^>]*class="staff[" ]/.test(svgOf(S.page))) return viewFailed();
  showMsg("");
  S.ready = true;
  S.byDefault = false; // (shown: a later relayout's failure is the song's again — no swap to Both under ▶)
  S.failed = null;
  handsSel.disabled = pdf.on;
  show();
  renderHear(); // (the view's chips for ▶)
  kb.remeasure(); // (measured again after the chips: the keys take what they leave)
  drawKeys(); // (the keyboard's range: the view's)
  holdWake();
  if (F.state === "wait" && F.song === S.song) { const id = S.song; idle(() => fingStart(id)); } // (its fingering: after the music shows, off the main thread)
  restoreSel();
}

// The highlight across a reload (v218, the owner: the version badge's update shouldn't lose it):
// kept in this tab's sessionStorage as the page goes, put back once the same song shows again
// (within 10 minutes; a chord by its notes, else the stretch).
const SEL_KEY = "resonate.play.sel";
function keepSel() {
  try {
    if (!S.sel || !S.song) return sessionStorage.removeItem(SEL_KEY);
    const n = S.sel.note;
    sessionStorage.setItem(SEL_KEY, JSON.stringify({ song: S.song, q0: S.sel.q0, q1: S.sel.q1, end: S.sel.end,
      ...(n ? { ids: n.all || n.ids } : {}), at: Date.now() }));
  } catch {}
}
function restoreSel() {
  let k = null;
  try { k = JSON.parse(sessionStorage.getItem(SEL_KEY) || "null"); } catch {}
  if (!k) return;
  try { sessionStorage.removeItem(SEL_KEY); } catch {}
  if (k.song !== S.song || !(Date.now() - k.at < 600000) || S.sel || pdf.on) return;
  songTime();
  let sel = null;
  if (k.ids?.length) {
    const keep = viewKeep(), ids = k.ids.filter((id) => { const e = S.Tid.get(id); return e && keep(e); });
    sel = ids.length ? noteSel(ids) : null;
    if (sel && ids.length < k.ids.length) sel.note.all = k.ids;
  }
  if (!sel && Number.isFinite(k.q0) && Number.isFinite(k.end) && k.end > k.q0) sel = { q0: k.q0, q1: k.q1 ?? k.q0, end: k.end };
  if (!sel) return;
  S.sel = sel;
  drawSel("place");
  focusSoon();
}
document.addEventListener("visibilitychange", () => { if (document.hidden) keepSel(); });
addEventListener("pagehide", keepSel);

// Rotation, a resize, −/+: same data, a new page size.
function relayout() {
  if (!S.ready || !tk || S.loaded !== S.v) return;
  const L = measure();
  if (!L) return;
  if (!L.held) S.hold = null; // (laid out for the stage: a hold let go)
  clearPeek();
  setPageSize(L);
  const t = performance.now();
  if (S.from != null) tk.select({}); // (the fit is judged on the whole song's pages)
  // (lines evened for the old size: Verovio's own breaks again, then evened for this one)
  if (S.evenK || S.kept) { tk.setOptions({ breaks: "auto" }); tk.loadData(S.loaded.mei || S.loaded.xml); S.evenK = 0; S.kept = false; }
  tk.redoLayout();
  const L2 = evenLines(settle(L));
  if (S.from != null) { selectFrom(S.from); tk.redoLayout(); }
  S.t.layout = ms(t);
  placed(L2);
}

// ---------------------------------------------------------------------------
// One bar at a time (the owner: "I see measures 12, 13, 14 … it would be nice if I could see
// measure 15 and on"): a held ‹ › (or Shift + ← →) moves the page by one bar — the song is laid
// out from that bar to its end (Verovio's selection), so the page starts there; − / +, a rotation
// keep it. A turn back from its first page, the music (▶) or a jump to a bar before it lay the
// whole song out again, at the page holding that bar. Another view or song: the whole song.
function selectFrom(mi) {
  const ms_ = S.v?.measures || [];
  if (!ms_.length) return;
  tk.select({ start: "m" + mi, end: "m" + ms_[ms_.length - 1] });
}
// Lay the song out from bar mi (null / the first bar: the whole song) and show its first page —
// or, with at, the page holding bar at.
function startAt(mi, at = mi) {
  if (!S.ready || !tk || !S.v || S.loaded !== S.v || pdf.on) return false;
  const list = S.v.measures || [];
  if (mi != null && (!list.length || mi <= list[0])) mi = null;
  if (mi === S.from && at === S.at) return false;
  clearPeek();
  const t = performance.now();
  if (mi == null) tk.select({}); else selectFrom(mi);
  tk.redoLayout();
  S.t.layout = ms(t);
  S.from = mi;
  if (at != null) { S.at = at; S.st.at = at; saveSoon(); }
  placed({ W: S.W, H: S.H, spread: S.spread, pw: S.spread ? Math.floor(S.W / 2) : S.W, cap: S.cap, sp: S.sp, base: S.base, scale: S.scale, mode: S.mode, auto: S.auto });
  return true;
}
// d = +1: the page starts a bar later than the first bar shown; −1: a bar earlier.
function stepBar(d) {
  if (pdf.on || !S.ready || !S.v) return false;
  const list = S.v.measures || [];
  const first = firstMeasureShown() ?? S.at;
  const i = list.indexOf(first);
  if (i < 0) return false;
  const j = i + d;
  if (j < 0 || j >= list.length) return false;
  // (the slide, v204: every bar glides from where it was to where it is now — FLIP on each
  // g.measure; a bar changing line slides out of its old line and in on its new one, the bar that
  // leaves the page slides off a ghost of the old drawing)
  const before = barMotion();
  const ok = startAt(list[j]);
  if (ok) { flashBar(list[j]); activity("turn"); before?.(d); }
  return ok;
}
const MOVE_MS = 340;
function barMotion() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  const sr = stage.getBoundingClientRect();
  const old = new Map();
  for (const g of stage.querySelectorAll(".page g.measure[id]")) { const r = g.getBoundingClientRect(); if (r.width) old.set(g.id, r); }
  if (!old.size) return null;
  // a ghost of the drawing as it was (only its bars that leave are shown, after)
  const ghost = document.createElement("div");
  ghost.className = "bar-ghost";
  ghost.style.cssText = `position:absolute;left:0;top:0;width:${sr.width}px;height:${sr.height}px;overflow:hidden;pointer-events:none;z-index:2`;
  for (const pg of stage.querySelectorAll(".page")) {
    const r = pg.getBoundingClientRect(), c = pg.cloneNode(true);
    for (const x of c.querySelectorAll("svg.rhy, svg.shade, .mtab, .sel, .corrtag")) x.remove();
    c.className = "bar-ghost-page"; // (not a .page: none of its paper, nothing that hunts .page)
    c.style.cssText = `position:absolute;left:${r.left - sr.left}px;top:${r.top - sr.top}px;width:${r.width}px;height:${r.height}px;margin:0;visibility:hidden`;
    ghost.append(c);
  }
  return (d) => {
    const now = new Map();
    for (const g of stage.querySelectorAll(".page g.measure[id]")) { const r = g.getBoundingClientRect(); if (r.width) now.set(g.id, [g, r]); }
    const ease = "cubic-bezier(.3,.7,.3,1)", W = sr.width;
    S.barMove = { moved: 0, line: 0, fresh: 0, gone: 0 };
    for (const [id, [g, r]] of now) {
      g.style.transformBox = "fill-box"; g.style.transformOrigin = "0 0";
      // (a transform on an SVG element is in its own user units, not the screen's pixels)
      const m = g.getScreenCTM(), ux = m?.a || 1, uy = m?.d || 1;
      const o = old.get(id);
      if (!o) { // new on the page: in from the side it comes from
        S.barMove.fresh++;
        g.animate([{ transform: `translateX(${(d > 0 ? 60 : -60) / ux}px)`, opacity: 0 }, { transform: "none", opacity: 1 }], { duration: MOVE_MS, easing: ease });
        continue;
      }
      const dx = o.left - r.left, dy = o.top - r.top, sx = o.width / r.width;
      const T = (x, y) => `translate(${x / ux}px, ${y / uy}px)`;
      if (Math.abs(dy) < r.height * 0.5) { // (the same line, though it may sit a little higher or lower)
        if (Math.abs(dx) < 1 && Math.abs(sx - 1) < 0.01) continue;
        S.barMove.moved++;
        g.animate([{ transform: `${T(dx, dy)} scaleX(${sx})` }, { transform: "none" }], { duration: MOVE_MS, easing: ease });
      } else {
        // another line: out of the old one (going up: off its left; down: off its right), in on the new
        const out = dy > 0 ? -(o.right - sr.left) : W - (o.left - sr.left);
        const inn = dy > 0 ? W - (r.left - sr.left) : -(r.right - sr.left);
        S.barMove.line++;
        g.animate([
          { transform: `${T(dx, dy)} scaleX(${sx})`, opacity: 1 },
          { transform: `${T(dx + out, dy)} scaleX(${sx})`, opacity: 0, offset: 0.5 },
          { transform: T(inn, 0), opacity: 0, offset: 0.5 },
          { transform: "none", opacity: 1 },
        ], { duration: MOVE_MS * 1.4, easing: "ease-in-out" });
      }
    }
    // bars that left: off the side they go
    const gone = [...old.keys()].filter((id) => !now.has(id));
    S.barMove.gone = gone.length;
    if (gone.length) {
      for (const id of gone) { const g = ghost.querySelector(`g.measure[id="${id}"]`); if (g) g.style.visibility = "visible"; }
      stage.append(ghost);
      ghost.animate([{ transform: "none", opacity: 1 }, { transform: `translateX(${d > 0 ? -W * 0.5 : W * 0.5}px)`, opacity: 0 }], { duration: MOVE_MS, easing: "ease-in" }).finished.then(() => ghost.remove(), () => ghost.remove());
    }
    for (const x of stage.querySelectorAll(".page > svg.rhy, .page > svg.shade, .page .mtab, .page g.chn")) x.animate([{ opacity: 0 }, { opacity: 0 }, { opacity: 1 }], { duration: MOVE_MS * 1.4 });
  };
}

// The bar the page now starts at, for a moment in place of the page number.
let barFlash = 0;
function flashBar(mi) {
  clearTimeout(barFlash);
  pgEl.textContent = "b." + numberOf(mi);
  barFlash = setTimeout(() => { barFlash = 0; pager(); }, 1200);
}
// Bar mi isn't laid out (before the bar the layout starts at): the whole song again.
function wholeFor(mi) {
  if (S.from == null || mi >= S.from) return false;
  return startAt(null, mi);
}
// The keyboard coming or going under the music (the one-page shell's Piano — resonatePlay.resize
// with keep): what's shown stays. Laid out again for the shorter stage, Verovio fills every page
// from the first: in portrait the place's page began bars earlier, the bars after it gone off its
// foot; in landscape, where a whole system's height sets the size, every system took more bars and
// the place landed on another page (the owner: "the notes I was looking at are gone" — Sing, beside
// the Score, narrows it: the size follows the width, the same bars stay). So the layout is kept as
// it is — its Verovio page, the same systems on the same pages — drawn smaller to fit (S.hold);
// back to the stage it was made at, it's laid out as it was. Only a shorter stage of the same width
// is held (a taller one is laid out for: more room); a rotation, − / +, a view, a song, Sing coming
// or going lay out for the stage and let go of it. L: measure()'s layout for the new stage.
function holdLayout(L) {
  const near = (a, b) => Math.abs(a - b) < 2;
  const from = S.hold?.from || { W: S.W, H: S.H, vrv: S.vrv, sp: S.sp, base: S.base, auto: S.auto, spread: S.spread };
  S.hold = null;
  if (!from.vrv || !near(L.W, from.W) || L.H >= from.H - 1) return;
  const scale = Math.max(5, Math.floor(from.vrv.scale * Math.min(L.W / from.W, L.H / from.H)));
  const k = scale / from.vrv.scale;
  S.hold = { W: L.W, H: L.H, from, L: { W: L.W, H: L.H, spread: from.spread, pw: Math.floor(L.W * k), cap: L.cap, sp: from.sp * k, scale, mode: "held",
    base: from.base, auto: from.auto, stepped: true, held: true, vw: from.vrv.pageWidth, vh: from.vrv.pageHeight } };
}

// ---------------------------------------------------------------------------
// Pages

function svgOf(p) {
  let s = cache.get(p);
  if (s == null) {
    const t = performance.now();
    s = tk.renderToSVG(p);
    S.t.render = ms(t);
    cache.set(p, s);
  }
  return s;
}
const shownPages = () => (S.spread ? [S.page, S.page + 1].filter((p) => p <= S.pages) : [S.page]);
const lastPage = () => (S.spread ? (S.pages % 2 ? S.pages : S.pages - 1) : S.pages);

function show() {
  const list = shownPages();
  const step = S.spread ? 2 : 1;
  // (the cache holds the shown pages and the ones a turn either way would show)
  for (const p of [...cache.keys()]) if (p < S.page - step || p >= S.page + 2 * step) cache.delete(p);
  const t0 = performance.now();
  const els = list.map((p) => {
    const d = document.createElement("div");
    d.className = "page";
    d.dataset.page = p;
    d.innerHTML = svgOf(p);
    return d;
  });
  clearPages();
  stage.append(...els);
  S.t.show = ms(t0);
  const t1 = performance.now();
  for (const d of els) {
    const r = decorate(d, S.P.facts, { low: S.P.views[S.view]?.low, minPx: MIN_LETTER, degree: degreeFn() });
    for (const it of r.items) S.items.push(it);
    S.counted.set(Number(d.dataset.page), r.items.length);
  }
  S.t.badges = ms(t1);
  drawChords();
  drawRhythm();
  drawShade();
  S.showGen++;
  PB.lit = new Map(); // (new elements: what sounds is lit again on the next frame)
  PB.litKey = "";
  drawSel(autoTurn ? "auto" : "place");
  ED?.ed.decorate(stage, ED.drawn?.ids, ED.drawn?.uids, ED.drawn?.hot);
  mgApply();
  pager();
  // the next page(s), ready for the turn
  const lg = S.lgen;
  idle(() => {
    if (lg !== S.lgen || !S.ready) return;
    const from = S.page + step;
    for (let p = from; p < from + step && p <= S.pages; p++) svgOf(p);
  });
}

function pager() {
  if (pdf.on) return pdfPager();
  const list = shownPages();
  if (!barFlash) pgEl.textContent = (list.length > 1 ? `${list[0]}–${list[1]}` : `${list[0]}`) + ` / ${S.pages}`;
  prevBtn.disabled = S.page <= 1 && S.from == null;
  nextBtn.disabled = S.page >= lastPage();
  sizeButtons();
  remote.changedSoon();
}

// The written measure index of the first bar on the shown page.
function firstMeasureShown() {
  for (const g of stage.querySelectorAll(".page g.measure")) {
    const m = /^m(\d+)$/.exec(g.id);
    if (m) return Number(m[1]);
  }
  return null;
}

// d = +1 forward, −1 back (by two in a spread). No wrap at the ends.
function turn(d) {
  if (pdf.on) return pdfTurn(d);
  if (!S.ready) return false;
  if (d < 0 && S.page <= 1 && S.from != null) {
    // (back from a page started at a bar: the whole song, at the page holding the bar before it)
    const list = S.v?.measures || [], i = list.indexOf(S.from);
    const ok = startAt(null, list[Math.max(0, i - 1)] ?? 0);
    if (ok) { activity("turn"); editAway(); }
    return ok;
  }
  const p = Math.max(1, Math.min(lastPage(), S.page + d * (S.spread ? 2 : 1)));
  if (p === S.page) return false;
  goPage(p);
  activity("turn");
  editAway();
  return true;
}
// (v172) a turn by hand away from the editor's selection lets it go: kept off the page, it showed
// nothing but the bin, and a key would have written into a note out of sight
function editAway() {
  if (ED && ED.ed.selected() && !ED.ed.selShown()) ED.ed.pick(null);
}
// Show page p (odd in a spread) and keep the place there.
function goPage(p) {
  clearPeek();
  S.page = p;
  show();
  const mi = firstMeasureShown();
  if (mi != null) { S.at = mi; S.st.at = mi; saveSoon(); }
}

// The notehead nearest a point (client px), within max(HIT px, 1.2 × the head's height): a finger
// (~40 px) on the printed-density page (a head ~8 px) means the nearest head under it — 22 px
// round its point, 16 for a mouse. → { item (a decorate() item: g, fact, …), x, y (its centre,
// client px), d } or null.
const HIT = { touch: 22, pen: 16, mouse: 16 };
function nearHead(x, y, type = "touch") {
  const r0 = HIT[type] ?? HIT.touch;
  let best = null;
  const ctms = new Map(); // (one screen matrix per layer)
  for (const it of S.items) {
    if (!it.w) continue;
    const key = it.g.parentNode;
    let m = ctms.get(key);
    if (m === undefined) { m = it.g.getScreenCTM(); ctms.set(key, m); }
    if (!m) continue;
    const px = m.a * it.cx + m.c * it.cy + m.e, py = m.b * it.cx + m.d * it.cy + m.f;
    const d = Math.hypot(x - px, y - py);
    if (d <= Math.max(r0, 1.2 * it.h * Math.hypot(m.b, m.d)) && (!best || d < best.d)) best = { item: it, x: px, y: py, d };
  }
  return best;
}

// ---------------------------------------------------------------------------
// Chord names (the chord button): under the piano's lowest staff, at each moment the hands strike a
// recognisable chord (chords.js: ≥ 3 pitch classes, spelled as written, C/E where the bass isn't
// the root) and only where it changes — and the first one on each line, so a line read on its own
// starts named. What sounds counts: both hands (a hymn's two parts), notes still held; in a hand's
// view that hand's notes; the full score's piano (not the voice, not another part); never Melody.
// Drawn after the badges, on the page's own SVG (no layout change): one line of names a system,
// below the lowest ink of that staff (its notes, names, stems, pedal marks), each at its chord's
// heads; a name that would run into the one before it moves right as far as the next one allows,
// else it's left out.

const CHORD_FILL = "#0a6a7a";
// The hands' notes in the shown view: (timeline element) → true. null: no chords (Melody).
function chordHands() {
  const P = S.P, plan = P?.views[S.view], both = P?.views.both;
  if (!plan || plan.kind === "melody" || !both) return null;
  if (plan.kind === "score") {
    const sung = new Set(plan.sung || []);
    const parts = both.parts.filter((p) => !sung.has(p) || both.kind === "hymn" || both.kind === "piano");
    return (e) => parts.includes(e.part) && (plan.only?.[e.part] == null || plan.only[e.part] === e.staff);
  }
  return (e) => keeps(plan, e.part, e.staff, e.voice);
}
// The view's chord moments (built once a view).
function chordList() {
  if (S.cm && S.cm.P === S.P && S.cm.view === S.view) return S.cm.list;
  const hand = chordHands();
  let list = [];
  if (hand) {
    const t = performance.now();
    const T = songTime(), notes = [];
    for (const e of T.els) {
      if (e.rest || e.grace || e.cue || e.midi == null || !(e.d > 0) || !hand(e)) continue;
      const f = S.P.facts.get(e.id);
      if (f) notes.push({ id: e.id, q: e.q, end: e.q + e.d, midi: e.midi, step: f.step, alter: f.alter, struck: !e.tieStop });
    }
    list = chordMoments(notes);
    // (v195) each chord's number in the key in effect at its bar: the score's <key> (its <mode>, else
    // the song's major / minor as Sing reads it)
    const keyOf = keysByBar(T), minor = !!songSing()?.minor;
    for (const m of list) {
      const mi = barAt(T, m.q), k = keyOf[mi] || { fifths: 0, mode: null };
      m.roman = romanOf(m.root, m.suffix, { fifths: k.fifths, minor: k.mode ? k.mode === "minor" : minor });
    }
    S.t.chords = ms(t);
  }
  S.cm = { P: S.P, view: S.view, list, hand };
  return list;
}
// The key in effect in each written bar ({ fifths, mode | null }): the first part that writes keys, a
// <key> with no staff number (or staff 1's).
// (v213) fact → its degree in the key of its part's bar (<key number> for its staff, else the
// part's; its <mode>, else the song's major / minor as Sing reads it) — "♯7", "3"
function degreeFn() {
  if (S.degP?.P === S.P) return S.degP.fn;
  const minor = keyMinor(), byPart = new Map();
  for (const part of [...S.P.doc.documentElement.children].filter((c) => c.nodeName === "part")) {
    const cur = {}, bars = [];
    [...part.children].filter((m) => m.nodeName === "measure").forEach((m) => {
      for (const k of m.querySelectorAll("attributes > key")) {
        const f = k.querySelector("fifths");
        if (!f) continue;
        const v = { fifths: Number(f.textContent) || 0, minor: k.querySelector("mode") ? k.querySelector("mode").textContent.trim() === "minor" : minor };
        if (k.getAttribute("number")) cur[k.getAttribute("number")] = v; else { for (const x in cur) delete cur[x]; cur.all = v; }
      }
      bars.push({ ...cur });
    });
    byPart.set(part.getAttribute("id"), bars);
  }
  const fn = (f) => {
    const b = byPart.get(f.part)?.[f.mi];
    return b ? degreeOf(f, b[f.staff] || b.all || { fifths: 0, minor }) : "";
  };
  S.degP = { P: S.P, fn };
  return fn;
}
function keysByBar(T) {
  const out = [], parts = [...S.P.doc.documentElement.children].filter((c) => c.nodeName === "part");
  const part = parts.find((p) => p.querySelector("key")) || parts[0];
  let cur = { fifths: 0, mode: null };
  [...(part?.children || [])].filter((m) => m.nodeName === "measure").forEach((m, mi) => {
    const k = [...m.querySelectorAll("attributes > key")].find((x) => !x.getAttribute("number") || x.getAttribute("number") === "1");
    if (k) cur = { fifths: Number(k.querySelector("fifths")?.textContent) || 0, mode: k.querySelector("mode")?.textContent?.trim() || null };
    out[mi] = cur;
  });
  for (let mi = out.length; mi < T.bars.length; mi++) out[mi] = cur;
  return out;
}
// A name's width in ems (measured once in the badges' font), for keeping names apart.
const chordEms = new Map();
function emsOf(text) {
  let w = chordEms.get(text);
  if (w != null) return w;
  w = 0.62 * text.length;
  try {
    const cx = (emsOf.cx ||= document.createElement("canvas").getContext("2d"));
    cx.font = `600 100px -apple-system, system-ui, "Segoe UI", "Apple Symbols", sans-serif`;
    const m = cx.measureText(text).width / 100;
    if (m > 0) w = m;
  } catch {}
  chordEms.set(text, w);
  return w;
}
function drawChords() {
  S.chordWhy = [];
  for (const g of stage.querySelectorAll(".page g.chn")) g.remove();
  if (!S.chords || !S.ready || !S.P || !S.items.length) return;
  const t0 = performance.now();
  const list = chordList();
  const hand = S.cm.hand;
  if (!list.length || !hand) return;
  const idx = new Map(list.map((m, i) => [Math.round(m.q * 1e4), i]));
  // per system: the hands' heads (for the staff below and its ink), the moments' heads
  const bySys = new Map();
  for (const it of S.items) {
    if (!it.w || !it.lines) continue;
    const e = S.Tid?.get(it.id);
    if (!e || e.grace || !hand(e)) continue;
    const sys = it.g.closest("g.system");
    if (!sys) continue;
    let o = bySys.get(sys);
    if (!o) bySys.set(sys, (o = { items: [], at: new Map() }));
    o.items.push(it);
    const i = idx.get(Math.round(e.q * 1e4));
    if (i != null && list[i].ids.includes(it.id)) (o.at.get(i) || o.at.set(i, []).get(i)).push(it);
  }
  const NS = "http://www.w3.org/2000/svg";
  const systems = [...stage.querySelectorAll(".page g.system")];
  for (const [sys, o] of bySys) {
    if (!o.at.size) continue;
    // the hands' lowest staff on this line, and the lowest ink there
    const low = o.items.reduce((a, b) => (b.lines.bottom > a.lines.bottom ? b : a));
    const L = low.lines, sp = (L.bottom - L.top) / Math.max(1, L.lines - 1), n = low.staff?.getAttribute("data-n");
    const lowInk = staffInk(sys, o.items, L, n, sp);
    // the room under it: to the next line's ink, or the page's foot
    let limit = Infinity;
    const next = systems[systems.indexOf(sys) + 1];
    if (next && next.closest(".page") === sys.closest(".page")) { try { limit = next.getBBox().y; } catch {} }
    const ctm = sys.getScreenCTM(), pr = sys.closest(".page")?.getBoundingClientRect();
    if (ctm && pr && ctm.d) limit = Math.min(limit, (pr.bottom - ctm.f) / ctm.d);
    // (v195: with numerals a second line under each name — `extra` of its own height)
    const rr = S.roman ? 0.88 : 0;
    let fs = 1.7 * sp, base = Math.max(L.bottom + 1.2 * sp, lowInk.bottom + 0.45 * sp) + 0.74 * fs, how = "under";
    if (base + 0.26 * fs + rr * fs > limit - 0.2 * sp) {
      // no room under it (the page's last line): between it and the hands' staff above where the
      // gap holds them, else squeezed in under it, smaller — a name over a low note there left out
      const up = o.items.filter((it) => it.lines.bottom < L.top - sp).reduce((a, b) => (!a || b.lines.bottom > a.lines.bottom ? b : a), null);
      const upInk = up ? staffInk(sys, o.items, up.lines, up.staff?.getAttribute("data-n"), sp) : null;
      const room = up ? lowInk.top - upInk.bottom - 0.5 * sp : 0;
      if (room >= 1.3 * sp * (1 + rr)) {
        fs = Math.min(1.7 * sp, room / (1 + rr));
        base = upInk.bottom + 0.25 * sp + 0.74 * fs;
        how = "between";
      } else {
        fs = Math.max(1.2 * sp, Math.min(1.7 * sp, (limit - 0.2 * sp - L.bottom - 0.3 * sp) / (1 + rr)));
        base = limit - 0.2 * sp - 0.24 * fs - rr * fs;
        how = "squeezed";
      }
    }
    S.chordWhy.push({ sys: systems.indexOf(sys), how, fs: Math.round(fs / sp * 100) / 100 });
    // (squeezed: the low staff's heads and names a name would touch)
    const lowHeads = how === "squeezed" ? o.items.filter((it) => it.lines.bottom === L.bottom).map((it) => {
      const ph = it.h * (it.scale || 1.3), pw = Math.max(it.w, ph * 1.45) / 2, dy = it.dy || 0;
      return [it.cx - pw, it.cy + dy - ph / 2, it.cx + pw, it.cy + dy + ph / 2];
    }) : [];
    const g = document.createElementNS(NS, "g");
    g.setAttribute("class", "chn");
    g.setAttribute("font-size", (Math.round(fs * 10) / 10).toString());
    g.setAttribute("font-weight", "600");
    g.setAttribute("font-family", '-apple-system, system-ui, "Segoe UI", "Apple Symbols", sans-serif');
    g.setAttribute("fill", CHORD_FILL);
    // (the line's right end: a name never runs past it)
    const bars = sys.querySelectorAll(":scope > g.measure");
    let end = Infinity;
    try { const pth = bars[bars.length - 1]?.querySelector(":scope > g.staff > path"); if (pth) { const b = pth.getBBox(); end = b.x + b.width; } } catch {}
    const order = [...o.at.keys()].sort((a, b) => a - b);
    const xs = order.map((i) => Math.min(...o.at.get(i).map((it) => it.cx - it.w / 2)));
    let right = -Infinity, first = true;
    order.forEach((i, k) => {
      const name = list[i].name, roman = S.roman ? list[i].roman : null;
      // only where it changes — and the line's first
      if (!first && i > 0 && list[i - 1].name === name) return;
      const w = Math.max(emsOf(name), roman ? 0.8 * emsOf(roman) : 0) * fs;
      const x = Math.min(Math.max(xs[k], right + 0.6 * sp), end - w);
      const next = k + 1 < xs.length ? xs[k + 1] : Infinity;
      // (no room: past the one before, or pushed into the next chord's place)
      if (x < right + 0.3 * sp || (x > xs[k] + 0.25 * w && x + w > next - 0.3 * sp)) return;
      if (lowHeads.some(([l, t, r, b]) => r > x - 0.2 * sp && l < x + w + 0.2 * sp && b + 0.35 * sp > base - 0.74 * fs && t < base + 0.22 * fs + rr * fs)) return;
      const t = document.createElementNS(NS, "text");
      t.setAttribute("x", (Math.round(x * 10) / 10).toString());
      t.setAttribute("y", (Math.round(base * 10) / 10).toString());
      t.textContent = name;
      g.appendChild(t);
      if (roman) {
        const r = document.createElementNS(NS, "text");
        r.setAttribute("x", (Math.round(x * 10) / 10).toString());
        r.setAttribute("y", (Math.round((base + rr * fs) * 10) / 10).toString());
        r.setAttribute("font-size", (Math.round(fs * 0.8 * 10) / 10).toString());
        r.setAttribute("font-weight", "500");
        r.setAttribute("font-family", 'Georgia, "Times New Roman", serif');
        r.setAttribute("fill", "#6a7f86");
        r.setAttribute("class", "rn");
        r.textContent = roman;
        g.appendChild(r);
      }
      right = x + w;
      first = false;
    });
    if (g.childNodes.length) sys.appendChild(g);
  }
  S.t.chordsDraw = ms(t0);
}
// A staff's ink on a line (its lines L, its number n in the drawing): every bar's group of that staff
// (its notes, stems, beams, ledger lines; the names drawn), the names at All whatever is shown now,
// and the marks under it (pedal, a hairpin). → { top, bottom } (SVG units)
function staffInk(sys, items, L, n, sp) {
  let top = L.top, bottom = L.bottom;
  for (const it of items) {
    if (it.lines.bottom !== L.bottom) continue;
    const half = (it.h * (it.scale || 1.3)) / 2, dy = it.dy || 0;
    top = Math.min(top, it.cy + dy - half);
    bottom = Math.max(bottom, it.cy + dy + half);
  }
  for (const m of sys.querySelectorAll(":scope > g.measure")) {
    for (const c of m.children) {
      if (c.nodeName.toLowerCase() !== "g") continue;
      const own = c.matches("g.staff");
      if (own && c.getAttribute("data-n") !== n) continue;
      let b;
      try { b = c.getBBox(); } catch { continue; }
      if (!b.height && !b.width) continue;
      if (own) { top = Math.min(top, b.y); bottom = Math.max(bottom, b.y + b.height); continue; }
      // (a mark: only one under this staff — the voice's and the right hand's are above it)
      if (b.y >= (L.top + L.bottom) / 2 && b.y < L.bottom + 6 * sp) bottom = Math.max(bottom, b.y + b.height);
    }
  }
  return { top, bottom };
}
// (v195) off → names → names + numerals → off
const CHORD_LABEL = { off: "Chord names", on: "Chord names", roman: "Chord names and numbers" };
function setChords(on, byHand = false, roman = S.roman) {
  S.chords = on;
  S.roman = on && roman;
  const level = !on ? "off" : S.roman ? "roman" : "on";
  chordsBtn.setAttribute("aria-pressed", String(on));
  chordsBtn.dataset.level = level;
  chordsBtn.setAttribute("aria-label", CHORD_LABEL[level]);
  chordsBtn.title = CHORD_LABEL[level];
  if (byHand) keep(K.chords, level);
  drawChords();
  inkCache = new WeakMap(); // (the tabs: placed clear of the names again)
  drawMarks();
}
chordsBtn.addEventListener("click", () => {
  if (pdf.on) return;
  if (!S.chords) setChords(true, true, false);
  else if (!S.roman) setChords(true, true, true);
  else setChords(false, true, false);
});

// ---------------------------------------------------------------------------
// Rhythm (v179; the owner: "a hard time understanding where the beats are … vertical lines … the
// beats, fainter lines the subdivisions … and from the start of each note how long it goes"). A
// third overlay, cycled as ABC is: off → beats (a line at every beat of every bar, the downbeat
// stronger, fainter lines at its halves — thirds of a dotted beat in 6/8, 9/8, 12/8) → lengths (the
// grid, and from each head a band in its hand's colour as long as the note lasts; a rest's span
// dashed). One SVG over each page, multiplied (the ink stays black), no pointer events. Where a beat
// falls: between the bar's onsets as drawn (each onset at its heads' left edge), its barline the
// bar's end — so the lines run through the notes that start on them, however Verovio spaced the bar.
const RHY = ["off", "beats", "lengths"];
// Every other line of music on a light grey (v203; the owner: a melody's three lines read like one
// line of voice + both hands) — from halfway to the line above to halfway to the line below,
// multiplied: the ink stays black.
function drawShade() {
  for (const s of stage.querySelectorAll(".page > svg.shade")) s.remove();
  if (!S.ready || !S.P || pdf.on) return;
  const NS = "http://www.w3.org/2000/svg", sp = S.sp || 10;
  for (const pg of stage.querySelectorAll(".page")) {
    const pr = pg.getBoundingClientRect();
    if (!pr.width) continue;
    const geo = [...pageGeo(pg)].sort((a, b) => a.top - b.top);
    if (geo.length < 2 && !pg.querySelector("g.system")) continue;
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", "shade");
    svg.setAttribute("width", pr.width);
    svg.setAttribute("height", pr.height);
    svg.setAttribute("aria-hidden", "true");
    geo.forEach((G, i) => {
      if (i % 2 === 0) return;
      const up = i > 0 ? (geo[i - 1].bottom + G.top) / 2 : G.top - 3 * sp;
      const dn = i < geo.length - 1 ? (G.bottom + geo[i + 1].top) / 2 : Math.min(pr.height, G.bottom + 4 * sp);
      const n = document.createElementNS(NS, "rect");
      for (const [k, v] of Object.entries({ x: 0, y: up, width: pr.width, height: Math.max(0, dn - up) })) n.setAttribute(k, v);
      svg.append(n);
    });
    pg.prepend(svg);
  }
}
function setBarNums(on) {
  S.barNums = on;
  keep(K.bars, on ? null : "off");
  if (!tk) return;
  tk.setOptions({ mnumInterval: on ? 1 : 0 });
  relayout();
}
// (takerhythm.js's feltBeat, here so Play doesn't load rhythm.js and practice.js for one line)
const feltBeat = ([b, t]) => (b > 3 && b % 3 === 0 && t >= 8 ? { q: 12 / t, n: b / 3 } : { q: 4 / t, n: b });
const RHY_LABEL = { off: "Beats: off", beats: "Beats", lengths: "Beats and note lengths" };
function setRhythm(level, byHand = false) {
  S.rhythm = level;
  rhythmBtn.dataset.level = level;
  rhythmBtn.setAttribute("aria-pressed", String(level !== "off"));
  rhythmBtn.setAttribute("aria-label", RHY_LABEL[level]);
  rhythmBtn.title = RHY_LABEL[level];
  if (byHand) keep(K.rhythm, level === "off" ? null : level);
  drawRhythm();
}
rhythmBtn.addEventListener("click", () => { if (!pdf.on) setRhythm(RHY[(RHY.indexOf(S.rhythm) + 1) % RHY.length], true); });
function drawRhythm() {
  for (const s of stage.querySelectorAll(".page > svg.rhy")) s.remove();
  if (S.rhythm === "off" || !S.ready || !S.P) return;
  const t0 = performance.now();
  const T = songTime();
  if (!T?.bars?.length) return;
  const NS = "http://www.w3.org/2000/svg";
  const sp = S.sp || 10;
  const lengths = S.rhythm === "lengths";
  let lines = 0, bands = 0;
  for (const pg of stage.querySelectorAll(".page")) {
    const pr = pg.getBoundingClientRect();
    if (!pr.width) continue;
    const sys = new Map(); // g.system → { bars: Map(mi → { m, at: Map(q key → x) }), heads: [] }
    for (const el of pg.querySelectorAll("g.note, g.rest, g.mRest")) {
      const e = S.Tid?.get(el.id);
      if (!e || e.grace || e.cue || el.getAttribute("visibility") === "hidden") continue;
      const sy = el.closest("g.system"), m = el.closest("g.measure");
      if (!sy || !m) continue;
      const note = el.matches("g.note");
      const r = ((note && el.querySelector(":scope > g.notehead")) || el).getBoundingClientRect();
      if (!r.width && !r.height) continue;
      let o = sys.get(sy);
      if (!o) sys.set(sy, (o = { bars: new Map(), heads: [] }));
      let b = o.bars.get(e.mi);
      if (!b) o.bars.set(e.mi, (b = { m, at: new Map() }));
      const x = r.left - pr.left;
      if (!e.mrest) { const k = Math.round(e.q * 1e4); b.at.set(k, Math.min(b.at.get(k) ?? Infinity, x)); }
      if (lengths && !e.mrest) o.heads.push({ e, note, x, y: (r.top + r.bottom) / 2 - pr.top });
    }
    if (!sys.size) continue;
    const geo = pageGeo(pg);
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", "rhy");
    svg.setAttribute("width", pr.width);
    svg.setAttribute("height", pr.height);
    svg.setAttribute("aria-hidden", "true");
    const add = (tag, a) => { const n = document.createElementNS(NS, tag); for (const k in a) n.setAttribute(k, a[k]); svg.append(n); return n; };
    for (const [sy, o] of sys) {
      const G = geo.find((g) => g.el === sy);
      if (!G) continue;
      const y0 = G.top - 0.8 * sp, y1 = G.bottom + 0.8 * sp;
      // each bar of the line: its left (the previous barline, or past the clef, key and time), its
      // barline, its onsets — q → x by straight lines between them
      const mis = [...o.bars.keys()].sort((a, b) => a - b);
      const xOf = new Map(); // mi → q → x
      let prevEnd = null;
      for (const mi of mis) {
        const bar = T.bars[mi], b = o.bars.get(mi);
        if (!bar) continue;
        let end = null, left = Infinity, attrs = -Infinity;
        for (const st of b.m.querySelectorAll(":scope > g.staff")) {
          const line = st.querySelector(":scope > path");
          if (line) { const r = line.getBoundingClientRect(); if (r.width) { end = Math.max(end ?? -Infinity, r.right - pr.left); left = Math.min(left, r.left - pr.left); } }
          for (const a of st.querySelectorAll(":scope > g.clef, :scope > g.keySig, :scope > g.meterSig")) {
            const r = a.getBoundingClientRect();
            if (r.width) attrs = Math.max(attrs, r.right - pr.left);
          }
        }
        if (end == null) continue;
        let start = attrs > -Infinity ? attrs + 0.6 * sp : prevEnd != null && prevEnd < end ? prevEnd + 0.6 * sp : left + 0.6 * sp;
        const pts = [...b.at].map(([k, x]) => [k / 1e4, x]).sort((p, q) => p[0] - q[0]);
        if (!pts.length || pts[0][0] > bar.q + 1e-3) pts.unshift([bar.q, Math.min(start, pts[0]?.[1] ?? start)]);
        pts.push([bar.q + bar.len, end]);
        // (a column drawn left of the one before — a cross-staff oddity — is skipped)
        const P = pts.filter((p, i) => i === 0 || (p[0] > pts[i - 1][0] + 1e-4 && p[1] >= pts[i - 1][1] - 0.5));
        const at = (q) => {
          if (q <= P[0][0]) return P[0][1];
          for (let i = 1; i < P.length; i++) if (q <= P[i][0] + 1e-6) { const [qa, xa] = P[i - 1], [qb, xb] = P[i]; return xa + (xb - xa) * (q - qa) / (qb - qa || 1); }
          return P[P.length - 1][1];
        };
        xOf.set(mi, { at, end, bar });
        prevEnd = end;
        // the beats: the bar's felt beat (a dotted quarter in 6/8, 9/8, 12/8), from the downbeat —
        // a pickup (a first bar short of its time) counted back from its barline
        const sig = bar.sig || [4, 4];
        const beat = feltBeat(sig).q, sub = beat / (sig[0] > 3 && sig[0] % 3 === 0 && sig[1] >= 8 ? 3 : 2);
        const full = sig[0] * 4 / sig[1];
        const from = mi === 0 && bar.len < full - 1e-3 ? bar.len - Math.floor(bar.len / sub + 1e-6) * sub : 0;
        for (let o2 = from, k = 0; o2 < bar.len - 1e-4; o2 += sub, k++) {
          const off = mi === 0 && bar.len < full - 1e-3 ? full - bar.len + o2 : o2; // (its place in a whole bar)
          const onBeat = Math.abs(off / beat - Math.round(off / beat)) < 1e-4;
          const down = Math.abs(off) < 1e-4;
          const x = at(bar.q + o2);
          add("line", { x1: x, x2: x, y1: y0, y2: y1, class: down ? "rd" : onBeat ? "rb" : "rs" });
          lines++;
        }
      }
      if (!lengths) continue;
      const h = 0.52 * sp;
      for (const hd of o.heads) {
        const X = xOf.get(hd.e.mi);
        if (!X) continue;
        const endQ = Math.min(hd.e.q + hd.e.d, X.bar.q + X.bar.len);
        const x1 = Math.min(X.at(endQ) - 0.15 * sp, X.end - 0.2 * sp, G.right);
        const x0 = hd.x;
        if (!(x1 > x0 + 0.3 * sp)) continue;
        if (hd.note) {
          const hand = handOf(S.P.facts.get(hd.e.id) || {}, hd.e.id);
          add("rect", { x: x0, y: hd.y - h / 2, width: x1 - x0, height: h, rx: h / 2, fill: HAND[hand] || HAND.rh, class: "rl" });
        } else add("line", { x1: x0, x2: x1, y1: hd.y, y2: hd.y, class: "rr" });
        bands++;
      }
    }
    pg.append(svg);
  }
  S.rhy = { level: S.rhythm, lines, bands, ms: ms(t0) };
}

// ---------------------------------------------------------------------------
// Controls

const NAME_GLYPH = { all: "ABC", deg: "A1", some: "A·C", off: "ABC" };
function setNames(level, byHand = false) {
  S.names = level;
  stage.dataset.names = level;
  namesBtn.dataset.level = level;
  namesBtn.textContent = NAME_GLYPH[level];
  const label = "Note names: " + level;
  namesBtn.setAttribute("aria-label", label);
  namesBtn.title = label;
  inkCache = new WeakMap(); // (the tabs: placed clear of the pills shown now)
  drawMarks();
  if (!byHand) return;
  S.st.names = level;
  levelChanged(level);
  saveState();
  keep(K.names, level);
}
namesBtn.addEventListener("click", () => !pdf.on && setNames(LEVELS[(LEVELS.indexOf(S.names) + 1) % LEVELS.length], true));

// − / +: the next step from the default (S.step ± 1, or further while it's under 3% from the size
// shown, or the cap or MIN_SP leave it there) — the default 9.11 on an iPad Air in portrait:
// − 7.92, + 10.48 — as far as the screen allows (a step past the cap shows the cap). Step 0 is the
// default again (its pref removed). The steps are this device's pref for the view's kind.
function nextStep(dir) {
  const auto = S.auto || S.sp;
  if (!S.ready || !auto) return null;
  for (let n = S.step + dir; Math.abs(n) <= STEPS; n += dir) {
    if (n === 0) return 0;
    const raw = auto * STEP ** n, sp = Math.min(S.cap, Math.max(MIN_SP, raw));
    if (dir > 0 ? raw > S.sp * 1.03 && sp > S.sp + 0.01 : raw < S.sp * 0.97 && sp < S.sp - 0.01) return n;
  }
  return null;
}
function sizeButtons() {
  smallerBtn.disabled = !S.ready || pdf.on || (nextStep(-1) == null && MG.z <= 1.001);
  biggerBtn.disabled = !S.ready || pdf.on || (nextStep(1) == null && MG.z >= MG_MAX - 0.001);
  namesBtn.disabled = chordsBtn.disabled = rhythmBtn.disabled = pdf.on;
  marksBtn.disabled = !S.ready || pdf.on;
  keysBtn.disabled = (pdf.on && !S.pdfOnly) || !keysRoom();
  playButtons();
  if (popFor && popFor.id === "viewbtn") renderPop();
  if (zoomOpen()) { zoomPaint(); zoomPlace(); }
  if (zoomBtn) zoomBtn.disabled = !S.ready || pdf.on;
}
function resize(dir) {
  if (!S.ready || pdf.on) return;
  // (v228) past the largest size the page allows, + magnifies; − takes that back first
  if (dir < 0 && MG.z > 1.001) { mgStep(1 / MG_STEP); return; }
  const n = nextStep(dir);
  if (n == null) { if (dir > 0) mgStep(MG_STEP); return; }
  S.step = n;
  const z = S.sizes[sizeKind(S.view)];
  z.step = n;
  keep(z.key, n ? (n > 0 ? "+" : "") + n : null);
  S.hold = null; // (a size of its own: laid out for the stage)
  relayout();
}
smallerBtn.addEventListener("click", () => resize(-1));
biggerBtn.addEventListener("click", () => resize(1));
// The size's bubble (v215): 🔍 opens − 100% + under it (a browser's zoom); the % is the size against this
// device's default, a tap on it goes back there. Stays open while − / + are tapped.
var zoomBtn = $("zoombtn"), zoomEl = smallerBtn.parentElement, zoomLbl = $("zoomlbl"); // (var: sizeButtons may ask first)
function zoomOpen() { return !!zoomEl?.hasAttribute("data-open"); }
function zoomShow(on) {
  if (on === zoomOpen()) return;
  if (on) { popClose(); closeMarks(); }
  zoomEl.toggleAttribute("data-open", on);
  zoomBtn.setAttribute("aria-expanded", String(on));
  if (on) { zoomPaint(); zoomPlace(); }
}
function zoomPaint() {
  const auto = S.auto || S.sp;
  zoomLbl.textContent = auto && S.sp ? `${Math.round((100 * S.sp * MG.z) / auto)}%` : "100%";
  zoomLbl.disabled = !S.ready || pdf.on || (!S.step && MG.z <= 1.001);
}
function zoomPlace() {
  if (!zoomOpen()) return;
  const r = zoomBtn.getBoundingClientRect(), w = zoomEl.offsetWidth;
  zoomEl.style.top = `${Math.round(r.bottom + 6)}px`;
  zoomEl.style.left = `${Math.round(Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)))}px`;
}
zoomBtn.addEventListener("click", () => zoomShow(!zoomOpen()));
zoomLbl.addEventListener("click", () => {
  if (!S.ready || pdf.on) return;
  if (MG.z > 1.001) { MG.z = 1; MG.x = MG.y = 0; mgApply(); }
  if (!S.step) return;
  const z = S.sizes[sizeKind(S.view)];
  S.step = z.step = 0;
  keep(z.key, null);
  S.hold = null;
  relayout();
});
document.addEventListener("pointerdown", (e) => { if (zoomOpen() && !e.target.closest?.("#zoombtn, .size")) zoomShow(false); }, true);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && zoomOpen()) { e.preventDefault(); e.stopPropagation(); zoomShow(false); zoomBtn.focus(); } }, true);
addEventListener("resize", () => zoomPlace());

// --- Magnify (v228; the owner: "I need to be able to zoom in way more") -------------------------
// Past the largest layout (≥ 40 staff spaces across, a system a page), the pages themselves are
// magnified, up to MG_MAX: two fingers pinch and pan (a pinch's fingers strike nothing — their
// presses are cancelled once they move apart, together or along), a trackpad's pinch (ctrl + wheel)
// zooms at the pointer and a wheel then pans, the size bubble's + goes on magnifying. A transform on
// each .page (one origin: the stage's), so the editor, the Pencil and presses — all in screen px
// (getScreenCTM, client rects) — work as they are. What lays things out inside a page measures it
// unmagnified (mgFree), and colAt divides by the magnification.
function mgPages() { return [...stage.querySelectorAll(":scope > .page")]; }
function mgClamp() {
  if (MG.z <= 1.001) { MG.z = 1; MG.x = MG.y = 0; return; }
  const W = stage.clientWidth, H = stage.clientHeight;
  MG.x = Math.min(0, Math.max(W - MG.z * W, MG.x));
  MG.y = Math.min(0, Math.max(H - MG.z * H, MG.y));
}
function mgApply() {
  mgClamp();
  const on = MG.z > 1.001;
  for (const pg of mgPages()) {
    pg.style.transformOrigin = on ? `${-pg.offsetLeft}px ${-pg.offsetTop}px` : "";
    pg.style.transform = on ? `translate(${MG.x}px, ${MG.y}px) scale(${MG.z})` : "";
  }
  stage.toggleAttribute("data-mag", on);
  sizeButtons();
  // (the editor's paddle and word field follow a scroll: the music moved)
  stage.dispatchEvent(new Event("scroll"));
}
// to z, keeping the point (cx, cy) — client px — where it is (none: the stage's middle)
function mgAt(z, cx, cy) {
  const sr = stage.getBoundingClientRect();
  const lx = (cx ?? sr.left + sr.width / 2) - sr.left - stage.clientLeft, ly = (cy ?? sr.top + sr.height / 2) - sr.top - stage.clientTop;
  const px = (lx - MG.x) / MG.z, py = (ly - MG.y) / MG.z;
  MG.z = Math.max(1, Math.min(MG_MAX, z));
  MG.x = lx - MG.z * px; MG.y = ly - MG.z * py;
  mgApply();
}
function mgStep(k) { mgAt(MG.z * k); }
// f run with the pages unmagnified (it measures them to lay things out in their own units)
function mgFree(f) {
  return function (...a) {
    if (MG.z <= 1.001 || MG.off) return f.apply(this, a);
    MG.off = true;
    const ps = mgPages(), was = ps.map((p) => p.style.transform);
    for (const p of ps) p.style.transform = "none";
    try { return f.apply(this, a); } finally { ps.forEach((p, i) => { p.style.transform = was[i]; }); MG.off = false; }
  };
}
pageGeo = mgFree(pageGeo); drawSel = mgFree(drawSel); drawChords = mgFree(drawChords); drawRhythm = mgFree(drawRhythm);
drawShade = mgFree(drawShade); drawCorr = mgFree(drawCorr); placeMarks = mgFree(placeMarks); inkOf = mgFree(inkOf); scoreCrop = mgFree(scoreCrop);
{
  const T = new Map(); // touches on the music: pointerId → { x, y }
  let P = null;        // the pinch: { ids, d0, px, py (the page point under its middle), z0, on }
  const two = () => { const [a, b] = P.ids.map((id) => T.get(id)); return a && b ? { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null; };
  addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "touch" || !e.isTrusted || pdf.on || !S.ready || !stage.contains(e.target)) return;
    T.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (T.size === 2 && !P) {
      P = { ids: [...T.keys()], on: false, z0: MG.z };
      const g = two(), sr = stage.getBoundingClientRect();
      P.d0 = Math.max(g.d, 1); P.c0 = { x: g.x, y: g.y };
      P.px = (g.x - sr.left - stage.clientLeft - MG.x) / MG.z; P.py = (g.y - sr.top - stage.clientTop - MG.y) / MG.z;
    }
  }, true);
  addEventListener("pointermove", (e) => {
    if (!T.has(e.pointerId)) return;
    T.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!P || !P.ids.includes(e.pointerId)) return;
    const g = two();
    if (!g) return;
    if (!P.on && (Math.abs(g.d - P.d0) > 14 || Math.hypot(g.x - P.c0.x, g.y - P.c0.y) > 14)) {
      P.on = true;
      // the fingers' presses: let go as a cancelled touch is (their sound cut, a drag dropped)
      for (const id of P.ids) stage.dispatchEvent(new PointerEvent("pointercancel", { pointerId: id, pointerType: "touch", bubbles: true }));
    }
    if (!P.on) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const sr = stage.getBoundingClientRect();
    MG.z = Math.max(1, Math.min(MG_MAX, (P.z0 * g.d) / P.d0));
    MG.x = g.x - sr.left - stage.clientLeft - MG.z * P.px;
    MG.y = g.y - sr.top - stage.clientTop - MG.z * P.py;
    mgApply();
  }, true);
  const up = (e) => {
    if (!e.isTrusted || !T.has(e.pointerId)) return;
    T.delete(e.pointerId);
    if (P && P.ids.includes(e.pointerId)) {
      if (P.on) { e.preventDefault(); e.stopImmediatePropagation(); P.done = true; }
      P.ids = P.ids.filter((id) => id !== e.pointerId);
      if (!P.ids.length) { if (P.done && MG.z < 1.08) { MG.z = 1; mgApply(); } P = null; }
    }
  };
  addEventListener("pointerup", up, true);
  addEventListener("pointercancel", up, true);
  // a trackpad's pinch (ctrl + wheel) zooms at the pointer; magnified, a wheel pans
  stage.addEventListener("wheel", (e) => {
    if (pdf.on || !S.ready) return;
    if (e.ctrlKey) { e.preventDefault(); mgAt(MG.z * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY); return; }
    if (MG.z > 1.001) { e.preventDefault(); MG.x -= e.deltaX; MG.y -= e.deltaY; mgApply(); }
  }, { passive: false });
  addEventListener("resize", () => { if (MG.z > 1.001) mgApply(); });
}

// ---------------------------------------------------------------------------
// The bar's panels (v200; the owner: as few buttons as possible, icons only, one concept each):
// Parts (the views), Key (Sing's and the Score's, linked by default), View (how the page looks:
// names, chords, the beat grid, size, repeats, corrections, the PDF). One panel open at a time,
// under its button (a bottom sheet on a narrow screen); a tap outside or Escape closes it.
const keyBtn = $("keybtn"), viewBtn = $("viewbtn"), popEl = $("barpop");
var popFor = null; // (var: sizeButtons may ask before this line runs)
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const LINK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4L12 5.6"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4L12 18.4"/></svg>';
const UNLINK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M15 15.5l-1.6 1.6a4.5 4.5 0 0 1-6.4-6.4l1.6-1.6M9 8.5l1.6-1.6a4.5 4.5 0 0 1 6.4 6.4l-1.6 1.6"/><path d="M4 4l3 3M20 20l-3-3"/></svg>';
function popOpen(btn) {
  if (popFor === btn) return popClose();
  popFor = btn;
  zoomShow(false);
  for (const b of [keyBtn, viewBtn, pgEl]) b.setAttribute("aria-expanded", String(b === btn));
  popEl.hidden = false;
  renderPop();
}
function popClose() {
  if (!popFor) return;
  popFor = null;
  for (const b of [keyBtn, viewBtn, pgEl]) b.setAttribute("aria-expanded", "false");
  popEl.hidden = true;
  popEl.replaceChildren();
}
// (v201: always just under the bar, near the top — the owner: no bottom sheets)
function placePop() {
  if (!popFor) return;
  const r = popFor.getBoundingClientRect(), narrow = innerWidth < 560;
  popEl.style.top = `${Math.round(r.bottom + 6)}px`;
  if (narrow) { popEl.style.left = "8px"; popEl.style.right = "8px"; popEl.style.width = "auto"; return; }
  popEl.style.right = popEl.style.width = "";
  const w = popEl.offsetWidth;
  popEl.style.left = `${Math.round(Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)))}px`;
}
// The song's melody as Sing reads it, as written (for the singer's range and the key's fit)
function singNotes() {
  if (S.singNotes?.song === S.song) return S.singNotes.notes;
  let notes = [];
  try { notes = parseMusicXml(S.unf ? S.unf.xml : S.written).notes.filter((n) => n.midi != null); } catch {}
  S.singNotes = { song: S.song, notes };
  return notes;
}
const signed = (t) => (t ? `${t > 0 ? "+" : "−"}${Math.abs(t)}` : "");
const tLabel = (t) => `${t ? signed(t) + " " : ""}${keyLabel(fold(t))}${t && t % 12 === 0 ? " · same key" : ""}`;
const pctOut = (f) => `${Math.round(f * 100) || "<1"}% out`;
// The singing key's menu, as Sing's: with a voice range, the keys that fit it first.
function singOptions(notes, prof, cur) {
  const groups = [], listed = new Set();
  const add = (g, text, v) => { if (listed.has(v)) return; listed.add(v); g.items.push([text, v]); };
  const group = (label) => { const g = { label, items: [] }; groups.push(g); return g; };
  const opts = prof?.range && notes.length ? fitOptions(notes, prof.range) : [];
  const optLabel = (o) => (o.split ? `${[...o.moves].sort((a, b) => b.shift - a.shift).map((m) => signed(m.shift) || "±0").join(" / ")} ${keyLabel(fold(o.key))}` : tLabel(o.key));
  const value = (o) => (o.split ? `fit:${o.s}` : String(o.key));
  if (opts.length) {
    const byTotal = (a, b) => a.total - b.total;
    const good = opts.filter((o) => o.outside < 0.02 && !o.beyond).sort(byTotal);
    const close = opts.filter((o) => !good.includes(o) && o.outside < 0.15 && o.beyond < 0.02).sort(byTotal).slice(0, 8);
    const r = prof.range, name = prof.name.length > 12 ? `${prof.name.slice(0, 11)}…` : prof.name;
    if (good.length) { const g = group(`Fits ${name} (${noteName(r.comfortLow)}–${noteName(r.comfortHigh)})`); for (const o of good) add(g, optLabel(o), value(o)); }
    if (close.length) { const g = group(good.length ? "Close" : `Closest for ${name}`); for (const o of close) add(g, `${optLabel(o)} · ${pctOut(o.outside)}`, value(o)); }
  }
  const other = group(opts.length ? "Other keys" : "");
  for (let t = -12; t <= 12; t++) add(other, tLabel(t), String(t));
  if (!listed.has(String(cur))) add(other, typeof cur === "number" ? tLabel(cur) : `Fit · ${keyLabel(fold(Number(String(cur).slice(4)) || 0))}`, String(cur));
  return groups;
}
// "E♭4–E♭5 → D3–D4 · Dave C3–E4 ✓" — the song's range as written → as sung, and the comfortable range
function rangeLine(notes, prof, cur) {
  if (!notes.length) return "";
  let shifts = notes.map(() => (typeof cur === "number" ? cur : 0)), fit = null;
  if (typeof cur === "string" && cur.startsWith("fit:") && prof?.range) { fit = fitKeyOf(notes, prof.range, Number(cur.slice(4))); if (fit) shifts = fit.shifts; }
  else if (prof?.range) fit = fitOptions(notes, prof.range).find((o) => !o.split && o.key === cur) || null;
  const flats = (S.wkey?.fifths || 0) < 0;
  const span = (d) => { let lo = Infinity, hi = -Infinity; notes.forEach((n, i) => { const m = n.midi + (d ? shifts[i] : 0); lo = Math.min(lo, m); hi = Math.max(hi, m); }); return `${noteName(lo, flats)}–${noteName(hi, flats)}`; };
  const moved = shifts.some((x) => x);
  let t = `<span>${span(false)}${moved ? ` → ${span(true)}` : ""}</span>`;
  if (!prof?.range) return t + ' · <a href="./?open=voice">Set your range</a>';
  const ok = fit && fit.outside < 0.02 && !fit.beyond;
  return t + ` · ${esc(prof.name)} ${noteName(prof.range.comfortLow)}–${noteName(prof.range.comfortHigh)}${!fit ? "" : ok ? ' <b class="ok">✓</b>' : ` · ${pctOut(fit.outside)}`}`;
}
const selHtml = (act, groups, cur) => `<select data-a="${act}" aria-label="${act === "ksel" ? "Singing key" : "Score key"}">${groups.map((g) => (g.label ? `<optgroup label="${esc(g.label)}">` : "") + g.items.map(([t, v]) => `<option value="${esc(v)}"${v === String(cur) ? " selected" : ""}>${esc(t)}</option>`).join("") + (g.label ? "</optgroup>" : "")).join("")}</select>`;
// The parts shown, as toggles: Voice, Right hand, Left hand — each combination a view
// (voice with one hand alone isn't a view yet: that toggle is off while it would make one)
const PART_SET = { score: "vrl", vr: "vr", vl: "vl", both: "rl", rh: "r", lh: "l", melody: "v" };
function viewFor(set) {
  const v = set.includes("v"), r = set.includes("r"), l = set.includes("l"), V = S.P.views;
  if (v && r && l) return V.score ? "score" : null;
  if (v && !r && !l) return V.melody ? "melody" : null;
  if (v) return r ? (V.vr ? "vr" : null) : V.vl ? "vl" : null;
  if (r && l) return V.both ? "both" : null;
  return r ? (V.rh ? "rh" : null) : l ? (V.lh ? "lh" : null) : null;
}
const ICON = {
  v: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>',
  r: '<svg viewBox="0 0 24 24" fill="currentColor"><text x="12" y="17" text-anchor="middle" font-size="13" font-weight="700" font-family="system-ui,sans-serif">R</text></svg>',
  l: '<svg viewBox="0 0 24 24" fill="currentColor"><text x="12" y="17" text-anchor="middle" font-size="13" font-weight="700" font-family="system-ui,sans-serif">L</text></svg>',
  rep: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 0 1 13.7-5.6L20 9M20 4v5h-5M20 12a8 8 0 0 1-13.7 5.6L4 15M4 20v-5h5"/></svg>',
  corr: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="5" fill="#0b8f78"/></svg>',
  pdf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 15h6M9 18h4"/></svg>',
  minus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21M7.5 10.5h6"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21M7.5 10.5h6M10.5 7.5v6"/></svg>',
};
const tile = (act, icon, cap, { on = null, dis = false, level = null, tip = cap } = {}) =>
  `<button type="button" class="bp-t" data-a="${act}"${on === null ? "" : ` aria-pressed="${on}"`}${level ? ` data-level="${level}"` : ""}${dis ? " disabled" : ""} aria-label="${esc(tip)}" title="${esc(tip)}">${icon}<span>${esc(cap)}</span></button>`;
function renderPop() {
  if (!popFor || !S.P) { if (popFor && !S.P) popClose(); return; }
  let h = "";
  if (popFor === pgEl) {
    const list = S.v?.measures || [], cur = numberOf(firstMeasureShown() ?? S.at ?? list[0]);
    h += `<form class="bp-go"><input type="text" inputmode="numeric" enterkeyhint="go" aria-label="Bar number" placeholder="Bar" value="${esc(String(cur))}"><button type="submit">Go</button></form>`;
    if (list.length) h += `<div class="bp-go-r">Bars ${esc(numberOf(list[0]))}–${esc(numberOf(list[list.length - 1]))}</div>`;
    const nm = !pdf.on && !S.pdfOnly ? marksList().length : 0;
    if (nm) h += `<button type="button" class="bp-marks" data-a="marks">${marksBtn.innerHTML}Bookmarks<span>${nm}</span></button>`;
  } else if (popFor === keyBtn) {
    const linked = S.st.keyLink !== false, cur = singKeys()[S.song] ?? 0, p = S.shift || 0;
    const notes = singNotes(), prof = activeProfile();
    h += `<div class="bp-h">Singing <b>${esc(keyWordsAt(scoreShift(cur)))}</b></div><div class="bp-k"><button type="button" data-a="ks:-1" aria-label="Singing down a semitone">−</button>${selHtml("ksel", singOptions(notes, prof, cur), cur)}<button type="button" data-a="ks:1" aria-label="Singing up a semitone">+</button></div>`;
    h += `<div class="bp-range">${rangeLine(notes, prof, cur)}</div>`;
    h += `<div class="bp-link"><button type="button" data-a="link" aria-pressed="${linked}" aria-label="${linked ? "Linked: the score follows the singing" : "Unlinked"}" title="${linked ? "Linked" : "Unlinked"}">${linked ? LINK_SVG + "linked" : UNLINK_SVG + "unlinked"}</button></div>`;
    const sg = [{ label: "", items: [] }];
    for (let t = -5; t <= 6; t++) sg[0].items.push([tLabel(t) + (t ? "" : " · as written"), String(t)]);
    h += `<div class="bp-h">Score <b>${esc(keyWordsAt(p))}</b></div><div class="bp-k"><button type="button" data-a="kp:-1" aria-label="Score down a semitone">−</button>${selHtml("psel", sg, p)}<button type="button" data-a="kp:1" aria-label="Score up a semitone">+</button></div>`;
    const intro = S.wkey?.intro ? ` · intro ${keyName(S.wkey.intro.fifths, S.wkey.intro.minor)}` : "";
    h += `<div class="bp-foot">Written in ${esc(keyWordsAt(0) + intro)}${cur || p || !linked ? '<button type="button" data-a="kreset">Reset</button>' : ""}</div>`;
  } else {
    const off = pdf.on, set = PART_SET[S.view] || "", V = S.P.views;
    const parts = [["v", "Voice", !!(V.melody || V.score)], ["r", "Right", !!V.rh], ["l", "Left", !!V.lh]].filter((x) => x[2]);
    if (parts.length > 1 && !S.pdfOnly) {
      h += '<div class="bp-tiles">';
      for (const [k, cap] of parts) {
        const on = set.includes(k), next = on ? set.replace(k, "") : set + k;
        const to = next ? viewFor(next) : null;
        h += tile(`part:${k}`, ICON[k], cap, { on, dis: !to || off, tip: to ? `${on ? "Hide" : "Show"} ${cap.toLowerCase()}` : set.includes("v") && k !== "v" ? "Hide the voice to show one hand" : "Not with these parts" });
      }
      h += "</div>";
    }
    h += '<div class="bp-tiles">';
    h += tile("names", `<b class="abc">${NAME_GLYPH[S.names]}</b>`, { all: "Names", deg: "+ degrees", some: "Some", off: "No names" }[S.names], { on: S.names !== "off", dis: off, tip: `Note names: ${S.names}` });
    h += tile("chords", chordsBtn.innerHTML, !S.chords ? "Chords" : S.roman ? "+ IV" : "Chords", { on: !!S.chords, level: !S.chords ? "off" : S.roman ? "roman" : "on", dis: off, tip: chordsBtn.title });
    h += tile("bars", '<b class="abc">12</b>', S.barNums ? "Bar no." : "No bar no.", { on: S.barNums, dis: off, tip: S.barNums ? "Bar numbers: every bar" : "Bar numbers: off" });
    h += tile("rhythm", rhythmBtn.innerHTML, S.rhythm === "lengths" ? "Lengths" : "Beats", { on: S.rhythm !== "off", level: S.rhythm, dis: off, tip: rhythmBtn.title });
    if (S.sungOk) h += tile("rep", ICON.rep, S.unf ? "As sung" : "As printed", { on: !!S.unf, tip: "Repeats written out as sung" });
    const cr = corrReport(S.song);
    if (cr) h += tile("corr", ICON.corr, `Fixes · ${cr.n}`, { on: !cr.hidden, tip: "AI corrections" });
    if (!pdfBtn.hidden) h += tile("pdf", ICON.pdf, "PDF", { on: pdf.on, tip: "Original PDF" });
    h += "</div>";
  }
  popEl.innerHTML = h;
  popEl.setAttribute("aria-label", popFor.getAttribute("aria-label"));
  placePop();
}
for (const b of [keyBtn, viewBtn]) b.addEventListener("click", () => popOpen(b));
// Go to a bar (v204): the page number opens a field; the page then starts at that bar, its bars
// gliding there when it's near.
pgEl.addEventListener("click", () => {
  if (pdf.on || !S.ready) return;
  popOpen(pgEl);
  const i = popEl.querySelector(".bp-go input");
  if (i) { i.focus(); i.select(); }
});
popEl.addEventListener("submit", (e) => {
  e.preventDefault();
  const v = popEl.querySelector(".bp-go input")?.value.trim();
  if (v && goToBar(v)) popClose();
  else popEl.querySelector(".bp-go input")?.animate([{ transform: "translateX(-4px)" }, { transform: "translateX(4px)" }, { transform: "none" }], { duration: 200 });
});
function goToBar(v) {
  if (!S.ready || !S.v) return false;
  const list = S.v.measures || [];
  let j = list.findIndex((mi) => String(numberOf(mi)) === v);
  if (j < 0) {
    const n = parseInt(v, 10);
    if (!Number.isFinite(n)) return false;
    let best = Infinity;
    list.forEach((mi, k) => { const d = Math.abs((parseInt(numberOf(mi), 10) || 0) - n); if (d < best) { best = d; j = k; } });
    if (j < 0) return false;
  }
  const i = list.indexOf(firstMeasureShown() ?? S.at);
  const before = i >= 0 && Math.abs(j - i) <= 12 ? barMotion() : null;
  const ok = startAt(list[j]);
  if (ok) { flashBar(list[j]); activity("turn"); before?.(j > i ? 1 : -1); }
  return true;
}
popEl.addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset?.a === "ksel") { const v = t.value; writeSingKey(S.song, /^-?\d+$/.test(v) ? Number(v) : v); rekey(); }
  else if (t.dataset?.a === "psel") {
    const s = Number(t.value);
    if (S.st.keyLink !== false) { writeSingKey(S.song, keyFor(singKeys()[S.song], s)); rekey(); }
    else { S.st.pianoKey = s; rekey(); }
  }
});
popEl.addEventListener("click", (e) => {
  const t = e.target.closest?.("button[data-a]");
  if (!t || t.disabled) return;
  const [a, v] = t.dataset.a.split(":");
  const n = Number(v);
  if (a === "part") {
    const set = PART_SET[S.view] || "", next = set.includes(v) ? set.replace(v, "") : set + v, to = viewFor(next);
    if (to && to !== S.view) { if (ED) ED.viewPicked = true; changeView(to); }
    return;
  }
  if (a === "marks") { popClose(); listByKey = e.detail === 0; return openMarks(); }
  if (a === "ks") return stepSing(n);
  if (a === "kp") return stepScore(n);
  if (a === "link") return setLink(S.st.keyLink === false);
  if (a === "kreset") { delete S.st.keyLink; delete S.st.pianoKey; return stepSing(null); }
  if (a === "names") namesBtn.click();
  else if (a === "chords") chordsBtn.click();
  else if (a === "rhythm") rhythmBtn.click();
  else if (a === "bars") { setBarNums(!S.barNums); renderPop(); }
  else if (a === "size") resize(n);
  else if (a === "rep") return setSung(!S.unf);
  else if (a === "corr") { const cr = corrReport(S.song); setCorrHidden(S.song, !cr?.hidden); }
  else if (a === "pdf") pdfBtn.click();
  renderPop();
});
document.addEventListener("pointerdown", (e) => {
  if (!popFor || popEl.contains(e.target) || e.target.closest?.(".pop-btn, #pg")) return;
  popClose();
}, true);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && popFor) { e.preventDefault(); e.stopPropagation(); const b = popFor; popClose(); b.focus(); } }, true);
addEventListener("resize", () => placePop());
// A tap turns a page; held (HOLD_MS) the page moves by a bar, and again every BAR_MS while held.
const HOLD_MS = 450, BAR_MS = 450;
for (const [btn, d] of [[prevBtn, -1], [nextBtn, 1]]) {
  let timer = 0, held = false;
  const end = () => { clearTimeout(timer); timer = 0; };
  btn.addEventListener("pointerdown", (e) => {
    if (e.button || btn.disabled) return;
    held = false;
    end();
    timer = setTimeout(function step() { held = true; stepBar(d); timer = setTimeout(step, BAR_MS); }, HOLD_MS);
  });
  for (const t of ["pointerup", "pointercancel", "pointerleave", "lostpointercapture"]) btn.addEventListener(t, end);
  btn.addEventListener("contextmenu", (e) => e.preventDefault()); // (a long press isn't a menu)
  btn.addEventListener("click", () => { if (held) { held = false; return; } turn(d); });
  btn.addEventListener("pointerup", () => { if (held) setTimeout(() => { held = false; }, 300); }); // (no click after a hold that slid off)
}

songSel.addEventListener("change", () => {
  const id = songSel.value;
  if (!spaceChanged()) keep(K.song, id);
  open(id);
});
handsSel.addEventListener("change", () => {
  const v = handsSel.value;
  if (v.startsWith("order:")) { handsSel.blur(); return setSung(v === "order:sung"); }
  if (v.startsWith("key")) { handsSel.blur(); return setKey(v); }
  if (v.startsWith("corr:")) { handsSel.blur(); handsSel.value = S.view; return setCorrHidden(S.song, v === "corr:off"); }
  if (v.startsWith("corrgo:")) { handsSel.blur(); handsSel.value = S.view; return corrGo(v.slice(7)); }
  if (ED) ED.viewPicked = true;
  changeView(v);
});
async function changeView(v) {
  if (!S.P || !(v in S.P.views)) return;
  const gen = ++S.gen;
  S.view = v;
  viewMenu();
  S.byDefault = false;
  clearPeek();
  stopPlay(); // (the stretch picked stays: it's a stretch of the song, drawn again in this view)
  S.ready = false;
  renderHear();
  S.failed = null; // (an earlier view's failure: this one may draw)
  showMsg("");
  setBusy(true);
  try { await engine(); } catch (err) { if (gen === S.gen) fail("engine", err); return; } // (tried again after a failed load)
  if (gen !== S.gen) return;
  await loadView(gen);
  // (kept once drawn: a view that fails isn't the one the song reopens at)
  if (gen === S.gen && (S.ready || S.waiting)) { S.st.view = S.view; saveState(); }
  remote.changedSoon();
}
// A focused control keeps the pedal's keys (a select's arrows, a button's Space/Enter): let go.
// (the bar's and the stretch's controls over the music)
const bar = $("bar");
let tappedSel = null;
for (const box of [bar, selbar, dockEl]) {
  box.addEventListener("change", (e) => { if (e.target.matches?.("select")) e.target.blur(); });
  box.addEventListener("click", (e) => e.target.closest?.("button")?.blur());
  // A menu closed with no new pick (a tap outside, the same song, Escape) fires no change and keeps
  // focus — an iPad never blurs it — so the pedal's next arrow / Page key would pick the next song
  // or hands view. A select focused by a tap lets go of the page-turn keys; one reached with Tab
  // keeps them.
  box.addEventListener("pointerdown", (e) => { tappedSel = e.target.closest?.("select") || null; });
  box.addEventListener("focusin", (e) => { if (e.target !== tappedSel) tappedSel = null; });
  box.addEventListener("focusout", (e) => { if (e.target === tappedSel) tappedSel = null; });
}

// ---------------------------------------------------------------------------
// Turning pages: the ‹ › buttons and the keys (Bluetooth page turners send these). Nothing on the
// music turns a page: a press there sounds a note, a drag is for picking notes (below).

const FWD = new Set(["ArrowRight", "ArrowDown", "PageDown", " ", "Spacebar", "Enter"]);
const BACK = new Set(["ArrowLeft", "ArrowUp", "PageUp", "Backspace"]);
window.addEventListener("keydown", (e) => {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
  if (window.resonatePlay?.turnKeys?.() === false) return; // (the one-page shell: the Score isn't shown, or a sheet is open)
  const t = e.target instanceof Element ? e.target : null;
  let d = FWD.has(e.key) ? 1 : BACK.has(e.key) ? -1 : 0;
  const own = e.key === " " || e.key === "Spacebar" || e.key === "Enter";
  if (d > 0 && e.key !== "Enter" && own && e.shiftKey) d = -1;
  const sel = t?.closest("select");
  if (sel && d && sel === tappedSel) { e.preventDefault(); sel.blur(); tappedSel = null; turn(d); return; }
  if (t && (t.closest("select, input, textarea") || t.isContentEditable)) return;
  if (!d) return;
  if (own && t?.closest("button, a")) return; // (a control reached with Tab keeps its keys)
  e.preventDefault();
  if (e.shiftKey && e.key.startsWith("Arrow") && !pdf.on) stepBar(d); // (Shift + ← →: a bar)
  else turn(d);
});

// A press on the music: on a note (nearHead) it strikes — every finger its own (two fingers, two
// strikes; a trill sounds every note). Moving the first finger (the primary pointer) more than MOVE
// px — at any time in the press — makes it a drag, which cuts its strike and picks a stretch of the
// music: from the onset nearest the press to the one nearest the finger, either way, across systems
// and the two pages of a spread (pickSel). Another finger never drags: it holds its notes. A tap on
// paper (no note) lets go of the stretch, unless something is playing; a tap on a note strikes and
// keeps it; two taps on one note (a double-tap: the second within DOUBLE ms of the first's lift,
// the first no longer than TAP) pick that note — its chord on that staff, what the press strikes —
// at the second lift (selectNote; both taps sound as any press does). Nothing on the PDF (📄): a tap
// there does nothing. While a finger is on the music ▶'s page turn waits for the last lift
// (afterPress).
const MOVE = 12;
const TAP = 350, DOUBLE = 350; // ms
// pointerId → { id, primary, x, y, t, hit, peek, drag, anchor (the onset the press picked), fx, fy, raf, gen (the drawing), second (a double-tap's first tap) }
const gests = new Map();
let tap0 = null; // the last tap on a note: { t (its lift), ids (its chord), gen }
stage.addEventListener("pointerdown", (e) => {
  if (e.target.closest?.("#selbar")) return; // (the stretch's own controls)
  if (e.target.closest?.("#corrcard, .corrtag")) return; // (a corrected bar's card and tag: their own taps)
  if (CC.el) corrClose(); // (a press elsewhere on the music: the card closes, the press goes on)
  tabStruck = null;
  if ((e.pointerType === "mouse" && e.button !== 0) || pdf.on) { letGoMenu(); return; }
  // (sound before sight: the note under the finger and its strike before any change on screen)
  const t0 = performance.now();
  const hit = S.ready ? nearHead(e.clientX, e.clientY, e.pointerType) : null;
  const hitMs = performance.now() - t0;
  // A bookmark's tab: it selects at its click, never strikes — unless a head is nearer the press than
  // the tab's ribbon (a note the tab sits on, where it couldn't be lifted clear: struck, as any press).
  const tab = e.target.closest?.(".mtab");
  if (tab) {
    const r = tab.firstChild.getBoundingClientRect();
    if (!hit || hit.d >= Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2))) { tap0 = null; letGoMenu(); return; }
    tabStruck = tab.dataset.id;
  }
  if (!e.isPrimary && !hit) { letGoMenu(); return; } // (another finger on paper: nothing)
  const old = gests.get(e.pointerId);
  if (old) { gests.delete(e.pointerId); if (old.peek) peekEnd(old.peek); } // (a lift never heard)
  const g = { id: e.pointerId, primary: e.isPrimary, x: e.clientX, y: e.clientY, t: e.timeStamp, hit, peek: null, drag: false, anchor: null, fx: 0, fy: 0, raf: 0, gen: S.showGen, second: null, picked: false };
  gests.set(e.pointerId, g);
  let only = null; // (v186: a tap through a chord's notes sounds the note it lands on)
  if (ED && e.isPrimary && hit) {
    const ids0 = chordItems(hit).map((it) => it.id);
    if (!ED.ed.multi() && ED.ed.isSel(ids0)) { const nx = ED.ed.nextOf?.(ids0); if (nx != null) only = (id) => id.endsWith(`y${nx}`); }
  }
  if (hit) g.peek = peekStart(hit, e, hitMs, only);
  // (edit mode: a note or a rest tapped is selected — the selected one again, or the paper, lets it
  // go at the lift; a drag from it moves it: up / down a step, sideways a length)
  // (v166: a press inside the selection keeps it — a drag moves all of it; a drag from the paper or
  // the background's rests picks a stretch)
  if (ED && e.isPrimary) {
    const ids = hit ? chordItems(hit).map((it) => it.id) : ED.ed.restAt(e.clientX, e.clientY, stage);
    const kind = ED.ed.kindAt(ids);
    const multi = ED.ed.multi();
    const again = !multi && !!ids && ED.ed.isSel(ids);
    if (!again && !multi) ED.ed.pick(ids);
    g.edit = { again, ids, kind, multi, on: false, range: false, held: false };
    // (v176) a note held begins a stretch: the next note tapped ends it
    if (!multi && kind === "object") g.edit.hold = setTimeout(() => { if (gests.get(g.id) === g && !g.drag && ED) g.edit.held = ED.ed.holdStart(ids); }, HOLD_SEL);
  }
  if (hit && e.isPrimary && tap0 && tap0.gen === S.showGen && e.timeStamp - tap0.t <= DOUBLE) g.second = tap0;
  letGoMenu();
  try { stage.setPointerCapture(e.pointerId); } catch {}
});
// (a tap on the music lets go of a menu)
const letGoMenu = () => document.activeElement?.closest?.("#bar select, #selbar select")?.blur();
const HOLD_SEL = 450; // ms: a note held this long (not moved) begins a stretch (v176)
stage.addEventListener("pointermove", (e) => {
  const g = gests.get(e.pointerId);
  if (!g || !g.primary) return;
  if (g.edit && ED) {
    // (edit mode: a note or rest dragged — the editor shows where it lands, placed at the lift; from
    // the paper or the background, a stretch picked)
    if (!g.drag) {
      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) <= MOVE) return;
      clearTimeout(g.edit.hold);
      // (v168: a long press's menu gives way to a drag — a note held, then moved, is picked up)
      if (g.edit.held) { ED.ed.closeMenu(); ED.ed.endStretch(); g.edit.held = false; }
      g.drag = true;
      if (g.peek) { peekCancel(g.peek); g.peek = null; }
      if (g.edit.kind === "object") {
        if (g.edit.multi) { ED.ed.endStretch(); g.edit.multi = false; }
        if (!ED.ed.isSel(g.edit.ids)) ED.ed.pick(g.edit.ids);
        g.edit.on = ED.ed.dragStart({ kind: "move" }, g.x, g.y, e.pointerType);
      } else g.edit.range = ED.ed.rangeStart(g.x, g.y);
    }
    if (g.edit.on) ED.ed.dragMove(e.clientX, e.clientY);
    else if (g.edit.range) ED.ed.rangeMove(e.clientX, e.clientY);
    return;
  }
  if (!g.drag) {
    if (Math.hypot(e.clientX - g.x, e.clientY - g.y) <= MOVE) return;
    g.drag = true;
    if (g.peek) { peekCancel(g.peek); g.peek = null; }
    if (!S.ready || pdf.on) return;
    g.anchor = colAt(g.x, g.y);
    // (a new stretch: the old one's playing stops; playing from the page goes on)
    if (g.anchor && PB.kind === "span" && PB.state !== "idle") stopPlay();
  }
  if (!g.anchor) return;
  g.fx = e.clientX; g.fy = e.clientY;
  if (!g.raf) g.raf = requestAnimationFrame(() => { g.raf = 0; if (gests.get(g.id) === g) pickSel(g); });
});
stage.addEventListener("pointerup", (e) => {
  const g = gests.get(e.pointerId);
  if (!g) return;
  gests.delete(e.pointerId);
  if (g.edit) clearTimeout(g.edit.hold);
  if (ED && g.edit && g.primary && !g.drag && !g.edit.held && g.edit.multi) ED.ed.extend(g.edit.ids);
  else if (ED && g.edit && g.primary && !g.drag && !g.edit.held && g.edit.again) {
    // (a tap on the selected one lets it go; on one note of a stretch, that note alone)
    // (v182: on a chord, the next note of it — lowest first, then the whole chord again)
    ED.ed.again(g.edit.ids);
  }
  if (g.edit?.on && ED) ED.ed.dragEnd(true);
  if (g.edit?.range && ED) ED.ed.rangeEnd();
  if (g.drag) {
    tap0 = null;
    if (g.anchor) { cancelAnimationFrame(g.raf); g.fx = e.clientX; g.fy = e.clientY; pickSel(g); focusSoon(); }
  } else {
    if (g.peek) peekEnd(g.peek);
    else if (g.primary && !g.hit && S.ready && !pdf.on && S.sel && PB.state === "idle" && !PB.starting) clearSel();
    if (g.primary && g.hit) noteTap(g, e);
  }
  afterPress(g);
});
// A tap on a note (no drag; after its sound): the first of a double-tap is remembered, the second —
// on the same chord, the drawing unchanged — picks it.
function noteTap(g, e) {
  if (ED) return; // (edit mode: a tap selects for the editor)
  if (!S.ready || pdf.on || g.gen !== S.showGen) { tap0 = null; return; }
  const ids = chordItems(g.hit).map((it) => it.id);
  if (g.second && ids.some((id) => g.second.ids.includes(id))) { tap0 = null; selectNote(ids); g.picked = true; return; }
  tap0 = ids.length && e.timeStamp - g.t <= TAP ? { t: e.timeStamp, ids, gen: S.showGen } : null;
}
stage.addEventListener("pointercancel", (e) => {
  const g = gests.get(e.pointerId);
  if (!g) return;
  gests.delete(e.pointerId);
  cancelAnimationFrame(g.raf);
  if (g.peek) peekCancel(g.peek);
  if (g.edit) clearTimeout(g.edit.hold);
  if (g.edit?.on && ED) ED.ed.dragEnd(false);
  if (g.edit?.range && ED) ED.ed.rangeEnd();
  afterPress(g);
});
stage.addEventListener("contextmenu", (e) => e.preventDefault());

// ---------------------------------------------------------------------------
// Peek: press a note — at any level, Off included — to hear its chord (everything struck on that
// staff then) until the finger lifts, see its names (with octaves) and its keys lit on the
// keyboard (🎹). Each finger's press is a strike of its own: a second finger doesn't cut the first,
// the same key struck again damps the old note as the new one starts (a clean restrike, no doubled
// sample).
//
// Sound before sight (v80): when the context runs and the piano is decoded for it (pianoNow), the
// press strikes in its own pointerdown — holdPiano at the context's current time, before anything
// on screen changes; the colours, the names and the keys follow on the next frame (drawSoon). (v79
// coloured the heads, measured the stage, the chord, the strip and the bubble — forced style and
// layout on a page-sized SVG — then awaited the piano, then started 10 ms ahead.)
//
// Sound follows the Sing page's chip keys: the session is set to "playback" in the press (only when
// it says something else); a context iOS closed or left "interrupted" (or whose resume in a tap
// never settled) is replaced in a touch, which can then start it. The context is made, and the
// piano decoded on it, as soon as the first song is shown (warmAudio; decodeAudioData works on a
// suspended context, and making one changes nothing until it starts) — so the first press after
// the first tap has it ready. iOS only lets audio start at a touch's end, so the first tap anywhere
// resumes the context (leaving the session alone: other apps' music isn't stopped before a note
// plays); a press that couldn't sound at once plays its chord for LIFT_PLAY at the lift, and one
// that still can't start LATE ms after the lift is dropped rather than played late.
//
// From the first strike or ▶ on, an inaudible source keeps the output awake (keepAwake) — WebKit
// otherwise flips the page in and out of "playing audio" at every silent gap, and each flip goes
// round the page, the media session and the UI process just as the next note should start.

const MIN_PRESS = 0.25;  // s: a quick tap still sounds this long
const LIFT_PLAY = 0.8;   // s: a press that could only sound at the lift
const LATE = 1500;       // ms
const MAX_HOLD = 60000;  // ms: a release that never came lets go by itself
const HIDE_AFTER = 2000; // ms after the lift: the names, the lit keys and the colour go
const CUT = 0.01;        // s: time constant when a press becomes a drag
const RESTRIKE = 0.015;  // s: time constant of a key's old note when it's struck again
// The output kept awake this long after the last press, lift or ▶ (see keepAwake): two minutes
// covers playing a passage on the real keys between two looks at a note; past it the next press
// pays the wake-up once. Its cost is the audio route staying on — small beside the screen, which
// the wake lock keeps on anyway — and it stops at once when the page is hidden or left.
const AWAKE = 120000;    // ms
// (the voice: the full score's sung part — its own colour, clear of both hands and the orange of
// the pressed note; part: another part that plays — Piano Man's accordion cue staff, a guitar)
const HAND = { rh: "#a64fff", lh: "#4f7cff", voice: "#0b8f78", part: "#d6336c" };
const WHITE = new Set([0, 2, 4, 5, 7, 9, 11]);
const sleep = (t) => new Promise((r) => setTimeout(r, t));

let ac = null, acStuck = false;
const setSession = (type) => { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch {} };
// (Synchronous, so a touch can make the context it may then start.)
function freshCtx() {
  if (ac?.state === "running") acStuck = false;
  if (!ac || ac.state === "closed" || ac.state === "interrupted" || acStuck) {
    if (ac && ac.state !== "closed") ac.close().catch(() => {});
    ac = new (window.AudioContext || window.webkitAudioContext)();
    acStuck = false;
  }
  return ac;
}
// how: "press" (a touch-down: iOS starts audio only at the lift, so a long hold isn't stuck) or
// "tap" (a lift: a resume still pending after 1.5 s marks the context stuck — the next touch
// starts over with a new one). The session is set only when it isn't "playback" already.
function getCtx(how) {
  try { if (navigator.audioSession && navigator.audioSession.type !== "playback") setSession("playback"); } catch {}
  const a = freshCtx();
  if (a.state !== "running") {
    Promise.race([a.resume().catch(() => {}), sleep(1500)]).then(() => {
      if (a === ac) acStuck = how !== "press" && a.state !== "running";
    });
  }
  return a;
}
// The context and the piano on it, ready before the first press (the session left alone).
function warmAudio() {
  try {
    const a = freshCtx();
    pianoBus(a, BUS);
    primeHold(a);
    loadPiano(a).catch(() => {});
  } catch (err) { console.info("play: audio", err?.message); }
}
const UNLOCK = ["pointerup", "click", "keydown"];
function unlockPlay(e) {
  if (!e.isTrusted || document.visibilityState === "hidden") return; // (a lift reaching a page asleep: not a start)
  for (const t of UNLOCK) document.removeEventListener(t, unlockPlay, true);
  const a = freshCtx();
  if (a.state !== "running") a.resume().catch(() => {});
  loadPiano(a).catch(() => {});
  try { pianoBus(a, BUS); primeHold(a); } catch {} // (made now, not in the first press)
}
for (const t of UNLOCK) document.addEventListener(t, unlockPlay, true);
// A context's change of state, or ms — whichever comes first.
const stateOrSleep = (a, ms) => new Promise((resolve) => {
  const done = () => { clearTimeout(t); a?.removeEventListener?.("statechange", done); resolve(); };
  const t = setTimeout(done, ms);
  a?.addEventListener?.("statechange", done);
});

// One inaudible source (piano.js keepAlive) on the context in use, from the first strike or ▶ until
// AWAKE ms after the last of them (or a lift) with nothing held or playing; never while hidden.
const awake = { a: null, src: null, timer: 0, at: 0 };
function keepAwake(a) {
  if (!a || a.state === "closed" || document.visibilityState !== "visible") return;
  if (awake.a !== a || !awake.src) {
    stopAwake();
    const nodes = [];
    try { keepAlive(a, nodes); } catch {}
    awake.a = a;
    awake.src = nodes[0] || null;
  }
  awake.at = performance.now();
  clearTimeout(awake.timer);
  awake.timer = setTimeout(quiet, AWAKE);
}
function quiet() {
  awake.timer = 0;
  if (PB.state !== "idle" || PB.starting || peeks.some((pk) => pk.held)) { awake.timer = setTimeout(quiet, AWAKE); return; }
  stopAwake();
}
function stopAwake() {
  clearTimeout(awake.timer);
  awake.timer = 0;
  try { awake.src?.stop(); } catch {}
  awake.src = awake.a = null;
}

// The strikes on screen — held (a finger down) or fading out after the lift — oldest first:
// { pid (the pointer), items, names, midis, lit (midi → { hand, label }), held, lift, dead, hidden,
//   a (its context), notes (midi → holdPiano handle), t0, end (s: when the sound was let go), cap,
//   hide, log }.
let peeks = [];
const peekLog = []; // what sounded: { midis, how: "hold" | "lift", cut, lag, ahead, hit, ... } (tests)
// The key's newest note (midi → { pk, h }): struck again, the old one is damped as the new starts.
let voices = new Map(), voicesOf = null;

// (Melody is the right hand; a hymn's treble part is, its bass part the left. In the full score
// the sung part is the voice, the piano's staves its hands and another part is a part of its own
// (v80: its own colour, as its chip — Piano Man's accordion cue staff was lit as the right hand).
// A view with chips for ▶ (hearGroups) colours each key as its chip.)
function handOf(f, id = null) {
  // (the fingering on: a keyboard note in its fingering hand's colour — G3 moved to the left hand blue)
  const n = id != null ? fingOf(id) : null;
  if (n && fingOn()) return n.h === "l" ? "lh" : "rh";
  const plan = S.P?.views[S.view], both = S.P?.views.both;
  if (!plan || plan.kind === "melody" || !both) return "rh";
  const g = groupOf(f.part, Number(f.staff) || 1);
  if (g) return g.hand === "piano" ? (plan.low.includes(f.part + "|" + f.staff) ? "lh" : "rh") : g.hand;
  if (plan.kind === "score") {
    if (plan.sung?.includes(f.part)) return "voice";
    return plan.low.includes(f.part + "|" + f.staff) ? "lh" : "rh";
  }
  if (both.kind === "hymn") return f.part === both.parts[1] ? "lh" : "rh";
  if (both.kind === "parts") return "rh";
  return Number(f.staff) >= 2 ? "lh" : "rh";
}

// A press on a note (hit: nearHead's; e: its pointerdown; hitMs: nearHead's time) → its strike.
function peekStart(hit, e, hitMs = 0, only = null) {
  if (pdf.on || !hit) return null;
  if (window.resonatePlay?.quiet?.()) return null; // (the one-page shell: Sing records — a press stays silent)
  let items = chordItems(hit);
  if (only) { const one = items.filter((it) => only(it.id)); if (one.length) items = one; }
  if (!items.length) return null;
  const lit = new Map();
  for (const it of items) if (!lit.has(it.fact.midi)) lit.set(it.fact.midi, { hand: handOf(it.fact, it.id), label: labelOf(it.fact), id: it.id, peek: true }); // (id, peek: its finger shown — fingering)
  const pk = strikeStart(e, items, lit, hitMs);
  pk.names = [...new Set(items.map((it) => fullName(it.fact)))];
  return pk;
}
// The heads a press on a note strikes (hit: nearHead's), low to high: everything struck on that staff
// at that moment — the chord, and the other voices' notes starting there (a converted score splits
// a chord's notes into voices loosely — a press used to sound only the pressed note's voice), a
// tied-over head drawn there too. Not a grace note's neighbours, not a note started earlier and
// still held (drawn elsewhere). (A double-tap picks the same heads: selectNote.)
function chordItems(hit) {
  const it0 = hit.item, f0 = it0.fact;
  const chord = it0.g.closest("g.chord") || it0.g;
  const at = f0.onset != null && !f0.grace;
  const together = (it) => at && it.staff === it0.staff && it.fact.mi === f0.mi && !it.fact.grace && it.fact.onset != null && Math.abs(it.fact.onset - f0.onset) < 1e-6;
  return S.items.filter((it) => it.w && (it.g === chord || chord.contains(it.g) || together(it)))
    .sort((a, b) => a.fact.midi - b.fact.midi);
}
// A key pressed on the keyboard (🎹): that key, struck as a note pressed on the music is — the same
// strike, level, bus and restrike rules, held until the finger lifts, the key lit while held (by
// hand: the right hand's colour from middle C up, the left's below). Spelled as the song's key
// signature spells its black keys (flats in a flat key). → its strike, or null (the shell's Sing
// records: a press stays silent).
function keyPress(midi, e) {
  if (window.resonatePlay?.quiet?.()) return null;
  if (ED) ED.ed.key(midi, peeks.filter((pk) => pk.kb && pk.held && !pk.dead).length);
  const flat = keyFlats(), pcN = ((midi % 12) + 12) % 12;
  const name = (flat ? FLAT_NAMES : SHARP_NAMES)[pcN];
  const label = { letter: name[0], acc: name.slice(1), text: name, ks: false };
  const pk = strikeStart(e, [], new Map([[midi, { hand: midi >= 60 ? "rh" : "lh", label }]]), 0);
  pk.kb = true;
  pk.names = [name + (Math.floor(midi / 12) - 1)];
  return pk;
}
const SHARP_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const FLAT_NAMES = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];
// (the song's first key signature has flats)
function keyFlats() {
  if (!S.P) return false;
  if (S.P.flats === undefined) S.P.flats = Number(S.P.doc.querySelector("key > fifths")?.textContent) < 0;
  return S.P.flats;
}
// A strike's start (items: the heads pressed, none for a key; lit: midi → { hand, label }): the
// sound — the session, a context — struck now when it runs with the piano in, else as soon as it
// can (iOS: at the lift); then the screen: strikes already let go give way to this one (their sound
// rings on). (The one-page shell's tuner gives its mic up first, and Sing stops.)
function strikeStart(e, items, lit, hitMs) {
  const pk = { pid: e.pointerId, items, names: null, midis: [...lit.keys()], lit, held: true, lift: 0, dead: false, hidden: false, a: null, notes: null, t0: 0, end: Infinity, cap: 0, hide: 0, log: null, kb: false };
  window.resonatePlay?.beforeSound?.();
  const a = getCtx("press");
  const piano = a.state === "running" ? pianoNow(a) : null;
  if (piano) strike(pk, a, piano, e.timeStamp, hitMs);
  else { loadPiano(a).catch(() => {}); sound(pk, e.timeStamp, hitMs); }
  for (const o of peeks) if (!o.held) hidePeek(o, false);
  peeks.push(pk);
  drawSoon();
  activity("peek");
  pk.cap = setTimeout(() => peekEnd(pk), MAX_HOLD);
  return pk;
}

// Start the chord once a context runs and the piano is in: held until the lift if the finger is
// still down, else for LIFT_PLAY — unless the lift was LATE ms ago.
async function sound(pk, ts, hitMs) {
  const late = () => !pk.held && performance.now() - pk.lift > LATE;
  for (;;) {
    if (pk.dead || late()) return;
    const a = ac;
    if (a && a.state === "running") {
      let piano = pianoNow(a);
      if (!piano) {
        try { piano = await loadPiano(a); } catch (err) { console.warn("piano", err); return; }
        if (pk.dead || late()) return;
        if (a !== ac || a.state !== "running") continue; // (replaced meanwhile)
      }
      strike(pk, a, piano, ts, hitMs);
      return;
    }
    await stateOrSleep(a, 30);
  }
}
// The strike itself: its keys at a.currentTime (as soon as the audio can), into the bus ▶ uses (one
// soft limiter for every finger and ▶: two hands' chords don't clip) at the level they had going
// straight out (×1/BUS); a key another strike still sounds is damped as this one starts.
function strike(pk, a, piano, ts, hitMs) {
  const n = pk.midis.length, lvl = (n === 1 ? 1.4 : Math.min(1, 4 / n)) / BUS; // (as Sing's keys; a big chord doesn't clip)
  const bus = gateOf(a);
  pk.a = a;
  pk.t0 = a.currentTime;
  const t = performance.now();
  pk.notes = new Map(pk.midis.map((m) => [m, holdPiano(a, piano, pk.t0, m, lvl, { sustain: pk.held, dest: bus })]));
  if (voicesOf !== a) { voices = new Map(); voicesOf = a; }
  // (keys whose note is long over: forgotten)
  for (const [m, v] of voices) if (!v.pk.held && v.pk.end < pk.t0 - 5) voices.delete(m);
  const again = [];
  for (const [m, h] of pk.notes) {
    const v = voices.get(m);
    if (v && v.pk !== pk && !v.pk.dead && v.pk.end > pk.t0) { v.h.release(pk.t0, RESTRIKE); again.push(m); }
    voices.set(m, { pk, h });
  }
  pk.log = { midis: pk.midis, how: pk.held ? "hold" : "lift", cut: false, pid: pk.pid, lag: Math.round((t - ts) * 10) / 10, ahead: Math.round((pk.t0 - a.currentTime) * 1e4) / 1e4, hit: Math.round(hitMs * 100) / 100, again, at: Math.round(t) };
  peekLog.push(pk.log);
  if (peekLog.length > 40) peekLog.shift();
  keepAwake(a);
  if (!pk.held) letGo(pk, pk.t0 + LIFT_PLAY);
}
// Strikes reach the bus through a gate, cut off when the page goes to sleep: a note let go just
// before is still in its damping tail (release() can't shorten it), which would ring on when the
// context starts again. The next strike makes a new gate.
let gate = null, gatesCut = 0;
function gateOf(a) {
  if (gate?.context !== a) { gate = a.createGain(); gate.connect(pianoBus(a, BUS)); }
  return gate;
}
function cutGate() {
  if (!gate) return;
  try { gate.gain.setValueAtTime(0, gate.context.currentTime); gate.disconnect(); } catch {}
  gate = null;
  gatesCut++;
}
// Let a strike's keys go at `at` — except a key another finger still holds: the note sounding on it
// (this strike's, the newest) becomes that finger's and goes at its lift, as a real key sounds until
// the last finger on it lets go. (v80's first build released it: a second finger tapping a key the
// first held — the same chord again, the voice's note under a held piano chord — silenced it 0.25 s
// after its lift with the first finger still down.)
function letGo(pk, at, tc) {
  if (!pk.notes || at >= pk.end) return;
  for (const [m, h] of pk.notes) {
    const v = voices.get(m), z = v && v.h === h && v.pk === pk ? holderOf(m, pk) : null;
    if (z) { voices.set(m, { pk: z, h }); z.notes.set(m, h); continue; }
    h.release(at, tc);
  }
  pk.end = Math.max(at, pk.a.currentTime);
  if (pk.log) pk.log.cut = tc === CUT;
}
// Another strike still held on key m (its finger down, its sound started on the same context).
const holderOf = (m, pk) => peeks.findLast((o) => o !== pk && o.held && !o.dead && o.notes && o.a === pk.a && o.midis.includes(m)) || null;

// The finger lifted (or MAX_HOLD passed).
function peekEnd(pk) {
  if (!pk || pk.dead || !pk.held) return;
  pk.held = false;
  pk.lift = performance.now();
  clearTimeout(pk.cap);
  // (a touch's end is where iOS lets audio start: resume here if the press couldn't)
  if (!ac || ac.state !== "running") getCtx("tap");
  if (pk.notes) { letGo(pk, Math.max(pk.a.currentTime, pk.t0 + MIN_PRESS)); keepAwake(pk.a); }
  pk.hide = setTimeout(() => hidePeek(pk), pk.kb ? 0 : HIDE_AFTER); // (a key on the keyboard comes up with the finger)
  if (!pk.kb) handShow(); // (the drawn hand lets the chord go too)
}
// The press moved off: it's a drag — cut the sound, hide at once.
function peekCancel(pk) {
  if (!pk || pk.dead) return;
  pk.dead = true;
  clearTimeout(pk.cap);
  if (pk.notes) letGo(pk, pk.a.currentTime, CUT);
  hidePeek(pk);
}
// Any page turn, a new layout, another song: let every strike on the music go and hide — a key held
// on the keyboard isn't on the page, it sounds on; keys too (the page hidden or left): every strike.
// tc: how fast what sounds is damped (asleep: at once — the context is suspended right after).
function clearPeek(keys = false, tc = undefined) {
  if (!peeks.length) return;
  const all = keys ? peeks : peeks.filter((pk) => !pk.kb);
  peeks = keys ? [] : peeks.filter((pk) => pk.kb);
  if (!all.length) return;
  for (const pk of all) {
    pk.dead = true;
    clearTimeout(pk.cap);
    if (pk.notes) letGo(pk, pk.a.currentTime, tc);
    hidePeek(pk, false);
  }
  drawPeeks();
}
// Off the screen (its sound goes on until let go). draw: now (else the caller draws).
function hidePeek(pk, draw = true) {
  if (pk.hidden) return;
  pk.hidden = true;
  clearTimeout(pk.hide);
  peeks = peeks.filter((x) => x !== pk);
  if (draw) drawPeeks();
  // (off the screen for good: its heads aren't kept — `voices` keeps a strike until its keys are
  // struck again, and with its items every page pressed on stayed in memory, a detached SVG each)
  pk.items = [];
}
const peekShown = () => peeks.length > 0;

// The keys of every strike on screen (midi → { hand, label }; the newest strike's on a shared key) —
// what the keyboard lights.
function peekKeys() {
  const keys = new Map();
  for (const pk of peeks) for (const [m, L] of pk.lit) keys.set(m, L);
  return keys;
}

// What's on screen follows the strikes on the next frame (or at once: drawPeeks).
let drawRaf = 0;
function drawSoon() {
  if (!drawRaf) drawRaf = requestAnimationFrame(() => { drawRaf = 0; drawPeeks(); });
}
let peekEls = new Set(); // the heads and badges coloured
function drawPeeks() {
  if (drawRaf) { cancelAnimationFrame(drawRaf); drawRaf = 0; }
  const t0 = performance.now();
  const want = new Set();
  // (v185: none while editing — a press there is a selection, and the whole chord's orange for 2 s
  // after each tap hid which note of it the editor had selected; the sound and the keys stay)
  if (!ED) for (const pk of peeks) for (const it of pk.items) { want.add(it.g); if (it.badge) want.add(it.badge); }
  for (const el of peekEls) if (!want.has(el)) el.classList.remove("peek");
  for (const el of want) if (!peekEls.has(el)) el.classList.add("peek");
  peekEls = want;
  drawKeys(); // (the keyboard: every strike's keys, with what ▶ sounds)
  const top = peeks.findLast((pk) => pk.items.length); // (a key pressed on the keyboard: lit there, no bubble)
  // (v169: none while editing — it covered the music being written; the heads carry their names)
  if (!top || ED) {
    bubbleEl.classList.remove("on");
    placeSelbar("soft");
    return;
  }
  const st = stage.getBoundingClientRect();
  let ctop = Infinity, cbottom = -Infinity, cx = 0;
  for (const it of top.items) {
    const b = it.head.getBoundingClientRect();
    ctop = Math.min(ctop, b.top);
    cbottom = Math.max(cbottom, b.bottom);
    cx += b.left + b.width / 2;
  }
  cx /= top.items.length || 1;
  // The newest strike's names just above its chord (below it when there's no room), on the music
  // (the keyboard is under the stage: never in the way).
  bubbleEl.textContent = top.names.join(" ");
  bubbleEl.classList.add("on");
  const bw = bubbleEl.offsetWidth, bh = bubbleEl.offsetHeight;
  const minY = 6, maxY = st.height - 6 - bh;
  let y = ctop - st.top - bh - 10;
  if (y < minY) y = cbottom - st.top + 10;
  y = Math.max(minY, Math.min(maxY, y));
  const x = Math.max(6, Math.min(st.width - bw - 6, cx - st.left - bw / 2));
  bubbleEl.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  placeSelbar("soft"); // (the stretch's controls clear of the chords and the names — idle: while ▶ plays they stay put)
  S.t.peek = ms(t0);
}

// ---------------------------------------------------------------------------
// The keyboard (🎹): docked under the music in a space of its own — the stage ends where it starts,
// so the music is laid out above it and never drawn under it — and it stays put: nothing slides in
// with a press, switches sides or goes while ▶ plays. (v79's strip was an overlay that slid in on a
// press, out 2 s after the lift, and while ▶ played jumped between the stage's foot and head or
// left the page when neither was clear — "it'll show up and disappear at random times".) The 🎹
// button shows or hides it — this device's pref, by default on a tablet and a desktop, off on a
// phone (a short screen: its height is the music's) — and the page is laid out again at the new
// height, at the same place, as a rotation does. Hidden in the PDF view (📄): nothing there lights
// it (no presses, no ▶), and the PDF's page gets the height (a page in portrait is fitted by it) —
// but under a PDF only it stays: the keys are all there is to play.
//
// (The one-page shell never shows it: its Piano module's keyboard is the one keyboard, under the
// Score and staying when the Score goes — shellKeys below draws there what this one would show.)
//
// What it shows: the view's range in whole octaves (C3–B5 at least), a dot on middle C, and lit —
// by hand, a letter on each — the keys of the strikes on screen (held, and HIDE_AFTER after the
// lift) and of what ▶ sounds now. Idle: none. It's a flex row (#dock): what ▶ plays can be chosen
// at its left end; the keys take the rest of the width (drawn to the size they're given).

const KB = {
  on: false,       // the 🎹 setting
  play: new Map(), // what ▶ sounds now: midi → { hand, label }
  range: null,     // the range drawn [lo, hi] (kept while a song or a view loads)
};
// The keys themselves (keyboard.js): drawn to their element's size, and pressable — a key pressed
// strikes as a note pressed on the music does (keyPress).
const kb = mountKeyboard(stripEl, {
  onPress: (midi, e) => keyPress(midi, e),
  onRelease: (pk) => { if (pk) peekEnd(pk); },
  // (its size: a rotation, the 🎹 shown, the chips beside it moved)
  onResize: () => {
    if (!dockEl.hidden && !hearEl.hidden && !loading()) placeHear(); // (the chips: as many rows as its height holds; still room beside the keys?)
    drawKeys();
  },
});
const keysDefault = () => device() !== "phone";
// Room for the keyboard: a window ≥ 360 px wide (narrower, the bar has no place for 🎹 — an iPad's
// Slide Over, a ⅓ Split View) and ≥ 500 px tall (a phone in landscape: its ~68 px were a quarter of
// the music's height — Piano Man's full score at 4.2 px a staff space). Without it the keyboard
// isn't shown whatever the setting, and 🎹 is hidden / disabled — so the keyboard is never on
// where it can't be turned off (v80's first build kept it on by default in an iPad's 320-px Slide
// Over, with 🎹 hidden). It comes back with the room (a rotation, a wider window).
const ROOM = matchMedia("(min-width: 360px) and (min-height: 500px)");
const keysRoom = () => ROOM.matches;
function setKeys(on, byHand = false) {
  KB.on = on;
  keysBtn.setAttribute("aria-pressed", String(on));
  if (byHand) keep(K.keys, on ? "on" : "off");
  dock(byHand);
}
keysBtn.addEventListener("click", () => { if ((!pdf.on || S.pdfOnly) && keysRoom()) setKeys(!KB.on, true); });
{
  const onRoom = () => { dock(); sizeButtons(); }; // (the stage's resize lays the music out again)
  if (ROOM.addEventListener) ROOM.addEventListener("change", onRoom); else ROOM.addListener?.(onRoom);
}
// The dock shown when the keyboard is on, has room and the sheet is shown (not the PDF — but a PDF
// only's: it's all the song has). relay: lay the music (or a PDF only's page) out again at the
// stage's new height now (the 🎹 tap; the resize observer would, 150 ms later).
function dock(relay = false) {
  const show = KB.on && (!pdf.on || S.pdfOnly) && keysRoom();
  if (dockEl.hidden !== show) return;
  dockEl.hidden = !show;
  document.body.dataset.keys = show ? "on" : "off";
  if (show) kb.remeasure(); // (measured again: its size may have changed while hidden)
  renderHear(); // (the chips for ▶: at the keyboard's left end, or in the stretch's controls)
  if (show) drawKeys();
  if (relay && S.ready && !pdf.on) { clearTimeout(resizeTimer); relayout(); }
  else if (relay && S.pdfOnly && pdf.on) { clearTimeout(resizeTimer); sized(); }
}
// The keys lit: what ▶ sounds, and every strike on screen (a strike's on a key both have).
function keysLit() {
  const keys = new Map(KB.play);
  for (const [m, L] of peekKeys()) keys.set(m, L);
  return keys;
}
// Draw the keyboard when what it shows changed (and it's shown). While a song or a view loads it
// stays as it is (v80's first build drew a C3–B5 placeholder while a song loaded, and the old view's
// range at another width while a view did) — only what's lit may change: the next range is the new
// view's (placed).
function drawKeys() {
  const out = shellKeys();
  if (dockEl.hidden && !out) { kb.forget(); return; }
  const lit = keysLit(), [lo, hi] = loading() && KB.range ? KB.range : stripRange(lit);
  KB.range = [lo, hi];
  // (the fingering on — the shell's Piano only: a keyboard note in its fingering hand's colour; numbers:
  // its digit where a press shows it or ▶ comes to a new position; hand: the drawn hand there instead)
  const mode = out ? fingMode() : "off";
  const keys = new Map();
  for (const [m, L] of lit) {
    const n = mode !== "off" && L.id != null ? fingOf(L.id) : null;
    const hand = n ? (n.h === "l" ? "lh" : "rh") : L.hand;
    keys.set(m, { hand, fill: HAND[hand], letter: L.label.letter, acc: L.label.acc || "", ...(mode === "num" && n && n.f > 0 && (L.peek || L.fd) ? { finger: n.f } : {}) });
  }
  if (out) { // (the one-page shell's Piano: one keyboard, its own)
    fingButton();
    out.draw(keys, [lo, hi], mode === "hand");
    if (mode === "hand") handShow();
  }
  if (dockEl.hidden) { kb.forget(); return; }
  kb.update({ lit: keys, range: [lo, hi] });
}
// The one-page shell's keyboard (its Piano module, shell/pianoview.js), when it's the Score's: it
// stays where it is whether the Score shows or not — the Score is laid out above it, as beside Sing
// — and plays and lights what this page's keyboard would (resonatePlay.press / lift; its keys and
// range drawn by `draw`), with what ▶ plays at its left end (`host`). Play's own dock never shows
// there (play.html keeps it). → { draw(lit, range), host() → { row, box, strip } | null,
// height() → px } or null (play.html, or the shell's Piano off).
const shellKeys = () => window.resonatePlay?.shellKeys?.() || null;
// A song or a view on its way (shown: placed()). (A PDF only has no range to wait for.)
const loading = () => !!S.song && !S.ready && !S.failed && !pdf.on && !S.pdfOnly;

// The keyboard's range: the view's notes in whole octaves C…B (C3–B5 at least) — and the keys lit
// (midis), which are the view's anyway.
function stripRange(lit) {
  const v = S.v;
  if (!v) return [48, 83];
  if (!v.range) {
    let lo = Infinity, hi = -Infinity;
    for (const id of v.ids || []) {
      const f = S.P.facts.get(id);
      if (f && Number.isFinite(f.midi)) { lo = Math.min(lo, f.midi); hi = Math.max(hi, f.midi); }
    }
    v.range = [lo, hi];
  }
  let [lo, hi] = v.range;
  for (const m of lit.keys()) { lo = Math.min(lo, m); hi = Math.max(hi, m); }
  lo = Math.min(48, Number.isFinite(lo) ? 12 * Math.floor(lo / 12) : 48);
  hi = Math.max(83, Number.isFinite(hi) ? 12 * Math.floor(hi / 12) + 11 : 83);
  return [Math.max(0, lo), Math.min(127, hi)];
}
// ---------------------------------------------------------------------------
// Fingering (E7, docs/FINGERING.md): a hand and a finger for every note of the keyboard part —
// fingering.js (the record, the Worker running finger.js), stored with the song (a sample's in
// memory), worked out again when another algorithm, hand size, tempo or MusicXML makes it stale —
// shown only on the one-page shell's Piano while it's the Score's (shellKeys: play.html's docked
// keyboard gets none). The Piano's #fing (pianoview.js) shows while the view draws fingered notes and
// cycles off → numbers → hand. On (numbers or hand), the fingering's hands rule: a keyboard note
// lights in its fingering hand's colour (handOf, drawKeys), the RH / LH chips mute by it
// (groupOfEl), a one-hand view plays what its hand takes (playKeep). Numbers: a press on the music
// (a double-tapped chord's too) shows every digit it lights; ▶, each hand's first notes in a new
// position (fingSeen); a key pressed on the keyboard, another part, a grace note or `w`: none.
// Hand: the drawn hand (hand.js, on the Piano: forScore().hands()) — ▶ feeds it what it schedules
// (handFeed) and moves it every frame on its own clock (tvNow); idle, it shows a press's chord or the
// stretch picked's first onset (handPose). Off is the keyboard and ▶ exactly as without it.

const F = {
  song: null,      // the song it's for
  state: "none",   // "wait" (shown soon: asked once placed) | "pending" (being worked out) | "ready" | "none" (no keyboard part, a PDF only, failed)
  stored: null,    // the song's record's fing (library.js), as loadSong read it
  rec: null,       // the record in use (fingering.js: { v, alg, hand, bpm, sig, at, ms, n, fr })
  idx: null,       // note id → { h, f, p, x }
  list: null,      // [{ id, q, h, f, p }] by written q (the stretch's first onset: the drawn hand)
  from: null,      // "stored" | "computed"
  computed: 0,     // worked out on this page (the Score's)
  counts: null, view: null, on: false, t: null, err: null, gen: 0,
};
function fingReset(id) {
  F.gen++;
  Object.assign(F, { song: id, state: "wait", stored: null, rec: null, idx: null, list: null, from: null, counts: null, view: null, on: false, t: null, err: null }); // (on: the hands' rules aren't in effect for this song until its fingering comes — fingChanged then lays ▶ again)
}
// The song shown: its stored fingering if it's still the right one, else worked out (the Worker), in
// idle time after the music shows — one step a task (the timeline, Sing's tempo, then the notes). The
// shell's Score only (with the Piano off too: ready when it comes, and for an assistant).
async function fingStart(id) {
  if (S.song !== id || F.song !== id || F.state !== "wait" || !S.P || S.pdfOnly || S.failed) return;
  if (!window.resonatePlay?.region) { F.state = "none"; return; } // (play.html: no keyboard shows it — the shell's Score only)
  if (!S.T) { songTime(); idle(() => fingStart(id)); return; }
  if (S.sing === undefined && S.xml) { songSing(); idle(() => fingStart(id)); return; }
  const gen = F.gen;
  F.state = "pending";
  F.t = { start: performance.now() };
  let out = null;
  try {
    out = await fingeringFor({ id, xml: S.xml, P: S.P, T: songTime(), bpm: tempoBase(), stored: S.unf || S.shift || S.vshift ? null : F.stored, rev: S.rev, from: "score", keep: !S.unf && !S.shift && !S.vshift });
  } catch (err) {
    console.warn("fingering", err);
    if (gen === F.gen) { F.state = "none"; F.err = String(err?.message || err); fingButton(); }
    return;
  }
  if (gen !== F.gen || S.song !== id) return;
  if (!out) { F.state = "none"; F.t.ready = performance.now(); fingButton(); return; }
  F.rec = out.rec;
  F.from = out.computed ? "computed" : "stored";
  if (out.computed) F.computed++;
  F.idx = new Map();
  let moved = 0, wide = 0;
  for (const [nid, [h, f, p, x]] of Object.entries(out.rec.n)) {
    F.idx.set(nid, { h, f, p, x });
    if (x.includes("m")) moved++;
    if (x.includes("w")) wide++;
  }
  F.counts = { notes: F.idx.size, moved, wide };
  F.list = [...F.idx].map(([nid, n]) => ({ id: nid, q: S.Tid?.get(nid)?.q, ...n })).filter((x) => Number.isFinite(x.q)).sort((a, b) => a.q - b.q);
  F.state = "ready";
  F.t.ready = performance.now();
  F.t.build = out.items;
  fingChanged();
  remote.changedSoon();
  shareFing();
}
// The fingering as text for assistants (fingertext.js → assist.js's score_fingering row), once an
// assistant has ever connected; the row is sent again only when the record changes (assist.js keys it).
function shareFing() {
  const id = S.song, rec = fingRec();
  if (!rec || !S.P || S.pdfOnly || spaceChanged()) return;
  hasAssistant().then((yes) => {
    if (!yes || S.song !== id || fingRec() !== rec) return;
    const data = fingerText({ fing: rec, T: songTime(), numberOf, title: S.title, song: id, facts: S.P.facts, doc: S.P.doc });
    if (data) shareFingering(id, data);
  }).catch((err) => console.warn("fingering: share", err));
}
// (an assistant connected after the song opened — assist.js says so once: its fingering now)
window.addEventListener("resonate:assistant", () => shareFing());
const fingRec = () => (F.state === "ready" && F.song === S.song ? F.rec : null);
// A note's fingering: { h, f, p, x } — null while there's none (pending, another part).
const fingOf = (id) => (F.state === "ready" ? F.idx.get(id) || null : null);
// The view has fingered notes to show, on the shell's Piano, with the music shown.
function fingAvail() {
  if (F.state !== "ready" || F.song !== S.song || !S.ready || !S.v || pdf.on || S.pdfOnly || !shellKeys()) return false;
  if (F.view?.v !== S.v) F.view = { v: S.v, has: (S.v.ids || []).some((nid) => F.idx.has(nid)) };
  return F.view.has;
}
// The mode in effect: the Piano's #fing — "off" whenever there's nothing to show.
const fingMode = () => (fingAvail() ? shellKeys().fingers?.() || "off" : "off");
const fingOn = () => fingMode() !== "off";
// #fing shown or not (as the keys: it stays as it is while a song or a view loads).
function fingButton() {
  if (loading()) return;
  // (this song's fingering not known yet — asked once placed, or being worked out: #fing stays as it
  // was, so another fingered song's open doesn't hide and show it — the keys and chips re-laid twice)
  if (S.ready && F.song === S.song && (F.state === "wait" || F.state === "pending") && !pdf.on && !S.pdfOnly && !S.failed) return;
  shellKeys()?.fingering?.(fingAvail());
}
// The mode changed (#fing), or the fingering came: the keys again — and when the hands' rules came or
// went while ▶ plays, what it plays laid again from now (rehear: the chips, a one-hand view).
function fingChanged() {
  const on = fingOn();
  if (on !== F.on) {
    F.on = on;
    PB.fingAt = null;
    if (PB.state !== "idle" || PB.starting) rehear();
  }
  drawKeys();
  // (the drawn hand turned on while ▶ plays: what's already scheduled, now — the rest comes as it's scheduled)
  if (fingMode() === "hand" && PB.state !== "idle" && PB.piano) handFeed(PB.sched);
}
// The drawn hand while ▶ doesn't play (mode "hand"): each hand's position — a press on the music's
// chord (held: pressed; let go: up, shown HIDE_AFTER more), else the first onset of the stretch or
// chord picked (shown just before it's struck) — with the fingers that play it.
// → { r?, l?: { keys: [m1…m5], down: [{ f, midi }], strike, up } } | null
function handPose() {
  if (fingMode() !== "hand" || !F.rec || PB.state !== "idle" || PB.starting) return null;
  const fr = F.rec.fr, out = {};
  const put = (h, p, f, id, how) => {
    if (!(p >= 0) || !fr[h]?.[p]) return;
    const g = (out[h] ||= { p, down: [], ...how });
    const midi = S.P.facts.get(id)?.midi;
    if (g.p === p && f > 0 && Number.isFinite(midi)) g.down.push({ f, midi });
  };
  const pk = peeks.findLast((x) => !x.kb && x.items.length);
  if (pk) for (const it of pk.items) { const n = fingOf(it.id); if (n) put(n.h, n.p, n.f, it.id, { strike: true, up: !pk.held }); }
  else if (S.sel && F.list) {
    const sel = S.sel, only = sel.note ? new Set(sel.note.ids) : null, keep = playKeep(), first = {};
    let lo = 0, hi = F.list.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (F.list[mid].q < sel.q0 - EPS) lo = mid + 1; else hi = mid; }
    for (let i = lo; i < F.list.length && F.list[i].q < sel.end - EPS; i++) {
      const x = F.list[i];
      if (first.r != null && first.l != null && x.q > Math.max(first.r, first.l) + EPS) break;
      if (only ? !only.has(x.id) : !keep(S.Tid.get(x.id) || {})) continue;
      first[x.h] ??= x.q;
      if (Math.abs(x.q - first[x.h]) < EPS) put(x.h, x.p, x.f, x.id, { strike: false, up: false });
    }
  }
  const res = {};
  for (const h of ["r", "l"]) if (out[h]?.down.length) res[h] = { keys: fr[h][out[h].p].slice(1), down: out[h].down, strike: out[h].strike, up: out[h].up };
  return res.r || res.l ? res : null;
}
const handsOn = () => (fingMode() === "hand" ? shellKeys()?.hands?.() || null : null);
function handShow() {
  const H = handsOn();
  if (H && PB.state === "idle" && !PB.starting) H.show(handPose(), tvNow());
}
// ▶'s notes the hand plays: heard, fingered (a finger, not `w`), not grace notes — their position's keys.
function handFeed(list) {
  const H = handsOn();
  if (!H || !F.rec) return;
  const out = [];
  for (const x of list) {
    if (x.bar || x.rest || x.muted) continue;
    const n = fingOf(x.id);
    if (!n || !(n.f > 0) || n.x.includes("w") || S.P.facts.get(x.id)?.grace) continue;
    const k = F.rec.fr[n.h]?.[n.p];
    if (k) out.push({ id: x.id, h: n.h, f: n.f, midi: x.midi, keys: k.slice(1), fid: n.p, t: x.when, d: x.end - x.when, round: x.round ?? 0 });
  }
  if (out.length) H.notes(out, tvNow());
}
// ▶'s clock for the hand, smoothed: the audio clock (what's heard: less the output latency) moves in
// render-quantum steps — unevenly on some outputs —, so the hand follows the wall clock, re-anchored
// to the audio clock whenever they're more than 20 ms apart.
const VC = { off: 0 };
function tvNow() {
  const p = performance.now() / 1000, a = PB.state !== "idle" ? PB.a : ac; // (idle too: one clock for a press's hand and ▶'s)
  if (a && a.state === "running") {
    const at = a.currentTime - (a.outputLatency || a.baseLatency || 0);
    if (Math.abs(p + VC.off - at) > 0.02) VC.off = at - p;
  }
  return p + VC.off;
}

// ---------------------------------------------------------------------------
// What ▶ plays (v80): the owner — "I want to see the full score so I can see the lyrics and the
// vocal melody, but I only want to play the piano part". In a view with more than one thing to
// hear, a chip each, coloured as the keys it lights — the Full score: the sung part(s) "Voice"
// (several: their names, else Voice 1, 2), the piano "Piano" (both hands' colours) and any other
// part that plays by its name (a generic one — Piano Man's accordion cue staff, which the converter
// calls "Voice" — by its place: "Part 3"); a full score that is only the piano (the tune inside it,
// The Longest Time) or a hymn's pair: RH / LH; Both: RH / LH (a hymn's two parts too); one hand and
// Melody: none. A tap mutes or unmutes it for ▶ and ⟳ (pressed = heard); at least one stays on.
// Kept per song and view in resonate.play[id].hear = { score: [muted keys], both: [...] } (keys:
// a part id, or part|staff for a hand). Where: the keyboard's left end (🎹 on: always there, beside
// the keys they colour — reachable before ▶), else the stretch's controls (#selbar: with a stretch,
// and while ▶ plays). A muted part's notes stay on the schedule — not lit, not struck (v80 lit them
// lighter: "I would expect it to not highlight those notes") — and count neither in a unison nor in
// a chord's loudness (playtime track's hear). A change while playing
// takes effect at once: what hasn't started is scheduled again, what a newly muted part sounds is
// damped (a part unmuted comes in at its next note). A press (peek) sounds what is pressed, always.

const GENERIC = /^(?:|voice|voices|vocals?|voice oohs|vox|melody|tune|piano|keyboard|part|part \d+|staff|staff \d+|instrument|instrument \d+|untitled.*|p\d+)$/i;
// The view's groups: [{ key, label, hand (voice | piano | rh | lh | part), test(part, staff) }]
// in score order — none when there's one thing to hear.
function hearGroups() {
  const P = S.P, plan = P?.views[S.view];
  if (!plan) return [];
  if (S.hear && S.hear.P === P && S.hear.view === S.view) return S.hear.groups;
  const both = P.views.both, info = new Map(P.parts.map((p) => [p.id, p]));
  const staves = (pid) => info.get(pid)?.staves || 1;
  const hands = (pid) => [
    { key: pid + "|1", label: "RH", hand: "rh", test: (p, s) => p === pid && s < 2 },
    { key: pid + "|2", label: "LH", hand: "lh", test: (p, s) => p === pid && s >= 2 },
  ];
  const whole = (pid, o) => ({ key: pid, test: (p) => p === pid, ...o });
  let groups = [];
  if (plan.kind === "score" || (plan.kind === "parts" && plan.parts.length > 1)) {
    const keyboard = plan.kind === "score" && both && (both.kind === "piano" || both.kind === "hymn") ? both.parts : [];
    const sung = (plan.kind === "score" ? plan.sung : P.views.score?.sung) || [];
    const voices = plan.parts.filter((pid) => sung.includes(pid) && !keyboard.includes(pid));
    const named = (pid) => { const n = (info.get(pid)?.name || "").replace(/\s+/g, " ").trim(); return GENERIC.test(n) ? "" : n; };
    // (several singers: their names when each has its own, else Voice 1, 2 …)
    const vn = voices.map(named);
    const vnames = voices.length > 1 && vn.every((n, i) => n && vn.indexOf(n) === i) ? vn : voices.map((_, i) => (voices.length > 1 ? `Voice ${i + 1}` : "Voice"));
    plan.parts.forEach((pid, i) => {
      if (voices.includes(pid)) groups.push(whole(pid, { label: vnames[voices.indexOf(pid)], hand: "voice" }));
      else if (keyboard.includes(pid)) {
        if (both.kind === "piano" && plan.only?.[pid] != null) groups.push(whole(pid, plan.only[pid] === 1 ? { label: "RH", hand: "rh" } : { label: "LH", hand: "lh" }));
        else if (both.kind === "piano") groups.push(whole(pid, { label: "Piano", hand: "piano" }));
        else groups.push(whole(pid, pid === both.parts[1] ? { label: "LH", hand: "lh" } : { label: "RH", hand: "rh" }));
      } else groups.push(whole(pid, { label: named(pid) || `Part ${i + 1}`, hand: "part" }));
    });
    // (a name another chip already has — "Voice" twice, "Piano" — goes by its place instead)
    for (const [i, g] of groups.entries()) if (groups.some((o, j) => j < i && o.label.toLowerCase() === g.label.toLowerCase())) g.label = `Part ${plan.parts.indexOf(g.key) + 1}`;
    // (the full score is the piano alone — the tune inside it: its hands)
    if (groups.length === 1 && groups[0].hand === "piano" && staves(groups[0].key) >= 2) groups = hands(groups[0].key);
  } else if (plan.kind === "piano" && plan.staff == null && plan.parts.length === 1 && staves(plan.parts[0]) >= 2) {
    groups = hands(plan.parts[0]);
  } else if (plan.kind === "hymn" && plan.parts.length === 2) {
    groups = plan.parts.map((pid, i) => whole(pid, i ? { label: "LH", hand: "lh" } : { label: "RH", hand: "rh" }));
  }
  if (groups.length < 2) groups = [];
  S.hear = { P, view: S.view, groups };
  return groups;
}
// The group a note (part, staff number) belongs to, or null.
function groupOf(part, staff) {
  for (const g of hearGroups()) if (g.test(part, staff)) return g;
  return null;
}
// The group a timeline element belongs to: as groupOf — but with the fingering on, a keyboard note's
// RH / LH chip is its fingering hand's (G3 written on the treble staff, moved to the left hand, is
// muted with the LH). on: fingOn(), when the caller has it.
function groupOfEl(e, on = fingOn()) {
  const g = groupOf(e.part, e.staff);
  if (!on || !g || (g.hand !== "rh" && g.hand !== "lh")) return g;
  const n = fingOf(e.id);
  if (!n) return g;
  const want = n.h === "l" ? "lh" : "rh";
  return g.hand === want ? g : hearGroups().find((o) => o.hand === want) || g;
}
// The muted groups' keys in the shown view (never all of them: a record that says so hears all).
function mutedKeys() {
  const groups = hearGroups();
  const list = groups.length ? S.st.hear?.[S.view] : null;
  const keys = new Set(Array.isArray(list) ? list.filter((k) => groups.some((g) => g.key === k)) : []);
  return keys.size >= groups.length ? new Set() : keys;
}
// The groups made louder (the owner, v209: "make the voice louder than the left and right hands …
// similar notes in the chords … I cannot hear the melody"): the voice chip's third state — heard,
// louder, muted. Kept per song and view in resonate.play[id].loud = { score: [keys] }; only voice
// chips, and never one muted.
function loudKeys() {
  const groups = hearGroups(), muted = mutedKeys();
  const list = groups.length ? S.st.loud?.[S.view] : null;
  return new Set(Array.isArray(list) ? list.filter((k) => !muted.has(k) && groups.some((g) => g.key === k && g.hand === "voice")) : []);
}
// For playtime track: (el) → louder; null when none is.
function loudOf() {
  const loud = loudKeys();
  if (!loud.size) return null;
  const on = fingOn();
  return (e) => loud.has(groupOfEl(e, on)?.key);
}
const LOUD = 1.6, SOFT = 0.62; // (a louder part's notes; everything else then: ~8 dB between them)
// For playtime track: (el) → heard; null when everything is heard (v79's schedule exactly).
function hearOf() {
  const muted = mutedKeys();
  if (!muted.size) return null;
  const on = fingOn();
  return (e) => !muted.has(groupOfEl(e, on)?.key);
}

// The chips: in the dock beside the keys when the keyboard shows and the keys keep room, else in
// the stretch's controls (shown with them). While a song or a view loads the chips stay as they
// are (v80's first build hid them for the load — the keys redrawn wider, then narrower again).
let hearDrawn = "", hearShape = ""; // (the chips drawn — with their state; without it)
function renderHear() {
  if (loading()) return;
  const groups = S.ready && !pdf.on ? hearGroups() : [];
  const muted = mutedKeys(), loud = loudKeys();
  hearEl.hidden = groups.length < 2;
  hearShape = groups.map((g) => g.key + "=" + g.label + "=" + g.hand).join(",");
  const key = groups.map((g) => g.key + (muted.has(g.key) ? "-" : loud.has(g.key) ? "!" : "+")).join(",") + " " + hearShape;
  if (key !== hearDrawn) {
    hearDrawn = key;
    hearEl.replaceChildren(...groups.map((g) => {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.key = g.key;
      b.dataset.hand = g.hand;
      b.textContent = g.label;
      b.title = g.label;
      b.setAttribute("aria-pressed", String(!muted.has(g.key)));
      if (loud.has(g.key)) {
        b.dataset.loud = "";
        b.insertAdjacentHTML("afterbegin", LOUD_ICON);
        b.title = g.label + " louder";
      }
      return b;
    }));
  }
  placeHear();
}
// Where the chips go: beside the keys while the keys keep KEY_MIN px a white key there (the view's
// range across what the chips leave of the dock) — on a phone with 🎹 on, or a narrow Split View,
// three chips left Piano Man's six octaves 2.6–3.7 px a key: there they go in the stretch's controls,
// as with the keyboard off. The rule reads the dock's width, never where the chips are now, so a
// move can't undo itself.
const KEY_MIN = 8;
let hearFit = { key: "", fit: true };
// (the keyboard the chips go beside: Play's dock, or the one-page shell's Piano — { row: the flex
// row, box: where the chips go in it, strip: the keys })
function keysRow() {
  if (!dockEl.hidden) return { row: dockEl, box: dockEl, strip: stripEl };
  return shellKeys()?.host?.() || null;
}
function placeHear() {
  let home = null;
  const kr = hearEl.hidden ? null : keysRow();
  const keysH = () => (kr.strip === stripEl && kb.size().h) || kr.strip.getBoundingClientRect().height;
  const put = () => { if (hearEl.parentNode !== kr.box) kr.box === kr.row ? kr.row.insertBefore(hearEl, kr.strip) : kr.box.append(hearEl); };
  if (kr) {
    const cs = getComputedStyle(kr.row);
    const inner = kr.row.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const rows = hearRowsFor(keysH());
    const [lo, hi] = stripRange(new Map());
    // (the fingering's #fing at the row's right end takes its width too: the chips give way first)
    const fw = kr.fing && !kr.fing.hidden ? kr.fing.getBoundingClientRect().width + (parseFloat(cs.columnGap) || 0) : 0;
    const key = `${kr.strip === stripEl ? "dock" : "shell"} ${Math.round(inner)} ${rows} ${lo}-${hi} ${Math.round(fw)} ${hearShape}`;
    if (hearFit.key !== key) {
      put();
      setRows(rows);
      let whites = 0;
      for (let m = lo; m <= hi; m++) if (WHITE.has(m % 12)) whites++;
      const keysW = inner - hearEl.getBoundingClientRect().width - (parseFloat(cs.columnGap) || 0) - fw;
      hearFit = { key, fit: keysW >= KEY_MIN * whites, keysW: Math.round(keysW), whites, fw: Math.round(fw) };
    }
    if (hearFit.fit) home = kr.box;
  }
  if (home) put();
  else if (hearEl.parentNode !== selbar) selbar.insertBefore(hearEl, selMarkBtn);
  setRows(home ? hearRowsFor(keysH()) : 1);
  if (!home && !selbar.hidden) placeSelbar("keep");
}
// In the dock the chips fill the keys' height in rows of 44 px (two in portrait), then columns.
const hearRowsFor = (h) => Math.max(1, Math.floor((h + 6) / 50));
function setRows(n) {
  if (hearEl.style.getPropertyValue("--rows") !== String(n)) hearEl.style.setProperty("--rows", String(n));
}
hearEl.addEventListener("click", (e) => {
  const b = e.target.closest?.("button[data-key]");
  b?.blur(); // (the pedal's Space / Enter turn pages, not this chip again — in the shell's keyboard bar too)
  if (!S.ready) return; // (a song or a view loading: the chips shown are the last one's)
  if (b && !toggleHear(b.dataset.key)) {
    // (the one heard can't be muted: a shake says so, no words)
    b.classList.remove("nope");
    void b.offsetWidth;
    b.classList.add("nope");
  }
});
const LOUD_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" style="vertical-align:-3px;margin-right:3px"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
// → false when refused (the last one heard). A voice chip goes heard → louder → muted → heard.
function toggleHear(key) {
  const groups = hearGroups();
  const g = groups.find((o) => o.key === key);
  if (!g) return true;
  const muted = mutedKeys(), loud = loudKeys();
  if (muted.has(key)) muted.delete(key);
  else if (g.hand === "voice" && !loud.has(key)) loud.add(key);
  else if (muted.size + 1 < groups.length) { muted.add(key); loud.delete(key); }
  else if (loud.has(key)) loud.delete(key); // (the one heard: back to as written)
  else return false; // (at least one heard)
  const l = S.st.loud && typeof S.st.loud === "object" && !Array.isArray(S.st.loud) ? { ...S.st.loud } : {};
  if (loud.size) l[S.view] = [...loud];
  else delete l[S.view];
  if (Object.keys(l).length) S.st.loud = l;
  else delete S.st.loud;
  const h = S.st.hear && typeof S.st.hear === "object" && !Array.isArray(S.st.hear) ? { ...S.st.hear } : {};
  if (muted.size) h[S.view] = groups.filter((g) => muted.has(g.key)).map((g) => g.key);
  else delete h[S.view];
  if (Object.keys(h).length) S.st.hear = h;
  else delete S.st.hear;
  saveState();
  renderHear();
  rehear();
  return true;
}

// ---------------------------------------------------------------------------
// A stretch of the music (S.sel), picked by dragging over the page: written time [q0, end) — from
// an onset (a column: where the view's notes or rests start, every staff of a system) to the
// onset after the last one picked, so its rhythm, a rest at its end too, is kept. Drawn like a
// text selection, a band a system over all its staves, from the written times again after every
// drawing (a new layout, a turn, another view — where that view has onsets in it). Another song
// lets go of it. A new drag picks only on the page(s) shown.

const EPS = 1e-6;
const geoCache = new WeakMap(); // a .page element → its systems (pageGeo)

// The song's timeline (playtime.js), built once a song.
function songTime() {
  if (!S.T && S.P) {
    const t = performance.now();
    S.T = timeline(S.P.doc, S.P.facts);
    S.Tid = new Map(S.T.els.map((e) => [e.id, e]));
    S.t.timeline = ms(t);
  }
  return S.T;
}
// Sing's reading of the song (musicxml.js parseMusicXml): its performance order — the written bar
// of each bar it sings, repeats, endings, D.S. / To Coda / Fine taken — and its tempo at 100%.
// null: Sing can't read it (the written order, the score's own tempo).
function songSing() {
  if (S.sing === undefined && S.xml) {
    const t = performance.now();
    try {
      const sc = parseMusicXml(S.xml);
      let minor = false;
      try { minor = guessMinor(sc); } catch {}
      S.sing = { order: sc.measureOf || null, tempo: sc.tempo, minor };
    } catch (err) { console.info("play: Sing's order", err?.message); S.sing = null; }
    S.t.order = ms(t);
  }
  return S.sing;
}
const viewKeep = () => { const plan = S.P.views[S.view]; return (e) => keeps(plan, e.part, e.staff, e.voice); };
// What ▶ plays of the view: what it draws — but with the fingering on, a one-hand view plays the
// keyboard notes its hand takes (the left hand's view: G3, written on the treble staff and moved to
// the left hand, played and lit on the keys, no head drawn; the right hand's leaves it out).
function playKeep() {
  const vk = viewKeep(), side = S.view === "rh" ? "r" : S.view === "lh" ? "l" : null;
  if (!side || !fingOn()) return vk;
  return (e) => { const n = fingOf(e.id); return n ? n.h === side : vk(e); };
}
function viewOnsets() {
  if (!S.qs || S.qs.view !== S.view) S.qs = { view: S.view, qs: onsets(songTime(), viewKeep()) };
  return S.qs.qs;
}

// A shown page's systems, top to bottom: { top, bottom (its staves' outer lines), left, right,
// cols: [{ q, x0, x1, br (the right end of its bar) }] (each onset's heads and rests, accidentals
// and grace notes in) left to right } in px from the page element's corner. A whole-bar rest is
// drawn in the middle of its bar but starts it: it makes a column only where nothing else starts
// with the bar (a bar all staves rest), kept between its neighbours — else Killing's intro, the
// left hand resting under the tune, stretched the bar's first column over half the bar.
function pageGeo(pg) {
  let out = geoCache.get(pg);
  if (out) return out;
  songTime();
  const t0 = performance.now();
  const pr = pg.getBoundingClientRect();
  const bySys = new Map(); // g.system → { cols, whole (whole-bar rests), graces } by onset
  const ends = new Map();  // g.measure → the x its staff lines end at (its barline)
  const barEnd = (m) => {
    let x = ends.get(m);
    if (x === undefined) {
      x = null;
      for (const st of m.querySelectorAll(":scope > g.staff")) {
        const line = st.querySelector(":scope > path");
        if (line) { const r = line.getBoundingClientRect(); if (r.width) x = Math.max(x ?? -Infinity, r.right - pr.left); }
      }
      ends.set(m, x);
    }
    return x;
  };
  for (const el of pg.querySelectorAll("g.note, g.rest, g.mRest, g.multiRest")) {
    const e = S.Tid.get(el.id);
    if (!e || el.getAttribute("visibility") === "hidden") continue;
    const sys = el.closest("g.system");
    if (!sys) continue;
    const note = el.matches("g.note");
    const r = ((note && el.querySelector(":scope > g.notehead")) || el).getBoundingClientRect();
    if (!r.width && !r.height) continue;
    let x0 = r.left;
    const ac = note && el.querySelector(":scope > g.accid");
    if (ac) { const a = ac.getBoundingClientRect(); if (a.width) x0 = Math.min(x0, a.left); }
    let o = bySys.get(sys);
    if (!o) bySys.set(sys, (o = { cols: new Map(), whole: new Map(), graces: [] }));
    const key = Math.round(e.q * 1e4);
    if (e.grace) { o.graces.push({ key, x0: x0 - pr.left }); continue; }
    const into = e.mrest || (!note && el.matches("g.mRest, g.multiRest")) ? o.whole : o.cols;
    const c = into.get(key);
    if (c) { c.x0 = Math.min(c.x0, x0 - pr.left); c.x1 = Math.max(c.x1, r.right - pr.left); }
    else into.set(key, { q: e.q, x0: x0 - pr.left, x1: r.right - pr.left, m: el.closest("g.measure") });
  }
  out = [];
  for (const sys of pg.querySelectorAll("g.system")) {
    const bars = sys.querySelectorAll("g.measure");
    if (!bars.length) continue;
    let top = Infinity, bottom = -Infinity, left = Infinity, right = -Infinity;
    for (const m of [bars[0], bars[bars.length - 1]]) {
      for (const st of m.querySelectorAll(":scope > g.staff")) {
        const lines = [];
        for (const c of st.children) { if (c.nodeName.toLowerCase() !== "path" || lines.length === 5) break; lines.push(c); }
        if (!lines.length) continue;
        const a = lines[0].getBoundingClientRect(), b = lines[lines.length - 1].getBoundingClientRect();
        top = Math.min(top, a.top, b.top); bottom = Math.max(bottom, a.bottom, b.bottom);
        left = Math.min(left, a.left); right = Math.max(right, a.right, b.right);
      }
    }
    if (!(bottom > top)) continue;
    const o = bySys.get(sys) || { cols: new Map(), whole: new Map(), graces: [] };
    for (const [key, c] of o.whole) if (!o.cols.has(key)) o.cols.set(key, { ...c, whole: true });
    for (const g of o.graces) { const c = o.cols.get(g.key); if (c) c.x0 = Math.min(c.x0, g.x0); }
    const cols = [...o.cols.values()].sort((a, b) => a.q - b.q);
    cols.forEach((c, i) => {
      // (a whole-bar rest's column between its neighbours, as near its rest as they allow)
      if (c.whole) {
        const lo = i > 0 ? cols[i - 1].x1 + 1 : -Infinity, hi = i + 1 < cols.length ? cols[i + 1].x0 - 1 : Infinity;
        const w = Math.min(c.x1 - c.x0, Math.max(1, hi - lo));
        if (c.x1 > hi) { c.x1 = hi; c.x0 = hi - w; }
        if (c.x0 < lo) { c.x0 = lo; c.x1 = lo + w; }
      }
      c.br = c.m ? barEnd(c.m) : null;
    });
    out.push({ el: sys, top: top - pr.top, bottom: bottom - pr.top, left: left - pr.left, right: right - pr.left, cols });
  }
  out.sort((a, b) => a.top - b.top);
  geoCache.set(pg, out);
  S.t.geo = ms(t0);
  return out;
}
// Where two columns' shares of the line meet: their bar's barline when they're in two bars (a
// finger lifted just short of a barline ends the stretch in that bar — v79 took the next bar's
// first beat in), else halfway.
const edge = (a, b) => (a.m !== b.m && a.br != null && a.br >= a.x1 - 1 && a.br <= b.x0 + 1 ? a.br : (a.x1 + b.x0) / 2);

// The onset under a point (client px): on the page under it (the nearer of a spread's two), the
// system nearest it, the column whose share of the line holds it. → { q, page, col } or null
// (nothing drawn there).
function colAt(x, y) {
  let best = null;
  for (const pg of stage.querySelectorAll(".page")) {
    const r = pg.getBoundingClientRect();
    const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
    if (!best || dx < best.dx) best = { pg, r, dx };
  }
  if (!best) return null;
  const px = (x - best.r.left) / MG.z, py = (y - best.r.top) / MG.z; // (magnified: the page's own units)
  let sys = null, sd = Infinity;
  for (const s of pageGeo(best.pg)) {
    if (!s.cols.length) continue;
    const d = py < s.top ? s.top - py : py > s.bottom ? py - s.bottom : 0;
    if (d < sd) { sd = d; sys = s; }
  }
  if (!sys) return null;
  const c = sys.cols;
  let i = 0;
  while (i + 1 < c.length && px >= edge(c[i], c[i + 1])) i++;
  return { q: c[i].q, page: Number(best.pg.dataset.page), col: i };
}

// The finger moved (g: the press): from the press's onset to the finger's, either way.
function pickSel(g) {
  const f = colAt(g.fx, g.fy);
  if (!f || !g.anchor) return;
  setSel(Math.min(g.anchor.q, f.q), Math.max(g.anchor.q, f.q));
}
function setSel(q0, q1) {
  const end = nextOnset(viewOnsets(), q1, songTime().length);
  if (S.sel && !S.sel.note && Math.abs(S.sel.q0 - q0) < EPS && Math.abs(S.sel.end - end) < EPS) return;
  S.sel = { q0, q1, end };
  drawSel("place");
}
// One chord picked (a double-tap; ids: the heads its press strikes — one staff, one moment): a
// selection of its own, S.sel = { q0, q1: q0, end, note: { ids } } — end = q0 + their longest
// written length, within the bar (▶ plays just them for it, ⟳ round after round; grace notes alone:
// to the view's next onset). Drawn as a band round the chord on its staff (noteBand).
function selectNote(ids) {
  const sel = noteSel(ids);
  if (!sel) return;
  if (PB.kind === "span" && PB.state !== "idle") stopPlay(); // (as a new stretch: the old one's playing stops)
  S.sel = sel;
  drawSel("place");
  focusSoon();
}
// ids → that selection (null: no note among them).
function noteSel(ids) {
  const T = songTime();
  const els = ids.map((id) => S.Tid.get(id)).filter((e) => e && !e.rest);
  if (!els.length) return null;
  const q0 = Math.min(...els.map((e) => e.q)), bar = T.bars[barAt(T, q0)];
  let end = Math.min(q0 + Math.max(...els.map((e) => e.d)), bar.q + bar.len);
  if (!(end > q0 + EPS)) end = nextOnset(viewOnsets(), q0, T.length);
  return { q0, q1: q0, end, note: { ids: els.map((e) => e.id) } };
}
// The selection as scoretext.js takes it: { q0, end, ids? }.
const selSpan = () => (S.sel ? { q0: S.sel.q0, end: S.sel.end, ...(S.sel.note ? { ids: S.sel.note.ids } : {}) } : null);
function clearSel() {
  if (!S.sel) return;
  S.sel = null;
  drawSel();
}

// The bands: a system's share of [q0, end) — from where its first onset's share of the line
// starts (halfway from the onset before, or the barline; the line's start when the stretch began
// on an earlier line) to where its last one's ends (the line's end when it goes on).
// why: placeSelbar's — "place" (a stretch picked, a new drawing), "auto" (a turn the music made).
function drawSel(why = "place") {
  for (const b of stage.querySelectorAll(".page .sel")) b.remove();
  // (a chord picked that this view doesn't draw — the left hand's, in Right hand: let go; one it
  // draws only part of — the hymn's soprano and alto, in Melody: only what it draws, for its length)
  // (the whole chord is kept, S.sel.note.all: back in a view that draws it all, it's whole again)
  if (S.sel?.note && S.ready && S.P) {
    songTime();
    const all = S.sel.note.all || S.sel.note.ids, keep = viewKeep();
    const ids = all.filter((id) => { const e = S.Tid.get(id); return e && keep(e); });
    if (ids.length !== S.sel.note.ids.length || ids.some((id, i) => id !== S.sel.note.ids[i])) {
      S.sel = noteSel(ids);
      if (S.sel && S.sel.note.ids.length < all.length) S.sel.note.all = all;
      if (S.sel) focusSoon();
    }
  }
  const sel = S.sel;
  if (sel?.note && S.ready) noteBand(sel);
  else if (sel && S.ready) {
    const pad = 0.6 * S.sp, vpad = 1.2 * S.sp;
    for (const pg of stage.querySelectorAll(".page")) {
      const ph = pg.getBoundingClientRect().height;
      for (const sys of pageGeo(pg)) {
        const c = sys.cols;
        const i = c.findIndex((x) => x.q >= sel.q0 - EPS);
        if (i < 0 || c[i].q >= sel.end - EPS) continue;
        let j = i;
        while (j + 1 < c.length && c[j + 1].q < sel.end - EPS) j++;
        const left = i > 0 ? edge(c[i - 1], c[i]) : sel.q0 < c[0].q - EPS ? sys.left : Math.max(sys.left, c[0].x0 - pad);
        const right = j < c.length - 1 ? edge(c[j], c[j + 1]) : sys.right;
        const top = Math.max(0, sys.top - vpad), bottom = Math.min(ph, sys.bottom + vpad);
        const d = document.createElement("div");
        d.className = "sel";
        d.style.cssText = `left:${left.toFixed(1)}px;top:${top.toFixed(1)}px;width:${Math.max(2, right - left).toFixed(1)}px;height:${(bottom - top).toFixed(1)}px`;
        pg.appendChild(d);
      }
    }
  }
  drawMarks();
  markButton();
  playButtons();
  placeSelbar(why);
  if (fingMode() === "hand") drawKeys(); // (the drawn hand: the stretch's first onset)
}
// A chord picked: a band round its heads (their accidentals and names in, ± 0.6 staff spaces) over
// the staff they're drawn on (its lines ± 1.2) — the stretch's band, one column of one staff.
function noteBand(sel) {
  const ids = new Set(sel.note.ids), pad = 0.6 * S.sp, vpad = 1.2 * S.sp;
  const byPage = new Map();
  for (const it of S.items) {
    if (!ids.has(it.id) || !it.g.isConnected) continue;
    const pg = it.g.closest(".page");
    if (pg) (byPage.get(pg) || byPage.set(pg, []).get(pg)).push(it);
  }
  for (const [pg, list] of byPage) {
    const pr = pg.getBoundingClientRect();
    let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
    for (const it of list) {
      for (const el of [it.head, it.g.querySelector(":scope > g.accid"), it.badge]) {
        const x = el?.getBoundingClientRect();
        if (!x || (!x.width && !x.height)) continue;
        l = Math.min(l, x.left - pad); r = Math.max(r, x.right + pad); t = Math.min(t, x.top - pad); b = Math.max(b, x.bottom + pad);
      }
      const lines = [];
      for (const c of it.staff?.children || []) { if (c.nodeName.toLowerCase() !== "path" || lines.length === 5) break; lines.push(c.getBoundingClientRect()); }
      if (lines.length) { t = Math.min(t, lines[0].top - vpad); b = Math.max(b, lines[lines.length - 1].bottom + vpad); }
    }
    if (!(r > l && b > t)) continue;
    const d = document.createElement("div");
    d.className = "sel";
    d.style.cssText = `left:${(l - pr.left).toFixed(1)}px;top:${(t - pr.top).toFixed(1)}px;width:${(r - l).toFixed(1)}px;height:${(b - t).toFixed(1)}px`;
    pg.appendChild(d);
  }
}

// ---------------------------------------------------------------------------
// Marks (E6): bookmarks of what was practised, beyond "where you left off" — a stretch or a chord
// picked (a drag, a double-tap) saved with the stretch's 🔖 (#sel-mark: no prompt; pressed when the
// selection is a mark, a tap then reads "Remove?" and a second within ARM_MS removes it). Kept in
// the song's record, resonate.play[id].marks (≤ MARKS_MAX; this space only; gone with the song; not
// synced yet): { id, q0, end (written quarters, as S.sel), ids + notes (a chord's: its notes' ids
// and facts { q, part, staff, midi, voice } — the ids are positional, "n" + the note's index, so a
// reconverted song or a changed clean-up moves them: the chord is found again by its facts, the ids
// a hint; not all found → the mark acts as its stretch), from / to ({ bar: its number in the
// MusicXML, beat: quarters from the bar's start, 1 = the downbeat — scoretext.js placeOf, as the
// focus names them; to: where it stops, not included}), label (≤ 80), at (made), used (the last ▶ /
// ⟳ of it) }. The stored list is the one that counts — another tab may change it: every change is
// made on it by id (editMarks: read, change, write), any other save of the record keeps it
// (saveState), and another tab's write is taken in (the storage event).
// On the music: a small tab at each mark's start — over its first onset in the view (pageGeo's
// column, as the bands), above that column's ink on the system's top staff (heads, pills, marks,
// endings: inkOf), not into the system above — drawn again after every drawing (drawSel); a tap
// selects it (a stretch as a drag picking it; a chord as its double-tap where the view draws its
// notes, else the stretch); a press nearer a head than the tab's ribbon strikes the head as any
// press does. None over the PDF, nor where the view starts nothing in the mark.
// The bar's 🔖 (#marks, in the pager; hidden with no marks, over the PDF and for a PDF only — the
// bar keeps its rows either way: play.html's give-way rules) lists them in score order: a popover
// under it (a bottom sheet on a phone). Each row: its label (an input: placeholder the bars, "Bars
// 12–15" / "Bar 12 · beat 3"), how long since it was played (or made), ▶ (select it, play it once),
// ✕ (two taps); a tap elsewhere on the row turns to it and selects it. A tap outside or Escape
// closes it (a tap on the music only closes it).

const MARKS_MAX = 50, LABEL_MAX = 80, ARM_MS = 3000, SHEET_W = 560;
const RIBBON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 3.5h9a1 1 0 0 1 1 1v16l-5.5-4-5.5 4v-16a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
const markId = (have) => { let id; do id = Math.random().toString(36).slice(2, 8); while (!id || have.has(id)); return id; };
// A stored list, checked (a record from an older or a broken page) → [mark].
function cleanMarks(list) {
  if (!Array.isArray(list)) return [];
  const out = [], have = new Set();
  const place = (p) => (p && typeof p === "object" && p.bar != null ? { bar: String(p.bar), beat: Number(p.beat) || 1 } : null);
  const fact = (n) => (n && typeof n === "object" && Number.isFinite(Number(n.q)) && typeof n.part === "string"
    ? { q: Number(n.q), part: n.part, staff: Number(n.staff) || 1, midi: Number.isFinite(n.midi) ? n.midi : null, voice: String(n.voice ?? "1") } : null);
  for (const m of list) {
    if (!m || typeof m !== "object") continue;
    const q0 = Number(m.q0), end = Number(m.end);
    if (!(Number.isFinite(q0) && Number.isFinite(end) && q0 >= 0 && end > q0 + EPS)) continue;
    let id = typeof m.id === "string" && m.id ? m.id.slice(0, 16) : "";
    if (!id || have.has(id)) id = markId(have);
    have.add(id);
    const ids = Array.isArray(m.ids) ? m.ids.filter((x) => typeof x === "string").slice(0, 64) : [];
    const notes = ids.length && Array.isArray(m.notes) && m.notes.length === ids.length ? m.notes.map(fact) : null;
    out.push({ id, q0, end, ...(ids.length ? { ids, ...(notes?.every(Boolean) ? { notes } : {}) } : {}), from: place(m.from), to: place(m.to),
      label: typeof m.label === "string" ? m.label.slice(0, LABEL_MAX) : "", at: Number(m.at) || 0, used: Number(m.used) || 0 });
    if (out.length >= MARKS_MAX) break;
  }
  return out;
}
// (none in the sung view: a mark's place is in the song as written)
const marksList = () => (!S.unf && Array.isArray(S.st.marks) ? S.st.marks : []);
const byScore = (a, b) => a.q0 - b.q0 || a.end - b.end || (a.ids ? 1 : 0) - (b.ids ? 1 : 0);
const marksSorted = () => [...marksList()].sort(byScore);

// The stored list taken in (another tab's change; a save of the record): → whether it differed.
function adoptMarks(stored) {
  const list = cleanMarks(stored);
  if (JSON.stringify(list) === JSON.stringify(marksList())) return false;
  if (list.length) S.st.marks = list; else delete S.st.marks;
  return true;
}
// A change to the marks (fn changes the list it's given; false: nothing to write): made on the stored
// list — this page's copy may be another tab's change behind — written at once with the record, and
// shown (redraw: false — a label: its tab named in place, nothing rebuilt under a pointer).
function editMarks(fn, { redraw = true } = {}) {
  if (!S.song || gone.has(S.song) || spaceChanged()) return false;
  const list = cleanMarks(readPlay()[S.song]?.marks);
  if (fn(list) === false) { if (adoptMarks(list)) marksChanged(); return false; }
  if (list.length) S.st.marks = list; else delete S.st.marks;
  saveState(true);
  if (redraw) marksChanged();
  else { markTitles(); remote.changedSoon(); }
  return true;
}
// (another tab wrote the record: its marks, here too)
addEventListener("storage", (e) => {
  if ((e.key !== K.play && e.key !== null) || !S.song || gone.has(S.song) || spaceChanged()) return;
  if (adoptMarks(readPlay()[S.song]?.marks)) marksChanged();
});

// A chord mark's notes in the song as it is now: each note found by its facts at the mark's place (its
// stored id first, when it still names that note), all of them or null — the mark is then its
// stretch. A mark without facts (none yet when made): its ids, while they still start at the mark.
const chordCache = new WeakMap(); // S.T → WeakMap(mark → ids | null)
const byQCache = new WeakMap();   // S.T → Map(q key → its elements)
const qKey = (q) => Math.round(q * 1e4);
function chordIds(m) {
  if (!m.ids || !S.P) return null;
  const T = songTime();
  let c = chordCache.get(T);
  if (!c) chordCache.set(T, (c = new WeakMap()));
  if (c.has(m)) return c.get(m);
  let out = null;
  if (m.notes) {
    let byQ = byQCache.get(T);
    if (!byQ) {
      byQCache.set(T, (byQ = new Map()));
      for (const e of T.els) { const k = qKey(e.q); (byQ.get(k) || byQ.set(k, []).get(k)).push(e); }
    }
    const fits = (e, n) => e && !e.rest && !e.grace && Math.abs(e.q - n.q) < EPS && e.part === n.part && e.staff === n.staff && e.midi - shiftOf(e.part) === n.midi;
    const used = new Set(), ids = [];
    for (const [i, n] of m.notes.entries()) {
      const hint = S.Tid.get(m.ids[i]);
      const e = fits(hint, n) && !used.has(hint.id) ? hint
        : (byQ.get(qKey(n.q)) || []).filter((x) => fits(x, n) && !used.has(x.id)).sort((a, b) => (a.voice === n.voice ? 0 : 1) - (b.voice === n.voice ? 0 : 1))[0];
      if (!e) break;
      used.add(e.id);
      ids.push(e.id);
    }
    out = ids.length === m.notes.length ? ids : null;
  } else if (m.ids.every((id) => { const e = S.Tid.get(id); return e && !e.rest && Math.abs(e.q - m.q0) < EPS; })) out = m.ids.slice();
  c.set(m, out);
  return out;
}
// What of a chord mark the view draws (its notes' ids; none: a chord not found, or not in the view).
function drawnOf(m) {
  const ids = chordIds(m);
  if (!ids) return [];
  const keep = viewKeep();
  return ids.filter((id) => keep(S.Tid.get(id)));
}
// The mark the selection is (null: none) — a stretch: the same [q0, end); a chord: the same notes
// (the whole chord picked, though the view draws part of it: S.sel.note.all), or what the view draws
// of a chord mark (the hymn's chord marked in Both, its tune note double-tapped in Melody); a chord
// mark acting as its stretch (not found, or not drawn here: selectMark) is that stretch.
function markOf(sel = S.sel) {
  if (!sel || !S.P) return null;
  const list = marksList(), at = (m) => Math.abs(m.q0 - sel.q0) < EPS;
  if (sel.note) {
    const same = (a, b) => !!a?.length && a.length === b.length && a.every((id) => b.includes(id));
    const all = sel.note.all || sel.note.ids;
    return list.find((m) => m.ids && at(m) && same(chordIds(m), all)) || list.find((m) => m.ids && at(m) && same(drawnOf(m), sel.note.ids)) || null;
  }
  return list.find((m) => at(m) && Math.abs(m.end - sel.end) < EPS && (!m.ids || !drawnOf(m).length)) || null;
}
// Where a mark is, in a few words: "Bars 12–15", "Bar 12", a chord "Bar 12 · beat 3" (from the song as
// it is now; the stored places while it isn't read yet).
function markPlace(m) {
  if (S.P) {
    const T = songTime();
    if (m.ids && chordIds(m)) { const f = placeOf(T, m.q0, numberOf); return `Bar ${f.bar} · beat ${f.beat}`; }
    const a = barAt(T, m.q0), b = barAt(T, Math.max(m.q0, m.end - 1e-4));
    return a === b ? `Bar ${numberOf(a)}` : `Bars ${numberOf(a)}–${numberOf(b)}`;
  }
  if (m.ids && m.from) return `Bar ${m.from.bar} · beat ${m.from.beat}`;
  return m.from && m.to ? (m.from.bar === m.to.bar ? `Bar ${m.from.bar}` : `Bars ${m.from.bar}–${m.to.bar}`) : "";
}
// How long since (ms): "today", "2d", "3w", "4mo", "2y" — calendar days.
function ageOf(t) {
  if (!t) return "";
  const day = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5;
  const n = Math.round(day(new Date()) - day(new Date(t)));
  return n <= 0 ? "today" : n < 7 ? `${n}d` : n < 60 ? `${Math.floor(n / 7)}w` : n < 730 ? `${Math.floor(n / 30)}mo` : `${Math.floor(n / 365)}y`;
}

// The selection saved as a mark — a chord whole, though the view draws part of it (already one:
// nothing; MARKS_MAX: a shake).
function addMark() {
  if (!S.sel || !S.P || markOf()) return;
  const T = songTime();
  const ids = S.sel.note ? (S.sel.note.all || S.sel.note.ids).slice() : null;
  const sel = ids && S.sel.note.all ? noteSel(ids) || S.sel : S.sel;
  const notes = ids?.map((id) => { const e = S.Tid.get(id); return e ? { q: e.q, part: e.part, staff: e.staff, midi: e.midi != null ? e.midi - shiftOf(e.part) : null, voice: e.voice } : null; });
  const m = { id: "", q0: sel.q0, end: sel.end, ...(ids ? { ids, ...(notes.every(Boolean) ? { notes } : {}) } : {}),
    from: placeOf(T, sel.q0, numberOf), to: placeOf(T, sel.end, numberOf, true), label: "", at: Date.now(), used: 0 };
  let full = false;
  editMarks((list) => {
    if (list.length >= MARKS_MAX) { full = true; return false; }
    m.id = markId(new Set(list.map((x) => x.id)));
    list.push(m);
  });
  if (full) nope(selMarkBtn);
}
function removeMark(id) {
  editMarks((list) => { const i = list.findIndex((m) => m.id === id); if (i < 0) return false; list.splice(i, 1); });
}
// The marks changed (made, removed, a song's record read or forgotten, another tab's): the tabs, the
// buttons, the list.
function marksChanged() {
  disarm();
  drawMarks();
  markButton();
  listButton();
  if (!markList.hidden) renderMarks();
  remote.changedSoon();
}
const nope = (b) => { b.classList.remove("nope"); void b.offsetWidth; b.classList.add("nope"); };

// Two taps to remove (the stretch's 🔖 on a mark, a row's ✕): the first arms it — "Remove?" — for
// ARM_MS; one tap lapses.
let armed = null; // { el, id, timer }
function arm(el, id) {
  disarm();
  el.dataset.arm = "";
  el.setAttribute("aria-label", "Remove?");
  el.title = "Remove?";
  if (el.classList.contains("mdel")) el.textContent = "Remove?";
  armed = { el, id, timer: setTimeout(disarm, ARM_MS) };
  if (el === selMarkBtn) placeSelbar("keep"); // (wider: kept inside the stage)
}
function disarm() {
  if (!armed) return;
  const { el, timer } = armed;
  armed = null;
  clearTimeout(timer);
  delete el.dataset.arm;
  const label = el === selMarkBtn ? "Bookmark" : "Remove";
  el.setAttribute("aria-label", label);
  el.title = label;
  if (el.classList.contains("mdel")) el.textContent = "✕";
  if (el === selMarkBtn && !selbar.hidden) placeSelbar("keep");
}
selMarkBtn.addEventListener("click", () => {
  if (!S.sel || !S.ready) return;
  const m = markOf();
  if (!m) return addMark();
  if (armed?.el === selMarkBtn && armed.id === m.id) return removeMark(m.id);
  arm(selMarkBtn, m.id);
});

// The selection's mark shown: 🔖 pressed, its tab and its row lit.
function markButton() {
  const m = markOf();
  if (armed?.el === selMarkBtn && armed.id !== m?.id) disarm();
  selMarkBtn.setAttribute("aria-pressed", String(!!m));
  for (const t of stage.querySelectorAll(".page .mtab")) t.toggleAttribute("data-on", !!m && t.dataset.id === m.id);
  for (const r of markList.querySelectorAll(".mrow")) r.toggleAttribute("data-on", !!m && r.dataset.id === m.id);
}
// The tabs named by their labels (a label saved: in place — rebuilding them under a pointer lost its click).
function markTitles() {
  for (const t of stage.querySelectorAll(".page .mtab")) {
    const m = marksList().find((x) => x.id === t.dataset.id);
    if (!m) continue;
    const name = m.label || markPlace(m);
    t.title = name;
    t.setAttribute("aria-label", `Bookmark: ${name}`);
  }
}

// The ink of a shown page's systems (page px, [left, top, right, bottom]), measured once a drawing:
// fine — every note (its head, stem, accidental, articulation, name pill), beam, tuplet, mark,
// ending, slur and chord name —, and coarse — each bar's staves and marks (what a system has under its last staff:
// words, chord names). A names level shows or hides pills: measured again (setNames).
const INK = "g.note, g.rest, g.beam, g.tuplet, g.artic, g.fermata, g.dir, g.tempo, g.ending, g.dynam, g.hairpin, g.octave, g.reh, g.harm, g.trill, g.mordent, g.turn, g.breath, g.slur, g.tie, g.chn";
let inkCache = new WeakMap(); // a .page element → Map(g.system → { fine, coarse })
function inkOf(pg, sysEl) {
  let m = inkCache.get(pg);
  if (!m) inkCache.set(pg, (m = new Map()));
  let o = m.get(sysEl);
  if (!o) {
    const pr = pg.getBoundingClientRect();
    const rects = (els) => {
      const out = [];
      for (const el of els) { const r = el.getBoundingClientRect(); if (r.width || r.height) out.push([r.left - pr.left, r.top - pr.top, r.right - pr.left, r.bottom - pr.top]); }
      return out;
    };
    o = { fine: rects(sysEl.querySelectorAll(INK)), coarse: rects(sysEl.querySelectorAll(":scope > g.measure > g, g.chn")) };
    m.set(sysEl, o);
  }
  return o;
}

// The tabs, on the shown page(s): at each mark's first onset in the view (the system's column for
// it), above that column's ink over the system's top staff line — never into the system above
// (clamped under its lowest ink there; a press nearer a head than the ribbon still strikes it);
// marks starting together side by side.
const TAB_PAD = [6, 7, 3]; // the tab's box round its ribbon: over, each side, under (px)
// Corrected bars (corrections.js; v189, v190 — the owner: "the green dot I think is a fine indicator …
// when I tap on it, it should apply that green tint on the bar"): a small teal dot over each corrected
// bar's end (hollow when stale — the song converted again since — or shown as converted here); a tap
// opens its card (corrCard) and tints that bar alone (corrBand). None while the corrections are hidden.
function drawCorr() {
  for (const t of stage.querySelectorAll(".page .corr, .page .corrtag, .page .corrflash")) t.remove();
  const cr = corrReport(S.song);
  if (!cr || cr.hidden || !cr.applied.length || !S.ready || pdf.on || S.pdfOnly || !S.P) { if (CC.el && !cr?.applied?.length) corrClose(); return; }
  const by = new Map();
  for (const a of cr.applied) { const o = by.get(a.measure) || { stale: false, skipped: true }; o.stale ||= a.stale; o.skipped &&= a.skipped; by.set(a.measure, o); }
  for (const { pg, n, x1, y0, pad } of corrBars()) {
    if (!by.has(n)) continue;
    const o = by.get(n), pr = pg.getBoundingClientRect();
    const tag = document.createElement("button");
    tag.type = "button";
    tag.className = "corrtag";
    tag.tabIndex = -1;
    tag.dataset.bar = n;
    if (o.stale) tag.dataset.stale = "";
    if (o.skipped) tag.dataset.orig = "";
    tag.setAttribute("aria-label", `Bar ${n}: ${o.skipped ? "original" : "corrected"} — tap to switch, hold for details`);
    tag.title = "Tap: original ⇄ corrected · hold: details";
    tag.style.cssText = `left:${(x1 - pr.left - 6).toFixed(1)}px;top:${(y0 - pr.top - pad - 12).toFixed(1)}px`;
    pg.appendChild(tag);
    const age = CT.flash?.bar === n ? performance.now() - CT.flash.at : Infinity;
    if (age < 1400) { // (the word that says what a tap just showed, fading by the dot — again after the redrawing)
      const w = document.createElement("span");
      w.className = "corrflash";
      w.textContent = o.skipped ? "Original" : "Corrected";
      if (o.skipped) w.dataset.orig = "";
      w.style.cssText = `right:${(pr.width - (x1 - pr.left) - 8).toFixed(1)}px;top:${(y0 - pr.top - pad - 34).toFixed(1)}px;animation-delay:-${Math.round(age)}ms`;
      pg.appendChild(w);
    }
  }
  if (CC.bar) corrCard(CC.bar); // (the card kept across a redrawing: its bar's new place)
}
// A Verovio staff's lines' box (each line is a path of its own; the staff group itself also holds the
// notes, ledger lines and words) — client px.
function staffBox(st) {
  const rs = [...st.querySelectorAll(":scope > path")].map((x) => x.getBoundingClientRect()).filter((r) => r.width);
  if (!rs.length) return st.getBoundingClientRect();
  const l = Math.min(...rs.map((r) => r.left)), r = Math.max(...rs.map((r) => r.right)), t = Math.min(...rs.map((r) => r.top)), b = Math.max(...rs.map((r) => r.bottom));
  return { left: l, right: r, top: t, bottom: b, width: r - l, height: b - t };
}
// Every drawn bar: its page, number (MusicXML), measure element, its staves' box and each staff (its
// number in the view, its part, its lines' box).
function corrBars() {
  const nums = barNumbers(), out = [], who = staffParts();
  for (const pg of stage.querySelectorAll(".page")) {
    for (const g of pg.querySelectorAll("g.measure")) {
      const mi = /^m(\d+)$/.exec(g.id);
      const n = mi ? nums[Number(mi[1])] : null;
      if (n == null) continue;
      const staves = [...g.querySelectorAll(":scope > g.staff")].map((st) => ({ n: st.getAttribute("data-n"), r: staffBox(st) }))
        .filter((x) => x.r.width).map((x) => ({ ...x, part: who.get(String(x.n)) ?? null }));
      if (!staves.length) continue;
      const lines = staves.map((x) => x.r);
      out.push({ pg, g, n, staves, x0: Math.min(...lines.map((r) => r.left)), x1: Math.max(...lines.map((r) => r.right)), y0: Math.min(...lines.map((r) => r.top)), y1: Math.max(...lines.map((r) => r.bottom)), pad: Math.max(6, (lines[0].height || 40) * 0.35) });
    }
  }
  return out;
}
// The view's staves (Verovio's staff@n, in part order) → the part each belongs to (the view keeps the
// song's part ids).
function staffParts() {
  const xml = S.v?.xml;
  if (!xml) return new Map();
  if (S.v.staffParts) return S.v.staffParts;
  const map = new Map();
  let k = 0;
  for (const m of xml.matchAll(/<part(?=[\s>])[^>]*\bid="([^"]*)"[^>]*>([\s\S]*?)<\/part>/g)) {
    const st = Math.max(1, ...[...m[2].matchAll(/<staves>\s*(\d+)\s*<\/staves>/g)].map((x) => Number(x[1]) || 1));
    for (let i = 0; i < st; i++) map.set(String(++k), m[1]);
  }
  return (S.v.staffParts = map);
}
// The tint on the bar whose card is open (dashed while it's shown as converted): only the staves of the
// parts corrected (v191, the owner: the voice's rest was corrected and the piano tinted). → whether any
// of them is drawn there (the full score leaves a staff resting through a line out of it).
function corrBand(n, orig, parts = null) {
  for (const t of stage.querySelectorAll(".page .corr")) t.remove();
  if (n == null) return false;
  let any = false;
  for (const { pg, n: m, staves, pad } of corrBars()) {
    if (m !== n) continue;
    const pr = pg.getBoundingClientRect();
    const groups = new Map();
    for (const st of staves) {
      if (parts && !parts.has(st.part) && !(parts.has("") && st === staves[0])) continue;
      const g = groups.get(st.part) || { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
      g.x0 = Math.min(g.x0, st.r.left); g.x1 = Math.max(g.x1, st.r.right); g.y0 = Math.min(g.y0, st.r.top); g.y1 = Math.max(g.y1, st.r.bottom);
      groups.set(st.part, g);
    }
    for (const g of groups.values()) {
      any = true;
      const band = document.createElement("i");
      band.className = "corr";
      band.dataset.bar = n;
      if (orig) band.dataset.orig = "";
      band.style.cssText = `left:${(g.x0 - pr.left).toFixed(1)}px;top:${(g.y0 - pr.top - pad).toFixed(1)}px;width:${(g.x1 - g.x0).toFixed(1)}px;height:${(g.y1 - g.y0 + 2 * pad).toFixed(1)}px`;
      pg.appendChild(band);
    }
  }
  return any;
}
// A part's name for the card ("Voice", "Piano") from the score's part list.
function partName(id) {
  const sp = S.P?.doc?.querySelector?.(`part-list > score-part[id="${CSS.escape(String(id || ""))}"] > part-name`);
  const t = sp?.textContent?.trim();
  return t || (id ? id : "Part 1");
}
// The card of a corrected bar: why, who and when, Original / Corrected (that bar only, this device),
// ▶ (the bar once), Undo (two taps: every device back to the bar as converted).
const CC = { el: null, bar: null, song: null, arm: 0 };
function corrClose() { CC.el?.remove(); CC.el = null; CC.bar = null; CC.pos = null; clearTimeout(CC.arm); corrBand(null); }
function corrGo(n) {
  const mi = barNumbers().indexOf(String(n));
  if (mi < 0) return;
  goBar(mi);
  requestAnimationFrame(() => requestAnimationFrame(() => corrCard(String(n))));
}
function corrCard(n) {
  const cr = corrReport(S.song);
  const items = (cr?.applied || []).filter((a) => a.measure === n);
  if (!items.length || (CC.song && CC.song !== S.song)) { corrClose(); return; }
  const tag = [...stage.querySelectorAll(".page .corrtag")].find((t) => t.dataset.bar === n);
  if (!tag) { if (CC.el) { CC.el.remove(); CC.el = null; } return; } // (its bar on another page: back when it shows)
  const fresh = CC.bar !== n || !CC.el;
  CC.el?.remove();
  CC.bar = n; CC.song = S.song;
  const el = document.createElement("div");
  el.id = "corrcard";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", `Bar ${n} corrected`);
  const orig = items.every((a) => a.skipped);
  const shown = corrBand(n, orig, new Set(items.map((a) => String(a.part || ""))));
  const head = document.createElement("div");
  head.className = "cc-head";
  const title = document.createElement("b");
  const parts = [...new Set(items.map((a) => partName(a.part)))];
  title.textContent = `Bar ${n} · ${parts.join(", ")}`;
  if (!shown) { // (its staff isn't drawn on this line: said, not tinted elsewhere)
    const off = document.createElement("span");
    off.className = "cc-off";
    off.textContent = "not shown on this line";
    title.append(" ", off);
  }
  const close = document.createElement("button");
  close.type = "button"; close.className = "cc-x"; close.textContent = "✕"; close.setAttribute("aria-label", "Close");
  close.onclick = () => corrClose();
  head.append(title, close);
  el.append(head);
  const whys = [...new Set(items.map((a) => a.why).filter(Boolean))];
  if (whys.length) {
    const what = document.createElement("div");
    what.className = "cc-why";
    what.textContent = whys.join(" · ");
    el.append(what);
  }
  const who = document.createElement("div");
  who.className = "cc-who";
  const last = items.reduce((x, a) => (!x || (a.at || "") > (x.at || "") ? a : x), null);
  who.textContent = [last.by || "Assistant", last.at ? ageOf(last.at) : "", items.some((a) => a.stale) ? "song changed since — recheck" : ""].filter(Boolean).join(" · ");
  el.append(who);
  const acts = document.createElement("div");
  acts.className = "cc-acts";
  const play = document.createElement("button");
  play.type = "button"; play.className = "cc-play"; play.textContent = "▶"; play.setAttribute("aria-label", `Play bar ${n}`);
  play.onclick = async () => {
    const mi = barNumbers().indexOf(n);
    if (mi < 0) return;
    if (PB.state !== "idle") stopPlay();
    if (selectBars(mi, mi)) await playStart("span", false);
  };
  const undo = document.createElement("button");
  undo.type = "button"; undo.className = "cc-undo"; undo.textContent = "Undo";
  undo.onclick = async () => {
    if (!undo.dataset.arm) {
      undo.dataset.arm = ""; undo.textContent = "Undo?";
      clearTimeout(CC.arm);
      CC.arm = setTimeout(() => { delete undo.dataset.arm; undo.textContent = "Undo"; }, 3000);
      return;
    }
    clearTimeout(CC.arm);
    undo.disabled = true; undo.textContent = "…";
    const r = await undoCorr(S.song, items.map((a) => a.id));
    if (r !== true) { undo.disabled = false; undo.textContent = "Undo"; delete undo.dataset.arm; showMsg(r); setTimeout(() => showMsg(""), 3000); return; }
    corrClose();
  };
  acts.append(play);
  if (pdf.has && !(S.song in SAMPLES)) { // (v191: the PDF under the notes, a slider between them)
    const cmp = document.createElement("button");
    cmp.type = "button"; cmp.className = "cc-play cc-cmp"; cmp.textContent = "PDF"; cmp.setAttribute("aria-label", `Compare bar ${n} with the PDF`);
    cmp.onclick = () => cmpOpen(n, orig);
    acts.append(cmp);
  }
  acts.append(undo);
  el.append(acts);
  // (v193, the owner: the card moved when the bar was switched, and covered music wherever it went: it
  // stays where it was while its dot stays put — placed again only for another bar, or a new layout)
  const at = { x: tag.offsetLeft, y: tag.offsetTop };
  if (!fresh && CC.pos && Math.hypot(at.x - CC.pos.tx, at.y - CC.pos.ty) < 40) {
    tag.closest(".page").appendChild(el);
    const pr = el.parentElement.getBoundingClientRect();
    const x = Math.min(Math.max(4, CC.pos.x + at.x - CC.pos.tx), pr.width - el.offsetWidth - 4), y = Math.min(Math.max(4, CC.pos.y + at.y - CC.pos.ty), pr.height - el.offsetHeight - 4);
    el.style.left = `${x.toFixed(1)}px`; el.style.top = `${y.toFixed(1)}px`;
  } else placeCard(el, tag, n);
  CC.pos = { x: el.offsetLeft, y: el.offsetTop, tx: at.x, ty: at.y };
  CC.el = el;
  if (fresh) play.focus({ preventScroll: true });
}
// Where the card covers the least music (v191, the owner: it covered the next bar): below or above the
// bar, its own system's edge, or beside it — whichever overlaps the drawn bars least (the corrected
// bar itself counting most), inside the page.
function placeCard(el, tag, n) {
  const pg = tag.closest(".page"), pr = pg.getBoundingClientRect();
  pg.appendChild(el);
  const w = el.offsetWidth, h = el.offsetHeight, bars = corrBars().filter((b) => b.pg === pg);
  const box = (b) => ({ l: b.x0 - pr.left, r: b.x1 - pr.left, t: b.y0 - pr.top - b.pad * 1.6, b: b.y1 - pr.top + b.pad * 1.6 });
  const mine = bars.filter((b) => b.n === n).map(box);
  const tints = [...pg.querySelectorAll(".corr")].filter((x) => x.dataset.bar === n).map((x) => ({ l: x.offsetLeft, r: x.offsetLeft + x.offsetWidth, t: x.offsetTop, b: x.offsetTop + x.offsetHeight }));
  const me = mine[0] || { l: tag.offsetLeft - 40, r: tag.offsetLeft + 40, t: tag.offsetTop, b: tag.offsetTop + 40 };
  const others = bars.filter((b) => b.n !== n).map(box);
  const sys = { t: Math.min(me.t, ...others.filter((o) => o.b > me.t && o.t < me.b).map((o) => o.t)), b: Math.max(me.b, ...others.filter((o) => o.b > me.t && o.t < me.b).map((o) => o.b)) };
  const cx = (me.l + me.r) / 2 - w / 2, gap = 6;
  const cand = [
    [cx, me.b + gap], [cx, me.t - h - gap], [cx, sys.b + gap], [cx, sys.t - h - gap],
    [me.r + gap, (me.t + me.b) / 2 - h / 2], [me.l - w - gap, (me.t + me.b) / 2 - h / 2],
    [me.l, me.b + gap], [me.r - w, me.b + gap], [me.l, me.t - h - gap], [me.r - w, me.t - h - gap],
  ];
  const over = (a, x, y) => Math.max(0, Math.min(a.r, x + w) - Math.max(a.l, x)) * Math.max(0, Math.min(a.b, y + h) - Math.max(a.t, y));
  let best = null;
  cand.forEach(([x0, y0], i) => {
    const x = Math.min(Math.max(4, x0), pr.width - w - 4), y = Math.min(Math.max(4, y0), pr.height - h - 4);
    const cost = 20 * tints.reduce((a, b) => a + over(b, x, y), 0) + 4 * mine.reduce((a, b) => a + over(b, x, y), 0) + others.reduce((a, b) => a + over(b, x, y), 0) + i; // (ties: the order above)
    if (!best || cost < best.cost) best = { x, y, cost };
  });
  el.style.left = `${best.x.toFixed(1)}px`;
  el.style.top = `${best.y.toFixed(1)}px`;
}
function drawMarks() {
  drawCorr();
  for (const t of stage.querySelectorAll(".page .mtab")) t.remove();
  const list = marksSorted();
  if (!list.length || !S.ready || pdf.on || S.pdfOnly || !S.P) return;
  const qs = viewOnsets(), first = new Map();
  for (const m of list) {
    const d = drawnOf(m);
    const q = d.length ? Math.min(...d.map((id) => S.Tid.get(id).q)) : qs.find((x) => x >= m.q0 - EPS);
    if (q != null && q < m.end - EPS) first.set(m, q);
  }
  if (!first.size) return;
  const sp = S.sp || 8, w = Math.max(12, Math.round(1.4 * sp)), h = Math.round(w * 1.4), [pT, pX, pB] = TAB_PAD;
  for (const pg of stage.querySelectorAll(".page")) {
    const systems = pageGeo(pg), taken = new Map();
    for (const [m, q] of first) {
      for (const [si, sys] of systems.entries()) {
        const c = sys.cols.find((x) => Math.abs(x.q - q) < EPS);
        if (!c) continue;
        const key = `${si}|${qKey(q)}`, k = taken.get(key) || 0;
        taken.set(key, k + 1);
        const x = (c.x0 + c.x1) / 2 - w / 2 + k * (w + 3), l = x - pX, r = x + w + pX;
        let top = sys.top;
        for (const [a, t, b] of inkOf(pg, sys.el).fine) if (b > l && a < r && t < top) top = t;
        let floor = 0; // (the system above: its lowest ink under the tab; the page's top)
        if (si > 0) for (const [a, , b, bot] of inkOf(pg, systems[si - 1].el).coarse) if (b > l && a < r) floor = Math.max(floor, bot + 2);
        // (short of room — high notes on a page's first line: a smaller ribbon, its box tight round it;
        // under 10 px tall it overlaps, and a press nearer a head than the ribbon strikes the head)
        const room = top - 0.35 * sp - floor;
        let rh = h, rw = w, pt = pT, pb = pB;
        if (room < pT + h + pB) { pt = 0; pb = 1; rh = Math.max(10, Math.floor(room - pb)); rw = Math.max(8, Math.round(rh / 1.4)); }
        const y = Math.max(floor + pt, top - 0.35 * sp - rh - pb);
        const t = document.createElement("button");
        t.type = "button";
        t.className = "mtab";
        t.tabIndex = -1; // (the pedal's Space / Enter turn pages: never this)
        t.dataset.id = m.id;
        const name = m.label || markPlace(m);
        t.title = name;
        t.setAttribute("aria-label", `Bookmark: ${name}`);
        t.style.cssText = `left:${(x + (w - rw) / 2 - pX).toFixed(1)}px;top:${(y - pt).toFixed(1)}px;padding-top:${pt}px;padding-bottom:${pb}px;--mw:${rw}px;--mh:${rh}px`;
        t.append(document.createElement("i"));
        pg.appendChild(t);
        break;
      }
    }
  }
}
// (a press on a tab that went to a head — nearer it than the ribbon: struck, not a tab's tap; by its
// mark's id: the tabs may be drawn again before the click, a double-tap's chord picked)
let tabStruck = null;
// A corrected bar's dot (v193, the owner: "clicking on the teal circle would toggle, and holding it would
// show the full … pop-up"): a tap shows the bar as converted ⇄ as corrected, in place; a hold (450 ms, or
// a right click) opens its card.
const CT = { timer: 0, held: false, flash: null, x: 0, y: 0 };
function corrFlipBar(n) {
  const items = (corrReport(S.song)?.applied || []).filter((a) => a.measure === n);
  if (!items.length) return;
  const orig = items.every((a) => a.skipped);
  CT.flash = { bar: n, at: performance.now() };
  setCorrSkip(S.song, items.map((a) => a.id), !orig, { bar: n });
}
stage.addEventListener("pointerdown", (e) => {
  const ct = e.target.closest?.(".corrtag");
  clearTimeout(CT.timer);
  if (!ct || e.button > 0) return;
  CT.held = false; CT.x = e.clientX; CT.y = e.clientY;
  CT.timer = setTimeout(() => { CT.held = true; corrCard(ct.dataset.bar); navigator.vibrate?.(8); }, 450);
});
stage.addEventListener("pointermove", (e) => { if (CT.timer && Math.hypot(e.clientX - CT.x, e.clientY - CT.y) > 10) clearTimeout(CT.timer); });
for (const ev of ["pointerup", "pointercancel"]) stage.addEventListener(ev, () => clearTimeout(CT.timer));
stage.addEventListener("contextmenu", (e) => {
  const ct = e.target.closest?.(".corrtag");
  if (!ct) return;
  e.preventDefault();
  clearTimeout(CT.timer);
  if (!CT.held) corrCard(ct.dataset.bar);
});
stage.addEventListener("click", (e) => {
  const ct = e.target.closest?.(".corrtag");
  if (ct) {
    ct.blur();
    if (CT.held) { CT.held = false; return; } // (a hold opened the card: not a tap)
    corrFlipBar(ct.dataset.bar);
    return;
  }
  const t = e.target.closest?.(".mtab");
  if (!t) return;
  t.blur();
  if (tabStruck && t.dataset.id === tabStruck) { tabStruck = null; return; }
  const m = marksList().find((x) => x.id === t.dataset.id);
  if (m) selectMark(m);
});

// Select a mark: a chord where the view draws its notes (what it draws of them — the whole chord kept,
// S.sel.note.all), else its stretch — the view's onsets in it, ending where the mark ends; turn: show
// its page first (the list).
function selectMark(m, turn = false) {
  if (!S.ready || pdf.on || !S.P || !m) return false;
  const T = songTime(), d = drawnOf(m);
  let sel = d.length ? noteSel(d) : null, q = sel?.q0 ?? m.q0;
  if (sel && d.length < chordIds(m).length) sel.note.all = chordIds(m).slice();
  if (!sel) {
    const inside = viewOnsets().filter((x) => x >= m.q0 - EPS && x < m.end - EPS);
    if (inside.length) { sel = { q0: m.q0, q1: inside[inside.length - 1], end: m.end }; q = inside[0]; }
  }
  if (turn) goBar(barAt(T, q)); // (the page with its first note in this view)
  if (!sel) return false;
  if (PB.kind === "span" && PB.state !== "idle") stopPlay(); // (as a new stretch: the old one's playing stops)
  S.sel = sel;
  drawSel("place");
  focusSoon();
  return true;
}

// The bar's 🔖: shown with marks, not over the PDF nor for a PDF only.
function listButton() {
  const hide = !marksList().length || pdf.on || S.pdfOnly;
  if (marksBtn.hidden !== hide) marksBtn.hidden = hide;
  if (hide) closeMarks();
}
// (opened from the keyboard — a click with no pointer: Escape gives the focus back to the 🔖; from a tap
// the focus stays off the bar, or a pedal's Space / Enter would open the list again)
let listByKey = false;
marksBtn.addEventListener("click", (e) => {
  if (!markList.hidden) return closeMarks();
  listByKey = e.detail === 0;
  openMarks();
});
function openMarks() {
  if (!marksList().length || pdf.on || S.pdfOnly) return;
  renderMarks();
  markList.hidden = false;
  marksBtn.setAttribute("aria-expanded", "true");
  placeMarks();
}
function closeMarks() {
  if (markList.hidden) return;
  commitLabels();
  if (markList.contains(document.activeElement)) document.activeElement.blur();
  if (armed && markList.contains(armed.el)) disarm();
  markList.hidden = true;
  marksBtn.setAttribute("aria-expanded", "false");
}
// Under the button, its right edge on the button's (inside the window); under SHEET_W px wide a
// bottom sheet — above an on-screen keyboard while a label is typed (the visual viewport: its size
// and its pan).
function placeMarks() {
  if (markList.hidden) return;
  const W = innerWidth, H = innerHeight, vv = window.visualViewport;
  const sheet = W < SHEET_W;
  markList.toggleAttribute("data-sheet", sheet);
  if (sheet) {
    const kb = vv ? Math.max(0, H - (vv.height + vv.offsetTop)) : 0;
    markList.style.cssText = `bottom:${Math.round(kb)}px;max-height:${Math.round(0.6 * (vv?.height || H))}px`;
    return;
  }
  const r = (marksBtn.offsetParent ? marksBtn : pgEl).getBoundingClientRect(), w = markList.offsetWidth, top = Math.round(r.bottom + 6);
  markList.style.cssText = `left:${Math.round(Math.max(8, Math.min(W - w - 8, r.right - w)))}px;top:${top}px;max-height:${Math.max(160, H - top - 12)}px`;
}
addEventListener("resize", placeMarks);
window.visualViewport?.addEventListener("resize", placeMarks);
window.visualViewport?.addEventListener("scroll", placeMarks);
markList.addEventListener("focusin", (e) => { if (e.target.matches?.("input.mlabel")) requestAnimationFrame(placeMarks); });
// (a tap anywhere else closes it — on the music it only closes it: no note struck, nothing let go — a
// tab still selects its mark, the bar's controls do what they do; Escape closes it)
document.addEventListener("pointerdown", (e) => {
  if (markList.hidden || e.target.closest?.("#marklist, #marks")) return;
  closeMarks();
  if (e.target.closest?.("#stage") && !e.target.closest(".mtab, #selbar")) { e.stopPropagation(); e.preventDefault(); }
}, true);
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || markList.hidden) return;
  e.preventDefault(); // (the one-page shell's Escape closes its own sheets: not with this one)
  closeMarks();
  if (listByKey) (marksBtn.offsetParent ? marksBtn : pgEl).focus?.({ preventScroll: true });
});
function renderMarks() {
  const cur = markOf();
  // (a label being typed stays as it is: another tab's change, a mark played, redraw the rows)
  const a = document.activeElement, typing = markList.contains(a) && a.matches("input.mlabel")
    ? { id: a.closest(".mrow").dataset.id, value: a.value, s: a.selectionStart, e: a.selectionEnd } : null;
  markList.replaceChildren(...marksSorted().map((m) => {
    const row = document.createElement("div");
    row.className = "mrow";
    row.dataset.id = m.id;
    if (cur === m) row.dataset.on = "";
    row.innerHTML = `<span class="mgo">${RIBBON}</span><input class="mlabel" type="text" maxlength="${LABEL_MAX}" enterkeyhint="done" autocomplete="off" spellcheck="false" aria-label="Label"><span class="mage"></span>`
      + `<button type="button" class="mplay" aria-label="Play" title="Play">${ICONS.play}</button><button type="button" class="mdel" aria-label="Remove" title="Remove">✕</button>`;
    const inp = row.querySelector("input");
    inp.value = m.label || "";
    inp.placeholder = markPlace(m);
    row.querySelector(".mage").textContent = ageOf(m.used || m.at);
    return row;
  }));
  const inp = typing && markList.querySelector(`.mrow[data-id="${typing.id}"] input`);
  if (inp) { inp.value = typing.value; inp.focus({ preventScroll: true }); try { inp.setSelectionRange(typing.s, typing.e); } catch {} }
}
// A label typed: saved on change / blur (and when the list closes or the page is hidden) — on the
// stored list, by the mark's id; its tab named in place.
const labelText = (inp) => inp.value.replace(/\s+/g, " ").trim().slice(0, LABEL_MAX);
function setLabel(inp) {
  const id = inp.closest(".mrow")?.dataset.id, v = labelText(inp);
  if (!id || marksList().find((x) => x.id === id)?.label === v) return;
  editMarks((list) => { const m = list.find((x) => x.id === id); if (!m || m.label === v) return false; m.label = v; }, { redraw: false });
}
function commitLabels() { for (const inp of markList.querySelectorAll("input.mlabel")) setLabel(inp); }
markList.addEventListener("change", (e) => { if (e.target.matches?.("input.mlabel")) setLabel(e.target); });
markList.addEventListener("focusout", (e) => { if (e.target.matches?.("input.mlabel")) setLabel(e.target); });
markList.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches?.("input.mlabel")) { e.preventDefault(); e.target.blur(); } });
markList.addEventListener("click", (e) => {
  const row = e.target.closest?.(".mrow");
  const m = row && marksList().find((x) => x.id === row.dataset.id);
  if (!m || e.target.closest("input")) return;
  const b = e.target.closest("button");
  b?.blur();
  if (b?.classList.contains("mdel")) {
    if (armed?.el === b && armed.id === m.id) return removeMark(m.id);
    return arm(b, m.id);
  }
  disarm();
  closeMarks();
  const ok = selectMark(m, true);
  if (b?.classList.contains("mplay") && ok) playStart("span");
});
// A mark played (▶ / ⟳ of the selection that is one): its age starts again.
function markUsed() {
  const m = markOf();
  if (m) editMarks((list) => { const x = list.find((y) => y.id === m.id); if (!x) return false; x.used = Date.now(); });
}

// For an assistant (scoreState): the marks — the 30 played or made last, in score order; where they
// are from the song as it is now (else as stored); a chord's staff and part too, as the selection's.
const whoCache = new WeakMap(); // S.P → Map(ids → { staff, part })
function chordWho(ids) {
  let c = whoCache.get(S.P);
  if (!c) whoCache.set(S.P, (c = new Map()));
  const k = ids.join(" ");
  if (!c.has(k)) {
    const els = ids.map((id) => S.Tid.get(id)), q0 = Math.min(...els.map((e) => e.q));
    const info = spanInfo(S.P.doc, songTime(), S.P.facts, { span: { q0, end: q0 + Math.max(...els.map((e) => e.d)), ids }, number: numberOf });
    c.set(k, { staff: info.staff ?? null, part: info.first[0]?.part ?? null });
  }
  return c.get(k);
}
function marksState() {
  const T = S.P ? songTime() : null;
  const recent = [...marksList()].sort((a, b) => (b.used || b.at) - (a.used || a.at)).slice(0, 30).sort(byScore);
  return recent.map((m) => {
    const ids = T && m.ids ? chordIds(m) : null, chord = !!m.ids && (!T || !!ids);
    return {
      kind: chord ? "note" : "stretch",
      from: T ? placeOf(T, m.q0, numberOf) : m.from ? { ...m.from } : null, to: T ? placeOf(T, m.end, numberOf, true) : m.to ? { ...m.to } : null,
      label: m.label || "", used: m.used ? new Date(m.used).toISOString() : null,
      ...(ids ? chordWho(ids) : {}),
    };
  });
}

// ---------------------------------------------------------------------------
// ▶ — the view's notes on the peek's piano and context: the stretch picked (once, or ⟳ round after
// round, each round starting one stretch-length after the last began), else from the shown page's
// first bar (a spread's left page) to the end in Sing's order. At 100% the song's tempo as Sing
// plays it — its own (typed or tapped there), else the score's — with the score's tempo changes
// as ratios; speed 50–100% (per song). Sounds are scheduled ≤ AHEAD s ahead (piano.js
// scheduleAhead: WebKit's cost grows with the sources waiting to start); what sounds is lit — its
// heads and names in the peek's orange, its keys on the keyboard by hand — from the audio clock every
// frame; the page turns to the music's page whenever the music moves onto another one (a turn by
// hand isn't fought: the music's next page change is followed).

const SPEEDS = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.25];
const AHEAD = 4, PUMP = 400; // s scheduled ahead; ms between top-ups
const LEAD = 0.12;           // s from the tap to the first note
const MIN_LIT = 0.09;        // s: a short note stays lit at least this long
const STOP_TC = 0.04;        // s: ■ damps what sounds this fast
const PB = {
  state: "idle",    // "idle" | "playing" | "looping"
  kind: null,       // "span" (the stretch picked) | "page" (from the page to the end)
  gen: 0, starting: false,
  a: null, piano: null, bus: null,
  args: null, tr: null, ev: null, base: 0, from: null, // what plays (trackArgs), the schedule (playtime track), its events (bars + notes), tempo, Sing-order index
  t0: 0, s0: 0, speed: 1, // the clock: audio time t0 ↔ schedule time s0 (s at 100%; a loop's rounds add up)
  round: 0, idx: 0, // the next event to schedule
  sched: [],        // scheduled: { id, midi, when, end, sound, muted (not lit, not heard), X, round, g, src, off, stop, damped } and bar marks { bar, when, k, mi, round }
  log: [],          // every note struck: { id, midi, when, dur, X, round } (tests)
  timer: 0, raf: 0,
  lit: new Map(), litKey: "", sysEl: null, // what's lit (id → "play"); the line playing
  k: -1, kr: -1, mi: -1, // the bar the music is in (index in the schedule's bars, its round, its written bar)
  pageOf: new Map(), musicPage: 0, turns: [], defer: null, // defer: a turn waiting for a finger to lift
  busyInk: [],      // what the controls kept off when last placed while playing (stage px): the page's ink, the stretch's bands
};
// A note's level, n keys struck together (a big chord softer: 1 → 1.2, 3 → 1, 6 → 0.57), into a
// bus at BUS with a soft limiter (piano.js pianoBus): the full score's thickest moments, chords
// over the tune with the last ones still ringing, went past full scale (crackles).
const level = (n) => Math.min(1.2, 4 / ((n || 1) + 1));
const BUS = 0.8;
const whenOf = (X) => PB.t0 + (X - PB.s0) / PB.speed;
// A loop's round: the music, then a breath before it starts again (v216, the owner: "a slight delay
// before restarting the loop") — in the music's own seconds, so it's a little longer slowed down.
const LOOP_GAP = 0.8;
const periodOf = () => PB.tr.len + LOOP_GAP;

// The song's own tempo (Sing's "Type a tempo" / "Tap the beat": quarter notes a minute).
function songBpm() {
  try {
    const b = Number(JSON.parse(recall(K.timing) || "{}")?.[S.song]?.bpm);
    return b >= 20 && b <= 400 ? b : null;
  } catch { return null; }
}
const tempoBase = () => songBpm() || songSing()?.tempo || songTime()?.first || DEFAULT_TEMPO;

// What ▶ plays: { bars, span, base, from } — kept while it plays, so a change of what's heard
// (hear) schedules the same music again (trackOf).
function trackArgs(kind) {
  const T = songTime(), base = tempoBase();
  if (kind === "span") {
    const { q0, end } = S.sel, bars = [];
    // (to the bar its last note is in: a stretch ending at a barline has nothing of the next one)
    for (let m = barAt(T, q0); m <= barAt(T, end - 1e-3); m++) bars.push(m);
    // (a chord picked: only its notes)
    return { bars, span: { q0, q1: end }, base, from: null, only: S.sel.note ? new Set(S.sel.note.ids) : null };
  }
  // (from the first played bar that is the page's first written one)
  const order = songSing()?.order || T.bars.map((_, i) => i);
  const first = firstMeasureShown() ?? 0;
  let from = order.indexOf(first);
  if (from < 0) from = order.findIndex((m) => m > first);
  if (from < 0) from = 0;
  return { bars: order.slice(from), span: null, base, from };
}
// The schedule (playtime track) for those, with what's heard now.
function trackOf(args) {
  // (a chord picked sounds whatever the chips say: it's what was asked for — what the view draws of it)
  const vk = viewKeep(), keep = args.only ? (e) => args.only.has(e.id) && vk(e) : playKeep();
  const tr = track(songTime(), { bars: args.bars, span: args.span, keep, base: args.base, hear: args.only ? null : hearOf(), loud: args.only ? null : loudOf() });
  // (from the page: once only rests are left, the music's over — it stops after the last note heard)
  if (!args.span) {
    let last = -1;
    for (const it of tr.items) if (it.sound) last = Math.max(last, it.sec + it.hold);
    if (last > 0 && last < tr.len) tr.len = last;
  }
  return { ...tr, base: args.base, from: args.from };
}
// Its events: the bar marks and the notes, in time (a bar's mark before its notes).
// (nothing from the end on: a bar of rests after the last note heard would turn the page to it —
// the owner, v209: "it scrolls to the next page, which is all rests, and just lands there" — and a
// loop's next round starts there)
const eventsOf = (tr) => [...tr.bars.map((b) => ({ bar: true, ...b })), ...tr.items, ...(tr.rests || [])].filter((e) => e.sec < tr.len - 1e-6 || (e.bar && e.sec <= 0)).sort((x, y) => x.sec - y.sec || (y.bar ? 1 : 0) - (x.bar ? 1 : 0));

async function playStart(kind, loop = false) {
  if (pdf.on || !S.ready || (kind === "span" && !S.sel)) return;
  if (window.resonatePlay?.quiet?.()) return; // (the one-page shell: Sing records)
  window.resonatePlay?.beforeSound?.(); // (the shell's tuner gives its mic up first, and Sing stops)
  stopPlay();
  handsOn()?.clear(tvNow()); // (a hand shown idle — a stretch, a press — lets go, and ▶'s glides on from where it is)
  const gen = ++PB.gen;
  const a = getCtx("tap"); // (in the tap: iOS starts audio only from one — the session first)
  let tr, args;
  const tb = performance.now();
  try { args = trackArgs(kind); tr = trackOf(args); } catch (err) { console.warn("play", err); return; }
  S.t.track = ms(tb);
  if (!(tr.len > 0)) return;
  if (kind === "span") markUsed(); // (a bookmark played: its age starts again)
  const ev = eventsOf(tr);
  Object.assign(PB, {
    state: loop ? "looping" : "playing", kind, starting: true, a, piano: null, args, tr, ev, base: tr.base, from: tr.from,
    speed: S.speed, t0: 0, s0: 0, round: 0, idx: 0, sched: [], log: [],
    lit: new Map(), litKey: "", sysEl: null, k: -1, kr: -1, mi: -1, musicPage: 0, turns: [], defer: null,
    busyInk: [], drawn: -1, fingAt: null, litNow: null, endAt: null,
  });
  activity("play");
  playButtons();
  placeSelbar("keep"); // (shown now with no stretch: placed; with one: where it is)
  // the context running (iOS: from the tap's resume) and the piano in
  const t0 = performance.now();
  for (;;) {
    if (gen !== PB.gen) return;
    if (a.state === "running") {
      let piano;
      try { piano = await loadPiano(a); } catch (err) { console.warn("piano", err); if (gen === PB.gen) stopPlay(); return; }
      if (gen !== PB.gen) return;
      if (a.state !== "running") continue;
      PB.piano = piano;
      break;
    }
    // (a context that won't start is given up: the next tap starts over with a new one)
    if (a.state === "closed" || a !== ac || performance.now() - t0 > 3000) { if (gen === PB.gen) stopPlay(); return; }
    await sleep(30);
  }
  PB.starting = false;
  PB.bus = pianoBus(a, BUS);
  PB.t0 = a.currentTime + LEAD + (PB.tr.pre || 0); // (grace notes before the first note: before 0; PB.tr: what's heard may have changed meanwhile)
  keepAwake(a); // (the presses' source: one for both)
  pump();
  PB.timer = setInterval(pump, PUMP);
  PB.raf = requestAnimationFrame(frame);
  playButtons();
}

// Schedule what starts within AHEAD s (round after round in a loop).
function pump() {
  if (PB.state === "idle" || !PB.piano) return;
  const a = PB.a, now = a.currentTime, until = now + AHEAD, ev = PB.ev, len = PB.tr.len;
  const fed = [];
  for (let guard = 0; guard < 50000; guard++) {
    if (PB.idx >= ev.length) {
      if (PB.state !== "looping") break;
      PB.round++;
      PB.idx = 0;
      continue;
    }
    const e = ev[PB.idx], X = PB.round * periodOf() + e.sec, when = whenOf(X);
    if (when >= until || (PB.endAt != null && X >= PB.endAt - 1e-6)) break;
    PB.idx++;
    if (when < now - 0.05) continue; // (missed: the page was held up longer than the lookahead)
    if (e.bar) { PB.sched.push({ bar: true, when, k: e.k, mi: e.mi, round: PB.round }); continue; }
    if (e.rest) { PB.sched.push({ rest: true, id: e.id, when, end: when + Math.max(e.dur / PB.speed, MIN_LIT), round: PB.round }); continue; }
    const x = { id: e.id, midi: e.midi, when, end: when + Math.max(e.dur / PB.speed, MIN_LIT), sound: e.sound, muted: !!e.muted, X, round: PB.round, hand: e.hand ??= handOf(S.P.facts.get(e.id) || {}, e.id) };
    if (e.sound) {
      const hold = e.hold / PB.speed, tmp = [];
      x.g = playPiano(a, PB.piano, Math.max(when, now), hold, e.midi, level(e.n) * (e.acc || 1) * (PB.tr.loud ? (e.loud ? LOUD : SOFT) : 1), tmp, PB.bus);
      x.src = tmp[0];
      x.off = when + hold;
      x.stop = when + Math.max(0.12, hold) + 0.8;
      x.log = { id: e.id, midi: e.midi, when, dur: hold, X, round: PB.round, n: e.n };
      PB.log.push(x.log);
    }
    PB.sched.push(x);
    fed.push(x);
  }
  if (fed.length) handFeed(fed); // (the drawn hand: what it plays)
  // (forget what's long over: notes rung out, bar marks older than a long bar)
  const old = now - 1;
  PB.sched = PB.sched.filter((x) => (x.bar ? x.when > now - 30 : Math.max(x.end, x.stop || 0) > old));
  if (PB.log.length > 8000) PB.log.splice(0, PB.log.length - 8000);
}

// Every frame: what sounds (lit), the bar the music is in (the page follows), the end.
function frame() {
  PB.raf = 0;
  if (PB.state === "idle") return;
  const a = PB.a;
  if (!a || a.state === "closed") { stopPlay(); return; }
  const now = a.currentTime - (a.outputLatency || a.baseLatency || 0); // (what is heard now)
  if (PB.state === "playing" && now >= whenOf(PB.tr.len) + 0.05) { stopPlay(true); return; }
  if (PB.endAt != null && now >= whenOf(PB.endAt) + 0.05) { stopPlay(true); return; }
  const lit = new Map();
  let bar = null;
  for (const e of PB.sched) {
    if (e.bar) { if (e.when <= now + 0.001 && (!bar || e.when >= bar.when)) bar = e; }
    else if (e.when <= now && now < e.end) lit.set(e.id, e);
  }
  if (bar && (bar.k !== PB.k || bar.round !== PB.kr)) {
    PB.k = bar.k; PB.kr = bar.round; PB.mi = bar.mi;
    follow(bar.mi);
  }
  setLit(lit);
  handsOn()?.tick(tvNow());
  PB.raf = requestAnimationFrame(frame);
}

// The music moved into written bar mi: turn to its page when it's another page and not shown —
// not under a finger: while one is on the music (a peek held, a stretch being dragged) the turn
// waits for the lift (afterPress).
function follow(mi) {
  if (!S.ready || pdf.on || !S.v || S.loaded !== S.v) return;
  if (S.from != null && mi < S.from && !gests.size) { autoTurn = true; try { wholeFor(mi); } finally { autoTurn = false; } }
  let p = PB.pageOf.get(mi);
  if (p === undefined) {
    try { p = tk.getPageWithElement("m" + S.v.firstMeasureAtOrAfter(mi)) || 0; } catch { p = 0; }
    PB.pageOf.set(mi, p);
  }
  if (!p || p === PB.musicPage) return;
  PB.musicPage = p;
  PB.defer = null;
  if (shownPages().includes(p)) return;
  if (gests.size) { PB.defer = { mi, page: p }; return; }
  turnWith(mi, p);
}
let autoTurn = false; // (show() inside a turn the music made)
function turnWith(mi, p) {
  autoTurn = true;
  try { goPage(S.spread && p % 2 === 0 ? p - 1 : p); } finally { autoTurn = false; }
  PB.turns.push({ mi, page: p, k: PB.k, round: PB.kr, t: Math.round(performance.now()) });
  if (PB.turns.length > 50) PB.turns.shift();
}
// A press ended (g): the turn it held back is taken at the last finger's lift — unless a press
// picked a stretch or a chord (it's on the page shown: the page stays, as after a turn by hand; the
// music's next page is followed).
function afterPress(g) {
  if ((g.drag && g.anchor) || g.picked) PB.defer = null;
  if (gests.size) return;
  const d = PB.defer;
  PB.defer = null;
  if (!d || PB.state === "idle" || !S.ready || pdf.on) return;
  if (d.page === PB.musicPage && !shownPages().includes(d.page)) turnWith(d.mi, d.page);
}

// Light what sounds (ids → scheduled entries) on the shown pages (.play, the words under it too) and
// on the keyboard; a muted part's notes aren't lit at all (the owner: "if I turn off voice … I
// would expect it to not highlight those notes when playing" — v80 lit them lighter, .hush). The
// line playing (its notes', else its bar's): kept for where the controls go after a new layout —
// found again after every drawing (a turn, a new layout), rests and held notes included.
// (PB.lit: id → the class it has — an entry's muted flag can change under it: rehear)
function setLit(lit) {
  const cls = new Map();
  for (const [id, e] of lit) if (!e.muted) cls.set(id, "play");
  const key = [...cls].map(([id, c]) => id + c[0]).join(" ");
  if (key === PB.litKey && PB.drawn === S.showGen) return;
  PB.litKey = key;
  PB.drawn = S.showGen;
  const on = (id) => { const g = document.getElementById(id); return g && stage.contains(g) ? g : null; };
  for (const [id, c] of PB.lit) if (cls.get(id) !== c) on(id)?.classList.remove(c);
  let sys = null;
  for (const [id, c] of cls) {
    const g = on(id);
    if (!g) continue;
    g.classList.add(c);
    sys ||= g.closest("g.system");
  }
  PB.lit = cls;
  if (!sys && PB.mi >= 0 && S.v && PB.state !== "idle") {
    const m = on("m" + S.v.firstMeasureAtOrAfter(PB.mi));
    sys = m?.closest("g.system") || null;
  }
  PB.sysEl = sys; // (the controls stay where they are while ▶ plays: placed again only after a new layout or a turn by hand)
  if (PB.state !== "idle") playKeys(lit);
}

// The keys ▶ sounds now, by hand, on the keyboard (with the strikes') — not a muted part's. (The
// fingering on: each note's digit decided the first frame it's lit — fingSeen —, and a key both a
// keyboard note and another part's note sound is the keyboard note's.)
function playKeys(lit) {
  const keys = new Map(), on = fingOn();
  for (const e of lit.values()) {
    if (e.muted || e.rest) continue;
    if (on) fingSeen(e);
    if (keys.has(e.midi) && !(on && fingOf(e.id) && !fingOf(keys.get(e.midi).id))) continue;
    const f = S.P.facts.get(e.id);
    if (f) keys.set(e.midi, { hand: e.hand, label: labelOf(f), id: e.id, fd: !!e.fd });
  }
  PB.litNow = lit;
  KB.play = keys;
  drawKeys();
}
// A note ▶ strikes, the first frame it's lit (the fingering on): its digit shows when its hand comes
// to a new position — its frame changes (or a loop's round starts) — with every note of its hand
// struck there (docs/FINGERING.md §5: digits sparse, as printed music).
function fingSeen(e) {
  if (e.fd !== undefined) return;
  const n = fingOf(e.id);
  if (!n) { e.fd = false; return; }
  const at = (PB.fingAt ||= {}), cur = at[n.h];
  if (!cur || cur.p !== n.p || cur.round !== e.round) { at[n.h] = { p: n.p, when: e.when, round: e.round }; e.fd = n.f > 0; }
  else e.fd = n.f > 0 && Math.abs(e.when - cur.when) < 0.02;
  if (e.log) e.log.fd = e.fd; // (tests: playback.scheduled)
}

// ■, the end, or anything that stops it (another ▶, song, view, 📄, the page hidden or left).
// natural: the music ran out (its last notes ring on).
function stopPlay(natural = false, tc = STOP_TC) {
  PB.gen++;
  const was = PB.state !== "idle" || PB.starting;
  clearInterval(PB.timer);
  PB.timer = 0;
  if (PB.raf) cancelAnimationFrame(PB.raf);
  PB.raf = 0;
  const a = PB.a;
  if (a && a.state !== "closed") {
    const now = a.currentTime;
    for (const e of PB.sched) {
      if (!e.src) continue;
      try {
        if (e.when > now + 0.005) {
          // (not started: never will — as holdPiano's release before the start)
          e.g.gain.cancelScheduledValues(0);
          e.g.gain.setValueAtTime(0, now);
          e.src.stop(e.when);
        } else if (!natural) {
          e.g.gain.cancelScheduledValues(now);
          e.g.gain.setTargetAtTime(0, now, tc);
          e.src.stop(now + tc * 8);
        }
      } catch {}
    }
  }
  if (was) handsOn()?.clear(tvNow()); // (the drawn hand: rests where it is, then fades — or glides on from there at the next ▶)
  Object.assign(PB, { state: "idle", kind: null, starting: false, piano: null, sched: [], busyInk: [], sysEl: null, defer: null, fingAt: null, litNow: null });
  if (!was) return;
  if (a && awake.src && awake.a === a) keepAwake(a); // (awake AWAKE ms from the stop, as from a lift — never while hidden)
  setLit(new Map());
  KB.play = new Map();
  drawKeys();
  playButtons();
  placeSelbar("keep");
}

// Change the speed: what hasn't started is taken back and scheduled again from here at the new one.
function setSpeed(v) {
  if (!SPEEDS.includes(v)) return;
  S.speed = v;
  speedSel.value = String(v);
  if (S.song) { S.st.speed = v; saveState(); }
  if (PB.state === "idle" || !PB.piano) { PB.speed = v; return; }
  reschedule(PB.a.currentTime + 0.05, v);
}
// From audio time `at`: what was scheduled to start later is taken back (silenced at its start) and
// the schedule (PB.ev) laid again from there — at `speed` (the clock stays continuous at `at`).
function reschedule(at, speed = PB.speed) {
  const now = PB.a.currentTime;
  const X = PB.s0 + (at - PB.t0) * PB.speed;
  PB.sched = PB.sched.filter((e) => {
    if (e.when <= at) return true;
    if (e.src) try { e.g.gain.cancelScheduledValues(0); e.g.gain.setValueAtTime(0, now); e.src.stop(e.when); } catch {}
    return false;
  });
  PB.log = PB.log.filter((e) => e.when <= at);
  PB.t0 = at;
  PB.s0 = X;
  PB.speed = speed;
  const len = PB.tr.len, per = periodOf();
  PB.round = PB.state === "looping" && len > 0 ? Math.floor(X / per + 1e-9) : 0;
  const local = X - PB.round * per;
  PB.idx = PB.ev.findIndex((e) => e.sec > local + 1e-9);
  if (PB.idx < 0) PB.idx = PB.ev.length;
  handsOn()?.cut(at, tvNow()); // (the drawn hand: what starts later comes again with pump)
  pump();
}
// What's heard changed (a chip) while ▶ plays: the same music scheduled again with it from now —
// everything not yet started is taken back (silenced at its start, as ■ does) and laid again from
// the new schedule, a heard note due in the next instant included (the unison the muted part had
// taken is the piano's again); what a newly muted part already sounds is damped (STOP_TC) and no
// longer lit; a part unmuted comes in at its next note (a note half over isn't struck late). A key
// nothing heard sounds any more — a unison whose struck twin was the muted part's — isn't lit
// either. (v80's first build kept what was due within 50 ms and damped a muted note there as if it
// sounded: the cancel took its level back to full, so it still started — a blip of the part just
// muted — and the heard twin it had beaten was never struck.)
function rehear() {
  // (a chord picked sounds whatever the chips say: its notes go on sounding, lit — v97's first build
  // cut them at a chip's tap, then struck them again the next round)
  if ((PB.state === "idle" && !PB.starting) || !PB.args || PB.args.only) return;
  const t = performance.now();
  PB.tr = trackOf(PB.args);
  PB.ev = eventsOf(PB.tr);
  S.t.rehear = ms(t);
  if (!PB.piano) return; // (still starting: it schedules from the new one)
  const now = PB.a.currentTime;
  const muted = mutedKeys();
  const on = fingOn();
  const isMuted = (id) => { const e = S.Tid.get(id); return !!e && muted.has(groupOfEl(e, on)?.key); };
  // (what has started: reschedule below takes back everything later)
  for (const e of PB.sched) {
    if (e.bar || e.rest || e.when > now || !isMuted(e.id)) continue;
    e.muted = true;
    if (e.src && !e.damped) {
      e.damped = true;
      try { e.g.gain.cancelScheduledValues(now); e.g.gain.setTargetAtTime(0, now, STOP_TC); e.src.stop(now + STOP_TC * 8); } catch {}
      e.off = Math.min(e.off ?? now, now);
      if (e.log) e.log.cut = now; // (the log says when it was cut)
    }
  }
  for (const e of PB.sched) {
    if (e.bar || e.rest || e.muted || e.src || e.when > now) continue;
    const live = PB.sched.some((x) => x.src && !x.damped && x.midi === e.midi && x.when <= now && x.off > now);
    if (!live) e.muted = true;
  }
  reschedule(now);
  S.t.rehear = Math.round((performance.now() - t) * 10) / 10;
}

const ICONS = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l10.6-6.8a.8.8 0 0 0 0-1.4L9.2 4.5A.8.8 0 0 0 8 5.2z" fill="currentColor"/></svg>',
  stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="6.5" width="11" height="11" rx="1.6" fill="currentColor"/></svg>',
};
function setIcon(btn, kind, label) {
  if (btn.dataset.icon !== kind) { btn.dataset.icon = kind; btn.innerHTML = ICONS[kind]; }
  btn.setAttribute("aria-label", label);
  btn.title = label;
}
function playButtons() {
  const on = PB.state !== "idle" || PB.starting;
  setIcon(playBtn, on ? "stop" : "play", on ? "Stop" : "Play");
  playBtn.disabled = !on && (!S.ready || pdf.on);
  selLoopBtn.setAttribute("aria-pressed", String(PB.state === "looping" && PB.endAt == null));
  remote.changedSoon();
}

// The stretch's controls (⟳ speed ✕; speed while the page plays — ▶ / ■ is the main one, in the bar
// or the shell's dock: a second ▶ there read as two different things to press): over the music where
// they cover none of the stretch's bands and the peeked chord and its names — while ▶ plays, as
// little of the page's ink as they can: at the stage's foot (just above the keyboard when it's on:
// it's under the stage), else its head, else a corner, else in free paper between two lines; where
// nothing is clear, the place covering least. They're placed when they show, when a stretch is
// picked, after a new layout or a turn by hand ("place"), and — idle — for a peek ("soft"). While
// ▶ plays they stay put (the owner: "sometimes it will jump suddenly during playback" — v79–80
// moved them off the line playing at every new line and for every peek): only kept inside the
// stage; at a turn the music makes ("auto") they move only if they'd cover the stretch's bands on
// the new page, and then slide there (TURN_MS), never jump.
const SB = { x: 0, y: 0, at: "", moves: 0, slides: 0, anim: 0 };
const TURN_MS = 150;
function placeSelbar(why = "place") {
  const on = PB.state !== "idle" || PB.starting;
  const show = S.ready && !pdf.on && (!!S.sel || on);
  const was = !selbar.hidden;
  selbar.hidden = !show;
  if (!show) return;
  selClearBtn.hidden = selMarkBtn.hidden = !S.sel;
  selLoopBtn.hidden = !S.sel && !on; // (v209: while the song plays too — it loops what ▶ plays)
  if (S.unf) selMarkBtn.hidden = true;
  const st = stage.getBoundingClientRect();
  const w = selbar.offsetWidth, h = selbar.offsetHeight, m = 10;
  const rel = (r) => [r.left - st.left, r.top - st.top, r.right - st.left, r.bottom - st.top];
  const bands = [...stage.querySelectorAll(".page .sel")].map((b) => rel(b.getBoundingClientRect()));
  const covers = (x, y) => bands.some(([l, t, r, b]) => Math.min(r, x + w) - Math.max(l, x) > 1 && Math.min(b, y + h) - Math.max(t, y) > 1);
  const keep = () => {
    // (inside the stage: the chips added or a narrower stage)
    const x = Math.max(m, Math.min(st.width - w - m, SB.x)), y = Math.max(m, Math.min(st.height - h - m, SB.y));
    if (x !== SB.x || y !== SB.y) moveSelbar(x, y, SB.at, false);
  };
  if (was && on && why !== "place" && !(why === "auto" && covers(SB.x, SB.y))) return keep();
  if (was && !on && why === "keep") return keep();
  const yB = st.height - h - m, yT = m;
  const xC = (st.width - w) / 2, xR = st.width - w - m, xL = m;
  const busy = [...bands];
  if (on) busy.push(...pageInk(st));
  else if (peekShown()) {
    for (const pk of peeks) for (const it of pk.items) busy.push(rel(it.head.getBoundingClientRect()));
    if (bubbleEl.classList.contains("on")) busy.push(rel(bubbleEl.getBoundingClientRect()));
  }
  PB.busyInk = on ? busy : [];
  const spots = [[xC, yB, "bottom"], [xC, yT, "top"], [xR, yB, "bottom-right"], [xL, yB, "bottom-left"], [xR, yT, "top-right"], [xL, yT, "top-left"]];
  // (else the free paper of a column — right, middle, left — between what's busy there: between
  // two lines, where the justified page leaves room)
  for (const [x, at] of [[xR, "gap-right"], [xC, "gap"], [xL, "gap-left"]]) {
    const cuts = busy.filter(([l, , r]) => r > x && l < x + w).map(([, t, , b]) => [t, b]).sort((a, b) => a[0] - b[0]);
    let y0 = m;
    for (const [t, b] of [...cuts, [st.height - m, st.height - m]]) {
      if (t - y0 >= h + 4) spots.push([x, (y0 + t - h) / 2, at]);
      y0 = Math.max(y0, b);
    }
  }
  let best = null;
  for (const [x, y, at] of spots) {
    // (the stretch's bands first: never over them where a place clear of them exists)
    let o = covers(x, y) ? 1e9 : 0;
    for (const [l, t, r, b] of busy) o += Math.max(0, Math.min(r, x + w) - Math.max(l, x)) * Math.max(0, Math.min(b, y + h) - Math.max(t, y));
    if (!best || o < best.o - 0.5) best = { x, y, o, at };
    if (o === 0) break;
  }
  moveSelbar(best.x, best.y, best.at, was && why === "auto");
}
function moveSelbar(x, y, at, slide) {
  x = Math.round(x); y = Math.round(y);
  if (same(x, y)) return;
  clearTimeout(SB.anim);
  if (slide && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    selbar.style.transition = `transform ${TURN_MS}ms ease-out`;
    SB.anim = setTimeout(() => { selbar.style.transition = ""; }, TURN_MS + 50);
    SB.slides++;
  } else selbar.style.transition = "";
  selbar.style.transform = `translate(${x}px, ${y}px)`;
  selbar.dataset.at = at;
  Object.assign(SB, { x, y, at });
  SB.moves++;
  function same(x, y) { return selbar.style.transform === `translate(${x}px, ${y}px)` && SB.x === x && SB.y === y; }
}
// The ink of the page(s) shown (stage px, [left, top, right, bottom]): every bar's staves with their
// notes and words, and its marks.
function pageInk(st) {
  const ink = [];
  for (const g of stage.querySelectorAll(".page g.system > g.measure > g")) {
    const r = g.getBoundingClientRect();
    if (r.width || r.height) ink.push([r.left - st.left, r.top - st.top, r.right - st.left, r.bottom - st.top]);
  }
  return ink;
}

playBtn.addEventListener("click", () => (PB.state !== "idle" || PB.starting ? stopPlay() : S.sel ? playStart("span") : playStart("page", !!S.loopAll)));
// ⟳: a stretch idle → loop it; playing → loops from here on, in place (the owner, v209: "loop a song
// when I hit play … even if I don't select a section"); looping a stretch → ■; looping the song →
// plays on to its end. The song's loop is kept for the next ▶ (S.loopAll, this visit).
selLoopBtn.addEventListener("click", () => {
  if (PB.state === "playing") {
    PB.state = "looping";
    if (PB.kind === "page") S.loopAll = true;
    playButtons();
  } else if (PB.state === "looping" && PB.kind === "page") {
    // (the round heard now plays to its end, then it stops: what's scheduled past it is taken back)
    S.loopAll = false;
    if (PB.piano) {
      const now = PB.a.currentTime, X = PB.s0 + (now - PB.t0) * PB.speed;
      const per = periodOf(), r = Math.floor(X / per + 1e-9);
      PB.endAt = X - r * per < PB.tr.len ? r * per + PB.tr.len : (r + 1) * per + PB.tr.len; // (in the breath: the next round plays out)
      reschedule(now);
    } else PB.state = "playing";
    playButtons();
  } else if (PB.state === "looping") stopPlay();
  else if (S.sel) playStart("span", true);
});
selClearBtn.addEventListener("click", () => { if (PB.kind === "span") stopPlay(); clearSel(); });
speedSel.addEventListener("change", () => setSpeed(Number(speedSel.value)));

// ---------------------------------------------------------------------------
// Fading: after a few practice days at a level, the bar offers fewer names — never by itself,
// never scored. A practice day: a calendar day the song was on screen (the page visible) for
// ≥ 5 minutes, with a page turn or a peek. Kept per song in resonate.play[id].days =
// { n (days at this level), ask (offer at n ≥ ask), d (today), ms (visible today), act, done }.

const DAY_MS = 5 * 60 * 1000;
const TICK = 15000;
const ASK = 3;
let lastTick = performance.now(), daysSaved = 0;
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const count = (v, dflt) => (Number.isInteger(v) && v >= 0 ? v : dflt);
function days() {
  let x = S.st.days;
  if (!x || typeof x !== "object" || Array.isArray(x)) x = S.st.days = {};
  x.n = count(x.n, 0);
  x.ask = count(x.ask, ASK);
  const t = today();
  if (x.d !== t) Object.assign(x, { d: t, ms: 0, act: false, done: false });
  x.ms = Number.isFinite(x.ms) && x.ms > 0 ? x.ms : 0;
  return x;
}
function countDay(x) {
  if (!x.done && x.act && x.ms >= DAY_MS) { x.n++; x.done = true; }
}
// A page turn, a peek or a ▶ on the open song.
function activity() {
  if (!S.song || !S.ready) return;
  const x = days();
  if (x.act) return;
  x.act = true;
  countDay(x);
  if (x.done) saveState(); // (the day counted just now)
}
setInterval(() => {
  const now = performance.now(), dt = Math.min(TICK, now - lastTick);
  lastTick = now;
  if (!S.song || !S.ready || pdf.on || document.visibilityState !== "visible") return;
  const x = days();
  if (x.done) return; // (today is counted: nothing more to keep)
  x.ms += dt;
  countDay(x);
  if (x.done || Date.now() - daysSaved >= 30000) { daysSaved = Date.now(); saveState(); } // (≤ every 30 s, and at pagehide)
}, TICK);

// The level was changed by hand: the count starts again.
function levelChanged() {
  if (!S.song) return;
  const x = days();
  x.n = 0;
  x.ask = ASK;
  hideOffer();
}
function songShown() {
  lastTick = performance.now();
  showOffer();
}
function songClosed() { hideOffer(); }

let offerTo = null; // the level the chip offers
function showOffer() {
  const x = S.st.days;
  const due = S.names !== "off" && x && typeof x === "object" && count(x.n, 0) >= count(x.ask, ASK);
  if (!due) return hideOffer();
  offerTo = S.names === "some" ? "off" : "some";
  const yes = document.createElement("button");
  yes.type = "button";
  yes.id = "offer-yes";
  yes.textContent = offerTo === "some" ? "Some" : "Off";
  yes.title = "Fewer names: " + yes.textContent; // (a big phone shows the button without the question)
  yes.setAttribute("aria-label", yes.title);
  yes.addEventListener("click", () => { const to = offerTo; hideOffer(); if (to) setNames(to, true); });
  const no = document.createElement("button");
  no.type = "button";
  no.id = "offer-no";
  no.textContent = "✕";
  no.setAttribute("aria-label", "Not now");
  no.title = "Not now";
  no.addEventListener("click", () => {
    const d = days();
    d.ask = d.n + ASK;
    hideOffer();
    saveState();
  });
  const t = document.createElement("span");
  t.textContent = "Fewer names?";
  yes.disabled = no.disabled = pdf.on;
  offerEl.replaceChildren(t, yes, no);
  offerEl.hidden = false;
}
function hideOffer() {
  offerTo = null;
  offerEl.hidden = true;
  offerEl.replaceChildren();
}

// ---------------------------------------------------------------------------
// The original PDF (📄): for a song made with PDF → Song whose PDF is on this device — and all a PDF
// only (not converted yet) shows: there it's always on, with the keyboard under it (openPdf). pdf.js
// (shipped for the OMR) draws one page — two side by side when each is still ≥ 75% of print
// size — fitted to the stage (the base canvas, #pdfview, at the screen's pixel ratio); the same
// ‹ › and keys turn its pages (a tap on it does nothing). It zooms and pans: two fingers, a
// trackpad pinch or ctrl / ⌘ / alt + wheel, − / + (and the + − 0 keys), a double tap (fit ⇄
// zoomed); a drag or the wheel pans. A zoom is a transform while it moves; once it settles the
// part on screen is drawn again sharp at that zoom (a second canvas the size of the view at most —
// a whole page at 4× would be ~30 M pixels on an iPad). The sheet stays laid out underneath
// (hidden), so going back is instant and at its place.
// Where the music is (pdfmap.js, from the song's own MusicXML as Audiveris wrote it): the bars in
// focus — the stretch picked, else the bars on the score's page(s) shown — get a red border on
// the PDF, a rect a system, and the PDF opens on their page zoomed onto them (⌖ goes back there).
// ⟳ reads the PDF again (PDF → Song, or the one-page shell's own reprocess).

const PDFJS = new URL("./omr/pdfjs/", import.meta.url).href;
const PRINT = 96 / 72; // CSS px per pt at print size
const ZMAX = 8, ZSTEP = 1.5, ZTAP = 2.5, FOCUS_ZMAX = 4;
const DETAIL_PX = 6e6; // the sharp canvas's pixels at most (an iPad's view at 2× is ~3.8 M)
const SETTLE = 160;    // ms after the last zoom / pan move: the view drawn sharp again
// (open: the opening under way — a newer one or pdfOff wins; gen: the drawing under way)
// (W, H: the stage the last drawing was made for)
// fit: the fitted sheet { bw, bh, x0 (its left at zoom 1), boxes [{ pg, p, s, x, w, h }] } (CSS px);
// z, tx, ty: the zoom (1 = fitted) and where the sheet's top left is in the view;
// want: what the next drawing places — "focus" (zoomed onto the focus), "keep" (same zoom, the
// same point centred: a rotation), "turn" (same zoom and x, the page's top: ⌖ goes to the focus)
// (shown: a page drawn since it opened)
const pdf = {
  has: false, on: false, open: 0, gen: 0, task: null, doc: null, pages: 0, page: 1, spread: false, canvas: null, busy: false, shown: false, W: 0, H: 0,
  drawn: 0, back: false, save: false, // the last page drawn; going back to it after a page failed; the page to keep once drawn
  wrap: null, sheet: null, detail: null, dgen: 0, dtask: null, dz: 0, settle: 0, anim: 0, borders: [],
  fit: null, z: 1, tx: 0, ty: 0, want: null, focus: null, center: null,
};
let pdfLib = null, pdfLibFails = 0;
let pdfTask = null; // the page drawing under way (pdf.js RenderTask)
async function pdfjs() {
  if (!pdfLib) {
    // (a browser may keep a failed module import for the page's life — offline before pdf.js was
    // cached, every PDF only failed until a reload —, so a retry asks for a new address, as engine())
    const q = pdfLibFails ? `?r=${pdfLibFails}` : "";
    let lib;
    try { lib = await import(`./omr/pdfjs/pdf.min.mjs${q}`); } catch (err) { pdfLibFails++; throw err; }
    lib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.mjs";
    pdfLib = lib;
  }
  return pdfLib;
}

async function pdfCheck(id, source) {
  if (source !== "pdf") return;
  let has = false;
  try { has = (await listPdfIds()).includes(id); } catch {}
  if (S.song !== id) return;
  if (!has) { has = await cloudPdf(id); if (S.song !== id) return; } // (v198: fetched from the cloud)
  pdf.has = has;
  pdfBtn.hidden = !has || S.pdfOnly;
}
// A song's PDF from the cloud (sync.js fetchPdf: signed in, synced) → true when it's here now.
async function cloudPdf(id) {
  try { return await (await import("./sync.js?v=231")).fetchPdf(id); } catch (err) { console.warn("pdf from the cloud", err); return false; }
}

// (back from the PDF: the sheet is laid out again at once if the stage changed meanwhile — a rotation)
pdfBtn.addEventListener("click", () => { if (S.pdfOnly) return; if (!pdf.on) return pdfOn(); pdfOff(); clearTimeout(resizeTimer); sized(); });

function pdfControls() {
  remote.changedSoon();
  pdfBtn.setAttribute("aria-pressed", String(pdf.on));
  if (pdf.on) stage.dataset.pdf = "";
  else delete stage.dataset.pdf;
  pdfBar.hidden = !pdf.on;
  pdfFocusBtn.hidden = !pdf.focus;
  dock(); // (the keyboard: hidden over the PDF — the page gets its height; a PDF only keeps it)
  renderHear();
  fingButton(); // (the fingering's button: not over the PDF)
  handsSel.disabled = pdf.on || !S.ready;
  for (const b of offerEl.querySelectorAll("button")) b.disabled = pdf.on; // (kept in place: the bar doesn't move)
  listButton(); // (no bookmarks over the PDF)
  sizeButtons();
  placeSelbar(); // (the stretch's controls: not over the PDF)
  // (the PDF also opens when the sheet couldn't be drawn)
  if (pdf.on || S.ready) pager();
  else {
    pgEl.textContent = S.failed ? "" : "…";
    prevBtn.disabled = nextBtn.disabled = true;
  }
}

// (pdf.js 6: the document is freed — its worker ended — through its loading task)
const pdfFree = (task) => { try { task?.destroy()?.catch?.(() => {}); } catch {} };
// page: a page that couldn't be drawn (one pdf.js can't read, iOS out of canvas memory), not the PDF.
// A PDF only goes back to the last page that drew (or 1) and keeps its PDF and its bar (Convert):
// it has no sheet to go back to, and failing would also have kept the failing page as the one to
// open at — the song failed every time. That page failing too (or nothing else to go to) is the
// end. → the drawing gone back to (pdfRender's answer), or nothing.
function pdfFailed(page = false) {
  if (S.pdfOnly && page && pdf.on && pdf.doc && !pdf.back) {
    const bad = pdf.page;
    const to = pdf.drawn && pdf.drawn !== bad ? pdf.drawn : bad !== 1 ? 1 : 0;
    if (to) {
      pdf.back = true; // (until a page draws)
      pdf.page = to;
      pdf.save = true; // (the page that draws is the one to open at: never the failing one again)
      pdf.want = pdf.fit ? "turn" : null;
      pdfPager();
      const say = `Couldn't open page ${bad}.`;
      showMsg(say);
      setTimeout(() => { if (msgEl.textContent === say) showMsg(""); }, 3000);
      return pdfRender().then((r) => (r === "error" ? pdfFailed(true) : r));
    }
  }
  pdfOff();
  // (a PDF only has no sheet under it to go back to: it stays failed, said — not an empty stage)
  if (S.pdfOnly) return fail("pdf");
  showMsg("Couldn't open the PDF.");
  setTimeout(() => { if (msgEl.textContent === "Couldn't open the PDF.") showMsg(""); }, 3000);
}

// A song's stored PDF, opened with pdf.js → its loading task (task.promise: the document).
async function pdfLoad(id) {
  const [lib, rec] = await Promise.all([pdfjs(), getPdf(id)]);
  if (!rec?.pdf) throw new Error("no PDF stored");
  const src = rec.pdf;
  const data = src instanceof Blob ? new Uint8Array(await src.arrayBuffer())
    : ArrayBuffer.isView(src) ? new Uint8Array(src.buffer.slice(src.byteOffset, src.byteOffset + src.byteLength))
    : new Uint8Array(src.slice(0)); // (a copy: pdf.js hands the data to its worker)
  return lib.getDocument({ data, wasmUrl: PDFJS + "wasm/", standardFontDataUrl: PDFJS + "standard_fonts/", iccUrl: PDFJS + "iccs/" });
}

async function pdfOn() {
  if (!pdf.has || pdf.on || !S.song) return;
  const id = S.song, g = ++pdf.open;
  clearPeek();
  stopPlay();
  pdf.on = true;
  pdf.busy = true;
  pdf.focus = null;
  pdf.drawn = 0;
  pdf.back = pdf.save = false;
  pdfControls();
  try {
    const task = await pdfLoad(id);
    if (g !== pdf.open) { pdfFree(task); return; }
    pdf.task = task;
    const doc = await task.promise;
    if (g !== pdf.open) { if (pdf.task === task) pdf.task = null; pdfFree(task); return; }
    pdf.doc = doc;
    pdf.pages = doc.numPages;
    // (where the bars in focus are: their page, zoomed onto them; else the page shown last)
    let focus = null;
    try { focus = await pdfFocus(doc); } catch (err) { console.warn("pdf map", err); }
    if (g !== pdf.open) return;
    pdf.focus = focus?.rects.length ? focus : null;
    const p0 = Number(S.st.pdfPage);
    pdf.page = pdf.focus ? pdf.focus.page : Number.isInteger(p0) && p0 >= 1 && p0 <= pdf.pages ? p0 : 1;
    pdf.z = 1;
    pdf.want = pdf.focus ? "focus" : null;
    pdf.busy = false;
    pdfControls();
  } catch (err) {
    // (the PDF itself didn't open — pdf.js, the stored file: a PDF only stays failed)
    if (g !== pdf.open) return;
    console.warn("pdf", err);
    return pdfFailed();
  }
  // (its first page not drawn: a page, not the PDF — a PDF only goes back to page 1)
  if ((await pdfRender()) === "error" && g === pdf.open) await pdfFailed(true);
}

function pdfOff() {
  pdf.open++;
  pdf.gen++;
  pdf.dgen++;
  pdf.on = false;
  pdf.busy = false;
  pdf.shown = false;
  pdf.drawn = 0;
  pdf.back = pdf.save = false;
  pdf.W = pdf.H = 0;
  pdf.fit = null;
  pdf.focus = null;
  pdf.want = null;
  pdf.z = 1;
  pdfTask?.cancel();
  pdf.dtask?.cancel();
  pdf.dtask = null;
  clearTimeout(pdf.settle);
  cancelAnimationFrame(pdf.anim);
  pdfPtrs.clear();
  for (const c of [pdf.canvas, pdf.detail]) if (c) c.width = c.height = 0; // (iOS caps the canvas memory of a page)
  pdf.detail?.remove();
  pdf.detail = null;
  pdf.wrap?.remove();
  for (const b of pdf.borders) b.remove();
  pdf.borders = [];
  const task = pdf.task;
  pdf.task = null;
  pdf.doc = null;
  pdfFree(task); // (also ends an opening still under way)
  pdfControls();
}

const pdfLast = () => (pdf.spread ? (pdf.pages % 2 ? pdf.pages : pdf.pages - 1) : pdf.pages);
function pdfPager() {
  if (pdf.busy || !pdf.doc) {
    pgEl.textContent = "…";
    prevBtn.disabled = nextBtn.disabled = true;
    return;
  }
  const two = pdf.spread && pdf.page < pdf.pages;
  pgEl.textContent = (two ? `${pdf.page}–${pdf.page + 1}` : `${pdf.page}`) + ` / ${pdf.pages}`;
  prevBtn.disabled = pdf.page <= 1;
  nextBtn.disabled = pdf.page >= pdfLast();
}
function pdfTurn(d) {
  if (!pdf.doc || pdf.busy) return false;
  const p = Math.max(1, Math.min(pdfLast(), pdf.page + d * (pdf.spread ? 2 : 1)));
  if (p === pdf.page) return false;
  pdf.page = p;
  pdf.save = true; // (kept once it's drawn: a page that can't be drawn isn't the one to open at)
  pdf.back = false;
  pdf.want = "turn";
  pdfPager();
  pdfRender().then((r) => { if (r === "error") pdfFailed(true); });
  return true;
}

// Draw the shown page(s) fitted to the stage. A newer call wins: it cancels a drawing still under
// way first (pdf.js refuses a second render on a canvas in use — two quick pedal presses left the
// newer page undrawn and the older one finishing on the canvas). Never rejects: → true (drawn),
// false (overtaken, nothing to draw) or "error" (a page that can't be read, no canvas memory).
async function pdfRender() {
  const doc = pdf.doc;
  if (!doc || !pdf.on) return false;
  const g = ++pdf.gen;
  try {
    return await pdfDraw(doc, g);
  } catch (err) {
    if (g !== pdf.gen || err?.name === "RenderingCancelledException") return false;
    console.warn("pdf page", err);
    return "error";
  }
}
async function pdfDraw(doc, g) {
  const { W, H } = stageSize();
  if (W < 60 || H < 60) return false;
  // (the point in the middle of the view, kept across a rotation)
  if (pdf.fit && !pdf.want) pdf.want = "keep";
  if (pdf.want === "keep" && pdf.fit) pdf.center = pdfCenter();
  pdf.W = W; // (the stage this drawing is for: sized() leaves it alone at this size)
  pdf.H = H;
  const t0 = performance.now();
  const first = await doc.getPage(1);
  if (g !== pdf.gen) return false;
  const v1 = first.getViewport({ scale: 1 });
  const fit = (w, vp) => Math.min(w / vp.width, H / vp.height);
  // (two side by side when each is still ≥ 75% of print size — or as big as one alone: a page
  // limited by the height, an 11" iPad or a mini in landscape)
  const one = fit(W, v1), two = fit(Math.floor(W / 2), v1);
  pdf.spread = W > H && pdf.pages > 1 && (two >= 0.75 * PRINT || two >= 0.97 * one);
  if (pdf.spread && pdf.page % 2 === 0) pdf.page--;
  const list = pdf.spread ? [pdf.page, pdf.page + 1].filter((p) => p <= pdf.pages) : [pdf.page];
  const each = pdf.spread ? Math.floor(W / 2) : W;
  const pages = await Promise.all(list.map((p) => (p === 1 ? first : doc.getPage(p))));
  if (g !== pdf.gen) return false;
  if (pdfTask) {
    const t = pdfTask;
    pdfTask = null;
    t.cancel();
    await t.promise.catch(() => {});
    if (g !== pdf.gen) return false;
  }
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  let x = 0;
  const boxes = pages.map((pg, i) => {
    const vp = pg.getViewport({ scale: 1 }), s = fit(each, vp);
    const b = { pg, p: list[i], s, x, w: Math.floor(vp.width * s), h: Math.floor(vp.height * s) };
    x += b.w;
    return b;
  });
  const cw = x, ch = Math.max(...boxes.map((b) => b.h));
  pdfMount();
  const canvas = pdf.canvas;
  canvas.width = Math.round(cw * dpr);
  canvas.height = Math.round(ch * dpr);
  canvas.style.width = cw + "px";
  canvas.style.height = ch + "px";
  pdf.sheet.style.width = cw + "px";
  pdf.sheet.style.height = ch + "px";
  pdfDetailDrop(); // (another page or size: the sharp copy goes)
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas context"); // (iOS: the page's canvas memory is used up)
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // (the last odd page of a spread in its half)
  const VW = pdf.wrap.clientWidth;
  pdf.fit = { bw: cw, bh: ch, x0: pdf.spread && list.length === 1 ? Math.round(VW / 4 - cw / 2) : Math.round((VW - cw) / 2), boxes, list };
  pdfPlace();
  pdfPager();
  // (one page after the other, each in its place: pdf.js fills the whole canvas with its
  // background before drawing, so it gets a transparent one and the canvas was made white)
  for (const b of boxes) {
    if (g !== pdf.gen) return false;
    const vp = b.pg.getViewport({ scale: b.s * dpr });
    const task = (pdfTask = b.pg.render({ canvasContext: ctx, viewport: vp, transform: [1, 0, 0, 1, Math.round(b.x * dpr), 0], background: "rgba(0,0,0,0)" }));
    try { await task.promise; } finally { if (pdfTask === task) pdfTask = null; }
  }
  S.t.pdf = ms(t0);
  pdf.shown = true;
  pdf.drawn = pdf.page;
  pdf.back = false;
  if (pdf.save) { pdf.save = false; S.st.pdfPage = pdf.page; saveSoon(); }
  pdfSettle(0);
  return true;
}

// The view's elements: #pdfwrap (the view: takes the gestures) ⊃ the sheet (moved and scaled) ⊃ the
// base canvas (#pdfview) and the sharp one; the focus borders over it (not scaled: 3 px at any zoom).
function pdfMount() {
  if (!pdf.wrap) {
    pdf.wrap = Object.assign(document.createElement("div"), { id: "pdfwrap" });
    pdf.sheet = Object.assign(document.createElement("div"), { className: "pdfsheet" });
    pdf.canvas = Object.assign(document.createElement("canvas"), { id: "pdfview" });
    pdf.sheet.appendChild(pdf.canvas);
    pdf.wrap.appendChild(pdf.sheet);
    pdfGestures(pdf.wrap);
  }
  if (!pdf.wrap.isConnected) stage.insertBefore(pdf.wrap, pdfBar);
}

// ---------------------------------------------------------------------------
// The view: zoom z (1 = the fitted page(s)), the sheet's top left at (tx, ty) in the view (CSS px).

const pdfView = () => ({ W: pdf.wrap?.clientWidth || 0, H: pdf.wrap?.clientHeight || 0 });
// The view's middle as a point of the sheet (fractions).
function pdfCenter() {
  const { W, H } = pdfView(), f = pdf.fit;
  return { x: (W / 2 - pdf.tx) / (f.bw * pdf.z), y: (H / 2 - pdf.ty) / (f.bh * pdf.z) };
}
// Keep the sheet on screen: centred while narrower than the view (the fitted x at zoom 1), top
// aligned while shorter, else within its edges.
function pdfClamp() {
  const f = pdf.fit;
  if (!f) return;
  pdf.z = Math.max(1, Math.min(ZMAX, pdf.z));
  const { W, H } = pdfView(), w = f.bw * pdf.z, h = f.bh * pdf.z;
  if (w <= W + 0.5) pdf.tx = pdf.z <= 1.001 ? f.x0 : Math.round((W - w) / 2);
  else pdf.tx = Math.min(0, Math.max(W - w, pdf.tx));
  if (h <= H + 0.5) pdf.ty = 0;
  else pdf.ty = Math.min(0, Math.max(H - h, pdf.ty));
}
// After a drawing: where the view goes (pdf.want).
function pdfPlace() {
  const want = pdf.want;
  pdf.want = null;
  const f = pdf.fit, { W, H } = pdfView();
  const here = pdfFocusHere();
  if (want === "focus") pdfZoomTo(pdfFocusView(here), false);
  else if (want === "keep" && pdf.center) {
    pdf.tx = W / 2 - pdf.center.x * f.bw * pdf.z;
    pdf.ty = H / 2 - pdf.center.y * f.bh * pdf.z;
    pdfApply();
  } else if (want === "turn") { pdf.ty = 0; pdfApply(); } // (the same zoom and x: the new page from its top)
  else { pdf.z = 1; pdfApply(); }
  pdf.center = null;
}
function pdfApply() {
  pdfClamp();
  if (!pdf.sheet) return;
  pdf.sheet.style.transform = `translate(${pdf.tx}px, ${pdf.ty}px) scale(${pdf.z})`;
  pdfBorders();
}
// The focus rects on the pages shown, in sheet px at zoom 1.
function pdfFocusHere() {
  const f = pdf.fit;
  if (!pdf.focus || !f) return [];
  const out = [];
  for (const r of pdf.focus.rects) {
    const b = f.boxes.find((x) => x.p === r.page);
    if (b) out.push({ x0: b.x + r.x0 * b.w, y0: r.y0 * b.h, x1: b.x + r.x1 * b.w, y1: r.y1 * b.h });
  }
  return out;
}
// The view that shows these rects whole, as large as fits with a margin: { z, tx, ty }.
function pdfFocusView(rs) {
  const { W, H } = pdfView();
  if (!rs.length) return pdfFitView();
  const x0 = Math.min(...rs.map((r) => r.x0)), x1 = Math.max(...rs.map((r) => r.x1));
  const y0 = Math.min(...rs.map((r) => r.y0)), y1 = Math.max(...rs.map((r) => r.y1));
  const m = 16; // (px: the border's room)
  const z = Math.max(1, Math.min(FOCUS_ZMAX, (W - 2 * m) / (x1 - x0), (H - 2 * m) / (y1 - y0)));
  return { z, tx: W / 2 - ((x0 + x1) / 2) * z, ty: H / 2 - ((y0 + y1) / 2) * z };
}
// The fitted view (zoom 1).
const pdfFitView = () => ({ z: 1, tx: pdf.fit?.x0 ?? 0, ty: 0 });
// Go to a view, animated (~200 ms) unless reduced motion; the sharp copy once there.
function pdfZoomTo(v, animate = true) {
  cancelAnimationFrame(pdf.anim);
  if (!animate || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    Object.assign(pdf, { z: v.z, tx: v.tx, ty: v.ty });
    pdfApply();
    pdfSettle();
    return;
  }
  const a = { z: pdf.z, tx: pdf.tx, ty: pdf.ty }, t0 = performance.now(), T = 200;
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / T), e = 1 - (1 - k) ** 3;
    // (the zoom in log space: the motion looks even)
    pdf.z = a.z * (v.z / a.z) ** e;
    pdf.tx = a.tx + (v.tx - a.tx) * e;
    pdf.ty = a.ty + (v.ty - a.ty) * e;
    pdfApply();
    if (k < 1) pdf.anim = requestAnimationFrame(step);
    else pdfSettle();
  };
  pdf.anim = requestAnimationFrame(step);
}
// Zoom by k about a point of the view (client px).
function pdfZoomAt(k, cx, cy, animate = false) {
  if (!pdf.fit) return;
  const r = pdf.wrap.getBoundingClientRect(), px = cx - r.left, py = cy - r.top;
  const z = Math.max(1, Math.min(ZMAX, pdf.z * k));
  const v = { z, tx: px - ((px - pdf.tx) / pdf.z) * z, ty: py - ((py - pdf.ty) / pdf.z) * z };
  if (animate) pdfZoomTo(v);
  else { Object.assign(pdf, v); pdfApply(); pdfSettle(); }
}
const pdfZoomStep = (dir) => {
  if (!pdf.wrap) return;
  const r = pdf.wrap.getBoundingClientRect();
  pdfZoomAt(dir > 0 ? ZSTEP : 1 / ZSTEP, r.left + r.width / 2, r.top + r.height / 2, true);
};
function pdfToFocus() {
  if (!pdf.focus || !pdf.doc) return;
  const p = pdf.focus.page;
  const shown = pdf.fit?.list || [];
  if (shown.includes(p)) pdfZoomTo(pdfFocusView(pdfFocusHere()));
  else {
    pdf.page = p;
    pdf.save = true;
    pdf.back = false;
    pdf.want = "focus";
    pdfPager();
    pdfRender().then((r) => { if (r === "error") pdfFailed(true); });
  }
}

// The red borders: one a focus rect on the pages shown, just outside its bars.
function pdfBorders() {
  const rs = pdfFocusHere();
  while (pdf.borders.length > rs.length) pdf.borders.pop().remove();
  while (pdf.borders.length < rs.length) {
    const b = Object.assign(document.createElement("div"), { className: "pdffocus" });
    pdf.wrap.appendChild(b);
    pdf.borders.push(b);
  }
  const B = 3, G = 2; // (its width; a gap so the line doesn't touch the bars)
  rs.forEach((r, i) => {
    const s = pdf.borders[i].style;
    s.left = pdf.tx + r.x0 * pdf.z - B - G + "px";
    s.top = pdf.ty + r.y0 * pdf.z - B - G + "px";
    s.width = (r.x1 - r.x0) * pdf.z + 2 * (B + G) + "px";
    s.height = (r.y1 - r.y0) * pdf.z + 2 * (B + G) + "px";
  });
}

// Drawn again sharp, for the part of the sheet on screen, once the view has settled.
function pdfSettle(ms = SETTLE) {
  clearTimeout(pdf.settle);
  pdf.settle = setTimeout(() => { pdfDetail().catch((err) => { if (err?.name !== "RenderingCancelledException") console.warn("pdf detail", err); }); }, ms);
}
function pdfDetailDrop() {
  pdf.dgen++;
  pdf.dtask?.cancel();
  pdf.dtask = null;
  pdf.dz = 0;
  if (pdf.detail) { pdf.detail.width = pdf.detail.height = 0; pdf.detail.remove(); pdf.detail = null; }
}
async function pdfDetail() {
  const f = pdf.fit;
  if (!pdf.on || !f || pdf.busy || pdfPtrs.size) return;
  const g = ++pdf.dgen;
  pdf.dtask?.cancel();
  pdf.dtask = null;
  const z = pdf.z;
  if (z < 1.1) { // (the base canvas is sharp enough)
    if (pdf.detail) { pdf.detail.width = pdf.detail.height = 0; pdf.detail.remove(); pdf.detail = null; pdf.dz = 0; }
    return;
  }
  const { W, H } = pdfView();
  const x0 = Math.max(0, -pdf.tx / z), y0 = Math.max(0, -pdf.ty / z);
  const x1 = Math.min(f.bw, (W - pdf.tx) / z), y1 = Math.min(f.bh, (H - pdf.ty) / z);
  if (x1 - x0 < 2 || y1 - y0 < 2) return;
  let k = z * Math.min(window.devicePixelRatio || 1, 2);
  const area = (x1 - x0) * (y1 - y0) * k * k;
  if (area > DETAIL_PX) k *= Math.sqrt(DETAIL_PX / area);
  const c = document.createElement("canvas");
  c.className = "pdfdetail";
  c.width = Math.max(1, Math.round((x1 - x0) * k));
  c.height = Math.max(1, Math.round((y1 - y0) * k));
  Object.assign(c.style, { left: x0 + "px", top: y0 + "px", width: x1 - x0 + "px", height: y1 - y0 + "px" });
  const ctx = c.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  const t0 = performance.now();
  for (const b of f.boxes) {
    if (b.x + b.w <= x0 || b.x >= x1) continue;
    const vp = b.pg.getViewport({ scale: b.s * k });
    const task = (pdf.dtask = b.pg.render({ canvasContext: ctx, viewport: vp, transform: [1, 0, 0, 1, Math.round((b.x - x0) * k), Math.round(-y0 * k)], background: "rgba(0,0,0,0)" }));
    try { await task.promise; } catch (err) { c.width = c.height = 0; throw err; } finally { if (pdf.dtask === task) pdf.dtask = null; }
    if (g !== pdf.dgen || pdf.fit !== f) { c.width = c.height = 0; return; }
  }
  const old = pdf.detail;
  pdf.detail = c;
  pdf.dz = z;
  pdf.dbox = { x0, y0, x1, y1, k };
  pdf.sheet.appendChild(c);
  if (old) { old.width = old.height = 0; old.remove(); }
  S.t.pdfDetail = ms(t0);
}

// Gestures on the PDF: a finger or the mouse pans, two fingers pinch (about their middle), a double
// tap toggles fitted ⇄ zoomed (×2.5 at the tap); ctrl / ⌘ / alt + wheel (a trackpad's pinch) zooms
// at the pointer, the wheel pans; Safari's trackpad pinch (gesture events) zooms. Nothing sounds
// or picks a stretch here.
const pdfPtrs = new Map();
let pdfG = null, pdfTap = null;
function pdfGestures(el) {
  const anchor = () => {
    const ps = [...pdfPtrs.values()];
    if (!ps.length) { pdfG = null; return; }
    const mx = ps.reduce((a, p) => a + p.x, 0) / ps.length, my = ps.reduce((a, p) => a + p.y, 0) / ps.length;
    const d = ps.length > 1 ? Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) : 0;
    pdfG = { mx, my, d, z: pdf.z, tx: pdf.tx, ty: pdf.ty, moved: pdfG?.moved || false, n: ps.length };
  };
  el.addEventListener("pointerdown", (e) => {
    if (!pdf.on || !pdf.fit || (e.pointerType === "mouse" && e.button !== 0)) return;
    cancelAnimationFrame(pdf.anim);
    clearTimeout(pdf.settle);
    try { el.setPointerCapture(e.pointerId); } catch {}
    if (!pdfPtrs.size) pdfG = null;
    pdfPtrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: e.timeStamp });
    anchor();
    if (pdfPtrs.size > 1) pdfG.moved = true; // (a pinch is never a tap)
  });
  el.addEventListener("pointermove", (e) => {
    const p = pdfPtrs.get(e.pointerId);
    if (!p || !pdfG) return;
    p.x = e.clientX; p.y = e.clientY;
    if (Math.hypot(p.x - p.x0, p.y - p.y0) > 10) pdfG.moved = true;
    const ps = [...pdfPtrs.values()];
    const mx = ps.reduce((a, q) => a + q.x, 0) / ps.length, my = ps.reduce((a, q) => a + q.y, 0) / ps.length;
    const r = el.getBoundingClientRect();
    let z = pdfG.z;
    if (ps.length > 1 && pdfG.d > 0) z = Math.max(1, Math.min(ZMAX, pdfG.z * (Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) / pdfG.d)));
    // (the sheet's point under the gesture's start stays under its middle now)
    const sx = (pdfG.mx - r.left - pdfG.tx) / pdfG.z, sy = (pdfG.my - r.top - pdfG.ty) / pdfG.z;
    pdf.z = z;
    pdf.tx = mx - r.left - sx * z;
    pdf.ty = my - r.top - sy * z;
    pdfApply();
  });
  const up = (e) => {
    const p = pdfPtrs.get(e.pointerId);
    if (!p) return;
    pdfPtrs.delete(e.pointerId);
    const tap = e.type === "pointerup" && pdfG && !pdfG.moved && pdfG.n === 1 && e.timeStamp - p.t < 350;
    anchor();
    if (!pdfPtrs.size) pdfSettle();
    if (!tap) { pdfTap = null; return; }
    const last = pdfTap;
    pdfTap = { t: e.timeStamp, x: e.clientX, y: e.clientY };
    if (last && e.timeStamp - last.t < 350 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 30) {
      pdfTap = null;
      if (pdf.z > 1.02) pdfZoomTo(pdfFitView());
      else pdfZoomAt(ZTAP, e.clientX, e.clientY, true);
    }
  };
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  el.addEventListener("wheel", (e) => {
    if (!pdf.on || !pdf.fit) return;
    e.preventDefault();
    cancelAnimationFrame(pdf.anim);
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY, dx = e.deltaMode === 1 ? e.deltaX * 16 : e.deltaX;
    if (e.ctrlKey || e.metaKey || e.altKey) pdfZoomAt(Math.exp(-dy * 0.0025 * (e.ctrlKey && !e.metaKey && Math.abs(dy) < 50 ? 4 : 1)), e.clientX, e.clientY);
    else { pdf.tx -= dx; pdf.ty -= dy; pdfApply(); pdfSettle(); }
  }, { passive: false });
  // (Safari on a Mac: a trackpad pinch; on an iPad the fingers are pointers — ignored here)
  let gz = 1;
  el.addEventListener("gesturestart", (e) => { e.preventDefault(); gz = pdf.z; });
  el.addEventListener("gesturechange", (e) => {
    e.preventDefault();
    if (pdfPtrs.size || !pdf.fit) return;
    pdfZoomAt((gz * e.scale) / pdf.z, e.clientX, e.clientY);
  });
  el.addEventListener("gestureend", (e) => e.preventDefault());
}
pdfOutBtn.addEventListener("click", () => pdfZoomStep(-1));
pdfInBtn.addEventListener("click", () => pdfZoomStep(1));
pdfFocusBtn.addEventListener("click", () => pdfToFocus());
pdfAgainBtn.addEventListener("click", () => reprocess());
// (a tapped control lets go of the focus: a pedal's Space / Enter turns the page, not presses it again)
pdfBar.addEventListener("click", (e) => { if (e.detail) e.target.closest?.("button")?.blur(); });
// (+ − 0: zoom in, out, fitted — the PDF view only)
window.addEventListener("keydown", (e) => {
  if (!pdf.on || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
  if (window.resonatePlay?.turnKeys?.() === false) return; // (the one-page shell: the Score isn't shown, or a sheet is open)
  const t = e.target instanceof Element ? e.target : null;
  if (t && (t.closest("select, input, textarea") || t.isContentEditable)) return;
  if (e.key === "+" || e.key === "=") pdfZoomStep(1);
  else if (e.key === "-" || e.key === "_") pdfZoomStep(-1);
  else if (e.key === "0") pdfZoomTo(pdfFitView());
  else return;
  e.preventDefault();
});

// ⟳: read the PDF again (fixes to the reading reach a song converted before them) — for a PDF only,
// Convert: read it the first time (nothing to lose: no question). The one-page shell does it in
// place (its queue); here PDF → Song does, from the song's stored PDF.
function reprocess() {
  const id = S.song;
  if (!id || !pdf.has) return;
  if (!S.pdfOnly && !confirm("Reprocess the PDF? The song's notes are read again.")) return;
  const own = window.resonatePlay?.reprocess;
  if (typeof own === "function") { own(id); return; }
  location.href = "pdf-import.html?reprocess=" + encodeURIComponent(id);
}
// ⟳'s words: Reprocess, or Convert for a PDF only.
function againButton() {
  const text = S.pdfOnly ? "Convert" : "Reprocess", label = S.pdfOnly ? "Convert the PDF" : "Reprocess the PDF";
  const t = [...pdfAgainBtn.childNodes].findLast((n) => n.nodeType === Node.TEXT_NODE);
  if (t) t.nodeValue = text; else pdfAgainBtn.append(text);
  pdfAgainBtn.setAttribute("aria-label", label);
  pdfAgainBtn.title = label;
}

// ---------------------------------------------------------------------------
// Where the bars are on the PDF (pdfmap.js): the song's layout as Audiveris wrote it (its stored
// MusicXML — the clean-ups Play reads may have dropped a boxed fill's bars), the song's bars
// matched to it by number, and each exported page's PDF page — the song's record of them (PDF →
// Song), else the same page when the PDF has as many pages as the book had sheets, else the PDF's
// pages with staves in order (found once, kept with the song's Play record: pdfMusic).
let pmap = null; // { id, layout, idx, pages, how } — the song's
async function songMap(doc) {
  const id = S.song;
  if (!id || !S.P) return null;
  if (pmap?.id === id && (pmap.pages || !pmap.layout)) return pmap.layout ? pmap : null;
  let layout = pmap?.id === id ? pmap.layout : undefined;
  if (layout === undefined) {
    let song = null;
    try { song = id in SAMPLES ? null : await lib.getSong(id); } catch {}
    layout = song?.xml ? readLayout(song.xml) : null;
    if (S.song !== id) return null;
    // (the sung view: its bars are the written ones played again — matched as written, then each
    // played bar to its written one)
    const wdoc = S.unf ? new DOMParser().parseFromString(S.written, "application/xml") : S.P.doc;
    const first = [...wdoc.documentElement.children].find((c) => c.nodeName === "part");
    const numbers = first ? [...first.children].filter((c) => c.nodeName === "measure").map((m) => m.getAttribute("number") || "") : [];
    let idx = layout ? matchMeasures(layout, numbers) : [];
    if (S.unf && layout) idx = S.unf.origin.map((i) => idx[i] ?? -1);
    pmap = { id, layout, idx, pages: null, how: null };
  }
  if (!layout || !doc) return null;
  const m = pmap;
  let rec = null;
  if (typeof lib.getPages === "function") { try { rec = await lib.getPages(id); } catch {} }
  const n = doc.numPages, last = Math.max(...layout.sheets);
  let music = null, how;
  if (Array.isArray(rec) && rec.length) how = "record";
  else if (n === last) how = "same";
  else {
    how = "staves";
    const kept = S.st.pdfMusic;
    if (kept && kept.n === n && Array.isArray(kept.music) && kept.music.length >= last) music = kept.music;
    else {
      const { findStaves } = await import("./omr/pdfprep.js?v=231");
      const t0 = performance.now();
      music = await musicPages(doc, findStaves, { need: last });
      S.t.pdfMusic = ms(t0);
      if (S.song === id) { S.st.pdfMusic = { n, music }; saveSoon(); }
    }
  }
  if (S.song !== id || pmap !== m) return null;
  m.pages = sheetPages(layout, { pages: how === "record" ? rec : null, numPages: n, music });
  m.how = how;
  return m;
}

// The bars in focus: the stretch picked, else the bars on the score's page(s) shown (else the
// place). → written bar indices, in order.
function focusBars() {
  if (S.sel && S.P) {
    const T = songTime(), a = barAt(T, S.sel.q0), b = barAt(T, Math.max(S.sel.q0, S.sel.end - 1e-4));
    return Array.from({ length: b - a + 1 }, (_, i) => a + i);
  }
  const seen = new Set();
  for (const g of stage.querySelectorAll(".page g.measure")) {
    const m = /^m(\d+)$/.exec(g.id);
    if (m) seen.add(Number(m[1]));
  }
  return seen.size ? [...seen].sort((a, b) => a - b) : [S.at];
}
// → { page (the PDF page with most of them), rects } or null (no map).
async function pdfFocus(doc) {
  const m = await songMap(doc);
  if (!m) return null;
  const idx = focusBars().map((mi) => m.idx[mi]).filter((j) => j >= 0);
  const rects = focusRects(m.layout, idx, m.pages, 1.5); // (1½ interlines over and under: ledger notes, stems)
  if (!rects.length) return null;
  const count = new Map();
  for (const j of idx) { const p = m.pages[m.layout.measures[j].page]; if (p) count.set(p, (count.get(p) || 0) + 1); }
  const page = [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? rects[0].page;
  return { page, rects };
}

// The song's PDF document for a moment (the open one, else loaded and freed after fn).
async function withPdf(fn) {
  if (pdf.doc && pdf.on) return fn(pdf.doc);
  const task = await pdfLoad(S.song);
  try { return await fn(await task.promise); } finally { pdfFree(task); }
}

// For an assistant (resonatePlay.focus): what's in focus — the song, the view, the bars (their
// ids, as the page names them, and their numbers in the MusicXML), the stretch picked, and where
// they are on the PDF.
async function focusInfo() {
  if (!S.song || !S.P) return null;
  const bars = focusBars();
  const first = [...S.P.doc.documentElement.children].find((c) => c.nodeName === "part");
  const ms_ = first ? [...first.children].filter((c) => c.nodeName === "measure") : [];
  let where = null;
  if (pdf.has) {
    try { where = pdf.on && pdf.doc ? await pdfFocus(pdf.doc) : await withPdf((doc) => pdfFocus(doc)); } catch (err) { console.warn("pdf map", err); }
  }
  return {
    song: S.song, title: S.title, view: S.view,
    measures: bars.map((mi) => "m" + mi), numbers: bars.map((mi) => ms_[mi]?.getAttribute("number") ?? null),
    selection: S.sel ? { from: "m" + bars[0], to: "m" + bars[bars.length - 1], q0: S.sel.q0, q1: S.sel.end, ...selPlace(),
      ...(S.sel.note ? { ids: S.sel.note.ids.slice() } : {}) } : null,
    pdf: where ? { page: where.page, rects: where.rects.map((r) => ({ ...r })) } : null,
  };
}
// The selection's kind and where it starts and stops (bar numbers as in the MusicXML, beats in
// quarters from the bar's start, 1 = the downbeat; end: not included); a chord picked: its staff and
// part too, as the focus' span names them (two chords on two staves at one moment, as long, are two
// highlights — get_score_view's still_highlighted tells them apart).
function selPlace() {
  if (!S.sel || !S.P) return {};
  const T = songTime();
  const out = { kind: S.sel.note ? "note" : "stretch", start: placeOf(T, S.sel.q0, numberOf), end: placeOf(T, S.sel.end, numberOf, true) };
  if (S.sel.note) {
    const n = S.sel.note;
    if (n.who?.view !== S.view) {
      const info = spanInfo(S.P.doc, T, S.P.facts, { span: selSpan(), keep: viewKeep(), number: numberOf });
      n.who = { view: S.view, staff: info.staff ?? null, part: info.first[0]?.part ?? null };
    }
    out.staff = n.who.staff; out.part = n.who.part;
  }
  return out;
}

// The focus on the PDF as a picture (PNG): each PDF page's part holding it — its rects with a
// margin — drawn at most maxW px wide (and not past 300 dpi), stacked, with the red borders. Only
// the first PIC_PAGES PDF pages of a long stretch, and the stack scaled down to PIC_PX pixels and
// PIC_H tall at most (iOS refuses a canvas over 16.7 M px, and every canvas counts against the
// page's canvas memory): `info` (optional) gets { pages: drawn, all: the stretch's PDF pages }.
const PIC_PAGES = 2, PIC_PX = 8e6, PIC_H = 6000;
async function pdfCrop({ maxW = 1200, info = null, focus = null } = {}) {
  if (!S.song || !pdf.has) return null;
  const f = focus || (await focusInfo());
  if (!f?.pdf) return null;
  return withPdf(async (doc) => {
    const byPage = new Map();
    for (const r of f.pdf.rects) { if (!byPage.has(r.page)) byPage.set(r.page, []); byPage.get(r.page).push(r); }
    const all = [...byPage.keys()], use = all.slice(0, PIC_PAGES);
    if (info) { info.pages = use; info.all = all; }
    // each part's box and its size at the scale wanted, before any canvas is made
    const m = 0.025, plan = [];
    for (const p of use) {
      const rs = byPage.get(p), pg = await doc.getPage(p), v1 = pg.getViewport({ scale: 1 });
      const u = { x0: Math.max(0, Math.min(...rs.map((r) => r.x0)) - m), y0: Math.max(0, Math.min(...rs.map((r) => r.y0)) - m),
        x1: Math.min(1, Math.max(...rs.map((r) => r.x1)) + m), y1: Math.min(1, Math.max(...rs.map((r) => r.y1)) + m) };
      const s = Math.min(300 / 72, maxW / ((u.x1 - u.x0) * v1.width));
      plan.push({ pg, rs, u, s, w: (u.x1 - u.x0) * v1.width * s, h: (u.y1 - u.y0) * v1.height * s });
    }
    const gap = 12;
    const W0 = Math.max(...plan.map((q) => q.w)), H0 = plan.reduce((a, q) => a + q.h, 0) + gap * (plan.length - 1);
    const k = Math.min(1, PIC_H / H0, Math.sqrt(PIC_PX / (W0 * H0)));
    if (info) info.scale = +k.toFixed(3);
    const parts = [];
    let out = null;
    try {
      for (const q of plan) {
        const vp = q.pg.getViewport({ scale: q.s * k });
        const c = document.createElement("canvas");
        parts.push(c);
        c.width = Math.max(1, Math.round((q.u.x1 - q.u.x0) * vp.width));
        c.height = Math.max(1, Math.round((q.u.y1 - q.u.y0) * vp.height));
        const ctx = c.getContext("2d");
        if (!ctx) throw new Error("no canvas for the PDF picture");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, c.width, c.height);
        await q.pg.render({ canvasContext: ctx, viewport: vp, transform: [1, 0, 0, 1, -Math.round(q.u.x0 * vp.width), -Math.round(q.u.y0 * vp.height)], background: "rgba(0,0,0,0)" }).promise;
        ctx.strokeStyle = "#e0302a";
        ctx.lineWidth = 3;
        for (const r of q.rs) {
          const x = (r.x0 - q.u.x0) * vp.width - 4, y = (r.y0 - q.u.y0) * vp.height - 4, w = (r.x1 - r.x0) * vp.width + 8, h = (r.y1 - r.y0) * vp.height + 8;
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(x, y, w, h, 6); else ctx.rect(x, y, w, h);
          ctx.stroke();
        }
      }
      const W = Math.max(...parts.map((c) => c.width)), H = parts.reduce((a, c) => a + c.height, 0) + gap * (parts.length - 1);
      out = document.createElement("canvas");
      out.width = W; out.height = H;
      const ctx = out.getContext("2d");
      if (!ctx) throw new Error("no canvas for the PDF picture");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, W, H);
      let y = 0;
      for (const c of parts) { ctx.drawImage(c, 0, y); y += c.height + gap; c.width = c.height = 0; }
      return await new Promise((res) => out.toBlob(res, "image/png"));
    } finally {
      for (const c of parts) c.width = c.height = 0;
      if (out) out.width = out.height = 0;
    }
  });
}

// ---------------------------------------------------------------------------
// Rotation / resize: the same bar stays on screen.

let resizeTimer = 0;
new ResizeObserver(() => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(sized, 150);
}).observe(stage);
function sized(keep = false) {
  // (the PDF drawn again only for a stage of another size: opening it hides the keyboard, and the
  // stage's growth reached here after the opening had already drawn for it — a second drawing
  // blanked the page and drew it again)
  if (pdf.on && !pdf.busy) { // (busy: the opening draws for the stage it finds — its map can take a moment)
    const { W, H } = stageSize();
    if (W !== pdf.W || H !== pdf.H) pdfRender().then((r) => { if (r === "error") pdfFailed(true); });
  }
  if (!S.P || !tk || S.failed) return;
  const L = measure();
  if (!L) return;
  if (S.waiting) { loadView(S.gen); return; } // (the stage had no size when it loaded)
  // (the sheet under the PDF isn't laid out for the stage the PDF has — the keyboard's height in:
  // back on the sheet it's the size it was, or laid out then)
  if (S.loaded !== S.v || pdf.on) return;
  if (Math.abs(L.W - S.W) < 2 && Math.abs(L.H - S.H) < 2) return;
  if (keep && S.ready) holdLayout(L); // (the shell's keyboard came or went: what's shown stays)
  relayout();
}

// ---------------------------------------------------------------------------
// The screen stays on while a song is shown (a PDF only's pages too).

// Something to read on screen: the notes laid out — or, a PDF only, a page of its PDF drawn.
function shownNow() {
  return S.ready || (S.pdfOnly && pdf.on && pdf.shown);
}
let wake = null, wakeRequests = 0, wakeAsking = false;
async function holdWake() {
  if (!shownNow() || document.visibilityState !== "visible" || !navigator.wakeLock) return;
  if (wakeAsking || (wake && !wake.released)) return;
  wakeAsking = true;
  try {
    wakeRequests++;
    const w = await navigator.wakeLock.request("screen"); // (asked before the first await: a gesture's activation counts)
    wake = w;
    w?.addEventListener?.("release", () => { if (wake === w) wake = null; });
  } catch { wake = null; } finally { wakeAsking = false; }
}
// WebKit (Safari) grants the lock only in a user gesture, or after one grant in this document:
// opening the page, a reload and the re-request when the page shows again have none, and page
// turns don't ask — so every trusted tap or key asks until it's held.
for (const t of ["pointerup", "click", "keydown"]) document.addEventListener(t, (e) => { if (e.isTrusted) holdWake(); }, true);
function dropWake() {
  const w = wake;
  wake = null;
  try { w?.release?.()?.catch?.(() => {}); } catch {}
}
// Backgrounded (another app, the tab switched, the screen locked): Play goes to sleep — ▶ stops,
// held notes are cut, the keep-awake source stops, the context is suspended (iOS keeps a page's
// running context — and its audio route — up behind other apps) and the session goes "auto".
// Back: nothing is touched — the session isn't raised to "playback" and the context not resumed
// without a gesture (that would stop music the user started in another app while away). The first
// press sets "playback" and resumes (getCtx: it sounds once the context runs, a few ms later); the
// first tap anywhere resumes it with the session left alone (unlockPlay, re-armed here), so presses
// after it strike in their pointerdowns as before.
// (what sounds is cut at once, not damped: the context stops right after, and a damping half done
// would finish when it starts again — a tail of the old notes on the return)
const SLEEP_TC = 0.002;
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") { lastTick = performance.now(); dropWake(); holdWake(); }
  else { clearPeek(true, SLEEP_TC); stopPlay(false, SLEEP_TC); stopAwake(); sleepCtx(); commitLabels(); saveState(); }
});
// (the session "auto" while asleep, as when the page is left: iOS keeps the audio route up for a
// "playback" page)
function sleepCtx() {
  for (const t of UNLOCK) document.addEventListener(t, unlockPlay, true); // (back: the first tap starts it)
  try { if (navigator.audioSession?.type === "playback") setSession("auto"); } catch {}
  cutGate();
  if (ac?.state === "running") ac.suspend().catch(() => {}); // (one never started stays as it is)
}
// Leaving the page: give the tab's audio session back (iOS keeps a page's type for the whole
// tab: a "playback" left behind kept the Tuner's microphone from starting) and the PDF's canvas.
window.addEventListener("pagehide", () => {
  clearPeek(true);
  stopPlay();
  stopAwake();
  if (pdf.on) pdfOff();
  commitLabels();
  saveState();
  dropWake();
  if (ac) ac.close().catch(() => {});
  ac = null;
  voices = new Map();
  setSession("auto");
});
window.addEventListener("pageshow", (e) => {
  if (!e.persisted) return;
  holdWake();
  lastTick = performance.now();
  for (const t of UNLOCK) document.addEventListener(t, unlockPlay, true); // (the next tap starts the audio again)
  if (!ac && (S.ready || S.pdfOnly)) idle(() => { if (!ac) warmAudio(); });
  // (a PDF only: its PDF closed at pagehide is all it shows — opened again)
  if (S.pdfOnly && pdf.has && !pdf.on && !S.failed) pdfOn().then(() => holdWake());
  freshen(); // (Back from PDF → Song's ⟳ Reprocess / Convert: the song read again)
});

// The song's MusicXML replaced since it was opened here — its PDF read again (⟳ Reprocess, in this
// tab before a Back from the back/forward cache, or another), or the sync bringing another device's
// — opens it again (its notes, and where its bars are on the PDF; the place kept): once ▶ has
// stopped, never under it. The library's index says the rev (no XML read).
let freshening = false;
async function freshen() {
  const id = S.song;
  if (!id || SAMPLES[id] || freshening) return;
  freshening = true;
  try {
    for (let i = 0; i < 1200 && S.song === id && (PB.state !== "idle" || PB.starting); i++) await new Promise((r) => setTimeout(r, 500));
    const rev = await songRev(id).catch(() => undefined);
    if (S.song === id && rev !== undefined && rev !== S.rev && (S.ready || S.failed || S.pdfOnly)) { saveState(); await open(id); }
  } finally { freshening = false; }
}

// The open song's corrections changed (an assistant's, or shown / hidden here): opened again, the place
// kept — once ▶ has stopped.
let corrAgain = false;
window.addEventListener("resonate:corrections", async (e) => {
  const id = S.song;
  if (!id || !e.detail?.songs?.has?.(id) || corrAgain || ED) return;
  if (e.detail.bar != null && S.ready && !S.pdfOnly) return corrFlip(String(e.detail.bar)); // (Original / Corrected on the card: in place)
  corrAgain = true;
  try {
    for (let i = 0; i < 1200 && S.song === id && (PB.state !== "idle" || PB.starting); i++) await new Promise((r) => setTimeout(r, 500));
    if (S.song === id && (S.ready || S.failed)) { saveState(); await open(id); }
  } finally { corrAgain = false; }
});

// Original ⇄ Corrected on a bar's card (v190, the owner: "not reload everything, but shift the notes so I
// can see what the changes more precisely"): the song drawn again in place — the page, the view, the
// card kept — and that bar's notes slide from where they were to where they are now (keyed by staff
// and order in the bar), the ones that moved or came in tinted a moment.
let flipBusy = null;
async function corrFlip(n) {
  if (flipBusy) { flipBusy.again = n; return; }
  flipBusy = { again: null };
  try {
    const id = S.song;
    let song;
    try { song = await loadSong(id); } catch { song = null; }
    if (S.song !== id || typeof song?.xml !== "string") return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const before = new Map();
    if (!reduce) for (const [k, el] of barNotes(n)) before.set(k, el.getBoundingClientRect());
    const keep = systemStarts(); // (every line and page where it is now — read before anything changes)
    const gen = ++S.gen;
    clearPeek();
    stopPlay();
    fingReset(id);
    S.written = song.xml;
    S.unf = S.st.sung && !S.comp ? sungXml(song.xml) : null;
    S.wkey = writtenKey(song.xml);
    S.xml = keyed(S.unf ? S.unf.xml : song.xml, id);
    S.T = S.Tid = S.qs = S.sel = null;
    S.sing = undefined;
    try { S.P = prepare(S.xml); } catch (err) { console.warn("corr prepare", err); return open(id); }
    S.built = new Map();
    if (!(S.view in S.P.views)) S.view = "score" in S.P.views ? "score" : "both" in S.P.views ? "both" : Object.keys(S.P.views)[0];
    viewMenu();
    await loadView(gen, keep);
    if (gen !== S.gen || S.song !== id) return;
    if (!reduce) for (const [k, el] of barNotes(n)) {
      const a = before.get(k), b = el.getBoundingClientRect();
      const sc = el.getScreenCTM?.()?.a || 1;
      el.classList.add("cflip");
      setTimeout(() => el.classList.remove("cflip"), 1400);
      if (!a) { el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 380, easing: "ease-out" }); continue; }
      const dx = a.left - b.left, dy = a.top - b.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) { el.classList.remove("cflip"); continue; }
      el.animate([{ transform: `translate(${dx / sc}px, ${dy / sc}px)` }, { transform: "translate(0px, 0px)" }], { duration: 420, easing: "cubic-bezier(.2,.7,.2,1)" });
    }
  } finally {
    const again = flipBusy.again;
    flipBusy = null;
    if (again != null) corrFlip(again);
  }
}
// A bar's notes, rests included, keyed by the bar's place on the page (its n-th drawing), staff and order.
function barNotes(n) {
  const out = new Map(), seen = new Map();
  for (const { g, n: m } of corrBars()) {
    if (m !== n) continue;
    const occ = seen.get(m) || 0;
    seen.set(m, occ + 1);
    [...g.querySelectorAll(":scope > g.staff")].forEach((st, si) => {
      [...st.querySelectorAll("g.note, g.rest, g.mRest")].forEach((el, k) => out.set(`${occ}:${si}:${k}`, el));
    });
  }
  return out;
}

// The PDF under the notes (v191, the owner: "a bigger, zoomed in look that shows me the PDF overlaid with
// the rendering … swipe it visible or not visible using one of those sliders … a toggle to switch to
// the corrected one"): one bar of the printed page, the notes drawn for it on top — as converted or as
// corrected — and a slider wiping between them. The bar as written (no key change, no sung view),
// its staves those printed on that line of the PDF; each staff of the notes stretched onto its staff on
// the page (pdfmap's staff places), the bar's barlines onto the page's.
const CMP = { el: null, n: null, gen: 0, ver: "orig", cache: new Map(), split: 50 };
function cmpClose() {
  CMP.gen++;
  CMP.el?.remove();
  CMP.el = null;
  CMP.cache.clear();
  removeEventListener("keydown", cmpKey, true);
}
function cmpKey(e) { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cmpClose(); } }
async function cmpOpen(n, orig) {
  cmpClose();
  const gen = CMP.gen, id = S.song;
  CMP.n = n; CMP.ver = orig ? "orig" : "corr";
  const el = document.createElement("div");
  el.id = "corrcmp";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", `Bar ${n} against the PDF`);
  el.innerHTML = `<div class="cm-box"><div class="cm-head"><b></b><div class="cc-seg" role="group"><button type="button" data-v="orig">Original</button><button type="button" data-v="corr">Corrected</button></div><button type="button" class="cc-x" aria-label="Close">✕</button></div>
    <div class="cm-view"><canvas class="cm-pdf"></canvas><canvas class="cm-notes"></canvas><i class="cm-line"></i><span class="cm-msg">…</span></div>
    <div class="cm-foot"><span>Notes</span><input type="range" min="0" max="100" step="0.5" aria-label="Notes ⇄ PDF"><span>PDF</span></div></div>`;
  el.querySelector("b").textContent = `Bar ${n}`;
  (markList.parentElement || document.body).appendChild(el);
  CMP.el = el;
  addEventListener("keydown", cmpKey, true);
  el.addEventListener("pointerdown", (e) => { if (e.target === el) cmpClose(); });
  el.querySelector(".cc-x").onclick = () => cmpClose();
  const view = el.querySelector(".cm-view"), range = el.querySelector("input"), msg = el.querySelector(".cm-msg");
  const setSplit = (v) => {
    CMP.split = Math.max(0, Math.min(100, v));
    range.value = String(CMP.split);
    el.querySelector(".cm-notes").style.clipPath = `inset(0 ${(100 - CMP.split).toFixed(2)}% 0 0)`;
    el.querySelector(".cm-line").style.left = `${CMP.split}%`;
  };
  range.oninput = () => setSplit(Number(range.value));
  view.addEventListener("pointerdown", (e) => {
    const r = view.getBoundingClientRect(), at = (x) => setSplit(((x - r.left) / r.width) * 100);
    at(e.clientX);
    view.setPointerCapture?.(e.pointerId);
    const move = (ev) => at(ev.clientX), up = () => { view.removeEventListener("pointermove", move); view.removeEventListener("pointerup", up); view.removeEventListener("pointercancel", up); };
    view.addEventListener("pointermove", move); view.addEventListener("pointerup", up); view.addEventListener("pointercancel", up);
  });
  setSplit(CMP.split);
  const segBtns = [...el.querySelectorAll(".cc-seg button")];
  const paintSeg = () => segBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === CMP.ver)));
  paintSeg();
  let base;
  const show = async () => {
    paintSeg();
    const want = CMP.ver;
    try {
      const c = await cmpNotes(base, want);
      if (gen !== CMP.gen || want !== CMP.ver) return;
      const nc = el.querySelector(".cm-notes");
      nc.width = c.width; nc.height = c.height;
      nc.getContext("2d").drawImage(c, 0, 0);
      msg.hidden = true;
    } catch (err) {
      console.warn("compare", err);
      if (gen === CMP.gen) { msg.hidden = false; msg.textContent = "Couldn't draw the notes"; }
    }
  };
  segBtns.forEach((b) => { b.onclick = () => { if (CMP.ver !== b.dataset.v) { CMP.ver = b.dataset.v; show(); } }; });
  try {
    base = await cmpBase(id, n, view);
  } catch (err) { console.warn("compare", err); base = null; }
  if (gen !== CMP.gen) return;
  if (!base) { msg.textContent = "This bar isn't mapped on the PDF"; return; }
  const pc = el.querySelector(".cm-pdf");
  pc.width = base.pdf.width; pc.height = base.pdf.height;
  pc.getContext("2d").drawImage(base.pdf, 0, 0);
  base.pdf.width = base.pdf.height = 0;
  view.style.aspectRatio = `${pc.width} / ${pc.height}`;
  view.style.width = `${(pc.width / Math.min(3, devicePixelRatio || 1)).toFixed(1)}px`;
  if (base.hidden.length) el.querySelector("b").textContent = `Bar ${n} · ${base.hidden.map(partName).join(", ")} not printed on this line`;
  await show();
}
// The bar on the PDF, drawn for the panel's width: → { pdf (canvas), stored (the MusicXML as converted),
// j (the layout's bar), staves (the PDF's, in canvas px: { part, staff, t, b }), x0, x1 (its barlines,
// px), il (an interline, px), parts (printed there, in order), hidden (corrected parts not printed) }
async function cmpBase(id, n, view) {
  const song = await lib.getSong(id);
  const stored = typeof song?.xml === "string" ? song.xml : null;
  if (!stored) return null;
  return withPdf(async (doc) => {
    const m = await songMap(doc);
    if (!m?.layout) return null;
    const j = m.layout.measures.findIndex((x) => x.n === String(n));
    const meas = m.layout.measures[j], page = j >= 0 ? m.pages[meas.page] : null;
    if (!page) return null;
    const sz = m.layout.pages?.[meas.page] || { w: m.layout.sheetW, h: m.layout.sheetH };
    const ilx = 10 / sz.w, ily = 10 / sz.h;
    const st = meas.staves?.length ? meas.staves : [{ part: "", staff: 1, y0: meas.y0, y1: meas.y1 }];
    const u = { x0: Math.max(0, meas.x0 - 3 * ilx), x1: Math.min(1, meas.x1 + 3 * ilx), y0: Math.max(0, st[0].y0 - 5 * ily), y1: Math.min(1, st[st.length - 1].y1 + 6 * ily) };
    const pg = await doc.getPage(page), v1 = pg.getViewport({ scale: 1 });
    const dpr = Math.min(3, devicePixelRatio || 1);
    const maxW = Math.max(200, Math.min(innerWidth - 24, 1000) - 20), maxH = Math.max(160, innerHeight * 0.62);
    const cw = (u.x1 - u.x0) * v1.width, ch = (u.y1 - u.y0) * v1.height;
    const css = Math.min(maxW / cw, maxH / ch);
    const s = Math.min(css * dpr, 600 / 72);
    const vp = pg.getViewport({ scale: s });
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round((u.x1 - u.x0) * vp.width)); c.height = Math.max(1, Math.round((u.y1 - u.y0) * vp.height));
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    await pg.render({ canvasContext: ctx, viewport: vp, transform: [1, 0, 0, 1, -Math.round(u.x0 * vp.width), -Math.round(u.y0 * vp.height)], background: "rgba(0,0,0,0)" }).promise;
    const X = (f) => (f - u.x0) * vp.width, Y = (f) => (f - u.y0) * vp.height;
    const parts = [...new Set(st.map((x) => x.part).filter(Boolean))];
    const corrected = [...new Set((corrReport(id)?.applied || []).filter((a) => a.measure === String(n)).map((a) => a.part))];
    return { pdf: c, stored, j, n: String(n), x0: X(meas.x0), x1: X(meas.x1), il: 10 / sz.h * vp.height,
      staves: st.map((x) => ({ part: x.part, staff: x.staff, t: Y(x.y0), b: Y(x.y1) })), parts, hidden: corrected.filter((p) => parts.length && !parts.includes(p)) };
  });
}
// The notes of the bar (with the bar before it, so its clef and key stand outside it), stretched onto
// the PDF's bar: a canvas the PDF's size, paper and purple ink.
async function cmpNotes(base, ver) {
  if (CMP.cache.has(ver)) return CMP.cache.get(ver);
  const xml = ver === "corr" ? applyItems(base.stored, corrItems(S.song)).xml : base.stored;
  const bar = barXml(xml, base.n, base.parts);
  if (!bar) throw new Error("bar not found");
  await engine();
  const t = (CMP.tk ||= vrvMake());
  t.setOptions({ ...VRV, breaks: "none", condense: "none", adjustPageHeight: true, adjustPageWidth: true, justifyVertically: false, transposeToSoundingPitch: false, pageWidth: 6000, scale: 100, pageMarginLeft: 20, pageMarginRight: 20, pageMarginTop: 20, pageMarginBottom: 20 });
  if (!t.loadData(bar.xml)) throw new Error("not loaded");
  const svgText = t.renderToSVG(1);
  // measured in place (off screen), in the SVG's own pixels
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none";
  host.innerHTML = svgText;
  document.body.appendChild(host);
  let geo;
  try {
    const svg = host.querySelector("svg"), sr = svg.getBoundingClientRect();
    const g = svg.querySelector(`g#cmpm${bar.i}`) || [...svg.querySelectorAll("g.measure")].pop();
    const rs = [...g.querySelectorAll(":scope > g.staff")].map(staffBox).filter((r) => r.width)
      .map((r) => ({ l: r.left - sr.left, r: r.right - sr.left, t: r.top - sr.top, b: r.bottom - sr.top }));
    geo = { W: sr.width, H: sr.height, rs };
  } finally { host.remove(); }
  if (!geo.rs.length) throw new Error("no staves");
  const out = document.createElement("canvas");
  out.width = base.pdfW ??= CMP.el.querySelector(".cm-pdf").width; out.height = base.pdfH ??= CMP.el.querySelector(".cm-pdf").height;
  const W = out.width, H = out.height;
  const rx0 = Math.min(...geo.rs.map((r) => r.l)), rx1 = Math.max(...geo.rs.map((r) => r.r));
  const sx = (base.x1 - base.x0) / (rx1 - rx0); // render px → canvas px, across
  const R = Math.max(1, Math.min(sx * 1.2, 8000 / geo.W, 8000 / geo.H)); // (rasterized this many times its size: crisp)
  const img = new Image();
  const wrapped = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${geo.W * R}" height="${geo.H * R}" viewBox="0 0 ${geo.W} ${geo.H}">${svgText.replace(/^<\?xml[^>]*>/, "")}</svg>`;
  const url = URL.createObjectURL(new Blob([wrapped], { type: "image/svg+xml" }));
  try { img.src = url; await img.decode(); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  // the vertical knots: canvas y ↔ render y — every staff's top and bottom line onto the PDF's, the gaps between
  const P = base.staves, Rs = geo.rs, k = P.length === Rs.length;
  const knots = [];
  const pairs = k ? P.map((p, i) => [p, Rs[i]]) : [[{ t: P[0].t, b: P[P.length - 1].b }, { t: Rs[0].t, b: Rs[Rs.length - 1].b }]];
  pairs.forEach(([p, r], i) => {
    const sy = (p.b - p.t) / (r.b - r.t);
    if (i === 0) knots.push([0, r.t - p.t / sy]);
    else { const [pp, rr] = pairs[i - 1]; knots.push([(pp.b + p.t) / 2, (rr.b + r.t) / 2]); }
    knots.push([p.t, r.t], [p.b, r.b]);
    if (i === pairs.length - 1) knots.push([H, r.b + (H - p.b) / sy]);
  });
  const ink = document.createElement("canvas");
  ink.width = W; ink.height = H;
  const ic = ink.getContext("2d");
  const srcX = rx0 - base.x0 / sx, srcW = W / sx;
  for (let i = 0; i + 1 < knots.length; i++) {
    const [a, ra] = knots[i], [b, rb] = knots[i + 1];
    if (b - a < 0.5 || rb - ra <= 0) continue;
    ic.drawImage(img, srcX * R, ra * R, srcW * R, (rb - ra) * R, 0, a, W, b - a);
  }
  ic.globalCompositeOperation = "source-in";
  ic.fillStyle = "#4a22a8";
  ic.fillRect(0, 0, W, H);
  const oc = out.getContext("2d");
  oc.fillStyle = "#f7f3ff";
  oc.fillRect(0, 0, W, H);
  oc.drawImage(ink, 0, 0);
  ink.width = ink.height = 0;
  CMP.cache.set(ver, out);
  return out;
}
// The MusicXML of one bar (and the bar before it) for the compare: only the parts printed on that line
// (all when unknown), what's in effect from earlier bars put at its start, no layout, every staff shown.
// → { xml, i (the bar's index in the slice: 0 or 1) } | null
function barXml(xml, n, keepParts) {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror")) return null;
  const root = doc.documentElement;
  const kids = (el, name) => [...el.children].filter((c) => c.nodeName === name);
  let parts = kids(root, "part");
  const keep = keepParts?.length ? new Set(keepParts) : null;
  for (const p of parts) if (keep && !keep.has(p.getAttribute("id"))) {
    root.querySelector(`part-list > score-part[id="${CSS.escape(p.getAttribute("id") || "")}"]`)?.remove();
    p.remove();
  }
  parts = kids(root, "part");
  if (!parts.length) return null;
  const at = kids(parts[0], "measure").findIndex((m) => m.getAttribute("number") === n);
  if (at < 0) return null;
  const from = Math.max(0, at - 1);
  parts.forEach((p, pi) => {
    const ms = kids(p, "measure");
    const last = {};
    for (const m of ms.slice(0, from)) {
      for (const a of kids(m, "attributes")) {
        for (const c of a.children) {
          const key = ["clef", "staff-details", "key"].includes(c.nodeName) ? `${c.nodeName}|${c.getAttribute("number") || "1"}` : c.nodeName;
          if (["divisions", "key", "time", "staves", "clef", "transpose"].includes(c.nodeName)) last[key] = c;
        }
      }
    }
    ms.forEach((m, i) => { if (i < from || i > at) m.remove(); });
    const first = ms[from];
    if (first && Object.keys(last).length) {
      const a = doc.createElement("attributes");
      for (const name of ["divisions", "key", "time", "staves", "clef", "transpose"]) {
        for (const [k2, c] of Object.entries(last)) if (k2.split("|")[0] === name) a.appendChild(c.cloneNode(true));
      }
      first.insertBefore(a, first.firstChild);
    }
    for (const m of [ms[from], ms[at]]) {
      if (!m) continue;
      for (const x of [...m.getElementsByTagName("print")]) x.remove();
      for (const x of [...m.getElementsByTagName("staff-details")]) x.removeAttribute("print-object");
      if (pi === 0) m.setAttribute("id", `cmpm${m === ms[at] ? at - from : 0}`); else m.removeAttribute("id");
    }
  });
  // (v192) Beams and tuplets on a chord's first note only, as prepare() does for the Score: written on
  // every note of a chord (an assistant's correction of the romance's bar 48), Verovio dropped the
  // rest of the group — the right hand's two eighth-note chords came out as one note.
  for (const nn of [...root.getElementsByTagName("note")]) {
    if (!kids(nn, "chord").length) continue;
    for (const b of kids(nn, "beam")) b.remove();
    const no = kids(nn, "notations")[0];
    if (no) { for (const t of kids(no, "tuplet")) t.remove(); if (!no.children.length) no.remove(); }
  }
  for (const x of [...root.getElementsByTagName("credit")]) x.remove();
  return { xml: new XMLSerializer().serializeToString(doc), i: at - from };
}

// The cloud sync changed My songs: list again; the open song may be gone, or read again.
// (a song gone — deleted here, forget.js: `gone`, or elsewhere — isn't written back)
window.addEventListener("resonate:remote", async (e) => {
  if (!e.detail?.songs) return;
  for (const id of e.detail.gone || []) forget(id);
  const listed = await fillSongs();
  if (S.song && !known(S.song)) { if (listed) forget(S.song); return open(FIRST); }
  if (S.song && e.detail.replaced?.has?.(S.song)) freshen();
});

// ---------------------------------------------------------------------------
// Start: the engine, the song list and the song at once.

if (!pdfHint(recall(K.song))) engine().catch(() => {}); // (a PDF only to open: none needed)
setNames(S.names);
chordsBtn.setAttribute("aria-pressed", String(S.chords));
chordsBtn.dataset.level = !S.chords ? "off" : S.roman ? "roman" : "on";
setRhythm(S.rhythm);
{ const k = recall(K.keys), sk = window.resonatePlay?.keysOn; setKeys(sk != null ? !!sk : k === "on" ? true : k === "off" ? false : keysDefault()); } // (the shell: its Piano toggle, never 🎹's own setting)
(async () => {
  const listed = await fillSongs();
  const saved = recall(K.song);
  if (listed) prune().catch(() => {});
  await open(known(saved) ? saved : FIRST);
})();

// ---------------------------------------------------------------------------
// Assistants (v88; the Resonate MCP server through assist.js). What the Score shows goes with this
// device's heartbeat (scoreState: the song, the view, the page and its bars, the stretch picked, ▶,
// 📄); a stretch picked by a drag — a second after the lift, and only when an assistant has
// connected to the account — is sent as the focus (sendFocus: the bars' notes as text, the view's
// MusicXML for them, where they are on the PDF, a picture of the drawn bars with their names and one
// of the PDF's with the red border), so the user can ask about what they highlighted; an assistant's
// score_* commands run here (scoreRun) — on play.html through its own 📡 (started below), in the
// one-page shell through shell/remote.js. Bars are named by their number in the MusicXML.

const numsOf = new WeakMap(); // S.P → each written bar's number in the MusicXML
function barNumbers() {
  if (!S.P) return [];
  let n = numsOf.get(S.P);
  if (!n) {
    const first = [...S.P.doc.documentElement.children].find((c) => c.nodeName === "part");
    n = first ? [...first.children].filter((c) => c.nodeName === "measure").map((m, i) => m.getAttribute("number") || String(i + 1)) : [];
    numsOf.set(S.P, n);
  }
  return n;
}
const numberOf = (mi) => barNumbers()[mi] ?? String(mi + 1);
// A bar an assistant names: its number in the MusicXML (the first bar with it), else "m<index>".
function barOf(x) {
  const s = String(x ?? "").trim(), list = barNumbers();
  let i = list.indexOf(s);
  if (i < 0 && /^\d+$/.test(s)) i = list.indexOf(String(Number(s)));
  if (i < 0 && /^m\d+$/.test(s)) i = Number(s.slice(1));
  return i >= 0 && i < list.length ? i : null;
}
function shownBars() {
  const seen = new Set();
  for (const g of stage.querySelectorAll(".page g.measure")) { const m = /^m(\d+)$/.exec(g.id); if (m) seen.add(Number(m[1])); }
  return [...seen].sort((a, b) => a - b);
}
const selBars = () => (S.sel && S.P ? focusBars() : null);
function scoreState() {
  if (!S.song) return null;
  // (a PDF only: its pages — no views, bars or notes yet)
  if (S.pdfOnly) {
    const pages = pdf.pages || null;
    return {
      song: { id: S.song, title: S.title }, ready: S.ready, pdf_only: true, view: null, views: [],
      page: pdf.on ? pdf.page : null, pages, measures: null, bars: null, at: null, selection: null, playing: null,
      speed: Math.round(S.speed * 100), pdf: pdf.has ? { on: pdf.on, page: pdf.on ? pdf.page : null, pages } : null,
      marks: marksState(),
    };
  }
  const shown = S.ready && !pdf.on ? shownBars() : [];
  const sel = selBars();
  return {
    song: { id: S.song, title: S.title }, ready: S.ready, view: S.view, views: S.P ? Object.keys(S.P.views) : [],
    page: S.page, pages: S.pages, measures: shown.length ? [numberOf(shown[0]), numberOf(shown[shown.length - 1])] : null,
    bars: barNumbers().length || null, at: S.P ? numberOf(S.at) : null,
    selection: sel ? { from: numberOf(sel[0]), to: numberOf(sel[sel.length - 1]), ...selPlace() } : null,
    playing: PB.state !== "idle" || PB.starting ? (PB.state === "looping" ? "loop" : PB.kind === "span" ? "selection" : "from the page") : null,
    speed: Math.round(S.speed * 100),
    pdf: pdf.has ? { on: pdf.on, page: pdf.on ? pdf.page : null, pages: pdf.pages || null } : null,
    // (the bookmarks: kind, from / to — bar number and beat, as selection's start / end —, label, last played)
    marks: marksState(),
    // (the fingering on the Piano: "off" | "num" | "hand"; null when there's none to show — E7)
    fingering: fingAvail() ? fingMode() : null,
  };
}

// --- the focus ---------------------------------------------------------------------------------
let focusTimer = 0, focusGen = 0;
const FOCUS_W = 1600;          // px: the pictures' width at most
const PIC_BYTES = 450000;      // a picture over this goes as JPEG (smaller)
const XML_MAX = 60000;         // chars of the view's MusicXML sent at most (get_score_xml's cap: one tool answer)
function focusSoon() {
  clearTimeout(focusTimer);
  focusTimer = setTimeout(() => sendFocus().catch((err) => console.warn("focus", err)), 1000);
}
async function sendFocus() {
  if (!S.sel || !S.ready || !S.P || spaceChanged()) return false;
  if (!(await hasAssistant())) return false;
  const g = ++focusGen, id = S.song;
  const t0 = performance.now();
  const f = await focusData();
  if (g !== focusGen || S.song !== id || !f) return false;
  const ok = await shareFocus(id, f.data, f.pics);
  S.focusSent = { at: Date.now(), ok, ms: ms(t0), bars: f.data.measures, sizes: { score: f.pics.score?.length || 0, pdf: f.pics.pdf?.length || 0, text: f.data.text.length, xml: f.data.xml?.length || 0 } };
  return ok;
}
// What's highlighted: exactly (span: a stretch or one chord, its start and end, first and last
// notes), the bars it's in (numbers), their notes as text (the highlight's, the rest marked as
// context), the view's MusicXML for them, where they are on the PDF, and the two pictures (data URLs).
const SPAN_ABOUT = "start / end: bar number as in the MusicXML and beat in quarter notes from the bar's start (1 = the downbeat); the highlight stops at end (not included). stretch = every note starting in it on every staff shown; note = only that note or chord, on that staff (a double-tap on it). first / last: what starts at its first and last onset.";
const PDF_BARS = "The red border on the PDF marks the whole bars: Resonate knows where each bar is on the PDF, not each note. The exact highlight is span (the blue band on the score picture).";
async function focusData() {
  const bars = selBars();
  if (!bars?.length) return null;
  const view = S.view, span = selSpan();
  const fing = fingRec();
  const text = barsText(S.P.doc, songTime(), S.P.facts, { bars, keep: viewKeep(), chords: chordList(), number: numberOf, span, fing });
  const info = spanInfo(S.P.doc, songTime(), S.P.facts, { span, keep: viewKeep(), number: numberOf });
  let xml = S.v?.xml ? sliceMeasures(S.v.xml, bars[0], bars[bars.length - 1]) : null;
  const cut = xml && xml.length > XML_MAX;
  if (cut) xml = null;
  const where = await focusInfo().catch(() => null);
  const pic = {};
  const [score, pdfPic] = await Promise.all([
    scoreCrop().then(dataUrl).catch((err) => { console.warn("focus: score picture", err); return null; }),
    where?.pdf ? pdfCrop({ maxW: FOCUS_W, info: pic, focus: where }).then(dataUrl).catch((err) => { console.warn("focus: pdf picture", err); return null; }) : null,
  ]);
  const pagesOf = (ps) => (ps.length > 1 ? `${ps[0]}–${ps[ps.length - 1]}` : String(ps[0]));
  const picture = pdfPic && pic.pages?.length ? { pages: pic.pages,
    ...(pic.all.length > pic.pages.length ? { note: `The PDF picture shows page${pic.pages.length > 1 ? "s" : ""} ${pagesOf(pic.pages)} of the highlight's ${pagesOf(pic.all)} — get_score_pdf {page} for the others.` } : {}) } : null;
  return {
    data: {
      v: 2, title: S.title, view, view_name: VIEW_LABELS[view] || view, measures: bars.map(numberOf), first: bars[0], last: bars[bars.length - 1],
      // (v2: the exact highlight — the bars stay, as context)
      span: { ...info, about: SPAN_ABOUT }, measures_are: "the whole bars the highlight is in: its context",
      text, legend: textLegend(fing), xml, ...(cut ? { xml_note: "Too long to send here: ask get_score_xml for these bars." } : {}),
      pdf: where?.pdf ? { page: where.pdf.page, rects: where.pdf.rects.map((r) => ({ page: r.page, x0: +r.x0.toFixed(4), y0: +r.y0.toFixed(4), x1: +r.x1.toFixed(4), y1: +r.y1.toFixed(4) })), ...(picture ? { picture } : {}),
        border: "bars", border_note: PDF_BARS } : null,
      app: $("version")?.textContent || "",
    },
    pics: { score, pdf: pdfPic },
  };
}
// A picture → a data URL (PNG; JPEG when the PNG is large).
async function dataUrl(blob) {
  if (!blob) return null;
  let b = blob;
  if (b.size > PIC_BYTES) {
    const bmp = await createImageBitmap(b);
    const c = document.createElement("canvas");
    c.width = bmp.width; c.height = bmp.height;
    const x = c.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
    x.drawImage(bmp, 0, 0);
    bmp.close?.();
    for (const q of [0.85, 0.7, 0.55]) { b = await new Promise((r) => c.toBlob(r, "image/jpeg", q)); if (b.size <= PIC_BYTES) break; }
    c.width = c.height = 0;
  }
  return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(r.error); r.readAsDataURL(b); });
}
// The highlighted bars as drawn (names on the heads as shown, the band showing the highlight): on
// each system of the shown page(s) the bars it's in — whole, for context — with a margin, stacked;
// no stretch: the shown page(s). A PNG ≤ maxW wide.
const SVGNS = "http://www.w3.org/2000/svg";
async function scoreCrop({ maxW = FOCUS_W } = {}) {
  if (!S.ready) return null;
  const pieces = [];
  const want = S.sel ? new Set(focusBars().map((mi) => "m" + mi)) : null;
  for (const pg of stage.querySelectorAll(".page")) {
    const svg = pg.querySelector(":scope > svg:not(.shade):not(.rhy)"); // (Verovio's drawing: the shading, v203, is prepended)
    const pr = pg.getBoundingClientRect();
    if (!svg || !pr.width) continue;
    const bands = [...pg.querySelectorAll(":scope > .sel")].map((b) => ({ x: b.offsetLeft, y: b.offsetTop, w: b.offsetWidth, h: b.offsetHeight }));
    if (S.sel && !bands.length) continue;
    const sp = S.sp || 8, W = pg.offsetWidth, H = pg.offsetHeight;
    const boxes = [];
    if (!S.sel) boxes.push({ x0: 0, y0: 0, x1: W, y1: H, bands: [] });
    else for (const sys of pageGeo(pg)) {
      // (the system's bars in focus, from their staff lines' ends, and its bands)
      let x0 = Infinity, x1 = -Infinity;
      for (const m of sys.el.querySelectorAll(":scope > g.measure")) {
        if (!want.has(m.id)) continue;
        for (const st of m.querySelectorAll(":scope > g.staff")) {
          const r = st.querySelector(":scope > path")?.getBoundingClientRect();
          if (r?.width) { x0 = Math.min(x0, r.left - pr.left); x1 = Math.max(x1, r.right - pr.left); }
        }
      }
      const mine = bands.filter((b) => b.y < sys.bottom && b.y + b.h > sys.top);
      if (!mine.length) continue;
      for (const b of mine) { x0 = Math.min(x0, b.x); x1 = Math.max(x1, b.x + b.w); }
      boxes.push({ x0: Math.max(0, x0 - 0.3 * sp), y0: Math.max(0, sys.top - 4.7 * sp), x1: Math.min(W, x1 + 0.3 * sp), y1: Math.min(H, sys.bottom + 6.2 * sp), bands: mine });
    }
    // a copy as the page shows it: the names hidden at this level left out, the pills' strokes as
    // the page's CSS draws them, no lit / peeked colours
    const clone = svg.cloneNode(true);
    const src = svg.querySelectorAll(".nn, .km"), dst = clone.querySelectorAll(".nn, .km");
    src.forEach((el, i) => { if (getComputedStyle(el).display === "none") dst[i]?.remove(); });
    for (const r of clone.querySelectorAll(".nn rect")) r.style.stroke = r.closest(".nb-h") ? "#5e2fb8" : "none";
    for (const el of clone.querySelectorAll(".peek, .play")) el.classList.remove("peek", "play");
    clone.setAttribute("x", "0"); clone.setAttribute("y", "0");
    clone.setAttribute("width", String(W)); clone.setAttribute("height", String(H));
    clone.style.color = "#111";
    for (const b of boxes) pieces.push({ clone, ...b });
  }
  if (!pieces.length) return null;
  const wide = Math.max(...pieces.map((p) => p.x1 - p.x0));
  let k = Math.min(2.5, maxW / wide);
  const gap = 12, tall = pieces.reduce((a, p) => a + (p.y1 - p.y0), 0);
  k = Math.min(k, 6000 / tall);
  const out = document.createElement("canvas");
  out.width = Math.round(wide * k);
  out.height = Math.round(tall * k + gap * (pieces.length - 1));
  const ctx = out.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, out.width, out.height);
  let y = 0;
  for (const p of pieces) {
    const w = p.x1 - p.x0, h = p.y1 - p.y0;
    const wrap = document.createElementNS(SVGNS, "svg");
    wrap.setAttribute("xmlns", SVGNS);
    wrap.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
    wrap.setAttribute("viewBox", `${p.x0} ${p.y0} ${w} ${h}`);
    wrap.setAttribute("width", String(Math.round(w * k)));
    wrap.setAttribute("height", String(Math.round(h * k)));
    const bg = document.createElementNS(SVGNS, "rect");
    Object.entries({ x: p.x0, y: p.y0, width: w, height: h, fill: "#fff" }).forEach(([a, v]) => bg.setAttribute(a, String(v)));
    wrap.append(bg);
    for (const band of p.bands) {
      const r = document.createElementNS(SVGNS, "rect");
      Object.entries({ x: band.x, y: band.y, width: band.w, height: band.h, rx: 3, fill: "#d4e2ff" }).forEach(([a, v]) => r.setAttribute(a, String(v)));
      wrap.append(r);
    }
    wrap.append(p.clone);
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(wrap)], { type: "image/svg+xml" }));
    p.clone.remove();
    try {
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error("score picture")); img.src = url; });
      ctx.drawImage(img, 0, Math.round(y), Math.round(w * k), Math.round(h * k));
    } finally { URL.revokeObjectURL(url); }
    y += h * k + gap;
  }
  const blob = await new Promise((r) => out.toBlob(r, "image/png"));
  out.width = out.height = 0;
  return blob;
}

// --- an assistant's commands ------------------------------------------------------------------
const nap = (t) => new Promise((r) => setTimeout(r, t));
// (ready: the notes laid out — or, a PDF only, its PDF shown)
async function untilReady(ms = 20000) {
  for (let t = 0; t < ms && !shownNow() && !S.failed; t += 100) await nap(100);
  return shownNow();
}
const ONLY_PDF = "Only its PDF so far — convert it first.";
const pdfOnlyFailed = () => (S.failed === "nopdf" ? FAILS.nopdf : "Its PDF didn't open on this device.");
// Show the page holding written bar mi (the place kept there).
function goBar(mi) {
  if (!S.ready || !tk || !S.v) return false;
  wholeFor(mi);
  const p0 = tk.getPageWithElement("m" + S.v.firstMeasureAtOrAfter(mi)) || 1;
  if (!shownPages().includes(p0)) {
    clearPeek();
    S.page = S.spread && p0 % 2 === 0 ? p0 - 1 : p0;
    show();
    activity("turn");
  }
  S.at = mi; S.st.at = mi; saveSoon();
  return true;
}
// A stretch of whole bars [mi0, mi1] (the view's onsets in them).
function selectBars(mi0, mi1) {
  const T = songTime(), qs = viewOnsets();
  const a = T.bars[mi0], b = T.bars[mi1];
  const inside = qs.filter((q) => q >= a.q - EPS && q < b.q + b.len - EPS);
  if (!inside.length) return false;
  if (PB.kind === "span" && PB.state !== "idle") stopPlay();
  setSel(inside[0], inside[inside.length - 1]);
  return true;
}
// A stretch given by beats (an assistant's score_select with from_beat / to_beat: quarters from the
// bar's start, 1 = the downbeat, as the focus names them): from from_beat in bar mi0 up to — not
// including — to_beat in bar mi1 (none: from its downbeat, to its end); the view's onsets in it.
// The focus names beats to 3 decimals (a triplet's third eighth @1.667, at 1.6666…): a beat is
// taken as the onset within BEAT_TOL of it. → true, or why not.
const BEAT_TOL = 1e-3;
function selectBeats(mi0, b0, mi1, b1) {
  const T = songTime(), A = T.bars[mi0], B = T.bars[mi1];
  const n = (x) => Math.round(x * 1000) / 1000;
  const from = b0 == null ? A.q : A.q + Number(b0) - 1, to = b1 == null ? B.q + B.len : B.q + Number(b1) - 1;
  if (!(from >= A.q - BEAT_TOL && from < A.q + A.len - BEAT_TOL)) return `from_beat ${b0} isn't in bar ${numberOf(mi0)}: its beats run from 1 to ${n(A.len + 1)} (its end), in quarter notes.`;
  if (!(to <= B.q + B.len + BEAT_TOL && to >= B.q - BEAT_TOL)) return `to_beat ${b1} isn't in bar ${numberOf(mi1)}: its beats run from 1 to ${n(B.len + 1)} (its end), in quarter notes.`;
  if (!(to > from + BEAT_TOL)) return "The highlight runs from from_beat up to to_beat (not included): to_beat must come after it.";
  const inside = viewOnsets().filter((q) => q >= from - BEAT_TOL && q < to - BEAT_TOL);
  if (!inside.length) return "Nothing of this view starts in that span.";
  if (PB.kind === "span" && PB.state !== "idle") stopPlay();
  setSel(inside[0], inside[inside.length - 1]);
  return true;
}
const SCORE_ACTIONS = ["score_open", "score_view", "score_go", "score_select", "score_play", "score_stop", "score_pdf", "score_state"];
async function scoreRun(action, a = {}) {
  const done = (extra = {}) => ({ ok: true, ...extra, score: scoreState() });
  const no = (error, extra = {}) => ({ ok: false, error, ...extra, score: scoreState() });
  if (spaceChanged()) return no("This page is out of date (signed in or out elsewhere) and is reloading.");
  if (SCORE_ACTIONS.includes(action)) shareFing(); // (an assistant's command: one is connected — the open song's fingering, unless it's there already)
  if (action === "stop" || action === "score_stop") { clearPeek(true); stopPlay(); return done(); }
  if (!SCORE_ACTIONS.includes(action)) return no(`This device shows Resonate's Score (Play), not Sing — “${action}” is for the Sing page.`);
  if (action === "score_open") {
    const id = String(a.song ?? "");
    if (!known(id)) return no(`That song isn't on this device.`, { songs: [...songSel.querySelectorAll("option")].map((o) => o.textContent.trim()) });
    if (S.song !== id || !shownNow()) { if (!spaceChanged()) keep(K.song, id); await open(id); }
    if (!(await untilReady())) return no(S.pdfOnly ? pdfOnlyFailed() : "The song didn't open on this device.");
    if (a.view && !S.pdfOnly) return scoreRun("score_view", a);
    return done();
  }
  if (!(await untilReady())) return no(S.pdfOnly ? pdfOnlyFailed() : "The Score isn't ready on this device.");
  // A PDF only: its state and its PDF; nothing that needs notes (views, bars, ▶) — said at once.
  if (S.pdfOnly) {
    if (action === "score_state") return done();
    if (action === "score_pdf" && a.on !== false) {
      if (!pdf.on) await pdfOn();
      for (let t = 0; t < 15000 && pdf.on && !pdf.shown; t += 100) await nap(100);
      return pdf.on && pdf.shown ? done() : no(pdfOnlyFailed());
    }
    return no(ONLY_PDF);
  }
  const bar = (x, what) => { const mi = barOf(x); if (mi == null) throw new Error(`No bar “${x}” — ${what}: bars ${numberOf(0)}–${numberOf(barNumbers().length - 1)} (numbers as in the MusicXML).`); return mi; };
  try {
    switch (action) {
      case "score_state": return done();
      case "score_view": {
        const v = String(a.view ?? "");
        if (!(v in S.P.views)) return no(`No “${v}” view for this song.`, { views: Object.keys(S.P.views) });
        if (v !== S.view) { if (pdf.on) pdfOff(); await changeView(v); }
        return (await untilReady()) ? done() : no("That view didn't draw.");
      }
      case "score_go": {
        const mi = bar(a.measure, "score_go");
        const wasPdf = pdf.on;
        if (wasPdf) pdfOff();
        goBar(mi);
        if (wasPdf) await pdfOn();
        return done();
      }
      case "score_select": {
        let m0 = bar(a.from_measure, "from_measure"), m1 = a.to_measure == null ? m0 : bar(a.to_measure, "to_measure");
        const beats = a.from_beat != null || a.to_beat != null; // (a span within the bars: in order as given)
        if (m1 < m0 && !beats) [m0, m1] = [m1, m0];
        const wasPdf = pdf.on;
        if (wasPdf) pdfOff();
        goBar(m0);
        const got = beats ? selectBeats(m0, a.from_beat, m1, a.to_beat) : selectBars(m0, m1) || "Nothing of this view is in those bars.";
        if (got !== true) { if (wasPdf) await pdfOn(); return no(got); }
        focusSoon(); // (what an assistant picked is the focus too)
        if (wasPdf) await pdfOn();
        return done();
      }
      case "score_play": {
        if (document.hidden) return no("The page isn't in front on this device — bring it up and ask again.");
        if (a.from_measure != null || a.to_measure != null) {
          const r = await scoreRun("score_select", { from_measure: a.from_measure ?? a.to_measure, to_measure: a.to_measure ?? a.from_measure });
          if (!r.ok) return r;
        }
        if (a.speed != null) {
          const want = Number(a.speed) > 1.5 ? Number(a.speed) / 100 : Number(a.speed);
          setSpeed(SPEEDS.reduce((x, y) => (Math.abs(y - want) < Math.abs(x - want) ? y : x)));
        }
        if (pdf.on) { pdfOff(); clearTimeout(resizeTimer); sized(); } // (▶ is off on the PDF)
        await playStart(S.sel ? "span" : "page", !!a.loop);
        if (PB.state === "idle") return no("The sound didn't start on this device — someone needs to tap the page once.");
        return done();
      }
      case "score_pdf": {
        if (!pdf.has) return no("This song has no PDF on this device (only songs read from a PDF have one).");
        if (a.on === false) { if (pdf.on) { pdfOff(); clearTimeout(resizeTimer); sized(); } return done(); }
        if (!pdf.on) await pdfOn();
        for (let t = 0; t < 15000 && pdf.on && pdf.busy; t += 100) await nap(100);
        return pdf.on ? done({ focus_on_pdf: pdf.focus ? { page: pdf.focus.page, rects: pdf.focus.rects.length } : null }) : no("The PDF didn't open.");
      }
    }
  } catch (err) { return no(err.message || String(err)); }
  return no(`Unknown action “${action}”.`);
}
// The device's state on play.html (in the shell, shell/remote.js adds the Score's to its own).
const playState = () => ({ page: "play", song: S.song ? { id: S.song, title: S.title } : null, doing: PB.state !== "idle" || PB.starting ? "score-play" : "idle", score: scoreState() });

// The one-page shell (shell.html) mounts this page as its Score: it opens songs, stops everything
// before it leaves the song or before Sing sounds, and lays the music out again when the Score's
// region changes size (a module shown or hidden). It sets region / beforeSound / quiet / turnKeys
// before it imports this. (On play.html nothing calls these.)
window.resonatePlay = Object.assign(window.resonatePlay || {}, {
  open: (id) => open(id),
  stopAll: async () => { clearPeek(true); stopPlay(); closeMarks(); corrClose(); cmpClose(); },
  // (pdfOnly: the song is a PDF only — shown once its PDF is drawn, never ready)
  state: () => ({ song: S.song, title: S.title, ready: S.ready, busy: PB.state !== "idle" || PB.starting, held: peeks.some((pk) => pk.held && !pk.dead),
    page: S.page, pages: S.pages, at: S.at, lgen: S.lgen, W: S.W, H: S.H, sp: S.sp, mode: S.mode, pdfOnly: S.pdfOnly, shown: shownNow(),
    failed: S.failed }), // (the shell opens a failed song again: its PDF may have come, the engine may load now)
  // (keep: the shell's keyboard came or went — the layout held as it was, drawn to the new height)
  resize: (o) => { clearTimeout(resizeTimer); sized(!!o?.keep); },
  // (Play's own docked keyboard on / off — play.html's 🎹 setting left alone; the shell keeps it off:
  // its Piano is the one keyboard, shellKeys)
  keys: (on) => { if (on != null && !!on !== KB.on) setKeys(!!on); return KB.on; },
  // (the shell's keyboard, the Score's: a key pressed there strikes as one pressed here — the same
  // levels, bus, restrike, lit on the keys — and lets go at the lift; → the strike, or null: Sing
  // records)
  press: (midi, e) => keyPress(midi, e),
  lift: (pk) => { if (pk) peekEnd(pk); },
  // (the shell's keyboard shown, hidden or resized: its keys and the chips beside them again)
  keysChanged: () => { renderHear(); drawKeys(); },
  // (the shell's #fing: the fingering's mode changed)
  fingersChanged: () => { fingChanged(); remote.changedSoon(); },
  // (the open song's fingering, the record as stored — fingering.js; null while there's none: not
  // worked out yet, no keyboard part, a PDF only. A record made ready — read or worked out — is
  // announced as window "resonate:fingering" { song, fing, computed, from })
  fingering: () => fingRec(),
  // (for an assistant: what's in focus — the song, the view, the bars, the stretch picked, where
  // they are on the PDF — and that place on the PDF as a PNG with its red borders)
  focus: () => focusInfo(),
  pdfCrop: (opts) => pdfCrop(opts),
  // (an assistant: what the Score shows; its score_* commands; the focus sent now — tests)
  scoreState: () => scoreState(),
  scoreRun: (action, args) => scoreRun(action, args),
  scoreCrop: (opts) => scoreCrop(opts),
  focusData: () => focusData(),
  sendFocus: () => sendFocus(),
  // (the song deleted — the shell's Delete, before forget.js: its record isn't written back)
  forget: (id) => forget(id),
  // (edit mode: a song made here — on, off; → on)
  edit: (on) => { if (on === true) startEdit(); else if (on === false) endEdit(); return !!ED; },
  // (v205) the dock's Record while editing: records a melody into the voice (false: not editing)
  recordMelody: () => { if (!ED) return false; ED.ed.record(); return true; },
  editor: () => ED?.ed || null,
});

// play.html's AI button: an assistant's commands for the Score reach this page (one device at a
// time, the same switch as Sing's). Only for a signed-in, approved account with sync on, once an
// assistant has connected (assist.js remote.available); hidden otherwise. Its mark is in
// play.html. (The one-page shell has its own and routes the Score's commands itself.)
if (!window.resonatePlay.region) {
  const rb = $("remote-btn");
  const showRemote = (on) => {
    if (!rb) return;
    rb.hidden = !remote.available;
    rb.dataset.on = String(!!on);
    rb.title = on ? "An assistant can control this device — tap to stop" : "Let an assistant control this device";
    rb.setAttribute("aria-label", "Let an assistant control this device");
    rb.setAttribute("aria-pressed", String(!!on));
  };
  rb?.addEventListener("click", () => { rb.disabled = true; remote.set(!remote.on).finally(() => { rb.disabled = false; }); });
  // (Sing's commands go to a Sing page of this device first: `handles`)
  remote.start({ run: scoreRun, state: playState, changed: showRemote, assistant: () => {}, handles: (a) => a === "stop" || SCORE_ACTIONS.includes(a) }).catch((err) => console.warn("remote", err));
}

// Every head of every page of the current layout, counted from the SVG (tests).
function countAll() {
  let rendered = 0;
  for (let p = 1; p <= S.pages; p++) {
    if (!S.counted.has(p)) {
      const had = cache.has(p);
      const doc = new DOMParser().parseFromString(svgOf(p), "image/svg+xml");
      S.counted.set(p, [...doc.querySelectorAll("g.note")].filter((g) => g.querySelector(":scope > g.notehead") && g.getAttribute("visibility") !== "hidden").length);
      if (!had) cache.delete(p);
    }
    rendered += S.counted.get(p);
  }
  return { rendered, pitched: S.v?.pitched ?? 0 };
}

// The keys lit on the keyboard (tests; none when it's hidden).
const litKeys = () => (dockEl.hidden ? [] : [...stripEl.querySelectorAll("rect.lit")].map((r) => ({ midi: Number(r.dataset.midi), hand: r.dataset.hand })));

// A strike for tests: its notes, names, finger, whether it's held and what it still sounds.
function peekInfo(pk) {
  const live = pk.notes && !pk.dead && (pk.held || (pk.a && pk.a.currentTime < pk.end + 0.3));
  return {
    ids: pk.items.map((it) => it.id), names: (pk.names || []).join(" "), held: pk.held, pid: pk.pid,
    sounding: live ? pk.midis.filter((m) => voices.get(m)?.pk === pk) : [],
  };
}

// ▶'s state for tests: what's scheduled and lit, the bar the music is in, the page turns.
function playDebug() {
  const a = PB.a;
  return {
    state: PB.state, kind: PB.kind, starting: PB.starting, speed: S.speed, playSpeed: PB.speed,
    span: S.sel ? { ...S.sel } : null, tempo: PB.base || (S.P ? tempoBase() : null), bpm: S.song ? songBpm() : null,
    from: PB.from, order: PB.tr ? PB.tr.bars.map((b) => b.mi) : null, len: PB.tr?.len ?? null,
    sing: S.sing ? { order: S.sing.order ? S.sing.order.length : null, tempo: S.sing.tempo } : S.sing,
    t0: PB.t0, s0: PB.s0, round: PB.round, now: a && a.state !== "closed" ? a.currentTime : null,
    latency: a ? a.outputLatency || a.baseLatency || 0 : 0,
    items: PB.tr ? PB.tr.items.map((x) => ({ id: x.id, midi: x.midi, sec: x.sec, dur: x.dur, hold: x.hold, sound: x.sound, k: x.k, n: x.n, ...(x.muted ? { muted: true } : {}) })) : [],
    scheduled: PB.log.map((x) => ({ ...x })),
    lit: [...PB.lit.keys()], litEls: [...stage.querySelectorAll(".page g.note.play")].map((g) => g.id),
    // what ▶ plays: the view's chips (key, label, hand, heard), the muted keys, where the chips are
    hear: {
      groups: (S.P ? hearGroups() : []).map((g) => ({ key: g.key, label: g.label, hand: g.hand, heard: !mutedKeys().has(g.key) })),
      muted: S.P ? [...mutedKeys()] : [], saved: S.st.hear ? JSON.parse(JSON.stringify(S.st.hear)) : null,
      home: hearEl.hidden ? null : hearEl.parentNode === dockEl ? "dock" : hearEl.parentNode === selbar ? "selbar" : "keys",
      fit: { fit: hearFit.fit, keysW: hearFit.keysW ?? null, whites: hearFit.whites ?? null, fw: hearFit.fw ?? null }, // (placeHear's last measure: the keys' width beside the chips — and #fing's)
      shown: !hearEl.hidden && !!hearEl.offsetParent,
      rect: hearEl.hidden || !hearEl.offsetParent ? null : (() => { const r = hearEl.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })(),
      chips: [...hearEl.querySelectorAll("button")].map((b) => { const r = b.getBoundingClientRect(); return { key: b.dataset.key, label: b.textContent, hand: b.dataset.hand, pressed: b.getAttribute("aria-pressed") === "true", rect: [r.left, r.top, r.width, r.height] }; }),
    },
    strip: litKeys(),
    k: PB.k, kr: PB.kr, mi: PB.mi, musicPage: PB.musicPage, turns: PB.turns.map((x) => ({ ...x })), defer: PB.defer ? { ...PB.defer } : null,
    pre: PB.tr?.pre ?? null, bus: PB.bus ? PB.bus.gain.value : null,
    busy: PB.busyInk.length,
    bands: [...stage.querySelectorAll(".page .sel")].map((b) => ({ page: Number(b.parentElement.dataset.page), left: b.offsetLeft, top: b.offsetTop, width: b.offsetWidth, height: b.offsetHeight })),
    selbar: selbar.hidden ? null : { at: selbar.dataset.at, loop: !selLoopBtn.hidden, rect: (() => { const r = selbar.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })(), x: SB.x, y: SB.y, moves: SB.moves, slides: SB.slides, sliding: !!selbar.style.transition },
    geo: () => [...stage.querySelectorAll(".page")].map((pg) => ({ page: Number(pg.dataset.page), rect: (() => { const r = pg.getBoundingClientRect(); return [r.left, r.top]; })(), systems: pageGeo(pg).map((x) => ({ top: x.top, bottom: x.bottom, left: x.left, right: x.right, cols: x.cols.map((c) => [c.q, c.x0, c.x1]) })) })),
    onsets: () => (S.P ? viewOnsets().slice() : []),
    timeline: () => (S.P ? { bars: songTime().bars.map((b) => ({ ...b })), length: S.T.length, tempos: S.T.tempos, first: S.T.first, els: S.T.els.map((e) => ({ ...e })) } : null),
    singOrder: () => (S.P ? songSing()?.order?.slice() ?? null : null),
    pageOf: (mi) => (S.ready && S.v ? tk.getPageWithElement("m" + S.v.firstMeasureAtOrAfter(mi)) || 0 : 0),
  };
}

window.resonateDebug = () => {
  const plan = S.P?.views[S.view];
  let rendered = 0;
  for (const n of S.counted.values()) rendered += n;
  return {
    play: { barMove: S.barMove,
      ready: S.ready, failed: S.failed, pdfOnly: S.pdfOnly, onScreen: shownNow(), song: S.song, title: S.title, rev: S.rev, view: S.view,
      views: S.P ? Object.keys(S.P.views) : [], parts: S.P?.parts ?? [],
      keep: plan ? { ...plan, ids: S.v?.ids ?? [] } : null,
      pages: S.pages, page: S.page, shown: shownPages(), spread: S.spread, sp: S.sp, scale: S.scale, step: S.step, size: S.step ? S.sp : null,
      mag: { z: MG.z, x: MG.x, y: MG.y }, sizeAuto: !S.step, auto: S.auto, sizes: JSON.parse(JSON.stringify(S.sizes)), cap: S.cap, base: S.base, mode: S.mode, device: device(), fitLog: S.fitLog.map((x) => ({ ...x })),
      hold: S.hold ? { at: [S.hold.W, S.hold.H], from: [S.hold.from.W, S.hold.from.H], scale: S.hold.L.scale, fromScale: S.hold.from.vrv.scale } : null, vrv: S.vrv && { ...S.vrv },
      W: S.W, H: S.H, names: S.names, at: S.at, from: S.from, stepBar, firstShown: firstMeasureShown(),
      counts: { rendered, pitched: S.v?.pitched ?? 0, pages: S.counted.size }, countAll,
      get facts() { return S.P ? Object.fromEntries(S.P.facts) : {}; },
      state: { ...S.st },
      // the newest strike on screen (peeks: all of them, oldest first)
      peek: peeks.length ? {
        ...peekInfo(peeks.at(-1)),
        lit: litKeys(),
      } : null,
      // the keyboard (🎹): the setting, its pref, shown, its rect (client px), range and lit keys
      keys: {
        on: KB.on, pref: recall(K.keys), dflt: keysDefault(), shown: !dockEl.hidden, view: KB.range, shell: !!shellKeys(),
        rect: dockEl.hidden ? null : (() => { const r = dockEl.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })(),
        range: dockEl.hidden ? null : (() => { const k = [...stripEl.querySelectorAll("rect.key")].map((r) => Number(r.dataset.midi)); return k.length ? [Math.min(...k), Math.max(...k)] : null; })(),
        lit: litKeys(), draws: kb.draws, held: kb.held(),
      },
      // chord names: the setting, its pref, the view's moments ([q, name]) and the names drawn on the shown pages
      chords: {
        on: S.chords, pref: recall(K.chords), why: S.chordWhy, roman: S.roman, moments: S.P && S.ready ? chordList().map((m) => [m.q, m.name, m.roman]) : [],
        drawn: [...stage.querySelectorAll(".page g.chn text")].map((t) => ({ name: t.textContent, x: Number(t.getAttribute("x")), y: Number(t.getAttribute("y")), sys: [...stage.querySelectorAll(".page g.system")].indexOf(t.closest("g.system")) })),
      },
      peeks: peeks.map(peekInfo),
      peekLog: peekLog.map((x) => ({ ...x })),
      // the fingering (E7): the mode in effect, whether the view shows one, the record's facts, where
      // it came from, how often it was worked out (here, and on this page with the importer's), timings
      fing: {
        mode: fingMode(), pref: shellKeys()?.fingers?.() ?? null, available: fingAvail(), state: F.state, song: F.song,
        alg: F.rec?.alg ?? null, hand: F.rec?.hand ?? null, bpm: F.rec?.bpm ?? null, sig: F.rec?.sig ?? null, at: F.rec?.at ?? null,
        stored: F.from === "stored", from: F.from, ms: F.rec?.ms ?? null, notes: F.counts?.notes ?? 0, moved: F.counts?.moved ?? 0, wide: F.counts?.wide ?? 0,
        computed: F.computed, total: fingStats.computed, last: fingStats.last && { ...fingStats.last }, worker: fingStats.worker, main: fingStats.main,
        t: F.t && { ...F.t }, err: F.err, pose: handPose(), on: F.on,
      },
      audio: ac ? { state: ac.state, stuck: acStuck, session: navigator.audioSession?.type ?? null, rate: ac.sampleRate, base: ac.baseLatency ?? null, out: ac.outputLatency ?? null, piano: !!pianoNow(ac), gate: !!gate, gatesCut } : null,
      awake: { on: !!awake.src, same: !!awake.src && awake.a === ac, idle: awake.src ? Math.round(performance.now() - awake.at) : null, ms: AWAKE },
      offer: { shown: !offerEl.hidden, to: offerTo, days: S.st.days ? { ...S.st.days } : null },
      pdf: {
        has: pdf.has, on: pdf.on, busy: pdf.busy, shown: pdf.shown, page: pdf.page, pages: pdf.pages, spread: pdf.spread, drawn: pdf.drawn, lib: pdfLibFails,
        canvas: pdf.canvas?.isConnected ? [pdf.canvas.width, pdf.canvas.height] : null,
        z: pdf.z, tx: pdf.tx, ty: pdf.ty, fit: pdf.fit ? { bw: pdf.fit.bw, bh: pdf.fit.bh, x0: pdf.fit.x0, list: pdf.fit.list.slice(), boxes: pdf.fit.boxes.map((b) => ({ p: b.p, x: b.x, w: b.w, h: b.h })) } : null,
        focus: pdf.focus ? { page: pdf.focus.page, rects: pdf.focus.rects.map((r) => ({ ...r })) } : null,
        borders: pdf.borders.map((b) => { const r = b.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }),
        detail: pdf.detail?.isConnected ? { z: pdf.dz, w: pdf.detail.width, h: pdf.detail.height, ...pdf.dbox } : null,
        map: pmap && pmap.id === S.song ? { how: pmap.how, pages: pmap.pages, sheets: pmap.layout?.sheets ?? null, bars: pmap.idx.length, matched: pmap.idx.filter((j) => j >= 0).length } : null,
        bar: pdfBar.hidden ? null : { focus: !pdfFocusBtn.hidden, again: !pdfAgainBtn.hidden, label: pdfAgainBtn.textContent.trim() },
      },
      wake: { held: !!wake && !wake.released, requests: wakeRequests },
      // bookmarks (E6): the record's, the selection's, the tabs drawn (client px), 🔖's and the list's state
      marks: {
        list: marksList().map((m) => JSON.parse(JSON.stringify(m))), sel: markOf()?.id ?? null,
        tabs: [...stage.querySelectorAll(".page .mtab")].map((t) => { const r = t.getBoundingClientRect(), i = t.firstChild.getBoundingClientRect(); return { id: t.dataset.id, page: Number(t.closest(".page").dataset.page), on: t.hasAttribute("data-on"), rect: [r.left, r.top, r.width, r.height], ribbon: [i.left, i.top, i.width, i.height] }; }),
        button: { shown: !selMarkBtn.hidden && !selbar.hidden, pressed: selMarkBtn.getAttribute("aria-pressed") === "true", armed: selMarkBtn.hasAttribute("data-arm"), label: selMarkBtn.getAttribute("aria-label") },
        listBtn: { shown: !marksBtn.hidden, disabled: marksBtn.disabled },
        open: !markList.hidden, sheet: markList.hasAttribute("data-sheet"),
        rect: markList.hidden ? null : (() => { const r = markList.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })(),
        rows: [...markList.querySelectorAll(".mrow")].map((r) => ({ id: r.dataset.id, label: r.querySelector("input").value, placeholder: r.querySelector("input").placeholder, age: r.querySelector(".mage").textContent, on: r.hasAttribute("data-on"), del: r.querySelector(".mdel").textContent })),
      },
      playback: playDebug(),
      t: { ...S.t },
    },
  };
};

// ---------------------------------------------------------------------------
// Edit (v146): a song made here (composer.js: its text kept in its MusicXML) written in place — the
// editor strip over the music (scoreedit.js), the Score drawn again from the text as it changes
// (prepare → the view → Verovio, the place kept), saved into the song (the same id: Sing, sync and
// assistants see it) a moment after the last change. A new song (the shell's Songs → + Add → New)
// opens here in edit mode (sessionStorage EDIT_KEY = its id).

const EDIT_KEY = "resonate.play.edit";
// (put away while editing: saved now, and edit mode kept for the reload iOS may make of this tab)
function keepEdit() {
  if (!ED) return;
  if (ED.saveT) { clearTimeout(ED.saveT); ED.saveT = 0; saveEdit(ED); }
  try { sessionStorage.setItem(EDIT_KEY, ED.id); localStorage.setItem(EDIT_KEY, JSON.stringify({ id: ED.id, at: Date.now() })); } catch {}
}
document.addEventListener("visibilitychange", () => { if (document.hidden) keepEdit(); });
addEventListener("pagehide", keepEdit);
const editBtn = $("edit") || document.createElement("button");
let ED = null; // { id, ed, src, drawT, saveT, xml }
editBtn.addEventListener("click", () => (ED ? endEdit() : startEdit()));
function startEdit() {
  if (ED || !S.comp || !S.song) return;
  stopPlay();
  ED = { id: S.song, src: { ...S.comp, title: S.comp.title || S.title }, drawT: 0, saveT: 0, xml: S.written };
  ED.ed = mountEditor(stage, { src: ED.src, onChange: editChanged, onPreview: previewEdit, onDone: () => endEdit(),
    // (v205) recording a melody: the shell's tuner gives its mic up, Sing stops, nothing of ours sounds
    onRecord: (on) => { if (on) { window.resonatePlay?.beforeSound?.(); stopPlay(); clearPeek(true); } } });
  // (v172: a view kept for this song — Melody, say — stays across a reload; only a song with none
  // opens on the full score)
  ED.viewPicked = !!S.st?.view && S.st.view !== "score";
  ED.ed.built(buildScore(ED.src));
  // (a new song's bars of rests, or text typed by hand made whole bars: drawn, kept)
  if (ED.ed.filled) { ED.src = ED.ed.src(); redrawEdit(ED); }
  else if (!ED.viewPicked && "score" in (S.P?.views || {}) && S.view !== "score") { S.view = "score"; viewMenu(); loadView(++S.gen); }
  editBtn.setAttribute("aria-pressed", "true");
  document.documentElement.toggleAttribute("data-editing", true);
  sized(true);
}
function endEdit() {
  if (!ED) return;
  try { sessionStorage.removeItem(EDIT_KEY); localStorage.removeItem(EDIT_KEY); } catch {}
  const E = ED;
  clearTimeout(E.drawT);
  if (E.saveT) { clearTimeout(E.saveT); saveEdit(E); }
  E.ed.destroy();
  ED = null;
  editBtn.setAttribute("aria-pressed", "false");
  document.documentElement.toggleAttribute("data-editing", false);
  if (S.song) sized(true);
}
function editChanged(src, draw = true, uids = null) {
  const E = ED;
  if (!E) return;
  E.src = src;
  if (uids) E.uids = JSON.parse(JSON.stringify(uids));
  clearTimeout(E.drawT);
  E.drawT = setTimeout(() => { if (ED === E) redrawEdit(E); }, draw ? 200 : 600);
}
// A drag in the editor: the music drawn as it would be if let go now (src), or as it is (null) —
// nothing saved, the editor's ids left as they are. One drawing at a time, the newest next.
function previewEdit(src, uids = null, hot = null) {
  const E = ED;
  if (!E) return;
  if (src) { const r = buildScore(src); E.prev = { xml: r.xml, ids: r.ids, uids, hot }; }
  else E.prev = { xml: E.xml, ids: E.ids, uids: E.uids };
  if (E.prevBusy) return;
  E.prevBusy = true;
  (async () => {
    try {
      while (E.prev && ED === E) { const p = E.prev; E.prev = null; await showEdit(E, p.xml, false, p); }
    } finally { E.prevBusy = false; }
  })();
}
async function redrawEdit(E) {
  const r = buildScore(E.src);
  E.ed.built(r);
  E.xml = r.xml;
  E.ids = r.ids;
  E.uids = JSON.parse(JSON.stringify(E.ed.uids() || {}));
  E.prev = null;
  clearTimeout(E.saveT);
  E.saveT = setTimeout(() => saveEdit(E), 1200);
  if (S.song !== E.id) return;
  S.comp = E.src;
  S.title = E.src.title || S.title;
  return showEdit(E, r.xml, true, { ids: r.ids, uids: E.uids });
}
// (v166) the notes slide from where they were: each drawn note / rest keyed by its event's uid
const flipKey = (id, v, uids) => { const u = v && v.k >= 0 ? uids?.[v.part]?.[v.k] : null; return u == null ? null : `${v.part}:${u}:${id.replace(/^c[vrl]\d+/, "")}`; };
function flipEls(info) {
  const out = new Map();
  if (!info?.ids) return out;
  for (const [id, v] of info.ids) {
    if (v.fill) continue;
    const k = flipKey(id, v, info.uids);
    if (!k) continue;
    const n = document.getElementById(id);
    if (!n || !stage.contains(n)) continue;
    const el = n.closest("g.chord") || n;
    if ([...out.values()].includes(el)) continue;
    out.set(k, el);
  }
  return out;
}
async function showEdit(E, xml, pickView = false, info = null) {
  if (S.song !== E.id) return;
  const before = new Map();
  if (info && E.drawn && !matchMedia("(prefers-reduced-motion: reduce)").matches) for (const [k, el] of flipEls(E.drawn)) before.set(k, el.getBoundingClientRect());
  const gen = ++S.gen;
  clearPeek();
  stopPlay();
  S.written = xml;
  S.unf = null;
  S.wkey = writtenKey(xml);
  S.xml = keyed(xml, S.song);
  S.T = S.Tid = S.qs = S.sel = null;
  S.sing = undefined;
  try { S.P = prepare(S.xml); } catch (err) { console.warn("edit prepare", err); return; }
  S.built = new Map();
  const views = S.P.views;
  // (the full score once it has one — the voice came — unless a view was chosen by hand)
  if (!(S.view in views) || (pickView && !ED?.viewPicked && "score" in views)) S.view = "score" in views ? "score" : "both" in views ? "both" : Object.keys(views)[0];
  viewMenu();
  if (pickView) fingReset(S.song); // (a preview: the fingering stays the song's as kept)
  E.drawn = info;
  await loadView(gen);
  if (gen !== S.gen || !before.size) return;
  for (const [k, el] of flipEls(info)) {
    const a = before.get(k);
    if (!a) continue;
    const b = el.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    const sc = el.getScreenCTM?.()?.a || 1;
    el.animate([{ transform: `translate(${dx / sc}px, ${dy / sc}px)` }, { transform: "translate(0px, 0px)" }], { duration: 220, easing: "cubic-bezier(.2,.7,.2,1)" });
  }
}
async function saveEdit(E) {
  clearTimeout(E.saveT);
  E.saveT = 0;
  if (!E.xml || spaceChanged()) return;
  try {
    const song = await lib.replaceSong(E.id, E.xml, { title: String(E.src.title || "").trim() || "Untitled" });
    if (!song) return;
    if (S.song === E.id) S.rev = song.rev ?? null;
    window.dispatchEvent(new CustomEvent("resonate:remote", { detail: { replaced: new Set([E.id]), songs: true, local: true } }));
  } catch (err) { console.warn("edit save", err); }
}
addEventListener("pagehide", () => { if (ED?.saveT) saveEdit(ED); });
