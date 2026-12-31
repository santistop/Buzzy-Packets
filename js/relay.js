/* Backup route for online play. Some networks block direct connections between
   browsers. When that happens, messages go through a public message server over
   an ordinary secure web connection instead, encrypted with a key made from the
   room code, so the server only passes along scrambled data. */
// The first two use port 443, the same as ordinary websites, so strict networks allow them.
let RELAYS = ['wss://mqtt.eclipseprojects.io/mqtt', 'wss://demo@demo.tbmq.io/mqtt', 'wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];

// Just enough of the MQTT 3.1.1 protocol to publish and subscribe.
class Mqtt {
  constructor(url, { onOpen, onMessage, onClose }){
    this.enc = new TextEncoder(); this.dec = new TextDecoder(); this.buf = new Uint8Array(0); this.ready = false; this.packetId = 1;
    const down = ()=>{ if (this.dead) return; this.dead = true; this.ready = false; clearInterval(this.beat); clearTimeout(this.guard); try { this.ws.close(); } catch(e){} onClose(); };
    this.guard = setTimeout(down, 9000); this.onMessage = onMessage; this.down = down;
    const user = (url.match(/^wss?:\/\/([^@/]+)@/) || [])[1];
    try { this.ws = new WebSocket(url.replace(/\/\/[^@/]+@/, '//'), 'mqtt'); } catch(e){ setTimeout(down); return; }
    this.ws.binaryType = 'arraybuffer';
    this.ws.onopen = ()=> this.packet(0x10, [...this.str('MQTT'), 4, user ? 0x82 : 2, 0, 30, ...this.str('bz' + newId() + newId().slice(0, 4)), ...(user ? this.str(user) : [])]);
    this.ws.onmessage = (e)=>{ const n = new Uint8Array(e.data), j = new Uint8Array(this.buf.length + n.length); j.set(this.buf); j.set(n, this.buf.length); this.buf = j; this.parse(()=>{ clearTimeout(this.guard); this.ready = true; this.beat = setInterval(()=>this.packet(0xC0, []), 12000); onOpen(); }); };
    this.ws.onclose = this.ws.onerror = down;
  }
  str(s){ const b = this.enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; }
  packet(type, head, body = new Uint8Array(0)){
    if (!this.ws || this.ws.readyState !== 1) return;
    let len = head.length + body.length; const L = []; do { let d = len % 128; len = Math.floor(len / 128); if (len) d |= 128; L.push(d); } while (len);
    const out = new Uint8Array(1 + L.length + head.length + body.length); out[0] = type; out.set(L, 1); out.set(head, 1 + L.length); out.set(body, 1 + L.length + head.length); this.ws.send(out);
  }
  subscribe(topic){ const id = this.packetId++; this.packet(0x82, [id >> 8, id & 255, ...this.str(topic), 0]); }
  publish(topic, bytes){ this.packet(0x30, this.str(topic), bytes); }
  parse(connected){
    for (;;){
      const b = this.buf; if (b.length < 2) return;
      let len = 0, mul = 1, i = 1, d; do { if (i >= b.length) return; d = b[i++]; len += (d & 127) * mul; mul *= 128; } while (d & 128);
      if (b.length < i + len) return;
      const body = b.slice(i, i + len), type = b[0] >> 4; this.buf = b.slice(i + len);
      if (type === 2){ if (body[1] !== 0){ this.down(); return; } connected(); }
      else if (type === 3){ const n = body[0] << 8 | body[1]; this.onMessage(this.dec.decode(body.slice(2, 2 + n)), body.slice(2 + n + (b[0] & 6 ? 2 : 0))); }
    }
  }
}

const roomKeys = async (code)=>{
  const te = new TextEncoder(), base = await crypto.subtle.importKey('raw', te.encode(code), 'PBKDF2', false, ['deriveKey','deriveBits']);
  const how = (salt)=>({ name:'PBKDF2', hash:'SHA-256', iterations: 150000, salt: te.encode('buzzy-' + salt) });
  const topic = [...new Uint8Array(await crypto.subtle.deriveBits(how('topic'), base, 128))].map(x=>x.toString(16).padStart(2, '0')).join('');
  return { topic: 'buzzy/' + topic, key: await crypto.subtle.deriveKey(how('key'), base, { name:'AES-GCM', length: 256 }, false, ['encrypt','decrypt']) };
};
async function seal(key, obj){ const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name:'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)))), out = new Uint8Array(12 + c.length); out.set(iv); out.set(c, 12); return out; }
async function unseal(key, b){ return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name:'AES-GCM', iv: b.slice(0, 12) }, key, b.slice(12)))); }

