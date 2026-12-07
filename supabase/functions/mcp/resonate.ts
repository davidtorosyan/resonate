// Resonate's MCP tools: what an assistant may read (songs, takes, progress, voice
// profile, devices) and the one tool that acts in the open app (control_resonate). Every query
// runs as the signed-in user, so RLS decides (supabase/migrations/…_assistants.sql): an
// assistant reads only its own account's data and can't write anything but commands.
import type { SupabaseClient } from "@supabase/supabase-js";
import { action as findAction, capabilitiesBrief, capabilitiesData, checkParams, gather, query as findQuery, ACTIONS, QUERIES, type QueryName } from "./catalog.ts";
import { sameSpan } from "./highlight.ts";
import * as A from "./audit.ts";
import { PDFDocument } from "pdf-lib";

type Sb = SupabaseClient;
type Json = Record<string, unknown>;

export const INSTRUCTIONS = `Resonate is the user's singing and piano app: songs as sheet music, sung along with (it grades each note's pitch and timing from the microphone) or played on the piano.
Sheet music: Resonate's Score shows a song as sheet music, often read by OCR from the user's PDF. get_score_view = what the Score shows and the bars the user highlighted (their notes as text, a picture of the drawn bars, the same bars on the original PDF with a red border); get_score_xml and get_score_pdf = the song's own files. Use them for questions about the music and its transcription ("is this bar read right?": compare the PDF picture with the notes, bar by bar, and say exactly what differs). control_resonate's score_* actions move, highlight and play the Score.
To check or fix a song's transcription against its PDF ("fix up this song", "look for errors"), read_resonate audit_guide first: it gives the procedure and the tools, and works with no device open. An audit goes in batches: read_resonate audit_batch, then always control_resonate audit_complete — a correction alone doesn't count as a check. A batch is a unit of work, not the end of the task: asked to audit or fix a song, you are done only when the audit's task.complete is true over the whole song (or the bars the user named). Each audit_complete answer brings the next batch — go straight on with it, without asking whether to continue; a short progress line is fine. A bar you can't settle: unsure (or error) with a note, and move on. If something really prevents finishing (a tool keeps failing, a limit of yours), say exactly what and where the audit stands. A bar is audited whole: every part, every staff, every voice against the print. Finding or fixing one error doesn't finish a bar — keep checking the rest of it. A bar is ok or corrected only when all of its music matches the print and every error found is fixed; a song of several parts is recorded part by part (ok / corrected / unsure / error / not_reviewed each), and a bar with any part not checked or still wrong stays to review as partial.
A correction (correct_bar) must be right as music AND as notation: what sounds (<pitch>, <alter>, <duration>) and what is drawn (<accidental>, <type>, <dot>, ties, the lyric) must both say what the print says. Resonate draws exactly the MusicXML you write and never fills in or removes a sign for you. So for every note whose pitch you change, decide its <accidental> from the key signature and the accidentals earlier in that bar on that staff and octave — add, change or remove it — and check the later notes of that bar on that staff and step, whose implied accidental your change may alter. A corrected bar whose sound is right but whose drawing implies another note is not done.
Resonate gains abilities without new tools: get_capabilities lists every control_resonate action and read_resonate query it has now, with their parameters. Call it when the user asks for something no tool here obviously covers, or when an action is refused as unknown.`;

// How takes an assistant starts go (Assistants page): the "Get ready" countdown before them.
export async function settings(sb: Sb) {
  const { data } = await sb.from("assistant_settings").select("start_delay_s").maybeSingle();
  return { start_delay_s: data?.start_delay_s ?? 4 };
}
// Records the call (Resonate shows which assistant is active) → the assistant's name.
export async function seen(sb: Sb, tool: string): Promise<string> {
  try { const { data } = await sb.rpc("assistant_seen", { tool }); return String((data as Json)?.name || "Assistant"); } catch { return "Assistant"; }
}

const LIB_ID = /^s[0-9a-z]{6,}$/; // songs imported into My songs; anything else is a bundled sample
const ONLINE_MS = 75000;
const LIVE_MS = 120000;

export const ok = (obj: Json) => ({ content: [{ type: "text" as const, text: JSON.stringify(obj) }] });
export const fail = (message: string, extra: Json = {}) => ({ content: [{ type: "text" as const, text: JSON.stringify({ error: message, ...extra }) }], isError: true });
// The sheet-music tools' answers (the same shape as ok / fail).
type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string } | { type: "resource"; resource: { uri: string; mimeType: string; blob: string } };
export const okData = (obj: Json, more: Content[] = []) => ({ content: [{ type: "text" as const, text: JSON.stringify(obj) } as Content, ...more] });
export const failData = (message: string, extra: Json = {}) => ({ content: [{ type: "text" as const, text: JSON.stringify({ error: message, ...extra }) }], isError: true });

function ago(ts: string | number | null | undefined): string | null {
  if (!ts) return null;
  const s = Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 1000));
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400 * 2) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

export async function approved(sb: Sb): Promise<boolean> {
  const { data } = await sb.from("accounts").select("approved").maybeSingle();
  return !!data?.approved;
}

interface SongRef { id: string; title: string; library: boolean }
// Every song the account knows: My songs (synced) and any song or sample the app has shared — and the
// songs deleted (their sync tombstones: hidden everywhere).
async function songIndex(sb: Sb): Promise<{ list: SongRef[]; gone: Set<string> }> {
  const [lib, scores] = await Promise.all([
    sb.from("sync_items").select("id,data,deleted").eq("kind", "song"),
    sb.from("song_scores").select("song_id,title:data->>title"),
  ]);
  const out = new Map<string, SongRef>(), gone = new Set<string>();
  for (const r of lib.data || []) { if (r.deleted) gone.add(r.id); else out.set(r.id, { id: r.id, title: String((r.data as Json)?.title ?? r.id), library: true }); }
  for (const r of scores.data || []) if (!out.has(r.song_id) && !gone.has(r.song_id)) out.set(r.song_id, { id: r.song_id, title: String(r.title ?? r.song_id), library: LIB_ID.test(r.song_id) });
  // (the bundled samples, shared by a device or not: corrections and the like apply to them too)
  for (const [id, title] of Object.entries(SAMPLE_TITLES)) if (!out.has(id)) out.set(id, { id, title, library: false });
  return { list: [...out.values()], gone };
}
const SAMPLE_TITLES: Record<string, string> = { "amazing-grace": "Amazing Grace" }; // (public/catalog.js SAMPLES)
async function songs(sb: Sb): Promise<SongRef[]> {
  return (await songIndex(sb)).list;
}
function pickSong(all: SongRef[], q: string): SongRef | null {
  const want = q.trim().toLowerCase();
  if (!want) return null;
  return all.find((s) => s.id.toLowerCase() === want) || all.find((s) => s.title.toLowerCase() === want) || all.find((s) => s.title.toLowerCase().includes(want)) || null;
}
async function findSong(sb: Sb, q: string): Promise<SongRef | null> {
  if (!q.trim()) return null;
  return pickSong(await songs(sb), q);
}

export async function listSongs(sb: Sb) {
  const [all, takes] = await Promise.all([songs(sb), sb.from("coach_takes").select("song_id,started_at").order("started_at", { ascending: false }).limit(200)]);
  const last = new Map<string, string>(), count = new Map<string, number>();
  for (const t of takes.data || []) { if (!last.has(t.song_id)) last.set(t.song_id, t.started_at); count.set(t.song_id, (count.get(t.song_id) || 0) + 1); }
  return ok({ songs: all.map((s) => ({ song: s.id, title: s.title, mine: s.library, last_sung: ago(last.get(s.id)), recent_takes: count.get(s.id) || 0 }))
    .sort((a, b) => (b.recent_takes - a.recent_takes) || a.title.localeCompare(b.title)) });
}

export async function getSong(sb: Sb, q: string) {
  const s = await findSong(sb, q);
  if (!s) return fail(`No song like “${q}”.`, { songs: (await songs(sb)).map((x) => x.title) });
  const { data } = await sb.from("song_scores").select("data,updated_at").eq("song_id", s.id).maybeSingle();
  if (!data) return fail(`“${s.title}” hasn't been opened in Resonate since assistants were connected — open it once (any device) and ask again.`);
  const d = data.data as Json;
  return ok({
    song: s.id, title: d.title, key: d.key, tempo: d.tempo, bpm: d.bpm, meter: d.meter, range: d.range, verse: d.verse, verses: d.verses,
    legend: "notes: [note (in the key shown), length in quarter notes, syllable (_ = held from the previous note)]",
    lines: ((d.lines as Json[]) || []).map((l) => ({ line: Number(l.li) + 1, text: l.text, at_s: l.at, notes: l.notes })),
    read: ago(data.updated_at),
  });
}

const takeStatus = (t: Json) => (t.status === "live" && Date.now() - new Date(String(t.updated_at)).getTime() > LIVE_MS ? "unfinished" : t.status);
function takeHead(t: Json, title?: string) {
  const m = (t.meta as Json) || {};
  return { take: t.id, song: t.song_id, title: title ?? m.title, when: ago(String(t.started_at)), at: t.started_at, status: takeStatus(t), key: m.key, tempo: m.tempo, verse: m.verse, guide: m.guide };
}

export async function listTakes(sb: Sb, q: string | undefined, limit: number) {
  let song: SongRef | null = null;
  if (q) { song = await findSong(sb, q); if (!song) return fail(`No song like “${q}”.`); }
  let req = sb.from("coach_takes").select("id,song_id,status,started_at,updated_at,meta,headline:review->>headline").order("started_at", { ascending: false }).limit(Math.min(Math.max(limit || 10, 1), 30));
  if (song) req = req.eq("song_id", song.id);
  const { data, error } = await req;
  if (error) return fail(error.message);
  return ok({ takes: (data || []).map((t) => ({ ...takeHead(t as Json), headline: (t as Json).headline ?? null })) });
}

const LINE_LEGEND = "notes: [target note, note sung (null = not heard), cents off the target (+ sharp), grade (good|ok|off|missed|unclear|unsung), timing in ms (+ late), syllable (_ = held)]; steps: Resonate's own next steps for the line";
const lineOut = (l: Json) => {
  const d = (l.data as Json) || {};
  return { line: Number(l.li) + 1, text: d.text, final: l.final, steps: d.steps || [], went_well: !!d.ok, notes: d.notes || [], octave: d.octave || 0 };
};

