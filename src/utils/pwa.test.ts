import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import appHeaderRawSource from '../components/ui/AppHeader.tsx?raw';
import { RootLayout } from '../components/ui/RootLayout';
import usePwaInstallRawSource from '../hooks/usePwaInstall.ts?raw';
import {
  detectInstallPlatformHint,
  detectStandaloneMode,
} from '../hooks/usePwaInstall';
import { WorkspaceProvider } from '../hooks/WorkspaceProvider';
import mainRawSource from '../main.tsx?raw';
import type { AntenasDataset } from '../types/antena';
import {
  registerServiceWorker,
  shouldRegisterServiceWorker,
} from './registerSW';

function createMinimalDataset(): AntenasDataset {
  return {
    updatedAt: '2026-11-16T04:00:00Z',
    sourceUrl: 'https://geoportal.minetur.gob.es/VCTEL/vcne.do',
    total: 1,
    crawlStats: {
      requestsCount: 1,
      durationSeconds: 1,
      gridBoxesVisited: 1,
      subdividedBoxes: 0,
      zoomParam: 7,
      delaySeconds: 0.5,
    },
    operators: {
      movistar: {
        key: 'movistar',
        name: 'Movistar (Telefónica)',
        count: 1,
        legalEntities: ['TELEFONICA MOVILES ESPAÑA, S.A.U.'],
      },
      orange: {
        key: 'orange',
        name: 'Orange (MasOrange)',
        count: 0,
        legalEntities: [],
      },
      vodafone: {
        key: 'vodafone',
        name: 'Vodafone España',
        count: 0,
        legalEntities: [],
      },
      digi: {
        key: 'digi',
        name: 'DIGI Spain',
        count: 0,
        legalEntities: [],
      },
      otros: {
        key: 'otros',
        name: 'Otros Operadores',
        count: 0,
        legalEntities: [],
      },
    },
    provinces: [
      {
        provincia: 'MADRID',
        count: 1,
        byOperator: { movistar: 1 },
      },
    ],
    antenas: [
      {
        id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001',
        gid: '2800001',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        lat: 40.4168,
        lon: -3.7038,
        dir: 'GRAN VIA 28',
        mun: 'MADRID',
        prov: 'MADRID',
      },
    ],
  };
}

async function renderAppHeaderMarkup(): Promise<string> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(['antenas-dataset'], createMinimalDataset());
  queryClient.setQueryData(['novedades-dataset'], {
    updatedAt: '2026-11-16T04:00:00Z',
    previousUpdatedAt: '2026-11-15T04:00:00Z',
    total: 0,
    nuevasAntenasCount: 0,
    nuevasFrecuenciasCount: 0,
    items: [],
  });
  queryClient.setQueryData(['scan-status'], null);

  const root = createRootRoute({ component: RootLayout });
  const novedadesStubRoute = createRoute({
    getParentRoute: () => root,
    path: '/novedades',
    component: () => createElement('main', null, 'Novedades'),
  });
  const router = createRouter({
    routeTree: root.addChildren([novedadesStubRoute]),
    history: createMemoryHistory({ initialEntries: ['/novedades'] }),
  });
  await router.load();

  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(
        WorkspaceProvider,
        null,
        createElement(RouterProvider, { router }),
      ),
    ),
  );
}

