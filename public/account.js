// Account page (v221: signing in, making an account and the password are Passport's —
// www.jimbo84.com/passport/, auth.js). Here: who's signed in, Resonate's cloud for this account
// (approved in Passport), this device's sync, and Sign out.
//
// What's on the device (space.js): a new account takes the signed-out data with it (adopt);
// signing in to an existing account shelves it and brings the account's from the cloud (enter,
// then sync.js); signing out removes the account's data from the device and brings the shelved
// data back (leave). Passport sends people back here (?signedin=1, or ?then=<page> when another
// page found a session this device hadn't taken up yet — nav.js) so that happens before the app.
import { supabase, savedUser, STORAGE_KEY, PASSPORT, passportSignIn, accountUrl } from "./auth.js?v=231";
import { ensureSpace, activeSpace, adopt, enter, leave, park } from "./space.js?v=231";

const ADOPT = "resonate.adopt"; // { email: null, at }: this device left for Passport to sign in or make an account
const SYNC_OFF = "resonate.sync.off"; // (sync.js OFF_KEY: this device doesn't sync)

// (in the shell the page is a sheet — shell/places.js — and its ids are looked up there first)
const root = () => window.resonateAccount?.root || document;
const $ = (id) => window.resonateAccount?.root?.querySelector(`#${id}`) || document.getElementById(id);
const inShell = !!window.resonateAccount?.root;
const msg = $("msg");
const views = ["out", "in"];
let view = null;
const show = (v) => { view = v; for (const x of views) $(`v-${x}`).hidden = x !== v; };
const say = (text = "", kind = "") => { msg.textContent = text; msg.dataset.kind = kind; };
const saved = savedUser();

// Where to go once a session from Passport has settled: the app, or the page that sent us here
// (only a page of this app, next to this one).
const params = new URLSearchParams(location.search);
const after = (() => {
  if (params.get("signedin") === "1") return "./";
  const t = params.get("then");
  if (!t) return null;
  try {
    const here = new URL("./", location.href), to = new URL(t, here);
    return to.origin === here.origin && to.pathname.startsWith(here.pathname) && !/account\.html$/.test(to.pathname) ? to.href : null;
  } catch { return null; }
})();
if (params.has("signedin") || params.has("then") || params.has("signin")) history.replaceState(null, "", location.pathname);

// Switching whose data the device shows waits for a sync pass under way in any tab (they hold
// this lock), so none writes into the space that comes next (at most 20 s).
function withSyncLock(fn) {
  if (!navigator.locks) return Promise.resolve().then(fn);
  let signal;
  try { signal = AbortSignal.timeout(20000); } catch {}
  return navigator.locks.request("resonate-sync", signal ? { signal } : {}, fn)
    .catch((err) => (err?.name === "TimeoutError" || err?.name === "AbortError" ? fn() : Promise.reject(err)));
}
// A request that couldn't reach the server (offline, flaky signal): say so plainly instead of
// the browser's own message ("Load failed").
const offline = (e) => !!e && (e.status === 0 || e.name === "AuthRetryableFetchError" || !navigator.onLine
  || (e.name === "TypeError" && /fetch|load failed|network/i.test(e.message || "")));
const sayError = (e) => say(offline(e) ? "No connection." : e?.message || "Something went wrong — try again.", "error");

let session = null;
let sb = null;       // the client, once the library has loaded
function render() {
  if (session) {
    show("in");
    const email = session.user?.email || "";
    $("who").textContent = email;
    $("face").textContent = (email[0] || "?").toUpperCase();
    showCloud();
  } else show("out");
}

