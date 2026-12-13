import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isXferaLegalEntity, type AntennaRecord } from '../types/antena';
import {
  RMR_OPERATOR_ORDER,
  UNICO_OPERATOR_META,
  type RedesMuyRuralesAntennaRecord,
  type RedesMuyRuralesDataset,
  type RedesMuyRuralesDeclaredMatchedEntry,
  type RedesMuyRuralesDeclaredMatchResult,
  type RedesMuyRuralesDeclaredRealAntennaMatch,
  type RedesMuyRuralesDeclaredSummary,
  type RedesMuyRuralesEntityBreakdown,
  type RedesMuyRuralesOperatorDatasetSummary,
  type RedesMuyRuralesOperatorKey,
  type UnicoDeclaredBandFilter,
  type UnicoDeclaredOperatorSummary,
  type UnicoSimpleSummary,
} from '../types/redesMuyRurales5g';
import type { UnicoDeclaredRealAntennaMatch } from '../types/unico5g';
import {
  createDatasetAbortError,
  fetchJsonWithMetaCache,
  isDatasetCacheAvailable,
  resolveDatasetVersionFromMeta,
  type DatasetJsonImportOptions,
} from '../utils/datasetCache';
import { normalizeSearchText } from '../utils/export';
import { haversineDistanceKm } from '../utils/geo';
import { hasEligible5gDeclarationInYearRange } from '../utils/rfBands';
import {
  computeAntennaRfBandMaskRaw,
  isCartel5gAntenna,
  isCartel5gBandMask,
  isMicroAntenna,
  isMicroBandMask,
  useAntenasData,
  type DerivedAntenasStructures,
} from './useAntenasData';
import {
  isBrowserOffline,
  resolveDatasetMetaFromQueryClient,
} from './useDatasetMeta';
import {
  UNICO_DECLARED_ANY_MASK,
  UNICO_MAX_MATCH_DISTANCE_KM,
  UNICO_PREFERRED_BAND_MASK,
  bandFilterToMask,
} from './useUnico5gData';

const VALID_RMR_OPERATORS = new Set<string>(RMR_OPERATOR_ORDER);

/** Rango de años de declaración elegible (inclusive) para al menos una banda 5G en 5G Redes Muy Rurales */
export const RMR_ELIGIBLE_5G_MIN_YEAR = 2026;
export const RMR_ELIGIBLE_5G_MAX_YEAR = 2029;

export function isRedesMuyRuralesOperatorKey(
  value: unknown,
): value is RedesMuyRuralesOperatorKey {
  return typeof value === 'string' && VALID_RMR_OPERATORS.has(value);
}

function inferRmrOperatorFromCompany(
  raw: string,
): RedesMuyRuralesOperatorKey | null {
  const norm = normalizeSearchText(raw).toUpperCase();
  if (
    norm.includes('ORANGE') ||
    norm.includes('MASORANGE') ||
    norm.includes('XFERA') ||
    norm.includes('MASMOVIL') ||
    norm.includes('AVATEL')
  ) {
    return 'orange';
  }
  if (norm.includes('TELEFONICA') || norm.includes('MOVISTAR')) {
    return 'movistar';
  }
  return null;
}

function resolveParsedRmrOperator(
  rawOp: unknown,
  empresa: string,
): RedesMuyRuralesOperatorKey | null {
  if (rawOp !== undefined) {
    if (rawOp === 'movistar') {
      return 'movistar';
    }
    if (rawOp === 'orange' || rawOp === 'avatel') {
      return 'orange';
    }
    return null;
  }
  return inferRmrOperatorFromCompany(empresa);
}

function isValidNonNegativeInt(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 0
  );
}

