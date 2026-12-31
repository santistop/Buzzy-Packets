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
RENDER.settings = function(){
  const set = (k, after)=>(v)=>{ savePrefs({ [k]: v }); if (after) after(); };
  const num = (k, a, b, step, after)=> numberInput(prefs[k], a, b, set(k, after), step);
  const sample = h('div', { class:'qtext card', style:'margin-bottom:1rem' });
  const showSample = ()=>{ sample.innerHTML = richHtml('What is the pH of 1.0 x 10^{-8} molar HCl, given that K_{w} is 1.0 x 10^{-14}?'); };
  showSample();
  const voiceOpts = ()=>[['','Automatic (US English)'], ...voices.map(v=>[v.name, `${v.name} (${v.lang})`]), ['none','No voice, show words silently']];
  const voice = select(voiceOpts(), prefs.voiceName, set('voiceName', ()=>{ voiceBroken = false; }));
  document.addEventListener('voiceschange', ()=>{ if (voice.isConnected){ fill(voice, voiceOpts().map(([v, t])=>h('option', { value: v }, t))); voice.value = prefs.voiceName; } });
  fill($('screen-settings'), h('div', { class:'page' }, h('h1', {}, 'Settings'), h('p', { class:'hint' }, 'Changes save as you make them and apply to your next match.'),
    h('section', {}, h('h2', {}, 'Reading'), sample,
      h('div', { class:'grid2' }, field('Theme', select([['dark','Dark'],['light','Light'],['system','Match my device']], prefs.theme, set('theme', applyLook))),
        field('Text size', select([['0.85','Small'],['1','Normal'],['1.2','Large'],['1.45','Extra large']], String(prefs.textScale), (v)=>set('textScale', applyLook)(+v))),
        field('Line spacing', select([['1.35','Tight'],['1.5','Normal'],['1.8','Loose']], String(prefs.lineHeight), (v)=>set('lineHeight', applyLook)(+v))))),
    h('section', {}, h('h2', {}, 'Voice'), h('div', { class:'grid2' }, field('Reading voice', voice), field('Speed (0.5 to 2)', num('rate', 0.5, 2, 0.05))),
      h('div', { class:'actions' }, btn('Test voice', ()=>{ stopSpeech(); voiceBroken = false; readAloud('What is the pH of 1.0 x 10^{-8} molar HCl, given that K_{w} is 1.0 x 10^{-14}?', sample, { onProgress(){}, onRead(){}, onDone: showSample }); }), check('Read questions aloud automatically', prefs.autoRead, set('autoRead')))),
    h('section', {}, h('h2', {}, 'Timing and scoring'), h('p', { class:'hint', style:'margin-bottom:.8rem' }, 'Timed match formats always use official values.'),
      h('div', { class:'grid2' }, field('Toss-up seconds', num('tossSeconds', 1, 60)), field('Bonus seconds', num('bonusSeconds', 1, 120)), field('Toss-up points', num('tossPoints', 0, 100)), field('Bonus points', num('bonusPoints', 0, 100)), field('Points given away by a neg', num('negPoints', 0, 100))),
      check('Official neg scoring: a wrong interrupt gives the other team points', prefs.official, set('official')), check('Say "five seconds" and "time" on bonuses', prefs.cues, set('cues')), check('Ask what I answered after a miss', prefs.askTyped, set('askTyped'))),
    h('section', {}, h('h2', {}, 'Backup'), h('p', { class:'hint', style:'margin-bottom:.8rem' }, 'Everything is stored in this browser only. Use a backup to move to another device or to keep a copy. PDFs are not included, so "View original page" needs the PDF added again.'),
      h('div', { class:'actions' }, btn('Download backup', ()=>download(`sci-bowl-backup-${stamp(Date.now())}.json`, backupJson(), 'application/json')), btn('Restore from backup', ()=>pickBackup())))));
};
