/* PDF text -> questions. Everything except extractPdf() is plain logic with
   no page access, so tests/run.js can check it. */

const TOSS_SRC = 'T\\s?O\\s?S\\s?S[\\s-]{0,3}U\\s?P\\b';
const BONUS_SRC = 'B\\s?O\\s?N\\s?U\\s?S\\b';
const CATEGORY_LIST = [
  'Earth and Space Science','Earth and Space','Earth Science','Space Science','General Science',
  'Computer Science','Biology','Chemistry','Physics','Energy','Mathematics','Math','Astronomy'
];
const TYPE_LIST = ['Multiple Choice','Short Answer'];
const altSrc = (list)=> '(?:' + list.map(t=>t.replace(/ /g,'\\s+')).join('|') + ')\\b';
const CAT_SRC = altSrc(CATEGORY_LIST), TYPE_SRC = altSrc(TYPE_LIST);
const SEP = '[\\s:;,.|/()\\-–—]*';

function hashId(str){
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < str.length; i++){
    const c = str.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
function canonCategory(c){
  const name = CATEGORY_LIST.find(x=>x.toLowerCase() === String(c || '').replace(/\s+/g,' ').trim().toLowerCase());
  if (!name) return String(c || '').trim();
  return name === 'Math' ? 'Mathematics' : name === 'Earth and Space Science' ? 'Earth and Space' : name;
}

/* ---------- page layout ---------- */
// items: [{x, y, size, str, width}] for one page -> array of text lines.
function layoutLines(items){
  const clusters = [];
  items.forEach(it=>{
    // nearest line within tolerance; raised/lowered glyphs belong to the line they sit on
    let best = null, bestD = Infinity;
    clusters.forEach(c=>{
      const d = Math.abs(c.y - it.y);
      if (d <= Math.max(c.size, it.size) * 0.55 && d < bestD){ best = c; bestD = d; }
    });
    if (!best){ best = { y: it.y, size: it.size, items: [] }; clusters.push(best); }
    else if (it.size > best.size && it.str.trim()){ best.y = it.y; best.size = it.size; }
    best.items.push(it);
  });
  return clusters.sort((a,b)=>b.y - a.y).map(c=>{
    // The baseline is wherever most of the full-size characters sit.
    const tally = new Map();
    c.items.forEach(it=>{
      if (it.size < c.size * 0.85 || !it.str.trim()) return;
      const k = Math.round(it.y * 2) / 2;
      tally.set(k, (tally.get(k) || 0) + it.str.trim().length);
    });
    const base = tally.size ? [...tally.entries()].sort((a,b)=>b[1]-a[1])[0][0] : c.y;
    let line = '', prevEnd = null, open = '';
    const close = ()=>{ if (open){ line += '}'; open = ''; } };
    c.items.slice().sort((a,b)=>a.x - b.x).forEach(it=>{
      const dy = (it.y - base) / c.size, small = it.size < c.size * 0.85;
      let style = '';
      if (it.str.trim()){
        if (dy > 0.18) style = '^';
        else if (dy < -0.18 || (small && dy < -0.06)) style = '_';
      }
      const gap = prevEnd === null ? 0 : it.x - prevEnd;
      const space = prevEnd !== null && gap > it.size * 0.22;
      if (style !== open || space) close();
      if (space) line += ' ';
      if (style && !open){ line += style + '{'; open = style; }
      line += style ? it.str.trim() : it.str;
      prevEnd = it.x + (it.width || it.str.length * it.size * 0.5);
    });
    close();
    return line.replace(/\^\{[o∘º]\}(?=\s*[CF]?\b)/g, '°').replace(/−/g, '-').replace(/\u0000/g, '');
  });
}

/* ---------- headers and footers ---------- */
const CONTENT_LINE_RE = /^\s*(?:ANSWER\s*:|\d{1,3}[.)]\s*\S|[WXYZ]\)\s*\S)/i;
function stripBoilerplate(pages){
  const norm = (l)=> l.trim().replace(/\d+/g,'#').replace(/\s+/g,' ').toLowerCase();
  // Only the first and last few lines of a page can be furniture.
  const edge = (lines, i)=> i < 3 || i >= lines.length - 3;
  const freq = new Map();
  pages.forEach(lines=> new Set(lines.filter((l,i)=>edge(lines,i)).map(norm)).forEach(k=> k && freq.set(k, (freq.get(k)||0)+1)));
  const threshold = Math.max(2, Math.ceil(pages.length * 0.5));
  const wording = /\bpage\s*\d+\b|^\s*\d+\s*\/\s*\d+\s*$|\binvitational\b|\bregional\s+tournament\b|\bnational\s+science\s+bowl\b/i;
  return pages.map(lines=>lines.filter((l,i)=>{
    if (CONTENT_LINE_RE.test(l) || !edge(lines,i)) return true;
    const repeated = pages.length > 1 && /\d/.test(l) && freq.get(norm(l)) >= threshold;
    return !(repeated || (wording.test(l) && l.trim().split(/\s+/).length <= 14));
  }));
}
// pages: array of arrays of lines -> one string with round and page markers
function joinPages(pages){
  let round = 1;
  const rounds = pages.map(lines=>{
    const hit = lines.map(l=> !CONTENT_LINE_RE.test(l) && l.trim().split(/\s+/).length <= 14 && l.match(/\bROUND\s+(\d{1,2})\b/i)).find(Boolean);
    if (hit) round = parseInt(hit[1], 10);
    return round;
  });
  let prev = null;
  return stripBoilerplate(pages).map((lines, i)=>{
    let head = `\u0000PAGE:${i+1}\u0000\n`;
    if (rounds[i] !== prev){ head += `\u0000ROUND:${rounds[i]}\u0000\n`; prev = rounds[i]; }
    return head + lines.join('\n') + '\n';
  }).join('\n');
}

