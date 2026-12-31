// The app moved to the main address. This removes the old address's offline copy.
self.addEventListener('install', ()=>self.skipWaiting());
self.addEventListener('activate', e=>{ e.waitUntil(self.registration.unregister().then(()=>self.clients.matchAll({ type:'window' })).then(cs=>Promise.all(cs.map(c=>c.navigate(c.url).catch(()=>{}))))); });
