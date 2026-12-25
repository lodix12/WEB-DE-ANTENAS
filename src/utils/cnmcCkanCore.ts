export const CNMC_CKAN_BASE_URL = 'https://catalogodatos.cnmc.es/api/3/action';
export const CNMC_BROWSER_CACHE_NAME = 'redes-moviles-espana-cnmc-v1';
export const CNMC_NA_VALUE = 'N/A';

export type CnmcFetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Pick<Response, 'ok' | 'status' | 'statusText' | 'json'>>;

export interface CnmcCkanMetadata {
  datasetName: string;
  datasetTitle: string;
  version: string;
  resourceId: string;
  resourceUrl: string;
  periodo: string;
  modified: string;
  issued: string;
  metadataModified: string;
  novedad: string;
  frecuencia: string;
  licenseTitle: string;
  licenseUrl: string;
  portalUrl: string;
  step1Url: string;
  step2Url: string;
}

export interface CnmcCkanDatasetSpec {
  datasetTypeId: string;
  datasetTitle: string;
  fallbackDatasetName: string;
  portalUrl: string;
  defaultFrequency: string;
  pageLimit: number;
}

export interface CnmcCacheBackend {
  read: (cacheKey: string) => Promise<unknown | null>;
  write: (cacheKey: string, payload: unknown) => Promise<void>;
}

interface CkanExtraEntry {
  key?: unknown;
  value?: unknown;
}

interface CkanResourceEntry {
  id?: unknown;
  format?: unknown;
  datastore_active?: unknown;
  url?: unknown;
}

interface CkanPackageEntry {
  name?: unknown;
  title?: unknown;
  version?: unknown;
  metadata_modified?: unknown;
  license_title?: unknown;
  license_url?: unknown;
  extras?: unknown;
  resources?: unknown;
}

function asTrimmedString(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function extractExtrasMap(rawExtras: unknown): Record<string, string> {
  const map: Record<string, string> = {};
  if (!Array.isArray(rawExtras)) return map;
  for (let i = 0; i < rawExtras.length; i++) {
    const entry = rawExtras[i] as CkanExtraEntry;
    if (entry && typeof entry === 'object' && typeof entry.key === 'string') {
      map[entry.key] = asTrimmedString(entry.value);
    }
  }
  return map;
}

function selectBestCkanPackage(
  candidates: unknown[],
  datasetTypeId: string,
): CkanPackageEntry | null {
  const valid = candidates.filter(
    (item): item is CkanPackageEntry =>
      Boolean(item) &&
      typeof item === 'object' &&
      !Array.isArray(item) &&
      Array.isArray((item as CkanPackageEntry).resources),
  );
  if (valid.length === 0) return null;

  valid.sort((a, b) => {
    const exA = extractExtrasMap(a.extras);
    const exB = extractExtrasMap(b.extras);
    const pubA = exA.estado?.toLowerCase() === 'publicado' ? 1 : 0;
    const pubB = exB.estado?.toLowerCase() === 'publicado' ? 1 : 0;
    if (pubA !== pubB) return pubB - pubA;

    const typeA = exA.idTipoDataSetBD === datasetTypeId ? 1 : 0;
    const typeB = exB.idTipoDataSetBD === datasetTypeId ? 1 : 0;
    if (typeA !== typeB) return typeB - typeA;

    const modA = asTrimmedString(a.metadata_modified) || exA.modified || '';
    const modB = asTrimmedString(b.metadata_modified) || exB.modified || '';
    return modB.localeCompare(modA);
  });

  return valid[0];
}

function selectActiveDatastoreResource(
  pkg: CkanPackageEntry,
): CkanResourceEntry {
  const rawList = Array.isArray(pkg.resources) ? pkg.resources : [];
  const valid = rawList.filter(
    (item): item is CkanResourceEntry =>
      Boolean(item) &&
      typeof item === 'object' &&
      !Array.isArray(item) &&
      asTrimmedString((item as CkanResourceEntry).id).length > 0,
  );

  if (valid.length === 0) {
    throw new Error('El paquete CNMC no contiene recursos consultables.');
  }

  const active = valid.find((res) => res.datastore_active === true);
  if (active) return active;

  const csv = valid.find(
    (res) => asTrimmedString(res.format).toUpperCase() === 'CSV',
  );
  return csv ?? valid[0];
}

export function buildCnmcStep1CandidateUrls(spec: CnmcCkanDatasetSpec): string[] {
  return [
    `${CNMC_CKAN_BASE_URL}/package_search?fq=${encodeURIComponent(
      `idTipoDataSetBD:${spec.datasetTypeId}`,
    )}&rows=10`,
    `${CNMC_CKAN_BASE_URL}/package_search?q=${encodeURIComponent(
      `"${spec.datasetTitle}"`,
    )}&rows=10`,
    `${CNMC_CKAN_BASE_URL}/package_show?id=${encodeURIComponent(
      spec.fallbackDatasetName,
    )}`,
  ];
}

export function buildCnmcDatastoreUrl(
  resourceId: string,
  limit: number,
  offset = 0,
): string {
  return `${CNMC_CKAN_BASE_URL}/datastore_search?resource_id=${encodeURIComponent(
    resourceId,
  )}&limit=${limit}&offset=${offset}`;
}

export function parseOptionalCnmcNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || typeof raw === 'boolean') {
    return null;
  }
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(',', '.');
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function normalizeCnmcDimensionText(raw: unknown): string {
  const cleaned = asTrimmedString(raw);
  if (!cleaned || cleaned.toUpperCase() === CNMC_NA_VALUE) {
    return CNMC_NA_VALUE;
  }
  return cleaned;
}

