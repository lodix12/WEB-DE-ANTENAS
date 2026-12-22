import {
  OPERATOR_META,
  antennaHasN78Band,
  type AntennaRecord,
  type ConcesionBanda,
  type OperatorKey,
} from '../types/antena';
import type { MapSiteEntry } from './geo';

export const ALL_BAND_CODES_ASC = [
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

export type BandCode =
  | 'N258'
  | 'N78'
  | 'B7+'
  | 'B7'
  | 'B38'
  | 'B1'
  | 'B3'
  | 'G9'
  | 'B20'
  | 'N28+'
  | 'N28';

export type AntennaBandSource = Partial<
  Pick<AntennaRecord, 'bandas' | 'frecuencias' | 'concesiones'>
>;

export interface BandCardRow {
  op: OperatorKey;
  color: string;
  text: string;
  /**
   * Máscara opcional de 11 bits (`ALL_BAND_CODES_ASC`) correspondiente a las bandas
   * registradas como novedad en el rango activo del filtro NOVEDADES para resaltarlas
   * con pastilla verde menta (`BAND_NOVEDAD_BG_COLOR`). Se omite cuando vale `0`.
   */
  novedadMask?: number;
  /**
   * Máscara opcional de 11 bits (`ALL_BAND_CODES_ASC`) correspondiente a las bandas
   * cuyas concesiones son todas estrictamente posteriores al año final del filtro AÑO
   * (`year > end`) para resaltarlas con pastilla gris (`BAND_FUTURE_YEAR_BG_COLOR`).
   * Se omite cuando vale `0`.
   */
  futureMask?: number;
}

export const BAND_CARD_OPERATOR_ORDER: readonly OperatorKey[] = [
  'movistar',
  'digi',
  'orange',
  'vodafone',
  'otros',
];
export type BandCardBorderVariant = 'default' | 'new-light' | 'new-dark';

export const BAND_CARD_KEY_PREFIX = 'bandcard:';
export const BAND_CARD_NEW_LIGHT_KEY_PREFIX = 'bandcard-new-light:';
export const BAND_CARD_NEW_DARK_KEY_PREFIX = 'bandcard-new-dark:';
export const BAND_CARD_MICRO_KEY_PREFIX = 'bandcard-micro:';
export const BAND_CARD_MICRO_NEW_LIGHT_KEY_PREFIX = 'bandcard-micro-new-light:';
export const BAND_CARD_MICRO_NEW_DARK_KEY_PREFIX = 'bandcard-micro-new-dark:';
export const BAND_CARD_PIXEL_RATIO = 2;
export const BAND_SEPARATOR_DOT_COLOR = '#1E293B';
export const BAND_SEPARATOR_DOT_RADIUS = 2.2;
export const BAND_SEPARATOR_GAP_PX = 14;
export const BAND_N78_PLUS_BG_COLOR = '#FFFF00';
export const BAND_NOVEDAD_BG_COLOR = '#BBF7D0';
export const BAND_FUTURE_YEAR_BG_COLOR = '#D1D5DB';
export const BAND_CARD_BORDER_COLOR = '#0F172A';
export const MICRO_BAND_CARD_BORDER_COLOR = '#0F172A';
export const MICRO_BAND_CARD_BORDER_WIDTH_PX = 6.0;
export const NEW_ANTENNA_BORDER_COLOR_LIGHT = '#16C60C';
export const NEW_ANTENNA_BORDER_COLOR_DARK = '#39FF14';
export const NEW_BAND_CARD_BORDER_WIDTH_PX = 3.0;

const BAND_CARD_PREFIX_SPECS: ReadonlyArray<{
  prefix: string;
  isMicro: boolean;
  borderVariant: BandCardBorderVariant;
}> = [
  {
    prefix: BAND_CARD_MICRO_NEW_LIGHT_KEY_PREFIX,
    isMicro: true,
    borderVariant: 'new-light',
  },
  {
    prefix: BAND_CARD_MICRO_NEW_DARK_KEY_PREFIX,
    isMicro: true,
    borderVariant: 'new-dark',
  },
  {
    prefix: BAND_CARD_MICRO_KEY_PREFIX,
    isMicro: true,
    borderVariant: 'default',
  },
  {
    prefix: BAND_CARD_NEW_LIGHT_KEY_PREFIX,
    isMicro: false,
    borderVariant: 'new-light',
  },
  {
    prefix: BAND_CARD_NEW_DARK_KEY_PREFIX,
    isMicro: false,
    borderVariant: 'new-dark',
  },
  {
    prefix: BAND_CARD_KEY_PREFIX,
    isMicro: false,
    borderVariant: 'default',
  },
];

function getBandCardKeyPrefix(
  isMicro: boolean,
  borderVariant: BandCardBorderVariant,
): string {
  if (isMicro) {
    if (borderVariant === 'new-light') {
      return BAND_CARD_MICRO_NEW_LIGHT_KEY_PREFIX;
    }
    if (borderVariant === 'new-dark') {
      return BAND_CARD_MICRO_NEW_DARK_KEY_PREFIX;
    }
    return BAND_CARD_MICRO_KEY_PREFIX;
  }
  if (borderVariant === 'new-light') {
    return BAND_CARD_NEW_LIGHT_KEY_PREFIX;
  }
  if (borderVariant === 'new-dark') {
    return BAND_CARD_NEW_DARK_KEY_PREFIX;
  }
  return BAND_CARD_KEY_PREFIX;
}

function parseBandCardKeyMeta(key: string): {
  prefixLength: number;
  isMicro: boolean;
  borderVariant: BandCardBorderVariant;
} | null {
  for (let i = 0; i < BAND_CARD_PREFIX_SPECS.length; i++) {
    const spec = BAND_CARD_PREFIX_SPECS[i];
    if (key.startsWith(spec.prefix)) {
      return {
        prefixLength: spec.prefix.length,
        isMicro: spec.isMicro,
        borderVariant: spec.borderVariant,
      };
    }
  }
  return null;
}

export function isBandCardKey(key: string): boolean {
  return parseBandCardKeyMeta(key) !== null;
}

const BAND_CARD_OPERATOR_RANK: Record<OperatorKey, number> = {
  movistar: 0,
  digi: 1,
  orange: 2,
  vodafone: 3,
  otros: 4,
};

const BAND_CARD_FONT =
  '700 21px "Plus Jakarta Sans", Inter, system-ui, -apple-system, sans-serif';
const PAD_X = 14;
const PAD_Y = 8;
const LINE_HEIGHT = 26;
const CORNER_RADIUS = 10;
const CARD_MARGIN_X = 8;
const CARD_MARGIN_TOP = 4;
const CARD_MARGIN_BOTTOM = 10;
const MICRO_CARD_MARGIN_X = 10;
const MICRO_CARD_MARGIN_TOP = 8;
const MICRO_CARD_MARGIN_BOTTOM = 10;
const FALLBACK_CHAR_WIDTH = 12.2;
const HIGHLIGHT_PILL_PAD_X = 5;
const HIGHLIGHT_PILL_HEIGHT = 22;
const HIGHLIGHT_PILL_RADIUS = 5;
const NOVEDAD_PILL_PAD_Y = 4.5;
const NOVEDAD_PILL_MAX_HEIGHT = LINE_HEIGHT - 2;
const NOVEDAD_FALLBACK_ASCENT = 9.5;
const NOVEDAD_FALLBACK_DESCENT = 5.5;

const DIRECT_BAND_CODE_RE =
  /^(N258|N78|B7\+|B7|B38|B1|B3|G9|B20|N28\+|N28)$/i;
const FREQ_RANGE_RE =
  /^\s*(\d+(?:[.,]\d+)?)\s*(mhz|ghz)?\s*[-–—]\s*(\d+(?:[.,]\d+)?)\s*(mhz|ghz)?\s*$/i;
const SINGLE_FREQ_RE = /^\s*(\d+(?:[.,]\d+)?)\s*(mhz|ghz)?\s*$/i;
const GENERIC_2600_BUCKET_RE =
  /^\s*(?:2600(?:\.0+)?(?:\s*mhz)?|2[.,]6(?:\d*)?\s*ghz)\s*$/i;
const GENERIC_700_BUCKET_RE = /^\s*700(?:\.0+)?(?:\s*mhz)?\s*$/i;
const LITERAL_N28_RE = /^n28$/i;
const LITERAL_N28_PLUS_RE = /^n28\+$/i;
const TRAILING_MHZ_RE = /\s*mhz$/i;

const BAND_CODE_SORT_MHZ: Record<BandCode, number> = {
  N258: 26000,
  N78: 3500,
  'B7+': 2685,
  B7: 2650,
  B38: 2595,
  B1: 2100,
  B3: 1800,
  G9: 900,
  B20: 800,
  'N28+': 773,
  N28: 700,
};

const RF_BAND_MASK_TABLE_SIZE = 1 << ALL_BAND_CODES_ASC.length;
const RF_BAND_BITS_MASK = RF_BAND_MASK_TABLE_SIZE - 1;
const BIT_N78_MASK = 1 << 9;

const BAND_TOKEN_BIT_MAP: ReadonlyMap<string, number> = (() => {
  const map = new Map<string, number>();
  for (let i = 0; i < ALL_BAND_CODES_ASC.length; i++) {
    map.set(ALL_BAND_CODES_ASC[i], 1 << i);
  }
  map.set('N78+', BIT_N78_MASK);
  return map;
})();

const BAND_MASK_TEXT_TABLE: readonly string[] = (() => {
  const table = new Array<string>(RF_BAND_MASK_TABLE_SIZE);
  table[0] = '';
  for (let mask = 1; mask < RF_BAND_MASK_TABLE_SIZE; mask++) {
    const parts: string[] = [];
    for (let bit = ALL_BAND_CODES_ASC.length - 1; bit >= 0; bit--) {
      if ((mask & (1 << bit)) !== 0) {
        parts.push(ALL_BAND_CODES_ASC[bit]);
      }
    }
    table[mask] = parts.join(' ');
  }
  return table;
})();

const BAND_MASK_N78_PLUS_TEXT_TABLE: readonly string[] = (() => {
  const table = new Array<string>(RF_BAND_MASK_TABLE_SIZE);
  table[0] = '';
  for (let mask = 1; mask < RF_BAND_MASK_TABLE_SIZE; mask++) {
    if ((mask & BIT_N78_MASK) === 0) {
      table[mask] = BAND_MASK_TEXT_TABLE[mask];
      continue;
    }
    const parts: string[] = [];
    for (let bit = ALL_BAND_CODES_ASC.length - 1; bit >= 0; bit--) {
      if ((mask & (1 << bit)) !== 0) {
        parts.push(bit === 9 ? 'N78+' : ALL_BAND_CODES_ASC[bit]);
      }
    }
    table[mask] = parts.join(' ');
  }
  return table;
})();

export const BAND_CARD_SPRITE_CACHE_MAX_ENTRIES = 512;

const BAND_CARD_SPRITE_CACHE = new Map<string, ImageData>();

let reusableBandCardCanvas: HTMLCanvasElement | null = null;
let reusableBandCardCtx: CanvasRenderingContext2D | null = null;
let reusableBandCardDoc: Document | null = null;
let reusableBandCardCreateElement: Document['createElement'] | null = null;

function resetReusableBandCardCanvas(): void {
  reusableBandCardCanvas = null;
  reusableBandCardCtx = null;
  reusableBandCardDoc = null;
  reusableBandCardCreateElement = null;
}

function getReusableBandCardCanvas(): {
  canvas: HTMLCanvasElement | null;
  ctx: CanvasRenderingContext2D | null;
} {
  if (
    typeof document === 'undefined' ||
    typeof document.createElement !== 'function'
  ) {
    resetReusableBandCardCanvas();
    return { canvas: null, ctx: null };
  }

  if (
    reusableBandCardCanvas !== null &&
    reusableBandCardDoc === document &&
    reusableBandCardCreateElement === document.createElement
  ) {
    return { canvas: reusableBandCardCanvas, ctx: reusableBandCardCtx };
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  reusableBandCardCanvas = canvas;
  reusableBandCardCtx = ctx;
  reusableBandCardDoc = document;
  reusableBandCardCreateElement = document.createElement;
  return { canvas, ctx };
}

interface ParsedFrequencySpan {
  loMhz: number;
  hiMhz: number;
  isRange: boolean;
}

function parseNumericValue(raw: string): number {
  return Number.parseFloat(raw.replace(',', '.'));
}

function parseFrequencySpanMhz(trimmed: string): ParsedFrequencySpan | null {
  const rangeMatch = FREQ_RANGE_RE.exec(trimmed);
  if (rangeMatch) {
    const rawLo = parseNumericValue(rangeMatch[1]);
    const unitLo = rangeMatch[2]?.toLowerCase();
    const rawHi = parseNumericValue(rangeMatch[3]);
    const unitHi = rangeMatch[4]?.toLowerCase();
    if (!Number.isFinite(rawLo) || !Number.isFinite(rawHi)) {
      return null;
    }
    const loIsGhz = unitLo === 'ghz' || (!unitLo && unitHi === 'ghz');
    const hiIsGhz = unitHi === 'ghz' || (!unitHi && unitLo === 'ghz');
    const loMhz = loIsGhz ? rawLo * 1000 : rawLo;
    const hiMhz = hiIsGhz ? rawHi * 1000 : rawHi;
    if (loMhz > hiMhz) {
      return null;
    }
    return { loMhz, hiMhz, isRange: true };
  }

  const singleMatch = SINGLE_FREQ_RE.exec(trimmed);
  if (singleMatch) {
    const rawVal = parseNumericValue(singleMatch[1]);
    const unit = singleMatch[2]?.toLowerCase();
    if (!Number.isFinite(rawVal)) {
      return null;
    }
    const mhz = unit === 'ghz' ? rawVal * 1000 : rawVal;
    return { loMhz: mhz, hiMhz: mhz, isRange: false };
  }

  return null;
}

export function classifyFrequencyRangeToBandCode(raw: string): BandCode | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  const directMatch = DIRECT_BAND_CODE_RE.exec(trimmed);
  if (directMatch) {
    return directMatch[1].toUpperCase() as BandCode;
  }

  const span = parseFrequencySpanMhz(trimmed);
  if (!span) {
    return null;
  }

  const { loMhz, hiMhz, isRange } = span;

  // 26 GHz mmWave: MINETUR GHz-as-MHz bug (24..29.5) or true MHz (24000..29500)
  if ((loMhz >= 24 && hiMhz <= 29.5) || (loMhz >= 24000 && hiMhz <= 29500)) {
    return 'N258';
  }

  // 3500 MHz C-band (3300..3900 MHz)
  if (loMhz >= 3300 && hiMhz <= 3900) {
    return 'N78';
  }

  // 2600 MHz family (2490..2700 MHz): upper 2680..2690 block B7+, TDD B38 within [2570, 2620], else FDD B7
  if (loMhz >= 2490 && hiMhz <= 2700) {
    if (
      isRange &&
      loMhz >= 2679.5 &&
      loMhz <= 2680.5 &&
      hiMhz >= 2689.5 &&
      hiMhz <= 2690.5
    ) {
      return 'B7+';
    }
    if (
      (isRange && loMhz >= 2570 && hiMhz <= 2620) ||
      (!isRange && loMhz > 2570 && hiMhz < 2620 && loMhz !== 2600)
    ) {
      return 'B38';
    }
    return 'B7';
  }

  // 2100 MHz (1920..2170 MHz + nominal 2100 MHz)
  if (loMhz >= 1920 && hiMhz <= 2170) {
    return 'B1';
  }

  // 1800 MHz (1710..1880 MHz)
  if (loMhz >= 1710 && hiMhz <= 1880) {
    return 'B3';
  }

  // 900 MHz (880..960 MHz)
  if (loMhz >= 880 && hiMhz <= 960) {
    return 'G9';
  }

  // 800 MHz (791..862 MHz)
  if (loMhz >= 791 && hiMhz <= 862) {
    return 'B20';
  }

  // 700 MHz (703..788 MHz + nominal 700 MHz; 30 MHz 758..788 MHz block -> N28+)
  if (loMhz >= 698 && hiMhz <= 788.5) {
    if (
      isRange &&
      loMhz >= 757.5 &&
      loMhz <= 758.5 &&
      hiMhz >= 787.5 &&
      hiMhz <= 788.5
    ) {
      return 'N28+';
    }
    return 'N28';
  }

  return null;
}

function getBandTokenSortWeightMhz(
  token: string,
  unknownFallback: number,
): number {
  if (Object.hasOwn(BAND_CODE_SORT_MHZ, token)) {
    return BAND_CODE_SORT_MHZ[token as BandCode];
  }
  const classified = classifyFrequencyRangeToBandCode(token);
  if (classified) {
    return BAND_CODE_SORT_MHZ[classified];
  }
  const span = parseFrequencySpanMhz(token.trim());
  if (span) {
    return (span.loMhz + span.hiMhz) / 2;
  }
  return unknownFallback;
}

function compareBandTokensDescending(a: string, b: string): number {
  const weightA = getBandTokenSortWeightMhz(a, Number.NEGATIVE_INFINITY);
  const weightB = getBandTokenSortWeightMhz(b, Number.NEGATIVE_INFINITY);
  if (weightA !== weightB) {
    return weightB - weightA;
  }
  return a.localeCompare(b);
}

export function compareBandCodesAscending(a: string, b: string): number {
  const weightA = getBandTokenSortWeightMhz(a, Number.POSITIVE_INFINITY);
  const weightB = getBandTokenSortWeightMhz(b, Number.POSITIVE_INFINITY);
  if (weightA !== weightB) {
    return weightA - weightB;
  }
  return a.localeCompare(b);
}

function isAntennaBandSourceObject(
  value: AntennaBandSource | readonly string[] | undefined | null,
): value is AntennaBandSource {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidOperatorKey(value: string): value is OperatorKey {
  return (
    value === 'movistar' ||
    value === 'vodafone' ||
    value === 'orange' ||
    value === 'digi' ||
    value === 'otros'
  );
}

function createEmptyImageData(width: number, height: number): ImageData {
  const safeWidth = Math.max(1, Math.ceil(width));
  const safeHeight = Math.max(1, Math.ceil(height));
  if (typeof ImageData !== 'undefined') {
    return new ImageData(safeWidth, safeHeight);
  }
  return {
    width: safeWidth,
    height: safeHeight,
    data: new Uint8ClampedArray(safeWidth * safeHeight * 4),
  } as ImageData;
}

function traceRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function formatCompactBandToken(band: string): string {
  if (typeof band !== 'string') {
    return '';
  }
  const trimmed = band.trim();
  if (!trimmed) {
    return '';
  }
  const code = classifyFrequencyRangeToBandCode(trimmed);
  if (code) {
    return code;
  }
  if (TRAILING_MHZ_RE.test(trimmed)) {
    return trimmed.replace(TRAILING_MHZ_RE, '').trim();
  }
  return trimmed;
}

export function extractAntennaBandCodes(
  antenna: AntennaBandSource | undefined | null,
): string[];
export function extractAntennaBandCodes(
  bandas: readonly string[] | undefined | null,
  frecuencias?: readonly string[] | undefined | null,
  concesiones?: readonly Partial<ConcesionBanda>[] | undefined | null,
): string[];
export function extractAntennaBandCodes(
  bandasOrAntenna: AntennaBandSource | readonly string[] | undefined | null,
  frecuenciasArg?: readonly string[] | undefined | null,
  concesionesArg?: readonly Partial<ConcesionBanda>[] | undefined | null,
): string[] {
  let bandas: readonly string[] | undefined | null;
  let frecuencias: readonly string[] | undefined | null;
  let concesiones: readonly Partial<ConcesionBanda>[] | undefined | null;

  if (isAntennaBandSourceObject(bandasOrAntenna)) {
    bandas = bandasOrAntenna.bandas;
    frecuencias = bandasOrAntenna.frecuencias;
    concesiones = bandasOrAntenna.concesiones;
  } else {
    bandas = bandasOrAntenna;
    frecuencias = frecuenciasArg;
    concesiones = concesionesArg;
  }

  const isUnrecognized1900Frequency = (raw: string): boolean => {
    const trimmed = raw.trim();
    if (!trimmed) return false;
    const span = parseFrequencySpanMhz(trimmed);
    if (!span) return false;
    return span.loMhz >= 1900 && span.loMhz < 1920 && span.hiMhz <= 1920;
  };

  const tokens = new Set<string>();
  let resolved2600FromFreqs = false;
  let resolved700FromFreqs = false;
  let resolved1900FromFreqs = false;
  let hasN28PlusFromFreqs = false;
  let hasExplicitLiteralN28InBandas = false;

  if (frecuencias) {
    for (let i = 0; i < frecuencias.length; i++) {
      const rawFreq = frecuencias[i];
      if (typeof rawFreq !== 'string') continue;
      const code = classifyFrequencyRangeToBandCode(rawFreq);
      if (code) {
        tokens.add(code);
        if (code === 'B7' || code === 'B7+' || code === 'B38') {
          resolved2600FromFreqs = true;
        } else if (code === 'N28' || code === 'N28+') {
          resolved700FromFreqs = true;
          if (code === 'N28+') {
            hasN28PlusFromFreqs = true;
          }
        }
      } else if (isUnrecognized1900Frequency(rawFreq)) {
        tokens.add('1900');
        resolved1900FromFreqs = true;
      }
    }
  }

  if (concesiones) {
    for (let i = 0; i < concesiones.length; i++) {
      const rawFreq = concesiones[i]?.freq;
      if (typeof rawFreq !== 'string') continue;
      const code = classifyFrequencyRangeToBandCode(rawFreq);
      if (code) {
        tokens.add(code);
        if (code === 'B7' || code === 'B7+' || code === 'B38') {
          resolved2600FromFreqs = true;
        } else if (code === 'N28' || code === 'N28+') {
          resolved700FromFreqs = true;
          if (code === 'N28+') {
            hasN28PlusFromFreqs = true;
          }
        }
      } else if (isUnrecognized1900Frequency(rawFreq)) {
        tokens.add('1900');
        resolved1900FromFreqs = true;
      }
    }
  }

  if (bandas) {
    for (let i = 0; i < bandas.length; i++) {
      const rawBand = bandas[i];
      if (typeof rawBand !== 'string') continue;
      const trimmed = rawBand.trim();
      if (!trimmed) continue;

      if (resolved2600FromFreqs && GENERIC_2600_BUCKET_RE.test(trimmed)) {
        continue;
      }
      if (resolved700FromFreqs && GENERIC_700_BUCKET_RE.test(trimmed)) {
        continue;
      }
      if (resolved1900FromFreqs && isUnrecognized1900Frequency(trimmed)) {
        continue;
      }

      if (LITERAL_N28_RE.test(trimmed)) {
        hasExplicitLiteralN28InBandas = true;
      }

      const token = formatCompactBandToken(trimmed);
      if (token) {
        tokens.add(token);
        if (token === 'N28+' && !LITERAL_N28_PLUS_RE.test(trimmed)) {
          hasN28PlusFromFreqs = true;
        }
      }
    }
  }

  if (hasN28PlusFromFreqs && !hasExplicitLiteralN28InBandas) {
    tokens.delete('N28');
  }

  if (tokens.size === 0) {
    return [];
  }

  return Array.from(tokens).sort(compareBandTokensDescending);
}

export function formatAntennaBandsCompact(
  bandas: readonly string[] | undefined | null,
  frecuencias?: readonly string[] | undefined | null,
  concesiones?: readonly Partial<ConcesionBanda>[] | undefined | null,
): string {
  const codes = extractAntennaBandCodes(bandas, frecuencias, concesiones);
  return codes.join(' ');
}

function computeDisplayedTokensMask(tokens: readonly string[]): number {
  let mask = 0;
  for (let i = 0; i < tokens.length; i++) {
    const bit = BAND_TOKEN_BIT_MAP.get(tokens[i]);
    if (bit !== undefined) {
      mask |= bit;
    }
  }
  return mask;
}

function withInjectedN78PlusCode(codes: readonly string[]): string[] {
  if (codes.length === 0) {
    return ['N78+'];
  }
  if (codes.includes('N78')) {
    return codes.map((code) => (code === 'N78' ? 'N78+' : code));
  }
  const result: string[] = [];
  let inserted = false;
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i];
    if (
      !inserted &&
      getBandTokenSortWeightMhz(code, Number.NEGATIVE_INFINITY) <
        BAND_CODE_SORT_MHZ.N78
    ) {
      result.push('N78+');
      inserted = true;
    }
    result.push(code);
  }
  if (!inserted) {
    result.push('N78+');
  }
  return result;
}

