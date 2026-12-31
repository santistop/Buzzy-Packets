/* The match. M is plain data so it can be saved after every step, resumed,
   and rolled back by Undo. */
let M = null;
let run = { stopRead: null, timer: null, fullyRead: false, heard: 0, sure: true, remaining: 0, total: 0, warned: false, buzzAt: 0, clockAt: 0, clockTimer: null, peek: false, modWin: null };
let undoStack = [];

function startMatch(title, sets){
  const f = FORMATS[prefs.format], comp = prefs.format !== 'practice';
  const qs = {};
  sets.forEach(s=>[s.tossup, ...s.bonuses].forEach(q=>{ if (q) qs[q.uid] = { ...q, packetId: (S.byUid.get(q.uid) || { p:{} }).p.id }; }));
  const solo = prefs.mode === 'solo';
  M = {
    id: newId(), title, startedAt: Date.now(), solo, qs,
    sets: sets.map(s=>({ t: s.tossup ? s.tossup.uid : null, b: s.bonuses.map(q=>q.uid) })),
    labelA: solo ? 'Me' : prefs.teamAName, labelB: prefs.teamBName,
    rules: { toss: comp ? 5 : prefs.tossSeconds, bonus: comp ? (prefs.format === 'visual' ? 30 : 20) : prefs.bonusSeconds, tossPts: comp ? 4 : prefs.tossPoints, bonusPts: comp ? 10 : prefs.bonusPoints, negPts: comp ? 4 : prefs.negPoints, official: comp || prefs.official, alwaysBonus: prefs.alwaysBonus && (!comp || (!solo && prefs.bossup)), bossup: !solo && prefs.bossup, cues: comp || prefs.cues },
    clock: comp ? { half: 1, left: f[1] * 60, length: f[1] * 60, rest: f[2] * 60, paused: false, over: false, atBreak: false } : null,
    setIdx: 0, bonusIdx: 0, stage: '', scoreA: 0, scoreB: 0, gift: 0,
    phase: 'idle', buzzedTeam: null, bonusTeam: null, locked: [], pending: null, answerShown: false, log: []
  };
  undoStack = [];
  enterMatch();
  enterSet();
}
function enterMatch(){
  go('match');
  $('panelA').className = 'scorecard ' + (M.solo ? 'solo-lamp' : 'tc0'); $('nameA').textContent = M.solo ? 'Score' : M.labelA; $('nameB').textContent = M.labelB; $('panelB').hidden = M.solo;
  $('clock').hidden = !M.clock;
  clearInterval(run.clockTimer); run.clockAt = performance.now();
  if (M.clock) run.clockTimer = setInterval(tickClock, 250);
}
function resumeMatch(m){
  M = m; undoStack = []; enterMatch();
  const e = entry();
  if (M.clock && M.clock.atBreak){ showBreak(); return; }
  if (e && !e.closed && !e.attempts.length){ M.log.pop(); loadQuestion(); return; }
  if (!e){ loadQuestion(); return; }
  drawQuestion(); drawTimer(0, 1); reveal(true);
}
async function finishSaved(m){ M = m; undoStack = []; endMatch(); }

const entry = ()=> M.log[M.log.length - 1];
const cur = ()=>{ const s = M.sets[M.setIdx]; return s ? M.qs[M.stage === 'bonus' ? s.b[M.bonusIdx] : s.t] : null; };
const isOpen = ()=> M.stage === 'toss' || !!M.rules.bossup;   // both teams may buzz
const other = (t)=> t === 'A' ? 'B' : 'A';
const label = (t)=> t === 'A' ? M.labelA : M.labelB;
const persist = ()=>{ if (M) dbPut('misc', { key:'live', m: JSON.parse(JSON.stringify(M)) }); };

