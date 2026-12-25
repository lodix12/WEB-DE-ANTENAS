import {
  CNMC_PROVINCIAS_NA_KEY,
  type CnmcProvinciasCompactRow,
  type CnmcProvinciasCompactTables,
  type CnmcProvinciasDatasetPayload,
  type CnmcProvinciasFallbackFilePayload,
  type CnmcProvinciasRawRecord,
  type CnmcProvinciasRecord,
} from '../types/cnmcProvincias';
import {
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

export const CNMC_PROVINCIAS_PORTAL_URL =
  'https://data.cnmc.es/telecomunicaciones-sector-audiovisual/datos-provinciales/telecomunicaciones-geografico';
export const CNMC_PROVINCIAS_DATASET_TYPE_ID = '199';
export const CNMC_PROVINCIAS_DATASET_TITLE = 'Telecomunicaciones Geográfico';
export const CNMC_PROVINCIAS_FALLBACK_DATASET_NAME = 'ds_24375_1';
export const CNMC_PROVINCIAS_PAGE_LIMIT = 32000;
export const CNMC_PROVINCIAS_CACHE_KEY = 'cnmc-provincias';
export const CNMC_PROVINCIAS_FALLBACK_JSON_URL = './data/cnmc-provincias.json';

export const CNMC_PROVINCIAS_SPEC: CnmcCkanDatasetSpec = {
  datasetTypeId: CNMC_PROVINCIAS_DATASET_TYPE_ID,
  datasetTitle: CNMC_PROVINCIAS_DATASET_TITLE,
  fallbackDatasetName: CNMC_PROVINCIAS_FALLBACK_DATASET_NAME,
  portalUrl: CNMC_PROVINCIAS_PORTAL_URL,
  defaultFrequency: 'Anual',
  pageLimit: CNMC_PROVINCIAS_PAGE_LIMIT,
};

type SubTableKey = 'tb' | 'ta' | 'eb' | 'bm';

const SERVICE_SUB_TABLE_MAP: Readonly<Record<string, SubTableKey>> = {
  'Banda ancha fija': 'tb',
  'Accesos instalados': 'ta',
  'Estaciones Base': 'eb',
  'Banda ancha fija mayorista': 'bm',
};

function extractSubDimensionFromRaw(raw: CnmcProvinciasRawRecord, servicio: string): string {
  switch (servicio) {
    case 'Banda ancha fija':
      return normalizeCnmcDimensionText(raw.tecnologia_de_acceso_baf);
    case 'Accesos instalados':
      return normalizeCnmcDimensionText(raw.tecnologia_de_acceso);
    case 'Estaciones Base':
      return normalizeCnmcDimensionText(raw.tipo_de_estaciones_base);
    case 'Banda ancha fija mayorista':
      return normalizeCnmcDimensionText(raw.tipo_de_ba_mayorista);
    default:
      return CNMC_PROVINCIAS_NA_KEY;
  }
}

export function normalizeCnmcProvinciasRawRecord(
  raw: CnmcProvinciasRawRecord,
): CnmcProvinciasRecord | null {
  const annoRaw =
    typeof raw.anno === 'number'
      ? String(raw.anno)
      : typeof raw.anno === 'string'
        ? raw.anno.trim()
        : '';
  if (!/^\d{4}$/.test(annoRaw)) return null;
  const anno = Number.parseInt(annoRaw, 10);

  const provincia = normalizeCnmcDimensionText(raw.provincia);
  const ccaa = normalizeCnmcDimensionText(raw.ccaa);
  const servicio = normalizeCnmcDimensionText(raw.servicio);
  if (
    provincia === CNMC_PROVINCIAS_NA_KEY ||
    ccaa === CNMC_PROVINCIAS_NA_KEY ||
    servicio === CNMC_PROVINCIAS_NA_KEY
  ) {
    return null;
  }

  const valueRaw =
    servicio === 'Estaciones Base' ? raw.estaciones_base : raw.lineas_o_accesos;
  const value = parseOptionalCnmcNumber(valueRaw);
  const penetracion = parseOptionalCnmcNumber(raw.tasa_de_penetracion);
  if (value === null && penetracion === null) return null;

  return {
    anno,
    provincia,
    ccaa,
    servicio,
    operador: normalizeCnmcDimensionText(raw.operador),
    subDimension: extractSubDimensionFromRaw(raw, servicio),
    value,
    penetracion,
  };
}

export function encodeCnmcProvinciasDictionary(
  records: readonly CnmcProvinciasRecord[],
): {
  tables: CnmcProvinciasCompactTables;
  rows: CnmcProvinciasCompactRow[];
} {
  const provsSet = new Set<string>();
  const ccaasSet = new Set<string>();
  const srvsSet = new Set<string>();
  const opsSet = new Set<string>();
  const subSets: Record<SubTableKey, Set<string>> = {
    tb: new Set<string>(),
    ta: new Set<string>(),
    eb: new Set<string>(),
    bm: new Set<string>(),
  };

  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    provsSet.add(r.provincia);
    ccaasSet.add(r.ccaa);
    srvsSet.add(r.servicio);
    if (r.operador !== CNMC_PROVINCIAS_NA_KEY) {
      opsSet.add(r.operador);
    }
    const subKey = SERVICE_SUB_TABLE_MAP[r.servicio];
    if (subKey && r.subDimension !== CNMC_PROVINCIAS_NA_KEY) {
      subSets[subKey].add(r.subDimension);
    }
  }

  const sortEs = (a: string, b: string) => a.localeCompare(b, 'es');
  const tables: CnmcProvinciasCompactTables = {
    p: Array.from(provsSet).sort(sortEs),
    c: Array.from(ccaasSet).sort(sortEs),
    s: Array.from(srvsSet).sort(sortEs),
    o: Array.from(opsSet).sort(sortEs),
    tb: Array.from(subSets.tb).sort(sortEs),
    ta: Array.from(subSets.ta).sort(sortEs),
    eb: Array.from(subSets.eb).sort(sortEs),
    bm: Array.from(subSets.bm).sort(sortEs),
  };

  const toMap = (list: string[]) => {
    const m = new Map<string, number>();
    for (let i = 0; i < list.length; i++) m.set(list[i], i);
    return m;
  };
  const pMap = toMap(tables.p);
  const cMap = toMap(tables.c);
  const sMap = toMap(tables.s);
  const oMap = toMap(tables.o);
  const subMaps: Record<SubTableKey, Map<string, number>> = {
    tb: toMap(tables.tb),
    ta: toMap(tables.ta),
    eb: toMap(tables.eb),
    bm: toMap(tables.bm),
  };

  const rows: CnmcProvinciasCompactRow[] = new Array(records.length);
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    const subKey = SERVICE_SUB_TABLE_MAP[r.servicio];
    const oi = r.operador === CNMC_PROVINCIAS_NA_KEY ? -1 : (oMap.get(r.operador) ?? -1);
    const si =
      subKey && r.subDimension !== CNMC_PROVINCIAS_NA_KEY
        ? (subMaps[subKey].get(r.subDimension) ?? -1)
        : -1;
    const base = [
      r.anno,
      pMap.get(r.provincia) ?? 0,
      cMap.get(r.ccaa) ?? 0,
      sMap.get(r.servicio) ?? 0,
      oi,
      si,
      r.value,
    ] as const;
    rows[i] =
      r.penetracion !== null
        ? ([...base, r.penetracion] as CnmcProvinciasCompactRow)
        : ([...base] as CnmcProvinciasCompactRow);
  }

  return { tables, rows };
}

