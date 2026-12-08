// OCR engine for in-browser Audiveris (loaded with importScripts by omr-worker.js):
// the WebAssembly build of Tesseract (tesseract.js-core, which includes the legacy
// engine), driven exactly like Audiveris's TesseractOrder drives native Tesseract:
//   Init(OEM_TESSERACT_ONLY) → SetImage → SetSourceResolution → SetPageSegMode
//   → AnalyseLayout → Recognize → ResultIterator over lines / words / symbols.
// recognize() returns the tab-separated records WebOCR.java parses.
//
//   OmrOcr.configure({ coreDir, tessdataPath });
//   await OmrOcr.warmup('eng');
//   const records = await OmrOcr.recognize({ gray, width, height, lang, psm, dpi, stats });

const OEM_TESSERACT_ONLY = 0;
const OEM_LSTM_ONLY = 1;
const RIL_TEXTLINE = 2, RIL_WORD = 3, RIL_SYMBOL = 4;

let config = { coreDir: 'tesseract', tessdataPath: 'tessdata' };
let modulePromise = null;
const apis = new Map(); // lang spec -> initialized TessBaseAPI

function loadModule() {
  if (!modulePromise) {
    modulePromise = (async () => {
      importScripts(`${config.coreDir}/${simdSupported() ? 'tesseract-core-simd.wasm.js' : 'tesseract-core.wasm.js'}`);
      return self.TesseractCore({});
    })();
  }
  return modulePromise;
}