/* ---------- moving through the match ---------- */
function enterSet(){
  if (M.setIdx >= M.sets.length){ endMatch(); return; }
  M.stage = M.sets[M.setIdx].t ? 'toss' : 'bonus'; M.bonusIdx = 0; M.bonusTeam = M.solo && M.stage === 'bonus' ? 'A' : null;
  loadQuestion();
}
function nextSet(){
  M.setIdx++;
  if (M.clock && M.clock.over && M.setIdx < M.sets.length){
    if (M.clock.half === 1){ M.clock.atBreak = true; M.clock.restLeft = M.clock.rest; showBreak(); return; }
    endMatch(); return;
  }
  enterSet();
}
function loadQuestion(){
  halt();
  const q = cur();
  Object.assign(M, { phase:'idle', buzzedTeam: null, locked: [], pending: null, answerShown: false });
  M.log.push({ uid: q.uid, setIdx: M.setIdx, attempts: [], closed: false });
  run.peek = false;
  drawQuestion(); setTimer(q.kind === 'BONUS' ? M.rules.bonus : M.rules.toss); drawTimer(run.remaining, run.total);
  persist(); drawControls();
  if (prefs.autoRead) startReading();
}
function advance(){   // from a revealed answer
  if (M.phase !== 'revealed') return;
  const set = M.sets[M.setIdx];
  if (M.stage === 'toss'){
    if (set.b.length && (M.bonusTeam || M.rules.alwaysBonus)){ M.stage = 'bonus'; M.bonusIdx = 0; if (M.solo) M.bonusTeam = 'A'; if (M.rules.bossup) M.bonusTeam = null; loadQuestion(); }
    else nextSet();
  } else if (++M.bonusIdx < set.b.length) loadQuestion(); else nextSet();
}

/* ---------- reading and timing ---------- */
function halt(){ if (run.stopRead){ run.stopRead(); run.stopRead = null; } stopSpeech(); clearInterval(run.timer); run.timer = null; }
function setTimer(sec){ run.total = run.remaining = sec; run.warned = false; }
function startReading(){
  const q = cur();
  halt();
  M.phase = 'reading'; M.answerShown = false; $('answerBox').hidden = true;
  Object.assign(run, { fullyRead: false, heard: 0, sure: true });
  setTimer(q.kind === 'BONUS' ? M.rules.bonus : M.rules.toss); drawTimer(run.remaining, run.total);
  renderWords($('qtext'), q.question, true); $('stage').scrollTop = 0;
  drawControls();
  let live = true, stopInner = null, gap = null;
  run.stopRead = ()=>{ live = false; clearTimeout(gap); if (stopInner) stopInner(); };
  const intro = [q.kind === 'BONUS' ? M.rules.bossup ? 'Boss up' : 'Bonus' : 'Toss-up', q.category, q.type].filter(Boolean).join(', ');
  say(intro, { onDone: ()=>{ if (!live) return; gap = setTimeout(()=>{
    if (!live) return;
    stopInner = readAloud(q.question, $('qtext'), {
      onProgress: (n, sure)=>{ run.heard = n; run.sure = sure; },
      onRead: ()=>{ run.fullyRead = true; },
      onDone: ()=>{ if (!live) return; run.stopRead = null; M.phase = 'live'; drawControls(); startTimer(); }
    });
  }, 250); } });
}
function startTimer(){
  clearInterval(run.timer);
  let at = performance.now();
  run.timer = setInterval(()=>{
    const now = performance.now(); run.remaining -= (now - at) / 1000; at = now;
    if (M.rules.cues && cur().kind === 'BONUS' && run.total >= 10 && run.remaining <= 5 && run.remaining > 0 && !run.warned){ run.warned = true; say('Five seconds'); }
    if (run.remaining > 0){ drawTimer(run.remaining, run.total); return; }
    run.remaining = 0; clearInterval(run.timer); drawTimer(0, run.total); playSound('time');
    if (M.rules.cues) say('Time', { onDone: ()=>{ if (M && M.phase === 'live') reveal(); } }); else reveal();
  }, 100);
}
function drawTimer(r, t){
  const low = r <= Math.min(5, t * 0.4) && r < t;
  $('timerNum').textContent = Math.ceil(r); $('timerNum').classList.toggle('low', low);
  $('timerFill').style.width = (t ? Math.max(0, r / t * 100) : 0) + '%'; $('timerFill').classList.toggle('low', low);
}

