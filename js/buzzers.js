/* Phones as buzzers. Each phone opens buzz.html and connects straight to this
   page; PeerJS's free public server is used only to introduce them. */
let B = null;                         // { peer, code, phones: Map(connId -> {conn,name,team}) }
let peerServer = null;                // set by tests to use a local server
const ROOM = (code)=> 'scibowl-reader-' + code.toLowerCase();
function loadScript(src){ return new Promise((ok, no)=>document.head.append(h('script', { src, onload: ok, onerror: ()=>no(new Error('Could not load ' + src)) }))); }

async function openBuzzers(){
  B = { state:'opening', phones: new Map() }; drawBuzzerCard();
  try {
    if (!window.Peer) await loadScript('vendor/peerjs.min.js');
    if (!window.qrcode) await loadScript('vendor/qrcode.js');
    const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    B.code = [...crypto.getRandomValues(new Uint8Array(6))].map(n=>alphabet[n % alphabet.length]).join('');
    const peer = B.peer = new Peer(ROOM(B.code), peerServer || undefined);
    peer.on('open', ()=>{ B.state = 'open'; drawBuzzerCard(); });
    peer.on('error', (e)=>{ if (B && B.peer === peer && B.state === 'opening'){ B.state = 'failed'; B.error = e.type || e.message; peer.destroy(); drawBuzzerCard(); } });
    // Phones already connected keep working without the server; new ones need it back.
    peer.on('disconnected', ()=>{ setTimeout(()=>{ if (B && B.peer === peer && B.state === 'open' && !peer.destroyed && peer.disconnected) peer.reconnect(); }, 3000); });
    peer.on('connection', (conn)=>{
      conn.on('data', (msg)=>onPhone(conn, msg));
      const gone = ()=>{ if (B && B.phones.delete(conn.connectionId)) drawBuzzerCard(); };
      conn.on('close', gone); conn.on('error', gone);
    });
  } catch(e){ B = { state:'failed', error: e.message, phones: new Map() }; drawBuzzerCard(); }
}
function onPhone(conn, msg){
  if (!B || !msg || typeof msg !== 'object') return;
  if (msg.type === 'join'){
    if (B.phones.size >= 12 && !B.phones.has(conn.connectionId)){ conn.send({ type:'full' }); return; }
    B.phones.set(conn.connectionId, { conn, name: String(msg.name || 'Player').trim().slice(0, 24) || 'Player', team: msg.team === 'B' ? 'B' : 'A' });
    drawBuzzerCard(); drawBuzzers();
  } else if (msg.type === 'buzz'){
    const p = B.phones.get(conn.connectionId);
    if (p && currentScreen === 'match' && M && isOpen()) buzz(p.team, p.name);
  }
}
function closeBuzzers(){ if (B && B.peer) B.peer.destroy(); B = null; drawBuzzerCard(); }
// Tell every phone what it can do now.
function drawBuzzers(){
  if (!B || !B.phones.size) return;
  const live = M && currentScreen === 'match';
  B.phones.forEach(p=>{
    try { p.conn.send({ type:'state', team: p.team, teams: { A: live ? M.labelA : prefs.teamAName, B: live ? M.labelB : prefs.teamBName },
      on: !!live && isOpen() && canBuzz(p.team), stage: live ? (isOpen() ? 'toss' : M.stage) : '', phase: live ? M.phase : 'waiting',
      by: live && M.phase === 'buzzed' && M.pending ? { team: M.pending.team, name: M.pending.player || label(M.pending.team), me: M.pending.player === p.name && M.pending.team === p.team } : null,
      score: live ? { A: M.scoreA, B: M.scoreB } : null }); } catch(e){}
  });
}
function drawBuzzerCard(){
  const box = $('buzzerCard'); if (!box) return;
  if (!B){
    const web = /^https?:$/.test(location.protocol);
    fill(box, h('p', { class:'hint', style:'margin-bottom:.8rem' }, web ? 'Players can buzz from their own phones, and results are kept for each player. Phones need internet access.' : 'Phones can only join when this site is on the web, for example on GitHub Pages. It is open from a file right now.'),
      btn('Set up phone buzzers', openBuzzers, '', { disabled: !web })); return;
  }
  if (B.state === 'opening'){ fill(box, h('p', { class:'hint' }, 'Opening a room…')); return; }
  if (B.state === 'failed'){ fill(box, h('p', { class:'hint err' }, `The room could not be opened (${B.error}). Check the internet connection.`), btn('Try again', ()=>{ B = null; openBuzzers(); })); return; }
  const url = new URL('buzz.html#' + B.code, location.href).href;
  const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
  const n = qr.getModuleCount(), cv = h('canvas', { width: (n + 8) * 5, height: (n + 8) * 5, role:'img', 'aria-label':'Code to scan with a phone', style:'width:170px;height:170px;border-radius:6px' }), c = cv.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height); c.fillStyle = '#000';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) c.fillRect((x + 4) * 5, (y + 4) * 5, 5, 5);
  fill(box, h('div', { class:'actions', style:'align-items:flex-start;gap:1.2rem' }, cv, h('div', { style:'flex:1;min-width:210px' },
    h('p', { class:'hint' }, 'Scan the code, or open'), h('p', { style:'overflow-wrap:anywhere;margin:.2rem 0 .8rem' }, url),
    h('p', { style:'margin:.2rem 0' }, 'Room code ', h('b', { class:'num' }, B.code)),
    h('p', { class:'hint', id:'phoneList' }, B.phones.size ? 'Joined: ' + [...B.phones.values()].map(p=>`${p.name} (${p.team === 'A' ? prefs.teamAName : prefs.teamBName})`).join(', ') : 'No phones have joined yet.'),
    h('div', { style:'margin-top:.8rem' }, btn('Close room', closeBuzzers, 'quiet')))));
}
