// Assistants (v73; v224: connecting and the connected list moved to Passport, whose consent page
// the project's OAuth server uses): how takes an assistant starts go, and the account's devices — which
// one has its AI button on (switched on only on that device, at the top of Resonate; off from here
// too).
import { SUPABASE_URL } from "./auth.js?v=224";
import { ready, device, renameDevice, AI_MARK } from "./assist.js?v=224";

// (In the one-page shell this page is mounted in a sheet: its own elements first — the Voice sheet has
// a #msg too. On assistants.html resonateAssistants isn't set: the document.)
const $ = (id) => window.resonateAssistants?.root?.querySelector(`#${id}`) || document.getElementById(id);
const msg = $("msg");
const say = (text = "", kind = "") => { msg.textContent = text; msg.dataset.kind = kind; };
const MCP_URL = `${SUPABASE_URL}/functions/v1/mcp`;

function ago(ts) {
  const s = Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 1000));
  return s < 90 ? "now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 172800 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`;
}
function item(name, sub, button) {
  const el = document.createElement("div");
  el.className = "item";
  const what = document.createElement("div");
  what.className = "what";
  const n = document.createElement("span");
  n.className = "name";
  if (name instanceof Node) n.append(name); else n.textContent = name;
  const s = document.createElement("span");
  s.className = "sub";
  s.textContent = sub;
  what.append(n, s);
  el.append(what);
  if (button) el.append(button);
  return el;
}
const btn = (text, fn) => { const b = document.createElement("button"); b.type = "button"; b.className = "small"; b.textContent = text; b.addEventListener("click", fn); return b; };

let c = null;

// How a take an assistant starts goes: the "Get ready" countdown and whether
// Resonate's own review opens after it. Saved as soon as they change.
async function showRules() {
  const { data } = await c.sb.from("assistant_settings").select("start_delay_s,review_after_remote").maybeSingle();
  $("delay").value = String(data?.start_delay_s ?? 4);
  if (!$("delay").value) $("delay").value = "4";
  $("review-after").checked = !!data?.review_after_remote;
}
async function saveRules() {
  const { error } = await c.sb.from("assistant_settings").upsert({ start_delay_s: Number($("delay").value) || 0, review_after_remote: $("review-after").checked, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  $("rules-msg").textContent = error ? "Couldn't save." : "Saved.";
  clearTimeout(saveRules.t);
  saveRules.t = setTimeout(() => { $("rules-msg").textContent = ""; }, 2500);
}
$("delay").addEventListener("change", saveRules);
$("review-after").addEventListener("change", saveRules);
async function showDevices() {
  const { data, error } = await c.sb.from("devices").select("id,name,remote,seen_at,state").order("seen_at", { ascending: false });
  const box = $("devices");
  box.textContent = "";
  if (error || !data?.length) { box.append(Object.assign(document.createElement("div"), { className: "none", textContent: error ? "Couldn't read them." : "Open Resonate on a device to add it." })); return; }
  const me = device().id;
  for (const d of data) {
    const name = document.createElement("span");
    name.textContent = d.name || "Device";
    if (d.remote) { // (the AI button's mark, lit: this device answers the assistant)
      const on = Object.assign(document.createElement("span"), { className: "on", title: "An assistant can control this device" });
      on.innerHTML = `${AI_MARK}<span class="vh">AI button </span><span>on</span>`; // (the mark is aria-hidden: its name for a screen reader)
      name.append(" ", on);
    }
    const sub = `${d.id === me ? "this device · " : ""}${ago(d.seen_at)}${d.state?.song?.title ? ` · ${d.state.song.title}` : ""}`;
    const button = d.remote ? btn("Turn off", async (e) => {
      e.target.disabled = true;
      const { error: err } = await c.sb.from("devices").update({ remote: false }).eq("id", d.id);
      if (err) say(err.message, "error");
      showDevices();
    }) : d.id === me ? btn("Rename", async () => {
      const n = prompt("Name this device:", d.name || "");
      if (n === null) return;
      const nd = renameDevice(n);
      await c.sb.from("devices").update({ name: nd.name }).eq("id", d.id);
      showDevices();
    }) : null;
    box.append(item(name, sub, button));
  }
}

c = await ready();
if (!c) {
  $("v-off").hidden = false;
  $("off-text").innerHTML = 'Sign in (with the cloud on) to connect an assistant — <a href="account.html" style="color:#c48bff">Account</a>.';
} else {
  $("v-connect").hidden = $("v-rules").hidden = $("v-devices").hidden = false;
  showRules();
  showDevices();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { showDevices(); } });
}
// The one-page shell (shell.html) mounts this page in a sheet: opening it again reads the lists again.
// (On assistants.html nothing calls this.)
window.resonateAssistants = Object.assign(window.resonateAssistants || {}, { refresh: () => { if (c) { showDevices(); } } });
window.resonateDebug = () => ({ ready: !!c, url: MCP_URL, devices: $("devices").textContent });
