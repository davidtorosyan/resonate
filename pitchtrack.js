// Pitch over time for a recording, and its notes — wherever it's worked out. The app asks
// trackPitch(audio, opts) and doesn't care which engine answers: "local" (this file: the same YIN
// as the live readers, pitch.js) today; a remote engine (athena, the Windows PC: Conductor's runner)
// can register itself with registerEngine and be asked by name. No DOM: tools/pitchtrackcases.mjs.
import { createYin, FFT_SIZE, TAIL_SAMPLES, MIN_RMS, MIN_CLARITY, MIN_FREQ, MAX_FREQ } from "./pitch.js?v=231";
import { median } from "./music.js?v=231";

// The Record page's two readings of a take (v230). NORMAL = what the live take does (pitch.js's gates,
// record.js's segmentation); GENEROUS forgives: quieter and breathier sound still has a pitch, a
// frame an octave off its neighbours is folded back, and wobbles, scoops and short dropouts stay one note.
export const NORMAL = {
  gate: MIN_RMS, tail: true, clarity: MIN_CLARITY, yin: 0.2,
  smoothMs: 100, splitMs: 80, gapMs: 70, minNoteMs: 60, octaves: false,
};
export const GENEROUS = {
  gate: MIN_RMS / 2, tail: false, clarity: 0.6, yin: 0.2, yinFallback: 0.3, decimate: 2, hop: 1 / 60,
  // v231: notes found by the words' own edges — the level at each window's middle dropping
  // (a consonant, a gap between words) — and a pitch change judged on a short median, so short
  // words stay notes; v230's 180 ms median and 90 ms floor folded them into their neighbours.
  gapMs: 180, minNoteMs: 45, octaves: true, generous: true,
  quiet: 0.3, articMs: 15, dipLo: 0.4, dipHi: 0.7, shortMs: 50, splitMs: 50, away: 0.7,
  absorbMs: 150, absorb: 3, glide: 0.6,
};

const HOP = 1 / 60; // a frame per display frame, as the live take

// Frames [{ t, midi | null, rms, clarity }] for samples (Float32Array) at sampleRate; t = the
// window's newest sample, from `start` (s). opts: gate (rms), tail (the newest TAIL_SAMPLES must
// pass the gate too), clarity, yin (YIN's dip threshold; yinFallback a looser one tried only when
// nothing passes it — v230's 0.3 alone read some vowels a tone sharp), maxFreq, hop (s).
// decimate: read at sampleRate / d (a low-passed copy; the same ~85 ms window): d² less work.
export function pitchTrack(samples, sampleRate, opts = {}) {
  const o = { ...NORMAL, maxFreq: MAX_FREQ, hop: HOP, start: 0, decimate: 1, ...opts };
  if (o.decimate > 1) {
    const d = o.decimate, out = new Float32Array(Math.floor(samples.length / d));
    // a short low-pass (a 4-tap moving average per output sample) before keeping every d-th
    for (let i = 0; i < out.length; i++) {
      let a = 0, c = 0;
      for (let k = i * d - d + 1; k <= i * d + d - 1; k++) if (k >= 0 && k < samples.length) { a += samples[k] * (d - Math.abs(k - i * d)); c += d - Math.abs(k - i * d); }
      out[i] = a / c;
    }
    samples = out; sampleRate /= d;
  }
  const size = FFT_SIZE / o.decimate, tailN = TAIL_SAMPLES / o.decimate;
  const detect = createYin(sampleRate, size, o.maxFreq, o.yin, o.yinFallback || null);
  const buf = new Float32Array(size);
  const out = [];
  const step = Math.max(1, Math.round(o.hop * sampleRate));
  for (let end = size; end <= samples.length; end += step) {
    buf.set(samples.subarray(end - size, end));
    let sq = 0, tq = 0;
    for (let i = 0; i < size; i++) sq += buf[i] * buf[i];
    for (let i = size - tailN; i < size; i++) tq += buf[i] * buf[i];
    const rms = Math.sqrt(sq / size), tail = Math.sqrt(tq / tailN);
    // the level at the window's middle (where its pitch belongs): a word's edges, a consonant
    let mq = 0;
    for (let i = (size - tailN) >> 1, e = i + tailN; i < e; i++) mq += buf[i] * buf[i];
    const mid = Math.sqrt(mq / tailN);
    let midi = null, clarity = 0;
    if (rms > o.gate && (!o.tail || tail > o.gate)) {
      const r = detect(buf);
      if (r) {
        clarity = r.clarity;
        if (r.clarity > o.clarity && r.freq >= MIN_FREQ && r.freq <= o.maxFreq) midi = 69 + 12 * Math.log2(r.freq / 440);
      }
    }
    out.push({ t: o.start + end / sampleRate, midi, rms, clarity, mid });
  }
  return out;
}