/* ---------- game clock ---------- */
const mmss = (s)=> `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2,'0')}`;
function tickClock(){
  const now = performance.now(), dt = (now - run.clockAt) / 1000; run.clockAt = now;
  if (!M || !M.clock) return;
  const c = M.clock;
  if (c.atBreak){ c.restLeft = Math.max(0, c.restLeft - dt); const el = $('breakLeft'); if (el) el.textContent = c.restLeft ? mmss(c.restLeft) : 'Break over'; return; }
  if (!c.paused && !c.over){ c.left -= dt; if (c.left <= 0){ c.left = 0; c.over = true; announce('Time. This question will be finished.'); } }
  fill($('clock'), h('span', { class: c.over ? 'err' : '' }, c.over ? `Half ${c.half}: last question` : `Half ${c.half}  ${mmss(c.left)}`));
  if (!c.over) $('clock').append(btn(c.paused ? 'Resume' : 'Pause', (e)=>{ c.paused = !c.paused; e.target.blur(); }));
}
function showBreak(){
  halt(); M.phase = 'break'; persist(); drawBuzzers();
  const ov = h('div', { class:'halftime' }, h('h1', {}, 'Halftime'), !M.solo && h('p', { class:'num' }, `${M.labelA} ${M.scoreA}, ${M.labelB} ${M.scoreB}`), h('div', { class:'timer-num', id:'breakLeft' }, mmss(M.clock.restLeft)),
    btn('Start second half', ()=>{ ov.remove(); Object.assign(M.clock, { half: 2, left: M.clock.length, over: false, atBreak: false }); run.clockAt = performance.now(); enterSet(); }, 'primary'));
  $('screen-match').style.position = 'relative'; $('screen-match').append(ov);
}