describe('Service Worker Registration (registerSW.ts & main.tsx)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('shouldRegisterServiceWorker solo devuelve true con soporte SW, protocolo HTTP/HTTPS y fuera de test', () => {
    expect(
      shouldRegisterServiceWorker({
        hasSW: true,
        protocol: 'https:',
        isTest: false,
      }),
    ).toBe(true);
    expect(
      shouldRegisterServiceWorker({
        hasSW: true,
        protocol: 'http:',
        isTest: false,
      }),
    ).toBe(true);

    expect(
      shouldRegisterServiceWorker({
        hasSW: false,
        protocol: 'https:',
        isTest: false,
      }),
    ).toBe(false);
    expect(
      shouldRegisterServiceWorker({
        hasSW: true,
        protocol: 'https:',
        isTest: true,
      }),
    ).toBe(false);
    expect(
      shouldRegisterServiceWorker({
        hasSW: true,
        protocol: 'file:',
        isTest: false,
      }),
    ).toBe(false);
    expect(
      shouldRegisterServiceWorker({
        hasSW: true,
        protocol: 'chrome-extension:',
        isTest: false,
      }),
    ).toBe(false);
  });

  it('registerServiceWorker registra ./sw.js con scope ./ y actualiza en segundo plano en visibilitychange', async () => {
    const updateMock = vi.fn().mockResolvedValue(undefined);
    const registerMock = vi.fn().mockResolvedValue({ update: updateMock });
    let visibilityHandler: (() => void) | null = null;
    let currentVisibilityState: DocumentVisibilityState = 'hidden';

    vi.stubGlobal('window', {
      location: { protocol: 'https:' },
      addEventListener: vi.fn(),
    });
    vi.stubGlobal('navigator', {
      serviceWorker: {
        register: registerMock,
      },
    });
    vi.stubGlobal('document', {
      readyState: 'complete',
      get visibilityState() {
        return currentVisibilityState;
      },
      addEventListener: vi.fn((event: string, cb: () => void) => {
        if (event === 'visibilitychange') {
          visibilityHandler = cb;
        }
      }),
    });

    registerServiceWorker({
      hasSW: true,
      protocol: 'https:',
      isTest: false,
    });

    expect(registerMock).toHaveBeenCalledWith('./sw.js', { scope: './' });

    await Promise.resolve();
    expect(visibilityHandler).toBeTypeOf('function');

    // Oculto -> no dispara update
    visibilityHandler!();
    expect(updateMock).not.toHaveBeenCalled();

    // Visible en Android standalone -> dispara registration.update()
    currentVisibilityState = 'visible';
    visibilityHandler!();
    expect(updateMock).toHaveBeenCalledTimes(1);
  });

  it('registerServiceWorker espera al evento load de window cuando document.readyState aún está cargando', () => {
    const registerMock = vi.fn().mockResolvedValue({
      update: vi.fn().mockResolvedValue(undefined),
    });
    let loadHandler: (() => void) | null = null;

    vi.stubGlobal('window', {
      location: { protocol: 'https:' },
      addEventListener: vi.fn((event: string, cb: () => void) => {
        if (event === 'load') {
          loadHandler = cb;
        }
      }),
    });
    vi.stubGlobal('navigator', {
      serviceWorker: {
        register: registerMock,
      },
    });
    vi.stubGlobal('document', {
      readyState: 'loading',
      visibilityState: 'visible',
      addEventListener: vi.fn(),
    });

    registerServiceWorker({
      hasSW: true,
      protocol: 'https:',
      isTest: false,
    });

    expect(registerMock).not.toHaveBeenCalled();
    expect(loadHandler).toBeTypeOf('function');

    loadHandler!();
    expect(registerMock).toHaveBeenCalledWith('./sw.js', { scope: './' });
  });

  it('main.tsx invoca registerServiceWorker() en el arranque de la aplicación', () => {
    expect(mainRawSource).toContain(
      "import { registerServiceWorker } from './utils/registerSW';",
    );
    expect(mainRawSource).toContain('registerServiceWorker();');
  });
});

describe('Detección Standalone Android/iOS y plataforma de instalación (usePwaInstall.ts)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('detectStandaloneMode detecta standalone, fullscreen, minimal-ui y navigator.standalone', () => {
    expect(detectStandaloneMode(null, null)).toBe(false);

    const makeWin = (activeQuery: string): Pick<Window, 'matchMedia'> => ({
      matchMedia: ((query: string) => ({
        matches: query === activeQuery,
      })) as Window['matchMedia'],
    });

    expect(detectStandaloneMode(makeWin('(display-mode: browser)'), {})).toBe(
      false,
    );
    expect(
      detectStandaloneMode(makeWin('(display-mode: standalone)'), {}),
    ).toBe(true);
    expect(
      detectStandaloneMode(makeWin('(display-mode: fullscreen)'), {}),
    ).toBe(true);
    expect(
      detectStandaloneMode(makeWin('(display-mode: minimal-ui)'), {}),
    ).toBe(true);
    expect(
      detectStandaloneMode(makeWin('(display-mode: browser)'), {
        standalone: true,
      }),
    ).toBe(true);
  });

  it('detectInstallPlatformHint distingue Android, iOS y escritorio', () => {
    expect(
      detectInstallPlatformHint(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      ),
    ).toBe('android');
    expect(
      detectInstallPlatformHint(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
      ),
    ).toBe('ios');
    expect(
      detectInstallPlatformHint(
        'Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15',
      ),
    ).toBe('ios');
    expect(
      detectInstallPlatformHint(
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
      ),
    ).toBe('desktop');
    expect(detectInstallPlatformHint('')).toBe('desktop');
  });

  it('usePwaInstall no bloquea beforeinstallprompt con preventDefault() para preservar el banner nativo de Android Chrome', () => {
    expect(usePwaInstallRawSource).toContain("'beforeinstallprompt'");
    expect(usePwaInstallRawSource).not.toContain('preventDefault()');
  });
});