/* ---------- question splitting ---------- */
// Consumes number / kind / category / type from the front, each at most once,
// so a question that itself opens with "Energy is..." keeps its first word.
function readHeader(chunk){
  let text = chunk;
  const got = { num: null, kind: null, category: null, type: null };
  const steps = {
    kind: new RegExp('^' + SEP + '(?:VISUAL\\s+)?(?:(' + TOSS_SRC + ')|(' + BONUS_SRC + '))(?:\\s*#?(\\d{1,3})\\b[.):]?(?=\\s*(?:\\n|$|[-–—:]|' + CAT_SRC + '|' + TYPE_SRC + ')))?', 'i'),
    num: /^\s*(?:Question\s*#?\s*(\d{1,3})\b[.):]?|#?(\d{1,3})[.)])\s*/i,
    category: new RegExp('^' + SEP + '(' + CAT_SRC + ')', 'i'),
    type: new RegExp('^' + SEP + '(' + TYPE_SRC + ')(?:\\s+Question\\b)?', 'i')
  };
  let progress = true;
  while (progress){
    progress = false;
    for (const k of Object.keys(steps)){
      if (got[k] !== null) continue;
      const m = text.match(steps[k]);
      if (!m) continue;
      if (k === 'kind'){ got.kind = m[1] ? 'TOSS-UP' : 'BONUS'; if (m[3] && got.num === null) got.num = m[3]; }
      else if (k === 'num') got.num = m[1] || m[2];
      else if (k === 'category') got.category = canonCategory(m[1]);
      else got.type = TYPE_LIST.find(t=>t.toLowerCase() === m[1].replace(/\s+/g,' ').toLowerCase());
      text = text.slice(m[0].length);
      progress = true;
      break;
    }
  }
  return { ...got, text: tidyQuestion(text.replace(/^[\s:;,.|/\-–—]+(?!\d)/, '')) };
}
// Undo the PDF's line wrapping but keep choices and list items on their own lines.
function tidyQuestion(text){
  return text.trim()
    .replace(/\s(?=[WXYZ]\)\s)/g, '\n')
    .replace(/(^|\n)([WXYZ]\))(?=\S)/g, '$1$2 ')
    .replace(/([A-Za-z]-)\n\s*(?=[a-z])/g, '$1')
    .replace(/\s*\n\s*(?!(?:[WXYZ]\)|\d{1,2}[.)]|[ivx]{1,4}[.)])\s)/g, ' ')
    .replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').trim();
}

