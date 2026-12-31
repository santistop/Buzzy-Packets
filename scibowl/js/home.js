/* Packets: the shelf, adding files, and the hosted library. */
let homeStatus = null;
RENDER.home = async function(){
  const root = $('screen-home');
  const input = h('input', { type:'file', accept:'application/pdf,.pdf,application/json,.json', multiple: true, hidden: true, onchange: (e)=>{ addFiles([...e.target.files]); e.target.value = ''; } });
  const drop = h('button', { type:'button', class:'dropzone', onclick: ()=>input.click() },
    h('b', {}, 'Add question packets'), h('span', { class:'hint' }, 'Drop PDFs or packet JSON files here, or choose files'));
  ['dragenter','dragover'].forEach(t=>drop.addEventListener(t, ()=>drop.classList.add('drag')));
  ['dragleave','drop'].forEach(t=>drop.addEventListener(t, ()=>drop.classList.remove('drag')));
  const status = h('div', { role:'status' });
  if (homeStatus) fill(status, homeStatus);
  const due = dueList();
  const live = await dbGet('misc', 'live');
  if (currentScreen !== 'home') return;
  fill(root, h('div', { class:'page' },
    h('h1', {}, 'Packets'),
    !DB.ok && h('div', { class:'notice warn' }, h('p', { class:'hint' }, 'This browser is blocking storage for this page, so packets and results will be lost when you close it.')),
    live && live.m && h('div', { class:'notice' }, h('div', {}, h('b', {}, 'Unfinished match: ' + live.m.title), h('p', { class:'hint' }, `${plural(live.m.log.filter(e=>e.closed).length, 'question')} played`)),
      h('div', { class:'actions' }, btn('End and save results', ()=>finishSaved(live.m), 'quiet'), btn('Resume', ()=>resumeMatch(live.m), 'primary'))),
    due.length > 0 && h('div', { class:'notice' }, h('div', {}, h('b', {}, `${plural(due.length, 'missed question')} due for review`), h('p', { class:'hint' }, 'Questions you missed come back after 1, 3, 7 and 21 days.')),
      btn('Review now', ()=>go('setup', { title:'Review queue', uids: due }), 'primary')),
    F.state === 'paused' && h('div', { class:'notice' }, h('p', { class:'hint' }, 'Your browser needs a click before the app can update your save file again.'), btn('Keep saving to file', async ()=>{ await resumeSaveFile(); RENDER.home(); }, 'primary')),
    drop, input, status,
    h('section', {}, S.packets.length ? [
      h('div', { class:'actions spread' }, h('h2', { style:'margin:0' }, plural(S.packets.length, 'saved packet')),
        h('div', { class:'actions' }, S.packets.length > 1 && btn('Play from all', ()=>go('setup', { title:'All packets', packets: S.packets })), btn('Practice weak areas', startWeak))),
      S.packets.map(packetRow)
    ] : h('p', { class:'hint' }, 'Packets you add are saved here with your progress, so you only upload them once.')),
    librarySection(), savingSection(),
    h('p', { class:'hint', style:'margin-top:2rem' }, 'Created by Santiago Stoppello & Claude AI')
  ));
};
function packetRow(p){
  const n = p.questions.length, st = p.questions.map(q=>statusOf(q.uid));
  const c = st.filter(x=>x === 'correct').length, m = st.filter(x=>x === 'miss').length;
  const issues = p.questions.filter(q=>questionIssues(q).length).length;
  return h('div', { class:'packet' },
    h('div', {}, h('h3', {}, packetName(p)),
      h('p', { class:'hint' }, `${plural(n, 'question')} · ${c + m ? `${c} correct, ${m} missed, ${n - c - m} not tried` : 'not started'}`, issues ? h('span', {}, ' · ', h('span', { class:'badge warn' }, `${issues} to check`)) : ''),
      h('div', { class:'meter', role:'img', 'aria-label': `${c} correct, ${m} missed of ${n}` }, c > 0 && h('i', { class:'c', style:`width:${c/n*100}%` }), m > 0 && h('i', { class:'m', style:`width:${m/n*100}%` }))),
    h('div', { class:'actions' },
      btn('Play', ()=>go('setup', { title: packetName(p), packets: [p] }), 'primary'),
      btn('Read', ()=>openReader({ title: packetName(p), packets: [p], key: p.id })),
      btn('Edit', ()=>go('review', p)),
      btn('Delete', ()=>confirmBox('Delete this packet?', `"${packetName(p)}" and its place in your review queue will be removed. Past results stay in Progress.`, 'Delete packet', async ()=>{ await removePacket(p); go('home'); }), 'quiet')));
}
function startWeak(){
  if (!S.attempts.some(a=>a.who === 'Me')){ toast('Play or read a packet first, so there are results to work from.'); return; }
  go('setup', { title:'Weak areas', uids: weakPicks(20), keepOrder: true });
}

