import {
  QueryClient,
  QueryObserver,
  onlineManager,
} from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DATASET_META_QUERY_KEY,
  DATASET_META_STALE_TIME_MS,
  importDatasetMetaJson,
  isBrowserOffline,
  reconcileDatasetMetaVersions,
  resolveDatasetMetaFromQueryClient,
  subscribeDatasetMetaReconnectReconciliation,
  type DatasetMetaPayload,
} from '../hooks/useDatasetMeta';
import {
  DATASET_CACHE_NAME,
  buildVersionedDatasetCacheUrl,
  createDatasetAbortError,
  fetchJsonWithMetaCache,
  isDatasetCacheAvailable,
  resolveDatasetVersionFromMeta,
} from './datasetCache';

interface FakeCacheEntry {
  url: string;
  body: string;
  status: number;
}

function createInMemoryCacheStorage(options?: {
  throwOnOpen?: Error;
  throwOnPut?: Error;
  operations?: string[];
}) {
  const buckets = new Map<string, FakeCacheEntry[]>();
  const ops = options?.operations ?? [];

  function makeCache(bucketName: string): Cache {
    if (!buckets.has(bucketName)) {
      buckets.set(bucketName, []);
    }
    const getEntries = () => buckets.get(bucketName)!;

    return {
      async match(request: RequestInfo | URL) {
        const key = typeof request === 'string' ? request : request instanceof URL ? request.toString() : request.url;
        const found = getEntries().find((e) => e.url === key);
        if (!found) return undefined;
        return new Response(found.body, {
          status: found.status,
          headers: { 'Content-Type': 'application/json' },
        });
      },
      async put(request: RequestInfo | URL, response: Response) {
        const key = typeof request === 'string' ? request : request instanceof URL ? request.toString() : request.url;
        ops.push(`put:${key}`);
        if (options?.throwOnPut) {
          throw options.throwOnPut;
        }
        const text = await response.text();
        const entries = getEntries();
        const existingIdx = entries.findIndex((e) => e.url === key);
        const nextEntry: FakeCacheEntry = {
          url: key,
          body: text,
          status: response.status,
        };
        if (existingIdx >= 0) {
          entries[existingIdx] = nextEntry;
        } else {
          entries.push(nextEntry);
        }
      },
      async delete(request: RequestInfo | URL) {
        const key = typeof request === 'string' ? request : request instanceof URL ? request.toString() : request.url;
        ops.push(`delete:${key}`);
        const entries = getEntries();
        const idx = entries.findIndex((e) => e.url === key);
        if (idx >= 0) {
          entries.splice(idx, 1);
          return true;
        }
        return false;
      },
      async keys() {
        return getEntries().map((e) => ({ url: e.url }) as Request);
      },
      async add() {
        throw new Error('not implemented');
      },
      async addAll() {
        throw new Error('not implemented');
      },
      async matchAll() {
        return [];
      },
    };
  }

  const storage: CacheStorage = {
    async open(cacheName: string) {
      if (options?.throwOnOpen) {
        throw options.throwOnOpen;
      }
      return makeCache(cacheName);
    },
    async has(cacheName: string) {
      return buckets.has(cacheName);
    },
    async delete(cacheName: string) {
      return buckets.delete(cacheName);
    },
    async keys() {
      return Array.from(buckets.keys());
    },
    async match() {
      return undefined;
    },
  };

  return { storage, buckets, ops };
}

