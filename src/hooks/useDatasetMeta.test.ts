import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  QueryClient,
  QueryClientProvider,
  QueryObserver,
  type QueryObserverResult,
} from '@tanstack/react-query';
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppHeader } from '../components/ui/AppHeader';
import type {
  AntenasDataset,
  EliminacionesDataset,
  NovedadesDataset,
  ScanStatusPayload,
} from '../types/antena';
import { formatDateTimeEs } from '../utils/formatters';
import {
  validateEliminacionesSearch,
  validateNovedadesSearch,
  validateUnico5gSearch,
} from '../utils/routeSearchValidators';
import { EliminacionesView } from '../views/EliminacionesView';
import { NovedadesView } from '../views/NovedadesView';
import { WorkspaceProvider } from './WorkspaceProvider';
import {
  DATASET_META_QUERY_KEY,
  computeLatestScanRowsTotal,
  importDatasetMetaJson,
  parseDatasetMetaJson,
  readPassiveQueryData,
  resolveActiveScanLatestCount,
  subscribePassiveQueryData,
  usePassiveQueryData,
  type DatasetMetaPayload,
} from './useDatasetMeta';
import {
  computeLatestScanEliminacionesCounts,
  parseCustomEliminacionesJson,
} from './useEliminacionesData';
import { computeLatestScanNovedadesCounts } from './useNovedadesData';
import {
  accumulateLiveDeltaChunks,
  parseLiveScanDeltaChunk,
  purgeObsoleteLiveScanDeltaQueries,
  shouldFetchLiveScanDelta,
  shouldInvalidateDatasetsOnScanCompletion,
  shouldPurgeObsoleteLiveScanDeltas,
  useLiveScanDelta,
  type LiveScanMergedDelta,
} from './useScanProgress';

async function readDiskTextFile(relativeUrlPath: string): Promise<string> {
  const fsSpecifier = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
    readFileSync: (path: URL, encoding: string) => string;
  };
  return readFileSync(new URL(relativeUrlPath, import.meta.url), 'utf-8');
}

function makeSampleMeta(
  overrides: Partial<DatasetMetaPayload> = {},
): DatasetMetaPayload {
  return {
    schemaVersion: 1,
    generatedAt: '2026-11-30T13:30:31Z',
    antenas: {
      total: 61170,
      updatedAt: '2026-11-29T23:49:28Z',
    },
    novedades: {
      latestScanCount: 128,
      updatedAt: '2026-11-29T23:49:28Z',
    },
    eliminaciones: {
      latestScanCount: 4,
      updatedAt: '2026-11-29T23:49:28Z',
    },
    unico5g: {
      total: 9291,
      declaredUpdatedAt: '2026-11-29T23:49:28Z',
    },
    ...overrides,
  };
}

async function renderAppHeaderWithClient(
  queryClient: QueryClient,
  initialPath = '/cnmc',
): Promise<string> {
  const root = createRootRoute({
    component: () =>
      createElement(
        WorkspaceProvider,
        null,
        createElement(AppHeader),
        createElement(Outlet),
      ),
  });
  const mapRoute = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => createElement('div', null, 'Mapa'),
  });
  const novRoute = createRoute({
    getParentRoute: () => root,
    path: '/novedades',
    component: () => createElement('div', null, 'Novedades'),
  });
  const elimRoute = createRoute({
    getParentRoute: () => root,
    path: '/eliminaciones',
    component: () => createElement('div', null, 'Eliminaciones'),
  });
  const unicoRoute = createRoute({
    getParentRoute: () => root,
    path: '/unico-5g',
    component: () => createElement('div', null, 'UNICO 5G'),
  });
  const cnmcRoute = createRoute({
    getParentRoute: () => root,
    path: '/cnmc',
    component: () => createElement('div', null, 'CNMC'),
  });

  const router = createRouter({
    routeTree: root.addChildren([
      mapRoute,
      novRoute,
      elimRoute,
      unicoRoute,
      cnmcRoute,
    ]),
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  });
  await router.load();

  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(RouterProvider, { router }),
    ),
  );
}

describe('Paquete F — useDatasetMeta, lectura pasiva QueryCache y paridad con public/data/meta.json', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('valida el archivo real public/data/meta.json en disco y rechaza esquemas inválidos o GeoJSON', async () => {
    const rawDiskMeta = JSON.parse(
      await readDiskTextFile('../../public/data/meta.json'),
    ) as unknown;
    const parsed = parseDatasetMetaJson(rawDiskMeta);

    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.generatedAt.length).toBeGreaterThan(0);
    expect(parsed.antenas.total).toBeGreaterThan(50000);
    expect(parsed.antenas.updatedAt.length).toBeGreaterThan(0);
    expect(parsed.novedades.latestScanCount).toBeGreaterThanOrEqual(0);
    expect(parsed.eliminaciones.latestScanCount).toBeGreaterThanOrEqual(0);
    expect(parsed.unico5g.total).toBe(9291);

    // Rechaza entradas no válidas y GeoJSON
    expect(() => parseDatasetMetaJson(null)).toThrow(/Formato inválido/i);
    expect(() =>
      parseDatasetMetaJson({ type: 'FeatureCollection', features: [] }),
    ).toThrow(/GeoJSON/i);
    expect(() =>
      parseDatasetMetaJson({ ...parsed, schemaVersion: 2 }),
    ).toThrow(/schemaVersion=1/i);
    expect(() =>
      parseDatasetMetaJson({
        ...parsed,
        antenas: { total: -5, updatedAt: '2026-11-29T23:49:28Z' },
      }),
    ).toThrow(/Esquema inválido/i);
    expect(() =>
      parseDatasetMetaJson({
        ...parsed,
        unico5g: { total: 10.5, declaredUpdatedAt: null },
      }),
    ).toThrow(/Esquema inválido/i);

    // Verifica que importDatasetMetaJson pide data/meta.json con cache: 'no-cache'
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(parsed),
    });
    vi.stubGlobal('fetch', fetchMock);

    const loaded = await importDatasetMetaJson();
    expect(loaded).toEqual(parsed);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/data\/meta\.json$/),
      expect.objectContaining({ cache: 'no-cache' }),
    );
  });

  it('usePassiveQueryData lee caché sin crear entradas fantasma en QueryCache y notifica solo cambios de su clave', () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const observedValues: Array<number | undefined> = [];
    function PassiveReader() {
      const value = usePassiveQueryData<number>(['passive-test-key']);
      observedValues.push(value);
      return createElement('span', null, value ?? 'empty');
    }

    // 1. Clave ausente: devuelve undefined y deja 0 queries en QueryCache
    const emptyHtml = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(PassiveReader),
      ),
    );
    expect(emptyHtml).toBe('<span>empty</span>');
    expect(observedValues).toEqual([undefined]);
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);

    // 2. Suscripción live: solo se dispara al actualizar la clave objetivo
    const listener = vi.fn();
    const unsubscribe = subscribePassiveQueryData(
      queryClient,
      ['passive-test-key'],
      listener,
    );
    expect(readPassiveQueryData<number>(queryClient, ['passive-test-key'])).toBeUndefined();

    queryClient.setQueryData(['unrelated-key'], 'ignored');
    expect(listener).not.toHaveBeenCalled();

    queryClient.setQueryData(['passive-test-key'], 42);
    const callsAfterInitialSet = listener.mock.calls.length;
    expect(callsAfterInitialSet).toBeGreaterThanOrEqual(1);
    expect(readPassiveQueryData<number>(queryClient, ['passive-test-key'])).toBe(42);

    queryClient.setQueryData(['passive-test-key'], 43);
    expect(listener.mock.calls.length).toBeGreaterThan(callsAfterInitialSet);
    const callsBeforeUnsubscribe = listener.mock.calls.length;
    expect(readPassiveQueryData<number>(queryClient, ['passive-test-key'])).toBe(43);

    // 3. SSR con dato pre-sembrado lo lee síncronamente
    const seededHtml = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(PassiveReader),
      ),
    );
    expect(seededHtml).toBe('<span>43</span>');

    // 4. Tras desuscribirse deja de recibir notificaciones
    unsubscribe();
    queryClient.setQueryData(['passive-test-key'], 99);
    expect(listener).toHaveBeenCalledTimes(callsBeforeUnsubscribe);
    expect(readPassiveQueryData<number>(queryClient, ['passive-test-key'])).toBe(99);
  });

  it('computeLatestScanRowsTotal mantiene paridad exacta con computeLatestScanNovedadesCounts y computeLatestScanEliminacionesCounts', () => {
    const emptyRowsNov: NovedadesDataset = {
      updatedAt: '2026-11-29T23:49:28Z',
      scanId: 'scan-1',
      previousScanAt: '2026-11-28T23:49:28Z',
      isBaselineScan: false,
      total: 7,
      antenasNuevas: 5,
      frecuenciasNuevas: 2,
      novedades: [],
    };
    expect(computeLatestScanRowsTotal(emptyRowsNov, 'novedades')).toBe(
      computeLatestScanNovedadesCounts(emptyRowsNov).total,
    );
    expect(computeLatestScanRowsTotal(emptyRowsNov, 'novedades')).toBe(7);

    const baselineNov: NovedadesDataset = {
      ...emptyRowsNov,
      isBaselineScan: true,
    };
    expect(computeLatestScanRowsTotal(baselineNov, 'novedades')).toBe(0);
    expect(computeLatestScanRowsTotal(baselineNov, 'novedades')).toBe(
      computeLatestScanNovedadesCounts(baselineNov).total,
    );

    const multiScanElim: EliminacionesDataset = {
      updatedAt: '2026-11-29T23:49:28Z',
      scanId: 'scan-2',
      previousScanAt: '2026-11-28T23:49:28Z',
      isBaselineScan: false,
      total: 3,
      antenasEliminadas: 2,
      frecuenciasEliminadas: 1,
      eliminaciones: [
        {
          id: 'e-1',
          tipo: 'antena',
          op: 'orange',
          opRaw: 'ORANGE',
          codigo: 'A1',
          antennaId: 'ORANGE - A1',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'MADRID',
          scanId: 'scan-2',
          scannedAt: '2026-11-29T23:49:28Z',
          fecha: '30/11/2026 00:49:28',
        },
        {
          id: 'e-2',
          tipo: 'frecuencia',
          op: 'vodafone',
          opRaw: 'VODAFONE',
          codigo: 'V1',
          antennaId: 'VODAFONE - V1',
          codigoBanda: 'REF1',
          frecuencia: '3460.00 - 3600.00 MHz',
          ubicacion: 'SEVILLA',
          scanId: 'scan-2',
          scannedAt: '2026-11-29T23:49:28Z',
          fecha: '30/11/2026 00:49:28',
        },
        {
          id: 'e-old',
          tipo: 'antena',
          op: 'movistar',
          opRaw: 'TELEFONICA',
          codigo: 'M1',
          antennaId: 'TELEFONICA - M1',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'VALENCIA',
          scanId: 'scan-1',
          scannedAt: '2026-11-28T23:49:28Z',
          fecha: '29/11/2026 00:49:28',
        },
      ],
    };
    expect(computeLatestScanRowsTotal(multiScanElim, 'eliminaciones')).toBe(
      computeLatestScanEliminacionesCounts(multiScanElim).total,
    );
    expect(computeLatestScanRowsTotal(multiScanElim, 'eliminaciones')).toBe(2);
  });
});

