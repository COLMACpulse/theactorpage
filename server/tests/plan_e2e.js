/* FREE AND PRO in the studio (Dec 23): a made-up actor, Sam Actor, on the Your page tab with plans switched on.
   Free: FREE, room left in clips, the Pro line, Go Pro links that carry the page's name. The page shows the Made with line.
   Then Lemon Squeezy says paid: PRO, billing, YOUR DOMAIN; adding www.samactor.com says where to point it; once it's
   live the page answers there. Computer light, then phone dark: nothing sideways, no errors.
   Host: server/worker.js in Miniflare on :8787 (Cloudflare's API pretended). Site on :8811. */
const { chromium } = require('playwright'); const { Miniflare } = require('miniflare'); const path = require('path'), crypto = require('crypto');
(async () => {
  let ok = true; const want = (n, x, y) => { console.log((x ? 'PASS ' : 'FAIL ') + n + (x || y === undefined ? '' : ' ' + JSON.stringify(y).slice(0, 400))); if (!x) ok = false; };
  let live = false;
  const outbound = async req => { const u = new URL(req.url); if (u.hostname !== 'api.cloudflare.com') return new Response('no', { status: 502 });
    if (req.method === 'POST') return Response.json({ success: true, result: { id: 'ch1', status: 'pending' } });
    if (req.method === 'GET') return Response.json({ success: true, result: { id: 'ch1', status: live ? 'active' : 'pending', ssl: { status: live ? 'active' : 'pending_validation' } } });
    return Response.json({ success: true }); };
  const mf = new Miniflare({ modules: true, scriptPath: path.join(__dirname, '..', 'worker.js'), r2Buckets: ['SITES'], port: 8787, outboundService: outbound,
    bindings: { ZONE: 'theactorpage.test', ORIGINS: 'http://localhost:8811', PRO_ON: '1', LS_SECRET: 's3', LS_MONTH: 'https://colmac.lemonsqueezy.com/buy/m1', LS_YEAR: 'https://colmac.lemonsqueezy.com/buy/y1', CF_TOKEN: 't', ZONE_ID: 'z', DOMAIN_TARGET: 'pages.theactorpage.com' } });
  await mf.ready; const A = 'http://localhost:8787';
  const c = await (await fetch(A + '/api/claim', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'sam-actor' }) })).json();
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' }); const errs = [];
  const open = async (vp, cs) => { const x = await b.newContext({ viewport: vp, colorScheme: cs });
    await x.addInitScript(o => { localStorage.setItem('tap_api', 'http://localhost:8787'); localStorage.setItem('hub_online_v1', JSON.stringify(o)); localStorage.setItem('theactorpage_you_v1', JSON.stringify({ name: 'Sam Actor' })); },
      { name: 'sam-actor', key: c.key, backup: c.backup, url: 'http://localhost:8787/s/sam-actor/' });
    const p = await x.newPage(); p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
    await p.goto('http://localhost:8811/hub/?tab=package'); await p.waitForFunction(() => !!document.getElementById('plan'), null, { timeout: 20000 }).catch(() => { }); return p; };
  let p = await open({ width: 1280, height: 900 }, 'light');
  let t = await p.innerText('#online').catch(() => '');
  want('free: FREE, room for about 8 more clips, of 1 GB', /FREE · Room for about 8 more clips/.test(t) && /0 MB of 1 GB used/.test(t), t);
  want('free: says what Pro is, in plain words', /\$8 a month or \$72 a year: your own domain, 50 GB/.test(t), t);
  const href = await p.getAttribute('#gopro', 'href').catch(() => '');
  want('free: Go Pro carries the page name to the checkout', href === 'https://colmac.lemonsqueezy.com/buy/m1?checkout[custom][page]=sam-actor' && !!(await p.$('#goproyr')), href);
  await p.click('#onpub'); await p.waitForFunction(() => /LIVE/.test(document.getElementById('online').innerText), null, { timeout: 60000 }).catch(() => { });
  const pg = await (await fetch(A + '/s/sam-actor/')).text(); want('free: the live page has the Made with THEACTORPAGE line', /Made with THEACTORPAGE/.test(pg));
  want('computer: nothing sideways', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

  const body = JSON.stringify({ meta: { event_name: 'subscription_created', custom_data: { page: 'sam-actor' } }, data: { type: 'subscriptions', id: '9', attributes: { status: 'active', renews_at: '2027-01-23T00:00:00Z', updated_at: '2026-12-23T00:00:00Z', urls: { customer_portal: 'https://colmac.lemonsqueezy.com/billing' } } } });
  await fetch(A + '/api/pay/ls', { method: 'POST', headers: { 'content-type': 'application/json', 'x-signature': crypto.createHmac('sha256', 's3').update(body).digest('hex') }, body });
  await p.click('text=Paid? Check again'); await p.waitForFunction(() => /PRO ·/.test(document.getElementById('online').innerText), null, { timeout: 10000 }).catch(() => { });
  t = await p.innerText('#online');
  want('paid: PRO, of 50 GB, renews, Billing, YOUR DOMAIN', /PRO · .* of 50 GB used/.test(t) && /Renews/.test(t) && /Billing/.test(t) && /YOUR DOMAIN/.test(t) && !(await p.$('#gopro')), t);
  await p.fill('#domin', 'www.samactor.com'); await p.click('#plan button.act'); await p.waitForFunction(() => /waiting for www\.samactor\.com/.test(document.getElementById('online').innerText), null, { timeout: 10000 }).catch(() => { });
  t = await p.innerText('#online');
  want('domain: says exactly what record to add', /waiting for www\.samactor\.com/.test(t) && /CNAME/.test(t) && /pages\.theactorpage\.com/.test(t), t);
  live = true; await p.click('#plan >> text=Check again'); await p.waitForFunction(() => /live at www\.samactor\.com/.test(document.getElementById('online').innerText), null, { timeout: 10000 }).catch(() => { });
  want('domain: once it\'s live, says so', /live at www\.samactor\.com/.test(await p.innerText('#online')));
  const own = await mf.dispatchFetch('https://www.samactor.com/'); const ot = await own.text();
  want('domain: the page answers at www.samactor.com, no line', own.status === 200 && !/Made with/.test(ot));
  await p.screenshot({ path: '/tmp/plan_pro.png', fullPage: false });
  p = await open({ width: 390, height: 844 }, 'dark'); t = await p.innerText('#online').catch(() => '');
  want('phone dark: PRO and the domain show, nothing sideways', /PRO ·/.test(t) && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), t.slice(0, 200));
  await p.evaluate(() => document.getElementById('plan').scrollIntoView()); await p.screenshot({ path: '/tmp/plan_phone.png' });
  want('no page errors', errs.length === 0, errs);
  await b.close(); await mf.dispose(); console.log(ok ? 'ALL PASS' : 'SOME FAILED'); process.exit(ok ? 0 : 1);
})();