export function buildSiteBandCardRows(
  site: Pick<MapSiteEntry, 'members'> & Partial<Pick<MapSiteEntry, 'memberIds'>>,
  bandCodeMasksById?: ReadonlyMap<string, number>,
  novedadBandMasksById?: ReadonlyMap<string, number>,
  n78PlusAntennaIds?: ReadonlySet<string>,
  futureBandMasksById?: ReadonlyMap<string, number>,
): BandCardRow[] {
  const members = site.members;
  const canUseMaskLookup =
    bandCodeMasksById !== undefined &&
    (site.memberIds === undefined || site.memberIds.length === members.length);

  let hasMovistar = false;
  let hasMovistarWithN78 = false;
  let hasDigi = false;
  let hasDuplicateOp = false;
  let seenOpsMask = 0;

  for (let i = 0; i < members.length; i++) {
    const member = members[i];
    const op = member.op;
    if (op === 'movistar') {
      hasMovistar = true;
      if (!hasMovistarWithN78) {
        const cachedMovMask = canUseMaskLookup
          ? bandCodeMasksById.get(member.id)
          : undefined;
        if (
          cachedMovMask !== undefined
            ? (cachedMovMask & BIT_N78_MASK) !== 0
            : antennaHasN78Band(member)
        ) {
          hasMovistarWithN78 = true;
        }
      }
    } else if (op === 'digi') {
      hasDigi = true;
    }
    const opBit = 1 << (BAND_CARD_OPERATOR_RANK[op] ?? 4);
    if ((seenOpsMask & opBit) !== 0) {
      hasDuplicateOp = true;
    } else {
      seenOpsMask |= opBit;
    }
  }
  const hasMovistarAndDigi = hasMovistar && hasDigi;
  // "N78+" también se mantiene cuando la otra operadora del emplazamiento queda oculta por filtros
  // (p. ej. filtrando solo Movistar, solo DIGI o solo "N78+"): se resuelve sobre el dataset completo.
  const hasN78PlusLookup =
    n78PlusAntennaIds !== undefined && n78PlusAntennaIds.size > 0;
  const isN78PlusMovistarMember = (member: AntennaRecord): boolean =>
    member.op === 'movistar' &&
    (hasMovistarAndDigi ||
      (hasN78PlusLookup && n78PlusAntennaIds!.has(member.id)));
  const isN78PlusDigiMember = (member: AntennaRecord): boolean =>
    member.op === 'digi' &&
    (hasMovistarWithN78 ||
      (hasN78PlusLookup && n78PlusAntennaIds!.has(member.id)));
  const hasNovedadLookup =
    novedadBandMasksById !== undefined && novedadBandMasksById.size > 0;
  const hasFutureLookup =
    futureBandMasksById !== undefined && futureBandMasksById.size > 0;

  const rows: BandCardRow[] = [];
  if (!hasDuplicateOp) {
    for (let i = 0; i < members.length; i++) {
      const member = members[i];
      let text = '';
      let highlightAllowedMask = 0;
      const isMovistarN78Plus = isN78PlusMovistarMember(member);
      const isDigiN78Plus = isN78PlusDigiMember(member);
      const cachedMask = canUseMaskLookup
        ? bandCodeMasksById.get(member.id)
        : undefined;

      if (cachedMask !== undefined) {
        const baseMasked = cachedMask & RF_BAND_BITS_MASK;
        const masked = isDigiN78Plus ? baseMasked | BIT_N78_MASK : baseMasked;
        if (masked === 0) {
          continue;
        }
        highlightAllowedMask = baseMasked;
        text =
          isMovistarN78Plus || isDigiN78Plus
            ? BAND_MASK_N78_PLUS_TEXT_TABLE[masked]
            : BAND_MASK_TEXT_TABLE[masked];
      } else {
        const codes = extractAntennaBandCodes(
          member.bandas,
          member.frecuencias,
          member.concesiones,
        );
        if (codes.length === 0 && !isDigiN78Plus) {
          continue;
        }
        const displayCodes = isDigiN78Plus
          ? withInjectedN78PlusCode(codes)
          : isMovistarN78Plus
            ? codes.map((code) => (code === 'N78' ? 'N78+' : code))
            : codes;
        if (hasNovedadLookup || hasFutureLookup) {
          highlightAllowedMask = computeDisplayedTokensMask(codes);
        }
        text = displayCodes.join(' ');
      }

      let rawNovedadMask = 0;
      if (hasNovedadLookup && novedadBandMasksById) {
        rawNovedadMask =
          (novedadBandMasksById.get(member.id) ?? 0) & RF_BAND_BITS_MASK;
        if (
          members.length === 1 &&
          site.memberIds &&
          site.memberIds.length > 1
        ) {
          for (let m = 0; m < site.memberIds.length; m++) {
            rawNovedadMask |=
              (novedadBandMasksById.get(site.memberIds[m]) ?? 0) &
              RF_BAND_BITS_MASK;
          }
        }
      }
      const effectiveNovedadMask = rawNovedadMask & highlightAllowedMask;

      let rawFutureMask = 0;
      if (hasFutureLookup && futureBandMasksById) {
        rawFutureMask =
          (futureBandMasksById.get(member.id) ?? 0) & RF_BAND_BITS_MASK;
        if (
          members.length === 1 &&
          site.memberIds &&
          site.memberIds.length > 1
        ) {
          for (let m = 0; m < site.memberIds.length; m++) {
            rawFutureMask |=
              (futureBandMasksById.get(site.memberIds[m]) ?? 0) &
              RF_BAND_BITS_MASK;
          }
        }
      }
      const effectiveFutureMask = rawFutureMask & highlightAllowedMask;

      rows.push({
        op: member.op,
        color: OPERATOR_META[member.op]?.color ?? OPERATOR_META.otros.color,
        text,
        ...(effectiveNovedadMask !== 0
          ? { novedadMask: effectiveNovedadMask }
          : {}),
        ...(effectiveFutureMask !== 0
          ? { futureMask: effectiveFutureMask }
          : {}),
      });
    }
  } else {
    const groupedByOp = new Map<
      OperatorKey,
      {
        bandas: string[];
        frecuencias: string[];
        concesiones: Partial<ConcesionBanda>[];
        novedadMask: number;
        futureMask: number;
        nonFutureMask: number;
        isN78Plus: boolean;
        injectSharedN78Plus: boolean;
      }
    >();
    for (let i = 0; i < members.length; i++) {
      const member = members[i];
      let acc = groupedByOp.get(member.op);
      if (!acc) {
        acc = {
          bandas: [],
          frecuencias: [],
          concesiones: [],
          novedadMask: 0,
          futureMask: 0,
          nonFutureMask: 0,
          isN78Plus: false,
          injectSharedN78Plus: false,
        };
        groupedByOp.set(member.op, acc);
      }
      if (isN78PlusMovistarMember(member)) {
        acc.isN78Plus = true;
      }
      if (isN78PlusDigiMember(member)) {
        acc.injectSharedN78Plus = true;
      }
      if (hasNovedadLookup && novedadBandMasksById) {
        acc.novedadMask |=
          (novedadBandMasksById.get(member.id) ?? 0) & RF_BAND_BITS_MASK;
      }
      if (hasFutureLookup && futureBandMasksById) {
        const memberFuture =
          (futureBandMasksById.get(member.id) ?? 0) & RF_BAND_BITS_MASK;
        const cachedMemberMask = canUseMaskLookup
          ? bandCodeMasksById.get(member.id)
          : undefined;
        const memberFull =
          (cachedMemberMask !== undefined
            ? cachedMemberMask
            : computeDisplayedTokensMask(
                extractAntennaBandCodes(
                  member.bandas,
                  member.frecuencias,
                  member.concesiones,
                ),
              )) & RF_BAND_BITS_MASK;
        acc.futureMask |= memberFuture;
        acc.nonFutureMask |= memberFull & ~memberFuture;
      }
      if (member.bandas) {
        for (let b = 0; b < member.bandas.length; b++) {
          acc.bandas.push(member.bandas[b]);
        }
      }
      if (member.frecuencias) {
        for (let f = 0; f < member.frecuencias.length; f++) {
          acc.frecuencias.push(member.frecuencias[f]);
        }
      }
      if (member.concesiones) {
        for (let c = 0; c < member.concesiones.length; c++) {
          acc.concesiones.push(member.concesiones[c]);
        }
      }
    }

    for (const [op, combined] of groupedByOp.entries()) {
      const codes = extractAntennaBandCodes(
        combined.bandas.length > 0 ? combined.bandas : undefined,
        combined.frecuencias.length > 0 ? combined.frecuencias : undefined,
        combined.concesiones.length > 0 ? combined.concesiones : undefined,
      );
      if (codes.length === 0 && !combined.injectSharedN78Plus) {
        continue;
      }
      const displayCodes = combined.injectSharedN78Plus
        ? withInjectedN78PlusCode(codes)
        : combined.isN78Plus
          ? codes.map((code) => (code === 'N78' ? 'N78+' : code))
          : codes;
      const displayedMask =
        combined.novedadMask !== 0 || combined.futureMask !== 0
          ? computeDisplayedTokensMask(codes)
          : 0;
      const effectiveNovedadMask =
        combined.novedadMask !== 0 ? combined.novedadMask & displayedMask : 0;
      // Si otra estación fusionada de la misma operadora ya tenía la banda <= end, no se pinta en gris.
      const effectiveFutureMask =
        combined.futureMask !== 0
          ? combined.futureMask & ~combined.nonFutureMask & displayedMask
          : 0;
      rows.push({
        op,
        color: OPERATOR_META[op]?.color ?? OPERATOR_META.otros.color,
        text: displayCodes.join(' '),
        ...(effectiveNovedadMask !== 0
          ? { novedadMask: effectiveNovedadMask }
          : {}),
        ...(effectiveFutureMask !== 0
          ? { futureMask: effectiveFutureMask }
          : {}),
      });
    }
  }

  if (rows.length > 1) {
    rows.sort(
      (a, b) =>
        (BAND_CARD_OPERATOR_RANK[a.op] ?? Number.MAX_SAFE_INTEGER) -
        (BAND_CARD_OPERATOR_RANK[b.op] ?? Number.MAX_SAFE_INTEGER),
    );
  }

  return rows;
}

