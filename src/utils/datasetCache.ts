import type { DatasetMetaPayload } from '../hooks/useDatasetMeta';

export const DATASET_CACHE_NAME = 'redes-moviles-espana-datasets-v1';

export type DatasetCacheKey =
  | 'antenas'
  | 'novedades'
  | 'eliminaciones'
  | 'unico5g'
  | 'redesMuyRurales5g'
  | 'unico-backhaul';

export interface DatasetJsonImportOptions {
  expectedVersion?: string | null;
  allowOfflineStale?: boolean;
  useBrowserCache?: boolean;
  signal?: AbortSignal;
}

export interface FetchJsonWithMetaCacheParams<T> {
  url: string;
  expectedVersion: string | null;
  allowOfflineStale: boolean;
  parse: (raw: unknown) => T;
  fetchImpl?: typeof fetch;
  formatHttpError?: (status: number) => string;
  signal?: AbortSignal;
}

export function createDatasetAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('The operation was aborted.', 'AbortError');
  }
  const error = new Error('The operation was aborted.');
  error.name = 'AbortError';
  return error;
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}

export function isDatasetCacheAvailable(): boolean {
  return (
    typeof globalThis !== 'undefined' &&
    typeof globalThis.caches !== 'undefined' &&
    globalThis.caches !== null &&
    typeof globalThis.caches.open === 'function'
  );
}

/**
 * Resuelve la clave de versión determinista para cada dataset gestionado en `meta.json`.
 * Para `eliminaciones` incluye `meta.antenas.updatedAt` para invalidar tras `--refresh-eliminaciones-census`.
 * Para `unico5g` y `redesMuyRurales5g` devuelve `null` cuando `declaredUpdatedAt === null` (sin versión persistida fiable).
 */
export function resolveDatasetVersionFromMeta(
  meta: DatasetMetaPayload,
  key: DatasetCacheKey,
): string | null {
  switch (key) {
    case 'antenas': {
      const updatedAt = meta.antenas.updatedAt.trim();
      return updatedAt.length > 0 ? `${updatedAt}|${meta.antenas.total}` : null;
    }
    case 'novedades': {
      const updatedAt = meta.novedades.updatedAt.trim();
      return updatedAt.length > 0
        ? `${updatedAt}|${meta.novedades.latestScanCount}`
        : null;
    }
    case 'eliminaciones': {
      const updatedAt = meta.eliminaciones.updatedAt.trim();
      const antenasUpdatedAt = meta.antenas.updatedAt.trim();
      return updatedAt.length > 0
        ? `${updatedAt}|${meta.eliminaciones.latestScanCount}|${antenasUpdatedAt}`
        : null;
    }
    case 'unico5g': {
      if (meta.unico5g.declaredUpdatedAt === null) {
        return null;
      }
      const declaredUpdatedAt = meta.unico5g.declaredUpdatedAt.trim();
      return declaredUpdatedAt.length > 0
        ? `${declaredUpdatedAt}|${meta.unico5g.total}`
        : null;
    }
    case 'redesMuyRurales5g': {
      if (
        !meta.redesMuyRurales5g ||
        meta.redesMuyRurales5g.declaredUpdatedAt === null
      ) {
        return null;
      }
      const declaredUpdatedAt = meta.redesMuyRurales5g.declaredUpdatedAt.trim();
      return declaredUpdatedAt.length > 0
        ? `${declaredUpdatedAt}|${meta.redesMuyRurales5g.total}`
        : null;
    }
    case 'unico-backhaul': {
      if (
        !meta.unicoBackhaul ||
        meta.unicoBackhaul.declaredUpdatedAt === null
      ) {
        return null;
      }
      const declaredUpdatedAt = meta.unicoBackhaul.declaredUpdatedAt.trim();
      return declaredUpdatedAt.length > 0
        ? `${declaredUpdatedAt}|${meta.unicoBackhaul.total}`
        : null;
    }
  }
}

function resolveBaseHref(): string {
  const loc = globalThis.location;
  if (loc && typeof loc.href === 'string' && loc.href.length > 0) {
    return loc.href;
  }
  return 'https://local.invalid/';
}

function resolveAbsoluteDatasetUrl(url: string): URL {
  return new URL(url, resolveBaseHref());
}

export function buildVersionedDatasetCacheUrl(
  url: string,
  version: string,
): string {
  const parsed = resolveAbsoluteDatasetUrl(url);
  parsed.search = `?v=${encodeURIComponent(version)}`;
  return parsed.toString();
}

function matchesSameDatasetPath(entryUrl: string, target: URL): boolean {
  try {
    const parsed = new URL(entryUrl, target.origin);
    return parsed.origin === target.origin && parsed.pathname === target.pathname;
  } catch {
    return false;
  }
}

async function openDatasetCacheSafe(): Promise<Cache | null> {
  if (!isDatasetCacheAvailable()) {
    return null;
  }
  try {
    return await globalThis.caches.open(DATASET_CACHE_NAME);
  } catch {
    return null;
  }
}

