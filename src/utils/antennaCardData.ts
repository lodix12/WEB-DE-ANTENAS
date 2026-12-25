import {
  buildSameOperatorIdentityKey,
  getDetalleEstacionUrl,
  normalizeOperatorKeyInput,
  type AntennaRecord,
  type EliminacionRecord,
  type NovedadRecord,
  type OperatorKey,
} from '../types/antena';
import type { RedesMuyRuralesDeclaredRealAntennaMatch } from '../types/redesMuyRurales5g';
import type { UnicoDeclaredRealAntennaMatch } from '../types/unico5g';
import type { UnicoBackhaulDeclaredMatch } from '../types/unicoBackhaul';
import {
  buildColocatedSiteIndex,
  groupColocatedAntennasForMap,
  haversineDistanceKm,
  MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
  type ColocatedSiteIndex,
  type MapSiteEntry,
} from './geo';
import {
  compareFrequencyRanges,
  isCartel5gAntenna,
  isMicroAntenna,
} from './rfBands';

export const SHARED_SITE_OPERATOR_ORDER: readonly OperatorKey[] = [
  'movistar',
  'digi',
  'orange',
  'vodafone',
  'otros',
] as const;

export interface FrequencyDeclarationItem {
  /** Normalized band code with spaces removed, e.g. "MM-2500568" */
  code: string;
  /** Raw band code from MINETUR/JSON */
  rawCode: string;
  /** 4-digit year extracted from first 2 digits after hyphen, e.g. 2025, or null if unparseable */
  year: number | null;
  /** True if currently active in antenas.json; false if deleted (from eliminaciones.json) */
  isActive: boolean;
  /** Source antenna GID (single) or comma-separated mergedGids list when unknown on merged stations */
  antennaCorrespondence: string;
  /** DD/MM/YYYY from novedades.json, or "—" */
  firstSeen: string;
  /** "—" (frontend-only scope) */
  lastUpdated: string;
  /** Active: DD/MM/YYYY from antenasUpdatedAt (or "—"). Deleted: deletion date DD/MM/YYYY from eliminaciones.json */
  lastSeen: string;
  /** ISO sort key for deterministic tie-breaking */
  sortTimestamp: string;
}

export interface FrequencyGroupRow {
  /** Normalized key, e.g. "935.10 - 949.90" */
  normalizedFreq: string;
  /** Display label: "935.10 - 949.90" for sub-6 GHz, "25.70 - 26.70 GHz" for 26 GHz mmWave */
  displayFreq: string;
  /** Numeric sort frequency in MHz (26 GHz converted to 26000+ MHz so it sorts after 3500 MHz) */
  sortFreqMhz: number;
  /** Oldest declaration year across ALL declarations (active + deleted), or null */
  oldestYear: number | null;
  /** Additional declarations count = declarations.length - 1 (0 when single, 1 for "+1", etc.) */
  extraCount: number;
  /** True if at least 1 declaration is active; false (black pill) ONLY when ALL declarations are deleted */
  hasActive: boolean;
  /** Ordered declarations: active ascending by (year, code) first, then deleted ascending by (year, code) */
  declarations: FrequencyDeclarationItem[];
  /** Index of initially selected declaration when expanded (0 = first active, or 0 = first deleted if all deleted) */
  defaultSelectedIndex: number;
}

export interface OperatorSectionViewModel {
  antenna: AntennaRecord;
  operatorKey: OperatorKey;
  /** "TELEFÓNICA", "DIGI", "ORANGE", "VODAFONE", or antenna.opRaw || "OTROS" */
  displayName: string;
  /** Brand color hex for operator name and active frequency year pills */
  brandColor: string;
  /** Slightly darker/muted shade for the attached "+N" segment */
  brandColorMuted: string;
  isCartel5g: boolean;
  isMicro: boolean;
  isEliminated: boolean;
  eliminatedDate: string | null;
  /** "CALLE · MUNICIPIO (PROVINCIA)" with graceful empty-dir fallback */
  formattedAddress: string;
  /** Exact WGS84 coordinates formatted to 6 decimals: "40.416775, -3.703790" */
  formattedCoords: string;
  /** Ordered list of all station GIDs (mergedGids ?? [gid]) with MINETUR URLs */
  antennaCodes: Array<{ gid: string; mineturUrl: string }>;
  /** Empty/pending state vs grouped rows */
  concesionesState: 'ready' | 'empty' | 'pending';
  /** Sorted by oldestYear ascending (null last), tie-break sortFreqMhz ascending */
  frequencyRows: FrequencyGroupRow[];
  unicoMatch: UnicoDeclaredRealAntennaMatch | null;
  rmrMatch: RedesMuyRuralesDeclaredRealAntennaMatch | null;
  backhaulMatch?: UnicoBackhaulDeclaredMatch | null;
}

export interface AntennaCardViewModel {
  primaryAntenna: AntennaRecord;
  siteMemberIds: string[];
  /** Lat/lon of site centroid (equals primary lat/lon for single-operator sites) */
  siteLat: number;
  siteLon: number;
  /** Stacked sections in FIXED order: movistar → digi → orange → vodafone → otros */
  sections: OperatorSectionViewModel[];
  googleMapsUrl: string;
  streetViewUrl: string;
  shareUrl: string;
  antenasMovilesSiteCode: string;
  antenasMovilesBetaUrl: string;
  antenasMovilesMapUrl: string;
}

export interface BuildAntennaCardViewModelParams {
  antenna: AntennaRecord;
  allAntenas?: readonly AntennaRecord[] | null;
  colocatedSiteIndex?: ColocatedSiteIndex | null;
  antenasUpdatedAt?: string | null;
  novedades?: readonly NovedadRecord[] | null;
  eliminaciones?: readonly EliminacionRecord[] | null;
  unicoDeclaredById?: ReadonlyMap<string, UnicoDeclaredRealAntennaMatch> | null;
  rmrDeclaredById?: ReadonlyMap<
    string,
    RedesMuyRuralesDeclaredRealAntennaMatch
  > | null;
  backhaulDeclaredById?: ReadonlyMap<string, UnicoBackhaulDeclaredMatch> | null;
  baseHref?: string;
}

interface CardOperatorStyle {
  displayName: string;
  brandColor: string;
  brandColorMuted: string;
}

const CARD_OPERATOR_STYLE: Record<OperatorKey, CardOperatorStyle> = {
  movistar: {
    displayName: 'TELEFÓNICA',
    brandColor: '#0066CC',
    brandColorMuted: '#004E9E',
  },
  digi: {
    displayName: 'DIGI',
    brandColor: '#7C3AED',
    brandColorMuted: '#5B21B6',
  },
  orange: {
    displayName: 'ORANGE',
    brandColor: '#EA580C',
    brandColorMuted: '#C2410C',
  },
  vodafone: {
    displayName: 'VODAFONE',
    brandColor: '#DC2626',
    brandColorMuted: '#B91C1C',
  },
  otros: {
    displayName: 'OTROS',
    brandColor: '#64748B',
    brandColorMuted: '#475569',
  },
};

