/* A REAL-SHAPED ECO CAST PAGE, PASTED WHOLE (Dec 21: Col's real one read wrong: no show, no office, no due date, its
   capital-letter lines taken for sides). Made-up names throughout, the real layout: the invite table, Eco Cast
   details run together ("Eco Cast TitleSALT ROAD"), IMPORTANT NOTES, SELF-TAPE INSTRUCTIONS with a label for each clip,
   then the breakdown with its own (different) deadline. Phone-size. Server on :8811. */
const { chromium } = require('playwright');
const PAGE = `Hey Sam,

Please find appointment info for SALT ROAD and the role of RED HAT. Sides attached. Please upload directly by Friday, Jan 15th at 5pm....


Invited Actors
Actor\tRole Name\tAA Member\tDeadline\tForwarded\tAssigned to\tInvitation Status\tSubmission Notes\t
SAM ACTOR
RED HAT
yes
Jordan Reyes
Accept  |  Decline
Enter Notes

Eco Cast Invitation Detailscollapse collapse Eco Cast Title
SALT ROAD
Breakdown TitleSALT ROAD (Four Additional Roles)
Casting DirectorNorthgate Lane Casting
Audition InstructionsHello!

Below please find self-tape instructions for the independent feature SALT ROAD.

**IMPORTANT NOTES**

- All roles MUST BE LOS ANGELES LOCAL HIRES, no exceptions.
- The salary is SAG-AFTRA Basic Film Agreement Scale
- Please let us know your visa / work paper status if you are NOT a US Citizen prior to taping.

SELF-TAPE INSTRUCTIONS

DUE: Friday, January 15th at 5pm PT
SLATE: Please slate your name, height, and confirm you are based in Los Angeles.
MATERIALS: Watermarked sides & script are attached for your review.
NOTES: You do NOT need to be memorized for this audition. If you are using an iPhone to record, be sure to film horizontally and in a well-lit space. Please submit each clip separately and label them as follows, “SCENE 1,” “SCENE 2,” “SLATE”
Audition DeadlineFriday January 15, 2027 @ 5:00 PM (PST)Instructional Media

SALT ROAD (Four Additional Roles)
Feature Film
Casting Directors: Lee Park, CSA, Ana Ruiz, CSA
Shoot Dates: March 1, 2027 for four weeks

DEADLINE: FEBRUARY 20, 2027

[RED HAT] Male, 40s-50s, open ethnicity. A gambler...SUPPORTING.
[NURSE] Female, 30s, open ethnicity. Kind and tired...SUPPORTING.
`;
(async () => {
  let ok = true; const want = (n, x, y) => { console.log((x ? 'PASS ' : 'FAIL ') + n + (x || y === undefined ? '' : ' ' + JSON.stringify(y).slice(0, 400))); if (!x) ok = false; };
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' });
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' })).newPage(); const E = []; p.on('pageerror', e => E.push(e.message));
  await p.goto('http://localhost:8811/actor-os/'); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(900);
  await p.click('#fPaste'); await p.fill('#fPasteText', PAGE); await p.click('#fRead'); await p.waitForTimeout(1500);
  const r = await p.evaluate(() => { const q = state.job.request; return { role: q.role, show: q.show, office: q.office, due: q.due && q.due.utc, sides: !!(SIDES && SIDES.script && SIDES.script.length), dirs: q.directions, mode: state.job.delivery && state.job.delivery.mode, rule: state.job.fileRule, dest: state.destination }; });
  want('the role, the show and the office (not the casting directors\' names)', r.role === 'RED HAT' && r.show === 'SALT ROAD' && r.office === 'Northgate Lane Casting', r);
  want('the tape is due Jan 15 at 5pm PT (not the breakdown\'s Feb 20)', r.due === '2027-01-16T01:00:00.000Z', r.due);
  want('the page isn\'t taken for sides (its capital-letter lines are names and headings)', !r.sides);
  want('THEY ASKED FOR: the slate, not memorized, horizontally; not the salary, the visa note or the due line', r.dirs.some(x => /slate your name, height/.test(x)) && r.dirs.some(x => /NOT need to be memorized/.test(x)) && !r.dirs.some(x => /salary|visa|upload directly by/i.test(x)), r.dirs);
  want('separate clips, each labeled their way: SCENE 1, SCENE 2, SLATE', r.mode === 'SEPARATE' && r.rule && r.rule.labels && r.rule.labels.join('|') === 'SCENE 1|SCENE 2|SLATE', [r.mode, r.rule]);
  const names = await p.evaluate(() => [{ n: 1, scene: 'Scene 1', type: 'video/mp4' }, { n: 2, scene: 'Scene 2', type: 'video/mp4' }, { n: 3, isSlate: true, scene: 'Slate', type: 'video/mp4' }].map(t => takeFilename(t)));
  want('the files: SCENE 1.mp4, SCENE 2.mp4, SLATE.mp4', names.join('|') === 'SCENE 1.mp4|SCENE 2.mp4|SLATE.mp4', names);
  const card = (await p.innerText('body')).split('Your days')[0];
  want('the card says it plainly: due, RED HAT, SALT ROAD · Northgate Lane Casting', /DUE FRI, JAN 15/.test(card) && /RED HAT/.test(card) && /SALT ROAD · Northgate Lane Casting/.test(card) && !/DUE WAS DUE/.test(card), card.slice(-400));
  want('Eco Cast: Actors Access', r.dest === 'ACTORS_ACCESS');
  want('no errors, nothing sideways', !E.length && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), E);
  await b.close(); console.log(ok ? 'ALL PASS' : 'SOME FAILED'); process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
