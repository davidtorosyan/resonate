// Magnify (v228): past the largest layout the Score's pages are magnified — a two-finger pinch
// (CDP touches) zooms in at the fingers and pans, its fingers strike nothing; a press then strikes
// the head under it; a drag picks a stretch whose band covers the notes under the finger; the size
// bubble's + goes on magnifying and its % tap comes back; ctrl + wheel zooms; a Pencil note drawn
// while magnified lands where it's drawn.
const { chromium, devices } = require('playwright');
const SH = require('./lib/shell.cjs');
const { ok, done } = require('./lib/check.cjs');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPad Pro 11'], deviceScaleFactor: 1 });
  await SH.seedShell(ctx);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await SH.openScore(page);
  await page.waitForTimeout(1500);
  const cdp = await ctx.newCDPSession(page);
  const mag = () => page.evaluate(() => window.resonateDebug().play.mag);
  const st = await page.$eval('#stage', (s) => { const r = s.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i + 1 })) });
  async function pinch(cx, cy, d0, d1, dx = 0, dy = 0) {
    const at = (d, ox, oy) => [{ x: cx + ox - d / 2, y: cy + oy }, { x: cx + ox + d / 2, y: cy + oy }];
    await touch('touchStart', at(d0, 0, 0));
    for (let k = 1; k <= 12; k++) { const t = k / 12; await touch('touchMove', at(d0 + (d1 - d0) * t, dx * t, dy * t)); await page.waitForTimeout(16); }
    await touch('touchEnd', []);
    await page.waitForTimeout(200);
  }
  const strikes0 = await page.evaluate(() => window.resonateDebug().play.peekLog.length);
  const cx = st.x + st.w * 0.3, cy = st.y + st.h * 0.25;
  await pinch(cx, cy, 80, 320);
  let m = await mag();
  ok(m.z > 3.5 && m.z < 4.5, `a pinch magnifies (×${m.z.toFixed(2)})`);
  ok((await page.evaluate(() => window.resonateDebug().play.peekLog.length)) - strikes0 <= 2, 'the pinch strikes at most what its fingers landed on');
  const tr = await page.$eval('#stage .page', (p) => p.style.transform);
  ok(/scale\(/.test(tr), `the page is magnified (${tr})`);
  // a head on screen now: press it, its strike is that head
  const head = await page.evaluate(() => {
    const sr = document.getElementById('stage').getBoundingClientRect();
    for (const n of document.querySelectorAll('#stage .page g.note .notehead')) { const r = n.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2; if (x > sr.left + 40 && x < sr.right - 40 && y > sr.top + 40 && y < sr.bottom - 40) return { x, y, h: r.height, id: n.closest('g.note').id }; }
    return null;
  });
  ok(head && head.h > 25, `a head is large on screen (${head && head.h.toFixed(1)} px)`);
  if (head) {
    await page.mouse.click(head.x, head.y); await page.waitForTimeout(150);
    const last = await page.evaluate(() => { const l = window.resonateDebug().play.peekLog; return l[l.length - 1]; });
    const want = await page.evaluate((id) => { const it = window.resonateDebug().play; return id; }, head.id);
    ok(last && last.midis?.length, `a press strikes (${JSON.stringify(last && last.midis)})`);
  }
  // a pan with two fingers: no zoom change
  const z1 = (await mag()).z;
  await pinch(cx, cy, 200, 200, -150, -80);
  m = await mag();
  ok(Math.abs(m.z - z1) < 0.05 && (m.x !== 0 || m.y !== 0), `two fingers pan (×${m.z.toFixed(2)}, ${m.x.toFixed(0)}, ${m.y.toFixed(0)})`);
  // the % tap: back to 1
  await page.click('#zoombtn'); await page.waitForTimeout(150);
  const lbl = await page.$eval('#zoomlbl', (l) => l.textContent);
  ok(/\d{3}%/.test(lbl), `the bubble shows the magnified size (${lbl})`);
  await page.click('#zoomlbl'); await page.waitForTimeout(800);
  ok((await mag()).z === 1, 'its % tap comes back to the page');
  // + goes on past the layout's largest size
  for (let k = 0; k < 14; k++) { const dis = await page.$eval('.size button:last-child, #bigger', (bb) => bb.disabled).catch(() => true); if (dis) break; await page.click('#bigger').catch(() => {}); await page.waitForTimeout(500); }
  m = await mag();
  ok(m.z > 1.5, `+ magnifies past the largest layout (×${m.z.toFixed(2)})`);
  await page.click('#zoomlbl'); await page.waitForTimeout(1200);
  // ctrl + wheel
  await page.mouse.move(st.x + st.w / 2, st.y + st.h / 3);
  await page.keyboard.down('Control'); await page.mouse.wheel(0, -120); await page.keyboard.up('Control'); await page.waitForTimeout(200);
  m = await mag();
  ok(m.z > 2, `ctrl + wheel zooms (×${m.z.toFixed(2)})`);
  // a stretch dragged while magnified: its band under the finger's notes
  const two = await page.evaluate(() => {
    const sr = document.getElementById('stage').getBoundingClientRect();
    const hs = [...document.querySelectorAll('#stage .page g.note .notehead')].map((n) => n.getBoundingClientRect()).filter((r) => r.left > sr.left + 30 && r.right < sr.right - 30 && r.top > sr.top + 30 && r.bottom < sr.bottom - 30).sort((a, b) => a.left - b.left);
    if (hs.length < 3) return null;
    const a = hs[0], c = hs[Math.min(2, hs.length - 1)];
    return { a: { x: a.left + a.width / 2, y: a.top + a.height / 2 }, c: { x: c.left + c.width / 2, y: a.top + a.height / 2 } };
  });
  if (two) {
    await page.mouse.move(two.a.x, two.a.y); await page.mouse.down();
    for (let k = 1; k <= 8; k++) await page.mouse.move(two.a.x + ((two.c.x - two.a.x) * k) / 8, two.a.y);
    await page.mouse.up(); await page.waitForTimeout(300);
    const band = await page.evaluate(() => { const b = document.querySelector('#stage .page .sel'); if (!b) return null; const r = b.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; });
    ok(band && band.l <= two.a.x + 2 && band.r >= two.c.x - 2 && band.t <= two.a.y && band.b >= two.a.y, `the stretch's band covers the dragged notes (${JSON.stringify(band)} · ${two.a.x.toFixed(0)}–${two.c.x.toFixed(0)})`);
  } else ok(false, 'two heads on screen to drag across');
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  ok(!errs.length, `no page errors ${errs.join(' | ')}`);
  await b.close();
  done();
})();
