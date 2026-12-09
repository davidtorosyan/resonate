// A melody hummed, sung or whistled → notes on the song's beat (v205; the Score's edit mode: ● in the
// editor's row, or the dock's Record while editing). No DOM: node-testable (tools/hummelodycases.mjs).
//
//   segment(frames)                     frames [{ t (s), midi | null }] → notes [{ t0, t1, midi }]
//   tuneOffset(notes)                   the singer's tuning against A440, in semitones (−0.5…0.5)
//   octaveFor(notes)                    semitones to move by so a whistle lands on the staff (0 or −12k)
//   quantize(notes, { bpm, beat, len }) → events [{ kind, notes, dur, tie }] from song time 0 (divisions,
//                                       a quarter = 24), with their onset `at` of the first
//   transcribe(frames, opts)            all of it: { events, notes, shift, offset }

export const DIV = 24;
const SMOOTH_S = 0.1;   // median window for the pitch line
const SPLIT_ST = 0.6;   // a note splits when the pitch sits this far (semitones) from its median…
const SPLIT_S = 0.08;   // …for this long
const GAP_S = 0.07;     // an unvoiced gap this long ends a note
const MIN_S = 0.08;     // shorter notes are dropped
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export function segment(frames) {
  const v = frames.filter((f) => f && Number.isFinite(f.t)).sort((a, b) => a.t - b.t);
  // a 100 ms median of the voiced frames around each frame (glitches, octave jumps of one frame gone)
  const sm = v.map((f, i) => {
    if (f.midi == null) return null;
    const w = [];
    for (let j = i; j >= 0 && f.t - v[j].t <= SMOOTH_S / 2; j--) if (v[j].midi != null) w.push(v[j].midi);
    for (let j = i + 1; j < v.length && v[j].t - f.t <= SMOOTH_S / 2; j++) if (v[j].midi != null) w.push(v[j].midi);
    return median(w);
  });
  const out = [];
  let cur = null, off = null, lastT = 0, dip = null;
  const close = (end) => { if (cur && end - cur.t0 >= MIN_S) out.push({ t0: cur.t0, t1: end, midi: median(cur.ps), ...(cur.struck ? { struck: true } : {}) }); cur = null; off = null; dip = null; };
  for (let i = 0; i < v.length; i++) {
    const t = v[i].t, p = sm[i];
    if (p == null) { if (cur && t - lastT >= GAP_S) close(lastT); continue; }
    if (cur && t - lastT >= GAP_S) close(lastT);
    if (!cur) { cur = { t0: t, ps: [p], rs: [] }; lastT = t; if (v[i].rms != null) cur.rs.push(v[i].rms); continue; }
    // the same pitch struck again: the level dips (under 40% of the note's) and comes back (over 70%)
    const r = v[i].rms;
    if (r != null && cur.rs.length >= 4) {
      const lv = median(cur.rs);
      if (r < 0.4 * lv) { if (!dip) dip = t; }
      else if (dip && r > 0.7 * lv) { const at = dip; close(at); cur = { t0: at, ps: [p], rs: [r], struck: true }; lastT = t; continue; }
    }
    if (r != null && !dip) cur.rs.push(r);
    const m = median(cur.ps.slice(-40));
    if (Math.abs(p - m) > SPLIT_ST) {
      if (!off) off = { t, k: cur.ps.length, ps: [] };
      off.ps.push(p);
      if (t - off.t >= SPLIT_S) {
        const moved = off;
        cur.ps.length = moved.k;
        close(moved.t);
        cur = { t0: moved.t, ps: moved.ps, rs: [] };
      }
    } else { off = null; cur.ps.push(p); }
    lastT = t;
  }
  close(lastT);
  return out;
}

// The circular mean of the notes' distance from equal temperament, weighted by length: someone
// whistling 30¢ sharp throughout gets their notes, not the ones above.
export function tuneOffset(notes) {
  let x = 0, y = 0;
  for (const n of notes) { const w = n.t1 - n.t0, a = 2 * Math.PI * n.midi; x += w * Math.cos(a); y += w * Math.sin(a); }
  if (!x && !y) return 0;
  return Math.atan2(y, x) / (2 * Math.PI);
}

// A whistle sounds an octave or two above where it's written (as a piccolo): the median brought to
// G5 or below. A hum or a voice stays where it was sung.
export function octaveFor(notes) {
  const m = median(notes.map((n) => n.midi));
  let s = 0;
  while (m != null && m + s > 79) s -= 12;
  return s;
}

// Notes → events on a grid (a 16th, or an 8th for a slow song's tune), from song time 0.
export function quantize(notes, { bpm = 90, len = 96, grid = 6 } = {}) {
  const sd = 60 / bpm / DIV; // seconds a division
  const q = [];
  for (const n of notes) {
    // (an end leans later: a sung note is let go a little early)
    let a = Math.round(n.t0 / sd / grid) * grid, b = a + Math.max(1, Math.ceil((n.t1 - n.t0) / sd / grid - 0.25)) * grid;
    if (a < 0) a = 0;
    if (q.length && a < q[q.length - 1].b) a = q[q.length - 1].b;
    if (b <= a) b = a + grid;
    // the same pitch again at once: one note held (a breath in a held note) unless there was a gap
    q.push({ a, b, midi: Math.round(n.midi) });
  }
  // a short gap (a 16th or less) before the next note is a breath, not a rest: the note runs on
  for (let i = 0; i + 1 < q.length; i++) if (q[i + 1].a - q[i].b <= grid && q[i + 1].a > q[i].b) q[i].b = q[i + 1].a;
  const ev = [];
  let pos = q.length ? q[0].a - (q[0].a % len) : 0; // from the bar the first note is in
  const start = pos;
  const push = (kind, midi, d) => {
    // split at the bar lines (a note goes on tied)
    while (d > 0) {
      const room = len - (pos % len), take = Math.min(room, d);
      ev.push({ kind, notes: kind === "note" ? [{ midi }] : [], dur: take, tie: kind === "note" && take < d });
      pos += take; d -= take;
    }
  };
  for (const n of q) {
    if (n.a > pos) push("rest", null, n.a - pos);
    push("note", n.midi, n.b - n.a);
  }
  return { events: ev, at: start, end: pos };
}

export function transcribe(frames, { bpm = 90, len = 96, grid } = {}) {
  const raw = segment(frames);
  const offset = tuneOffset(raw);
  const tuned = raw.map((n) => ({ ...n, midi: n.midi - offset }));
  // merge neighbours that round to the same pitch with no gap between them (a wobble split them)
  const notes = [];
  for (const n of tuned) {
    const p = notes[notes.length - 1];
    if (p && !n.struck && Math.round(p.midi) === Math.round(n.midi) && n.t0 - p.t1 < 0.03) p.t1 = n.t1;
    else notes.push({ ...n });
  }
  const shift = octaveFor(notes);
  const placed = notes.map((n) => ({ ...n, midi: n.midi + shift }));
  const g = grid ?? (bpm >= 140 ? 12 : 6);
  return { ...quantize(placed, { bpm, len, grid: g }), notes: placed, shift, offset };
}
