/* The referee for online play. It runs in the host's browser, knows nothing
   about screens or networking, and sends each player only what they may see:
   question text as it is read, and answers only once a question is finished. */
const ROOM_PROTOCOL = 3;
const MAX_TEAMS = 8;

// A question as spoken pieces: { text, spoken, map, gap }.
function liveSegments(text){
  const words = wordsOf(text), out = [];
  let from = 0, gap = 0, letter = null;
  buildReadingQueue(text).forEach(it=>{
    if (it.pause){ gap = Math.max(gap, it.pause); return; }
    if (/^[wxyz]$/.test(it.spoken) && /^[WXYZ]\)$/.test(words[it.last].text)){ letter = it; return; }
    const lead = letter ? letter.spoken + ', ' : '';
    const map = it.map.map(m=>({ at: m.at + lead.length, word: m.word - from }));
    if (letter) map.unshift({ at: 0, word: letter.last - from });
    const end = it.last + 1 < words.length ? words[it.last + 1].start : text.length;
    out.push({ text: text.slice(words[from].start, end), spoken: lead + it.spoken, map, gap: letter ? 300 : gap });
    from = it.last + 1; gap = 0; letter = null;
  });
  return out;
}

class Referee {
  constructor({ code, hostId, send, onSave }){
    this.send = send; this.onSave = onSave || (()=>{}); this.timers = {}; this.ends = {};
    this.R = { code, hostId, teams: [{ id:'A', name:'Team 1' }], made: 1, players: {}, captains: {},
      cfg: { answers:'typed', typeSecs: 10, rate: 1, keepGoing: true, everyBonus: true, bossup: false, format:'practice', toss: 5, bonus: 20, tossPts: 4, bonusPts: 10, negPts: 4 }, phase:'lobby', m: null };
    this.waiting = null; this.pool = null; this.snaps = [];
  }
  /* ---------- timers ---------- */
  later(name, ms, fn){ this.cancel(name); this.ends[name] = Date.now() + ms; this.timers[name] = setTimeout(()=>{ delete this.timers[name]; delete this.ends[name]; fn(); }, ms); }
  cancel(name){ clearTimeout(this.timers[name]); delete this.timers[name]; delete this.ends[name]; }
  cancelPlay(){ ['seg','cap','clock5','answer','pool','flush'].forEach(n=>this.cancel(n)); this.waiting = null; this.pool = null; }
  destroy(){ Object.keys(this.timers).forEach(n=>this.cancel(n)); clearInterval(this.ticker); }

