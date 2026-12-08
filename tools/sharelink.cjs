// Live (TEST_EMAIL / TEST_PW, the approved test user): a share link made, opened signed out, copied, turned off (v198, shared.js).
const { chromium } = require('playwright');
const URL0 = 'http://localhost:8097/resonate/';
const EMAIL = process.env.TEST_EMAIL, PW = process.env.TEST_PW;
let fails = 0; const check = (ok, m) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${m}`); if (!ok) fails++; };
(async () => {
  const b = await chromium.launch({ proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } });
  const dev = async (n) => { const ctx = await b.newContext({ viewport: { width: 400, height: 820 } }); const p = await ctx.newPage(); p.on('pageerror', (e) => console.log(`  [${n} pageerror] ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error' || /shared|share link/.test(m.text())) console.log(`  [${n} ${m.type()}] ${m.text().slice(0, 200)}`); }); return { ctx, p }; };
  const mod = (p, f, fn, args) => p.evaluate(async ([f, fn, args]) => { const m = await import(`/resonate/${f}?v=199`); return m[fn](...args); }, [f, fn, args]);
  const settle = async (p) => { for (let i = 0; i < 100; i++) { const s = await p.evaluate(() => window.resonateSync?.()).catch(() => null); if (s && !s.state.running && s.state.last && !s.state.last.skipped) return; await p.waitForTimeout(400); } };
  const A = await dev('A');
  await A.p.goto(URL0 + 'account.html');
  await A.p.waitForFunction(() => window.resonateDebug?.().view === 'out', null, { timeout: 15000 });
  await A.p.fill('#email', EMAIL); await A.p.fill('#password', PW); await A.p.click('#signin');
  await A.p.waitForFunction(() => window.resonateDebug?.().view === 'in', null, { timeout: 20000 });
  await A.p.goto(URL0); await A.p.waitForTimeout(2000);
  for (const s of await mod(A.p, 'library.js', 'listSongs', [])) if (/^(Offer (Old|New)|Share Test)$/.test(s.title)) await mod(A.p, 'forget.js', 'forgetSong', [s.id]); // (leftovers)
  const grace = await (await fetch(URL0 + 'songs/amazing-grace.musicxml')).text();
  const xml = grace.replace(/<movement-title>[^<]*<\/movement-title>/, '<movement-title>Share Test</movement-title>');
  const pdfBytes = Array.from(Buffer.from('%PDF-1.4\n% share test ' + Date.now() + '\n%%EOF\n'));
  const id = await A.p.evaluate(async ([xml, bytes]) => { const m = await import('/resonate/library.js?v=199'); return m.addSong('Share Test', xml, { source: 'pdf', engine: { n: 35, m: 0, id: 'x', at: Date.now() }, pdf: new Uint8Array(bytes).buffer, pdfName: 'share.pdf' }); }, [xml, pdfBytes]);
  await mod(A.p, 'sync.js', 'syncNow', []); await settle(A.p);
  const url = await mod(A.p, 'shared.js', 'createLink', [id, 'Share Test', 24]);
  check(/\?s=[A-Za-z0-9_-]{20,}$/.test(url), `link made ${url.replace(/s=.*/, 's=…')}`);
  const links = await mod(A.p, 'shared.js', 'listLinks', [id]);
  check(links.length === 1 && links[0].expires_at, 'listed, until tomorrow');
  // B: signed out
  const B = await dev('B');
  await B.p.goto(url.replace(/^https?:\/\/[^/]+\/resonate\//, URL0)); await B.p.waitForTimeout(6000);
  const bl = await mod(B.p, 'library.js', 'listSongs', []);
  const sh = bl.find((s) => s.sh);
  check(!!sh && sh.title === 'Share Test' && sh.exp > Date.now(), `B: the shared copy is here (${sh?.id})`);
  check(await B.p.evaluate(() => !document.getElementById('shared-chip').hidden && document.getElementById('shared-chip').textContent), 'B: the Shared chip shows ' + await B.p.textContent('#shared-chip').catch(() => ''));
  check(!!(await mod(B.p, 'library.js', 'getPdf', [sh.id]))?.pdf, 'B: its PDF came too');
  await B.p.click('#shared-chip button'); await B.p.waitForTimeout(1500);
  const bl2 = await mod(B.p, 'library.js', 'listSongs', []);
  check(bl2.filter((s) => s.title === 'Share Test').length === 2 && bl2.some((s) => s.title === 'Share Test' && !s.sh), 'B: copied — two versions');
  // opens: B counted once, however often it opens; A's own reads don't count
  await mod(B.p, 'shared.js', 'refreshShared', []);
  let ol = await mod(A.p, 'shared.js', 'listLinks', [id]);
  check(ol[0]?.opens === 1, `opens: B counted once (${ol[0]?.opens})`);
  // the Share sheet on A: ⋯ → Share… → the link with "opened by 1", + → the lengths
  await A.p.evaluate(() => document.getElementById('songs-btn').click()); await A.p.waitForTimeout(1200);
  await A.p.click(`.songrow[data-id="${id}"] [data-act=menu]`); await A.p.click('#row-menu [data-act=share]');
  await A.p.waitForSelector('.sh-link', { timeout: 10000 });
  const card = await A.p.textContent('.sh-link');
  check(/opened by 1/.test(card), 'sheet: ' + card.replace(/\s+/g, ' ').trim());
  if (process.env.SHOTS) await A.p.screenshot({ path: process.env.SHOTS + '/share-list.png' });
  await A.p.click('.sh-plus'); await A.p.waitForTimeout(300);
  check(await A.p.isVisible('.sh-new'), '+ shows the lengths');
  if (process.env.SHOTS) await A.p.screenshot({ path: process.env.SHOTS + '/share-plus.png' });
  await A.p.click('.sh-new [data-h="168"]'); await A.p.waitForFunction(() => document.querySelectorAll('.sh-link').length === 2, null, { timeout: 10000 });
  check(true, '1 week made from the sheet');
  if (process.env.SHOTS) await A.p.screenshot({ path: process.env.SHOTS + '/share-two.png' });
  for (const l of (await mod(A.p, 'shared.js', 'listLinks', [id])).filter((l) => l.token !== links[0].token)) await mod(A.p, 'shared.js', 'removeLink', [l.token]);
  await A.p.click('.sh-x');
  // shared conversions: A offers its conversion
  await mod(A.p, 'shared.js', 'conversionPass', []);
  const sha = (await A.p.evaluate(() => JSON.parse(localStorage.getItem('resonate.pdfsha'))))[id]?.sha;
  check(!!sha, 'A: the PDF sha ' + sha?.slice(0, 8));
  console.log('SHA', sha);
  // A turns the link off; B refreshes: its shared copy goes, its own copy stays
  await mod(A.p, 'shared.js', 'removeLink', [links[0].token]);
  const gone = await mod(B.p, 'shared.js', 'refreshShared', []);
  const bl3 = await mod(B.p, 'library.js', 'listSongs', []);
  check(gone.length === 1 && !bl3.some((s) => s.sh) && bl3.some((s) => s.title === 'Share Test'), 'B: the link off → the shared copy gone, the copy kept');
  // cleanup on A
  await mod(A.p, 'forget.js', 'forgetSong', [id]); await mod(A.p, 'sync.js', 'syncNow', []); await settle(A.p);
  console.log('ID', id, fails ? `${fails} FAIL` : 'all ok');
  await b.close(); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('ERR', e); process.exit(1); });
