import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isXferaLegalEntity, type AntennaRecord } from '../types/antena';
import {
  UNICO_BACKHAUL_MATCHABLE_OPERATORS,
  UNICO_BACKHAUL_MAX_MATCH_DISTANCE_KM,
  UNICO_BACKHAUL_OPERATOR_META,
  UNICO_BACKHAUL_OPERATOR_ORDER,
  type UnicoBackhaulDataset,
  type UnicoBackhaulDeclaredMatch,
  type UnicoBackhaulDeclaredSummary,
  type UnicoBackhaulMatchableOperatorKey,
  type UnicoBackhaulMatchResult,
  type UnicoBackhaulOperatorKey,
  type UnicoBackhaulSimpleSummary,
  type UnicoBackhaulSite,
} from '../types/unicoBackhaul';
import {
  createDatasetAbortError,
  fetchJsonWithMetaCache,
  isDatasetCacheAvailable,
  resolveDatasetVersionFromMeta,
  type DatasetJsonImportOptions,
} from '../utils/datasetCache';
import { normalizeSearchText } from '../utils/export';
import {
  computeMicroMaskForAntenas,
  haversineDistanceKm,
} from '../utils/geo';
import {
  computeAntennaRfBandMaskRaw,
  isCartel5gAntenna,
  isCartel5gBandMask,
  useAntenasData,
  type DerivedAntenasStructures,
} from './useAntenasData';
import {
  isBrowserOffline,
  resolveDatasetMetaFromQueryClient,
} from './useDatasetMeta';

export { validateUnicoBackhaulSearch } from '../utils/routeSearchValidators';

export const UNICO_BACKHAUL_QUERY_KEY = ['unico-backhaul'] as const;

const VALID_BACKHAUL_OPERATORS = new Set<string>(UNICO_BACKHAUL_OPERATOR_ORDER);
const VALID_MATCHABLE_OPERATORS = new Set<string>(
  UNICO_BACKHAUL_MATCHABLE_OPERATORS,
);

const GRID_CELL_DEG = 0.02; // ~2.22 km lat, ~1.61 km lon a 44°N (> 0.5 km en toda España)

const EMPTY_DECLARED_PROJECT_IDS: ReadonlySet<string> = new Set();
const EMPTY_DECLARED_REAL_ANTENNAS: ReadonlyMap<
  string,
  UnicoBackhaulDeclaredMatch
> = new Map();
const EMPTY_MATCHED_ANTENNA_ID_BY_PROJECT: ReadonlyMap<string, string> =
  new Map();

export function isUnicoBackhaulOperatorKey(
  value: unknown,
): value is UnicoBackhaulOperatorKey {
  return typeof value === 'string' && VALID_BACKHAUL_OPERATORS.has(value);
}

export function isUnicoBackhaulMatchableOperatorKey(
  value: unknown,
): value is UnicoBackhaulMatchableOperatorKey {
  return typeof value === 'string' && VALID_MATCHABLE_OPERATORS.has(value);
}

export function normalizeUnicoBackhaulOperatorInput(
  raw: string,
): UnicoBackhaulOperatorKey | null {
  const norm = normalizeSearchText(raw).toUpperCase();
  if (norm.includes('LYNTIA')) return 'lyntia';
  if (norm.includes('AVATEL')) return 'avatel';
  if (norm.includes('ADAMO')) return 'adamo';
  if (norm.includes('TELEFONICA') || norm.includes('MOVISTAR')) {
    return 'movistar';
  }
  if (norm.includes('GURBTEC')) return 'gurbtec';
  if (
    norm.includes('ORANGE') ||
    norm.includes('TOTEM') ||
    norm.includes('MASORANGE') ||
    norm.includes('XFERA') ||
    norm.includes('RETEVISION MOVIL')
  ) {
    return 'orange';
  }
  if (norm.includes('TRADIA') || norm.includes('CELLNEX')) return 'tradia';
  return null;
}

