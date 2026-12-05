// The Score's edit mode (v146; v147: select → change, under the music; v150: the joystick). A song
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
  spell, stepTo, posOf, pitchOfStep, durLetter, START_OCTAVE,
} from "./composer.js?v=161";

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
.se .row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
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
.se .joy { position: relative; flex: none; width: 56px; height: 56px; border-radius: 50%; background: radial-gradient(circle, rgba(255,255,255,0.05), rgba(255,255,255,0.12)); border: 1px solid rgba(255,255,255,0.22); touch-action: none; -webkit-user-select: none; user-select: none; cursor: grab; }
.se .joy .knob { position: absolute; left: 50%; top: 50%; width: 24px; height: 24px; margin: -12px 0 0 -12px; border-radius: 50%; background: #a64fff; box-shadow: 0 2px 6px rgba(0,0,0,0.45); transition: transform 0.18s cubic-bezier(.3,1.6,.5,1); pointer-events: none; }
.se .joy[data-on] .knob { transition: none; background: #ff7a1a; }
.se .joy .ar { position: absolute; font-size: 10px; line-height: 1; color: rgba(232,232,240,0.55); pointer-events: none; }
.se .joy .u { top: 3px; left: 50%; transform: translateX(-50%); }
.se .joy .d { bottom: 3px; left: 50%; transform: translateX(-50%); }
.se .joy .l { left: 4px; top: 50%; transform: translateY(-50%); }
.se .joy .r { right: 4px; top: 50%; transform: translateY(-50%); }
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
@media (max-width: 499px) {
  .se { gap: 5px; padding-top: 5px; padding-bottom: 5px; }
  .se .row, .se .panel { gap: 5px; }
  .se button { min-width: 38px; padding: 0 6px; }
  .se .chip { min-width: 54px; }
  .se .part { display: none; }
}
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
  const pitchB = el("select", { className: "chip" });
  pitchB.setAttribute("aria-label", "Note");
  pitchB.addEventListener("change", () => {
    const v = pitchB.value;
    if (v === "r") toRest();
    else if (v !== "") setNotes([spell(Number(v), src.fifths)]);
  });
  // the length: a menu of note shapes (a native <select> can't draw them)
  const lenB = btn("", "Length", () => toggle("len"));
  lenB.className = "chip len";
  lenB.setAttribute("aria-haspopup", "listbox");
  const lenM = el("div", { className: "lenmenu", role: "listbox" });
  lenM.setAttribute("aria-label", "Length");
  for (const [d, t] of LENS) {
    const o = btn("", t, () => { E.panel = null; setLen(d); });
    o.setAttribute("role", "option");
    o.dataset.d = d;
    o.innerHTML = noteIcon(d) + `<span>${t}</span>`;
    lenM.append(o);
  }
  const lenWrap = el("span", { className: "lenwrap" }, [lenB, lenM]);
  // the joystick: up / down = pitch, left / right = length
  const joy = el("div", { className: "joy", tabIndex: 0 });
  joy.setAttribute("role", "group");
  joy.setAttribute("aria-label", "Shape the note: up and down for pitch, left and right for length");
  const knob = el("div", { className: "knob" });
  joy.append(el("span", { className: "ar u", textContent: "▴" }), el("span", { className: "ar d", textContent: "▾" }), el("span", { className: "ar l", textContent: "◂" }), el("span", { className: "ar r", textContent: "▸" }), knob);
  const tieB = btn("Tie", "Tie to the next note", () => tie());
  const word = el("input", { className: "word", placeholder: "word", autocomplete: "off", spellcheck: false });
  word.setAttribute("aria-label", "The word sung on this note");
  word.setAttribute("autocapitalize", "off");
  word.setAttribute("autocorrect", "off");
  const starts = el("span", { className: "row" }, PARTS.map(([p, l]) => btn("+ " + l, `Write the ${PART_LONG[p].toLowerCase()}`, () => startIn(p))));
  const undoB = btn("Undo", "Undo", () => undo());
  const moreB = btn("Song", "Song: name, tempo, time, key, bars, text", () => toggle("more"));
  const done = btn("Done", "Done editing", () => onDone?.());
  done.className = "done";
  const selBits = [partL, joy, pitchB, lenWrap, tieB, word];
  const row = el("div", { className: "row" }, [...selBits, starts, el("span", { className: "sp" }), undoB, moreB, done]);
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
  const textB = btn("Text", "Show the notes as text", () => { E.text = !E.text; textB.setAttribute("aria-pressed", String(E.text)); showText(); });
  textB.setAttribute("aria-pressed", "false");
  const moreP = el("div", { className: "panel" }, [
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
  const textP = el("div", { className: "panel textp" }, [tabs, ta, err, help]);
  root.append(moreP, textP);
  after.after(root);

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
    apply((P) => setLength(P[part], i, d, T().beat));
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

  // --- the joystick ----------------------------------------------------------------------------
  {
    let g = null;
    const STEP_Y = 16, STEP_X = 34, R = 20;
    const place = (x, y) => { knob.style.transform = `translate(${x}px, ${y}px)`; };
    joy.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      g = { x: e.clientX, y: e.clientY, id: e.pointerId, axis: null, n: 0 };
      try { joy.setPointerCapture(e.pointerId); } catch {}
      joy.dataset.on = "";
    });
    joy.addEventListener("pointermove", (e) => {
      if (!g || e.pointerId !== g.id) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.axis && Math.hypot(dx, dy) > 7) g.axis = Math.abs(dy) >= Math.abs(dx) ? "y" : "x";
      if (g.axis === "y") {
        place(0, Math.max(-R, Math.min(R, dy)));
        const n = Math.trunc(-dy / STEP_Y);
        if (n !== g.n) { nudge(n - g.n); g.n = n; }
      } else if (g.axis === "x") {
        place(Math.max(-R, Math.min(R, dx)), 0);
        const n = Math.trunc(dx / STEP_X);
        if (n !== g.n) { for (let k = Math.abs(n - g.n); k > 0; k--) stepLength(Math.sign(n - g.n)); g.n = n; }
      }
    });
    const end = (e) => {
      if (!g || e.pointerId !== g.id) return;
      if (!g.axis && e.type === "pointerup") {
        // a tap on a side: one step that way
        const r = joy.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
        if (Math.hypot(dx, dy) > 8) { if (Math.abs(dy) >= Math.abs(dx)) nudge(dy < 0 ? 1 : -1); else stepLength(dx > 0 ? 1 : -1); }
      }
      g = null;
      delete joy.dataset.on;
      place(0, 0);
    };
    joy.addEventListener("pointerup", end);
    joy.addEventListener("pointercancel", end);
    joy.addEventListener("keydown", (e) => {
      const k = { ArrowUp: () => nudge(1), ArrowDown: () => nudge(-1), ArrowLeft: () => stepLength(-1), ArrowRight: () => stepLength(1) }[e.key];
      if (k) { e.preventDefault(); k(); }
    });
  }

  // --- showing ----------------------------------------------------------------------------------
  function toggle(name) { E.panel = E.panel === name ? null : name; show(); }
  function setTab(p) { E.tab = p; showText(); }
  function showText() {
    textP.hidden = !E.text;
    if (!E.text) return;
    for (const [k, b] of tabBtn) b.setAttribute("aria-selected", String(k === E.tab));
    if (document.activeElement !== ta) ta.value = src[E.tab] || "";
    const errs = (E.built?.errors || []).filter((x) => x.part === E.tab).map((x) => x.text);
    err.textContent = errs.length ? `Not read: ${errs.slice(0, 6).join("  ")}` : "";
  }
  // the note dropdown: Rest, then every note of the part's range, high to low
  const RANGE = { voice: [48, 84], rh: [48, 96], lh: [24, 72] };
  function fillNotes(part, e) {
    const [lo, hi] = RANGE[part] || [36, 96];
    const cur = e.kind === "rest" ? "r" : e.notes.length === 1 ? String(e.notes[0].midi) : "";
    const key = `${part}|${src.fifths}|${cur}|${e.kind === "note" ? e.notes.map(nameOf).join(" ") : ""}`;
    if (pitchB.dataset.k === key) return;
    pitchB.dataset.k = key;
    const o = [new Option("Rest", "r")];
    if (cur === "") { const c = new Option(e.notes.map(nameOf).join(" "), ""); c.disabled = true; o.push(c); }
    const ms = new Set();
    for (let m = hi; m >= lo; m--) ms.add(m);
    if (cur !== "" && cur !== "r") ms.add(Number(cur));
    for (const m of [...ms].sort((a, b) => b - a)) o.push(new Option(nameOf(spell(m, src.fifths)), String(m)));
    pitchB.replaceChildren(...o);
    pitchB.value = cur;
  }
  function show() {
    const e = cur();
    if (E.sel && !e) E.sel = null;
    const on = !!E.sel;
    for (const b of selBits) b.hidden = !on;
    starts.hidden = on;
    if (on) {
      const { part, i } = E.sel, evs = evsOf(part);
      partL.textContent = PARTS.find((p) => p[0] === part)[1];
      fillNotes(part, e);
      lenB.innerHTML = noteIcon(e.dur) + `<span>${(LENS.find(([d]) => d === e.dur) || [0, durLetter(e.dur) || "?"])[1]}</span>`;
      for (const o of lenM.children) o.setAttribute("aria-selected", String(Number(o.dataset.d) === e.dur));
      const note = e.kind === "note";
      tieB.disabled = !note;
      tieB.setAttribute("aria-pressed", String(note && !!e.tie));
      const k = part === "voice" ? syllableIndex(evs, i) : null;
      word.hidden = k == null;
      if (k != null && document.activeElement !== word) {
        const s = parseLyrics(src.lyrics)[k];
        word.value = s ? s.text + (s.syllabic === "begin" || s.syllabic === "middle" ? "-" : "") : "";
      }
    }
    if (!on && E.panel === "len") E.panel = null;
    lenM.hidden = E.panel !== "len";
    lenB.setAttribute("aria-expanded", String(E.panel === "len"));
    moreP.hidden = E.panel !== "more";
    moreB.setAttribute("aria-expanded", String(E.panel === "more"));
    undoB.disabled = !E.undo.length;
    showText();
    paintSel();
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
    if (!rootEl || !E.sel) return;
    for (const id of idsOf(E.sel.part, E.sel.i)) {
      const n = byId(rootEl, id);
      if (n) { n.classList.add("se-sel"); painted.push(n); }
    }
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

  const outside = (e) => { if (E.panel === "len" && !lenWrap.contains(e.target)) { E.panel = null; show(); } };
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
    destroy() { document.removeEventListener("pointerdown", outside, true); for (const n of painted) n.classList.remove("se-sel"); root.remove(); },
  };
}
