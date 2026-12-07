// What an assistant can do with Resonate, as of now (docs/CONNECTOR.md).
//
// ChatGPT and Claude keep their own copy of the tool list — names, descriptions, input schemas and
// the server instructions — from when the connector was added (ChatGPT until Refresh, Claude's apps
// until the connector is added again). Tool *answers* always come from the live server. So the
// tool list in index.ts is frozen, and every new ability is an entry here: an action of
// control_resonate or a query of read_resonate, described live by get_capabilities.
//
// Rules: never remove or rename an entry or a parameter (old chats and old snapshots still send
// them); add, then bump VERSION and add a line to CHANGES. No imports: node can test this file.

export const VERSION = "2026-12-07.5";
export const CHANGES: { version: string; note: string }[] = [
  { version: "2026-11-20", note: "get_capabilities and read_resonate; control_resonate takes any action listed by get_capabilities, its parameters as fields or inside args." },
  { version: "2026-11-21", note: "The device switch is the AI button at the top of Resonate (it was 📡 Remote), shown once an assistant has connected; answers and the playbook name it." },
  { version: "2026-11-22", note: "Highlights at note / beat resolution: get_score_view's highlight names its exact span (start and end as bar + beat, first and last notes; a stretch, or one note / chord the user double-tapped) and lists only its notes, the rest of those bars as context; score_select takes from_beat / to_beat." },
  { version: "2026-11-23", note: "read_resonate fingering {song, from_measure?, to_measure?, hand?}: Resonate's suggested piano fingering, bars as text — hand and finger per note, hand positions, notes moved to the other hand, keys out of reach. get_score_view's highlight text has the fingers too, once worked out." },
  { version: "2026-12-05", note: "Corrections: control_resonate correct_bar / remove_correction / clear_corrections keep corrected bars beside a song (never in its file; no device needed), read_resonate corrections lists them (stale = the song changed since), read_resonate audit_guide says how to audit a song against its PDF." },
  { version: "2026-12-07", note: "The vocal-coaching playbook is gone: start_vocal_coaching and read_resonate coaching removed, answers no longer end with a reminder." },
  { version: "2026-12-07.2", note: "Auditing with no device open: read_resonate bars {song, from_measure, to_measure} gives the original PDF's lines holding those bars as pictures plus their notes (corrections applied); read_resonate audit {song} and control_resonate audit_mark / audit_reset keep an audit's progress so it resumes where it left off; audit_guide rewritten around them." },
  { version: "2026-12-07.3", note: "Audits in batches the server keeps: read_resonate audit_batch {song, size?} opens the next bars (or hands back the one still open, to any assistant) with their pictures and compact notes; control_resonate audit_complete {song, batch, results: [{measure, status: ok|corrected|unsure|not_reviewed, part?, note?}]} closes it — only bars named there count as reviewed, a check is tied to the song's file (recheck once it changes or the bar is edited outside an audit), retries are safe. correct_bar, bars and audit answer with audit_pending / active_batch / next_action. audit_mark kept for old chats." },
  { version: "2026-12-07.4", note: "Corrections must be right as notation: a changed pitch needs its <accidental> decided; audits check written accidentals against sounding pitch. Audits are part by part: audit_complete takes a status per part (ok | corrected | unsure | error | not_reviewed); the bar is ok / corrected only when every part is, else partial and still to review. A correction is never a check." },
  { version: "2026-12-07.5", note: "Whole-song audits run to the end: an audit has a scope (the song, or audit_batch from_measure–to_measure) and every answer a task block (complete or not, what to do now). audit_complete brings the next batch inline (next_batch). Batches follow the print's lines and move on from the last; partial bars come back at the end. Bars come compact (no positions, <print>, width — correct_bar restores them)." },
];

export type Param = {
  type: "string" | "int" | "number" | "boolean" | "bar" | "list";
  min?: number;
  max?: number;
  values?: readonly (string | number)[];
  required?: boolean;
  about?: string;
};
// starts = makes sound or starts a take (can't be queued for a page that isn't in front);
// score = the sheet music; server = done here, no device needed.
export type Entry = { about: string; params?: Record<string, Param>; starts?: boolean; score?: boolean; server?: boolean; tool?: string };