describe('Sección "Aplicación móvil" en AppHeader (#sections-drawer) y CSS Standalone/Safe-Area', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('muestra la sección "Aplicación móvil" entre "Apariencia" y "Estado del censo oficial" cuando no está en modo standalone', async () => {
    vi.stubGlobal('window', {
      localStorage: { getItem: () => null, setItem: () => {} },
      matchMedia: () => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    const html = await renderAppHeaderMarkup();

    expect(html).toContain('Aplicación móvil');
    expect(html).toContain('id="pwa-install-btn"');
    expect(html).toContain('sections-pwa-install-btn');
    expect(html).toContain('Instalar aplicación');
    expect(html).toContain('Abrir como app sin barra de navegación');

    const aparienciaIdx = html.indexOf('Apariencia');
    const appMovilIdx = html.indexOf('Aplicación móvil');
    const censoIdx = html.indexOf('Estado del censo oficial');
    expect(aparienciaIdx).toBeGreaterThan(-1);
    expect(appMovilIdx).toBeGreaterThan(aparienciaIdx);
    expect(censoIdx).toBeGreaterThan(appMovilIdx);
  });

  it('oculta la sección "Aplicación móvil" cuando la app ya corre instalada en modo standalone', async () => {
    vi.stubGlobal('window', {
      localStorage: { getItem: () => null, setItem: () => {} },
      matchMedia: (query: string) => ({
        matches: query === '(display-mode: standalone)',
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    const html = await renderAppHeaderMarkup();

    expect(html).not.toContain('id="pwa-install-btn"');
    expect(html).not.toContain('Aplicación móvil');
    expect(html).toContain('Apariencia');
    expect(html).toContain('Estado del censo oficial');
  });

  it('AppHeader incluye los textos de instalación nativa Android y ayuda manual para Android e iOS', () => {
    expect(appHeaderRawSource).toContain(
      'Acceso directo en Android a pantalla completa',
    );
    expect(appHeaderRawSource).toContain('id="pwa-install-help"');
    expect(appHeaderRawSource).toContain('sections-pwa-help-note');
    expect(appHeaderRawSource).toContain(
      'En Safari pulsa el icono Compartir y selecciona «Añadir a pantalla de inicio» para abrir Redes Moviles España a pantalla completa sin barra de navegación.',
    );
    expect(appHeaderRawSource).toContain(
      'En Android (Chrome, Brave o Edge), toca el menú ⋮ del navegador y pulsa «Instalar aplicación» o «Añadir a pantalla de inicio» para instalarla sin barra de navegación.',
    );
  });

  it('index.css aplica safe-area-inset-* en controles flotantes/cajones y reglas display-mode: standalone', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const indexCssRawSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );

    expect(indexCssRawSource).toContain('env(safe-area-inset-top, 0px)');
    expect(indexCssRawSource).toContain('env(safe-area-inset-bottom, 0px)');
    expect(indexCssRawSource).toContain('env(safe-area-inset-left, 0px)');
    expect(indexCssRawSource).toContain('env(safe-area-inset-right, 0px)');

    expect(indexCssRawSource).toContain('.page-floating-sections-btn');
    expect(indexCssRawSource).toContain('.desktop-floating-controls');
    expect(indexCssRawSource).toContain('.map-overlay-top-stack');
    expect(indexCssRawSource).toContain('.mobile-controls-bar');
    expect(indexCssRawSource).not.toContain('.sections-drawer .sidebar-header');
    expect(indexCssRawSource).toContain('.sections-drawer .sidebar-scroll');
    expect(indexCssRawSource).toMatch(
      /\.sections-drawer\s+\.sidebar-scroll\s*\{[^}]*padding-top:\s*calc\(10px\s*\+\s*env\(safe-area-inset-top,\s*0px\)\);[^}]*padding-bottom:\s*calc\(14px\s*\+\s*env\(safe-area-inset-bottom,\s*0px\)\);/s,
    );
    expect(indexCssRawSource).toMatch(
      /\.antenna-card\s+\.antenna-card-topbar\s*\{\s*display:\s*none;\s*\}/s,
    );
    expect(indexCssRawSource).toMatch(
      /html\[data-view-mode='mobile'\]\s+\.antenna-card\s+\.antenna-card-topbar\s*\{\s*display:\s*none;\s*\}/s,
    );
    expect(indexCssRawSource).toMatch(
      /\.antenna-card\s+\.antenna-card-operator-jump\s*\{[^}]*padding-top:\s*calc\(8px\s*\+\s*env\(safe-area-inset-top,\s*0px\)\);/s,
    );
    expect(indexCssRawSource).toMatch(
      /\.antenna-card\s+\.antenna-card-scroll\s*\{[^}]*padding-top:\s*calc\(14px\s*\+\s*env\(safe-area-inset-top,\s*0px\)\);[^}]*padding-bottom:\s*calc\(20px\s*\+\s*env\(safe-area-inset-bottom,\s*0px\)\);/s,
    );
    expect(indexCssRawSource).not.toContain('.antenna-card-freq-chevron');
    expect(indexCssRawSource).not.toContain('.station-drawer');
    expect(indexCssRawSource).toContain('.sections-pwa-install-btn');
    expect(indexCssRawSource).toContain('.sections-pwa-help-note');

    expect(indexCssRawSource).toContain(
      '@media (display-mode: standalone), (display-mode: fullscreen)',
    );
    expect(indexCssRawSource).toContain('overscroll-behavior-y: none;');
    expect(indexCssRawSource).toContain(
      '-webkit-tap-highlight-color: transparent;',
    );
  });
});

describe('Manifiesto WebAPK, Iconos PNG y Service Worker (public/ e index.html)', () => {
  it('index.html enlaza manifest.webmanifest, apple-touch-icon, viewport-fit=cover y metadatos standalone', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const indexHtml = readFileSync(
      new URL('../../index.html', import.meta.url),
      'utf-8',
    );

    expect(indexHtml).toContain(
      '<link rel="manifest" href="./manifest.webmanifest" />',
    );
    expect(indexHtml).toContain(
      '<link rel="apple-touch-icon" sizes="180x180" href="./icons/apple-touch-icon.png" />',
    );
    expect(indexHtml).toContain('viewport-fit=cover');
    expect(indexHtml).toContain(
      '<meta name="application-name" content="Redes Moviles España" />',
    );
    expect(indexHtml).toContain(
      '<meta name="apple-mobile-web-app-title" content="Redes Moviles España" />',
    );
    expect(indexHtml).toContain(
      '<title>Redes Moviles España · Mapa y Censo de Antenas de Redes Móviles</title>',
    );
    expect(indexHtml).toContain(
      '<meta name="mobile-web-app-capable" content="yes" />',
    );
    expect(indexHtml).toContain(
      '<meta name="apple-mobile-web-app-capable" content="yes" />',
    );
    expect(indexHtml).toContain('<meta name="theme-color" content="#0b1120" />');
  });

  it('manifest.webmanifest declara display: standalone, iconos any y maskable separados (192 y 512 px) y accesos directos', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding?: string) => string | Uint8Array;
    };
    const manifestRaw = readFileSync(
      new URL('../../public/manifest.webmanifest', import.meta.url),
      'utf-8',
    ) as string;
    const manifest = JSON.parse(manifestRaw) as {
      display: string;
      start_url: string;
      scope: string;
      name: string;
      short_name: string;
      icons: Array<{
        src: string;
        sizes: string;
        type: string;
        purpose: string;
      }>;
      shortcuts: Array<{ name: string; url: string }>;
    };

    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');
    expect(manifest.name).toBe('Redes Moviles España · Antenas Móviles');
    expect(manifest.short_name).toBe('Redes Moviles España');

    const purposesAndSizes = manifest.icons.map(
      (icon) => `${icon.purpose}:${icon.sizes}:${icon.type}`,
    );
    expect(purposesAndSizes).toContain('any:192x192:image/png');
    expect(purposesAndSizes).toContain('any:512x512:image/png');
    expect(purposesAndSizes).toContain('maskable:192x192:image/png');
    expect(purposesAndSizes).toContain('maskable:512x512:image/png');
    // Prohibido combinar "any maskable" en el mismo objeto según guía WebAPK / Lighthouse
    for (const icon of manifest.icons) {
      expect(icon.purpose).not.toContain(' ');
    }

    expect(manifest.shortcuts.length).toBeGreaterThanOrEqual(3);
    expect(
      manifest.shortcuts.some((shortcut) =>
        shortcut.url.includes('/estadisticas'),
      ),
    ).toBe(false);

    // Verificar cabecera binaria PNG (firma + IHDR width/height) de cada icono generado
    const expectedPngDimensions: Array<[string, number, number]> = [
      ['../../public/icons/pwa-192x192.png', 192, 192],
      ['../../public/icons/pwa-512x512.png', 512, 512],
      ['../../public/icons/pwa-maskable-192x192.png', 192, 192],
      ['../../public/icons/pwa-maskable-512x512.png', 512, 512],
      ['../../public/icons/apple-touch-icon.png', 180, 180],
    ];

    for (const [relPath, expectedWidth, expectedHeight] of expectedPngDimensions) {
      const bytes = readFileSync(new URL(relPath, import.meta.url)) as Uint8Array;
      expect(bytes[0]).toBe(0x89);
      expect(bytes[1]).toBe(0x50);
      expect(bytes[2]).toBe(0x4e);
      expect(bytes[3]).toBe(0x47);
      const view = new DataView(
        bytes.buffer,
        bytes.byteOffset,
        bytes.byteLength,
      );
      expect(view.getUint32(16, false)).toBe(expectedWidth);
      expect(view.getUint32(20, false)).toBe(expectedHeight);
    }
  });

  it('public/sw.js implementa install, activate y fetch con respaldo offline para navegación sin cachear /data/', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const swSource = readFileSync(
      new URL('../../public/sw.js', import.meta.url),
      'utf-8',
    );

    expect(swSource).toContain("self.addEventListener('install'");
    expect(swSource).toContain("self.addEventListener('activate'");
    expect(swSource).toContain("self.addEventListener('fetch'");
    expect(swSource).toContain('self.skipWaiting()');
    expect(swSource).toContain('self.clients.claim()');
    expect(swSource).toContain("request.mode === 'navigate'");
    expect(swSource).toContain("url.pathname.includes('/data/')");
    expect(swSource).toContain('url.origin !== self.location.origin');
  });

  it('public/sw.js aplica Cache-First en ./assets/ (raíz y subruta /WEB-DE-ANTENAS/), poda FIFO > 60 entradas, SWR en iconos/manifest/favicon, omite /data/ y preserva redes-moviles-espana-datasets-v1', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const swSource = readFileSync(
      new URL('../../public/sw.js', import.meta.url),
      'utf-8',
    );

    function createSwHarness(scopeUrl: string) {
      const origin = new URL(scopeUrl).origin;
      const buckets = new Map<string, Array<{ url: string; body: string; status: number }>>();
      const listeners = new Map<string, Array<(event: unknown) => void>>();
      const skipWaiting = vi.fn().mockResolvedValue(undefined);
      const claim = vi.fn().mockResolvedValue(undefined);
      const fetchMock = vi.fn();

      const makeCache = (name: string) => {
        if (!buckets.has(name)) {
          buckets.set(name, []);
        }
        const entries = () => buckets.get(name)!;
        return {
          async match(reqOrUrl: string | { url: string }) {
            const key = typeof reqOrUrl === 'string' ? reqOrUrl : reqOrUrl.url;
            const found = entries().find((e) => e.url === key);
            if (!found) return undefined;
            return new Response(found.body, { status: found.status });
          },
          async put(reqOrUrl: string | { url: string }, resp: Response) {
            const key = typeof reqOrUrl === 'string' ? reqOrUrl : reqOrUrl.url;
            const body = await resp.text();
            const list = entries();
            const idx = list.findIndex((e) => e.url === key);
            const item = { url: key, body, status: resp.status };
            if (idx >= 0) {
              list[idx] = item;
            } else {
              list.push(item);
            }
          },
          async delete(reqOrUrl: string | { url: string }) {
            const key = typeof reqOrUrl === 'string' ? reqOrUrl : reqOrUrl.url;
            const list = entries();
            const idx = list.findIndex((e) => e.url === key);
            if (idx >= 0) {
              list.splice(idx, 1);
              return true;
            }
            return false;
          },
          async keys() {
            return entries().map((e) => ({ url: e.url }));
          },
        };
      };

      const cachesMock = {
        async open(name: string) {
          return makeCache(name);
        },
        async keys() {
          return Array.from(buckets.keys());
        },
        async delete(name: string) {
          return buckets.delete(name);
        },
      };

      const selfMock = {
        registration: { scope: scopeUrl },
        location: { origin },
        skipWaiting,
        clients: { claim },
        addEventListener(type: string, fn: (event: unknown) => void) {
          const list = listeners.get(type) ?? [];
          list.push(fn);
          listeners.set(type, list);
        },
      };

      const runner = new Function('self', 'caches', 'fetch', 'Response', 'URL', swSource);
      runner(selfMock, cachesMock, fetchMock, Response, URL);

      async function dispatchActivate() {
        const waits: Array<Promise<unknown>> = [];
        for (const fn of listeners.get('activate') ?? []) {
          fn({
            waitUntil(p: Promise<unknown>) {
              waits.push(p);
            },
          });
        }
        await Promise.all(waits);
      }

      async function dispatchFetch(
        url: string,
        opts?: { method?: string; mode?: string },
      ): Promise<{
        intercepted: boolean;
        response: Response | null;
        waitUntilCount: number;
        flushWaitUntil: () => Promise<unknown[]>;
      }> {
        const holder: { promise: Promise<Response> | null } = { promise: null };
        const waits: Array<Promise<unknown>> = [];
        const event = {
          request: {
            url,
            method: opts?.method ?? 'GET',
            mode: opts?.mode ?? 'cors',
          },
          respondWith(p: Promise<Response>) {
            holder.promise = p;
          },
          waitUntil(p: Promise<unknown>) {
            waits.push(p);
          },
        };
        for (const fn of listeners.get('fetch') ?? []) {
          fn(event);
        }
        const response = holder.promise ? await holder.promise : null;
        return {
          intercepted: holder.promise !== null,
          response,
          waitUntilCount: waits.length,
          flushWaitUntil: () => Promise.all(waits),
        };
      }

      return { buckets, fetchMock, claim, dispatchActivate, dispatchFetch };
    }

    // 1. activate: limpia caches legacy de shell/assets pero NUNCA toca redes-moviles-espana-datasets-v1
    const rootSw = createSwHarness('https://example.com/');
    rootSw.buckets.set('redes-moviles-espana-shell-v1', []);
    rootSw.buckets.set('radiomapa-shell-v0', []);
    rootSw.buckets.set('redes-moviles-espana-assets-v0', []);
    rootSw.buckets.set('redes-moviles-espana-shell-v2', []);
    rootSw.buckets.set('redes-moviles-espana-assets-v1', []);
    rootSw.buckets.set('redes-moviles-espana-datasets-v1', [
      { url: 'https://example.com/data/antenas.json?v=1', body: '{}', status: 200 },
    ]);

    await rootSw.dispatchActivate();
    expect(rootSw.claim).toHaveBeenCalledTimes(1);
    expect(rootSw.buckets.has('redes-moviles-espana-shell-v1')).toBe(false);
    expect(rootSw.buckets.has('radiomapa-shell-v0')).toBe(false);
    expect(rootSw.buckets.has('redes-moviles-espana-assets-v0')).toBe(false);
    expect(rootSw.buckets.has('redes-moviles-espana-shell-v2')).toBe(true);
    expect(rootSw.buckets.has('redes-moviles-espana-assets-v1')).toBe(true);
    expect(rootSw.buckets.has('redes-moviles-espana-datasets-v1')).toBe(true);

    // 2. Cache-First en /assets/* (raíz): miss guarda en assets-v1, hit devuelve caché con 0 fetch y 0 waitUntil
    rootSw.fetchMock.mockResolvedValueOnce(
      new Response('console.log("chunk-v1")', { status: 200 }),
    );
    const assetMiss = await rootSw.dispatchFetch(
      'https://example.com/assets/index-abc123.js',
    );
    expect(assetMiss.intercepted).toBe(true);
    expect(await assetMiss.response?.text()).toBe('console.log("chunk-v1")');
    expect(rootSw.fetchMock).toHaveBeenCalledTimes(1);

    const assetHit = await rootSw.dispatchFetch(
      'https://example.com/assets/index-abc123.js',
    );
    expect(assetHit.intercepted).toBe(true);
    expect(await assetHit.response?.text()).toBe('console.log("chunk-v1")');
    expect(rootSw.fetchMock).toHaveBeenCalledTimes(1);
    expect(assetHit.waitUntilCount).toBe(0);

    // 3. Poda FIFO > 60 entradas en redes-moviles-espana-assets-v1
    const existingAssets = rootSw.buckets.get('redes-moviles-espana-assets-v1')!;
    existingAssets.length = 0;
    for (let i = 0; i < 61; i++) {
      existingAssets.push({
        url: `https://example.com/assets/chunk-${i}.js`,
        body: `v${i}`,
        status: 200,
      });
    }
    rootSw.fetchMock.mockResolvedValueOnce(
      new Response('v61', { status: 200 }),
    );
    await rootSw.dispatchFetch('https://example.com/assets/chunk-61.js');
    expect(existingAssets).toHaveLength(60);
    expect(existingAssets[0].url).toBe('https://example.com/assets/chunk-2.js');
    expect(existingAssets[59].url).toBe('https://example.com/assets/chunk-61.js');

    // 4. Stale-While-Revalidate preservado para /icons/*, manifest.webmanifest y favicon.svg
    rootSw.buckets.set('redes-moviles-espana-shell-v2', [
      {
        url: 'https://example.com/favicon.svg',
        body: '<svg>old</svg>',
        status: 200,
      },
    ]);
    rootSw.fetchMock.mockResolvedValueOnce(
      new Response('<svg>new</svg>', { status: 200 }),
    );
    const faviconSwr = await rootSw.dispatchFetch('https://example.com/favicon.svg');
    expect(faviconSwr.intercepted).toBe(true);
    expect(await faviconSwr.response?.text()).toBe('<svg>old</svg>');
    expect(faviconSwr.waitUntilCount).toBe(1);
    await faviconSwr.flushWaitUntil();
    const updatedFavicon = rootSw.buckets
      .get('redes-moviles-espana-shell-v2')
      ?.find((e) => e.url === 'https://example.com/favicon.svg');
    expect(updatedFavicon?.body).toBe('<svg>new</svg>');

    // 5. Bypass total de /data/ y peticiones cross-origin
    const dataReq = await rootSw.dispatchFetch('https://example.com/data/antenas.json');
    expect(dataReq.intercepted).toBe(false);
    const crossOriginReq = await rootSw.dispatchFetch(
      'https://api.github.com/repos/lodix12/WEB-DE-ANTENAS/git/ref/heads/scan-status',
    );
    expect(crossOriginReq.intercepted).toBe(false);

    // 6. Subruta GitHub Pages (/WEB-DE-ANTENAS/): Cache-First resuelto al scope ./assets/
    const subpathSw = createSwHarness(
      'https://lodix12.github.io/WEB-DE-ANTENAS/',
    );
    subpathSw.fetchMock.mockResolvedValueOnce(
      new Response('/* css */', { status: 200 }),
    );
    const subpathAsset = await subpathSw.dispatchFetch(
      'https://lodix12.github.io/WEB-DE-ANTENAS/assets/index-xyz.css',
    );
    expect(subpathAsset.intercepted).toBe(true);
    expect(await subpathAsset.response?.text()).toBe('/* css */');
    const subpathAssetHit = await subpathSw.dispatchFetch(
      'https://lodix12.github.io/WEB-DE-ANTENAS/assets/index-xyz.css',
    );
    expect(subpathAssetHit.intercepted).toBe(true);
    expect(subpathSw.fetchMock).toHaveBeenCalledTimes(1);
    expect(subpathAssetHit.waitUntilCount).toBe(0);

    // Asset fuera del scope /WEB-DE-ANTENAS/ no se intercepta
    const outOfScopeAsset = await subpathSw.dispatchFetch(
      'https://lodix12.github.io/assets/other-app.js',
    );
    expect(outOfScopeAsset.intercepted).toBe(false);

    // 7. Si caches.open rechaza (almacenamiento corrupto o restringido), los handlers fetch caen limpiamente a red sin ERR_FAILED
    const failingCachesSw = (() => {
      const origin = 'https://example.com';
      const listeners = new Map<string, Array<(event: unknown) => void>>();
      const fetchMock = vi.fn();
      const cachesMock = {
        async open() {
          throw new Error('SecurityError: CacheStorage unavailable');
        },
        async keys() {
          return [];
        },
        async delete() {
          return false;
        },
      };
      const selfMock = {
        registration: { scope: 'https://example.com/' },
        location: { origin },
        skipWaiting: vi.fn().mockResolvedValue(undefined),
        clients: { claim: vi.fn().mockResolvedValue(undefined) },
        addEventListener(type: string, fn: (event: unknown) => void) {
          const list = listeners.get(type) ?? [];
          list.push(fn);
          listeners.set(type, list);
        },
      };
      const runner = new Function('self', 'caches', 'fetch', 'Response', 'URL', swSource);
      runner(selfMock, cachesMock, fetchMock, Response, URL);

      async function dispatchFetch(
        url: string,
        opts?: { method?: string; mode?: string },
      ) {
        const holder: { promise: Promise<Response> | null } = { promise: null };
        const waits: Array<Promise<unknown>> = [];
        const event = {
          request: {
            url,
            method: opts?.method ?? 'GET',
            mode: opts?.mode ?? 'cors',
          },
          respondWith(p: Promise<Response>) {
            holder.promise = p;
          },
          waitUntil(p: Promise<unknown>) {
            waits.push(p);
          },
        };
        for (const fn of listeners.get('fetch') ?? []) {
          fn(event);
        }
        const response = holder.promise ? await holder.promise : null;
        await Promise.all(waits);
        return { intercepted: holder.promise !== null, response };
      }

      return { fetchMock, dispatchFetch };
    })();

    failingCachesSw.fetchMock
      .mockResolvedValueOnce(new Response('console.log("net-asset")', { status: 200 }))
      .mockResolvedValueOnce(new Response('<svg>net-favicon</svg>', { status: 200 }))
      .mockResolvedValueOnce(new Response('<html>net-index</html>', { status: 200 }));

    const degradedAsset = await failingCachesSw.dispatchFetch(
      'https://example.com/assets/index-degraded.js',
    );
    expect(degradedAsset.intercepted).toBe(true);
    expect(degradedAsset.response?.status).toBe(200);
    expect(await degradedAsset.response?.text()).toBe('console.log("net-asset")');

    const degradedFavicon = await failingCachesSw.dispatchFetch(
      'https://example.com/favicon.svg',
    );
    expect(degradedFavicon.intercepted).toBe(true);
    expect(degradedFavicon.response?.status).toBe(200);
    expect(await degradedFavicon.response?.text()).toBe('<svg>net-favicon</svg>');

    const degradedNavigate = await failingCachesSw.dispatchFetch(
      'https://example.com/',
      { mode: 'navigate' },
    );
    expect(degradedNavigate.intercepted).toBe(true);
    expect(degradedNavigate.response?.status).toBe(200);
    expect(await degradedNavigate.response?.text()).toBe('<html>net-index</html>');
    expect(failingCachesSw.fetchMock).toHaveBeenCalledTimes(3);
  });
});


