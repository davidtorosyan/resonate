// An audit's state (v190; a request relayed by the owner, 2026-12-07: an assistant applied a correction
// and stopped without recording what it had looked at, so the next one couldn't tell which bars were
// checked). The audit goes in batches the server keeps (public.score_audit): read_resonate audit_batch
// opens one — or hands back the one still open, to whoever asks — and control_resonate audit_complete
// closes it with a disposition per bar. Only a bar named there counts as reviewed: fetching a bar, or
// correcting it, is not proof it was checked. A check is tied to the song's file as it was (`sha`): the
// file converted again, or a bar edited outside an audit since, reads as "recheck", never as verified.
//
// Part by part (2026-12-07.4; the owner: an assistant fixed a bar's lyrics and called the bar corrected
// while its piano's right hand was missing and its left hand wrong). On a song of several parts a bar is
// recorded per part — ok, corrected, unsure, error (seen, not fixed) or not_reviewed, each part covering
// all of its staves and voices — and the bar's state is derived from them: ok / corrected / unsure only
// when every part is; any part not reviewed, edited since, or with an error left makes it "partial",
// which stays to review (only the parts left need naming next time). A measure-level status alone is
// refused there; a correction never stands in for a check, of its part or of the bar.
//
// Whole-song audits run to the end (2026-12-07.5; the owner: ChatGPT stopped after a few bars though
// the answer said complete: false). A batch is a unit of work, not of the task: the audit keeps its
// requested scope (the whole song unless bars were named), a cursor (the next bar after the last batch,
// so a hard bar never comes back ahead of the bars not yet seen — partial bars wait for the end pass),
// batches cut at the print's line ends (whole pictures, none sent twice), and every answer carries a
// `task` block: done or not over the scope, and what to do now. audit_complete hands the next batch back
// in the same answer.
//
// Pure — no imports, no I/O (resonate.ts does the reading and writing): node tests it (tools/auditcases.mjs).

type Json = Record<string, unknown>;
export type Status = "ok" | "corrected" | "unsure";
export type PartStatus = "ok" | "corrected" | "unsure" | "error" | "not_reviewed";
export type PartCheck = { st: PartStatus; at: string; by?: string; note?: string; edited?: string };
export type Check = { st: Status | "partial"; sha: string | null; at: string; by?: string; part?: string; note?: string; edited?: string; parts?: Record<string, PartCheck> };
export type Batch = { id: string; measures: string[]; sha: string | null; opened: string; by: string; corrected: string[]; correctedParts?: string[] };
export type PartRef = { id: string; name: string };
export type Done = { id: string; at: string; result: Json };
export type Scope = { from: string; to: string };
export type Audit = { v: 2; checks: Record<string, Check>; batch: Batch | null; done: Done[]; at?: string; scope?: Scope | null; cursor?: string | null };
export type Result = { measure: string; status: string; part?: string; note?: string };

export const SIZE = 4, SIZE_MAX = 8, DONE_KEEP = 8;
export const DISPOSITIONS = ["ok", "corrected", "unsure", "not_reviewed"] as const;
export const PART_STATUSES = ["ok", "corrected", "unsure", "error", "not_reviewed"] as const;