describe('Paquete F — AppHeader ligero desde dataset-meta + precedencia de caché pasiva', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renderiza AppHeader completo usando únicamente ["dataset-meta"] sin crear queries ni descargar los datasets pesados', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const meta = makeSampleMeta();
    queryClient.setQueryData(DATASET_META_QUERY_KEY, meta);

    const html = await renderAppHeaderWithClient(queryClient, '/cnmc');

    expect(html).toContain('estaciones registradas');
    expect(html).toContain(meta.antenas.total.toLocaleString('es-ES'));
    expect(html).toContain('>128<');
    expect(html).toContain('>4<');
    expect(html).toContain('id="nav-tab-grandes-subvenciones"');
    expect(html).toContain('Grandes Subvenciones');
    expect(html).not.toContain('id="nav-grandes-subvenciones-submenu"');
    expect(html).not.toContain('id="nav-tab-unico-5g"');
    expect(html).toContain('>API<');
    expect(html).not.toContain('Sincronizando censo…');

    // 0 queries fantasma de los datasets pesados y 0 peticiones de red
    expect(
      queryClient.getQueryCache().find({ queryKey: ['antenas-dataset'] }),
    ).toBeUndefined();
    expect(
      queryClient.getQueryCache().find({ queryKey: ['novedades-dataset'] }),
    ).toBeUndefined();
    expect(
      queryClient.getQueryCache().find({ queryKey: ['eliminaciones-dataset'] }),
    ).toBeUndefined();
    expect(
      queryClient.getQueryCache().find({ queryKey: ['unico-5g-dataset'] }),
    ).toBeUndefined();
    expect(
      queryClient
        .getQueryCache()
        .find({ queryKey: ['redes-muy-rurales-5g-dataset'] }),
    ).toBeUndefined();
    expect(
      queryClient.getQueryCache().find({ queryKey: ['unico-backhaul'] }),
    ).toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('prioriza datasets pesados ya presentes en caché sobre dataset-meta y muestra Sincronizando censo… solo cuando faltan ambos', async () => {
    // 1. Sin meta ni antenas-dataset -> Sincronizando censo…
    const emptyClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const loadingHtml = await renderAppHeaderWithClient(emptyClient, '/cnmc');
    expect(loadingHtml).toContain('Sincronizando censo…');
    expect(loadingHtml).not.toContain('estaciones registradas');

    // 2. Con ambos sembrados -> prevalece el dataset pasivo cacheado
    const mixedClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    mixedClient.setQueryData(DATASET_META_QUERY_KEY, makeSampleMeta());
    const cachedAntenas: AntenasDataset = {
      updatedAt: '2026-11-30T10:00:00Z',
      sourceUrl: 'https://geoportal.minetur.gob.es',
      total: 1,
      crawlStats: {
        requestsCount: 1,
        durationSeconds: 1,
        gridBoxesVisited: 1,
        subdividedBoxes: 0,
        zoomParam: 11,
        delaySeconds: 0,
      },
      operators: {
        movistar: { key: 'movistar', name: 'Movistar', count: 1, legalEntities: [] },
        orange: { key: 'orange', name: 'Orange', count: 0, legalEntities: [] },
        vodafone: { key: 'vodafone', name: 'Vodafone', count: 0, legalEntities: [] },
        digi: { key: 'digi', name: 'DIGI', count: 0, legalEntities: [] },
        otros: { key: 'otros', name: 'Otros', count: 0, legalEntities: [] },
      },
      provinces: [],
      antenas: [],
    };
    const cachedNovedades: NovedadesDataset = {
      updatedAt: '2026-11-30T10:00:00Z',
      scanId: 'scan-cached-override',
      previousScanAt: '2026-11-29T10:00:00Z',
      total: 1,
      antenasNuevas: 1,
      frecuenciasNuevas: 0,
      novedades: [
        {
          id: 'nov-override-1',
          tipo: 'antena',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          codigo: '2800001',
          antennaId: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'MADRID',
          scannedAt: '2026-11-30T10:00:00Z',
          fecha: '30/11/2026 11:00:00',
        },
      ],
    };
    mixedClient.setQueryData(['antenas-dataset'], cachedAntenas);
    mixedClient.setQueryData(['novedades-dataset'], cachedNovedades);

    const mixedHtml = await renderAppHeaderWithClient(mixedClient, '/');
    expect(mixedHtml).toContain('1 estación registrada');
    expect(mixedHtml).toContain('>1<');
    expect(mixedHtml).not.toContain('>128<');
    expect(mixedHtml).toContain('id="nav-tab-grandes-subvenciones"');
    expect(mixedHtml).not.toContain('9.291');

    // Las 3 subvenciones mantienen precedencia de caché pasiva sobre meta.json en AppHeader.tsx
    const appHeaderSrc = await readDiskTextFile('../components/ui/AppHeader.tsx');
    expect(appHeaderSrc).toContain(
      'const unicoCount = cachedUnico?.total ?? datasetMeta?.unico5g.total ?? 0;',
    );
    expect(appHeaderSrc).toContain(
      'cachedRmr?.total ?? datasetMeta?.redesMuyRurales5g?.total ?? 0;',
    );
    expect(appHeaderSrc).toContain(
      'cachedBackhaul?.total ?? datasetMeta?.unicoBackhaul?.total ?? 0;',
    );
  });
});