// Looks like a PeerJS connection: open, send(), close(), on('open' | 'data' | 'close').
class RelayConn {
  constructor(mq, key, to, id){ Object.assign(this, { mq, key, to, id, open: false, on_: {}, q: Promise.resolve(), n: 0, seen: Date.now() }); }
  on(k, f){ (this.on_[k] = this.on_[k] || []).push(f); }
  emit(k, v){ (this.on_[k] || []).forEach(f=>f(v)); }
  raw(o){ const n = ++this.n; this.q = this.q.then(async ()=>this.mq.publish(this.to, await seal(this.key, { ...o, id: this.id, n }))).catch(()=>{}); }   // one at a time, so order holds
  send(msg){ if (this.open) this.raw({ m: msg }); }
  // A closing page can't wait for encryption, so its goodbye is prepared in advance.
  async prepareBye(){ this.bye = await seal(this.key, { bye: 1, id: this.id, n: 1e15 }); }
  sayBye(){ if (this.open && this.bye) this.mq.publish(this.to, this.bye); }
  close(silent){ if (!this.open && this.closed) return; if (!silent) this.raw({ bye: 1 }); this.open = false; if (!this.closed){ this.closed = true; this.emit('close'); } }
}

// Host side: listens on every relay server.
class RelayHost {
  constructor(code, onConn, onChange){ this.onConn = onConn; this.onChange = onChange; this.links = new Map(); this.up = 0; this.start(code).catch(()=>{}); }
  async start(code){ const k = await roomKeys(code); RELAYS.forEach(u=>this.listen(u, k)); this.sweep = setInterval(()=>this.links.forEach(c=>{ if (Date.now() - c.seen > 12000) this.drop(c); }), 3000); }
  drop(c){ this.links.delete(c.lk); c.close(true); }
  listen(url, k){
    if (this.off) return;
    let was = false, inbox = Promise.resolve();
    const mq = new Mqtt(url, {
      onOpen: ()=>{ was = true; this.up++; mq.subscribe(k.topic + '/h'); this.onChange(); },
      onMessage: (_, bytes)=>{ inbox = inbox.then(async ()=>{
        const o = await unseal(k.key, bytes); if (typeof o.id !== 'string' || !/^[\w-]{4,60}$/.test(o.id)) return;
        const lk = url + o.id; let c = this.links.get(lk);
        if (o.hi){ if (!c){ if (this.links.size > 40) return; c = new RelayConn(mq, k.key, k.topic + '/p/' + o.id, 'host'); c.lk = lk; c.last = 0; c.open = true; this.links.set(lk, c); this.onConn(c); } c.seen = Date.now(); c.raw({ hi: 1 }); return; }
        if (!c || !(o.n > c.last)) return;      // ignore strangers and replays
        c.last = o.n; c.seen = Date.now(); if (o.bye) this.drop(c); else if (o.m) c.emit('data', o.m);
      }).catch(()=>{}); },
      onClose: ()=>{ if (was) this.up--; [...this.links.values()].filter(c=>c.mq === mq).forEach(c=>this.drop(c)); this.onChange(); if (!this.off) setTimeout(()=>this.listen(url, k), 5000); }
    });
    (this.mqs = this.mqs || new Set()).add(mq);
  }
  destroy(){ this.off = true; clearInterval(this.sweep); this.links.forEach(c=>c.close()); setTimeout(()=>(this.mqs || []).forEach(m=>m.down()), 400); }
}