// The stored row's data, whatever its version. v1 (2026-12-07.2: { checked, unsure }) kept no file
// version: its checks are taken as made on the file as it is now (they're hours old at most).
export function load(d: unknown, sha: string | null): Audit {
  const o = (d && typeof d === "object" ? d : {}) as Json;
  if (o.v === 2) {
    const checks = o.checks && typeof o.checks === "object" ? { ...(o.checks as Record<string, Check>) } : {};
    const batch = o.batch && typeof o.batch === "object" ? o.batch as Batch : null;
    const sc = o.scope as Scope | null | undefined;
    return { v: 2, checks, batch, done: Array.isArray(o.done) ? o.done as Done[] : [], at: o.at as string | undefined,
      scope: sc && typeof sc.from === "string" && typeof sc.to === "string" ? { from: sc.from, to: sc.to } : null,
      cursor: typeof o.cursor === "string" ? o.cursor : null };
  }
  const checks: Record<string, Check> = {};
  const at = typeof o.at === "string" ? o.at : new Date(0).toISOString();
  for (const m of Array.isArray(o.checked) ? o.checked as string[] : []) checks[String(m)] = { st: "ok", sha, at };
  for (const u of Array.isArray(o.unsure) ? o.unsure as Json[] : []) {
    checks[String(u.measure)] = { st: "unsure", sha, at, ...(u.part ? { part: String(u.part) } : {}), note: String(u.note ?? "unsure") };
  }
  return { v: 2, checks, batch: null, done: [], at: o.at as string | undefined };
}

// A bar's state now: reviewed (ok / corrected / unsure, on this file), recheck (reviewed on another
// version of the file, or edited since), or not reviewed.
// With the song's parts (`parts`), a bar is judged part by part: "partial" = some parts reviewed, others
// not (or edited since, or an error found and not fixed).
export type BarState = Status | "partial" | "recheck" | "not_reviewed";
// Each part's state in a bar's check: its status, or not_reviewed (none, or edited since).
export function partStates(c: Check | undefined, parts: PartRef[]): { part: string; name: string; st: PartStatus; note?: string; edited?: boolean }[] {
  return parts.map((p) => {
    const pc = c?.parts?.[p.id];
    if (!pc) return { part: p.id, name: p.name, st: "not_reviewed" as PartStatus };
    if (pc.edited) return { part: p.id, name: p.name, st: "not_reviewed" as PartStatus, edited: true };
    return { part: p.id, name: p.name, st: pc.st, ...(pc.note ? { note: pc.note } : {}) };
  });
}
// The bar's state from its parts'.
export function derive(sts: PartStatus[]): BarState {
  if (!sts.length || sts.every((x) => x === "not_reviewed")) return "recheck";
  if (sts.some((x) => x === "not_reviewed" || x === "error")) return "partial";
  if (sts.includes("unsure")) return "unsure";
  if (sts.includes("corrected")) return "corrected";
  return "ok";
}
export function stateOf(a: Audit, m: string, sha: string | null, parts?: PartRef[] | null): BarState {
  const c = a.checks[m];
  if (!c) return "not_reviewed";
  if ((c.sha ?? null) !== (sha ?? null)) return "recheck";
  if (!parts?.length || (!c.parts && parts.length === 1)) return c.edited ? "recheck" : c.st === "partial" ? "recheck" : c.st;
  // (a check from before part-by-part audits, on a song of several parts: it may have looked at one part only)
  if (!c.parts) return "recheck";
  return derive(partStates(c, parts).map((x) => x.st));
}
const reviewed = (s: BarState) => s === "ok" || s === "corrected" || s === "unsure";
// What's left of a bar: the parts not reviewed (or edited since), and errors found but not fixed.
export function partsLeft(a: Audit, m: string, parts: PartRef[]) {
  return partStates(a.checks[m], parts).filter((x) => x.st === "not_reviewed" || x.st === "error")
    .map((x) => ({ part: x.part, ...(x.name && x.name !== x.part ? { name: x.name } : {}), left: x.st === "error" ? "error" : x.edited ? "edited since" : "not_reviewed", ...(x.note ? { note: x.note } : {}) }));
}

// The runs of bars in a set, as "12–18, 40, 52–60".
export function runs(numbers: string[], keep: (m: string) => boolean, cap = 40): string[] {
  const out: string[] = [];
  let start = -1;
  for (let i = 0; i <= numbers.length; i++) {
    const on = i < numbers.length && keep(numbers[i]);
    if (on && start < 0) start = i;
    if (!on && start >= 0) { out.push(start === i - 1 ? numbers[start] : `${numbers[start]}–${numbers[i - 1]}`); start = -1; }
  }
  return out.slice(0, cap);
}

