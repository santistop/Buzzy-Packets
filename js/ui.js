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
// One consistent icon set, drawn for this app.
const ICONS = { check:'M5 13l4.5 4.5L19 7', cross:'M6 6l12 12M18 6L6 18', star:'M12 4l2.4 5.2 5.6.6-4.2 3.8 1.2 5.6L12 16.3 7 19.2l1.2-5.6L4 9.8l5.6-.6z', flag:'M6 21V4h11l-2.5 4L17 12H6', more:'M5 12h.01M12 12h.01M19 12h.01', plus:'M12 5v14M5 12h14', up:'M12 19V5M6 11l6-6 6 6', down:'M12 5v14M6 13l6 6 6-6' };
function icon(name, label){
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  s.setAttribute('class', 'i'); s.setAttribute('viewBox', '0 0 24 24'); if (label){ s.setAttribute('role', 'img'); s.setAttribute('aria-label', label); } else s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', ICONS[name]); if (name === 'more') s.style.strokeWidth = 4; s.append(p); return s;
}
// A button that opens a short list of less-used actions: [[label, action, class]].
let openMenu = null;
function closeMenu(){ if (!openMenu) return; const { list, button } = openMenu; openMenu = null; list.remove(); button.setAttribute('aria-expanded', 'false'); document.dispatchEvent(new Event('menuclosed')); }
function menu(label, items){
  const button = h('button', { type:'button', class:'icon', 'aria-label': label, title: label, 'aria-haspopup':'menu', 'aria-expanded':'false', onclick: ()=>{
    if (openMenu && openMenu.button === button){ closeMenu(); return; }
    closeMenu();
    const list = h('div', { class:'menu-list', role:'menu' }, items.filter(Boolean).map(([t, fn, cls])=>h('button', { type:'button', role:'menuitem', class: cls, onclick: ()=>{ closeMenu(); fn(); } }, t)));
    (button.closest('dialog') || document.body).append(list);
    const b = button.getBoundingClientRect(), l = list.getBoundingClientRect();
    list.style.left = Math.max(8, Math.min(b.right - l.width, innerWidth - l.width - 8)) + 'px'; list.style.top = (b.bottom + l.height + 8 > innerHeight ? Math.max(8, b.top - l.height - 4) : b.bottom + 4) + 'px';
    openMenu = { list, button }; button.setAttribute('aria-expanded', 'true'); list.firstChild.focus({ focusVisible: false });
  } }, icon('more'));
  return button;
}
document.addEventListener('pointerdown', (e)=>{ if (openMenu && !openMenu.list.contains(e.target) && !openMenu.button.contains(e.target)) closeMenu(); });
document.addEventListener('scroll', (e)=>{ if (openMenu && e.target.contains && !openMenu.list.contains(e.target)) closeMenu(); }, true);
document.addEventListener('keydown', (e)=>{
  if (!openMenu) return;
  const all = [...openMenu.list.children], i = all.indexOf(document.activeElement);
  if (e.key === 'Escape'){ const b = openMenu.button; e.preventDefault(); e.stopPropagation(); closeMenu(); b.focus(); }
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp'){ e.preventDefault(); e.stopPropagation(); all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus(); }
  else if (e.key === 'Tab') closeMenu();
}, true);
const chip = (label, on, onclick, title)=> h('button', { type:'button', class:'chip', 'aria-pressed': String(!!on), onclick, title }, label);
// Topic buttons. picked = null means every topic; the first tap narrows to one, more taps add to it.
function topicChips(all, picked, onPick){
  const now = pickedTopics(all, picked);
  return h('div', { class:'field' }, h('p', { class:'label' }, 'Topics'), h('div', { class:'chips', role:'group', 'aria-label':'Topics' }, chip('All topics', !now, ()=>onPick(null)),
    all.map(c=>chip(c, !!now && now.has(c), ()=>{ const s = new Set(now || []); s.has(c) ? s.delete(c) : s.add(c); onPick(s.size && s.size < all.length ? s : null); }))));
}
// Only the picked topics these questions have. None of them present counts as every topic.
function pickedTopics(all, picked){ const s = new Set(all.filter(c=>picked && picked.has(c))); return s.size && s.size < all.length ? s : null; }
// Keeps the picked topics. A question with no topic label stays with its partner if that one is picked.
function setsForTopics(sets, picked){
  if (!picked) return sets;
  return sets.map(s=>{ const all = [s.tossup, ...s.bonuses].filter(Boolean), hit = all.some(q=>picked.has(q.category)), ok = (q)=>q && hit && (picked.has(q.category) || q.category === 'Uncategorized');
    return { ...s, tossup: ok(s.tossup) ? s.tossup : null, bonuses: s.bonuses.filter(ok) }; }).filter(s=>s.tossup || s.bonuses.length);
}
const withTopics = (title, picked)=> picked ? `${title} (${[...picked].join(', ')})` : title;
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
const topicLine = (q)=> [q.category, q.subtopic, q.type].filter(Boolean).join(', ');

const TABS = [['home','Packets'],['room','Play online'],['search','Search'],['progress','Progress'],['settings','Settings']];
const RENDER = {};           // screen name -> function that draws it
let currentScreen = 'home';
function go(name, ...args){
  currentScreen = name; closeMenu();
  if (document.activeElement) document.activeElement.blur();   // the old screen's button must not keep the keyboard
  document.body.classList.remove('focus');
  document.body.classList.toggle('playing', name === 'match' || (name === 'room' && !!ON && ON.inGame()));
  document.querySelectorAll('.screen').forEach(s=>s.classList.toggle('active', s.id === 'screen-' + name));
  fill($('nav'), TABS.map(([id, label])=> h('button', { type:'button', 'aria-current': id === name ? 'page' : null, onclick: ()=>go(id) }, label)));
  if (RENDER[name]) RENDER[name](...args);
}
