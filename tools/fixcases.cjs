// The OMR clean-ups that had no test (public/omr/fixscore.js, docs/CLEANUP.md 1.8), one synthetic score
// each, through fixOmrScore as the import and the song loader call it: the change is made, it is the only
// change, and a second run changes nothing.
//   dropInserts         a boxed fill at a page's foot (no melody, the time restated, narrow) is dropped, its
//                       clef carried to the next measure
//   the stray-8va revert  a treble 8va clef among plain ones (a coda sign read as the 8): its notes go down
//   unifyOctaveClefs    an 8vb bass clef found on some systems spreads to the plain ones
//   refrainLines        a lyric line on its own between a system's stacked lines (the engine numbered it 2) is
//                       verse 1; one overlapping another line, one with no line below it, one in another system
//                       stay (those cases: no change at all)
//   foldSparseVerses    a lyric line read low (verse 2, a few syllables) folds into verse 1
//   restoreTempo        a tempo only in the engine's log line; one only in the PDF's text (𝅗𝅥. = 58 → ♩ = 174)
//   markTupletGroups    a triplet with <time-modification> and no <tuplet> marks gets its start / stop
//   shiftedVerses       a system whose lyric lines start at verse 2 (a line of marks took 1); a letterless syllable
//   cyrillicLyrics      Russian lyrics as the OCR reads them (capitals, Latin twins, marks, a lone "3" = э); English left alone
//   chordWords          chord names read as words (Сm7, 67, СшБ) → <harmony>
//   keyboardClefs       a piano's alto / baritone / 8vb clefs → plain ones, notes moved; a tenor part's C clef stays
//   unifyKeySignatures  (one case here) a lone mid-system key on one staff of three is no key change
//   doubleDotFigures, sharedHeadOverruns, orphanBeamEnds, misplacedDots, strayRests  Killing Me Softly's piano
//                       rhythm misreads (a 16th's flag, a flag lost, two stems joined, a stray dot, a stray rest)
// (unifyKeySignatures: keycases.cjs; restoreTies and markUnmarkedTuplets: tiecases.cjs.)
//   node fixcases.cjs        (BASE=http://localhost:8097/resonate/)
const { chromium } = require('playwright');
const { ok, done, fail } = require('./lib/check.cjs');
const { BASE } = require('./lib/paths.cjs');

// --- a small MusicXML writer ------------------------------------------------------------------------------
const STEP = 'CDEFGAB';
// n('G4', dur, { type, lyric: [[n, text, default-y, syllabic]], tm: [3, 2], dot, rest, staff, voice, x (default-x), chord, acc })
const n = (p, dur, o = {}) => {
  const pitch = o.rest || !p ? '<rest/>' : `<pitch><step>${p[0]}</step><octave>${p.slice(1)}</octave></pitch>`;
  const lyr = (o.lyric || []).map(([k, t, y, syl]) => `<lyric number="${k}"${y != null ? ` default-y="${y}"` : ''}><syllabic>${syl || 'single'}</syllabic><text>${t}</text></lyric>`).join('');
  return `<note${o.x != null ? ` default-x="${o.x}"` : ''}>${o.chord ? '<chord/>' : ''}${pitch}<duration>${dur}</duration><voice>${o.voice || 1}</voice>${o.type ? `<type>${o.type}</type>` : ''}${o.dot ? '<dot/>' : ''}` +
    `${o.acc ? `<accidental>${o.acc}</accidental>` : ''}${o.tm ? `<time-modification><actual-notes>${o.tm[0]}</actual-notes><normal-notes>${o.tm[1]}</normal-notes></time-modification>` : ''}${o.staff ? `<staff>${o.staff}</staff>` : ''}${lyr}</note>`;
};
const clef = (sign, line, oct = 0) => `<clef><sign>${sign}</sign><line>${line}</line>${oct ? `<clef-octave-change>${oct}</clef-octave-change>` : ''}</clef>`;
const attrs = (inner) => `<attributes>${inner}</attributes>`;
const head = (div, beats, type, clefs) => attrs(`<divisions>${div}</divisions><key><fifths>0</fifths></key><time><beats>${beats}</beats><beat-type>${type}</beat-type></time>${clefs}`);
const SYS = '<print new-system="yes"/>';
// measure(number, body, { width, system })
const m = (num, body, o = {}) => `<measure number="${num}"${o.width ? ` width="${o.width}"` : ''}>${o.system ? SYS : ''}${body}</measure>`;
const score = (parts) => `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1"><identification><encoding><software>Audiveris 5.6</software></encoding></identification>
<part-list>${parts.map((p) => `<score-part id="${p.id}"><part-name>${p.name}</part-name></score-part>`).join('')}</part-list>
${parts.map((p) => `<part id="${p.id}">${p.measures.join('')}</part>`).join('\n')}
</score-partwise>`;
const sung = (k) => [[1, `la${k}`]];