/* ---------- buzzing and judging ---------- */
// On a bonus only the team that earned it may answer (either, if nobody did).
function canBuzz(team){
  if (!M || (M.phase !== 'reading' && M.phase !== 'live') || M.locked.includes(team) || (M.solo && team === 'B')) return false;
  return isOpen() || !M.bonusTeam || M.bonusTeam === team;
}
function buzz(team, player){
  if (!canBuzz(team)) return false;
  const q = cur(), interrupted = M.phase === 'reading' && !run.fullyRead;
  M.pending = { team, player: player || '', interrupted, heard: run.heard, sure: run.sure, total: wordsOf(q.question).length, seconds: interrupted ? null : Math.max(0, run.total - run.remaining) };
  halt(); playSound('buzz', team === 'B' ? 1 : 0);
  M.phase = 'buzzed'; M.buzzedTeam = team; M.answerShown = false; run.buzzAt = performance.now(); run.peek = false;
  announce((player || label(team)) + ' buzzed in');
  drawFlag(); drawControls();
  return true;
}
function drawFlag(){
  const f = $('buzzFlag'), t = M.buzzedTeam, on = M.phase === 'buzzed' && !(M.solo);
  f.hidden = !on;
  if (on) f.textContent = !isOpen() ? `${label(t)} answering` : `${M.pending.player ? M.pending.player + ', ' : ''}${label(t)}`;
  $('playArea').className = 'livemain' + (M.phase === 'buzzed' ? ' flood ' + (M.solo ? 'solo-lamp' : t === 'B' ? 'tc1' : 'tc0') : '');   // the lamp
}
function remember(){
  undoStack.push(JSON.stringify({ ...M, qs: undefined, sets: undefined, clock: undefined, _t: run.remaining, _tt: run.total }));
  if (undoStack.length > 30) undoStack.shift();
}
function judge(correct){
  if (M.phase !== 'buzzed' || (M.solo && !M.answerShown)) return;
  remember();
  const q = cur(), a = M.pending, team = a.team, toss = q.kind !== 'BONUS';
  a.outcome = correct ? 'correct' : toss && a.interrupted ? 'neg' : 'wrong';
  entry().attempts.push(a); M.pending = null;
  playSound(correct ? 'correct' : 'wrong');
  if (correct){
    M[team === 'A' ? 'scoreA' : 'scoreB'] += toss ? M.rules.tossPts : M.rules.bossup ? BOSSUP_POINTS : M.rules.bonusPts;
    if (toss) M.bonusTeam = team;
    reveal(); return;
  }
  // Rules 6-2 and 6-3: every wrong interrupt gives the other side points,
  // including one made while the question is being re-read.
  if (a.outcome === 'neg' && M.rules.official){ if (M.solo) M.gift += M.rules.negPts; else M[team === 'A' ? 'scoreB' : 'scoreA'] += M.rules.negPts; }
  M.locked.push(team);
  if (!isOpen() || M.solo || M.locked.length > 1){ reveal(); return; }
  M.buzzedTeam = null; persist();
  if (a.interrupted) startReading();      // re-read in full for the other team
  else { M.phase = 'live'; run.remaining = Math.max(toss ? 1 : 3, run.remaining); drawControls(); startTimer(); }
  drawFlag();
}
function undo(){
  if (!undoStack.length) return;
  halt();
  const s = JSON.parse(undoStack.pop());
  run.remaining = s._t; run.total = s._tt; delete s._t; delete s._tt;
  Object.assign(M, s);                   // back to the moment before the judgment
  drawQuestion(); drawTimer(run.remaining, run.total); drawFlag();
  if (M.answerShown) showAnswer(true);
  persist();
  if (M.phase !== 'buzzed'){ startReading(); return; }   // "No answer" was undone, so ask it again
  drawControls(); toast('Judgment undone. Judge it again.');
}
function showAnswer(quiet){
  const q = cur(), box = $('answerBox');
  box.hidden = false; fill(box, h('b', {}, 'Answer: '), h('span', { rich: q.answer }));
  if (!quiet && prefs.autoRead && !M.answerShown){ stopSpeech(); say(spokenText(q.answer)); }
  M.answerShown = true;
  setTimeout(()=>box.scrollIntoView({ block:'nearest' }), 0);
}
function reveal(quiet){
  const said = M.answerShown;
  halt();
  M.phase = 'revealed'; entry().closed = true;
  document.querySelectorAll('#qtext .word').forEach(w=>w.classList.remove('pending','active'));
  showAnswer(quiet || said); drawFlag(); drawTyped(); persist(); drawControls();
}
function drawTyped(){
  const box = $('typedBox'), a = entry() && entry().attempts.find(x=>x.team === 'A' && x.outcome !== 'correct');
  box.hidden = !(M.phase === 'revealed' && M.solo && prefs.askTyped && a);
  if (box.hidden) return;
  const i = h('input', { type:'text', id:'typedInput', value: a.typed || '', maxlength: 300, placeholder:'Optional. Goes into your report.', oninput: (e)=>{ a.typed = e.target.value; }, onchange: persist,
    onkeydown: (e)=>{ if (e.key === 'Enter'){ e.preventDefault(); e.stopPropagation(); i.blur(); persist(); advance(); } } });
  fill(box, h('label', { for:'typedInput' }, 'What did you answer? (T)'), i);
}

