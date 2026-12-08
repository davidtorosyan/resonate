// The Score's sung view: a song written out the way it's sung — Sing's performance order (musicxml.js:
// repeats, endings, D.S. / D.S.S. / To Coda / Fine taken), every bar once per time it's played, each
// note with only the words it sings on that pass (musicxml.js chooseVerses, the rules Sing's
// unfold follows: verse k on pass k, a refrain printed once sung each time, a pickup into the next
// verse…), shown as verse 1. What made sense only folded goes: repeat signs, endings, segno / coda
// signs and D.S. / To Coda words, ties into or out of a jump. A double bar marks where it jumps;
// after one the clefs, key, time and divisions in effect at the bar played are restated. Bars keep
// their printed numbers.
//
//   sungXml(xml) → { xml, origin: [written bar index of each bar], passes: [verse pass of each] }
//     | null (nothing to write out: no repeats or jumps, or verses no pass reaches — a hymn)

import { parseMusicXml, chooseVerses } from "./musicxml.js?v=197";

const kids = (el, name) => [...el.children].filter((c) => c.nodeName === name);
const kid = (el, name) => [...el.children].find((c) => c.nodeName === name) || null;
const JUMP_WORDS = /\bD\.\s?[SC]\.|\bdal\s+segno\b|\bda\s+capo\b|\bto\s+coda\b|^\s*(?:Þ+\s*)?coda\s*(?:I{1,3}|[123])?\s*(?:Þ+)?\s*$|^\s*fine\s*$/i;

