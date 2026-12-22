import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeAntennaRfBandMask } from '../hooks/useAntenasData';
import { OPERATOR_META, type AntennaRecord } from '../types/antena';
import {
  ALL_BAND_CODES_ASC,
  BAND_CARD_BORDER_COLOR,
  BAND_CARD_KEY_PREFIX,
  BAND_CARD_MICRO_KEY_PREFIX,
  BAND_CARD_MICRO_NEW_DARK_KEY_PREFIX,
  BAND_CARD_MICRO_NEW_LIGHT_KEY_PREFIX,
  BAND_CARD_NEW_DARK_KEY_PREFIX,
  BAND_CARD_NEW_LIGHT_KEY_PREFIX,
  BAND_CARD_OPERATOR_ORDER,
  BAND_CARD_PIXEL_RATIO,
  BAND_CARD_SPRITE_CACHE_MAX_ENTRIES,
  BAND_FUTURE_YEAR_BG_COLOR,
  BAND_N78_PLUS_BG_COLOR,
  BAND_NOVEDAD_BG_COLOR,
  BAND_SEPARATOR_DOT_COLOR,
  BAND_SEPARATOR_DOT_RADIUS,
  BAND_SEPARATOR_GAP_PX,
  MICRO_BAND_CARD_BORDER_WIDTH_PX,
  NEW_ANTENNA_BORDER_COLOR_DARK,
  NEW_ANTENNA_BORDER_COLOR_LIGHT,
  NEW_BAND_CARD_BORDER_WIDTH_PX,
  buildSiteBandCardKey,
  buildSiteBandCardRows,
  classifyFrequencyRangeToBandCode,
  clearBandCardSpriteCache,
  compareBandCodesAscending,
  extractAntennaBandCodes,
  formatAntennaBandsCompact,
  formatCompactBandToken,
  getOrCreateBandCardSprite,
  isBandCardKey,
  parseSiteBandCardKey,
  renderBandCardSprite,
  type BandCardRow,
} from './bandCard';
import { groupColocatedAntennasForMap } from './geo';

interface FillCapture {
  fillStyle: string;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
}

interface StrokeCapture {
  strokeStyle: string;
  lineWidth: number;
  shadowBlur: number;
}

interface FillTextCapture {
  text: string;
  x: number;
  y: number;
  fillStyle: string;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  shadowBlur: number;
}

interface ArcCapture {
  x: number;
  y: number;
  radius: number;
  startAngle: number;
  endAngle: number;
}

function createMockCanvasEnvironment(options?: {
  measureWidthPerChar?: number;
  nullContext?: boolean;
  withoutArc?: boolean;
}) {
  const measureWidthPerChar = options?.measureWidthPerChar ?? 11.5;
  const fills: FillCapture[] = [];
  const strokes: StrokeCapture[] = [];
  const fillTexts: FillTextCapture[] = [];
  const arcs: ArcCapture[] = [];
  const pathOps: string[] = [];
  const drawOrder: Array<
    | {
        kind: 'fill';
        fillStyle: string;
        shadowBlur: number;
        bounds: { minX: number; maxX: number; minY: number; maxY: number } | null;
      }
    | {
        kind: 'fillText';
        text: string;
        x: number;
        y: number;
        fillStyle: string;
      }
  > = [];

  let currentPathPoints: Array<[number, number]> = [];
  const recordPoint = (x?: number, y?: number) => {
    if (typeof x === 'number' && typeof y === 'number') {
      currentPathPoints.push([x, y]);
    }
  };
  const computeCurrentBounds = () => {
    if (currentPathPoints.length === 0) {
      return null;
    }
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < currentPathPoints.length; i++) {
      const [px, py] = currentPathPoints[i];
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    return { minX, maxX, minY, maxY };
  };

  let canvasWidth = 0;
  let canvasHeight = 0;

  type CtxState = {
    font: string;
    fillStyle: string;
    strokeStyle: string;
    lineWidth: number;
    shadowColor: string;
    shadowBlur: number;
    shadowOffsetX: number;
    shadowOffsetY: number;
    textAlign: CanvasTextAlign;
    textBaseline: CanvasTextBaseline;
  };

  const defaultState = (): CtxState => ({
    font: '10px sans-serif',
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    shadowColor: 'rgba(0, 0, 0, 0)',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    textAlign: 'start',
    textBaseline: 'alphabetic',
  });

  let state: CtxState = defaultState();
  const stack: CtxState[] = [];

  const mockCtx: Record<string, unknown> = {
    get font() {
      return state.font;
    },
    set font(value: string) {
      state.font = value;
    },
    get fillStyle() {
      return state.fillStyle;
    },
    set fillStyle(value: string) {
      state.fillStyle = value;
    },
    get strokeStyle() {
      return state.strokeStyle;
    },
    set strokeStyle(value: string) {
      state.strokeStyle = value;
    },
    get lineWidth() {
      return state.lineWidth;
    },
    set lineWidth(value: number) {
      state.lineWidth = value;
    },
    get shadowColor() {
      return state.shadowColor;
    },
    set shadowColor(value: string) {
      state.shadowColor = value;
    },
    get shadowBlur() {
      return state.shadowBlur;
    },
    set shadowBlur(value: number) {
      state.shadowBlur = value;
    },
    get shadowOffsetX() {
      return state.shadowOffsetX;
    },
    set shadowOffsetX(value: number) {
      state.shadowOffsetX = value;
    },
    get shadowOffsetY() {
      return state.shadowOffsetY;
    },
    set shadowOffsetY(value: number) {
      state.shadowOffsetY = value;
    },
    get textAlign() {
      return state.textAlign;
    },
    set textAlign(value: CanvasTextAlign) {
      state.textAlign = value;
    },
    get textBaseline() {
      return state.textBaseline;
    },
    set textBaseline(value: CanvasTextBaseline) {
      state.textBaseline = value;
    },
    save: vi.fn(() => {
      stack.push({ ...state });
    }),
    restore: vi.fn(() => {
      const prev = stack.pop();
      if (prev) {
        state = prev;
      }
    }),
    beginPath: vi.fn(() => {
      currentPathPoints = [];
      pathOps.push('beginPath');
    }),
    moveTo: vi.fn((x?: number, y?: number) => {
      recordPoint(x, y);
      pathOps.push('moveTo');
    }),
    lineTo: vi.fn((x?: number, y?: number) => {
      recordPoint(x, y);
      pathOps.push('lineTo');
    }),
    quadraticCurveTo: vi.fn(
      (cpx?: number, cpy?: number, x?: number, y?: number) => {
        recordPoint(cpx, cpy);
        recordPoint(x, y);
        pathOps.push('quadraticCurveTo');
      },
    ),
    arcTo: vi.fn(() => {
      pathOps.push('arcTo');
    }),
    closePath: vi.fn(() => {
      pathOps.push('closePath');
    }),
    fill: vi.fn(() => {
      fills.push({
        fillStyle: state.fillStyle,
        shadowColor: state.shadowColor,
        shadowBlur: state.shadowBlur,
        shadowOffsetX: state.shadowOffsetX,
        shadowOffsetY: state.shadowOffsetY,
      });
      drawOrder.push({
        kind: 'fill',
        fillStyle: state.fillStyle,
        shadowBlur: state.shadowBlur,
        bounds: computeCurrentBounds(),
      });
    }),
    stroke: vi.fn(() => {
      strokes.push({
        strokeStyle: state.strokeStyle,
        lineWidth: state.lineWidth,
        shadowBlur: state.shadowBlur,
      });
    }),
    measureText: vi.fn((text: string) => ({
      width: text.length * measureWidthPerChar,
    })),
    fillText: vi.fn((text: string, x: number, y: number) => {
      fillTexts.push({
        text,
        x,
        y,
        fillStyle: state.fillStyle,
        font: state.font,
        textAlign: state.textAlign,
        textBaseline: state.textBaseline,
        shadowBlur: state.shadowBlur,
      });
      drawOrder.push({
        kind: 'fillText',
        text,
        x,
        y,
        fillStyle: state.fillStyle,
      });
    }),
    getImageData: vi.fn((_sx: number, _sy: number, sw: number, sh: number) => ({
      width: sw,
      height: sh,
      data: new Uint8ClampedArray(sw * sh * 4),
    })),
  };

  if (!options?.withoutArc) {
    mockCtx.arc = vi.fn(
      (
        x: number,
        y: number,
        radius: number,
        startAngle: number,
        endAngle: number,
      ) => {
        pathOps.push('arc');
        arcs.push({ x, y, radius, startAngle, endAngle });
      },
    );
  }

  const getContext = vi.fn((..._args: unknown[]) =>
    options?.nullContext
      ? null
      : (mockCtx as unknown as CanvasRenderingContext2D),
  );

  const createElement = vi.fn((tagName: string) => {
    if (tagName !== 'canvas') {
      throw new Error(`Unexpected tag: ${tagName}`);
    }
    return {
      get width() {
        return canvasWidth;
      },
      set width(value: number) {
        canvasWidth = value;
        // Real HTMLCanvasElement resets 2D context state whenever width/height changes
        state = defaultState();
      },
      get height() {
        return canvasHeight;
      },
      set height(value: number) {
        canvasHeight = value;
        state = defaultState();
      },
      getContext,
    };
  });

  vi.stubGlobal('document', { createElement });

  return {
    createElement,
    getContext,
    mockCtx,
    fills,
    strokes,
    fillTexts,
    arcs,
    pathOps,
    drawOrder,
    getCanvasSize: () => ({ width: canvasWidth, height: canvasHeight }),
  };
}

function makeAntenna(
  partial: Partial<AntennaRecord> & Pick<AntennaRecord, 'id' | 'gid' | 'op'>,
): AntennaRecord {
  return {
    opRaw: partial.op.toUpperCase(),
    lat: 40.4168,
    lon: -3.7038,
    dir: 'Calle Mayor, 1',
    mun: 'Madrid',
    prov: 'Madrid',
    ...partial,
  };
}

afterEach(() => {
  clearBandCardSpriteCache();
  vi.unstubAllGlobals();
});

describe('classifyFrequencyRangeToBandCode & formatCompactBandToken', () => {
  it('maps every standard RF band label and frequency range to its canonical band code', () => {
    // N28 (700 MHz / 703..788 MHz sub-blocks) & N28+ (full 30 MHz 758..788 MHz block)
    expect(classifyFrequencyRangeToBandCode('700 MHz')).toBe('N28');
    expect(classifyFrequencyRangeToBandCode('703.00 - 733.00')).toBe('N28');
    expect(classifyFrequencyRangeToBandCode('758.00 - 768.00')).toBe('N28');
    expect(classifyFrequencyRangeToBandCode('768.00 - 778.00')).toBe('N28');
    expect(classifyFrequencyRangeToBandCode('778.00 - 788.00')).toBe('N28');
    expect(classifyFrequencyRangeToBandCode('758.00 - 788.00')).toBe('N28+');
    expect(classifyFrequencyRangeToBandCode('758.00 -788.00')).toBe('N28+');
    expect(classifyFrequencyRangeToBandCode('758-788')).toBe('N28+');
    expect(classifyFrequencyRangeToBandCode('758 - 788 MHz')).toBe('N28+');
    expect(formatCompactBandToken('700 MHz')).toBe('N28');
    expect(formatCompactBandToken('758.00 -788.00')).toBe('N28+');

    // B20 (800 MHz / 791..862 MHz)
    expect(classifyFrequencyRangeToBandCode('800 MHz')).toBe('B20');
    expect(classifyFrequencyRangeToBandCode('791.00 - 801.00')).toBe('B20');
    expect(classifyFrequencyRangeToBandCode('832.00 - 862.00')).toBe('B20');
    expect(formatCompactBandToken('800 MHz')).toBe('B20');

    // G9 (900 MHz / 880..960 MHz)
    expect(classifyFrequencyRangeToBandCode('900 MHz')).toBe('G9');
    expect(classifyFrequencyRangeToBandCode('880.00 - 915.00')).toBe('G9');
    expect(classifyFrequencyRangeToBandCode('935.00 - 950.00')).toBe('G9');
    expect(formatCompactBandToken('900 MHz')).toBe('G9');

    // B3 (1800 MHz / 1710..1880 MHz)
    expect(classifyFrequencyRangeToBandCode('1800 MHz')).toBe('B3');
    expect(classifyFrequencyRangeToBandCode('1710.00 - 1785.00')).toBe('B3');
    expect(classifyFrequencyRangeToBandCode('1805.00 - 1825.00')).toBe('B3');
    expect(formatCompactBandToken('1800 mhz')).toBe('B3');

    // B1 (2100 MHz / 1920..2170 MHz)
    expect(classifyFrequencyRangeToBandCode('2100 MHz')).toBe('B1');
    expect(classifyFrequencyRangeToBandCode('1920.00 - 1980.00')).toBe('B1');
    expect(classifyFrequencyRangeToBandCode('2110.00 - 2130.00')).toBe('B1');
    expect(formatCompactBandToken('  2100 MHz  ')).toBe('B1');

    // B7 (2600 MHz FDD) & B7+ (2680.00 - 2690.00 upper 10 MHz block)
    expect(classifyFrequencyRangeToBandCode('2600 MHz')).toBe('B7');
    expect(classifyFrequencyRangeToBandCode('2620.00 - 2640.00')).toBe('B7');
    expect(classifyFrequencyRangeToBandCode('2660.00 - 2680.00')).toBe('B7');
    expect(classifyFrequencyRangeToBandCode('2500.00 - 2570.00')).toBe('B7');
    expect(classifyFrequencyRangeToBandCode('2680.00 - 2690.00')).toBe('B7+');
    expect(classifyFrequencyRangeToBandCode('2680-2690')).toBe('B7+');
    expect(classifyFrequencyRangeToBandCode('2680 - 2690 MHz')).toBe('B7+');
    expect(formatCompactBandToken('2600 MHz')).toBe('B7');
    expect(formatCompactBandToken('2680.00 - 2690.00')).toBe('B7+');

    // N78 (3500 MHz / 3300..3900 MHz)
    expect(classifyFrequencyRangeToBandCode('3500 MHz')).toBe('N78');
    expect(classifyFrequencyRangeToBandCode('3460.00 - 3600.00')).toBe('N78');
    expect(classifyFrequencyRangeToBandCode('3710.00 - 3800.00')).toBe('N78');
    expect(formatCompactBandToken('3500MHz')).toBe('N78');

    // N258 (26 GHz / 27 GHz / MINETUR 26 MHz & 27 MHz bug / 25.70-27.10)
    expect(classifyFrequencyRangeToBandCode('26 MHz')).toBe('N258');
    expect(classifyFrequencyRangeToBandCode('27 MHz')).toBe('N258');
    expect(classifyFrequencyRangeToBandCode('26 GHz')).toBe('N258');
    expect(classifyFrequencyRangeToBandCode('27 GHz')).toBe('N258');
    expect(classifyFrequencyRangeToBandCode('25.70 - 26.70')).toBe('N258');
    expect(classifyFrequencyRangeToBandCode('26.70 - 27.10')).toBe('N258');
    expect(classifyFrequencyRangeToBandCode('24250.00 - 27500.00')).toBe(
      'N258',
    );
    expect(formatCompactBandToken('26 MHz')).toBe('N258');
    expect(formatCompactBandToken('27 MHz')).toBe('N258');
    expect(formatCompactBandToken('26 GHz')).toBe('N258');
  });

  it('enforces exact boundaries for TDD B38 ([2570, 2620] MHz), upper FDD B7+ (2680..2690 MHz), and standard FDD B7', () => {
    // Inside [2570, 2620] inclusive -> B38
    expect(classifyFrequencyRangeToBandCode('2570.00 - 2620.00')).toBe('B38');
    expect(classifyFrequencyRangeToBandCode('2575.00 - 2585.00')).toBe('B38');
    expect(classifyFrequencyRangeToBandCode('2575.00 - 2595.00')).toBe('B38');
    expect(classifyFrequencyRangeToBandCode('2595.00 - 2605.00')).toBe('B38');
    expect(classifyFrequencyRangeToBandCode('2605.00 - 2615.00')).toBe('B38');
    expect(classifyFrequencyRangeToBandCode('2595 MHz')).toBe('B38');

    // Dedicated upper 10 MHz DL block 2680.00 - 2690.00 -> B7+
    expect(classifyFrequencyRangeToBandCode('2680.00 - 2690.00')).toBe('B7+');

    // Touching 2620 or 2570 or wider 2600 FDD blocks -> B7
    expect(classifyFrequencyRangeToBandCode('2620.00 - 2640.00')).toBe('B7');
    expect(classifyFrequencyRangeToBandCode('2640.00 - 2660.00')).toBe('B7');
    expect(classifyFrequencyRangeToBandCode('2660.00 - 2680.00')).toBe('B7');
    expect(classifyFrequencyRangeToBandCode('2660.00 - 2690.00')).toBe('B7');
    expect(classifyFrequencyRangeToBandCode('2550.00 - 2570.00')).toBe('B7');
    expect(classifyFrequencyRangeToBandCode('2500.00 - 2570.00')).toBe('B7');

    // Reversed / malformed range rejected
    expect(classifyFrequencyRangeToBandCode('2620.00 - 2570.00')).toBeNull();
  });

  it('normalizes already-formatted band codes case-insensitively and handles unknown/empty strings', () => {
    expect(formatCompactBandToken('n258')).toBe('N258');
    expect(formatCompactBandToken('n78')).toBe('N78');
    expect(formatCompactBandToken('b7+')).toBe('B7+');
    expect(formatCompactBandToken('b7')).toBe('B7');
    expect(formatCompactBandToken('b38')).toBe('B38');
    expect(formatCompactBandToken('b1')).toBe('B1');
    expect(formatCompactBandToken('b3')).toBe('B3');
    expect(formatCompactBandToken('g9')).toBe('G9');
    expect(formatCompactBandToken('b20')).toBe('B20');
    expect(formatCompactBandToken('n28+')).toBe('N28+');
    expect(formatCompactBandToken('n28')).toBe('N28');

    // Unknown future frequency keeps compact MHz-stripped token
    expect(classifyFrequencyRangeToBandCode('1500 MHz')).toBeNull();
    expect(formatCompactBandToken('1500 MHz')).toBe('1500');

    expect(classifyFrequencyRangeToBandCode('')).toBeNull();
    expect(classifyFrequencyRangeToBandCode('   ')).toBeNull();
    expect(formatCompactBandToken('')).toBe('');
    expect(formatCompactBandToken('   ')).toBe('');
  });
});