export function buildSiteBandCardKey(
  site: Pick<MapSiteEntry, 'members'> &
    Partial<Pick<MapSiteEntry, 'memberIds' | 'isMicro'>>,
  bandCodeMasksById?: ReadonlyMap<string, number>,
  novedadBandMasksById?: ReadonlyMap<string, number>,
  n78PlusAntennaIds?: ReadonlySet<string>,
  borderVariant: BandCardBorderVariant = 'default',
  futureBandMasksById?: ReadonlyMap<string, number>,
): string {
  const rows = buildSiteBandCardRows(
    site,
    bandCodeMasksById,
    novedadBandMasksById,
    n78PlusAntennaIds,
    futureBandMasksById,
  );
  if (rows.length === 0) {
    return '';
  }
  const formatRowSegment = (row: BandCardRow): string => {
    const novPart = row.novedadMask
      ? `~${(row.novedadMask & RF_BAND_BITS_MASK).toString(16)}`
      : '';
    const futPart = row.futureMask
      ? `^${(row.futureMask & RF_BAND_BITS_MASK).toString(16)}`
      : '';
    return `${row.op}:${row.text}${novPart}${futPart}`;
  };

  const prefix = getBandCardKeyPrefix(Boolean(site.isMicro), borderVariant);
  let result = `${prefix}${formatRowSegment(rows[0])}`;
  for (let i = 1; i < rows.length; i++) {
    result += `|${formatRowSegment(rows[i])}`;
  }
  return result;
}