// A voiced frame (or a run up to 120 ms) an octave from the pitch around it (the median of the
// voiced frames within 200 ms either side) is folded back to it: YIN's octave slips.
export function repairOctaves(frames, { win = 0.2 } = {}) {
  const out = frames.map((f) => ({ ...f }));
  const voiced = out.filter((f) => f.midi != null);
  let lo = 0, hi = 0;
  for (const f of voiced) {
    while (voiced[lo].t < f.t - win) lo++;
    while (hi < voiced.length && voiced[hi].t <= f.t + win) hi++;
    const around = voiced.slice(lo, hi).map((g) => g.midi);
    if (around.length < 5) continue;
    const med = median(around);
    for (const k of [12, -12, 24, -24]) {
      if (Math.abs(f.midi - k - med) < 0.6 && Math.abs(f.midi - med) > 6) { f.midi -= k; f.fixed = true; break; }
    }
  }
  return out;
}

// Notes from frames, as record.js does live (same rules, as one pass): a note goes on while the
// smoothed pitch (median over smoothMs) stays within 50¢ of it; it splits when that pitch sits
// away splitMs, ends on an unvoiced gap ≥ gapMs; notes under minNoteMs are dropped, and two
// same-pitch neighbours closer than gapMs are joined. → [{ start, end, note, cents, samples }]
export function segmentFrames(frames, p = NORMAL) {
  if (p.generous) return segmentGenerous(frames, p);
  const segs = [];
  let cur = null, pend = null, smooth = [], lastVoiced = -Infinity;
  const fresh = (start, samples) => ({ start, end: start, samples: [...samples], note: Math.round(median(samples)) });
  const close = () => {
    if (cur && (cur.end - cur.start) * 1000 >= p.minNoteMs) {
      cur.cents = Math.round((median(cur.samples) - cur.note) * 100);
      const prev = segs[segs.length - 1];
      if (prev && prev.note === cur.note && (cur.start - prev.end) * 1000 < p.gapMs) {
        prev.samples.push(...cur.samples);
        prev.end = cur.end;
        prev.cents = Math.round((median(prev.samples) - prev.note) * 100);
      } else segs.push(cur);
    }
    cur = null; pend = null; smooth = [];
  };
  for (const { t, midi } of frames) {
    if (midi == null) {
      if (cur && (t - lastVoiced) * 1000 >= p.gapMs) close();
      continue;
    }
    lastVoiced = t;
    smooth.push({ t, midi });
    while (smooth.length && (t - smooth[0].t) * 1000 > p.smoothMs) smooth.shift();
    const sm = median(smooth.map((s) => s.midi));
    if (!cur) { cur = fresh(t, [midi]); continue; }
    if (Math.abs(sm - cur.note) > 0.5) {
      if (!pend) pend = { start: t, samples: [] };
      pend.samples.push(midi);
      if ((t - pend.start) * 1000 >= p.splitMs) {
        const q = pend;
        cur.end = Math.min(cur.end, q.start);
        close();
        cur = fresh(q.start, q.samples);
        cur.end = t;
        smooth = [{ t, midi }];
      }
    } else {
      if (pend) { cur.samples.push(...pend.samples); pend = null; }
      cur.samples.push(midi);
      cur.end = t;
      cur.note = Math.round(median(cur.samples));
    }
  }
  close();
  return p.absorb ? absorbShort(segs, p) : segs;
}