function parseOptionalRmrDeclaredSummary(
  raw: unknown,
): RedesMuyRuralesDeclaredSummary | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const obj = raw as Record<string, unknown>;
  if (
    !isValidNonNegativeInt(obj.total) ||
    !isValidNonNegativeInt(obj.declared) ||
    !obj.byBand ||
    typeof obj.byBand !== 'object' ||
    Array.isArray(obj.byBand) ||
    !obj.byOperator ||
    typeof obj.byOperator !== 'object' ||
    Array.isArray(obj.byOperator)
  ) {
    return undefined;
  }

  const rawByBand = obj.byBand as Record<string, unknown>;
  if (
    !isValidNonNegativeInt(rawByBand.all) ||
    !isValidNonNegativeInt(rawByBand.N78) ||
    !isValidNonNegativeInt(rawByBand.N28) ||
    !isValidNonNegativeInt(rawByBand['N28+'])
  ) {
    return undefined;
  }

  const rawByOp = obj.byOperator as Record<string, unknown>;
  const byOperator = {} as Record<
    RedesMuyRuralesOperatorKey,
    UnicoDeclaredOperatorSummary
  >;
  for (const opKey of RMR_OPERATOR_ORDER) {
    const opRaw = rawByOp[opKey];
    if (!opRaw || typeof opRaw !== 'object' || Array.isArray(opRaw)) {
      return undefined;
    }
    const opObj = opRaw as Record<string, unknown>;
    if (
      !isValidNonNegativeInt(opObj.total) ||
      !isValidNonNegativeInt(opObj.declared) ||
      !isValidNonNegativeInt(opObj.N78) ||
      !isValidNonNegativeInt(opObj.N28) ||
      !isValidNonNegativeInt(opObj['N28+'])
    ) {
      return undefined;
    }
    byOperator[opKey] = {
      total: opObj.total,
      declared: opObj.declared,
      N78: opObj.N78,
      N28: opObj.N28,
      'N28+': opObj['N28+'],
    };
  }

  return {
    total: obj.total,
    declared: obj.declared,
    byBand: {
      all: rawByBand.all,
      N78: rawByBand.N78,
      N28: rawByBand.N28,
      'N28+': rawByBand['N28+'],
    },
    byOperator,
  };
}

