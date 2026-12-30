import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  OPERATOR_META,
  OPERATOR_ORDER,
  antennaHasN78Band,
  buildSameOperatorExactCoordKey,
  inferOperatorKeyFromAntennaId,
  isXferaLegalEntity,
  normalizeOperatorKeyInput,
  type AntenasDataset,
  type AntennaRecord,
  type ConcesionBanda,
  type OperatorKey,
  type OperatorSummary,
  type ProvinceSummary,
} from '../types/antena';
import type { Carteles5gMode, MicrosMode } from '../types/map';
import {
  createDatasetAbortError,
  fetchJsonWithMetaCache,
  isDatasetCacheAvailable,
  resolveDatasetVersionFromMeta,
  type DatasetJsonImportOptions,
} from '../utils/datasetCache';
import { parseCoordinateInput } from '../utils/export';
import { normalizeSearchText } from '../utils/formatters';
import {
  MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
  buildColocatedSiteIndex,
  clusterSameOperatorNearbyByCompleteLinkage,
  computeMicroMaskForAntenas,
  haversineDistanceKm,
  type ColocatedSiteIndex,
} from '../utils/geo';
import {
  ALL_RF_BAND_CODES,
  BIT_HAS_ANY_UNKNOWN_BAND,
  BIT_HAS_UNRECOGNIZED_1900,
  BIT_N258,
  BIT_N28,
  BIT_N28_PLUS,
  BIT_N78,
  BIT_N78_PLUS_FILTER,
  MICRO_ALLOWED_BAND_MASKS,
  MICRO_CONFIRMABLE_B3_G9_MASK,
  N78_PLUS_FILTER_BAND,
  RF_BAND_BITS_MASK,
  applyN78PlusFilterBit,
  buildSelectedRfBandsMask,
  compareBandLabels,
  compareFrequencyRanges,
  computeAntennaRfBandMask,
  computeAntennaRfBandMaskRaw,
  computeNextActiveOperators,
  formatRfBandMaskText,
  hasSubsetExactCoordFusionRisk,
  hydrateAntennaRecordBands,
  isCartel5gAntenna,
  isCartel5gBandMask,
  isComunidadDeMadridProvince,
  isMicroAntenna,
  isMicroB3G9CandidateAntenna,
  isMicroB3G9CandidateBandMask,
  isMicroBandMask,
  isNormalizedBandsArray,
  matchesAntennaBandsFilter,
  matchesRfBandMask,
  matchesScopedAntennaBandsFilter,
  matchesSmallCellModes,
  normalizeAntennaBandsList,
  normalizeCommercialBandLabel,
  parseBandMhzSortValue,
  parseFrequencyRangeSortBounds,
  partitionExactCoordSameOperatorGroup,
  relaxSmallCellModesForAntenna,
  resolveAntennaRfBandCodes,
  type AntennaBandsFilterTarget,
  type RfBandCode,
} from '../utils/rfBands';
import {
  ALL_SPANISH_COMUNIDADES,
  CANONICAL_COMUNIDAD_PROVINCES,
  CANONICAL_PROVINCE_ALIASES,
  getCanonicalProvincesByComunidad,
  getCanonicalSpanishProvince,
  getComunidadAutonomaByProvince,
} from '../utils/spanishProvinces';
import {
  isBrowserOffline,
  resolveDatasetMetaFromQueryClient,
} from './useDatasetMeta';
import {
  useLiveScanDelta,
  type LiveScanMergedDelta,
} from './useScanProgress';

export {
  ALL_RF_BAND_CODES,
  ALL_SPANISH_COMUNIDADES,
  BIT_HAS_ANY_UNKNOWN_BAND,
  BIT_HAS_UNRECOGNIZED_1900,
  CANONICAL_COMUNIDAD_PROVINCES,
  CANONICAL_PROVINCE_ALIASES,
  MICRO_ALLOWED_BAND_MASKS,
  MICRO_CONFIRMABLE_B3_G9_MASK,
  N78_PLUS_FILTER_BAND,
  applyN78PlusFilterBit,
  buildSelectedRfBandsMask,
  compareBandLabels,
  compareFrequencyRanges,
  computeAntennaRfBandMask,
  computeAntennaRfBandMaskRaw,
  computeMicroMaskForAntenas,
  computeNextActiveOperators,
  getCanonicalProvincesByComunidad,
  getCanonicalSpanishProvince,
  getComunidadAutonomaByProvince,
  inferOperatorKeyFromAntennaId,
  isCartel5gAntenna,
  isCartel5gBandMask,
  isComunidadDeMadridProvince,
  isMicroAntenna,
  isMicroB3G9CandidateAntenna,
  isMicroB3G9CandidateBandMask,
  isMicroBandMask,
  isXferaLegalEntity,
  matchesAntennaBandsFilter,
  matchesRfBandMask,
  matchesScopedAntennaBandsFilter,
  matchesSmallCellModes,
  normalizeAntennaBandsList,
  normalizeCommercialBandLabel,
  normalizeOperatorKeyInput,
  parseBandMhzSortValue,
  parseFrequencyRangeSortBounds,
  relaxSmallCellModesForAntenna,
  resolveAntennaRfBandCodes,
  type AntennaBandsFilterTarget,
  type RfBandCode,
};

export interface MunicipalityOption {
  mun: string;
  count: number;
}

export interface BandOption {
  band: string;
  count: number;
}

export interface ComunidadSummary {
  comunidad: string;
  count: number;
  provinces: ProvinceSummary[];
}

export interface DerivedAntenasStructures {
  dataset: AntenasDataset;
  /** Comunidades autónomas ordenadas alfabéticamente con sus provincias y conteo */
  comunidadesByAlpha: ComunidadSummary[];
  /** Provincias ordenadas alfabéticamente agrupadas por comunidad autónoma */
  provincesByComunidad: Map<string, ProvinceSummary[]>;
  /** Centroide medio aproximado por comunidad autónoma para navegación rápida */
  comunidadCentroids: Map<string, { lat: number; lon: number }>;
  /** Provincias ordenadas alfabéticamente para selectores */
  provincesByAlpha: ProvinceSummary[];
  /** Provincias ordenadas por volumen de estaciones para analítica */
  provincesByCount: ProvinceSummary[];
  /** Mapa O(1) de municipios por provincia con conteo */
  municipalitiesByProvince: Map<string, MunicipalityOption[]>;
  /** Total nacional de municipios distintos con cobertura registrada */
  totalUniqueMunicipalities: number;
  /** Conteo total por operador */
  operatorCounts: Record<OperatorKey, number>;
  /** Bandas RF canónicas disponibles ordenadas de N28 a N258 con conteo de estaciones */
  availableBands: BandOption[];
  /** Número de antenas del dataset con el array bandas ya poblado */
  bandsPopulatedCount: number;
  /** Máscara de 11 bits de bandas RF activas alineada con dataset.antenas */
  bandCodeMasks: Uint16Array;
  /** Bandera O(1) alineada con dataset.antenas indicando "Carteles 5G" de Telefónica (1 = sí, 0 = no) */
  cartel5gMask: Uint8Array;
  /** Bandera O(1) alineada con dataset.antenas indicando antenas "Micro" calculadas tras fusión misma operadora (1 = sí, 0 = no) */
  microMask: Uint8Array;
  /** Conjunto O(1) de IDs de estaciones clasificadas como "Micro" (intrínsecas y "B3+G9" confirmadas por proximidad) */
  microIds: ReadonlySet<string>;
  /** Máscara de 11 bits de bandas RF por ID de antena (solo antenas con bandas 100 % canónicas) para consumo O(1) en bandCard.ts */
  bandCodeMasksById: ReadonlyMap<string, number>;
  /** Índice espacial perezoso de componentes `< 15 m` para agrupación O(N) en AntenasMap */
  readonly colocatedSiteIndex: ColocatedSiteIndex;
  /** Centroide medio aproximado por provincia para navegación rápida */
  provinceCentroids: Map<string, { lat: number; lon: number }>;
  /** Búsqueda O(1) por id o Gis_ID (incluyendo mergedGids fusionados) */
  byId: Map<string, AntennaRecord>;
  byGid: Map<string, AntennaRecord>;
  /** Búsqueda O(1) case-insensitive por código de antena (soporta códigos compartidos entre operadores y mergedGids) */
  byNormalizedGid: Map<string, AntennaRecord | AntennaRecord[]>;
  /** Índice pre-normalizado sin tildes alineado con dataset.antenas (construcción estrictamente perezosa) */
  readonly searchIndex: string[];
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Valida que el contenido cargado corresponda exclusivamente al esquema JSON
 * propio compacto de Redes Moviles España (`AntenasDataset` en `data/antenas.json`) y
 * rechaza explícitamente cualquier colección o entidad GeoJSON (`FeatureCollection`).
 */
export function parseCustomAntenasJson(raw: unknown): AntenasDataset {
  if (!isPlainRecord(raw)) {
    throw new Error(
      'Formato inválido: se esperaba un objeto con el esquema JSON propio de Redes Moviles España (data/antenas.json).',
    );
  }

  if (
    raw.type === 'FeatureCollection' ||
    raw.type === 'Feature' ||
    Array.isArray(raw.features)
  ) {
    throw new Error(
      'Formato GeoJSON (FeatureCollection) no admitido: Redes Moviles España requiere importar exclusivamente su esquema JSON propio (data/antenas.json) y no carga desde GeoJSON.',
    );
  }

  if (
    raw.schemaVersion !== undefined &&
    raw.schemaVersion !== 1 &&
    raw.schemaVersion !== 2
  ) {
    throw new Error(
      `Versión de esquema JSON no soportada (${String(raw.schemaVersion)}): se esperaba schemaVersion 1 o 2.`,
    );
  }

  if (
    typeof raw.updatedAt !== 'string' ||
    typeof raw.sourceUrl !== 'string' ||
    typeof raw.total !== 'number' ||
    !Number.isFinite(raw.total) ||
    !isPlainRecord(raw.crawlStats) ||
    !isPlainRecord(raw.operators) ||
    !Array.isArray(raw.provinces) ||
    !Array.isArray(raw.antenas)
  ) {
    throw new Error(
      'Esquema JSON inválido: faltan propiedades obligatorias del formato propio AntenasDataset (updatedAt, sourceUrl, total, crawlStats, operators, provinces, antenas).',
    );
  }

  let anyAntennaOpNormalized = false;
  const antenasList = raw.antenas;
  let normalizedAntenasList: AntennaRecord[] | null = null;
  for (let i = 0; i < antenasList.length; i++) {
    const item: unknown = antenasList[i];
    if (!isPlainRecord(item)) {
      throw new Error(
        `Registro inválido en antenas[${i}]: se esperaba un registro compacto del JSON propio de Redes Moviles España.`,
      );
    }
    if (item.type === 'Feature' || 'geometry' in item) {
      throw new Error(
        `Entidad GeoJSON detectada en antenas[${i}]: Redes Moviles España exige registros compactos del JSON propio ({ id, gid, op, lat, lon, ... }) y no admite GeoJSON.`,
      );
    }
    const normalizedOp =
      typeof item.op === 'string'
        ? normalizeOperatorKeyInput(item.op, item.opRaw)
        : null;
    if (
      typeof item.id !== 'string' ||
      typeof item.gid !== 'string' ||
      normalizedOp === null ||
      typeof item.opRaw !== 'string' ||
      typeof item.lat !== 'number' ||
      !Number.isFinite(item.lat) ||
      typeof item.lon !== 'number' ||
      !Number.isFinite(item.lon) ||
      typeof item.dir !== 'string' ||
      typeof item.mun !== 'string' ||
      typeof item.prov !== 'string'
    ) {
      throw new Error(
        `Registro incompleto en antenas[${i}]: debe cumplir el esquema compacto propio { id, gid, op, opRaw, lat, lon, dir, mun, prov }.`,
      );
    }
    if (
      item.mergedGids !== undefined &&
      (!Array.isArray(item.mergedGids) ||
        !item.mergedGids.every((gid): gid is string => typeof gid === 'string'))
    ) {
      throw new Error(
        `Campo mergedGids inválido en antenas[${i}]: se esperaba un array de strings.`,
      );
    }
    if (
      item.bandas !== undefined &&
      (!Array.isArray(item.bandas) ||
        !item.bandas.every((band): band is string => typeof band === 'string'))
    ) {
      throw new Error(
        `Campo bandas inválido en antenas[${i}]: se esperaba un array de strings.`,
      );
    }
    if (
      item.frecuencias !== undefined &&
      (!Array.isArray(item.frecuencias) ||
        !item.frecuencias.every(
          (freq): freq is string => typeof freq === 'string',
        ))
    ) {
      throw new Error(
        `Campo frecuencias inválido en antenas[${i}]: se esperaba un array de strings.`,
      );
    }
    if (
      item.concesiones !== undefined &&
      (!Array.isArray(item.concesiones) ||
        !item.concesiones.every(
          (c): c is ConcesionBanda =>
            isPlainRecord(c) &&
            typeof c.ref === 'string' &&
            typeof c.freq === 'string',
        ))
    ) {
      throw new Error(
        `Campo concesiones inválido en antenas[${i}]: se esperaba un array de { ref: string, freq: string }.`,
      );
    }
    if (
      item.bandsScannedAt !== undefined &&
      typeof item.bandsScannedAt !== 'string'
    ) {
      throw new Error(
        `Campo bandsScannedAt inválido en antenas[${i}]: se esperaba un string ISO 8601.`,
      );
    }

    const baseRecord = item as unknown as AntennaRecord;
    let nextRecord = baseRecord;
    if (baseRecord.op !== normalizedOp) {
      nextRecord = { ...nextRecord, op: normalizedOp };
      anyAntennaOpNormalized = true;
    }
    nextRecord = hydrateAntennaRecordBands(nextRecord);
    if (
      Array.isArray(nextRecord.bandas) &&
      !isNormalizedBandsArray(nextRecord.bandas)
    ) {
      nextRecord = {
        ...nextRecord,
        bandas: normalizeAntennaBandsList(nextRecord.bandas),
      };
    }
    if (nextRecord !== baseRecord) {
      if (normalizedAntenasList === null) {
        normalizedAntenasList = (antenasList as AntennaRecord[]).slice();
      }
      normalizedAntenasList[i] = nextRecord;
    }
  }

  const rawOperators = raw.operators;
  const hadLegacyMasmovilOp = 'masmovil' in rawOperators;
  const legacyMasmovilSummary =
    hadLegacyMasmovilOp && isPlainRecord(rawOperators.masmovil)
      ? rawOperators.masmovil
      : null;
  if (hadLegacyMasmovilOp) {
    delete rawOperators.masmovil;
  }

  for (let i = 0; i < OPERATOR_ORDER.length; i++) {
    const opKey = OPERATOR_ORDER[i];
    if (!isPlainRecord(rawOperators[opKey])) {
      rawOperators[opKey] = {
        key: opKey,
        name: OPERATOR_META[opKey].name,
        count: 0,
        legalEntities: [],
      };
    }
  }

  if (legacyMasmovilSummary) {
    const orangeSummary = rawOperators.orange as Record<string, unknown>;
    const prevCount =
      typeof orangeSummary.count === 'number' &&
      Number.isFinite(orangeSummary.count)
        ? orangeSummary.count
        : 0;
    const addCount =
      typeof legacyMasmovilSummary.count === 'number' &&
      Number.isFinite(legacyMasmovilSummary.count)
        ? legacyMasmovilSummary.count
        : 0;
    const mergedEntities = new Set<string>();
    if (Array.isArray(orangeSummary.legalEntities)) {
      for (let i = 0; i < orangeSummary.legalEntities.length; i++) {
        const ent = orangeSummary.legalEntities[i];
        if (typeof ent === 'string' && ent.trim()) {
          mergedEntities.add(ent);
        }
      }
    }
    if (Array.isArray(legacyMasmovilSummary.legalEntities)) {
      for (let i = 0; i < legacyMasmovilSummary.legalEntities.length; i++) {
        const ent = legacyMasmovilSummary.legalEntities[i];
        if (typeof ent === 'string' && ent.trim()) {
          mergedEntities.add(ent);
        }
      }
    }
    orangeSummary.key = 'orange';
    orangeSummary.name = OPERATOR_META.orange.name;
    orangeSummary.count = prevCount + addCount;
    orangeSummary.legalEntities = Array.from(mergedEntities).sort((a, b) =>
      a.localeCompare(b, 'es'),
    );
  }

  const rawProvinces = raw.provinces;
  for (let i = 0; i < rawProvinces.length; i++) {
    const provItem: unknown = rawProvinces[i];
    if (!isPlainRecord(provItem) || !isPlainRecord(provItem.byOperator)) {
      continue;
    }
    const byOp = provItem.byOperator;
    if ('masmovil' in byOp) {
      const legacyCount =
        typeof byOp.masmovil === 'number' && Number.isFinite(byOp.masmovil)
          ? byOp.masmovil
          : 0;
      if (legacyCount > 0) {
        const prevOrange =
          typeof byOp.orange === 'number' && Number.isFinite(byOp.orange)
            ? byOp.orange
            : 0;
        byOp.orange = prevOrange + legacyCount;
      }
      delete byOp.masmovil;
    }
  }

  const parsedDataset: AntenasDataset =
    normalizedAntenasList !== null
      ? {
          ...(raw as unknown as AntenasDataset),
          antenas: normalizedAntenasList,
        }
      : (raw as unknown as AntenasDataset);
  const fusedDataset = fuseAllSameOperatorInDataset(parsedDataset);
  let finalDataset = fusedDataset;
  if (
    anyAntennaOpNormalized &&
    fusedDataset === parsedDataset &&
    parsedDataset.antenas.length > 0
  ) {
    finalDataset = rebuildDatasetSummariesWithAntenas(
      parsedDataset,
      parsedDataset.antenas,
      parsedDataset.updatedAt,
    );
    const fusedMeta = getCanonicalFusionMeta(fusedDataset);
    if (fusedMeta) {
      CANONICALLY_FUSED_DATASETS.set(finalDataset, {
        ...fusedMeta,
        antenas: finalDataset.antenas,
      });
    }
  }
  BANDS_NORMALIZED_DATASETS.set(finalDataset, finalDataset.antenas);
  return finalDataset;
}

/**
 * Importa exclusivamente el archivo estático con esquema JSON propio (`data/antenas.json`).
 * El navegador jamás consulta el endpoint GeoJSON externo de MINETUR.
 */
export async function importAntenasJsonDataset(
  options?: DatasetJsonImportOptions,
): Promise<AntenasDataset> {
  const baseUrl = import.meta.env.BASE_URL || './';
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const url = `${normalizedBase}data/antenas.json`;
  if (options?.useBrowserCache && isDatasetCacheAvailable()) {
    return fetchJsonWithMetaCache({
      url,
      expectedVersion: options.expectedVersion ?? null,
      allowOfflineStale: options.allowOfflineStale ?? false,
      parse: parseCustomAntenasJson,
      signal: options.signal,
      formatHttpError: (status) =>
        `No se pudo importar el censo en JSON propio (HTTP ${status})`,
    });
  }
  if (options?.signal?.aborted) {
    throw createDatasetAbortError();
  }
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    cache: 'no-cache',
    signal: options?.signal,
  });
  if (!response.ok) {
    throw new Error(
      `No se pudo importar el censo en JSON propio (HTTP ${response.status})`,
    );
  }
  const raw: unknown = await response.json();
  return parseCustomAntenasJson(raw);
}

function countRedundantLeadingZeros(gid: string): number {
  if (gid.length <= 1) return 0;
  let zeros = 0;
  while (zeros < gid.length - 1 && gid.charCodeAt(zeros) === 48) {
    zeros++;
  }
  return zeros;
}

