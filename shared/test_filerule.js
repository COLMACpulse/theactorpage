/* THEIR FILE RULES, read from how casting actually writes them (made-up offices). node shared/test_filerule.js */
const F = require('./filerule.js');
let ok = true; const want = (n, x, y) => { console.log((x ? 'PASS ' : 'FAIL ') + n + (x ? '' : ' ' + JSON.stringify(y).slice(0, 300))); if (!x) ok = false; };
const me = { name: 'Sam Actor', role: 'Anna Voss', project: 'Low Tide', take: 1, date: '2027-01-08T12:00:00' };
const C = [
  ['Please label your file LASTNAME_FIRSTNAME_ROLE.', 'Actor_Sam_AnnaVoss.mp4'],
  ['Name your files as follows: FIRST NAME_LAST NAME_ROLE_TAKE #', 'Sam_Actor_AnnaVoss_Take1.mp4'],
  ['File name: Role - Actor Name - Take', 'AnnaVoss-SamActor-Take1.mp4'],
  ['Label clips "Firstname_Lastname_Character_Take1".', 'Sam_Actor_AnnaVoss_Take1.mp4'],
  ['Please save files as ROLE_LASTNAME_AGENCY. MP4 only.', null],
  ['Naming convention: PROJECT_ROLE_FIRST_LAST', 'LowTide_AnnaVoss_Sam_Actor.mp4'],
  ['Upload as a .mov file. Label it Lastname_Firstname.', 'Actor_Sam.mov'],
  ['Slate with name and height. Two takes max.', 'NONE'],
  ['Thanks so much, looking forward to it!', 'NONE'],
];
for (const [t, exp] of C) {
  const r = F.read(t);
  if (exp === 'NONE') { want('nothing about the file: no rule (' + t.slice(0, 30) + ')', r === null, r); continue; }
  const n = r && F.name(r, me);
  if (exp === null) { want('agency asked, none given: says what\'s missing; MP4 only read', r && r.ext === 'mp4' && n.missing.includes('your agency') && /^AnnaVoss_Actor/.test(n.name), [r, n]); continue; }
  want(t.slice(0, 60) + ' -> ' + exp, n && n.name === exp, [r && r.tokens, n && n.name]);
}
const r = F.read('Please label your file LASTNAME_FIRSTNAME_ROLE.');
want('take 2 of the same pattern says Take2', F.name(r, Object.assign({}, me, { take: 2 })).name === 'Actor_Sam_AnnaVoss_Take2.mp4', F.name(r, Object.assign({}, me, { take: 2 })));
want('the slate gets its own name in their pattern', F.name(r, Object.assign({}, me, { slate: true })).name === 'Actor_Sam_AnnaVoss_Slate.mp4', F.name(r, Object.assign({}, me, { slate: true })));
want('no name on file: says so', F.name(r, { role: 'Anna Voss' }).missing.join() === 'your name');
want('it keeps their words', /LASTNAME_FIRSTNAME_ROLE/.test(r.quote));
console.log(ok ? 'ALL PASS' : 'SOME FAILED'); process.exit(ok ? 0 : 1);