export function parseCustomRedesMuyRurales5gJson(
  raw: unknown,
): RedesMuyRuralesDataset {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(
      'El dataset 5G Redes Muy Rurales no es un objeto JSON válido.',
    );
  }

  const obj = raw as Record<string, unknown>;
  if (
    obj.type === 'FeatureCollection' ||
    obj.type === 'Feature' ||
    Array.isArray(obj.features)
  ) {
    throw new Error(
      'Formato GeoJSON no permitido en redes-muy-rurales-5g.json.',
    );
  }

  if (!Array.isArray(obj.antenas)) {
    throw new Error(
      'El campo "antenas" debe ser un array en redes-muy-rurales-5g.json.',
    );
  }

  const rawAntenas = obj.antenas as unknown[];
  const antenas: RedesMuyRuralesAntennaRecord[] = new Array(rawAntenas.length);

  for (let i = 0; i < rawAntenas.length; i++) {
    const item = rawAntenas[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(
        `Registro 5G Redes Muy Rurales inválido en posición ${i}.`,
      );
    }
    const rec = item as Record<string, unknown>;
    if (rec.type === 'Feature' || rec.geometry !== undefined) {
      throw new Error(`Fila GeoJSON no permitida en posición ${i}.`);
    }
    if (
      'emplazamiento' in rec ||
      'codigoEmplazamiento' in rec ||
      'idPropietario' in rec
    ) {
      throw new Error(
        `Campos prohibidos (código de emplazamiento / id de propietario) detectados en fila ${i}.`,
      );
    }

    const empresa = typeof rec.empresa === 'string' ? rec.empresa.trim() : '';
    const op = resolveParsedRmrOperator(rec.op, empresa);
    if (!op) {
      throw new Error(
        `Operadora inválida (${String(rec.op)}) en posición ${i}. Solo se admiten Telefónica ('movistar') y Orange ('orange').`,
      );
    }

    const validLatInput =
      typeof rec.lat === 'number' ||
      (typeof rec.lat === 'string' && rec.lat.trim().length > 0);
    const validLonInput =
      typeof rec.lon === 'number' ||
      (typeof rec.lon === 'string' && rec.lon.trim().length > 0);
    const lat = validLatInput ? Number(rec.lat) : Number.NaN;
    const lon = validLonInput ? Number(rec.lon) : Number.NaN;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      throw new Error(`Coordenadas inválidas en posición ${i}.`);
    }

    const ccaa = typeof rec.ccaa === 'string' ? rec.ccaa.trim() : '';
    const prov = typeof rec.prov === 'string' ? rec.prov.trim() : '';
    const mun = typeof rec.mun === 'string' ? rec.mun.trim() : '';
    if (!ccaa || !prov || !mun) {
      throw new Error(`Territorio incompleto en posición ${i}.`);
    }

    antenas[i] = {
      id:
        typeof rec.id === 'string' && rec.id.trim().length > 0
          ? rec.id.trim()
          : `rmr-${i + 1}`,
      op,
      empresa,
      ccaa,
      prov,
      mun,
      lat,
      lon,
    };
  }

  const operators = {} as Record<
    RedesMuyRuralesOperatorKey,
    RedesMuyRuralesOperatorDatasetSummary
  >;
  for (const opKey of RMR_OPERATOR_ORDER) {
    const opItems = antenas.filter((a) => a.op === opKey);
    const byEnt = new Map<string, number>();
    for (const a of opItems) {
      byEnt.set(a.empresa, (byEnt.get(a.empresa) ?? 0) + 1);
    }
    const entities: RedesMuyRuralesEntityBreakdown[] = Array.from(
      byEnt.entries(),
    )
      .sort((a, b) => a[0].localeCompare(b[0], 'es'))
      .map(([empresa, total]) => ({ empresa, total }));

    operators[opKey] = {
      key: opKey,
      label: UNICO_OPERATOR_META[opKey].name,
      total: opItems.length,
      entities,
    };
  }

  const declaredUpdatedAt =
    typeof obj.declaredUpdatedAt === 'string' &&
    obj.declaredUpdatedAt.trim().length > 0
      ? obj.declaredUpdatedAt.trim()
      : undefined;

  let declaredMasks: number[] | undefined;
  if (
    Array.isArray(obj.declaredMasks) &&
    obj.declaredMasks.length === antenas.length
  ) {
    const rawMasks = obj.declaredMasks as unknown[];
    const parsedMasks: number[] = new Array(rawMasks.length);
    let masksValid = true;
    for (let i = 0; i < rawMasks.length; i++) {
      const value = rawMasks[i];
      if (!isValidNonNegativeInt(value)) {
        masksValid = false;
        break;
      }
      parsedMasks[i] = value & UNICO_DECLARED_ANY_MASK;
    }
    if (masksValid) {
      declaredMasks = parsedMasks;
    }
  }

  const declaredSummary = parseOptionalRmrDeclaredSummary(obj.declaredSummary);

  return {
    updatedAt:
      typeof obj.updatedAt === 'string'
        ? obj.updatedAt
        : new Date().toISOString(),
    ...(declaredUpdatedAt !== undefined ? { declaredUpdatedAt } : {}),
    total: antenas.length,
    operators,
    antenas,
    ...(declaredMasks !== undefined ? { declaredMasks } : {}),
    ...(declaredSummary !== undefined ? { declaredSummary } : {}),
  };
}

export { validateRedesMuyRurales5gSearch } from '../utils/routeSearchValidators';

const GRID_CELL_DEG = 0.02; // ~2.22 km lat, ~1.61 km lon a 44°N (> 1.2 km en toda España)

const EMPTY_RMR_DECLARED_REAL_ANTENNAS: ReadonlyMap<
  string,
  RedesMuyRuralesDeclaredRealAntennaMatch
> = new Map();

const NO_EXCLUDED_UNICO_SENTINEL: ReadonlyMap<
  string,
  UnicoDeclaredRealAntennaMatch
> = new Map();

interface IndexedRealStation {
  stationIdx: number;
  antennaId: string;
  lat: number;
  lon: number;
  declaredBits: number;
  priorityTier: 0 | 1;
}

interface RmrCandidateStation {
  priorityTier: 0 | 1;
  distKm: number;
  stationIdx: number;
  antennaId: string;
  declaredBits: number;
}

interface RmrMatchHeapNode {
  priorityTier: 0 | 1;
  distKm: number;
  rmrIdx: number;
  candPos: number;
}