export function isValidCnmcMetadataObject(
  raw: unknown,
): raw is CnmcCkanMetadata {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const m = raw as Record<string, unknown>;
  return (
    typeof m.datasetName === 'string' &&
    typeof m.datasetTitle === 'string' &&
    typeof m.resourceId === 'string' &&
    m.resourceId.trim().length > 0
  );
}

export function normalizeCnmcMetadata(
  raw: CnmcCkanMetadata,
  spec: CnmcCkanDatasetSpec,
): CnmcCkanMetadata {
  return {
    datasetName: raw.datasetName,
    datasetTitle: raw.datasetTitle,
    version: raw.version ?? '',
    resourceId: raw.resourceId,
    resourceUrl: raw.resourceUrl ?? '',
    periodo: raw.periodo ?? '',
    modified: raw.modified ?? '',
    issued: raw.issued ?? '',
    metadataModified: raw.metadataModified ?? '',
    novedad: raw.novedad ?? '',
    frecuencia: raw.frecuencia || spec.defaultFrequency,
    licenseTitle: raw.licenseTitle || 'CC-BY-SA-4.0',
    licenseUrl: raw.licenseUrl || 'https://data.cnmc.es/condiciones-de-uso',
    portalUrl: raw.portalUrl || spec.portalUrl,
    step1Url: raw.step1Url || buildCnmcStep1CandidateUrls(spec)[0],
    step2Url: raw.step2Url || buildCnmcDatastoreUrl(raw.resourceId, spec.pageLimit, 0),
  };
}

/**
 * Paso 1 genérico de la API CKAN de CNMC|Data:
 * Localiza la última versión publicada y su `resource_id` activo en el Datastore.
 */
export async function resolveCnmcCkanResource(
  spec: CnmcCkanDatasetSpec,
  fetchImpl: CnmcFetchLike = (input, init) => fetch(input, init),
  signal?: AbortSignal,
): Promise<CnmcCkanMetadata> {
  const urls = buildCnmcStep1CandidateUrls(spec);
  let lastError: Error | null = null;

  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    try {
      const response = await fetchImpl(url, { signal });
      if (!response.ok) {
        lastError = new Error(
          `HTTP ${response.status} al consultar catálogo CNMC (${response.statusText || 'error'})`,
        );
        continue;
      }

      const body = (await response.json()) as {
        success?: unknown;
        result?: { results?: unknown[]; resources?: unknown[] } & CkanPackageEntry;
      };

      if (body?.success !== true || !body.result || typeof body.result !== 'object') {
        lastError = new Error('Respuesta CKAN inválida en el Paso 1.');
        continue;
      }

      const pkg = Array.isArray(body.result.results)
        ? selectBestCkanPackage(body.result.results, spec.datasetTypeId)
        : Array.isArray(body.result.resources)
          ? body.result
          : null;

      if (!pkg) {
        lastError = new Error('No se encontró ningún paquete publicado en CNMC.');
        continue;
      }

      const resource = selectActiveDatastoreResource(pkg);
      const resourceId = asTrimmedString(resource.id);
      const extras = extractExtrasMap(pkg.extras);

      return {
        datasetName: asTrimmedString(pkg.name) || spec.fallbackDatasetName,
        datasetTitle: asTrimmedString(pkg.title) || spec.datasetTitle,
        version: asTrimmedString(pkg.version),
        resourceId,
        resourceUrl: asTrimmedString(resource.url),
        periodo: extras.periodo ?? '',
        modified: extras.modified ?? '',
        issued: extras.issued ?? '',
        metadataModified: asTrimmedString(pkg.metadata_modified),
        novedad: extras.novedad ?? '',
        frecuencia: extras.frecuenciaActualizacion || spec.defaultFrequency,
        licenseTitle: asTrimmedString(pkg.license_title) || 'CC-BY-SA-4.0',
        licenseUrl:
          asTrimmedString(pkg.license_url) ||
          extras.license ||
          'https://data.cnmc.es/condiciones-de-uso',
        portalUrl: spec.portalUrl,
        step1Url: url,
        step2Url: buildCnmcDatastoreUrl(resourceId, spec.pageLimit, 0),
      };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw err;
      }
      lastError =
        err instanceof Error
          ? err
          : new Error('Error de red al consultar el catálogo CNMC.');
    }
  }

  throw (
    lastError ??
    new Error('No se pudo conectar con el catálogo CKAN de CNMC|Data.')
  );
}

