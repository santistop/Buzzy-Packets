/* Sound effects, made in the browser so there are no files to load.
   Each team has its own buzzer pitch, like a real lockout set. */
let audio = null;
const BUZZ_PITCH = [392, 294, 523, 330, 587, 262, 440, 349];

// Browsers keep sound off until the first click, tap or key on the page.
function wakeAudio(){
  if (!prefs.sounds) return;
  try {
    if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state !== 'running') audio.resume().catch(()=>{});
  } catch(e){}
}
['pointerdown','click','keydown','touchend'].forEach(t=>document.addEventListener(t, wakeAudio, { capture: true, passive: true }));

function note(ctx, out, { f, at = 0, len, type = 'sine', gain = 1, to, cut, soft }){
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + (soft ? .015 : .008));
  if (soft) g.gain.exponentialRampToValueAtTime(.001, t + len); else { g.gain.setValueAtTime(gain, t + len * .6); g.gain.linearRampToValueAtTime(0, t + len); }
  if (cut){ const l = ctx.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = cut; o.connect(l); l.connect(g); } else o.connect(g);
  g.connect(out); o.start(t); o.stop(t + len + .02);
}
const SOUNDS = {
  // a soft, round tone that fades away, with a quiet octave on top so small speakers carry it
  buzz: (c, o, who)=>{ const f = BUZZ_PITCH[(who || 0) % BUZZ_PITCH.length]; note(c, o, { f, len: .5, gain: .5, soft: true }); note(c, o, { f: f * 2, len: .32, gain: .13, soft: true }); },
  correct: (c, o)=>{ note(c, o, { f: 784, len: .13, type:'triangle', gain: .55 }); note(c, o, { f: 1175, at: .12, len: .34, type:'triangle', gain: .55 }); },
  wrong: (c, o)=>{ note(c, o, { f: 233, to: 208, len: .18, type:'square', gain: .28, cut: 900 }); note(c, o, { f: 175, to: 147, at: .19, len: .34, type:'square', gain: .32, cut: 900 }); },
  time: (c, o)=>{ [0, .17, .34].forEach(at=>note(c, o, { f: 988, at, len: .1, type:'triangle', gain: .5 })); }
};
function playSound(name, who){
  if (!prefs.sounds) return;
  wakeAudio();
  const go = ()=>{ const g = audio.createGain(); g.gain.value = +prefs.soundLevel || .6; g.connect(audio.destination); SOUNDS[name](audio, g, who); };
  try {
    if (!audio) return;
    if (audio.state === 'running'){ go(); return; }
    const asked = performance.now();   // still waking up: play it only if that was quick
    audio.resume().then(()=>{ if (performance.now() - asked < 350) go(); }).catch(()=>{});
  } catch(e){}
}

// Online: works out what to play from the match before and after an update,
// so every device sounds the same thing no matter who buzzed.
function soundFor(was, now){
  const a = was && was.m, m = now && now.m;
  if (!a || !m || a.at !== m.at || a.stage !== m.stage) return null;
  if (m.phase === 'answering' && m.buzz && !(a.phase === 'answering' && a.buzz && a.buzz.pid === m.buzz.pid)){
    const who = now.mode === 'practice' ? now.players.findIndex(p=>p.pid === m.buzz.pid) : now.teams.findIndex(t=>t.id === m.buzz.team);
    return ['buzz', Math.max(0, who)];
  }
  const answered = a.phase === 'answering' || a.phase === 'judging';
  if (m.phase === 'revealed' && a.phase !== 'revealed'){
    const last = (m.attempts || [])[(m.attempts || []).length - 1];
    if (last && last.outcome === 'correct') return ['correct'];
    if (last && (answered || !m.open)) return ['wrong'];
    return a.phase === 'live' ? ['time'] : null;
  }
  return answered && (m.phase === 'reading' || m.phase === 'live') ? ['wrong'] : null;
}
if (typeof module !== 'undefined') module.exports = { soundFor };
