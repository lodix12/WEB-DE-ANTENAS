import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  CNMC_PROVINCIAS_SERVICE_ORDER,
  type CnmcProvinciasDatasetPayload,
} from '../types/cnmcProvincias';
import type { CnmcCacheBackend, CnmcFetchLike } from '../utils/cnmcCkanCore';
import {
  encodeCnmcProvinciasDictionary,
  expandCnmcProvinciasDictionary,
  fetchCnmcProvinciasDataset,
  fetchCnmcProvinciasDatastoreRecords,
  parseCnmcProvinciasStoredPayload,
  resolveCnmcProvinciasResource,
} from '../utils/cnmcProvinciasApi';
import { validateCnmcProvinciasSearch } from '../utils/cnmcSearch';
import { CnmcProvinciasView } from '../views/CnmcProvinciasView';
import {
  CNMC_PROVINCIAS_QUERY_KEY,
  buildCnmcProvinciasEvolutionView,
  buildCnmcProvinciasRankingView,
  buildProvinciasEvolutionCsvContent,
  buildProvinciasRankingCsvContent,
} from './useCnmcProvinciasData';
import { WorkspaceProvider } from './WorkspaceProvider';

async function readDiskJsonFile(relativeUrlPath: string): Promise<unknown> {
  const fsSpecifier = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
    readFileSync: (path: URL, encoding: string) => string;
  };
  return JSON.parse(
    readFileSync(new URL(relativeUrlPath, import.meta.url), 'utf-8'),
  ) as unknown;
}

function makeMemoryCache(): CnmcCacheBackend {
  const map = new Map<string, unknown>();
  return {
    read: async (key) => map.get(key) ?? null,
    write: async (key, payload) => {
      map.set(key, payload);
    },
  };
}

function makeJsonResponse(
  body: unknown,
  status = 200,
): Pick<Response, 'ok' | 'status' | 'statusText' | 'json'> {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    json: async () => body,
  };
}

let cachedFallback: CnmcProvinciasDatasetPayload | null = null;

async function loadRealFallback(): Promise<CnmcProvinciasDatasetPayload> {
  if (!cachedFallback) {
    const raw = await readDiskJsonFile(
      '../../public/data/cnmc-provincias.json',
    );
    cachedFallback = parseCnmcProvinciasStoredPayload(raw, 'fallback');
  }
  return cachedFallback;
}

describe('CNMC Datos Provinciales — API CKAN, diccionario y respaldo', () => {
  it('resuelve el recurso activo en Paso 1 y pagina correctamente en Paso 2', async () => {
    const calls: string[] = [];
    const fakeFetch: CnmcFetchLike = async (url) => {
      calls.push(url);
      if (url.includes('package_search')) {
        return makeJsonResponse({
          success: true,
          result: {
            results: [
              {
                name: 'ds_24375_1',
                title: 'Telecomunicaciones Geográfico',
                version: '11.0',
                metadata_modified: '2026-09-10T08:00:00',
                extras: [
                  { key: 'estado', value: 'publicado' },
                  { key: 'idTipoDataSetBD', value: '199' },
                  { key: 'periodo', value: '2007 - 2025' },
                ],
                resources: [
                  { id: 'prov-uuid-1', format: 'CSV', datastore_active: true },
                ],
              },
            ],
          },
        });
      }
      if (url.includes('offset=0')) {
        return makeJsonResponse({
          success: true,
          result: {
            total: 2,
            records: [
              {
                anno: '2025',
                provincia: 'Madrid',
                ccaa: 'Madrid, Comunidad de',
                servicio: 'Estaciones Base',
                tipo_de_estaciones_base: 'Estaciones base 5G SA',
                estaciones_base: 1862,
              },
            ],
          },
        });
      }
      if (url.includes('offset=1')) {
        return makeJsonResponse({
          success: true,
          result: {
            total: 2,
            records: [
              {
                anno: '2025',
                provincia: 'Barcelona',
                ccaa: 'Cataluña',
                servicio: 'Estaciones Base',
                tipo_de_estaciones_base: 'Estaciones base 5G SA',
                estaciones_base: 1500,
              },
            ],
          },
        });
      }
      return makeJsonResponse({}, 404);
    };

    const meta = await resolveCnmcProvinciasResource(fakeFetch);
    expect(meta.resourceId).toBe('prov-uuid-1');

    const { records, totalRecords } = await fetchCnmcProvinciasDatastoreRecords(
      meta.resourceId,
      fakeFetch,
      { pageLimit: 1 },
    );
    expect(totalRecords).toBe(2);
    expect(records).toHaveLength(2);
    expect(calls).toHaveLength(3);
  });

  it('codifica y expande el formato diccionario sin pérdida y cae al respaldo real de 33.128 filas', async () => {
    const rawFallback = await readDiskJsonFile(
      '../../public/data/cnmc-provincias.json',
    );
    const cacheBackend = makeMemoryCache();
    const failingFetch: CnmcFetchLike = async (url) => {
      if (url.startsWith('https://catalogodatos.cnmc.es/')) {
        return makeJsonResponse({}, 503);
      }
      if (url === './data/cnmc-provincias.json') {
        return makeJsonResponse(rawFallback, 200);
      }
      return makeJsonResponse({}, 404);
    };

    const fallbackRes = await fetchCnmcProvinciasDataset({
      fetchImpl: failingFetch,
      cacheBackend,
      fallbackUrl: './data/cnmc-provincias.json',
    });
    expect(fallbackRes.source).toBe('fallback');
    expect(fallbackRes.provinces).toHaveLength(52);
    expect(fallbackRes.ccaas).toHaveLength(19);
    expect(fallbackRes.records.length).toBeGreaterThan(33000);

    const sample = fallbackRes.records.slice(0, 100);
    const encoded = encodeCnmcProvinciasDictionary(sample);
    const expanded = expandCnmcProvinciasDictionary(
      encoded.tables,
      encoded.rows,
    );
    expect(expanded).toEqual(sample);
  });
});