export function sungXml(xml) {
  let sc;
  try { sc = parseMusicXml(xml); } catch { return null; }
  const order = sc.measureOf, passes = sc.passOf;
  if (!Array.isArray(order) || !Array.isArray(passes) || order.length !== passes.length) return null;
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror")) return null;
  const parts = [...doc.querySelectorAll("score-partwise > part")];
  for (const part of parts) {
    const ms = kids(part, "measure");
    // the attributes in effect at each written bar's start
    const state = [];
    const cur = { divisions: null, time: null, staves: null, transpose: null, keys: new Map(), clefs: new Map() };
    for (const m of ms) {
      state.push({ divisions: cur.divisions, time: cur.time, staves: cur.staves, transpose: cur.transpose, keys: new Map(cur.keys), clefs: new Map(cur.clefs) });
      for (const at of kids(m, "attributes")) {
        for (const c of at.children) {
          if (c.nodeName === "divisions") cur.divisions = c;
          else if (c.nodeName === "time") cur.time = c;
          else if (c.nodeName === "staves") cur.staves = c;
          else if (c.nodeName === "transpose") cur.transpose = c;
          else if (c.nodeName === "key") cur.keys.set(c.getAttribute("number") || "0", c);
          else if (c.nodeName === "clef") cur.clefs.set(c.getAttribute("number") || "1", c);
        }
      }
    }
    // each written bar's lyric notes per staff, for the verse choice
    const lyricNotes = ms.map((m) => {
      const byStaff = new Map();
      const rest = new Map(), seen = new Map();
      for (const n of kids(m, "note")) {
        const st = kid(n, "staff")?.textContent || "1";
        if (!byStaff.has(st)) byStaff.set(st, []);
        if (kid(n, "rest")) { rest.set(st, true); seen.set(st, true); continue; }
        if (kid(n, "chord")) continue;
        const ls = kids(n, "lyric").filter((l) => kid(l, "text"));
        if (!ls.length) { seen.set(st, true); continue; }
        const verses = {};
        for (const l of ls) verses[l.getAttribute("number") || "1"] = l;
        byStaff.get(st).push({ verses, restBefore: !!rest.get(st), firstLate: !byStaff.get(st).length && !!seen.get(st), el: n });
        rest.set(st, false);
        seen.set(st, true);
      }
      return byStaff;
    });
    const out = [];
    order.forEach((i, k) => {
      const m = ms[i];
      if (!m) return;
      const c = m.cloneNode(true);
      c.removeAttribute("id");
      for (const e of c.querySelectorAll("[id]")) e.removeAttribute("id");
      for (const p of kids(c, "print")) p.remove();
      const jumpIn = k > 0 && order[k - 1] !== i - 1;
      const jumpOut = k + 1 < order.length && order[k + 1] !== i + 1;
      // the road map and repeats go
      for (const bl of kids(c, "barline")) if (kid(bl, "repeat") || kid(bl, "ending")) bl.remove();
      for (const d of kids(c, "direction")) {
        for (const dt of kids(d, "direction-type")) {
          if (kid(dt, "segno") || kid(dt, "coda")) dt.remove();
          else if (kids(dt, "words").some((w) => JUMP_WORDS.test(w.textContent))) dt.remove();
        }
        if (!kids(d, "direction-type").length) { d.remove(); continue; }
      }
      for (const s of c.querySelectorAll("sound")) {
        for (const a of ["segno", "dalsegno", "dacapo", "tocoda", "coda", "fine", "resonate-al"]) s.removeAttribute(a);
        if (!s.attributes.length && !s.children.length) s.remove();
      }
      // restate what's in effect after a jump
      if (jumpIn) {
        const st = state[i], at = doc.createElement("attributes");
        if (st.divisions) at.appendChild(st.divisions.cloneNode(true));
        for (const key of st.keys.values()) at.appendChild(key.cloneNode(true));
        if (st.time) at.appendChild(st.time.cloneNode(true));
        if (st.staves) at.appendChild(st.staves.cloneNode(true));
        for (const clef of st.clefs.values()) at.appendChild(clef.cloneNode(true));
        if (st.transpose) at.appendChild(st.transpose.cloneNode(true));
        if (at.children.length) c.insertBefore(at, [...c.children].find((e) => e.nodeName !== "print") || null);
      }
      if (jumpOut && part === parts[0]) {
        const bl = doc.createElement("barline");
        bl.setAttribute("location", "right");
        const bs = doc.createElement("bar-style");
        bs.textContent = "light-light";
        bl.appendChild(bs);
        c.appendChild(bl);
      }
      // ties into a jump's target, or out of the bar before one
      const notes = kids(c, "note"), key = (n) => `${kid(n, "staff")?.textContent || 1}|${kid(n, "voice")?.textContent || 1}|${kid(n, "pitch")?.textContent.replace(/\s+/g, "")}`;
      const dropTie = (n, type) => {
        for (const t of kids(n, "tie")) if (t.getAttribute("type") === type) t.remove();
        for (const t of n.querySelectorAll("notations > tied")) if (t.getAttribute("type") === type) t.remove();
      };
      const hasTie = (n, type) => kids(n, "tie").some((t) => t.getAttribute("type") === type);
      if (jumpIn) {
        const started = new Set();
        for (const n of notes) {
          if (hasTie(n, "stop") && !started.has(key(n))) dropTie(n, "stop");
          if (hasTie(n, "start")) started.add(key(n));
        }
      }
      if (jumpOut) {
        const stopped = new Set();
        for (const n of [...notes].reverse()) {
          if (hasTie(n, "start") && !stopped.has(key(n))) dropTie(n, "start");
          if (hasTie(n, "stop")) stopped.add(key(n));
        }
      }
      // the words of this pass, as verse 1
      const pass = passes[k];
      const nextWritten = k + 1 < order.length && order[k + 1] === i + 1 ? i + 1 : -1;
      const lastBeforeRepeat = k + 1 < order.length && order[k + 1] !== i + 1 && order[k + 1] < i;
      const cloneNotes = kids(c, "note");
      const origNotes = kids(m, "note");
      for (const [st, ns] of lyricNotes[i]) {
        if (!ns.length) continue;
        const nextHasV = nextWritten >= 0 && (lyricNotes[nextWritten].get(st) || []).some((n) => n.verses[String(pass)]);
        const pick = chooseVerses(ns, pass, { nextHasV, lastBeforeRepeat, firstLate: ns[0].firstLate });
        ns.forEach((n, j) => {
          const cn = cloneNotes[origNotes.indexOf(n.el)];
          if (!cn) return;
          for (const l of kids(cn, "lyric")) {
            const num = l.getAttribute("number") || "1";
            if (pick[j] && num === pick[j]) l.setAttribute("number", "1");
            else l.remove();
          }
        });
      }
      // chord notes and notes with no syllable chosen keep no other verse's words
      for (const cn of cloneNotes) for (const l of kids(cn, "lyric")) if ((l.getAttribute("number") || "1") !== "1") l.remove();
      out.push(c);
    });
    for (const m of ms) m.remove();
    for (const c of out) part.appendChild(c);
  }
  return { xml: new XMLSerializer().serializeToString(doc), origin: order.slice(), passes: passes.slice() };
}
