// A note drawn by hand (the editor's Draw mode, v227): the strokes of one note → its head(s), its
// length and a dot. No DOM; tools/inkcases.mjs. Points in screen px, sp = the staff space there.
//
// What's read: a head — a loop (hollow) or a scribble / blob (filled); a stem — a near-vertical line
// at least two staff spaces long, touching a head; flags — strokes leaving the stem's far end (each
// stroke one; a beam drawn there counts as one too); a dot — a small mark right of the head. A head
// and its stem (and flag) may be one stroke. Heads stacked on the stem make a chord.
//   no stem: hollow → whole (96), filled → quarter · a stem: hollow → half, filled → quarter, eighth,
//   sixteenth by its flags · a dot × 1.5.  Lengths in 24ths of a quarter, as composer.js.

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function boxOf(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}
const lenOf = (pts) => { let L = 0; for (let i = 1; i < pts.length; i++) L += dist(pts[i - 1], pts[i]); return L; };
// points at least `step` apart (a pencil sends many, unevenly)
function thin(pts, step) {
  const out = [pts[0]];
  for (const p of pts) if (dist(p, out[out.length - 1]) >= step) out.push(p);
  if (pts.length > 1 && out[out.length - 1] !== pts[pts.length - 1]) out.push(pts[pts.length - 1]);
  return out;
}
// the longest near-vertical straight run in a stroke: i..j, its x spread ≤ 0.6 sp, ≥ 2 sp tall
function stemRun(pts, sp) {
  let best = null;
  for (let i = 0; i < pts.length; i++) {
    let xlo = pts[i].x, xhi = pts[i].x;
    for (let j = i + 1; j < pts.length; j++) {
      xlo = Math.min(xlo, pts[j].x); xhi = Math.max(xhi, pts[j].x);
      if (xhi - xlo > 0.6 * sp) break;
      const h = Math.abs(pts[j].y - pts[i].y);
      if (h < 2 * sp) continue;
      const seg = pts.slice(i, j + 1);
      if (h / (lenOf(seg) || 1) < 0.85) continue; // (straight: no doubling back)
      if (!best || h > best.h) best = { i, j, h };
    }
  }
  return best;
}
// how much of a head's inside is inked: a loop leaves it empty, a scribble fills it
function inside(pts, b, sp) {
  const c = Math.max(0.08 * sp, 1), nx = Math.max(3, Math.ceil(b.w / c) + 1), ny = Math.max(3, Math.ceil(b.h / c) + 1);
  const hit = new Uint8Array(nx * ny), r = 0.1 * sp;
  const mark = (x, y) => {
    for (let gx = Math.floor((x - r - b.x0) / c); gx <= Math.ceil((x + r - b.x0) / c); gx++)
      for (let gy = Math.floor((y - r - b.y0) / c); gy <= Math.ceil((y + r - b.y0) / c); gy++)
        if (gx >= 0 && gy >= 0 && gx < nx && gy < ny && Math.hypot(b.x0 + gx * c - x, b.y0 + gy * c - y) <= r + c / 2) hit[gy * nx + gx] = 1;
  };
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], z = pts[i], n = Math.max(1, Math.ceil(dist(a, z) / (c / 2)));
    for (let k = 0; k <= n; k++) mark(a.x + ((z.x - a.x) * k) / n, a.y + ((z.y - a.y) * k) / n);
  }
  if (pts.length === 1) mark(pts[0].x, pts[0].y);
  // the inner half of the ellipse the head fills
  let n = 0, h = 0;
  const ax = b.w / 2 || 1, ay = b.h / 2 || 1;
  for (let gx = 0; gx < nx; gx++) for (let gy = 0; gy < ny; gy++) {
    const dx = (b.x0 + gx * c - b.cx) / ax, dy = (b.y0 + gy * c - b.cy) / ay;
    if (dx * dx + dy * dy > 0.22) continue;
    n++; h += hit[gy * nx + gx];
  }
  return n ? h / n : 1;
}

// strokes → pieces: { kind: stem | head | dot | mark, pts, b }
function pieces(strokes, sp) {
  const out = [];
  for (const s0 of strokes) {
    if (!s0?.length) continue;
    const s = thin(s0, 0.12 * sp);
    const run = s.length > 2 ? stemRun(s, sp) : null;
    const parts = run ? [s.slice(0, run.i + 1), null, s.slice(run.j)] : [s];
    if (run) out.push({ kind: "stem", pts: s.slice(run.i, run.j + 1), b: boxOf(s.slice(run.i, run.j + 1)) });
    for (const p of parts) {
      if (!p || !p.length) continue;
      const b = boxOf(p), ext = Math.max(b.w, b.h), L = lenOf(p);
      if (run && ext < 0.35 * sp) continue; // (the stem's start or end wobble)
      if (ext < 0.55 * sp && L < 1.8 * sp) out.push({ kind: "dot", pts: p, b });
      else if (ext <= 2.6 * sp && b.w >= 0.4 * sp && b.h >= 0.3 * sp && (L > 1.6 * ext || inside(p, b, sp) > 0.3)) out.push({ kind: "head", pts: p, b });
      else out.push({ kind: "mark", pts: p, b });
    }
  }
  return out;
}

