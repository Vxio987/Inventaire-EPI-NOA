/* Service worker — garde l'appli sur le téléphone pour qu'elle s'ouvre TOUJOURS, même sans réseau
   ou sur un wifi de bord connecté mais sans internet.
   Ouverture : on essaie le réseau pendant 1,5 seconde (pour avoir la dernière version), sinon la copie du téléphone. */
const CACHE = 'inventaire-v5';
const SHELL = ['./', './index.html', './manifest.json', './icon.svg'];
const LIB_URLS = [
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js',
  'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js',
  'https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700&family=Barlow:wght@400;500;600&display=swap'
];
const LIB_HOSTS = ['www.gstatic.com', 'cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })));
    await Promise.all(LIB_URLS.map(u => fetch(u, { mode: 'cors' }).then(r => r.ok && c.put(u, r)).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    const old = keys.filter(k => k !== CACHE);
    // Récupère les polices déjà gardées dans l'ancienne version avant de la supprimer.
    const c = await caches.open(CACHE);
    for (const k of old) {
      const oc = await caches.open(k);
      for (const req of await oc.keys()) if (new URL(req.url).hostname === 'fonts.gstatic.com' && !(await c.match(req))) {
        const r = await oc.match(req); if (r) await c.put(req, r);
      }
      await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

function update(c, req, key) {
  return fetch(req).then(r => { if (r && r.ok) c.put(key || req, r.clone()); return r; }).catch(() => null);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);

  // Ouverture de l'appli (y compris par un QR code) : réseau 1,5 s maximum, sinon la copie du téléphone.
  if (req.mode === 'navigate' && u.origin === location.origin) {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      const cached = await c.match('./') || await c.match('./index.html');
      const fresh = fetch(req).then(r => { if (r && r.ok) c.put('./', r.clone()); return r; }).catch(() => null);
      if (!cached) return (await fresh) || new Response('<h1>Hors ligne</h1><p>Scanne le QR code une fois avec du réseau.</p>',
        { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      if (self.navigator && self.navigator.onLine === false) { e.waitUntil(fresh); return cached; }   // pas de réseau : copie immédiate
      const r = await Promise.race([fresh, new Promise(res => setTimeout(() => res(null), 1500))]);
      if (r && r.ok) return r;
      e.waitUntil(fresh);
      return cached;
    })());
    return;
  }

  // Fichiers de l'appli et bibliothèques : la copie d'abord, mise à jour en arrière-plan.
  if (u.origin === location.origin || LIB_HOSTS.includes(u.hostname)) {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      const cached = await c.match(req, { ignoreSearch: u.origin === location.origin });
      const fresh = update(c, req);
      if (cached) { if (u.origin === location.origin) e.waitUntil(fresh); return cached; }
      return (await fresh) || Response.error();
    })());
  }
  // Tout le reste (Firestore, connexion) passe directement : l'appli gère sa propre file d'attente.
});