function isRmrHeapNodeLess(a: RmrMatchHeapNode, b: RmrMatchHeapNode): boolean {
  if (a.priorityTier !== b.priorityTier) return a.priorityTier < b.priorityTier;
  if (a.distKm !== b.distKm) return a.distKm < b.distKm;
  if (a.rmrIdx !== b.rmrIdx) return a.rmrIdx < b.rmrIdx;
  return a.candPos < b.candPos;
}

function pushRmrMatchHeap(
  heap: RmrMatchHeapNode[],
  node: RmrMatchHeapNode,
): void {
  heap.push(node);
  let idx = heap.length - 1;
  while (idx > 0) {
    const parent = (idx - 1) >> 1;
    if (!isRmrHeapNodeLess(heap[idx], heap[parent])) break;
    const tmp = heap[parent];
    heap[parent] = heap[idx];
    heap[idx] = tmp;
    idx = parent;
  }
}

function popRmrMatchHeap(
  heap: RmrMatchHeapNode[],
): RmrMatchHeapNode | undefined {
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
      if (left < len && isRmrHeapNodeLess(heap[left], heap[smallest])) {
        smallest = left;
      }
      if (right < len && isRmrHeapNodeLess(heap[right], heap[smallest])) {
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

function resolveRealStationRmrOp(
  ant: AntennaRecord,
): RedesMuyRuralesOperatorKey | null {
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
 * Emparejamiento 1-a-1 por operadora entre coordenadas oficiales de 5G Redes Muy Rurales
 * y antenas reales con paridad exacta respecto a `matchUnicoDeclaredAntennas`:
 * - Radio máximo `<= 1.200 m` (`1,2 km`), exigiendo al menos una concesión de banda 5G elegible
 *   (`N28`, `N28+` o `N78`) declarada entre 2026 y 2029 según `ref` (conservando todas sus bandas
 *   5G activas) y excluyendo "Carteles 5G" de Telefónica y antenas "Micro".
 * - Prioridad de banda: `N78` o `N28+` (nivel 0) > solo `N28` (nivel 1), resuelto por
 *   distancia mínima global creciente (min-heap).
 * - Exclusión entre programas: si se proporciona `excludedUnicoById`, toda antena real
 *   ya reclamada por UNICO 5G para la misma operadora queda excluida para evitar que una
 *   misma estación real sea declarada simultáneamente en ambos programas.
 */
export function matchRedesMuyRuralesDeclaredAntennas(
  rmrAntenas: readonly RedesMuyRuralesAntennaRecord[],
  realAntenas: readonly AntennaRecord[],
  realBandMasks?: Uint16Array,
  realCartel5gMask?: Uint8Array,
  excludedUnicoById?: ReadonlyMap<string, UnicoDeclaredRealAntennaMatch>,
  realMicroMask?: Uint8Array,
): RedesMuyRuralesDeclaredMatchResult {
  const nRmr = rmrAntenas.length;
  const declaredMasks = new Uint16Array(nRmr);
  const declaredRealAntennasById = new Map<
    string,
    RedesMuyRuralesDeclaredRealAntennaMatch
  >();
  if (nRmr === 0 || realAntenas.length === 0) {
    return {
      declaredMasks,
      declaredRealAntennasById,
    };
  }

  const spatialBuckets: Record<
    RedesMuyRuralesOperatorKey,
    Map<number, IndexedRealStation[]>
  > = {
    movistar: new Map(),
    orange: new Map(),
  };

  for (let i = 0; i < realAntenas.length; i++) {
    const ant = realAntenas[i];
    const targetOp = resolveRealStationRmrOp(ant);
    if (!targetOp) continue;
    if (!Number.isFinite(ant.lat) || !Number.isFinite(ant.lon)) continue;

    const antennaId = typeof ant.id === 'string' ? ant.id : '';
    if (excludedUnicoById && antennaId !== '') {
      const excluded = excludedUnicoById.get(antennaId);
      if (excluded && excluded.op === targetOp) {
        continue;
      }
    }

    const hasPrecomputedBandMask =
      realBandMasks !== undefined && i < realBandMasks.length;
    const rawMask = hasPrecomputedBandMask
      ? realBandMasks[i]
      : computeAntennaRfBandMaskRaw(ant);
    const declaredBits = rawMask & UNICO_DECLARED_ANY_MASK;
    if (declaredBits === 0) continue;

    if (targetOp === 'movistar') {
      const isCartel5g =
        realCartel5gMask !== undefined && i < realCartel5gMask.length
          ? realCartel5gMask[i] === 1
          : hasPrecomputedBandMask
            ? isCartel5gBandMask(rawMask) && isCartel5gAntenna(ant)
            : isCartel5gBandMask(rawMask);
      if (isCartel5g) continue;
    }

    const isMicro =
      realMicroMask !== undefined && i < realMicroMask.length
        ? realMicroMask[i] === 1
        : hasPrecomputedBandMask
          ? isMicroBandMask(rawMask) && isMicroAntenna(ant)
          : isMicroAntenna(ant, rawMask);
    if (isMicro) continue;

    if (
      !hasEligible5gDeclarationInYearRange(
        ant,
        RMR_ELIGIBLE_5G_MIN_YEAR,
        RMR_ELIGIBLE_5G_MAX_YEAR,
      )
    ) {
      continue;
    }

    const priorityTier: 0 | 1 =
      (declaredBits & UNICO_PREFERRED_BAND_MASK) !== 0 ? 0 : 1;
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
      antennaId,
      lat: ant.lat,
      lon: ant.lon,
      declaredBits,
      priorityTier,
    });
  }

  const candidatesByRmr: Array<RmrCandidateStation[] | null> = new Array(
    nRmr,
  ).fill(null);
  const heap: RmrMatchHeapNode[] = [];

  for (let i = 0; i < nRmr; i++) {
    const r = rmrAntenas[i];
    if (!Number.isFinite(r.lat) || !Number.isFinite(r.lon)) continue;
    if (!isRedesMuyRuralesOperatorKey(r.op)) continue;
    const mapForOp = spatialBuckets[r.op];

    const gx = Math.floor(r.lat / GRID_CELL_DEG);
    const gy = Math.floor(r.lon / GRID_CELL_DEG);
    const cands: RmrCandidateStation[] = [];

    for (let dx = -1; dx <= 1; dx++) {
      const rowBase = (gx + dx + 10000) * 100000;
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = mapForOp.get(rowBase + (gy + dy + 20000));
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const cand = bucket[k];
          const distKm = haversineDistanceKm(r.lat, r.lon, cand.lat, cand.lon);
          if (distKm <= UNICO_MAX_MATCH_DISTANCE_KM) {
            cands.push({
              priorityTier: cand.priorityTier,
              distKm,
              stationIdx: cand.stationIdx,
              antennaId: cand.antennaId,
              declaredBits: cand.declaredBits,
            });
          }
        }
      }
    }

    if (cands.length > 0) {
      if (cands.length > 1) {
        cands.sort(
          (a, b) =>
            a.priorityTier - b.priorityTier ||
            a.distKm - b.distKm ||
            a.stationIdx - b.stationIdx,
        );
      }
      candidatesByRmr[i] = cands;
      pushRmrMatchHeap(heap, {
        priorityTier: cands[0].priorityTier,
        distKm: cands[0].distKm,
        rmrIdx: i,
        candPos: 0,
      });
    }
  }

  const claimedByOp: Record<RedesMuyRuralesOperatorKey, Set<number>> = {
    movistar: new Set(),
    orange: new Set(),
  };
  const claimedIdsByOp: Record<RedesMuyRuralesOperatorKey, Set<string>> = {
    movistar: new Set(),
    orange: new Set(),
  };
  const resolved = new Uint8Array(nRmr);

  while (heap.length > 0) {
    const node = popRmrMatchHeap(heap);
    if (!node) break;
    const { rmrIdx, candPos } = node;
    if (resolved[rmrIdx] !== 0) continue;

    const r = rmrAntenas[rmrIdx];
    const cands = candidatesByRmr[rmrIdx];
    if (!cands || candPos >= cands.length || !isRedesMuyRuralesOperatorKey(r.op)) {
      resolved[rmrIdx] = 1;
      continue;
    }

    const claimedForOp = claimedByOp[r.op];
    const claimedIdsForOp = claimedIdsByOp[r.op];
    const cand = cands[candPos];
    if (
      cand.declaredBits === 0 ||
      claimedForOp.has(cand.stationIdx) ||
      (cand.antennaId !== '' && claimedIdsForOp.has(cand.antennaId))
    ) {
      const nextPos = candPos + 1;
      if (nextPos < cands.length) {
        const nextCand = cands[nextPos];
        pushRmrMatchHeap(heap, {
          priorityTier: nextCand.priorityTier,
          distKm: nextCand.distKm,
          rmrIdx,
          candPos: nextPos,
        });
      } else {
        resolved[rmrIdx] = 1;
      }
      continue;
    }

    resolved[rmrIdx] = 1;
    claimedForOp.add(cand.stationIdx);
    if (cand.antennaId !== '') {
      claimedIdsForOp.add(cand.antennaId);
    }
    declaredMasks[rmrIdx] = cand.declaredBits;

    const matchedEntry: RedesMuyRuralesDeclaredMatchedEntry = {
      rmrId: r.id,
      op: r.op,
      empresa: r.empresa,
      mun: r.mun,
      prov: r.prov,
      lat: r.lat,
      lon: r.lon,
      distanceKm: cand.distKm,
    };

    if (
      cand.antennaId !== '' &&
      !declaredRealAntennasById.has(cand.antennaId)
    ) {
      declaredRealAntennasById.set(cand.antennaId, {
        antennaId: cand.antennaId,
        op: r.op,
        declaredBits: cand.declaredBits,
        minDistanceKm: cand.distKm,
        entries: [matchedEntry],
      });
    }
  }

  return {
    declaredMasks,
    declaredRealAntennasById,
  };
}

