import type { Feature, Polygon } from 'geojson';
import {
  OPERATOR_ORDER,
  buildSameOperatorExactCoordKey,
  buildSameOperatorIdentityKey,
  isXferaLegalEntity,
  normalizeOperatorKeyInput,
  type AntennaRecord,
  type ConcesionBanda,
  type OperatorKey,
} from '../types/antena';
import type { NearestAntennaResult } from '../types/map';
import {
  computeAntennaRfBandMaskRaw,
  hasSubsetExactCoordFusionRisk,
  hydrateAntennaRecordBands,
  isCartel5gAntenna,
  isMicroAntenna,
  isMicroB3G9CandidateAntenna,
  partitionExactCoordSameOperatorGroup,
  resolveCanonicalOperatorKey,
} from './rfBands';

const EARTH_RADIUS_KM = 6371.0088;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * DEG_TO_RAD) *
      Math.cos(lat2 * DEG_TO_RAD) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export function calculateBearingDeg(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;
  const deltaLambda = (lon2 - lon1) * DEG_TO_RAD;
  const y = Math.sin(deltaLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(deltaLambda);
  const theta = Math.atan2(y, x) * RAD_TO_DEG;
  return (theta + 360) % 360;
}

const CARDINAL_DIRS = [
  'N',
  'NNE',
  'NE',
  'ENE',
  'E',
  'ESE',
  'SE',
  'SSE',
  'S',
  'SSO',
  'SO',
  'OSO',
  'O',
  'ONO',
  'NO',
  'NNO',
] as const;

export function bearingToCardinal(deg: number): string {
  const normalized = ((deg % 360) + 360) % 360;
  const index = Math.round(normalized / 22.5) % 16;
  return `${CARDINAL_DIRS[index]} (${Math.round(normalized)}°)`;
}

export function formatDistance(km: number): string {
  if (km < 1) {
    return `${Math.round(km * 1000)} m`;
  }
  return `${km.toLocaleString('es-ES', {
    minimumFractionDigits: km < 10 ? 2 : 1,
    maximumFractionDigits: km < 10 ? 2 : 1,
  })} km`;
}

export function findNearestAntennas(
  antenas: AntennaRecord[],
  lat: number,
  lon: number,
  limit = 10,
  maxRadiusKm?: number,
): NearestAntennaResult[] {
  const candidates: NearestAntennaResult[] = [];
  const latDegBuffer = maxRadiusKm ? maxRadiusKm / 110.5 : Infinity;

  for (let i = 0; i < antenas.length; i++) {
    const ant = antenas[i];
    if (maxRadiusKm && Math.abs(ant.lat - lat) > latDegBuffer) {
      continue;
    }
    const distanceKm = haversineDistanceKm(lat, lon, ant.lat, ant.lon);
    if (maxRadiusKm !== undefined && distanceKm > maxRadiusKm) {
      continue;
    }
    const bearingDeg = calculateBearingDeg(lat, lon, ant.lat, ant.lon);
    candidates.push({
      ...ant,
      distanceKm,
      bearingDeg,
      cardinal: bearingToCardinal(bearingDeg),
    });
  }

  candidates.sort((a, b) => a.distanceKm - b.distanceKm);
  return candidates.slice(0, limit);
}

export function createCirclePolygonGeoJSON(
  centerLon: number,
  centerLat: number,
  radiusKm: number,
  steps = 64,
): Feature<Polygon> {
  const coords: [number, number][] = [];
  const distRadians = radiusKm / EARTH_RADIUS_KM;
  const lat1 = centerLat * DEG_TO_RAD;
  const lon1 = centerLon * DEG_TO_RAD;

  for (let i = 0; i <= steps; i++) {
    const bearing = (i / steps) * 2 * Math.PI;
    const lat2 = Math.asin(
      Math.sin(lat1) * Math.cos(distRadians) +
        Math.cos(lat1) * Math.sin(distRadians) * Math.cos(bearing),
    );
    const lon2 =
      lon1 +
      Math.atan2(
        Math.sin(bearing) * Math.sin(distRadians) * Math.cos(lat1),
        Math.cos(distRadians) - Math.sin(lat1) * Math.sin(lat2),
      );
    coords.push([lon2 * RAD_TO_DEG, lat2 * RAD_TO_DEG]);
  }

  return {
    type: 'Feature',
    properties: { radiusKm },
    geometry: {
      type: 'Polygon',
      coordinates: [coords],
    },
  };
}

export interface RegionPreset {
  id: string;
  label: string;
  lon: number;
  lat: number;
  zoom: number;
}

export const SPAIN_REGION_PRESETS: RegionPreset[] = [
  { id: 'peninsula', label: 'Península', lon: -3.7038, lat: 40.2, zoom: 5.5 },
  { id: 'canarias', label: 'Canarias', lon: -15.65, lat: 28.32, zoom: 7.1 },
  { id: 'baleares', label: 'Baleares', lon: 2.95, lat: 39.62, zoom: 7.7 },
  { id: 'ceuta-melilla', label: 'Ceuta y Melilla', lon: -4.15, lat: 35.58, zoom: 7.2 },
  { id: 'madrid', label: 'Madrid', lon: -3.7038, lat: 40.4168, zoom: 11.5 },
  { id: 'barcelona', label: 'Barcelona', lon: 2.1734, lat: 41.3851, zoom: 11.8 },
  { id: 'valencia', label: 'Valencia', lon: -0.3763, lat: 39.4699, zoom: 11.8 },
  { id: 'sevilla', label: 'Sevilla', lon: -5.9845, lat: 37.3891, zoom: 11.8 },
];

export const MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS = 18;
const VODAFONE_DEFENSIVE_FUSION_METERS = 35;

export interface MapSiteEntry {
  /** Identificador único determinista del marcador en el mapa */
  siteId: string;
  /** Latitud WGS84 del marcador (centroide en emplazamientos agrupados) */
  lat: number;
  /** Longitud WGS84 del marcador (centroide en emplazamientos agrupados) */
  lon: number;
  /** `true` cuando agrupa antenas de >= 2 operadores distintos a < 18 m */
  isMultiOperator: boolean;
  /** `true` cuando el marcador corresponde a un "Cartel 5G" de Telefónica (small cell exclusiva N78+B3 o N78+B7) */
  isCartel5g: boolean;
  /** `true` cuando el marcador corresponde a una antena o emplazamiento compartido "Micro" */
  isMicro: boolean;
  /** Operadores integrados ordenados canónicamente según `OPERATOR_ORDER` */
  operators: OperatorKey[];
  /** Estaciones representadas por este marcador ordenadas según `OPERATOR_ORDER` */
  members: AntennaRecord[];
  /** Todos los `id` originales cubiertos por este marcador */
  memberIds: string[];
  /** Estación principal representativa (`members[0]`) */
  primary: AntennaRecord;
  /** Clave de icono para MapLibre (`"multi:..."`, `"micro-multi:..."`, `"cartel5g:movistar"`, `"micro:..."` o `"single:..."`) */
  iconKey: string;
}

export interface ColocatedSiteIndex {
  readonly baseAntenas: readonly AntennaRecord[];
  readonly maxDistanceMeters: number;
  readonly hasSubsetDefensiveFusionRisk: boolean;
  readonly fullSites: readonly MapSiteEntry[];
  readonly baseValidCount: number;
  readonly indexByRecord: ReadonlyMap<AntennaRecord, number>;
  readonly isMicroByBaseIdx: Uint8Array;
  readonly multiCompIdByBaseIdx: Int32Array;
  readonly singleSiteByBaseIdx: readonly (MapSiteEntry | undefined)[];
  readonly multiCompCount: number;
  readonly multiCompSizes: Uint32Array;
  readonly multiCompIsDistinctOpClique: Uint8Array;
  readonly multiCompFullSite: readonly (MapSiteEntry | null)[];
}

const OPERATOR_RANK: Record<OperatorKey, number> = (() => {
  const rankMap = {} as Record<OperatorKey, number>;
  for (let i = 0; i < OPERATOR_ORDER.length; i++) {
    rankMap[OPERATOR_ORDER[i]] = i;
  }
  return rankMap;
})();

const GRID_COL_STRIDE = 4_000_000;

function computeSafeSpatialCellDeg(maxDistanceMeters: number): number {
  // Cubre holgadamente `maxDistanceMeters` en longitud incluso a >= 44° N (`cos(44°) ≈ 0.719 > 0.65`).
  return Math.max(0.0006, maxDistanceMeters / 111320 / 0.65);
}

function clusterConnectedIndicesByDistance(
  records: AntennaRecord[],
  maxDistanceMeters: number,
): number[][] {
  const n = records.length;
  if (n === 0) return [];
  if (n === 1 || maxDistanceMeters <= 0) {
    return records.map((_, idx) => [idx]);
  }

  const cellDeg = computeSafeSpatialCellDeg(maxDistanceMeters);
  const maxDistanceKm = maxDistanceMeters / 1000;
  const maxLatDiffDeg = (maxDistanceMeters / 110_500) * 1.05;

  const parent = new Int32Array(n);
  const ufRank = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    parent[i] = i;
  }

  const find = (x: number): number => {
    let curr = x;
    while (parent[curr] !== curr) {
      parent[curr] = parent[parent[curr]];
      curr = parent[curr];
    }
    return curr;
  };

  const union = (a: number, b: number): void => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA === rootB) return;
    if (ufRank[rootA] < ufRank[rootB]) {
      parent[rootA] = rootB;
    } else if (ufRank[rootA] > ufRank[rootB]) {
      parent[rootB] = rootA;
    } else {
      parent[rootB] = rootA;
      ufRank[rootA]++;
    }
  };

  const grid = new Map<number, number[]>();

  for (let i = 0; i < n; i++) {
    const rec = records[i];
    const row = Math.floor((rec.lat + 90) / cellDeg);
    const col = Math.floor((rec.lon + 180) / cellDeg);

    for (let dRow = -1; dRow <= 1; dRow++) {
      const neighborRowBase = (row + dRow) * GRID_COL_STRIDE;
      for (let dCol = -1; dCol <= 1; dCol++) {
        const bucket = grid.get(neighborRowBase + (col + dCol));
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const j = bucket[k];
          const candidate = records[j];
          if (Math.abs(rec.lat - candidate.lat) > maxLatDiffDeg) {
            continue;
          }
          if (
            haversineDistanceKm(rec.lat, rec.lon, candidate.lat, candidate.lon) <
            maxDistanceKm
          ) {
            union(i, j);
          }
        }
      }
    }

    const ownKey = row * GRID_COL_STRIDE + col;
    const ownBucket = grid.get(ownKey);
    if (ownBucket) {
      ownBucket.push(i);
    } else {
      grid.set(ownKey, [i]);
    }
  }

  const groupsByRoot = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    const list = groupsByRoot.get(root);
    if (list) {
      list.push(i);
    } else {
      groupsByRoot.set(root, [i]);
    }
  }

  return Array.from(groupsByRoot.values());
}

