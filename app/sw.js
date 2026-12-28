/* Offline copy of the app's own files. Network first: with internet you always get the newest version; the copy is used only without it.
   Nothing else is stored: no glucose file, no search result. */
const CACHE = 'glucosentinel', FILES = ['./', 'core.js', 'warn.js', 'evidence.js', 'evidence-library.js', 'mining.js', 'mining-library.js', 'landscape.js', 'trials.js', 'audit.js', 'bench.js', 'manifest.json', 'icon-192.png', 'icon-512.png'];
const own = new Set(FILES.map(f => new URL(f, location).href));
addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(clients.claim()));
addEventListener('fetch', e => {
  const u = new URL(e.request.url); u.hash = u.search = ''; if (u.href.endsWith('/index.html')) u.href = u.href.slice(0, -10);
  if (e.request.method !== 'GET' || !own.has(u.href)) return;
  e.respondWith(fetch(u.href, { cache: 'no-cache' }).then(r => { if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(u.href, copy))); } return r; }, () => caches.match(u.href).then(r => r || Response.error())));
});