// Invite-only: an account's cloud features stay off until Passport's admin approves it for
// Resonate (passport.me(): this account's status for each app). Shown under the email; nothing
// when it can't be read (offline). An approved account can turn the sync off on this device.
const CLOUD = { approved: "Cloud on", pending: "Waiting for approval", denied: "Not approved", revoked: "Access removed" };
async function showCloud() {
  const el = $("cloud"), id = session?.user?.id;
  if (el.dataset.uid !== id) { el.hidden = true; $("sync-row").hidden = true; $("assist").hidden = true; $("ask").hidden = true; $("admin").hidden = true; } // (another account's, until read)
  if (!id || !sb) return;
  const { data: me, error } = await sb.schema("passport").rpc("me");
  if (session?.user?.id !== id) return;
  try { if (me?.admin) localStorage.setItem("resonate.admin", id); else if (!error) localStorage.removeItem("resonate.admin"); } catch {}
  showAdmin(!!me?.admin);
  const status = me?.apps?.find((a) => a.id === "resonate")?.status || null;
  const on = status === "approved" && !me?.suspended;
  el.dataset.uid = id;
  el.hidden = !!error || !me;
  $("sync-row").hidden = el.hidden || !on;
  $("assist").hidden = el.hidden || !on;
  if (!$("assist").hidden) showAssist();
  $("ask").hidden = el.hidden || !!status;
  if (el.hidden) return;
  el.dataset.on = on ? "true" : status === "pending" ? "wait" : "false";
  el.textContent = CLOUD[status] || "Cloud off";
  $("sync-row").setAttribute("aria-checked", String(localStorage.getItem(SYNC_OFF) !== "1"));
}

// Assistants (v225: the Assistants page, folded in here; connecting them is Passport's — Manage
// account): how a take an assistant starts goes (the get-ready countdown, Resonate's review after
// it), saved as soon as changed; and the account's devices, folded — which one has its AI button on
// (on only from that device; off from here too), this one renamed.
let A = null; // assist.js, once loaded
async function showAssist() {
  try { A = A || await import("./assist.js?v=231"); } catch (err) { console.warn("assist", err); return; }
  const { data } = await sb.from("assistant_settings").select("start_delay_s,review_after_remote").maybeSingle();
  $("delay").value = String(data?.start_delay_s ?? 4);
  if (!$("delay").value) $("delay").value = "4";
  $("review-row").setAttribute("aria-checked", String(!!data?.review_after_remote));
  showDevices();
}
async function saveAssist() {
  const { error } = await sb.from("assistant_settings").upsert({ start_delay_s: Number($("delay").value) || 0,
    review_after_remote: $("review-row").getAttribute("aria-checked") === "true", updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) say(offline(error) ? "No connection." : "Couldn't save.", "error");
}
$("delay").addEventListener("change", saveAssist);
$("review-row").addEventListener("click", () => {
  const b = $("review-row");
  b.setAttribute("aria-checked", String(b.getAttribute("aria-checked") !== "true"));
  saveAssist();
});
$("dev-row").addEventListener("click", () => {
  const open = $("dev-row").getAttribute("aria-expanded") !== "true";
  $("dev-row").setAttribute("aria-expanded", String(open));
  $("devices").hidden = !open;
  if (open) showDevices();
});
function ago(ts) {
  const s = Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 1000));
  return s < 90 ? "now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 172800 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`;
}
async function showDevices() {
  if (!A || !sb) return;
  const { data, error } = await sb.from("devices").select("id,name,remote,seen_at,state").order("seen_at", { ascending: false });
  const box = $("devices"), me = A.device().id;
  const lit = (data || []).find((d) => d.remote);
  $("dev-sub").textContent = error ? "Couldn't read them" : !data?.length ? "None yet" : lit ? `AI button on: ${lit.name || "Device"}` : `${data.length} · AI button off`;
  box.textContent = "";
  if (error || !data?.length) { box.append(Object.assign(document.createElement("div"), { className: "none", textContent: error ? "Couldn't read them." : "Open Resonate on a device to add it." })); return; }
  for (const d of data) {
    const row = document.createElement("div");
    row.className = "dev";
    const t = document.createElement("div");
    t.className = "t";
    const n = document.createElement("div");
    n.className = "n";
    n.textContent = d.name || "Device";
    if (d.remote) { // (the AI button's mark, lit: this device answers the assistant)
      const on = Object.assign(document.createElement("span"), { className: "ai-on", title: "An assistant can control this device" });
      on.innerHTML = `${A.AI_MARK}<span class="vh">AI button </span><span>on</span>`;
      n.append(on);
    }
    const f = document.createElement("div");
    f.className = "f";
    f.textContent = `${d.id === me ? "this device · " : ""}${ago(d.seen_at)}${d.state?.song?.title ? ` · ${d.state.song.title}` : ""}`;
    t.append(n, f);
    row.append(t);
    const btn = (text, fn) => { const b = document.createElement("button"); b.type = "button"; b.textContent = text; b.addEventListener("click", fn); return b; };
    if (d.remote) row.append(btn("Turn off", async (e) => {
      e.target.disabled = true;
      const { error: err } = await sb.from("devices").update({ remote: false }).eq("id", d.id);
      if (err) sayError(err);
      showDevices();
    }));
    else if (d.id === me) row.append(btn("Rename", async () => {
      const name = prompt("Name this device:", d.name || "");
      if (name === null) return;
      const nd = A.renameDevice(name);
      await sb.from("devices").update({ name: nd.name }).eq("id", d.id);
      showDevices();
    }));
    box.append(row);
  }
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && !$("assist").hidden) showDevices(); });

