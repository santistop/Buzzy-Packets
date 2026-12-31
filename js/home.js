/* Packets: the shelf, adding files, and the question library. */
let homeStatus = null;
const byName = (a, b)=> a.localeCompare(b, undefined, { numeric: true });
RENDER.home = async function(){
  const root = $('screen-home');
  const input = h('input', { type:'file', accept:'application/pdf,.pdf,application/json,.json', multiple: true, hidden: true, onchange: (e)=>{ addFiles([...e.target.files]); e.target.value = ''; } });
  const choose = ()=>input.click();
  const status = h('div', { role:'status' }, homeStatus || '');
  const due = dueList(), any = S.packets.length > 0;
  const live = await dbGet('misc', 'live');
  if (currentScreen !== 'home') return;
  const drop = !any && h('button', { type:'button', class:'dropzone', onclick: choose }, h('b', {}, 'Add your first packet'), h('span', { class:'hint' }, 'Drop PDFs or packet JSON files here, or click to choose. They stay saved with your progress.'));
  if (drop){ ['dragenter','dragover'].forEach(t=>drop.addEventListener(t, ()=>drop.classList.add('drag'))); ['dragleave','drop'].forEach(t=>drop.addEventListener(t, ()=>drop.classList.remove('drag'))); }
  // packets from one competition sit together, in round order
  const groups = new Map(); S.packets.forEach(p=>{ const k = !p.name && p.competition && p.round ? p.competition : ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); });
  fill(root, h('div', { class:'page' },
    h('div', { class:'actions spread' }, h('h1', { style:'margin:0' }, 'Packets'), any && h('div', { class:'actions' }, btn('Practice weak areas', startWeak, 'quiet'), S.packets.length > 1 && btn('Play from all', ()=>go('setup', { title:'All packets', packets: S.packets }), 'quiet'), btn([icon('plus'), 'Add packets'], choose))),
    !DB.ok && h('div', { class:'notice warn' }, h('p', { class:'hint' }, 'This browser is blocking storage, so packets and results will be lost when you close the page.')),
    live && live.m && h('div', { class:'notice' }, h('div', {}, h('b', {}, 'Unfinished match: ' + live.m.title), h('p', { class:'hint' }, `${plural(live.m.log.filter(e=>e.closed).length, 'question')} played`)),
      h('div', { class:'actions' }, btn('End and save results', ()=>finishSaved(live.m), 'quiet'), btn('Resume', ()=>resumeMatch(live.m), 'primary'))),
    due.length > 0 && h('div', { class:'notice' }, h('div', {}, h('b', {}, `${plural(due.length, 'missed question')} due for review`), h('p', { class:'hint' }, 'Misses come back after 1, 3, 7 and 21 days.')),
      btn('Review now', ()=>go('setup', { title:'Review queue', uids: due }), 'primary')),
    F.state === 'paused' && h('div', { class:'notice' }, h('p', { class:'hint' }, 'Your browser needs a click before the app can update your save file again.'), btn('Keep saving to file', async ()=>{ await resumeSaveFile(); RENDER.home(); }, 'primary')),
    F.state === 'failed' && h('div', { class:'notice warn' }, h('p', { class:'hint' }, 'Your save file stopped updating. Choose it again in Settings.'), btn('Open Settings', ()=>go('settings'))),
    window.self !== window.top && h('div', { class:'notice warn' }, h('p', { class:'hint' }, 'You are looking at a preview, which may not keep anything. Open the file in your browser instead.')),
    !drop && !canUseFile() && location.protocol === 'file:' && h('div', { class:'notice' }, h('p', { class:'hint' }, 'This browser may not keep packets from a file opened on your computer.'), btn('Download backup', ()=>download(`sci-bowl-backup-${stamp(Date.now())}.json`, backupJson(), 'application/json'))),
    drop, drop && h('div', { class:'actions', style:'margin-top:.9rem' }, h('span', { class:'hint' }, 'Used Buzzy before?'), btn('Restore from backup', ()=>pickBackup(), 'text'), canUseFile() && btn('Open my save file', async ()=>{ await openSaveFile(); RENDER.home(); }, 'text')),
    input, status,
    [...groups].sort((a, b)=>(a[0] ? 1 : 0) - (b[0] ? 1 : 0) || byName(a[0], b[0])).map(([k, ps])=>h('section', { class:'group', style: k ? null : 'margin-top:1.4rem' }, k && h('h2', {}, k),
      (k ? ps.slice().sort((a, b)=>byName(a.round, b.round)) : ps).map(p=>packetRow(p, k ? p.round : packetName(p))))),
    librarySection(),
    h('p', { class:'hint foot' }, 'Created by Santiago Stoppello & Claude AI')
  ));
};
function packetRow(p, title){
  const n = p.questions.length, st = p.questions.map(q=>statusOf(q.uid));
  const c = st.filter(x=>x === 'correct').length, m = st.filter(x=>x === 'miss').length;
  const issues = p.questions.filter(q=>questionIssues(q).length).length;
  return h('div', { class:'packet' },
    h('div', {}, h('h3', {}, title), h('p', { class:'hint' }, c + m ? `${c + m} of ${n} tried, ${c} correct` : plural(n, 'question'), issues > 0 && [', ', h('button', { type:'button', class:'text', style:'min-height:0;padding:0', onclick: ()=>{ go('review', p); if (R){ R.onlyIssues = true; drawFilters(); drawList(); } } }, `${issues} to check`)])),
    h('div', {}, c + m > 0 && h('div', { class:'meter', role:'img', 'aria-label': `${c} correct, ${m} missed of ${n}` }, c > 0 && h('i', { class:'c', style:`width:${c/n*100}%` }), m > 0 && h('i', { class:'m', style:`width:${m/n*100}%` }))),
    h('div', { class:'actions' },
      btn('Play', ()=>go('setup', { title: packetName(p), packets: [p] }), 'play'),
      btn('Read', ()=>openReader({ title: packetName(p), packets: [p], key: p.id }), 'quiet'),
      menu('More for ' + packetName(p), [['Edit questions', ()=>go('review', p)], ['Export as JSON', ()=>download(slug(packetName(p)) + '.json', packetJson(p), 'application/json')],
        ['Delete packet', ()=>confirmBox('Delete this packet?', `"${packetName(p)}" and its place in your review queue will be removed. Past results stay in Progress.`, 'Delete packet', async ()=>{ await removePacket(p); go('home'); }), 'danger']])));
}
function startWeak(){
  if (!S.attempts.some(a=>a.who === 'Me')){ toast('Play or read a packet first, so there are results to work from.'); return; }
  go('setup', { title:'Weak areas', uids: weakPicks(20), keepOrder: true });
}