function isValidNonNegativeInt(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 0
  );
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseOptionalBackhaulDeclaredSummary(
  raw: unknown,
): UnicoBackhaulDeclaredSummary | undefined {
  if (!isPlainRecord(raw)) {
    return undefined;
  }
  if (
    !isValidNonNegativeInt(raw.eligibleTotal) ||
    !isValidNonNegativeInt(raw.declared) ||
    !isPlainRecord(raw.byOperator)
  ) {
    return undefined;
  }

  const rawByOp = raw.byOperator;
  const byOperator = {} as Record<
    UnicoBackhaulMatchableOperatorKey,
    { total: number; declared: number }
  >;

  for (const opKey of UNICO_BACKHAUL_MATCHABLE_OPERATORS) {
    const opRaw = rawByOp[opKey];
    if (!isPlainRecord(opRaw)) {
      return undefined;
    }
    if (
      !isValidNonNegativeInt(opRaw.total) ||
      !isValidNonNegativeInt(opRaw.declared)
    ) {
      return undefined;
    }
    byOperator[opKey] = {
      total: opRaw.total,
      declared: opRaw.declared,
    };
  }

  return {
    eligibleTotal: raw.eligibleTotal,
    declared: raw.declared,
    byOperator,
  };
}

export function parseUnicoBackhaulJson(raw: unknown): UnicoBackhaulDataset {
  if (!isPlainRecord(raw)) {
    throw new Error(
      'El dataset UNICO 5G Backhaul no es un objeto JSON válido.',
    );
  }

  if (
    raw.type === 'FeatureCollection' ||
    raw.type === 'Feature' ||
    Array.isArray(raw.features)
  ) {
    throw new Error('Formato GeoJSON no permitido en unico-backhaul.json.');
  }

  if (!Array.isArray(raw.antenas)) {
    throw new Error(
      'El campo "antenas" debe ser un array en unico-backhaul.json.',
    );
  }

  if (raw.operators !== undefined && !isPlainRecord(raw.operators)) {
    throw new Error(
      'El campo "operators" debe ser un objeto en unico-backhaul.json.',
    );
  }

  const rawAntenas = raw.antenas as unknown[];
  const antenas: UnicoBackhaulSite[] = new Array(rawAntenas.length);
  const operators: Record<UnicoBackhaulOperatorKey, number> = {
    lyntia: 0,
    avatel: 0,
    adamo: 0,
    movistar: 0,
    gurbtec: 0,
    orange: 0,
    tradia: 0,
  };

  for (let i = 0; i < rawAntenas.length; i++) {
    const item = rawAntenas[i];
    if (!isPlainRecord(item)) {
      throw new Error(`Registro UNICO 5G Backhaul inválido en posición ${i}.`);
    }
    if (item.type === 'Feature' || item.geometry !== undefined) {
      throw new Error(`Fila GeoJSON no permitida en posición ${i}.`);
    }
    if (
      'codigo_seteleco' in item ||
      'emplazamiento' in item ||
      'codigoEmplazamiento' in item ||
      'idPropietario' in item
    ) {
      throw new Error(
        `Campos prohibidos (código SETELECO / emplazamiento / id de propietario) detectados en fila ${i}.`,
      );
    }

    const empresaRaw =
      typeof item.empresa === 'string' ? item.empresa.trim() : '';
    let op: UnicoBackhaulOperatorKey | null = null;
    if (item.op !== undefined) {
      op = isUnicoBackhaulOperatorKey(item.op) ? item.op : null;
    } else if (empresaRaw) {
      op = normalizeUnicoBackhaulOperatorInput(empresaRaw);
    }
    if (!op) {
      throw new Error(
        `Operadora inválida (${String(item.op)}) en posición ${i} de unico-backhaul.json.`,
      );
    }

    const validLatInput =
      typeof item.lat === 'number' ||
      (typeof item.lat === 'string' && item.lat.trim().length > 0);
    const validLonInput =
      typeof item.lon === 'number' ||
      (typeof item.lon === 'string' && item.lon.trim().length > 0);
    const lat = validLatInput ? Number(item.lat) : Number.NaN;
    const lon = validLonInput ? Number(item.lon) : Number.NaN;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      throw new Error(`Coordenadas inválidas en posición ${i}.`);
    }

    const ccaa = typeof item.ccaa === 'string' ? item.ccaa.trim() : '';
    const prov = typeof item.prov === 'string' ? item.prov.trim() : '';
    const mun = typeof item.mun === 'string' ? item.mun.trim() : '';
    if (!ccaa || !prov || !mun) {
      throw new Error(`Territorio incompleto en posición ${i}.`);
    }

    const empresa = empresaRaw || UNICO_BACKHAUL_OPERATOR_META[op].label;
    operators[op] += 1;

    antenas[i] = {
      id:
        typeof item.id === 'string' && item.id.trim().length > 0
          ? item.id.trim()
          : `ubh-${i + 1}`,
      op,
      empresa,
      ccaa,
      prov,
      mun,
      lat,
      lon,
    };
  }

  const declaredUpdatedAt =
    typeof raw.declaredUpdatedAt === 'string' &&
    raw.declaredUpdatedAt.trim().length > 0
      ? raw.declaredUpdatedAt.trim()
      : raw.declaredUpdatedAt === null
        ? null
        : undefined;

  let declaredMasks: number[] | undefined;
  if (
    Array.isArray(raw.declaredMasks) &&
    raw.declaredMasks.length === antenas.length
  ) {
    const rawMasks = raw.declaredMasks as unknown[];
    const parsedMasks: number[] = new Array(rawMasks.length);
    let masksValid = true;
    for (let i = 0; i < rawMasks.length; i++) {
      const value = rawMasks[i];
      if (!isValidNonNegativeInt(value) || (value !== 0 && value !== 1)) {
        masksValid = false;
        break;
      }
      parsedMasks[i] =
        value === 1 && isUnicoBackhaulMatchableOperatorKey(antenas[i].op)
          ? 1
          : 0;
    }
    if (masksValid) {
      declaredMasks = parsedMasks;
    }
  }

  const declaredSummary = parseOptionalBackhaulDeclaredSummary(
    raw.declaredSummary,
  );

  const schemaVersion =
    isValidNonNegativeInt(raw.schemaVersion) && raw.schemaVersion > 0
      ? raw.schemaVersion
      : 1;
  const program =
    typeof raw.program === 'string' && raw.program.trim().length > 0
      ? raw.program.trim()
      : 'UNICO 5G Backhaul';

  return {
    schemaVersion,
    program,
    updatedAt:
      typeof raw.updatedAt === 'string'
        ? raw.updatedAt
        : new Date().toISOString(),
    total: antenas.length,
    operators,
    ...(declaredUpdatedAt !== undefined ? { declaredUpdatedAt } : {}),
    ...(declaredSummary !== undefined ? { declaredSummary } : {}),
    ...(declaredMasks !== undefined ? { declaredMasks } : {}),
    antenas,
  };
}