async function resolveTake(sb: Sb, take: string | undefined, q: string | undefined): Promise<Json | null> {
  let req = sb.from("coach_takes").select("id,song_id,status,started_at,updated_at,meta,review").order("started_at", { ascending: false }).limit(1);
  if (take && take !== "latest") req = sb.from("coach_takes").select("id,song_id,status,started_at,updated_at,meta,review").eq("id", take).limit(1);
  else if (q) { const s = await findSong(sb, q); if (!s) return null; req = req.eq("song_id", s.id); }
  const { data } = await req;
  return (data?.[0] as Json) || null;
}

export async function getTake(sb: Sb, take: string | undefined, q: string | undefined) {
  const t = await resolveTake(sb, take, q);
  if (!t) return fail("No take found.");
  // (the take just asked for hasn't begun: this one is the take before it)
  const before = (!take || take === "latest") && !q && await pendingSing(sb, t) ? { previous_take: true, note: "This is the take BEFORE the one you just started, which hasn't begun (or didn't start). Don't give feedback on it as if just sung." } : {};
  const { data: lines } = await sb.from("coach_lines").select("li,final,data").eq("take_id", t.id).order("li");
  return ok({ ...takeHead(t), ...before, review: t.review ?? null, legend: LINE_LEGEND, lines: (lines || []).map((l) => lineOut(l as Json)) });
}

// A take an assistant started in the last two minutes that hasn't begun yet (countdown, the
// microphone opening, or cancelled): the latest take is still the one from before the sing
// command (its id is kept with the command), so "the latest take" isn't the one just asked for.
// → "waiting" (the device is counting down / opening the mic), "didnt_start" (it's idle again:
// cancelled, or the mic refused) or null (no such take: the latest take is the one to use).
async function pendingSing(sb: Sb, latest: Json | null): Promise<"waiting" | "didnt_start" | null> {
  const { data } = await sb.from("device_commands").select("args,device_id").eq("action", "sing").eq("status", "done").gte("created_at", new Date(Date.now() - 120000).toISOString()).order("created_at", { ascending: false }).limit(1);
  const c = data?.[0], a = (c?.args as Json) || null;
  if (!a || !("prev_take" in a) || (a.prev_take ?? null) !== ((latest?.id as string) ?? null)) return null;
  const { data: dev } = await sb.from("devices").select("state").eq("id", String(c!.device_id)).maybeSingle();
  const doing = String(((dev?.state as Json) || {}).doing ?? "");
  return ["get-ready", "starting", "sing"].includes(doing) ? "waiting" : "didnt_start";
}
const NOT_STARTED = { status: "not_started", take: null, note: "The take you started hasn't begun yet (the countdown, or the microphone opening). Stay silent and call get_live_lines again." };
const DIDNT_START = { status: "didnt_start", take: null, note: "The take you started didn't begin (cancelled on the page, or the microphone didn't open). Call get_status, then offer to start it again." };

