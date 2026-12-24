/* THEACTORPAGE HOST: actors' pages, live at <name>.theactorpage.com. A Cloudflare Worker with one R2 bucket.
   Only the finished page goes up, and only when the actor taps PUBLISH in the Project Hub. Their work stays on their phone.

   Who can change a page: whoever holds its key. Claiming a name hands back a key (kept on the phone that published)
   and a backup code (for a new phone). Only hashes of both are stored here. No email, no password.

   Pages are showcases, not apps: served pages run no scripts but one (the clip player, allowed by its fingerprint), send no forms, call nowhere (a strict CSP), and only
   page, image, video, PDF and text files are taken. That keeps a page from being turned into a phishing page.

   R2 layout:
     sites/<name>/meta.json          {name, key, backup (hashes), live (version), bytes, files, created, updated}
     sites/<name>/v/<ver>/<path>     the files of one publish; the live one is meta.live
   API (api.<zone>, or /api on any host):
     GET    /api/names/<name>                      is it free? {free, why}
     POST   /api/claim        {name}               -> {name, key, backup, url}
     POST   /api/sites/<name>/begin                -> {ver}                     (key)
     PUT    /api/sites/<name>/files/<path>?v=ver   the bytes                    (key)
     POST   /api/sites/<name>/commit {ver, files}  goes live, old files go     (key)
     DELETE /api/sites/<name>                      takes it down (name kept)    (key)
     POST   /api/recover      {name, backup}       -> {key} a key for this computer; the others keep working (Oct 31)
   Pages: <name>.<zone>/<path>, or /s/<name>/<path> on any host (for testing), or the actor's own domain (Pro).
   Plans (Dec 23): GET /api/plan/<name> (key), POST /api/pay/ls (Lemon Squeezy, signed). See FREE AND PRO below.
   The site itself: <zone>/<path>, from SITE_ORIGIN (GitHub Pages); www.<zone> goes there.

   FOOTAGE ONLINE (Oct 28): an actor's own clips, the originals, private. Same key as the page. Only they can list them or
   get a link to play one; a link lasts 6 hours. LIB_MB each (5 GB to start). Big files go up in 25 MB parts, one after
   another, so a dropped connection picks up at the part it was on.
     lib/<name>/index.json     {items: {id: {name, size, type, secs, at, done, up, parts:[etag]}}, bytes}
     lib/<name>/f/<id>         the file
     lib/_sign                 the secret that signs play links
     GET    /api/lib/<name>                         {items, bytes, cap, part}            (key)
     POST   /api/lib/<name>/start {name,size,type,secs,fp} -> {id, part, have}       (key)  same fp = pick up where it stopped
     PUT    /api/lib/<name>/part/<id>?p=<n>        one part (n from 1)                  (key)
     POST   /api/lib/<name>/finish/<id>            all parts in: it's in the library   (key)
     DELETE /api/lib/<name>/<id>                   gone                                 (key)
     GET    /api/lib/<name>/<id>/link[?days=1..7]  -> {url} a play link: 6 hours, or up to 7 days to SEND A LINK (key)
     POST   /api/lib/<name>/<id>/unshare           every link to it so far stops working (key)
     POST   /api/sites/<name>/copy {ver,path,from} a clip from your library onto your page, copied here, not re-sent (key)
     GET    /v/<name>/<id>?e=<expires>&s=<sig>     the file, with byte ranges */

const TYPES = { html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', pdf: 'application/pdf', txt: 'text/plain; charset=utf-8' };
const RESERVED = new Set(('www api app admin root mail email smtp ftp ns ns1 ns2 dns cdn static assets img images media files hub home help support status ' +
  'docs blog shop store pay billing account accounts login signin signup auth demo test dev staging beta theactorpage colmac colmacpulse brendan ' +
  'casting agent manager rep reps security abuse privacy terms legal about contact').split(' '));
const MB = 1048576;
const enc = new TextEncoder();
const j = (o, s, h) => new Response(JSON.stringify(o), { status: s || 200, headers: Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, h || {}) });
const no = (why, s, h) => j({ ok: false, why }, s || 400, h);
const b64u = u8 => { let s = ''; for (const c of u8) s += String.fromCharCode(c); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const secret = n => b64u(crypto.getRandomValues(new Uint8Array(n || 32)));
async function hash(s) { return b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(String(s))))); }
function same(a, b) { if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }

export const nameWhy = function (n) {
  n = String(n || '');
  if (n.length < 3) return 'At least 3 letters.';
  if (n.length > 40) return '40 letters at most.';
  if (!/^[a-z0-9-]+$/.test(n)) return 'Letters, numbers and dashes only.';
  if (/^-|-$/.test(n) || n.includes('--')) return 'A dash can\'t start or end it, or come twice.';
  if (RESERVED.has(n)) return 'That one is taken.';
  return '';
};
/* a file path in a page: plain names in folders, one of the allowed types */
export const pathWhy = function (p) {
  p = String(p || '');
  if (!p || p.length > 200) return 'bad path';
  if (p.startsWith('/') || p.includes('\\') || p.split('/').some(x => !x || x === '.' || x === '..')) return 'bad path';
  if (!/^[\w./-]+$/.test(p)) return 'bad path';
  const ext = (p.match(/\.([a-z0-9]+)$/i) || [])[1];
  if (!ext || !TYPES[ext.toLowerCase()]) return 'not a page, image, video, PDF or text file';
  return '';
};
const typeOf = p => TYPES[(p.match(/\.([a-z0-9]+)$/i) || [])[1].toLowerCase()];
const lim = env => ({ file: (+env.MAX_FILE_MB || 95) * MB, site: (+env.MAX_SITE_MB || 100) * MB, lib: (+env.LIB_MB || 5120) * MB, part: (+env.PART_MB || 25) * MB });
const VID = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav' };
const LIBX = (env, n) => 'lib/' + n + '/index.json';
async function libIdx(env, n) { const o = await env.SITES.get(LIBX(env, n)); return o ? o.json() : { items: {}, bytes: 0 }; }
const libPut = (env, n, x) => env.SITES.put(LIBX(env, n), JSON.stringify(x), { httpMetadata: { contentType: 'application/json' } });
async function signKey(env) { let o = await env.SITES.get('lib/_sign'); let k = o ? await o.text() : ''; if (!k) { k = secret(32); await env.SITES.put('lib/_sign', k); }
  return crypto.subtle.importKey('raw', enc.encode(k), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); }
