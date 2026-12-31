/* Playing online: connections, the lobby, and the live match screen.
   The host's page runs the Referee; every player, host included, sees the
   match through the same screen. PeerJS's public server introduces the
   browsers to each other, then they talk directly. */
let ON = null;                         // the current room, or null
const roomId = (code)=> 'scibowl-room-' + code.toLowerCase();
const cleanCode = (s)=> String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
const store = { get(k){ try { return sessionStorage.getItem(k); } catch(e){ return null; } }, set(k, v){ try { sessionStorage.setItem(k, v); } catch(e){} } };
const myPid = ()=>{ let p = store.get('sbPid'); if (!p){ p = newId() + newId(); store.set('sbPid', p); } return p; };
const peerLib = async ()=>{ if (!window.Peer) await loadScript('vendor/peerjs.min.js'); };
// Phones only allow speech that starts from a tap, so wake the voice on join.
function wakeVoice(){ voiceBroken = false; try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch(e){} }

class Room {
  constructor(){ this.pid = myPid(); this.s = null; this.chat = []; this.link = 'connecting'; this.offset = 0; this.rtt = 0; this.best = []; this.play = { qk: -1, heard: 0, done: false, sure: true }; this.tick = setInterval(()=>this.drawTimers(), 200); this.pinger = setInterval(()=>this.ping(), 4000); }
  inGame(){ return !!(this.s && this.s.m); }
  send(msg){ if (this.isHost) queueMicrotask(()=>this.ref && this.ref.recv(this.pid, msg)); else if (this.conn && this.conn.open) this.conn.send(msg); }
  act(t, x){ this.send({ t, qk: this.s && this.s.m && this.s.m.qk, ...x }); }
  ping(){ if (!this.isHost) this.send({ t:'ping', c: Date.now(), rtt: this.rtt }); }
  toHostTime(){ return Date.now() + this.offset; }