function buildExactCoordKey(lat: number, lon: number): string | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return null;
  }
  const latNorm = lat === 0 ? 0 : lat;
  const lonNorm = lon === 0 ? 0 : lon;
  return `${latNorm}|${lonNorm}`;
}

/**
 * Calcula la máscara efectiva de antenas "Micro" (`Uint8Array` alineada con `records`, 1 = Micro, 0 = no):
 * 1. Clasifica cada estación en Cartel 5G (`isCartel5gAntenna`, ni Micro ni Macro), Micro intrínseca
 *    (`!cartel5g && isMicroAntenna`, incluyendo las 14 máscaras canónicas, 1900–1920 MHz,
 *    `concesiones: []` no-DIGI y `"G9"` en la Comunidad de Madrid), candidata `"B3+G9"`
 *    (`!cartel5g && !intrinsicMicro && isMicroB3G9CandidateAntenna`, no-DIGI) o Macro inicial
 *    (el resto, incluida cualquier estación DIGI no-Cartel, excluyendo Carteles 5G). Registra las
 *    coordenadas exactas finitas `(lat, lon)` (normalizando `-0` a `0`) de todas las Macros iniciales
 *    sin filtrar por operadora.
 * 2. Descalifica como Micro cualquier Micro intrínseca que coincida en coordenadas exactas (`0 m`)
 *    con alguna Macro inicial (pasa a ser Macro, `microMask[i] = 0`, y tampoco puede confirmar
 *    candidatas `"B3+G9"` vecinas).
 * 3. Confirma como Micro cualquier candidata `"B3+G9"` que NO coincida en coordenadas exactas (`0 m`)
 *    con ninguna Macro inicial y tenga al menos una Micro intrínseca superviviente (`microMask[idx] === 1`)
 *    de otra operadora dentro del rango de fusión de círculos (`< maxDistanceMeters`, `18 m` por defecto).
 */
export function computeMicroMaskForAntenas(
  records: readonly AntennaRecord[],
  maxDistanceMeters = MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
  precomputedRawMasks?: Uint16Array | readonly number[],
): Uint8Array {
  const n = records.length;
  const microMask = new Uint8Array(n);
  if (n === 0) {
    return microMask;
  }

  const hasPrecomputedRawMasks =
    precomputedRawMasks !== undefined && precomputedRawMasks.length === n;
  const rawIntrinsicMicroIndices: number[] = [];
  const b3g9CandidateIndices: number[] = [];
  const exactMacroCoords = new Set<string>();

  for (let i = 0; i < n; i++) {
    const rec = records[i];
    const rawMask = hasPrecomputedRawMasks
      ? precomputedRawMasks[i]
      : computeAntennaRfBandMaskRaw(rec);
    if (isCartel5gAntenna(rec, rawMask)) {
      continue;
    }
    if (isMicroAntenna(rec, rawMask)) {
      microMask[i] = 1;
      rawIntrinsicMicroIndices.push(i);
    } else if (isMicroB3G9CandidateAntenna(rec, rawMask)) {
      b3g9CandidateIndices.push(i);
    } else {
      const coordKey = buildExactCoordKey(rec.lat, rec.lon);
      if (coordKey !== null) {
        exactMacroCoords.add(coordKey);
      }
    }
  }

  const hasExactMacroCoords = exactMacroCoords.size > 0;
  let intrinsicMicroIndices: number[];
  if (hasExactMacroCoords && rawIntrinsicMicroIndices.length > 0) {
    intrinsicMicroIndices = [];
    for (let k = 0; k < rawIntrinsicMicroIndices.length; k++) {
      const idx = rawIntrinsicMicroIndices[k];
      const rec = records[idx];
      const coordKey = buildExactCoordKey(rec.lat, rec.lon);
      if (coordKey !== null && exactMacroCoords.has(coordKey)) {
        microMask[idx] = 0;
      } else {
        intrinsicMicroIndices.push(idx);
      }
    }
  } else {
    intrinsicMicroIndices = rawIntrinsicMicroIndices;
  }

  if (
    b3g9CandidateIndices.length === 0 ||
    intrinsicMicroIndices.length === 0 ||
    maxDistanceMeters <= 0
  ) {
    return microMask;
  }

  const cellDeg = computeSafeSpatialCellDeg(maxDistanceMeters);
  const maxDistanceKm = maxDistanceMeters / 1000;
  const maxLatDiffDeg = (maxDistanceMeters / 110_500) * 1.05;
  const grid = new Map<number, number[]>();
  const opByIdx = new Map<number, OperatorKey | ''>();

  for (let k = 0; k < intrinsicMicroIndices.length; k++) {
    const idx = intrinsicMicroIndices[k];
    const rec = records[idx];
    if (!Number.isFinite(rec.lat) || !Number.isFinite(rec.lon)) {
      continue;
    }
    opByIdx.set(idx, resolveCanonicalOperatorKey(rec) || rec.op);
    const row = Math.floor((rec.lat + 90) / cellDeg);
    const col = Math.floor((rec.lon + 180) / cellDeg);
    const key = row * GRID_COL_STRIDE + col;
    const bucket = grid.get(key);
    if (bucket) {
      bucket.push(idx);
    } else {
      grid.set(key, [idx]);
    }
  }

  if (grid.size === 0) {
    return microMask;
  }

  for (let c = 0; c < b3g9CandidateIndices.length; c++) {
    const candIdx = b3g9CandidateIndices[c];
    const cand = records[candIdx];
    const candCoordKey = buildExactCoordKey(cand.lat, cand.lon);
    if (candCoordKey === null) {
      continue;
    }
    if (hasExactMacroCoords && exactMacroCoords.has(candCoordKey)) {
      continue;
    }
    const candOp = resolveCanonicalOperatorKey(cand) || cand.op;
    const row = Math.floor((cand.lat + 90) / cellDeg);
    const col = Math.floor((cand.lon + 180) / cellDeg);
    let confirmed = false;

    for (let dRow = -1; dRow <= 1 && !confirmed; dRow++) {
      const neighborRowBase = (row + dRow) * GRID_COL_STRIDE;
      for (let dCol = -1; dCol <= 1 && !confirmed; dCol++) {
        const bucket = grid.get(neighborRowBase + (col + dCol));
        if (!bucket) continue;
        for (let b = 0; b < bucket.length; b++) {
          const microIdx = bucket[b];
          if (opByIdx.get(microIdx) === candOp) {
            continue;
          }
          const microRec = records[microIdx];
          if (Math.abs(cand.lat - microRec.lat) > maxLatDiffDeg) {
            continue;
          }
          if (
            haversineDistanceKm(
              cand.lat,
              cand.lon,
              microRec.lat,
              microRec.lon,
            ) < maxDistanceKm
          ) {
            confirmed = true;
            break;
          }
        }
      }
    }

    if (confirmed) {
      microMask[candIdx] = 1;
    }
  }

  return microMask;
}

interface CandidateMultiOpEdge {
  u: number;
  v: number;
  distKm: number;
}

/**
 * Agrupa antenas de distintos operadores a `< maxDistanceMeters` (`18 m` por defecto) mediante
 * enlace completo (`complete-linkage`) recorriendo las aristas en orden de distancia ascendente:
 * - Ningún icono compartido puede contener más de 1 estación de la misma operadora
 *   (`(opMask[rootA] & opMask[rootB]) === 0`), impidiendo tanto unir antenas de Telefónica
 *   (`movistar`) entre sí como producir filas duplicadas de una misma operadora.
 * - Para unir dos grupos A y B, todos los miembros de A deben distar `< maxDistanceMeters`
 *   de todos los miembros de B, evitando cadenas transitivas artificiales.
 */
