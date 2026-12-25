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
import type { CnmcInfra5gDatasetPayload } from '../types/cnmcInfra5g';
import type { CnmcCacheBackend, CnmcFetchLike } from '../utils/cnmcCkanCore';
import {
  fetchCnmcInfra5gDataset,
  fetchCnmcInfra5gDatastoreRecords,
  parseCnmcInfra5gStoredPayload,
  resolveCnmcInfra5gResource,
} from '../utils/cnmcInfra5gApi';
import { validateCnmcInfra5gSearch } from '../utils/cnmcSearch';
import { CnmcInfra5gView } from '../views/CnmcInfra5gView';
import {
  CNMC_INFRA5G_QUERY_KEY,
  buildCnmcInfra5gCsvContent,
  buildCnmcInfra5gView,
  previousYearQuarter,
} from './useCnmcInfra5gData';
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

let cachedFallback: CnmcInfra5gDatasetPayload | null = null;

async function loadRealFallback(): Promise<CnmcInfra5gDatasetPayload> {
  if (!cachedFallback) {
    const raw = await readDiskJsonFile(
      '../../public/data/cnmc-infraestructuras-5g.json',
    );
    cachedFallback = parseCnmcInfra5gStoredPayload(raw, 'fallback');
  }
  return cachedFallback;
}

