/* The phone side of phone buzzers. */
const el = (id)=>document.getElementById(id);
const saved = (()=>{ try { return JSON.parse(localStorage.getItem('scibowlBuzzer') || '{}'); } catch(e){ return {}; } })();
el('code').value = decodeURIComponent(location.hash.slice(1)).replace(/[^a-z0-9]/gi, '').slice(0, 6).toUpperCase();
el('name').value = saved.name || ''; el('team').value = saved.team || 'A';
let peer, conn, me, joined = false, tries = 0;

function connect(){
  el('msg').textContent = 'Connecting…';
  peer = new Peer(undefined, window.peerServer || undefined);
  const fail = (text)=>{
    if (joined && tries++ < 5){ el('info').textContent = 'Connection lost. Trying again…'; big(false, 'Wait'); try { peer.destroy(); } catch(e){} setTimeout(connect, 1500); return; }
    joined = false; el('join').hidden = false; el('top').hidden = el('big').hidden = true; el('msg').textContent = text;
  };
  peer.on('error', (e)=>fail(e.type === 'peer-unavailable' ? 'No room has that code. Check the code on the main screen.' : 'Could not connect. Check your internet connection.'));
  peer.on('open', ()=>{
    conn = peer.connect('scibowl-reader-' + me.code.toLowerCase(), { reliable: true });
    conn.on('open', ()=>{ joined = true; tries = 0; conn.send({ type:'join', name: me.name, team: me.team }); el('join').hidden = true; el('top').hidden = el('big').hidden = false; el('who').textContent = me.name; });
    conn.on('data', draw);
    conn.on('close', ()=>fail('The room was closed.'));
  });
}
function big(on, text, cls){ const b = el('big'); b.disabled = !on; b.textContent = text; b.className = (me.team === 'B' ? 'tc1' : 'tc0') + (cls ? ' ' + cls : ''); }
function draw(s){
  if (s.type === 'full'){ el('info').textContent = 'This room is full.'; return; }
  if (s.type !== 'state') return;
  el('who').textContent = `${me.name}, ${s.teams[me.team]}`;
  el('info').textContent = s.score ? `${s.teams.A} ${s.score.A}, ${s.teams.B} ${s.score.B}` : 'Waiting for the match to start';
  if (s.by) big(false, s.by.me ? 'You buzzed!' : `${s.by.name} buzzed`, s.by.me ? 'won' : '');
  else if (s.on) big(true, 'BUZZ');
  else big(false, s.stage === 'bonus' ? 'Bonus' : s.phase === 'reading' || s.phase === 'live' ? 'Locked out' : 'Wait');
}
function press(e){ e.preventDefault(); if (el('big').disabled) return; conn.send({ type:'buzz' }); big(false, '…'); if (navigator.vibrate) navigator.vibrate(40); }
el('big').addEventListener('pointerdown', press);
el('big').addEventListener('keydown', (e)=>{ if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) press(e); });
el('join').addEventListener('submit', (e)=>{
  e.preventDefault();
  me = { code: el('code').value.trim(), name: el('name').value.trim(), team: el('team').value };
  try { localStorage.setItem('scibowlBuzzer', JSON.stringify({ name: me.name, team: me.team })); } catch(err){}
  connect();
});

try { const t = JSON.parse(localStorage.getItem('scibowlReaderPrefs') || '{}').theme; document.documentElement.dataset.theme = t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light'; } catch(e){}
