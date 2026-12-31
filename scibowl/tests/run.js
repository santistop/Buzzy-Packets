// Run with:  node tests/run.js
// Checks notation, speech and parsing. Add a packet to tests/packets as
// name.txt (text as the PDF gives it) and its expectations below.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ctx = vm.createContext({ console });
for (const f of ['richtext.js','parser.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', f), 'utf8'), ctx);
const run = (code, vars = {})=>{ Object.assign(ctx, vars); return vm.runInContext(code, ctx); };
let bad = 0, n = 0;
const eq = (name, got, want)=>{ n++; const a = JSON.stringify(got), b = JSON.stringify(want); if (a !== b){ bad++; console.log(`FAIL ${name}\n  got  ${a}\n  want ${b}`); } };
const parse = (t)=> run('parsePacket(T)', { T: t });

/* ---- notation from a PDF ---- */
const line = (...segs)=>{ let x = 60; return segs.map(s=>{ const [str, size = 11, dy = 0] = Array.isArray(s) ? s : [s]; const it = { x, y: 700 + dy, size, str, width: str.length * size * 0.5 }; x += it.width; return it; }); };
const layout = (items)=> run('layoutLines(I)', { I: items });
eq('negative exponent', layout(line('1.0 x 10', ['-8',7,4], ' M HCl')), ['1.0 x 10^{-8} M HCl']);
eq('subscripts', layout(line('H', ['2',7,-3], 'SO', ['4',7,-3], ' is')), ['H_{2}SO_{4} is']);
eq('same-size raised text', layout(line('x', ['2',11,4], ' + 1')), ['x^{2} + 1']);
eq('ion charge', layout(line('Ca', ['2+',7,4], ' and Cl', ['-',7,4])), ['Ca^{2+} and Cl^{-}']);
eq('degree sign', layout(line('25', ['o',7,4], 'C')), ['25°C']);
eq('exponent that starts a line of items', layout([...line(['14',7,4], 'C decays')]), ['^{14}C decays']);
eq('separate lines stay separate', layout([{x:60,y:700,size:11,str:'one',width:16},{x:60,y:686,size:11,str:'two',width:16}]), ['one','two']);

/* ---- display and speech ---- */
eq('display is escaped', run('richHtml("a<b ^{2} <img onerror=x>")'), 'a&lt;b <sup>2</sup> &lt;img onerror=x&gt;');
const say = (t)=> run('spokenText(T)', { T: t });
const speech = {
  '1.0 x 10^{-8} M HCl': '1.0 times 10 to the negative 8 molar H C L',
  '10^{23}': '10 to the 23', 'H_{2}SO_{4}': 'H 2 S O 4', 'H2SO4': 'H 2 S O 4', 'Mg(OH)2': 'M G O H 2',
  'Ca^{2+}': 'C A 2 plus', 'Cl^{-}': 'C L minus', '2e^e': '2e to the e', 'x^2': 'x squared', 'x^{3}.': 'x cubed.',
  '9.8 m/s^{2}': '9.8 meters per second squared', '40 kJ/mol': '40 kilojoules per mole', '1/36': '1 over 36',
  'λ = 5': 'lambda equals 5', '∆E > 3': 'delta E greater than 3', '-5': 'negative 5', '25°C': '25 degrees Celsius',
  'the 5^{th} DNA base': 'the 5th DNA base', 'log_{2} 8': 'log base 2 8', '^{14}C': '14 C', '10⁻⁸': '10 to the negative 8',
  'He is at a lab. No one can go.': 'He is at a lab. No one can go.', 'Is it a self-assembling peptide?': 'Is it a self-assembling peptide?'
};
Object.entries(speech).forEach(([k, v])=> eq('speech ' + k, say(k), v));
const spoken = (t)=> run('buildReadingQueue(T).filter(x=>x.spoken).map(x=>x.spoken)', { T: t });
eq('choices read in full', spoken('Best describes it?\nW) It is always transcribed\nregardless of lactose\nX) Induced'), ['Best describes it?','w','It is always transcribed regardless of lactose','x','Induced']);

