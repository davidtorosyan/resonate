// Repeats and their words (v144): the road map and verses read from a PDF's text (public/extras.js),
// written into the score (omr/fixscore.js applyExtras, directionLyrics, the paragraph → notes
// alignment), Sing's order with named signs (musicxml.js: D.S. % / D.S.S. %%, Coda I / II, a Coda's
// own repeat, an earlier verse's pickup), and the Score's sung view (public/unfoldxml.js). Synthetic
// scores only — the owner's songs are checked by hand (their PDFs never go in the repo).
//   node repeatlyrics.cjs      (the site at http://localhost:8097/resonate/)
const { chromium } = require('playwright');
const { ok, done, fail } = require('./lib/check.cjs');
const BASE = process.env.BASE || 'http://localhost:8097/resonate/';

// measures: [{ fwd, bwd, ends, sounds: [{attr: value}], words, notes: [{ lyr: [[n, text, syllabic?]], rest, step, dur }] }]
function score(ms, { beats = 2, layout = false } = {}) {
  const body = ms.map((m, i) => {
    let x = `<measure number="${i + 1}"${layout ? ' width="200"' : ''}>`;
    if (i === 0) {
      if (layout) x += '<print><system-layout><system-margins><left-margin>100</left-margin><right-margin>100</right-margin></system-margins><top-system-distance>200</top-system-distance></system-layout></print>';
      x += `<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>${beats}</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`;
    } else if (layout && i % 4 === 0) x += `<print new-system="yes"><system-layout><system-margins><left-margin>100</left-margin><right-margin>100</right-margin></system-margins><system-distance>200</system-distance></system-layout></print>`;
    const left = [], right = [];
    if (m.fwd) left.push('<repeat direction="forward"/>');
    for (const e of m.ends || []) {
      if (/start/.test(e[1])) left.push(`<ending number="${e[0]}" type="start"/>`);
      if (e[1] === 'startstop') right.push(`<ending number="${e[0]}" type="stop"/>`);
      if (e[1] === 'startdisc') right.push(`<ending number="${e[0]}" type="discontinue"/>`);
    }
    if (m.bwd) right.push('<repeat direction="backward"/>');
    if (left.length) x += `<barline location="left">${left.join('')}</barline>`;
    if (m.words) x += `<direction><direction-type><words>${m.words}</words></direction-type></direction>`;
    for (const s of m.sounds || []) x += `<sound ${Object.entries(s).map(([k, v]) => `${k}="${v}"`).join(' ')}/>`;
    const notes = m.notes || [{ lyr: [[1, `${i + 1}a`]], dur: beats }];
    for (const nt of notes) {
      if (nt.rest) { x += `<note><rest/><duration>${nt.dur || 1}</duration><voice>1</voice></note>`; continue; }
      const lyr = (nt.lyr || []).map(([v, t, sy]) => `<lyric number="${v}"><syllabic>${sy || 'single'}</syllabic><text>${t}</text></lyric>`).join('');
      x += `<note><pitch><step>${nt.step || 'C'}</step><octave>4</octave></pitch><duration>${nt.dur || 1}</duration>${nt.tie ? `<tie type="${nt.tie}"/>` : ''}<voice>1</voice>${lyr}</note>`;
    }
    if (right.length) x += `<barline location="right">${right.join('')}</barline>`;
    return x + '</measure>';
  }).join('');
  const defaults = layout ? '<defaults><scaling><millimeters>7</millimeters><tenths>40</tenths></scaling><page-layout><page-height>2000</page-height><page-width>1160</page-width><page-margins type="both"><left-margin>80</left-margin><right-margin>80</right-margin><top-margin>80</top-margin><bottom-margin>80</bottom-margin></page-margins></page-layout></defaults>' : '';
  return `<?xml version="1.0"?><score-partwise version="4.0"><identification><encoding><software>Audiveris 5.7</software></encoding></identification>${defaults}<part-list><score-part id="P1"><part-name>V</part-name></score-part></part-list><part id="P1">${body}</part></score-partwise>`;
}
const one = (t, n = 1, sy) => ({ lyr: [[n, t, sy]], dur: 2 });