// The bars the audit covers: its scope (bars the user named), else the whole song.
export function inScope(a: Audit, numbers: string[]): string[] {
  if (!a.scope) return numbers;
  const i = numbers.indexOf(a.scope.from), j = numbers.indexOf(a.scope.to, Math.max(0, i));
  return i < 0 || j < 0 ? numbers : numbers.slice(i, j + 1);
}
export function scopeLabel(a: Audit, numbers: string[]): string {
  const ns = inScope(a, numbers);
  return a.scope && ns !== numbers ? `bars ${ns[0]}–${ns[ns.length - 1]}` : `the whole song (bars ${numbers[0]}–${numbers[numbers.length - 1]})`;
}
// Set the scope: bars from–to, or the whole song (null). → the audit, or an error.
export function setScope(a: Audit, numbers: string[], from: string | null, to: string | null): Audit | { error: string } {
  if (from == null && to == null) return { ...a, scope: null };
  const f = from ?? numbers[0], t = to ?? numbers[numbers.length - 1];
  let i = numbers.indexOf(f), j = numbers.indexOf(t);
  if (i < 0) return { error: `No measure numbered “${f}”.` };
  if (j < 0) return { error: `No measure numbered “${t}”.` };
  if (j < i) [i, j] = [j, i];
  return i === 0 && j === numbers.length - 1 ? { ...a, scope: null, cursor: null } : { ...a, scope: { from: numbers[i], to: numbers[j] }, cursor: null };
}

export function progress(a: Audit, all: string[], sha: string | null, parts?: PartRef[] | null) {
  const numbers = inScope(a, all);
  const by: Record<BarState, string[]> = { ok: [], corrected: [], unsure: [], partial: [], recheck: [], not_reviewed: [] };
  for (const m of numbers) by[stateOf(a, m, sha, parts)].push(m);
  const left = by.recheck.length + by.not_reviewed.length + by.partial.length;
  const multi = !!parts?.length && (parts.length > 1 || numbers.some((m) => a.checks[m]?.parts));
  const unsureOf = (m: string) => multi
    ? partStates(a.checks[m], parts!).filter((x) => x.st === "unsure").map((x) => ({ measure: m, part: x.part, note: x.note || "" }))
    : [{ measure: m, ...(a.checks[m].part ? { part: a.checks[m].part } : {}), note: a.checks[m].note || "" }];
  return {
    bars: numbers.length,
    reviewed: numbers.length - left,
    verified: by.ok.length, corrected: by.corrected.length, unsure: by.unsure.length,
    partial: by.partial.length, recheck: by.recheck.length, not_reviewed: by.not_reviewed.length,
    left_to_review: runs(numbers, (m) => !reviewed(stateOf(a, m, sha, parts))),
    unresolved: by.unsure.flatMap(unsureOf),
    ...(by.partial.length ? { partial_bars: by.partial.slice(0, 40).map((m) => ({ measure: m, parts_left: partsLeft(a, m, parts!) })) } : {}),
    ...(by.recheck.length ? { recheck_bars: runs(numbers, (m) => stateOf(a, m, sha, parts) === "recheck") } : {}),
    ...(multi ? { parts: parts!.map((p) => ({ id: p.id, name: p.name })), rule: "A bar counts as reviewed only when every part (each with all its staves and voices) is ok, corrected or unsure." } : {}),
    scope: scopeLabel(a, all),
    complete: left === 0,
  };
}

