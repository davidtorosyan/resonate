// Harp — tune strings by ear, from string lengths (Tools → Harp).
// A string's pitch is the open note × 1 / its length (the full length = the open note, F♯3 by default). A pluck is
// synthesised from its harmonics (exact multiples of the string's frequency, so two strings nearly in tune beat as real
// ones do); the pendant — a light finger resting on a string — leaves only the harmonics with a node where it rests
// (at ½ the octave rings, at ⅓ the twelfth). Numbers (lengths, Hz, notes, beats) are hidden until 123.

const $ = (id) => document.getElementById(id);
const stage = $("stage"), cv = $("cv"), cx = cv.getContext("2d");
const KEY = "resonate.harp";
const FOOT = 84;                   // px at the stage's foot for ▶ Start / ■
const LMIN = 0.2;
const MAXS = 16;                   // strings at most (12 by fifths + the octave + one to show the comma)                  // the shortest a string can be (of the full length)
const PLUCK_AT = 0.2;              // where a finger plucks (of the length): nearer the middle, rounder
const NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const noteName = (m) => NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
const DEFAULT = () => ({ base: 54, strings: [{ L: 1 }], snap: "strong", info: false, notes: false, pendant: null });

// ---------- state ----------
let S = load();
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null");
    if (s && Array.isArray(s.strings) && s.strings.length) {
      const d = DEFAULT();
      return { ...d, ...s, strings: s.strings.map((x) => ({ L: clamp(+x.L || 1, LMIN, 1), ...(typeof x.fixed === "string" ? { fixed: x.fixed } : {}) })), pendant: s.pendant && s.pendant.s < s.strings.length ? s.pendant : null };
    }
  } catch {}
  return DEFAULT();
}
let saveT = 0;
function save() { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} }, 200); }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
const freqOf = (i) => hz(S.base) / S.strings[i].L;

// ---------- ♪ Notes: the tunings' notes found by length ----------
// Every note of the tunings below (the pentatonic, 12 by fifths, meantone, equal temperament — `TUNINGS`), in every
// octave a string can reach. A string within 3¢ of one, plucked open there, shows a glowing ✦ above it (not for a
// note another string already has); a tap names it (the nearest piano key) and fixes it.
let CANON = null;
function noteOf(L) {
  if (!CANON) {
    const oct = new Set(["penta", "pyth", "mean", "et"].flatMap((k) => TUNINGS[k].L.map((l) => 1 / l)).filter((r) => r < 2 - 1e-9));
    CANON = [1, 2, 4].flatMap((o) => [...oct].map((r) => r * o)).filter((r) => r <= 1 / LMIN + 1e-9);
  }
  const r = 1 / L;
  for (const c of CANON) if (Math.abs(1200 * Math.log2(r / c)) < 3) return noteName(Math.round(S.base + 12 * Math.log2(c)));
  return null;
}
const fixedOn = (i) => S.notes && !!S.strings[i]?.fixed;
// a ✦ only once the string has been plucked open at that length (`heard`), and never for a note a string already has
const glowing = (i) => {
  const s = S.strings[i];
  if (!S.notes || s.fixed || drags.has("b" + i) || s.heard !== s.L) return false;
  const n = noteOf(s.L);
  return !!n && !S.strings.some((o) => o.fixed === n);
};
function tagPt(i) { const e = pt(i, S.strings[i].L); return G.land ? { x: e.x, y: e.y - 22 } : { x: e.x, y: e.y - 24 }; }

// ---------- geometry ----------
let G = null;
function layout() {
  const r = stage.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
  cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // the foot (FOOT px) holds ▶ Start / ■, centred under the strings and their grips
  const twelve = TWELVE.has(stageOf()) || tempering, foot = FOOT + (twelve && r.width < 560 ? 52 : 0);   // the switch: a row of its own on a phone
  const W = r.width, H0 = r.height, H = H0 - foot, land = W >= H, n = S.strings.length, m = 28;
  if (land) {
    const nut = m + 24, end = W - m - 24;
    const span = Math.min((H - 2 * m) / n, 110), top = (H - span * n) / 2;
    G = { W, H: H0, foot, land, nut, Lpx: end - nut, span, across: (i) => top + (n - 1 - i + 0.5) * span, dock: { x: m + 22, y: H0 - 42 } };      // the pendant's tray: the foot's left
  } else {
    const nut = H - m - 24, end = m + 40;               // room above for a ✦ or a note's tag
    const span = Math.min((W - 2 * m) / n, 90), left = (W - span * n) / 2;
    G = { W, H: H0, foot, land, nut, Lpx: nut - end, span, across: (i) => left + (i + 0.5) * span, dock: { x: m + 18, y: H0 - 42 } };
  }
  G.lens = lensOn();
  draw();
}
// 🔍 (12 notes): a plain zoom on the bridges — the screen's length runs from just past F♯4's bridge (½) to just past
// F♯3's (the full length), so the bridges' moves between the tunings are twice as large; the nut is off screen
const ZOOM = [0.48, 1.015];
const lensOn = () => !!S.zoom && (TWELVE.has(stageOf()) || !!tempering);
const zA = (a) => (G.lens ? (a - ZOOM[0]) / (ZOOM[1] - ZOOM[0]) : a);       // length → screen fraction
const zL = (u) => (G.lens ? ZOOM[0] + u * (ZOOM[1] - ZOOM[0]) : u);       // and back
// a point on string i at a (0 = the nut … 1 = the full length)
function pt(i, a) {
  const c = G.across(i);
  a = zA(a);
  return G.land ? { x: G.nut + a * G.Lpx, y: c } : { x: c, y: G.nut - a * G.Lpx };
}
const alongOf = (x, y) => zL(G.land ? (x - G.nut) / G.Lpx : (G.nut - y) / G.Lpx);
const acrossOf = (x, y) => (G.land ? y : x);

// ---------- snapping ----------
const RATIOS = [1 / 3, 1 / 2, 2 / 3, 3 / 4, 4 / 5, 5 / 6, 1, 6 / 5, 5 / 4, 4 / 3, 3 / 2, 2, 3];
// the pendant snaps to the nodes whose harmonic rings clearly (the octave, the twelfth, two octaves up) — not 1/5 or
// 1/6, whose harmonics are high and faint — with a wider pull than a bridge's
const NODES = [1 / 2, 1 / 3, 2 / 3, 1 / 4, 3 / 4];
// strong: the pendant rests only on ½, ⅓ or ⅔ — the nearest of them, wherever it's dropped on the string
const STRONG_NODES = [1 / 2, 1 / 3, 2 / 3];
const nearest = (v, list) => list.reduce((b, t) => (Math.abs(v - t) < Math.abs(v - b) ? t : b));
// pull v towards the nearest target (relative distance for lengths, absolute for fractions)
function pull(v, targets, rel) {
  if (S.snap === "off") return v;
  let best = null, bd = Infinity;
  for (const t of targets) { const d = Math.abs(v - t) / (rel ? t : 1); if (d < bd) { bd = d; best = t; } }
  if (best == null) return v;
  if (S.snap === "strong") return bd < (rel ? 0.018 : 0.045) ? best : v;
  if (bd < (rel ? 0.0025 : 0.006)) return best;
  return bd < (rel ? 0.01 : 0.025) ? best + (v - best) * 0.35 : v;  // gentle: drawn in, not stuck
}
function snapLength(i, L) {
  const t = [1];
  S.strings.forEach((s, j) => { if (j !== i) for (const r of RATIOS) { const v = s.L * r; if (v >= LMIN && v <= 1) t.push(v); } });
  return clamp(pull(L, t, true), LMIN, 1);
}

