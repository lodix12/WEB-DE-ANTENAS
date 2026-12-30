import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { describe, expect, it, vi } from 'vitest';

let mockStyleMenuOpen = false;

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  let callIndex = 0;
  return {
    ...actual,
    useState: (initial: unknown) => {
      if (mockStyleMenuOpen && callIndex === 0) {
        callIndex += 1;
        return [true, () => {}];
      }
      callIndex += 1;
      return actual.useState(initial);
    },
    __resetMockUseStateCallIndex: () => {
      callIndex = 0;
    },
  };
});

import * as ReactModule from 'react';
import { FiberBackhaulIcon } from '../components/map/MapLayerIcons';
import { MapOverlays } from '../components/map/MapOverlays';
import { AppHeader } from '../components/ui/AppHeader';
import { FilterPanel } from '../components/ui/FilterPanel';
import { OPERATOR_ORDER, type AntennaRecord } from '../types/antena';
import { computePinOperatorsPopoverPosition, resolveBackhaulProjectsLayerStyle } from '../types/map';
import { RMR_OPERATOR_ORDER } from '../types/redesMuyRurales5g';
import { UNICO_OPERATOR_ORDER } from '../types/unico5g';
import {
  UNICO_BACKHAUL_MATCHABLE_OPERATORS,
  UNICO_BACKHAUL_MAX_MATCH_DISTANCE_KM,
  UNICO_BACKHAUL_OPERATOR_META,
  UNICO_BACKHAUL_OPERATOR_ORDER,
  type UnicoBackhaulSite,
} from '../types/unicoBackhaul';
import { resolveDatasetVersionFromMeta } from '../utils/datasetCache';
import {
  UNICO_BACKHAUL_ICON_PREFIX,
  UNICO_BACKHAUL_ICON_STOPS,
  UNICO_BACKHAUL_LAYER_ID,
  UNICO_BACKHAUL_PENDING_ICON_STOPS,
  UNICO_BACKHAUL_SOURCE_ID,
  buildUnicoBackhaulProjectsGeoJson,
  createUnicoBackhaulPinImageData,
  formatUnicoBackhaulPinPopupHtml,
  getOrCreateUnicoBackhaulPinSprite,
  getUnicoBackhaulPinIconKey,
  groupUnicoBackhaulSitesAtCoords,
  parseUnicoBackhaulPinIconKey,
} from '../utils/unicoBackhaulMap';
import { UnicoBackhaulView } from '../views/UnicoBackhaulView';
import {
  buildDerivedAntenasStructures,
  computeMapFilterFacetCounts,
  filterAntenasBySubsidyPrograms,
  parseCustomAntenasJson,
  resolveSubsidyFiltersToRelax,
} from './useAntenasData';
import { DATASET_META_QUERY_KEY, parseDatasetMetaJson } from './useDatasetMeta';
import {
  UNICO_BACKHAUL_QUERY_KEY,
  computeUnicoBackhaulSimpleSummary,
  getUnicoBackhaulDeclaredMaskFromPersisted,
  matchUnicoBackhaulDeclaredAntennas,
  parseUnicoBackhaulJson,
  validateUnicoBackhaulSearch,
} from './useUnicoBackhaulData';
import { useWorkspace, type WorkspaceContextValue } from './useWorkspace';
import { WorkspaceProvider } from './WorkspaceProvider';

function resetStyleMenuStateMock(openStyleMenu: boolean) {
  mockStyleMenuOpen = openStyleMenu;
  (
    ReactModule as unknown as { __resetMockUseStateCallIndex: () => void }
  ).__resetMockUseStateCallIndex();
}

async function readUtf8(url: URL): Promise<string> {
  const fsSpecifier = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
    readFileSync: (path: URL, encoding: string) => string;
  };
  return readFileSync(url, 'utf-8');
}

function makeAntenna(
  overrides: Partial<AntennaRecord> &
    Pick<AntennaRecord, 'id' | 'op' | 'lat' | 'lon'>,
): AntennaRecord {
  const frecuencias = overrides.frecuencias ?? [
    '791 - 801 MHz',
    '1805 - 1825 MHz',
  ];
  const defaultConcesiones = frecuencias.map((freq, idx) => ({
    ref: `MM-1500${String(idx + 1).padStart(3, '0')}`,
    freq,
  }));
  return {
    gid: overrides.gid ?? (overrides.id.replace(/\D+/g, '') || '1001'),
    opRaw:
      overrides.opRaw ??
      (overrides.op === 'movistar'
        ? 'TELEFONICA MOVILES ESPAÑA, S.A.U.'
        : 'ORANGE ESPAGNE, S.A.U.'),
    mun: overrides.mun ?? 'MADRID',
    prov: overrides.prov ?? 'MADRID',
    dir: overrides.dir ?? 'C/ EJEMPLO 1',
    bandas: overrides.bandas ?? ['800 MHz', '1800 MHz'],
    frecuencias,
    concesiones: overrides.concesiones ?? defaultConcesiones,
    ...overrides,
  };
}

function makeSite(
  overrides: Partial<UnicoBackhaulSite> &
    Pick<UnicoBackhaulSite, 'id' | 'op' | 'lat' | 'lon'>,
): UnicoBackhaulSite {
  return {
    empresa:
      overrides.empresa ?? UNICO_BACKHAUL_OPERATOR_META[overrides.op].label,
    ccaa: overrides.ccaa ?? 'Andalucía',
    prov: overrides.prov ?? 'ALMERÍA',
    mun: overrides.mun ?? 'Abla',
    ...overrides,
  };
}