export function expandCnmcProvinciasDictionary(
  tables: CnmcProvinciasCompactTables,
  rows: readonly CnmcProvinciasCompactRow[],
): CnmcProvinciasRecord[] {
  const out: CnmcProvinciasRecord[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!Array.isArray(row) || row.length < 7) continue;
    const [anno, pIdx, cIdx, sIdx, oIdx, subIdx, val] = row;
    if (typeof anno !== 'number' || !Number.isInteger(anno)) continue;
    const provincia = tables.p[pIdx];
    const ccaa = tables.c[cIdx];
    const servicio = tables.s[sIdx];
    if (!provincia || !ccaa || !servicio) continue;

    const operador =
      oIdx >= 0 && tables.o[oIdx] ? tables.o[oIdx] : CNMC_PROVINCIAS_NA_KEY;
    const subKey = SERVICE_SUB_TABLE_MAP[servicio];
    const subDimension =
      subKey && subIdx >= 0 && tables[subKey][subIdx]
        ? tables[subKey][subIdx]
        : CNMC_PROVINCIAS_NA_KEY;
    const value = parseOptionalCnmcNumber(val);
    const penetracion =
      row.length >= 8 ? parseOptionalCnmcNumber(row[7]) : null;
    if (value === null && penetracion === null) continue;

    out.push({
      anno,
      provincia,
      ccaa,
      servicio,
      operador,
      subDimension,
      value,
      penetracion,
    });
  }
  return out;
}

