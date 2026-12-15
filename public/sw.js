const CACHE_NAME = 'ac-wedding-offline-v4';
const IS_LOCALHOST =
  self.location.hostname === 'localhost' || self.location.hostname === '127.0.0.1';
const PRECACHE_URLS = ['/currency', '/ac-logo.png', '/icon-192x192.png'];
const OFFLINE_CACHEABLE_ROUTES = new Set(['/home', '/currency', '/travel', '/faq', '/itinerary', '/recommendations']);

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

function notifyClientToNavigate(client, targetUrl) {
  return new Promise((resolve) => {
    const channel = new MessageChannel()
    const timer = setTimeout(() => resolve(false), 400)
    channel.port1.onmessage = () => {
      clearTimeout(timer)
      resolve(true)
    }
    try {
      client.postMessage({ type: 'NOTIFICATION_CLICK', url: targetUrl }, [channel.port2])
    } catch {
      clearTimeout(timer)
      resolve(false)
    }
  })
}

self.addEventListener('notificationclick', function (event) {
  event.notification.close()
  const rawUrl = (event.notification.data && event.notification.data.url) || '/admin'
  const targetUrl = new URL(rawUrl, self.location.origin).href
  const targetPath = new URL(targetUrl).pathname

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windowClients) => {
      // Reuse an open window on the target page (e.g. /admin)
      const existing = windowClients.find((client) => {
        try {
          return new URL(client.url).pathname === targetPath
        } catch {
          return false
        }
      })

      if (existing) {
        // Focus first so Android Chrome keeps user activation and foregrounds the PWA immediately
        let focused = existing
        if ('focus' in existing) {
          try {
            focused = (await existing.focus()) || existing
          } catch {
            // Continue to navigation / openWindow fallback
          }
        }

        // Fast path: ask the running app to route in-place (avoids Android client.navigate() failures and full reloads)
        if (await notifyClientToNavigate(focused, targetUrl)) {
          return focused
        }

        // Fallback: full page navigation (for older bundles or frozen/uncontrolled tabs)
        if ('navigate' in focused) {
          try {
            const navigated = await focused.navigate(targetUrl)
            if (navigated) return navigated
          } catch {
            // navigate() rejects for uncontrolled tabs or unsupported browser states; fall through to openWindow
          }
        }
      }

      if (clients.openWindow) {
        return clients.openWindow(targetUrl)
      }
    })
  )
})
