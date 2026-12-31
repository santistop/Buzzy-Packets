/* Notation: how question text is stored, shown and spoken.
   Raised text is stored as ^{...} and lowered text as _{...}, so
   "1.0 x 10^{-8}" and "H_{2}SO_{4}" survive editing, JSON and reports. */

const WORD_RE = /(?:[\^_]\{[^{}]*\}|\S)+/g;
const SUP_CHARS = { '⁰':'0','¹':'1','²':'2','³':'3','⁴':'4','⁵':'5','⁶':'6','⁷':'7','⁸':'8','⁹':'9','⁺':'+','⁻':'-','ⁿ':'n' };
const SUB_CHARS = { '₀':'0','₁':'1','₂':'2','₃':'3','₄':'4','₅':'5','₆':'6','₇':'7','₈':'8','₉':'9','₊':'+','₋':'-' };

function escapeHtml(s){
  return String(s == null ? '' : s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
// Safe HTML: everything is escaped first, then only our own markup is added.
function richHtml(s){
  return escapeHtml(s).replace(/\^\{([^{}]*)\}/g, '<sup>$1</sup>').replace(/_\{([^{}]*)\}/g, '<sub>$1</sub>');
}
// Markup removed, for searching ("H2SO4" finds "H_{2}SO_{4}").
function plainText(s){ return String(s || '').replace(/[\^_]\{([^{}]*)\}/g, '$1'); }

function wordsOf(text){
  return [...String(text).matchAll(WORD_RE)].map(m=>({ text: m[0], start: m.index, end: m.index + m[0].length }));
}

/* ---------- speech ---------- */
const ELEMENTS = new Set(('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og').split(' '));
const GREEK = { 'α':'alpha','β':'beta','γ':'gamma','δ':'delta','ε':'epsilon','ϵ':'epsilon','ζ':'zeta','η':'eta','θ':'theta','κ':'kappa','λ':'lambda','μ':'mu','µ':'mu','ν':'nu','ξ':'xi','π':'pi','ρ':'rho','σ':'sigma','τ':'tau','φ':'phi','ϕ':'phi','χ':'chi','ψ':'psi','ω':'omega','Γ':'gamma','Δ':'delta','∆':'delta','Θ':'theta','Λ':'lambda','Σ':'sigma','Φ':'phi','Ψ':'psi','Ω':'omega' };
const SYMBOLS = { '×':'times','·':'times','⋅':'times','÷':'divided by','±':'plus or minus','≤':'less than or equal to','≥':'greater than or equal to','≠':'not equal to','≈':'approximately','~':'approximately','<':'less than','>':'greater than','=':'equals','+':'plus','−':'minus','→':'yields','⇌':'in equilibrium with','∞':'infinity','√':'square root of','∫':'integral of','∂':'partial','∇':'del','∑':'sum of','∝':'proportional to' };
const UNITS = { m:'meters', cm:'centimeters', mm:'millimeters', km:'kilometers', nm:'nanometers', pm:'picometers', 'μm':'micrometers', 'µm':'micrometers', kg:'kilograms', g:'grams', mg:'milligrams', s:'seconds', ms:'milliseconds', min:'minutes', h:'hours', hr:'hours', K:'kelvin', J:'joules', kJ:'kilojoules', MJ:'megajoules', N:'newtons', kN:'kilonewtons', Pa:'pascals', kPa:'kilopascals', atm:'atmospheres', Hz:'hertz', kHz:'kilohertz', MHz:'megahertz', GHz:'gigahertz', W:'watts', kW:'kilowatts', MW:'megawatts', V:'volts', mol:'moles', M:'molar', mM:'millimolar', L:'liters', mL:'milliliters', eV:'electron volts', keV:'kiloelectron volts', MeV:'megaelectron volts', 'Ω':'ohms', T:'tesla', C:'coulombs' };
const singular = (u)=> /^(kelvin|hertz|kilohertz|megahertz|gigahertz|molar|millimolar|tesla)$/.test(u) ? u : u.replace(/s$/, '');

function speakPower(x, base){
  x = x.trim();
  if (/^(st|nd|rd|th)$/i.test(x)) return x;
  if (x === '2') return ' squared ';
  if (x === '3') return ' cubed ';
  if (x === '+') return ' plus ';
  if (x === '-' || x === '−') return ' minus ';
  if (!base) return ' ' + speakToken(x) + ' ';
  return ' to the ' + speakToken(x.replace(/^\((.*)\)$/, '$1')) + ' ';
}

// "H_{2}SO_{4}" / "CO2" / "Ca^{2+}" -> spelled out; null when it isn't a formula.
function speakFormula(tok){
  let s = tok.replace(/_\{(\d+)\}/g, '$1'), charge = '', iso = '';
  s = s.replace(/^\^\{(\d+)\}/, (_, n)=>{ iso = n + ' '; return ''; });
  s = s.replace(/\^\{(\d*)([+\-−])\}$/, (_, n, sign)=>{ charge = ` ${n} ${sign === '+' ? 'plus' : 'minus'}`; return ''; });
  const m = s.match(/^(\d*)((?:[A-Z][a-z]?\d*|\((?:[A-Z][a-z]?\d*)+\)\d*)+)$/);
  if (!m) return null;
  const syms = m[2].match(/[A-Z][a-z]?/g);
  if (!syms.every(x=>ELEMENTS.has(x))) return null;
  if (!charge && !iso && !/\d/.test(m[2]) && !(syms.length > 1 && /[a-z]/.test(m[2]))) return null;
  const body = m[2].replace(/[()]/g, '').replace(/([A-Z])([a-z]?)(\d*)/g, (_, a, b, n)=> ` ${a}${b ? ' ' + b.toUpperCase() : ''}${n ? ' ' + n : ''}`);
  return (iso + m[1] + body + charge).replace(/\s+/g, ' ').trim();
}

function speakToken(tok){
  let s = tok.replace(/[⁰¹²³⁴-⁹⁺⁻ⁿ]+/g, r=>'^{' + [...r].map(c=>SUP_CHARS[c]).join('') + '}')
             .replace(/[₀-₉₊₋]+/g, r=>'_{' + [...r].map(c=>SUB_CHARS[c]).join('') + '}');
  const formula = speakFormula(s);
  if (formula) return formula;
  if (/^\d+\/\d+$/.test(s)) return s.replace('/', ' over ');
  s = s.replace(/\blog_\{([^{}]*)\}/g, 'log base $1 ');
  s = s.replace(/_\{([^{}]*)\}/g, (_, x)=>' ' + speakToken(x) + ' ');
  s = s.replace(/(^|[^\s])\^\{([^{}]*)\}/g, (_, b, x)=> b + speakPower(x, b));
  s = s.replace(/([\w)])\^(\([^)]*\)|[-−]?[\w.]+)/g, (_, b, x)=> b + speakPower(x, b));
  s = s.replace(/^[-−](?=[\d.]|[a-z]\b)/, 'negative ');
  s = s.replace(/°C\b/g, ' degrees Celsius').replace(/°F\b/g, ' degrees Fahrenheit').replace(/°/g, ' degrees ');
  s = s.replace(/^(--+|–|—)$/, ',');
  s = [...s].map(c=> GREEK[c] ? ` ${GREEK[c]} ` : SYMBOLS[c] ? ` ${SYMBOLS[c]} ` : c).join('');
  return s.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
}