// ---------- sound ----------
let ac = null, master = null;
const voices = new Map();        // string → { src, g }
const cache = new Map();         // "f|x" → AudioBuffer
const plucks = [];               // the last plucks (debug, beats)
const plucksAt = [];             // when the last plucks sounded (a chord's level)
function makeCtx() {
  if (!ac) {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    // a soft limiter, not a compressor (one pumped: a pluck's tail swelled back after its attack)
    const lim = ac.createWaveShaper(), curve = new Float32Array(1025);
    for (let k = 0; k < 1025; k++) { const x = k / 512 - 1, a = Math.abs(x); curve[k] = Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.3 * Math.tanh((a - 0.7) / 0.3)); }
    lim.curve = curve;
    master = ac.createGain(); master.gain.value = 0.5;
    master.connect(lim).connect(ac.destination);
    ac.addEventListener("statechange", () => { if (ac?.state === "running") wake(); });
  }
  return ac;
}
function audio() {
  makeCtx();
  try { if (navigator.audioSession && navigator.audioSession.type !== "playback") navigator.audioSession.type = "playback"; } catch {}
  if (ac.state !== "running" && (!startShown() || goTap)) ac.resume().catch(() => {});   // with ▶ Start shown, only it starts the sound
  return ac;
}
// the harmonics a pluck gives: amplitude of harmonic n (plucked at PLUCK_AT; a touch at x keeps those with a node there)
function partials(f, x, sr) {
  const out = [], top = Math.min(sr * 0.45, 10000);
  for (let n = 1; n * f < top && n <= 64; n++) {
    let a = Math.sin(n * Math.PI * PLUCK_AT) / n ** 1.6;
    if (x != null) a *= Math.exp(-60 * Math.sin(n * Math.PI * x) ** 2);
    if (Math.abs(a) > 1e-4) out.push([n, a]);
  }
  return out;
}
const ringOf = (f) => clamp(2.5 + 500 / f, 2, 7);   // s: the fundamental's decay
function buffer(f, x) {
  const key = f.toFixed(3) + "|" + (x == null ? "-" : x.toFixed(4));
  if (cache.has(key)) return cache.get(key);
  // a long, even ring: the fundamental decays slowly, the upper harmonics a little faster (not a twang that
  // drops away), and the buffer fades out over its last third — never an abrupt stop
  const tau1 = ringOf(f), sr = ac.sampleRate, dur = Math.min(8, 2 * tau1), len = Math.round(dur * sr);
  const buf = ac.createBuffer(1, len, sr), d = buf.getChannelData(0);
  let ref = 0;
  for (const [, a] of partials(f, null, sr)) ref += Math.abs(a);
  const gain = (x == null ? 0.5 : 0.9) / ref;
  for (const [n, a0] of partials(f, x, sr)) {
    const tau = tau1 / (1 + 0.15 * (n - 1)), r = Math.exp(-1 / (tau * sr)), w = (2 * Math.PI * n * f) / sr;
    // each harmonic from its own phase (a fixed pseudo-random one per harmonic number): started all in step, five
    // strings at once peaked at 0.96 into the limiter and came out distorted — "too many things playing at once"
    const ph = (n * 2.399963) % (2 * Math.PI);
    const A = a0 * gain, c = 2 * r * Math.cos(w), r2 = r * r;
    const kmax = Math.min(len, Math.ceil(tau * sr * Math.log(Math.abs(A) / 1e-6 + 1)));
    let y2 = A * Math.sin(ph), y1 = A * r * Math.sin(w + ph);
    d[0] += y2; d[1] += y1;
    for (let k = 2; k < kmax; k++) { const y = c * y1 - r2 * y2; d[k] += y; y2 = y1; y1 = y; }
  }
  const att = Math.round(0.003 * sr);
  for (let k = 0; k < att && k < len; k++) d[k] *= k / att;                 // no click
  const f0 = Math.floor(len * 0.65);
  for (let k = f0; k < len; k++) d[k] *= 0.5 + 0.5 * Math.cos((Math.PI * (k - f0)) / (len - f0));
  if (cache.size > 16) cache.delete(cache.keys().next().value);
  cache.set(key, buf);
  return buf;
}
function pluck(i, { level = 1, log = true } = {}) {
  const a = audio(), f = freqOf(i);
  const x = S.pendant && S.pendant.s === i ? S.pendant.a / S.strings[i].L : null;
  const old = voices.get(i);
  if (old) { try { old.g.gain.setTargetAtTime(0, a.currentTime, 0.015); old.src.stop(a.currentTime + 0.12); } catch {} }
  const src = a.createBufferSource(), g = a.createGain();
  // strings struck together share the headroom: each beyond 2 within 0.25 s a little softer
  const t0 = performance.now(), together = plucksAt.filter((t) => t0 - t < 250).length;
  plucksAt.push(t0); if (plucksAt.length > 16) plucksAt.shift();
  g.gain.value = level / Math.sqrt(Math.max(1, (together + 1) / 2));
  src.buffer = buffer(f, x);
  src.connect(g).connect(master);
  src.start(a.currentTime + 0.003);
  // iOS starts a page's sound only at a finger's lift: a pluck made before that waits for it (unlock), and is dropped
  // if the sound still hasn't started 1.5 s on — never played late in a heap
  if (a.state !== "running") setTimeout(() => { if (ac && ac.state !== "running") { try { src.stop(); } catch {} } }, 1500);
  voices.set(i, { src, g });
  src.onended = () => { for (const [k, v] of voices) if (v.src === src) voices.delete(k); };
  const kept = partials(f, x, a.sampleRate).filter(([n, v]) => n <= 16 && Math.abs(v) > 0.02 * Math.abs(Math.sin(n * Math.PI * PLUCK_AT) / n ** 1.6)).map(([n]) => n);
  if (log) plucks.push({ i, f, x, kept, at: performance.now() });
  if (log && cmp?.phase === "pick") cmpRun(i);
  if (log && x == null && S.notes) { S.strings[i].heard = S.strings[i].L; tick(); }   // played open at this length with ♪ Notes on: it may be named
  if (plucks.length > 24) plucks.shift();
  // the string's motion: its first harmonics' shapes, slowed down
  const shape = partials(f, x, 48000).filter(([n]) => n <= 8);
  const peak = shape.reduce((s, [, v]) => s + Math.abs(v), 0) || 1;
  vib[i] = { t0: performance.now(), shape: shape.map(([n, v]) => [n, v / peak]), tau: Math.min(2.4, ringOf(f) * 0.5) };
  showBeats();
  tick();
}

// ---------- ■: every string damped at once, with the clink of hands closing on them ----------
let clinks = 0;
function stopAll() {
  cmpEnd();
  const a = audio(), t = a.currentTime;
  for (const [i, v] of voices) { try { v.g.gain.setTargetAtTime(0, t + 0.01, 0.025); v.src.stop(t + 0.3); } catch {} voices.delete(i); }
  // the clink: a few short metallic partials and a tick of noise
  const out = a.createGain(); out.gain.value = 0.22; out.connect(master);
  for (const [fq, tc, lv] of [[1870, 0.05, 1], [2960, 0.035, 0.7], [4410, 0.025, 0.5], [6230, 0.018, 0.3]]) {
    const o = a.createOscillator(), g = a.createGain();
    o.frequency.value = fq; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(lv, t + 0.002); g.gain.setTargetAtTime(0, t + 0.002, tc);
    o.connect(g).connect(out); o.start(t); o.stop(t + 0.4);
  }
  const nb = a.createBuffer(1, Math.round(a.sampleRate * 0.02), a.sampleRate), nd = nb.getChannelData(0);
  for (let k = 0; k < nd.length; k++) nd[k] = (Math.random() * 2 - 1) * (1 - k / nd.length) ** 2 * 0.6;
  const ns = a.createBufferSource(), bp = a.createBiquadFilter();
  bp.type = "bandpass"; bp.frequency.value = 3500; bp.Q.value = 1.2;
  ns.buffer = nb; ns.connect(bp).connect(out); ns.start(t);
  clinks++;
  const now = performance.now();
  vib.forEach((v) => { if (v) { v.t0 = now - 0.0001; v.tau = 0.06; } });
  tick();
}

// ---------- asleep until the sound can start ----------
// On load and whenever the page comes back, try to start the sound with no tap (most browsers allow it once the
// site has been used); only where that fails (iOS: a page's sound starts only from a tap) the harp stays grey with
// ▶ Start over it. Its tap wakes it: the colour comes back and the strings ring softly, one after another.
let locked = true, strumOnWake = false, probing = 0;
function setLocked(on) {
  locked = on;
  const lk = $("lock");
  if (on) { stage.dataset.locked = "1"; lk.hidden = false; goButton(); requestAnimationFrame(() => lk.classList.remove("out")); }
  else wake();
}
function wake() {
  if (!stage.dataset.locked && $("lock").hidden) return;
  locked = false;
  delete stage.dataset.locked;
  goButton();
  const lk = $("lock");
  if (!lk.hidden) { lk.classList.add("out"); setTimeout(() => { if (!locked) lk.hidden = true; }, 450); }
  const strum = strumOnWake; strumOnWake = false;
  const now = performance.now();
  S.strings.forEach((s, i) => {
    setTimeout(() => {
      if (strum && ac?.state === "running") pluck(i, { level: 0.3, log: false });
      else vib[i] = { t0: performance.now(), shape: [[1, 0.6], [2, 0.25]], tau: 0.35 };
      tick();
    }, 120 + i * 70);
  });
  void now;
}
async function probe() {
  const my = ++probing;
  makeCtx();
  if (ac.state !== "running") {
    try { ac.resume().catch(() => {}); } catch {}
    await new Promise((r) => setTimeout(r, 350));
  }
  if (my !== probing) return;
  if (ac?.state === "running") wake(); else setLocked(true);
}
// one button at the foot: ▶ Start while the sound is locked, ■ (stop every string) once awake
function goButton() { const b = $("go"); b.dataset.mode = locked ? "start" : "stop"; b.textContent = locked ? "▶ Start" : "■"; b.setAttribute("aria-label", locked ? "Start the harp" : "Stop all strings"); }
$("go").addEventListener("click", () => { if (locked) { strumOnWake = true; goTap = true; audio(); goTap = false; } else stopAll(); });

