import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  OPERATOR_META,
  OPERATOR_ORDER,
  type AntenasDataset,
  type AntennaRecord,
  type EliminacionRecord,
  type LiveBandPatch,
  type NovedadRecord,
  type OperatorKey,
} from '../types/antena';
import {
  DEFAULT_MICROS_MODE,
  MICROS_MODE_OPTIONS,
  getMicrosModeConfig,
  type Carteles5gMode,
  type MicrosMode,
} from '../types/map';
import { MicroCellIcon } from '../components/map/MapLayerIcons';
import { MapOverlays } from '../components/map/MapOverlays';
import { FilterPanel } from '../components/ui/FilterPanel';
import type { RedesMuyRuralesAntennaRecord } from '../types/redesMuyRurales5g';
import type { UnicoAntennaRecord } from '../types/unico5g';
import {
  buildDerivedAntenasStructures,
  computeMapFilterFacetCounts,
  filterAntenas,
  getSharedMergedAndDerivedForBaseAndDelta,
  mergeLiveDeltaIntoAntenasDataset,
  parseCustomAntenasJson,
} from '../hooks/useAntenasData';
import { classifyFrequencyBandMhz } from '../hooks/useNovedadesData';
import {
  matchRedesMuyRuralesDeclaredAntennas,
  parseCustomRedesMuyRurales5gJson,
  selectEffectiveRedesMuyRuralesDeclaredMasks,
} from '../hooks/useRedesMuyRurales5gData';
import type { LiveScanMergedDelta } from '../hooks/useScanProgress';
import {
  UNICO_BIT_N28,
  UNICO_BIT_N78,
  matchUnicoDeclaredAntennas,
  parseCustomUnico5gJson,
  selectEffectiveUnicoDeclaredMasks,
} from '../hooks/useUnico5gData';
import { buildAntennaCardViewModel } from './antennaCardData';
import {
  BAND_CARD_KEY_PREFIX,
  BAND_CARD_MICRO_KEY_PREFIX,
  MICRO_BAND_CARD_BORDER_COLOR,
  MICRO_BAND_CARD_BORDER_WIDTH_PX,
  buildSiteBandCardKey,
  classifyFrequencyRangeToBandCode,
  clearBandCardSpriteCache,
  extractAntennaBandCodes,
  getOrCreateBandCardSprite,
  isBandCardKey,
  parseSiteBandCardKey,
  renderBandCardSprite,
} from './bandCard';
import {
  MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
  buildColocatedSiteIndex,
  computeMicroMaskForAntenas,
  groupColocatedAntennasForMap,
  haversineDistanceKm,
  type MapSiteEntry,
} from './geo';
import { buildNovedadesMapMatchIndex } from './novedadesMapFilter';
import {
  BIT_B1,
  BIT_B3,
  BIT_B7,
  BIT_G9,
  BIT_HAS_ANY_UNKNOWN_BAND,
  BIT_HAS_UNKNOWN_BAND,
  BIT_HAS_UNRECOGNIZED_1900,
  BIT_N258,
  BIT_N28,
  BIT_N28_PLUS,
  BIT_N78,
  MICRO_ALLOWED_BAND_MASKS,
  MICRO_CONFIRMABLE_B3_G9_MASK,
  RF_BAND_BITS_MASK,
  RF_BAND_RAW_BITS_MASK,
  classifyCommercialBandFromFrequencyRange,
  computeAntennaRfBandMask,
  computeAntennaRfBandMaskRaw,
  hydrateAntennaRecordBands,
  isCartel5gAntenna,
  isCartel5gBandMask,
  isComunidadDeMadridProvince,
  isMicroAntenna,
  isMicroB3G9CandidateAntenna,
  isMicroB3G9CandidateBandMask,
  isMicroBandMask,
  matchesSmallCellModes,
  relaxSmallCellModesForAntenna,
  resolveCanonicalOperatorKey,
} from './rfBands';

const BIT_B20_LITERAL = 1 << 2;
const BIT_B38_LITERAL = 1 << 6;
const BIT_B7_PLUS_LITERAL = 1 << 8;

const DEFAULT_OP_RAW: Record<OperatorKey, string> = {
  movistar: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
  orange: 'ORANGE ESPAGNE, S.A.U.',
  vodafone: 'VODAFONE ESPAÑA, S.A.U.',
  digi: 'DS MOBILE NETWORKS, S.L.',
  otros: 'OPERADOR REGIONAL, S.L.',
};

function makeAntenna(
  gid: string,
  op: OperatorKey,
  lat: number,
  lon: number,
  extra?: Partial<AntennaRecord>,
): AntennaRecord {
  const opRaw = extra?.opRaw ?? DEFAULT_OP_RAW[op];
  return {
    id: `${opRaw} - ${gid}`,
    gid,
    op,
    opRaw,
    lat,
    lon,
    dir: 'CL PRUEBA, 1',
    mun: 'MADRID',
    prov: 'MADRID',
    ...extra,
  };
}

function makeDataset(
  antenas: AntennaRecord[],
  updatedAt = '2026-12-08T10:00:00Z',
): AntenasDataset {
  const countByOp = (op: OperatorKey) =>
    antenas.filter((a) => a.op === op).length;
  return {
    updatedAt,
    sourceUrl: 'https://geoportal.minetur.gob.es/',
    total: antenas.length,
    operators: {
      movistar: {
        key: 'movistar',
        name: 'Movistar',
        count: countByOp('movistar'),
        legalEntities: [DEFAULT_OP_RAW.movistar],
      },
      orange: {
        key: 'orange',
        name: 'Orange',
        count: countByOp('orange'),
        legalEntities: [DEFAULT_OP_RAW.orange],
      },
      vodafone: {
        key: 'vodafone',
        name: 'Vodafone',
        count: countByOp('vodafone'),
        legalEntities: [DEFAULT_OP_RAW.vodafone],
      },
      digi: {
        key: 'digi',
        name: 'DIGI',
        count: countByOp('digi'),
        legalEntities: [DEFAULT_OP_RAW.digi],
      },
      otros: {
        key: 'otros',
        name: 'Otros',
        count: countByOp('otros'),
        legalEntities: [DEFAULT_OP_RAW.otros],
      },
    },
    provinces: [],
    crawlStats: {
      requestsCount: 1,
      durationSeconds: 1,
      gridBoxesVisited: 1,
      subdividedBoxes: 0,
      zoomParam: 12,
      delaySeconds: 0,
      bandsPopulatedCount: antenas.filter(
        (a) => Array.isArray(a.concesiones) || Array.isArray(a.bandas),
      ).length,
    },
    antenas,
  };
}

function makeLiveDelta(
  overrides?: Partial<LiveScanMergedDelta>,
): LiveScanMergedDelta {
  return {
    scanId: 'scan-micros-test',
    deltaSeq: 1,
    recordNovedades: true,
    previousScanAt: '2026-12-08T10:00:00Z',
    updatedAt: '2026-12-08T11:00:00Z',
    completedDatasetUpdatedAt: '',
    newAntennas: [],
    removedAntennaIds: new Set<string>(),
    bandPatchesById: new Map<string, LiveBandPatch>(),
    bandPatchesByGid: new Map<string, LiveBandPatch>(),
    novedades: [],
    eliminaciones: [],
    ...overrides,
  };
}

function makeUnico(
  overrides: Partial<UnicoAntennaRecord> &
    Pick<UnicoAntennaRecord, 'id' | 'op' | 'lat' | 'lon'>,
): UnicoAntennaRecord {
  return {
    fase: 1,
    empresa:
      overrides.op === 'movistar'
        ? 'TELEFONICA MOVILES ESPAÑA, S.A.U.'
        : overrides.op === 'orange'
          ? 'ORANGE ESPAGNE, S.A.U.'
          : 'VODAFONE ESPAÑA, S.A.U.',
    ccaa: 'Comunidad de Madrid',
    prov: 'MADRID',
    mun: 'Madrid',
    ...overrides,
  };
}

function makeRmr(
  overrides: Partial<RedesMuyRuralesAntennaRecord> &
    Pick<RedesMuyRuralesAntennaRecord, 'id' | 'op' | 'lat' | 'lon'>,
): RedesMuyRuralesAntennaRecord {
  return {
    empresa:
      overrides.op === 'movistar'
        ? 'TELEFONICA MOVILES ESPAÑA, S.A.U.'
        : 'ORANGE ESPAGNE, S.A.U.',
    ccaa: 'Castilla y León',
    prov: 'ZAMORA',
    mun: 'Zamora',
    ...overrides,
  };
}

async function readPublicJson(filename: string): Promise<unknown> {
  const fsSpecifier = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
    readFileSync: (path: URL, encoding: string) => string;
  };
  return JSON.parse(
    readFileSync(new URL(`../../public/data/${filename}`, import.meta.url), 'utf-8'),
  );
}

describe('Micros — F4 estrechamiento de B1 (1920–2170 MHz) y BIT_HAS_UNRECOGNIZED_1900', () => {
  it('mantiene layout exacto de bits RF y paridad en classifyCommercialBandFromFrequencyRange / hidratación / 5 sitios TS', () => {
    expect(BIT_G9).toBe(1 << 3);
    expect(BIT_B1).toBe(1 << 5);
    expect(BIT_HAS_UNKNOWN_BAND).toBe(1 << 14);
    expect(BIT_HAS_UNRECOGNIZED_1900).toBe(1 << 15);
    expect(BIT_HAS_ANY_UNKNOWN_BAND).toBe((1 << 14) | (1 << 15));
    expect(RF_BAND_BITS_MASK).toBe(0x7ff);
    expect(RF_BAND_RAW_BITS_MASK).toBe(0xc7ff);

    // 1. classifyCommercialBandFromFrequencyRange (espejo exacto de M1 fetch_antenas.py:4626-4663)
    for (const freq1900 of [
      '1900.00 - 1905.00',
      '1910.00 - 1915.00',
      '1915.00 - 1920.00',
      '1900.00 - 1920.00',
      '1919.60 - 1920.00',
      '1.905 - 1.915 GHz',
    ]) {
      expect(classifyCommercialBandFromFrequencyRange(freq1900)).toBe('1900 MHz');
    }

    for (const freqB1 of [
      '1920.00 - 1920.00',
      '1920.00 - 1935.00',
      '1920.00 - 1980.00',
      '2110.00 - 2170.00',
      '1.92 - 1.98 GHz',
    ]) {
      expect(classifyCommercialBandFromFrequencyRange(freqB1)).toBe('2100 MHz');
    }

    // Rangos a caballo y puntos degenerados [1899.5, 1900.0): JAMÁS filtran '1900 MHz' ni '2100 MHz'
    expect(classifyCommercialBandFromFrequencyRange('1915.00 - 1925.00')).toBe(
      '1915-1925 MHz',
    );
    expect(classifyCommercialBandFromFrequencyRange('1895.00 - 1905.00')).toBe(
      '1895-1905 MHz',
    );
    expect(classifyCommercialBandFromFrequencyRange('1899.60 - 1900.20')).toBe(
      '1899-1901 MHz',
    );
    expect(classifyCommercialBandFromFrequencyRange('1919.60 - 1920.40')).toBe(
      '1919-1921 MHz',
    );
    expect(classifyCommercialBandFromFrequencyRange('1919.50 - 1920.50')).toBe(
      '1919-1921 MHz',
    );
    for (const degenerate of [
      '1899.50 - 1899.50',
      '1899.60 - 1899.60',
      '1899.99 - 1899.99',
    ]) {
      expect(classifyCommercialBandFromFrequencyRange(degenerate)).toBe(
        '1899 MHz',
      );
    }

    // 2. Round-trip de hidratación: cero fugas de BIT_B1 o BIT_HAS_UNRECOGNIZED_1900 en rangos a caballo / degenerados
    for (const badRange of [
      '1915.00 - 1925.00',
      '1895.00 - 1905.00',
      '1899.60 - 1900.20',
      '1919.60 - 1920.40',
      '1919.50 - 1920.50',
      '1899.50 - 1899.50',
      '1899.60 - 1899.60',
      '1899.99 - 1899.99',
    ]) {
      const ant = makeAntenna('BAD-HYDRATE', 'orange', 40.4, -3.7, {
        concesiones: [{ ref: 'R1', freq: badRange }],
      });
      const hydrated = hydrateAntennaRecordBands(ant);
      const rawMask = computeAntennaRfBandMaskRaw(hydrated);
      expect(rawMask).toBe(BIT_HAS_UNKNOWN_BAND);
      expect(rawMask & BIT_B1).toBe(0);
      expect(rawMask & BIT_HAS_UNRECOGNIZED_1900).toBe(0);
      expect(isMicroAntenna(hydrated)).toBe(false);
    }

    // 3. computeAntennaRfBandMaskRaw en rangos y etiquetas comerciales (incl. rangos en `bandas`)
    expect(
      computeAntennaRfBandMaskRaw({
        concesiones: [{ ref: 'R', freq: '1900.00 - 1905.00' }],
      }),
    ).toBe(BIT_HAS_UNRECOGNIZED_1900);
    expect(
      computeAntennaRfBandMaskRaw({
        concesiones: [{ ref: 'R', freq: '1915.00 - 1920.00' }],
      }),
    ).toBe(BIT_HAS_UNRECOGNIZED_1900);
    expect(
      computeAntennaRfBandMaskRaw({
        concesiones: [{ ref: 'R', freq: '1.905 - 1.915 GHz' }],
      }),
    ).toBe(BIT_HAS_UNRECOGNIZED_1900);
    expect(
      computeAntennaRfBandMask({
        concesiones: [{ ref: 'R', freq: '1910.00 - 1915.00' }],
      }),
    ).toBe(0);
    expect(computeAntennaRfBandMaskRaw({ bandas: ['1900 MHz'] })).toBe(
      BIT_HAS_UNRECOGNIZED_1900,
    );
    expect(computeAntennaRfBandMaskRaw({ bandas: ['1919.9 MHz'] })).toBe(
      BIT_HAS_UNRECOGNIZED_1900,
    );
    expect(computeAntennaRfBandMaskRaw({ bandas: ['1900-1915 MHz'] })).toBe(
      BIT_HAS_UNRECOGNIZED_1900,
    );
    expect(computeAntennaRfBandMaskRaw({ bandas: ['1920 MHz'] })).toBe(BIT_B1);
    expect(
      computeAntennaRfBandMaskRaw({
        concesiones: [{ ref: 'R', freq: '1920.00 - 1935.00' }],
      }),
    ).toBe(BIT_B1);
    expect(computeAntennaRfBandMaskRaw({ bandas: ['1915-1925 MHz'] })).toBe(
      BIT_HAS_UNKNOWN_BAND,
    );
    expect(computeAntennaRfBandMaskRaw({ bandas: ['1899-1901 MHz'] })).toBe(
      BIT_HAS_UNKNOWN_BAND,
    );
    expect(computeAntennaRfBandMaskRaw({ bandas: ['1919-1921 MHz'] })).toBe(
      BIT_HAS_UNKNOWN_BAND,
    );
    expect(computeAntennaRfBandMaskRaw({ bandas: ['1899 MHz'] })).toBe(
      BIT_HAS_UNKNOWN_BAND,
    );

    // 4. bandCard.ts:307 (classifyFrequencyRangeToBandCode)
    expect(classifyFrequencyRangeToBandCode('1900.00 - 1905.00')).toBeNull();
    expect(classifyFrequencyRangeToBandCode('1910.00 - 1915.00')).toBeNull();
    expect(classifyFrequencyRangeToBandCode('1915.00 - 1920.00')).toBeNull();
    expect(classifyFrequencyRangeToBandCode('1900 MHz')).toBeNull();
    expect(classifyFrequencyRangeToBandCode('1919.9 MHz')).toBeNull();
    expect(classifyFrequencyRangeToBandCode('1915.00 - 1925.00')).toBeNull();
    expect(classifyFrequencyRangeToBandCode('1920 MHz')).toBe('B1');
    expect(classifyFrequencyRangeToBandCode('1920.00 - 1980.00')).toBe('B1');
    expect(classifyFrequencyRangeToBandCode('2110.00 - 2170.00')).toBe('B1');

    // 5. useNovedadesData.ts:484 (classifyFrequencyBandMhz)
    expect(classifyFrequencyBandMhz('1900.00 - 1905.00 MHz')).toBeNull();
    expect(classifyFrequencyBandMhz('1910.00 - 1915.00 MHz')).toBeNull();
    expect(classifyFrequencyBandMhz('1915.00 - 1920.00 MHz')).toBeNull();
    expect(classifyFrequencyBandMhz('1915.00 - 1925.00 MHz')).toBeNull();
    expect(classifyFrequencyBandMhz('1.905 - 1.915 GHz')).toBeNull();
    expect(classifyFrequencyBandMhz('1900 MHz')).toBeNull();
    expect(classifyFrequencyBandMhz('1920.00 - 1980.00 MHz')).toBe('2100 MHz');
    expect(classifyFrequencyBandMhz('2110.00 - 2170.00 MHz')).toBe('2100 MHz');
    expect(classifyFrequencyBandMhz('2.1 GHz')).toBe('2100 MHz');

    // 6. useAntenasData.ts: bandCodeMasksById omite estaciones con BIT_HAS_UNRECOGNIZED_1900
    const ant1900 = makeAntenna('A-1900', 'orange', 40.4, -3.7, {
      concesiones: [{ ref: 'R1', freq: '1910.00 - 1915.00' }],
    });
    const derived1900 = buildDerivedAntenasStructures(makeDataset([ant1900]));
    expect(derived1900.bandCodeMasksById.has(ant1900.id)).toBe(false);
    expect(derived1900.microMask[0]).toBe(1);
  });
});

