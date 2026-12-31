// Run with: node tests/online.js   Checks answer matching and the online referee.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ctx = vm.createContext({ console, setTimeout, clearTimeout, setInterval, clearInterval });
for (const f of ['richtext','parser','answers','referee']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8'), ctx);
vm.runInContext('this.Referee = Referee; this.checkAnswer = checkAnswer; this.liveSegments = liveSegments; this.buildSets = buildSets;', ctx);
const { Referee, checkAnswer, liveSegments } = ctx;
let bad = 0, n = 0; const ok = (name, got, want = true)=>{ n++; if (JSON.stringify(got) !== JSON.stringify(want)){ bad++; console.log('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want)); } };
const sleep = (ms)=>new Promise(r=>setTimeout(r, ms));

[['Free radical (ACCEPT: radical)','radical',1],['Free radical (ACCEPT: radical)','a free radical',1],['X) It decreases','x',1],['X) It decreases','It decreases',1],['X) It decreases','x it decreases',1],['X) It decreases','x) it increases',0],['X) It decreases','w it decreases',0],['X) It decreases','y',0],
 ['1/36','1/36',1],['0.5','1/2',1],['560','560.0',1],['560','56',0],['2, 4, 1, 3','2413',0],['2, 4, 1, 3','2 4 1 3',1],['1 and 2','1, 2',1],['ethane','ethene',0],['Slip face','the slip face',1],['Cahn-Ingold-Prelog priority rules','cahn ingold prelog priority rules',1],
 ['H_{2}SO_{4}','h2so4',1],['6.98 x 10^{23}','6.98 x 10^23',1],['6.98 x 10^{23}','6.98x10^23',1],['10^{23}','1023',0],['Ca^{2+}','ca2+',1],['2^{10}','2^10',1],['Mitosis (DO NOT ACCEPT: meiosis)','meiosis',0],['2,500','2500',1],['-5','5',0],['Bohr (or Niels Bohr)','bohr',1],['Jerk','',0],['A','a',1],['X) 1','1',1],['Z) 16','16',1],['W) Vitamin C','vitamin c',1]
].forEach(([a, g, w])=>ok(`"${g}" for "${a}"`, checkAnswer({ answer: a }, g), !!w));

const segs = liveSegments('One is here. Which is it?\nW) one\nX) two words');
ok('segments keep the whole question', segs.map(s=>s.text).join(''), 'One is here. Which is it?\nW) one\nX) two words');
ok('segments speak letters', segs.slice(2).map(s=>s.spoken), ['w, one','x, two words']);

const Q = (n, kind, answer)=>({ uid: kind + n, n: '' + n, round: 1, kind, category:'Physics', type:'Short Answer', question:`What is number ${n}? Say it now please.`, answer });
const sets = (k)=>Array.from({ length: k }, (_, i)=>({ tossup: Q(i+1,'TOSS-UP','right'), bonuses:[Q(i+1,'BONUS','bonus')] }));
// Fake players who "hear" each piece instantly unless told not to.
function room(teams, seats, cfg = {}){
  const P = {}, log = {}, host = Object.keys(seats)[0];
  const r = new Referee({ code:'T', hostId: host, send: (pid, msg)=>{ (log[pid] = log[pid] || []).push(msg); if (msg.t === 'state') P[pid] = msg; if (msg.t === 'final') log.final = msg.m; if (msg.t === 'seg' && !r.hold) setTimeout(()=>r.recv(pid, { t:'segDone', qk: msg.qk, i: msg.i }), 1); } });
  r.join(host, host, 'A'); for (let i = 1; i < teams; i++) r.recv(host, { t:'addTeam' });
  r.configure({ cfg: { typeSecs: 1, toss: 1, bonus: 1, ...cfg } });
  Object.entries(seats).forEach(([pid, seat])=>{ if (pid !== host) r.join(pid, pid, seat); else if (seat !== 'A') r.recv(pid, { t:'seat', seat }); });
  const act = (pid, t, x = {})=>r.recv(pid, { t, qk: r.R.m && r.R.m.qk, ...x });
  const until = async (f, what)=>{ for (let i = 0; i < 900; i++){ if (f(r.R.m)) return; await sleep(10); } bad++; console.log('FAIL timed out waiting for', what, r.R.m && r.R.m.phase); };
  const phase = (p)=>until(m=>m && m.phase === p, p);
  const score = ()=>r.R.m.teams.filter(t=>!t.gone).map(t=>t.score);
  return { r, P, log, act, until, phase, score, m: ()=>r.R.m };
}
(async()=>{
  { // two teams: neg, re-read, double interrupt, bonus ownership
    const g = room(2, { a1:'A', a2:'A', b1:'B', b2:'B' });
    ok('two teams make a scrimmage', g.P.b1.mode, 'scrimmage'); ok('starts', g.r.start('T', sets(5)), ''); g.r.hold = true; await g.phase('reading'); await sleep(20);
    ok('answer never sent early, even to a playing host', JSON.stringify(g.log).includes('right'), false);
    g.act('a2','buzz',{ heard: 2 }); await g.phase('answering'); ok('only the buzzer answers', [g.P.a2.m.canAnswer, g.P.a1.m.canAnswer, g.P.b1.m.canAnswer], [true,false,false]);
    g.act('b1','chat',{ to:'team', text:'psst' }); ok('no conferring on toss-ups', g.log.b2.some(x=>x.t === 'chat'), false);
    g.act('a1','answer',{ text:'right' }); ok('others cannot answer', g.m().phase, 'answering');
    g.act('a2','answer',{ text:'nope' }); ok('neg gives 4 and re-reads', [g.score(), g.m().phase], [[0,4],'reading']);
    ok('no answer leaked after a miss', JSON.stringify(g.log).includes('right'), false);
    g.act('a1','buzz',{ heard: 1 }); await sleep(120); ok('teammate of a neg is locked out', [g.m().phase, g.P.b1.m.out], ['reading',['a1','a2']]);
    g.act('b2','buzz',{ heard: 3 }); await g.phase('answering'); g.act('b2','answer',{ text:'wrong too' });
    ok('double interrupt', [g.score(), g.m().phase], [[4,4],'revealed']);
    ok('only the host may overrule', [g.P.a1.m.attempts[1].canRule, g.P.a2.m.attempts[1].canRule, g.P.b1.m.attempts[0].canRule], [true,false,false]);
    g.act('a1','rule',{ i: 0, ok: true }); ok('overrule rolls back what followed', [g.score(), g.r.entry().attempts.length, g.m().bonusTeam], [[4,0],1,'A']);
    ['a1','a2','b1','b2'].forEach(p=>g.act(p,'ready')); ok('ready is only a signal', [g.m().stage, g.m().ready.length], ['toss',4]);
    g.act('b1','next'); ok('players cannot move on', g.m().stage, 'toss'); g.act('a1','next'); ok('the host can', g.m().stage, 'bonus');
    await sleep(20); ok('captain answers the bonus', [g.P.a1.m.canAnswer, g.P.a2.m.canAnswer, g.P.b1.m.canAnswer], [true,false,false]);
    g.act('a2','chat',{ to:'team', text:'it is x' }); ok('team chat stays in the team', [g.log.a1.some(x=>x.t === 'chat'), g.log.b1.some(x=>x.t === 'chat')], [true,false]);
    g.act('a1','answer',{ text:'Bonus.' }); ok('bonus points', g.score(), [14,0]);
    g.r.leave('b1'); g.r.join('b1','b1'); ok('rejoins the same seat', g.P.a1.players.find(p=>p.pid === 'b1').seat, 'B'); g.act('a1','next');
    // simultaneous buzz: the earlier press wins although it arrives second
    await sleep(20); const t = Date.now(); g.act('a1','buzz',{ at: t, rtt: 20, heard: 1 }); g.act('b1','buzz',{ at: t - 25, rtt: 80, heard: 1 }); await g.phase('answering'); ok('earlier press wins', g.m().buzz.pid, 'b1');
    g.r.leave('b1'); ok('leaving while answering counts as a miss', [g.r.entry().attempts[0].outcome, g.score()], ['neg',[18,0]]);
    // skipping
    g.act('b2','skip'); ok('players cannot skip', g.m().setIdx, 1); g.act('a1','skip'); ok('skip undoes the question and moves on', [g.score(), g.m().setIdx, g.m().stage, g.m().skipped], [[14,0],2,'toss',['TOSS-UP2']]);
    await sleep(20); g.act('b2','buzz',{ heard: 1 }); await g.phase('answering'); g.act('a1','skip'); ok('skip works while someone is answering', [g.m().setIdx, g.m().phase, g.m().buzz], [3,'reading',null]);
    g.r.hold = false; g.act('a1','end'); const f = g.log.final; ok('unheard questions stay secret', [f.qs['TOSS-UP4'].question, f.qs['TOSS-UP4'].answer], ['','']); ok('final has team scores', f.teams.map(x=>[x.name, x.score]), [['Team 1',14],['Team 2',0]]); g.r.destroy();
  }
  { // bossups: every bonus is open to all teams
    const g = room(2, { a1:'A', a2:'A', b1:'B' }, { bossup: true, bonus: 5 }); g.r.start('T', sets(4)); await g.phase('live');
    g.act('a1','buzz',{ done: true }); await g.phase('answering'); g.act('a1','answer',{ text:'right' }); g.act('a1','next'); ok('bossup belongs to nobody', [g.m().stage, g.m().bonusTeam], ['bonus',null]);
    await g.phase('live'); ok('anyone can buzz, nobody just types', [g.P.a2.m.canBuzz, g.P.b1.m.canBuzz, g.P.a1.m.canAnswer], [true,true,false]); ok('bonus window is kept', g.m().total, 5);
    await sleep(1000); g.act('b1','buzz',{ done: true }); await g.phase('answering'); await sleep(400); g.act('b1','answer',{ text:'no' }); ok('a miss is not a neg and leaves the rest of the time', [g.r.entry().attempts[0].outcome, g.score(), g.m().phase, g.P.b1.m.canBuzz, g.P.a2.m.canBuzz, g.P.a2.m.left > 3.6 && g.P.a2.m.left < 4.1], ['wrong',[4,0],'live',false,true,true]);
    g.act('a2','buzz',{ done: true }); await g.phase('answering'); g.act('a2','answer',{ text:'bonus' }); ok('worth bonus points', g.score(), [14,0]);
    g.act('a1','next'); await g.phase('live'); await g.phase('revealed'); g.act('a1','next'); ok('read even when the toss-up was missed', [g.m().stage, g.m().setIdx], ['bonus',1]);
    g.r.hold = true; await sleep(30); g.act('a1','buzz',{ heard: 2 }); await g.phase('answering'); g.act('a1','answer',{ text:'no' }); ok('interrupting a bossup wrongly costs nothing, and it is re-read', [g.r.entry().attempts[0].outcome, g.score(), g.m().phase, g.P.b1.m.canBuzz], ['wrong',[14,0],'reading',true]);
    g.act('b1','buzz',{ heard: 1 }); await g.phase('answering'); g.r.leave('b1'); ok('leaving mid-answer ends it once every team is out', g.m().phase, 'revealed');
    g.act('a1','rule',{ i: 1, ok: true }); ok('host can overrule a bossup', g.score(), [14,10]); g.r.destroy();
  }
  { // bossups in a one-team practice, and turned off after toss-up misses
    const g = room(1, { a:'A', b:'A' }, { bossup: true }); g.r.start('T', sets(2)); await g.phase('live'); g.act('a','show'); g.act('a','next'); await g.phase('live'); g.act('b','buzz',{ done: true }); await g.phase('answering'); g.act('b','answer',{ text:'x' }); ok('teammates buzz for themselves', [g.P.a.m.canBuzz, g.P.b.m.canBuzz], [true,false]); g.r.destroy();
    const h = room(2, { a:'A', b:'B' }, { bossup: true, everyBonus: false }); h.r.start('T', sets(2)); await h.phase('live'); h.act('a','show'); h.act('a','next'); ok('can be limited to won toss-ups', [h.m().stage, h.m().setIdx], ['toss',1]); h.r.destroy();
  }
  { // three teams
    const g = room(3, { a:'A', b:'B', c:'C' }); g.r.start('T', sets(3)); g.r.hold = true; await sleep(30);
    g.act('a','buzz',{ heard: 1 }); await g.phase('answering'); g.act('a','answer',{ text:'x' }); ok('a neg pays every other team', g.score(), [0,4,4]);
    g.act('b','buzz',{ heard: 1 }); await g.phase('answering'); g.act('b','answer',{ text:'x' }); ok('and the question goes on to the third team', [g.score(), g.m().phase, g.P.c.m.canBuzz], [[4,4,8],'reading',true]);
    g.act('b','addTeam'); g.act('b','deleteTeam',{ id:'A' }); g.act('b','renameTeam',{ id:'B', name:'Hax' }); ok('only the host manages teams', g.P.c.teams.map(t=>t.name), ['Team 1','Team 2','Team 3']);
    g.act('a','renameTeam',{ id:'C', name:'  Quarks ' }); ok('rename mid-match', g.P.b.m.teams[2].name, 'Quarks');
    g.act('c','buzz',{ heard: 1 }); await g.phase('answering'); g.act('a','deleteTeam',{ id:'C' }); ok('deleting the team that is answering', [g.m().phase, g.score(), g.P.c.players.find(p=>p.pid === 'c').seat], ['revealed',[4,4],'watch']);
    g.act('a','next'); await sleep(20); g.act('a','deleteTeam',{ id:'B' }); ok('down to one team is practice', [g.P.a.mode, g.P.b.players.find(p=>p.pid === 'b').seat, g.P.a.m.teams.length], ['practice','A',1]);
    g.act('a','deleteTeam',{ id:'A' }); ok('the last team stays', g.P.a.teams.length, 1);
    g.act('a','addTeam'); g.act('a','seat',{ pid:'b', seat: g.P.a.teams[1].id }); ok('new team mid-match has its own id and can buzz', [g.P.a.teams[1].id, g.P.a.mode, g.P.b.m.canBuzz], ['D','scrimmage',true]);
    g.act('a','end'); ok('a deleted team that scored stays in the results', g.log.final.teams.map(t=>t.id + (t.gone ? '-' : '')), ['A','B-','C-','D']); g.r.destroy();
  }
  { // timing: no answer, late buzz, timeouts
    const g = room(2, { a1:'A', b1:'B' }); g.r.start('T', sets(3)); await g.phase('live'); g.act('b1','buzz',{ done: true }); await g.phase('answering'); await g.phase('live'); ok('no typed answer is wrong, not a neg', [g.r.entry().attempts[0].outcome, g.score()], ['wrong',[0,0]]);
    await g.phase('revealed'); ok('nobody else answers', g.r.entry().attempts.length, 1); g.act('a1','next'); ok('no bonus after a miss', g.m().setIdx, 1);
    await g.phase('live'); g.act('a1','buzz',{ done: true }); await g.phase('answering'); g.act('a1','answer',{ text:'right' }); g.act('a1','next'); await g.phase('live'); await g.phase('revealed'); ok('bonus times out', [g.m().stage, g.r.entry().attempts.length, g.score()], ['bonus',0,[4,0]]); g.r.destroy();
  }
  { // one team: teammates keep going, every bonus is read
    const g = room(1, { a:'A', b:'A', c:'A', d:'A' }); ok('one team is a practice', g.P.b.mode, 'practice'); g.r.start('T', sets(2)); await g.phase('live');
    g.act('a','buzz',{ done: true }); await g.phase('answering'); g.act('a','answer',{ text:'no' }); ok('teammates can still buzz', [g.P.a.m.canBuzz, g.P.b.m.canBuzz], [false,true]);
    g.act('b','buzz',{ done: true }); await g.phase('answering'); g.act('b','answer',{ text:'right' }); ok('practice score', g.score(), [4]); g.act('a','next'); ok('bonus', g.m().stage, 'bonus'); g.act('a','skip'); ok('skip a bonus', [g.m().setIdx, g.m().stage, g.score()], [1,'toss',[4]]); g.r.destroy();
  }
  { // spoken answers judged by a host who isn't playing, a game clock and a reload
    const g = room(2, { h:'A', a:'A', b:'B' }, { answers:'spoken' }); ok('spoken scrimmage needs a non-playing host', /moderate/.test(g.r.whyNot()));
    g.act('a','seat',{ seat:'mod' }); ok('only the host can moderate', g.P.a.players.find(p=>p.pid === 'a').seat, 'A');
    g.act('h','seat',{ seat:'mod' }); g.r.configure({ cfg: { format:'regional' } }); g.r.start('T', sets(4)); await g.phase('live'); ok('a non-playing host sees the answer, players do not', [g.P.h.m.q.answer, g.P.a.m.q.answer], ['right', undefined]);
    g.act('a','buzz',{ done: true }); await g.phase('answering'); g.act('a','said'); g.act('a','judge',{ ok: true }); ok('players cannot judge themselves', g.m().phase, 'judging'); g.act('h','judge',{ ok: true }); ok('host judges', g.score(), [4,0]);
    g.m().clock.left = 0; await sleep(300); g.act('h','next'); await g.phase('reading'); g.act('a','show'); g.act('h','show'); ok('host shows the answer', g.m().phase, 'revealed'); g.act('h','next'); ok('halftime after the set', g.m().phase, 'break'); g.act('h','half'); ok('second half', [g.m().clock.half, g.m().setIdx], [2,1]);
    await g.phase('live'); const saved = g.r.save(); g.r.destroy();
    const h = room(1, { h:'A' }); h.r.restore(saved); h.r.join('h','h'); h.r.join('a','a'); h.r.join('b','b'); ok('paused after a host reload', h.P.b.paused, true); h.r.resume(); ok('same question is read again', [h.m().setIdx, h.m().phase, h.score()], [1,'reading',[4,0]]); h.r.destroy();
  }
  { // a room saved before a setting existed
    const g = room(1, { a:'A' }); const old = g.r.save(); delete old.cfg.bossup; const h = room(1, { a:'A' }); h.r.restore(old); h.r.join('a','a'); h.act('a','config',{ cfg: { bossup: true } }); ok('new settings work in a reopened room', h.P.a.cfg.bossup, true); g.r.destroy(); h.r.destroy();
  }
  { // seats
    const g = room(2, { a:'A' }); for (let i = 0; i < 9; i++) g.r.join('p' + i, 'Sam'); ok('newcomers balance the teams', [g.r.team('A').length, g.r.team('B').length], [5,5]); ok('fifth is on the bench', g.r.team('A').filter(p=>p.bench).length, 1); ok('names are made unique', new Set(g.r.list().map(p=>p.name)).size, 10);
    g.act('p1','config',{ cfg: { rate: 2 } }); ok('only the host changes settings', g.r.R.cfg.rate, 1); g.r.destroy();
  }
  console.log(bad ? `${bad} of ${n} online checks failed` : `All ${n} online checks passed`); process.exit(bad ? 1 : 0);
})();
