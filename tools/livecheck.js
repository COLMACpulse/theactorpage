/* LIVE CHECK (Dec 21): the real site from outside, as a new visitor. Run by .github/workflows/site_check.yml.
   Every page at BASE (theactorpage.com) on a computer and a phone-size screen: it loads, its own files load, no page
   errors, nothing sideways. Then the API answers, and an actor's live page (PAGE) plays its clips with nothing blocked.
   Prints ::error:: / ::notice:: lines for GitHub. node tools/livecheck.js <pages.txt> */
const { chromium } = require('playwright'); const fs = require('fs');
const BASE = (process.env.BASE || 'https://theactorpage.com/').replace(/\/?$/, '/'), PAGE = process.env.PAGE || '';
const pages = fs.readFileSync(process.argv[2], 'utf8').trim().split('\n').filter(x => x && !/gauntlet|\/tests\//.test(x));
(async () => {
  const b = await chromium.launch(); let bad = 0; const err = m => { bad++; console.log('::error::' + m); };
  for (const [nm, vp] of [['computer', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    for (const pg of pages) {
      const c = await b.newContext({ viewport: vp }); const p = await c.newPage(); const E = [], M = [];
      p.on('pageerror', e => E.push(e.message.slice(0, 140)));
      p.on('response', r => { const u = r.url(); if (u.startsWith(BASE) && r.status() >= 400) M.push(r.status() + ' ' + u.slice(BASE.length)); });
      let st = 0; try { const r = await p.goto(BASE + pg, { waitUntil: 'load', timeout: 30000 }); st = r ? r.status() : 0; } catch (e) { E.push('LOAD ' + e.message.slice(0, 80)); }
      await p.waitForTimeout(1200);
      const side = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1).catch(() => false);
      if (st >= 400 || !st) err(pg + ' [' + nm + ']: HTTP ' + st);
      if (E.length) err(pg + ' [' + nm + ']: page error: ' + [...new Set(E)].join(' | '));
      if (M.length) err(pg + ' [' + nm + ']: files missing: ' + [...new Set(M)].join(', '));
      if (side) err(pg + ' [' + nm + ']: sideways scroll');
      await c.close();
    }
  }
  /* the API, and www */
  const api = await fetch(BASE.replace('://', '://api.') + 'api/names/live-check-name').then(r => r.json()).catch(e => ({ e: e.message }));
  if (!('free' in api)) err('api: no answer ' + JSON.stringify(api)); else console.log('::notice::the API answers');
  const www = await fetch(BASE.replace('://', '://www.'), { redirect: 'manual' }).catch(() => null);
  if (!www || www.status !== 301 || !String(www.headers.get('location')).startsWith(BASE)) err('www does not go to ' + BASE + ' (' + (www && www.status) + ')'); else console.log('::notice::www goes to ' + BASE);
  /* nobody is tracked: no analytics script added to the site */
  const fp = await fetch(BASE).then(r => r.text()).catch(() => '');
  if (/cloudflareinsights|beacon\.min\.js/.test(fp)) err('the site has an analytics script added to it'); else console.log('::notice::no analytics script on the site');
  /* an actor's live page */
  if (PAGE) {
    const c = await b.newContext({ viewport: { width: 1280, height: 900 } }); const p = await c.newPage(); const E = [];
    p.on('pageerror', e => E.push(e.message)); p.on('console', m => { if (/Content Security Policy/.test(m.text())) E.push(m.text().slice(0, 160)); });
    const r = await p.goto(PAGE, { waitUntil: 'load' }).catch(() => null); await p.waitForTimeout(1500);
    const n = await p.evaluate(() => ({ posters: document.querySelectorAll('.wcard').length, multi: document.querySelectorAll('.lbx.many').length })).catch(() => ({}));
    if (!r || r.status() !== 200) err('live page ' + PAGE + ': HTTP ' + (r && r.status()));
    if (n.multi) { const id = await p.evaluate(() => document.querySelector('.lbx.many').id); await p.goto(PAGE + '#' + id); await p.waitForTimeout(500);
      await p.click('.lbx:target .lbt[data-i="1"]').catch(e => E.push('click ' + e.message.slice(0, 60))); await p.waitForTimeout(300);
      const on = await p.evaluate(() => { const v = document.querySelector('.lbx:target .lbv.on'); return v && v.dataset.i; });
      if (on !== '1') err('live page: CLIP 2 does not switch (shows ' + on + ')'); else console.log('::notice::live page: CLIP 2 switches'); }
    if (E.length) err('live page: ' + [...new Set(E)].join(' | ')); else console.log('::notice::live page loads: ' + n.posters + ' posters, ' + n.multi + ' with several clips, nothing blocked');
    await c.close();
  }
  await b.close(); console.log(bad ? bad + ' problems' : '::notice::all ' + pages.length + ' pages fine, computer and phone'); process.exit(bad ? 1 : 0);
})();