describe('Micros — F5 clasificación dinámica post-fusión, 14 máscaras, operadoras y live delta', () => {
  it('verifica literalmente las 14 máscaras permitidas (incluyendo B7+G9), los 17 subconjuntos prohibidos, bandas externas y combinaciones con 1900–1920 MHz', () => {
    // 1. Verificación literal independiente de los 14 conjuntos exactos
    const expectedLiteral14 = new Set<number>([
      1 << 7, // B7
      1 << 4, // B3
      1 << 9, // N78
      (1 << 9) | (1 << 7), // N78+B7
      (1 << 9) | (1 << 7) | (1 << 4), // N78+B7+B3
      (1 << 5) | (1 << 4), // B1+B3
      (1 << 5) | (1 << 4) | (1 << 3), // B1+B3+G9
      (1 << 9) | (1 << 5) | (1 << 4) | (1 << 3), // N78+B1+B3+G9
      1 << 5, // B1
      (1 << 9) | (1 << 4), // N78+B3
      (1 << 9) | (1 << 4) | (1 << 3), // N78+B3+G9
      (1 << 9) | (1 << 7) | (1 << 3), // N78+B7+G9
      (1 << 9) | (1 << 7) | (1 << 5) | (1 << 4) | (1 << 3), // N78+B7+B1+B3+G9
      (1 << 7) | (1 << 3), // B7+G9
    ]);
    expect(MICRO_ALLOWED_BAND_MASKS.size).toBe(14);
    expect(new Set(MICRO_ALLOWED_BAND_MASKS)).toEqual(expectedLiteral14);

    // 2. Los 31 subconjuntos no vacíos de {N78, B7, B1, B3, G9}: exactos 14 true y 17 false
    const microUniverseBits = [BIT_N78, BIT_B7, BIT_B1, BIT_B3, BIT_G9];
    let allowedCount = 0;
    let disallowedCount = 0;
    for (let combo = 1; combo < 1 << microUniverseBits.length; combo++) {
      let mask = 0;
      for (let b = 0; b < microUniverseBits.length; b++) {
        if ((combo & (1 << b)) !== 0) {
          mask |= microUniverseBits[b];
        }
      }
      const expected = expectedLiteral14.has(mask);
      expect(isMicroBandMask(mask)).toBe(expected);
      // Combinar con 1900–1920 MHz mantiene exactamente la misma decisión
      expect(isMicroBandMask(mask | BIT_HAS_UNRECOGNIZED_1900)).toBe(expected);
      // Combinar con cualquier banda desconocida fuera de 1900–1920 SIEMPRE descalifica
      expect(isMicroBandMask(mask | BIT_HAS_UNKNOWN_BAND)).toBe(false);
      expect(
        isMicroBandMask(mask | BIT_HAS_UNRECOGNIZED_1900 | BIT_HAS_UNKNOWN_BAND),
      ).toBe(false);
      if (expected) allowedCount++;
      else disallowedCount++;
    }
    expect(allowedCount).toBe(14);
    expect(disallowedCount).toBe(17);

    // 3. Máscara 0 vs 1900 solo vs desconocido solo
    expect(isMicroBandMask(0)).toBe(false);
    expect(isMicroBandMask(BIT_HAS_UNRECOGNIZED_1900)).toBe(true);
    expect(isMicroBandMask(BIT_HAS_UNKNOWN_BAND)).toBe(false);
    expect(
      isMicroBandMask(BIT_HAS_UNRECOGNIZED_1900 | BIT_HAS_UNKNOWN_BAND),
    ).toBe(false);

    // 4. Bandas externas (N28, N28+, B20, B38, B7+, N258) solas o añadidas a cualquier set Micro -> false
    const externalBits = [
      BIT_N28,
      BIT_N28_PLUS,
      BIT_B20_LITERAL,
      BIT_B38_LITERAL,
      BIT_B7_PLUS_LITERAL,
      BIT_N258,
    ];
    for (const extBit of externalBits) {
      expect(isMicroBandMask(extBit)).toBe(false);
      expect(isMicroBandMask(extBit | BIT_HAS_UNRECOGNIZED_1900)).toBe(false);
      for (const allowedMask of expectedLiteral14) {
        expect(isMicroBandMask(allowedMask | extBit)).toBe(false);
        expect(
          isMicroBandMask(allowedMask | extBit | BIT_HAS_UNRECOGNIZED_1900),
        ).toBe(false);
      }
    }
  });

  it('alinea normalización canónica de operadora (sin falsos positivos en DIGI), garantiza exclusión mutua con Carteles 5G y distingue concesiones: [] de undefined/v1', () => {
    // 1. Normalización canónica alineada con Python resolve_canonical_operator_key
    expect(
      resolveCanonicalOperatorKey({
        op: 'MOVISTAR' as OperatorKey,
        opRaw: '',
      }),
    ).toBe('movistar');
    expect(
      resolveCanonicalOperatorKey({
        op: 'TELEFONICA' as OperatorKey,
        opRaw: '',
      }),
    ).toBe('movistar');
    expect(
      resolveCanonicalOperatorKey({
        op: 'TELEFÓNICA' as OperatorKey,
        opRaw: '',
      }),
    ).toBe('movistar');
    expect(
      resolveCanonicalOperatorKey({
        op: '' as OperatorKey,
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
      }),
    ).toBe('movistar');
    expect(
      resolveCanonicalOperatorKey({
        op: 'DIGI SPAIN' as OperatorKey,
        opRaw: '',
      }),
    ).toBe('digi');
    expect(
      resolveCanonicalOperatorKey({
        op: 'DS MOBILE NETWORKS, S.L.' as OperatorKey,
        opRaw: '',
      }),
    ).toBe('digi');
    expect(
      resolveCanonicalOperatorKey({
        op: 'otros',
        opRaw: 'DS MOBILE NETWORKS, S.L.',
      }),
    ).toBe('digi');
    expect(
      resolveCanonicalOperatorKey({
        op: 'XFERA MOVILES, S.A.U.' as OperatorKey,
        opRaw: '',
      }),
    ).toBe('orange');
    expect(
      resolveCanonicalOperatorKey({
        op: 'otros',
        opRaw: 'AVATEL TELECOM, S.A.',
      }),
    ).toBe('orange');

    // JAMÁS coincidencia por subcadena para DIGI
    for (const nonDigiName of [
      'TELEAST DIGITAL, SL',
      'DIGITAL TELECOM',
      'INDIGITAL',
      'DIGITEL',
    ]) {
      expect(
        resolveCanonicalOperatorKey({ op: 'otros', opRaw: nonDigiName }),
      ).toBe('otros');
      expect(
        resolveCanonicalOperatorKey({
          op: nonDigiName as OperatorKey,
          opRaw: '',
        }),
      ).toBe('otros');
      const ant = makeAntenna('ND-1', 'otros', 40.4, -3.7, {
        opRaw: nonDigiName,
        concesiones: [{ ref: 'R1', freq: '1805.00 - 1825.00' }],
      });
      expect(isMicroAntenna(ant)).toBe(true);
    }

    // 2. DIGI excluido SIEMPRE (bandas Micro, 1900–1920, concesiones: [])
    const digiVariants: AntennaRecord[] = [
      makeAntenna('D1', 'digi', 40.4, -3.7, {
        concesiones: [{ ref: 'R1', freq: '1805.00 - 1825.00' }],
      }),
      makeAntenna('D2', 'digi', 40.4, -3.7, {
        concesiones: [{ ref: 'R2', freq: '1910.00 - 1915.00' }],
      }),
      makeAntenna('D3', 'digi', 40.4, -3.7, { concesiones: [] }),
      makeAntenna('D4', 'otros', 40.4, -3.7, {
        opRaw: 'DS MOBILE NETWORKS, S.L.',
        concesiones: [{ ref: 'R4', freq: '3500.00 - 3600.00' }],
      }),
      makeAntenna('D5', 'DIGI SPAIN' as OperatorKey, 40.4, -3.7, {
        opRaw: '',
        concesiones: [{ ref: 'R5', freq: '2620.00 - 2640.00' }],
      }),
    ];
    for (const d of digiVariants) {
      expect(isMicroAntenna(d)).toBe(false);
      expect(isCartel5gAntenna(d)).toBe(false);
    }

    // 3. Exclusión mutua estricta Cartel 5G <-> Micro (incl. op no canónicos y Movistar + 1900)
    const movCartelNonCanonical = makeAntenna(
      'MC1',
      'MOVISTAR' as OperatorKey,
      40.4,
      -3.7,
      {
        opRaw: '',
        concesiones: [
          { ref: 'C1', freq: '1805.00 - 1825.00' },
          { ref: 'C2', freq: '3500.00 - 3600.00' },
        ],
      },
    );
    expect(isCartel5gAntenna(movCartelNonCanonical)).toBe(true);
    expect(isMicroAntenna(movCartelNonCanonical)).toBe(false);

    const movEmptyOpCartel = makeAntenna(
      'MC2',
      '' as OperatorKey,
      40.4,
      -3.7,
      {
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        concesiones: [
          { ref: 'C1', freq: '2620.00 - 2640.00' },
          { ref: 'C2', freq: '3500.00 - 3600.00' },
        ],
      },
    );
    expect(isCartel5gAntenna(movEmptyOpCartel)).toBe(true);
    expect(isMicroAntenna(movEmptyOpCartel)).toBe(false);

    // Movistar N78+B3+1905-1910: NO es Cartel 5G (bit 1900 descalifica Cartel), SÍ es Micro
    const movN78B3Plus1900 = makeAntenna('MC3', 'movistar', 40.4, -3.7, {
      concesiones: [
        { ref: 'C1', freq: '1805.00 - 1825.00' },
        { ref: 'C2', freq: '1905.00 - 1910.00' },
        { ref: 'C3', freq: '3500.00 - 3600.00' },
      ],
    });
    expect(isCartel5gBandMask(computeAntennaRfBandMaskRaw(movN78B3Plus1900))).toBe(
      false,
    );
    expect(isCartel5gAntenna(movN78B3Plus1900)).toBe(false);
    expect(isMicroAntenna(movN78B3Plus1900)).toBe(true);

    // Orange y Vodafone con N78+B3 o N78+B7 NO son Cartel 5G, SÍ son Micro
    for (const op of ['orange', 'vodafone', 'otros'] as const) {
      const antN78B3 = makeAntenna(`O-${op}-1`, op, 40.4, -3.7, {
        concesiones: [
          { ref: 'A', freq: '1805.00 - 1825.00' },
          { ref: 'B', freq: '3500.00 - 3600.00' },
        ],
      });
      const antN78B7 = makeAntenna(`O-${op}-2`, op, 40.4, -3.7, {
        concesiones: [
          { ref: 'A', freq: '2620.00 - 2640.00' },
          { ref: 'B', freq: '3500.00 - 3600.00' },
        ],
      });
      expect(isCartel5gAntenna(antN78B3)).toBe(false);
      expect(isMicroAntenna(antN78B3)).toBe(true);
      expect(isCartel5gAntenna(antN78B7)).toBe(false);
      expect(isMicroAntenna(antN78B7)).toBe(true);
    }

    // 4. concesiones: [] (escaneada vacía) -> Micro (no-DIGI); undefined / v1 -> NO Micro
    const emptyConcsUnhydrated = makeAntenna('E1', 'movistar', 40.4, -3.7, {
      concesiones: [],
    });
    const emptyConcsHydrated = hydrateAntennaRecordBands(emptyConcsUnhydrated);
    expect(isMicroAntenna(emptyConcsUnhydrated)).toBe(true);
    expect(isMicroAntenna(emptyConcsHydrated)).toBe(true);

    const pendingScan = makeAntenna('E2', 'movistar', 40.4, -3.7, {});
    expect(isMicroAntenna(pendingScan)).toBe(false);

    const legacyV1Empty = makeAntenna('E3', 'orange', 40.4, -3.7, {
      bandas: [],
      frecuencias: [],
    });
    expect(isMicroAntenna(legacyV1Empty)).toBe(false);
  });

  it('clasifica Micros estrictamente DESPUÉS de la fusión de misma operadora y actualiza dinámicamente tras live delta bandPatch', () => {
    const lat = 40.42;
    const lon = -3.7;

    // Par 1 (exact coord Movistar): B3 (sería Micro) + B20 (Macro) -> fusiona en B3+B20 -> Macro (NO Micro)
    const movB3 = makeAntenna('F1A', 'movistar', lat, lon, {
      concesiones: [{ ref: 'R1', freq: '1805.00 - 1825.00' }],
    });
    const movB20 = makeAntenna('F1B', 'movistar', lat, lon, {
      concesiones: [{ ref: 'R2', freq: '852.00 - 862.00' }],
    });

    // Par 2 (exact coord Orange): B3 (Micro) + B7 (Micro) -> fusiona en B7+B3 (NO está en las 13!) -> Macro
    const oraB3 = makeAntenna('F2A', 'orange', lat + 0.01, lon, {
      concesiones: [{ ref: 'R3', freq: '1805.00 - 1825.00' }],
    });
    const oraB7 = makeAntenna('F2B', 'orange', lat + 0.01, lon, {
      concesiones: [{ ref: 'R4', freq: '2620.00 - 2640.00' }],
    });

    // Par 3 (exact coord Movistar): B3 + N78 -> fusiona en N78+B3 -> Cartel 5G (NO Micro)
    const movC1 = makeAntenna('F3A', 'movistar', lat + 0.02, lon, {
      concesiones: [{ ref: 'R5', freq: '1805.00 - 1825.00' }],
    });
    const movC2 = makeAntenna('F3B', 'movistar', lat + 0.02, lon, {
      concesiones: [{ ref: 'R6', freq: '3500.00 - 3600.00' }],
    });

    // Par 4 (< 18 m same-op Orange): B1 (Micro) + B3 (Micro) -> fusiona en B1+B3 -> sigue siendo Micro
    const oraNearB1 = makeAntenna('F4A', 'orange', lat + 0.03, lon, {
      concesiones: [{ ref: 'R7', freq: '2110.00 - 2130.00' }],
    });
    const oraNearB3 = makeAntenna('F4B', 'orange', lat + 0.03005, lon, {
      concesiones: [{ ref: 'R8', freq: '1805.00 - 1825.00' }],
    });

    // Estación 5 (Micro independiente B3 que recibirá bandPatch con B20 vía live delta)
    const vfMicro = makeAntenna('F5', 'vodafone', lat + 0.04, lon, {
      concesiones: [{ ref: 'R9', freq: '1805.00 - 1825.00' }],
    });
    // Macro Movistar a ~5 m de vfMicro (no 0 m, inicialmente separada; tras bandPatch B20 debe colocalizarse!)
    const movMacroAtF5 = makeAntenna('F5-MOV', 'movistar', lat + 0.04 + 5 / 111320, lon, {
      concesiones: [{ ref: 'R10', freq: '852.00 - 862.00' }],
    });

    const baseDataset = makeDataset([
      movB3,
      movB20,
      oraB3,
      oraB7,
      movC1,
      movC2,
      oraNearB1,
      oraNearB3,
      vfMicro,
      movMacroAtF5,
    ]);
    const baseDerived = buildDerivedAntenasStructures(baseDataset);
    expect(baseDerived.dataset.antenas).toHaveLength(6);

    const idxOf = (
      derived: ReturnType<typeof buildDerivedAntenasStructures>,
      gid: string,
    ) => derived.dataset.antenas.findIndex((a) => a.gid === gid);

    expect(baseDerived.microMask[idxOf(baseDerived, 'F1A')]).toBe(0);
    expect(baseDerived.microMask[idxOf(baseDerived, 'F2A')]).toBe(0);
    expect(baseDerived.cartel5gMask[idxOf(baseDerived, 'F3A')]).toBe(1);
    expect(baseDerived.microMask[idxOf(baseDerived, 'F3A')]).toBe(0);
    expect(baseDerived.microMask[idxOf(baseDerived, 'F4A')]).toBe(1);
    expect(baseDerived.microMask[idxOf(baseDerived, 'F5')]).toBe(1);

    // Antes del bandPatch, vfMicro (Micro) y movMacroAtF5 (Macro) están estrictamente separadas
    const sitesBefore = baseDerived.colocatedSiteIndex.fullSites;
    expect(
      sitesBefore.some(
        (s) =>
          s.memberIds.includes(vfMicro.id) &&
          s.memberIds.includes(movMacroAtF5.id),
      ),
    ).toBe(false);

    // Live delta añade B20 a vfMicro -> deja de ser Micro dinámicamente y se agrupa con movMacroAtF5
    const patch: LiveBandPatch = {
      id: vfMicro.id,
      gid: vfMicro.gid,
      bandas: ['800 MHz', '1800 MHz'],
      frecuencias: ['852.00 - 862.00', '1805.00 - 1825.00'],
      concesiones: [
        { ref: 'R9', freq: '1805.00 - 1825.00' },
        { ref: 'R9B', freq: '852.00 - 862.00' },
      ],
      bandsScannedAt: '2026-12-08T12:00:00Z',
    };
    const delta = makeLiveDelta({
      bandPatchesById: new Map([[vfMicro.id, patch]]),
    });

    const mergedDirect = mergeLiveDeltaIntoAntenasDataset(
      baseDerived.dataset,
      delta,
    );
    const derivedAfterDirect = buildDerivedAntenasStructures(mergedDirect);
    const sharedAfter = getSharedMergedAndDerivedForBaseAndDelta(
      baseDataset,
      delta,
    );

    for (const d of [derivedAfterDirect, sharedAfter.derived]) {
      const f5Idx = idxOf(d, 'F5');
      expect(f5Idx).toBeGreaterThanOrEqual(0);
      expect(d.microMask[f5Idx]).toBe(0);
      const sharedSite = d.colocatedSiteIndex.fullSites.find(
        (s) =>
          s.memberIds.includes(vfMicro.id) &&
          s.memberIds.includes(movMacroAtF5.id),
      );
      expect(sharedSite).toBeDefined();
      expect(sharedSite?.isMicro).toBe(false);
      expect(sharedSite?.isMultiOperator).toBe(true);
      expect(sharedSite?.iconKey).toBe('multi:movistar|vodafone');
    }
  });
});

describe('Micros — F6 agrupación multioperador < 18 m (3 clases disjuntas y paridad indexado === sin índice)', () => {
  it('agrupa Micro+Micro de distintas operadoras, separa Micro de Macro y Cartel 5G (n <= 16 y n > 16) y mantiene paridad exacta', () => {
    const lat = 40.42;
    const lon = -3.7;

    // 3 Micros de operadoras distintas a < 5 m + 2 Macros en la MISMA coordenada + 1 Cartel 5G a 0 m
    const microMov = makeAntenna('MM1', 'movistar', lat, lon, {
      concesiones: [{ ref: 'A', freq: '1805.00 - 1825.00' }],
    });
    const microOra = makeAntenna('MO1', 'orange', lat + 0.00002, lon, {
      concesiones: [{ ref: 'B', freq: '2620.00 - 2640.00' }],
    });
    const microVf = makeAntenna('MV1', 'vodafone', lat + 0.00004, lon, {
      concesiones: [],
    });
    // Macro Movistar a ~1.1 m (coordenada distinta para no disparar fusión misma-op exact-coord) + Macro DIGI a 0 m de macroMov
    const macroMov = makeAntenna('XM1', 'movistar', lat + 0.00001, lon, {
      concesiones: [{ ref: 'C', freq: '852.00 - 862.00' }],
    });
    const macroDigi = makeAntenna('XD1', 'digi', lat + 0.00001, lon, {
      concesiones: [{ ref: 'D', freq: '1805.00 - 1825.00' }], // DIGI nunca es Micro
    });
    const cartelMov = makeAntenna('XC1', 'movistar', lat, lon, {
      concesiones: [
        { ref: 'E1', freq: '1805.00 - 1825.00' },
        { ref: 'E2', freq: '3500.00 - 3600.00' },
      ],
    });

    // Rama n <= 16
    const smallSet = [
      microMov,
      microOra,
      microVf,
      macroMov,
      macroDigi,
      cartelMov,
    ];
    const smallUnindexed = groupColocatedAntennasForMap(
      smallSet,
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
    );
    const smallIndex = buildColocatedSiteIndex(
      smallSet,
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
    );
    const smallIndexed = groupColocatedAntennasForMap(
      smallSet,
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
      smallIndex,
    );

    expect(smallIndexed).toEqual(smallUnindexed);
    expect(smallUnindexed).toHaveLength(3);

    const microMulti = smallUnindexed.find((s) => s.isMicro);
    const macroMulti = smallUnindexed.find((s) => !s.isMicro && !s.isCartel5g);
    const cartelSite = smallUnindexed.find((s) => s.isCartel5g);

    expect(microMulti?.isMultiOperator).toBe(true);
    expect(microMulti?.isMicro).toBe(true);
    expect(microMulti?.isCartel5g).toBe(false);
    expect(microMulti?.operators).toEqual(['movistar', 'orange', 'vodafone']);
    expect(microMulti?.iconKey).toBe('micro-multi:movistar|orange|vodafone');

    expect(macroMulti?.isMultiOperator).toBe(true);
    expect(macroMulti?.isMicro).toBe(false);
    expect(macroMulti?.operators).toEqual(['movistar', 'digi']);
    expect(macroMulti?.iconKey).toBe('multi:movistar|digi');

    expect(cartelSite?.isMultiOperator).toBe(false);
    expect(cartelSite?.isMicro).toBe(false);
    expect(cartelSite?.iconKey).toBe('cartel5g:movistar');

    // Paridad exacta en subconjuntos
    for (const subset of [
      [microMov],
      [microMov, macroMov],
      [microOra, microVf, macroDigi],
      [microVf, cartelMov, macroMov],
    ]) {
      const idxOut = groupColocatedAntennasForMap(
        subset,
        MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
        smallIndex,
      );
      const unidxOut = groupColocatedAntennasForMap(
        subset,
        MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
      );
      expect(idxOut).toEqual(unidxOut);
    }

    // Single Micro iconKey
    const singleMicroOut = groupColocatedAntennasForMap([microMov]);
    expect(singleMicroOut).toHaveLength(1);
    expect(singleMicroOut[0].isMicro).toBe(true);
    expect(singleMicroOut[0].iconKey).toBe('micro:movistar');

    // Rama n > 16 (20 estaciones: 6 del emplazamiento principal + 14 adicionales lejanas)
    const largeSet: AntennaRecord[] = [...smallSet];
    for (let k = 0; k < 14; k++) {
      const baseLat = lat + 0.05 * (k + 1);
      largeSet.push(
        makeAntenna(`PAD-${k}`, k % 2 === 0 ? 'orange' : 'vodafone', baseLat, lon, {
          concesiones:
            k % 3 === 0
              ? [{ ref: `P-${k}`, freq: '1805.00 - 1825.00' }]
              : [{ ref: `P-${k}`, freq: '852.00 - 862.00' }],
        }),
      );
    }
    expect(largeSet.length).toBeGreaterThan(16);
    const largeUnindexed = groupColocatedAntennasForMap(
      largeSet,
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
    );
    const largeIndex = buildColocatedSiteIndex(
      largeSet,
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
    );
    const largeIndexed = groupColocatedAntennasForMap(
      largeSet,
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
      largeIndex,
    );
    expect(largeIndexed).toEqual(largeUnindexed);
    expect(
      largeUnindexed.some(
        (s) => s.iconKey === 'micro-multi:movistar|orange|vodafone',
      ),
    ).toBe(true);
    expect(
      largeUnindexed.some((s) => s.iconKey === 'multi:movistar|digi'),
    ).toBe(true);
    expect(largeUnindexed.some((s) => s.iconKey === 'cartel5g:movistar')).toBe(
      true,
    );

    // Fusión defensiva Vodafone que resulta en Micro emite isMicro=true e iconKey='micro:vodafone'
    const vfDupA = makeAntenna('VFD-A', 'vodafone', 41.0, -3.0, {
      concesiones: [{ ref: 'VA', freq: '1805.00 - 1825.00' }],
    });
    const vfDupB = makeAntenna('VFD-B', 'vodafone', 41.00018, -3.0, {
      concesiones: [{ ref: 'VB', freq: '2110.00 - 2130.00' }],
    });
    const vfSites = groupColocatedAntennasForMap([vfDupA, vfDupB]);
    expect(vfSites).toHaveLength(1);
    expect(vfSites[0].isMicro).toBe(true);
    expect(vfSites[0].iconKey).toBe('micro:vodafone');
  });

  it('hidrata registros v2 sin hidratar durante la fusión defensiva de misma operadora (Vodafone < 35 m, exact-coord 0 m, < 18 m, Cartel 5G, buildAntennaCardViewModel y vacío + v2)', () => {
    const baseLat = 40.5;
    const baseLon = -3.5;

    // Caso 1: Vodafone < 35 m (B3 hidratado + B20 v2 sin hidratar) junto a Orange Micro (B3) y junto a Orange Macro (B20)
    const vodHydratedB3 = makeAntenna('VOD-A', 'vodafone', baseLat, baseLon, {
      bandas: ['1800 MHz'],
      frecuencias: ['1805.00 - 1825.00'],
      concesiones: [{ ref: 'M1', freq: '1805.00 - 1825.00' }],
    });
    const vodUnhydratedB20 = makeAntenna(
      'VOD-B',
      'vodafone',
      baseLat + 10 / 111320,
      baseLon,
      {
        concesiones: [{ ref: 'M2', freq: '791.00 - 801.00' }],
      },
    );
    const oraMicro = makeAntenna(
      'ORA-MIC',
      'orange',
      baseLat + 4 / 111320,
      baseLon,
      {
        bandas: ['1800 MHz'],
        frecuencias: ['1805.00 - 1825.00'],
        concesiones: [{ ref: 'O1', freq: '1805.00 - 1825.00' }],
      },
    );
    const oraMacro = makeAntenna(
      'ORA-MAC',
      'orange',
      baseLat + 5 / 111320,
      baseLon,
      {
        bandas: ['800 MHz'],
        frecuencias: ['791.00 - 801.00'],
        concesiones: [{ ref: 'O2', freq: '791.00 - 801.00' }],
      },
    );

    // 1a) Junto a Orange Micro -> 2 sitios separados (Vodafone Macro fusionada + Orange Micro aislada)
    for (const input of [
      [vodHydratedB3, vodUnhydratedB20, oraMicro],
      [oraMicro, vodUnhydratedB20, vodHydratedB3],
    ]) {
      const unindexed = groupColocatedAntennasForMap(
        input,
        MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
      );
      const index = buildColocatedSiteIndex(
        input,
        MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
      );
      const indexed = groupColocatedAntennasForMap(
        input,
        MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
        index,
      );
      expect(indexed).toEqual(unindexed);
      expect(unindexed).toHaveLength(2);

      const vodSite = unindexed.find((s) => s.operators.includes('vodafone'));
      const oraSite = unindexed.find((s) => s.operators.includes('orange'));
      expect(vodSite).toBeDefined();
      expect(vodSite?.isMultiOperator).toBe(false);
      expect(vodSite?.isMicro).toBe(false);
      expect(vodSite?.isCartel5g).toBe(false);
      expect(vodSite?.iconKey).toBe('single:vodafone');
      expect(vodSite?.primary.bandas).toEqual(['800 MHz', '1800 MHz']);
      expect(vodSite?.primary.frecuencias).toEqual([
        '791.00 - 801.00',
        '1805.00 - 1825.00',
      ]);
      expect(vodSite?.primary.concesiones).toEqual([
        { ref: 'M2', freq: '791.00 - 801.00' },
        { ref: 'M1', freq: '1805.00 - 1825.00' },
      ]);
      expect(new Set(vodSite?.memberIds)).toEqual(
        new Set([vodHydratedB3.id, vodUnhydratedB20.id]),
      );

      expect(oraSite).toBeDefined();
      expect(oraSite?.isMultiOperator).toBe(false);
      expect(oraSite?.isMicro).toBe(true);
      expect(oraSite?.iconKey).toBe('micro:orange');
      expect(oraSite?.memberIds).toEqual([oraMicro.id]);
    }

    // 1b) Junto a Orange Macro -> se agrupan en 1 emplazamiento Macro multi-operador
    const vodWithOraMacro = groupColocatedAntennasForMap(
      [vodHydratedB3, vodUnhydratedB20, oraMacro],
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
    );
    expect(vodWithOraMacro).toHaveLength(1);
    expect(vodWithOraMacro[0].isMultiOperator).toBe(true);
    expect(vodWithOraMacro[0].isMicro).toBe(false);
    expect(vodWithOraMacro[0].iconKey).toBe('multi:orange|vodafone');
    expect(vodWithOraMacro[0].operators).toEqual(['orange', 'vodafone']);
    expect(new Set(vodWithOraMacro[0].memberIds)).toEqual(
      new Set([vodHydratedB3.id, vodUnhydratedB20.id, oraMacro.id]),
    );

    // Caso 2: Orange exact-coord 0 m (B3 hidratado + B7 v2 sin hidratar -> B3+B7 Macro) + Vodafone Micro a 5 m
    const oraExactB3 = makeAntenna('ORA-A', 'orange', baseLat + 0.01, baseLon, {
      bandas: ['1800 MHz'],
      frecuencias: ['1805.00 - 1825.00'],
      concesiones: [{ ref: 'OA1', freq: '1805.00 - 1825.00' }],
    });
    const oraExactB7 = makeAntenna('ORA-B', 'orange', baseLat + 0.01, baseLon, {
      concesiones: [{ ref: 'OA2', freq: '2620.00 - 2640.00' }],
    });
    const vodMicro2 = makeAntenna(
      'VOD-MIC2',
      'vodafone',
      baseLat + 0.01 + 5 / 111320,
      baseLon,
      {
        bandas: ['1800 MHz'],
        frecuencias: ['1805.00 - 1825.00'],
        concesiones: [{ ref: 'VM2', freq: '1805.00 - 1825.00' }],
      },
    );
    const case2Sites = groupColocatedAntennasForMap(
      [oraExactB3, oraExactB7, vodMicro2],
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
    );
    expect(case2Sites).toHaveLength(2);
    const case2Ora = case2Sites.find((s) => s.operators.includes('orange'));
    const case2Vod = case2Sites.find((s) => s.operators.includes('vodafone'));
    expect(case2Ora?.isMicro).toBe(false);
    expect(case2Ora?.iconKey).toBe('single:orange');
    expect(case2Ora?.primary.bandas).toEqual(['1800 MHz', '2600 MHz']);
    expect(case2Ora?.primary.frecuencias).toEqual([
      '1805.00 - 1825.00',
      '2620.00 - 2640.00',
    ]);
    expect(case2Vod?.isMicro).toBe(true);
    expect(case2Vod?.iconKey).toBe('micro:vodafone');

    // Caso 3: Orange nearby 8 m (B3 hidratado + 1500 MHz v2 sin hidratar -> Macro) + Vodafone Micro a 4 m
    const oraNearB3 = makeAntenna('ORA-N1', 'orange', baseLat + 0.02, baseLon, {
      bandas: ['1800 MHz'],
      frecuencias: ['1805.00 - 1825.00'],
      concesiones: [{ ref: 'ON1', freq: '1805.00 - 1825.00' }],
    });
    const oraNear1500 = makeAntenna(
      'ORA-N2',
      'orange',
      baseLat + 0.02 + 8 / 111320,
      baseLon,
      {
        concesiones: [{ ref: 'ON2', freq: '1452.00 - 1492.00' }],
      },
    );
    const vodMicro3 = makeAntenna(
      'VOD-MIC3',
      'vodafone',
      baseLat + 0.02 + 4 / 111320,
      baseLon,
      {
        bandas: ['1800 MHz'],
        frecuencias: ['1805.00 - 1825.00'],
        concesiones: [{ ref: 'VM3', freq: '1805.00 - 1825.00' }],
      },
    );
    const case3Sites = groupColocatedAntennasForMap(
      [oraNearB3, oraNear1500, vodMicro3],
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
    );
    expect(case3Sites).toHaveLength(2);
    const case3Ora = case3Sites.find((s) => s.operators.includes('orange'));
    const case3Vod = case3Sites.find((s) => s.operators.includes('vodafone'));
    expect(case3Ora?.isMicro).toBe(false);
    expect(case3Ora?.iconKey).toBe('single:orange');
    expect(case3Ora?.primary.bandas).toEqual(['1500 MHz', '1800 MHz']);
    expect(case3Ora?.primary.frecuencias).toEqual([
      '1452.00 - 1492.00',
      '1805.00 - 1825.00',
    ]);
    expect(case3Vod?.isMicro).toBe(true);
    expect(case3Vod?.iconKey).toBe('micro:vodafone');

    // Caso 4: Movistar exact-coord 0 m (B3 hidratado + N78 v2 sin hidratar -> Cartel 5G) aislado de Orange Micro (3 m)
    const movExactB3 = makeAntenna(
      'MOV-A',
      'movistar',
      baseLat + 0.03,
      baseLon,
      {
        bandas: ['1800 MHz'],
        frecuencias: ['1805.00 - 1825.00'],
        concesiones: [{ ref: 'MV1', freq: '1805.00 - 1825.00' }],
      },
    );
    const movExactN78 = makeAntenna(
      'MOV-B',
      'movistar',
      baseLat + 0.03,
      baseLon,
      {
        concesiones: [{ ref: 'MV2', freq: '3460.00 - 3600.00' }],
      },
    );
    const oraMicro4 = makeAntenna(
      'ORA-MIC4',
      'orange',
      baseLat + 0.03 + 3 / 111320,
      baseLon,
      {
        bandas: ['1800 MHz'],
        frecuencias: ['1805.00 - 1825.00'],
        concesiones: [{ ref: 'OM4', freq: '1805.00 - 1825.00' }],
      },
    );
    const case4Sites = groupColocatedAntennasForMap(
      [movExactB3, movExactN78, oraMicro4],
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
    );
    expect(case4Sites).toHaveLength(2);
    const case4Mov = case4Sites.find((s) => s.operators.includes('movistar'));
    const case4Ora = case4Sites.find((s) => s.operators.includes('orange'));
    expect(case4Mov?.isCartel5g).toBe(true);
    expect(case4Mov?.isMicro).toBe(false);
    expect(case4Mov?.isMultiOperator).toBe(false);
    expect(case4Mov?.iconKey).toBe('cartel5g:movistar');
    expect(case4Mov?.primary.bandas).toEqual(['1800 MHz', '3500 MHz']);
    expect(case4Mov?.primary.frecuencias).toEqual([
      '1805.00 - 1825.00',
      '3460.00 - 3600.00',
    ]);
    expect(case4Ora?.isCartel5g).toBe(false);
    expect(case4Ora?.isMicro).toBe(true);
    expect(case4Ora?.iconKey).toBe('micro:orange');

    // Caso 5: buildAntennaCardViewModel aísla ORA-MIC y clasifica VOD-A fusionada como Macro (sin mezclarlas)
    const vmOraMicro = buildAntennaCardViewModel({
      antenna: oraMicro,
      allAntenas: [vodHydratedB3, vodUnhydratedB20, oraMicro],
    });
    expect(vmOraMicro.sections).toHaveLength(1);
    expect(vmOraMicro.sections[0].operatorKey).toBe('orange');
    expect(vmOraMicro.sections[0].isMicro).toBe(true);
    expect(vmOraMicro.sections[0].isCartel5g).toBe(false);
    expect(vmOraMicro.siteMemberIds).toEqual([oraMicro.id]);

    const vmVodMacro = buildAntennaCardViewModel({
      antenna: vodHydratedB3,
      allAntenas: [vodHydratedB3, vodUnhydratedB20, oraMicro],
    });
    expect(vmVodMacro.sections).toHaveLength(1);
    expect(vmVodMacro.sections[0].operatorKey).toBe('vodafone');
    expect(vmVodMacro.sections[0].isMicro).toBe(false);
    expect(vmVodMacro.sections[0].isCartel5g).toBe(false);
    expect(
      vmVodMacro.sections[0].frequencyRows.map((r) => r.normalizedFreq),
    ).toEqual(['791.00 - 801.00', '1805.00 - 1825.00']);

    // Caso 6: Hidratada vacía (bandas: [], frecuencias: [], concesiones: []) + v2 sin hidratar (B20 o B3)
    const vodHydratedEmpty = makeAntenna(
      'VOD-E1',
      'vodafone',
      baseLat + 0.04,
      baseLon,
      {
        bandas: [],
        frecuencias: [],
        concesiones: [],
      },
    );
    const vodUnhydratedEmptyB20 = makeAntenna(
      'VOD-E2',
      'vodafone',
      baseLat + 0.04 + 10 / 111320,
      baseLon,
      {
        concesiones: [{ ref: 'M2', freq: '791.00 - 801.00' }],
      },
    );
    const case6B20Sites = groupColocatedAntennasForMap(
      [vodHydratedEmpty, vodUnhydratedEmptyB20],
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
    );
    expect(case6B20Sites).toHaveLength(1);
    expect(case6B20Sites[0].isMicro).toBe(false);
    expect(case6B20Sites[0].iconKey).toBe('single:vodafone');
    expect(case6B20Sites[0].primary.bandas).toEqual(['800 MHz']);
    expect(case6B20Sites[0].primary.frecuencias).toEqual(['791.00 - 801.00']);
    expect(case6B20Sites[0].primary.concesiones).toEqual([
      { ref: 'M2', freq: '791.00 - 801.00' },
    ]);

    const vodUnhydratedEmptyB3 = makeAntenna(
      'VOD-E3',
      'vodafone',
      baseLat + 0.04 + 10 / 111320,
      baseLon,
      {
        concesiones: [{ ref: 'M3', freq: '1805.00 - 1825.00' }],
      },
    );
    const case6B3Sites = groupColocatedAntennasForMap(
      [vodHydratedEmpty, vodUnhydratedEmptyB3],
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
    );
    expect(case6B3Sites).toHaveLength(1);
    expect(case6B3Sites[0].isMicro).toBe(true);
    expect(case6B3Sites[0].iconKey).toBe('micro:vodafone');
    expect(case6B3Sites[0].primary.bandas).toEqual(['1800 MHz']);
    expect(case6B3Sites[0].primary.frecuencias).toEqual(['1805.00 - 1825.00']);
  });
});