// ---------- beats: a badge for the last two strings plucked ----------
// The interval's nearest simple ratio (b:a, within 50¢; the simplest first) → the rate its nearest harmonics beat at:
// |a·f_low − b·f_high|. Coloured by it, green (none) → red (≥ 12/s), so a glance says how rough the pair is.
const BEAT_RATIOS = [];
for (let a = 1; a <= 8; a++) for (let b = 1; b <= 8; b++) {
  const g = (x, y) => (y ? g(y, x % y) : x);
  if (a >= b && g(a, b) === 1 && a + b <= 11 && a !== 7 && b !== 7) BEAT_RATIOS.push([a, b]);
}
// v140: the seconds, sevenths and the minor sixth too (9:8 — C4·D4 — beats at |8·D − 9·C|: ~5/s in equal temperament)
BEAT_RATIOS.push([8, 5], [9, 5], [9, 8], [16, 9], [15, 8], [16, 15]);
BEAT_RATIOS.sort((x, y) => x[0] + x[1] - (y[0] + y[1]));
function beatOf(f1, f2) {
  const hi = Math.max(f1, f2), lo = Math.min(f1, f2);
  for (const [a, b] of BEAT_RATIOS) {
    if (Math.abs(1200 * Math.log2(hi / lo / (a / b))) <= 50) return { a, b, d: Math.abs(b * hi - a * lo) };
  }
  return null;
}
// The badge: a small B, coloured by the rate; tapped, it opens to BEATS + the number (S.beatsOpen) and closes again.
// It goes back to neutral 2 s after the pair has stopped sounding (■, or both rung out).
let quietFor = null;               // the pluck (its time) whose beats were let go
let quietSince = 0, beatsPoll = 0;
function neutral(el, num) { num.textContent = "–"; el.style.setProperty("--h", "none"); el.dataset.level = "none"; el.dataset.d = ""; }
function showBeats() {
  const el = $("beats"), num = el.querySelector("b");
  el.dataset.open = S.beatsOpen ? "1" : "";
  el.setAttribute("aria-expanded", S.beatsOpen ? "true" : "false");
  const p = plucks[plucks.length - 1], q = p && [...plucks].reverse().find((v) => v.i !== p.i);
  if (!q || p.i < 0 || q.i < 0 || p.i >= S.strings.length || q.i >= S.strings.length || p.at === quietFor) { neutral(el, num); return; }
  const best = beatOf(freqOf(p.i), freqOf(q.i));
  if (!best) neutral(el, num);
  else {
    const d = best.d < 0.05 ? 0 : best.d;
    num.textContent = d === 0 ? "0" : d < 10 ? d.toFixed(1) : String(Math.round(d));
    el.style.setProperty("--h", String(Math.round(135 * (1 - Math.min(1, d / 12)))));   // green → red at 12/s
    el.dataset.level = d < 0.6 ? "calm" : d < 4 ? "mild" : d < 9 ? "rough" : "harsh";
    el.dataset.d = String(best.d);
  }
  el.dataset.pair = `${q.i} ${p.i}`;
  // watch for the pair falling silent
  quietSince = 0;
  if (!beatsPoll) beatsPoll = setInterval(() => {
    const p2 = plucks[plucks.length - 1], q2 = p2 && [...plucks].reverse().find((v) => v.i !== p2.i);
    if (!p2 || !q2 || p2.at === quietFor) { clearInterval(beatsPoll); beatsPoll = 0; return; }
    if (voices.has(p2.i) || voices.has(q2.i)) { quietSince = 0; return; }
    if (!quietSince) quietSince = performance.now();
    else if (performance.now() - quietSince >= 2000) { quietFor = p2.at; clearInterval(beatsPoll); beatsPoll = 0; showBeats(); }
  }, 250);
}
// Held (v139): compare. The next string played is the reference; every other string is then plucked with it in turn,
// and each one's beats against it show above its name, coloured as the badge. A tap on the badge, ■, a preset, a string
// removed end it; a bridge moved later re-reads its number (the chips are worked out from the lengths as drawn).
let cmp = null;                    // { phase: "pick" | "run" | "done", ref, seen: Set, gen }
let cmpGen = 0, beatsHold = 0, beatsHeld = false;
const hueOf = (d) => Math.round(135 * (1 - Math.min(1, d / 12)));
function cmpEnd() { if (!cmp) return; cmp = null; cmpGen++; $("beats").dataset.cmp = ""; showBeats(); showScales(); tick(); }
function cmpStart() {
  if (locked || demo || S.strings.length < 2) return;
  cmpGen++; cmp = { phase: "pick", ref: -1, seen: new Set(), gen: cmpGen }; scale = null;
  $("beats").dataset.cmp = "pick"; showBeats(); tick();
}
async function cmpRun(ref) {
  const gen = cmp.gen;
  cmp.phase = "run"; cmp.ref = ref; $("beats").dataset.cmp = "run"; showScales(); tick();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(900);
  for (let j = 0; j < S.strings.length; j++) {
    if (!cmp || cmp.gen !== gen) return;
    if (j === cmp.ref) continue;
    pluck(cmp.ref, { level: 0.7 }); pluck(j);
    cmp.seen.add(j); tick();
    await wait(CMP_GAP);
  }
  if (cmp && cmp.gen === gen) { cmp.phase = "done"; $("beats").dataset.cmp = "done"; }
}
let CMP_GAP = 1500;
function cmpSkip() {
  cmp.gen = ++cmpGen;              // the run's loop stops at its next step
  S.strings.forEach((_, j) => { if (j !== cmp.ref) cmp.seen.add(j); });
  cmp.phase = "done"; $("beats").dataset.cmp = "done"; tick();
}
$("beats").addEventListener("pointerdown", () => {
  beatsHeld = false; clearTimeout(beatsHold);
  beatsHold = setTimeout(() => { beatsHeld = true; navigator.vibrate?.(15); cmpStart(); }, 500);
});
for (const ev of ["pointerup", "pointercancel", "pointerleave"]) $("beats").addEventListener(ev, () => clearTimeout(beatsHold));
$("beats").addEventListener("contextmenu", (e) => e.preventDefault());
$("beats").addEventListener("click", () => {
  if (beatsHeld) { beatsHeld = false; return; }
  if (cmp?.phase === "run") { cmpSkip(); return; }   // fast-forward: every number at once
  if (cmp) { cmpEnd(); return; }
  S.beatsOpen = !S.beatsOpen; save(); showBeats();
});

