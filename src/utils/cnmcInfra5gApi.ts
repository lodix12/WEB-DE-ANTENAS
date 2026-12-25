import {
  CNMC_INFRA5G_METRIC_ORDER,
  CNMC_INFRA5G_NA_KEY,
  type CnmcInfra5gCompactRecord,
  type CnmcInfra5gDatasetPayload,
  type CnmcInfra5gFallbackFilePayload,
  type CnmcInfra5gMetricKey,
  type CnmcInfra5gRawRecord,
  type CnmcInfra5gRecord,
} from '../types/cnmcInfra5g';
import {
  buildCnmcDatastoreUrl,
  defaultCnmcCacheApiBackend,
  fetchCnmcDatastorePages,
  isValidCnmcMetadataObject,
  normalizeCnmcDimensionText,
  normalizeCnmcMetadata,
  parseOptionalCnmcNumber,
  pickMostRecentCnmcPayload,
  resolveCnmcCkanResource,
  type CnmcCacheBackend,
  type CnmcCkanDatasetSpec,
  type CnmcFetchLike,
} from './cnmcCkanCore';

export const CNMC_INFRA5G_PORTAL_URL =
  'https://data.cnmc.es/telecomunicaciones-sector-audiovisual/infraestructura-movil/indicadores-trimestrales-red-movil';
export const CNMC_INFRA5G_DATASET_TYPE_ID = '285';
export const CNMC_INFRA5G_DATASET_TITLE =
  'Indicadores trimestrales de red móvil por tecnología';
export const CNMC_INFRA5G_FALLBACK_DATASET_NAME = 'ds_24559_1';
export const CNMC_INFRA5G_PAGE_LIMIT = 5000;
export const CNMC_INFRA5G_CACHE_KEY = 'cnmc-infraestructuras-5g';
export const CNMC_INFRA5G_FALLBACK_JSON_URL =
  './data/cnmc-infraestructuras-5g.json';

export const CNMC_INFRA5G_SPEC: CnmcCkanDatasetSpec = {
  datasetTypeId: CNMC_INFRA5G_DATASET_TYPE_ID,
  datasetTitle: CNMC_INFRA5G_DATASET_TITLE,
  fallbackDatasetName: CNMC_INFRA5G_FALLBACK_DATASET_NAME,
  portalUrl: CNMC_INFRA5G_PORTAL_URL,
  defaultFrequency: 'Trimestral',
  pageLimit: CNMC_INFRA5G_PAGE_LIMIT,
};

const QUARTER_PATTERN = /^(\d{4})T([1-4])$/;

export function parseQuarterSortKey(quarter: string): number | null {
  const match = QUARTER_PATTERN.exec(quarter.trim().toUpperCase());
  if (!match) return null;
  const year = Number.parseInt(match[1], 10);
  const q = Number.parseInt(match[2], 10);
  return year * 10 + q;
}

export function normalizeCnmcInfra5gRawRecord(
  raw: CnmcInfra5gRawRecord,
): CnmcInfra5gRecord | null {
  const trimestre =
    typeof raw.trimestre === 'string'
      ? raw.trimestre.trim().toUpperCase()
      : '';
  if (parseQuarterSortKey(trimestre) === null) return null;

  const lineas_o_accesos = parseOptionalCnmcNumber(raw.lineas_o_accesos);
  const estaciones_base = parseOptionalCnmcNumber(raw.estaciones_base);
  const trafico_de_datos = parseOptionalCnmcNumber(raw.trafico_de_datos);
  const nodos_radio = parseOptionalCnmcNumber(raw.nodos_radio);

  if (
    lineas_o_accesos === null &&
    estaciones_base === null &&
    trafico_de_datos === null &&
    nodos_radio === null
  ) {
    return null;
  }

  return {
    trimestre,
    servicio: normalizeCnmcDimensionText(raw.servicio),
    concepto: normalizeCnmcDimensionText(raw.concepto),
    operador: normalizeCnmcDimensionText(raw.operador),
    tipoDeTrafico: normalizeCnmcDimensionText(raw.tipo_de_trafico),
    tipoDeContrato: normalizeCnmcDimensionText(raw.tipo_de_contrato),
    tecnologia: normalizeCnmcDimensionText(raw.tecnologia_de_acceso),
    frecuencia: normalizeCnmcDimensionText(raw.frecuencia),
    lineas_o_accesos,
    estaciones_base,
    trafico_de_datos,
    nodos_radio,
  };
}