// The task, for every audit answer: where it stands over its whole scope and what to do now — so a batch
// answer is never read as the end of the job.
export function task(a: Audit, all: string[], sha: string | null, parts?: PartRef[] | null): Json {
  const pr = progress(a, all, sha, parts);
  const left = pr.bars - pr.reviewed;
  if (pr.complete) {
    return { scope: pr.scope, reviewed: `${pr.reviewed} of ${pr.bars} bars`, complete: true,
      instruction: "The audit's scope is reviewed. Confirm with read_resonate audit (complete: true), then tell the user what you corrected and the bars left unsure — that ends the task." };
  }
  return { scope: pr.scope, reviewed: `${pr.reviewed} of ${pr.bars} bars`, left: left, complete: false,
    instruction: `NOT finished: ${left} bar${left === 1 ? "" : "s"} still to review. The task is the whole scope, not this batch: go on now with next_action, batch after batch, without stopping or asking the user whether to continue — a progress line to the user is fine, then carry on. A bar you can't settle: record it unsure (or error) with a note and move on; it never holds up the rest. Stop before complete: true only if something prevents you (a tool error that persists, a limit of your own); then tell the user exactly what stopped you, the bars done and the bars left.` };
}

// The next bars to review, in song order within the scope: from `from` (the bars asked for), else after
// the cursor (the last batch's last bar), wrapping. Bars never reviewed (or to recheck) come first; bars
// partly reviewed only once none of those is left — a hard bar never blocks the rest. One stretch of the
// song a batch. With `ends` (bars that end a printed line) and no size asked, a batch ends at a line end
// once it has ≥ 3 bars (≤ 6): its pictures are whole lines, none sent again with the next batch.
export function nextBars(a: Audit, all: string[], sha: string | null, size?: number, from?: string, parts?: PartRef[] | null, ends?: Set<string> | null): string[] {
  const numbers = inScope(a, all);
  const asked = size != null && Number.isFinite(Number(size));
  const n = Math.max(1, Math.min(SIZE_MAX, asked ? Math.round(Number(size)) || SIZE : ends?.size ? 6 : SIZE));
  let i0 = 0;
  if (from != null) i0 = Math.max(0, numbers.indexOf(String(from)));
  else if (a.cursor) { const k = numbers.indexOf(a.cursor); i0 = k < 0 ? 0 : (k + 1) % numbers.length; }
  const order = [...numbers.slice(i0), ...numbers.slice(0, i0)];
  const pick = (want: (st: BarState) => boolean) => {
    const out: string[] = [];
    for (const m of order) {
      if (!want(stateOf(a, m, sha, parts))) { if (out.length) break; continue; }
      out.push(m);
      if (out.length >= n) break;
      if (!asked && ends?.has(m) && out.length >= 3) break;
    }
    return out;
  };
  const fresh = pick((st) => st === "not_reviewed" || st === "recheck" || (from != null && st === "partial"));
  return fresh.length ? fresh : pick((st) => st === "partial");
}

// Open a batch — or hand back the one already open (to whichever assistant asks: an audit resumes).
// → { audit, batch, resumed } | { error }
export function openBatch(a: Audit, numbers: string[], sha: string | null, o: { size?: number; from?: string; by: string; id: string; now: string; parts?: PartRef[] | null; ends?: Set<string> | null }) {
  if (a.batch) return { audit: a, batch: a.batch, resumed: true };
  if (o.from != null && !numbers.includes(String(o.from))) return { error: `No measure numbered “${o.from}”.` };
  const measures = nextBars(a, numbers, sha, o.size, o.from, o.parts, o.ends);
  if (!measures.length) return { audit: a, batch: null, resumed: false };
  const batch: Batch = { id: o.id, measures, sha, opened: o.now, by: o.by, corrected: [], correctedParts: [] };
  return { audit: { ...a, batch, at: o.now }, batch, resumed: false };
}

