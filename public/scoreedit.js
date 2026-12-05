// The Score's edit mode (v146; v147: select → change, under the music; v162: drag and drop — the
// joystick of v150 gone: a note dragged on the music or by its paddle, lengths from the bank). A song
// made here (composer.js keeps its text in its MusicXML) written in place — the Score is the preview,
// drawn again as you write. Every bar is always full: a new song is bars of rests (a rest a beat); a
// rest or a note is tapped on the music to select it, then changed — a piano key gives it that pitch
// (and moves on to the next; two keys held, a chord), the joystick (up / down a step, left / right a
// length; a tap on a side, one), the note dropdown (any note of the part's range, or Rest), the length
// menu (the notes' shapes; shorter: rests fill the rest of it; longer: it takes what follows); a drag
// on the music moves it too. A tap on the selected one, or on the paper, lets it go. The voice's word
// for a selected note is typed beside it. Song holds the name, tempo, time and key, bars, and the
// text (composer.js) as an option.
//
//   const ed = mountEditor(afterEl, { src, onChange(src, draw), onDone() })
//   ed.built(result)        // buildScore's result for the text shown: ids → events
//   ed.pick(ids | null)     // a note / rest tapped on the music (null: the paper — let go)
//   ed.isSel(ids)           // is that the one selected?
//   ed.restAt(x, y, root)   // the ids of a rest under a tap (notes are found by the page)
//   ed.nudge(steps)         // move the selected note by staff steps
//   ed.stepLength(dir)      // the next shorter / longer length
//   ed.key(midi, held)      // a key pressed (held: keys already down)
//   ed.decorate(root)       // the selection coloured in the drawn music
//   ed.destroy()

import {
  parseLyrics, lyricsText, partEvents, partText, totalOf, setLength, padParts, dropBar, syllableIndex, timeOf,
  spell, stepTo, posOf, pitchOfStep, durLetter, START_OCTAVE, placeEvent, eventAt, onsetOf,
} from "./composer.js?v=164";

const PARTS = [["voice", "Voice"], ["rh", "R.H."], ["lh", "L.H."]];
const PART_LONG = { voice: "Voice", rh: "Right hand", lh: "Left hand" };
// lengths offered, longest first (divisions: a quarter is 24)
const LENS = [[96, "Whole"], [72, "Dotted half"], [48, "Half"], [36, "Dotted quarter"], [24, "Quarter"], [18, "Dotted 8th"], [12, "8th"], [6, "16th"]];
const PLAIN = [96, 48, 24, 12, 6];
// a length as the note's shape (SVG, currentColor)
function noteIcon(d) {
  const dotted = d === 72 || d === 36 || d === 18, base = dotted ? (d * 2) / 3 : d;
  const hollow = base >= 48, stem = base < 96, flags = base === 12 ? 1 : base <= 6 ? 2 : 0;
  let g = `<ellipse cx="7" cy="22" rx="5" ry="3.5" transform="rotate(-20 7 22)" ${hollow ? 'fill="none" stroke="currentColor" stroke-width="1.8"' : 'fill="currentColor"'}/>`;
  if (stem) g += `<rect x="10.9" y="3" width="1.5" height="19" fill="currentColor"/>`;
  for (let k = 0; k < flags; k++) g += `<path d="M12.4 ${3 + k * 5} c0 4 5 5 4 10 c-0.3 -3.5 -2.5 -5 -4 -5.5z" fill="currentColor"/>`;
  if (dotted) g += `<circle cx="17.5" cy="22" r="1.7" fill="currentColor"/>`;
  return `<svg class="ni" viewBox="0 0 20 28" aria-hidden="true">${g}</svg>`;
}
const restIcon = () => `<svg class="ni" viewBox="0 0 20 28" aria-hidden="true"><path d="M8 4 l5 6 -4 4 5 6 c-3 -1 -6 0 -3 4 c-5 -2 -5 -6 0 -5 l-5 -6 4 -4z" fill="currentColor"/></svg>`;
const SVGNS = "http://www.w3.org/2000/svg";
const KEYS = [];
{
  const MAJ = ["C♭", "G♭", "D♭", "A♭", "E♭", "B♭", "F", "C", "G", "D", "A", "E", "B", "F♯", "C♯"];
  const MIN = ["A♭", "E♭", "B♭", "F", "C", "G", "D", "A", "E", "B", "F♯", "C♯", "G♯", "D♯", "A♯"];
  for (let f = -6; f <= 6; f++) KEYS.push([`${f}:major`, `${MAJ[f + 7]} major`]);
  for (let f = -6; f <= 6; f++) KEYS.push([`${f}:minor`, `${MIN[f + 7]} minor`]);
}
const TIMES = ["4/4", "3/4", "2/4", "2/2", "6/8", "3/8", "9/8", "12/8", "5/4"];
const ACC = { "-2": "𝄫", "-1": "♭", 0: "", 1: "♯", 2: "𝄪" };
const nameOf = (n) => n.step + (ACC[n.alter] ?? "") + n.octave;