function makeMeta(overrides?: Partial<DatasetMetaPayload>): DatasetMetaPayload {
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

function parseSimpleDoc(raw: unknown): { version: string; items: number[] } {
  if (
    typeof raw !== 'object' ||
    raw === null ||
    typeof (raw as Record<string, unknown>).version !== 'string' ||
    !Array.isArray((raw as Record<string, unknown>).items)
  ) {
    throw new Error('Esquema inválido');
  }
  return raw as { version: string; items: number[] };
}

describe('Cambio #2 — Caché persistente de datasets en Cache Storage API y revalidación de meta.json', () => {
  afterEach(() => {
    onlineManager.setOnline(true);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('resuelve claves de versión deterministas para los 4 datasets (incluyendo antenas.updatedAt en eliminaciones y null en unico5g)', () => {
    const meta = makeMeta();
    expect(resolveDatasetVersionFromMeta(meta, 'antenas')).toBe(
      '2026-11-29T23:49:28Z|61170',
    );
    expect(resolveDatasetVersionFromMeta(meta, 'novedades')).toBe(
      '2026-11-29T23:49:28Z|128',
    );
    expect(resolveDatasetVersionFromMeta(meta, 'eliminaciones')).toBe(
      '2026-11-29T23:49:28Z|4|2026-11-29T23:49:28Z',
    );
    expect(resolveDatasetVersionFromMeta(meta, 'unico5g')).toBe(
      '2026-11-29T23:49:28Z|9291',
    );

    const metaWithoutDeclared = makeMeta({
      unico5g: { total: 9291, declaredUpdatedAt: null },
      redesMuyRurales5g: { total: 129, declaredUpdatedAt: null },
    });
    expect(resolveDatasetVersionFromMeta(metaWithoutDeclared, 'unico5g')).toBeNull();
    expect(
      resolveDatasetVersionFromMeta(metaWithoutDeclared, 'redesMuyRurales5g'),
    ).toBeNull();

    const metaWithRmr = makeMeta({
      redesMuyRurales5g: {
        total: 129,
        declaredUpdatedAt: '2026-11-29T23:49:28Z',
      },
    });
    expect(resolveDatasetVersionFromMeta(metaWithRmr, 'redesMuyRurales5g')).toBe(
      '2026-11-29T23:49:28Z|129',
    );
    expect(resolveDatasetVersionFromMeta(meta, 'redesMuyRurales5g')).toBeNull();
  });

  it('en fallo de caché descarga con cache: no-cache, almacena versión y en visitas sucesivas devuelve 0 bytes de red', async () => {
    const { storage, buckets } = createInMemoryCacheStorage();
    vi.stubGlobal('caches', storage);
    vi.stubGlobal('location', { href: 'https://lodix12.github.io/WEB-DE-ANTENAS/' });

    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ version: 'v1', items: [1, 2, 3] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const first = await fetchJsonWithMetaCache({
      url: './data/antenas.json',
      expectedVersion: '2026-11-29T23:49:28Z|61170',
      allowOfflineStale: false,
      parse: parseSimpleDoc,
      fetchImpl: fetchSpy,
    });

    expect(first).toEqual({ version: 'v1', items: [1, 2, 3] });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith(
      './data/antenas.json',
      expect.objectContaining({
        cache: 'no-cache',
        headers: { Accept: 'application/json' },
      }),
    );

    const storedEntries = buckets.get(DATASET_CACHE_NAME) ?? [];
    expect(storedEntries).toHaveLength(1);
    expect(storedEntries[0].url).toBe(
      buildVersionedDatasetCacheUrl(
        './data/antenas.json',
        '2026-11-29T23:49:28Z|61170',
      ),
    );

    // Segunda visita con misma versión: 0 llamadas de red (0 bytes)
    const second = await fetchJsonWithMetaCache({
      url: './data/antenas.json',
      expectedVersion: '2026-11-29T23:49:28Z|61170',
      allowOfflineStale: false,
      parse: parseSimpleDoc,
      fetchImpl: fetchSpy,
    });
    expect(second).toEqual({ version: 'v1', items: [1, 2, 3] });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('al cambiar versión purga la entrada previa ANTES de escribir la nueva sin tocar otros datasets', async () => {
    const ops: string[] = [];
    const { storage, buckets } = createInMemoryCacheStorage({ operations: ops });
    vi.stubGlobal('caches', storage);
    vi.stubGlobal('location', { href: 'https://lodix12.github.io/WEB-DE-ANTENAS/' });

    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ version: 'ant-v1', items: [1] }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ version: 'nov-v1', items: [9] }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ version: 'ant-v2', items: [1, 2] }), {
          status: 200,
        }),
      );

    await fetchJsonWithMetaCache({
      url: './data/antenas.json',
      expectedVersion: 'v1|100',
      allowOfflineStale: false,
      parse: parseSimpleDoc,
      fetchImpl: fetchSpy,
    });
    await fetchJsonWithMetaCache({
      url: './data/novedades.json',
      expectedVersion: 'v1|10',
      allowOfflineStale: false,
      parse: parseSimpleDoc,
      fetchImpl: fetchSpy,
    });

    ops.length = 0;

    const updated = await fetchJsonWithMetaCache({
      url: './data/antenas.json',
      expectedVersion: 'v2|101',
      allowOfflineStale: false,
      parse: parseSimpleDoc,
      fetchImpl: fetchSpy,
    });

    expect(updated).toEqual({ version: 'ant-v2', items: [1, 2] });
    const oldAntKey = buildVersionedDatasetCacheUrl('./data/antenas.json', 'v1|100');
    const newAntKey = buildVersionedDatasetCacheUrl('./data/antenas.json', 'v2|101');
    const novKey = buildVersionedDatasetCacheUrl('./data/novedades.json', 'v1|10');

    // Borra la versión antigua ANTES del put de la nueva para no duplicar ~40 MB en móvil
    expect(ops).toEqual([`delete:${oldAntKey}`, `put:${newAntKey}`]);

    const urls = (buckets.get(DATASET_CACHE_NAME) ?? []).map((e) => e.url);
    expect(urls).toContain(newAntKey);
    expect(urls).toContain(novKey);
    expect(urls).not.toContain(oldAntKey);
  });

  it('recupera entradas corruptas expulsándolas y descargando de red, y nunca guarda JSON inválido', async () => {
    const { storage, buckets } = createInMemoryCacheStorage();
    vi.stubGlobal('caches', storage);
    vi.stubGlobal('location', { href: 'https://example.com/' });

    const key = buildVersionedDatasetCacheUrl('./data/antenas.json', 'v1|10');
    buckets.set(DATASET_CACHE_NAME, [
      { url: key, body: '{corrupt-json', status: 200 },
    ]);

    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ version: 'recovered', items: [7] }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ type: 'FeatureCollection', features: [] }), {
          status: 200,
        }),
      );

    const recovered = await fetchJsonWithMetaCache({
      url: './data/antenas.json',
      expectedVersion: 'v1|10',
      allowOfflineStale: false,
      parse: parseSimpleDoc,
      fetchImpl: fetchSpy,
    });
    expect(recovered).toEqual({ version: 'recovered', items: [7] });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Respuesta inválida en una actualización no debe borrar ni sobrescribir la copia válida
    await expect(
      fetchJsonWithMetaCache({
        url: './data/antenas.json',
        expectedVersion: 'v2|11',
        allowOfflineStale: false,
        parse: parseSimpleDoc,
        fetchImpl: fetchSpy,
      }),
    ).rejects.toThrow(/Esquema inválido/);

    const remainingUrls = (buckets.get(DATASET_CACHE_NAME) ?? []).map((e) => e.url);
    expect(remainingUrls).toEqual([key]);
  });

  it('aplica respaldo stale-if-offline solo cuando allowOfflineStale=true y lo omite cuando online tiene declaredUpdatedAt=null', async () => {
    const { storage, buckets } = createInMemoryCacheStorage();
    vi.stubGlobal('caches', storage);
    vi.stubGlobal('location', { href: 'https://example.com/' });

    const cachedKey = buildVersionedDatasetCacheUrl(
      './data/unico-5g.json',
      '2026-11-29T23:49:28Z|9291',
    );
    buckets.set(DATASET_CACHE_NAME, [
      {
        url: cachedKey,
        body: JSON.stringify({ version: 'stale-offline', items: [42] }),
        status: 200,
      },
    ]);

    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ version: 'fresh-online', items: [99] }), {
        status: 200,
      }),
    );

    // 1. Online con meta.unico5g.declaredUpdatedAt === null -> allowOfflineStale: false -> va a red y NO usa stale ni cachea sin versión
    const onlineNullVersion = await fetchJsonWithMetaCache({
      url: './data/unico-5g.json',
      expectedVersion: null,
      allowOfflineStale: false,
      parse: parseSimpleDoc,
      fetchImpl: fetchSpy,
    });
    expect(onlineNullVersion).toEqual({ version: 'fresh-online', items: [99] });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // 2. Offline tras fallar meta.json -> expectedVersion: null + allowOfflineStale: true -> sirve caché stale sin tocar red
    const offlineStale = await fetchJsonWithMetaCache({
      url: './data/unico-5g.json',
      expectedVersion: null,
      allowOfflineStale: true,
      parse: parseSimpleDoc,
      fetchImpl: fetchSpy,
    });
    expect(offlineStale).toEqual({ version: 'stale-offline', items: [42] });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('degrada silenciosamente ante QuotaExceededError, SecurityError en caches.open o ausencia de caches', async () => {
    // 1. Sin API caches (entorno Node / HTTP LAN)
    vi.stubGlobal('caches', undefined);
    expect(isDatasetCacheAvailable()).toBe(false);
    const noCacheFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ version: 'no-caches', items: [1] }), {
        status: 200,
      }),
    );
    const noCacheResult = await fetchJsonWithMetaCache({
      url: './data/antenas.json',
      expectedVersion: 'v1|1',
      allowOfflineStale: false,
      parse: parseSimpleDoc,
      fetchImpl: noCacheFetch,
    });
    expect(noCacheResult).toEqual({ version: 'no-caches', items: [1] });
    expect(noCacheFetch).toHaveBeenCalledTimes(1);

    // 2. QuotaExceededError en cache.put
    const quotaError = Object.assign(new Error('Storage quota exceeded'), {
      name: 'QuotaExceededError',
    });
    const { storage: quotaStorage } = createInMemoryCacheStorage({
      throwOnPut: quotaError,
    });
    vi.stubGlobal('caches', quotaStorage);
    const quotaFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ version: 'quota-ok', items: [2] }), {
        status: 200,
      }),
    );
    const quotaResult = await fetchJsonWithMetaCache({
      url: './data/antenas.json',
      expectedVersion: 'v1|2',
      allowOfflineStale: false,
      parse: parseSimpleDoc,
      fetchImpl: quotaFetch,
    });
    expect(quotaResult).toEqual({ version: 'quota-ok', items: [2] });

    // 3. SecurityError en caches.open (modo privado Safari)
    const { storage: privateStorage } = createInMemoryCacheStorage({
      throwOnOpen: new Error('SecurityError'),
    });
    vi.stubGlobal('caches', privateStorage);
    const privateFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ version: 'private-ok', items: [3] }), {
        status: 200,
      }),
    );
    const privateResult = await fetchJsonWithMetaCache({
      url: './data/antenas.json',
      expectedVersion: 'v1|3',
      allowOfflineStale: false,
      parse: parseSimpleDoc,
      fetchImpl: privateFetch,
    });
    expect(privateResult).toEqual({ version: 'private-ok', items: [3] });
  });

  it('deduplica llamadas concurrentes a meta.json en QueryClient e invalida selectivamente solo los datasets cuya versión cambió', async () => {
    expect(DATASET_META_STALE_TIME_MS).toBe(5 * 60 * 1000);

    const metaV1 = makeMeta();
    const metaV2 = makeMeta({
      generatedAt: '2026-11-30T18:00:00Z',
      antenas: { total: 61175, updatedAt: '2026-11-30T17:55:00Z' },
      // novedades y unico5g permanecen idénticos; eliminaciones depende de meta.antenas.updatedAt
    });

    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(metaV1), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(metaV2), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    vi.stubGlobal('fetch', fetchSpy);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    // 1. Arranque concurrente (AppHeader + MapaView): 1 sola petición de 178 B a meta.json
    const [m1a, m1b] = await Promise.all([
      resolveDatasetMetaFromQueryClient(queryClient),
      resolveDatasetMetaFromQueryClient(queryClient),
    ]);
    expect(m1a).toEqual(metaV1);
    expect(m1b).toEqual(metaV1);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // 2. Sembrar las 4 queries de datasets y espiar invalidateQueries
    queryClient.setQueryData(['antenas-dataset'], { v: 1 });
    queryClient.setQueryData(['novedades-dataset'], { v: 1 });
    queryClient.setQueryData(['eliminaciones-dataset'], { v: 1 });
    queryClient.setQueryData(['unico-5g-dataset'], { v: 1 });

    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    // Simular revalidación al enfocar pestaña o tras fin de escaneo (metaV1 -> metaV2)
    await queryClient.invalidateQueries({ queryKey: DATASET_META_QUERY_KEY });
    invalidateSpy.mockClear();

    const loadedV2 = await resolveDatasetMetaFromQueryClient(queryClient);
    expect(loadedV2).toEqual(metaV2);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    const invalidatedKeys = invalidateSpy.mock.calls.map(
      (call) => (call[0] as { queryKey?: readonly unknown[] })?.queryKey,
    );
    expect(invalidatedKeys).toContainEqual(['antenas-dataset']);
    expect(invalidatedKeys).toContainEqual(['eliminaciones-dataset']);
    expect(invalidatedKeys).not.toContainEqual(['novedades-dataset']);
    expect(invalidatedKeys).not.toContainEqual(['unico-5g-dataset']);

    // 3. Múltiples componentes montados (AppHeader + NovedadesView) con el mismo metaV2: 0 invalidaciones duplicadas
    invalidateSpy.mockClear();
    expect(reconcileDatasetMetaVersions(queryClient, metaV2)).toEqual([]);
    expect(invalidateSpy).not.toHaveBeenCalled();

    // 4. Si meta.json falla offline tras invalidarse, resolveDatasetMetaFromQueryClient devuelve null sin lanzar
    fetchSpy.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await queryClient.invalidateQueries({ queryKey: DATASET_META_QUERY_KEY });
    const offlineMeta = await resolveDatasetMetaFromQueryClient(queryClient);
    expect(offlineMeta).toBeNull();
  });

  it('garantiza 0 imports pesados en src/utils/datasetCache.ts y configuración de revalidación en useDatasetMeta.ts', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const datasetCacheSrc = readFileSync(
      new URL('./datasetCache.ts', import.meta.url),
      'utf-8',
    );
    const datasetMetaSrc = readFileSync(
      new URL('../hooks/useDatasetMeta.ts', import.meta.url),
      'utf-8',
    );

    const heavyImportRe =
      /from\s+['"][^'"]*(?:useAntenasData|useNovedadesData|useEliminacionesData|useUnico5gData|useRedesMuyRurales5gData|useScanProgress|useCnmcData|cnmcApi|utils\/export|utils\/geo|maplibre-gl)['"]/;

    expect(datasetCacheSrc).not.toMatch(heavyImportRe);
    expect(datasetMetaSrc).not.toMatch(heavyImportRe);
    expect(datasetMetaSrc).toContain('refetchOnWindowFocus: true');
    expect(datasetMetaSrc).toContain('refetchOnReconnect: true');
    expect(datasetMetaSrc).toContain('DATASET_META_STALE_TIME_MS');
    expect(datasetMetaSrc).toContain('cancelRefetch: false');
    expect(datasetMetaSrc).toContain('export function isBrowserOffline');
    expect(datasetMetaSrc).not.toContain(
      'reconcileDatasetMetaVersions(queryClient, query.data)',
    );

    const hookCases = [
      { relHookPath: '../hooks/useAntenasData.ts', datasetKey: 'antenas' },
      { relHookPath: '../hooks/useNovedadesData.ts', datasetKey: 'novedades' },
      {
        relHookPath: '../hooks/useEliminacionesData.ts',
        datasetKey: 'eliminaciones',
      },
      { relHookPath: '../hooks/useUnico5gData.ts', datasetKey: 'unico5g' },
      {
        relHookPath: '../hooks/useRedesMuyRurales5gData.ts',
        datasetKey: 'redesMuyRurales5g',
      },
    ] as const;

    for (const { relHookPath, datasetKey } of hookCases) {
      const hookSrc = readFileSync(
        new URL(relHookPath, import.meta.url),
        'utf-8',
      );
      expect(hookSrc).toContain("networkMode: 'always'");
      expect(hookSrc).toContain('type DatasetJsonImportOptions');
      expect(hookSrc).toContain('queryFn: async ({ signal })');
      expect(hookSrc).toContain('if (signal?.aborted)');
      expect(hookSrc).toContain(`'${datasetKey}'`);
      expect(hookSrc).toContain(
        'retry: (failureCount) => !isBrowserOffline() && failureCount < 2',
      );
    }
  });

  it('evita doble descarga concurrente al completar un escaneo (invalidateQueries meta + dataset con observer activo e inactivo) y respeta AbortSignal antes de red y escritura en caché', async () => {
    for (const mode of ['active-meta', 'inactive-meta'] as const) {
      const { storage, buckets } = createInMemoryCacheStorage();
      vi.stubGlobal('caches', storage);
      vi.stubGlobal('location', { href: 'https://lodix12.github.io/' });

      const metaV1 = makeMeta({
        antenas: { total: 10, updatedAt: '2026-11-30T10:00:00Z' },
      });
      const metaV2 = makeMeta({
        generatedAt: '2026-11-30T15:05:00Z',
        antenas: { total: 11, updatedAt: '2026-11-30T15:00:00Z' },
      });

      let currentMeta = metaV1;
      let currentDoc = { version: 'v1', items: [1] };
      let metaDelayMs = 0;
      let metaFetchCount = 0;
      let antenasFetchCount = 0;

      const fetchSpy = vi.fn(
        async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          if (url.includes('data/meta.json')) {
            metaFetchCount += 1;
            if (metaDelayMs > 0) {
              await new Promise((resolve) => setTimeout(resolve, metaDelayMs));
            }
            return new Response(JSON.stringify(currentMeta), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          if (url.includes('data/antenas.json')) {
            if (init?.signal?.aborted) {
              throw createDatasetAbortError();
            }
            antenasFetchCount += 1;
            return new Response(JSON.stringify(currentDoc), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          return new Response('Not found', { status: 404 });
        },
      );
      vi.stubGlobal('fetch', fetchSpy);

      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });

      const metaObserver =
        mode === 'active-meta'
          ? new QueryObserver<DatasetMetaPayload>(queryClient, {
              queryKey: DATASET_META_QUERY_KEY,
              queryFn: importDatasetMetaJson,
              staleTime: DATASET_META_STALE_TIME_MS,
              gcTime: Infinity,
            })
          : null;
      const unsubMeta = metaObserver?.subscribe(() => {});

      const antObserver = new QueryObserver<{
        version: string;
        items: number[];
      }>(queryClient, {
        queryKey: ['antenas-dataset'],
        queryFn: async ({ signal }) => {
          if (signal?.aborted) {
            throw createDatasetAbortError();
          }
          const meta = await resolveDatasetMetaFromQueryClient(queryClient);
          if (signal?.aborted) {
            throw createDatasetAbortError();
          }
          const expectedVersion = meta
            ? resolveDatasetVersionFromMeta(meta, 'antenas')
            : null;
          return fetchJsonWithMetaCache({
            url: './data/antenas.json',
            expectedVersion,
            allowOfflineStale: meta === null,
            parse: parseSimpleDoc,
            signal,
          });
        },
        networkMode: 'always',
        staleTime: Infinity,
        gcTime: Infinity,
      });

      const waitForAntenasVersion = (expectedVersion: string) =>
        new Promise<{ version: string; items: number[] }>((resolve, reject) => {
          const current = antObserver.getCurrentResult();
          if (current.data?.version === expectedVersion && !current.isFetching) {
            resolve(current.data);
            return;
          }
          const timeout = setTimeout(
            () => reject(new Error(`Timeout esperando ${expectedVersion} (${mode})`)),
            3000,
          );
          const unsub = antObserver.subscribe((result) => {
            if (result.data?.version === expectedVersion && !result.isFetching) {
              clearTimeout(timeout);
              unsub();
              resolve(result.data);
            }
          });
        });

      const unsubAnt = antObserver.subscribe(() => {});

      try {
        // Arranque inicial v1
        const v1Loaded = await waitForAntenasVersion('v1');
        expect(v1Loaded).toEqual({ version: 'v1', items: [1] });

        // Simular fin de escaneo (useScanProgress.ts): meta.json v2 con latencia + invalidateQueries síncrono
        metaFetchCount = 0;
        antenasFetchCount = 0;
        currentMeta = metaV2;
        currentDoc = { version: 'v2', items: [1, 2] };
        metaDelayMs = 40;

        const v2Ready = waitForAntenasVersion('v2');
        void queryClient.invalidateQueries({ queryKey: DATASET_META_QUERY_KEY });
        void queryClient.invalidateQueries({ queryKey: ['antenas-dataset'] });

        const v2Loaded = await v2Ready;
        // Esperar un breve margen para confirmar que ninguna descarga paralela tardía se dispara
        await new Promise((resolve) => setTimeout(resolve, 60));

        expect(v2Loaded).toEqual({ version: 'v2', items: [1, 2] });
        expect(metaFetchCount).toBe(1);
        expect(antenasFetchCount).toBe(1);

        const cachedUrls = (buckets.get(DATASET_CACHE_NAME) ?? []).map(
          (entry) => entry.url,
        );
        expect(cachedUrls).toEqual([
          buildVersionedDatasetCacheUrl(
            './data/antenas.json',
            resolveDatasetVersionFromMeta(metaV2, 'antenas')!,
          ),
        ]);
      } finally {
        unsubAnt();
        antObserver.destroy();
        unsubMeta?.();
        metaObserver?.destroy();
        queryClient.clear();
      }
    }

    // Verificación directa de AbortSignal en fetchJsonWithMetaCache: pre-fetch y pre-escritura en Cache Storage
    const ops: string[] = [];
    const { storage: abortStorage, buckets: abortBuckets } =
      createInMemoryCacheStorage({ operations: ops });
    vi.stubGlobal('caches', abortStorage);
    vi.stubGlobal('location', { href: 'https://lodix12.github.io/' });

    const preAborted = new AbortController();
    preAborted.abort();
    const neverFetch = vi.fn();
    await expect(
      fetchJsonWithMetaCache({
        url: './data/antenas.json',
        expectedVersion: 'v-abort|1',
        allowOfflineStale: false,
        parse: parseSimpleDoc,
        fetchImpl: neverFetch,
        signal: preAborted.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(neverFetch).not.toHaveBeenCalled();

    const midController = new AbortController();
    const existingV1 = buildVersionedDatasetCacheUrl('./data/antenas.json', 'v1|1');
    abortBuckets.set(DATASET_CACHE_NAME, [
      {
        url: existingV1,
        body: JSON.stringify({ version: 'v1', items: [1] }),
        status: 200,
      },
    ]);
    const abortingFetch = vi.fn(async () => {
      // Simular cancelación justo antes de finalizar lectura/escritura en caché
      midController.abort();
      return new Response(JSON.stringify({ version: 'v-aborted', items: [9] }), {
        status: 200,
      });
    });
    await expect(
      fetchJsonWithMetaCache({
        url: './data/antenas.json',
        expectedVersion: 'v2|2',
        allowOfflineStale: false,
        parse: parseSimpleDoc,
        fetchImpl: abortingFetch,
        signal: midController.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    // Nunca debe purgar ni escribir en Cache Storage cuando la señal fue abortada
    expect(ops).toEqual([]);
    expect((abortBuckets.get(DATASET_CACHE_NAME) ?? []).map((e) => e.url)).toEqual([
      existingV1,
    ]);
  });

  it('sirve datasets ya cacheados durante navegación SPA sin conexión (onlineManager offline + networkMode: always) sin pausar ni fallar', async () => {
    const { storage, buckets } = createInMemoryCacheStorage();
    vi.stubGlobal('caches', storage);
    vi.stubGlobal('location', { href: 'https://lodix12.github.io/' });

    const cachedNovUrl = buildVersionedDatasetCacheUrl(
      './data/novedades.json',
      '2026-11-29T23:49:28Z|128',
    );
    buckets.set(DATASET_CACHE_NAME, [
      {
        url: cachedNovUrl,
        body: JSON.stringify({ version: 'nov-offline-ok', items: [10, 20] }),
        status: 200,
      },
    ]);

    const fetchSpy = vi.fn(() => {
      throw new Error('No debe intentar peticiones de red en modo offline');
    });
    vi.stubGlobal('fetch', fetchSpy);

    onlineManager.setOnline(false);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const observer = new QueryObserver<{ version: string; items: number[] }>(
      queryClient,
      {
        queryKey: ['novedades-dataset'],
        queryFn: async ({ signal }) => {
          if (signal?.aborted) {
            throw createDatasetAbortError();
          }
          const meta = await resolveDatasetMetaFromQueryClient(queryClient);
          if (signal?.aborted) {
            throw createDatasetAbortError();
          }
          const expectedVersion = meta
            ? resolveDatasetVersionFromMeta(meta, 'novedades')
            : null;
          return fetchJsonWithMetaCache({
            url: './data/novedades.json',
            expectedVersion,
            allowOfflineStale: meta === null,
            parse: parseSimpleDoc,
            signal,
          });
        },
        networkMode: 'always',
        staleTime: Infinity,
        gcTime: Infinity,
      },
    );

    try {
      const resolved = await new Promise<{
        version: string;
        items: number[];
      }>((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error('Timeout en navegación SPA offline')),
          2000,
        );
        const unsub = observer.subscribe((result) => {
          if (result.fetchStatus === 'paused') {
            clearTimeout(timeout);
            unsub();
            reject(new Error('La query quedó pausada offline en lugar de leer Cache Storage'));
            return;
          }
          if (result.data) {
            clearTimeout(timeout);
            unsub();
            resolve(result.data);
          } else if (result.error) {
            clearTimeout(timeout);
            unsub();
            reject(result.error);
          }
        });
      });

      expect(resolved).toEqual({ version: 'nov-offline-ok', items: [10, 20] });
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      observer.destroy();
      queryClient.clear();
    }
  });

  it('reconcilia datasets cargados vía stale-if-offline al reconectar tanto en arranque en frío offline (v1 -> metaV2) como en offline a mitad de sesión (metaV1 -> stale v0 -> metaV1)', async () => {
    // Escenario A: arranque en frío offline (prevMeta === undefined, v1 en Cache Storage) -> reconexión con metaV2
    {
      const { storage, buckets } = createInMemoryCacheStorage();
      vi.stubGlobal('caches', storage);
      vi.stubGlobal('location', { href: 'https://lodix12.github.io/' });

      const metaV1 = makeMeta({
        antenas: { total: 100, updatedAt: '2026-11-29T10:00:00Z' },
      });
      const metaV2 = makeMeta({
        generatedAt: '2026-11-30T18:00:00Z',
        antenas: { total: 105, updatedAt: '2026-11-30T18:00:00Z' },
      });

      const v1Key = buildVersionedDatasetCacheUrl(
        './data/antenas.json',
        resolveDatasetVersionFromMeta(metaV1, 'antenas')!,
      );
      buckets.set(DATASET_CACHE_NAME, [
        {
          url: v1Key,
          body: JSON.stringify({ version: 'ant-v1', items: [1] }),
          status: 200,
        },
      ]);

      let antenasNetFetches = 0;
      const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('data/meta.json')) {
          return new Response(JSON.stringify(metaV2), { status: 200 });
        }
        if (url.includes('data/antenas.json')) {
          antenasNetFetches += 1;
          return new Response(
            JSON.stringify({ version: 'ant-v2', items: [1, 2] }),
            { status: 200 },
          );
        }
        return new Response('Not found', { status: 404 });
      });
      vi.stubGlobal('fetch', fetchSpy);

      onlineManager.setOnline(false);

      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      const observer = new QueryObserver<{ version: string; items: number[] }>(
        queryClient,
        {
          queryKey: ['antenas-dataset'],
          queryFn: async ({ signal }) => {
            if (signal?.aborted) {
              throw createDatasetAbortError();
            }
            const meta = await resolveDatasetMetaFromQueryClient(queryClient);
            if (signal?.aborted) {
              throw createDatasetAbortError();
            }
            const expectedVersion = meta
              ? resolveDatasetVersionFromMeta(meta, 'antenas')
              : null;
            return fetchJsonWithMetaCache({
              url: './data/antenas.json',
              expectedVersion,
              allowOfflineStale: meta === null,
              parse: parseSimpleDoc,
              signal,
            });
          },
          networkMode: 'always',
          staleTime: Infinity,
          gcTime: Infinity,
        },
      );

      const waitVersion = (target: string) =>
        new Promise<{ version: string; items: number[] }>((resolve, reject) => {
          const cur = observer.getCurrentResult();
          if (cur.data?.version === target && !cur.isFetching) {
            resolve(cur.data);
            return;
          }
          const timeout = setTimeout(
            () => reject(new Error(`Timeout esperando ${target}`)),
            2000,
          );
          const unsub = observer.subscribe((result) => {
            if (result.data?.version === target && !result.isFetching) {
              clearTimeout(timeout);
              unsub();
              resolve(result.data);
            }
          });
        });

      const keepAlive = observer.subscribe(() => {});
      try {
        const offlineLoaded = await waitVersion('ant-v1');
        expect(offlineLoaded).toEqual({ version: 'ant-v1', items: [1] });
        expect(antenasNetFetches).toBe(0);

        // Recuperar conectividad y obtener metaV2 -> debe invalidar ['antenas-dataset'] y actualizar a v2
        onlineManager.setOnline(true);
        const v2Promise = waitVersion('ant-v2');
        const resolvedMeta = await resolveDatasetMetaFromQueryClient(queryClient);
        expect(resolvedMeta).toEqual(metaV2);

        const refreshed = await v2Promise;
        expect(refreshed).toEqual({ version: 'ant-v2', items: [1, 2] });
        expect(antenasNetFetches).toBe(1);
      } finally {
        keepAlive();
        observer.destroy();
        queryClient.clear();
      }
    }

    // Escenario B: offline a mitad de sesión (prevMeta === metaV1 -> carga stale v0 en novedades -> reconexión con el mismo metaV1)
    {
      const { storage, buckets } = createInMemoryCacheStorage();
      vi.stubGlobal('caches', storage);
      vi.stubGlobal('location', { href: 'https://lodix12.github.io/' });

      const metaV1 = makeMeta({
        antenas: { total: 100, updatedAt: '2026-11-30T10:00:00Z' },
        novedades: { latestScanCount: 15, updatedAt: '2026-11-30T10:00:00Z' },
      });

      // Antenas ya está en v1 en Cache Storage; Novedades solo tiene una copia anterior v0
      const antV1Key = buildVersionedDatasetCacheUrl(
        './data/antenas.json',
        resolveDatasetVersionFromMeta(metaV1, 'antenas')!,
      );
      const novV0Key = buildVersionedDatasetCacheUrl(
        './data/novedades.json',
        '2026-11-28T08:00:00Z|5',
      );
      buckets.set(DATASET_CACHE_NAME, [
        {
          url: antV1Key,
          body: JSON.stringify({ version: 'ant-v1', items: [1] }),
          status: 200,
        },
        {
          url: novV0Key,
          body: JSON.stringify({ version: 'nov-v0', items: [0] }),
          status: 200,
        },
      ]);

      let antenasNetFetches = 0;
      let novedadesNetFetches = 0;
      const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('data/meta.json')) {
          return new Response(JSON.stringify(metaV1), { status: 200 });
        }
        if (url.includes('data/antenas.json')) {
          antenasNetFetches += 1;
          return new Response(
            JSON.stringify({ version: 'ant-v1', items: [1] }),
            { status: 200 },
          );
        }
        if (url.includes('data/novedades.json')) {
          novedadesNetFetches += 1;
          return new Response(
            JSON.stringify({ version: 'nov-v1', items: [1, 2] }),
            { status: 200 },
          );
        }
        return new Response('Not found', { status: 404 });
      });
      vi.stubGlobal('fetch', fetchSpy);

      onlineManager.setOnline(true);
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });

      const antObserver = new QueryObserver<{ version: string; items: number[] }>(
        queryClient,
        {
          queryKey: ['antenas-dataset'],
          queryFn: async ({ signal }) => {
            if (signal?.aborted) throw createDatasetAbortError();
            const meta = await resolveDatasetMetaFromQueryClient(queryClient);
            if (signal?.aborted) throw createDatasetAbortError();
            return fetchJsonWithMetaCache({
              url: './data/antenas.json',
              expectedVersion: meta
                ? resolveDatasetVersionFromMeta(meta, 'antenas')
                : null,
              allowOfflineStale: meta === null,
              parse: parseSimpleDoc,
              signal,
            });
          },
          networkMode: 'always',
          staleTime: Infinity,
          gcTime: Infinity,
        },
      );
      const unsubAnt = antObserver.subscribe(() => {});

      const novObserver = new QueryObserver<{ version: string; items: number[] }>(
        queryClient,
        {
          queryKey: ['novedades-dataset'],
          queryFn: async ({ signal }) => {
            if (signal?.aborted) throw createDatasetAbortError();
            const meta = await resolveDatasetMetaFromQueryClient(queryClient);
            if (signal?.aborted) throw createDatasetAbortError();
            return fetchJsonWithMetaCache({
              url: './data/novedades.json',
              expectedVersion: meta
                ? resolveDatasetVersionFromMeta(meta, 'novedades')
                : null,
              allowOfflineStale: meta === null,
              parse: parseSimpleDoc,
              signal,
            });
          },
          enabled: false,
          networkMode: 'always',
          staleTime: Infinity,
          gcTime: Infinity,
        },
      );

      const waitObserverVersion = (
        obs: QueryObserver<{ version: string; items: number[] }>,
        target: string,
      ) =>
        new Promise<{ version: string; items: number[] }>((resolve, reject) => {
          const cur = obs.getCurrentResult();
          if (cur.data?.version === target && !cur.isFetching) {
            resolve(cur.data);
            return;
          }
          const timeout = setTimeout(
            () => reject(new Error(`Timeout esperando ${target}`)),
            2000,
          );
          const unsub = obs.subscribe((result) => {
            if (result.data?.version === target && !result.isFetching) {
              clearTimeout(timeout);
              unsub();
              resolve(result.data);
            }
          });
        });

      const unsubNov = novObserver.subscribe(() => {});
      try {
        // 1. Online inicial: carga metaV1 y antenas v1 desde caché (0 bytes de red para antenas)
        await waitObserverVersion(antObserver, 'ant-v1');
        expect(antenasNetFetches).toBe(0);

        // 2. Perder conexión y navegar a Novedades -> carga stale v0 desde Cache Storage
        onlineManager.setOnline(false);
        novObserver.setOptions({
          ...novObserver.options,
          enabled: true,
        });
        const staleNov = await waitObserverVersion(novObserver, 'nov-v0');
        expect(staleNov).toEqual({ version: 'nov-v0', items: [0] });
        expect(novedadesNetFetches).toBe(0);

        // 3. Reconectar cuando meta.json sigue devolviendo metaV1 (mismo que prevMeta):
        //    debe invalidar y actualizar novedades v0 -> v1, mientras antenas v1 resuelve con 0 bytes de red
        onlineManager.setOnline(true);
        const refreshedNovPromise = waitObserverVersion(novObserver, 'nov-v1');
        await queryClient.invalidateQueries({ queryKey: DATASET_META_QUERY_KEY });
        await resolveDatasetMetaFromQueryClient(queryClient);

        const refreshedNov = await refreshedNovPromise;
        expect(refreshedNov).toEqual({ version: 'nov-v1', items: [1, 2] });
        expect(novedadesNetFetches).toBe(1);
        expect(antenasNetFetches).toBe(0);
      } finally {
        unsubNov();
        novObserver.destroy();
        unsubAnt();
        antObserver.destroy();
        queryClient.clear();
      }
    }
  });

  it('Bug R2-1 (CASE 1 & CASE 2): montar consumidor secundario offline con metaV1 en RAM no borra el marcador ni invalida antenas en modo cuota y solo refresca novedades al reconectar', async () => {
    const { storage, buckets } = createInMemoryCacheStorage();
    vi.stubGlobal('caches', storage);
    vi.stubGlobal('location', { href: 'https://lodix12.github.io/' });

    const metaV1 = makeMeta({
      antenas: { total: 61170, updatedAt: '2026-11-30T10:00:00Z' },
      novedades: { latestScanCount: 15, updatedAt: '2026-11-30T10:00:00Z' },
    });

    // Solo novedades v0 está en Cache Storage; antenas NO está en Cache Storage (simula QuotaExceededError / Safari privado)
    const novV0Key = buildVersionedDatasetCacheUrl(
      './data/novedades.json',
      '2026-11-28T08:00:00Z|5',
    );
    buckets.set(DATASET_CACHE_NAME, [
      {
        url: novV0Key,
        body: JSON.stringify({ version: 'nov-v0', items: [0] }),
        status: 200,
      },
    ]);

    let metaFetchCount = 0;
    let antenasFetchCount = 0;
    let novedadesFetchCount = 0;
    let metaDelayMs = 0;

    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('data/meta.json')) {
        metaFetchCount += 1;
        if (metaDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, metaDelayMs));
        }
        return new Response(JSON.stringify(metaV1), { status: 200 });
      }
      if (url.includes('data/antenas.json')) {
        antenasFetchCount += 1;
        return new Response(
          JSON.stringify({ version: 'ant-v1', items: [1, 2, 3] }),
          { status: 200 },
        );
      }
      if (url.includes('data/novedades.json')) {
        novedadesFetchCount += 1;
        return new Response(
          JSON.stringify({ version: 'nov-v1', items: [10, 20] }),
          { status: 200 },
        );
      }
      return new Response('Not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchSpy);

    onlineManager.setOnline(true);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.mount();

    const metaObserver = new QueryObserver<DatasetMetaPayload>(queryClient, {
      queryKey: DATASET_META_QUERY_KEY,
      queryFn: importDatasetMetaJson,
      staleTime: DATASET_META_STALE_TIME_MS,
      gcTime: Infinity,
      refetchOnReconnect: true,
    });
    const unsubMetaObserver = metaObserver.subscribe(() => {});
    const unsubAppHeaderReconnect =
      subscribeDatasetMetaReconnectReconciliation(queryClient);

    const createAntObserver = () =>
      new QueryObserver<{ version: string; items: number[] }>(queryClient, {
        queryKey: ['antenas-dataset'],
        queryFn: async ({ signal }) => {
          if (signal?.aborted) throw createDatasetAbortError();
          const meta = await resolveDatasetMetaFromQueryClient(
            queryClient,
            'antenas',
          );
          if (signal?.aborted) throw createDatasetAbortError();
          return fetchJsonWithMetaCache({
            url: './data/antenas.json',
            expectedVersion: meta
              ? resolveDatasetVersionFromMeta(meta, 'antenas')
              : null,
            allowOfflineStale: meta === null,
            parse: parseSimpleDoc,
            signal,
          });
        },
        networkMode: 'always',
        staleTime: Infinity,
        gcTime: Infinity,
      });

    const novObserver = new QueryObserver<{ version: string; items: number[] }>(
      queryClient,
      {
        queryKey: ['novedades-dataset'],
        queryFn: async ({ signal }) => {
          if (signal?.aborted) throw createDatasetAbortError();
          const meta = await resolveDatasetMetaFromQueryClient(
            queryClient,
            'novedades',
          );
          if (signal?.aborted) throw createDatasetAbortError();
          return fetchJsonWithMetaCache({
            url: './data/novedades.json',
            expectedVersion: meta
              ? resolveDatasetVersionFromMeta(meta, 'novedades')
              : null,
            allowOfflineStale: meta === null,
            parse: parseSimpleDoc,
            signal,
          });
        },
        enabled: false,
        networkMode: 'always',
        staleTime: Infinity,
        gcTime: Infinity,
      },
    );

    const waitObserverVersion = (
      obs: QueryObserver<{ version: string; items: number[] }>,
      target: string,
    ) =>
      new Promise<{ version: string; items: number[] }>((resolve, reject) => {
        const cur = obs.getCurrentResult();
        if (cur.data?.version === target && !cur.isFetching) {
          resolve(cur.data);
          return;
        }
        const timeout = setTimeout(
          () => reject(new Error(`Timeout esperando ${target}`)),
          3000,
        );
        const unsub = obs.subscribe((result) => {
          if (result.data?.version === target && !result.isFetching) {
            clearTimeout(timeout);
            unsub();
            resolve(result.data);
          }
        });
      });

    const antObserver1 = createAntObserver();
    const unsubAnt1 = antObserver1.subscribe(() => {});
    let antObserver2: QueryObserver<{ version: string; items: number[] }> | null =
      null;
    let unsubAnt2: (() => void) | null = null;
    let unsubNovViewReconnect: (() => void) | null = null;
    const unsubNov = novObserver.subscribe(() => {});

    try {
      // 1. Online inicial: carga metaV1 y antenas v1 en RAM; luego simular expulsión de cuota en Cache Storage
      await waitObserverVersion(antObserver1, 'ant-v1');
      expect(metaFetchCount).toBe(1);
      expect(antenasFetchCount).toBe(1);
      buckets.set(DATASET_CACHE_NAME, [
        {
          url: novV0Key,
          body: JSON.stringify({ version: 'nov-v0', items: [0] }),
          status: 200,
        },
      ]);

      // Salir de MapaView (desmonta antObserver1; antenas sigue en QueryCache con staleTime: Infinity)
      unsubAnt1();
      antObserver1.destroy();

      // 2. Pasar a offline y montar NovedadesView (useNovedadesData + segundo useDatasetMeta)
      metaFetchCount = 0;
      antenasFetchCount = 0;
      novedadesFetchCount = 0;
      onlineManager.setOnline(false);

      novObserver.setOptions({ ...novObserver.options, enabled: true });
      unsubNovViewReconnect =
        subscribeDatasetMetaReconnectReconciliation(queryClient);

      // Llamada adversarial a reconcileDatasetMetaVersions estando offline: no debe invalidar ni borrar marcador
      expect(reconcileDatasetMetaVersions(queryClient, metaV1)).toEqual([]);

      const staleNov = await waitObserverVersion(novObserver, 'nov-v0');
      expect(staleNov).toEqual({ version: 'nov-v0', items: [0] });
      expect(novedadesFetchCount).toBe(0);
      expect(
        queryClient.getQueryState(['antenas-dataset'])?.isInvalidated,
      ).toBe(false);

      // CASE 2: volver a MapaView (#/) estando aún offline con antenas fuera de Cache Storage -> debe conservar RAM sin error
      antObserver2 = createAntObserver();
      unsubAnt2 = antObserver2.subscribe(() => {});
      const mapStillIntact = await waitObserverVersion(antObserver2, 'ant-v1');
      expect(mapStillIntact).toEqual({ version: 'ant-v1', items: [1, 2, 3] });
      expect(antObserver2.getCurrentResult().isError).toBe(false);
      expect(antenasFetchCount).toBe(0);

      // 3. Reconectar online con latencia en meta.json devolviendo exactamente el mismo metaV1
      metaDelayMs = 100;
      const refreshedNovPromise = waitObserverVersion(novObserver, 'nov-v1');
      onlineManager.setOnline(true);

      const refreshedNov = await refreshedNovPromise;
      await new Promise((resolve) => setTimeout(resolve, 60));

      expect(refreshedNov).toEqual({ version: 'nov-v1', items: [10, 20] });
      expect(metaFetchCount).toBe(1);
      expect(novedadesFetchCount).toBe(1);
      expect(antenasFetchCount).toBe(0);
      expect(
        queryClient.getQueryState(['antenas-dataset'])?.isInvalidated,
      ).toBe(false);
      expect(
        (buckets.get(DATASET_CACHE_NAME) ?? []).map((entry) => entry.url),
      ).toEqual([
        buildVersionedDatasetCacheUrl(
          './data/novedades.json',
          resolveDatasetVersionFromMeta(metaV1, 'novedades')!,
        ),
      ]);
    } finally {
      unsubNovViewReconnect?.();
      unsubAppHeaderReconnect();
      unsubNov();
      novObserver.destroy();
      unsubAnt2?.();
      antObserver2?.destroy();
      unsubMetaObserver();
      metaObserver.destroy();
      queryClient.unmount();
      queryClient.clear();
    }
  });

  it('Bug R2-2 (Probe X1-mid): múltiples consumidores de useDatasetMeta montados disparan exactamente 1 petición a meta.json al reconectar con latencia', async () => {
    for (const metaState of ['fresh', 'stale-refetch-on-reconnect'] as const) {
      const { storage, buckets } = createInMemoryCacheStorage();
      vi.stubGlobal('caches', storage);
      vi.stubGlobal('location', { href: 'https://lodix12.github.io/' });

      const metaV1 = makeMeta({
        novedades: { latestScanCount: 15, updatedAt: '2026-11-30T10:00:00Z' },
      });

      const novV0Key = buildVersionedDatasetCacheUrl(
        './data/novedades.json',
        '2026-11-28T08:00:00Z|5',
      );
      buckets.set(DATASET_CACHE_NAME, [
        {
          url: novV0Key,
          body: JSON.stringify({ version: 'nov-v0', items: [0] }),
          status: 200,
        },
      ]);

      let metaFetchCount = 0;
      let novedadesFetchCount = 0;
      let metaDelayMs = 0;

      const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('data/meta.json')) {
          metaFetchCount += 1;
          if (metaDelayMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, metaDelayMs));
          }
          return new Response(JSON.stringify(metaV1), { status: 200 });
        }
        if (url.includes('data/novedades.json')) {
          novedadesFetchCount += 1;
          return new Response(
            JSON.stringify({ version: 'nov-v1', items: [1, 2] }),
            { status: 200 },
          );
        }
        return new Response('Not found', { status: 404 });
      });
      vi.stubGlobal('fetch', fetchSpy);

      onlineManager.setOnline(true);
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      queryClient.mount();

      const metaObserver1 = new QueryObserver<DatasetMetaPayload>(queryClient, {
        queryKey: DATASET_META_QUERY_KEY,
        queryFn: importDatasetMetaJson,
        staleTime:
          metaState === 'fresh' ? DATASET_META_STALE_TIME_MS : 0,
        gcTime: Infinity,
        refetchOnReconnect: true,
      });
      const metaObserver2 = new QueryObserver<DatasetMetaPayload>(queryClient, {
        queryKey: DATASET_META_QUERY_KEY,
        queryFn: importDatasetMetaJson,
        staleTime:
          metaState === 'fresh' ? DATASET_META_STALE_TIME_MS : 0,
        gcTime: Infinity,
        refetchOnReconnect: true,
      });
      const unsubMeta1 = metaObserver1.subscribe(() => {});
      const unsubMeta2 = metaObserver2.subscribe(() => {});
      const unsubReconnect1 =
        subscribeDatasetMetaReconnectReconciliation(queryClient);
      const unsubReconnect2 =
        subscribeDatasetMetaReconnectReconciliation(queryClient);

      const novObserver = new QueryObserver<{
        version: string;
        items: number[];
      }>(queryClient, {
        queryKey: ['novedades-dataset'],
        queryFn: async ({ signal }) => {
          if (signal?.aborted) throw createDatasetAbortError();
          const meta = await resolveDatasetMetaFromQueryClient(
            queryClient,
            'novedades',
          );
          if (signal?.aborted) throw createDatasetAbortError();
          return fetchJsonWithMetaCache({
            url: './data/novedades.json',
            expectedVersion: meta
              ? resolveDatasetVersionFromMeta(meta, 'novedades')
              : null,
            allowOfflineStale: meta === null,
            parse: parseSimpleDoc,
            signal,
          });
        },
        enabled: false,
        networkMode: 'always',
        staleTime: Infinity,
        gcTime: Infinity,
      });
      const unsubNov = novObserver.subscribe(() => {});

      const waitNovVersion = (target: string) =>
        new Promise<{ version: string; items: number[] }>((resolve, reject) => {
          const cur = novObserver.getCurrentResult();
          if (cur.data?.version === target && !cur.isFetching) {
            resolve(cur.data);
            return;
          }
          const timeout = setTimeout(
            () => reject(new Error(`Timeout esperando ${target} (${metaState})`)),
            3000,
          );
          const unsub = novObserver.subscribe((result) => {
            if (result.data?.version === target && !result.isFetching) {
              clearTimeout(timeout);
              unsub();
              resolve(result.data);
            }
          });
        });

      try {
        // 1. Arranque online: precargar metaV1 en memoria
        await queryClient.fetchQuery({
          queryKey: DATASET_META_QUERY_KEY,
          queryFn: importDatasetMetaJson,
          staleTime: DATASET_META_STALE_TIME_MS,
        });

        // 2. Pasar a offline y cargar novedades stale v0
        onlineManager.setOnline(false);
        novObserver.setOptions({ ...novObserver.options, enabled: true });
        await waitNovVersion('nov-v0');

        // 3. Reconectar con latencia de 150 ms en meta.json y 2 consumidores + refetchOnReconnect activos
        metaFetchCount = 0;
        novedadesFetchCount = 0;
        metaDelayMs = 150;

        const v1Promise = waitNovVersion('nov-v1');
        onlineManager.setOnline(true);
        const refreshed = await v1Promise;
        await new Promise((resolve) => setTimeout(resolve, 60));

        expect(refreshed).toEqual({ version: 'nov-v1', items: [1, 2] });
        expect(metaFetchCount).toBe(1);
        expect(novedadesFetchCount).toBe(1);
      } finally {
        unsubReconnect2();
        unsubReconnect1();
        unsubNov();
        novObserver.destroy();
        unsubMeta2();
        metaObserver2.destroy();
        unsubMeta1();
        metaObserver1.destroy();
        queryClient.unmount();
        queryClient.clear();
      }
    }
  });

  it('falla rápido sin reintentos en frío offline, mantiene 2 reintentos online y reconoce AbortError cross-realm', async () => {
    const retryPredicate = (failureCount: number) =>
      !isBrowserOffline() && failureCount < 2;

    // 1. Offline: retry devuelve false en el primer fallo y la query alcanza estado error en 1 intento
    onlineManager.setOnline(false);
    expect(isBrowserOffline()).toBe(true);
    expect(retryPredicate(0)).toBe(false);

    const offlineClient = new QueryClient();
    let offlineAttempts = 0;
    const offlineObserver = new QueryObserver<string>(offlineClient, {
      queryKey: ['offline-cold-miss-test'],
      queryFn: async () => {
        offlineAttempts += 1;
        throw new TypeError('Failed to fetch');
      },
      networkMode: 'always',
      retry: retryPredicate,
      retryDelay: 5,
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error('Timeout esperando error rápido offline')),
          1000,
        );
        const unsub = offlineObserver.subscribe((result) => {
          if (result.isError) {
            clearTimeout(timeout);
            unsub();
            resolve();
          }
        });
      });
      expect(offlineAttempts).toBe(1);
    } finally {
      offlineObserver.destroy();
      offlineClient.clear();
    }

    // 2. Online: mantiene 2 reintentos (3 intentos totales antes de error) y detecta navigator.onLine === false
    onlineManager.setOnline(true);
    expect(isBrowserOffline()).toBe(false);
    expect(retryPredicate(0)).toBe(true);
    expect(retryPredicate(1)).toBe(true);
    expect(retryPredicate(2)).toBe(false);

    const onlineClient = new QueryClient();
    let onlineAttempts = 0;
    const onlineObserver = new QueryObserver<string>(onlineClient, {
      queryKey: ['online-retry-test'],
      queryFn: async () => {
        onlineAttempts += 1;
        throw new Error('HTTP 503');
      },
      networkMode: 'always',
      retry: retryPredicate,
      retryDelay: 5,
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error('Timeout esperando agotamiento de reintentos online')),
          2000,
        );
        const unsub = onlineObserver.subscribe((result) => {
          if (result.isError) {
            clearTimeout(timeout);
            unsub();
            resolve();
          }
        });
      });
      expect(onlineAttempts).toBe(3);
    } finally {
      onlineObserver.destroy();
      onlineClient.clear();
    }

    // 3. Cross-realm AbortError (objeto no-Error con name: 'AbortError') durante cache.put debe relanzarse, no tragarse como cuota
    const crossRealmAbort = {
      name: 'AbortError',
      message: 'Cross-realm DOMException AbortError',
    };
    const { storage } = createInMemoryCacheStorage({
      throwOnPut: crossRealmAbort as unknown as Error,
    });
    vi.stubGlobal('caches', storage);
    vi.stubGlobal('location', { href: 'https://lodix12.github.io/' });

    await expect(
      fetchJsonWithMetaCache({
        url: './data/novedades.json',
        expectedVersion: 'v-cross-realm|1',
        allowOfflineStale: false,
        parse: parseSimpleDoc,
        fetchImpl: vi.fn(
          async () =>
            new Response(JSON.stringify({ version: 'v1', items: [1] }), {
              status: 200,
            }),
        ),
      }),
    ).rejects.toBe(crossRealmAbort);
  });
});
