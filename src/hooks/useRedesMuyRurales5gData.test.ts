import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

async function readUtf8(url: URL): Promise<string> {
  const fsSpecifier = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
    readFileSync: (path: URL, encoding: string) => string;
  };
  return readFileSync(url, 'utf-8');
}
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { describe, expect, it } from 'vitest';
import { AppHeader } from '../components/ui/AppHeader';
import { FilterPanel } from '../components/ui/FilterPanel';
import { AntennaInfoCard } from '../components/ui/AntennaInfoCard';
import { MapOverlays } from '../components/map/MapOverlays';
import { PrtrIcon } from '../components/map/MapLayerIcons';
import { WorkspaceProvider } from './WorkspaceProvider';
import {
  buildDerivedAntenasStructures,
  computeMapFilterFacetCounts,
  parseCustomAntenasJson,
} from './useAntenasData';
import { DATASET_META_QUERY_KEY, parseDatasetMetaJson } from './useDatasetMeta';
import {
  REDES_MUY_RURALES_5G_QUERY_KEY,
  computeRedesMuyRuralesSimpleSummary,
  matchRedesMuyRuralesDeclaredAntennas,
  parseCustomRedesMuyRurales5gJson,
  validateRedesMuyRurales5gSearch,
} from './useRedesMuyRurales5gData';
import {
  UNICO_BIT_N28,
  UNICO_BIT_N28_PLUS,
  UNICO_BIT_N78,
  matchUnicoDeclaredAntennas,
  parseCustomUnico5gJson,
} from './useUnico5gData';
import { OPERATOR_ORDER, type AntennaRecord } from '../types/antena';
import type { RedesMuyRuralesAntennaRecord } from '../types/redesMuyRurales5g';
import type { UnicoDeclaredRealAntennaMatch } from '../types/unico5g';
import {
  RMR_COORD_ICON_PREFIX,
  RMR_COORD_PENDING_ICON_PREFIX,
  RMR_PROJECT_BORDER_COLOR,
  RMR_PROJECT_ICON_STOPS,
  RMR_PROJECT_PENDING_ICON_SCALE_MULT,
  RMR_PROJECT_PENDING_ICON_STOPS,
  buildRmrProjectsGeoJson,
  buildRmrProjectsPopupHtml,
  getOrCreateRmrProjectSprite,
} from '../utils/redesMuyRuralesMap';
import { resolveProjectCoordLayerStyle } from '../types/map';
import { RedesMuyRurales5gView } from '../views/RedesMuyRurales5gView';