describe('Paquete F — EliminacionesView & NovedadesView en frío (sin antenas-dataset) + stillExistsInCensus 3 niveles', () => {
  it('parsea stillExistsInCensus en public/data/eliminaciones.json y en bloques live-chunk rechazando tipos no booleanos', async () => {
    const rawDiskElim = JSON.parse(
      await readDiskTextFile('../../public/data/eliminaciones.json'),
    ) as unknown;
    const parsedDisk = parseCustomEliminacionesJson(rawDiskElim);
    const trueCount = parsedDisk.eliminaciones.filter(
      (r) => r.stillExistsInCensus === true,
    ).length;
    const falseCount = parsedDisk.eliminaciones.filter(
      (r) => r.stillExistsInCensus === false,
    ).length;
    expect(trueCount).toBeGreaterThan(0);
    expect(falseCount).toBeGreaterThan(0);
    expect(trueCount + falseCount).toBe(parsedDisk.eliminaciones.length);

    // Rechaza stillExistsInCensus no booleano en JSON estático
    expect(() =>
      parseCustomEliminacionesJson({
        updatedAt: '2026-11-29T23:49:28Z',
        scanId: 'scan-bad',
        previousScanAt: null,
        total: 1,
        antenasEliminadas: 1,
        frecuenciasEliminadas: 0,
        eliminaciones: [
          {
            id: 'bad-1',
            tipo: 'antena',
            op: 'orange',
            opRaw: 'ORANGE',
            codigo: 'BAD1',
            antennaId: 'ORANGE - BAD1',
            codigoBanda: '',
            frecuencia: '',
            ubicacion: 'MADRID',
            scannedAt: '2026-11-29T23:49:28Z',
            fecha: '30/11/2026 00:49:28',
            stillExistsInCensus: 'yes',
          },
        ],
      }),
    ).toThrow(/Registro incompleto/i);

    // Preserva stillExistsInCensus (true/false) en parseLiveScanDeltaChunk y rechaza bloques con tipo inválido
    const validLiveChunk = parseLiveScanDeltaChunk({
      schemaVersion: 2,
      scanId: 'live-elim-1',
      seq: 1,
      chunkIndex: 0,
      isTail: true,
      updatedAt: '2026-11-30T10:00:00Z',
      recordNovedades: true,
      previousScanAt: '2026-11-29T23:49:28Z',
      newAntennas: [],
      bandPatches: [],
      novedades: [],
      eliminaciones: [
        {
          id: 'live-e1',
          tipo: 'antena',
          op: 'vodafone',
          opRaw: 'VODAFONE',
          codigo: 'VF99',
          antennaId: 'VODAFONE - VF99',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'BILBAO',
          scannedAt: '2026-11-30T10:00:00Z',
          fecha: '30/11/2026 11:00:00',
          stillExistsInCensus: true,
        },
        {
          id: 'live-e2',
          tipo: 'antena',
          op: 'vodafone',
          opRaw: 'VODAFONE',
          codigo: 'VF100',
          antennaId: 'VODAFONE - VF100',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'BILBAO',
          scannedAt: '2026-11-30T10:00:00Z',
          fecha: '30/11/2026 11:00:00',
          stillExistsInCensus: false,
        },
      ],
    });
    expect(validLiveChunk?.eliminaciones).toHaveLength(2);
    expect(validLiveChunk?.eliminaciones?.[0].stillExistsInCensus).toBe(true);
    expect(validLiveChunk?.eliminaciones?.[1].stillExistsInCensus).toBe(false);

    const invalidLiveChunk = parseLiveScanDeltaChunk({
      schemaVersion: 2,
      scanId: 'live-elim-bad',
      seq: 1,
      chunkIndex: 0,
      isTail: true,
      updatedAt: '2026-11-30T10:00:00Z',
      recordNovedades: true,
      previousScanAt: '2026-11-29T23:49:28Z',
      newAntennas: [],
      bandPatches: [],
      novedades: [],
      eliminaciones: [
        {
          id: 'live-bad',
          tipo: 'antena',
          op: 'vodafone',
          opRaw: 'VODAFONE',
          codigo: 'VF_BAD',
          antennaId: 'VODAFONE - VF_BAD',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'BILBAO',
          scannedAt: '2026-11-30T10:00:00Z',
          fecha: '30/11/2026 11:00:00',
          stillExistsInCensus: 'not-a-bool',
        },
      ],
    });
    expect(invalidLiveChunk).toBeNull();
  });

  it('EliminacionesView en carga fría (0 antenas-dataset) usa stillExistsInCensus precalculado y aplica override de liveDelta (newAntennas y removedAntennaIds)', async () => {
    const eliminacionesDataset: EliminacionesDataset = {
      updatedAt: '2026-11-29T23:49:28Z',
      scanId: 'scan-cold-1',
      previousScanAt: '2026-11-28T23:49:28Z',
      isBaselineScan: false,
      total: 5,
      antenasEliminadas: 5,
      frecuenciasEliminadas: 0,
      eliminaciones: [
        {
          id: 'row-pre-true',
          tipo: 'antena',
          op: 'movistar',
          opRaw: 'TELEFONICA',
          codigo: 'PRE_TRUE',
          antennaId: 'TELEFONICA - PRE_TRUE',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'MADRID',
          lat: 40.41,
          lon: -3.7,
          scanId: 'scan-cold-1',
          scannedAt: '2026-11-29T23:49:28Z',
          fecha: '30/11/2026 00:49:28',
          stillExistsInCensus: true,
        },
        {
          id: 'row-pre-false-coords',
          tipo: 'antena',
          op: 'orange',
          opRaw: 'ORANGE',
          codigo: 'PRE_FALSE_COORDS',
          antennaId: 'ORANGE - PRE_FALSE_COORDS',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'SEVILLA',
          lat: 37.3886,
          lon: -5.9823,
          scanId: 'scan-cold-1',
          scannedAt: '2026-11-29T23:49:28Z',
          fecha: '30/11/2026 00:49:28',
          stillExistsInCensus: false,
        },
        {
          id: 'row-pre-false-nocoords',
          tipo: 'antena',
          op: 'vodafone',
          opRaw: 'VODAFONE',
          codigo: 'PRE_FALSE_STATIC',
          antennaId: 'VODAFONE - PRE_FALSE_STATIC',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'LUGO',
          scanId: 'scan-cold-1',
          scannedAt: '2026-11-29T23:49:28Z',
          fecha: '30/11/2026 00:49:28',
          stillExistsInCensus: false,
        },
        {
          id: 'row-revived-live',
          tipo: 'antena',
          op: 'digi',
          opRaw: 'DIGI',
          codigo: 'REVIVED_LIVE',
          antennaId: 'DIGI - REVIVED_LIVE',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'BARCELONA',
          lat: 41.3851,
          lon: 2.1734,
          scanId: 'scan-cold-1',
          scannedAt: '2026-11-29T23:49:28Z',
          fecha: '30/11/2026 00:49:28',
          stillExistsInCensus: false,
        },
        {
          id: 'row-removed-live',
          tipo: 'antena',
          op: 'movistar',
          opRaw: 'TELEFONICA',
          codigo: 'REMOVED_LIVE',
          antennaId: 'TELEFONICA - REMOVED_LIVE',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'MALAGA',
          lat: 36.7213,
          lon: -4.4214,
          scanId: 'scan-cold-1',
          scannedAt: '2026-11-29T23:49:28Z',
          fecha: '30/11/2026 00:49:28',
          stillExistsInCensus: true,
        },
      ],
    };

    const liveStatus: ScanStatusPayload = {
      schemaVersion: 2,
      state: 'running',
      scanId: 'live-scan-elim-99',
      trigger: 'schedule',
      recordNovedades: true,
      part: '1/2',
      phase: 'censo',
      startedAt: '2026-11-30T10:00:00Z',
      updatedAt: '2026-11-30T10:05:00Z',
      censusBoxesVisited: 100,
      estimatedCensusBoxes: 239,
      discoveredAntennas: 61170,
      scannedAntennas: 1000,
      totalAntennas: 61170,
      percent: 10,
      deltaSeq: 1,
      chunkCount: 0,
    };

    const liveDelta = accumulateLiveDeltaChunks(
      [
        {
          schemaVersion: 2,
          scanId: 'live-scan-elim-99',
          seq: 1,
          chunkIndex: 0,
          isTail: true,
          updatedAt: '2026-11-30T10:05:00Z',
          recordNovedades: true,
          previousScanAt: '2026-11-29T23:49:28Z',
          newAntennas: [
            {
              id: 'DIGI - MERGED_HOST',
              gid: 'HOST_GID',
              mergedGids: ['REVIVED_LIVE'],
              op: 'digi',
              opRaw: 'DIGI',
              lat: 41.3851,
              lon: 2.1734,
              dir: 'GRAN VIA',
              mun: 'BARCELONA',
              prov: 'BARCELONA',
            },
          ],
          bandPatches: [],
          novedades: [],
          removedAntennaIds: ['TELEFONICA - REMOVED_LIVE'],
          eliminaciones: [],
        },
      ],
      'live-scan-elim-99',
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    // Intencionadamente SIN ['antenas-dataset'] en caché
    queryClient.setQueryData(DATASET_META_QUERY_KEY, makeSampleMeta());
    queryClient.setQueryData(['eliminaciones-dataset'], eliminacionesDataset);
    queryClient.setQueryData(['scan-status'], liveStatus);
    queryClient.setQueryData(
      ['live-scan-delta', 'live-scan-elim-99', 1, 0, ''],
      liveDelta,
    );

    const root = createRootRoute({ component: Outlet });
    const mapRoute = createRoute({
      getParentRoute: () => root,
      path: '/',
      component: () => createElement('div', null, 'Mapa'),
    });
    const elimRoute = createRoute({
      getParentRoute: () => root,
      path: '/eliminaciones',
      validateSearch: validateEliminacionesSearch,
      component: EliminacionesView,
    });
    const router = createRouter({
      routeTree: root.addChildren([mapRoute, elimRoute]),
      history: createMemoryHistory({ initialEntries: ['/eliminaciones'] }),
    });
    await router.load();

    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(RouterProvider, { router }),
      ),
    );

    // 1. Precomputed stillExistsInCensus=true -> enlace directo gid=PRE_TRUE
    expect(html).toContain('gid=PRE_TRUE');
    // 2. Precomputed stillExistsInCensus=false + coords -> enlace de coordenadas sin gid=PRE_FALSE_COORDS
    expect(html).not.toContain('gid=PRE_FALSE_COORDS');
    expect(html).toContain('lat=37.3886');
    expect(html).toContain('lon=-5.9823');
    // 3. Precomputed stillExistsInCensus=false sin coords -> span estático
    expect(html).toContain(
      '<span class="eliminaciones-code-static mono" title="Antena retirada de MINETUR">PRE_FALSE_STATIC</span>',
    );
    // 4. liveDelta.newAntennas (por mergedGids) sobreescribe false -> true (gid=REVIVED_LIVE)
    expect(html).toContain('gid=REVIVED_LIVE');
    // 5. liveDelta.removedAntennaIds sobreescribe true -> false (coords link sin gid=REMOVED_LIVE)
    expect(html).not.toContain('gid=REMOVED_LIVE');
    expect(html).toContain('lat=36.7213');
    expect(html).toContain('lon=-4.4214');
    // 6. Cero creación de query ['antenas-dataset']
    expect(
      queryClient.getQueryCache().find({ queryKey: ['antenas-dataset'] }),
    ).toBeUndefined();
  });

  it('NovedadesView en carga fría (0 antenas-dataset) no crea ni suscribe a ["antenas-dataset"]', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(DATASET_META_QUERY_KEY, makeSampleMeta());
    queryClient.setQueryData(['novedades-dataset'], {
      updatedAt: '2026-11-29T23:49:28Z',
      scanId: 'scan-nov-cold',
      previousScanAt: '2026-11-28T23:49:28Z',
      isBaselineScan: false,
      total: 0,
      antenasNuevas: 0,
      frecuenciasNuevas: 0,
      novedades: [],
    } satisfies NovedadesDataset);
    queryClient.setQueryData(['scan-status'], null);

    const root = createRootRoute({ component: Outlet });
    const novRoute = createRoute({
      getParentRoute: () => root,
      path: '/novedades',
      validateSearch: validateNovedadesSearch,
      component: NovedadesView,
    });
    const router = createRouter({
      routeTree: root.addChildren([novRoute]),
      history: createMemoryHistory({ initialEntries: ['/novedades'] }),
    });
    await router.load();

    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(RouterProvider, { router }),
      ),
    );
    expect(html).toContain('Novedades');
    expect(
      queryClient.getQueryCache().find({ queryKey: ['antenas-dataset'] }),
    ).toBeUndefined();
  });
});

