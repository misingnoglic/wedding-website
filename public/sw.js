const CACHE_NAME = 'ac-wedding-offline-v2';
const IS_LOCALHOST =
  self.location.hostname === 'localhost' || self.location.hostname === '127.0.0.1';
const PRECACHE_URLS = ['/currency', '/ac-logo.png', '/icon-192x192.png'];
const OFFLINE_CACHEABLE_ROUTES = new Set(['/', '/currency', '/travel', '/faq', '/itinerary', '/recommendations']);

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          PRECACHE_URLS.map((url) =>
            cache.add(new Request(url, { cache: 'reload' })).catch(() => {})
          )
        )
      )
      .catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('ac-wedding-offline-') && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim().catch(() => {}))
  );
});

function isStaticAsset(pathname) {
  return (
    pathname.startsWith('/_next/static/') ||
    pathname.startsWith('/fonts/') ||
    pathname === '/ac-logo.png' ||
    pathname === '/icon-192x192.png' ||
    pathname === '/icon-512x512.png' ||
    pathname === '/badge.png'
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 1. Exchange rates API: network-first, cache fallback for offline
  if (url.pathname === '/api/rates') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/api/rates', copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match('/api/rates').then((hit) => hit || Response.error()))
    );
    return;
  }

  // Never cache other API routes or authenticated/dynamic routes
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/admin') ||
    url.pathname.startsWith('/rsvp') ||
    url.pathname.startsWith('/account') ||
    url.pathname.startsWith('/login') ||
    url.pathname.startsWith('/alerts')
  ) {
    return;
  }

  // 2. Immutable static assets (Next.js bundles, fonts, icons): cache-first
  // Skip caching /_next/static on localhost because `next dev` reuses chunk filenames across edits.
  if (isStaticAsset(url.pathname) && !(IS_LOCALHOST && url.pathname.startsWith('/_next/static/'))) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        });
      })
    );
    return;
  }

  // 3. Offline-capable page navigations (HTML) & RSC soft navigations: network-first, cache fallback
  if (OFFLINE_CACHEABLE_ROUTES.has(url.pathname)) {
    const isRsc = request.headers.get('rsc') === '1';
    if (request.mode === 'navigate' || isRsc) {
      const cacheKey = isRsc ? `${url.origin}${url.pathname}?__sw_rsc=1` : `${url.origin}${url.pathname}`;
      event.respondWith(
        fetch(request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, copy)).catch(() => {});
            }
            return response;
          })
          .catch(() => caches.match(cacheKey).then((hit) => hit || Response.error()))
      );
    }
  }
});

self.addEventListener('push', function (event) {
  if (event.data) {
    const data = event.data.json()
    const options = {
      body: data.body,
      icon: '/icon-192x192.png',
      badge: '/badge.png',
      vibrate: [100, 50, 100],
      data: {
        dateOfArrival: Date.now(),
        primaryKey: '2',
        url: data.url || '/admin',
      },
    }
    event.waitUntil(self.registration.showNotification(data.title, options))
  }
})

self.addEventListener('notificationclick', function (event) {
  event.notification.close()
  const url = event.notification.data.url
  const path = new URL(url, self.location.origin).pathname
  event.waitUntil(
    clients.matchAll({ type: 'window' }).then((windowClients) => {
      // Reuse an open tab on the same page, navigating it to the exact target (e.g. a conversation)
      const existing = windowClients.find((client) => new URL(client.url).pathname === path)
      if (existing) {
        return existing
          .navigate(url)
          .then((client) => (client || existing).focus())
          .catch(() => existing.focus()) // navigate() fails for tabs this worker doesn't control
      }
      if (clients.openWindow) {
        return clients.openWindow(url)
      }
    })
  )
})