/**
 * Paso 2 genérico de la API CKAN de CNMC|Data:
 * Descarga todas las páginas del Datastore hasta alcanzar `total`.
 */
export async function fetchCnmcDatastorePages<TRaw>(
  resourceId: string,
  fetchImpl: CnmcFetchLike = (input, init) => fetch(input, init),
  options: { pageLimit: number; signal?: AbortSignal },
): Promise<{ rawRecords: TRaw[]; totalRecords: number }> {
  const pageLimit = options.pageLimit;
  const rawRecords: TRaw[] = [];
  let offset = 0;
  let totalReported: number | null = null;

  while (true) {
    const url = buildCnmcDatastoreUrl(resourceId, pageLimit, offset);
    const response = await fetchImpl(url, { signal: options.signal });
    if (!response.ok) {
      throw new Error(
        `HTTP ${response.status} al consultar datastore CNMC (${response.statusText || 'error'})`,
      );
    }

    const body = (await response.json()) as {
      success?: unknown;
      result?: { total?: unknown; records?: unknown };
    };

    if (
      body?.success !== true ||
      !body.result ||
      !Array.isArray(body.result.records)
    ) {
      throw new Error('Respuesta CKAN inválida en datastore_search.');
    }

    const batch = body.result.records as TRaw[];
    if (totalReported === null) {
      totalReported =
        typeof body.result.total === 'number' &&
        Number.isFinite(body.result.total)
          ? body.result.total
          : batch.length;
    }

    for (let i = 0; i < batch.length; i++) {
      rawRecords.push(batch[i]);
    }

    if (
      batch.length === 0 ||
      rawRecords.length >= totalReported ||
      batch.length < pageLimit
    ) {
      break;
    }
    offset += batch.length;
  }

  return {
    rawRecords,
    totalRecords: totalReported ?? rawRecords.length,
  };
}

function buildCacheApiRequestUrl(cacheKey: string): string {
  return `https://cnmc-cache.local/${encodeURIComponent(cacheKey)}`;
}

function hasBrowserCacheApi(): boolean {
  return (
    typeof globalThis !== 'undefined' &&
    typeof globalThis.caches !== 'undefined' &&
    globalThis.caches !== null &&
    typeof globalThis.caches.open === 'function'
  );
}

export async function saveCnmcJsonToCacheApi(
  cacheKey: string,
  jsonString: string,
): Promise<void> {
  if (!hasBrowserCacheApi()) return;
  try {
    const cache = await globalThis.caches.open(CNMC_BROWSER_CACHE_NAME);
    const response = new Response(jsonString, {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
      },
    });
    await cache.put(buildCacheApiRequestUrl(cacheKey), response);
  } catch {
    // Silenciar errores de cuota o modo privado
  }
}

export async function readCnmcJsonFromCacheApi(
  cacheKey: string,
): Promise<unknown | null> {
  if (!hasBrowserCacheApi()) return null;
  try {
    const cache = await globalThis.caches.open(CNMC_BROWSER_CACHE_NAME);
    const match = await cache.match(buildCacheApiRequestUrl(cacheKey));
    if (!match) return null;
    return (await match.json()) as unknown;
  } catch {
    return null;
  }
}

export const defaultCnmcCacheApiBackend: CnmcCacheBackend = {
  read: (cacheKey) => readCnmcJsonFromCacheApi(cacheKey),
  write: (cacheKey, payload) =>
    saveCnmcJsonToCacheApi(cacheKey, JSON.stringify(payload)),
};

export function cnmcPayloadRecencyScore(payload: {
  metadata: CnmcCkanMetadata;
  fetchedAt: string;
}): string {
  return (
    payload.metadata.metadataModified ||
    payload.metadata.modified ||
    payload.fetchedAt ||
    ''
  );
}

export function pickMostRecentCnmcPayload<
  T extends { metadata: CnmcCkanMetadata; fetchedAt: string },
>(cached: T | null, fallback: T | null): T | null {
  if (cached && fallback) {
    return cnmcPayloadRecencyScore(cached) >= cnmcPayloadRecencyScore(fallback)
      ? cached
      : fallback;
  }
  return cached ?? fallback;
}

export function escapeCnmcCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\n\r;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function triggerCnmcBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
