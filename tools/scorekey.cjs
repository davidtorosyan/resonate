// The Score's key (v145): the view menu's Key and "Key applies to" — the key is Sing's, per song
// (resonate.sing.keys); applied to the score (resonate.play[id].keyAll) the whole score is moved
// (transposexml.js: key signature, notes by the interval, printed accidentals, chord symbols).
// play.html: Amazing Grace A♭ → B♭ (+2), its A♮ → B♮ and F♯ → G♯, "Singing only" back as printed;
// the shell with Sing and the Score: a key picked on the Score moves Sing, Sing's moves the Score,
// an octave alone (−12) leaves the score as printed; transposeXml / scoreShift / keyFor cases.
//   node scorekey.cjs
const { chromium } = require('playwright');
const { ok, done } = require('./lib/check.cjs');
const { BASE } = require('./lib/paths.cjs');
const SH = require('./lib/shell.cjs');

(async () => {
  const b = await chromium.launch();
  try {
    // --- the module
    const p0 = await b.newPage();
    await p0.goto(BASE + 'play.html');
    const v = await p0.evaluate(() => document.getElementById('version').textContent.trim().replace(/^v/, ''));
    const r = await p0.evaluate(async (v) => {
      const m = await import(`./transposexml.js?v=${v}`);
      const xml = `<score-partwise><part id="P1"><measure number="1"><attributes><key><fifths>-3</fifths><mode>minor</mode></key></attributes>
<harmony><root><root-step>A</root-step><root-alter>-1</root-alter></root><kind>major</kind><bass><bass-step>C</bass-step></bass></harmony>
<note><pitch><step>A</step><alter>-1</alter><octave>4</octave></pitch><duration>1</duration></note>
<note><pitch><step>B</step><octave>4</octave></pitch><duration>1</duration><accidental>natural</accidental></note>
<note><rest/><duration>1</duration></note></measure></part></score-partwise>`;
      const out = m.transposeXml(xml, 2);
      const d = new DOMParser().parseFromString(out, 'application/xml');
      const pit = [...d.querySelectorAll('pitch')].map((p) => p.querySelector('step').textContent + (p.querySelector('alter')?.textContent || '') + p.querySelector('octave').textContent);
      return { fifths: d.querySelector('fifths').textContent, pit, acc: d.querySelector('accidental').textContent,
        root: d.querySelector('root-step').textContent + (d.querySelector('root-alter')?.textContent || ''), bass: d.querySelector('bass-step').textContent + (d.querySelector('bass-alter')?.textContent || ''),
        same: m.transposeXml(xml, 0) === xml,
        shifts: [m.scoreShift(-12), m.scoreShift(-10), m.scoreShift(7), m.scoreShift('fit:-5'), m.scoreShift('fit'), m.scoreShift(undefined)],
        // (v210) an A♭ intro then the song in A, +3: each stretch by its own key (B, then C), never B♯ / D𝄪
        mixed: (() => {
          const x = `<score-partwise><part id="P1"><measure number="1"><attributes><key><fifths>-4</fifths></key></attributes>
<note><pitch><step>A</step><alter>-1</alter><octave>4</octave></pitch><duration>1</duration></note></measure>
<measure number="2"><attributes><key><fifths>3</fifths></key></attributes>
<note><pitch><step>A</step><octave>3</octave></pitch><duration>1</duration></note>
<note><pitch><step>C</step><alter>1</alter><octave>4</octave></pitch><duration>1</duration></note></measure></part></score-partwise>`;
          const d = new DOMParser().parseFromString(m.transposeXml(x, 3), 'application/xml');
          return [...d.querySelectorAll('fifths')].map((f) => f.textContent).join(',') + ' ' + [...d.querySelectorAll('pitch')].map((p) => p.querySelector('step').textContent + (p.querySelector('alter')?.textContent || '') + p.querySelector('octave').textContent).join(' ');
        })(),
        keyFor: [m.keyFor(-12, 2), m.keyFor(undefined, -3), m.keyFor('fit:3', -2), m.keyFor(5, 0), m.keyFor('fit:1', 6)] };
    }, v);
    ok(r.fifths === '-1', `C minor +2 → D minor (fifths ${r.fifths})`);
    ok(r.pit.join(' ') === 'B-14 C15', `A♭4 → B♭4, B♮4 → C♯5 (${r.pit.join(' ')})`);
    ok(r.acc === 'sharp', `the printed natural becomes a sharp (${r.acc})`);
    ok(r.root === 'B-1' && r.bass === 'D', `chord A♭/C → B♭/D (${r.root}/${r.bass})`);
    ok(r.same, '0 semitones: the same text');
    ok(r.mixed === '5,0 B4 C4 E4', `A♭ intro + A body, +3 → B then C (${r.mixed})`);
    ok(JSON.stringify(r.shifts) === JSON.stringify([0, 2, -5, -5, 0, 0]), `scoreShift: octaves the singer's (${r.shifts})`);
    ok(JSON.stringify(r.keyFor) === JSON.stringify([-10, -3, 'fit:-2', 0, 'fit:-6']), `keyFor keeps the octave and a split (${JSON.stringify(r.keyFor)})`);
    await p0.close();

    // --- play.html
    const p = await b.newPage({ viewport: { width: 1180, height: 820 } });
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(BASE + 'play.html');
    await p.waitForFunction(() => window.resonateDebug?.().play?.state?.ready ?? document.querySelector('.page svg'), null, { timeout: 60000 });
    await p.waitForTimeout(1500);
    const opts = () => p.evaluate(() => [...document.querySelectorAll('#hands option')].map((o) => o.value + '=' + o.textContent));
    const keyAcc = () => p.evaluate(() => document.querySelectorAll('.page svg g.keyAccid').length);
    const accids = () => p.evaluate(() => [...document.querySelectorAll('.page svg g.accid')].map((a) => a.getAttribute('data-accid') || '').filter(Boolean).join(','));
    let o = await opts();
    ok(o.includes('key:0=✓ As written · A♭') && o.includes('keyto:sing=✓ Singing only'), 'the menu: As written · A♭, Singing only');
    const k0 = await keyAcc();
    await p.selectOption('#hands', 'key:2');
    await p.waitForFunction(() => document.querySelector('#hands')?.selectedOptions[0]?.textContent.includes('B♭'), null, { timeout: 60000 });
    await p.waitForTimeout(1500);
    o = await opts();
    ok(o.includes('key:2=✓ +2 B♭') && o.includes('keyto:all=✓ Singing and score'), 'picked +2: B♭, applied to the score');
    const k2 = await keyAcc();
    ok(k0 > 0 && k2 * 2 === k0, `four flats → two (${k0} → ${k2} key accidentals)`);
    const st = await p.evaluate(() => ({ keys: JSON.parse(localStorage.getItem('resonate.sing.keys') || '{}'), play: JSON.parse(localStorage.getItem('resonate.play') || '{}') }));
    ok(st.keys['amazing-grace'] === 2 && st.play['amazing-grace']?.keyAll === true, 'kept: Sing\'s key +2, keyAll');
    await p.reload();
    await p.waitForFunction(() => document.querySelector('#hands')?.selectedOptions[0]?.textContent.includes('B♭'), null, { timeout: 60000 });
    ok(true, 'a reload opens it in B♭');
    await p.selectOption('#hands', 'keyto:sing');
    await p.waitForFunction(() => !document.querySelector('#hands')?.selectedOptions[0]?.textContent.includes('·'), null, { timeout: 60000 });
    await p.waitForTimeout(1500);
    o = await opts();
    ok(o.includes('keyto:sing=✓ Singing only (B♭)') && (await keyAcc()) === k0, 'Singing only: as printed, Sing still in B♭');
    ok(!errs.length, `no page errors (${errs.join('; ')})`);
    await p.close();

    // --- the shell, Sing beside the Score
    const ctx = await b.newContext({ viewport: { width: 1366, height: 1024 } });
    await SH.seedShell(ctx, { mods: { phone: ['sing', 'score'], tablet: ['sing', 'score'], desktop: ['sing', 'score'] } });
    const s = await ctx.newPage();
    await SH.openScore(s); await SH.idle(s); await s.waitForTimeout(1500);
    const both = () => s.evaluate(() => ({ sing: document.querySelector('#key-select')?.selectedOptions[0]?.textContent, score: document.querySelector('#hands')?.selectedOptions[0]?.textContent }));
    await s.selectOption('#hands', 'key:-3'); await s.waitForTimeout(500); await SH.scoreReady(s); await s.waitForTimeout(1000);
    let x = await both();
    ok(x.sing === '−3 F' && x.score.endsWith('· F'), `the Score's −3 moves Sing (${JSON.stringify(x)})`);
    await s.selectOption('#key-select', '2'); await s.waitForTimeout(500); await SH.scoreReady(s); await s.waitForTimeout(1000);
    x = await both();
    ok(x.sing === '+2 B♭' && x.score.endsWith('· B♭'), `Sing's +2 moves the Score (${JSON.stringify(x)})`);
    await s.selectOption('#key-select', '-12'); await s.waitForTimeout(500); await SH.scoreReady(s); await s.waitForTimeout(1000);
    x = await both();
    ok(!x.score.includes('·'), `an octave down: the score as printed (${JSON.stringify(x)})`);
  } finally { await b.close(); }
  done();
})();