// Long-poll: the lines of the live (else latest) take after `after`, waiting up to `wait` s for one.
// Without a take id, a take just asked for is waited for (not the previous one returned).
export async function getLiveLines(sb: Sb, after: number, wait: number, take?: string) {
  const deadline = Date.now() + Math.min(Math.max(wait || 0, 0), 20) * 1000;
  let t: Json | null = null;
  for (;;) {
    if (!t || take) t = await resolveTake(sb, take, undefined);
    else { const id = String(t.id); const res: { data: unknown } = await sb.from("coach_takes").select("id,song_id,status,started_at,updated_at,meta,review").eq("id", id).maybeSingle(); t = (res.data as Json) || t; }
    const pend = take ? null : await pendingSing(sb, t);
    if (pend === "didnt_start") return ok(DIDNT_START);
    if (pend === "waiting") {
      if (Date.now() >= deadline) return ok(NOT_STARTED);
      t = null;
      await new Promise((r) => setTimeout(r, 1000));
      continue;
    }
    if (!t) return fail("No take yet.");
    const { data: lines } = await sb.from("coach_lines").select("li,final,data").eq("take_id", t.id).gte("li", Math.max(0, Math.floor(after || 0))).order("li");
    const status = takeStatus(t);
    if ((lines && lines.length) || status !== "live" || Date.now() >= deadline) {
      const out = (lines || []).map((l) => lineOut(l as Json));
      return ok({ ...takeHead(t), review: status === "live" ? null : t.review ?? null, legend: LINE_LEGEND, lines: out,
        next_after_line: out.length ? Math.max(...out.map((l) => l.line)) : Math.floor(after || 0), lines_in_song: (t.meta as Json)?.lines ?? null });
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

export async function getProgress(sb: Sb, q: string) {
  const s = await findSong(sb, q);
  if (!s) return fail(`No song like “${q}”.`);
  const { data } = await sb.from("sync_items").select("data").eq("kind", "song_state").eq("id", `${s.id}|history`).eq("deleted", false).maybeSingle();
  const list = ((data?.data as Json)?.list as Json[]) || [];
  return ok({ song: s.id, title: s.title, note: "Scores are 0–1, for your reasoning only — never say them as grades.",
    takes: list.slice(-20).map((h) => {
      const rh = (h.rhythm as Json) || null;
      return { when: ago(Number(h.at)), at: new Date(Number(h.at)).toISOString(), score: h.pct, whole_song: h.whole !== false,
        line_scores: ((h.lines as unknown[]) || []).map((score, i) => ({ line: i + 1, score })),
        rhythm: rh ? { ...rh, obs: ((rh.obs as Json[]) || []).map(({ li, ...o }) => ({ ...o, ...(typeof li === "number" ? { line: li + 1 } : {}) })) } : null };
    }) });
}

async function profilesData(sb: Sb) {
  const { data } = await sb.from("sync_items").select("kind,id,data").in("kind", ["profile", "prefs"]).eq("deleted", false);
  const prefs = (data || []).find((r) => r.kind === "prefs")?.data as Json | undefined;
  const midi = (m: unknown) => { if (typeof m !== "number") return null; const n = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"][((m % 12) + 12) % 12]; return `${n}${Math.floor(m / 12) - 1}`; };
  return (data || []).filter((r) => r.kind === "profile").map((r) => {
    const d = (r.data as Json) || {}, rg = (d.range as Json) || null;
    return { id: r.id, name: d.name, active: prefs?.activeProfile === r.id,
      range: rg ? { lowest: midi(rg.low), highest: midi(rg.high), comfortable: `${midi(rg.comfortLow)}–${midi(rg.comfortHigh)}`, measured: rg.at ? ago(Number(rg.at)) : "preset" } : null };
  });
}
export async function getVoiceProfile(sb: Sb) {
  return ok({ profiles: await profilesData(sb) });
}

const online = (d: Json) => Date.now() - new Date(String(d.seen_at)).getTime() < ONLINE_MS && (d.state as Json)?.visible !== false && !(d.state as Json)?.left;
async function statusData(sb: Sb) {
  const [dev, live, st] = await Promise.all([
    sb.from("devices").select("id,name,remote,seen_at,state").order("seen_at", { ascending: false }),
    sb.from("coach_takes").select("id,song_id,status,started_at,updated_at,meta").eq("status", "live").order("started_at", { ascending: false }).limit(1),
    settings(sb),
  ]);
  const devices = (dev.data || []).map((d) => ({ device: d.id, name: d.name, remote_on: d.remote, online: online(d as Json), seen: ago(d.seen_at), showing: d.state }));
  const remote = devices.find((d) => d.remote_on);
  const lt = live.data?.[0] as Json | undefined;
  return {
    devices,
    remote_device: remote ? remote.name : null,
    hint: remote ? (remote.online ? null : `${remote.name} has its AI button on but isn't in front right now (closed, in the background or asleep) — commands wait until it is.`)
      : "No device has its AI button on — ask the user to tap the AI button at the top of Resonate on the device they're using.",
    live_take: lt && takeStatus(lt) === "live" ? takeHead(lt) : null,
    ...st,
    capabilities: capabilitiesBrief(),
  };
}
export async function getStatus(sb: Sb) {
  return ok(await statusData(sb));
}

// An action of the catalogue (catalog.ts), sent to the device whose AI button is on. The input is
// the tool call's fields plus its args object; only the parameters the action takes go to the page.
export async function control(sb: Sb, input: Json, by = "Assistant") {
  const found = findAction(input.action);
  const scoreAct = found ? !!found.entry.score : String(input.action ?? "").startsWith("score_");
  const no = scoreAct ? failData : fail, yes = scoreAct ? okData : ok;
  if (!found) {
    return no(`No action “${String(input.action ?? "")}”.`, { actions: Object.keys(ACTIONS), details: "get_capabilities describes each action and its parameters." });
  }
  const { name: action, entry } = found;
  const checked = checkParams(action, entry, gather(input, ["action"]));
  if ("error" in checked) return no(checked.error, { details: "get_capabilities lists each action's parameters." });
  const ignored = checked.ignored.length ? { ignored_params: checked.ignored } : {};
  // (corrections: kept here, no device needed — the app picks them up on every device)
  if (entry.server) {
    const a = checked.args as Json;
    const r = action === "correct_bar" ? await correctBar(sb, a, by) : action === "remove_correction" ? await removeCorrection(sb, a)
      : action === "audit_mark" ? await auditMark(sb, a, by) : action === "audit_reset" ? await auditReset(sb, a) : action === "audit_complete" ? await auditComplete(sb, a, by) : await clearCorrections(sb, a);
    return r;
  }
  const { data: devs } = await sb.from("devices").select("id,name,remote,seen_at,state").eq("remote", true).limit(1);
  const d = devs?.[0] as Json | undefined;
  if (!d) return no("No device has its AI button on. Ask the user to tap the AI button at the top of Resonate on the device they're using.");
  const clean: Json = { ...checked.args, by };
  const st = await settings(sb);
  if (action === "sing") {
    clean.delay = st.start_delay_s;
    // (which take was the latest when this was sent: get_live_lines waits for a newer one)
    const { data: lt } = await sb.from("coach_takes").select("id").order("started_at", { ascending: false }).limit(1);
    clean.prev_take = (lt?.[0]?.id as string) ?? null;
  }
  // The song resolved here, so the page gets an exact id (not its own guess at the title).
  if ((action === "open_song" || action === "score_open") && clean.song) {
    const s = await findSong(sb, String(clean.song));
    if (!s) return no(`No song like “${clean.song}”.`, { songs: (await songs(sb)).map((x) => x.title) });
    clean.song = s.id;
  }
  const { data: cmd, error } = await sb.from("device_commands").insert({ device_id: d.id, action, args: clean }).select("id").single();
  if (error || !cmd) return no(`Couldn't send it: ${error?.message ?? "no answer"}`);
  const until = Date.now() + 12000;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 400));
    const { data: row } = await sb.from("device_commands").select("status,result").eq("id", cmd.id).maybeSingle();
    if (row && row.status !== "sent") {
      const r = (row.result as Json) || {};
      const say = action === "sing" ? { now: `${st.start_delay_s ? `Starts in ${st.start_delay_s} s (a "Get ready" countdown, then the count-in)` : "Starts now with the count-in"}. Say a word at most — then stay quiet until the take ends.` } : {};
      return row.status === "done" ? yes({ done: action, on: d.name, ...r, ...say, ...ignored }) : no(String(r.error ?? row.status), { on: d.name, ...r, ...ignored });
    }
  }
  return yes({ sent: action, on: d.name, ...ignored, note: online(d) ? "No answer yet — it may still be loading."
    : entry.starts ? `${d.name} isn't in front right now — this won't start later; ask again once it is.` : `${d.name} isn't in front right now; it will do this when it is (within a minute).` });
}

// What get_capabilities answers: every action and query, live (the tool list itself never changes).
export function capabilities() {
  return okData(capabilitiesData());
}

// read_resonate: a query of the catalogue, by name ("status") or by its tool's name ("get_status").
const str = (v: unknown) => (v === undefined || v === null ? undefined : String(v));
const READERS = {
  status: (sb) => getStatus(sb),
  songs: (sb) => listSongs(sb),
  song: (sb, a) => getSong(sb, String(a.song)),
  takes: (sb, a) => listTakes(sb, str(a.song), Number(a.limit ?? 10)),
  take: (sb, a) => getTake(sb, str(a.take), str(a.song)),
  live_lines: (sb, a) => getLiveLines(sb, Number(a.after_line ?? 0), Number(a.wait_seconds ?? 15), str(a.take)),
  progress: (sb, a) => getProgress(sb, String(a.song)),
  voice_profile: (sb) => getVoiceProfile(sb),
  score_view: (sb) => getScoreView(sb),
  score_xml: (sb, a) => getScoreXml(sb, String(a.song), a.from_measure as number | string | undefined, a.to_measure as number | string | undefined, str(a.part)),
  score_pdf: (sb, a) => getScorePdf(sb, String(a.song), a.page as number | undefined),
  capabilities: () => Promise.resolve(capabilities()),
  corrections: (sb, a) => getCorrections(sb, String(a.song)),
  bars: (sb, a) => getBars(sb, String(a.song), a.from_measure as number | string | undefined, a.to_measure as number | string | undefined),
  audit: (sb, a) => getAudit(sb, String(a.song)),
  audit_batch: (sb, a, by) => getAuditBatch(sb, a, by),
  audit_guide: () => Promise.resolve(okData({ guide: AUDIT_GUIDE })),
  fingering: (sb, a) => getFingering(sb, String(a.song), a.from_measure as number | string | undefined, a.to_measure as number | string | undefined, str(a.hand)),
} satisfies Record<QueryName, (sb: Sb, a: Json, by: string) => Promise<unknown>>;
export function queryName(what: unknown): string {
  return findQuery(what)?.name ?? String(what ?? "");
}
export async function read(sb: Sb, input: Json, by = "Assistant") {
  const found = findQuery(input.what);
  if (!found) return failData(`Nothing called “${String(input.what ?? "")}” to read.`, { what: Object.keys(QUERIES), details: "get_capabilities describes each and its parameters." });
  const checked = checkParams(`read_resonate “${found.name}”`, found.entry, gather(input, ["what"]));
  if ("error" in checked) return (found.entry.score ? failData : fail)(checked.error, { details: "get_capabilities lists each query's parameters." });
  return await READERS[found.name](sb, checked.args, by);
}

// --- Sheet music: the Score on the user's devices, what they highlighted, the song's own files ------

const XML_CAP = 60000; // chars of measures in one get_score_xml answer
const PDF_CAP = 8 * 1024 * 1024;

// The song's row in the synced library (its files' paths), or why there's none.
async function songFiles(sb: Sb, q: string): Promise<{ s: SongRef; data: Json } | { error: string; extra?: Json }> {
  const s = await findSong(sb, q);
  if (!s) return { error: `No song like “${q}”.`, extra: { songs: (await songs(sb)).map((x) => x.title) } };
  const { data } = await sb.from("sync_items").select("data").eq("kind", "song").eq("id", s.id).eq("deleted", false).maybeSingle();
  if (!data?.data) {
    return { error: LIB_ID.test(s.id)
      ? `“${s.title}” isn't in the user's cloud (sync off on its device, the cloud full, or not uploaded yet) — its files can't be read from here.`
      : `“${s.title}” is one of Resonate's bundled samples: it has no files in the user's cloud (get_song has its melody).` };
  }
  return { s, data: data.data as Json };
}
async function download(sb: Sb, path: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const { data, error } = await sb.storage.from("songs").download(path);
  if (error || !data) return null;
  return new Uint8Array(await data.arrayBuffer());
}
async function gunzip(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  return await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
}
function b64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

const PART_RE = /<part(?=[\s>])[^>]*>[\s\S]*?<\/part>/g;
const MEASURE_RE = /<measure(?=[\s>])[^>]*>[\s\S]*?<\/measure>/g;
// The divisions, key, time and clefs in effect after these measures (raw elements, one line).
function inEffect(measures: string[]): string {
  const last: Record<string, string> = {};
  for (const ms of measures) {
    for (const a of ms.match(/<attributes>[\s\S]*?<\/attributes>/g) || []) {
      for (const tag of ["divisions", "key", "time", "transpose"]) {
        const x = a.match(new RegExp(`<${tag}(?=[\\s>])[^>]*>[\\s\\S]*?</${tag}>`));
        if (x) last[tag] = x[0];
      }
      for (const c of a.match(/<clef(?=[\s>])[^>]*>[\s\S]*?<\/clef>/g) || []) last["clef" + (/number="(\d+)"/.exec(c)?.[1] || "1")] = c;
    }
  }
  return Object.values(last).join(" ").replace(/\s*\n\s*/g, " ").replace(/--/g, "- -");
}

// The bars from–to of a MusicXML text (numbers as written; every part, or one), cut at XML_CAP:
// → { out (head + those measures + tail), parts, numbers, a, end, cut } or { error, extra? }.
type Sliced = { out: string; parts: { id: string; name: string; ms: string[] }[]; numbers: string[]; a: number; end: number; cut: boolean; keep: { id: string }[] };
function sliceScore(xml: string, from?: number | string, to?: number | string, part?: string, cap = XML_CAP): Sliced | { error: string; extra?: Json } {
  const head = xml.slice(0, xml.search(/<part(?=[\s>])/));
  const names = new Map<string, string>();
  for (const m of head.matchAll(/<score-part[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/score-part>/g)) names.set(m[1], (/<part-name[^>]*>([^<]*)<\/part-name>/.exec(m[2])?.[1] || "").trim());
  const parts = [...xml.matchAll(PART_RE)].map((m) => {
    const open = /^<part(?=[\s>])[^>]*>/.exec(m[0])![0];
    const id = /\bid="([^"]*)"/.exec(open)?.[1] || "";
    return { id, name: names.get(id) || id, open, ms: m[0].match(MEASURE_RE) || [] };
  });
  if (!parts.length) return { error: "That file has no parts (not MusicXML partwise?)." };
  const numbers = parts[0].ms.map((m, i) => /\bnumber="([^"]*)"/.exec(m)?.[1] ?? String(i + 1));
  const find = (x: number | string | undefined, start = 0) => {
    if (x === undefined || x === null || x === "") return null;
    const t = String(x).trim();
    let i = numbers.indexOf(t, start);
    if (i < 0) i = numbers.indexOf(t);
    return i >= 0 ? i : -1;
  };
  let a = find(from), b = find(to, Math.max(0, a ?? 0));
  const range = `bars ${numbers[0]}–${numbers[numbers.length - 1]}`;
  if (a === -1) return { error: `No measure numbered “${from}” (${range}).` };
  if (b === -1) return { error: `No measure numbered “${to}” (${range}).` };
  a ??= 0;
  b ??= numbers.length - 1; // (from alone: to the end, cut at the cap)
  if (b < a) [a, b] = [b, a];
  let keep = parts;
  if (part) {
    const w = part.trim().toLowerCase();
    keep = parts.filter((p) => p.id.toLowerCase() === w || p.name.toLowerCase().includes(w));
    if (!keep.length) return { error: `No part like “${part}”.`, extra: { parts: parts.map((p) => ({ id: p.id, name: p.name })) } };
  }
  // measures until the cap (every part kept has the same bars)
  let end = a, size = 0;
  while (end <= b) {
    const add = keep.reduce((n, p) => n + (p.ms[end]?.length || 0), 0);
    if (end > a && size + add > cap) break;
    size += add;
    end++;
  }
  const cut = end <= b;
  let body = "";
  for (const p of keep) {
    const carry = a > 0 ? inEffect(p.ms.slice(0, a)) : "";
    body += `${p.open}\n${carry ? `<!-- in effect from earlier bars: ${carry} -->\n` : ""}${p.ms.slice(a, end).join("\n")}\n</part>\n`;
  }
  const tail = xml.slice(xml.lastIndexOf("</part>") + "</part>".length);
  return { out: head + body + tail.trimStart(), parts, numbers, a, end, cut, keep };
}
// The song's MusicXML from the cloud, or why not. → { s, xml } | { error, extra? }
async function cloudXml(sb: Sb, q: string): Promise<{ s: SongRef; xml: string } | { error: string; extra?: Json }> {
  const f = await songFiles(sb, q);
  if ("error" in f) return f;
  const path = (f.data.xml as Json)?.path;
  const gz = typeof path === "string" ? await download(sb, path) : null;
  if (!gz) return { error: `“${f.s.title}”'s MusicXML file isn't in the cloud.` };
  return { s: f.s, xml: await gunzip(gz) };
}
// The corrections applied as the app applies them (public/corrections.js applyItems: each item's
// part, the first measure of that number, replaced).
function withCorrections(xml: string, items: CorrItem[]): string {
  let out = xml;
  for (const it of items) {
    out = out.replace(PART_RE, (p) => {
      const id = /^<part[^>]*\bid="([^"]*)"/.exec(p)?.[1] || "";
      if (it.part && id !== it.part) return p;
      let done = false;
      return p.replace(MEASURE_RE, (m) => (done || barNo(m) !== it.measure ? m : (done = true, it.xml)));
    });
  }
  return out;
}