export function parseSiteBandCardKey(key: string): BandCardRow[] {
  const meta = parseBandCardKeyMeta(key);
  if (!meta) {
    return [];
  }
  const payload = key.slice(meta.prefixLength);
  if (!payload) {
    return [];
  }
  const segments = payload.split('|');
  const rows: BandCardRow[] = [];

  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    const colonIdx = segment.indexOf(':');
    if (colonIdx <= 0) {
      continue;
    }
    const opRaw = segment.slice(0, colonIdx);
    const rawValue = segment.slice(colonIdx + 1);
    const tildeIdx = rawValue.indexOf('~');
    const caretIdx = rawValue.indexOf('^');
    let textEnd = rawValue.length;
    if (tildeIdx >= 0 && tildeIdx < textEnd) {
      textEnd = tildeIdx;
    }
    if (caretIdx >= 0 && caretIdx < textEnd) {
      textEnd = caretIdx;
    }
    const text = rawValue.slice(0, textEnd).trim();
    if (!isValidOperatorKey(opRaw) || text.length === 0) {
      continue;
    }
    let novedadMask = 0;
    if (tildeIdx >= 0) {
      const novEnd = caretIdx > tildeIdx ? caretIdx : rawValue.length;
      const parsed = Number.parseInt(
        rawValue.slice(tildeIdx + 1, novEnd).trim(),
        16,
      );
      if (Number.isFinite(parsed) && parsed > 0) {
        novedadMask = parsed & RF_BAND_BITS_MASK;
      }
    }
    let futureMask = 0;
    if (caretIdx >= 0) {
      const futEnd = tildeIdx > caretIdx ? tildeIdx : rawValue.length;
      const parsed = Number.parseInt(
        rawValue.slice(caretIdx + 1, futEnd).trim(),
        16,
      );
      if (Number.isFinite(parsed) && parsed > 0) {
        futureMask = parsed & RF_BAND_BITS_MASK;
      }
    }
    rows.push({
      op: opRaw,
      color: OPERATOR_META[opRaw].color,
      text,
      ...(novedadMask !== 0 ? { novedadMask } : {}),
      ...(futureMask !== 0 ? { futureMask } : {}),
    });
  }

  return rows;
}