// --- the cases ----------------------------------------------------------------------------------------------
// Each: the score, the engine's log and the PDF's tempo, the change's words (null: no change at all), and facts
// read from the result in the page (a function of the parsed document) checked against what the clean-up must do.
const cases = [];

// dropInserts: voice + piano; systems m1–2, m3–4, the box (m5: narrow, 4/4 restated, the voice silent and
// without width — its clef the piano's next system's), then m6–7 where the piano has no clef of its own.
{
  const v = (k, sys) => m(k, (k === 1 ? head(2, 4, 4, clef('G', 2)) : '') + n('C5', 8, { type: 'whole', lyric: sung(k) }), { width: 400, system: sys });
  const pno = (k, sys) => m(k, (k === 1 ? head(2, 4, 4, clef('F', 4)) : '') + n('C3', 8, { type: 'whole' }), { width: 400, system: sys });
  cases.push({
    name: 'dropInserts: a boxed fill at the foot of a page',
    xml: score([
      { id: 'P1', name: 'Voice', measures: [v(1, false), v(2), v(3, true), v(4), m(5, n(null, 8, { rest: true }), { system: true }), v(6, true), v(7)] },
      { id: 'P2', name: 'Piano', measures: [pno(1, false), pno(2), pno(3, true), pno(4), m(5, attrs(`<time><beats>4</beats><beat-type>4</beat-type></time>${clef('G', 2)}`) + n('E4', 2, { type: 'quarter' }) + n('G4', 2, { type: 'quarter' }) + n('C5', 4, { type: 'half' }), { width: 300, system: true }), pno(6, true), pno(7)] },
    ]),
    words: /inserted boxes .*dropped: m5 \(1 measures\)/,
    facts: (doc) => ({
      numbers: [...doc.querySelectorAll('part')].map((p) => [...p.querySelectorAll(':scope > measure')].map((x) => x.getAttribute('number')).join(',')),
      clef6: (() => { const c = doc.querySelector('part#P2 > measure[number="6"] > attributes > clef'); return c ? c.querySelector('sign').textContent + c.querySelector('line').textContent : null; })(),
    }),
    expect: (f) => [
      [f.numbers.every((x) => x === '1,2,3,4,6,7'), `the box's measure gone from both parts (${f.numbers.join(' | ')})`],
      [f.clef6 === 'G2', `the clef written only in the box carried to the next measure (${f.clef6})`],
    ],
  });
}

// The stray 8va: a voice in treble clef, read 8va on one system of four (a coda sign above the clef).
{
  const sys = (k, c) => m(k, (k === 1 ? head(2, 4, 4, c) : attrs(c)) + n('E5', 4, { type: 'half', lyric: sung(k) }) + n('G5', 4, { type: 'half', lyric: sung(k + 10) }), { system: k > 1 });
  cases.push({
    name: 'stray 8va: a coda sign read as the 8',
    xml: score([{ id: 'P1', name: 'Voice', measures: [sys(1, clef('G', 2)), sys(2, clef('G', 2)), sys(3, clef('G', 2, 1)), sys(4, clef('G', 2))] }]),
    words: /P1: 1 G2 8va clef \(m3\) among plain ones: 2 notes moved down an octave/,
    facts: (doc) => [...doc.querySelectorAll('measure')].map((x) => ({ oct: x.querySelector('clef clef-octave-change')?.textContent ?? '0', notes: [...x.querySelectorAll('note pitch')].map((p) => p.textContent).join(' ') })),
    expect: (f) => [
      [f[2].oct === '0' && f[2].notes === 'E4 G4', `m3: the 8 gone, its notes down an octave (${JSON.stringify(f[2])})`],
      [[0, 1, 3].every((i) => f[i].notes === 'E5 G5' && f[i].oct === '0'), 'the plain systems untouched'],
    ],
  });
}

// unifyOctaveClefs: a low voice in bass clef 8vb, the 8 found on two systems of four.
{
  const sys = (k, c) => m(k, (k === 1 ? head(2, 4, 4, c) : attrs(c)) + n('C4', 4, { type: 'half', lyric: sung(k) }) + n('G3', 4, { type: 'half', lyric: sung(k + 10) }), { system: k > 1 });
  cases.push({
    name: 'unifyOctaveClefs: an 8vb clef found on some systems',
    xml: score([{ id: 'P1', name: 'Hades', measures: [sys(1, clef('F', 4, -1)), sys(2, clef('F', 4)), sys(3, clef('F', 4, -1)), sys(4, clef('F', 4))] }]),
    words: /P1: 2 F4 clefs without the 8 \(2 have it\): 4 notes moved down an octave/,
    facts: (doc) => [...doc.querySelectorAll('measure')].map((x) => ({ oct: x.querySelector('clef clef-octave-change')?.textContent ?? '0', notes: [...x.querySelectorAll('note pitch')].map((p) => p.textContent).join(' ') })),
    expect: (f) => [
      [f.every((x) => x.oct === '-1'), `every bass clef 8vb (${f.map((x) => x.oct).join(',')})`],
      [f[1].notes === 'C3 G2' && f[3].notes === 'C3 G2', `the plain systems' notes down an octave (${f[1].notes} / ${f[3].notes})`],
      [f[0].notes === 'C4 G3' && f[2].notes === 'C4 G3', 'the systems that had the 8 untouched'],
    ],
  });
}