export async function getScoreXml(sb: Sb, q: string, from?: number | string, to?: number | string, part?: string) {
  const f = await cloudXml(sb, q);
  if ("error" in f) return failData(f.error, f.extra);
  const r = sliceScore(f.xml, from, to, part);
  if ("error" in r) return failData(r.error, r.extra);
  const { numbers, parts, a, end, cut } = r;
  const range = `bars ${numbers[0]}–${numbers[numbers.length - 1]}`;
  const corrN = (await corrRow(sb, f.s.id)).length;
  return okData({
    song: f.s.id, title: f.s.title,
    file: "The song's MusicXML as stored in Resonate (for a PDF import: Audiveris's reading of the PDF after Resonate's import clean-ups). The XML follows as the next content item.",
    parts: parts.map((p) => ({ id: p.id, name: p.name, measures: p.ms.length })),
    measures_in_file: `${numbers.length} (${range}; numbers as written in the file)`,
    ...(corrN ? { corrections: `${corrN} bar${corrN > 1 ? "s" : ""} corrected beside this file (read_resonate corrections) — this is the file as converted` } : {}),
    shown: { from: numbers[a], to: numbers[end - 1], part: part ? r.keep.map((p) => p.id) : "all" },
    ...(cut ? { more: `Cut at ${XML_CAP} characters: ask again with from_measure ${numbers[end]} for the rest (or fewer bars, or one part).`, next_from_measure: numbers[end] } : {}),
  }, [{ type: "text", text: r.out }]);
}

export async function getScorePdf(sb: Sb, q: string, page?: number) {
  const f = await songFiles(sb, q);
  if ("error" in f) return failData(f.error, f.extra);
  const path = (f.data.pdf as Json)?.path;
  if (typeof path !== "string") return failData(`“${f.s.title}” has no PDF in the cloud (only songs read from a PDF with PDF → Song keep one; a PDF that didn't go up stays on its device).`);
  const bytes = await download(sb, path);
  if (!bytes) return failData(`“${f.s.title}”'s PDF isn't in the cloud.`);
  let src: PDFDocument;
  try { src = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false }); } catch (err) { return failData(`The PDF couldn't be read: ${(err as Error).message}`); }
  const pages = src.getPageCount();
  // (no page asked: the one the user's highlight is on, else the first)
  let p = page, why = "asked";
  if (!p) {
    const { data: fc } = await sb.from("score_focus").select("data").eq("song_id", f.s.id).order("updated_at", { ascending: false }).limit(1);
    const fp = Number(((fc?.[0]?.data as Json)?.pdf as Json)?.page);
    p = fp >= 1 && fp <= pages ? fp : 1;
    why = fp >= 1 && fp <= pages ? "the page of the user's highlight" : "the first page";
  }
  if (!(p >= 1 && p <= pages)) return failData(`No page ${page}: the PDF has ${pages} page${pages > 1 ? "s" : ""}.`, { pages });
  const out = await PDFDocument.create();
  const [pg] = await out.copyPages(src, [p - 1]);
  out.addPage(pg);
  const one = await out.save({ useObjectStreams: false }); // (plain objects: any PDF reader takes it)
  if (one.length > PDF_CAP) return failData(`Page ${p} alone is ${Math.round(one.length / 1e6)} MB — too large to send.`);
  return okData({ song: f.s.id, title: f.s.title, pages, page: p, page_chosen: why, bytes: one.length,
    note: `Page ${p} of ${pages} of the song's original PDF, as a one-page PDF (the next content item). Ask with page N for another.` },
  [{ type: "resource", resource: { uri: `resonate://songs/${encodeURIComponent(f.s.id)}/pdf/page-${p}.pdf`, mimeType: "application/pdf", blob: b64(one) } }]);
}

// --- Piano fingering (E7): Resonate's suggestion, worked out on the device, kept as text -----------------

const FING_CAP = 60000; // chars of bars in one answer
const FING_LIST_MAX = 200; // moved / wide entries in one answer
const FING_LEGEND = "Resonate's suggested fingering — a suggestion: other fingerings can be right; say so if the user asks. Each bar: RH / LH = right / left hand; @beat = quarter notes from the bar's start (1 = the downbeat); the note with its octave (C4 = middle C); [ ] = keys struck together, low to high, then their fingers in the same order (1 = thumb, 2 index, 3 middle, 4 ring, 5 little finger); – = no finger suggested (a grace note, or a key the hand can't reach: \"(G3 out of reach)\", listed in wide); \"(written on the treble staff)\" = a note this hand plays though it's written on the other hand's staff (listed in moved: bar, beat, note, staff = where it's written, hand = which plays it, finger); tied notes aren't repeated (the finger that struck one holds it; \"held\" = the hand only holds through the bar); position = where the hand sits, named by the key under its thumb (the ghost hand on Resonate's keyboard). Bars in written order (repeats not unfolded), numbered as in the MusicXML.";
const HAND_SIZE: Record<string, string> = {
  s: "small (a seventh comfortable, an octave at most)",
  m: "medium (an octave comfortable, a ninth at most)",
  l: "large (a ninth comfortable, a tenth at most)",
};
const handSize = (h: unknown) => {
  const s = String(h ?? "");
  return `${HAND_SIZE[s[0]] ?? s}${s.includes("b") ? ", beginner weights (the thumb kept off black keys, fewer hand jumps)" : ""}`;
};

export async function getFingering(sb: Sb, q: string, from?: number | string, to?: number | string, hand?: string) {
  // (the song as the other reads find it — deleted songs hidden — or a song only the Score has opened)
  const [idx, rows] = await Promise.all([songIndex(sb), sb.from("score_fingering").select("song_id,title:data->>title")]);
  const all = [...idx.list];
  for (const r of rows.data || []) if (!idx.gone.has(r.song_id) && !all.some((s) => s.id === r.song_id)) all.push({ id: r.song_id, title: String(r.title || r.song_id), library: LIB_ID.test(r.song_id) });
  const s = pickSong(all, q);
  if (!s) return failData(`No song like “${q}”.`, { songs: all.map((x) => x.title) });
  const { data: row } = await sb.from("score_fingering").select("alg,data,updated_at").eq("song_id", s.id).maybeSingle();
  const d = (row?.data as Json) || null;
  const bars = Array.isArray(d?.bars) ? (d!.bars as Json[]).filter((b) => b && typeof b.text === "string") : [];
  if (!row || !bars.length) {
    return failData("Not worked out yet — open the song on the Score once.", { song: s.id, title: s.title,
      note: "Resonate works the fingering out on the device that shows the song on its Score (a song with a piano part, or a hymn), and shares it once an assistant has connected." });
  }
  const numbers = bars.map((b) => String(b.bar));
  const find = (x: number | string | undefined, start = 0) => {
    if (x === undefined || x === null || x === "") return null;
    const t = String(x).trim();
    let i = numbers.indexOf(t, start);
    if (i < 0) i = numbers.indexOf(t);
    return i >= 0 ? i : -1;
  };
  let a = find(from), b = find(to, Math.max(0, a ?? 0));
  const range = `bars ${numbers[0]}–${numbers[numbers.length - 1]}`;
  if (a === -1) return failData(`No measure numbered “${from}” (${range}).`);
  if (b === -1) return failData(`No measure numbered “${to}” (${range}).`);
  a ??= 0;
  b ??= numbers.length - 1; // (from alone: to the end, cut at the cap)
  if (b < a) [a, b] = [b, a];
  const one = hand === "rh" || hand === "lh" ? hand : null;
  const line = (x: Json) => one ? `Bar ${x.bar} — ${typeof x[one] === "string" ? x[one] : `${one.toUpperCase()}: (rests)`}` : String(x.text);
  const lines: string[] = [];
  let end = a, size = 0;
  while (end <= b) {
    const l = line(bars[end]);
    if (end > a && size + l.length + 1 > FING_CAP) break;
    lines.push(l);
    size += l.length + 1;
    end++;
  }
  const cut = end <= b;
  const shownBars = new Set(numbers.slice(a, end));
  const pick = (list: unknown) => (Array.isArray(list) ? (list as Json[]) : []).filter((x) => x && shownBars.has(String(x.bar)) && (!one || x.hand === one));
  const moved = pick(d!.moved), wide = pick(d!.wide);
  return okData({
    song: s.id, title: s.title,
    about: "Resonate's suggested piano fingering for the song's keyboard part (the piano, or a hymn's two staves), worked out on the device. The bars follow as the next content item.",
    legend: FING_LEGEND,
    hand_size: handSize(d!.hand), algorithm: row.alg, worked_out: ago(String(row.updated_at)),
    bars_in_song: `${numbers.length} (${range}; numbers as written in the MusicXML)`,
    shown: { from: numbers[a], to: numbers[end - 1], hand: one ?? "both" },
    // (moved: the notes a hand plays from the other hand's staff — staff = where it's written, hand = who
    // plays it, finger; wide: keys a hand can't reach at that beat, so no finger)
    moved: moved.slice(0, FING_LIST_MAX), ...(moved.length > FING_LIST_MAX ? { moved_more: moved.length - FING_LIST_MAX } : {}),
    wide: wide.slice(0, FING_LIST_MAX), ...(wide.length > FING_LIST_MAX ? { wide_more: wide.length - FING_LIST_MAX } : {}),
    ...(cut ? { more: `Cut at ${FING_CAP} characters: ask again with from_measure ${numbers[end]} for the rest (or fewer bars, or one hand).`, next_from_measure: numbers[end] } : {}),
  }, [{ type: "text", text: lines.join("\n") }]);
}