interface IndexedRealStation {
  stationIdx: number;
  antennaId: string;
  lat: number;
  lon: number;
}

interface BackhaulCandidateStation {
  distKm: number;
  stationIdx: number;
  antennaId: string;
}

interface BackhaulMatchHeapNode {
  distKm: number;
  projectIdx: number;
  stationIdx: number;
  candPos: number;
}

function isBackhaulHeapNodeLess(
  a: BackhaulMatchHeapNode,
  b: BackhaulMatchHeapNode,
): boolean {
  if (a.distKm !== b.distKm) return a.distKm < b.distKm;
  if (a.projectIdx !== b.projectIdx) return a.projectIdx < b.projectIdx;
  if (a.stationIdx !== b.stationIdx) return a.stationIdx < b.stationIdx;
  return a.candPos < b.candPos;
}

function pushBackhaulMatchHeap(
  heap: BackhaulMatchHeapNode[],
  node: BackhaulMatchHeapNode,
): void {
  heap.push(node);
  let idx = heap.length - 1;
  while (idx > 0) {
    const parent = (idx - 1) >> 1;
    if (!isBackhaulHeapNodeLess(heap[idx], heap[parent])) break;
    const tmp = heap[parent];
    heap[parent] = heap[idx];
    heap[idx] = tmp;
    idx = parent;
  }
}

function popBackhaulMatchHeap(
  heap: BackhaulMatchHeapNode[],
): BackhaulMatchHeapNode | undefined {
  if (heap.length === 0) return undefined;
  const top = heap[0];
  const last = heap.pop()!;
  if (heap.length > 0) {
    heap[0] = last;
    let idx = 0;
    const len = heap.length;
    while (true) {
      const left = (idx << 1) + 1;
      const right = left + 1;
      let smallest = idx;
      if (left < len && isBackhaulHeapNodeLess(heap[left], heap[smallest])) {
        smallest = left;
      }
      if (right < len && isBackhaulHeapNodeLess(heap[right], heap[smallest])) {
        smallest = right;
      }
      if (smallest === idx) break;
      const tmp = heap[idx];
      heap[idx] = heap[smallest];
      heap[smallest] = tmp;
      idx = smallest;
    }
  }
  return top;
}

function resolveRealStationBackhaulOp(
  ant: AntennaRecord,
): UnicoBackhaulMatchableOperatorKey | null {
  if (ant.op === 'movistar') return 'movistar';
  if (
    ant.op === 'orange' ||
    (ant.op as string) === 'masmovil' ||
    (typeof ant.opRaw === 'string' && isXferaLegalEntity(ant.opRaw))
  ) {
    return 'orange';
  }
  if (
    typeof ant.opRaw === 'string' &&
    ant.opRaw.toUpperCase().includes('AVATEL')
  ) {
    return 'orange';
  }
  return null;
}