function makeAntenna(
  overrides: Partial<AntennaRecord> & Pick<AntennaRecord, 'id' | 'op' | 'lat' | 'lon'>,
): AntennaRecord {
  const frecuencias = overrides.frecuencias ?? ['3500 - 3600 MHz', '758 - 768 MHz'];
  const defaultConcesiones = frecuencias.map((freq, idx) => ({
    ref: `MM-2600${String(idx + 1).padStart(3, '0')}`,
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
    bandas: overrides.bandas ?? ['3500 MHz', '700 MHz'],
    frecuencias,
    concesiones: overrides.concesiones ?? defaultConcesiones,
    ...overrides,
  };
}

function makeRmr(
  overrides: Partial<RedesMuyRuralesAntennaRecord> &
    Pick<RedesMuyRuralesAntennaRecord, 'id' | 'op' | 'lat' | 'lon'>,
): RedesMuyRuralesAntennaRecord {
  return {
    empresa:
      overrides.empresa ??
      (overrides.op === 'movistar'
        ? 'Telefónica Móviles España, S.A.'
        : 'Orange Espagne, S.A.U.'),
    ccaa: overrides.ccaa ?? 'Galicia',
    prov: overrides.prov ?? 'A CORUÑA',
    mun: overrides.mun ?? 'Trazo',
    ...overrides,
  };
}

describe('5G Redes Muy Rurales — Validación, emparejamiento y paridad real Python ↔ TS', () => {
  it('valida el esquema de redes-muy-rurales-5g.json y rechaza GeoJSON o campos prohibidos', () => {
    expect(() =>
      parseCustomRedesMuyRurales5gJson({ type: 'FeatureCollection', features: [] }),
    ).toThrow(/GeoJSON/i);
    expect(() =>
      parseCustomRedesMuyRurales5gJson({
        antenas: [
          {
            id: 'rmr-1',
            op: 'orange',
            empresa: 'Orange Espagne, S.A.U.',
            ccaa: 'Galicia',
            prov: 'A CORUÑA',
            mun: 'Trazo',
            lat: 43.038758,
            lon: -8.500599,
            emplazamiento: 'PROHIBIDO',
          },
        ],
      }),
    ).toThrow(/prohibidos/i);

    const parsed = parseCustomRedesMuyRurales5gJson({
      updatedAt: '2026-12-03T00:00:00Z',
      declaredUpdatedAt: '2026-12-02T23:49:33Z',
      antenas: [
        {
          id: 'rmr-1',
          op: 'orange',
          empresa: 'Orange Espagne, S.A.U.',
          ccaa: 'Galicia',
          prov: 'A CORUÑA',
          mun: 'Trazo',
          lat: 43.038758,
          lon: -8.500599,
        },
        {
          id: 'rmr-2',
          op: 'movistar',
          empresa: 'Telefónica Móviles España, S.A.',
          ccaa: 'Principado de Asturias',
          prov: 'ASTURIAS',
          mun: 'Valdés',
          lat: 43.54,
          lon: -6.53,
        },
      ],
      declaredMasks: [UNICO_BIT_N78, 0],
    });

    expect(parsed.total).toBe(2);
    expect(parsed.operators.orange.total).toBe(1);
    expect(parsed.operators.movistar.total).toBe(1);
    expect(parsed.declaredMasks).toEqual([UNICO_BIT_N78, 0]);
  });

  it('excluye antenas ya declaradas en UNICO 5G para la misma operadora pero permite distinta operadora, excluye Carteles 5G y prioriza N78/N28+ sobre N28', () => {
    const baseLat = 40.4;
    const baseLon = -3.7;
    const realAntenas: AntennaRecord[] = [
      // 1) Reclamada por UNICO 5G Movistar (macro N78+B20) -> excluida para RMR Movistar
      makeAntenna({
        id: 'mov-unico',
        gid: '2101132',
        op: 'movistar',
        lat: baseLat,
        lon: baseLon,
        frecuencias: ['791 - 801 MHz', '3500 - 3600 MHz'],
        bandas: ['800 MHz', '3500 MHz'],
      }),
      // 2) Cartel 5G Movistar (exclusivamente N78+B3) -> siempre excluido
      makeAntenna({
        id: 'mov-cartel',
        gid: '9999001',
        op: 'movistar',
        lat: baseLat + 0.001,
        lon: baseLon,
        frecuencias: ['3500 - 3600 MHz', '1805 - 1825 MHz'],
        bandas: ['3500 MHz', '1800 MHz'],
      }),
      // 2b) Micro Movistar (exclusivamente N78) más cercana (150 m) -> siempre excluida
      makeAntenna({
        id: 'mov-micro',
        gid: '9999002',
        op: 'movistar',
        lat: baseLat + 0.0014,
        lon: baseLon,
        frecuencias: ['3500 - 3600 MHz'],
        bandas: ['3500 MHz'],
      }),
      // 3) Antena Movistar solo N28 más cercana (220 m)
      makeAntenna({
        id: 'mov-n28',
        gid: '1000002',
        op: 'movistar',
        lat: baseLat + 0.002,
        lon: baseLon,
        frecuencias: ['758 - 768 MHz'],
        bandas: ['700 MHz'],
      }),
      // 4) Antena Movistar macro N78+B20 más lejana (550 m, dentro de <= 1.200 m) -> gana por prioridad de banda
      makeAntenna({
        id: 'mov-n78',
        gid: '1000003',
        op: 'movistar',
        lat: baseLat + 0.005,
        lon: baseLon,
        frecuencias: ['791 - 801 MHz', '3500 - 3600 MHz'],
        bandas: ['800 MHz', '3500 MHz'],
      }),
      // 4b) Micro Orange (exclusivamente N78+B7) a ~5 m (no 0 m de mov-unico) -> siempre excluida
      makeAntenna({
        id: 'ora-micro',
        gid: '5000099',
        op: 'orange',
        lat: baseLat + 0.000045,
        lon: baseLon,
        frecuencias: ['2620 - 2640 MHz', '3500 - 3600 MHz'],
        bandas: ['2600 MHz', '3500 MHz'],
      }),
      // 5) Antena Orange en la misma torre que mov-unico -> distinta operadora, SÍ elegible
      makeAntenna({
        id: 'ora-shared',
        gid: '5000001',
        op: 'orange',
        lat: baseLat,
        lon: baseLon,
        frecuencias: ['758 - 788 MHz'],
        bandas: ['700 MHz'],
      }),
    ];

    const excludedUnicoById = new Map<string, UnicoDeclaredRealAntennaMatch>([
      [
        'mov-unico',
        {
          antennaId: 'mov-unico',
          op: 'movistar',
          declaredBits: UNICO_BIT_N78,
          fases: [1],
          minDistanceKm: 0.001,
          entries: [],
        },
      ],
    ]);

    const rmrAntenas: RedesMuyRuralesAntennaRecord[] = [
      makeRmr({ id: 'rmr-m1', op: 'movistar', lat: baseLat, lon: baseLon }),
      makeRmr({ id: 'rmr-o1', op: 'orange', lat: baseLat, lon: baseLon }),
    ];

    const match = matchRedesMuyRuralesDeclaredAntennas(
      rmrAntenas,
      realAntenas,
      undefined,
      undefined,
      excludedUnicoById,
    );

    // Movistar salta mov-unico (UNICO), mov-cartel (Cartel 5G) y mov-micro (Micro) y prioriza mov-n78 frente a mov-n28
    expect(match.declaredMasks[0]).toBe(UNICO_BIT_N78);
    expect(match.declaredRealAntennasById.has('mov-unico')).toBe(false);
    expect(match.declaredRealAntennasById.has('mov-cartel')).toBe(false);
    expect(match.declaredRealAntennasById.has('mov-micro')).toBe(false);
    expect(match.declaredRealAntennasById.get('mov-n78')?.entries[0].rmrId).toBe(
      'rmr-m1',
    );
    // Orange salta ora-micro (Micro) y declara con ora-shared (N28+)
    expect(match.declaredMasks[1]).toBe(UNICO_BIT_N28_PLUS);
    expect(match.declaredRealAntennasById.has('ora-micro')).toBe(false);
    expect(match.declaredRealAntennasById.get('ora-shared')?.entries[0].rmrId).toBe(
      'rmr-o1',
    );
  });

  it('mantiene paridad bit a bit con public/data/redes-muy-rurales-5g.json, meta.json y exclusión de #2101132', async () => {
    const antenasRaw = JSON.parse(
      await readUtf8(
        new URL('../../public/data/antenas.json', import.meta.url),
      ),
    );
    const unicoRaw = JSON.parse(
      await readUtf8(
        new URL('../../public/data/unico-5g.json', import.meta.url),
      ),
    );
    const rmrRaw = JSON.parse(
      await readUtf8(
        new URL('../../public/data/redes-muy-rurales-5g.json', import.meta.url),
      ),
    );
    const metaRaw = JSON.parse(
      await readUtf8(
        new URL('../../public/data/meta.json', import.meta.url),
      ),
    );

    const meta = parseDatasetMetaJson(metaRaw);
    expect(meta.redesMuyRurales5g).toEqual({
      total: 129,
      declaredUpdatedAt: antenasRaw.updatedAt,
    });

    const antenasDataset = parseCustomAntenasJson(antenasRaw);
    const derived = buildDerivedAntenasStructures(antenasDataset);
    const unicoDataset = parseCustomUnico5gJson(unicoRaw);
    const rmrDataset = parseCustomRedesMuyRurales5gJson(rmrRaw);

    expect(rmrDataset.total).toBe(129);
    expect(rmrDataset.operators.movistar.total).toBe(47);
    expect(rmrDataset.operators.orange.total).toBe(82);

    const unicoMatch = matchUnicoDeclaredAntennas(
      unicoDataset.antenas,
      derived.dataset.antenas,
      derived.bandCodeMasks,
      derived.cartel5gMask,
      derived.microMask,
    );
    const rmrMatch = matchRedesMuyRuralesDeclaredAntennas(
      rmrDataset.antenas,
      derived.dataset.antenas,
      derived.bandCodeMasks,
      derived.cartel5gMask,
      unicoMatch.declaredRealAntennasById,
      derived.microMask,
    );

    // Paridad exacta con declaredMasks persistido por Python
    expect(rmrDataset.declaredMasks).toBeDefined();
    const persistedRmrMasks = rmrDataset.declaredMasks ?? [];
    expect(Array.from(rmrMatch.declaredMasks)).toEqual(persistedRmrMasks);
    const expectedDeclared = persistedRmrMasks.filter((m) => m > 0).length;
    expect(expectedDeclared).toBeGreaterThanOrEqual(0);
    expect(expectedDeclared).toBeLessThanOrEqual(rmrDataset.total);
    expect(rmrMatch.declaredRealAntennasById.size).toBe(expectedDeclared);
    if (
      unicoMatch.declaredRealAntennasById.has(
        'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2101132',
      )
    ) {
      expect(
        rmrMatch.declaredRealAntennasById.has(
          'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2101132',
        ),
      ).toBe(false);
    }

    // 0 solapamiento entre antenas reales declaradas UNICO y RMR
    for (const antennaId of rmrMatch.declaredRealAntennasById.keys()) {
      expect(unicoMatch.declaredRealAntennasById.has(antennaId)).toBe(false);
    }

    // Resumen simple solo incluye Telefónica y Orange (sin Vodafone)
    const summary = computeRedesMuyRuralesSimpleSummary(
      rmrDataset.antenas,
      rmrMatch.declaredMasks,
      {
        selectedProvinces: new Set(),
        selectedComunidades: new Set(),
        bandFilter: 'all',
      },
    );
    expect(summary.totalAntennas).toBe(129);
    expect(summary.totalDeclared).toBe(expectedDeclared);
    expect(summary.byOperator.map((o) => o.key)).toEqual(['movistar', 'orange']);

    // Facetas en Unión (OR) cuando UNICO 5G y 5G Redes Muy Rurales están activos simultáneamente
    const facetsUnion = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      selectedComunidad: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: [],
      exclusiveBands: false,
      excludeBands: false,
      onlyUnicoDeclared: true,
      unicoDeclaredIds: unicoMatch.declaredRealAntennasById,
      onlyRedesMuyRuralesDeclared: true,
      redesMuyRuralesDeclaredIds: rmrMatch.declaredRealAntennasById,
    });
    const unionTotal = Object.values(facetsUnion.operatorCounts).reduce(
      (acc, n) => acc + n,
      0,
    );
    expect(unionTotal).toBe(
      unicoMatch.declaredRealAntennasById.size +
        rmrMatch.declaredRealAntennasById.size,
    );
  }, 15_000);

  it('exige al menos una banda 5G elegible declarada entre 2026 y 2029 (Opción 2: conserva todas las bandas 5G activas) y respeta el solapamiento 2026 con UNICO 5G', () => {
    const realAntenas: AntennaRecord[] = [
      // 2025 -> rechazada para RMR
      makeAntenna({
        id: 'mv-2025',
        op: 'movistar',
        lat: 43.0,
        lon: -6.0,
        bandas: ['700 MHz'],
        frecuencias: ['778.00 - 788.00'],
        concesiones: [{ ref: 'OO-2500001', freq: '778.00 - 788.00' }],
      }),
      // 2026 -> aceptada (límite inferior inclusive)
      makeAntenna({
        id: 'mv-2026',
        op: 'movistar',
        lat: 43.1,
        lon: -6.0,
        bandas: ['700 MHz'],
        frecuencias: ['778.00 - 788.00'],
        concesiones: [{ ref: 'OO-2600001', freq: '778.00 - 788.00' }],
      }),
      // 2029 -> aceptada (límite superior inclusive)
      makeAntenna({
        id: 'or-2029',
        op: 'orange',
        lat: 43.2,
        lon: -6.0,
        bandas: ['800 MHz', '3500 MHz'],
        frecuencias: ['801.00 - 811.00', '3600.00 - 3710.00'],
        concesiones: [
          { ref: 'LU-1600001', freq: '801.00 - 811.00' },
          { ref: 'LU-2900001', freq: '3600.00 - 3710.00' },
        ],
      }),
      // 2030 -> rechazada (fuera de rango)
      makeAntenna({
        id: 'or-2030',
        op: 'orange',
        lat: 43.3,
        lon: -6.0,
        bandas: ['800 MHz', '3500 MHz'],
        frecuencias: ['801.00 - 811.00', '3600.00 - 3710.00'],
        concesiones: [
          { ref: 'LU-1600002', freq: '801.00 - 811.00' },
          { ref: 'LU-3000001', freq: '3600.00 - 3710.00' },
        ],
      }),
      // Opción 2: N28 de 2022 + N78 de 2026 -> elegible y conserva ambas bandas (N78 | N28)
      makeAntenna({
        id: 'mv-mix',
        op: 'movistar',
        lat: 43.4,
        lon: -6.0,
        bandas: ['700 MHz', '3500 MHz'],
        frecuencias: ['778.00 - 788.00', '3460.00 - 3600.00'],
        concesiones: [
          { ref: 'OO-2200010', freq: '778.00 - 788.00' },
          { ref: 'OO-2600010', freq: '3460.00 - 3600.00' },
        ],
      }),
      // 4G (B20) de 2027 no habilita una N28 de 2025
      makeAntenna({
        id: 'or-4g27',
        op: 'orange',
        lat: 43.5,
        lon: -6.0,
        bandas: ['700 MHz', '800 MHz'],
        frecuencias: ['768.00 - 778.00', '801.00 - 811.00'],
        concesiones: [
          { ref: 'LU-2700020', freq: '801.00 - 811.00' },
          { ref: 'LU-2500021', freq: '768.00 - 778.00' },
        ],
      }),
      // Solapamiento 2026 vs 2027: UNICO reclama mv-ov-2026; RMR salta a mv-ov-2027
      makeAntenna({
        id: 'mv-ov-2026',
        op: 'movistar',
        lat: 43.6,
        lon: -6.0,
        bandas: ['800 MHz', '3500 MHz'],
        frecuencias: ['801.00 - 811.00', '3460.00 - 3600.00'],
        concesiones: [
          { ref: 'OO-1600030', freq: '801.00 - 811.00' },
          { ref: 'OO-2600030', freq: '3460.00 - 3600.00' },
        ],
      }),
      makeAntenna({
        id: 'mv-ov-2027',
        op: 'movistar',
        lat: 43.605,
        lon: -6.0,
        bandas: ['700 MHz'],
        frecuencias: ['758.00 - 788.00'],
        concesiones: [{ ref: 'OO-2700031', freq: '758.00 - 788.00' }],
      }),
    ];

    const unicoMatch = matchUnicoDeclaredAntennas(
      [
        {
          id: 'u-ov-1',
          fase: 1,
          op: 'movistar',
          empresa: 'Telefónica Móviles España, S.A.',
          ccaa: 'Principado de Asturias',
          prov: 'ASTURIAS',
          mun: 'Valdés',
          lat: 43.6,
          lon: -6.0,
        },
        {
          id: 'u-ov-2',
          fase: 1,
          op: 'movistar',
          empresa: 'Telefónica Móviles España, S.A.',
          ccaa: 'Principado de Asturias',
          prov: 'ASTURIAS',
          mun: 'Valdés',
          lat: 43.605,
          lon: -6.0,
        },
      ],
      realAntenas,
    );
    expect(Array.from(unicoMatch.declaredMasks)).toEqual([UNICO_BIT_N78, 0]);

    const rmrAntenas: RedesMuyRuralesAntennaRecord[] = [
      makeRmr({ id: 'rmr-2025', op: 'movistar', lat: 43.0, lon: -6.0 }),
      makeRmr({ id: 'rmr-2026', op: 'movistar', lat: 43.1, lon: -6.0 }),
      makeRmr({ id: 'rmr-2029', op: 'orange', lat: 43.2, lon: -6.0 }),
      makeRmr({ id: 'rmr-2030', op: 'orange', lat: 43.3, lon: -6.0 }),
      makeRmr({ id: 'rmr-mix', op: 'movistar', lat: 43.4, lon: -6.0 }),
      makeRmr({ id: 'rmr-4g27', op: 'orange', lat: 43.5, lon: -6.0 }),
      makeRmr({ id: 'rmr-ov', op: 'movistar', lat: 43.6, lon: -6.0 }),
    ];
    const rmrMatch = matchRedesMuyRuralesDeclaredAntennas(
      rmrAntenas,
      realAntenas,
      undefined,
      undefined,
      unicoMatch.declaredRealAntennasById,
    );
    expect(Array.from(rmrMatch.declaredMasks)).toEqual([
      0,
      UNICO_BIT_N28,
      UNICO_BIT_N78,
      0,
      UNICO_BIT_N78 | UNICO_BIT_N28,
      0,
      UNICO_BIT_N28_PLUS,
    ]);
  });

  it('valida parámetros de URL de /5g-redes-muy-rurales sin fases', () => {
    expect(
      validateRedesMuyRurales5gSearch({
        tab: 'comunidad',
        fase: '2',
        band: 'N78',
        provs: 'LUGO',
        ccaas: 'Galicia',
      }),
    ).toEqual({
      tab: 'comunidad',
      band: 'N78',
      provs: 'LUGO',
      ccaas: 'Galicia',
    });
  });
});