function say1(cls, ...t){ homeStatus = h('p', { class:'hint ' + cls, style:'margin-top:.7rem' }, ...t); if (currentScreen === 'home') RENDER.home(); }
async function addFiles(files){
  const notes = []; let added = 0, qs = 0, checks = 0, old = false;
  let opened = null;
  for (const f of files){
    say1('', `Reading ${f.name}…`);
    try {
      let res, questions, extra = '';
      if (/\.json$/i.test(f.name)){
        const j = readPacketJson(JSON.parse(await f.text()));
        res = await addPacket({ ...j.meta, source: j.meta.source || f.name }, j.questions); questions = j.questions;
        if (j.old) extra = ' It came from an older version, so any mistakes saved in it are still there. Adding the original PDF is safer.';
      } else if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf'){
        const bytes = new Uint8Array(await f.arrayBuffer());
        const text = await extractPdf(bytes.slice());
        if (text.replace(/\u0000.*?\u0000/g,'').trim().length < 30) throw new Error('No readable text. It may be a scan.');
        questions = parsePacket(text);
        if (!questions.length) throw new Error('No questions were found. The reader looks for "ANSWER:" lines.');
        res = await addPacket({ source: f.name }, questions, bytes);
      } else throw new Error('Only PDF and JSON files work.');
      const bad = res.packet.questions.filter(q=>questionIssues(q).length).length + packetWarnings(res.packet.questions).length;
      if (!res.already){ added++; qs += res.packet.questions.length; checks += bad; old = old || !!extra; }
      if (res.already || files.length === 1) notes.push(h('p', { class:'hint ' + (bad ? '' : 'ok') }, res.already ? `${f.name} is already saved.` : `${f.name}: ${plural(res.packet.questions.length, 'question')} added.` + (bad ? ` ${plural(bad, 'thing')} to check before you play.` : '') + extra));
      if (bad && !res.already && files.length === 1) opened = res.packet;
    } catch(err){ notes.push(h('p', { class:'hint err' }, `${f.name}: ${err.message}`)); }
  }
  if (files.length > 1 && added) notes.unshift(h('p', { class:'hint' }, `${plural(added, 'packet')} added, ${plural(qs, 'question')} in all.` + (checks ? ` ${plural(checks, 'thing')} to check before you play, marked below.` : '') + (old ? ' Some came from an older version, so any mistakes saved in them are still there. Adding the original PDFs is safer.' : '')));
  homeStatus = h('div', { style:'margin-top:.7rem' }, notes);
  if (opened) go('review', opened); else if (currentScreen === 'home') RENDER.home();
}