// Generous notes (v231). A note is a stretch of voice between its edges:
// - a quiet stretch ≥ articMs (the level at the window's middle under `quiet` × the note's level:
//   the gap between two words, a stop consonant) ends it;
// - a dip (under dipLo × the level, back over dipHi) inside voicing splits it there (an l, n, m);
// - the pitch moving: a short median (shortMs) more than half a semitone from the note for splitMs,
//   those frames' median at least `away` from it (a ±70¢ vibrato never gets there);
// - unpitched sound that stays loud (a breathy patch, YIN losing the pitch) bridges up to gapMs.
// Pitch comes only from the note's own frames (not the quiet ones at its edges). Frames without
// `mid` (the live take's) fall back on `rms`, and without either on the pitch alone.
function segmentGenerous(frames, p) {
  const segs = [];
  const lvlOf = (f) => (f.mid ?? f.rms ?? null);
  let cur = null, quietAt = null, dip = null, pend = null, short = [], lastVoiced = -Infinity;
  const close = (end) => {
    if (cur) {
      cur.end = Math.max(cur.start, end ?? cur.end);
      if ((cur.end - cur.start) * 1000 >= p.minNoteMs && cur.samples.length) {
        cur.note = Math.round(median(cur.samples));
        cur.cents = Math.round((median(cur.samples) - cur.note) * 100);
        delete cur.lv; delete cur.lvs; delete cur.ts;
        segs.push(cur);
      }
    }
    cur = null; quietAt = null; dip = null; pend = null; short = [];
  };
  const open = (t, midi, lv) => {
    cur = { start: t, end: t, samples: [midi], ts: [t], note: Math.round(midi), lvs: lv != null ? [lv] : [], lv };
    short = [{ t, midi }];
  };
  for (const f of frames) {
    const { t, midi } = f, lv = lvlOf(f);
    const level = cur && cur.lv != null && cur.lvs.length >= 3 ? cur.lv : null;
    const quiet = lv != null && (level != null ? lv < p.quiet * level : lv < p.gate);
    if (cur && quiet) {
      if (quietAt == null) quietAt = t;
      if ((t - quietAt) * 1000 >= p.articMs) close(quietAt);
      continue;
    }
    if (!cur && quiet) continue;
    if (midi == null) {
      if (cur && (t - lastVoiced) * 1000 >= p.gapMs) close(lastVoiced);
      continue;
    }
    quietAt = null;
    lastVoiced = t;
    if (!cur) { open(t, midi, lv); continue; }
    // a dip inside the voicing: the same (or another) note struck again
    if (level != null && lv != null) {
      if (lv < p.dipLo * level) { if (!dip || lv < dip.lv) dip = { t, lv }; }
      else if (dip && lv > p.dipHi * level) {
        const at = dip.t;
        close(at); open(t, midi, lv); lastVoiced = t;
        continue;
      }
    }
    short.push({ t, midi });
    while (short.length && (t - short[0].t) * 1000 > p.shortMs) short.shift();
    const sm = median(short.map((s) => s.midi)), center = median(cur.samples); // (unrounded: a vibrato's middle)
    if (Math.abs(sm - center) > 0.5) {
      if (!pend) pend = { start: t, samples: [], ts: [] };
      pend.samples.push(midi); pend.ts.push(t);
      if ((t - pend.start) * 1000 >= p.splitMs && Math.abs(median(pend.samples) - center) >= p.away) {
        const q = pend, to = median(q.samples);
        // the short median lags a frame or two: frames already nearer the new pitch go with it
        let start = q.start;
        while (cur.samples.length > 2 && Math.abs(cur.samples[cur.samples.length - 1] - to) < Math.abs(cur.samples[cur.samples.length - 1] - center)) {
          q.samples.unshift(cur.samples.pop());
          start = cur.ts.pop();
        }
        cur.end = Math.min(cur.end, start);
        close(start);
        cur = { start, end: t, samples: q.samples, ts: [], note: Math.round(to), lvs: lv != null ? [lv] : [], lv, slur: true };
        short = [{ t, midi }];
        continue;
      }
    } else if (pend) { cur.samples.push(...pend.samples); cur.ts.push(...pend.ts); pend = null; }
    if (!pend) { cur.samples.push(midi); cur.ts.push(t); cur.note = Math.round(median(cur.samples)); }
    cur.end = t;
    if (lv != null && !dip) { cur.lvs.push(lv); cur.lv = median(cur.lvs); }
  }
  close(cur && cur.end);
  return absorbShort(unwobble(segs), p);
}

