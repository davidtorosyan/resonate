// Corrections (v161, public/corrections.js applyItems): bars an assistant corrected put into a song,
// stale ones found, a broken one refused. node corrcases.mjs
import { applyItems, norm } from "../public/corrections.js";
let bad = 0;
const check = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); if (!c) bad++; };
const bar = (n, step) => `<measure number="${n}"><note><pitch><step>${step}</step><octave>4</octave></pitch><duration>4</duration></note></measure>`;
const xml = `<score-partwise><part-list/><part id="P1">${bar(1, "C")}\n  ${bar(2, "D")}${bar(3, "E")}</part><part id="P2">${bar(1, "F")}${bar(2, "G")}${bar(3, "A")}</part></score-partwise>`;
let r = applyItems(xml, [{ id: "a", part: "P1", measure: "2", xml: bar(2, "B"), was: bar(2, "D") }]);
check(r.xml.includes(bar(2, "B")) && !r.xml.includes(bar(2, "D")) && r.xml.includes(bar(2, "G")), "P1 bar 2 replaced, P2's untouched");
check(r.applied.length === 1 && !r.applied[0].stale, "applied, not stale");
r = applyItems(xml, [{ id: "a", part: "P2", measure: "3", xml: bar(3, "B"), was: bar(3, "G") }]);
check(r.applied[0]?.stale === true && r.xml.includes(bar(3, "B")), "a bar that changed since: still applied, stale");
r = applyItems(xml, [{ id: "a", part: "", measure: "1", xml: bar(1, "G"), was: null }]);
check(r.xml.startsWith(`<score-partwise><part-list/><part id="P1">${bar(1, "G")}`), "no part: the first part's");
r = applyItems(xml, [{ id: "a", part: "P1", measure: "9", xml: bar(9, "G") }]);
check(r.xml === xml && r.missing.length === 1, "a bar the song doesn't have: missing, nothing changed");
check(norm("<a>\n  <b/>\n</a>") === norm("<a><b/></a>"), "whitespace between tags doesn't count");
check(applyItems(xml, []).xml === xml, "none: as stored");
process.exit(bad ? 1 : 0);