/**
 * Emparejamiento 1-a-1 por operadora entre emplazamientos UNICO 5G Backhaul y antenas reales:
 * - Solo participan emplazamientos con `op === 'movistar'` o `op === 'orange'` (incluyendo Totem).
 * - Cualquier antena real de la misma operadora en `<= 500 m` (`0,5 km`), de cualquier banda RF
 *   y cualquier año de declaración, excluyendo Carteles 5G de Telefónica y antenas Micro.
 * - Independiente de UNICO 5G Redes Activas y 5G Redes Muy Rurales (no excluye estaciones de otros programas).
 * - Resolución global voraz 1-a-1 mediante min-heap ordenado por `(distKm, projectIndex, antennaIndex)`.
 */
export function matchUnicoBackhaulDeclaredAntennas(
  projects: readonly UnicoBackhaulSite[],
  realAntenas: readonly AntennaRecord[],
  realBandMasks?: Uint16Array,
  realCartel5gMask?: Uint8Array,
  realMicroMask?: Uint8Array,
): UnicoBackhaulMatchResult {
  const nProjects = projects.length;
  const declaredMasks: number[] = new Array(nProjects).fill(0);
  const declaredProjectIds = new Set<string>();
  const declaredRealAntennasById = new Map<
    string,
    UnicoBackhaulDeclaredMatch
  >();
  const matchedRealAntennaIdByProjectId = new Map<string, string>();

  const totalsByOp: Record<UnicoBackhaulMatchableOperatorKey, number> = {
    movistar: 0,
    orange: 0,
  };
  const declaredByOp: Record<UnicoBackhaulMatchableOperatorKey, number> = {
    movistar: 0,
    orange: 0,
  };

  for (let i = 0; i < nProjects; i++) {
    const p = projects[i];
    if (isUnicoBackhaulMatchableOperatorKey(p.op)) {
      totalsByOp[p.op] += 1;
    }
  }

  const eligibleTotal = totalsByOp.movistar + totalsByOp.orange;

  if (nProjects === 0 || realAntenas.length === 0 || eligibleTotal === 0) {
    return {
      declaredProjectIds,
      declaredRealAntennasById,
      matchedRealAntennaIdByProjectId,
      declaredMasks,
      declaredSummary: {
        eligibleTotal,
        declared: 0,
        byOperator: {
          movistar: { total: totalsByOp.movistar, declared: 0 },
          orange: { total: totalsByOp.orange, declared: 0 },
        },
      },
    };
  }

  const effectiveMicroMask =
    realMicroMask !== undefined && realMicroMask.length >= realAntenas.length
      ? realMicroMask
      : computeMicroMaskForAntenas(realAntenas);

  const spatialBuckets: Record<
    UnicoBackhaulMatchableOperatorKey,
    Map<number, IndexedRealStation[]>
  > = {
    movistar: new Map(),
    orange: new Map(),
  };

  for (let i = 0; i < realAntenas.length; i++) {
    const ant = realAntenas[i];
    const targetOp = resolveRealStationBackhaulOp(ant);
    if (!targetOp) continue;
    if (!Number.isFinite(ant.lat) || !Number.isFinite(ant.lon)) continue;

    if (targetOp === 'movistar') {
      let isCartel5g: boolean;
      if (realCartel5gMask !== undefined && i < realCartel5gMask.length) {
        isCartel5g = realCartel5gMask[i] === 1;
      } else {
        const hasPrecomputedBandMask =
          realBandMasks !== undefined && i < realBandMasks.length;
        const rawMask = hasPrecomputedBandMask
          ? realBandMasks[i]
          : computeAntennaRfBandMaskRaw(ant);
        isCartel5g = hasPrecomputedBandMask
          ? isCartel5gBandMask(rawMask) && isCartel5gAntenna(ant)
          : isCartel5gBandMask(rawMask);
      }
      if (isCartel5g) continue;
    }

    if (effectiveMicroMask[i] === 1) continue;

    const gx = Math.floor(ant.lat / GRID_CELL_DEG);
    const gy = Math.floor(ant.lon / GRID_CELL_DEG);
    const cellKey = (gx + 10000) * 100000 + (gy + 20000);
    const mapForOp = spatialBuckets[targetOp];
    let list = mapForOp.get(cellKey);
    if (!list) {
      list = [];
      mapForOp.set(cellKey, list);
    }
    list.push({
      stationIdx: i,
      antennaId: typeof ant.id === 'string' ? ant.id : '',
      lat: ant.lat,
      lon: ant.lon,
    });
  }

  const candidatesByProject: Array<BackhaulCandidateStation[] | null> =
    new Array(nProjects).fill(null);
  const heap: BackhaulMatchHeapNode[] = [];

  for (let i = 0; i < nProjects; i++) {
    const p = projects[i];
    if (!isUnicoBackhaulMatchableOperatorKey(p.op)) continue;
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
    const mapForOp = spatialBuckets[p.op];

    const gx = Math.floor(p.lat / GRID_CELL_DEG);
    const gy = Math.floor(p.lon / GRID_CELL_DEG);
    const cands: BackhaulCandidateStation[] = [];

    for (let dx = -1; dx <= 1; dx++) {
      const rowBase = (gx + dx + 10000) * 100000;
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = mapForOp.get(rowBase + (gy + dy + 20000));
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const cand = bucket[k];
          const distKm = haversineDistanceKm(p.lat, p.lon, cand.lat, cand.lon);
          if (distKm <= UNICO_BACKHAUL_MAX_MATCH_DISTANCE_KM) {
            cands.push({
              distKm,
              stationIdx: cand.stationIdx,
              antennaId: cand.antennaId,
            });
          }
        }
      }
    }

    if (cands.length > 0) {
      if (cands.length > 1) {
        cands.sort(
          (a, b) => a.distKm - b.distKm || a.stationIdx - b.stationIdx,
        );
      }
      candidatesByProject[i] = cands;
      pushBackhaulMatchHeap(heap, {
        distKm: cands[0].distKm,
        projectIdx: i,
        stationIdx: cands[0].stationIdx,
        candPos: 0,
      });
    }
  }

  const claimedByOp: Record<UnicoBackhaulMatchableOperatorKey, Set<number>> = {
    movistar: new Set(),
    orange: new Set(),
  };
  const claimedIdsByOp: Record<
    UnicoBackhaulMatchableOperatorKey,
    Set<string>
  > = {
    movistar: new Set(),
    orange: new Set(),
  };
  const resolved = new Uint8Array(nProjects);

  while (heap.length > 0) {
    const node = popBackhaulMatchHeap(heap);
    if (!node) break;
    const { projectIdx, candPos } = node;
    if (resolved[projectIdx] !== 0) continue;

    const p = projects[projectIdx];
    const cands = candidatesByProject[projectIdx];
    if (!cands || candPos >= cands.length || !isUnicoBackhaulMatchableOperatorKey(p.op)) {
      resolved[projectIdx] = 1;
      continue;
    }

    const claimedForOp = claimedByOp[p.op];
    const claimedIdsForOp = claimedIdsByOp[p.op];
    const cand = cands[candPos];
    if (
      claimedForOp.has(cand.stationIdx) ||
      (cand.antennaId !== '' && claimedIdsForOp.has(cand.antennaId))
    ) {
      const nextPos = candPos + 1;
      if (nextPos < cands.length) {
        const nextCand = cands[nextPos];
        pushBackhaulMatchHeap(heap, {
          distKm: nextCand.distKm,
          projectIdx,
          stationIdx: nextCand.stationIdx,
          candPos: nextPos,
        });
      } else {
        resolved[projectIdx] = 1;
      }
      continue;
    }

    resolved[projectIdx] = 1;
    claimedForOp.add(cand.stationIdx);
    if (cand.antennaId !== '') {
      claimedIdsForOp.add(cand.antennaId);
    }
    declaredMasks[projectIdx] = 1;
    declaredProjectIds.add(p.id);
    declaredByOp[p.op] += 1;

    if (cand.antennaId !== '') {
      matchedRealAntennaIdByProjectId.set(p.id, cand.antennaId);
      if (!declaredRealAntennasById.has(cand.antennaId)) {
        declaredRealAntennasById.set(cand.antennaId, {
          projectId: p.id,
          op: p.op,
          empresa: p.empresa,
          distKm: cand.distKm,
          mun: p.mun,
          prov: p.prov,
          ccaa: p.ccaa,
        });
      }
    }
  }

  return {
    declaredProjectIds,
    declaredRealAntennasById,
    matchedRealAntennaIdByProjectId,
    declaredMasks,
    declaredSummary: {
      eligibleTotal,
      declared: declaredByOp.movistar + declaredByOp.orange,
      byOperator: {
        movistar: {
          total: totalsByOp.movistar,
          declared: declaredByOp.movistar,
        },
        orange: {
          total: totalsByOp.orange,
          declared: declaredByOp.orange,
        },
      },
    },
  };
}