const song: Param = { type: "string", about: "song title (or part of it) or id" };
const line: Param = { type: "int", min: 1, about: "lyric line, 1 = the first" };
const bar: Param = { type: "bar", about: "measure number as written in the MusicXML" };
const VIEWS = ["score", "both", "rh", "lh", "melody"] as const;

export const ACTIONS = {
  sing: { about: "START A TAKE: the user sings while Resonate records and grades it. Use it whenever the user asks to start, go, sing, perform, record or try. It starts after a 'Get ready' countdown: say a word at most, then stay quiet until it ends.", starts: true,
    params: { to_line: { ...line, about: "a short performance that ends by itself after this line — use it instead of stopping the take yourself" }, view: { type: "string", values: ["perform", "practice"], about: "perform = lyrics only, practice = the lane" } } },
  stop: { about: "End what's going on: a take, loop, playback, countdown, or the Score's ▶." },
  listen: { about: "Play the melody (from line, to the end or only that line).", starts: true, params: { line, only_line: { type: "boolean" } } },
  play_take: { about: "Play the last take back.", starts: true, params: { mode: { type: "string", values: ["voice", "melody", "both"] }, line, only_line: { type: "boolean" } } },
  loop_line: { about: "Practise one line round after round (it plays, then the user sings, a result on screen) until stop.", starts: true, params: { line } },
  go_to_line: { about: "Move Sing to a line.", params: { line } },
  open_song: { about: "Open a song in Resonate with Sing.", params: { song: { ...song, required: true } } },
  set_key: { about: "Change the key: semitones from the written key, or fit: true = Resonate's best fit for the voice profile.", params: { semitones: { type: "int", min: -24, max: 24 }, fit: { type: "boolean" } } },
  set_tempo: { about: "Change the tempo.", params: { percent: { type: "number", values: [50, 60, 70, 80, 90, 100, 110, 125] } } },
  review: { about: "Open the last take's review on screen." },
  score_open: { about: "Open a song on the Score (sheet music) — not for coaching.", score: true, params: { song: { ...song, required: true }, view: { type: "string", values: VIEWS } } },
  score_view: { about: "Change the Score's view.", score: true, params: { view: { type: "string", values: VIEWS } } },
  score_go: { about: "Turn the Score to a measure.", score: true, params: { measure: bar } },
  score_select: { about: "Highlight bars on the Score — or, with from_beat / to_beat, a span within them: get_score_view then has its notes and pictures.", score: true,
    params: { from_measure: bar, to_measure: bar,
      from_beat: { type: "number", min: 1, max: 64, about: "where in from_measure it starts: beats in quarter notes from the bar's start, 1 = the downbeat (2.5 = the 'and' of 2), as get_score_view names them; default 1" },
      to_beat: { type: "number", min: 1, max: 65, about: "where in to_measure it stops, not included (to_measure's end when left out)" } } },
  score_play: { about: "Play the Score's piano part: the bars given, else the highlight, else from the page shown; loop = round after round.", score: true, starts: true,
    params: { from_measure: bar, to_measure: bar, loop: { type: "boolean" }, speed: { type: "number", min: 50, max: 100, about: "percent" } } },
  score_stop: { about: "Stop the Score's ▶.", score: true },
  score_pdf: { about: "Show (on: true) or hide the original PDF, zoomed onto the bars in focus.", score: true, params: { on: { type: "boolean" } } },
  correct_bar: { about: "Correct one bar of a song (a misread, or a light edit the user asks for): the whole corrected <measure> of one part, kept beside the song — never written into its file — and shown on every device (a small dot on the bar; the user can hide corrections). Replaces an earlier correction of that bar. Read the bar first (get_score_xml) and keep everything you aren't fixing exactly as it is. The bar must be right as notation too: Resonate draws it as written and never adds or removes an accidental for you — a pitch changed means its <accidental> decided (add, change or remove, from the key signature and the bar's earlier accidentals on that staff and octave) and the later notes of that step in the bar checked; a length changed means <type> / <dot> to match. A correction fixes one part's bar; it is NOT a check of the bar — not even of that part: keep checking the rest of the bar (every part, staff and voice). In an audit close the batch with audit_complete (its answer says audit_pending and the exact next call).", score: true, server: true,
    params: { song: { ...song, required: true }, measure: { ...bar, required: true }, part: { type: "string", about: "part id (P1…) or name; default the first part" },
      xml: { type: "string", required: true, about: "the whole corrected <measure number=…>…</measure> element, in the file's divisions — its written signs (<accidental>, <type>, <dot>) agreeing with what it sounds" }, why: { type: "string", about: "a few words: what was wrong (\"G4 read as A4\", \"tie lost\")" } } },
  remove_correction: { about: "Undo a correction: the bar as converted again.", score: true, server: true,
    params: { song: { ...song, required: true }, measure: { ...bar, required: true }, part: { type: "string" } } },
  clear_corrections: { about: "Remove every correction of a song.", score: true, server: true, params: { song: { ...song, required: true } } },
  audit_complete: { about: "Close an audit batch (read_resonate audit_batch) — REQUIRED after reviewing it, even partly. A song of several parts: per bar a status for each part, covering all of its staves and voices (ok = matches the print in sound and notation; corrected = you corrected it and it now matches the print in full; unsure = can't tell confidently, note; error = still wrong, not fixed, note; not_reviewed); the bar is ok / corrected only when every part is, else partial — it stays to review. One part: a status per bar (ok | corrected | unsure + note | not_reviewed). Bars left out stay to review; only bars named here count as checked. Retrying the same call is safe. abandon: true closes it with nothing recorded. Answers with progress, the task (complete over the audit's scope, or not) and the next batch to review now (next_batch, with its pictures and notes) — a batch is not the task: go straight on until task.complete is true.", score: true, server: true,
    params: { song: { ...song, required: true }, batch: { type: "string", required: true, about: "the batch id audit_batch gave" },
      results: { type: "list", about: "several parts: [{measure, parts: [{part, status: ok|corrected|unsure|error|not_reviewed, note?}]}]; one part: [{measure, status: ok|corrected|unsure|not_reviewed, note?}] — one per bar of the batch you reviewed" },
      abandon: { type: "boolean", about: "close the batch recording nothing (you looked at none of it)" },
      next: { type: "boolean", about: "false: don't open the next batch in this answer" }, pictures: { type: "boolean", about: "false: the next batch without its pictures" } } },
  audit_mark: { about: "(Older way; prefer audit_batch + audit_complete.) Record bars from_measure–to_measure looked at against the PDF (status ok) or left unsure (with a note).", score: true, server: true,
    params: { song: { ...song, required: true }, from_measure: { ...bar, required: true }, to_measure: bar, status: { type: "string", values: ["ok", "unsure"], about: "default ok" }, part: { type: "string", about: "for unsure: the part it concerns" }, note: { type: "string", about: "for unsure: what you couldn't tell" } } },
  audit_reset: { about: "Forget an audit's progress on a song (start over; corrections stay).", score: true, server: true, params: { song: { ...song, required: true } } },
} satisfies Record<string, Entry>;