/* ---------- hosted library ---------- */
// The website can name its own library in index.html.
function ownLibrary(){ const m = document.querySelector('meta[name=library]'); return m && location.protocol.startsWith('http') ? new URL(m.content, location.href).href : ''; }
const setKey = (c, set)=> 'library:' + String(c.name || '') + '/' + String(set.file);
const haveSet = (c, set)=> S.packets.some(p=>p.source === setKey(c, set));
async function addSet(c, set){
  const r = await fetch(new URL(set.file, prefs.manifestUrl || ownLibrary()), { cache:'no-store' });
  if (!r.ok) throw new Error('the server answered ' + r.status);
  const j = readPacketJson(await r.json());
  await addPacket({ ...j.meta, competition: String(c.name || ''), round: String(set.label || ''), source: setKey(c, set) }, j.questions);
  return j.questions.length;
}
function librarySection(){
  const url = h('input', { type:'text', value: prefs.manifestUrl, placeholder:'https://example.com/library/manifest.json' });
  const out = h('div', { role:'status' });
  const load = async ()=>{
    savePrefs({ manifestUrl: url.value.trim() });
    if (!prefs.manifestUrl){ fill(out, h('p', { class:'hint err' }, 'Enter the address of a manifest.json file first.')); return; }
    fill(out, h('p', { class:'hint' }, 'Loading…'));
    try {
      const res = await fetch(prefs.manifestUrl, { cache:'no-store' });
      if (!res.ok) throw new Error('the server answered ' + res.status);
      const comps = (await res.json()).competitions || [];
      fill(out, comps.length ? comps.map(libraryGroup) : h('p', { class:'hint' }, 'This library has no competitions listed yet.'));
    } catch(err){ fill(out, h('p', { class:'hint err' }, 'Could not load the library: ' + err.message)); }
  };
  const own = ownLibrary();
  if (own && (!prefs.manifestUrl || prefs.manifestUrl === own)){ url.value = own; queueMicrotask(load); }
  const other = h('details', { class:'more' }, h('summary', {}, own ? 'Use a different library' : 'Add from a hosted library'), field('Library manifest address', url), btn('Browse library', load), !own && h('div', { style:'margin-top:1rem' }, out));
  return h('section', {}, own && [h('h2', {}, 'Question library'), out], other);
}
let libraryOpen = new Set();
function libraryGroup(c){
  const sets = c.sets || [], left = sets.filter(x=>!haveSet(c, x)), name = String(c.name || 'Untitled competition');
  return h('div', { style:'margin-bottom:1rem' }, h('div', { class:'actions spread' }, h('div', {}, h('h3', {}, name), h('p', { class:'hint' }, left.length ? `${plural(sets.length, 'round')}${left.length < sets.length ? `, ${sets.length - left.length} added` : ''}` : `All ${sets.length} rounds added`)),
      left.length > 1 && btn('Add all', async (e)=>{
        const b = e.currentTarget; b.disabled = true; let n = 0;
        try { for (const set of left){ b.textContent = `Adding ${n + 1} of ${left.length}…`; await addSet(c, set); n++; } toast(`${plural(n, 'round')} added.`); } catch(err){ toast('Stopped: ' + err.message); }
        RENDER.home(); })),
    left.length > 0 && h('details', { class:'more', open: libraryOpen.has(name) || null, ontoggle: (e)=>{ e.target.open ? libraryOpen.add(name) : libraryOpen.delete(name); } }, h('summary', {}, 'Choose rounds'),
      left.map(set=>h('div', { class:'libset' }, h('span', {}, String(set.label || set.file)), btn('Add', async (e)=>{
        const b = e.currentTarget; b.disabled = true; b.textContent = 'Adding…';
        try { const n = await addSet(c, set); toast(`${plural(n, 'question')} added.`); RENDER.home(); }
        catch(err){ b.disabled = false; b.textContent = 'Add'; toast('Could not add that round: ' + err.message); }
      }, 'mini')))));
}