// Start offsets of every question header, whether or not it has an ANSWER line.
function findBoundaries(text){
  const kindRe = new RegExp('^\\s*(?:\\d{1,3}[.)]\\s*)?(?:VISUAL\\s+)?(?:' + TOSS_SRC + '|' + BONUS_SRC + ')(.*)$', 'i');
  const restOk = new RegExp('^' + SEP + '#?(?:$|\\d|' + CAT_SRC + '|' + TYPE_SRC + ')', 'i');
  const numCat = new RegExp('^\\s*\\d{1,3}[.)]\\s*' + CAT_SRC + '\\s*(?:$|[-–—:;(]|' + TYPE_SRC + ')', 'i');
  const out = [];
  let pos = 0;
  text.split('\n').forEach(line=>{
    const k = line.match(kindRe);
    if (k && restOk.test(k[1])) out.push({ at: pos, kind: true, end: pos + line.length });
    else if (numCat.test(line)){
      const prev = out[out.length - 1];
      const sameHeader = prev && prev.kind && !text.slice(prev.end, pos).trim() && !new RegExp(CAT_SRC,'i').test(text.slice(prev.at, prev.end));
      if (!sameHeader) out.push({ at: pos, kind: false, end: pos + line.length });
    }
    pos += line.length + 1;
  });
  return out;
}

function parsePacket(raw){
  // Pull out the round/page markers, remembering where they were.
  const marks = { ROUND: [], PAGE: [] };
  let text = '', last = 0;
  const src = raw.replace(/\r/g,'').replace(/[ \t]+/g,' ');
  const markRe = /\u0000(ROUND|PAGE):(\d+)\u0000\n?/g;
  for (let m; (m = markRe.exec(src)); ){
    text += src.slice(last, m.index);
    marks[m[1]].push({ pos: text.length, v: parseInt(m[2], 10) });
    last = markRe.lastIndex;
  }
  text += src.slice(last);
  if (!marks.ROUND.length){
    const re = /^\s*ROUND\s+(\d{1,2})\b.{0,40}$/gim;
    for (let m; (m = re.exec(text)); ) marks.ROUND.push({ pos: m.index, v: parseInt(m[1], 10) });
  }
  const at = (list, pos)=>{ let v = null; for (const x of list){ if (x.pos <= pos) v = x.v; else break; } return v; };

  const bounds = findBoundaries(text).map(b=>b.at);
  const blocks = [];
  if (!bounds.length || /(?<!short )ANSWER\s*:/i.test(text.slice(0, bounds[0]))) blocks.push([0, bounds[0] ?? text.length]);
  bounds.forEach((b, i)=> blocks.push([b, bounds[i+1] ?? text.length]));

  const questions = [];
  const push = (chunk, answer, pos, extra)=>{
    const head = readHeader(chunk);
    if (head.text.length <= 3) return;
    questions.push({
      n: head.num, round: at(marks.ROUND, pos) || 1, page: at(marks.PAGE, pos),
      kind: head.kind, category: head.category || 'Uncategorized', subtopic: '', type: head.type || '',
      question: head.text, answer: answer.replace(/\s+/g,' ').trim(), ...extra
    });
  };
  blocks.forEach(([from, to])=>{
    const block = text.slice(from, to);
    const answers = [...block.matchAll(/(?<!short )ANSWER\s*:/gi)];
    if (!answers.length){ push(block, '', from, {}); return; }
    let cursor = 0;
    answers.forEach((a, i)=>{
      const start = a.index + a[0].length;
      let end = answers[i+1] ? answers[i+1].index : block.length;
      let guessed = false;
      if (answers[i+1]){
        const zone = block.slice(start, end);
        const next = zone.search(/\n\s*(?:\d{1,3}|[A-Da-d])[.)]\s+/);
        const nl = zone.search(/\S\s*\n/);
        if (next >= 0) end = start + next;
        else if (nl >= 0){ end = start + nl + 1; guessed = true; }
      }
      const chunkPos = from + cursor + (block.slice(cursor).match(/^\s*/) || [''])[0].length;
      push(block.slice(cursor, a.index), block.slice(start, end), chunkPos, guessed ? { guessed: true } : {});
      cursor = end;
    });
  });

  // Fill in kinds the text didn't state, alternating toss-up / bonus.
  let prev = 'BONUS';
  questions.forEach((q, i)=>{
    if (!q.kind){ q.kind = prev === 'TOSS-UP' ? 'BONUS' : 'TOSS-UP'; q.kindGuessed = true; }
    prev = q.kind;
    if (!q.n){ q.n = '#' + (i + 1); q.numGuessed = true; }
  });
  return questions;
}