const SHARED_SITE_OPERATOR_RANK: Record<OperatorKey, number> = (() => {
  const rankMap = {} as Record<OperatorKey, number>;
  for (let i = 0; i < SHARED_SITE_OPERATOR_ORDER.length; i++) {
    rankMap[SHARED_SITE_OPERATOR_ORDER[i]] = i;
  }
  return rankMap;
})();

const SPANISH_DATE_FORMATTER = new Intl.DateTimeFormat('es-ES', {
  timeZone: 'Europe/Madrid',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const MADRID_DATETIME_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Madrid',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const STRICT_NON_NEGATIVE_NUMBER_RE = /^\d+(?:\.\d+)?$/;

const NEARBY_SITE_CANDIDATE_RADIUS_KM = 0.15;
const NEARBY_LAT_DELTA_DEG = 0.002;
const EMPTY_PLACEHOLDER = '—';
const EMPTY_ADDRESS_FALLBACK = 'Dirección sin especificar';

/**
 * Elimina todos los espacios internos y exteriores del código de concesión MINETUR
 * (ej. `"M M -2500568"` → `"MM-2500568"`).
 */
export function normalizeBandCode(rawRef: string): string {
  if (typeof rawRef !== 'string') {
    return '';
  }
  return rawRef.replace(/\s+/g, '');
}

/**
 * Extrae el año de primera declaración en formato de 4 dígitos a partir de los 2 primeros
 * dígitos tras el último guion del código de concesión (`"MM-0436756"` → `2004`, `"MM-2536756"` → `2025`).
 */
export function extractDeclarationYear(rawRef: string): number | null {
  const normalized = normalizeBandCode(rawRef);
  if (!normalized) {
    return null;
  }
  const match = normalized.match(/-(\d{2})\d*$/);
  if (!match) {
    return null;
  }
  const yy = Number(match[1]);
  if (!Number.isInteger(yy) || yy < 0 || yy > 99) {
    return null;
  }
  return yy >= 80 ? 1900 + yy : 2000 + yy;
}

/**
 * Normaliza un rango de frecuencias eliminando unidades (`MHz`/`GHz`) en cualquier extremo
 * y homogeneizando el separador de guion (`"935.10-949.90 MHz"` → `"935.10 - 949.90"`).
 */
export function normalizeFrequencyRange(rawFreq: string): string {
  if (typeof rawFreq !== 'string') {
    return '';
  }
  return rawFreq
    .trim()
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/\s*(?:MHz|GHz)\b/gi, '')
    .replace(/([^\s\-–—])\s*[-–—]\s*(?=\S)/g, '$1 - ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasExplicitGhzUnit(rawFreq: string): boolean {
  return typeof rawFreq === 'string' && /(?:\b|\d)ghz\b/i.test(rawFreq);
}

function parseRangeNumericBounds(raw: string): [number, number] | null {
  const cleaned = normalizeFrequencyRange(raw);
  if (!cleaned) {
    return null;
  }
  const parts = cleaned.split(/\s+-\s+/);
  if (parts.length < 1 || parts.length > 2) {
    return null;
  }
  const nums: number[] = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i].trim();
    if (!STRICT_NON_NEGATIVE_NUMBER_RE.test(part)) {
      return null;
    }
    const value = Number(part);
    if (!Number.isFinite(value) || value < 0) {
      return null;
    }
    nums.push(value);
  }
  const start = nums[0];
  const end = nums[1] !== undefined ? nums[1] : start;
  return [Math.min(start, end), Math.max(start, end)];
}

/**
 * Determina si un rango de frecuencias normalizado corresponde a la banda milimétrica de 26 GHz (24–29,5 GHz).
 */
export function isMmWave26GhzRange(normalizedFreq: string): boolean {
  const bounds = parseRangeNumericBounds(normalizedFreq);
  if (!bounds) {
    return false;
  }
  const [lo, hi] = bounds;
  return lo >= 24 && hi <= 29.5;
}

/**
 * Formatea un rango de frecuencias para visualización en tabla:
 * añade el sufijo `" GHz"` explícito únicamente en la banda de 26 GHz de forma idempotente.
 */
export function formatFrequencyDisplay(normalizedFreq: string): string {
  const norm = normalizeFrequencyRange(normalizedFreq);
  if (!norm) {
    return '';
  }
  return isMmWave26GhzRange(norm) ? `${norm} GHz` : norm;
}

/**
 * Devuelve el límite inferior del rango en MHz para ordenación numérica
 * (convirtiendo 26 GHz a `25700+` MHz para que ordene después de 3500 MHz).
 */
export function getFrequencySortMhz(normalizedFreq: string): number {
  const norm = normalizeFrequencyRange(normalizedFreq);
  const bounds = parseRangeNumericBounds(norm);
  if (!bounds) {
    return Number.POSITIVE_INFINITY;
  }
  const [lo, hi] = bounds;
  const scaleToMhz =
    (lo >= 24 && hi <= 29.5) ||
    (hasExplicitGhzUnit(normalizedFreq) && hi < 100);
  return scaleToMhz ? lo * 1000 : lo;
}

function isValidCalendarDate(
  year: number,
  month: number,
  day: number,
): boolean {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    year < 1 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return false;
  }
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

interface ParsedSpanishDateTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  yearStr: string;
}

function isSpanishDmyPrefixed(trimmed: string): boolean {
  return /^\d{1,2}\/\d{1,2}\/\d{4}/.test(trimmed);
}

function parseSpanishDmyDateTime(
  trimmed: string,
): ParsedSpanishDateTime | null {
  const dmyMatch = trimmed.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/,
  );
  if (!dmyMatch) {
    return null;
  }
  const day = Number(dmyMatch[1]);
  const month = Number(dmyMatch[2]);
  const year = Number(dmyMatch[3]);
  const hour = dmyMatch[4] !== undefined ? Number(dmyMatch[4]) : 0;
  const minute = dmyMatch[5] !== undefined ? Number(dmyMatch[5]) : 0;
  const second = dmyMatch[6] !== undefined ? Number(dmyMatch[6]) : 0;
  if (
    !isValidCalendarDate(year, month, day) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return null;
  }
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    yearStr: dmyMatch[3],
  };
}

function getMadridOffsetMs(epochMs: number): number {
  const parts = MADRID_DATETIME_FORMATTER.formatToParts(new Date(epochMs));
  let year = 0;
  let month = 1;
  let day = 1;
  let hour = 0;
  let minute = 0;
  let second = 0;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part.type === 'year') year = Number(part.value);
    else if (part.type === 'month') month = Number(part.value);
    else if (part.type === 'day') day = Number(part.value);
    else if (part.type === 'hour') hour = Number(part.value) % 24;
    else if (part.type === 'minute') minute = Number(part.value);
    else if (part.type === 'second') second = Number(part.value);
  }
  const madridAsUtc = new Date(0);
  madridAsUtc.setUTCFullYear(year, month - 1, day);
  madridAsUtc.setUTCHours(hour, minute, second, 0);
  return madridAsUtc.getTime() - epochMs;
}

function madridWallClockToUtcEpochMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
): number {
  const target = new Date(0);
  target.setUTCFullYear(year, month - 1, day);
  target.setUTCHours(hour, minute, second, 0);
  const targetMs = target.getTime();
  const offset1 = getMadridOffsetMs(targetMs);
  const guess1 = targetMs - offset1;
  const offset2 = getMadridOffsetMs(guess1);
  return targetMs - offset2;
}

/**
 * Formatea una fecha/timestamp a `DD/MM/YYYY` en huso `Europe/Madrid`,
 * preservando prefijos `DD/MM/YYYY` y fechas ISO sin hora sin desfase horario.
 */
export function formatSpanishDateDDMMYYYY(value?: string | null): string {
  if (typeof value !== 'string') {
    return EMPTY_PLACEHOLDER;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return EMPTY_PLACEHOLDER;
  }

  if (isSpanishDmyPrefixed(trimmed)) {
    const dmy = parseSpanishDmyDateTime(trimmed);
    if (!dmy) {
      return EMPTY_PLACEHOLDER;
    }
    return `${String(dmy.day).padStart(2, '0')}/${String(dmy.month).padStart(2, '0')}/${dmy.yearStr}`;
  }

  const isoDateOnlyMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoDateOnlyMatch) {
    const year = Number(isoDateOnlyMatch[1]);
    const month = Number(isoDateOnlyMatch[2]);
    const day = Number(isoDateOnlyMatch[3]);
    if (!isValidCalendarDate(year, month, day)) {
      return EMPTY_PLACEHOLDER;
    }
    return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${isoDateOnlyMatch[1]}`;
  }

  const isoPrefixMatch = trimmed.match(
    /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s]|$)/,
  );
  if (isoPrefixMatch) {
    const year = Number(isoPrefixMatch[1]);
    const month = Number(isoPrefixMatch[2]);
    const day = Number(isoPrefixMatch[3]);
    if (!isValidCalendarDate(year, month, day)) {
      return EMPTY_PLACEHOLDER;
    }
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return EMPTY_PLACEHOLDER;
  }

  const parts = SPANISH_DATE_FORMATTER.formatToParts(parsed);
  let day = '';
  let month = '';
  let year = '';
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part.type === 'day') day = part.value;
    else if (part.type === 'month') month = part.value;
    else if (part.type === 'year') year = part.value;
  }

  if (!day || !month || !year) {
    return EMPTY_PLACEHOLDER;
  }
  return `${day.padStart(2, '0')}/${month.padStart(2, '0')}/${year.padStart(4, '0')}`;
}

/**
 * Formatea la dirección de la estación como `"CALLE · MUNICIPIO (PROVINCIA)"`,
 * resolviendo limpiamente direcciones, municipios o provincias ausentes o `'SIN PROVINCIA'`.
 */
export function formatStationAddress(
  antenna: Pick<AntennaRecord, 'dir' | 'mun' | 'prov'>,
): string {
  const dir =
    typeof antenna.dir === 'string'
      ? antenna.dir.trim().replace(/\s+/g, ' ')
      : '';
  const mun =
    typeof antenna.mun === 'string'
      ? antenna.mun.trim().replace(/\s+/g, ' ')
      : '';
  const rawProv =
    typeof antenna.prov === 'string'
      ? antenna.prov.trim().replace(/\s+/g, ' ')
      : '';
  const prov = rawProv.toUpperCase() === 'SIN PROVINCIA' ? '' : rawProv;

  let locationPart = '';
  if (mun && prov) {
    locationPart = `${mun} (${prov})`;
  } else if (mun) {
    locationPart = mun;
  } else if (prov) {
    locationPart = prov;
  }

  if (dir && locationPart) {
    return `${dir} · ${locationPart}`;
  }
  if (dir) {
    return dir;
  }
  if (locationPart) {
    return locationPart;
  }
  return EMPTY_ADDRESS_FALLBACK;
}

export function getGoogleMapsPinUrl(lat: number, lon: number): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return '';
  }
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
}

export function getStreetViewUrl(lat: number, lon: number): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return '';
  }
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lon}`;
}

const ASCII_LETTER_RE = /[A-Za-z]/;
const DIGITS_ONLY_RE = /^\d+$/;

/**
 * Determina si un código de estación es propenso a colisiones por eliminación de ceros
 * a la izquierda en `beta.antenasmoviles.es` (códigos puramente numéricos que comienzan
 * por `'0'` o tienen 5 o menos dígitos).
 */
export function isCollisionProneAntenasMovilesCode(gid: string): boolean {
  if (typeof gid !== 'string') {
    return false;
  }
  const trimmed = gid.trim();
  if (!trimmed || ASCII_LETTER_RE.test(trimmed)) {
    return false;
  }
  if (DIGITS_ONLY_RE.test(trimmed)) {
    return trimmed.startsWith('0') || trimmed.length <= 5;
  }
  return false;
}

/**
 * Selecciona el código de estación óptimo para enlazar en `beta.antenasmoviles.es`,
 * preservando `primaryAntenna.gid` cuando no es ambiguo y evitando colisiones numéricas
 * mediante `mergedGids` o códigos co-localizados en el mismo emplazamiento.
 */
export function selectAntenasMovilesSiteCode(
  primaryAntenna: Pick<AntennaRecord, 'gid' | 'mergedGids'>,
  sections: readonly OperatorSectionViewModel[],
): string {
  const primaryGid =
    typeof primaryAntenna.gid === 'string' ? primaryAntenna.gid.trim() : '';

  if (primaryGid && !isCollisionProneAntenasMovilesCode(primaryGid)) {
    return primaryGid;
  }

  if (Array.isArray(primaryAntenna.mergedGids)) {
    for (let i = 0; i < primaryAntenna.mergedGids.length; i++) {
      const rawCode = primaryAntenna.mergedGids[i];
      const code = typeof rawCode === 'string' ? rawCode.trim() : '';
      if (code && !isCollisionProneAntenasMovilesCode(code)) {
        return code;
      }
    }
  }

  for (let i = 0; i < sections.length; i++) {
    const codes = sections[i].antennaCodes;
    for (let j = 0; j < codes.length; j++) {
      const rawCode = codes[j]?.gid;
      const code = typeof rawCode === 'string' ? rawCode.trim() : '';
      if (code && ASCII_LETTER_RE.test(code)) {
        return code;
      }
    }
  }

  for (let i = 0; i < sections.length; i++) {
    const codes = sections[i].antennaCodes;
    for (let j = 0; j < codes.length; j++) {
      const rawCode = codes[j]?.gid;
      const code = typeof rawCode === 'string' ? rawCode.trim() : '';
      if (code && !isCollisionProneAntenasMovilesCode(code)) {
        return code;
      }
    }
  }

  if (primaryGid) {
    return primaryGid;
  }

  for (let i = 0; i < sections.length; i++) {
    const codes = sections[i].antennaCodes;
    for (let j = 0; j < codes.length; j++) {
      const rawCode = codes[j]?.gid;
      const code = typeof rawCode === 'string' ? rawCode.trim() : '';
      if (code) {
        return code;
      }
    }
  }

  return '';
}

