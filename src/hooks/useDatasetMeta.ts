import { useCallback, useSyncExternalStore } from 'react';
import {
  hashKey,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';

export const DATASET_META_QUERY_KEY = ['dataset-meta'] as const;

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

export function useDatasetMeta() {
  return useQuery<DatasetMetaPayload>({
    queryKey: DATASET_META_QUERY_KEY,
    queryFn: importDatasetMetaJson,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: 1,
  });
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