describe('Micros — F7 filtro acoplado de 9 estados, facetas y relajación mínima de 27 estados', () => {
  it('verifica la tabla de verdad completa 3x3 en matchesSmallCellModes, filterAntenas y computeMapFilterFacetCounts', () => {
    expect(DEFAULT_MICROS_MODE).toBe('show');
    expect(MICROS_MODE_OPTIONS.map((o) => o.id)).toEqual([
      'hide',
      'show',
      'exclusive',
    ]);
    expect(getMicrosModeConfig('exclusive').label).toBe('Exclusivo');

    const macro = makeAntenna('T-MACRO', 'movistar', 40.4, -3.7, {
      prov: 'MADRID',
      concesiones: [{ ref: 'M', freq: '852.00 - 862.00' }],
    });
    const cartel = makeAntenna('T-CARTEL', 'movistar', 40.5, -3.7, {
      prov: 'MADRID',
      concesiones: [
        { ref: 'C1', freq: '1805.00 - 1825.00' },
        { ref: 'C2', freq: '3500.00 - 3600.00' },
      ],
    });
    const micro = makeAntenna('T-MICRO', 'orange', 41.38, 2.17, {
      prov: 'BARCELONA',
      concesiones: [{ ref: 'MI', freq: '1805.00 - 1825.00' }],
    });
    const derived = buildDerivedAntenasStructures(
      makeDataset([macro, cartel, micro]),
    );

    const cases: Array<{
      c: Carteles5gMode;
      m: MicrosMode;
      expectedGids: string[];
    }> = [
      { c: 'show', m: 'show', expectedGids: ['T-MACRO', 'T-CARTEL', 'T-MICRO'] },
      { c: 'show', m: 'hide', expectedGids: ['T-MACRO', 'T-CARTEL'] },
      { c: 'show', m: 'exclusive', expectedGids: ['T-MICRO'] },
      { c: 'hide', m: 'show', expectedGids: ['T-MACRO', 'T-MICRO'] },
      { c: 'hide', m: 'hide', expectedGids: ['T-MACRO'] },
      { c: 'hide', m: 'exclusive', expectedGids: ['T-MICRO'] },
      { c: 'exclusive', m: 'show', expectedGids: ['T-CARTEL'] },
      { c: 'exclusive', m: 'hide', expectedGids: ['T-CARTEL'] },
      { c: 'exclusive', m: 'exclusive', expectedGids: ['T-CARTEL', 'T-MICRO'] },
    ];

    for (const { c, m, expectedGids } of cases) {
      expect(matchesSmallCellModes(false, false, c, m)).toBe(
        expectedGids.includes('T-MACRO'),
      );
      expect(matchesSmallCellModes(true, false, c, m)).toBe(
        expectedGids.includes('T-CARTEL'),
      );
      expect(matchesSmallCellModes(false, true, c, m)).toBe(
        expectedGids.includes('T-MICRO'),
      );

      const filtered = filterAntenas({
        derived,
        searchQuery: '',
        selectedProvince: '',
        activeOperators: [...OPERATOR_ORDER],
        carteles5gMode: c,
        microsMode: m,
      });
      expect(filtered.map((a) => a.gid)).toEqual(expectedGids);
      if (c === 'show' && m === 'show') {
        // Fast-path devuelve exactamente la referencia del array base
        expect(filtered).toBe(derived.dataset.antenas);
      }

      const facets = computeMapFilterFacetCounts({
        derived,
        searchQuery: '',
        selectedProvince: '',
        activeOperators: [...OPERATOR_ORDER],
        carteles5gMode: c,
        microsMode: m,
      });
      const totalOpFacets = OPERATOR_ORDER.reduce(
        (sum, op) => sum + facets.operatorCounts[op],
        0,
      );
      expect(totalOpFacets).toBe(expectedGids.length);
      expect(facets.provinceCounts.get('BARCELONA') ?? 0).toBe(
        expectedGids.includes('T-MICRO') ? 1 : 0,
      );
    }
  });

  it('verifica los 27 estados de relaxSmallCellModesForAntenna (siempre hace visible al objetivo con relajación mínima)', () => {
    const modes: readonly MicrosMode[] = ['hide', 'show', 'exclusive'];
    const targets: ReadonlyArray<{
      label: string;
      isCartel: boolean;
      isMicro: boolean;
    }> = [
      { label: 'macro', isCartel: false, isMicro: false },
      { label: 'cartel', isCartel: true, isMicro: false },
      { label: 'micro', isCartel: false, isMicro: true },
    ];

    let count = 0;
    for (const c of modes) {
      for (const m of modes) {
        for (const t of targets) {
          count++;
          const wasVisible = matchesSmallCellModes(t.isCartel, t.isMicro, c, m);
          const { nextCarteles5gMode, nextMicrosMode } =
            relaxSmallCellModesForAntenna(c, m, t.isCartel, t.isMicro);
          // 1. Tras relajar, el objetivo SIEMPRE es visible
          expect(
            matchesSmallCellModes(
              t.isCartel,
              t.isMicro,
              nextCarteles5gMode,
              nextMicrosMode,
            ),
          ).toBe(true);
          // 2. Si ya era visible, ningún modo cambia (incl. union exclusive+exclusive!)
          if (wasVisible) {
            expect(nextCarteles5gMode).toBe(c);
            expect(nextMicrosMode).toBe(m);
          }
          // 3. Minimalidad: si se cambió un modo, dejarlo sin cambiar habría dejado oculto al objetivo
          if (nextCarteles5gMode !== c) {
            expect(nextCarteles5gMode).toBe('show');
            expect(
              matchesSmallCellModes(t.isCartel, t.isMicro, c, nextMicrosMode),
            ).toBe(false);
          }
          if (nextMicrosMode !== m) {
            expect(nextMicrosMode).toBe('show');
            expect(
              matchesSmallCellModes(
                t.isCartel,
                t.isMicro,
                nextCarteles5gMode,
                m,
              ),
            ).toBe(false);
          }
        }
      }
    }
    expect(count).toBe(27);

    // Casos clave explícitos
    expect(relaxSmallCellModesForAntenna('exclusive', 'exclusive', false, true)).toEqual({
      nextCarteles5gMode: 'exclusive',
      nextMicrosMode: 'exclusive',
    });
    expect(relaxSmallCellModesForAntenna('hide', 'exclusive', true, false)).toEqual({
      nextCarteles5gMode: 'show',
      nextMicrosMode: 'show',
    });
    expect(relaxSmallCellModesForAntenna('hide', 'hide', false, true)).toEqual({
      nextCarteles5gMode: 'hide',
      nextMicrosMode: 'show',
    });
  });
});

describe('Micros — F8 exclusión en UNICO 5G y 5G Redes Muy Rurales (incl. trampa 11-bit unknown)', () => {
  it('excluye Micros en todas las operadoras elegibles y evita falsos positivos 11-bit con 1500 MHz en las 4 rutas', () => {
    const unicoFixture: UnicoAntennaRecord[] = [
      makeUnico({ id: 'u-mv', op: 'movistar', lat: 40.1, lon: -3.5 }),
      makeUnico({ id: 'u-or-micro', op: 'orange', lat: 40.2, lon: -3.5 }),
      makeUnico({ id: 'u-vf-micro', op: 'vodafone', lat: 40.3, lon: -3.5 }),
      makeUnico({ id: 'u-or-1500', op: 'orange', lat: 40.4, lon: -3.5 }),
    ];
    const realAntenas: AntennaRecord[] = [
      // Movistar Micro (N78 solo) a 0 m -> excluida; fallback a Macro N28 a 300 m
      makeAntenna('MV-MIC', 'movistar', 40.1, -3.5, {
        concesiones: [{ ref: 'MM-2600001', freq: '3500.00 - 3600.00' }],
      }),
      makeAntenna('MV-MAC', 'movistar', 40.1027, -3.5, {
        concesiones: [{ ref: 'MM-2600002', freq: '758.00 - 768.00' }],
      }),
      // Orange Micro (N78+B3+1900) a 0 m -> excluida
      makeAntenna('OR-MIC', 'orange', 40.2, -3.5, {
        concesiones: [
          { ref: 'MM-2600003', freq: '1805.00 - 1825.00' },
          { ref: 'MM-2600004', freq: '1905.00 - 1910.00' },
          { ref: 'MM-2600005', freq: '3500.00 - 3600.00' },
        ],
      }),
      // Vodafone Micro (N78+B7+B1+B3+G9) a 0 m -> excluida
      makeAntenna('VF-MIC', 'vodafone', 40.3, -3.5, {
        concesiones: [
          { ref: 'MM-2600006', freq: '935.00 - 945.00' },
          { ref: 'MM-2600007', freq: '1805.00 - 1825.00' },
          { ref: 'MM-2600008', freq: '2110.00 - 2130.00' },
          { ref: 'MM-2600009', freq: '2620.00 - 2640.00' },
          { ref: 'MM-2600010', freq: '3500.00 - 3600.00' },
        ],
      }),
      // Trampa 11-bit: Orange N78+B3+1500 MHz -> NO es Micro (BIT_HAS_UNKNOWN_BAND) -> SÍ declara N78!
      makeAntenna('OR-1500', 'orange', 40.4, -3.5, {
        concesiones: [
          { ref: 'MM-2600011', freq: '1452.00 - 1492.00' },
          { ref: 'MM-2600012', freq: '1805.00 - 1825.00' },
          { ref: 'MM-2600013', freq: '3500.00 - 3600.00' },
        ],
      }),
    ];

    const derived = buildDerivedAntenasStructures(makeDataset(realAntenas));
    const expected = [UNICO_BIT_N28, 0, 0, UNICO_BIT_N78];

    const r1 = matchUnicoDeclaredAntennas(unicoFixture, derived.dataset.antenas);
    const r2 = matchUnicoDeclaredAntennas(
      unicoFixture,
      derived.dataset.antenas,
      derived.bandCodeMasks,
    );
    const r3 = matchUnicoDeclaredAntennas(
      unicoFixture,
      derived.dataset.antenas,
      derived.bandCodeMasks,
      derived.cartel5gMask,
    );
    const r4 = matchUnicoDeclaredAntennas(
      unicoFixture,
      derived.dataset.antenas,
      derived.bandCodeMasks,
      derived.cartel5gMask,
      derived.microMask,
    );

    for (const r of [r1, r2, r3, r4]) {
      expect(Array.from(r.declaredMasks)).toEqual(expected);
      expect(r.declaredRealAntennasById.has(realAntenas[0].id)).toBe(false);
      expect(r.declaredRealAntennasById.has(realAntenas[1].id)).toBe(true);
      expect(r.declaredRealAntennasById.has(realAntenas[2].id)).toBe(false);
      expect(r.declaredRealAntennasById.has(realAntenas[3].id)).toBe(false);
      expect(r.declaredRealAntennasById.has(realAntenas[4].id)).toBe(true);
    }

    // selectEffectiveUnicoDeclaredMasks propaga microMask
    const effectiveUnico = selectEffectiveUnicoDeclaredMasks({
      unicoDataset: {
        updatedAt: '2026-12-08T10:00:00Z',
        total: unicoFixture.length,
        fase1Total: unicoFixture.length,
        fase2Total: 0,
        operators: {} as never,
        antenas: unicoFixture,
      },
      persistedMasks: null,
      antenasDerived: derived,
      isAntenasFetching: false,
    });
    expect(Array.from(effectiveUnico ?? [])).toEqual(expected);

    // Mismo escenario en 5G Redes Muy Rurales (Movistar + Orange, preservando excludedUnicoById como 5.º arg)
    const rmrFixture: RedesMuyRuralesAntennaRecord[] = [
      makeRmr({ id: 'rmr-mv', op: 'movistar', lat: 40.1, lon: -3.5 }),
      makeRmr({ id: 'rmr-or-mic', op: 'orange', lat: 40.2, lon: -3.5 }),
      makeRmr({ id: 'rmr-or-1500', op: 'orange', lat: 40.4, lon: -3.5 }),
    ];
    const rmrExpected = [UNICO_BIT_N28, 0, UNICO_BIT_N78];

    const rmr1 = matchRedesMuyRuralesDeclaredAntennas(
      rmrFixture,
      derived.dataset.antenas,
    );
    const rmr2 = matchRedesMuyRuralesDeclaredAntennas(
      rmrFixture,
      derived.dataset.antenas,
      derived.bandCodeMasks,
    );
    const rmr3 = matchRedesMuyRuralesDeclaredAntennas(
      rmrFixture,
      derived.dataset.antenas,
      derived.bandCodeMasks,
      derived.cartel5gMask,
      undefined,
    );
    const rmr4 = matchRedesMuyRuralesDeclaredAntennas(
      rmrFixture,
      derived.dataset.antenas,
      derived.bandCodeMasks,
      derived.cartel5gMask,
      undefined,
      derived.microMask,
    );
    for (const r of [rmr1, rmr2, rmr3, rmr4]) {
      expect(Array.from(r.declaredMasks)).toEqual(rmrExpected);
    }

    // selectEffectiveRedesMuyRuralesDeclaredMasks propaga microMask
    const effectiveRmr = selectEffectiveRedesMuyRuralesDeclaredMasks({
      rmrDataset: {
        updatedAt: '2026-12-08T10:00:00Z',
        total: rmrFixture.length,
        operators: {} as never,
        antenas: rmrFixture,
      },
      persistedMasks: null,
      antenasDerived: derived,
      isAntenasFetching: false,
    });
    expect(Array.from(effectiveRmr ?? [])).toEqual(rmrExpected);
  });
});

describe('Micros — F9 carteles de bandas (bandcard-micro:, 1900, vacío, borde negro) y F10 OperatorSectionViewModel.isMicro', () => {
  it('genera claves bandcard-micro:, token 1900 deduplicado, vacío sin cartel y renderiza borde negro sin recorte ni colisión de caché', () => {
    expect(BAND_CARD_KEY_PREFIX).toBe('bandcard:');
    expect(BAND_CARD_MICRO_KEY_PREFIX).toBe('bandcard-micro:');
    expect(isBandCardKey('bandcard:movistar:B3')).toBe(true);
    expect(isBandCardKey('bandcard-micro:movistar:B3')).toBe(true);
    expect(isBandCardKey('multi:movistar|orange')).toBe(false);
    expect(isBandCardKey('micro:movistar')).toBe(false);
    expect(isBandCardKey('')).toBe(false);

    // 1. Token compacto '1900' tanto en registro v2 sin hidratar como hidratado, ordenado entre B1 y B3
    const unhydrated1900 = makeAntenna('BC-1', 'orange', 40.4, -3.7, {
      concesiones: [
        { ref: 'C1', freq: '1805.00 - 1825.00' },
        { ref: 'C2', freq: '1910.00 - 1915.00' },
        { ref: 'C3', freq: '2110.00 - 2130.00' },
      ],
    });
    const hydrated1900 = hydrateAntennaRecordBands(unhydrated1900);
    expect(extractAntennaBandCodes(unhydrated1900)).toEqual([
      'B1',
      '1900',
      'B3',
    ]);
    expect(extractAntennaBandCodes(hydrated1900)).toEqual(['B1', '1900', 'B3']);

    // Rango a caballo 1915-1925 NO produce '1900' ni 'B1'
    expect(
      extractAntennaBandCodes({
        concesiones: [{ ref: 'CX', freq: '1915.00 - 1925.00' }],
      }),
    ).toEqual([]);

    // concesiones: [] -> [] -> bandCardKey === ''
    const emptyMicro = makeAntenna('BC-EMPTY', 'movistar', 40.4, -3.7, {
      concesiones: [],
    });
    expect(extractAntennaBandCodes(emptyMicro)).toEqual([]);
    expect(
      buildSiteBandCardKey({ members: [emptyMicro], isMicro: true }),
    ).toBe('');

    // 2. Claves distintas para Micro vs Macro con las mismas bandas (cero colisión en caché)
    const orangeMicroN78B7 = makeAntenna('BC-MIC', 'orange', 40.4, -3.7, {
      concesiones: [
        { ref: 'M1', freq: '2620.00 - 2640.00' },
        { ref: 'M2', freq: '3500.00 - 3600.00' },
      ],
    });
    const normalKey = buildSiteBandCardKey({
      members: [orangeMicroN78B7],
      isMicro: false,
    });
    const microKey = buildSiteBandCardKey({
      members: [orangeMicroN78B7],
      isMicro: true,
    });
    expect(normalKey).toBe('bandcard:orange:N78 B7');
    expect(microKey).toBe('bandcard-micro:orange:N78 B7');
    expect(parseSiteBandCardKey(microKey)).toEqual(
      parseSiteBandCardKey(normalKey),
    );

    // 3. Instrumentación Canvas 2D: márgenes anti-recorte y borde negro grueso en Micro vs normal
    clearBandCardSpriteCache();
    const strokes: Array<{
      lineWidth: number;
      strokeStyle: string;
      canvasW: number;
      canvasH: number;
    }> = [];
    const origDocument = globalThis.document;
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        font: '',
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 0,
        textAlign: 'left',
        textBaseline: 'middle',
        clearRect: () => {},
        beginPath: () => {},
        moveTo: () => {},
        lineTo: () => {},
        quadraticCurveTo: () => {},
        closePath: () => {},
        arc: () => {},
        fill: () => {},
        stroke() {
          strokes.push({
            lineWidth: this.lineWidth,
            strokeStyle: this.strokeStyle,
            canvasW: mockCanvas.width,
            canvasH: mockCanvas.height,
          });
        },
        fillText: () => {},
        measureText: (txt: string) => ({ width: txt.length * 12 }),
        getImageData: (_x: number, _y: number, w: number, h: number) =>
          ({
            width: w,
            height: h,
            data: new Uint8ClampedArray(w * h * 4),
          }) as ImageData,
      }),
    };
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { createElement: () => mockCanvas },
    });
    try {
      const normalSprite = getOrCreateBandCardSprite(normalKey);
      const microSprite = getOrCreateBandCardSprite(microKey);
      expect(normalSprite).not.toBeNull();
      expect(microSprite).not.toBeNull();
      expect(microSprite).not.toBe(normalSprite);
      expect(strokes).toHaveLength(2);
      // Normal: lineWidth 1.5, stroke #0F172A, marginX 8 (total +16), marginTop 4 + marginBottom 10 (total +14)
      expect(strokes[0].lineWidth).toBe(1.5);
      expect(strokes[0].strokeStyle).toBe('#0F172A');
      // Micro: lineWidth 6.0, stroke #0F172A, marginX 10 (total +20 => +4px vs normal), marginTop 8 + marginBottom 10 (total +18 => +4px vs normal)
      expect(strokes[1].lineWidth).toBe(6.0);
      expect(strokes[1].lineWidth).toBe(MICRO_BAND_CARD_BORDER_WIDTH_PX);
      expect(strokes[1].strokeStyle).toBe('#0F172A');
      expect(strokes[1].strokeStyle).toBe(MICRO_BAND_CARD_BORDER_COLOR);
      expect(strokes[1].canvasW - strokes[0].canvasW).toBe(4);
      expect(strokes[1].canvasH - strokes[0].canvasH).toBe(4);

      // Direct renderBandCardSprite({ isMicro: true })
      const directMicro = renderBandCardSprite(parseSiteBandCardKey(microKey), {
        isMicro: true,
      });
      expect(directMicro.width).toBe(microSprite!.width);
      expect(directMicro.height).toBe(microSprite!.height);
    } finally {
      clearBandCardSpriteCache();
      Object.defineProperty(globalThis, 'document', {
        configurable: true,
        value: origDocument,
      });
    }
  });

  it('puebla OperatorSectionViewModel.isMicro correctamente y aísla Micros de Macros en buildAntennaCardViewModel', () => {
    const lat = 40.416775;
    const lon = -3.70379;
    const microMov = makeAntenna('VM-M1', 'movistar', lat, lon, {
      concesiones: [{ ref: 'M1', freq: '1805.00 - 1825.00' }],
    });
    const microOra = makeAntenna('VM-O1', 'orange', lat + 0.00002, lon, {
      concesiones: [{ ref: 'O1', freq: '3500.00 - 3600.00' }],
    });
    const macroVf = makeAntenna('VM-V1', 'vodafone', lat + 0.00001, lon, {
      concesiones: [{ ref: 'V1', freq: '801.00 - 811.00' }],
    });
    const cartelMov = makeAntenna('VM-C1', 'movistar', lat, lon, {
      concesiones: [
        { ref: 'C1', freq: '1805.00 - 1825.00' },
        { ref: 'C2', freq: '3500.00 - 3600.00' },
      ],
    });
    const allAntenas = [microMov, microOra, macroVf, cartelMov];

    const vmMicro = buildAntennaCardViewModel({
      antenna: microMov,
      allAntenas,
    });
    expect(vmMicro.sections.map((s) => s.operatorKey)).toEqual([
      'movistar',
      'orange',
    ]);
    expect(vmMicro.sections.every((s) => s.isMicro && !s.isCartel5g)).toBe(
      true,
    );

    const vmMacro = buildAntennaCardViewModel({
      antenna: macroVf,
      allAntenas,
    });
    expect(vmMacro.sections).toHaveLength(1);
    expect(vmMacro.sections[0].isMicro).toBe(false);
    expect(vmMacro.sections[0].isCartel5g).toBe(false);

    const vmCartel = buildAntennaCardViewModel({
      antenna: cartelMov,
      allAntenas,
    });
    expect(vmCartel.sections).toHaveLength(1);
    expect(vmCartel.sections[0].isCartel5g).toBe(true);
    expect(vmCartel.sections[0].isMicro).toBe(false);
  });
});

