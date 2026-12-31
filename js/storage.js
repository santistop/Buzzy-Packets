/* Saving. Packets, PDFs, results and notes live in IndexedDB; preferences in
   localStorage. If the browser blocks storage the app still works, unsaved. */
const DB = { db: null, ok: false };
const STORES = { packets:'id', pdfs:'id', attempts:'id', sessions:'id', cards:'uid', marks:'uid', misc:'key' };

function dbOpen(){
  return new Promise(resolve=>{
    setTimeout(()=>resolve(false), 4000);   // never let blocked storage keep the app from opening
    let req;
    try { req = indexedDB.open('scibowl-reader', 1); } catch(e){ resolve(false); return; }
    req.onupgradeneeded = ()=> Object.entries(STORES).forEach(([n, k])=> req.result.createObjectStore(n, { keyPath: k }));
    req.onsuccess = ()=>{
      const db = req.result;
      DB.db = db; DB.ok = true;
      // The browser can end the connection at any time; note it so the next save reconnects.
      const lost = ()=>{ if (DB.db === db) DB.db = null; };
      db.onclose = lost;
      db.onversionchange = ()=>{ db.close(); lost(); };
      resolve(true);
    };
    req.onerror = ()=> resolve(false);
    req.onblocked = ()=> resolve(false);
  });
}
function dbTry(store, mode, fn){
  return new Promise((resolve, reject)=>{
    if (!DB.db){ reject(new Error('the storage connection was lost')); return; }
    const tx = DB.db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = ()=> resolve(req && req.result);
    tx.onerror = tx.onabort = ()=> reject(tx.error || new Error('storage error'));
  });
}
// Reconnects once for however many saves are waiting, then writes back
// anything the browser no longer has, since memory is always complete.
let reconnecting = null;
function dbReconnect(){
  if (!reconnecting) reconnecting = (async ()=>{
    try { if (DB.db) DB.db.close(); } catch(e){}
    DB.db = null;
    if (!await dbOpen() || !DB.db) throw new Error('the browser would not reopen its storage');
    const mem = { packets: S.packets, attempts: S.attempts, sessions: S.sessions, cards: [...S.cards.values()], marks: [...S.marks.values()] };
    for (const [store, list] of Object.entries(mem)){
      const have = new Set(await dbTry(store, 'readonly', o=>o.getAllKeys()));
      const missing = list.filter(x=>!have.has(x[STORES[store]]));
      if (missing.length) await dbTry(store, 'readwrite', o=>{ missing.forEach(x=>o.put(x)); return null; });
    }
  })().finally(()=>{ reconnecting = null; });
  return reconnecting;
}
let saveWarned = false;
async function dbRun(store, mode, fn){
  if (mode === 'readwrite' && store !== 'misc' && store !== 'pdfs') fileChanged();
  if (!DB.ok) return undefined;
  try {
    let out;
    try { out = await dbTry(store, mode, fn); }
    catch(first){ await dbReconnect(); out = await dbTry(store, mode, fn); }
    saveWarned = false;
    return out;
  } catch(err){
    if (!saveWarned){ saveWarned = true; toast('Results are not being saved (' + (err && err.message || 'storage error') + '). You can keep playing, then use Settings > Download backup before closing.'); }
  }
}
/* ---------- save file ----------
   An optional copy in a real file on the computer (Chrome and Edge), rewritten
   after every change. It survives the browser clearing its storage. */
