import { useCallback, useEffect, useSyncExternalStore } from 'react';
import {
  hashKey,
  onlineManager,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  resolveDatasetVersionFromMeta,
  type DatasetCacheKey,
} from '../utils/datasetCache';

export const DATASET_META_QUERY_KEY = ['dataset-meta'] as const;
export const DATASET_META_STALE_TIME_MS = 5 * 60 * 1000;

const DATASET_META_QUERY_HASH = hashKey(DATASET_META_QUERY_KEY);

const DATASET_QUERY_KEYS_BY_CACHE_KEY: Readonly<
  Record<DatasetCacheKey, readonly [string]>
> = {
  antenas: ['antenas-dataset'],
  novedades: ['novedades-dataset'],
  eliminaciones: ['eliminaciones-dataset'],
  unico5g: ['unico-5g-dataset'],
  redesMuyRurales5g: ['redes-muy-rurales-5g-dataset'],
  'unico-backhaul': ['unico-backhaul'],
};

const DATASET_CACHE_KEYS: readonly DatasetCacheKey[] = [
  'antenas',
  'novedades',
  'eliminaciones',
  'unico5g',
  'redesMuyRurales5g',
  'unico-backhaul',
];

type OfflineStaleFallbackTarget = DatasetCacheKey | 'all';

const LAST_SEEN_DATASET_META_BY_CLIENT = new WeakMap<
  QueryClient,
  DatasetMetaPayload
>();
const DATASET_META_WATCHER_CLIENTS = new WeakSet<QueryClient>();
const OFFLINE_STALE_FALLBACK_KEYS_BY_CLIENT = new WeakMap<
  QueryClient,
  Set<OfflineStaleFallbackTarget>
>();

function recordOfflineStaleFallback(
  queryClient: QueryClient,
  datasetKey?: DatasetCacheKey,
): void {
  let keys = OFFLINE_STALE_FALLBACK_KEYS_BY_CLIENT.get(queryClient);
  if (!keys) {
    keys = new Set<OfflineStaleFallbackTarget>();
    OFFLINE_STALE_FALLBACK_KEYS_BY_CLIENT.set(queryClient, keys);
  }
  keys.add(datasetKey ?? 'all');
}

/**
 * Sincroniza el estado inicial de `onlineManager` de TanStack Query con `navigator.onLine`
 * para que un arranque en frío sin conexión permita detectar después el evento `'online'`.
 */
function syncOnlineManagerWithNavigator(): void {
  if (
    typeof navigator !== 'undefined' &&
    navigator.onLine === false &&
    onlineManager.isOnline()
  ) {
    onlineManager.setOnline(false);
  }
}

export function isBrowserOffline(): boolean {
  return (
    !onlineManager.isOnline() ||
    (typeof navigator !== 'undefined' && navigator.onLine === false)
  );
}

syncOnlineManagerWithNavigator();

