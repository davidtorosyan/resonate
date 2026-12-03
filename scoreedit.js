// The Score's edit mode (v146): a song made here (composer.js keeps its text in its MusicXML) written
// in place — the Score above is the preview, drawn again as you write. A strip over the music: the
// song's name, ♩, time, key; Voice · Right hand · Left hand · Words, each a line of text (composer.js
// says how notes are written); lengths, rest, tie, bar, ‹ › and ⌫ for the selected note. A note
// tapped on the music selects it (its text); a piano key writes a note — over the selected one, else
// at the cursor —, two keys held together a chord. Every change keeps what comes after it: a note
// that took its octave or length from the one changed is given its own.
//
//   const ed = mountEditor(beforeEl, { src, onChange(src), onDone() })
//   ed.built(result)        // buildScore's result for the text shown: ids → text, what wasn't read
//   ed.pick(ids)            // notes tapped on the music
//   ed.key(midi, held)      // a key pressed (held: keys already down)
//   ed.decorate(root)       // the selection's notes coloured in the drawn music
//   ed.destroy()

import { parsePart, tokenize, splitToken, pitchText, refOf, stateAfter, durLetter, DURS, START_OCTAVE } from "./composer.js?v=146";

const PARTS = [["voice", "Voice"], ["rh", "R.H."], ["lh", "L.H."], ["lyrics", "Words"]];
const LENS = [["w", "𝅝", "Whole"], ["h", "𝅗𝅥", "Half"], ["q", "♩", "Quarter"], ["e", "♪", "Eighth"], ["s", "𝅘𝅥𝅯", "Sixteenth"]];
const KEYS = [];
{
  const MAJ = ["C♭", "G♭", "D♭", "A♭", "E♭", "B♭", "F", "C", "G", "D", "A", "E", "B", "F♯", "C♯"];
  const MIN = ["A♭", "E♭", "B♭", "F", "C", "G", "D", "A", "E", "B", "F♯", "C♯", "G♯", "D♯", "A♯"];
  for (let f = -6; f <= 6; f++) KEYS.push([`${f}:major`, `${MAJ[f + 7]} major`]);
  for (let f = -6; f <= 6; f++) KEYS.push([`${f}:minor`, `${MIN[f + 7]} minor`]);
}
const TIMES = ["4/4", "3/4", "2/4", "2/2", "6/8", "3/8", "9/8", "12/8", "5/4"];

const CSS = `
.se { display: flex; flex-direction: column; gap: 6px; padding: 6px 8px 8px; background: #17163a; border-bottom: 1px solid rgba(255,255,255,0.12); color: #e8e8f0; font: 14px system-ui, -apple-system, "Segoe UI", sans-serif; flex: none; }
.se .row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.se input, .se select, .se button, .se textarea { font: inherit; color: inherit; background: rgba(255,255,255,0.07); border: 1px solid rgba(255,255,255,0.18); border-radius: 10px; }
.se input, .se select { min-height: 36px; padding: 0 8px; }
.se button { min-height: 36px; min-width: 36px; padding: 0 8px; touch-action: manipulation; -webkit-user-select: none; user-select: none; }
.se button[aria-pressed="true"] { background: rgba(166,79,255,0.35); border-color: #a64fff; }
.se .title { flex: 1 1 9rem; min-width: 7rem; font-weight: 600; }
.se .tempo { display: flex; align-items: center; gap: 4px; }
.se .tempo input { width: 4.2rem; }
.se .done { margin-left: auto; background: #a64fff; border-color: #a64fff; font-weight: 600; }
.se .tabs { display: flex; gap: 4px; }
.se .tabs button[aria-selected="true"] { background: rgba(166,79,255,0.35); border-color: #a64fff; }
.se textarea { width: 100%; box-sizing: border-box; min-height: 3.4em; max-height: 9em; padding: 6px 8px; resize: vertical; font-family: ui-monospace, "SF Mono", "Cascadia Code", monospace; font-size: 15px; line-height: 1.45; }
.se .lens button { font-size: 19px; padding: 0 6px; }
.se .gap { width: 6px; }
.se .facts { display: contents; }
.se .factsbtn { display: none; }
@media (max-width: 699px) {
  .se { gap: 5px; padding: 5px 6px 6px; }
  .se .factsbtn { display: inline-block; }
  .se .facts { display: none; }
  .se[data-facts] .facts { display: flex; gap: 6px; flex-basis: 100%; order: 5; }
  .se .tools { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; -webkit-overflow-scrolling: touch; }
  .se .tools::-webkit-scrollbar { display: none; }
  .se .tools > *, .se .lens > * { flex: none; }
  .se .lens { flex-wrap: nowrap; }
  .se button, .se input, .se select { min-height: 34px; }
  .se textarea { min-height: 2.6em; max-height: 6em; }
  .se .help { display: none; }
}
.se .err { color: #ffb86b; font-size: 12.5px; min-height: 0; }
.se .err:empty { display: none; }
.se .help { font-size: 12.5px; color: rgba(232,232,240,0.7); }
.se .help summary { cursor: pointer; }
.se .help code { color: #fff; }
#stage .se-sel, #stage .se-sel * { fill: #ff7a1a !important; stroke: #ff7a1a; color: #ff7a1a; }
`;