describe('Paquete F — useLiveScanDelta: polling desactivado, diferimiento completed y purga deltaSeq', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('shouldFetchLiveScanDelta difiere escaneos completed sin referenceUpdatedAt, omite si ref >= completed y respeta isBaselineScan', () => {
    const baseRunning: ScanStatusPayload = {
      schemaVersion: 2,
      state: 'running',
      scanId: 'scan-live-1',
      trigger: 'schedule',
      recordNovedades: true,
      part: '1/2',
      phase: 'frecuencias',
      startedAt: '2026-11-30T00:05:00Z',
      updatedAt: '2026-11-30T01:00:00Z',
      censusBoxesVisited: 239,
      estimatedCensusBoxes: 239,
      discoveredAntennas: 61170,
      scannedAntennas: 20000,
      totalAntennas: 61170,
      percent: 50,
      deltaSeq: 5,
      chunkCount: 2,
    };

    // running / handoff nunca difieren aunque referenceUpdatedAt sea null
    expect(
      shouldFetchLiveScanDelta(baseRunning, { referenceUpdatedAt: null }),
    ).toBe(true);
    expect(
      shouldFetchLiveScanDelta(
        { ...baseRunning, state: 'handoff' },
        { referenceUpdatedAt: null },
      ),
    ).toBe(true);
    // Sin deltaSeq > 0 o sin status -> false
    expect(shouldFetchLiveScanDelta(null)).toBe(false);
    expect(shouldFetchLiveScanDelta({ ...baseRunning, deltaSeq: 0 })).toBe(
      false,
    );

    const completedStatus: ScanStatusPayload = {
      ...baseRunning,
      state: 'completed',
      percent: 100,
      completedDatasetUpdatedAt: '2026-11-30T02:00:00Z',
    };

    // 1. referenceUpdatedAt === null (dataset aún cargando) -> difiere (false)
    expect(
      shouldFetchLiveScanDelta(completedStatus, { referenceUpdatedAt: null }),
    ).toBe(false);
    // 2. ref >= completed (igual o posterior) -> ya cubierto por JSON estático (false)
    expect(
      shouldFetchLiveScanDelta(completedStatus, {
        referenceUpdatedAt: '2026-11-30T02:00:00Z',
      }),
    ).toBe(false);
    expect(
      shouldFetchLiveScanDelta(completedStatus, {
        referenceUpdatedAt: '2026-11-30T03:00:00Z',
      }),
    ).toBe(false);
    // 3. ref < completed -> GitHub Pages aún detrás, sí descarga delta (true)
    expect(
      shouldFetchLiveScanDelta(completedStatus, {
        referenceUpdatedAt: '2026-11-29T23:49:28Z',
      }),
    ).toBe(true);
    // 4. isBaselineScan=true + recordNovedades=true -> sí descarga para mostrar novedades sobre línea base
    expect(
      shouldFetchLiveScanDelta(completedStatus, {
        referenceUpdatedAt: '2026-11-30T02:00:00Z',
        isBaselineScan: true,
      }),
    ).toBe(true);
    // 5. isBaselineScan=true + recordNovedades=false -> no hay novedades que aplicar (false)
    expect(
      shouldFetchLiveScanDelta(
        { ...completedStatus, recordNovedades: false },
        {
          referenceUpdatedAt: '2026-11-30T02:00:00Z',
          isBaselineScan: true,
        },
      ),
    ).toBe(false);
    // 6. Llamada heredada sin referenceUpdatedAt -> true
    expect(shouldFetchLiveScanDelta(completedStatus)).toBe(true);
  });

  it('useLiveScanDelta({ enabled: false }) realiza 0 peticiones fetch y 0 lecturas localStorage pero devuelve deltas pre-cacheados', () => {
    const fetchSpy = vi.fn();
    const getItemSpy = vi.fn().mockReturnValue(null);
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal('window', {
      localStorage: { getItem: getItemSpy, setItem: vi.fn() },
    });

    const captured: Array<LiveScanMergedDelta | null> = [];
    function PassiveDeltaConsumer({
      refUpdatedAt,
    }: {
      refUpdatedAt: string | null;
    }) {
      const delta = useLiveScanDelta({
        enabled: false,
        referenceUpdatedAt: refUpdatedAt,
      });
      captured.push(delta);
      return createElement('span', null, delta ? delta.scanId : 'none');
    }

    // 1. Caché vacía -> devuelve null con 0 fetch y 0 localStorage
    const emptyClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const html1 = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: emptyClient },
        createElement(PassiveDeltaConsumer, { refUpdatedAt: null }),
      ),
    );
    expect(html1).toBe('<span>none</span>');
    expect(captured[0]).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(getItemSpy).not.toHaveBeenCalled();

    // 2. Caché con scan-status running + live-scan-delta -> devuelve el delta con 0 fetch y 0 localStorage
    const seededClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const cachedDelta = accumulateLiveDeltaChunks(
      [
        {
          schemaVersion: 2,
          scanId: 'passive-scan-42',
          seq: 3,
          chunkIndex: 0,
          isTail: true,
          updatedAt: '2026-11-30T11:00:00Z',
          recordNovedades: true,
          previousScanAt: '2026-11-29T23:49:28Z',
          newAntennas: [],
          bandPatches: [],
          novedades: [],
        },
      ],
      'passive-scan-42',
    );
    seededClient.setQueryData(['scan-status'], {
      schemaVersion: 2,
      state: 'running',
      scanId: 'passive-scan-42',
      trigger: 'schedule',
      recordNovedades: true,
      part: '1/2',
      phase: 'frecuencias',
      startedAt: '2026-11-30T10:00:00Z',
      updatedAt: '2026-11-30T11:00:00Z',
      censusBoxesVisited: 239,
      estimatedCensusBoxes: 239,
      discoveredAntennas: 61170,
      scannedAntennas: 10000,
      totalAntennas: 61170,
      percent: 25,
      deltaSeq: 3,
      chunkCount: 1,
    } satisfies ScanStatusPayload);
    seededClient.setQueryData(
      ['live-scan-delta', 'passive-scan-42', 3, 1, ''],
      cachedDelta,
    );

    const html2 = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: seededClient },
        createElement(PassiveDeltaConsumer, {
          refUpdatedAt: '2026-11-29T23:49:28Z',
        }),
      ),
    );
    expect(html2).toBe('<span>passive-scan-42</span>');
    expect(captured[1]).toBe(cachedDelta);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(getItemSpy).not.toHaveBeenCalled();
  });

  it('purgeObsoleteLiveScanDeltaQueries elimina claves deltaSeq antiguas reteniendo <= 1 clave activa y preserva queries no relacionadas', () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const mkDelta = (scanId: string, seq: number) =>
      accumulateLiveDeltaChunks(
        [
          {
            schemaVersion: 2,
            scanId,
            seq,
            chunkIndex: 0,
            isTail: true,
            updatedAt: '2026-11-30T11:00:00Z',
            recordNovedades: true,
            previousScanAt: null,
            newAntennas: [],
            bandPatches: [],
            novedades: [],
          },
        ],
        scanId,
      );

    queryClient.setQueryData(DATASET_META_QUERY_KEY, makeSampleMeta());
    queryClient.setQueryData(['scan-status'], null);
    queryClient.setQueryData(['live-scan-delta', 'scan-a', 1, 0, ''], mkDelta('scan-a', 1));
    queryClient.setQueryData(['live-scan-delta', 'scan-a', 2, 1, ''], mkDelta('scan-a', 2));
    queryClient.setQueryData(['live-scan-delta', 'scan-a', 3, 1, ''], mkDelta('scan-a', 3));

    // Avance a seq=3: purga seq=1 y seq=2 reteniendo únicamente seq=3
    purgeObsoleteLiveScanDeltaQueries(queryClient, {
      hasLiveStream: true,
      scanId: 'scan-a',
      deltaSeq: 3,
      chunkCount: 1,
      completedDatasetUpdatedAt: '',
    });

    const remainingLiveKeys = queryClient
      .getQueryCache()
      .findAll({ queryKey: ['live-scan-delta'] })
      .map((q) => q.queryKey);
    expect(remainingLiveKeys).toEqual([['live-scan-delta', 'scan-a', 3, 1, '']]);
    expect(queryClient.getQueryData(DATASET_META_QUERY_KEY)).toBeDefined();
    expect(
      queryClient.getQueryCache().find({ queryKey: ['scan-status'] }),
    ).toBeDefined();

    // Escaneo completado cubierto por el dataset estático (hasLiveStream=false): purga también seq=3
    purgeObsoleteLiveScanDeltaQueries(queryClient, {
      hasLiveStream: false,
      scanId: 'scan-a',
      deltaSeq: 3,
      chunkCount: 1,
      completedDatasetUpdatedAt: '2026-11-30T11:05:00Z',
    });

    const afterDoneKeys = queryClient
      .getQueryCache()
      .findAll({ queryKey: ['live-scan-delta'] });
    expect(afterDoneKeys).toHaveLength(0);
    expect(queryClient.getQueryData(DATASET_META_QUERY_KEY)).toBeDefined();
  });

  it('shouldPurgeObsoleteLiveScanDeltas retiene deltaSeq=1 mientras deltaSeq=2 está en vuelo con placeholderData o falla y lo purga al resolver deltaSeq=2', async () => {
    const mkDelta = (scanId: string, seq: number): LiveScanMergedDelta =>
      accumulateLiveDeltaChunks(
        [
          {
            schemaVersion: 2,
            scanId,
            seq,
            chunkIndex: 0,
            isTail: true,
            updatedAt: `2026-11-30T11:0${seq}:00Z`,
            recordNovedades: true,
            previousScanAt: null,
            newAntennas: [],
            bandPatches: [],
            novedades: [],
          },
        ],
        scanId,
      );

    const createDeferred = <T,>() => {
      let resolve!: (value: T) => void;
      let reject!: (reason?: unknown) => void;
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    };

    const waitForObserverState = (
      observer: QueryObserver<LiveScanMergedDelta, Error>,
      predicate: (
        result: QueryObserverResult<LiveScanMergedDelta, Error>,
      ) => boolean,
    ): Promise<QueryObserverResult<LiveScanMergedDelta, Error>> => {
      const current = observer.getCurrentResult();
      if (predicate(current)) {
        return Promise.resolve(current);
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          unsubscribe();
          reject(new Error('Timeout esperando estado esperado de QueryObserver'));
        }, 2000);
        const unsubscribe = observer.subscribe((result) => {
          if (predicate(result)) {
            clearTimeout(timer);
            unsubscribe();
            resolve(result);
          }
        });
      });
    };

    const attachPurgeEffectMirror = (
      queryClient: QueryClient,
      observer: QueryObserver<LiveScanMergedDelta, Error>,
      getState: () => {
        enabled: boolean;
        isDeferredPendingReference: boolean;
        hasLiveStream: boolean;
        statusPresent: boolean;
        scanId: string;
        deltaSeq: number;
        chunkCount: number;
        completedDatasetUpdatedAt: string;
      },
    ) => {
      let prevDeps: readonly unknown[] | null = null;
      let purgeCalls = 0;

      const runSync = (
        result: QueryObserverResult<LiveScanMergedDelta, Error>,
      ): boolean => {
        const st = getState();
        const shouldPurge = shouldPurgeObsoleteLiveScanDeltas({
          enabled: st.enabled,
          isDeferredPendingReference: st.isDeferredPendingReference,
          hasLiveStream: st.hasLiveStream,
          statusPresent: st.statusPresent,
          isDeltaSuccess: result.isSuccess,
          isDeltaPlaceholderData: result.isPlaceholderData,
          hasDeltaData: result.data !== undefined,
        });
        const deps = [
          shouldPurge,
          st.hasLiveStream,
          st.scanId,
          st.deltaSeq,
          st.chunkCount,
          st.completedDatasetUpdatedAt,
        ] as const;
        const depsChanged =
          prevDeps === null ||
          deps.some((dep, idx) => !Object.is(dep, prevDeps?.[idx]));
        prevDeps = deps;

        if (depsChanged && shouldPurge) {
          purgeCalls += 1;
          purgeObsoleteLiveScanDeltaQueries(queryClient, {
            hasLiveStream: st.hasLiveStream,
            scanId: st.scanId,
            deltaSeq: st.deltaSeq,
            chunkCount: st.chunkCount,
            completedDatasetUpdatedAt: st.completedDatasetUpdatedAt,
          });
        }
        return shouldPurge;
      };

      const unsubscribe = observer.subscribe((result) => {
        runSync(result);
      });

      return {
        syncNow: () => runSync(observer.getCurrentResult()),
        getPurgeCalls: () => purgeCalls,
        unsubscribe,
      };
    };

    // Comprobaciones puras de borde de shouldPurgeObsoleteLiveScanDeltas
    expect(
      shouldPurgeObsoleteLiveScanDeltas({
        enabled: false,
        isDeferredPendingReference: false,
        hasLiveStream: true,
        statusPresent: true,
        isDeltaSuccess: true,
        isDeltaPlaceholderData: false,
        hasDeltaData: true,
      }),
    ).toBe(false);
    expect(
      shouldPurgeObsoleteLiveScanDeltas({
        enabled: true,
        isDeferredPendingReference: true,
        hasLiveStream: false,
        statusPresent: true,
        isDeltaSuccess: false,
        isDeltaPlaceholderData: false,
        hasDeltaData: false,
      }),
    ).toBe(false);
    expect(
      shouldPurgeObsoleteLiveScanDeltas({
        enabled: true,
        isDeferredPendingReference: false,
        hasLiveStream: false,
        statusPresent: false,
        isDeltaSuccess: false,
        isDeltaPlaceholderData: false,
        hasDeltaData: false,
      }),
    ).toBe(false);
    expect(
      shouldPurgeObsoleteLiveScanDeltas({
        enabled: true,
        isDeferredPendingReference: false,
        hasLiveStream: false,
        statusPresent: true,
        isDeltaSuccess: false,
        isDeltaPlaceholderData: false,
        hasDeltaData: false,
      }),
    ).toBe(true);
    expect(
      shouldPurgeObsoleteLiveScanDeltas({
        enabled: true,
        isDeferredPendingReference: false,
        hasLiveStream: true,
        statusPresent: true,
        isDeltaSuccess: true,
        isDeltaPlaceholderData: false,
        hasDeltaData: false,
      }),
    ).toBe(false);

    // Escenario A: transición real seq=1 resuelto -> seq=2 en vuelo (isPlaceholderData: true) -> seq=2 resuelto (isPlaceholderData: false)
    {
      const scanId = 'scan-live-placeholder';
      const delta1 = mkDelta(scanId, 1);
      const delta2 = mkDelta(scanId, 2);
      const seq1Deferred = createDeferred<LiveScanMergedDelta>();
      const seq2Deferred = createDeferred<LiveScanMergedDelta>();

      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      const activeState = {
        enabled: true,
        isDeferredPendingReference: false,
        hasLiveStream: true,
        statusPresent: true,
        scanId,
        deltaSeq: 1,
        chunkCount: 0,
        completedDatasetUpdatedAt: '',
      };
      const buildOptions = (
        deltaSeq: number,
        chunkCount: number,
        queryFn: () => Promise<LiveScanMergedDelta>,
      ) => ({
        queryKey: [
          'live-scan-delta',
          scanId,
          deltaSeq,
          chunkCount,
          '',
        ] as const,
        queryFn,
        staleTime: Infinity,
        gcTime: 10 * 60 * 1000,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        refetchOnMount: false,
        retry: false,
        placeholderData: (previousData: LiveScanMergedDelta | undefined) =>
          previousData?.scanId === scanId ? previousData : undefined,
      });

      const observer = new QueryObserver<LiveScanMergedDelta, Error>(
        queryClient,
        buildOptions(1, 0, () => seq1Deferred.promise),
      );
      const effect = attachPurgeEffectMirror(
        queryClient,
        observer,
        () => activeState,
      );

      try {
        // Mientras seq=1 aún está pendiente, no purga
        expect(effect.syncNow()).toBe(false);
        expect(effect.getPurgeCalls()).toBe(0);

        // 1. seq=1 resuelve (isSuccess: true, isPlaceholderData: false): shouldPurge es true y seq=1 permanece en QueryCache
        seq1Deferred.resolve(delta1);
        const res1 = await waitForObserverState(
          observer,
          (r) => r.isSuccess && !r.isPlaceholderData && r.data?.deltaSeq === 1,
        );
        expect(res1.isSuccess).toBe(true);
        expect(res1.isPlaceholderData).toBe(false);
        expect(res1.data?.deltaSeq).toBe(1);
        expect(effect.syncNow()).toBe(true);
        expect(effect.getPurgeCalls()).toBe(1);
        expect(
          queryClient.getQueryData(['live-scan-delta', scanId, 1, 0, '']),
        ).toBe(delta1);

        // 2. seq=2 entra EN VUELO con placeholderData (isSuccess: true, isPlaceholderData: true, data.deltaSeq === 1)
        activeState.deltaSeq = 2;
        activeState.chunkCount = 1;
        observer.setOptions(buildOptions(2, 1, () => seq2Deferred.promise));
        const res2Pending = observer.getCurrentResult();
        expect(res2Pending.isSuccess).toBe(true);
        expect(res2Pending.isPlaceholderData).toBe(true);
        expect(res2Pending.isFetching).toBe(true);
        expect(res2Pending.data?.deltaSeq).toBe(1);
        expect(effect.syncNow()).toBe(false);
        // NO evicciona prematuramente seq=1 mientras seq=2 sigue descargando
        expect(effect.getPurgeCalls()).toBe(1);
        expect(
          queryClient.getQueryData(['live-scan-delta', scanId, 1, 0, '']),
        ).toBe(delta1);

        // 4. seq=2 resuelve (isSuccess: true, isPlaceholderData: false, data.deltaSeq === 2)
        seq2Deferred.resolve(delta2);
        const res2Resolved = await waitForObserverState(
          observer,
          (r) => r.isSuccess && !r.isPlaceholderData && r.data?.deltaSeq === 2,
        );
        expect(res2Resolved.isSuccess).toBe(true);
        expect(res2Resolved.isPlaceholderData).toBe(false);
        expect(res2Resolved.data?.deltaSeq).toBe(2);
        expect(effect.syncNow()).toBe(true);
        expect(effect.getPurgeCalls()).toBe(2);

        // seq=1 ha sido purgado y queda estrictamente <= 1 entrada live-scan-delta (seq=2)
        expect(
          queryClient.getQueryData(['live-scan-delta', scanId, 1, 0, '']),
        ).toBeUndefined();
        expect(
          queryClient.getQueryData(['live-scan-delta', scanId, 2, 1, '']),
        ).toBe(delta2);
        const remainingKeys = queryClient
          .getQueryCache()
          .findAll({ queryKey: ['live-scan-delta'] })
          .map((q) => q.queryKey);
        expect(remainingKeys).toEqual([['live-scan-delta', scanId, 2, 1, '']]);
      } finally {
        effect.unsubscribe();
        observer.destroy();
        queryClient.clear();
      }
    }

    // Escenario B: si seq=2 falla/rechaza mientras está en vuelo, seq=1 se preserva íntegro en QueryCache hasta que seq=2 se recupere y resuelva
    {
      const scanId = 'scan-live-reject-recovery';
      const delta1 = mkDelta(scanId, 1);
      const delta2 = mkDelta(scanId, 2);
      const seq1Deferred = createDeferred<LiveScanMergedDelta>();
      const seq2RejectDeferred = createDeferred<LiveScanMergedDelta>();
      const seq2RecoverDeferred = createDeferred<LiveScanMergedDelta>();

      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      const activeState = {
        enabled: true,
        isDeferredPendingReference: false,
        hasLiveStream: true,
        statusPresent: true,
        scanId,
        deltaSeq: 1,
        chunkCount: 0,
        completedDatasetUpdatedAt: '',
      };
      const buildOptions = (
        deltaSeq: number,
        chunkCount: number,
        queryFn: () => Promise<LiveScanMergedDelta>,
      ) => ({
        queryKey: [
          'live-scan-delta',
          scanId,
          deltaSeq,
          chunkCount,
          '',
        ] as const,
        queryFn,
        staleTime: Infinity,
        gcTime: 10 * 60 * 1000,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        refetchOnMount: false,
        retry: false,
        placeholderData: (previousData: LiveScanMergedDelta | undefined) =>
          previousData?.scanId === scanId ? previousData : undefined,
      });

      const observer = new QueryObserver<LiveScanMergedDelta, Error>(
        queryClient,
        buildOptions(1, 0, () => seq1Deferred.promise),
      );
      const effect = attachPurgeEffectMirror(
        queryClient,
        observer,
        () => activeState,
      );

      try {
        // 1. seq=1 resuelto
        seq1Deferred.resolve(delta1);
        await waitForObserverState(
          observer,
          (r) => r.isSuccess && !r.isPlaceholderData && r.data?.deltaSeq === 1,
        );
        expect(effect.getPurgeCalls()).toBe(1);
        expect(
          queryClient.getQueryData(['live-scan-delta', scanId, 1, 0, '']),
        ).toBe(delta1);

        // 2. seq=2 en vuelo con placeholderData -> shouldPurge es false y seq=1 se conserva
        activeState.deltaSeq = 2;
        activeState.chunkCount = 1;
        observer.setOptions(
          buildOptions(2, 1, () => seq2RejectDeferred.promise),
        );
        const res2Pending = observer.getCurrentResult();
        expect(res2Pending.isSuccess).toBe(true);
        expect(res2Pending.isPlaceholderData).toBe(true);
        expect(res2Pending.data?.deltaSeq).toBe(1);
        expect(effect.syncNow()).toBe(false);
        expect(
          queryClient.getQueryData(['live-scan-delta', scanId, 1, 0, '']),
        ).toBe(delta1);

        // 3. seq=2 rechaza mientras está pendiente -> shouldPurge sigue en false y seq=1 NUNCA se pierde
        seq2RejectDeferred.reject(new Error('Fallo transitorio live-tail.json'));
        const res2Failed = await waitForObserverState(
          observer,
          (r) => r.isError && !r.isFetching,
        );
        expect(res2Failed.isError).toBe(true);
        expect(res2Failed.isSuccess).toBe(false);
        expect(effect.syncNow()).toBe(false);
        expect(effect.getPurgeCalls()).toBe(1);
        expect(
          queryClient.getQueryData(['live-scan-delta', scanId, 1, 0, '']),
        ).toBe(delta1);

        // 4. Al reintentar y resolver seq=2, shouldPurge pasa a true y evicciona seq=1 dejando solo seq=2
        observer.setOptions(
          buildOptions(2, 1, () => seq2RecoverDeferred.promise),
        );
        void observer.refetch();
        seq2RecoverDeferred.resolve(delta2);
        const res2Recovered = await waitForObserverState(
          observer,
          (r) => r.isSuccess && !r.isPlaceholderData && r.data?.deltaSeq === 2,
        );
        expect(res2Recovered.isSuccess).toBe(true);
        expect(res2Recovered.isPlaceholderData).toBe(false);
        expect(res2Recovered.data?.deltaSeq).toBe(2);
        expect(effect.syncNow()).toBe(true);
        expect(effect.getPurgeCalls()).toBe(2);
        expect(
          queryClient.getQueryData(['live-scan-delta', scanId, 1, 0, '']),
        ).toBeUndefined();
        expect(
          queryClient
            .getQueryCache()
            .findAll({ queryKey: ['live-scan-delta'] })
            .map((q) => q.queryKey),
        ).toEqual([['live-scan-delta', scanId, 2, 1, '']]);
      } finally {
        effect.unsubscribe();
        observer.destroy();
        queryClient.clear();
      }
    }
  });
});