function extractTerritoryLists(records: readonly CnmcProvinciasRecord[]): {
  provinces: string[];
  ccaas: string[];
} {
  const pSet = new Set<string>();
  const cSet = new Set<string>();
  for (let i = 0; i < records.length; i++) {
    pSet.add(records[i].provincia);
    cSet.add(records[i].ccaa);
  }
  const sortEs = (a: string, b: string) => a.localeCompare(b, 'es');
  return {
    provinces: Array.from(pSet).sort(sortEs),
    ccaas: Array.from(cSet).sort(sortEs),
  };
}

export function parseCnmcProvinciasStoredPayload(
  raw: unknown,
  source: 'cache' | 'fallback',
): CnmcProvinciasDatasetPayload {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Payload CNMC Datos Provinciales inválido.');
  }
  const obj = raw as Partial<CnmcProvinciasFallbackFilePayload>;
  if (
    !isValidCnmcMetadataObject(obj.metadata) ||
    !obj.tables ||
    typeof obj.tables !== 'object' ||
    !Array.isArray(obj.rows)
  ) {
    throw new Error('Estructura CNMC Datos Provinciales incompleta.');
  }

  const records = expandCnmcProvinciasDictionary(obj.tables, obj.rows);
  if (records.length === 0) {
    throw new Error(
      'El respaldo CNMC Datos Provinciales no contiene registros válidos.',
    );
  }

  const provinces = Array.isArray(obj.tables.p)
    ? [...obj.tables.p].sort((a, b) => a.localeCompare(b, 'es'))
    : extractTerritoryLists(records).provinces;
  const ccaas = Array.isArray(obj.tables.c)
    ? [...obj.tables.c].sort((a, b) => a.localeCompare(b, 'es'))
    : extractTerritoryLists(records).ccaas;

  return {
    schemaVersion:
      typeof obj.schemaVersion === 'number' ? obj.schemaVersion : 2,
    fetchedAt:
      typeof obj.fetchedAt === 'string' && obj.fetchedAt
        ? obj.fetchedAt
        : new Date().toISOString(),
    metadata: normalizeCnmcMetadata(obj.metadata, CNMC_PROVINCIAS_SPEC),
    totalRecords:
      typeof obj.totalRecords === 'number' ? obj.totalRecords : records.length,
    provinces,
    ccaas,
    records,
    source,
  };
}

export async function resolveCnmcProvinciasResource(
  fetchImpl?: CnmcFetchLike,
  signal?: AbortSignal,
) {
  return resolveCnmcCkanResource(CNMC_PROVINCIAS_SPEC, fetchImpl, signal);
}

