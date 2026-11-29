// A synthetic singer for testing what Sing hears (v138; the owner: "a humanish voice singing perfectly and then not
// perfectly … debug presets I could load"). Not a real singing synthesizer: a source–filter voice — a glottal buzz
// (harmonics with a spectral tilt) shaped by the vowel's formants, taken from each syllable's spelling — with what a
// pitch and onset detector meets in a real voice: a scoop into a note, vibrato growing on a held note, a little pitch
// wander, breath, and consonants (s / f / sh hiss, m / n / l hum on without a gap, p / t / k a short silence and a
// burst). renderSinger(notes, preset, sr) → Float32Array; notes [{ t, d, midi, text }] (s from the line's start).

export const SINGERS = {
  perfect: { label: "Perfect" },
  human: { label: "Human", jitter: 0.05, cents: 18, scoop: 1, flatNote: 30 },
  shaky: { label: "Shaky", jitter: 0.06, cents: 25, scoop: 1.4, lateFirst: 0.35, rush: 0.12, wrong: 2 },
  key: { label: "Other key", shift: -3, tempo: 0.85, jitter: 0.03, cents: 12, scoop: 1 },
  octave: { label: "Octave down", shift: -12, jitter: 0.03, cents: 12, scoop: 1 },
};

// formants (Hz) and bandwidths for a few vowels
const VOWELS = {
  a: [[730, 90], [1090, 110], [2440, 160]],
  e: [[530, 80], [1840, 120], [2480, 160]],
  i: [[300, 70], [2250, 120], [3000, 180]],
  o: [[500, 80], [850, 100], [2400, 160]],
  u: [[330, 70], [900, 100], [2250, 160]],
  y: [[450, 80], [1500, 120], [2500, 160]], // (a neutral "uh")
  m: [[250, 60], [1200, 300], [2500, 400]], // (a nasal hum)
};
const vowelOf = (s) => {
  const v = (s.match(/[aeiouy]+/) || ["y"])[0];
  if (/^(ee|ea|ie|i)/.test(v)) return "i";
  if (/^(oo|u|ou|ew)/.test(v)) return "u";
  if (/^(o|oa|aw|au)/.test(v)) return "o";
  if (/^(e|ai|ay)/.test(v)) return "e";
  if (/^a/.test(v)) return "a";
  return "y";
};
// a syllable's leading consonant: its kind and length (s)
function onsetOf(s) {
  const c = (s.match(/^[^aeiouy]+/) || [""])[0];
  if (!c) return null;
  if (/^(s|sh|ch|f|th|h|z)/.test(c)) return { kind: "hiss", len: 0.09, hi: /^(s|sh|ch|z)/.test(c) };
  if (/^(m|n|l|r|w|y|ng|v)/.test(c)) return { kind: "hum", len: 0.08 };
  if (/^(p|t|k|b|d|g|c|q|j)/.test(c)) return { kind: "stop", len: 0.06 };
  return { kind: "hum", len: 0.06 };
}