export function getAntenasMovilesBetaUrl(siteCode: string): string {
  if (typeof siteCode !== 'string') {
    return '';
  }
  const trimmed = siteCode.trim();
  if (!trimmed) {
    return '';
  }
  return `https://beta.antenasmoviles.es/?sitio=${encodeURIComponent(trimmed)}`;
}

export function getAntenasMovilesMapUrl(lat: number, lon: number): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return '';
  }
  return `https://antenasmoviles.es/#19/${lat}/${lon}`;
}

export function getAntennaShareUrl(
  antenna: Pick<AntennaRecord, 'gid' | 'id'> &
    Partial<Pick<AntennaRecord, 'eliminated' | 'lat' | 'lon'>>,
  baseHref?: string,
): string {
  const hashPath =
    antenna.eliminated &&
    Number.isFinite(antenna.lat) &&
    Number.isFinite(antenna.lon)
      ? `#/?lat=${antenna.lat}&lon=${antenna.lon}`
      : `#/?gid=${encodeURIComponent(typeof antenna.gid === 'string' ? antenna.gid : '')}&id=${encodeURIComponent(typeof antenna.id === 'string' ? antenna.id : '')}`;
  const rawBase =
    baseHref !== undefined
      ? baseHref
      : typeof globalThis.location?.href === 'string'
        ? globalThis.location.href
        : '';
  const trimmedBase = rawBase.trim();
  if (!trimmedBase) {
    return hashPath;
  }
  try {
    const parsed = new URL(trimmedBase);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return `${parsed.origin}${parsed.pathname}${hashPath}`;
    }
  } catch {
    // Fallback to relative hash link when baseHref is not a valid absolute http(s) URL
  }
  return hashPath;
}

function getSharedSiteOperatorRank(op: OperatorKey): number {
  return SHARED_SITE_OPERATOR_RANK[op] ?? SHARED_SITE_OPERATOR_RANK.otros;
}

/**
 * Ordena las estaciones de un emplazamiento compartido sin mutar la entrada según
 * el orden fijo solicitado: `movistar → digi → orange → vodafone → otros`.
 */
export function sortSharedSiteMembers(
  members: readonly AntennaRecord[],
): AntennaRecord[] {
  return [...members].sort((a, b) => {
    const opA = normalizeOperatorKeyInput(a.op, a.opRaw) ?? 'otros';
    const opB = normalizeOperatorKeyInput(b.op, b.opRaw) ?? 'otros';
    const opDiff =
      getSharedSiteOperatorRank(opA) - getSharedSiteOperatorRank(opB);
    if (opDiff !== 0) {
      return opDiff;
    }
    const gidA = typeof a.gid === 'string' ? a.gid : '';
    const gidB = typeof b.gid === 'string' ? b.gid : '';
    const gidDiff = gidA.localeCompare(gidB, 'es', { numeric: true });
    if (gidDiff !== 0) {
      return gidDiff;
    }
    const idA = typeof a.id === 'string' ? a.id : '';
    const idB = typeof b.id === 'string' ? b.id : '';
    return idA.localeCompare(idB, 'es');
  });
}

interface ComparableTimestamp {
  epochMs: number;
  isoKey: string;
}

function parseComparableTimestamp(
  value?: string | null,
): ComparableTimestamp | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  if (isSpanishDmyPrefixed(trimmed)) {
    const dmy = parseSpanishDmyDateTime(trimmed);
    if (!dmy) {
      return null;
    }
    const epochMs = madridWallClockToUtcEpochMs(
      dmy.year,
      dmy.month,
      dmy.day,
      dmy.hour,
      dmy.minute,
      dmy.second,
    );
    if (!Number.isFinite(epochMs)) {
      return null;
    }
    return {
      epochMs,
      isoKey: new Date(epochMs).toISOString(),
    };
  }

  const isoDateOnlyMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoDateOnlyMatch) {
    const year = Number(isoDateOnlyMatch[1]);
    const month = Number(isoDateOnlyMatch[2]);
    const day = Number(isoDateOnlyMatch[3]);
    if (!isValidCalendarDate(year, month, day)) {
      return null;
    }
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    date.setUTCHours(0, 0, 0, 0);
    const epochMs = date.getTime();
    return {
      epochMs,
      isoKey: new Date(epochMs).toISOString(),
    };
  }

  const isoPrefixMatch = trimmed.match(
    /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s]|$)/,
  );
  if (isoPrefixMatch) {
    const year = Number(isoPrefixMatch[1]);
    const month = Number(isoPrefixMatch[2]);
    const day = Number(isoPrefixMatch[3]);
    if (!isValidCalendarDate(year, month, day)) {
      return null;
    }
  }

  const epochMs = Date.parse(trimmed);
  if (!Number.isFinite(epochMs)) {
    return null;
  }
  return { epochMs, isoKey: new Date(epochMs).toISOString() };
}

function extractComparableTimestamp(
  scannedAt?: string | null,
  fecha?: string | null,
): ComparableTimestamp | null {
  return parseComparableTimestamp(scannedAt) ?? parseComparableTimestamp(fecha);
}

function formatHistoryRecordDate(
  fecha?: string | null,
  scannedAt?: string | null,
): string {
  const fromFecha = formatSpanishDateDDMMYYYY(fecha);
  if (fromFecha !== EMPTY_PLACEHOLDER) {
    return fromFecha;
  }
  return formatSpanishDateDDMMYYYY(scannedAt);
}

function resolveSortTimestamp(
  primaryScannedAt?: string | null,
  primaryFecha?: string | null,
  fallbackScannedAt?: string | null,
  secondaryFallback?: string | null,
): string {
  const primary = extractComparableTimestamp(primaryScannedAt, primaryFecha);
  if (primary) {
    return primary.isoKey;
  }
  const fb1 = parseComparableTimestamp(fallbackScannedAt);
  if (fb1) {
    return fb1.isoKey;
  }
  const fb2 = parseComparableTimestamp(secondaryFallback);
  if (fb2) {
    return fb2.isoKey;
  }
  return (
    (typeof primaryScannedAt === 'string' && primaryScannedAt.trim()) ||
    (typeof primaryFecha === 'string' && primaryFecha.trim()) ||
    (typeof fallbackScannedAt === 'string' && fallbackScannedAt.trim()) ||
    (typeof secondaryFallback === 'string' && secondaryFallback.trim()) ||
    ''
  );
}