  /* ---------- people ---------- */
  list(){ return Object.values(this.R.players); }
  team(t){ return this.list().filter(p=>p.seat === t); }
  // One team is a practice; two or more is a scrimmage.
  get practice(){ return this.R.teams.length === 1; }
  isTeam(id){ return this.R.teams.some(t=>t.id === id); }
  teamName(id){ const t = this.R.teams.find(x=>x.id === id) || ((this.R.m && this.R.m.teams) || []).find(x=>x.id === id); return t ? t.name : ''; }
  playing(p){ return !!p && p.online && !p.bench && this.isTeam(p.seat); }
  // The host is the moderator. Seat 'mod' means moderating without playing, which also shows them the answers.
  mod(){ const h = this.R.players[this.R.hostId]; return h && h.online && h.seat === 'mod' ? h : null; }
  join(pid, name, seat){
    const R = this.R, clean = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 24) || 'Player';
    let p = R.players[pid];
    if (p){ p.online = true; p.name = this.uniqueName(clean, pid); }
    else {
      if (this.list().length >= 32) return false;
      p = R.players[pid] = { pid, name: this.uniqueName(clean, pid), seat:'watch', bench: false, online: true };
      if (seat !== 'watch') this.sit(p, this.isTeam(seat) ? seat : this.R.teams.map(t=>[t.id, this.team(t.id).length]).sort((a, b)=>a[1] - b[1])[0][0]);
    }
    this.fixCaptains(); this.update(); return true;
  }
  uniqueName(name, pid){ let n = name, i = 2; while (this.list().some(p=>p.pid !== pid && p.name.toLowerCase() === n.toLowerCase())) n = `${name} ${i++}`; return n; }
  sit(p, seat){
    if (seat === 'watch' || (seat === 'mod' && p.pid === this.R.hostId)){ p.seat = seat; p.bench = false; return; }
    if (!this.isTeam(seat)) return;
    const mates = this.team(seat).filter(x=>x !== p);
    if (mates.length >= (this.practice ? 16 : 5)) return;
    p.seat = seat; p.bench = !this.practice && mates.filter(x=>!x.bench).length >= 4;   // four play at a time
  }
  fixCaptains(){ const c = {}; this.R.teams.forEach(({ id })=>{ const now = this.R.players[this.R.captains[id]]; c[id] = now && now.seat === id && !now.bench ? now.pid : (this.team(id).find(p=>p.online && !p.bench) || {}).pid || ''; }); this.R.captains = c; }

  /* ---------- teams: the host can change these at any time ---------- */
  addTeam(){
    const R = this.R; if (R.teams.length >= MAX_TEAMS) return;
    const id = String.fromCharCode(65 + R.made % 26) + (R.made > 25 ? Math.floor(R.made / 26) : ''); R.made++;
    let n = R.teams.length + 1; while (R.teams.some(t=>t.name === 'Team ' + n)) n++;
    const was = this.practice; R.teams.push({ id, name: 'Team ' + n }); if (R.m) R.m.teams.push({ id, name: 'Team ' + n, score: 0 });
    this.modeChanged(was);
  }
  renameTeam(id, name){
    const t = this.R.teams.find(x=>x.id === id), n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 30); if (!t || !n) return;
    t.name = n; if (this.R.m) this.R.m.teams.filter(x=>x.id === id).forEach(x=>{ x.name = n; });
  }
  deleteTeam(id){
    const R = this.R, m = R.m; if (R.teams.length < 2 || !this.isTeam(id)) return;
    const was = this.practice; R.teams = R.teams.filter(t=>t.id !== id);
    this.team(id).forEach(p=>{ p.seat = R.teams.length === 1 ? R.teams[0].id : 'watch'; p.bench = false; });
    if (m){
      const t = m.teams.find(x=>x.id === id), used = t.score || m.log.some(e=>e.attempts.some(a=>a.team === id)) || (m.buzz && m.buzz.team === id);
      if (used) t.gone = true; else m.teams = m.teams.filter(x=>x !== t);   // keep it in the results if it played
      const theirs = (m.buzz && m.buzz.team === id) || (m.stage === 'bonus' && m.bonusTeam === id && ['reading','live'].includes(m.phase));
      if (m.bonusTeam === id && m.stage === 'toss') m.bonusTeam = null;
      if (theirs) this.reveal();
    }
    this.modeChanged(was);
  }
  modeChanged(was){
    if (was !== this.practice) this.R.teams.forEach(({ id })=>this.team(id).forEach((p, i)=>{ p.bench = !this.practice && i > 3; }));
    this.fixCaptains();
  }
  leave(pid){
    const p = this.R.players[pid]; if (!p) return;
    p.online = false;
    if (this.R.phase === 'lobby') delete this.R.players[pid];
    this.fixCaptains();
    if (this.waiting){ this.waiting.need.delete(pid); this.checkSegment(); }
    const m = this.R.m;
    if (m && (m.phase === 'answering' || m.phase === 'judging') && m.buzz && m.buzz.pid === pid){ if (this.open) this.judge(false); else this.reveal(); }
    this.update();
  }
  free(){ const m = this.R.m; return !m || m.phase === 'break' || m.phase === 'ended'; }   // seats may change

  /* ---------- incoming ---------- */
  recv(pid, msg){
    const R = this.R, p = R.players[pid], m = R.m;
    if (!p || !msg || typeof msg.t !== 'string') return;
    const host = pid === R.hostId, now = !!m && msg.qk === m.qk, text = (v, n)=> String(v == null ? '' : v).slice(0, n);
    switch (msg.t){
      case 'ping': p.rtt = Math.min(1000, Math.max(0, +msg.rtt || 0)); this.send(pid, { t:'pong', c: msg.c, h: Date.now() }); return;
      case 'segDone': if (now && this.waiting && msg.i === this.waiting.i){ this.waiting.need.delete(pid); this.checkSegment(); } return;
      case 'buzz': if (now) this.buzz(p, msg); return;
      case 'answer': if (now && this.mayAnswer(p)) this.submit(p, text(msg.text, 200).trim(), msg); return;
      case 'said': if (now && this.mayAnswer(p) && R.cfg.answers === 'spoken') this.spoken(p, msg); return;
      case 'judge': if (now && m.phase === 'judging' && this.mayJudge(p)) this.judge(!!msg.ok); break;
      case 'rule': if (now && m.phase === 'revealed') this.overrule(p, msg.i | 0, !!msg.ok); break;
      case 'ready': if (now && m.phase === 'revealed' && this.playing(p)){ if (!m.ready.includes(pid)) m.ready.push(pid); } break;
      case 'next': if (now && m.phase === 'revealed' && host){ this.advance(); return; } break;
      case 'show': if (now && host && ['reading','live'].includes(m.phase)) this.reveal(); break;
      case 'skip': if (now && host && ['reading','live','answering','judging'].includes(m.phase)){ this.skip(); return; } break;
      case 'addTeam': if (host) this.addTeam(); break;
      case 'renameTeam': if (host) this.renameTeam(msg.id, msg.name); break;
      case 'deleteTeam': if (host) this.deleteTeam(msg.id); break;
      case 'half': if (m && m.phase === 'break' && host) this.secondHalf(); break;
      case 'end': if (host && m && m.phase !== 'ended') this.finish(); break;
      case 'chat': this.chat(p, msg.to === 'team' ? 'team' : 'all', text(msg.text, 300).trim()); return;
      case 'seat': { const who = host && R.players[msg.pid] ? R.players[msg.pid] : p; if (host || this.free()) this.sit(who, msg.seat); this.fixCaptains(); break; }
      case 'bench': { const who = (host || R.captains[p.seat] === pid) && R.players[msg.pid] ? R.players[msg.pid] : p;
        if ((host || (this.free() && who.seat === p.seat)) && this.isTeam(who.seat)){ if (who.bench && this.team(who.seat).filter(x=>!x.bench).length >= 4) break; who.bench = !who.bench; } this.fixCaptains(); break; }
      case 'captain': { const who = R.players[msg.pid]; if (who && !who.bench && this.isTeam(who.seat) && (host || (this.free() && R.captains[who.seat] === pid))) R.captains[who.seat] = who.pid; break; }
      case 'config': if (host && this.free()) this.configure(msg); break;
      default: return;
    }
    this.update();
  }
  configure(c){
    const R = this.R;
    if (c.cfg) Object.keys(R.cfg).forEach(k=>{ if (typeof c.cfg[k] === typeof R.cfg[k]) R.cfg[k] = c.cfg[k]; });
  }
  chat(p, to, text){
    if (!text) return;
    const m = this.R.m, side = p.seat;
    // No conferring on toss-ups in a scrimmage.
    if (to === 'team' && !this.practice && m && m.stage === 'toss' && ['reading','live','answering','judging'].includes(m.phase)){ this.send(p.pid, { t:'note', text:'Team chat is off during toss-ups.' }); return; }
    this.list().filter(x=>x.online && (to === 'all' || x.seat === side)).forEach(x=>this.send(x.pid, { t:'chat', from: p.name, to, text, mine: x === p }));
  }

  /* ---------- match flow ---------- */
  whyNot(){   // reason a match can't start, or ''
    const ready = this.R.teams.filter(t=>this.team(t.id).some(p=>this.playing(p))).length;
    if (!ready) return 'Nobody is on a team yet.';
    if (!this.practice && ready < 2) return 'A scrimmage needs players on at least two teams. Move someone over, or delete the empty team to practice together.';
    if (!this.practice && this.R.cfg.answers === 'spoken' && !this.mod()) return 'Spoken answers in a scrimmage need you to moderate without playing, because the judge sees each answer.';
    return '';
  }
  start(title, sets){
    const R = this.R, why = this.whyNot(); if (why || !sets.length) return why || 'No questions were chosen.';
    const qs = {}; sets.forEach(s=>[s.tossup, ...s.bonuses].forEach(q=>{ if (q) qs[q.uid] = { ...q }; }));
    const timed = { regional: 8, national: 10, visual: 12 }[R.cfg.format];
    const c = timed ? { ...R.cfg, toss: 5, bonus: R.cfg.format === 'visual' ? 30 : 20, tossPts: 4, bonusPts: 10, negPts: 4 } : R.cfg;
    R.m = { id: 'on' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), online: true, solo: false, title, startedAt: Date.now(), qs,
      sets: sets.map(s=>({ t: s.tossup ? s.tossup.uid : null, b: s.bonuses.map(q=>q.uid) })), teams: R.teams.map(t=>({ id: t.id, name: t.name, score: 0 })), skipped: [],
      rules: { toss: c.toss, bonus: c.bonus, tossPts: c.tossPts, bonusPts: c.bonusPts, negPts: c.negPts, official: true, bossup: c.bossup },
      clock: timed ? { half: 1, left: timed * 60, length: timed * 60, rest: 120, over: false } : null,
      setIdx: 0, bonusIdx: 0, stage:'', phase:'', qk: 0, gift: 0, bonusTeam: null, buzz: null, ready: [], log: [] };
    R.phase = 'match'; this.runClock(); this.enterSet(); return '';
  }
  // Questions anyone may buzz on: toss-ups, and bonuses when they are played as bossups.
  get open(){ const m = this.R.m; return !!m && (m.stage === 'toss' || !!m.rules.bossup); }
  cur(){ const m = this.R.m, s = m.sets[m.setIdx]; return s ? m.qs[m.stage === 'bonus' ? s.b[m.bonusIdx] : s.t] : null; }
  entry(){ const l = this.R.m.log; return l[l.length - 1]; }
  runClock(){
    clearInterval(this.ticker); const m = this.R.m; if (!m || !m.clock) return;
    let at = Date.now();
    this.ticker = setInterval(()=>{
      const c = m.clock, now = Date.now(), dt = (now - at) / 1000; at = now;
      if (m.phase === 'break'){ c.restLeft = Math.max(0, c.restLeft - dt); return; }
      if (c.over || m.phase === 'ended') return;
      c.left -= dt; if (c.left <= 0){ c.left = 0; c.over = true; this.update(); }
    }, 250);
  }
  enterSet(){
    const m = this.R.m;
    if (m.setIdx >= m.sets.length){ this.finish(); return; }
    m.stage = m.sets[m.setIdx].t ? 'toss' : 'bonus'; m.bonusIdx = 0; m.bonusTeam = m.stage === 'bonus' && !m.rules.bossup ? this.R.teams[0].id : null;
    this.load();
  }
  load(){
    const m = this.R.m;
    m.log.push({ uid: this.cur().uid, setIdx: m.setIdx, attempts: [], closed: false });
    this.snaps = []; this.read(); this.onSave();
  }
  advance(){
    const m = this.R.m, set = m.sets[m.setIdx];
    if (m.stage === 'toss' && set.b.length && (m.bonusTeam || ((this.practice || m.rules.bossup) && this.R.cfg.everyBonus))){ m.stage = 'bonus'; m.bonusIdx = 0; m.bonusTeam = m.rules.bossup ? null : m.bonusTeam || this.R.teams[0].id; this.load(); return; }
    if (m.stage === 'bonus' && m.bonusIdx + 1 < set.b.length){ m.bonusIdx++; this.load(); return; }
    this.nextSet();
  }
  nextSet(){
    const m = this.R.m; m.setIdx++;
    if (m.clock && m.clock.over && m.setIdx < m.sets.length){
      if (m.clock.half === 1){ this.cancelPlay(); m.phase = 'break'; m.qk++; m.clock.restLeft = m.clock.rest; this.onSave(); this.update(); return; }
      this.finish(); return;
    }
    this.enterSet();
  }
  // The host throws a question out: it doesn't count, and anything it did to the score is undone.
  skip(){
    const m = this.R.m, e = this.entry(); this.cancelPlay();
    if (this.snaps.length) this.restoreSnap(this.snaps[0]);
    m.log.pop(); m.skipped.push(e.uid); m.buzz = null;
    this.tell('The host skipped that question.');
    if (m.stage === 'toss') m.bonusTeam = null;
    const set = m.sets[m.setIdx];
    if (m.stage === 'bonus' && m.bonusIdx + 1 < set.b.length){ m.bonusIdx++; this.load(); return; }
    this.nextSet();
  }
  tell(text){ this.list().filter(p=>p.online).forEach(p=>this.send(p.pid, { t:'note', text })); }
  secondHalf(){ const m = this.R.m; Object.assign(m.clock, { half: 2, left: m.clock.length, over: false }); this.enterSet(); }

  /* ---------- reading together ----------
     Every browser speaks each sentence itself. The next one starts once all of
     them have finished, so nobody drifts ahead by more than one sentence. */
  read(){
    const m = this.R.m, q = this.cur();
    this.cancelPlay();
    Object.assign(m, { phase:'reading', qk: m.qk + 1, buzz: null, ready: [] });
    const intro = [q.kind === 'BONUS' ? m.rules.bossup ? 'Boss up' : `Bonus${this.practice ? '' : ' for ' + this.teamName(m.bonusTeam)}` : 'Toss-up', q.category, q.type].filter(Boolean).join(', ');
    this.segs = [{ text:'', spoken: intro, map: [], gap: 0 }, ...liveSegments(q.question)]; this.segAt = -1;
    this.update(); this.nextSegment();
  }
  nextSegment(){
    const m = this.R.m, i = ++this.segAt;
    if (i >= this.segs.length){ this.goLive(m.stage === 'bonus' ? m.rules.bonus : m.rules.toss); return; }
    const s = this.segs[i];
    this.later('seg', i === 1 ? 250 : s.gap, ()=>{
      const people = this.list().filter(p=>p.online);
      this.waiting = { i, need: new Set(people.map(p=>p.pid)), late: false };
      people.forEach(p=>this.send(p.pid, { t:'seg', qk: m.qk, i, text: s.text, spoken: s.spoken, map: s.map, last: i === this.segs.length - 1, rate: this.R.cfg.rate }));
      this.later('cap', (3000 + s.spoken.length * 110) / Math.min(1, this.R.cfg.rate), ()=>{ this.waiting = null; this.nextSegment(); });
    });
  }
  checkSegment(){
    const w = this.waiting; if (!w) return;
    const total = this.list().filter(p=>p.online).length;
    if (!w.need.size){ this.waiting = null; this.cancel('cap'); this.nextSegment(); }
    else if (!w.late && w.need.size <= total / 2){ w.late = true; this.later('cap', 2500, ()=>{ this.waiting = null; this.nextSegment(); }); }   // don't let one slow device hold everyone
  }
  goLive(secs, total){
    const m = this.R.m; m.phase = 'live'; m.total = total || secs;
    this.later('answer', secs * 1000, ()=>this.timeUp()); this.update();
  }
  timeUp(){
    const m = this.R.m;
    // On a typed bonus, take whatever the captain has typed when time runs out.
    if (!this.open && this.R.cfg.answers === 'typed'){ this.flush(()=>this.reveal()); return; }
    this.reveal();
  }
  flush(done){ const m = this.R.m; this.list().filter(p=>this.mayAnswer(p)).forEach(p=>this.send(p.pid, { t:'flush', qk: m.qk })); this.later('flush', 900, done); }

  /* ---------- buzzing ---------- */
  canBuzz(p){
    const m = this.R.m;
    return this.open && ['reading','live'].includes(m.phase) && this.playing(p) && !this.out(p);
  }
  // Already missed this question: the whole team in a scrimmage, just the player in practice.
  out(p){ const e = this.entry(); return !!e && e.attempts.some(a=>this.practice ? a.pid === p.pid : a.team === p.seat); }
  // Buzzes are compared by when the key was pressed, not when the message
  // arrived, so a slower connection isn't a disadvantage.
  buzz(p, msg){
    if (!this.canBuzz(p)) return;
    const now = Date.now(), lag = Math.min(400, Math.max(0, +msg.rtt || 0)) + 30;
    const at = Math.min(now, Math.max(now - lag, +msg.at || now));
    const b = { pid: p.pid, at, heard: Math.max(0, msg.heard | 0), done: !!msg.done, sure: msg.sure !== false };
    if (this.pool){ if (!this.pool.some(x=>x.pid === p.pid)) this.pool.push(b); return; }
    this.pool = [b];
    const worst = Math.max(60, ...this.list().filter(x=>this.playing(x)).map(x=>Math.min(300, x.rtt || 0)));
    this.later('pool', worst, ()=>{ const win = this.pool.filter(x=>this.canBuzz(this.R.players[x.pid])).sort((a, c)=>a.at - c.at)[0]; this.pool = null; if (win) this.recognize(win); });
  }
  recognize(b){
    const m = this.R.m, p = this.R.players[b.pid], total = wordsOf(this.cur().question).length;
    const interrupted = !b.done;
    const seconds = interrupted ? null : m.phase === 'live' ? Math.max(0, m.total - Math.max(0, (this.ends.answer || 0) - b.at) / 1000) : 0;
    m.leftover = m.phase === 'live' && this.ends.answer ? Math.max(0, (this.ends.answer - b.at) / 1000) : 0;
    this.cancelPlay();
    m.buzz = { pid: p.pid, team: p.seat, player: p.name, interrupted, heard: interrupted ? Math.min(b.heard, total) : total, sure: b.sure, total, seconds };
    m.phase = 'answering'; m.total = this.R.cfg.typeSecs;
    if (this.R.cfg.answers === 'typed') this.later('answer', m.total * 1000, ()=>this.flush(()=>{ if (m.phase === 'answering') this.judge(false); }));
    this.update();
  }
  mayAnswer(p){
    const m = this.R.m; if (!m || !this.playing(p)) return false;
    if (this.open) return m.phase === 'answering' && m.buzz.pid === p.pid;
    if (!['reading','live'].includes(m.phase) || p.seat !== m.bonusTeam) return false;
    const c = this.R.players[this.R.captains[m.bonusTeam]];
    return this.playing(c) ? c.pid === p.pid : true;
  }
  mayJudge(p){ const mod = this.mod(); return mod ? mod.pid === p.pid : p.pid === this.R.m.buzz.pid; }
  bonusBuzz(p, msg){
    const m = this.R.m, total = wordsOf(this.cur().question).length, live = m.phase === 'live';
    m.buzz = { pid: p.pid, team: p.seat, player: p.name, interrupted: !live && !msg.done, heard: live ? total : Math.max(0, msg.heard | 0), sure: true, total, seconds: live ? Math.max(0, m.total - Math.max(0, (this.ends.answer || 0) - Date.now()) / 1000) : msg.done ? 0 : null };
  }
  submit(p, text, msg){
    const m = this.R.m;
    if (this.R.cfg.answers !== 'typed') return;
    if (!this.open){ if (!text) return; this.bonusBuzz(p, msg); }
    this.cancelPlay(); m.buzz.typed = text;
    if (checkAnswer(this.cur(), text)) this.judge(true);
    else if (text && this.mod()){ m.phase = 'judging'; this.update(); }
    else this.judge(false);
  }
  spoken(p, msg){ const m = this.R.m; if (!this.open) this.bonusBuzz(p, msg); this.cancelPlay(); m.phase = 'judging'; this.update(); }

  /* ---------- judging ---------- */
  judge(ok, final){
    const m = this.R.m, toss = m.stage === 'toss', a = m.buzz, team = a.team;
    this.cancelPlay();
    this.snaps.push(JSON.stringify({ scores: Object.fromEntries(m.teams.map(t=>[t.id, t.score])), gift: m.gift, bonusTeam: m.bonusTeam, buzz: m.buzz, attempts: this.entry().attempts }));
    a.outcome = ok ? 'correct' : toss && a.interrupted ? 'neg' : 'wrong';
    this.entry().attempts.push(a); m.buzz = null;
    if (ok){ m.teams.find(t=>t.id === team).score += toss ? m.rules.tossPts : m.rules.bossup ? BOSSUP_POINTS : m.rules.bonusPts; if (toss) m.bonusTeam = team; this.reveal(); return; }
    if (a.outcome === 'neg'){ if (this.practice) m.gift += m.rules.negPts; else m.teams.forEach(t=>{ if (t.id !== team && !t.gone) t.score += m.rules.negPts; }); }
    const left = this.open && !final && (!this.practice || this.R.cfg.keepGoing) && this.list().some(p=>this.playing(p) && !this.out(p));
    if (!left){ this.reveal(); return; }
    this.tell(`${a.player}: ${a.typed ? '"' + a.typed + '" is ' : ''}incorrect${a.outcome === 'neg' ? ' (neg)' : ''}`);
    if (a.interrupted) this.read(); else { m.qk++; if (toss) this.goLive(m.rules.toss); else this.goLive(Math.max(3, m.leftover), m.rules.bonus); }   // a bossup keeps its one 20-second window, with at least 3 seconds left to react
  }
  mayRule(p, a){   // who can change a ruling after the answer is shown
    return !!a && (p.pid === this.R.hostId || (this.practice && this.playing(p)));
  }
  restoreSnap(json){
    const m = this.R.m, s = JSON.parse(json);
    m.teams.forEach(t=>{ if (t.id in s.scores) t.score = s.scores[t.id]; });
    this.entry().attempts = s.attempts; Object.assign(m, { gift: s.gift, bonusTeam: this.isTeam(s.bonusTeam) || s.bonusTeam === null ? s.bonusTeam : null, buzz: s.buzz });
  }
  overrule(p, i, ok){
    const m = this.R.m, a = this.entry().attempts[i];
    if (!this.mayRule(p, a) || (a.outcome === 'correct') === ok || !this.snaps[i]) return;
    const s = this.snaps[i]; this.snaps.length = i; this.restoreSnap(s);
    this.judge(ok, true);
  }
  reveal(){
    const m = this.R.m; this.cancelPlay();
    m.phase = 'revealed'; m.buzz = null; m.ready = []; this.entry().closed = true;
    this.onSave(); this.update();
  }
  finish(){
    const m = this.R.m; this.cancelPlay(); clearInterval(this.ticker);
    if (this.entry() && this.entry().attempts.length) this.entry().closed = true;
    m.phase = 'ended'; this.R.phase = 'lobby'; m.practice = m.teams.length === 1; m.players = this.list().map(p=>({ name: p.name, seat: p.seat }));
    // Questions nobody heard stay secret, so the rest of the packet is still usable.
    const heard = new Set(m.log.filter(e=>e.closed).map(e=>e.uid)), qs = {};
    Object.values(m.qs).forEach(q=>{ qs[q.uid] = heard.has(q.uid) ? q : { uid: q.uid, n: q.n, round: q.round, kind: q.kind, category: q.category, type: q.type, packetId: q.packetId, question:'', answer:'' }; });
    const out = JSON.parse(JSON.stringify({ ...m, qs, buzz: undefined, ready: undefined }));
    this.list().filter(p=>p.online).forEach(p=>this.send(p.pid, { t:'final', m: out }));
    this.R.m = null; this.list().forEach(p=>{ if (!p.online) delete this.R.players[p.pid]; });
    this.fixCaptains(); this.onSave(); this.update();
  }

  /* ---------- after the host's page reloads ---------- */
  save(){ return JSON.parse(JSON.stringify(this.R)); }
  // Settings added since the room was saved keep their defaults; without this they could never be changed.
  restore(R){ this.R = { ...R, cfg: { ...this.R.cfg, ...R.cfg } }; this.list().forEach(p=>{ if (p.pid !== R.hostId) p.online = false; }); this.resumePending = !!R.m; }
  resume(){
    const m = this.R.m; this.resumePending = false; if (!m) return;
    this.runClock();
    if (m.phase === 'break'){ this.update(); return; }
    const e = this.entry();
    if (e && (e.closed || e.attempts.length)) this.reveal(); else this.read();
  }

  /* ---------- what each player sees ---------- */
  update(){ this.list().filter(p=>p.online).forEach(p=>this.send(p.pid, this.view(p))); }
  view(p){
    const R = this.R, m = R.m, mod = this.mod();
    const v = { t:'state', v: ROOM_PROTOCOL, code: R.code, mode: this.practice ? 'practice' : 'scrimmage', teams: R.teams, cfg: R.cfg, phase: R.phase, you: p.pid, host: R.hostId, captains: R.captains, whyNot: m ? '' : this.whyNot(),
      players: this.list().map(x=>({ pid: x.pid, name: x.name, seat: x.seat, bench: x.bench, online: x.online })) };
    if (!m) return v;
    if (this.resumePending){ v.paused = true; return v; }
    const q = this.cur(), shown = m.phase === 'revealed', e = this.entry();
    v.m = { title: m.title, qk: m.qk, phase: m.phase, stage: m.stage, at: m.setIdx + 1, of: m.sets.length, teams: m.teams.filter(t=>!t.gone), gift: m.gift, bonusTeam: m.bonusTeam, open: this.open, bossup: m.stage === 'bonus' && !!m.rules.bossup, out: this.open && m.phase !== 'revealed' ? this.list().filter(x=>this.isTeam(x.seat) && this.out(x)).map(x=>x.pid) : [], ready: m.ready,
      clock: m.clock && { half: m.clock.half, left: m.clock.left, over: m.clock.over, restLeft: m.clock.restLeft },
      left: this.ends.answer ? Math.max(0, (this.ends.answer - Date.now()) / 1000) : null, total: m.total,
      buzz: m.buzz && { pid: m.buzz.pid, player: m.buzz.player, team: m.buzz.team, typed: m.phase === 'judging' && (mod || m.buzz.pid === p.pid) ? m.buzz.typed || '' : undefined },
      canBuzz: this.canBuzz(p), canAnswer: this.mayAnswer(p), canJudge: m.phase === 'judging' && this.mayJudge(p) };
    if (q && m.phase !== 'break') v.m.q = { kind: q.kind, category: q.category, type: q.type, n: q.n };
    const seesAll = shown || p.seat === 'mod' || v.m.canJudge;
    if (q && seesAll && m.phase !== 'break') Object.assign(v.m.q, { question: q.question, answer: q.answer });
    if (shown) v.m.attempts = e.attempts.map(a=>({ player: a.player, team: a.team, outcome: a.outcome, typed: a.typed || '', canRule: this.mayRule(p, a) }));
    return v;
  }
}