describe('extractAntennaBandCodes, formatAntennaBandsCompact & compareBandCodesAscending', () => {
  it('sorts all 11 canonical band codes strictly descending and ascending', () => {
    expect(
      formatAntennaBandsCompact(
        [
          'N28',
          '800 MHz',
          '900 MHz',
          '1800 MHz',
          '2100 MHz',
          '2600 MHz',
          '3500 MHz',
          '26 MHz',
        ],
        [
          '758.00 - 788.00',
          '2575.00 - 2595.00',
          '2660.00 - 2680.00',
          '2680.00 - 2690.00',
        ],
      ),
    ).toBe('N258 N78 B7+ B7 B38 B1 B3 G9 B20 N28+ N28');

    expect(ALL_BAND_CODES_ASC).toEqual([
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
    ]);

    const shuffled = [
      'N78',
      'OTRA',
      'B7+',
      'N28+',
      'B3',
      'N258',
      'N28',
      '1500',
      'B38',
      'G9',
      'B7',
      'ALFA',
      'B20',
      'B1',
    ];
    expect([...shuffled].sort(compareBandCodesAscending)).toEqual([
      'N28',
      'N28+',
      'B20',
      'G9',
      '1500',
      'B3',
      'B1',
      'B38',
      'B7',
      'B7+',
      'N78',
      'N258',
      'ALFA',
      'OTRA',
    ]);
  });

  it('matches real-world Spanish stations (standard 7-band FDD, Vodafone #57833 Getafe, Movistar #3300033 Oviedo)', () => {
    // Standard 7-band FDD station
    expect(
      formatAntennaBandsCompact([
        '700 MHz',
        '800 MHz',
        '900 MHz',
        '1800 MHz',
        '2100 MHz',
        '2600 MHz',
        '3500 MHz',
      ]),
    ).toBe('N78 B7 B1 B3 G9 B20 N28');

    // Vodafone #57833 in Getafe (B7 + B38 + N78 + sub-2.1GHz)
    const vodafoneGetafe = makeAntenna({
      id: 'VOD-57833',
      gid: '57833',
      op: 'vodafone',
      bandas: [
        '700 MHz',
        '800 MHz',
        '900 MHz',
        '1800 MHz',
        '2100 MHz',
        '2600 MHz',
        '3500 MHz',
      ],
      frecuencias: [
        '758.00 - 768.00',
        '791.00 - 801.00',
        '935.00 - 950.00',
        '1805.00 - 1825.00',
        '2110.00 - 2130.00',
        '2575.00 - 2595.00',
        '2660.00 - 2680.00',
        '3710.00 - 3800.00',
      ],
    });
    expect(extractAntennaBandCodes(vodafoneGetafe)).toEqual([
      'N78',
      'B7',
      'B38',
      'B1',
      'B3',
      'G9',
      'B20',
      'N28',
    ]);
    expect(
      formatAntennaBandsCompact(
        vodafoneGetafe.bandas,
        vodafoneGetafe.frecuencias,
      ),
    ).toBe('N78 B7 B38 B1 B3 G9 B20 N28');

    // Movistar #3300033 in Oviedo (N258 + N78 + B7 + sub-2.1GHz)
    expect(
      formatAntennaBandsCompact(
        [
          '26 MHz',
          '700 MHz',
          '800 MHz',
          '900 MHz',
          '1800 MHz',
          '2100 MHz',
          '2600 MHz',
          '3500 MHz',
        ],
        [
          '25.70 - 26.70',
          '768.00 - 778.00',
          '801.00 - 811.00',
          '925.00 - 935.00',
          '1825.00 - 1845.00',
          '2130.00 - 2150.00',
          '2620.00 - 2640.00',
          '3460.00 - 3600.00',
        ],
      ),
    ).toBe('N258 N78 B7 B1 B3 G9 B20 N28');
  });

  it('separates B7+-only, B38-only, B7-only, dual B7+ & B7, dual B7+B38, and synthetic 2600 MHz fallback stations accurately', () => {
    // B7+-only station via frecuencias -> ONLY B7+ (must NOT add false B7 from generic "2600 MHz")
    expect(
      extractAntennaBandCodes({
        bandas: ['2600 MHz'],
        frecuencias: ['2680.00 - 2690.00'],
      }),
    ).toEqual(['B7+']);

    // B7+-only station via concesiones -> ONLY B7+
    expect(
      extractAntennaBandCodes(['2600 MHz'], undefined, [
        { ref: 'M M -2680', freq: '2680.00 - 2690.00' },
      ]),
    ).toEqual(['B7+']);

    // Dual B7 + B7+ station -> ['B7+', 'B7']
    expect(
      extractAntennaBandCodes({
        bandas: ['2600 MHz'],
        frecuencias: ['2640.00 - 2660.00', '2680.00 - 2690.00'],
      }),
    ).toEqual(['B7+', 'B7']);

    // B38-only station via frecuencias -> ONLY B38 (must NOT add false B7 from "2600 MHz")
    expect(
      formatAntennaBandsCompact(['2600 MHz'], ['2595.00 - 2605.00']),
    ).toBe('B38');

    // B38-only station via concesiones -> ONLY B38
    expect(
      formatAntennaBandsCompact(['2600 MHz'], undefined, [
        { ref: 'M M -2605', freq: '2605.00 - 2615.00' },
      ]),
    ).toBe('B38');

    // B7-only station -> ONLY B7
    expect(
      formatAntennaBandsCompact(['2600 MHz'], ['2620.00 - 2640.00']),
    ).toBe('B7');

    // Dual B7 + B38 + N78 station -> N78 B7 B38
    expect(
      formatAntennaBandsCompact(
        ['2600 MHz', '3500 MHz'],
        ['2575.00 - 2595.00', '2660.00 - 2680.00', '3710.00 - 3800.00'],
      ),
    ).toBe('N78 B7 B38');

    // Synthetic record with only bandas: ['2600 MHz'] -> falls back cleanly to B7
    expect(formatAntennaBandsCompact(['2600 MHz'])).toBe('B7');
  });

  it('separates 30 MHz N28+ stations from standard N28 and suppresses redundant 700 MHz buckets/sub-slices', () => {
    // N28+ station with generic "700 MHz" in bandas -> ONLY ['N28+']
    expect(
      extractAntennaBandCodes({
        bandas: ['700 MHz'],
        frecuencias: ['758.00 - 788.00'],
      }),
    ).toEqual(['N28+']);
    expect(
      extractAntennaBandCodes({
        bandas: ['700 MHz'],
        concesiones: [{ ref: 'M M -758', freq: '758.00 -788.00' }],
      }),
    ).toEqual(['N28+']);

    // Merged sub-slice + full 30 MHz block -> ONLY ['N28+']
    expect(
      extractAntennaBandCodes({
        bandas: ['700 MHz'],
        frecuencias: ['758.00 - 768.00', '758.00 - 788.00'],
      }),
    ).toEqual(['N28+']);
    expect(
      extractAntennaBandCodes(['758.00 - 768.00', '758.00 - 788.00']),
    ).toEqual(['N28+']);

    // Standard 10 MHz N28 slices without full 30 MHz block -> ONLY ['N28']
    expect(
      extractAntennaBandCodes({
        bandas: ['700 MHz'],
        frecuencias: ['758.00 - 768.00', '768.00 - 778.00'],
      }),
    ).toEqual(['N28']);

    // Explicit literal 'N28' in bandas alongside N28+ is preserved
    expect(extractAntennaBandCodes(['N28', 'N28+'])).toEqual(['N28+', 'N28']);
  });

  it('deduplicates 26 MHz + 27 MHz (25.70 - 26.70 + 26.70 - 27.10) into a single leading N258', () => {
    expect(
      formatAntennaBandsCompact(
        ['26 MHz', '3500 MHz', '1800 mhz', '27 MHz', '700 MHz', '1800 MHz'],
        ['25.70 - 26.70', '26.70 - 27.10', '3460.00 - 3600.00'],
      ),
    ).toBe('N258 N78 B3 N28');
  });

  it('slots unknown future frequencies by descending MHz value (e.g. 1500 MHz between B3 and G9)', () => {
    expect(
      formatAntennaBandsCompact(['900 MHz', '1500 MHz', '1800 MHz', '700 MHz']),
    ).toBe('B3 1500 G9 N28');
  });

  it('returns empty array / empty string for null, undefined, or empty inputs', () => {
    expect(extractAntennaBandCodes(undefined)).toEqual([]);
    expect(extractAntennaBandCodes(null)).toEqual([]);
    expect(formatAntennaBandsCompact(undefined)).toBe('');
    expect(formatAntennaBandsCompact(null)).toBe('');
    expect(formatAntennaBandsCompact([])).toBe('');
    expect(formatAntennaBandsCompact(['', '   '])).toBe('');
  });
});

