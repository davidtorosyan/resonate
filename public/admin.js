// Admin (v194; the owner: "a view … to see other accounts, their approval status, their songs … approve
// accounts from there … copy their song to my account, its pdf as well as current conversion").
// Everything goes through the admin-only functions of supabase/migrations/…_admin.sql (an admin's app
// session; no table's row rules widen). A song copied lands in this device's songs — its MusicXML as it
// is in the cloud now, its PDF, its engine and its corrections — and the sync takes it up to this account.
import { handing } from "./nav.js?v=213";
import { supabase, savedUser } from "./auth.js?v=213";
import { activeSpace } from "./space.js?v=213";
import * as lib from "./library.js?v=213";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const BUCKET = "songs";
const ADMIN_KEY = "resonate.admin"; // (device: the account menu's Admin row — the uid of an admin signed in)
const msg = (t) => { $("msg").textContent = t; };
const day = (ts) => {
  if (!ts) return "never";
  const d = new Date(ts), s = (Date.now() - d) / 1000;
  if (s < 3600) return "just now";
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)}d ago`;
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
};

let sb = null, me = null, accounts = [], filter = "all";
const open = new Set(), songsOf = new Map();

async function gunzip(buf) {
  return await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
}

async function start() {
  if (handing) return;
  me = savedUser();
  if (!me) { msg("Sign in first."); return; }
  sb = await supabase();
  const { data: { session } } = await sb.auth.getSession();
  if (!session || session.user.id !== me.id) { msg("Sign in first."); return; }
  await load();
}

async function load() {
  const { data, error } = await sb.rpc("admin_accounts");
  if (error) {
    try { localStorage.removeItem(ADMIN_KEY); } catch {}
    msg(error.code === "42501" ? "Admins only." : error.message || "No connection.");
    return;
  }
  try { localStorage.setItem(ADMIN_KEY, me.id); } catch {}
  accounts = data || [];
  msg("");
  $("filters").hidden = false;
  render();
}

function render() {
  const wait = accounts.filter((a) => !a.approved).length;
  $("filters").querySelector('[data-f="wait"]').textContent = `Waiting · ${wait}`;
  const list = accounts.filter((a) => filter === "all" || !a.approved);
  $("list").innerHTML = list.map((a) => {
    const self = a.user_id === me.id;
    const facts = [`joined ${day(a.created_at)}`, `signed in ${day(a.last_sign_in_at)}`, `${a.songs} song${a.songs === 1 ? "" : "s"}`, a.last_sync ? `synced ${day(a.last_sync)}` : ""].filter(Boolean).join(" · ");
    return `<section class="acct" data-id="${a.user_id}">
      <div class="head" role="button" tabindex="0" aria-expanded="${open.has(a.user_id)}">
        <div class="who"><div class="email">${esc(a.email || a.user_id)}${self ? " <span class=\"chip adm\">YOU</span>" : a.admin ? " <span class=\"chip adm\">ADMIN</span>" : ""}</div><div class="facts">${esc(facts)}</div></div>
        <span class="chip ${a.approved ? "on" : "wait"}">${a.approved ? "APPROVED" : "WAITING"}</span>
        ${self ? "" : `<button type="button" class="${a.approved ? "" : "primary"}" data-approve="${a.approved ? "0" : "1"}">${a.approved ? "Revoke" : "Approve"}</button>`}
      </div>
      <div class="songs" ${open.has(a.user_id) ? "" : "hidden"}>${songsHtml(a)}</div>
    </section>`;
  }).join("") || `<div class="none">No accounts waiting.</div>`;
}

function songsHtml(a) {
  const s = songsOf.get(a.user_id);
  if (!s) return `<div class="none">Loading…</div>`;
  if (s.error) return `<div class="none">${esc(s.error)}</div>`;
  if (!s.list.length) return `<div class="none">No songs in the cloud.</div>`;
  const self = a.user_id === me.id;
  return s.list.map((r) => {
    const d = r.data || {}, eng = d.engine?.n ? `v${d.engine.n}.${d.engine.m || 0}` : "";
    const kind = !d.sha ? "PDF only" : d.pdf?.path ? `PDF · converted${eng ? " " + eng : ""}` : "MusicXML";
    const st = s.copy?.[r.id];
    const tail = self ? "" : st === "busy" ? `<button type="button" disabled>Copying…</button>`
      : st === "done" ? `<span class="done">✓ In my songs</span>`
      : `<button type="button" data-copy="${esc(r.id)}">Copy to my songs</button>`;
    return `<div class="song"><div class="t"><div class="title">${esc(d.title || r.id)}</div><div class="facts">${esc(kind)} · added ${esc(day(Number(d.added) || r.modified_at))}</div>${typeof st === "string" && st.startsWith("!") ? `<div class="err">${esc(st.slice(1))}</div>` : ""}</div>${tail}</div>`;
  }).join("");
}

async function toggle(id) {
  if (open.has(id)) { open.delete(id); render(); return; }
  open.add(id);
  render();
  if (!songsOf.has(id) || songsOf.get(id).error) {
    const { data, error } = await sb.rpc("admin_songs", { target: id });
    songsOf.set(id, error ? { error: error.message || "Couldn't read them." } : { list: data || [], copy: {} });
    render();
  }
}

async function approve(id, on) {
  const { error } = await sb.rpc("admin_set_approved", { target: id, on_: on });
  if (error) { msg(error.message || "Couldn't change it."); return; }
  const a = accounts.find((x) => x.user_id === id);
  if (a) { a.approved = on; a.approved_at = on ? new Date().toISOString() : null; }
  render();
}

// A song of another account into this device's songs: its MusicXML as stored in the cloud (the current
// conversion — the corrections beside it copied too), its PDF, its engine; the sync takes it up.
async function copy(uid, songId) {
  const s = songsOf.get(uid), row = s?.list.find((r) => r.id === songId);
  if (!row) return;
  if (activeSpace() !== me.id) { s.copy[songId] = "!Your account's songs aren't the ones on this device — open Resonate signed in first."; render(); return; }
  s.copy[songId] = "busy";
  render();
  try {
    const d = row.data || {};
    let xml = null, pdf = null;
    if (typeof d.xml?.path === "string" && d.sha) {
      const f = await sb.storage.from(BUCKET).download(d.xml.path);
      if (f.error) throw new Error(`MusicXML: ${f.error.message || f.error}`);
      xml = await gunzip(await f.data.arrayBuffer());
      if (!lib.isMusicXml(xml)) xml = null;
    }
    if (typeof d.pdf?.path === "string") {
      const f = await sb.storage.from(BUCKET).download(d.pdf.path);
      if (f.error) throw new Error(`PDF: ${f.error.message || f.error}`);
      pdf = await f.data.arrayBuffer();
    }
    if (!xml && !pdf) throw new Error("No files in the cloud for it.");
    const title = String(d.title || "Song").slice(0, 300);
    const e = d.engine;
    const engine = e && Number.isInteger(e.n) ? { n: e.n, ...(Number.isInteger(e.m) ? { m: e.m } : {}), id: String(e.id || ""), at: Date.now() } : null;
    const id = xml
      ? await lib.addSong(title, xml, { source: String(d.source || (pdf ? "pdf" : "file")), ...(pdf ? { pdf, pdfName: String(d.pdf?.name || "") } : {}), ...(engine ? { engine } : {}) })
      : await lib.addPdfSong(pdf, { name: String(d.pdf?.name || ""), title });
    // (its corrections, onto the copy: the same MusicXML, so the same bars)
    if (xml) {
      const { data: corr } = await sb.rpc("admin_corrections", { target: uid, song_id: songId });
      if (Array.isArray(corr?.items) && corr.items.length) {
        const { error } = await sb.from("score_corrections").upsert({ song: id, data: { v: 1, items: corr.items } }, { onConflict: "user_id,song" });
        if (error) console.warn("admin: corrections", error.message);
      }
    }
    s.copy[songId] = "done";
  } catch (err) {
    console.warn("admin: copy", err);
    s.copy[songId] = "!" + (err?.message || "Couldn't copy it.");
  }
  render();
}

$("list").addEventListener("click", (e) => {
  const sec = e.target.closest(".acct");
  if (!sec) return;
  const ap = e.target.closest("[data-approve]");
  if (ap) { e.stopPropagation(); ap.disabled = true; approve(sec.dataset.id, ap.dataset.approve === "1"); return; }
  const cp = e.target.closest("[data-copy]");
  if (cp) { copy(sec.dataset.id, cp.dataset.copy); return; }
  if (e.target.closest(".head")) toggle(sec.dataset.id);
});
$("list").addEventListener("keydown", (e) => {
  const h = e.target.closest?.(".head");
  if (h && (e.key === "Enter" || e.key === " ") && e.target === h) { e.preventDefault(); toggle(h.closest(".acct").dataset.id); }
});
$("filters").addEventListener("click", (e) => {
  const b = e.target.closest("[data-f]");
  if (!b) return;
  filter = b.dataset.f;
  for (const x of $("filters").children) x.setAttribute("aria-pressed", String(x === b));
  render();
});

start().catch((err) => { console.warn("admin", err); msg("No connection."); });
