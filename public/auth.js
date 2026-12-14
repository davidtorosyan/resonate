// Sign-in (Supabase Auth: email + password) — through Passport since v221: the shared account
// page at www.jimbo84.com/passport/ signs people in, makes accounts and changes passwords; every
// app on www.jimbo84.com keeps the session under one storage key (ensemble.auth), so signing in
// there signs in here. Optional — every page works signed out; an account unlocks cloud sync and
// the assistants' connection (once Passport's admin approves it for Resonate).
//
// The library (vendor/, ~58 KB gzipped) is only loaded by pages that need it; headers read
// who's signed in straight from the saved session (savedUser).
// Project: Supabase "Ensemble" (org Jimbo84; Resonate's own project, renamed when Passport
// came). The publishable key is meant for the browser — what a signed-in user may do is decided
// by row-level security on the server.

export const SUPABASE_URL = "https://ltyadhjhnfxdlgsmrcds.supabase.co";
export const SUPABASE_KEY = "sb_publishable_8FEg0aiW9Ir-RrrND8kfQw_IBirLBai";
export const STORAGE_KEY = "ensemble.auth"; // localStorage: the session supabase-js keeps (shared with Passport)
const OLD_KEY = "resonate.auth"; // (before v221)

// A device signed in before v221 keeps its session: moved once to the shared key (same project,
// same tokens). Never over a session already there — that one is newer.
try {
  const old = localStorage.getItem(OLD_KEY);
  if (old !== null) {
    if (localStorage.getItem(STORAGE_KEY) === null) localStorage.setItem(STORAGE_KEY, old);
    localStorage.removeItem(OLD_KEY);
  }
} catch {}

// Passport: where signing in, accounts and passwords live.
export const PASSPORT = "https://www.jimbo84.com/passport/";
// Sign in (or make an account), then come back to `back` — the account page, which settles
// whose data this device shows, then goes on.
export function passportSignIn(back = accountUrl()) {
  const u = new URL(PASSPORT);
  u.searchParams.set("app", "resonate");
  u.searchParams.set("return", back);
  return u.href;
}

let client = null;
export async function supabase() {
  if (!client) {
    const { createClient } = await import("./vendor/supabase-2.118.0.js?v=224");
    client = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { storageKey: STORAGE_KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    });
  }
  return client;
}

// Who's signed in according to the saved session, without loading the library. (Its access
// token may have expired — the library refreshes it when a page loads it.)
export function savedUser() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    const email = s?.user?.email;
    return email ? { email, id: s.user.id } : null;
  } catch {
    return null;
  }
}

// The account page next to this one (Passport sends people back there).
export const accountUrl = (query = "") => new URL("account.html" + query, location.href.split(/[?#]/)[0]).href;