function isEarlierTimestamp(
  candScannedAt?: string | null,
  candFecha?: string | null,
  existScannedAt?: string | null,
  existFecha?: string | null,
): boolean {
  const cand = extractComparableTimestamp(candScannedAt, candFecha);
  const exist = extractComparableTimestamp(existScannedAt, existFecha);
  if (cand && exist) {
    return cand.epochMs !== exist.epochMs
      ? cand.epochMs < exist.epochMs
      : cand.isoKey.localeCompare(exist.isoKey) < 0;
  }
  if (Boolean(cand) !== Boolean(exist)) {
    return cand !== null;
  }
  const rawCand =
    (typeof candScannedAt === 'string' ? candScannedAt.trim() : '') ||
    (typeof candFecha === 'string' ? candFecha.trim() : '');
  const rawExist =
    (typeof existScannedAt === 'string' ? existScannedAt.trim() : '') ||
    (typeof existFecha === 'string' ? existFecha.trim() : '');
  return (
    rawCand !== '' &&
    (rawExist === '' || rawCand.localeCompare(rawExist) < 0)
  );
}

function isLaterTimestamp(
  candScannedAt?: string | null,
  candFecha?: string | null,
  existScannedAt?: string | null,
  existFecha?: string | null,
): boolean {
  const cand = extractComparableTimestamp(candScannedAt, candFecha);
  const exist = extractComparableTimestamp(existScannedAt, existFecha);
  if (cand && exist) {
    return cand.epochMs !== exist.epochMs
      ? cand.epochMs > exist.epochMs
      : cand.isoKey.localeCompare(exist.isoKey) > 0;
  }
  if (Boolean(cand) !== Boolean(exist)) {
    return cand !== null;
  }
  const rawCand =
    (typeof candScannedAt === 'string' ? candScannedAt.trim() : '') ||
    (typeof candFecha === 'string' ? candFecha.trim() : '');
  const rawExist =
    (typeof existScannedAt === 'string' ? existScannedAt.trim() : '') ||
    (typeof existFecha === 'string' ? existFecha.trim() : '');
  return (
    rawCand !== '' &&
    (rawExist === '' || rawCand.localeCompare(rawExist) > 0)
  );
}

function buildCodeFreqKey(code: string, normalizedFreq: string): string {
  return `${code}|${normalizedFreq}`;
}

interface ResolvedPhysicalSite {
  members: AntennaRecord[];
  memberIds: string[];
  lat: number;
  lon: number;
  isMicro: boolean;
}

function buildResolvedSiteFromEntry(
  site: MapSiteEntry,
  primaryAntenna: AntennaRecord,
): ResolvedPhysicalSite {
  const members =
    site.members.length > 0
      ? sortSharedSiteMembers(site.members)
      : [primaryAntenna];

  const memberIds: string[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < site.memberIds.length; i++) {
    const id = site.memberIds[i];
    if (id && !seenIds.has(id)) {
      seenIds.add(id);
      memberIds.push(id);
    }
  }
  for (let i = 0; i < members.length; i++) {
    const id = members[i].id;
    if (id && !seenIds.has(id)) {
      seenIds.add(id);
      memberIds.push(id);
    }
  }
  if (primaryAntenna.id && !seenIds.has(primaryAntenna.id)) {
    memberIds.push(primaryAntenna.id);
  }

  return {
    members,
    memberIds,
    lat: Number.isFinite(site.lat) ? site.lat : primaryAntenna.lat,
    lon: Number.isFinite(site.lon) ? site.lon : primaryAntenna.lon,
    isMicro: site.isMicro,
  };
}

function resolvePhysicalSiteForAntenna(
  antenna: AntennaRecord,
  allAntenas?: readonly AntennaRecord[] | null,
  colocatedSiteIndex?: ColocatedSiteIndex | null,
): ResolvedPhysicalSite {
  const isTargetEliminated = Boolean(antenna.eliminated);

  if (
    colocatedSiteIndex &&
    colocatedSiteIndex.maxDistanceMeters ===
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS
  ) {
    const baseIdx = colocatedSiteIndex.indexByRecord.get(antenna);
    if (
      baseIdx !== undefined &&
      !colocatedSiteIndex.hasSubsetDefensiveFusionRisk
    ) {
      const mcid = colocatedSiteIndex.multiCompIdByBaseIdx[baseIdx];
      if (mcid === -1) {
        const singleSite = colocatedSiteIndex.singleSiteByBaseIdx[baseIdx];
        if (singleSite) {
          return buildResolvedSiteFromEntry(singleSite, antenna);
        }
      } else if (mcid >= 0) {
        const fullMultiSite = colocatedSiteIndex.multiCompFullSite[mcid];
        if (fullMultiSite) {
          return buildResolvedSiteFromEntry(fullMultiSite, antenna);
        }
      }
    }

    for (let i = 0; i < colocatedSiteIndex.fullSites.length; i++) {
      const site = colocatedSiteIndex.fullSites[i];
      if (
        site.members.some(
          (member) =>
            Boolean(member.eliminated) === isTargetEliminated &&
            member.id === antenna.id,
        ) ||
        (!isTargetEliminated && site.memberIds.includes(antenna.id))
      ) {
        return buildResolvedSiteFromEntry(site, antenna);
      }
    }
  }

  if (
    allAntenas &&
    allAntenas.length > 0 &&
    Number.isFinite(antenna.lat) &&
    Number.isFinite(antenna.lon)
  ) {
    const candidates: AntennaRecord[] = [];
    let hasPrimary = false;
    for (let i = 0; i < allAntenas.length; i++) {
      const rec = allAntenas[i];
      if (Boolean(rec.eliminated) !== isTargetEliminated) {
        continue;
      }
      if (!Number.isFinite(rec.lat) || !Number.isFinite(rec.lon)) {
        continue;
      }
      if (Math.abs(rec.lat - antenna.lat) > NEARBY_LAT_DELTA_DEG) {
        continue;
      }
      if (
        haversineDistanceKm(antenna.lat, antenna.lon, rec.lat, rec.lon) <=
        NEARBY_SITE_CANDIDATE_RADIUS_KM
      ) {
        candidates.push(rec);
        if (rec.id === antenna.id) {
          hasPrimary = true;
        }
      }
    }
    if (!hasPrimary) {
      candidates.push(antenna);
    }

    const groupedSites = isTargetEliminated
      ? buildColocatedSiteIndex(
          candidates,
          MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
          {
            precomputedMicroMask: new Uint8Array(candidates.length),
            assumeSubsetDefensiveFusionFree: true,
          },
        ).fullSites
      : groupColocatedAntennasForMap(
          candidates,
          MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
        );
    for (let i = 0; i < groupedSites.length; i++) {
      const site = groupedSites[i];
      if (
        site.memberIds.includes(antenna.id) ||
        site.members.some((member) => member.id === antenna.id)
      ) {
        return buildResolvedSiteFromEntry(site, antenna);
      }
    }
  }

  return {
    members: [antenna],
    memberIds: [antenna.id],
    lat: antenna.lat,
    lon: antenna.lon,
    isMicro: isTargetEliminated
      ? false
      : !isCartel5gAntenna(antenna) && isMicroAntenna(antenna),
  };
}

