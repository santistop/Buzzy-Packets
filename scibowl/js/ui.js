/* Small helpers. h() builds elements from data, so question text can never be
   treated as HTML. */
const $ = (id)=> document.getElementById(id);
function h(tag, props, ...kids){
  const el = document.createElement(tag);
  Object.entries(props || {}).forEach(([k, v])=>{
    if (v == null || v === false) return;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'rich') el.innerHTML = richHtml(v);
    else if (k === 'value' || k === 'checked') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  });
  kids.flat(9).forEach(c=>{ if (c != null && c !== false) el.append(c); });
  return el;
}
function fill(el, ...kids){ el.replaceChildren(...kids.flat(9).filter(c=>c != null && c !== false)); return el; }
const btn = (label, onclick, cls, extra)=> h('button', { type:'button', class: cls, onclick, ...extra }, label);
const chip = (label, on, onclick, title)=> h('button', { type:'button', class:'chip', 'aria-pressed': String(!!on), onclick, title }, label);
let fieldSeq = 0;
function field(label, input, hint){
  const id = input.id || (input.id = 'f' + (++fieldSeq));
  return h('div', { class:'field' }, h('label', { for: id }, label), input, hint && h('p', { class:'hint' }, hint));
}
function check(label, checked, onchange){
  return h('label', { class:'check' }, h('input', { type:'checkbox', checked, onchange: (e)=>onchange(e.target.checked) }), h('span', {}, label));
}
function select(options, value, onchange){
  const s = h('select', { onchange: (e)=>onchange && onchange(e.target.value) }, options.map(([v, t])=>h('option', { value: v }, t)));
  s.value = value; return s;
}
function numberInput(value, min, max, onchange, step){
  return h('input', { type:'number', value, min, max, step: step || 1, onchange: (e)=>{
    const v = Math.min(max, Math.max(min, parseFloat(e.target.value)));
    e.target.value = Number.isFinite(v) ? v : value;
    if (Number.isFinite(v)) onchange(v);
  } });
}
let toastTimer;
function toast(msg){
  let t = document.querySelector('.toast');
  if (!t){ t = h('div', { class:'toast', role:'status' }); document.body.append(t); }
  t.textContent = msg; clearTimeout(toastTimer); toastTimer = setTimeout(()=>t.remove(), 4500);
}
const announce = (msg)=>{ $('live').textContent = msg; };
function dialog(title, body, actions, big){
  const d = h('dialog', { class: big ? 'big' : '', 'aria-label': title }, h('h2', {}, title), body, h('div', { class:'actions', style:'justify-content:flex-end;margin-top:1.1rem' }, actions(()=>d.close())));
  d.addEventListener('close', ()=>d.remove());
  d.addEventListener('click', (e)=>{ if (e.target === d) d.close(); });
  document.body.append(d); d.showModal(); return d;
}
function confirmBox(title, text, yes, onYes){
  dialog(title, h('p', { class:'hint' }, text), (close)=>[btn('Cancel', close), btn(yes, ()=>{ close(); onYes(); }, 'danger')]);
}
function download(name, text, type){
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' })), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href), 2000);
}
const slug = (s)=> String(s || '').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/(^-|-$)/g,'').slice(0, 80) || 'packet';
const stamp = (t)=>{ const d = new Date(t), p = (n)=>String(n).padStart(2,'0'); return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`; };
const plural = (n, w)=> `${n} ${w}${n === 1 ? '' : 's'}`;
const typing = (e)=> /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'checkbox';
function shuffled(list){ const a = list.slice(); for (let i = a.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const kindBadge = (q)=> h('span', { class:'badge ' + (q.kind === 'BONUS' ? 'bonus' : 'toss') }, q.kind === 'BONUS' ? 'Bonus' : 'Toss-up');
const topicLine = (q)=> [q.category, q.subtopic, q.type].filter(Boolean).join(' · ');

const TABS = [['home','Packets'],['room','Play online'],['search','Search'],['progress','Progress'],['settings','Settings']];
const RENDER = {};           // screen name -> function that draws it
let currentScreen = 'home';
function go(name, ...args){
  currentScreen = name;
  if (document.activeElement) document.activeElement.blur();   // the old screen's button must not keep the keyboard
  document.body.classList.remove('focus');
  document.body.classList.toggle('playing', name === 'match' || (name === 'room' && !!ON && ON.inGame()));
  document.querySelectorAll('.screen').forEach(s=>s.classList.toggle('active', s.id === 'screen-' + name));
  fill($('nav'), TABS.map(([id, label])=> h('button', { type:'button', 'aria-current': id === name ? 'page' : null, onclick: ()=>go(id) }, label)));
  if (RENDER[name]) RENDER[name](...args);
}
