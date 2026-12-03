// PDF → the TIFF WebKitGTK's pdf.js hands Audiveris (public/omr/pdfprep.js): the Safari stand-in of mktiff.cjs.
// (sitetest/mktiff.html does the work: renderPdf + buildTiff.) Needs Xvfb :99 + WebKitWebDriver on :4444.   usage: node mktiffwk.mjs /resonate-relative.pdf out.tif
import fs from 'fs';
const [pdf, out] = process.argv.slice(2);
const W = 'http://127.0.0.1:4444';
const j = async (method, path, body) => (await fetch(W + path, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })).json();
const s = await j('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'MiniBrowser', 'webkitgtk:browserOptions': { binary: '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser', args: ['--automation'] } } } });
const sid = s.value.sessionId;
await j('POST', `/session/${sid}/timeouts`, { script: 20 * 60000 });
const exa = async (script, args = []) => (await j('POST', `/session/${sid}/execute/async`, { script, args })).value;
try {
  await j('POST', `/session/${sid}/url`, { url: 'http://localhost:8097/mktiff.html?pdf=' + encodeURIComponent(pdf) });
  let info = null; for (let i = 0; i < 600 && !info; i++) { await new Promise((r) => setTimeout(r, 2000)); info = (await j('POST', `/session/${sid}/execute/sync`, { script: 'return window.__info || null', args: [] })).value; }
  console.log(info);
  const len = (await j('POST', `/session/${sid}/execute/sync`, { script: 'return window.__tiff.length', args: [] })).value;
  const fd = fs.openSync(out, 'w');
  for (let off = 0; off < len; off += 2 << 20) {
    const b64 = (await j('POST', `/session/${sid}/execute/sync`, { script: `const s = window.__tiff.subarray(${off}, ${off + (2 << 20)}); let bin = ''; for (let i = 0; i < s.length; i += 32768) bin += String.fromCharCode.apply(null, s.subarray(i, i + 32768)); return btoa(bin);`, args: [] })).value;
    fs.writeSync(fd, Buffer.from(b64, 'base64'));
  }
  fs.closeSync(fd);
} finally { await j('DELETE', `/session/${sid}`); }
