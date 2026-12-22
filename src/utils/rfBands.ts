import {
  OPERATOR_ORDER,
  antennaHasN78Band,
  isXferaLegalEntity,
  normalizeOperatorKeyInput,
  shouldSkipExactCoordSameOperatorFusion,
  type AntennaRecord,
  type ConcesionBanda,
  type OperatorKey,
} from '../types/antena';

export type SmallCellVisibilityMode = 'hide' | 'show' | 'exclusive';

export const ALL_RF_BAND_CODES = [
  'N28',
  'N28+',
  'B20',
  'G9',
  'B3',
  'B1',
  'B38',
  'B7',
  'B7+',
  'N78',
  'N258',
] as const;

export type RfBandCode = (typeof ALL_RF_BAND_CODES)[number];

/**
 * Normaliza cualquier etiqueta comercial de banda móvil a su formato canónico,
 * unificando las etiquetas heredadas de MINETUR "26MHz"/"27MHz" ("26 MHz"/"27 MHz")
 * y variantes GHz ("26GHz"/"27GHz") en la banda única "26 GHz".
 */
export function normalizeCommercialBandLabel(raw: string): string {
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

/**
 * Extrae el valor numérico equivalente en MHz de una etiqueta de banda comercial
 * (ej. "700 MHz" -> 700, "3500 MHz" -> 3500, "26 GHz" -> 26000) para ordenación estricta.
 */
export function parseBandMhzSortValue(label: string): number {
  const normalized = normalizeCommercialBandLabel(label);
  const match = /(\d+(?:[.,]\d+)?)/.exec(normalized);
  if (!match) return Number.POSITIVE_INFINITY;
  const num = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(num)) return Number.POSITIVE_INFINITY;
  return /ghz/i.test(normalized) ? num * 1000 : num;
}

export function compareBandLabels(a: string, b: string): number {
  const valA = parseBandMhzSortValue(a);
  const valB = parseBandMhzSortValue(b);
  if (valA !== valB) return valA - valB;
  return a.localeCompare(b, 'es', { numeric: true });
}

/**
 * Normaliza, deduplica y ordena numéricamente las bandas comerciales de una estación
 * (situando "26 GHz" justo después de "3500 MHz").
 */
export function normalizeAntennaBandsList(
  bandas: readonly string[] | undefined,
): string[] {
  if (!bandas || bandas.length === 0) {
    return [];
  }
  const seen = new Set<string>();
  for (let i = 0; i < bandas.length; i++) {
    const normalized = normalizeCommercialBandLabel(bandas[i]);
    if (normalized) {
      seen.add(normalized);
    }
  }
  return Array.from(seen).sort(compareBandLabels);
}

export function isNormalizedBandsArray(bandas: readonly string[]): boolean {
  for (let i = 0; i < bandas.length; i++) {
    const raw = bandas[i];
    if (!raw || normalizeCommercialBandLabel(raw) !== raw) {
      return false;
    }
    if (i > 0 && compareBandLabels(bandas[i - 1], raw) >= 0) {
      return false;
    }
  }
  return true;
}

export function parseFrequencyRangeSortBounds(raw: string): [number, number] {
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

export function compareFrequencyRanges(a: string, b: string): number {
  const [startA, endA] = parseFrequencyRangeSortBounds(a);
  const [startB, endB] = parseFrequencyRangeSortBounds(b);
  if (startA !== startB) return startA - startB;
  if (endA !== endB) return endA - endB;
  return a.localeCompare(b, 'es', { numeric: true });
}

const COMMERCIAL_FREQ_RANGE_RE =
  /^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)(?:\s*(?:MHz|GHz))?$/i;

/**
 * Clasifica un rango de frecuencias de MINETUR en su etiqueta comercial española
 * con paridad exacta respecto a `classify_frequency_band` de `scripts/fetch_antenas.py`.
 * Conserva `'1500 MHz'` por paridad pasiva con Python sin añadirlo a `ALL_RF_BAND_CODES`.
 */
export function classifyCommercialBandFromFrequencyRange(
  raw: string,
): string | null {
  const trimmed = raw.trim();
  const match = COMMERCIAL_FREQ_RANGE_RE.exec(trimmed);
  if (!match) return null;
  const a = Number(match[1]);
  const b = Number(match[2]);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  let lo = Math.min(a, b);
  let hi = Math.max(a, b);
  if (GHZ_UNIT_RE.test(trimmed) && hi < 1000) {
    lo *= 1000;
    hi *= 1000;
  }
  const mid = (lo + hi) / 2;
  if (
    (lo >= 24.0 && lo <= 29.5 && hi >= 24.0 && hi <= 29.5) ||
    (mid >= 24000 && mid <= 29500)
  ) {
    return '26 GHz';
  }
  if (mid >= 700 && mid <= 790) return '700 MHz';
  if (mid > 790 && mid <= 870) return '800 MHz';
  if (mid >= 875 && mid <= 965) return '900 MHz';
  if (mid >= 1420 && mid <= 1520) return '1500 MHz';
  if (mid >= 1700 && mid <= 1890) return '1800 MHz';
  if (lo >= 1900 && lo < 1920 && hi <= 1920) return '1900 MHz';
  if (lo >= 1920 && mid <= 2200) return '2100 MHz';
  if (mid >= 2490 && mid <= 2700) return '2600 MHz';
  if (mid >= 3300 && mid <= 3900) return '3500 MHz';
  const roundedMid = Math.round(mid);
  if (roundedMid >= 1900 && roundedMid <= 2170) {
    if (lo < hi) {
      let loLabel = Math.round(lo);
      let hiLabel = Math.round(hi);
      if (
        (loLabel >= 1920 && hiLabel <= 2170) ||
        (loLabel >= 1900 && hiLabel <= 1920)
      ) {
        loLabel = Math.floor(lo);
        hiLabel = Math.ceil(hi);
      }
      return `${loLabel}-${hiLabel} MHz`;
    }
    return `${Math.floor(lo)} MHz`;
  }
  return `${roundedMid} MHz`;
}

/**
 * Reconstruye `bandas` y `frecuencias` ordenadas y deduplicadas a partir de `concesiones`
 * (esquema compacto v2).
 */