  /* ---------- hosting ---------- */
  async host(name, code, saved){
    this.isHost = true; this.name = name; this.code = code; this.conns = new Map(); this.tries = 0;
    this.ref = new Referee({ code, hostId: this.pid, send: (pid, msg)=>this.deliver(pid, msg), onSave: ()=>this.save() });
    if (saved) this.ref.restore(saved);
    this.openPeer(); this.ref.join(this.pid, name, 'A');
    if (!saved) this.save();
  }
  openPeer(){
    if (!this.relay) this.relay = new RelayHost(this.code, (c)=>this.wire(c), ()=>this.online());
    const peer = this.peer = new Peer(roomId(this.code), peerServer || undefined);
    peer.on('open', ()=>{ this.peerUp = true; this.tries = 0; this.online(); });
    peer.on('error', (e)=>{
      if (e.type === 'peer-unavailable' || e.type === 'webrtc' || this.peer !== peer) return;
      // Just after a reload the server can still think the old page holds the code.
      if (!this.peerUp && this.tries++ < 12 && e.type !== 'browser-incompatible'){ peer.destroy(); this.retry = setTimeout(()=>this.openPeer(), 3000); } else if (!this.peerUp) this.peerFailed = true;
      this.online();
    });
    peer.on('disconnected', ()=>{ setTimeout(()=>{ if (this.peer === peer && !peer.destroyed && peer.disconnected) peer.reconnect(); }, 3000); });
    peer.on('connection', (conn)=>this.wire(conn));
  }
  online(){ if (this.link === 'left') return; const was = this.link; this.link = this.peerUp || this.relay.up > 0 ? 'open' : this.peerFailed ? 'failed' : 'connecting'; if (this.link !== was) this.draw(); }
  // One player's connection, direct or relayed.
  wire(conn){
    let pid = null;
    conn.on('data', (msg)=>{
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'join'){
        if (msg.v !== ROOM_PROTOCOL){ conn.send({ t:'refused', why:'Your copy of the app is a different version from the host\'s. Reload the page, or get the same file from the host.' }); return; }
        const id = String(msg.pid || '').slice(0, 60); if (!id || id === this.pid) return;
        const old = this.conns.get(id); pid = id; this.conns.set(id, conn);
        if (old && old !== conn) old.close();
        if (!this.ref.join(id, msg.name, msg.seat)){ conn.send({ t:'refused', why:'This room is full.' }); this.conns.delete(id); pid = null; }
      } else if (pid && this.conns.get(pid) === conn) this.ref.recv(pid, msg);
    });
    const gone = ()=>{ if (pid && this.conns.get(pid) === conn){ this.conns.delete(pid); this.ref.leave(pid); } };
    conn.on('close', gone); conn.on('error', gone);
    conn.on('iceStateChanged', (st)=>{ if (st === 'failed' || st === 'closed') gone(); });
  }
  deliver(pid, msg){
    if (pid === this.pid){ setTimeout(()=>this.onMessage(msg), 0); return; }
    const c = this.conns.get(pid); if (c && c.open) try { c.send(msg); } catch(e){}
  }
  save(){ if (this.ref) dbPut('misc', { key:'room', at: Date.now(), code: this.code, name: this.name, pid: this.pid, R: this.ref.save() }); }

  /* ---------- joining ---------- */
  join(name, code, seat){ Object.assign(this, { isHost: false, name, code, seat, tries: 0 }); this.connect(); }
  connect(){
    clearTimeout(this.retry); clearTimeout(this.backup); if (this.peer) this.peer.destroy(); if (this.conn) this.conn.close();
    this.conn = null; const turn = this.turn = (this.turn || 0) + 1, mine = ()=> this.turn === turn && this.link !== 'left';
    let missing = false;
    const fail = (why, fatal)=>{
      if (!mine()) return;
      this.turn++; clearTimeout(this.retry); clearTimeout(this.backup); if (this.peer) this.peer.destroy(); this.peer = null; stopSpeech();
      if (fatal || this.tries++ >= (this.s ? 60 : 1)){ this.link = 'failed'; this.why = why; } else { this.link = this.s ? 'lost' : 'connecting'; this.retry = setTimeout(()=>this.connect(), 2000); }
      this.draw();
    };
    const use = (conn, how)=>{   // whichever route opens first wins
      if (!mine() || this.conn){ if (this.conn !== conn) conn.close(); return; }
      this.conn = conn; this.route = how; store.set('sbRoute', how); clearTimeout(this.retry); clearTimeout(this.backup); this.best = [];
      conn.on('data', (msg)=>{ if (!mine()) return; if (msg && msg.t === 'refused'){ this.s = null; fail(msg.why, true); return; } this.tries = 0; this.link = 'open'; this.onMessage(msg); });
      conn.on('close', ()=>fail('The connection to the host was lost.'));
      conn.send({ t:'join', v: ROOM_PROTOCOL, pid: this.pid, name: this.name, seat: this.seat }); for (let i = 0; i < 5; i++) setTimeout(()=>this.ping(), i * 250);
      if (how === 'relay' && this.peer){ this.peer.destroy(); this.peer = null; }
    };
    const relay = ()=>{ if (mine() && !this.conn && !relay.on){ relay.on = true; relayJoin(this.code, ()=>mine() && !this.conn, (c)=>use(c, 'relay')).catch(()=>{}); } };
    this.backup = setTimeout(relay, store.get('sbRoute') === 'relay' ? 0 : 3500);   // go straight to the relay where it was needed before
    this.retry = setTimeout(()=>fail(missing ? 'No open room has that code. Check it with the host.' : 'The host could not be reached. Check that their room is still open, then try again.'), 17000);
    const peer = this.peer = new Peer('scibowl-player-' + newId() + newId(), peerServer || undefined);
    peer.on('error', (e)=>{ if (!mine() || this.conn) return; if (e.type === 'peer-unavailable') missing = true; relay(); });
    peer.on('open', ()=>{
      const conn = peer.connect(roomId(this.code), { reliable: true });
      conn.on('open', ()=>use(conn, 'direct'));
      conn.on('iceStateChanged', (st)=>{ if (st !== 'failed') return; if (this.conn === conn) fail('The connection to the host was lost.'); else relay(); });
    });
  }
  leave(){
    this.link = 'left'; clearInterval(this.tick); clearInterval(this.pinger); clearTimeout(this.retry); stopSpeech();
    clearTimeout(this.backup); if (this.relay) this.relay.destroy();
    if (this.ref){ this.ref.destroy(); dbDel('misc', 'room'); }
    const p = this.peer; this.peer = null; if (this.conn) this.conn.close(); if (p) setTimeout(()=>p.destroy(), 100);
    ON = null; go('room');
  }

  /* ---------- messages from the referee ---------- */
  onMessage(msg){
    if (!msg || ON !== this) return;
    if (msg.t === 'state') this.onState(msg);
    else if (msg.t === 'seg') this.onSegment(msg);
    else if (msg.t === 'pong'){ const rtt = Date.now() - msg.c; this.best.push({ rtt, off: msg.h + rtt / 2 - Date.now() }); this.best = this.best.slice(-10); const b = this.best.reduce((a, x)=>x.rtt < a.rtt ? x : a); this.offset = b.off; this.rtt = b.rtt; }
    else if (msg.t === 'flush'){ const i = $('liveAnswer'); if (i && this.s.m && msg.qk === this.s.m.qk) this.answer(i.value); }
    else if (msg.t === 'note'){ toast(String(msg.text)); announce(String(msg.text)); }
    else if (msg.t === 'chat'){ this.chat.push({ from: String(msg.from), to: msg.to, text: String(msg.text) }); this.chat = this.chat.slice(-60); this.drawChat(); }
    else if (msg.t === 'final') this.onFinal(msg.m);
  }
  onState(s){
    const was = this.s, m = s.m, wm = was && was.m;
    this.s = s; this.at = performance.now();
    const fx = soundFor(was, s); if (fx) playSound(...fx);
    if (m && ['answering','judging','revealed','break'].includes(m.phase) && (!wm || wm.phase !== m.phase || wm.qk !== m.qk)){ stopSpeech(); this.play.stopped = m.qk; if (m.phase === 'revealed') this.revealedAt = performance.now(); }
    if (m && m.phase === 'answering' && m.buzz) announce(m.buzz.player + ' buzzed in');
    this.warned = m && wm && wm.qk === m.qk && wm.phase === m.phase ? this.warned : false;
    if (currentScreen !== 'room') return;
    if (!!m !== !!wm || !was) go('room'); else this.draw();
    if ($('teamsDialog')) drawTeams($('teamsDialog'), s);
  }
  onSegment(g){
    const box = $('liveText'), P = this.play;
    if (g.i === 0 || P.qk !== g.qk){ Object.assign(P, { qk: g.qk, heard: 0, done: false, sure: true }); if (box) box.textContent = ''; }
    if (P.stopped === g.qk) return;
    const base = P.heard, els = [];
    if (box && g.text){ let at = 0; wordsOf(g.text).forEach(w=>{ if (w.start > at) box.append(g.text.slice(at, w.start)); at = w.end; const el = h('span', { class:'word pending' }); el.innerHTML = richHtml(w.text); box.append(el); els.push(el); }); if (at < g.text.length) box.append(g.text.slice(at)); }
    let active = null, shown = -1;
    const reveal = (i)=>{ for (let k = shown + 1; k <= i; k++) if (els[k]) els[k].classList.remove('pending'); shown = Math.max(shown, i); if (active) active.classList.remove('active'); active = els[i]; if (active){ active.classList.add('active'); active.scrollIntoView({ block:'nearest' }); } P.heard = base + shown + 1; };
    const live = ()=> ON === this && P.qk === g.qk && P.stopped !== g.qk;
    const finish = ()=>{ if (!live()) return; if (els.length) reveal(els.length - 1); if (active) active.classList.remove('active'); P.sure = true; if (g.last) P.done = true; this.send({ t:'segDone', qk: g.qk, i: g.i }); };
    const silent = ()=>{ let k = 0; const step = ()=>{ if (!live()) return; if (k >= els.length){ finish(); return; } reveal(k++); setTimeout(step, 270 / g.rate); }; step(); };
    if (!canSpeak()){ silent(); return; }
    P.sure = false;
    say(g.spoken, { rate: g.rate, onWord: (c)=>{ if (!live()) return; P.sure = true; let w = 0; for (const x of g.map){ if (x.at <= c) w = x.word; else break; } if (els.length) reveal(w); }, onDone: (ok)=>{ if (!ok && !canSpeak()) silent(); else finish(); } });
  }
  async onFinal(m){
    stopSpeech();
    const pk = 'on' + hashId(m.id);
    if (!this.isHost){   // give these questions their own ids here, so results and review work on this device
      const map = {}, qs = {};
      Object.values(m.qs).forEach(q=>{ const u = pk + '.' + hashId(q.uid); map[q.uid] = u; qs[u] = { ...q, uid: u, packetId: pk }; });
      m.qs = qs; m.sets.forEach(s=>{ s.t = s.t && map[s.t]; s.b = s.b.map(u=>map[u]); }); m.log.forEach(e=>{ e.uid = map[e.uid]; }); m.skipped = (m.skipped || []).map(u=>map[u]); m.keepAs = pk;
    }
    m.me = this.s ? (this.s.players.find(p=>p.pid === this.pid) || {}).name : this.name; m.mePid = this.pid;
    if (m.log.some(e=>e.closed) && !S.sessions.some(x=>x.id === m.id)){
      const rows = [];
      m.log.filter(e=>e.closed).forEach(e=>e.attempts.forEach(a=>{ const q = m.qs[e.uid]; rows.push(attemptFrom(q, q.packetId, { sessionId: m.id, mode:'match', who: a.pid === this.pid ? 'Me' : a.player, outcome: a.outcome, interrupted: a.interrupted, heard: a.heard, total: a.total, sure: a.sure, seconds: a.seconds, typed: a.typed || '' })); }));
      const session = { id: m.id, at: m.startedAt, m }; S.sessions.unshift(session); dbPut('sessions', session); recordAttempts(rows);
    }
    if (currentScreen === 'room') go('end', m); else toast('The online match is over. It is saved under Progress.');
  }

  /* ---------- actions ---------- */
  buzz(){
    const m = this.s.m, P = this.play; if (!m || !m.canBuzz || this.pressed === m.qk) return;
    this.pressed = m.qk; const b = $('liveBuzz'); if (b){ b.disabled = true; b.textContent = 'Buzzing…'; }
    this.act('buzz', { at: this.toHostTime(), rtt: this.rtt, heard: P.qk === m.qk ? P.heard : 0, done: P.done || m.phase === 'live', sure: P.sure });
  }
  answer(text){ if (this.sent === this.s.m.qk + this.s.m.phase) return; if (this.s.m.stage === 'bonus' && !text.trim()) return; this.sent = this.s.m.qk + this.s.m.phase; this.act('answer', { text, heard: this.play.heard, done: this.play.done }); }
  draw(){ if (currentScreen === 'room' && ON === this) drawRoom(); }
  drawTimers(){
    if (!this.s || !this.s.m || currentScreen !== 'room') return;
    const m = this.s.m, gone = (performance.now() - this.at) / 1000, left = m.left == null ? null : Math.max(0, m.left - gone);
    const num = $('liveTimer'), bar = $('liveBar');
    if (num){ num.textContent = left == null ? '' : Math.ceil(left); num.classList.toggle('low', left != null && left <= Math.min(5, m.total * .4)); bar.style.width = left == null ? '0%' : left / m.total * 100 + '%'; }
    if (m.stage === 'bonus' && m.phase === 'live' && left <= 5 && left > 0 && m.total >= 10 && !this.warned){ this.warned = true; say('Five seconds'); }
    const c = $('liveClock'); if (c && m.clock) c.textContent = m.phase === 'break' ? `Break ${mmss(m.clock.restLeft - gone)}` : m.clock.over ? `Half ${m.clock.half}: last question` : `Half ${m.clock.half}  ${mmss(m.clock.left - gone)}`;
  }
  drawChat(){
    const box = $('chatLog'); if (!box) return;
    fill(box, this.chat.length ? this.chat.map(c=>h('p', {}, h('b', {}, c.from), c.to === 'team' ? h('span', { class:'muted' }, ' (team)') : '', ': ' + c.text)) : h('p', { class:'hint' }, 'No messages yet.')); box.scrollTop = box.scrollHeight;
  }
}