function compareVodafoneCanonical(a: AntennaRecord, b: AntennaRecord): number {
  const aGid = a.gid.trim();
  const bGid = b.gid.trim();

  const aEmpty = aGid.length === 0 ? 1 : 0;
  const bEmpty = bGid.length === 0 ? 1 : 0;
  if (aEmpty !== bEmpty) return aEmpty - bEmpty;

  const aZeros = countRedundantLeadingZeros(aGid);
  const bZeros = countRedundantLeadingZeros(bGid);
  if (aZeros !== bZeros) return aZeros - bZeros;

  const aHasDir = a.dir.trim().length > 0 ? 1 : 0;
  const bHasDir = b.dir.trim().length > 0 ? 1 : 0;
  const aHasMun = a.mun.trim().length > 0 ? 1 : 0;
  const bHasMun = b.mun.trim().length > 0 ? 1 : 0;
  const aProv = a.prov.trim();
  const bProv = b.prov.trim();
  const aHasProv = aProv.length > 0 && aProv !== 'SIN PROVINCIA' ? 1 : 0;
  const bHasProv = bProv.length > 0 && bProv !== 'SIN PROVINCIA' ? 1 : 0;

  const aComp = aHasDir + aHasMun + aHasProv;
  const bComp = bHasDir + bHasMun + bHasProv;
  if (aComp !== bComp) return bComp - aComp;

  if (aHasDir !== bHasDir) return bHasDir - aHasDir;
  if (aHasMun !== bHasMun) return bHasMun - aHasMun;
  if (aHasProv !== bHasProv) return bHasProv - aHasProv;

  if (aGid !== bGid) return aGid < bGid ? -1 : 1;
  const aId = a.id.trim();
  const bId = b.id.trim();
  if (aId !== bId) return aId < bId ? -1 : 1;
  return 0;
}

function compareOrangeXferaCanonical(
  a: AntennaRecord,
  b: AntennaRecord,
): number {
  const aXfera = isXferaLegalEntity(a.opRaw) ? 1 : 0;
  const bXfera = isXferaLegalEntity(b.opRaw) ? 1 : 0;
  if (aXfera !== bXfera) return aXfera - bXfera;
  return compareVodafoneCanonical(a, b);
}

function mergeAntennaComponentMembers(
  sortedMembers: readonly AntennaRecord[],
  forceMergedGids: boolean,
  overrideOp?: OperatorKey,
): AntennaRecord {
  const merged: AntennaRecord = {
    ...sortedMembers[0],
    ...(overrideOp !== undefined ? { op: overrideOp } : {}),
  };

  for (let m = 1; m < sortedMembers.length; m++) {
    const cand = sortedMembers[m];
    if (!merged.gid.trim() && cand.gid.trim()) {
      merged.gid = cand.gid;
    }
    if (!merged.dir.trim() && cand.dir.trim()) {
      merged.dir = cand.dir;
    }
    if (!merged.mun.trim() && cand.mun.trim()) {
      merged.mun = cand.mun;
    }
    const curProv = merged.prov.trim();
    const candProv = cand.prov.trim();
    if (
      (!curProv || curProv === 'SIN PROVINCIA') &&
      candProv &&
      candProv !== 'SIN PROVINCIA'
    ) {
      merged.prov = cand.prov;
    } else if (!curProv && candProv) {
      merged.prov = cand.prov;
    }
  }

  const seenGids = new Set<string>();
  const mergedGids: string[] = [];
  let anyMemberHadMergedGids = false;
  let anyHasBandas = false;
  const seenBandas = new Set<string>();
  let anyHasFrecuencias = false;
  const seenFrecuencias = new Set<string>();
  let anyHasConcesiones = false;
  const seenConcesionKeys = new Set<string>();
  const mergedConcesiones: ConcesionBanda[] = [];
  let latestScannedAt: string | undefined;
  let latestScannedMs = Number.NEGATIVE_INFINITY;

  for (let m = 0; m < sortedMembers.length; m++) {
    const member = hydrateAntennaRecordBands(sortedMembers[m]);
    const mgid = member.gid.trim();
    if (mgid && !seenGids.has(mgid)) {
      seenGids.add(mgid);
      mergedGids.push(mgid);
    }
    if (member.mergedGids !== undefined) {
      anyMemberHadMergedGids = true;
      for (let g = 0; g < member.mergedGids.length; g++) {
        const eg = member.mergedGids[g].trim();
        if (eg && !seenGids.has(eg)) {
          seenGids.add(eg);
          mergedGids.push(eg);
        }
      }
    }
    if (Array.isArray(member.bandas)) {
      anyHasBandas = true;
      for (let b = 0; b < member.bandas.length; b++) {
        const bLabel = normalizeCommercialBandLabel(member.bandas[b]);
        if (bLabel) {
          seenBandas.add(bLabel);
        }
      }
    }
    if (Array.isArray(member.frecuencias)) {
      anyHasFrecuencias = true;
      for (let f = 0; f < member.frecuencias.length; f++) {
        const fLabel = member.frecuencias[f].trim();
        if (fLabel) {
          seenFrecuencias.add(fLabel);
        }
      }
    }
    if (Array.isArray(member.concesiones)) {
      anyHasConcesiones = true;
      for (let c = 0; c < member.concesiones.length; c++) {
        const item = member.concesiones[c];
        const ref = item.ref.trim();
        const freq = item.freq.trim();
        if (!ref && !freq) continue;
        const key = `${ref}|${freq}`;
        if (!seenConcesionKeys.has(key)) {
          seenConcesionKeys.add(key);
          mergedConcesiones.push({ ref, freq });
        }
      }
    }
    if (typeof member.bandsScannedAt === 'string') {
      const candidate = member.bandsScannedAt.trim();
      if (candidate) {
        const ms = Date.parse(candidate);
        if (Number.isFinite(ms)) {
          if (ms > latestScannedMs) {
            latestScannedMs = ms;
            latestScannedAt = candidate;
          }
        } else if (
          latestScannedAt === undefined ||
          (latestScannedMs === Number.NEGATIVE_INFINITY &&
            candidate > latestScannedAt)
        ) {
          latestScannedAt = candidate;
        }
      }
    }
  }

  if (
    forceMergedGids
      ? mergedGids.length > 0
      : mergedGids.length > 1 ||
        (anyMemberHadMergedGids && mergedGids.length > 0)
  ) {
    merged.mergedGids = mergedGids;
  } else {
    delete merged.mergedGids;
  }
  if (anyHasBandas) {
    merged.bandas = normalizeAntennaBandsList(Array.from(seenBandas));
  }
  if (anyHasFrecuencias) {
    merged.frecuencias = Array.from(seenFrecuencias).sort(
      compareFrequencyRanges,
    );
  }
  if (anyHasConcesiones) {
    merged.concesiones = mergedConcesiones.sort(
      (a, b) =>
        compareFrequencyRanges(a.freq, b.freq) ||
        a.ref.localeCompare(b.ref, 'es', { numeric: true }),
    );
  }
  if (latestScannedAt !== undefined) {
    merged.bandsScannedAt = latestScannedAt;
  }
  return merged;
}

/**
 * Unifica de forma pura e idempotente todas las antenas y frecuencias de
 * XFERA MÓVILES, S.A.U. (Yoigo / Grupo MásMóvil) dentro de Orange (`op: 'orange'`):
 * - Normaliza cualquier registro heredado `'masmovil'` o entidad de Xfera a `op: 'orange'`.
 * - Fusiona pares con el mismo `gid` no vacío exacto.
 * - Fusiona emplazamientos colocalizados a `< maxDistanceMeters` (por defecto 30 m)
 *   cuando al menos un extremo procede de Xfera, prohibiendo unir dos estaciones
 *   nativas de `ORANGE ESPAGNE` con distinto `gid` y exigiendo enlace completo (`complete-linkage`).
 */
export function fuseXferaIntoOrangeInDataset(
  dataset: AntenasDataset,
  maxDistanceMeters = 30,
): AntenasDataset {
  const canonicalMeta = getCanonicalFusionMeta(dataset);
  if (canonicalMeta?.xferaClean && maxDistanceMeters <= 30) {
    return dataset;
  }
  const { antenas } = dataset;

  const rawOpsRecord = dataset.operators as unknown as
    | Record<string, unknown>
    | undefined;
  let hasLegacySummaryKeys = Boolean(
    rawOpsRecord && 'masmovil' in rawOpsRecord,
  );
  if (!hasLegacySummaryKeys && rawOpsRecord) {
    for (let i = 0; i < OPERATOR_ORDER.length; i++) {
      if (!(OPERATOR_ORDER[i] in rawOpsRecord)) {
        hasLegacySummaryKeys = true;
        break;
      }
    }
  }
  if (!hasLegacySummaryKeys && Array.isArray(dataset.provinces)) {
    for (let i = 0; i < dataset.provinces.length; i++) {
      const byOp = dataset.provinces[i]?.byOperator as
        | Record<string, unknown>
        | undefined;
      if (byOp && 'masmovil' in byOp) {
        hasLegacySummaryKeys = true;
        break;
      }
    }
  }

  let hasLegacyAntennaOp = false;
  const orangeIndices: number[] = [];
  const orangeRecords: AntennaRecord[] = [];
  const isNativeOrange: boolean[] = [];

  for (let i = 0; i < antenas.length; i++) {
    const rawAnt = antenas[i];
    const rawOp = rawAnt.op as string;
    const xferaEntity = isXferaLegalEntity(rawAnt.opRaw);
    const isLegacyMasmovil = rawOp === 'masmovil';
    if (rawOp === 'orange' || isLegacyMasmovil || xferaEntity) {
      const normalizedAnt =
        rawOp === 'orange' ? rawAnt : { ...rawAnt, op: 'orange' as const };
      if (rawOp !== 'orange') {
        hasLegacyAntennaOp = true;
      }
      orangeIndices.push(i);
      orangeRecords.push(normalizedAnt);
      isNativeOrange.push(!xferaEntity && !isLegacyMasmovil);
    }
  }

  const n = orangeRecords.length;
  const parent = new Int32Array(n);
  const hasNativeOrange = new Uint8Array(n);
  const clusterMembers: number[][] = new Array<number[]>(n);
  for (let k = 0; k < n; k++) {
    parent[k] = k;
    hasNativeOrange[k] = isNativeOrange[k] ? 1 : 0;
    clusterMembers[k] = [k];
  }

  const find = (x: number): number => {
    let root = x;
    while (parent[root] !== root) {
      root = parent[root];
    }
    let cur = x;
    while (cur !== root) {
      const next = parent[cur];
      parent[cur] = root;
      cur = next;
    }
    return root;
  };

  let fusionsCount = 0;
  const unionClusters = (rootA: number, rootB: number): boolean => {
    if (rootA === rootB) return false;
    const [keep, absorb] =
      clusterMembers[rootA].length >= clusterMembers[rootB].length
        ? [rootA, rootB]
        : [rootB, rootA];
    parent[absorb] = keep;
    if (hasNativeOrange[absorb]) {
      hasNativeOrange[keep] = 1;
    }
    const targetList = clusterMembers[keep];
    const sourceList = clusterMembers[absorb];
    for (let i = 0; i < sourceList.length; i++) {
      targetList.push(sourceList[i]);
    }
    sourceList.length = 0;
    fusionsCount++;
    return true;
  };

  // 1) Unión exacta por mismo Gis_ID no vacío
  if (n > 1) {
    const firstByGid = new Map<string, number>();
    for (let k = 0; k < n; k++) {
      const ant = orangeRecords[k];
      const gid = ant.gid.trim();
      if (gid) {
        const existingK = firstByGid.get(gid);
        if (existingK !== undefined) {
          unionClusters(find(existingK), find(k));
        } else {
          firstByGid.set(gid, k);
        }
      }
      if (ant.mergedGids) {
        for (let g = 0; g < ant.mergedGids.length; g++) {
          const mg = ant.mergedGids[g].trim();
          if (!mg) continue;
          const existingK = firstByGid.get(mg);
          if (existingK !== undefined) {
            unionClusters(find(existingK), find(k));
          } else {
            firstByGid.set(mg, k);
          }
        }
      }
    }
  }

  // 2) Unión espacial a < maxDistanceMeters cuando al menos un extremo es Xfera
  if (maxDistanceMeters > 0 && n > 1) {
    interface CandidateEdge {
      u: number;
      v: number;
      distKm: number;
      minId: string;
      maxId: string;
    }

    const cellDeg = Math.max(0.0006, maxDistanceMeters / 111320 / 0.65);
    const maxDistKm = maxDistanceMeters / 1000;
    const grid = new Map<number, number[]>();
    const candidateEdges: CandidateEdge[] = [];

    for (let k = 0; k < n; k++) {
      const ant = orangeRecords[k];
      const cx = Math.floor(ant.lat / cellDeg);
      const cy = Math.floor(ant.lon / cellDeg);

      for (let dx = -1; dx <= 1; dx++) {
        const rowBase = (cx + dx) * 4_000_000;
        for (let dy = -1; dy <= 1; dy++) {
          const bucket = grid.get(rowBase + (cy + dy));
          if (!bucket) continue;
          for (let b = 0; b < bucket.length; b++) {
            const otherK = bucket[b];
            if (isNativeOrange[otherK] && isNativeOrange[k]) {
              continue;
            }
            if (find(otherK) === find(k)) {
              continue;
            }
            const otherAnt = orangeRecords[otherK];
            const distKm = haversineDistanceKm(
              ant.lat,
              ant.lon,
              otherAnt.lat,
              otherAnt.lon,
            );
            if (distKm < maxDistKm) {
              const idU = otherAnt.id;
              const idV = ant.id;
              const [minId, maxId] = idU <= idV ? [idU, idV] : [idV, idU];
              candidateEdges.push({
                u: otherK,
                v: k,
                distKm,
                minId,
                maxId,
              });
            }
          }
        }
      }

      const cellKey = cx * 4_000_000 + cy;
      const existing = grid.get(cellKey);
      if (existing) {
        existing.push(k);
      } else {
        grid.set(cellKey, [k]);
      }
    }

    if (candidateEdges.length > 1) {
      candidateEdges.sort((a, b) => {
        if (a.distKm !== b.distKm) return a.distKm - b.distKm;
        if (a.minId !== b.minId) return a.minId < b.minId ? -1 : 1;
        if (a.maxId !== b.maxId) return a.maxId < b.maxId ? -1 : 1;
        return a.u - b.u || a.v - b.v;
      });
    }

    for (let e = 0; e < candidateEdges.length; e++) {
      const edge = candidateEdges[e];
      const rootA = find(edge.u);
      const rootB = find(edge.v);
      if (rootA === rootB) continue;
      if (hasNativeOrange[rootA] && hasNativeOrange[rootB]) {
        continue;
      }
      const membersA = clusterMembers[rootA];
      const membersB = clusterMembers[rootB];
      let allWithinMaxDist = true;
      for (let ia = 0; ia < membersA.length && allWithinMaxDist; ia++) {
        const antA = orangeRecords[membersA[ia]];
        for (let ib = 0; ib < membersB.length; ib++) {
          const antB = orangeRecords[membersB[ib]];
          if (
            haversineDistanceKm(antA.lat, antA.lon, antB.lat, antB.lon) >=
            maxDistKm
          ) {
            allWithinMaxDist = false;
            break;
          }
        }
      }
      if (allWithinMaxDist) {
        unionClusters(rootA, rootB);
      }
    }
  }

  if (!hasLegacyAntennaOp && !hasLegacySummaryKeys && fusionsCount === 0) {
    return dataset;
  }

  if (antenas.length === 0) {
    const legacyMasmovil = isPlainRecord(rawOpsRecord?.masmovil)
      ? rawOpsRecord.masmovil
      : null;
    const updatedEmptyOps = {} as Record<OperatorKey, OperatorSummary>;
    for (const opKey of OPERATOR_ORDER) {
      const prev = dataset.operators?.[opKey];
      updatedEmptyOps[opKey] = {
        key: opKey,
        name: prev?.name ?? OPERATOR_META[opKey].name,
        count: prev?.count ?? 0,
        legalEntities: prev?.legalEntities ? [...prev.legalEntities] : [],
      };
    }
    if (legacyMasmovil) {
      const addCount =
        typeof legacyMasmovil.count === 'number' &&
        Number.isFinite(legacyMasmovil.count)
          ? legacyMasmovil.count
          : 0;
      const entitiesSet = new Set<string>(updatedEmptyOps.orange.legalEntities);
      if (Array.isArray(legacyMasmovil.legalEntities)) {
        for (let i = 0; i < legacyMasmovil.legalEntities.length; i++) {
          const ent = legacyMasmovil.legalEntities[i];
          if (typeof ent === 'string' && ent.trim()) {
            entitiesSet.add(ent);
          }
        }
      }
      updatedEmptyOps.orange = {
        key: 'orange',
        name: OPERATOR_META.orange.name,
        count: updatedEmptyOps.orange.count + addCount,
        legalEntities: Array.from(entitiesSet).sort((a, b) =>
          a.localeCompare(b, 'es'),
        ),
      };
    }
    const cleanedProvinces: ProvinceSummary[] = (dataset.provinces ?? []).map(
      (p) => {
        const rawByOp = (p.byOperator ?? {}) as Record<string, number | undefined>;
        const legacyProvCount =
          typeof rawByOp.masmovil === 'number' && Number.isFinite(rawByOp.masmovil)
            ? rawByOp.masmovil
            : 0;
        const orderedByOp: Partial<Record<OperatorKey, number>> = {};
        for (const opKey of OPERATOR_ORDER) {
          const baseCount = rawByOp[opKey] ?? 0;
          const totalCount =
            opKey === 'orange' ? baseCount + legacyProvCount : baseCount;
          if (totalCount > 0) {
            orderedByOp[opKey] = totalCount;
          }
        }
        return {
          provincia: p.provincia,
          count: p.count,
          byOperator: orderedByOp,
        };
      },
    );
    return {
      ...dataset,
      operators: updatedEmptyOps,
      provinces: cleanedProvinces,
    };
  }

  const components = new Map<number, AntennaRecord[]>();
  for (let k = 0; k < n; k++) {
    const root = find(k);
    const ant = orangeRecords[k];
    const list = components.get(root);
    if (list) {
      list.push(ant);
    } else {
      components.set(root, [ant]);
    }
  }

  const mergedByRoot = new Map<number, AntennaRecord>();
  for (const [root, members] of components.entries()) {
    if (members.length === 1) {
      mergedByRoot.set(root, members[0]);
      continue;
    }
    const sortedMembers = [...members].sort(compareOrangeXferaCanonical);
    mergedByRoot.set(
      root,
      mergeAntennaComponentMembers(sortedMembers, false, 'orange'),
    );
  }

  const orangeIndexSet =
    n > 0 ? new Set<number>(orangeIndices) : new Set<number>();
  const emittedRoots = new Set<number>();
  const fusedAntenas: AntennaRecord[] = [];
  let orangeCursor = 0;

  for (let i = 0; i < antenas.length; i++) {
    if (!orangeIndexSet.has(i)) {
      fusedAntenas.push(antenas[i]);
      continue;
    }
    const root = find(orangeCursor++);
    if (!emittedRoots.has(root)) {
      emittedRoots.add(root);
      const mergedRec = mergedByRoot.get(root);
      if (mergedRec) {
        fusedAntenas.push(mergedRec);
      }
    }
  }

  const opCounts: Record<OperatorKey, number> = {
    movistar: 0,
    orange: 0,
    vodafone: 0,
    digi: 0,
    otros: 0,
  };
  const opEntities: Record<OperatorKey, Set<string>> = {
    movistar: new Set<string>(),
    orange: new Set<string>(),
    vodafone: new Set<string>(),
    digi: new Set<string>(),
    otros: new Set<string>(),
  };
  for (let k = 0; k < n; k++) {
    if (orangeRecords[k].opRaw) {
      opEntities.orange.add(orangeRecords[k].opRaw);
    }
  }

  const provMap = new Map<
    string,
    { count: number; byOperator: Partial<Record<OperatorKey, number>> }
  >();
  let fusedBandsPopulated = 0;

  for (let i = 0; i < fusedAntenas.length; i++) {
    const ant = fusedAntenas[i];
    opCounts[ant.op] = (opCounts[ant.op] ?? 0) + 1;
    if (ant.opRaw) {
      opEntities[ant.op].add(ant.opRaw);
    }
    if (Array.isArray(ant.bandas) || Array.isArray(ant.concesiones)) {
      fusedBandsPopulated += 1;
    }
    if (ant.prov) {
      let provEntry = provMap.get(ant.prov);
      if (!provEntry) {
        provEntry = { count: 0, byOperator: {} };
        provMap.set(ant.prov, provEntry);
      }
      provEntry.count += 1;
      provEntry.byOperator[ant.op] = (provEntry.byOperator[ant.op] ?? 0) + 1;
    }
  }

  const updatedOperators = {} as Record<OperatorKey, OperatorSummary>;
  for (const opKey of OPERATOR_ORDER) {
    const prev = dataset.operators?.[opKey];
    const entities = Array.from(opEntities[opKey]).sort((a, b) =>
      a.localeCompare(b, 'es'),
    );
    const resolvedName =
      opKey === 'orange' &&
      (!prev?.name || prev.name === 'Orange España')
        ? OPERATOR_META.orange.name
        : prev?.name ?? OPERATOR_META[opKey].name;
    updatedOperators[opKey] = {
      key: opKey,
      name: resolvedName,
      count: opCounts[opKey],
      legalEntities:
        entities.length > 0
          ? entities
          : opCounts[opKey] > 0 && prev?.legalEntities
            ? prev.legalEntities
            : [],
    };
  }

  const updatedProvinces: ProvinceSummary[] = Array.from(provMap.entries())
    .map(([provincia, stats]) => {
      const orderedByOp: Partial<Record<OperatorKey, number>> = {};
      for (const opKey of OPERATOR_ORDER) {
        const count = stats.byOperator[opKey] ?? 0;
        if (count > 0) {
          orderedByOp[opKey] = count;
        }
      }
      return {
        provincia,
        count: stats.count,
        byOperator: orderedByOp,
      };
    })
    .sort(
      (a, b) =>
        b.count - a.count || a.provincia.localeCompare(b.provincia, 'es'),
    );

  return {
    ...dataset,
    total: fusedAntenas.length,
    crawlStats: {
      ...dataset.crawlStats,
      ...(fusionsCount > 0 ||
      dataset.crawlStats.xferaFusedIntoOrange !== undefined
        ? {
            xferaFusedIntoOrange:
              (dataset.crawlStats.xferaFusedIntoOrange ?? 0) + fusionsCount,
          }
        : {}),
      ...(dataset.crawlStats.bandsPopulatedCount !== undefined ||
      fusedBandsPopulated > 0
        ? { bandsPopulatedCount: fusedBandsPopulated }
        : {}),
    },
    operators: updatedOperators,
    provinces: updatedProvinces,
    antenas: fusedAntenas,
  };
}