export function deriveBandasAndFrecuenciasFromConcesiones(
  concesiones: readonly ConcesionBanda[],
  compareBand: (a: string, b: string) => number = compareBandLabels,
  compareFreq: (a: string, b: string) => number = compareFrequencyRanges,
): { bandas: string[]; frecuencias: string[] } {
  if (concesiones.length === 0) {
    return { bandas: [], frecuencias: [] };
  }
  const bandSet = new Set<string>();
  const freqSet = new Set<string>();
  for (let i = 0; i < concesiones.length; i++) {
    const freq = concesiones[i]?.freq?.trim();
    if (!freq) continue;
    freqSet.add(freq);
    const band = classifyCommercialBandFromFrequencyRange(freq);
    if (band) {
      bandSet.add(band);
    }
  }
  return {
    bandas: Array.from(bandSet).sort(compareBand),
    frecuencias: Array.from(freqSet).sort(compareFreq),
  };
}

/**
 * Hidrata `bandas` y `frecuencias` en un registro compacto v2 (copy-on-write, sin mutar `ant`).
 * - Si ya trae `bandas` y `frecuencias` explícitas (v1), las preserva normalizando `bandas` solo si hace falta.
 * - Si `concesiones` no es un array (antena nunca escaneada), devuelve `ant` intacto (`undefined` -> "Sinc. incremental").
 * - Si `concesiones` es `[]`, deriva `bandas: []` y `frecuencias: []` ("Sin detalle").
 */
export function hydrateAntennaRecordBands(
  ant: AntennaRecord,
  compareBand: (a: string, b: string) => number = compareBandLabels,
  compareFreq: (a: string, b: string) => number = compareFrequencyRanges,
): AntennaRecord {
  const hasBandas = Array.isArray(ant.bandas);
  const hasFreqs = Array.isArray(ant.frecuencias);
  if (hasBandas && hasFreqs) {
    return isNormalizedBandsArray(ant.bandas!)
      ? ant
      : {
          ...ant,
          bandas: normalizeAntennaBandsList(ant.bandas!),
        };
  }
  if (!Array.isArray(ant.concesiones)) {
    return ant;
  }
  const derived = deriveBandasAndFrecuenciasFromConcesiones(
    ant.concesiones,
    compareBand,
    compareFreq,
  );
  return {
    ...ant,
    bandas: hasBandas
      ? normalizeAntennaBandsList(ant.bandas!)
      : derived.bandas,
    frecuencias: hasFreqs ? ant.frecuencias : derived.frecuencias,
  };
}

export const BIT_N28 = 1 << 0;
export const BIT_N28_PLUS = 1 << 1;
const BIT_B20 = 1 << 2;
export const BIT_G9 = 1 << 3;
export const BIT_B3 = 1 << 4;
export const BIT_B1 = 1 << 5;
const BIT_B38 = 1 << 6;
export const BIT_B7 = 1 << 7;
const BIT_B7_PLUS = 1 << 8;
export const BIT_N78 = 1 << 9;
export const BIT_N258 = 1 << 10;
export const CARTEL_5G_MASK_N78_B3 = BIT_N78 | BIT_B3;
export const CARTEL_5G_MASK_N78_B7 = BIT_N78 | BIT_B7;
const BIT_SAW_2600_RANGE = 1 << 11;
const BIT_SAW_700_RANGE = 1 << 12;
const BIT_EXPLICIT_N28_CODE = 1 << 13;
export const BIT_HAS_UNKNOWN_BAND = 1 << 14;
export const BIT_HAS_UNRECOGNIZED_1900 = 1 << 15;
export const BIT_HAS_ANY_UNKNOWN_BAND =
  BIT_HAS_UNKNOWN_BAND | BIT_HAS_UNRECOGNIZED_1900;
export const RF_BAND_BITS_MASK = 0x7ff;
export const RF_BAND_RAW_BITS_MASK =
  RF_BAND_BITS_MASK | BIT_HAS_ANY_UNKNOWN_BAND;
const RF_BAND_CACHE_SIZE = 1 << ALL_RF_BAND_CODES.length;
const BIT_UNMATCHABLE_BAND = 1 << 14;

/**
 * Opción virtual del filtro de bandas del mapa: antenas de Movistar con N78 que comparten
 * emplazamiento multioperador (`< 18 m`) con DIGI, así como las antenas de DIGI de esos
 * emplazamientos (comparten esa banda N78 y la tarjeta de bandas muestra "N78+").
 * No es una banda RF propia, por lo que no forma parte de `ALL_RF_BAND_CODES` ni de las máscaras de 11 bits.
 */
export const N78_PLUS_FILTER_BAND = 'N78+';
/** Bit virtual (fuera de las máscaras `Uint16Array`) que marca la opción "N78+" del filtro de bandas */
export const BIT_N78_PLUS_FILTER = 1 << 16;

/**
 * Añade el bit virtual "N78+" a la máscara RF de una antena marcada como "N78+".
 * Cuando `injectSharedN78` es `true` (antena DIGI en emplazamiento compartido con Telefónica N78),
 * inyecta tanto `BIT_N78` como `BIT_N78_PLUS_FILTER` para que coincida con los filtros "N78" y "N78+".
 */
export function applyN78PlusFilterBit(
  antMask: number,
  isN78PlusAntenna: boolean | undefined,
  injectSharedN78 = false,
): number {
  if (isN78PlusAntenna !== true) {
    return antMask;
  }
  if (injectSharedN78) {
    return antMask | BIT_N78 | BIT_N78_PLUS_FILTER;
  }
  return (antMask & BIT_N78) !== 0 ? antMask | BIT_N78_PLUS_FILTER : antMask;
}

/**
 * Los 14 conjuntos canónicos exclusivos de bandas permitidos para la categoría "Micro"
 * (solos o combinados únicamente con frecuencias sin reconocer de 1900–1920 MHz).
 */
export const MICRO_ALLOWED_BAND_MASKS: ReadonlySet<number> = new Set<number>([
  BIT_B7,
  BIT_B3,
  BIT_N78,
  BIT_N78 | BIT_B7,
  BIT_N78 | BIT_B7 | BIT_B3,
  BIT_B1 | BIT_B3,
  BIT_B1 | BIT_B3 | BIT_G9,
  BIT_N78 | BIT_B1 | BIT_B3 | BIT_G9,
  BIT_B1,
  BIT_N78 | BIT_B3,
  BIT_N78 | BIT_B3 | BIT_G9,
  BIT_N78 | BIT_B7 | BIT_G9,
  BIT_N78 | BIT_B7 | BIT_B1 | BIT_B3 | BIT_G9,
  BIT_B7 | BIT_G9,
]);

/**
 * Máscara canónica `"B3+G9"` confirmable como "Micro" cuando existe al menos una Micro
 * intrínseca de otra operadora dentro del rango de fusión de círculos (`< 18 m`).
 */