/* ---- splitting ---- */
const brief = (qs)=> qs.map(q=>[q.kind, q.n, q.category, q.type, q.question, q.answer]);
let qs = parse('TOSS-UP\n1) Energy -- Short Answer This one lost its answer.\nBONUS\n1) Energy -- Short Answer Name the lab in Tennessee.\nANSWER: Oak Ridge');
eq('lost answer does not merge', brief(qs), [['TOSS-UP','1','Energy','Short Answer','This one lost its answer.',''],['BONUS','1','Energy','Short Answer','Name the lab in Tennessee.','Oak Ridge']]);
eq('lost answer is flagged', run('questionIssues(Q)', { Q: qs[0] }), ['No answer line was found']);
qs = parse('Packet title\nTOSS -U P\n2) Biology – Multiple Choice Energy and chemistry of the bonus\nround. Which?\nW) one\nwrapped X) two\nY) three\nZ) four\nANSWER: W) ONE\nBONUS\n2) Math Short Answer What is 3/4 of 8?\nANSWER: 6');
eq('header words inside a question survive', brief(qs), [['TOSS-UP','2','Biology','Multiple Choice','Energy and chemistry of the bonus round. Which?\nW) one wrapped\nX) two\nY) three\nZ) four','W) ONE'],['BONUS','2','Mathematics','Short Answer','What is 3/4 of 8?','6']]);
qs = parse('1) Physics - Short Answer What is A?\nANSWER: a\n1) Physics - Short Answer What is B?\nANSWER: b\n2) Physics - Short Answer What is C?\nANSWER: c');
eq('no headings: kinds alternate', qs.map(q=>[q.kind, q.n, q.kindGuessed]), [['TOSS-UP','1',true],['BONUS','1',true],['TOSS-UP','2',true]]);
qs = parse('TOSS-UP\n1) Physics Short Answer What is Q?\nANSWER: a (no\nbonus awarded here)\nBONUS\n1) Physics Short Answer What is R?\nANSWER: 1) x 2) y');
eq('"bonus" inside an answer', qs.map(q=>q.answer), ['a (no bonus awarded here)','1) x 2) y']);
const two = run('joinPages(P)', { P: [['ROUND 1','TOSS-UP','1) Math Short Answer A one?','ANSWER: 1','Round 1 Page 1'],['ROUND 2','TOSS-UP','1) Math Short Answer A two?','W) 1/2','ANSWER: 2','Round 2 Page 2']] });
eq('rounds and pages', parse(two).map(q=>[q.round, q.page, q.answer]), [[1,1,'1'],[2,2,'2']]);
eq('flattened exponent is flagged', run('questionIssues(Q)', { Q: { question:'What is 6 x 1023?', answer:'x', category:'Chemistry', type:'' } }), ['An exponent may have been flattened']);
eq('missing number is reported', run('packetWarnings(Q)', { Q: [1,2,4].map(i=>({ n:''+i, round:1, kind:'TOSS-UP' })) }), ['toss-up 3 missing']);

/* ---- JSON ---- */
eq('old export loads', run('(r=>[r.old,r.questions.length,r.dropped,r.questions[0].kind])(readPacketJson(D))', { D: { meta:{}, questions:[{ question:'Hello there?', answer:'a', kind:'BONUS' }, null, { question:{ evil:1 } }] } }), [true,1,2,'BONUS']);
eq('old round mix-up is repaired', run('readPacketJson({questions:[{n:"1",round:1,kind:"TOSS-UP",question:"What one?"},{n:"1",round:4,kind:"BONUS",question:"What two?"}]}).questions.map(q=>q.round)'), [4,4]);
eq('ids are stable and unique', run('(()=>{const m=()=>assignIds("p",[{n:"1",kind:"TOSS-UP",round:1,question:"a"},{n:"1",kind:"TOSS-UP",round:1,question:"a"}]).map(q=>q.uid);const a=m();return [a[0]!==a[1], a.join()===m().join()]})()'), [true,true]);

/* ---- a whole packet ---- */
const dir = path.join(__dirname, 'packets');
const expected = JSON.parse(fs.readFileSync(path.join(dir, 'expected.json'), 'utf8'));
Object.entries(expected).forEach(([file, want])=>{
  const got = parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const cats = {}; got.forEach(q=> cats[q.category] = (cats[q.category] || 0) + 1);
  const issues = got.flatMap(q=>run('questionIssues(Q)', { Q: q }).map(i=>q.kind + ' ' + q.n + ': ' + i));
  eq(file, { questions: got.length, sets: run('buildSets(Q).length', { Q: got }), cats, issues, warnings: run('packetWarnings(Q)', { Q: got }) }, want);
});
console.log(bad ? `${bad} of ${n} checks failed` : `All ${n} checks passed`);
process.exit(bad ? 1 : 0);