/**
 * Fusiona de forma pura e idempotente declaraciones duplicadas de Vodafone a
 * estrictamente `< maxDistanceMeters` metros (por defecto 35 m) usando malla
 * espacial + Union-Find y recalcula totales por operador y provincia si hubo fusiones.
 * Este pase solo actúa sobre Vodafone; la fusión de duplicados en la misma coordenada exacta
 * para todas las operadoras se aplica en `fuseSameOperatorExactCoordsInDataset`.
 */
export function fuseVodafoneAntennasInDataset(
  dataset: AntenasDataset,
  maxDistanceMeters = 35,
): AntenasDataset {
  const canonicalMeta = getCanonicalFusionMeta(dataset);
  if (canonicalMeta?.vodafoneClean && maxDistanceMeters <= 35) {
    return dataset;
  }
  const { antenas } = dataset;
  if (maxDistanceMeters <= 0 || antenas.length <= 1) {
    return dataset;
  }

  const vodaIndices: number[] = [];
  for (let i = 0; i < antenas.length; i++) {
    if (antenas[i].op === 'vodafone') {
      vodaIndices.push(i);
    }
  }

  const n = vodaIndices.length;
  if (n <= 1) {
    return dataset;
  }

  const parent = new Int32Array(n);
  for (let k = 0; k < n; k++) {
    parent[k] = k;
  }

  const find = (x: number): number => {
    let root = x;
    while (parent[root] !== root) {
      root = parent[root];
    }
    let cur = x;
    while (cur !== root) {
      const next = parent[cur];
      parent[cur] = root;
      cur = next;
    }
    return root;
  };

  const cellDeg = Math.max(0.0006, maxDistanceMeters / 111320 / 0.65);
  const maxDistKm = maxDistanceMeters / 1000;
  const grid = new Map<number, number[]>();
  let fusionsCount = 0;

  for (let k = 0; k < n; k++) {
    const ant = antenas[vodaIndices[k]];
    const cx = Math.floor(ant.lat / cellDeg);
    const cy = Math.floor(ant.lon / cellDeg);

    for (let dx = -1; dx <= 1; dx++) {
      const rowBase = (cx + dx) * 4_000_000;
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = grid.get(rowBase + (cy + dy));
        if (!bucket) continue;
        for (let b = 0; b < bucket.length; b++) {
          const otherK = bucket[b];
          const rootA = find(k);
          const rootB = find(otherK);
          if (rootA === rootB) continue;
          const otherAnt = antenas[vodaIndices[otherK]];
          if (
            haversineDistanceKm(ant.lat, ant.lon, otherAnt.lat, otherAnt.lon) <
            maxDistKm
          ) {
            parent[rootB] = rootA;
            fusionsCount++;
          }
        }
      }
    }

    const cellKey = cx * 4_000_000 + cy;
    const existing = grid.get(cellKey);
    if (existing) {
      existing.push(k);
    } else {
      grid.set(cellKey, [k]);
    }
  }

  if (fusionsCount === 0) {
    return dataset;
  }

  const components = new Map<number, AntennaRecord[]>();
  for (let k = 0; k < n; k++) {
    const root = find(k);
    const ant = antenas[vodaIndices[k]];
    const list = components.get(root);
    if (list) {
      list.push(ant);
    } else {
      components.set(root, [ant]);
    }
  }

  const mergedByRoot = new Map<number, AntennaRecord>();
  for (const [root, members] of components.entries()) {
    if (members.length === 1) {
      mergedByRoot.set(root, members[0]);
      continue;
    }

    const sortedMembers = [...members].sort(compareVodafoneCanonical);
    mergedByRoot.set(root, mergeAntennaComponentMembers(sortedMembers, true));
  }

  const emittedRoots = new Set<number>();
  const fusedAntenas: AntennaRecord[] = [];
  let vodaCursor = 0;

  for (let i = 0; i < antenas.length; i++) {
    const ant = antenas[i];
    if (ant.op !== 'vodafone') {
      fusedAntenas.push(ant);
      continue;
    }
    const root = find(vodaCursor++);
    if (!emittedRoots.has(root)) {
      emittedRoots.add(root);
      const mergedRec = mergedByRoot.get(root);
      if (mergedRec) {
        fusedAntenas.push(mergedRec);
      }
    }
  }

  const opCounts: Record<OperatorKey, number> = {
    movistar: 0,
    orange: 0,
    vodafone: 0,
    digi: 0,
    otros: 0,
  };
  const opEntities: Record<OperatorKey, Set<string>> = {
    movistar: new Set<string>(),
    orange: new Set<string>(),
    vodafone: new Set<string>(),
    digi: new Set<string>(),
    otros: new Set<string>(),
  };
  const provMap = new Map<
    string,
    { count: number; byOperator: Partial<Record<OperatorKey, number>> }
  >();
  let fusedBandsPopulated = 0;

  for (let i = 0; i < fusedAntenas.length; i++) {
    const ant = fusedAntenas[i];
    opCounts[ant.op] = (opCounts[ant.op] ?? 0) + 1;
    if (ant.opRaw) {
      opEntities[ant.op].add(ant.opRaw);
    }
    if (Array.isArray(ant.bandas) || Array.isArray(ant.concesiones)) {
      fusedBandsPopulated += 1;
    }
    if (ant.prov) {
      let provEntry = provMap.get(ant.prov);
      if (!provEntry) {
        provEntry = { count: 0, byOperator: {} };
        provMap.set(ant.prov, provEntry);
      }
      provEntry.count += 1;
      provEntry.byOperator[ant.op] = (provEntry.byOperator[ant.op] ?? 0) + 1;
    }
  }

  const updatedOperators = {} as Record<OperatorKey, OperatorSummary>;
  for (const opKey of OPERATOR_ORDER) {
    const prev = dataset.operators?.[opKey];
    const entities = Array.from(opEntities[opKey]).sort((a, b) =>
      a.localeCompare(b, 'es'),
    );
    updatedOperators[opKey] = {
      key: opKey,
      name: prev?.name ?? OPERATOR_META[opKey].name,
      count: opCounts[opKey],
      legalEntities:
        entities.length > 0
          ? entities
          : opCounts[opKey] > 0 && prev?.legalEntities
            ? prev.legalEntities
            : [],
    };
  }

  const updatedProvinces: ProvinceSummary[] = Array.from(provMap.entries())
    .map(([provincia, stats]) => {
      const orderedByOp: Partial<Record<OperatorKey, number>> = {};
      for (const opKey of OPERATOR_ORDER) {
        const count = stats.byOperator[opKey] ?? 0;
        if (count > 0) {
          orderedByOp[opKey] = count;
        }
      }
      return {
        provincia,
        count: stats.count,
        byOperator: orderedByOp,
      };
    })
    .sort(
      (a, b) =>
        b.count - a.count || a.provincia.localeCompare(b.provincia, 'es'),
    );

  return {
    ...dataset,
    total: fusedAntenas.length,
    crawlStats: {
      ...dataset.crawlStats,
      vodafoneFusedDuplicates:
        (dataset.crawlStats.vodafoneFusedDuplicates ?? 0) + fusionsCount,
      ...(dataset.crawlStats.bandsPopulatedCount !== undefined ||
      fusedBandsPopulated > 0
        ? { bandsPopulatedCount: fusedBandsPopulated }
        : {}),
    },
    operators: updatedOperators,
    provinces: updatedProvinces,
    antenas: fusedAntenas,
  };
}

function compareExactCoordCanonical(
  a: AntennaRecord,
  b: AntennaRecord,
): number {
  const effOp = normalizeOperatorKeyInput(a.op, a.opRaw) ?? a.op;
  if (effOp === 'orange') {
    const aXfera =
      (a.op as string) === 'masmovil' || isXferaLegalEntity(a.opRaw) ? 1 : 0;
    const bXfera =
      (b.op as string) === 'masmovil' || isXferaLegalEntity(b.opRaw) ? 1 : 0;
    if (aXfera !== bXfera) return aXfera - bXfera;
  }

  const aGid = a.gid.trim();
  const bGid = b.gid.trim();
  const aEmpty = aGid.length === 0 ? 1 : 0;
  const bEmpty = bGid.length === 0 ? 1 : 0;
  if (aEmpty !== bEmpty) return aEmpty - bEmpty;

  if (effOp === 'vodafone') {
    const aZeros = countRedundantLeadingZeros(aGid);
    const bZeros = countRedundantLeadingZeros(bGid);
    if (aZeros !== bZeros) return aZeros - bZeros;
  }

  const aHasDir = a.dir.trim().length > 0 ? 1 : 0;
  const bHasDir = b.dir.trim().length > 0 ? 1 : 0;
  const aHasMun = a.mun.trim().length > 0 ? 1 : 0;
  const bHasMun = b.mun.trim().length > 0 ? 1 : 0;
  const aProv = a.prov.trim();
  const bProv = b.prov.trim();
  const aHasProv = aProv.length > 0 && aProv !== 'SIN PROVINCIA' ? 1 : 0;
  const bHasProv = bProv.length > 0 && bProv !== 'SIN PROVINCIA' ? 1 : 0;

  const aComp = aHasDir + aHasMun + aHasProv;
  const bComp = bHasDir + bHasMun + bHasProv;
  if (aComp !== bComp) return bComp - aComp;

  if (aHasDir !== bHasDir) return bHasDir - aHasDir;
  if (aHasMun !== bHasMun) return bHasMun - aHasMun;
  if (aHasProv !== bHasProv) return bHasProv - aHasProv;

  if (aGid !== bGid) return aGid < bGid ? -1 : 1;
  const aId = a.id.trim();
  const bId = b.id.trim();
  if (aId !== bId) return aId < bId ? -1 : 1;
  return 0;
}

/**
 * Fusiona de forma pura e idempotente declaraciones duplicadas de cualquier misma
 * operadora (incluyendo Orange, Telefónica/Movistar, Vodafone, DIGI y operadores
 * regionales con idéntica razón social) declaradas en la MISMA coordenada exacta `(lat, lon)`.
 * Excepción Telefónica: si 2 o más antenas de Telefónica en la misma coordenada exacta
 * disponen cada una de banda N78 (3500 MHz), NO se fusionan.
 * Las estaciones de Telefónica, Orange nativo, DIGI u otros en coordenadas distintas
 * (aunque disten pocos metros) jamás se fusionan en este pase.
 */
function fuseSameOperatorExactCoordsWithMeta(dataset: AntenasDataset): {
  dataset: AntenasDataset;
  subsetSafe: boolean;
} {
  const canonicalMeta = getCanonicalFusionMeta(dataset);
  if (canonicalMeta?.exactCoordClean) {
    return {
      dataset,
      subsetSafe: canonicalMeta.subsetDefensiveFusionFree,
    };
  }
  const { antenas } = dataset;
  if (antenas.length <= 1) {
    return { dataset, subsetSafe: true };
  }

  const firstIdxByKey = new Map<string, number>();
  let duplicateGroups: Map<string, number[]> | null = null;

  for (let i = 0; i < antenas.length; i++) {
    const key = buildSameOperatorExactCoordKey(antenas[i]);
    if (key === null) continue;
    const firstIdx = firstIdxByKey.get(key);
    if (firstIdx !== undefined) {
      if (duplicateGroups === null) {
        duplicateGroups = new Map<string, number[]>();
      }
      let bucket = duplicateGroups.get(key);
      if (!bucket) {
        bucket = [firstIdx, i];
        duplicateGroups.set(key, bucket);
      } else {
        bucket.push(i);
      }
    } else {
      firstIdxByKey.set(key, i);
    }
  }

  if (duplicateGroups === null) {
    return { dataset, subsetSafe: true };
  }

  const replacementByIdx = new Map<number, AntennaRecord>();
  const skipIdx = new Set<number>();
  let fusionsCount = 0;
  let subsetSafe = true;

  for (const indices of duplicateGroups.values()) {
    const members = indices.map((idx) => antenas[idx]);
    const { fusibleIndices } = partitionExactCoordSameOperatorGroup(members);
    if (fusibleIndices.length < 2) {
      if (subsetSafe && hasSubsetExactCoordFusionRisk(members)) {
        subsetSafe = false;
      }
      continue;
    }
    fusionsCount += fusibleIndices.length - 1;
    const fusibleOriginalIndices = fusibleIndices.map(
      (localIdx) => indices[localIdx],
    );
    const fusibleMembers = fusibleOriginalIndices.map((idx) => antenas[idx]);
    const sortedMembers = [...fusibleMembers].sort(compareExactCoordCanonical);
    const normalizedOp =
      normalizeOperatorKeyInput(sortedMembers[0].op, sortedMembers[0].opRaw) ??
      sortedMembers[0].op;
    replacementByIdx.set(
      fusibleOriginalIndices[0],
      mergeAntennaComponentMembers(sortedMembers, false, normalizedOp),
    );
    for (let k = 1; k < fusibleOriginalIndices.length; k++) {
      skipIdx.add(fusibleOriginalIndices[k]);
    }
  }

  if (fusionsCount === 0) {
    return { dataset, subsetSafe };
  }

  const fusedAntenas: AntennaRecord[] = [];
  for (let i = 0; i < antenas.length; i++) {
    if (skipIdx.has(i)) continue;
    fusedAntenas.push(replacementByIdx.get(i) ?? antenas[i]);
  }

  const opCounts: Record<OperatorKey, number> = {
    movistar: 0,
    orange: 0,
    vodafone: 0,
    digi: 0,
    otros: 0,
  };
  const opEntities: Record<OperatorKey, Set<string>> = {
    movistar: new Set<string>(),
    orange: new Set<string>(),
    vodafone: new Set<string>(),
    digi: new Set<string>(),
    otros: new Set<string>(),
  };
  for (let i = 0; i < antenas.length; i++) {
    const ant = antenas[i];
    const normOp = normalizeOperatorKeyInput(ant.op, ant.opRaw) ?? ant.op;
    if (ant.opRaw) {
      opEntities[normOp].add(ant.opRaw);
    }
  }

  const provMap = new Map<
    string,
    { count: number; byOperator: Partial<Record<OperatorKey, number>> }
  >();
  let fusedBandsPopulated = 0;

  for (let i = 0; i < fusedAntenas.length; i++) {
    const ant = fusedAntenas[i];
    opCounts[ant.op] = (opCounts[ant.op] ?? 0) + 1;
    if (ant.opRaw) {
      opEntities[ant.op].add(ant.opRaw);
    }
    if (Array.isArray(ant.bandas) || Array.isArray(ant.concesiones)) {
      fusedBandsPopulated += 1;
    }
    if (ant.prov) {
      let provEntry = provMap.get(ant.prov);
      if (!provEntry) {
        provEntry = { count: 0, byOperator: {} };
        provMap.set(ant.prov, provEntry);
      }
      provEntry.count += 1;
      provEntry.byOperator[ant.op] = (provEntry.byOperator[ant.op] ?? 0) + 1;
    }
  }

  const updatedOperators = {} as Record<OperatorKey, OperatorSummary>;
  for (const opKey of OPERATOR_ORDER) {
    const prev = dataset.operators?.[opKey];
    const entities = Array.from(opEntities[opKey]).sort((a, b) =>
      a.localeCompare(b, 'es'),
    );
    updatedOperators[opKey] = {
      key: opKey,
      name: prev?.name ?? OPERATOR_META[opKey].name,
      count: opCounts[opKey],
      legalEntities:
        entities.length > 0
          ? entities
          : opCounts[opKey] > 0 && prev?.legalEntities
            ? prev.legalEntities
            : [],
    };
  }

  const updatedProvinces: ProvinceSummary[] = Array.from(provMap.entries())
    .map(([provincia, stats]) => {
      const orderedByOp: Partial<Record<OperatorKey, number>> = {};
      for (const opKey of OPERATOR_ORDER) {
        const count = stats.byOperator[opKey] ?? 0;
        if (count > 0) {
          orderedByOp[opKey] = count;
        }
      }
      return {
        provincia,
        count: stats.count,
        byOperator: orderedByOp,
      };
    })
    .sort(
      (a, b) =>
        b.count - a.count || a.provincia.localeCompare(b.provincia, 'es'),
    );

  return {
    dataset: {
      ...dataset,
      total: fusedAntenas.length,
      crawlStats: {
        ...dataset.crawlStats,
        exactCoordFusedDuplicates:
          (dataset.crawlStats.exactCoordFusedDuplicates ?? 0) + fusionsCount,
        ...(dataset.crawlStats.bandsPopulatedCount !== undefined ||
        fusedBandsPopulated > 0
          ? { bandsPopulatedCount: fusedBandsPopulated }
          : {}),
      },
      operators: updatedOperators,
      provinces: updatedProvinces,
      antenas: fusedAntenas,
    },
    subsetSafe,
  };
}

export function fuseSameOperatorExactCoordsInDataset(
  dataset: AntenasDataset,
): AntenasDataset {
  return fuseSameOperatorExactCoordsWithMeta(dataset).dataset;
}

/**
 * Fusiona de forma pura e idempotente declaraciones de una misma operadora
 * (Orange/MasOrange, Vodafone, DIGI y operadores regionales con idéntica razón social)
 * situadas a `< maxDistanceMeters` (`18 m` por defecto, `MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS`)
 * mediante enlace completo (`complete-linkage`) en 1 única estación con bandas,
 * frecuencias, concesiones y `mergedGids` combinados.
 *
 * Telefónica (`movistar`) queda estrictamente excluida de este pase: sus estaciones
 * solo se fusionan entre sí cuando comparten la misma coordenada exacta (`0 m`, en
 * `fuseSameOperatorExactCoordsInDataset`, salvo parejas donde cada una tiene banda N78).
 */