async function fetchTraineddata(lang) {
  // A gzipped copy halves the download. Check the gzip magic bytes rather than the
  // name: a host may already have decoded it (Content-Encoding: gzip).
  for (const name of [`${lang}.traineddata.gz`, `${lang}.traineddata`]) {
    const res = await fetch(`${config.tessdataPath}/${name}`);
    if (!res.ok) continue;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  throw new Error(`no traineddata for ${lang}`);
}

// WebAssembly SIMD support (smallest module using a v128 op).
function simdSupported() {
  try {
    return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3,
      2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
  } catch { return false; }
}

async function getApi(langSpec, oem = OEM_TESSERACT_ONLY) {
  const key = oem === OEM_TESSERACT_ONLY ? langSpec : `${langSpec}#${oem}`;
  if (apis.has(key)) return apis.get(key);
  const TessModule = await loadModule();
  try { TessModule.FS.mkdir('/tessdata'); } catch {}
  for (const lang of langSpec.split('+')) {
    const path = `/tessdata/${lang}.traineddata`;
    let exists = true;
    try { TessModule.FS.stat(path); } catch { exists = false; }
    if (!exists) TessModule.FS.writeFile(path, await fetchTraineddata(lang));
  }
  const api = new TessModule.TessBaseAPI();
  if (api.Init('/tessdata', langSpec, oem) !== 0) throw new Error(`Tesseract Init failed for ${langSpec}`);
  apis.set(key, api);
  return api;
}

const enc = (s) => encodeURIComponent(s ?? '');

// stats: also count, in OmrOcr.lastStats, the words of letters only (2 or more) and how many of them
// are in the language's dictionary — English OCR of Cyrillic text makes words like "HOHb", "Mqa" that
// aren't (omr-worker.js tells the book's language from it).
const LETTER_WORD = /^[«"'(„“]?\p{L}{2,}[.,!?:;»"')”]*$/u;

// lstmLang: the LSTM reading's language when it isn't lang (Armenian: hye has no legacy model, so
// the legacy engine reads in English — its words' boxes and fonts — and hye+eng's LSTM gives the
// words; `script` = the words taken whole, see spellFromLstm).
async function recognize({ gray, width, height, lang, psm, dpi, stats = false, lstm = false, lstmLang = null, script = null }) {
  // gray: Uint8Array or ArrayBuffer, width*height bytes
  const TessModule = await loadModule();
  const api = await getApi(lang);
  const ptr = TessModule._malloc(width * height);
  try {
    // Every call as if by a new engine, like Audiveris's TesseractOrder (a TessBaseAPI per call):
    // the legacy engine's adaptive classifier otherwise learns from the pages read before, so a
    // page's words depended on the pages before it — and a resumed import, whose engine starts at a
    // later page, read some differently (Greensleeves: "my" → "ny.", a chord name lost).
    api.ClearAdaptiveClassifier();
    TessModule.HEAPU8.set(gray instanceof Uint8Array ? gray : new Uint8Array(gray), ptr);
    api.SetImage(ptr, width, height, 1, width);
    if (dpi !== -1) api.SetSourceResolution(dpi);
    api.SetPageSegMode(psm);
    const layout = api.AnalyseLayout();
    if (layout) TessModule.destroy(layout);
    if (api.Recognize(null) !== 0) throw new Error('Tesseract Recognize failed');

    // Same walk as TesseractOrder.getLines()
    const out = [];
    const st = { letters: 0, dict: 0 };
    if (stats) self.OmrOcr.lastStats = st;
    const it = api.GetIterator();
    if (!it) return '';
    let nextLevel;
    do {
      nextLevel = RIL_SYMBOL;
      if (it.Empty(RIL_SYMBOL)) continue;
      if (it.IsAtBeginningOf(RIL_TEXTLINE)) out.push('L');
      if (it.IsAtBeginningOf(RIL_WORD)) {
        const font = it.getWordFontAttributes();
        if (!font.font_name) { // no font info: TesseractOrder skips the whole word
          nextLevel = RIL_WORD;
          continue;
        }
        const b = it.getBoundingBox(RIL_WORD);
        const bl = it.getBaseline(RIL_WORD);
        const text = it.GetUTF8Text(RIL_WORD);
        if (stats && LETTER_WORD.test((text || '').trim())) { st.letters++; if (it.WordIsFromDictionary()) st.dict++; }
        out.push(['W', b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0, it.Confidence(RIL_WORD),
          +!!font.is_bold, +!!font.is_italic, +!!font.is_underlined, +!!font.is_monospace, +!!font.is_serif, +!!font.is_smallcaps,
          font.pointsize,
          ...(bl.has_baseline ? [bl.x0, bl.y0, bl.x1, bl.y1] : ['-', '-', '-', '-']),
          enc(text)].join('\t'));
      }
      const s = it.getBoundingBox(RIL_SYMBOL);
      out.push(['S', s.x0, s.y0, s.x1 - s.x0, s.y1 - s.y0, enc(it.GetUTF8Text(RIL_SYMBOL))].join('\t'));
    } while (it.Next(nextLevel));
    TessModule.destroy(it);
    if (lstm) await spellFromLstm(TessModule, out, { ptr, width, height, lang: lstmLang || lang, psm, dpi, script });
    return out.join('\n');
  } finally {
    api.Clear();
    TessModule._free(ptr);
  }
}

// The words' spelling from a second reading by Tesseract's LSTM engine. The legacy engine is
// the one Audiveris needs (the words' font attributes — bold, italic, size — tell lyrics from
// directions), but it confuses letters of one shape: Cyrillic "л" read as "п" ("бе-пой" for
// "бе-лой"), "мя" as "мз", "чал" as "чая". The LSTM engine reads those letters well and the rest
// worse (hyphens as dashes, stray marks as letters), so only a word it reads in the same place
// with the same shape is taken: its box overlapping the legacy word's (≥ ½ of their union), the
// same number of characters, the same characters where they aren't letters — only letters
// differ. Boxes, font attributes and the symbols' boxes stay the legacy engine's; the symbols
// take the new letters one by one (only where there's one symbol per character).
const LETTER = /\p{L}/u;
let lastSpell = [];
let lastLstm = [];
async function spellFromLstm(TessModule, out, { ptr, width, height, lang, psm, dpi, script = null }) {
  lastSpell = [];
  lastLstm = [];
  let api;
  try { api = await getApi(lang, OEM_LSTM_ONLY); } catch { return; } // no LSTM model in this data
  const words = [];
  try {
    api.SetImage(ptr, width, height, 1, width);
    if (dpi !== -1) api.SetSourceResolution(dpi);
    api.SetPageSegMode(psm);
    if (api.Recognize(null) !== 0) return;
    const it = api.GetIterator();
    if (!it) return;
    let line = -1, cur = null;
    do {
      if (it.Empty(RIL_SYMBOL)) continue;
      if (it.IsAtBeginningOf(RIL_TEXTLINE)) line++;
      if (it.IsAtBeginningOf(RIL_WORD) || !cur) {
        const b = it.getBoundingBox(RIL_WORD);
        cur = { line, x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, text: (it.GetUTF8Text(RIL_WORD) || '').trim(), conf: it.Confidence(RIL_WORD), syms: [] };
        words.push(cur);
      }
      const c = it.getBoundingBox(RIL_SYMBOL);
      cur.syms.push({ x0: c.x0, x1: c.x1, text: it.GetUTF8Text(RIL_SYMBOL) || '' });
    } while (it.Next(RIL_SYMBOL));
    TessModule.destroy(it);
  } finally {
    api.Clear();
  }
  lastLstm = words;
  if (script) { wholeWords(out, words, script, width, height, psm); return; } // (the other words: the legacy reading)
  for (let i = 0; i < out.length; i++) {
    if (out[i][0] !== 'W') continue;
    const f = out[i].split('\t');
    const text = decodeURIComponent(f[f.length - 1]).trim();
    const chars = [...text];
    if (!chars.some((c) => LETTER.test(c))) continue;
    const x0 = +f[1], y0 = +f[2], x1 = x0 + +f[3], y1 = y0 + +f[4];
    let best = null, bestIou = 0.5;
    for (const w of words) {
      const ix = Math.min(x1, w.x1) - Math.max(x0, w.x0), iy = Math.min(y1, w.y1) - Math.max(y0, w.y0);
      if (ix <= 0 || iy <= 0) continue;
      const inter = ix * iy;
      const iou = inter / ((x1 - x0) * (y1 - y0) + (w.x1 - w.x0) * (w.y1 - w.y0) - inter);
      if (iou >= bestIou) { best = w; bestIou = iou; }
    }
    if (!best || best.text === text) continue;
    // the letters between the marks around them ("'лой" and "пой": "лой" and "пой")
    const core = (cs) => {
      let a = 0, b = cs.length;
      while (a < b && !LETTER.test(cs[a])) a++;
      while (b > a && !LETTER.test(cs[b - 1])) b--;
      return [a, b];
    };
    const other = [...best.text];
    const [a, b] = core(chars), [c, d] = core(other);
    // one letter alone ("и", "Ь") is too little to go by; a word keeps its length
    if (b - a < 2 || b - a !== d - c) continue;
    const alt = chars.slice();
    let same = true;
    for (let k = 0; k < b - a; k++) {
      const x = chars[a + k], y = other[c + k];
      if (LETTER.test(x) !== LETTER.test(y) || (!LETTER.test(x) && x !== y)) { same = false; break; }
      // the LSTM reads a worn "а" / "е" as "ё" (lyrics rarely print it): "да" → "дё", "вал" → "вёл"
      if (/[ёЁ]/.test(y) && !/[ёЁ]/.test(x)) { same = false; break; }
      alt[a + k] = y;
    }
    if (!same || alt.join('') === text) continue;
    // its symbols: the S records after it, up to the next word or line
    const syms = [];
    for (let j = i + 1; j < out.length && out[j][0] === 'S'; j++) syms.push(j);
    if (syms.length !== chars.length) continue;
    f[f.length - 1] = enc(alt.join(''));
    out[i] = f.join('\t');
    syms.forEach((j, k) => {
      const g = out[j].split('\t');
      g[g.length - 1] = enc(alt[k]);
      out[j] = g.join('\t');
    });
    lastSpell.push([text, alt.join('')]);
  }
}

// A script the legacy engine can't read at all (Armenian: no legacy model; read in English it gives
// Latin nonsense of another length): every LSTM word with a letter of that script replaces the
// legacy words lying on it (≥ ½ of a legacy word's box inside the LSTM word's, a little grown) —
// the first keeps its record (font attributes, baseline) with the LSTM word's box, text and
// confidence, its symbols one a character (below); the others go. An LSTM word
// no legacy word lies on is left out (no font attributes: Audiveris would skip it anyway).
// Only on lines of that script: the LSTM also reads stems, heads and flags as short Armenian
// letters ("լ", "ր", "աաա" — some at 90%), so a word is taken when ≥ 3 words at its height (their
// middles within ⅔ of a word's height: the LSTM's layout cuts a lyric line into several short
// "lines") have ≥ 2 of the script's letters at ≥ 70% — a lyric line. A crop (psm 6: the engine
// reading a gap in a lyric line again) holds a word or two: one is enough, but more of its words
// must read in the script than not (a crop of the Latin line under it: "nush," read "ոստի,").
function wholeWords(out, words, script, width, height, psm) {
  const all = new RegExp(script.source, script.flags.includes('g') ? script.flags : script.flags + 'g');
  const LET = /\p{L}/u;
  const strong = words.filter((w) => (w.text.match(all) || []).length >= 2 && w.conf >= 70);
  const mid = (w) => (w.y0 + w.y1) / 2;
  if (psm === 6) {
    const lettered = words.filter((w) => LET.test(w.text)).length;
    words = strong.length >= 1 && strong.length * 2 > lettered ? words : [];
  } else {
    words = words.filter((w) => {
      const h = (w.y1 - w.y0) * 2 / 3;
      return strong.filter((v) => Math.abs(mid(v) - mid(w)) <= Math.max(h, (v.y1 - v.y0) * 2 / 3)).length >= 3;
    });
  }
  const ws = [];
  for (let i = 0; i < out.length; i++) {
    if (out[i][0] !== 'W') continue;
    const f = out[i].split('\t');
    let j = i + 1;
    while (j < out.length && out[j][0] === 'S') j++;
    ws.push({ i, end: j, f, x0: +f[1], y0: +f[2], x1: +f[1] + +f[3], y1: +f[2] + +f[4], gone: false });
  }
  const repl = new Map(); // record index → replacement lines ([] = removed)
  for (let w of words) {
    if (!script.test(w.text)) continue;
    const pad = Math.max(2, (w.y1 - w.y0) * 0.15);
    const on = ws.filter((v) => {
      if (v.gone) return false;
      const ix = Math.min(v.x1, w.x1 + pad) - Math.max(v.x0, w.x0 - pad);
      const iy = Math.min(v.y1, w.y1 + pad) - Math.max(v.y0, w.y0 - pad);
      return ix > 0 && iy > 0 && ix * iy >= 0.5 * (v.x1 - v.x0) * (v.y1 - v.y0);
    });
    if (!on.length) continue;
    // (inside the image: a box past its edge made the engine read pixels that aren't there)
    w = { ...w, x0: Math.max(0, w.x0 - 1), y0: Math.max(0, w.y0 - 2), x1: Math.min(width, w.x1 + 1), y1: Math.min(height, w.y1 + 2) }; // (a little grown: the LSTM's box is tight to the ink)
    if (w.x1 <= w.x0 || w.y1 <= w.y0) continue;
    const first = on[0], f = first.f.slice();
    const chars = [...w.text];
    f[1] = w.x0; f[2] = w.y0; f[3] = w.x1 - w.x0; f[4] = w.y1 - w.y0;
    f[5] = w.conf;
    f[f.length - 1] = enc(w.text);
    const lines = [f.join('\t')];
    // Its symbols: the engine takes into a character only the ink lying wholly inside its box, so
    // they tile the word with no gap — each from the middle between its LSTM box and the one
    // before to the middle with the next, the word's height (boxes cut evenly when the LSTM's
    // symbols don't spell the word one character each).
    const sy = w.syms && w.syms.length === chars.length ? w.syms : null;
    const cw = (w.x1 - w.x0) / chars.length;
    const edge = (k) => k === 0 ? w.x0 : k === chars.length ? w.x1
      : sy ? Math.round((sy[k - 1].x1 + sy[k].x0) / 2) : Math.round(w.x0 + k * cw);
    // The first character's box is the whole word's: a piece of ink crossing a letter's edge (a
    // joined stroke) is in no letter's box, and a word left with no ink at all is dropped — the
    // first letter takes every piece the word holds (Armenian "եմ", "շըն" were lost so).
    chars.forEach((c, k) => {
      const a = k === 0 ? w.x0 : Math.max(w.x0, Math.min(w.x1, edge(k)));
      const b = k === 0 ? w.x1 : Math.max(a + 1, Math.min(w.x1, edge(k + 1)));
      lines.push(['S', a, w.y0, b - a, w.y1 - w.y0, enc(c)].join('\t'));
    });
    repl.set(first.i, lines);
    lastSpell.push([decodeURIComponent(first.f[first.f.length - 1]), w.text]);
    for (const v of on) {
      v.gone = true;
      if (v !== first) repl.set(v.i, []);
    }
  }
  if (!repl.size) return;
  const byStart = new Map(ws.map((v) => [v.i, v]));
  const res = [];
  for (let i = 0; i < out.length; i++) {
    const v = byStart.get(i);
    if (v && repl.has(i)) {
      res.push(...repl.get(i));
      i = v.end - 1;
      continue;
    }
    res.push(out[i]);
  }
  // a line left with no word ("L" then another "L" or the end) loses its marker
  out.length = 0;
  for (let i = 0; i < res.length; i++) {
    if (res[i] === 'L' && (i + 1 === res.length || res[i + 1] === 'L')) continue;
    out.push(res[i]);
  }
}

self.OmrOcr = {
  configure: (c) => Object.assign(config, c),
  warmup: (lang = 'eng') => getApi(lang),
  recognize,
  lastStats: null,
  get lastSpell() { return lastSpell; },
  get lastLstm() { return lastLstm; },
};