/* ---------- identity and checks ---------- */
function assignIds(packetId, questions){
  const seen = new Set();
  questions.forEach(q=>{
    if (!q.uid || !String(q.uid).startsWith(packetId + '.')){
      let id = packetId + '.' + hashId([q.round, q.kind, q.n, q.question].join('|'));
      while (seen.has(id)) id += 'x';
      q.uid = id;
    }
    seen.add(q.uid);
  });
  return questions;
}
function questionIssues(q){
  const out = [];
  const text = q.question || '';
  if (!String(q.answer || '').trim()) out.push('No answer line was found');
  if (q.kindGuessed) out.push('Toss-up or bonus was guessed');
  if (q.numGuessed) out.push('No question number was found');
  if (q.guessed) out.push('Two answers sat under one heading; check where this one ends');
  if (!q.category || q.category === 'Uncategorized') out.push('No topic was found');
  const letters = ['W','X','Y','Z'].filter(l=>new RegExp('(^|\\n)' + l + '\\)\\s').test(text));
  if (q.type === 'Multiple Choice' && letters.length !== 4) out.push(`Only ${letters.length} of 4 choices were found`);
  if (/\bANSWER\s*:/i.test(text) || new RegExp('\\n\\s*(?:' + TOSS_SRC + '|' + BONUS_SRC + ')').test(text)) out.push('Two questions may be merged');
  if (/[x×*]\s*10[-−]?\d{1,3}\b/.test(text + ' ' + q.answer)) out.push('An exponent may have been flattened');
  return out;
}
function packetWarnings(questions){
  const out = [];
  const multi = new Set(questions.map(q=>q.round)).size > 1;
  const groups = new Map();
  questions.forEach(q=>{
    const n = parseInt(q.n, 10);
    if (!n) return;
    const k = q.round + '|' + q.kind;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(n);
  });
  const name = (k)=>{ const [r, kind] = k.split('|'); return (multi ? `Round ${r} ` : '') + (kind === 'BONUS' ? 'bonus' : 'toss-up'); };
  groups.forEach((ns, k)=>{
    const have = new Set(ns), max = Math.max(...ns), missing = [];
    for (let i = Math.min(...ns); i <= max; i++) if (!have.has(i)) missing.push(i);
    if (missing.length && missing.length < 12) out.push(`${name(k)} ${missing.join(', ')} missing`);
    const dup = [...new Set(ns.filter((n, i)=>ns.indexOf(n) !== i))];
    if (dup.length) out.push(`${name(k)} ${dup.join(', ')} appears more than once`);
  });
  const sets = buildSets(questions);
  if (questions.some(q=>q.kind === 'BONUS') && questions.some(q=>q.kind === 'TOSS-UP')){
    const lone = sets.filter(s=>!s.tossup || !s.bonuses.length).length;
    if (lone) out.push(`${lone} question${lone > 1 ? 's have' : ' has'} no matching toss-up or bonus`);
  }
  return out;
}