// refrainLines: a voice in 4/4, four quarters a bar 200 wide; each bar's lines as [number, default-y] (tenths
// above the staff's top line: −80 the top line, −105 mid-height, −130 the bottom). The engine numbers a system's
// lines top down, so with a line at mid-height in it the two stacked verses come out 1 and 3 and that line 2.
{
  const TOP = [1, -80], MID = [2, -105], LOW = [3, -130];
  const bar = (k, lines, o = {}) => m(k, (k === 1 ? head(1, 4, 4, clef('G', 2)) : '') +
    ['G4', 'A4', 'B4', 'C5'].map((p, j) => n(p, 1, { type: 'quarter', x: 20 + 45 * j, lyric: lines.map(([v, y]) => [v, `${['ta', 'ko', 'mi', 're'][j]}${k}${v}`, y]) })).join(''), { width: 200, system: o.system });
  const facts = (doc) => [...doc.querySelectorAll('measure')].map((x) => [...new Set([...x.querySelectorAll('lyric')].map((l) => l.getAttribute('number')))].sort().join(',')).join(' | ');
  cases.push({
    name: 'refrainLines: a line on its own between the stacked verses',
    xml: score([{ id: 'P1', name: 'Voice', measures: [bar(1, [TOP, LOW]), bar(2, [TOP, LOW]), bar(3, [MID])] }]),
    words: /refrain lines between stacked verses → verse 1: P1 m3 \(2, 4\)$/,
    facts,
    expect: (f) => [[f === '1,3 | 1,3 | 1', `bar 3's line is verse 1, bars 1–2 untouched (${f})`]],
  });
  cases.push({
    name: 'refrainLines: a mid-height line that overlaps the stacked ones',
    xml: score([{ id: 'P1', name: 'Voice', measures: [bar(1, [TOP, LOW]), bar(2, [TOP, MID, LOW]), bar(3, [MID])] }]),
    words: null,
    facts,
    expect: (f) => [[f === '1,3 | 1,2,3 | 2', `verse 2 stays (${f})`]],
  });
  cases.push({
    name: 'refrainLines: a line with no line below it',
    xml: score([{ id: 'P1', name: 'Voice', measures: [bar(1, [TOP]), bar(2, [TOP]), bar(3, [MID])] }]),
    words: null,
    facts,
    expect: (f) => [[f === '1 | 1 | 2', `verse 2 stays (${f})`]],
  });
  cases.push({
    name: 'refrainLines: the stacked lines in the system before',
    xml: score([{ id: 'P1', name: 'Voice', measures: [bar(1, [TOP, LOW]), bar(2, [TOP, LOW]), bar(3, [MID], { system: true })] }]),
    words: null,
    facts,
    expect: (f) => [[f === '1,3 | 1,3 | 2', `verse 2 stays (${f})`]],
  });
}

// foldSparseVerses: 20 syllables of verse 1; a lyric line read a bit low came out as verse 2 on two notes —
// one with no verse-1 syllable (moved into verse 1), one under a verse-1 syllable (dropped).
{
  const notes = [];
  for (let k = 0; k < 20; k++) notes.push(n('A4', 2, { type: 'quarter', lyric: k === 7 ? [[1, 'gen'], [2, 'tly']] : [[1, `w${k}`]] }));
  notes.splice(12, 0, n('B4', 2, { type: 'quarter', lyric: [[2, 'See']] }));
  notes.push(n('A4', 2, { type: 'quarter' }), n('A4', 2, { type: 'quarter' }), n('A4', 2, { type: 'quarter' })); // (whole bars)
  const bars = [];
  for (let i = 0; i < notes.length; i += 4) bars.push(m(i / 4 + 1, (i ? '' : head(2, 4, 4, clef('G', 2))) + notes.slice(i, i + 4).join(''), { system: i > 0 && i % 8 === 0 }));
  cases.push({
    name: 'foldSparseVerses: a lyric line read low',
    xml: score([{ id: 'P1', name: 'Voice', measures: bars }]),
    words: /lyric lines 2 \(2 syllables\): 1 moved into verse 1, 1 dropped/,
    facts: (doc) => ({
      v2: doc.querySelectorAll('lyric[number="2"]').length,
      see: [...doc.querySelectorAll('note')].find((x) => x.querySelector('pitch step')?.textContent === 'B')?.querySelector('lyric')?.getAttribute('number'),
      gen: [...doc.querySelectorAll('lyric')].filter((l) => /gen|tly/.test(l.textContent)).map((l) => l.querySelector('text').textContent).join(','),
    }),
    expect: (f) => [
      [f.v2 === 0, `no verse 2 left (${f.v2})`],
      [f.see === '1', `the syllable with no verse-1 one moved into verse 1 (${f.see})`],
      [f.gen === 'gen', `the one under a verse-1 syllable dropped (${f.gen})`],
    ],
  });
}