function buildAntennaCodes(
  antenna: Pick<AntennaRecord, 'gid' | 'mergedGids'>,
): Array<{ gid: string; mineturUrl: string }> {
  const rawList =
    Array.isArray(antenna.mergedGids) && antenna.mergedGids.length > 0
      ? antenna.mergedGids
      : [antenna.gid];
  const seen = new Set<string>();
  const codes: Array<{ gid: string; mineturUrl: string }> = [];

  for (let i = 0; i < rawList.length; i++) {
    const gid = typeof rawList[i] === 'string' ? rawList[i].trim() : '';
    if (!gid) continue;
    const key = gid.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    codes.push({
      gid,
      mineturUrl: getDetalleEstacionUrl({ gid }),
    });
  }

  if (codes.length === 0) {
    const fallbackGid =
      typeof antenna.gid === 'string' ? antenna.gid.trim() : '';
    if (fallbackGid) {
      codes.push({
        gid: fallbackGid,
        mineturUrl: getDetalleEstacionUrl({ gid: fallbackGid }),
      });
    }
  }

  return codes;
}

interface MemberHistoryMatcher {
  memberId: string;
  opIdentity: string;
  gidSetUpper: Set<string>;
}

function createMemberHistoryMatcher(
  member: AntennaRecord,
): MemberHistoryMatcher {
  const gidSetUpper = new Set<string>();
  const primaryGid = typeof member.gid === 'string' ? member.gid.trim() : '';
  if (primaryGid) {
    gidSetUpper.add(primaryGid.toUpperCase());
  }
  if (Array.isArray(member.mergedGids)) {
    for (let i = 0; i < member.mergedGids.length; i++) {
      const mergedGid =
        typeof member.mergedGids[i] === 'string'
          ? member.mergedGids[i].trim()
          : '';
      if (mergedGid) {
        gidSetUpper.add(mergedGid.toUpperCase());
      }
    }
  }
  return {
    memberId: typeof member.id === 'string' ? member.id.trim() : '',
    opIdentity: buildSameOperatorIdentityKey(member),
    gidSetUpper,
  };
}

function matchesHistoryRowToMember(
  row: Pick<NovedadRecord, 'antennaId' | 'codigo' | 'op' | 'opRaw'>,
  matcher: MemberHistoryMatcher,
): boolean {
  const rowAntennaId =
    typeof row.antennaId === 'string' ? row.antennaId.trim() : '';
  if (rowAntennaId && rowAntennaId === matcher.memberId) {
    return true;
  }
  const rowCodigoUpper =
    typeof row.codigo === 'string' ? row.codigo.trim().toUpperCase() : '';
  if (!rowCodigoUpper || !matcher.gidSetUpper.has(rowCodigoUpper)) {
    return false;
  }
  return buildSameOperatorIdentityKey(row) === matcher.opIdentity;
}

