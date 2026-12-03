// Compose (v146): the Score's edit mode in the shell — Songs → + Add → New opens an empty song in
// edit mode; the parts and words typed; the Score drawn from them (Full score with words); a note
// tapped on the music selected, a Piano key written over it (the next note keeps its octave); saved
// into the song (Written here, its text read back); Done / ✎; Sing reads it; a phone's editor small.
// composer.js itself: composecases.mjs.
const { chromium, devices } = require('playwright');
const SH = require('./lib/shell.cjs');
const { ok, done, fail } = require('./lib/check.cjs');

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
  const tab = (n) => page.click(`.se .tabs button:nth-child(${n})`);
  await page.locator('.se textarea').fill('G4q C5h Eq C | Eh Dq | Ch A4q | Gh r');
  await tab(4); await page.locator('.se textarea').fill('A-ma-zing grace how sweet the sound');
  await tab(2); await page.locator('.se textarea').fill('[E4 G]h. | [E G]h. | [C E]h. | [D G]h.');
  await tab(3); await page.locator('.se textarea').fill('C3h. | C | F | G');
  await page.locator('.se .title').fill('Little tune');
  if (phone) await page.click('.se .factsbtn');
  await page.locator('.se .facts select').nth(0).selectOption('3/4');
  await page.waitForTimeout(2500);
  const shown = await page.evaluate(() => ({ view: window.resonateDebug?.().play?.view, words: [...document.querySelectorAll('#stage .syl, #stage g.syl')].map((s) => s.textContent.trim()).join(' '), voice: !!document.querySelector('#stage [id="cv0x0x0"]'), lh: !!document.querySelector('#stage [id="cl0x0x0"]') }));
  ok(shown.view === 'score' && shown.voice && shown.lh, `${dev}: the Score draws the voice and both hands (${shown.view})`);
  ok(/grace/.test(shown.words), `${dev}: and the words`);
  const pos = await page.evaluate(() => { const g = document.querySelector('#stage [id="cv1x0x0"]'); const n = g.querySelector('.notehead') || g; const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(pos.x, pos.y);
  await page.waitForTimeout(300);
  const sel = await page.evaluate(() => { const t = document.querySelector('.se textarea'); return { s: t.value.slice(t.selectionStart, t.selectionEnd), lit: document.querySelectorAll('#stage .se-sel').length }; });
  ok(sel.s === 'C5h' && sel.lit === 1, `${dev}: a note tapped is selected, lit on the music (${sel.s})`);
  const k = await SH.kbKey(page, 64);
  if (k) await page.mouse.click(k.x, k.y);
  await page.waitForTimeout(300);
  const v = await page.evaluate(() => document.querySelector('.se textarea').value);
  ok(v.startsWith('G4q Eh E5q C |'), `${dev}: a key written over it, the next note keeps its octave (${v.slice(0, 16)})`);
  await page.waitForTimeout(2500);
  const saved = await page.evaluate(async () => {
    const q = document.getElementById('version').textContent.trim().slice(1);
    const L = await import(`./library.js?v=${q}`), Cm = await import(`./composer.js?v=${q}`), M = await import(`./musicxml.js?v=${q}`);
    const e = (await L.listSongs()).find((x) => x.title === 'Little tune');
    const s = e && await L.getSong(e.id);
    const sc = s && M.parseMusicXml(s.xml, 'x');
    return { e, src: s && Cm.readSource(s.xml), sing: sc && { n: sc.notes.length, words: sc.notes.filter((n) => Object.values(n.verses || {}).length).length } };
  });
  ok(saved.e?.c === 1 && saved.src?.voice?.startsWith('G4q Eh E5q') && saved.src.time === '3/4', `${dev}: saved into the song, its text kept`);
  ok(saved.sing?.n >= 8 && saved.sing.words >= 6, `${dev}: Sing reads its melody and words (${JSON.stringify(saved.sing)})`);
  const h = await page.evaluate(() => document.querySelector('.se').getBoundingClientRect().height / innerHeight);
  ok(h < (phone ? 0.3 : 0.25), `${dev}: the editor takes ${Math.round(h * 100)}% of the height`);
  await page.click('.se .done');
  await page.waitForTimeout(400);
  ok(!(await page.$('.se')) && (await page.evaluate(() => window.resonatePlay.edit())) === false, `${dev}: Done closes it`);
  await page.click('#edit');
  await page.waitForTimeout(400);
  ok(!!(await page.$('.se')) && (await page.$eval('.se .title', (i) => i.value)) === 'Little tune', `${dev}: ✎ opens it again`);
  ok(!errs.length, `${dev}: no page errors ${errs.slice(0, 3).join(' | ')}`);
  await b.close();
}
(async () => {
  await run('iPad Pro 11', false);
  await run('iPhone 14', true);
  done();
})().catch(fail);