function say1(cls, ...t){ homeStatus = h('p', { class:'hint ' + cls, style:'margin-top:.7rem' }, ...t); if (currentScreen === 'home') RENDER.home(); }
async function addFiles(files){
  const notes = [];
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
      notes.push(h('p', { class:'hint ' + (bad ? '' : 'ok') }, res.already ? `${f.name} is already saved.` : `${f.name}: ${plural(res.packet.questions.length, 'question')} added.` + (bad ? ` ${plural(bad, 'thing')} to check before you play.` : '') + extra));
      if (bad && !res.already && files.length === 1) opened = res.packet;
    } catch(err){ notes.push(h('p', { class:'hint err' }, `${f.name}: ${err.message}`)); }
  }
  homeStatus = h('div', { style:'margin-top:.7rem' }, notes);
  if (opened) go('review', opened); else if (currentScreen === 'home') RENDER.home();
}

/* ---------- where things are saved ---------- */
function savingSection(){
  const redo = (fn)=> async ()=>{ await fn(); if (currentScreen === 'home') RENDER.home(); };
  const inPreview = window.self !== window.top;
  const where = inPreview ? 'You are looking at a preview, which may not keep anything. Download the file and open it in your browser.'
    : F.state === 'on' ? `Saved in this browser and in ${F.handle.name} on your computer.`
    : F.state === 'failed' ? 'The save file stopped updating. Create a new one or open it again.'
    : !DB.ok ? 'This browser is not keeping anything after you close it.'
    : !canUseFile() && location.protocol === 'file:' ? 'This browser may not keep packets and results from a file opened on your computer. Download a backup before you close, and restore it if they are missing next time. In Chrome, the app can save to a file by itself.'
    : 'Saved in this browser, and here when you come back, unless you use a private window or the browser clears its data.';
  return h('section', {}, h('h2', {}, 'Saving'), h('p', { class:'hint', style:'margin-bottom:.8rem' }, where, canUseFile() && F.state !== 'on' ? ' A save file on your computer keeps them safe either way.' : ''),
    canUseFile() ? F.state !== 'on' && h('div', { class:'actions' },
        S.packets.length > 0 && btn('Create a save file', redo(createSaveFile)), btn('Open my save file', redo(openSaveFile)))
      : !inPreview && h('div', { class:'actions' }, btn('Download backup', ()=>download(`sci-bowl-backup-${stamp(Date.now())}.json`, backupJson(), 'application/json')), btn('Restore from backup', ()=>pickBackup())));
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
  const url = h('input', { type:'text', value: prefs.manifestUrl, placeholder:'https://raw.githubusercontent.com/you/repo/main/library/manifest.json' });
  const out = h('div', { role:'status' });
  const load = async ()=>{
    savePrefs({ manifestUrl: url.value.trim() });
    if (!prefs.manifestUrl){ fill(out, h('p', { class:'hint err' }, 'Enter the address of a manifest.json file first.')); return; }
    fill(out, h('p', { class:'hint' }, 'Loading…'));
    try {
      const res = await fetch(prefs.manifestUrl, { cache:'no-store' });
      if (!res.ok) throw new Error('the server answered ' + res.status);
      const comps = (await res.json()).competitions || [];
      fill(out, comps.length ? comps.map(c=>h('div', { style:'margin-top:1rem' }, h('div', { class:'actions spread' }, h('b', {}, String(c.name || 'Untitled competition')), (c.sets || []).filter(x=>!haveSet(c, x)).length > 1 && btn('Add all', async (e)=>{
          const b = e.currentTarget; b.disabled = true; let n = 0; const left = c.sets.filter(x=>!haveSet(c, x)).reverse();   // newest shows first, so round 1 ends on top
          try { for (const set of left){ b.textContent = `Adding ${n + 1} of ${left.length}…`; await addSet(c, set); n++; } toast(`${plural(n, 'set')} added.`); } catch(err){ toast('Stopped: ' + err.message); }
          RENDER.home(); })),
        (c.sets || []).map(set=>h('div', { class:'actions spread', style:'padding:.4rem 0;border-bottom:1px solid var(--hairline)' }, h('span', {}, String(set.label || set.file)),
          haveSet(c, set) ? h('span', { class:'hint ok' }, 'Added') : btn('Add', async (e)=>{
            const b = e.currentTarget; b.disabled = true; b.textContent = 'Adding…';
            try { const n = await addSet(c, set); toast(`${plural(n, 'question')} added.`); RENDER.home(); }
            catch(err){ b.disabled = false; b.textContent = 'Add'; toast('Could not add that set: ' + err.message); }
          }))))) : h('p', { class:'hint' }, 'This library has no competitions listed yet.'));
    } catch(err){ fill(out, h('p', { class:'hint err' }, 'Could not load the library: ' + err.message)); }
  };
  const own = ownLibrary();
  if (own && (!prefs.manifestUrl || prefs.manifestUrl === own)){ url.value = own; queueMicrotask(load); }
  return h('section', {}, h('details', { open: !!own }, h('summary', { style:'cursor:pointer;font-weight:700' }, own ? 'Question library' : 'Add from a hosted library'),
    h('div', { style:'margin-top:.9rem' }, own ? [out, h('details', { style:'margin-top:1rem' }, h('summary', { class:'hint', style:'cursor:pointer' }, 'Use a different library'), h('div', { style:'margin-top:.7rem' }, field('Library manifest address', url), btn('Browse library', load)))] : [field('Library manifest address', url), btn('Browse library', load), out])));
}