export const QUERIES = {
  status: { tool: "get_status", about: "What Resonate is doing: devices (whose AI button is on, in front, what each shows), a live take, the start delay." },
  songs: { tool: "list_songs", about: "Every song (My songs and samples), with when each was last sung." },
  song: { tool: "get_song", about: "A song's melody as Resonate reads it: key, tempo, meter, range, every lyric line with its notes.", params: { song: { ...song, required: true } } },
  takes: { tool: "list_takes", about: "Recent takes (newest first), optionally of one song.", params: { song, limit: { type: "int", min: 1, max: 30 } } },
  take: { tool: "get_take", about: "One take line by line with Resonate's next steps and review; take = id or 'latest'.", params: { take: { type: "string" }, song } },
  live_lines: { tool: "get_live_lines", about: "Lines of the take being sung after after_line; waits up to wait_seconds for a new one.", params: { after_line: { type: "int", min: 0 }, wait_seconds: { type: "number", min: 0, max: 20 }, take: { type: "string" } } },
  progress: { tool: "get_progress", about: "A song's takes over time (data only: never read numbers out as grades).", params: { song: { ...song, required: true } } },
  voice_profile: { tool: "get_voice_profile", about: "Voice profiles: lowest and highest notes, comfortable range." },
  score_view: { tool: "get_score_view", score: true, about: "What the Score shows on each device and the user's latest highlight (notes as text, MusicXML, pictures)." },
  score_xml: { tool: "get_score_xml", score: true, about: "The song's stored MusicXML, optionally some measures and one part.", params: { song: { ...song, required: true }, from_measure: bar, to_measure: bar, part: { type: "string" } } },
  score_pdf: { tool: "get_score_pdf", score: true, about: "One page of the song's original PDF.", params: { song: { ...song, required: true }, page: { type: "int", min: 1 } } },
  fingering: { score: true, about: "Resonate's suggested piano fingering for a song: hand and finger per note, hand positions, notes moved to the other hand — bars as text.",
    params: { song: { ...song, required: true }, from_measure: bar, to_measure: bar, hand: { type: "string", values: ["rh", "lh"], about: "one hand only (rh = right, lh = left)" } } },
  corrections: { score: true, about: "A song's corrected bars (correct_bar): part, measure, why, when — stale ones were corrected on a version of the song that has changed since (converted again): check them against the PDF again.", params: { song: { ...song, required: true } } },
  audit_guide: { score: true, about: "How to audit a song (or some bars) against its PDF and correct what's misread — read it first when the user asks to fix up or check a song." },
  audit: { score: true, about: "An audit's progress over its scope: bars reviewed (ok / corrected / unsure), partial, to recheck (the song changed since), not reviewed, the open batch, the task (complete or not) and the exact next call — check task.complete before reporting an audit done.", params: { song: { ...song, required: true } } },
  audit_batch: { score: true, about: "The next bars of an audit to review (or the batch still open — finish it first): pictures of the PDF's lines holding them, their notes, compact, and the song's parts — every part of every bar is to be checked. Close it with control_resonate audit_complete — only then do its bars count as checked; its answer brings the next batch. The task is the audit's whole scope: done only when task.complete is true.",
    params: { song: { ...song, required: true }, size: { type: "int", min: 1, max: 8, about: "bars in a new batch (default: to the end of a printed line, 3–6 bars)" }, from_measure: { ...bar, about: "start a new batch at this bar (with to_measure: the audit's scope starts here)" }, to_measure: { ...bar, about: "audit only bars from_measure–to_measure: sets the audit's scope" }, whole_song: { type: "boolean", about: "true: the audit's scope back to the whole song" }, pictures: { type: "boolean", about: "false: leave the pictures out (a smaller answer)" } } },
  bars: { score: true, about: "Pictures of the original PDF's lines holding some bars (at most 8), with those bars' notes as Resonate reads them now — no device needed. Looking doesn't record a check (audits: audit_batch).", params: { song: { ...song, required: true }, from_measure: bar, to_measure: bar } },
  capabilities: { tool: "get_capabilities", about: "This list." },
} satisfies Record<string, Entry>;