export function matchRedesMuyRuralesDeclaredAntennasMasks(
  rmrAntenas: readonly RedesMuyRuralesAntennaRecord[],
  realAntenas: readonly AntennaRecord[],
  realBandMasks?: Uint16Array,
  realCartel5gMask?: Uint8Array,
  excludedUnicoById?: ReadonlyMap<string, UnicoDeclaredRealAntennaMatch>,
  realMicroMask?: Uint8Array,
): Uint16Array {
  return matchRedesMuyRuralesDeclaredAntennas(
    rmrAntenas,
    realAntenas,
    realBandMasks,
    realCartel5gMask,
    excludedUnicoById,
    realMicroMask,
  ).declaredMasks;
}

const CACHED_RMR_MATCH_BY_DERIVED = new WeakMap<
  DerivedAntenasStructures,
  WeakMap<
    RedesMuyRuralesDataset,
    WeakMap<
      ReadonlyMap<string, UnicoDeclaredRealAntennaMatch>,
      RedesMuyRuralesDeclaredMatchResult
    >
  >
>();

function getCachedRmrDeclaredMatch(
  rmrDataset: RedesMuyRuralesDataset,
  antenasDerived: DerivedAntenasStructures,
  excludedUnicoById?: ReadonlyMap<string, UnicoDeclaredRealAntennaMatch>,
): RedesMuyRuralesDeclaredMatchResult {
  const excludedKey =
    excludedUnicoById && excludedUnicoById.size > 0
      ? excludedUnicoById
      : NO_EXCLUDED_UNICO_SENTINEL;

  let byRmr = CACHED_RMR_MATCH_BY_DERIVED.get(antenasDerived);
  if (!byRmr) {
    byRmr = new WeakMap();
    CACHED_RMR_MATCH_BY_DERIVED.set(antenasDerived, byRmr);
  }

  let byExcluded = byRmr.get(rmrDataset);
  if (!byExcluded) {
    byExcluded = new WeakMap();
    byRmr.set(rmrDataset, byExcluded);
  }

  const cached = byExcluded.get(excludedKey);
  if (cached) {
    return cached;
  }

  const computed = matchRedesMuyRuralesDeclaredAntennas(
    rmrDataset.antenas,
    antenasDerived.dataset.antenas,
    antenasDerived.bandCodeMasks,
    antenasDerived.cartel5gMask,
    excludedKey === NO_EXCLUDED_UNICO_SENTINEL ? undefined : excludedKey,
    antenasDerived.microMask,
  );
  byExcluded.set(excludedKey, computed);
  return computed;
}