function clusterMultiOperatorSitesByCompleteLinkage(
  records: AntennaRecord[],
  maxDistanceMeters: number,
  precomputedMicroMask?: Uint8Array,
): number[][] {
  const n = records.length;
  if (n === 0) return [];
  if (n === 1 || maxDistanceMeters <= 0) {
    return records.map((_, idx) => [idx]);
  }

  const maxDistanceKm = maxDistanceMeters / 1000;
  const maxLatDiffDeg = (maxDistanceMeters / 110_500) * 1.05;

  // Partición estricta en 3 clases disjuntas para agrupación multi-operador `< 18 m`:
  // 1. "Carteles 5G" de Telefónica: jamás se fusionan con ninguna otra antena (0 aristas).
  // 2. "Micros": solo pueden agruparse entre sí con Micros de otras operadoras (nunca con Macros).
  // 3. Antenas normales (Macros): solo pueden agruparse entre sí con Macros de otras operadoras.
  const isCartel5g = new Uint8Array(n);
  const rawMasks =
    precomputedMicroMask && precomputedMicroMask.length === n
      ? undefined
      : new Uint16Array(n);
  for (let i = 0; i < n; i++) {
    const rec = records[i];
    const rawMask = computeAntennaRfBandMaskRaw(rec);
    if (rawMasks) {
      rawMasks[i] = rawMask;
    }
    if (isCartel5gAntenna(rec, rawMask)) {
      isCartel5g[i] = 1;
    }
  }
  const isMicro =
    precomputedMicroMask && precomputedMicroMask.length === n
      ? precomputedMicroMask
      : computeMicroMaskForAntenas(records, maxDistanceMeters, rawMasks);

  const edges: CandidateMultiOpEdge[] = [];

  if (n <= 16) {
    for (let i = 1; i < n; i++) {
      if (isCartel5g[i] === 1) continue;
      const rec = records[i];
      for (let j = 0; j < i; j++) {
        if (isCartel5g[j] === 1) continue;
        if (isMicro[i] !== isMicro[j]) continue;
        const candidate = records[j];
        // Solo generamos aristas entre operadores distintos; dos antenas del mismo operador
        // jamás se agrupan como miembros separados en esta fase.
        if (rec.op === candidate.op) {
          continue;
        }
        if (Math.abs(rec.lat - candidate.lat) > maxLatDiffDeg) {
          continue;
        }
        const distKm = haversineDistanceKm(
          rec.lat,
          rec.lon,
          candidate.lat,
          candidate.lon,
        );
        if (distKm < maxDistanceKm) {
          edges.push({ u: j, v: i, distKm });
        }
      }
    }
  } else {
    const cellDeg = computeSafeSpatialCellDeg(maxDistanceMeters);
    const grid = new Map<number, number[]>();

    for (let i = 0; i < n; i++) {
      if (isCartel5g[i] === 1) continue;
      const rec = records[i];
      const row = Math.floor((rec.lat + 90) / cellDeg);
      const col = Math.floor((rec.lon + 180) / cellDeg);

      for (let dRow = -1; dRow <= 1; dRow++) {
        const neighborRowBase = (row + dRow) * GRID_COL_STRIDE;
        for (let dCol = -1; dCol <= 1; dCol++) {
          const bucket = grid.get(neighborRowBase + (col + dCol));
          if (!bucket) continue;
          for (let k = 0; k < bucket.length; k++) {
            const j = bucket[k];
            if (isMicro[i] !== isMicro[j]) {
              continue;
            }
            const candidate = records[j];
            // Solo generamos aristas entre operadores distintos; dos antenas del mismo operador
            // (en particular Telefónica/Movistar) jamás se auto-fusionan en esta fase.
            if (rec.op === candidate.op) {
              continue;
            }
            if (Math.abs(rec.lat - candidate.lat) > maxLatDiffDeg) {
              continue;
            }
            const distKm = haversineDistanceKm(
              rec.lat,
              rec.lon,
              candidate.lat,
              candidate.lon,
            );
            if (distKm < maxDistanceKm) {
              edges.push({ u: j, v: i, distKm });
            }
          }
        }
      }

      const ownKey = row * GRID_COL_STRIDE + col;
      const ownBucket = grid.get(ownKey);
      if (ownBucket) {
        ownBucket.push(i);
      } else {
        grid.set(ownKey, [i]);
      }
    }
  }

  if (edges.length === 0) {
    return records.map((_, idx) => [idx]);
  }

  edges.sort((a, b) => {
    const distDiff = a.distKm - b.distKm;
    if (distDiff !== 0) return distDiff;

    const aIdU = records[a.u].id;
    const aIdV = records[a.v].id;
    const aMinId = aIdU < aIdV ? aIdU : aIdV;
    const aMaxId = aIdU < aIdV ? aIdV : aIdU;

    const bIdU = records[b.u].id;
    const bIdV = records[b.v].id;
    const bMinId = bIdU < bIdV ? bIdU : bIdV;
    const bMaxId = bIdU < bIdV ? bIdV : bIdU;

    if (aMinId !== bMinId) return aMinId < bMinId ? -1 : 1;
    if (aMaxId !== bMaxId) return aMaxId < bMaxId ? -1 : 1;
    if (a.u !== b.u) return a.u - b.u;
    return a.v - b.v;
  });

  const parent = new Int32Array(n);
  const opMask = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    parent[i] = i;
    const rank = OPERATOR_RANK[records[i].op] ?? 4;
    opMask[i] = 1 << rank;
  }

  const groupMembers = new Map<number, number[]>();

  const find = (x: number): number => {
    let curr = x;
    while (parent[curr] !== curr) {
      parent[curr] = parent[parent[curr]];
      curr = parent[curr];
    }
    return curr;
  };

  for (let e = 0; e < edges.length; e++) {
    const edge = edges[e];
    const rootA = find(edge.u);
    const rootB = find(edge.v);
    if (rootA === rootB) continue;

    // Nunca reunir 2 registros separados de la misma operadora en un mismo emplazamiento multi-operador
    if ((opMask[rootA] & opMask[rootB]) !== 0) {
      continue;
    }

    const membersA = groupMembers.get(rootA);
    const membersB = groupMembers.get(rootB);

    // Enlace completo `< maxDistanceMeters` entre todos los miembros de A y todos los de B
    let allWithinThreshold = true;
    if (membersA !== undefined || membersB !== undefined) {
      const listA = membersA ?? [rootA];
      const listB = membersB ?? [rootB];

      for (let ia = 0; ia < listA.length && allWithinThreshold; ia++) {
        const idxA = listA[ia];
        const recA = records[idxA];
        for (let ib = 0; ib < listB.length; ib++) {
          const idxB = listB[ib];
          if (
            (idxA === edge.u && idxB === edge.v) ||
            (idxA === edge.v && idxB === edge.u)
          ) {
            continue;
          }
          const recB = records[idxB];
          if (Math.abs(recA.lat - recB.lat) > maxLatDiffDeg) {
            allWithinThreshold = false;
            break;
          }
          if (
            haversineDistanceKm(recA.lat, recA.lon, recB.lat, recB.lon) >=
            maxDistanceKm
          ) {
            allWithinThreshold = false;
            break;
          }
        }
      }
    }

    if (!allWithinThreshold) {
      continue;
    }

    const lenA = membersA ? membersA.length : 1;
    const lenB = membersB ? membersB.length : 1;

    let targetRoot = rootA;
    let sourceRoot = rootB;
    if (lenA < lenB || (lenA === lenB && rootB < rootA)) {
      targetRoot = rootB;
      sourceRoot = rootA;
    }

    parent[sourceRoot] = targetRoot;
    opMask[targetRoot] |= opMask[sourceRoot];

    let targetList = groupMembers.get(targetRoot);
    if (!targetList) {
      targetList = [targetRoot];
      groupMembers.set(targetRoot, targetList);
    }
    const sourceList = groupMembers.get(sourceRoot);
    if (sourceList) {
      for (let s = 0; s < sourceList.length; s++) {
        targetList.push(sourceList[s]);
      }
      groupMembers.delete(sourceRoot);
    } else {
      targetList.push(sourceRoot);
    }
  }

  const emittedRoots = new Uint8Array(n);
  const result: number[][] = [];
  for (let i = 0; i < n; i++) {
    const root = find(i);
    if (emittedRoots[root] === 1) continue;
    emittedRoots[root] = 1;
    const list = groupMembers.get(root);
    if (list) {
      list.sort((a, b) => a - b);
      result.push(list);
    } else {
      result.push([root]);
    }
  }

  return result;
}

/**
 * Agrupa declaraciones de una misma operadora (excluyendo Telefónica/`movistar`,
 * que solo se fusiona en la misma coordenada exacta) situadas a `< maxDistanceMeters`
 * (`18 m` por defecto) mediante enlace completo (`complete-linkage`) determinista.
 * Devuelve únicamente los grupos con `>= 2` índices (ordenados ascendentemente).
 */
