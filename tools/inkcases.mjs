// readInk (public/inkread.js): synthetic pencil strokes → a note's length. node tools/inkcases.mjs
import { readInk } from "../public/inkread.js";
const sp = 12;
let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log(`${c ? "PASS" : "FAIL"} ${m}`); };
// a loop round (cx, cy): rx × ry, a little open
const loop = (cx, cy, rx = 0.7 * sp, ry = 0.5 * sp, turns = 1.05) => Array.from({ length: 40 }, (_, i) => { const a = (i / 39) * turns * 2 * Math.PI; return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) }; });
// a scribble filling it
const blob = (cx, cy) => { const p = []; for (let k = 0; k < 6; k++) for (let i = 0; i < 12; i++) { const a = (i / 11) * 2 * Math.PI; const s = 1 - k * 0.16; p.push({ x: cx + 0.65 * sp * s * Math.cos(a), y: cy + 0.45 * sp * s * Math.sin(a) }); } return p; };
const line = (x0, y0, x1, y1, n = 20) => Array.from({ length: n }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / (n - 1), y: y0 + ((y1 - y0) * i) / (n - 1) }));
const flag = (x, y, dir = 1) => Array.from({ length: 16 }, (_, i) => { const t = i / 15; return { x: x + t * 0.9 * sp, y: y + dir * (t * 2 * sp - t * t * 0.6 * sp) }; });
const dotAt = (x, y) => [{ x, y }, { x: x + 1, y: y + 1 }, { x: x + 2, y }];
const R = (strokes) => readInk(strokes, sp);
const c = { x: 100, y: 100 };
const sx = c.x + 0.65 * sp; // stem on the head's right
let r;
r = R([loop(c.x, c.y)]); ok(r.d === 96 && !r.stem, `hollow alone → whole (${r.d})`);
r = R([blob(c.x, c.y)]); ok(r.d === 24, `filled alone → quarter (${r.d})`);
r = R([loop(c.x, c.y), line(sx, c.y, sx, c.y - 3.5 * sp)]); ok(r.d === 48 && r.stem === "up", `hollow + stem → half (${r.d} ${r.stem})`);
r = R([blob(c.x, c.y), line(sx, c.y, sx, c.y - 3.5 * sp)]); ok(r.d === 24, `filled + stem → quarter (${r.d})`);
r = R([blob(c.x, c.y), line(sx, c.y, sx, c.y - 3.5 * sp), flag(sx, c.y - 3.5 * sp)]); ok(r.d === 12, `+ a flag → eighth (${r.d})`);
r = R([blob(c.x, c.y), line(sx, c.y, sx, c.y - 3.5 * sp), flag(sx, c.y - 3.5 * sp), flag(sx, c.y - 2.6 * sp)]); ok(r.d === 6, `+ two flags → sixteenth (${r.d})`);
r = R([blob(c.x, c.y), line(sx, c.y, sx, c.y - 3.5 * sp), dotAt(c.x + 1.6 * sp, c.y)]); ok(r.d === 36, `dotted quarter (${r.d})`);
r = R([loop(c.x, c.y), line(sx, c.y, sx, c.y - 3.5 * sp), dotAt(c.x + 1.6 * sp, c.y)]); ok(r.d === 72, `dotted half (${r.d})`);
const lx = c.x - 0.65 * sp;
r = R([blob(c.x, c.y), line(lx, c.y, lx, c.y + 3.5 * sp)]); ok(r.d === 24 && r.stem === "down", `stem down (${r.d} ${r.stem})`);
r = R([blob(c.x, c.y), line(lx, c.y, lx, c.y + 3.5 * sp), flag(lx, c.y + 3.5 * sp, -1)]); ok(r.d === 12, `stem down + flag → eighth (${r.d})`);
// one stroke: head then up the stem
r = R([[...loop(c.x, c.y), ...line(sx, c.y, sx, c.y - 3.5 * sp)]]); ok(r.d === 48, `half in one stroke (${r.d})`);
r = R([[...blob(c.x, c.y), ...line(sx, c.y, sx, c.y - 3.5 * sp), ...flag(sx, c.y - 3.5 * sp).slice(1)]]); ok(r.d === 12, `eighth in one stroke (${r.d})`);
// a dab at the stem's foot
r = R([dotAt(c.x, c.y), line(c.x + 2, c.y, c.x + 2, c.y - 3.5 * sp)]); ok(r.d === 24, `dab + stem → quarter (${r.d})`);
// a chord: two heads a third apart on one stem
r = R([blob(c.x, c.y), blob(c.x, c.y - sp), line(sx, c.y, sx, c.y - 4 * sp)]); ok(r.heads?.length === 2 && r.d === 24, `chord of two (${r.heads?.length} heads, ${r.d})`);
r = R([loop(c.x, c.y), loop(c.x, c.y - sp)]); ok(r.heads?.length === 2 && r.d === 96, `whole-note chord (${r.heads?.length}, ${r.d})`);
r = R([line(c.x, c.y, c.x, c.y - 3 * sp)]); ok(!!r.fail, `a stem alone → nothing (${r.fail})`);
r = R([blob(c.x, c.y)]); ok(Math.abs(r.heads[0].y - c.y) < 2 && Math.abs(r.heads[0].x - c.x) < 2, "head centre");
// a wobbly hand: jitter
const jit = (pts, a = 0.08 * sp) => pts.map((p, i) => ({ x: p.x + a * Math.sin(i * 2.7), y: p.y + a * Math.cos(i * 1.9) }));
r = R([jit(loop(c.x, c.y)), jit(line(sx, c.y, sx + 1, c.y - 3.2 * sp))]); ok(r.d === 48, `wobbly half (${r.d})`);
r = R([jit(blob(c.x, c.y)), jit(line(sx, c.y, sx - 1, c.y - 3.2 * sp)), jit(flag(sx, c.y - 3.2 * sp))]); ok(r.d === 12, `wobbly eighth (${r.d})`);
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
