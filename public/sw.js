// VyapariHelp's service worker: keeps the page itself so the app opens without the network.
// The shop's data (/api/) and photos (/photos/) always come from the server, never from here.
// Change CACHE when the shell changes, so phones drop the old copy.
const CACHE = 'vyaparihelp-shell-v62-a11y';
// The files the pages are made of. The pages themselves are kept as they are opened, by what they are
// (the server says: x-page app, welcome or businesses), since / is the shop app for an owner and the front door's
// home page for anyone else.
const SHELL = ['/app.js', '/style.css', '/i18n.js', '/i18n-more.js', '/welcome-text.js', '/units.js', '/answers.js', '/voice.js', '/biz-icons.js', '/supply-icons.js', '/welcome.js', '/icon.svg', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/manifest.webmanifest'];
const APP_PATHS = ['/', '/counter', '/assistant', '/orders', '/customers', '/prices', '/supplies', '/settings'];
const pageKey = (kind) => `/__page/${kind}`;
// A page is kept only when it came straight (not sent on elsewhere) and says which page it is
const keepPage = (c, res) => { const kind = res.headers.get('x-page'); if (res.ok && !res.redirected && kind) return c.put(pageKey(kind), res.clone()); return undefined; };

self.addEventListener('install', (e) => {
  // One missing file must not stop the rest from being kept
  const keep = (c, u) => fetch(u).then((res) => (res.ok && !res.redirected ? c.put(u, res) : undefined));
  e.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled([...SHELL.map((u) => keep(c, u)), fetch('/').then((res) => keepPage(c, res)), fetch('/businesses').then((res) => keepPage(c, res))]))
    .then(() => self.skipWaiting()));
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
  if (e.request.mode === 'navigate') {
    // Offline: the shop app for its own addresses (else the home page), the home page under /signin and /signup,
    // and the businesses at /businesses (and /add-business, which leads there)
    const kinds = APP_PATHS.includes(url.pathname) ? ['app', 'welcome'] : ['/signin', '/signup'].includes(url.pathname) ? ['welcome']
      : ['/businesses', '/add-business'].includes(url.pathname) ? ['businesses', 'welcome'] : [];
    e.respondWith(fetch(e.request).then((res) => { caches.open(CACHE).then((c) => keepPage(c, res)); return res; })
      .catch(async () => { for (const k of kinds) { const hit = await caches.match(pageKey(k)); if (hit) return hit; } return Response.error(); }));
    return;
  }
  const key = url.pathname; // a file is kept under its plain path
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok && !res.redirected && SHELL.includes(key)) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); }
    return res;
  }).catch(async () => (await caches.match(key)) ?? Response.error()));
});