// A wide, slow vibrato read as notes: four or more pieces in a row joined only by the pitch moving
// (no edge between them), on two notes a semitone apart, each ≤ 300 ms, are one note; and two such
// pieces on the same note are one.
function unwobble(segs) {
  const out = [];
  const join = (run) => {
    const all = run.flatMap((x) => x.samples), m = median(all), note = Math.round(m);
    return { start: run[0].start, end: run[run.length - 1].end, samples: all, note, cents: Math.round((m - note) * 100), slur: run[0].slur };
  };
  for (let i = 0; i < segs.length; ) {
    let j = i + 1;
    const touch = (k) => segs[k].slur && segs[k].start - segs[k - 1].end < 0.04;
    while (j < segs.length && touch(j) && Math.abs(segs[j].note - segs[i].note) <= 1 && segs[j].end - segs[j].start <= 0.3) j++;
    const run = segs.slice(i, j), two = new Set(run.map((x) => x.note)).size === 2;
    for (const x of run.length >= 4 && two ? [join(run)] : run) {
      const prev = out[out.length - 1];
      if (prev && x.slur && x.note === prev.note && x.start - prev.end < 0.04) out[out.length - 1] = { ...join([prev, x]), slur: prev.slur };
      else out.push(x);
    }
    i = j;
  }
  for (const x of out) delete x.slur;
  return out;
}

// Generous: a short note (≤ absorbMs) running straight into a note at least `absorb` times longer,
// within two semitones and below it, its pitch gliding (moving ≥ `glide` semitones) — a scoop up into
// the note, a fall off its end — is part of it. A short note that holds its pitch, or is set apart by a
// quiet stretch, is a word of its own and stays.
function absorbShort(segs, p) {
  const out = segs.map((s) => ({ ...s, samples: [...s.samples] }));
  for (let i = 0; i < out.length; i++) {
    const s = out[i], len = s.end - s.start;
    if (len * 1000 > p.absorbMs) continue;
    const next = out[i + 1], prev = out[i - 1];
    // a scoop or a fall glides; a word sung on its own note holds it
    if (Math.max(...s.samples) - Math.min(...s.samples) < p.glide) continue;
    const fits = (o, gap) => o && o.note > s.note && o.note - s.note <= 2 && (o.end - o.start) >= p.absorb * len && gap * 1000 < 25;
    const into = fits(next, next && next.start - s.end) ? next : fits(prev, prev && s.start - prev.end) ? prev : null;
    if (!into) continue;
    into.start = Math.min(into.start, s.start);
    into.end = Math.max(into.end, s.end);
    out.splice(i--, 1);
  }
  return out;
}

// One reading of a recording: its frames (octaves repaired when asked) and notes.
export function readTake(audio, preset) {
  const frames0 = pitchTrack(audio.data, audio.sampleRate, { ...preset, start: audio.start || 0 });
  const frames = preset.octaves ? repairOctaves(frames0) : frames0;
  return { frames, segments: segmentFrames(frames, preset) };
}

// Engines: name → async (audio { data, sampleRate, start }, preset) → { frames, segments }.
// "local" reads off the page's thread in a Worker where there is one (a minute's take is a few seconds
// of work on a phone), else here.
let worker = null, seq = 0;
const waiting = new Map();
function local(audio, preset) {
  if (typeof Worker === "undefined") return Promise.resolve(readTake(audio, preset));
  if (!worker) {
    worker = new Worker("./pitchtrack-worker.js?v=231", { type: "module" }); // (pages are all in public/)
    worker.onmessage = (e) => { const w = waiting.get(e.data.id); waiting.delete(e.data.id); w?.(e.data); };
  }
  const id = ++seq, data = audio.data.slice();
  return new Promise((resolve, reject) => {
    waiting.set(id, (r) => (r.error ? reject(new Error(r.error)) : resolve(r)));
    worker.postMessage({ id, data, sampleRate: audio.sampleRate, start: audio.start || 0,
      preset: preset === NORMAL ? "normal" : "generous" }, [data.buffer]);
  });
}
const engines = { local };
export function registerEngine(name, fn) { engines[name] = fn; }
export function engineNames() { return Object.keys(engines); }
export async function trackPitch(audio, { engine = "local", preset = NORMAL } = {}) {
  const fn = engines[engine] || engines.local;
  return fn(audio, preset);
}
