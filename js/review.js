/* Checking and editing a packet. */
let R = null;
RENDER.review = function(p){
  if (p) R = { p, sel: null, kinds: new Set(['TOSS-UP','BONUS']), cats: null, onlyIssues: false, answers: false };
  const root = $('screen-review');
  const warnings = packetWarnings(R.p.questions);
  R.list = h('div', { class:'pane', id:'qList' }); R.detail = h('div', { class:'pane detail' }); R.filters = h('div', { class:'filters' });
  fill(root,
    h('div', { class:'split-top' },
      h('div', { class:'actions spread' },
        h('div', {}, h('h1', {}, packetName(R.p)), h('p', { class:'hint', id:'reviewCount' })),
        h('div', { class:'actions' }, menu('More for this packet', [['Rename packet', renamePacket], ['Label subtopics', tagDialog], ['Export as JSON', ()=>download(slug(packetName(R.p)) + '.json', packetJson(R.p), 'application/json')]]), btn('Play', ()=>go('setup', { title: packetName(R.p), packets: [R.p] }), 'primary'))),
      warnings.length > 0 && h('div', { class:'notice warn', style:'margin:0' }, h('p', { class:'hint' }, h('b', {}, 'Compare with the PDF: '), warnings.join('; ') + '.')),
      R.filters),
    h('div', { class:'split' }, R.list, R.detail));
  drawFilters(); drawList();
};
function shownQuestions(){
  return R.p.questions.filter(q=>R.kinds.has(q.kind) && (!R.cats || R.cats.has(q.category)) && (!R.onlyIssues || questionIssues(q).length));
}
function drawFilters(){
  const cats = [...new Set(R.p.questions.map(q=>q.category))];
  const issues = R.p.questions.filter(q=>questionIssues(q).length).length;
  const redo = ()=>{ drawFilters(); drawList(); };
  const kind = R.kinds.size === 2 ? '' : [...R.kinds][0], cat = R.cats && R.cats.size === 1 ? [...R.cats][0] : '';
  const pickKind = select([['','Toss-ups and bonuses'],['TOSS-UP','Toss-ups'],['BONUS','Bonuses']], kind, (v)=>{ R.kinds = new Set(v ? [v] : ['TOSS-UP','BONUS']); redo(); }); pickKind.setAttribute('aria-label', 'Kind');
  const pickCat = select([['','All topics'], ...cats.map(c=>[c, c])], cat, (v)=>{ R.cats = v ? new Set([v]) : null; redo(); }); pickCat.setAttribute('aria-label', 'Topic');
  fill(R.filters, pickKind, cats.length > 1 && pickCat, (issues > 0 || R.onlyIssues) && check(`Only the ${issues} to check`, R.onlyIssues, (v)=>{ R.onlyIssues = v; redo(); }), check('Show answers', R.answers, (v)=>{ R.answers = v; drawDetail(); }));
}
function drawList(){
  const qs = shownQuestions();
  if (!qs.includes(R.sel)) R.sel = qs[0] || null;
  R.rows = new Map();
  fill(R.list, qs.map(q=>{
    const row = h('button', { type:'button', class:'q-item', 'aria-current': String(q === R.sel), onclick: ()=>pickRow(q) },
      h('span', { class:'meta' }, h('span', { class:'num' }, q.n), kindBadge(q), questionIssues(q).length > 0 && h('span', { class:'badge warn' }, 'check'), q.subtopic || q.category),
      h('span', { class:'snippet', rich: q.question.slice(0, 90) }));
    R.rows.set(q, row); return row;
  }), !qs.length && h('p', { class:'hint', style:'padding:1rem' }, 'No questions match these filters.'));
  $('reviewCount').textContent = `${plural(R.p.questions.length, 'question')}${qs.length < R.p.questions.length ? `, ${qs.length} shown` : ''}`;
  drawDetail();
}
function pickRow(q){   // only the two changed rows are touched
  const old = R.rows.get(R.sel); if (old) old.setAttribute('aria-current', 'false');
  R.sel = q; R.rows.get(q).setAttribute('aria-current', 'true'); drawDetail();
}
function drawDetail(){
  const q = R.sel;
  R.detail.scrollTop = 0;
  if (!q){ fill(R.detail, h('p', { class:'hint' }, 'No question selected.')); return; }
  const f = {}, dirty = ()=>{ save.disabled = false; prev.innerHTML = richHtml(f.question.value); };
  const issues = questionIssues(q);
  const subs = [...new Set(S.packets.flatMap(p=>p.questions.map(x=>x.subtopic)).filter(Boolean))].sort();
  f.kind = select([['TOSS-UP','Toss-up'],['BONUS','Bonus']], q.kind, dirty);
  const cats = [...new Set(['Biology','Chemistry','Earth and Space','Energy','Mathematics','Physics', ...R.p.questions.map(x=>x.category)])];
  f.category = select(cats.map(c=>[c, c]), q.category, dirty);
  f.type = select([['','Not set'],['Multiple Choice','Multiple Choice'],['Short Answer','Short Answer']], q.type, dirty);
  f.n = h('input', { type:'text', value: q.n, oninput: dirty });
  f.subtopic = h('input', { type:'text', value: q.subtopic || '', list:'subList', placeholder:'e.g. Equilibrium', oninput: dirty });
  f.question = h('textarea', { rows: 7, value: q.question, oninput: dirty });
  f.answer = h('textarea', { rows: 2, value: q.answer, oninput: dirty });
  const prev = h('div', { class:'preview', rich: q.question });
  const save = btn('Save changes', ()=>{
    Object.keys(f).forEach(k=>{ q[k] = f[k].value.trim(); });
    delete q.kindGuessed; delete q.numGuessed; delete q.guessed;
    if (R.cats && !R.cats.has(q.category)) R.cats = null;       // keep the edited question in view
    if (!R.kinds.has(q.kind)) R.kinds = new Set(['TOSS-UP','BONUS']);
    savePacket(R.p); toast('Saved.'); drawFilters(); drawList();
  }, 'primary', { disabled: true });
  fill(R.detail,
    issues.length > 0 && h('div', { class:'notice warn', style:'margin:0 0 1rem' }, h('p', { class:'hint' }, issues.join('. ') + '.')),
    prev,
    h('div', { class:'grid2 metafields' }, field('Number', f.n), field('Kind', f.kind), field('Topic', f.category), field('Subtopic', f.subtopic), field('Type', f.type)),
    h('datalist', { id:'subList' }, subs.map(s=>h('option', { value: s }))),
    field('Question', f.question, 'Use ^{ } for raised text and _{ } for lowered text, as in 10^{-8} or H_{2}O.'),
    R.answers ? field('Answer', f.answer) : h('div', { class:'field' }, btn('Show answer', ()=>{ R.answers = true; drawFilters(); drawDetail(); })),
    h('div', { class:'actions spread' }, h('div', { class:'actions' }, save, pageButton(R.p, q)),
      btn('Delete question', ()=>confirmBox('Delete this question?', 'It will be removed from the saved packet. The PDF is not changed.', 'Delete question', ()=>{ R.p.questions.splice(R.p.questions.indexOf(q), 1); savePacket(R.p); R.sel = null; RENDER.review(); }), 'danger')));
}
function renamePacket(){
  const i = h('input', { type:'text', value: packetName(R.p) });
  dialog('Rename packet', field('Name', i), (close)=>[btn('Cancel', close), btn('Save name', ()=>{ R.p.name = i.value.trim(); savePacket(R.p); close(); RENDER.review(); }, 'primary')]);
}

