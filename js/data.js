/* Everything the app remembers, kept in memory and mirrored to storage. */
const S = { packets: [], attempts: [], sessions: [], cards: new Map(), marks: new Map(), byUid: new Map(), last: new Map() };
const STEPS = [1, 3, 7, 21];             // days until a missed question comes back
const DAY = 86400000;
const newId = ()=> Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

async function loadAll(){
  const [p, a, s, c, m] = await Promise.all(['packets','attempts','sessions','cards','marks'].map(dbAll));
  S.packets = p.sort((x,y)=>y.addedAt - x.addedAt); S.attempts = a.sort((x,y)=>x.at - y.at); S.sessions = s.sort((x,y)=>y.at - x.at);
  S.cards = new Map(c.map(x=>[x.uid, x])); S.marks = new Map(m.map(x=>[x.uid, x]));
  reindex();
}
function reindex(){
  S.byUid.clear(); S.packets.forEach(p=>p.questions.forEach(q=>S.byUid.set(q.uid, { q, p })));
  S.last.clear(); S.attempts.forEach(a=>{ if (a.who === 'Me') S.last.set(a.uid, a.outcome); });
}
const packetName = (p)=> p.name || [p.competition, p.round].filter(Boolean).join(', ') || String(p.source || 'Untitled packet').replace(/\.(pdf|json)$/i, '');
// '' (not tried) | 'correct' | 'miss'
const statusOf = (uid)=>{ const o = S.last.get(uid); return !o ? '' : o === 'correct' ? 'correct' : 'miss'; };

/* ---------- packets ---------- */
async function addPacket(meta, questions, pdfBytes){
  const id = meta.id && /^[\w-]{4,40}$/.test(meta.id) ? meta.id : hashId(questions.map(q=>q.kind + q.n + q.question).join('\n'));
  const old = S.packets.find(p=>p.id === id);
  if (old) return { packet: old, already: true };
  const packet = { id, name:'', competition: meta.competition || '', round: meta.round || '', source: meta.source || '', addedAt: Date.now(), questions: assignIds(id, questions) };
  S.packets.unshift(packet); reindex();
  await dbPut('packets', packet);
  if (pdfBytes) await dbPut('pdfs', { id, blob: new Blob([pdfBytes], { type:'application/pdf' }) });
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(()=>{});
  return { packet, already: false };
}
const savePacket = (p)=>{ reindex(); return dbPut('packets', p); };
async function removePacket(p){
  S.packets = S.packets.filter(x=>x !== p);
  p.questions.forEach(q=>{ if (S.cards.delete(q.uid)) dbDel('cards', q.uid); });
  reindex(); await dbDel('packets', p.id); await dbDel('pdfs', p.id);
}
function packetJson(p){
  return JSON.stringify({ format: PACKET_FORMAT, version: PACKET_VERSION,
    meta: { id: p.id, competition: p.competition, round: p.round, source: p.source, exportedAt: new Date().toISOString() },
    questions: p.questions }, null, 2);
}

/* ---------- flags and notes ---------- */
const markOf = (uid)=> S.marks.get(uid) || { uid, flagged: false, note: '' };
function setMark(uid, patch){
  const m = { ...markOf(uid), ...patch };
  if (!m.flagged && !m.note){ S.marks.delete(uid); dbDel('marks', uid); } else { S.marks.set(uid, m); dbPut('marks', m); }
}

/* ---------- results and review schedule ---------- */
function recordAttempts(list){
  list.forEach(a=>{ a.id = newId(); S.attempts.push(a); if (a.who === 'Me'){ S.last.set(a.uid, a.outcome); schedule(a.uid, a.outcome === 'correct', a.at); } });
  return dbPutAll('attempts', list);
}
// A miss comes back after 1 day; each correct answer when due moves it to 3, 7,
// then 21 days, after which it leaves the queue.
function schedule(uid, correct, at){
  let c = S.cards.get(uid);
  if (!correct) c = { uid, step: 0, due: at + STEPS[0] * DAY };
  else if (c && c.due <= at + DAY / 2){
    const step = c.step + 1;
    if (step >= STEPS.length){ S.cards.delete(uid); dbDel('cards', uid); return; }
    c = { uid, step, due: at + STEPS[step] * DAY };
  } else return;
  S.cards.set(uid, c); dbPut('cards', c);
}
function endOfToday(){ const d = new Date(); d.setHours(23,59,59,999); return d.getTime(); }
const dueList = ()=> [...S.cards.values()].filter(c=>c.due <= endOfToday() && S.byUid.has(c.uid)).sort((a,b)=>a.due - b.due).map(c=>c.uid);

function attemptFrom(q, packetId, extra){
  return { at: Date.now(), who:'Me', uid: q.uid, packetId, kind: q.kind, category: q.category, subtopic: q.subtopic || '', type: q.type || '', ...extra };
}
// Weighted random pick that favors topics, question types and questions being missed.
function weakPicks(count){
  const tally = new Map();
  const keys = (x)=> [x.category + '|' + x.kind, x.category + '|' + (x.subtopic || '-') + '|' + x.kind];
  S.attempts.filter(a=>a.who === 'Me').forEach(a=>keys(a).forEach(k=>{ const t = tally.get(k) || [0,0]; t[1]++; if (a.outcome !== 'correct') t[0]++; tally.set(k, t); }));
  const rate = (k)=>{ const [miss, n] = tally.get(k) || [0,0]; return (miss + 1) / (n + 2); };
  const pool = [...S.byUid.values()].filter(({ q })=>q.answer).map(({ q })=>{
    const [topic, sub] = keys(q);
    const r = tally.has(sub) ? (rate(sub) * 2 + rate(topic)) / 3 : rate(topic);
    const st = statusOf(q.uid);
    return { uid: q.uid, w: r * r * (st === 'miss' ? 2 : st === 'correct' ? 0.25 : 1) };
  });
  const out = [];
  while (out.length < count && pool.length){
    let r = Math.random() * pool.reduce((s, x)=>s + x.w, 0), i = 0;
    while (i < pool.length - 1 && (r -= pool[i].w) > 0) i++;
    out.push(pool.splice(i, 1)[0].uid);
  }
  return out;
}

/* ---------- backup ---------- */
function backupJson(){
  return JSON.stringify({ format:'scibowl-backup', version:1, at: new Date().toISOString(), packets: S.packets, attempts: S.attempts, sessions: S.sessions, cards: [...S.cards.values()], marks: [...S.marks.values()] });
}
async function restoreBackup(data){
  if (!data || data.format !== 'scibowl-backup') throw new Error('This is not a backup file from this app.');
  const arr = (x)=> Array.isArray(x) ? x.filter(v=>v && typeof v === 'object') : [];
  const packets = arr(data.packets).filter(p=>Array.isArray(p.questions) && typeof p.id === 'string').map(p=>{
    const { questions } = readPacketJson({ questions: p.questions });
    return { id: p.id, name: String(p.name || ''), competition: String(p.competition || ''), round: String(p.round || ''), source: String(p.source || ''), addedAt: +p.addedAt || Date.now(), questions: assignIds(p.id, questions) };
  });
  await dbPutAll('packets', packets);
  await dbPutAll('attempts', arr(data.attempts).filter(x=>x.id && x.uid));
  await dbPutAll('sessions', arr(data.sessions).filter(x=>x.id && x.m));
  await dbPutAll('cards', arr(data.cards).filter(x=>x.uid && x.due));
  await dbPutAll('marks', arr(data.marks).filter(x=>x.uid));
  await loadAll();
  return packets.length;
}
