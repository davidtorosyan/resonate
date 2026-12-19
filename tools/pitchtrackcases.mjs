// The Record page's two readings (public/pitchtrack.js): Normal must read a take as the live take
// does; Generous must keep what Normal splits or misses together — quiet, breathy, wobbly, scooped,
// dropping out, an octave slip — without making notes out of noise or silence.
import { pitchTrack, segmentFrames, repairOctaves, readTake, NORMAL, GENEROUS } from "../public/pitchtrack.js";
import { renderSinger } from "../public/testsinger.js";
let fail = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { fail++; console.log("FAIL", m); } else console.log("ok -", m); };
const SR = 48000;
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;
// pieces: { midi (or null: silence), dur, amp, vib (semitones), vibHz, scoop (semitones below, over scoopS), noise }
function voice(pieces) {
  const total = pieces.reduce((a, p) => a + p.dur, 0);
  const out = new Float32Array(Math.ceil(total * SR));
  let i = 0, phase = 0;
  for (const p of pieces) {
    const len = Math.round(p.dur * SR);
    for (let k = 0; k < len; k++, i++) {
      const t = k / SR;
      let s = 0;
      if (p.midi != null) {
        let m = p.midi + (p.vib || 0) * Math.sin(2 * Math.PI * (p.vibHz || 5.5) * t);
        if (p.scoop && t < (p.scoopS || 0.15)) m -= p.scoop * (1 - t / (p.scoopS || 0.15));
        phase += 2 * Math.PI * 440 * 2 ** ((m - 69) / 12) / SR;
        const env = Math.min(1, t / 0.02, (p.dur - t) / 0.02);
        s = env * (p.amp ?? 0.1) * (Math.sin(phase) + 0.5 * Math.sin(2 * phase) + 0.25 * Math.sin(3 * phase)) / 1.2;
      }
      out[i] = s + (p.noise || 0) * rnd();
    }
  }
  return { data: out, sampleRate: SR, start: 0 };
}
const notes = (r) => r.segments.map((s) => s.note).join(" ");
const both = (a) => [readTake(a, NORMAL), readTake(a, GENEROUS)];