describe('Paquete F — Límites estáticos del entry chunk, preloadError, Rolldown y preservación MapaView', () => {
  it('garantiza 0 imports pesados en AppHeader, WorkspaceProvider, router y micro-módulos puros; preserva MapaView, registerSW y vite:preloadError', async () => {
    const [
      appHeaderSrc,
      workspaceProviderSrc,
      routerSrc,
      mainSrc,
      viteConfigSrc,
      mapaViewSrc,
      novedadesViewSrc,
      eliminacionesViewSrc,
      scanProgressSrc,
      formattersSrc,
      provincesSrc,
      rfBandsSrc,
      validatorsSrc,
      datasetMetaSrc,
    ] = await Promise.all([
      readDiskTextFile('../components/ui/AppHeader.tsx'),
      readDiskTextFile('./WorkspaceProvider.tsx'),
      readDiskTextFile('../router.tsx'),
      readDiskTextFile('../main.tsx'),
      readDiskTextFile('../../vite.config.ts'),
      readDiskTextFile('../views/MapaView.tsx'),
      readDiskTextFile('../views/NovedadesView.tsx'),
      readDiskTextFile('../views/EliminacionesView.tsx'),
      readDiskTextFile('./useScanProgress.ts'),
      readDiskTextFile('../utils/formatters.ts'),
      readDiskTextFile('../utils/spanishProvinces.ts'),
      readDiskTextFile('../utils/rfBands.ts'),
      readDiskTextFile('../utils/routeSearchValidators.ts'),
      readDiskTextFile('./useDatasetMeta.ts'),
    ]);

    const heavyHookOrViewRe =
      /from\s+['"][^'"]*(?:useAntenasData|useNovedadesData|useEliminacionesData|useUnico5gData|useScanProgress|useCnmcData|cnmcApi|utils\/export|utils\/geo|maplibre-gl)['"]/;

    // 1. Entry shell (AppHeader, WorkspaceProvider, router) sin hooks pesados ni geo/export/maplibre
    expect(appHeaderSrc).not.toMatch(heavyHookOrViewRe);
    expect(workspaceProviderSrc).not.toMatch(heavyHookOrViewRe);
    expect(routerSrc).not.toMatch(heavyHookOrViewRe);
    expect(datasetMetaSrc).not.toMatch(heavyHookOrViewRe);

    // 2. router.tsx usa lazyRouteComponent en las 5 vistas y validadores puros
    for (const viewName of [
      'MapaView',
      'NovedadesView',
      'EliminacionesView',
      'Unico5gView',
      'CnmcView',
    ]) {
      expect(routerSrc).not.toMatch(
        new RegExp(`import\\s+[^\\n]*\\b${viewName}\\b[^\\n]*from`),
      );
      expect(routerSrc).toMatch(
        new RegExp(
          `lazyRouteComponent\\(\\s*\\(\\)\\s*=>\\s*import\\(['"]\\./views/${viewName}['"]\\)\\s*,\\s*['"]${viewName}['"]\\s*,?\\s*\\)`,
        ),
      );
    }
    expect(routerSrc).toContain('validateSearch: validateNovedadesSearch');
    expect(routerSrc).toContain('scrollRestoration: true');
    expect(validateUnico5gSearch({ fase: '1', band: 'N78' })).toEqual({
      fase: '1',
      band: 'N78',
    });

    // 3. Micro-módulos puros: 0 imports en formatters, solo ./formatters en spanishProvinces, solo ../types/antena en rfBands, 0 hooks en routeSearchValidators
    expect(formattersSrc).not.toMatch(/^\s*import\b/m);
    expect(provincesSrc).not.toMatch(heavyHookOrViewRe);
    expect(rfBandsSrc).not.toMatch(heavyHookOrViewRe);
    expect(validatorsSrc).not.toMatch(heavyHookOrViewRe);

    // 4. NovedadesView y EliminacionesView desacopladas de useAntenasData
    expect(novedadesViewSrc).not.toMatch(/useAntenasData/);
    expect(eliminacionesViewSrc).not.toMatch(/useAntenasData/);

    // 5. main.tsx preserva registerServiceWorker y añade guardia vite:preloadError con sessionStorage
    expect(mainSrc).toContain(
      "import { registerServiceWorker } from './utils/registerSW';",
    );
    expect(mainSrc).toContain('registerServiceWorker();');
    expect(mainSrc).toContain("window.addEventListener('vite:preloadError'");
    expect(mainSrc).toContain('redes-moviles-preload-reload:');
    expect(mainSrc).toContain('sessionStorage');
    expect(mainSrc).toContain('event.preventDefault()');
    expect(mainSrc).toContain('window.location.reload()');

    // 6. vite.config.ts migrado a rolldownOptions.output.codeSplitting.groups sin manualChunks
    expect(viteConfigSrc).toContain('rolldownOptions');
    expect(viteConfigSrc).toContain('codeSplitting');
    expect(viteConfigSrc).toContain('groups');
    expect(viteConfigSrc).not.toContain('rollupOptions');
    expect(viteConfigSrc).not.toContain('manualChunks');

    // 7. useInvalidateDatasetsOnScanCompletion invalida también ['dataset-meta'] y useLiveScanDelta conecta isDeltaPlaceholderData
    expect(scanProgressSrc).toMatch(
      /invalidateQueries\(\{\s*queryKey:\s*\['dataset-meta'\]\s*,?\s*\}\)/,
    );
    expect(scanProgressSrc).toContain(
      'isDeltaPlaceholderData: deltaQuery.isPlaceholderData',
    );

    // 8. Decisión #4: MapaView conserva intacta la pantalla de carga del censo nacional
    expect(mapaViewSrc).toContain('Cargando censo nacional de antenas móviles…');
  });

  it('omite descargas live y evita invalidaciones/refetch en escaneos completed con noChanges: true y mantiene useScanProgress desacoplado de useAntenasData', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const noChangesCompleted: ScanStatusPayload = {
      schemaVersion: 2,
      state: 'completed',
      scanId: 'scan-no-changes-99',
      trigger: 'workflow_dispatch',
      recordNovedades: true,
      part: '1/2',
      phase: 'frecuencias',
      startedAt: '2026-12-02T10:00:00Z',
      updatedAt: '2026-12-02T10:01:10Z',
      checkedAt: '2026-12-02T10:01:10Z',
      censusBoxesVisited: 196,
      estimatedCensusBoxes: 196,
      discoveredAntennas: 61203,
      scannedAntennas: 61203,
      totalAntennas: 61203,
      percent: 100,
      deltaSeq: 4,
      chunkCount: 1,
      scanMode: 'rapido',
      noChanges: true,
      completedDatasetUpdatedAt: '2026-12-01T23:24:46Z',
    };

    // 1. shouldFetchLiveScanDelta corta inmediatamente en completed + noChanges: true
    expect(shouldFetchLiveScanDelta(noChangesCompleted)).toBe(false);
    expect(
      shouldFetchLiveScanDelta(noChangesCompleted, {
        referenceUpdatedAt: null,
      }),
    ).toBe(false);
    expect(
      shouldFetchLiveScanDelta(noChangesCompleted, {
        referenceUpdatedAt: '2026-11-01T00:00:00Z',
      }),
    ).toBe(false);
    expect(
      shouldFetchLiveScanDelta(noChangesCompleted, {
        referenceUpdatedAt: '2026-12-01T23:24:46Z',
        isBaselineScan: true,
      }),
    ).toBe(false);
    // Con noChanges: false y referencia más antigua sí sigue descargando
    expect(
      shouldFetchLiveScanDelta(
        { ...noChangesCompleted, noChanges: false },
        { referenceUpdatedAt: '2026-11-01T00:00:00Z' },
      ),
    ).toBe(true);

    // 2. useLiveScanDelta devuelve null y hace 0 fetch cuando state==='completed' && noChanges===true
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    qc.setQueryData(['scan-status'], noChangesCompleted);
    const cachedDelta = accumulateLiveDeltaChunks(
      [
        {
          schemaVersion: 2,
          scanId: 'scan-no-changes-99',
          seq: 4,
          chunkIndex: 0,
          isTail: true,
          updatedAt: '2026-12-02T10:01:00Z',
          recordNovedades: true,
          previousScanAt: '2026-12-01T23:24:46Z',
          newAntennas: [],
          bandPatches: [],
          novedades: [],
        },
      ],
      'scan-no-changes-99',
      '2026-12-01T23:24:46Z',
    );
    qc.setQueryData(
      ['live-scan-delta', 'scan-no-changes-99', 4, 1, '2026-12-01T23:24:46Z'],
      cachedDelta,
    );
    const captured: Array<LiveScanMergedDelta | null> = [];
    function NoChangesDeltaProbe() {
      const d = useLiveScanDelta({ enabled: false, referenceUpdatedAt: null });
      captured.push(d);
      return createElement('span', null, d ? d.scanId : 'none');
    }
    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: qc },
        createElement(NoChangesDeltaProbe),
      ),
    );
    expect(html).toBe('<span>none</span>');
    expect(captured[0]).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();

    // 3. shouldInvalidateDatasetsOnScanCompletion omite invalidaciones con noChanges: true
    expect(
      shouldInvalidateDatasetsOnScanCompletion(
        'scan-no-changes-99',
        noChangesCompleted,
      ),
    ).toBe(false);
    expect(
      shouldInvalidateDatasetsOnScanCompletion('scan-no-changes-99', {
        ...noChangesCompleted,
        noChanges: false,
      }),
    ).toBe(true);
    expect(
      shouldInvalidateDatasetsOnScanCompletion('scan-no-changes-99', {
        state: 'completed',
        scanId: 'scan-no-changes-99',
      }),
    ).toBe(true);
    expect(
      shouldInvalidateDatasetsOnScanCompletion(
        'other-scan-id',
        { ...noChangesCompleted, noChanges: false },
      ),
    ).toBe(false);
    expect(
      shouldInvalidateDatasetsOnScanCompletion('scan-no-changes-99', {
        ...noChangesCompleted,
        state: 'running',
        noChanges: false,
      }),
    ).toBe(false);

    // 4. Guardias estáticas en useScanProgress.ts y rfBands.ts (sin circularidad con useAntenasData)
    const [scanProgressSrc, rfBandsSrc] = await Promise.all([
      readDiskTextFile('./useScanProgress.ts'),
      readDiskTextFile('../utils/rfBands.ts'),
    ]);
    expect(scanProgressSrc).not.toMatch(/from\s+['"][^'"]*useAntenasData['"]/);
    expect(scanProgressSrc).toContain("from '../utils/rfBands'");
    const rfBandsImports = Array.from(
      rfBandsSrc.matchAll(/from\s+['"]([^'"]+)['"]/g),
    ).map((m) => m[1]);
    expect(rfBandsImports).toEqual(['../types/antena']);
    expect(scanProgressSrc).toContain('if (!status.noChanges)');
    expect(scanProgressSrc).toContain('status?.noChanges');
    expect(scanProgressSrc).toMatch(
      /isDeferredPendingReference\s*=[\s\S]*?!status\.noChanges/,
    );
    vi.unstubAllGlobals();
  });
});