const CACHED_BACKHAUL_MATCH_BY_DERIVED = new WeakMap<
  DerivedAntenasStructures,
  WeakMap<UnicoBackhaulDataset, UnicoBackhaulMatchResult>
>();

function getCachedBackhaulDeclaredMatch(
  backhaulDataset: UnicoBackhaulDataset,
  antenasDerived: DerivedAntenasStructures,
): UnicoBackhaulMatchResult {
  let byDataset = CACHED_BACKHAUL_MATCH_BY_DERIVED.get(antenasDerived);
  if (byDataset) {
    const cached = byDataset.get(backhaulDataset);
    if (cached) {
      return cached;
    }
  } else {
    byDataset = new WeakMap<UnicoBackhaulDataset, UnicoBackhaulMatchResult>();
    CACHED_BACKHAUL_MATCH_BY_DERIVED.set(antenasDerived, byDataset);
  }

  const computed = matchUnicoBackhaulDeclaredAntennas(
    backhaulDataset.antenas,
    antenasDerived.dataset.antenas,
    antenasDerived.bandCodeMasks,
    antenasDerived.cartel5gMask,
    antenasDerived.microMask,
  );
  byDataset.set(backhaulDataset, computed);
  return computed;
}

export function getUnicoBackhaulDeclaredMaskFromPersisted(
  dataset: UnicoBackhaulDataset | null | undefined,
  idx: number,
): 0 | 1 {
  if (
    !dataset?.declaredMasks ||
    idx < 0 ||
    idx >= dataset.declaredMasks.length ||
    idx >= dataset.antenas.length
  ) {
    return 0;
  }
  return dataset.declaredMasks[idx] === 1 &&
    isUnicoBackhaulMatchableOperatorKey(dataset.antenas[idx].op)
    ? 1
    : 0;
}