async function sign(env, msg) { return b64u(new Uint8Array(await crypto.subtle.sign('HMAC', await signKey(env), enc.encode(msg)))); }
const libItem = (id, it) => ({ id, name: it.name, size: it.size, type: it.type, secs: it.secs || 0, at: it.at, done: !!it.done, have: it.done ? undefined : (it.parts || []).length });

/* FREE AND PRO (Dec 23). Off until PRO_ON = "1": then everyone keeps today's amounts and every feature.
   On: FREE is 1 GB for your page and your clips, one computer or phone at a time, and a "Made with THEACTORPAGE" line on
   your page. PRO ($8 a month or $72 a year, paid through Lemon Squeezy) is 50 GB, sign in on every computer and phone with
   your studio kept online, send links, your own domain, and no line. Nothing is ever deleted when Pro ends: new uploads
   wait for room, and the page stays up.
     meta.plan   {sub, status, ends, renews, portal, variant, at}   from Lemon Squeezy (POST /api/pay/ls, signed)
     COMP        "name" or "name:2027-12-31", comma between: Pro for free (Col's own page, his test actors' free year) */
const PRO_LIVE = new Set(['active', 'on_trial', 'past_due']);
export function tierOf(env, mm, now) {
  if (String(env.PRO_ON || '') !== '1') return { on: false, pro: true, tier: 'open', until: '' };
  now = now || Date.now(); const n = mm && mm.name;
  for (const c of String(env.COMP || '').split(',').map(x => x.trim()).filter(Boolean)) {
    const [cn, until] = c.split(':'); if (cn === n && (!until || Date.parse(until + 'T23:59:59Z') >= now)) return { on: true, pro: true, tier: 'pro', until: until || '', comp: true };
  }
  const P = (mm && mm.plan) || null;
  if (P && (PRO_LIVE.has(P.status) || (P.status === 'cancelled' && P.ends && Date.parse(P.ends) > now))) return { on: true, pro: true, tier: 'pro', until: P.status === 'cancelled' ? P.ends : '', renews: P.renews || '' };
  return { on: true, pro: false, tier: 'free', until: '' };
}
const capOf = (env, t) => !t.on ? null : (t.pro ? (+env.PRO_MB || 51200) : (+env.FREE_MB || 1024)) * MB;
/* everything a name keeps here: page, clips, studio */
async function usedBy(env, n, mm) {
  const X = await libIdx(env, n), SO = await env.SITES.get('studio/' + n + '/index.json'), S = SO ? await SO.json() : {};
  const pending = Object.values(X.items || {}).filter(it => !it.done).reduce((t, it) => t + it.size, 0);
  return { page: (mm && mm.bytes) || 0, lib: (X.bytes || 0) + pending, studio: (S.bytes || 0) + (S.msize || 0) };
}
const gb = b => Math.round(b / MB / 1024 * 10) / 10;
const proOnly = (what, H) => j({ ok: false, pro: true, why: what + ' is in Pro.' }, 402, H);
async function hmacHex(secretText, body) {
  const k = await crypto.subtle.importKey('raw', enc.encode(secretText), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, body))].map(x => x.toString(16).padStart(2, '0')).join('');
}

async function meta(env, name) { const o = await env.SITES.get('sites/' + name + '/meta.json'); return o ? o.json() : null; }
const putMeta = (env, m) => env.SITES.put('sites/' + m.name + '/meta.json', JSON.stringify(m), { httpMetadata: { contentType: 'application/json' } });
async function wipe(env, prefix, keep) {
  let cursor; do { const L = await env.SITES.list({ prefix, cursor }); const keys = L.objects.map(o => o.key).filter(k => !keep || !k.startsWith(keep));
    if (keys.length) await env.SITES.delete(keys); cursor = L.truncated ? L.cursor : null; } while (cursor);
}
async function authed(req, env, name) {
  const m = await meta(env, name); if (!m) return { err: no('No page by that name.', 404) };
  const k = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const kh = k ? await hash(k) : ''; if (!k || !(same(kh, m.key) || (m.keys || []).some(x => same(kh, x)))) return { err: no('That key doesn\'t open this page.', 403) };
  return { m };
}

function cors(req, env) {
  const o = req.headers.get('origin') || '', ok = String(env.ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!o || !(ok.includes(o) || ok.includes('*'))) return {};
  return { 'access-control-allow-origin': o, 'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS', 'access-control-allow-headers': 'authorization, content-type', 'access-control-max-age': '86400', vary: 'origin' };
}