/* ---------- entry screen ---------- */
RENDER.room = function(opts){
  if (opts && opts.code && ON && ON.code !== opts.code) ON.leave();
  if (ON){ $('screen-room').replaceChildren(); drawRoom(); return; }
  roomEntry(opts && opts.code);
};
async function roomEntry(code){
  const root = $('screen-room'), rec = await dbGet('misc', 'room');
  if (ON || currentScreen !== 'room') return;
  root.classList.remove('live');
  const name = h('input', { type:'text', value: prefs.playerName || '', maxlength: 24, autocomplete:'nickname', placeholder:'What your teammates call you' });
  const codeIn = h('input', { type:'text', value: cleanCode(code), maxlength: 6, autocomplete:'off', autocapitalize:'characters', placeholder:'6 letters and numbers' });
  const seat = select([['play','Play'],['watch','Just watch']], 'play');
  const begin = async (fn)=>{
    const n = name.value.trim(); if (!n){ toast('Enter your name first.'); name.focus(); return; }
    savePrefs({ playerName: n }); wakeVoice();
    try { await peerLib(); } catch(e){ toast(e.message); return; }
    ON = new Room(); fn(n); go('room');
  };
  const joinIt = ()=>{ const c = cleanCode(codeIn.value); if (c.length < 6){ toast('Enter the 6-character room code.'); codeIn.focus(); return; } begin(n=>ON.join(n, c, seat.value)); };
  codeIn.addEventListener('keydown', (e)=>{ if (e.key === 'Enter') joinIt(); });
  const joinCard = h('section', {}, h('h2', {}, 'Join a room'), field('Room code', codeIn), field('Join to', seat), btn('Join room', joinIt, code ? 'primary' : ''));
  const makeCard = h('section', {}, h('h2', {}, 'Start a room'), h('p', { class:'hint', style:'margin-bottom:.8rem' }, 'You are the moderator, and you can play too. Your browser runs the match, so keep this page open until it ends.'), btn('Create room', ()=>begin(n=>ON.host(n, newRoomCode())), code ? '' : 'primary'));
  fill(root, h('div', { class:'page' }, h('h1', {}, 'Play online'), h('p', { class:'hint' }, 'Practice with your team or scrimmage another one. Everyone hears the same question at the same time on their own device.'),
    rec && rec.R && rec.R.teams && Date.now() - rec.at < DAY / 2 && h('div', { class:'notice' }, h('div', {}, h('b', {}, `Your room ${rec.code} was still open`), h('p', { class:'hint' }, 'Reopen it and everyone else reconnects by themselves.')),
      h('div', { class:'actions' }, btn('Discard', async ()=>{ await dbDel('misc','room'); roomEntry(code); }, 'quiet'), btn('Reopen room', async ()=>{ wakeVoice(); try { await peerLib(); } catch(e){ toast(e.message); return; } store.set('sbPid', rec.pid); ON = new Room(); ON.host(rec.name, rec.code, rec.R); go('room'); }, 'primary'))),
    h('div', { style:'margin-top:1.6rem;max-width:420px' }, field('Your name', name)), h('div', { class:'two' }, code ? [joinCard, makeCard] : [makeCard, joinCard]), h('div', { style:'margin-top:1.2rem' }, btn('Check my connection', connectionDialog, 'text'))));
}
function newRoomCode(){ const a = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; return [...crypto.getRandomValues(new Uint8Array(6))].map(n=>a[n % a.length]).join(''); }

