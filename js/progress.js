/* Results over time, buzz timing, the review queue and past matches. */
let P = { who:'Me', days: 0 };
RENDER.progress = function(){
  const people = [...new Set(['Me', ...S.attempts.map(a=>a.who)])];
  if (!people.includes(P.who)) P.who = 'Me';
  const since = P.days ? Date.now() - P.days * DAY : 0;
  const list = S.attempts.filter(a=>a.who === P.who && a.at >= since);
  const n = list.length, c = list.filter(a=>a.outcome === 'correct').length, toss = list.filter(a=>a.kind !== 'BONUS'), negs = toss.filter(a=>a.outcome === 'neg').length;
  const due = dueList();
  const redraw = ()=>RENDER.progress();
  const group = (key)=>{ const m = new Map(); list.forEach(a=>{ const k = key(a); if (!k) return; if (!m.has(k)) m.set(k, []); m.get(k).push(a); }); return [...m]; };
  fill($('screen-progress'), h('div', { class:'page' }, h('h1', {}, 'Progress'),
    h('div', { class:'grid2', style:'margin-top:.8rem' }, people.length > 1 && field('Results for', select(people.map(p=>[p, p]), P.who, (v)=>{ P.who = v; redraw(); })),
      h('div', { style:'max-width:260px;margin-top:1rem' }, field('Period', select([['0','All time'],['7','Last 7 days'],['30','Last 30 days'],['90','Last 90 days']], String(P.days), (v)=>{ P.days = +v; redraw(); })))),
    P.who === 'Me' && h('div', { class:'notice' }, h('div', {}, h('b', {}, due.length ? `${plural(due.length, 'question')} due for review` : 'Nothing is due for review today'), h('p', { class:'hint' }, S.cards.size ? `${plural(S.cards.size, 'missed question')} in the queue. Each comes back after 1, 3, 7 and 21 days.` : 'Questions you miss are added here automatically.')),
      h('div', { class:'actions' }, btn('Practice weak areas', startWeak), due.length > 0 && btn('Review now', ()=>go('setup', { title:'Review queue', uids: due }), 'primary'))),
    n ? [
      h('div', { class:'tiles' }, tile(n, 'questions answered'), tile(Math.round(c / n * 100) + '%', 'correct'), tile(negs, 'negs'), tile(new Set(list.map(a=>new Date(a.at).toDateString())).size, 'days practiced')),
      h('section', {}, h('h2', {}, 'Accuracy by day'), accuracyChart(list)),
      h('section', {}, h('h2', {}, 'By topic, weakest first'), breakdown(group(a=>a.category), 'Topic')),
      group(a=>a.subtopic).length > 0 && h('section', {}, h('h2', {}, 'By subtopic, weakest first'), breakdown(group(a=>a.subtopic && `${a.subtopic} (${a.category})`), 'Subtopic')),
      h('section', {}, h('h2', {}, 'By question type'), breakdown(group(a=>`${a.type || 'Type not set'}, ${a.kind === 'BONUS' ? 'bonus' : 'toss-up'}`), 'Type')),
      timing(toss)
    ] : h('p', { class:'hint', style:'margin-top:1.2rem' }, 'No results yet for this choice. Play or read a packet and they will show up here.'),
    S.sessions.length > 0 && h('section', {}, h('h2', {}, 'Past matches'), S.sessions.map(s=>h('div', { class:'packet' },
      h('div', {}, h('b', {}, s.m.title), h('p', { class:'hint' }, `${new Date(s.at).toLocaleString([], { dateStyle:'medium', timeStyle:'short' })}. ${s.m.solo ? `${s.m.scoreA} points` : teamsOf(s.m).map(t=>`${t.name} ${t.score}`).join(', ')}. ${plural(s.m.log.filter(e=>e.closed).length, 'question')}`)),
      h('span', {}), h('div', { class:'actions' }, btn('Open', ()=>go('end', s.m), 'play'), menu('More for this match', [['Download results', ()=>downloadReport(s.m)],
        ['Delete match', ()=>confirmBox('Delete this match?', 'Its answers will also be removed from your progress.', 'Delete match', async ()=>{
          S.sessions = S.sessions.filter(x=>x !== s); const gone = S.attempts.filter(a=>a.sessionId === s.id); S.attempts = S.attempts.filter(a=>a.sessionId !== s.id);
          reindex(); await dbDel('sessions', s.id); for (const a of gone) await dbDel('attempts', a.id); redraw(); }), 'danger']])))))));
};
const tile = (v, t)=> h('div', { class:'tile' }, h('b', {}, v), h('span', {}, t));
const pct = (list)=> list.length ? Math.round(list.filter(a=>a.outcome === 'correct').length / list.length * 100) : null;
// Change = recent half of the answers compared with the earlier half.
function breakdown(groups, head){
  return h('div', { class:'tablewrap' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, head), h('th', {}, 'Accuracy'), h('th', { class:'r' }, 'Correct'), h('th', { class:'r' }, 'Negs'), h('th', { class:'r', title:'Later half of your answers compared with the earlier half' }, 'Change'))),
    h('tbody', {}, groups.map(([k, l])=>({ k, l, p: pct(l) })).sort((a,b)=>a.p - b.p || b.l.length - a.l.length).map(({ k, l, p })=>{
      const half = Math.floor(l.length / 2), d = l.length >= 8 ? pct(l.slice(half)) - pct(l.slice(0, half)) : null;
      return h('tr', {}, h('td', {}, k), h('td', {}, h('div', { class:'bar' }, h('i', { style:`width:${p}%` }))), h('td', { class:'r' }, `${l.filter(a=>a.outcome === 'correct').length}/${l.length} (${p}%)`), h('td', { class:'r' }, l.filter(a=>a.outcome === 'neg').length),
        h('td', { class:'r' }, d === null ? h('span', { class:'muted', title:'Needs 8 answers' }, '–') : d === 0 ? 'same' : h('span', { class:'delta ' + (d > 0 ? 'ok' : 'err') }, icon(d > 0 ? 'up' : 'down', d > 0 ? 'up' : 'down'), Math.abs(d) + ' points')));
    }))));
}
function accuracyChart(list){
  const days = new Map(); list.forEach(a=>{ const d = new Date(a.at); d.setHours(0,0,0,0); const k = d.getTime(); if (!days.has(k)) days.set(k, []); days.get(k).push(a); });
  const pts = [...days].sort((a,b)=>a[0]-b[0]).map(([t, l])=>({ t, p: pct(l), n: l.length }));
  if (pts.length < 2) return h('p', { class:'hint' }, `${pts[0].p}% on ${plural(pts[0].n, 'question')}. The trend appears after a second day of practice.`);
  const W = 860, H = 230, L = 44, Rr = 16, T = 12, Bm = 30, t0 = pts[0].t, t1 = pts[pts.length-1].t;
  const x = (t)=> L + (t - t0) / (t1 - t0) * (W - L - Rr), y = (p)=> T + (100 - p) / 100 * (H - T - Bm), day = (t)=> new Date(t).toLocaleDateString([], { month:'short', day:'numeric' });
  const NS = 'http://www.w3.org/2000/svg', sv = (tag, at, text)=>{ const e = document.createElementNS(NS, tag); Object.entries(at).forEach(([k, v])=>e.setAttribute(k, v)); if (text != null) e.textContent = text; return e; };
  const svg = sv('svg', { viewBox:`0 0 ${W} ${H}`, role:'img', 'aria-label': 'Accuracy by day: ' + pts.map(p=>`${day(p.t)} ${p.p}%`).join(', ') });
  [0,50,100].forEach(p=>{ svg.append(sv('line', { x1:L, x2:W-Rr, y1:y(p), y2:y(p), stroke:'var(--hairline)', 'stroke-width':1 }), sv('text', { x:L-8, y:y(p)+4, 'text-anchor':'end' }, p + '%')); });
  svg.append(sv('text', { x:L, y:H-8 }, day(t0)), sv('text', { x:W-Rr, y:H-8, 'text-anchor':'end' }, day(t1)));
  svg.append(sv('polyline', { points: pts.map(p=>`${x(p.t)},${y(p.p)}`).join(' '), fill:'none', stroke:'var(--data)', 'stroke-width':2, 'stroke-linejoin':'round' }));
  pts.forEach(p=>svg.append(sv('circle', { cx:x(p.t), cy:y(p.p), r:4.5, fill:'var(--data)', stroke:'var(--bg)', 'stroke-width':2 })));
  const tip = h('div', { class:'tip', hidden: true }), wrap = h('div', { class:'chart' }, svg, tip);
  svg.addEventListener('pointermove', (e)=>{ const r = svg.getBoundingClientRect(), mx = (e.clientX - r.left) / r.width * W; const p = pts.reduce((a, b)=>Math.abs(x(b.t) - mx) < Math.abs(x(a.t) - mx) ? b : a);
    tip.hidden = false; tip.textContent = `${day(p.t)}: ${p.p}% of ${p.n}`; tip.style.left = Math.min(Math.max(x(p.t) / W * r.width, 70), r.width - 70) + 'px'; tip.style.top = Math.max(34, y(p.p) / H * r.height - 4) + 'px'; });
  svg.addEventListener('pointerleave', ()=>{ tip.hidden = true; });
  return wrap;
}
function timing(toss){
  const b = toss.filter(a=>a.mode === 'match' && a.outcome !== 'none' && a.total);
  if (!b.length) return null;
  const row = (name, l)=> l.length ? h('tr', {}, h('td', {}, name), h('td', {}, h('div', { class:'bar' }, h('i', { style:`width:${pct(l)}%` }))), h('td', { class:'r' }, `${l.filter(a=>a.outcome === 'correct').length}/${l.length} (${pct(l)}%)`)) : null;
  const early = b.filter(a=>a.interrupted && a.heard / a.total < .5), late = b.filter(a=>a.interrupted && a.heard / a.total >= .5), after = b.filter(a=>!a.interrupted);
  const topics = [...new Set(b.map(a=>a.category))].sort().map(k=>{ const l = b.filter(a=>a.category === k), i = l.filter(a=>a.interrupted), w = l.filter(a=>!a.interrupted);
    return h('tr', {}, h('td', {}, k), h('td', { class:'r' }, `${i.length}/${l.length}`), h('td', { class:'r' }, i.length ? Math.round(i.reduce((s, a)=>s + a.heard / a.total, 0) / i.length * 100) + '%' : '–'), h('td', { class:'r' }, i.length ? `${i.filter(a=>a.outcome === 'neg').length}/${i.length}` : '–'), h('td', { class:'r' }, w.length ? (w.reduce((s, a)=>s + a.seconds, 0) / w.length).toFixed(1) + 's' : '–')); });
  const inter = [...early, ...late], negRate = inter.length ? inter.filter(a=>a.outcome === 'neg').length / inter.length : 0, slow = after.filter(a=>a.outcome === 'correct' && a.seconds >= 2).length;
  const note = inter.length >= 5 && negRate > .4 ? 'You miss more than 4 in 10 of your interrupts. Waiting for a few more words should help.' : after.length >= 5 && slow / after.length > .4 ? 'You often answer correctly 2 or more seconds after the question ends. Those are chances to buzz sooner.' : inter.length + after.length < 5 ? 'Patterns become useful after more toss-ups.' : null;
  return h('section', {}, h('h2', {}, 'Buzz timing on toss-ups'), note && h('p', { class:'hint', style:'margin-bottom:.8rem' }, note),
    h('div', { class:'tablewrap' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'When you buzzed'), h('th', {}, 'Accuracy'), h('th', { class:'r' }, 'Correct'))), h('tbody', {}, row('In the first half of the question', early), row('In the second half', late), row('After it was read', after)))),
    h('div', { class:'tablewrap', style:'margin-top:1.2rem' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Topic'), h('th', { class:'r' }, 'Interrupted'), h('th', { class:'r' }, 'Average point'), h('th', { class:'r' }, 'Negs'), h('th', { class:'r' }, 'Wait after reading'))), h('tbody', {}, topics))));
}
