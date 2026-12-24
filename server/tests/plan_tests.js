/* FREE AND PRO on the host (Dec 23), in Miniflare with a throwaway bucket and a pretend Cloudflare API.
   Off (PRO_ON unset): everything works as before. On: free is FREE_MB for page + clips, one device at a time, no studio
   online, no send links, a "Made with THEACTORPAGE" line on the page. Lemon Squeezy's signed message makes a page Pro;
   a cancelled plan stays Pro until it ends; an expired one drops back to free and nothing is deleted. COMP gives Pro free.
   Pro adds an own domain, served at that domain with no line; when Pro ends it points back to the page's own address.
   cd server && npm i && node tests/plan_tests.js */
const { Miniflare } = require('miniflare'); const path = require('path'); const crypto = require('crypto');
(async () => {
  let ok = true; const want = (n, x, y) => { console.log((x ? 'PASS ' : 'FAIL ') + n + (x || y === undefined ? '' : ' ' + JSON.stringify(y).slice(0, 300))); if (!x) ok = false; };
  const MB = 1048576, SECRET = 'test-signing-secret';
  const cfHosts = {};
  const outbound = async req => { const u = new URL(req.url);
    if (u.hostname !== 'api.cloudflare.com') return new Response('no', { status: 502 });
    const m = u.pathname.match(/custom_hostnames(?:\/([\w-]+))?$/);
    if (req.method === 'POST') { const b = await req.json(), id = 'ch' + Object.keys(cfHosts).length; cfHosts[id] = b.hostname; return Response.json({ success: true, result: { id, hostname: b.hostname, status: 'pending' } }); }
    if (req.method === 'GET' && m && m[1]) return Response.json({ success: true, result: { id: m[1], status: 'active', ssl: { status: 'active' } } });
    if (req.method === 'DELETE' && m && m[1]) { delete cfHosts[m[1]]; return Response.json({ success: true }); }
    return Response.json({ success: false }); };
  const base = { ZONE: 'theactorpage.test', ORIGINS: 'https://theactorpage.test', LIB_MB: '40', PART_MB: '5', MAX_SITE_MB: '250' };
  const mk = b => new Miniflare({ modules: true, scriptPath: path.join(__dirname, '..', 'worker.js'), r2Buckets: ['SITES'], bindings: Object.assign({}, base, b), outboundService: outbound });
  const A = 'https://api.theactorpage.test', H = k => ({ authorization: 'Bearer ' + k }), JH = k => Object.assign({ 'content-type': 'application/json' }, H(k));
  const run = mf => { const F = (u, o) => mf.dispatchFetch(u, o); const J = async (u, o) => { const r = await F(u, o); let b = null; try { b = await r.clone().json(); } catch (e) { } return { s: r.status, b, r }; };
    const claim = async n => (await J(A + '/api/claim', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: n }) })).b;
    const publish = async (n, key, html) => { const v = (await J(A + '/api/sites/' + n + '/begin', { method: 'POST', headers: H(key) })).b.ver;
      await J(A + '/api/sites/' + n + '/files/index.html?v=' + v, { method: 'PUT', headers: H(key), body: html });
      return J(A + '/api/sites/' + n + '/commit', { method: 'POST', headers: JH(key), body: JSON.stringify({ ver: v, files: ['index.html'] }) }); };
    const clip = async (n, key) => { const body = new Uint8Array(2 * MB).fill(7); const st = await J(A + '/api/lib/' + n + '/start', { method: 'POST', headers: JH(key), body: JSON.stringify({ name: 'take.mp4', size: body.length }) });
      await J(A + '/api/lib/' + n + '/part/' + st.b.id + '?p=1', { method: 'PUT', headers: H(key), body }); await J(A + '/api/lib/' + n + '/finish/' + st.b.id, { method: 'POST', headers: H(key) }); return st.b.id; };
    return { F, J, claim, publish, clip }; };
  const PAGE = '<!doctype html><html><body><h1>Riley Hart</h1></body></html>';

  /* OFF: as before */
  { const { F, J, claim, publish, clip } = run(mk({}));
    const c = await claim('riley-hart'); let r = await J(A + '/api/plan/riley-hart', { headers: H(c.key) });
    want('off: the plan says off, no cap', r.s === 200 && r.b.on === false && r.b.cap === null, r.b);
    await publish('riley-hart', c.key, PAGE); let p = await F('https://riley-hart.theactorpage.test/'); let t = await p.text();
    want('off: no line on the page', !/Made with THEACTORPAGE/.test(t));
    r = await J(A + '/api/studio/riley-hart', { headers: H(c.key) }); want('off: studio online works', r.s === 200);
    const id = await clip('riley-hart', c.key); r = await J(A + '/api/lib/riley-hart/' + id + '/link?days=3', { headers: H(c.key) }); want('off: a send link works', r.s === 200 && r.b.url);
    const rc = await J(A + '/api/recover', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'riley-hart', backup: c.backup }) });
    r = await J(A + '/api/plan/riley-hart', { headers: H(c.key) }); want('off: signing in elsewhere keeps the first computer in', rc.s === 200 && r.s === 200 && !rc.b.one);
  }

  /* ON */
  const mf = mk({ PRO_ON: '1', FREE_MB: '10', PRO_MB: '30', LS_SECRET: SECRET, COMP: 'col-page:2099-12-31,old-comp:2020-01-01', LS_MONTH: 'https://colmac.lemonsqueezy.com/buy/m1', LS_YEAR: 'https://colmac.lemonsqueezy.com/buy/y1', CF_TOKEN: 'tok', ZONE_ID: 'zid' });
  const { F, J, claim, publish, clip } = run(mf);
  const c = await claim('riley-hart'); let key = c.key;
  let r = await J(A + '/api/plan/riley-hart', { headers: H(key) });
  want('on: a new page is free, 10 MB here, with its checkout links', r.b.on && r.b.tier === 'free' && r.b.cap === 10 * MB && r.b.month === 'https://colmac.lemonsqueezy.com/buy/m1?checkout[custom][page]=riley-hart' && /y1\?/.test(r.b.year), r.b);
  r = await J(A + '/api/plan/riley-hart'); want('on: the plan needs the key', r.s === 403);
  r = await J(A + '/api/studio/riley-hart', { headers: H(key) }); want('free: studio online is Pro', r.s === 402 && r.b.pro && /in Pro/.test(r.b.why), r.b);
  const id = await clip('riley-hart', key);
  r = await J(A + '/api/lib/riley-hart/' + id + '/link', { headers: H(key) }); want('free: watching your own clip works', r.s === 200 && r.b.url);
  r = await J(A + '/api/lib/riley-hart/' + id + '/link?days=3', { headers: H(key) }); want('free: a send link is Pro', r.s === 402 && r.b.pro);
  r = await J(A + '/api/lib/riley-hart/start', { method: 'POST', headers: JH(key), body: JSON.stringify({ name: 'reel.mp4', size: 9 * MB }) });
  want('free: over the free amount: full, says Pro', r.s === 413 && r.b.full && r.b.pro && /free 1 GB is full/.test(r.b.why), r.b);
  r = await publish('riley-hart', key, PAGE); want('free: the page goes up', r.s === 200, r.b);
  let p = await F('https://riley-hart.theactorpage.test/'), t = await p.text();
  want('free: the page has the Made with THEACTORPAGE line, inside the body', /Made with THEACTORPAGE<\/a><\/p><\/body>/.test(t) && [null, String(Buffer.byteLength(t))].includes(p.headers.get('content-length')), t.slice(-120));
  r = await publish('riley-hart', key, PAGE + 'x'.repeat(9 * MB)); want('free: a page that would go over is refused, says how much is left', r.s === 413 && r.b.pro && /MB left/.test(r.b.why), r.b);
  r = await J(A + '/api/plan/riley-hart', { headers: H(key) }); want('free: the page and the clip are counted', r.b.used === r.b.parts.page + r.b.parts.lib && r.b.parts.lib === 2 * MB && r.b.room === 10 * MB - r.b.used, r.b);
  r = await J(A + '/api/sites/riley-hart/domain', { method: 'POST', headers: JH(key), body: JSON.stringify({ domain: 'www.rileyhart.com' }) }); want('free: own domain is Pro', r.s === 402);

  const rc = await J(A + '/api/recover', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'riley-hart', backup: c.backup }) });
  const oldOut = (await J(A + '/api/plan/riley-hart', { headers: H(key) })).s, newIn = (await J(A + '/api/plan/riley-hart', { headers: H(rc.b.key) })).s;
  want('free: signing in on another device signs the first one out', rc.b.one && oldOut === 403 && newIn === 200, { oldOut, newIn });
  key = rc.b.key;

  /* Lemon Squeezy */
  const ls = async (ev, attrs, custom, sig, sid) => { const body = JSON.stringify({ meta: { event_name: ev, custom_data: custom }, data: { type: 'subscriptions', id: sid || '555', attributes: attrs } });
    const s = sig || crypto.createHmac('sha256', SECRET).update(body).digest('hex'); return J(A + '/api/pay/ls', { method: 'POST', headers: { 'content-type': 'application/json', 'x-signature': s }, body }); };
  r = await ls('subscription_created', { status: 'active', updated_at: '2027-01-01T00:00:00Z' }, { page: 'riley-hart' }, 'f'.repeat(64)); want('payment message with a bad signature: refused', r.s === 401);
  r = await ls('subscription_created', { status: 'active', renews_at: '2027-02-01T00:00:00Z', updated_at: '2027-01-01T00:00:00Z', urls: { customer_portal: 'https://colmac.lemonsqueezy.com/billing' } }, { page: 'riley-hart' });
  want('payment: the page is Pro', r.s === 200 && r.b.tier === 'pro', r.b);
  r = await J(A + '/api/plan/riley-hart', { headers: H(key) });
  want('pro: 30 MB here, no checkout links, the billing link, renews', r.b.pro && r.b.cap === 30 * MB && !r.b.month && r.b.portal && r.b.renews, r.b);
  p = await F('https://riley-hart.theactorpage.test/'); t = await p.text(); want('pro: no line on the page', !/Made with/.test(t));
  r = await J(A + '/api/studio/riley-hart', { headers: H(key) }); want('pro: studio online works', r.s === 200);
  r = await J(A + '/api/lib/riley-hart/' + id + '/link?days=3', { headers: H(key) }); want('pro: send link works', r.s === 200);
  const rc2 = await J(A + '/api/recover', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'riley-hart', backup: c.backup }) });
  want('pro: signing in elsewhere keeps this device in too', !rc2.b.one && (await J(A + '/api/plan/riley-hart', { headers: H(key) })).s === 200);

  /* own domain */
  r = await J(A + '/api/sites/riley-hart/domain', { method: 'POST', headers: JH(key), body: JSON.stringify({ domain: 'not a domain' }) }); want('domain: a bad one is refused in plain words', r.s === 400 && /www\.yourname\.com/.test(r.b.why));
  r = await J(A + '/api/sites/riley-hart/domain', { method: 'POST', headers: JH(key), body: JSON.stringify({ domain: 'me.theactorpage.test' }) }); want('domain: ours is refused', r.s === 400);
  r = await J(A + '/api/sites/riley-hart/domain', { method: 'POST', headers: JH(key), body: JSON.stringify({ domain: 'https://WWW.RileyHart.com/' }) });
  want('domain: added, cleaned up, says where to point it', r.s === 200 && r.b.host === 'www.rileyhart.com' && r.b.cname === 'pages.theactorpage.test' && Object.values(cfHosts).includes('www.rileyhart.com'), r.b);
  r = await J(A + '/api/sites/riley-hart/domain', { headers: H(key) }); want('domain: status comes back live', r.b.live === true);
  p = await F('https://www.rileyhart.com/'); t = await p.text(); want('domain: the page answers at its own domain, no line', p.status === 200 && /Riley Hart/.test(t) && !/Made with/.test(t));
  const c2 = await claim('sam-actor'); await ls('subscription_created', { status: 'active', updated_at: '2027-01-01T00:00:00Z' }, { page: 'sam-actor' }, null, '777');
  r = await J(A + '/api/sites/sam-actor/domain', { method: 'POST', headers: JH(c2.key), body: JSON.stringify({ domain: 'www.rileyhart.com' }) }); want('domain: someone else\'s is refused', r.s === 409);

  /* ending */
  r = await ls('subscription_updated', { status: 'active', updated_at: '2026-12-01T00:00:00Z' }, { page: 'riley-hart' }); want('an older message is ignored', r.b.skip === 'older');
  r = await ls('subscription_cancelled', { status: 'cancelled', ends_at: '2099-01-01T00:00:00Z', updated_at: '2027-01-05T00:00:00Z' }, {});
  r = await J(A + '/api/plan/riley-hart', { headers: H(key) }); want('cancelled: still Pro until it ends (found by its subscription)', r.b.pro && r.b.until === '2099-01-01T00:00:00Z', r.b);
  r = await ls('subscription_expired', { status: 'expired', updated_at: '2027-01-06T00:00:00Z' }, {});
  r = await J(A + '/api/plan/riley-hart', { headers: H(key) }); want('expired: back to free', r.b.tier === 'free', r.b);
  r = await J(A + '/api/lib/riley-hart', { headers: H(key) }); want('expired: nothing deleted', r.b.items.length === 1);
  p = await F('https://riley-hart.theactorpage.test/'); want('expired: the page stays up, with the line', p.status === 200 && /Made with/.test(await p.text()));
  p = await F('https://www.rileyhart.com/about', { redirect: 'manual' }); want('expired: the own domain points back to the page\'s address', p.status === 302 && p.headers.get('location') === 'https://riley-hart.theactorpage.test/about', p.headers.get('location'));
  r = await J(A + '/api/sites/riley-hart/domain', { method: 'DELETE', headers: H(key) }); want('domain: removed', r.b.gone && !Object.values(cfHosts).includes('www.rileyhart.com'));

  /* comp */
  const cc = await claim('col-page'), co = await claim('old-comp');
  want('COMP: Pro for free', (await J(A + '/api/plan/col-page', { headers: H(cc.key) })).b.comp === true);
  want('COMP: a free year that\'s over is free', (await J(A + '/api/plan/old-comp', { headers: H(co.key) })).b.tier === 'free');
  console.log(ok ? 'ALL PASS' : 'SOME FAILED'); process.exit(ok ? 0 : 1);
})();