const dataUrl = (u: unknown): { data: string; mimeType: string } | null => {
  const m = typeof u === "string" ? /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/s.exec(u) : null;
  return m ? { mimeType: m[1], data: m[2] } : null;
};
const HOW_TO_HIGHLIGHT = "To highlight, the user drags across the notes on the Score (a double-tap on a note highlights just that note or chord); or call control_resonate score_select {from_measure, to_measure, from_beat?, to_beat?}.";
export async function getScoreView(sb: Sb) {
  const [dev, fc] = await Promise.all([
    sb.from("devices").select("id,name,remote,seen_at,state").order("seen_at", { ascending: false }),
    sb.from("score_focus").select("device_id,song_id,data,score_img,pdf_img,updated_at").order("updated_at", { ascending: false }).limit(1),
  ]);
  const devices = (dev.data || []).map((d) => ({ device: d.id, name: d.name, remote_on: d.remote, online: online(d as Json), seen: ago(d.seen_at), page: (d.state as Json)?.page ?? null, score: (d.state as Json)?.score ?? null }));
  const shown = devices.filter((d) => d.online && d.score);
  const f = fc.data?.[0] as Json | undefined;
  const head: Json = {
    devices,
    score_open_on: shown.map((d) => d.name),
    hint: shown.length ? null : "No device shows the Score right now (Resonate's Score). control_resonate score_open {song} opens it on the device whose AI button is on.",
  };
  if (!f) return okData({ ...head, highlight: null, how: HOW_TO_HIGHLIGHT });
  const d = (f.data as Json) || {};
  const on = devices.find((x) => x.device === f.device_id);
  const sel = (on?.score as Json)?.selection as Json | undefined;
  const ms = (d.measures as string[]) || [];
  const span = (d.span as Json | undefined) ?? null;
  // (the same bars — and, from a page that names it (v2), the same span: a chord picked, on the same staff)
  const still = !!(sel && (on?.score as Json)?.song && ((on!.score as Json).song as Json).id === f.song_id && sel.from === ms[0] && sel.to === ms[ms.length - 1] && sameSpan(sel, span));
  const imgs: Content[] = [];
  const si = dataUrl(f.score_img), pi = dataUrl(f.pdf_img);
  head.highlight = {
    device: on?.name ?? f.device_id, song: f.song_id, title: d.title, view: d.view_name ?? d.view, measures: ms.length > 1 ? `${ms[0]}–${ms[ms.length - 1]}` : ms[0],
    when: ago(String(f.updated_at)), still_highlighted: still,
    ...(span ? { span, bars_are: "context: the whole bars the highlight is in" } : {}),
    pdf: d.pdf ?? null,
    pictures: [si ? `1: the bars as Resonate draws them (note names on the heads as the user sees them; the highlight band in blue${span ? " — exactly the highlight, the rest of the bars is context" : ""})` : null, pi ? `${si ? 2 : 1}: the same bars on the original PDF (page ${(d.pdf as Json)?.page ?? "?"}), red border${span ? " round the whole bars (the PDF map knows bars, not notes)" : ""}` : null].filter(Boolean),
    ...(d.xml_note ? { xml_note: d.xml_note } : {}),
  };
  head.how = still ? null : HOW_TO_HIGHLIGHT;
  const more: Content[] = [{ type: "text", text: `The highlighted bars' notes (${String(d.legend ?? "")})\n\n${String(d.text ?? "")}` }];
  if (typeof d.xml === "string" && d.xml) more.push({ type: "text", text: `The view's MusicXML for those bars (as Resonate drew them):\n${d.xml}` });
  if (si) imgs.push({ type: "image", ...si });
  if (pi) imgs.push({ type: "image", ...pi });
  return okData(head, [...more, ...imgs]);
}

// --- Corrections (v161): bars an assistant corrected, kept beside the song (public.score_corrections;
// the app applies them wherever it reads the song: public/corrections.js) ------------------------------

const CORR_MAX = 400; // corrections a song
const BAR_MAX = 60000; // characters a corrected <measure>
type CorrItem = { id: string; part: string; measure: string; xml: string; was: string | null; why: string; by: string; at: string };
// (the engraver's positions left out: compactBars hands bars out without them)
const normXml = (s: string) => s.replace(/\s(?:default|relative)-[xy]="[^"]*"/g, "").replace(/>\s+</g, "><").replace(/\s+/g, " ").trim();

// The song's parts as the cloud file has them, or null when it has no file there (a sample, or not
// uploaded): its bars can't be checked then — a correction is kept with no `was`.
async function cloudParts(sb: Sb, s: SongRef): Promise<{ id: string; name: string; ms: string[] }[] | null> {
  const { data } = await sb.from("sync_items").select("data").eq("kind", "song").eq("id", s.id).eq("deleted", false).maybeSingle();
  const path = ((data?.data as Json)?.xml as Json)?.path;
  const gz = typeof path === "string" ? await download(sb, path) : null;
  if (!gz) return null;
  const xml = await gunzip(gz);
  const head = xml.slice(0, Math.max(0, xml.search(/<part(?=[\s>])/)));
  const names = new Map<string, string>();
  for (const m of head.matchAll(/<score-part[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/score-part>/g)) names.set(m[1], (/<part-name[^>]*>([^<]*)<\/part-name>/.exec(m[2])?.[1] || "").trim());
  return [...xml.matchAll(PART_RE)].map((m) => {
    const id = /\bid="([^"]*)"/.exec(/^<part(?=[\s>])[^>]*>/.exec(m[0])![0])?.[1] || "";
    return { id, name: names.get(id) || id, ms: m[0].match(MEASURE_RE) || [] };
  });
}
// The parts of a MusicXML text: id and name.
function partRefs(xml: string): A.PartRef[] {
  const head = xml.slice(0, Math.max(0, xml.search(/<part(?=[\s>])/)));
  const out: A.PartRef[] = [];
  for (const m of head.matchAll(/<score-part[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/score-part>/g)) out.push({ id: m[1], name: (/<part-name[^>]*>([^<]*)<\/part-name>/.exec(m[2])?.[1] || "").trim() });
  return out;
}
const barNo = (ms: string) => /^<measure[^>]*\bnumber="([^"]*)"/.exec(ms)?.[1] ?? "";