export function expandCnmcInfra5gCompactRecord(
  compact: CnmcInfra5gCompactRecord,
): CnmcInfra5gRecord | null {
  if (!compact || typeof compact !== 'object' || typeof compact.t !== 'string') {
    return null;
  }
  const trimestre = compact.t.trim().toUpperCase();
  if (parseQuarterSortKey(trimestre) === null) return null;

  const lineas_o_accesos = parseOptionalCnmcNumber(compact.lineas_o_accesos);
  const estaciones_base = parseOptionalCnmcNumber(compact.estaciones_base);
  const trafico_de_datos = parseOptionalCnmcNumber(compact.trafico_de_datos);
  const nodos_radio = parseOptionalCnmcNumber(compact.nodos_radio);

  if (
    lineas_o_accesos === null &&
    estaciones_base === null &&
    trafico_de_datos === null &&
    nodos_radio === null
  ) {
    return null;
  }

  return {
    trimestre,
    servicio: normalizeCnmcDimensionText(compact.s),
    concepto: normalizeCnmcDimensionText(compact.c),
    operador: normalizeCnmcDimensionText(compact.o),
    tipoDeTrafico: normalizeCnmcDimensionText(compact.tt),
    tipoDeContrato: normalizeCnmcDimensionText(compact.tc),
    tecnologia: normalizeCnmcDimensionText(compact.ta),
    frecuencia: normalizeCnmcDimensionText(compact.f),
    lineas_o_accesos,
    estaciones_base,
    trafico_de_datos,
    nodos_radio,
  };
}

export function compactCnmcInfra5gRecord(
  rec: CnmcInfra5gRecord,
): CnmcInfra5gCompactRecord {
  const out: CnmcInfra5gCompactRecord = { t: rec.trimestre };
  if (rec.servicio !== CNMC_INFRA5G_NA_KEY) out.s = rec.servicio;
  if (rec.concepto !== CNMC_INFRA5G_NA_KEY) out.c = rec.concepto;
  if (rec.operador !== CNMC_INFRA5G_NA_KEY) out.o = rec.operador;
  if (rec.tipoDeTrafico !== CNMC_INFRA5G_NA_KEY) out.tt = rec.tipoDeTrafico;
  if (rec.tipoDeContrato !== CNMC_INFRA5G_NA_KEY) out.tc = rec.tipoDeContrato;
  if (rec.tecnologia !== CNMC_INFRA5G_NA_KEY) out.ta = rec.tecnologia;
  if (rec.frecuencia !== CNMC_INFRA5G_NA_KEY) out.f = rec.frecuencia;

  for (let i = 0; i < CNMC_INFRA5G_METRIC_ORDER.length; i++) {
    const key: CnmcInfra5gMetricKey = CNMC_INFRA5G_METRIC_ORDER[i];
    const value = rec[key];
    if (value !== null) {
      out[key] = value;
    }
  }
  return out;
}

export function parseCnmcInfra5gStoredPayload(
  raw: unknown,
  source: 'cache' | 'fallback',
): CnmcInfra5gDatasetPayload {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Payload CNMC Infraestructuras 5G inválido.');
  }
  const obj = raw as Partial<CnmcInfra5gFallbackFilePayload>;
  if (!isValidCnmcMetadataObject(obj.metadata) || !Array.isArray(obj.records)) {
    throw new Error('Estructura CNMC Infraestructuras 5G incompleta.');
  }

  const records: CnmcInfra5gRecord[] = [];
  for (let i = 0; i < obj.records.length; i++) {
    const rec = expandCnmcInfra5gCompactRecord(obj.records[i]);
    if (rec) records.push(rec);
  }
  if (records.length === 0) {
    throw new Error(
      'El respaldo CNMC Infraestructuras 5G no contiene registros válidos.',
    );
  }

  return {
    schemaVersion:
      typeof obj.schemaVersion === 'number' ? obj.schemaVersion : 1,
    fetchedAt:
      typeof obj.fetchedAt === 'string' && obj.fetchedAt
        ? obj.fetchedAt
        : new Date().toISOString(),
    metadata: normalizeCnmcMetadata(obj.metadata, CNMC_INFRA5G_SPEC),
    totalRecords:
      typeof obj.totalRecords === 'number' ? obj.totalRecords : records.length,
    records,
    source,
  };
}

export async function resolveCnmcInfra5gResource(
  fetchImpl?: CnmcFetchLike,
  signal?: AbortSignal,
) {
  return resolveCnmcCkanResource(CNMC_INFRA5G_SPEC, fetchImpl, signal);
}