export function fuseSameOperatorNearbyInDataset(
  dataset: AntenasDataset,
  maxDistanceMeters = MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
): AntenasDataset {
  const canonicalMeta = getCanonicalFusionMeta(dataset);
  if (
    canonicalMeta?.nearbyClean &&
    maxDistanceMeters <= MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS
  ) {
    return dataset;
  }
  const { antenas } = dataset;
  if (maxDistanceMeters <= 0 || antenas.length <= 1) {
    return dataset;
  }

  const nearbyGroups = clusterSameOperatorNearbyByCompleteLinkage(
    antenas,
    maxDistanceMeters,
  );
  if (nearbyGroups.length === 0) {
    return dataset;
  }

  const replacementByIdx = new Map<number, AntennaRecord>();
  const skipIdx = new Set<number>();
  let fusionsCount = 0;

  for (let c = 0; c < nearbyGroups.length; c++) {
    const indices = nearbyGroups[c];
    if (indices.length < 2) continue;
    fusionsCount += indices.length - 1;
    const members = indices.map((idx) => antenas[idx]);
    const sortedMembers = [...members].sort(compareExactCoordCanonical);
    const normalizedOp =
      normalizeOperatorKeyInput(sortedMembers[0].op, sortedMembers[0].opRaw) ??
      sortedMembers[0].op;
    replacementByIdx.set(
      indices[0],
      mergeAntennaComponentMembers(sortedMembers, false, normalizedOp),
    );
    for (let k = 1; k < indices.length; k++) {
      skipIdx.add(indices[k]);
    }
  }

  if (fusionsCount === 0) {
    return dataset;
  }

  const fusedAntenas: AntennaRecord[] = [];
  for (let i = 0; i < antenas.length; i++) {
    if (skipIdx.has(i)) continue;
    fusedAntenas.push(replacementByIdx.get(i) ?? antenas[i]);
  }

  const opCounts: Record<OperatorKey, number> = {
    movistar: 0,
    orange: 0,
    vodafone: 0,
    digi: 0,
    otros: 0,
  };
  const opEntities: Record<OperatorKey, Set<string>> = {
    movistar: new Set<string>(),
    orange: new Set<string>(),
    vodafone: new Set<string>(),
    digi: new Set<string>(),
    otros: new Set<string>(),
  };
  for (let i = 0; i < antenas.length; i++) {
    const ant = antenas[i];
    const normOp = normalizeOperatorKeyInput(ant.op, ant.opRaw) ?? ant.op;
    if (ant.opRaw) {
      opEntities[normOp].add(ant.opRaw);
    }
  }

  const provMap = new Map<
    string,
    { count: number; byOperator: Partial<Record<OperatorKey, number>> }
  >();
  let fusedBandsPopulated = 0;

  for (let i = 0; i < fusedAntenas.length; i++) {
    const ant = fusedAntenas[i];
    opCounts[ant.op] = (opCounts[ant.op] ?? 0) + 1;
    if (ant.opRaw) {
      opEntities[ant.op].add(ant.opRaw);
    }
    if (Array.isArray(ant.bandas) || Array.isArray(ant.concesiones)) {
      fusedBandsPopulated += 1;
    }
    if (ant.prov) {
      let provEntry = provMap.get(ant.prov);
      if (!provEntry) {
        provEntry = { count: 0, byOperator: {} };
        provMap.set(ant.prov, provEntry);
      }
      provEntry.count += 1;
      provEntry.byOperator[ant.op] = (provEntry.byOperator[ant.op] ?? 0) + 1;
    }
  }

  const updatedOperators = {} as Record<OperatorKey, OperatorSummary>;
  for (const opKey of OPERATOR_ORDER) {
    const prev = dataset.operators?.[opKey];
    const entities = Array.from(opEntities[opKey]).sort((a, b) =>
      a.localeCompare(b, 'es'),
    );
    updatedOperators[opKey] = {
      key: opKey,
      name: prev?.name ?? OPERATOR_META[opKey].name,
      count: opCounts[opKey],
      legalEntities:
        entities.length > 0
          ? entities
          : opCounts[opKey] > 0 && prev?.legalEntities
            ? prev.legalEntities
            : [],
    };
  }

  const updatedProvinces: ProvinceSummary[] = Array.from(provMap.entries())
    .map(([provincia, stats]) => {
      const orderedByOp: Partial<Record<OperatorKey, number>> = {};
      for (const opKey of OPERATOR_ORDER) {
        const count = stats.byOperator[opKey] ?? 0;
        if (count > 0) {
          orderedByOp[opKey] = count;
        }
      }
      return {
        provincia,
        count: stats.count,
        byOperator: orderedByOp,
      };
    })
    .sort(
      (a, b) =>
        b.count - a.count || a.provincia.localeCompare(b.provincia, 'es'),
    );

  return {
    ...dataset,
    total: fusedAntenas.length,
    crawlStats: {
      ...dataset.crawlStats,
      sameOperatorNearbyFusedDuplicates:
        (dataset.crawlStats.sameOperatorNearbyFusedDuplicates ?? 0) +
        fusionsCount,
      ...(dataset.crawlStats.bandsPopulatedCount !== undefined ||
      fusedBandsPopulated > 0
        ? { bandsPopulatedCount: fusedBandsPopulated }
        : {}),
    },
    operators: updatedOperators,
    provinces: updatedProvinces,
    antenas: fusedAntenas,
  };
}

interface CanonicalFusionMeta {
  antenas: readonly AntennaRecord[];
  xferaClean: boolean;
  vodafoneClean: boolean;
  exactCoordClean: boolean;
  nearbyClean: boolean;
  subsetDefensiveFusionFree: boolean;
}

const CANONICALLY_FUSED_DATASETS = new WeakMap<
  AntenasDataset,
  CanonicalFusionMeta
>();

const BANDS_NORMALIZED_DATASETS = new WeakMap<
  AntenasDataset,
  readonly AntennaRecord[]
>();

function getCanonicalFusionMeta(
  dataset: AntenasDataset,
): CanonicalFusionMeta | undefined {
  const meta = CANONICALLY_FUSED_DATASETS.get(dataset);
  return meta && meta.antenas === dataset.antenas ? meta : undefined;
}

function fuseAllSameOperatorInDataset(
  dataset: AntenasDataset,
): AntenasDataset {
  if (getCanonicalFusionMeta(dataset)) {
    return dataset;
  }
  const afterXfera = fuseXferaIntoOrangeInDataset(dataset);
  const xferaHadNoOp = afterXfera === dataset;
  const afterVodafone = fuseVodafoneAntennasInDataset(afterXfera);
  const exactResult = fuseSameOperatorExactCoordsWithMeta(afterVodafone);
  const afterExact = exactResult.dataset;
  const afterNearby = fuseSameOperatorNearbyInDataset(afterExact);
  const nearbyClean = afterNearby === afterExact;
  const subsetDefensiveFusionFree = exactResult.subsetSafe && nearbyClean;
  const xferaClean =
    xferaHadNoOp && afterExact === afterVodafone && nearbyClean;

  CANONICALLY_FUSED_DATASETS.set(afterNearby, {
    antenas: afterNearby.antenas,
    xferaClean,
    vodafoneClean: true,
    exactCoordClean: true,
    nearbyClean,
    subsetDefensiveFusionFree,
  });
  if (
    afterNearby !== dataset &&
    BANDS_NORMALIZED_DATASETS.get(dataset) === dataset.antenas
  ) {
    BANDS_NORMALIZED_DATASETS.set(afterNearby, afterNearby.antenas);
  }
  return afterNearby;
}

export function bandCodeToDomId(band: string): string {
  return `filter-band-${band
    .trim()
    .toLowerCase()
    .replace(/\+/g, '-plus')
    .replace(/\s+/g, '-')}`;
}

const N78_PLUS_IDS_BY_ANTENAS = new WeakMap<
  readonly AntennaRecord[],
  ReadonlySet<string>
>();
const EMPTY_N78_PLUS_IDS: ReadonlySet<string> = new Set<string>();

/**
 * IDs de las antenas "N78+": antenas de Movistar con N78 que comparten emplazamiento multioperador
 * (`< 18 m`) con DIGI en el dataset completo (sin filtros), junto con las antenas de DIGI de esos
 * mismos emplazamientos (comparten la N78 de Telefónica). Es la misma condición con la que la tarjeta
 * de bandas del mapa muestra "N78+" en amarillo. Se cachea por array de antenas.
 */
export function getN78PlusAntennaIds(
  derived:
    | (Pick<DerivedAntenasStructures, 'dataset'> &
        Partial<
          Pick<DerivedAntenasStructures, 'colocatedSiteIndex' | 'bandCodeMasksById'>
        >)
    | null
    | undefined,
): ReadonlySet<string> {
  const antenas = derived?.dataset?.antenas;
  if (!derived || !antenas || antenas.length === 0) {
    return EMPTY_N78_PLUS_IDS;
  }
  const cached = N78_PLUS_IDS_BY_ANTENAS.get(antenas);
  if (cached) {
    return cached;
  }

  let hasMovistar = false;
  let hasDigi = false;
  for (let i = 0; i < antenas.length && !(hasMovistar && hasDigi); i++) {
    const op = antenas[i].op;
    if (op === 'digi') {
      hasDigi = true;
    } else if (op === 'movistar') {
      hasMovistar = true;
    }
  }
  if (!hasMovistar || !hasDigi) {
    N78_PLUS_IDS_BY_ANTENAS.set(antenas, EMPTY_N78_PLUS_IDS);
    return EMPTY_N78_PLUS_IDS;
  }

  const siteIndex =
    derived.colocatedSiteIndex ?? getOrBuildColocatedSiteIndex(antenas);
  const masksById = derived.bandCodeMasksById;
  const ids = new Set<string>();
  const sites = siteIndex.fullSites;
  for (let s = 0; s < sites.length; s++) {
    const site = sites[s];
    if (!site.isMultiOperator) continue;
    const members = site.members;
    let siteHasDigi = false;
    let siteHasMovistar = false;
    for (let m = 0; m < members.length; m++) {
      if (members[m].op === 'digi') siteHasDigi = true;
      else if (members[m].op === 'movistar') siteHasMovistar = true;
    }
    if (!siteHasDigi || !siteHasMovistar) continue;
    let siteHasMovistarWithN78 = false;
    for (let m = 0; m < members.length; m++) {
      const member = members[m];
      if (member.op !== 'movistar') continue;
      const mask =
        masksById?.get(member.id) ?? computeAntennaRfBandMask(member);
      if ((mask & BIT_N78) !== 0) {
        ids.add(member.id);
        siteHasMovistarWithN78 = true;
      }
    }
    if (siteHasMovistarWithN78) {
      for (let m = 0; m < members.length; m++) {
        const member = members[m];
        if (member.op === 'digi') {
          ids.add(member.id);
        }
      }
    }
  }

  const result: ReadonlySet<string> = ids.size > 0 ? ids : EMPTY_N78_PLUS_IDS;
  N78_PLUS_IDS_BY_ANTENAS.set(antenas, result);
  return result;
}

const AVAILABLE_BANDS_WITH_VIRTUAL_N78_BY_ANTENAS = new WeakMap<
  readonly AntennaRecord[],
  BandOption[]
>();

/**
 * Devuelve `derived.availableBands` sumando a `"N78"` las antenas de DIGI que comparten
 * la banda N78 de Telefónica en el mismo emplazamiento (`< 18 m`) sin tener `N78` propia.
 * Se cachea por array de antenas.
 */
export function getAvailableBandsWithVirtualN78(
  derived:
    | (Pick<DerivedAntenasStructures, 'dataset' | 'availableBands'> &
        Partial<
          Pick<
            DerivedAntenasStructures,
            'colocatedSiteIndex' | 'bandCodeMasks' | 'bandCodeMasksById' | 'byId'
          >
        >)
    | null
    | undefined,
): BandOption[] {
  const availableBands = derived?.availableBands;
  const antenas = derived?.dataset?.antenas;
  if (!derived || !antenas || !availableBands || availableBands.length === 0) {
    return [];
  }
  const cached = AVAILABLE_BANDS_WITH_VIRTUAL_N78_BY_ANTENAS.get(antenas);
  if (cached) {
    return cached;
  }

  const n78PlusIds = getN78PlusAntennaIds(derived);
  let virtualDigiN78Count = 0;
  if (n78PlusIds.size > 0) {
    const byId = derived.byId;
    const masksById = derived.bandCodeMasksById;
    if (byId) {
      for (const id of n78PlusIds) {
        const ant = byId.get(id);
        if (!ant || ant.op !== 'digi') continue;
        const rawMask = masksById?.get(id) ?? computeAntennaRfBandMask(ant);
        if ((rawMask & BIT_N78) === 0) {
          virtualDigiN78Count += 1;
        }
      }
    } else {
      const bandCodeMasks =
        derived.bandCodeMasks && derived.bandCodeMasks.length === antenas.length
          ? derived.bandCodeMasks
          : null;
      for (let i = 0; i < antenas.length; i++) {
        const ant = antenas[i];
        if (ant.op !== 'digi' || !n78PlusIds.has(ant.id)) continue;
        const rawMask =
          bandCodeMasks !== null
            ? bandCodeMasks[i]
            : (masksById?.get(ant.id) ?? computeAntennaRfBandMask(ant));
        if ((rawMask & BIT_N78) === 0) {
          virtualDigiN78Count += 1;
        }
      }
    }
  }

  if (virtualDigiN78Count === 0) {
    AVAILABLE_BANDS_WITH_VIRTUAL_N78_BY_ANTENAS.set(antenas, availableBands);
    return availableBands;
  }

  let updatedN78 = false;
  const result: BandOption[] = availableBands.map((item) => {
    if (item.band === 'N78') {
      updatedN78 = true;
      return { band: item.band, count: item.count + virtualDigiN78Count };
    }
    return item;
  });
  if (!updatedN78) {
    result.push({ band: 'N78', count: virtualDigiN78Count });
  }
  AVAILABLE_BANDS_WITH_VIRTUAL_N78_BY_ANTENAS.set(antenas, result);
  return result;
}

/** Inserta la opción virtual "N78+" justo después de "N78" en la lista de bandas del filtro del mapa */
export function withN78PlusBandOption(
  bands: readonly BandOption[],
  n78PlusCount: number,
): BandOption[] {
  if (bands.length === 0) {
    return [];
  }
  const result: BandOption[] = [];
  let inserted = false;
  for (let i = 0; i < bands.length; i++) {
    const item = bands[i];
    if (item.band === N78_PLUS_FILTER_BAND) continue;
    result.push(item);
    if (item.band === 'N78') {
      result.push({ band: N78_PLUS_FILTER_BAND, count: n78PlusCount });
      inserted = true;
    }
  }
  if (!inserted) {
    result.push({ band: N78_PLUS_FILTER_BAND, count: n78PlusCount });
  }
  return result;
}

const COLOCATED_SITE_INDEX_BY_ANTENAS = new WeakMap<
  readonly AntennaRecord[],
  ColocatedSiteIndex
>();

function getOrBuildColocatedSiteIndex(
  antenas: readonly AntennaRecord[],
  assumeSubsetDefensiveFusionFree = false,
  precomputedMicroMask?: Uint8Array,
): ColocatedSiteIndex {
  const cached = COLOCATED_SITE_INDEX_BY_ANTENAS.get(antenas);
  if (cached) {
    return cached;
  }
  const built = buildColocatedSiteIndex(
    antenas,
    MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
    assumeSubsetDefensiveFusionFree || precomputedMicroMask !== undefined
      ? {
          ...(assumeSubsetDefensiveFusionFree
            ? { assumeSubsetDefensiveFusionFree: true }
            : {}),
          ...(precomputedMicroMask !== undefined
            ? { precomputedMicroMask }
            : {}),
        }
      : undefined,
  );
  COLOCATED_SITE_INDEX_BY_ANTENAS.set(antenas, built);
  return built;
}

function buildAntenasSearchIndex(
  antenas: readonly AntennaRecord[],
  bandCodeMasks: Uint16Array,
): string[] {
  const searchIndex = new Array<string>(antenas.length);
  for (let i = 0; i < antenas.length; i++) {
    const ant = antenas[i];
    const antMask = bandCodeMasks[i];
    const extraGids =
      ant.mergedGids && ant.mergedGids.length > 0
        ? ant.mergedGids.join(' ')
        : '';
    const bandCodesText = formatRfBandMaskText(antMask);
    const antBandsArr = Array.isArray(ant.bandas) ? ant.bandas : [];
    const has26GhzBand = antBandsArr.includes('26 GHz');
    const hasN258Code = (antMask & BIT_N258) !== 0;
    const bandsText = has26GhzBand
      ? `${antBandsArr.join(' ')} 26ghz`
      : hasN258Code
        ? `${antBandsArr.join(' ')} 26 ghz 26ghz`.trim()
        : antBandsArr.join(' ');
    const freqsText = (ant.frecuencias ?? []).join(' ');
    const concesionesText =
      ant.concesiones && ant.concesiones.length > 0
        ? ant.concesiones.map((c) => `${c.ref} ${c.freq}`).join(' ')
        : '';
    searchIndex[i] = normalizeSearchText(
      bandCodesText
        ? `${ant.gid} ${extraGids} ${ant.mun} ${ant.prov} ${ant.dir} ${ant.opRaw} ${ant.op} ${bandsText} ${freqsText} ${concesionesText} ${bandCodesText}`
        : `${ant.gid} ${extraGids} ${ant.mun} ${ant.prov} ${ant.dir} ${ant.opRaw} ${ant.op} ${bandsText} ${freqsText} ${concesionesText}`,
    );
  }
  return searchIndex;
}

function ensureDatasetBandsHydratedAndNormalized(
  inputDataset: AntenasDataset,
): AntenasDataset {
  if (BANDS_NORMALIZED_DATASETS.get(inputDataset) === inputDataset.antenas) {
    return inputDataset;
  }
  const sourceAntenas = inputDataset.antenas;
  let normalizedAntenas: AntennaRecord[] | null = null;
  for (let i = 0; i < sourceAntenas.length; i++) {
    const candidate = sourceAntenas[i];
    let nextRecord = hydrateAntennaRecordBands(candidate);
    if (
      Array.isArray(nextRecord.bandas) &&
      !isNormalizedBandsArray(nextRecord.bandas)
    ) {
      nextRecord = {
        ...nextRecord,
        bandas: normalizeAntennaBandsList(nextRecord.bandas),
      };
    }
    if (nextRecord !== candidate) {
      if (normalizedAntenas === null) {
        normalizedAntenas = sourceAntenas.slice();
      }
      normalizedAntenas[i] = nextRecord;
    }
  }
  const hydratedDataset: AntenasDataset =
    normalizedAntenas !== null
      ? { ...inputDataset, antenas: normalizedAntenas }
      : inputDataset;
  BANDS_NORMALIZED_DATASETS.set(hydratedDataset, hydratedDataset.antenas);
  const inputCanonicalMeta = getCanonicalFusionMeta(inputDataset);
  if (normalizedAntenas !== null && inputCanonicalMeta) {
    CANONICALLY_FUSED_DATASETS.set(hydratedDataset, {
      ...inputCanonicalMeta,
      antenas: hydratedDataset.antenas,
    });
  }
  return hydratedDataset;
}