describe('5G Redes Muy Rurales — Componentes UI, iconos, popups y vista dedicada', () => {
  it('renderiza PrtrIcon sin texto, pines marrones y popup oficial sin Fase', () => {
    const prtrHtml = renderToStaticMarkup(createElement(PrtrIcon, { className: 'test-prtr' }));
    expect(prtrHtml).toContain('<svg');
    expect(prtrHtml).toContain('test-prtr');
    expect(prtrHtml).not.toContain('Plan de Recuperación');

    expect(RMR_PROJECT_BORDER_COLOR.toLowerCase()).toBe('#6b3410');

    const proj = makeRmr({
      id: 'rmr-113',
      op: 'movistar',
      ccaa: 'Principado de Asturias',
      prov: 'ASTURIAS',
      mun: 'Valdés',
      lat: 43.541,
      lon: -6.532,
    });
    const geo = buildRmrProjectsGeoJson([proj], new Uint16Array([UNICO_BIT_N78 | UNICO_BIT_N28]));
    expect(geo.features).toHaveLength(1);
    expect(geo.features[0].properties.iconKey).toBe(`${RMR_COORD_ICON_PREFIX}movistar`);
    expect(geo.features[0].properties.isDeclared).toBe(true);

    const popupHtml = buildRmrProjectsPopupHtml([geo.features[0].properties], {
      interactive: true,
      hasMatchedAntenna: true,
    });
    expect(popupHtml).toContain('Coordenada oficial 5G Redes Muy Rurales');
    expect(popupHtml).toContain('data-rmr-action="copy"');
    expect(popupHtml).toContain('data-rmr-action="focus-matched"');
    expect(popupHtml).not.toContain('Fase 1');
    expect(popupHtml).not.toContain('Fase 2');
  });

  it('renderiza RedesMuyRurales5gView sin fases, solo con las 31 provincias / 15 CCAA y Telefónica + Orange', async () => {
    const rmrRaw = JSON.parse(
      await readUtf8(
        new URL('../../public/data/redes-muy-rurales-5g.json', import.meta.url),
      ),
    );
    const rmrDataset = parseCustomRedesMuyRurales5gJson(rmrRaw);
    const qc = new QueryClient();
    qc.setQueryData(REDES_MUY_RURALES_5G_QUERY_KEY, rmrDataset);

    const rootRoute = createRootRoute({ component: Outlet });
    const rmrRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/5g-redes-muy-rurales',
      component: RedesMuyRurales5gView,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([rmrRoute]),
      history: createMemoryHistory({ initialEntries: ['/5g-redes-muy-rurales'] }),
    });
    await router.load();

    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: qc },
        createElement(RouterProvider, { router }),
      ),
    );

    expect(html).toContain('id="rmr-filter-card"');
    expect(html).not.toContain('Fase 1');
    expect(html).not.toContain('Fase 2');
    expect(html).toContain('Telefonica');
    expect(html).toContain('Orange');
    expect(html).not.toContain('Vodafone');
    const expectedDeclared = (rmrDataset.declaredMasks ?? []).filter(
      (m) => m > 0,
    ).length;
    expect(html).toContain(`${expectedDeclared}/${rmrDataset.total}`);
    // 1 checkbox maestro ("Todas las provincias") + 31 provincias con proyectos = 32 checkboxes
    const checkboxes = html.match(/type="checkbox"/g) ?? [];
    expect(checkboxes.length).toBe(32);
  });

  it('agrupa 5G Redes Muy Rurales en el acordeón Grandes Subvenciones de AppHeader entre Eliminaciones y CNMC con árbol, PRTR y 129', async () => {
    const metaRaw = JSON.parse(
      await readUtf8(
        new URL('../../public/data/meta.json', import.meta.url),
      ),
    );
    const parsedMeta = parseDatasetMetaJson(metaRaw);
    expect(parsedMeta.redesMuyRurales5g?.total).toBe(129);
    const qc = new QueryClient();
    qc.setQueryData(DATASET_META_QUERY_KEY, parsedMeta);

    const buildHeaderRouter = (initialPath: string) => {
      const rootRoute = createRootRoute({
        component: () => createElement('div', null, createElement(AppHeader), createElement(Outlet)),
      });
      const homeRoute = createRoute({
        getParentRoute: () => rootRoute,
        path: '/',
        component: () => createElement('div', null, 'Mapa'),
      });
      const rmrRoute = createRoute({
        getParentRoute: () => rootRoute,
        path: '/5g-redes-muy-rurales',
        component: () => createElement('div', null, 'RMR'),
      });
      return createRouter({
        routeTree: rootRoute.addChildren([homeRoute, rmrRoute]),
        history: createMemoryHistory({ initialEntries: [initialPath] }),
      });
    };

    const router = buildHeaderRouter('/');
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
    expect(html).toContain('Grandes Subvenciones');
    expect(html).toContain('sections-nav-eu-flag');
    expect(html).toContain('sections-nav-prtr-icon');
    expect(html).toContain('aria-controls="nav-grandes-subvenciones-submenu"');
    expect(html).not.toContain('id="nav-grandes-subvenciones-submenu"');
    expect(html).not.toContain('id="nav-tab-unico-5g"');
    expect(html).not.toContain('id="nav-tab-redes-muy-rurales"');
    expect(html).not.toContain('id="nav-tab-unico-backhaul"');

    // En la ruta /5g-redes-muy-rurales, el botón padre Grandes Subvenciones queda activo
    const rmrRouter = buildHeaderRouter('/5g-redes-muy-rurales');
    await rmrRouter.load();
    const rmrRouteHtml = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: qc },
        createElement(
          WorkspaceProvider,
          null,
          createElement(RouterProvider, { router: rmrRouter }),
        ),
      ),
    );
    expect(rmrRouteHtml).toMatch(
      /id="nav-tab-grandes-subvenciones"[^>]*class="[^"]*active/,
    );

    // Contrato estático del submenú: UNICO 5G → 5G Redes Muy Rurales (árbol, PRTR y contador) → Unico Backhaul
    const appHeaderSrc = await readUtf8(
      new URL('../components/ui/AppHeader.tsx', import.meta.url),
    );
    const submenuStart = appHeaderSrc.indexOf(
      'id="nav-grandes-subvenciones-submenu"',
    );
    expect(submenuStart).toBeGreaterThan(-1);
    const submenuSrc = appHeaderSrc.slice(
      submenuStart,
      appHeaderSrc.indexOf('className="sections-cnmc-group"', submenuStart),
    );
    const unicoIdx = submenuSrc.indexOf('id="nav-tab-unico-5g"');
    const rmrIdx = submenuSrc.indexOf('id="nav-tab-redes-muy-rurales"');
    const backhaulIdx = submenuSrc.indexOf('id="nav-tab-unico-backhaul"');
    expect(unicoIdx).toBeGreaterThan(-1);
    expect(rmrIdx).toBeGreaterThan(unicoIdx);
    expect(backhaulIdx).toBeGreaterThan(rmrIdx);
    expect(submenuSrc).toContain('5G Redes Muy Rurales');
    expect(submenuSrc).toContain('<TreeDeciduous');
    expect(submenuSrc).toContain('sections-nav-prtr-icon');
    expect(submenuSrc).toContain('formatEsInt(rmrCount)');
  });

  it('muestra el filtro en FilterPanel a la derecha de NOVEDADES y la tarjeta en MapOverlays entre UNICO 5G y CARTELES 5G', async () => {
    const dummyAnt = makeAntenna({ id: 'mov-1', op: 'movistar', lat: 40.4, lon: -3.7 });
    const derived = buildDerivedAntenasStructures({
      updatedAt: '2026-12-02T23:49:33Z',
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
        movistar: { key: 'movistar', name: 'Telefónica', count: 1, legalEntities: [] },
        orange: { key: 'orange', name: 'Orange', count: 0, legalEntities: [] },
        vodafone: { key: 'vodafone', name: 'Vodafone', count: 0, legalEntities: [] },
        digi: { key: 'digi', name: 'DIGI', count: 0, legalEntities: [] },
        otros: { key: 'otros', name: 'Otros', count: 0, legalEntities: [] },
      },
      provinces: [{ provincia: 'MADRID', count: 1, byOperator: { movistar: 1 } }],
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
        onlyRedesMuyRuralesDeclared: true,
        onOnlyRedesMuyRuralesDeclaredChange: () => {},
        rmrDeclaredCount: 4,
        rmrStatus: 'ready',
        activeOperators: [...OPERATOR_ORDER],
        onToggleOperator: () => {},
        onSelectAllOperators: () => {},
        onClearAllOperators: () => {},
        hasActiveFilters: true,
        onResetFilters: () => {},
        onFlyTo: () => {},
      }),
    );

    const novIdx = filterHtml.indexOf('id="filter-novedades-checkbox"');
    const rmrFilterIdx = filterHtml.indexOf('id="filter-rmr-declared-checkbox"');
    expect(novIdx).toBeGreaterThan(-1);
    expect(rmrFilterIdx).toBeGreaterThan(-1);
    expect(rmrFilterIdx).toBeLessThan(novIdx);
    expect(filterHtml).toContain('>5G MUY RURAL<');
    expect(filterHtml).toContain('5G Redes Muy Rurales');
    expect(filterHtml).toContain('rmr-filter-prtr-icon');
    expect(filterHtml).toContain('>4<');

    // Verificar orden de tarjetas en MapOverlays.tsx y estilos en AntenasMap.tsx
    const mapOverlaysSrc = await readUtf8(
      new URL('../components/map/MapOverlays.tsx', import.meta.url),
    );
    const subsidiesRowIdx = mapOverlaysSrc.indexOf(
      'className={`map-dual-layer-row map-subsidies-row',
    );
    const rmrSectionIdx = mapOverlaysSrc.indexOf('id="map-rmr-5g-section"');
    const unicoSectionIdx = mapOverlaysSrc.indexOf('id="map-unico-5g-section"');
    const dualRow1Idx = mapOverlaysSrc.indexOf(
      'className={`map-dual-layer-row map-clustering-backhaul-row',
    );
    const clusteringSectionIdx = mapOverlaysSrc.indexOf(
      'id="map-clustering-level-control"',
    );
    const backhaulSectionIdx = mapOverlaysSrc.indexOf('id="map-backhaul-section"');
    const dualRow2Idx = mapOverlaysSrc.indexOf(
      'className="map-dual-layer-row map-small-cells-row"',
    );
    const microsSectionIdx = mapOverlaysSrc.indexOf('id="map-micros-control"');
    const cartelesSectionIdx = mapOverlaysSrc.indexOf('id="map-carteles-5g-control"');
    expect(subsidiesRowIdx).toBeGreaterThan(-1);
    expect(rmrSectionIdx).toBeGreaterThan(subsidiesRowIdx);
    expect(unicoSectionIdx).toBeGreaterThan(rmrSectionIdx);
    expect(dualRow1Idx).toBeGreaterThan(unicoSectionIdx);
    expect(clusteringSectionIdx).toBeGreaterThan(dualRow1Idx);
    expect(backhaulSectionIdx).toBeGreaterThan(clusteringSectionIdx);
    expect(dualRow2Idx).toBeGreaterThan(backhaulSectionIdx);
    expect(microsSectionIdx).toBeGreaterThan(dualRow2Idx);
    expect(cartelesSectionIdx).toBeGreaterThan(microsSectionIdx);
    expect(mapOverlaysSrc).toContain('5G MUY RURAL');
    expect(mapOverlaysSrc).toContain('map-rmr-prtr-icon');

    // Verificar renderizado de MapOverlays sin errores
    const overlaysHtml = renderToStaticMarkup(
      createElement(MapOverlays, {
        styleId: 'google-standard',
        onStyleChange: () => {},
        onFlyToRegion: () => {},
        highlightUnicoDeclared: true,
        onToggleHighlightUnicoDeclared: () => {},
        showUnicoProjects: false,
        onToggleShowUnicoProjects: () => {},
        highlightRmrDeclared: true,
        onToggleHighlightRmrDeclared: () => {},
        showRmrProjects: false,
        onToggleShowRmrProjects: () => {},
        rmrProjectsCount: 129,
      }),
    );
    expect(overlaysHtml).toContain('id="map-style-switcher-btn"');

    // Verificar AntennaInfoCard para estación declarada en 5G Redes Muy Rurales
    const rmrMap = new Map([
      [
        dummyAnt.id,
        {
          antennaId: dummyAnt.id,
          op: 'movistar' as const,
          declaredBits: UNICO_BIT_N78 | UNICO_BIT_N28,
          minDistanceKm: 0.7286,
          entries: [
            {
              rmrId: 'rmr-113',
              op: 'movistar' as const,
              empresa: 'Telefónica Móviles España, S.A.',
              mun: 'Valdés',
              prov: 'ASTURIAS',
              lat: 43.541,
              lon: -6.532,
              distanceKm: 0.7286,
            },
          ],
        },
      ],
    ]);
    const cardHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: dummyAnt,
        allAntenas: [dummyAnt],
        rmrDeclaredById: rmrMap,
        onClose: () => {},
      }),
    );
    expect(cardHtml).toContain('data-testid="antenna-info-card"');
    expect(cardHtml).toContain('data-testid="rmr-5g-badge"');
    expect(cardHtml).toMatch(/<div[^>]*data-testid="rmr-5g-badge"/);
    expect(cardHtml).toContain('5G REDES MUY RURALES');
    expect(cardHtml).toMatch(/Distancia\s+729\s*m/);
    expect(cardHtml).not.toContain('id="station-rmr-card"');
    expect(cardHtml).not.toContain('station-drawer');
    expect(cardHtml).not.toContain('Fase 1');
    expect(cardHtml).not.toContain('Fase 2');
  });

  it('soporta el 3.er botón FALTAN en 5G Redes Muy Rurales: 3 botones en orden, sprites pendientes, pendingIconKey y los 4 estados de capa', async () => {
    const proj = makeRmr({
      id: 'rmr-missing-1',
      op: 'orange',
      ccaa: 'Castilla y León',
      prov: 'LEÓN',
      mun: 'Riaño',
      lat: 42.974,
      lon: -5.006,
    });
    const geo = buildRmrProjectsGeoJson([proj], new Uint16Array([0]));
    expect(geo.features).toHaveLength(1);
    expect(geo.features[0].properties.isDeclared).toBe(false);
    expect(geo.features[0].properties.iconKey).toBe(
      `${RMR_COORD_ICON_PREFIX}orange`,
    );
    expect(geo.features[0].properties.pendingIconKey).toBe(
      `${RMR_COORD_PENDING_ICON_PREFIX}orange`,
    );

    // Escala de paradas pendientes (~1.18x sobre las normales)
    expect(RMR_PROJECT_PENDING_ICON_SCALE_MULT).toBe(1.18);
    expect(RMR_PROJECT_PENDING_ICON_STOPS).toHaveLength(
      RMR_PROJECT_ICON_STOPS.length,
    );
    for (let i = 0; i < RMR_PROJECT_ICON_STOPS.length; i++) {
      expect(RMR_PROJECT_PENDING_ICON_STOPS[i][0]).toBe(
        RMR_PROJECT_ICON_STOPS[i][0],
      );
      expect(RMR_PROJECT_PENDING_ICON_STOPS[i][1]).toBeCloseTo(
        RMR_PROJECT_ICON_STOPS[i][1] * RMR_PROJECT_PENDING_ICON_SCALE_MULT,
        3,
      );
    }

    // Sprites normales y pendientes con caché y prefijo inválido -> null
    const drawnStrokes: string[] = [];
    const prevDocument = globalThis.document;
    const prevImageData = globalThis.ImageData;
    try {
      const fakeCtx = {
        save() {},
        restore() {},
        translate() {},
        scale() {},
        beginPath() {},
        closePath() {},
        moveTo() {},
        bezierCurveTo() {},
        arc() {},
        ellipse() {},
        fill() {},
        stroke() {
          drawnStrokes.push(String(this.strokeStyle));
        },
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        lineJoin: 'miter',
        getImageData(x: number, y: number, w: number, h: number) {
          void x;
          void y;
          return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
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

      expect(getOrCreateRmrProjectSprite('otro-prefijo:orange')).toBeNull();
      const normalSprite = getOrCreateRmrProjectSprite(
        `${RMR_COORD_ICON_PREFIX}orange`,
      );
      expect(normalSprite).not.toBeNull();
      expect(normalSprite?.width).toBe(64);
      expect(normalSprite?.height).toBe(76);
      expect(
        getOrCreateRmrProjectSprite(`${RMR_COORD_ICON_PREFIX}orange`),
      ).toBe(normalSprite);

      drawnStrokes.length = 0;
      const pendingSprite = getOrCreateRmrProjectSprite(
        `${RMR_COORD_PENDING_ICON_PREFIX}orange`,
      );
      expect(pendingSprite).not.toBeNull();
      expect(pendingSprite).not.toBe(normalSprite);
      expect(pendingSprite?.width).toBe(64);
      expect(pendingSprite?.height).toBe(76);
      expect(
        getOrCreateRmrProjectSprite(`${RMR_COORD_PENDING_ICON_PREFIX}orange`),
      ).toBe(pendingSprite);
    } finally {
      (globalThis as unknown as Record<string, unknown>).document = prevDocument;
      (globalThis as unknown as Record<string, unknown>).ImageData = prevImageData;
    }

    // 4 estados de capa MapLibre para 5G Redes Muy Rurales
    const stateHidden = resolveProjectCoordLayerStyle(
      false,
      false,
      RMR_PROJECT_ICON_STOPS,
      RMR_PROJECT_PENDING_ICON_STOPS,
    );
    expect(stateHidden.mode).toBe('hidden');
    expect(stateHidden.visible).toBe(false);
    expect(stateHidden.filter).toBeNull();
    expect(stateHidden.iconImage).toEqual(['get', 'iconKey']);
    expect(stateHidden.iconOpacity).toBe(1);
    expect(stateHidden.symbolSortKey).toBe(0);

    const stateAll = resolveProjectCoordLayerStyle(
      true,
      false,
      RMR_PROJECT_ICON_STOPS,
      RMR_PROJECT_PENDING_ICON_STOPS,
    );
    expect(stateAll.mode).toBe('all');
    expect(stateAll.visible).toBe(true);
    expect(stateAll.filter).toBeNull();
    expect(stateAll.iconImage).toEqual(['get', 'iconKey']);
    expect(stateAll.iconOpacity).toBe(1);
    expect(stateAll.symbolSortKey).toBe(0);

    const stateOnlyMissing = resolveProjectCoordLayerStyle(
      false,
      true,
      RMR_PROJECT_ICON_STOPS,
      RMR_PROJECT_PENDING_ICON_STOPS,
    );
    expect(stateOnlyMissing.mode).toBe('only-missing');
    expect(stateOnlyMissing.visible).toBe(true);
    expect(stateOnlyMissing.filter).toEqual(['!', ['get', 'isDeclared']]);
    expect(stateOnlyMissing.iconImage).toEqual(['get', 'iconKey']);
    expect(stateOnlyMissing.iconOpacity).toBe(1);
    expect(stateOnlyMissing.symbolSortKey).toBe(0);

    const stateHighlightMissing = resolveProjectCoordLayerStyle(
      true,
      true,
      RMR_PROJECT_ICON_STOPS,
      RMR_PROJECT_PENDING_ICON_STOPS,
    );
    expect(stateHighlightMissing.mode).toBe('all-highlight-missing');
    expect(stateHighlightMissing.visible).toBe(true);
    expect(stateHighlightMissing.filter).toBeNull();
    expect(stateHighlightMissing.iconImage).toEqual([
      'case',
      ['get', 'isDeclared'],
      ['get', 'iconKey'],
      ['get', 'pendingIconKey'],
    ]);
    expect(stateHighlightMissing.symbolSortKey).toEqual([
      'case',
      ['get', 'isDeclared'],
      0,
      1,
    ]);
    expect(stateHighlightMissing.iconOpacity).toEqual([
      'case',
      ['get', 'isDeclared'],
      0.4,
      1,
    ]);
    // Expresión interpolate de zoom en nivel superior (válida en MapLibre GL JS)
    expect(stateHighlightMissing.iconSize[0]).toBe('interpolate');
    expect(stateHighlightMissing.iconSize[1]).toEqual(['linear']);
    expect(stateHighlightMissing.iconSize[2]).toEqual(['zoom']);
    expect(stateHighlightMissing.iconSize[4]).toEqual([
      'case',
      ['get', 'isDeclared'],
      RMR_PROJECT_ICON_STOPS[0][1],
      RMR_PROJECT_PENDING_ICON_STOPS[0][1],
    ]);

    // Menú de 3 botones en MapOverlays.tsx para RMR: [RESALTAR] [📍 solo icono] [FALTAN]
    const [mapOverlaysSrc, mapaViewSrc, workspaceProviderSrc, mapCssSrc] =
      await Promise.all([
        readUtf8(new URL('../components/map/MapOverlays.tsx', import.meta.url)),
        readUtf8(new URL('../views/MapaView.tsx', import.meta.url)),
        readUtf8(new URL('./WorkspaceProvider.tsx', import.meta.url)),
        readUtf8(new URL('../styles/map.css', import.meta.url)),
      ]);
    const subsidiesRowStart = mapOverlaysSrc.indexOf(
      'className={`map-dual-layer-row map-subsidies-row',
    );
    const rmrSectionStart = mapOverlaysSrc.indexOf('id="map-rmr-5g-section"');
    const unicoSectionStart = mapOverlaysSrc.indexOf('id="map-unico-5g-section"');
    const dualRow1Start = mapOverlaysSrc.indexOf(
      'className={`map-dual-layer-row map-clustering-backhaul-row',
    );
    const clusteringSectionStart = mapOverlaysSrc.indexOf(
      'id="map-clustering-level-control"',
    );
    const backhaulSectionStart = mapOverlaysSrc.indexOf('id="map-backhaul-section"');
    const dualRow2Start = mapOverlaysSrc.indexOf(
      'className="map-dual-layer-row map-small-cells-row"',
    );
    const microsSectionStart = mapOverlaysSrc.indexOf('id="map-micros-control"');
    const cartelesSectionStart = mapOverlaysSrc.indexOf('id="map-carteles-5g-control"');
    expect(subsidiesRowStart).toBeGreaterThan(-1);
    expect(rmrSectionStart).toBeGreaterThan(subsidiesRowStart);
    expect(unicoSectionStart).toBeGreaterThan(rmrSectionStart);
    expect(dualRow1Start).toBeGreaterThan(unicoSectionStart);
    expect(clusteringSectionStart).toBeGreaterThan(dualRow1Start);
    expect(backhaulSectionStart).toBeGreaterThan(clusteringSectionStart);
    expect(dualRow2Start).toBeGreaterThan(backhaulSectionStart);
    expect(microsSectionStart).toBeGreaterThan(dualRow2Start);
    expect(cartelesSectionStart).toBeGreaterThan(microsSectionStart);
    const rmrBlock = mapOverlaysSrc.slice(rmrSectionStart, unicoSectionStart);
    const idxHighlight = rmrBlock.indexOf('id="map-highlight-rmr-option"');
    const idxPin = rmrBlock.indexOf('id="map-rmr-projects-option"');
    const idxMissing = rmrBlock.indexOf('id="map-rmr-missing-option"');
    expect(idxHighlight).toBeGreaterThan(-1);
    expect(idxPin).toBeGreaterThan(idxHighlight);
    expect(idxMissing).toBeGreaterThan(idxPin);
    expect(rmrBlock).toContain('is-icon-only');
    expect(rmrBlock).not.toContain('COORDENADAS');
    expect(rmrBlock).toContain('FALTAN');
    expect(rmrBlock).toContain('is-rmr-missing-active');
    expect(mapCssSrc).toContain('.map-unico-action-btn.is-rmr-missing-active');
    expect(workspaceProviderSrc).toContain('showRedesMuyRuralesMissingProjects');
    expect(mapaViewSrc).toContain('showRedesMuyRuralesMissingProjects');
    expect(mapaViewSrc).toContain(
      'showRmrMissingProjects={showRedesMuyRuralesMissingProjects}',
    );

    const overlaysHtml = renderToStaticMarkup(
      createElement(MapOverlays, {
        styleId: 'osm',
        onStyleChange: () => {},
        onFlyToRegion: () => {},
        highlightRmrDeclared: true,
        onToggleHighlightRmrDeclared: () => {},
        showRmrProjects: true,
        onToggleShowRmrProjects: () => {},
        rmrProjectsCount: 129,
        showRmrMissingProjects: true,
        onToggleShowRmrMissingProjects: () => {},
        rmrMissingProjectsCount: 125,
      }),
    );
    expect(overlaysHtml).toContain('id="map-style-switcher-btn"');
  });

  it('buildRmrProjectsGeoJson filtra por allowedOperators (todos, subconjunto preservando declaredMasks[i]/idx y vacío -> 0 features)', () => {
    const projects: RedesMuyRuralesAntennaRecord[] = [
      {
        id: 'rmr-mov-1',
        op: 'movistar',
        empresa: 'Telefónica',
        ccaa: 'Castilla y León',
        prov: 'SORIA',
        mun: 'Soria',
        lat: 41.76,
        lon: -2.47,
      },
      {
        id: 'rmr-ora-2',
        op: 'orange',
        empresa: 'Orange',
        ccaa: 'Aragón',
        prov: 'TERUEL',
        mun: 'Teruel',
        lat: 40.35,
        lon: -1.11,
      },
      {
        id: 'rmr-mov-3',
        op: 'movistar',
        empresa: 'Telefónica',
        ccaa: 'Extremadura',
        prov: 'CÁCERES',
        mun: 'Cáceres',
        lat: 39.47,
        lon: -6.37,
      },
    ];
    const declaredMasks = new Uint16Array([
      UNICO_BIT_N78,
      UNICO_BIT_N28,
      UNICO_BIT_N28_PLUS,
    ]);

    const allDefault = buildRmrProjectsGeoJson(projects, declaredMasks);
    expect(allDefault.features).toHaveLength(3);

    const allExplicit = buildRmrProjectsGeoJson(
      projects,
      declaredMasks,
      undefined,
      ['movistar', 'orange'],
    );
    expect(allExplicit.features).toHaveLength(3);

    const subsetArray = buildRmrProjectsGeoJson(
      projects,
      declaredMasks,
      undefined,
      ['orange'],
    );
    expect(subsetArray.features.map((f) => f.properties.id)).toEqual([
      'rmr-ora-2',
    ]);
    expect(subsetArray.features.map((f) => f.properties.idx)).toEqual([1]);
    expect(subsetArray.features.map((f) => f.properties.declaredBits)).toEqual([
      UNICO_BIT_N28,
    ]);
    expect(subsetArray.features.every((f) => f.properties.isDeclared)).toBe(true);

    const subsetSet = buildRmrProjectsGeoJson(
      projects,
      declaredMasks,
      undefined,
      new Set(['movistar']),
    );
    expect(subsetSet.features.map((f) => f.properties.id)).toEqual([
      'rmr-mov-1',
      'rmr-mov-3',
    ]);
    expect(subsetSet.features.map((f) => f.properties.idx)).toEqual([0, 2]);
    expect(subsetSet.features.map((f) => f.properties.declaredBits)).toEqual([
      UNICO_BIT_N78,
      UNICO_BIT_N28_PLUS,
    ]);

    expect(
      buildRmrProjectsGeoJson(projects, declaredMasks, undefined, []).features,
    ).toHaveLength(0);
    expect(
      buildRmrProjectsGeoJson(projects, declaredMasks, undefined, new Set())
        .features,
    ).toHaveLength(0);
  });
});
