/* A NEW ACTOR, START TO FINISH, BY CLICKING (Dec 21, before the five actors: "catch the bullshit before i have to").
   No shortcuts into the page's insides: only what an actor can see and click. A made-up actor, Sam Actor:
   theactorpage.com: Start here (résumé, headshot), SET UP checklist, DO IT to Footage, a folder of clips sorted and
   uploaded under a new address, DO IT to Your page, Publish, the live page with its credits, KEEP MY STUDIO ONLINE,
   then a second computer: Sign in, and the studio is there. Each step must be findable on screen, no errors, nothing
   sideways. Host: server/worker.js in Miniflare on :8787. Site on :8811. Computer light; the second computer phone-size dark.
   NODE_PATH=<playwright + miniflare> */
const { chromium } = require('playwright'); const { Miniflare } = require('miniflare'); const fs = require('fs'), path = require('path'), os = require('os');
const R = path.join(__dirname, '..', '..'), FX = path.join(R, 'shared', 'fixtures'), OUT = process.env.SHOTS || os.tmpdir();
const night = fs.readFileSync(path.join(FX, 'site_sample', 'media', 'clip-night.webm')), reel = fs.readFileSync(path.join(FX, 'site_sample', 'media', 'reel.webm'));
(async () => {
  let ok = true; const want = (n, x, y) => { console.log((x ? 'PASS ' : 'FAIL ') + n + (x || y === undefined ? '' : ' ' + JSON.stringify(y).slice(0, 500))); if (!x) ok = false; };
  const D = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sam-')), 'MY CLIPS'); fs.mkdirSync(D);
  fs.writeFileSync(path.join(D, 'harbor_line_guest.webm'), night); fs.writeFileSync(path.join(D, 'salt_flats_lead.webm'), reel); fs.writeFileSync(path.join(D, 'notes.txt'), 'made up');
  const mf = new Miniflare({ modules: true, scriptPath: path.join(__dirname, '..', 'worker.js'), r2Buckets: ['SITES'], port: 8787, bindings: { ORIGINS: 'http://localhost:8811', LIB_MB: '5120', PART_MB: '25', MAX_SITE_MB: '400', MAX_FILE_MB: '95' } });
  await mf.ready;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' });
  const comp = async (vp, cs) => { const c = await b.newContext({ viewport: vp, colorScheme: cs }); await c.addInitScript(() => { try { window.showDirectoryPicker = undefined; if (!localStorage.getItem('tap_api')) localStorage.setItem('tap_api', 'http://localhost:8787'); } catch (e) { } }); return c; };
  const c = await comp({ width: 1280, height: 900 }, 'light'), p = await c.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(p.url().split('8811/')[1] + ': ' + e.message)); p.on('dialog', d => { errs.push('dialog: ' + d.message()); d.accept(); });
  const flat = async where => { const w = await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1); if (!w) errs.push('sideways on ' + where); };

  /* 1. the front page, first time */
  await p.goto('http://localhost:8811/'); await p.waitForTimeout(1200);
  let t = await p.innerText('body');
  want('1 first visit: Start here, résumé then headshot, plus Sign in for anyone already set up', /Start here\. Two steps/.test(t) && /Your résumé/.test(t) && /Sign in/.test(t), t.slice(0, 300));
  await p.setInputFiles('#stRes', path.join(FX, 'sam_actor_resume.txt')); await p.waitForTimeout(1500);
  await p.setInputFiles('#stShot', path.join(FX, 'made_up_face.jpg')); await p.waitForTimeout(3000);
  await flat('front');
  t = await p.innerText('body');
  want('2 the studio: your name, SET UP · 2 OF 5, Your clips next with DO IT', /Sam Actor/i.test(t) && /SET UP · 2 OF 5/.test(t) && !!(await p.$('#setup li.next[data-step="clips"] a.sugo')), t.slice(0, 400));
  await p.screenshot({ path: path.join(OUT, 'j1_studio.png') });

  /* 2. clips: DO IT goes to Footage */
  await p.click('#setup li.next a.sugo'); await p.waitForTimeout(1500);
  want('3 DO IT on clips opens Footage', /footage\//.test(p.url()), p.url());
  t = await p.innerText('body');
  want('4 Footage says what to do first: add a drive or folder', /ADD A DRIVE OR FOLDER|Add a drive or folder/i.test(t), t.slice(0, 300));
  await p.setInputFiles('#adddrive', D); await p.waitForFunction(() => window.FOOTAGE && FOOTAGE.scan() && !FOOTAGE.scan().busy, null, { timeout: 90000 }).catch(() => { }); await p.waitForTimeout(500);
  t = await p.innerText('#view');
  want('5 the folder sorted: 2 ready, 1 not a video, nothing sent yet', /READY · 2/.test(t) && /NOT A VIDEO · 1/.test(t) && /Nothing has left this computer yet/.test(t), t.slice(0, 400));
  await p.fill('#ac_name', 'sam-actor'); await p.waitForTimeout(900);
  want('6 picks an address, says it\'s free', /sam-actor\.theactorpage\.com is free/.test(await p.innerText('#ac_why')));
  await p.click('#ac_claim'); await p.waitForTimeout(1000);
  const code = (await p.innerText('#bk_code').catch(() => '')).trim();
  want('7 the backup code shows, with SAVE IT IN MY PASSWORDS and I WROTE IT DOWN', code.length > 10 && !!(await p.$('#codebox .sc-go')) && !!(await p.$('#bk_kept')));
  await p.click('#bk_kept'); await p.waitForTimeout(200);
  await p.click('#up_go'); await p.waitForFunction(() => /DONE · 2 OF 2/.test((document.getElementById('view') || {}).innerText || ''), null, { timeout: 90000 }).catch(() => { });
  t = await p.innerText('#view');
  want('8 UPLOAD: DONE · 2 OF 2', /DONE · 2 OF 2/.test(t), t.slice(0, 300));
  await flat('footage'); await p.screenshot({ path: path.join(OUT, 'j2_footage.png') });

  /* 3. back to the studio */
  await p.goto('http://localhost:8811/'); await p.waitForTimeout(1500);
  t = await p.innerText('#setup').catch(() => '');
  want('9 the studio: SET UP · 3 OF 5, clips ticked (2 clips online), Your page next', /SET UP · 3 OF 5/.test(t) && /2 clips online/.test(t) && !!(await p.$('#setup li.next[data-step="page"]')), t);

  /* 4. your page */
  await p.click('#setup li.next a.sugo'); await p.waitForTimeout(2000);
  want('10 DO IT on Your page opens the Your page tab', /hub\/\?tab=package/.test(p.url()), p.url());
  t = await p.innerText('body');
  want('11 Your page: NOT ONLINE YET up top with PUT IT ONLINE; all 7 credits from the résumé on it', /NOT ONLINE YET/.test(t) && /Credits\s*7 of 7/.test(t), [/NOT ONLINE YET/.test(t), /Harbor Line/.test(t), /Salt Flats/.test(t), (t.match(/.{0,80}(Harbor|Ninth|Quiet|CREDITS|Credits).{0,80}/g) || []).slice(0, 4)]);
  await p.click('#gopub'); await p.waitForTimeout(800);
  if (await p.$('#onname')) { await p.fill('#onname', 'sam-actor'); await p.waitForTimeout(800); }
  want('12 Publish is there, under your address', !!(await p.$('#onpub')) && /sam-actor/.test(await p.innerText('#online')), await p.innerText('#online'));
  await p.click('#onpub'); await p.waitForFunction(() => /LIVE/.test((document.getElementById('online') || {}).innerText || ''), null, { timeout: 90000 }).catch(() => { });
  await p.waitForTimeout(500); await p.evaluate(() => scrollTo(0, 0));
  t = await p.innerText('#pagetop').catch(() => '');
  want('13 published: LIVE at the top, OPEN MY PAGE', /LIVE/.test(t) && !!(await p.$('#openpage')), t.slice(0, 300));
  await flat('your page'); await p.screenshot({ path: path.join(OUT, 'j3_page.png') });
  const live = await p.$eval('#openpage', a => a.href);
  const q = await c.newPage(); const qerr = []; q.on('pageerror', e => qerr.push(e.message)); q.on('console', m => { if (/Content Security Policy/.test(m.text())) qerr.push(m.text()); });
  await q.goto(live); await q.waitForTimeout(1000); const lt = await q.innerText('body');
  want('14 the live page: name, headshot, the résumé\'s credits, nothing blocked', /SAM ACTOR/i.test(lt) && /Harbor Line/.test(lt) && (await q.$$eval('img', a => a.filter(i => i.naturalWidth > 50).length)) > 0 && !qerr.length, { qerr, t: lt.slice(0, 200) });
  await q.screenshot({ path: path.join(OUT, 'j4_live.png'), fullPage: true }); await q.close();

  /* 5. studio again: set up done, keep it online */
  await p.goto('http://localhost:8811/'); await p.waitForTimeout(1500);
  want('15 all five done: the checklist is gone', !(await p.$('#setup')));
  t = await p.innerText('#keepCard').catch(() => '');
  /* (YOUR PAGE IS LIVE under your name shows for an https address; the test host is http) */
  want('16 the page is marked live; KEEP MY STUDIO ONLINE offered', await p.evaluate(() => JSON.parse(localStorage.getItem('hub_online_v1')).live === true) && /KEEP MY STUDIO ONLINE/.test(t), t);
  await p.click('#keepOn'); await p.waitForFunction(() => /Kept online/.test((document.getElementById('keepCard') || {}).innerText || ''), null, { timeout: 90000 }).catch(() => { });
  want('17 kept online', /Kept online just now/.test(await p.innerText('#keepCard')), await p.innerText('#keepCard'));
  await flat('studio'); await p.screenshot({ path: path.join(OUT, 'j5_studio_done.png') });
  want('18 computer: no errors, no pop-ups, nothing sideways anywhere', !errs.length, errs);

  /* 6. another computer (phone-size, dark) */
  const c2 = await comp({ width: 390, height: 844 }, 'dark'), r = await c2.newPage(); const e2 = []; r.on('pageerror', e => e2.push(e.message));
  await r.goto('http://localhost:8811/'); await r.waitForTimeout(1200);
  await r.click('#topSignIn'); await r.waitForTimeout(800);
  await r.fill('#nm', 'sam-actor'); await r.fill('#code', code); await r.click('#go');
  await r.waitForSelector('#toStudio', { timeout: 90000 }).catch(() => { });
  want('19 second computer: Sign in, You\'re in', /You’re in/.test(await r.innerText('main')), await r.innerText('main'));
  await r.click('#toStudio'); await r.waitForTimeout(2500);
  const s2 = await r.innerText('body');
  want('20 the studio came over: name, headshot, the page marked live, kept online here too', /Sam Actor/i.test(s2) && !!(await r.$('.me img')) && await r.evaluate(() => JSON.parse(localStorage.getItem('hub_online_v1')).live === true) && /KEPT ONLINE/.test(s2), s2.slice(0, 300));
  await r.goto('http://localhost:8811/footage/'); await r.waitForTimeout(2000);
  want('21 Footage there knows the 2 clips online', /2 clips?|ONLINE/.test(await r.innerText('body')), (await r.innerText('body')).slice(0, 300));
  want('22 second computer: no errors, nothing sideways', !e2.length && await r.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), e2);
  await r.screenshot({ path: path.join(OUT, 'j6_second.png') });

  await b.close(); await mf.dispose(); console.log(ok ? 'ALL PASS' : 'SOME FAILED'); process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