export function computeUnicoBackhaulDeclaredSummaryFromMasks(
  projects: readonly UnicoBackhaulSite[],
  declaredMasks: readonly number[] | null,
): UnicoBackhaulDeclaredSummary {
  const totalsByOp: Record<UnicoBackhaulMatchableOperatorKey, number> = {
    movistar: 0,
    orange: 0,
  };
  const declaredByOp: Record<UnicoBackhaulMatchableOperatorKey, number> = {
    movistar: 0,
    orange: 0,
  };

  for (let i = 0; i < projects.length; i++) {
    const p = projects[i];
    if (!isUnicoBackhaulMatchableOperatorKey(p.op)) continue;
    totalsByOp[p.op] += 1;
    if (declaredMasks && declaredMasks[i] === 1) {
      declaredByOp[p.op] += 1;
    }
  }

  return {
    eligibleTotal: totalsByOp.movistar + totalsByOp.orange,
    declared: declaredByOp.movistar + declaredByOp.orange,
    byOperator: {
      movistar: {
        total: totalsByOp.movistar,
        declared: declaredByOp.movistar,
      },
      orange: {
        total: totalsByOp.orange,
        declared: declaredByOp.orange,
      },
    },
  };
}

export interface UnicoBackhaulSimpleFilterOptions {
  selectedProvinces: ReadonlySet<string>;
  selectedComunidades: ReadonlySet<string>;
}

