/* Redes Moviles España — App-Shell Service Worker */
const SHELL_CACHE_NAME = 'redes-moviles-espana-shell-v2';
const ASSETS_CACHE_NAME = 'redes-moviles-espana-assets-v1';
const MAX_ASSETS_CACHE_ENTRIES = 60;

const PRECACHE_RELATIVE_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './favicon.svg',
  './icons/pwa-192x192.png',
  './icons/pwa-512x512.png',
  './icons/pwa-maskable-192x192.png',
  './icons/pwa-maskable-512x512.png',
  './icons/apple-touch-icon.png',
];

function resolveScopeUrl(relativePath) {
  return new URL(relativePath, self.registration.scope).toString();
}

async function pruneAssetsCache(cache) {
  try {
    const keys = await cache.keys();
    if (keys.length <= MAX_ASSETS_CACHE_ENTRIES) {
      return;
    }
    const overflow = keys.length - MAX_ASSETS_CACHE_ENTRIES;
    await Promise.all(keys.slice(0, overflow).map((req) => cache.delete(req)));
  } catch {
    // Ignorar errores de cuota o poda en almacenamiento restringido
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE_NAME);
      const urls = PRECACHE_RELATIVE_URLS.map(resolveScopeUrl);
      await Promise.allSettled(
        urls.map(async (url) => {
          const response = await fetch(url, { cache: 'no-cache' });
          if (response && response.ok) {
            await cache.put(url, response);
          }
        })
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames
          .filter((name) => {
            const isLegacyShell =
              (name.startsWith('redes-moviles-espana-shell-') ||
                name.startsWith('radiomapa-shell-')) &&
              name !== SHELL_CACHE_NAME;
            const isLegacyAssets =
              name.startsWith('redes-moviles-espana-assets-') &&
              name !== ASSETS_CACHE_NAME;
            // Nunca eliminar los buckets gestionados por la app (`redes-moviles-espana-datasets-*`)
            return isLegacyShell || isLegacyAssets;
          })
          .map((name) => caches.delete(name))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Only handle GET requests
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never intercept cross-origin requests (OpenFreeMap tiles, Google Fonts, GitHub API/raw)
  if (url.origin !== self.location.origin) return;

  // Never cache live daily census data (/data/antenas.json, /data/novedades.json, etc.)
  if (url.pathname.includes('/data/')) return;

  // Navigation requests: Network-First with offline app-shell fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const indexUrl = resolveScopeUrl('./index.html');
        const rootUrl = resolveScopeUrl('./');
        try {
          const networkResponse = await fetch(request);
          if (networkResponse && networkResponse.ok) {
            const cache = await caches.open(SHELL_CACHE_NAME).catch(() => null);
            if (cache) {
              await cache.put(indexUrl, networkResponse.clone()).catch(() => {});
            }
          }
          return networkResponse;
        } catch {
          const cache = await caches.open(SHELL_CACHE_NAME).catch(() => null);
          return (
            (cache && (await cache.match(indexUrl).catch(() => undefined))) ||
            (cache && (await cache.match(rootUrl).catch(() => undefined))) ||
            (cache && (await cache.match(request).catch(() => undefined))) ||
            new Response(
              'Sin conexión a Internet. Vuelve a intentar cuando recuperes cobertura.',
              {
                status: 503,
                statusText: 'Service Unavailable',
                headers: { 'Content-Type': 'text/plain; charset=utf-8' },
              }
            )
          );
        }
      })()
    );
    return;
  }

  // Immutable Vite-hashed bundles under ./assets/: Cache-First (0 background fetches on hit)
  const assetsPathnamePrefix = new URL(
    './assets/',
    self.registration.scope
  ).pathname;

  if (url.pathname.startsWith(assetsPathnamePrefix)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(ASSETS_CACHE_NAME).catch(() => null);
        const cachedResponse = cache
          ? (await cache.match(request).catch(() => undefined)) ||
            (await cache.match(url.toString()).catch(() => undefined))
          : undefined;

        if (cachedResponse) {
          return cachedResponse;
        }

        try {
          const networkResponse = await fetch(request);
          if (cache && networkResponse && networkResponse.status === 200) {
            try {
              await cache.put(request, networkResponse.clone());
              await pruneAssetsCache(cache);
            } catch {
              // Degradación silenciosa ante QuotaExceededError
            }
          }
          return networkResponse;
        } catch {
          return new Response('', {
            status: 504,
            statusText: 'Gateway Timeout',
          });
        }
      })()
    );
    return;
  }

  // Unhashed same-origin static shell files (icons, manifest, favicon): Stale-While-Revalidate
  const isStaticShellAsset =
    url.pathname.includes('/icons/') ||
    url.pathname.endsWith('/manifest.webmanifest') ||
    url.pathname.endsWith('/favicon.svg');

  if (isStaticShellAsset) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE_NAME).catch(() => null);
        const cachedResponse = cache
          ? (await cache.match(request).catch(() => undefined)) ||
            (await cache.match(url.toString()).catch(() => undefined))
          : undefined;

        const networkUpdate = fetch(request)
          .then(async (networkResponse) => {
            if (cache && networkResponse && networkResponse.status === 200) {
              await cache
                .put(request, networkResponse.clone())
                .catch(() => {});
            }
            return networkResponse;
          })
          .catch(() => undefined);

        if (cachedResponse) {
          event.waitUntil(networkUpdate);
          return cachedResponse;
        }

        const freshResponse = await networkUpdate;
        if (freshResponse) {
          return freshResponse;
        }

        return new Response('', { status: 504, statusText: 'Gateway Timeout' });
      })()
    );
  }
});