export type ActionName = keyof typeof ACTIONS;
export type QueryName = keyof typeof QUERIES;
const ACTION_BOOK: Record<string, Entry> = ACTIONS;
const QUERY_BOOK: Record<string, Entry> = QUERIES;

export function action(name: unknown): { name: ActionName; entry: Entry } | null {
  const n = String(name ?? "").trim().toLowerCase();
  return Object.hasOwn(ACTION_BOOK, n) ? { name: n as ActionName, entry: ACTION_BOOK[n] } : null;
}
// A query by its name or by the tool that does the same ("get_status", "list_songs"…).
export function query(name: unknown): { name: QueryName; entry: Entry } | null {
  const n = String(name ?? "").trim().toLowerCase();
  if (Object.hasOwn(QUERY_BOOK, n)) return { name: n as QueryName, entry: QUERY_BOOK[n] };
  const hit = Object.entries(QUERY_BOOK).find(([, e]) => e.tool === n);
  return hit ? { name: hit[0] as QueryName, entry: hit[1] } : null;
}

const BAD = Symbol("bad");
function coerce(p: Param, v: unknown): unknown {
  let out: unknown = BAD;
  if (p.type === "string" && (typeof v === "string" || typeof v === "number")) out = String(v).trim();
  else if (p.type === "boolean") out = typeof v === "boolean" ? v : v === "true" ? true : v === "false" ? false : BAD;
  else if (p.type === "list") {
    let x = v;
    if (typeof x === "string") { try { x = JSON.parse(x); } catch { x = BAD; } }
    out = Array.isArray(x) ? x : BAD;
    if (out !== BAD) return out;
  }
  else if (p.type === "bar") out = typeof v === "number" && Number.isInteger(v) ? v : typeof v === "string" && v.trim() ? v.trim() : BAD;
  else if (p.type === "int" || p.type === "number") {
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
    if (Number.isFinite(n) && (p.type === "number" || Number.isInteger(n)) && (p.min === undefined || n >= p.min) && (p.max === undefined || n <= p.max)) out = n;
  }
  if (out === BAD) return BAD;
  if (p.values) {
    const hit = p.values.find((x) => String(x).toLowerCase() === String(out).toLowerCase());
    return hit === undefined ? BAD : hit;
  }
  return out;
}
export function describeParam(p: Param): string {
  const kind = p.values ? p.values.join(" | ")
    : p.type === "int" || p.type === "number" ? `${p.type === "int" ? "integer" : "number"}${p.min !== undefined && p.max !== undefined ? ` ${p.min}…${p.max}` : p.min !== undefined ? ` ≥ ${p.min}` : p.max !== undefined ? ` ≤ ${p.max}` : ""}`
    : p.type === "boolean" ? "true | false" : p.type === "bar" ? "measure number" : p.type === "list" ? "list" : "text";
  return `${kind}${p.required ? " (required)" : ""}${p.about ? ` — ${p.about}` : ""}`;
}