interface MeasuredBandCardRow {
  row: BandCardRow;
  tokens: string[];
  tokenWidths: number[];
  tokenPillBgColors: (string | null)[];
  rowTotalWidth: number;
}

function resolveTokenHighlightBgColor(
  row: BandCardRow,
  token: string,
): string | null {
  const novMask = row.novedadMask ?? 0;
  const futMask = row.futureMask ?? 0;
  if (novMask !== 0 || futMask !== 0) {
    const tokenBit = BAND_TOKEN_BIT_MAP.get(token);
    if (tokenBit !== undefined) {
      if ((novMask & tokenBit) !== 0) {
        return BAND_NOVEDAD_BG_COLOR;
      }
      if ((futMask & tokenBit) !== 0) {
        return BAND_FUTURE_YEAR_BG_COLOR;
      }
    }
  }
  if (
    ((row.op === 'movistar' || row.op === 'digi') && token === 'N78+') ||
    token === 'B7+' ||
    token === 'B38' ||
    token === 'N28+'
  ) {
    return BAND_N78_PLUS_BG_COLOR;
  }
  return null;
}

function computeHighlightPillVerticalBounds(
  ctx: CanvasRenderingContext2D,
  token: string,
  rowY: number,
): { y: number; height: number } {
  const metrics =
    typeof ctx.measureText === 'function' ? ctx.measureText(token) : undefined;
  const rawAscent = metrics?.actualBoundingBoxAscent;
  const rawDescent = metrics?.actualBoundingBoxDescent;
  const hasRealMetrics =
    typeof rawAscent === 'number' &&
    Number.isFinite(rawAscent) &&
    typeof rawDescent === 'number' &&
    Number.isFinite(rawDescent) &&
    rawAscent + rawDescent > 0;

  const ascent = hasRealMetrics ? rawAscent : NOVEDAD_FALLBACK_ASCENT;
  const descent = hasRealMetrics ? rawDescent : NOVEDAD_FALLBACK_DESCENT;

  const glyphHeight = ascent + descent;
  const glyphCenterY = rowY - (ascent - descent) / 2;
  const height = Math.min(
    NOVEDAD_PILL_MAX_HEIGHT,
    Math.max(
      HIGHLIGHT_PILL_HEIGHT,
      Math.ceil(glyphHeight + NOVEDAD_PILL_PAD_Y * 2),
    ),
  );
  return {
    y: glyphCenterY - height / 2,
    height,
  };
}

