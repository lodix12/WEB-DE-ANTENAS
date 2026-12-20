import type { StyleSpecification } from 'maplibre-gl';

export type OperatorKey =
  | 'movistar'
  | 'vodafone'
  | 'orange'
  | 'digi'
  | 'otros';

export interface ConcesionBanda {
  /** Código/Referencia oficial de la concesión en MINETUR (ej. "M M -2205199") */
  ref: string;
  /** Rango exacto declarado en MINETUR sin abreviación (ej. "3460.00 - 3600.00") */
  freq: string;
}

export interface AntennaRecord {
  /** Identificador único oficial, ej. "TELEFONICA MOVILES ESPAÑA, S.A.U. - 3600449" */
  id: string;
  /** Gis_ID oficial numérico/alfanumérico, ej. "3600449" */
  gid: string;
  /** Clave normalizada del operador */
  op: OperatorKey;
  /** Razón social original en Infoantenas (MINETUR) */
  opRaw: string;
  /** Latitud WGS84 en grados decimales */
  lat: number;
  /** Longitud WGS84 en grados decimales */
  lon: number;
  /** Dirección postal (calle, polígono, parcela, número) */
  dir: string;
  /** Municipio oficial extraído */
  mun: string;
  /** Provincia oficial normalizada */
  prov: string;
  /** Gis_IDs originales fusionados cuando se agrupan declaraciones duplicadas de una misma operadora en 1 sola entidad (Vodafone < 35 m, Xfera en Orange, mismo operador no-Telefónica < 18 m o mismo operador en la misma coordenada exacta, salvo dos Telefónica con N78) */
  mergedGids?: string[];
  /** Bandas comerciales activas en MHz extraídas de detalleEstacion.do (ej. ["700 MHz", "800 MHz", "1800 MHz", "3500 MHz"]) */
  bandas?: string[];
  /** Rangos exactos de frecuencias asignadas en MHz en detalleEstacion.do (ej. ["935.10 - 949.90", "3460.00 - 3600.00"]) */
  frecuencias?: string[];
  /** Concesiones individuales (Referencia + Frecuencia exacta) en detalleEstacion.do */
  concesiones?: ConcesionBanda[];
  /** Marca temporal ISO 8601 UTC del último escaneo de bandas de esta estación */
  bandsScannedAt?: string;
  /** Indica si la estación procede del histórico de antenas completamente eliminadas (modo cementerio) */
  eliminated?: boolean;
  /** Fecha formateada de eliminación de la estación ("DD/MM/YYYY HH:MM:SS") */
  eliminatedFecha?: string;
  /** Marca temporal ISO 8601 UTC del escaneo en el que se registró la eliminación */
  eliminatedScannedAt?: string;
}

export interface OperatorSummary {
  key: OperatorKey;
  name: string;
  count: number;
  legalEntities: string[];
}

export interface ProvinceSummary {
  provincia: string;
  count: number;
  byOperator: Partial<Record<OperatorKey, number>>;
}

export interface CrawlStats {
  requestsCount: number;
  durationSeconds: number;
  gridBoxesVisited: number;
  subdividedBoxes: number;
  zoomParam: number;
  delaySeconds: number;
  isPartialSeed?: boolean;
  /** Declaraciones duplicadas de Vodafone (< 35 m) fusionadas en una única antena */
  vodafoneFusedDuplicates?: number;
  /** Declaraciones colocalizadas o de idéntico Gis_ID de Xfera fusionadas en Orange */
  xferaFusedIntoOrange?: number;
  /** Declaraciones duplicadas de una misma operadora en la misma coordenada exacta (incluyendo Orange y Telefónica, salvo parejas Telefónica donde cada una tiene N78) fusionadas */
  exactCoordFusedDuplicates?: number;
  /** Declaraciones duplicadas de una misma operadora no-Telefónica (< 18 m) fusionadas en una única antena */
  sameOperatorNearbyFusedDuplicates?: number;
  /** Número de antenas del JSON que ya disponen de sus bandas/frecuencias extraídas */
  bandsPopulatedCount?: number;
  /** Peticiones a detalleEstacion.do realizadas en la última sincronización de bandas */
  bandRequestsCount?: number;
  /** Cajas del censo que alcanzaron el tope máximo de profundidad con >= 1000 entidades */
  cappedAtMaxDepthBoxes?: number;
  /** GIDs aislados fallidos preservando bandas previas (<= 20) */
  failedGids?: string[];
  /** Motivo de cierre del enriquecimiento de bandas */
  stopReason?: string;
}

export interface AntenasDataset {
  /** Versión del esquema JSON propio (`1` legado con bandas/frecuencias o `2` compacto hidratado desde concesiones) */
  schemaVersion?: 1 | 2;
  /** Marca temporal ISO 8601 UTC de generación del JSON */
  updatedAt: string;
  /** URL base oficial de Infoantenas */
  sourceUrl: string;
  /** Número total de estaciones únicas registradas */
  total: number;
  /** Métricas de la recolección iterativa por coordenadas */
  crawlStats: CrawlStats;
  /** Resumen agregado por operador */
  operators: Record<OperatorKey, OperatorSummary>;
  /** Resumen agregado por provincia ordenado por número de antenas */
  provinces: ProvinceSummary[];
  /** Listado completo sin duplicados de antenas móviles de España */
  antenas: AntennaRecord[];
}

export type NovedadTipo = 'antena' | 'frecuencia';

export interface NovedadRecord {
  /** Identificador único determinista de la novedad */
  id: string;
  /** Tipo de novedad: antena nueva o frecuencia nueva */
  tipo: NovedadTipo;
  /** Clave normalizada del operador asociado */
  op: OperatorKey;
  /** Razón social original declarada en MINETUR */
  opRaw: string;
  /** Código asociado a la antena (Gis_ID, ej. "2800006"), enlazado al mapa */
  codigo: string;
  /** Identificador completo de la antena en antenas.json para enfoque exacto en el mapa */
  antennaId: string;
  /** Código oficial asociado a la frecuencia/banda nueva (Referencia MINETUR, ej. "M M -2205199"), o "" si es antena nueva */
  codigoBanda: string;
  /** Frecuencia exacta declarada en la página del ministerio con rango completo sin abreviación (ej. "3460.00 - 3600.00 MHz"), o "" si es antena nueva */
  frecuencia: string;
  /** Ciudad / municipio de la antena o frecuencia nueva */
  ubicacion: string;
  /** Provincia normalizada */
  prov?: string;
  /** Identificador del lote/ejecución de escaneo en el que se detectó la novedad */
  scanId?: string;
  /** Marca temporal ISO 8601 UTC exacta del escaneo */
  scannedAt: string;
  /** Fecha formateada en Dia/Mes/Año y hora exacta (Europe/Madrid): "DD/MM/YYYY HH:MM:SS" */
  fecha: string;
}