export function computeUnicoBackhaulSimpleSummary(
  sites: readonly UnicoBackhaulSite[],
  declaredMasks: readonly number[] | null,
  filters: UnicoBackhaulSimpleFilterOptions,
): UnicoBackhaulSimpleSummary {
  const restrictProvs = filters.selectedProvinces.size > 0;
  const restrictCcaas = filters.selectedComunidades.size > 0;

  const totalsByOp: Record<UnicoBackhaulOperatorKey, number> = {
    lyntia: 0,
    avatel: 0,
    adamo: 0,
    movistar: 0,
    gurbtec: 0,
    orange: 0,
    tradia: 0,
  };
  const declaredByOp: Record<UnicoBackhaulMatchableOperatorKey, number> = {
    movistar: 0,
    orange: 0,
  };

  let totalSites = 0;
  let eligibleTotal = 0;
  let totalDeclared = 0;

  for (let i = 0; i < sites.length; i++) {
    const s = sites[i];
    if (restrictProvs && !filters.selectedProvinces.has(s.prov)) continue;
    if (restrictCcaas && !filters.selectedComunidades.has(s.ccaa)) continue;

    totalSites += 1;
    totalsByOp[s.op] += 1;

    if (isUnicoBackhaulMatchableOperatorKey(s.op)) {
      eligibleTotal += 1;
      if (declaredMasks && declaredMasks[i] === 1) {
        totalDeclared += 1;
        declaredByOp[s.op] += 1;
      }
    }
  }

  const byOperator = UNICO_BACKHAUL_OPERATOR_ORDER.map((opKey) => {
    const total = totalsByOp[opKey];
    return {
      key: opKey,
      meta: UNICO_BACKHAUL_OPERATOR_META[opKey],
      total,
      pctOfTotal: totalSites > 0 ? (total / totalSites) * 100 : 0,
    };
  });

  const byMatchableOperator = UNICO_BACKHAUL_MATCHABLE_OPERATORS.map(
    (opKey) => {
      const total = totalsByOp[opKey];
      const declared = declaredByOp[opKey];
      return {
        key: opKey,
        meta: UNICO_BACKHAUL_OPERATOR_META[opKey],
        total,
        declared,
        pctDeclared: total > 0 ? (declared / total) * 100 : 0,
      };
    },
  );

  return {
    totalSites,
    eligibleTotal,
    totalDeclared,
    pctDeclaredGlobal:
      eligibleTotal > 0 ? (totalDeclared / eligibleTotal) * 100 : 0,
    byOperator,
    byMatchableOperator,
  };
}