// A correction made: inside the open batch it's noted for audit_complete; outside an audit a check of
// that bar no longer holds (the bar differs from what was checked) — it reads as recheck.
// With `part`, only that part's check is undone (the bar's other parts keep theirs).
export function noteCorrection(a: Audit, measure: string, now: string, part?: string): { audit: Audit; inBatch: boolean } {
  const m = String(measure);
  // (a check made before the bar changed no longer holds, in a batch or not: the batch records it again)
  let checks = a.checks;
  const c = a.checks[m];
  if (c) {
    if (c.parts && part) checks = c.parts[part] ? { ...a.checks, [m]: { ...c, parts: { ...c.parts, [part]: { ...c.parts[part], edited: now } } } } : a.checks;
    else if (c.parts) checks = { ...a.checks, [m]: { ...c, parts: Object.fromEntries(Object.entries(c.parts).map(([k, v]) => [k, { ...v, edited: now }])) } };
    else checks = { ...a.checks, [m]: { ...c, edited: now } };
  }
  if (a.batch?.measures.includes(m)) {
    const corrected = a.batch.corrected.includes(m) ? a.batch.corrected : [...a.batch.corrected, m];
    const cp = a.batch.correctedParts || [];
    const correctedParts = part && !cp.includes(`${m}|${part}`) ? [...cp, `${m}|${part}`] : cp;
    return { audit: { ...a, checks, batch: { ...a.batch, corrected, correctedParts } }, inBatch: true };
  }
  return { audit: { ...a, checks }, inBatch: false };
}