export function buildDerivedAntenasStructures(
  inputDataset: AntenasDataset,
): DerivedAntenasStructures {
  const hydratedDataset = ensureDatasetBandsHydratedAndNormalized(inputDataset);
  const dataset = fuseAllSameOperatorInDataset(hydratedDataset);
  const fusedCanonicalMeta = getCanonicalFusionMeta(dataset);
  BANDS_NORMALIZED_DATASETS.set(dataset, dataset.antenas);
  const assumeSubsetDefensiveFusionFree =
    fusedCanonicalMeta?.subsetDefensiveFusionFree === true;
  const { antenas } = dataset;

  const operatorCounts: Record<OperatorKey, number> = {
    movistar: 0,
    orange: 0,
    vodafone: 0,
    digi: 0,
    otros: 0,
  };

  const munMapByProv = new Map<string, Map<string, number>>();
  const uniqueMunSet = new Set<string>();
  const provAccum = new Map<
    string,
    { sumLat: number; sumLon: number; count: number; byOp: Partial<Record<OperatorKey, number>> }
  >();
  const bandCodeMasks = new Uint16Array(antenas.length);
  const rawBandMasks = new Uint16Array(antenas.length);
  const cartel5gMask = new Uint8Array(antenas.length);
  const bandCodeMasksById = new Map<string, number>();
  const bandBitCounts = new Uint32Array(ALL_RF_BAND_CODES.length);
  let n28FilterCount = 0;
  let anyBandMaskNonZero = false;
  let bandsPopulatedCount = 0;
  const byId = new Map<string, AntennaRecord>();
  const byGid = new Map<string, AntennaRecord>();
  const byNormalizedGid = new Map<string, AntennaRecord | AntennaRecord[]>();

  for (let i = 0; i < antenas.length; i++) {
    const ant = antenas[i];
    operatorCounts[ant.op] = (operatorCounts[ant.op] ?? 0) + 1;

    byId.set(ant.id, ant);
    if (!byGid.has(ant.gid)) {
      byGid.set(ant.gid, ant);
    }
    const normGid = ant.gid.trim().toUpperCase();
    if (normGid) {
      const existing = byNormalizedGid.get(normGid);
      if (existing === undefined) {
        byNormalizedGid.set(normGid, ant);
      } else if (Array.isArray(existing)) {
        existing.push(ant);
      } else {
        byNormalizedGid.set(normGid, [existing, ant]);
      }
    }

    if (Array.isArray(ant.bandas) || Array.isArray(ant.concesiones)) {
      bandsPopulatedCount += 1;
    }

    const antMaskRaw = computeAntennaRfBandMaskRaw(ant);
    const antMask = antMaskRaw & RF_BAND_BITS_MASK;
    rawBandMasks[i] = antMaskRaw;
    bandCodeMasks[i] = antMask;
    if (isCartel5gAntenna(ant, antMaskRaw)) {
      cartel5gMask[i] = 1;
    }
    if ((antMaskRaw & BIT_HAS_ANY_UNKNOWN_BAND) === 0) {
      bandCodeMasksById.set(ant.id, antMask);
    } else {
      bandCodeMasksById.delete(ant.id);
    }
    if (antMask !== 0) {
      anyBandMaskNonZero = true;
      if ((antMask & (BIT_N28 | BIT_N28_PLUS)) !== 0) {
        n28FilterCount += 1;
      }
      let bits = antMask;
      while (bits !== 0) {
        const bitIndex = 31 - Math.clz32(bits & -bits);
        bandBitCounts[bitIndex] += 1;
        bits &= bits - 1;
      }
    }

    if (ant.prov) {
      let provEntry = provAccum.get(ant.prov);
      if (!provEntry) {
        provEntry = { sumLat: 0, sumLon: 0, count: 0, byOp: {} };
        provAccum.set(ant.prov, provEntry);
      }
      provEntry.sumLat += ant.lat;
      provEntry.sumLon += ant.lon;
      provEntry.count += 1;
      provEntry.byOp[ant.op] = (provEntry.byOp[ant.op] ?? 0) + 1;

      if (ant.mun) {
        uniqueMunSet.add(`${ant.prov}::${ant.mun}`);
        let munsInProv = munMapByProv.get(ant.prov);
        if (!munsInProv) {
          munsInProv = new Map<string, number>();
          munMapByProv.set(ant.prov, munsInProv);
        }
        munsInProv.set(ant.mun, (munsInProv.get(ant.mun) ?? 0) + 1);
      }
    }
  }

  const microMask = computeMicroMaskForAntenas(
    antenas,
    MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
    rawBandMasks,
  );
  const microIds = new Set<string>();
  for (let i = 0; i < antenas.length; i++) {
    if (microMask[i] === 1) {
      microIds.add(antenas[i].id);
    }
  }

  for (let i = 0; i < antenas.length; i++) {
    const ant = antenas[i];
    if (!ant.mergedGids) continue;
    for (let g = 0; g < ant.mergedGids.length; g++) {
      const mgid = ant.mergedGids[g];
      if (!mgid) continue;
      if (!byGid.has(mgid)) {
        byGid.set(mgid, ant);
      }
      const normMgid = mgid.trim().toUpperCase();
      if (normMgid) {
        const existing = byNormalizedGid.get(normMgid);
        if (existing === undefined) {
          byNormalizedGid.set(normMgid, ant);
        } else if (Array.isArray(existing)) {
          if (!existing.includes(ant)) {
            existing.push(ant);
          }
        } else if (existing !== ant) {
          byNormalizedGid.set(normMgid, [existing, ant]);
        }
      }
    }
  }

  const availableBands: BandOption[] =
    bandsPopulatedCount > 0 || anyBandMaskNonZero
      ? ALL_RF_BAND_CODES.map((code, idx) => ({
          band: code,
          count: code === 'N28' ? n28FilterCount : bandBitCounts[idx],
        }))
      : [];

  // Usar dataset.provinces si viene poblado, o construir desde provAccum como respaldo
  const rawProvinces: ProvinceSummary[] =
    dataset.provinces && dataset.provinces.length > 0
      ? dataset.provinces
      : Array.from(provAccum.entries()).map(([provincia, stats]) => ({
          provincia,
          count: stats.count,
          byOperator: stats.byOp,
        }));

  const provincesByCount = [...rawProvinces].sort((a, b) => b.count - a.count);
  const provincesByAlpha = [...rawProvinces].sort((a, b) =>
    a.provincia.localeCompare(b.provincia, 'es'),
  );

  const provincesByComunidad = new Map<string, ProvinceSummary[]>();
  for (let i = 0; i < provincesByAlpha.length; i++) {
    const provSummary = provincesByAlpha[i];
    const ccaa = getComunidadAutonomaByProvince(provSummary.provincia);
    if (!ccaa) continue;
    let group = provincesByComunidad.get(ccaa);
    if (!group) {
      group = [];
      provincesByComunidad.set(ccaa, group);
    }
    group.push(provSummary);
  }

  const comunidadesByAlpha: ComunidadSummary[] = Array.from(
    provincesByComunidad.entries(),
  )
    .map(([comunidad, provinces]) => ({
      comunidad,
      count: provinces.reduce((sum, p) => sum + p.count, 0),
      provinces,
    }))
    .sort((a, b) => a.comunidad.localeCompare(b.comunidad, 'es'));

  const municipalitiesByProvince = new Map<string, MunicipalityOption[]>();
  for (const [prov, muns] of munMapByProv.entries()) {
    const sortedMuns: MunicipalityOption[] = Array.from(muns.entries())
      .map(([mun, count]) => ({ mun, count }))
      .sort((a, b) => a.mun.localeCompare(b.mun, 'es'));
    municipalitiesByProvince.set(prov, sortedMuns);
  }

  const provinceCentroids = new Map<string, { lat: number; lon: number }>();
  const comunidadAccum = new Map<
    string,
    { sumLat: number; sumLon: number; count: number }
  >();
  for (const [prov, acc] of provAccum.entries()) {
    if (acc.count > 0) {
      provinceCentroids.set(prov, {
        lat: acc.sumLat / acc.count,
        lon: acc.sumLon / acc.count,
      });
      const ccaa = getComunidadAutonomaByProvince(prov);
      if (ccaa) {
        let ccaaAcc = comunidadAccum.get(ccaa);
        if (!ccaaAcc) {
          ccaaAcc = { sumLat: 0, sumLon: 0, count: 0 };
          comunidadAccum.set(ccaa, ccaaAcc);
        }
        ccaaAcc.sumLat += acc.sumLat;
        ccaaAcc.sumLon += acc.sumLon;
        ccaaAcc.count += acc.count;
      }
    }
  }

  const comunidadCentroids = new Map<string, { lat: number; lon: number }>();
  for (const [ccaa, acc] of comunidadAccum.entries()) {
    if (acc.count > 0) {
      comunidadCentroids.set(ccaa, {
        lat: acc.sumLat / acc.count,
        lon: acc.sumLon / acc.count,
      });
    }
  }

  // Respetar conteos del resumen si están presentes
  for (const opKey of OPERATOR_ORDER) {
    if (dataset.operators?.[opKey]?.count !== undefined && operatorCounts[opKey] === 0) {
      operatorCounts[opKey] = dataset.operators[opKey].count;
    }
  }

  let cachedColocatedSiteIndex: ColocatedSiteIndex | null = null;
  let cachedSearchIndex: string[] | null = null;

  return {
    dataset,
    comunidadesByAlpha,
    provincesByComunidad,
    comunidadCentroids,
    provincesByAlpha,
    provincesByCount,
    municipalitiesByProvince,
    totalUniqueMunicipalities: uniqueMunSet.size,
    operatorCounts,
    availableBands,
    bandsPopulatedCount,
    bandCodeMasks,
    cartel5gMask,
    microMask,
    microIds,
    bandCodeMasksById,
    get colocatedSiteIndex(): ColocatedSiteIndex {
      if (cachedColocatedSiteIndex === null) {
        cachedColocatedSiteIndex = getOrBuildColocatedSiteIndex(
          antenas,
          assumeSubsetDefensiveFusionFree,
          microMask,
        );
      }
      return cachedColocatedSiteIndex;
    },
    provinceCentroids,
    byId,
    byGid,
    byNormalizedGid,
    get searchIndex(): string[] {
      if (cachedSearchIndex === null) {
        cachedSearchIndex = buildAntenasSearchIndex(antenas, bandCodeMasks);
      }
      return cachedSearchIndex;
    },
  };
}

function isPatchNewerOrEqual(
  patchScannedAt: string | undefined,
  existingScannedAt: string | undefined,
): boolean {
  if (!existingScannedAt || !patchScannedAt) {
    return true;
  }
  const patchMs = Date.parse(patchScannedAt);
  const existingMs = Date.parse(existingScannedAt);
  if (Number.isFinite(patchMs) && Number.isFinite(existingMs)) {
    return patchMs >= existingMs;
  }
  return patchScannedAt >= existingScannedAt;
}

function pickLatestDatasetIso(baseIso: string, deltaIso: string): string {
  if (!deltaIso) return baseIso;
  if (!baseIso) return deltaIso;
  const baseMs = Date.parse(baseIso);
  const deltaMs = Date.parse(deltaIso);
  if (Number.isFinite(baseMs) && Number.isFinite(deltaMs)) {
    return deltaMs >= baseMs ? deltaIso : baseIso;
  }
  return deltaIso >= baseIso ? deltaIso : baseIso;
}

function rebuildDatasetSummariesWithAntenas(
  baseDataset: AntenasDataset,
  antenas: AntennaRecord[],
  updatedAt: string,
): AntenasDataset {
  const opCounts: Record<OperatorKey, number> = {
    movistar: 0,
    orange: 0,
    vodafone: 0,
    digi: 0,
    otros: 0,
  };
  const opEntities: Record<OperatorKey, Set<string>> = {
    movistar: new Set<string>(),
    orange: new Set<string>(),
    vodafone: new Set<string>(),
    digi: new Set<string>(),
    otros: new Set<string>(),
  };
  const provMap = new Map<
    string,
    { count: number; byOperator: Partial<Record<OperatorKey, number>> }
  >();
  let bandsPopulatedCount = 0;

  for (let i = 0; i < antenas.length; i++) {
    const ant = antenas[i];
    opCounts[ant.op] = (opCounts[ant.op] ?? 0) + 1;
    if (ant.opRaw) {
      opEntities[ant.op].add(ant.opRaw);
    }
    if (Array.isArray(ant.bandas) || Array.isArray(ant.concesiones)) {
      bandsPopulatedCount += 1;
    }
    if (ant.prov) {
      let provEntry = provMap.get(ant.prov);
      if (!provEntry) {
        provEntry = { count: 0, byOperator: {} };
        provMap.set(ant.prov, provEntry);
      }
      provEntry.count += 1;
      provEntry.byOperator[ant.op] = (provEntry.byOperator[ant.op] ?? 0) + 1;
    }
  }

  const updatedOperators = {} as Record<OperatorKey, OperatorSummary>;
  for (const opKey of OPERATOR_ORDER) {
    const prev = baseDataset.operators?.[opKey];
    const entities = Array.from(opEntities[opKey]).sort((a, b) =>
      a.localeCompare(b, 'es'),
    );
    updatedOperators[opKey] = {
      key: opKey,
      name: prev?.name ?? OPERATOR_META[opKey].name,
      count: opCounts[opKey],
      legalEntities:
        entities.length > 0
          ? entities
          : opCounts[opKey] > 0 && prev?.legalEntities
            ? prev.legalEntities
            : [],
    };
  }

  const updatedProvinces: ProvinceSummary[] = Array.from(provMap.entries())
    .map(([provincia, stats]) => {
      const orderedByOp: Partial<Record<OperatorKey, number>> = {};
      for (const opKey of OPERATOR_ORDER) {
        const count = stats.byOperator[opKey] ?? 0;
        if (count > 0) {
          orderedByOp[opKey] = count;
        }
      }
      return {
        provincia,
        count: stats.count,
        byOperator: orderedByOp,
      };
    })
    .sort(
      (a, b) =>
        b.count - a.count || a.provincia.localeCompare(b.provincia, 'es'),
    );

  return {
    ...baseDataset,
    updatedAt,
    total: antenas.length,
    crawlStats: {
      ...baseDataset.crawlStats,
      bandsPopulatedCount,
    },
    operators: updatedOperators,
    provinces: updatedProvinces,
    antenas,
  };
}

/**
 * Fusiona en tiempo real los deltas publicados durante un escaneo activo (`newAntennas` + `bandPatches`)
 * sobre el censo base sin duplicar estaciones existentes y manteniendo intacta la separación de operadores.
 */
export function mergeLiveDeltaIntoAntenasDataset(
  baseDataset: AntenasDataset,
  delta: LiveScanMergedDelta | null | undefined,
): AntenasDataset {
  if (!delta) {
    return baseDataset;
  }

  if (delta.completedDatasetUpdatedAt) {
    const baseMs = Date.parse(baseDataset.updatedAt);
    const doneMs = Date.parse(delta.completedDatasetUpdatedAt);
    if (Number.isFinite(baseMs) && Number.isFinite(doneMs) && baseMs >= doneMs) {
      return baseDataset;
    }
  }

  const removedIds = delta.removedAntennaIds;
  const hasRemovals = removedIds !== undefined && removedIds.size > 0;

  if (
    delta.newAntennas.length === 0 &&
    delta.bandPatchesById.size === 0 &&
    delta.bandPatchesByGid.size === 0 &&
    !hasRemovals
  ) {
    return baseDataset;
  }

  const baseBandsNormalized =
    BANDS_NORMALIZED_DATASETS.get(baseDataset) === baseDataset.antenas;
  const baseCanonicalMeta = getCanonicalFusionMeta(baseDataset);
  const baseAntenas = baseDataset.antenas;
  const mergedAntenas: AntennaRecord[] = [];
  const existingIndexById = new Map<string, number>();
  const existingIndexByOpGid = new Map<string, number>();
  let anyChanged = false;
  let normalizedBaseLegacyOp = false;
  let removedCount = 0;
  let orangeMergedGidsChanged = false;
  let movistarN78Changed = false;
  let movistarN78Removed = false;

  const trackPatchedFusionImpact = (
    prev: AntennaRecord,
    next: AntennaRecord,
  ): void => {
    if (!baseCanonicalMeta) return;
    if (prev.op === 'orange' && prev.mergedGids !== next.mergedGids) {
      orangeMergedGidsChanged = true;
    }
    if (prev.op === 'movistar') {
      const prevN78 = antennaHasN78Band(prev);
      const nextN78 = antennaHasN78Band(next);
      const prevCartel = isCartel5gAntenna(prev);
      const nextCartel = isCartel5gAntenna(next);
      if (prevN78 !== nextN78 || prevCartel !== nextCartel) {
        movistarN78Changed = true;
        if ((prevN78 && !nextN78) || (prevCartel && !nextCartel)) {
          movistarN78Removed = true;
        }
      }
    }
  };

  for (let i = 0; i < baseAntenas.length; i++) {
    const rawBaseAnt = baseAntenas[i];
    if (hasRemovals && removedIds.has(rawBaseAnt.id)) {
      removedCount += 1;
      anyChanged = true;
      continue;
    }
    const normBaseOp =
      normalizeOperatorKeyInput(rawBaseAnt.op, rawBaseAnt.opRaw) ??
      rawBaseAnt.op;
    const ant =
      normBaseOp !== rawBaseAnt.op
        ? { ...rawBaseAnt, op: normBaseOp }
        : rawBaseAnt;
    if (ant !== rawBaseAnt) {
      anyChanged = true;
      normalizedBaseLegacyOp = true;
    }

    const outIdx = mergedAntenas.length;
    existingIndexById.set(ant.id, outIdx);
    if (ant.gid) {
      existingIndexByOpGid.set(`${ant.op}::${ant.gid}`, outIdx);
    }
    if (ant.mergedGids) {
      for (let g = 0; g < ant.mergedGids.length; g++) {
        const mgid = ant.mergedGids[g];
        if (mgid) {
          existingIndexByOpGid.set(`${ant.op}::${mgid}`, outIdx);
        }
      }
    }

    let patch = delta.bandPatchesById.get(ant.id);
    if (!patch && ant.mergedGids) {
      for (let g = 0; g < ant.mergedGids.length; g++) {
        const candidatePatch = delta.bandPatchesByGid.get(ant.mergedGids[g]);
        if (candidatePatch) {
          const patchOp = inferOperatorKeyFromAntennaId(candidatePatch.id);
          if (!patchOp || patchOp === ant.op) {
            patch = candidatePatch;
            break;
          }
        }
      }
    }

    const existingScannedAt =
      ant.bandsScannedAt ??
      (ant.bandas !== undefined || ant.concesiones !== undefined
        ? baseDataset.updatedAt
        : undefined);
    if (patch && isPatchNewerOrEqual(patch.bandsScannedAt, existingScannedAt)) {
      const nextMergedGids =
        patch.mergedGids !== undefined ? patch.mergedGids : ant.mergedGids;
      const updatedRec: AntennaRecord = {
        ...ant,
        bandas: normalizeAntennaBandsList(patch.bandas),
        frecuencias: patch.frecuencias,
        concesiones: patch.concesiones,
        bandsScannedAt: patch.bandsScannedAt,
      };
      if (nextMergedGids !== undefined && nextMergedGids.length > 0) {
        updatedRec.mergedGids = nextMergedGids;
      } else {
        delete updatedRec.mergedGids;
      }
      trackPatchedFusionImpact(ant, updatedRec);
      mergedAntenas.push(updatedRec);
      anyChanged = true;
    } else {
      mergedAntenas.push(ant);
    }
  }

  let addedCount = 0;
  let addedOrange = false;
  let addedVodafone = false;

  for (let i = 0; i < delta.newAntennas.length; i++) {
    const rawNew = delta.newAntennas[i];
    const normalizedNewOp =
      normalizeOperatorKeyInput(rawNew.op, rawNew.opRaw) ?? rawNew.op;
    const newPatch = delta.bandPatchesById.get(rawNew.id);
    const nextNewMergedGids =
      newPatch?.mergedGids !== undefined
        ? newPatch.mergedGids
        : rawNew.mergedGids;
    let candidate: AntennaRecord;
    if (
      newPatch &&
      isPatchNewerOrEqual(newPatch.bandsScannedAt, rawNew.bandsScannedAt)
    ) {
      candidate = {
        ...rawNew,
        op: normalizedNewOp,
        ...(nextNewMergedGids !== undefined && nextNewMergedGids.length > 0
          ? { mergedGids: nextNewMergedGids }
          : {}),
        bandas: normalizeAntennaBandsList(newPatch.bandas),
        frecuencias: newPatch.frecuencias,
        concesiones: newPatch.concesiones,
        bandsScannedAt: newPatch.bandsScannedAt,
      };
    } else {
      const hydratedRawNew = hydrateAntennaRecordBands(rawNew);
      candidate =
        hydratedRawNew.bandas !== undefined
          ? {
              ...hydratedRawNew,
              op: normalizedNewOp,
              bandas: normalizeAntennaBandsList(hydratedRawNew.bandas),
            }
          : { ...hydratedRawNew, op: normalizedNewOp };
    }
    if (
      newPatch?.mergedGids !== undefined &&
      newPatch.mergedGids.length === 0
    ) {
      delete candidate.mergedGids;
    }

    let existingIdx = existingIndexById.get(candidate.id);
    const canReuseOpGidIndex = (idx: number | undefined): boolean => {
      if (idx === undefined) return false;
      const existing = mergedAntenas[idx];
      if (
        candidate.op === 'movistar' &&
        existing.op === 'movistar' &&
        candidate.gid &&
        existing.gid !== candidate.gid &&
        (!existing.mergedGids || !existing.mergedGids.includes(candidate.gid))
      ) {
        return false;
      }
      if (candidate.op !== 'orange') return true;
      return (
        isXferaLegalEntity(existing.opRaw) ===
        isXferaLegalEntity(candidate.opRaw)
      );
    };

    if (existingIdx === undefined && candidate.gid) {
      const foundByGid = existingIndexByOpGid.get(
        `${candidate.op}::${candidate.gid}`,
      );
      if (canReuseOpGidIndex(foundByGid)) {
        existingIdx = foundByGid;
      }
    }
    if (existingIdx === undefined && candidate.mergedGids) {
      for (let g = 0; g < candidate.mergedGids.length; g++) {
        const mgid = candidate.mergedGids[g];
        if (mgid) {
          const foundIdx = existingIndexByOpGid.get(
            `${candidate.op}::${mgid}`,
          );
          if (canReuseOpGidIndex(foundIdx)) {
            existingIdx = foundIdx;
            break;
          }
        }
      }
    }

    if (existingIdx !== undefined) {
      const current = mergedAntenas[existingIdx];
      const currentScannedAt =
        current.bandsScannedAt ??
        (current.bandas !== undefined || current.concesiones !== undefined
          ? baseDataset.updatedAt
          : undefined);
      if (
        candidate.bandas !== undefined &&
        isPatchNewerOrEqual(
          candidate.bandsScannedAt ?? delta.updatedAt,
          currentScannedAt,
        )
      ) {
        const mergedGids = candidate.mergedGids ?? current.mergedGids;
        const updatedExisting: AntennaRecord = {
          ...current,
          ...(mergedGids !== undefined ? { mergedGids } : {}),
          bandas: candidate.bandas,
          ...(candidate.frecuencias !== undefined
            ? { frecuencias: candidate.frecuencias }
            : {}),
          ...(candidate.concesiones !== undefined
            ? { concesiones: candidate.concesiones }
            : {}),
          ...(candidate.bandsScannedAt !== undefined
            ? { bandsScannedAt: candidate.bandsScannedAt }
            : {}),
        };
        trackPatchedFusionImpact(current, updatedExisting);
        mergedAntenas[existingIdx] = updatedExisting;
        anyChanged = true;
      }
      continue;
    }

    const insertedIdx = mergedAntenas.length;
    mergedAntenas.push(candidate);
    existingIndexById.set(candidate.id, insertedIdx);
    if (candidate.gid) {
      existingIndexByOpGid.set(
        `${candidate.op}::${candidate.gid}`,
        insertedIdx,
      );
    }
    if (candidate.mergedGids) {
      for (let g = 0; g < candidate.mergedGids.length; g++) {
        const mgid = candidate.mergedGids[g];
        if (mgid) {
          existingIndexByOpGid.set(`${candidate.op}::${mgid}`, insertedIdx);
        }
      }
    }
    addedCount += 1;
    if (candidate.op === 'orange') {
      addedOrange = true;
    } else if (candidate.op === 'vodafone') {
      addedVodafone = true;
    }
    anyChanged = true;
  }

  if (!anyChanged) {
    return baseDataset;
  }

  const nextUpdatedAt = pickLatestDatasetIso(
    baseDataset.updatedAt,
    delta.updatedAt,
  );

  if (addedCount === 0 && removedCount === 0 && !normalizedBaseLegacyOp) {
    let bandsPopulatedCount = 0;
    for (let i = 0; i < mergedAntenas.length; i++) {
      if (
        Array.isArray(mergedAntenas[i].bandas) ||
        Array.isArray(mergedAntenas[i].concesiones)
      ) {
        bandsPopulatedCount += 1;
      }
    }
    const patchedDataset: AntenasDataset = {
      ...baseDataset,
      updatedAt: nextUpdatedAt,
      total: mergedAntenas.length,
      crawlStats: {
        ...baseDataset.crawlStats,
        bandsPopulatedCount,
      },
      antenas: mergedAntenas,
    };
    if (baseBandsNormalized) {
      BANDS_NORMALIZED_DATASETS.set(patchedDataset, patchedDataset.antenas);
    }
    if (baseCanonicalMeta && !orangeMergedGidsChanged && !movistarN78Removed) {
      CANONICALLY_FUSED_DATASETS.set(patchedDataset, {
        ...baseCanonicalMeta,
        antenas: patchedDataset.antenas,
        subsetDefensiveFusionFree:
          baseCanonicalMeta.subsetDefensiveFusionFree && !movistarN78Changed,
      });
    }
    return patchedDataset;
  }

  let result = rebuildDatasetSummariesWithAntenas(
    baseDataset,
    mergedAntenas,
    nextUpdatedAt,
  );
  if (addedOrange || normalizedBaseLegacyOp) {
    result = fuseXferaIntoOrangeInDataset(result, 30);
  }
  if (addedVodafone) {
    result = fuseVodafoneAntennasInDataset(result, 35);
  }
  if (addedCount > 0 || normalizedBaseLegacyOp) {
    result = fuseSameOperatorExactCoordsInDataset(result);
    result = fuseSameOperatorNearbyInDataset(result);
  }
  if (baseBandsNormalized) {
    BANDS_NORMALIZED_DATASETS.set(result, result.antenas);
  }
  if (baseCanonicalMeta) {
    if (addedCount === 0 && removedCount > 0 && !normalizedBaseLegacyOp) {
      if (
        baseCanonicalMeta.subsetDefensiveFusionFree &&
        !orangeMergedGidsChanged &&
        !movistarN78Removed
      ) {
        CANONICALLY_FUSED_DATASETS.set(result, {
          ...baseCanonicalMeta,
          antenas: result.antenas,
          subsetDefensiveFusionFree: !movistarN78Changed,
        });
      }
    } else if (
      (addedCount > 0 || normalizedBaseLegacyOp) &&
      (!orangeMergedGidsChanged || addedOrange || normalizedBaseLegacyOp)
    ) {
      CANONICALLY_FUSED_DATASETS.set(result, {
        antenas: result.antenas,
        xferaClean: false,
        vodafoneClean: baseCanonicalMeta.vodafoneClean,
        exactCoordClean: true,
        nearbyClean: false,
        subsetDefensiveFusionFree: false,
      });
    }
  }
  return result;
}