describe('CNMC Infraestructuras 5G — API CKAN y respaldo', () => {
  it('resuelve el recurso activo en Paso 1 y pagina en Paso 2', async () => {
    const calls: string[] = [];
    const fakeFetch: CnmcFetchLike = async (url) => {
      calls.push(url);
      if (url.includes('package_search')) {
        return makeJsonResponse({
          success: true,
          result: {
            results: [
              {
                name: 'ds_24559_1',
                title: 'Indicadores trimestrales de red móvil por tecnología',
                version: '19.0',
                metadata_modified: '2026-12-14T10:00:00',
                extras: [
                  { key: 'estado', value: 'publicado' },
                  { key: 'idTipoDataSetBD', value: '285' },
                  { key: 'periodo', value: '2022T3 - 2026T3' },
                  { key: 'modified', value: '2026-12-14' },
                ],
                resources: [
                  { id: 'infra-uuid-1', format: 'CSV', datastore_active: true },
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
                trimestre: '2026T3',
                operador: 'Movistar',
                tecnologia_de_acceso: '5G',
                estaciones_base: 17477,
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
                trimestre: '2026T3',
                operador: 'Orange España',
                tecnologia_de_acceso: '5G',
                estaciones_base: 14829,
              },
            ],
          },
        });
      }
      return makeJsonResponse({}, 404);
    };

    const meta = await resolveCnmcInfra5gResource(fakeFetch);
    expect(meta.resourceId).toBe('infra-uuid-1');

    const { records, totalRecords } = await fetchCnmcInfra5gDatastoreRecords(
      meta.resourceId,
      fakeFetch,
      { pageLimit: 1 },
    );
    expect(totalRecords).toBe(2);
    expect(records).toHaveLength(2);
    expect(calls).toHaveLength(3);
  });

  it('cae al respaldo estático real cuando la API falla y respeta Cache API cuando hay copia más reciente', async () => {
    const rawFallback = await readDiskJsonFile(
      '../../public/data/cnmc-infraestructuras-5g.json',
    );
    const cacheBackend = makeMemoryCache();
    const failingFetch: CnmcFetchLike = async (url) => {
      if (url.startsWith('https://catalogodatos.cnmc.es/')) {
        return makeJsonResponse({}, 503);
      }
      if (url === './data/cnmc-infraestructuras-5g.json') {
        return makeJsonResponse(rawFallback, 200);
      }
      return makeJsonResponse({}, 404);
    };

    const fallbackRes = await fetchCnmcInfra5gDataset({
      fetchImpl: failingFetch,
      cacheBackend,
      fallbackUrl: './data/cnmc-infraestructuras-5g.json',
    });
    expect(fallbackRes.source).toBe('fallback');
    expect(fallbackRes.records.length).toBeGreaterThan(800);

    // Simular guardado live más reciente en Cache API
    const newerPayload = {
      ...(rawFallback as Record<string, unknown>),
      metadata: {
        ...((rawFallback as { metadata: Record<string, unknown> }).metadata),
        modified: '2027-03-15',
        metadataModified: '2027-03-15T10:00:00',
      },
    };
    await cacheBackend.write('cnmc-infraestructuras-5g', newerPayload);

    const cacheRes = await fetchCnmcInfra5gDataset({
      fetchImpl: failingFetch,
      cacheBackend,
      fallbackUrl: './data/cnmc-infraestructuras-5g.json',
    });
    expect(cacheRes.source).toBe('cache');
    expect(cacheRes.metadata.modified).toBe('2027-03-15');
  });
});

describe('CNMC Infraestructuras 5G — modelo analítico y reglas de negocio', () => {
  it('mantiene nombres literales MASORANGE y Orange España sin unificarlos y calcula variación interanual', async () => {
    const ds = await loadRealFallback();
    expect(previousYearQuarter('2026T3')).toBe('2025T3');

    const view = buildCnmcInfra5gView(ds.records, {
      metric: 'estaciones_base',
      groupBy: 'operador',
      techFilter: '5G',
    });
    const seriesKeys = view.allSeries.map((s) => s.key);
    expect(seriesKeys).toContain('MASORANGE');
    expect(seriesKeys).toContain('Orange España');
    expect(view.toQuarter).toBe('2026T3');
    expect(view.headline.compareQuarter).toBe('2025T3');
    expect(view.isAdditiveAcrossSeries).toBe(true);
  });

  it('usa fallback al trimestre anterior si no existe el mismo trimestre del año previo', () => {
    const view = buildCnmcInfra5gView(
      [
        {
          trimestre: '2026T2',
          servicio: 'Red de distribución',
          concepto: 'Estaciones Base',
          operador: 'Movistar',
          tipoDeTrafico: 'N/A',
          tipoDeContrato: 'N/A',
          tecnologia: '5G',
          frecuencia: 'N/A',
          lineas_o_accesos: null,
          estaciones_base: 100,
          trafico_de_datos: null,
          nodos_radio: null,
        },
        {
          trimestre: '2026T3',
          servicio: 'Red de distribución',
          concepto: 'Estaciones Base',
          operador: 'Movistar',
          tipoDeTrafico: 'N/A',
          tipoDeContrato: 'N/A',
          tecnologia: '5G',
          frecuencia: 'N/A',
          lineas_o_accesos: null,
          estaciones_base: 120,
          trafico_de_datos: null,
          nodos_radio: null,
        },
      ],
      { metric: 'estaciones_base', groupBy: 'operador', techFilter: '5G' },
    );
    expect(view.headline.compareQuarter).toBe('2026T2');
    expect(view.headline.comparePct).toBeCloseTo(20, 4);
  });

  it('impide sumas ficticias de 4G+5G en estaciones_base y lineas_o_accesos y las permite en tráfico y nodos 5G', async () => {
    const ds = await loadRealFallback();

    const ebByTech = buildCnmcInfra5gView(ds.records, {
      metric: 'estaciones_base',
      groupBy: 'dimension',
    });
    expect(ebByTech.isAdditiveAcrossSeries).toBe(false);
    expect(ebByTech.headline.label).toContain('5G');
    const ebCsv = buildCnmcInfra5gCsvContent(ebByTech);
    expect(ebCsv.split('\r\n')[0]).not.toContain('Total');

    const linesByTech = buildCnmcInfra5gView(ds.records, {
      metric: 'lineas_o_accesos',
      groupBy: 'dimension',
    });
    expect(linesByTech.isAdditiveAcrossSeries).toBe(false);

    const nodosByFreq = buildCnmcInfra5gView(ds.records, {
      metric: 'nodos_radio',
      groupBy: 'dimension',
    });
    expect(nodosByFreq.isAdditiveAcrossSeries).toBe(true);
    expect(buildCnmcInfra5gCsvContent(nodosByFreq).split('\r\n')[0]).toContain(
      'Total',
    );

    const trafByTech = buildCnmcInfra5gView(ds.records, {
      metric: 'trafico_de_datos',
      groupBy: 'dimension',
    });
    expect(trafByTech.isAdditiveAcrossSeries).toBe(true);
  });

  it('renderiza CnmcInfra5gView por defecto en Estaciones Base 5G con SVG y controles', async () => {
    const ds = await loadRealFallback();
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    qc.setQueryData(CNMC_INFRA5G_QUERY_KEY, { ...ds, source: 'live' });

    const rootRoute = createRootRoute({ component: () => createElement(Outlet) });
    const infraRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/cnmc/infraestructuras-5g',
      validateSearch: validateCnmcInfra5gSearch,
      component: CnmcInfra5gView,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([infraRoute]),
      history: createMemoryHistory({
        initialEntries: ['/cnmc/infraestructuras-5g'],
      }),
    });
    await router.load();

    const html = renderToStaticMarkup(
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

    expect(html).toContain('CNMC · Infraestructuras 5G');
    expect(html).toContain('id="cnmc-infra5g-main-card"');
    expect(html).toContain('id="cnmc-infra5g-chart-svg"');
    expect(html).toContain('id="cnmc-infra5g-group-operador"');
    expect(html).toContain('id="cnmc-infra5g-group-dimension"');
    expect(html).toContain('id="cnmc-infra5g-export-csv"');
    expect(html).toContain('2026T3');
    expect(html).toContain('2025T3');
    expect(html).not.toContain('id="cnmc-infra5g-legend-more"');
    expect(html).not.toContain('id="cnmc-infra5g-series-select-top"');
    for (const op of ['Orange', 'Grupo MASMOVIL', 'MASORANGE', 'Orange España']) {
      const btnMatch = html.match(
        new RegExp(`<button[^>]*title="${op}"[^>]*>`),
      );
      expect(btnMatch, `Debe mostrarse ${op} en la leyenda`).not.toBeNull();
      expect(btnMatch?.[0]).toContain('aria-pressed="true"');
      expect(btnMatch?.[0]).not.toContain('is-off');
    }
  });
});