// Pairs toss-ups with bonuses by round and number, not by document order.
const BOSSUP_POINTS = 4;   // a bonus open to every team counts like a toss-up
function buildSets(questions){
  const groups = new Map();
  questions.forEach((q, i)=>{
    let key = (q.round ?? 1) + '::' + q.n;
    let g = groups.get(key);
    if (q.kind === 'TOSS-UP' && g && g.tossup){ key += '::' + i; g = null; }
    if (!g){ g = { tossup: null, bonuses: [], order: i }; groups.set(key, g); }
    if (q.kind === 'TOSS-UP'){ g.tossup = q; g.order = Math.min(g.order, i); } else g.bonuses.push(q);
  });
  return [...groups.values()].sort((a,b)=>a.order - b.order);
}

/* ---------- JSON packets ---------- */
const PACKET_FORMAT = 'scibowl-packet', PACKET_VERSION = 2;
// Accepts version 2, the older {meta, questions} export, or a bare array.
// Everything is coerced to plain text; anything unusable is dropped and counted.
function readPacketJson(data){
  const list = Array.isArray(data) ? data : data && data.questions;
  if (!Array.isArray(list)) throw new Error('This file has no list of questions.');
  if (data.format && data.format !== PACKET_FORMAT) throw new Error('This is not a Science Bowl packet file.');
  if (data.version > PACKET_VERSION) throw new Error('This file was made by a newer version of the reader.');
  const str = (v, max)=> (typeof v === 'string' || typeof v === 'number') ? String(v).slice(0, max) : '';
  const questions = [];
  list.forEach((q, i)=>{
    if (!q || typeof q !== 'object' || !str(q.question, 10).trim()) return;
    questions.push({
      uid: str(q.uid, 80), n: str(q.n, 10) || '#' + (i+1), round: parseInt(q.round, 10) || 1, page: parseInt(q.page, 10) || null,
      kind: /bonus/i.test(str(q.kind, 20)) ? 'BONUS' : 'TOSS-UP',
      category: canonCategory(str(q.category, 80)) || 'Uncategorized', subtopic: str(q.subtopic, 80), type: str(q.type, 40),
      question: tidyQuestion(str(q.question, 8000)), answer: str(q.answer, 4000).trim()
    });
  });
  if (!questions.length) throw new Error('No usable questions were found in this file.');
  // Older exports filed the first question of a round under the round before it.
  if (!(data.version >= 2)) questions.forEach((q, i)=>{ const nx = questions[i+1]; if (nx && q.round !== nx.round && q.n === nx.n && q.kind !== nx.kind) q.round = nx.round; });
  const m = (data && data.meta) || {};
  return { questions, dropped: list.length - questions.length, old: !(data.version >= 2),
    meta: { id: str(m.id, 40), competition: str(m.competition, 200), round: str(m.round, 200), source: str(m.source, 300) } };
}

/* ---------- the only part that touches a real PDF ---------- */
let pdfLoading = null;
function pdfEngine(){   // 1.7 MB, so it loads the first time a PDF is opened
  if (!pdfLoading) pdfLoading = window.pdfjsLib ? Promise.resolve() : loadScript('vendor/pdf.bundle.js').catch(e=>{ pdfLoading = null; throw e; });
  return pdfLoading;
}
async function extractPdf(bytes){
  await pdfEngine();
  // isEvalSupported:false closes CVE-2024-4367 a second time, on top of the patched version.
  const doc = await pdfjsLib.getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: true }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++){
    const content = await (await doc.getPage(p)).getTextContent();
    pages.push(layoutLines(content.items.filter(i=>typeof i.str === 'string' && i.str).map(i=>({
      x: i.transform[4], y: i.transform[5], str: i.str, width: i.width || 0,
      size: Math.hypot(i.transform[0], i.transform[1]) || Math.abs(i.transform[3]) || 1
    }))));
  }
  await doc.destroy();
  return joinPages(pages);
}