export interface UseAntenasDataOptions {
  enabled?: boolean;
  enableLiveScanPolling?: boolean;
}

export interface SharedAntenasDerivedEntry {
  baseAntenasRef: readonly AntennaRecord[];
  mergedData: AntenasDataset;
  derived: DerivedAntenasStructures;
}

const DERIVED_NO_DELTA_CACHE = new WeakMap<
  AntenasDataset,
  SharedAntenasDerivedEntry
>();

const DERIVED_WITH_DELTA_CACHE = new WeakMap<
  AntenasDataset,
  WeakMap<LiveScanMergedDelta, SharedAntenasDerivedEntry>
>();

function getOrBuildNoDeltaEntry(
  baseData: AntenasDataset,
  precomputedFusedBase?: AntenasDataset,
): SharedAntenasDerivedEntry {
  const cached = DERIVED_NO_DELTA_CACHE.get(baseData);
  if (cached && cached.baseAntenasRef === baseData.antenas) {
    return cached;
  }
  const hydratedBase =
    precomputedFusedBase ?? ensureDatasetBandsHydratedAndNormalized(baseData);
  const fusedBase =
    precomputedFusedBase ?? fuseAllSameOperatorInDataset(hydratedBase);
  const derived = buildDerivedAntenasStructures(fusedBase);
  const entry: SharedAntenasDerivedEntry = {
    baseAntenasRef: baseData.antenas,
    mergedData: derived.dataset,
    derived,
  };
  DERIVED_NO_DELTA_CACHE.set(baseData, entry);
  return entry;
}

export function getSharedMergedAndDerivedForBaseAndDelta(
  baseData: AntenasDataset,
  liveDelta: LiveScanMergedDelta | null | undefined,
): SharedAntenasDerivedEntry {
  if (!liveDelta) {
    return getOrBuildNoDeltaEntry(baseData);
  }

  let byDelta = DERIVED_WITH_DELTA_CACHE.get(baseData);
  if (byDelta) {
    const cached = byDelta.get(liveDelta);
    if (cached && cached.baseAntenasRef === baseData.antenas) {
      return cached;
    }
  }

  const hydratedBase = ensureDatasetBandsHydratedAndNormalized(baseData);
  const fusedBase = fuseAllSameOperatorInDataset(hydratedBase);
  const merged = mergeLiveDeltaIntoAntenasDataset(fusedBase, liveDelta);
  let entry: SharedAntenasDerivedEntry;
  if (merged === fusedBase) {
    entry = getOrBuildNoDeltaEntry(baseData, fusedBase);
  } else {
    const derived = buildDerivedAntenasStructures(merged);
    entry = {
      baseAntenasRef: baseData.antenas,
      mergedData: derived.dataset,
      derived,
    };
  }

  if (!byDelta) {
    byDelta = new WeakMap<LiveScanMergedDelta, SharedAntenasDerivedEntry>();
    DERIVED_WITH_DELTA_CACHE.set(baseData, byDelta);
  }
  byDelta.set(liveDelta, entry);
  return entry;
}

export function useAntenasData(options?: UseAntenasDataOptions) {
  const enabled = options?.enabled ?? true;
  const enableLiveScanPolling = options?.enableLiveScanPolling ?? false;
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['antenas-dataset'],
    queryFn: async ({ signal }) => {
      if (signal?.aborted) {
        throw createDatasetAbortError();
      }
      if (!isDatasetCacheAvailable()) {
        return importAntenasJsonDataset({ signal });
      }
      const meta = await resolveDatasetMetaFromQueryClient(
        queryClient,
        'antenas',
      );
      if (signal?.aborted) {
        throw createDatasetAbortError();
      }
      const expectedVersion = meta
        ? resolveDatasetVersionFromMeta(meta, 'antenas')
        : null;
      return importAntenasJsonDataset({
        expectedVersion,
        allowOfflineStale: meta === null,
        useBrowserCache: true,
        signal,
      });
    },
    enabled,
    networkMode: 'always',
    staleTime: Infinity,
    gcTime: Infinity,
    retry: (failureCount) => !isBrowserOffline() && failureCount < 2,
  });

  const activeBaseData = enabled ? query.data : undefined;
  const liveDelta = useLiveScanDelta({
    enabled: enableLiveScanPolling,
    referenceUpdatedAt: activeBaseData?.updatedAt ?? null,
  });

  const shared = useMemo(
    () =>
      activeBaseData
        ? getSharedMergedAndDerivedForBaseAndDelta(activeBaseData, liveDelta)
        : null,
    [activeBaseData, liveDelta],
  );

  return {
    ...query,
    data: shared?.mergedData,
    derived: shared?.derived ?? null,
  };
}

/**
 * Resuelve una estación seleccionada frente al censo activo (incluyendo deltas en vivo).
 * Si la antena fue retirada del censo (baja real verificada), devuelve `null` en lugar de
 * mantener una ficha obsoleta o resolver por GID hacia una estación de otra operadora.
 */
export function resolveLiveSelectedAntenna(
  selectedAntenna: AntennaRecord | null,
  derived: DerivedAntenasStructures | null,
): AntennaRecord | null {
  if (!selectedAntenna) return null;
  if (!derived) return selectedAntenna;

  const exactById = derived.byId.get(selectedAntenna.id);
  if (exactById) {
    return exactById;
  }

  const sameOp =
    normalizeOperatorKeyInput(selectedAntenna.op, selectedAntenna.opRaw) ??
    selectedAntenna.op;

  if (selectedAntenna.gid) {
    const byGidMatch = derived.byGid.get(selectedAntenna.gid);
    if (byGidMatch && byGidMatch.op === sameOp) {
      return byGidMatch;
    }
  }

  const candidateGids = new Set<string>();
  if (selectedAntenna.gid) {
    candidateGids.add(selectedAntenna.gid);
  }
  if (selectedAntenna.mergedGids) {
    for (let i = 0; i < selectedAntenna.mergedGids.length; i++) {
      const mgid = selectedAntenna.mergedGids[i];
      if (mgid) candidateGids.add(mgid);
    }
  }

  if (candidateGids.size > 0) {
    const antenas = derived.dataset.antenas;
    for (let i = 0; i < antenas.length; i++) {
      const ant = antenas[i];
      if (ant.op !== sameOp) continue;
      if (ant.gid && candidateGids.has(ant.gid)) return ant;
      if (ant.mergedGids) {
        for (let g = 0; g < ant.mergedGids.length; g++) {
          if (candidateGids.has(ant.mergedGids[g])) return ant;
        }
      }
    }
  }

  return null;
}

export interface AntenasFilterInput {
  derived: DerivedAntenasStructures | null;
  searchQuery: string;
  selectedComunidad?: string;
  selectedComunidades?: readonly string[];
  selectedProvince?: string;
  selectedProvinces?: readonly string[];
  selectedMunicipality?: string;
  activeOperators: OperatorKey[];
  selectedBand?: string;
  selectedBands?: string[];
  exclusiveBands?: boolean;
  matchAllBands?: boolean;
  excludeBands?: boolean;
  /** Si es `true` junto con `novedadesMatchedIds`, filtra únicamente antenas con novedades en el rango de fechas */
  onlyNovedades?: boolean;
  /** Conjunto O(1) de IDs canónicos de antenas con novedades en el rango de fechas activo */
  novedadesMatchedIds?: ReadonlySet<string> | null;
  /**
   * Máscara RF de 11 bits por ID de antena correspondiente únicamente a las bandas nuevas
   * en el rango de fechas activo (para evaluar los filtros de bandas a nivel de novedad).
   */
  novedadBandMaskById?: ReadonlyMap<string, number> | null;
  /**
   * Conjunto O(1) de IDs canónicos de antenas con al menos una concesión declarada en el
   * rango de años activo. En modo `TODAS` se omite (`undefined`) para mostrar todas las
   * antenas de la red mientras `yearBandMaskById` acota filtros y contadores de banda.
   */
  yearMatchedIds?: ReadonlySet<string> | null;
  /**
   * Máscara RF de 11 bits por ID de antena correspondiente únicamente a las bandas con
   * concesión declarada en el rango de años activo (para evaluar los filtros y contadores
   * de bandas a nivel de año, incluido el modo `TODAS` cuando `yearMatchedIds` es `undefined`).
   */
  yearBandMaskById?: ReadonlyMap<string, number> | null;
  /** Modo de filtrado de "Carteles 5G" de Telefónica ('hide' | 'show' | 'exclusive'). Por defecto `'show'`. */
  carteles5gMode?: Carteles5gMode;
  /** Compatibilidad heredada: si es `false` equivale a `carteles5gMode: 'hide'`. */
  showCarteles5g?: boolean;
  /** Modo de filtrado de antenas "Micro" ('hide' | 'show' | 'exclusive'). Por defecto `'show'`. */
  microsMode?: MicrosMode;
}

function resolveScopedBandMask(
  antennaId: string,
  rawFullMask: number,
  applyNovedadesFilter: boolean,
  novedadBandMaskById: ReadonlyMap<string, number> | null | undefined,
  applyYearMask: boolean,
  yearBandMaskById: ReadonlyMap<string, number> | null | undefined,
): number {
  if (applyNovedadesFilter && applyYearMask) {
    const novMask = novedadBandMaskById
      ? (novedadBandMaskById.get(antennaId) ?? 0)
      : rawFullMask;
    const yrMask = yearBandMaskById
      ? (yearBandMaskById.get(antennaId) ?? 0)
      : rawFullMask;
    return novMask & yrMask;
  }
  if (applyNovedadesFilter) {
    return novedadBandMaskById
      ? (novedadBandMaskById.get(antennaId) ?? 0)
      : rawFullMask;
  }
  if (applyYearMask) {
    return yearBandMaskById
      ? (yearBandMaskById.get(antennaId) ?? 0)
      : rawFullMask;
  }
  return rawFullMask;
}

function resolveTerritorialSelectionSet(
  multi: readonly string[] | undefined,
  single: string | undefined,
): Set<string> | null {
  if (multi && multi.length > 0) {
    const set = new Set<string>();
    for (let i = 0; i < multi.length; i++) {
      const value = multi[i]?.trim();
      if (value) {
        set.add(value);
      }
    }
    if (set.size > 0) {
      return set;
    }
  }
  const singleTrimmed = single?.trim();
  return singleTrimmed ? new Set<string>([singleTrimmed]) : null;
}

function resolveCarteles5gFilterMode(
  carteles5gMode: Carteles5gMode | undefined,
  showCarteles5g: boolean | undefined,
): Carteles5gMode {
  if (
    carteles5gMode === 'hide' ||
    carteles5gMode === 'show' ||
    carteles5gMode === 'exclusive'
  ) {
    return carteles5gMode;
  }
  return showCarteles5g === false ? 'hide' : 'show';
}

function resolveMicrosFilterMode(
  microsMode: MicrosMode | undefined,
): MicrosMode {
  if (
    microsMode === 'hide' ||
    microsMode === 'show' ||
    microsMode === 'exclusive'
  ) {
    return microsMode;
  }
  return 'show';
}

interface SearchMatcher {
  token: string;
  exactWord: boolean;
}

const RF_BAND_CODE_TOKEN_RE =
  /^(n258|n78|b7\+|b7|b38|b1|b3|g9|b20|n28\+|n28)$/;

function buildSearchMatchers(normalizedQuery: string): SearchMatcher[] {
  if (!normalizedQuery) return [];
  const matchers: SearchMatcher[] = [];
  const bandRegex = /\b(\d+(?:[.,]\d+)?)\s*(mhz|ghz)\b/g;
  const remainder = normalizedQuery.replace(
    bandRegex,
    (_full, num: string, unit: string) => {
      const parsedNum = Number(num.replace(',', '.'));
      if (
        (num === '26' || num === '27') &&
        (unit === 'mhz' || unit === 'ghz')
      ) {
        matchers.push({ token: '26 ghz', exactWord: true });
      } else if (
        Number.isFinite(parsedNum) &&
        parsedNum >= 24 &&
        parsedNum <= 29.5
      ) {
        matchers.push({ token: '26 ghz', exactWord: true });
      } else {
        matchers.push({ token: `${num} ${unit}`, exactWord: true });
      }
      return ' ';
    },
  );
  const plainTokens = remainder.split(/\s+/).filter(Boolean);
  for (let i = 0; i < plainTokens.length; i++) {
    const rawTok = plainTokens[i];
    const strippedTok = rawTok.replace(/^[,;]+|[,;]+$/g, '');
    if (RF_BAND_CODE_TOKEN_RE.test(strippedTok)) {
      matchers.push({ token: strippedTok, exactWord: true });
    } else {
      matchers.push({ token: rawTok, exactWord: false });
    }
  }
  return matchers;
}