export async function importUnicoBackhaulJsonDataset(
  options?: DatasetJsonImportOptions,
): Promise<UnicoBackhaulDataset> {
  const baseUrl = import.meta.env.BASE_URL || './';
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const url = `${normalizedBase}data/unico-backhaul.json`;
  if (options?.useBrowserCache && isDatasetCacheAvailable()) {
    return fetchJsonWithMetaCache({
      url,
      expectedVersion: options.expectedVersion ?? null,
      allowOfflineStale: options.allowOfflineStale ?? false,
      parse: parseUnicoBackhaulJson,
      signal: options.signal,
      formatHttpError: (status) =>
        `No se pudo cargar el dataset UNICO 5G Backhaul (HTTP ${status}).`,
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
      `No se pudo cargar el dataset UNICO 5G Backhaul (HTTP ${response.status}).`,
    );
  }
  const raw: unknown = await response.json();
  return parseUnicoBackhaulJson(raw);
}

export function selectEffectiveUnicoBackhaulDeclaredMasks(params: {
  backhaulDataset: UnicoBackhaulDataset | null | undefined;
  persistedMasks: readonly number[] | null;
  antenasDerived:
    | (Pick<DerivedAntenasStructures, 'dataset' | 'bandCodeMasks'> &
        Partial<Pick<DerivedAntenasStructures, 'cartel5gMask' | 'microMask'>>)
    | null;
  isAntenasFetching: boolean;
  precomputedLiveMasks?: readonly number[] | null;
}): readonly number[] | null {
  const {
    backhaulDataset,
    persistedMasks,
    antenasDerived,
    isAntenasFetching,
    precomputedLiveMasks,
  } = params;

  if (!backhaulDataset) {
    return null;
  }

  const validPersistedMasks =
    persistedMasks && persistedMasks.length === backhaulDataset.antenas.length
      ? persistedMasks
      : null;

  if (!antenasDerived) {
    return validPersistedMasks;
  }

  if (
    isAntenasFetching &&
    validPersistedMasks &&
    backhaulDataset.declaredUpdatedAt
  ) {
    const persistedMs = Date.parse(backhaulDataset.declaredUpdatedAt);
    const antenasMs = Date.parse(antenasDerived.dataset.updatedAt);
    if (
      Number.isFinite(persistedMs) &&
      (!Number.isFinite(antenasMs) || persistedMs > antenasMs)
    ) {
      return validPersistedMasks;
    }
  }

  if (
    precomputedLiveMasks &&
    precomputedLiveMasks.length === backhaulDataset.antenas.length
  ) {
    return precomputedLiveMasks;
  }

  return matchUnicoBackhaulDeclaredAntennas(
    backhaulDataset.antenas,
    antenasDerived.dataset.antenas,
    antenasDerived.bandCodeMasks,
    antenasDerived.cartel5gMask,
    antenasDerived.microMask,
  ).declaredMasks;
}

export interface UseUnicoBackhaulDataOptions {
  enabled?: boolean;
  includeRealMatch?: boolean;
}

export function useUnicoBackhaulData(options?: UseUnicoBackhaulDataOptions) {
  const enabled = options?.enabled ?? true;
  const includeRealMatch = options?.includeRealMatch ?? true;
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: UNICO_BACKHAUL_QUERY_KEY,
    queryFn: async ({ signal }) => {
      if (signal?.aborted) {
        throw createDatasetAbortError();
      }
      if (!isDatasetCacheAvailable()) {
        return importUnicoBackhaulJsonDataset({ signal });
      }
      const meta = await resolveDatasetMetaFromQueryClient(
        queryClient,
        'unico-backhaul',
      );
      if (signal?.aborted) {
        throw createDatasetAbortError();
      }
      const expectedVersion = meta
        ? resolveDatasetVersionFromMeta(meta, 'unico-backhaul')
        : null;
      return importUnicoBackhaulJsonDataset({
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

  const hasLoadedOrEnabled = enabled || Boolean(query.data);
  const shouldIncludeRealMatch = includeRealMatch && hasLoadedOrEnabled;

  const {
    derived: rawAntenasDerived,
    isLoading: rawIsAntenasLoading,
    isFetching: rawIsAntenasFetching,
  } = useAntenasData({
    enabled: shouldIncludeRealMatch,
    enableLiveScanPolling: false,
  });

  const antenasDerived = shouldIncludeRealMatch ? rawAntenasDerived : null;
  const isAntenasLoading = shouldIncludeRealMatch ? rawIsAntenasLoading : false;
  const isAntenasFetching = shouldIncludeRealMatch
    ? rawIsAntenasFetching
    : false;

  const persistedMasks = useMemo<readonly number[] | null>(() => {
    const data = query.data;
    if (
      !data?.declaredMasks ||
      data.declaredMasks.length !== data.antenas.length
    ) {
      return null;
    }
    return data.declaredMasks;
  }, [query.data]);

  const liveMatch = useMemo(() => {
    if (!shouldIncludeRealMatch || !query.data || !antenasDerived) {
      return null;
    }
    return getCachedBackhaulDeclaredMatch(query.data, antenasDerived);
  }, [shouldIncludeRealMatch, query.data, antenasDerived]);

  const declaredMasks = useMemo(
    () =>
      selectEffectiveUnicoBackhaulDeclaredMasks({
        backhaulDataset: query.data,
        persistedMasks,
        antenasDerived,
        isAntenasFetching,
        precomputedLiveMasks: liveMatch?.declaredMasks ?? null,
      }),
    [query.data, persistedMasks, antenasDerived, isAntenasFetching, liveMatch],
  );

  const declaredSummary = useMemo<UnicoBackhaulDeclaredSummary | null>(() => {
    if (!query.data) return null;
    if (liveMatch && declaredMasks === liveMatch.declaredMasks) {
      return liveMatch.declaredSummary;
    }
    if (declaredMasks) {
      if (
        declaredMasks === persistedMasks &&
        query.data.declaredSummary
      ) {
        return query.data.declaredSummary;
      }
      return computeUnicoBackhaulDeclaredSummaryFromMasks(
        query.data.antenas,
        declaredMasks,
      );
    }
    return query.data.declaredSummary ?? null;
  }, [query.data, liveMatch, declaredMasks, persistedMasks]);

  const declaredProjectIds = useMemo<ReadonlySet<string>>(() => {
    if (liveMatch && declaredMasks === liveMatch.declaredMasks) {
      return liveMatch.declaredProjectIds;
    }
    if (!query.data || !declaredMasks) {
      return EMPTY_DECLARED_PROJECT_IDS;
    }
    const ids = new Set<string>();
    for (let i = 0; i < query.data.antenas.length; i++) {
      if (declaredMasks[i] === 1) {
        ids.add(query.data.antenas[i].id);
      }
    }
    return ids;
  }, [query.data, liveMatch, declaredMasks]);

  const declaredRealAntennasById =
    liveMatch?.declaredRealAntennasById ?? EMPTY_DECLARED_REAL_ANTENNAS;
  const matchedRealAntennaIdByProjectId =
    liveMatch?.matchedRealAntennaIdByProjectId ??
    EMPTY_MATCHED_ANTENNA_ID_BY_PROJECT;

  const isMatching =
    shouldIncludeRealMatch && (isAntenasLoading || isAntenasFetching);

  return {
    dataset: query.data ?? null,
    declaredMasks,
    declaredSummary,
    declaredProjectIds,
    declaredRealAntennasById,
    matchedRealAntennaIdByProjectId,
    isDeclaredReady: declaredMasks !== null,
    isAntenasLoading,
    isMatching,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
  };
}
