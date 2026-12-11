// Compose (v146): a song written by hand — the notes of the voice, the right hand and the left hand
// typed as short text, the words as text — turned into MusicXML that every page reads as it reads an
// imported song. No DOM: compose.js is the page; tools/composecases.mjs runs this in node.
//
// The notes, a token at a time (spaces between):
//   C D E   a note: letter, then # b (## bb) or n, then an octave (C4 = middle C) — without one, the
//           octave nearest the note before (a fourth or less: C D E F G A B C climbs)
//   q h w e s t   its length after it (quarter, half, whole, eighth, sixteenth, 32nd), a dot or two
//           after that (Gh. = a dotted half); a length holds for the notes after it
//   ~       after a note: tied to the next
//   r       a rest (rq, rh…); [C E G]h a chord, its notes each nearest the one before
//   |       a bar line: the bar is filled with a rest when it isn't full
// A bar fills as notes come; a note longer than what's left goes on, tied, into the next bar.
//
// The words: syllables in order, one a note (tied notes are one), "-" between syllables of a word,
// "_" a note held from the syllable before.
//
//   parsePart(text, { octave }) → { events, errors }
//   parseLyrics(text) → [{ text, syllabic } | null (held)]
//   buildScore(src) → { xml, ids: Map(note id → { part, from, to }), notes: [{ part, t, dur, midi, ids }], errors, bars, len }
//     src = { title, tempo, time "4/4", fifths, mode, voice, lyrics, rh, lh }
//   readSource(xml) → src | null (a song made here keeps its text in the file)

export const DIV = 24; // divisions a quarter
const DUR = { w: 96, h: 48, q: 24, e: 12, s: 6, t: 3 };
const LETTERS = "CDEFGAB";
const PC = [0, 2, 4, 5, 7, 9, 11];
const ACC_IN = { "#": 1, "##": 2, x: 2, b: -1, bb: -2, n: 0, "": null };
const ACC_OUT = { "-2": "flat-flat", "-1": "flat", 0: "natural", 1: "sharp", 2: "double-sharp" };
const WRITTEN = [[96, "whole", 0], [72, "half", 1], [48, "half", 0], [36, "quarter", 1], [24, "quarter", 0], [18, "eighth", 1], [12, "eighth", 0], [9, "16th", 1], [6, "16th", 0], [3, "32nd", 0]];
export const START_OCTAVE = { voice: 4, rh: 4, lh: 3 };
const PART_NAMES = { voice: "Voice", rh: "Right hand", lh: "Left hand" };

const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const midiOf = (step, alter, octave) => 12 * (octave + 1) + PC[LETTERS.indexOf(step)] + alter;

// The key's alteration of each letter (fifths −7…7).
export function keyAlters(fifths) {
  const a = { C: 0, D: 0, E: 0, F: 0, G: 0, A: 0, B: 0 };
  for (let i = 0; i < fifths; i++) a["FCGDAEB"[i]] = 1;
  for (let i = 0; i < -fifths; i++) a["BEADGCF"[i]] = -1;
  return a;
}

