const CACHE_NAME = 'budgetflow-shell-v3';
const PRECACHE_URLS = ['/manifest.json'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Не кешираме API заявки и външни Supabase / AI повиквания
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) {
    return;
  }

  // Статични Next.js ресурси и икони: Cache-First с фонов fallback
  const isStaticAsset =
    url.pathname.startsWith('/_next/static/') ||
    url.pathname === '/manifest.json' ||
    /\.(?:svg|png|jpg|jpeg|webp|ico|woff2?|css|js)$/.test(url.pathname);

  if (isStaticAsset) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      })
    );
    return;
  }

  // Навигация към страници (напр. /add, /, /inbox): Network-First с кеш за офлайн
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && !response.redirected && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() =>
          caches.match(request).then((cached) => {
            if (cached) return cached;
            return caches.match('/add').then((addCached) => addCached || caches.match('/'));
          })
        )
    );
  }
});

// Web Push известия + iOS/PWA Home Screen App Badge (цифра върху иконката)
self.addEventListener('push', (event) => {
  let payload = {
    title: 'BudgetFlow • Входящи',
    body: 'Имаш нова транзакция за преглед.',
    url: '/inbox',
    badge: 1,
    tag: 'budgetflow-inbox',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      const text = event.data.text();
      if (text) payload.body = text;
    }
  }

  const badgeCount = typeof payload.badge === 'number' ? payload.badge : 1;

  const badgePromise = (async () => {
    try {
      if (self.registration && 'setAppBadge' in self.registration) {
        if (badgeCount > 0) {
          await self.registration.setAppBadge(badgeCount);
        } else if ('clearAppBadge' in self.registration) {
          await self.registration.clearAppBadge();
        }
      } else if (self.navigator && 'setAppBadge' in self.navigator) {
        if (badgeCount > 0) {
          await self.navigator.setAppBadge(badgeCount);
        } else if ('clearAppBadge' in self.navigator) {
          await self.navigator.clearAppBadge();
        }
      }
    } catch {
      // Браузърът не поддържа Badging API
    }
  })();

  const notifyPromise = self.registration.showNotification(payload.title, {
    body: payload.body,
    tag: payload.tag || 'budgetflow-inbox',
    renotify: true,
    data: { url: payload.url || '/inbox' },
  });

  event.waitUntil(Promise.all([badgePromise, notifyPromise]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/inbox';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.includes(self.location.origin) && 'focus' in client) {
          if ('navigate' in client) {
            client.navigate(targetUrl).catch(() => {});
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
