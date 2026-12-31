/* Reading at your own pace, and search. */
let D = null;
function openReader(src){ go('reader', src); }
RENDER.reader = function(src){
  if (src){
    const sets = src.packets.flatMap(p=>buildSets(p.questions).map(s=>({ ...s, p })));
    let idx = src.uid ? sets.findIndex(s=>[s.tossup, ...s.bonuses].some(q=>q && q.uid === src.uid)) : (src.key && prefs.readerPos[src.key]) || 0;
    D = { src, sets, idx: Math.max(0, Math.min(idx, sets.length - 1)), shown: new Set(), marked: new Map(), stop: null };
  }
  const root = $('screen-reader');
  D.main = h('div', { class:'pane reader-main' }); D.side = h('div', { class:'grid', role:'group', 'aria-label':'Questions' }); D.head = h('div', { class:'actions' });
  fill(root, h('div', { class:'split-top' }, h('div', { class:'actions spread' }, h('h1', { style:'margin:0' }, D.src.title), D.head)),
    h('div', { class:'split reader' , style: innerWidth > 800 ? 'grid-template-columns:minmax(0,1fr) 300px' : null }, D.main, h('div', { class:'pane reader-side' }, D.side)));
  drawReader();
};
function setStatus(s){
  const st = [s.tossup, ...s.bonuses].filter(Boolean).map(q=>statusOf(q.uid)).filter(Boolean);
  return !st.length ? '' : st.every(x=>x === 'correct') ? 'correct' : st.every(x=>x === 'miss') ? 'miss' : 'mixed';
}
const STATUS_TEXT = { '':'not tried', correct:'correct', miss:'missed', mixed:'partly correct' }, STATUS_ICON = { correct:'check', miss:'cross' };
function drawReader(){
  const s = D.sets[D.idx];
  if (!s){ fill(D.main, h('p', { class:'hint' }, 'This packet has no questions.')); return; }
  fill(D.head, btn('Previous', ()=>moveReader(-1), '', { disabled: D.idx === 0 }), h('span', { class:'num' }, `${D.idx + 1} / ${D.sets.length}`), btn('Next', ()=>moveReader(1), '', { disabled: D.idx === D.sets.length - 1 }),
    btn(document.body.classList.contains('focus') ? 'Exit focus' : 'Focus', ()=>{ document.body.classList.toggle('focus'); drawReader(); }, 'quiet'));
  fill(D.main, [s.tossup, ...s.bonuses].filter(Boolean).map(q=>readerQuestion(q, s.p)), h('p', { class:'hint keys' }, 'Arrow keys change question. Space shows the next answer.'));
  D.main.scrollTop = 0;
  const flaggedSet = (x)=>[x.tossup, ...x.bonuses].some(q=>q && markOf(q.uid).flagged);
  fill(D.side, D.sets.map((x, i)=>{ const st = setStatus(x), n = (x.tossup || x.bonuses[0]).n, fl = flaggedSet(x);
    return h('button', { type:'button', class:'cell s-' + st, 'aria-current': String(i === D.idx), 'aria-label': `Question ${n}, ${STATUS_TEXT[st]}${fl ? ', flagged' : ''}`, onclick: ()=>moveReader(i - D.idx) }, n, h('small', {}, st === 'mixed' ? 'half' : STATUS_ICON[st] ? icon(STATUS_ICON[st]) : '', fl ? icon('flag') : '')); }));
}
function readerQuestion(q, p){
  const shown = D.shown.has(q.uid), m = markOf(q.uid), text = h('div', { class:'qtext', rich: q.question });
  const got = D.marked.get(q.uid);
  const mark = (ok)=>{ D.marked.set(q.uid, ok); recordAttempts([attemptFrom(q, p.id, { mode:'reader', outcome: ok ? 'correct' : 'wrong' })]); drawReader(); };
  return h('div', { class:'reader-q', 'data-uid': q.uid },
    h('div', { class:'actions' }, kindBadge(q), h('span', { class:'hint' }, topicLine(q))), text,
    shown ? h('div', { class:'answer-box' }, h('b', {}, 'Answer: '), h('span', { rich: q.answer || 'No answer was found in the packet.' })) : btn('Show answer', ()=>{ D.shown.add(q.uid); drawReader(); }, 'primary'),
    shown && got === undefined && h('div', { class:'actions' }, btn([icon('check'), 'Got it'], ()=>mark(true)), btn([icon('cross'), 'Missed it'], ()=>mark(false))),
    got !== undefined && h('p', { class: got ? 'ok' : 'err', style:'margin:0' }, got ? 'Marked correct' : 'Marked missed. It will come back in your review queue.'),
    h('div', { class:'actions tools' },
      btn('Read aloud', ()=>{ stopReader(); D.stop = readAloud(q.question, text, { onProgress(){}, onRead(){}, onDone(){ D.stop = null; } }); }, 'text'),
      btn(m.flagged ? 'Remove flag' : 'Flag', ()=>{ setMark(q.uid, { flagged: !m.flagged }); drawReader(); }, 'text'),
      btn(m.note ? 'Edit note' : 'Add note', ()=>noteDialog(q), 'text'), pageButton(p, q)),
    m.note && h('p', { class:'hint', style:'white-space:pre-wrap' }, 'Note: ' + m.note));
}
function noteDialog(q){
  const a = h('textarea', { rows: 5, value: markOf(q.uid).note });
  dialog('Note', field('Why did you miss it, or what should you remember?', a), (close)=>[btn('Cancel', close), btn('Save note', ()=>{ setMark(q.uid, { note: a.value.trim() }); close(); drawReader(); }, 'primary')]);
}
function stopReader(){ if (D && D.stop){ D.stop(); D.stop = null; } }
function moveReader(by){
  stopReader();
  D.idx = Math.max(0, Math.min(D.sets.length - 1, D.idx + by)); D.shown.clear(); D.marked.clear();
  if (D.src.key){ prefs.readerPos[D.src.key] = D.idx; savePrefs({}); }
  drawReader();
}
document.addEventListener('keydown', (e)=>{
  if (currentScreen !== 'reader' || !D || e.ctrlKey || e.metaKey || e.altKey || typing(e) || document.querySelector('dialog[open]')) return;
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft'){ e.preventDefault(); moveReader(e.key === 'ArrowRight' ? 1 : -1); }
  else if (e.code === 'Space' && !(e.target.tagName === 'BUTTON' && e.target.matches(':focus-visible'))){
    e.preventDefault(); if (e.repeat) return;
    const s = D.sets[D.idx], q = [s.tossup, ...s.bonuses].find(x=>x && !D.shown.has(x.uid));
    if (q){ D.shown.add(q.uid); drawReader(); const el = [...D.main.querySelectorAll('.reader-q')].find(x=>x.dataset.uid === q.uid); if (el) el.querySelector('.answer-box').scrollIntoView({ block:'nearest' }); } else moveReader(1);
  } else if (e.key === 'Escape' && document.body.classList.contains('focus')){ document.body.classList.remove('focus'); drawReader(); }
});