(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + 'tools.html');
  const run = (fn, arg) => p.evaluate(async ([src, arg]) => {
    const m = {
      mx: await import('/resonate/musicxml.js'), fx: await import('/resonate/omr/fixscore.js'),
      un: await import('/resonate/unfoldxml.js'), ex: await import('/resonate/extras.js'),
    };
    const words = (sc) => m.mx.notesForVerse(sc, sc.verses[0] || '1').filter((n) => n.text).map((n) => n.text).join(' ');
    // eslint-disable-next-line no-new-func
    return new Function('m', 'arg', 'words', `return (async () => { ${src} })()`)(m, arg, words);
  }, [fn, arg]);

  // 1. Piano Man's road map: % at 2 (verse 2 there), To Coda I at 3, %% at 4, To Coda II at 5, D.S. % al
  //    Coda I at 6, CODA I at 7, D.S.S. %% al Coda II at 8, CODA II at 9 — as fixscore writes it
  const pm = score([
    { notes: [one('Intro')] },
    { sounds: [{ segno: 's1' }], notes: [{ lyr: [[1, 'nine'], [2, 'Paul']], dur: 2 }] },
    { sounds: [{ tocoda: 'c1' }], notes: [{ lyr: [[1, 'clothes'], [2, 'a-']], dur: 2 }] },
    { sounds: [{ segno: 's2' }], notes: [one('Sing')] },
    { sounds: [{ tocoda: 'c2' }], notes: [{ lyr: [[1, 'John'], [2, 'crowd']], dur: 2 }] },
    { sounds: [{ dalsegno: 's1', 'resonate-al': 'c1' }], words: 'D.S. 55 al Coda I', notes: [one('la')] },
    { sounds: [{ coda: 'c1' }], notes: [one('lone.')] },
    { sounds: [{ dalsegno: 's2', 'resonate-al': 'c2' }], notes: [one('hm')] },
    { sounds: [{ coda: 'c2' }], notes: [one('piano')] },
  ]);
  let r = await run(`const sc = m.mx.parseMusicXml(arg); return { order: sc.measureOf?.map((i) => i + 1).join(' '), words: words(sc) };`, pm);
  ok(r.order === '1 2 3 4 5 6 2 3 7 8 4 5 9', `D.S. % al Coda I, then D.S.S. %% al Coda II: ${r.order}`);
  ok(r.words === 'Intro nine clothes Sing John la Paul a- lone. hm Sing crowd piano', `each D.S. pass sings verse 2: ${r.words}`);

  // 2. a misplaced "To Coda" word beside the sounds is ignored; a Coda's own repeat is taken after a D.S.
  const wi = score([
    { notes: [one('in')] },
    { sounds: [{ segno: 's1' }], words: 'To Coda', notes: [one('v')] },
    { sounds: [{ tocoda: 'c1' }], notes: [one('w')] },
    { sounds: [{ dalsegno: 's1', 'resonate-al': 'c1' }], notes: [one('ds')] },
    { sounds: [{ coda: 'c1' }], fwd: 1, notes: [one('co')] },
    { bwd: 1, notes: [one('da')] },
    { notes: [one('end')] },
  ]);
  r = await run(`const sc = m.mx.parseMusicXml(arg); return sc.measureOf?.map((i) => i + 1).join(' ');`, wi);
  ok(r === '1 2 3 4 2 3 5 6 5 6 7', `the Coda's own repeat after the D.S., the stray word ignored: ${r}`);

  // 3. an earlier verse's pickup ("It's" before verse 2's "Paul") isn't sung on the D.S. pass
  const pu = score([
    { notes: [one('x')] },
    { sounds: [{ segno: 's1' }], notes: [{ rest: 1 }, { lyr: [[1, 'It’s']], dur: 1 }] },
    { notes: [{ lyr: [[1, 'nine'], [2, 'Paul']], dur: 2 }] },
    { sounds: [{ dalsegno: 's1' }], notes: [one('end')] },
  ]);
  r = await run(`return words(m.mx.parseMusicXml(arg));`, pu);
  ok(r === 'x It’s nine end Paul end', `pickup silent on the pass that starts verse 2: ${r}`);

  // 4. fixscore: directions read as lyrics dropped; the road map written once (idempotent)
  const dl = score([
    { notes: [{ lyr: [[1, 'Sing'], [2, 'nd']], dur: 1 }, { lyr: [[1, 'us'], [2, 'time']], dur: 1 }] },
    { notes: [{ lyr: [[1, 'a'], [2, 'sim']], dur: 2 }] },
    { notes: [one('song')] },
    { notes: [one('to')] },
    { notes: [{ lyr: [[1, 'song'], [2, 'Paul']], dur: 1 }, { lyr: [[1, 'you’re'], [2, 'is']], dur: 1 }] },
    { notes: [{ lyr: [[1, 'the'], [2, 'a']], dur: 1 }, { lyr: [[1, 'pia'], [2, 'real']], dur: 1 }] },
    { notes: [{ lyr: [[1, 'no'], [2, 'es']], dur: 1 }, { lyr: [[1, 'man'], [2, 'tate']], dur: 1 }] },
  ]);
  r = await run(`
    const ex = { v: 1, marks: [{ kind: 'segno', name: 1, bar: '2' }, { kind: 'ds', name: 1, al: 1, bar: '6' }, { kind: 'tocoda', name: 1, bar: '3' }, { kind: 'coda', name: 1, bar: '7' }], verses: [] };
    const a = m.fx.fixOmrScore(arg, [], { extras: ex });
    const b = m.fx.fixOmrScore(a.xml, [], { extras: ex });
    const d = new DOMParser().parseFromString(a.xml, 'application/xml');
    const l2 = [...d.querySelectorAll('lyric[number="2"] text')].map((t) => t.textContent).join(' ');
    return { changes: a.changes, again: b.changes, l2, sounds: [...d.querySelectorAll('sound')].map((s) => [...s.attributes].map((x) => x.name + '=' + x.value).join(',')).join(' '), signs: d.querySelectorAll('direction-type > segno, direction-type > coda').length };`, dl);
  ok(r.l2 === 'Paul is a real es tate', `"2nd time - sim" read as verse 2 dropped, the real verse 2 kept: ${r.l2}`);
  ok(r.sounds === 'segno=s1 tocoda=c1 dalsegno=s1,resonate-al=c1 coda=c1', `the road map as sounds: ${r.sounds}`);
  ok(r.signs === 2, 'the segno and coda signs drawn');
  ok(r.again.length === 0, `a second run changes nothing (${r.again.join('; ')})`);

  // 5. a verse printed as a paragraph: line by line onto the notes from the anchor bar
  const kl = score([
    { notes: [one('Strum')] },
    { fwd: 1, notes: [{ lyr: [[1, 'I']], dur: 1 }, { lyr: [[1, 'heard']], dur: 1 }] },
    { notes: [{ lyr: [[1, 'he']], dur: 1 }, { lyr: [[1, 'sang,']], dur: 1 }] },
    { notes: [{ rest: 1 }, { lyr: [[1, 'a']], dur: 1 }] },
    { notes: [{ lyr: [[1, 'good', 'begin']], dur: 1 }, { lyr: [[1, 'song,', 'end']], dur: 1 }] },
    { bwd: 1, notes: [{ lyr: [[1, 'Strum']], dur: 2 }] },
    { notes: [one('end')] },
  ]);
  r = await run(`
    const ex = { v: 1, marks: [], verses: [{ n: 2, label: 'Verse 2', bar: '2', text: 'I felt all flushed,\\nEmbarrassed,' }] };
    const a = m.fx.fixOmrScore(arg, [], { extras: ex });
    const d = new DOMParser().parseFromString(a.xml, 'application/xml');
    const per = [...d.querySelectorAll('note')].map((n) => n.querySelector('lyric[number="2"] text')?.textContent || '·').join(' ');
    const sc = m.mx.parseMusicXml(a.xml);
    const b = m.fx.fixOmrScore(a.xml, [], { extras: ex });
    return { changes: a.changes, per, sung: words(sc), again: b.changes };`, kl);
  ok(r.per === '· I felt all flushed, · Em bar rassed, · ·', `the paragraph's lines on the verse's notes: ${r.per}`);
  ok(/flushed, .*Strum/.test(r.sung) && /^Strum I heard he sang, a good song, Strum I felt/.test(r.sung), `Sing's pass 2 sings it: ${r.sung}`);
  ok(r.again.length === 0, 'written once (a second run adds nothing)');
  r = await run(`return ['flushed', 'fever,', 'Embarrassed', 'little', 'letters', 'loud,', 'on...'].map((w) => m.fx.syllabify(w).join('-')).join(' ');`);
  ok(r === 'flushed fe-ver, Em-bar-rassed lit-tle let-ters loud, on...', `syllables: ${r}`);

  // 6. the sung view: the same words as Sing, nothing of the road map left, unique ids, a double bar at
  //    each jump, the attributes restated after one; null for a song with nothing to write out
  for (const [name, xml] of [['Piano Man', pm], ['Coda repeat', wi], ['pickup', pu], ['paragraph', null]]) {
    r = await run(`
      let xml = arg;
      if (!xml) {
        const kl = ${JSON.stringify(kl)};
        xml = m.fx.fixOmrScore(kl, [], { extras: { v: 1, marks: [], verses: [{ n: 2, bar: '2', text: 'I felt all flushed,\\nEmbarrassed now,' }] } }).xml;
      }
      const u = m.un.sungXml(xml);
      const a = m.mx.parseMusicXml(xml), s = m.mx.parseMusicXml(u.xml);
      const d = new DOMParser().parseFromString(u.xml, 'application/xml');
      const ms = [...d.querySelectorAll('part > measure')];
      const ids = [...d.querySelectorAll('note[id], measure[id]')].map((e) => e.getAttribute('id'));
      return { same: words(a) === words(s), linear: !s.measureOf, len: a.length === s.length, left: d.querySelectorAll('repeat, ending, segno, coda, sound[dalsegno], sound[tocoda], sound[segno], sound[coda]').length,
        idsUnique: new Set(ids).size === ids.length, bars: ms.length === u.origin.length, dbl: d.querySelectorAll('bar-style').length,
        restated: ms.slice(1).filter((mm, k) => u.origin[k + 1] !== u.origin[k] + 1).every((mm) => mm.querySelector('attributes > divisions')), lyric2: d.querySelectorAll('lyric:not([number="1"])').length };`, xml);
    ok(r.same && r.linear && r.len, `${name}: the sung view sings as Sing does, written out (${JSON.stringify(r)})`);
    ok(!r.left && r.idsUnique && r.bars && r.restated && !r.lyric2 && r.dbl > 0, `${name}: no repeat signs or jumps left, one verse, restated after each jump`);
  }
  r = await run(`return m.un.sungXml(arg);`, score([{}, {}, {}]));
  ok(r === null, 'nothing to write out → no sung view');

  // 7. readExtras on a text layer: marks above a system on its bars, a paragraph and its anchor
  const lay = score(Array.from({ length: 8 }, () => ({})), { layout: true });
  r = await run(`
    const page = (items) => ({ view: [0, 0, 1000, 1000], getTextContent: async () => ({ items: items.map(([s, x, y, w]) => ({ str: s, transform: [10, 0, 0, 10, x * 1000, (1 - y) * 1000], width: w * 1000 })) }) });
    // (systems: bars 1–4 at y 0.104–0.124, bars 5–8 at 0.244–0.264 of the sheet; bars 0.0862… wide from x 0.0862)
    const pages = [page([['%', 0.1, 0.09, 0.01], ['Verse', 0.115, 0.09, 0.04], ['To Coda', 0.42, 0.23, 0.06], ['Þ', 0.485, 0.23, 0.01], ['2.', 0.1, 0.14, 0.01], ['See additional lyrics', 0.115, 0.14, 0.1],
      ['D.S.', 0.6, 0.23, 0.03], ['%', 0.635, 0.23, 0.01], ['al Coda', 0.65, 0.23, 0.05], ['Verse 2:', 0.4, 0.5, 0.06], ['I felt all flushed,', 0.38, 0.52, 0.15], ['Embarrassed now,', 0.38, 0.54, 0.14], ['Authorized for use by: Someone', 0.6, 0.98, 0.3]])];
    const doc = { numPages: 1, getPage: async (n) => pages[n - 1] };
    return m.ex.readExtras(doc, arg, { pages: [1] });`, lay);
  const marks = (r.marks || []).map((x) => `${x.kind}${x.name || ''}@${x.bar}`).join(' ');
  ok(marks === 'segno1@1 tocoda1@6 ds1@7', `marks on their bars: ${marks}`);
  ok(r.verses?.length === 1 && r.verses[0].bar === '1' && r.verses[0].text === 'I felt all flushed,\nEmbarrassed now,', `the paragraph and its anchor: ${JSON.stringify(r.verses)}`);
  r = await run(`
    const doc = { numPages: 1, getPage: async () => ({ view: [0, 0, 1000, 1000], getTextContent: async () => ({ items: [{ str: 'Moderately', transform: [10, 0, 0, 10, 100, 900], width: 80 }] }) }) };
    return m.ex.readExtras(doc, arg, {});`, lay);
  ok(!r.marks.length && !r.verses.length, 'a page with none of it: nothing');

  ok(!errs.length, `no page errors ${errs.join('; ')}`);
  await b.close();
  done();
})().catch(fail);
