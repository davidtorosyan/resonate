// Folders for the songs written here (v229, the owner: "songs that all belong together", and one
// for experiments). A song's folder is the song's own (library.js setFolder: `folder`, synced on its
// row — another device files it the same); the folders' order — and a folder with nothing in it
// yet — is this account's on this device: `resonate.songs.folders` = [name] (a DATA_KEY). A name
// on a song that isn't in the list joins it at the end.
import { setFolder } from "../library.js?v=231";
import { spaceChanged } from "../nav.js?v=231";

const KEY = "resonate.songs.folders";
const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string" && x) : []; } catch { return []; } };
const write = (list) => { if (spaceChanged()) return; try { localStorage.setItem(KEY, JSON.stringify(list)); } catch {} };
export const cleanName = (name) => String(name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);

// Every folder in order: the stored list, then names only songs carry.
export function folderList(songs = []) {
  const list = read();
  const seen = new Set(list);
  for (const s of songs) if (s.fo && !seen.has(s.fo)) { seen.add(s.fo); list.push(s.fo); }
  return list;
}
export function addFolder(name, songs = []) {
  name = cleanName(name);
  if (!name) return null;
  const list = folderList(songs);
  if (!list.includes(name)) { list.push(name); write(list); }
  return name;
}
// Renamed everywhere: in the list (same place) and on each song in it.
export async function renameFolder(from, to, songs) {
  to = cleanName(to);
  if (!to || to === from) return from;
  const list = folderList(songs);
  const out = [];
  for (const n of list) { const m = n === from ? to : n; if (!out.includes(m)) out.push(m); }
  write(out);
  const ids = songs.filter((s) => s.fo === from).map((s) => s.id);
  if (ids.length) await setFolder(ids, to);
  return to;
}
// Gone: its songs stay, in no folder.
export async function removeFolder(name, songs) {
  write(folderList(songs).filter((n) => n !== name));
  const ids = songs.filter((s) => s.fo === name).map((s) => s.id);
  if (ids.length) await setFolder(ids, "");
}
export function moveFolder(name, dir, songs) {
  const list = folderList(songs), i = list.indexOf(name), j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  write(list);
}
export async function fileSongs(ids, name, songs) {
  name = cleanName(name);
  if (name) addFolder(name, songs);
  await setFolder(ids, name);
}