describe('buildSiteBandCardRows, buildSiteBandCardKey & parseSiteBandCardKey', () => {
  it('builds single-operator rows and keys with exact OPERATOR_META colors and descending band codes', () => {
    const movistarSite = {
      members: [
        makeAntenna({
          id: 'MOV-1',
          gid: '2800001',
          op: 'movistar',
          bandas: ['3500 MHz', '700 MHz', '1800 MHz', '800 MHz'],
        }),
      ],
    };
    expect(buildSiteBandCardRows(movistarSite)).toEqual([
      {
        op: 'movistar',
        color: '#0066CC',
        text: 'N78 B3 B20 N28',
      },
    ]);
    const movKey = buildSiteBandCardKey(movistarSite);
    expect(movKey).toBe('bandcard:movistar:N78 B3 B20 N28');
    expect(parseSiteBandCardKey(movKey)).toEqual(
      buildSiteBandCardRows(movistarSite),
    );

    const orangeB38Site = {
      members: [
        makeAntenna({
          id: 'ORA-1',
          gid: '2800002',
          op: 'orange',
          bandas: ['2100 MHz', '900 MHz', '2600 MHz'],
          frecuencias: ['2595.00 - 2605.00'],
        }),
      ],
    };
    expect(buildSiteBandCardRows(orangeB38Site)).toEqual([
      {
        op: 'orange',
        color: '#EA580C',
        text: 'B38 B1 G9',
      },
    ]);

    const digiSite = {
      members: [
        makeAntenna({
          id: 'DIG-1',
          gid: '2800003',
          op: 'digi',
          bandas: ['2600 MHz', '1800 MHz', '3500 MHz'],
          concesiones: [
            { ref: 'M M -2575', freq: '2575.00 - 2595.00' },
            { ref: 'M M -2660', freq: '2660.00 - 2680.00' },
          ],
        }),
      ],
    };
    const digiRows = buildSiteBandCardRows(digiSite);
    expect(digiRows).toEqual([
      {
        op: 'digi',
        color: '#7C3AED',
        text: 'N78 B7 B38 B3',
      },
    ]);
    const digiKey = buildSiteBandCardKey(digiSite);
    expect(digiKey).toBe(`${BAND_CARD_KEY_PREFIX}digi:N78 B7 B38 B3`);
    expect(parseSiteBandCardKey(digiKey)).toEqual(digiRows);
  });

  it('orders multi-operator < 18 m shared sites with DIGI in 2nd row and upgrades Movistar N78 to N78+ when co-located with DIGI', () => {
    expect(BAND_CARD_OPERATOR_ORDER).toEqual([
      'movistar',
      'digi',
      'orange',
      'vodafone',
      'otros',
    ]);

    // Input intentionally unsorted: Vodafone + Movistar + DIGI + Orange within ~5 m (< 18 m)
    const rawAntennas: AntennaRecord[] = [
      makeAntenna({
        id: 'VOD-1',
        gid: '2800103',
        op: 'vodafone',
        lat: 40.4168,
        lon: -3.7038,
        bandas: ['900 MHz', '700 MHz', '2600 MHz', '3500 MHz'],
        frecuencias: ['2575.00 - 2595.00', '2660.00 - 2680.00'],
      }),
      makeAntenna({
        id: 'MOV-1',
        gid: '2800101',
        op: 'movistar',
        lat: 40.41684,
        lon: -3.70382,
        bandas: ['3500 MHz', '800 MHz', '1800 MHz', '700 MHz'],
      }),
      makeAntenna({
        id: 'DIG-1',
        gid: '2800104',
        op: 'digi',
        lat: 40.41682,
        lon: -3.70378,
        bandas: ['2100 MHz', '1800 MHz'],
      }),
      makeAntenna({
        id: 'ORA-1',
        gid: '2800102',
        op: 'orange',
        lat: 40.41681,
        lon: -3.70381,
        bandas: ['26 MHz', '27 MHz', '3500 MHz', '700 MHz'],
        frecuencias: ['25.70 - 26.70', '26.70 - 27.10'],
      }),
    ];

    const sites = groupColocatedAntennasForMap(rawAntennas);
    expect(sites).toHaveLength(1);
    expect(sites[0].isMultiOperator).toBe(true);

    const rows = buildSiteBandCardRows(sites[0]);
    expect(rows).toEqual([
      {
        op: 'movistar',
        color: OPERATOR_META.movistar.color,
        text: 'N78+ B3 B20 N28',
      },
      {
        op: 'digi',
        color: OPERATOR_META.digi.color,
        text: 'N78+ B1 B3',
      },
      {
        op: 'orange',
        color: OPERATOR_META.orange.color,
        text: 'N258 N78 N28',
      },
      {
        op: 'vodafone',
        color: OPERATOR_META.vodafone.color,
        text: 'N78 B7 B38 G9 N28',
      },
    ]);

    const key = buildSiteBandCardKey(sites[0]);
    expect(key).toBe(
      'bandcard:movistar:N78+ B3 B20 N28|digi:N78+ B1 B3|orange:N258 N78 N28|vodafone:N78 B7 B38 G9 N28',
    );
    expect(parseSiteBandCardKey(key)).toEqual(rows);
  });

  it('keeps Movistar N78 unchanged without DIGI, does not fabricate N78+ without 3500 MHz, and handles 5-operator & non-Movistar sites', () => {
    // 1. Movistar + Orange + Vodafone (NO DIGI): Movistar keeps plain N78, order stays movistar -> orange -> vodafone
    const noDigiSite = {
      members: [
        makeAntenna({
          id: 'MOV-NO-DIGI',
          gid: '2800401',
          op: 'movistar',
          bandas: ['3500 MHz', '1800 MHz'],
        }),
        makeAntenna({
          id: 'ORA-NO-DIGI',
          gid: '2800402',
          op: 'orange',
          bandas: ['3500 MHz', '700 MHz'],
        }),
        makeAntenna({
          id: 'VOD-NO-DIGI',
          gid: '2800403',
          op: 'vodafone',
          bandas: ['3500 MHz', '900 MHz'],
        }),
      ],
    };
    expect(buildSiteBandCardRows(noDigiSite)).toEqual([
      { op: 'movistar', color: OPERATOR_META.movistar.color, text: 'N78 B3' },
      { op: 'orange', color: OPERATOR_META.orange.color, text: 'N78 N28' },
      { op: 'vodafone', color: OPERATOR_META.vodafone.color, text: 'N78 G9' },
    ]);

    // 2. Movistar + DIGI + Orange + Vodafone + Otros (5 operators): DIGI is 2nd row, N258 stays ahead of N78+
    const fiveOpSite = {
      members: [
        makeAntenna({
          id: 'OTR-5',
          gid: '2800505',
          op: 'otros',
          bandas: ['900 MHz'],
        }),
        makeAntenna({
          id: 'VOD-5',
          gid: '2800504',
          op: 'vodafone',
          bandas: ['3500 MHz'],
        }),
        makeAntenna({
          id: 'ORA-5',
          gid: '2800503',
          op: 'orange',
          bandas: ['3500 MHz'],
        }),
        makeAntenna({
          id: 'DIG-5',
          gid: '2800502',
          op: 'digi',
          bandas: ['1800 MHz', '2100 MHz'],
        }),
        makeAntenna({
          id: 'MOV-5',
          gid: '2800501',
          op: 'movistar',
          bandas: ['26 GHz', '3500 MHz', '1800 MHz'],
        }),
      ],
    };
    expect(buildSiteBandCardRows(fiveOpSite)).toEqual([
      {
        op: 'movistar',
        color: OPERATOR_META.movistar.color,
        text: 'N258 N78+ B3',
      },
      { op: 'digi', color: OPERATOR_META.digi.color, text: 'N78+ B1 B3' },
      { op: 'orange', color: OPERATOR_META.orange.color, text: 'N78' },
      { op: 'vodafone', color: OPERATOR_META.vodafone.color, text: 'N78' },
      { op: 'otros', color: OPERATOR_META.otros.color, text: 'G9' },
    ]);

    // 3. Orange + Vodafone + DIGI (no Movistar): DIGI precedes Orange & Vodafone, nobody gets N78+
    const noMovistarSite = {
      members: [
        makeAntenna({
          id: 'ORA-NM',
          gid: '2800601',
          op: 'orange',
          bandas: ['3500 MHz'],
        }),
        makeAntenna({
          id: 'VOD-NM',
          gid: '2800602',
          op: 'vodafone',
          bandas: ['3500 MHz'],
        }),
        makeAntenna({
          id: 'DIG-NM',
          gid: '2800603',
          op: 'digi',
          bandas: ['3500 MHz', '1800 MHz'],
        }),
      ],
    };
    expect(buildSiteBandCardRows(noMovistarSite)).toEqual([
      { op: 'digi', color: OPERATOR_META.digi.color, text: 'N78 B3' },
      { op: 'orange', color: OPERATOR_META.orange.color, text: 'N78' },
      { op: 'vodafone', color: OPERATOR_META.vodafone.color, text: 'N78' },
    ]);

    // 4. Movistar (with N78) + DIGI (empty bandas): ambos reciben N78+ (DIGI comparte la N78 de Telefónica)
    const movWithEmptyDigiSite = {
      members: [
        makeAntenna({
          id: 'MOV-ED',
          gid: '2800701',
          op: 'movistar',
          frecuencias: ['3460.00 - 3560.00'],
        }),
        makeAntenna({
          id: 'DIG-ED',
          gid: '2800702',
          op: 'digi',
          bandas: [],
        }),
      ],
    };
    expect(buildSiteBandCardRows(movWithEmptyDigiSite)).toEqual([
      { op: 'movistar', color: OPERATOR_META.movistar.color, text: 'N78+' },
      { op: 'digi', color: OPERATOR_META.digi.color, text: 'N78+' },
    ]);
  });

  it('skips members with empty bandas: [] in a multi-operator site', () => {
    const site = {
      members: [
        makeAntenna({
          id: 'MOV-1',
          gid: '2800201',
          op: 'movistar',
          bandas: ['800 MHz', '1800 MHz'],
        }),
        makeAntenna({
          id: 'ORA-1',
          gid: '2800202',
          op: 'orange',
          bandas: [],
        }),
        makeAntenna({
          id: 'DIG-1',
          gid: '2800203',
          op: 'digi',
          bandas: ['2100 MHz', '1800 MHz'],
        }),
      ],
    };

    const rows = buildSiteBandCardRows(site);
    expect(rows).toEqual([
      { op: 'movistar', color: '#0066CC', text: 'B3 B20' },
      { op: 'digi', color: '#7C3AED', text: 'B1 B3' },
    ]);
    expect(buildSiteBandCardKey(site)).toBe(
      'bandcard:movistar:B3 B20|digi:B1 B3',
    );
  });

  it('returns empty rows/key and null sprite when station has no bands or key is invalid', () => {
    const emptySite = {
      members: [
        makeAntenna({
          id: 'VOD-EMPTY',
          gid: '2800301',
          op: 'vodafone',
          bandas: [],
        }),
        makeAntenna({
          id: 'OTR-UNDEF',
          gid: '2800302',
          op: 'otros',
        }),
      ],
    };

    expect(buildSiteBandCardRows(emptySite)).toEqual([]);
    expect(buildSiteBandCardKey(emptySite)).toBe('');
    expect(parseSiteBandCardKey('')).toEqual([]);
    expect(parseSiteBandCardKey('bandcard:')).toEqual([]);
    expect(parseSiteBandCardKey('single:movistar')).toEqual([]);
    expect(
      parseSiteBandCardKey('bandcard:invalidOp:N28|digi:  |otros:G9'),
    ).toEqual([{ op: 'otros', color: '#64748B', text: 'G9' }]);
    expect(getOrCreateBandCardSprite('')).toBeNull();
    expect(getOrCreateBandCardSprite('bandcard:')).toBeNull();
    expect(getOrCreateBandCardSprite('multi:movistar|orange')).toBeNull();
  });
});