/* ---------- lobby ---------- */
let pick = { packets: new Set(), cats: null, count: 0, more: false };
document.addEventListener('menuclosed', ()=>{ if (ON && ON.s) ON.draw(); });
function drawRoom(){
  const root = $('screen-room'), s = ON.s;
  root.classList.toggle('live', !!(s && s.m));
  document.body.classList.toggle('playing', !!(s && s.m));
  if (!s || (ON.link !== 'open' && !ON.isHost && ON.link !== 'lost')){
    const failed = ON.link === 'failed';
    fill(root, h('div', { class:'page' }, !failed && h('div', { class:'buzzer small' }), h('h1', {}, failed ? 'Could not join' : 'Connecting…'), h('p', { class:'hint', style:'margin-bottom:1rem' }, failed ? ON.why : `Looking for room ${ON.code}`), h('div', { class:'actions' }, failed && btn('Try again', ()=>{ ON.tries = 0; ON.link = 'connecting'; ON.connect(); drawRoom(); }, 'primary'), btn('Back', ()=>ON.leave())))); return;
  }
  if (s.m) drawLive(root, s); else if (s.paused) drawPaused(root, s); else drawLobby(root, s);
}
function drawPaused(root, s){
  const host = s.you === s.host, on = s.players.filter(p=>p.online).length;
  fill(root, h('div', { class:'page' }, h('h1', {}, 'Match paused'), linkNotice(), h('p', { class:'hint', style:'margin-bottom:1rem' }, host ? 'Players reconnect by themselves within a few seconds. Continue when everyone is back.' : 'The host is back. The match will continue shortly.'),
    h('p', {}, `${on} of ${s.players.length} here: `, s.players.map((p, i)=>[i ? ', ' : '', h('span', { class: p.online ? '' : 'muted' }, p.name + (p.online ? '' : ' (offline)'))])),
    host && h('div', { class:'actions' }, btn('Continue match', ()=>{ ON.ref.resume(); }, 'primary'), btn('End and send results', ()=>{ ON.ref.resumePending = false; ON.ref.finish(); }, 'quiet'))));
}
function linkNotice(){
  if (ON.link === 'lost') return h('div', { class:'notice warn', style:'margin:0 0 .6rem' }, h('p', { class:'hint' }, 'Lost the host. Reconnecting…'));
  if (ON.isHost && ON.link === 'failed') return h('div', { class:'notice warn' }, h('p', { class:'hint' }, 'The room could not go online, so nobody can join. Check your internet connection.'), btn('Try again', ()=>{ ON.tries = 0; ON.peerFailed = false; ON.link = 'connecting'; ON.openPeer(); drawRoom(); }));
  if (ON.isHost && ON.link !== 'open') return h('div', { class:'notice' }, h('p', { class:'hint' }, 'Going online…'));
  return null;
}
function drawLobby(root, s){
  if (openMenu && root.contains(openMenu.button)) return;   // redrawn when the menu closes
  const host = s.you === s.host, focus = document.activeElement && root.contains(document.activeElement) ? document.activeElement.id : '', scroll = root.scrollTop;
  if (typing({ target: document.activeElement || document.body }) && root.contains(document.activeElement) && !['chatText'].includes(focus) && document.activeElement.tagName === 'INPUT'){ clearTimeout(ON.redraw); ON.redraw = setTimeout(()=>ON && ON.draw(), 1200); drawTeams($('seats'), s); return; }   // don't interrupt someone typing a team name
  const draft = $('chatText') ? $('chatText').value : '';
  const web = /^https?:$/.test(location.protocol), url = location.href.split('#')[0] + '#room=' + s.code;
  const cfg = (c)=>ON.act('config', { cfg: c }), scrim = s.mode === 'scrimmage';
  const invite = web ? `Join my Science Bowl room: ${url}` : `Open buzzyapp.html, choose Play online, and join room ${s.code}`;
  fill(root, h('div', { class:'page' }, h('div', { class:'actions spread' }, h('div', {}, h('h1', {}, 'Room ', h('span', { class:'roomcode', id:'roomCode' }, s.code)), h('p', { class:'hint' }, web ? 'Send teammates the invite link.' : 'Send teammates the buzzyapp.html file and this code. They open the file, choose Play online, and enter the code.')),
      h('div', { class:'actions' }, btn(web ? 'Copy invite link' : 'Copy invite', async ()=>{ try { await navigator.clipboard.writeText(invite); toast('Copied.'); } catch(e){ dialog('Invite', h('p', { style:'overflow-wrap:anywhere' }, invite), (c)=>btn('Close', c)); } }, 'primary'), btn(host ? 'Close room' : 'Leave', ()=> host ? confirmBox('Close this room?', 'Everyone will be disconnected.', 'Close room', ()=>ON.leave()) : ON.leave(), 'quiet'))),
    linkNotice(),
    h('section', { class:'card wide' }, h('h2', {}, scrim ? 'Scrimmage' : 'Team practice'),
      h('p', { class:'hint', style:'margin-bottom:.9rem' }, scrim ? 'Up to five players per team, with four playing at a time. A neg gives every other team 4 points. ' + (s.cfg.bossup ? 'Bonuses are bossups: any team can buzz, for 4 points.' : 'Only the team that wins a toss-up gets its bonus.') : 'Everyone is on one team and buzzes for themselves. ' + (s.cfg.bossup ? 'Bonuses are bossups: anyone can buzz, for 4 points.' : 'Bonuses are answered together through the captain.') + (host ? ' Add a team to make it a scrimmage.' : '')),
      h('div', { id:'seats' })),
    host ? hostSetup(s, cfg, scrim) : h('section', {}, h('p', { class:'hint' }, 'Waiting for the host to start. ', h('b', {}, s.cfg.answers === 'typed' ? 'Answers are typed.' : 'Answers are spoken, so be on a call together.'))),
    h('section', { class:'card' }, h('h2', {}, 'Chat'), h('div', { id:'chatLog', class:'chatlog' }), chatForm(s, draft), h('div', { style:'margin-top:.8rem' }, btn('Test my sound', ()=>{ wakeVoice(); say('Toss-up, Chemistry, Short Answer. Can you hear this?', { rate: s.cfg.rate, onDone: (ok)=>{ if (!ok) toast('No voice played. You will see the words instead.'); } }); }, 'text')))));
  drawTeams($('seats'), s); ON.drawChat(); root.scrollTop = scroll;
  if (focus && $(focus)) $(focus).focus();
}
/* Teams and who is on them. Used in the lobby, and in a dialog during a match. */
const teamColor = (s, id)=>{ const i = s.teams.findIndex(t=>t.id === id); return i < 0 ? '' : 'tc' + i % 8; };
function drawTeams(box, s){
  if (!box) return;
  if (openMenu && box.contains(openMenu.button)) return;
  const a = document.activeElement; if (a && box.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'SELECT')) return;   // don't interrupt a rename
  const host = s.you === s.host, scrim = s.mode === 'scrimmage', me = s.players.find(p=>p.pid === s.you) || {}, live = !!s.m;
  const isTeam = (id)=>s.teams.some(t=>t.id === id), short = (n)=>n.length > 18 ? n.slice(0, 17) + '…' : n;
  const person = (p)=>{
    const t = p.seat, mine = p.pid === s.you, cap = s.captains[t] === s.you, on = isTeam(t);
    const sit = (seat)=>()=>ON.act('seat', { pid: p.pid, seat });
    const items = [
      ...(host || (mine && !live) ? s.teams.filter(x=>x.id !== t).map(x=>['Move to ' + short(x.name), sit(x.id)]) : []),
      on && !p.bench && s.captains[t] !== p.pid && (host || (cap && !live)) && ['Make captain', ()=>ON.act('captain', { pid: p.pid })],
      on && scrim && (host || (!live && (cap || mine))) && [p.bench ? 'Put in' : 'Bench', ()=>ON.act('bench', { pid: p.pid })],
      host && p.pid === s.host && t !== 'mod' && ['Moderate only', sit('mod')],
      (host || (mine && !live)) && t !== 'watch' && ['Watch', sit('watch')]
    ].filter(Boolean);
    const notes = [mine && 'you', p.pid === s.host && 'host', t === 'mod' && 'moderating', p.bench && 'bench', !p.online && 'offline'].filter(Boolean).join(', ');
    return h('li', {}, h('span', { class:'who' }, p.name, s.captains[t] === p.pid && icon('star', 'Captain'), notes && h('small', {}, notes)), items.length > 0 && menu('Options for ' + p.name, items));
  };
  const people = (ps)=>h('ul', {}, ps.map(person), !ps.length && h('li', { class:'muted' }, 'Nobody yet'));
  const team = (t)=>{
    const ps = s.players.filter(p=>p.seat === t.id);
    const name = host ? h('input', { type:'text', class:'teamname', value: t.name, maxlength: 30, 'aria-label': 'Name of ' + t.name, onchange: (e)=>{ const v = e.target.value; e.target.blur(); ON.act('renameTeam', { id: t.id, name: v }); }, onkeydown: (e)=>{ if (e.key === 'Enter') e.target.blur(); } }) : h('h3', {}, t.name);
    return h('div', { class:'seatcol ' + teamColor(s, t.id) }, h('div', { class:'teamhead' }, h('span', { class:'lampdot' }), name, host && s.teams.length > 1 && btn(icon('cross'), ()=>{
      const go = ()=>ON.act('deleteTeam', { id: t.id }), pts = live && (s.m.teams.find(x=>x.id === t.id) || {}).score;
      if (!ps.length && !pts) go(); else confirmBox(`Delete ${t.name}?`, s.teams.length === 2 ? 'Its players join the remaining team, and the room becomes a team practice.' : 'Its players move to Watching. You can put them on another team.', 'Delete team', go); }, 'icon', { 'aria-label': 'Delete ' + t.name, title: 'Delete ' + t.name })),
      people(ps), !live && me.seat !== t.id && btn('Sit here', ()=>ON.act('seat', { seat: t.id }), 'mini'));
  };
  const rest = s.players.filter(p=>!isTeam(p.seat));
  fill(box, h('div', { class:'seatgrid' }, s.teams.map(team), rest.length > 0 && h('div', { class:'seatcol' }, h('div', { class:'teamhead' }, h('h3', {}, 'Not playing')), h('ul', {}, rest.map(person)))),
    host && h('div', { class:'actions', style:'margin-top:1rem' }, btn([icon('plus'), 'Add team'], ()=>ON.act('addTeam'), '', { disabled: s.teams.length >= MAX_TEAMS }), !live && h('p', { class:'hint' }, me.seat === 'mod' ? 'You are moderating without playing, so you see each answer as it is read.' : 'You are the moderator and playing, so answers stay hidden from you too. To see them, open the menu by your name and choose Moderate only.')));
}
function teamsDialog(){ const body = h('div', { id:'teamsDialog' }); dialog('Teams', body, (close)=>btn('Done', close, 'primary'), true); drawTeams(body, ON.s); }
function hostSetup(s, cfg, scrim){
  if (!pick.packets.size && S.packets.length) pick.packets.add(S.packets[0].id);
  const chosen = S.packets.filter(p=>pick.packets.has(p.id)), boss = s.cfg.bossup, kinds = scrim && !boss && prefs.kinds === 'bonus' ? 'pairs' : prefs.kinds;
  const every = S.packets.length > 2 && chosen.length === S.packets.length;
  const topics = [...new Set(chosen.flatMap(p=>p.questions.map(q=>q.category)))].sort(), cats = pickedTopics(topics, pick.cats);
  const make = ()=>{
    const ok = (q)=>q.answer, inTopic = (q)=>!cats || cats.has(q.category); let sets = kinds === 'pairs' ? setsForTopics(chosen.flatMap(p=>buildSets(p.questions.filter(ok))), cats).filter(x=>x.tossup || !scrim || boss) : chosen.flatMap(p=>p.questions).filter(q=>ok(q) && inTopic(q) && (q.kind === 'BONUS') === (kinds === 'bonus')).map(q=>q.kind === 'BONUS' ? { tossup: null, bonuses:[q] } : { tossup: q, bonuses: [] });
    sets = sets.map(x=>({ tossup: x.tossup && { ...x.tossup, packetId: x.tossup.uid.split('.')[0] }, bonuses: x.bonuses.map(b=>({ ...b, packetId: b.uid.split('.')[0] })) }));
    if (prefs.shuffle) sets = shuffled(sets); return pick.count ? sets.slice(0, pick.count) : sets; };
  const total = make().length, redraw = ()=>ON.draw(), seen = chosen.flatMap(p=>p.questions).filter(q=>statusOf(q.uid) && (!cats || cats.has(q.category))).length;
  return h('section', { class:'card' }, h('h2', {}, 'Match setup'),
    S.packets.length ? h('div', { class:'field' }, h('p', { class:'label' }, 'Packets'), h('div', { class:'chips', role:'group', 'aria-label':'Packets' }, S.packets.length > 2 && chip('All packets', every, ()=>{ pick.packets = new Set(S.packets.map(p=>p.id)); redraw(); }), S.packets.map(p=>chip(packetName(p), !every && pick.packets.has(p.id), ()=>{ if (every) pick.packets = new Set([p.id]); else pick.packets.has(p.id) ? pick.packets.delete(p.id) : pick.packets.add(p.id); redraw(); })))) : h('p', { class:'hint err', style:'margin-bottom:.8rem' }, 'Add a packet on the Packets screen first.'),
    topics.length > 1 && topicChips(topics, pick.cats, (v)=>{ pick.cats = v; redraw(); }),
    seen > 0 && h('p', { class:'hint', style:'margin-bottom:.8rem' }, `You have already answered ${plural(seen, 'question')} here, which gives you an edge. An unplayed packet is fairer.`),
    h('div', { class:'grid2' }, field('Questions', select([['pairs','Toss-ups with bonuses'],['toss','Toss-ups only'], ...(scrim && !boss ? [] : [['bonus', boss ? 'Bossups only' : 'Bonuses only']])], kinds, (v)=>{ savePrefs({ kinds: v }); redraw(); })),
      field('Format', select(Object.entries(FORMATS).map(([k, v])=>[k, v[0]]), s.cfg.format, (v)=>cfg({ format: v })))),
    check('Bossups: open every bonus to all teams, worth 4 points, and anyone can buzz', boss, (v)=>cfg({ bossup: v })),
    h('details', { class:'more', open: pick.more || null, ontoggle: (e)=>{ pick.more = e.target.open; } }, h('summary', {}, 'More options'),
      h('div', { class:'grid2' }, field('Answers', select([['typed','Typed, checked automatically'],['spoken','Spoken on a call, judged by a person']], s.cfg.answers, (v)=>cfg({ answers: v })), s.cfg.answers === 'typed' ? (scrim ? 'You can overrule the result once the answer is shown.' : 'Anyone can overrule the result once the answer is shown.') : scrim ? 'You judge each answer, so choose Moderate only in the menu by your name.' : 'Say it out loud, then mark yourself.'),
        s.cfg.answers === 'typed' && field('Seconds to type after a buzz', numberInput(s.cfg.typeSecs, 3, 60, (v)=>cfg({ typeSecs: v }))),
        field('How many sets (0 for all)', numberInput(pick.count, 0, 999, (v)=>{ pick.count = v; setTimeout(redraw); })), field('Reading speed for everyone', numberInput(s.cfg.rate, 0.5, 2, (v)=>cfg({ rate: v }), 0.05))),
      check('Shuffle the order', prefs.shuffle, (v)=>savePrefs({ shuffle: v })),
      !scrim && check('Let teammates keep trying after a miss', s.cfg.keepGoing, (v)=>cfg({ keepGoing: v })),
      (!scrim || boss) && check('Read the bonus even when the toss-up is missed', s.cfg.everyBonus, (v)=>cfg({ everyBonus: v }))),
    h('div', { class:'actions spread', style:'margin-top:1rem' }, h('p', { class:'hint', style:'flex:1;min-width:200px' }, s.whyNot || `${plural(total, 'set')} ready`), btn('Start match', ()=>{ const why = ON.ref.start(withTopics(chosen.length > 3 ? plural(chosen.length, 'packet') : chosen.map(packetName).join(', '), cats), make()); if (why) toast(why); }, 'primary', { id:'startOnline', disabled: !!s.whyNot || !total })));
}
function chatForm(s, draft){
  const me = s.players.find(p=>p.pid === s.you) || {}, i = h('input', { type:'text', id:'chatText', maxlength: 300, value: draft || '', 'aria-label':'Message', placeholder: s.m ? 'Message your team' : 'Message everyone' });
  const send = (to)=>{ if (!i.value.trim()) return; ON.act('chat', { to, text: i.value }); i.value = ''; };
  i.addEventListener('keydown', (e)=>{ if (e.key === 'Enter'){ e.preventDefault(); send(s.m && s.teams.some(t=>t.id === me.seat) ? 'team' : 'all'); } if (e.key === 'Escape') i.blur(); });
  return h('div', { class:'chatrow' }, i, s.m && s.teams.some(t=>t.id === me.seat) && btn('Team', ()=>send('team'), 'mini'), btn(s.m ? 'All' : 'Send', ()=>send('all'), 'mini'));
}

