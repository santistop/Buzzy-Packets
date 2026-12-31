/* Checking a typed answer against the answer line. Deliberately strict: a
   one-letter difference can be a different answer (ethane, ethene), so only
   clear matches pass and people can overrule the rest. */
function normAnswer(s){
  // Keep powers of numbers distinct (10^23 is not 1023) but let Ca2+ match Ca^{2+}.
  const t = String(s || '').replace(/(\d)\^\{?([-−]?\d+)\}?/g, '$1†$2').replace(/\^(?!\{)/g, '').replace(/[×*]/g, 'x');
  return plainText(t).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[αβγδεθλμπσφω]/g, c=>GREEK[c] || c).replace(/−/g, '-').replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/[“”"'’`]/g, '').replace(/\s*\/\s*/g, '/').replace(/(^|[^\d])[.](?!\d)|[;:!?()[\]]/g, '$1 ').replace(/(\D|^)-(?!\d)|([a-z])-(?=[a-z\d])/g, '$1$2 ')
    .replace(/[,&+]|\band\b/g, ' ').replace(/^\s*(?:the|an|a)\s+(?=\S{2})/, '').replace(/[.]\s*$/, '').replace(/(\d)\s*x\s*(?=10†)/g, '$1x').replace(/\s+/g, ' ').trim();
}
function answerNumber(s){
  const t = s.trim();
  let m = t.match(/^(-?\d*\.?\d+)\/(-?\d*\.?\d+)$/); if (m && +m[2]) return m[1] / m[2];
  m = t.match(/^-?(?:\d+\.?\d*|\.\d+)$/); return m ? parseFloat(t) : null;
}
// All answers the packet allows, and any it rules out.
function allowedAnswers(line){
  const no = [], yes = [];
  let main = String(line || '');
  const split = (s)=> s.split(/;|,?\s+or\s+|,\s+/i).map(x=>x.trim()).filter(Boolean);
  main = main.replace(/[([]\s*(?:do not accept|don't accept|reject)\s*:?\s*([^)\]]*)[)\]]/gi, (_, x)=>{ no.push(x, ...split(x)); return ' '; });
  main = main.replace(/[([]\s*(?:also\s+)?accept\s*:?\s*([^)\]]*)[)\]]/gi, (_, x)=>{ yes.push(x, ...split(x)); return ' '; });
  const base = main.trim();
  yes.unshift(base, base.replace(/\([^)]*\)/g, ' '), base.replace(/[()]/g, ''));
  return { yes: [...new Set(yes.map(normAnswer).filter(Boolean))], no: no.map(normAnswer).filter(Boolean) };
}
function checkAnswer(q, given){
  const g = normAnswer(given);
  if (!g) return false;
  const mc = String(q.answer).match(/^\s*([WXYZ])\s*[).:]\s*(.*)$/is);
  if (mc){
    const letter = mc[1].toLowerCase(), text = allowedAnswers(mc[2]);
    const m = String(given).trim().match(/^([wxyz])(?:\s*[).:]\s*|\s+|$)(.*)$/is);
    if (m && !text.yes.includes(g)) return m[1].toLowerCase() === letter && (!m[2].trim() || text.yes.includes(normAnswer(m[2])));   // letter and words must both be right
    return text.yes.includes(g);
  }
  const { yes, no } = allowedAnswers(q.answer);
  if (no.includes(g)) return false;
  if (yes.includes(g)) return true;
  const n = answerNumber(g);
  return n !== null && yes.some(y=>{ const v = answerNumber(y); return v !== null && Math.abs(v - n) <= Math.abs(v) * 1e-9; });
}
