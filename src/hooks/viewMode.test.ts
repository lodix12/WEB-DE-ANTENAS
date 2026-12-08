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
import { describe, expect, it } from 'vitest';
import appHeaderRawSource from '../components/ui/AppHeader.tsx?raw';
import filterPanelRawSource from '../components/ui/FilterPanel.tsx?raw';
import { RootLayout } from '../components/ui/RootLayout';
import type { AntenasDataset } from '../types/antena';
import mapaViewRawSource from '../views/MapaView.tsx?raw';
import {
  DEFAULT_VIEWPORT_CONTENT,
  DESKTOP_VIEWPORT_CONTENT,
  VIEW_MODE_STORAGE_KEY,
  readStoredViewMode,
  resolveEffectiveViewMode,
  resolveViewportMetaContent,
} from './useWorkspace';
import { WorkspaceProvider } from './WorkspaceProvider';

function createMinimalDataset(): AntenasDataset {
  return {
    updatedAt: '2026-11-28T04:00:00Z',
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

async function renderAppHeaderHtml(): Promise<string> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(['antenas-dataset'], createMinimalDataset());
  queryClient.setQueryData(['novedades-dataset'], {
    updatedAt: '2026-11-28T04:00:00Z',
    previousUpdatedAt: '2026-11-27T04:00:00Z',
    total: 0,
    nuevasAntenasCount: 0,
    nuevasFrecuenciasCount: 0,
    items: [],
  });
  queryClient.setQueryData(['eliminaciones-dataset'], {
    updatedAt: '2026-11-28T04:00:00Z',
    previousUpdatedAt: '2026-11-27T04:00:00Z',
    total: 0,
    antenasEliminadasCount: 0,
    frecuenciasEliminadasCount: 0,
    items: [],
  });
  queryClient.setQueryData(['scan-status'], null);

  const root = createRootRoute({ component: RootLayout });
  const stubRoute = createRoute({
    getParentRoute: () => root,
    path: '/novedades',
    component: () => createElement('main', null, 'Novedades'),
  });
  const router = createRouter({
    routeTree: root.addChildren([stubRoute]),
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

describe('Modo Versión Móvil / Ordenador de Sobremesa (switch en menú de Secciones)', () => {
  it('resuelve correctamente almacenamiento local, detección automática y meta viewport', () => {
    expect(
      readStoredViewMode({
        getItem: (key) => (key === VIEW_MODE_STORAGE_KEY ? 'mobile' : null),
      }),
    ).toBe('mobile');

    expect(
      readStoredViewMode({
        getItem: (key) => (key === VIEW_MODE_STORAGE_KEY ? 'desktop' : null),
      }),
    ).toBe('desktop');

    expect(
      readStoredViewMode({
        getItem: () => 'invalid-value',
      }),
    ).toBeNull();

    expect(
      readStoredViewMode({
        getItem: () => {
          throw new Error('storage blocked');
        },
      }),
    ).toBeNull();

    expect(resolveEffectiveViewMode(null, true)).toBe('mobile');
    expect(resolveEffectiveViewMode(null, false)).toBe('desktop');
    expect(resolveEffectiveViewMode('mobile', false)).toBe('mobile');
    expect(resolveEffectiveViewMode('desktop', true)).toBe('desktop');

    expect(resolveViewportMetaContent('desktop', 390)).toBe(
      DESKTOP_VIEWPORT_CONTENT,
    );
    expect(resolveViewportMetaContent('desktop', 1440)).toBe(
      DEFAULT_VIEWPORT_CONTENT,
    );
    expect(resolveViewportMetaContent('mobile', 390)).toBe(
      DEFAULT_VIEWPORT_CONTENT,
    );
    expect(resolveViewportMetaContent(null, 390)).toBe(
      DEFAULT_VIEWPORT_CONTENT,
    );
  });

  it('renderiza #view-mode-toggle-btn a la derecha de #theme-toggle-btn en la misma fila (.sections-appearance-row) en AppHeader', async () => {
    const html = await renderAppHeaderHtml();

    const rowStart = html.indexOf('class="sections-appearance-row"');
    const themeBtnIdx = html.indexOf('id="theme-toggle-btn"');
    const viewModeBtnIdx = html.indexOf('id="view-mode-toggle-btn"');
    const pwaSectionIdx = html.indexOf('Aplicación móvil');

    expect(rowStart).toBeGreaterThan(-1);
    expect(themeBtnIdx).toBeGreaterThan(rowStart);
    expect(viewModeBtnIdx).toBeGreaterThan(themeBtnIdx);
    if (pwaSectionIdx !== -1) {
      expect(pwaSectionIdx).toBeGreaterThan(viewModeBtnIdx);
    }

    expect(html).toContain('role="switch"');
    expect(html).toContain('Modo oscuro');
    expect(html).toContain('Versión móvil');
    expect(html).toContain('Modo sobremesa');
    expect(html).toContain('Cambiar a versión móvil');

    expect(appHeaderRawSource).toContain('id="view-mode-toggle-btn"');
    expect(appHeaderRawSource).toContain('toggleViewMode');
    expect(appHeaderRawSource).toContain(
      'Cambiar a versión de ordenador de sobremesa',
    );
  });

  it('define rejilla de 2 columnas en la misma línea (.sections-appearance-row) y overrides de data-view-mode en los 4 archivos CSS', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(
      /* @vite-ignore */ fsSpecifier
    )) as {
      readFileSync: (path: URL, encoding: 'utf-8') => string;
    };
    const indexCssRawSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );
    const mapCssRawSource = readFileSync(
      new URL('../styles/map.css', import.meta.url),
      'utf-8',
    );
    const unico5gCssRawSource = readFileSync(
      new URL('../styles/unico5g.css', import.meta.url),
      'utf-8',
    );
    const cnmcCssRawSource = readFileSync(
      new URL('../styles/cnmc.css', import.meta.url),
      'utf-8',
    );

    expect(indexCssRawSource).toMatch(
      /\.sections-appearance-row\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/,
    );
    expect(indexCssRawSource).toContain("html[data-view-mode='mobile'] .mobile-controls-bar");
    expect(indexCssRawSource).toContain("html[data-view-mode='mobile'] .desktop-floating-controls");
    expect(indexCssRawSource).toContain("html[data-view-mode='desktop'] .desktop-floating-controls");
    expect(indexCssRawSource).toContain("html[data-view-mode='desktop'] .mobile-controls-bar");
    expect(indexCssRawSource).toContain("html[data-view-mode='desktop'] .filter-sidebar");
    expect(indexCssRawSource).toContain("html[data-view-mode='mobile'] .antenna-card");
    expect(indexCssRawSource).toContain("html[data-view-mode='desktop'] .antenna-card");
    expect(indexCssRawSource).toMatch(
      /html\[data-view-mode='mobile'\]\s+\.antenna-card\s+\.antenna-card-topbar\s*\{\s*display:\s*none;\s*\}/s,
    );
    expect(indexCssRawSource).toMatch(
      /html\[data-view-mode='desktop'\]\s+\.antenna-card\s+\.antenna-card-topbar\s*\{[^}]*display:\s*flex;/s,
    );
    expect(indexCssRawSource).toMatch(
      /html\[data-view-mode='desktop'\]\s+\.antenna-card-operator-name\s*\{[^}]*font-size:\s*32px;/s,
    );
    expect(indexCssRawSource).not.toContain('.antenna-card-freq-chevron');
    expect(indexCssRawSource).not.toContain('.station-drawer');
    expect(indexCssRawSource).not.toContain('#station-unico-card');
    expect(indexCssRawSource).not.toContain('#station-rmr-card');

    expect(mapCssRawSource).toContain("html[data-view-mode='mobile'] .map-tool-btn-label");
    expect(mapCssRawSource).toContain("html[data-view-mode='desktop'] .map-tool-btn-label");
    expect(mapCssRawSource).toContain("html[data-view-mode='mobile'] .antenas-map-root .maplibregl-ctrl-scale");
    expect(mapCssRawSource).toContain("html[data-view-mode='desktop'] .antenas-map-root .maplibregl-ctrl-scale");

    expect(unico5gCssRawSource).toContain("html[data-view-mode='mobile'] .unico-checkbox-grid");
    expect(unico5gCssRawSource).toContain("html[data-view-mode='desktop'] .unico-checkbox-grid");

    expect(cnmcCssRawSource).toContain("html[data-view-mode='mobile'] .cnmc-layout");
    expect(cnmcCssRawSource).toContain("html[data-view-mode='desktop'] .cnmc-layout");
  });

  it('conecta isMobileView desde MapaView hacia FilterPanel para cerrar correctamente el panel en modo forzado', () => {
    expect(mapaViewRawSource).toContain('isMobileView');
    expect(mapaViewRawSource).toContain('isMobileView={isMobileView}');
    expect(filterPanelRawSource).toContain('isMobileView?: boolean');
    expect(filterPanelRawSource).toContain('const effectiveMobile =');
  });
});

describe('Ocultación global de barras indicadoras de scroll vertical en toda la web', () => {
  it('oculta la barra de scroll vertical en html/body, en el selector global ::-webkit-scrollbar y en todos los contenedores verticales de la web', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(
      /* @vite-ignore */ fsSpecifier
    )) as {
      readFileSync: (path: URL, encoding: 'utf-8') => string;
    };
    const indexCss = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );
    const mapCss = readFileSync(
      new URL('../styles/map.css', import.meta.url),
      'utf-8',
    );
    const unico5gCss = readFileSync(
      new URL('../styles/unico5g.css', import.meta.url),
      'utf-8',
    );
    const cnmcCss = readFileSync(
      new URL('../styles/cnmc.css', import.meta.url),
      'utf-8',
    );

    // 1. Documento principal (html y body) en toda la web
    expect(indexCss).toMatch(
      /html,\s*body\s*\{[^}]*scrollbar-width:\s*none;[^}]*-ms-overflow-style:\s*none;/s,
    );
    expect(indexCss).toMatch(
      /html::-webkit-scrollbar,\s*body::-webkit-scrollbar\s*\{[^}]*display:\s*none;[^}]*width:\s*0;[^}]*height:\s*0;/s,
    );

    // 2. Reglas globales WebKit: barra vertical eliminada preservando la horizontal sutil
    expect(indexCss).toMatch(
      /(?:^|\n)::-webkit-scrollbar\s*\{[^}]*width:\s*0;[^}]*height:\s*7px;/s,
    );
    expect(indexCss).toMatch(
      /::-webkit-scrollbar:vertical\s*\{[^}]*display:\s*none;[^}]*width:\s*0;/s,
    );

    // 3. Paneles laterales (Secciones, Filtros, Ficha de estación) y desplegable de capas del mapa
    expect(indexCss).toMatch(
      /\.sidebar-scroll\s*\{[^}]*overflow-y:\s*auto;[^}]*scrollbar-width:\s*none;[^}]*-ms-overflow-style:\s*none;/s,
    );
    expect(indexCss).toMatch(
      /\.sidebar-scroll::-webkit-scrollbar\s*\{[^}]*display:\s*none;[^}]*width:\s*0;[^}]*height:\s*0;/s,
    );
    expect(indexCss).toMatch(
      /\.antenna-card-scroll\s*\{[^}]*overflow-y:\s*auto;[^}]*scrollbar-width:\s*none;[^}]*-ms-overflow-style:\s*none;/s,
    );
    expect(indexCss).toMatch(
      /\.antenna-card-scroll::-webkit-scrollbar\s*\{[^}]*display:\s*none;[^}]*width:\s*0;[^}]*height:\s*0;/s,
    );
    expect(indexCss).toMatch(
      /\.antenna-card-declaration-list\s*\{[^}]*overflow-y:\s*auto;[^}]*scrollbar-width:\s*none;[^}]*-ms-overflow-style:\s*none;/s,
    );
    expect(indexCss).toMatch(
      /\.antenna-card-declaration-list::-webkit-scrollbar\s*\{[^}]*display:\s*none;[^}]*width:\s*0;[^}]*height:\s*0;/s,
    );
    expect(indexCss).toMatch(
      /\.antenna-card-operator-jump\s*\{[^}]*overflow-x:\s*auto;[^}]*scrollbar-width:\s*none;[^}]*-ms-overflow-style:\s*none;/s,
    );
    expect(indexCss).toMatch(
      /\.antenna-card-operator-jump::-webkit-scrollbar\s*\{[^}]*display:\s*none;[^}]*width:\s*0;[^}]*height:\s*0;/s,
    );
    expect(mapCss).toMatch(
      /\.map-style-popover\s*\{[^}]*overflow-y:\s*auto;[^}]*scrollbar-width:\s*none;[^}]*-ms-overflow-style:\s*none;/s,
    );
    expect(mapCss).toMatch(
      /\.map-style-popover::-webkit-scrollbar\s*\{[^}]*display:\s*none;[^}]*width:\s*0;[^}]*height:\s*0;/s,
    );

    // 4. Ningún bloque con scroll vertical (overflow-y: auto|scroll u overflow: auto|scroll) en los 4 CSS queda sin ocultar su scrollbar
    const allCssFiles: Array<[string, string]> = [
      ['index.css', indexCss],
      ['map.css', mapCss],
      ['unico5g.css', unico5gCss],
      ['cnmc.css', cnmcCss],
    ];
    for (const [filename, css] of allCssFiles) {
      const blocks = css.matchAll(/([^{}]+)\{([^{}]+)\}/g);
      for (const match of blocks) {
        const selector = match[1].trim();
        const body = match[2];
        if (/\b(?:overflow-y|overflow)\s*:\s*(?:auto|scroll)\b/.test(body)) {
          expect(
            body,
            `${filename} (${selector}) debe ocultar scrollbar-width`,
          ).toMatch(/scrollbar-width:\s*none;/);
          expect(
            body,
            `${filename} (${selector}) debe ocultar -ms-overflow-style`,
          ).toMatch(/-ms-overflow-style:\s*none;/);
        }
      }
    }
  });
});