// restoreTempo: no tempo in the score; the engine's log line for a mark whose note symbol OCR missed.
{
  const bars = [m(1, head(2, 4, 4, clef('G', 2)) + n('G4', 8, { type: 'whole', lyric: sung(1) })), m(2, n('C5', 8, { type: 'whole', lyric: sung(2) }))];
  const facts = (doc) => {
    const d = doc.querySelector('measure[number="1"] > direction');
    return { n: doc.querySelectorAll('sound[tempo]').length, tempo: d?.querySelector('sound')?.getAttribute('tempo'), unit: d?.querySelector('beat-unit')?.textContent, dot: !!d?.querySelector('beat-unit-dot'), per: d?.querySelector('per-minute')?.textContent, beforeNote: !!d && d.nextElementSibling?.nodeName === 'note' };
  };
  cases.push({
    name: 'restoreTempo: a tempo only in the log line',
    xml: score([{ id: 'P1', name: 'Voice', measures: bars }]),
    log: ['WARN  [song] MetronomeInter | No beat unit in metronome line "With seductive menace, = 133"'],
    words: /tempo ♩ = 133 restored from the engine log/,
    facts,
    expect: (f) => [[f.n === 1 && f.tempo === '133' && f.unit === 'quarter' && !f.dot && f.per === '133' && f.beforeNote, `♩ = 133 in the first measure, before its note (${JSON.stringify(f)})`]],
  });
  // The PDF's own text: Piano Man's "𝅗𝅥. = 58" in 3/4 → ♩ = 174.
  const bars34 = [m(1, head(2, 3, 4, clef('G', 2)) + n('G4', 6, { type: 'half', dot: true, lyric: sung(1) })), m(2, n('C5', 6, { type: 'half', dot: true, lyric: sung(2) }))];
  cases.push({
    name: "restoreTempo: a tempo only in the PDF's text",
    xml: score([{ id: 'P1', name: 'Voice', measures: bars34 }]),
    tempo: { bpm: 58, unit: 'half', dotted: true },
    words: /tempo 𝅗𝅥\. = 58 restored from the PDF's text/,
    facts,
    expect: (f) => [[f.n === 1 && f.tempo === '174' && f.unit === 'half' && f.dot && f.per === '58', `𝅗𝅥. = 58 → <sound tempo="174"> (${JSON.stringify(f)})`]],
  });
}

// shiftedVerses (the Russian romance): a system whose lines came out verse 2 and 3 — a line of marks above them
// took number 1 — is numbered from 1, the systems around it untouched; a "syllable" with no letter goes first.
{
  const bar = (k, lines, sys) => m(k, (k === 1 ? head(2, 4, 4, clef('G', 2)) : '') + n('C5', 8, { type: 'whole', lyric: lines.map(([v, t]) => [v, t]) }), { system: sys });
  const nums = (doc) => [...doc.querySelectorAll('measure')].map((x) => [...x.querySelectorAll('lyric')].map((l) => `${l.getAttribute('number')}:${l.querySelector('text').textContent}`).join(',')).join(' | ');
  cases.push({
    name: 'shiftedVerses: a system numbered from 2',
    xml: score([{ id: 'P1', name: 'Voice', measures: [bar(1, [[1, 'la'], [2, 'lo']]), bar(2, [[2, 'li'], [3, 'lu']], true), bar(3, [[1, 'ma'], [2, 'mo']], true)] }]),
    words: /numbered from 1 in their system: P1 m2–2 \(2… → 1…\)/,
    facts: nums,
    expect: (f) => [[f === '1:la,2:lo | 1:li,2:lu | 1:ma,2:mo', `bar 2's verses 1 and 2 (${f})`]],
  });
  cases.push({
    name: 'shiftedVerses: a mark read as a syllable',
    xml: score([{ id: 'P1', name: 'Voice', measures: [bar(1, [[1, 'la'], [2, 'lo']]), bar(2, [[1, '‚'], [2, 'li']], true), bar(3, [[1, 'ma'], [2, 'mo']], true)] }]),
    words: /lyric marks with no letter dropped: 1/,
    facts: nums,
    expect: (f) => [[f === '1:la,2:lo | 2:li | 1:ma,2:mo', `the mark gone, a lone verse-2 line left as it is (${f})`]],
  });
}