// a seeded random (the same take every time for a preset)
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export function renderSinger(notes, preset = "perfect", sr = 48000) {
  const P = SINGERS[preset] || SINGERS.perfect, R = rng(7 + Object.keys(SINGERS).indexOf(preset) * 101);
  const tempo = P.tempo || 1, shift = P.shift || 0, lead = 0.8;
  // the sung notes: when and what (timing / pitch slips per preset)
  const sung = notes.map((n, i) => {
    let t = n.t / tempo + (P.jitter ? (R() * 2 - 1) * P.jitter : 0);
    if (P.lateFirst && i === 0) t += P.lateFirst;
    if (P.rush && i > notes.length / 3 && i < (2 * notes.length) / 3) t -= P.rush * ((i - notes.length / 3) / (notes.length / 3));
    let midi = n.midi + shift + (P.cents ? ((R() * 2 - 1) * P.cents) / 100 : 0);
    if (P.flatNote && i === Math.floor(notes.length / 2)) midi -= P.flatNote / 100;
    if (P.wrong && i === Math.floor(notes.length * 0.6)) midi += P.wrong;
    const text = String(n.text || "ah").toLowerCase().replace(/[^a-z]/g, "") || "ah";
    return { t: Math.max(0, t) + lead, d: n.d / tempo, midi, text, melisma: !n.text };
  });
  for (let i = 0; i < sung.length - 1; i++) if (sung[i].t + 0.03 > sung[i + 1].t) sung[i + 1].t = sung[i].t + 0.03;
  const end = sung.length ? sung[sung.length - 1].t + sung[sung.length - 1].d + 1 : 1;
  const N = Math.ceil(end * sr), out = new Float32Array(N);
  // per 5 ms block: the pitch, the vowel, the level, the hiss
  const hop = Math.round(sr * 0.005), B = Math.ceil(N / hop);
  const f0 = new Float32Array(B), amp = new Float32Array(B), hiss = new Float32Array(B), hissHi = new Uint8Array(B), vow = new Array(B).fill("y");
  let wander = 0;
  for (let b = 0; b < B; b++) {
    const t = b * 0.005;
    let k = -1;
    for (let i = 0; i < sung.length; i++) if (sung[i].t - (onsetOf(sung[i].text)?.len || 0) <= t) k = i; else break;
    if (k < 0) continue;
    const n = sung[k], next = sung[k + 1], on = onsetOf(n.text);
    const noteEnd = next ? Math.min(n.t + n.d, next.t - (onsetOf(next.text)?.len || 0)) : n.t + n.d;
    if (t > noteEnd + 0.04 && (!next || next.t - n.t - n.d > 0.05)) continue; // (a rest)
    wander += (R() * 2 - 1) * 0.6 - wander * 0.02; // (a slow random walk, ¢)
    const into = t - n.t, held = Math.max(0, into - 0.2);
    let m = n.midi + (wander * (P.jitter ? 1 : 0.3)) / 100;
    if (into >= 0 && into < 0.08 && !n.melisma) m -= ((P.scoop ?? 0.6) * 0.35) * (1 - into / 0.08); // (a scoop up into the note)
    m += 0.25 * Math.min(1, held / 0.4) * Math.sin(2 * Math.PI * 5.4 * t); // (vibrato, ±25¢ once held)
    f0[b] = 440 * 2 ** ((m - 69) / 12);
    let a = 1;
    if (into < 0) { // the consonant before the vowel
      if (on?.kind === "hiss") { a = 0.08; hiss[b] = 0.5; hissHi[b] = on.hi ? 1 : 0; }
      else if (on?.kind === "stop") { a = into > -0.015 ? 0 : 0; if (into > -0.012) hiss[b] = 0.9; }
      else { a = 0.35; vow[b] = "m"; }
      if (on?.kind !== "hum") f0[b] = 0;
    } else {
      a = Math.min(1, into / 0.04 + 0.35) * (t > noteEnd ? Math.max(0, 1 - (t - noteEnd) / 0.04) : 1);
      vow[b] = vowelOf(n.text);
    }
    amp[b] = a * (0.9 + 0.1 * Math.sin(2 * Math.PI * 0.7 * t));
  }
  // the voice: harmonics of f0 under the formants, plus breath
  let ph = 0, nb1 = 0, nb2 = 0, hb1 = 0, hb2 = 0;
  const H = 40;
  const gains = new Float32Array(H + 1);
  for (let b = 0; b < B; b++) {
    const f = f0[b], fm = VOWELS[vow[b]];
    if (f > 0) for (let h = 1; h <= H; h++) {
      const fh = f * h;
      if (fh > sr / 2 - 500) { gains[h] = 0; continue; }
      let g = 0;
      for (const [F, bw] of fm) g += 1 / (1 + ((fh - F) / bw) ** 2);
      gains[h] = (g + 0.02) / h ** 0.7;
    }
    const i0 = b * hop, i1 = Math.min(N, i0 + hop);
    for (let i = i0; i < i1; i++) {
      let s = 0;
      if (f > 0 && amp[b] > 0) {
        ph += f / sr;
        if (ph > 1e6) ph -= 1e6;
        for (let h = 1; h <= H; h++) if (gains[h]) s += gains[h] * Math.sin(2 * Math.PI * h * ph + h * 0.7);
        s *= amp[b] * 0.12;
      }
      // breath under the voice, hiss for the consonants (crudely band-shaped noise)
      const w = R() * 2 - 1;
      nb1 += 0.08 * (w - nb1); nb2 += 0.08 * (nb1 - nb2);
      hb1 = 0.6 * hb1 + 0.4 * w; hb2 = w - hb1;
      s += 0.004 * amp[b] * (w - nb2);
      if (hiss[b]) s += hiss[b] * 0.05 * (hissHi[b] ? hb2 : w - nb2);
      out[i] = s;
    }
  }
  // the room: a little noise all the way through, and a peak a singer close to a phone gives
  let pk = 0;
  for (let i = 0; i < N; i++) { out[i] += 0.0008 * (R() * 2 - 1); pk = Math.max(pk, Math.abs(out[i])); }
  if (pk > 0) for (let i = 0; i < N; i++) out[i] *= 0.35 / pk;
  return out;
}
