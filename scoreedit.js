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
  insertAt, removeRange, resize, isFill, fillersOf,
} from "./composer.js?v=228";
import { openMic, ANALYSIS_LAG, INPUT_LAG } from "./pitch.js?v=228";
import { playClick } from "./piano.js?v=228";
import { transcribe } from "./hummelody.js?v=228";
import { readInk } from "./inkread.js?v=228";
const PN = ["voice", "rh", "lh"];
const CLIP = "resonate.compose.clip";
const HOLD_MS = 500;

const PARTS = [["voice", "Voice"], ["rh", "R.H."], ["lh", "L.H."]];
// lengths offered, longest first (divisions: a quarter is 24)
const LENS = [[96, "Whole"], [72, "Dotted half"], [48, "Half"], [36, "Dotted quarter"], [24, "Quarter"], [18, "Dotted 8th"], [12, "8th"], [6, "16th"]];
const PLAIN = [96, 48, 24, 12, 6];
// a length as the note's shape (SVG, currentColor)
// a circular arrow, anticlockwise (undo); mirrored for redo
const ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>';
function noteIcon(d) {
  const dotted = d === 72 || d === 36 || d === 18, base = dotted ? (d * 2) / 3 : d;
  const hollow = base >= 48, stem = base < 96, flags = base === 12 ? 1 : base <= 6 ? 2 : 0;
  let g = `<ellipse cx="7" cy="22" rx="5" ry="3.5" transform="rotate(-20 7 22)" ${hollow ? 'fill="none" stroke="currentColor" stroke-width="1.8"' : 'fill="currentColor"'}/>`;
  if (stem) g += `<rect x="10.9" y="3" width="1.5" height="19" fill="currentColor"/>`;
  for (let k = 0; k < flags; k++) g += `<path d="M12.4 ${3 + k * 5} c0 4 5 5 4 10 c-0.3 -3.5 -2.5 -5 -4 -5.5z" fill="currentColor"/>`;
  if (dotted) g += `<circle cx="17.5" cy="22" r="1.7" fill="currentColor"/>`;
  return `<svg class="ni" viewBox="0 0 20 28" aria-hidden="true">${g}</svg>`;
}
// a length as its rest (v169: the bank's Rest toggle shows these)
function restIcon(d = 24) {
  const dotted = d === 72 || d === 36 || d === 18, base = dotted ? (d * 2) / 3 : d;
  const C = 'fill="currentColor"';
  let g;
  if (base >= 96) g = `<path d="M3 9h14" stroke="currentColor" stroke-width="1.4"/><rect x="5" y="9" width="10" height="5" ${C}/>`;
  else if (base >= 48) g = `<path d="M3 16h14" stroke="currentColor" stroke-width="1.4"/><rect x="5" y="11" width="10" height="5" ${C}/>`;
  else if (base >= 24) g = `<path d="M8 4 l5 6 -4 4 5 6 c-3 -1 -6 0 -3 4 c-5 -2 -5 -6 0 -5 l-5 -6 4 -4z" ${C}/>`;
  else {
    const n = base >= 12 ? 1 : 2;
    g = `<path d="M14.5 ${n === 1 ? 8 : 5} L9 ${n === 1 ? 23 : 25}" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>`;
    for (let k = 0; k < n; k++) { const y = (n === 1 ? 8 : 5) + k * 6, x = 14.5 - k * 2.2; g += `<circle cx="${x - 5}" cy="${y + 1}" r="2.3" ${C}/><path d="M${x - 5} ${y + 3} q3 0.6 ${5} -2.4" stroke="currentColor" stroke-width="1.3" fill="none"/>`; }
  }
  if (dotted) g += `<circle cx="18" cy="13" r="1.7" ${C}/>`;
  return `<svg class="ni" viewBox="0 0 20 28" aria-hidden="true">${g}</svg>`;
}
const SVGNS = "http://www.w3.org/2000/svg";
// (v172) the menus' icons: line drawings, currentColor
const ico = (d) => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const IC = {
  select: ico('<rect x="3" y="3" width="14" height="14" rx="2" stroke-dasharray="3 3"/><path d="M13 13l7 3-3 1-1 3z" fill="currentColor"/>'),
  copy: ico('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>'),
  cut: ico('<circle cx="6" cy="18" r="3"/><circle cx="18" cy="18" r="3"/><path d="M8.1 16L19 4M15.9 16L5 4"/>'),
  paste: ico('<rect x="5" y="4" width="14" height="17" rx="2"/><rect x="9" y="2" width="6" height="4" rx="1"/>'),
  del: ico('<path d="M3 6h18M8 6V4h8v2M5 6l1 14h12l1-14M10 10v7M14 10v7"/>'),
  dup: ico('<rect x="9" y="9" width="11" height="11" rx="2"/><rect x="4" y="4" width="11" height="11" rx="2"/><path d="M14.5 12.5v5M12 15h5"/>'),
  lock: ico('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  unlock: ico('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.7-1.5"/>'),
  clear: ico('<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>'),
  tools: ico('<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'),
  up: ico('<path d="M12 20V6M6 12l6-6 6 6"/><text x="19" y="22" font-size="9" stroke="none" fill="currentColor" font-weight="700">8</text>'),
  down: ico('<path d="M12 4v14M6 12l6 6 6-6"/><text x="19" y="9" font-size="9" stroke="none" fill="currentColor" font-weight="700">8</text>'),
  tie: ico('<ellipse cx="6" cy="9" rx="3" ry="2.2" fill="currentColor" stroke="none"/><ellipse cx="18" cy="9" rx="3" ry="2.2" fill="currentColor" stroke="none"/><path d="M5 14c3 4 11 4 14 0"/>'),
  pen: ico('<path d="M4 20l4-1L19 8l-3-3L5 16z"/><path d="M14 7l3 3"/>'),
  gear: ico('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>'),
};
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
.se .recb { display: inline-flex; align-items: center; justify-content: center; gap: 5px; }
.se .recb .dot { width: 14px; height: 14px; border-radius: 50%; background: #ff4d6a; flex: none; }
.se .recb .rl:empty { display: none; }
.se .recb .rl { font-variant-numeric: tabular-nums; min-width: 1.6em; }
.se .recb[data-state="count"] .dot { background: #ffb340; animation: se-rec 0.5s ease-in-out infinite alternate; }
.se .recb[data-state="rec"] { border-color: #ff4d6a; background: rgba(255,77,106,0.2); }
.se .recb[data-state="rec"] .dot { border-radius: 3px; animation: se-rec 0.8s ease-in-out infinite alternate; }
@keyframes se-rec { from { opacity: 1; } to { opacity: 0.45; } }
@media (prefers-reduced-motion: reduce) { .se .recb .dot { animation: none !important; } }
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
.se-float.clipp { display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 8px; touch-action: none; cursor: grab; border-color: #ff7a1a; }
.se-float.clipp .knob { flex: none; width: 34px; height: 34px; border-radius: 50%; background: #ff7a1a; box-shadow: inset 0 0 0 9px #ff7a1a, inset 0 0 0 11px rgba(255,255,255,0.85); }
.se-float.clipp .ics { display: flex; align-items: center; gap: 2px; color: #ffb27a; pointer-events: none; }
.se-float.clipp .ics svg { width: 18px; height: 26px; }
.se-float.clipp .more { font-size: 12px; margin-left: 4px; }
.se-float.clipp .x { min-width: 40px; }
.se-floats[data-drag] .clipp { opacity: 0.25; }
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
.se-float.chords { display: flex; flex-direction: column; gap: 8px; }
.se-float.chords .ch-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.se-float.chords .seg { display: inline-flex; padding: 2px; border-radius: 10px; background: rgba(0,0,0,0.35); }
.se-float.chords .seg button { min-height: 36px; min-width: 64px; padding: 0 12px; border: 0; border-radius: 8px; background: transparent; color: rgba(232,232,240,0.75); font: 600 14px system-ui, -apple-system, "Segoe UI", sans-serif; }
.se-float.chords .seg button[aria-pressed="true"] { background: #7c4dff; color: #fff; }
.se-float.chords .clb { min-height: 40px; display: inline-flex; align-items: center; gap: 4px; padding: 0 8px 0 6px; border-radius: 20px; border: 1.5px solid #ff9f40; background: rgba(255,159,64,0.12); color: #ffd2a6; }
.se-float.chords .clb .ni { width: 18px; height: 27px; }
.se-float.chords .clb small { font-size: 12px; opacity: .8; }
.se-float.chords .cg { display: grid; grid-template-columns: repeat(4, 64px); gap: 6px; }
.se-float.chords .cg[hidden], .se-float.chords .cls[hidden] { display: none; }
.se-float.chords .cls { display: flex; flex-direction: column; gap: 8px; padding: 8px; border-radius: 12px; background: #34336a; border: 1px solid rgba(255,255,255,0.14); color: #e8e8f0; }
.se-float.chords .cls .cls-head { display: flex; align-items: center; gap: 6px; font: 600 14px system-ui, -apple-system, "Segoe UI", sans-serif; }
.se-float.chords .cls .back { min-height: 36px; padding: 0 10px; border-radius: 8px; border: 0; background: rgba(255,255,255,0.1); color: #e8e8f0; font: 600 14px system-ui, -apple-system, "Segoe UI", sans-serif; }
.se-float.chords .cls .grid { display: grid; grid-template-columns: repeat(4, 64px); gap: 6px; }
.se-float.chords .cls .grid button { min-height: 56px; display: inline-flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; padding: 0; border-radius: 10px; border: 1px solid rgba(255,255,255,0.16); background: rgba(255,255,255,0.06); color: #e8e8f0; }
.se-float.chords .cls .grid button .ni { width: 18px; height: 27px; }
.se-float.chords .cls .grid button small { font-size: 10px; color: rgba(232,232,240,0.7); }
.se-float.chords .cls .grid button[aria-pressed="true"] { border: 1.5px solid #ff9f40; background: rgba(255,159,64,0.16); }
.se-float.chords .ci { min-width: 64px; min-height: 52px; display: inline-flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; padding: 0; touch-action: none; cursor: grab; }
.se-float.chords .ci b { font: 600 17px Georgia, "Times New Roman", serif; line-height: 1.1; }
.se-float.chords .ci small { font-size: 12px; color: rgba(232,232,240,0.7); }
.se .chb svg { width: 22px; height: 26px; }
.se .icb { padding: 0; width: 44px; display: inline-flex; align-items: center; justify-content: center; }
.se .lockb[aria-pressed="true"] { color: #ffb27a; }
.se .ic, .se-float .ic { width: 22px; height: 22px; flex: none; }
.se-float.menu { display: flex; flex-direction: row; flex-wrap: nowrap; gap: 2px; padding: 6px; max-width: calc(100vw - 16px); overflow-x: auto; }
.se-float.menu .mi, .se-float.menu .rt { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; border-color: transparent; background: none; min-height: 52px; min-width: 52px; padding: 4px 6px; font-size: 11px; line-height: 1.1; text-align: center; }
.se-float.menu .rt { cursor: pointer; }
.se-float.menu .rt .ic { display: none; }
.se-float.menu .mi:disabled { opacity: 0.35; }
.se-float.menu .sep { width: 1px; align-self: stretch; margin: 4px 2px; background: rgba(255,255,255,0.18); flex: none; }
.se-float .rt .sw { position: relative; width: 44px; height: 26px; flex: none; border-radius: 13px; background: rgba(255,255,255,0.22); transition: background 0.15s; }
.se-float .rt .sw::after { content: ""; position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,0.4); transition: transform 0.15s; }
.se-float .rt[aria-checked="true"] .sw { background: #ff7a1a; }
.se-float .rt[aria-checked="true"] .sw::after { transform: translateX(18px); }
.se-float.bank .rt { grid-column: 1 / -1; display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 0 12px; border-color: transparent; background: none; cursor: pointer; }
.se-float.bank .rt .sw { position: relative; width: 44px; height: 26px; flex: none; border-radius: 13px; background: rgba(255,255,255,0.22); transition: background 0.15s; }
.se-float.bank .rt .sw::after { content: ""; position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,0.4); transition: transform 0.15s; }
.se-float.bank .rt[aria-checked="true"] .sw { background: #ff7a1a; }
.se-float.bank .rt[aria-checked="true"] .sw::after { transform: translateX(18px); }
.se-float.bank .rt .ni { width: 16px; height: 24px; }
@media (prefers-reduced-motion: reduce) { .se-float.bank .rt .sw, .se-float.bank .rt .sw::after { transition: none; } }
.se-floats[data-drag] .se-float { opacity: 0.2; pointer-events: none; }
@media (max-width: 499px) {
  .se { gap: 5px; padding-top: 5px; padding-bottom: 5px; }
  .se .row, .se .panel { gap: 5px; }
  .se button { min-width: 36px; padding: 0 5px; }
  .se .row { gap: 3px; }
  .se .row button.round { width: 36px; height: 36px; min-height: 36px; }
  .se .row > .word { min-width: 1.5rem; }
  .se .chip { min-width: 54px; }
  .se .part { display: none; }
}
.se button.round { border-radius: 50%; width: 40px; height: 40px; padding: 0; display: inline-flex; align-items: center; justify-content: center; }
.se button.round svg { width: 22px; height: 22px; }
.se .bankb { display: inline-flex; align-items: center; gap: 0; padding: 0 6px; }
.se-ov { position: fixed; left: 0; top: 0; width: 100vw; height: 100vh; pointer-events: none; z-index: 70; overflow: visible; }
.se-ov .lab { fill: #e2600a; font: 600 13px system-ui, sans-serif; text-anchor: middle; paint-order: stroke; stroke: #fff; stroke-width: 3px; }
.se-ov .stick { stroke: rgba(255,122,26,0.6); stroke-width: 2; stroke-dasharray: 4 3; }
.se-ov .grip { fill: rgba(255,122,26,0.25); stroke: #ff7a1a; stroke-width: 2; }
.se-ov .float { color: #ff7a1a; }
.se-ov .mag { fill: rgba(255,122,26,0.18); stroke: #ff7a1a; stroke-width: 2.5; }
.se-paddle { position: fixed; left: 0; top: 0; z-index: 60; width: 40px; height: 40px; margin: -20px 0 0 -20px; border-radius: 50%; background: #ff7a1a; box-shadow: 0 2px 8px rgba(0,0,0,0.35); touch-action: none; cursor: grab; }
.se-paddle::before { content: ""; position: absolute; left: 19px; bottom: 100%; width: 2px; height: var(--stick, 0px); background: rgba(255,122,26,0.55); pointer-events: none; }
.se-paddle::after { content: ""; position: absolute; inset: 12px; border-radius: 50%; border: 2px solid rgba(255,255,255,0.85); pointer-events: none; }
.se-paddle[hidden] { display: none; }
#stage .se-gone { opacity: 0.22; }
#stage .se-fill { opacity: 0.28; }
#stage .se-fill.se-sel { opacity: 0.7; }
.se-word { position: fixed; left: 0; top: 0; z-index: 61; width: 6.5em; min-height: 30px; margin-left: -3.25em; padding: 0 6px; box-sizing: border-box; text-align: center; font: 600 15px system-ui, -apple-system, "Segoe UI", sans-serif; color: #1d1b3a; background: #fff; border: 2px solid #a64fff; border-radius: 8px; box-shadow: 0 2px 8px rgba(0,0,0,0.25); outline: none; }
.se-word::placeholder { color: rgba(29,27,58,0.4); font-weight: 400; }
.se-word[hidden] { display: none; }
.se-menu { position: fixed; z-index: 75; display: flex; gap: 4px; padding: 4px; background: #23224a; border: 1px solid rgba(255,255,255,0.22); border-radius: 12px; box-shadow: 0 8px 24px rgba(0,0,0,0.45); font: 14px system-ui, -apple-system, "Segoe UI", sans-serif; transform: translate(-50%, calc(-100% - 14px)); }
.se-menu button { min-height: 40px; padding: 0 12px; color: #e8e8f0; background: none; border: 0; border-radius: 8px; font: inherit; font-weight: 600; touch-action: manipulation; -webkit-user-select: none; user-select: none; }
.se-menu button:active { background: rgba(166,79,255,0.35); }
.se-menu button.del { color: #ff9a8a; }
.se-menu[hidden] { display: none; }
.se-bin { position: fixed; z-index: 71; right: max(16px, env(safe-area-inset-right)); width: 64px; height: 64px; border-radius: 50%; display: flex; align-items: center; justify-content: center; background: rgba(35,34,74,0.92); border: 2px solid rgba(255,255,255,0.25); color: #e8e8f0; box-shadow: 0 6px 18px rgba(0,0,0,0.4); pointer-events: none; transition: transform .12s, background .12s, border-color .12s; }
.se-bin svg { width: 30px; height: 30px; }
.se-bin .lid { transition: transform .12s; transform-origin: 4px 6px; }
.se-bin[data-over] { transform: scale(1.2); background: #c0392b; border-color: #ff9a8a; }
.se-bin[data-over] .lid { transform: rotate(-25deg); }
.se-bin[hidden] { display: none; }
/* (v168) with a selection the bin waits, faint: a tap deletes, a note dragged there too */
.se-bin[data-idle] { pointer-events: auto; cursor: pointer; opacity: 0.75; transform: scale(0.85); }
@keyframes se-pulse { 50% { opacity: 0.45; } }
#stage .se-anchor { animation: se-pulse 1s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) { #stage .se-anchor { animation: none; } }
.se-band { position: fixed; left: 0; top: 0; width: 100vw; height: 100vh; pointer-events: none; z-index: 5; overflow: visible; }
.se-band .b { fill: rgba(255,122,26,0.10); stroke: rgba(255,122,26,0.55); stroke-width: 1.5; }
.se-band .e { fill: #ff7a1a; }
#stage .se-sel :not(.nn):not(.nn *):not(g.verse):not(g.verse *) { fill: #ff7a1a; stroke: #ff7a1a; }
/* (v167) the note in your hand while it's dragged: orange with a glow, apart from the notes already there */
#stage .se-hot :not(.nn):not(.nn *):not(g.verse):not(g.verse *) { fill: #ff6a00; stroke: #ff6a00; }
#stage .se-hot { filter: drop-shadow(0 0 2px #ff8a2a) drop-shadow(0 0 5px rgba(255, 122, 26, 0.7)); }
#stage .se-hot > .nn.nb-f rect { fill: #e2600a; stroke: none; }
#stage .se-hot > .nn.nb-h rect { stroke: #e2600a; fill: #ffe3c7; }
#stage .se-sel > .nn.nb-f rect { fill: #e2600a; stroke: none; }
#stage .se-sel > .nn.nb-h rect { stroke: #e2600a; fill: #ffe3c7; }
#stage .se-sel > .nn.nb-h text { fill: #e2600a; }
.se-ink { position: fixed; left: 0; top: 0; width: 100vw; height: 100vh; pointer-events: none; z-index: 70; overflow: visible; }
.se-ink path { fill: none; stroke: #3b2a8f; stroke-width: 2.6; stroke-linecap: round; stroke-linejoin: round; transition: opacity 0.35s, stroke 0.2s; }
.se-ink .miss { stroke: #b9b2cf; }
.se-ink .gone { opacity: 0; }
.se-ink text { fill: #3b2a8f; font: 600 13px system-ui, sans-serif; text-anchor: middle; paint-order: stroke; stroke: #fff; stroke-width: 3px; transition: opacity 0.35s; }
`;

const el = (tag, props = {}, kids = []) => { const e = document.createElement(tag); Object.assign(e, props); for (const k of kids) e.append(k); return e; };
const btn = (text, title, on) => { const b = el("button", { type: "button", textContent: text, title }); b.setAttribute("aria-label", title); if (on) b.addEventListener("click", on); return b; };

export function mountEditor(after, { src: src0, onChange, onDone, onPreview, onRecord }) {
  if (!document.getElementById("se-style")) document.head.append(el("style", { id: "se-style", textContent: CSS }));
  const src = { title: "", tempo: 90, time: "4/4", fifths: 0, mode: "major", voice: "", lyrics: "", rh: "", lh: "", ...src0 };
  const E = { sel: null, built: null, last: null, undo: [], redo: [], panel: null, text: false, tab: "voice", restMode: false, restMem: {} };
  const root = el("section", { className: "se" });
  root.setAttribute("aria-label", "Edit the song");

  // --- the selection row ------------------------------------------------------------------------
  const partL = el("span", { className: "part" });
  // (v172) a menu's item: its icon and its name
  const item = (ic, label, on) => { const b = btn("", label, on); b.className = "mi"; b.innerHTML = `${ic}<span>${label}</span>`; return b; };
  const octDn = item(IC.down, "Octave down", () => nudge(-7));
  const octUp = item(IC.up, "Octave up", () => nudge(7));
  const tieB = item(IC.tie, "Tie to the next", () => tie());
  tieB.querySelector("span").textContent = "Tie";
  octUp.querySelector("span").textContent = "Octave up";
  octDn.querySelector("span").textContent = "Octave down";
  // (v167) a word is offered only when asked for (or the note has one): this button opens the field
  const wordB = btn("Word", "A word on this note", () => { E.wordOn = true; show(); word.focus(); word.select(); });
  // (v166) the word: on the score, where it's sung — over the selected note's lyric
  const word = el("input", { className: "se-word", placeholder: "word", autocomplete: "off", spellcheck: false, hidden: true });
  word.setAttribute("aria-label", "The word sung on this note");
  word.setAttribute("autocapitalize", "off");
  word.setAttribute("autocorrect", "off");
  // undo / redo: round buttons with circular arrows
  const undoB = btn("", "Undo", () => undo());
  const redoB = btn("", "Redo", () => redo());
  undoB.className = redoB.className = "round";
  undoB.innerHTML = ARROW;
  redoB.innerHTML = ARROW.replace("<svg", '<svg style="transform: scaleX(-1)"');
  // the bank: note lengths to drag onto the music (a tap: the selected one takes it)
  const bankB = btn("", "Note lengths", () => toggle("bank"));
  bankB.innerHTML = noteIcon(24) + noteIcon(12);
  bankB.className = "bankb";
  bankB.setAttribute("aria-haspopup", "true");
  const bankP = el("div", { className: "se-float bank" });
  for (const [d, t] of LENS) {
    const b = btn("", t);
    b.className = "bi";
    b.dataset.d = d;
    b.innerHTML = noteIcon(d);
    bankP.append(b);
  }
  // (v169) Rest: a toggle — on, every length is its rest (dragged in: a rest that long), and the
  // selected notes become rests; off again, they're the notes they were (E.restMem, by uid)
  const restT = btn("", "Rest", () => setRestMode(!E.restMode));
  restT.className = "rt";
  restT.setAttribute("role", "switch");
  restT.setAttribute("aria-checked", "false");
  restT.innerHTML = `<span class="sw" aria-hidden="true"></span>${restIcon(24)}<span>Rest</span>`;
  bankP.append(restT);
  function paintBank() {
    restT.setAttribute("aria-checked", String(!!E.restMode));
    for (const b of bankP.querySelectorAll(".bi[data-d]")) {
      const d = Number(b.dataset.d), t = LENS.find((x) => x[0] === d)[1];
      b.innerHTML = E.restMode ? restIcon(d) : noteIcon(d);
      b.setAttribute("aria-label", E.restMode ? `${t} rest` : t);
    }
  }
  // (v183) the key's triads: dragged onto a hand's staff, a chord (a quarter; its root where it's
  // dropped); a tap: the selected notes of a hand become that chord
  const chordB = btn("", "Chords of the key", () => toggle("chords"));
  chordB.className = "icb chb";
  chordB.innerHTML = '<svg viewBox="0 0 22 26" aria-hidden="true"><g fill="currentColor"><ellipse cx="9" cy="20" rx="4.6" ry="3.3" transform="rotate(-20 9 20)"/><ellipse cx="9" cy="13" rx="4.6" ry="3.3" transform="rotate(-20 9 13)"/><ellipse cx="9" cy="6" rx="4.6" ry="3.3" transform="rotate(-20 9 6)"/></g><path d="M13.2 4.5V22" stroke="currentColor" stroke-width="1.6"/></svg>';
  chordB.setAttribute("aria-haspopup", "true");
  // (v185) the length chords come in with (a quarter at first); v186: a chip of its own that turns the
  // panel to a sheet of lengths (‹ Chords back) — and the set shown: triads or sevenths
  E.chordLen = 24;
  E.chordSet = "3";
  const SHORT = { 96: "1", 72: "½•", 48: "½", 36: "¼•", 24: "¼", 18: "⅛•", 12: "⅛", 6: "1/16" };
  const clB = btn("", "Chord length", () => lenView(true));
  clB.className = "clb";
  clB.setAttribute("aria-haspopup", "true");
  const clS = el("div", { className: "cls" });
  clS.hidden = true;
  const clBack = btn("‹ Chords", "Back to the chords", () => lenView(false));
  clBack.className = "back";
  const clGrid = el("div", { className: "grid" });
  clS.append(el("div", { className: "cls-head" }, [clBack, el("span", { textContent: "Chord length" })]), clGrid);
  for (const [d, t] of LENS) {
    const b = btn("", t, () => { E.chordLen = d; paintLen(); lenView(false); });
    b.dataset.d = d;
    b.innerHTML = `${noteIcon(d)}<small>${t.replace("Dotted ", "dot. ")}</small>`;
    clGrid.append(b);
  }
  function lenView(on) {
    clS.hidden = !on;
    chordG.hidden = on;
    head.hidden = on;
    clB.setAttribute("aria-expanded", String(on));
  }
  function paintLen() {
    clB.innerHTML = `${noteIcon(E.chordLen)}<small>${SHORT[E.chordLen]}</small><span aria-hidden="true">▾</span>`;
    clB.setAttribute("aria-label", `Chord length: ${LENS.find((x) => x[0] === E.chordLen)[1]}`);
    for (const b of clGrid.children) b.setAttribute("aria-pressed", String(Number(b.dataset.d) === E.chordLen));
  }
  const segB = [["3", "Triads"], ["7", "7ths"]].map(([v, t]) => {
    const b = btn(t, t === "7ths" ? "Seventh chords" : "Triads", () => { E.chordSet = v; paintSeg(); paintChords(); });
    b.dataset.set = v;
    return b;
  });
  function paintSeg() { for (const b of segB) b.setAttribute("aria-pressed", String(b.dataset.set === E.chordSet)); }
  const head = el("div", { className: "ch-head" }, [el("div", { className: "seg" }, segB), clB]);
  const chordG = el("div", { className: "cg" });
  paintLen();
  paintSeg();
  const chordP = el("div", { className: "se-float chords" }, [head, clS, chordG]);
  const moreB = btn("⚙", "Song: name, tempo, time, key, bars, text", () => toggle("more"));
  moreB.className = "icb";
  moreB.innerHTML = IC.gear;
  const done = btn("Done", "Done editing", () => onDone?.());
  done.className = "done";
  // (v209) a chord from the chords panel comes in locked — dragged up or down it moves by octaves,
  // its notes together, no note of it picked or changed; this unlocks it (or locks any chord)
  const lockB = btn("", "Lock the chord", () => setLock());
  lockB.className = "icb lockb";
  const selBits = [partL, lockB, wordB];
  // (v172) Select: a menu — drag to select (a drag picks a stretch, a tap extends it, instead of
  // moving a note), copy, cut, paste, delete, clear; the long press's menu is gone
  const selB = btn("", "Select", () => toggle("sel"));
  selB.className = "icb";
  selB.innerHTML = IC.select;
  selB.setAttribute("aria-haspopup", "true");
  const multiT = btn("", "Drag to select", () => { E.multi = !E.multi; if (!E.multi) E.anchor = null; show(); });
  multiT.className = "rt";
  multiT.setAttribute("role", "switch");
  multiT.innerHTML = `<span class="sw" aria-hidden="true"></span>${IC.select}<span>Drag select</span>`;
  // (v178: the menu closes once it's done something — open, it covered the music's lower lines)
  const copyB = item(IC.copy, "Copy", () => { copy(); E.panel = null; show(); });
  const cutB = item(IC.cut, "Cut", () => { if (copy()) { E.panel = null; del(); } });
  // (v178) Paste: the clipboard floats above the bar as a clip with its own knob — dragged onto the
  // music it shows where it lands, let go it's put in there (the owner: "floating notes … I can move
  // around with my paddle and place where I want"; pasting at the selection gave no choice of place)
  const pasteB = item(IC.paste, "Paste", () => { if (clip()?.evs?.length) { E.clipOut = true; E.panel = null; fillClip(); show(); } });
  // (v209) Duplicate: copy, then the clip out at once — dragged where the copy goes
  const dupB = item(IC.dup, "Duplicate", () => { if (copy()) { E.clipOut = true; E.panel = null; fillClip(); show(); } });
  const delB = item(IC.del, "Delete", () => { E.panel = null; del(); });
  const clearB = item(IC.clear, "Clear selection", () => select(null));
  clearB.querySelector("span").textContent = "Clear";
  const selP = el("div", { className: "se-float menu" }, [dupB, copyB, cutB, pasteB, delB, clearB]);
  // (v172) the finer tools: octave, tie — off the bar, in a menu
  const toolsB = btn("", "Tools: octave, tie", () => toggle("tools"));
  toolsB.className = "icb";
  toolsB.innerHTML = IC.tools;
  toolsB.setAttribute("aria-haspopup", "true");
  const toolsP = el("div", { className: "se-float menu" }, [octUp, octDn, tieB]);
  // (v205) ● Record: hum, sing or whistle a tune — a bar of clicks, then it listens; ■ writes what
  // it heard into the voice, on the song's beat, from the selected bar (else bar 1)
  const recB = btn("", "Record a melody: hum or whistle it", () => record());
  recB.className = "icb recb";
  recB.innerHTML = '<span class="dot" aria-hidden="true"></span><span class="rl"></span>';
  // (v227) Draw: a note drawn on the music with the Pencil is read and put in (the "Draw" section)
  const drawB = btn("", "Draw notes with the Pencil", () => setDraw(!E.draw));
  drawB.className = "icb";
  drawB.innerHTML = IC.pen;
  const row = el("div", { className: "row" }, [...selBits, el("span", { className: "sp" }), drawB, recB, selB, bankB, chordB, toolsB, undoB, redoB, moreB, done]);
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
  const clipP = el("div", { className: "se-float clipp", hidden: true });
  const floats = el("div", { className: "se-floats" }, [bankP, chordP, selP, toolsP, moreP, textP, clipP]);
  // the clip: its knob, what it holds (up to 6 icons and how many more), ✕
  function fillClip() {
    const c = clip(), evs = (c?.evs || []).filter((e) => !e.fill);
    const icons = evs.slice(0, 6).map((e) => (e.kind === "rest" ? restIcon(e.dur) : noteIcon(e.dur))).join("");
    clipP.innerHTML = `<span class="knob" aria-hidden="true"></span><span class="ics">${icons}${evs.length > 6 ? `<span class="more">+${evs.length - 6}</span>` : ""}</span><button type="button" class="x" aria-label="Put the clip away">✕</button>`;
    clipP.setAttribute("aria-label", "Pasted notes: drag them onto the music");
  }
  after.after(root);
  // the long press's menu, the bin a drag can drop into
  const menu = el("div", { className: "se-menu", hidden: true });
  menu.setAttribute("role", "menu");
  const bin = el("div", { className: "se-bin", hidden: true });
  bin.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g class="lid"><path d="M3 6h18"/><path d="M8 6V4h8v2"/></g><path d="M5 6l1 14h12l1-14"/><path d="M10 10v7M14 10v7"/></svg>';
  bin.setAttribute("aria-label", "Delete");
  bin.setAttribute("role", "button");
  bin.addEventListener("click", () => { if (bin.dataset.idle != null && !D) del(); });
  document.body.append(floats, word, menu, bin);

  word.addEventListener("input", () => setWord(word.value));
  word.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || (e.key === "Tab" && !e.shiftKey)) { e.preventDefault(); nextSung(1); }
    else if (e.key === "Tab" && e.shiftKey) { e.preventDefault(); nextSung(-1); }
  });

  // --- the model --------------------------------------------------------------------------------
  // (v166) Notes are objects: each event of each part has a uid that follows it through every change
  // (the page animates a note from where it was); the voice's words follow their notes.
  const T = () => timeOf(src.time);
  const opts = (p) => ({ octave: START_OCTAVE[p] ?? 4, fifths: src.fifths });
  const evsOf = (p) => partEvents(src[p], opts(p));
  const all = () => ({ voice: evsOf("voice"), rh: evsOf("rh"), lh: evsOf("lh") });
  const bars = (P) => Math.ceil(Math.max(...Object.values(P).map(totalOf)) / T().len);
  E.uids = {}; E.uidN = 0;
  const uidsOf = (p, evs) => {
    let u = E.uids[p];
    if (!u || u.length !== evs.length) u = E.uids[p] = evs.map(() => ++E.uidN);
    return u;
  };
  // the parts' events, each with its uid (_u) and, in the voice, its syllable (_syl)
  function tagged() {
    const P = all();
    for (const p of PN) { const u = uidsOf(p, P[p]); P[p].forEach((e, k) => { e._u = u[k]; }); }
    const list = parseLyrics(src.lyrics);
    let n = 0;
    P.voice.forEach((e, k) => { const s = syllableIndex(P.voice, k); if (s != null) { e._syl = list[s] ?? null; n = s + 1; } });
    return { P, extra: list.slice(n), list };
  }
  // the parts back into a text (src, or a copy): whole bars, the words in their notes' new order
  function written(T0, into, keepUids) {
    const { P, extra, list } = T0;
    padParts(P, T().len, T().beat, 1);
    for (const p of PN) into[p] = partText(P[p], opts(p), T().len);
    const words = [];
    P.voice.forEach((e, k) => { if (syllableIndex(P.voice, k) != null) words.push(e._syl ?? null); });
    words.push(...extra);
    while (words.length && words[words.length - 1] == null) words.pop();
    const old = list.slice();
    while (old.length && old[old.length - 1] == null) old.pop();
    if (JSON.stringify(words) !== JSON.stringify(old)) into.lyrics = lyricsText(words);
    const uids = {};
    for (const p of PN) uids[p] = P[p].map((e) => (e._u != null && (e._u !== "hot" || !keepUids) ? e._u : keepUids ? ++E.uidN : null));
    if (keepUids) E.uids = uids;
    return uids;
  }
  const cur = () => (E.sel ? evsOf(E.sel.part)[E.sel.i] || null : null);
  const state = () => JSON.stringify({ src, sel: E.sel, uids: E.uids });
  function snap() { E.undo.push(state()); if (E.undo.length > 100) E.undo.shift(); E.redo = []; }
  function undo() { back(E.undo, E.redo); }
  function redo() { back(E.redo, E.undo); }
  function back(from, to) {
    const s = from.pop();
    if (!s) return;
    to.push(state());
    const o = JSON.parse(s);
    Object.assign(src, o.src);
    E.sel = o.sel;
    E.uids = o.uids || {};
    title.value = src.title; tempo.value = src.tempo; time.value = src.time; keySel.value = `${src.fifths}:${src.mode}`;
    E.last = null;
    change();
    show();
  }
  let quiet = 0;
  function change(draw = true) { if (!quiet) onChange?.({ ...src }, draw, E.uids); }
  // A change to the parts' events: made, every part padded to whole bars, written back.
  function apply(fn) {
    E.fresh = null;
    snap();
    const t = tagged();
    fn(t.P);
    written(t, src, true);
    change();
    show();
    return t.P;
  }
  // a new song, or text typed by hand: whole bars of rests (four, at first); a song from before v166
  // (every rest an "r"): its rests are the background
  function fill() {
    const before = PN.map((p) => src[p]).join("\n");
    if (!/(^|\s)[xX]/.test(before)) for (const p of PN) src[p] = fillersOf(src[p]);
    const P = all();
    const empty = !Object.values(P).some((e) => e.length);
    padParts(P, T().len, T().beat, empty ? 4 : 1);
    for (const p of PN) src[p] = partText(P[p], opts(p), T().len);
    return PN.map((p) => src[p]).join("\n") !== before;
  }

  // --- (v205) record a melody --------------------------------------------------------------------
  const REC_MAX_S = 180;
  const recLabel = (t, state) => { recB.querySelector(".rl").textContent = t; recB.dataset.state = state || ""; recB.setAttribute("aria-pressed", String(!!state)); };
  function recFlash(t) { recLabel(t, "said"); clearTimeout(E.recSay); E.recSay = setTimeout(() => { if (!E.rec) recLabel("", ""); }, 1800); }
  async function record() {
    if (E.rec) return recStop(true);
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !navigator.mediaDevices?.getUserMedia) return recFlash("No mic");
    onRecord?.(true);
    const ac = new AC();
    ac.resume().catch(() => {}); // (in the tap: it may start)
    const R = E.rec = { ac, frames: [], nodes: [], gen: (E.recGen = (E.recGen || 0) + 1) };
    // where it goes: the bar of the selected note / rest, else bar 1
    const TT = T();
    const at = E.sel ? onsetOf(evsOf(E.sel.part), E.sel.i) : 0;
    R.bar = Math.floor(at / TT.len) * TT.len;
    recLabel("…", "count");
    let mic;
    try { mic = await openMic({ ac, maxFreq: 2600 }); }
    catch { if (E.rec === R) { E.rec = null; try { ac.close(); } catch {} onRecord?.(false); recFlash("No mic"); } return; }
    if (E.rec !== R) { mic.close(); try { ac.close(); } catch {} return; }
    R.mic = mic;
    const spb = (TT.beat / 24) * (60 / (src.tempo || 90)), per = Math.round(TT.len / TT.beat);
    const lat = (ac.outputLatency || ac.baseLatency || 0) + INPUT_LAG;
    R.down = ac.currentTime + 0.25 + per * spb; // the recording's first downbeat
    R.next = R.down - per * spb; // the next click
    const clicks = () => {
      while (R.next < ac.currentTime + 0.3) {
        const k = Math.round((R.next - R.down) / spb);
        if (R.next >= ac.currentTime - 0.02) playClick(ac, R.next, ((k % per) + per) % per === 0, R.nodes);
        R.next += spb;
      }
    };
    clicks();
    R.clickT = setInterval(clicks, 100);
    R.hide = () => { if (document.hidden) recStop(true); };
    document.addEventListener("visibilitychange", R.hide);
    R.pollT = setInterval(() => {
      const now = ac.currentTime, t = now - ANALYSIS_LAG - lat - R.down;
      const r = mic.read();
      if (t >= -0.3) R.frames.push({ t, midi: r.midi, rms: r.rms });
      if (now < R.down) recLabel(String(Math.ceil((R.down - now) / spb)), "count");
      else {
        R.live = r.midi != null ? r.midi : null;
        // (v207: with its octave as it will be written — a whistle folded down as transcribe does,
        // from the median of what's been heard so far, refreshed every ~0.3 s)
        if (R.live != null && (!R.foldAt || now - R.foldAt > 0.3)) {
          R.foldAt = now;
          const ms = R.frames.filter((f) => f.midi != null).slice(-400).map((f) => f.midi).sort((a, b) => a - b);
          let med = ms[ms.length >> 1] ?? R.live, sh = 0;
          while (med + sh > 79) sh -= 12;
          R.fold = sh;
        }
        recLabel(R.live != null ? nameOf(spell(Math.round(R.live) + (R.fold || 0), src.fifths)) : "", "rec");
        if (t > REC_MAX_S) recStop(true);
      }
    }, 12);
  }
  // keep: write what was heard (else: dropped — the editor closing, the page hidden)
  function recStop(keep) {
    const R = E.rec;
    if (!R) return;
    E.rec = null;
    clearInterval(R.clickT); clearInterval(R.pollT);
    if (R.hide) document.removeEventListener("visibilitychange", R.hide);
    try { R.mic?.close(); } catch {}
    try { R.ac.close(); } catch {}
    onRecord?.(false);
    recLabel("", "");
    if (!keep || !R.mic) return;
    const TT = T();
    const r = transcribe(R.frames, { bpm: src.tempo || 90, len: TT.len });
    if (!r.events.some((e) => e.kind === "note")) return recFlash("No tune heard");
    let first = -1, last = -1;
    const t0 = R.bar + r.at;
    apply((P) => {
      let t = t0;
      for (const e of r.events) {
        const ev = e.kind === "note"
          ? { kind: "note", notes: e.notes.map((n) => spell(n.midi, src.fifths)), dur: e.dur, tie: e.tie }
          : { kind: "rest", notes: [], dur: e.dur, tie: false };
        placeEvent(P.voice, ev, t, TT.beat);
        t += e.dur;
      }
    });
    const evs = evsOf("voice");
    first = eventAt(evs, t0);
    last = eventAt(evs, R.bar + r.end - 1);
    if (first >= 0) select("voice", first, Math.max(first, last));
    show();
  }

  // --- actions ----------------------------------------------------------------------------------
  // the selection: { part, i, j } — events i…j of one part (one: i = j)
  function select(part, i, j = i) {
    E.sel = part && i != null && i >= 0 ? { part, i: Math.min(i, j), j: Math.max(i, j) } : null;
    if (!E.sel) E.multi = false;
    E.last = null;
    E.wordOn = false;
    E.anchor = E.sel ? (E.sel.i === E.sel.j ? E.sel.i : E.anchor) : null;
    if (E.sel) E.tab = part;
    // (v172) the Rest switch says what's selected: a note → off, a rest → on (the background: as it was)
    if (E.sel) {
      const objs = evsOf(part).slice(E.sel.i, E.sel.j + 1).filter((x) => !isFill(x));
      if (objs.length) { E.restMode = objs.every((x) => x.kind === "rest"); paintBank(); }
    }
    closeMenu();
    show();
  }
  const single = () => E.sel && E.sel.i === E.sel.j;
  // (v182) one note of a chord: E.sel.n, its index in the chord's notes (none: the whole chord)
  const oneOf = () => (E.sel && E.sel.n != null && single() ? E.sel.n : null);
  const upOrder = (e) => e.notes.map((_, k) => k).sort((a, b) => posOf(e.notes[a]) - posOf(e.notes[b]));
  // a tap on the selection: on a chord, the next note up (lowest first; past the top, the whole chord
  // again); on one note of a stretch, that note alone; else let go
  // (v186) the note a tap on the selected chord will land on: its index in the chord, or null (all of it)
  function nextOf(ids) {
    const s = E.sel; if (!s || s.j > s.i) return null;
    const e = cur(); if (!e || e.kind !== "note" || e.notes.length < 2 || e.lock) return null;
    const order = upOrder(e), at = s.n == null ? -1 : order.indexOf(s.n);
    return at + 1 < order.length ? order[at + 1] : null;
  }
  function again(ids) {
    const s = E.sel;
    if (!s) return;
    if (s.j > s.i) { pick(ids); return; }
    const e = cur();
    if (e && e.kind === "note" && e.notes.length > 1 && !e.lock) {
      const order = upOrder(e), at = s.n == null ? -1 : order.indexOf(s.n);
      E.sel = { ...s };
      if (at + 1 < order.length) E.sel.n = order[at + 1]; else delete E.sel.n;
      E.last = null;
      closeMenu();
      show();
      return;
    }
    select(null);
  }
  // the one note chosen: its pitch changed (a key, a nudge), another note of the chord not doubled
  function setOne(fn) {
    const n = oneOf(), e = cur();
    if (n == null || !e || e.kind !== "note") return false;
    const to = fn(e.notes[n]);
    if (!to || to.midi < 21 || to.midi > 108 || e.notes.some((x, k) => k !== n && x.midi === to.midi)) return true;
    const { part, i } = E.sel;
    apply((P) => { P[part][i].notes[n] = to; });
    return true;
  }
  // the next / previous sung note of the voice (for its word)
  function nextSung(d) {
    if (!E.sel) return;
    const evs = evsOf(E.sel.part);
    for (let j = E.sel.i + d; j >= 0 && j < evs.length; j += d) if (syllableIndex(evs, j) != null) { select(E.sel.part, j); E.wordOn = true; show(); word.focus(); word.select(); return; }
  }
  function setNotes(notes, { advance = false } = {}) {
    if (!E.sel) return;
    const { part, i } = E.sel;
    const P = apply((P) => {
      const e = P[part][i];
      if (!e) return;
      delete e.fill;
      if (!notes) { e.kind = "rest"; e.notes = []; e.tie = false; return; }
      e.kind = "note"; e.notes = notes;
      if (advance && i + 1 >= P[part].length) padParts(P, T().len, T().beat, bars(P) + 1);
    });
    if (advance && P[part][i + 1]) { E.sel = { part, i: i + 1, j: i + 1 }; show(); }
  }
  // the note the selection is, else the one before it, else the middle of the part's staff
  function refPos() {
    const { part, i } = E.sel, evs = evsOf(part);
    for (let j = i; j >= 0; j--) if (evs[j].kind === "note") return posOf(evs[j].notes[0]);
    return part === "lh" ? 7 * 3 + 1 : 7 * 4 + 4; // (D3 / G4)
  }
  // every note of the selection moved by staff steps (one rest alone pushed up / down: a note)
  function nudge(steps) {
    if (!E.sel || !steps) return;
    if (setOne((x) => stepTo(posOf(x) + steps, src.fifths))) return;
    const { part, i, j } = E.sel, evs = evsOf(part);
    if (i === j && evs[i] && evs[i].kind !== "note") { setNotes([stepTo(refPos() + steps, src.fifths)]); return; }
    if (!evs.slice(i, j + 1).some((e) => e.kind === "note")) return;
    apply((P) => {
      for (let k = i; k <= j; k++) {
        const e = P[part][k];
        if (e.kind === "note") e.notes = e.notes.map((n) => { const m = stepTo(posOf(n) + steps, src.fifths); return m.midi < 21 || m.midi > 108 ? n : m; });
      }
    });
  }
  function toRest() {
    if (!E.sel) return;
    const { part, i, j } = E.sel;
    if (!evsOf(part).slice(i, j + 1).some((e) => e.kind === "note")) return;
    apply((P) => {
      for (let k = i; k <= j; k++) {
        const e = P[part][k];
        if (isFill(e) || e.kind !== "note") continue;
        E.restMem[e._u] = { notes: e.notes, tie: e.tie, syl: e._syl };
        e.kind = "rest"; e.notes = []; e.tie = false;
        if ("_syl" in e) e._syl = null;
      }
    });
  }
  // rests the toggle made, the notes they were again
  function fromRest() {
    if (!E.sel) return;
    const { part, i, j } = E.sel;
    const us = (E.uids[part] || []).slice(i, j + 1);
    if (!evsOf(part).slice(i, j + 1).some((e) => e.kind === "rest" && !isFill(e))) return;
    const fresh = { notes: [stepTo(refPos(), src.fifths)], tie: false };
    apply((P) => {
      for (const e of P[part]) {
        // (a rest the switch made: the note it was; another: a note where the last note was)
        const m = e.kind === "rest" && !isFill(e) && us.includes(e._u) && (E.restMem[e._u] || fresh);
        if (!m) continue;
        e.kind = "note"; e.notes = m.notes.map((n) => ({ ...n })); e.tie = m.tie;
        if (m.syl !== undefined && "_syl" in e) e._syl = m.syl;
        delete E.restMem[e._u];
      }
    });
  }
  // (v183) the key's triads: degree k's root letter, its notes from a staff position, its names
  const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII"];
  const ACCS = { "-2": "𝄫", "-1": "♭", 0: "", 1: "♯", 2: "𝄪" };
  function triads() {
    const f = src.fifths, major = src.mode !== "minor", sev = E.chordSet === "7";
    const t = ((((f * 4) % 7) + 7) % 7 + (major ? 0 : 5)) % 7;
    const list = [];
    const Q3 = { "4,7": ["", "", false], "3,7": ["m", "", true], "3,6": ["°", "°", true], "4,8": ["+", "+", false] };
    const Q7 = { "4,7,11": ["maj7", "maj7", false], "4,7,10": ["7", "7", false], "3,7,10": ["m7", "7", true], "3,6,10": ["m7♭5", "ø7", true], "3,6,9": ["dim7", "°7", true], "3,7,11": ["mMaj7", "(maj7)", true], "4,8,11": ["+maj7", "+maj7", false] };
    const make = (k, raise) => {
      const r = (t + k) % 7;
      const notesAt = (pos) => (sev ? [0, 2, 4, 6] : [0, 2, 4]).map((o) => {
        const n = stepTo(pos + o, f);
        // (harmonic minor's V: its third the raised 7th)
        return raise && o === 2 ? pitchOfStep(n.step, n.alter + 1, n.octave) : n;
      });
      const ns = notesAt(28 + r), iv = ns.slice(1).map((n) => n.midi - ns[0].midi).join(",");
      const [nm, rs, low] = (sev ? Q7 : Q3)[iv] || ["?", "?", false];
      const rn = low ? ROMAN[k].toLowerCase() : ROMAN[k];
      list.push({ k, r, raise, roman: rn + rs, name: ns[0].step + (ACCS[ns[0].alter] ?? "") + nm, notesAt });
    };
    for (let k = 0; k < 7; k++) make(k, false);
    if (!major) make(4, true);
    return list;
  }
  // a triad's root on the letter's position nearest pos
  const triadNear = (c, pos) => { let p = pos - ((((pos - c.r) % 7) + 7) % 7); if (pos - p > 3) p += 7; return c.notesAt(p); };
  let chordKey = "";
  function paintChords() {
    const key = `${src.fifths}:${src.mode}:${E.chordSet}`;
    if (key === chordKey) return;
    chordKey = key;
    chordG.replaceChildren(...triads().map((c, i) => {
      const b = btn("", `${c.roman} · ${c.name}`);
      b.className = "ci";
      b.dataset.c = i;
      b.innerHTML = `<b>${c.roman}</b><small>${c.name}</small>`;
      return b;
    }));
  }
  function setChord(c) {
    if (!E.sel || (E.sel.part !== "rh" && E.sel.part !== "lh")) return;
    const { part, i, j } = E.sel, evs = evsOf(part);
    const objs = [];
    for (let k = i; k <= j; k++) if (!isFill(evs[k]) || i === j) objs.push(k);
    if (!objs.length) return;
    const base = refPos();
    apply((P) => {
      for (const k of objs) {
        const e = P[part][k], pos = e.kind === "note" ? Math.min(...e.notes.map(posOf)) : base;
        delete e.fill;
        e.kind = "note"; e.notes = triadNear(c, pos); e.lock = true;
      }
    });
  }
  function setLock() {
    if (!E.sel) return;
    const { part, i, j } = E.sel, evs = evsOf(part);
    const chords = [];
    for (let k = i; k <= j; k++) if (evs[k]?.kind === "note" && evs[k].notes.length > 1) chords.push(k);
    if (!chords.length) return;
    const to = !chords.every((k) => evs[k].lock);
    apply((P) => { for (const k of chords) { if (to) P[part][k].lock = true; else delete P[part][k].lock; } });
  }
  function setRestMode(on) {
    E.restMode = on;
    paintBank();
    if (on) toRest(); else fromRest();
  }
  function tie() {
    const e = cur();
    if (!e || e.kind !== "note") return;
    const { part, i, j } = E.sel;
    const to = !e.tie;
    apply((P) => { for (let k = i; k <= j; k++) if (P[part][k].kind === "note") P[part][k].tie = to; });
  }
  function setLen(d) {
    const e = cur();
    if (!e) return;
    const { part, i, j } = E.sel;
    if (single() && isFill(e)) { apply((P) => { const x = P[part][i]; delete x.fill; if (E.restMode) { x.kind = "rest"; x.notes = []; } else { x.kind = "note"; x.notes = [stepTo(refPos(), src.fifths)]; } resize(P[part], i, d, T().beat); }); return; }
    // (v168) every note and rest of the selection takes that length (from the last: the ones before keep their place)
    let us = [];
    apply((P) => {
      us = P[part].slice(i, j + 1).filter((x) => !isFill(x)).map((x) => x._u);
      for (const u of [...us].reverse()) { const k = P[part].findIndex((x) => x._u === u); if (k >= 0) resize(P[part], k, d, T().beat); }
    });
    const ks = us.map((u) => E.uids[part]?.indexOf(u)).filter((k) => k >= 0);
    if (ks.length) select(part, Math.min(...ks), Math.max(...ks));
  }
  function stepLength(dir) {
    const e = cur();
    if (!e) return;
    const to = dir > 0 ? PLAIN.filter((d) => d > e.dur).at(-1) : PLAIN.find((d) => d < e.dur);
    if (to) setLen(to);
  }
  // the selection taken out (the notes after it close up behind)
  function del() {
    if (!E.sel) return;
    const { part, i, j } = E.sel;
    if (oneOf() != null && cur()?.notes.length > 1) {
      const n = oneOf();
      apply((P) => { P[part][i].notes.splice(n, 1); });
      select(part, i);
      return;
    }
    const evs = evsOf(part);
    if (evs.slice(i, j + 1).every(isFill)) return;
    let at = 0;
    apply((P) => { at = onsetOf(P[part], i); removeRange(P[part], i, j, T().beat); });
    const k = eventAt(evsOf(part), at);
    select(part, k >= 0 ? k : null);
  }
  // copy: the selection's objects (fillers inside it as fillers), with their words
  function copy() {
    if (!E.sel) return false;
    const { part, i, j } = E.sel;
    const t = tagged();
    const evs = t.P[part].slice(i, j + 1).map((e) => ({ kind: e.kind, notes: e.notes, dur: e.dur, tie: e.tie, ...(e.fill ? { fill: true } : {}), ...(e.lock ? { lock: true } : {}), ...(part === "voice" && e._syl !== undefined ? { syl: e._syl } : {}) }));
    if (!evs.some((e) => !e.fill)) return false;
    try { localStorage.setItem(CLIP, JSON.stringify({ part, evs })); } catch { E.clip = { part, evs }; }
    return true;
  }
  const clip = () => { try { return JSON.parse(localStorage.getItem(CLIP) || "null") || E.clip || null; } catch { return E.clip || null; } };
  // the clipboard put in at t on a part (before what's there: everything after it moves right)
  function paste(part, t) {
    const c = clip();
    if (!c?.evs?.length) return;
    let k = -1, n = c.evs.length;
    apply((P) => {
      const group = c.evs.map((e) => ({ kind: e.kind, notes: (e.notes || []).map((x) => ({ ...x })), dur: e.dur, tie: !!e.tie, ...(e.fill ? { fill: true } : {}), ...(e.lock ? { lock: true } : {}), ...(part === "voice" ? { _syl: e.syl ?? null } : {}) }));
      k = insertAt(P[part], group, t, T().beat);
      n = group.length;
      // (the group's own fillers come out of it as it settles: its last object marks its end)
      let last = k;
      for (let x = k; x < P[part].length && x < k + n; x++) if (!isFill(P[part][x])) last = x;
      n = last - k + 1;
    });
    if (k >= 0) select(part, k, k + n - 1);
  }
  // a piano key: the selected note / rest takes it (with keys still held: a chord), then the next
  function key(midi, held = 0) {
    const now = performance.now();
    const L = E.last;
    if (held > 0 && L && now - L.t < 3000) {
      const e = evsOf(L.part)[L.i];
      if (e && e.kind === "note" && !e.notes.some((n) => n.midi === midi)) {
        const sel = E.sel;
        E.sel = { part: L.part, i: L.i, j: L.i };
        setNotes([...e.notes, spell(midi, src.fifths)].sort((a, b) => a.midi - b.midi));
        E.sel = sel;
        E.last = { ...L, t: now };
        show();
      }
      return;
    }
    if (!E.sel) return;
    if (single() && cur()?.lock) return; // (a locked chord: a key only sounds — unlock it to change it)
    if (setOne(() => spell(midi, src.fifths))) return;
    const { part, i } = E.sel;
    E.sel = { part, i, j: i };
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
  // (v168) a stretch selected: a band over it on each staff it covers, its ends marked
  const band = document.createElementNS(SVGNS, "svg");
  band.classList.add("se-band");
  band.setAttribute("aria-hidden", "true");
  document.body.append(ov, paddle, band);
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
    // (a staff with nothing of ours in it — a part's bar of padding drawn as a whole-bar rest: its bar from
    // the measure's place among the measures drawn, its part from the staff's place in the measure — v177)
    const meas = [...rootEl.querySelectorAll("g.measure")], known = { off: null, parts: [] };
    for (const [mi, me] of meas.entries()) {
      [...me.querySelectorAll(":scope > g.staff")].forEach((st, si) => {
        for (const n of st.querySelectorAll("g.note[id], g.rest[id]")) {
          const v = E.built?.ids.get(n.id);
          if (!v || v.k < 0 || on[v.part][v.k] == null) continue;
          known.off ??= Math.floor(on[v.part][v.k] / len) - mi;
          known.parts[si] ??= v.part;
          break;
        }
      });
    }
    for (const st of rootEl.querySelectorAll("g.staff")) {
      let part = null, bar = null;
      const me = st.closest("g.measure");
      if (me && known.off != null) { bar = meas.indexOf(me) + known.off; part = known.parts[[...me.querySelectorAll(":scope > g.staff")].indexOf(st)] ?? null; }
      const pts = [];
      for (const n of st.querySelectorAll("g.note[id], g.rest[id], g.mRest[id]")) {
        const v = E.built?.ids.get(n.id);
        if (!v || v.k < 0 || on[v.part][v.k] == null) {
          // (a bar a part only has as padding — past its last note, another part going on: buildScore's
          // "c<v|r|l>p<bar>x…" rests. Still a place a note can be dragged to — v177)
          const m = /^c([vrl])p(\d+)x/.exec(n.id);
          if (m) { part = { v: "voice", r: "rh", l: "lh" }[m[1]]; bar ??= +m[2]; }
          continue;
        }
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
      // (a little outside a bar's width still finds it: a line's first bar starts after its clef, so a
      // finger straight below the line above's first note is left of it — v174)
      const dx = x < S.left - 6 ? S.left - 6 - x : x > S.right + 6 ? x - S.right - 6 : 0;
      if (dx > S.sp * 4) continue;
      const dist = (y < S.top ? S.top - y : y > S.bottom ? y - S.bottom : 0) + dx;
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
  // (v172) Where a drop lands, in a bar: on the grid where the background is, and at every note's
  // start and end — a quarter dragged between two eighths goes between them (on its own grid alone
  // it could only land on a beat). Between two such points: the later one from th of the way on.
  // excl: the events being moved (their own places aren't places).
  function slotAt(part, bar, raw, g, phase, th, excl, also) {
    const len = T().len, a0 = bar * len, a1 = a0 + len, out = new Set(also != null && also >= a0 && also < a1 ? [also] : []);
    let t = 0;
    evsOf(part).forEach((e, k) => {
      const a = t;
      t += e.dur;
      if (t <= a0 || a >= a1 || (excl && k >= excl[0] && k <= excl[1])) return;
      if (!isFill(e)) { if (a >= a0) out.add(a); if (t < a1) out.add(t); return; }
      for (let x = a0 + ((((phase - a0) % g) + g) % g); x < a1; x += g) if (x >= a && x < t) out.add(x);
    });
    if (!out.size) out.add(a0);
    const c = [...out].sort((x, y) => x - y);
    if (raw <= c[0]) return c[0];
    for (let k = 1; k < c.length; k++) if (raw < c[k]) return raw - c[k - 1] >= th * (c[k] - c[k - 1]) ? c[k] : c[k - 1];
    return c[c.length - 1];
  }
  function startDrag(spec, x, y, touch) {
    const rootEl = document.getElementById("stage");
    if (!rootEl || !E.built) return false;
    const geo = geoOf(rootEl);
    if (!geo.all.length) return false;
    closeMenu();
    if (spec.kind === "move") {
      if (!E.sel) return false;
      const { part, i, j } = E.sel, evs = evsOf(part), e = evs[i];
      if (!e) return false;
      const t0 = onsetOf(evs, i);
      const fill = evs.slice(i, j + 1).every(isFill);
      const B = geo.bars.get(Math.floor(t0 / T().len));
      const S = B?.staves.find((s) => s.part === part);
      if (!S) return false;
      const one = oneOf();
      const ref = one != null && e.kind === "note" ? { ...e, notes: [e.notes[one]] } : evs.slice(i, j + 1).find((x) => x.kind === "note");
      const hx = xAt(B, t0), hy = ref ? yAt(S, posOf(ref.notes[0])) : (S.top + S.bottom) / 2;
      const off = { x: hx - (spec.ax ?? x), y: hy - (spec.ay ?? y) };
      // (v167) from the background: a note brought in, as from the bank — anywhere, no axis lock
      if (fill) D = { kind: "bank", d: totalOf(evs.slice(i, j + 1)), rest: false, off, geo, touch };
      else {
        // the note just brought in moves freely too (in time and pitch at once)
        const free = i === j && E.fresh != null && E.uids[part]?.[i] === E.fresh;
        // (v209) a locked chord in it: up and down by octaves only
        const lock = one == null && evs.slice(i, j + 1).some((x) => x.lock);
        D = { kind: "move", part, i, j, e, ref, n: one, t0, d: totalOf(evs.slice(i, j + 1)), off, geo, touch, x0: x, y0: y, axis: free ? "free" : null, free, lock };
      }
    } else if (spec.kind === "paste") {
      const c = clip(), evs = c?.evs || [];
      if (!evs.length) return false;
      D = { kind: "paste", group: evs, d: evs[0].dur, rest: evs[0].kind === "rest", off: { x: 0, y: touch ? -64 : -10 }, geo, touch };
    } else {
      D = { kind: "bank", d: spec.d, rest: !!spec.rest, chord: spec.chord || null, off: { x: 0, y: touch ? -64 : -10 }, geo, touch };
    }
    paddle.hidden = true;
    word.hidden = true;
    root.dataset.drag = "";
    floats.dataset.drag = "";
    // (the bin: a note moved is deleted there, one brought in isn't added — v169)
    bin.hidden = false; delete bin.dataset.idle; placeBin();
    moveDrag(x, y);
    return true;
  }
  function placeBin() {
    // (above the bar — and above a menu open over the music: v172, it covered Clear on a phone)
    let top = root.getBoundingClientRect().top;
    for (const p of [selP, toolsP]) if (!p.hidden && p.offsetParent) top = Math.min(top, p.getBoundingClientRect().top);
    bin.style.bottom = `${Math.max(16, innerHeight - top + 16)}px`;
  }
  const overBin = (x, y) => { if (bin.hidden) return false; const r = bin.getBoundingClientRect(); return Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2)) < r.width * 0.9; };
  // (v209) a locked chord moves by whole octaves: a step count rounded to one
  const octs = (delta) => (D?.lock ? Math.round(delta / 7) * 7 : delta);
  // what a drop at (x, y) would do → { part, B, S, t, pos, notes, sig, op(P) → { part, k, j } }
  function planAt(x, y) {
    const len = T().len, beat = T().beat;
    if (D.kind !== "move" && overBin(x, y)) return { px: x, py: y, bin: true, sig: "bin", same: true };
    if (D.kind === "move" && overBin(x, y)) {
      const { part, i, j } = D;
      if (D.n != null) return { px: x, py: y, bin: true, sig: "bin", op: (P) => { P[part][i].notes.splice(D.n, 1); return { part, k: i, j: i }; } };
      return { px: x, py: y, bin: true, sig: "bin", op: (P) => { const at = onsetOf(P[part], i); removeRange(P[part], i, j, beat); const k = eventAt(P[part], at); return { part, k: -1, j: -1, at: k }; } };
    }
    const fx = x + D.off.x, fy = y + D.off.y; // (where the finger really is: the magnet ignores the axis lock)
    const mg = mergeAt(fx, fy);
    if (mg) return mg;
    // (a note moved: in time or in pitch, not both — the first movement decides, v163)
    // (v174) dragged onto another line's staff (a bar below or above on screen): a move there, in time
    // and pitch as the finger says — the axis lock would only read it as a pitch change
    let free = D.free;
    if (D.kind === "move" && !free) {
      if (D.home === undefined) D.home = staffAt(D.geo, D.x0 + D.off.x, D.y0 + D.off.y, D.part);
      const there = staffAt(D.geo, x + D.off.x, y + D.off.y, D.part);
      if (there && D.home && there.top !== D.home.top && (y + D.off.y < D.home.top - D.home.sp * 3 || y + D.off.y > D.home.bottom + D.home.sp * 3)) free = true;
    }
    if (D.kind === "move" && !free) { if (D.axis !== "x") x = D.x0; if (D.axis !== "y") y = D.y0; }
    const px = x + D.off.x, py = y + D.off.y;
    const S = staffAt(D.geo, px, py, D.kind === "move" ? D.part : null);
    if (!S) return { px, py };
    const B = S.B, part = S.part;
    const raw = Math.max(B.bar * len, Math.min((B.bar + 1) * len - 1, tAt(B, px)));
    if (D.kind === "move") {
      const { i, j } = D, D0n = D.n;
      if (D.axis === "y" && !free) {
        // in pitch: every note of it moved by staff steps (a rest alone: a note there)
        const pos = Math.max(posOf(spell(RANGE_ALL[0])), Math.min(posOf(spell(RANGE_ALL[1])), posAt(S, py)));
        const delta = octs(pos - (D.ref ? posOf(D.ref.notes[0]) : 0));
        const lone = !D.ref && i === j;
        const notes = D.ref ? D.ref.notes.map((n) => stepTo(posOf(n) + delta, src.fifths)) : [stepTo(pos, src.fifths)];
        const same = D.ref ? delta === 0 : !lone;
        return {
          px, py, S, B, part, t: D.t0, pos, notes, sig: `y${delta}${lone ? pos : ""}`, same,
          op: (P) => {
            if (D0n != null) {
              const e = P[part][i], m = stepTo(posOf(e.notes[D0n]) + delta, src.fifths);
              if (m.midi >= 21 && m.midi <= 108 && !e.notes.some((x, q) => q !== D0n && x.midi === m.midi)) e.notes[D0n] = m;
              return { part, k: i, j: i, n: D0n };
            }
            for (let k = i; k <= j; k++) {
              const e = P[part][k];
              if (lone) { e.kind = "note"; delete e.fill; e.notes = [stepTo(pos, src.fifths)]; }
              else if (e.kind === "note") e.notes = e.notes.map((n) => { const m = stepTo(posOf(n) + delta, src.fifths); return m.midi < 21 || m.midi > 108 ? n : m; });
            }
            return { part, k: i, j };
          },
        };
      }
      // in time: taken out, put in where it lands (what's there moves right)
      const g = gridOf(Math.min(D.d, D.e.dur), free ? 0 : D.t0 % len);
      const t = slotAt(part, B.bar, raw, g, free ? 0 : D.t0 % g, 0.5, D0n != null ? null : [i, j], D.t0);
      // (free: its pitch follows the finger too)
      const delta = free && D.ref ? octs(Math.max(posOf(spell(RANGE_ALL[0])), Math.min(posOf(spell(RANGE_ALL[1])), posAt(S, py))) - posOf(D.ref.notes[0])) : 0;
      const notes = D.ref ? D.ref.notes.map((n) => (delta ? stepTo(posOf(n) + delta, src.fifths) : n)) : undefined;
      return {
        px, py, S, B, part, t, pos: D.ref ? posOf(notes[0]) : null, notes, sig: `x${t}y${delta}`, same: t === D.t0 && !delta,
        op: (P) => {
          if (D0n != null) {
            // one note of a chord taken out of it, put in alone where it lands
            const c = P[part][i], nt = c.notes.splice(D0n, 1)[0];
            const m = delta ? stepTo(posOf(nt) + delta, src.fifths) : nt;
            const ev = { kind: "note", notes: [m], dur: c.dur, tie: false, _u: "hot" };
            const k = insertAt(P[part], [ev], t, beat);
            return { part, k, j: k };
          }
          if (delta) for (let k = i; k <= j; k++) { const e = P[part][k]; if (e.kind === "note") e.notes = e.notes.map((n) => { const m = stepTo(posOf(n) + delta, src.fifths); return m.midi < 21 || m.midi > 108 ? n : m; }); }
          const { out, map } = removeRange(P[part], i, j, beat);
          const k = insertAt(P[part], out, map(t), beat);
          const objs = out.filter((e) => !isFill(e));
          return { part, k: P[part].indexOf(objs[0]), j: P[part].indexOf(objs[objs.length - 1]) };
        },
      };
    }
    // the clip: put in where it lands, as copied (its pitches kept), before what's there
    if (D.kind === "paste") {
      const t = slotAt(part, B.bar, raw, gridOf(Math.min(D.d, beat)), 0, 0.25);
      const src0 = D.group, first = src0.find((e) => e.kind === "note");
      return {
        px, py, S, B, part, t, pos: first ? posOf(first.notes[0]) : null, notes: first ? first.notes : null, d: D.d, rest: !first, sig: `p${part}${t}`,
        op: (P) => {
          const group = src0.map((e) => ({ kind: e.kind, notes: (e.notes || []).map((x) => ({ ...x })), dur: e.dur, tie: !!e.tie, ...(e.fill ? { fill: true } : {}), ...(e.lock ? { lock: true } : {}), ...(part === "voice" ? { _syl: e.syl ?? null } : {}), _u: "hot" }));
          const k = insertAt(P[part], group, t, beat);
          let last = k;
          for (let x = k; x < P[part].length && x < k + group.length; x++) if (!isFill(P[part][x])) last = x;
          return { part, k, j: last };
        },
      };
    }
    // from the bank: a note (or a rest a beat long) put in where it lands
    const d = D.d;
    const g = gridOf(d);
    // (on a note's head: before it; anywhere past it — a quarter of the way to the next — after it, so a
    // drop in the gap between two notes goes between them: v171. v169 took the nearest point, which
    // asked for past halfway; before that, the point left of the finger: before both)
    const t = slotAt(part, B.bar, raw, g, 0, D.th ?? 0.25);
    const [lo, hi] = RANGE[part] || RANGE_ALL;
    const pos = Math.max(posOf(spell(lo)), Math.min(posOf(spell(hi)), posAt(S, py)));
    if (D.chord && part === "voice") return { px, py }; // (a chord goes in a hand)
    const notes = D.rest ? null : D.chord ? triadNear(D.chord, pos) : [stepTo(pos, src.fifths)];
    const chord = !!D.chord; // (op runs after the drag is over: D gone)
    return {
      px, py, S, B, part, t, pos: D.chord ? posOf(notes[0]) : pos, notes, d, rest: D.rest, chord: D.chord, sig: `b${part}${t}${notes ? notes.map(nameOf).join("") : "r"}`,
      op: (P) => {
        const ev = notes ? { kind: "note", notes: notes.map((n) => ({ ...n })), dur: d, tie: false, ...(part === "voice" ? { _syl: null } : {}), ...(chord ? { lock: true } : {}) } : { kind: "rest", notes: [], dur: d, tie: false };
        ev._u = "hot";
        const k = insertAt(P[part], [ev], t, beat);
        return { part, k, j: k };
      },
    };
  }
  // (v181) Chords: a note dragged onto another note's head in the right or left hand — its centre
  // within MAG staff spaces, MAG_OUT once caught (the magnet holds) — joins it: one chord, the
  // note there keeping its length; the note dragged leaves a gap where it was (what follows stays
  // put). Its pitch is the finger's. A pitch the chord already has: no magnet (dropped beside it).
  const MAG = 0.6, MAG_OUT = 0.95;
  function mergeAt(px, py) {
    if (D.kind !== "bank" && D.kind !== "move") return null;
    if (D.kind === "bank" && (D.rest || D.chord)) return null;
    if (D.kind === "move" && (!D.ref || D.i !== D.j || D.lock)) return null;
    const S = staffAt(D.geo, px, py, D.kind === "move" ? D.part : null);
    if (!S || (S.part !== "rh" && S.part !== "lh")) return null;
    const B = S.B, part = S.part, len = T().len, sp = S.sp;
    const evs = evsOf(part);
    const was = D.plan?.merge;
    let best = null, t = 0;
    evs.forEach((e, k) => {
      const a = t;
      t += e.dur;
      if (e.kind !== "note" || e.lock || a < B.bar * len || a >= (B.bar + 1) * len) return; // (a locked chord takes no note)
      if (D.kind === "move" && part === D.part && k === D.i) return;
      const dx = Math.abs(xAt(B, a) - px);
      const lim = (was && was.part === part && was.k === k ? MAG_OUT : MAG) * sp;
      if (dx <= lim && (!best || dx < best.dx)) best = { k, a, dx, e };
    });
    if (!best) return null;
    const [lo, hi] = RANGE[part] || RANGE_ALL;
    const pos = Math.max(posOf(spell(lo)), Math.min(posOf(spell(hi)), posAt(S, py)));
    // the pitches it brings: from the bank, the finger's; a note moved, its own — moved by as many steps
    // as the finger went up or down since it was picked up (a little wobble doesn't count; held
    // sideways, none)
    const ref = D.kind === "move" ? D.ref.notes : null;
    let add;
    if (ref) {
      const v = (D.y0 + D.off.y - py) / (sp / 2), steps = D.axis === "x" ? 0 : Math.sign(v) * Math.floor(Math.abs(v) + 0.3);
      add = ref.map((n) => stepTo(posOf(n) + steps, src.fifths));
    } else add = [stepTo(pos, src.fifths)];
    const have = new Set(best.e.notes.map((n) => stepTo(posOf(n), src.fifths).midi));
    const fresh = add.filter((n) => !have.has(n.midi));
    if (!fresh.length) return null;
    const notes = [...best.e.notes.map((n) => ({ ...n })), ...fresh.map((n) => ({ ...n }))].sort((a, b) => posOf(a) - posOf(b));
    const { k } = best, i = D.i, D0 = { kind: D.kind, part: D.part, n: D.n };
    return {
      px, py, S, B, part, t: best.a, pos: posOf(add[0]), notes, merge: { part, k }, sig: `m${part}${k}${fresh.map(nameOf).join("")}`,
      op: (P) => {
        if (D0.kind === "move" && D0.n != null) P[D0.part][i].notes.splice(D0.n, 1);
        else if (D0.kind === "move") {
          const e = P[D0.part][i];
          e.kind = "rest"; e.notes = []; e.tie = false; e.fill = true; delete e._syl;
        }
        P[part][k].notes = notes.map((n) => ({ ...n }));
        return { part, k, j: k };
      },
    };
  }
  const GRACE = 0.2; // staff spaces (0.4 of a pitch step)
  function moveDrag(x, y) {
    if (!D) return;
    D.x = x; D.y = y;
    if (D.kind === "move" && !D.free) {
      // (in time or in pitch: the direction moved most; v168 — it can change mid-drag, so a drag that
      // began a little up or down still goes sideways)
      const dx = Math.abs(x - D.x0), dy = Math.abs(y - D.y0);
      if (!D.axis) { if (Math.hypot(dx, dy) > 8) D.axis = dx > dy ? "x" : "y"; }
      else if (D.axis === "y" && dx > 1.5 * dy + 12) D.axis = "x";
      else if (D.axis === "x" && dy > 1.5 * dx + 12) D.axis = "y";
    }
    // (v178) a grace zone: a new place is taken only once the finger is a fifth of a staff space into it, along the way it
    // moves — on the border between two places the music flickered from one to the other and back.
    // A quick drag is past it at once; the bin and leaving the staves aren't held back.
    const next = planAt(x, y), cur = D.plan;
    if (D.lx != null) { const mx = x - D.lx, my = y - D.ly, m = Math.hypot(mx, my); if (m > 0.5) { D.ux = mx / m; D.uy = my / m; } }
    D.lx = x; D.ly = y;
    let hold = false;
    if (cur && cur.S && next.S && !cur.bin && !next.bin && cur.sig !== next.sig && D.ux != null) {
      const gr = cur.S.sp * GRACE;
      const back = planAt(x - D.ux * gr, y - D.uy * gr);
      if (back.sig !== next.sig) hold = true;
    }
    if (!hold) D.plan = next;
    if (D.plan.bin) bin.dataset.over = ""; else delete bin.dataset.over;
    drawDrag();
    preview();
  }
  // the music itself, drawn as it would be if let go now (not kept: the caller draws, nothing saved)
  function preview() {
    const P = D.plan;
    const key = P.op && !P.same ? P.sig : "";
    if (key === D.pkey) return;
    D.pkey = key;
    if (!key) { if (D.shown) { D.shown = false; onPreview?.(null); } return; }
    const t = tagged();
    P.op(t.P);
    const out = { ...src };
    const uids = written(t, out, false);
    D.shown = true;
    const hot = P.merge ? [(E.uids[P.merge.part] || [])[P.merge.k]] : D.kind === "move" && D.n != null && D.axis !== "y" ? ["hot"] : D.kind === "move" ? (E.uids[D.part] || []).slice(D.i, D.j + 1) : ["hot"];
    onPreview?.(out, uids, hot);
  }
  let lastDrag = null;
  function endDrag(commit) {
    if (!D) return;
    const plan = D.plan, d = D;
    lastDrag = { kind: d.kind, axis: d.axis, home: d.home ? { top: d.home.top, bar: d.home.B?.bar } : d.home, commit: !!commit, plan: plan ? { sig: plan.sig, same: !!plan.same, op: !!plan.op, bar: plan.B?.bar, top: plan.S?.top, bin: !!plan.bin } : null };
    D = null;
    const willCommit = commit && plan?.op && !plan.same;
    // (v209: the clip stays for another paste — the owner: "it should stick around"; ✕ or the bin puts it away)
    if (d.kind === "paste" && commit && plan?.bin) E.clipOut = false;
    // (a preview shown and nothing kept: the music as it is again)
    if (d.shown && !willCommit) onPreview?.(null);
    delete root.dataset.drag;
    delete floats.dataset.drag;
    bin.hidden = true;
    delete bin.dataset.over;
    ov.replaceChildren();
    // (back to waiting faint if a selection stays — show() decides)
    dim(null);
    if (willCommit) {
      let r = null;
      apply((P) => { r = plan.op(P); });
      if (r && r.k >= 0) select(r.part, r.k, r.j);
      else select(null);
      if (r && r.n != null && E.sel) { E.sel.n = r.n; show(); }
      // (v167) a note brought in stays free to place until something else changes
      if (r && r.k >= 0 && r.k === r.j && !plan.merge && ((d.kind === "bank" && !d.rest) || d.free)) E.fresh = E.uids[r.part]?.[r.k] ?? null;
    } else show();
  }
  // --- a stretch picked: a drag from the paper or a filler across the notes of one staff (v166) ---
  let R = null;
  function rangeStart(x, y) {
    const rootEl = document.getElementById("stage");
    if (!rootEl || !E.built) return false;
    const geo = geoOf(rootEl), S = staffAt(geo, x, y, null);
    if (!S) return false;
    closeMenu();
    R = { geo, part: S.part, t0: Math.max(S.B.bar * T().len, tAt(S.B, x + 6)) }; // (+6: a press on a head's left edge is that note)
    E.anchor = null;
    rangeMove(x, y);
    return true;
  }
  function rangeMove(x, y) {
    if (!R) return;
    const S = staffAt(R.geo, x, y, R.part);
    if (!S) return;
    const t1 = Math.max(S.B.bar * T().len, tAt(S.B, x + 6));
    const evs = evsOf(R.part);
    let i = eventAt(evs, Math.min(R.t0, t1)), j = eventAt(evs, Math.max(R.t0, t1));
    if (i < 0) i = 0;
    if (j < 0) j = evs.length - 1;
    while (i <= j && isFill(evs[i])) i++;
    while (j >= i && isFill(evs[j])) j--;
    const sel = i <= j ? { part: R.part, i, j } : null;
    if (JSON.stringify(sel) === JSON.stringify(E.sel)) return;
    E.sel = sel;
    show();
  }
  function rangeEnd() { R = null; E.anchor = E.sel ? E.sel.i : null; }
  // --- the long press: Copy · Cut · Delete · Paste ------------------------------------------------
  function closeMenu() { menu.hidden = true; menu.replaceChildren(); }
  function menuAt(x, y, ids) {
    let v = null;
    if (ids && E.built) for (const id of ids) { const w = E.built.ids.get(id); if (w && w.k >= 0) { v = w; break; } }
    const items = [], c = clip();
    const evs = v ? evsOf(v.part) : null;
    if (v && !isFill(evs[v.k])) {
      const inSel = E.sel && E.sel.part === v.part && v.k >= E.sel.i && v.k <= E.sel.j;
      if (!inSel) select(v.part, v.k);
      items.push(["Copy", () => copy()], ["Cut", () => { if (copy()) del(); }], ["Delete", () => del(), "del"]);
      if (c) { const { part, i } = E.sel; items.push(["Paste", () => paste(part, onsetOf(evsOf(part), i))]); }
    } else if (c) {
      // (on a filler or the paper: paste there, on the staff under the finger)
      let part = v?.part, t = v ? onsetOf(evs, v.k) : null;
      if (!v) {
        const rootEl = document.getElementById("stage"), geo = rootEl && geoOf(rootEl), S = geo && staffAt(geo, x, y, null);
        if (!S) return false;
        part = S.part;
        const beat = T().beat;
        t = S.B.bar * T().len + Math.floor((tAt(S.B, x) - S.B.bar * T().len) / beat) * beat;
      }
      items.push(["Paste", () => paste(part, t)]);
    }
    if (!items.length) return false;
    menu.replaceChildren(...items.map(([label, fn, cls]) => {
      const b = btn(label, label, () => { closeMenu(); fn(); });
      if (cls) b.className = cls;
      b.setAttribute("role", "menuitem");
      return b;
    }));
    menu.hidden = false;
    menu.style.left = `${Math.max(90, Math.min(innerWidth - 90, x))}px`;
    menu.style.top = `${Math.max(64, y)}px`;
    return true;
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
    if (P.bin) { dim(null); ov.replaceChildren(); return; }
    if (D.touch) {
      // the paddle's stick: from the finger up to the note
      kids.push(svg("line", { x1: D.x, y1: D.y, x2: P.px, y2: P.py, class: "stick" }));
      kids.push(svg("circle", { cx: D.x, cy: D.y, r: 16, class: "grip" }));
    }
    if (!P.S) {
      // off the staves: the length, floating
      const g = svg("g", { class: "float", transform: `translate(${P.px - 10} ${P.py - 22})` });
      g.innerHTML = (D.rest ? restIcon(D.d) : noteIcon(D.d)).replace('class="ni"', 'width="20" height="28"');
      kids.push(g);
      if (D.chord) { const lab = svg("text", { x: P.px + 14, y: P.py - 8, class: "lab" }); lab.textContent = D.chord.roman; kids.push(lab); }
      dim(null);
      ov.replaceChildren(...kids);
      return;
    }
    // (the music itself shows the result — drawn again by the caller, preview(); here only the name
    // of what lands, at once, while that drawing comes)
    dim(null);
    const { S, B } = P, sp = S.sp;
    if (P.merge) {
      // the magnet: a ring where the note joins the chord
      const x = xAt(B, P.t), y = yAt(S, P.pos);
      kids.push(svg("ellipse", { cx: x, cy: y, rx: sp * 1.05, ry: sp * 0.8, class: "mag" }));
    }
    if (!P.rest && P.notes) {
      const x = xAt(B, P.t), top = Math.min(...P.notes.map((n) => yAt(S, posOf(n))));
      const lab = svg("text", { x, y: Math.min(top - sp * 1.2, S.top - sp * 1.3), class: "lab" });
      lab.textContent = P.chord ? `${P.chord.roman} ${P.chord.name}` : (P.merge ? "⊕ " : "") + P.notes.map(nameOf).join(" ");
      kids.push(lab);
    }
    ov.replaceChildren(...kids);
  }
  // the paddle: under the selected note's staff
  function placePaddle() {
    const n = painted.find((x) => x.isConnected);
    if (!n || D || !E.sel || E.draw) { paddle.hidden = true; return; }
    const st = n.closest("g.staff");
    const r = (n.querySelector(".notehead") || n).getBoundingClientRect();
    const lines = st ? [...st.children].filter((c) => c.tagName === "path").map((c) => c.getBoundingClientRect()) : [];
    const bottom = Math.max(r.bottom, ...lines.map((l) => l.bottom));
    const x = r.left + r.width / 2, y = bottom + 40;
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
      if (!b.dataset.d) return; // (the Rest toggle: a click)
      g = { id: e.pointerId, b, x: e.clientX, y: e.clientY, d: Number(b.dataset.d), on: false };
    });
    bankP.addEventListener("pointermove", (e) => {
      if (!g || e.pointerId !== g.id) return;
      if (!g.on && Math.hypot(e.clientX - g.x, e.clientY - g.y) > 6) g.on = startDrag({ kind: "bank", d: g.d, rest: !!E.restMode }, e.clientX, e.clientY, e.pointerType !== "mouse");
      if (g.on) moveDrag(e.clientX, e.clientY);
    });
    const up = (e) => {
      if (!g || e.pointerId !== g.id) return;
      const was = g;
      g = null;
      if (was.on) { endDrag(e.type === "pointerup"); return; }
      if (e.type !== "pointerup") return;
      if (E.restMode) toRest();
      setLen(was.d);
    };
    bankP.addEventListener("pointerup", up);
    bankP.addEventListener("pointercancel", up);
    bankP.addEventListener("click", (e) => e.preventDefault());
  }
  // the chords: drag one out (a quarter); a tap: the selected notes of a hand become it
  {
    let g = null;
    chordP.addEventListener("pointerdown", (e) => {
      const b = e.target.closest(".ci");
      if (!b) return;
      e.preventDefault();
      try { b.setPointerCapture(e.pointerId); } catch {}
      g = { id: e.pointerId, x: e.clientX, y: e.clientY, c: triads()[Number(b.dataset.c)], on: false };
    });
    chordP.addEventListener("pointermove", (e) => {
      if (!g || e.pointerId !== g.id) return;
      if (!g.on && Math.hypot(e.clientX - g.x, e.clientY - g.y) > 6) g.on = startDrag({ kind: "bank", d: E.chordLen, chord: g.c }, e.clientX, e.clientY, e.pointerType !== "mouse");
      if (g.on) moveDrag(e.clientX, e.clientY);
    });
    const up = (e) => {
      if (!g || e.pointerId !== g.id) return;
      const was = g;
      g = null;
      if (was.on) { endDrag(e.type === "pointerup"); return; }
      if (e.type === "pointerup" && was.c) setChord(was.c);
    };
    chordP.addEventListener("pointerup", up);
    chordP.addEventListener("pointercancel", up);
    chordP.addEventListener("click", (e) => e.preventDefault());
  }
  // the clip: dragged onto the music (from anywhere on it but its ✕); let go there, it's put in
  {
    let g = null;
    clipP.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".x")) return;
      e.preventDefault();
      try { clipP.setPointerCapture(e.pointerId); } catch {}
      g = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false };
    });
    clipP.addEventListener("pointermove", (e) => {
      if (!g || e.pointerId !== g.id) return;
      if (!g.on && Math.hypot(e.clientX - g.x, e.clientY - g.y) > 6) g.on = startDrag({ kind: "paste" }, e.clientX, e.clientY, e.pointerType !== "mouse");
      if (g.on) moveDrag(e.clientX, e.clientY);
    });
    const up = (e) => { if (!g || e.pointerId !== g.id) return; const was = g; g = null; if (was.on) endDrag(e.type === "pointerup"); };
    clipP.addEventListener("pointerup", up);
    clipP.addEventListener("pointercancel", up);
    clipP.addEventListener("click", (e) => { if (e.target.closest(".x")) { E.clipOut = false; show(); } });
  }
  const repaddle = () => { placePaddle(); placeWord(); placeBand(); };
  addEventListener("resize", repaddle);
  addEventListener("resize", () => placeFloats());
  addEventListener("scroll", repaddle, true);
  // --- Draw (v227): a note drawn on the music --------------------------------------------------
  // With Draw on, the Pencil writes on the music (a finger still picks and drags; with no Pencil ever
  // seen on this device, a mouse or a finger draws). A pause, or a stroke begun away from the
  // others, and the strokes are read (inkread.js): the note goes in where its head is — the line or
  // space, the nearest beat point — as a note from the bank would (planAt); drawn on a hand's note,
  // it joins it as a chord. Not read: the ink greys and fades.
  const DRAWK = "resonate.compose.draw", PENK = "resonate.compose.pen";
  try { E.draw = localStorage.getItem(DRAWK) === "on"; } catch {}
  let penSeen = false;
  try { penSeen = localStorage.getItem(PENK) === "1"; } catch {}
  const inkSvg = document.createElementNS(SVGNS, "svg");
  inkSvg.setAttribute("class", "se-ink");
  inkSvg.setAttribute("aria-hidden", "true");
  document.body.append(inkSvg);
  const INK = { strokes: [], els: [], cur: null, id: null, timer: 0, box: null, last: null };
  function setDraw(on) {
    E.draw = on;
    try { if (on) localStorage.setItem(DRAWK, "on"); else localStorage.removeItem(DRAWK); } catch {}
    if (!on) inkFlush();
    show();
  }
  const stageEl = () => document.getElementById("stage");
  const drawsWith = (e) => e.pointerType === "pen" || !penSeen;
  const pathD = (pts) => pts.length === 1 ? `M${pts[0].x} ${pts[0].y}h0.1` : "M" + pts.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("L");
  const grow = (b, p) => (b ? { x0: Math.min(b.x0, p.x), y0: Math.min(b.y0, p.y), x1: Math.max(b.x1, p.x), y1: Math.max(b.y1, p.y) } : { x0: p.x, y0: p.y, x1: p.x, y1: p.y });
  function inkDown(e) {
    if (!E.draw || !E.built || D) return;
    const st = stageEl();
    if (!st || !st.contains(e.target) || e.target.closest?.("#selbar, #corrcard, .corrtag, .mtab, .se-word")) return;
    if (e.pointerType === "pen" && !penSeen) { penSeen = true; try { localStorage.setItem(PENK, "1"); } catch {} }
    if (!drawsWith(e)) {
      // (the palm resting while the Pencil writes: nothing)
      if (INK.cur || INK.strokes.length) { e.preventDefault(); e.stopImmediatePropagation(); }
      return;
    }
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (INK.cur) return;
    const p = { x: e.clientX, y: e.clientY };
    clearTimeout(INK.timer);
    // (begun away from what's drawn — another note: the last one is read first)
    if (INK.box && INK.sp && (p.x > INK.box.x1 + 2.5 * INK.sp || p.x < INK.box.x0 - 2.5 * INK.sp || p.y > INK.box.y1 + 5 * INK.sp || p.y < INK.box.y0 - 5 * INK.sp)) inkFlush();
    if (!INK.sp) { const S = staffAt(geoOf(st), p.x, p.y, null); INK.sp = S ? S.sp : 10; }
    INK.id = e.pointerId;
    INK.cur = [p];
    INK.box = grow(INK.box, p);
    const path = document.createElementNS(SVGNS, "path");
    path.setAttribute("d", pathD(INK.cur));
    inkSvg.append(path);
    INK.els.push(path);
    INK.path = path;
  }
  function inkMove(e) {
    if (e.pointerId !== INK.id || !INK.cur) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const cs = e.getCoalescedEvents?.(); for (const c of cs?.length ? cs : [e]) { const p = { x: c.clientX, y: c.clientY }; INK.cur.push(p); INK.box = grow(INK.box, p); }
    INK.path.setAttribute("d", pathD(INK.cur));
  }
  function inkUp(e) {
    if (e.pointerId !== INK.id || !INK.cur) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    INK.strokes.push(INK.cur);
    INK.cur = null;
    INK.id = null;
    clearTimeout(INK.timer);
    INK.timer = setTimeout(inkFlush, 650);
  }
  function inkFade(els, miss) {
    for (const n of els) if (miss) n.classList.add("miss");
    setTimeout(() => { for (const n of els) n.classList.add("gone"); }, miss ? 350 : 60);
    setTimeout(() => { for (const n of els) n.remove(); }, miss ? 800 : 500);
  }
  function inkFlush() {
    clearTimeout(INK.timer);
    if (INK.cur) { INK.strokes.push(INK.cur); INK.cur = null; INK.id = null; }
    const strokes = INK.strokes, els = INK.els;
    INK.strokes = []; INK.els = []; INK.box = null; INK.sp = null;
    if (!strokes.length) return;
    const ok = inkPlace(strokes);
    INK.last = ok;
    inkFade(els, !ok);
  }
  function inkPlace(strokes) {
    const st = stageEl();
    if (!st || !E.built || D) return null;
    const geo = geoOf(st);
    if (!geo.all.length) return null;
    const all = strokes.flat(), cx = all.reduce((a, p) => a + p.x, 0) / all.length, cy = all.reduce((a, p) => a + p.y, 0) / all.length;
    const S0 = staffAt(geo, cx, cy, null);
    if (!S0) return null;
    const res = readInk(strokes, S0.sp);
    if (res.fail) return null;
    const h = res.heads[0];
    D = { kind: "bank", d: res.d, rest: false, off: { x: 0, y: 0 }, geo, touch: false, th: 0.5 };
    const plan = planAt(h.x, h.y);
    if (!plan.op || !plan.S) { D = null; return null; }
    // a chord drawn (heads stacked on the stem): its other notes on the same staff, in a hand
    if (res.heads.length > 1 && plan.part !== "voice") {
      const [lo, hi] = RANGE[plan.part] || RANGE_ALL, S = plan.S;
      const more = res.heads.slice(1).map((x) => stepTo(Math.max(posOf(spell(lo)), Math.min(posOf(spell(hi)), posAt(S, x.y))), src.fifths));
      const op0 = plan.op;
      plan.op = (P) => {
        const r = op0(P);
        const e = r && r.k >= 0 ? P[r.part][r.k] : null;
        if (e && e.kind === "note") {
          const have = new Set(e.notes.map((n) => n.midi));
          for (const m of more) if (!have.has(m.midi)) { e.notes.push({ ...m }); have.add(m.midi); }
          e.notes.sort((a, b) => posOf(a) - posOf(b));
        }
        return r;
      };
    }
    D.plan = plan;
    const out = { part: plan.part, d: res.d, notes: (plan.notes || []).map(nameOf), heads: res.heads.length };
    endDrag(true);
    // the note's name, a moment, where it was drawn
    const lab = document.createElementNS(SVGNS, "text");
    lab.setAttribute("x", h.x);
    lab.setAttribute("y", h.y - S0.sp * 2.2);
    lab.textContent = out.notes[0] || "";
    inkSvg.append(lab);
    setTimeout(() => lab.classList.add("gone"), 700);
    setTimeout(() => lab.remove(), 1100);
    return out;
  }
  addEventListener("pointerdown", inkDown, true);
  addEventListener("pointermove", inkMove, true);
  addEventListener("pointerup", inkUp, true);
  addEventListener("pointercancel", inkUp, true);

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
    if (E.sel && E.sel.n != null && !(single() && e.kind === "note" && e.notes.length > 1 && E.sel.n < e.notes.length)) delete E.sel.n;
    const on = !!E.sel;
    for (const b of selBits) b.hidden = !on;
    if (on) {
      const { part, i, j } = E.sel, evs = evsOf(part);
      partL.textContent = PARTS.find((p) => p[0] === part)[1] + (j > i ? ` · ${evs.slice(i, j + 1).filter((x) => x.kind === "note").length}` : oneOf() != null ? ` · ${nameOf(e.notes[oneOf()])}` : "");
      const k = part === "voice" && single() ? syllableIndex(evs, i) : null;
      const s = k != null ? parseLyrics(src.lyrics)[k] : null;
      const has = !!(s && s.text);
      // the field: on a note that has a word, or once Word was tapped; else only the button
      E.wordK = k != null && (has || E.wordOn || document.activeElement === word) ? k : null;
      wordB.hidden = k == null || E.wordK != null;
      if (E.wordK != null && document.activeElement !== word) word.value = s ? s.text + (s.syllabic === "begin" || s.syllabic === "middle" ? "-" : "") : "";
    } else E.wordK = null;
    for (const b of bankP.children) b.setAttribute("aria-pressed", String(!!(on && Number(b.dataset.d) === (cur()?.kind === "rest" ? 0 : cur()?.dur))));
    moreP.hidden = E.panel !== "more";
    clipP.hidden = !E.clipOut;
    selP.hidden = E.panel !== "sel";
    toolsP.hidden = E.panel !== "tools";
    selB.setAttribute("aria-expanded", String(E.panel === "sel"));
    toolsB.setAttribute("aria-expanded", String(E.panel === "tools"));
    multiT.setAttribute("aria-checked", String(!!E.multi));
    {
      const objs = on ? evsOf(E.sel.part).slice(E.sel.i, E.sel.j + 1).filter((x) => !isFill(x)) : [];
      const notes = objs.some((x) => x.kind === "note");
      copyB.disabled = cutB.disabled = delB.disabled = dupB.disabled = !objs.length;
      const chords = objs.filter((x) => x.kind === "note" && x.notes.length > 1);
      lockB.hidden = !chords.length || oneOf() != null;
      const locked = chords.length > 0 && chords.every((x) => x.lock);
      lockB.setAttribute("aria-pressed", String(locked));
      lockB.innerHTML = locked ? IC.lock : IC.unlock;
      lockB.title = locked ? "Locked: moves by octaves — tap to unlock" : "Lock the chord";
      lockB.setAttribute("aria-label", lockB.title);
      pasteB.disabled = !clip()?.evs?.length;
      clearB.disabled = !on;
      octDn.disabled = octUp.disabled = tieB.disabled = !notes;
      tieB.setAttribute("aria-pressed", String(notes && !!objs.find((x) => x.kind === "note")?.tie));
    }
    bankP.hidden = E.panel !== "bank";
    bankB.setAttribute("aria-expanded", String(E.panel === "bank"));
    chordP.hidden = E.panel !== "chords";
    if (chordP.hidden && !clS.hidden) lenView(false);
    chordB.setAttribute("aria-expanded", String(E.panel === "chords"));
    if (E.panel === "chords") paintChords();
    moreB.setAttribute("aria-expanded", String(E.panel === "more"));
    const obj = on && evsOf(E.sel.part).slice(E.sel.i, E.sel.j + 1).some((x) => !isFill(x));
    if (!D) { bin.hidden = !obj; if (obj) { bin.dataset.idle = ""; placeBin(); } else delete bin.dataset.idle; }
    drawB.setAttribute("aria-pressed", String(!!E.draw));
    undoB.disabled = !E.undo.length;
    redoB.disabled = !E.redo.length;
    showText();
    placeFloats();
    if (!bin.hidden) placeBin();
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
  let painted = [], greyed = [], heated = [], drawn = null;
  function paintSel(rootEl = document.getElementById("stage"), ids, uids, hot) {
    if (ids) drawn = ids;
    for (const n of painted) n.classList.remove("se-sel", "se-anchor");
    for (const n of greyed) n.classList.remove("se-fill");
    for (const n of heated) n.classList.remove("se-hot");
    painted = []; greyed = []; heated = [];
    // the note being dragged in a preview: lit apart from the rest
    if (D && rootEl && ids && uids && hot?.length) {
      const H = new Set(hot);
      for (const [id, v] of ids) {
        if (v.k < 0 || !H.has(uids[v.part]?.[v.k])) continue;
        const n = byId(rootEl, id);
        const g = n && (n.closest("g.chord") || n);
        if (g && !heated.includes(g)) { g.classList.add("se-hot"); heated.push(g); }
      }
    }
    // the background's rests, faint (in what's drawn — a drag's preview too)
    const map = drawn || E.built?.ids;
    if (rootEl && map) for (const [id, v] of map) if (v.fill) { const n = byId(rootEl, id); if (n) { n.classList.add("se-fill"); greyed.push(n); } }
    if (D) { word.hidden = true; return; } // (a drag's preview drawn: nothing there is the selection)
    if (!rootEl || !E.sel) { placePaddle(); placeWord(); return; }
    const evs = evsOf(E.sel.part);
    for (let k = E.sel.i; k <= E.sel.j; k++) {
      // (v176: a stretch lights its notes and rests, not the background between them)
      if (E.sel.j > E.sel.i && isFill(evs[k])) continue;
      const one = oneOf();
      for (const id of idsOf(E.sel.part, k)) {
      if (one != null && !id.endsWith(`y${one}`)) continue;
      const n = byId(rootEl, id);
      if (n) { n.classList.add("se-sel"); painted.push(n); if (E.multi && k === E.anchor) n.classList.add("se-anchor"); }
      }
    }
    placePaddle();
    placeWord();
    placeBand();
    // (the selection off the page shown: no bin for it)
    if (!D && !painted.length) { bin.hidden = true; delete bin.dataset.idle; }
  }
  function placeBand() {
    band.replaceChildren();
    return; // (v176: no band — the stretch's notes are lit, nothing else)
    if (D || !E.sel || E.sel.j === E.sel.i && !E.multi) return;
    // one band a staff (a stretch may run on into the next system), the start and the end marked
    const groups = new Map();
    for (const n of painted) {
      if (!n.isConnected) continue;
      const st = n.closest("g.staff");
      if (!st) continue;
      const r = n.getBoundingClientRect();
      if (!r.width) continue;
      const g = groups.get(st) || { st, l: Infinity, r: -Infinity };
      g.l = Math.min(g.l, r.left); g.r = Math.max(g.r, r.right);
      groups.set(st, g);
    }
    const list = [...groups.values()].map((g) => {
      const lines = [...g.st.children].filter((c) => c.tagName === "path").map((c) => c.getBoundingClientRect()).filter((r) => r.width > 20);
      const top = lines.length ? Math.min(...lines.map((r) => r.top)) : 0, bot = lines.length ? Math.max(...lines.map((r) => r.bottom)) : 0;
      return { ...g, top, bot };
    }).filter((g) => g.bot > g.top).sort((a, b) => a.top - b.top || a.l - b.l);
    list.forEach((g, k) => {
      const x0 = g.l - 6, x1 = g.r + 6, y0 = g.top - 14, y1 = g.bot + 14;
      band.append(svg("rect", { class: "b", x: x0, y: y0, width: x1 - x0, height: y1 - y0, rx: 4 }));
      if (k === 0) band.append(svg("rect", { class: "e", x: x0 - 2, y: y0 - 4, width: 4, height: y1 - y0 + 8, rx: 2 }), svg("circle", { class: "e", cx: x0, cy: y0 - 6, r: 5 }));
      if (k === list.length - 1) band.append(svg("rect", { class: "e", x: x1 - 2, y: y0 - 4, width: 4, height: y1 - y0 + 8, rx: 2 }), svg("circle", { class: "e", cx: x1, cy: y1 + 6, r: 5 }));
    });
  }
  // (v176) a note held: a stretch begins there — the next note tapped ends it (anything else: let go)
  function holdStart(ids) {
    let v = null;
    if (ids && E.built) for (const id of ids) { const w = E.built.ids.get(id); if (w && w.k >= 0) { v = w; break; } }
    if (!v || isFill(evsOf(v.part)[v.k])) return false;
    select(v.part, v.k);
    E.multi = true;
    E.anchor = v.k;
    show();
    return true;
  }
  // (a tap while a stretch waits for its end: that note ends it; the background or the paper lets it go)
  function extend(ids) {
    let v = null;
    if (ids && E.built) for (const id of ids) { const w = E.built.ids.get(id); if (w && w.k >= 0) { v = w; break; } }
    // (v172: the background or the paper lets the selection go — it used to reach out to it, so a tap
    // away never cleared)
    if (!v || isFill(evsOf(v.part)[v.k])) { E.multi = false; select(null); show(); return; }
    if (!E.sel || E.sel.part !== v.part || E.anchor == null) { E.multi = false; select(v.part, v.k); show(); return; }
    const a = E.anchor;
    E.multi = false;
    E.sel = { part: v.part, i: Math.min(a, v.k), j: Math.max(a, v.k) };
    show();
  }
  // the word field: over the selected sung note's lyric (or where it would be)
  function placeWord() {
    const n = E.wordK != null && !D ? painted.find((x) => x.isConnected && x.classList.contains("note")) || painted.find((x) => x.isConnected) : null;
    if (!n) { if (document.activeElement !== word) word.hidden = true; return; }
    const head = (n.querySelector(".notehead") || n).getBoundingClientRect();
    const v = n.querySelector("g.verse")?.getBoundingClientRect();
    const st = n.closest("g.staff");
    const lines = st ? [...st.children].filter((c) => c.tagName === "path").map((c) => c.getBoundingClientRect()).filter((r) => r.width > 20) : [];
    const sp = lines.length >= 5 ? (Math.max(...lines.map((r) => r.top)) - Math.min(...lines.map((r) => r.top))) / 4 : 10;
    const bottom = Math.max(head.bottom, ...lines.map((r) => r.bottom));
    // (never over the note itself or its staff: zoomed out, the words sit close under the staff and the
    // field covered the head — a press there to drag the note went into the field, v177)
    const x = head.left + head.width / 2, y = Math.max(v && v.height ? v.top + v.height / 2 : bottom + sp * 2.2, bottom + 4 + 15);
    if (!head.width || y < 0 || y > innerHeight - 40) { word.hidden = true; return; }
    word.hidden = false;
    word.style.transform = `translate(${Math.round(x)}px, ${Math.round(y - 15)}px)`;
  }
  function pick(ids) {
    if (ids && E.built) for (const id of ids) {
      const v = E.built.ids.get(id);
      if (v && v.k >= 0) { select(v.part, v.k); return; }
    }
    select(null);
  }
  const isSel = (ids) => !!(E.sel && ids && E.built && ids.some((id) => { const v = E.built.ids.get(id); return v && v.part === E.sel.part && v.k >= E.sel.i && v.k <= E.sel.j; }));
  // what's under a press: "object" (a note, a rest put there), "fill" (the background), or null
  const kindAt = (ids) => {
    if (!ids || !E.built) return null;
    for (const id of ids) { const v = E.built.ids.get(id); if (v && v.k >= 0) return isFill(evsOf(v.part)[v.k]) ? "fill" : "object"; }
    return null;
  };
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
  function built(r) { E.built = r; drawn = null; show(); }

  // a tap outside a floating panel (and its button) closes it; on the music it only closes it
  const outside = (e) => {
    if (!menu.hidden && !menu.contains(e.target)) closeMenu();
    if (E.panel !== "more" || D) return; // (the bank stays open: a palette while notes are picked)
    if (floats.contains(e.target) || bankB.contains(e.target) || moreB.contains(e.target)) return;
    E.panel = null; show();
  };
  document.addEventListener("pointerdown", outside, true);
  const filled = fill();
  show();
  return {
    el: root,
    built, pick, again, nextOf, isSel, restAt, nudge, stepLength, key, kindAt, menuAt, closeMenu, del, copy, paste,
    rangeStart: (x, y) => rangeStart(x, y), rangeMove: (x, y) => rangeMove(x, y), rangeEnd: () => rangeEnd(),
    uids: () => E.uids,
    filled, // (the bars were filled with rests on opening: the caller draws them)
    selected: () => (E.sel ? { ...E.sel } : null),
    selShown: () => painted.some((n) => n.isConnected),
    multi: () => !!E.multi,
    extend: (ids) => extend(ids),
    holdStart: (ids) => holdStart(ids),
    endStretch: () => { if (E.multi) { E.multi = false; show(); } },
    decorate: (rootEl, ids, uids, hot) => paintSel(rootEl, ids, uids, hot),
    src: () => ({ ...src }),
    dragStart: (spec, x, y, pointerType) => startDrag(spec, x, y, pointerType !== "mouse"),
    dragMove: (x, y) => moveDrag(x, y),
    dragEnd: (commit) => endDrag(commit),
    dragging: () => !!D,
    lastDrag: () => lastDrag,
    record: () => record(),
    recording: () => !!E.rec,
    draw: (on) => (on === undefined ? !!E.draw : setDraw(!!on)),
    ink: () => ({ draw: !!E.draw, penSeen, pending: INK.strokes.length, last: INK.last }),
    inkRead: (strokes) => { INK.strokes = strokes; INK.els = []; inkFlush(); return INK.last; },
    destroy() { clearTimeout(INK.timer); inkSvg.remove(); removeEventListener("pointerdown", inkDown, true); removeEventListener("pointermove", inkMove, true); removeEventListener("pointerup", inkUp, true); removeEventListener("pointercancel", inkUp, true); recStop(false); endDrag(false); ov.remove(); paddle.remove(); floats.remove(); word.remove(); menu.remove(); bin.remove(); for (const n of greyed) n.classList.remove("se-fill"); removeEventListener("resize", repaddle); removeEventListener("scroll", repaddle, true); document.removeEventListener("pointerdown", outside, true); for (const n of painted) n.classList.remove("se-sel"); for (const n of heated) n.classList.remove("se-hot"); band.remove(); root.remove(); },
  };
}
