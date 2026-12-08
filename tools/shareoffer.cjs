// Live (TEST_EMAIL / TEST_PW, the approved test user): a newer conversion of the same PDF offered and taken, its fix with it (v198, shared.js).
const { chromium } = require('playwright');
const URL0 = 'http://localhost:8097/resonate/';
let fails = 0; const check = (ok, m) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${m}`); if (!ok) fails++; };
(async () => {
  const b = await chromium.launch({ proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } });
  const ctx = await b.newContext({ viewport: { width: 400, height: 820 } }); const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log(`  [pageerror] ${e.message}`)); p.on('console', (m) => { if (/shared/.test(m.text())) console.log('  [c] ' + m.text().slice(0, 200)); });
  const mod = (f, fn, args) => p.evaluate(async ([f, fn, args]) => { const m = await import(`/resonate/${f}?v=199`); return m[fn](...args); }, [f, fn, args]);
  await p.goto(URL0 + 'account.html');
  await p.waitForFunction(() => window.resonateDebug?.().view === 'out', null, { timeout: 15000 });
  await p.fill('#email', process.env.TEST_EMAIL); await p.fill('#password', process.env.TEST_PW); await p.click('#signin');
  await p.waitForFunction(() => window.resonateDebug?.().view === 'in', null, { timeout: 20000 });
  await p.goto(URL0); await p.waitForTimeout(2000);
  for (const x of await mod('library.js', 'listSongs', [])) if (/^(Offer|Share Test)/.test(x.title) || x.title === 'Amazing Grace') await mod('forget.js', 'forgetSong', [x.id]);
  const grace = await (await fetch(URL0 + 'songs/amazing-grace.musicxml')).text();
  const pdf = Array.from(Buffer.from('%PDF-1.4\n% offer ' + Date.now() + '\n%%EOF\n'));
  const add = (title, xml, n) => p.evaluate(async ([t, xml, bytes, n]) => { const m = await import('/resonate/library.js?v=199'); return m.addSong(t, xml, { source: 'pdf', engine: { n, m: 0, id: 'x', at: Date.now() }, pdf: new Uint8Array(bytes).buffer }); }, [title, xml, pdf, n]);
  const xNew = grace + '\n<!-- new -->';
  const xOld = grace + '\n<!-- old -->';
  const a = await add('Offer New', xNew, 35);
  await mod('shared.js', 'conversionPass', []);
  const sha = (await p.evaluate(() => JSON.parse(localStorage.getItem('resonate.pdfsha'))))[a].sha;
  // a fix on the shared copy (as if another account's AI corrected it)
  const r = await p.evaluate(async ([sha, xml]) => { const { ready } = await import('/resonate/assist.js?v=199'); const c = await ready(); const q = await c.sb.rpc('conversion_share', { p_pdf_sha: sha, p_xml: xml, p_n: 35, p_m: 0, p_corr: [{ id: 'k1', part: 'P1', measure: '1', xml: '<measure number="1"/>', was: null, why: 'test', by: 'test', at: new Date().toISOString() }], p_title: 'x' }); return q.data || JSON.stringify(q.error); }, [sha, xNew]);
  check(r === 'kept', 'a fix kept on the shared conversion: ' + r);
  const o = await add('Offer Old', xOld, 34);
  await mod('shared.js', 'conversionPass', []);
  const off = await mod('shared.js', 'offers', []);
  check(off[o]?.kind === 'conv' && off[o].n === 35 && off[o].fixes === 1, 'the old one is offered v35 + 1 fix: ' + JSON.stringify(off[o]));
  check(!off[a]?.kind || off[a].kind === 'fixes', 'the new one: ' + JSON.stringify(off[a]));
  await p.click('#songs-btn'); await p.waitForTimeout(800);
  check(await p.evaluate((o) => !!document.querySelector(`.song[data-id="${o}"] .shr`), o), 'its row has the badge');
  await p.click(`.songrow[data-id="${o}"] .more`); await p.waitForTimeout(300);
  const label = await p.textContent('#row-menu');
  check(/Use newer conversion · v35\.0 \+ 1 fix/.test(label), 'menu: ' + label.replace(/\s+/g, ' ').slice(0, 90));
  check(/Share link/.test(label), 'menu has Share link…');
  await p.click('#row-menu [data-act="take"]'); await p.waitForTimeout(3000);
  const song = await mod('library.js', 'getSong', [o]);
  check(song.xml === xNew && song.engine?.n === 35, 'taken: the newer MusicXML under the same id');
  const corr = await p.evaluate(async (o) => { const { ready } = await import('/resonate/assist.js?v=199'); const c = await ready(); return (await c.sb.from('score_corrections').select('data').eq('song', o).maybeSingle()).data; }, o);
  check(corr?.data?.items?.length === 1, 'its fix is in my corrections');
  // cleanup
  for (const id of [a, o]) await mod('forget.js', 'forgetSong', [id]);
  await mod('sync.js', 'syncNow', []); await p.waitForTimeout(3000);
  console.log(fails ? `${fails} FAIL` : 'all ok');
  await b.close(); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('ERR', e); process.exit(1); });