// ---------- drawing ----------
const vib = [];
let raf = 0;
function tick() { if (!raf) raf = requestAnimationFrame(frame); }
function frame() {
  raf = 0;
  draw();
  const now = performance.now();
  if (vib.some((v) => v && now - v.t0 < v.tau * 4000) || S.strings.some((x) => flashOf(x, now) > 0) || drags.size || S.strings.some((_, i) => glowing(i)) || dotsMoving) tick();
}
function frac(v) {
  for (let q = 1; q <= 256; q++) { const p = Math.round(v * q); if (p && Math.abs(v - p / q) < 2e-6 * v) return q === 1 ? `${p}` : `${p}/${q}`; }
  return v.toFixed(4);
}
function draw() {
  if (!G) return;
  const { W, H } = G, now = performance.now();
  cx.clearRect(0, 0, W, H);
  const dd = !canDouble(); if (dblBtn.disabled !== dd) dblBtn.disabled = dd;
  tagsPlaced = [];
  dotAt = [];
  const n = S.strings.length;
  // the nut
  const a0 = pt(0, 0), a1 = pt(n - 1, 0);
  cx.strokeStyle = "#8a6a4a"; cx.lineWidth = 8; cx.lineCap = "round";
  cx.beginPath();
  if (G.land) { cx.moveTo(a0.x, a0.y + G.span * 0.4); cx.lineTo(a1.x, a1.y - G.span * 0.4); }
  else { cx.moveTo(a0.x - G.span * 0.4, a0.y); cx.lineTo(a1.x + G.span * 0.4, a1.y); }
  cx.stroke();
  // 🔍: the nut and the grips are off screen; the strings stop above the foot's buttons (landscape: at the left edge)
  cx.save();
  if (G.lens) { cx.beginPath(); cx.rect(0, 0, W, G.land ? H - G.foot + 10 : G.nut + 10); cx.clip(); }
  // the grips (drag to rearrange)
  if (!G.lens) S.strings.forEach((_, i) => {
    const q = gripOf(i), held = drags.get("g") === i;
    cx.fillStyle = held ? "rgba(197,140,255,0.9)" : "rgba(255,255,255,0.28)";
    for (const o of [-4, 0, 4]) {
      cx.beginPath();
      if (G.land) cx.fillRect(q.x - 7, q.y + o - 1, 14, 2); else cx.fillRect(q.x + o - 1, q.y - 7, 2, 14);
      cx.fill();
    }
  });
  S.strings.forEach((s, i) => {
    // the rest of the full length, faint
    const e = pt(i, s.L), f = pt(i, 1);
    cx.strokeStyle = "rgba(255,255,255,0.08)"; cx.lineWidth = 1; cx.setLineDash([3, 5]);
    cx.beginPath(); cx.moveTo(e.x, e.y); cx.lineTo(f.x, f.y); cx.stroke(); cx.setLineDash([]);
    // the string, moving while it rings
    const v = vib[i], t = v ? (now - v.t0) / 1000 : 0, amp = v ? Math.min(G.span * 0.22, 14) * Math.exp(-t / v.tau) : 0;
    cx.strokeStyle = drags.get("g") === i && gripOff ? "rgba(255,110,140,0.55)" : "#e9c46a"; cx.lineWidth = 1.2 + 1.4 * s.L;
    cx.beginPath();
    for (let k = 0; k <= 60; k++) {
      const u = k / 60, p = pt(i, u * s.L);
      let dsp = 0;
      if (amp > 0.2) for (const [h, w] of v.shape) dsp += w * Math.sin(h * Math.PI * u) * Math.cos(2 * Math.PI * h * 2.5 * t);
      const X = G.land ? p.x : p.x + amp * dsp, Y = G.land ? p.y + amp * dsp : p.y;
      k ? cx.lineTo(X, Y) : cx.moveTo(X, Y);
    }
    cx.stroke();
    // the nodes (123)
    if (S.info) {
      cx.fillStyle = "rgba(124,196,255,0.55)";
      for (const nd of [1 / 2, 1 / 3, 2 / 3, 1 / 4, 3 / 4]) { const p = pt(i, nd * s.L); cx.beginPath(); cx.arc(p.x, p.y, nd === 0.5 ? 3 : 2, 0, 7); cx.fill(); }
    }
    // the bridge (drag it; a fixed string's is grey and stays)
    cx.fillStyle = fixedOn(i) ? "#6b6488" : drags.has("b" + i) ? "#c58cff" : "#a64fff";
    cx.strokeStyle = "rgba(255,255,255,0.7)"; cx.lineWidth = 1.5;
    cx.beginPath(); cx.arc(e.x, e.y, 9, 0, 7); cx.fill(); cx.stroke();
    if (fixedOn(i) || flashOf(s, now) > 0 || (cmp && cmp.phase !== "pick")) {
      const q = drawTag(i, fixedOn(i) ? s.fixed : nameOf(s.L), flashOf(s, now));
      if (cmp && (i === cmp.ref || cmp.seen.has(i))) drawCmp(i, q);
      if (cmp) { const cy = q.y - q.h / 2 - 12, y = cy - 20; dotAt[i] = y >= 7 ? { x: q.x, y } : { x: q.x - 26, y: cy }; }   // no room above: beside the chip
    }
    else if (glowing(i) || s.sparkle) {
      const q = tagPt(i), ph = (now % 1600) / 1600, pulse = 0.5 + 0.5 * Math.sin(ph * 2 * Math.PI);
      const gr = cx.createRadialGradient(q.x, q.y, 0, q.x, q.y, 18 + 4 * pulse);
      gr.addColorStop(0, `rgba(255,220,120,${0.55 + 0.35 * pulse})`); gr.addColorStop(1, "rgba(255,220,120,0)");
      cx.fillStyle = gr; cx.beginPath(); cx.arc(q.x, q.y, 22 + 4 * pulse, 0, 7); cx.fill();
      cx.fillStyle = "#fff6d8"; cx.font = "16px system-ui, sans-serif"; cx.textAlign = "center"; cx.textBaseline = "middle"; cx.fillText("✦", q.x, q.y + 1); cx.textBaseline = "alphabetic";
    }
    if (S.info) {
      const fq = freqOf(i), m = 69 + 12 * Math.log2(fq / 440), mr = Math.round(m), cents = Math.round((m - mr) * 100);
      const label = `${frac(s.L)} · ${fq.toFixed(1)} Hz · ${noteName(mr)}${cents ? (cents > 0 ? " +" : " −") + Math.abs(cents) + "¢" : ""}`;
      cx.fillStyle = "rgba(232,232,240,0.75)"; cx.font = "11px ui-monospace, SF Mono, monospace";
      const p = pt(i, 0);
      if (G.land) { cx.textAlign = "left"; cx.fillText(label, p.x + 10, p.y - 7); }
      else { cx.save(); cx.translate(p.x - 6, p.y - 10); cx.rotate(-Math.PI / 2); cx.textAlign = "left"; cx.fillText(label, 0, 0); cx.restore(); }
    }
  });
  cx.restore();
  drawDots(now);
  drawBin();
  // the pendant's tray, and the pendant
  const d = G.dock;
  cx.strokeStyle = "rgba(124,196,255,0.35)"; cx.setLineDash([3, 4]); cx.lineWidth = 1.5;
  cx.beginPath(); cx.arc(d.x, d.y, 17, 0, 7); cx.stroke(); cx.setLineDash([]);
  const pp = pendantPos();
  cx.fillStyle = "rgba(124,196,255,0.85)"; cx.strokeStyle = "#fff"; cx.lineWidth = 2;
  cx.beginPath(); cx.arc(pp.x, pp.y, 11, 0, 7); cx.fill(); cx.stroke();
  if (S.info && S.pendant) {
    cx.fillStyle = "#bfe3ff"; cx.font = "11px ui-monospace, SF Mono, monospace"; cx.textAlign = "center";
    cx.fillText(frac(S.pendant.a / S.strings[S.pendant.s].L), pp.x, pp.y - 16);
  }
}
// a note's tag above its bridge; k (1 → 0) = a chord button's flash: white and a little larger, fading back to gold
let tagsPlaced = [];               // the tags drawn so far this frame
function drawTag(i, t, k = 0) {
  const q = { ...tagPt(i) }, sc = 1 + 0.18 * k;
  cx.font = `600 ${Math.round(13 * sc)}px system-ui, -apple-system, sans-serif`; let w = cx.measureText(t).width + 16 * sc; const h = 22 * sc;
  // mostly over one already drawn (the comma's tag beside its near twin's): just below its own bridge instead
  const covers = (r) => Math.min(r.x + r.w / 2, q.x + w / 2) - Math.max(r.x - r.w / 2, q.x - w / 2) > 0.5 * Math.min(r.w, w) && Math.abs(r.y - q.y) < (r.h + h) / 2;
  if (tagsPlaced.some(covers)) {
    const e = pt(i, S.strings[i].L); q.y = G.land ? e.y + 22 : e.y + 26;
    if (/¢/.test(t)) { t = t.replace(/^\S+ /, ""); w = cx.measureText(t).width + 16 * sc; }   // its twin's name is beside it
  }
  tagsPlaced.push({ x: q.x, y: q.y, w, h });
  if (k > 0) { cx.fillStyle = `rgba(255,236,170,${0.5 * k})`; cx.beginPath(); cx.arc(q.x, q.y, w / 2 + 10 * k, 0, 7); cx.fill(); }
  const mix = (a, b) => Math.round(a + (b - a) * k);
  cx.fillStyle = `rgb(${mix(233, 255)},${mix(196, 255)},${mix(106, 255)})`;
  cx.beginPath(); cx.roundRect ? cx.roundRect(q.x - w / 2, q.y - h / 2, w, h, h / 2) : cx.rect(q.x - w / 2, q.y - h / 2, w, h); cx.fill();
  cx.fillStyle = "#1b1838"; cx.textAlign = "center"; cx.textBaseline = "middle"; cx.fillText(t, q.x, q.y + 0.5); cx.textBaseline = "alphabetic";
  return { x: q.x, y: q.y, w, h };
}
// compare's scales (v141): a dot above the beats of each string that is a note of the chosen scale from the reference
// (the nearest string to each degree, in every octave the strings reach); a dot belongs to its degree, so changing the
// scale glides it to that degree's new string.
const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], up: [0, 2, 3, 5, 7, 9, 11], down: [0, 2, 3, 5, 7, 8, 10] };
let scale = null, dotAt = [], dotsMoving = false;
const dots = new Map();            // "octave:degree" → { x, y, a, tx, ty, on }
let dotsT = 0;
function scaleTargets() {
  const out = new Map();
  if (!cmp || cmp.phase === "pick" || cmp.ref < 0 || !scale) return out;
  const fr = freqOf(cmp.ref), degs = SCALES[scale], best = new Map();
  S.strings.forEach((_, i) => {
    const c = 1200 * Math.log2(freqOf(i) / fr), st = Math.round(c / 100), pc = ((st % 12) + 12) % 12, oct = Math.floor(st / 12);
    const k = degs.indexOf(pc);
    if (k < 0) return;
    const key = `${oct}:${k}`, off = Math.abs(c - st * 100);
    if (!best.has(key) || off < best.get(key).off) best.set(key, { i, off });
  });
  for (const [key, { i }] of best) out.set(key, i);
  return out;
}
function drawDots(now) {
  const dt = Math.min(0.1, (now - (dotsT || now)) / 1000); dotsT = now;
  const tg = scaleTargets();
  for (const [key, i] of tg) {
    const p = dotAt[i]; if (!p) continue;
    const d = dots.get(key);
    if (!d) dots.set(key, { x: p.x, y: p.y, a: 0, tx: p.x, ty: p.y, on: true });
    else { d.tx = p.x; d.ty = p.y; d.on = true; }
  }
  for (const [key, d] of dots) if (!tg.has(key)) d.on = false;
  const k = 1 - Math.exp(-dt / 0.09);
  dotsMoving = false;
  for (const [key, d] of dots) {
    d.x += (d.tx - d.x) * k; d.y += (d.ty - d.y) * k;
    d.a += ((d.on ? 1 : 0) - d.a) * k;
    if (!d.on && d.a < 0.02) { dots.delete(key); continue; }
    if (Math.abs(d.tx - d.x) > 0.3 || Math.abs(d.ty - d.y) > 0.3 || Math.abs((d.on ? 1 : 0) - d.a) > 0.02) dotsMoving = true;
    const tonic = key.endsWith(":0");
    cx.globalAlpha = d.a;
    cx.fillStyle = tonic ? "#ffffff" : "#ffd75e";
    cx.beginPath(); cx.arc(d.x, d.y, tonic ? 6 : 5, 0, 7); cx.fill();
    cx.globalAlpha = 1;
  }
}
function showScales() {
  const el = $("scales"), on = !!cmp && cmp.phase !== "pick";
  el.hidden = !on;
  for (const b of el.querySelectorAll("button")) b.setAttribute("aria-pressed", b.dataset.s === scale ? "true" : "false");
}
$("scales").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  scale = scale === b.dataset.s ? null : b.dataset.s;
  showScales(); tick();
});