function buildOperatorSectionViewModel(
  member: AntennaRecord,
  memberNovedades: readonly NovedadRecord[],
  memberEliminaciones: readonly EliminacionRecord[],
  stationEliminacion: EliminacionRecord | null,
  antenasUpdatedAt: string | null | undefined,
  unicoDeclaredById:
    | ReadonlyMap<string, UnicoDeclaredRealAntennaMatch>
    | null
    | undefined,
  rmrDeclaredById:
    | ReadonlyMap<string, RedesMuyRuralesDeclaredRealAntennaMatch>
    | null
    | undefined,
  backhaulDeclaredById:
    | ReadonlyMap<string, UnicoBackhaulDeclaredMatch>
    | null
    | undefined,
  siteIsMicro?: boolean,
): OperatorSectionViewModel {
  const isEliminated = Boolean(member.eliminated);
  let eliminatedDate: string | null = null;
  if (isEliminated) {
    const fromStationElim = stationEliminacion
      ? formatHistoryRecordDate(
          stationEliminacion.fecha,
          stationEliminacion.scannedAt,
        )
      : EMPTY_PLACEHOLDER;
    const formatted =
      fromStationElim !== EMPTY_PLACEHOLDER
        ? fromStationElim
        : formatHistoryRecordDate(
            member.eliminatedFecha,
            member.eliminatedScannedAt,
          );
    eliminatedDate = formatted !== EMPTY_PLACEHOLDER ? formatted : null;
  }

  const operatorKey: OperatorKey =
    normalizeOperatorKeyInput(member.op, member.opRaw) ?? 'otros';
  const style = CARD_OPERATOR_STYLE[operatorKey];
  const safeOpRaw = typeof member.opRaw === 'string' ? member.opRaw.trim() : '';
  const displayName =
    operatorKey === 'otros'
      ? safeOpRaw || style.displayName
      : style.displayName;

  const antennaCodes = buildAntennaCodes(member);
  const fallbackGid = typeof member.gid === 'string' ? member.gid.trim() : '';
  const antennaCorrespondence =
    antennaCodes.length > 1
      ? antennaCodes.map((entry) => entry.gid).join(', ')
      : (antennaCodes[0]?.gid ?? fallbackGid);

  // 1. Index novedades by composite (code, normalizedFreq), falling back to code-only ONLY when row.frecuencia is empty
  const novedadesByCodeAndFreq = new Map<string, NovedadRecord>();
  const novedadesByCodeOnly = new Map<string, NovedadRecord>();
  const novedadesByFreqOnly = new Map<string, NovedadRecord>();
  for (let i = 0; i < memberNovedades.length; i++) {
    const row = memberNovedades[i];
    const normCode = normalizeBandCode(row.codigoBanda);
    const normFreq = normalizeFrequencyRange(row.frecuencia);
    if (normCode && normFreq) {
      const key = buildCodeFreqKey(normCode, normFreq);
      const prev = novedadesByCodeAndFreq.get(key);
      if (
        !prev ||
        isEarlierTimestamp(
          row.scannedAt,
          row.fecha,
          prev.scannedAt,
          prev.fecha,
        )
      ) {
        novedadesByCodeAndFreq.set(key, row);
      }
    } else if (normCode) {
      const prev = novedadesByCodeOnly.get(normCode);
      if (
        !prev ||
        isEarlierTimestamp(
          row.scannedAt,
          row.fecha,
          prev.scannedAt,
          prev.fecha,
        )
      ) {
        novedadesByCodeOnly.set(normCode, row);
      }
    } else if (normFreq) {
      const prev = novedadesByFreqOnly.get(normFreq);
      if (
        !prev ||
        isEarlierTimestamp(
          row.scannedAt,
          row.fecha,
          prev.scannedAt,
          prev.fecha,
        )
      ) {
        novedadesByFreqOnly.set(normFreq, row);
      }
    }
  }

  const lookupNovedad = (
    code: string,
    normalizedFreq: string,
  ): NovedadRecord | undefined => {
    if (code) {
      return (
        novedadesByCodeAndFreq.get(buildCodeFreqKey(code, normalizedFreq)) ??
        novedadesByCodeOnly.get(code)
      );
    }
    return novedadesByFreqOnly.get(normalizedFreq);
  };

  // 2. Collect active declarations (schema v2 concesiones, or legacy v1 frecuencias fallback)
  // For eliminated stations, skip Step 2 so ONLY historical deleted rows (Step 3) are rendered.
  const activeLastSeen = formatHistoryRecordDate(
    member.bandsScannedAt,
    antenasUpdatedAt,
  );
  const activeCodeFreqKeys = new Set<string>();
  const activeFreqs = new Set<string>();
  const hasExplicitGhzByFreq = new Set<string>();
  const declarationsByFreq = new Map<string, FrequencyDeclarationItem[]>();

  const pushDeclaration = (
    normalizedFreq: string,
    item: FrequencyDeclarationItem,
  ) => {
    const list = declarationsByFreq.get(normalizedFreq);
    if (list) {
      list.push(item);
    } else {
      declarationsByFreq.set(normalizedFreq, [item]);
    }
  };

  if (!isEliminated) {
    if (Array.isArray(member.concesiones)) {
      for (let i = 0; i < member.concesiones.length; i++) {
        const conc = member.concesiones[i];
        const rawFreq = typeof conc.freq === 'string' ? conc.freq : '';
        const normalizedFreq = normalizeFrequencyRange(rawFreq);
        if (!normalizedFreq) continue;
        if (hasExplicitGhzUnit(rawFreq)) {
          hasExplicitGhzByFreq.add(normalizedFreq);
        }

        const rawCode = typeof conc.ref === 'string' ? conc.ref : '';
        const code = normalizeBandCode(rawCode);
        if (code) {
          const codeFreqKey = buildCodeFreqKey(code, normalizedFreq);
          if (activeCodeFreqKeys.has(codeFreqKey)) {
            continue;
          }
          activeCodeFreqKeys.add(codeFreqKey);
        }
        activeFreqs.add(normalizedFreq);

        const novRow = lookupNovedad(code, normalizedFreq);
        const firstSeen = novRow
          ? formatHistoryRecordDate(novRow.fecha, novRow.scannedAt)
          : EMPTY_PLACEHOLDER;
        const sortTimestamp = resolveSortTimestamp(
          novRow?.scannedAt,
          novRow?.fecha,
          member.bandsScannedAt,
          antenasUpdatedAt,
        );

        pushDeclaration(normalizedFreq, {
          code: code || EMPTY_PLACEHOLDER,
          rawCode,
          year: extractDeclarationYear(rawCode),
          isActive: true,
          antennaCorrespondence,
          firstSeen,
          lastUpdated: EMPTY_PLACEHOLDER,
          lastSeen: activeLastSeen,
          sortTimestamp,
        });
      }
    } else if (
      Array.isArray(member.frecuencias) &&
      member.frecuencias.length > 0
    ) {
      for (let i = 0; i < member.frecuencias.length; i++) {
        const rawFreq =
          typeof member.frecuencias[i] === 'string'
            ? member.frecuencias[i]
            : '';
        const normalizedFreq = normalizeFrequencyRange(rawFreq);
        if (!normalizedFreq) continue;
        if (hasExplicitGhzUnit(rawFreq)) {
          hasExplicitGhzByFreq.add(normalizedFreq);
        }
        activeFreqs.add(normalizedFreq);

        const novRow = novedadesByFreqOnly.get(normalizedFreq);
        const firstSeen = novRow
          ? formatHistoryRecordDate(novRow.fecha, novRow.scannedAt)
          : EMPTY_PLACEHOLDER;
        const sortTimestamp = resolveSortTimestamp(
          novRow?.scannedAt,
          novRow?.fecha,
          member.bandsScannedAt,
          antenasUpdatedAt,
        );

        pushDeclaration(normalizedFreq, {
          code: EMPTY_PLACEHOLDER,
          rawCode: '',
          year: null,
          isActive: true,
          antennaCorrespondence,
          firstSeen,
          lastUpdated: EMPTY_PLACEHOLDER,
          lastSeen: activeLastSeen,
          sortTimestamp,
        });
      }
    }
  }

  // 3. Collect deleted declarations from eliminaciones (suppress reappeared active, dedupe keeping latest)
  const latestElimByKey = new Map<
    string,
    {
      row: EliminacionRecord;
      normalizedFreq: string;
      rawFreq: string;
      code: string;
      rawCode: string;
    }
  >();

  for (let i = 0; i < memberEliminaciones.length; i++) {
    const row = memberEliminaciones[i];
    const rawFreq = typeof row.frecuencia === 'string' ? row.frecuencia : '';
    const normalizedFreq = normalizeFrequencyRange(rawFreq);
    if (!normalizedFreq) continue;

    const rawCode = typeof row.codigoBanda === 'string' ? row.codigoBanda : '';
    const code = normalizeBandCode(rawCode);
    const codeFreqKey = code ? buildCodeFreqKey(code, normalizedFreq) : '';

    // Suppress deleted declaration ONLY if the same (code, normalizedFreq) — or bare frequency when code is empty — is currently active
    if (
      code
        ? activeCodeFreqKeys.has(codeFreqKey)
        : activeFreqs.has(normalizedFreq)
    ) {
      continue;
    }

    const dedupKey = code ? `cf::${codeFreqKey}` : `freq::${normalizedFreq}`;
    const prev = latestElimByKey.get(dedupKey);
    if (
      !prev ||
      isLaterTimestamp(
        row.scannedAt,
        row.fecha,
        prev.row.scannedAt,
        prev.row.fecha,
      )
    ) {
      latestElimByKey.set(dedupKey, {
        row,
        normalizedFreq,
        rawFreq,
        code,
        rawCode,
      });
    }
  }

  for (const {
    row,
    normalizedFreq,
    rawFreq,
    code,
    rawCode,
  } of latestElimByKey.values()) {
    if (hasExplicitGhzUnit(rawFreq)) {
      hasExplicitGhzByFreq.add(normalizedFreq);
    }
    const novRow = lookupNovedad(code, normalizedFreq);
    const firstSeen = novRow
      ? formatHistoryRecordDate(novRow.fecha, novRow.scannedAt)
      : EMPTY_PLACEHOLDER;
    const lastSeen = formatHistoryRecordDate(row.fecha, row.scannedAt);
    const sortTimestamp = resolveSortTimestamp(row.scannedAt, row.fecha);

    pushDeclaration(normalizedFreq, {
      code: code || EMPTY_PLACEHOLDER,
      rawCode,
      year: extractDeclarationYear(rawCode),
      isActive: false,
      antennaCorrespondence,
      firstSeen,
      lastUpdated: EMPTY_PLACEHOLDER,
      lastSeen,
      sortTimestamp,
    });
  }

  // 4. Build and sort grouped rows
  const frequencyRows: FrequencyGroupRow[] = [];
  for (const [normalizedFreq, declarations] of declarationsByFreq.entries()) {
    declarations.sort((a, b) => {
      if (a.isActive !== b.isActive) {
        return a.isActive ? -1 : 1;
      }
      const yearA = a.year ?? Number.POSITIVE_INFINITY;
      const yearB = b.year ?? Number.POSITIVE_INFINITY;
      if (yearA !== yearB) {
        return yearA - yearB;
      }
      const codeDiff = a.code.localeCompare(b.code, 'es', { numeric: true });
      if (codeDiff !== 0) {
        return codeDiff;
      }
      return a.sortTimestamp.localeCompare(b.sortTimestamp);
    });

    let oldestYear: number | null = null;
    for (let i = 0; i < declarations.length; i++) {
      const y = declarations[i].year;
      if (y !== null && (oldestYear === null || y < oldestYear)) {
        oldestYear = y;
      }
    }

    const sortFreqInput = hasExplicitGhzByFreq.has(normalizedFreq)
      ? `${normalizedFreq} GHz`
      : normalizedFreq;

    frequencyRows.push({
      normalizedFreq,
      displayFreq: formatFrequencyDisplay(normalizedFreq),
      sortFreqMhz: getFrequencySortMhz(sortFreqInput),
      oldestYear,
      extraCount: Math.max(0, declarations.length - 1),
      hasActive: declarations.some((item) => item.isActive),
      declarations,
      defaultSelectedIndex: 0,
    });
  }

  frequencyRows.sort((a, b) => {
    const yearA = a.oldestYear ?? Number.POSITIVE_INFINITY;
    const yearB = b.oldestYear ?? Number.POSITIVE_INFINITY;
    if (yearA !== yearB) {
      return yearA - yearB;
    }
    if (a.sortFreqMhz !== b.sortFreqMhz) {
      return a.sortFreqMhz - b.sortFreqMhz;
    }
    return compareFrequencyRanges(a.normalizedFreq, b.normalizedFreq);
  });

  const concesionesState: 'ready' | 'empty' | 'pending' =
    frequencyRows.length > 0
      ? 'ready'
      : isEliminated ||
          Array.isArray(member.concesiones) ||
          Array.isArray(member.bandas) ||
          Array.isArray(member.frecuencias)
        ? 'empty'
        : 'pending';

  const formattedCoords =
    Number.isFinite(member.lat) && Number.isFinite(member.lon)
      ? `${member.lat.toFixed(6)}, ${member.lon.toFixed(6)}`
      : EMPTY_PLACEHOLDER;

  const isCartel5g = isEliminated ? false : isCartel5gAntenna(member);
  const isMicro = isEliminated
    ? false
    : !isCartel5g && (siteIsMicro ?? isMicroAntenna(member));

  return {
    antenna: member,
    operatorKey,
    displayName,
    brandColor: style.brandColor,
    brandColorMuted: style.brandColorMuted,
    isCartel5g,
    isMicro,
    isEliminated,
    eliminatedDate,
    formattedAddress: formatStationAddress(member),
    formattedCoords,
    antennaCodes,
    concesionesState,
    frequencyRows,
    unicoMatch: isEliminated
      ? null
      : (unicoDeclaredById?.get(member.id) ?? null),
    rmrMatch: isEliminated ? null : (rmrDeclaredById?.get(member.id) ?? null),
    backhaulMatch: isEliminated
      ? null
      : (backhaulDeclaredById?.get(member.id) ?? null),
  };
}