/* ---------- search ---------- */
let searchState = { q:'', cat:'', kind:'', only:'' };
RENDER.search = function(){
  const out = h('div', { 'aria-live':'polite' });
  const cats = [...new Set(S.packets.flatMap(p=>p.questions.map(q=>q.category)))].sort();
  const set = (k)=>(v)=>{ searchState[k] = v; results(out); };
  let t; const box = h('input', { type:'search', value: searchState.q, placeholder:'e.g. buffer capacity', oninput: (e)=>{ clearTimeout(t); t = setTimeout(()=>set('q')(e.target.value), 120); } });
  fill($('screen-search'), h('div', { class:'page' }, h('h1', {}, 'Search'), h('p', { class:'hint', style:'margin-bottom:1rem' }, 'Looks through questions, answers, subtopics and notes in every saved packet.'),
    field('Words to find', box),
    h('div', { class:'grid2' }, field('Topic', select([['','Any topic'], ...cats.map(c=>[c, c])], searchState.cat, set('cat'))), field('Kind', select([['','Toss-ups and bonuses'],['TOSS-UP','Toss-ups'],['BONUS','Bonuses']], searchState.kind, set('kind'))),
      field('Show', select([['','All'],['miss','Last missed'],['flag','Flagged'],['note','With notes']], searchState.only, set('only')))), out));
  results(out);
  if (innerWidth > 800) box.focus();
};
function results(out){
  const f = searchState, terms = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length && !f.cat && !f.kind && !f.only){ fill(out, h('p', { class:'hint' }, S.packets.length ? 'Type a word or choose a filter.' : 'Add a packet first.')); return; }
  const hits = [];
  S.byUid.forEach(({ q, p })=>{
    if ((f.cat && q.category !== f.cat) || (f.kind && q.kind !== f.kind)) return;
    const m = markOf(q.uid);
    if ((f.only === 'miss' && statusOf(q.uid) !== 'miss') || (f.only === 'flag' && !m.flagged) || (f.only === 'note' && !m.note)) return;
    const body = plainText([q.question, q.subtopic, q.category, m.note].join(' ')).toLowerCase(), ans = plainText(q.answer).toLowerCase();
    if (terms.every(t=>body.includes(t) || ans.includes(t))) hits.push({ q, p, inAnswer: terms.some(t=>!body.includes(t)) });
  });
  fill(out, h('div', { class:'actions spread' }, h('p', { class:'hint' }, plural(hits.length, 'question') + (hits.length > 100 ? ', first 100 shown' : '')), hits.length > 0 && btn('Play these', ()=>go('setup', { title: f.q ? `Search: ${f.q}` : 'Search results', uids: hits.map(x=>x.q.uid) }))),
    hits.slice(0, 100).map(({ q, p, inAnswer })=>{
      const a = h('p', { class:'ok', rich:'Answer: ' + q.answer, hidden: true });
      return h('div', { class:'result' }, h('div', { class:'actions' }, kindBadge(q), h('span', { class:'hint' }, `${packetName(p)}, question ${q.n}. ${topicLine(q)}`), inAnswer && h('span', { class:'badge warn' }, 'matches the answer')),
        h('p', { rich: q.question, style:'white-space:pre-wrap' }), a,
        h('div', { class:'actions' }, btn('Show answer', (e)=>{ a.hidden = !a.hidden; e.target.textContent = a.hidden ? 'Show answer' : 'Hide answer'; }, 'text'), btn('Open in reader', ()=>openReader({ title: packetName(p), packets: [p], uid: q.uid, key: p.id }), 'text')));
    }));
}
