/* Results as Markdown, written to be read by Claude. */
const OUTCOME = { correct:'CORRECT', neg:'NEG', wrong:'WRONG', none:'NO ANSWER' };
function buildReport(m){
  const entries = m.log.filter(e=>e.closed).map(e=>({ ...e, q: m.qs[e.uid] }));
  const all = Object.values(m.qs), packs = new Set(all.map(q=>q.packetId));
  const multiRound = new Set(all.map(q=>q.packetId + '|' + q.round)).size > packs.size;
  const packName = (q)=>{ const x = S.byUid.get(q.uid); return x ? packetName(x.p) : ''; };
  const ref = (q)=> [packs.size > 1 && packName(q), multiRound && `Round ${q.round}`, `${q.kind === 'BONUS' ? 'Bonus' : 'Toss-up'} ${q.n}`].filter(Boolean).join(', ');
  const outcome = (e, t)=>{ const l = e.attempts.filter(x=>x.team === t); return l.some(a=>a.outcome === 'correct') ? 'correct' : l.length ? l[0].outcome : 'none'; };
  const name = (t)=> teamNameIn(m, t);
  const one = m.solo || m.practice, teams = teamsOf(m).map(t=>t.id);
  const cell = (s)=> String(s).replace(/\|/g, '/');
  const out = [`# Science Bowl results: ${m.title}`, '',
    m.solo ? 'These are my results. Please give me an overview of my strengths and weaknesses by topic, subtopic and question type, using the question text below to spot patterns.'
           : m.practice ? 'These are the results of a live team practice. Please give an overview of the team\'s strengths and weaknesses, and of each player\'s, by topic, subtopic and question type, using the question text below to spot patterns.'
           : 'These are the results of a match. Please give an overview of each team\'s strengths and weaknesses by topic, subtopic and question type, using the question text below to spot patterns.', '',
    `- Played: ${new Date(m.startedAt).toLocaleString()}`,
    one ? `- Score: ${teamsOf(m)[0].score}${m.rules.official ? `. Negs would have given an opponent ${m.gift} points` : ''}` : `- Score: ${teamsOf(m).map(t=>`${t.name} ${t.score}`).join(', ')}${m.rules.official ? ` (each neg gives every other team ${m.rules.negPts})` : ' (negs do not change the score)'}`,
    `- Questions completed: ${entries.length}`, `- Time to answer: ${m.rules.toss}s toss-up, ${m.rules.bonus}s bonus`,
    m.rules.bossup ? '- Bonuses were played as bossups: open to every team, with a buzz, for 4 points' : null, m.clock ? `- Format: two ${m.clock.length / 60}-minute halves` : null, '',
    '## What the results mean', '', '- **CORRECT**: answered correctly', '- **NEG**: interrupted a toss-up before it was fully read and answered wrong',
    '- **WRONG**: answered wrong after the full question, or on a bonus', `- **NO ANSWER**: ${one ? 'nobody answered' : m.rules.bossup ? 'did not answer (another team may have)' : 'did not answer (the other team may have, and only the team that won a toss-up gets its bonus)'}`,
    m.online ? '- Typed answers were checked automatically, and the host could overrule the result.' : '- Answers were judged by hand. "My answer" appears only where it was typed in.', '- Raised text is written ^{ } and lowered text _{ }.', ''];
  const table = (heading, t, key)=>{
    const rows = new Map(), blank = ()=>[0,0,0,0,0,0,0], total = blank();
    entries.forEach(e=>{
      // a bonus the other team earned was never this team's to answer
      if (!one && e.q.kind === 'BONUS' && !e.attempts.some(a=>a.team === t)) return;
      const k = key(e.q), i = (e.q.kind === 'BONUS' ? { correct:4, wrong:5, neg:5, none:6 } : { correct:0, neg:1, wrong:2, none:3 })[outcome(e, t)];
      if (!rows.has(k)) rows.set(k, blank());
      rows.get(k)[i]++; total[i]++;
    });
    return [`| ${heading} | Toss-up correct | Toss-up neg | Toss-up wrong | Toss-up no answer | Bonus correct | Bonus wrong | Bonus no answer |`, '|---|---|---|---|---|---|---|---|',
      ...[...rows].sort((a,b)=>a[0].localeCompare(b[0])).map(([k, r])=>`| ${cell(k)} | ${r.join(' | ')} |`), `| **Total** | ${total.join(' | ')} |`, ''];
  };
  teams.forEach(t=>{
    out.push(m.solo ? '## Summary' : `## Summary: ${name(t)}`, '', ...table('Topic', t, q=>q.category));
    if (entries.some(e=>e.q.subtopic)) out.push(...table('Subtopic', t, q=>`${q.category}: ${q.subtopic || 'not labeled'}`));
    out.push(...table('Question type', t, q=>q.type || 'Not set'));
    ['neg','wrong'].concat(one ? 'none' : []).forEach(o=>{ const hit = entries.filter(e=>outcome(e, t) === o); out.push(`- ${{ neg:'Negs', wrong:'Wrong', none:'No answer' }[o]}: ${hit.map(e=>ref(e.q)).join('; ') || 'none'}`); });
    out.push('');
  });
  const players = m.solo ? [] : playerStats(m).filter(r=>r.name);
  if (players.length) out.push('## Players', '', '| Player | Team | Toss-ups correct | Negs | Toss-ups wrong | Bonuses given correct | Bonuses given wrong |', '|---|---|---|---|---|---|---|', ...players.map(r=>`| ${cell(r.name)} | ${cell(name(r.team))} | ${r.tc} | ${r.neg} | ${r.tw} | ${r.bc} | ${r.bw} |`), '');
  const buzzText = (a, q)=>{
    if (!a.interrupted) return q.kind === 'BONUS' ? `answered ${a.seconds.toFixed(1)}s after the bonus was read` : `buzzed ${a.seconds.toFixed(1)}s after the question was fully read`;
    if (!a.heard) return 'interrupted before the question text began';
    const w = wordsOf(q.question).slice(0, a.heard).map(x=>x.text);
    return `${q.kind === 'BONUS' ? 'answered' : 'interrupted'} after ${a.sure ? '' : 'at least '}${a.heard} of ${a.total} words, at "${w.length > 8 ? '…' : ''}${w.slice(-8).join(' ')}"`;
  };
  out.push('## Every question', '');
  entries.forEach(e=>{
    const q = e.q, mk = markOf(q.uid);
    out.push(`### ${ref(q)}: ${m.solo ? OUTCOME[outcome(e, 'A')] : e.attempts.map(a=>`${a.player ? a.player + ', ' : ''}${name(a.team)} ${OUTCOME[a.outcome]}`).join('; ') || OUTCOME.none}`, '', `- Topic: ${[q.category, q.subtopic, q.type].filter(Boolean).join(', ')}`);
    e.attempts.forEach(a=>{ out.push(`- Timing${m.solo ? '' : ` (${a.player || name(a.team)})`}: ${buzzText(a, q)}`); if (a.typed) out.push(`- ${m.solo ? 'My answer' : `Answer from ${a.player || name(a.team)}`}: ${a.typed}`); });
    out.push(`- Question: ${q.question.replace(/\s*\n\s*/g, ' ')}`, `- Correct answer: ${q.answer}`);
    if (mk.flagged) out.push('- Flagged for review');
    if (mk.note) out.push(`- My note: ${mk.note.replace(/\s*\n\s*/g, ' ')}`);
    out.push('');
  });
  const done = new Set(entries.map(e=>e.uid)), lastSet = entries.length ? entries[entries.length-1].setIdx : -1, skipped = [], never = [], out_ = new Set(m.skipped || []);
  m.sets.forEach((s, i)=>[s.t, ...s.b].filter(u=>u && !done.has(u) && !out_.has(u)).forEach(u=>(m.qs[u].kind === 'BONUS' && i <= lastSet ? skipped : never).push(ref(m.qs[u]))));
  if (skipped.length || never.length || out_.size) out.push('## Not heard (do not count these as misses)', '', out_.size ? `- Skipped by the host: ${[...out_].map(u=>ref(m.qs[u])).join('; ')}` : null, skipped.length ? `- Bonuses not played: ${skipped.join('; ')}` : null, never.length ? `- Not reached before the match ended: ${never.join('; ')}` : null, '');
  return out.filter(x=>x !== null).join('\n');
}
function downloadReport(m){ download(`${slug(m.title)}-results-${stamp(m.startedAt)}.md`, buildReport(m), 'text/markdown'); }
