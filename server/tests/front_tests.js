/* THEACTORPAGE.COM ITSELF (Dec 21): the host shows the site, served from where it's built, at the short address; the long
   address keeps working. In Miniflare, with the site served by a small local server standing in for GitHub Pages.
   A folder without its slash is sent to the short address; www goes to theactorpage.com; nothing but reading; the API,
   pages at name.theactorpage.com and play links are as before. cd server && npm i && node tests/front_tests.js */
const { Miniflare } = require('miniflare'); const path = require('path'), http = require('http');
(async () => {
  let ok = true; const want = (n, x, y) => { console.log((x ? 'PASS ' : 'FAIL ') + n + (x || y === undefined ? '' : ' ' + JSON.stringify(y).slice(0, 300))); if (!x) ok = false; };
  /* GitHub Pages, stood in for: /theactorpage/ holds the site, a folder without its slash redirects with the long address */
  const gh = http.createServer((q, r) => {
    const u = q.url;
    if (u === '/theactorpage/' || u === '/theactorpage/index.html') { r.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'max-age=600', 'x-github-request-id': 'X1', 'set-cookie': 'a=b' }); return r.end('<!doctype html><title>THEACTORPAGE</title>studio'); }
    if (u === '/theactorpage/signin') { r.writeHead(301, { location: 'http://127.0.0.1:8899/theactorpage/signin/' }); return r.end(); }
    if (u === '/theactorpage/signin/') { r.writeHead(200, { 'content-type': 'text/html' }); return r.end('<h1>Sign in</h1>'); }
    if (u === '/theactorpage/sw.js') { r.writeHead(200, { 'content-type': 'application/javascript' }); return r.end("const CACHE='tap1';"); }
    r.writeHead(404, { 'content-type': 'text/html' }); r.end('not found');
  }).listen(8899);
  const mf = new Miniflare({ modules: true, scriptPath: path.join(__dirname, '..', 'worker.js'), r2Buckets: ['SITES'],
    bindings: { ZONE: 'theactorpage.test', ORIGINS: 'https://theactorpage.test', SITE_ORIGIN: 'http://127.0.0.1:8899/theactorpage' } });
  const F = (u, o) => mf.dispatchFetch(u, Object.assign({ redirect: 'manual' }, o || {}));
  let r = await F('https://theactorpage.test/'); let t = await r.text();
  want('theactorpage.com: the site', r.status === 200 && /THEACTORPAGE/.test(t) && /text\/html/.test(r.headers.get('content-type')), [r.status, t]);
  want('nothing of GitHub\'s own passed on (no cookie, no request id)', !r.headers.get('set-cookie') && !r.headers.get('x-github-request-id') && r.headers.get('x-content-type-options') === 'nosniff');
  want('no-transform: Cloudflare adds no analytics script to the site', /no-transform/.test(r.headers.get('cache-control') || ''), r.headers.get('cache-control'));
  r = await F('https://theactorpage.test/sw.js'); want('its files too (the offline copy\'s list)', r.status === 200 && /CACHE='tap1'/.test(await r.text()));
  r = await F('https://theactorpage.test/signin'); want('a folder without its slash: sent to the short address, not the long one', r.status === 301 && r.headers.get('location') === 'https://theactorpage.test/signin/', [r.status, r.headers.get('location')]);
  r = await F('https://theactorpage.test/signin/'); want('and it opens', r.status === 200 && /Sign in/.test(await r.text()));
  r = await F('https://theactorpage.test/nope/'); want('a page that isn\'t there: not found', r.status === 404);
  r = await F('https://theactorpage.test/', { method: 'POST', body: 'x' }); want('only reading: nothing can be sent to the site', r.status === 405);
  r = await F('https://www.theactorpage.test/hub/?tab=package'); want('www goes to theactorpage.com, same page', r.status === 301 && r.headers.get('location') === 'https://theactorpage.test/hub/?tab=package', r.headers.get('location'));
  r = await F('https://theactorpage.test/api/names/riley-hart'); let b = await r.json(); want('the API still answers on theactorpage.com/api', r.status === 200 && b.free === true, b);
  r = await F('https://api.theactorpage.test/api/names/riley-hart'); want('and on api.theactorpage.com', r.status === 200);
  r = await F('https://riley-hart.theactorpage.test/'); want('name.theactorpage.com is still an actor\'s page (not up: says so)', r.status === 404 && /isn't up right now/.test(await r.text()));
  await mf.dispose(); gh.close(); console.log(ok ? 'ALL PASS' : 'SOME FAILED'); process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
