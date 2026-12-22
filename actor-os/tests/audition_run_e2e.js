/* ONE AUDITION, START TO SENT, ON A PHONE-SIZE SCREEN, BY CLICKING (Dec 21, before the five actors). A made-up casting
   email with the sides pasted under it: Actor OS reads the show, the role, the office, the due date and what they asked
   for in their own words, from the email part only; Eco Cast picks Actors Access. LEARN, then SHOOT: the camera says
   it's on and not recording, a take, KEEP; SEND: KEPT (never SURVIVOR), named, ready. Plain words on the way: no
   developer labels on screen. Fake camera. Server on :8811. */
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const FX = path.join(__dirname, '..', '..', 'shared', 'fixtures');
(async () => {
  let ok = true; const want = (n, x, y) => { console.log((x ? 'PASS ' : 'FAIL ') + n + (x || y === undefined ? '' : ' ' + JSON.stringify(y).slice(0, 400))); if (!x) ok = false; };
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', isMobile: true, hasTouch: true, permissions: ['camera', 'microphone'] });
  const p = await c.newPage(); const E = []; p.on('pageerror', e => E.push(e.message)); p.on('dialog', d => { E.push('dialog ' + d.message()); d.accept(); });
  await p.goto('http://localhost:8811/actor-os/'); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(1200);
  const body = () => p.innerText('body');
  want('no developer labels on the screen', !/UNDER THE HOOD|AMOAM|HUB BRIDGE|OPTIONAL \/ FUTURE/.test(await body()));
  const sides = fs.readFileSync(path.join(FX, 'low_tide_pasted.txt'), 'utf8');
  const email = 'Hi Sam,\nPlease self-tape for LOW TIDE (feature), role of ANNA VOSS.\nDue Friday 1/8/27 by 5pm PT.\nSlate with name, height and location. Two takes max, eyeline just off camera. Upload to Eco Cast.\nPlease label your file LASTNAME_FIRSTNAME_ROLE. MP4 only, under 100MB.\nThanks, Dana Pell Casting\n\n' + sides;
  await p.click('#fPaste'); await p.fill('#fPasteText', email); await p.click('#fRead'); await p.waitForTimeout(2000);
  let t = await body();
  want('the card: due date, role, LOW TIDE and the office (not a line from the sides)', /DUE FRI, JAN 8/.test(t) && /LOW TIDE · Dana Pell Casting/.test(t) && !/rusted trawler/.test(t.split('Your days')[0]), t.slice(0, 400));
  want('THEY ASKED FOR, in their words: slate, takes and eyeline, Eco Cast', /THEY ASKED FOR/.test(t) && /Slate with name, height and location\./.test(t) && /Two takes max, eyeline just off camera\./.test(t) && /Upload to Eco Cast\./.test(t));
  want('the role is the one they named', await p.evaluate(() => state.job.request.role) === 'ANNA VOSS');
  want('your days: the work planned before it\'s due (not a different deadline)', /days of work, planned before it's due/.test(t) && !/\d+ days to the deadline/.test(t));
  await p.click('text=LEARN IT'); await p.waitForTimeout(1200);
  want('LEARN: your first line, SAY IT OUT LOUD, I\'VE GOT IT: SHOOT', /YOU, ANNA/.test(await body()) && !!(await p.$('#sSay')) && !!(await p.$('#fGotIt')));
  await p.click('#fGotIt').catch(async () => { await p.click('button:has-text("SHOOT")'); }); await p.waitForTimeout(1500);
  await p.click('button:has-text("TURN ON CAMERA")'); await p.waitForTimeout(2500);
  want('camera on: the bar says it\'s on and NOT RECORDING', /CAMERA AND MIC ON · NOT RECORDING/.test(await body()));
  t = await body();
  want('SHOOT in plain words: no SURVIVOR, no "Submission Sequence"', !/SURVIVOR|Submission Sequence/i.test(t) && /TRIM THE KEPT TAKE/.test(t));
  await p.click('button:has-text("Solo, or with a reader")'); await p.waitForTimeout(1500);
  await p.click('#sRec'); await p.waitForTimeout(8000); await p.click('#sRec'); await p.waitForTimeout(2500);
  t = await body();
  want('a take: Take 1, ERASE / GO AGAIN / KEEP; no developer note', /Take 1/.test(t) && /GO AGAIN/.test(t) && !/stopwatch/.test(t));
  await p.locator('button:has-text("KEEP"):visible').first().click(); await p.waitForTimeout(1000);
  await p.click('button:has-text("× DONE")').catch(() => { }); await p.waitForTimeout(600);
  await p.click('button:has-text("SEND")'); await p.waitForTimeout(1800);
  t = await body();
  want('SEND: the take says KEPT; where it goes is Actors Access (from "Eco Cast")', /KEPT/.test(t) && !/SURVIVOR/.test(t) && await p.evaluate(() => state.destination) === 'ACTORS_ACCESS' && !!(await p.$('[data-dest="ACTORS_ACCESS"].picked')));
  want('THEIR FILE RULES, no name yet: ONE THING FIRST, says exactly what to add', /ONE THING FIRST/.test(t) && /needs your name\. Add it under The details, NAME AS CASTING SEES IT/.test(t) && /NAME AS CASTING SEES IT/.test(t), t.slice(t.indexOf('READY TO UPLOAD'), t.indexOf('READY TO UPLOAD') + 400));
  await p.evaluate(() => { const n = document.getElementById('actorName'); n.value = 'Sam Actor'; n.dispatchEvent(new Event('input')); renderSend(); }); await p.waitForTimeout(500);
  t = await body();
  want('with your name: MATCHES WHAT THEY ASKED: named their way, MP4, under 100 MB', /MATCHES WHAT THEY ASKED/.test(t) && /Named their way: Actor_Sam_AnnaVoss\.mp4/.test(t) && /MP4, as they asked/.test(t) && /Under their 100 MB/.test(t) && /Your file is right\. The rest is your performance\./.test(t), t.slice(t.indexOf('READY TO UPLOAD'), t.indexOf('READY TO UPLOAD') + 500));
  if (process.env.SHOTS) { await p.locator('#sendList .askbox').scrollIntoViewIfNeeded(); await p.screenshot({ path: process.env.SHOTS + '/matches.png' }); }
  want('the file itself carries their name', /Actor_Sam_AnnaVoss\.mp4/.test(await p.innerText('#sendList')) && /READY TO UPLOAD/.test(t) && !/cache/i.test(t));
  await p.evaluate(() => { const n = document.getElementById('actorName'); n.value = ''; localStorage.removeItem('actor_os_name'); localStorage.setItem('theactorpage_you_v1', JSON.stringify({ name: 'Riley Hart' })); renderSend(); }); await p.waitForTimeout(300);
  want('no name typed here: your name from your studio on this device', /Hart_Riley_AnnaVoss\.mp4/.test(await p.innerText('#sendList')), (await p.innerText('#sendList')).slice(0, 200));
  want('nothing sideways, no errors, no pop-ups', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1) && !E.length, E);
  /* other ways casting writes it */
  const V = [
    ['SELF TAPE REQUEST\nProject: HARBOR LIGHTS\nRole: MARA\nCasting: Ellis Park\nDue: 1/10/27 by 12pm PT\nPlease slate at the end.\n\n' + sides, { role: 'MARA', show: 'HARBOR LIGHTS', office: 'Ellis Park Casting', due: true }],
    ["Hi! We'd love a tape for the role of DET. KEYS in NIGHT FERRY (pilot). Please have it in by Monday 1/11/27 at noon ET. Frame chest up, landscape.\nCoastline Casting", { role: 'DET. KEYS', show: 'NIGHT FERRY', office: 'Coastline Casting', due: true }],
    ['Self-tape request for SALT FLATS, role: JO. Due 1/12/27 by 6pm PT. One file, slate first. Under 100MB.\n\n' + sides, { role: 'JO', show: 'SALT FLATS', due: true }]];
  for (const [mail, w] of V) {
    const q = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await q.goto('http://localhost:8811/actor-os/'); await q.evaluate(() => localStorage.clear()); await q.reload(); await q.waitForTimeout(800);
    await q.click('#fPaste'); await q.fill('#fPasteText', mail); await q.click('#fRead'); await q.waitForTimeout(1200);
    const r = await q.evaluate(() => { const x = state.job.request; return { role: x.role, show: x.show, office: x.office, due: !!(x.due && x.due.utc) }; });
    want('another email: ' + w.show + ': role, show, office, due read right', r.role === w.role && r.show === w.show && (!w.office || r.office === w.office) && r.due === w.due, r);
  }
  await b.close(); console.log(ok ? 'ALL PASS' : 'SOME FAILED'); process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