export async function fetchCnmcProvinciasDatastoreRecords(
  resourceId: string,
  fetchImpl?: CnmcFetchLike,
  options?: { signal?: AbortSignal; pageLimit?: number },
): Promise<{ records: CnmcProvinciasRecord[]; totalRecords: number }> {
  const { rawRecords, totalRecords } =
    await fetchCnmcDatastorePages<CnmcProvinciasRawRecord>(
      resourceId,
      fetchImpl,
      {
        pageLimit: options?.pageLimit ?? CNMC_PROVINCIAS_PAGE_LIMIT,
        signal: options?.signal,
      },
    );
  const records: CnmcProvinciasRecord[] = [];
  for (let i = 0; i < rawRecords.length; i++) {
    const rec = normalizeCnmcProvinciasRawRecord(rawRecords[i]);
    if (rec) records.push(rec);
  }
  return { records, totalRecords };
}

export interface FetchCnmcProvinciasDatasetOptions {
  fetchImpl?: CnmcFetchLike;
  signal?: AbortSignal;
  cacheBackend?: CnmcCacheBackend | null;
  fallbackUrl?: string;
}

/**
 * Orquesta la carga de Datos Provinciales:
 * 1) API oficial CKAN en 2 pasos (en directo, limit=32000).
 * 2) Si falla, elige el respaldo más reciente entre Cache API del navegador
 *    (evitando el límite de 5 MB de localStorage) y `./data/cnmc-provincias.json`.
 */
export async function fetchCnmcProvinciasDataset(
  options?: FetchCnmcProvinciasDatasetOptions,
): Promise<CnmcProvinciasDatasetPayload> {
  const fetchImpl: CnmcFetchLike =
    options?.fetchImpl ?? ((input, init) => fetch(input, init));
  const cacheBackend =
    options?.cacheBackend !== undefined
      ? options.cacheBackend
      : defaultCnmcCacheApiBackend;
  const fallbackUrl = options?.fallbackUrl ?? CNMC_PROVINCIAS_FALLBACK_JSON_URL;

  let liveErrorMessage = '';

  try {
    const metadata = await resolveCnmcProvinciasResource(
      fetchImpl,
      options?.signal,
    );
    const { records, totalRecords } = await fetchCnmcProvinciasDatastoreRecords(
      metadata.resourceId,
      fetchImpl,
      { signal: options?.signal },
    );

    if (records.length === 0) {
      throw new Error(
        'La API de la CNMC (Datos Provinciales) devolvió 0 registros.',
      );
    }

    const { provinces, ccaas } = extractTerritoryLists(records);
    const livePayload: CnmcProvinciasDatasetPayload = {
      schemaVersion: 2,
      fetchedAt: new Date().toISOString(),
      metadata,
      totalRecords,
      provinces,
      ccaas,
      records,
      source: 'live',
    };

    if (cacheBackend) {
      const { tables, rows } = encodeCnmcProvinciasDictionary(records);
      const compactPayload: CnmcProvinciasFallbackFilePayload = {
        schemaVersion: 2,
        fetchedAt: livePayload.fetchedAt,
        metadata: livePayload.metadata,
        totalRecords: livePayload.totalRecords,
        tables,
        rows,
      };
      await cacheBackend.write(CNMC_PROVINCIAS_CACHE_KEY, compactPayload);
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

  let cachedPayload: CnmcProvinciasDatasetPayload | null = null;
  if (cacheBackend) {
    try {
      const cachedRaw = await cacheBackend.read(CNMC_PROVINCIAS_CACHE_KEY);
      if (cachedRaw !== null) {
        cachedPayload = parseCnmcProvinciasStoredPayload(cachedRaw, 'cache');
      }
    } catch {
      cachedPayload = null;
    }
  }

  let staticPayload: CnmcProvinciasDatasetPayload | null = null;
  try {
    const resp = await fetchImpl(fallbackUrl, { signal: options?.signal });
    if (resp.ok) {
      const json = (await resp.json()) as unknown;
      staticPayload = parseCnmcProvinciasStoredPayload(json, 'fallback');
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
    `No se pudieron cargar los Datos Provinciales de la CNMC ni desde la API ni desde el respaldo local (${liveErrorMessage}).`,
  );
}