// Well-formed enough to put in a score: one <measure> element, its tags balanced. → the reason, or null.
export function badMeasure(xml: string): string | null {
  if (!/^<measure(?=[\s>])[^>]*>[\s\S]*<\/measure>$/.test(xml)) return "xml must be one whole <measure …>…</measure> element";
  if (xml.length > BAR_MAX) return `xml is over ${BAR_MAX} characters`;
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) return "no DOCTYPE or entities";
  const stack: string[] = [];
  for (const m of xml.replace(/<!--[\s\S]*?-->/g, "").replace(/<\?[\s\S]*?\?>/g, "").matchAll(/<(\/?)([A-Za-z_][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g)) {
    if (m[4]) continue;
    if (!m[1]) stack.push(m[2]);
    else if (stack.pop() !== m[2]) return `tags don't match at </${m[2]}>`;
  }
  if (stack.length) return `<${stack[stack.length - 1]}> isn't closed`;
  if (/<(?![A-Za-z_/!?])/.test(xml.replace(/<!--[\s\S]*?-->/g, ""))) return "a stray < (write &lt;)";
  return null;
}

async function corrRow(sb: Sb, song: string): Promise<CorrItem[]> {
  const { data } = await sb.from("score_corrections").select("data").eq("song", song).maybeSingle();
  const items = (data?.data as Json)?.items;
  return Array.isArray(items) ? items as CorrItem[] : [];
}
async function corrSave(sb: Sb, song: string, items: CorrItem[]) {
  if (!items.length) return await sb.from("score_corrections").delete().eq("song", song);
  return await sb.from("score_corrections").upsert({ song, data: { v: 1, items } }, { onConflict: "user_id,song" });
}
function pickPart(parts: { id: string; name: string }[] | null, part: unknown): { id: string } | { error: string; extra?: Json } {
  const want = String(part ?? "").trim().toLowerCase();
  if (!parts) return { id: want ? String(part).trim() : "" };
  if (!parts.length) return { error: "That file has no parts." };
  if (!want) return { id: parts[0].id };
  const p = parts.find((x) => x.id.toLowerCase() === want) || parts.find((x) => x.name.toLowerCase().includes(want));
  return p ? { id: p.id } : { error: `No part like “${part}”.`, extra: { parts: parts.map((x) => ({ id: x.id, name: x.name })) } };
}

export async function correctBar(sb: Sb, a: Json, by: string) {
  const s = await findSong(sb, String(a.song));
  if (!s) return failData(`No song like “${a.song}”.`, { songs: (await songs(sb)).map((x) => x.title) });
  const measure = String(a.measure).trim();
  const parts = await cloudParts(sb, s);
  const pp = pickPart(parts, a.part);
  if ("error" in pp) return failData(pp.error, pp.extra);
  let was: string | null = null;
  if (parts) {
    const p = parts.find((x) => x.id === pp.id)!;
    was = p.ms.find((m) => barNo(m) === measure) ?? null;
    if (was == null) return failData(`No measure numbered “${measure}” in ${p.name || p.id}.`);
  }
  let xml = String(a.xml ?? "").trim();
  const bad = badMeasure(xml);
  if (bad) return failData(`Not kept: ${bad}.`);
  const n = barNo(xml);
  if (n !== measure) xml = n ? xml.replace(/^(<measure[^>]*\bnumber=")[^"]*"/, `$1${measure}"`) : xml.replace(/^<measure/, `<measure number="${measure}"`);
  xml = withLayout(xml, was);
  if (was != null && normXml(was) === normXml(xml)) return failData("That's the bar as it is already — nothing to correct.");
  const items = (await corrRow(sb, s.id)).filter((x) => !(x.part === pp.id && x.measure === measure));
  if (items.length >= CORR_MAX) return failData(`A song keeps at most ${CORR_MAX} corrections.`);
  items.push({ id: crypto.randomUUID().slice(0, 8), part: pp.id, measure, xml, was, why: String(a.why ?? "").trim().slice(0, 200), by, at: new Date().toISOString() });
  const { error } = await corrSave(sb, s.id, items);
  if (error) return failData(`Couldn't keep it: ${error.message}`);
  return okData({ corrected: { song: s.id, title: s.title, part: pp.id || "(first)", measure }, corrections: items.length,
    note: `Every device shows it now (a small dot on the bar).${parts ? "" : " This song's file isn't in the cloud: the bar couldn't be checked against it."}`,
    ...(await auditAfterCorrection(sb, s, measure, pp.id, parts ? parts.map((p) => ({ id: p.id, name: p.name })) : null)) });
}
export async function removeCorrection(sb: Sb, a: Json) {
  const s = await findSong(sb, String(a.song));
  if (!s) return failData(`No song like “${a.song}”.`);
  const measure = String(a.measure).trim(), want = String(a.part ?? "").trim().toLowerCase();
  const all = await corrRow(sb, s.id);
  const items = all.filter((x) => !(x.measure === measure && (!want || x.part.toLowerCase() === want)));
  if (items.length === all.length) return failData(`No correction of bar ${measure}${want ? ` in ${a.part}` : ""}.`);
  const { error } = await corrSave(sb, s.id, items);
  if (error) return failData(`Couldn't remove it: ${error.message}`);
  return okData({ removed: { song: s.id, measure }, corrections: items.length });
}
export async function clearCorrections(sb: Sb, a: Json) {
  const s = await findSong(sb, String(a.song));
  if (!s) return failData(`No song like “${a.song}”.`);
  const { error } = await corrSave(sb, s.id, []);
  if (error) return failData(`Couldn't clear them: ${error.message}`);
  return okData({ cleared: s.id });
}
export async function getCorrections(sb: Sb, q: string) {
  const s = await findSong(sb, q);
  if (!s) return failData(`No song like “${q}”.`);
  const items = await corrRow(sb, s.id);
  if (!items.length) return okData({ song: s.id, title: s.title, corrections: [] });
  const parts = await cloudParts(sb, s);
  return okData({
    song: s.id, title: s.title,
    corrections: items.map((x) => {
      const now = parts?.find((p) => p.id === x.part)?.ms.find((m) => barNo(m) === x.measure);
      const stale = x.was != null && parts ? (now == null ? "the bar is gone" : normXml(now) !== normXml(x.was)) : false;
      return { part: x.part, measure: x.measure, why: x.why, by: x.by, when: ago(x.at), stale, xml: x.xml };
    }),
    note: "stale: the song was converted again (or edited) since — check those bars against the PDF again; correct_bar again, or remove_correction.",
  });
}
// --- Auditing a song against its PDF without a device (v188): the PDF's systems cut by a device
// (public/barshare.js → public.score_bars), the audit's state (public.score_audit, audit.ts: batches,
// a disposition per bar, tied to the file's sha — v190) -------------------------------------------------

const BARS_MAX = 8;      // bars in one read_resonate bars answer
const BARS_PICS = 4;     // pictures in one answer

// The song's bar numbers in order: the cloud MusicXML's first part, else the cut pages'.
async function barNumbers(sb: Sb, s: SongRef): Promise<string[] | null> {
  const parts = await cloudParts(sb, s);
  if (parts?.length) return parts[0].ms.map((m, i) => barNo(m) || String(i + 1));
  const { data } = await sb.from("score_bars").select("page,measures").eq("song", s.id).order("page");
  const all = (data || []).flatMap((r) => (r.measures as string[]) || []);
  return all.length ? all : null;
}
function rangeIdx(numbers: string[], from: unknown, to: unknown): { a: number; b: number } | { error: string } {
  const range = `bars ${numbers[0]}–${numbers[numbers.length - 1]}`;
  const a = numbers.indexOf(String(from ?? "").trim());
  if (a < 0) return { error: `No measure numbered “${from}” (${range}).` };
  if (to === undefined || to === null || to === "") return { a, b: a };
  let b = numbers.indexOf(String(to).trim(), a);
  if (b < 0) b = numbers.indexOf(String(to).trim());
  if (b < 0) return { error: `No measure numbered “${to}” (${range}).` };
  return b < a ? { a: b, b: a } : { a, b };
}
// The song's file version now (sync's sha256 of the stored MusicXML), or null.
async function songSha(sb: Sb, id: string): Promise<string | null> {
  const { data: row } = await sb.from("sync_items").select("data").eq("kind", "song").eq("id", id).eq("deleted", false).maybeSingle();
  const sha = (row?.data as Json)?.sha;
  return typeof sha === "string" ? sha : null;
}

// The print's lines holding some bars: [text label, image] pairs, ≤ BARS_PICS lines.
async function pdfPictures(sb: Sb, s: SongRef, want: Set<string>) {
  const { data: meta } = await sb.from("score_bars").select("page,sha,measures").eq("song", s.id).order("page");
  if (!meta?.length) return null;
  const pages = meta.filter((r) => ((r.measures as string[]) || []).some((m) => want.has(m))).map((r) => r.page as number);
  const pics: Content[] = [], shown: Json[] = [];
  if (pages.length) {
    const { data: rows } = await sb.from("score_bars").select("page,data").eq("song", s.id).in("page", pages).order("page");
    for (const r of rows || []) {
      for (const sys of (((r.data as Json)?.systems as Json[]) || [])) {
        const ms = (sys.measures as string[]) || [];
        if (!ms.some((m) => want.has(m)) || shown.length >= BARS_PICS) continue;
        pics.push({ type: "text", text: `PDF page ${r.page}, the line with bars ${ms[0]}–${ms[ms.length - 1]}:` });
        pics.push({ type: "image", data: String(sys.img), mimeType: "image/jpeg" });
        shown.push({ page: r.page, bars: `${ms[0]}–${ms[ms.length - 1]}` });
      }
    }
  }
  return { meta, pics, shown };
}
// Some bars' MusicXML, compact: no file header; per part its id, name and what's in effect at the first
// bar (divisions, key, time, clefs), then the measures with the engraver's positions taken out
// (default-x / -y, relative-x / -y: they don't change what's played, and correct_bar doesn't need them).
function compactBars(xml: string, measures: string[]): string {
  const head = xml.slice(0, xml.search(/<part(?=[\s>])/));
  const names = new Map<string, string>();
  for (const m of head.matchAll(/<score-part[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/score-part>/g)) names.set(m[1], (/<part-name[^>]*>([^<]*)<\/part-name>/.exec(m[2])?.[1] || "").trim());
  const want = new Set(measures);
  let out = "";
  for (const pm of xml.matchAll(PART_RE)) {
    const id = /^<part[^>]*\bid="([^"]*)"/.exec(pm[0])?.[1] || "";
    const ms = pm[0].match(MEASURE_RE) || [];
    const i0 = ms.findIndex((m) => want.has(barNo(m)));
    if (i0 < 0) continue;
    const carry = i0 > 0 ? inEffect(ms.slice(0, i0)) : "";
    out += `<!-- part ${id}${names.get(id) ? ` “${names.get(id)}”` : ""}${carry ? `; in effect: ${carry}` : ""} -->\n`;
    for (const m of ms) if (want.has(barNo(m))) out += compactMeasure(m) + "\n";
  }
  return out;
}
// One measure without what only lays out the page (positions, <print>, the bar's width) — correct_bar
// puts the <print> and width back from the bar as it was — and one element a line.
function compactMeasure(m: string): string {
  return m.replace(/\s(?:default|relative)-[xy]="[^"]*"/g, "")
    .replace(/<print\b[^>]*\/>|<print\b[^>]*>[\s\S]*?<\/print>/g, "")
    .replace(/^(<measure\b[^>]*?)\swidth="[^"]*"/, "$1")
    .replace(/>\s+</g, "><")
    .replace(/<(note|backup|forward|attributes|direction|barline|harmony|sound|figured-bass)\b/g, "\n  <$1")
    .replace(/<\/measure>$/, "\n</measure>");
}
// The bars that end a printed line (the bar after them starts a new system or page): batches end there.
function lineEnds(ms: string[]): Set<string> {
  const out = new Set<string>();
  for (let i = 1; i < ms.length; i++) if (/<print\b[^>]*\bnew-(?:system|page)="yes"/.test(ms[i])) out.add(barNo(ms[i - 1]) || String(i));
  if (ms.length) out.add(barNo(ms[ms.length - 1]) || String(ms.length));
  return out;
}
// A corrected bar sent without the layout the compact form leaves out: put it back from the bar as it was.
function withLayout(xml: string, was: string | null): string {
  if (!was) return xml;
  let out = xml;
  const pr = /<print\b[^>]*\/>|<print\b[^>]*>[\s\S]*?<\/print>/.exec(was)?.[0];
  if (pr && !/<print\b/.test(out)) out = out.replace(/^(<measure\b[^>]*>)/, `$1${pr}`);
  const w = /^<measure\b[^>]*\swidth="([^"]*)"/.exec(was)?.[1];
  if (w && !/^<measure\b[^>]*\swidth=/.test(out)) out = out.replace(/^<measure\b([^>]*?)(\/?)>/, `<measure$1 width="${w}"$2>`);
  return out;
}