export interface NovedadesDataset {
  /** Marca temporal ISO 8601 UTC de generación del archivo de novedades */
  updatedAt: string;
  /** Identificador del lote/ejecución de escaneo */
  scanId: string;
  /** Marca temporal ISO 8601 UTC del escaneo anterior frente al que se ha comparado */
  previousScanAt: string | null;
  /** Si el escaneo fue forzado como línea base sin contabilizar novedades */
  isBaselineScan?: boolean;
  /** Total de filas de novedades */
  total: number;
  /** Total de antenas nuevas respecto al escaneo anterior */
  antenasNuevas: number;
  /** Total de frecuencias nuevas respecto al escaneo anterior */
  frecuenciasNuevas: number;
  /** Listado de antenas y frecuencias nuevas respecto al escaneo anterior */
  novedades: NovedadRecord[];
}

export type EliminacionTipo = 'antena' | 'frecuencia';

export interface EliminacionRecord {
  /** Identificador único determinista de la eliminación */
  id: string;
  /** Tipo de eliminación: antena retirada o frecuencia retirada */
  tipo: EliminacionTipo;
  /** Clave normalizada del operador asociado */
  op: OperatorKey;
  /** Razón social original declarada en MINETUR */
  opRaw: string;
  /** Código asociado a la antena (Gis_ID, ej. "2800006") */
  codigo: string;
  /** Identificador completo de la antena en antenas.json */
  antennaId: string;
  /** Código oficial asociado a la frecuencia/banda retirada (Referencia MINETUR), o "" si es antena retirada */
  codigoBanda: string;
  /** Frecuencia exacta retirada con rango completo sin abreviación, o "" si es antena retirada */
  frecuencia: string;
  /** Ciudad / municipio de la antena o frecuencia retirada */
  ubicacion: string;
  /** Provincia normalizada */
  prov?: string;
  /** Última latitud WGS84 conocida para localizar el emplazamiento en el mapa */
  lat?: number;
  /** Última longitud WGS84 conocida para localizar el emplazamiento en el mapa */
  lon?: number;
  /** Identificador del lote/ejecución de escaneo en el que se detectó la eliminación */
  scanId?: string;
  /** Marca temporal ISO 8601 UTC exacta del escaneo */
  scannedAt: string;
  /** Fecha formateada en Dia/Mes/Año y hora exacta (Europe/Madrid): "DD/MM/YYYY HH:MM:SS" */
  fecha: string;
  /** Indica si la antena aún existe en el censo oficial vigente (precalculado en eliminaciones.json) */
  stillExistsInCensus?: boolean;
}

export interface EliminacionesDataset {
  /** Marca temporal ISO 8601 UTC de generación del archivo de eliminaciones */
  updatedAt: string;
  /** Identificador del lote/ejecución de escaneo */
  scanId: string;
  /** Marca temporal ISO 8601 UTC del escaneo anterior frente al que se ha comparado */
  previousScanAt: string | null;
  /** Si el escaneo fue forzado como línea base sin contabilizar eliminaciones */
  isBaselineScan?: boolean;
  /** Total de filas de eliminaciones */
  total: number;
  /** Total de antenas eliminadas */
  antenasEliminadas: number;
  /** Total de frecuencias eliminadas */
  frecuenciasEliminadas: number;
  /** Listado histórico permanente de antenas y frecuencias eliminadas */
  eliminaciones: EliminacionRecord[];
}

export type ScanLifecycleState =
  | 'running'
  | 'handoff'
  | 'completed'
  | 'stopped'
  | 'idle';

export type ScanPhase = 'censo' | 'frecuencias';

export type ScanMode = 'rapido' | 'completo';

export interface ScanStatusPayload {
  /** Versión del esquema de telemetría en vivo */
  schemaVersion: number;
  /** Estado actual del proceso de escaneo */
  state: ScanLifecycleState;
  /** Identificador de ejecución de GitHub Actions (run_id) */
  scanId: string;
  /** Origen del disparo: 'schedule' (diario 00:05) o 'workflow_dispatch' (forzado manual) */
  trigger: string;
  /** Si el escaneo registra novedades (false en escaneos forzados de línea base) */
  recordNovedades: boolean;
  /** Tramo secuencial en ejecución (ej. "1/4", "2/4", "3/4", "4/4") */
  part: string;
  /** Fase activa: barrido inicial del censo o enriquecimiento de bandas/frecuencias */
  phase: ScanPhase;
  /** Marca temporal ISO 8601 UTC de inicio del ciclo de escaneo */
  startedAt: string;
  /** Marca temporal ISO 8601 UTC del último latido publicado */
  updatedAt: string;
  /** Cuadrículas GeoJSON visitadas durante la fase de censo */
  censusBoxesVisited: number;
  /** Estimación total de cuadrículas GeoJSON en el barrido nacional */
  estimatedCensusBoxes: number;
  /** Antenas descubiertas durante la fase de censo */
  discoveredAntennas: number;
  /** Número de antenas escaneadas en el ciclo actual */
  scannedAntennas: number;
  /** Número total de antenas objetivo en el censo nacional */
  totalAntennas: number;
  /** Porcentaje global de avance (0.00 - 100.00) */
  percent: number;
  /** Secuencia monotónica de publicación de deltas en vivo */
  deltaSeq?: number;
  /** Número de bloques inmutables sellados en scan-status (live-chunk-0..N-1.json) */
  chunkCount?: number;
  /** Total acumulado de antenas nuevas emitidas en el flujo en vivo */
  liveNewAntennasCount?: number;
  /** Total acumulado de estaciones enriquecidas con bandas en el flujo en vivo */
  liveUpdatedAntennasCount?: number;
  /** Total acumulado de filas de novedades emitidas en el flujo en vivo */
  liveNovedadesCount?: number;
  /** Total acumulado de filas de eliminaciones emitidas en el flujo en vivo */
  liveEliminacionesCount?: number;
  /** Cadencia real medida de peticiones HTTP por segundo en el escáner */
  requestsPerSecond?: number;
  /** Marca temporal ISO 8601 UTC del dataset estático generado al completar el escaneo */
  completedDatasetUpdatedAt?: string;
  /** Modo de escaneo solicitado o ejecutado (`rapido` o `completo`) */
  scanMode?: ScanMode;
  /** Indica que el escaneo completado terminó con 0 cambios semánticos sin commit ni redespliegue */
  noChanges?: boolean;
  /** Marca temporal ISO 8601 UTC de la última comprobación completada */
  checkedAt?: string;
  /** Número de GIDs fallidos tras reintentos en la última ejecución */
  failedGidsCount?: number;
  /** Motivo de cierre del enriquecimiento de bandas */
  stopReason?: string;
}

