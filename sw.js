/* Service worker: de site offline beschikbaar houden en gedeelde zips opvangen.
   Er gaat niets naar een server; alles blijft in deze browser. */
const VERSIE = 'fa-20261228a';
const SCHIL = ['./', './index.html', './app.js', './stijl.css', './zip.js',
  './data/stamboom.js', './data/verhalen.js', './data/wistjedat.js',
  './img/wapen.png', './img/app-192.png', './img/app-512.png', './manifest.json'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSIE).then(c => c.addAll(SCHIL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()).catch(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== VERSIE).map(n => caches.delete(n)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  // een gedeeld bestand: bewaren en doorsturen naar de pagina
  if (e.request.method === 'POST' && u.pathname.endsWith('/deel')) {
    e.respondWith((async () => {
      try {
        const f = (await e.request.formData()).get('bestand');
        if (f) { const c = await caches.open('fa-deel'); await c.put('/gedeeld', new Response(f, { headers: { 'x-naam': encodeURIComponent(f.name || 'archief.zip') } })); }
      } catch {}
      return Response.redirect('./?gedeeld=1#beheer', 303);
    })());
    return;
  }
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // eerst het netwerk, anders wat in de cache staat: zo blijft de site actueel en werkt hij offline
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const kopie = r.clone(); caches.open(VERSIE).then(c => c.put(e.request, kopie)).catch(() => {}); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('./index.html'))));
});