describe('CNMC Datos Provinciales — evolución, ranking y restricción de penetración (%)', () => {
  it('incluye los 7 servicios abriendo en Estaciones Base y evita sumar tecnologías solapadas', async () => {
    const ds = await loadRealFallback();
    expect(CNMC_PROVINCIAS_SERVICE_ORDER).toHaveLength(7);
    expect(CNMC_PROVINCIAS_SERVICE_ORDER[0]).toBe('estaciones_base');

    const ebEvo = buildCnmcProvinciasEvolutionView(ds.records, {
      service: 'estaciones_base',
      territoryScope: 'spain',
    });
    expect(ebEvo.isAdditiveAcrossSeries).toBe(false);
    expect(ebEvo.toYear).toBe(2025);
    expect(ebEvo.headline.label).toContain('5G SA');
    expect(buildProvinciasEvolutionCsvContent(ebEvo).split('\r\n')[0]).not.toContain('Total');
  });

  it('calcula Ranking por 52 Provincias y 19 CCAA y restringe Penetración (%) únicamente a Provincia', async () => {
    const ds = await loadRealFallback();

    // Ranking Estaciones Base 5G SA por provincia
    const rankProv = buildCnmcProvinciasRankingView(ds.records, {
      service: 'estaciones_base',
      rankScope: 'provincia',
      year: 2025,
    });
    expect(rankProv.rows).toHaveLength(52);
    expect(rankProv.rows[0].label).toBe('Madrid');
    expect(rankProv.canUsePenetration).toBe(false);
    expect(rankProv.measure).toBe('units');

    // Ranking por CCAA en Telefonía móvil: penetración solicitada DEBE forzarse a 'units'
    const rankCcaaForced = buildCnmcProvinciasRankingView(ds.records, {
      service: 'telefonia_movil',
      rankScope: 'ccaa',
      measure: 'penetration',
      year: 2025,
    });
    expect(rankCcaaForced.rows).toHaveLength(19);
    expect(rankCcaaForced.canUsePenetration).toBe(false);
    expect(rankCcaaForced.measure).toBe('units');

    // Ranking por Provincias en Banda ancha fija: penetración SÍ permitida
    const rankBafPen = buildCnmcProvinciasRankingView(ds.records, {
      service: 'banda_ancha_fija',
      rankScope: 'provincia',
      measure: 'penetration',
      year: 2025,
    });
    expect(rankBafPen.canUsePenetration).toBe(true);
    expect(rankBafPen.measure).toBe('penetration');
    expect(buildProvinciasRankingCsvContent(rankBafPen).split('\r\n')[0]).toContain('%');

    // Evolución en España/CCAA fuerza units incluso si piden penetration
    const evoSpainForced = buildCnmcProvinciasEvolutionView(ds.records, {
      service: 'banda_ancha_fija',
      territoryScope: 'spain',
      measure: 'penetration',
    });
    expect(evoSpainForced.canUsePenetration).toBe(false);
    expect(evoSpainForced.measure).toBe('units');

    // Evolución en Provincia sí admite penetration y desglose por tecnología
    const evoMadridTech = buildCnmcProvinciasEvolutionView(ds.records, {
      service: 'banda_ancha_fija',
      territoryScope: 'provincia',
      territoryName: 'Madrid',
      groupBy: 'tecnologia',
      measure: 'penetration',
    });
    expect(evoMadridTech.canUsePenetration).toBe(true);
    expect(evoMadridTech.measure).toBe('penetration');
    expect(evoMadridTech.allSeries.some((s) => s.label === 'FTTH')).toBe(true);
  });

  it('renderiza CnmcProvinciasView en Evolución (Estaciones Base) y Ranking', async () => {
    const ds = await loadRealFallback();
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    qc.setQueryData(CNMC_PROVINCIAS_QUERY_KEY, { ...ds, source: 'live' });

    const renderPath = async (initialPath: string) => {
      const rootRoute = createRootRoute({
        component: () => createElement(Outlet),
      });
      const provRoute = createRoute({
        getParentRoute: () => rootRoute,
        path: '/cnmc/datos-provinciales',
        validateSearch: validateCnmcProvinciasSearch,
        component: CnmcProvinciasView,
      });
      const router = createRouter({
        routeTree: rootRoute.addChildren([provRoute]),
        history: createMemoryHistory({ initialEntries: [initialPath] }),
      });
      await router.load();
      return renderToStaticMarkup(
        createElement(
          QueryClientProvider,
          { client: qc },
          createElement(
            WorkspaceProvider,
            null,
            createElement(RouterProvider, { router }),
          ),
        ),
      );
    };

    const evoHtml = await renderPath('/cnmc/datos-provinciales');
    expect(evoHtml).toContain('CNMC · Datos Provinciales');
    expect(evoHtml).toContain('id="cnmc-prov-main-card"');
    expect(evoHtml).toContain('id="cnmc-prov-chart-svg"');
    expect(evoHtml).toContain('id="cnmc-prov-territory"');
    expect(evoHtml).toContain('id="cnmc-prov-view-ranking"');
    expect(evoHtml).not.toContain('id="cnmc-prov-legend-more"');
    expect(evoHtml).not.toContain('id="cnmc-prov-series-select-top"');
    for (const label of ['5G SA', '4G LTE', '2G GSM', '2G GPRS']) {
      const btnMatch = evoHtml.match(
        new RegExp(`<button[^>]*title="${label}"[^>]*>`),
      );
      expect(btnMatch, `Debe mostrarse ${label} en la leyenda`).not.toBeNull();
      expect(btnMatch?.[0]).toContain('aria-pressed="true"');
      expect(btnMatch?.[0]).not.toContain('is-off');
    }

    const bafHtml = await renderPath(
      '/cnmc/datos-provinciales?service=banda_ancha_fija',
    );
    expect(bafHtml).not.toContain('id="cnmc-prov-legend-more"');
    for (const op of ['Orange', 'Grupo MASMOVIL', 'MASORANGE']) {
      const btnMatch = bafHtml.match(
        new RegExp(`<button[^>]*title="${op}"[^>]*>`),
      );
      expect(btnMatch, `Debe mostrarse ${op} en la leyenda`).not.toBeNull();
      expect(btnMatch?.[0]).toContain('aria-pressed="true"');
      expect(btnMatch?.[0]).not.toContain('is-off');
    }

    const rankHtml = await renderPath('/cnmc/datos-provinciales?view=ranking');
    expect(rankHtml).toContain('id="cnmc-ranking-search"');
    expect(rankHtml).toContain('Madrid');
    expect(rankHtml).toContain('id="cnmc-prov-rank-scope-ccaa"');
  });
});