async function api(req, env, url, H) {
  const p = url.pathname.replace(/^\/api/, ''), M = req.method;
  let m;
  if (M === 'GET' && (m = p.match(/^\/names\/([^/]+)$/))) {
    const n = decodeURIComponent(m[1]).toLowerCase(), why = nameWhy(n); if (why) return j({ free: false, why }, 200, H);
    return j({ free: !(await meta(env, n)), why: (await meta(env, n)) ? 'That one is taken.' : '' }, 200, H);
  }
  if (M === 'POST' && p === '/claim') {
    const b = await req.json().catch(() => ({})), n = String(b.name || '').toLowerCase(), why = nameWhy(n);
    if (why) return no(why, 400, H);
    if (await meta(env, n)) return no('That one is taken.', 409, H);
    const key = secret(32), backup = secret(15), now = new Date().toISOString();
    await putMeta(env, { name: n, key: await hash(key), backup: await hash(backup), live: '', bytes: 0, files: {}, created: now, updated: now });
    return j({ ok: true, name: n, key, backup, url: siteUrl(env, n, url) }, 200, H);
  }
  if (M === 'POST' && p === '/recover') {
    const b = await req.json().catch(() => ({})), n = String(b.name || '').toLowerCase(), mm = await meta(env, n);
    if (!mm || !same(await hash(String(b.backup || '').trim()), mm.backup)) return no('That backup code doesn\'t match this page.', 403, H);
    /* SIGN IN on another computer (Oct 31): a key for this one too; the others keep working (up to 10, oldest drops) */
    const key = secret(32), kh = await hash(key), t = tierOf(env, mm);
    /* FREE: one computer or phone at a time, so signing in here signs the other one out. PRO: up to 10 at once */
    if (t.pro) mm.keys = [].concat(mm.keys || [], mm.key ? [mm.key] : []).filter((x, i, A) => x && A.indexOf(x) === i).slice(-9); else mm.keys = [];
    mm.key = kh;
    mm.updated = new Date().toISOString(); await putMeta(env, mm);
    return j({ ok: true, name: n, key, url: siteUrl(env, n, url), one: !t.pro }, 200, H);
  }
  /* LEMON SQUEEZY tells us about a Pro plan: signed with LS_SECRET (X-Signature, hex HMAC-SHA256 of the body).
     The checkout carries the page's name (checkout[custom][page]). */
  if (M === 'POST' && p === '/pay/ls') {
    const body = await req.arrayBuffer(), sig = (req.headers.get('x-signature') || '').toLowerCase();
    if (!env.LS_SECRET || !sig || !same(await hmacHex(env.LS_SECRET, body), sig)) return no('bad signature', 401);
    let e; try { e = JSON.parse(new TextDecoder().decode(body)); } catch (x) { return no('bad body', 400); }
    const ev = String((e.meta || {}).event_name || ''), d = e.data || {}, A = d.attributes || {};
    if (!/^subscription_/.test(ev) || d.type !== 'subscriptions') return j({ ok: true, skip: ev });
    let n = String(((e.meta || {}).custom_data || {}).page || '').toLowerCase();
    if (!n) { const o = await env.SITES.get('pay/sub/' + d.id); n = o ? await o.text() : ''; }
    const mm = n && !nameWhy(n) ? await meta(env, n) : null; if (!mm) return j({ ok: true, skip: 'no page' });
    const was = mm.plan || {}; if (was.at && A.updated_at && Date.parse(A.updated_at) < Date.parse(was.at)) return j({ ok: true, skip: 'older' });
    mm.plan = { sub: String(d.id), status: String(A.status || ''), ends: A.ends_at || '', renews: A.renews_at || '', portal: ((A.urls || {}).customer_portal) || '', variant: String(A.variant_id || ''), at: A.updated_at || new Date().toISOString() };
    await putMeta(env, mm); await env.SITES.put('pay/sub/' + d.id, n);
    return j({ ok: true, name: n, tier: tierOf(env, mm).tier });
  }
  /* WHAT PLAN, HOW MUCH ROOM: for the studio's panel */
  if (M === 'GET' && (m = p.match(/^\/plan\/([a-z0-9-]+)$/))) {
    const n = m[1], a = await authed(req, env, n); if (a.err) { Object.entries(H).forEach(([k, v]) => a.err.headers.set(k, v)); return a.err; }
    const t = tierOf(env, a.m), u = await usedBy(env, n, a.m), cap = capOf(env, t), used = u.page + u.lib + u.studio;
    const buy = k => env[k] ? env[k] + (env[k].includes('?') ? '&' : '?') + 'checkout[custom][page]=' + encodeURIComponent(n) : '';
    return j({ ok: true, on: t.on, tier: t.tier, pro: t.pro, comp: !!t.comp, until: t.until, renews: t.renews || '', used, cap, room: cap == null ? null : Math.max(0, cap - used), parts: u,
      month: t.pro ? '' : buy('LS_MONTH'), year: t.pro ? '' : buy('LS_YEAR'), portal: (a.m.plan || {}).portal || '', domain: (a.m.domain || {}).host || '' }, 200, H);
  }
  /* YOUR STUDIO, KEPT ONLINE (Oct 31: SIGN IN brings everything back). Everything your tools keep on this computer, so
     another computer can sign in and have it. A small list of it all (the manifest) plus each photo, take or file once,
     named by its fingerprint (SHA-256), so only what's new goes up. Private: only your key reads it. Counts toward the
     same free amount as your clips.
       studio/<name>/index.json   {have: {sha: size}, bytes, at, msize}     studio/<name>/manifest.json     studio/<name>/m/<sha>
       GET  /api/studio/<name>                         {have:[sha], bytes, at, cap, part}           (key)
       GET  /api/studio/<name>/manifest                the list                                      (key)
       PUT  /api/studio/<name>/manifest                the list (up to 20 MB)                        (key)
       PUT  /api/studio/<name>/m/<sha>                 one file up to PART_MB                         (key)
       POST /api/studio/<name>/m/<sha>/start {size}  then PUT .../part?p=n, POST .../finish       (key)  bigger files
       GET  /api/studio/<name>/m/<sha>                 the file                                      (key)
       POST /api/studio/<name>/prune {keep:[sha]}      files the list no longer names go             (key) */
  if ((m = p.match(/^\/studio\/([a-z0-9-]+)(\/.*)?$/))) {
    const n = m[1], rest = m[2] || '', a = await authed(req, env, n); if (a.err) { Object.entries(H).forEach(([k, v]) => a.err.headers.set(k, v)); return a.err; }
    const T = tierOf(env, a.m); if (!T.pro) return proOnly('Keeping your studio online, to sign in on every computer and phone,', H);
    const L = Object.assign(lim(env), T.on ? { lib: capOf(env, T) - (a.m.bytes || 0) } : {}), SX = 'studio/' + n + '/index.json', S = await (async () => { const o = await env.SITES.get(SX); return o ? o.json() : { have: {}, bytes: 0, up: {} }; })();
    const save = () => env.SITES.put(SX, JSON.stringify(S), { httpMetadata: { contentType: 'application/json' } }), mk = sha => 'studio/' + n + '/m/' + sha;
    const room = async more => { const X = await libIdx(env, n); return (X.bytes || 0) + (S.bytes || 0) + (S.msize || 0) + more <= L.lib; };
    const over = () => no('Your studio would go over your ' + gb(L.lib + (T.on ? (a.m.bytes || 0) : 0)) + ' GB. Remove some clips from Footage first.', 413, H);
    if (M === 'GET' && rest === '') return j({ ok: true, have: Object.keys(S.have || {}), bytes: S.bytes || 0, at: S.at || '', cap: L.lib, part: L.part }, 200, H);
    if (rest === '/manifest') {
      if (M === 'GET') { const o = await env.SITES.get('studio/' + n + '/manifest.json'); if (!o) return no('Nothing kept online yet.', 404, H); return new Response(o.body, { headers: Object.assign({ 'content-type': 'application/json', 'cache-control': 'no-store' }, H) }); }
      if (M === 'PUT') {
        const body = await req.arrayBuffer(); if (body.byteLength > 20 * MB) return no('That list is too big.', 413, H); if (!body.byteLength) return no('That list is empty.', 400, H);
        if (!(await room(body.byteLength - (S.msize || 0)))) return over();
        await env.SITES.put('studio/' + n + '/manifest.json', body, { httpMetadata: { contentType: 'application/json' } });
        S.msize = body.byteLength; S.at = new Date().toISOString(); await save(); return j({ ok: true, at: S.at }, 200, H);
      }
    }
    let q;
    if ((q = rest.match(/^\/m\/([0-9a-f]{64})(\/start|\/part|\/finish)?$/))) {
      const sha = q[1], step = q[2] || '';
      if (M === 'GET' && !step) { const o = await env.SITES.get(mk(sha)); if (!o) return no('Not here.', 404, H); return new Response(o.body, { headers: Object.assign({ 'content-type': 'application/octet-stream', 'content-length': String(o.size), 'cache-control': 'no-store' }, H) }); }
      if (M === 'PUT' && !step) {
        if (S.have[sha]) return j({ ok: true, have: true }, 200, H);
        const len = +req.headers.get('content-length') || 0, body = len ? req.body : await req.arrayBuffer(), size = len || body.byteLength;
        if (size > L.part) return no('Too big for one go. Send it in parts.', 413, H); if (!(await room(size))) return over();
        await env.SITES.put(mk(sha), body, { httpMetadata: { contentType: 'application/octet-stream' } });
        S.have[sha] = size; S.bytes = (S.bytes || 0) + size; await save(); return j({ ok: true, have: true }, 200, H);
      }
      if (M === 'POST' && step === '/start') {
        if (S.have[sha]) return j({ ok: true, have: true }, 200, H);
        const b = await req.json().catch(() => ({})), size = Math.floor(+b.size || 0); if (!(size > 0)) return no('That file is empty.', 400, H);
        S.up = S.up || {}; const was = S.up[sha]; if (was && was.size === size) return j({ ok: true, part: L.part, have: was.parts.length }, 200, H);
        if (!(await room(size))) return over();
        const up = await env.SITES.createMultipartUpload(mk(sha)); S.up[sha] = { size, id: up.uploadId, parts: [] }; await save(); return j({ ok: true, part: L.part, have: 0 }, 200, H);
      }
      const u = (S.up || {})[sha];
      if (M === 'PUT' && step === '/part') {
        if (!u) return no('Start it first.', 404, H); const pn = +url.searchParams.get('p'), want = Math.ceil(u.size / L.part); if (!(pn >= 1 && pn <= want)) return no('bad part', 400, H);
        if (u.parts.length >= pn) return j({ ok: true, have: u.parts.length }, 200, H); if (u.parts.length !== pn - 1) return no('Parts go in order. Send part ' + (u.parts.length + 1) + '.', 409, H);
        const len = +req.headers.get('content-length') || 0, should = pn < want ? L.part : u.size - L.part * (want - 1); let body = req.body;
        if (len && len !== should) return no('That part is the wrong size.', 400, H); if (!len) { body = await req.arrayBuffer(); if (body.byteLength !== should) return no('That part is the wrong size.', 400, H); }
        const part = await env.SITES.resumeMultipartUpload(mk(sha), u.id).uploadPart(pn, body); u.parts.push(part.etag); await save(); return j({ ok: true, have: u.parts.length }, 200, H);
      }
      if (M === 'POST' && step === '/finish') {
        if (S.have[sha]) return j({ ok: true, have: true }, 200, H); if (!u) return no('Start it first.', 404, H);
        if (u.parts.length !== Math.ceil(u.size / L.part)) return no('Not every part is in yet.', 409, H);
        await env.SITES.resumeMultipartUpload(mk(sha), u.id).complete(u.parts.map((etag, i) => ({ partNumber: i + 1, etag })));
        S.have[sha] = u.size; S.bytes = (S.bytes || 0) + u.size; delete S.up[sha]; await save(); return j({ ok: true, have: true }, 200, H);
      }
    }
    if (M === 'POST' && rest === '/prune') {
      const b = await req.json().catch(() => ({})), keep = new Set((b.keep || []).filter(x => /^[0-9a-f]{64}$/.test(x))), gone = Object.keys(S.have).filter(sha => !keep.has(sha));
      for (let i = 0; i < gone.length; i += 500) await env.SITES.delete(gone.slice(i, i + 500).map(mk));
      gone.forEach(sha => { S.bytes = Math.max(0, (S.bytes || 0) - S.have[sha]); delete S.have[sha]; });
      for (const [sha, x] of Object.entries(S.up || {})) if (!keep.has(sha)) { try { await env.SITES.resumeMultipartUpload(mk(sha), x.id).abort(); } catch (e) { } delete S.up[sha]; }
      await save(); return j({ ok: true, gone: gone.length, bytes: S.bytes }, 200, H);
    }
    return no('Not here.', 404, H);
  }
  if ((m = p.match(/^\/lib\/([a-z0-9-]+)(\/.*)?$/))) {
    const n = m[1], rest = m[2] || '', a = await authed(req, env, n); if (a.err) { Object.entries(H).forEach(([k, v]) => a.err.headers.set(k, v)); return a.err; }
    const T = tierOf(env, a.m), L = Object.assign(lim(env), T.on ? { lib: capOf(env, T) - (a.m.bytes || 0) } : {}), X = await libIdx(env, n), fk = id => 'lib/' + n + '/f/' + id;
    if (M === 'GET' && rest === '') return j({ ok: true, items: Object.entries(X.items).map(([id, it]) => libItem(id, it)), bytes: X.bytes || 0, cap: L.lib, part: L.part }, 200, H);
    if (M === 'POST' && rest === '/start') {
      const b = await req.json().catch(() => ({})), name = String(b.name || '').replace(/[\u0000-\u001f]/g, '').slice(0, 200), size = Math.floor(+b.size || 0), fp = String(b.fp || '').slice(0, 300);
      const ext = ((name.match(/\.([a-z0-9]+)$/i) || [])[1] || '').toLowerCase();
      if (!name || !VID[ext]) return no('Only video and audio files: MP4, MOV, M4V, WebM, MP3, M4A, WAV.', 400, H);
      if (!(size > 0)) return no('That file is empty.', 400, H);
      const was = fp && Object.entries(X.items).find(([, it]) => !it.done && it.fp === fp && it.size === size);
      if (was) return j({ ok: true, id: was[0], part: L.part, have: (was[1].parts || []).length }, 200, H);
      const pending = Object.values(X.items).filter(it => !it.done).reduce((t, it) => t + it.size, 0);
      const SO = await env.SITES.get('studio/' + n + '/index.json'), SB = SO ? await SO.json() : {}; if ((X.bytes || 0) + (SB.bytes || 0) + (SB.msize || 0) + pending + size > L.lib) return j({ ok: false, full: true, pro: T.on && !T.pro, why: T.on && !T.pro ? 'Your free 1 GB is full. Remove a clip, or go Pro for 50 GB.' : 'That would go over your ' + gb(L.lib + (T.on ? (a.m.bytes || 0) : 0)) + ' GB. Remove something first.' }, 413, H);
      const id = Date.now().toString(36) + secret(6), up = await env.SITES.createMultipartUpload(fk(id), { httpMetadata: { contentType: VID[ext] } });
      X.items[id] = { name, size, type: VID[ext], secs: Math.round((+b.secs || 0) * 10) / 10, fp, at: new Date().toISOString(), done: false, up: up.uploadId, parts: [] };
      await libPut(env, n, X); return j({ ok: true, id, part: L.part, have: 0 }, 200, H);
    }
    let q;
    if (M === 'PUT' && (q = rest.match(/^\/part\/([\w-]+)$/))) {
      const it = X.items[q[1]], pn = +url.searchParams.get('p'); if (!it || it.done) return no('No upload by that id.', 404, H);
      const want = Math.ceil(it.size / L.part); if (!(pn >= 1 && pn <= want)) return no('bad part', 400, H);
      const len = +req.headers.get('content-length') || 0, should = pn < want ? L.part : it.size - L.part * (want - 1);
      if (len && len !== should) return no('That part is the wrong size.', 400, H);
      if ((it.parts || []).length >= pn) return j({ ok: true, have: it.parts.length }, 200, H);
      if ((it.parts || []).length !== pn - 1) return no('Parts go in order. Send part ' + ((it.parts || []).length + 1) + '.', 409, H);
      /* a known size streams straight in (browsers send it); otherwise read it and check */
      let body = req.body; if (!len) { body = await req.arrayBuffer(); if (body.byteLength !== should) return no('That part is the wrong size.', 400, H); }
      const up = env.SITES.resumeMultipartUpload(fk(q[1]), it.up), part = await up.uploadPart(pn, body);
      it.parts.push(part.etag); await libPut(env, n, X); return j({ ok: true, have: it.parts.length }, 200, H);
    }
    if (M === 'POST' && (q = rest.match(/^\/finish\/([\w-]+)$/))) {
      const it = X.items[q[1]]; if (!it) return no('No upload by that id.', 404, H); if (it.done) return j({ ok: true, item: libItem(q[1], it) }, 200, H);
      if (it.parts.length !== Math.ceil(it.size / L.part)) return no('Not every part is in yet.', 409, H);
      const up = env.SITES.resumeMultipartUpload(fk(q[1]), it.up); await up.complete(it.parts.map((etag, i) => ({ partNumber: i + 1, etag })));
      it.done = true; delete it.up; delete it.parts; X.bytes = (X.bytes || 0) + it.size; await libPut(env, n, X);
      return j({ ok: true, item: libItem(q[1], it), bytes: X.bytes }, 200, H);
    }
    if (M === 'GET' && (q = rest.match(/^\/([\w-]+)\/link$/))) {
      const it = X.items[q[1]]; if (!it || !it.done) return no('No clip by that id.', 404, H);
      const days = Math.max(0, Math.min(7, +url.searchParams.get('days') || 0)); if (days && !T.pro) return proOnly('A link to send', H);
      const e = Math.floor(Date.now() / 1000) + (days ? days * 86400 : 6 * 3600), sig = await sign(env, n + '/' + q[1] + '/' + e + '/' + (it.gen || 0));
      return j({ ok: true, url: url.origin + '/v/' + n + '/' + q[1] + '?e=' + e + '&s=' + sig, until: e }, 200, H);
    }
    if (M === 'POST' && (q = rest.match(/^\/([\w-]+)\/unshare$/))) {
      const it = X.items[q[1]]; if (!it) return no('No clip by that id.', 404, H); it.gen = (it.gen || 0) + 1; await libPut(env, n, X); return j({ ok: true }, 200, H);
    }
    if (M === 'DELETE' && (q = rest.match(/^\/([\w-]+)$/))) {
      const it = X.items[q[1]]; if (!it) return j({ ok: true, gone: true }, 200, H);
      if (!it.done && it.up) { try { await env.SITES.resumeMultipartUpload(fk(q[1]), it.up).abort(); } catch (e) { } } else await env.SITES.delete(fk(q[1]));
      if (it.done) X.bytes = Math.max(0, (X.bytes || 0) - it.size); delete X.items[q[1]]; await libPut(env, n, X);
      return j({ ok: true, gone: true, bytes: X.bytes }, 200, H);
    }
    return no('Not here.', 404, H);
  }
  if ((m = p.match(/^\/sites\/([a-z0-9-]+)(\/.*)?$/))) {
    const n = m[1], rest = m[2] || '', a = await authed(req, env, n); if (a.err) { a.err.headers && Object.entries(H).forEach(([k, v]) => a.err.headers.set(k, v)); return a.err; }
    const mm = a.m, L = lim(env), T = tierOf(env, mm);
    if (M === 'POST' && rest === '/begin') { const ver = Date.now().toString(36) + secret(4); return j({ ok: true, ver }, 200, H); }
    if (M === 'PUT' && rest.startsWith('/files/')) {
      const path = decodeURIComponent(rest.slice(7)), ver = url.searchParams.get('v') || '', why = pathWhy(path);
      if (why) return no(why, 400, H); if (!/^[a-z0-9_-]{6,40}$/i.test(ver)) return no('bad version', 400, H);
      const len = +req.headers.get('content-length') || 0;
      if (len > L.file) return no('That file is over ' + (L.file / MB) + ' MB. Put long video on YouTube or Vimeo and link it.', 413, H);
      const k = 'sites/' + n + '/v/' + ver + '/' + path, meta0 = { httpMetadata: { contentType: typeOf(path) } };
      /* a known size streams straight into storage (a 90 MB video never sits in memory); otherwise read it, then check */
      if (len && req.body) { const o = await env.SITES.put(k, req.body, meta0); return j({ ok: true, path, size: o ? o.size : len }, 200, H); }
      const body = await req.arrayBuffer(); if (body.byteLength > L.file) return no('That file is over ' + (L.file / MB) + ' MB. Put long video on YouTube or Vimeo and link it.', 413, H);
      await env.SITES.put(k, body, meta0);
      return j({ ok: true, path, size: body.byteLength }, 200, H);
    }
    if (M === 'POST' && rest === '/copy') {
      const b = await req.json().catch(() => ({})), ver = String(b.ver || ''), path = String(b.path || ''), from = String(b.from || ''), why = pathWhy(path);
      if (why) return no(why, 400, H); if (!/^[a-z0-9_-]{6,40}$/i.test(ver)) return no('bad version', 400, H);
      const X = await libIdx(env, n), it = X.items[from]; if (!it || !it.done) return no('That clip isn\'t in your library any more.', 404, H);
      if (it.size > L.site) return no('That clip is ' + Math.ceil(it.size / MB) + ' MB; a page holds ' + (L.site / MB) + ' MB.', 413, H);
      const o = await env.SITES.get('lib/' + n + '/f/' + from); if (!o) return no('That clip isn\'t in your library any more.', 404, H);
      await env.SITES.put('sites/' + n + '/v/' + ver + '/' + path, o.body, { httpMetadata: { contentType: typeOf(path) } });
      return j({ ok: true, path, size: it.size }, 200, H);
    }
    if (M === 'POST' && rest === '/commit') {
      const b = await req.json().catch(() => ({})), ver = String(b.ver || ''), files = Array.isArray(b.files) ? b.files : [];
      if (!/^[a-z0-9_-]{6,40}$/i.test(ver)) return no('bad version', 400, H);
      if (!files.includes('index.html')) return no('A page needs its index.html.', 400, H);
      const got = {}; let bytes = 0;
      for (const f of files) { if (pathWhy(f)) return no('bad path: ' + f, 400, H); const h = await env.SITES.head('sites/' + n + '/v/' + ver + '/' + f); if (!h) return no('Missing: ' + f + '. Publish again.', 409, H); got[f] = { size: h.size, type: typeOf(f) }; bytes += h.size; }
      if (bytes > L.site) { await wipe(env, 'sites/' + n + '/v/' + ver + '/'); return no('This page is ' + Math.ceil(bytes / MB) + ' MB; the limit is ' + (L.site / MB) + ' MB. Put long video on YouTube or Vimeo and link it.', 413, H); }
      if (T.on) { const u = await usedBy(env, n, mm), cap = capOf(env, T); if (u.lib + u.studio + bytes > cap) { await wipe(env, 'sites/' + n + '/v/' + ver + '/');
        return j({ ok: false, full: true, pro: !T.pro, why: !T.pro ? 'This page is ' + Math.ceil(bytes / MB) + ' MB and your free 1 GB has ' + Math.max(0, Math.floor((cap - u.lib - u.studio) / MB)) + ' MB left. Remove a clip, or go Pro for 50 GB.' : 'This page would go over your ' + gb(cap) + ' GB.' }, 413, H); } }
      mm.live = ver; mm.files = got; mm.bytes = bytes; mm.updated = new Date().toISOString(); await putMeta(env, mm);
      await wipe(env, 'sites/' + n + '/v/', 'sites/' + n + '/v/' + ver + '/');
      return j({ ok: true, url: siteUrl(env, n, url), bytes, files: files.length, updated: mm.updated }, 200, H);
    }
    /* YOUR OWN DOMAIN (Pro, Dec 23): Cloudflare for SaaS custom hostnames. The actor points their domain at us (a CNAME
       to DOMAIN_TARGET), Cloudflare gets it a certificate, and their page answers there.
         dom/<host>   the name that owns it        meta.domain {host, id, at}
         POST   /api/sites/<name>/domain {domain}   -> {host, cname, status}     (key, Pro)
         GET    /api/sites/<name>/domain            -> {host, live, status, ssl}  (key)
         DELETE /api/sites/<name>/domain            gone                          (key) */
    if (rest === '/domain') {
      const cfOn = env.CF_TOKEN && env.ZONE_ID, target = env.DOMAIN_TARGET || ('pages.' + (env.ZONE || 'theactorpage.com'));
      const cf = (path, init) => fetch('https://api.cloudflare.com/client/v4/zones/' + env.ZONE_ID + '/custom_hostnames' + path, Object.assign({ headers: { authorization: 'Bearer ' + env.CF_TOKEN, 'content-type': 'application/json' } }, init || {})).then(r => r.json()).catch(() => ({ success: false }));
      const drop = async () => { const D = mm.domain; if (!D) return; if (cfOn && D.id) await cf('/' + D.id, { method: 'DELETE' }); await env.SITES.delete('dom/' + D.host); mm.domain = null; await putMeta(env, mm); };
      if (M === 'GET') { const D = mm.domain; if (!D) return j({ ok: true, host: '' }, 200, H); const r = cfOn && D.id ? await cf('/' + D.id) : {}, R = r.result || {}, st = R.status || 'pending', ssl = (R.ssl || {}).status || 'pending';
        return j({ ok: true, host: D.host, cname: target, status: st, ssl, live: st === 'active' && ssl === 'active' }, 200, H); }
      if (M === 'DELETE') { await drop(); return j({ ok: true, gone: true }, 200, H); }
      if (M === 'POST') {
        if (!T.on || !T.pro) return proOnly('Your own domain', H); if (!cfOn) return no('Own domains aren\'t switched on yet.', 503, H);
        const b = await req.json().catch(() => ({})), d = String(b.domain || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/\.$/, '');
        if (!/^(?=.{4,200}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(d)) return no('That doesn\'t look like a domain. Something like www.yourname.com.', 400, H);
        const z = String(env.ZONE || '').toLowerCase(); if (z && (d === z || d.endsWith('.' + z))) return no('That one is ours. Use a domain you own.', 400, H);
        const had = await env.SITES.get('dom/' + d); if (had && (await had.text()) !== n) return no('That domain is already on another page.', 409, H);
        if (mm.domain && mm.domain.host === d) return j({ ok: true, host: d, cname: target, status: 'pending' }, 200, H);
        await drop(); const r = await cf('', { method: 'POST', body: JSON.stringify({ hostname: d, ssl: { method: 'http', type: 'dv', settings: { min_tls_version: '1.2' } } }) });
        if (!r.success || !r.result) return no('Cloudflare didn\'t take that domain' + (((r.errors || [])[0] || {}).message ? ': ' + r.errors[0].message : '.'), 502, H);
        mm.domain = { host: d, id: r.result.id, at: new Date().toISOString() }; await putMeta(env, mm); await env.SITES.put('dom/' + d, n);
        return j({ ok: true, host: d, cname: target, status: r.result.status || 'pending' }, 200, H);
      }
    }
    if (M === 'DELETE' && rest === '') {
      await wipe(env, 'sites/' + n + '/v/'); mm.live = ''; mm.files = {}; mm.bytes = 0; mm.updated = new Date().toISOString(); await putMeta(env, mm);
      return j({ ok: true, down: true }, 200, H);
    }
  }
  return no('Not here.', 404, H);
}

function siteUrl(env, n, url) { return env.ZONE ? 'https://' + n + '.' + env.ZONE + '/' : url.origin + '/s/' + n + '/'; }

/* a private clip, from a play link: only while the link lasts, with byte ranges so a video can skip */
async function play(req, env, url, name, id, H) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('', { status: 405 });
  const e = +url.searchParams.get('e') || 0, s = url.searchParams.get('s') || '';
  const X = await libIdx(env, name), it = X.items[id]; if (!it || !it.done) return new Response('Not found', { status: 404, headers: H });
  if (!e || e < Date.now() / 1000 || !same(s, await sign(env, name + '/' + id + '/' + e + '/' + (it.gen || 0)))) return new Response('This link has run out. Open the clip again.', { status: 403, headers: Object.assign({ 'content-type': 'text/plain; charset=utf-8' }, H) });
  const size = it.size, rh = req.headers.get('range'); let range = null, status = 200;
  if (rh) { const r = rh.match(/^bytes=(\d*)-(\d*)$/); if (r && (r[1] || r[2])) { let a = r[1] ? +r[1] : Math.max(0, size - +r[2]), b = r[1] && r[2] ? Math.min(+r[2], size - 1) : size - 1;
    if (a > b || a >= size) return new Response('', { status: 416, headers: { 'content-range': 'bytes */' + size } }); range = { offset: a, length: b - a + 1 }; status = 206; } }
  const o = await env.SITES.get('lib/' + name + '/f/' + id, range ? { range } : undefined); if (!o) return new Response('Not found', { status: 404, headers: H });
  const h = new Headers(H); h.set('content-type', it.type); h.set('accept-ranges', 'bytes'); h.set('x-content-type-options', 'nosniff'); h.set('cache-control', 'private, max-age=3600');
  h.set('content-security-policy', "default-src 'none'"); h.set('access-control-expose-headers', 'content-range, content-length');
  if (range) { h.set('content-range', 'bytes ' + range.offset + '-' + (range.offset + range.length - 1) + '/' + size); h.set('content-length', String(range.length)); } else h.set('content-length', String(size));
  return new Response(req.method === 'HEAD' ? null : o.body, { status, headers: h });
}

