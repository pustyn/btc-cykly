// ===========================================
//  BTC Cykly - Service Worker (offline režim)
// ===========================================
// Po každé změně souborů aplikace zvedni verzi v CACHE_NAME, jinak se uživatelům nová verze nenačte.
const CACHE_NAME = 'btc-cykly-v2.2.0';
const ASSETS = [
  './', './index.html', './app.css', './app.js', './forecast.js', './data.js', './manifest.json',
  './icons/icon-32.png', './icons/icon-48.png', './icons/icon-64.png', './icons/icon-128.png',
  './icons/icon-192.png', './icons/icon-256.png', './icons/icon-512.png'
];
// Datová API: vždy nejdřív síť, při výpadku poslední uložená odpověď
const API_HOSTS = ['api.coingecko.com', 'community-api.coinmetrics.io', 'mempool.space', 'api.kraken.com', 'api.alternative.me', 'data-api.binance.vision'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (API_HOSTS.includes(url.hostname)) {
    e.respondWith(fetch(e.request).then(r => {
      if (r.ok) { const c = r.clone(); caches.open(CACHE_NAME).then(cache => cache.put(e.request, c)); }
      return r;
    }).catch(() => caches.match(e.request)));
    return;
  }
  if (url.origin !== location.origin) return;
  // Soubory aplikace: z cache, na pozadí se obnoví
  e.respondWith(caches.match(e.request).then(cached => {
    const net = fetch(e.request).then(r => {
      if (r.ok) { const c = r.clone(); caches.open(CACHE_NAME).then(cache => cache.put(e.request, c)); }
      return r;
    }).catch(() => cached || (e.request.mode === 'navigate' ? caches.match('./index.html') : undefined));
    return cached || net;
  }));
});