const CSS = `
.se { flex: none; display: flex; flex-direction: column; gap: 6px; padding: 6px max(8px, env(safe-area-inset-right)) 6px max(8px, env(safe-area-inset-left)); background: #17163a; border-top: 1px solid rgba(255,255,255,0.14); color: #e8e8f0; font: 14px system-ui, -apple-system, "Segoe UI", sans-serif; }
.se .row { display: flex; flex-wrap: nowrap; gap: 6px; align-items: center; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }
.se .row::-webkit-scrollbar { display: none; }
.se .row > * { flex: none; }
.se .row > .sp { flex: 1 1 0; }
.se .row > .word { flex: 1 1 7.5rem; min-width: 2.5rem; width: auto; }
.se input, .se select, .se button, .se textarea { font: inherit; color: inherit; background: rgba(255,255,255,0.07); border: 1px solid rgba(255,255,255,0.18); border-radius: 10px; }
.se input, .se select { min-height: 40px; padding: 0 8px; }
.se button { min-height: 40px; min-width: 40px; padding: 0 8px; touch-action: manipulation; -webkit-user-select: none; user-select: none; }
.se button:disabled { opacity: 0.35; }
.se button[aria-pressed="true"], .se button[aria-expanded="true"] { background: rgba(166,79,255,0.35); border-color: #a64fff; }
.se .chip { min-width: 64px; font-weight: 700; font-size: 17px; touch-action: none; }
select.chip { touch-action: manipulation; text-align: center; padding: 0 6px; }
.se .chip.len { min-width: 52px; font-weight: 400; }
.se .part { font-size: 12px; color: rgba(232,232,240,0.65); min-width: 3.2em; }
.se .chip.len { display: inline-flex; align-items: center; gap: 4px; }
.se .ni { width: 16px; height: 24px; flex: none; }
.se .lenwrap { position: relative; display: inline-flex; }
.se .lenmenu { position: absolute; bottom: calc(100% + 6px); left: 0; z-index: 6; display: flex; flex-direction: column; gap: 2px; padding: 4px; background: #23224a; border: 1px solid rgba(255,255,255,0.2); border-radius: 12px; box-shadow: 0 8px 24px rgba(0,0,0,0.45); min-width: 10.5rem; }
.se .lenmenu button { display: flex; align-items: center; gap: 8px; justify-content: flex-start; border: 0; background: none; padding: 2px 10px; min-height: 38px; text-align: left; }
.se .lenmenu button[aria-selected="true"] { background: rgba(166,79,255,0.35); }
.se .lenmenu .ni { width: 18px; height: 27px; }
.se .sp { flex: 1 1 0; min-width: 0; }
.se .done { background: #a64fff; border-color: #a64fff; font-weight: 600; }
.se .word { width: 7.5rem; min-width: 5rem; flex: 0 1 7.5rem; }
.se .panel { display: flex; flex-wrap: wrap; gap: 6px; }
.se [hidden] { display: none !important; }
.se .title { flex: 1 1 9rem; min-width: 7rem; font-weight: 600; }
.se .tempo { display: flex; align-items: center; gap: 4px; }
.se .tempo input { width: 4.4rem; }
.se .textp { flex-direction: column; align-items: stretch; }
.se textarea { width: 100%; box-sizing: border-box; min-height: 3.4em; max-height: 8em; padding: 6px 8px; resize: vertical; font-family: ui-monospace, "SF Mono", "Cascadia Code", monospace; font-size: 15px; line-height: 1.45; }
.se .tabs button[aria-selected="true"] { background: rgba(166,79,255,0.35); border-color: #a64fff; }
.se .err { color: #ffb86b; font-size: 12.5px; }
.se .err:empty { display: none; }
.se .help { font-size: 12.5px; color: rgba(232,232,240,0.7); }
.se-floats { position: fixed; left: 0; right: 0; bottom: 120px; z-index: 65; display: flex; justify-content: center; pointer-events: none; padding: 0 8px; }
.se-float { pointer-events: auto; box-sizing: border-box; max-width: min(36rem, calc(100vw - 16px)); padding: 8px; background: rgba(35,34,74,0.97); border: 1px solid rgba(255,255,255,0.2); border-radius: 14px; box-shadow: 0 10px 30px rgba(0,0,0,0.5); color: #e8e8f0; font: 14px system-ui, -apple-system, "Segoe UI", sans-serif; transition: opacity .15s; }
.se-float[hidden] { display: none !important; }
.se-float.panel { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.se-float.textp { flex-direction: column; align-items: stretch; width: min(36rem, calc(100vw - 16px)); }
.se-float input, .se-float select, .se-float button, .se-float textarea { font: inherit; color: inherit; background: rgba(255,255,255,0.07); border: 1px solid rgba(255,255,255,0.18); border-radius: 10px; }
.se-float input, .se-float select { min-height: 40px; padding: 0 8px; }
.se-float button { min-height: 40px; min-width: 40px; padding: 0 8px; touch-action: manipulation; -webkit-user-select: none; user-select: none; }
.se-float button[aria-pressed="true"] { background: rgba(166,79,255,0.35); border-color: #a64fff; }
.se-float .title { flex: 1 1 9rem; min-width: 7rem; font-weight: 600; }
.se-float .tempo { display: flex; align-items: center; gap: 4px; }
.se-float .tempo input { width: 4.4rem; }
.se-float textarea { width: 100%; box-sizing: border-box; min-height: 3.4em; max-height: 8em; padding: 6px 8px; resize: vertical; font-family: ui-monospace, "SF Mono", "Cascadia Code", monospace; font-size: 15px; line-height: 1.45; }
.se-float .tabs { display: flex; gap: 6px; flex-wrap: wrap; }
.se-float .tabs button[aria-selected="true"] { background: rgba(166,79,255,0.35); border-color: #a64fff; }
.se-float .err { color: #ffb86b; font-size: 12.5px; }
.se-float .err:empty { display: none; }
.se-float .help { font-size: 12.5px; color: rgba(232,232,240,0.7); }
.se-float.bank { display: grid; grid-template-columns: repeat(5, 48px); gap: 6px; }
.se-float.bank .bi { min-width: 48px; min-height: 52px; display: inline-flex; align-items: center; justify-content: center; touch-action: none; cursor: grab; padding: 0; }
.se-float.bank .ni { width: 20px; height: 30px; }
.se-floats[data-drag] .se-float { opacity: 0.2; pointer-events: none; }
@media (max-width: 499px) {
  .se { gap: 5px; padding-top: 5px; padding-bottom: 5px; }
  .se .row, .se .panel { gap: 5px; }
  .se button { min-width: 38px; padding: 0 6px; }
  .se .chip { min-width: 54px; }
  .se .part { display: none; }
}
.se .bankb { display: inline-flex; align-items: center; gap: 0; padding: 0 6px; }
.se-ov { position: fixed; left: 0; top: 0; width: 100vw; height: 100vh; pointer-events: none; z-index: 70; overflow: visible; }
.se-ov .tick { stroke: rgba(94,47,184,0.22); stroke-width: 1; }
.se-ov .tick.beat { stroke: rgba(94,47,184,0.5); stroke-width: 1.5; }
.se-ov .band { stroke-width: 1.4; }
.se-ov .band.new { fill: rgba(255,122,26,0.22); stroke: #ff7a1a; }
.se-ov .band.note { fill: rgba(107,75,176,0.18); stroke: #6b4bb0; }
.se-ov .band.rest { fill: rgba(255,255,255,0.25); stroke: rgba(94,47,184,0.65); stroke-dasharray: 4 3; }
.se-ov .ico { color: #5e2fb8; }
.se-ov .ico.new { color: #e2600a; }
.se-ov .ghost { fill: #ff7a1a; stroke: #ff7a1a; stroke-width: 1.5; opacity: 0.9; }
.se-ov .ghost.hollow { fill: rgba(255,255,255,0.6); stroke-width: 2.2; }
.se-ov .ledger { stroke: #ff7a1a; stroke-width: 1.4; }
.se-ov .lab { fill: #e2600a; font: 600 13px system-ui, sans-serif; text-anchor: middle; paint-order: stroke; stroke: #fff; stroke-width: 3px; }
.se-ov .stick { stroke: rgba(255,122,26,0.6); stroke-width: 2; stroke-dasharray: 4 3; }
.se-ov .grip { fill: rgba(255,122,26,0.25); stroke: #ff7a1a; stroke-width: 2; }
.se-ov .float { color: #ff7a1a; }
.se-paddle { position: fixed; left: 0; top: 0; z-index: 60; width: 40px; height: 40px; margin: -20px 0 0 -20px; border-radius: 50%; background: #ff7a1a; box-shadow: 0 2px 8px rgba(0,0,0,0.35); touch-action: none; cursor: grab; }
.se-paddle::before { content: ""; position: absolute; left: 19px; bottom: 100%; width: 2px; height: var(--stick, 0px); background: rgba(255,122,26,0.55); pointer-events: none; }
.se-paddle::after { content: ""; position: absolute; inset: 12px; border-radius: 50%; border: 2px solid rgba(255,255,255,0.85); pointer-events: none; }
.se-paddle[hidden] { display: none; }
#stage .se-gone { opacity: 0.22; }
#stage .se-sel :not(.nn):not(.nn *):not(g.verse):not(g.verse *) { fill: #ff7a1a; stroke: #ff7a1a; }
#stage .se-sel > .nn.nb-f rect { fill: #e2600a; stroke: none; }
#stage .se-sel > .nn.nb-h rect { stroke: #e2600a; fill: #ffe3c7; }
#stage .se-sel > .nn.nb-h text { fill: #e2600a; }
`;