/* the page itself: the live version's file, with video byte ranges, and nothing that can run */
/* the page's one script (hub/index.html PAGE_JS: switching clips, stopping a clip when it closes), allowed by its fingerprint only */
const PAGE_JS_SHA = 'sha256-v6LnJDgjvH3FrWhdx2radomBI+4osJNaehRjYDY28Oo=';
const CSP = "default-src 'none'; script-src '" + PAGE_JS_SHA + "'; img-src 'self' data:; media-src 'self' data:; style-src 'unsafe-inline'; font-src 'self' data:; frame-src https://www.youtube-nocookie.com https://player.vimeo.com; object-src 'self' data:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";
async function serve(req, env, name, path) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('', { status: 405 });
  const mm = nameWhy(name) ? null : await meta(env, name);
  if (!mm || !mm.live) return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Not up</title><p style="font:16px system-ui;margin:40px">This page isn\'t up right now.</p>', { status: 404, headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP, 'cache-control': 'no-store' } });
  path = path.replace(/^\/+/, '') || 'index.html'; if (path.endsWith('/')) path += 'index.html';
  try { path = decodeURIComponent(path); } catch (e) { return new Response('', { status: 400 }); }
  if (pathWhy(path) || !mm.files[path]) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain', 'content-security-policy': CSP } });
  const key = 'sites/' + name + '/v/' + mm.live + '/' + path, size = mm.files[path].size;
  const rh = req.headers.get('range'); let range = null, status = 200;
  if (rh) { const r = rh.match(/^bytes=(\d*)-(\d*)$/); if (r && (r[1] || r[2])) { let a = r[1] ? +r[1] : Math.max(0, size - +r[2]), b = r[1] && r[2] ? Math.min(+r[2], size - 1) : size - 1;
    if (a > b || a >= size) return new Response('', { status: 416, headers: { 'content-range': 'bytes */' + size } }); range = { offset: a, length: b - a + 1 }; status = 206; } }
  const o = await env.SITES.get(key, range ? { range } : undefined); if (!o) return new Response('Not found', { status: 404 });
  const t = tierOf(env, mm), line = t.on && !t.pro && /html/.test(mm.files[path].type || typeOf(path)) && !range;
  const h = new Headers(); h.set('content-type', mm.files[path].type || typeOf(path)); h.set('accept-ranges', 'bytes'); h.set('x-content-type-options', 'nosniff');
  h.set('content-security-policy', CSP); h.set('referrer-policy', 'strict-origin-when-cross-origin'); h.set('etag', o.httpEtag || ('"' + mm.live + '"'));
  /* no-transform: Cloudflare adds nothing to an actor's page (no analytics script; Dec 21: its beacon was being injected) */
  h.set('cache-control', /html/.test(h.get('content-type')) ? 'no-cache, no-transform' : 'public, max-age=3600, no-transform');
  if (line) { /* FREE: a small line at the foot of the page. Pro has none */
    h.set('etag', '"' + mm.live + '-f"'); const html = (await o.text()), L = '<p style="text-align:center;font:12px/1.5 system-ui,sans-serif;opacity:.65;margin:30px 0 20px"><a href="https://theactorpage.com/" style="color:inherit">Made with THEACTORPAGE</a></p>';
    const out = /<\/body>/i.test(html) ? html.replace(/<\/body>(?![\s\S]*<\/body>)/i, L + '</body>') : html + L, b = enc.encode(out); h.set('content-length', String(b.byteLength));
    return new Response(req.method === 'HEAD' ? null : b, { status, headers: h }); }
  if (range) { h.set('content-range', 'bytes ' + range.offset + '-' + (range.offset + range.length - 1) + '/' + size); h.set('content-length', String(range.length)); } else h.set('content-length', String(size));
  return new Response(req.method === 'HEAD' ? null : o.body, { status, headers: h });
}

