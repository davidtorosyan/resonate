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
  ok(e.sel?.part === 'voice' && e.sel.i === 0 && (await page.$eval('.se select.chip', (c) => c.selectedOptions[0]?.textContent)) === 'Rest', `${dev}: a rest tapped is selected (${JSON.stringify(e.sel)})`);
  for (const m of [67, 72, 76]) { const k = await SH.kbKey(page, m); await page.mouse.click(k.x, k.y); await page.waitForTimeout(150); }
  e = await ed(page);
  ok(e.src.voice.startsWith('G C E r |') && e.sel.i === 3, `${dev}: keys write G4 C5 E5 and move on (${e.src.voice.slice(0, 16)})`);
  await settle(page);
  // a length: the second note made a half — it takes the third and the rest; then the first an eighth
  p = await at(page, 'cv1x0x0'); await page.mouse.click(p.x, p.y); await page.waitForTimeout(200);
  await page.click('.se .chip.len'); await page.click('.se .lenmenu button[data-d="48"]'); await page.waitForTimeout(100);
  e = await ed(page);
  ok(e.src.voice.startsWith('G Ch rq |'), `${dev}: longer takes what follows, the bar full (${e.src.voice.slice(0, 14)})`);
  await settle(page);
  p = await at(page, 'cv0x0x0'); await page.mouse.click(p.x, p.y); await page.waitForTimeout(200);
  await page.click('.se .chip.len'); await page.click('.se .lenmenu button[data-d="12"]');
  await page.waitForTimeout(100);
  e = await ed(page);
  ok(e.src.voice.startsWith('Ge r Ch rq |'), `${dev}: shorter leaves a rest (${e.src.voice.slice(0, 16)})`);
  // the note dropdown: pick A4 for the first note, then back to G4
  await page.selectOption('.se select.chip', '69'); await page.waitForTimeout(100);
  e = await ed(page);
  ok(e.src.voice.startsWith('Ae r C'), `${dev}: the note dropdown sets A4 (${e.src.voice.slice(0, 12)})`);
  await page.selectOption('.se select.chip', '67'); await page.waitForTimeout(100);
  // the joystick: up a step (pitch), then right (longer), then left back
  {
    const J = await page.$eval('.se .joy', (j) => { const r = j.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    const drag = async (dx, dy) => { await page.mouse.move(J.x, J.y); await page.mouse.down(); for (let k = 1; k <= 6; k++) { await page.mouse.move(J.x + dx * k / 6, J.y + dy * k / 6); await page.waitForTimeout(16); } await page.mouse.up(); await page.waitForTimeout(120); };
    await drag(0, -20);
    e = await ed(page);
    ok(e.src.voice.startsWith('Ae r C'), `${dev}: the joystick up: a step higher (${e.src.voice.slice(0, 12)})`);
    await drag(40, 0);
    e = await ed(page);
    ok(e.src.voice.startsWith('A Ch'), `${dev}: the joystick right: longer (${e.src.voice.slice(0, 12)})`);
    await drag(-40, 0); await drag(0, 20);
    e = await ed(page);
    ok(e.src.voice.startsWith('Ge r C'), `${dev}: and back (${e.src.voice.slice(0, 12)})`);
    if (process.env.SHOTS) { await page.click('.se .chip.len'); await page.waitForTimeout(100); await page.screenshot({ path: `${process.env.SHOTS}/compose-menu-${phone ? 'phone' : 'ipad'}.png` }); await page.click('.se .chip.len'); }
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
  for (let k = 1; k <= 4; k++) { await page.mouse.move(p.x, p.y - k * 4); await page.waitForTimeout(16); }
  await page.mouse.up(); await page.waitForTimeout(150);
  e = await ed(page);
  ok(/^Ge r D5h/.test(e.src.voice) && e.sel?.i === 2, `${dev}: a drag up moves it a step (${e.src.voice.slice(0, 12)})`);
  await settle(page);
  // the selected one tapped again: let go; the paper too
  p = await at(page, 'cv2x0x0'); await page.mouse.click(p.x, p.y); await page.waitForTimeout(200);
  ok((await ed(page)).sel === null, `${dev}: the selected note tapped again lets it go`);
  p = await at(page, 'cv0x0x0'); await page.mouse.click(p.x, p.y); await page.waitForTimeout(150);
  const paper = await page.evaluate(() => { const r = document.getElementById('stage').getBoundingClientRect(); return { x: r.left + 12, y: r.bottom - 12 }; });
  await page.mouse.click(paper.x, paper.y); await page.waitForTimeout(150);
  ok((await ed(page)).sel === null, `${dev}: a tap on the paper lets it go`);
  const k = await SH.kbKey(page, 60); await page.mouse.click(k.x, k.y); await page.waitForTimeout(100);
  ok((await ed(page)).src.voice.startsWith('Ge r D5h'), `${dev}: a key with nothing selected only plays`);
  // the song's name, and a chord in the right hand
  await page.click('.se button[aria-label^="Song"]');
  await page.fill('.se .title', 'Little tune');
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
  ok((await page.$eval('.se .title', (i) => i.value)) === 'Little tune', `${dev}: ✎ opens it again`);
  ok(!errs.length, `${dev}: no page errors ${errs.slice(0, 3).join(' | ')}`);
  await b.close();
}
(async () => {
  await run('iPad Pro 11', false);
  await run('iPhone 14', true);
  done();
})().catch(fail);