describe('renderBandCardSprite, getOrCreateBandCardSprite & clearBandCardSpriteCache', () => {
  it('renders High-DPI card without drop shadow, with #FFFFFF fill, crisp border, operator-colored band tokens, and discreet #1E293B mini-dot separators', () => {
    expect(BAND_CARD_PIXEL_RATIO).toBe(2);
    expect(BAND_SEPARATOR_DOT_COLOR).toBe('#1E293B');
    expect(BAND_SEPARATOR_DOT_RADIUS).toBe(2.2);
    expect(BAND_SEPARATOR_GAP_PX).toBe(14);
    expect(BAND_N78_PLUS_BG_COLOR).toBe('#FFFF00');

    const env = createMockCanvasEnvironment({ measureWidthPerChar: 12 });
    const rows: BandCardRow[] = [
      { op: 'movistar', color: '#0066CC', text: 'N78 B7 B3 B20 N28' },
      { op: 'digi', color: '#7C3AED', text: 'N78 B7 B38 B3' },
    ];

    const sprite = renderBandCardSprite(rows);

    // Row 0: tokens [36, 24, 24, 36, 36] = 156 + 4 * 14 = 212px
    // Row 1: tokens [36, 24, 36 + 10 (B38 pill), 24] = 130 + 3 * 14 = 172px
    // boxW = 212 + 28 = 240 -> canvasW = 240 + 16 = 256
    // 2 rows * 26px + 16px = 68px -> canvasH = 68 + 4 + 10 = 82
    expect(sprite.width).toBe(256);
    expect(sprite.height).toBe(82);
    expect(sprite.data).toHaveLength(256 * 82 * 4);
    expect(env.getCanvasSize()).toEqual({ width: 256, height: 82 });

    // Rounded rect manual quadraticCurveTo path + arc separator dots
    expect(env.pathOps).toContain('beginPath');
    expect(env.pathOps).toContain('quadraticCurveTo');
    expect(env.pathOps).toContain('arc');
    expect(env.pathOps).toContain('closePath');

    // Card background fill without drop shadow or save/restore, followed by 7 discreet #1E293B separator dots and 1 yellow pill (B38)
    expect(env.mockCtx.save).not.toHaveBeenCalled();
    expect(env.mockCtx.restore).not.toHaveBeenCalled();
    expect(env.fills[0]).toEqual({
      fillStyle: '#FFFFFF',
      shadowColor: 'rgba(0, 0, 0, 0)',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
    });
    expect(env.fills).toHaveLength(1 + 7 + 1);
    expect(
      env.fills.filter((f) => f.fillStyle === '#1E293B'),
    ).toHaveLength(7);
    expect(
      env.fills.filter((f) => f.fillStyle === BAND_N78_PLUS_BG_COLOR),
    ).toHaveLength(1);
    for (let d = 1; d < env.fills.length; d++) {
      expect(env.fills[d].shadowBlur).toBe(0);
    }

    // Crisp dark black border without shadow bleed
    expect(BAND_CARD_BORDER_COLOR).toBe('#0F172A');
    expect(env.strokes).toEqual([
      {
        strokeStyle: BAND_CARD_BORDER_COLOR,
        lineWidth: 1.5,
        shadowBlur: 0,
      },
    ]);

    // Centered rows drawn left-to-right token-by-token in exact operator colors
    const row0Y = 4 + 8 + 13; // 25
    const row1Y = 4 + 8 + 26 + 13; // 51
    expect(env.fillTexts).toHaveLength(9);
    expect(env.fillTexts.slice(0, 5).map((t) => [t.text, t.x, t.y, t.fillStyle])).toEqual([
      ['N78', 22, row0Y, '#0066CC'],
      ['B7', 72, row0Y, '#0066CC'],
      ['B3', 110, row0Y, '#0066CC'],
      ['B20', 148, row0Y, '#0066CC'],
      ['N28', 198, row0Y, '#0066CC'],
    ]);
    expect(env.fillTexts[0]).toMatchObject({
      textAlign: 'left',
      textBaseline: 'middle',
      shadowBlur: 0,
    });
    expect(env.fillTexts[0].font).toContain('700 21px');

    expect(env.fillTexts.slice(5).map((t) => [t.text, t.x, t.y, t.fillStyle])).toEqual([
      ['N78', 42, row1Y, '#7C3AED'],
      ['B7', 92, row1Y, '#7C3AED'],
      ['B38', 135, row1Y, '#7C3AED'],
      ['B3', 190, row1Y, '#7C3AED'],
    ]);

    // 4 separator dots on row 0 and 3 separator dots on row 1, centered in each 14px gap
    expect(env.arcs).toHaveLength(7);
    expect(env.arcs.map((a) => [a.x, a.y, a.radius])).toEqual([
      [65, row0Y, 2.2],
      [103, row0Y, 2.2],
      [141, row0Y, 2.2],
      [191, row0Y, 2.2],
      [85, row1Y, 2.2],
      [123, row1Y, 2.2],
      [183, row1Y, 2.2],
    ]);
  });

  it('draws an electric yellow (#FFFF00) rounded pill behind Movistar N78+ only and keeps adjacent tokens/dots cleanly spaced', () => {
    const env = createMockCanvasEnvironment({ measureWidthPerChar: 12 });
    const rows: BandCardRow[] = [
      { op: 'movistar', color: '#0066CC', text: 'N258 N78+ B3' },
      { op: 'digi', color: '#7C3AED', text: 'B1 B3' },
      { op: 'orange', color: '#EA580C', text: 'N78 B3' },
    ];

    const sprite = renderBandCardSprite(rows);

    // Row 0: N258 (48) + N78+ pill (48 + 10 = 58) + B3 (24) + 2 * 14 = 158px
    // boxW = 158 + 28 = 186 -> canvasW = 186 + 16 = 202
    // 3 rows * 26 + 16 = 94 -> canvasH = 94 + 4 + 10 = 108
    expect(sprite.width).toBe(202);
    expect(sprite.height).toBe(108);

    const yellowFills = env.drawOrder.filter(
      (entry) =>
        entry.kind === 'fill' && entry.fillStyle === BAND_N78_PLUS_BG_COLOR,
    );
    expect(yellowFills).toHaveLength(1);
    // Misma pastilla centrada sobre el glifo que la verde menta: sin métricas reales de ascent/descent
    // se usa el fallback (minY=11, maxY=35 -> altura 24), idéntico al de la pastilla de novedad
    expect(yellowFills[0]).toEqual({
      kind: 'fill',
      fillStyle: '#FFFF00',
      shadowBlur: 0,
      bounds: {
        minX: 84,
        maxX: 142,
        minY: 11,
        maxY: 35,
      },
    });

    // Yellow pill MUST be painted immediately before the Movistar 'N78+' text drawn inside it
    const pillIdx = env.drawOrder.findIndex(
      (entry) =>
        entry.kind === 'fill' && entry.fillStyle === BAND_N78_PLUS_BG_COLOR,
    );
    const n78PlusTextIdx = env.drawOrder.findIndex(
      (entry) => entry.kind === 'fillText' && entry.text === 'N78+',
    );
    expect(pillIdx).toBeGreaterThan(0);
    expect(n78PlusTextIdx).toBe(pillIdx + 1);
    expect(env.drawOrder[n78PlusTextIdx]).toEqual({
      kind: 'fillText',
      text: 'N78+',
      x: 89,
      y: 25,
      fillStyle: '#0066CC',
    });

    // Separator dots around the yellow pill remain centered in the 14px gap (x=77 before, x=149 after)
    expect(env.arcs.slice(0, 2).map((a) => [a.x, a.y])).toEqual([
      [77, 25],
      [149, 25],
    ]);

    // Total fills: 1 white card + 1 electric yellow pill + 4 separator dots
    expect(env.fills).toHaveLength(6);
    expect(
      env.fills.filter((f) => f.fillStyle === BAND_N78_PLUS_BG_COLOR),
    ).toHaveLength(1);
  });

  it('draws 0 separator dots for single-band rows, keeps B7+ and N28+ highlighted in yellow, and falls back to quadratic curves without ctx.arc', () => {
    const singleEnv = createMockCanvasEnvironment({ measureWidthPerChar: 12 });
    renderBandCardSprite([{ op: 'vodafone', color: '#E60000', text: 'N28+' }]);
    expect(singleEnv.fillTexts).toHaveLength(1);
    expect(singleEnv.fillTexts[0].text).toBe('N28+');
    expect(singleEnv.arcs).toHaveLength(0);
    // 1 white card background fill + 1 yellow highlight pill for N28+ (no separator dot fills)
    expect(singleEnv.fills).toHaveLength(2);
    expect(singleEnv.fills.map((f) => f.fillStyle)).toEqual([
      '#FFFFFF',
      BAND_N78_PLUS_BG_COLOR,
    ]);

    const noArcEnv = createMockCanvasEnvironment({
      measureWidthPerChar: 12,
      withoutArc: true,
    });
    renderBandCardSprite([
      { op: 'orange', color: '#EA580C', text: 'N78 B7+ B7 N28+' },
    ]);
    expect(noArcEnv.fillTexts.map((t) => t.text)).toEqual([
      'N78',
      'B7+',
      'B7',
      'N28+',
    ]);
    // 1 card fill + 2 yellow pills (B7+, N28+) + 3 #1E293B dot fills drawn via quadraticCurveTo fallback
    expect(noArcEnv.fills).toHaveLength(6);
    expect(
      noArcEnv.fills.filter((f) => f.fillStyle === BAND_N78_PLUS_BG_COLOR),
    ).toHaveLength(2);
    expect(
      noArcEnv.fills.filter((f) => f.fillStyle === '#1E293B'),
    ).toHaveLength(3);
  });

  it('uses deterministic fallback width when getContext("2d") is null or measureText returns 0', () => {
    const nullCtxEnv = createMockCanvasEnvironment({ nullContext: true });
    const row: BandCardRow[] = [
      { op: 'orange', color: '#EA580C', text: 'N78 B38 B3 N28' },
    ];
    const fallbackSprite = renderBandCardSprite(row);
    // Token widths: [37, 37 + 10 (B38 pill), 25, 37] = 146 + 3 * 14 = 188 -> boxW = 216 -> canvasW = 232
    // 1 row * 26 + 16 = 42 -> canvasH = 42 + 14 = 56
    expect(fallbackSprite.width).toBe(232);
    expect(fallbackSprite.height).toBe(56);
    expect(nullCtxEnv.getCanvasSize()).toEqual({ width: 232, height: 56 });

    const zeroMeasureEnv = createMockCanvasEnvironment({
      measureWidthPerChar: 0,
    });
    const zeroMeasureSprite = renderBandCardSprite(row);
    expect(zeroMeasureSprite.width).toBe(232);
    expect(zeroMeasureSprite.height).toBe(56);
    expect(zeroMeasureEnv.fillTexts[0]?.fillStyle).toBe('#EA580C');

    vi.unstubAllGlobals();
    vi.stubGlobal('document', undefined);
    vi.stubGlobal('ImageData', undefined);
    const headlessSprite = renderBandCardSprite(row);
    expect(headlessSprite.width).toBe(232);
    expect(headlessSprite.height).toBe(56);
    expect(headlessSprite.data).toBeInstanceOf(Uint8ClampedArray);
    expect(headlessSprite.data).toHaveLength(232 * 56 * 4);
  });

  it('caches sprites by key and re-renders after clearBandCardSpriteCache()', () => {
    const env = createMockCanvasEnvironment({ measureWidthPerChar: 12 });
    const key = 'bandcard:vodafone:N78 B7+ B7 B38 B1 B3 G9 B20 N28+';

    const first = getOrCreateBandCardSprite(key);
    expect(first).not.toBeNull();
    expect(env.createElement).toHaveBeenCalledTimes(1);

    const second = getOrCreateBandCardSprite(key);
    expect(second).toBe(first);
    expect(env.createElement).toHaveBeenCalledTimes(1);

    clearBandCardSpriteCache();

    const third = getOrCreateBandCardSprite(key);
    expect(third).not.toBeNull();
    expect(third).not.toBe(first);
    expect(env.createElement).toHaveBeenCalledTimes(2);

    // Distinct keys for Movistar N78 vs Movistar+DIGI N78+ stay isolated in cache
    const plainMov = getOrCreateBandCardSprite('bandcard:movistar:N78 B3');
    const boostedMov = getOrCreateBandCardSprite(
      'bandcard:movistar:N78+ B3|digi:B1 B3',
    );
    expect(plainMov).not.toBeNull();
    expect(boostedMov).not.toBeNull();
    expect(boostedMov).not.toBe(plainMov);
  });

  it('renders a single combined band row per operator when two Orange or Telefónica declarations share the exact same coordinate', () => {
    const sites = groupColocatedAntennasForMap([
      makeAntenna({
        id: 'ORANGE ESPAGNE, S.A.U. - GALR0044A',
        gid: 'GALR0044A',
        op: 'orange',
        opRaw: 'ORANGE ESPAGNE, S.A.U.',
        lat: 43.353278,
        lon: -8.423861,
        bandas: ['700 MHz', '900 MHz'],
        frecuencias: ['758.00 - 768.00', '925.10 - 935.10'],
      }),
      makeAntenna({
        id: 'ORANGE ESPAGNE, S.A.U. - GALR0044C',
        gid: 'GALR0044C',
        op: 'orange',
        opRaw: 'ORANGE ESPAGNE, S.A.U.',
        lat: 43.353278,
        lon: -8.423861,
        bandas: ['800 MHz', '3500 MHz'],
        frecuencias: ['832.00 - 842.00', '3600.00 - 3700.00'],
      }),
      makeAntenna({
        id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 0600001',
        gid: '0600001',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        lat: 43.353278,
        lon: -8.423861,
        bandas: ['800 MHz', '1800 MHz'],
        frecuencias: ['852.00 - 862.00', '1805.10 - 1825.10'],
      }),
      makeAntenna({
        id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 600001',
        gid: '600001',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        lat: 43.353278,
        lon: -8.423861,
        bandas: ['3500 MHz'],
        frecuencias: ['3460.00 - 3600.00'],
      }),
    ]);

    expect(sites).toHaveLength(1);
    expect(sites[0].members).toHaveLength(2);
    expect(buildSiteBandCardRows(sites[0])).toEqual([
      { op: 'movistar', color: OPERATOR_META.movistar.color, text: 'N78 B3 B20' },
      { op: 'orange', color: OPERATOR_META.orange.color, text: 'N78 G9 B20 N28' },
    ]);
  });

  it('keeps two Telefónica declarations with N78 at the exact same coordinate as separate sites with independent band cards', () => {
    const sites = groupColocatedAntennasForMap([
      makeAntenna({
        id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2806035',
        gid: '2806035',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        lat: 40.403592,
        lon: -3.713472,
        bandas: ['700 MHz', '800 MHz', '3500 MHz'],
        frecuencias: ['778.00 - 788.00', '852.00 - 862.00', '3460.00 - 3600.00'],
      }),
      makeAntenna({
        id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2812180',
        gid: '2812180',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        lat: 40.403592,
        lon: -3.713472,
        bandas: ['2600 MHz', '3500 MHz'],
        frecuencias: ['2620.00 - 2640.00', '3460.00 - 3600.00'],
      }),
    ]);

    expect(sites).toHaveLength(2);
    const rowsByGid = new Map(
      sites.map((site) => [site.primary.gid, buildSiteBandCardRows(site)]),
    );
    expect(rowsByGid.get('2806035')).toEqual([
      { op: 'movistar', color: OPERATOR_META.movistar.color, text: 'N78 B20 N28' },
    ]);
    expect(rowsByGid.get('2812180')).toEqual([
      { op: 'movistar', color: OPERATOR_META.movistar.color, text: 'N78 B7' },
    ]);
  });

  it('renders strictly 1 combined band row per operator for same-operator < 18 m sites (e.g. Orange CLMR8321A+B+C / ASTR0075A+B) and defensively merges duplicate-operator members passed directly', () => {
    // 1) Caso real CLMR8321A + CLMR8321B + CLMR8321C (< 18 m) + Vodafone: debe salir 1 sola fila Orange "B3 G9 B20", jamás 3 filas
    const clmrSites = groupColocatedAntennasForMap([
      makeAntenna({
        id: 'ORANGE ESPAGNE, S.A.U. - CLMR8321B',
        gid: 'CLMR8321B',
        op: 'orange',
        opRaw: 'ORANGE ESPAGNE, S.A.U.',
        lat: 39.609725,
        lon: -2.282294,
        bandas: ['1800 MHz'],
        frecuencias: ['1855.10 - 1879.90'],
      }),
      makeAntenna({
        id: 'ORANGE ESPAGNE, S.A.U. - CLMR8321C',
        gid: 'CLMR8321C',
        op: 'orange',
        opRaw: 'ORANGE ESPAGNE, S.A.U.',
        lat: 39.60975,
        lon: -2.282306,
        bandas: ['800 MHz'],
        frecuencias: ['832.00 - 842.00'],
      }),
      makeAntenna({
        id: 'ORANGE ESPAGNE, S.A.U. - CLMR8321A',
        gid: 'CLMR8321A',
        op: 'orange',
        opRaw: 'ORANGE ESPAGNE, S.A.U.',
        lat: 39.609678,
        lon: -2.282336,
        bandas: ['900 MHz'],
        frecuencias: ['925.10 - 935.10'],
      }),
      makeAntenna({
        id: 'VODAFONE ESPAÑA, S.A.U. - 94572',
        gid: '94572',
        op: 'vodafone',
        opRaw: 'VODAFONE ESPAÑA, S.A.U.',
        lat: 39.609725,
        lon: -2.282294,
        bandas: ['800 MHz', '900 MHz', '2100 MHz'],
      }),
    ]);

    expect(clmrSites).toHaveLength(1);
    expect(clmrSites[0].members).toHaveLength(2);
    expect(buildSiteBandCardRows(clmrSites[0])).toEqual([
      { op: 'orange', color: OPERATOR_META.orange.color, text: 'B3 G9 B20' },
      { op: 'vodafone', color: OPERATOR_META.vodafone.color, text: 'B1 G9 B20' },
    ]);

    // 2) Defensa directa en buildSiteBandCardRows si recibe miembros repetidos de la misma operadora:
    //    combina bandas sin duplicados (incluyendo N28+ frente a N28, B7+ y boost N78+ con DIGI) en 1 sola fila por operadora
    const syntheticDuplicateSite = {
      members: [
        makeAntenna({
          id: 'ORA-DUP-1',
          gid: 'ORA-DUP-1',
          op: 'orange',
          bandas: ['700 MHz', '1800 MHz', '3500 MHz'],
          frecuencias: ['758.00 - 788.00', '1855.10 - 1879.90', '3600.00 - 3700.00'],
        }),
        makeAntenna({
          id: 'ORA-DUP-2',
          gid: 'ORA-DUP-2',
          op: 'orange',
          bandas: ['700 MHz', '800 MHz', '900 MHz', '2600 MHz'],
          frecuencias: ['758.00 - 768.00', '832.00 - 842.00', '925.10 - 935.10', '2680.00 - 2690.00'],
        }),
        makeAntenna({
          id: 'MOV-DUP-1',
          gid: 'MOV-DUP-1',
          op: 'movistar',
          bandas: ['800 MHz', '1800 MHz'],
        }),
        makeAntenna({
          id: 'MOV-DUP-2',
          gid: 'MOV-DUP-2',
          op: 'movistar',
          bandas: ['3500 MHz'],
        }),
        makeAntenna({
          id: 'DIG-ONE',
          gid: 'DIG-ONE',
          op: 'digi',
          bandas: ['1800 MHz', '2100 MHz'],
        }),
      ],
    };
    const mergedRows = buildSiteBandCardRows(syntheticDuplicateSite);
    expect(mergedRows).toEqual([
      { op: 'movistar', color: OPERATOR_META.movistar.color, text: 'N78+ B3 B20' },
      { op: 'digi', color: OPERATOR_META.digi.color, text: 'N78+ B1 B3' },
      { op: 'orange', color: OPERATOR_META.orange.color, text: 'N78 B7+ B3 G9 B20 N28+' },
    ]);
  });
});

