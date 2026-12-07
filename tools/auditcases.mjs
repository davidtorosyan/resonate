// An audit's state across interrupted and incomplete runs (supabase/functions/mcp/audit.ts, v190): the
// scenarios of the reliability request relayed by the owner (2026-12-07) — a correction and then a stop,
// a partial batch, another assistant resuming, an unsure bar, skipping ahead, retries, the file changing,
// an edit outside an audit, a v1 row. The rule under all of them: a bar not named in audit_complete is
// never reported as reviewed.
// Run: node --experimental-strip-types --no-warnings auditcases.mjs
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "supabase", "functions", "mcp");
const A = await import(path.join(DIR, "audit.ts"));
let fails = 0;
const check = (ok, msg) => { if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${msg}`); };

const NUM = Array.from({ length: 12 }, (_, i) => String(i + 1));
const SHA = "sha-1";
let t = 0;
const now = () => new Date(Date.UTC(2026, 11, 7, 12, 0, t++)).toISOString();
const open = (a, o = {}) => A.openBatch(a, NUM, o.sha ?? SHA, { by: o.by ?? "ChatGPT", id: o.id ?? `b${t}`, now: now(), size: o.size, from: o.from });
const done = (a, batch, results, o = {}) => A.complete(a, { batch, results, abandon: o.abandon, corrections: new Set(o.corr || []), sha: o.sha ?? SHA, now: now(), by: o.by ?? "ChatGPT", numbers: NUM });
// (the stored row through JSON, as the server keeps it)
const store = (a) => A.load(JSON.parse(JSON.stringify(a)), SHA);

// 1 Fresh: the first batch is bars 1–4; nothing reviewed yet.
let a = A.load(null, SHA);
let o = open(a, { id: "b1" });
check(!o.resumed && o.batch.measures.join() === "1,2,3,4", "a fresh audit opens bars 1–4");
a = store(o.audit);
check(A.progress(a, NUM, SHA).reviewed === 0, "opening a batch reviews nothing");

// 2 A correction, then the assistant stops: the batch stays open, the bar isn't reviewed.
a = store(A.noteCorrection(a, "2", now()).audit);
check(a.batch?.corrected.join() === "2", "a correction in the batch is noted on it");
let p = A.progress(a, NUM, SHA);
check(p.reviewed === 0 && p.corrected === 0, "corrected but not completed: not reviewed, not counted as corrected");
let nc = A.nextCall(a, "song", NUM, SHA);
check(nc.audit_pending === true && nc.active_batch.id === "b1" && /audit_complete .*batch: "b1".*measure: "2", status: "corrected"/.test(nc.next_action), "next_action: the exact audit_complete call, bar 2 as corrected");

// 3 Another assistant resumes: it gets the same batch, not a new one.
o = open(a, { by: "Claude", id: "zz" });
check(o.resumed && o.batch.id === "b1" && o.batch.by === "ChatGPT" && o.batch.corrected.join() === "2", "another assistant gets the open batch back (with its correction)");

// 4 Moving on without recording: a new batch can't open, a wrong batch id is refused.
o = open(a, { from: "9", id: "b9" });
check(o.resumed && o.batch.id === "b1", "asking for bars 9… while b1 is open hands back b1");
let r = done(a, "b9", [{ measure: "9", status: "ok" }]);
check(r.error && /isn't the open one/.test(r.error), "completing a batch that isn't open is refused");

// 5 Validation: nothing is recorded when any result is wrong.
r = done(a, "b1", [{ measure: "1", status: "ok" }, { measure: "7", status: "ok" }]);
check(r.error && /isn't in this batch/.test(r.error), "a bar outside the batch is refused");
r = done(a, "b1", [{ measure: "1", status: "unsure" }]);
check(r.error && /needs a note/.test(r.error), "unsure without a note is refused");
r = done(a, "b1", [{ measure: "3", status: "corrected" }], { corr: ["2"] });
check(r.error && /no correction of it/.test(r.error), "corrected with no correction kept is refused");
r = done(a, "b1", [{ measure: "1", status: "fine" }]);
check(r.error && /status/.test(r.error), "an unknown status is refused");
r = done(a, "b1", "ok");
check(r.error && /list/.test(r.error), "results that aren't a list are refused");
check(a.batch?.id === "b1" && A.progress(a, NUM, SHA).reviewed === 0, "after refusals: still open, nothing reviewed");

// 6 Partial completion: 1 ok, 2 corrected, 3 unsure, 4 not reviewed.
r = done(a, "b1", [{ measure: "1", status: "ok" }, { measure: 2, status: "corrected" }, { measure: "3", status: "unsure", part: "P2", note: "smudged: E♭ or E?" }, { measure: "4", status: "not_reviewed" }], { corr: ["2"] });
check(!r.error && r.result.recorded === 3 && r.result.still_to_review.join() === "4", "partial: 3 recorded, bar 4 still to review");
a = store(r.audit);
p = A.progress(a, NUM, SHA);
check(p.verified === 1 && p.corrected === 1 && p.unsure === 1 && p.reviewed === 3 && p.not_reviewed === 9, "progress: 1 ok, 1 corrected, 1 unsure, 9 left");
check(p.unresolved.length === 1 && p.unresolved[0].measure === "3" && p.unresolved[0].part === "P2", "the unsure bar is listed with its part and note");
check(!a.batch, "the batch is closed");

// 7 A retried completion answers the same, changes nothing.
const before = JSON.stringify(a.checks);
let r2 = done(a, "b1", [{ measure: "1", status: "ok" }]);
check(!r2.error && r2.result.repeated && r2.result.recorded === 3 && JSON.stringify(r2.audit.checks) === before, "the same batch again: the first answer, nothing changed");

// 8 The next batch starts at the bar left out (4), and stops at a reviewed stretch? — 4…7.
o = open(a, { id: "b2" });
check(o.batch.measures.join() === "4,5,6,7", "the next batch: 4–7 (the skipped bar first)");
a = store(o.audit);

// 9 The bars left out, or no results at all, never count as reviewed; abandon closes with nothing.
r = done(a, "b2", [], {});
check(!r.error && r.result.recorded === 0 && r.result.still_to_review.length === 4, "an empty list: nothing recorded, all 4 still to review");
a = store(r.audit);
o = open(a, { id: "b3", size: 2 });
check(o.batch.measures.join() === "4,5", "size 2: bars 4–5");
a = store(o.audit);
r = done(a, "b3", null, { abandon: true });
check(!r.error && r.result.abandoned && r.result.recorded === 0, "abandon: closed, nothing recorded");
a = store(r.audit);
check(A.progress(a, NUM, SHA).reviewed === 3, "still 3 reviewed");

// 10 A correction made in the batch but not named: a warning, and the bar stays to review.
o = open(a, { id: "b4" });
a = store(A.noteCorrection(store(o.audit), "5", now()).audit);
r = done(a, "b4", [{ measure: "4", status: "ok" }], { corr: ["2", "5"] });
check(!r.error && /Corrected in this batch but not recorded: 5/.test(r.result.warning || ""), "corrected but not named: warned, stays to review");
a = store(r.audit);
check(A.stateOf(a, "5", SHA) === "not_reviewed" && A.stateOf(a, "4", SHA) === "ok", "bar 5 not reviewed, bar 4 ok");

// 11 The file changes: every check reads recheck, nothing counts as verified; the next batch rechecks.
const SHA2 = "sha-2";
p = A.progress(a, NUM, SHA2);
check(p.reviewed === 0 && p.recheck === 4 && p.verified === 0, "a new file: 0 reviewed, 4 to recheck");
o = A.openBatch(a, NUM, SHA2, { by: "ChatGPT", id: "b5", now: now() });
check(o.batch.measures.join() === "5,6,7,8", "the next batch moves on from the last bar recorded (4): 5–8 (1–4 to recheck come round again)");
// …and a batch opened on the old file, completed after it changed: recorded, but as recheck.
o = open(a, { id: "b6", from: "8" });
a = store(o.audit);
r = A.complete(a, { batch: "b6", results: [{ measure: "8", status: "ok" }], corrections: new Set(), sha: SHA2, now: now(), by: "ChatGPT", numbers: NUM });
check(!r.error && /file changed/.test(r.result.warning_file || "") && A.stateOf(r.audit, "8", SHA2) === "recheck", "completed after the file changed: bar 8 reads recheck");

// 12 An edit outside an audit: a checked bar goes back to recheck; an unchecked one stays unchecked.
const e = A.noteCorrection(a, "1", now());
check(!e.inBatch && A.stateOf(e.audit, "1", SHA) === "recheck", "edit outside an audit: checked bar 1 → recheck");
const e2 = A.noteCorrection(a, "12", now());
check(!e2.inBatch && A.stateOf(e2.audit, "12", SHA) === "not_reviewed", "edit outside an audit: unchecked bar 12 stays not reviewed");

// 12b A checked bar corrected again inside a later batch and left not_reviewed: recheck, not ok.
{
  let q = A.load(null, SHA);
  let ob = A.openBatch(q, NUM, SHA, { by: "x", id: "q1", now: now(), size: 1 });
  q = store(A.complete(store(ob.audit), { batch: "q1", results: [{ measure: "1", status: "ok" }], corrections: new Set(), sha: SHA, now: now(), by: "x", numbers: NUM }).audit);
  ob = A.openBatch(q, NUM, SHA, { by: "x", id: "q2", now: now(), from: "1", size: 1 });
  // (bar 1 is reviewed: from 1 the next unreviewed is 2 — open a batch over 1 by rechecking it first)
  q = store(A.noteCorrection(q, "1", now()).audit);
  check(A.stateOf(q, "1", SHA) === "recheck", "a checked bar corrected again reads recheck");
  ob = A.openBatch(q, NUM, SHA, { by: "x", id: "q3", now: now(), size: 1, from: "1" });
  check(ob.batch.measures.join() === "1", "…and is reviewed again");
  q = store(A.noteCorrection(store(ob.audit), "1", now()).audit);
  const rr = A.complete(q, { batch: "q3", results: [{ measure: "1", status: "not_reviewed" }], corrections: new Set(["1"]), sha: SHA, now: now(), by: "x", numbers: NUM });
  check(A.stateOf(rr.audit, "1", SHA) === "recheck", "corrected in the batch, left not_reviewed: still recheck, never ok");
}

// 13 A v1 row (2026-12-07.2) reads as v2 on the current file.
const v1 = A.load({ v: 1, checked: ["1", "2", "3"], unsure: [{ measure: "3", note: "faint" }], at: "2026-12-07T09:00:00Z" }, SHA);
check(A.stateOf(v1, "1", SHA) === "ok" && A.stateOf(v1, "3", SHA) === "unsure" && A.stateOf(v1, "4", SHA) === "not_reviewed" && !v1.batch, "v1 row: 1–2 ok, 3 unsure, 4 not reviewed, no batch");

// 14 To the end: every bar reviewed → no batch, done.
let z = A.load(null, SHA), n = 0;
for (;;) {
  const ob = A.openBatch(z, NUM, SHA, { by: "x", id: `z${n++}`, now: now(), size: 5 });
  if (!ob.batch) break;
  const rr = A.complete(store(ob.audit), { batch: ob.batch.id, results: ob.batch.measures.map((m) => ({ measure: m, status: "ok" })), corrections: new Set(), sha: SHA, now: now(), by: "x", numbers: NUM });
  z = store(rr.audit);
  if (n > 10) break;
}
const pz = A.progress(z, NUM, SHA);
check(pz.complete && pz.verified === 12 && n === 4, `the whole song in batches of 5 (3 batches + the empty answer: ${n})`);
check(/scope is reviewed/.test(A.nextCall(z, "song", NUM, SHA).next_action) && A.task(z, NUM, SHA).complete === true, "next_action at the end: confirm, then report");

// 15 The done list stays small.
check(z.done.length <= A.DONE_KEEP, `completed batches kept: ${z.done.length} ≤ ${A.DONE_KEEP}`);

// 16 Part by part (2026-12-07.4: bar 48 called corrected after its lyrics were fixed, the piano's right hand
// missing and its left hand wrong). A song of three parts.
{
  const PARTS = [{ id: "P1", name: "Voice" }, { id: "P2", name: "Piano" }, { id: "P3", name: "Bass" }];
  const opn = (q, id, o = {}) => A.openBatch(q, NUM, SHA, { by: "x", id, now: now(), size: o.size ?? 2, from: o.from, parts: PARTS });
  const fin = (q, id, results, corr = []) => A.complete(q, { batch: id, results, corrections: new Set(corr), sha: SHA, now: now(), by: "x", numbers: NUM, parts: PARTS });
  let q = A.load(null, SHA);
  let ob = opn(q, "p1");
  check(ob.batch.measures.join() === "1,2", "parts: a batch of 1–2");
  q = store(A.noteCorrection(store(ob.audit), "1", now(), "P1").audit);
  check(q.batch.correctedParts.join() === "1|P1", "a correction notes its part on the batch");
  let nca = A.nextCall(q, "song", NUM, SHA, 4, PARTS).next_action;
  check(/parts: \[\{part: "P1", status: "…"\}, \{part: "P2"/.test(nca) && !/status: "ok"/.test(nca), "next_action asks a status per part, prefilling none as ok");
  let rr = fin(q, "p1", [{ measure: "1", status: "corrected" }], ["1", "1|P1"]);
  check(rr.error && /give parts/.test(rr.error) && /P2 “Piano”/.test(rr.error), "a bar-level status on a song of several parts is refused");
  rr = fin(q, "p1", [{ measure: "1", status: "corrected", parts: [{ part: "Voice", status: "corrected" }] }], ["1", "1|P1"]);
  check(rr.error && /parts make it “partial”/.test(rr.error), "corrected with one part named: refused as partial, not corrected");
  rr = fin(q, "p1", [{ measure: "1", parts: [{ part: "P1", status: "ok" }] }], ["1", "1|P1"]);
  check(rr.error && /corrected it in this batch/.test(rr.error), "a part corrected in this batch can't be called ok");
  rr = fin(q, "p1", [{ measure: "1", parts: [{ part: "P2", status: "error" }] }], ["1", "1|P1"]);
  check(rr.error && /needs a note/.test(rr.error), "error needs a note");
  rr = fin(q, "p1", [{ measure: "2", parts: [{ part: "P2", status: "corrected" }] }], ["1", "1|P1"]);
  check(rr.error && /no correction of this part/.test(rr.error), "corrected needs a correction of that part");
  // the bar-48 case done right: the lyrics fixed, the right hand missing, the left hand not looked at
  rr = fin(q, "p1", [{ measure: "1", parts: [{ part: "P1", status: "corrected" }, { part: "P2", status: "error", note: "right hand missing" }] }, { measure: "2", status: "not_reviewed" }], ["1", "1|P1"]);
  check(!rr.error && rr.result.partial?.[0]?.measure === "1" && rr.result.still_to_review.join() === "1,2", "partly corrected: recorded as partial, still to review");
  q = store(rr.audit);
  check(A.stateOf(q, "1", SHA, PARTS) === "partial" && A.stateOf(q, "1", SHA) !== "ok", "bar 1 reads partial");
  let pp = A.progress(q, NUM, SHA, PARTS);
  check(pp.reviewed === 0 && pp.partial === 1 && pp.corrected === 0 && pp.partial_bars[0].parts_left.map((x) => `${x.part}:${x.left}`).join() === "P2:error,P3:not_reviewed", "progress: partial, P2 error and P3 left; not counted as corrected");
  // the next batch takes bar 1 again; only its parts left need naming
  check(opn(q, "p2x").batch.measures.join() === "2,3", "the partial bar waits: the audit moves on (2–3)");
  ob = opn(q, "p2", { from: "1" });
  check(ob.batch.measures.join() === "1,2", "asked from bar 1: the partial bar comes up again");
  q = store(ob.audit);
  nca = A.nextCall(q, "song", NUM, SHA, 4, PARTS).next_action;
  check(/measure: "1", parts: \[\{part: "P2", status: "…"\}, \{part: "P3", status: "…"\}\]/.test(nca), "next_action names only the parts left of bar 1");
  q = store(A.noteCorrection(q, "1", now(), "P2").audit);
  rr = fin(q, "p2", [{ measure: "1", parts: [{ part: "P2", status: "corrected" }, { part: "P3", status: "ok" }] }, { measure: "2", parts: PARTS.map((p) => ({ part: p.id, status: "ok" })) }], ["1", "1|P1", "1|P2"]);
  check(!rr.error && A.stateOf(rr.audit, "1", SHA, PARTS) === "corrected" && A.stateOf(rr.audit, "2", SHA, PARTS) === "ok", "every part done: bar 1 corrected, bar 2 ok");
  q = store(rr.audit);
  // a later correction of one part undoes that part's check only
  const ec = A.noteCorrection(q, "2", now(), "P3");
  check(A.stateOf(ec.audit, "2", SHA, PARTS) === "partial" && A.partsLeft(ec.audit, "2", PARTS).map((x) => `${x.part}:${x.left}`).join() === "P3:edited since", "a part edited outside an audit: the bar is partial, that part to recheck");
  // a bar-level check from before (no parts) reads recheck on a song of several parts
  const old = A.load({ v: 2, checks: { "5": { st: "corrected", sha: SHA, at: "x" } }, batch: null, done: [] }, SHA);
  check(A.stateOf(old, "5", SHA, PARTS) === "recheck" && A.stateOf(old, "5", SHA, [PARTS[0]]) === "corrected", "an older bar-level check: recheck with several parts, kept with one");
  // one part: a bar-level status is that part's
  q = A.load(null, SHA);
  ob = A.openBatch(q, NUM, SHA, { by: "x", id: "s1", now: now(), size: 1, parts: [PARTS[0]] });
  rr = A.complete(store(ob.audit), { batch: "s1", results: [{ measure: "1", status: "ok" }], corrections: new Set(), sha: SHA, now: now(), by: "x", numbers: NUM, parts: [PARTS[0]] });
  check(!rr.error && A.stateOf(rr.audit, "1", SHA, [PARTS[0]]) === "ok", "one part: a bar-level ok is recorded");
}

// 17 Whole-song runs (2026-12-07.5: an assistant stopped after a few bars though complete was false).
{
  const N20 = Array.from({ length: 20 }, (_, i) => String(i + 1));
  const ENDS = new Set(["4", "9", "12", "16", "20"]); // the print's line ends
  const op = (q, id, o = {}) => A.openBatch(q, N20, SHA, { by: "x", id, now: now(), size: o.size, from: o.from, ends: ENDS });
  const fi = (q, id, res) => A.complete(q, { batch: id, results: res, corrections: new Set(), sha: SHA, now: now(), by: "x", numbers: N20 });
  let q = A.load(null, SHA);
  let ob = op(q, "w1");
  check(ob.batch.measures.join() === "1,2,3,4", "a batch ends at a line end (1–4)");
  let tk = A.task(ob.audit, N20, SHA);
  check(tk.complete === false && /NOT finished: 20 bars/.test(tk.instruction) && /without stopping or asking/.test(tk.instruction) && /tell the user exactly what stopped you/.test(tk.instruction), "the task block: not finished, go on, say what stopped you");
  check(/whole song/.test(tk.scope), "scope: the whole song");
  q = store(fi(store(ob.audit), "w1", ["1", "2", "3"].map((m) => ({ measure: m, status: "ok" })).concat([{ measure: "4", status: "unsure", note: "smudged" }])).audit);
  ob = op(q, "w2");
  check(ob.batch.measures.join() === "5,6,7,8,9", "the next: to the next line end (5–9)");
  // a bar left not_reviewed: the audit moves on, it comes back on the next pass
  q = store(fi(store(ob.audit), "w2", [{ measure: "5", status: "ok" }, { measure: "6", status: "not_reviewed" }, { measure: "7", status: "ok" }, { measure: "8", status: "ok" }, { measure: "9", status: "ok" }]).audit);
  check(op(q, "w3").batch.measures.join() === "10,11,12", "a skipped bar doesn't hold the audit back (10–12)");
  check(op(q, "w3", { size: 2 }).batch.measures.join() === "10,11", "a size asked: no line alignment");
  // a long line: at most 6
  const ob6 = A.openBatch(A.load(null, SHA), N20, SHA, { by: "x", id: "L", now: now(), ends: new Set(["20"]) });
  check(ob6.batch.measures.length === 6, "a long line: 6 bars a batch");
  // to the end: the skipped bar after the rest, task complete
  let n = 0;
  for (;;) {
    const o2 = op(q, `e${n++}`);
    if (!o2.batch || n > 12) break;
    q = store(fi(store(o2.audit), o2.batch.id, o2.batch.measures.map((m) => ({ measure: m, status: "ok" }))).audit);
  }
  check(A.task(q, N20, SHA).complete === true && A.stateOf(q, "6", SHA) === "ok", `the whole song to the end, bar 6 on the next pass (${n} batches)`);
  // a scope: bars 5–12 only
  let sc = A.setScope(A.load(null, SHA), N20, "5", "12");
  check(A.progress(sc, N20, SHA).bars === 8 && /bars 5–12/.test(A.task(sc, N20, SHA).scope), "a scope 5–12: 8 bars");
  check(op(sc, "s1").batch.measures.join() === "5,6,7,8,9", "…its first batch starts at 5");
  check(A.setScope(sc, N20, null, null).scope === null && A.setScope(sc, N20, "99", "3").error, "whole song again; a wrong bar refused");
  // partial bars wait for the end pass
  const P2 = [{ id: "P1", name: "Voice" }, { id: "P2", name: "Piano" }];
  let pq = A.load(null, SHA);
  let po = A.openBatch(pq, N20, SHA, { by: "x", id: "pp", now: now(), parts: P2, ends: ENDS });
  pq = store(A.complete(store(po.audit), { batch: "pp", results: po.batch.measures.map((m) => ({ measure: m, parts: [{ part: "P1", status: "ok" }, { part: "P2", status: m === "2" ? "error" : "ok", ...(m === "2" ? { note: "x" } : {}) }] })), corrections: new Set(), sha: SHA, now: now(), by: "x", numbers: N20, parts: P2 }).audit);
  check(A.openBatch(pq, N20, SHA, { by: "x", id: "pq", now: now(), parts: P2, ends: ENDS }).batch.measures[0] === "5", "a partial bar (2) doesn't come back before the bars not seen");
  const only = A.load({ v: 2, checks: Object.fromEntries(N20.filter((m) => m !== "2").map((m) => [m, { st: "ok", sha: SHA, at: "x", parts: { P1: { st: "ok", at: "x" }, P2: { st: "ok", at: "x" } } }])), batch: null, done: [], cursor: "20" }, SHA);
  only.checks["2"] = pq.checks["2"];
  check(A.openBatch(only, N20, SHA, { by: "x", id: "pr", now: now(), parts: P2, ends: ENDS }).batch.measures.join() === "2", "…it comes back once everything else is reviewed");
}

console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