// compare: a string's beats against the reference, in a chip above its name (the reference's own: "ref")
function cmpText(i) {
  if (i === cmp.ref) return { t: "ref", h: null };
  const b = beatOf(freqOf(cmp.ref), freqOf(i));
  if (!b) return { t: "–", h: null };
  const d = b.d < 0.05 ? 0 : b.d;
  return { t: d === 0 ? "0" : d < 10 ? d.toFixed(1) : String(Math.round(d)), h: hueOf(d), d: b.d };
}
function drawCmp(i, q) {
  const { t, h } = cmpText(i);
  cx.font = "700 12px ui-monospace, SF Mono, monospace";
  const w = Math.max(26, cx.measureText(t).width + 12), ht = 18, y = q.y - q.h / 2 - ht / 2 - 3;
  cx.fillStyle = h == null ? (i === cmp.ref ? "rgba(255,255,255,0.9)" : "rgba(255,255,255,0.15)") : `hsl(${h} 70% 42%)`;
  cx.beginPath(); cx.roundRect ? cx.roundRect(q.x - w / 2, y - ht / 2, w, ht, ht / 2) : cx.rect(q.x - w / 2, y - ht / 2, w, ht); cx.fill();
  cx.fillStyle = i === cmp.ref ? "#1b1838" : "#fff"; cx.textAlign = "center"; cx.textBaseline = "middle"; cx.fillText(t, q.x, y + 0.5); cx.textBaseline = "alphabetic";
}
const flashAt = new WeakMap();     // string → when a chord button plucked it
const FLASH_MS = 900;
const flashOf = (s, now) => { const t = flashAt.get(s); return t == null ? 0 : Math.max(0, 1 - (now - t) / FLASH_MS); };
let pendDrag = null;               // { x, y } while dragged off a string
function pendantPos() {
  if (pendDrag && !pendDrag.on) return pendDrag;
  if (S.pendant) return pt(S.pendant.s, S.pendant.a);
  return G.dock;
}

