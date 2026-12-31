/* Reading aloud, with word-by-word reveal. */
let voices = [], voiceBroken = false;
const liveUtterances = new Set();   // Chrome can drop an utterance (and its end event) if nothing holds it
const canSpeak = ()=> !!window.speechSynthesis && !voiceBroken && prefs.voiceName !== 'none';

function refreshVoices(){
  voices = window.speechSynthesis ? speechSynthesis.getVoices() : [];
  document.dispatchEvent(new Event('voiceschange'));
}
function pickVoice(){
  const us = voices.filter(v=>/en[-_]us/i.test(v.lang));
  // Voices on the device keep the highlighting in step; online ones can drift.
  return voices.find(v=>v.name === prefs.voiceName) || us.find(v=>v.localService && v.default) || us.find(v=>v.localService) || us[0] || null;
}
function stopSpeech(){ if (window.speechSynthesis) speechSynthesis.cancel(); liveUtterances.clear(); }

// Says one piece of text. onDone runs exactly once, even if the voice fails.
function say(text, { onWord, onDone, rate } = {}){
  let finished = false;
  const done = (ok)=>{ if (finished) return; finished = true; clearTimeout(guard); liveUtterances.delete(u); if (onDone) onDone(ok); };
  if (!canSpeak()){ setTimeout(()=>{ finished = true; if (onDone) onDone(false); }, 0); return; }
  const u = new SpeechSynthesisUtterance(text);
  u.rate = rate || prefs.rate;
  const v = pickVoice();
  if (v) u.voice = v;
  u.onboundary = (e)=>{ if ((!e.name || e.name === 'word') && typeof e.charIndex === 'number' && onWord) onWord(e.charIndex); };
  u.onstart = ()=> clearTimeout(guard);
  u.onend = ()=> done(true);
  u.onerror = ()=> done(false);
  // No sound within 4 seconds means there's no usable voice; carry on silently.
  const guard = setTimeout(()=>{ if (finished) return; voiceBroken = true; stopSpeech(); toast('No reading voice is available, so words will appear silently.'); done(false); }, 4000);
  liveUtterances.add(u);
  speechSynthesis.speak(u);
}

// Draws text as word elements that can be hidden and highlighted.
function renderWords(container, text, hidden){
  container.textContent = '';
  let at = 0;
  return wordsOf(text).map(w=>{
    if (w.start > at) container.append(text.slice(at, w.start));
    at = w.end;
    const el = document.createElement('span');
    el.className = 'word' + (hidden ? ' pending' : '');
    el.innerHTML = richHtml(w.text);
    container.append(el);
    return el;
  });
}

// Reads a question. ctl = { onProgress(wordsRead, sure), onRead(), onDone() }. Returns stop().
function readAloud(text, container, ctl){
  const els = renderWords(container, text, true);
  const queue = buildReadingQueue(text);
  const lastText = queue.map(q=>!!q.spoken).lastIndexOf(true);
  let shown = -1, active = null, stopped = false, i = 0, timer = null;
  const reveal = (idx, sure)=>{
    for (let k = shown + 1; k <= idx; k++) els[k] && els[k].classList.remove('pending');
    shown = Math.max(shown, idx);
    if (active) active.classList.remove('active');
    active = els[idx];
    if (active){ active.classList.add('active'); if (active.scrollIntoView) active.scrollIntoView({ block:'nearest' }); }
    ctl.onProgress(shown + 1, sure);
  };
  const silent = (item, next)=>{   // no voice: reveal at reading pace
    let k = 0;
    const step = ()=>{
      if (stopped) return;
      if (k >= item.map.length){ next(); return; }
      reveal(item.map[k++].word, true);
      timer = setTimeout(step, 260 / prefs.rate);
    };
    step();
  };
  const next = ()=>{
    if (stopped) return;
    if (i >= queue.length){ if (active) active.classList.remove('active'); ctl.onDone(); return; }
    const idx = i, item = queue[i++];
    if (item.pause){ timer = setTimeout(next, item.pause); return; }
    const finish = ()=>{ if (stopped) return; reveal(item.last, true); if (idx === lastText) ctl.onRead(); next(); };
    if (!canSpeak()){ silent(item, finish); return; }
    say(item.spoken, {
      onWord: (c)=>{ if (stopped) return; let w = item.map[0].word; for (const m of item.map){ if (m.at <= c) w = m.word; else break; } reveal(w, true); },
      onDone: (ok)=>{ if (stopped) return; if (!ok && !canSpeak()) silent(item, finish); else finish(); }
    });
    ctl.onProgress(Math.max(shown + 1, 0), false);
  };
  next();
  return ()=>{ stopped = true; clearTimeout(timer); stopSpeech(); if (active) active.classList.remove('active'); };
}