function measureTokenWidth(
  ctx: CanvasRenderingContext2D | null,
  token: string,
): number {
  const measured = ctx ? (ctx.measureText(token)?.width ?? 0) : 0;
  return Number.isFinite(measured) && measured > 0
    ? Math.ceil(measured)
    : Math.ceil(token.length * FALLBACK_CHAR_WIDTH);
}

function drawSeparatorDot(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
): void {
  ctx.beginPath();
  if (typeof ctx.arc === 'function') {
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  } else {
    ctx.moveTo(cx + radius, cy);
    ctx.quadraticCurveTo(cx + radius, cy + radius, cx, cy + radius);
    ctx.quadraticCurveTo(cx - radius, cy + radius, cx - radius, cy);
    ctx.quadraticCurveTo(cx - radius, cy - radius, cx, cy - radius);
    ctx.quadraticCurveTo(cx + radius, cy - radius, cx + radius, cy);
  }
  ctx.closePath();
  ctx.fillStyle = BAND_SEPARATOR_DOT_COLOR;
  ctx.fill();
}

export interface RenderBandCardSpriteOptions {
  isMicro?: boolean;
  borderVariant?: BandCardBorderVariant;
}

export function renderBandCardSprite(
  rows: readonly BandCardRow[],
  options?: RenderBandCardSpriteOptions,
): ImageData {
  const isMicro = options?.isMicro === true;
  const borderVariant: BandCardBorderVariant =
    options?.borderVariant ?? 'default';
  const { canvas, ctx } = getReusableBandCardCanvas();

  if (ctx) {
    ctx.font = BAND_CARD_FONT;
  }

  const measuredRows: MeasuredBandCardRow[] = [];
  let maxTextWidth = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const tokens = row.text.trim().split(/\s+/).filter(Boolean);
    const tokenWidths: number[] = [];
    const tokenPillBgColors: (string | null)[] = [];
    let tokensWidthSum = 0;
    for (let t = 0; t < tokens.length; t++) {
      const pillBgColor = resolveTokenHighlightBgColor(row, tokens[t]);
      const w =
        measureTokenWidth(ctx, tokens[t]) +
        (pillBgColor !== null ? HIGHLIGHT_PILL_PAD_X * 2 : 0);
      tokenWidths.push(w);
      tokenPillBgColors.push(pillBgColor);
      tokensWidthSum += w;
    }
    const rowTotalWidth =
      tokensWidthSum + Math.max(0, tokens.length - 1) * BAND_SEPARATOR_GAP_PX;
    const roundedRowWidth = Math.ceil(rowTotalWidth);
    if (roundedRowWidth > maxTextWidth) {
      maxTextWidth = roundedRowWidth;
    }
    measuredRows.push({
      row,
      tokens,
      tokenWidths,
      tokenPillBgColors,
      rowTotalWidth,
    });
  }

  const marginX = isMicro ? MICRO_CARD_MARGIN_X : CARD_MARGIN_X;
  const marginTop = isMicro ? MICRO_CARD_MARGIN_TOP : CARD_MARGIN_TOP;
  const marginBottom = isMicro ? MICRO_CARD_MARGIN_BOTTOM : CARD_MARGIN_BOTTOM;

  const boxX = marginX;
  const boxY = marginTop;
  const boxW = Math.max(1, maxTextWidth + PAD_X * 2);
  const boxH = Math.max(1, rows.length * LINE_HEIGHT + PAD_Y * 2);
  const canvasWidth = boxW + marginX * 2;
  const canvasHeight = boxH + marginTop + marginBottom;

  if (canvas) {
    if (canvas.width !== canvasWidth || canvas.height !== canvasHeight) {
      canvas.width = canvasWidth;
      canvas.height = canvasHeight;
    } else if (ctx) {
      if (typeof ctx.clearRect === 'function') {
        ctx.clearRect(0, 0, canvasWidth, canvasHeight);
      } else {
        canvas.width = canvasWidth;
      }
    }
  }

  if (!ctx) {
    return createEmptyImageData(canvasWidth, canvasHeight);
  }

  traceRoundedRectPath(ctx, boxX, boxY, boxW, boxH, CORNER_RADIUS);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  const isNewAntennaBorder =
    borderVariant === 'new-light' || borderVariant === 'new-dark';
  ctx.lineWidth = isMicro
    ? MICRO_BAND_CARD_BORDER_WIDTH_PX
    : isNewAntennaBorder
      ? NEW_BAND_CARD_BORDER_WIDTH_PX
      : 1.5;
  ctx.strokeStyle =
    borderVariant === 'new-light'
      ? NEW_ANTENNA_BORDER_COLOR_LIGHT
      : borderVariant === 'new-dark'
        ? NEW_ANTENNA_BORDER_COLOR_DARK
        : isMicro
          ? MICRO_BAND_CARD_BORDER_COLOR
          : BAND_CARD_BORDER_COLOR;
  ctx.stroke();

  ctx.font = BAND_CARD_FONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  const centerX = boxX + boxW / 2;
  for (let i = 0; i < measuredRows.length; i++) {
    const { row, tokens, tokenWidths, tokenPillBgColors, rowTotalWidth } =
      measuredRows[i];
    let cursorX = centerX - rowTotalWidth / 2;
    const rowY = boxY + PAD_Y + i * LINE_HEIGHT + LINE_HEIGHT / 2;

    for (let t = 0; t < tokens.length; t++) {
      const pillBgColor = tokenPillBgColors[t];
      if (pillBgColor !== null) {
        // Tanto la pastilla verde menta (novedad), la gris (año posterior) como la amarilla (N78+, B7+, B38, N28+) se centran sobre el glifo real
        // para sobresalir exactamente igual por arriba que por debajo de la banda.
        const pillVert = computeHighlightPillVerticalBounds(
          ctx,
          tokens[t],
          rowY,
        );
        traceRoundedRectPath(
          ctx,
          cursorX,
          pillVert.y,
          tokenWidths[t],
          pillVert.height,
          HIGHLIGHT_PILL_RADIUS,
        );
        ctx.fillStyle = pillBgColor;
        ctx.fill();
      }

      ctx.fillStyle = row.color;
      ctx.fillText(
        tokens[t],
        cursorX + (pillBgColor !== null ? HIGHLIGHT_PILL_PAD_X : 0),
        rowY,
      );
      cursorX += tokenWidths[t];

      if (t < tokens.length - 1) {
        const dotX = cursorX + BAND_SEPARATOR_GAP_PX / 2;
        drawSeparatorDot(ctx, dotX, rowY, BAND_SEPARATOR_DOT_RADIUS);
        cursorX += BAND_SEPARATOR_GAP_PX;
      }
    }
  }

  return ctx.getImageData(0, 0, canvasWidth, canvasHeight);
}