const F = { handle: null, state: 'off', timer: null, busy: null };   // off | paused | on | failed
const canUseFile = ()=> typeof window.showSaveFilePicker === 'function' && window.self === window.top;
const FILE_TYPES = { types: [{ description:'Sci Bowl save file', accept: { 'application/json': ['.json'] } }] };
function fileChanged(){
  if (F.state !== 'on') return;
  clearTimeout(F.timer); F.timer = setTimeout(writeSaveFile, 800);
}
function writeSaveFile(){
  clearTimeout(F.timer); F.timer = null;
  F.busy = (F.busy || Promise.resolve()).then(async ()=>{
    try { const w = await F.handle.createWritable(); await w.write(backupJson()); await w.close(); }
    catch(err){ F.state = 'failed'; toast('The save file could not be updated: ' + err.message); if (currentScreen === 'home') RENDER.home(); }
  });
  return F.busy;
}
async function useSaveFile(handle){ F.handle = handle; F.state = 'on'; await dbPut('misc', { key:'saveFile', handle }); await writeSaveFile(); }
async function createSaveFile(){
  try { await useSaveFile(await showSaveFilePicker({ suggestedName:'sci-bowl-save.json', ...FILE_TYPES })); if (F.state === 'on') toast('Saving to that file from now on.'); }
  catch(err){ if (err.name !== 'AbortError') toast('Could not create the file: ' + err.message); }
}
// Always reads what's in the file before anything is written to it.
async function openSaveFile(){
  try {
    const [handle] = await showOpenFilePicker(FILE_TYPES);
    const n = await restoreBackup(JSON.parse(await (await handle.getFile()).text()));
    if (await handle.requestPermission({ mode:'readwrite' }) === 'granted') await useSaveFile(handle);
    toast(`${plural(n, 'packet')} loaded.`);
  } catch(err){ if (err.name !== 'AbortError') toast('Could not open that file: ' + err.message); }
}
async function findSaveFile(){
  const rec = canUseFile() && await dbGet('misc', 'saveFile');
  if (!rec || !rec.handle) return;
  F.handle = rec.handle; F.state = 'paused';
  try { if (await F.handle.queryPermission({ mode:'readwrite' }) === 'granted'){ F.state = 'on'; fileChanged(); } } catch(e){}
}
async function resumeSaveFile(){
  try { if (await F.handle.requestPermission({ mode:'readwrite' }) === 'granted'){ F.state = 'on'; await writeSaveFile(); } } catch(err){ toast('Could not reconnect the file: ' + err.message); }
}

const dbAll = (s)=> dbRun(s, 'readonly', o=>o.getAll()).then(r=>r || []);
const dbGet = (s, k)=> dbRun(s, 'readonly', o=>o.get(k));
const dbPut = (s, v)=> dbRun(s, 'readwrite', o=>o.put(v));
const dbDel = (s, k)=> dbRun(s, 'readwrite', o=>o.delete(k));
const dbPutAll = (s, list)=> list.length ? dbRun(s, 'readwrite', o=>{ list.forEach(v=>o.put(v)); return null; }) : Promise.resolve();

const PREFS_KEY = 'scibowlReaderPrefs';
const PREF_DEFAULTS = {
  playerName:'', mode:'solo', teamAName:'Team A', teamBName:'Team B', tossSeconds:5, bonusSeconds:20, tossPoints:4, bonusPoints:10, negPoints:4,
  official:true, alwaysBonus:false, bossup:false, cues:true, sounds:true, soundLevel:0.6, askTyped:true, autoRead:true, voiceName:'', rate:1,
  theme:'system', look: 2, textScale:1, lineHeight:1.5, manifestUrl:'', kinds:'pairs', shuffle:false, format:'practice', readerPos:{}
};
let prefs = { ...PREF_DEFAULTS };
function loadPrefs(){
  try {
    prefs = { ...PREF_DEFAULTS, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') };
    if (prefs.look !== 2 || !/"look":2/.test(localStorage.getItem(PREFS_KEY) || '"look":2')){ prefs.look = 2; prefs.theme = 'system'; }   // the new design starts in the device's own mode
    if (!prefs.manifestUrl) prefs.manifestUrl = localStorage.getItem('scibowlReaderManifestUrl') || '';
  } catch(e){}
}
function savePrefs(patch){ Object.assign(prefs, patch); try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch(e){} }