/**
 * Construye el modelo de vista completo para la tarjeta informativa de una antena
 * (incluyendo emplazamientos compartidos `< 18 m`, orden fijo de operadoras y cruce histórico
 * con `novedades.json` y `eliminaciones.json`).
 */
export function buildAntennaCardViewModel(
  params: BuildAntennaCardViewModelParams,
): AntennaCardViewModel {
  const {
    antenna,
    allAntenas,
    colocatedSiteIndex,
    antenasUpdatedAt,
    novedades,
    eliminaciones,
    unicoDeclaredById,
    rmrDeclaredById,
    backhaulDeclaredById,
    baseHref,
  } = params;

  const site = resolvePhysicalSiteForAntenna(
    antenna,
    allAntenas,
    colocatedSiteIndex,
  );

  const memberCount = site.members.length;
  const matchers: MemberHistoryMatcher[] = new Array(memberCount);
  const novedadesByMember: NovedadRecord[][] = new Array(memberCount);
  const eliminacionesByMember: EliminacionRecord[][] = new Array(memberCount);
  const stationEliminacionByMember: (EliminacionRecord | null)[] = new Array(
    memberCount,
  ).fill(null);

  for (let i = 0; i < memberCount; i++) {
    matchers[i] = createMemberHistoryMatcher(site.members[i]);
    novedadesByMember[i] = [];
    eliminacionesByMember[i] = [];
  }

  if (novedades && novedades.length > 0) {
    for (let i = 0; i < novedades.length; i++) {
      const row = novedades[i];
      if (row.tipo !== 'frecuencia') continue;
      for (let m = 0; m < memberCount; m++) {
        if (matchesHistoryRowToMember(row, matchers[m])) {
          novedadesByMember[m].push(row);
        }
      }
    }
  }

  if (eliminaciones && eliminaciones.length > 0) {
    for (let i = 0; i < eliminaciones.length; i++) {
      const row = eliminaciones[i];
      if (row.tipo === 'frecuencia') {
        for (let m = 0; m < memberCount; m++) {
          if (matchesHistoryRowToMember(row, matchers[m])) {
            eliminacionesByMember[m].push(row);
          }
        }
      } else if (row.tipo === 'antena') {
        for (let m = 0; m < memberCount; m++) {
          if (matchesHistoryRowToMember(row, matchers[m])) {
            const prev = stationEliminacionByMember[m];
            if (
              !prev ||
              isLaterTimestamp(
                row.scannedAt,
                row.fecha,
                prev.scannedAt,
                prev.fecha,
              )
            ) {
              stationEliminacionByMember[m] = row;
            }
          }
        }
      }
    }
  }

  const sections: OperatorSectionViewModel[] = new Array(memberCount);
  for (let i = 0; i < memberCount; i++) {
    sections[i] = buildOperatorSectionViewModel(
      site.members[i],
      novedadesByMember[i],
      eliminacionesByMember[i],
      stationEliminacionByMember[i],
      antenasUpdatedAt,
      unicoDeclaredById,
      rmrDeclaredById,
      backhaulDeclaredById,
      site.isMicro,
    );
  }

  const antenasMovilesSiteCode = selectAntenasMovilesSiteCode(antenna, sections);

  return {
    primaryAntenna: antenna,
    siteMemberIds: site.memberIds,
    siteLat: site.lat,
    siteLon: site.lon,
    sections,
    googleMapsUrl: getGoogleMapsPinUrl(site.lat, site.lon),
    streetViewUrl: getStreetViewUrl(site.lat, site.lon),
    shareUrl: getAntennaShareUrl(antenna, baseHref),
    antenasMovilesSiteCode,
    antenasMovilesBetaUrl: getAntenasMovilesBetaUrl(antenasMovilesSiteCode),
    antenasMovilesMapUrl: getAntenasMovilesMapUrl(site.lat, site.lon),
  };
}