export const MICRO_CONFIRMABLE_B3_G9_MASK = BIT_B3 | BIT_G9;

const BAND_CODE_ENTRIES: ReadonlyArray<readonly [bit: number, code: string]> = [
  [BIT_N258, 'n258'],
  [BIT_N78, 'n78'],
  [BIT_B7_PLUS, 'b7+'],
  [BIT_B7, 'b7'],
  [BIT_B38, 'b38'],
  [BIT_B1, 'b1'],
  [BIT_B3, 'b3'],
  [BIT_G9, 'g9'],
  [BIT_B20, 'b20'],
  [BIT_N28_PLUS, 'n28+'],
  [BIT_N28, 'n28'],
];

const BAND_MASK_TEXT_CACHE = new Array<string | undefined>(RF_BAND_CACHE_SIZE);
BAND_MASK_TEXT_CACHE[0] = '';

const BAND_MASK_CODES_CACHE = new Array<readonly RfBandCode[] | undefined>(
  RF_BAND_CACHE_SIZE,
);
BAND_MASK_CODES_CACHE[0] = [];

const FREQ_NUM_TOKEN_RE = /\d+(?:[.,]\d+)?/g;
const GHZ_UNIT_RE = /ghz/i;
const DIRECT_BAND_CODE_BITS = new Map<string, number>([
  ['n258', BIT_N258],
  ['n78', BIT_N78],
  ['b7+', BIT_B7_PLUS],
  ['b7', BIT_B7],
  ['b38', BIT_B38],
  ['b1', BIT_B1],
  ['b3', BIT_B3],
  ['g9', BIT_G9],
  ['b20', BIT_B20],
  ['n28+', BIT_N28_PLUS],
  ['n28', BIT_N28 | BIT_EXPLICIT_N28_CODE],
]);

function lookupDirectBandCodeBits(trimmed: string): number | undefined {
  const lower = trimmed.toLowerCase();
  const direct = DIRECT_BAND_CODE_BITS.get(lower);
  if (direct !== undefined) return direct;
  if (lower.includes('+')) {
    return DIRECT_BAND_CODE_BITS.get(lower.replace(/\s*\+\s*/g, '+'));
  }
  return undefined;
}

function parseDecimalToken(token: string): number {
  return token.includes(',') ? Number(token.replace(',', '.')) : Number(token);
}

function classifyFrequencyRangeBits(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const directBit = lookupDirectBandCodeBits(trimmed);
  if (directBit !== undefined) {
    return directBit;
  }

  FREQ_NUM_TOKEN_RE.lastIndex = 0;
  const m1 = FREQ_NUM_TOKEN_RE.exec(trimmed);
  if (!m1) return BIT_HAS_UNKNOWN_BAND;
  const m2 = FREQ_NUM_TOKEN_RE.exec(trimmed);
  const a = parseDecimalToken(m1[0]);
  const b = m2 ? parseDecimalToken(m2[0]) : a;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return BIT_HAS_UNKNOWN_BAND;

  let lo = a <= b ? a : b;
  let hi = a <= b ? b : a;
  if (GHZ_UNIT_RE.test(trimmed) && hi < 1000) {
    lo *= 1000;
    hi *= 1000;
  }

  if ((lo >= 24 && hi <= 29.5) || (lo >= 24000 && hi <= 29500)) {
    return BIT_N258;
  }
  if (lo >= 3300 && hi <= 3900) {
    return BIT_N78;
  }
  if (lo >= 2490 && hi <= 2700) {
    if (
      m2 !== null &&
      lo >= 2679.5 &&
      lo <= 2680.5 &&
      hi >= 2689.5 &&
      hi <= 2690.5
    ) {
      return BIT_B7_PLUS | BIT_SAW_2600_RANGE;
    }
    if (
      (m2 !== null && lo >= 2570 && hi <= 2620) ||
      (m2 === null && lo > 2570 && hi < 2620 && lo !== 2600)
    ) {
      return BIT_B38 | BIT_SAW_2600_RANGE;
    }
    return BIT_B7 | BIT_SAW_2600_RANGE;
  }
  if (lo >= 1920 && hi <= 2170) {
    return BIT_B1;
  }
  if (lo >= 1900 && hi <= 1920) {
    return BIT_HAS_UNRECOGNIZED_1900;
  }
  if (lo >= 1710 && hi <= 1880) {
    return BIT_B3;
  }
  if (lo >= 880 && hi <= 960) {
    return BIT_G9;
  }
  if (lo >= 791 && hi <= 862) {
    return BIT_B20;
  }
  if (lo >= 698 && hi <= 788.5) {
    if (
      m2 !== null &&
      lo >= 757.5 &&
      lo <= 758.5 &&
      hi >= 787.5 &&
      hi <= 788.5
    ) {
      return BIT_N28_PLUS | BIT_SAW_700_RANGE;
    }
    return BIT_N28 | BIT_SAW_700_RANGE;
  }
  return BIT_HAS_UNKNOWN_BAND;
}

function classifyCommercialBandLabelBits(
  rawLabel: string,
  saw2600Range: boolean,
  saw700Range: boolean,
): number {
  const trimmed = rawLabel.trim();
  if (!trimmed) return 0;
  const directBit = lookupDirectBandCodeBits(trimmed);
  if (directBit !== undefined) {
    return directBit;
  }

  FREQ_NUM_TOKEN_RE.lastIndex = 0;
  const m1 = FREQ_NUM_TOKEN_RE.exec(trimmed);
  if (!m1) return BIT_HAS_UNKNOWN_BAND;
  const m2 = FREQ_NUM_TOKEN_RE.exec(trimmed);
  if (m2 !== null) {
    const rangeBits = classifyFrequencyRangeBits(trimmed);
    return rangeBits !== 0 ? rangeBits : BIT_HAS_UNKNOWN_BAND;
  }

  let val = parseDecimalToken(m1[0]);
  if (!Number.isFinite(val)) return BIT_HAS_UNKNOWN_BAND;
  if (GHZ_UNIT_RE.test(trimmed) && val < 1000) {
    val *= 1000;
  }

  if ((val >= 24 && val <= 29.5) || (val >= 24000 && val <= 29500)) {
    return BIT_N258;
  }
  if (val >= 3300 && val <= 3900) {
    return BIT_N78;
  }
  if (val >= 2490 && val <= 2700) {
    if (val > 2570 && val < 2620 && val !== 2600) {
      return BIT_B38;
    }
    return saw2600Range ? 0 : BIT_B7;
  }
  if (val >= 1920 && val <= 2170) {
    return BIT_B1;
  }
  if (val >= 1900 && val < 1920) {
    return BIT_HAS_UNRECOGNIZED_1900;
  }
  if (val >= 1710 && val <= 1880) {
    return BIT_B3;
  }
  if (val >= 880 && val <= 960) {
    return BIT_G9;
  }
  if (val >= 791 && val <= 862) {
    return BIT_B20;
  }
  if (val >= 698 && val <= 788.5) {
    return saw700Range ? 0 : BIT_N28;
  }
  return BIT_HAS_UNKNOWN_BAND;
}