export function clusterSameOperatorNearbyByCompleteLinkage(
  records: readonly AntennaRecord[],
  maxDistanceMeters = MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
): number[][] {
  const n = records.length;
  if (n <= 1 || maxDistanceMeters <= 0) {
    return [];
  }

  const cellDeg = computeSafeSpatialCellDeg(maxDistanceMeters);
  const maxDistanceKm = maxDistanceMeters / 1000;
  const maxLatDiffDeg = (maxDistanceMeters / 110_500) * 1.05;

  const identityKeys = new Array<string | null>(n);
  const edges: CandidateMultiOpEdge[] = [];
  const grid = new Map<number, number[]>();

  for (let i = 0; i < n; i++) {
    const rec = records[i];
    if (!Number.isFinite(rec.lat) || !Number.isFinite(rec.lon)) {
      identityKeys[i] = null;
      continue;
    }
    const idKey = buildSameOperatorIdentityKey(rec);
    // Telefónica/Movistar jamás se fusiona por proximidad (> 0 m)
    if (idKey === 'movistar') {
      identityKeys[i] = null;
      continue;
    }
    identityKeys[i] = idKey;

    const row = Math.floor((rec.lat + 90) / cellDeg);
    const col = Math.floor((rec.lon + 180) / cellDeg);

    for (let dRow = -1; dRow <= 1; dRow++) {
      const neighborRowBase = (row + dRow) * GRID_COL_STRIDE;
      for (let dCol = -1; dCol <= 1; dCol++) {
        const bucket = grid.get(neighborRowBase + (col + dCol));
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const j = bucket[k];
          if (identityKeys[j] !== idKey) {
            continue;
          }
          const candidate = records[j];
          if (Math.abs(rec.lat - candidate.lat) > maxLatDiffDeg) {
            continue;
          }
          const distKm = haversineDistanceKm(
            rec.lat,
            rec.lon,
            candidate.lat,
            candidate.lon,
          );
          if (distKm < maxDistanceKm) {
            edges.push({ u: j, v: i, distKm });
          }
        }
      }
    }

    const ownKey = row * GRID_COL_STRIDE + col;
    const ownBucket = grid.get(ownKey);
    if (ownBucket) {
      ownBucket.push(i);
    } else {
      grid.set(ownKey, [i]);
    }
  }

  if (edges.length === 0) {
    return [];
  }

  edges.sort((a, b) => {
    const distDiff = a.distKm - b.distKm;
    if (distDiff !== 0) return distDiff;

    const aIdU = records[a.u].id;
    const aIdV = records[a.v].id;
    const aMinId = aIdU < aIdV ? aIdU : aIdV;
    const aMaxId = aIdU < aIdV ? aIdV : aIdU;

    const bIdU = records[b.u].id;
    const bIdV = records[b.v].id;
    const bMinId = bIdU < bIdV ? bIdU : bIdV;
    const bMaxId = bIdU < bIdV ? bIdV : bIdU;

    if (aMinId !== bMinId) return aMinId < bMinId ? -1 : 1;
    if (aMaxId !== bMaxId) return aMaxId < bMaxId ? -1 : 1;
    if (a.u !== b.u) return a.u - b.u;
    return a.v - b.v;
  });

  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    parent[i] = i;
  }
  const groupMembers = new Map<number, number[]>();

  const find = (x: number): number => {
    let curr = x;
    while (parent[curr] !== curr) {
      parent[curr] = parent[parent[curr]];
      curr = parent[curr];
    }
    return curr;
  };

  for (let e = 0; e < edges.length; e++) {
    const edge = edges[e];
    const rootA = find(edge.u);
    const rootB = find(edge.v);
    if (rootA === rootB) continue;

    const membersA = groupMembers.get(rootA);
    const membersB = groupMembers.get(rootB);

    let allWithinThreshold = true;
    if (membersA !== undefined || membersB !== undefined) {
      const listA = membersA ?? [rootA];
      const listB = membersB ?? [rootB];

      for (let ia = 0; ia < listA.length && allWithinThreshold; ia++) {
        const idxA = listA[ia];
        const recA = records[idxA];
        for (let ib = 0; ib < listB.length; ib++) {
          const idxB = listB[ib];
          if (
            (idxA === edge.u && idxB === edge.v) ||
            (idxA === edge.v && idxB === edge.u)
          ) {
            continue;
          }
          const recB = records[idxB];
          if (Math.abs(recA.lat - recB.lat) > maxLatDiffDeg) {
            allWithinThreshold = false;
            break;
          }
          if (
            haversineDistanceKm(recA.lat, recA.lon, recB.lat, recB.lon) >=
            maxDistanceKm
          ) {
            allWithinThreshold = false;
            break;
          }
        }
      }
    }

    if (!allWithinThreshold) {
      continue;
    }

    const lenA = membersA ? membersA.length : 1;
    const lenB = membersB ? membersB.length : 1;

    let targetRoot = rootA;
    let sourceRoot = rootB;
    if (lenA < lenB || (lenA === lenB && rootB < rootA)) {
      targetRoot = rootB;
      sourceRoot = rootA;
    }

    parent[sourceRoot] = targetRoot;

    let targetList = groupMembers.get(targetRoot);
    if (!targetList) {
      targetList = [targetRoot];
      groupMembers.set(targetRoot, targetList);
    }
    const sourceList = groupMembers.get(sourceRoot);
    if (sourceList) {
      for (let s = 0; s < sourceList.length; s++) {
        targetList.push(sourceList[s]);
      }
      groupMembers.delete(sourceRoot);
    } else {
      targetList.push(sourceRoot);
    }
  }

  const result: number[][] = [];
  for (const list of groupMembers.values()) {
    if (list.length >= 2) {
      list.sort((a, b) => a - b);
      result.push(list);
    }
  }
  return result;
}

function normalizeMapBandLabel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^2[67](?:[.,]\d+)?\s*[mg]hz$/i.test(trimmed)) {
    return '26 GHz';
  }
  const mhzMatch = /^(\d+(?:[.,]\d+)?)\s*mhz$/i.exec(trimmed);
  if (mhzMatch) {
    return `${mhzMatch[1]} MHz`;
  }
  const ghzMatch = /^(\d+(?:[.,]\d+)?)\s*ghz$/i.exec(trimmed);
  if (ghzMatch) {
    return `${ghzMatch[1]} GHz`;
  }
  return trimmed;
}

function parseMapBandMhzWeight(label: string): number {
  const normalized = normalizeMapBandLabel(label);
  const match = /(\d+(?:[.,]\d+)?)/.exec(normalized);
  if (!match) return Number.POSITIVE_INFINITY;
  const num = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(num)) return Number.POSITIVE_INFINITY;
  return /ghz/i.test(normalized) ? num * 1000 : num;
}

function compareMapBandLabels(a: string, b: string): number {
  const diff = parseMapBandMhzWeight(a) - parseMapBandMhzWeight(b);
  if (diff !== 0) return diff;
  return a.localeCompare(b, 'es', { numeric: true });
}

