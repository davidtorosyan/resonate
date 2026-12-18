// Tools (v222: a sheet over the shell — shell/places.js — and its own page): tiles to Harp, the
// Audio test and Device check (pages of their own, each with a Resonate header home), and Clear songs.
import { savedUser } from "./auth.js?v=229";
import { dbName, activeSpace, SYNC_META } from "./space.js?v=229";

const $ = (id) => window.resonateTools?.root?.querySelector(`#${id}`) || document.getElementById(id);

// Clear song storage (v207): this space's song databases go; signed in with sync on, the next pass
// downloads every song again (a new database generation: the sync starts over from the cloud —
// nothing reads as deleted). Two taps.
function render() {
  const user = savedUser();
  const cloud = user && activeSpace() === user.id && localStorage.getItem("resonate.sync.off") !== "1";
  $("clear-what").textContent = cloud ? "Downloads again" : "Gone for good";
}
const btn = $("clear");
let armT = 0;
const disarm = () => { btn.removeAttribute("data-arm"); $("clear-label").textContent = "Clear songs"; };
btn.addEventListener("click", async () => {
  if (!btn.hasAttribute("data-arm")) {
    btn.setAttribute("data-arm", ""); $("clear-label").textContent = "Clear?";
    clearTimeout(armT); armT = setTimeout(disarm, 3000);
    return;
  }
  clearTimeout(armT);
  btn.disabled = true; $("clear-label").textContent = "Clearing…";
  const db = dbName();
  for (const name of [db, `${db}-files`]) {
    await new Promise((done) => {
      try { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = () => done(); }
      catch { done(); }
    });
  }
  for (const k of [`resonate.dbgen.${db}`, "resonate.songs.index", SYNC_META, "resonate.convert"]) { try { localStorage.removeItem(k); } catch {} }
  location.replace("./");
});
render();
window.resonateTools = Object.assign(window.resonateTools || {}, { refresh: () => { clearTimeout(armT); disarm(); render(); } });