// Player side: tries every relay server and uses the first where the host answers.
async function relayJoin(code, live, onConn){
  const k = await roomKeys(code); let won = null; const mqs = [];
  RELAYS.forEach(url=>{
    if (!live()) return;
    const id = 'p' + newId(), c = { c: null }; let hi, inbox = Promise.resolve();
    const mq = new Mqtt(url, {
      onOpen: ()=>{ mq.subscribe(k.topic + '/p/' + id); c.c = new RelayConn(mq, k.key, k.topic + '/h', id); let tries = 0;
        hi = setInterval(()=>{ if (won || !live() || tries++ > 12){ clearInterval(hi); if (won !== c.c) mq.down(); return; } c.c.raw({ hi: 1 }); }, 1000); setTimeout(()=>c.c.raw({ hi: 1 }), 150); },
      onMessage: (_, bytes)=>{ inbox = inbox.then(async ()=>{
        const o = await unseal(k.key, bytes), r = c.c; if (!r) return;
        if (o.hi){ if (!won && live()){ won = r; r.open = true; r.prepareBye().catch(()=>{}); r.last = o.n; clearInterval(hi); r.watch = setInterval(()=>{ if (Date.now() - r.seen > 12000) r.close(true); }, 3000); r.on('close', ()=>{ clearInterval(r.watch); setTimeout(()=>mq.down(), 400); }); mqs.forEach(x=>{ if (x !== mq) x.down(); }); onConn(r); } return; }
        if (won !== r || !(o.n > r.last)) return;
        r.last = o.n; r.seen = Date.now(); if (o.bye) r.close(true); else if (o.m) r.emit('data', o.m);
      }).catch(()=>{}); },
      onClose: ()=>{ clearInterval(hi); if (won && won === c.c) won.close(true); }
    });
    mqs.push(mq);
  });
}

/* ---------- connection check ---------- */
function checkRelay(url){ return new Promise(done=>{ const t = 'buzzy/check/' + newId() + newId(); let at; const mq = new Mqtt(url, { onOpen: ()=>{ mq.subscribe(t); setTimeout(()=>{ at = Date.now(); mq.publish(t, new Uint8Array([1])); }, 300); setTimeout(()=>{ done(null); mq.down(); }, 5000); }, onMessage: ()=>{ done(Date.now() - at); mq.down(); }, onClose: ()=>done(null) }); }); }
function checkDirect(){ return new Promise(done=>{ try { const pc = new RTCPeerConnection({ iceServers: [{ urls:'stun:stun.l.google.com:19302' }] }); const end = (v)=>{ done(v); pc.close(); }; pc.createDataChannel('x'); pc.onicecandidate = (e)=>{ if (e.candidate && /srflx|relay/.test(e.candidate.candidate)) end(true); }; pc.createOffer().then(o=>pc.setLocalDescription(o)); setTimeout(()=>end(false), 6000); } catch(e){ done(false); } }); }
async function connectionDialog(){
  const body = h('div', { role:'status' }, h('p', { class:'hint' }, 'Checking. This takes up to 10 seconds.'));
  dialog('Connection check', body, (close)=>btn('Close', close));
  const [direct, ...ms] = await Promise.all([checkDirect(), ...RELAYS.map(checkRelay)]), good = ms.filter(x=>x !== null).length;
  const row = (ok, text)=>h('p', { class: ok ? 'ok' : 'err' }, icon(ok ? 'check' : 'cross'), ' ' + text);
  fill(body, row(direct, direct ? 'Direct connections look available' : 'Direct connections are blocked on this network'), RELAYS.map((u, i)=>row(ms[i] !== null, `${new URL(u).hostname}: ${ms[i] === null ? 'not reachable' : ms[i] + ' ms'}`)),
    h('p', { style:'margin-top:1rem' }, good ? 'You can play online from this network.' : direct ? 'You can probably play online, but there is no backup if a direct connection fails.' : 'Online play will not work on this network. Try another Wi-Fi or a phone hotspot.'));
}
