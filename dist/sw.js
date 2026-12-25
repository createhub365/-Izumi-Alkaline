/* Izumi service worker: after the first visit, pages, styles, scripts and images open from this device.
   Videos are left to the browser's own cache (Range requests), which _headers keeps for 30 days.
   Bump VERSION on every deploy so old files are cleared. */
const VERSION = 'izumi-v12-2026-12-25';
// The host serves pages at clean URLs (/shop.html -> 307 -> /shop), so pages are stored by clean URL.
const CORE = [
  './', 'shop', 'product', 'materials', 'water-testing', 'contact',
  'faq', 'privacy', 'refund', 'shipping', 'terms',
  'site-header.css', 'site-footer.css', 'mobile-layout.css', 'pages.css',
  'site-header.js', 'track.js', 'contact-form.js', 'shop-cart.js', 'shop-gallery.js', 'water-testing.js', 'disassembly-player.js', 'sw-register.js',
  'media/izumi-logo.png', 'media/hero-device.webp', 'media/izumi-desktop.jpg', 'media/izumi-mobile.jpg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      // cache: 'reload' skips the browser's HTTP cache, so a new VERSION never stores yesterday's JS/CSS.
      .then((cache) => Promise.all(CORE.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin')) return;   // admin is always fresh from the network
  if (/\.(mp4|webm|mov)$/i.test(url.pathname) || req.headers.has('range')) return;

  // Links say shop.html; answer the host's redirect here, without a network round trip.
  if (req.mode === 'navigate' && /\.html$/i.test(url.pathname)) {
    const clean = url.pathname.replace(/(index)?\.html$/i, '') || '/';
    if (clean !== url.pathname) {
      event.respondWith(Response.redirect(clean + url.search + url.hash, 307));
      return;
    }
  }

  // Stale-while-revalidate: answer from this device at once, refresh the copy in the background.
  event.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const key = req.mode === 'navigate' ? url.pathname : req;
      const cached = await cache.match(key, { ignoreSearch: req.mode === 'navigate' });
      const network = fetch(req)
        .then((res) => {
          if (res && res.ok && res.type === 'basic' && !res.redirected) cache.put(key, res.clone());
          return res;
        })
        .catch(() => cached);
      if (cached) {
        event.waitUntil(network);
        return cached;
      }
      return network;
    })
  );
});