export interface LiveBandPatch {
  id: string;
  gid: string;
  mergedGids?: string[];
  bandas: string[];
  frecuencias: string[];
  concesiones: ConcesionBanda[];
  bandsScannedAt: string;
}

export interface LiveScanDeltaChunk {
  schemaVersion: number;
  scanId: string;
  seq: number;
  chunkIndex: number;
  isTail: boolean;
  updatedAt: string;
  recordNovedades: boolean;
  previousScanAt: string | null;
  replacesNewAntennas?: boolean;
  newAntennas: AntennaRecord[];
  bandPatches: LiveBandPatch[];
  novedades: NovedadRecord[];
  removedAntennaIds?: string[];
  eliminaciones?: EliminacionRecord[];
}

export interface OperatorMeta {
  key: OperatorKey;
  name: string;
  shortName: string;
  color: string;
  softBg: string;
  description: string;
}

export const OPERATOR_ORDER: OperatorKey[] = [
  'movistar',
  'orange',
  'vodafone',
  'digi',
  'otros',
];

export const OPERATOR_META: Record<OperatorKey, OperatorMeta> = {
  movistar: {
    key: 'movistar',
    name: 'Movistar (Telefónica)',
    shortName: 'Movistar',
    color: '#0066CC',
    softBg: 'rgba(0, 102, 204, 0.12)',
    description: 'Telefónica Móviles España, S.A.U.',
  },
  orange: {
    key: 'orange',
    name: 'Orange (MasOrange)',
    shortName: 'Orange',
    color: '#EA580C',
    softBg: 'rgba(234, 88, 12, 0.12)',
    description: 'Orange Espagne, S.A.U. · Xfera Móviles, S.A.U.',
  },
  vodafone: {
    key: 'vodafone',
    name: 'Vodafone España',
    shortName: 'Vodafone',
    color: '#DC2626',
    softBg: 'rgba(220, 38, 38, 0.12)',
    description: 'Vodafone España, S.A.U.',
  },
  digi: {
    key: 'digi',
    name: 'DIGI Spain',
    shortName: 'DIGI',
    color: '#7C3AED',
    softBg: 'rgba(124, 58, 237, 0.14)',
    description: 'DS Mobile Networks, S.L.',
  },
  otros: {
    key: 'otros',
    name: 'Otros Operadores',
    shortName: 'Otros',
    color: '#64748B',
    softBg: 'rgba(100, 116, 139, 0.14)',
    description: 'Operadores regionales e infraestructuras especiales',
  },
};

const XFERA_LEGAL_ENTITY_TOKENS = [
  'XFERA',
  'MASMOVIL',
  'YOIGO',
  'EUSKALTEL',
  'R CABLE',
  'TELECABLE',
  'RETEVISION MOVIL',
] as const;

const XFERA_LEGAL_ENTITY_CACHE = new Map<string, boolean>();
const XFERA_LEGAL_ENTITY_CACHE_MAX_SIZE = 512;

const VALID_OPERATOR_KEYS = new Set<string>(OPERATOR_ORDER);

/**
 * Determina si una razón social declarada en MINETUR pertenece a entidades integradas en
 * Orange (MasOrange): XFERA MÓVILES, S.A.U. (Yoigo / Grupo MásMóvil / Euskaltel / R Cable /
 * Telecable) o Retevisión Móvil (antigua razón social de Orange/Amena, sin capturar Retevisión I / Cellnex).
 */
export function isXferaLegalEntity(opRaw: string): boolean {
  if (typeof opRaw !== 'string' || !opRaw) return false;
  const cached = XFERA_LEGAL_ENTITY_CACHE.get(opRaw);
  if (cached !== undefined) {
    return cached;
  }
  const upperAscii = opRaw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  let matched = false;
  for (let i = 0; i < XFERA_LEGAL_ENTITY_TOKENS.length; i++) {
    if (upperAscii.includes(XFERA_LEGAL_ENTITY_TOKENS[i])) {
      matched = true;
      break;
    }
  }
  if (XFERA_LEGAL_ENTITY_CACHE.size >= XFERA_LEGAL_ENTITY_CACHE_MAX_SIZE) {
    XFERA_LEGAL_ENTITY_CACHE.clear();
  }
  XFERA_LEGAL_ENTITY_CACHE.set(opRaw, matched);
  return matched;
}

/**
 * Normaliza cualquier clave de operador (incluyendo el valor heredado `'masmovil'` o razones
 * sociales de Xfera) al conjunto canónico de 5 operadores (`OperatorKey`), o `null` si es inválida.
 */
export function normalizeOperatorKeyInput(
  op: unknown,
  opRaw?: unknown,
): OperatorKey | null {
  if (
    op === 'masmovil' ||
    (typeof opRaw === 'string' && isXferaLegalEntity(opRaw))
  ) {
    return 'orange';
  }
  if (typeof op === 'string' && VALID_OPERATOR_KEYS.has(op)) {
    return op as OperatorKey;
  }
  return null;
}

/**
 * Infiere la clave normalizada de operador a partir del identificador completo `antenna.id`
 * (ej. `"TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001"` -> `'movistar'`).
 */
export function inferOperatorKeyFromAntennaId(id: string): OperatorKey | null {
  const trimmed = id.trim();
  if (!trimmed) return null;
  if (isXferaLegalEntity(trimmed)) return 'orange';
  const norm = trimmed
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  if (norm.includes('TELEFONICA') || norm.includes('MOVISTAR')) {
    return 'movistar';
  }
  if (norm.includes('VODAFONE') || norm.includes('AIRTEL')) {
    return 'vodafone';
  }
  if (norm.includes('ORANGE')) {
    return 'orange';
  }
  if (/\bDIGI\b/.test(norm) || norm.includes('DS MOBILE')) {
    return 'digi';
  }
  return null;
}

