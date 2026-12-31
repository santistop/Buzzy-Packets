/* Preferences. Everything here is saved as soon as it changes. */
function applyLook(){
  document.documentElement.dataset.theme = prefs.theme === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : prefs.theme;
  document.documentElement.style.setProperty('--q-scale', prefs.textScale); document.documentElement.style.setProperty('--q-line', prefs.lineHeight);
}
function pickBackup(){
  const file = h('input', { type:'file', accept:'.json,application/json', hidden: true, onchange: async ()=>{
    const f = file.files[0]; file.remove(); if (!f) return;
    try { const n = await restoreBackup(JSON.parse(await f.text())); toast(`Backup restored: ${plural(n, 'packet')}.`); if (currentScreen === 'home') RENDER.home(); }
    catch(err){ toast('Could not restore: ' + err.message); } } });
  document.body.append(file); file.click();
}
/* ---------- where things are saved ---------- */
function savingSection(){
  const redo = (fn)=> async ()=>{ await fn(); if (currentScreen === 'settings') RENDER.settings(); };
  const inPreview = window.self !== window.top;
  const where = inPreview ? 'You are looking at a preview, which may not keep anything. Download the file and open it in your browser.'
    : F.state === 'on' ? `Saved in this browser and in ${F.handle.name} on your computer.`
    : F.state === 'failed' ? 'The save file stopped updating. Create a new one or open it again.'
    : !DB.ok ? 'This browser is not keeping anything after you close it.'
    : !canUseFile() && location.protocol === 'file:' ? 'This browser may not keep packets and results from a file opened on your computer. Download a backup before you close, and restore it if they are missing next time. In Chrome, the app can save to a file by itself.'
    : 'Saved in this browser, and here when you come back, unless you use a private window or the browser clears its data.';
  return h('section', { class:'card' }, h('h2', {}, 'Saving'), h('p', { class:'hint', style:'margin-bottom:1rem' }, where, canUseFile() && F.state !== 'on' ? ' A save file on your computer keeps everything safe either way.' : ''),
    canUseFile() && F.state !== 'on' && h('div', { class:'actions', style:'margin-bottom:1.4rem' }, S.packets.length > 0 && btn('Create a save file', redo(createSaveFile)), btn('Open my save file', redo(openSaveFile))),
    h('div', { class:'actions' }, btn('Download backup', ()=>download(`sci-bowl-backup-${stamp(Date.now())}.json`, backupJson(), 'application/json')), btn('Restore from backup', ()=>pickBackup())),
    h('p', { class:'hint', style:'margin-top:.7rem' }, 'Use a backup to move to another device. PDFs are not included, so "View original page" needs the PDF added again.'));
}

RENDER.settings = function(){
  const set = (k, after)=>(v)=>{ savePrefs({ [k]: v }); if (after) after(); };
  const num = (k, a, b, step, after)=> numberInput(prefs[k], a, b, set(k, after), step);
  const sample = h('div', { class:'qtext', style:'margin-bottom:1.4rem' });
  const showSample = ()=>{ sample.innerHTML = richHtml('What is the pH of 1.0 x 10^{-8} molar HCl, given that K_{w} is 1.0 x 10^{-14}?'); };
  showSample();
  const voiceOpts = ()=>[['','Automatic (US English)'], ...voices.map(v=>[v.name, `${v.name} (${v.lang})`]), ['none','No voice, show words silently']];
  const voice = select(voiceOpts(), prefs.voiceName, set('voiceName', ()=>{ voiceBroken = false; }));
  document.addEventListener('voiceschange', ()=>{ if (voice.isConnected){ fill(voice, voiceOpts().map(([v, t])=>h('option', { value: v }, t))); voice.value = prefs.voiceName; } });
  fill($('screen-settings'), h('div', { class:'page' }, h('h1', {}, 'Settings'), h('p', { class:'hint' }, 'Changes save as you make them and apply to your next match.'),
    h('section', { class:'card' }, h('h2', {}, 'Reading'), sample,
      h('div', { class:'grid2' }, field('Theme', select([['system','Match my device'],['light','Light'],['dark','Dark']], prefs.theme, set('theme', applyLook))),
        field('Text size', select([['0.85','Small'],['1','Normal'],['1.2','Large'],['1.45','Extra large']], String(prefs.textScale), (v)=>set('textScale', applyLook)(+v))),
        field('Line spacing', select([['1.35','Tight'],['1.5','Normal'],['1.8','Loose']], String(prefs.lineHeight), (v)=>set('lineHeight', applyLook)(+v))))),
    h('section', { class:'card' }, h('h2', {}, 'Voice'), h('div', { class:'grid2' }, field('Reading voice', voice), field('Speed (0.5 to 2)', num('rate', 0.5, 2, 0.05))),
      h('div', { class:'actions' }, btn('Test voice', ()=>{ stopSpeech(); voiceBroken = false; readAloud('What is the pH of 1.0 x 10^{-8} molar HCl, given that K_{w} is 1.0 x 10^{-14}?', sample, { onProgress(){}, onRead(){}, onDone: showSample }); }), check('Read questions aloud automatically', prefs.autoRead, set('autoRead')))),
    h('section', { class:'card' }, h('h2', {}, 'Sound effects'), check('Play sounds for buzzes, right and wrong answers, and time running out', prefs.sounds, set('sounds', ()=>{ if (prefs.sounds) playSound('buzz'); RENDER.settings(); })),
      prefs.sounds && h('div', { style:'margin-top:.8rem' }, h('div', { style:'max-width:260px' }, field('Volume', select([['0.3','Quiet'],['0.6','Normal'],['1','Loud']], String(prefs.soundLevel), (v)=>{ savePrefs({ soundLevel: +v }); playSound('buzz'); }))),
        h('div', { class:'actions' }, [['Buzz','buzz'],['Right','correct'],['Wrong','wrong'],['Time','time']].map(([t, n])=>btn(t, ()=>playSound(n), 'mini', { 'aria-label': 'Hear the sound: ' + t }))))),
    h('section', { class:'card' }, h('h2', {}, 'Timing and scoring'), h('p', { class:'hint', style:'margin-bottom:.8rem' }, 'Timed match formats always use official values.'),
      h('div', { class:'grid2' }, field('Toss-up seconds', num('tossSeconds', 1, 60)), field('Bonus seconds', num('bonusSeconds', 1, 120)), field('Toss-up points', num('tossPoints', 0, 100)), field('Bonus points', num('bonusPoints', 0, 100)), field('Points given away by a neg', num('negPoints', 0, 100))),
      check('Official neg scoring: a wrong interrupt gives the other team points', prefs.official, set('official')), check('Say "five seconds" and "time" on bonuses', prefs.cues, set('cues')), check('Ask what I answered after a miss', prefs.askTyped, set('askTyped'))),
    savingSection()));
};