/* ---------- drawing ---------- */
function drawQuestion(){
  const q = cur();
  $('progLabel').textContent = `${M.setIdx + 1} of ${M.sets.length}`;
  $('buzzFlag').hidden = true; $('answerBox').hidden = true; $('typedBox').hidden = true;
  renderWords($('qtext'), q.question, false); $('stage').scrollTop = 0;
  drawMeta(); drawFlag();
}
function drawMeta(){
  const q = cur(), on = markOf(q.uid).flagged;
  const bonusFor = M.stage === 'bonus' && M.rules.bossup ? ', bossup for both teams' : M.stage === 'bonus' && !M.solo && M.bonusTeam ? ` for ${label(M.bonusTeam)}` : '';
  fill($('stageMeta'), kindBadge(q), h('span', {}, topicLine({ ...q, subtopic:'' }) + bonusFor), h('span', { class:'push' }),
    btn([icon('flag'), on ? 'Flagged' : 'Flag'], (e)=>{ e.currentTarget.blur(); toggleFlag(); }, 'mini ' + (on ? 'on' : 'quiet')),
    !M.solo && btn('Moderator window', openModWindow, 'mini quiet'),
    btn('End match', ()=>confirmBox('End this match?', 'Your results so far will be saved.', 'End match', endMatch), 'mini quiet'));
}
function toggleFlag(){ const q = cur(); setMark(q.uid, { flagged: !markOf(q.uid).flagged }); drawMeta(); }

// What can be done right now. Used by the buttons, the keyboard and the moderator window.
function actionsNow(){
  const p = M.phase, out = [];
  const add = (label, key, cls, fn, on = true)=> out.push({ label, key, cls, fn, on });
  if (p === 'idle') add('Read question', 'Space', 'primary', startReading);
  else if (p === 'reading' || p === 'live'){
    if (!isOpen()){
      if (M.solo || M.bonusTeam) add('Answer given', 'Space', 'primary', ()=>buzz(M.bonusTeam || 'A'));
      else { add(M.labelA + ' answers', '←', 'buzz-btn ' + (M.solo ? 'solo-lamp' : 'tc0'), ()=>buzz('A')); add(M.labelB + ' answers', '→', 'buzz-btn tc1', ()=>buzz('B')); }
    } else if (M.solo) add('Buzz', 'Space', 'buzz-btn ' + (M.solo ? 'solo-lamp' : 'tc0'), ()=>buzz('A'));
    else { add(M.labelA, '←', 'buzz-btn ' + (M.solo ? 'solo-lamp' : 'tc0'), ()=>buzz('A'), canBuzz('A')); add(M.labelB, '→', 'buzz-btn tc1', ()=>buzz('B'), canBuzz('B')); }
    add('No answer', 'N', 'quiet', ()=>{ remember(); reveal(); });
  } else if (p === 'buzzed'){
    if (M.solo && !M.answerShown) add('Show answer', 'Space', 'primary', ()=>{ showAnswer(); drawControls(); });
    else {
      add('Correct', 'C', 'good', ()=>judge(true)); add('Wrong', 'X', 'bad', ()=>judge(false));
      if (!M.solo) add(run.peek ? 'Hide answer' : 'Peek at answer', 'P', 'quiet', ()=>{ run.peek = !run.peek; drawControls(); });
    }
  } else if (p === 'revealed'){
    const set = M.sets[M.setIdx], bonus = M.stage === 'toss' && set.b.length && (M.bonusTeam || M.rules.alwaysBonus);
    add(bonus ? 'Go to bonus' : M.setIdx >= M.sets.length - 1 && (M.stage === 'toss' || M.bonusIdx >= set.b.length - 1) ? 'See results' : 'Next question', 'Space', 'primary', advance);
  }
  if (undoStack.length && (p === 'revealed' || p === 'idle' || p === 'reading' || p === 'live')) add('Undo', 'U', 'quiet', undo);
  return out;
}
function drawControls(){
  $('scoreA').textContent = M.scoreA; $('scoreB').textContent = M.scoreB;
  const acts = actionsNow();
  fill($('controls'),
    run.peek && M.phase === 'buzzed' && h('div', { class:'peek' }, h('b', {}, 'Answer: '), h('span', { rich: cur().answer })),
    acts.map(a=>h('button', { type:'button', class: a.cls, disabled: !a.on, onclick: a.fn }, a.label, h('kbd', {}, a.key))),
    h('p', { class:'hint keys' }, M.solo ? 'Space or ← buzzes. F flags the question.' : `← buzzes ${M.labelA}, → buzzes ${M.labelB}. F flags the question.`));
  drawModWindow(); drawBuzzers();
}