// The parameters an entry takes, from what was given (fields and/or an args object); anything the
// entry doesn't take is left out and named.
export function checkParams(label: string, entry: Entry, given: Record<string, unknown>): { args: Record<string, unknown>; ignored: string[] } | { error: string } {
  const ps = entry.params || {};
  const args: Record<string, unknown> = {}, ignored: string[] = [];
  for (const [k, v] of Object.entries(given)) {
    if (v === undefined || v === null || (typeof v === "string" && !v.trim())) continue;
    const p = (ps as Record<string, Param>)[k];
    if (!p) { ignored.push(k); continue; }
    const c = coerce(p, v);
    if (c === BAD) return { error: `${label}: ${k} must be ${describeParam({ ...p, required: false, about: undefined })} (got ${JSON.stringify(v)}).` };
    args[k] = c;
  }
  for (const [k, p] of Object.entries(ps as Record<string, Param>)) if (p.required && !(k in args)) return { error: `${label} needs ${k}.` };
  return { args, ignored };
}
// Fields of a tool call plus its args object (fields win), without the routing keys.
export function gather(input: Record<string, unknown>, routing: string[]): Record<string, unknown> {
  const extra = input.args && typeof input.args === "object" && !Array.isArray(input.args) ? input.args as Record<string, unknown> : {};
  const out: Record<string, unknown> = { ...extra };
  for (const [k, v] of Object.entries(input)) if (k !== "args" && !routing.includes(k) && v !== undefined && v !== null) out[k] = v;
  return out;
}

const render = (book: Record<string, Entry>) => Object.fromEntries(Object.entries(book).map(([name, e]) => [name, {
  does: e.about,
  ...(e.params && Object.keys(e.params).length ? { params: Object.fromEntries(Object.entries(e.params).map(([k, p]) => [k, describeParam(p)])) } : {}),
  ...(e.tool ? { same_as: e.tool } : {}),
}]));
export function capabilitiesData() {
  return {
    version: VERSION,
    how: "control_resonate {action, …params} acts on the device whose AI button is on; read_resonate {what, …params} reads. Give parameters as fields or inside args. This list grows over time without the tools changing: when the user wants something your other tools don't cover, look here.",
    control_resonate: render(ACTION_BOOK),
    read_resonate: render(QUERY_BOOK),
    changes: CHANGES.slice(-3),
  };
}
// The short form in get_status answers.
export function capabilitiesBrief() {
  return { version: VERSION, control_resonate: Object.keys(ACTION_BOOK), read_resonate: Object.keys(QUERY_BOOK), details: "get_capabilities" };
}