/* ---------- live match ---------- */
function drawLive(root, s){
  const m = s.m;
  if (!$('liveText')){
    fill(root, h('div', { class:'livebody' },
      h('aside', { class:'livescores', id:'liveScores', 'aria-label':'Scores' }),
      h('div', { class:'livemain', id:'liveMain' },
        h('div', { class:'livetop' }, h('div', { class:'num muted', id:'liveAt' }), h('div', { class:'clock', id:'liveClock' }), h('div', { class:'livetimer' }, h('div', { class:'timer-bar' }, h('div', { class:'timer-fill', id:'liveBar' })), h('div', { class:'timer-num', id:'liveTimer', role:'timer' }))),
        h('div', { class:'stage-meta', id:'liveMeta' }),
        h('div', { class:'stage' }, h('div', { id:'liveNotice' }), h('div', { class:'qtext', id:'liveText' }), h('div', { class:'buzz-flag', id:'liveFlag', hidden: true }), h('div', { id:'liveResult', class:'liveresult' })), h('div', { class:'controls', id:'liveControls' })),
      h('aside', { class:'liveside' }, h('div', { id:'chatLog', class:'chatlog', 'aria-live':'polite' }), chatForm(s))));
    ON.drawChat(); ON.lastKey = '';
  }
  const prac = s.mode === 'practice', key = m.qk + m.phase, me = s.players.find(p=>p.pid === s.you) || {}, host = s.you === s.host, nameOf = (id)=>(s.teams.find(t=>t.id === id) || {}).name || '';
  fill($('liveNotice'), linkNotice());
  $('liveAt').textContent = `${m.at} of ${m.of}`; $('liveClock').hidden = !m.clock;
  const endBtn = host ? btn('End match', ()=>confirmBox('End this match for everyone?', 'Everyone gets the results so far.', 'End match', ()=>ON.act('end')), 'mini quiet') : btn('Leave', ()=>confirmBox('Leave this match?', 'You can come back with the same room code.', 'Leave', ()=>ON.leave()), 'mini quiet');
  fill($('liveMeta'), m.q && (m.bossup ? h('span', { class:'badge bonus' }, 'Bossup') : kindBadge(m.q)), m.q && h('span', {}, [m.q.category, m.q.type].filter(Boolean).join(', ') + (m.bossup ? ', open to everyone' : m.stage === 'bonus' && !prac ? ` for ${nameOf(m.bonusTeam)}` : '')), h('span', { class:'push' }), host && btn('Teams', teamsDialog, 'mini quiet'), endBtn);
  const flag = $('liveFlag'); flag.hidden = !m.buzz; if (m.buzz){  flag.textContent = m.phase === 'judging' ? `${m.buzz.player} answered${m.buzz.typed ? `: ${m.buzz.typed}` : ''}` : `${m.buzz.player}${prac ? '' : ', ' + nameOf(m.buzz.team)}`; }
  $('liveMain').className = 'livemain' + (m.buzz ? ' flood ' + teamColor(s, m.buzz.team) : '');   // the lamp
  if (m.q && m.q.question && (m.phase === 'revealed' || (me.seat === 'mod' && m.phase === 'live'))) $('liveText').innerHTML = richHtml(m.q.question);
  if (m.phase === 'break' || s.m.paused) $('liveText').textContent = '';
  const res = $('liveResult');
  if (m.phase === 'break') fill(res, h('h1', {}, 'Halftime'));
  else fill(res, m.q && m.q.answer && h('div', { class:'answer-box' }, h('b', {}, 'Answer: '), h('span', { rich: m.q.answer })),
    m.phase === 'revealed' && (m.attempts.length ? m.attempts.map((a, i)=>h('div', { class:'attempt' }, h('span', { class: a.outcome === 'correct' ? 'ok' : 'err' }, icon(a.outcome === 'correct' ? 'check' : 'cross'), ` ${a.player}${a.typed ? `: "${a.typed}"` : ''}, ${ { correct:'correct', neg:'neg', wrong:'wrong' }[a.outcome]}`), a.canRule && btn(a.outcome === 'correct' ? 'Change to wrong' : 'Count it', ()=>ON.act('rule', { i, ok: a.outcome !== 'correct' }), 'mini'))) : h('p', { class:'hint' }, 'Nobody answered.')));
  // Controls are rebuilt only when the situation changes, so typing is never interrupted.
  const need = [key, m.canBuzz, m.canAnswer, m.canJudge, m.ready.join(), ON.link, s.cfg.answers, me.seat, me.bench, s.players.length, prac].join('|');
  if (need !== ON.lastKey){ ON.lastKey = need; liveControls(s, m, me, host, prac, nameOf); }
  const pill = (p)=>{ const lost = m.out.includes(p.pid), ready = m.phase === 'revealed' && m.ready.includes(p.pid), note = p.bench ? 'bench' : !p.online ? 'offline' : lost ? 'out' : '';
    return h('div', { class:'pill' + (p.online ? '' : ' off') + (lost ? ' lost' : '') + (m.buzz && m.buzz.pid === p.pid ? ' hot' : '') }, h('span', { class:'bulb' }), h('span', { class:'pname' }, p.name), s.captains[p.seat] === p.pid && icon('star', 'Captain'), ready && icon('check', 'Ready'), note && h('small', { class:'muted' }, note)); };
  fill($('liveScores'), m.teams.map(t=>h('div', { class:`scorecard ${teamColor(s, t.id)}` }, h('div', { class:'tname' }, t.name), h('div', { class:'tscore' }, t.score), h('div', { class:'livepeople' }, s.players.filter(p=>p.seat === t.id).map(pill)))));
  ON.drawTimers();
}
function liveControls(s, m, me, host, prac, nameOf){
  const box = $('liveControls'), plays = s.teams.some(t=>t.id === me.seat) && !me.bench, kbd = (k)=>h('kbd', {}, k), old = $('liveAnswer');
  const keep = old && ON.answerKey === m.qk + m.stage ? old.value : '';
  let kids = [], focus = false;
  if (m.phase === 'break') kids = [host ? btn('Start second half', ()=>ON.act('half'), 'primary') : h('p', { class:'hint' }, 'Waiting for the second half.')];
  else if (m.canAnswer && s.cfg.answers === 'typed'){
    const i = h('input', { type:'text', id:'liveAnswer', maxlength: 200, value: keep, autocomplete:'off', autocapitalize:'off', spellcheck:'false', 'aria-label':'Your answer', placeholder: m.stage === 'bonus' ? 'Your team\'s answer' : 'Your answer', style:'max-width:420px', onkeydown: (e)=>{ if (e.key === 'Enter'){ e.preventDefault(); e.stopPropagation(); ON.answer(i.value); } } });
    ON.answerKey = m.qk + m.stage; focus = true; kids = [i, h('button', { type:'button', class:'primary', onclick: ()=>ON.answer(i.value) }, 'Submit', kbd('Enter'))];
  } else if (m.canAnswer) kids = [h('button', { type:'button', class:'primary', onclick: ()=>ON.act('said', { heard: ON.play.heard, done: ON.play.done }) }, 'I\'ve said it', kbd('Space'))];
  else if (m.canJudge) kids = [h('button', { type:'button', class:'good', onclick: ()=>ON.act('judge', { ok: true }) }, 'Correct', kbd('C')), h('button', { type:'button', class:'bad', onclick: ()=>ON.act('judge', { ok: false }) }, 'Wrong', kbd('X'))];
  else if (m.phase === 'revealed'){
    const r = m.ready.includes(s.you), who = s.players.filter(p=>p.online && !p.bench && p.pid !== s.host && s.teams.some(t=>t.id === p.seat));
    kids = host ? [h('button', { type:'button', class:'primary', onclick: ()=>ON.act('next') }, 'Next question', kbd('Space')), who.length > 0 && h('p', { class:'hint inline' }, `${who.filter(p=>m.ready.includes(p.pid)).length} of ${who.length} ready`)]
      : [plays && h('button', { type:'button', class:'primary', disabled: r, onclick: ()=>ON.act('ready') }, r ? 'Waiting for the host' : 'Ready', !r && kbd('Space')), null];
  }
  else if (m.open && plays && ['reading','live'].includes(m.phase)) kids = [h('button', { type:'button', id:'liveBuzz', class:'buzz-btn ' + teamColor(s, me.seat), disabled: !m.canBuzz, onpointerdown: (e)=>{ e.preventDefault(); ON.buzz(); }, onclick: ()=>ON.buzz() }, m.canBuzz ? 'Buzz' : 'Locked out', m.canBuzz && kbd('Space'))];
  else kids = [h('p', { class:'hint' }, m.phase === 'answering' ? `${m.buzz.player} is answering` : m.phase === 'judging' ? 'Waiting for a ruling' : m.open ? 'Listening' : m.stage === 'bonus' && plays && (prac || m.bonusTeam === me.seat) ? 'Talk it over. Your captain gives the answer.' : m.stage === 'bonus' ? `${nameOf(m.bonusTeam)} is working on the bonus` : 'Listening')];
  if (host && ['reading','live'].includes(m.phase)) kids.push(btn('Show answer', ()=>ON.act('show'), 'quiet', { title:'End this question and show its answer' }));
  if (host && ['reading','live','answering','judging'].includes(m.phase)) kids.push(btn('Skip question', ()=>ON.act('skip'), 'quiet', { title:'Throw this question out. It will not count.' }));
  fill(box, kids); if (focus) $('liveAnswer').focus();
}
document.addEventListener('keydown', (e)=>{
  if (currentScreen !== 'room' || !ON || !ON.inGame() || e.ctrlKey || e.metaKey || e.altKey || typing(e) || document.querySelector('dialog[open]')) return;
  const m = ON.s.m, k = e.key.toLowerCase(), space = e.code === 'Space';
  if (space && e.target.tagName === 'BUTTON' && e.target.matches(':focus-visible') && !m.canBuzz) return;
  if (space) e.preventDefault(); if (e.repeat) return;
  if (space && m.canBuzz) ON.buzz();
  else if (space && m.canAnswer && ON.s.cfg.answers === 'spoken') ON.act('said', { heard: ON.play.heard, done: ON.play.done });
  else if (space && m.phase === 'revealed' && performance.now() - (ON.revealedAt || 0) > 700) ON.act(ON.s.you === ON.s.host ? 'next' : 'ready');
  else if (m.canJudge && (k === 'c' || k === 'x')) ON.act('judge', { ok: k === 'c' });
  else if (k === 'n' && m.phase === 'revealed') ON.act('next');
});