// Close the open batch with a disposition per bar — per part on a song of several parts (`parts`).
// Bars left out, "not_reviewed" or partial stay to review. The same batch id again (a retry) answers
// what it answered the first time. `corrections` holds "measure" and "measure|part" keys of the kept
// corrections. → { audit, result } | { error, details? }
export function complete(a: Audit, o: { batch: string; results: unknown; abandon?: boolean; corrections: Set<string>; sha: string | null; now: string; by: string; numbers: string[]; parts?: PartRef[] | null }) {
  const prev = a.done.find((d) => d.id === o.batch);
  if (prev) return { audit: a, result: { ...prev.result, repeated: true } };
  const b = a.batch;
  if (!b) return { error: "No audit batch is open for this song.", details: "read_resonate audit_batch opens the next one." };
  if (b.id !== o.batch) return { error: `Batch “${o.batch}” isn't the open one: “${b.id}” (bars ${b.measures.join(", ")}) is.`, details: "Complete that one (or abandon it) — read_resonate audit_batch hands it back." };
  const list = o.abandon ? [] : Array.isArray(o.results) ? o.results as Json[] : null;
  if (!list) return { error: "results must be a list — one entry for each bar of the batch you reviewed." };
  const parts = o.parts?.length ? o.parts : null;
  const multi = !!parts && parts.length > 1;
  const partNames = parts ? parts.map((p) => `${p.id}${p.name && p.name !== p.id ? ` “${p.name}”` : ""}`).join(", ") : "";
  const findPart = (x: unknown) => {
    const w = String(x ?? "").trim().toLowerCase();
    if (!parts || !w) return null;
    return parts.find((p) => p.id.toLowerCase() === w) || parts.find((p) => p.name.toLowerCase() === w) || parts.find((p) => p.name && p.name.toLowerCase().includes(w)) || null;
  };
  const seen = new Set<string>(), errs: string[] = [], checks = { ...a.checks }, recorded: Json[] = [], partial: Json[] = [];
  for (const r of list) {
    const m = String(r?.measure ?? "").trim(), st = String(r?.status ?? "").trim();
    if (!b.measures.includes(m)) { errs.push(`bar “${m}” isn't in this batch (${b.measures.join(", ")})`); continue; }
    if (seen.has(m)) { errs.push(`bar ${m} twice`); continue; }
    seen.add(m);
    const note = String(r?.note ?? "").trim().slice(0, 300), part = String(r?.part ?? "").trim().slice(0, 40);
    // --- part by part
    if (parts && (Array.isArray(r?.parts) || st !== "not_reviewed")) {
      let given: Json[];
      if (Array.isArray(r?.parts)) given = r.parts as Json[];
      else if (!multi) given = [{ part: parts[0].id, status: st, note }];
      else { errs.push(`bar ${m}: give parts — a status for each of ${partNames} (each covering all of its staves and voices); a bar is ok or corrected only when every part is`); continue; }
      const got: Record<string, PartCheck> = {};
      let bad = false;
      for (const g of given) {
        const p = findPart(g?.part), ps = String(g?.status ?? "").trim(), pn = String(g?.note ?? "").trim().slice(0, 300);
        if (!p) { errs.push(`bar ${m}: no part “${g?.part ?? ""}” (${partNames})`); bad = true; continue; }
        if (got[p.id]) { errs.push(`bar ${m}: part ${p.id} twice`); bad = true; continue; }
        if (!(PART_STATUSES as readonly string[]).includes(ps)) { errs.push(`bar ${m} ${p.id}: status “${ps}” — one of ${PART_STATUSES.join(", ")}`); bad = true; continue; }
        if ((ps === "unsure" || ps === "error") && !pn) { errs.push(`bar ${m} ${p.id}: ${ps} needs a note (${ps === "error" ? "what is still wrong" : "what you couldn't tell"})`); bad = true; continue; }
        if (ps === "corrected" && !o.corrections.has(`${m}|${p.id}`) && !(parts.length === 1 && o.corrections.has(m))) { errs.push(`bar ${m} ${p.id}: no correction of this part is kept — control_resonate correct_bar first, or call it ok / unsure / error`); bad = true; continue; }
        if (ps === "ok" && (b.correctedParts || []).includes(`${m}|${p.id}`)) { errs.push(`bar ${m} ${p.id}: you corrected it in this batch — corrected if it now matches the print in full, else error / unsure`); bad = true; continue; }
        got[p.id] = { st: ps as PartStatus, at: o.now, by: o.by, ...(pn ? { note: pn } : {}) };
      }
      if (bad) continue;
      // (parts not named keep what an earlier batch on this file recorded, unless edited since)
      const old = checks[m]?.sha === b.sha ? checks[m]?.parts || {} : {};
      const merged: Record<string, PartCheck> = {};
      for (const p of parts) {
        if (got[p.id]) merged[p.id] = got[p.id];
        else if (old[p.id] && !old[p.id].edited) merged[p.id] = old[p.id];
      }
      for (const p of parts) if (merged[p.id]?.st === "not_reviewed") delete merged[p.id];
      const derived = derive(parts.map((p) => merged[p.id]?.st ?? "not_reviewed"));
      if (st && st !== derived && !(st === "not_reviewed" && derived === "recheck")) {
        errs.push(`bar ${m}: status “${st}” but its parts make it ${derived === "recheck" ? "not reviewed" : `“${derived}”`} — the bar's status comes from its parts (leave status out)`); continue;
      }
      if (derived === "recheck") continue; // (no part reviewed)
      checks[m] = { st: derived as Status | "partial", sha: b.sha, at: o.now, by: o.by, parts: merged };
      recorded.push({ measure: m, status: derived });
      if (derived === "partial") partial.push({ measure: m, parts_left: partsLeft({ ...a, checks }, m, parts) });
      continue;
    }
    // --- one status for the bar (a song with no part list, or not_reviewed)
    if (!(DISPOSITIONS as readonly string[]).includes(st)) { errs.push(`bar ${m}: status “${st}” — one of ${DISPOSITIONS.join(", ")}`); continue; }
    if (st === "unsure" && !note) { errs.push(`bar ${m}: unsure needs a note (what you couldn't tell)`); continue; }
    if (st === "corrected" && !o.corrections.has(m)) { errs.push(`bar ${m}: no correction of it is kept — control_resonate correct_bar first, or call it ok / unsure`); continue; }
    if (st === "not_reviewed") continue;
    checks[m] = { st: st as Status, sha: b.sha, at: o.now, by: o.by, ...(part ? { part } : {}), ...(note ? { note } : {}) };
    recorded.push({ measure: m, status: st });
  }
  if (errs.length) return { error: `Nothing recorded: ${errs.join("; ")}.`, details: "Fix those and call audit_complete again with the whole list (the batch is still open)." };
  // (a bar corrected in this batch but not named: it was changed, so it can't be called unchecked silently)
  const unnamed = b.corrected.filter((m) => !seen.has(m));
  const skipped = b.measures.filter((m) => !recorded.some((x) => x.measure === m && x.status !== "partial"));
  const stale = (b.sha ?? null) !== (o.sha ?? null);
  const after: Audit = { ...a, checks, batch: null, at: o.now, cursor: [...b.measures].reverse().find((m) => recorded.some((x) => x.measure === m)) ?? a.cursor ?? null };
  // (the cursor: the last bar recorded — the audit moves on from there; bars left not_reviewed come back on the next pass)
  const pr = progress(after, o.numbers, o.sha, parts);
  const result: Json = {
    batch: b.id, recorded: recorded.length,
    ...(recorded.length ? { bars: recorded } : {}),
    ...(partial.length ? { partial, partial_note: "Partly reviewed: these bars stay to review until every part is ok, corrected or unsure — next time name only the parts left." } : {}),
    ...(skipped.length ? { still_to_review: skipped } : {}),
    ...(unnamed.length ? { warning: `Corrected in this batch but not recorded: ${unnamed.join(", ")} — they stay to review.` } : {}),
    ...(stale ? { warning_file: "The song's file changed while this batch was open: these bars read as recheck." } : {}),
    ...(o.abandon ? { abandoned: true } : {}),
  };
  result.progress = pr;
  after.done = [...a.done, { id: b.id, at: o.now, result }].slice(-DONE_KEEP);
  return { audit: after, result };
}

