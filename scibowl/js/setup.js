/* Choosing what to play and how. src = { title, packets } or { title, uids }. */
let G = null;
const FORMATS = { practice:['Untimed practice', 0, 0], regional:['Regional match: two 8-minute halves', 8, 2], national:['National match: two 10-minute halves', 10, 2], visual:['Visual-bonus match: two 12-minute halves', 12, 2] };

RENDER.setup = function(src){
  if (src) G = { src, cats: null, only:'all', count: 0 };
  const root = $('screen-setup'), queue = !!G.src.uids;
  const redraw = ()=>RENDER.setup();
  const qs = sourceQuestions();
  const cats = [...new Set(qs.map(q=>q.category))].sort();
  const sets = chooseSets();
  const total = sets.reduce((n, s)=>n + (s.tossup ? 1 : 0) + s.bonuses.length, 0);
  const blank = qs.filter(q=>!q.answer).length;
  const duo = prefs.mode === 'duo';
  const set = (k)=>(v)=>{ savePrefs({ [k]: v }); };
  const text = (k)=> h('input', { type:'text', value: prefs[k], maxlength: 40, onchange: (e)=>savePrefs({ [k]: e.target.value.trim() || PREF_DEFAULTS[k] }) });
  fill(root, h('div', { class:'page' },
    h('h1', {}, 'Play: ' + G.src.title),
    h('p', { class:'hint' }, queue ? 'Each question is played on its own.' : 'Toss-ups are followed by their bonus when you play pairs.'),
    h('section', { class:'card' }, h('h2', {}, 'Questions'),
      !queue && h('div', { class:'grid2' },
        field('Play', select([['pairs','Toss-ups with bonuses'],['toss','Toss-ups only'],['bonus','Bonuses only']], prefs.kinds, (v)=>{ savePrefs({ kinds: v }); redraw(); })),
        field('Include', select([['all','All questions'],['miss','Ones I last missed'],['new','Ones I haven\'t tried'],['flag','Flagged questions']], G.only, (v)=>{ G.only = v; redraw(); }))),
      h('div', { class:'grid2' }, field('How many (0 for all)', numberInput(G.count, 0, 999, (v)=>{ G.count = v; redraw(); }))),
      cats.length > 1 && h('div', { class:'field' }, h('div', { class:'chips', role:'group', 'aria-label':'Topics' }, cats.map(c=>chip(c, !G.cats || G.cats.has(c), ()=>{
        G.cats = G.cats || new Set(cats); G.cats.has(c) ? G.cats.delete(c) : G.cats.add(c); if (!G.cats.size || G.cats.size === cats.length) G.cats = null; redraw(); })))),
      check('Shuffle the order', prefs.shuffle, (v)=>{ savePrefs({ shuffle: v }); }),
      blank > 0 && h('p', { class:'hint' }, `${plural(blank, 'question')} with no answer will be left out.`)),
    h('section', { class:'card' }, h('h2', {}, 'Match'),
      h('div', { class:'grid2' },
        field('Players', select([['solo','Just me'],['duo','Two teams']], prefs.mode, (v)=>{ savePrefs({ mode: v }); redraw(); })),
        field('Format', select(Object.entries(FORMATS).map(([k, v])=>[k, v[0]]), prefs.format, (v)=>{ savePrefs({ format: v }); redraw(); }), prefs.format === 'practice' ? null : 'Uses official scoring, a game clock, a 2-minute break and spoken time warnings.')),
      duo && h('div', { class:'grid2' }, field('First team', text('teamAName')), field('Second team', text('teamBName'))),
      duo && check('Bossups: open every bonus to both teams, and either can buzz', prefs.bossup, (v)=>{ savePrefs({ bossup: v }); redraw(); }),
      check('Always read the bonus, even when the toss-up is missed', prefs.alwaysBonus, set('alwaysBonus')),
      check('Read questions aloud automatically', prefs.autoRead, set('autoRead')),
      h('p', { class:'hint' }, 'Timers, points and the reading voice are in ', btn('Settings', ()=>go('settings'), 'quiet'), '.')),
    duo && h('section', { class:'card' }, h('h2', {}, 'Phone buzzers'), h('div', { id:'buzzerCard' })),
    h('div', { class:'actions spread', style:'margin-top:1.4rem' }, h('p', { class:'hint', id:'setupCount' }, total ? `${plural(total, 'question')} ready` : 'No questions match these choices.'),
      btn('Start match', ()=>startMatch(G.src.title, chooseSets(true)), 'primary', { id:'startMatchBtn', disabled: !total }))));
  if (duo) drawBuzzerCard();
};
function sourceQuestions(){
  return G.src.uids ? G.src.uids.map(u=>S.byUid.get(u)).filter(Boolean).map(x=>x.q) : G.src.packets.flatMap(p=>p.questions);
}
function chooseSets(final){
  const queue = !!G.src.uids;
  const ok = (q)=> q.answer && (!G.cats || G.cats.has(q.category));
  const want = (q)=> G.only === 'all' || (G.only === 'miss' && statusOf(q.uid) === 'miss') || (G.only === 'new' && !statusOf(q.uid)) || (G.only === 'flag' && markOf(q.uid).flagged);
  const alone = (q)=> q.kind === 'BONUS' ? { tossup: null, bonuses: [q] } : { tossup: q, bonuses: [] };
  let sets;
  if (queue) sets = sourceQuestions().filter(ok).map(alone);
  else if (prefs.kinds === 'pairs') sets = G.src.packets.flatMap(p=>buildSets(p.questions.filter(ok))).filter(s=>[s.tossup, ...s.bonuses].some(q=>q && want(q)));
  else sets = sourceQuestions().filter(q=>ok(q) && want(q) && (q.kind === 'BONUS') === (prefs.kinds === 'bonus')).map(alone);
  if (final && prefs.shuffle) sets = shuffled(sets);
  return G.count ? sets.slice(0, G.count) : sets;
}
