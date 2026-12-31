/* Start-up. */
async function start(){
  loadPrefs(); applyLook();
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyLook);
  if (window.speechSynthesis){ refreshVoices(); speechSynthesis.onvoiceschanged = refreshVoices; }
  await dbOpen(); await loadAll(); await findSaveFile();
  const invite = location.hash.match(/^#room=(\w{4,8})/i);
  if (invite) go('room', { code: cleanCode(invite[1]) }); else go('home');
  window.addEventListener('hashchange', ()=>{ const m = location.hash.match(/^#room=(\w{4,8})/i); if (m) go('room', { code: cleanCode(m[1]) }); });
  // a file dropped outside the box should not navigate away from the app
  window.addEventListener('dragover', (e)=>e.preventDefault());
  window.addEventListener('drop', (e)=>{ e.preventDefault(); if (currentScreen === 'home' && e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]); });
  window.addEventListener('beforeunload', (e)=>{ if (ON && ON.isHost && ON.inGame()) e.preventDefault(); if (F.timer){ writeSaveFile(); e.preventDefault(); } });
  window.addEventListener('pagehide', ()=>{ if (ON && !ON.isHost && ON.conn && ON.conn.sayBye) ON.conn.sayBye(); if (M && currentScreen === 'match') persist(); });
  try { if (location.protocol.startsWith('http') && !window.SINGLE_FILE) navigator.serviceWorker.register('sw.js').catch(()=>{}); } catch(e){}
}
const goPlain = go;
go = function(name, ...args){ if (name !== 'reader') stopReader(); else if (M && M.phase !== 'ended') halt(); goPlain(name, ...args); };
start().catch(err=>{ $('screen-home').textContent = 'The app could not start: ' + err.message + '. Please send this message to whoever maintains the site.'; });
