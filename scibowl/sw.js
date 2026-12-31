/* Offline copy. The network is tried first, so an updated site shows up right
   away; the saved copy is used when there's no connection. */
const CACHE = 'scibowl-v10';
const FILES = ['./','index.html','buzz.html','css/app.css','css/fonts.css',
  ...['richtext','parser','ui','storage','speech','data','home','review','setup','match','buzzers','answers','referee','relay','room','report','reader','progress','settings','main','buzz-client'].map(f=>`js/${f}.js`),
  'vendor/pdf.bundle.js','vendor/peerjs.min.js','vendor/qrcode.js',
  ...[400,500,600,700].map(w=>`fonts/public-sans-latin-${w}-normal.woff2`), ...[400,600].map(w=>`fonts/ibm-plex-mono-latin-${w}-normal.woff2`)];
self.addEventListener('install', e=>{ e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES.map(f=>new Request(f, { cache:'no-cache' })))).then(()=>self.skipWaiting())); });
self.addEventListener('activate', e=>{ e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('scibowl-') && k !== CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())); });
self.addEventListener('fetch', e=>{
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // no-cache: always ask the server, so an update never mixes old and new files
  e.respondWith(fetch(e.request.mode === 'navigate' ? e.request : new Request(e.request, { cache:'no-cache' })).then(r=>{ if (r.ok){ const copy = r.clone(); caches.open(CACHE).then(c=>c.put(e.request, copy)); } return r; }).catch(()=>caches.match(e.request, { ignoreSearch: true }).then(r=>r || Response.error())));
});