export function getOrCreateBandCardSprite(key: string): ImageData | null {
  if (!key) {
    return null;
  }
  const cached = BAND_CARD_SPRITE_CACHE.get(key);
  if (cached) {
    BAND_CARD_SPRITE_CACHE.delete(key);
    BAND_CARD_SPRITE_CACHE.set(key, cached);
    return cached;
  }
  const meta = parseBandCardKeyMeta(key);
  if (!meta) {
    return null;
  }
  const rows = parseSiteBandCardKey(key);
  if (rows.length === 0) {
    return null;
  }
  const sprite = renderBandCardSprite(rows, {
    isMicro: meta.isMicro,
    borderVariant: meta.borderVariant,
  });
  if (BAND_CARD_SPRITE_CACHE.size >= BAND_CARD_SPRITE_CACHE_MAX_ENTRIES) {
    const oldestKey = BAND_CARD_SPRITE_CACHE.keys().next().value;
    if (oldestKey !== undefined) {
      BAND_CARD_SPRITE_CACHE.delete(oldestKey);
    }
  }
  BAND_CARD_SPRITE_CACHE.set(key, sprite);
  return sprite;
}

export function clearBandCardSpriteCache(): void {
  BAND_CARD_SPRITE_CACHE.clear();
  resetReusableBandCardCanvas();
}
