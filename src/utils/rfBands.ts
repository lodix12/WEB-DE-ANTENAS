import {
  OPERATOR_ORDER,
  type AntennaRecord,
  type OperatorKey,
} from '../types/antena';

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

export const BIT_N28 = 1 << 0;
export const BIT_N28_PLUS = 1 << 1;
const BIT_B20 = 1 << 2;
const BIT_G9 = 1 << 3;
const BIT_B3 = 1 << 4;
const BIT_B1 = 1 << 5;
const BIT_B38 = 1 << 6;
const BIT_B7 = 1 << 7;
const BIT_B7_PLUS = 1 << 8;
const BIT_N78 = 1 << 9;
export const BIT_N258 = 1 << 10;
const BIT_SAW_2600_RANGE = 1 << 11;
const BIT_SAW_700_RANGE = 1 << 12;
const BIT_EXPLICIT_N28_CODE = 1 << 13;
export const BIT_HAS_UNKNOWN_BAND = 1 << 14;
export const RF_BAND_BITS_MASK = 0x7ff;
const RF_BAND_RAW_BITS_MASK = RF_BAND_BITS_MASK | BIT_HAS_UNKNOWN_BAND;
const RF_BAND_CACHE_SIZE = 1 << ALL_RF_BAND_CODES.length;
const BIT_UNMATCHABLE_BAND = 1 << 14;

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
  if (!m1) return 0;
  const m2 = FREQ_NUM_TOKEN_RE.exec(trimmed);
  const a = parseDecimalToken(m1[0]);
  const b = m2 ? parseDecimalToken(m2[0]) : a;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;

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
  if (lo >= 1900 && hi <= 2170) {
    return BIT_B1;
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
  return 0;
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
  if (val >= 1900 && val <= 2170) {
    return BIT_B1;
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
): boolean {
  if (selectedMask === 0) {
    return true;
  }
  if (antMask === 0) {
    return false;
  }
  const hasN28Filter = (selectedMask & BIT_N28) !== 0;
  let positiveMatch: boolean;
  if (!exclusiveBands) {
    const effectiveSelectedMask = hasN28Filter
      ? selectedMask | BIT_N28_PLUS
      : selectedMask;
    positiveMatch = (antMask & effectiveSelectedMask) !== 0;
  } else if (!hasN28Filter) {
    positiveMatch = antMask === selectedMask;
  } else {
    const hasN28PlusFilter = (selectedMask & BIT_N28_PLUS) !== 0;
    if (!hasN28PlusFilter) {
      // En modo "Exclusivamente" con N28 marcado (sin N28+ aparte), N28+ satisface N28
      const normalizedAntMask =
        (antMask & BIT_N28_PLUS) !== 0
          ? (antMask & ~BIT_N28_PLUS) | BIT_N28
          : antMask;
      positiveMatch = normalizedAntMask === selectedMask;
    } else {
      // Con N28 y N28+ marcados juntos en "Exclusivamente", N28+ satisface ambos
      positiveMatch =
        (antMask & BIT_N28_PLUS) !== 0 &&
        (antMask | BIT_N28) === selectedMask;
    }
  }
  return excludeBands ? !positiveMatch : positiveMatch;
}

export type AntennaBandsFilterTarget =
  | readonly string[]
  | Pick<AntennaRecord, 'bandas' | 'frecuencias' | 'concesiones'>
  | undefined;

/**
 * Evalúa si las bandas RF de una antena cumplen el filtro multibanda:
 * - Modo por defecto (`exclusiveBands = false`): unión (OR), basta con tener al menos 1 de las bandas seleccionadas.
 * - Modo `"Exclusivamente"` (`exclusiveBands = true`): coincidencia exacta de conjunto ("ni más ni menos").
 * - Modo exclusión (`excludeBands = true`): niega la coincidencia anterior (oculta antenas con alguna de las bandas
 *   seleccionadas si `exclusiveBands = false`, o únicamente las de ese conjunto exacto si `exclusiveBands = true`);
 *   las antenas sin bandas RF registradas permanecen ocultas siempre que haya alguna banda seleccionada.
 */
export function matchesAntennaBandsFilter(
  antOrBands: AntennaBandsFilterTarget,
  selectedBands: readonly string[],
  exclusiveBands: boolean,
  excludeBands = false,
): boolean {
  const selectedMask = buildSelectedRfBandsMask(selectedBands);
  if (selectedMask === 0) {
    return true;
  }
  if (antOrBands === undefined) {
    return false;
  }
  if (Array.isArray(antOrBands)) {
    if (antOrBands.length === 0) {
      return false;
    }
    const antMask = computeAntennaRfBandMask({ bandas: antOrBands });
    return matchesRfBandMask(
      antMask,
      selectedMask,
      exclusiveBands,
      excludeBands,
    );
  }
  const target = antOrBands as Pick<
    AntennaRecord,
    'bandas' | 'frecuencias' | 'concesiones'
  >;
  const antMask = computeAntennaRfBandMask(target);
  return matchesRfBandMask(antMask, selectedMask, exclusiveBands, excludeBands);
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
