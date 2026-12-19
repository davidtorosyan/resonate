// Reads a recording off the page's thread (pitchtrack.js readTake): { id, data, sampleRate, start,
// preset } → { id, frames, segments } | { id, error }.
import { readTake, NORMAL, GENEROUS } from "./pitchtrack.js?v=231";
const PRESETS = { normal: NORMAL, generous: GENEROUS };
self.onmessage = (e) => {
  const { id, data, sampleRate, start, preset } = e.data;
  try {
    const r = readTake({ data, sampleRate, start }, PRESETS[preset] || GENEROUS);
    self.postMessage({ id, frames: r.frames.map((f) => ({ t: f.t, midi: f.midi })), segments: r.segments.map(({ samples, ...s }) => s) });
  } catch (err) {
    self.postMessage({ id, error: String(err) });
  }
};
