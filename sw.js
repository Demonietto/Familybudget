// Service worker: cache-first app shell. VERSION must equal APP_VERSION in js/config.js
// (tests/installability.test.js checks it); bump both to ship an update.
const VERSION = '1.1.10';
const CACHE = `spese-${VERSION}`;

// Every file under pwa/ except sw.js (checked by tests/installability.test.js).
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './js/api.js',
  './js/auth.js',
  './js/config.js',
  './js/db.js',
  './js/main.js',
  './js/repo.js',
  './js/store.js',
  './js/sync.js',
  './js/domain/balance.js',
  './js/domain/budget.js',
  './js/domain/dates.js',
  './js/domain/merge.js',
  './js/domain/money.js',
  './js/domain/recurring.js',
  './js/domain/summary.js',
  './js/domain/validate.js',
  './js/ui/balances.js',
  './js/ui/budget.js',
  './js/ui/dom.js',
  './js/ui/expense-form.js',
  './js/ui/home.js',
  './js/ui/icons.js',
  './js/ui/list.js',
  './js/ui/onboarding.js',
  './js/ui/recurring.js',
  './js/ui/ring.js',
  './js/ui/settings.js',
  './js/ui/summary.js',
  './js/ui/toast.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('spese-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  // Apps Script, googleusercontent and Google sign-in go straight to the network.
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    event.respondWith(caches.match('./index.html').then((hit) => hit || fetch(req)));
    return;
  }
  event.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});