// cyrillicLyrics: Russian lyrics as the OCR reads them — capitals, Latin twins, a sharp before a syllable.
{
  const W = [['Бе', 'begin'], ['ЛОЙ', 'end'], ['а', 'single'], ['ка', 'begin'], ['ЦИ', 'middle'], ['И', 'end'], ['НОЧЬ', 'single'], ['дУ', 'begin'],
    ['шис', 'end'], ['#весь', 'single'], ['И', 'single'], ['не', 'begin'], ['ВТ0', 'middle'], ['ри', 'end'], ['ма.', 'single'], ['НОЧЬ', 'single'], ['Ka', 'begin'], ['КО', 'end'], ['3', 'begin'], ['тих', 'end']];
  const bars = W.map(([t, syl], k) => m(k + 1, (k === 0 ? head(2, 4, 4, clef('G', 2)) : '') + n('C5', 8, { type: 'whole', lyric: [[1, t, null, syl]] })));
  cases.push({
    name: 'cyrillicLyrics: capitals, twins, marks',
    xml: score([{ id: 'P1', name: 'Голос', measures: bars }]),
    words: /Russian lyrics: \d+ syllables tidied/,
    facts: (doc) => [...doc.querySelectorAll('lyric text')].map((t) => t.textContent).join(' '),
    expect: (f) => [[f === 'Бе лой а ка ци и ночь ду шис весь и не вто ри ма. Ночь Ка ко э тих', `as printed (${f})`]],
  });
  cases.push({
    name: 'cyrillicLyrics: English lyrics untouched',
    xml: score([{ id: 'P1', name: 'Voice', measures: ['I', 'SAW', 'HER', 'Ko', 'Ma'].map((t, k) => m(k + 1, (k === 0 ? head(2, 4, 4, clef('G', 2)) : '') + n('C5', 8, { type: 'whole', lyric: [[1, t]] }))) }]),
    words: null,
    facts: (doc) => [...doc.querySelectorAll('lyric text')].map((t) => t.textContent).join(' '),
    expect: (f) => [[f === 'I SAW HER Ko Ma', `as read (${f})`]],
  });
}

// chordWords: chord names the Russian OCR read as words (Cyrillic С for C, т for m, 6 for G) become <harmony>.
{
  const dir = (w) => `<direction placement="above"><direction-type><words>${w}</words></direction-type></direction>`;
  const bars = [['Сm7'], ['67'], ['СшБ'], ['Не спеша']].map(([w], k) => m(k + 1, (k === 0 ? head(2, 4, 4, clef('G', 2)) : '') + dir(w) + n('C5', 8, { type: 'whole', lyric: sung(k) })));
  cases.push({
    name: 'chordWords: chord names read as words',
    xml: score([{ id: 'P1', name: 'Voice', measures: bars }]),
    words: /chord names read as words: Сm7→Cm7, 67→G7, СшБ→Cm6/,
    facts: (doc) => ({ h: [...doc.querySelectorAll('harmony')].map((h) => h.querySelector('root-step').textContent + ':' + h.querySelector('kind').textContent).join(' '), w: [...doc.querySelectorAll('words')].map((w) => w.textContent).join(' ') }),
    expect: (f) => [[f.h === 'C:minor-seventh G:dominant C:minor-sixth', `harmonies (${f.h})`], [f.w === 'Не спеша', `the tempo words stay (${f.w})`]],
  });
}

// keyboardClefs: a piano's misread clefs — an alto C clef at a system's start (the treble before it), a bass clef with
// an 8 below at a system's start, after the other staff's notes in the file (the bass before it), an F clef on line 3
// mid-bar (a change: to treble) — become plain clefs, their notes moved.
{
  const A = (inner) => attrs(inner);
  const c2 = (num, sign, line, oct = 0) => `<clef number="${num}"><sign>${sign}</sign><line>${line}</line>${oct ? `<clef-octave-change>${oct}</clef-octave-change>` : ''}</clef>`;
  const pno = [
    m(1, A(`<divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves>${c2(1, 'G', 2)}${c2(2, 'F', 4)}`) + n('E4', 8, { type: 'whole', staff: 1 }) + '<backup><duration>8</duration></backup>' + n('G2', 8, { type: 'whole', staff: 2 })),
    m(2, A(c2(1, 'C', 3)) + n('F3', 8, { type: 'whole', staff: 1 }) + '<backup><duration>8</duration></backup>' + n('G2', 8, { type: 'whole', staff: 2 }), { system: true }),
    m(3, n('F3', 8, { type: 'whole', staff: 1 }) + '<backup><duration>8</duration></backup>' + A(c2(2, 'F', 4, -1)) + n('G1', 8, { type: 'whole', staff: 2 }), { system: true }),
    m(4, n('F3', 8, { type: 'whole', staff: 1 }) + '<backup><duration>8</duration></backup>' + n('G2', 4, { type: 'half', staff: 2 }) + A(c2(2, 'F', 3)) + n('B2', 4, { type: 'half', staff: 2 }), { system: true }),
  ];
  cases.push({
    name: 'keyboardClefs: a piano\'s misread clefs',
    xml: score([{ id: 'P1', name: 'Piano', measures: pno }]),
    words: /keyboard clefs: P1 m2 staff 1 C3 → G2; P1 m3 staff 2 F48vb → F4; P1 m4 staff 2 F3 → G2; \(6 notes moved\)/,
    facts: (doc) => [...doc.querySelectorAll('measure')].map((x) => [...x.children].map((c) => c.nodeName === 'note' ? c.querySelector('step').textContent + c.querySelector('octave').textContent : c.nodeName === 'attributes' ? [...c.querySelectorAll('clef')].map((k) => k.querySelector('sign').textContent + k.querySelector('line').textContent + (k.querySelector('clef-octave-change') ? '8' : '')).join('') : '').filter(Boolean).join(' ')).join(' | '),
    expect: (f) => [[f === 'G2F4 E4 G2 | G2 E4 G2 | E4 F4 G2 | E4 G3 G2 E4', `clefs and notes (${f})`]],
  });
  // …and a voice's C clef (a tenor part) stays.
  cases.push({
    name: 'keyboardClefs: a one-staff part\'s C clef stays',
    xml: score([{ id: 'P1', name: 'Tenor', measures: [m(1, head(2, 4, 4, clef('C', 4)) + n('D3', 8, { type: 'whole' }))] }]),
    words: null,
    facts: (doc) => doc.querySelector('clef sign').textContent + doc.querySelector('clef line').textContent,
    expect: (f) => [[f === 'C4', `the tenor clef (${f})`]],
  });
}

