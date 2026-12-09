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
  RMR_PROJECT_BORDER_COLOR,
  buildRmrProjectsGeoJson,
  buildRmrProjectsPopupHtml,
} from '../utils/redesMuyRuralesMap';
import { RedesMuyRurales5gView } from '../views/RedesMuyRurales5gView';

function makeAntenna(
  overrides: Partial<AntennaRecord> & Pick<AntennaRecord, 'id' | 'op' | 'lat' | 'lon'>,
): AntennaRecord {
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
    frecuencias: overrides.frecuencias ?? ['3500 - 3600 MHz', '758 - 768 MHz'],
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
      // 4b) Micro Orange (exclusivamente N78+B7) a 0 m -> siempre excluida
      makeAntenna({
        id: 'ora-micro',
        gid: '5000099',
        op: 'orange',
        lat: baseLat,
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
    expect(expectedDeclared).toBeGreaterThanOrEqual(1);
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

  it('muestra la entrada en AppHeader entre UNICO 5G y CNMC con árbol, PRTR y 129', async () => {
    const metaRaw = JSON.parse(
      await readUtf8(
        new URL('../../public/data/meta.json', import.meta.url),
      ),
    );
    const qc = new QueryClient();
    qc.setQueryData(DATASET_META_QUERY_KEY, parseDatasetMetaJson(metaRaw));

    const rootRoute = createRootRoute({ component: AppHeader });
    const router = createRouter({
      routeTree: rootRoute,
      history: createMemoryHistory({ initialEntries: ['/'] }),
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

    const unicoIdx = html.indexOf('id="nav-tab-unico-5g"');
    const rmrIdx = html.indexOf('id="nav-tab-redes-muy-rurales"');
    const cnmcIdx = html.indexOf('id="nav-tab-cnmc"');
    expect(unicoIdx).toBeGreaterThan(-1);
    expect(rmrIdx).toBeGreaterThan(unicoIdx);
    expect(cnmcIdx).toBeGreaterThan(rmrIdx);
    expect(html).toContain('5G Redes Muy Rurales');
    expect(html).toContain('sections-nav-prtr-icon');
    expect(html).toContain('>129<');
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
    expect(rmrFilterIdx).toBeGreaterThan(novIdx);
    expect(filterHtml).toContain('5G Redes Muy Rurales');
    expect(filterHtml).toContain('rmr-filter-prtr-icon');
    expect(filterHtml).toContain('>4<');

    // Verificar orden de tarjetas en MapOverlays.tsx y estilos en AntenasMap.tsx
    const mapOverlaysSrc = await readUtf8(
      new URL('../components/map/MapOverlays.tsx', import.meta.url),
    );
    const unicoSectionIdx = mapOverlaysSrc.indexOf('id="map-unico-5g-section"');
    const rmrSectionIdx = mapOverlaysSrc.indexOf('id="map-rmr-5g-section"');
    const cartelesSectionIdx = mapOverlaysSrc.indexOf('id="map-carteles-5g-control"');
    expect(unicoSectionIdx).toBeGreaterThan(-1);
    expect(rmrSectionIdx).toBeGreaterThan(unicoSectionIdx);
    expect(cartelesSectionIdx).toBeGreaterThan(rmrSectionIdx);
    expect(mapOverlaysSrc).toContain('5G REDES MUY RURALES');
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
});