// ---------- gestures ----------
const drags = new Map();           // pointerId → what it holds
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const where = (e) => { const r = stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
function stringAt(p) {
  let best = -1, bd = Infinity;
  S.strings.forEach((s, i) => {
    const a = alongOf(p.x, p.y), d = Math.abs(acrossOf(p.x, p.y) - G.across(i));
    if (a >= -0.02 && a <= s.L + 0.02 && d < G.span * 0.5 && d < bd) { bd = d; best = i; }
  });
  return best;
}
function onString(p) {             // where the pendant would rest
  for (let i = 0; i < S.strings.length; i++) {
    const L = S.strings[i].L, a = alongOf(p.x, p.y);
    if (Math.abs(acrossOf(p.x, p.y) - G.across(i)) < Math.min(26, G.span * 0.45) && a > 0.02 && a < L - 0.02) {
      return { s: i, a: (S.snap === "strong" ? nearest(a / L, STRONG_NODES) : clamp(pull(a / L, NODES, false), 0.02, 0.98)) * L };
    }
  }
  return null;
}
stage.addEventListener("pointerdown", (e) => {
  if (e.target.closest?.("button") || locked || demo) return;   // ✕ remove, ▶ Start / ■: their own taps
  hideRemove();
  audio();
  stage.setPointerCapture(e.pointerId);
  const p = where(e);
  for (let i = 0; i < S.strings.length; i++) {
    if (glowing(i) && dist(p, tagPt(i)) < 24) { S.strings[i].fixed = noteOf(S.strings[i].L); save(); tick(); return; }
  }
  if (dist(p, pendantPos()) < 26) { drags.set(e.pointerId, { k: "pendant" }); pendDrag = { ...p }; tick(); return; }
  for (let i = 0; i < S.strings.length; i++) {
    if (!fixedOn(i) && dist(p, pt(i, S.strings[i].L)) < 26) { drags.set(e.pointerId, { k: "bridge", i, id: "b" + i }); drags.set("b" + i, true); tick(); return; }
  }
  for (let i = 0; i < S.strings.length; i++) {
    if (!G.lens && dist(p, gripOf(i)) < 22) { drags.set(e.pointerId, { k: "grip", i }); drags.set("g", i); tick(); return; }
  }
  const i = stringAt(p), g = { k: "strum", c: acrossOf(p.x, p.y), last: i, start: p, moved: false, lp: 0 };
  if (i >= 0) {
    pluck(i);
    g.lp = setTimeout(() => { if (!g.moved) showRemove(i); }, 600);
  }
  drags.set(e.pointerId, g);
});
stage.addEventListener("pointermove", (e) => {
  const g = drags.get(e.pointerId);
  if (!g) return;
  const p = where(e);
  if (g.k === "pendant") {
    const on = onString(p);
    pendDrag = on ? { on, ...pt(on.s, on.a) } : { ...p };
    if (on) S.pendant = on;
    tick();
  } else if (g.k === "grip") {
    const c = acrossOf(p.x, p.y);
    let j = g.i, bd = Infinity;
    S.strings.forEach((_, k) => { const d = Math.abs(G.across(k) - c); if (d < bd) { bd = d; j = k; } });
    if (j !== g.i) { moveString(g.i, j); g.i = j; drags.set("g", j); }
    gripAt = c;
    gripOff = S.strings.length > 1 && (p.x < 8 || p.y < 8 || p.x > G.W - 8 || p.y > G.H - 8 || dist(p, binPt()) < 46) ? p : null;   // onto the bin, or off the harp
    tick();
  } else if (g.k === "bridge") {
    S.strings[g.i].L = snapLength(g.i, clamp(alongOf(p.x, p.y), LMIN, 1));
    if (S.pendant?.s === g.i && S.pendant.a > S.strings[g.i].L * 0.98) S.pendant.a = S.strings[g.i].L * 0.98;
    save(); tick();
  } else {
    if (dist(p, g.start) > 8) { g.moved = true; clearTimeout(g.lp); }
    const c = acrossOf(p.x, p.y), a = alongOf(p.x, p.y);
    const lo = Math.min(g.c, c), hi = Math.max(g.c, c);
    const crossed = S.strings.map((s, i) => i).filter((i) => i !== g.last && G.across(i) > lo && G.across(i) <= hi && a >= 0 && a <= S.strings[i].L + 0.02);
    crossed.sort((i, j) => (c > g.c ? G.across(i) - G.across(j) : G.across(j) - G.across(i)));
    for (const i of crossed) { pluck(i); g.last = i; }
    if (g.last >= 0 && Math.abs(c - G.across(g.last)) > G.span * 0.45) g.last = -1;
    g.c = c;
  }
});
function end(e) {
  const g = drags.get(e.pointerId);
  if (!g) return;
  drags.delete(e.pointerId);
  if (g.k === "pendant") {
    const on = pendDrag?.on || (pendDrag && onString(pendDrag));
    S.pendant = on ? { s: on.s, a: on.a } : null;
    pendDrag = null;
    save();
  } else if (g.k === "bridge") drags.delete(g.id);
  else if (g.k === "grip") { drags.delete("g"); gripAt = null; if (gripOff) removeString(g.i); gripOff = null; save(); }
  else clearTimeout(g.lp);
  tick();
}
stage.addEventListener("pointerup", end);
// the first tap's lift (or any tap on the page) starts the sound
function startShown() { const l = document.getElementById("lock"); return !!l && !l.hidden && !l.classList.contains("out"); }
var goTap = false;                 // (hoisted: audio() can run before this line)
const unlock = () => { if (ac && ac.state !== "running" && !startShown()) ac.resume().catch(() => {}); };
for (const t of ["pointerup", "touchend", "click"]) document.addEventListener(t, unlock, true);
stage.addEventListener("pointercancel", end);
stage.addEventListener("contextmenu", (e) => e.preventDefault());

// ---------- rearranging: a grip at each string's nut end; the bin while one is held ----------
const binPt = () => ({ x: G.W - 36, y: (G.H - G.foot) / 2 });
function drawBin() {
  if (drags.get("g") == null) return;
  const { x, y } = binPt(), hot = !!gripOff;
  cx.save();
  cx.translate(x, y);
  cx.fillStyle = hot ? "rgba(255,90,120,0.25)" : "rgba(255,255,255,0.06)";
  cx.beginPath(); cx.arc(0, 0, 28, 0, 7); cx.fill();
  cx.strokeStyle = hot ? "#ff8aa8" : "rgba(255,255,255,0.55)"; cx.lineWidth = 2; cx.lineJoin = "round";
  cx.beginPath(); cx.moveTo(-9, -6); cx.lineTo(-7, 12); cx.lineTo(7, 12); cx.lineTo(9, -6); cx.stroke();      // the can
  cx.beginPath(); cx.moveTo(-3, -2); cx.lineTo(-2.5, 8); cx.moveTo(3, -2); cx.lineTo(2.5, 8); cx.stroke();
  cx.save(); if (hot) { cx.translate(-11, -9); cx.rotate(-0.45); cx.translate(11, 9); }                         // the lid lifts
  cx.beginPath(); cx.moveTo(-12, -9); cx.lineTo(12, -9); cx.moveTo(-4, -9); cx.lineTo(-3, -13); cx.lineTo(3, -13); cx.lineTo(4, -9); cx.stroke();
  cx.restore();
  cx.restore();
}
let gripAt = null;                 // the dragged grip's across position (it follows the finger)
let gripOff = null;                // the finger, while a grip is dragged off the harp (let go: the string goes)
function gripOf(i) {
  if (drags.get("g") === i && gripOff) return gripOff;
  const c = drags.get("g") === i && gripAt != null ? gripAt : G.across(i);
  return G.land ? { x: G.nut - 26, y: c } : { x: c, y: G.nut + 26 };
}
function moveString(from, to) {
  const ord = S.strings.map((_, k) => k);
  ord.splice(to, 0, ord.splice(from, 1)[0]);            // ord[new] = old
  const inv = [];
  ord.forEach((o, n) => (inv[o] = n));
  S.strings = ord.map((o) => S.strings[o]);
  const v2 = ord.map((o) => vib[o]);
  vib.length = 0; vib.push(...v2);
  const nv = [...voices].map(([k, v]) => [inv[k], v]);
  voices.clear(); for (const [k, v] of nv) voices.set(k, v);
  if (S.pendant) S.pendant.s = inv[S.pendant.s];
  for (const p of plucks) if (inv[p.i] != null) p.i = inv[p.i];
  if (cmp) { if (cmp.ref >= 0) cmp.ref = inv[cmp.ref]; cmp.seen = new Set([...cmp.seen].map((k) => inv[k])); }
  save();
}

// ---------- removing a string (long press) ----------
let removing = -1;
function showRemove(i) {
  if (S.strings.length < 2) return;
  removing = i;
  const b = $("remove"), p = pt(i, Math.min(0.15, S.strings[i].L / 2));
  b.style.left = (G.land ? p.x + 40 : p.x) + "px";
  b.style.top = (G.land ? p.y - 22 : p.y - 40) + "px";
  b.style.display = "block";
}
function hideRemove() { $("remove").style.display = "none"; removing = -1; }
$("remove").addEventListener("click", () => { const i = removing; hideRemove(); removeString(i); });
function removeString(i) {
  if (i < 0 || S.strings.length < 2) return;
  cmpEnd();
  stopVoice(i);
  const nv = [...voices].filter(([k]) => k !== i).map(([k, v]) => [k > i ? k - 1 : k, v]);
  voices.clear(); for (const [k, v] of nv) voices.set(k, v);
  S.strings.splice(i, 1);
  vib.splice(i, 1);
  if (S.pendant) { if (S.pendant.s === i) S.pendant = null; else if (S.pendant.s > i) S.pendant.s--; }
  for (const p of plucks) if (p.i > i) p.i--; else if (p.i === i) p.i = -1;
  save(); controls(); layout();
}
function stopVoice(i) {
  const v = voices.get(i);
  if (v && ac) { try { v.g.gain.setTargetAtTime(0, ac.currentTime, 0.02); v.src.stop(ac.currentTime + 0.15); } catch {} }
  voices.delete(i);
}

// ---------- controls ----------
const noteSel = $("note");
for (let m = 36; m <= 72; m++) noteSel.add(new Option(noteName(m), m));
function controls() {
  noteSel.value = S.base;
  $("snap").value = S.snap;
  $("info").setAttribute("aria-pressed", S.info);
  $("notes").setAttribute("aria-pressed", !!S.notes);
  $("add").disabled = S.strings.length >= MAXS;
  ffButton();
  showBeats();
}
noteSel.addEventListener("change", () => { S.base = +noteSel.value; noteSel.blur(); save(); draw(); showBeats(); });
$("preset").addEventListener("change", (e) => {
  const v = e.target.value;
  e.target.value = ""; e.target.blur();
  if (v) applyPreset(v);
});
// ×2: a string twice as long as the one played last (the last string before any is played) — its octave below,
// named so when that one is
function dblSource() {
  const p = plucks[plucks.length - 1];
  return p && p.i >= 0 && p.i < S.strings.length ? p.i : S.strings.length - 1;
}
const dblBtn = document.getElementById("dbl");
function canDouble() { return !demo && S.strings.length < MAXS && S.strings[dblSource()].L * 2 <= 1 + 1e-9; }
$("dbl").addEventListener("click", () => {
  if (!canDouble()) return;
  const src = S.strings[dblSource()], L = Math.min(1, src.L * 2);
  S.strings.push({ L, ...(src.fixed ? { fixed: nameOf(L) } : {}) });
  save(); controls(); layout();
  if (!startShown()) pluck(S.strings.length - 1);
});
$("add").addEventListener("click", () => { if (S.strings.length < MAXS) { S.strings.push({ L: 1 }); save(); controls(); layout(); } });

// ---------- tunings: the presets, and ⏩ acting out the steps from one to the next ----------
// Each tuning as string lengths, low to high. Pentatonic: four pure fifths from the root folded into the octave, and
// the octave. 12 by fifths (Pythagorean): eleven pure fifths. Meantone (quarter-comma): fifths ¼ syntonic comma narrow
// (5^¼), so major thirds are pure. Equal temperament: every semitone 2^(1/12).
const chainLs = (fifth, n) => {
  const r = [1];
  let x = 1;
  for (let k = 1; k < n; k++) { x *= fifth; while (x >= 2) x /= 2; r.push(x); }
  return [...r.sort((a, b) => a - b), 2].map((v) => 1 / v);
};
const TUNINGS = {
  one: { name: "1 string", L: [1] },
  two: { name: "2 strings", L: [1, 1] },
  penta: { name: "Pentatonic", L: [1, 8 / 9, 64 / 81, 2 / 3, 16 / 27, 1 / 2] },
  pyth: { name: "12 by fifths", L: chainLs(3 / 2, 12) },
  mean: { name: "Meantone", L: chainLs(5 ** 0.25, 12) },
  et: { name: "Equal temperament", L: Array.from({ length: 13 }, (_, k) => 2 ** (-k / 12)) },
};
const NEXT = { one: "penta", two: "penta", penta: "pyth", pyth: "et", mean: "et" };
function applyPreset(v) {
  stopDemo(false);
  cmpEnd();
  for (const i of [...voices.keys()]) stopVoice(i);
  vib.length = 0;
  if (v === "reset") S = { ...DEFAULT(), snap: S.snap, info: S.info, notes: S.notes };
  else if (v === "chain11") { S.strings = chainSpec(12).map(({ L, k }) => ({ L, fixed: tagOf(L, k) })); S.pendant = null; }
  else if (TUNINGS[v]) { S.strings = TUNINGS[v].L.map((L) => ({ L, ...(v === "two" || v === "one" ? {} : { fixed: nameOf(L) }) })); S.pendant = null; }
  save(); controls(); layout();
}
// which tuning the strings are in now (any order, lengths within 0.2%)
function stageOf() {
  const mine = S.strings.map((s) => s.L).sort((a, b) => b - a);
  for (const [k, t] of Object.entries(TUNINGS)) {
    if (t.L.length === mine.length && t.L.every((L, i) => Math.abs(mine[i] - L) / L < 0.002)) return k;
  }
  return null;
}
const TWELVE = new Set(["pyth", "mean", "et"]);
// the chain of pure fifths from the root, each folded into the octave below it: n strings = the root, its octave
// (from 2) and n − 2 fifths. 6 strings = Pentatonic, 13 = 12 by fifths; the 13th fifth (14 strings) lands 23.5¢
// sharp of the root — the Pythagorean comma.
const foldL = (k) => { let x = 1.5 ** k; while (x >= 2) x /= 2; return 1 / x; };
function chainSpec(n) {
  const out = [{ L: 1, k: 0 }];
  if (n >= 2) out.push({ L: 0.5, k: -1 });
  for (let k = 1; k <= n - 2; k++) out.push({ L: foldL(k), k });
  return out.sort((a, b) => b.L - a.L);
}
function chainCount() {
  const n = S.strings.length, mine = S.strings.map((s) => s.L).sort((a, b) => b - a);
  if (n > MAXS) return 0;
  const ref = chainSpec(n).map((x) => x.L);
  return ref.every((L, i) => Math.abs(mine[i] - L) / L < 0.002) ? n : 0;
}
// a string's tag: its note, and how far off the piano's key it is once that's past the comma (k ≥ 12)
const tagOf = (L, k) => {
  if (!(k >= 12)) return nameOf(L);
  const m = S.base + 12 * Math.log2(1 / L), r = Math.round(m), c = Math.round((m - r) * 100);
  return `${noteName(r)} ${c >= 0 ? "+" : "−"}${Math.abs(c)}¢`;
};
// ⏩'s next stopping point: along the chain to 5 notes (6 strings), then to 12 (13); from 12 by fifths, Meantone or
// 2 strings as before
function ffTarget() {
  const n = chainCount();
  if (n && n < 6) return { n: 6, name: TUNINGS.penta.name };
  if (n && n < 13) return { n: 13, name: TUNINGS.pyth.name };
  const st = stageOf(), to = st && NEXT[st];
  if (st === "two") return { n: 6, name: TUNINGS.penta.name };
  return to ? { key: to, name: TUNINGS[to].name } : null;
}
function ffButton() {
  const b = $("ff"), st = stageOf(), tg = demo ? demo.to : ffTarget(), nx = tg && tg.name;
  const twelve = !demo && (TWELVE.has(st) || tempering);
  b.hidden = twelve;
  const t = $("temper");
  t.hidden = !twelve;
  $("chords").hidden = !twelve;
  $("zoom").hidden = !twelve;
  $("zoom").setAttribute("aria-pressed", !!S.zoom);
  if (G && G.lens !== lensOn()) requestAnimationFrame(layout);
  for (const x of t.querySelectorAll("button")) x.setAttribute("aria-pressed", x.dataset.t === (tempering || st));
  if (!!G && (G.foot > FOOT) !== (twelve && G.W < 560)) requestAnimationFrame(layout);
  b.disabled = !nx || (demo && demo.step);
  b.title = nx ? (demo ? "Skip to " : "Show the steps to ") + nx : "⏩ works from a preset's strings";
  b.querySelector("span").textContent = nx || "";
  const sb = $("step"), n = chainCount();
  sb.disabled = demo ? !demo.step : !(n && n < MAXS);
}

// once there are 12 notes: Fifths · Meantone · Equal — every bridge glides to that tuning (by rank, low → high),
// the names kept
let tempering = null;
function temperTo(key) {
  if (demo || tempering || stageOf() === key || !TWELVE.has(stageOf())) return;
  audio();
  const order = S.strings.map((s, i) => i).sort((a, b) => S.strings[b].L - S.strings[a].L);
  const from = order.map((i) => S.strings[i].L), to = TUNINGS[key].L, t0 = performance.now(), dur = 1600;
  tempering = key; ffButton();
  const step = () => {
    const u = Math.min(1, (performance.now() - t0) / dur), e = u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u);
    order.forEach((i, k) => {
      const f = S.pendant?.s === i ? S.pendant.a / S.strings[i].L : null;
      S.strings[i].L = from[k] + (to[k] - from[k]) * e;
      if (f != null) S.pendant.a = f * S.strings[i].L;
    });
    draw();
    if (u < 1) return requestAnimationFrame(step);
    order.forEach((i, k) => { S.strings[i].L = to[k]; });
    tempering = null; save(); controls(); draw();
  };
  requestAnimationFrame(step);
}
for (const x of document.querySelectorAll("#temper button")) x.addEventListener("click", () => temperTo(x.dataset.t));
// a chord at a tap: its strings plucked low → high, 60 ms apart (F♯ major: meantone's pure third; B major: its wolf)
async function playChord(names) {
  const idx = names.split(" ").map((n) => S.strings.findIndex((x) => nameOf(x.L) === n)).filter((i) => i >= 0);
  idx.sort((a, b) => S.strings[b].L - S.strings[a].L);
  const gap = idx.length === 2 ? 0 : 60;   // a pair together, so its beating starts at once
  for (const i of idx) { pluck(i); flashAt.set(S.strings[i], performance.now()); tick(); if (gap) await new Promise((r) => setTimeout(r, gap)); }
  showBeats();
}
for (const x of document.querySelectorAll("#chords button")) x.addEventListener("click", () => { if (startShown()) return; unlock(); playChord(x.dataset.c); });