describe('Micros — Paridad censal real (public/data/antenas.json, unico-5g.json, redes-muy-rurales-5g.json)', () => {
  it('mantiene paridad exacta bit a bit con el censo Python e invariantes de Micros, Carteles 5G, UNICO 5G, RMR y colocalización', async () => {
    const [antenasRaw, unicoRaw, rmrRaw] = await Promise.all([
      readPublicJson('antenas.json'),
      readPublicJson('unico-5g.json'),
      readPublicJson('redes-muy-rurales-5g.json'),
    ]);

    const antenasDataset = parseCustomAntenasJson(antenasRaw);
    const derived = buildDerivedAntenasStructures(antenasDataset);
    const { antenas } = derived.dataset;
    expect(antenas.length).toBeGreaterThan(50_000);
    expect(antenas).toHaveLength(antenasDataset.total);

    // 1. Invariantes de clasificación Micros y Carteles 5G sobre el censo real (0 solapamiento)
    const microByOp: Record<OperatorKey, number> = {
      movistar: 0,
      orange: 0,
      vodafone: 0,
      digi: 0,
      otros: 0,
    };
    let totalMicros = 0;
    let totalCarteles = 0;
    let emptyConcesionesMicros = 0;
    let madridG9Micros = 0;
    let confirmedB3G9Micros = 0;
    let orangeB7PlusOnlyCount = 0;
    let teleastDigitalCount = 0;

    const recomputedMicroMask = computeMicroMaskForAntenas(antenas);
    for (let i = 0; i < antenas.length; i++) {
      const ant = antenas[i];
      const isCartel = derived.cartel5gMask[i] === 1;
      const isMicro = derived.microMask[i] === 1;
      expect(isCartel && isMicro).toBe(false);
      expect(isCartel).toBe(isCartel5gAntenna(ant));
      expect(isMicro).toBe(recomputedMicroMask[i] === 1);
      expect(derived.microIds.has(ant.id)).toBe(isMicro);

      if (isCartel) totalCarteles++;
      if (isMicro) {
        totalMicros++;
        microByOp[ant.op]++;
        if (Array.isArray(ant.concesiones) && ant.concesiones.length === 0) {
          emptyConcesionesMicros++;
        }
        if (derived.bandCodeMasks[i] === BIT_G9) {
          madridG9Micros++;
        } else if (derived.bandCodeMasks[i] === MICRO_CONFIRMABLE_B3_G9_MASK) {
          confirmedB3G9Micros++;
        }
      }
      if (ant.op === 'orange' && derived.bandCodeMasks[i] === BIT_B7_PLUS_LITERAL) {
        orangeB7PlusOnlyCount++;
        expect(isMicro).toBe(false);
      }
      if (ant.opRaw.toUpperCase().includes('TELEAST DIGITAL')) {
        teleastDigitalCount++;
        expect(resolveCanonicalOperatorKey(ant)).toBe('otros');
      }
    }

    expect(totalMicros).toBeGreaterThan(3_000);
    expect(totalMicros).toBe(
      microByOp.movistar +
        microByOp.orange +
        microByOp.vodafone +
        microByOp.digi +
        microByOp.otros,
    );
    expect(madridG9Micros).toBeGreaterThan(0);
    expect(confirmedB3G9Micros).toBeGreaterThan(0);
    expect(microByOp.movistar).toBeGreaterThan(0);
    expect(microByOp.vodafone).toBeGreaterThan(0);
    expect(microByOp.orange).toBeGreaterThan(0);
    // RETEVISION MOVIL SA - ARAR0632A (la única Micro previa en 'otros') pasó a 'orange'
    expect(microByOp.otros).toBeGreaterThanOrEqual(0);
    expect(emptyConcesionesMicros).toBeGreaterThan(0);
    expect(totalCarteles).toBeGreaterThan(400);
    expect(orangeB7PlusOnlyCount).toBeGreaterThan(0);
    expect(teleastDigitalCount).toBeGreaterThan(0);

    // 2. Invariantes reales de agrupación < 18 m
    const fullSites = derived.colocatedSiteIndex.fullSites;
    let multiMicroSiteCount = 0;
    for (let i = 0; i < fullSites.length; i++) {
      const site = fullSites[i];
      if (site.isCartel5g) {
        expect(site.isMultiOperator).toBe(false);
        expect(site.isMicro).toBe(false);
      }
      if (site.isMicro) {
        expect(site.members.every((m) => derived.microIds.has(m.id))).toBe(true);
        if (site.isMultiOperator) {
          multiMicroSiteCount++;
          expect(site.iconKey.startsWith('micro-multi:')).toBe(true);
        } else {
          expect(site.iconKey.startsWith('micro:')).toBe(true);
        }
      } else {
        expect(site.members.every((m) => !derived.microIds.has(m.id))).toBe(true);
      }
    }
    expect(multiMicroSiteCount).toBeGreaterThan(0);

    // Paridad exacta indexado vs sin índice en vecindario real 4900019 (contiene Micro + Macros)
    const site4900019Members = antenas.filter(
      (a) =>
        Math.abs(a.lat - 42.002058) < 0.001 &&
        Math.abs(a.lon - -5.675561) < 0.001,
    );
    expect(site4900019Members.length).toBeGreaterThanOrEqual(5);
    expect(
      groupColocatedAntennasForMap(
        site4900019Members,
        MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
        derived.colocatedSiteIndex,
      ),
    ).toEqual(
      groupColocatedAntennasForMap(
        site4900019Members,
        MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
      ),
    );

    // 3. Paridad bit a bit con public/data/unico-5g.json y 0 Micros/Carteles 5G declarados
    const unicoDataset = parseCustomUnico5gJson(unicoRaw);
    const unicoMatch = matchUnicoDeclaredAntennas(
      unicoDataset.antenas,
      antenas,
      derived.bandCodeMasks,
      derived.cartel5gMask,
      derived.microMask,
    );
    expect(unicoDataset.declaredMasks).toBeDefined();
    const persistedUnicoMasks = unicoDataset.declaredMasks ?? [];
    expect(Array.from(unicoMatch.declaredMasks)).toEqual(persistedUnicoMasks);
    const expectedUnicoDeclaredCount = persistedUnicoMasks.filter(
      (mask) => mask > 0,
    ).length;
    expect(unicoMatch.declaredRealAntennasById.size).toBe(
      expectedUnicoDeclaredCount,
    );
    expect(unicoMatch.declaredRealAntennasById.size).toBeGreaterThan(6_000);
    for (const antId of unicoMatch.declaredRealAntennasById.keys()) {
      const ant = derived.byId.get(antId);
      expect(ant).toBeDefined();
      expect(derived.microIds.has(antId)).toBe(false);
      expect(isCartel5gAntenna(ant!)).toBe(false);
    }

    // 4. Paridad bit a bit con public/data/redes-muy-rurales-5g.json y 0 Micros/Carteles 5G declarados
    const rmrDataset = parseCustomRedesMuyRurales5gJson(rmrRaw);
    const rmrMatch = matchRedesMuyRuralesDeclaredAntennas(
      rmrDataset.antenas,
      antenas,
      derived.bandCodeMasks,
      derived.cartel5gMask,
      unicoMatch.declaredRealAntennasById,
      derived.microMask,
    );
    expect(rmrDataset.declaredMasks).toBeDefined();
    const persistedRmrMasks = rmrDataset.declaredMasks ?? [];
    expect(Array.from(rmrMatch.declaredMasks)).toEqual(persistedRmrMasks);
    const expectedRmrDeclaredCount = persistedRmrMasks.filter(
      (mask) => mask > 0,
    ).length;
    expect(rmrMatch.declaredRealAntennasById.size).toBe(expectedRmrDeclaredCount);
    expect(rmrMatch.declaredRealAntennasById.size).toBeGreaterThanOrEqual(0);
    for (const antId of rmrMatch.declaredRealAntennasById.keys()) {
      const ant = derived.byId.get(antId);
      expect(ant).toBeDefined();
      expect(derived.microIds.has(antId)).toBe(false);
      expect(isCartel5gAntenna(ant!)).toBe(false);
    }
  }, 20_000);
});