export function filterAntenas({
  derived,
  searchQuery,
  selectedComunidad = '',
  selectedComunidades,
  selectedProvince = '',
  selectedProvinces,
  selectedMunicipality = '',
  activeOperators,
  selectedBand = '',
  selectedBands,
  exclusiveBands = false,
  matchAllBands = false,
  excludeBands = false,
  onlyNovedades = false,
  novedadesMatchedIds,
  novedadBandMaskById,
  yearMatchedIds,
  yearBandMaskById,
  carteles5gMode,
  showCarteles5g = true,
  microsMode,
}: AntenasFilterInput): AntennaRecord[] {
  if (!derived) return [];
  const { antenas } = derived.dataset;

  if (activeOperators.length === 0) return [];

  const allOpsSelected = activeOperators.length === OPERATOR_ORDER.length;
  const opSet = allOpsSelected ? null : new Set<OperatorKey>(activeOperators);
  const targetComunidades = resolveTerritorialSelectionSet(
    selectedComunidades,
    selectedComunidad,
  );
  const targetProvinces = resolveTerritorialSelectionSet(
    selectedProvinces,
    selectedProvince,
  );

  const rawBands =
    selectedBands !== undefined
      ? selectedBands
      : selectedBand && selectedBand.trim()
        ? [selectedBand.trim()]
        : [];
  const selectedBandsMask = buildSelectedRfBandsMask(rawBands);

  const applyNovedadesFilter =
    onlyNovedades &&
    novedadesMatchedIds !== undefined &&
    novedadesMatchedIds !== null;
  const applyYearFilter =
    yearMatchedIds !== undefined && yearMatchedIds !== null;
  const applyYearBandScope =
    yearBandMaskById !== undefined && yearBandMaskById !== null;
  const applyYearMask = applyYearFilter || applyYearBandScope;
  const hasScopedBandFilter = applyNovedadesFilter || applyYearMask;
  const effectiveCarteles5gMode = resolveCarteles5gFilterMode(
    carteles5gMode,
    showCarteles5g,
  );
  const effectiveMicrosMode = resolveMicrosFilterMode(microsMode);
  const applySmallCellFilter =
    effectiveCarteles5gMode !== 'show' || effectiveMicrosMode !== 'show';

  // Si el usuario escribe coordenadas válidas ("40.4168, -3.7038"), no filtramos el texto literal
  // para que pueda ver las antenas alrededor de ese punto en el mapa.
  const isCoordQuery = parseCoordinateInput(searchQuery) !== null;
  const normalizedQuery = isCoordQuery ? '' : normalizeSearchText(searchQuery);
  const matchers = buildSearchMatchers(normalizedQuery);

  if (
    allOpsSelected &&
    targetComunidades === null &&
    targetProvinces === null &&
    !selectedMunicipality &&
    selectedBandsMask === 0 &&
    matchers.length === 0 &&
    !applyNovedadesFilter &&
    !applyYearFilter &&
    !applySmallCellFilter
  ) {
    return antenas;
  }

  if (applyNovedadesFilter && novedadesMatchedIds.size === 0) {
    return [];
  }
  if (applyYearFilter && yearMatchedIds.size === 0) {
    return [];
  }

  const bandCodeMasks =
    derived.bandCodeMasks && derived.bandCodeMasks.length === antenas.length
      ? derived.bandCodeMasks
      : null;
  const cartel5gMask =
    derived.cartel5gMask && derived.cartel5gMask.length === antenas.length
      ? derived.cartel5gMask
      : null;
  const microMask =
    derived.microMask && derived.microMask.length === antenas.length
      ? derived.microMask
      : applySmallCellFilter
        ? computeMicroMaskForAntenas(antenas)
        : null;
  const searchIndex = matchers.length > 0 ? derived.searchIndex : null;
  const n78PlusIds =
    selectedBandsMask !== 0 ? getN78PlusAntennaIds(derived) : null;

  const result: AntennaRecord[] = [];
  for (let i = 0; i < antenas.length; i++) {
    const ant = antenas[i];
    if (applySmallCellFilter) {
      const isCartel =
        cartel5gMask !== null ? cartel5gMask[i] === 1 : isCartel5gAntenna(ant);
      const isMicro =
        microMask !== null ? microMask[i] === 1 : isMicroAntenna(ant);
      if (
        !matchesSmallCellModes(
          isCartel,
          isMicro,
          effectiveCarteles5gMode,
          effectiveMicrosMode,
        )
      ) {
        continue;
      }
    }
    if (applyNovedadesFilter && !novedadesMatchedIds.has(ant.id)) continue;
    if (applyYearFilter && !yearMatchedIds.has(ant.id)) continue;
    if (opSet && !opSet.has(ant.op)) continue;
    if (targetProvinces !== null && !targetProvinces.has(ant.prov)) continue;
    if (
      targetComunidades !== null &&
      !targetComunidades.has(getComunidadAutonomaByProvince(ant.prov))
    ) {
      continue;
    }
    if (selectedMunicipality && ant.mun !== selectedMunicipality) continue;
    if (selectedBandsMask !== 0) {
      const rawFullMask =
        bandCodeMasks !== null
          ? bandCodeMasks[i]
          : computeAntennaRfBandMask(ant);
      const rawScopedMask = hasScopedBandFilter
        ? resolveScopedBandMask(
            ant.id,
            rawFullMask,
            applyNovedadesFilter,
            novedadBandMaskById,
            applyYearMask,
            yearBandMaskById,
          )
        : rawFullMask;
      let fullAntMask = rawFullMask;
      let scopedAntMask = rawScopedMask;
      if (n78PlusIds !== null && n78PlusIds.size > 0) {
        const isN78Plus = n78PlusIds.has(ant.id);
        const isDigiVirtualN78 = isN78Plus && ant.op === 'digi';
        fullAntMask = applyN78PlusFilterBit(
          rawFullMask,
          isN78Plus,
          isDigiVirtualN78,
        );
        scopedAntMask = hasScopedBandFilter
          ? applyN78PlusFilterBit(rawScopedMask, isN78Plus, false)
          : fullAntMask;
      }
      const matchesBands = hasScopedBandFilter
        ? matchesScopedAntennaBandsFilter(
            fullAntMask,
            scopedAntMask,
            selectedBandsMask,
            exclusiveBands,
            excludeBands,
            matchAllBands,
          )
        : matchesRfBandMask(
            fullAntMask,
            selectedBandsMask,
            exclusiveBands,
            excludeBands,
            matchAllBands,
          );
      if (!matchesBands) {
        continue;
      }
    }

    if (searchIndex !== null) {
      const hay = searchIndex[i];
      let paddedHay: string | null = null;
      let matchesAll = true;
      for (let t = 0; t < matchers.length; t++) {
        const m = matchers[t];
        if (m.exactWord) {
          if (paddedHay === null) paddedHay = ` ${hay} `;
          if (!paddedHay.includes(` ${m.token} `)) {
            matchesAll = false;
            break;
          }
        } else if (!hay.includes(m.token)) {
          matchesAll = false;
          break;
        }
      }
      if (!matchesAll) continue;
    }

    result.push(ant);
  }

  return result;
}

export function useFilteredAntenas({
  derived,
  searchQuery,
  selectedComunidad = '',
  selectedComunidades,
  selectedProvince = '',
  selectedProvinces,
  selectedMunicipality = '',
  activeOperators,
  selectedBand = '',
  selectedBands,
  exclusiveBands = false,
  matchAllBands = false,
  excludeBands = false,
  onlyNovedades = false,
  novedadesMatchedIds,
  novedadBandMaskById,
  yearMatchedIds,
  yearBandMaskById,
  carteles5gMode,
  showCarteles5g = true,
  microsMode,
}: AntenasFilterInput): AntennaRecord[] {
  return useMemo(
    () =>
      filterAntenas({
        derived,
        searchQuery,
        selectedComunidad,
        selectedComunidades,
        selectedProvince,
        selectedProvinces,
        selectedMunicipality,
        activeOperators,
        selectedBand,
        selectedBands,
        exclusiveBands,
        matchAllBands,
        excludeBands,
        onlyNovedades,
        novedadesMatchedIds,
        novedadBandMaskById,
        yearMatchedIds,
        yearBandMaskById,
        carteles5gMode,
        showCarteles5g,
        microsMode,
      }),
    [
      derived,
      searchQuery,
      selectedComunidad,
      selectedComunidades,
      selectedProvince,
      selectedProvinces,
      selectedMunicipality,
      activeOperators,
      selectedBand,
      selectedBands,
      exclusiveBands,
      matchAllBands,
      excludeBands,
      onlyNovedades,
      novedadesMatchedIds,
      novedadBandMaskById,
      yearMatchedIds,
      yearBandMaskById,
      carteles5gMode,
      showCarteles5g,
      microsMode,
    ],
  );
}

export interface SubsidyProgramFilterInput {
  antenas: readonly AntennaRecord[];
  applyUnicoFilter: boolean;
  checkUnico: boolean;
  unicoDeclaredIds?: ReadonlySet<string> | ReadonlyMap<string, unknown> | null;
  applyRmrFilter: boolean;
  checkRmr: boolean;
  redesMuyRuralesDeclaredIds?:
    | ReadonlySet<string>
    | ReadonlyMap<string, unknown>
    | null;
  applyBackhaulFilter: boolean;
  checkBackhaul: boolean;
  backhaulDeclaredIds?:
    | ReadonlySet<string>
    | ReadonlyMap<string, unknown>
    | null;
}

export interface SubsidyProgramFilterResult {
  filteredAntenas: AntennaRecord[];
  unicoDeclaredInBaseCount: number;
  rmrDeclaredInBaseCount: number;
  backhaulDeclaredInBaseCount: number;
}

/**
 * Filtra las antenas visibles según los programas de subvención activos en el panel lateral:
 * - `UNICO 5G` y `5G Redes Muy Rurales` forman el grupo radio 5G (mutuamente excluyentes entre sí,
 *   combinados en unión OR si ambos están activos).
 * - `UNICO 5G Backhaul` se combina en intersección (AND) con `UNICO 5G` y/o `5G Redes Muy Rurales`,
 *   de modo que al activar Backhaul junto con UNICO 5G o 5G Redes Muy Rurales solo se muestran las
 *   antenas que cumplen ambas condiciones.
 * - Los contadores de cada botón reflejan el cruce con la dimensión ortogonal activa.
 */
export function filterAntenasBySubsidyPrograms({
  antenas,
  applyUnicoFilter,
  checkUnico,
  unicoDeclaredIds,
  applyRmrFilter,
  checkRmr,
  redesMuyRuralesDeclaredIds,
  applyBackhaulFilter,
  checkBackhaul,
  backhaulDeclaredIds,
}: SubsidyProgramFilterInput): SubsidyProgramFilterResult {
  const hasUnicoIds =
    checkUnico && unicoDeclaredIds !== undefined && unicoDeclaredIds !== null;
  const hasRmrIds =
    checkRmr &&
    redesMuyRuralesDeclaredIds !== undefined &&
    redesMuyRuralesDeclaredIds !== null;
  const hasBackhaulIds =
    checkBackhaul &&
    backhaulDeclaredIds !== undefined &&
    backhaulDeclaredIds !== null;
  const apply5gProgramFilter = applyUnicoFilter || applyRmrFilter;
  const applySubsidyFilter = apply5gProgramFilter || applyBackhaulFilter;

  let unicoCount = 0;
  let rmrCount = 0;
  let backhaulCount = 0;

  if (!applySubsidyFilter) {
    if (hasUnicoIds || hasRmrIds || hasBackhaulIds) {
      for (let i = 0; i < antenas.length; i++) {
        const antId = antenas[i].id;
        if (hasUnicoIds && unicoDeclaredIds.has(antId)) {
          unicoCount += 1;
        }
        if (hasRmrIds && redesMuyRuralesDeclaredIds.has(antId)) {
          rmrCount += 1;
        }
        if (hasBackhaulIds && backhaulDeclaredIds.has(antId)) {
          backhaulCount += 1;
        }
      }
    }
    return {
      filteredAntenas: antenas as AntennaRecord[],
      unicoDeclaredInBaseCount: unicoCount,
      rmrDeclaredInBaseCount: rmrCount,
      backhaulDeclaredInBaseCount: backhaulCount,
    };
  }

  const matched: AntennaRecord[] = [];
  for (let i = 0; i < antenas.length; i++) {
    const ant = antenas[i];
    const isUnico = hasUnicoIds && unicoDeclaredIds.has(ant.id);
    const isRmr = hasRmrIds && redesMuyRuralesDeclaredIds.has(ant.id);
    const isBackhaul = hasBackhaulIds && backhaulDeclaredIds.has(ant.id);
    const matches5gProgram =
      !apply5gProgramFilter ||
      (applyUnicoFilter && isUnico) ||
      (applyRmrFilter && isRmr);
    const matchesBackhaul = !applyBackhaulFilter || isBackhaul;

    if (isUnico && matchesBackhaul) unicoCount += 1;
    if (isRmr && matchesBackhaul) rmrCount += 1;
    if (isBackhaul && matches5gProgram) backhaulCount += 1;
    if (matches5gProgram && matchesBackhaul) {
      matched.push(ant);
    }
  }

  return {
    filteredAntenas: matched,
    unicoDeclaredInBaseCount: unicoCount,
    rmrDeclaredInBaseCount: rmrCount,
    backhaulDeclaredInBaseCount: backhaulCount,
  };
}

export interface RelaxSubsidyFiltersInput {
  onlyUnicoDeclared: boolean;
  onlyRedesMuyRuralesDeclared: boolean;
  onlyUnicoBackhaulDeclared: boolean;
  matchesUnico: boolean;
  matchesRmr: boolean;
  matchesBackhaul: boolean;
}

export interface RelaxSubsidyFiltersResult {
  clearUnico: boolean;
  clearRmr: boolean;
  clearBackhaul: boolean;
}

/**
 * Determina qué filtros de subvención deben desactivarse al enfocar una antena concreta
 * para garantizar que sea visible, relajando únicamente las dimensiones que la ocultan.
 */
export function resolveSubsidyFiltersToRelax({
  onlyUnicoDeclared,
  onlyRedesMuyRuralesDeclared,
  onlyUnicoBackhaulDeclared,
  matchesUnico,
  matchesRmr,
  matchesBackhaul,
}: RelaxSubsidyFiltersInput): RelaxSubsidyFiltersResult {
  const has5gFilter = onlyUnicoDeclared || onlyRedesMuyRuralesDeclared;
  const satisfies5g =
    !has5gFilter ||
    (onlyUnicoDeclared && matchesUnico) ||
    (onlyRedesMuyRuralesDeclared && matchesRmr);
  const satisfiesBackhaul = !onlyUnicoBackhaulDeclared || matchesBackhaul;

  return {
    clearUnico: !satisfies5g && onlyUnicoDeclared,
    clearRmr: !satisfies5g && onlyRedesMuyRuralesDeclared,
    clearBackhaul: !satisfiesBackhaul && onlyUnicoBackhaulDeclared,
  };
}

export interface MapFilterFacetCountsInput extends AntenasFilterInput {
  onlyUnicoDeclared?: boolean;
  /**
   * Conjunto/Mapa de IDs de antenas declaradas UNICO 5G.
   * Si `onlyUnicoDeclared` es `true` y este parámetro está definido, solo se contabilizan
   * antenas cuyo `id` exista en `unicoDeclaredIds`. Si es `undefined` o `null` (p. ej. mientras
   * carga el catálogo UNICO 5G), no se aplica el recorte UNICO todavía.
   */
  unicoDeclaredIds?: ReadonlySet<string> | ReadonlyMap<string, unknown> | null;
  onlyRedesMuyRuralesDeclared?: boolean;
  /**
   * Conjunto/Mapa de IDs de antenas declaradas 5G Redes Muy Rurales.
   * Si `onlyRedesMuyRuralesDeclared` es `true` y este parámetro está definido, solo se contabilizan
   * antenas cuyo `id` exista en `redesMuyRuralesDeclaredIds` (o en la unión OR con `unicoDeclaredIds`
   * cuando ambos filtros de subvención 5G están activos simultáneamente).
   */
  redesMuyRuralesDeclaredIds?:
    | ReadonlySet<string>
    | ReadonlyMap<string, unknown>
    | null;
  onlyUnicoBackhaulDeclared?: boolean;
  /**
   * Conjunto/Mapa de IDs de antenas enlazadas con UNICO 5G Backhaul.
   * Si `onlyUnicoBackhaulDeclared` es `true` y este parámetro está definido, se exige intersección
   * (AND) con UNICO 5G y/o 5G Redes Muy Rurales cuando alguno de esos filtros esté activo.
   */
  backhaulDeclaredIds?:
    | ReadonlySet<string>
    | ReadonlyMap<string, unknown>
    | null;
}

export interface MapFilterFacetCounts {
  /** Conteo de antenas por operadora según los demás filtros elegidos */
  operatorCounts: Record<OperatorKey, number>;
  /** Conteo de antenas por banda RF según los demás filtros elegidos */
  availableBands: BandOption[];
  /**
   * Conteo de antenas "N78+" (Movistar con N78 y DIGI en emplazamiento compartido < 18 m) según los demás
   * filtros elegidos, para la opción virtual "N78+" del filtro de bandas del mapa.
   */
  n78PlusCount: number;
  /** Conteo de antenas por comunidad autónoma según los demás filtros elegidos */
  comunidadCounts: Map<string, number>;
  /** Conteo de antenas por provincia según los demás filtros elegidos */
  provinceCounts: Map<string, number>;
}

/**
 * Calcula en un único barrido los contadores dinámicos (facetados) del panel de filtros del mapa:
 * - Cada operadora muestra cuántas antenas tiene cumpliendo búsqueda, territorio, bandas, subvenciones 5G, novedades y año.
 * - Cada banda RF muestra cuántas antenas la tienen cumpliendo búsqueda, territorio, operadoras, subvenciones 5G, novedades y año
 *   (con `N28` incluyendo también `N28+`; con `onlyNovedades`, `yearMatchedIds` o `yearBandMaskById` activos se evalúa sobre la máscara del alcance temporal).
 * - Cada comunidad autónoma y provincia muestra cuántas antenas cumplen búsqueda, operadoras, bandas, subvenciones 5G, novedades y año.
 */
