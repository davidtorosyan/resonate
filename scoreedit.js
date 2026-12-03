// The Score's edit mode (v146; v147: select → change, under the music). A song made here (composer.js
// keeps its text in its MusicXML) written in place — the Score is the preview, drawn again as you
// write. Every bar is always full: a new song is bars of rests (a rest a beat); a rest or a note is
// tapped on the music to select it, then changed — a piano key gives it that pitch (and moves on to
// the next, so a tune is played in key by key; two keys held, a chord), ▲ ▼ or a drag up / down on
// the music moves it a step, the note chip picks a letter / ♯ ♭ / octave / rest, the length chip a
// length (shorter: rests fill the rest of it; longer: it takes what follows), a drag sideways on the
// music steps the length. A tap on the selected one, or on the paper, lets it go. The voice's word
// for a selected note is typed beside it. The strip sits between the music and the keyboard;
// ⋯ holds the song's name, tempo, time and key, bars, and the text (composer.js) as an option.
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
} from "./composer.js?v=147";

const PARTS = [["voice", "Voice"], ["rh", "R.H."], ["lh", "L.H."]];
const PART_LONG = { voice: "Voice", rh: "Right hand", lh: "Left hand" };
// lengths offered, longest first (divisions: a quarter is 24)
const LENS = [[96, "𝅝", "Whole"], [72, "𝅗𝅥.", "Dotted half"], [48, "𝅗𝅥", "Half"], [36, "♩.", "Dotted quarter"], [24, "♩", "Quarter"], [18, "♪.", "Dotted eighth"], [12, "♪", "Eighth"], [6, "𝅘𝅥𝅯", "Sixteenth"]];
const PLAIN = [96, 48, 24, 12, 6];
const glyphOf = (d) => LENS.find((l) => l[0] === d)?.[1] || (durLetter(d) || "?");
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
.se .chip.len { min-width: 52px; font-size: 21px; font-weight: 400; }
.se .part { font-size: 12px; color: rgba(232,232,240,0.65); min-width: 3.2em; }
.se .hint { color: rgba(232,232,240,0.7); }
.se .sp { flex: 1 1 0; min-width: 0; }
.se .done { background: #a64fff; border-color: #a64fff; font-weight: 600; }
.se .word { width: 7.5rem; min-width: 5rem; flex: 0 1 7.5rem; }
.se .panel { display: flex; flex-wrap: wrap; gap: 6px; }
.se [hidden] { display: none !important; }
.se .lens button { font-size: 20px; }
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
#stage .se-sel, #stage .se-sel * { fill: #ff7a1a !important; stroke: #ff7a1a; color: #ff7a1a; }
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
  const prevB = btn("‹", "Previous", () => step(-1));
  const nextB = btn("›", "Next", () => step(1));
  const pitchB = btn("", "Note — tap to choose, swipe up / down to move", () => toggle("pitch"));
  pitchB.className = "chip";
  const lenB = btn("", "Length — tap to choose, swipe sideways to change", () => toggle("len"));
  lenB.className = "chip len";
  const upB = btn("▲", "Up a step", () => nudge(1));
  const downB = btn("▼", "Down a step", () => nudge(-1));
  const tieB = btn("⁀", "Tie to the next", () => tie());
  const word = el("input", { className: "word", placeholder: "word", autocomplete: "off", spellcheck: false });
  word.setAttribute("aria-label", "The word sung on this note");
  word.setAttribute("autocapitalize", "off");
  word.setAttribute("autocorrect", "off");
  const hint = el("span", { className: "hint", textContent: "Tap a rest or a note — or start in" });
  const starts = el("span", { className: "row" }, PARTS.map(([p, l]) => btn(l, `Start writing the ${PART_LONG[p].toLowerCase()}`, () => startIn(p))));
  const undoB = btn("↶", "Undo", () => undo());
  const moreB = btn("⋯", "Song: name, tempo, time, key, bars, text", () => toggle("more"));
  const done = btn("Done", "Done editing", () => onDone?.());
  done.className = "done";
  const selBits = [partL, prevB, pitchB, lenB, nextB, upB, downB, tieB, word];
  const row = el("div", { className: "row" }, [...selBits, hint, starts, el("span", { className: "sp" }), undoB, moreB, done]);
  root.append(row);
  for (const ch of [pitchB, lenB]) swipe(ch);

  // --- panels -----------------------------------------------------------------------------------
  const pitchP = el("div", { className: "panel" });
  for (const L of "CDEFGAB") pitchP.append(btn(L, L, () => letter(L)));
  pitchP.append(btn("♯", "Sharp", () => accidental(1)), btn("♮", "Natural", () => accidental(0)), btn("♭", "Flat", () => accidental(-1)),
    btn("8va", "Up an octave", () => nudge(7)), btn("8vb", "Down an octave", () => nudge(-7)), btn("𝄽 Rest", "Make it a rest", () => toRest()));
  const lenP = el("div", { className: "panel lens" }, LENS.map(([d, g, t]) => { const b = btn(g, t, () => setLen(d)); b.dataset.d = d; return b; }));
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
  root.append(pitchP, lenP, moreP, textP);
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
  function step(d) {
    if (!E.sel) return;
    const n = evsOf(E.sel.part).length;
    select(E.sel.part, Math.max(0, Math.min(n - 1, E.sel.i + d)));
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
  function letter(L) {
    if (!E.sel) return;
    const l = "CDEFGAB".indexOf(L), ref = refPos();
    const n = stepTo(7 * Math.round((ref - l) / 7) + l, src.fifths);
    const e = cur();
    if (e?.kind === "note" && e.notes.length === 1 && e.notes[0].midi === n.midi) return;
    setNotes([n]);
  }
  function accidental(a) {
    const e = cur();
    if (!e || e.kind !== "note") return;
    setNotes(e.notes.map((n) => pitchOfStep(n.step, a, n.octave)));
  }
  function nudge(steps) {
    const e = cur();
    if (!e || e.kind !== "note" || !steps) return;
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

  // --- swipes on the chips ----------------------------------------------------------------------
  function swipe(b) {
    let g = null;
    b.addEventListener("pointerdown", (e) => { g = { x: e.clientX, y: e.clientY, n: 0, moved: false, id: e.pointerId }; try { b.setPointerCapture(e.pointerId); } catch {} });
    b.addEventListener("pointermove", (e) => {
      if (!g || e.pointerId !== g.id) return;
      if (b === pitchB) {
        const n = Math.trunc((g.y - e.clientY) / 14);
        if (n !== g.n) { nudge(n - g.n); g.n = n; g.moved = true; }
      } else {
        const n = Math.trunc((e.clientX - g.x) / 34);
        if (n !== g.n) { stepLength(Math.sign(n - g.n)); g.n = n; g.moved = true; }
      }
    });
    const end = () => { if (g?.moved) b.addEventListener("click", (c) => { c.stopImmediatePropagation(); c.preventDefault(); }, { once: true, capture: true }); g = null; };
    b.addEventListener("pointerup", end);
    b.addEventListener("pointercancel", () => { g = null; });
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
  function show() {
    const e = cur();
    if (E.sel && !e) E.sel = null;
    const on = !!E.sel;
    for (const b of selBits) b.hidden = !on;
    hint.hidden = starts.hidden = on;
    if (on) {
      const { part, i } = E.sel, evs = evsOf(part);
      partL.textContent = PARTS.find((p) => p[0] === part)[1];
      pitchB.textContent = e.kind === "rest" ? "Rest" : e.notes.map(nameOf).join(" ");
      lenB.textContent = glyphOf(e.dur);
      prevB.disabled = i <= 0; nextB.disabled = i >= evs.length - 1;
      const note = e.kind === "note";
      upB.disabled = downB.disabled = tieB.disabled = !note;
      tieB.setAttribute("aria-pressed", String(note && !!e.tie));
      const k = part === "voice" ? syllableIndex(evs, i) : null;
      word.hidden = k == null;
      if (k != null && document.activeElement !== word) {
        const s = parseLyrics(src.lyrics)[k];
        word.value = s ? s.text + (s.syllabic === "begin" || s.syllabic === "middle" ? "-" : "") : "";
      }
      for (const b of lenP.children) b.setAttribute("aria-pressed", String(Number(b.dataset.d) === e.dur));
    }
    if (!on && (E.panel === "pitch" || E.panel === "len")) E.panel = null;
    pitchP.hidden = E.panel !== "pitch";
    lenP.hidden = E.panel !== "len";
    moreP.hidden = E.panel !== "more";
    pitchB.setAttribute("aria-expanded", String(E.panel === "pitch"));
    lenB.setAttribute("aria-expanded", String(E.panel === "len"));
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

  const filled = fill();
  show();
  return {
    el: root,
    built, pick, isSel, restAt, nudge, stepLength, key,
    filled, // (the bars were filled with rests on opening: the caller draws them)
    selected: () => (E.sel ? { ...E.sel } : null),
    decorate: (rootEl) => paintSel(rootEl),
    src: () => ({ ...src }),
    destroy() { for (const n of painted) n.classList.remove("se-sel"); root.remove(); },
  };
}