function speakUnit(tok, prevWord){
  const one = /^1$/.test(prevWord);
  const part = (p, denom)=>{
    const m = p.match(/^([A-Za-zΩμµ]+)(?:\^\{?([-−]?\d)\}?)?$/);
    if (!m || !UNITS[m[1]]) return null;
    let u = denom || one ? singular(UNITS[m[1]]) : UNITS[m[1]];
    if (!m[2]) return u;
    if (/^[-−]/.test(m[2])) return 'per ' + singular(UNITS[m[1]]) + (m[2].slice(1) === '1' ? '' : speakPower(m[2].slice(1), 'x').trimEnd());
    return u + speakPower(m[2], 'x').trimEnd();
  };
  const parts = tok.split('/').map((p, i)=>part(p, i > 0));
  return parts.every(Boolean) ? parts.join(' per ') : null;
}

// Turns one displayed word into what the voice should say.
function speakWord(word, prev, next){
  const m = word.match(/^([("'“‘\[]*)(.*?)([)\]"'”’,;:?!.]*)$/s);
  let [, , core, tail] = m;
  // keep brackets that belong to the token itself, e.g. Mg(OH)2 or f(x)
  if (tail.startsWith(')') && (core.match(/\(/g) || []).length > (core.match(/\)/g) || []).length){ core += ')'; tail = tail.slice(1); }
  if (!core) return tail.replace(/[)\]"'”’]/g, '');
  const punct = (tail.match(/[,;:?!.]/) || [''])[0];
  const prevNum = prev && /\d\}?$/.test(prev) && !/^\d+[).]$/.test(prev);
  let out = null;
  if (prevNum) out = speakUnit(core, prev);
  if (!out && prevNum && core === 'x' && next && /^[(\d]/.test(next)) out = 'times';
  if (!out) out = speakToken(core);
  return out + punct;
}

// Speech text plus a map back to the displayed words, so highlighting stays
// in step even when "10^{-8}" is spoken as five words.
function speechFor(words, from, to){
  let spoken = '';
  const map = [];
  for (let i = from; i < to; i++){
    const said = speakWord(words[i].text, i > from ? words[i-1].text : '', i + 1 < to ? words[i+1].text : '');
    if (!said) continue;
    if (spoken) spoken += ' ';
    map.push({ at: spoken.length, word: i });
    spoken += said;
  }
  return { spoken, map, last: to - 1 };
}

// Splits a question into spoken pieces: the stem by sentence, then each
// choice as letter, pause, full text (including any wrapped lines).
function buildReadingQueue(text){
  const words = wordsOf(text);
  const atLineStart = (w)=> w.start === 0 || /\n\s*$/.test(text.slice(0, w.start));
  const labels = words.map((w, i)=> /^[WXYZ]\)$/.test(w.text) && atLineStart(w) ? i : -1).filter(i=>i >= 0);
  const stemEnd = labels.length ? labels[0] : words.length;
  const queue = [];
  let start = 0;
  for (let i = 0; i < stemEnd; i++){
    const last = i === stemEnd - 1;
    const sentenceEnd = /[.?!]["”)]*$/.test(words[i].text) && words[i].text.length > 3 && !last && /^["“(]*[A-Z0-9]/.test(words[i+1].text);
    if (last || sentenceEnd || i - start >= 40){
      queue.push(speechFor(words, start, i + 1));
      start = i + 1;
    }
  }
  queue.push({ pause: 450 });
  labels.forEach((li, k)=>{
    const end = k + 1 < labels.length ? labels[k+1] : words.length;
    queue.push({ spoken: words[li].text[0].toLowerCase(), map: [{ at: 0, word: li }], last: li });
    queue.push({ pause: 300 });
    if (end > li + 1) queue.push(speechFor(words, li + 1, end));
    queue.push({ pause: 350 });
  });
  return queue.filter(it=>it.pause || it.spoken);
}
function spokenText(text){ const w = wordsOf(text); return speechFor(w, 0, w.length).spoken; }
