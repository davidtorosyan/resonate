// The Score's melody recorder (public/hummelody.js): synthetic hums and whistles → notes on the beat.
import { segment, transcribe } from "../public/hummelody.js";
let fail = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { fail++; console.log("FAIL", m); } };
// frames every 10 ms of [midi | null, seconds] pieces, with a little wobble and a cents offset
function frames(spec, { cents = 0, wob = 0.15, step = 0.01, glitch = false, rmsDip = false } = {}) {
  const out = []; let t = 0, k = 0;
  for (const [m, d] of spec) for (let e = t + d; t < e - 1e-9; t += step, k++) {
    let midi = m == null ? null : m + cents / 100 + wob * Math.sin(k * 0.7);
    if (glitch && midi != null && k % 37 === 0) midi += 12;
    const dip = rmsDip && m != null && (t % beat) > beat - 0.04 ? 0.01 : 0.1;
    out.push({ t, midi, rms: m == null ? 0.001 : dip });
  }
  return out;
}
const beat = 60 / 120; // ♩=120
const names = (r) => r.events.map((e) => (e.kind === "rest" ? "r" : e.notes[0].midi) + ":" + e.dur + (e.tie ? "~" : "")).join(" ");
// 1. quarters C D E F, a short breath between, at ♩=120
{
  const spec = []; for (const m of [60, 62, 64, 65]) spec.push([m, beat - 0.05], [null, 0.05]);
  const r = transcribe(frames(spec), { bpm: 120 });
  ok(names(r) === "60:24 62:24 64:24 65:24", "quarters: " + names(r));
}
// 2. sung 35 cents sharp throughout → the same notes
{
  const spec = []; for (const m of [67, 69, 71, 72]) spec.push([m, beat - 0.04], [null, 0.04]);
  const r = transcribe(frames(spec, { cents: 35 }), { bpm: 120 });
  ok(names(r) === "67:24 69:24 71:24 72:24", "sharp: " + names(r));
}
// 3. a whistle two octaves up → down to the staff
{
  const spec = []; for (const m of [84, 86, 88]) spec.push([m, beat * 2 - 0.05], [null, 0.05]);
  const r = transcribe(frames(spec, { glitch: true }), { bpm: 120 });
  ok(r.shift === -12 && names(r) === "72:48 74:48 76:48", "whistle: " + names(r) + " shift " + r.shift);
}
// 4. legato (no gap) quarters, a half, a rest, then a note held over the bar line
{
  const spec = [[60, beat], [64, beat], [67, beat], [65, beat * 3], [null, beat], [60, beat]];
  const r = transcribe(frames(spec), { bpm: 120 });
  ok(names(r) === "60:24 64:24 67:24 65:24~ 65:48 r:24 60:24", "legato: " + names(r));
}
// 5. eighths
{
  const spec = []; for (const m of [60, 62, 64, 62, 60, 62, 64, 64]) spec.push([m, beat / 2 - 0.08], [null, 0.08]);
  const r = transcribe(frames(spec), { bpm: 120 });
  ok(names(r) === "60:12 62:12 64:12 62:12 60:12 62:12 64:12 64:12", "eighths: " + names(r));
}
// 5b. the same note struck again with only a dip in level (no silence)
{
  const r = transcribe(frames([[64, beat * 4]], { rmsDip: true }), { bpm: 120 });
  ok(names(r) === "64:24 64:24 64:24 64:24", "repeated by level: " + names(r));
}
// 6. a late start: the first note in the recording's second bar
{
  const r = transcribe(frames([[null, beat * 4 + 0.01], [62, beat * 2]]), { bpm: 120 });
  ok(r.at === 96 && names(r) === "62:48", "late start: at " + r.at + " " + names(r));
}
// 7. silence → nothing
ok(segment(frames([[null, 2]])).length === 0, "silence");
console.log(`${n - fail}/${n} passed`);
process.exit(fail ? 1 : 0);