describe('bandCard O(1) bitmask lookup, reusable willReadFrequently canvas, LRU 512 cache & shadowless rendering', () => {
  it('matches extractAntennaBandCodes identically via bandCodeMasksById across all 11 bands, 788.5 MHz boundary, Movistar+DIGI N78+, empty bands, missing IDs, unknown bands, and defensively-fused sites', () => {
    const movFull = makeAntenna({
      id: 'MOV-FULL',
      gid: 'MOV-FULL',
      op: 'movistar',
      bandas: [
        '700 MHz',
        '800 MHz',
        '900 MHz',
        '1800 MHz',
        '2100 MHz',
        '2600 MHz',
        '3500 MHz',
        '26 GHz',
      ],
      frecuencias: [
        '758.00 - 788.40',
        '852.00 - 862.00',
        '925.10 - 935.10',
        '1805.10 - 1825.10',
        '2110.30 - 2125.10',
        '2575.00 - 2595.00',
        '2620.00 - 2640.00',
        '2680.00 - 2690.00',
        '3460.00 - 3600.00',
        '26500.00 - 27500.00',
      ],
    });
    const digiEmpty = makeAntenna({
      id: 'DIGI-EMPTY',
      gid: 'DIGI-EMPTY',
      op: 'digi',
      bandas: [],
      frecuencias: [],
    });
    const orangeMissingMask = makeAntenna({
      id: 'ORA-MISSING-MASK',
      gid: 'ORA-MISSING-MASK',
      op: 'orange',
      bandas: ['1800 MHz', '3500 MHz'],
      frecuencias: ['1805.10 - 1825.10', '3600.00 - 3700.00'],
    });
    const vodUnknownBand = makeAntenna({
      id: 'VOD-UNKNOWN',
      gid: 'VOD-UNKNOWN',
      op: 'vodafone',
      bandas: ['1500 MHz', '800 MHz'],
      frecuencias: ['801.00 - 811.00'],
    });

    const bandCodeMasksById = new Map<string, number>([
      [movFull.id, computeAntennaRfBandMask(movFull)],
      [digiEmpty.id, computeAntennaRfBandMask(digiEmpty)],
      // orangeMissingMask intentionally omitted (missing ID fallback)
      // vodUnknownBand intentionally omitted as in DerivedAntenasStructures (unknown band fallback)
    ]);

    const multiSite = {
      members: [movFull, digiEmpty, orangeMissingMask, vodUnknownBand],
      memberIds: [
        movFull.id,
        digiEmpty.id,
        orangeMissingMask.id,
        vodUnknownBand.id,
      ],
    };

    const rowsFast = buildSiteBandCardRows(multiSite, bandCodeMasksById);
    const rowsFallback = buildSiteBandCardRows(multiSite);
    expect(rowsFast).toEqual(rowsFallback);
    expect(buildSiteBandCardKey(multiSite, bandCodeMasksById)).toBe(
      buildSiteBandCardKey(multiSite),
    );
    // Movistar N78 promoted to N78+ and DIGI empty gets shared N78+, and 758.00 - 788.40 classified as N28+
    expect(rowsFast[0]).toEqual({
      op: 'movistar',
      color: OPERATOR_META.movistar.color,
      text: 'N258 N78+ B7+ B7 B38 B1 B3 G9 B20 N28+',
    });
    expect(rowsFast[1]).toEqual({
      op: 'digi',
      color: OPERATOR_META.digi.color,
      text: 'N78+',
    });
    // Unknown 1500 MHz band preserved via fallback
    expect(rowsFast.find((r) => r.op === 'vodafone')?.text).toBe('1500 B20');

    // Defensively-fused site (memberIds.length > members.length) MUST bypass pre-fusion mask lookup
    const fusedMember = makeAntenna({
      id: 'VOD-FUSED',
      gid: 'VOD-FUSED',
      op: 'vodafone',
      bandas: ['800 MHz', '3500 MHz'],
      frecuencias: ['801.00 - 811.00', '3600.00 - 3700.00'],
    });
    const stalePreFusionMasks = new Map<string, number>([
      // Stale mask containing only B20 (missing N78 from the merged duplicate)
      [fusedMember.id, computeAntennaRfBandMask({ bandas: ['800 MHz'] })],
    ]);
    const defensivelyFusedSite = {
      members: [fusedMember],
      memberIds: ['VOD-FUSED', 'VOD-MERGED-DUP'],
    };
    expect(
      buildSiteBandCardRows(defensivelyFusedSite, stalePreFusionMasks),
    ).toEqual(buildSiteBandCardRows(defensivelyFusedSite));
    expect(
      buildSiteBandCardKey(defensivelyFusedSite, stalePreFusionMasks),
    ).toBe('bandcard:vodafone:N78 B20');
  });

  it('reuses a single <canvas> with { willReadFrequently: true } across renders and resets it in clearBandCardSpriteCache()', () => {
    const env = createMockCanvasEnvironment({ measureWidthPerChar: 12 });

    const s1 = getOrCreateBandCardSprite('bandcard:movistar:N78 B3');
    const s2 = getOrCreateBandCardSprite('bandcard:orange:N78 B20');
    const s3 = getOrCreateBandCardSprite('bandcard:vodafone:B7 B3 B20 N28');

    expect(s1).not.toBeNull();
    expect(s2).not.toBeNull();
    expect(s3).not.toBeNull();
    expect(env.createElement).toHaveBeenCalledTimes(1);
    expect(env.getContext).toHaveBeenCalledTimes(1);
    expect(env.getContext).toHaveBeenCalledWith('2d', {
      willReadFrequently: true,
    });

    // Zero drop-shadow or save/restore operations across all rendered sprites
    expect(env.mockCtx.save).not.toHaveBeenCalled();
    expect(env.mockCtx.restore).not.toHaveBeenCalled();
    for (const fill of env.fills) {
      expect(fill.shadowBlur).toBe(0);
      expect(fill.shadowOffsetX).toBe(0);
      expect(fill.shadowOffsetY).toBe(0);
    }
    for (const stroke of env.strokes) {
      expect(stroke.shadowBlur).toBe(0);
    }
    for (const textOp of env.fillTexts) {
      expect(textOp.shadowBlur).toBe(0);
    }

    clearBandCardSpriteCache();

    const s1Again = getOrCreateBandCardSprite('bandcard:movistar:N78 B3');
    expect(s1Again).not.toBeNull();
    expect(s1Again).not.toBe(s1);
    expect(env.createElement).toHaveBeenCalledTimes(2);
    expect(env.getContext).toHaveBeenCalledTimes(2);
  });

  it('evicts the least-recently-used sprite once cache size exceeds BAND_CARD_SPRITE_CACHE_MAX_ENTRIES (512)', () => {
    expect(BAND_CARD_SPRITE_CACHE_MAX_ENTRIES).toBe(512);
    createMockCanvasEnvironment({ measureWidthPerChar: 12 });

    const makeKey = (i: number) => `bandcard:movistar:B${i}`;
    const firstSprites: Array<ImageData | null> = [];
    for (let i = 0; i < BAND_CARD_SPRITE_CACHE_MAX_ENTRIES; i++) {
      firstSprites.push(getOrCreateBandCardSprite(makeKey(i)));
    }

    // Access key 0 so it becomes MRU; key 1 is now the LRU entry
    const key0Hit = getOrCreateBandCardSprite(makeKey(0));
    expect(key0Hit).toBe(firstSprites[0]);

    // Insert entry #512 -> evicts key 1 (LRU), preserving key 0
    const sprite512 = getOrCreateBandCardSprite(
      makeKey(BAND_CARD_SPRITE_CACHE_MAX_ENTRIES),
    );
    expect(sprite512).not.toBeNull();

    // Key 0 is still cached (exact same ImageData reference)
    expect(getOrCreateBandCardSprite(makeKey(0))).toBe(firstSprites[0]);

    // Key 1 was evicted and must be re-rendered (new ImageData reference)
    const key1Rerendered = getOrCreateBandCardSprite(makeKey(1));
    expect(key1Rerendered).not.toBeNull();
    expect(key1Rerendered).not.toBe(firstSprites[1]);
  });
});