describe('Bloque 5B-UI — AppHeader lectura pasiva de ["scan-status"] en escaneos de 0 cambios', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('muestra "Sin cambios · Comprobado <fecha>" solo cuando ["scan-status"] está en completed+noChanges más reciente que antenas.updatedAt y preserva 0 imports de useScanProgress', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const meta = makeSampleMeta({
      antenas: {
        total: 61203,
        updatedAt: '2026-12-01T23:24:46Z',
      },
    });
    const expectedDatasetExactDate = formatDateTimeEs(meta.antenas.updatedAt);

    // 1. Sin ["scan-status"] en caché: sin línea "Sin cambios", sin crear query ['scan-status'] ni peticiones de red
    const absentClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    absentClient.setQueryData(DATASET_META_QUERY_KEY, meta);
    const absentHtml = await renderAppHeaderWithClient(absentClient, '/cnmc');
    expect(absentHtml).toContain(expectedDatasetExactDate);
    expect(absentHtml).not.toContain('Sin cambios');
    expect(absentHtml).not.toContain('Comprobado');
    expect(
      absentClient.getQueryCache().find({ queryKey: ['scan-status'] }),
    ).toBeUndefined();

    // 2. Con ["scan-status"] = null: tampoco muestra "Sin cambios"
    const nullStatusClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    nullStatusClient.setQueryData(DATASET_META_QUERY_KEY, meta);
    nullStatusClient.setQueryData(['scan-status'], null);
    const nullHtml = await renderAppHeaderWithClient(nullStatusClient, '/');
    expect(nullHtml).toContain(expectedDatasetExactDate);
    expect(nullHtml).not.toContain('Sin cambios');

    // 3. Con ["scan-status"] completed + noChanges: true y checkedAt más reciente: muestra la línea preservando la fecha real
    const checkedIso = '2026-12-02T10:15:00Z';
    const expectedCheckedDate = formatDateTimeEs(checkedIso);
    const noChangesStatus: ScanStatusPayload = {
      schemaVersion: 2,
      state: 'completed',
      scanId: 'scan-header-no-changes',
      trigger: 'workflow_dispatch',
      recordNovedades: true,
      part: '1/2',
      phase: 'frecuencias',
      startedAt: '2026-12-02T10:14:00Z',
      updatedAt: checkedIso,
      checkedAt: checkedIso,
      censusBoxesVisited: 196,
      estimatedCensusBoxes: 196,
      discoveredAntennas: 61203,
      scannedAntennas: 61203,
      totalAntennas: 61203,
      percent: 100,
      scanMode: 'rapido',
      noChanges: true,
      completedDatasetUpdatedAt: meta.antenas.updatedAt,
    };
    const checkedClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    checkedClient.setQueryData(DATASET_META_QUERY_KEY, meta);
    checkedClient.setQueryData(['scan-status'], noChangesStatus);
    const checkedHtml = await renderAppHeaderWithClient(
      checkedClient,
      '/novedades',
    );
    expect(checkedHtml).toContain(expectedDatasetExactDate);
    expect(checkedHtml).toContain(
      `Sin cambios · Comprobado ${expectedCheckedDate}`,
    );
    const copyBlockMatch = checkedHtml.match(
      /<div class="sections-dataset-copy">([\s\S]*?)<\/div>/,
    );
    expect(copyBlockMatch?.[1]).toContain(expectedDatasetExactDate);
    expect(copyBlockMatch?.[1]).toContain(
      `Sin cambios · Comprobado ${expectedCheckedDate}`,
    );

    // 4. Fallback a updatedAt cuando checkedAt viene omitido
    const fallbackIso = '2026-12-02T11:45:00Z';
    const fallbackClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    fallbackClient.setQueryData(DATASET_META_QUERY_KEY, meta);
    fallbackClient.setQueryData(['scan-status'], {
      ...noChangesStatus,
      checkedAt: undefined,
      updatedAt: fallbackIso,
    });
    const fallbackHtml = await renderAppHeaderWithClient(
      fallbackClient,
      '/eliminaciones',
    );
    expect(fallbackHtml).toContain(
      `Sin cambios · Comprobado ${formatDateTimeEs(fallbackIso)}`,
    );

    // 5. No muestra "Sin cambios" si checkedAt <= antenas.updatedAt, si noChanges: false, o si state !== 'completed'
    for (const ignoredStatus of [
      {
        ...noChangesStatus,
        checkedAt: '2026-12-01T23:24:46Z',
        updatedAt: '2026-12-01T23:24:46Z',
      },
      {
        ...noChangesStatus,
        checkedAt: '2026-12-01T20:00:00Z',
        updatedAt: '2026-12-01T20:00:00Z',
      },
      {
        ...noChangesStatus,
        noChanges: false,
      },
      {
        ...noChangesStatus,
        state: 'running' as const,
      },
    ]) {
      const qc = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      qc.setQueryData(DATASET_META_QUERY_KEY, meta);
      qc.setQueryData(['scan-status'], ignoredStatus);
      const html = await renderAppHeaderWithClient(qc, '/cnmc');
      expect(html).not.toContain('Sin cambios');
    }

    // 6. Guardia estática: AppHeader.tsx conserva 0 imports de useScanProgress y usa lectura pasiva
    const appHeaderSrc = await readDiskTextFile(
      '../components/ui/AppHeader.tsx',
    );
    expect(appHeaderSrc).not.toMatch(/useScanProgress/);
    expect(appHeaderSrc).toContain(
      "const SCAN_STATUS_QUERY_KEY = ['scan-status'] as const;",
    );
    expect(appHeaderSrc).toContain(
      'usePassiveQueryData<ScanStatusPayload | null>(',
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('oculta los badges obsoletos de Novedades/Eliminaciones en AppHeader mientras corre un escaneo nuevo sin novedades y refleja liveNovedadesCount/liveEliminacionesCount cuando existen', async () => {
    const meta = makeSampleMeta({
      novedades: {
        latestScanCount: 2,
        updatedAt: '2026-12-16T23:22:53Z',
      },
      eliminaciones: {
        latestScanCount: 3,
        updatedAt: '2026-12-17T00:16:05Z',
      },
    });

    const runningZero: ScanStatusPayload = {
      schemaVersion: 2,
      state: 'running',
      scanId: 'scan-live-header-1',
      trigger: 'workflow_dispatch',
      recordNovedades: true,
      part: '1/2',
      phase: 'frecuencias',
      startedAt: '2026-12-18T00:05:00Z',
      updatedAt: '2026-12-18T00:17:42Z',
      censusBoxesVisited: 196,
      estimatedCensusBoxes: 196,
      discoveredAntennas: 61225,
      scannedAntennas: 17885,
      totalAntennas: 61225,
      percent: 29.21,
      liveNovedadesCount: 0,
    };

    expect(
      resolveActiveScanLatestCount(undefined, 2, 'novedades', runningZero),
    ).toBe(0);
    expect(
      resolveActiveScanLatestCount(undefined, 3, 'eliminaciones', runningZero),
    ).toBe(0);
    expect(
      resolveActiveScanLatestCount(undefined, 2, 'novedades', {
        ...runningZero,
        liveNovedadesCount: 4,
      }),
    ).toBe(4);
    expect(
      resolveActiveScanLatestCount(undefined, 3, 'eliminaciones', {
        ...runningZero,
        liveEliminacionesCount: 1,
      }),
    ).toBe(1);
    expect(
      resolveActiveScanLatestCount(undefined, 2, 'novedades', {
        ...runningZero,
        recordNovedades: false,
      }),
    ).toBe(2);
    const completedNoChangesStatus: ScanStatusPayload = {
      ...runningZero,
      state: 'completed',
      noChanges: true,
    };
    expect(
      resolveActiveScanLatestCount(
        undefined,
        2,
        'novedades',
        completedNoChangesStatus,
      ),
    ).toBe(2);

    const zeroClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    zeroClient.setQueryData(DATASET_META_QUERY_KEY, meta);
    zeroClient.setQueryData(['scan-status'], runningZero);
    const zeroHtml = await renderAppHeaderWithClient(zeroClient, '/novedades');
    const zeroNovTab = zeroHtml.match(
      /<a[^>]*id="nav-tab-novedades"[^>]*>([\s\S]*?)<\/a>/,
    );
    const zeroElimTab = zeroHtml.match(
      /<a[^>]*id="nav-tab-eliminaciones"[^>]*>([\s\S]*?)<\/a>/,
    );
    expect(zeroNovTab?.[1]).not.toContain('nav-tab-badge');
    expect(zeroElimTab?.[1]).not.toContain('nav-tab-badge');

    const detectedClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    detectedClient.setQueryData(DATASET_META_QUERY_KEY, meta);
    detectedClient.setQueryData(['scan-status'], {
      ...runningZero,
      liveNovedadesCount: 5,
      liveEliminacionesCount: 1,
    });
    const detectedHtml = await renderAppHeaderWithClient(
      detectedClient,
      '/novedades',
    );
    const detectedNovTab = detectedHtml.match(
      /<a[^>]*id="nav-tab-novedades"[^>]*>([\s\S]*?)<\/a>/,
    );
    const detectedElimTab = detectedHtml.match(
      /<a[^>]*id="nav-tab-eliminaciones"[^>]*>([\s\S]*?)<\/a>/,
    );
    expect(detectedNovTab?.[1]).toMatch(
      /<span class="nav-tab-badge mono"[^>]*>5<\/span>/,
    );
    expect(detectedElimTab?.[1]).toMatch(
      /<span class="nav-tab-badge is-eliminaciones mono"[^>]*>1<\/span>/,
    );
  });
});