export interface RedesMuyRuralesSimpleFilterOptions {
  selectedProvinces: ReadonlySet<string>;
  selectedComunidades: ReadonlySet<string>;
  bandFilter: UnicoDeclaredBandFilter;
}

export function computeRedesMuyRuralesSimpleSummary(
  rmrAntenas: readonly RedesMuyRuralesAntennaRecord[],
  declaredMasks: Uint16Array | null,
  filters: RedesMuyRuralesSimpleFilterOptions,
): UnicoSimpleSummary {
  const restrictProvs = filters.selectedProvinces.size > 0;
  const restrictCcaas = filters.selectedComunidades.size > 0;
  const targetBandMask = bandFilterToMask(filters.bandFilter);

  const totalsByOp: Record<RedesMuyRuralesOperatorKey, number> = {
    movistar: 0,
    orange: 0,
  };
  const declaredByOp: Record<RedesMuyRuralesOperatorKey, number> = {
    movistar: 0,
    orange: 0,
  };

  let totalAntennas = 0;
  let totalDeclared = 0;

  for (let i = 0; i < rmrAntenas.length; i++) {
    const a = rmrAntenas[i];
    if (restrictProvs && !filters.selectedProvinces.has(a.prov)) continue;
    if (restrictCcaas && !filters.selectedComunidades.has(a.ccaa)) continue;

    totalAntennas += 1;
    totalsByOp[a.op] += 1;

    if (declaredMasks && (declaredMasks[i] & targetBandMask) !== 0) {
      totalDeclared += 1;
      declaredByOp[a.op] += 1;
    }
  }

  const byOperator = RMR_OPERATOR_ORDER.map((opKey) => {
    const total = totalsByOp[opKey];
    const declared = declaredByOp[opKey];
    return {
      key: opKey,
      meta: UNICO_OPERATOR_META[opKey],
      total,
      pctOfTotal: totalAntennas > 0 ? (total / totalAntennas) * 100 : 0,
      declared,
      pctDeclared: total > 0 ? (declared / total) * 100 : 0,
    };
  });

  return {
    totalAntennas,
    totalDeclared,
    pctDeclaredGlobal:
      totalAntennas > 0 ? (totalDeclared / totalAntennas) * 100 : 0,
    byOperator,
  };
}

