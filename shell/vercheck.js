// The version badge is a button (v202; the owner uses the site as a Home Screen app, where the only
// way to a new version was killing the app): a tap asks the server for index.html past every cache.
// Another version there → the page and its address are fetched again (cache: "reload" refreshes the
// browser's copy) and the page reloads — the song open reopens (boot.js's reopen). The same version
// → the badge pops and reads "✓ latest" for a moment, so the tap is seen. Offline → "offline".
const el = document.getElementById("version");
if (el) {
  const mine = el.textContent.trim();
  let busy = false, timer = 0;
  el.setAttribute("role", "button");
  el.tabIndex = 0;
  el.title = "Check for a new version";
  const say = (state, text, ms = 1600) => {
    clearTimeout(timer);
    el.dataset.state = state;
    el.textContent = text;
    timer = setTimeout(() => { el.textContent = mine; delete el.dataset.state; }, ms);
  };
  const check = async () => {
    if (busy) return;
    busy = true;
    el.dataset.state = "check";
    try {
      const html = await (await fetch(`./index.html?check=${Date.now()}`, { cache: "no-store" })).text();
      const theirs = (/id="version"[^>]*>\s*(v\d+)/.exec(html) || [])[1];
      if (theirs && theirs !== mine) {
        clearTimeout(timer);
        el.dataset.state = "update";
        el.textContent = `${theirs} ↻`;
        await Promise.all(["./", "./index.html"].map((u) => fetch(u, { cache: "reload" }).catch(() => {})));
        location.reload();
        return;
      }
      say("latest", "✓ latest");
    } catch {
      say("offline", "offline");
    }
    busy = false;
  };
  el.addEventListener("click", check);
  el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); check(); } });
}