/* THEACTORPAGE.COM ITSELF (Dec 21): the site, served from where it's built (GitHub Pages, SITE_ORIGIN), at the short
   address. colmacpulse.github.io/theactorpage keeps working too, so nobody's work is stranded there: sign in at
   theactorpage.com and your studio comes over. Only reading: GET and HEAD. A redirect back to the long address is turned
   into the short one. www goes to theactorpage.com. */
async function front(req, env, url, zone) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Not here.', { status: 405, headers: { allow: 'GET, HEAD' } });
  const site = String(env.SITE_ORIGIN || '').replace(/\/$/, ''); if (!site) return new Response('THEACTORPAGE', { status: 404 });
  const fwd = new Headers(); ['range', 'if-none-match', 'if-modified-since', 'accept', 'accept-encoding', 'accept-language'].forEach(k => { const v = req.headers.get(k); if (v) fwd.set(k, v); });
  const r = await fetch(site + url.pathname + url.search, { method: req.method, headers: fwd, redirect: 'manual', cf: { cacheTtl: 120, cacheEverything: true } });
  const h = new Headers(r.headers); ['set-cookie', 'x-github-request-id', 'x-fastly-request-id', 'x-served-by', 'x-cache', 'x-cache-hits', 'x-timer', 'via'].forEach(k => h.delete(k));
  const loc = h.get('location'); if (loc && loc.startsWith(site)) h.set('location', 'https://' + zone + loc.slice(site.length));
  h.set('x-content-type-options', 'nosniff'); h.set('referrer-policy', 'strict-origin-when-cross-origin');
  /* no-transform: Cloudflare adds no analytics script to the site; nobody is tracked (Dec 21) */
  h.set('cache-control', (h.get('cache-control') || 'public, max-age=600').replace(/,?\s*no-transform/i, '') + ', no-transform');
  return new Response(req.method === 'HEAD' ? null : r.body, { status: r.status, headers: h });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), H = cors(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: H });
    const host = url.hostname.toLowerCase(), zone = String(env.ZONE || '').toLowerCase();
    if (zone && host.endsWith('.' + zone)) { const sub = host.slice(0, -zone.length - 1);
      if (sub === 'api') { const v = url.pathname.match(/^\/v\/([a-z0-9-]+)\/([\w-]+)$/); if (v) return play(req, env, url, v[1], v[2], H);
        return url.pathname.startsWith('/api/') ? api(req, env, url, H) : no('Not here.', 404, H); }
      if (sub === 'www') return Response.redirect('https://' + zone + url.pathname + url.search, 301);
      if (!sub.includes('.')) return serve(req, env, sub, url.pathname); }
    if (zone && host !== zone && !host.endsWith('.' + zone) && /\.[a-z]{2,}$/.test(host)) { const o = await env.SITES.get('dom/' + host);
      if (o) { const n = await o.text(), mm = await meta(env, n); /* Pro ended: the page goes back to its own address */
        if (!mm || !tierOf(env, mm).pro) return Response.redirect('https://' + n + '.' + zone + url.pathname, 302); return serve(req, env, n, url.pathname); } }
    if (url.pathname.startsWith('/api/')) return api(req, env, url, H);
    if (zone && host === zone) return front(req, env, url, zone);
    const v = url.pathname.match(/^\/v\/([a-z0-9-]+)\/([\w-]+)$/); if (v) return play(req, env, url, v[1], v[2], H);
    const s = url.pathname.match(/^\/s\/([a-z0-9-]+)(\/.*)?$/); if (s) return serve(req, env, s[1], s[2] || '/');
    return new Response('THEACTORPAGE', { status: 404, headers: { 'content-type': 'text/plain' } });
  }
};