export function computeMapFilterFacetCounts({
  derived,
  searchQuery,
  selectedComunidad = '',
  selectedComunidades,
  selectedProvince = '',
  selectedProvinces,
  selectedMunicipality = '',
  activeOperators,
  selectedBand = '',
  selectedBands,
  exclusiveBands = false,
  matchAllBands = false,
  excludeBands = false,
  onlyNovedades = false,
  novedadesMatchedIds,
  novedadBandMaskById,
  yearMatchedIds,
  yearBandMaskById,
  carteles5gMode,
  showCarteles5g = true,
  microsMode,
  onlyUnicoDeclared = false,
  unicoDeclaredIds,
  onlyRedesMuyRuralesDeclared = false,
  redesMuyRuralesDeclaredIds,
  onlyUnicoBackhaulDeclared = false,
  backhaulDeclaredIds,
}: MapFilterFacetCountsInput): MapFilterFacetCounts {
  const emptyOperatorCounts: Record<OperatorKey, number> = {
    movistar: 0,
    orange: 0,
    vodafone: 0,
    digi: 0,
    otros: 0,
  };

  if (!derived) {
    return {
      operatorCounts: emptyOperatorCounts,
      availableBands: [],
      n78PlusCount: 0,
      comunidadCounts: new Map<string, number>(),
      provinceCounts: new Map<string, number>(),
    };
  }

  const { antenas } = derived.dataset;
  const hasAnyBands = derived.availableBands.length > 0;
  const n78PlusIds = hasAnyBands ? getN78PlusAntennaIds(derived) : null;
  const hasN78PlusIds = n78PlusIds !== null && n78PlusIds.size > 0;
  const totalN78PlusCount = n78PlusIds !== null ? n78PlusIds.size : 0;

  const allOpsSelected =
    activeOperators.length === OPERATOR_ORDER.length &&
    OPERATOR_ORDER.every((key) => activeOperators.includes(key));
  const noOpsSelected = activeOperators.length === 0;
  const opSet =
    allOpsSelected || noOpsSelected ? null : new Set<OperatorKey>(activeOperators);

  const targetComunidades = resolveTerritorialSelectionSet(
    selectedComunidades,
    selectedComunidad,
  );
  const targetProvinces = resolveTerritorialSelectionSet(
    selectedProvinces,
    selectedProvince,
  );
  const rawBands =
    selectedBands !== undefined
      ? selectedBands
      : selectedBand && selectedBand.trim()
        ? [selectedBand.trim()]
        : [];
  const selectedBandsMask = buildSelectedRfBandsMask(rawBands);

  const isCoordQuery = parseCoordinateInput(searchQuery) !== null;
  const normalizedQuery = isCoordQuery ? '' : normalizeSearchText(searchQuery);
  const matchers = buildSearchMatchers(normalizedQuery);

  const applyUnicoFilter =
    onlyUnicoDeclared &&
    unicoDeclaredIds !== undefined &&
    unicoDeclaredIds !== null;
  const applyRmrFilter =
    onlyRedesMuyRuralesDeclared &&
    redesMuyRuralesDeclaredIds !== undefined &&
    redesMuyRuralesDeclaredIds !== null;
  const applyBackhaulFilter =
    onlyUnicoBackhaulDeclared &&
    backhaulDeclaredIds !== undefined &&
    backhaulDeclaredIds !== null;
  const apply5gProgramFilter = applyUnicoFilter || applyRmrFilter;
  const applySubsidyFilter = apply5gProgramFilter || applyBackhaulFilter;
  const applyNovedadesFilter =
    onlyNovedades &&
    novedadesMatchedIds !== undefined &&
    novedadesMatchedIds !== null;
  const applyYearFilter =
    yearMatchedIds !== undefined && yearMatchedIds !== null;
  const applyYearBandScope =
    yearBandMaskById !== undefined && yearBandMaskById !== null;
  const applyYearMask = applyYearFilter || applyYearBandScope;
  const hasScopedBandFilter = applyNovedadesFilter || applyYearMask;
  const effectiveCarteles5gMode = resolveCarteles5gFilterMode(
    carteles5gMode,
    showCarteles5g,
  );
  const effectiveMicrosMode = resolveMicrosFilterMode(microsMode);
  const applySmallCellFilter =
    effectiveCarteles5gMode !== 'show' || effectiveMicrosMode !== 'show';

  const hasNonOperatorFilters = Boolean(
    targetComunidades !== null ||
      targetProvinces !== null ||
      selectedMunicipality ||
      selectedBandsMask !== 0 ||
      matchers.length > 0 ||
      applySubsidyFilter ||
      applyNovedadesFilter ||
      applyYearFilter ||
      applySmallCellFilter,
  );
  const hasNonBandFilters = Boolean(
    !allOpsSelected ||
      targetComunidades !== null ||
      targetProvinces !== null ||
      selectedMunicipality ||
      matchers.length > 0 ||
      applySubsidyFilter ||
      applyNovedadesFilter ||
      applyYearMask ||
      applySmallCellFilter,
  );
  const hasNonTerritorialFilters = Boolean(
    !allOpsSelected ||
      selectedMunicipality ||
      selectedBandsMask !== 0 ||
      matchers.length > 0 ||
      applySubsidyFilter ||
      applyNovedadesFilter ||
      applyYearFilter ||
      applySmallCellFilter,
  );

  const buildStaticComunidadCounts = (): Map<string, number> => {
    const map = new Map<string, number>();
    for (let i = 0; i < derived.comunidadesByAlpha.length; i++) {
      const c = derived.comunidadesByAlpha[i];
      map.set(c.comunidad, c.count);
    }
    return map;
  };
  const buildStaticProvinceCounts = (): Map<string, number> => {
    const map = new Map<string, number>();
    for (let i = 0; i < derived.provincesByAlpha.length; i++) {
      const p = derived.provincesByAlpha[i];
      map.set(p.provincia, p.count);
    }
    return map;
  };

  if (
    !hasNonOperatorFilters &&
    !hasNonBandFilters &&
    !hasNonTerritorialFilters
  ) {
    return {
      operatorCounts: derived.operatorCounts,
      availableBands: getAvailableBandsWithVirtualN78(derived),
      n78PlusCount: totalN78PlusCount,
      comunidadCounts: buildStaticComunidadCounts(),
      provinceCounts: buildStaticProvinceCounts(),
    };
  }

  if (noOpsSelected && !hasNonOperatorFilters) {
    return {
      operatorCounts: derived.operatorCounts,
      availableBands: hasAnyBands
        ? ALL_RF_BAND_CODES.map((code) => ({ band: code, count: 0 }))
        : [],
      n78PlusCount: 0,
      comunidadCounts: new Map<string, number>(),
      provinceCounts: new Map<string, number>(),
    };
  }

  const operatorCounts: Record<OperatorKey, number> = hasNonOperatorFilters
    ? { ...emptyOperatorCounts }
    : derived.operatorCounts;
  const bandBitCounts =
    hasAnyBands && hasNonBandFilters
      ? new Uint32Array(ALL_RF_BAND_CODES.length)
      : null;
  let n28FilterCount = 0;
  let n78PlusFilterCount = 0;
  const comunidadCounts = hasNonTerritorialFilters
    ? new Map<string, number>()
    : buildStaticComunidadCounts();
  const provinceCounts = hasNonTerritorialFilters
    ? new Map<string, number>()
    : buildStaticProvinceCounts();

  const bandCodeMasks =
    derived.bandCodeMasks && derived.bandCodeMasks.length === antenas.length
      ? derived.bandCodeMasks
      : null;
  const cartel5gMask =
    derived.cartel5gMask && derived.cartel5gMask.length === antenas.length
      ? derived.cartel5gMask
      : null;
  const microMask =
    derived.microMask && derived.microMask.length === antenas.length
      ? derived.microMask
      : applySmallCellFilter
        ? computeMicroMaskForAntenas(antenas)
        : null;

  const needAntMask = selectedBandsMask !== 0 || bandBitCounts !== null;
  const searchIndex = matchers.length > 0 ? derived.searchIndex : null;

  for (let i = 0; i < antenas.length; i++) {
    const ant = antenas[i];

    if (applySmallCellFilter) {
      const isCartel =
        cartel5gMask !== null ? cartel5gMask[i] === 1 : isCartel5gAntenna(ant);
      const isMicro =
        microMask !== null ? microMask[i] === 1 : isMicroAntenna(ant);
      if (
        !matchesSmallCellModes(
          isCartel,
          isMicro,
          effectiveCarteles5gMode,
          effectiveMicrosMode,
        )
      ) {
        continue;
      }
    }
    if (applyNovedadesFilter && !novedadesMatchedIds.has(ant.id)) continue;
    if (applyYearFilter && !yearMatchedIds.has(ant.id)) continue;
    if (applySubsidyFilter) {
      if (applyBackhaulFilter && !backhaulDeclaredIds.has(ant.id)) continue;
      if (apply5gProgramFilter) {
        const matches5gProgram =
          (applyUnicoFilter && unicoDeclaredIds.has(ant.id)) ||
          (applyRmrFilter && redesMuyRuralesDeclaredIds.has(ant.id));
        if (!matches5gProgram) continue;
      }
    }
    if (selectedMunicipality && ant.mun !== selectedMunicipality) continue;

    if (searchIndex !== null) {
      const hay = searchIndex[i];
      let paddedHay: string | null = null;
      let matchesAll = true;
      for (let t = 0; t < matchers.length; t++) {
        const m = matchers[t];
        if (m.exactWord) {
          if (paddedHay === null) paddedHay = ` ${hay} `;
          if (!paddedHay.includes(` ${m.token} `)) {
            matchesAll = false;
            break;
          }
        } else if (!hay.includes(m.token)) {
          matchesAll = false;
          break;
        }
      }
      if (!matchesAll) continue;
    }

    let antComunidad: string | undefined;
    const matchesProvince =
      targetProvinces === null || targetProvinces.has(ant.prov);
    let matchesComunidad = true;
    if (targetComunidades !== null) {
      antComunidad = getComunidadAutonomaByProvince(ant.prov);
      matchesComunidad = targetComunidades.has(antComunidad);
    }
    const matchesTerritory = matchesProvince && matchesComunidad;

    const matchesOperator = allOpsSelected
      ? true
      : noOpsSelected
        ? false
        : opSet!.has(ant.op);

    let scopedAntMask = 0;
    let matchesBands = true;
    if (needAntMask) {
      const rawFullMask =
        bandCodeMasks !== null
          ? bandCodeMasks[i]
          : computeAntennaRfBandMask(ant);
      const rawScopedMask = hasScopedBandFilter
        ? resolveScopedBandMask(
            ant.id,
            rawFullMask,
            applyNovedadesFilter,
            novedadBandMaskById,
            applyYearMask,
            yearBandMaskById,
          )
        : rawFullMask;
      let fullAntMask = rawFullMask;
      scopedAntMask = rawScopedMask;
      if (hasN78PlusIds) {
        const isN78Plus = n78PlusIds.has(ant.id);
        const isDigiVirtualN78 = isN78Plus && ant.op === 'digi';
        fullAntMask = applyN78PlusFilterBit(
          rawFullMask,
          isN78Plus,
          isDigiVirtualN78,
        );
        scopedAntMask = hasScopedBandFilter
          ? applyN78PlusFilterBit(rawScopedMask, isN78Plus, false)
          : fullAntMask;
      }
      if (selectedBandsMask !== 0) {
        matchesBands = hasScopedBandFilter
          ? matchesScopedAntennaBandsFilter(
              fullAntMask,
              scopedAntMask,
              selectedBandsMask,
              exclusiveBands,
              excludeBands,
              matchAllBands,
            )
          : matchesRfBandMask(
              fullAntMask,
              selectedBandsMask,
              exclusiveBands,
              excludeBands,
              matchAllBands,
            );
      }
    }

    if (hasNonOperatorFilters && matchesTerritory && matchesBands) {
      operatorCounts[ant.op] = (operatorCounts[ant.op] ?? 0) + 1;
    }

    if (
      bandBitCounts !== null &&
      matchesTerritory &&
      matchesOperator &&
      scopedAntMask !== 0
    ) {
      if ((scopedAntMask & (BIT_N28 | BIT_N28_PLUS)) !== 0) {
        n28FilterCount += 1;
      }
      if ((scopedAntMask & BIT_N78_PLUS_FILTER) !== 0) {
        n78PlusFilterCount += 1;
      }
      let bits = scopedAntMask & RF_BAND_BITS_MASK;
      while (bits !== 0) {
        const bitIndex = 31 - Math.clz32(bits & -bits);
        bandBitCounts[bitIndex] += 1;
        bits &= bits - 1;
      }
    }

    if (hasNonTerritorialFilters && matchesOperator && matchesBands && ant.prov) {
      provinceCounts.set(ant.prov, (provinceCounts.get(ant.prov) ?? 0) + 1);
      const ccaa =
        antComunidad !== undefined
          ? antComunidad
          : getComunidadAutonomaByProvince(ant.prov);
      if (ccaa) {
        comunidadCounts.set(ccaa, (comunidadCounts.get(ccaa) ?? 0) + 1);
      }
    }
  }

  const availableBands: BandOption[] = !hasAnyBands
    ? []
    : bandBitCounts !== null
      ? ALL_RF_BAND_CODES.map((code, idx) => ({
          band: code,
          count: code === 'N28' ? n28FilterCount : bandBitCounts[idx],
        }))
      : getAvailableBandsWithVirtualN78(derived);
  const n78PlusCount = !hasAnyBands
    ? 0
    : bandBitCounts !== null
      ? n78PlusFilterCount
      : totalN78PlusCount;

  return {
    operatorCounts,
    availableBands,
    n78PlusCount,
    comunidadCounts,
    provinceCounts,
  };
}

export function useMapFilterFacetCounts({
  derived,
  searchQuery,
  selectedComunidad = '',
  selectedComunidades,
  selectedProvince = '',
  selectedProvinces,
  selectedMunicipality = '',
  activeOperators,
  selectedBand = '',
  selectedBands,
  exclusiveBands = false,
  matchAllBands = false,
  excludeBands = false,
  onlyNovedades = false,
  novedadesMatchedIds,
  novedadBandMaskById,
  yearMatchedIds,
  yearBandMaskById,
  carteles5gMode,
  showCarteles5g = true,
  microsMode,
  onlyUnicoDeclared = false,
  unicoDeclaredIds,
  onlyRedesMuyRuralesDeclared = false,
  redesMuyRuralesDeclaredIds,
  onlyUnicoBackhaulDeclared = false,
  backhaulDeclaredIds,
}: MapFilterFacetCountsInput): MapFilterFacetCounts {
  return useMemo(
    () =>
      computeMapFilterFacetCounts({
        derived,
        searchQuery,
        selectedComunidad,
        selectedComunidades,
        selectedProvince,
        selectedProvinces,
        selectedMunicipality,
        activeOperators,
        selectedBand,
        selectedBands,
        exclusiveBands,
        matchAllBands,
        excludeBands,
        onlyNovedades,
        novedadesMatchedIds,
        novedadBandMaskById,
        yearMatchedIds,
        yearBandMaskById,
        carteles5gMode,
        showCarteles5g,
        microsMode,
        onlyUnicoDeclared,
        unicoDeclaredIds,
        onlyRedesMuyRuralesDeclared,
        redesMuyRuralesDeclaredIds,
        onlyUnicoBackhaulDeclared,
        backhaulDeclaredIds,
      }),
    [
      derived,
      searchQuery,
      selectedComunidad,
      selectedComunidades,
      selectedProvince,
      selectedProvinces,
      selectedMunicipality,
      activeOperators,
      selectedBand,
      selectedBands,
      exclusiveBands,
      matchAllBands,
      excludeBands,
      onlyNovedades,
      novedadesMatchedIds,
      novedadBandMaskById,
      yearMatchedIds,
      yearBandMaskById,
      carteles5gMode,
      showCarteles5g,
      microsMode,
      onlyUnicoDeclared,
      unicoDeclaredIds,
      onlyRedesMuyRuralesDeclared,
      redesMuyRuralesDeclaredIds,
      onlyUnicoBackhaulDeclared,
      backhaulDeclaredIds,
    ],
  );
}

export interface AntennaCodeMatch {
  antenna: AntennaRecord;
  /** Código concreto (gid principal o mergedGid) que coincidió con la búsqueda */
  matchedCode: string;
  matchType: 'exact' | 'prefix' | 'contains';
  /** `true` si la coincidencia se resolvió mediante un Gis_ID absorbido (`mergedGids`) */
  isMergedCode: boolean;
}

export interface FindAntennasByCodeOptions {
  limit?: number;
  preferredIds?: ReadonlySet<string>;
}

const CODE_OPERATOR_RANK: Record<OperatorKey, number> = (() => {
  const rank = {} as Record<OperatorKey, number>;
  for (let i = 0; i < OPERATOR_ORDER.length; i++) {
    rank[OPERATOR_ORDER[i]] = i;
  }
  return rank;
})();

/**
 * Normaliza un código de antena introducido por el usuario eliminando espacios
 * y almohadillas iniciales (`#3600449` -> `3600449`, `galr0453b` -> `GALR0453B`).
 */
export function normalizeAntennaCodeInput(raw: string): string {
  return raw.trim().replace(/^#+/, '').trim().toUpperCase();
}

/**
 * Busca antenas específicamente por su código oficial (`gid`, `mergedGids` o `id` completo)
 * sin alterar ni filtrar el conjunto visible en el mapa.
 * Prioriza coincidencias exactas (O(1)), seguidas de prefijos y subcadenas (≥ 3 caracteres).
 */
export function findAntennasByCode(
  derived: DerivedAntenasStructures | null,
  rawQuery: string,
  options?: FindAntennasByCodeOptions,
): AntennaCodeMatch[] {
  if (!derived) return [];
  const trimmed = rawQuery.trim();
  if (!trimmed) return [];

  const limit = Math.max(1, options?.limit ?? 6);
  const preferredIds = options?.preferredIds;

  const exactById = derived.byId.get(trimmed);
  if (exactById) {
    return [
      {
        antenna: exactById,
        matchedCode: exactById.gid,
        matchType: 'exact',
        isMergedCode: false,
      },
    ];
  }

  const code = normalizeAntennaCodeInput(trimmed);
  if (!code) return [];

  const seenIds = new Set<string>();
  const exactMatches: AntennaCodeMatch[] = [];

  const exactEntry = derived.byNormalizedGid?.get(code);
  const exactBucket =
    exactEntry === undefined
      ? null
      : Array.isArray(exactEntry)
        ? exactEntry
        : [exactEntry];
  if (exactBucket && exactBucket.length > 0) {
    for (let i = 0; i < exactBucket.length; i++) {
      const ant = exactBucket[i];
      if (seenIds.has(ant.id)) continue;
      seenIds.add(ant.id);
      const primaryNorm = ant.gid.trim().toUpperCase();
      if (primaryNorm === code) {
        exactMatches.push({
          antenna: ant,
          matchedCode: ant.gid,
          matchType: 'exact',
          isMergedCode: false,
        });
      } else {
        const matchedMerged =
          ant.mergedGids?.find((mg) => mg.trim().toUpperCase() === code) ??
          ant.gid;
        exactMatches.push({
          antenna: ant,
          matchedCode: matchedMerged,
          matchType: 'exact',
          isMergedCode: matchedMerged !== ant.gid,
        });
      }
    }
  }

  const compareMatches = (a: AntennaCodeMatch, b: AntennaCodeMatch): number => {
    if (a.isMergedCode !== b.isMergedCode) {
      return a.isMergedCode ? 1 : -1;
    }
    if (preferredIds) {
      const aPref = preferredIds.has(a.antenna.id) ? 0 : 1;
      const bPref = preferredIds.has(b.antenna.id) ? 0 : 1;
      if (aPref !== bPref) return aPref - bPref;
    }
    if (a.matchedCode.length !== b.matchedCode.length) {
      return a.matchedCode.length - b.matchedCode.length;
    }
    const codeDiff = a.matchedCode.localeCompare(b.matchedCode, 'es', {
      numeric: true,
    });
    if (codeDiff !== 0) return codeDiff;
    const opDiff =
      (CODE_OPERATOR_RANK[a.antenna.op] ?? 99) -
      (CODE_OPERATOR_RANK[b.antenna.op] ?? 99);
    if (opDiff !== 0) return opDiff;
    return a.antenna.id.localeCompare(b.antenna.id, 'es');
  };

  if (exactMatches.length > 1) {
    exactMatches.sort(compareMatches);
  }
  if (exactMatches.length >= limit) {
    return exactMatches.slice(0, limit);
  }

  const remaining = limit - exactMatches.length;
  const maxPrefixBuffer = Math.max(remaining * 4, 24);
  const maxContainsBuffer = Math.max(remaining * 2, 12);
  const allowContains = code.length >= 3;

  const prefixMatches: AntennaCodeMatch[] = [];
  const containsMatches: AntennaCodeMatch[] = [];
  const antenas = derived.dataset.antenas;

  for (let i = 0; i < antenas.length; i++) {
    const ant = antenas[i];
    if (seenIds.has(ant.id)) continue;

    const primaryNorm = ant.gid.trim().toUpperCase();
    let matchType: 'prefix' | 'contains' | null = null;
    let matchedCode = ant.gid;
    let isMergedCode = false;

    if (primaryNorm.startsWith(code)) {
      matchType = 'prefix';
    } else if (allowContains && primaryNorm.includes(code)) {
      matchType = 'contains';
    }

    if (matchType !== 'prefix' && ant.mergedGids && ant.mergedGids.length > 0) {
      for (let g = 0; g < ant.mergedGids.length; g++) {
        const mgid = ant.mergedGids[g];
        if (!mgid) continue;
        const mgidNorm = mgid.trim().toUpperCase();
        if (mgidNorm.startsWith(code)) {
          matchType = 'prefix';
          matchedCode = mgid;
          isMergedCode = mgid !== ant.gid;
          break;
        }
        if (matchType === null && allowContains && mgidNorm.includes(code)) {
          matchType = 'contains';
          matchedCode = mgid;
          isMergedCode = mgid !== ant.gid;
        }
      }
    }

    if (matchType === 'prefix') {
      seenIds.add(ant.id);
      if (prefixMatches.length < maxPrefixBuffer) {
        prefixMatches.push({
          antenna: ant,
          matchedCode,
          matchType: 'prefix',
          isMergedCode,
        });
      }
    } else if (
      matchType === 'contains' &&
      prefixMatches.length < remaining &&
      containsMatches.length < maxContainsBuffer
    ) {
      seenIds.add(ant.id);
      containsMatches.push({
        antenna: ant,
        matchedCode,
        matchType: 'contains',
        isMergedCode,
      });
    }
  }

  if (prefixMatches.length > 1) {
    prefixMatches.sort(compareMatches);
  }
  if (containsMatches.length > 1) {
    containsMatches.sort(compareMatches);
  }

  return [...exactMatches, ...prefixMatches, ...containsMatches].slice(
    0,
    limit,
  );
}