export function computeAntennaRfBandMaskRaw(
  ant: Pick<AntennaRecord, 'bandas' | 'frecuencias' | 'concesiones'>,
): number {
  const { frecuencias, concesiones, bandas } = ant;
  if (
    (!frecuencias || frecuencias.length === 0) &&
    (!concesiones || concesiones.length === 0) &&
    (!bandas || bandas.length === 0)
  ) {
    return 0;
  }

  let mask = 0;
  if (frecuencias && frecuencias.length > 0) {
    for (let i = 0; i < frecuencias.length; i++) {
      mask |= classifyFrequencyRangeBits(frecuencias[i]);
    }
  } else if (concesiones) {
    for (let i = 0; i < concesiones.length; i++) {
      mask |= classifyFrequencyRangeBits(concesiones[i].freq);
    }
  }
  if (
    (mask & BIT_N28_PLUS) !== 0 &&
    (mask & BIT_EXPLICIT_N28_CODE) === 0
  ) {
    mask &= ~BIT_N28;
  }
  if (bandas) {
    const saw2600Range = (mask & BIT_SAW_2600_RANGE) !== 0;
    const saw700Range = (mask & BIT_SAW_700_RANGE) !== 0;
    for (let i = 0; i < bandas.length; i++) {
      mask |= classifyCommercialBandLabelBits(
        bandas[i],
        saw2600Range,
        saw700Range,
      );
    }
    if (
      (mask & BIT_N28_PLUS) !== 0 &&
      (mask & BIT_EXPLICIT_N28_CODE) === 0
    ) {
      mask &= ~BIT_N28;
    }
  }

  return mask & RF_BAND_RAW_BITS_MASK;
}

export function computeAntennaRfBandMask(
  ant: Pick<AntennaRecord, 'bandas' | 'frecuencias' | 'concesiones'>,
): number {
  return computeAntennaRfBandMaskRaw(ant) & RF_BAND_BITS_MASK;
}

const ELIGIBLE_5G_DECLARATION_BANDS_MASK =
  BIT_N28 | BIT_N28_PLUS | BIT_N78;
const CONCESSION_DECLARATION_YEAR_RE = /-(\d{2})\d*$/;

/**
 * Extrae el año de primera declaración en formato de 4 dígitos a partir de los 2 primeros
 * dígitos tras el último guion del código de concesión MINETUR
 * (ej. `"M M -2500568"` → `2025`, `"MM-0436756"` → `2004`).
 * Espejo exacto de `extract_concession_declaration_year` en `scripts/build_unico_5g.py`.
 */