export interface DatasetMetaPayload {
  schemaVersion: 1;
  generatedAt: string;
  antenas: {
    total: number;
    updatedAt: string;
  };
  novedades: {
    latestScanCount: number;
    updatedAt: string;
  };
  eliminaciones: {
    latestScanCount: number;
    updatedAt: string;
  };
  unico5g: {
    total: number;
    declaredUpdatedAt: string | null;
  };
  redesMuyRurales5g?: {
    total: number;
    declaredUpdatedAt: string | null;
  };
  unicoBackhaul?: {
    total: number;
    declaredUpdatedAt: string | null;
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonNegativeFiniteInteger(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 0
  );
}

/**
 * Valida estrictamente el manifiesto compacto `public/data/meta.json` (~330 B)
 * rechazando cualquier objeto incompleto o colección GeoJSON.
 */
export function parseDatasetMetaJson(raw: unknown): DatasetMetaPayload {
  if (!isPlainRecord(raw)) {
    throw new Error(
      'Formato inválido: se esperaba un objeto con el esquema compacto de metadatos (data/meta.json).',
    );
  }

  if (
    raw.type === 'FeatureCollection' ||
    raw.type === 'Feature' ||
    Array.isArray(raw.features)
  ) {
    throw new Error(
      'Formato GeoJSON (FeatureCollection) no admitido en data/meta.json.',
    );
  }

  if (raw.schemaVersion !== 1 || typeof raw.generatedAt !== 'string') {
    throw new Error(
      'Esquema inválido en data/meta.json: se esperaba schemaVersion=1 y generatedAt string.',
    );
  }

  const { antenas, novedades, eliminaciones, unico5g } = raw;
  if (
    !isPlainRecord(antenas) ||
    !isNonNegativeFiniteInteger(antenas.total) ||
    typeof antenas.updatedAt !== 'string' ||
    !isPlainRecord(novedades) ||
    !isNonNegativeFiniteInteger(novedades.latestScanCount) ||
    typeof novedades.updatedAt !== 'string' ||
    !isPlainRecord(eliminaciones) ||
    !isNonNegativeFiniteInteger(eliminaciones.latestScanCount) ||
    typeof eliminaciones.updatedAt !== 'string' ||
    !isPlainRecord(unico5g) ||
    !isNonNegativeFiniteInteger(unico5g.total) ||
    (unico5g.declaredUpdatedAt !== null &&
      typeof unico5g.declaredUpdatedAt !== 'string')
  ) {
    throw new Error(
      'Esquema inválido en data/meta.json: faltan bloques obligatorios (antenas, novedades, eliminaciones, unico5g).',
    );
  }

  let parsedRedesMuyRurales5g:
    | { total: number; declaredUpdatedAt: string | null }
    | undefined;
  if (raw.redesMuyRurales5g !== undefined) {
    const rmr = raw.redesMuyRurales5g;
    if (
      !isPlainRecord(rmr) ||
      !isNonNegativeFiniteInteger(rmr.total) ||
      (rmr.declaredUpdatedAt !== null &&
        typeof rmr.declaredUpdatedAt !== 'string')
    ) {
      throw new Error(
        'Esquema inválido en data/meta.json: bloque redesMuyRurales5g mal formado.',
      );
    }
    parsedRedesMuyRurales5g = {
      total: rmr.total,
      declaredUpdatedAt: rmr.declaredUpdatedAt,
    };
  }

  let parsedUnicoBackhaul:
    | { total: number; declaredUpdatedAt: string | null }
    | undefined;
  if (raw.unicoBackhaul !== undefined) {
    const ubh = raw.unicoBackhaul;
    if (
      !isPlainRecord(ubh) ||
      !isNonNegativeFiniteInteger(ubh.total) ||
      (ubh.declaredUpdatedAt !== null &&
        typeof ubh.declaredUpdatedAt !== 'string')
    ) {
      throw new Error(
        'Esquema inválido en data/meta.json: bloque unicoBackhaul mal formado.',
      );
    }
    parsedUnicoBackhaul = {
      total: ubh.total,
      declaredUpdatedAt: ubh.declaredUpdatedAt,
    };
  }

  return {
    schemaVersion: 1,
    generatedAt: raw.generatedAt,
    antenas: {
      total: antenas.total,
      updatedAt: antenas.updatedAt,
    },
    novedades: {
      latestScanCount: novedades.latestScanCount,
      updatedAt: novedades.updatedAt,
    },
    eliminaciones: {
      latestScanCount: eliminaciones.latestScanCount,
      updatedAt: eliminaciones.updatedAt,
    },
    unico5g: {
      total: unico5g.total,
      declaredUpdatedAt: unico5g.declaredUpdatedAt,
    },
    ...(parsedRedesMuyRurales5g !== undefined
      ? { redesMuyRurales5g: parsedRedesMuyRurales5g }
      : {}),
    ...(parsedUnicoBackhaul !== undefined
      ? { unicoBackhaul: parsedUnicoBackhaul }
      : {}),
  };
}

/**
 * Descarga el manifiesto ligero `data/meta.json` (~330 B) para nutrir los contadores
 * del encabezado y totales de progreso sin descargar los datasets pesados.
 */
export async function importDatasetMetaJson(): Promise<DatasetMetaPayload> {
  const baseUrl = import.meta.env.BASE_URL || './';
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const response = await fetch(`${normalizedBase}data/meta.json`, {
    headers: { Accept: 'application/json' },
    cache: 'no-cache',
  });
  if (!response.ok) {
    throw new Error(
      `No se pudo importar el manifiesto de metadatos (HTTP ${response.status})`,
    );
  }
  const raw: unknown = await response.json();
  return parseDatasetMetaJson(raw);
}

/**
 * Compara la nueva instantánea de `meta.json` frente a la última vista en este `QueryClient`
 * e invalida selectivamente los datasets cuya versión haya cambiado, así como los datasets
 * concretos cargados previamente mediante respaldo *stale-if-offline* al recuperarse la conectividad.
 * Mientras el navegador esté sin conexión no consume el registro de respaldo ni invalida datasets en RAM.
 */
export function reconcileDatasetMetaVersions(
  queryClient: QueryClient,
  nextMeta: DatasetMetaPayload,
): readonly DatasetCacheKey[] {
  if (isBrowserOffline()) {
    return [];
  }

  const prevMeta = LAST_SEEN_DATASET_META_BY_CLIENT.get(queryClient);
  LAST_SEEN_DATASET_META_BY_CLIENT.set(queryClient, nextMeta);

  const keysToInvalidate = new Set<DatasetCacheKey>();

  if (prevMeta) {
    for (let i = 0; i < DATASET_CACHE_KEYS.length; i++) {
      const key = DATASET_CACHE_KEYS[i];
      const prevVersion = resolveDatasetVersionFromMeta(prevMeta, key);
      const nextVersion = resolveDatasetVersionFromMeta(nextMeta, key);
      if (prevVersion !== nextVersion) {
        keysToInvalidate.add(key);
      }
    }
  }

  const offlineFallbackKeys =
    OFFLINE_STALE_FALLBACK_KEYS_BY_CLIENT.get(queryClient);
  if (offlineFallbackKeys) {
    OFFLINE_STALE_FALLBACK_KEYS_BY_CLIENT.delete(queryClient);
    const queryCache = queryClient.getQueryCache();
    if (offlineFallbackKeys.has('all')) {
      for (let i = 0; i < DATASET_CACHE_KEYS.length; i++) {
        const key = DATASET_CACHE_KEYS[i];
        const queryKey = DATASET_QUERY_KEYS_BY_CACHE_KEY[key];
        if (queryCache.find({ queryKey })) {
          keysToInvalidate.add(key);
        }
      }
    } else {
      for (const fallbackTarget of offlineFallbackKeys) {
        if (fallbackTarget === 'all') {
          continue;
        }
        const queryKey = DATASET_QUERY_KEYS_BY_CACHE_KEY[fallbackTarget];
        if (queryCache.find({ queryKey })) {
          keysToInvalidate.add(fallbackTarget);
        }
      }
    }
  }

  const changedKeys = Array.from(keysToInvalidate);
  for (let i = 0; i < changedKeys.length; i++) {
    const queryKey = DATASET_QUERY_KEYS_BY_CACHE_KEY[changedKeys[i]];
    void queryClient.invalidateQueries({ queryKey });
  }

  return changedKeys;
}

function ensureDatasetMetaVersionWatcher(queryClient: QueryClient): void {
  syncOnlineManagerWithNavigator();
  if (DATASET_META_WATCHER_CLIENTS.has(queryClient)) {
    return;
  }
  DATASET_META_WATCHER_CLIENTS.add(queryClient);

  const initialMeta =
    queryClient.getQueryData<DatasetMetaPayload>(DATASET_META_QUERY_KEY);
  if (initialMeta && !LAST_SEEN_DATASET_META_BY_CLIENT.has(queryClient)) {
    LAST_SEEN_DATASET_META_BY_CLIENT.set(queryClient, initialMeta);
  }

  queryClient.getQueryCache().subscribe((event) => {
    if (
      event.query.queryHash !== DATASET_META_QUERY_HASH ||
      event.type !== 'updated' ||
      event.action.type !== 'success'
    ) {
      return;
    }
    const nextMeta = event.query.state.data as DatasetMetaPayload | undefined;
    if (nextMeta) {
      reconcileDatasetMetaVersions(queryClient, nextMeta);
    }
  });
}

/**
 * Suscribe la reconexión de red (`onlineManager`) para revalidar `meta.json` una sola vez
 * (`cancelRefetch: false`) si algún dataset recurrió al respaldo *stale-if-offline*.
 */
export function subscribeDatasetMetaReconnectReconciliation(
  queryClient: QueryClient,
): () => void {
  ensureDatasetMetaVersionWatcher(queryClient);
  return onlineManager.subscribe((isOnline) => {
    if (isOnline && OFFLINE_STALE_FALLBACK_KEYS_BY_CLIENT.has(queryClient)) {
      void queryClient.invalidateQueries(
        {
          queryKey: DATASET_META_QUERY_KEY,
          refetchType: 'active',
        },
        { cancelRefetch: false },
      );
    }
  });
}

/**
 * Obtiene `meta.json` compartiendo la misma query en vuelo del `QueryClient` (single-flight).
 * Si el navegador está sin conexión o falla la red/HTTP, registra el dataset concreto afectado
 * para respaldo *stale-if-offline* y devuelve `null` de inmediato sin bloquearse en una query pausada.
 */
export async function resolveDatasetMetaFromQueryClient(
  queryClient: QueryClient,
  datasetKey?: DatasetCacheKey,
): Promise<DatasetMetaPayload | null> {
  ensureDatasetMetaVersionWatcher(queryClient);
  if (isBrowserOffline()) {
    recordOfflineStaleFallback(queryClient, datasetKey);
    return null;
  }
  try {
    return await queryClient.fetchQuery<DatasetMetaPayload>({
      queryKey: DATASET_META_QUERY_KEY,
      queryFn: importDatasetMetaJson,
      staleTime: DATASET_META_STALE_TIME_MS,
      gcTime: Infinity,
    });
  } catch {
    recordOfflineStaleFallback(queryClient, datasetKey);
    return null;
  }
}

export function useDatasetMeta() {
  const queryClient = useQueryClient();
  const query = useQuery<DatasetMetaPayload>({
    queryKey: DATASET_META_QUERY_KEY,
    queryFn: () => {
      ensureDatasetMetaVersionWatcher(queryClient);
      return importDatasetMetaJson();
    },
    staleTime: DATASET_META_STALE_TIME_MS,
    gcTime: Infinity,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    retry: 1,
  });

  useEffect(() => {
    ensureDatasetMetaVersionWatcher(queryClient);
  }, [queryClient]);

  useEffect(() => {
    return subscribeDatasetMetaReconnectReconciliation(queryClient);
  }, [queryClient]);

  return query;
}

function readPassiveQueryDataByHash<T>(
  queryClient: QueryClient,
  targetHash: string,
): T | undefined {
  return queryClient.getQueryCache().get(targetHash)?.state.data as
    | T
    | undefined;
}

function subscribePassiveQueryDataByHash(
  queryClient: QueryClient,
  targetHash: string,
  onStoreChange: () => void,
): () => void {
  return queryClient.getQueryCache().subscribe((event) => {
    if (event.query.queryHash === targetHash) {
      onStoreChange();
    }
  });
}

export function readPassiveQueryData<T>(
  queryClient: QueryClient,
  queryKey: readonly unknown[],
): T | undefined {
  return readPassiveQueryDataByHash<T>(queryClient, hashKey(queryKey));
}

export function subscribePassiveQueryData(
  queryClient: QueryClient,
  queryKey: readonly unknown[],
  onStoreChange: () => void,
): () => void {
  return subscribePassiveQueryDataByHash(
    queryClient,
    hashKey(queryKey),
    onStoreChange,
  );
}

/**
 * Lee pasivamente un valor ya presente en el `QueryCache` de TanStack Query
 * mediante `useSyncExternalStore`, sin crear `QueryObserver` ni disparar peticiones
 * de red ni generar entradas fantasma en caché. Compatible 100 % con SSR y SPA.
 */
export function usePassiveQueryData<T>(
  queryKey: readonly unknown[],
): T | undefined {
  const queryClient = useQueryClient();
  const targetHash = hashKey(queryKey);

  const subscribe = useCallback(
    (onStoreChange: () => void) =>
      subscribePassiveQueryDataByHash(queryClient, targetHash, onStoreChange),
    [queryClient, targetHash],
  );

  const getSnapshot = useCallback(
    () => readPassiveQueryDataByHash<T>(queryClient, targetHash),
    [queryClient, targetHash],
  );

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

interface LatestScanRowLike {
  tipo: string;
  scanId?: string;
  scannedAt: string;
}

type LatestScanDatasetLike<K extends 'novedades' | 'eliminaciones'> = {
  scanId: string;
  previousScanAt: string | null;
  isBaselineScan?: boolean;
  total: number;
} & Partial<Record<K, readonly LatestScanRowLike[]>>;

function safeScanTimestampMs(scannedAt: string): number {
  const ms = Date.parse(scannedAt);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Calcula el total de registros del último escaneo de un dataset de Novedades o
 * Eliminaciones ya cacheado, con paridad exacta respecto a
 * `computeLatestScanNovedadesCounts` / `computeLatestScanEliminacionesCounts` y
 * cero imports de los hooks pesados.
 */
export function computeLatestScanRowsTotal<
  K extends 'novedades' | 'eliminaciones',
>(
  dataset: LatestScanDatasetLike<K> | null | undefined,
  rowsKey: K,
): number {
  if (!dataset || dataset.isBaselineScan) {
    return 0;
  }

  const rawRows = dataset[rowsKey];
  const rows = Array.isArray(rawRows) ? rawRows : [];
  if (rows.length === 0) {
    return Math.max(0, dataset.total ?? 0);
  }

  const targetScanId = dataset.scanId?.trim() ?? '';
  const prevCutoffMs = dataset.previousScanAt
    ? safeScanTimestampMs(dataset.previousScanAt)
    : 0;

  let count = 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowScanId = row.scanId?.trim() ?? '';
    let isLatest: boolean;
    if (rowScanId.length > 0 && targetScanId.length > 0) {
      isLatest = rowScanId === targetScanId;
    } else {
      const rowMs = row.scannedAt ? safeScanTimestampMs(row.scannedAt) : 0;
      isLatest = prevCutoffMs > 0 && rowMs > 0 ? rowMs > prevCutoffMs : true;
    }
    if (!isLatest) {
      continue;
    }
    if (row.tipo === 'antena' || row.tipo === 'frecuencia') {
      count += 1;
    }
  }

  return count;
}

export interface ActiveScanHeaderStatus {
  state: string;
  scanId?: string;
  recordNovedades?: boolean;
  liveNovedadesCount?: number;
  liveEliminacionesCount?: number;
}

/**
 * Resuelve el contador de novedades o eliminaciones para el menú lateral (`AppHeader`).
 * Mientras haya un escaneo activo (`running`/`handoff`) con registro de novedades habilitado,
 * refleja el conteo en vivo del escaneo en curso (0 si aún no ha detectado novedades/bajas)
 * en lugar de arrastrar el badge del escaneo anterior.
 */
export function resolveActiveScanLatestCount<
  K extends 'novedades' | 'eliminaciones',
>(
  cachedDataset: LatestScanDatasetLike<K> | null | undefined,
  metaLatestScanCount: number | null | undefined,
  rowsKey: K,
  activeScanStatus?: ActiveScanHeaderStatus | null,
): number {
  const staticCount = cachedDataset
    ? computeLatestScanRowsTotal(cachedDataset, rowsKey)
    : Math.max(0, metaLatestScanCount ?? 0);

  if (
    !activeScanStatus ||
    (activeScanStatus.state !== 'running' &&
      activeScanStatus.state !== 'handoff') ||
    activeScanStatus.recordNovedades === false
  ) {
    return staticCount;
  }

  const liveCountRaw =
    rowsKey === 'novedades'
      ? activeScanStatus.liveNovedadesCount
      : activeScanStatus.liveEliminacionesCount;
  const liveCount =
    typeof liveCountRaw === 'number' && Number.isFinite(liveCountRaw)
      ? Math.max(0, Math.round(liveCountRaw))
      : 0;

  const activeScanId = activeScanStatus.scanId?.trim() ?? '';
  const datasetScanId = cachedDataset?.scanId?.trim() ?? '';
  if (
    cachedDataset &&
    activeScanId.length > 0 &&
    datasetScanId === activeScanId
  ) {
    return Math.max(staticCount, liveCount);
  }

  return liveCount;
}