// One pitch: "C#4", "eb", "Bn3" → { step, acc (null: the key's), oct (null: nearest) } | null
function pitchOf(s) {
  const m = /^([A-Ga-g])(##|bb|#|b|n|x|♯|♭|♮)?(-?\d)?$/.exec(s);
  if (!m) return null;
  const acc = m[2] === "♯" ? "#" : m[2] === "♭" ? "b" : m[2] === "♮" ? "n" : m[2] || "";
  return { step: m[1].toUpperCase(), acc: ACC_IN[acc], oct: m[3] == null ? null : Number(m[3]) };
}
const DUR_RE = "([whqest])?(\\.{0,2})(~)?";

// A part's text → its events: { kind: "note" | "rest" | "bar", notes: [{ step, alter, octave, midi }], dur, tie, from, to }.
// The key decides an unmarked note's alteration (a # / b / n written changes it for that note only:
// the bar's accidentals are worked out again when the score is written).
const notes0 = (inner) => inner.split(/[\s,]+/).filter(Boolean).length;
export function parsePart(text, { octave = 4, fifths = 0 } = {}) {
  const events = [], errors = [];
  const ka = keyAlters(fifths);
  let ref = 7 * octave + 3; // (a staff position: F of the starting octave — C…B of it are within a fourth)
  let dur = DUR.q;
  const place = (p) => {
    const l = LETTERS.indexOf(p.step);
    let oct = p.oct;
    if (oct == null) oct = Math.round((ref - l) / 7);
    ref = 7 * oct + l;
    const alter = p.acc == null ? ka[p.step] : p.acc;
    return { step: p.step, alter, octave: oct, midi: midiOf(p.step, alter, oct) };
  };
  const lenOf = (letter, dots) => {
    if (letter) {
      let d = DUR[letter], add = d;
      for (let i = 0; i < dots.length; i++) { add /= 2; d += add; }
      dur = Math.round(d);
    }
    return dur;
  };
  const re = /\[[^\]]*\]?\S*|\||[^\s[|]+/g;
  let m;
  while ((m = re.exec(text || ""))) {
    const tok = m[0], from = m.index, to = from + tok.length;
    if (tok === "|") { events.push({ kind: "bar", notes: [], dur: 0, tie: false, from, to }); continue; }
    if (tok[0] === "[") {
      const close = tok.indexOf("]");
      const inner = close < 0 ? tok.slice(1) : tok.slice(1, close), rest = close < 0 ? "" : tok.slice(close + 1);
      // (v209: "!" after the bracket — a chord put in whole from the chords panel, locked: it moves
      // by octaves, its notes together)
      const d = new RegExp(`^(?:!)?${DUR_RE}$`).exec(rest), lock = rest[0] === "!" && notes0(inner) > 1;
      const ps = inner.split(/[\s,]+/).filter(Boolean).map(pitchOf);
      if (close < 0 || !d || !ps.length || ps.some((p) => !p)) { errors.push({ from, to, text: tok }); continue; }
      const save = ref;
      const notes = ps.map(place);
      ref = 7 * notes[0].octave + LETTERS.indexOf(notes[0].step); // (the next note is nearest the chord's first)
      void save;
      events.push({ kind: "note", notes, dur: lenOf(d[1], d[2]), tie: !!d[3], from, to, ...(lock ? { lock: true } : {}) });
      continue;
    }
    const r = new RegExp(`^[rR]${DUR_RE}$`).exec(tok);
    if (r) { events.push({ kind: "rest", notes: [], dur: lenOf(r[1], r[2]), tie: false, from, to }); continue; }
    // (v166) "x": a rest that only fills — the editor's background, written over freely
    const f = new RegExp(`^[xX]${DUR_RE}$`).exec(tok);
    if (f) { events.push({ kind: "rest", fill: true, notes: [], dur: lenOf(f[1], f[2]), tie: false, from, to }); continue; }
    const n = new RegExp(`^([A-Ga-g](?:##|bb|#|b|n|x|♯|♭|♮)?-?\\d?)${DUR_RE}$`).exec(tok);
    const p = n && pitchOf(n[1]);
    if (!p) { errors.push({ from, to, text: tok }); continue; }
    events.push({ kind: "note", notes: [place(p)], dur: lenOf(n[2], n[3]), tie: !!n[4], from, to });
  }
  return { events, errors };
}

// The state just after a text (for the page: what a note typed there would be): { ref midi, dur }.
export function stateAfter(text, opts) {
  const { events } = parsePart(text, opts);
  let last = null, dur = DUR.q;
  for (const e of events) { if (e.kind === "note") last = e.notes[0]; if (e.kind !== "bar") dur = e.dur; }
  return { last, dur };
}
export const durLetter = (d) => {
  for (const [k, v] of Object.entries(DUR)) {
    if (v === d) return k;
    if (v * 1.5 === d) return k + ".";
    if (v * 1.75 === d) return k + "..";
  }
  return null;
};
export const DURS = DUR;

// The text's tokens as the parser reads them: [{ from, to, text }]
export function tokenize(text) {
  const out = [], re = /\[[^\]]*\]?\S*|\||[^\s[|]+/g;
  let m;
  while ((m = re.exec(text || ""))) out.push({ from: m.index, to: m.index + m[0].length, text: m[0] });
  return out;
}
// A token split into its pitch (or "r", "[…]") and the rest (length, dots, tie).
export function splitToken(tok) {
  if (tok[0] === "[") { const c = tok.indexOf("]"); return c < 0 ? null : { head: tok.slice(0, c + 1), tail: tok.slice(c + 1) }; }
  const m = /^([A-Ga-g](?:##|bb|#|b|n|x|♯|♭|♮)?-?\d?|[rRxX])(.*)$/.exec(tok);
  return m ? { head: m[1], tail: m[2] } : null;
}
// A pitch written for the key, its octave only where "nearest the note before" (ref: a staff
// position, 7 × octave + letter) wouldn't give it → { text, ref }
const SHARP = [["C", 0], ["C", 1], ["D", 0], ["D", 1], ["E", 0], ["F", 0], ["F", 1], ["G", 0], ["G", 1], ["A", 0], ["A", 1], ["B", 0]];
const FLAT = [["C", 0], ["D", -1], ["D", 0], ["E", -1], ["E", 0], ["F", 0], ["G", -1], ["G", 0], ["A", -1], ["A", 0], ["B", -1], ["B", 0]];
export function pitchText(midi, ref, fifths = 0) {
  const ka = keyAlters(fifths), pc = ((midi % 12) + 12) % 12;
  let step = null, alter = 0, acc = "";
  for (const L of LETTERS) if (((PC[LETTERS.indexOf(L)] + ka[L]) % 12 + 12) % 12 === pc) { step = L; alter = ka[L]; }
  if (!step) {
    [step, alter] = (fifths < 0 ? FLAT : SHARP)[pc];
    acc = alter === ka[step] ? "" : alter === 1 ? "#" : alter === -1 ? "b" : "n";
  }
  const l = LETTERS.indexOf(step), oct = (midi - alter - PC[l]) / 12 - 1;
  const near = Math.round((ref - l) / 7);
  return { text: step + acc + (near === oct ? "" : String(oct)), ref: 7 * oct + l };
}
export const refOf = (note, octave) => (note ? 7 * note.octave + LETTERS.indexOf(note.step) : 7 * octave + 3);

export function parseLyrics(text) {
  const out = [];
  for (const word of String(text || "").split(/\s+/).filter(Boolean)) {
    if (/^_+$/.test(word)) { for (let i = 0; i < word.length; i++) out.push(null); continue; }
    const syl = word.split("-").filter((s) => s !== "");
    const open = /-$/.test(word); // ("A-" at the end: a word the next syllable goes on with)
    syl.forEach((s, i) => {
      const parts = s.split(/(_+)$/); // ("star_" = star, then held)
      const last = i === syl.length - 1 && !open;
      out.push({ text: parts[0], syllabic: syl.length === 1 && !open ? "single" : i === 0 ? "begin" : last ? "end" : "middle" });
      for (let k = 0; k < (parts[1] || "").length; k++) out.push(null);
    });
  }
  return out;
}

// A part's events into bars of `len` divisions: [[{ rest, notes [{ …pitch, tieStart, tieStop }], dur, ev, chunk, whole }]]
function layout(events, len) {
  // a tie starts only on the notes the next note event sounds again
  const next = (i) => { for (let j = i + 1; j < events.length; j++) if (events[j].kind !== "bar") return events[j]; return null; };
  const tied = events.map((e, i) => {
    if (e.kind !== "note" || !e.tie) return new Set();
    const n = next(i);
    return new Set(n && n.kind === "note" ? e.notes.map((x) => x.midi).filter((x) => n.notes.some((y) => y.midi === x)) : []);
  });
  const bars = [[]];
  let pos = 0, carry = new Set();
  const newBar = () => { bars.push([]); pos = 0; };
  events.forEach((e, i) => {
    if (e.kind === "bar") {
      if (pos > 0) { bars.at(-1).push({ rest: true, notes: [], dur: len - pos, ev: -1, chunk: 0, pad: true }); newBar(); }
      return;
    }
    let d = e.dur, chunk = 0;
    const into = e.kind === "note" ? carry : new Set();
    carry = tied[i];
    while (d > 0) {
      const take = Math.min(d, len - pos), more = d > take;
      bars.at(-1).push({
        rest: e.kind === "rest", dur: take, ev: i, chunk,
        notes: e.notes.map((n) => ({ ...n, tieStop: chunk > 0 || into.has(n.midi), tieStart: more || (!more && tied[i].has(n.midi)) })),
      });
      d -= take; pos += take; chunk++;
      if (pos >= len) newBar();
    }
  });
  if (!bars.at(-1).length && bars.length > 1) bars.pop();
  const last = bars.at(-1), used = last.reduce((a, x) => a + x.dur, 0);
  if (used > 0 && used < len) last.push({ rest: true, notes: [], dur: len - used, ev: -1, chunk: 0, pad: true });
  return bars;
}

// A length in divisions → written values (dotted where one fits), tied.
function written(d) {
  const out = [];
  while (d > 0) {
    const w = WRITTEN.find(([v]) => v <= d);
    if (!w) { out.push([d, "32nd", 0]); break; }
    out.push(w);
    d -= w[0];
  }
  return out;
}

// One staff's bars → <note> elements per bar (as strings), with ids for the page.
function staffXml(bars, { len, fifths, voice, staff, part, beat, lyrics, ids, notes, tempoSec }) {
  const out = [];
  let lyr = 0, held = new Map(); // (midi → the sound it continues)
  bars.forEach((bar, bi) => {
    const acc = new Map(); // `${step}${octave}` → alter in this bar
    const ka = keyAlters(fifths);
    let pos = 0, xml = "";
    // pieces: every written value of every item, with its place
    const pieces = [];
    for (const it of bar) {
      const ws = it.rest && it.dur === len && bar.length === 1 ? [[len, null, 0]] : written(it.dur);
      ws.forEach((w, k) => { pieces.push({ it, w, k, n: ws.length, at: pos }); pos += w[0]; });
    }
    // beams: eighths and shorter inside one beat, two or more in a row
    const beamOf = new Map();
    let run = [];
    const flush = () => {
      if (run.length >= 2) run.forEach((p, i) => {
        const b = [i === 0 ? "begin" : i === run.length - 1 ? "end" : "continue"];
        const short = (q) => q && (q.w[1] === "16th" || q.w[1] === "32nd");
        if (short(p)) b.push(short(run[i - 1]) && short(run[i + 1]) ? "continue" : short(run[i - 1]) ? "end" : short(run[i + 1]) ? "begin" : i === 0 ? "forward hook" : "backward hook");
        beamOf.set(p, b);
      });
      run = [];
    };
    for (const p of pieces) {
      const beamable = !p.it.rest && p.w[0] < 24 && p.w[1] !== "quarter";
      const sameBeat = run.length && Math.floor(run[0].at / beat) === Math.floor(p.at / beat) && Math.floor((p.at + p.w[0] - 1) / beat) === Math.floor(p.at / beat);
      if (!beamable) { flush(); continue; }
      if (!sameBeat) flush();
      if (Math.floor((p.at + p.w[0] - 1) / beat) !== Math.floor(p.at / beat)) { flush(); continue; }
      run.push(p);
    }
    flush();
    for (const p of pieces) {
      const { it, w, k, n } = p;
      const [d, type, dots] = w;
      const tStart = (bi * len + p.at) / DIV;
      const idBase = `c${part[0]}${it.ev < 0 ? `p${bi}x${p.at}` : `${it.ev}x${it.chunk}x${k}`}`;
      if (it.rest) {
        xml += `<note id="${idBase}"><rest${type ? "" : ' measure="yes"'}/><duration>${d}</duration><voice>${voice}</voice>${type ? `<type>${type}</type>${"<dot/>".repeat(dots)}` : ""}${staff ? `<staff>${staff}</staff>` : ""}</note>`;
        if (it.ev >= 0) ids.set(idBase, { part, ev: it.ev });
        continue;
      }
      const sound = [];
      it.notes.forEach((nt, j) => {
        const id = it.notes.length > 1 ? `${idBase}y${j}` : idBase;
        ids.set(id, { part, ev: it.ev });
        const stop = k > 0 || nt.tieStop, start = k < n - 1 || nt.tieStart;
        const key = `${nt.step}${nt.octave}`;
        const now = acc.has(key) ? acc.get(key) : ka[nt.step];
        let showAcc = "";
        if (nt.alter !== now) { if (!stop) showAcc = `<accidental>${ACC_OUT[nt.alter] || "natural"}</accidental>`; acc.set(key, nt.alter); }
        else if (!stop && acc.has(key) === false && nt.alter !== ka[nt.step]) showAcc = `<accidental>${ACC_OUT[nt.alter]}</accidental>`;
        const beams = j === 0 && beamOf.has(p) ? beamOf.get(p).map((b, l) => `<beam number="${l + 1}">${b}</beam>`).join("") : "";
        let lyric = "";
        if (lyrics && j === 0 && k === 0 && !nt.tieStop) {
          const sy = lyrics[lyr++];
          if (sy) lyric = `<lyric number="1"><syllabic>${sy.syllabic}</syllabic><text>${esc(sy.text)}</text></lyric>`;
        }
        const ties = (stop ? '<tie type="stop"/>' : "") + (start ? '<tie type="start"/>' : "");
        const tied = (stop ? '<tied type="stop"/>' : "") + (start ? '<tied type="start"/>' : "");
        xml += `<note id="${id}">${j ? "<chord/>" : ""}<pitch><step>${nt.step}</step>${nt.alter ? `<alter>${nt.alter}</alter>` : ""}<octave>${nt.octave}</octave></pitch><duration>${d}</duration>${ties}<voice>${voice}</voice><type>${type}</type>${"<dot/>".repeat(dots)}${showAcc}${staff ? `<staff>${staff}</staff>` : ""}${beams}${tied ? `<notations>${tied}</notations>` : ""}${lyric}</note>`;
        // what sounds: a tie continues the note before
        const prev = stop ? held.get(nt.midi) : null;
        if (prev) { prev.dur += d / DIV * tempoSec; prev.ids.push(id); }
        else { const s = { part, t: tStart * tempoSec, dur: d / DIV * tempoSec, midi: nt.midi, ids: [id] }; notes.push(s); sound.push(s); held.set(nt.midi, s); }
        if (!start) held.delete(nt.midi); else if (prev) held.set(nt.midi, prev);
      });
    }
    out.push(xml);
  });
  return out;
}

export const timeOf = (t) => {
  const m = /^(\d+)\/(\d+)$/.exec(t || "");
  const beats = m ? Math.max(1, Math.min(16, Number(m[1]))) : 4, type = m && [2, 4, 8, 16].includes(Number(m[2])) ? Number(m[2]) : 4;
  return { beats, type, len: (beats * 4 * DIV) / type, beat: type === 8 && beats % 3 === 0 && beats > 3 ? 36 : type === 8 ? 12 : type === 2 ? 48 : 24 };
};

export function buildScore(src) {
  const s = { title: "", tempo: 90, time: "4/4", fifths: 0, mode: "major", voice: "", lyrics: "", rh: "", lh: "", ...src };
  const fifths = Math.max(-7, Math.min(7, Math.round(Number(s.fifths) || 0)));
  const tempo = Math.max(20, Math.min(300, Math.round(Number(s.tempo) || 90)));
  const T = timeOf(s.time);
  const errors = [], ids = new Map(), notes = [];
  const parts = {};
  for (const p of ["voice", "rh", "lh"]) {
    const r = parsePart(s[p], { octave: START_OCTAVE[p], fifths });
    for (const e of r.errors) errors.push({ part: p, ...e });
    parts[p] = { events: r.events, has: r.events.some((e) => e.kind !== "bar"), bars: layout(r.events, T.len) };
    for (const b of parts[p].bars) for (const it of b) if (it.ev >= 0) it.from = r.events[it.ev].from;
  }
  const lyrics = parseLyrics(s.lyrics);
  const hasVoice = parts.voice.has || lyrics.length > 0, hasPiano = parts.rh.has || parts.lh.has;
  const nBars = Math.max(1, ...["voice", "rh", "lh"].filter((p) => parts[p].has).map((p) => parts[p].bars.length));
  const rest = () => [{ rest: true, notes: [], dur: T.len, ev: -1, chunk: 0, pad: true }];
  for (const p of ["voice", "rh", "lh"]) {
    if (!parts[p].has) parts[p].bars = [];
    while (parts[p].bars.length < nBars) parts[p].bars.push(rest());
  }
  const sec = 60 / tempo;
  const common = { len: T.len, fifths, beat: T.beat, ids, notes, tempoSec: sec };
  const keyXml = `<key><fifths>${fifths}</fifths><mode>${s.mode === "minor" ? "minor" : "major"}</mode></key>`;
  const timeXml = `<time><beats>${T.beats}</beats><beat-type>${T.type}</beat-type></time>`;
  const tempoXml = `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${tempo}</per-minute></metronome></direction-type><sound tempo="${tempo}"/></direction>`;
  const final = '<barline location="right"><bar-style>light-heavy</bar-style></barline>';
  const list = [], body = [];
  let first = true;
  if (hasVoice || !hasPiano) {
    const vn = parts.voice.events.filter((e) => e.kind === "note");
    const avg = vn.length ? vn.reduce((a, e) => a + e.notes[0].midi, 0) / vn.length : 67;
    const clef = avg < 55 ? "<clef><sign>F</sign><line>4</line></clef>" : "<clef><sign>G</sign><line>2</line></clef>";
    const v = staffXml(parts.voice.bars, { ...common, voice: 1, staff: 0, part: "voice", lyrics });
    list.push('<score-part id="P1"><part-name>Voice</part-name><score-instrument id="P1-I1"><instrument-name>Voice</instrument-name></score-instrument><midi-instrument id="P1-I1"><midi-channel>1</midi-channel><midi-program>53</midi-program></midi-instrument></score-part>');
    body.push(`<part id="P1">${v.map((x, i) => `<measure number="${i + 1}">${i === 0 ? `<attributes><divisions>${DIV}</divisions>${keyXml}${timeXml}${clef}</attributes>${tempoXml}` : ""}${x}${i === nBars - 1 ? final : ""}</measure>`).join("")}</part>`);
    first = false;
  }
  if (hasPiano) {
    const r = staffXml(parts.rh.bars, { ...common, voice: 1, staff: 1, part: "rh" });
    const l = staffXml(parts.lh.bars, { ...common, voice: 5, staff: 2, part: "lh" });
    list.push('<score-part id="P2"><part-name>Piano</part-name><score-instrument id="P2-I1"><instrument-name>Piano</instrument-name></score-instrument><midi-instrument id="P2-I1"><midi-channel>2</midi-channel><midi-program>1</midi-program></midi-instrument></score-part>');
    body.push(`<part id="P2">${r.map((x, i) => `<measure number="${i + 1}">${i === 0 ? `<attributes><divisions>${DIV}</divisions>${keyXml}${timeXml}<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>${first ? tempoXml : ""}` : ""}${x}<backup><duration>${T.len}</duration></backup>${l[i]}${i === nBars - 1 ? final : ""}</measure>`).join("")}</part>`);
  }
  const title = String(s.title || "").trim() || "Untitled";
  const keep = JSON.stringify({ v: 1, title, tempo, time: `${T.beats}/${T.type}`, fifths, mode: s.mode === "minor" ? "minor" : "major", voice: s.voice || "", lyrics: s.lyrics || "", rh: s.rh || "", lh: s.lh || "" });
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0"><work><work-title>${esc(title)}</work-title></work><movement-title>${esc(title)}</movement-title><identification><encoding><software>Resonate Compose</software></encoding><miscellaneous><miscellaneous-field name="resonate-compose">${esc(keep)}</miscellaneous-field></miscellaneous></identification><part-list>${list.join("")}</part-list>${body.join("")}</score-partwise>
`;
  notes.sort((a, b) => a.t - b.t);
  // (each id's event counted without bar lines: the editor's index)
  const kOf = {};
  for (const p of ["voice", "rh", "lh"]) { let k = 0; kOf[p] = parts[p].events.map((e) => (e.kind === "bar" ? -1 : k++)); }
  for (const v of ids.values()) { v.k = kOf[v.part][v.ev]; if (parts[v.part].events[v.ev]?.fill) v.fill = true; }
  return { xml, ids, notes, errors, bars: nBars, len: (nBars * T.len / DIV) * sec, empty: !parts.voice.has && !hasPiano && !lyrics.length };
}

export function readSource(xml) {
  const m = /<miscellaneous-field name="resonate-compose">([\s\S]*?)<\/miscellaneous-field>/.exec(String(xml || ""));
  if (!m) return null;
  const txt = m[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  try { const s = JSON.parse(txt); return s && typeof s === "object" ? s : null; } catch { return null; }
}

export { PART_NAMES };

// --- Editing as events (v147: the Score's edit mode works on these; the text is written back) ----
// An event: { kind: "note" | "rest", notes: [{ step, alter, octave, midi }], dur (divisions), tie }.

// A pitch spelled for the key: its own letter where the key has one, else ♯ (♭ in a flat key).
export function spell(midi, fifths = 0) {
  const ka = keyAlters(fifths), pc = ((midi % 12) + 12) % 12;
  let step = null, alter = 0;
  for (const L of LETTERS) if (((PC[LETTERS.indexOf(L)] + ka[L]) % 12 + 12) % 12 === pc) { step = L; alter = ka[L]; }
  if (!step) [step, alter] = (fifths < 0 ? FLAT : SHARP)[pc];
  const octave = (midi - alter - PC[LETTERS.indexOf(step)]) / 12 - 1;
  return { step, alter, octave, midi };
}
export const pitchOfStep = (step, alter, octave) => ({ step, alter, octave, midi: midiOf(step, alter, octave) });
export const posOf = (n) => 7 * n.octave + LETTERS.indexOf(n.step);
// a staff position (7 × octave + letter) moved to a note with the key's alteration
export function stepTo(pos, fifths) {
  const l = ((pos % 7) + 7) % 7, step = LETTERS[l], octave = (pos - l) / 7;
  return pitchOfStep(step, keyAlters(fifths)[step], octave);
}

export const partEvents = (text, opts) => parsePart(text, opts).events.filter((e) => e.kind !== "bar")
  .map((e) => ({ kind: e.kind, notes: e.notes.map((n) => ({ ...n })), dur: e.dur, tie: e.tie, ...(e.fill ? { fill: true } : {}), ...(e.lock ? { lock: true } : {}) }));
export const totalOf = (evs) => evs.reduce((a, e) => a + e.dur, 0);
// (a length → written values, longest first: a note split this way is tied)
export const pieces = (d) => written(d).map((w) => w[0]);

// Rests filling [a, b) — a rest a beat, the part of a beat before / after a boundary on its own.
export function restsBetween(a, b, beat) {
  const out = [];
  for (let pos = a; pos < b;) {
    const next = Math.min(b, (Math.floor(pos / beat) + 1) * beat);
    for (const d of pieces(next - pos)) out.push({ kind: "rest", notes: [], dur: d, tie: false, fill: true });
    pos = next;
  }
  return out;
}

// Events → the part's text: each length only where it changes, each octave only where "nearest
// the note before" wouldn't give it, a bar line where a bar ends.
export function partText(events, { octave = 4, fifths = 0 } = {}, len = 96) {
  const ka = keyAlters(fifths);
  const MARK = { "-2": "bb", "-1": "b", 0: "n", 1: "#", 2: "##" };
  let ref = 7 * octave + 3, cur = DUR.q, pos = 0;
  const out = [];
  const name = (n) => {
    const l = LETTERS.indexOf(n.step), near = Math.round((ref - l) / 7);
    const t = n.step + (n.alter === ka[n.step] ? "" : MARK[n.alter] ?? "") + (near === n.octave ? "" : String(n.octave));
    ref = 7 * n.octave + l;
    return t;
  };
  const total = totalOf(events);
  events.forEach((e) => {
    const ds = durLetter(e.dur) ? [e.dur] : pieces(e.dur);
    ds.forEach((d, k) => {
      const lt = d === cur ? "" : durLetter(d) || "q";
      cur = d;
      const tie = e.kind === "note" && (k < ds.length - 1 || e.tie) ? "~" : "";
      if (e.kind === "rest") out.push((e.fill ? "x" : "r") + lt);
      else if (e.notes.length > 1) {
        const first = ref;
        const names = e.notes.map(name);
        void first;
        ref = posOf(e.notes[0]);
        out.push(`[${names.join(" ")}]${e.lock ? "!" : ""}${lt}${tie}`);
      } else out.push(name(e.notes[0]) + lt + tie);
      pos += d;
      if (pos % len === 0 && pos < total) out.push("|");
    });
  });
  return out.join(" ");
}

// The editor's operations on one part's events (i: an event's index). Every bar stays full: a note
// made shorter leaves rests after it, one made longer takes what follows (rests, else notes).
export function setLength(evs, i, d, beat, len = 0) {
  const e = evs[i];
  if (!e || d === e.dur || d <= 0) return evs;
  const at = totalOf(evs.slice(0, i));
  if (d < e.dur) {
    const rest = restsBetween(at + d, at + e.dur, beat);
    e.dur = d;
    evs.splice(i + 1, 0, ...rest);
    return evs;
  }
  // (v163) longer over notes later in its bar: they move right instead, when the bar's rests after
  // them make the room — only rests change
  if (len && at + d <= (Math.floor(at / len) + 1) * len) {
    const barEnd = (Math.floor(at / len) + 1) * len, from = at + e.dur, to = at + d;
    let free = 0, hit = false;
    for (let k = i + 1, s = from; k < evs.length && s < barEnd; s += evs[k].dur, k++) {
      const x = evs[k];
      if (x.kind === "rest") { if (s + x.dur <= barEnd) free += x.dur; }
      else if (s < to) hit = true;
    }
    if (hit && free >= d - e.dur) {
      let need = d - e.dur, s = from;
      const out = evs.slice(0, i + 1);
      for (let k = i + 1; k < evs.length; k++) {
        const x = evs[k];
        if (need > 0 && x.kind === "rest" && s + x.dur <= barEnd) {
          const take = Math.min(need, x.dur);
          need -= take;
          if (x.dur > take) out.push({ ...x, dur: x.dur - take });
        } else out.push(x);
        s += x.dur;
      }
      e.dur = d;
      evs.splice(0, evs.length, ...tidyRests(out, beat));
      return evs;
    }
  }
  let need = d - e.dur;
  while (need > 0 && i + 1 < evs.length) {
    const n = evs[i + 1];
    if (n.dur <= need) { need -= n.dur; evs.splice(i + 1, 1); continue; }
    const left = n.dur - need, from = at + d;
    if (n.kind === "rest") evs.splice(i + 1, 1, ...restsBetween(from, from + left, beat));
    else n.dur = left;
    need = 0;
  }
  e.dur = d;
  return evs;
}
// Every run of rests split by the beat again (keep: an event left as it is); a tie into anything
// but the same pitch dropped.
function tidyRests(list, beat, keep = null) {
  const tidy = [];
  let run = null, at = 0;
  for (const e of list) {
    if (e.kind === "rest" && e.fill && e !== keep) { if (!run) run = { a: at }; }
    else { if (run) { tidy.push(...restsBetween(run.a, at, beat)); run = null; } tidy.push(e); }
    at += e.dur;
  }
  if (run) tidy.push(...restsBetween(run.a, at, beat));
  for (let i = 0; i < tidy.length; i++) {
    const e = tidy[i], n = tidy[i + 1];
    if (e.tie && !(n && n.kind === "note" && e.kind === "note" && n.notes.some((x) => e.notes.some((y) => y.midi === x.midi)))) e.tie = false;
  }
  return tidy;
}
// An event put at t (divisions) over what's there (v162: drag and drop): events it covers go, one it
// cuts keeps its start (shorter), one running past its end leaves rests; every run of rests is split
// by the beat again and a tie into anything but the same pitch dropped. from: the index of an event
// being moved (a rest where it was, first). → the placed event's index. Mutates evs.
export function placeEvent(evs, ev, t, beat, from = null) {
  if (from != null && evs[from]) evs[from] = { kind: "rest", notes: [], dur: evs[from].dur, tie: false, fill: true };
  const end = t + ev.dur, out = [];
  let pos = 0, placed = false;
  for (const e of evs) {
    const a = pos, b = pos + e.dur;
    pos = b;
    if (b <= t) { out.push(e); continue; }
    if (a >= end) { if (!placed) { out.push(ev); placed = true; } out.push(e); continue; }
    if (a < t) out.push(...(e.kind === "note" ? [{ ...e, dur: t - a, tie: false }] : restsBetween(a, t, beat)));
    if (!placed) { out.push(ev); placed = true; }
    if (b > end) out.push(...restsBetween(end, b, beat));
  }
  if (!placed) { if (pos < t) out.push(...restsBetween(pos, t, beat)); out.push(ev); }
  const tidy = tidyRests(out, beat, ev);
  evs.splice(0, evs.length, ...tidy);
  return tidy.indexOf(ev);
}
// --- v166: notes as objects ----------------------------------------------------------------------
// Fillers ("x" rests) are the background: written over freely. Everything else — notes and the rests
// put there on purpose — is an object: put in among others it moves them right (taking the first
// filler after it), taken out it closes the gap behind it (a filler after the run it was in).
export const isFill = (e) => !!(e && e.kind === "rest" && e.fill);
const fillOf = (d) => ({ kind: "rest", notes: [], dur: d, tie: false, fill: true });
// `amount` of filler taken from index `from` on (the first fillers there) → what couldn't be
function absorb(evs, from, amount) {
  for (let k = from; k < evs.length && amount > 0;) {
    const e = evs[k];
    if (isFill(e)) { const take = Math.min(amount, e.dur); amount -= take; if (take === e.dur) { evs.splice(k, 1); continue; } e.dur -= take; }
    k++;
  }
  return amount;
}
// a filler of `amount` after the run of objects from index `from` on
function release(evs, from, amount) {
  let k = from;
  while (k < evs.length && !isFill(evs[k])) k++;
  evs.splice(k, 0, fillOf(amount));
}
// Objects put at t (a group, in order): in a filler it writes over it; inside an object, before or
// after it (whichever half t is in); what follows moves right as far as the next filler takes it.
// → the group's first index. Mutates evs.
export function insertAt(evs, group, t, beat) {
  const G = group.reduce((a, e) => a + e.dur, 0);
  let pos = 0, at = evs.length;
  for (let k = 0; k < evs.length; k++) {
    const e = evs[k], a = pos, b = pos + e.dur;
    pos = b;
    if (t <= a) { at = k; break; }
    if (t < b) {
      if (isFill(e)) { evs.splice(k, 1, fillOf(t - a), fillOf(b - t)); at = k + 1; }
      else at = t - a < (b - a) / 2 ? k : k + 1;
      break;
    }
  }
  if (at === evs.length && pos < t) { evs.push(fillOf(t - pos)); at = evs.length; }
  evs.splice(at, 0, ...group);
  absorb(evs, at + group.length, G);
  const tidy = tidyRests(evs, beat);
  evs.splice(0, evs.length, ...tidy);
  return evs.indexOf(group[0]);
}
// Events i…j taken out, the gap closed behind them. → map(t): where a time before it is after it.
export function removeRange(evs, i, j, beat) {
  let a = 0, G = 0, r = 0;
  for (let k = 0; k < evs.length; k++) { if (k < i) a += evs[k].dur; else if (k <= j) G += evs[k].dur; }
  r = a + G;
  for (let k = j + 1; k < evs.length && !isFill(evs[k]); k++) r += evs[k].dur;
  const out = evs.splice(i, j - i + 1);
  release(evs, i, G);
  const tidy = tidyRests(evs, beat);
  evs.splice(0, evs.length, ...tidy);
  return { out, map: (t) => (t < a ? t : t < a + G ? a : t <= r ? t - G : t) };
}
// An object's new length: what follows moves with it (right into the next filler; left, a filler
// behind the run).
export function resize(evs, i, d, beat) {
  const e = evs[i];
  if (!e || d <= 0 || d === e.dur) return evs;
  const delta = d - e.dur;
  e.dur = d;
  if (delta > 0) absorb(evs, i + 1, delta);
  else release(evs, i + 1, -delta);
  const tidy = tidyRests(evs, beat);
  evs.splice(0, evs.length, ...tidy);
  return evs;
}
// A text from before v166 (every rest an "r"): its rests become fillers.
export const fillersOf = (text) => String(text || "").replace(/(^|\s)[rR](?=[whqest.~]*(\s|$))/g, "$1x");

// The index of the event starting at t, or covering it.
export function eventAt(evs, t) {
  let pos = 0;
  for (let i = 0; i < evs.length; i++) { if (t < pos + evs[i].dur) return i; pos += evs[i].dur; }
  return -1;
}
export const onsetOf = (evs, i) => totalOf(evs.slice(0, i));
// The parts made the same length, whole bars, at least `min` bars: rests at the end where short.
export function padParts(parts, len, beat, min = 1) {
  const end = Math.max(min * len, ...Object.values(parts).map(totalOf));
  const to = Math.ceil(end / len) * len;
  for (const evs of Object.values(parts)) { const t = totalOf(evs); if (t < to) evs.push(...restsBetween(t, to, beat)); }
  return to;
}
// The last bar cut off every part (never the only one).
export function dropBar(parts, len) {
  const end = Math.max(...Object.values(parts).map(totalOf));
  const to = (Math.ceil(end / len) - 1) * len;
  if (to < len) return false;
  for (const evs of Object.values(parts)) {
    let pos = 0, i = 0;
    for (; i < evs.length; i++) { if (pos >= to) break; if (pos + evs[i].dur > to) { evs[i].dur = to - pos; evs[i].tie = false; i++; break; } pos += evs[i].dur; }
    evs.splice(i);
  }
  return true;
}

// Words ↔ the voice's notes: the syllable a note event sings (its index in parseLyrics' list), or
// null (a rest, a note tied from the one before).
export function syllableIndex(evs, i) {
  let k = 0;
  for (let j = 0; j <= i; j++) {
    const e = evs[j];
    const cont = e.kind === "note" && j > 0 && evs[j - 1].kind === "note" && evs[j - 1].tie && evs[j - 1].notes.some((n) => n.midi === e.notes[0].midi);
    if (e.kind !== "note" || cont) { if (j === i) return null; continue; }
    if (j === i) return k;
    k++;
  }
  return null;
}
// parseLyrics' list back to text ({ text, syllabic } | null held)
export function lyricsText(list) {
  const words = [];
  let w = "";
  for (const e of list) {
    if (!e || !e.text) {
      if (w) w = w.endsWith("-") ? w.slice(0, -1) + "_-" : w + "_";
      else if (words.length) words[words.length - 1] += "_";
      else words.push("_");
      continue;
    }
    const cont = e.syllabic === "begin" || e.syllabic === "middle";
    w += e.text.replace(/[\s_-]+/g, "") + (cont ? "-" : "");
    if (!cont) { words.push(w); w = ""; }
  }
  if (w) words.push(w);
  return words.join(" ");
}