/* A second window for whoever is judging, so the shared screen never shows the
   answer while the other team can still play. */
function openModWindow(){
  run.modWin = window.open('', 'scibowl-moderator', 'width=460,height=560');
  if (!run.modWin){ toast('The browser blocked the window. Allow pop-ups for this page, or use Peek at answer.'); return; }
  const d = run.modWin.document;
  d.title = 'Moderator'; d.body.replaceChildren();
  const st = d.createElement('style');
  st.textContent = 'body{font:17px/1.5 system-ui,sans-serif;margin:1.2rem;background:#14171A;color:#EDEFF1}p{white-space:pre-wrap}.a{color:#59C97A;font-weight:600}button{font:inherit;font-weight:600;padding:.7rem 1.1rem;margin:.2rem .4rem .2rem 0;border-radius:6px;border:1px solid #59626B;background:#262B32;color:inherit;cursor:pointer}button:disabled{opacity:.4}';
  d.head.append(st);
  const box = d.createElement('div'); box.id = 'mod'; d.body.append(box);
  drawModWindow();
}
function drawModWindow(){
  const w = run.modWin;
  if (!w || w.closed) return;
  const box = w.document.getElementById('mod'); if (!box) return;
  const q = cur();
  fill(box, h('div', {}, `${q.kind === 'BONUS' ? 'Bonus' : 'Toss-up'}, ${topicLine(q)}`), h('p', { rich: q.question }), h('p', { class:'a', rich:'Answer: ' + q.answer }),
    M.phase === 'buzzed' && h('p', {}, `${label(M.buzzedTeam)} is answering`),
    actionsNow().filter(a=>a.key !== 'P').map(a=>h('button', { type:'button', disabled: !a.on, onclick: a.fn }, a.label)));
}

/* ---------- keyboard ---------- */
// After a mouse or touch click, let go of the button so Space goes back to the match.
$('screen-match').addEventListener('click', (e)=>{ if (e.detail > 0 && document.activeElement && document.activeElement.tagName === 'BUTTON') document.activeElement.blur(); });
document.addEventListener('keydown', (e)=>{
  if (currentScreen !== 'match' || !M || M.phase === 'break') return;
  if (e.ctrlKey || e.metaKey || e.altKey || typing(e) || document.querySelector('dialog[open]')) return;
  const onButton = e.target.tagName === 'BUTTON' && e.target.matches(':focus-visible');
  const space = e.code === 'Space' || e.key === 'Enter';
  if (space && onButton) return;          // someone tabbing through buttons presses the one they're on
  if (space || e.key === 'ArrowLeft' || e.key === 'ArrowRight') e.preventDefault();
  if (e.repeat) return;                   // holding a key counts once
  const k = e.key.toLowerCase();
  if (k === 'f'){ toggleFlag(); return; }
  if (k === 't' && !$('typedBox').hidden){ e.preventDefault(); $('typedInput').focus(); return; }
  if (e.key === 'ArrowLeft' && canBuzz('A')){ buzz('A'); return; }
  if (e.key === 'ArrowRight' && canBuzz('B')){ buzz('B'); return; }
  const want = space ? 'Space' : k.length === 1 ? k.toUpperCase() : null;
  // a double tap on the buzzer must not also reveal the answer
  if (space && M.phase === 'buzzed' && performance.now() - run.buzzAt < 300) return;
  const act = actionsNow().find(a=>a.key === want && a.on);
  if (act) act.fn();
});