// An admin's section (v222: the Admin page, folded in here): every account, approvals, their songs.
let adminOn = false;
function showAdmin(on) {
  $("admin").hidden = !on;
  if (!on || adminOn) return;
  adminOn = true;
  import("./admin.js?v=231").then((m) => m.mountAdmin({ $, sb, me: session.user }))
    .catch((err) => { console.warn("admin", err); adminOn = false; });
}

// A session arrived (signed in on Passport, here or in another tab): make the device's data the
// account's, then sync. What's here signed out goes with the account only when that account was
// made here: made after this device left for Passport (ADOPT, set by the Sign in button; before
// v221 also by email, from the sign-up form that was here).
function adopting(s) {
  let p = null;
  try { p = JSON.parse(localStorage.getItem(ADOPT)); } catch {}
  const made = Date.parse(s.user.created_at || "");
  return !!p && typeof p.at === "number" && (p.email == null || p.email === (s.user.email || "").toLowerCase()) && made >= p.at - 60000;
}
async function settle(s) {
  const uid = s?.user?.id;
  if (!uid) return;
  if (activeSpace() !== uid) {
    // (Inside the lock: not if this account was signed out meanwhile — in another tab, which
    // holds the lock from removing the account's data until its session is gone.)
    const done = await withSyncLock(() => (savedUser()?.id !== uid ? false : activeSpace() === "anon" && adopting(s) ? adopt(uid) : enter(uid)));
    if (done === false && savedUser()?.id !== uid) return false; // (signed out meanwhile)
  }
  localStorage.removeItem(ADOPT);
  startSync();
  return true;
}
async function startSync() {
  try {
    const m = await import("./sync.js?v=231");
    if (!m.syncOff()) m.start();
    return m;
  } catch (err) { console.warn("sync", err); return null; }
}

// Shown at once from the saved session (a page left for a while first refreshes its token,
// which can take a moment — or fail offline); the library's answer follows. A session that
// ended without Sign out (expired, signed out in another tab or in Passport) puts the account's
// data away.
if (!saved && activeSpace() !== "anon") park();
ensureSpace(saved?.id);
session = saved ? { user: saved } : null;
render();

const ready = supabase(); // (the buttons work while it loads: each request waits for it)

// Each request disables the buttons until it answers.
async function busy(fn) {
  const buttons = [...root().querySelectorAll("button")];
  buttons.forEach((b) => { b.disabled = true; });
  try {
    sb = sb || await ready; // (the page shows before the library has loaded)
    return await fn();
  }
  catch (err) { console.error(err); sayError(err); }
  finally { buttons.forEach((b) => { b.disabled = false; }); }
}

// Sign in (or make an account) on Passport, back here, then into the app. Leaving for it marks
// this device: an account made meanwhile takes what's here signed out (adopting).
$("signin").href = passportSignIn(accountUrl("?signedin=1"));
const leaving = () => { try { localStorage.setItem(ADOPT, JSON.stringify({ email: null, at: Date.now() })); } catch {} };
$("signin").addEventListener("click", leaving);
$("ask").href = passportSignIn(accountUrl());
// The menu's Sign in (?signin=1): straight on to Passport.
if (params.get("signin") === "1" && !saved) { leaving(); location.replace($("signin").href); }
$("manage").href = PASSPORT;