export async function getBars(sb: Sb, q: string, from?: number | string, to?: number | string) {
  const s = await findSong(sb, q);
  if (!s) return failData(`No song like “${q}”.`, { songs: (await songs(sb)).map((x) => x.title) });
  const { data: meta } = await sb.from("score_bars").select("page,sha,measures").eq("song", s.id).order("page");
  if (!meta?.length) {
    return failData("The PDF's bars aren't ready for this song yet.", { song: s.id, title: s.title,
      note: "A device that has this song's PDF cuts it into its systems by itself, within a minute of opening Resonate (signed in, with an assistant connected). Until then: get_score_view on a device showing the Score (control_resonate score_select those bars first), or get_score_pdf." });
  }
  const numbers = meta.flatMap((r) => (r.measures as string[]) || []);
  const fromN = from ?? numbers[0];
  const r0 = rangeIdx(numbers, fromN, to ?? fromN);
  if ("error" in r0) return failData(r0.error);
  const b = Math.min(r0.b, r0.a + BARS_MAX - 1);
  const want = new Set(numbers.slice(r0.a, b + 1));
  const pp = (await pdfPictures(sb, s, want))!;
  const items = await corrRow(sb, s.id);
  const cx = await cloudXml(sb, s.id);
  let notes: Content[] = [], corrected: string[] = [], stale = false;
  const sha = await songSha(sb, s.id);
  if (!("error" in cx)) {
    notes = [{ type: "text", text: `The bars as Resonate reads them now${items.length ? " (corrections applied)" : ""}:\n${compactBars(withCorrections(cx.xml, items), [...want])}` }];
    corrected = items.filter((x) => want.has(x.measure)).map((x) => `${x.measure}${x.part ? ` (${x.part})` : ""}`);
    stale = !!sha && meta.some((m) => m.sha && m.sha !== sha);
  }
  const audit = A.load((await auditData(sb, s.id)), sha);
  return okData({
    song: s.id, title: s.title,
    bars: `${numbers[r0.a]}–${numbers[b]}`, ...(b < r0.b ? { more: `At most ${BARS_MAX} bars an answer: ask again from_measure ${numbers[b + 1]}.`, next_from_measure: numbers[b + 1] } : {}),
    pictures: pp.shown, ...(corrected.length ? { corrected_here: corrected } : {}),
    ...(stale ? { stale: "These pictures were cut from an older conversion of the song: bar numbers may not match the notes. Compare carefully, or wait for a device to cut it again." } : {}),
    ...("error" in cx ? { notes_missing: cx.error } : {}),
    ...(audit.batch ? A.nextCall(audit, s.id, numbers, sha, undefined, "error" in cx ? null : partRefs(cx.xml)) : { audit: "Looking at bars here doesn't record them as checked: an audit goes through read_resonate audit_batch and control_resonate audit_complete." }),
  }, [...pp.pics, ...notes]);
}

async function auditData(sb: Sb, song: string): Promise<unknown> {
  const { data } = await sb.from("score_audit").select("data").eq("song", song).maybeSingle();
  return data?.data ?? null;
}
async function auditSave(sb: Sb, song: string, a: A.Audit) {
  return await sb.from("score_audit").upsert({ song, data: a, updated_at: new Date().toISOString() }, { onConflict: "user_id,song" });
}
// The song, its bar numbers, its file version, its parts, the bars ending a printed line and its audit.
type AuditCtx = { s: SongRef; numbers: string[]; sha: string | null; audit: A.Audit; parts: A.PartRef[] | null; ends: Set<string> | null };
async function auditCtx(sb: Sb, q: string): Promise<AuditCtx | { error: ReturnType<typeof failData> }> {
  const s = await findSong(sb, q);
  if (!s) return { error: failData(`No song like “${q}”.`, { songs: (await songs(sb)).map((x) => x.title) }) };
  const [cp, sha, d] = await Promise.all([cloudParts(sb, s), songSha(sb, s.id), auditData(sb, s.id)]);
  const numbers = cp?.length ? cp[0].ms.map((m, i) => barNo(m) || String(i + 1)) : await barNumbers(sb, s);
  if (!numbers) return { error: failData(`“${s.title}” has no notes in the cloud to audit.`) };
  return { s, numbers, sha, audit: A.load(d, sha), parts: cp?.length ? cp.map((p) => ({ id: p.id, name: p.name })) : null, ends: cp?.length ? lineEnds(cp[0].ms) : null };
}
// Where the task stands and the exact next call — on every audit answer.
const auditNext = (c: AuditCtx, a: A.Audit) => ({ task: A.task(a, c.numbers, c.sha, c.parts), ...A.nextCall(a, c.s.id, c.numbers, c.sha, undefined, c.parts, c.ends) });

export async function getAudit(sb: Sb, q: string) {
  const c = await auditCtx(sb, q);
  if ("error" in c) return c.error;
  const { s, numbers, sha, audit, parts } = c;
  const [items, bars] = await Promise.all([corrRow(sb, s.id), sb.from("score_bars").select("page").eq("song", s.id)]);
  return okData({
    song: s.id, title: s.title,
    progress: A.progress(audit, numbers, sha, parts),
    corrections: items.map((x) => `${x.measure}${x.part ? ` (${x.part})` : ""}`),
    pdf_pictures: bars.data?.length ? "ready" : "not cut yet — a device with the song's PDF does it on its own once Resonate is open there; meanwhile get_score_view on a device showing the Score",
    last_activity: audit.at ? ago(audit.at) : null,
    ...auditNext(c, audit),
  });
}

const BATCH_RULES = (multi: boolean) => `Judge only these bars (a picture is a whole printed line). Check every bar in full: every part, every staff, every voice — notes, rests, rhythms (each voice fills the bar), ties, tuplets, accidentals against the sounding pitch, clefs, lyrics; a part missing or empty where the print has music is an error. Finding or fixing one error doesn't end a bar: keep checking the rest of it. Clear misreads: control_resonate correct_bar, one part's bar a call; send the whole <measure> as given here (its page layout is put back for you); a correction must be right as drawn too (a changed pitch: its <accidental> added, changed or removed; the later notes of that step in the bar). A correction is never a check. Then ALWAYS close the batch with audit_complete${multi ? " — a status per part: ok, corrected (it now matches the print in full), unsure (note), error (note: still wrong) or not_reviewed; a bar counts as ok / corrected only when every part is, else it stays to review as partial" : " — a disposition for every bar you looked at"}; bars you didn't get to: not_reviewed. A bar you can't settle: unsure with a note, and go on. Its answer brings the next batch: keep going until task.complete is true.`;

// A batch's answer: its bars' pictures and notes, the rules, the exact audit_complete call.
async function batchPayload(sb: Sb, c: AuditCtx, audit: A.Audit, b: A.Batch, o: { resumed?: boolean; by: string; pictures?: boolean }) {
  const { s, numbers, sha, parts } = c;
  const want = new Set(b.measures);
  const [items, pp, cx] = await Promise.all([corrRow(sb, s.id), o.pictures === false ? null : pdfPictures(sb, s, want), cloudXml(sb, s.id)]);
  const content: Content[] = [...(pp?.pics || [])];
  if (!("error" in cx)) content.push({ type: "text", text: `Bars ${b.measures.join(", ")} as Resonate reads them now${items.some((x) => want.has(x.measure)) ? " (corrections applied)" : ""} — page layout left out:\n${compactBars(withCorrections(cx.xml, items), b.measures)}` });
  const multi = !!parts && parts.length > 1;
  // (bars partly reviewed before: what's done, what's left)
  const before = multi ? b.measures.filter((m) => A.stateOf(audit, m, sha, parts) === "partial").map((m) => ({ measure: m, done: A.partStates(audit.checks[m], parts!).filter((x) => x.st !== "not_reviewed" && x.st !== "error").map((x) => `${x.part} ${x.st}`), left: A.partsLeft(audit, m, parts!) })) : [];
  const data: Json = {
    batch: b.id, measures: b.measures,
    ...(multi ? { parts: parts!.map((p) => ({ id: p.id, name: p.name })) } : {}),
    ...(before.length ? { partly_reviewed: before } : {}),
    ...(o.resumed ? { resumed: `This batch was opened ${ago(b.opened) ?? "earlier"}${b.by && b.by !== o.by ? ` by ${b.by}` : ""} and isn't closed: finish it first (a new one opens only after audit_complete).` } : {}),
    ...(b.corrected.length ? { corrected_in_batch: b.corrected } : {}),
    pictures: pp ? pp.shown : "left out (pictures: false)",
    ...(pp && !pp.shown.length ? { pictures_missing: "No picture of these bars yet — a device with the song's PDF cuts them once Resonate is open there. Don't call a bar ok without seeing it: not_reviewed." } : {}),
    ...("error" in cx ? { notes_missing: cx.error } : {}),
    rules: BATCH_RULES(multi),
  };
  return { data, content };
}

// The next batch of an audit (or the one still open — whoever opened it): its bars' pictures and notes,
// and the exact audit_complete call to close it. from_measure + to_measure (or whole_song) set the
// audit's scope — what "done" means.
export async function getAuditBatch(sb: Sb, a: Json, by = "Assistant") {
  const c = await auditCtx(sb, String(a.song));
  if ("error" in c) return c.error;
  const { s, numbers, sha, parts } = c;
  const now = new Date().toISOString();
  let audit = c.audit, scoped = false;
  const has = (k: string) => a[k] !== undefined && a[k] !== null && a[k] !== "";
  if (!audit.batch && (a.whole_song === true || has("to_measure"))) {
    const sc = a.whole_song === true ? A.setScope(audit, numbers, null, null) : A.setScope(audit, numbers, has("from_measure") ? String(a.from_measure) : null, String(a.to_measure));
    if ("error" in sc) return failData(sc.error);
    audit = sc; scoped = true;
  }
  const o = A.openBatch(audit, numbers, sha, { size: has("size") ? Number(a.size) : undefined, from: has("from_measure") && !scoped ? String(a.from_measure) : undefined, by, id: crypto.randomUUID().slice(0, 6), now, parts, ends: c.ends });
  if ("error" in o) return failData(o.error!);
  if (!o.batch) {
    if (scoped) await auditSave(sb, s.id, { ...o.audit, at: now });
    return okData({ song: s.id, title: s.title, progress: A.progress(o.audit, numbers, sha, parts), ...auditNext(c, o.audit) });
  }
  if (!o.resumed) {
    const { error } = await auditSave(sb, s.id, o.audit);
    if (error) return failData(`Couldn't open a batch: ${error.message}`);
  }
  const bp = await batchPayload(sb, c, o.audit, o.batch, { resumed: o.resumed, by, pictures: a.pictures !== false });
  return okData({ song: s.id, title: s.title, ...bp.data, ...auditNext(c, o.audit) }, bp.content);
}

