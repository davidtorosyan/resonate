// Compose (v146): composer.js in node — the notes' text, bars, ties, words, the source kept in the
// MusicXML, and spelling for the keyboard. The page (edit mode in the Score): compose.cjs.
import C from './lib/check.cjs';
import { parsePart, parseLyrics, buildScore, readSource, pitchText, tokenize, splitToken, stateAfter, partEvents, partText, setLength, padParts, dropBar, syllableIndex, lyricsText, restsBetween, placeEvent, eventAt, insertAt, removeRange, resize, fillersOf, isFill } from '../public/composer.js';
const { ok, done } = C;
const nm = (e) => e.notes.map((n) => n.step + (n.alter > 0 ? '#' : n.alter < 0 ? 'b' : '') + n.octave).join('+');
{
  const { events, errors } = parsePart('C D E F G A B C', { octave: 4 });
  ok(events.map(nm).join(' ') === 'C4 D4 E4 F4 G4 A4 B4 C5', 'the octave nearest the note before: a scale climbs');
  ok(!errors.length && events.every((e) => e.dur === 24), 'quarters by default');
}
{
  const { events } = parsePart('G4h. Aq Be. Cs B3w', { octave: 4 });
  ok(events.map((e) => e.dur).join(',') === '72,24,18,6,96', 'lengths and dots: h. q e. s w');
  ok(nm(events[3]) === 'C5' && nm(events[4]) === 'B3', 'an octave written wins');
}
{
  const { events } = parsePart('F B Bn F#', { octave: 4, fifths: -1 });
  ok(events.map(nm).join(' ') === 'F4 Bb4 B4 F#4', 'the key alters an unmarked note; n and # change it');
}
{
  const { events, errors } = parsePart('[C4 E G]h~ [C E G]q | r zz', { octave: 4 });
  ok(nm(events[0]) === 'C4+E4+G4' && events[0].tie && events[2].kind === 'bar' && events[3].kind === 'rest', 'chord, tie, bar, rest');
  ok(errors.length === 1 && errors[0].text === 'zz', 'a token not read is reported');
}
{
  const l = parseLyrics('A-ma-zing grace_ how');
  ok(l.map((x) => (x ? x.text + ':' + x.syllabic[0] : '_')).join(' ') === 'A:b ma:m zing:e grace:s _ how:s', 'words: syllables, held');
}
{
  const src = { title: 'T & "x"', tempo: 100, time: '3/4', fifths: 2, voice: 'D4q E F# | Ah.~ Ah.', lyrics: 'one two three four', rh: '[D4 F# A]h.', lh: 'D3h.' };
  const r = buildScore(src);
  ok(!r.errors.length && r.bars === 3, 'three bars of 3/4');
  ok(JSON.stringify(readSource(r.xml)) === JSON.stringify({ v: 1, title: 'T & "x"', tempo: 100, time: '3/4', fifths: 2, mode: 'major', voice: src.voice, lyrics: src.lyrics, rh: src.rh, lh: src.lh }), 'the text kept in the MusicXML, read back');
  ok((r.xml.match(/<lyric /g) || []).length === 4, 'four words on the first four notes (the tied A one)');
  ok(/<per-minute>100<\/per-minute>/.test(r.xml) && /<sound tempo="100"\/>/.test(r.xml), 'the tempo');
  ok((r.xml.match(/<accidental>/g) || []).length === 0, 'no accidentals for notes in the key');
  ok(r.notes.find((n) => n.part === 'voice' && n.midi === 69)?.dur > 2.3, 'the tied A sounds once, for both bars');
}
{
  const r = buildScore({ voice: 'C4w~ Cw', time: '4/4' });
  ok(/<tie type="start"\/>/.test(r.xml) && /<tie type="stop"\/>/.test(r.xml), 'a tie written');
  const s = buildScore({ voice: 'C4h. Dh', time: '4/4' });
  ok(s.bars === 2 && (s.xml.match(/<tie type="start"\/>/g) || []).length === 1, 'a note over the bar line: split and tied');
  const b = buildScore({ voice: 'C4e D E F | G' });
  ok((b.xml.match(/<beam number="1">begin<\/beam>/g) || []).length === 2, 'eighths beamed by the beat');
  ok(/<rest/.test(b.xml) && b.bars === 2, 'a bar line fills the bar');
}
{
  ok(pitchText(61, 7 * 4 + 0, 0).text === 'C#' && pitchText(61, 28, -3).text === 'Db', 'a black key spelled for the key');
  ok(pitchText(71, 7 * 4 + 5, -1).text === 'Bn', 'a natural against the key');
  ok(pitchText(48, 7 * 4 + 4, 0).text === 'C3', 'an octave only where nearest would miss it');
  ok(tokenize('C D | [E G]h').map((t) => t.text).join(',') === 'C,D,|,[E G]h', 'tokens');
  ok(splitToken('F#4q.~').head === 'F#4' && splitToken('F#4q.~').tail === 'q.~' && splitToken('[C E]h').tail === 'h', 'a token split into pitch and length');
  ok(stateAfter('C4 Dh', { octave: 4 }).dur === 48, 'the length in effect after a text');
}
// v147: the editor's events — whole bars kept
{
  const o = { octave: 4, fifths: 0 };
  const P = { voice: [], rh: partEvents('C', o), lh: [] };
  padParts(P, 96, 24, 2);
  ok(partText(P.voice, o, 96) === 'x x x x | x x x x' && partText(P.rh, o, 96) === 'C x x x | x x x x', 'empty parts: bars of a rest a beat, every part as long');
  const v = partEvents('C D E F | G', o);
  setLength(v, 0, 12, 24);
  ok(partText(v, o, 96) === 'Ce x Dq E F | G', 'shorter: a rest fills the rest of it');
  setLength(v, 0, 48, 24);
  ok(partText(v, o, 96) === 'Ch Eq F | G', 'longer: it takes what follows');
  const w = partEvents('C D E F', o); setLength(w, 0, 36, 24);
  ok(partText(w, o, 96) === 'Cq. De Eq F', 'longer by half a note: the next one shortened from its start');
  const pr = partEvents('C D x x | G', o); setLength(pr, 0, 48, 24, 96);
  ok(partText(pr, o, 96) === 'Ch Dq x | G', 'longer over a note with rests after it: the note moves right');
  const pr2 = partEvents('C D E x | G', o); setLength(pr2, 0, 48, 24, 96);
  ok(partText(pr2, o, 96) === 'Ch Dq E | G', 'one rest at the end of the bar: both notes move right');
  const pr4 = partEvents('C D E F | G', o); setLength(pr4, 0, 48, 24, 96);
  ok(partText(pr4, o, 96) === 'Ch Eq F | G', 'no rests to take: it takes what follows');
  const pr3 = partEvents('Ce xe Dq x x', o); setLength(pr3, 0, 48, 24, 96);
  ok(partText(pr3, o, 96) === 'Ch Dq x', 'the rest after it first, then the note moves');
  ok(restsBetween(12, 60, 24).map((e) => e.dur).join(',') === '12,24,12', 'rests on the beats');
  const six = partEvents('[C E G]h.', o); padParts({ a: six }, 72, 36, 2);
  ok(partText(six, o, 72) === '[C E G]h. | xq. x', 'a chord, and 6/8 rests a dotted quarter');
  const Q = { a: partEvents('C D E F | G A B C', o) }; dropBar(Q, 96);
  ok(partText(Q.a, o, 96) === 'C D E F', 'the last bar dropped');
  const t = partEvents('C~ C D r E', o);
  ok([0, 1, 2, 3, 4].map((i) => syllableIndex(t, i)).join(',') === '0,,1,,2', 'a syllable a note, not a tied one or a rest');
  ok(lyricsText(parseLyrics('A-ma-zing grace_ how sweet')) === 'A-ma-zing grace_ how sweet' && parseLyrics('A-').at(-1).syllabic === 'begin' && lyricsText(parseLyrics('A-')) === 'A-', 'words written back as they were read, a word going on kept');
  ok(partText(partEvents('C D', { octave: 4, fifths: 0 }).map((e) => ({ ...e, dur: 60 })), o, 96) === 'Ch~ Ce Dh~ De', 'a length with no letter: tied written values');
}
{
  // drag and drop (v162): placeEvent
  const o = { octave: 4, fifths: 0 }, E = (t) => partEvents(t, o), T = (e) => partText(e, o, 96);
  const G = (d) => ({ kind: 'note', notes: E('G')[0].notes, dur: d, tie: false });
  let e = E('C D E F');
  ok(placeEvent(e, G(48), 12, 24) === 1 && T(e) === 'Ce G4h xe Fq', 'a half over the middle: the note it cuts keeps its start, the one it runs into leaves a rest');
  e = E('C xh xq');
  ok(placeEvent(e, G(24), 48, 24, 0) === 2 && T(e) === 'x x G x', 'moved: a rest where it was, it lands on the rest');
  e = E('Cw');
  ok(placeEvent(e, G(12), 36, 24) === 1 && T(e) === 'Cq. G4e xq x', 'into a whole note: cut, the rest after by the beat');
  e = E('C~ C D E');
  placeEvent(e, G(24), 24, 24);
  ok(T(e) === 'C G4 D E' && !e[0].tie, 'a tie into what was replaced goes');
  ok(eventAt(E('Ch D E'), 30) === 0 && eventAt(E('Ch D E'), 48) === 1, 'eventAt: the event covering a time');
}
{
  // v166: notes as objects — the background's rests (x) written over, everything else moved
  const o = { octave: 4, fifths: 0 }, E = (t) => partEvents(t, o), T = (e) => partText(e, o, 96);
  ok(isFill(E('x')[0]) && !isFill(E('r')[0]) && T(E('C r x')) === 'C r x', 'x: a filler rest, kept apart from a rest put there');
  let e = E('C D E x');
  ok(insertAt(e, E('G'), 24, 24) === 1 && T(e) === 'C G4 D E', 'put in among notes: they move right into the filler');
  e = E('C x x x');
  insertAt(e, E('Gh'), 48, 24);
  ok(T(e) === 'C x G4h', 'on the background: written over');
  e = E('C D E F | x x x x');
  insertAt(e, E('G'), 24, 24);
  ok(T(e) === 'C G4 D E | F x x x', 'the notes after it cross the bar line');
  e = E('C D r x');
  insertAt(e, E('G'), 30, 24);
  ok(T(e) === 'C G4 D r', 'inside a note: before it when in its first half; a rest put there moves too');
  e = E('C D E x');
  const r = removeRange(e, 0, 0, 24);
  ok(T(e) === 'D E x x' && r.map(72) === 48 && r.map(96) === 96, 'taken out: the run after closes up behind it');
  e = E('C D x x');
  resize(e, 0, 48, 24);
  ok(T(e) === 'Ch Dq x', 'longer: what follows moves right');
  resize(e, 0, 12, 24);
  ok(T(e) === 'Ce Dq xe xq x', 'shorter: what follows moves left');
  ok(fillersOf('C r rh r.~ | r Cr') === 'C x xh x.~ | x Cr', 'a song from before: its rests become the background');
}
done();