function parseMapFreqBounds(raw: string): [number, number] {
  const nums =
    raw.match(/\d+(?:[.,]\d+)?/g)?.map((n) => Number(n.replace(',', '.'))) ?? [];
  const rawStart = nums[0];
  if (rawStart === undefined || !Number.isFinite(rawStart)) {
    return [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
  }
  const rawEnd =
    nums[1] !== undefined && Number.isFinite(nums[1]) ? nums[1] : rawStart;
  const lo = Math.min(rawStart, rawEnd);
  const hi = Math.max(rawStart, rawEnd);
  const scaleToMhz =
    (lo >= 24 && hi <= 29.5) || (/ghz/i.test(raw) && hi < 100);
  return scaleToMhz ? [rawStart * 1000, rawEnd * 1000] : [rawStart, rawEnd];
}

function compareMapFreqRanges(a: string, b: string): number {
  const [startA, endA] = parseMapFreqBounds(a);
  const [startB, endB] = parseMapFreqBounds(b);
  if (startA !== startB) return startA - startB;
  if (endA !== endB) return endA - endB;
  return a.localeCompare(b, 'es', { numeric: true });
}

function countMapRedundantLeadingZeros(gid: string): number {
  if (gid.length <= 1) return 0;
  let zeros = 0;
  while (zeros < gid.length - 1 && gid.charCodeAt(zeros) === 48) {
    zeros++;
  }
  return zeros;
}

function compareMapExactCoordCanonical(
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
    const aZeros = countMapRedundantLeadingZeros(aGid);
    const bZeros = countMapRedundantLeadingZeros(bGid);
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

function mergeRfFieldsFromMembers(
  sorted: readonly AntennaRecord[],
  target: AntennaRecord,
): void {
  let anyHasBandas = false;
  const seenBandas = new Set<string>();
  let anyHasFrecuencias = false;
  const seenFrecuencias = new Set<string>();
  let anyHasConcesiones = false;
  const seenConcesionKeys = new Set<string>();
  const mergedConcesiones: ConcesionBanda[] = [];
  let latestScannedAt: string | undefined;
  let latestScannedMs = Number.NEGATIVE_INFINITY;

  for (let i = 0; i < sorted.length; i++) {
    const item = hydrateAntennaRecordBands(sorted[i]);
    if (Array.isArray(item.bandas)) {
      anyHasBandas = true;
      for (let b = 0; b < item.bandas.length; b++) {
        const norm = normalizeMapBandLabel(item.bandas[b]);
        if (norm) seenBandas.add(norm);
      }
    }
    if (Array.isArray(item.frecuencias)) {
      anyHasFrecuencias = true;
      for (let f = 0; f < item.frecuencias.length; f++) {
        const trimmed = item.frecuencias[f].trim();
        if (trimmed) seenFrecuencias.add(trimmed);
      }
    }
    if (Array.isArray(item.concesiones)) {
      anyHasConcesiones = true;
      for (let c = 0; c < item.concesiones.length; c++) {
        const conc = item.concesiones[c];
        const ref = conc.ref.trim();
        const freq = conc.freq.trim();
        if (!ref && !freq) continue;
        const key = `${ref}|${freq}`;
        if (!seenConcesionKeys.has(key)) {
          seenConcesionKeys.add(key);
          mergedConcesiones.push({ ref, freq });
        }
      }
    }
    if (typeof item.bandsScannedAt === 'string') {
      const candidate = item.bandsScannedAt.trim();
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

  if (anyHasBandas) {
    target.bandas = Array.from(seenBandas).sort(compareMapBandLabels);
  }
  if (anyHasFrecuencias) {
    target.frecuencias = Array.from(seenFrecuencias).sort(compareMapFreqRanges);
  }
  if (anyHasConcesiones) {
    target.concesiones = mergedConcesiones.sort(
      (a, b) =>
        compareMapFreqRanges(a.freq, b.freq) ||
        a.ref.localeCompare(b.ref, 'es', { numeric: true }),
    );
  }
  if (latestScannedAt !== undefined) {
    target.bandsScannedAt = latestScannedAt;
  }
}

function fuseVodafoneGroup(group: AntennaRecord[]): AntennaRecord {
  const sorted = [...group].sort((a, b) => {
    const gidCmp = a.gid.localeCompare(b.gid, 'es');
    return gidCmp !== 0 ? gidCmp : a.id.localeCompare(b.id, 'es');
  });

  let sumLat = 0;
  let sumLon = 0;
  const seenGids = new Set<string>();
  const mergedGids: string[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const item = sorted[i];
    sumLat += item.lat;
    sumLon += item.lon;
    const gids =
      item.mergedGids && item.mergedGids.length > 0
        ? item.mergedGids
        : [item.gid];
    for (let g = 0; g < gids.length; g++) {
      if (!seenGids.has(gids[g])) {
        seenGids.add(gids[g]);
        mergedGids.push(gids[g]);
      }
    }
  }

  const fused: AntennaRecord = {
    ...sorted[0],
    lat: sumLat / sorted.length,
    lon: sumLon / sorted.length,
    mergedGids: mergedGids.length > 1 ? mergedGids : sorted[0].mergedGids,
  };
  mergeRfFieldsFromMembers(sorted, fused);
  return fused;
}

function fuseExactCoordSameOperatorGroup(group: AntennaRecord[]): AntennaRecord {
  const sorted = [...group].sort(compareMapExactCoordCanonical);
  const normalizedOp =
    normalizeOperatorKeyInput(sorted[0].op, sorted[0].opRaw) ?? sorted[0].op;
  const fused: AntennaRecord = {
    ...sorted[0],
    op: normalizedOp,
  };

  for (let i = 1; i < sorted.length; i++) {
    const cand = sorted[i];
    if (!fused.gid.trim() && cand.gid.trim()) {
      fused.gid = cand.gid;
    }
    if (!fused.dir.trim() && cand.dir.trim()) {
      fused.dir = cand.dir;
    }
    if (!fused.mun.trim() && cand.mun.trim()) {
      fused.mun = cand.mun;
    }
    const curProv = fused.prov.trim();
    const candProv = cand.prov.trim();
    if (
      (!curProv || curProv === 'SIN PROVINCIA') &&
      candProv &&
      candProv !== 'SIN PROVINCIA'
    ) {
      fused.prov = cand.prov;
    } else if (!curProv && candProv) {
      fused.prov = cand.prov;
    }
  }

  const seenGids = new Set<string>();
  const mergedGids: string[] = [];
  let anyMemberHadMergedGids = false;

  for (let i = 0; i < sorted.length; i++) {
    const item = sorted[i];
    const mgid = item.gid.trim();
    if (mgid && !seenGids.has(mgid)) {
      seenGids.add(mgid);
      mergedGids.push(mgid);
    }
    if (item.mergedGids !== undefined) {
      anyMemberHadMergedGids = true;
      for (let g = 0; g < item.mergedGids.length; g++) {
        const eg = item.mergedGids[g].trim();
        if (eg && !seenGids.has(eg)) {
          seenGids.add(eg);
          mergedGids.push(eg);
        }
      }
    }
  }

  if (mergedGids.length > 1 || (anyMemberHadMergedGids && mergedGids.length > 0)) {
    fused.mergedGids = mergedGids;
  } else {
    delete fused.mergedGids;
  }

  mergeRfFieldsFromMembers(sorted, fused);
  return fused;
}

function buildSingleMapSite(
  ant: AntennaRecord,
  memberIds?: string[],
  isMicroOverride?: boolean,
): MapSiteEntry {
  const rawMask = computeAntennaRfBandMaskRaw(ant);
  const cartel5g = isCartel5gAntenna(ant, rawMask);
  const micro = !cartel5g && (isMicroOverride ?? isMicroAntenna(ant, rawMask));
  return {
    siteId: ant.id,
    lat: ant.lat,
    lon: ant.lon,
    isMultiOperator: false,
    isCartel5g: cartel5g,
    isMicro: micro,
    operators: [ant.op],
    members: [ant],
    memberIds: memberIds ?? [ant.id],
    primary: ant,
    iconKey: cartel5g
      ? 'cartel5g:movistar'
      : micro
        ? `micro:${ant.op}`
        : `single:${ant.op}`,
  };
}

function sortSiteMembersCanonical(members: AntennaRecord[]): void {
  members.sort((a, b) => {
    const opDiff = OPERATOR_RANK[a.op] - OPERATOR_RANK[b.op];
    if (opDiff !== 0) return opDiff;
    const gidDiff = a.gid.localeCompare(b.gid, 'es');
    if (gidDiff !== 0) return gidDiff;
    return a.id.localeCompare(b.id, 'es');
  });
}

function buildMultiMapSite(
  members: AntennaRecord[],
  extraMergedIdsByPrimaryId: Map<string, string[]> | null,
  isMicroOverride?: boolean,
): MapSiteEntry {
  sortSiteMembersCanonical(members);

  const operators: OperatorKey[] = [];
  let sumLat = 0;
  let sumLon = 0;
  const memberIds: string[] = [];

  for (let k = 0; k < members.length; k++) {
    const m = members[k];
    const op = m.op;
    if (operators.length === 0 || operators[operators.length - 1] !== op) {
      operators.push(op);
    }
    sumLat += m.lat;
    sumLon += m.lon;
    const expanded = extraMergedIdsByPrimaryId?.get(m.id);
    if (expanded) {
      for (let e = 0; e < expanded.length; e++) {
        memberIds.push(expanded[e]);
      }
    } else {
      memberIds.push(m.id);
    }
  }

  const primary = members[0];
  const micro = isMicroOverride ?? isMicroAntenna(primary);
  return {
    siteId: `site:${members.map((m) => m.id).join('||')}`,
    lat: sumLat / members.length,
    lon: sumLon / members.length,
    isMultiOperator: true,
    isCartel5g: false,
    isMicro: micro,
    operators,
    members,
    memberIds,
    primary,
    iconKey: micro
      ? `micro-multi:${operators.join('|')}`
      : `multi:${operators.join('|')}`,
  };
}

function hasAllUniqueIds(records: readonly AntennaRecord[]): boolean {
  if (records.length <= 1) return true;
  if (records.length === 2) return records[0].id !== records[1].id;
  const seen = new Set<string>();
  for (let i = 0; i < records.length; i++) {
    const id = records[i].id;
    if (seen.has(id)) return false;
    seen.add(id);
  }
  return true;
}

function groupColocatedAntennasForMapUnindexed(
  valid: AntennaRecord[],
  maxDistanceMeters: number,
): MapSiteEntry[] {
  if (valid.length === 0) {
    return [];
  }

  // 1. Pase defensivo para garantizar que registros residuales de Vodafone a < 35 m
  //    (Math.max(maxDistanceMeters, VODAFONE_DEFENSIVE_FUSION_METERS)) representen siempre
  //    una única antena antes de agrupar entre operadores.
  const vodafoneRecords: AntennaRecord[] = [];
  const vodafoneOriginalIndices: number[] = [];
  for (let i = 0; i < valid.length; i++) {
    if (valid[i].op === 'vodafone') {
      vodafoneRecords.push(valid[i]);
      vodafoneOriginalIndices.push(i);
    }
  }

  let normalizedRecords = valid;
  let extraMergedIdsByPrimaryId: Map<string, string[]> | null = null;

  if (vodafoneRecords.length >= 2 && maxDistanceMeters > 0) {
    const vodafoneComponents = clusterConnectedIndicesByDistance(
      vodafoneRecords,
      Math.max(maxDistanceMeters, VODAFONE_DEFENSIVE_FUSION_METERS),
    );
    const hasResidualDuplicates = vodafoneComponents.some(
      (comp) => comp.length >= 2,
    );

    if (hasResidualDuplicates) {
      const replacementAtValidIdx = new Map<number, AntennaRecord>();
      const skipValidIdx = new Set<number>();
      extraMergedIdsByPrimaryId = new Map<string, string[]>();

      for (let c = 0; c < vodafoneComponents.length; c++) {
        const comp = vodafoneComponents[c];
        if (comp.length < 2) continue;

        const group = comp.map((vIdx) => vodafoneRecords[vIdx]);
        const fused = fuseVodafoneGroup(group);
        const firstValidIdx = vodafoneOriginalIndices[comp[0]];
        replacementAtValidIdx.set(firstValidIdx, fused);
        extraMergedIdsByPrimaryId.set(
          fused.id,
          group.map((item) => item.id),
        );

        for (let k = 1; k < comp.length; k++) {
          skipValidIdx.add(vodafoneOriginalIndices[comp[k]]);
        }
      }

      normalizedRecords = [];
      for (let i = 0; i < valid.length; i++) {
        if (skipValidIdx.has(i)) continue;
        normalizedRecords.push(replacementAtValidIdx.get(i) ?? valid[i]);
      }
    }
  }

  // 1b. Pase defensivo de misma coordenada exacta para cualquier operadora (incluido Orange y Telefónica, salvo parejas Telefónica con N78 en cada una).
  if (normalizedRecords.length >= 2) {
    const firstIdxByKey = new Map<string, number>();
    let duplicateGroups: Map<string, number[]> | null = null;
    for (let i = 0; i < normalizedRecords.length; i++) {
      const key = buildSameOperatorExactCoordKey(normalizedRecords[i]);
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

    if (duplicateGroups !== null) {
      const replacementAtNormIdx = new Map<number, AntennaRecord>();
      const skipNormIdx = new Set<number>();

      for (const indices of duplicateGroups.values()) {
        const group = indices.map((idx) => normalizedRecords[idx]);
        const { fusibleIndices } = partitionExactCoordSameOperatorGroup(group);
        if (fusibleIndices.length < 2) {
          continue;
        }
        if (!extraMergedIdsByPrimaryId) {
          extraMergedIdsByPrimaryId = new Map<string, string[]>();
        }
        const fusibleNormIndices = fusibleIndices.map(
          (localIdx) => indices[localIdx],
        );
        const fusibleGroup = fusibleNormIndices.map(
          (idx) => normalizedRecords[idx],
        );
        const fused = fuseExactCoordSameOperatorGroup(fusibleGroup);
        replacementAtNormIdx.set(fusibleNormIndices[0], fused);

        const coveredIds: string[] = [];
        for (let g = 0; g < fusibleGroup.length; g++) {
          const prevExpanded = extraMergedIdsByPrimaryId.get(fusibleGroup[g].id);
          if (prevExpanded) {
            coveredIds.push(...prevExpanded);
          } else {
            coveredIds.push(fusibleGroup[g].id);
          }
        }
        extraMergedIdsByPrimaryId.set(fused.id, coveredIds);

        for (let k = 1; k < fusibleNormIndices.length; k++) {
          skipNormIdx.add(fusibleNormIndices[k]);
        }
      }

      if (skipNormIdx.size > 0) {
        const dedupedRecords: AntennaRecord[] = [];
        for (let i = 0; i < normalizedRecords.length; i++) {
          if (skipNormIdx.has(i)) continue;
          dedupedRecords.push(
            replacementAtNormIdx.get(i) ?? normalizedRecords[i],
          );
        }
        normalizedRecords = dedupedRecords;
      }
    }
  }

  // 1c. Pase defensivo de misma operadora (no-Telefónica) a < maxDistanceMeters (18 m por defecto):
  //     garantiza que las antenas fusionadas de una misma operadora se traten como 1 sola entidad.
  if (normalizedRecords.length >= 2 && maxDistanceMeters > 0) {
    const nearbyGroups = clusterSameOperatorNearbyByCompleteLinkage(
      normalizedRecords,
      maxDistanceMeters,
    );
    if (nearbyGroups.length > 0) {
      const replacementAtNormIdx = new Map<number, AntennaRecord>();
      const skipNormIdx = new Set<number>();
      if (!extraMergedIdsByPrimaryId) {
        extraMergedIdsByPrimaryId = new Map<string, string[]>();
      }

      for (let c = 0; c < nearbyGroups.length; c++) {
        const indices = nearbyGroups[c];
        const group = indices.map((idx) => normalizedRecords[idx]);
        const fused = fuseExactCoordSameOperatorGroup(group);
        replacementAtNormIdx.set(indices[0], fused);

        const coveredIds: string[] = [];
        for (let g = 0; g < group.length; g++) {
          const prevExpanded = extraMergedIdsByPrimaryId.get(group[g].id);
          if (prevExpanded) {
            coveredIds.push(...prevExpanded);
          } else {
            coveredIds.push(group[g].id);
          }
        }
        extraMergedIdsByPrimaryId.set(fused.id, coveredIds);

        for (let k = 1; k < indices.length; k++) {
          skipNormIdx.add(indices[k]);
        }
      }

      const dedupedRecords: AntennaRecord[] = [];
      for (let i = 0; i < normalizedRecords.length; i++) {
        if (skipNormIdx.has(i)) continue;
        dedupedRecords.push(
          replacementAtNormIdx.get(i) ?? normalizedRecords[i],
        );
      }
      normalizedRecords = dedupedRecords;
    }
  }

  // 2. Agrupación multi-operador a < maxDistanceMeters (18 m por defecto) con enlace completo y máximo 1 estación por operadora.
  const microMask = computeMicroMaskForAntenas(
    normalizedRecords,
    maxDistanceMeters,
  );
  const components = clusterMultiOperatorSitesByCompleteLinkage(
    normalizedRecords,
    maxDistanceMeters,
    microMask,
  );
  const sites: MapSiteEntry[] = [];

  for (let c = 0; c < components.length; c++) {
    const compIndices = components[c];

    if (compIndices.length === 1) {
      const idx = compIndices[0];
      const ant = normalizedRecords[idx];
      const memberIds = extraMergedIdsByPrimaryId?.get(ant.id);
      sites.push(buildSingleMapSite(ant, memberIds, microMask[idx] === 1));
      continue;
    }

    const members = compIndices.map((idx) => normalizedRecords[idx]);
    sortSiteMembersCanonical(members);

    const operators: OperatorKey[] = [];
    for (let k = 0; k < members.length; k++) {
      const op = members[k].op;
      if (operators.length === 0 || operators[operators.length - 1] !== op) {
        operators.push(op);
      }
    }

    if (operators.length >= 2) {
      sites.push(
        buildMultiMapSite(
          members,
          extraMergedIdsByPrimaryId,
          microMask[compIndices[0]] === 1,
        ),
      );
    } else if (operators[0] === 'vodafone') {
      const fused = fuseVodafoneGroup(members);
      const memberIds: string[] = [];
      for (let k = 0; k < members.length; k++) {
        const expanded = extraMergedIdsByPrimaryId?.get(members[k].id);
        if (expanded) {
          memberIds.push(...expanded);
        } else {
          memberIds.push(members[k].id);
        }
      }
      sites.push(buildSingleMapSite(fused, memberIds));
    } else {
      for (let k = 0; k < compIndices.length; k++) {
        const idx = compIndices[k];
        const ant = normalizedRecords[idx];
        const memberIds = extraMergedIdsByPrimaryId?.get(ant.id);
        sites.push(buildSingleMapSite(ant, memberIds, microMask[idx] === 1));
      }
    }
  }

  return sites;
}

/**
 * Precalcula un índice espacial de componentes conectados inter-operador `< maxDistanceMeters`
 * para acelerar `groupColocatedAntennasForMap` en subconjuntos filtrados del mismo dataset base
 * produciendo una salida bit a bit idéntica a la agrupación completa.
 */
export interface BuildColocatedSiteIndexOptions {
  assumeSubsetDefensiveFusionFree?: boolean;
  precomputedMicroMask?: Uint8Array;
}

export function buildColocatedSiteIndex(
  antenas: readonly AntennaRecord[],
  maxDistanceMeters = MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
  options?: BuildColocatedSiteIndexOptions,
): ColocatedSiteIndex {
  const skipDefensiveScans =
    options?.assumeSubsetDefensiveFusionFree === true &&
    maxDistanceMeters <= MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS;
  const baseValid: AntennaRecord[] = [];
  const indexByRecord = new Map<AntennaRecord, number>();
  let hasDuplicateBaseRefs = false;
  const vodafoneRecords: AntennaRecord[] = [];

  for (let i = 0; i < antenas.length; i++) {
    const ant = antenas[i];
    if (!Number.isFinite(ant.lat) || !Number.isFinite(ant.lon)) {
      continue;
    }
    const baseIdx = baseValid.length;
    baseValid.push(ant);
    if (indexByRecord.has(ant)) {
      hasDuplicateBaseRefs = true;
    } else {
      indexByRecord.set(ant, baseIdx);
    }
    if (!skipDefensiveScans && ant.op === 'vodafone') {
      vodafoneRecords.push(ant);
    }
  }

  const baseValidCount = baseValid.length;

  let hasBaseVodafoneDuplicates = false;
  if (
    !skipDefensiveScans &&
    !hasDuplicateBaseRefs &&
    maxDistanceMeters > 0 &&
    vodafoneRecords.length >= 2
  ) {
    const vodafoneComponents = clusterConnectedIndicesByDistance(
      vodafoneRecords,
      Math.max(maxDistanceMeters, VODAFONE_DEFENSIVE_FUSION_METERS),
    );
    hasBaseVodafoneDuplicates = vodafoneComponents.some(
      (comp) => comp.length >= 2,
    );
  }

  let hasAnyFusibleExactCoordGroup = false;
  if (
    !skipDefensiveScans &&
    !hasDuplicateBaseRefs &&
    !hasBaseVodafoneDuplicates &&
    baseValidCount >= 2
  ) {
    const firstIdxByKey = new Map<string, number>();
    let duplicateGroups: Map<string, number[]> | null = null;
    for (let i = 0; i < baseValidCount; i++) {
      const key = buildSameOperatorExactCoordKey(baseValid[i]);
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

    if (duplicateGroups !== null) {
      for (const indices of duplicateGroups.values()) {
        const group = indices.map((idx) => baseValid[idx]);
        if (hasSubsetExactCoordFusionRisk(group)) {
          hasAnyFusibleExactCoordGroup = true;
          break;
        }
      }
    }
  }

  let hasAnySameOperatorNearbyGroup = false;
  if (
    !skipDefensiveScans &&
    !hasDuplicateBaseRefs &&
    !hasBaseVodafoneDuplicates &&
    !hasAnyFusibleExactCoordGroup &&
    maxDistanceMeters > 0 &&
    baseValidCount >= 2
  ) {
    hasAnySameOperatorNearbyGroup =
      clusterSameOperatorNearbyByCompleteLinkage(baseValid, maxDistanceMeters)
        .length > 0;
  }

  if (
    hasDuplicateBaseRefs ||
    hasBaseVodafoneDuplicates ||
    hasAnyFusibleExactCoordGroup ||
    hasAnySameOperatorNearbyGroup
  ) {
    const fullSites = groupColocatedAntennasForMapUnindexed(
      baseValid,
      maxDistanceMeters,
    );
    return {
      baseAntenas: antenas,
      maxDistanceMeters,
      hasSubsetDefensiveFusionRisk: true,
      fullSites,
      baseValidCount,
      indexByRecord,
      isMicroByBaseIdx: new Uint8Array(0),
      multiCompIdByBaseIdx: new Int32Array(0),
      singleSiteByBaseIdx: [],
      multiCompCount: 0,
      multiCompSizes: new Uint32Array(0),
      multiCompIsDistinctOpClique: new Uint8Array(0),
      multiCompFullSite: [],
    };
  }

  const multiCompIdByBaseIdx = new Int32Array(baseValidCount);
  multiCompIdByBaseIdx.fill(-1);
  const singleSiteByBaseIdx = new Array<MapSiteEntry | undefined>(
    baseValidCount,
  );

  const canReusePrecomputedMicroMask =
    options?.precomputedMicroMask !== undefined &&
    options.precomputedMicroMask.length === antenas.length &&
    baseValidCount === antenas.length &&
    maxDistanceMeters === MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS;
  const isMicro = canReusePrecomputedMicroMask
    ? options.precomputedMicroMask!
    : computeMicroMaskForAntenas(baseValid, maxDistanceMeters);

  if (baseValidCount <= 1 || maxDistanceMeters <= 0) {
    const fullSites: MapSiteEntry[] = new Array<MapSiteEntry>(baseValidCount);
    for (let i = 0; i < baseValidCount; i++) {
      const site = buildSingleMapSite(
        baseValid[i],
        undefined,
        isMicro[i] === 1,
      );
      singleSiteByBaseIdx[i] = site;
      fullSites[i] = site;
    }
    return {
      baseAntenas: antenas,
      maxDistanceMeters,
      hasSubsetDefensiveFusionRisk: false,
      fullSites,
      baseValidCount,
      indexByRecord,
      isMicroByBaseIdx: isMicro,
      multiCompIdByBaseIdx,
      singleSiteByBaseIdx,
      multiCompCount: 0,
      multiCompSizes: new Uint32Array(0),
      multiCompIsDistinctOpClique: new Uint8Array(0),
      multiCompFullSite: [],
    };
  }

  // Construimos componentes conectados exclusivamente por aristas inter-operador < maxDistanceMeters.
  // Los "Carteles 5G" de Telefónica nunca se fusionan con ningún otro operador ni con Telefónica.
  const cellDeg = computeSafeSpatialCellDeg(maxDistanceMeters);
  const maxDistanceKm = maxDistanceMeters / 1000;
  const maxLatDiffDeg = (maxDistanceMeters / 110_500) * 1.05;

  const parent = new Int32Array(baseValidCount);
  const ufRank = new Uint8Array(baseValidCount);
  for (let i = 0; i < baseValidCount; i++) {
    parent[i] = i;
  }

  const find = (x: number): number => {
    let curr = x;
    while (parent[curr] !== curr) {
      parent[curr] = parent[parent[curr]];
      curr = parent[curr];
    }
    return curr;
  };

  const union = (a: number, b: number): void => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA === rootB) return;
    if (ufRank[rootA] < ufRank[rootB]) {
      parent[rootA] = rootB;
    } else if (ufRank[rootA] > ufRank[rootB]) {
      parent[rootB] = rootA;
    } else {
      parent[rootB] = rootA;
      ufRank[rootA]++;
    }
  };

  // Construimos componentes conectados exclusivamente por aristas inter-operador < maxDistanceMeters
  // dentro de la misma clase (Micro <-> Micro o Macro <-> Macro; Carteles 5G siempre aislados).
  const grid = new Map<number, number[]>();
  for (let i = 0; i < baseValidCount; i++) {
    const rec = baseValid[i];
    if (isCartel5gAntenna(rec)) {
      continue;
    }
    const recIsMicro = isMicro[i];
    const row = Math.floor((rec.lat + 90) / cellDeg);
    const col = Math.floor((rec.lon + 180) / cellDeg);

    for (let dRow = -1; dRow <= 1; dRow++) {
      const neighborRowBase = (row + dRow) * GRID_COL_STRIDE;
      for (let dCol = -1; dCol <= 1; dCol++) {
        const bucket = grid.get(neighborRowBase + (col + dCol));
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const j = bucket[k];
          if (recIsMicro !== isMicro[j]) {
            continue;
          }
          const candidate = baseValid[j];
          if (rec.op === candidate.op) {
            continue;
          }
          if (Math.abs(rec.lat - candidate.lat) > maxLatDiffDeg) {
            continue;
          }
          if (
            haversineDistanceKm(rec.lat, rec.lon, candidate.lat, candidate.lon) <
            maxDistanceKm
          ) {
            union(i, j);
          }
        }
      }
    }

    const ownKey = row * GRID_COL_STRIDE + col;
    const ownBucket = grid.get(ownKey);
    if (ownBucket) {
      ownBucket.push(i);
    } else {
      grid.set(ownKey, [i]);
    }
  }

  const membersByRoot = new Map<number, number[]>();
  for (let i = 0; i < baseValidCount; i++) {
    const root = find(i);
    const list = membersByRoot.get(root);
    if (list) {
      list.push(i);
    } else {
      membersByRoot.set(root, [i]);
    }
  }

  const multiCompLists: number[][] = [];
  const fullSitesAtAnchor = new Array<MapSiteEntry | undefined>(baseValidCount);

  for (const membersIdx of membersByRoot.values()) {
    if (membersIdx.length === 1) {
      const idx = membersIdx[0];
      const site = buildSingleMapSite(
        baseValid[idx],
        undefined,
        isMicro[idx] === 1,
      );
      singleSiteByBaseIdx[idx] = site;
      fullSitesAtAnchor[idx] = site;
    } else {
      const mcid = multiCompLists.length;
      multiCompLists.push(membersIdx);
      for (let k = 0; k < membersIdx.length; k++) {
        multiCompIdByBaseIdx[membersIdx[k]] = mcid;
      }
    }
  }

  const multiCompCount = multiCompLists.length;
  const multiCompSizes = new Uint32Array(multiCompCount);
  const multiCompIsDistinctOpClique = new Uint8Array(multiCompCount);
  const multiCompFullSite = new Array<MapSiteEntry | null>(multiCompCount);

  for (let mcid = 0; mcid < multiCompCount; mcid++) {
    const membersIdx = multiCompLists[mcid];
    const compLen = membersIdx.length;
    multiCompSizes[mcid] = compLen;

    const localRecs = new Array<AntennaRecord>(compLen);
    const localMicroMask = new Uint8Array(compLen);
    for (let k = 0; k < compLen; k++) {
      const bIdx = membersIdx[k];
      localRecs[k] = baseValid[bIdx];
      localMicroMask[k] = isMicro[bIdx];
    }

    let isDistinctOpClique = true;
    for (let a = 0; a < compLen && isDistinctOpClique; a++) {
      const recA = localRecs[a];
      for (let b = a + 1; b < compLen; b++) {
        const recB = localRecs[b];
        if (
          recA.op === recB.op ||
          Math.abs(recA.lat - recB.lat) > maxLatDiffDeg ||
          haversineDistanceKm(recA.lat, recA.lon, recB.lat, recB.lon) >=
            maxDistanceKm
        ) {
          isDistinctOpClique = false;
          break;
        }
      }
    }

    if (isDistinctOpClique) {
      multiCompIsDistinctOpClique[mcid] = 1;
      const site = buildMultiMapSite(
        localRecs.slice(),
        null,
        localMicroMask[0] === 1,
      );
      multiCompFullSite[mcid] = site;
      fullSitesAtAnchor[membersIdx[0]] = site;
    } else {
      const localClusters = clusterMultiOperatorSitesByCompleteLinkage(
        localRecs,
        maxDistanceMeters,
        localMicroMask,
      );
      if (localClusters.length === 1) {
        const site = buildMultiMapSite(
          localRecs.slice(),
          null,
          localMicroMask[0] === 1,
        );
        multiCompFullSite[mcid] = hasAllUniqueIds(localRecs) ? site : null;
        fullSitesAtAnchor[membersIdx[0]] = site;
      } else {
        multiCompFullSite[mcid] = null;
        for (let c = 0; c < localClusters.length; c++) {
          const lc = localClusters[c];
          const anchorBaseIdx = membersIdx[lc[0]];
          if (lc.length === 1) {
            fullSitesAtAnchor[anchorBaseIdx] = buildSingleMapSite(
              localRecs[lc[0]],
              undefined,
              localMicroMask[lc[0]] === 1,
            );
          } else {
            const clusterMembers = new Array<AntennaRecord>(lc.length);
            for (let k = 0; k < lc.length; k++) {
              clusterMembers[k] = localRecs[lc[k]];
            }
            fullSitesAtAnchor[anchorBaseIdx] = buildMultiMapSite(
              clusterMembers,
              null,
              localMicroMask[lc[0]] === 1,
            );
          }
        }
      }
    }
  }

  const fullSites: MapSiteEntry[] = [];
  for (let i = 0; i < baseValidCount; i++) {
    const site = fullSitesAtAnchor[i];
    if (site !== undefined) {
      fullSites.push(site);
    }
  }

  return {
    baseAntenas: antenas,
    maxDistanceMeters,
    hasSubsetDefensiveFusionRisk: false,
    fullSites,
    baseValidCount,
    indexByRecord,
    isMicroByBaseIdx: isMicro,
    multiCompIdByBaseIdx,
    singleSiteByBaseIdx,
    multiCompCount,
    multiCompSizes,
    multiCompIsDistinctOpClique,
    multiCompFullSite,
  };
}

/**
 * Agrupa las antenas colocalizadas para su representación en MapLibre:
 * - Fusiona de forma defensiva registros residuales de Vodafone a `< 35 m`
 *   (`Math.max(maxDistanceMeters, VODAFONE_DEFENSIVE_FUSION_METERS)` cuando `maxDistanceMeters > 0`).
 * - Fusiona de forma defensiva declaraciones duplicadas de cualquier misma operadora
 *   (incluyendo Orange y Telefónica/Movistar) situadas en la MISMA coordenada exacta `(lat, lon)`,
 *   EXCEPTO cuando 2 o más antenas de Telefónica disponen cada una de banda N78 (3500 MHz).
 * - Agrupa en 1 único `MapSiteEntry` multicolor antenas de `>= 2` operadores distintos situadas
 *   a `< maxDistanceMeters` (`15 m` por defecto, `MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS`) mediante
 *   enlace completo en orden de distancia creciente.
 * - Las antenas de Telefónica (`movistar`) en coordenadas distintas (`> 0 m`), o en la misma
 *   coordenada cuando cada una dispone de banda N78, NUNCA se fusionan entre sí, ni directamente
 *   ni de forma transitiva a través de otro operador.
 */
export function groupColocatedAntennasForMap(
  antenas: readonly AntennaRecord[],
  maxDistanceMeters = MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
  precomputedIndex?: ColocatedSiteIndex,
): MapSiteEntry[] {
  if (
    precomputedIndex &&
    precomputedIndex.maxDistanceMeters === maxDistanceMeters &&
    antenas === precomputedIndex.baseAntenas
  ) {
    return precomputedIndex.fullSites.slice();
  }

  const valid: AntennaRecord[] = [];
  for (let i = 0; i < antenas.length; i++) {
    const ant = antenas[i];
    if (Number.isFinite(ant.lat) && Number.isFinite(ant.lon)) {
      valid.push(ant);
    }
  }

  if (valid.length === 0) {
    return [];
  }

  if (
    precomputedIndex &&
    precomputedIndex.maxDistanceMeters === maxDistanceMeters &&
    !precomputedIndex.hasSubsetDefensiveFusionRisk
  ) {
    const {
      baseValidCount,
      indexByRecord,
      isMicroByBaseIdx,
      multiCompIdByBaseIdx,
      singleSiteByBaseIdx,
      multiCompCount,
      multiCompSizes,
      multiCompIsDistinctOpClique,
      multiCompFullSite,
    } = precomputedIndex;

    const validCount = valid.length;
    const useDenseBuffers = validCount >= 4096;
    const seenDense = useDenseBuffers ? new Uint8Array(baseValidCount) : null;
    const seenSparse = useDenseBuffers ? null : new Set<number>();
    const firstSubIdxDense =
      useDenseBuffers && multiCompCount > 0
        ? new Int32Array(multiCompCount)
        : null;
    const firstSubIdxSparse =
      !useDenseBuffers && multiCompCount > 0 ? new Map<number, number>() : null;

    const siteAtAnchor = new Array<MapSiteEntry | undefined>(validCount);
    let multiActiveByComp: Map<number, number[]> | null = null;
    let canUseIndex = true;

    for (let i = 0; i < validCount; i++) {
      const ant = valid[i];
      const baseIdx = indexByRecord.get(ant);
      if (baseIdx === undefined) {
        canUseIndex = false;
        break;
      }

      if (seenDense !== null) {
        if (seenDense[baseIdx] === 1) {
          canUseIndex = false;
          break;
        }
        seenDense[baseIdx] = 1;
      } else {
        if (seenSparse!.has(baseIdx)) {
          canUseIndex = false;
          break;
        }
        seenSparse!.add(baseIdx);
      }

      const mcid = multiCompIdByBaseIdx[baseIdx];
      if (mcid === -1) {
        siteAtAnchor[i] = singleSiteByBaseIdx[baseIdx];
      } else if (firstSubIdxDense !== null) {
        const prevPlusOne = firstSubIdxDense[mcid];
        if (prevPlusOne === 0) {
          firstSubIdxDense[mcid] = i + 1;
        } else {
          if (multiActiveByComp === null) {
            multiActiveByComp = new Map<number, number[]>();
          }
          const existing = multiActiveByComp.get(mcid);
          if (existing) {
            existing.push(i);
          } else {
            multiActiveByComp.set(mcid, [prevPlusOne - 1, i]);
          }
        }
      } else if (firstSubIdxSparse !== null) {
        const prev = firstSubIdxSparse.get(mcid);
        if (prev === undefined) {
          firstSubIdxSparse.set(mcid, i);
        } else {
          if (multiActiveByComp === null) {
            multiActiveByComp = new Map<number, number[]>();
          }
          const existing = multiActiveByComp.get(mcid);
          if (existing) {
            existing.push(i);
          } else {
            multiActiveByComp.set(mcid, [prev, i]);
          }
        }
      }
    }

    if (canUseIndex) {
      const handledSubIdx = new Uint8Array(validCount);

      if (multiActiveByComp !== null) {
        for (const [mcid, subIndices] of multiActiveByComp.entries()) {
          const activeLen = subIndices.length;
          for (let k = 0; k < activeLen; k++) {
            handledSubIdx[subIndices[k]] = 1;
          }

          const prebuiltFullSite = multiCompFullSite[mcid];
          if (prebuiltFullSite !== null && activeLen === multiCompSizes[mcid]) {
            siteAtAnchor[subIndices[0]] = prebuiltFullSite;
            continue;
          }

          if (multiCompIsDistinctOpClique[mcid] === 1) {
            const members = new Array<AntennaRecord>(activeLen);
            for (let k = 0; k < activeLen; k++) {
              members[k] = valid[subIndices[k]];
            }
            const firstBaseIdx = indexByRecord.get(members[0])!;
            siteAtAnchor[subIndices[0]] = buildMultiMapSite(
              members,
              null,
              isMicroByBaseIdx[firstBaseIdx] === 1,
            );
            continue;
          }

          const localRecs = new Array<AntennaRecord>(activeLen);
          const localMicroMask = new Uint8Array(activeLen);
          for (let k = 0; k < activeLen; k++) {
            const rec = valid[subIndices[k]];
            localRecs[k] = rec;
            localMicroMask[k] = isMicroByBaseIdx[indexByRecord.get(rec)!];
          }
          const localClusters = clusterMultiOperatorSitesByCompleteLinkage(
            localRecs,
            maxDistanceMeters,
            localMicroMask,
          );
          for (let c = 0; c < localClusters.length; c++) {
            const lc = localClusters[c];
            const anchorSubIdx = subIndices[lc[0]];
            if (lc.length === 1) {
              siteAtAnchor[anchorSubIdx] = buildSingleMapSite(
                localRecs[lc[0]],
                undefined,
                localMicroMask[lc[0]] === 1,
              );
            } else {
              const clusterMembers = new Array<AntennaRecord>(lc.length);
              for (let k = 0; k < lc.length; k++) {
                clusterMembers[k] = localRecs[lc[k]];
              }
              siteAtAnchor[anchorSubIdx] = buildMultiMapSite(
                clusterMembers,
                null,
                localMicroMask[lc[0]] === 1,
              );
            }
          }
        }
      }

      const sites: MapSiteEntry[] = [];
      for (let i = 0; i < validCount; i++) {
        const site = siteAtAnchor[i];
        if (site !== undefined) {
          sites.push(site);
        } else if (handledSubIdx[i] === 0) {
          const baseIdx = indexByRecord.get(valid[i])!;
          sites.push(
            buildSingleMapSite(
              valid[i],
              undefined,
              isMicroByBaseIdx[baseIdx] === 1,
            ),
          );
        }
      }
      return sites;
    }
  }

  return groupColocatedAntennasForMapUnindexed(valid, maxDistanceMeters);
}