export async function auditComplete(sb: Sb, a: Json, by = "Assistant") {
  const c = await auditCtx(sb, String(a.song));
  if ("error" in c) return c.error;
  const { s, numbers, sha, parts } = c;
  const items = await corrRow(sb, s.id);
  const corrections = new Set(items.flatMap((x) => [x.measure, `${x.measure}|${x.part || parts?.[0]?.id || ""}`]));
  const now = new Date().toISOString();
  const r = A.complete(c.audit, { batch: String(a.batch ?? ""), results: a.results, abandon: a.abandon === true, corrections, sha, now, by, numbers, parts });
  if ("error" in r) return failData(r.error!, { ...(r.details ? { details: r.details } : {}), ...auditNext(c, c.audit) });
  let audit = r.audit;
  const result = { ...(r.result as Json) };
  delete result.progress;
  const pr = A.progress(audit, numbers, sha, parts);
  const progress = { reviewed: pr.reviewed, of: pr.bars, scope: pr.scope, ...(pr.partial ? { partial: pr.partial } : {}), ...(pr.unsure ? { unsure: pr.unsure } : {}), ...(pr.corrected ? { corrected: pr.corrected } : {}), complete: pr.complete };
  // (the next batch comes with this answer: no call between two batches, no answer that reads as an end)
  let next: Awaited<ReturnType<typeof batchPayload>> | null = null;
  if (!pr.complete && !result.repeated && a.next !== false && !audit.batch) {
    const o = A.openBatch(audit, numbers, sha, { by, id: crypto.randomUUID().slice(0, 6), now, parts, ends: c.ends });
    if (!("error" in o) && o.batch) { audit = o.audit; next = await batchPayload(sb, c, audit, o.batch, { by, pictures: a.pictures !== false }); }
  }
  if (!result.repeated) {
    const { error } = await auditSave(sb, s.id, audit);
    if (error) return failData(`Couldn't record it: ${error.message} — call audit_complete again with the same batch.`);
  }
  return okData({ song: s.id, ...result, progress, ...(next ? { next_batch: next.data } : {}), ...auditNext(c, audit) }, next?.content);
}

// (2026-12-07.2's audit_mark: kept for old chats — bars looked at, outside a batch)
export async function auditMark(sb: Sb, a: Json, by = "Assistant") {
  const c = await auditCtx(sb, String(a.song));
  if ("error" in c) return c.error;
  const { s, numbers, sha, audit, parts } = c;
  if (parts && parts.length > 1) return failData("This song has several parts: bars are recorded part by part — read_resonate audit_batch, then control_resonate audit_complete with a status per part.", A.nextCall(audit, s.id, numbers, sha, undefined, parts));
  const r = rangeIdx(numbers, a.from_measure, a.to_measure);
  if ("error" in r) return failData(r.error);
  const bars = numbers.slice(r.a, r.b + 1);
  const status = String(a.status ?? "ok") === "unsure" ? "unsure" : "ok";
  const note = String(a.note ?? "").trim().slice(0, 300);
  if (status === "unsure" && !note) return failData("unsure needs a note: what you couldn't tell.");
  const corrected = new Set((await corrRow(sb, s.id)).map((x) => x.measure));
  const now = new Date().toISOString();
  const checks = { ...audit.checks };
  for (const n of bars) checks[n] = { st: status === "unsure" ? "unsure" : corrected.has(n) ? "corrected" : "ok", sha, at: now, by, ...(a.part ? { part: String(a.part) } : {}), ...(note ? { note } : {}) };
  const next: A.Audit = { ...audit, checks, at: now };
  const { error } = await auditSave(sb, s.id, next);
  if (error) return failData(`Couldn't keep it: ${error.message}`);
  return okData({ marked: { song: s.id, bars: bars.length > 1 ? `${bars[0]}–${bars[bars.length - 1]}` : bars[0], status }, progress: A.progress(next, numbers, sha), ...A.nextCall(next, s.id, numbers, sha) });
}
export async function auditReset(sb: Sb, a: Json) {
  const s = await findSong(sb, String(a.song));
  if (!s) return failData(`No song like “${a.song}”.`);
  const { error } = await sb.from("score_audit").delete().eq("song", s.id);
  if (error) return failData(`Couldn't reset it: ${error.message}`);
  return okData({ reset: s.id, next_action: `read_resonate audit_batch {song: "${s.id}"} starts again from the first bar.` });
}
// After correct_bar: where the audit stands (inside a batch: noted for audit_complete; outside one: a
// check of that bar no longer holds).
const NOT_A_CHECK = "Saving a correction doesn't check the bar: keep checking the rest of it — every part, staff and voice — against the print, and record it with audit_complete (in an audit).";
async function auditAfterCorrection(sb: Sb, s: SongRef, measure: string, part: string, parts: A.PartRef[] | null) {
  try {
    const d = await auditData(sb, s.id);
    if (!d) return { reminder: NOT_A_CHECK, audit_pending: false, note_audit: "Outside an audit: this bar isn't recorded as checked." };
    const [numbers, sha] = await Promise.all([barNumbers(sb, s), songSha(sb, s.id)]);
    const r = A.noteCorrection(A.load(d, sha), measure, new Date().toISOString(), part || undefined);
    await auditSave(sb, s.id, r.audit);
    return { reminder: NOT_A_CHECK, ...(numbers?.length ? { task: A.task(r.audit, numbers, sha, parts) } : {}), ...A.nextCall(r.audit, s.id, numbers || [], sha, undefined, parts), ...(r.inBatch ? {} : { note_audit: r.audit.batch ? `Bar ${measure} isn't in the open batch (${r.audit.batch.measures.join(", ")}).` : "Outside an audit batch: this bar isn't recorded as checked." }) };
  } catch { return {}; }
}

export const AUDIT_GUIDE = `Auditing a song against its PDF ("fix up this song", "look for errors", "check bars 12–20"). No device needs to be open. The server keeps the audit's state; it resumes where it stopped, with any assistant.
THE TASK: when the user asks you to audit, check or fix a song, the task is every bar of its scope — the whole song, or the bars the user named (read_resonate audit_batch {song, from_measure, to_measure} sets those; whole_song: true sets the song back). A batch is a unit of work, not the task. You are done only when an answer's task.complete is true. Until then, after each batch go straight on with the next — every answer's next_action names the exact call, and audit_complete's answer already holds the next batch (next_batch, with its pictures and notes). Don't stop to summarise, and don't ask the user whether to continue: a progress line ("bars 1–12 done, 3 corrected — going on") is an interim update, then you carry on in the same turn.
1. read_resonate audit_batch {song}: the next bars to review — a printed line or so (size 1–8 to choose) — with pictures of the original PDF's lines holding them and their notes as Resonate reads them now (compact: positions and page layout left out). If a batch is still open (yours or an earlier conversation's), it hands that one back: finish it.
2. Check the WHOLE bar: every part, every staff of each, every voice of each staff — nothing counts as checked because another part was. A part that is missing, empty or cut short where the print has music is an error. Compare: pitches (with the key and accidentals) — and whether each written accidental agrees with the sounding pitch: a note whose <alter> differs from what the key and the bar's earlier accidentals imply needs an <accidental> showing it, and an <accidental> must name the note's real alter — a mismatch either way is a misread to correct; rhythms (each voice fills its bar; no tuplet the print doesn't have), ties, rests, clefs, key / time changes, the lyrics under the tune. Only what is clearly wrong against the print — not engraving (beaming, stems, spacing). Judge only the batch's bars.
3. Each clear misread: control_resonate correct_bar {song, measure, part, xml, why} — the whole corrected <measure> of that part as the batch gave it (its page layout is put back for you), everything you aren't fixing kept as it is; why = a few words ("G4 read as A4"). One part's bar a call. Finding or fixing an error never ends a bar: after each correction, go on through the rest of that part and the bar's other parts. You are responsible for the notation as well as the sound: Resonate draws your MusicXML as written and adds no accidental for you. Changing a pitch means deciding its <accidental> too (add, change or remove), from the key signature and the accidentals earlier in the bar on that staff and octave, and checking the notes after it in the bar on the same step (one you've changed or cancelled can change theirs). Changing a length means <type> and <dot> agree with <duration>. Before sending, read the bar back as a musician would from its drawing alone: it must show the print's notes.
4. ALWAYS close the batch: control_resonate audit_complete {song, batch, results}. A song of several parts (audit_batch lists them) is recorded part by part: results: [{measure, parts: [{part, status, note?}]}], one entry per part, each covering all of that part's staves and voices — ok (matches the print in sound and in notation), corrected (you corrected it AND it now matches the print in full), unsure (you can't tell confidently: note; don't guess a correction), error (still wrong — not fixed yet: note what), not_reviewed (you didn't get to it). The bar's status is derived: ok / corrected only when every part is; any part not reviewed or with an error left makes it partial — recorded, and it stays to review. A song of one part: results: [{measure, status}] (the same statuses but error). Bars left out stay to review. Retrying the same call is safe. Nothing counts as checked until audit_complete — a correction alone doesn't.
5. Don't get stuck: a bar you can't settle after a careful look — record it unsure (or error) with a note and go on. The audit moves forward through the song; bars left partial come back at the end, when everything else is reviewed — fix what you can then, and record what you can't as unsure with a note (error is for an error you'll still fix). Never spend batch after batch on one bar while others wait.
6. audit_complete's answer: what was recorded, progress, task, and next_batch — review that batch now (step 2), then audit_complete it, and so on. (next: false leaves it out; then call next_action.)
7. When task.complete is true: read_resonate audit {song} to confirm it, then tell the user what you corrected, the bars left unsure, and any still partial. That ends the task.
If you must stop before that (a tool keeps failing, you've hit a limit of your own, the user asks you to): close the open batch first (not_reviewed for what you didn't look at; abandon: true if you looked at nothing) and tell the user plainly why you stopped, the bars done and the bars left — the audit resumes from there in any conversation.
If the pictures aren't ready: a device with the song's PDF cuts them once Resonate is open there; meanwhile mark those bars not_reviewed and say so. read_resonate bars {song, from_measure, to_measure} looks at any bars without an audit; light edits the user asks for: correct_bar alone.`;