describe('Resaltado verde menta (#BBF7D0) de bandas nuevas en carteles con filtro NOVEDADES activo', () => {
  it('codifica novedadMask solo para las bandas nuevas mostradas y pinta pastilla #BBF7D0 manteniendo el color de la operadora', () => {
    expect(BAND_NOVEDAD_BG_COLOR).toBe('#BBF7D0');

    const movistarAnt = makeAntenna({
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 5001',
      gid: '5001',
      op: 'movistar',
      bandas: ['3500 MHz', '1800 MHz', '800 MHz'],
      frecuencias: ['3460.00 - 3600.00', '1805.10 - 1825.10', '811.00 - 821.00'],
    });
    const bandMasks = new Map<string, number>([
      [movistarAnt.id, computeAntennaRfBandMask(movistarAnt)],
    ]);
    // Solo B20 (bit 2 -> 0x4) es nueva; N78 y B3 ya existían
    const b20Mask = computeAntennaRfBandMask({ frecuencias: ['811.00 - 821.00'] });
    const novedadMasks = new Map<string, number>([[movistarAnt.id, b20Mask]]);

    const site = { members: [movistarAnt], memberIds: [movistarAnt.id] };

    // Sin novedadMasks: clave estándar sin sufijo ~
    expect(buildSiteBandCardKey(site, bandMasks)).toBe(
      'bandcard:movistar:N78 B3 B20',
    );

    // Con novedadMasks: sufijo hex ~4 únicamente con la banda nueva
    const novKey = buildSiteBandCardKey(site, bandMasks, novedadMasks);
    expect(novKey).toBe('bandcard:movistar:N78 B3 B20~4');

    const parsed = parseSiteBandCardKey(novKey);
    expect(parsed).toEqual([
      {
        op: 'movistar',
        color: OPERATOR_META.movistar.color,
        text: 'N78 B3 B20',
        novedadMask: b20Mask,
      },
    ]);

    const env = createMockCanvasEnvironment({ measureWidthPerChar: 12 });
    const sprite = renderBandCardSprite(parsed);
    expect(sprite.width).toBeGreaterThan(0);

    // Solo 1 pastilla verde menta (#BBF7D0) pintada justo antes de 'B20' en azul Movistar (#0066CC)
    const greenFills = env.drawOrder.filter(
      (entry) =>
        entry.kind === 'fill' && entry.fillStyle === BAND_NOVEDAD_BG_COLOR,
    );
    expect(greenFills).toHaveLength(1);
    const pillIdx = env.drawOrder.findIndex(
      (entry) =>
        entry.kind === 'fill' && entry.fillStyle === BAND_NOVEDAD_BG_COLOR,
    );
    const b20TextIdx = env.drawOrder.findIndex(
      (entry) => entry.kind === 'fillText' && entry.text === 'B20',
    );
    expect(b20TextIdx).toBe(pillIdx + 1);
    expect(env.fillTexts.map((t) => [t.text, t.fillStyle])).toEqual([
      ['N78', '#0066CC'],
      ['B3', '#0066CC'],
      ['B20', '#0066CC'],
    ]);
    // Sin pastilla amarilla ni sombras
    expect(
      env.fills.filter((f) => f.fillStyle === BAND_N78_PLUS_BG_COLOR),
    ).toHaveLength(0);
    expect(env.mockCtx.save).not.toHaveBeenCalled();
  });

  it('prioriza la pastilla verde menta (#BBF7D0) sobre la amarilla (#FFFF00) en Movistar N78+ cuando N78 es nueva, y conserva amarilla si solo otra banda es nueva', () => {
    const movistarAnt = makeAntenna({
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 6001',
      gid: '6001',
      op: 'movistar',
      bandas: ['3500 MHz', '800 MHz'],
      frecuencias: ['3460.00 - 3600.00', '811.00 - 821.00'],
    });
    const digiAnt = makeAntenna({
      id: 'DIGI SPAIN TELECOM, S.L. - 6001',
      gid: '6001',
      op: 'digi',
      bandas: ['3500 MHz', '1800 MHz'],
      frecuencias: ['3500.00 - 3550.00', '1825.10 - 1835.10'],
    });
    const site = {
      members: [movistarAnt, digiAnt],
      memberIds: [movistarAnt.id, digiAnt.id],
    };
    const bandMasks = new Map<string, number>([
      [movistarAnt.id, computeAntennaRfBandMask(movistarAnt)],
      [digiAnt.id, computeAntennaRfBandMask(digiAnt)],
    ]);
    const n78Mask = computeAntennaRfBandMask({ frecuencias: ['3500.00 - 3600.00'] });
    const b20Mask = computeAntennaRfBandMask({ frecuencias: ['811.00 - 821.00'] });

    // Caso A: Movistar N78 es nueva (bit 9 -> 0x200), DIGI sin bandas nuevas -> Movistar N78+ verde menta, DIGI N78+ amarillo
    const keyA = buildSiteBandCardKey(
      site,
      bandMasks,
      new Map([[movistarAnt.id, n78Mask]]),
    );
    expect(keyA).toBe('bandcard:movistar:N78+ B20~200|digi:N78+ B3');

    const envA = createMockCanvasEnvironment({ measureWidthPerChar: 12 });
    renderBandCardSprite(parseSiteBandCardKey(keyA));
    const greenA = envA.drawOrder.filter(
      (e) => e.kind === 'fill' && e.fillStyle === BAND_NOVEDAD_BG_COLOR,
    );
    const yellowA = envA.drawOrder.filter(
      (e) => e.kind === 'fill' && e.fillStyle === BAND_N78_PLUS_BG_COLOR,
    );
    expect(greenA).toHaveLength(1);
    expect(yellowA).toHaveLength(1);
    const greenIdxA = envA.drawOrder.findIndex(
      (e) => e.kind === 'fill' && e.fillStyle === BAND_NOVEDAD_BG_COLOR,
    );
    expect(envA.drawOrder[greenIdxA + 1]).toMatchObject({
      kind: 'fillText',
      text: 'N78+',
      fillStyle: '#0066CC',
    });
    const yellowIdxA = envA.drawOrder.findIndex(
      (e) => e.kind === 'fill' && e.fillStyle === BAND_N78_PLUS_BG_COLOR,
    );
    expect(envA.drawOrder[yellowIdxA + 1]).toMatchObject({
      kind: 'fillText',
      text: 'N78+',
      fillStyle: '#7C3AED',
    });

    // Caso B: Movistar B20 es nueva (N78 ya existía) y DIGI N78 es nueva -> Movistar N78+ sigue amarillo, B20 Movistar y N78+ DIGI en verde menta
    const keyB = buildSiteBandCardKey(
      site,
      bandMasks,
      new Map([
        [movistarAnt.id, b20Mask],
        [digiAnt.id, n78Mask],
      ]),
    );
    expect(keyB).toBe('bandcard:movistar:N78+ B20~4|digi:N78+ B3~200');

    const envB = createMockCanvasEnvironment({ measureWidthPerChar: 12 });
    renderBandCardSprite(parseSiteBandCardKey(keyB));
    expect(
      envB.fills.filter((f) => f.fillStyle === BAND_N78_PLUS_BG_COLOR),
    ).toHaveLength(1);
    expect(
      envB.fills.filter((f) => f.fillStyle === BAND_NOVEDAD_BG_COLOR),
    ).toHaveLength(2);
  });

  it('resalta todas las bandas en una antena completamente nueva, combina máscaras en fusiones defensivas y mantiene caché aislada', () => {
    const newVodafone = makeAntenna({
      id: 'VODAFONE ESPAÑA, S.A.U. - 7001',
      gid: '7001',
      op: 'vodafone',
      bandas: ['3500 MHz', '1800 MHz', '700 MHz'],
      frecuencias: ['3700.00 - 3800.00', '1835.10 - 1855.10', '758.00 - 788.00'],
    });
    const allNewMask = computeAntennaRfBandMask(newVodafone);
    const keyAllNew = buildSiteBandCardKey(
      { members: [newVodafone], memberIds: [newVodafone.id] },
      undefined,
      new Map([[newVodafone.id, allNewMask]]),
    );
    const keyNormal = buildSiteBandCardKey({
      members: [newVodafone],
      memberIds: [newVodafone.id],
    });
    expect(keyAllNew).not.toBe(keyNormal);

    const env = createMockCanvasEnvironment({ measureWidthPerChar: 12 });
    const spriteNormal = getOrCreateBandCardSprite(keyNormal);
    const spriteNew = getOrCreateBandCardSprite(keyAllNew);
    expect(spriteNormal).not.toBeNull();
    expect(spriteNew).not.toBeNull();
    expect(spriteNew).not.toBe(spriteNormal);
    // Las 3 bandas (N78, B3, N28+) llevan pastilla verde menta manteniendo texto rojo Vodafone
    expect(
      env.fills.filter((f) => f.fillStyle === BAND_NOVEDAD_BG_COLOR),
    ).toHaveLength(3);
    expect(
      env.fillTexts.slice(-3).map((t) => [t.text, t.fillStyle]),
    ).toEqual([
      ['N78', '#DC2626'],
      ['B3', '#DC2626'],
      ['N28+', '#DC2626'],
    ]);

    // Fusión defensiva de dos miembros del mismo operador combina sus novedadMasks por OR
    const dupA = makeAntenna({
      id: 'ORANGE ESPAGNE, S.A.U. - 8001A',
      gid: '8001A',
      op: 'orange',
      frecuencias: ['3600.00 - 3700.00'],
    });
    const dupB = makeAntenna({
      id: 'ORANGE ESPAGNE, S.A.U. - 8001B',
      gid: '8001B',
      op: 'orange',
      frecuencias: ['832.00 - 842.00'],
    });
    const dupRows = buildSiteBandCardRows(
      { members: [dupA, dupB] },
      undefined,
      new Map([
        [dupA.id, computeAntennaRfBandMask(dupA)],
        [dupB.id, computeAntennaRfBandMask(dupB)],
      ]),
    );
    expect(dupRows).toHaveLength(1);
    expect(dupRows[0].novedadMask).toBe(
      computeAntennaRfBandMask(dupA) | computeAntennaRfBandMask(dupB),
    );
  });

  it('centra verticalmente la pastilla verde menta de forma simétrica por arriba y por debajo de la banda según actualBoundingBoxAscent/Descent', () => {
    // 1) Métricas reales asimétricas típicas de Plus Jakarta Sans 21px en mayúsculas (ascent > descent)
    const env = createMockCanvasEnvironment({ measureWidthPerChar: 12 });
    const realAscent = 10.2;
    const realDescent = 4.8;
    env.mockCtx.measureText = vi.fn((text: string) => ({
      width: text.length * 12,
      actualBoundingBoxAscent: realAscent,
      actualBoundingBoxDescent: realDescent,
    }));

    const b7Mask = computeAntennaRfBandMask({ frecuencias: ['2620.00 - 2640.00'] });
    renderBandCardSprite([
      {
        op: 'orange',
        color: OPERATOR_META.orange.color,
        text: 'N78 B7 B3',
        novedadMask: b7Mask,
      },
    ]);

    const greenFill = env.drawOrder.find(
      (e): e is Extract<(typeof env.drawOrder)[number], { kind: 'fill' }> =>
        e.kind === 'fill' && e.fillStyle === BAND_NOVEDAD_BG_COLOR,
    );
    expect(greenFill).toBeDefined();
    expect(greenFill?.bounds).toBeDefined();
    const row0Y = 4 + 8 + 13; // 25
    const glyphTop = row0Y - realAscent; // 14.8
    const glyphBottom = row0Y + realDescent; // 29.8
    const topMargin = glyphTop - greenFill!.bounds!.minY;
    const bottomMargin = greenFill!.bounds!.maxY - glyphBottom;

    // Sobresale exactamente igual por arriba que por debajo (simetría óptica 4.5 px)
    expect(topMargin).toBeCloseTo(bottomMargin, 5);
    expect(topMargin).toBeCloseTo(4.5, 5);
    // Sigue dentro de los límites de la tarjeta blanca (boxY = 4)
    expect(greenFill!.bounds!.minY).toBeGreaterThan(4 + 1.5);

    // 2) Fallback sin actualBoundingBoxAscent/Descent: también desplaza hacia arriba (minY=11, maxY=35 -> altura 24)
    const envFallback = createMockCanvasEnvironment({ measureWidthPerChar: 12 });
    renderBandCardSprite([
      {
        op: 'orange',
        color: OPERATOR_META.orange.color,
        text: 'B7',
        novedadMask: b7Mask,
      },
    ]);
    const fallbackFill = envFallback.drawOrder.find(
      (
        e,
      ): e is Extract<(typeof envFallback.drawOrder)[number], { kind: 'fill' }> =>
        e.kind === 'fill' && e.fillStyle === BAND_NOVEDAD_BG_COLOR,
    );
    expect(fallbackFill?.bounds?.minY).toBe(11);
    expect(fallbackFill?.bounds?.maxY).toBe(35);
  });
});




describe('Pastilla amarilla (#FFFF00) N78+ centrada simétricamente sobre el glifo como la verde menta', () => {
  type DrawEntry = ReturnType<typeof createMockCanvasEnvironment>['drawOrder'][number];
  type FillEntry = Extract<DrawEntry, { kind: 'fill' }>;
  const findFills = (entries: readonly DrawEntry[], color: string): FillEntry[] =>
    entries.filter(
      (e): e is FillEntry => e.kind === 'fill' && e.fillStyle === color,
    );

  it('sobresale exactamente igual por arriba que por debajo de "N78+" con métricas reales de ascent/descent y coincide con la pastilla verde de la misma fila', () => {
    const env = createMockCanvasEnvironment({ measureWidthPerChar: 12 });
    const realAscent = 10.2;
    const realDescent = 4.8;
    env.mockCtx.measureText = vi.fn((text: string) => ({
      width: text.length * 12,
      actualBoundingBoxAscent: realAscent,
      actualBoundingBoxDescent: realDescent,
    }));

    const b20Mask = computeAntennaRfBandMask({ bandas: ['800 MHz'] });
    renderBandCardSprite([
      {
        op: 'movistar',
        color: OPERATOR_META.movistar.color,
        text: 'N78+ B3 B20',
        novedadMask: b20Mask,
      },
      { op: 'digi', color: OPERATOR_META.digi.color, text: 'B1 B3' },
    ]);

    const yellowFills = findFills(env.drawOrder, BAND_N78_PLUS_BG_COLOR);
    const greenFills = findFills(env.drawOrder, BAND_NOVEDAD_BG_COLOR);
    expect(yellowFills).toHaveLength(1);
    expect(greenFills).toHaveLength(1);
    const yellow = yellowFills[0].bounds!;
    const green = greenFills[0].bounds!;

    const row0Y = 4 + 8 + 13; // 25
    const glyphTop = row0Y - realAscent; // 14.8
    const glyphBottom = row0Y + realDescent; // 29.8
    const topMargin = glyphTop - yellow.minY;
    const bottomMargin = yellow.maxY - glyphBottom;
    expect(topMargin).toBeCloseTo(bottomMargin, 5);
    expect(topMargin).toBeCloseTo(4.5, 5);
    // Altura ceil(15 + 2 * 4.5) = 24 px, dentro de la tarjeta blanca (boxY = 4)
    expect(yellow.maxY - yellow.minY).toBeCloseTo(24, 5);
    expect(yellow.minY).toBeGreaterThan(4 + 1.5);

    // Misma geometría vertical que la pastilla verde menta de la misma fila (solo cambia X)
    expect(yellow.minY).toBeCloseTo(green.minY, 5);
    expect(yellow.maxY).toBeCloseTo(green.maxY, 5);
    expect(yellow.maxX).toBeLessThan(green.minX);

    // El texto N78+ se sigue pintando justo después de su pastilla, en la línea base media de la fila
    const pillIdx = env.drawOrder.indexOf(yellowFills[0]);
    expect(env.drawOrder[pillIdx + 1]).toMatchObject({
      kind: 'fillText',
      text: 'N78+',
      y: row0Y,
      fillStyle: OPERATOR_META.movistar.color,
    });
  });

  it('mantiene la simetría con glifos altos (altura limitada a LINE_HEIGHT - 2) y usa el fallback 11..35 sin métricas reales', () => {
    // 1) Glifo alto: 14 + 6 + 9 = 29 px -> se limita a 24 px y sigue centrado (2 px por cada lado)
    const tallEnv = createMockCanvasEnvironment({ measureWidthPerChar: 12 });
    tallEnv.mockCtx.measureText = vi.fn((text: string) => ({
      width: text.length * 12,
      actualBoundingBoxAscent: 14,
      actualBoundingBoxDescent: 6,
    }));
    renderBandCardSprite([
      { op: 'movistar', color: OPERATOR_META.movistar.color, text: 'N78+' },
    ]);
    const tall = findFills(tallEnv.drawOrder, BAND_N78_PLUS_BG_COLOR)[0].bounds!;
    const row0Y = 25;
    expect(tall.maxY - tall.minY).toBeCloseTo(24, 5);
    expect(row0Y - 14 - tall.minY).toBeCloseTo(tall.maxY - (row0Y + 6), 5);
    expect(row0Y - 14 - tall.minY).toBeCloseTo(2, 5);

    // 2) Métricas no finitas / nulas -> fallback idéntico al de la pastilla verde (minY=11, maxY=35)
    for (const metrics of [
      {},
      { actualBoundingBoxAscent: 0, actualBoundingBoxDescent: 0 },
      { actualBoundingBoxAscent: Number.NaN, actualBoundingBoxDescent: 4 },
    ]) {
      const env = createMockCanvasEnvironment({ measureWidthPerChar: 12 });
      env.mockCtx.measureText = vi.fn((text: string) => ({
        width: text.length * 12,
        ...metrics,
      }));
      renderBandCardSprite([
        { op: 'movistar', color: OPERATOR_META.movistar.color, text: 'N78+ B3' },
      ]);
      const fallback = findFills(env.drawOrder, BAND_N78_PLUS_BG_COLOR);
      expect(fallback).toHaveLength(1);
      expect(fallback[0].bounds?.minY).toBe(11);
      expect(fallback[0].bounds?.maxY).toBe(35);
    }

    // 3) Fallback en la 2ª fila: desplazado exactamente LINE_HEIGHT (26 px)
    const env2 = createMockCanvasEnvironment({ measureWidthPerChar: 12 });
    renderBandCardSprite([
      { op: 'digi', color: OPERATOR_META.digi.color, text: 'B3' },
      { op: 'movistar', color: OPERATOR_META.movistar.color, text: 'N78+' },
    ]);
    const second = findFills(env2.drawOrder, BAND_N78_PLUS_BG_COLOR);
    expect(second).toHaveLength(1);
    expect(second[0].bounds?.minY).toBe(11 + 26);
    expect(second[0].bounds?.maxY).toBe(35 + 26);
  });

  it('aplica la misma pastilla amarilla (#FFFF00) a B7+, B38 y N28+ en cualquier operadora y prioriza verde menta cuando son novedad', () => {
    const env = createMockCanvasEnvironment({ measureWidthPerChar: 12 });
    const rows: BandCardRow[] = [
      { op: 'orange', color: OPERATOR_META.orange.color, text: 'N78 B7+ B7' },
      { op: 'vodafone', color: OPERATOR_META.vodafone.color, text: 'B38 B3 N28+' },
      { op: 'movistar', color: OPERATOR_META.movistar.color, text: 'N78+ N28' },
    ];
    renderBandCardSprite(rows);

    const yellowFills = findFills(env.drawOrder, BAND_N78_PLUS_BG_COLOR);
    expect(yellowFills).toHaveLength(4);
    const highlightedTexts = yellowFills.map((fill) => {
      const idx = env.drawOrder.indexOf(fill);
      const next = env.drawOrder[idx + 1];
      return next?.kind === 'fillText' ? next.text : null;
    });
    expect(highlightedTexts).toEqual(['B7+', 'B38', 'N28+', 'N78+']);

    // Prioridad de novedad (#BBF7D0) sobre amarillo (#FFFF00) en B7+, B38 y N28+
    const envNov = createMockCanvasEnvironment({ measureWidthPerChar: 12 });
    const novMask = computeAntennaRfBandMask({
      frecuencias: ['2680.00 - 2690.00', '2595.00 - 2605.00', '758.00 - 788.00'],
    });
    renderBandCardSprite([
      {
        op: 'orange',
        color: OPERATOR_META.orange.color,
        text: 'N78 B7+ B38 N28+',
        novedadMask: novMask,
      },
    ]);
    expect(findFills(envNov.drawOrder, BAND_N78_PLUS_BG_COLOR)).toHaveLength(0);
    expect(findFills(envNov.drawOrder, BAND_NOVEDAD_BG_COLOR)).toHaveLength(3);
  });
});