const el = (tag, props = {}, kids = []) => { const e = document.createElement(tag); Object.assign(e, props); for (const k of kids) e.append(k); return e; };
const btn = (text, title, on) => { const b = el("button", { type: "button", textContent: text, title }); b.setAttribute("aria-label", title); b.addEventListener("click", on); return b; };

export function mountEditor(before, { src: src0, onChange, onDone }) {
  if (!document.getElementById("se-style")) document.head.append(el("style", { id: "se-style", textContent: CSS }));
  const src = { title: "", tempo: 90, time: "4/4", fifths: 0, mode: "major", voice: "", lyrics: "", rh: "", lh: "", ...src0 };
  const E = { part: src.voice || !(src.rh || src.lh) ? "voice" : "rh", sel: { voice: null, rh: null, lh: null, lyrics: null }, len: "q", dots: 0, built: null, last: null, undo: [], ids: [] };
  const root = el("section", { className: "se" });
  root.setAttribute("aria-label", "Edit the song");

  // --- the song's facts -------------------------------------------------------------------------
  const title = el("input", { className: "title", value: src.title, placeholder: "Title", ariaLabel: "Title" });
  const tempo = el("input", { type: "number", min: 20, max: 300, step: 1, value: src.tempo, ariaLabel: "Tempo, quarter notes a minute" });
  const time = el("select", { ariaLabel: "Time signature" }, TIMES.map((t) => new Option(t, t)));
  time.value = TIMES.includes(src.time) ? src.time : "4/4";
  const keySel = el("select", { ariaLabel: "Key" }, KEYS.map(([v, t]) => new Option(t, v)));
  keySel.value = `${src.fifths}:${src.mode}`;
  if (!keySel.value) keySel.value = "0:major";
  const done = btn("Done", "Done editing", () => onDone?.());
  done.className = "done";
  title.addEventListener("input", () => { src.title = title.value; change(false); });
  tempo.addEventListener("change", () => { src.tempo = Math.max(20, Math.min(300, Math.round(Number(tempo.value) || 90))); tempo.value = src.tempo; change(); });
  time.addEventListener("change", () => { snap(); src.time = time.value; change(); });
  keySel.addEventListener("change", () => { snap(); const [f, m] = keySel.value.split(":"); src.fifths = Number(f); src.mode = m; change(); });
  const facts = el("span", { className: "facts" }, [el("label", { className: "tempo", textContent: "♩ =" }, [tempo]), time, keySel]);
  const factsBtn = btn("♩", "Tempo, time and key", () => { const on = root.toggleAttribute("data-facts"); factsBtn.setAttribute("aria-expanded", String(on)); });
  factsBtn.className = "factsbtn";
  factsBtn.setAttribute("aria-expanded", "false");
  root.append(el("div", { className: "row" }, [title, factsBtn, facts, done]));

  // --- the parts --------------------------------------------------------------------------------
  const tabs = el("div", { className: "tabs" });
  tabs.setAttribute("role", "tablist");
  const tabBtn = new Map();
  for (const [p, label] of PARTS) {
    const b = btn(label, label === "R.H." ? "Right hand" : label === "L.H." ? "Left hand" : label, () => setPart(p));
    b.setAttribute("role", "tab");
    tabBtn.set(p, b);
    tabs.append(b);
  }
  const ta = el("textarea", { spellcheck: false, autocapitalize: "off", autocomplete: "off" });
  ta.setAttribute("autocorrect", "off");
  const err = el("div", { className: "err" });
  ta.addEventListener("input", () => { src[E.part] = ta.value; keepSel(); change(); });
  for (const ev of ["select", "keyup", "click", "focus"]) ta.addEventListener(ev, keepSel);
  ta.addEventListener("blur", keepSel);

  // --- the tools --------------------------------------------------------------------------------
  const lenBtn = new Map();
  const lens = el("span", { className: "row lens" });
  for (const [k, glyph, name] of LENS) { const b = btn(glyph, name, () => setLen(k)); lenBtn.set(k, b); lens.append(b); }
  const dotB = btn("•", "Dotted", () => setLen(E.len, E.dots ? 0 : 1));
  lens.append(dotB);
  const tools = el("div", { className: "row tools" }, [
    tabs, el("span", { className: "gap" }), lens,
    btn("𝄽", "Rest", () => rest()), btn("⁀", "Tie to the next", () => tie()), btn("|", "Bar line", () => insert("|")),
    btn("‹", "Previous note", () => step(-1)), btn("›", "Next note", () => step(1)), btn("⌫", "Delete", () => del()), btn("↶", "Undo", () => undo()),
  ]);
  const help = el("details", { className: "help" });
  help.innerHTML = `<summary>How to write</summary><p><code>C D E</code> notes (octave nearest the one before; <code>C4</code> = middle C) · <code>#</code> <code>b</code> <code>n</code> · lengths after a note: <code>w h q e s</code>, a dot <code>.</code> — a length holds for the notes after it · <code>r</code> rest · <code>[C E G]h</code> chord · <code>~</code> tie · <code>|</code> bar line.<br>Words: <code>Twin-kle twin-kle lit-tle star</code>, <code>_</code> holds a note.</p>`;
  root.append(tools, ta, err, help);
  before.before(root);

  // --- state ------------------------------------------------------------------------------------
  const opts = (p) => ({ octave: START_OCTAVE[p] ?? 4, fifths: src.fifths });
  const isNotes = () => E.part !== "lyrics";
  function setPart(p) {
    keepSel();
    E.part = p;
    for (const [k, b] of tabBtn) b.setAttribute("aria-selected", String(k === p));
    ta.value = src[p] || "";
    ta.placeholder = p === "lyrics" ? "A-ma-zing grace, how sweet the sound" : p === "voice" ? "G4q C5h E8 C | E h D q | C h A4 q | G h" : p === "rh" ? "[C4 E G]h [C E G]h | …" : "C3w | F2h G | …";
    const s = E.sel[p];
    if (s) try { ta.setSelectionRange(s[0], s[1]); } catch {}
    lens.style.visibility = isNotes() ? "" : "hidden";
    E.last = null;
    showLen();
    paintSel();
  }
  function keepSel() { E.sel[E.part] = [ta.selectionStart, ta.selectionEnd]; showLen(); paintSel(); }
  const selOf = () => E.sel[E.part] || [ta.value.length, ta.value.length];
  function setSel(a, b) { E.sel[E.part] = [a, b]; try { ta.setSelectionRange(a, b); } catch {} showLen(); paintSel(); }
  // the token selected (the selection is exactly one), else null
  function selected() {
    const [a, b] = selOf();
    return tokenize(ta.value).find((t) => t.from === a && t.to === b) || null;
  }
  function snap() { E.undo.push(JSON.stringify(src)); if (E.undo.length > 100) E.undo.shift(); }
  function undo() {
    const s = E.undo.pop();
    if (!s) return;
    Object.assign(src, JSON.parse(s));
    title.value = src.title; tempo.value = src.tempo; time.value = src.time; keySel.value = `${src.fifths}:${src.mode}`;
    ta.value = src[E.part] || "";
    E.last = null;
    change();
  }
  let quietChange = 0;
  function change(draw = true) { if (!quietChange) onChange?.({ ...src }, draw); }

  // Write `text` over [a, b) of the part, spaces kept between tokens, the notes after it kept as they
  // were: the first one that took its octave or its length from what came before is given its own.
  function write(a, b, text, { select = false } = {}) {
    if (!isNotes()) return null;
    snap();
    const p = E.part, old = src[p] || "";
    const o = parsePart(old, opts(p)).events.find((e) => e.kind !== "bar" && e.from >= b) || null;
    let pre = old.slice(0, a), post = old.slice(b);
    if (text && pre && !/\s$/.test(pre)) pre += " ";
    if (text && post && !/^\s/.test(post)) post = " " + post;
    if (!text) { pre = pre.replace(/\s+$/, ""); post = post.replace(/^\s+/, ""); if (pre && post) pre += " "; }
    let out = pre + text + post;
    const from = pre.length, to = from + text.length;
    if (o) {
      const tail = old.slice(o.from);
      const n = parsePart(out, opts(p)).events.find((e) => e.kind !== "bar" && e.from >= to && out.slice(e.from) === tail);
      const sp = n && splitToken(out.slice(n.from, n.to));
      if (sp) {
        let { head, tail: t } = sp;
        if (n.kind === "note" && n.notes.length === 1 && n.notes[0].midi !== o.notes[0].midi && !/\d$/.test(head)) head += String(o.notes[0].octave);
        if (n.dur !== o.dur && !/^[whqest]/.test(t)) t = (durLetter(o.dur) || "q") + t;
        out = out.slice(0, n.from) + head + t + out.slice(n.to);
      }
    }
    src[p] = out;
    ta.value = out;
    const c = to + (out[to] === " " ? 1 : 0);
    if (select) setSel(from, to); else setSel(c, c);
    change();
    return [from, to];
  }

  function noteText(midis, a) {
    const p = E.part, st = stateAfter((src[p] || "").slice(0, a), opts(p));
    let ref = refOf(st.last, START_OCTAVE[p] ?? 4);
    const names = midis.map((m) => { const r = pitchText(m, ref, src.fifths); ref = r.ref; return r.text; });
    return { head: names.length > 1 ? `[${names.join(" ")}]` : names[0], st };
  }
  const want = () => Math.round(DURS[E.len] * (E.dots ? 1.5 : 1));
  const lenText = (st) => (st.dur === want() ? "" : durLetter(want()) || E.len);

  // --- actions ----------------------------------------------------------------------------------
  function key(midi, held = 0) {
    if (!isNotes()) setPart("voice");
    const now = performance.now();
    const L = E.last;
    if (held > 0 && L && L.part === E.part && now - L.t < 3000 && !L.midis.includes(midi)) {
      const midis = [...L.midis, midi].sort((a, b) => a - b);
      const { head } = noteText(midis, L.from);
      const r = write(L.from, L.to, head + L.tail, { select: L.select });
      if (r) E.last = { ...L, from: r[0], to: r[1], midis, t: now };
      return;
    }
    const tok = selected();
    if (tok) {
      const sp = splitToken(tok.text);
      if (sp) {
        const { head } = noteText([midi], tok.from);
        const r = write(tok.from, tok.to, head + sp.tail, { select: true });
        if (r) E.last = { part: E.part, from: r[0], to: r[1], midis: [midi], tail: sp.tail, t: now, select: true };
        return;
      }
    }
    const [a, b] = selOf();
    const { head, st } = noteText([midi], a);
    const tail = lenText(st);
    const r = write(a, b, head + tail);
    if (r) E.last = { part: E.part, from: r[0], to: r[1], midis: [midi], tail, t: now, select: false };
  }
  function rest() {
    const tok = selected();
    if (tok) { const sp = splitToken(tok.text); if (sp) { write(tok.from, tok.to, "r" + sp.tail, { select: true }); return; } }
    const [a, b] = selOf();
    write(a, b, "r" + lenText(stateAfter((src[E.part] || "").slice(0, a), opts(E.part))));
  }
  function insert(text) { const [a, b] = selOf(); write(a, b, text); }
  // the token selected, else the one ending at / before the cursor
  function near() {
    const tok = selected();
    if (tok) return tok;
    const [a] = selOf();
    return tokenize(ta.value).filter((t) => t.to <= a).at(-1) || null;
  }
  function tie() {
    const tok = near();
    if (!tok || tok.text === "|") return;
    const t = tok.text.endsWith("~") ? tok.text.slice(0, -1) : tok.text + "~";
    write(tok.from, tok.to, t, { select: !!selected() });
  }
  function setLen(k, dots = 0) {
    E.len = k; E.dots = dots;
    const tok = selected();
    if (tok) {
      const sp = splitToken(tok.text);
      if (sp && sp.head !== "|") {
            const tail = (durLetter(want()) || k) + (sp.tail.endsWith("~") ? "~" : "");
        write(tok.from, tok.to, sp.head + tail, { select: true });
      }
    }
    showLen();
  }
  function del() {
    const tok = near();
    if (!tok) return;
    write(tok.from, tok.to, "");
    // the token before selected: ⌫ again goes on back
    const prev = tokenize(ta.value).filter((t) => t.to <= tok.from).at(-1);
    if (prev && selected() === null && E.sel[E.part]) setSel(prev.from, prev.to);
  }
  function step(d) {
    const toks = tokenize(ta.value).filter((t) => t.text !== "|");
    if (!toks.length) return;
    const [a, b] = selOf();
    let i = d > 0 ? toks.findIndex((t) => t.from >= b) : toks.findLastIndex((t) => t.to <= a);
    if (i < 0) i = d > 0 ? toks.length - 1 : 0;
    setSel(toks[i].from, toks[i].to);
  }
  function showLen() {
    if (!isNotes()) return;
    const tok = selected();
    let d = null;
    if (tok) {
      const evs = parsePart(ta.value, opts(E.part)).events;
      d = evs.find((e) => e.from === tok.from)?.dur ?? null;
    }
    if (d) {
      const l = durLetter(d) || "";
      E.len = l[0] || E.len; E.dots = l.length - 1 > 0 ? 1 : 0;
    }
    for (const [k, b] of lenBtn) b.setAttribute("aria-pressed", String(k === E.len));
    dotB.setAttribute("aria-pressed", String(!!E.dots));
  }

  // --- the music ----------------------------------------------------------------------------------
  function selIds() {
    if (!E.built || !isNotes()) return [];
    const tok = near();
    if (!tok) return [];
    const evs = parsePart(src[E.part] || "", opts(E.part)).events;
    const i = evs.findIndex((e) => e.from === tok.from);
    if (i < 0) return [];
    const out = [];
    for (const [id, v] of E.built.ids) if (v.part === E.part && v.ev === i) out.push(id);
    return out;
  }
  let painted = [];
  function paintSel(rootEl = document.getElementById("stage")) {
    for (const n of painted) n.classList.remove("se-sel");
    painted = [];
    if (!rootEl) return;
    for (const id of selIds()) {
      const n = rootEl.querySelector(`[id="${CSS_ESC(id)}"]`);
      if (n) { n.classList.add("se-sel"); painted.push(n); }
    }
  }
  const CSS_ESC = (s) => String(s).replace(/"/g, '\\"');
  function pick(ids) {
    if (!E.built) return;
    for (const id of ids) {
      const v = E.built.ids.get(id);
      if (!v) continue;
      if (v.part !== E.part) setPart(v.part);
      const ev = parsePart(src[v.part] || "", opts(v.part)).events[v.ev];
      if (ev) { setSel(ev.from, ev.to); E.last = null; }
      return;
    }
  }
  function built(r) {
    E.built = r;
    const errs = (r.errors || []).filter((e) => e.part === E.part).map((e) => e.text);
    err.textContent = errs.length ? `Not read: ${errs.slice(0, 6).join("  ")}` : "";
    paintSel();
  }

  setPart(E.part);
  return {
    el: root,
    built, pick, key,
    decorate: (rootEl) => paintSel(rootEl),
    src: () => ({ ...src }),
    destroy() { for (const n of painted) n.classList.remove("se-sel"); root.remove(); },
  };
}