// unifyKeySignatures: one staff of three writing a key mid-system (the piano's right hand's ♭ ♮ at a bar's start read
// as "1 flat") isn't a key change: the voice and the left hand aren't given it.
{
  const keyed = (k, f, body, sys) => m(k, attrs(`${k === 1 ? '<divisions>2</divisions>' : ''}${f}${k === 1 ? '<time><beats>4</beats><beat-type>4</beat-type></time>' : ''}`) + body, { system: sys });
  const voice = [1, 2, 3].map((k) => keyed(k, k === 1 ? `<key><fifths>-3</fifths></key>${clef('G', 2)}` : '', `<note><pitch><step>E</step><alter>-1</alter><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type><lyric number="1"><syllabic>single</syllabic><text>la${k}</text></lyric></note>`));
  const pn = (k, key, sys) => keyed(k, key + (k === 1 ? '<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef>' : ''),
    `<note><pitch><step>A</step>${key.includes('-1') ? '' : '<alter>-1</alter>'}<octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type><staff>1</staff></note><backup><duration>8</duration></backup><note><pitch><step>E</step><alter>-1</alter><octave>3</octave></pitch><duration>8</duration><voice>5</voice><type>whole</type><staff>2</staff></note>`, sys);
  cases.push({
    name: 'unifyKeySignatures: a lone mid-system key on one staff of three',
    xml: score([{ id: 'P1', name: 'Voice', measures: voice }, { id: 'P2', name: 'Piano', measures: [pn(1, '<key><fifths>-3</fifths></key>'), pn(2, '<key number="1"><fifths>-1</fifths></key>'), pn(3, '')] }]),
    words: /key signature 3 flats/,
    facts: (doc) => ({ keys: [...doc.querySelectorAll('key fifths')].map((f) => f.textContent).join(','), a: [...doc.querySelectorAll('part#P2 measure[number="2"] note')][0].querySelector('alter')?.textContent }),
    expect: (f) => [[!f.keys.includes('-1'), `no 1-flat key left (${f.keys})`], [f.a === '-1', `the right hand's A is A♭ again (${f.a})`]],
  });
}

// markTupletGroups: an eighth-note triplet the engine timed (3:2) but left without <tuplet> marks.
{
  const tri = (p, k) => n(p, 2, { type: 'eighth', tm: [3, 2], lyric: sung(k) });
  const bars = [
    m(1, head(6, 2, 4, clef('G', 2)) + tri('C5', 1) + tri('D5', 2) + tri('E5', 3) + n('F5', 6, { type: 'quarter', lyric: sung(4) })),
    m(2, n('G5', 12, { type: 'half', lyric: sung(5) })),
  ];
  cases.push({
    name: 'markTupletGroups: unmarked triplets',
    xml: score([{ id: 'P1', name: 'Voice', measures: bars }]),
    words: /P1: tuplet marks added \(m1\)/,
    facts: (doc) => [...doc.querySelectorAll('measure[number="1"] > note')].map((x) => [...x.querySelectorAll('notations > tuplet')].map((t) => t.getAttribute('type')).join('') || '-'),
    expect: (f) => [[f.join(' ') === 'start - stop -', `the triplet's first and last note marked (${f.join(' ')})`]],
  });
}

