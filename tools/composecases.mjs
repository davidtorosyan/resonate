// Compose (v146): composer.js in node — the notes' text, bars, ties, words, the source kept in the
// MusicXML, and spelling for the keyboard. The page (edit mode in the Score): compose.cjs.
import C from './lib/check.cjs';
import { parsePart, parseLyrics, buildScore, readSource, pitchText, tokenize, splitToken, stateAfter } from '../public/composer.js';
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
done();