/* ---------- finishing ---------- */
async function endMatch(){
  halt(); clearInterval(run.clockTimer);
  if (run.modWin && !run.modWin.closed) run.modWin.close();
  document.querySelectorAll('.halftime').forEach(x=>x.remove());
  M.phase = 'ended';
  if (entry() && entry().attempts.length) entry().closed = true;   // a neg counts even if the re-read never finished
  const m = M;
  const rows = [];
  m.log.filter(e=>e.closed).forEach(e=>{
    const q = m.qs[e.uid], base = { sessionId: m.id, mode:'match' };
    e.attempts.forEach(a=>rows.push(attemptFrom(q, q.packetId, { ...base, who: m.solo ? 'Me' : a.player || label(a.team), outcome: a.outcome, interrupted: a.interrupted, heard: a.heard, total: a.total, sure: a.sure, seconds: a.seconds, typed: a.typed || '' })));
    if (m.solo && !e.attempts.length) rows.push(attemptFrom(q, q.packetId, { ...base, outcome:'none' }));
  });
  dbDel('misc', 'live');
  if (rows.length || m.log.some(e=>e.closed)){
    const session = { id: m.id, at: m.startedAt, m: JSON.parse(JSON.stringify(m)) };
    S.sessions.unshift(session); dbPut('sessions', session); recordAttempts(rows);
  }
  go('end', m); drawBuzzers();
}
// Teams with scores, for new matches and ones saved before teams could be added.
const teamsOf = (m)=> m.teams || (m.solo || m.practice ? [{ id:'A', name: m.labelA, score: m.scoreA }] : [{ id:'A', name: m.labelA, score: m.scoreA }, { id:'B', name: m.labelB, score: m.scoreB }]);
const teamNameIn = (m, id)=> (teamsOf(m).find(t=>t.id === id) || {}).name || '';
RENDER.end = function(m){
  const teamOnly = m.practice, room = m.online && ON;
  const done = m.log.filter(e=>e.closed);
  const missed = done.filter(e=>!e.attempts.some(a=>a.outcome === 'correct' && (!m.solo || a.team === 'A') && (!m.online || !m.mePid || a.pid === m.mePid || !e.attempts.some(x=>x.pid === m.mePid)))).map(e=>e.uid);
  const mine = done.map(e=>({ q: m.qs[e.uid], o: m.solo ? (e.attempts[0] ? e.attempts[0].outcome : 'none') : e.attempts.some(a=>a.outcome === 'correct') ? 'correct' : 'none' }));
  const by = new Map(); mine.forEach(({ q, o })=>{ const t = by.get(q.category) || { n:0, c:0, g:0 }; t.n++; if (o === 'correct') t.c++; if (o === 'neg') t.g++; by.set(q.category, t); });
  const flagged = done.map(e=>m.qs[e.uid]).filter(q=>markOf(q.uid).flagged);
  const negs = done.flatMap(e=>e.attempts).filter(a=>a.outcome === 'neg').length;
  fill($('screen-end'), h('div', { class:'page' }, h('h1', {}, 'Results: ' + m.title),
    h('div', { class:'final' }, teamsOf(m).map((t, i)=>({ ...t, i })).sort((a, b)=>b.score - a.score).map(t=>h('div', { class: m.solo ? 'solo-lamp' : 'tc' + t.i % 8 }, h('b', {}, t.score), m.solo ? 'points' : t.name + (t.gone ? ' (deleted)' : '')))),
    h('p', { class:'hint' }, `${mine.filter(x=>x.o === 'correct').length} of ${done.length} correct, ${plural(negs, 'neg')}` + (m.gift ? `. Negs would have given an opponent ${m.gift} points.` : '.')),
    h('div', { class:'actions', style:'margin-top:1.4rem' },
      btn('Download results', ()=>downloadReport(m), room ? '' : 'primary', { disabled: !done.length }),
      missed.length > 0 && btn(`Replay ${plural(missed.length, 'missed question')}`, ()=>go('setup', { title:'Missed from ' + m.title, uids: missed.filter(u=>S.byUid.has(u)) })),
      room && btn('Back to the room', ()=>go('room'), 'primary'),
      m.keepAs && !S.packets.some(p=>p.id === m.keepAs) && btn('Save questions to my packets', (e)=>{ keepOnline(m); e.currentTarget.remove(); }),
      !m.online && btn('Play again', ()=>startMatch(m.title, m.sets.map(s=>({ tossup: s.t ? m.qs[s.t] : null, bonuses: s.b.map(u=>m.qs[u]) })))),
      btn('Back to packets', ()=>go('home'), 'quiet')),
    h('p', { class:'hint', style:'margin-top:.8rem' }, 'Attach the results file to the Claude chat that wrote the packet for an overview of strengths and weaknesses.'),
    by.size > 0 && h('section', {}, h('h2', {}, m.solo ? 'By topic' : teamOnly ? 'Answered by the team, by topic' : 'Answered by any team, by topic'), topicTable([...by].map(([k, t])=>({ name: k, n: t.n, c: t.c, negs: t.g })))),
    m.online && playerTable(m),
    flagged.length > 0 && h('section', {}, h('h2', {}, `Flagged questions (${flagged.length})`), flagged.map(q=>h('div', { class:'result' }, h('div', { class:'actions' }, kindBadge(q), h('span', { class:'hint' }, topicLine(q))), h('p', { rich: q.question, style:'white-space:pre-wrap' }), h('p', { class:'ok', rich:'Answer: ' + q.answer }))))));
};
// Questions from someone else's packet, kept so misses can come back for review.
function keepOnline(m){
  const qs = Object.values(m.qs).filter(q=>q.question).map(({ packetId, ...q })=>({ ...q, page: null }));
  const p = { id: m.keepAs, name: `Online: ${m.title}`, competition:'', round:'', source:'Online match', addedAt: Date.now(), questions: qs };
  S.packets.unshift(p); savePacket(p); toast(`${plural(qs.length, 'question')} saved to Packets.`);
}
function playerStats(m){
  const t = new Map(); m.log.filter(e=>e.closed).forEach(e=>e.attempts.forEach(a=>{ const k = a.team + a.player, r = t.get(k) || { name: a.player, team: a.team, tc:0, neg:0, tw:0, bc:0, bw:0 }; const bonus = m.qs[e.uid].kind === 'BONUS'; if (bonus) r[a.outcome === 'correct' ? 'bc' : 'bw']++; else r[{ correct:'tc', neg:'neg', wrong:'tw' }[a.outcome]]++; t.set(k, r); }));
  return [...t.values()].sort((a, b)=>a.team.localeCompare(b.team) || b.tc - a.tc);
}
function playerTable(m){
  const rows = playerStats(m); if (!rows.length) return null;
  return h('section', {}, h('h2', {}, 'By player'), h('div', { class:'tablewrap' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Player'), !m.practice && h('th', {}, 'Team'), ...['Toss-ups right','Negs','Toss-ups wrong','Bonuses given right','Bonuses given wrong'].map(x=>h('th', { class:'r' }, x)))),
    h('tbody', {}, rows.map(r=>h('tr', {}, h('td', {}, r.name), !m.practice && h('td', {}, teamNameIn(m, r.team)), ...[r.tc, r.neg, r.tw, r.bc, r.bw].map(x=>h('td', { class:'r' }, x))))))));
}
function topicTable(rows){
  return h('div', { class:'tablewrap' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Topic'), h('th', {}, 'Accuracy'), h('th', { class:'r' }, 'Correct'), h('th', { class:'r' }, 'Negs'))),
    h('tbody', {}, rows.sort((a,b)=>a.c/a.n - b.c/b.n).map(r=>h('tr', {}, h('td', {}, r.name), h('td', {}, h('div', { class:'bar' }, h('i', { style:`width:${r.c/r.n*100}%` }))), h('td', { class:'r' }, `${r.c}/${r.n} (${Math.round(r.c/r.n*100)}%)`), h('td', { class:'r' }, r.negs || 0))))));
}