export function extractConcessionDeclarationYear(
  rawRef: string | undefined | null,
): number | null {
  if (typeof rawRef !== 'string') {
    return null;
  }
  const normalized = rawRef.replace(/\s+/g, '');
  if (!normalized) {
    return null;
  }
  const match = CONCESSION_DECLARATION_YEAR_RE.exec(normalized);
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
 * Comprueba si una estación real dispone de al menos una concesión activa de banda 5G
 * elegible (`N28`, `N28+` o `N78`) cuyo código de frecuencia (`ref`) tenga un año de
 * declaración comprendido en `[minYear, maxYear]` (inclusive).
 * Espejo exacto de `has_eligible_5g_declaration_in_year_range` en `scripts/build_unico_5g.py`.
 */
export function hasEligible5gDeclarationInYearRange(
  ant: Pick<AntennaRecord, 'concesiones'> | null | undefined,
  minYear: number,
  maxYear: number,
): boolean {
  const concesiones = ant?.concesiones;
  if (!Array.isArray(concesiones) || concesiones.length === 0) {
    return false;
  }
  for (let i = 0; i < concesiones.length; i++) {
    const item = concesiones[i];
    if (!item || typeof item.freq !== 'string') {
      continue;
    }
    if (
      (classifyFrequencyRangeBits(item.freq) &
        ELIGIBLE_5G_DECLARATION_BANDS_MASK) ===
      0
    ) {
      continue;
    }
    const year = extractConcessionDeclarationYear(item.ref);
    if (year !== null && year >= minYear && year <= maxYear) {
      return true;
    }
  }
  return false;
}

const DIGI_WORD_RE = /\bDIGI\b/;

interface ClassifiedOperatorText {
  isOrangeOverride: boolean;
  isDigiOverride: boolean;
  classified: OperatorKey | null;
}

const OPERATOR_TEXT_CLASSIFY_CACHE = new Map<string, ClassifiedOperatorText>();
const OPERATOR_TEXT_CLASSIFY_CACHE_MAX_SIZE = 512;

function stripAccentsUpperTrim(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
}

function classifyOperatorTextUpper(textUpper: string): OperatorKey | null {
  if (!textUpper) return null;
  if (textUpper.includes('AVATEL') || isXferaLegalEntity(textUpper)) {
    return 'orange';
  }
  if (textUpper.includes('DS MOBILE') || DIGI_WORD_RE.test(textUpper)) {
    return 'digi';
  }
  if (textUpper.includes('TELEFONICA') || textUpper.includes('MOVISTAR')) {
    return 'movistar';
  }
  if (textUpper.includes('ORANGE') || textUpper.includes('MASORANGE')) {
    return 'orange';
  }
  if (textUpper.includes('VODAFONE')) {
    return 'vodafone';
  }
  return null;
}

function inspectOperatorText(raw: unknown): ClassifiedOperatorText | null {
  if (typeof raw !== 'string') return null;
  const cached = OPERATOR_TEXT_CLASSIFY_CACHE.get(raw);
  if (cached !== undefined) {
    return cached;
  }
  const upper = stripAccentsUpperTrim(raw);
  if (!upper) {
    return null;
  }
  const info: ClassifiedOperatorText = {
    isOrangeOverride: upper.includes('AVATEL') || isXferaLegalEntity(upper),
    isDigiOverride: upper.includes('DS MOBILE') || DIGI_WORD_RE.test(upper),
    classified: classifyOperatorTextUpper(upper),
  };
  if (
    OPERATOR_TEXT_CLASSIFY_CACHE.size >= OPERATOR_TEXT_CLASSIFY_CACHE_MAX_SIZE
  ) {
    OPERATOR_TEXT_CLASSIFY_CACHE.clear();
  }
  OPERATOR_TEXT_CLASSIFY_CACHE.set(raw, info);
  return info;
}

/**
 * Resuelve la clave canónica de operadora (`movistar`, `orange`, `vodafone`, `digi`, `otros`)
 * con paridad exacta respecto a `resolve_canonical_operator_key` en `scripts/build_unico_5g.py`,
 * evitando falsos positivos por subcadena en DIGI (p. ej. `TELEAST DIGITAL, SL` -> `otros`).
 */
export function resolveCanonicalOperatorKey(
  ant: Pick<AntennaRecord, 'op' | 'opRaw'>,
): OperatorKey | '' {
  const rawOp = ant.op;
  const op = typeof rawOp === 'string' ? rawOp.trim().toLowerCase() : '';
  const opRawInfo = inspectOperatorText(ant.opRaw);

  if (op === 'masmovil' || opRawInfo?.isOrangeOverride) {
    return 'orange';
  }
  if (op === 'digi' || opRawInfo?.isDigiOverride) {
    return 'digi';
  }
  if (
    op === 'movistar' ||
    op === 'orange' ||
    op === 'vodafone' ||
    op === 'otros'
  ) {
    return op;
  }
  const opInfo = inspectOperatorText(rawOp);
  if (opInfo && opInfo.classified !== null) {
    return opInfo.classified;
  }
  if (opRawInfo) {
    return opRawInfo.classified ?? 'otros';
  }
  return opInfo ? 'otros' : '';
}

/**
 * Indica si una máscara RF cruda (`computeAntennaRfBandMaskRaw`) corresponde exclusivamente
 * a `"N78 y B3"` o `"N78 y B7"`, sin ninguna otra banda conocida ni desconocida.
 */
export function isCartel5gBandMask(rawMask: number): boolean {
  const normalized = rawMask & RF_BAND_RAW_BITS_MASK;
  return (
    normalized === CARTEL_5G_MASK_N78_B3 ||
    normalized === CARTEL_5G_MASK_N78_B7
  );
}

/**
 * Determina si una estación es un "Cartel 5G" (small cell callejera de Telefónica/Movistar
 * que contiene exclusivamente las bandas `N78 + B3` o exclusivamente `N78 + B7`).
 */
export function isCartel5gAntenna(
  ant: Pick<
    AntennaRecord,
    'op' | 'opRaw' | 'bandas' | 'frecuencias' | 'concesiones'
  >,
  precomputedRawMask?: number,
): boolean {
  if (resolveCanonicalOperatorKey(ant) !== 'movistar') {
    return false;
  }
  const rawMask =
    precomputedRawMask !== undefined
      ? precomputedRawMask
      : computeAntennaRfBandMaskRaw(ant);
  return isCartel5gBandMask(rawMask);
}

/**
 * Indica si una máscara RF cruda (`computeAntennaRfBandMaskRaw`) corresponde
 * exclusivamente a una antena "Micro":
 * - Sin bandas desconocidas fuera de 1900–1920 MHz (`BIT_HAS_UNKNOWN_BAND`).
 * - O bien solo frecuencia sin reconocer de 1900–1920 MHz (`BIT_HAS_UNRECOGNIZED_1900`),
 *   o bien uno de los 14 conjuntos de `MICRO_ALLOWED_BAND_MASKS` (solo o combinado únicamente
 *   con 1900–1920 MHz).
 */
export function isMicroBandMask(rawMask: number): boolean {
  const normalized = rawMask & RF_BAND_RAW_BITS_MASK;
  if ((normalized & BIT_HAS_UNKNOWN_BAND) !== 0) {
    return false;
  }
  const canonical = normalized & RF_BAND_BITS_MASK;
  const has1900 = (normalized & BIT_HAS_UNRECOGNIZED_1900) !== 0;
  if (canonical === 0) {
    return has1900;
  }
  return MICRO_ALLOWED_BAND_MASKS.has(canonical);
}

/**
 * Indica si la provincia de una estación pertenece a la Comunidad de Madrid.
 */
export function isComunidadDeMadridProvince(prov?: string): boolean {
  if (typeof prov !== 'string' || !prov) {
    return false;
  }
  const normalized = stripAccentsUpperTrim(prov).replace(/\s+/g, ' ');
  return normalized === 'MADRID' || normalized === 'COMUNIDAD DE MADRID';
}

/**
 * Indica si una máscara RF cruda (`computeAntennaRfBandMaskRaw`) corresponde
 * exclusivamente a la configuración `"B3+G9"` (sola o combinada únicamente con
 * frecuencias sin reconocer de 1900–1920 MHz), candidata a confirmarse como "Micro"
 * cuando comparte el rango de fusión de círculos (`< 18 m`) con una Micro de otra operadora.
 */
export function isMicroB3G9CandidateBandMask(rawMask: number): boolean {
  const normalized = rawMask & RF_BAND_RAW_BITS_MASK;
  if ((normalized & BIT_HAS_UNKNOWN_BAND) !== 0) {
    return false;
  }
  return (normalized & RF_BAND_BITS_MASK) === MICRO_CONFIRMABLE_B3_G9_MASK;
}

/**
 * Indica si una estación no-DIGI tiene configuración exclusiva `"B3+G9"` candidata
 * a confirmarse como "Micro" por proximidad (`< 18 m`) a una Micro de otra operadora.
 */
export function isMicroB3G9CandidateAntenna(
  ant: Pick<
    AntennaRecord,
    'op' | 'opRaw' | 'bandas' | 'frecuencias' | 'concesiones'
  >,
  precomputedRawMask?: number,
): boolean {
  if (resolveCanonicalOperatorKey(ant) === 'digi') {
    return false;
  }
  const rawMask =
    (precomputedRawMask !== undefined
      ? precomputedRawMask
      : computeAntennaRfBandMaskRaw(ant)) & RF_BAND_RAW_BITS_MASK;
  return isMicroB3G9CandidateBandMask(rawMask);
}

/**
 * Determina dinámicamente si una estación (tras completar la fusión de misma operadora)
 * pertenece intrínsecamente a la categoría "Micro":
 * - Excluye DIGI y Carteles 5G de Telefónica/Movistar (100 % mutuamente excluyente).
 * - Incluye estaciones no-DIGI ya escaneadas con `concesiones: []` (sin incluir pendientes
 *   donde `concesiones` es `undefined` ni v1 sin `concesiones`).
 * - Cuando existen bits RF, exige `isMicroBandMask(rawMask)` o bien configuración exclusiva
 *   `"G9"` (sola o con 1900–1920 MHz, sin bandas desconocidas externas) en la Comunidad de Madrid.
 * Nota: tanto la exclusión contextual cuando una estación coincide en coordenadas exactas (`0 m`)
 * con una Macro (no-Cartel 5G) como la confirmación de `"B3+G9"` por proximidad (`< 18 m`) con una
 * Micro superviviente de otra operadora se resuelven en `computeMicroMaskForAntenas`.
 */
export function isMicroAntenna(
  ant: Pick<
    AntennaRecord,
    'op' | 'opRaw' | 'bandas' | 'frecuencias' | 'concesiones'
  > &
    Partial<Pick<AntennaRecord, 'prov'>>,
  precomputedRawMask?: number,
): boolean {
  const canonicalOp = resolveCanonicalOperatorKey(ant);
  if (canonicalOp === 'digi') {
    return false;
  }
  const rawMask =
    (precomputedRawMask !== undefined
      ? precomputedRawMask
      : computeAntennaRfBandMaskRaw(ant)) & RF_BAND_RAW_BITS_MASK;
  if (canonicalOp === 'movistar' && isCartel5gBandMask(rawMask)) {
    return false;
  }
  if (rawMask === 0) {
    return (
      Array.isArray(ant.concesiones) &&
      ant.concesiones.length === 0 &&
      (!ant.frecuencias || ant.frecuencias.length === 0) &&
      (!ant.bandas || ant.bandas.length === 0)
    );
  }
  if (isMicroBandMask(rawMask)) {
    return true;
  }
  return (
    (rawMask & BIT_HAS_UNKNOWN_BAND) === 0 &&
    (rawMask & RF_BAND_BITS_MASK) === BIT_G9 &&
    isComunidadDeMadridProvince(ant.prov)
  );
}

/**
 * Predicado acoplado de 9 estados para los selectores `CARTELES 5G` y `MICROS`:
 * - Si al menos uno está en `'exclusive'`, muestra únicamente la unión de las categorías en `'exclusive'`.
 * - En caso contrario, muestra todo excepto las categorías marcadas en `'hide'`.
 */
export function matchesSmallCellModes(
  isCartel5g: boolean,
  isMicro: boolean,
  carteles5gMode: SmallCellVisibilityMode,
  microsMode: SmallCellVisibilityMode,
): boolean {
  if (carteles5gMode === 'exclusive' || microsMode === 'exclusive') {
    return (
      (carteles5gMode === 'exclusive' && isCartel5g) ||
      (microsMode === 'exclusive' && isMicro)
    );
  }
  if (carteles5gMode === 'hide' && isCartel5g) {
    return false;
  }
  if (microsMode === 'hide' && isMicro) {
    return false;
  }
  return true;
}

/**
 * Relajación mínima acoplada (27 casos) al enfocar o localizar una antena concreta:
 * - Si la antena ya es visible con `(carteles5gMode, microsMode)`, conserva ambos modos intactos.
 * - En caso contrario, relaja únicamente el/los modos que la ocultan a `'show'`.
 */
export function relaxSmallCellModesForAntenna(
  carteles5gMode: SmallCellVisibilityMode,
  microsMode: SmallCellVisibilityMode,
  targetIsCartel5g: boolean,
  targetIsMicro: boolean,
): {
  nextCarteles5gMode: SmallCellVisibilityMode;
  nextMicrosMode: SmallCellVisibilityMode;
} {
  if (
    matchesSmallCellModes(
      targetIsCartel5g,
      targetIsMicro,
      carteles5gMode,
      microsMode,
    )
  ) {
    return {
      nextCarteles5gMode: carteles5gMode,
      nextMicrosMode: microsMode,
    };
  }
  return {
    nextCarteles5gMode:
      (carteles5gMode === 'hide' && targetIsCartel5g) ||
      (carteles5gMode === 'exclusive' && !targetIsCartel5g)
        ? 'show'
        : carteles5gMode,
    nextMicrosMode:
      (microsMode === 'hide' && targetIsMicro) ||
      (microsMode === 'exclusive' && !targetIsMicro)
        ? 'show'
        : microsMode,
  };
}

export interface ExactCoordFusionPartition {
  /** Índices dentro del grupo que SÍ deben fusionarse en 1 sola estación (0 o >= 2) */
  fusibleIndices: number[];
  /** Índices dentro del grupo que permanecen estrictamente separados sin fusionar */
  standaloneIndices: number[];
}

/**
 * Particiona un grupo de `>= 2` declaraciones de la misma operadora en la misma coordenada exacta:
 * - Para operadoras distintas de Telefónica (`movistar`): todas se fusionan en 1 estación.
 * - Para Telefónica (`movistar`):
 *   1. Todo "Cartel 5G" (`N78+B3` o `N78+B7` en exclusiva) NUNCA se fusiona con ninguna otra antena.
 *   2. El resto de antenas no-Cartel 5G solo se fusionan si hay `>= 2` y NO aplica la excepción `2×N78`.
 */
export function partitionExactCoordSameOperatorGroup<
  T extends Pick<
    AntennaRecord,
    'op' | 'opRaw' | 'bandas' | 'frecuencias' | 'concesiones'
  >,
>(group: readonly T[]): ExactCoordFusionPartition {
  if (group.length < 2) {
    return {
      fusibleIndices: [],
      standaloneIndices: group.length === 1 ? [0] : [],
    };
  }
  const firstOp =
    normalizeOperatorKeyInput(group[0].op, group[0].opRaw) ?? group[0].op;
  if (firstOp !== 'movistar') {
    const fusibleIndices = new Array<number>(group.length);
    for (let i = 0; i < group.length; i++) {
      fusibleIndices[i] = i;
    }
    return { fusibleIndices, standaloneIndices: [] };
  }

  const cartelIndices: number[] = [];
  const nonCartelIndices: number[] = [];
  const nonCartelMembers: T[] = [];
  for (let i = 0; i < group.length; i++) {
    const item = group[i];
    if (isCartel5gAntenna(item)) {
      cartelIndices.push(i);
    } else {
      nonCartelIndices.push(i);
      nonCartelMembers.push(item);
    }
  }

  if (
    nonCartelIndices.length < 2 ||
    shouldSkipExactCoordSameOperatorFusion(nonCartelMembers)
  ) {
    const allStandalone = new Array<number>(group.length);
    for (let i = 0; i < group.length; i++) {
      allStandalone[i] = i;
    }
    return { fusibleIndices: [], standaloneIndices: allStandalone };
  }

  return {
    fusibleIndices: nonCartelIndices,
    standaloneIndices: cartelIndices,
  };
}

/**
 * Indica si algún subconjunto de un grupo de `>= 2` antenas de la misma operadora en la misma
 * coordenada exacta podría resultar fusionable (p. ej. 2 Movistar no-Cartel con N78 + 1 sin N78).
 * Los Carteles 5G jamás se fusionan en ningún subconjunto y se excluyen del riesgo.
 */
export function hasSubsetExactCoordFusionRisk(
  group: ReadonlyArray<
    Pick<
      AntennaRecord,
      'op' | 'opRaw' | 'bandas' | 'frecuencias' | 'concesiones'
    >
  >,
): boolean {
  if (group.length < 2) return false;
  const firstOp =
    normalizeOperatorKeyInput(group[0].op, group[0].opRaw) ?? group[0].op;
  if (firstOp !== 'movistar') {
    return true;
  }
  let nonCartelCount = 0;
  let nonCartelWithoutN78 = false;
  for (let i = 0; i < group.length; i++) {
    const item = group[i];
    if (isCartel5gAntenna(item)) {
      continue;
    }
    nonCartelCount++;
    if (!antennaHasN78Band(item)) {
      nonCartelWithoutN78 = true;
    }
  }
  return nonCartelCount >= 2 && nonCartelWithoutN78;
}

export function resolveAntennaRfBandCodes(
  ant: Pick<AntennaRecord, 'bandas' | 'frecuencias' | 'concesiones'>,
): RfBandCode[] {
  const codeMask = computeAntennaRfBandMask(ant);
  if (codeMask === 0) {
    return [];
  }
  let cached = BAND_MASK_CODES_CACHE[codeMask];
  if (cached === undefined) {
    const codes: RfBandCode[] = [];
    for (let b = 0; b < ALL_RF_BAND_CODES.length; b++) {
      if ((codeMask & (1 << b)) !== 0) {
        codes.push(ALL_RF_BAND_CODES[b]);
      }
    }
    cached = codes;
    BAND_MASK_CODES_CACHE[codeMask] = cached;
  }
  return cached.slice();
}

export function formatRfBandMaskText(codeMask: number): string {
  const masked = codeMask & RF_BAND_BITS_MASK;
  const cached = BAND_MASK_TEXT_CACHE[masked];
  if (cached !== undefined) {
    return cached;
  }

  const parts: string[] = [];
  for (let i = 0; i < BAND_CODE_ENTRIES.length; i++) {
    const [bit, code] = BAND_CODE_ENTRIES[i];
    if ((masked & bit) !== 0) {
      parts.push(code);
    }
  }
  const joined = parts.join(' ');
  BAND_MASK_TEXT_CACHE[masked] = joined;
  return joined;
}

export function buildSelectedRfBandsMask(bands: readonly string[]): number {
  let mask = 0;
  for (let i = 0; i < bands.length; i++) {
    const trimmed = bands[i].trim();
    if (!trimmed) continue;
    if (trimmed.toUpperCase() === N78_PLUS_FILTER_BAND) {
      mask |= BIT_N78_PLUS_FILTER;
      continue;
    }
    const bit = classifyFrequencyRangeBits(trimmed) & RF_BAND_BITS_MASK;
    mask |= bit !== 0 ? bit : BIT_UNMATCHABLE_BAND;
  }
  return mask;
}

export function matchesRfBandMask(
  antMask: number,
  selectedMask: number,
  exclusiveBands: boolean,
  excludeBands = false,
  matchAllBands = false,
): boolean {
  if (selectedMask === 0) {
    return true;
  }
  if (antMask === 0) {
    return false;
  }
  const hasN28Filter = (selectedMask & BIT_N28) !== 0;
  let positiveMatch: boolean;
  if (exclusiveBands) {
    // Precedencia determinista: "Exclusivamente" (igualdad exacta) es más estricto que "Y" (matchAllBands)
    if ((selectedMask & BIT_N78_PLUS_FILTER) !== 0) {
      // En "Exclusivamente" con N78+ marcado (solo o junto a N78), la N78+ satisface ambos
      positiveMatch =
        (antMask & BIT_N78_PLUS_FILTER) !== 0 &&
        matchesExclusiveRfBandMask(
          antMask & ~BIT_N78_PLUS_FILTER,
          (selectedMask & ~BIT_N78_PLUS_FILTER) | BIT_N78,
          hasN28Filter,
        );
    } else {
      positiveMatch = matchesExclusiveRfBandMask(
        antMask & ~BIT_N78_PLUS_FILTER,
        selectedMask,
        hasN28Filter,
      );
    }
  } else if (matchAllBands) {
    // Modo "Y" (AND): la antena debe contener TODAS las bandas seleccionadas (y puede tener más).
    // Si se marca N28, N28+ satisface N28; las N78+ conservan BIT_N78 junto a BIT_N78_PLUS_FILTER.
    const effectiveAntMask =
      hasN28Filter && (antMask & BIT_N28_PLUS) !== 0
        ? antMask | BIT_N28
        : antMask;
    positiveMatch = (effectiveAntMask & selectedMask) === selectedMask;
  } else {
    // "N78" sigue incluyendo las N78+ (tienen el bit N78); "N78+" solo casa con el bit virtual
    const effectiveSelectedMask = hasN28Filter
      ? selectedMask | BIT_N28_PLUS
      : selectedMask;
    positiveMatch = (antMask & effectiveSelectedMask) !== 0;
  }
  return excludeBands ? !positiveMatch : positiveMatch;
}

/**
 * Evalúa un filtro de bandas RF dentro de un alcance temporal acotado (por ejemplo,
 * `NOVEDADES` o `AÑO`):
 * - Si `selectedBandsMask === 0`, devuelve `true`.
 * - Si `fullAntMask === 0`, devuelve `false` (incluso con `excludeBands`, alineado con `matchesRfBandMask`).
 * - Sin `Exclusivamente`, evalúa la coincidencia positiva únicamente sobre `scopedAntMask`
 *   (unión OR por defecto, o intersección AND si `matchAllBands` está activo) y niega el
 *   resultado si `excludeBands` está activo (de modo que `scopedAntMask === 0` se conserva al excluir).
 * - Con `Exclusivamente` (precedencia sobre `matchAllBands`), exige coincidencia exacta de
 *   conjunto sobre la antena completa (`fullAntMask`) y que al menos una de las bandas
 *   seleccionadas esté presente dentro del alcance temporal (`scopedAntMask`), negando el
 *   resultado si `excludeBands` está activo.
 */
export function matchesScopedAntennaBandsFilter(
  fullAntMask: number,
  scopedAntMask: number,
  selectedBandsMask: number,
  exclusiveBands: boolean,
  excludeBands = false,
  matchAllBands = false,
): boolean {
  if (selectedBandsMask === 0) {
    return true;
  }
  if (fullAntMask === 0) {
    return false;
  }
  if (!exclusiveBands) {
    const positiveMatch = matchesRfBandMask(
      scopedAntMask,
      selectedBandsMask,
      false,
      false,
      matchAllBands,
    );
    return excludeBands ? !positiveMatch : positiveMatch;
  }
  const positiveMatch =
    matchesRfBandMask(fullAntMask, selectedBandsMask, true, false, false) &&
    matchesRfBandMask(scopedAntMask, selectedBandsMask, false, false, false);
  return excludeBands ? !positiveMatch : positiveMatch;
}

function matchesExclusiveRfBandMask(
  antMask: number,
  selectedMask: number,
  hasN28Filter: boolean,
): boolean {
  if (!hasN28Filter) {
    return antMask === selectedMask;
  }
  const hasN28PlusFilter = (selectedMask & BIT_N28_PLUS) !== 0;
  if (!hasN28PlusFilter) {
    // En modo "Exclusivamente" con N28 marcado (sin N28+ aparte), N28+ satisface N28
    const normalizedAntMask =
      (antMask & BIT_N28_PLUS) !== 0
        ? (antMask & ~BIT_N28_PLUS) | BIT_N28
        : antMask;
    return normalizedAntMask === selectedMask;
  }
  // Con N28 y N28+ marcados juntos en "Exclusivamente", N28+ satisface ambos
  return (
    (antMask & BIT_N28_PLUS) !== 0 && (antMask | BIT_N28) === selectedMask
  );
}

export type AntennaBandsFilterTarget =
  | readonly string[]
  | (Pick<AntennaRecord, 'bandas' | 'frecuencias' | 'concesiones'> & {
      op?: OperatorKey;
    })
  | undefined;

/**
 * Evalúa si las bandas RF de una antena cumplen el filtro multibanda:
 * - Modo por defecto (`exclusiveBands = false`, `matchAllBands = false`): unión (OR), basta con tener al menos 1 de las bandas seleccionadas.
 * - Modo `"Y"` (`matchAllBands = true`): intersección (AND), exige tener TODAS las bandas seleccionadas (permitiendo otras adicionales).
 * - Modo `"Exclusivamente"` (`exclusiveBands = true`): coincidencia exacta de conjunto ("ni más ni menos"); si ambos flags llegan a `true`, prevalece `exclusiveBands`.
 * - Modo exclusión (`excludeBands = true`): niega la coincidencia anterior (oculta antenas con alguna banda seleccionada en OR,
 *   con todas las seleccionadas en `"Y"`, o únicamente las de ese conjunto exacto en `"Exclusivamente"`);
 *   las antenas sin bandas RF registradas permanecen ocultas siempre que haya alguna banda seleccionada.
 * - `isN78PlusAntenna` indica si la antena es una "N78+" (Movistar con N78 o DIGI en emplazamiento compartido
 *   con Movistar N78) para evaluar las opciones `"N78"` y `"N78+"` del filtro.
 * - `injectSharedN78` inyecta `BIT_N78 | BIT_N78_PLUS_FILTER` cuando es `true` (por defecto se infiere si
 *   `antOrBands` es un objeto con `op === 'digi'`).
 */
export function matchesAntennaBandsFilter(
  antOrBands: AntennaBandsFilterTarget,
  selectedBands: readonly string[],
  exclusiveBands: boolean,
  excludeBands = false,
  isN78PlusAntenna = false,
  injectSharedN78?: boolean,
  matchAllBands = false,
): boolean {
  const selectedMask = buildSelectedRfBandsMask(selectedBands);
  if (selectedMask === 0) {
    return true;
  }
  if (antOrBands === undefined) {
    return false;
  }
  const isBandsArray = Array.isArray(antOrBands);
  const shouldInjectSharedN78 =
    injectSharedN78 ??
    (!isBandsArray &&
      (antOrBands as { op?: OperatorKey }).op === 'digi');
  if (isBandsArray) {
    if (
      antOrBands.length === 0 &&
      !(isN78PlusAntenna && shouldInjectSharedN78)
    ) {
      return false;
    }
    const antMask = applyN78PlusFilterBit(
      computeAntennaRfBandMask({ bandas: antOrBands }),
      isN78PlusAntenna,
      shouldInjectSharedN78,
    );
    return matchesRfBandMask(
      antMask,
      selectedMask,
      exclusiveBands,
      excludeBands,
      matchAllBands,
    );
  }
  const target = antOrBands as Pick<
    AntennaRecord,
    'bandas' | 'frecuencias' | 'concesiones'
  >;
  const antMask = applyN78PlusFilterBit(
    computeAntennaRfBandMask(target),
    isN78PlusAntenna,
    shouldInjectSharedN78,
  );
  return matchesRfBandMask(
    antMask,
    selectedMask,
    exclusiveBands,
    excludeBands,
    matchAllBands,
  );
}

/**
 * Calcula el siguiente conjunto de operadoras activas al pulsar una píldora de operadora:
 * - Por defecto (todas las operadoras activas), marcar 1 operadora la selecciona en exclusiva
 *   eliminando todas las demás.
 * - Si ya hay un subconjunto activo, pulsar una operadora inactiva la añade; pulsar una activa
 *   la quita, y si era la última seleccionada se restauran todas las operadoras.
 */
export function computeNextActiveOperators(
  prev: readonly OperatorKey[],
  op: OperatorKey,
): OperatorKey[] {
  const allActive =
    prev.length === OPERATOR_ORDER.length &&
    OPERATOR_ORDER.every((key) => prev.includes(key));

  if (allActive) {
    return [op];
  }

  if (prev.includes(op)) {
    const next = prev.filter((item) => item !== op);
    return next.length === 0 ? [...OPERATOR_ORDER] : next;
  }

  const nextSet = new Set<OperatorKey>([...prev, op]);
  return OPERATOR_ORDER.filter((key) => nextSet.has(key));
}