describe('UNICO 5G Backhaul — parser, emparejamiento 500 m, mapa y UI', () => {
  it('parseUnicoBackhaulJson valida payloads correctos y rechaza GeoJSON, campos prohibidos y operadoras inválidas', () => {
    const validRaw = {
      schemaVersion: 1,
      program: 'UNICO 5G Backhaul',
      updatedAt: '2026-12-25T15:00:00Z',
      total: 3,
      operators: {
        lyntia: 1,
        avatel: 0,
        adamo: 0,
        movistar: 1,
        gurbtec: 0,
        orange: 1,
        tradia: 0,
      },
      declaredUpdatedAt: '2026-12-21T23:41:23Z',
      declaredSummary: {
        eligibleTotal: 2,
        declared: 1,
        byOperator: {
          movistar: { total: 1, declared: 1 },
          orange: { total: 1, declared: 0 },
        },
      },
      declaredMasks: [1, 1, 0], // el primer 1 es lyntia -> debe normalizarse a 0
      antenas: [
        makeSite({ id: 'ubh-1', op: 'lyntia', lat: 37.15, lon: -2.75 }),
        makeSite({ id: 'ubh-2', op: 'movistar', lat: 36.65, lon: -5.65 }),
        makeSite({
          id: 'ubh-3',
          op: 'orange',
          empresa: 'Orange (Totem)',
          lat: 41.2,
          lon: -4.1,
        }),
      ],
    };

    const parsed = parseUnicoBackhaulJson(validRaw);
    expect(parsed.total).toBe(3);
    expect(parsed.operators.lyntia).toBe(1);
    expect(parsed.operators.movistar).toBe(1);
    expect(parsed.operators.orange).toBe(1);
    expect(parsed.antenas[2].empresa).toBe('Orange (Totem)');
    expect(parsed.declaredMasks).toEqual([0, 1, 0]);
    expect(getUnicoBackhaulDeclaredMaskFromPersisted(parsed, 0)).toBe(0);
    expect(getUnicoBackhaulDeclaredMaskFromPersisted(parsed, 1)).toBe(1);
    expect(getUnicoBackhaulDeclaredMaskFromPersisted(parsed, 2)).toBe(0);

    // Rechaza GeoJSON
    expect(() =>
      parseUnicoBackhaulJson({ type: 'FeatureCollection', features: [] }),
    ).toThrow(/GeoJSON/i);
    expect(() =>
      parseUnicoBackhaulJson({ type: 'Feature', geometry: null }),
    ).toThrow(/GeoJSON/i);
    expect(() =>
      parseUnicoBackhaulJson({
        antenas: [
          {
            ...makeSite({ id: 'ubh-1', op: 'movistar', lat: 40, lon: -3 }),
            geometry: { type: 'Point', coordinates: [-3, 40] },
          },
        ],
      }),
    ).toThrow(/GeoJSON/i);

    // Rechaza claves de emplazamiento / SETELECO prohibidas
    for (const forbiddenKey of [
      'codigo_seteleco',
      'emplazamiento',
      'codigoEmplazamiento',
      'idPropietario',
    ]) {
      expect(() =>
        parseUnicoBackhaulJson({
          antenas: [
            {
              ...makeSite({ id: 'ubh-1', op: 'movistar', lat: 40, lon: -3 }),
              [forbiddenKey]: '04_04001_000001',
            },
          ],
        }),
      ).toThrow(/prohibid/i);
    }

    // Rechaza operadoras inválidas
    expect(() =>
      parseUnicoBackhaulJson({
        antenas: [
          {
            id: 'ubh-1',
            op: 'vodafone',
            empresa: 'Vodafone',
            ccaa: 'Andalucía',
            prov: 'SEVILLA',
            mun: 'Sevilla',
            lat: 37.38,
            lon: -5.99,
          },
        ],
      }),
    ).toThrow(/Operadora inválida/i);
  });

  it('matchUnicoBackhaulDeclaredAntennas empareja Telefónica y Orange (+Totem) a <= 500 m sin filtrar banda ni año, excluye Cartel 5G/Micro y nunca empareja otras 5 empresas', () => {
    expect(UNICO_BACKHAUL_MAX_MATCH_DISTANCE_KM).toBe(0.5);

    const baseLat = 40.0;
    const baseLon = -3.0;
    // ~450 m al norte (0.00405° lat ≈ 450 m <= 500 m)
    const lat450m = baseLat + 0.00405;
    // ~510 m al norte (0.00459° lat ≈ 510 m > 500 m)
    const lat510m = baseLat + 0.00459;

    const sites: UnicoBackhaulSite[] = [
      // 0: movistar con antena 2G/4G antigua (2012) a 450 m -> DEBE emparejar
      makeSite({ id: 'ubh-mov-ok', op: 'movistar', lat: baseLat, lon: baseLon }),
      // 1: movistar con única antena a 510 m -> NO debe emparejar
      makeSite({ id: 'ubh-mov-far', op: 'movistar', lat: 41.0, lon: -3.0 }),
      // 2: orange (Totem) con antena Xfera 3G/4G de 2016 a 0 m -> DEBE emparejar
      makeSite({
        id: 'ubh-org-totem',
        op: 'orange',
        empresa: 'Orange (Totem)',
        lat: 42.0,
        lon: -3.0,
      }),
      // 3: movistar frente a Cartel 5G (N78 + B3) y Micro (solo B7) a 0 m -> NO debe emparejar
      makeSite({
        id: 'ubh-mov-excl',
        op: 'movistar',
        lat: 43.0,
        lon: -3.0,
      }),
      // 4..8: las 5 empresas no emparejables con antena real justo a 0 m -> NUNCA emparejan
      makeSite({ id: 'ubh-lyntia', op: 'lyntia', lat: 40.0, lon: -4.0 }),
      makeSite({ id: 'ubh-avatel', op: 'avatel', lat: 40.0, lon: -4.0 }),
      makeSite({ id: 'ubh-adamo', op: 'adamo', lat: 40.0, lon: -4.0 }),
      makeSite({ id: 'ubh-gurbtec', op: 'gurbtec', lat: 40.0, lon: -4.0 }),
      makeSite({ id: 'ubh-tradia', op: 'tradia', lat: 40.0, lon: -4.0 }),
    ];

    const realAntenas: AntennaRecord[] = [
      // Macro Movistar 2G/4G de 2012 (sin 5G!) a 450 m de ubh-mov-ok
      makeAntenna({
        id: 'ant-mov-2012',
        op: 'movistar',
        lat: lat450m,
        lon: baseLon,
        bandas: ['900 MHz', '800 MHz'],
        frecuencias: ['925 - 935 MHz', '791 - 801 MHz'],
        concesiones: [
          { ref: 'MM-1200001', freq: '925 - 935 MHz' },
          { ref: 'MM-1200002', freq: '791 - 801 MHz' },
        ],
      }),
      // Macro Movistar a 510 m de ubh-mov-far (> 500 m)
      makeAntenna({
        id: 'ant-mov-far',
        op: 'movistar',
        lat: 41.0 + (lat510m - baseLat),
        lon: -3.0,
        bandas: ['3500 MHz', '700 MHz', '800 MHz'],
        frecuencias: ['3500 - 3600 MHz', '758 - 768 MHz', '791 - 801 MHz'],
      }),
      // Macro Xfera/MasOrange 4G/3G de 2016 (sin 5G, con banda baja 800 MHz) en el punto de ubh-org-totem
      makeAntenna({
        id: 'ant-xfera-2016',
        op: 'orange',
        opRaw: 'XFERA MÓVILES, S.A.U.',
        lat: 42.0,
        lon: -3.0,
        bandas: ['800 MHz', '1800 MHz', '2100 MHz'],
        frecuencias: ['791 - 801 MHz', '1805 - 1825 MHz', '2110 - 2130 MHz'],
        concesiones: [
          { ref: 'MM-1600001', freq: '791 - 801 MHz' },
          { ref: 'MM-1600002', freq: '1805 - 1825 MHz' },
          { ref: 'MM-1600003', freq: '2110 - 2130 MHz' },
        ],
      }),
      // Cartel 5G de Telefónica (exclusivamente N78 + B3) en ubh-mov-excl -> excluido
      makeAntenna({
        id: 'ant-mov-cartel',
        op: 'movistar',
        lat: 43.0,
        lon: -3.0,
        bandas: ['3500 MHz', '1800 MHz'],
        frecuencias: ['3500 - 3600 MHz', '1805 - 1825 MHz'],
      }),
      // Micro de Telefónica (solo B7 aislada) en ubh-mov-excl -> excluida
      makeAntenna({
        id: 'ant-mov-micro',
        op: 'movistar',
        lat: 43.0005,
        lon: -3.0,
        bandas: ['2600 MHz'],
        frecuencias: ['2620 - 2640 MHz'],
      }),
      // Antenas reales en (40.0, -4.0) para comprobar que lyntia/avatel/adamo/gurbtec/tradia nunca emparejan
      makeAntenna({
        id: 'ant-mov-other',
        op: 'movistar',
        lat: 40.0,
        lon: -4.0,
      }),
      makeAntenna({
        id: 'ant-org-other',
        op: 'orange',
        lat: 40.0,
        lon: -4.0,
      }),
    ];

    const result = matchUnicoBackhaulDeclaredAntennas(sites, realAntenas);

    expect(result.declaredMasks).toEqual([1, 0, 1, 0, 0, 0, 0, 0, 0]);
    expect(Array.from(result.declaredProjectIds).sort()).toEqual([
      'ubh-mov-ok',
      'ubh-org-totem',
    ]);
    expect(result.matchedRealAntennaIdByProjectId.get('ubh-mov-ok')).toBe(
      'ant-mov-2012',
    );
    expect(result.matchedRealAntennaIdByProjectId.get('ubh-org-totem')).toBe(
      'ant-xfera-2016',
    );
    expect(result.declaredRealAntennasById.get('ant-xfera-2016')?.empresa).toBe(
      'Orange (Totem)',
    );
    expect(result.declaredSummary).toEqual({
      eligibleTotal: 4,
      declared: 2,
      byOperator: {
        movistar: { total: 3, declared: 1 },
        orange: { total: 1, declared: 1 },
      },
    });
  });

  it('matchUnicoBackhaulDeclaredAntennas resuelve emparejamiento 1-a-1 voraz por mínima distancia global por operadora', () => {
    const sites: UnicoBackhaulSite[] = [
      // Más lejano a ant-A (300 m) pero único cerca de ant-B (450 m)
      makeSite({ id: 'ubh-far', op: 'movistar', lat: 40.0027, lon: -3.0 }),
      // Más cercano a ant-A (50 m)
      makeSite({ id: 'ubh-near', op: 'movistar', lat: 40.00045, lon: -3.0 }),
      // Orange en el mismo punto que ubh-near: empareja independientemente con ant-org
      makeSite({ id: 'ubh-org', op: 'orange', lat: 40.00045, lon: -3.0 }),
    ];

    const realAntenas: AntennaRecord[] = [
      makeAntenna({ id: 'ant-A', op: 'movistar', lat: 40.0, lon: -3.0 }),
      makeAntenna({ id: 'ant-B', op: 'movistar', lat: 40.0067, lon: -3.0 }),
      makeAntenna({ id: 'ant-org', op: 'orange', lat: 40.0, lon: -3.0 }),
    ];

    const res = matchUnicoBackhaulDeclaredAntennas(sites, realAntenas);
    expect(res.matchedRealAntennaIdByProjectId.get('ubh-near')).toBe('ant-A');
    expect(res.matchedRealAntennaIdByProjectId.get('ubh-far')).toBe('ant-B');
    expect(res.matchedRealAntennaIdByProjectId.get('ubh-org')).toBe('ant-org');
    expect(res.declaredSummary.declared).toBe(3);
  });

  it('mantiene paridad bit a bit con public/data/unico-backhaul.json, antenas.json y meta.json (8.156 emplazamientos, 509/824 enlazados)', async () => {
    const [backhaulText, antenasText, metaText] = await Promise.all([
      readUtf8(
        new URL('../../public/data/unico-backhaul.json', import.meta.url),
      ),
      readUtf8(new URL('../../public/data/antenas.json', import.meta.url)),
      readUtf8(new URL('../../public/data/meta.json', import.meta.url)),
    ]);

    expect(backhaulText).not.toContain('codigo_seteleco');

    const dataset = parseUnicoBackhaulJson(JSON.parse(backhaulText));
    const meta = parseDatasetMetaJson(JSON.parse(metaText));

    expect(dataset.total).toBe(8156);
    expect(dataset.antenas.length).toBe(8156);
    expect(dataset.operators).toEqual({
      lyntia: 2889,
      avatel: 2697,
      adamo: 1677,
      movistar: 768,
      gurbtec: 65,
      orange: 56,
      tradia: 4,
    });

    // Verifica orden estrictamente descendente en UNICO_BACKHAUL_OPERATOR_ORDER
    for (let i = 1; i < UNICO_BACKHAUL_OPERATOR_ORDER.length; i++) {
      const prevOp = UNICO_BACKHAUL_OPERATOR_ORDER[i - 1];
      const currOp = UNICO_BACKHAUL_OPERATOR_ORDER[i];
      expect(dataset.operators[prevOp]).toBeGreaterThan(
        dataset.operators[currOp],
      );
    }

    expect(dataset.declaredSummary).toEqual({
      eligibleTotal: 824,
      declared: 509,
      byOperator: {
        movistar: { total: 768, declared: 467 },
        orange: { total: 56, declared: 42 },
      },
    });

    // Paridad exacta contra meta.json y datasetCache
    expect(meta.unicoBackhaul).toEqual({
      total: 8156,
      declaredUpdatedAt: dataset.declaredUpdatedAt,
    });
    expect(resolveDatasetVersionFromMeta(meta, 'unico-backhaul')).toBe(
      `${dataset.declaredUpdatedAt}|8156`,
    );

    // Paridad bit a bit Python vs TypeScript ejecutando el emparejamiento en vivo sobre antenas.json real
    const antenasDataset = parseCustomAntenasJson(JSON.parse(antenasText));
    const derived = buildDerivedAntenasStructures(antenasDataset);
    const liveMatch = matchUnicoBackhaulDeclaredAntennas(
      dataset.antenas,
      derived.dataset.antenas,
      derived.bandCodeMasks,
      derived.cartel5gMask,
      derived.microMask,
    );

    expect(liveMatch.declaredSummary).toEqual(dataset.declaredSummary);
    expect(liveMatch.declaredMasks).toEqual(dataset.declaredMasks);
  });

  it('unicoBackhaulMap genera claves, colores ADAMO/resto, sprites 64x76, GeoJSON, agrupación y HTML de popup', () => {
    expect(UNICO_BACKHAUL_SOURCE_ID).toBe('unico-backhaul-source');
    expect(UNICO_BACKHAUL_LAYER_ID).toBe('unico-backhaul-points');
    expect(UNICO_BACKHAUL_ICON_PREFIX).toBe('backhaul-coord:');

    // Colores de icono dentro de la chincheta: ADAMO #FFFFFF, resto #000000, y cuerpo sólido sin borde blanco
    expect(UNICO_BACKHAUL_OPERATOR_META.adamo.pinColor).toBe('#000000');
    expect(UNICO_BACKHAUL_OPERATOR_META.adamo.pinIconColor).toBe('#FFFFFF');
    expect(UNICO_BACKHAUL_OPERATOR_META.adamo.needsDarkBorder).toBe(true);
    const prevDocument = globalThis.document;
    const prevImageData = globalThis.ImageData;
    const strokesByOp = new Map<
      string,
      Array<{ strokeStyle: string; lineWidth: number }>
    >();
    try {
      let currentOp = '';
      const fakeCtx = {
        save() {},
        restore() {},
        translate() {},
        scale() {},
        beginPath() {},
        closePath() {},
        moveTo() {},
        lineTo() {},
        bezierCurveTo() {},
        arc() {},
        ellipse() {},
        fill() {},
        stroke() {
          const list = strokesByOp.get(currentOp) ?? [];
          list.push({
            strokeStyle: String(this.strokeStyle),
            lineWidth: Number(this.lineWidth),
          });
          strokesByOp.set(currentOp, list);
        },
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        lineJoin: 'miter',
        lineCap: 'butt',
        getImageData(x: number, y: number, w: number, h: number) {
          void x;
          void y;
          return {
            width: w,
            height: h,
            data: new Uint8ClampedArray(w * h * 4),
          };
        },
      };
      (globalThis as unknown as Record<string, unknown>).document = {
        createElement: () => ({
          width: 0,
          height: 0,
          getContext: () => fakeCtx,
        }),
      };
      (globalThis as unknown as Record<string, unknown>).ImageData = class {
        width: number;
        height: number;
        data: Uint8ClampedArray;
        constructor(w: number, h: number) {
          this.width = w;
          this.height = h;
          this.data = new Uint8ClampedArray(w * h * 4);
        }
      };

      for (const op of UNICO_BACKHAUL_OPERATOR_ORDER) {
        currentOp = op;
        const key = getUnicoBackhaulPinIconKey(op);
        expect(key).toBe(`backhaul-coord:${op}`);
        expect(parseUnicoBackhaulPinIconKey(key)).toBe(op);
        if (op !== 'adamo') {
          expect(UNICO_BACKHAUL_OPERATOR_META[op].pinIconColor).toBe('#000000');
        }
        const img = createUnicoBackhaulPinImageData(op);
        expect(img.width).toBe(64);
        expect(img.height).toBe(76);
        const opStrokes = strokesByOp.get(op) ?? [];
        expect(opStrokes.length).toBeGreaterThan(0);
        // Sin borde blanco (antes lineWidth=1.9, strokeStyle='#FFFFFF')
        expect(opStrokes[0].strokeStyle).toBe('rgba(15, 23, 42, 0.45)');
        expect(opStrokes.some((s) => s.lineWidth === 1.9)).toBe(false);
        if (op !== 'adamo') {
          expect(
            opStrokes.some((s) => s.strokeStyle.toUpperCase() === '#FFFFFF'),
          ).toBe(false);
        }
        expect(getOrCreateUnicoBackhaulPinSprite(key)?.width).toBe(64);
      }
    } finally {
      (globalThis as unknown as Record<string, unknown>).document = prevDocument;
      (globalThis as unknown as Record<string, unknown>).ImageData =
        prevImageData;
    }
    expect(parseUnicoBackhaulPinIconKey('unico-coord:movistar')).toBeNull();
    expect(parseUnicoBackhaulPinIconKey('backhaul-coord:vodafone')).toBeNull();
    expect(getOrCreateUnicoBackhaulPinSprite('unico-coord:orange')).toBeNull();

    const sites: UnicoBackhaulSite[] = [
      makeSite({
        id: 'ubh-totem',
        op: 'orange',
        empresa: 'Orange (Totem)',
        ccaa: 'Aragón',
        prov: 'HUESCA',
        mun: 'Aínsa-Sobrarbe',
        lat: 42.416667,
        lon: 0.138889,
      }),
      makeSite({
        id: 'ubh-lyntia',
        op: 'lyntia',
        empresa: 'Lyntia',
        ccaa: 'Andalucía',
        prov: 'ALMERÍA',
        mun: 'Abla',
        lat: 37.153231,
        lon: -2.756705,
      }),
      makeSite({
        id: 'ubh-avatel-1',
        op: 'avatel',
        empresa: 'Avatel',
        ccaa: 'Andalucía',
        prov: 'SEVILLA',
        mun: 'Castilblanco de los Arroyos',
        lat: 37.674,
        lon: -5.988,
      }),
      makeSite({
        id: 'ubh-avatel-2',
        op: 'avatel',
        empresa: 'Avatel',
        ccaa: 'Andalucía',
        prov: 'SEVILLA',
        mun: 'Castilblanco de los Arroyos',
        lat: 37.674,
        lon: -5.988,
      }),
    ];

    const declaredProjectIds = new Set(['ubh-totem']);
    const matchedAntennaIdByProjectId = new Map([['ubh-totem', 'ant-org-1']]);
    const declaredRealAntennasById = new Map([
      [
        'ant-org-1',
        {
          projectId: 'ubh-totem',
          op: 'orange' as const,
          empresa: 'Orange (Totem)',
          distKm: 0.145,
          mun: 'Aínsa-Sobrarbe',
          prov: 'HUESCA',
          ccaa: 'Aragón',
        },
      ],
    ]);

    const fc = buildUnicoBackhaulProjectsGeoJson(
      sites,
      declaredProjectIds,
      matchedAntennaIdByProjectId,
      declaredRealAntennasById,
    );
    expect(fc.type).toBe('FeatureCollection');
    expect(fc.features.length).toBe(4);

    const totemProps = fc.features[0].properties;
    expect(totemProps.iconKey).toBe('backhaul-coord:orange');
    expect(totemProps.isDeclared).toBe(1);
    expect(totemProps.matchedAntennaId).toBe('ant-org-1');
    expect(totemProps.matchedDistanceKm).toBeCloseTo(0.145, 6);

    const lyntiaProps = fc.features[1].properties;
    expect(lyntiaProps.isDeclared).toBe(0);
    expect(lyntiaProps.matchedAntennaId).toBe('');

    const allProps = fc.features.map((f) => f.properties);
    const groupedAvatel = groupUnicoBackhaulSitesAtCoords(
      allProps,
      37.674,
      -5.988,
    );
    expect(groupedAvatel.map((s) => s.id)).toEqual([
      'ubh-avatel-1',
      'ubh-avatel-2',
    ]);

    // Popup interactivo de emplazamiento Orange (Totem) enlazado
    const totemPopup = formatUnicoBackhaulPinPopupHtml([totemProps], {
      interactive: true,
      hasMatchedAntenna: true,
    });
    expect(totemPopup).toContain('UNICO BACKHAUL');
    expect(totemPopup).toContain('Orange (Totem)');
    expect(totemPopup).toContain('Antena enlazada');
    expect(totemPopup).toContain('145\u00A0m');
    expect(totemPopup).toContain('data-backhaul-action="copy"');
    expect(totemPopup).toContain('data-backhaul-action="focus-matched"');
    expect(totemPopup).toContain('Ver antena enlazada');

    // Popup de emplazamiento Lyntia (no emparejable: no muestra "Sin declarar")
    const lyntiaPopup = formatUnicoBackhaulPinPopupHtml([lyntiaProps], {
      interactive: true,
      hasMatchedAntenna: false,
    });
    expect(lyntiaPopup).toContain('UNICO BACKHAUL');
    expect(lyntiaPopup).toContain('Lyntia');
    expect(lyntiaPopup).not.toContain('Sin declarar');
    expect(lyntiaPopup).not.toContain('Ver antena enlazada');

    // Popup multiproyecto para coordenadas duplicadas de Avatel
    const multiPopup = formatUnicoBackhaulPinPopupHtml(groupedAvatel, {
      interactive: true,
    });
    expect(multiPopup).toContain('UNICO BACKHAUL');
    expect(multiPopup).toContain('2 proy.');
    expect(multiPopup).toContain('Castilblanco de los Arroyos');
  });

  it('FiberBackhaulIcon renderiza un SVG limpio con currentColor, 5 nodos circulares y sin marcas de agua', () => {
    const svgHtml = renderToStaticMarkup(
      createElement(FiberBackhaulIcon, { size: 20, className: 'test-fiber' }),
    );
    expect(svgHtml).toContain('<svg');
    expect(svgHtml).toContain('viewBox="0 0 24 24"');
    expect(svgHtml).toContain('width="20"');
    expect(svgHtml).toContain('height="20"');
    expect(svgHtml).toContain('currentColor');
    expect(svgHtml).toContain('aria-hidden="true"');
    expect(svgHtml.toLowerCase()).not.toContain('shutterstock');
    const circles = svgHtml.match(/<circle\b/g) ?? [];
    expect(circles.length).toBe(5);
  });

  it('validateUnicoBackhaulSearch y computeUnicoBackhaulSimpleSummary filtran territorio correctamente sin fases ni bandas', () => {
    expect(
      validateUnicoBackhaulSearch({
        tab: 'comunidad',
        provs: 'ALMERÍA,MADRID',
        ccaas: 'Andalucía',
        fase: '1',
        band: 'N78',
      }),
    ).toEqual({
      tab: 'comunidad',
      provs: 'ALMERÍA,MADRID',
      ccaas: 'Andalucía',
    });
    expect(validateUnicoBackhaulSearch({ tab: 'provincia' })).toEqual({});

    const sites: UnicoBackhaulSite[] = [
      makeSite({
        id: 'ubh-1',
        op: 'lyntia',
        ccaa: 'Andalucía',
        prov: 'ALMERÍA',
        lat: 37.1,
        lon: -2.7,
      }),
      makeSite({
        id: 'ubh-2',
        op: 'movistar',
        ccaa: 'Andalucía',
        prov: 'CÁDIZ',
        lat: 36.6,
        lon: -5.6,
      }),
      makeSite({
        id: 'ubh-3',
        op: 'orange',
        ccaa: 'Galicia',
        prov: 'LUGO',
        lat: 43.0,
        lon: -7.5,
      }),
    ];
    const summary = computeUnicoBackhaulSimpleSummary(sites, [0, 1, 1], {
      selectedProvinces: new Set(['CÁDIZ']),
      selectedComunidades: new Set(),
    });
    expect(summary.totalSites).toBe(1);
    expect(summary.eligibleTotal).toBe(1);
    expect(summary.totalDeclared).toBe(1);
    expect(summary.byMatchableOperator.map((o) => o.key)).toEqual(
      UNICO_BACKHAUL_MATCHABLE_OPERATORS,
    );
  });

  it('renderiza UnicoBackhaulView en SSR con 3 tarjetas, 7 operadoras en orden descendente, sin pestañas de bandas 5G y solo Telefónica + Orange en Tarjeta 3', async () => {
    const raw = JSON.parse(
      await readUtf8(
        new URL('../../public/data/unico-backhaul.json', import.meta.url),
      ),
    );
    const dataset = parseUnicoBackhaulJson(raw);
    const qc = new QueryClient();
    qc.setQueryData(UNICO_BACKHAUL_QUERY_KEY, dataset);

    const rootRoute = createRootRoute({ component: Outlet });
    const backhaulRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/unico-backhaul',
      validateSearch: validateUnicoBackhaulSearch,
      component: UnicoBackhaulView,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([backhaulRoute]),
      history: createMemoryHistory({ initialEntries: ['/unico-backhaul'] }),
    });
    await router.load();

    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: qc },
        createElement(RouterProvider, { router }),
      ),
    );

    expect(html).toContain('id="backhaul-filter-card"');
    expect(html).toContain('id="backhaul-pie-card"');
    expect(html).toContain('id="backhaul-declared-card"');
    expect(html).toContain('Emplazamientos en total');
    expect(html).toContain('8.156');

    // Sin fases ni pestañas de bandas 5G
    expect(html).not.toContain('Fase 1');
    expect(html).not.toContain('Fase 2');
    expect(html).not.toContain('>N78<');
    expect(html).not.toContain('>N28<');
    expect(html).not.toContain('>N28+<');

    // 1 checkbox maestro + 50 provincias = 51 checkboxes
    const checkboxes = html.match(/type="checkbox"/g) ?? [];
    expect(checkboxes.length).toBe(51);

    // Orden exacto de las 7 operadoras en la Tarjeta 2
    const pieCardStart = html.indexOf('id="backhaul-pie-card"');
    const declaredCardStart = html.indexOf('id="backhaul-declared-card"');
    expect(pieCardStart).toBeGreaterThan(-1);
    expect(declaredCardStart).toBeGreaterThan(pieCardStart);

    const pieCardHtml = html.slice(pieCardStart, declaredCardStart);
    const expectedLabels = [
      'Lyntia',
      'Avatel',
      'ADAMO',
      'Telefonica',
      'GURBTEC',
      'Orange',
      'Tradia ( Cellnex )',
    ];
    let lastPos = -1;
    for (const label of expectedLabels) {
      const pos = pieCardHtml.indexOf(`>${label}<`);
      expect(pos, `Debe renderizarse ${label} en la Tarjeta 2`).toBeGreaterThan(
        lastPos,
      );
      lastPos = pos;
    }
    expect(pieCardHtml).not.toContain('is-dark-color');
    expect(html).not.toContain('is-dark-color');

    // Tarjeta 3: solo Telefónica y Orange con 509/824 (467/768 y 42/56) y nota explicativa
    const declaredCardHtml = html.slice(declaredCardStart);
    expect(declaredCardHtml).toContain('DECLARADAS / ENLAZADAS (≤ 500 m)');
    expect(declaredCardHtml).toContain('509/824');
    expect(declaredCardHtml).toContain('>Telefonica<');
    expect(declaredCardHtml).toContain('467/768');
    expect(declaredCardHtml).toContain('>Orange<');
    expect(declaredCardHtml).toContain('42/56');
    expect(declaredCardHtml).not.toContain('>Lyntia<');
    expect(declaredCardHtml).not.toContain('>Avatel<');
    expect(declaredCardHtml).not.toContain('>ADAMO<');
    expect(declaredCardHtml).not.toContain('>GURBTEC<');
    expect(declaredCardHtml).not.toContain('>Tradia ( Cellnex )<');
    expect(declaredCardHtml).toContain('unico-declared-note');
  });

  it('AppHeader renderiza el acordeón colapsado "Grandes Subvenciones" (sin subtítulo, con UE y PRTR) y define las 3 subsecciones', async () => {
    const metaRaw = JSON.parse(
      await readUtf8(new URL('../../public/data/meta.json', import.meta.url)),
    );
    const qc = new QueryClient();
    qc.setQueryData(DATASET_META_QUERY_KEY, parseDatasetMetaJson(metaRaw));

    const rootRoute = createRootRoute({ component: AppHeader });
    const backhaulRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/unico-backhaul',
      component: () => createElement('div'),
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([backhaulRoute]),
      history: createMemoryHistory({ initialEntries: ['/unico-backhaul'] }),
    });
    await router.load();

    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: qc },
        createElement(
          WorkspaceProvider,
          null,
          createElement(RouterProvider, { router }),
        ),
      ),
    );

    const elimIdx = html.indexOf('id="nav-tab-eliminaciones"');
    const subsidiesIdx = html.indexOf('id="nav-tab-grandes-subvenciones"');
    const cnmcIdx = html.indexOf('id="nav-tab-cnmc"');
    expect(elimIdx).toBeGreaterThan(-1);
    expect(subsidiesIdx).toBeGreaterThan(elimIdx);
    expect(cnmcIdx).toBeGreaterThan(subsidiesIdx);

    const btnMatch = html.match(
      /<button[^>]*id="nav-tab-grandes-subvenciones"[^>]*>[\s\S]*?<\/button>/,
    );
    expect(btnMatch).not.toBeNull();
    const btnHtml = btnMatch![0];
    expect(btnHtml).toContain('Grandes Subvenciones');
    expect(btnHtml).toContain('sections-nav-eu-flag');
    expect(btnHtml).toContain('sections-nav-prtr-icon');
    const titleIdx = btnHtml.indexOf('Grandes Subvenciones');
    const beforeTitleHtml = btnHtml.slice(0, titleIdx);
    const afterTitleHtml = btnHtml.slice(titleIdx);
    expect(beforeTitleHtml).toContain('sections-nav-eu-flag');
    expect(beforeTitleHtml).toContain('sections-nav-prtr-icon');
    expect(afterTitleHtml).toContain('sections-nav-eu-flag');
    expect(afterTitleHtml).toContain('sections-nav-prtr-icon');
    expect(beforeTitleHtml.indexOf('sections-nav-eu-flag')).toBeLessThan(
      beforeTitleHtml.indexOf('sections-nav-prtr-icon'),
    );
    expect(afterTitleHtml.indexOf('sections-nav-eu-flag')).toBeLessThan(
      afterTitleHtml.indexOf('sections-nav-prtr-icon'),
    );
    expect(btnHtml).toContain('aria-expanded="false"');
    expect(btnHtml).toContain('aria-controls="nav-grandes-subvenciones-submenu"');
    expect(btnHtml).toContain('active');
    expect(btnHtml).not.toContain('sections-nav-sub');
    expect(btnHtml).not.toContain('nav-tab-badge');

    // Colapsado por defecto en SSR
    expect(html).not.toContain('id="nav-grandes-subvenciones-submenu"');
    expect(html).not.toContain('id="nav-tab-unico-5g"');
    expect(html).not.toContain('id="nav-tab-redes-muy-rurales"');
    expect(html).not.toContain('id="nav-tab-unico-backhaul"');

    // Verificación estática de las 3 subsecciones en AppHeader.tsx
    const appHeaderSrc = await readUtf8(
      new URL('../components/ui/AppHeader.tsx', import.meta.url),
    );
    expect(appHeaderSrc).toContain('id="nav-tab-unico-5g"');
    expect(appHeaderSrc).toContain('UNICO 5G');
    expect(appHeaderSrc).toContain('id="nav-tab-redes-muy-rurales"');
    expect(appHeaderSrc).toContain('5G Redes Muy Rurales');
    expect(appHeaderSrc).toContain('id="nav-tab-unico-backhaul"');
    expect(appHeaderSrc).toContain('Unico Backhaul');
    expect(appHeaderSrc).toContain('FiberBackhaulIcon');
  });

  it('MapOverlays renderiza #map-backhaul-section junto a clustering con 2 iconos de fibra, RESALTAR=true, pin=false, FALTAN=false (Telefónica y Orange + Totem) y sin COORDENADAS', () => {
    let html = '';
    resetStyleMenuStateMock(true);
    try {
      html = renderToStaticMarkup(
        createElement(MapOverlays, {
          styleId: 'google-standard',
          onStyleChange: () => {},
          onFlyToRegion: () => {},
          onToggleHighlightUnicoDeclared: () => {},
          onToggleShowUnicoProjects: () => {},
          onToggleShowUnicoMissingProjects: () => {},
          onToggleHighlightRmrDeclared: () => {},
          onToggleShowRmrProjects: () => {},
          onToggleShowRmrMissingProjects: () => {},
          onToggleHighlightUnicoBackhaul: () => {},
          onToggleShowUnicoBackhaulProjects: () => {},
          onToggleShowUnicoBackhaulMissingProjects: () => {},
          backhaulMissingProjectsCount: 315,
          backhaulProjectsCount: 8156,
          onCarteles5gModeChange: () => {},
        }),
      );
    } finally {
      resetStyleMenuStateMock(false);
    }

    const idxStyles = html.indexOf('class="map-style-options-list"');
    const idxSubsidiesRow = html.indexOf(
      'class="map-dual-layer-row map-subsidies-row"',
    );
    const idxRmr = html.indexOf('id="map-rmr-5g-section"');
    const idxUnico = html.indexOf('id="map-unico-5g-section"');
    const idxDualRow1 = html.indexOf(
      'class="map-dual-layer-row map-clustering-backhaul-row"',
    );
    const idxClustering = html.indexOf('id="map-clustering-level-control"');
    const idxBackhaul = html.indexOf('id="map-backhaul-section"');
    const idxDualRow2 = html.indexOf(
      'class="map-dual-layer-row map-small-cells-row"',
    );
    const idxMicros = html.indexOf('id="map-micros-control"');
    const idxCarteles = html.indexOf('id="map-carteles-5g-control"');
    expect(idxStyles).toBeGreaterThan(-1);
    expect(idxSubsidiesRow).toBeGreaterThan(idxStyles);
    expect(idxRmr).toBeGreaterThan(idxSubsidiesRow);
    expect(idxUnico).toBeGreaterThan(idxRmr);
    expect(idxDualRow1).toBeGreaterThan(idxUnico);
    expect(idxClustering).toBeGreaterThan(idxDualRow1);
    expect(idxBackhaul).toBeGreaterThan(idxClustering);
    expect(idxDualRow2).toBeGreaterThan(idxBackhaul);
    expect(idxMicros).toBeGreaterThan(idxDualRow2);
    expect(idxCarteles).toBeGreaterThan(idxMicros);

    const backhaulHtml = html.slice(idxBackhaul, idxDualRow2);
    expect(backhaulHtml).toContain('UNICO BACKHAUL');
    const titleIcons = backhaulHtml.match(/class="map-backhaul-title-icon"/g) ?? [];
    expect(titleIcons.length).toBe(2);

    const highlightBtnMatch = backhaulHtml.match(
      /<button[^>]*id="map-highlight-backhaul-option"[^>]*>[\s\S]*?<\/button>/,
    );
    expect(highlightBtnMatch).not.toBeNull();
    expect(highlightBtnMatch![0]).toContain('aria-checked="true"');
    expect(highlightBtnMatch![0]).toContain('RESALTAR');

    const projectsBtnMatch = backhaulHtml.match(
      /<button[^>]*id="map-backhaul-projects-option"[^>]*>[\s\S]*?<\/button>/,
    );
    expect(projectsBtnMatch).not.toBeNull();
    expect(projectsBtnMatch![0]).toContain('aria-checked="false"');
    expect(projectsBtnMatch![0]).toContain('8.156');
    expect(projectsBtnMatch![0]).toContain('Mantén pulsado para elegir empresas');

    const missingBtnMatch = backhaulHtml.match(
      /<button[^>]*id="map-backhaul-missing-option"[^>]*>[\s\S]*?<\/button>/,
    );
    expect(missingBtnMatch).not.toBeNull();
    expect(missingBtnMatch![0]).toContain('aria-checked="false"');
    expect(missingBtnMatch![0]).toContain('FALTAN');
    expect(missingBtnMatch![0]).toContain('Telefónica y Orange (+ Totem)');
    expect(missingBtnMatch![0]).toContain('315');
    expect(html).not.toContain('COORDENADAS');
  });

  it('usa amarillo puro vívido (sin tonos marrones/ocre #CA8A04/#EAB308/#A16207) en AntenasMap, map.css e index.css para Backhaul', async () => {
    const [antenasMapSrc, mapCssSrc, indexCssSrc] = await Promise.all([
      readUtf8(new URL('../components/map/AntenasMap.tsx', import.meta.url)),
      readUtf8(new URL('../styles/map.css', import.meta.url)),
      readUtf8(new URL('../styles/index.css', import.meta.url)),
    ]);

    const backhaulPaintBlock = antenasMapSrc.slice(
      antenasMapSrc.indexOf('LAYER_BACKHAUL_DECLARED_HALO'),
      antenasMapSrc.indexOf('LAYER_UNICO_DECLARED_HALO'),
    );
    expect(backhaulPaintBlock).not.toMatch(/#(?:ca8a04|eab308|a16207|854d0e)/i);
    expect(antenasMapSrc).toContain("isDark ? '#FFFF00' : '#FFEE00'");
    expect(antenasMapSrc).toContain("isDark ? '#FFFF00' : '#FFE600'");
    expect(antenasMapSrc).not.toMatch(
      /LAYER_BACKHAUL_DECLARED_(?:HALO|RING)[\s\S]{0,400}#(?:ca8a04|eab308|a16207|854d0e)/i,
    );

    expect(mapCssSrc).toContain('.map-unico-action-btn.is-backhaul-active');
    expect(mapCssSrc).toMatch(
      /\.map-unico-action-btn\.is-backhaul-active\s*\{[^}]*background:\s*rgba\(255,\s*230,\s*0,\s*0\.14\);[^}]*border-color:\s*rgba\(255,\s*230,\s*0,\s*0\.62\);/s,
    );
    expect(mapCssSrc).toMatch(
      /\[data-theme='dark'\]\s+\.antenas-map-root\s+\.map-unico-action-btn\.is-backhaul-active\s*\{[^}]*background:\s*rgba\(255,\s*255,\s*0,\s*0\.18\);[^}]*border-color:\s*rgba\(255,\s*255,\s*0,\s*0\.62\);/s,
    );
    expect(mapCssSrc).toContain('.map-unico-action-btn.is-backhaul-missing-active');
    expect(mapCssSrc).toContain('#ffe600');
    expect(mapCssSrc).toContain('#ffff00');
    expect(mapCssSrc).not.toMatch(/#(?:ca8a04|eab308|a16207|854d0e)/i);

    const indexBackhaulBlock = indexCssSrc.slice(
      indexCssSrc.indexOf('.bands-exclusive-row.backhaul-filter-row'),
      indexCssSrc.indexOf('.backhaul-filter-checkbox'),
    );
    expect(indexBackhaulBlock).toContain('#ffe600');
    expect(indexBackhaulBlock).toContain('#ffff00');
    expect(indexBackhaulBlock).not.toMatch(/#(?:ca8a04|eab308|a16207|854d0e)/i);
  });

  it('muestra Backhaul solo con el tamaño de UNICO 5G en amarillo y pegado al aro verde opaco (sin halo intermedio) al coincidir con UNICO 5G o RMR', async () => {
    const antenasMapSrc = await readUtf8(
      new URL('../components/map/AntenasMap.tsx', import.meta.url),
    );

    expect(antenasMapSrc).toContain(
      "const LAYER_BACKHAUL_DECLARED_COINCIDENT_RING =\n  'antenas-backhaul-declared-coincident-ring';",
    );
    expect(antenasMapSrc).not.toContain('BACKHAUL_OUTER_RING_RADIUS_OFFSET_PX');
    expect(antenasMapSrc).not.toContain('BACKHAUL_OUTER_HALO_RADIUS_OFFSET_PX');
    expect(antenasMapSrc).toContain('function buildBackhaulStandaloneFilter(');
    expect(antenasMapSrc).toContain('function buildBackhaulCoincidentFilter(');
    expect(antenasMapSrc).toContain('function buildDeclaredHaloFilter(');
    expect(antenasMapSrc).toContain(
      'function buildBackhaulCoincidentRingRadiusExpr(',
    );
    expect(antenasMapSrc).toContain(
      'expr.push(zoom, Number((baseRadius + gaps[i] + strokes[i]).toFixed(4)));',
    );
    expect(antenasMapSrc).toContain(
      'expr.push(stops[i][0], Number((gaps[i] + strokes[i]).toFixed(4)));',
    );
    expect(antenasMapSrc).toMatch(
      /id:\s*LAYER_BACKHAUL_DECLARED_HALO,[\s\S]{0,450}filter:\s*backhaulStandaloneFilter,[\s\S]{0,450}'circle-radius':\s*buildUnicoHaloRadiusExpr\(disableClusteringActive\)/,
    );
    expect(antenasMapSrc).toMatch(
      /id:\s*LAYER_BACKHAUL_DECLARED_RING,[\s\S]{0,450}filter:\s*backhaulStandaloneFilter,[\s\S]{0,450}'circle-color':\s*isDark \? '#FFFF00' : '#FFEE00',[\s\S]{0,120}'circle-radius':\s*buildUnicoRingRadiusExpr\(disableClusteringActive\),[\s\S]{0,180}'circle-stroke-width':\s*buildUnicoRingStrokeWidthExpr\(\s*disableClusteringActive,\s*\),[\s\S]{0,120}'circle-stroke-color':\s*isDark \? '#FFFF00' : '#FFEE00'/,
    );
    expect(antenasMapSrc).toMatch(
      /id:\s*LAYER_BACKHAUL_DECLARED_COINCIDENT_RING,[\s\S]{0,450}filter:\s*backhaulCoincidentFilter,[\s\S]{0,450}'circle-opacity':\s*1,[\s\S]{0,120}'circle-radius':\s*buildBackhaulCoincidentRingRadiusExpr\(\s*disableClusteringActive,\s*\),[\s\S]{0,180}'circle-stroke-width':\s*buildBackhaulCoincidentRingStrokeWidthExpr\(\s*disableClusteringActive,\s*\),[\s\S]{0,120}'circle-stroke-color':\s*isDark \? '#FFFF00' : '#FFEE00',[\s\S]{0,80}'circle-stroke-opacity':\s*1/,
    );
    expect(antenasMapSrc).toMatch(
      /id:\s*LAYER_UNICO_DECLARED_HALO,[\s\S]{0,200}filter:\s*unicoHaloFilter,/,
    );
    expect(antenasMapSrc).toMatch(
      /id:\s*LAYER_RMR_DECLARED_HALO,[\s\S]{0,200}filter:\s*rmrHaloFilter,/,
    );
    expect(antenasMapSrc).toMatch(
      /map\.setPaintProperty\(\s*LAYER_BACKHAUL_DECLARED_COINCIDENT_RING,\s*'circle-radius',\s*buildBackhaulCoincidentRingRadiusExpr\(disableClustering\),/,
    );
    expect(antenasMapSrc).toMatch(
      /map\.setPaintProperty\(\s*LAYER_BACKHAUL_DECLARED_RING,\s*'circle-color',\s*isDark \? '#FFFF00' : '#FFEE00',/,
    );
    expect(antenasMapSrc).toMatch(
      /map\.setPaintProperty\(\s*LAYER_BACKHAUL_DECLARED_COINCIDENT_RING,\s*'circle-stroke-color',\s*isDark \? '#FFFF00' : '#FFEE00',/,
    );
    expect(
      antenasMapSrc.indexOf('id: LAYER_BACKHAUL_DECLARED_RING'),
    ).toBeLessThan(
      antenasMapSrc.indexOf('id: LAYER_BACKHAUL_DECLARED_COINCIDENT_RING'),
    );
    expect(
      antenasMapSrc.indexOf('id: LAYER_BACKHAUL_DECLARED_COINCIDENT_RING'),
    ).toBeLessThan(antenasMapSrc.indexOf('id: LAYER_UNICO_DECLARED_HALO'));
    expect(antenasMapSrc).toContain('layers.push(LAYER_BACKHAUL_DECLARED_COINCIDENT_RING);');
  });

  it('FilterPanel renderiza #filter-backhaul-declared-checkbox en .bands-otros-actions-row (fuera de .bands-actions-row) junto a Otros y sin clases unico-filter-*', () => {
    const dummyAnt = makeAntenna({
      id: 'mov-1',
      op: 'movistar',
      lat: 40.4,
      lon: -3.7,
    });
    const derived = buildDerivedAntenasStructures({
      updatedAt: '2026-12-21T23:41:23Z',
      sourceUrl: 'https://geoportal.minetur.gob.es/VCTEL/vcne.do',
      total: 1,
      crawlStats: {
        requestsCount: 1,
        durationSeconds: 0.1,
        gridBoxesVisited: 1,
        subdividedBoxes: 0,
        zoomParam: 12,
        delaySeconds: 0,
      },
      operators: {
        movistar: {
          key: 'movistar',
          name: 'Telefónica',
          count: 1,
          legalEntities: [],
        },
        orange: { key: 'orange', name: 'Orange', count: 0, legalEntities: [] },
        vodafone: {
          key: 'vodafone',
          name: 'Vodafone',
          count: 0,
          legalEntities: [],
        },
        digi: { key: 'digi', name: 'DIGI', count: 0, legalEntities: [] },
        otros: { key: 'otros', name: 'Otros', count: 0, legalEntities: [] },
      },
      provinces: [
        { provincia: 'MADRID', count: 1, byOperator: { movistar: 1 } },
      ],
      antenas: [dummyAnt],
    });

    const filterHtml = renderToStaticMarkup(
      createElement(FilterPanel, {
        derived,
        filteredAntenas: [dummyAnt],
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
        onlyUnicoDeclared: false,
        onOnlyUnicoDeclaredChange: () => {},
        unicoDeclaredCount: 7169,
        unicoStatus: 'ready',
        onlyRedesMuyRuralesDeclared: false,
        onOnlyRedesMuyRuralesDeclaredChange: () => {},
        rmrDeclaredCount: 4,
        rmrStatus: 'ready',
        onlyUnicoBackhaulDeclared: false,
        onOnlyUnicoBackhaulDeclaredChange: () => {},
        backhaulDeclaredCount: 509,
        backhaulStatus: 'ready',
        activeOperators: [...OPERATOR_ORDER],
        onToggleOperator: () => {},
        onSelectAllOperators: () => {},
        onClearAllOperators: () => {},
        hasActiveFilters: false,
        onResetFilters: () => {},
        onFlyTo: () => {},
      }),
    );

    expect(filterHtml).toContain('id="filter-backhaul-declared-checkbox"');
    const bandsActionsRowStart = filterHtml.indexOf('class="bands-actions-row"');
    const otrosActionsRowStart = filterHtml.indexOf(
      'class="bands-otros-actions-row"',
    );
    const backhaulCheckboxIdx = filterHtml.indexOf(
      'id="filter-backhaul-declared-checkbox"',
    );
    expect(bandsActionsRowStart).toBeGreaterThan(-1);
    expect(otrosActionsRowStart).toBeGreaterThan(bandsActionsRowStart);
    expect(backhaulCheckboxIdx).toBeGreaterThan(otrosActionsRowStart);
    const bandsActionsHtml = filterHtml.slice(
      bandsActionsRowStart,
      otrosActionsRowStart,
    );
    expect(bandsActionsHtml).not.toContain(
      'id="filter-backhaul-declared-checkbox"',
    );
    const backhaulLabelMatch = filterHtml.match(
      /<label[^>]*for="filter-backhaul-declared-checkbox"[^>]*>[\s\S]*?<\/label>/,
    );
    expect(backhaulLabelMatch).not.toBeNull();
    expect(backhaulLabelMatch![0]).toContain('is-backhaul-declared');
    expect(backhaulLabelMatch![0]).toContain('backhaul-filter-row');
    expect(backhaulLabelMatch![0]).not.toContain('unico-filter-');
    expect(backhaulLabelMatch![0]).toContain('509');
  });

  it('buildUnicoBackhaulProjectsGeoJson y resolveBackhaulProjectsLayerStyle marcan FALTAN solo en Telefónica y Orange (+ Totem) no declarados', () => {
    const sites: UnicoBackhaulSite[] = [
      { id: 'b-mov-ok', op: 'movistar', empresa: 'Telefónica', ccaa: 'MADRID', prov: 'MADRID', mun: 'Madrid', lat: 40.4, lon: -3.7 },
      { id: 'b-mov-miss', op: 'movistar', empresa: 'Telefónica', ccaa: 'MADRID', prov: 'MADRID', mun: 'Madrid', lat: 40.41, lon: -3.71 },
      { id: 'b-org-miss', op: 'orange', empresa: 'Orange', ccaa: 'MADRID', prov: 'MADRID', mun: 'Madrid', lat: 40.42, lon: -3.72 },
      { id: 'b-totem-miss', op: 'orange', empresa: 'Orange (Totem)', ccaa: 'MADRID', prov: 'MADRID', mun: 'Madrid', lat: 40.43, lon: -3.73 },
      { id: 'b-lyntia', op: 'lyntia', empresa: 'Lyntia', ccaa: 'MADRID', prov: 'MADRID', mun: 'Madrid', lat: 40.44, lon: -3.74 },
      { id: 'b-adamo', op: 'adamo', empresa: 'ADAMO', ccaa: 'MADRID', prov: 'MADRID', mun: 'Madrid', lat: 40.45, lon: -3.75 },
    ];
    const fc = buildUnicoBackhaulProjectsGeoJson(sites, new Set(['b-mov-ok']));
    const byId = new Map(fc.features.map((f) => [f.properties.id, f.properties]));

    expect(byId.get('b-mov-ok')?.isMatchable).toBe(1);
    expect(byId.get('b-mov-ok')?.isDeclared).toBe(1);
    expect(byId.get('b-mov-ok')?.isMissing).toBe(0);

    expect(byId.get('b-mov-miss')?.isMatchable).toBe(1);
    expect(byId.get('b-mov-miss')?.isMissing).toBe(1);
    expect(byId.get('b-mov-miss')?.pendingIconKey).toBe('backhaul-coord-pending:movistar');

    expect(byId.get('b-org-miss')?.isMatchable).toBe(1);
    expect(byId.get('b-org-miss')?.isMissing).toBe(1);
    expect(byId.get('b-org-miss')?.pendingIconKey).toBe('backhaul-coord-pending:orange');

    expect(byId.get('b-totem-miss')?.isMatchable).toBe(1);
    expect(byId.get('b-totem-miss')?.isMissing).toBe(1);
    expect(byId.get('b-totem-miss')?.pendingIconKey).toBe('backhaul-coord-pending:orange');

    expect(byId.get('b-lyntia')?.isMatchable).toBe(0);
    expect(byId.get('b-lyntia')?.isMissing).toBe(0);
    expect(byId.get('b-adamo')?.isMatchable).toBe(0);
    expect(byId.get('b-adamo')?.isMissing).toBe(0);

    const hidden = resolveBackhaulProjectsLayerStyle(false, false, UNICO_BACKHAUL_ICON_STOPS, UNICO_BACKHAUL_PENDING_ICON_STOPS);
    expect(hidden.mode).toBe('hidden');
    expect(hidden.visible).toBe(false);

    const all = resolveBackhaulProjectsLayerStyle(true, false, UNICO_BACKHAUL_ICON_STOPS, UNICO_BACKHAUL_PENDING_ICON_STOPS);
    expect(all.mode).toBe('all');
    expect(all.filter).toBeNull();

    const onlyMissing = resolveBackhaulProjectsLayerStyle(false, true, UNICO_BACKHAUL_ICON_STOPS, UNICO_BACKHAUL_PENDING_ICON_STOPS);
    expect(onlyMissing.mode).toBe('only-missing');
    expect(onlyMissing.filter).toEqual(['==', ['get', 'isMissing'], 1]);

    const highlight = resolveBackhaulProjectsLayerStyle(true, true, UNICO_BACKHAUL_ICON_STOPS, UNICO_BACKHAUL_PENDING_ICON_STOPS);
    expect(highlight.mode).toBe('all-highlight-missing');
    expect(highlight.filter).toBeNull();
  });

  it('WorkspaceProvider inicializa highlightUnicoBackhaul=true, showUnicoBackhaulProjects=false, onlyUnicoBackhaulDeclared=false y los filtros de operadoras por defecto', () => {
    let captured: WorkspaceContextValue | null = null;
    function Probe() {
      captured = useWorkspace();
      return null;
    }

    renderToStaticMarkup(
      createElement(WorkspaceProvider, null, createElement(Probe)),
    );

    expect(captured).not.toBeNull();
    expect(captured!.highlightUnicoBackhaul).toBe(true);
    expect(captured!.showUnicoBackhaulProjects).toBe(false);
    expect(captured!.showUnicoBackhaulMissingProjects).toBe(false);
    expect(captured!.onlyUnicoBackhaulDeclared).toBe(false);
    expect(typeof captured!.toggleHighlightUnicoBackhaul).toBe('function');
    expect(typeof captured!.toggleShowUnicoBackhaulProjects).toBe('function');
    expect(typeof captured!.toggleShowUnicoBackhaulMissingProjects).toBe('function');
    expect(typeof captured!.setOnlyUnicoBackhaulDeclared).toBe('function');
    expect(captured!.unicoProjectOperators).toEqual([...UNICO_OPERATOR_ORDER]);
    expect(captured!.rmrProjectOperators).toEqual([...RMR_OPERATOR_ORDER]);
    expect(captured!.backhaulProjectOperators).toEqual([
      ...UNICO_BACKHAUL_OPERATOR_ORDER,
    ]);
    expect(typeof captured!.setUnicoProjectOperators).toBe('function');
    expect(typeof captured!.setRmrProjectOperators).toBe('function');
    expect(typeof captured!.setBackhaulProjectOperators).toBe('function');
  });

  it('UnicoBackhaulView y unico5g.css eliminan is-dark-color', async () => {
    const [viewSrc, unicoCssSrc] = await Promise.all([
      readUtf8(new URL('../views/UnicoBackhaulView.tsx', import.meta.url)),
      readUtf8(new URL('../styles/unico5g.css', import.meta.url)),
    ]);

    expect(viewSrc).not.toContain('is-dark-color');
    expect(viewSrc).not.toContain('needsDarkBorder');
    expect(unicoCssSrc).not.toContain('.unico-legend-swatch.is-dark-color');
    expect(unicoCssSrc).not.toContain('.unico-pie-slice.is-dark-color');
  });

  it('map.css aplica el ensanchamiento +30% de las chinchetas (52px, 50px, 57px, 47px, 42px)', async () => {
    const mapCssSrc = await readUtf8(
      new URL('../styles/map.css', import.meta.url),
    );

    expect(mapCssSrc).toMatch(
      /\.map-unico-actions-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1\.08fr\)\s+52px\s+minmax\(0,\s*0\.92fr\);/s,
    );
    expect(mapCssSrc).toMatch(
      /\.map-backhaul-actions-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+57px;/s,
    );
    expect(mapCssSrc).toMatch(
      /\.map-dual-layer-row\s+\.map-backhaul-actions-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1\.1fr\)\s+37px\s+minmax\(0,\s*0\.9fr\);/s,
    );

    const media405Idx = mapCssSrc.indexOf('@media (max-width: 405px)');
    expect(media405Idx).toBeGreaterThan(-1);
    const media405Block = mapCssSrc.slice(media405Idx);
    expect(media405Block).toMatch(
      /\.map-unico-actions-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1\.08fr\)\s+50px\s+minmax\(0,\s*0\.92fr\);/s,
    );
    expect(media405Block).toMatch(
      /\.map-backhaul-actions-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+47px;/s,
    );
    expect(media405Block).toMatch(
      /\.map-dual-layer-row\s+\.map-backhaul-actions-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1\.11fr\)\s+32px\s+minmax\(0,\s*0\.89fr\);/s,
    );
  });

  it('index.css aplica borde #ffffff al filtro Backhaul y las fórmulas exactas de tamaño de 5G Muy Rural en escritorio y móvil', async () => {
    const indexCssSrc = await readUtf8(
      new URL('../styles/index.css', import.meta.url),
    );

    const backhaulBaseBlock = indexCssSrc.slice(
      indexCssSrc.indexOf('.bands-exclusive-row.backhaul-filter-row,'),
      indexCssSrc.indexOf('.backhaul-filter-checkbox,'),
    );
    expect(backhaulBaseBlock).toContain('border: 1.5px solid #ffffff;');
    expect(backhaulBaseBlock).toContain('border-color: #ffffff;');
    expect(backhaulBaseBlock).toContain('calc((100% - 128px) * 1.06 / 2.06)');
    expect(backhaulBaseBlock).toMatch(
      /\.bands-exclusive-row\.backhaul-filter-row\.is-active[\s\S]*?border-color:\s*#ffffff;/,
    );
    expect(backhaulBaseBlock).toMatch(
      /\[data-theme='dark'\]\s+\.bands-exclusive-row\.backhaul-filter-row\.is-active[\s\S]*?border-color:\s*#ffffff;/,
    );
    expect(backhaulBaseBlock).toMatch(
      /\.bands-exclusive-row\.backhaul-filter-row:focus-within[\s\S]*?border-color:\s*#ffffff;/,
    );

    // Escritorio explícito
    expect(indexCssSrc).toMatch(
      /html\[data-view-mode='desktop'\]\s+\.bands-exclusive-row\.backhaul-filter-row[\s\S]{0,220}calc\(\(100% - 128px\) \* 1\.06 \/ 2\.06\)/,
    );
    // Móvil / pantallas estrechas
    expect(indexCssSrc).toContain('calc((100% - 140px) * 1.06 / 2.06)');
    expect(indexCssSrc).toContain('calc((100% - 117px) * 1.04 / 2.04)');
    expect(indexCssSrc).toMatch(
      /html\[data-view-mode='mobile'\]\s+\.bands-exclusive-row\.backhaul-filter-row[\s\S]{0,220}calc\(\(100% - 140px\) \* 0\.92 \/ 1\.92\)/,
    );
  });

  it('buildUnicoBackhaulProjectsGeoJson filtra por allowedOperators (todos, subconjunto preservando idx y vacío -> 0 features)', () => {
    const sites: UnicoBackhaulSite[] = [
      makeSite({ id: 'bh-lyn-1', op: 'lyntia', lat: 40.1, lon: -3.1 }),
      makeSite({ id: 'bh-mov-2', op: 'movistar', lat: 40.2, lon: -3.2 }),
      makeSite({ id: 'bh-ora-3', op: 'orange', lat: 40.3, lon: -3.3 }),
    ];
    const declaredIds = new Set(['bh-mov-2']);

    expect(
      buildUnicoBackhaulProjectsGeoJson(sites, declaredIds).features,
    ).toHaveLength(3);
    expect(
      buildUnicoBackhaulProjectsGeoJson(
        sites,
        declaredIds,
        null,
        null,
        UNICO_BACKHAUL_OPERATOR_ORDER,
      ).features,
    ).toHaveLength(3);

    const subsetArray = buildUnicoBackhaulProjectsGeoJson(
      sites,
      declaredIds,
      null,
      null,
      ['movistar', 'orange'],
    );
    expect(subsetArray.features.map((f) => f.properties.id)).toEqual([
      'bh-mov-2',
      'bh-ora-3',
    ]);
    expect(subsetArray.features.map((f) => f.properties.idx)).toEqual([1, 2]);
    expect(subsetArray.features.map((f) => f.properties.isDeclared)).toEqual([
      1, 0,
    ]);

    const subsetSet = buildUnicoBackhaulProjectsGeoJson(
      sites,
      declaredIds,
      null,
      null,
      new Set(['orange']),
    );
    expect(subsetSet.features).toHaveLength(1);
    expect(subsetSet.features[0].properties.id).toBe('bh-ora-3');
    expect(subsetSet.features[0].properties.idx).toBe(2);

    expect(
      buildUnicoBackhaulProjectsGeoJson(sites, declaredIds, null, null, [])
        .features,
    ).toHaveLength(0);
    expect(
      buildUnicoBackhaulProjectsGeoJson(
        sites,
        declaredIds,
        null,
        null,
        new Set(),
      ).features,
    ).toHaveLength(0);
  });

  it('computePinOperatorsPopoverPosition posiciona arriba/abajo con clamping >= 10px y MapOverlays cablea long-press + #map-pin-operators-popover para los 3 programas', async () => {
    // 1. Cabe arriba: placement === 'top'
    const above = computePinOperatorsPopoverPosition(
      { top: 520, bottom: 560, left: 220, right: 272, width: 52, height: 40 },
      1024,
      768,
      4,
    );
    expect(above.placement).toBe('top');
    expect(above.left).toBeGreaterThanOrEqual(10);
    expect(above.top).toBeGreaterThanOrEqual(10);
    expect(above.maxHeight).toBeGreaterThanOrEqual(120);

    // 2. No cabe arriba y sí debajo: placement === 'bottom'
    const below = computePinOperatorsPopoverPosition(
      { top: 24, bottom: 64, left: 220, right: 272, width: 52, height: 40 },
      1024,
      768,
      7,
    );
    expect(below.placement).toBe('bottom');
    expect(below.top).toBeGreaterThanOrEqual(72);
    expect(below.left).toBeGreaterThanOrEqual(10);

    // 3. Clamping horizontal izquierdo y derecho (>= 10px de margen)
    const clampedLeft = computePinOperatorsPopoverPosition(
      { top: 400, bottom: 440, left: 0, right: 50, width: 50, height: 40 },
      390,
      768,
      4,
    );
    expect(clampedLeft.left).toBe(10);

    const clampedRight = computePinOperatorsPopoverPosition(
      { top: 400, bottom: 440, left: 340, right: 390, width: 50, height: 40 },
      390,
      768,
      4,
    );
    const popoverWidth = Math.min(238, 390 - 20);
    expect(clampedRight.left).toBeLessThanOrEqual(390 - popoverWidth - 10);
    expect(clampedRight.left).toBeGreaterThanOrEqual(10);

    // 4. Clamping vertical en viewport muy bajo
    const shortViewport = computePinOperatorsPopoverPosition(
      { top: 80, bottom: 120, left: 120, right: 170, width: 50, height: 40 },
      390,
      180,
      7,
    );
    expect(shortViewport.top).toBeGreaterThanOrEqual(10);
    expect(shortViewport.left).toBeGreaterThanOrEqual(10);
    expect(shortViewport.maxHeight).toBeGreaterThanOrEqual(120);

    // 5. Verificación estática de long-press y menú #map-pin-operators-popover para los 3 programas
    const mapOverlaysSrc = await readUtf8(
      new URL('../components/map/MapOverlays.tsx', import.meta.url),
    );
    expect(mapOverlaysSrc).toContain('createLongPressTracker<PinMenuProgram>');
    expect(mapOverlaysSrc).toContain('durationMs: 450');
    expect(mapOverlaysSrc).toContain('moveTolerancePx: 10');
    expect(mapOverlaysSrc).toContain('tracker.destroy()');
    expect(mapOverlaysSrc).toContain("handlePinPointerDown(event, 'unico')");
    expect(mapOverlaysSrc).toContain("handlePinPointerDown(event, 'rmr')");
    expect(mapOverlaysSrc).toContain("handlePinPointerDown(event, 'backhaul')");
    expect(mapOverlaysSrc).toContain('id="map-pin-operators-popover"');
    expect(mapOverlaysSrc).toContain('role="dialog"');
    expect(mapOverlaysSrc).toContain('data-program={activePinMenuData.program}');
    expect(mapOverlaysSrc).toContain('id="map-pin-operators-close"');
    expect(mapOverlaysSrc).toContain('id="map-pin-operators-select-all"');
    expect(mapOverlaysSrc).toContain('id="map-pin-operators-clear-all"');
    expect(mapOverlaysSrc).toContain('has-operator-filter');
    expect(mapOverlaysSrc).toContain('map-pin-filter-badge');
  });

  it('interseca Backhaul (AND) con UNICO 5G y con 5G Redes Muy Rurales en filtrado, contadores de botón, facetas y relajación de filtros', async () => {
    const antUnicoOnly = makeAntenna({
      id: 'mov-unico-only',
      op: 'movistar',
      lat: 40.41,
      lon: -3.71,
      prov: 'MADRID',
      bandas: ['700 MHz', '3500 MHz'],
      frecuencias: ['778.00 - 788.00', '3500.00 - 3600.00'],
    });
    const antRmrOnly = makeAntenna({
      id: 'org-rmr-only',
      op: 'orange',
      lat: 41.76,
      lon: -2.47,
      prov: 'SORIA',
      bandas: ['700 MHz'],
      frecuencias: ['768.00 - 778.00'],
    });
    const antBackhaulOnly = makeAntenna({
      id: 'mov-bh-only',
      op: 'movistar',
      lat: 39.47,
      lon: -0.37,
      prov: 'VALENCIA',
      bandas: ['800 MHz'],
      frecuencias: ['791.00 - 801.00'],
    });
    const antUnicoAndBackhaul = makeAntenna({
      id: 'mov-unico-bh',
      op: 'movistar',
      lat: 42.6,
      lon: -5.57,
      prov: 'LEÓN',
      bandas: ['700 MHz', '3500 MHz'],
      frecuencias: ['778.00 - 788.00', '3500.00 - 3600.00'],
    });
    const antRmrAndBackhaul = makeAntenna({
      id: 'org-rmr-bh',
      op: 'orange',
      lat: 40.35,
      lon: -1.11,
      prov: 'TERUEL',
      bandas: ['700 MHz', '1800 MHz'],
      frecuencias: ['768.00 - 778.00', '1805.00 - 1825.00'],
    });
    const antNone = makeAntenna({
      id: 'vf-none',
      op: 'vodafone',
      opRaw: 'VODAFONE ESPAÑA, S.A.U.',
      lat: 37.38,
      lon: -5.98,
      prov: 'SEVILLA',
      bandas: ['900 MHz'],
      frecuencias: ['925.00 - 935.00'],
    });

    const allAntenas = [
      antUnicoOnly,
      antRmrOnly,
      antBackhaulOnly,
      antUnicoAndBackhaul,
      antRmrAndBackhaul,
      antNone,
    ];
    const unicoIds = new Set([antUnicoOnly.id, antUnicoAndBackhaul.id]);
    const rmrIds = new Set([antRmrOnly.id, antRmrAndBackhaul.id]);
    const backhaulIds = new Set([
      antBackhaulOnly.id,
      antUnicoAndBackhaul.id,
      antRmrAndBackhaul.id,
    ]);

    const runFilter = (flags: {
      unico: boolean;
      rmr: boolean;
      backhaul: boolean;
    }) =>
      filterAntenasBySubsidyPrograms({
        antenas: allAntenas,
        applyUnicoFilter: flags.unico,
        checkUnico: true,
        unicoDeclaredIds: unicoIds,
        applyRmrFilter: flags.rmr,
        checkRmr: true,
        redesMuyRuralesDeclaredIds: rmrIds,
        applyBackhaulFilter: flags.backhaul,
        checkBackhaul: true,
        backhaulDeclaredIds: backhaulIds,
      });

    // 1. Ninguno activo: preserva referencia exacta y cuenta los 3 totales base
    const resNone = runFilter({ unico: false, rmr: false, backhaul: false });
    expect(resNone.filteredAntenas).toBe(allAntenas);
    expect(resNone.unicoDeclaredInBaseCount).toBe(2);
    expect(resNone.rmrDeclaredInBaseCount).toBe(2);
    expect(resNone.backhaulDeclaredInBaseCount).toBe(3);

    // 2. Solo UNICO 5G: filtra a UNICO; contador Backhaul refleja el cruce con UNICO (1)
    const resUnico = runFilter({ unico: true, rmr: false, backhaul: false });
    expect(resUnico.filteredAntenas.map((a) => a.id)).toEqual([
      antUnicoOnly.id,
      antUnicoAndBackhaul.id,
    ]);
    expect(resUnico.unicoDeclaredInBaseCount).toBe(2);
    expect(resUnico.rmrDeclaredInBaseCount).toBe(2);
    expect(resUnico.backhaulDeclaredInBaseCount).toBe(1);

    // 3. Solo 5G Redes Muy Rurales: filtra a RMR; contador Backhaul refleja el cruce con RMR (1)
    const resRmr = runFilter({ unico: false, rmr: true, backhaul: false });
    expect(resRmr.filteredAntenas.map((a) => a.id)).toEqual([
      antRmrOnly.id,
      antRmrAndBackhaul.id,
    ]);
    expect(resRmr.unicoDeclaredInBaseCount).toBe(2);
    expect(resRmr.rmrDeclaredInBaseCount).toBe(2);
    expect(resRmr.backhaulDeclaredInBaseCount).toBe(1);

    // 4. Solo Backhaul: filtra a Backhaul; contadores UNICO y RMR reflejan el cruce con Backhaul
    const resBh = runFilter({ unico: false, rmr: false, backhaul: true });
    expect(resBh.filteredAntenas.map((a) => a.id)).toEqual([
      antBackhaulOnly.id,
      antUnicoAndBackhaul.id,
      antRmrAndBackhaul.id,
    ]);
    expect(resBh.unicoDeclaredInBaseCount).toBe(1);
    expect(resBh.rmrDeclaredInBaseCount).toBe(1);
    expect(resBh.backhaulDeclaredInBaseCount).toBe(3);

    // 5. UNICO 5G + Backhaul -> SOLO antenas que cumplen AMBAS condiciones (intersección AND)
    const resUnicoAndBh = runFilter({ unico: true, rmr: false, backhaul: true });
    expect(resUnicoAndBh.filteredAntenas.map((a) => a.id)).toEqual([
      antUnicoAndBackhaul.id,
    ]);
    expect(resUnicoAndBh.unicoDeclaredInBaseCount).toBe(1);
    expect(resUnicoAndBh.rmrDeclaredInBaseCount).toBe(1);
    expect(resUnicoAndBh.backhaulDeclaredInBaseCount).toBe(1);

    // 6. 5G Redes Muy Rurales + Backhaul -> SOLO antenas que cumplen AMBAS condiciones (intersección AND)
    const resRmrAndBh = runFilter({ unico: false, rmr: true, backhaul: true });
    expect(resRmrAndBh.filteredAntenas.map((a) => a.id)).toEqual([
      antRmrAndBackhaul.id,
    ]);
    expect(resRmrAndBh.unicoDeclaredInBaseCount).toBe(1);
    expect(resRmrAndBh.rmrDeclaredInBaseCount).toBe(1);
    expect(resRmrAndBh.backhaulDeclaredInBaseCount).toBe(1);

    // 7. UNICO 5G + 5G Redes Muy Rurales (sin Backhaul) -> mantiene unión OR entre ambos programas 5G
    const resUnicoOrRmr = runFilter({ unico: true, rmr: true, backhaul: false });
    expect(resUnicoOrRmr.filteredAntenas.map((a) => a.id)).toEqual([
      antUnicoOnly.id,
      antRmrOnly.id,
      antUnicoAndBackhaul.id,
      antRmrAndBackhaul.id,
    ]);
    expect(resUnicoOrRmr.unicoDeclaredInBaseCount).toBe(2);
    expect(resUnicoOrRmr.rmrDeclaredInBaseCount).toBe(2);
    expect(resUnicoOrRmr.backhaulDeclaredInBaseCount).toBe(2);

    // 8. UNICO 5G + 5G Redes Muy Rurales + Backhaul -> (UNICO || RMR) && Backhaul
    const resAllThree = runFilter({ unico: true, rmr: true, backhaul: true });
    expect(resAllThree.filteredAntenas.map((a) => a.id)).toEqual([
      antUnicoAndBackhaul.id,
      antRmrAndBackhaul.id,
    ]);
    expect(resAllThree.unicoDeclaredInBaseCount).toBe(1);
    expect(resAllThree.rmrDeclaredInBaseCount).toBe(1);
    expect(resAllThree.backhaulDeclaredInBaseCount).toBe(2);

    // 9. Caso límite: conjunto Backhaul vacío con filtro activo -> 0 resultados y 0 en UNICO/RMR
    const resEmptyBh = filterAntenasBySubsidyPrograms({
      antenas: allAntenas,
      applyUnicoFilter: true,
      checkUnico: true,
      unicoDeclaredIds: unicoIds,
      applyRmrFilter: false,
      checkRmr: true,
      redesMuyRuralesDeclaredIds: rmrIds,
      applyBackhaulFilter: true,
      checkBackhaul: false,
      backhaulDeclaredIds: new Set<string>(),
    });
    expect(resEmptyBh.filteredAntenas).toEqual([]);
    expect(resEmptyBh.unicoDeclaredInBaseCount).toBe(0);
    expect(resEmptyBh.rmrDeclaredInBaseCount).toBe(0);
    expect(resEmptyBh.backhaulDeclaredInBaseCount).toBe(0);

    // 10. Facetas dinámicas (computeMapFilterFacetCounts) coherentes con intersección AND
    const derived = buildDerivedAntenasStructures({
      updatedAt: '2026-12-30T10:00:00Z',
      sourceUrl: 'https://geoportal.minetur.gob.es/VCTEL/vcne.do',
      total: allAntenas.length,
      crawlStats: {
        requestsCount: 1,
        durationSeconds: 0.1,
        gridBoxesVisited: 1,
        subdividedBoxes: 0,
        zoomParam: 12,
        delaySeconds: 0,
      },
      operators: {
        movistar: { key: 'movistar', name: 'Telefónica', count: 3, legalEntities: [] },
        orange: { key: 'orange', name: 'Orange', count: 2, legalEntities: [] },
        vodafone: { key: 'vodafone', name: 'Vodafone', count: 1, legalEntities: [] },
        digi: { key: 'digi', name: 'DIGI', count: 0, legalEntities: [] },
        otros: { key: 'otros', name: 'Otros', count: 0, legalEntities: [] },
      },
      provinces: [
        { provincia: 'MADRID', count: 1, byOperator: { movistar: 1 } },
        { provincia: 'SORIA', count: 1, byOperator: { orange: 1 } },
        { provincia: 'VALENCIA', count: 1, byOperator: { movistar: 1 } },
        { provincia: 'LEÓN', count: 1, byOperator: { movistar: 1 } },
        { provincia: 'TERUEL', count: 1, byOperator: { orange: 1 } },
        { provincia: 'SEVILLA', count: 1, byOperator: { vodafone: 1 } },
      ],
      antenas: allAntenas,
    });

    const facetsUnicoAndBh = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      activeOperators: [...OPERATOR_ORDER],
      onlyUnicoDeclared: true,
      unicoDeclaredIds: unicoIds,
      onlyUnicoBackhaulDeclared: true,
      backhaulDeclaredIds: backhaulIds,
    });
    expect(facetsUnicoAndBh.operatorCounts).toEqual({
      movistar: 1,
      orange: 0,
      vodafone: 0,
      digi: 0,
      otros: 0,
    });
    expect(Array.from(facetsUnicoAndBh.provinceCounts.entries())).toEqual([
      ['LEÓN', 1],
    ]);

    const facetsRmrAndBh = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      activeOperators: [...OPERATOR_ORDER],
      onlyRedesMuyRuralesDeclared: true,
      redesMuyRuralesDeclaredIds: rmrIds,
      onlyUnicoBackhaulDeclared: true,
      backhaulDeclaredIds: backhaulIds,
    });
    expect(facetsRmrAndBh.operatorCounts).toEqual({
      movistar: 0,
      orange: 1,
      vodafone: 0,
      digi: 0,
      otros: 0,
    });
    expect(Array.from(facetsRmrAndBh.provinceCounts.entries())).toEqual([
      ['TERUEL', 1],
    ]);

    const facetsAllThree = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      activeOperators: [...OPERATOR_ORDER],
      onlyUnicoDeclared: true,
      unicoDeclaredIds: unicoIds,
      onlyRedesMuyRuralesDeclared: true,
      redesMuyRuralesDeclaredIds: rmrIds,
      onlyUnicoBackhaulDeclared: true,
      backhaulDeclaredIds: backhaulIds,
    });
    expect(facetsAllThree.operatorCounts).toEqual({
      movistar: 1,
      orange: 1,
      vodafone: 0,
      digi: 0,
      otros: 0,
    });
    expect(facetsAllThree.provinceCounts.get('LEÓN')).toBe(1);
    expect(facetsAllThree.provinceCounts.get('TERUEL')).toBe(1);
    expect(facetsAllThree.provinceCounts.size).toBe(2);

    // 11. Relajación selectiva al enfocar una antena (resolveSubsidyFiltersToRelax)
    expect(
      resolveSubsidyFiltersToRelax({
        onlyUnicoDeclared: true,
        onlyRedesMuyRuralesDeclared: false,
        onlyUnicoBackhaulDeclared: true,
        matchesUnico: true,
        matchesRmr: false,
        matchesBackhaul: true,
      }),
    ).toEqual({ clearUnico: false, clearRmr: false, clearBackhaul: false });
    expect(
      resolveSubsidyFiltersToRelax({
        onlyUnicoDeclared: true,
        onlyRedesMuyRuralesDeclared: false,
        onlyUnicoBackhaulDeclared: true,
        matchesUnico: true,
        matchesRmr: false,
        matchesBackhaul: false,
      }),
    ).toEqual({ clearUnico: false, clearRmr: false, clearBackhaul: true });
    expect(
      resolveSubsidyFiltersToRelax({
        onlyUnicoDeclared: true,
        onlyRedesMuyRuralesDeclared: false,
        onlyUnicoBackhaulDeclared: true,
        matchesUnico: false,
        matchesRmr: false,
        matchesBackhaul: true,
      }),
    ).toEqual({ clearUnico: true, clearRmr: false, clearBackhaul: false });
    expect(
      resolveSubsidyFiltersToRelax({
        onlyUnicoDeclared: false,
        onlyRedesMuyRuralesDeclared: true,
        onlyUnicoBackhaulDeclared: true,
        matchesUnico: false,
        matchesRmr: true,
        matchesBackhaul: false,
      }),
    ).toEqual({ clearUnico: false, clearRmr: false, clearBackhaul: true });
    expect(
      resolveSubsidyFiltersToRelax({
        onlyUnicoDeclared: false,
        onlyRedesMuyRuralesDeclared: true,
        onlyUnicoBackhaulDeclared: true,
        matchesUnico: false,
        matchesRmr: false,
        matchesBackhaul: true,
      }),
    ).toEqual({ clearUnico: false, clearRmr: true, clearBackhaul: false });
    expect(
      resolveSubsidyFiltersToRelax({
        onlyUnicoDeclared: true,
        onlyRedesMuyRuralesDeclared: true,
        onlyUnicoBackhaulDeclared: true,
        matchesUnico: false,
        matchesRmr: false,
        matchesBackhaul: false,
      }),
    ).toEqual({ clearUnico: true, clearRmr: true, clearBackhaul: true });

    // 12. FilterPanel fallbackFacetCounts (sin prop facetCounts) también interseca UNICO + Backhaul
    const fallbackHtml = renderToStaticMarkup(
      createElement(FilterPanel, {
        derived,
        filteredAntenas: [antUnicoAndBackhaul],
        collapsed: false,
        mobileOpen: false,
        onCollapseDesktop: () => {},
        onCloseMobile: () => {},
        searchQuery: '',
        onSearchChange: () => {},
        selectedBands: [],
        onToggleBand: () => {},
        onClearBands: () => {},
        exclusiveBands: false,
        onExclusiveBandsChange: () => {},
        onlyUnicoDeclared: true,
        onOnlyUnicoDeclaredChange: () => {},
        unicoDeclaredCount: 1,
        unicoStatus: 'ready',
        unicoDeclaredIds: unicoIds,
        onlyRedesMuyRuralesDeclared: false,
        onOnlyRedesMuyRuralesDeclaredChange: () => {},
        rmrDeclaredCount: 1,
        rmrStatus: 'ready',
        redesMuyRuralesDeclaredIds: rmrIds,
        onlyUnicoBackhaulDeclared: true,
        onOnlyUnicoBackhaulDeclaredChange: () => {},
        backhaulDeclaredCount: 1,
        backhaulStatus: 'ready',
        backhaulDeclaredIds: backhaulIds,
        activeOperators: [...OPERATOR_ORDER],
        onToggleOperator: () => {},
        onSelectAllOperators: () => {},
        onClearAllOperators: () => {},
        hasActiveFilters: true,
        onResetFilters: () => {},
        onFlyTo: () => {},
      }),
    );
    expect(fallbackHtml).toMatch(
      /id="filter-op-movistar"[\s\S]*?<span class="operator-pill-count">1<\/span>/,
    );
    expect(fallbackHtml).toMatch(
      /id="filter-op-orange"[\s\S]*?<span class="operator-pill-count">0<\/span>/,
    );

    // 13. Cableado en MapaView.tsx sin unión OR heredada con Backhaul
    const mapaViewSrc = await readUtf8(
      new URL('../views/MapaView.tsx', import.meta.url),
    );
    expect(mapaViewSrc).toContain('filterAntenasBySubsidyPrograms({');
    expect(mapaViewSrc).toContain('resolveSubsidyFiltersToRelax({');
    expect(mapaViewSrc).toContain('onlyUnicoBackhaulDeclared: cemeteryMode');
    expect(mapaViewSrc).toContain('backhaulDeclaredIds: cemeteryMode');
    expect(mapaViewSrc).not.toContain('effectiveFacetUnicoOrBackhaulIds');
  });
});