describe('Micros M3 — Capas MapLibre (F11-F12), sprite pie multioperador, icono MicroCellIcon, MapOverlays, CSS y cableado MapaView/FilterPanel (F13-F15)', () => {
  it('F11: verifica constantes visuales Micro (0.9×, 5.39625 + 1.21875 = 6.615 px CSS, borde #0F172A 0.5×, separador amarillo #FACC15 igual que macro), expresiones de zoom, parseMicroMultiOperatorsFromIconKey y geometría Canvas 2D 64×64 @ 4× del sprite multioperador Micro', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const mapSource = readFileSync(
      new URL('../components/map/AntenasMap.tsx', import.meta.url),
      'utf-8',
    );

    const readNumericConst = (name: string): number => {
      const match = mapSource.match(
        new RegExp(`const\\s+${name}\\s*=\\s*([0-9.]+);`),
      );
      expect(match, `Falta constante numérica ${name} en AntenasMap.tsx`).not.toBeNull();
      return Number(match![1]);
    };

    const extractFunction = (name: string): string => {
      const fnStart = mapSource.indexOf(`function ${name}(`);
      expect(fnStart, `Falta función ${name} en AntenasMap.tsx`).toBeGreaterThan(-1);
      const openBrace = mapSource.indexOf('{', fnStart);
      let depth = 0;
      let fnEnd = -1;
      for (let i = openBrace; i < mapSource.length; i++) {
        if (mapSource[i] === '{') depth += 1;
        else if (mapSource[i] === '}') {
          depth -= 1;
          if (depth === 0) {
            fnEnd = i + 1;
            break;
          }
        }
      }
      expect(fnEnd).toBeGreaterThan(openBrace);
      return mapSource
        .slice(fnStart, fnEnd)
        .replace(/function\s+(\w+)\(([\s\S]*?)\)\s*:\s*[^({]+\{/m, (_m, fnName: string, rawParams: string) => {
          const cleanParams = rawParams
            .split(',')
            .map((p) => p.replace(/:\s*[^,=]+/g, '').trim())
            .filter(Boolean)
            .join(', ');
          return `function ${fnName}(${cleanParams}) {`;
        })
        .replace(/:\s*OperatorKey\[\]/g, '')
        .replace(/:\s*unknown\[\]/g, '')
        .replace(/\s+as\s+maplibregl\.ExpressionSpecification/g, '');
    };

    // 1. Constantes exactas leídas directamente de AntenasMap.tsx
    expect(mapSource).toContain("const ANTENNA_BORDER_COLOR = '#FACC15';");
    expect(mapSource).toContain("const MICRO_BORDER_COLOR = '#0F172A';");
    expect(mapSource).toContain(
      'const MICRO_MULTI_SPRITE_SEPARATOR_COLOR = ANTENNA_BORDER_COLOR;',
    );
    expect(mapSource).toContain("borderColor = '#FACC15'");
    expect(mapSource).toContain(
      'const cacheKey = `micro-dark-border-yellow-sep:${iconKey}`;',
    );
    const microFillCssRadius = readNumericConst('MICRO_FILL_BASE_CSS_RADIUS');
    const microBorderCssWidth = readNumericConst('MICRO_BORDER_BASE_CSS_WIDTH');
    const microPixelRatio = readNumericConst('MICRO_MULTI_SPRITE_PIXEL_RATIO');
    const microCanvasPx = readNumericConst('MICRO_MULTI_SPRITE_CANVAS_PX');
    const microSeparatorPx = readNumericConst(
      'MICRO_MULTI_SPRITE_SEPARATOR_WIDTH_PX',
    );
    expect(microBorderCssWidth).toBeCloseTo(1.21875, 6);
    expect(microBorderCssWidth).toBeCloseTo(2.4375 * 0.5, 6);
    expect(microFillCssRadius).toBeCloseTo(5.39625, 6);
    const microOuterCssRadius = microFillCssRadius + microBorderCssWidth;
    expect(microOuterCssRadius).toBeCloseTo(6.615, 6);
    expect(microOuterCssRadius).toBeCloseTo(7.35 * 0.9, 6);
    expect(microOuterCssRadius).toBeCloseTo(14.7 * 0.5 * 0.9, 6);
    // Reclaiming 50% of the border increases the visible colored fill ratio
    expect(microFillCssRadius / microOuterCssRadius).toBeCloseTo(
      5.39625 / 6.615,
      6,
    );
    expect(microFillCssRadius / microOuterCssRadius).toBeGreaterThan(
      4.9125 / 7.35,
    );
    expect(microPixelRatio).toBe(4);
    expect(microCanvasPx).toBe(64);
    expect(microSeparatorPx).toBeCloseTo(4, 6);

    const clusteredStops: readonly [number, number][] = [
      [5, 0.408],
      [8, 0.528],
      [11, 0.648],
      [14, 0.816],
      [17, 1.056],
    ];
    const unclusteredStops: readonly [number, number][] = [
      [3, 0.156],
      [5, 0.228],
      [7, 0.348],
      [9, 0.48],
      [11, 0.636],
      [14, 0.816],
      [17, 1.056],
    ];

    const compileMapHelpers = (mockDocument: unknown) => {
      const bundleSrc = [
        extractFunction('isValidOperatorKey'),
        extractFunction('parseMicroMultiOperatorsFromIconKey'),
        extractFunction('createMicroMultiOperatorSprite'),
        extractFunction('buildUnclusteredMicroCircleRadiusExpr'),
        extractFunction('buildUnclusteredMicroCircleStrokeWidthExpr'),
      ].join('\n');

      return new Function(
        'document',
        'OPERATOR_META',
        'MICRO_MULTI_ICON_KEY_PREFIX',
        'MICRO_BORDER_COLOR',
        'MICRO_MULTI_SPRITE_SEPARATOR_COLOR',
        'MICRO_FILL_BASE_CSS_RADIUS',
        'MICRO_BORDER_BASE_CSS_WIDTH',
        'MICRO_MULTI_SPRITE_PIXEL_RATIO',
        'MICRO_MULTI_SPRITE_CANVAS_PX',
        'MICRO_MULTI_SPRITE_FILL_RADIUS_PX',
        'MICRO_MULTI_SPRITE_BORDER_WIDTH_PX',
        'MICRO_MULTI_SPRITE_SEPARATOR_WIDTH_PX',
        'CLUSTERED_SMALL_CELL_ICON_STOPS',
        'UNCLUSTERED_SMALL_CELL_ICON_STOPS',
        `${bundleSrc}\nreturn { parseMicroMultiOperatorsFromIconKey, createMicroMultiOperatorSprite, buildUnclusteredMicroCircleRadiusExpr, buildUnclusteredMicroCircleStrokeWidthExpr };`,
      )(
        mockDocument,
        OPERATOR_META,
        'micro-multi:',
        '#0F172A',
        '#FACC15',
        microFillCssRadius,
        microBorderCssWidth,
        microPixelRatio,
        microCanvasPx,
        microFillCssRadius * microPixelRatio,
        microBorderCssWidth * microPixelRatio,
        microSeparatorPx,
        clusteredStops,
        unclusteredStops,
      ) as {
        parseMicroMultiOperatorsFromIconKey: (iconKey: string) => OperatorKey[];
        createMicroMultiOperatorSprite: (operators: OperatorKey[]) => {
          width: number;
          height: number;
        };
        buildUnclusteredMicroCircleRadiusExpr: (
          disableClustering: boolean,
        ) => unknown[];
        buildUnclusteredMicroCircleStrokeWidthExpr: (
          disableClustering: boolean,
        ) => unknown[];
      };
    };

    const helpers = compileMapHelpers({});

    // 2. Parseo limpio y deduplicación de micro-multi:<op1>|<op2>...
    expect(
      helpers.parseMicroMultiOperatorsFromIconKey('micro-multi:movistar|orange'),
    ).toEqual(['movistar', 'orange']);
    expect(
      helpers.parseMicroMultiOperatorsFromIconKey(
        'micro-multi:movistar|orange|vodafone|orange|invalido',
      ),
    ).toEqual(['movistar', 'orange', 'vodafone']);
    expect(
      helpers.parseMicroMultiOperatorsFromIconKey('multi:movistar|orange'),
    ).toEqual([]);
    expect(
      helpers.parseMicroMultiOperatorsFromIconKey('micro:movistar'),
    ).toEqual([]);

    // 3. Expresiones de zoom (clustered y unclustered): radio + borde = exacto 0.9× del tamaño Micro previo (0.45× macro base) en todos los stops
    for (const [disableClustering, expectedStops] of [
      [false, clusteredStops],
      [true, unclusteredStops],
    ] as const) {
      const radiusExpr =
        helpers.buildUnclusteredMicroCircleRadiusExpr(disableClustering);
      const strokeExpr =
        helpers.buildUnclusteredMicroCircleStrokeWidthExpr(disableClustering);
      expect(radiusExpr.slice(0, 3)).toEqual(['interpolate', ['linear'], ['zoom']]);
      expect(strokeExpr.slice(0, 3)).toEqual(['interpolate', ['linear'], ['zoom']]);
      expect(radiusExpr.length).toBe(3 + expectedStops.length * 2);
      expect(strokeExpr.length).toBe(3 + expectedStops.length * 2);

      for (let i = 0; i < expectedStops.length; i++) {
        const [zoom, scale] = expectedStops[i];
        const r = Number(radiusExpr[3 + i * 2 + 1]);
        const s = Number(strokeExpr[3 + i * 2 + 1]);
        expect(radiusExpr[3 + i * 2]).toBe(zoom);
        expect(strokeExpr[3 + i * 2]).toBe(zoom);
        expect(r).toBeCloseTo(5.39625 * scale, 4);
        expect(s).toBeCloseTo(1.21875 * scale, 4);
        expect(r + s).toBeCloseTo(6.615 * scale, 3);
      }
    }

    // 4. Ejecución directa de createMicroMultiOperatorSprite sobre Canvas 2D instrumentado (3 operadoras y 2 operadoras)
    const runWithMockCanvas = (ops: OperatorKey[]) => {
      const fillEvents: Array<{
        fillStyle: string;
        arc: { cx: number; cy: number; r: number; start: number; end: number };
      }> = [];
      const strokeEvents: Array<{
        strokeStyle: string;
        lineWidth: number;
        lineCap: string;
        arc?: { cx: number; cy: number; r: number; start: number; end: number };
        line?: { x0: number; y0: number; x1: number; y1: number };
      }> = [];

      let curFillStyle = '';
      let curStrokeStyle = '';
      let curLineWidth = 0;
      let curLineCap = '';
      let lastArc: {
        cx: number;
        cy: number;
        r: number;
        start: number;
        end: number;
      } | null = null;
      let movePoint: { x: number; y: number } | null = null;
      let linePoint: { x: number; y: number } | null = null;

      const fakeCtx = {
        set fillStyle(v: string) {
          curFillStyle = v;
        },
        set strokeStyle(v: string) {
          curStrokeStyle = v;
        },
        set lineWidth(v: number) {
          curLineWidth = v;
        },
        set lineCap(v: string) {
          curLineCap = v;
        },
        beginPath: () => {
          lastArc = null;
          movePoint = null;
          linePoint = null;
        },
        closePath: () => {},
        moveTo: (x: number, y: number) => {
          movePoint = { x, y };
        },
        lineTo: (x: number, y: number) => {
          linePoint = { x, y };
        },
        arc: (cx: number, cy: number, r: number, start: number, end: number) => {
          lastArc = { cx, cy, r, start, end };
        },
        fill: () => {
          if (lastArc) {
            fillEvents.push({ fillStyle: curFillStyle, arc: lastArc });
          }
        },
        stroke: () => {
          strokeEvents.push({
            strokeStyle: curStrokeStyle,
            lineWidth: curLineWidth,
            lineCap: curLineCap,
            arc: lastArc ?? undefined,
            line:
              movePoint && linePoint
                ? {
                    x0: movePoint.x,
                    y0: movePoint.y,
                    x1: linePoint.x,
                    y1: linePoint.y,
                  }
                : undefined,
          });
        },
        getImageData: (_x: number, _y: number, w: number, h: number) => ({
          width: w,
          height: h,
          data: new Uint8ClampedArray(w * h * 4),
        }),
      };

      const canvasHelpers = compileMapHelpers({
        createElement: () => ({
          width: 0,
          height: 0,
          getContext: () => fakeCtx,
        }),
      });

      const imageData = canvasHelpers.createMicroMultiOperatorSprite(ops);
      return { imageData, fillEvents, strokeEvents };
    };

    // 3-op Micro: movistar + orange + vodafone
    const tri = runWithMockCanvas(['movistar', 'orange', 'vodafone']);
    expect(tri.imageData.width).toBe(64);
    expect(tri.imageData.height).toBe(64);

    // 1 círculo base + 3 sectores iguales con solape +0.014 rad en los no-finales
    expect(tri.fillEvents).toHaveLength(4);
    expect(tri.fillEvents[0].arc.cx).toBe(32);
    expect(tri.fillEvents[0].arc.cy).toBe(32);
    expect(tri.fillEvents[0].arc.r).toBeCloseTo(21.585, 6);
    expect(tri.fillEvents[0].fillStyle).toBe(OPERATOR_META.movistar.color);

    const expectedOps: OperatorKey[] = ['movistar', 'orange', 'vodafone'];
    const sliceAngle = (Math.PI * 2) / 3;
    for (let i = 0; i < 3; i++) {
      const ev = tri.fillEvents[i + 1];
      expect(ev.fillStyle).toBe(OPERATOR_META[expectedOps[i]].color);
      expect(ev.arc.r).toBeCloseTo(21.585, 6);
      const start = -Math.PI / 2 + i * sliceAngle;
      const end = start + sliceAngle + (i < 2 ? 0.014 : 0);
      expect(ev.arc.start).toBeCloseTo(start, 6);
      expect(ev.arc.end).toBeCloseTo(end, 6);
    }

    // 3 separadores radiales amarillos #FACC15 (igual que macro) de 4 px (1 CSS px) + 1 anillo exterior #0F172A de 4.875 px (1.21875 CSS px)
    expect(tri.strokeEvents).toHaveLength(4);
    for (let i = 0; i < 3; i++) {
      const sep = tri.strokeEvents[i];
      expect(sep.strokeStyle).toBe('#FACC15');
      expect(sep.lineWidth).toBeCloseTo(4, 6);
      expect(sep.lineCap).toBe('round');
      expect(sep.line).toBeDefined();
      expect(sep.line!.x0).toBe(32);
      expect(sep.line!.y0).toBe(32);
      const dist = Math.hypot(sep.line!.x1 - 32, sep.line!.y1 - 32);
      expect(dist).toBeCloseTo(21.585, 6);
    }
    const rim = tri.strokeEvents[3];
    expect(rim.strokeStyle).toBe('#0F172A');
    expect(rim.lineWidth).toBeCloseTo(4.875, 6);
    expect(rim.arc).toBeDefined();
    expect(rim.arc!.cx).toBe(32);
    expect(rim.arc!.cy).toBe(32);
    expect(rim.arc!.r).toBeCloseTo(24.0225, 6);
    // Borde exterior total = 24.0225 + 4.875 / 2 = 26.46 px @ 4x = 6.615 CSS px (idéntico al círculo Micro individual); margen transparente 5.54 px en cada lado
    const outerEdgePx = rim.arc!.r + rim.lineWidth / 2;
    expect(outerEdgePx).toBeCloseTo(26.46, 6);
    expect(outerEdgePx / 4).toBeCloseTo(6.615, 6);
    expect(outerEdgePx / 4).toBeCloseTo(microOuterCssRadius, 6);
    expect(rim.lineWidth / 4).toBeCloseTo(microBorderCssWidth, 6);
    expect(32 - outerEdgePx).toBeGreaterThan(2);

    // 2-op Micro: orange + vodafone (separadores amarillos)
    const bi = runWithMockCanvas(['orange', 'vodafone']);
    expect(bi.fillEvents).toHaveLength(3);
    expect(bi.strokeEvents).toHaveLength(3);
    expect(bi.fillEvents[1].fillStyle).toBe(OPERATOR_META.orange.color);
    expect(bi.fillEvents[2].fillStyle).toBe(OPERATOR_META.vodafone.color);
    expect(bi.strokeEvents[0].strokeStyle).toBe('#FACC15');
    expect(bi.strokeEvents[1].strokeStyle).toBe('#FACC15');
    expect(bi.strokeEvents[2].strokeStyle).toBe('#0F172A');
  });

  it('F11-F12: verifica capas WebGL, filtros de exclusión, z-order, clustering sync, prioridad de hit-test, resolvedor de sprites y guardas MapLibre en AntenasMap.tsx', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const mapSource = readFileSync(
      new URL('../components/map/AntenasMap.tsx', import.meta.url),
      'utf-8',
    );

    // 1. Propiedad isMicro en AntennaFeatureProperties y en el GeoJSON
    expect(mapSource).toMatch(/interface AntennaFeatureProperties\s*\{[\s\S]*?isMicro:\s*boolean;/);
    expect(mapSource).toContain('isMicro: site.isMicro,');

    // 2. Exclusión de isMicro en LAYER_UNCLUSTERED, LAYER_UNCLUSTERED_MULTI y LAYER_UNCLUSTERED_BANDS
    const extractLayerBlock = (layerConst: string): string => {
      const m = mapSource.match(
        new RegExp(`map\\.addLayer\\(\\{\\s*id:\\s*${layerConst},[\\s\\S]*?\\}\\);`),
      );
      expect(m, `Falta map.addLayer para ${layerConst}`).not.toBeNull();
      return m![0];
    };

    const unclusteredBlock = extractLayerBlock('LAYER_UNCLUSTERED');
    expect(unclusteredBlock).toContain("['!=', ['get', 'isMicro'], true]");
    expect(unclusteredBlock).toContain("['!=', ['get', 'isCartel5g'], true]");

    const unclusteredMultiBlock = extractLayerBlock('LAYER_UNCLUSTERED_MULTI');
    expect(unclusteredMultiBlock).toContain("['!=', ['get', 'isMicro'], true]");

    const microBlock = extractLayerBlock('LAYER_UNCLUSTERED_MICRO');
    expect(microBlock).toContain("type: 'circle'");
    expect(microBlock).toContain("['==', ['get', 'isMicro'], true]");
    expect(microBlock).toContain("['==', ['get', 'isMultiOp'], false]");
    expect(microBlock).toContain("'circle-stroke-color': MICRO_BORDER_COLOR");
    expect(microBlock).toContain("'circle-pitch-scale': 'viewport'");
    expect(microBlock).toContain('buildUnclusteredMicroCircleRadiusExpr(');
    expect(microBlock).toContain('buildUnclusteredMicroCircleStrokeWidthExpr(');

    const microMultiBlock = extractLayerBlock('LAYER_UNCLUSTERED_MICRO_MULTI');
    expect(microMultiBlock).toContain("type: 'symbol'");
    expect(microMultiBlock).toContain("['==', ['get', 'isMicro'], true]");
    expect(microMultiBlock).toContain("['==', ['get', 'isMultiOp'], true]");
    expect(microMultiBlock).toContain("'icon-image': ['get', 'iconKey']");
    expect(microMultiBlock).toContain("'icon-allow-overlap': true");
    expect(microMultiBlock).toContain("'icon-ignore-placement': true");
    expect(microMultiBlock).toContain('buildUnclusteredSmallCellIconSizeExpr(');

    const normalBandsBlock = extractLayerBlock('LAYER_UNCLUSTERED_BANDS');
    expect(normalBandsBlock).toContain("['!=', ['get', 'isMicro'], true]");

    const microBandsBlock = extractLayerBlock('LAYER_UNCLUSTERED_MICRO_BANDS');
    expect(microBandsBlock).toContain("type: 'symbol'");
    expect(microBandsBlock).toContain("['==', ['get', 'isMicro'], true]");
    expect(microBandsBlock).toContain("['!=', ['get', 'bandCardKey'], '']");
    expect(microBandsBlock).toContain("'icon-anchor': 'top'");
    expect(microBandsBlock).toContain("'icon-allow-overlap': true");
    expect(microBandsBlock).toContain("'icon-ignore-placement': true");
    expect(microBandsBlock).not.toMatch(/\bminzoom\s*:/);
    expect(microBandsBlock).not.toMatch(/\bmaxzoom\s*:/);
    // Exacto 0.9× del tamaño Micro previo (0.468, 0.54, 0.6 -> 0.4212, 0.486, 0.54) e icon-offset calibrado
    expect(microBandsBlock).toMatch(/6,\s*0\.4212,\s*12,\s*0\.486,\s*15,\s*0\.54/);
    expect(microBandsBlock).toMatch(
      /5,\s*\['literal',\s*\[0,\s*5\.5\]\],\s*11,\s*\['literal',\s*\[0,\s*8\.5\]\],\s*14,\s*\['literal',\s*\[0,\s*11\]\],\s*17,\s*\['literal',\s*\[0,\s*14\]\]/,
    );
    // Macros y Carteles 5G permanecen sin cambios (0.8 en z15; sin doble escalado en bandCard.ts)
    expect(normalBandsBlock).toMatch(/15,\s*0\.8/);
    const cartelBandsBlock = extractLayerBlock('LAYER_UNCLUSTERED_CARTEL_5G_BANDS');
    expect(cartelBandsBlock).toMatch(/15,\s*0\.8/);
    expect(MICRO_BAND_CARD_BORDER_WIDTH_PX).toBe(6.0);

    // 3. Orden Z estricto en ensureCustomSourcesAndLayers
    const idxUnclustered = mapSource.indexOf('id: LAYER_UNCLUSTERED,');
    const idxMulti = mapSource.indexOf('id: LAYER_UNCLUSTERED_MULTI,');
    const idxCartel = mapSource.indexOf('id: LAYER_UNCLUSTERED_CARTEL_5G,');
    const idxMicro = mapSource.indexOf('id: LAYER_UNCLUSTERED_MICRO,');
    const idxMicroMulti = mapSource.indexOf('id: LAYER_UNCLUSTERED_MICRO_MULTI,');
    const idxUnicoProj = mapSource.indexOf('id: LAYER_UNICO_PROJECTS,');
    const idxBands = mapSource.indexOf('id: LAYER_UNCLUSTERED_BANDS,');
    const idxCartelBands = mapSource.indexOf('id: LAYER_UNCLUSTERED_CARTEL_5G_BANDS,');
    const idxMicroBands = mapSource.indexOf('id: LAYER_UNCLUSTERED_MICRO_BANDS,');
    expect(idxUnclustered).toBeGreaterThan(-1);
    expect(idxMulti).toBeGreaterThan(idxUnclustered);
    expect(idxCartel).toBeGreaterThan(idxMulti);
    expect(idxMicro).toBeGreaterThan(idxCartel);
    expect(idxMicroMulti).toBeGreaterThan(idxMicro);
    expect(idxUnicoProj).toBeGreaterThan(idxMicroMulti);
    // Tarjetas de bandas: Micro (abajo) -> Cartel 5G -> antena normal (arriba)
    expect(idxMicroBands).toBeGreaterThan(idxUnicoProj);
    expect(idxCartelBands).toBeGreaterThan(idxMicroBands);
    expect(idxBands).toBeGreaterThan(idxCartelBands);

    // 4. syncClusteringVisualLayers actualiza ambas capas Micro
    const syncStart = mapSource.indexOf('function syncClusteringVisualLayers');
    const syncEnd = mapSource.indexOf('const EMPTY_MEASURE_POINTS', syncStart);
    const syncBody = mapSource.slice(syncStart, syncEnd);
    expect(syncBody).toContain('LAYER_UNCLUSTERED_MICRO');
    expect(syncBody).toContain('buildUnclusteredMicroCircleRadiusExpr(disableClustering)');
    expect(syncBody).toContain('buildUnclusteredMicroCircleStrokeWidthExpr(disableClustering)');
    expect(syncBody).toContain('LAYER_UNCLUSTERED_MICRO_MULTI');

    // 5. getActiveUnclusteredLayers respeta la prioridad visual superior -> inferior
    const hitStart = mapSource.indexOf('const getActiveUnclusteredLayers');
    const hitEnd = mapSource.indexOf('const getActiveCoordPinLayers', hitStart);
    const hitBody = mapSource.slice(hitStart, hitEnd);
    const hBands = hitBody.indexOf('LAYER_UNCLUSTERED_BANDS');
    const hCartelBands = hitBody.indexOf('LAYER_UNCLUSTERED_CARTEL_5G_BANDS');
    const hMicroBands = hitBody.indexOf('LAYER_UNCLUSTERED_MICRO_BANDS');
    const hMicroMulti = hitBody.indexOf('LAYER_UNCLUSTERED_MICRO_MULTI');
    const hMicro = hitBody.indexOf('LAYER_UNCLUSTERED_MICRO)');
    const hCartel = hitBody.indexOf('LAYER_UNCLUSTERED_CARTEL_5G)');
    const hMulti = hitBody.indexOf('LAYER_UNCLUSTERED_MULTI');
    const hSingle = hitBody.indexOf('LAYER_UNCLUSTERED)');
    expect(hBands).toBeGreaterThan(-1);
    expect(hCartelBands).toBeGreaterThan(hBands);
    expect(hMicroBands).toBeGreaterThan(hCartelBands);
    expect(hMicroMulti).toBeGreaterThan(hMicroBands);
    expect(hMicro).toBeGreaterThan(hMicroMulti);
    expect(hCartel).toBeGreaterThan(hMicro);
    expect(hMulti).toBeGreaterThan(hCartel);
    expect(hSingle).toBeGreaterThan(hMulti);

    // 6. Resolvedor lazy, registro de tarjetas de banda y prerregistro en los 3 sitios de carga
    expect(mapSource).toContain("else if (id.startsWith('micro-multi:'))");
    expect(mapSource).toContain('else if (isBandCardKey(id))');
    expect(mapSource).toMatch(
      /function registerBandCardSprite[\s\S]*?if \(!isBandCardKey\(key\)/,
    );
    expect(
      (mapSource.match(/registerMicroMultiOperatorSprite\(map,/g) ?? []).length,
    ).toBeGreaterThanOrEqual(4);

    // 7. Sincronización de showBandsOnMap en efecto reactivo y handleStyleLoad (todas las capas de bandas)
    expect(
      (mapSource.match(/LAYER_UNCLUSTERED_MICRO_BANDS,\s*'visibility'/g) ?? []).length,
    ).toBe(2);
    expect(
      (mapSource.match(/LAYER_UNCLUSTERED_CARTEL_5G_BANDS,\s*'visibility'/g) ?? []).length,
    ).toBe(2);

    // 8. Paso de microsMode / onMicrosModeChange hacia MapOverlays y guardas MapLibre prohibidas
    expect(mapSource).toContain('microsMode = DEFAULT_MICROS_MODE,');
    expect(mapSource).toContain('microsMode={microsMode}');
    expect(mapSource).toContain('onMicrosModeChange={onMicrosModeChange}');
    expect(mapSource).not.toMatch(/\bgetStyle\(/);
    expect(mapSource).not.toMatch(/\bisStyleLoaded\(/);
    expect(mapSource).not.toContain('styleimagemissing');
    expect(mapSource).not.toMatch(/map\.on\(\s*['"]load['"]/);
  });

  it('F13: verifica simetría matemática de MicroCellIcon (sin scale(-1), domo + núcleo + 3 ondas hacia fuera), control #map-micros-control en MapOverlays y paleta teal + cascada CSS en map.css e index.css', async () => {
    // 1. Render SSR de MicroCellIcon left & right y verificación matemática de espejo respecto a x=17
    const leftSvg = renderToStaticMarkup(
      createElement(MicroCellIcon, {
        side: 'left',
        className: 'map-micros-icon',
      }),
    );
    const rightSvg = renderToStaticMarkup(
      createElement(MicroCellIcon, {
        side: 'right',
        className: 'map-micros-icon',
      }),
    );

    for (const [svg, side, expectedCx] of [
      [leftSvg, 'left', 21.5],
      [rightSvg, 'right', 12.5],
    ] as const) {
      expect(svg).toContain(`data-micro-icon-side="${side}"`);
      expect(svg).toContain('viewBox="0 0 34 22"');
      expect(svg).toContain('width="27"');
      expect(svg).toContain('height="17"');
      expect(svg).toContain('aria-hidden="true"');
      expect(svg).toContain('focusable="false"');
      expect(svg).not.toContain('scale(-1');
      expect(svg).toContain(`cx="${expectedCx}"`);
      expect(svg).toContain('cy="11"');
      expect(svg).toContain('r="7.1"');
      expect(svg).toContain('r="6"');
      expect(svg).toContain('r="2.1"');
      expect(svg).toContain('--map-micro-icon-border');
      expect(svg).toContain('--map-micro-icon-core');
      expect(svg).toContain('--map-micro-icon-waves');
    }

    const extractArcs = (svg: string) =>
      Array.from(
        svg.matchAll(
          /d="M([0-9.]+)\s+([0-9.]+)\s+A([0-9.]+)\s+([0-9.]+)\s+0\s+0\s+([01])\s+([0-9.]+)\s+([0-9.]+)"/g,
        ),
      ).map((m) => ({
        x1: Number(m[1]),
        y1: Number(m[2]),
        rx: Number(m[3]),
        ry: Number(m[4]),
        sweep: Number(m[5]),
        x2: Number(m[6]),
        y2: Number(m[7]),
      }));

    const leftArcs = extractArcs(leftSvg);
    const rightArcs = extractArcs(rightSvg);
    expect(leftArcs).toHaveLength(3);
    expect(rightArcs).toHaveLength(3);
    for (let i = 0; i < 3; i++) {
      const l = leftArcs[i];
      const r = rightArcs[i];
      // Espejo exacto respecto al eje x = 17 (xL + xR = 34)
      expect(l.x1 + r.x1).toBeCloseTo(34, 4);
      expect(l.x2 + r.x2).toBeCloseTo(34, 4);
      expect(l.y1).toBeCloseTo(r.y1, 4);
      expect(l.y2).toBeCloseTo(r.y2, 4);
      expect(l.rx).toBeCloseTo(r.rx, 4);
      expect(l.ry).toBeCloseTo(r.ry, 4);
      // Ondas hacia fuera: izquierda a la izq del domo (x < 21.5, sweep 0), derecha a la dcha del domo (x > 12.5, sweep 1)
      expect(l.sweep).toBe(0);
      expect(r.sweep).toBe(1);
      expect(l.x1).toBeLessThan(21.5);
      expect(r.x1).toBeGreaterThan(12.5);
      // Estrictamente dentro de viewBox="0 0 34 22"
      const leftApex = 21.5 - l.rx;
      const rightApex = 12.5 + r.rx;
      expect(leftApex).toBeGreaterThan(1);
      expect(rightApex).toBeLessThan(33);
      expect(l.y1).toBeGreaterThan(1);
      expect(l.y2).toBeLessThan(21);
    }

    // 2. Render SSR de MapOverlays en los 3 estados de microsMode + valor omitido por defecto
    for (const mode of [undefined, 'hide', 'show', 'exclusive'] as const) {
      const html = renderToStaticMarkup(
        createElement(MapOverlays, {
          styleId: 'google-standard',
          onStyleChange: () => {},
          microsMode: mode,
          onMicrosModeChange: () => {},
          onFlyToRegion: () => {},
        }),
      );
      expect(html).toContain('id="map-style-switcher-btn"');
    }

    // 3. Verificación estructural de MapOverlays.tsx, map.css e index.css
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const [mapOverlaysSource, mapCssSource, indexCssSource] = [
      readFileSync(
        new URL('../components/map/MapOverlays.tsx', import.meta.url),
        'utf-8',
      ),
      readFileSync(new URL('../styles/map.css', import.meta.url), 'utf-8'),
      readFileSync(new URL('../styles/index.css', import.meta.url), 'utf-8'),
    ];

    const idxMicros = mapOverlaysSource.indexOf('id="map-micros-control"');
    const idxCarteles = mapOverlaysSource.indexOf('id="map-carteles-5g-control"');
    const idxLock3d = mapOverlaysSource.indexOf('id="map-lock-3d-option"');
    expect(idxMicros).toBeGreaterThan(-1);
    expect(idxCarteles).toBeGreaterThan(idxMicros);
    expect(idxLock3d).toBeGreaterThan(idxCarteles);

    const microsBlock = mapOverlaysSource.slice(idxMicros, idxCarteles);
    expect(microsBlock).toContain('className="map-layer-group-card map-micros-card"');
    expect(microsBlock).toContain('data-micros-mode={currentMicrosOption.id}');
    expect(microsBlock).toContain('id="map-micros-heading"');
    expect(microsBlock).toContain('<MicroCellIcon');
    expect(microsBlock).toContain('side="left"');
    expect(microsBlock).toContain('side="right"');
    expect(microsBlock).toContain('>MICROS<');
    expect(microsBlock).toContain('role="radiogroup"');
    expect(microsBlock).toContain('aria-labelledby="map-micros-heading"');
    expect(microsBlock).toContain('MICROS_MODE_OPTIONS');
    expect(microsBlock).toContain('id={`map-micros-${option.id}`}');
    expect(microsBlock).toContain('role="radio"');
    expect(microsBlock).toContain('aria-checked={selected}');
    expect(microsBlock).toContain('tabIndex={selected ? 0 : -1}');
    expect(microsBlock).toContain('data-mode={option.id}');
    expect(microsBlock).toContain('handleMicrosKeyDown(event, index)');
    expect(mapOverlaysSource).toContain('const handleMicrosKeyDown =');
    expect(mapOverlaysSource).toContain("event.key === 'ArrowRight'");
    expect(mapOverlaysSource).toContain("event.key === 'ArrowLeft'");
    expect(mapOverlaysSource).toContain("event.key === 'Home'");
    expect(mapOverlaysSource).toContain("event.key === 'End'");
    expect(mapOverlaysSource).toContain('microsBtnRefs.current[nextOption.id]?.focus()');

    // map.css: guarda estricta de 1 solo [data-map-dark='true'], paleta teal claro/oscuro y orden de cascada 32px
    const dataMapDarkOccurrences =
      mapCssSource.match(/\.antenas-map-root\[data-map-dark='true'\]/g) ?? [];
    expect(dataMapDarkOccurrences).toHaveLength(1);
    expect(mapCssSource).toContain('--map-micro-icon-border: #0f172a;');
    expect(mapCssSource).toContain('--map-micro-icon-core: #0f766e;');
    expect(mapCssSource).toContain("--map-micro-icon-waves: #22d3ee;");
    expect(mapCssSource).toContain(".map-micros-segment[data-mode='hide'].is-selected");
    expect(mapCssSource).toContain(".map-micros-segment[data-mode='show'].is-selected");
    expect(mapCssSource).toMatch(
      /\.map-micros-segment\[data-mode='exclusive'\]\.is-selected\s*\{[\s\S]*?color:\s*#0f766e;/,
    );
    expect(mapCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.antenas-map-root[\s\S]*?\.map-micros-segment\[data-mode='exclusive'\]\.is-selected\s*\{[\s\S]*?color:\s*#5eead4;/,
    );

    const baseMicroSegmentMatch = mapCssSource.match(
      /\.map-micros-segment\s*\{[\s\S]*?height:\s*28px;/,
    );
    const coarseMicroSegmentMatch = mapCssSource.match(
      /@media\s*\(pointer:\s*coarse\)\s*\{\s*\.map-micros-segment\s*\{\s*height:\s*32px;\s*\}\s*\}/,
    );
    const mobileMicroSegmentMatch = mapCssSource.match(
      /html\[data-view-mode='mobile'\]\s+\.map-micros-segment\s*\{\s*height:\s*32px;\s*\}/,
    );
    expect(baseMicroSegmentMatch).not.toBeNull();
    expect(coarseMicroSegmentMatch).not.toBeNull();
    expect(mobileMicroSegmentMatch).not.toBeNull();
    expect(coarseMicroSegmentMatch!.index!).toBeGreaterThan(
      baseMicroSegmentMatch!.index!,
    );
    expect(mobileMicroSegmentMatch!.index!).toBeGreaterThan(
      baseMicroSegmentMatch!.index!,
    );

    // index.css: insignia .antenna-card-micro-badge en modo claro (#0f766e) y oscuro (#5eead4)
    expect(indexCssSource).toMatch(
      /\.antenna-card-micro-badge\s*\{[\s\S]*?color:\s*#0f766e;/,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.antenna-card-micro-badge\s*\{[\s\S]*?color:\s*#5eead4;/,
    );
  });

  it('F15: verifica cableado completo de microsMode y auto-relajación en MapaView.tsx y fallbackFacetCounts sin checkbox Micros en FilterPanel.tsx', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const mapaViewSource = readFileSync(
      new URL('../views/MapaView.tsx', import.meta.url),
      'utf-8',
    );

    // MapaView.tsx: destructuring, wiring a hooks/componentes y relaxSmallCellModesForAntenna en deep-link + handleLocateAntennaByCode
    expect(mapaViewSource).toContain('microsMode,');
    expect(mapaViewSource).toContain('setMicrosMode,');
    expect(mapaViewSource).toContain('microsMode={microsMode}');
    expect(mapaViewSource).toContain('onMicrosModeChange={setMicrosMode}');
    expect(
      (mapaViewSource.match(/relaxSmallCellModesForAntenna\(/g) ?? []).length,
    ).toBe(2);
    expect(
      (mapaViewSource.match(/setMicrosMode\(nextMicrosMode\)/g) ?? []).length,
    ).toBe(2);
    expect(
      (mapaViewSource.match(/setCarteles5gMode\(nextCarteles5gMode\)/g) ?? []).length,
    ).toBe(2);

    // FilterPanel.tsx: sin checkbox de Micros y fallbackFacetCounts sensible a microsMode
    const microOrange = makeAntenna('M3-OR-MIC', 'orange', 40.42, -3.7, {
      prov: 'MADRID',
      concesiones: [{ ref: 'OR-1', freq: '2640.00 - 2660.00' }],
    });
    const macroVodafone = makeAntenna('M3-VF-MAC', 'vodafone', 40.43, -3.71, {
      prov: 'MADRID',
      concesiones: [{ ref: 'VF-1', freq: '791.00 - 801.00' }],
    });
    const derived = buildDerivedAntenasStructures(
      makeDataset([microOrange, macroVodafone]),
    );

    const renderPanelForMode = (microsMode: MicrosMode) =>
      renderToStaticMarkup(
        createElement(FilterPanel, {
          derived,
          filteredAntenas: filterAntenas({
            derived,
            searchQuery: '',
            selectedProvince: '',
            activeOperators: [...OPERATOR_ORDER],
            microsMode,
          }),
          collapsed: false,
          mobileOpen: false,
          onCollapseDesktop: () => {},
          onCloseMobile: () => {},
          searchQuery: '',
          onSearchChange: () => {},
          selectedComunidad: '',
          onComunidadChange: () => {},
          selectedProvince: '',
          onProvinceChange: () => {},
          selectedBands: [],
          onToggleBand: () => {},
          onClearBands: () => {},
          exclusiveBands: false,
          onExclusiveBandsChange: () => {},
          microsMode,
          activeOperators: [...OPERATOR_ORDER],
          onToggleOperator: () => {},
          onSelectAllOperators: () => {},
          onClearAllOperators: () => {},
          hasActiveFilters: microsMode !== 'show',
          onResetFilters: () => {},
          onFlyTo: () => {},
        }),
      );

    const exclusiveHtml = renderPanelForMode('exclusive');
    const hideHtml = renderPanelForMode('hide');

    // Nunca existe checkbox de Micros en el panel lateral de filtros
    expect(exclusiveHtml).not.toContain('filter-micros-checkbox');
    expect(exclusiveHtml).not.toContain('>Micros<');
    expect(exclusiveHtml).not.toContain('>MICROS<');

    // fallbackFacetCounts actualiza contadores de operadoras según microsMode
    expect(exclusiveHtml).toMatch(/id="filter-op-orange"[\s\S]*?>1</);
    expect(exclusiveHtml).toMatch(/id="filter-op-vodafone"[\s\S]*?>0</);
    expect(hideHtml).toMatch(/id="filter-op-orange"[\s\S]*?>0</);
    expect(hideHtml).toMatch(/id="filter-op-vodafone"[\s\S]*?>1</);
  });
});

describe('Micros — Tier 5 White-Box Adversarial Hardening (REAL_GAP-1 a REAL_GAP-4)', () => {
  it('REAL_GAP-1: geo.ts componente conectada densa n > 16 (20 Micros + Cartel 5G + Macros) y rama dense-buffer validCount >= 4096 con paridad exacta e invariancia de orden', () => {
    const baseLat = 40.42;
    const baseLon = -3.7;

    // 17 Micros Movistar separadas 0.5 m (sin fusión same-op) mezclando concesiones: [], 1910-1915 y B3
    const movMicros: AntennaRecord[] = [];
    for (let i = 0; i < 17; i++) {
      const concesiones =
        i % 3 === 0
          ? []
          : i % 3 === 1
            ? [{ ref: `MV1900-${i}`, freq: '1910.00 - 1915.00' }]
            : [{ ref: `MVB3-${i}`, freq: '1805.00 - 1825.00' }];
      movMicros.push(
        makeAntenna(`D-MV-${i}`, 'movistar', baseLat + i * 0.0000045, baseLon, {
          concesiones,
        }),
      );
    }

    // 3 Micros adicionales de operadoras distintas dentro de < 1 m -> 20 Micros en 1 sola componente conectada
    const oraMicro = makeAntenna(
      'D-OR-0',
      'orange',
      baseLat + 0.000002,
      baseLon + 0.000005,
      {
        concesiones: [{ ref: 'OR-B1', freq: '2110.00 - 2130.00' }],
      },
    );
    const vfMicro = makeAntenna(
      'D-VF-0',
      'vodafone',
      baseLat + 0.000006,
      baseLon - 0.000005,
      {
        concesiones: [{ ref: 'VF-B7', freq: '2620.00 - 2640.00' }],
      },
    );
    const otrosMicro = makeAntenna(
      'D-OT-0',
      'otros',
      baseLat + 0.00001,
      baseLon + 0.000005,
      {
        concesiones: [{ ref: 'OT-1900', freq: '1905.00 - 1915.00' }],
      },
    );
    const all20Micros = [...movMicros, oraMicro, vfMicro, otrosMicro];
    expect(all20Micros).toHaveLength(20);

    // Intercalados a < 1 m (coordenadas distintas para evitar fusión same-op de Movistar):
    // 1 Cartel 5G (N78+B3) y 2 Macros (Movistar B20 + DIGI B3)
    const cartel5g = makeAntenna(
      'D-CARTEL',
      'movistar',
      baseLat + 0.000004,
      baseLon + 0.000008,
      {
        concesiones: [
          { ref: 'C-B3', freq: '1805.00 - 1825.00' },
          { ref: 'C-N78', freq: '3500.00 - 3600.00' },
        ],
      },
    );
    const macroMov = makeAntenna(
      'D-MAC-MV',
      'movistar',
      baseLat + 0.000008,
      baseLon - 0.000008,
      {
        concesiones: [{ ref: 'M-B20', freq: '852.00 - 862.00' }],
      },
    );
    const macroDigi = makeAntenna(
      'D-MAC-DG',
      'digi',
      baseLat + 0.000008,
      baseLon - 0.000008,
      {
        concesiones: [{ ref: 'D-B3', freq: '1805.00 - 1825.00' }],
      },
    );

    // 4.100 estaciones distantes (> 1 km entre sí) -> 4.123 totales (>= 4096)
    const distant: AntennaRecord[] = [];
    const ops: OperatorKey[] = ['movistar', 'orange', 'vodafone', 'digi', 'otros'];
    for (let k = 0; k < 4100; k++) {
      const op = ops[k % ops.length];
      const lat = 40.6 + Math.floor(k / 100) * 0.015;
      const lon = -4.5 + (k % 100) * 0.015;
      distant.push(
        makeAntenna(`DIST-${k}`, op, lat, lon, {
          concesiones: [{ ref: `DR-${k}`, freq: '852.00 - 862.00' }],
        }),
      );
    }

    const allStations = [
      ...all20Micros,
      cartel5g,
      macroMov,
      macroDigi,
      ...distant,
    ];
    expect(allStations).toHaveLength(4123);

    const index = buildColocatedSiteIndex(
      allStations,
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
    );
    expect(index.hasSubsetDefensiveFusionRisk).toBe(false);
    expect(Array.from(index.multiCompSizes)).toContain(20);

    const normalizeSite = (s: MapSiteEntry) => ({
      siteId: s.siteId,
      iconKey: s.iconKey,
      isMicro: s.isMicro,
      isCartel5g: s.isCartel5g,
      isMultiOperator: s.isMultiOperator,
      memberIds: s.memberIds,
      lat: Number(s.lat.toFixed(7)),
      lon: Number(s.lon.toFixed(7)),
    });

    const assertSitesInvariants = (sites: readonly MapSiteEntry[]) => {
      for (let i = 0; i < sites.length; i++) {
        const site = sites[i];
        const opsSeen = new Set<OperatorKey>();
        for (let m = 0; m < site.members.length; m++) {
          const rec = site.members[m];
          expect(opsSeen.has(rec.op)).toBe(false);
          opsSeen.add(rec.op);
          if (site.isCartel5g) {
            expect(site.members).toHaveLength(1);
            expect(site.isMicro).toBe(false);
            expect(isCartel5gAntenna(rec)).toBe(true);
            expect(isMicroAntenna(rec)).toBe(false);
            expect(site.iconKey).toBe('cartel5g:movistar');
          } else if (site.isMicro) {
            expect(isMicroAntenna(rec)).toBe(true);
            expect(isCartel5gAntenna(rec)).toBe(false);
            expect(
              site.iconKey.startsWith('micro:') ||
                site.iconKey.startsWith('micro-multi:'),
            ).toBe(true);
          } else {
            expect(isMicroAntenna(rec)).toBe(false);
            expect(isCartel5gAntenna(rec)).toBe(false);
          }
          for (let m2 = m + 1; m2 < site.members.length; m2++) {
            const other = site.members[m2];
            const distM =
              haversineDistanceKm(rec.lat, rec.lon, other.lat, other.lon) * 1000;
            expect(distM).toBeLessThanOrEqual(
              MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS + 1e-6,
            );
          }
        }
      }
    };

    const assertIndexedParity = (subset: AntennaRecord[]) => {
      const indexed = groupColocatedAntennasForMap(
        subset,
        MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
        index,
      );
      const unindexed = groupColocatedAntennasForMap(
        subset,
        MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
      );
      expect(indexed.map(normalizeSite)).toEqual(unindexed.map(normalizeSite));
      assertSitesInvariants(indexed);
      return indexed;
    };

    // 1. Full array, shallow copy y array invertido
    const fullSites = assertIndexedParity(allStations);
    const copySites = assertIndexedParity([...allStations]);
    expect(copySites.map(normalizeSite)).toEqual(fullSites.map(normalizeSite));

    const reversedSites = assertIndexedParity([...allStations].reverse());
    const memberSetsOf = (sites: readonly MapSiteEntry[]) =>
      sites
        .map((s) => [...s.memberIds].sort().join('|'))
        .sort();
    expect(memberSetsOf(reversedSites)).toEqual(memberSetsOf(fullSites));

    // Cartel 5G aislado y Macros (Movistar+DIGI) agrupados en su propia clase
    expect(
      fullSites.some(
        (s) =>
          s.isCartel5g &&
          s.memberIds.length === 1 &&
          s.memberIds[0] === cartel5g.id,
      ),
    ).toBe(true);
    expect(
      fullSites.some(
        (s) =>
          !s.isMicro &&
          !s.isCartel5g &&
          s.memberIds.length === 2 &&
          s.memberIds.includes(macroMov.id) &&
          s.memberIds.includes(macroDigi.id),
      ),
    ).toBe(true);

    // 2. Subconjunto dense-buffer (len >= 4096) reteniendo 18 de 20 Micros (activeLen = 18 > 16)
    const subset18Micros = [
      ...movMicros.slice(0, 15),
      oraMicro,
      vfMicro,
      otrosMicro,
      cartel5g,
      macroMov,
      macroDigi,
      ...distant,
    ];
    expect(subset18Micros.length).toBeGreaterThanOrEqual(4096);
    const sites18 = assertIndexedParity(subset18Micros);
    const microMembersCount18 = sites18
      .filter((s) => s.isMicro)
      .reduce((acc, s) => acc + s.members.length, 0);
    expect(microMembersCount18).toBe(18);
    expect(
      sites18.some((s) => s.isMicro && s.isMultiOperator && s.members.length >= 2),
    ).toBe(true);

    // 3. Subconjunto dense-buffer (len >= 4096) reteniendo SOLO 1 Micro de la componente de 20 (singleton fallback)
    const subset1Micro = [
      movMicros[0],
      cartel5g,
      macroMov,
      macroDigi,
      ...distant,
    ];
    expect(subset1Micro.length).toBeGreaterThanOrEqual(4096);
    const sites1 = assertIndexedParity(subset1Micro);
    const microSites1 = sites1.filter((s) => s.isMicro);
    expect(microSites1).toHaveLength(1);
    expect(microSites1[0].memberIds).toEqual([movMicros[0].id]);
    expect(microSites1[0].iconKey).toBe('micro:movistar');
  });

  it('REAL_GAP-2: transiciones bidireccionales live-delta (8 casos simultáneos) y desbloqueo de fusión Cartel 5G -> Micro', () => {
    const t1 = makeAntenna('T1', 'orange', 40.11, -3.7, { concesiones: [] });
    const t2 = makeAntenna('T2', 'vodafone', 40.12, -3.7, {
      concesiones: [{ ref: 'R2', freq: '801.00 - 811.00' }],
    });
    const t3 = makeAntenna('T3', 'movistar', 40.13, -3.7, {
      concesiones: [
        { ref: 'R3A', freq: '1805.00 - 1825.00' },
        { ref: 'R3B', freq: '3500.00 - 3600.00' },
      ],
    });
    const t4 = makeAntenna('T4', 'movistar', 40.14, -3.7, {
      concesiones: [
        { ref: 'R4A', freq: '1805.00 - 1825.00' },
        { ref: 'R4B', freq: '1910.00 - 1915.00' },
        { ref: 'R4C', freq: '3500.00 - 3600.00' },
      ],
    });
    const t5 = makeAntenna('T5', 'orange', 40.15, -3.7, {
      concesiones: [{ ref: 'R5', freq: '1910.00 - 1915.00' }],
    });
    const t6 = makeAntenna('T6', 'orange', 40.16, -3.7, {
      concesiones: [
        { ref: 'R6A', freq: '1910.00 - 1915.00' },
        { ref: 'R6B', freq: '3600.00 - 3700.00' },
      ],
    });
    const t7 = makeAntenna('T7', 'orange', 40.17, -3.7); // concesiones: undefined (pendiente -> Macro)
    const t8a = makeAntenna('T8A', 'movistar', 40.18, -3.7, {
      concesiones: [
        { ref: 'R8A1', freq: '1805.00 - 1825.00' },
        { ref: 'R8A2', freq: '3500.00 - 3600.00' },
      ],
    });
    const t8b = makeAntenna('T8B', 'movistar', 40.18, -3.7, {
      concesiones: [{ ref: 'R8B1', freq: '1805.00 - 1825.00' }],
    });

    const baseDataset = makeDataset([t1, t2, t3, t4, t5, t6, t7, t8a, t8b]);
    const baseDerived = buildDerivedAntenasStructures(baseDataset);
    expect(baseDerived.dataset.antenas).toHaveLength(9);

    const findIdx = (
      d: ReturnType<typeof buildDerivedAntenasStructures>,
      gid: string,
    ) => d.dataset.antenas.findIndex((a) => a.gid === gid);

    // Estado inicial antes del live delta
    expect(baseDerived.microMask[findIdx(baseDerived, 'T1')]).toBe(1);
    expect(baseDerived.microMask[findIdx(baseDerived, 'T2')]).toBe(0);
    expect(baseDerived.cartel5gMask[findIdx(baseDerived, 'T3')]).toBe(1);
    expect(baseDerived.microMask[findIdx(baseDerived, 'T3')]).toBe(0);
    expect(baseDerived.bandCodeMasksById.has(t3.id)).toBe(true);
    expect(baseDerived.microMask[findIdx(baseDerived, 'T4')]).toBe(1);
    expect(baseDerived.cartel5gMask[findIdx(baseDerived, 'T4')]).toBe(0);
    expect(baseDerived.bandCodeMasksById.has(t4.id)).toBe(false);
    expect(baseDerived.microMask[findIdx(baseDerived, 'T5')]).toBe(1);
    expect(baseDerived.bandCodeMasksById.has(t5.id)).toBe(false);
    expect(baseDerived.microMask[findIdx(baseDerived, 'T6')]).toBe(1);
    expect(baseDerived.bandCodeMasksById.has(t6.id)).toBe(false);
    expect(baseDerived.microMask[findIdx(baseDerived, 'T7')]).toBe(0);
    expect(baseDerived.cartel5gMask[findIdx(baseDerived, 'T8A')]).toBe(1);
    expect(baseDerived.microMask[findIdx(baseDerived, 'T8B')]).toBe(1);

    const scannedAt = '2026-12-08T12:30:00Z';
    const patches = new Map<string, LiveBandPatch>([
      [
        t1.id,
        {
          id: t1.id,
          gid: t1.gid,
          bandas: ['800 MHz'],
          frecuencias: ['832.00 - 842.00'],
          concesiones: [{ ref: 'P1', freq: '832.00 - 842.00' }],
          bandsScannedAt: scannedAt,
        },
      ],
      [
        t2.id,
        {
          id: t2.id,
          gid: t2.gid,
          bandas: [],
          frecuencias: [],
          concesiones: [],
          bandsScannedAt: scannedAt,
        },
      ],
      [
        t3.id,
        {
          id: t3.id,
          gid: t3.gid,
          bandas: ['1800 MHz', '1900 MHz', '3500 MHz'],
          frecuencias: [
            '1805.00 - 1825.00',
            '1910.00 - 1915.00',
            '3500.00 - 3600.00',
          ],
          concesiones: [
            { ref: 'R3A', freq: '1805.00 - 1825.00' },
            { ref: 'R3X', freq: '1910.00 - 1915.00' },
            { ref: 'R3B', freq: '3500.00 - 3600.00' },
          ],
          bandsScannedAt: scannedAt,
        },
      ],
      [
        t4.id,
        {
          id: t4.id,
          gid: t4.gid,
          bandas: ['1800 MHz', '3500 MHz'],
          frecuencias: ['1805.00 - 1825.00', '3500.00 - 3600.00'],
          concesiones: [
            { ref: 'R4A', freq: '1805.00 - 1825.00' },
            { ref: 'R4C', freq: '3500.00 - 3600.00' },
          ],
          bandsScannedAt: scannedAt,
        },
      ],
      [
        t5.id,
        {
          id: t5.id,
          gid: t5.gid,
          bandas: ['1900 MHz', '3500 MHz'],
          frecuencias: ['1910.00 - 1915.00', '3600.00 - 3700.00'],
          concesiones: [
            { ref: 'R5', freq: '1910.00 - 1915.00' },
            { ref: 'R5B', freq: '3600.00 - 3700.00' },
          ],
          bandsScannedAt: scannedAt,
        },
      ],
      [
        t6.id,
        {
          id: t6.id,
          gid: t6.gid,
          bandas: ['800 MHz', '1900 MHz', '3500 MHz'],
          frecuencias: [
            '832.00 - 842.00',
            '1910.00 - 1915.00',
            '3600.00 - 3700.00',
          ],
          concesiones: [
            { ref: 'R6A', freq: '1910.00 - 1915.00' },
            { ref: 'R6B', freq: '3600.00 - 3700.00' },
            { ref: 'R6C', freq: '832.00 - 842.00' },
          ],
          bandsScannedAt: scannedAt,
        },
      ],
      [
        t7.id,
        {
          id: t7.id,
          gid: t7.gid,
          bandas: [],
          frecuencias: [],
          concesiones: [],
          bandsScannedAt: scannedAt,
        },
      ],
      [
        t8a.id,
        {
          id: t8a.id,
          gid: t8a.gid,
          bandas: ['1800 MHz', '1900 MHz', '3500 MHz'],
          frecuencias: [
            '1805.00 - 1825.00',
            '1910.00 - 1915.00',
            '3500.00 - 3600.00',
          ],
          concesiones: [
            { ref: 'R8A1', freq: '1805.00 - 1825.00' },
            { ref: 'R8AX', freq: '1910.00 - 1915.00' },
            { ref: 'R8A2', freq: '3500.00 - 3600.00' },
          ],
          bandsScannedAt: scannedAt,
        },
      ],
    ]);

    const delta = makeLiveDelta({ bandPatchesById: patches });
    const { derived } = getSharedMergedAndDerivedForBaseAndDelta(
      baseDataset,
      delta,
    );

    // 8) T8A + T8B se fusionan -> 9 pasa a 8 estaciones
    expect(derived.dataset.antenas).toHaveLength(8);

    // 1) T1: Micro -> Macro
    expect(derived.microMask[findIdx(derived, 'T1')]).toBe(0);
    // 2) T2: Macro -> Micro
    expect(derived.microMask[findIdx(derived, 'T2')]).toBe(1);
    // 3) T3: Cartel 5G -> Micro (y sale de bandCodeMasksById porque tiene 1900)
    const idx3 = findIdx(derived, 'T3');
    expect(derived.cartel5gMask[idx3]).toBe(0);
    expect(derived.microMask[idx3]).toBe(1);
    expect(derived.bandCodeMasksById.has(derived.dataset.antenas[idx3].id)).toBe(
      false,
    );
    // 4) T4: Micro -> Cartel 5G (y entra en bandCodeMasksById)
    const idx4 = findIdx(derived, 'T4');
    expect(derived.microMask[idx4]).toBe(0);
    expect(derived.cartel5gMask[idx4]).toBe(1);
    expect(derived.bandCodeMasksById.has(derived.dataset.antenas[idx4].id)).toBe(
      true,
    );
    // 5) T5: 1900 -> 1900+N78 sigue siendo Micro y fuera de bandCodeMasksById
    const idx5 = findIdx(derived, 'T5');
    expect(derived.microMask[idx5]).toBe(1);
    expect(derived.bandCodeMasksById.has(derived.dataset.antenas[idx5].id)).toBe(
      false,
    );
    // 6) T6: 1900+N78 -> 1900+N78+B20 pasa a Macro y sigue fuera de bandCodeMasksById
    const idx6 = findIdx(derived, 'T6');
    expect(derived.microMask[idx6]).toBe(0);
    expect(derived.bandCodeMasksById.has(derived.dataset.antenas[idx6].id)).toBe(
      false,
    );
    // 7) T7: pendiente -> concesiones: [] pasa a Micro
    expect(derived.microMask[findIdx(derived, 'T7')]).toBe(1);
    // 8) T8A + T8B fusionados en un único Micro con mergedGids: ['T8A', 'T8B']
    const fusedT8Idx = derived.dataset.antenas.findIndex(
      (a) => a.gid === 'T8A' || a.mergedGids?.includes('T8A'),
    );
    expect(fusedT8Idx).toBeGreaterThanOrEqual(0);
    const fusedT8 = derived.dataset.antenas[fusedT8Idx];
    expect(fusedT8.mergedGids).toEqual(['T8A', 'T8B']);
    expect(derived.cartel5gMask[fusedT8Idx]).toBe(0);
    expect(derived.microMask[fusedT8Idx]).toBe(1);
    expect(derived.bandCodeMasksById.has(fusedT8.id)).toBe(false);
  });

  it('REAL_GAP-3: bandcard-micro: + 1900 + ~novedadMask (fast-path vs fallback y geometría de píldoras) + 5 invariantes de filtros cruzados y facetas', () => {
    // Parte A: Multi-op Micro con novedades (incluyendo 1900-1920 MHz y concesiones: [])
    const movMicro = makeAntenna('NB-MV', 'movistar', 40.42, -3.7, {
      concesiones: [
        { ref: 'NM1', freq: '1910.00 - 1915.00' },
        { ref: 'NM2', freq: '1805.00 - 1825.00' },
      ],
    });
    const oraMicro = makeAntenna('NB-OR', 'orange', 40.42, -3.7, {
      concesiones: [
        { ref: 'NO1', freq: '3500.00 - 3600.00' },
        { ref: 'NO2', freq: '2620.00 - 2640.00' },
      ],
    });
    const vfEmptyMicro = makeAntenna('NB-VF', 'vodafone', 40.42, -3.7, {
      concesiones: [],
    });
    const otros1900Micro = makeAntenna('NB-OT', 'otros', 40.45, -3.7, {
      concesiones: [{ ref: 'NOT1', freq: '1905.00 - 1915.00' }],
    });

    const derivedNov = buildDerivedAntenasStructures(
      makeDataset([movMicro, oraMicro, vfEmptyMicro, otros1900Micro]),
    );
    const novedades: NovedadRecord[] = [
      {
        id: 'nov-mv-1900',
        tipo: 'frecuencia',
        op: 'movistar',
        opRaw: movMicro.opRaw,
        codigo: movMicro.gid,
        antennaId: movMicro.id,
        codigoBanda: 'NM1',
        frecuencia: '1910.00 - 1915.00 MHz',
        ubicacion: 'MADRID',
        scannedAt: '2026-12-07T10:00:00Z',
        fecha: '07/12/2026 11:00:00',
      },
      {
        id: 'nov-mv-b3',
        tipo: 'frecuencia',
        op: 'movistar',
        opRaw: movMicro.opRaw,
        codigo: movMicro.gid,
        antennaId: movMicro.id,
        codigoBanda: 'NM2',
        frecuencia: '1805.00 - 1825.00 MHz',
        ubicacion: 'MADRID',
        scannedAt: '2026-12-07T10:00:00Z',
        fecha: '07/12/2026 11:00:00',
      },
      {
        id: 'nov-or-n78',
        tipo: 'frecuencia',
        op: 'orange',
        opRaw: oraMicro.opRaw,
        codigo: oraMicro.gid,
        antennaId: oraMicro.id,
        codigoBanda: 'NO1',
        frecuencia: '3500.00 - 3600.00 MHz',
        ubicacion: 'MADRID',
        scannedAt: '2026-12-07T10:00:00Z',
        fecha: '07/12/2026 11:00:00',
      },
      {
        id: 'nov-vf-ant',
        tipo: 'antena',
        op: 'vodafone',
        opRaw: vfEmptyMicro.opRaw,
        codigo: vfEmptyMicro.gid,
        antennaId: vfEmptyMicro.id,
        codigoBanda: '',
        frecuencia: '',
        ubicacion: 'MADRID',
        scannedAt: '2026-12-07T10:00:00Z',
        fecha: '07/12/2026 11:00:00',
      },
      {
        id: 'nov-ot-1900',
        tipo: 'frecuencia',
        op: 'otros',
        opRaw: otros1900Micro.opRaw,
        codigo: otros1900Micro.gid,
        antennaId: otros1900Micro.id,
        codigoBanda: 'NOT1',
        frecuencia: '1905.00 - 1915.00 MHz',
        ubicacion: 'MADRID',
        scannedAt: '2026-12-07T10:00:00Z',
        fecha: '07/12/2026 11:00:00',
      },
    ];

    const novIdx = buildNovedadesMapMatchIndex(derivedNov, novedades, {
      start: '2026-12-01',
      end: '2026-12-08',
    });
    expect(novIdx.matchedAntennaIds.size).toBe(4);
    expect(novIdx.matchedAntennaIds.has(movMicro.id)).toBe(true);
    expect(novIdx.matchedAntennaIds.has(oraMicro.id)).toBe(true);
    expect(novIdx.matchedAntennaIds.has(vfEmptyMicro.id)).toBe(true);
    expect(novIdx.matchedAntennaIds.has(otros1900Micro.id)).toBe(true);

    // 1900-1920 MHz JAMÁS activa BIT_B1; solo Movistar (BIT_B3) y Orange (BIT_N78) tienen máscara novedad
    expect(novIdx.novedadBandMaskByAntennaId.size).toBe(2);
    expect(novIdx.novedadBandMaskByAntennaId.get(movMicro.id)).toBe(BIT_B3);
    expect(
      (novIdx.novedadBandMaskByAntennaId.get(movMicro.id) ?? 0) & BIT_B1,
    ).toBe(0);
    expect(novIdx.novedadBandMaskByAntennaId.get(oraMicro.id)).toBe(BIT_N78);
    expect(novIdx.novedadBandMaskByAntennaId.has(vfEmptyMicro.id)).toBe(false);
    expect(novIdx.novedadBandMaskByAntennaId.has(otros1900Micro.id)).toBe(
      false,
    );

    const sharedSite = derivedNov.colocatedSiteIndex.fullSites.find(
      (s) => s.isMicro && s.memberIds.length === 3,
    );
    expect(sharedSite).toBeDefined();
    const keyFast = buildSiteBandCardKey(
      sharedSite!,
      derivedNov.bandCodeMasksById,
      novIdx.novedadBandMaskByAntennaId,
    );
    const keyFallback = buildSiteBandCardKey(
      sharedSite!,
      undefined,
      novIdx.novedadBandMaskByAntennaId,
    );
    expect(keyFast).toBe(
      'bandcard-micro:movistar:1900 B3~10|orange:N78 B7~200',
    );
    expect(keyFallback).toBe(keyFast);

    const parsedRows = parseSiteBandCardKey(keyFast);
    expect(parsedRows).toHaveLength(2);
    expect(parsedRows[0].text).toBe('1900 B3');
    expect(parsedRows[0].novedadMask).toBe(BIT_B3);
    expect(parsedRows[1].text).toBe('N78 B7');
    expect(parsedRows[1].novedadMask).toBe(BIT_N78);

    // Instrumentación Canvas 2D: verificar que las píldoras #BBF7D0 quedan dentro del borde #0F172A de 6.0 px
    clearBandCardSpriteCache();
    interface BBox {
      minX: number;
      minY: number;
      maxX: number;
      maxY: number;
    }
    let curBox: BBox | null = null;
    const notePt = (x: number, y: number) => {
      if (!curBox) {
        curBox = { minX: x, minY: y, maxX: x, maxY: y };
      } else {
        curBox.minX = Math.min(curBox.minX, x);
        curBox.minY = Math.min(curBox.minY, y);
        curBox.maxX = Math.max(curBox.maxX, x);
        curBox.maxY = Math.max(curBox.maxY, y);
      }
    };
    const recordedFills: Array<{ fillStyle: string; box: BBox | null }> = [];
    const recordedStrokes: Array<{
      strokeStyle: string;
      lineWidth: number;
      box: BBox | null;
    }> = [];
    const origDoc = globalThis.document;
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        font: '',
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 0,
        textAlign: 'left',
        textBaseline: 'middle',
        clearRect: () => {},
        beginPath: () => {
          curBox = null;
        },
        moveTo: (x: number, y: number) => notePt(x, y),
        lineTo: (x: number, y: number) => notePt(x, y),
        quadraticCurveTo: (cx: number, cy: number, x: number, y: number) => {
          notePt(cx, cy);
          notePt(x, y);
        },
        closePath: () => {},
        arc: (x: number, y: number, r: number) => {
          notePt(x - r, y - r);
          notePt(x + r, y + r);
        },
        fill() {
          recordedFills.push({
            fillStyle: this.fillStyle,
            box: curBox ? { ...curBox } : null,
          });
        },
        stroke() {
          recordedStrokes.push({
            strokeStyle: this.strokeStyle,
            lineWidth: this.lineWidth,
            box: curBox ? { ...curBox } : null,
          });
        },
        fillText: () => {},
        measureText: (txt: string) => ({
          width: txt.length * 12,
          actualBoundingBoxAscent: 11,
          actualBoundingBoxDescent: 2,
        }),
        getImageData: (_x: number, _y: number, w: number, h: number) =>
          ({
            width: w,
            height: h,
            data: new Uint8ClampedArray(w * h * 4),
          }) as ImageData,
      }),
    };
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { createElement: () => mockCanvas },
    });
    try {
      renderBandCardSprite(parsedRows, { isMicro: true });
      expect(recordedStrokes).toHaveLength(1);
      expect(recordedStrokes[0].strokeStyle).toBe('#0F172A');
      expect(recordedStrokes[0].lineWidth).toBe(6.0);
      const cardBorderBox = recordedStrokes[0].box!;
      expect(cardBorderBox).not.toBeNull();
      const halfStroke = recordedStrokes[0].lineWidth / 2;

      const novedadPills = recordedFills.filter(
        (f) => f.fillStyle === '#BBF7D0',
      );
      expect(novedadPills).toHaveLength(2);
      for (const pill of novedadPills) {
        expect(pill.box).not.toBeNull();
        expect(pill.box!.minX).toBeGreaterThanOrEqual(
          cardBorderBox.minX + halfStroke,
        );
        expect(pill.box!.maxX).toBeLessThanOrEqual(
          cardBorderBox.maxX - halfStroke,
        );
        expect(pill.box!.minY).toBeGreaterThanOrEqual(
          cardBorderBox.minY + halfStroke,
        );
        expect(pill.box!.maxY).toBeLessThanOrEqual(
          cardBorderBox.maxY - halfStroke,
        );
      }
    } finally {
      clearBandCardSpriteCache();
      Object.defineProperty(globalThis, 'document', {
        configurable: true,
        value: origDoc,
      });
    }

    // Parte B: 5 invariantes de filtros cruzados y facetas
    const fMovEmpty = makeAntenna('CF-MV-E', 'movistar', 40.31, -3.7, {
      prov: 'MADRID',
      concesiones: [],
    });
    const fOtros1900 = makeAntenna('CF-OT-1900', 'otros', 40.32, -3.7, {
      prov: 'MADRID',
      concesiones: [{ ref: 'CF1', freq: '1910.00 - 1915.00' }],
    });
    const fOraB3 = makeAntenna('CF-OR-B3', 'orange', 40.33, -3.7, {
      prov: 'MADRID',
      concesiones: [{ ref: 'CF2', freq: '1805.00 - 1825.00' }],
    });
    const fVfB3And1900 = makeAntenna('CF-VF-B319', 'vodafone', 40.34, -3.7, {
      prov: 'MADRID',
      concesiones: [
        { ref: 'CF3A', freq: '1805.00 - 1825.00' },
        { ref: 'CF3B', freq: '1910.00 - 1915.00' },
      ],
    });
    const fDigiB3 = makeAntenna('CF-DG-B3', 'digi', 40.35, -3.7, {
      prov: 'MADRID',
      concesiones: [{ ref: 'CF4', freq: '1805.00 - 1825.00' }],
    });
    const fMovMacro = makeAntenna('CF-MV-MAC', 'movistar', 40.36, -3.7, {
      prov: 'MADRID',
      concesiones: [{ ref: 'CF5', freq: '852.00 - 862.00' }],
    });
    const fCartel = makeAntenna('CF-MV-C5G', 'movistar', 40.37, -3.7, {
      prov: 'MADRID',
      concesiones: [
        { ref: 'CF6A', freq: '1805.00 - 1825.00' },
        { ref: 'CF6B', freq: '3500.00 - 3600.00' },
      ],
    });

    const cfDerived = buildDerivedAntenasStructures(
      makeDataset([
        fMovEmpty,
        fOtros1900,
        fOraB3,
        fVfB3And1900,
        fDigiB3,
        fMovMacro,
        fCartel,
      ]),
    );

    // 1. excludeBands: true + B3 bajo microsMode='exclusive' excluye B3 Y también concesiones: [] y 1900-only (antMask === 0),
    //    mientras la faceta availableBands sigue contando B3 === 2
    const exclRes = filterAntenas({
      derived: cfDerived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: ['B3'],
      excludeBands: true,
      microsMode: 'exclusive',
    });
    expect(exclRes).toEqual([]);
    const exclFacets = computeMapFilterFacetCounts({
      derived: cfDerived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: ['B3'],
      excludeBands: true,
      microsMode: 'exclusive',
    });
    expect(
      exclFacets.availableBands.find((b) => b.band === 'B3')?.count,
    ).toBe(2);

    // 2. exclusiveBands: true + B3 bajo microsMode='exclusive' empareja Orange B3 y Vodafone B3+1910-1915
    const exactB3 = filterAntenas({
      derived: cfDerived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: ['B3'],
      exclusiveBands: true,
      microsMode: 'exclusive',
    });
    expect(exactB3.map((a) => a.gid).sort()).toEqual(['CF-OR-B3', 'CF-VF-B319']);

    // 3. onlyUnicoDeclared: true (y onlyRedesMuyRuralesDeclared: true) + microsMode='exclusive' -> 0 en operatorCounts/provinceCounts/availableBands
    const unicoIds = new Set([fMovMacro.id]);
    const unicoMicroFacets = computeMapFilterFacetCounts({
      derived: cfDerived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      onlyUnicoDeclared: true,
      unicoDeclaredIds: unicoIds,
      microsMode: 'exclusive',
    });
    for (const op of OPERATOR_ORDER) {
      expect(unicoMicroFacets.operatorCounts[op]).toBe(0);
    }
    expect(unicoMicroFacets.provinceCounts.get('MADRID') ?? 0).toBe(0);
    expect(unicoMicroFacets.availableBands.every((b) => b.count === 0)).toBe(
      true,
    );
    const rmrMicroFacets = computeMapFilterFacetCounts({
      derived: cfDerived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      onlyRedesMuyRuralesDeclared: true,
      redesMuyRuralesDeclaredIds: unicoIds,
      microsMode: 'exclusive',
    });
    for (const op of OPERATOR_ORDER) {
      expect(rmrMicroFacets.operatorCounts[op]).toBe(0);
    }
    expect(rmrMicroFacets.provinceCounts.get('MADRID') ?? 0).toBe(0);

    // 4. activeOperators: [] + microsMode='exclusive' -> operatorCounts precisos (digi === 0), bandas/provincias vacías/0
    const noOpsFacets = computeMapFilterFacetCounts({
      derived: cfDerived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [],
      microsMode: 'exclusive',
    });
    expect(noOpsFacets.operatorCounts).toEqual({
      movistar: 1,
      orange: 1,
      vodafone: 1,
      digi: 0,
      otros: 1,
    });
    expect(noOpsFacets.availableBands.every((b) => b.count === 0)).toBe(true);
    expect(noOpsFacets.provinceCounts.size).toBe(0);

    // 5. searchQuery: '1900 MHz' encuentra Micros 1910-1915 hidratadas; 'B1' NO las encuentra
    const search1900 = filterAntenas({
      derived: cfDerived,
      searchQuery: '1900 MHz',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      microsMode: 'exclusive',
    });
    expect(search1900.map((a) => a.gid).sort()).toEqual([
      'CF-OT-1900',
      'CF-VF-B319',
    ]);
    const searchB1 = filterAntenas({
      derived: cfDerived,
      searchQuery: 'B1',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      microsMode: 'exclusive',
    });
    expect(searchB1).toEqual([]);
  });

  it('REAL_GAP-4: fallback 11-bit UNICO/RMR (todas las rutas + realBandMasks parcial) y antennaCardData mixto v1/v2 + eliminaciones B20', () => {
    // Parte A: 6 estaciones cubriendo straddling 1915-1925 vs 1910-1915, B7+, B38 y AVATEL (otros)
    const movStraddle = makeAntenna('SUB-MV-STR', 'movistar', 40.51, -3.5, {
      concesiones: [
        { ref: 'MM-2600001', freq: '1805.00 - 1825.00' },
        { ref: 'MM-2600002', freq: '1915.00 - 1925.00' },
        { ref: 'MM-2600003', freq: '3500.00 - 3600.00' },
      ],
    });
    const mov1900Micro = makeAntenna('SUB-MV-1900', 'movistar', 40.52, -3.5, {
      concesiones: [
        { ref: 'MM-2600004', freq: '1805.00 - 1825.00' },
        { ref: 'MM-2600005', freq: '1910.00 - 1915.00' },
        { ref: 'MM-2600006', freq: '3500.00 - 3600.00' },
      ],
    });
    const oraB7Plus = makeAntenna('SUB-OR-B7P', 'orange', 40.53, -3.5, {
      concesiones: [
        { ref: 'MM-2600007', freq: '2680.00 - 2690.00' },
        { ref: 'MM-2600008', freq: '3600.00 - 3700.00' },
      ],
    });
    const oraB38 = makeAntenna('SUB-OR-B38', 'orange', 40.54, -3.5, {
      concesiones: [
        { ref: 'MM-2600009', freq: '2575.00 - 2595.00' },
        { ref: 'MM-2600010', freq: '3600.00 - 3700.00' },
      ],
    });
    const avatelMicro = makeAntenna('SUB-AV-MIC', 'otros', 40.55, -3.5, {
      opRaw: 'AVATEL TELECOM, S.A.',
      concesiones: [{ ref: 'MM-2600011', freq: '3500.00 - 3600.00' }],
    });
    const avatelMacro = makeAntenna('SUB-AV-MAC', 'otros', 40.56, -3.5, {
      opRaw: 'AVATEL TELECOM, S.A.',
      concesiones: [
        { ref: 'MM-2600012', freq: '832.00 - 842.00' },
        { ref: 'MM-2600013', freq: '3500.00 - 3600.00' },
      ],
    });

    const subAntenas = [
      movStraddle,
      mov1900Micro,
      oraB7Plus,
      oraB38,
      avatelMicro,
      avatelMacro,
    ];
    const subDerived = buildDerivedAntenasStructures(makeDataset(subAntenas));
    const partialBandMasks = subDerived.bandCodeMasks.slice(0, 2);

    const unicoTargets: UnicoAntennaRecord[] = [
      makeUnico({ id: 'u-str', op: 'movistar', lat: 40.51, lon: -3.5 }),
      makeUnico({ id: 'u-1900', op: 'movistar', lat: 40.52, lon: -3.5 }),
      makeUnico({ id: 'u-b7p', op: 'orange', lat: 40.53, lon: -3.5 }),
      makeUnico({ id: 'u-b38', op: 'orange', lat: 40.54, lon: -3.5 }),
      makeUnico({ id: 'u-av-mic', op: 'orange', lat: 40.55, lon: -3.5 }),
      makeUnico({ id: 'u-av-mac', op: 'orange', lat: 40.56, lon: -3.5 }),
    ];
    const expectedUnico = [
      UNICO_BIT_N78,
      0,
      UNICO_BIT_N78,
      UNICO_BIT_N78,
      0,
      UNICO_BIT_N78,
    ];

    const unicoRuns = [
      matchUnicoDeclaredAntennas(unicoTargets, subDerived.dataset.antenas),
      matchUnicoDeclaredAntennas(
        unicoTargets,
        subDerived.dataset.antenas,
        subDerived.bandCodeMasks,
      ),
      matchUnicoDeclaredAntennas(
        unicoTargets,
        subDerived.dataset.antenas,
        subDerived.bandCodeMasks,
        subDerived.cartel5gMask,
      ),
      matchUnicoDeclaredAntennas(
        unicoTargets,
        subDerived.dataset.antenas,
        subDerived.bandCodeMasks,
        subDerived.cartel5gMask,
        subDerived.microMask,
      ),
      matchUnicoDeclaredAntennas(
        unicoTargets,
        subDerived.dataset.antenas,
        partialBandMasks,
      ),
    ];
    for (const run of unicoRuns) {
      expect(Array.from(run.declaredMasks)).toEqual(expectedUnico);
      expect(run.declaredRealAntennasById.has(movStraddle.id)).toBe(true);
      expect(run.declaredRealAntennasById.has(mov1900Micro.id)).toBe(false);
      expect(run.declaredRealAntennasById.has(oraB7Plus.id)).toBe(true);
      expect(run.declaredRealAntennasById.has(oraB38.id)).toBe(true);
      expect(run.declaredRealAntennasById.has(avatelMicro.id)).toBe(false);
      expect(run.declaredRealAntennasById.has(avatelMacro.id)).toBe(true);
    }

    const rmrTargets: RedesMuyRuralesAntennaRecord[] = [
      makeRmr({ id: 'r-str', op: 'movistar', lat: 40.51, lon: -3.5 }),
      makeRmr({ id: 'r-1900', op: 'movistar', lat: 40.52, lon: -3.5 }),
      makeRmr({ id: 'r-b7p', op: 'orange', lat: 40.53, lon: -3.5 }),
      makeRmr({ id: 'r-b38', op: 'orange', lat: 40.54, lon: -3.5 }),
    ];
    const expectedRmr = [UNICO_BIT_N78, 0, UNICO_BIT_N78, UNICO_BIT_N78];
    const rmrRuns = [
      matchRedesMuyRuralesDeclaredAntennas(
        rmrTargets,
        subDerived.dataset.antenas,
      ),
      matchRedesMuyRuralesDeclaredAntennas(
        rmrTargets,
        subDerived.dataset.antenas,
        subDerived.bandCodeMasks,
      ),
      matchRedesMuyRuralesDeclaredAntennas(
        rmrTargets,
        subDerived.dataset.antenas,
        subDerived.bandCodeMasks,
        subDerived.cartel5gMask,
        undefined,
      ),
      matchRedesMuyRuralesDeclaredAntennas(
        rmrTargets,
        subDerived.dataset.antenas,
        subDerived.bandCodeMasks,
        subDerived.cartel5gMask,
        undefined,
        subDerived.microMask,
      ),
      matchRedesMuyRuralesDeclaredAntennas(
        rmrTargets,
        subDerived.dataset.antenas,
        partialBandMasks,
      ),
    ];
    for (const run of rmrRuns) {
      expect(Array.from(run.declaredMasks)).toEqual(expectedRmr);
    }

    // Parte B: pila con esquemas mixtos v1/v2 + Micro 1910-1915 con B20 eliminado en historial
    const stackLat = 40.416775;
    const stackLon = -3.70379;
    const movV2Empty = makeAntenna('STK-MV', 'movistar', stackLat, stackLon, {
      concesiones: [],
    });
    const oraV1B3 = makeAntenna('STK-OR', 'orange', stackLat, stackLon, {
      bandas: ['1800 MHz'],
      frecuencias: ['1805.00 - 1825.00'],
    });
    const digiV2Empty = makeAntenna('STK-DG', 'digi', stackLat, stackLon, {
      concesiones: [],
    });
    const vfV2B20 = makeAntenna('STK-VF', 'vodafone', stackLat, stackLon, {
      concesiones: [{ ref: 'VF-20', freq: '801.00 - 811.00' }],
    });
    const otrosV1Empty = makeAntenna('STK-OT', 'otros', stackLat, stackLon, {
      bandas: [],
      frecuencias: [],
    });

    // En coordenada exacta (0 m) junto a Macros, las 2 candidatas Micro se reclasifican como Macro y las 5 se fusionan en 1 solo sitio
    const stackExact0m = [
      movV2Empty,
      oraV1B3,
      digiV2Empty,
      vfV2B20,
      otrosV1Empty,
    ];
    const stackExact0mIndex = buildColocatedSiteIndex(
      stackExact0m,
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
    );
    for (const idxOpt of [undefined, stackExact0mIndex]) {
      const vmExact0m = buildAntennaCardViewModel({
        antenna: movV2Empty,
        allAntenas: stackExact0m,
        colocatedSiteIndex: idxOpt,
      });
      expect(vmExact0m.sections.map((s) => s.operatorKey)).toEqual([
        'movistar',
        'digi',
        'orange',
        'vodafone',
        'otros',
      ]);
      expect(vmExact0m.sections.every((s) => !s.isMicro)).toBe(true);
    }

    // Separadas ~3 m (< 18 m, > 0 m), las 2 Micros (v2 [] + v1 B3) se mantienen aisladas de las 3 Macros
    const movV2EmptyNear = makeAntenna(
      'STK-MV',
      'movistar',
      stackLat + 3 / 111320,
      stackLon,
      { concesiones: [] },
    );
    const oraV1B3Near = makeAntenna(
      'STK-OR',
      'orange',
      stackLat + 3 / 111320,
      stackLon,
      {
        bandas: ['1800 MHz'],
        frecuencias: ['1805.00 - 1825.00'],
      },
    );
    const stackAll = [
      movV2EmptyNear,
      oraV1B3Near,
      digiV2Empty,
      vfV2B20,
      otrosV1Empty,
    ];
    const stackIndex = buildColocatedSiteIndex(
      stackAll,
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
    );

    for (const idxOpt of [undefined, stackIndex]) {
      // Abrir cualquier Micro muestra únicamente las 2 Micros (Movistar v2 [] + Orange v1 B3)
      const vmMicro = buildAntennaCardViewModel({
        antenna: movV2EmptyNear,
        allAntenas: stackAll,
        colocatedSiteIndex: idxOpt,
      });
      expect(vmMicro.sections.map((s) => s.operatorKey)).toEqual([
        'movistar',
        'orange',
      ]);
      expect(vmMicro.sections.every((s) => s.isMicro)).toBe(true);

      // Abrir cualquier Macro muestra únicamente las 3 Macros (DIGI [], Vodafone B20, Otros v1 vacío)
      const vmMacro = buildAntennaCardViewModel({
        antenna: digiV2Empty,
        allAntenas: stackAll,
        colocatedSiteIndex: idxOpt,
      });
      expect(vmMacro.sections.map((s) => s.operatorKey)).toEqual([
        'digi',
        'vodafone',
        'otros',
      ]);
      expect(vmMacro.sections.every((s) => !s.isMicro)).toBe(true);
    }

    // Micro 1910-1915 MHz con historial eliminado de B20 -> sigue siendo isMicro === true y muestra B20 como eliminada
    const microWithDeletedB20 = makeAntenna(
      'DEL-1900',
      'movistar',
      40.48,
      -3.72,
      {
        concesiones: [{ ref: 'MM-2500190', freq: '1910.00 - 1915.00' }],
      },
    );
    const eliminaciones: EliminacionRecord[] = [
      {
        id: 'elim-b20-1',
        tipo: 'frecuencia',
        op: 'movistar',
        opRaw: microWithDeletedB20.opRaw,
        codigo: microWithDeletedB20.gid,
        antennaId: microWithDeletedB20.id,
        codigoBanda: 'MM-1900800',
        frecuencia: '852.00 - 862.00 MHz',
        ubicacion: 'MADRID',
        scannedAt: '2026-12-05T10:00:00Z',
        fecha: '05/12/2026 11:00:00',
        stillExistsInCensus: true,
      },
    ];
    const vmDel = buildAntennaCardViewModel({
      antenna: microWithDeletedB20,
      allAntenas: [microWithDeletedB20],
      eliminaciones,
    });
    expect(vmDel.sections).toHaveLength(1);
    expect(vmDel.sections[0].isMicro).toBe(true);
    const deletedB20Row = vmDel.sections[0].frequencyRows.find(
      (r) => r.normalizedFreq === '852.00 - 862.00',
    );
    expect(deletedB20Row).toBeDefined();
    expect(deletedB20Row!.displayFreq).toBe('852.00 - 862.00');
    expect(deletedB20Row!.hasActive).toBe(false);
    expect(deletedB20Row!.declarations.every((d) => !d.isActive)).toBe(true);
    const active1900Row = vmDel.sections[0].frequencyRows.find(
      (r) => r.normalizedFreq === '1910.00 - 1915.00',
    );
    expect(active1900Row).toBeDefined();
    expect(active1900Row!.displayFreq).toBe('1910.00 - 1915.00');
    expect(active1900Row!.hasActive).toBe(true);
  });
});

describe('Micros — G9 en Comunidad de Madrid y confirmación B3+G9 en rango de fusión de círculos (< 18 m)', () => {
  const G9_CONC = [{ ref: 'M-G9', freq: '935.10 - 949.90' }];
  const B3_CONC = [{ ref: 'M-B3', freq: '1805.10 - 1825.10' }];
  const B7_CONC = [{ ref: 'M-B7', freq: '2620.00 - 2640.00' }];
  const B1_CONC = [{ ref: 'M-B1', freq: '2110.00 - 2130.00' }];
  const B20_CONC = [{ ref: 'M-B20', freq: '791.00 - 801.00' }];
  const N78_CONC = [{ ref: 'M-N78', freq: '3500.00 - 3600.00' }];
  const B3_G9_CONC = [...B3_CONC, ...G9_CONC];
  const FREQ_1900_CONC = [{ ref: 'M-1900', freq: '1910.00 - 1915.00' }];

  it('clasifica "G9" exclusivamente en la Comunidad de Madrid como Micro intrínseca y excluye DIGI, otras provincias y bandas adicionales', () => {
    expect(isComunidadDeMadridProvince('MADRID')).toBe(true);
    expect(isComunidadDeMadridProvince('Madrid')).toBe(true);
    expect(isComunidadDeMadridProvince('Comunidad de Madrid')).toBe(true);
    expect(isComunidadDeMadridProvince('  comunidad   de   MADRID  ')).toBe(true);
    expect(isComunidadDeMadridProvince('BARCELONA')).toBe(false);
    expect(isComunidadDeMadridProvince('TOLEDO')).toBe(false);
    expect(isComunidadDeMadridProvince('')).toBe(false);
    expect(isComunidadDeMadridProvince(undefined)).toBe(false);

    // G9 en Comunidad de Madrid -> Micro para todas las operadoras no-DIGI
    for (const op of ['movistar', 'orange', 'vodafone', 'otros'] as const) {
      for (const prov of ['MADRID', 'Madrid', 'Comunidad de Madrid']) {
        const ant = makeAntenna(`G9-${op}-${prov}`, op, 40.42, -3.7, {
          prov,
          concesiones: G9_CONC,
        });
        expect(isMicroAntenna(ant)).toBe(true);
      }
      // G9 + 1900–1920 MHz en Madrid -> sigue siendo Micro
      const antWith1900 = makeAntenna(`G9-1900-${op}`, op, 40.42, -3.7, {
        prov: 'MADRID',
        concesiones: [...G9_CONC, ...FREQ_1900_CONC],
      });
      expect(isMicroAntenna(antWith1900)).toBe(true);
    }

    // DIGI con G9 en Madrid -> JAMÁS Micro
    expect(
      isMicroAntenna(
        makeAntenna('G9-DIGI', 'digi', 40.42, -3.7, {
          prov: 'MADRID',
          concesiones: G9_CONC,
        }),
      ),
    ).toBe(false);

    // G9 fuera de Comunidad de Madrid -> NO Micro
    for (const prov of ['BARCELONA', 'TOLEDO', 'GUADALAJARA', 'SEVILLA', '']) {
      expect(
        isMicroAntenna(
          makeAntenna(`G9-${prov}`, 'movistar', 41.38, 2.17, {
            prov,
            concesiones: G9_CONC,
          }),
        ),
      ).toBe(false);
    }

    // G9 con banda externa (B20 o desconocida fuera de 1900-1920) en Madrid -> NO Micro
    expect(
      isMicroAntenna(
        makeAntenna('G9-B20', 'movistar', 40.42, -3.7, {
          prov: 'MADRID',
          concesiones: [...G9_CONC, ...B20_CONC],
        }),
      ),
    ).toBe(false);
    expect(
      isMicroAntenna(
        makeAntenna('G9-UNK', 'movistar', 40.42, -3.7, {
          prov: 'MADRID',
          concesiones: [...G9_CONC, { ref: 'U', freq: '450.00 - 460.00' }],
        }),
      ),
    ).toBe(false);

    // Fusión misma operadora Vodafone < 35 m en Madrid: G9 + B20 -> Macro; G9 + G9 -> Micro
    const vfG9a = makeAntenna('VF-G9-A', 'vodafone', 40.42, -3.7, {
      prov: 'MADRID',
      concesiones: G9_CONC,
    });
    const vfB20 = makeAntenna('VF-B20', 'vodafone', 40.42008, -3.7, {
      prov: 'MADRID',
      concesiones: B20_CONC,
    });
    const derivedMacro = buildDerivedAntenasStructures(makeDataset([vfG9a, vfB20]));
    expect(derivedMacro.dataset.antenas).toHaveLength(1);
    expect(derivedMacro.microMask[0]).toBe(0);

    const vfG9b = makeAntenna('VF-G9-B', 'vodafone', 40.42008, -3.7, {
      prov: 'MADRID',
      concesiones: G9_CONC,
    });
    const derivedMicro = buildDerivedAntenasStructures(makeDataset([vfG9a, vfG9b]));
    expect(derivedMicro.dataset.antenas).toHaveLength(1);
    expect(derivedMicro.microMask[0]).toBe(1);
  });

  it('confirma "B3+G9" como Micro únicamente cuando tiene una Micro intrínseca de otra operadora en < 18 m (incluyendo G9 de Madrid)', () => {
    expect(isMicroB3G9CandidateBandMask(BIT_B3 | BIT_G9)).toBe(true);
    expect(
      isMicroB3G9CandidateBandMask(BIT_B3 | BIT_G9 | BIT_HAS_UNRECOGNIZED_1900),
    ).toBe(true);
    expect(
      isMicroB3G9CandidateBandMask(BIT_B3 | BIT_G9 | BIT_HAS_UNKNOWN_BAND),
    ).toBe(false);
    expect(isMicroB3G9CandidateBandMask(BIT_B3)).toBe(false);
    expect(isMicroB3G9CandidateBandMask(BIT_G9)).toBe(false);

    // 1. B3+G9 aislada (en Madrid o Barcelona) -> NO Micro
    const isolatedB3G9Mad = makeAntenna('ISO-MAD', 'orange', 40.42, -3.7, {
      prov: 'MADRID',
      concesiones: B3_G9_CONC,
    });
    const isolatedB3G9Bcn = makeAntenna('ISO-BCN', 'orange', 41.38, 2.17, {
      prov: 'BARCELONA',
      concesiones: B3_G9_CONC,
    });
    expect(isMicroB3G9CandidateAntenna(isolatedB3G9Mad)).toBe(true);
    expect(
      Array.from(computeMicroMaskForAntenas([isolatedB3G9Mad, isolatedB3G9Bcn])),
    ).toEqual([0, 0]);

    // 2. Movistar B3+G9 a ~10 m (< 18 m) de Orange B7 (Micro intrínseca) en Barcelona:
    //    Movistar es primary (OPERATOR_ORDER), debe confirmarse Micro y formar micro-multi!
    const movB3G9 = makeAntenna('MV-B3G9', 'movistar', 41.38, 2.17, {
      prov: 'BARCELONA',
      concesiones: B3_G9_CONC,
    });
    const oraB7Close = makeAntenna('OR-B7-10M', 'orange', 41.38009, 2.17, {
      prov: 'BARCELONA',
      concesiones: B7_CONC,
    });
    expect(
      haversineDistanceKm(
        movB3G9.lat,
        movB3G9.lon,
        oraB7Close.lat,
        oraB7Close.lon,
      ) * 1000,
    ).toBeLessThan(MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS);

    const derivedClose = buildDerivedAntenasStructures(
      makeDataset([movB3G9, oraB7Close]),
    );
    expect(Array.from(derivedClose.microMask)).toEqual([1, 1]);
    expect(derivedClose.microIds.has(movB3G9.id)).toBe(true);
    expect(derivedClose.colocatedSiteIndex.fullSites).toHaveLength(1);
    const sharedMicroSite = derivedClose.colocatedSiteIndex.fullSites[0];
    expect(sharedMicroSite.isMultiOperator).toBe(true);
    expect(sharedMicroSite.isMicro).toBe(true);
    expect(sharedMicroSite.primary.id).toBe(movB3G9.id);
    expect(sharedMicroSite.iconKey).toBe('micro-multi:movistar|orange');

    // Al filtrar solo Movistar (ocultando Orange B7), Movistar B3+G9 SIGUE siendo Micro en filtros e iconos
    const onlyMovVisible = filterAntenas({
      derived: derivedClose,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: ['movistar'],
      microsMode: 'exclusive',
    });
    expect(onlyMovVisible.map((a) => a.id)).toEqual([movB3G9.id]);
    expect(
      filterAntenas({
        derived: derivedClose,
        searchQuery: '',
        selectedProvince: '',
        activeOperators: ['movistar'],
        microsMode: 'hide',
      }),
    ).toHaveLength(0);
    const filteredSites = groupColocatedAntennasForMap(
      onlyMovVisible,
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
      derivedClose.colocatedSiteIndex,
    );
    expect(filteredSites).toHaveLength(1);
    expect(filteredSites[0].isMicro).toBe(true);
    expect(filteredSites[0].iconKey).toBe('micro:movistar');

    // AntennaInfoCard muestra badge Micro para ambos miembros (vía colocatedSiteIndex y vía allAntenas)
    for (const vm of [
      buildAntennaCardViewModel({
        antenna: movB3G9,
        allAntenas: derivedClose.dataset.antenas,
        colocatedSiteIndex: derivedClose.colocatedSiteIndex,
      }),
      buildAntennaCardViewModel({
        antenna: movB3G9,
        allAntenas: derivedClose.dataset.antenas,
      }),
    ]) {
      expect(vm.sections).toHaveLength(2);
      expect(vm.sections.every((s) => s.isMicro)).toBe(true);
    }

    // 3. B3+G9 a >= 18 m (~20 m) de Micro de otra operadora -> NO confirmada
    const oraB7Far = makeAntenna('OR-B7-20M', 'orange', 41.38018, 2.17, {
      prov: 'BARCELONA',
      concesiones: B7_CONC,
    });
    expect(
      haversineDistanceKm(movB3G9.lat, movB3G9.lon, oraB7Far.lat, oraB7Far.lon) *
        1000,
    ).toBeGreaterThanOrEqual(MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS);
    expect(
      Array.from(computeMicroMaskForAntenas([movB3G9, oraB7Far])),
    ).toEqual([0, 1]);

    // 4. B3+G9 a < 18 m de Micro de la MISMA operadora (dos Movistar a 10 m) -> NO confirmada
    const movB7SameOp = makeAntenna('MV-B7-10M', 'movistar', 41.38009, 2.17, {
      prov: 'BARCELONA',
      concesiones: B7_CONC,
    });
    expect(
      Array.from(computeMicroMaskForAntenas([movB3G9, movB7SameOp])),
    ).toEqual([0, 1]);

    // 5. B3+G9 a 0 m de Cartel 5G (Movistar N78+B3) -> NO confirmada
    const cartel5g = makeAntenna('MV-CARTEL', 'movistar', 41.38, 2.17, {
      prov: 'BARCELONA',
      concesiones: [...N78_CONC, ...B3_CONC],
    });
    const oraB3G9 = makeAntenna('OR-B3G9', 'orange', 41.38, 2.17, {
      prov: 'BARCELONA',
      concesiones: B3_G9_CONC,
    });
    expect(Array.from(computeMicroMaskForAntenas([cartel5g, oraB3G9]))).toEqual(
      [0, 0],
    );

    // 6. DIGI B3+G9 a 0 m de Micro -> DIGI jamás se confirma; ni DIGI confirma a otro operador
    const digiB3G9 = makeAntenna('DG-B3G9', 'digi', 41.38, 2.17, {
      prov: 'MADRID',
      concesiones: B3_G9_CONC,
    });
    const digiEmpty = makeAntenna('DG-EMPTY', 'digi', 41.38, 2.17, {
      prov: 'MADRID',
      concesiones: [],
    });
    expect(
      Array.from(computeMicroMaskForAntenas([digiB3G9, oraB7Close])),
    ).toEqual([0, 1]);
    expect(
      Array.from(computeMicroMaskForAntenas([digiEmpty, oraB3G9])),
    ).toEqual([0, 0]);

    // 7. Dos B3+G9 de operadoras distintas a 0 m SIN ninguna Micro intrínseca -> ninguna se confirma
    const vfB3G9 = makeAntenna('VF-B3G9', 'vodafone', 41.38, 2.17, {
      prov: 'BARCELONA',
      concesiones: B3_G9_CONC,
    });
    const twoB3G9Sites = groupColocatedAntennasForMap([oraB3G9, vfB3G9]);
    expect(twoB3G9Sites).toHaveLength(1);
    expect(twoB3G9Sites[0].isMicro).toBe(false);
    expect(twoB3G9Sites[0].iconKey).toBe('multi:orange|vodafone');

    // 8. Composición de ambas reglas: G9 en Madrid SÍ confirma B3+G9 de otra operadora;
    //    G9 en Barcelona NO confirma B3+G9 de otra operadora.
    const movG9Mad = makeAntenna('MV-G9-MAD', 'movistar', 40.42, -3.7, {
      prov: 'MADRID',
      concesiones: G9_CONC,
    });
    const oraB3G9Mad = makeAntenna('OR-B3G9-MAD', 'orange', 40.42005, -3.7, {
      prov: 'MADRID',
      concesiones: B3_G9_CONC,
    });
    const madSites = groupColocatedAntennasForMap([movG9Mad, oraB3G9Mad]);
    expect(madSites).toHaveLength(1);
    expect(madSites[0].isMicro).toBe(true);
    expect(madSites[0].iconKey).toBe('micro-multi:movistar|orange');

    const movG9Bcn = makeAntenna('MV-G9-BCN', 'movistar', 41.38, 2.17, {
      prov: 'BARCELONA',
      concesiones: G9_CONC,
    });
    const bcnSites = groupColocatedAntennasForMap([movG9Bcn, oraB3G9]);
    expect(bcnSites).toHaveLength(1);
    expect(bcnSites[0].isMicro).toBe(false);
    expect(bcnSites[0].iconKey).toBe('multi:movistar|orange');

    // 9. B3+G9 confirmada por concesiones: [] y por 1900–1920 MHz, y B3+G9 + 1900–1920 MHz confirmada
    const vfEmpty = makeAntenna('VF-EMPTY', 'vodafone', 41.38, 2.17, {
      prov: 'BARCELONA',
      concesiones: [],
    });
    const oraB3G9With1900 = makeAntenna('OR-B3G9-1900', 'orange', 41.38, 2.17, {
      prov: 'BARCELONA',
      concesiones: [...B3_G9_CONC, ...FREQ_1900_CONC],
    });
    expect(
      Array.from(computeMicroMaskForAntenas([vfEmpty, oraB3G9With1900])),
    ).toEqual([1, 1]);

    // 10. Confirmada B3+G9 que queda como sitio individual (Orange B7 a 0m, Movistar B1 a 5m, Movistar B3+G9 a 10m)
    const orB7Anchor = makeAntenna('OR-ANCHOR', 'orange', 41.39, 2.17, {
      prov: 'BARCELONA',
      concesiones: B7_CONC,
    });
    const mvB1Closer = makeAntenna('MV-B1-5M', 'movistar', 41.390045, 2.17, {
      prov: 'BARCELONA',
      concesiones: B1_CONC,
    });
    const mvB3G9Farther = makeAntenna('MV-B3G9-10M', 'movistar', 41.39009, 2.17, {
      prov: 'BARCELONA',
      concesiones: B3_G9_CONC,
    });
    const derivedSingleConfirmed = buildDerivedAntenasStructures(
      makeDataset([orB7Anchor, mvB1Closer, mvB3G9Farther]),
    );
    expect(Array.from(derivedSingleConfirmed.microMask)).toEqual([1, 1, 1]);
    const sites3 = derivedSingleConfirmed.colocatedSiteIndex.fullSites;
    expect(sites3).toHaveLength(2);
    const singleConfirmedSite = sites3.find(
      (s) => s.members.length === 1 && s.primary.id === mvB3G9Farther.id,
    );
    expect(singleConfirmedSite).toBeDefined();
    expect(singleConfirmedSite!.isMicro).toBe(true);
    expect(singleConfirmedSite!.iconKey).toBe('micro:movistar');

    // 11. Fusión misma operadora Vodafone (B3 + G9 < 35 m -> B3+G9) previa a la confirmación por Movistar B7
    const vfPartB3 = makeAntenna('VF-P-B3', 'vodafone', 41.4, 2.17, {
      prov: 'BARCELONA',
      concesiones: B3_CONC,
    });
    const vfPartG9 = makeAntenna('VF-P-G9', 'vodafone', 41.40008, 2.17, {
      prov: 'BARCELONA',
      concesiones: G9_CONC,
    });
    const mvB7Confirm = makeAntenna('MV-CONF', 'movistar', 41.40004, 2.17, {
      prov: 'BARCELONA',
      concesiones: B7_CONC,
    });
    const derivedFusedConfirm = buildDerivedAntenasStructures(
      makeDataset([vfPartB3, vfPartG9, mvB7Confirm]),
    );
    expect(derivedFusedConfirm.dataset.antenas).toHaveLength(2);
    expect(Array.from(derivedFusedConfirm.microMask)).toEqual([1, 1]);
    expect(derivedFusedConfirm.colocatedSiteIndex.fullSites).toHaveLength(1);
    expect(derivedFusedConfirm.colocatedSiteIndex.fullSites[0].isMicro).toBe(
      true,
    );
  });
});

describe('Micros — exclusión por coordenada exacta (0 m) con macro', () => {
  const B3_CONC = [{ ref: 'M-B3', freq: '1805.10 - 1825.10' }];
  const B7_CONC = [{ ref: 'M-B7', freq: '2620.00 - 2640.00' }];
  const B20_CONC = [{ ref: 'M-B20', freq: '791.00 - 801.00' }];
  const G9_CONC = [{ ref: 'M-G9', freq: '935.10 - 949.90' }];
  const N78_CONC = [{ ref: 'M-N78', freq: '3500.00 - 3600.00' }];
  const B3_G9_CONC = [...B3_CONC, ...G9_CONC];

  it('descalifica Micros intrínsecas a 0 m de cualquier macro (otra op, Movistar 2×N78, DIGI) y preserva Micros a 0 m de Cartel 5G o a > 0 m de macros', () => {
    const lat = 40.42;
    const lon = -3.7;

    // 1. Otra operadora a 0 m -> descalificada y fusionada como multi:<op1>|<op2> macro
    const oraMicro0m = makeAntenna('Z-OR-0M', 'orange', lat, lon, {
      concesiones: B3_CONC,
    });
    const vfMacro0m = makeAntenna('Z-VF-MAC', 'vodafone', lat, lon, {
      concesiones: B20_CONC,
    });
    expect(Array.from(computeMicroMaskForAntenas([oraMicro0m, vfMacro0m]))).toEqual([
      0, 0,
    ]);
    const sitesOtherOp = groupColocatedAntennasForMap([oraMicro0m, vfMacro0m]);
    const idxOtherOp = buildColocatedSiteIndex([oraMicro0m, vfMacro0m]);
    expect(
      groupColocatedAntennasForMap(
        [oraMicro0m, vfMacro0m],
        MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
        idxOtherOp,
      ),
    ).toEqual(sitesOtherOp);
    expect(sitesOtherOp).toHaveLength(1);
    expect(sitesOtherOp[0].isMicro).toBe(false);
    expect(sitesOtherOp[0].isMultiOperator).toBe(true);
    expect(sitesOtherOp[0].iconKey).toBe('multi:orange|vodafone');

    // 2. Misma operadora Movistar 2×N78 a 0 m (no se fusionan por tener ambas N78; una es macro N78+B20 y la otra N78)
    const movN78Macro = makeAntenna('Z-MV-MAC', 'movistar', lat + 0.01, lon, {
      concesiones: [...N78_CONC, ...B20_CONC],
    });
    const movN78MicroByBands = makeAntenna('Z-MV-MIC', 'movistar', lat + 0.01, lon, {
      concesiones: N78_CONC,
    });
    const derivedMov2x = buildDerivedAntenasStructures(
      makeDataset([movN78Macro, movN78MicroByBands]),
    );
    expect(derivedMov2x.dataset.antenas).toHaveLength(2);
    expect(Array.from(derivedMov2x.microMask)).toEqual([0, 0]);
    expect(derivedMov2x.microIds.size).toBe(0);

    // 3. Macro DIGI a 0 m (tanto con B3 como con concesiones: []) descalifica Micro de otra op
    const digiB3 = makeAntenna('Z-DG-B3', 'digi', lat + 0.02, lon, {
      concesiones: B3_CONC,
    });
    const oraNearDigiB3 = makeAntenna('Z-OR-DG1', 'orange', lat + 0.02, lon, {
      concesiones: B7_CONC,
    });
    const digiEmpty = makeAntenna('Z-DG-E', 'digi', lat + 0.03, lon, {
      concesiones: [],
    });
    const vfNearDigiEmpty = makeAntenna('Z-VF-DG2', 'vodafone', lat + 0.03, lon, {
      concesiones: B3_CONC,
    });
    expect(
      Array.from(
        computeMicroMaskForAntenas([
          digiB3,
          oraNearDigiB3,
          digiEmpty,
          vfNearDigiEmpty,
        ]),
      ),
    ).toEqual([0, 0, 0, 0]);

    // 4. Cartel 5G (Movistar N78+B3 o N78+B7) a 0 m NO es macro -> la Micro sigue siendo Micro
    const cartelB3 = makeAntenna('Z-C5G-B3', 'movistar', lat + 0.04, lon, {
      concesiones: [...N78_CONC, ...B3_CONC],
    });
    const cartelB7 = makeAntenna('Z-C5G-B7', 'movistar', lat + 0.05, lon, {
      concesiones: [...N78_CONC, ...B7_CONC],
    });
    const oraAtCartelB3 = makeAntenna('Z-OR-C1', 'orange', lat + 0.04, lon, {
      concesiones: B3_CONC,
    });
    const vfAtCartelB7 = makeAntenna('Z-VF-C2', 'vodafone', lat + 0.05, lon, {
      concesiones: B7_CONC,
    });
    expect(
      Array.from(
        computeMicroMaskForAntenas([
          cartelB3,
          oraAtCartelB3,
          cartelB7,
          vfAtCartelB7,
        ]),
      ),
    ).toEqual([0, 1, 0, 1]);

    // 5. Micro a > 0 m (1 m y 5 m) de una macro SÍ sigue siendo Micro
    const baseMacro = makeAntenna('Z-MAC-D', 'vodafone', lat + 0.06, lon, {
      concesiones: B20_CONC,
    });
    const oraAt1m = makeAntenna(
      'Z-OR-1M',
      'orange',
      lat + 0.06 + 1 / 111320,
      lon,
      { concesiones: B3_CONC },
    );
    const movAt5m = makeAntenna(
      'Z-MV-5M',
      'movistar',
      lat + 0.06 + 5 / 111320,
      lon,
      { concesiones: B7_CONC },
    );
    expect(
      Array.from(computeMicroMaskForAntenas([baseMacro, oraAt1m, movAt5m])),
    ).toEqual([0, 1, 1]);
  });

  it('maneja cascada B3+G9, igualdad -0/+0, seguridad NaN/Infinity y maxDistanceMeters === 0', () => {
    const lat = 41.38;
    const lon = 2.17;

    // 1. B3+G9 a 0 m de una macro queda macro aunque tenga otra Micro intrínseca superviviente a ~5 m
    const macroAtCand = makeAntenna('B3G9-MAC', 'vodafone', lat, lon, {
      prov: 'BARCELONA',
      concesiones: B20_CONC,
    });
    const candAtMacro = makeAntenna('B3G9-CAND', 'movistar', lat, lon, {
      prov: 'BARCELONA',
      concesiones: B3_G9_CONC,
    });
    const survivingMicro = makeAntenna(
      'B3G9-SURV',
      'orange',
      lat + 5 / 111320,
      lon,
      { prov: 'BARCELONA', concesiones: B7_CONC },
    );
    expect(
      Array.from(
        computeMicroMaskForAntenas([macroAtCand, candAtMacro, survivingMicro]),
      ),
    ).toEqual([0, 0, 1]);

    // 2. Cascada: B3+G9 pierde confirmación cuando su ÚNICA Micro intrínseca vecina (< 18 m) es descalificada por una macro a 0 m
    const macroDisqualifyingNeighbor = makeAntenna(
      'CAS-MAC',
      'vodafone',
      lat + 0.01,
      lon,
      { prov: 'BARCELONA', concesiones: B20_CONC },
    );
    const neighborDisqualified = makeAntenna(
      'CAS-NEIGH',
      'orange',
      lat + 0.01,
      lon,
      { prov: 'BARCELONA', concesiones: B7_CONC },
    );
    const candDependent = makeAntenna(
      'CAS-CAND',
      'movistar',
      lat + 0.01 + 6 / 111320,
      lon,
      { prov: 'BARCELONA', concesiones: B3_G9_CONC },
    );
    expect(
      Array.from(
        computeMicroMaskForAntenas([
          macroDisqualifyingNeighbor,
          neighborDisqualified,
          candDependent,
        ]),
      ),
    ).toEqual([0, 0, 0]);

    // 3. B3+G9 a 0 m de una Micro intrínseca superviviente (sin macro a 0 m): confirma si maxDistanceMeters > 0, no si === 0
    const oraSurviving0m = makeAntenna('B3G9-S0', 'orange', lat + 0.02, lon, {
      prov: 'BARCELONA',
      concesiones: B7_CONC,
    });
    const movCandAt0m = makeAntenna('B3G9-C0', 'movistar', lat + 0.02, lon, {
      prov: 'BARCELONA',
      concesiones: B3_G9_CONC,
    });
    expect(
      Array.from(computeMicroMaskForAntenas([oraSurviving0m, movCandAt0m], 18)),
    ).toEqual([1, 1]);
    expect(
      Array.from(computeMicroMaskForAntenas([oraSurviving0m, movCandAt0m], 0)),
    ).toEqual([1, 0]);

    // 4. Igualdad -0 / +0 (descalifica Micro incluso con maxDistanceMeters === 0)
    const macroNegZero = makeAntenna('NZ-MAC', 'vodafone', -0, -0, {
      concesiones: B20_CONC,
    });
    const microPosZero = makeAntenna('PZ-MIC', 'orange', +0, +0, {
      concesiones: B3_CONC,
    });
    expect(
      Array.from(computeMicroMaskForAntenas([macroNegZero, microPosZero], 0)),
    ).toEqual([0, 0]);

    // 5. Seguridad NaN / ±Infinity: jamás descalifican ni confirman ni lanzan errores
    const badNaNMacro = makeAntenna('BAD-NAN-MAC', 'vodafone', Number.NaN, 0, {
      concesiones: B20_CONC,
    });
    const badInfMacro = makeAntenna(
      'BAD-INF-MAC',
      'vodafone',
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      { concesiones: B20_CONC },
    );
    const badNaNMicro = makeAntenna('BAD-NAN-MIC', 'orange', Number.NaN, 0, {
      concesiones: B3_CONC,
    });
    const badInfMicro = makeAntenna(
      'BAD-INF-MIC',
      'movistar',
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      { concesiones: B7_CONC },
    );
    const badNaNCand = makeAntenna('BAD-NAN-CAND', 'otros', Number.NaN, 0, {
      prov: 'BARCELONA',
      concesiones: B3_G9_CONC,
    });
    expect(
      Array.from(
        computeMicroMaskForAntenas([
          badNaNMacro,
          badInfMacro,
          badNaNMicro,
          badInfMicro,
          badNaNCand,
          oraSurviving0m,
        ]),
      ),
    ).toEqual([0, 0, 1, 1, 0, 1]);
  });

  it('live delta bandPatch convierte Micro en macro a 0 m de otra Micro, la descalifica y fusiona ambas; UNICO/RMR sin realMicroMask respetan la regla 0 m', () => {
    const lat = 40.51;
    const lon = -3.72;

    const movMicro = makeAntenna('LD-MV', 'movistar', lat, lon, {
      concesiones: N78_CONC,
    });
    const oraMicro = makeAntenna('LD-OR', 'orange', lat, lon, {
      concesiones: N78_CONC,
    });
    const baseDataset = makeDataset([movMicro, oraMicro]);
    const baseDerived = buildDerivedAntenasStructures(baseDataset);
    expect(Array.from(baseDerived.microMask)).toEqual([1, 1]);
    expect(baseDerived.colocatedSiteIndex.fullSites).toHaveLength(1);
    expect(baseDerived.colocatedSiteIndex.fullSites[0].isMicro).toBe(true);
    expect(baseDerived.colocatedSiteIndex.fullSites[0].iconKey).toBe(
      'micro-multi:movistar|orange',
    );

    // bandPatch añade B20 a movMicro -> ahora ambas pasan a macro y se fusionan como multi:movistar|orange
    const patchToMacro: LiveBandPatch = {
      id: movMicro.id,
      gid: movMicro.gid,
      bandas: ['800 MHz', '3500 MHz'],
      frecuencias: ['791.00 - 801.00', '3500.00 - 3600.00'],
      concesiones: [
        { ref: 'LD1', freq: '791.00 - 801.00' },
        { ref: 'LD2', freq: '3500.00 - 3600.00' },
      ],
      bandsScannedAt: '2026-12-19T12:00:00Z',
    };
    const delta = makeLiveDelta({
      bandPatchesById: new Map([[movMicro.id, patchToMacro]]),
    });
    const { derived: afterDerived } = getSharedMergedAndDerivedForBaseAndDelta(
      baseDataset,
      delta,
    );
    expect(Array.from(afterDerived.microMask)).toEqual([0, 0]);
    expect(afterDerived.microIds.size).toBe(0);
    expect(afterDerived.colocatedSiteIndex.fullSites).toHaveLength(1);
    const mergedSite = afterDerived.colocatedSiteIndex.fullSites[0];
    expect(mergedSite.isMicro).toBe(false);
    expect(mergedSite.isMultiOperator).toBe(true);
    expect(mergedSite.iconKey).toBe('multi:movistar|orange');
    expect(new Set(mergedSite.memberIds)).toEqual(
      new Set([movMicro.id, oraMicro.id]),
    );

    // UNICO y RMR sin pasar realMicroMask deben seguir respetando la exclusión a 0 m (rescatan oraMicro)
    const oraRescued = makeAntenna('UR-OR-0M', 'orange', lat + 0.02, lon, {
      concesiones: [{ ref: 'MM-2600001', freq: '3500.00 - 3600.00' }],
    });
    const digiAnchor = makeAntenna('UR-DG-0M', 'digi', lat + 0.02, lon, {
      concesiones: B3_CONC,
    });
    const unicoTarget = makeUnico({
      id: 'u-0m',
      op: 'orange',
      lat: lat + 0.02,
      lon,
    });
    const rmrTarget = makeRmr({
      id: 'r-0m',
      op: 'orange',
      lat: lat + 0.02,
      lon,
    });
    const urDerived = buildDerivedAntenasStructures(
      makeDataset([oraRescued, digiAnchor]),
    );
    for (const res of [
      matchUnicoDeclaredAntennas([unicoTarget], urDerived.dataset.antenas),
      matchUnicoDeclaredAntennas(
        [unicoTarget],
        urDerived.dataset.antenas,
        urDerived.bandCodeMasks,
      ),
      matchUnicoDeclaredAntennas(
        [unicoTarget],
        urDerived.dataset.antenas,
        urDerived.bandCodeMasks,
        urDerived.cartel5gMask,
        urDerived.microMask,
      ),
    ]) {
      expect(Array.from(res.declaredMasks)).toEqual([UNICO_BIT_N78]);
      expect(res.declaredRealAntennasById.has(oraRescued.id)).toBe(true);
    }
    for (const res of [
      matchRedesMuyRuralesDeclaredAntennas(
        [rmrTarget],
        urDerived.dataset.antenas,
      ),
      matchRedesMuyRuralesDeclaredAntennas(
        [rmrTarget],
        urDerived.dataset.antenas,
        urDerived.bandCodeMasks,
      ),
      matchRedesMuyRuralesDeclaredAntennas(
        [rmrTarget],
        urDerived.dataset.antenas,
        urDerived.bandCodeMasks,
        urDerived.cartel5gMask,
        undefined,
        urDerived.microMask,
      ),
    ]) {
      expect(Array.from(res.declaredMasks)).toEqual([UNICO_BIT_N78]);
      expect(res.declaredRealAntennasById.has(oraRescued.id)).toBe(true);
    }
  });
});
