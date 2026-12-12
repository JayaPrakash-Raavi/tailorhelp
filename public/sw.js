// VyapariHelp's service worker: keeps the page itself so the app opens without the network.
// The shop's data (/api/) and photos (/photos/) always come from the server, never from here.
// Change CACHE when the shell changes, so phones drop the old copy.
const CACHE = 'vyaparihelp-shell-v54';
const SHELL = ['/', '/index.html', '/app.js', '/style.css', '/i18n.js', '/i18n-more.js', '/welcome-text.js', '/units.js', '/answers.js', '/biz-icons.js', '/supply-icons.js', '/welcome.html', '/welcome.js', '/icon.svg', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/manifest.webmanifest'];

self.addEventListener('install', (e) => {
  // One missing file must not stop the rest from being kept. A page that was sent on elsewhere ("/" goes to
  // the welcome page when nobody is signed in) is not kept under its own name: offline it would not open.
  const keep = (c, u) => fetch(u).then((res) => (res.ok && !res.redirected ? c.put(u, res) : undefined));
  e.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(SHELL.map((u) => keep(c, u)))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// The network first, so a working shop always gets the latest page; the kept copy when offline.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/photos/')) return;
  // Only the shell's own files are kept, each under its plain path (a ?lang=… link still finds "/")
  // (the front door, /welcome.html, is its own page)
  const key = e.request.mode !== 'navigate' ? url.pathname : url.pathname === '/welcome.html' ? url.pathname : '/';
  e.respondWith(fetch(e.request).then((res) => {
    // A redirect to the front door (nobody signed in) must never be kept as the app itself
    if (res.ok && !res.redirected && SHELL.includes(key)) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(key, copy));
    }
    return res;
  }).catch(async () => (await caches.match(key)) ?? Response.error()));
});
