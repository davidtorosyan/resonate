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
  ok(/^r r r r \| r r r r/.test(s0.src.voice), `${dev}: four bars of quarter rests (${s0.src.voice.slice(0, 20)})`);

  let p = await at(page, 'cv0x0x0');
  await page.mouse.click(p.x, p.y); await page.waitForTimeout(200);
  let e = await ed(page);
  ok(e.sel?.part === 'voice' && e.sel.i === 0 && (await page.$eval('.se button[aria-label="Octave up"]', (c) => c.disabled)), `${dev}: a rest tapped is selected (${JSON.stringify(e.sel)})`);
  for (const m of [67, 72, 76]) { const k = await SH.kbKey(page, m); await page.mouse.click(k.x, k.y); await page.waitForTimeout(150); }
  e = await ed(page);
  ok(e.src.voice.startsWith('G C E r |') && e.sel.i === 3, `${dev}: keys write G4 C5 E5 and move on (${e.src.voice.slice(0, 16)})`);
  await settle(page);
  // a length from the bank (a floating panel: the music keeps its size): the second note made a half —
  // the third moves right into the bar's last rest; then the first an eighth
  const stageH = async () => page.$eval('#stage', (s) => s.getBoundingClientRect().height);
  const h0 = await stageH();
  await page.click('.se .bankb'); await page.waitForTimeout(200);
  ok(Math.abs((await stageH()) - h0) < 1 && await page.$eval('.se-float.bank', (b) => !b.hidden && b.getBoundingClientRect().right <= innerWidth && b.getBoundingClientRect().left >= 0), `${dev}: the bank floats over the music, on screen, the music's size kept`);
  const tapLen = async (d) => { const r = await page.$eval(`.se-float.bank .bi[data-d="${d}"]`, (b) => { const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }); await page.mouse.click(r.x, r.y); await page.waitForTimeout(150); };
  p = await at(page, 'cv1x0x0'); await page.mouse.click(p.x, p.y); await page.waitForTimeout(200);
  await tapLen(48);
  e = await ed(page);
  ok(e.src.voice.startsWith('G Ch Eq |'), `${dev}: longer moves the next note right into the rest (${e.src.voice.slice(0, 14)})`);
  await settle(page);
  p = await at(page, 'cv0x0x0'); await page.mouse.click(p.x, p.y); await page.waitForTimeout(200);
  await tapLen(12);
  e = await ed(page);
  ok(e.src.voice.startsWith('Ge r Ch Eq |'), `${dev}: shorter leaves a rest (${e.src.voice.slice(0, 16)})`);
  await page.click('.se .bankb'); await page.waitForTimeout(100);
  // the octave buttons
  await page.click('.se button[aria-label="Octave up"]'); await page.waitForTimeout(100);
  e = await ed(page);
  ok(/^G5e/.test(e.src.voice), `${dev}: an octave up (${e.src.voice.slice(0, 12)})`);
  await page.click('.se button[aria-label="Octave down"]'); await page.waitForTimeout(100);
  e = await ed(page);
  ok(/^Ge r/.test(e.src.voice), `${dev}: and down again (${e.src.voice.slice(0, 12)})`);
  await settle(page);
  // drag and drop (v162): the paddle under the selected note — up a step, then a beat later
  {
    const sp = await page.evaluate(() => { const st = document.querySelector('#stage g.staff'); const ys = [...st.children].filter((c) => c.tagName === 'path').map((c) => { const r = c.getBoundingClientRect(); return r.top + r.height / 2; }); return (Math.max(...ys) - Math.min(...ys)) / 4; });
    const P = await page.$eval('.se-paddle', (d) => { const r = d.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, shown: !d.hidden }; });
    ok(P.shown, `${dev}: a paddle under the selected note`);
    const n0 = await at(page, 'cv0x0x0'), n1 = await at(page, 'cv1x0x0');
    await page.mouse.move(P.x, P.y); await page.mouse.down();
    // (up past the axis lock, a sideways wobble that changes nothing, back down to a step)
    for (const [dx, dy] of [[0, 4], [1, 9], [14, 12], [10, sp * 1.5], [0, sp / 2]]) { await page.mouse.move(P.x + dx, P.y - dy); await page.waitForTimeout(16); }
    await page.waitForTimeout(500);
    const mid = { drawn: await drawn(page), lab: await page.evaluate(() => document.querySelector('.se-ov .lab')?.textContent), saved: (await ed(page)).src.voice.slice(0, 6) };
    ok(mid.drawn[0] === 'a4' && mid.lab === 'A4' && !mid.saved.startsWith('A'), `${dev}: while dragging — the music drawn as it would be, nothing kept yet (${JSON.stringify(mid)})`);
    await page.mouse.up(); await page.waitForTimeout(150);
    e = await ed(page);
    ok(e.src.voice.startsWith('Ae r C'), `${dev}: dropped a step higher (${e.src.voice.slice(0, 12)})`);
    await settle(page);
    // now later in the bar: onto the second note's beat — it cuts the half note to its first part
    const P2 = await page.$eval('.se-paddle', (d) => { const r = d.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await page.mouse.move(P2.x, P2.y); await page.mouse.down();
    const tx = n1.x - n0.x;
    for (let k = 1; k <= 8; k++) { await page.mouse.move(P2.x + tx * k / 8, P2.y + (k > 5 ? 30 : 0)); await page.waitForTimeout(16); }
    await page.waitForTimeout(500);
    const cut = { drawn: await drawn(page), lab: await page.evaluate(() => document.querySelector('.se-ov .lab')?.textContent) };
    ok(cut.drawn[0] === 'r' && cut.drawn.includes('a4') && cut.lab === 'A4', `${dev}: the result drawn before letting go (${JSON.stringify(cut)})`);
    await page.mouse.up(); await page.waitForTimeout(150);
    e = await ed(page);
    ok(/^r/.test(e.src.voice) && /A/.test(e.src.voice.split('|')[0]), `${dev}: moved later: what it lands on gives way (${e.src.voice.slice(0, 16)})`);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/compose-drag-${phone ? 'phone' : 'ipad'}.png` });
    await page.click('.se button[aria-label="Undo"]'); await page.click('.se button[aria-label="Undo"]');
    await settle(page);
    e = await ed(page);
    ok(e.src.voice.startsWith('Ge r Ch E'), `${dev}: undone (${e.src.voice.slice(0, 12)})`);
    await page.click('.se button[aria-label="Redo"]'); await settle(page);
    const re = (await ed(page)).src.voice;
    ok(re.startsWith('Ae r C'), `${dev}: redone (${re.slice(0, 12)})`);
    await page.click('.se button[aria-label="Undo"]'); await settle(page);
    ok(!(await page.$$eval('.se button', (bs) => bs.some((b) => /^\+ (Voice|R\.H\.|L\.H\.)/.test(b.textContent)))), `${dev}: no + Voice / + R.H. / + L.H.`);
    // the bank: a half dragged over the eighth G (a note): its length; a quarter onto the last rest of bar 2: a note
    await page.click('.se .bankb');
    const bi = async (d) => page.$eval(`.se-float.bank .bi[data-d="${d}"]`, (b) => { const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    const dragFrom = async (from, to, lift) => { await page.mouse.move(from.x, from.y); await page.mouse.down(); for (let k = 1; k <= 10; k++) { await page.mouse.move(from.x + (to.x - from.x) * k / 10, from.y + (to.y - from.y) * k / 10); await page.waitForTimeout(16); } await page.mouse.up(); await page.waitForTimeout(150); void lift; };
    const g0 = await at(page, 'cv0x0x0');
    await dragFrom(await bi(48), { x: g0.x, y: g0.y + 10 });
    e = await ed(page);
    ok(e.src.voice.startsWith('Gh Cq') || e.src.voice.startsWith('Gh C'), `${dev}: a half dropped on a note: its length (${e.src.voice.slice(0, 14)})`);
    await settle(page);
    const r7 = await at(page, 'cv7x0x0') || await at(page, 'cv6x0x0');
    const nn = (e.src.voice.match(/[A-G]/g) || []).length;
    await dragFrom(await bi(24), { x: r7.x, y: r7.y + 10 });
    e = await ed(page);
    ok((e.src.voice.match(/[A-G]/g) || []).length === nn + 1, `${dev}: a quarter dropped on a rest: a note (${e.src.voice.slice(0, 30)})`);
    await page.click('.se button[aria-label="Undo"]'); await page.click('.se button[aria-label="Undo"]');
    await page.click('.se .bankb');
    await settle(page);
  }
  // a word on the first note, Enter → the next note
  await page.fill('.se .word', 'A-');
  await page.press('.se .word', 'Enter');
  await page.keyboard.type('men');
  e = await ed(page);
  ok(e.src.lyrics === 'A-men' && e.sel.i === 2, `${dev}: words typed note by note (${e.src.lyrics})`);
  await settle(page);
  // a drag up on the selected note: a step
  p = await at(page, 'cv2x0x0');
  await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.waitForTimeout(80);
  { const sp2 = await page.evaluate(() => { const st = document.querySelector('#stage g.staff'); const ys = [...st.children].filter((c) => c.tagName === 'path').map((c) => { const r = c.getBoundingClientRect(); return r.top + r.height / 2; }); return (Math.max(...ys) - Math.min(...ys)) / 8; });
    for (const dy of [8, 16, 24, 16, sp2]) { await page.mouse.move(p.x, p.y - dy); await page.waitForTimeout(16); } }
  await page.mouse.up(); await page.waitForTimeout(150);
  e = await ed(page);
  ok(/^Ge r D5h/.test(e.src.voice) && e.sel?.i === 2, `${dev}: a drag up moves it a step (${e.src.voice.slice(0, 12)})`);
  await settle(page);
  // the selected one tapped again: let go; the paper too
  p = await at(page, 'cv2x0x0'); await page.mouse.click(p.x, p.y); await page.waitForTimeout(200);
  { const q = await ed(page); ok(q.sel === null, `${dev}: the selected note tapped again lets it go (${JSON.stringify(q.sel)} ${q.src.voice.slice(0, 14)})`); }
  p = await at(page, 'cv0x0x0'); await page.mouse.click(p.x, p.y); await page.waitForTimeout(150);
  const paper = await page.evaluate(() => { const r = document.getElementById('stage').getBoundingClientRect(); return { x: r.left + 12, y: r.bottom - 12 }; });
  await page.mouse.click(paper.x, paper.y); await page.waitForTimeout(150);
  ok((await ed(page)).sel === null, `${dev}: a tap on the paper lets it go`);
  const k = await SH.kbKey(page, 60); await page.mouse.click(k.x, k.y); await page.waitForTimeout(100);
  ok((await ed(page)).src.voice.startsWith('Ge r D5h'), `${dev}: a key with nothing selected only plays`);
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
  ok(saved.e?.c === 1 && saved.src?.voice?.startsWith('Ge r D5h'), `${dev}: saved into the song, its text kept`);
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