export const REDES_MUY_RURALES_5G_QUERY_KEY = [
  'redes-muy-rurales-5g-dataset',
] as const;

export async function importRedesMuyRurales5gJsonDataset(
  options?: DatasetJsonImportOptions,
): Promise<RedesMuyRuralesDataset> {
  const baseUrl = import.meta.env.BASE_URL || './';
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const url = `${normalizedBase}data/redes-muy-rurales-5g.json`;
  if (options?.useBrowserCache && isDatasetCacheAvailable()) {
    return fetchJsonWithMetaCache({
      url,
      expectedVersion: options.expectedVersion ?? null,
      allowOfflineStale: options.allowOfflineStale ?? false,
      parse: parseCustomRedesMuyRurales5gJson,
      signal: options.signal,
      formatHttpError: (status) =>
        `No se pudo cargar el dataset 5G Redes Muy Rurales (HTTP ${status}).`,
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
      `No se pudo cargar el dataset 5G Redes Muy Rurales (HTTP ${response.status}).`,
    );
  }
  const raw: unknown = await response.json();
  return parseCustomRedesMuyRurales5gJson(raw);
}

export function selectEffectiveRedesMuyRuralesDeclaredMasks(params: {
  rmrDataset: RedesMuyRuralesDataset | null | undefined;
  persistedMasks: Uint16Array | null;
  antenasDerived:
    | (Pick<DerivedAntenasStructures, 'dataset' | 'bandCodeMasks'> &
        Partial<Pick<DerivedAntenasStructures, 'cartel5gMask' | 'microMask'>>)
    | null;
  isAntenasFetching: boolean;
  precomputedLiveMasks?: Uint16Array | null;
  excludedUnicoById?: ReadonlyMap<string, UnicoDeclaredRealAntennaMatch>;
}): Uint16Array | null {
  const {
    rmrDataset,
    persistedMasks,
    antenasDerived,
    isAntenasFetching,
    precomputedLiveMasks,
    excludedUnicoById,
  } = params;

  if (!rmrDataset) {
    return null;
  }

  const validPersistedMasks =
    persistedMasks && persistedMasks.length === rmrDataset.antenas.length
      ? persistedMasks
      : null;

  if (!antenasDerived) {
    return validPersistedMasks;
  }

  if (
    isAntenasFetching &&
    validPersistedMasks &&
    rmrDataset.declaredUpdatedAt
  ) {
    const persistedMs = Date.parse(rmrDataset.declaredUpdatedAt);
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
    precomputedLiveMasks.length === rmrDataset.antenas.length
  ) {
    return precomputedLiveMasks;
  }

  return matchRedesMuyRuralesDeclaredAntennasMasks(
    rmrDataset.antenas,
    antenasDerived.dataset.antenas,
    antenasDerived.bandCodeMasks,
    antenasDerived.cartel5gMask,
    excludedUnicoById,
    antenasDerived.microMask,
  );
}

export interface UseRedesMuyRurales5gDataOptions {
  enabled?: boolean;
  includeRealMatch?: boolean;
  excludedUnicoById?: ReadonlyMap<string, UnicoDeclaredRealAntennaMatch>;
}

export function useRedesMuyRurales5gData(
  options?: UseRedesMuyRurales5gDataOptions,
) {
  const enabled = options?.enabled ?? true;
  const includeRealMatch = options?.includeRealMatch ?? true;
  const excludedUnicoById = options?.excludedUnicoById;
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: REDES_MUY_RURALES_5G_QUERY_KEY,
    queryFn: async ({ signal }) => {
      if (signal?.aborted) {
        throw createDatasetAbortError();
      }
      if (!isDatasetCacheAvailable()) {
        return importRedesMuyRurales5gJsonDataset({ signal });
      }
      const meta = await resolveDatasetMetaFromQueryClient(
        queryClient,
        'redesMuyRurales5g',
      );
      if (signal?.aborted) {
        throw createDatasetAbortError();
      }
      const expectedVersion = meta
        ? resolveDatasetVersionFromMeta(meta, 'redesMuyRurales5g')
        : null;
      return importRedesMuyRurales5gJsonDataset({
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

  const persistedMasks = useMemo(() => {
    const data = query.data;
    if (
      !data?.declaredMasks ||
      data.declaredMasks.length !== data.antenas.length
    ) {
      return null;
    }
    const masks = new Uint16Array(data.declaredMasks.length);
    for (let i = 0; i < data.declaredMasks.length; i++) {
      masks[i] = data.declaredMasks[i] & UNICO_DECLARED_ANY_MASK;
    }
    return masks;
  }, [query.data]);

  const liveMatch = useMemo(() => {
    if (!shouldIncludeRealMatch || !query.data || !antenasDerived) {
      return null;
    }
    return getCachedRmrDeclaredMatch(
      query.data,
      antenasDerived,
      excludedUnicoById,
    );
  }, [shouldIncludeRealMatch, query.data, antenasDerived, excludedUnicoById]);

  const declaredMasks = useMemo(
    () =>
      selectEffectiveRedesMuyRuralesDeclaredMasks({
        rmrDataset: query.data,
        persistedMasks,
        antenasDerived,
        isAntenasFetching,
        precomputedLiveMasks: liveMatch?.declaredMasks ?? null,
        excludedUnicoById,
      }),
    [
      query.data,
      persistedMasks,
      antenasDerived,
      isAntenasFetching,
      liveMatch,
      excludedUnicoById,
    ],
  );

  const declaredRealAntennasById =
    liveMatch?.declaredRealAntennasById ?? EMPTY_RMR_DECLARED_REAL_ANTENNAS;

  return {
    dataset: query.data ?? null,
    declaredMasks,
    declaredRealAntennasById,
    isDeclaredReady: declaredMasks !== null,
    isAntenasLoading,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
  };
}