// What to do next, as the exact call. `song` is the song's id.
export function nextCall(a: Audit, song: string, numbers: string[], sha: string | null, size?: number, parts?: PartRef[] | null, ends?: Set<string> | null): Json {
  if (a.batch) {
    const b = a.batch, multi = !!parts && parts.length > 1;
    const entry = (m: string) => {
      if (!multi) return `{measure: "${m}", status: "${b.corrected.includes(m) ? "corrected" : "…"}"}`;
      const done = a.checks[m]?.sha === b.sha && a.checks[m]?.parts ? a.checks[m].parts! : {};
      const left = parts!.filter((p) => !done[p.id] || done[p.id].edited || done[p.id].st === "error" || (b.correctedParts || []).includes(`${m}|${p.id}`));
      return `{measure: "${m}", parts: [${left.map((p) => `{part: "${p.id}", status: "…"}`).join(", ")}]}`;
    };
    return { audit_pending: true, active_batch: { id: b.id, measures: b.measures, corrected: b.corrected, ...(b.correctedParts?.length ? { corrected_parts: b.correctedParts } : {}) },
      next_action: `Now finish batch ${b.id}: when every part of every bar of batch ${b.id} is checked against the print: control_resonate audit_complete {song: "${song}", batch: "${b.id}", results: [${b.measures.map(entry).join(", ")}]} — ${multi
        ? `each part's status (covering all its staves and voices): ok = matches the print in sound and notation | corrected = you corrected it and it now matches in full | unsure (note) | error (note: still wrong, not fixed) | not_reviewed. A bar is ok / corrected only when every part is; else it stays to review.`
        : "status per bar ok | corrected | unsure (with part and note) | not_reviewed."}` };
  }
  const next = nextBars(a, numbers, sha, size, undefined, parts, ends);
  return next.length
    ? { audit_pending: false, next_action: `Now: read_resonate audit_batch {song: "${song}"} — the next bars: ${next.join(", ")}.` }
    : { audit_pending: false, next_action: `The scope is reviewed: read_resonate audit {song: "${song}"} to confirm, then tell the user what you corrected and the bars left unsure.` };
}