export async function fetchCnmcInfra5gDatastoreRecords(
  resourceId: string,
  fetchImpl?: CnmcFetchLike,
  options?: { signal?: AbortSignal; pageLimit?: number },
): Promise<{ records: CnmcInfra5gRecord[]; totalRecords: number }> {
  const { rawRecords, totalRecords } =
    await fetchCnmcDatastorePages<CnmcInfra5gRawRecord>(resourceId, fetchImpl, {
      pageLimit: options?.pageLimit ?? CNMC_INFRA5G_PAGE_LIMIT,
      signal: options?.signal,
    });
  const records: CnmcInfra5gRecord[] = [];
  for (let i = 0; i < rawRecords.length; i++) {
    const rec = normalizeCnmcInfra5gRawRecord(rawRecords[i]);
    if (rec) records.push(rec);
  }
  return { records, totalRecords };
}

export function buildCnmcInfra5gStep2Url(
  resourceId: string,
  limit = CNMC_INFRA5G_PAGE_LIMIT,
  offset = 0,
): string {
  return buildCnmcDatastoreUrl(resourceId, limit, offset);
}

export interface FetchCnmcInfra5gDatasetOptions {
  fetchImpl?: CnmcFetchLike;
  signal?: AbortSignal;
  cacheBackend?: CnmcCacheBackend | null;
  fallbackUrl?: string;
}

/**
 * Orquesta la carga de Infraestructuras 5G:
 * 1) API oficial CKAN en 2 pasos (en directo).
 * 2) Si falla, elige el respaldo más reciente entre Cache API del navegador
 *    y `./data/cnmc-infraestructuras-5g.json`.
 */
export async function fetchCnmcInfra5gDataset(
  options?: FetchCnmcInfra5gDatasetOptions,
): Promise<CnmcInfra5gDatasetPayload> {
  const fetchImpl: CnmcFetchLike =
    options?.fetchImpl ?? ((input, init) => fetch(input, init));
  const cacheBackend =
    options?.cacheBackend !== undefined
      ? options.cacheBackend
      : defaultCnmcCacheApiBackend;
  const fallbackUrl = options?.fallbackUrl ?? CNMC_INFRA5G_FALLBACK_JSON_URL;

  let liveErrorMessage = '';

  try {
    const metadata = await resolveCnmcInfra5gResource(
      fetchImpl,
      options?.signal,
    );
    const { records, totalRecords } = await fetchCnmcInfra5gDatastoreRecords(
      metadata.resourceId,
      fetchImpl,
      { signal: options?.signal },
    );

    if (records.length === 0) {
      throw new Error(
        'La API de la CNMC (Infraestructuras 5G) devolvió 0 registros.',
      );
    }

    const livePayload: CnmcInfra5gDatasetPayload = {
      schemaVersion: 1,
      fetchedAt: new Date().toISOString(),
      metadata,
      totalRecords,
      records,
      source: 'live',
    };

    if (cacheBackend) {
      const compactPayload: CnmcInfra5gFallbackFilePayload = {
        schemaVersion: livePayload.schemaVersion,
        fetchedAt: livePayload.fetchedAt,
        metadata: livePayload.metadata,
        totalRecords: livePayload.totalRecords,
        records: livePayload.records.map(compactCnmcInfra5gRecord),
      };
      await cacheBackend.write(CNMC_INFRA5G_CACHE_KEY, compactPayload);
    }

    return livePayload;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw err;
    }
    liveErrorMessage =
      err instanceof Error
        ? err.message
        : 'No se pudo conectar con la API de CNMC|Data.';
  }

  let cachedPayload: CnmcInfra5gDatasetPayload | null = null;
  if (cacheBackend) {
    try {
      const cachedRaw = await cacheBackend.read(CNMC_INFRA5G_CACHE_KEY);
      if (cachedRaw !== null) {
        cachedPayload = parseCnmcInfra5gStoredPayload(cachedRaw, 'cache');
      }
    } catch {
      cachedPayload = null;
    }
  }

  let staticPayload: CnmcInfra5gDatasetPayload | null = null;
  try {
    const resp = await fetchImpl(fallbackUrl, { signal: options?.signal });
    if (resp.ok) {
      const json = (await resp.json()) as unknown;
      staticPayload = parseCnmcInfra5gStoredPayload(json, 'fallback');
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw err;
    }
  }

  const bestBackup = pickMostRecentCnmcPayload(cachedPayload, staticPayload);
  if (bestBackup) {
    return {
      ...bestBackup,
      liveError: liveErrorMessage,
    };
  }

  throw new Error(
    `No se pudieron cargar los datos de Infraestructuras 5G ni desde la API ni desde el respaldo local (${liveErrorMessage}).`,
  );
}