const el = (tag, props = {}, kids = []) => { const e = document.createElement(tag); Object.assign(e, props); for (const k of kids) e.append(k); return e; };
const btn = (text, title, on) => { const b = el("button", { type: "button", textContent: text, title }); b.setAttribute("aria-label", title); if (on) b.addEventListener("click", on); return b; };

export function mountEditor(after, { src: src0, onChange, onDone }) {
  if (!document.getElementById("se-style")) document.head.append(el("style", { id: "se-style", textContent: CSS }));
  const src = { title: "", tempo: 90, time: "4/4", fifths: 0, mode: "major", voice: "", lyrics: "", rh: "", lh: "", ...src0 };
  const E = { sel: null, built: null, last: null, undo: [], panel: null, text: false, tab: "voice" };
  const root = el("section", { className: "se" });
  root.setAttribute("aria-label", "Edit the song");

  // --- the selection row ------------------------------------------------------------------------
  const partL = el("span", { className: "part" });
  const octDn = btn("8↓", "Octave down", () => nudge(-7));
  const octUp = btn("8↑", "Octave up", () => nudge(7));
  const tieB = btn("Tie", "Tie to the next note", () => tie());
  const word = el("input", { className: "word", placeholder: "word", autocomplete: "off", spellcheck: false });
  word.setAttribute("aria-label", "The word sung on this note");
  word.setAttribute("autocapitalize", "off");
  word.setAttribute("autocorrect", "off");
  const starts = el("span", { className: "row" }, PARTS.map(([p, l]) => btn("+ " + l, `Write the ${PART_LONG[p].toLowerCase()}`, () => startIn(p))));
  const undoB = btn("↶", "Undo", () => undo());
  // the bank: note lengths to drag onto the music (a tap: the selected one takes it)
  const bankB = btn("", "Note lengths", () => toggle("bank"));
  bankB.innerHTML = noteIcon(24) + noteIcon(12);
  bankB.className = "bankb";
  bankB.setAttribute("aria-haspopup", "true");
  const bankP = el("div", { className: "se-float bank" });
  for (const [d, t] of [...LENS, [0, "Rest"]]) {
    const b = btn("", t);
    b.className = "bi";
    b.dataset.d = d;
    b.innerHTML = d ? noteIcon(d) : restIcon();
    bankP.append(b);
  }
  const moreB = btn("⚙", "Song: name, tempo, time, key, bars, text", () => toggle("more"));
  const done = btn("Done", "Done editing", () => onDone?.());
  done.className = "done";
  const selBits = [partL, octDn, octUp, tieB, word];
  const row = el("div", { className: "row" }, [...selBits, starts, el("span", { className: "sp" }), bankB, undoB, moreB, done]);
  root.append(row);

  // --- panels -----------------------------------------------------------------------------------
  // the song
  const title = el("input", { className: "title", value: src.title, placeholder: "Title" });
  title.setAttribute("aria-label", "Title");
  const tempo = el("input", { type: "number", min: 20, max: 300, step: 1, value: src.tempo });
  tempo.setAttribute("aria-label", "Tempo, quarter notes a minute");
  const time = el("select", {}, TIMES.map((t) => new Option(t, t)));
  time.setAttribute("aria-label", "Time signature");
  time.value = TIMES.includes(src.time) ? src.time : "4/4";
  const keySel = el("select", {}, KEYS.map(([v, t]) => new Option(t, v)));
  keySel.setAttribute("aria-label", "Key");
  keySel.value = `${src.fifths}:${src.mode}`;
  if (!keySel.value) keySel.value = "0:major";
  title.addEventListener("input", () => { src.title = title.value; change(false); });
  tempo.addEventListener("change", () => { src.tempo = Math.max(20, Math.min(300, Math.round(Number(tempo.value) || 90))); tempo.value = src.tempo; change(); });
  time.addEventListener("change", () => apply(() => { src.time = time.value; }));
  keySel.addEventListener("change", () => { snap(); const [f, m] = keySel.value.split(":"); src.fifths = Number(f); src.mode = m; change(); });
  const textB = btn("Text", "Show the notes as text", () => { E.text = !E.text; textB.setAttribute("aria-pressed", String(E.text)); if (E.text) E.panel = null; show(); });
  textB.setAttribute("aria-pressed", "false");
  const moreP = el("div", { className: "se-float panel" }, [
    title, el("label", { className: "tempo", textContent: "♩ =" }, [tempo]), time, keySel,
    btn("+ Bar", "Add a bar at the end", () => apply((P) => { padParts(P, T().len, T().beat, bars(P) + 1); })),
    btn("− Bar", "Remove the last bar", () => apply((P) => { dropBar(P, T().len); })),
    textB,
  ]);
  // the text (an option)
  const tabs = el("div", { className: "row tabs" });
  const tabBtn = new Map();
  for (const [p, l] of [...PARTS, ["lyrics", "Words"]]) { const b = btn(l, l, () => setTab(p)); b.setAttribute("role", "tab"); tabBtn.set(p, b); tabs.append(b); }
  const ta = el("textarea", { spellcheck: false, autocomplete: "off" });
  ta.setAttribute("autocapitalize", "off");
  ta.setAttribute("autocorrect", "off");
  ta.addEventListener("input", () => { src[E.tab] = ta.value; change(); });
  const err = el("div", { className: "err" });
  const help = el("div", { className: "help" });
  help.innerHTML = `<code>C D E</code> notes (octave nearest the one before; <code>C4</code> = middle C) · <code>#</code> <code>b</code> <code>n</code> · lengths after a note <code>w h q e s</code>, a dot <code>.</code> · <code>r</code> rest · <code>[C E G]h</code> chord · <code>~</code> tie · <code>|</code> bar line. Words: <code>Twin-kle twin-kle</code>, <code>_</code> holds a note.`;
  const textP = el("div", { className: "se-float panel textp" }, [tabs, ta, err, help]);
  // (the bank, the song and the text float over the music: the bar never changes height — v163)
  const floats = el("div", { className: "se-floats" }, [bankP, moreP, textP]);
  after.after(root);
  document.body.append(floats);

  word.addEventListener("input", () => setWord(word.value));
  word.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || (e.key === "Tab" && !e.shiftKey)) { e.preventDefault(); nextSung(1); }
    else if (e.key === "Tab" && e.shiftKey) { e.preventDefault(); nextSung(-1); }
  });

  // --- the model --------------------------------------------------------------------------------
  const T = () => timeOf(src.time);
  const opts = (p) => ({ octave: START_OCTAVE[p] ?? 4, fifths: src.fifths });
  const evsOf = (p) => partEvents(src[p], opts(p));
  const all = () => ({ voice: evsOf("voice"), rh: evsOf("rh"), lh: evsOf("lh") });
  const bars = (P) => Math.ceil(Math.max(...Object.values(P).map(totalOf)) / T().len);
  const cur = () => (E.sel ? evsOf(E.sel.part)[E.sel.i] || null : null);
  function snap() { E.undo.push(JSON.stringify({ src, sel: E.sel })); if (E.undo.length > 100) E.undo.shift(); }
  function undo() {
    const s = E.undo.pop();
    if (!s) return;
    const o = JSON.parse(s);
    Object.assign(src, o.src);
    E.sel = o.sel;
    title.value = src.title; tempo.value = src.tempo; time.value = src.time; keySel.value = `${src.fifths}:${src.mode}`;
    E.last = null;
    change();
    show();
  }
  let quiet = 0;
  function change(draw = true) { if (!quiet) onChange?.({ ...src }, draw); }
  // A change to the parts' events: made, every part padded to whole bars, written back.
  function apply(fn) {
    snap();
    const P = all();
    fn(P);
    padParts(P, T().len, T().beat, 1);
    for (const p of ["voice", "rh", "lh"]) src[p] = partText(P[p], opts(p), T().len);
    change();
    show();
    return P;
  }
  // a new song, or text typed by hand: whole bars of rests (four, at first)
  function fill() {
    const P = all();
    const empty = !Object.values(P).some((e) => e.length);
    const before = ["voice", "rh", "lh"].map((p) => src[p]).join("\n");
    padParts(P, T().len, T().beat, empty ? 4 : 1);
    for (const p of ["voice", "rh", "lh"]) src[p] = partText(P[p], opts(p), T().len);
    return ["voice", "rh", "lh"].map((p) => src[p]).join("\n") !== before;
  }

  // --- actions ----------------------------------------------------------------------------------
  function select(part, i) {
    E.sel = part && i != null && i >= 0 ? { part, i } : null;
    E.last = null;
    if (E.sel) E.tab = part;
    show();
  }
  function startIn(p) {
    const at = () => evsOf(p).findLastIndex((e) => e.kind === "note") + 1;
    if (at() >= evsOf(p).length) apply((P) => padParts(P, T().len, T().beat, bars(P) + 1));
    select(p, at());
  }
  // the next / previous sung note of the voice (for its word)
  function nextSung(d) {
    if (!E.sel) return;
    const evs = evsOf(E.sel.part);
    for (let j = E.sel.i + d; j >= 0 && j < evs.length; j += d) if (syllableIndex(evs, j) != null) { select(E.sel.part, j); word.focus(); word.select(); return; }
  }
  function setNotes(notes, { advance = false } = {}) {
    if (!E.sel) return;
    const { part, i } = E.sel;
    const P = apply((P) => {
      const e = P[part][i];
      if (!e) return;
      if (!notes) { e.kind = "rest"; e.notes = []; e.tie = false; return; }
      e.kind = "note"; e.notes = notes;
      if (advance && i + 1 >= P[part].length) padParts(P, T().len, T().beat, bars(P) + 1);
    });
    if (advance && P[part][i + 1]) { E.sel = { part, i: i + 1 }; show(); }
  }
  // the note the selection is, else the one before it, else the middle of the part's staff
  function refPos() {
    const { part, i } = E.sel, evs = evsOf(part);
    for (let j = i; j >= 0; j--) if (evs[j].kind === "note") return posOf(evs[j].notes[0]);
    return part === "lh" ? 7 * 3 + 1 : 7 * 4 + 4; // (D3 / G4)
  }
  function nudge(steps) {
    const e = cur();
    if (!e || !steps) return;
    if (e.kind !== "note") { setNotes([stepTo(refPos() + steps, src.fifths)]); return; } // (a rest pushed up / down: a note)
    setNotes(e.notes.map((n) => {
      const m = stepTo(posOf(n) + steps, src.fifths);
      return m.midi < 21 || m.midi > 108 ? n : m;
    }));
  }
  function toRest() { const e = cur(); if (e && e.kind === "note") setNotes(null); }
  function tie() {
    const e = cur();
    if (!e || e.kind !== "note") return;
    const { part, i } = E.sel;
    apply((P) => { P[part][i].tie = !P[part][i].tie; });
  }
  function setLen(d) {
    const e = cur();
    if (!e || d === e.dur) return;
    const { part, i } = E.sel;
    apply((P) => setLength(P[part], i, d, T().beat, T().len));
  }
  function stepLength(dir) {
    const e = cur();
    if (!e) return;
    const to = dir > 0 ? PLAIN.filter((d) => d > e.dur).at(-1) : PLAIN.find((d) => d < e.dur);
    if (to) setLen(to);
  }
  // a piano key: the selected note / rest takes it (with keys still held: a chord), then the next
  function key(midi, held = 0) {
    const now = performance.now();
    const L = E.last;
    if (held > 0 && L && now - L.t < 3000) {
      const e = evsOf(L.part)[L.i];
      if (e && e.kind === "note" && !e.notes.some((n) => n.midi === midi)) {
        const sel = E.sel;
        E.sel = { part: L.part, i: L.i };
        setNotes([...e.notes, spell(midi, src.fifths)].sort((a, b) => a.midi - b.midi));
        E.sel = sel;
        E.last = { ...L, t: now };
        show();
      }
      return;
    }
    if (!E.sel) return;
    const { part, i } = E.sel;
    setNotes([spell(midi, src.fifths)], { advance: true });
    E.last = { part, i, t: now };
  }
  function setWord(v) {
    if (!E.sel || E.sel.part !== "voice") return;
    const evs = evsOf("voice"), k = syllableIndex(evs, E.sel.i);
    if (k == null) return;
    const list = parseLyrics(src.lyrics);
    while (list.length <= k) list.push(null);
    const t = v.trim(), cont = /-$/.test(t), text = t.replace(/[\s_-]+/g, "");
    if (!text) list[k] = null;
    else {
      // (the word before going on into this one: this one ends it, or goes on)
      const prev = list[k - 1], into = prev && (prev.syllabic === "begin" || prev.syllabic === "middle");
      list[k] = { text, syllabic: into ? (cont ? "middle" : "end") : cont ? "begin" : "single" };
    }
    while (list.length && list[list.length - 1] == null) list.pop();
    src.lyrics = lyricsText(list);
    change();
  }

  // --- drag and drop (v162) -----------------------------------------------------------------------
  // A note (or a rest: it becomes a note) dragged on the music, by itself or by its paddle (under the
  // staff, so a finger doesn't hide where it goes), or a length dragged from the bank. While it moves:
  // the bar's grid of time drawn through its staff, the note where it would land, and above the staff
  // the bar as it would be — what it splits and the rests it leaves; what it replaces is dimmed. Let go:
  // placed. Over a note a length from the bank changes that note's length; over a rest it's a note.
  const ov = document.createElementNS(SVGNS, "svg");
  ov.classList.add("se-ov");
  ov.setAttribute("aria-hidden", "true");
  const paddle = el("div", { className: "se-paddle" });
  paddle.setAttribute("aria-hidden", "true");
  document.body.append(ov, paddle);
  let D = null; // the drag: { kind, part, from, ev, d, off: {x, y}, geo, touch, plan }
  const clefTop = (part) => {
    if (part === "rh") return 38; // (the top line: F5 in the treble clef, A3 in the bass)
    if (part === "lh") return 26;
    const vn = evsOf("voice").filter((e) => e.kind === "note");
    return (vn.length ? vn.reduce((a, e) => a + e.notes[0].midi, 0) / vn.length : 67) < 55 ? 26 : 38;
  };
  // where everything is drawn: per bar, its staves and where each onset sits
  function geoOf(rootEl) {
    const len = T().len, on = {}, whole = {}, bars = new Map();
    for (const p of ["voice", "rh", "lh"]) { let t = 0; const ev = evsOf(p); whole[p] = ev.map((e) => e.kind === "rest" && e.dur >= len); on[p] = ev.map((e) => { const a = t; t += e.dur; return a; }); }
    for (const st of rootEl.querySelectorAll("g.staff")) {
      let part = null, bar = null;
      const pts = [];
      for (const n of st.querySelectorAll("g.note[id], g.rest[id], g.mRest[id]")) {
        const v = E.built?.ids.get(n.id);
        if (!v || v.k < 0 || on[v.part][v.k] == null) continue;
        part = v.part;
        const t = on[v.part][v.k];
        bar ??= Math.floor(t / len);
        const r = (n.querySelector(".notehead") || n).getBoundingClientRect();
        // (a whole bar's rest is drawn in the bar's middle: it says nothing of where its start is — v163)
        if ((r.width || r.height) && !whole[v.part][v.k] && !n.classList.contains("mRest")) pts.push([t, r.left + r.width / 2]);
      }
      if (!part || bar == null) continue;
      const lines = [...st.children].filter((c) => c.tagName === "path").map((c) => c.getBoundingClientRect()).filter((r) => r.width > 20);
      if (lines.length < 5) continue;
      const top = Math.min(...lines.map((r) => r.top + r.height / 2)), bottom = Math.max(...lines.map((r) => r.top + r.height / 2));
      const left = Math.min(...lines.map((r) => r.left)), right = Math.max(...lines.map((r) => r.right));
      const B = bars.get(bar) || { bar, pts: [], staves: [], right: 0, left: Infinity };
      B.left = Math.min(B.left, left);
      B.pts.push(...pts);
      B.right = Math.max(B.right, right);
      B.staves.push({ part, bar, top, bottom, left, right, sp: (bottom - top) / 4, B });
      bars.set(bar, B);
    }
    for (const B of bars.values()) {
      const m = new Map();
      for (const [t, x] of B.pts) { const a = m.get(t) || [0, 0]; a[0] += x; a[1]++; m.set(t, a); }
      const sp = B.staves[0].sp;
      B.xs = [...m].map(([t, [s, n]]) => [t, s / n]).sort((a, b) => a[0] - b[0]);
      // (nothing drawn at the bar's start — every staff resting the whole bar: a little in from its left)
      if (!B.xs.length || B.xs[0][0] > B.bar * len) B.xs.unshift([B.bar * len, B.xs.length ? Math.min(B.xs[0][1] - sp, B.left + sp * 1.5) : B.left + sp * 1.5]);
      B.xs.push([(B.bar + 1) * len, B.right - sp * 0.9]);
    }
    return { bars, all: [...bars.values()].flatMap((B) => B.staves) };
  }
  const lerp = (pts, v, i, o) => {
    if (v <= pts[0][i]) return pts[0][o];
    for (let k = 1; k < pts.length; k++) if (v <= pts[k][i]) { const [a, b] = [pts[k - 1], pts[k]]; return a[o] + ((v - a[i]) / ((b[i] - a[i]) || 1)) * (b[o] - a[o]); }
    return pts.at(-1)[o];
  };
  const xAt = (B, t) => lerp(B.xs, t, 0, 1);
  const tAt = (B, x) => lerp(B.xs, x, 1, 0);
  const posAt = (S, y) => clefTop(S.part) - Math.round((y - S.top) / (S.sp / 2));
  const yAt = (S, pos) => S.top + (clefTop(S.part) - pos) * (S.sp / 2);
  function staffAt(geo, x, y, part) {
    let best = null;
    for (const S of geo.all) {
      if (part && S.part !== part) continue;
      if (x < S.left - 6 || x > S.right + 6) continue;
      const dist = y < S.top ? S.top - y : y > S.bottom ? y - S.bottom : 0;
      if (dist < S.sp * 9 && (!best || dist < best.dist)) best = { S, dist };
    }
    return best?.S || null;
  }
  // the grid a length snaps to: the largest plain value ≤ it and the beat that divides its own onset
  const gridOf = (d, phase = 0) => {
    const beat = T().beat, unit = beat === 36 ? 12 : beat;
    for (const g of [48, 24, 12, 6, 3]) if (g <= Math.min(d, unit) && phase % g === 0) return g;
    return 3;
  };
  const RANGE_ALL = [21, 108];
  function startDrag(spec, x, y, touch) {
    const rootEl = document.getElementById("stage");
    if (!rootEl || !E.built) return false;
    const geo = geoOf(rootEl);
    if (!geo.all.length) return false;
    if (spec.kind === "move") {
      if (!E.sel) return false;
      const { part, i } = E.sel, evs = evsOf(part), e = evs[i];
      if (!e) return false;
      const t0 = evs.slice(0, i).reduce((a, x) => a + x.dur, 0);
      const B = geo.bars.get(Math.floor(t0 / T().len));
      const S = B?.staves.find((s) => s.part === part);
      if (!S) return false;
      const hx = xAt(B, t0), hy = e.kind === "note" ? yAt(S, posOf(e.notes[0])) : (S.top + S.bottom) / 2;
      D = { kind: "move", part, from: i, e, t0, d: e.dur, off: { x: hx - (spec.ax ?? x), y: hy - (spec.ay ?? y) }, geo, touch, pos0: posAt(S, hy), x0: x, y0: y, axis: null };
      if (e.kind === "note") D.pos0 = posOf(e.notes[0]);
    } else {
      D = { kind: "bank", d: spec.d, rest: !spec.d, off: { x: 0, y: touch ? -64 : -10 }, geo, touch };
    }
    paddle.hidden = true;
    root.dataset.drag = "";
    floats.dataset.drag = "";
    moveDrag(x, y);
    return true;
  }
  // what a drop at (x, y) would do → { part, B, S, t, pos, op(evs) → placed index, ghost }
  function planAt(x, y) {
    // (a note moved: in time or in pitch, not both — the first movement decides, v163)
    if (D.kind === "move") { if (D.axis !== "x") x = D.x0; if (D.axis !== "y") y = D.y0; }
    const px = x + D.off.x, py = y + D.off.y, len = T().len, beat = T().beat, from = D.from, dd = D.d;
    const S = staffAt(D.geo, px, py, D.kind === "move" ? D.part : null);
    if (!S) return { px, py };
    const B = S.B, part = S.part, evs = evsOf(part);
    const raw = Math.max(B.bar * len, Math.min((B.bar + 1) * len - 1, tAt(B, px)));
    if (D.kind === "move") {
      const g = gridOf(D.d, D.t0 % len);
      const t = Math.min((B.bar + 1) * len - g, B.bar * len + Math.round((raw - B.bar * len) / g) * g);
      const pos = Math.max(posOf(spell(RANGE_ALL[0])), Math.min(posOf(spell(RANGE_ALL[1])), posAt(S, py)));
      const delta = pos - (D.e.kind === "note" ? posOf(D.e.notes[0]) : 0);
      const notes = D.e.kind === "note" ? D.e.notes.map((n) => stepTo(posOf(n) + delta, src.fifths)) : [stepTo(pos, src.fifths)];
      const ev = { kind: "note", notes, dur: D.d, tie: false };
      const same = (t === D.t0 && D.e.kind === "note" && delta === 0) || (D.e.kind === "rest" && D.axis !== "y");
      return { px, py, S, B, part, t, pos, notes, d: D.d, same, op: (v) => placeEvent(v, ev, t, beat, from) };
    }
    const k = eventAt(evs, raw), hit = evs[k];
    if (hit && hit.kind === "note" && !D.rest) {
      // a length over a note: that note's length
      const t = onsetOf(evs, k);
      return { px, py, S, B, part, t, pos: posOf(hit.notes[0]), notes: hit.notes, d: D.d, onNote: true, same: hit.dur === D.d, op: (v) => { setLength(v, k, dd, beat, len); return k; } };
    }
    if (hit && hit.kind === "note" && D.rest) {
      const t = onsetOf(evs, k);
      return { px, py, S, B, part, t, rest: true, d: D.d || hit.dur, op: (v) => placeEvent(v, { kind: "rest", notes: [], dur: dd || v[k].dur, tie: false }, t, beat) };
    }
    if (D.rest) return { px, py, S, B, part, t: raw, rest: true, same: true, op: null };
    const g = gridOf(D.d);
    const t = Math.min((B.bar + 1) * len - g, B.bar * len + Math.round((raw - B.bar * len - g / 2 + 0.01) / g) * g);
    const [lo, hi] = RANGE[part] || RANGE_ALL;
    const pos = Math.max(posOf(spell(lo)), Math.min(posOf(spell(hi)), posAt(S, py)));
    const notes = [stepTo(pos, src.fifths)];
    return { px, py, S, B, part, t: Math.max(B.bar * len, t), pos, notes, d: D.d, op: (v) => placeEvent(v, { kind: "note", notes, dur: dd, tie: false }, Math.max(B.bar * len, t), beat) };
  }
  function moveDrag(x, y) {
    if (!D) return;
    D.x = x; D.y = y;
    if (D.kind === "move" && !D.axis) {
      const dx = x - D.x0, dy = y - D.y0;
      if (Math.hypot(dx, dy) > 6) D.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    }
    D.plan = planAt(x, y);
    drawDrag();
  }
  function endDrag(commit) {
    if (!D) return;
    const plan = D.plan, d = D;
    D = null;
    delete root.dataset.drag;
    delete floats.dataset.drag;
    ov.replaceChildren();
    dim(null);
    if (commit && plan?.op && !plan.same) {
      let t = plan.t;
      apply((P) => { const k = plan.op(P[plan.part]); if (k >= 0) t = onsetOf(P[plan.part], k); });
      const evs = evsOf(plan.part), k = eventAt(evs, t);
      select(plan.part, k >= 0 ? k : null);
    } else show();
    void d;
  }
  // the music under the drag: what the drop replaces, dimmed
  let dimmed = [];
  function dim(ks) {
    for (const n of dimmed) n.classList.remove("se-gone");
    dimmed = [];
    if (!ks) return;
    const rootEl = document.getElementById("stage");
    for (const [part, k] of ks) for (const id of idsOf(part, k)) { const n = rootEl && byId(rootEl, id); if (n) { n.classList.add("se-gone"); dimmed.push(n); } }
  }
  const svg = (tag, attrs) => { const n = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  function drawDrag() {
    const P = D.plan, kids = [];
    if (D.touch) {
      // the paddle's stick: from the finger up to the note
      kids.push(svg("line", { x1: D.x, y1: D.y, x2: P.px, y2: P.py, class: "stick" }));
      kids.push(svg("circle", { cx: D.x, cy: D.y, r: 16, class: "grip" }));
    }
    if (!P.S) {
      // off the staves: the length, floating
      const g = svg("g", { class: "float", transform: `translate(${P.px - 10} ${P.py - 22})` });
      g.innerHTML = D.d ? noteIcon(D.d).replace('class="ni"', 'width="20" height="28"') : restIcon().replace('class="ni"', 'width="20" height="28"');
      kids.push(g);
      dim(null);
      ov.replaceChildren(...kids);
      return;
    }
    const { S, B } = P, len = T().len, beat = T().beat, a = B.bar * len, b = a + len, sp = S.sp;
    // the bar's grid of time through its staff (beats stronger)
    const g = gridOf(P.d || beat);
    for (let t = a; t <= b; t += g) {
      const x = xAt(B, t), strong = (t - a) % beat === 0;
      kids.push(svg("line", { x1: x, y1: S.top - sp * 0.6, x2: x, y2: S.bottom + sp * 0.6, class: strong ? "tick beat" : "tick" }));
    }
    // the bar as it would be, on the staff itself: the note placed (orange), what it cuts (purple),
    // the rests it leaves (dashed) — each band with its length's shape under the staff (v163)
    const evs = evsOf(P.part), cl = evs.map((e) => ({ ...e, notes: e.notes.map((n) => ({ ...n })) }));
    const before = cl.slice();
    let placed = -1;
    if (P.op && !P.same) placed = P.op(cl);
    else placed = P.onNote || D.kind === "move" ? eventAt(cl, P.t) : -1;
    const y1 = S.top - sp * 0.9, y2 = S.bottom + sp * 0.9, ih = Math.max(14, sp * 2.2);
    let t = 0;
    cl.forEach((e, k) => {
      const ea = t, eb = t + e.dur;
      t = eb;
      if (eb <= a || ea >= b) return;
      const kept = before.includes(e);
      if (kept && k !== placed) return; // (unchanged: drawn as it is)
      const x1 = xAt(B, Math.max(ea, a)) - sp * 0.6, x2 = (eb >= b ? xAt(B, b) + sp * 0.3 : xAt(B, eb) - sp * 0.6);
      const cls = k === placed ? "band new" : e.kind === "note" ? "band note" : "band rest";
      kids.push(svg("rect", { x: x1, y: y1, width: Math.max(4, x2 - x1), height: y2 - y1, rx: 4, class: cls }));
      const gi = svg("g", { class: k === placed ? "ico new" : "ico", transform: `translate(${x1 + 2} ${y2 + 2})` });
      gi.innerHTML = (e.kind === "note" ? noteIcon(e.dur) : restIcon()).replace('class="ni"', `width="${ih * 20 / 28}" height="${ih}"`);
      kids.push(gi);
    });
    // what the drop replaces: dimmed on the music
    const gone = [];
    evs.forEach((e, k) => { if (!cl.includes(before[k])) gone.push([P.part, k]); });
    dim(P.same ? null : gone);
    // the note where it lands
    if (!P.rest && P.notes) {
      const x = xAt(B, P.t), hollow = (P.d || 0) >= 48;
      for (const n of P.notes) {
        const y = yAt(S, posOf(n));
        // (ledger lines it needs)
        for (let q = posOf(n), top = clefTop(S.part), bot = top - 8; q > top + 1 || q < bot - 1; q += q > top ? -1 : 1) {
          if ((top - q) % 2 === 0) { const ly = yAt(S, q); kids.push(svg("line", { x1: x - sp, y1: ly, x2: x + sp, y2: ly, class: "ledger" })); }
        }
        kids.push(svg("ellipse", { cx: x, cy: y, rx: sp * 0.62, ry: sp * 0.44, transform: `rotate(-20 ${x} ${y})`, class: hollow ? "ghost hollow" : "ghost" }));
      }
      const top = Math.min(...P.notes.map((n) => yAt(S, posOf(n))));
      const lab = svg("text", { x, y: Math.min(top - sp * 1.2, y1 - 4), class: "lab" });
      lab.textContent = P.notes.map(nameOf).join(" ");
      kids.push(lab);
    }
    ov.replaceChildren(...kids);
  }
  // the paddle: under the selected note's staff
  function placePaddle() {
    const n = painted.find((x) => x.isConnected);
    if (!n || D || !E.sel) { paddle.hidden = true; return; }
    const st = n.closest("g.staff");
    const r = (n.querySelector(".notehead") || n).getBoundingClientRect();
    const lines = st ? [...st.children].filter((c) => c.tagName === "path").map((c) => c.getBoundingClientRect()) : [];
    const bottom = Math.max(r.bottom, ...lines.map((l) => l.bottom));
    const x = r.left + r.width / 2, y = bottom + 72;
    if (!r.width || x < 0 || y > innerHeight - 10) { paddle.hidden = true; return; }
    paddle.hidden = false;
    paddle.style.transform = `translate(${x}px, ${y}px)`;
    paddle.style.setProperty("--stick", `${Math.max(0, y - (r.top + r.height / 2) - 18)}px`);
    paddle.dataset.ax = x; paddle.dataset.ay = r.top + r.height / 2;
  }
  {
    let g = null;
    paddle.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      try { paddle.setPointerCapture(e.pointerId); } catch {}
      // (the note follows the paddle, its offset from the finger kept)
      g = { id: e.pointerId };
      startDrag({ kind: "move" }, e.clientX, e.clientY, e.pointerType !== "mouse");
    });
    paddle.addEventListener("pointermove", (e) => { if (g && e.pointerId === g.id) moveDrag(e.clientX, e.clientY); });
    const up = (e) => { if (!g || e.pointerId !== g.id) return; g = null; endDrag(e.type === "pointerup"); };
    paddle.addEventListener("pointerup", up);
    paddle.addEventListener("pointercancel", up);
  }
  // the bank: drag a length out (a tap: the selected note / rest takes it)
  {
    let g = null;
    bankP.addEventListener("pointerdown", (e) => {
      const b = e.target.closest(".bi");
      if (!b) return;
      e.preventDefault();
      try { b.setPointerCapture(e.pointerId); } catch {}
      g = { id: e.pointerId, b, x: e.clientX, y: e.clientY, d: Number(b.dataset.d), on: false };
    });
    bankP.addEventListener("pointermove", (e) => {
      if (!g || e.pointerId !== g.id) return;
      if (!g.on && Math.hypot(e.clientX - g.x, e.clientY - g.y) > 6) g.on = startDrag({ kind: "bank", d: g.d }, e.clientX, e.clientY, e.pointerType !== "mouse");
      if (g.on) moveDrag(e.clientX, e.clientY);
    });
    const up = (e) => {
      if (!g || e.pointerId !== g.id) return;
      const was = g;
      g = null;
      if (was.on) { endDrag(e.type === "pointerup"); return; }
      if (e.type !== "pointerup") return;
      if (!was.d) toRest();
      else setLen(was.d);
    };
    bankP.addEventListener("pointerup", up);
    bankP.addEventListener("pointercancel", up);
    bankP.addEventListener("click", (e) => e.preventDefault());
  }
  const repaddle = () => placePaddle();
  addEventListener("resize", repaddle);
  addEventListener("resize", () => placeFloats());
  addEventListener("scroll", repaddle, true);
  // --- showing ----------------------------------------------------------------------------------
  function toggle(name) { E.panel = E.panel === name ? null : name; show(); }
  function setTab(p) { E.tab = p; showText(); }
  function showText() {
    textP.hidden = !E.text || !!E.panel;
    if (!E.text) return;
    for (const [k, b] of tabBtn) b.setAttribute("aria-selected", String(k === E.tab));
    if (document.activeElement !== ta) ta.value = src[E.tab] || "";
    const errs = (E.built?.errors || []).filter((x) => x.part === E.tab).map((x) => x.text);
    err.textContent = errs.length ? `Not read: ${errs.slice(0, 6).join("  ")}` : "";
  }
  const RANGE = { voice: [48, 84], rh: [48, 96], lh: [24, 72] };
  function show() {
    const e = cur();
    if (E.sel && !e) E.sel = null;
    const on = !!E.sel;
    for (const b of selBits) b.hidden = !on;
    starts.hidden = on;
    if (on) {
      const { part, i } = E.sel, evs = evsOf(part);
      partL.textContent = PARTS.find((p) => p[0] === part)[1];
      const note = e.kind === "note";
      octDn.disabled = octUp.disabled = !note;
      tieB.disabled = !note;
      tieB.setAttribute("aria-pressed", String(note && !!e.tie));
      const k = part === "voice" ? syllableIndex(evs, i) : null;
      word.hidden = k == null;
      if (k != null && document.activeElement !== word) {
        const s = parseLyrics(src.lyrics)[k];
        word.value = s ? s.text + (s.syllabic === "begin" || s.syllabic === "middle" ? "-" : "") : "";
      }
    }
    for (const b of bankP.children) b.setAttribute("aria-pressed", String(!!(on && Number(b.dataset.d) === (cur()?.kind === "rest" ? 0 : cur()?.dur))));
    moreP.hidden = E.panel !== "more";
    bankP.hidden = E.panel !== "bank";
    bankB.setAttribute("aria-expanded", String(E.panel === "bank"));
    moreB.setAttribute("aria-expanded", String(E.panel === "more"));
    undoB.disabled = !E.undo.length;
    showText();
    placeFloats();
    paintSel();
  }
  // the floating panels: over the music, just above the bar
  function placeFloats() {
    const r = root.getBoundingClientRect();
    floats.style.bottom = `${Math.max(8, innerHeight - r.top + 8)}px`;
  }

  // --- the music ----------------------------------------------------------------------------------
  const idsOf = (part, i) => {
    const out = [];
    if (E.built) for (const [id, v] of E.built.ids) if (v.part === part && v.k === i) out.push(id);
    return out;
  };
  const byId = (rootEl, id) => rootEl.querySelector(`[id="${String(id).replace(/"/g, '\\"')}"]`);
  let painted = [];
  function paintSel(rootEl = document.getElementById("stage")) {
    for (const n of painted) n.classList.remove("se-sel");
    painted = [];
    if (!rootEl || !E.sel) { placePaddle(); return; }
    for (const id of idsOf(E.sel.part, E.sel.i)) {
      const n = byId(rootEl, id);
      if (n) { n.classList.add("se-sel"); painted.push(n); }
    }
    placePaddle();
  }
  function pick(ids) {
    if (ids && E.built) for (const id of ids) {
      const v = E.built.ids.get(id);
      if (v && v.k >= 0) { select(v.part, v.k); return; }
    }
    select(null);
  }
  const isSel = (ids) => !!(E.sel && ids && E.built && ids.some((id) => { const v = E.built.ids.get(id); return v && v.part === E.sel.part && v.k === E.sel.i; }));
  function restAt(x, y, rootEl) {
    if (!E.built || !rootEl) return null;
    let best = null;
    for (const [id, v] of E.built.ids) {
      if (v.k < 0) continue;
      const n = byId(rootEl, id);
      if (!n || !(n.classList.contains("rest") || n.classList.contains("mRest"))) continue;
      const r = n.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      const d = Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2));
      if (d <= Math.max(26, r.height * 0.8) && (!best || d < best.d)) best = { id, d };
    }
    return best ? [best.id] : null;
  }
  function built(r) { E.built = r; show(); }

  // a tap outside a floating panel (and its button) closes it; on the music it only closes it
  const outside = (e) => {
    if (E.panel !== "more" || D) return; // (the bank stays open: a palette while notes are picked)
    if (floats.contains(e.target) || bankB.contains(e.target) || moreB.contains(e.target)) return;
    E.panel = null; show();
  };
  document.addEventListener("pointerdown", outside, true);
  const filled = fill();
  show();
  return {
    el: root,
    built, pick, isSel, restAt, nudge, stepLength, key,
    filled, // (the bars were filled with rests on opening: the caller draws them)
    selected: () => (E.sel ? { ...E.sel } : null),
    decorate: (rootEl) => paintSel(rootEl),
    src: () => ({ ...src }),
    dragStart: (spec, x, y, pointerType) => startDrag(spec, x, y, pointerType !== "mouse"),
    dragMove: (x, y) => moveDrag(x, y),
    dragEnd: (commit) => endDrag(commit),
    dragging: () => !!D,
    destroy() { endDrag(false); ov.remove(); paddle.remove(); floats.remove(); removeEventListener("resize", repaddle); removeEventListener("scroll", repaddle, true); document.removeEventListener("pointerdown", outside, true); for (const n of painted) n.classList.remove("se-sel"); root.remove(); },
  };
}
