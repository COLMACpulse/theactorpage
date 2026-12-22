/* THEIR FILE RULES (Col, Dec 21: "heres my performance. im in it, or not. dont let me second guess myself because of file
   format"). Casting writes how they want the file named and what format, a different way every time. This reads it from
   their own words and builds the name, so the actor never has to.
   FileRule.read(text) -> null, or {tokens:[...], sep:'_'|'-'|' ', ext:'mp4'|'mov'|null, quote, extQuote}
     tokens: FIRST LAST NAME ROLE PROJECT TAKE SCENE DATE AGENCY SLATE (in their order)
   FileRule.name(rule, {first, last, role, project, take, slate, scene, agency, date, ext}) -> {name, missing:[...]}
   Nothing guessed: a rule it can't read is null, and the usual name stays. */
(function (g) {
  'use strict';
  const R = {};
  /* their words for each piece, longest first */
  const WORDS = [
    ['FIRST', /^(?:first\s*name|firstname|first|fname)$/i],
    ['LAST', /^(?:last\s*name|lastname|surname|last|lname)$/i],
    ['NAME', /^(?:(?:your\s+)?(?:full\s+)?name|actor(?:'?s)?\s*name|talent\s*name|actor|talent|performer)$/i],
    ['ROLE', /^(?:role(?:\s*name)?|character(?:\s*name)?|char|part)$/i],
    ['PROJECT', /^(?:project(?:\s*name|\s*title)?|show(?:\s*name|\s*title)?|title|production|film|series|spot|commercial)$/i],
    ['TAKE', /^(?:take\s*(?:#|no\.?|number)?\s*\d*|tk\s*\d*|take\d+)$/i],
    ['SCENE', /^(?:scene\s*(?:#|no\.?|number)?\s*\d*|sc\s*\d*)$/i],
    ['DATE', /^(?:date|today'?s\s+date|mmddyy|mm\.dd\.yy|yyyymmdd)$/i],
    ['AGENCY', /^(?:agency|agent|rep|representation|agency\s*name)$/i],
    ['SLATE', /^slate$/i]
  ];
  const kind = w => { w = String(w).trim().replace(/^[\[\(<{"']+|[\]\)>}"'.]+$/g, '').trim(); for (const [k, re] of WORDS) if (re.test(w)) return k; return null; };
  /* sentences where they talk about the file's name */
  const ASK = /\b(?:label|name|title|save|rename|call)\s+(?:all\s+)?(?:your\s+|the\s+|each\s+)?(?:files?|clips?|videos?|tapes?|takes?|uploads?)?\s*(?:as|like|with|using|in\s+this\s+format|this\s+way)?\s*[:\-]?\s*|\b(?:file\s*name(?:s)?|naming(?:\s+convention)?|file\s+label(?:s|ing)?|label(?:s|ing)?)\s*(?:should\s+be|must\s+be|format|convention|is|are|as|like)?\s*[:\-]?\s*/i;
  R.read = function (text) {
    const T = String(text || '').replace(/\r/g, '');
    const lines = T.split(/\n+|(?<=[.!?])\s+(?=[A-Z])/).map(s => s.trim()).filter(Boolean);
    let best = null;
    /* a name for each clip, listed: label them "SCENE 1," "SCENE 2," "SLATE" (Dec 21, a real Eco Cast page) */
    let labels = null;
    for (const s of lines) {
      if (!/\b(?:label|name|title)\w*\b/i.test(s)) continue;
      const q = [...s.matchAll(/["“”']([^"“”']{2,30})["“”']/g)].map(m => m[1].replace(/[,.;:]+$/, '').trim()).filter(Boolean);
      if (q.length >= 2 && q.every(x => /^(?:scene|sc|take|tk|slate)\b\s*#?\s*\d*$/i.test(x))) { labels = { labels: q, quote: s.length > 220 ? s.slice(0, 219) + '…' : s }; break; }
    }
    for (const s of lines) {
      const m = s.match(ASK); if (!m) continue;
      let rest = s.slice(m.index + m[0].length).replace(/\.(?:mp4|mov|m4v)\b/ig, '').trim();
      /* a quoted or after-colon example wins */
      const q = rest.match(/["“']([^"”']{3,80})["”']/); if (q) rest = q[1];
      rest = rest.split(/\s+(?:e\.?g\.?|for example|example|ex:|i\.e\.)/i)[0].replace(/[.;]\s*$/, '').trim();
      /* the separator they used between pieces */
      const sep = /_/.test(rest) ? '_' : /\s-\s|-/.test(rest) ? '-' : null;
      const pieces = (sep === '_' ? rest.split(/\s*_\s*/) : sep === '-' ? rest.split(/\s*-\s*/) : rest.split(/\s*(?:,|\+|\band\b|then|followed by)\s*/i)).map(x => x.trim()).filter(Boolean);
      const tokens = []; let unknown = 0;
      for (const p of pieces) { const k = kind(p.replace(/\s*\(.*\)$/, '')) || kind(p.split(/\s+/).slice(-2).join(' ')) || kind(p.split(/\s+/).pop()); if (k) { if (!tokens.includes(k) || k === 'TAKE') tokens.push(k); } else unknown++; }
      if (tokens.length >= 2 && unknown <= 1 && (!best || tokens.length > best.tokens.length)) best = { tokens, sep: sep || '_', quote: s.length > 220 ? s.slice(0, 219) + '…' : s };
    }
    /* the format they asked for */
    let ext = null, extQuote = '';
    for (const s of lines) { const m = s.match(/\b(?:\.?(mp4|mov|m4v)\b(?:\s+(?:file|format|only))|(?:format|file\s*type|save|export|submit|upload)\s+(?:it\s+|as\s+|in\s+|must\s+be\s+|should\s+be\s+)*(?:an?\s+)?\.?(mp4|mov|m4v|quicktime)\b|\b(?:only|must\s+be)\s+\.?(mp4|mov|quicktime)\b)/i);
      if (m) { const x = (m[1] || m[2] || m[3] || '').toLowerCase(); ext = x === 'quicktime' ? 'mov' : x === 'm4v' ? 'mp4' : x; extQuote = s; break; } }
    if (labels) best = Object.assign({ tokens: [], sep: ' ' }, labels);
    if (!best && !ext) return null;
    return Object.assign({ tokens: [], sep: '_', quote: '' }, best || {}, { ext, extQuote });
  };
  const clean = (v, sep) => String(v || '').trim().replace(/[\/\\:*?"<>|#]/g, '').replace(/\s+/g, sep === ' ' ? ' ' : '').replace(/\.+$/, '');
  const title = x => String(x || '').toLowerCase().replace(/(^|[\s'-])[a-z]/g, c => c.toUpperCase());
  R.name = function (rule, v) {
    v = v || {}; const sep = rule.sep || '_', missing = [], out = [];
    /* their own label for each clip, exactly as they wrote it */
    if (rule.labels && rule.labels.length) {
      const L = rule.labels, num = x => +((String(x).match(/\d+/) || [])[0] || 0);
      let lab = v.slate ? L.find(x => /slate/i.test(x)) : (L.find(x => /^(?:scene|sc)\b/i.test(x) && num(x) === (v.sceneNo || 1)) || L.find(x => /^(?:take|tk)\b/i.test(x) && num(x) === (v.take || 1)));
      if (!lab) { lab = v.slate ? 'SLATE' : (L.some(x => /^(?:scene|sc)\b/i.test(x)) ? 'SCENE ' + (v.sceneNo || 1) : 'TAKE ' + (v.take || 1)); missing.push('a label of theirs for this clip'); }
      /* two takes of one scene can't share a name */
      if (!v.slate && v.dupe) lab += ' TAKE ' + (v.take || 1);
      return { name: lab.replace(/[\/\\:*?"<>|]/g, '') + '.' + (v.ext || rule.ext || 'mp4'), missing };
    }
    const full = String(v.name || [v.first, v.last].filter(Boolean).join(' ')).trim().replace(/\s+/g, ' ');
    const parts = full.split(' '), first = v.first || parts[0] || '', last = v.last || (parts.length > 1 ? parts.slice(1).join(' ') : '');
    const d = v.date ? new Date(v.date) : new Date();
    for (const k of rule.tokens) {
      let x = '';
      if (k === 'FIRST') x = first; else if (k === 'LAST') x = last; else if (k === 'NAME') x = full;
      else if (k === 'ROLE') x = title(v.role); else if (k === 'PROJECT') x = title(v.project);
      else if (k === 'TAKE') x = v.slate ? 'Slate' : 'Take' + (v.take || 1); else if (k === 'SLATE') x = v.slate ? 'Slate' : '';
      else if (k === 'SCENE') x = v.scene ? 'Scene' + String(v.scene).replace(/^scene\s*/i, '') : '';
      else if (k === 'AGENCY') x = v.agency || ''; else if (k === 'DATE') x = String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') + String(d.getFullYear()).slice(2);
      if (!x && ['FIRST', 'LAST', 'NAME', 'ROLE', 'PROJECT', 'AGENCY'].includes(k)) missing.push({ FIRST: 'your name', LAST: 'your name', NAME: 'your name', ROLE: 'the role', PROJECT: 'the project', AGENCY: 'your agency' }[k]);
      if (x) out.push(clean(title(x) === x ? x : x, sep));
    }
    /* a slate with no slate piece in their pattern still says so */
    if (v.slate && !rule.tokens.includes('TAKE') && !rule.tokens.includes('SLATE')) out.push('Slate');
    if (!v.slate && !rule.tokens.includes('TAKE') && (v.take || 1) > 1) out.push('Take' + v.take);
    return { name: out.filter(Boolean).join(sep) + '.' + (v.ext || rule.ext || 'mp4'), missing: [...new Set(missing)] };
  };
  g.FileRule = R;
  if (typeof module !== 'undefined') module.exports = R;
})(typeof window !== 'undefined' ? window : globalThis);
