// Compose (v146; v147: select → change): the Score's edit mode in the shell — Songs → + Add → New
// opens a song of empty bars (rests) in edit mode, the editor between the music and the keyboard,
// the text hidden; the Full score shows the voice and both hands; a rest tapped is selected, a Piano
// key gives it a pitch and moves on; the length chip shortens (rests fill the bar) and lengthens;
// a word typed on a note; a drag up moves the note a step; the selected one tapped again, or the
// paper, lets it go; saved (Written here, its text read back); Sing reads it; Done / ✎.
// composer.js itself: composecases.mjs.
const { chromium, devices } = require('playwright');
const SH = require('./lib/shell.cjs');
const { ok, done, fail } = require('./lib/check.cjs');

const at = (page, id) => page.evaluate((id) => {
  const g = document.querySelector(`#stage [id="${id}"]`);
  if (!g) return null;
  const n = g.querySelector('.notehead') || g;
  const r = n.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}, id);
const ed = (page) => page.evaluate(() => { const e = window.resonatePlay.editor(); return e && { sel: e.selected(), src: e.src() }; });
const settle = (page) => page.waitForTimeout(1400);

// the voice's first bar as drawn: note names (pname + oct) and r for rests
const drawn = (page) => page.evaluate(() => { const st = document.querySelector('#stage g.measure g.staff'); return [...st.querySelectorAll('g.note, g.rest, g.mRest')].map((n) => n.classList.contains('note') ? (n.getAttribute('data-pname') || '?') + (n.getAttribute('data-oct') || '') : 'r'); });
async function run(dev, phone) {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices[dev], deviceScaleFactor: 1 });
  await SH.seedShell(ctx);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(SH.SCORE_URL.replace('?open=score', ''));
  await page.waitForTimeout(1200);
  await page.click('#songs-btn'); await page.waitForTimeout(500);
  await page.click('#add-btn'); await page.waitForTimeout(250);
  await page.click('#add-new');
  const on = await page.waitForFunction(() => window.resonatePlay?.edit?.() === true, null, { timeout: 60000 }).then(() => true, () => false);
  ok(on, `${dev}: New opens the Score in edit mode`);
  if (!on) { await b.close(); return; }
  await page.waitForTimeout(2500);
  const lay = await page.evaluate(() => ({ after: document.getElementById('stage').nextElementSibling?.classList.contains('se'), text: !document.querySelector('.se textarea')?.offsetParent, view: window.resonateDebug?.().play?.view, v: !!document.querySelector('#stage [id="cv0x0x0"]'), l: !!document.querySelector('#stage [id="cl0x0x0"]'), r: !!document.querySelector('#stage [id="cr0x0x0"]') }));
  ok(lay.after && lay.text, `${dev}: the editor under the music, the text hidden`);
  ok(lay.view === 'score' && lay.v && lay.r && lay.l, `${dev}: the Full score: the voice and both hands, bars of rests (${lay.view})`);
  const s0 = await ed(page);
  ok(/^x x x x \| x x x x/.test(s0.src.voice), `${dev}: four bars of the background's rests (${s0.src.voice.slice(0, 20)})`);
  ok(await page.$$eval('#stage .se-fill', (n) => n.length >= 8), `${dev}: the background's rests drawn faint`);

  let p = await at(page, 'cv0x0x0');
  await page.mouse.click(p.x, p.y); await page.waitForTimeout(200);
  let e = await ed(page);
  ok(e.sel?.part === 'voice' && e.sel.i === 0 && (await page.$eval('.se-float button[aria-label="Octave up"]', (c) => c.disabled)), `${dev}: a rest tapped is selected (${JSON.stringify(e.sel)})`);
  for (const m of [67, 72, 76]) { const k = await SH.kbKey(page, m); await page.mouse.click(k.x, k.y); await page.waitForTimeout(150); }
  e = await ed(page);
  ok(e.src.voice.startsWith('G C E x |') && e.sel.i === 3, `${dev}: keys write G4 C5 E5 and move on (${e.src.voice.slice(0, 16)})`);
  await settle(page);
  // a length from the bank (a floating panel: the music keeps its size)
  const stageH = async () => page.$eval('#stage', (s) => s.getBoundingClientRect().height);
  const h0 = await stageH();
  await page.click('.se .bankb'); await page.waitForTimeout(200);
  ok(Math.abs((await stageH()) - h0) < 1 && await page.$eval('.se-float.bank', (b) => !b.hidden && b.getBoundingClientRect().right <= innerWidth && b.getBoundingClientRect().left >= 0), `${dev}: the bank floats over the music, on screen, the music's size kept`);
  const tapLen = async (d) => { const r = await page.$eval(`.se-float.bank .bi[data-d="${d}"]`, (b) => { const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }); await page.mouse.click(r.x, r.y); await page.waitForTimeout(150); };
  p = await at(page, 'cv1x0x0'); await page.mouse.click(p.x, p.y); await page.waitForTimeout(200);
  await tapLen(48);
  e = await ed(page);
  ok(e.src.voice.startsWith('G Ch Eq |'), `${dev}: longer: the next note moves right (${e.src.voice.slice(0, 14)})`);
  await settle(page);
  p = await at(page, 'cv0x0x0'); await page.mouse.click(p.x, p.y); await page.waitForTimeout(200);
  await tapLen(12);
  e = await ed(page);
  ok(e.src.voice.startsWith('Ge Ch Eq xe |'), `${dev}: shorter: the notes after it close up (${e.src.voice.slice(0, 16)})`);
  await page.click('.se .bankb'); await page.waitForTimeout(100);
  // (v172) the octave and the tie: in the Tools menu, not on the bar
  ok(!(await page.$('.se .row button[aria-label="Octave up"]')), `${dev}: no octave or tie on the bar`);
  await page.click('.se button[aria-label="Tools: octave, tie"]'); await page.waitForTimeout(100);
  await page.click('.se-float button[aria-label="Octave up"]'); await page.waitForTimeout(100);
  e = await ed(page);
  ok(/^G5e/.test(e.src.voice), `${dev}: an octave up (${e.src.voice.slice(0, 12)})`);
  await page.click('.se-float button[aria-label="Octave down"]'); await page.waitForTimeout(100);
  await page.click('.se button[aria-label="Tools: octave, tie"]'); await page.waitForTimeout(100);
  e = await ed(page);
  ok(/^Ge Ch/.test(e.src.voice), `${dev}: and down again (${e.src.voice.slice(0, 12)})`);
  await settle(page);
  // the beats under the names
  ok(await page.evaluate(() => { const t = [...document.querySelectorAll('#stage .nd')].map((n) => n.textContent); return t.includes('⅛') && t.includes('½') && !t.includes('2'); }), `${dev}: each note's value (⅛, ½) under its name`);
  // drag and drop: the paddle under the selected note — up a step, then later (in among the notes)
  {
    const sp = await page.evaluate(() => { const st = document.querySelector('#stage g.staff'); const ys = [...st.children].filter((c) => c.tagName === 'path').map((c) => { const r = c.getBoundingClientRect(); return r.top + r.height / 2; }); return (Math.max(...ys) - Math.min(...ys)) / 4; });
    const P = await page.$eval('.se-paddle', (d) => { const r = d.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, shown: !d.hidden }; });
    ok(P.shown, `${dev}: a paddle under the selected note`);
    const n0 = await at(page, 'cv0x0x0'), n2 = await at(page, 'cv2x0x0');
    await page.mouse.move(P.x, P.y); await page.mouse.down();
    for (const [dx, dy] of [[0, 4], [1, 9], [14, 12], [10, sp * 1.5], [0, sp / 2]]) { await page.mouse.move(P.x + dx, P.y - dy); await page.waitForTimeout(16); }
    await page.waitForTimeout(500);
    const mid = { drawn: await drawn(page), lab: await page.evaluate(() => document.querySelector('.se-ov .lab')?.textContent), saved: (await ed(page)).src.voice.slice(0, 6), bin: await page.$eval('.se-bin', (b) => !b.hidden) };
    ok(mid.drawn[0] === 'a4' && mid.lab === 'A4' && !mid.saved.startsWith('A') && mid.bin, `${dev}: while dragging — the music drawn as it would be, nothing kept yet, the bin shown (${JSON.stringify(mid)})`);
    await page.mouse.up(); await page.waitForTimeout(150);
    e = await ed(page);
    ok(e.src.voice.startsWith('Ae Ch'), `${dev}: dropped a step higher (${e.src.voice.slice(0, 12)})`);
    await settle(page);
    // later, onto the third note: put in before it — the second slides left into its place
    const P2 = await page.$eval('.se-paddle', (d) => { const r = d.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await page.evaluate(() => { window.__anims = 0; const a = Element.prototype.animate; Element.prototype.animate = function (...x) { if (this.closest?.('#stage')) window.__anims++; return a.apply(this, x); }; });
    await page.mouse.move(P2.x, P2.y); await page.mouse.down();
    const tx = n2.x - n0.x;
    for (let k = 1; k <= 8; k++) { await page.mouse.move(P2.x + tx * k / 8, P2.y + (k > 5 ? 30 : 0)); await page.waitForTimeout(16); }
    await page.waitForTimeout(500);
    const cut = { drawn: await drawn(page) };
    ok(cut.drawn.slice(0, 3).join() === 'c5,a4,e5', `${dev}: the result drawn before letting go (${JSON.stringify(cut)})`);
    ok(await page.evaluate(() => window.__anims > 0), `${dev}: the notes slide to make room as it's dragged`);
    await page.mouse.up(); await page.waitForTimeout(150);
    e = await ed(page);
    ok(/^C5?h Ae E5?q/.test(e.src.voice), `${dev}: moved in among the notes: the others make room (${e.src.voice.slice(0, 16)})`);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/compose-drag-${phone ? 'phone' : 'ipad'}.png` });
    await page.click('.se button[aria-label="Undo"]'); await page.click('.se button[aria-label="Undo"]');
    await settle(page);
    e = await ed(page);
    ok(e.src.voice.startsWith('Ge Ch Eq'), `${dev}: undone (${e.src.voice.slice(0, 12)})`);
    await page.click('.se button[aria-label="Redo"]'); await settle(page);
    const re = (await ed(page)).src.voice;
    ok(re.startsWith('Ae Ch'), `${dev}: redone (${re.slice(0, 12)})`);
    await page.click('.se button[aria-label="Undo"]'); await settle(page);
    ok(!(await page.$$eval('.se button', (bs) => bs.some((b) => /^\+ (Voice|R\.H\.|L\.H\.)/.test(b.textContent)))), `${dev}: no + Voice / + R.H. / + L.H.`);
    // the bank: a half dropped on the first note — put in before it; a quarter on the background — written over it
    await page.click('.se .bankb');
    const bi = async (d) => page.$eval(`.se-float.bank .bi[data-d="${d}"]`, (b) => { const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    const dragFrom = async (from, to) => { await page.mouse.move(from.x, from.y); await page.mouse.down(); for (let k = 1; k <= 10; k++) { await page.mouse.move(from.x + (to.x - from.x) * k / 10, from.y + (to.y - from.y) * k / 10); await page.waitForTimeout(16); } await page.mouse.up(); await page.waitForTimeout(150); };
    const g0 = await at(page, 'cv0x0x0');
    await dragFrom(await bi(48), { x: g0.x - 2, y: g0.y + 10 });
    e = await ed(page);
    ok(/^Gh Ge Ch Eq/.test(e.src.voice), `${dev}: a half dropped on a note: put in before it, the rest moved right (${e.src.voice.slice(0, 18)})`);
    await page.click('.se button[aria-label="Undo"]');
    await settle(page);
    const r5 = await at(page, 'cv5x0x0');
    await dragFrom(await bi(24), { x: r5.x, y: r5.y + 10 });
    ok(/^[A-G]q? x x x/.test((await ed(page)).src.voice.split('|')[1].trim()) && (await ed(page)).src.voice.startsWith('Ge Ch Eq xe |'), `${dev}: a quarter on the background: written over it, nothing moved (${(await ed(page)).src.voice.split('|')[1]})`);
    // (v167) the note just brought in moves freely: later and higher in one drag, no axis lock
    await settle(page);
    const spS = await page.evaluate(() => { const st = document.querySelector('#stage g.staff'); const ys = [...st.children].filter((c) => c.tagName === 'path').map((c) => { const r = c.getBoundingClientRect(); return r.top + r.height / 2; }); return (Math.max(...ys) - Math.min(...ys)) / 4; });
    {
      const before = (await ed(page)).src.voice.split('|')[1].trim().split(/\s+/)[0];
      const Pd = await page.$eval('.se-paddle', (d) => { const r = d.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, shown: !d.hidden }; });
      await page.mouse.move(Pd.x, Pd.y); await page.mouse.down();
      let hot = 0;
      for (let k = 1; k <= 12; k++) { await page.mouse.move(Pd.x + 72 * k / 12, Pd.y - spS * 1.5 * k / 12); await page.waitForTimeout(40); if (k === 12) { await page.waitForTimeout(300); hot = await page.$$eval('#stage .se-hot', (n) => n.length); } }
      await page.mouse.up(); await page.waitForTimeout(200);
      const after = (await ed(page)).src.voice.split('|')[1].trim().split(/\s+/);
      ok(Pd.shown && hot > 0, `${dev}: the note in hand glows while dragged (${hot})`);
      ok(/^x/.test(after[0]) && after.some((t) => /^[A-G]/.test(t) && t.replace(/[0-9q]/g, '') !== before.replace(/[0-9q]/g, '')), `${dev}: the note brought in moved later and higher in one drag (${before} → ${after.join(' ')})`);
      await page.click('.se button[aria-label="Undo"]'); await settle(page);
    }
    await page.click('.se button[aria-label="Undo"]');
    await settle(page);
    // (v167) a filler's paddle brings a note in from the background, anywhere (no axis lock)
    {
      const f = await at(page, 'cv6x0x0'); await page.mouse.click(f.x, f.y); await page.waitForTimeout(200);
      const Pd = await page.$eval('.se-paddle', (d) => { const r = d.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, shown: !d.hidden }; });
      await page.mouse.move(Pd.x, Pd.y); await page.mouse.down();
      for (let k = 1; k <= 12; k++) { await page.mouse.move(Pd.x + 40 * k / 12, Pd.y - spS * 2 * k / 12); await page.waitForTimeout(30); }
      await page.mouse.up(); await page.waitForTimeout(200);
      const b2 = (await ed(page)).src.voice.split('|')[1].trim();
      ok(Pd.shown && /[A-G]/.test(b2), `${dev}: a filler's paddle brings a note in where it's dropped (${b2})`);
      await page.click('.se button[aria-label="Undo"]'); await settle(page);
    }
    await page.click('.se .bankb');
    await settle(page);
  }
  const bar2 = async () => (await ed(page)).src.voice.split('|')[1].trim();
  const selMenu = async (label) => { if (await page.$eval('.se button[aria-label="Select"]', (b) => b.getAttribute('aria-expanded') !== 'true')) await page.click('.se button[aria-label="Select"]'); await page.waitForTimeout(100); if (label) { await page.click(`.se-float [aria-label="${label}"]`); await page.waitForTimeout(200); } };
  const closeMenus = async () => { for (const l of ['Select', 'Tools: octave, tie']) if (await page.$eval(`.se button[aria-label="${l}"]`, (b) => b.getAttribute('aria-expanded') === 'true')) await page.click(`.se button[aria-label="${l}"]`); await page.waitForTimeout(100); };
  // (v176) a note held begins a stretch, a tap on another ends it: only the notes lit, no band; a length from the bank sets every one
  {
    const v0 = (await ed(page)).src.voice;
    const holdTap = async (from, to) => { const a = await at(page, from); await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.waitForTimeout(650); await page.mouse.up(); await page.waitForTimeout(200);
      const anchor = await page.$$eval('#stage .se-anchor', (n) => n.length); if (to) { const c = await at(page, to); await page.mouse.click(c.x, c.y); await page.waitForTimeout(250); } return anchor; };
    const anchor = await holdTap('cv0x0x0', 'cv2x0x0');
    const s3 = (await ed(page)).sel, bandN = await page.$$eval('.se-band rect', (n) => n.length), lit = await page.$$eval('#stage .se-sel', (n) => n.length), litFill = await page.$$eval('#stage .se-sel.se-fill', (n) => n.length);
    ok(anchor > 0 && s3 && s3.i === 0 && s3.j === 2 && (await ed(page)).src.voice === v0 && bandN === 0 && lit >= 3 && litFill === 0, `${dev}: held, then another tapped: those notes picked and lit, no band, nothing moved (${JSON.stringify(s3)} band ${bandN} lit ${lit} fill ${litFill})`);
    await page.click('.se .bankb'); await page.waitForTimeout(150);
    await page.click('.se-float.bank .bi[data-d="6"]'); await page.waitForTimeout(300);
    const e3 = await ed(page);
    ok(/^[A-G][0-9]?s [A-G][0-9]? [A-G][0-9]? x/.test(e3.src.voice) && e3.sel?.j - e3.sel?.i === 2, `${dev}: a length from the bank sets all three (${e3.src.voice.slice(0, 20)})`);
    await page.click('.se .bankb');
    const bin = await page.$eval('.se-bin', (d) => !d.hidden && d.hasAttribute('data-idle'));
    await page.click('.se-bin'); await page.waitForTimeout(300);
    ok(bin && /^x/.test((await ed(page)).src.voice), `${dev}: the bin waits beside a selection; a tap deletes it (${(await ed(page)).src.voice.slice(0, 12)})`);
    await page.click('.se button[aria-label="Undo"]'); await page.click('.se button[aria-label="Undo"]');
    await settle(page);
    // a stretch begun, then a tap on the background: let go
    await settle(page);
    await holdTap('cv1x0x0', 'cv6x0x0');
    ok(!(await ed(page)).sel, `${dev}: held, then a tap on the background: the selection let go`);
    ok((await ed(page)).src.voice === v0, `${dev}: undone`);
    // a note held, then moved: picked up and moved (no long-press menu since v172)
    { const paper = await page.evaluate(() => { const r = document.getElementById('stage').getBoundingClientRect(); return { x: r.left + 12, y: r.bottom - 12 }; }); await page.mouse.click(paper.x, paper.y); await page.waitForTimeout(150); }
    const h = await at(page, 'cv1x0x0');
    await page.mouse.move(h.x, h.y); await page.mouse.down(); await page.waitForTimeout(650);
    const menuOpen = await page.$eval('.se-menu', (m) => m.hidden);
    const hE = await at(page, 'cv2x0x0'), hd = hE.x - h.x + 30;
    for (let k = 1; k <= 12; k++) { await page.mouse.move(h.x + hd * k / 12, h.y + 6 - k); await page.waitForTimeout(25); }
    await page.mouse.up(); await page.waitForTimeout(300);
    ok(menuOpen && (await ed(page)).src.voice !== v0 && !(await page.$eval('.se-menu', (m) => !m.hidden)), `${dev}: held: no menu; then dragged sideways: the note moves (${(await ed(page)).src.voice.slice(0, 16)})`);
    await page.click('.se button[aria-label="Undo"]'); await settle(page);
    { const paper = await page.evaluate(() => { const r = document.getElementById('stage').getBoundingClientRect(); return { x: r.left + 12, y: r.bottom - 12 }; }); await page.mouse.click(paper.x, paper.y); await page.waitForTimeout(150); }
    ok((await ed(page)).src.voice === v0 && !(await ed(page)).sel, `${dev}: back as it was`);
  }
  // (v169) the bin takes a note being brought in (not added); Rest a toggle; a half between two quarters
  {
    const v0 = (await ed(page)).src.voice;
    const paperClick = async () => { const paper = await page.evaluate(() => { const r = document.getElementById('stage').getBoundingClientRect(); return { x: r.left + 12, y: r.bottom - 12 }; }); await page.mouse.click(paper.x, paper.y); await page.waitForTimeout(150); };
    const center = (sel) => page.$eval(sel, (b) => { const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    const drag = async (from, to) => { await page.mouse.move(from.x, from.y); await page.mouse.down(); for (let k = 1; k <= 12; k++) { await page.mouse.move(from.x + (to.x - from.x) * k / 12, from.y + (to.y - from.y) * k / 12); await page.waitForTimeout(20); } await page.waitForTimeout(150); const binOver = await page.$eval('.se-bin', (b) => !b.hidden && b.hasAttribute('data-over')); await page.mouse.up(); await page.waitForTimeout(300); return binOver; };
    await paperClick();
    await page.click('.se .bankb'); await page.waitForTimeout(150);
    // (the bin is drawn only while dragging: find it mid-drag)
    const q = await center('.se-float.bank .bi[data-d="24"]');
    await page.mouse.move(q.x, q.y); await page.mouse.down(); await page.mouse.move(q.x + 20, q.y + 40); await page.waitForTimeout(100);
    const binAt = await center('.se-bin');
    for (let k = 1; k <= 10; k++) { await page.mouse.move(q.x + 20 + (binAt.x - q.x - 20) * k / 10, q.y + 40 + (binAt.y - q.y - 40) * k / 10); await page.waitForTimeout(20); }
    await page.waitForTimeout(150);
    const over = await page.$eval('.se-bin', (b) => b.hasAttribute('data-over'));
    await page.mouse.up(); await page.waitForTimeout(300);
    ok(over && (await ed(page)).src.voice === v0, `${dev}: a note dragged from the lengths into the bin isn't added`);
    // Rest: on → the lengths show rests and the selected note becomes one; off → the note it was
    const e3 = await at(page, 'cv2x0x0'); await page.mouse.click(e3.x, e3.y); await page.waitForTimeout(200);
    const icon0 = await page.$eval('.se-float.bank .bi[data-d="24"]', (b) => b.innerHTML);
    await page.click('.se-float.bank .rt'); await settle(page);
    const icon1 = await page.$eval('.se-float.bank .bi[data-d="24"]', (b) => b.innerHTML);
    const vr = (await ed(page)).src.voice;
    ok(icon0 !== icon1 && /^Ge Ch rq?( |$)/.test(vr), `${dev}: Rest on: the lengths show rests, the note is a rest (${vr.slice(0, 12)})`);
    await page.click('.se-float.bank .rt'); await settle(page);
    ok((await ed(page)).src.voice === v0 && (await page.$eval('.se-float.bank .bi[data-d="24"]', (b) => b.innerHTML)) === icon0, `${dev}: Rest off: the note it was (${(await ed(page)).src.voice.slice(0, 12)})`);
    // Rest on: a length dragged in is a rest that long
    await paperClick();
    await page.click('.se-float.bank .rt');
    const r5 = await at(page, 'cv5x0x0');
    await drag(await center('.se-float.bank .bi[data-d="48"]'), { x: r5.x, y: r5.y + 10 });
    const b2 = (await ed(page)).src.voice.split('|')[1].trim();
    ok(/^rh/.test(b2), `${dev}: Rest on: a half dragged in is a half rest (${b2})`);
    await page.click('.se button[aria-label="Undo"]'); await settle(page);
    // (v172) the switch says what's selected: a note tapped turns it off
    { const n = await at(page, 'cv0x0x0'); await page.mouse.click(n.x, n.y); await page.waitForTimeout(200); }
    ok(await page.$eval('.se-float.bank .rt', (b) => b.getAttribute('aria-checked') === 'false'), `${dev}: a note selected: the Rest switch off`);
    // a half dropped between two quarters goes between them
    await paperClick();
    const g = await at(page, 'cv0x0x0'); await page.mouse.click(g.x, g.y); await page.waitForTimeout(150);
    await page.click('.se-float.bank .bi[data-d="24"]'); await settle(page);
    await paperClick();
    const c = await at(page, 'cv1x0x0'); await page.mouse.click(c.x, c.y); await page.waitForTimeout(150);
    await page.click('.se-float.bank .bi[data-d="24"]'); await settle(page);
    await paperClick();
    const vq = (await ed(page)).src.voice;
    const g1 = await at(page, 'cv0x0x0'), c1 = await at(page, 'cv1x0x0');
    await drag(await center('.se-float.bank .bi[data-d="48"]'), { x: g1.x + (c1.x - g1.x) * 0.3, y: g1.y + 10 });
    const vs = (await ed(page)).src.voice;
    ok(/^Gq? Cq? /.test(vq) && /^Gq? [A-G][0-9]?h Cq /.test(vs), `${dev}: a half dropped between two quarters goes between them (${vq.slice(0, 10)} → ${vs.slice(0, 14)})`);
    await page.click('.se button[aria-label="Undo"]'); await page.click('.se button[aria-label="Undo"]'); await page.click('.se button[aria-label="Undo"]');
    await page.click('.se .bankb'); await settle(page); await paperClick();
    ok((await ed(page)).src.voice === v0, `${dev}: back as it was (${(await ed(page)).src.voice.slice(0, 12)})`);
  }
  // (v172) a song written here: every line the same number of bars (none alone on the first)
  const perLines = () => page.evaluate(() => [...document.querySelectorAll('#stage g.system')].map((g) => g.querySelectorAll('g.measure').length).join());
  const per0 = await perLines();
  { const per = per0.split(',').map(Number);
    ok(per.length && per.slice(0, -1).every((n) => n === per[0]) && per[per.length - 1] <= per[0], `${dev}: every line the same number of bars (${per})`); }
  // (v172) the Select menu: Copy · Cut · Paste · Delete · Clear selection, with icons
  { const r = await at(page, 'cv1x0x0'); await page.mouse.click(r.x, r.y); await page.waitForTimeout(150); }
  await selMenu();
  const icons = await page.$$eval('.se-float.menu:not([hidden]) button', (bs) => bs.map((b) => b.getAttribute('aria-label') + (b.querySelector('svg, .sw') ? '' : ' (no icon)')));
  ok(icons.join() === 'Duplicate,Copy,Cut,Paste,Delete,Clear selection', `${dev}: the Select menu, each with an icon (${icons})`);
  await selMenu('Delete');
  ok((await ed(page)).src.voice.match(/^Ge E5?q x/), `${dev}: Delete: the notes after it close up (${(await ed(page)).src.voice.slice(0, 14)})`);
  await page.click('.se button[aria-label="Undo"]'); await settle(page);
  { const r = await at(page, 'cv0x0x0'); await page.mouse.click(r.x, r.y); await page.waitForTimeout(150); }
  await selMenu('Copy'); await closeMenus();
  await selMenu('Paste');
  ok(await page.$eval('.se-float.clipp', (c) => !c.hidden && c.querySelectorAll('.ics svg').length > 0), `${dev}: Paste: the clip floats, the menu closed (${await page.$$eval('.se-float.menu:not([hidden])', (m) => m.length)} open)`);
  { const r = await at(page, 'cv5x0x0'), k = await page.$eval('.se-float.clipp .knob', (b) => { const q = b.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 }; });
    await page.mouse.move(k.x, k.y); await page.mouse.down();
    for (let i = 1; i <= 12; i++) { await page.mouse.move(k.x + (r.x - 2 - k.x) * i / 12, k.y + (r.y + 10 - k.y) * i / 12); await page.waitForTimeout(20); }
    await page.waitForTimeout(150); await page.mouse.up(); await page.waitForTimeout(300); await settle(page); }
  ok(/^G4?e?\s/.test(await bar2()) && !(await page.$eval('.se-float.clipp', (c) => c.hidden)), `${dev}: the clip dragged onto bar 2: put in there, the clip still out for another (${await bar2()})`);
  ok((await perLines()) === per0, `${dev}: the lines keep their bars after a paste (${per0} → ${await perLines()})`);
  await selMenu('Clear selection');
  ok(!(await ed(page)).sel, `${dev}: Clear selection`);
  await closeMenus();
  await page.click('.se button[aria-label="Undo"]'); await settle(page);
  // a stretch: dragged across the notes from the paper beside them, then dragged into the bin
  {
    const a = await at(page, 'cv0x0x0'), c = await at(page, 'cv2x0x0');
    const top = await page.evaluate(() => { const st = document.querySelector('#stage g.staff'); const ys = [...st.children].filter((c) => c.tagName === 'path').map((c) => c.getBoundingClientRect().top); return { y: Math.min(...ys), sp: (Math.max(...ys) - Math.min(...ys)) / 4 }; });
    const y0 = top.y - top.sp * 3.5;
    await page.mouse.move(a.x - 4, y0); await page.mouse.down();
    for (let k = 1; k <= 8; k++) { await page.mouse.move(a.x - 4 + (c.x + 4 - a.x + 4) * k / 8, y0); await page.waitForTimeout(16); }
    await page.mouse.up(); await page.waitForTimeout(200);
    const s1 = (await ed(page)).sel;
    ok(s1 && s1.i === 0 && s1.j === 2, `${dev}: a stretch picked by dragging across it (${JSON.stringify(s1)})`);
    const m = await at(page, 'cv1x0x0');
    await page.mouse.move(m.x, m.y); await page.mouse.down();
    await page.mouse.move(m.x + 20, m.y); await page.waitForTimeout(50);
    const binAt = await page.$eval('.se-bin', (b) => { const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, shown: !b.hidden }; });
    for (let k = 1; k <= 10; k++) { await page.mouse.move(m.x + 20 + (binAt.x - m.x - 20) * k / 10, m.y + (binAt.y - m.y) * k / 10); await page.waitForTimeout(16); }
    const over = await page.$eval('.se-bin', (b) => b.hasAttribute('data-over'));
    await page.mouse.up(); await page.waitForTimeout(150);
    ok(binAt.shown && over && (await ed(page)).src.voice.startsWith('x x x x |'), `${dev}: dragged into the bin: gone (${(await ed(page)).src.voice.slice(0, 14)})`);
    await page.click('.se button[aria-label="Undo"]'); await settle(page);
  }
  // a word on the first note, typed on the score; Enter → the next sung note
  p = await at(page, 'cv0x0x0'); await page.mouse.click(p.x, p.y); await page.waitForTimeout(200);
  { const w0 = await page.$eval('.se-word', (w) => !w.hidden); const wb = await page.$('.se button[aria-label="A word on this note"]:not([hidden])');
    ok(!w0 && !!wb, `${dev}: a note with no word: no field, a Word button (field ${w0})`);
    await wb.click(); await page.waitForTimeout(150); }
  const wf = await page.$eval('.se-word', (w) => { const r = w.getBoundingClientRect(); return { shown: !w.hidden, y: r.top, focus: document.activeElement === w }; });
  ok(wf.shown && wf.focus && wf.y > p.y, `${dev}: Word opens the field on the score, under its note`);
  await page.fill('.se-word', 'A-');
  await page.press('.se-word', 'Enter');
  await page.keyboard.type('men');
  e = await ed(page);
  ok(e.src.lyrics === 'A-men' && e.sel.i === 1, `${dev}: words typed note by note (${e.src.lyrics})`);
  await settle(page);
  // a drag up on the selected note: a step
  p = await at(page, 'cv1x0x0');
  await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.waitForTimeout(80);
  { const sp2 = await page.evaluate(() => { const st = document.querySelector('#stage g.staff'); const ys = [...st.children].filter((c) => c.tagName === 'path').map((c) => { const r = c.getBoundingClientRect(); return r.top + r.height / 2; }); return (Math.max(...ys) - Math.min(...ys)) / 8; });
    for (const dy of [8, 16, 24, 16, sp2]) { await page.mouse.move(p.x, p.y - dy); await page.waitForTimeout(16); } }
  await page.mouse.up(); await page.waitForTimeout(150);
  e = await ed(page);
  ok(/^Ge D5h/.test(e.src.voice) && e.sel?.i === 1 && e.src.lyrics === 'A-men', `${dev}: a drag up moves it a step, its word kept (${e.src.voice.slice(0, 12)})`);
  await settle(page);
  // the selected one tapped again: let go; the paper too
  p = await at(page, 'cv1x0x0'); await page.mouse.click(p.x, p.y); await page.waitForTimeout(200);
  { const q = await ed(page); ok(q.sel === null, `${dev}: the selected note tapped again lets it go (${JSON.stringify(q.sel)} ${q.src.voice.slice(0, 14)})`); }
  p = await at(page, 'cv0x0x0'); await page.mouse.click(p.x, p.y); await page.waitForTimeout(150);
  const paper = await page.evaluate(() => { const r = document.getElementById('stage').getBoundingClientRect(); return { x: r.left + 12, y: r.bottom - 12 }; });
  await page.mouse.click(paper.x, paper.y); await page.waitForTimeout(150);
  ok((await ed(page)).sel === null, `${dev}: a tap on the paper lets it go`);
  const k = await SH.kbKey(page, 60); await page.mouse.click(k.x, k.y); await page.waitForTimeout(100);
  ok((await ed(page)).src.voice.startsWith('Ge D5h'), `${dev}: a key with nothing selected only plays`);
  // (v174) a note dragged straight down onto the next line's staff (a later bar below it): moved there, not a pitch change
  let zoomed = 0;
  for (; zoomed < 4 && (await page.evaluate(() => document.querySelectorAll('#stage g.system').length)) < 2; zoomed++) { await page.evaluate(() => document.getElementById("smaller").click()); await settle(page); }
  { const tgt = await page.evaluate(() => { const sys = [...document.querySelectorAll('#stage g.system')]; if (sys.length < 2) return null; const st = sys[1].querySelector('g.measure g.staff'); const r = st.getBoundingClientRect(); const ys = [...st.children].filter((c) => c.tagName === 'path').map((c) => c.getBoundingClientRect().top); return { y: (Math.min(...ys) + Math.max(...ys)) / 2, bar: [...document.querySelectorAll('#stage g.measure')].indexOf(sys[1].querySelector('g.measure')) }; });
    if (tgt) {
      const v0 = (await ed(page)).src.voice;
      p = await at(page, 'cv0x0x0'); await page.mouse.click(p.x, p.y); await page.waitForTimeout(450);
      await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.waitForTimeout(80);
      for (let k = 1; k <= 12; k++) { await page.mouse.move(p.x + 2, p.y + (tgt.y - p.y) * k / 12); await page.waitForTimeout(20); }
      await page.mouse.up(); await page.waitForTimeout(200);
      const v1 = (await ed(page)).src.voice, bars = v1.split('|');
      ok(/[A-G]/.test(bars[tgt.bar] || '') && !/^G/.test(bars[0].trim()), `${dev}: dragged down onto the next line: moved to bar ${tgt.bar + 1} (${v0.slice(0, 20)} → ${v1.slice(0, 40)})`);
      await page.click('.se button[aria-label="Undo"]'); await settle(page);
    } else ok(true, `${dev}: one line only — no bar below to drag to`);
    for (let z = 0; z < zoomed; z++) { await page.evaluate(() => document.getElementById("bigger").click()); await settle(page); }
  }
  // the song's name, and a chord in the right hand
  await page.click('.se button[aria-label^="Song"]');
  await page.fill('.se-float .title', 'Little tune');
  await page.click('.se button[aria-label^="Song"]');
  await settle(page);
  p = await at(page, 'cr0x0x0'); await page.mouse.click(p.x, p.y); await page.waitForTimeout(200);
  const k1 = await SH.kbKey(page, 64), k2 = await SH.kbKey(page, 67);
  await page.mouse.move(k1.x, k1.y); await page.mouse.down(); await page.waitForTimeout(60);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: k2.x, y: k2.y, id: 7 }] }).catch(() => {});
  await page.waitForTimeout(80);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }).catch(() => {});
  await page.mouse.up(); await page.waitForTimeout(150);
  e = await ed(page);
  ok(/^\[E G\]/.test(e.src.rh) || /^E /.test(e.src.rh), `${dev}: the right hand written (${e.src.rh.slice(0, 14)})`);
  await page.waitForTimeout(2200);
  const saved = await page.evaluate(async () => {
    const q = document.getElementById('version').textContent.trim().slice(1);
    const L = await import(`./library.js?v=${q}`), Cm = await import(`./composer.js?v=${q}`), M = await import(`./musicxml.js?v=${q}`);
    const e = (await L.listSongs()).find((x) => x.title === 'Little tune');
    const s = e && await L.getSong(e.id);
    const sc = s && M.parseMusicXml(s.xml, 'x');
    return { e, src: s && Cm.readSource(s.xml), sing: sc && { n: sc.notes.length, words: sc.notes.filter((n) => Object.values(n.verses || {}).length).length } };
  });
  ok(saved.e?.c === 1 && saved.src?.voice?.startsWith('Ge D5h'), `${dev}: saved into the song, its text kept`);
  ok(saved.sing?.n >= 2 && saved.sing.words >= 2, `${dev}: Sing reads its melody and words (${JSON.stringify(saved.sing)})`);
  const h = await page.evaluate(() => document.querySelector('.se').getBoundingClientRect().height / innerHeight);
  ok(h < (phone ? 0.2 : 0.12), `${dev}: the editor takes ${Math.round(h * 100)}% of the height`);
  if (process.env.SHOTS) { const q = await at(page, 'cv0x0x0'); await page.mouse.click(q.x, q.y); await page.waitForTimeout(300); await page.screenshot({ path: `${process.env.SHOTS}/compose-${phone ? 'phone' : 'ipad'}.png` }); }
  await page.click('.se .done');
  await page.waitForTimeout(400);
  ok(!(await page.$('.se')) && (await page.evaluate(() => window.resonatePlay.edit())) === false, `${dev}: Done closes it`);
  await page.click('#edit');
  await page.waitForTimeout(400);
  await page.click('.se button[aria-label^="Song"]');
  ok((await page.$eval('.se-float .title', (i) => i.value)) === 'Little tune', `${dev}: ✎ opens it again`);
  ok(!errs.length, `${dev}: no page errors ${errs.slice(0, 3).join(' | ')}`);
  await b.close();
}
(async () => {
  await run('iPad Pro 11', false);
  await run('iPhone 14', true);
  done();
})().catch(fail);
