// Réseau d'abord (les mises à jour arrivent tout de suite), copie locale si pas de connexion.
// Les adresses « apercu/… » servent l'aperçu du site, préparé par l'appli dans un cache à part.
const CACHE = 'editeur-amicales-v1.0';
const CACHE_APERCU = 'editeur-amicales-apercu';
const MODELE = [
  '.nojekyll', 'robots.txt', 'index.html', 'archives.html', 'mentions-legales.html', 'style.css',
  'app.js', 'archives.js', 'commun.js', 'contact.js', 'mentions.js', 'visionneuse.js',
  'affiches/.gitkeep', 'assets/.gitkeep', 'gazettes/.gitkeep', 'importantes/.gitkeep',
].map((f) => 'modele_site/' + f);
const FILES = [
  './', 'index.html', 'style.css', 'app.js', 'web-api.js', 'github.js', 'register-sw.js', 'manifest.webmanifest',
  'vendor/jszip.min.js', 'vendor/pdf.min.js', 'vendor/pdf.worker.min.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
  ...MODELE,
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== CACHE_APERCU).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const APERCU = new URL('apercu/', self.registration.scope).href;

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.href.startsWith(APERCU)) {
    let cible = url.origin + url.pathname;
    if (cible.endsWith('/')) cible += 'index.html';
    e.respondWith(caches.open(CACHE_APERCU)
      .then((c) => c.match(cible, { ignoreSearch: true }))
      .then((r) => r || new Response('Fichier absent de l’aperçu. Relancez « Aperçu du site » depuis l’éditeur.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })));
    return;
  }
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true })),
  );
});