describe('buildSiteBandCardRows / buildSiteBandCardKey con n78PlusAntennaIds (N78+ resuelto sobre el dataset completo)', () => {
  const movN78 = makeAntenna({
    id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2899001',
    gid: '2899001',
    op: 'movistar',
    bandas: ['3500 MHz', '1800 MHz'],
  });
  const movNoN78 = makeAntenna({
    id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2899002',
    gid: '2899002',
    op: 'movistar',
    bandas: ['1800 MHz', '800 MHz'],
  });
  const orangeN78 = makeAntenna({
    id: 'ORANGE ESPAGNE, S.A.U. - 2899003',
    gid: '2899003',
    op: 'orange',
    bandas: ['3500 MHz'],
  });

  it('promociona a N78+ un emplazamiento solo-Movistar cuando su ID está en el conjunto y no lo hace sin él', () => {
    const site = { members: [movN78] };

    // Sin conjunto, con conjunto vacío o con otro ID: N78 normal
    expect(buildSiteBandCardKey(site)).toBe('bandcard:movistar:N78 B3');
    expect(buildSiteBandCardKey(site, undefined, undefined, new Set())).toBe(
      'bandcard:movistar:N78 B3',
    );
    expect(
      buildSiteBandCardKey(site, undefined, undefined, new Set(['OTRO-ID'])),
    ).toBe('bandcard:movistar:N78 B3');

    // Con el ID en el conjunto: N78+ aunque la DIGI del emplazamiento no esté entre los miembros visibles
    const ids = new Set([movN78.id]);
    const key = buildSiteBandCardKey(site, undefined, undefined, ids);
    expect(key).toBe('bandcard:movistar:N78+ B3');
    const rows = buildSiteBandCardRows(site, undefined, undefined, ids);
    expect(rows).toEqual([
      { op: 'movistar', color: OPERATOR_META.movistar.color, text: 'N78+ B3' },
    ]);
    expect(parseSiteBandCardKey(key)).toEqual(rows);

    // Ruta O(1) por bandCodeMasksById produce exactamente el mismo texto
    const masks = new Map([[movN78.id, computeAntennaRfBandMask(movN78)]]);
    expect(buildSiteBandCardKey(site, masks, undefined, ids)).toBe(
      'bandcard:movistar:N78+ B3',
    );
    expect(buildSiteBandCardKey(site, masks)).toBe('bandcard:movistar:N78 B3');
  });

  it('no promociona operadoras distintas de Movistar ni Movistar sin N78, y combina fusiones defensivas', () => {
    const ids = new Set([movN78.id, movNoN78.id, orangeN78.id]);

    // Orange en el conjunto: jamás N78+
    expect(
      buildSiteBandCardKey({ members: [orangeN78] }, undefined, undefined, ids),
    ).toBe('bandcard:orange:N78');

    // Movistar sin 3500 MHz: no se fabrica N78+
    expect(
      buildSiteBandCardKey({ members: [movNoN78] }, undefined, undefined, ids),
    ).toBe('bandcard:movistar:B3 B20');

    // Emplazamiento multioperador Movistar + Orange (sin DIGI) con Movistar en el conjunto
    expect(
      buildSiteBandCardKey(
        { members: [orangeN78, movN78] },
        undefined,
        undefined,
        new Set([movN78.id]),
      ),
    ).toBe('bandcard:movistar:N78+ B3|orange:N78');

    // Fusión defensiva de 2 miembros Movistar: basta con que uno esté en el conjunto
    expect(
      buildSiteBandCardKey(
        { members: [movNoN78, movN78] },
        undefined,
        undefined,
        new Set([movN78.id]),
      ),
    ).toBe('bandcard:movistar:N78+ B3 B20');
    expect(buildSiteBandCardKey({ members: [movNoN78, movN78] })).toBe(
      'bandcard:movistar:N78 B3 B20',
    );
  });

  it('pinta la pastilla amarilla para la clave N78+ obtenida desde el conjunto', () => {
    const env = createMockCanvasEnvironment({ measureWidthPerChar: 12 });
    const key = buildSiteBandCardKey(
      { members: [movN78] },
      undefined,
      undefined,
      new Set([movN78.id]),
    );
    renderBandCardSprite(parseSiteBandCardKey(key));
    expect(
      env.drawOrder.filter(
        (e) => e.kind === 'fill' && e.fillStyle === BAND_N78_PLUS_BG_COLOR,
      ),
    ).toHaveLength(1);
  });

  it('inyecta N78+ en la fila de DIGI en emplazamientos compartidos con Movistar N78 (con pastilla amarilla) y no cuando Movistar carece de N78', () => {
    const digiB1B3 = makeAntenna({
      id: 'DS MOBILE NETWORKS, S.L. - 2899001',
      gid: '2899001',
      op: 'digi',
      bandas: ['1800 MHz', '2100 MHz'],
      frecuencias: ['1845.10 - 1855.10', '2110.00 - 2120.00'],
    });
    const digiN258B3 = makeAntenna({
      id: 'DS MOBILE NETWORKS, S.L. - 2899009',
      gid: '2899009',
      op: 'digi',
      bandas: ['26 GHz', '1800 MHz'],
      frecuencias: ['26500.00 - 27500.00', '1845.10 - 1855.10'],
    });
    const masks = new Map<string, number>([
      [movN78.id, computeAntennaRfBandMask(movN78)],
      [movNoN78.id, computeAntennaRfBandMask(movNoN78)],
      [digiB1B3.id, computeAntennaRfBandMask(digiB1B3)],
      [digiN258B3.id, computeAntennaRfBandMask(digiN258B3)],
    ]);

    // 1) Movistar N78 + DIGI B1+B3: ambos muestran N78+ (tanto por ruta rápida de máscaras como por fallback)
    const sharedN78Site = {
      members: [movN78, digiB1B3],
      memberIds: [movN78.id, digiB1B3.id],
    };
    const keySharedFast = buildSiteBandCardKey(sharedN78Site, masks);
    const keySharedFallback = buildSiteBandCardKey(sharedN78Site);
    expect(keySharedFast).toBe('bandcard:movistar:N78+ B3|digi:N78+ B1 B3');
    expect(keySharedFallback).toBe(keySharedFast);

    // Ambas filas (Movistar y DIGI) pintan pastilla amarilla #FFFF00 detrás de N78+
    const envBoth = createMockCanvasEnvironment({ measureWidthPerChar: 12 });
    renderBandCardSprite(parseSiteBandCardKey(keySharedFast));
    const yellowBoth = envBoth.drawOrder.filter(
      (e) => e.kind === 'fill' && e.fillStyle === BAND_N78_PLUS_BG_COLOR,
    );
    expect(yellowBoth).toHaveLength(2);
    const yellowTexts = yellowBoth.map((fill) => {
      const idx = envBoth.drawOrder.indexOf(fill);
      const next = envBoth.drawOrder[idx + 1];
      return next?.kind === 'fillText' ? [next.text, next.fillStyle] : null;
    });
    expect(yellowTexts).toEqual([
      ['N78+', OPERATOR_META.movistar.color],
      ['N78+', OPERATOR_META.digi.color],
    ]);

    // 2) Movistar SIN N78 + DIGI B1+B3: DIGI conserva B1 B3 sin N78+ y 0 pastillas amarillas
    const sharedNoN78Site = {
      members: [movNoN78, digiB1B3],
      memberIds: [movNoN78.id, digiB1B3.id],
    };
    expect(buildSiteBandCardKey(sharedNoN78Site, masks)).toBe(
      'bandcard:movistar:B3 B20|digi:B1 B3',
    );
    expect(buildSiteBandCardKey(sharedNoN78Site)).toBe(
      'bandcard:movistar:B3 B20|digi:B1 B3',
    );
    const envNoN78 = createMockCanvasEnvironment({ measureWidthPerChar: 12 });
    renderBandCardSprite(
      parseSiteBandCardKey(buildSiteBandCardKey(sharedNoN78Site, masks)),
    );
    expect(
      envNoN78.drawOrder.filter(
        (e) => e.kind === 'fill' && e.fillStyle === BAND_N78_PLUS_BG_COLOR,
      ),
    ).toHaveLength(0);

    // 3) Vista filtrada solo DIGI con n78PlusAntennaIds: mantiene N78+ (amarillo) aunque Movistar esté oculta
    const digiOnlySite = { members: [digiB1B3], memberIds: [digiB1B3.id] };
    const digiN78Ids = new Set([digiB1B3.id, digiN258B3.id]);
    expect(buildSiteBandCardKey(digiOnlySite, masks)).toBe('bandcard:digi:B1 B3');
    expect(buildSiteBandCardKey(digiOnlySite, masks, undefined, digiN78Ids)).toBe(
      'bandcard:digi:N78+ B1 B3',
    );
    expect(
      buildSiteBandCardKey(digiOnlySite, undefined, undefined, digiN78Ids),
    ).toBe('bandcard:digi:N78+ B1 B3');

    const envDigiOnly = createMockCanvasEnvironment({ measureWidthPerChar: 12 });
    renderBandCardSprite(
      parseSiteBandCardKey(
        buildSiteBandCardKey(digiOnlySite, masks, undefined, digiN78Ids),
      ),
    );
    const yellowDigiOnly = envDigiOnly.drawOrder.filter(
      (e) => e.kind === 'fill' && e.fillStyle === BAND_N78_PLUS_BG_COLOR,
    );
    expect(yellowDigiOnly).toHaveLength(1);
    const digiPillIdx = envDigiOnly.drawOrder.indexOf(yellowDigiOnly[0]);
    expect(envDigiOnly.drawOrder[digiPillIdx + 1]).toMatchObject({
      kind: 'fillText',
      text: 'N78+',
      fillStyle: OPERATOR_META.digi.color,
    });

    // Orden canónico con N258: N258 precede a N78+ inyectada en ambas rutas
    expect(
      buildSiteBandCardKey(
        { members: [digiN258B3], memberIds: [digiN258B3.id] },
        masks,
        undefined,
        digiN78Ids,
      ),
    ).toBe('bandcard:digi:N258 N78+ B3');
    expect(
      buildSiteBandCardKey(
        { members: [digiN258B3], memberIds: [digiN258B3.id] },
        undefined,
        undefined,
        digiN78Ids,
      ),
    ).toBe('bandcard:digi:N258 N78+ B3');

    // 4) Novedad en B3 de DIGI (sin N78 propia): B3 verde menta y N78+ inyectada siempre amarilla (jamás verde aunque llegase bit N78)
    const b3AndSpuriousN78Nov = computeAntennaRfBandMask({
      bandas: ['1800 MHz', '3500 MHz'],
    });
    const novMap = new Map([[digiB1B3.id, b3AndSpuriousN78Nov]]);
    const keyDigiNovFast = buildSiteBandCardKey(
      digiOnlySite,
      masks,
      novMap,
      digiN78Ids,
    );
    const keyDigiNovFallback = buildSiteBandCardKey(
      digiOnlySite,
      undefined,
      novMap,
      digiN78Ids,
    );
    expect(keyDigiNovFast).toBe('bandcard:digi:N78+ B1 B3~10');
    expect(keyDigiNovFallback).toBe(keyDigiNovFast);
    const envDigiNov = createMockCanvasEnvironment({ measureWidthPerChar: 12 });
    renderBandCardSprite(parseSiteBandCardKey(keyDigiNovFast));
    expect(
      envDigiNov.drawOrder.filter(
        (e) => e.kind === 'fill' && e.fillStyle === BAND_NOVEDAD_BG_COLOR,
      ),
    ).toHaveLength(1);
    expect(
      envDigiNov.drawOrder.filter(
        (e) => e.kind === 'fill' && e.fillStyle === BAND_N78_PLUS_BG_COLOR,
      ),
    ).toHaveLength(1);

    // 5) Rama hasDuplicateOp con 2 miembros DIGI + Movistar N78 y solo 2 miembros DIGI con n78PlusAntennaIds
    const digiPartB1 = makeAntenna({
      id: 'DIGI-DUP-B1',
      gid: 'DIGI-DUP-B1',
      op: 'digi',
      bandas: ['2100 MHz'],
    });
    const digiPartB3 = makeAntenna({
      id: 'DIGI-DUP-B3',
      gid: 'DIGI-DUP-B3',
      op: 'digi',
      bandas: ['1800 MHz'],
    });
    const digiEmptyDup1 = makeAntenna({
      id: 'DIGI-DUP-E1',
      gid: 'DIGI-DUP-E1',
      op: 'digi',
      bandas: [],
    });
    const digiEmptyDup2 = makeAntenna({
      id: 'DIGI-DUP-E2',
      gid: 'DIGI-DUP-E2',
      op: 'digi',
      bandas: [],
    });
    expect(
      buildSiteBandCardKey({ members: [movN78, digiPartB1, digiPartB3] }),
    ).toBe('bandcard:movistar:N78+ B3|digi:N78+ B1 B3');
    expect(
      buildSiteBandCardKey(
        { members: [digiPartB1, digiPartB3] },
        undefined,
        undefined,
        new Set([digiPartB1.id]),
      ),
    ).toBe('bandcard:digi:N78+ B1 B3');
    expect(
      buildSiteBandCardKey({ members: [movN78, digiEmptyDup1, digiEmptyDup2] }),
    ).toBe('bandcard:movistar:N78+ B3|digi:N78+');
  });
});