export function readInk(strokes, sp) {
  if (!(sp > 0)) return { fail: "no staff" };
  const P = pieces(strokes, sp);
  let heads = P.filter((p) => p.kind === "head");
  const stems = P.filter((p) => p.kind === "stem");
  const dots = P.filter((p) => p.kind === "dot");
  // the stem: the one with a head (or a blob) at one of its ends
  const gap = (b, p) => Math.hypot(Math.max(b.x0 - p.x, 0, p.x - b.x1), Math.max(b.y0 - p.y, 0, p.y - b.y1));
  let stem = null, foot = null, tip = null;
  for (const s of stems) {
    const top = s.pts.reduce((a, p) => (p.y < a.y ? p : a)), bot = s.pts.reduce((a, p) => (p.y > a.y ? p : a));
    for (const [f, t] of [[bot, top], [top, bot]]) {
      const near = [...heads, ...dots].map((h) => [h, gap(h.b, f)]).filter(([, d]) => d <= 1.0 * sp);
      if (near.length && (!stem || Math.min(...near.map((x) => x[1])) < stem.d)) { stem = { s, d: Math.min(...near.map((x) => x[1])) }; foot = f; tip = t; }
    }
  }
  const used = new Set();
  // a small blob at the stem's foot is a filled head (a quick dab)
  if (stem && !heads.some((h) => gap(h.b, foot) <= 1.0 * sp)) {
    const d = dots.find((x) => gap(x.b, foot) <= 1.0 * sp);
    if (d) { heads = [{ ...d, kind: "head", dab: true }]; used.add(d); }
  }
  if (!heads.length) return { fail: "no head" };
  // the heads that belong: on the stem (stacked along it), else beside the first one drawn (a chord of whole notes)
  let on;
  if (stem) {
    const sx = stem.s.b.cx, ylo = Math.min(foot.y, tip.y) - sp, yhi = Math.max(foot.y, tip.y) + sp;
    // (on the foot's head's side of the stem: a flag is a blob on the other side, by the tip)
    const f0 = heads.reduce((a, h) => (gap(h.b, foot) < gap(a.b, foot) ? h : a)), side = Math.sign(f0.b.cx - sx);
    on = heads.filter((h) => gap(h.b, { x: sx, y: h.b.cy }) <= 0.9 * sp && h.b.cy >= ylo && h.b.cy <= yhi && Math.abs(h.b.cy - foot.y) < Math.abs(h.b.cy - tip.y) + sp && (h === f0 || Math.sign(h.b.cx - sx) === side || Math.abs(h.b.cx - sx) < 0.2 * sp));
    if (!on.length) on = [heads[0]];
  } else on = heads.filter((h) => Math.abs(h.b.cx - heads[0].b.cx) <= 1.2 * sp);
  // filled or hollow: the heads together decide (a chord's heads are drawn alike)
  const fills = on.map((h) => (h.dab ? 1 : inside(h.pts, h.b, sp)));
  const filled = fills.reduce((a, x) => a + x, 0) / fills.length >= 0.4;
  // flags: strokes (or a stroke's end) leaving the stem's far end
  let flags = 0;
  if (stem) {
    const sx = stem.s.b.cx, dir = tip.y < foot.y ? 1 : -1; // (down the stem, from its tip)
    for (const m of P) {
      if (m.kind !== "mark" && m.kind !== "head") continue;
      if (on.includes(m)) continue;
      const start = m.pts.reduce((a, p) => (Math.abs(p.x - sx) < Math.abs(a.x - sx) ? p : a));
      const along = (start.y - tip.y) * dir;
      if (Math.abs(start.x - sx) <= 0.8 * sp && along >= -0.8 * sp && along <= 2.6 * sp && m.b.x1 - sx >= 0.5 * sp) flags++;
    }
  }
  // a dot: right of the heads, near one of them, not at the stem's tip
  const hb = boxOf(on.flatMap((h) => [{ x: h.b.x0, y: h.b.y0 }, { x: h.b.x1, y: h.b.y1 }]));
  const dot = dots.some((d) => !used.has(d) && d.b.cx > hb.x1 - 0.2 * sp && d.b.cx - hb.x1 <= 2.2 * sp && d.b.cy >= hb.y0 - sp && d.b.cy <= hb.y1 + sp && (!tip || dist({ x: d.b.cx, y: d.b.cy }, tip) > 1.2 * sp));
  let d = !stem ? (filled ? 24 : 96) : !filled ? 48 : flags >= 2 ? 6 : flags === 1 ? 12 : 24;
  if (dot) d = (d * 3) / 2;
  const hs = on.map((h) => ({ x: h.b.cx, y: h.b.cy })).sort((a, b) => b.y - a.y);
  return { heads: hs, d, filled, stem: stem ? (tip.y < foot.y ? "up" : "down") : null, flags, dot };
}