/**
 * Normaliza la razón social de un operador regional (`op === 'otros'`) para distinguir
 * con precisión cuándo dos declaraciones pertenecen realmente a la misma operadora.
 */
export function normalizeOtrosOperatorIdentity(opRaw: string): string {
  if (typeof opRaw !== 'string' || !opRaw) return '';
  return opRaw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Construye una clave canónica de identidad de operadora para detectar cuándo dos
 * declaraciones pertenecen a la misma operadora (normalizando Xfera/MásMóvil en `'orange'`
 * y distinguiendo por razón social normalizada los operadores regionales en `'otros'`).
 */
export function buildSameOperatorIdentityKey(
  ant: Pick<AntennaRecord, 'op' | 'opRaw'>,
): string {
  const rawOp = ant.op;
  if (
    rawOp === 'movistar' ||
    rawOp === 'orange' ||
    rawOp === 'vodafone' ||
    rawOp === 'digi'
  ) {
    return rawOp;
  }
  const normalizedOp = normalizeOperatorKeyInput(rawOp, ant.opRaw) ?? rawOp;
  if (normalizedOp === 'otros') {
    return `otros::${normalizeOtrosOperatorIdentity(ant.opRaw)}`;
  }
  return normalizedOp;
}

/**
 * Construye la clave exacta `(operadora, lat, lon)` para detectar declaraciones
 * duplicadas de una misma operadora en la misma coordenada exacta WGS84.
 * Devuelve `null` si las coordenadas no son finitas.
 */
export function buildSameOperatorExactCoordKey(
  ant: Pick<AntennaRecord, 'op' | 'opRaw' | 'lat' | 'lon'>,
): string | null {
  if (!Number.isFinite(ant.lat) || !Number.isFinite(ant.lon)) {
    return null;
  }
  const latNorm = ant.lat === 0 ? 0 : ant.lat;
  const lonNorm = ant.lon === 0 ? 0 : ant.lon;
  return `${buildSameOperatorIdentityKey(ant)}|${latNorm}|${lonNorm}`;
}

const N78_FREQ_NUM_TOKEN_RE = /\d+(?:[.,]\d+)?/g;
const N78_GHZ_UNIT_RE = /ghz/i;
const N78_DIRECT_CODE_RE = /^n78(?:\s*\+)?$/i;

function frequencyTextMatchesN78(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (N78_DIRECT_CODE_RE.test(trimmed)) {
    return true;
  }
  N78_FREQ_NUM_TOKEN_RE.lastIndex = 0;
  const m1 = N78_FREQ_NUM_TOKEN_RE.exec(trimmed);
  if (!m1) return false;
  const m2 = N78_FREQ_NUM_TOKEN_RE.exec(trimmed);
  const a = Number(m1[0].replace(',', '.'));
  const b = m2 ? Number(m2[0].replace(',', '.')) : a;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;

  let lo = a <= b ? a : b;
  let hi = a <= b ? b : a;
  if (N78_GHZ_UNIT_RE.test(trimmed) && hi < 1000) {
    lo *= 1000;
    hi *= 1000;
  }
  return lo >= 3300 && hi <= 3900;
}

/**
 * Indica si una estación dispone de banda N78 (3500 MHz / 3,3–3,9 GHz) en sus
 * campos `bandas`, `frecuencias` o `concesiones`.
 */
export function antennaHasN78Band(
  ant: Pick<AntennaRecord, 'bandas' | 'frecuencias' | 'concesiones'>,
): boolean {
  const { bandas, frecuencias, concesiones } = ant;
  if (bandas) {
    for (let i = 0; i < bandas.length; i++) {
      if (frequencyTextMatchesN78(bandas[i])) {
        return true;
      }
    }
  }
  if (frecuencias) {
    for (let i = 0; i < frecuencias.length; i++) {
      if (frequencyTextMatchesN78(frecuencias[i])) {
        return true;
      }
    }
  }
  if (concesiones) {
    for (let i = 0; i < concesiones.length; i++) {
      if (frequencyTextMatchesN78(concesiones[i].freq)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Regla de excepción de Telefónica (Movistar): si 2 o más antenas de Telefónica en la
 * misma coordenada exacta disponen cada una de banda N78 (3500 MHz), NO deben fusionarse.
 */
export function shouldSkipExactCoordSameOperatorFusion(
  group: ReadonlyArray<
    Pick<AntennaRecord, 'op' | 'opRaw' | 'bandas' | 'frecuencias' | 'concesiones'>
  >,
): boolean {
  if (group.length < 2) return false;
  const firstOp =
    normalizeOperatorKeyInput(group[0].op, group[0].opRaw) ?? group[0].op;
  if (firstOp !== 'movistar') {
    return false;
  }
  let n78Count = 0;
  for (let i = 0; i < group.length; i++) {
    if (antennaHasN78Band(group[i])) {
      n78Count++;
      if (n78Count >= 2) {
        return true;
      }
    }
  }
  return false;
}

export interface OpenFreeMapStyleOption {
  id:
    | 'osm'
    | 'google-standard'
    | 'google-hybrid'
    | 'positron'
    | 'liberty'
    | 'bright'
    | 'dark'
    | 'fiord';
  label: string;
  description: string;
  url: string;
  isDark: boolean;
}

export const OSM_RETINA_TILE_URL =
  'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

export const OSM_DARK_PROTOCOL = 'osm-dark';

export const OSM_RETINA_DARK_TILE_URL =
  'osm-dark://tile.openstreetmap.org/{z}/{x}/{y}.png';

export const OSM_STANDARD_TILE_URL = OSM_RETINA_TILE_URL;

export const OSM_RETINA_TILE_SIZE = 64;

export const OSM_RETINA_MAX_NATIVE_ZOOM = 19;

export const GOOGLE_MAPS_TILE_SCALE = 4;

export const GOOGLE_MAPS_NATIVE_TILE_PX = 256 * GOOGLE_MAPS_TILE_SCALE;

export const GOOGLE_MAPS_TILE_SIZE = 128;

export const GOOGLE_MAPS_MAX_NATIVE_ZOOM = 21;

export const GOOGLE_MAPS_HYBRID_MAX_NATIVE_ZOOM = 20;

export const DEFAULT_GOOGLE_TRANSIT_ENABLED = true;

export const DEFAULT_GOOGLE_DARK_ENABLED = false;

export const DEFAULT_OSM_DARK_ENABLED = false;

export type GoogleMapsStyleId = 'google-standard' | 'google-hybrid';

export interface ResolveMapStyleOptions {
  /** Mostrar la capa oficial de transporte público de Google Maps (Metro, Metro Ligero y Renfe Cercanías) */
  googleTransit?: boolean;
  /** Activar el modo oscuro nocturno en Google Maps estándar (sin afectar a Google Satélite) */
  googleDark?: boolean;
  /** Activar el modo oscuro en OpenStreetMap Retina (teselas oscurecidas vía protocolo `osm-dark://`) */
  osmDark?: boolean;
}

/**
 * Paleta oficial Night Mode de Google Maps codificada para el parámetro `apistyle`
 * del endpoint `mt0-mt3.google.com/vt` (`s.t:<feature>|s.e:<element>|p.c:#ff<rrggbb>`).
 * Compatible tanto con `lyrs=m` como con `lyrs=m,transit`.
 *
 * IMPORTANTE: el fondo oscuro NO se aplica con `s.t:0|s.e:g` (todas las entidades)
 * ni con `s.t:4|s.e:g` (todo `transit`), porque en las teselas rasterizadas esas
 * reglas también repintan la geometría de las líneas de Metro, Metro Ligero y
 * Renfe Cercanías de `lyrs=m,transit` con el mismo color del suelo y las vuelven
 * invisibles. Por eso el fondo se aplica sólo a administrativo (1), POI (2) y
 * paisaje (5), y de `transit` sólo se oscurecen las estaciones (66) y el borde
 * blanco de las líneas (65, `g.s`), conservando sus colores oficiales.
 *
 * Detalle a alto zoom:
 * - `landscape.man_made` (`s.t:81`) usa relleno (`g.f`) y contorno (`g.s`)
 *   diferenciados respecto al suelo base (`s.t:5`) para que no se aplanen las
 *   huellas de edificios, patios interiores ni fachadas escalonadas.
 * - Los recintos de puntos de interés (`s.t:2`) separan relleno (`g.f`) y borde
 *   (`g.s`) para distinguir plazas y zonas comerciales del fondo.
 * - Las vías arteriales (`s.t:50`) y locales (`s.t:51`) declaran relleno y borde
 *   propios tras `s.t:3` (y antes de autopistas `s.t:49`) para preservar la
 *   jerarquía viaria urbana en modo oscuro.
 */
const GOOGLE_MAPS_DARK_APISTYLE_RAW = [
  's.t:1|s.e:g|p.c:#ff242f3e',
  's.t:2|s.e:g.f|p.c:#ff283444',
  's.t:2|s.e:g.s|p.c:#ff39495f',
  's.t:5|s.e:g|p.c:#ff202b3a',
  's.t:81|s.e:g.f|p.c:#ff2c3a4c',
  's.t:81|s.e:g.s|p.c:#ff465a74',
  's.t:0|s.e:l.t.s|p.c:#ff242f3e',
  's.t:0|s.e:l.t.f|p.c:#ff746855',
  's.t:19|s.e:l.t.f|p.c:#ffd59563',
  's.t:2|s.e:l.t.f|p.c:#ffd59563',
  's.t:40|s.e:g|p.c:#ff263c3f',
  's.t:40|s.e:l.t.f|p.c:#ff6b9a76',
  's.t:3|s.e:g|p.c:#ff38414e',
  's.t:3|s.e:g.s|p.c:#ff212a37',
  's.t:3|s.e:l.t.f|p.c:#ff9ca5b3',
  's.t:50|s.e:g.f|p.c:#ff465365',
  's.t:50|s.e:g.s|p.c:#ff1d2530',
  's.t:51|s.e:g.f|p.c:#ff36404e',
  's.t:51|s.e:g.s|p.c:#ff232c39',
  's.t:49|s.e:g|p.c:#ff746855',
  's.t:49|s.e:g.s|p.c:#ff1f2835',
  's.t:49|s.e:l.t.f|p.c:#fff3d19c',
  's.t:66|s.e:g|p.c:#ff2f3948',
  's.t:65|s.e:g.s|p.c:#ff242f3e',
  's.t:66|s.e:l.t.f|p.c:#ffd59563',
  's.t:6|s.e:g|p.c:#ff17263c',
  's.t:6|s.e:l.t.f|p.c:#ff515c6d',
  's.t:6|s.e:l.t.s|p.c:#ff17263c',
].join(',');

export const GOOGLE_MAPS_DARK_APISTYLE = encodeURIComponent(
  GOOGLE_MAPS_DARK_APISTYLE_RAW,
);

export const GOOGLE_MAPS_STANDARD_TILE_URL =
  'https://mt0.google.com/vt/lyrs=m&hl=es&x={x}&y={y}&z={z}&scale=4';

export const GOOGLE_MAPS_STANDARD_TILE_URLS: readonly string[] = [
  'https://mt0.google.com/vt/lyrs=m&hl=es&x={x}&y={y}&z={z}&scale=4',
  'https://mt1.google.com/vt/lyrs=m&hl=es&x={x}&y={y}&z={z}&scale=4',
  'https://mt2.google.com/vt/lyrs=m&hl=es&x={x}&y={y}&z={z}&scale=4',
  'https://mt3.google.com/vt/lyrs=m&hl=es&x={x}&y={y}&z={z}&scale=4',
];

export const GOOGLE_MAPS_STANDARD_TRANSIT_TILE_URL =
  'https://mt0.google.com/vt/lyrs=m,transit&hl=es&x={x}&y={y}&z={z}&scale=4';

export const GOOGLE_MAPS_STANDARD_TRANSIT_TILE_URLS: readonly string[] = [
  'https://mt0.google.com/vt/lyrs=m,transit&hl=es&x={x}&y={y}&z={z}&scale=4',
  'https://mt1.google.com/vt/lyrs=m,transit&hl=es&x={x}&y={y}&z={z}&scale=4',
  'https://mt2.google.com/vt/lyrs=m,transit&hl=es&x={x}&y={y}&z={z}&scale=4',
  'https://mt3.google.com/vt/lyrs=m,transit&hl=es&x={x}&y={y}&z={z}&scale=4',
];

export const GOOGLE_MAPS_STANDARD_DARK_TILE_URL =
  `https://mt0.google.com/vt/lyrs=m&hl=es&x={x}&y={y}&z={z}&scale=4&apistyle=${GOOGLE_MAPS_DARK_APISTYLE}`;

export const GOOGLE_MAPS_STANDARD_DARK_TILE_URLS: readonly string[] = [
  `https://mt0.google.com/vt/lyrs=m&hl=es&x={x}&y={y}&z={z}&scale=4&apistyle=${GOOGLE_MAPS_DARK_APISTYLE}`,
  `https://mt1.google.com/vt/lyrs=m&hl=es&x={x}&y={y}&z={z}&scale=4&apistyle=${GOOGLE_MAPS_DARK_APISTYLE}`,
  `https://mt2.google.com/vt/lyrs=m&hl=es&x={x}&y={y}&z={z}&scale=4&apistyle=${GOOGLE_MAPS_DARK_APISTYLE}`,
  `https://mt3.google.com/vt/lyrs=m&hl=es&x={x}&y={y}&z={z}&scale=4&apistyle=${GOOGLE_MAPS_DARK_APISTYLE}`,
];

export const GOOGLE_MAPS_STANDARD_DARK_TRANSIT_TILE_URL =
  `https://mt0.google.com/vt/lyrs=m,transit&hl=es&x={x}&y={y}&z={z}&scale=4&apistyle=${GOOGLE_MAPS_DARK_APISTYLE}`;

export const GOOGLE_MAPS_STANDARD_DARK_TRANSIT_TILE_URLS: readonly string[] = [
  `https://mt0.google.com/vt/lyrs=m,transit&hl=es&x={x}&y={y}&z={z}&scale=4&apistyle=${GOOGLE_MAPS_DARK_APISTYLE}`,
  `https://mt1.google.com/vt/lyrs=m,transit&hl=es&x={x}&y={y}&z={z}&scale=4&apistyle=${GOOGLE_MAPS_DARK_APISTYLE}`,
  `https://mt2.google.com/vt/lyrs=m,transit&hl=es&x={x}&y={y}&z={z}&scale=4&apistyle=${GOOGLE_MAPS_DARK_APISTYLE}`,
  `https://mt3.google.com/vt/lyrs=m,transit&hl=es&x={x}&y={y}&z={z}&scale=4&apistyle=${GOOGLE_MAPS_DARK_APISTYLE}`,
];

export const GOOGLE_MAPS_HYBRID_TILE_URL =
  'https://mt0.google.com/vt/lyrs=y&hl=es&x={x}&y={y}&z={z}&scale=4';

export const GOOGLE_MAPS_HYBRID_TILE_URLS: readonly string[] = [
  'https://mt0.google.com/vt/lyrs=y&hl=es&x={x}&y={y}&z={z}&scale=4',
  'https://mt1.google.com/vt/lyrs=y&hl=es&x={x}&y={y}&z={z}&scale=4',
  'https://mt2.google.com/vt/lyrs=y&hl=es&x={x}&y={y}&z={z}&scale=4',
  'https://mt3.google.com/vt/lyrs=y&hl=es&x={x}&y={y}&z={z}&scale=4',
];

export const GOOGLE_MAPS_HYBRID_TRANSIT_TILE_URL =
  'https://mt0.google.com/vt/lyrs=y,transit&hl=es&x={x}&y={y}&z={z}&scale=4';

export const GOOGLE_MAPS_HYBRID_TRANSIT_TILE_URLS: readonly string[] = [
  'https://mt0.google.com/vt/lyrs=y,transit&hl=es&x={x}&y={y}&z={z}&scale=4',
  'https://mt1.google.com/vt/lyrs=y,transit&hl=es&x={x}&y={y}&z={z}&scale=4',
  'https://mt2.google.com/vt/lyrs=y,transit&hl=es&x={x}&y={y}&z={z}&scale=4',
  'https://mt3.google.com/vt/lyrs=y,transit&hl=es&x={x}&y={y}&z={z}&scale=4',
];

export function isGoogleMapsStyleId(
  styleId?: OpenFreeMapStyleOption['id'] | string | null,
): styleId is GoogleMapsStyleId {
  return styleId === 'google-standard' || styleId === 'google-hybrid';
}

export function getGoogleMapsSourceId(
  styleId: GoogleMapsStyleId,
): 'google-standard-raster' | 'google-hybrid-raster' {
  return styleId === 'google-hybrid'
    ? 'google-hybrid-raster'
    : 'google-standard-raster';
}

export function getGoogleMapsTileUrls(
  styleId: GoogleMapsStyleId,
  showTransit: boolean,
  darkMode?: boolean,
): readonly string[] {
  if (styleId === 'google-hybrid') {
    return showTransit
      ? GOOGLE_MAPS_HYBRID_TRANSIT_TILE_URLS
      : GOOGLE_MAPS_HYBRID_TILE_URLS;
  }
  if (darkMode === true) {
    return showTransit
      ? GOOGLE_MAPS_STANDARD_DARK_TRANSIT_TILE_URLS
      : GOOGLE_MAPS_STANDARD_DARK_TILE_URLS;
  }
  return showTransit
    ? GOOGLE_MAPS_STANDARD_TRANSIT_TILE_URLS
    : GOOGLE_MAPS_STANDARD_TILE_URLS;
}

const OSM_RETINA_TILE_URLS: readonly string[] = [OSM_RETINA_TILE_URL];

const OSM_RETINA_DARK_TILE_URLS: readonly string[] = [OSM_RETINA_DARK_TILE_URL];

export function getOsmRetinaTileUrls(darkMode?: boolean): readonly string[] {
  return darkMode === true ? OSM_RETINA_DARK_TILE_URLS : OSM_RETINA_TILE_URLS;
}

export function isEffectiveDarkMapStyle(
  option: Pick<OpenFreeMapStyleOption, 'id' | 'isDark'>,
  options?: Pick<ResolveMapStyleOptions, 'googleDark' | 'osmDark'>,
): boolean {
  if (option.id === 'google-standard' && options?.googleDark === true) {
    return true;
  }
  if (option.id === 'osm' && options?.osmDark === true) {
    return true;
  }
  return option.isDark;
}

export const GOOGLE_MAPS_ATTRIBUTION =
  '© <a href="https://www.google.com/maps" target="_blank" rel="noopener noreferrer">Google Maps</a>';

export const OPENFREEMAP_GLYPHS_URL =
  'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';

export const OSM_RETINA_ATTRIBUTION =
  '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

export const OSM_STANDARD_ATTRIBUTION = OSM_RETINA_ATTRIBUTION;

/**
 * Construye la especificación MapLibre GL v8 de teselas oficiales de OpenStreetMap
 * en modo Retina 4× (`tileSize: 64`, `OSM_RETINA_TILE_SIZE`).
 *
 * - `tileSize: 64` activa la máxima densidad Retina 4× en MapLibre
 *   (`z = round(zoom + log2(512 / 64)) = round(zoom + 3)`), proyectando teselas PNG
 *   oficiales OSM de `256×256px` en `64×64 CSS px` (relación 4:1 con mipmaps WebGL y
 *   supermuestreo SSAA 2×–3× mediante `computeHighQualityMapPixelRatio`), adelantando
 *   +2 niveles de zoom el detalle urbano respecto a `tileSize: 256` (+1 respecto a `128`).
 * - `minzoom: 0` y `maxzoom: 19` (`OSM_RETINA_MAX_NATIVE_ZOOM`) acotan el rango nativo de teselas.
 * - `glyphs: OPENFREEMAP_GLYPHS_URL` provee las fuentes `Noto Sans Regular` requeridas por las
 *   capas simbólicas WebGL de conteo de clústeres y medición de distancias.
 */
export function buildOsmRetinaStyleSpec(
  options?: ResolveMapStyleOptions,
): StyleSpecification {
  const isDark = options?.osmDark === true;
  return {
    version: 8,
    name: isDark
      ? 'OpenStreetMap Retina Oscuro (Teselas 4×)'
      : 'OpenStreetMap Retina (Teselas 4×)',
    glyphs: OPENFREEMAP_GLYPHS_URL,
    sources: {
      'osm-retina-raster': {
        type: 'raster',
        tiles: [...getOsmRetinaTileUrls(isDark)],
        tileSize: OSM_RETINA_TILE_SIZE,
        minzoom: 0,
        maxzoom: OSM_RETINA_MAX_NATIVE_ZOOM,
        attribution: OSM_RETINA_ATTRIBUTION,
      },
    },
    layers: [
      {
        id: 'osm-retina-background',
        type: 'background',
        paint: {
          'background-color': isDark ? '#0b1120' : '#f2efe9',
        },
      },
      {
        id: 'osm-retina-layer',
        type: 'raster',
        source: 'osm-retina-raster',
        minzoom: 0,
        maxzoom: 24,
        paint: {
          resampling: 'linear',
          'raster-contrast': 0.03,
          'raster-fade-duration': 150,
        },
      },
    ],
  };
}

/**
 * Alias compatible que construye la especificación MapLibre GL v8 de teselas oficiales
 * de OpenStreetMap en modo Retina 4× (`tileSize: 64`).
 */
export const buildOsmStandardStyleSpec = buildOsmRetinaStyleSpec;

/**
 * Construye la especificación MapLibre GL v8 del callejero estándar de Google Maps
 * en densidad ultra Retina 8× (`lyrs=m&hl=es&scale=4`, o `lyrs=m,transit&hl=es&scale=4`
 * con la capa oficial de transporte público: Metro, Metro Ligero y Renfe Cercanías;
 * teselas HiDPI máximas de `1024×1024px` proyectadas en `tileSize: 128` CSS px).
 *
 * - Google limita el parámetro `scale` a un máximo de `4` (`scale=8` degrada a `256×256px`),
 *   por lo que combinar `scale=4` (`1024×1024px`) con `tileSize: 128` obtiene densidad física
 *   exacta `1024 / 128 = 8×` y solicita `z = round(zoom + log2(512 / 128)) = round(zoom + 2)`,
 *   adelantando +1 nivel de zoom el detalle urbano respecto a `tileSize: 256`.
 * - Balancea peticiones en los 4 nodos `mt0`–`mt3` con `maxzoom: 21` (`GOOGLE_MAPS_MAX_NATIVE_ZOOM`)
 *   y sobreescalado suave en WebGL hasta zoom 24 para evitar teselas vacías en `z=22`.
 * - Incluye `glyphs: OPENFREEMAP_GLYPHS_URL` para las capas simbólicas de clústeres y medición.
 */
export function buildGoogleStandardStyleSpec(
  options?: ResolveMapStyleOptions,
): StyleSpecification {
  const withTransit = options?.googleTransit === true;
  const isDark = options?.googleDark === true;
  const name = isDark
    ? withTransit
      ? 'Google Maps Oscuro + Transporte (HD 8×)'
      : 'Google Maps Oscuro (HD 8×)'
    : withTransit
      ? 'Google Maps Estándar + Transporte (HD 8×)'
      : 'Google Maps Estándar (HD 8×)';
  return {
    version: 8,
    name,
    glyphs: OPENFREEMAP_GLYPHS_URL,
    sources: {
      'google-standard-raster': {
        type: 'raster',
        tiles: [...getGoogleMapsTileUrls('google-standard', withTransit, isDark)],
        tileSize: GOOGLE_MAPS_TILE_SIZE,
        minzoom: 0,
        maxzoom: GOOGLE_MAPS_MAX_NATIVE_ZOOM,
        attribution: GOOGLE_MAPS_ATTRIBUTION,
      },
    },
    layers: [
      {
        id: 'google-standard-background',
        type: 'background',
        paint: {
          'background-color': isDark ? '#0b1120' : '#e5e3df',
        },
      },
      {
        id: 'google-standard-layer',
        type: 'raster',
        source: 'google-standard-raster',
        minzoom: 0,
        maxzoom: 24,
        paint: {
          resampling: 'linear',
          'raster-fade-duration': 150,
        },
      },
    ],
  };
}

/**
 * Construye la especificación MapLibre GL v8 de la vista satélite híbrida de Google Maps
 * en densidad ultra Retina 8× (`lyrs=y&hl=es&scale=4`, o `lyrs=y,transit&hl=es&scale=4`
 * con la capa oficial de transporte público: ortofoto aérea de máxima resolución
 * con calles, vías, transporte y topónimos en español).
 *
 * - Usa los 4 nodos `mt0`–`mt3` con teselas máximas de `1024×1024px` (`scale=4`) proyectadas en
 *   `tileSize: 128` CSS px (densidad física exacta `1024 / 128 = 8×`, `z = round(zoom + 2)`).
 * - Fija `maxzoom: 20` (`GOOGLE_MAPS_HYBRID_MAX_NATIVE_ZOOM`): con `scale=4`, Google compone
 *   ortofoto del nivel `z + 2`, por lo que `z = 20` alcanza ya la resolución máxima satelital
 *   nativa `z = 22` (`1024 × 2²⁰ = 256 × 2²²`, tope a partir de zoom de cámara `18`) y evita las
 *   teselas negras que devuelve el servidor al solicitar `z = 21` con `scale=4`, sobreescalando
 *   suavemente en WebGL hasta zoom 24.
 * - Incluye `glyphs: OPENFREEMAP_GLYPHS_URL` para las capas simbólicas de clústeres y medición.
 */
export function buildGoogleHybridStyleSpec(
  options?: ResolveMapStyleOptions,
): StyleSpecification {
  const withTransit = options?.googleTransit === true;
  return {
    version: 8,
    name: withTransit
      ? 'Google Maps Satélite / Híbrido + Transporte (HD 8×)'
      : 'Google Maps Satélite / Híbrido (HD 8×)',
    glyphs: OPENFREEMAP_GLYPHS_URL,
    sources: {
      'google-hybrid-raster': {
        type: 'raster',
        tiles: [...getGoogleMapsTileUrls('google-hybrid', withTransit)],
        tileSize: GOOGLE_MAPS_TILE_SIZE,
        minzoom: 0,
        maxzoom: GOOGLE_MAPS_HYBRID_MAX_NATIVE_ZOOM,
        attribution: GOOGLE_MAPS_ATTRIBUTION,
      },
    },
    layers: [
      {
        id: 'google-hybrid-background',
        type: 'background',
        paint: {
          'background-color': '#0b1120',
        },
      },
      {
        id: 'google-hybrid-layer',
        type: 'raster',
        source: 'google-hybrid-raster',
        minzoom: 0,
        maxzoom: 24,
        paint: {
          resampling: 'linear',
          'raster-fade-duration': 150,
        },
      },
    ],
  };
}

/**
 * Resuelve la entrada de estilo para `new maplibregl.Map` y `map.setStyle`:
 * devuelve el `StyleSpecification` raster correspondiente para `'osm'`,
 * `'google-standard'` y `'google-hybrid'`, o la URL JSON vectorial directa
 * para el resto de estilos OpenFreeMap.
 */
export function resolveMapStyleInput(
  option: Pick<OpenFreeMapStyleOption, 'id' | 'url'>,
  options?: ResolveMapStyleOptions,
): StyleSpecification | string {
  if (option.id === 'osm') {
    return buildOsmRetinaStyleSpec(options);
  }
  if (option.id === 'google-standard') {
    return buildGoogleStandardStyleSpec(options);
  }
  if (option.id === 'google-hybrid') {
    return buildGoogleHybridStyleSpec(options);
  }
  return option.url;
}

/**
 * Calcula un `pixelRatio` de alta nitidez para el lienzo WebGL2 de MapLibre:
 * aplica supermuestreo 2× (SSAA) en monitores estándar 1× y conserva la
 * densidad nativa Retina/HiDPI hasta 3×.
 */
export function computeHighQualityMapPixelRatio(
  devicePixelRatio?: number,
): number {
  const raw =
    typeof devicePixelRatio === 'number' &&
    Number.isFinite(devicePixelRatio) &&
    devicePixelRatio > 0
      ? devicePixelRatio
      : 1;
  return Math.min(Math.max(raw, 2), 3);
}

export const OPENFREEMAP_STYLES: OpenFreeMapStyleOption[] = [
  {
    id: 'osm',
    label: 'OSM Retina',
    description: 'OpenStreetMap en modo Retina (teselas 4×)',
    url: OSM_RETINA_TILE_URL,
    isDark: false,
  },
  {
    id: 'google-standard',
    label: 'Google',
    description: 'Callejero estándar de Google Maps HD (teselas 8×)',
    url: GOOGLE_MAPS_STANDARD_TILE_URL,
    isDark: false,
  },
  {
    id: 'google-hybrid',
    label: 'Google Satélite',
    description: 'Vista aérea satélite híbrida de Google Maps HD (teselas 8×)',
    url: GOOGLE_MAPS_HYBRID_TILE_URL,
    isDark: true,
  },
  {
    id: 'liberty',
    label: 'Liberty',
    description: 'Cartografía detallada con relieve urbano y vías',
    url: 'https://tiles.openfreemap.org/styles/liberty',
    isDark: false,
  },
  {
    id: 'positron',
    label: 'Positron',
    description: 'Mapa base limpio de alto contraste para análisis RF',
    url: 'https://tiles.openfreemap.org/styles/positron',
    isDark: false,
  },
  {
    id: 'bright',
    label: 'Bright',
    description: 'Estilo clásico OpenStreetMap nítido',
    url: 'https://tiles.openfreemap.org/styles/bright',
    isDark: false,
  },
  {
    id: 'dark',
    label: 'Dark Matter',
    description: 'Modo nocturno técnico para densidad de red',
    url: 'https://tiles.openfreemap.org/styles/dark',
    isDark: true,
  },
  {
    id: 'fiord',
    label: 'Fiord',
    description: 'Cartografía azul profundo de baja fatiga visual',
    url: 'https://tiles.openfreemap.org/styles/fiord',
    isDark: true,
  },
];

export const DEFAULT_MAP_STYLE_ID: OpenFreeMapStyleOption['id'] =
  'google-standard';

export function getMapStyleOption(
  styleId?: OpenFreeMapStyleOption['id'] | string | null,
): OpenFreeMapStyleOption {
  return (
    OPENFREEMAP_STYLES.find((option) => option.id === styleId) ??
    OPENFREEMAP_STYLES.find((option) => option.id === DEFAULT_MAP_STYLE_ID) ??
    OPENFREEMAP_STYLES[0]
  );
}

export function resolveInitialMapStyleId(
  savedStyleId?: string | null,
): OpenFreeMapStyleOption['id'] {
  if (
    savedStyleId &&
    OPENFREEMAP_STYLES.some((style) => style.id === savedStyleId)
  ) {
    return savedStyleId as OpenFreeMapStyleOption['id'];
  }
  return DEFAULT_MAP_STYLE_ID;
}

export function resolveInitialGoogleTransit(
  savedValue?: string | null,
): boolean {
  if (savedValue === 'false' || savedValue === '0') {
    return false;
  }
  if (savedValue === 'true' || savedValue === '1') {
    return true;
  }
  return DEFAULT_GOOGLE_TRANSIT_ENABLED;
}

export function getDetalleEstacionUrl(
  antena: Pick<AntennaRecord, 'gid'>,
): string {
  const base = 'https://geoportal.minetur.gob.es/VCTEL/detalleEstacion.do';
  const params = new URLSearchParams({
    emplazamiento: antena.gid,
  });
  return `${base}?${params.toString()}`;
}