describe('bandCard — borde verde fosforito para antenas totalmente nuevas', () => {
  afterEach(() => {
    clearBandCardSpriteCache();
    vi.unstubAllGlobals();
  });

  it('genera claves distintas para normal/micro en variantes default, new-light y new-dark y mantiene pastillas verdes', () => {
    const movNew = makeAntenna({
      id: 'MOV-NEW',
      gid: 'MOV-NEW',
      op: 'movistar',
      bandas: ['3500 MHz', '1800 MHz'],
    });
    const masks = new Map<string, number>([
      [movNew.id, computeAntennaRfBandMask(movNew)],
    ]);
    const novMasks = new Map<string, number>([
      [movNew.id, computeAntennaRfBandMask(movNew)],
    ]);

    expect(NEW_ANTENNA_BORDER_COLOR_LIGHT).toBe('#16C60C');
    expect(NEW_ANTENNA_BORDER_COLOR_DARK).toBe('#39FF14');
    expect(NEW_BAND_CARD_BORDER_WIDTH_PX).toBe(3.0);

    const normalDefault = buildSiteBandCardKey({ members: [movNew] }, masks, novMasks);
    const normalLight = buildSiteBandCardKey(
      { members: [movNew] },
      masks,
      novMasks,
      undefined,
      'new-light',
    );
    const normalDark = buildSiteBandCardKey(
      { members: [movNew] },
      masks,
      novMasks,
      undefined,
      'new-dark',
    );
    const microDefault = buildSiteBandCardKey(
      { members: [movNew], isMicro: true },
      masks,
      novMasks,
    );
    const microLight = buildSiteBandCardKey(
      { members: [movNew], isMicro: true },
      masks,
      novMasks,
      undefined,
      'new-light',
    );
    const microDark = buildSiteBandCardKey(
      { members: [movNew], isMicro: true },
      masks,
      novMasks,
      undefined,
      'new-dark',
    );

    expect(normalDefault.startsWith(BAND_CARD_KEY_PREFIX)).toBe(true);
    expect(normalLight.startsWith(BAND_CARD_NEW_LIGHT_KEY_PREFIX)).toBe(true);
    expect(normalDark.startsWith(BAND_CARD_NEW_DARK_KEY_PREFIX)).toBe(true);
    expect(microDefault.startsWith(BAND_CARD_MICRO_KEY_PREFIX)).toBe(true);
    expect(microLight.startsWith(BAND_CARD_MICRO_NEW_LIGHT_KEY_PREFIX)).toBe(true);
    expect(microDark.startsWith(BAND_CARD_MICRO_NEW_DARK_KEY_PREFIX)).toBe(true);

    for (const k of [normalLight, normalDark, microLight, microDark]) {
      expect(isBandCardKey(k)).toBe(true);
      expect(parseSiteBandCardKey(k)).toEqual(parseSiteBandCardKey(normalDefault));
    }

    const env = createMockCanvasEnvironment();

    getOrCreateBandCardSprite(normalLight);
    getOrCreateBandCardSprite(normalDark);
    getOrCreateBandCardSprite(microLight);
    getOrCreateBandCardSprite(microDark);

    expect(env.strokes).toEqual([
      {
        strokeStyle: NEW_ANTENNA_BORDER_COLOR_LIGHT,
        lineWidth: NEW_BAND_CARD_BORDER_WIDTH_PX,
        shadowBlur: 0,
      },
      {
        strokeStyle: NEW_ANTENNA_BORDER_COLOR_DARK,
        lineWidth: NEW_BAND_CARD_BORDER_WIDTH_PX,
        shadowBlur: 0,
      },
      {
        strokeStyle: NEW_ANTENNA_BORDER_COLOR_LIGHT,
        lineWidth: MICRO_BAND_CARD_BORDER_WIDTH_PX,
        shadowBlur: 0,
      },
      {
        strokeStyle: NEW_ANTENNA_BORDER_COLOR_DARK,
        lineWidth: MICRO_BAND_CARD_BORDER_WIDTH_PX,
        shadowBlur: 0,
      },
    ]);
    expect(env.fills.some((f) => f.fillStyle === BAND_NOVEDAD_BG_COLOR)).toBe(true);
  });
});

describe('bandCard — pastillas grises para bandas declaradas tras el año final (futureMask)', () => {
  afterEach(() => {
    clearBandCardSpriteCache();
    vi.unstubAllGlobals();
  });

  it('expone BAND_FUTURE_YEAR_BG_COLOR = #D1D5DB y serializa/parsea ~, ^, ~hex^hex y ^hex~hex', () => {
    expect(BAND_FUTURE_YEAR_BG_COLOR).toBe('#D1D5DB');

    const mov = makeAntenna({
      id: 'MOV-FUT-KEY',
      gid: 'MOV-FUT-KEY',
      op: 'movistar',
      bandas: ['3500 MHz', '1800 MHz', '800 MHz'],
    });
    const b3Mask = computeAntennaRfBandMask({ bandas: ['1800 MHz'] });
    const n78Mask = computeAntennaRfBandMask({ bandas: ['3500 MHz'] });
    const b20Mask = computeAntennaRfBandMask({ bandas: ['800 MHz'] });
    const bandMasks = new Map([[mov.id, b3Mask | n78Mask | b20Mask]]);

    // Solo novedad (~)
    const novOnlyKey = buildSiteBandCardKey(
      { members: [mov] },
      bandMasks,
      new Map([[mov.id, n78Mask]]),
    );
    expect(novOnlyKey).toBe(
      `bandcard:movistar:N78 B3 B20~${n78Mask.toString(16)}`,
    );
    expect(parseSiteBandCardKey(novOnlyKey)).toEqual([
      {
        op: 'movistar',
        color: OPERATOR_META.movistar.color,
        text: 'N78 B3 B20',
        novedadMask: n78Mask,
      },
    ]);

    // Solo futureMask (^)
    const futOnlyKey = buildSiteBandCardKey(
      { members: [mov] },
      bandMasks,
      undefined,
      undefined,
      'default',
      new Map([[mov.id, b20Mask]]),
    );
    expect(futOnlyKey).toBe(
      `bandcard:movistar:N78 B3 B20^${b20Mask.toString(16)}`,
    );
    expect(parseSiteBandCardKey(futOnlyKey)).toEqual([
      {
        op: 'movistar',
        color: OPERATOR_META.movistar.color,
        text: 'N78 B3 B20',
        futureMask: b20Mask,
      },
    ]);

    // Ambas máscaras (~hex^hex)
    const bothKey = buildSiteBandCardKey(
      { members: [mov] },
      bandMasks,
      new Map([[mov.id, n78Mask]]),
      undefined,
      'default',
      new Map([[mov.id, b20Mask]]),
    );
    expect(bothKey).toBe(
      `bandcard:movistar:N78 B3 B20~${n78Mask.toString(16)}^${b20Mask.toString(16)}`,
    );
    const parsedBoth = parseSiteBandCardKey(bothKey);
    expect(parsedBoth).toEqual([
      {
        op: 'movistar',
        color: OPERATOR_META.movistar.color,
        text: 'N78 B3 B20',
        novedadMask: n78Mask,
        futureMask: b20Mask,
      },
    ]);

    // Tolerancia del parser para orden invertido (^hex~hex)
    const reversedKey = `bandcard:movistar:N78 B3 B20^${b20Mask.toString(16)}~${n78Mask.toString(16)}`;
    expect(parseSiteBandCardKey(reversedKey)).toEqual(parsedBoth);
  });

  it('aplica prioridad de resaltado verde (#BBF7D0) > gris (#D1D5DB) > amarillo (#FFFF00) incluyendo N28+, B7+, B38 y Movistar N78+', () => {
    const n78Mask = computeAntennaRfBandMask({ frecuencias: ['3460.00 - 3600.00'] });
    const b7PlusMask = computeAntennaRfBandMask({ frecuencias: ['2680.00 - 2690.00'] });
    const b38Mask = computeAntennaRfBandMask({ frecuencias: ['2575.00 - 2595.00'] });
    const n28PlusMask = computeAntennaRfBandMask({ frecuencias: ['758.00 - 788.00'] });
    const b3Mask = computeAntennaRfBandMask({ frecuencias: ['1805.00 - 1825.00'] });

    const mov = makeAntenna({
      id: 'MOV-PRIO',
      gid: 'MOV-PRIO',
      op: 'movistar',
      frecuencias: [
        '3460.00 - 3600.00', // N78+
        '2680.00 - 2690.00', // B7+
        '2575.00 - 2595.00', // B38
        '1805.00 - 1825.00', // B3
        '758.00 - 788.00', // N28+
      ],
    });
    const bandMasks = new Map([
      [mov.id, n78Mask | b7PlusMask | b38Mask | b3Mask | n28PlusMask],
    ]);

    // Todas las bandas amarillas especiales declaradas tras end -> deben pintarse en gris, NO amarillo
    const allSpecialFutureKey = buildSiteBandCardKey(
      { members: [mov] },
      bandMasks,
      undefined,
      new Set([mov.id]),
      'default',
      new Map([[mov.id, n78Mask | b7PlusMask | b38Mask | n28PlusMask]]),
    );
    expect(parseSiteBandCardKey(allSpecialFutureKey)[0].text).toBe(
      'N78+ B7+ B38 B3 N28+',
    );

    const collectTokenPillColors = (key: string) => {
      const env = createMockCanvasEnvironment({ measureWidthPerChar: 12 });
      renderBandCardSprite(parseSiteBandCardKey(key));
      const pillColors = new Map<string, string>();
      for (let i = 0; i < env.drawOrder.length - 1; i++) {
        const entry = env.drawOrder[i];
        const next = env.drawOrder[i + 1];
        if (
          entry.kind === 'fill' &&
          next.kind === 'fillText' &&
          (entry.fillStyle === BAND_NOVEDAD_BG_COLOR ||
            entry.fillStyle === BAND_FUTURE_YEAR_BG_COLOR ||
            entry.fillStyle === BAND_N78_PLUS_BG_COLOR)
        ) {
          pillColors.set(next.text, entry.fillStyle);
        }
      }
      return pillColors;
    };

    const futureColors = collectTokenPillColors(allSpecialFutureKey);
    expect(futureColors.get('N78+')).toBe(BAND_FUTURE_YEAR_BG_COLOR);
    expect(futureColors.get('B7+')).toBe(BAND_FUTURE_YEAR_BG_COLOR);
    expect(futureColors.get('B38')).toBe(BAND_FUTURE_YEAR_BG_COLOR);
    expect(futureColors.get('N28+')).toBe(BAND_FUTURE_YEAR_BG_COLOR);
    expect(futureColors.has('B3')).toBe(false);

    // Verde > gris > amarillo: N78+ en novedad Y futura -> verde; B7+ y B38 futuras -> gris; N28+ ni nov ni futura -> amarillo
    const mixedKey = buildSiteBandCardKey(
      { members: [mov] },
      bandMasks,
      new Map([[mov.id, n78Mask]]),
      new Set([mov.id]),
      'default',
      new Map([[mov.id, n78Mask | b7PlusMask | b38Mask]]),
    );
    const mixedColors = collectTokenPillColors(mixedKey);
    expect(mixedColors.get('N78+')).toBe(BAND_NOVEDAD_BG_COLOR);
    expect(mixedColors.get('B7+')).toBe(BAND_FUTURE_YEAR_BG_COLOR);
    expect(mixedColors.get('B38')).toBe(BAND_FUTURE_YEAR_BG_COLOR);
    expect(mixedColors.get('N28+')).toBe(BAND_N78_PLUS_BG_COLOR);
    expect(mixedColors.has('B3')).toBe(false);
  });

  it('en fusión hasDuplicateOp no pinta gris una banda presente sin futureMask en otro miembro de la misma operadora', () => {
    const memberA = makeAntenna({
      id: 'MOV-DUP-A',
      gid: 'MOV-DUP-A',
      op: 'movistar',
      bandas: ['1800 MHz'], // B3 no futura
    });
    const memberB = makeAntenna({
      id: 'MOV-DUP-B',
      gid: 'MOV-DUP-B',
      op: 'movistar',
      bandas: ['1800 MHz', '3500 MHz'], // B3 y N78 ambas futuras en B
    });
    const b3Mask = computeAntennaRfBandMask({ bandas: ['1800 MHz'] });
    const n78Mask = computeAntennaRfBandMask({ bandas: ['3500 MHz'] });
    const bandMasks = new Map([
      [memberA.id, b3Mask],
      [memberB.id, b3Mask | n78Mask],
    ]);
    const futureMasks = new Map([[memberB.id, b3Mask | n78Mask]]);

    const rowsFast = buildSiteBandCardRows(
      { members: [memberA, memberB] },
      bandMasks,
      undefined,
      undefined,
      futureMasks,
    );
    const rowsFallback = buildSiteBandCardRows(
      { members: [memberA, memberB] },
      undefined,
      undefined,
      undefined,
      futureMasks,
    );
    expect(rowsFast).toEqual([
      {
        op: 'movistar',
        color: OPERATOR_META.movistar.color,
        text: 'N78 B3',
        futureMask: n78Mask,
      },
    ]);
    expect(rowsFallback).toEqual(rowsFast);

    const env = createMockCanvasEnvironment({ measureWidthPerChar: 12 });
    renderBandCardSprite(rowsFast);
    const grayFills = env.drawOrder.filter(
      (e) => e.kind === 'fill' && e.fillStyle === BAND_FUTURE_YEAR_BG_COLOR,
    );
    expect(grayFills).toHaveLength(1);
    const grayIdx = env.drawOrder.indexOf(grayFills[0]);
    expect(env.drawOrder[grayIdx + 1]).toMatchObject({
      kind: 'fillText',
      text: 'N78',
    });
  });
});