/* ---------- the question as printed ---------- */
function pageButton(p, q){ return q.page ? btn('View original page', ()=>showPage(p, q), 'text') : null; }
async function showPage(p, q){
  const body = h('div', {}, h('p', { class:'hint' }, 'Loading page ' + q.page + '…'));
  dialog(`${packetName(p)}, page ${q.page}`, body, (close)=>btn('Close', close), true);
  try {
    const rec = await dbGet('pdfs', p.id);
    if (!rec) throw new Error('The PDF was not saved with this packet.');
    await pdfEngine();
    const doc = await pdfjsLib.getDocument({ data: new Uint8Array(await rec.blob.arrayBuffer()), isEvalSupported: false }).promise;
    const page = await doc.getPage(q.page), vp = page.getViewport({ scale: 1.8 });
    const cv = h('canvas', { width: Math.round(vp.width), height: Math.round(vp.height) });
    await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
    fill(body, h('p', { class:'hint', style:'margin-bottom:.6rem' }, 'This page also shows answers.'), cv);
    doc.destroy();
  } catch(err){ fill(body, h('p', { class:'hint err' }, err.message)); }
}

/* ---------- subtopics in bulk, with help from the chat that wrote the packet ---------- */
function tagDialog(){
  const qs = R.p.questions;
  const prompt = 'Label each Science Bowl question below with a short subtopic (two or three words, such as "Equilibrium" or "Plate tectonics"). Reuse the same label for similar questions. Reply with one line per question in the form "1: Subtopic" and nothing else.\n\n'
    + qs.map((q, i)=>`${i+1}. [${q.category}] ${q.question.replace(/\n/g,' ')}`).join('\n');
  const area = h('textarea', { rows: 8, placeholder:'1: Equilibrium\n2: Kinetics' });
  dialog('Label subtopics', h('div', {},
    h('p', { class:'hint', style:'margin-bottom:.8rem' }, '1. Copy the request and paste it into Claude. 2. Paste the reply below. You can also type subtopics yourself while editing a question.'),
    h('div', { class:'actions', style:'margin-bottom:1rem' }, btn('Copy request', async ()=>{ try { await navigator.clipboard.writeText(prompt); toast('Copied.'); } catch(e){ download('subtopic-request.txt', prompt, 'text/plain'); } })),
    field('Reply', area)),
    (close)=>[btn('Cancel', close), btn('Apply labels', ()=>{
      let n = 0;
      area.value.split('\n').forEach(l=>{ const m = l.match(/^\W*(\d+)\W*[:.\-–)]\s*(.+?)\W*$/); if (m && qs[m[1]-1]){ qs[m[1]-1].subtopic = m[2].slice(0, 80); n++; } });
      if (!n){ toast('No lines like "1: Equilibrium" were found.'); return; }
      savePacket(R.p); close(); toast(`${plural(n, 'question')} labeled.`); RENDER.review();
    }, 'primary')]);
}
