// A whole score moved to another key, as a notation editor transposes: the new key with the fewest
// accidentals (music.js transposeKey, for each key signature's stretch — v210) and every note, key signature and
// chord symbol moved by that one interval — its semitones and its size in letters — so C minor up a
// tone is D minor, its A♭ a B♭ and its leading tone B♮ a C♯. Moving by an interval keeps every note's
// alteration against its key, so a printed accidental stays printed (its sign follows the new
// alteration) and an unmarked note stays unmarked. Parts with a <transpose> move the same way (their
// written pitch). Rests, ids, lyrics, everything else untouched.
//
//   transposeXml(xml, semis) → xml (the same string for 0)
//   scoreShift(key) → the Score's semitones for Sing's per-song key (resonate.sing.keys): a whole-song
//     shift folded into −5…+6 (the octave is the singer's: the piano stays where it's printed), a
//     key split by phrase octaves ("fit:s") its key s, else 0
//   keyFor(old, s) → Sing's key after the Score picked s: the singer's octave kept (−12 then +2 → −10),
//     a split stays a split in that key

import { transposeKey } from "./music.js?v=212";

const LETTERS = "CDEFGAB";
const PC = [0, 2, 4, 5, 7, 9, 11];
const ACC = { "-2": "flat-flat", "-1": "flat", 0: "natural", 1: "sharp", 2: "double-sharp" };

export const fold = (t) => { const r = ((Math.round(t) % 12) + 12) % 12; return r > 6 ? r - 12 : r; };
export function scoreShift(key) {
  if (typeof key === "number" && Number.isFinite(key)) return fold(key);
  if (typeof key === "string" && /^fit:-?\d+$/.test(key)) return fold(Number(key.slice(4)));
  return 0;
}
export function keyFor(old, s) {
  if (typeof old === "string" && /^fit:-?\d+$/.test(old)) return `fit:${s === 6 ? -6 : s}`;
  const o = typeof old === "number" && Number.isFinite(old) ? old : 0;
  return s + 12 * Math.round((o - s) / 12);
}

const kid = (el, name) => [...el.children].find((c) => c.nodeName === name) || null;

// (step, alter, octave) moved by semis / steps; double sharps and flats beyond are respelled
function move(step, alter, octave, semis, steps) {
  const l = LETTERS.indexOf(step);
  if (l < 0) return null;
  const midi = 12 * (octave + 1) + PC[l] + alter + semis;
  let idx = 7 * octave + l + steps;
  let o = Math.floor(idx / 7), nl = idx - 7 * o;
  let a = midi - (12 * (o + 1) + PC[nl]);
  if (Math.abs(a) > 2) { // (an enharmonic letter: the nearest one)
    idx += a > 0 ? 1 : -1;
    o = Math.floor(idx / 7); nl = idx - 7 * o;
    a = midi - (12 * (o + 1) + PC[nl]);
  }
  return { step: LETTERS[nl], alter: a, octave: o };
}
const setText = (parent, name, value, before = null) => {
  let el = kid(parent, name);
  if (value === null) { el?.remove(); return; }
  if (!el) { el = parent.ownerDocument.createElement(name); parent.insertBefore(el, before); }
  el.textContent = String(value);
};

// (v200) voice = the sung parts' semitones when they differ from the rest (the Score's key unlinked
// from Sing's): a part is sung when ≥ 2 of its notes, and ≥ ¼ of them, carry a lyric.
export function transposeXml(xml, semis, voice = semis) {
  semis = Math.round(semis || 0);
  voice = Math.round(voice || 0);
  if ((!semis && !voice) || typeof xml !== "string") return xml;
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror")) return xml;
  if (semis === voice) moveIn(doc, [doc.documentElement], semis);
  else {
    const parts = [...doc.querySelectorAll("part")], ids = sungIds(doc);
    const sung = parts.filter((p) => ids.includes(p.getAttribute("id")));
    moveIn(doc, sung, voice);
    moveIn(doc, parts.filter((p) => !sung.includes(p)), semis);
  }
  return new XMLSerializer().serializeToString(doc);
}
export const sungIds = (doc) => [...doc.querySelectorAll("part")].filter((p) => { const n = p.querySelectorAll("note > pitch").length, l = p.querySelectorAll("note > lyric").length; return l >= 2 && l >= n / 4; }).map((p) => p.getAttribute("id"));
// (v210) Each key signature's stretch moves by its own interval: the key with the fewest accidentals
// from that key (transposeKey), so a song whose intro is in A♭ and whose body is in A, moved +3, has
// its intro in B and its body in C — one interval from the first key spelled the body's A as B♯ and
// its C♯ as D𝄪 under a key of 12 sharps folded to C.
function moveIn(doc, roots, semis) {
  if (!semis || !roots.length) return;
  const parts = roots.flatMap((r) => (r.nodeName === "part" ? [r] : [...r.querySelectorAll("part")]));
  const stepsOf = (f) => transposeKey(Math.max(-7, Math.min(7, f)), semis).steps;
  for (const part of parts) {
    const keys = { all: 0 }; // staff number (or "all") → fifths as written
    const firstKey = part.querySelector("key > fifths");
    if (firstKey) keys.all = Number(firstKey.textContent) || 0;
    const keyFor = (staff) => (staff != null && keys[staff] != null ? keys[staff] : keys.all);
    for (const m of part.querySelectorAll(":scope > measure")) {
      for (const el of m.children) {
        if (el.nodeName === "attributes") {
          for (const k of el.children) {
            if (k.nodeName !== "key") continue;
            const f = kid(k, "fifths");
            if (!f) continue;
            const w = Number(f.textContent) || 0, num = k.getAttribute("number");
            if (num) keys[num] = w; else { for (const n of Object.keys(keys)) delete keys[n]; keys.all = w; }
            f.textContent = String(transposeKey(Math.max(-7, Math.min(7, w)), semis).fifths);
          }
        } else if (el.nodeName === "note") {
          const p = kid(el, "pitch");
          if (!p) continue;
          const steps = stepsOf(keyFor(kid(el, "staff")?.textContent.trim()));
          const step = kid(p, "step")?.textContent.trim(), oct = Number(kid(p, "octave")?.textContent);
          const alter = Number(kid(p, "alter")?.textContent || 0) || 0;
          if (!step || !Number.isFinite(oct)) continue;
          const mv = move(step, alter, oct, semis, steps);
          if (!mv) continue;
          kid(p, "step").textContent = mv.step;
          setText(p, "alter", mv.alter || null, kid(p, "octave"));
          kid(p, "octave").textContent = String(mv.octave);
          const acc = kid(el, "accidental");
          if (acc) acc.textContent = ACC[mv.alter] || "natural";
        } else if (el.nodeName === "harmony") {
          const steps = stepsOf(keyFor(kid(el, "staff")?.textContent.trim()));
          for (const [s, a] of [["root-step", "root-alter"], ["bass-step", "bass-alter"]]) {
            for (const st of el.querySelectorAll(s)) {
              const par = st.parentNode, al = kid(par, a);
              const mv = move(st.textContent.trim(), Number(al?.textContent || 0) || 0, 4, semis, steps);
              if (!mv) continue;
              st.textContent = mv.step;
              if (mv.alter) { if (al) al.textContent = String(mv.alter); else { const n = doc.createElement(a); n.textContent = String(mv.alter); st.after(n); } }
              else al?.remove();
            }
          }
        }
      }
    }
  }
}