async function readAndValidateCachedResponse<T>(
  cache: Cache,
  requestOrUrl: Request | string,
  parse: (raw: unknown) => T,
): Promise<T | null> {
  let cachedResponse: Response | undefined;
  try {
    cachedResponse = await cache.match(requestOrUrl);
  } catch {
    return null;
  }

  if (!cachedResponse) {
    return null;
  }

  try {
    const raw: unknown = await cachedResponse.json();
    return parse(raw);
  } catch {
    // Entrada corrupta o incompatible con el esquema actual: expulsar y recuperar de red
    try {
      await cache.delete(requestOrUrl);
    } catch {
      // Ignorar errores al purgar entrada corrupta
    }
    return null;
  }
}

async function findLatestStaleCachedDataset<T>(
  cache: Cache,
  targetUrl: URL,
  parse: (raw: unknown) => T,
): Promise<T | null> {
  let keys: readonly Request[];
  try {
    keys = await cache.keys();
  } catch {
    return null;
  }

  for (let i = keys.length - 1; i >= 0; i--) {
    const req = keys[i];
    if (!matchesSameDatasetPath(req.url, targetUrl)) {
      continue;
    }
    const parsed = await readAndValidateCachedResponse(cache, req, parse);
    if (parsed !== null) {
      return parsed;
    }
  }

  return null;
}

/**
 * Carga un dataset JSON respaldado por Cache Storage API e indexado por versión de `meta.json`.
 * - En acierto exacto (`?v=<encodedVersion>`): 0 bytes de red.
 * - En fallo de validación de caché: purga entrada corrupta y descarga de red.
 * - En fallo de `meta.json` sin conexión (`allowOfflineStale: true`): devuelve la última copia válida en caché.
 * - Al actualizar versión: valida `parse(raw)` antes de tocar caché, purga versiones previas del mismo dataset
 *   para no duplicar ~40 MB en móvil y captura silenciosamente `QuotaExceededError`/modo privado.
 */
export async function fetchJsonWithMetaCache<T>(
  params: FetchJsonWithMetaCacheParams<T>,
): Promise<T> {
  const {
    url,
    expectedVersion,
    allowOfflineStale,
    parse,
    fetchImpl,
    formatHttpError,
    signal,
  } = params;

  if (signal?.aborted) {
    throw createDatasetAbortError();
  }

  const doFetch = fetchImpl ?? globalThis.fetch;
  const cache = await openDatasetCacheSafe();

  if (signal?.aborted) {
    throw createDatasetAbortError();
  }

  if (cache !== null) {
    const targetUrl = resolveAbsoluteDatasetUrl(url);

    if (expectedVersion !== null) {
      const versionedKey = buildVersionedDatasetCacheUrl(url, expectedVersion);
      const cachedHit = await readAndValidateCachedResponse(
        cache,
        versionedKey,
        parse,
      );
      if (cachedHit !== null) {
        return cachedHit;
      }
    } else if (allowOfflineStale) {
      const staleHit = await findLatestStaleCachedDataset(
        cache,
        targetUrl,
        parse,
      );
      if (staleHit !== null) {
        return staleHit;
      }
    }
  }

  if (signal?.aborted) {
    throw createDatasetAbortError();
  }

  const response = await doFetch(url, {
    headers: { Accept: 'application/json' },
    cache: 'no-cache',
    signal,
  });
  if (!response.ok) {
    const message = formatHttpError
      ? formatHttpError(response.status)
      : `No se pudo descargar el dataset (${url}, HTTP ${response.status})`;
    throw new Error(message);
  }

  const shouldStore = cache !== null && expectedVersion !== null;
  const responseToCache =
    shouldStore && typeof response.clone === 'function'
      ? response.clone()
      : null;

  const raw: unknown = await response.json();
  const parsed = parse(raw);

  if (signal?.aborted) {
    throw createDatasetAbortError();
  }

  if (cache !== null && expectedVersion !== null && responseToCache !== null) {
    const targetUrl = resolveAbsoluteDatasetUrl(url);
    const versionedKey = buildVersionedDatasetCacheUrl(url, expectedVersion);
    try {
      const existingKeys = await cache.keys();
      if (signal?.aborted) {
        throw createDatasetAbortError();
      }
      await Promise.all(
        existingKeys
          .filter(
            (req) =>
              matchesSameDatasetPath(req.url, targetUrl) &&
              req.url !== versionedKey,
          )
          .map((req) => cache.delete(req)),
      );
      if (signal?.aborted) {
        throw createDatasetAbortError();
      }
      await cache.put(versionedKey, responseToCache);
    } catch (error) {
      if (signal?.aborted || isAbortError(error)) {
        throw error;
      }
      // Degradación silenciosa ante QuotaExceededError o restricciones de modo privado (Safari)
    }
  }

  return parsed;
}