let demo = null;                   // { to, cancel } while ⏩ acts the steps out
let demoSpeed = 1;                 // (tests: faster)
const wait = (ms) => new Promise((r, j) => { const t = setTimeout(r, ms * demoSpeed); demo?.timers.push(() => { clearTimeout(t); j(new Error("skip")); }); });
function glide(i, to, ms = 650) {
  return new Promise((r, j) => {
    const from = S.strings[i].L, t0 = performance.now(), dur = ms * demoSpeed;
    const step = () => {
      if (!demo) return j(new Error("skip"));
      const u = Math.min(1, (performance.now() - t0) / dur), e = u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u);
      const L = from + (to - from) * e, f = S.pendant?.s === i ? S.pendant.a / S.strings[i].L : null;
      S.strings[i].L = L;
      if (f != null) S.pendant.a = f * L;                           // a light finger stays at its fraction
      draw();
      u < 1 ? requestAnimationFrame(step) : r();
    };
    requestAnimationFrame(step);
  });
}
function glideAll(targets, ms) {
  return Promise.all(targets.map((L, i) => glide(i, L, ms)));
}
const pend = (i, f) => { S.pendant = i == null ? null : { s: i, a: f * S.strings[i].L }; draw(); };
function addStr() { S.strings.push({ L: 1 }); layout(); return S.strings.length - 1; }
async function sortStrings() {
  for (let k = 0; k < S.strings.length; k++) {
    let m = k;
    for (let j = k + 1; j < S.strings.length; j++) if (S.strings[j].L > S.strings[m].L) m = j;
    if (m !== k) { moveString(m, k); draw(); await wait(140); }
  }
}
async function strumAll(gap = 90) {
  for (let i = 0; i < S.strings.length; i++) { pluck(i); await wait(gap); }
}
// a note won: it sparkles, its name sticks above it, and it slides into its place among the strings (low → high)
const nameOf = (L) => noteName(Math.round(S.base + 12 * Math.log2(1 / L)));
const demoLog = [];
async function reveal(j, kk) {
  S.strings[j].sparkle = true; tick(); await wait(550);
  delete S.strings[j].sparkle;
  S.strings[j].fixed = tagOf(S.strings[j].L, kk);
  pluck(j); draw();
  const k = S.strings.filter((s, i) => i !== j && s.L > S.strings[j].L + 1e-9).length;
  while (j > k) { moveString(j, j - 1); j--; draw(); await wait(110); }
  const tagged = S.strings.filter((s) => s.fixed);
  demoLog.push({ name: S.strings[j].fixed, L: S.strings[j].L, sorted: tagged.every((s, i) => !i || tagged[i - 1].L > s.L) });
  await wait(450);
  return j;
}
// one pure fifth from string src, by ear: the pendant at ⅓ on it (its twelfth), a new string whose octave harmonic
// (the pendant at ½) is slid until it matches; folded down an octave (length doubled) when it lands above the octave
async function fifthFrom(src, k) {
  pend(src, 1 / 3); pluck(src); await wait(800);
  const j = addStr(); await wait(250);
  pend(j, 1 / 2);
  await glide(j, S.strings[src].L * 2 / 3); pluck(j); await wait(800);
  if (S.strings[j].L < 0.5 - 1e-9) {
    pend(null); pluck(j); await wait(600);
    pend(j, 1 / 2); await glide(j, S.strings[j].L * 2); pluck(j); await wait(800);
  }
  pend(null);
  return reveal(j, k);
}
// the newest fifth on the harp (where the next one is taken from): the chain's k = n − 2, the root for n ≤ 2
const newest = () => { const n = S.strings.length, L = n <= 2 ? 1 : foldL(n - 2); return S.strings.findIndex((s) => Math.abs(s.L - L) / L < 0.002); };
// the octave: the pendant at ½ on the root, a second string slid until its open note matches
async function octaveStep() {
  pluck(0); await wait(700); await reveal(0);
  pend(0, 1 / 2); pluck(0); await wait(800);
  const o = S.strings.length > 1 ? 1 : addStr(); await wait(250);
  await glide(o, 0.5); pend(null); pluck(o); await wait(800); await reveal(o);
}
// one more along the chain; past 12 fifths it isn't a new note: tagged with its offset, then played with its near twin
async function chainStep() {
  if (S.strings.length < 2) return octaveStep();
  const k = S.strings.length - 1, j = await fifthFrom(newest(), k);
  if (k >= 12) {
    let t = -1, bd = Infinity;
    S.strings.forEach((x, i) => { const d = Math.abs(Math.log2(x.L / S.strings[j].L)); if (i !== j && d < bd) { bd = d; t = i; } });
    for (let r = 0; r < 2; r++) { pluck(t); pluck(j); await wait(1800); }
  }
}
async function chainTo(n) {
  if (S.strings.length < 2 || !chainCount()) await octaveStep();
  else { for (const x of S.strings) x.fixed = x.fixed || nameOf(x.L); draw(); await wait(300); }
  while (S.strings.length < n) await fifthFrom(newest(), S.strings.length - 1);
  await sortStrings(); await wait(300);
  if (n === 13) {
    // the wolf: the last fifth, from that string up to the octave, is 23.5¢ narrow
    const w = S.strings.findIndex((x) => Math.abs(x.L - TUNINGS.pyth.L[11]) < 1e-6), o = S.strings.findIndex((x) => Math.abs(x.L - 0.5) < 1e-6);
    for (let r = 0; r < 2; r++) { pluck(w); pluck(o); await wait(1400); }
  } else await strumAll();
}
const SCRIPTS = {
  async et() {
    await sortStrings();
    await glideAll(TUNINGS.et.L, 2600); await wait(300); await strumAll();
  },
};
async function runDemo(step) {
  if (demo) return stopDemo(true);                                // tapped again: straight to the end
  let to;
  if (step) { const n = chainCount(); if (!n || n >= MAXS) return; to = { n: n + 1, step: true }; }
  else { to = ffTarget(); if (!to) return; }
  audio();
  demo = { to, step: !!step, timers: [] };
  demoLog.length = 0;
  if (!S.notes) S.notes = true;                                   // the names it reveals show with Notes on
  ffButton(); stage.dataset.demo = "1";
  try { await (to.n ? (step ? chainStep() : chainTo(to.n)) : SCRIPTS[to.key]()); } catch {}
  if (demo?.to === to) finishDemo(to);
}
function finishDemo(to) {
  demo = null;
  delete stage.dataset.demo;
  S.strings = to.n ? chainSpec(to.n).map(({ L, k }) => ({ L, fixed: tagOf(L, k) })) : TUNINGS[to.key].L.map((L) => ({ L, fixed: nameOf(L) }));
  S.pendant = null;
  save(); controls(); layout();
}
function stopDemo(finish) {
  if (!demo) return;
  const to = demo.to;
  for (const t of demo.timers) t();
  if (finish) finishDemo(to); else { demo = null; delete stage.dataset.demo; ffButton(); }
}
$("ff").addEventListener("click", () => { if (!startShown() && !demo?.step) runDemo(); });
$("step").addEventListener("click", () => { if (!startShown() && !(demo && !demo.step)) runDemo(true); });
$("snap").addEventListener("change", (e) => { S.snap = e.target.value; e.target.blur(); save(); controls(); });
$("info").addEventListener("click", () => { S.info = !S.info; save(); controls(); draw(); });
$("zoom").addEventListener("click", () => { S.zoom = !S.zoom; save(); controls(); layout(); });
$("notes").addEventListener("click", () => { S.notes = !S.notes; save(); controls(); tick(); });

