// Draw (v227): notes drawn on the music in the editor (inkread.js reads them). iPad, a new song:
// Draw on, a mouse draws (no Pencil seen yet) — a filled head + stem (quarter), a hollow head + stem
// (half), an eighth with a flag, a dotted quarter, a chord in the right hand; a scribble far from any
// note isn't kept; a Pencil (pen events) draws and a finger then doesn't while Draw is on and a
// Pencil has been seen; Draw off: a press picks again.
const { chromium, devices } = require('playwright');
const SH = require('./lib/shell.cjs');
const { ok, done } = require('./lib/check.cjs');

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPad Pro 11'], hasTouch: true, deviceScaleFactor: 1 });
  await SH.seedShell(ctx);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(SH.SCORE_URL.replace('?open=score', ''));
  await page.waitForTimeout(1200);
  await page.click('#songs-btn'); await page.waitForTimeout(500);
  await page.click('#add-btn'); await page.waitForTimeout(250);
  await page.click('#add-new');
  await page.waitForFunction(() => window.resonatePlay?.edit?.() === true, null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  const src = () => page.evaluate(() => window.resonatePlay.editor().src());
  // a staff's lines: [top … bottom] y, and the bar's x span, for part index si of measure mi
  const staff = (mi, si) => page.evaluate(([mi, si]) => {
    const me = document.querySelectorAll('#stage g.measure')[mi];
    const st = me.querySelectorAll(':scope > g.staff')[si];
    const ls = [...st.children].filter((c) => c.tagName === 'path').map((c) => c.getBoundingClientRect()).filter((r) => r.width > 20);
    const ys = ls.map((r) => r.top + r.height / 2).sort((a, b) => a - b);
    return { ys, x0: Math.min(...ls.map((r) => r.left)), x1: Math.max(...ls.map((r) => r.right)), sp: (ys[4] - ys[0]) / 4 };
  }, [mi, si]);
  const stroke = async (pts) => { await page.mouse.move(pts[0].x, pts[0].y); await page.mouse.down(); for (const p of pts.slice(1)) await page.mouse.move(p.x, p.y); await page.mouse.up(); };
  const loop = (cx, cy, sp, fill) => { const out = []; const rings = fill ? 5 : 1; for (let k = 0; k < rings; k++) for (let i = 0; i <= 14; i++) { const a = (i / 14) * 2 * Math.PI, s = 1 - k * 0.18; out.push({ x: cx + 0.65 * sp * s * Math.cos(a), y: cy + 0.45 * sp * s * Math.sin(a) }); } return out; };
  const line = (x0, y0, x1, y1) => Array.from({ length: 12 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / 11, y: y0 + ((y1 - y0) * i) / 11 }));
  const flag = (x, y, sp) => Array.from({ length: 10 }, (_, i) => { const t = i / 9; return { x: x + t * 0.9 * sp, y: y + t * 1.8 * sp }; });
  const read = () => page.evaluate(() => window.resonatePlay.editor().ink().last);
  const wait = () => page.waitForTimeout(1500);

  await page.click('.se button[aria-label="Draw notes with the Pencil"]');
  ok(await page.evaluate(() => window.resonatePlay.editor().draw()), 'Draw turns on');
  let S = await staff(0, 0); // the voice, bar 1
  const sp = S.sp, w = S.x1 - S.x0;
  // a quarter on the 4th line (G4 in the treble) at the bar's start
  let x = S.x0 + w * 0.12, y = S.ys[3];
  await stroke(loop(x, y, sp, true)); await stroke(line(x + 0.65 * sp, y, x + 0.65 * sp, y - 3.4 * sp)); await wait();
  let r = await read(), s = await src();
  ok(r && r.d === 24 && r.part === 'voice', `a filled head + stem → a quarter in the voice (${JSON.stringify(r)})`);
  ok(/^G4?q?\s/.test(s.voice) || s.voice.startsWith('G'), `written: ${s.voice.slice(0, 20)}`);
  // a half on the middle line (B4), bar 2
  S = await staff(1, 0); x = S.x0 + (S.x1 - S.x0) * 0.12; y = S.ys[2];
  await stroke(loop(x, y, sp, false)); await stroke(line(x - 0.65 * sp, y, x - 0.65 * sp, y + 3.4 * sp)); await wait();
  r = await read(); s = await src();
  ok(r && r.d === 48 && r.notes[0] === 'B4', `a hollow head + stem → a half, B4 (${JSON.stringify(r)})`);
  // an eighth in one stroke on bar 3's top space (E5)
  S = await staff(2, 0); x = S.x0 + (S.x1 - S.x0) * 0.12; y = (S.ys[0] + S.ys[1]) / 2;
  const sx = x + 0.65 * sp;
  await stroke([...loop(x, y, sp, true), ...line(sx, y, sx, y - 3.4 * sp), ...flag(sx, y - 3.4 * sp, sp)]); await wait();
  r = await read();
  ok(r && r.d === 12 && r.notes[0] === 'E5', `an eighth in one stroke, E5 (${JSON.stringify(r)})`);
  // a dotted quarter, bar 4, then the dot
  S = await staff(3, 0); x = S.x0 + (S.x1 - S.x0) * 0.12; y = S.ys[3];
  await stroke(loop(x, y, sp, true)); await stroke(line(x + 0.65 * sp, y, x + 0.65 * sp, y - 3.4 * sp)); await stroke([{ x: x + 1.6 * sp, y }, { x: x + 1.6 * sp + 1, y: y + 1 }]); await wait();
  r = await read();
  ok(r && r.d === 36, `a dotted quarter (${JSON.stringify(r)})`);
  // a chord in the right hand, bar 1: two heads a third apart on one stem
  S = await staff(0, 1); x = S.x0 + (S.x1 - S.x0) * 0.5; y = S.ys[3];
  await stroke(loop(x, y, sp, true)); await stroke(loop(x, y - sp, sp, true)); await stroke(line(x + 0.65 * sp, y, x + 0.65 * sp, y - 4 * sp));
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-ink.png' });
  await wait();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-placed.png' });
  r = await read(); s = await src();
  ok(r && r.part === 'rh' && r.heads === 2 && /\[/.test(s.rh), `a chord in the right hand (${JSON.stringify(r)} · ${s.rh.slice(0, 24)})`);
  // magnified (v228): a note drawn lands where it's drawn
  S = await staff(2, 1);
  await page.mouse.move((S.x0 + S.x1) / 2, S.ys[2]);
  await page.keyboard.down('Control'); await page.mouse.wheel(0, -110); await page.keyboard.up('Control'); await page.waitForTimeout(300);
  S = await staff(2, 1);
  const zsp = S.sp; x = S.x0 + (S.x1 - S.x0) * 0.5; y = S.ys[1];
  ok(zsp > sp * 2, `magnified: the staff space ${zsp.toFixed(1)} px (was ${sp.toFixed(1)})`);
  await stroke(loop(x, y, zsp, false)); await stroke(line(x + 0.65 * zsp, y, x + 0.65 * zsp, y - 3.4 * zsp)); await wait();
  r = await read();
  ok(r && r.part === 'rh' && r.d === 48 && r.notes[0] === 'D5', `magnified: a half drawn on D5 in the right hand (${JSON.stringify(r)})`);
  await page.click('#zoombtn'); await page.waitForTimeout(150); await page.click('#zoomlbl'); await page.click('#zoombtn'); await page.waitForTimeout(800);
  // far from the staves: not kept
  const before = JSON.stringify(await src());
  const far = await page.evaluate(() => { const r = document.getElementById('stage').getBoundingClientRect(); return { x: r.left + r.width * 0.5, y: r.bottom - 12 }; });
  await stroke(loop(far.x, far.y, sp, true)); await wait();
  ok((await read()) === null && JSON.stringify(await src()) === before, 'drawn off the music: nothing kept');
  // a Pencil: pen events draw; a finger then doesn't draw (it picks, as without Draw)
  S = await staff(1, 1); x = S.x0 + (S.x1 - S.x0) * 0.5; y = S.ys[2];
  await page.evaluate(([pts]) => {
    const st = document.getElementById('stage');
    const fire = (type, p) => st.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'pen', pointerId: 7, clientX: p.x, clientY: p.y, isPrimary: true }));
    for (const s of pts) { fire('pointerdown', s[0]); for (const p of s.slice(1)) fire('pointermove', p); fire('pointerup', s[s.length - 1]); }
  }, [[loop(x, y, sp, true), line(x + 0.65 * sp, y, x + 0.65 * sp, y - 3.4 * sp)]]);
  await wait();
  r = await read();
  const ink = await page.evaluate(() => window.resonatePlay.editor().ink());
  ok(r && r.d === 24 && r.part === 'rh' && ink.penSeen, `a Pencil draws (${JSON.stringify(r)})`);
  const n0 = await page.evaluate(() => document.querySelectorAll('.se-ink path').length);
  await stroke(loop(x + 3 * sp, y, sp, true)); await page.waitForTimeout(100);
  ok((await page.evaluate(() => document.querySelectorAll('.se-ink path').length)) === n0, 'with a Pencil seen, the mouse no longer draws');
  await page.click('.se button[aria-label="Draw notes with the Pencil"]');
  ok(!(await page.evaluate(() => window.resonatePlay.editor().draw())), 'Draw off');
  ok(!errs.length, `no page errors ${errs.join(' | ')}`);
  await b.close();
  done();
})();