$("signout").addEventListener("click", () => busy(async () => {
  // The account's data leaves this device: the last changes go up first, and what can't (songs
  // past the cloud's limit, changes that haven't reached it) is said before it's removed.
  const uid = session?.user?.id;
  const mine = !!uid && activeSpace() === uid;
  const m = mine ? await startSync() : null;
  if (mine) {
    let text = "Changes on this device may not be in the cloud and will be removed from it. Sign out?";
    if (m) {
      if (!m.syncOff()) await m.syncNow();
      // (+ an unfinished PDF → Song import: its job lives only on this device, and goes with the account)
      text = signOutWarning({ ...(await m.unsynced()), importing: !!localStorage.getItem("resonate.import") });
    }
    if (text && !confirm(text)) return;
  }
  // No sync from here on (a pass under way could otherwise write into the data coming back).
  if (m || window.resonateSync) { try { await (m || await import("./sync.js?v=231")).stop(); } catch {} }
  // The account's data goes before the session does: other tabs, told of the sign-out, then
  // find nothing to put away (space.js park). (Another account found active is parked.)
  // This device only — other devices stay signed in. (Offline, or when the server fails, the
  // library keeps the session; signing out here only ever concerns this device.) Both under the
  // lock: another tab doesn't sign back in to the account in between.
  await withSyncLock(async () => {
    await leave(uid);
    const { error } = await sb.auth.signOut({ scope: "local" });
    if (error) localStorage.removeItem(STORAGE_KEY);
  });
  session = null; say();
  if (inShell) { location.replace("./"); return; } // (the shell's data was the account's: start it again)
  render();
}));

// What Sign out would remove that isn't in the cloud — null: nothing.
function signOutWarning(u) {
  const parts = [];
  if (u.songs) parts.push([`${u.songs} song${u.songs > 1 ? "s" : ""}`, u.songs > 1]);
  if (u.changes) parts.push(["some changes", true]);
  if (u.recordings) parts.push([`the recording${u.recordings > 1 ? "s" : ""} of your last take${u.recordings > 1 ? "s" : ""}`, u.recordings > 1]);
  if (u.clips) parts.push(["your practice recordings", true]);
  if (u.calibration) parts.push(["your mic calibration", false]);
  if (u.importing) parts.push(["your unfinished PDF → Song import", false]);
  if (!parts.length) return null;
  const list = parts.length === 1 ? parts[0][0] : `${parts.slice(0, -1).map((p) => p[0]).join(", ")} and ${parts[parts.length - 1][0]}`;
  const plural = parts.length > 1 || parts[0][1];
  return `${list[0].toUpperCase()}${list.slice(1)} ${plural ? "aren't" : "isn't"} in the cloud and will be removed from this device. Sign out?`;
}

$("sync-row").addEventListener("click", () => {
  const on = $("sync-row").getAttribute("aria-checked") !== "true";
  $("sync-row").setAttribute("aria-checked", String(on));
  if (on) { localStorage.removeItem(SYNC_OFF); startSync().then((m) => m?.syncNow()); }
  else localStorage.setItem(SYNC_OFF, "1");
});

window.resonateAccount = Object.assign(window.resonateAccount || {}, { refresh: () => { if (sb) showCloud(); } });
window.resonateDebug = () => ({ view, email: session?.user?.email || null, ready: !!sb, cloud: $("cloud").hidden ? null : $("cloud").textContent });

// Then the library: it refreshes a saved session, and tells every tab about changes.
try {
  sb = await ready;
} catch (err) {
  console.error(err);
  say("Sign-in couldn't load — check the connection.", "error");
  throw err;
}
// (Rendered on the next tick: calling auth methods inside this callback can deadlock supabase-js.)
sb.auth.onAuthStateChange((event, s) => {
  // (The starting state comes from getSession below: offline, INITIAL_SESSION carries no session
  // although one is saved and kept.)
  if (event === "INITIAL_SESSION") return;
  if (event === "SIGNED_OUT") withSyncLock(() => park()); // (signed out in another tab or in Passport, or the session ended: the account's data is put away)
  setTimeout(async () => {
    if (event === "SIGNED_IN" && s && (await settle(s)) === false) s = null;
    session = s;
    render();
  }, 0);
});
const { data, error: initError } = await sb.auth.getSession();
if (data.session || !(initError && offline(initError) && saved)) {
  let s0 = data.session;
  if (s0 && (await settle(s0)) === false) s0 = null;
  if (!s0) await withSyncLock(() => park()); // (the saved session couldn't be refreshed: it has ended)
  session = s0;
  // Back from Passport (or sent by another page) and settled: on to the app.
  if (s0 && after) location.replace(after);
  else render();
} else say("No connection.", "error"); // (keeps the saved account shown; the library retries)