// ---------- sleep ----------
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) { probe(); return; }
  if (!ac) return;
  for (const i of [...voices.keys()]) stopVoice(i);
  ac.suspend().catch(() => {});
  try { if (navigator.audioSession) navigator.audioSession.type = "auto"; } catch {}
});
addEventListener("pagehide", () => { clearTimeout(saveT); try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} try { ac?.close(); } catch {} ac = null; cache.clear(); try { if (navigator.audioSession) navigator.audioSession.type = "auto"; } catch {} });

addEventListener("pageshow", (e) => { if (e.persisted) probe(); });
new ResizeObserver(layout).observe(stage);
controls();
layout();
probe();

window.resonateDebug = () => ({
  state: JSON.parse(JSON.stringify(S)), freqs: S.strings.map((_, i) => freqOf(i)), plucks: plucks.map((p) => ({ ...p })),
  scale, scaleDots: [...scaleTargets()].map(([k, i]) => [k, i]).sort(), dotsMoving,
  cmp: cmp && { phase: cmp.phase, ref: cmp.ref, seen: [...cmp.seen].sort((a, b) => a - b), chips: S.strings.map((_, i) => (i === cmp.ref || cmp.seen.has(i) ? cmpText(i) : null)) }, cmpGap: (v) => { CMP_GAP = v; },
  land: G?.land, span: G?.span, beats: $("beats").textContent, beatsOpen: !!S.beatsOpen, beatsLevel: $("beats").dataset.level || null, beatsD: $("beats").dataset.d === undefined || $("beats").dataset.d === "" ? null : +$("beats").dataset.d, pt: (i, a) => pt(i, a), dock: G && { ...G.dock },
  audio: ac?.state || null, lens: !!G?.lens, flash: S.strings.map((x) => flashOf(x, performance.now()) > 0), frac, clinks, locked, bin: () => binPt(), binHot: !!gripOff && drags.get("g") != null, glows: S.strings.map((_, i) => glowing(i)), tag: (i) => tagPt(i), fixed: S.strings.map((x) => x.fixed || null), stage: stageOf(), demo: demo && (demo.to.key || (demo.step ? "step" : demo.to.n === 6 ? "penta" : demo.to.n === 13 ? "pyth" : String(demo.to.n))), chain: chainCount(), tempering, setL: (i, L) => { S.strings[i].L = L; draw(); }, noteOf: (L) => noteOf(L), demoLog: demoLog.map((x) => ({ ...x })), speed: (v) => { demoSpeed = v; }, lockShown: !$("lock").hidden && !$("lock").classList.contains("out"), grip: (i) => gripOf(i),
  ending: (f) => { makeCtx(); const d = buffer(f, null).getChannelData(0), n = d.length, w = Math.round(n * 0.01); let pk = 0, e = 0; for (let k = 0; k < n; k++) pk = Math.max(pk, Math.abs(d[k])); for (let k = n - w; k < n; k++) e = Math.max(e, Math.abs(d[k])); return { dur: n / ac.sampleRate, peak: pk, end: e / pk }; }, voices: voices.size, partials: (f, x) => partials(f, x, 48000),
});