{ // clean notes: both the same three
  const [nm, g] = both(voice([{ midi: 60, dur: 0.5 }, { midi: null, dur: 0.15 }, { midi: 62, dur: 0.5 }, { midi: null, dur: 0.15 }, { midi: 64, dur: 0.5 }]));
  ok(notes(nm) === "60 62 64" && notes(g) === "60 62 64", `clean C D E: normal ${notes(nm)}, generous ${notes(g)}`);
}
{ // a quiet note (rms under MIN_RMS, over half of it): normal misses it, generous keeps it
  const [nm, g] = both(voice([{ midi: 60, dur: 0.6 }, { midi: null, dur: 0.2 }, { midi: 64, dur: 0.6, amp: 0.011 }]));
  ok(notes(nm) === "60" && notes(g) === "60 64", `a quiet E: normal ${notes(nm)}, generous ${notes(g)}`);
}
{ // a breathy note (noise under the tone): generous still hears one note
  const [nm, g] = both(voice([{ midi: 57, dur: 1.0, amp: 0.03, noise: 0.02 }]));
  ok(g.segments.length === 1 && g.segments[0].note === 57, `breathy A3: normal ${notes(nm)}, generous ${notes(g)}`);
  ok(g.segments.length <= Math.max(1, nm.segments.length), "generous no more broken up than normal (breathy)");
}
{ // a wide, slow vibrato (±0.7 semitone): generous one note
  const [nm, g] = both(voice([{ midi: 62, dur: 1.5, vib: 0.7, vibHz: 4.5 }]));
  ok(notes(g) === "62", `wide vibrato D4: normal ${notes(nm)}, generous ${notes(g)}`);
  ok(nm.segments.length > g.segments.length, `normal splits the vibrato (${nm.segments.length} notes), generous doesn't`);
}
{ // a scoop from two semitones under: generous one note
  const [nm, g] = both(voice([{ midi: 65, dur: 0.8, scoop: 2, scoopS: 0.2 }]));
  ok(notes(g) === "65", `scooped F4: normal ${notes(nm)}, generous ${notes(g)}`);
}
{ // a 120 ms dropout inside a held note — the voice still there, breathy, its pitch lost: generous one note
  // (v231: a 120 ms silence is a gap between two words, below)
  const [nm, g] = both(voice([{ midi: 60, dur: 0.6 }, { midi: null, dur: 0.12, noise: 0.08 }, { midi: 60, dur: 0.6 }]));
  ok(g.segments.length === 1, `a breathy dropout: normal ${nm.segments.length} notes, generous ${g.segments.length}`);
}
// Short words (v231; the owner: Generous was "cutting off short words"). Each piece of voice set off
// by a gap or a consonant is a note however short; the pitch, from that word's own frames.
const W = (ms) => ({ midi: null, dur: ms / 1000 });
const words = (pieces) => readTake(voice([...pieces, W(150)]), GENEROUS);
{
  ok(notes(words([{ midi: 60, dur: 0.12 }, W(60), { midi: 62, dur: 0.12 }, W(60), { midi: 64, dur: 0.12 }, W(60), { midi: 62, dur: 0.4 }])) === "60 62 64 62",
    "120 ms words a step apart, 60 ms gaps: four notes");
  ok(notes(words([{ midi: 62, dur: 0.14 }, W(50), { midi: 64, dur: 0.8 }])) === "62 64", "a short pickup word before a long note stays");
  ok(notes(words([{ midi: 64, dur: 0.8 }, W(50), { midi: 62, dur: 0.14 }, W(80), { midi: 60, dur: 0.6 }])) === "64 62 60", "a short word a step under a long one stays");
  ok(notes(words([60, 62, 60, 59, 60].map((m) => ({ midi: m, dur: 0.13 })))) === "60 62 60 59 60", "130 ms notes sung legato: five");
  ok(notes(words([{ midi: 60, dur: 0.15 }, W(50), { midi: 60, dur: 0.15 }, W(50), { midi: 60, dur: 0.15 }])) === "60 60 60", "three words on one pitch, 50 ms apart: three");
  ok(notes(words([{ midi: 60, dur: 0.1 }, W(40), { midi: 64, dur: 0.1 }, W(40), { midi: 67, dur: 0.1 }, W(40), { midi: 72, dur: 0.4 }])) === "60 64 67 72", "100 ms words leaping: four");
}
{ // repeated notes with a clear breath (250 ms) stay two in both
  const [nm, g] = both(voice([{ midi: 60, dur: 0.5 }, { midi: null, dur: 0.25 }, { midi: 60, dur: 0.5 }]));
  ok(nm.segments.length === 2 && g.segments.length === 2, `two Cs with a breath: normal ${nm.segments.length}, generous ${g.segments.length}`);
}
{ // a quick run of real notes (150 ms each) survives generous's longer windows
  const [nm, g] = both(voice([60, 62, 64, 65, 67].map((m) => ({ midi: m, dur: 0.18 }))));
  ok(notes(g) === "60 62 64 65 67", `a quick run: normal ${notes(nm)}, generous ${notes(g)}`);
}
{ // silence and room noise: nothing in either
  for (const amp of [0, 0.004, 0.008, 0.02]) {
    const [nm, g] = both(voice([{ midi: null, dur: 2, noise: amp }]));
    ok(nm.segments.length === 0 && g.segments.length === 0, `noise ${amp}: normal ${nm.segments.length}, generous ${g.segments.length}`);
  }
}
{ // octave slips: a run of frames an octave up folded back, real leaps kept
  const fr = [];
  for (let k = 0; k < 90; k++) fr.push({ t: k / 60, midi: 60 + 0.05 * Math.sin(k) + (k >= 40 && k < 44 ? 12 : 0) });
  const fixed = repairOctaves(fr);
  ok(fixed.every((f) => Math.abs(f.midi - 60) < 0.2), "an octave slip (4 frames) folded back");
  ok(segmentFrames(fixed, GENEROUS).length === 1, "and the note stays one");
  const leap = [];
  for (let k = 0; k < 90; k++) leap.push({ t: k / 60, midi: k < 45 ? 60 : 72 });
  ok(segmentFrames(repairOctaves(leap), GENEROUS).map((s) => s.note).join(" ") === "60 72", "a real octave leap kept");
}
{ // Normal offline = record.js's live rules on the same frames (the batch port is exact)
  const a = voice([{ midi: 60, dur: 0.5 }, { midi: 61.6, dur: 0.4 }, { midi: null, dur: 0.05 }, { midi: 60, dur: 0.3 }]);
  const fr = pitchTrack(a.data, a.sampleRate, NORMAL);
  ok(fr.length > 60 && fr.every((f) => "rms" in f && "clarity" in f), "pitchTrack gives frames with rms and clarity");
  ok(notes(readTake(a, NORMAL)) === "60 62 60", `normal reads 60 62 60: ${notes(readTake(a, NORMAL))}`);
}
{ // the app's test singer (consonants, breath, scoops): a quick syllabic line and Amazing Grace's
  const line = (ln) => { let t = 0.2; return ln.map(([text, midi, d]) => { const x = { t, d, midi, text }; t += d; return x; }); };
  const fast = line([["it's", 64, .18], ["a", 64, .18], ["beau", 67, .18], ["ti", 69, .18], ["ful", 67, .18], ["day", 64, .6], ["and", 62, .15], ["I", 64, .15], ["can", 65, .15], ["see", 67, .5]]);
  const q = 0.667, ag = line([["A", 63, q], ["ma", 68, 2 * q], ["zing", 72, q / 2], ["grace", 72, q / 2], ["how", 70, q], ["sweet", 68, 2 * q], ["the", 72, q], ["sound", 72, q], ["that", 70, q], ["saved", 68, 2 * q]]);
  const read = (ns, who, p) => notes(readTake({ data: renderSinger(ns, who), sampleRate: 48000, start: 0 }, p));
  for (const who of ["perfect", "human"]) {
    const g = read(fast, who, GENEROUS);
    // ("it's a": one pitch, only an s between — read as one note; a known limit)
    ok(/^64 (64 )?67 69 67 64 62 64 65 67$/.test(g), `${who}, a quick syllabic line: generous ${g} (normal ${read(fast, who, NORMAL)})`);
    const a = read(ag, who, GENEROUS);
    ok(a === "63 68 72 72 70 68 72 72 70 68", `${who}, Amazing Grace: generous ${a} (normal ${read(ag, who, NORMAL)})`);
  }
}
console.log(`${n - fail}/${n} passed`);
process.exit(fail ? 1 : 0);