// The rhythm clean-ups of Killing Me Softly's piano (Dec 3): raw notes, as the engine writes them.
{
  // note(pitch | null for a rest, duration, { x, v (voice), st (staff), type, dots, chord, beams: [[n, kind]], extra })
  const nt = (pt, d, o = {}) => `<note default-x="${o.x}">${o.chord ? '<chord/>' : ''}${pt ? `<pitch><step>${pt[0]}</step>${pt[1] === '#' ? '<alter>1</alter>' : ''}<octave>${pt.slice(-1)}</octave></pitch>` : '<rest/>'}` +
    `<duration>${d}</duration><voice>${o.v || 1}</voice><type>${o.type}</type>${'<dot/>'.repeat(o.dots || 0)}<staff>${o.st || 1}</staff>` +
    `${(o.beams || []).map(([k, t]) => `<beam number="${k}">${t}</beam>`).join('')}</note>`;
  const bk = (d) => `<backup><duration>${d}</duration></backup>`;
  const fw = (d, v, st) => `<forward><duration>${d}</duration><voice>${v}</voice><staff>${st}</staff></forward>`;
  const piano = (body) => score([{ id: 'P1', name: 'Piano', measures: [
    m(1, attrs('<divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves>' + clef('G', 2) + clef('F', 4).replace('<clef>', '<clef number="2">')) + body)] }]);
  // each staff's notes as "onset:pitch:duration", in time order (voices ignored), rests as R
  const facts = (doc) => {
    const out = { 1: [], 2: [] };
    let t = 0, last = 0;
    for (const el of doc.querySelector('measure').children) {
      const d = Number(el.querySelector(':scope > duration')?.textContent || 0);
      if (el.nodeName === 'backup') t -= d;
      else if (el.nodeName === 'forward') t += d;
      else if (el.nodeName === 'note') {
        const on = el.querySelector(':scope > chord') ? last : t;
        if (!el.querySelector(':scope > chord')) { last = t; t += d; }
        const p = el.querySelector('pitch');
        out[el.querySelector('staff')?.textContent || '1'].push([on, p ? p.querySelector('step').textContent + (p.querySelector('alter') ? '#' : '') + p.querySelector('octave').textContent : 'R', d]);
      }
    }
    for (const k of [1, 2]) out[k] = out[k].sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1)).map((x) => x.join(':')).join(' ');
    return out;
  };
  const C5 = nt('C5', 16, { x: 20, type: 'whole' }) + bk(16);
  cases.push({
    name: 'doubleDotFigures: a 16th read as an eighth, the rest in a voice of its own',
    xml: piano(C5 + nt('A2', 7, { x: 19, v: 5, st: 2, type: 'quarter', dots: 2 }) + nt('A2', 2, { x: 122, v: 5, st: 2, type: 'eighth' }) +
      nt('A2', 4, { x: 219, v: 5, st: 2, type: 'quarter' }) + bk(13) + fw(8, 6, 2) + nt('A2', 4, { x: 155, v: 6, st: 2, type: 'quarter' }) + bk(12)),
    words: /P1: double-dotted figures \(m1\)/, facts,
    expect: (f) => [[f[2] === '0:A2:7 7:A2:1 8:A2:4 12:A2:4', `the figure ♩.. 𝅘𝅥𝅯 ♩ ♩ (${f[2]})`], [f[1] === '0:C5:16', 'the other staff untouched']],
  });
  cases.push({
    name: 'doubleDotFigures: the 16th a flagless quarter, its flag a rest beside it',
    xml: piano(C5 + nt('D2', 7, { x: 19, v: 5, st: 2, type: 'quarter', dots: 2 }) + nt(null, 4, { x: 204, v: 5, st: 2, type: 'quarter' }) + bk(11) +
      fw(7, 6, 2) + nt('D2', 4, { x: 191, v: 6, st: 2, type: 'quarter' }) + bk(11) + fw(8, 7, 2) + nt('D2', 8, { x: 224, v: 7, st: 2, type: 'half' }) + bk(16)),
    words: /P1: double-dotted figures \(m1\)/, facts,
    expect: (f) => [[f[2] === '0:D2:7 7:D2:1 8:D2:8', `♩.. 𝅘𝅥𝅯 𝅗𝅥, no rest (${f[2]})`]],
  });
  cases.push({
    name: 'sharedHeadOverruns: the upper voice\'s last note lost its flag',
    xml: piano(nt(null, 8, { x: 19, type: 'half' }) + nt('A3', 2, { x: 154, type: 'eighth' }) + nt('A3', 4, { x: 209, type: 'quarter' }) + nt('B3', 4, { x: 319, type: 'quarter' }) + bk(18) +
      nt('F3', 8, { x: 20, v: 2, type: 'half' }) + nt('F3', 2, { x: 154, v: 2, type: 'eighth' }) + nt('F3', 4, { x: 209, v: 2, type: 'quarter' }) + nt('G#3', 2, { x: 319, v: 2, type: 'eighth' }) + bk(16) +
      nt('C2', 16, { x: 20, v: 5, st: 2, type: 'whole' })),
    words: /P1: notes past the barline given their chord's length \(m1\)/, facts,
    expect: (f) => [[f[1].includes('14:B3:2') && !f[1].includes('14:B3:4'), `B3 an eighth (${f[1]})`]],
  });
  cases.push({
    name: 'orphanBeamEnds: two voices\' last stems joined, the chord ending both beams',
    xml: piano(nt('C5', 8, { x: 20, type: 'half' }) + nt('A4', 2, { x: 174, type: 'eighth', beams: [[1, 'begin']] }) + nt('A4', 2, { x: 232, type: 'eighth', beams: [[1, 'continue']] }) +
      nt('A4', 2, { x: 291, type: 'eighth', beams: [[1, 'continue']] }) + nt('G4', 1, { x: 364, type: '16th', beams: [[1, 'end'], [2, 'end']] }) +
      nt('A4', 1, { x: 350, chord: true, type: '16th', beams: [[1, 'end'], [2, 'end']] }) + bk(15) + nt('C2', 16, { x: 20, v: 5, st: 2, type: 'whole' })),
    words: /P1: a beam ended that never began \(m1\)/, facts,
    expect: (f) => [[f[1] === '0:C5:8 8:A4:2 10:A4:2 12:A4:2 14:A4:2 14:G4:2', `the last chord an eighth (${f[1]})`]],
  });
  cases.push({
    name: 'misplacedDots: a dot that puts the next chord after its column',
    xml: piano([75, 134, 179, 225, 291, 337, 383, 429].map((x) => nt('G4', 2, { x, type: 'eighth' })).join('') + bk(16) +
      nt('B3', 6, { x: 74, v: 2, type: 'quarter', dots: 1 }) + nt('B3', 3, { x: 225, v: 2, type: 'eighth', dots: 1 }) + nt('B3', 6, { x: 291, v: 2, type: 'quarter', dots: 1 }) + bk(15) +
      nt('C2', 16, { x: 20, v: 5, st: 2, type: 'whole' })),
    words: /P1: dots that put a note after its column taken off \(m1\)/, facts,
    expect: (f) => [[f[1].includes('6:B3:2') && f[1].includes('8:B3:6'), `B3 at 2½ an eighth, the next at 3 (${f[1]})`]],
  });
  cases.push({
    name: 'strayRests: a voice of one 16th rest after a gap',
    xml: piano(nt('C5', 16, { x: 20, type: 'whole' }) + bk(16) + fw(14, 3, 1) + nt(null, 1, { x: 415, v: 3, type: '16th' }) + bk(15) + nt('C2', 16, { x: 20, v: 5, st: 2, type: 'whole' })),
    words: /P1: stray rests dropped \(m1\)/, facts,
    expect: (f) => [[f[1] === '0:C5:16', `the rest gone (${f[1]})`]],
  });
  cases.push({
    name: 'strayRests: a second voice\'s rest under the first\'s stays',
    xml: piano(nt(null, 4, { x: 75, type: 'quarter' }) + nt('E4', 12, { x: 174, type: 'half', dots: 1 }) + bk(16) + nt(null, 2, { x: 75, v: 2, type: '16th' }) + bk(2) + nt('C2', 16, { x: 20, v: 5, st: 2, type: 'whole' })),
    words: null, facts,
    expect: (f) => [[f[1].split(' ').length === 3, `both rests kept (${f[1]})`]],
  });
}

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + 'tools.html');
  for (const c of cases) {
    const r = await p.evaluate(async ({ xml, log, tempo, facts }) => {
      const { fixOmrScore } = await import(new URL('omr/fixscore.js?fixcases', location.href).href);
      const a = fixOmrScore(xml, log, { tempo });
      const again = fixOmrScore(a.xml, log, { tempo });
      const doc = new DOMParser().parseFromString(a.xml, 'application/xml');
      return { changes: a.changes, again: again.changes, same: again.xml === a.xml, facts: new Function('doc', `return (${facts})(doc)`)(doc), parsed: !doc.querySelector('parsererror') };
    }, { xml: c.xml, log: c.log || [], tempo: c.tempo || null, facts: c.facts.toString() });
    if (c.words) ok(r.parsed && r.changes.length === 1 && c.words.test(r.changes[0]), `${c.name}: the one change — ${JSON.stringify(r.changes)}`);
    else ok(r.parsed && !r.changes.length, `${c.name}: no change${r.changes.length ? ` — ${JSON.stringify(r.changes)}` : ''}`);
    for (const [cond, what] of c.expect(r.facts)) ok(cond, `${c.name}: ${what}`);
    ok(!r.again.length && r.same, `${c.name}: a second run changes nothing${r.again.length ? ` (${JSON.stringify(r.again)})` : ''}`);
  }
  ok(!errs.length, `no page errors ${errs.join(' | ')}`);
  await b.close();
  done();
})().catch(fail);
