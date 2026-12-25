import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as AntenasMapModule from '../components/map/AntenasMap';
import antenasMapRawSource from '../components/map/AntenasMap.tsx?raw';
import { MapOverlays } from '../components/map/MapOverlays';
import mapOverlaysRawSource from '../components/map/MapOverlays.tsx?raw';
import { AppHeader } from '../components/ui/AppHeader';
import { FilterPanel } from '../components/ui/FilterPanel';
import { RegionFilterModal } from '../components/ui/RegionFilterModal';
import { NotFoundView, RootLayout } from '../components/ui/RootLayout';
import { AntennaInfoCard } from '../components/ui/AntennaInfoCard';
import {
  DEFAULT_GOOGLE_TRANSIT_ENABLED,
  DEFAULT_MAP_STYLE_ID,
  GOOGLE_MAPS_ATTRIBUTION,
  GOOGLE_MAPS_HYBRID_MAX_NATIVE_ZOOM,
  GOOGLE_MAPS_HYBRID_TILE_URL,
  GOOGLE_MAPS_HYBRID_TILE_URLS,
  GOOGLE_MAPS_HYBRID_TRANSIT_TILE_URL,
  GOOGLE_MAPS_HYBRID_TRANSIT_TILE_URLS,
  GOOGLE_MAPS_MAX_NATIVE_ZOOM,
  GOOGLE_MAPS_NATIVE_TILE_PX,
  GOOGLE_MAPS_STANDARD_TILE_URL,
  GOOGLE_MAPS_STANDARD_TILE_URLS,
  GOOGLE_MAPS_STANDARD_TRANSIT_TILE_URL,
  GOOGLE_MAPS_STANDARD_TRANSIT_TILE_URLS,
  GOOGLE_MAPS_TILE_SCALE,
  GOOGLE_MAPS_TILE_SIZE,
  OPENFREEMAP_GLYPHS_URL,
  OPENFREEMAP_STYLES,
  OPERATOR_META,
  OPERATOR_ORDER,
  OSM_RETINA_ATTRIBUTION,
  OSM_RETINA_MAX_NATIVE_ZOOM,
  OSM_RETINA_TILE_SIZE,
  OSM_RETINA_TILE_URL,
  OSM_STANDARD_ATTRIBUTION,
  OSM_STANDARD_TILE_URL,
  antennaHasN78Band,
  buildGoogleHybridStyleSpec,
  buildGoogleStandardStyleSpec,
  buildOsmRetinaStyleSpec,
  buildOsmStandardStyleSpec,
  computeHighQualityMapPixelRatio,
  getGoogleMapsSourceId,
  getGoogleMapsTileUrls,
  getMapStyleOption,
  isGoogleMapsStyleId,
  resolveInitialGoogleTransit,
  resolveInitialMapStyleId,
  resolveMapStyleInput,
  shouldSkipExactCoordSameOperatorFusion,
  type AntennaRecord,
  type AntenasDataset,
  type EliminacionesDataset,
  type LiveScanDeltaChunk,
  type NovedadRecord,
  type NovedadesDataset,
  type OperatorKey,
  type ScanStatusPayload,
} from '../types/antena';
import {
  CLUSTERING_LEVEL_OPTIONS,
  CODE_HIGHLIGHT_DURATION_MS,
  DEFAULT_CLUSTERING_LEVEL,
  getClusteringLevelConfig,
  type ClusteringLevel,
  type HighlightedAntennaTarget,
} from '../types/map';
import {
  buildCsvExportContent,
  buildCustomJsonExportPayload,
  buildGeoJsonExportCollection,
  normalizeSearchText,
  parseCoordinateInput,
} from '../utils/export';
import {
  ALL_BAND_CODES_ASC,
  BAND_SEPARATOR_DOT_COLOR,
  buildSiteBandCardRows,
  extractAntennaBandCodes,
  renderBandCardSprite,
} from '../utils/bandCard';
import {
  buildCodeHighlightGeoJson,
  computeCodeHighlightAnimationFrame,
} from '../utils/codeHighlight';
import {
  MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
  buildColocatedSiteIndex,
  groupColocatedAntennasForMap,
} from '../utils/geo';
import {
  BIT_B3,
  BIT_N28,
  BIT_N28_PLUS,
  BIT_N78,
  BIT_N78_PLUS_FILTER,
  classifyCommercialBandFromFrequencyRange,
  deriveBandasAndFrecuenciasFromConcesiones,
  hydrateAntennaRecordBands,
} from '../utils/rfBands';
import { EliminacionesView } from '../views/EliminacionesView';
import { MapaView } from '../views/MapaView';
import { NovedadesView } from '../views/NovedadesView';
import { WorkspaceProvider } from './WorkspaceProvider';
import { useWorkspace } from './useWorkspace';
import {
  ALL_RF_BAND_CODES,
  N78_PLUS_FILTER_BAND,
  applyN78PlusFilterBit,
  bandCodeToDomId,
  buildDerivedAntenasStructures,
  buildSelectedRfBandsMask,
  compareBandLabels,
  compareFrequencyRanges,
  computeAntennaRfBandMask,
  computeMapFilterFacetCounts,
  computeNextActiveOperators,
  filterAntenas,
  findAntennasByCode,
  fuseSameOperatorExactCoordsInDataset,
  fuseSameOperatorNearbyInDataset,
  fuseVodafoneAntennasInDataset,
  fuseXferaIntoOrangeInDataset,
  getAvailableBandsWithVirtualN78,
  getCanonicalSpanishProvince,
  getComunidadAutonomaByProvince,
  getN78PlusAntennaIds,
  getSharedMergedAndDerivedForBaseAndDelta,
  importAntenasJsonDataset,
  isXferaLegalEntity,
  matchesAntennaBandsFilter,
  matchesRfBandMask,
  matchesScopedAntennaBandsFilter,
  mergeLiveDeltaIntoAntenasDataset,
  normalizeAntennaBandsList,
  normalizeAntennaCodeInput,
  normalizeCommercialBandLabel,
  normalizeOperatorKeyInput,
  parseBandMhzSortValue,
  parseCustomAntenasJson,
  parseFrequencyRangeSortBounds,
  resolveAntennaRfBandCodes,
  useAntenasData,
  useFilteredAntenas,
  withN78PlusBandOption,
} from './useAntenasData';
import {
  matchUnicoDeclaredAntennasMasks,
  parseCustomUnico5gJson,
} from './useUnico5gData';
import {
  NOVEDADES_OPERATOR_ROW_COLORS,
  NOVEDADES_PAGE_SIZE_OPTIONS,
  NOVEDADES_SPANISH_COMUNIDADES,
  buildPaginationTokens,
  classifyFrequencyBandMhz,
  computeLatestScanNovedadesCounts,
  filterNovedades,
  formatScanDateTimeDmyHms,
  getNovedadAntennaGroupKey,
  getNovedadScanBatchKey,
  getNovedadesOperatorLabel,
  getNovedadesProvincesForComunidad,
  getOperatorRowBackground,
  importNovedadesJsonDataset,
  isLatestScanNovedad,
  isValidNovedadesPageSize,
  mergeLiveDeltaIntoNovedadesDataset,
  orderNovedadesGroupedByNewAntenna,
  paginateNovedades,
  parseCustomNovedadesJson,
  resolveNovedadComunidad,
  resolveNovedadProvince,
  splitFrequencyRangeLines,
  splitScanDateTimeLines,
} from './useNovedadesData';
import {
  MAX_BAND_RPS_OPTIONS,
  accumulateLiveDeltaChunks,
  clearStoredScanDispatchToken,
  computeInterpolatedScanMetrics,
  computeScanStatusRefetchInterval,
  fetchLiveScanStatus,
  formatScanPercentEs,
  getFullScanEstimateLabel,
  getStoredScanDispatchToken,
  isValidMaxBandRps,
  parseLiveScanDeltaChunk,
  parseScanStatusPayload,
  resetScanProgressInternalCacheForTests,
  setStoredScanDispatchToken,
  shouldAdoptCompletedOptimisticScan,
  shouldIgnoreScheduleWorkflowRun,
  triggerForcedAntennasScan,
  useScanProgress,
  type LiveScanMergedDelta,
  type MaxBandRpsOption,
} from './useScanProgress';

function createSampleCustomDataset(): AntenasDataset {
  return {
    updatedAt: '2026-11-15T04:00:00Z',
    sourceUrl: 'https://geoportal.minetur.gob.es/VCTEL/vcne.do',
    total: 3,
    crawlStats: {
      requestsCount: 2,
      durationSeconds: 2.4,
      gridBoxesVisited: 2,
      subdividedBoxes: 0,
      zoomParam: 7,
      delaySeconds: 1.0,
    },
    operators: {
      movistar: {
        key: 'movistar',
        name: 'Movistar (Telefónica)',
        count: 2,
        legalEntities: ['TELEFONICA MOVILES ESPAÑA, S.A.U.'],
      },
      orange: {
        key: 'orange',
        name: 'Orange (MasOrange)',
        count: 1,
        legalEntities: ['ORANGE ESPAGNE, S.A.U.'],
      },
      vodafone: {
        key: 'vodafone',
        name: 'Vodafone España',
        count: 0,
        legalEntities: [],
      },
      digi: {
        key: 'digi',
        name: 'DIGI Spain',
        count: 0,
        legalEntities: [],
      },
      otros: {
        key: 'otros',
        name: 'Otros Operadores',
        count: 0,
        legalEntities: [],
      },
    },
    provinces: [
      {
        provincia: 'MADRID',
        count: 2,
        byOperator: { movistar: 1, orange: 1 },
      },
      {
        provincia: 'ÁLAVA',
        count: 1,
        byOperator: { movistar: 1 },
      },
    ],
    antenas: [
      {
        id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001',
        gid: '2800001',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        lat: 40.4168,
        lon: -3.7038,
        dir: 'GRAN VIA 28',
        mun: 'MADRID',
        prov: 'MADRID',
      },
      {
        id: 'ORANGE ESPAGNE, S.A.U. - 2800002',
        gid: '2800002',
        op: 'orange',
        opRaw: 'ORANGE ESPAGNE, S.A.U.',
        lat: 40.48,
        lon: -3.36,
        dir: 'PLAZA CERVANTES 1',
        mun: 'ALCALÁ DE HENARES',
        prov: 'MADRID',
      },
      {
        id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 0100001',
        gid: '0100001',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        lat: 42.8467,
        lon: -2.6716,
        dir: 'CALLE DATO 5',
        mun: 'VITORIA-GASTEIZ',
        prov: 'ÁLAVA',
      },
    ],
  };
}

describe('normalizeSearchText y parseCoordinateInput', () => {
  it('elimina tildes y convierte a minúsculas', () => {
    expect(normalizeSearchText('Alcalá de Guadaíra (Málaga)')).toBe(
      'alcala de guadaira (malaga)',
    );
  });

  it('detecta coordenadas WGS84 válidas en distintos formatos', () => {
    expect(parseCoordinateInput('40.4168, -3.7038')).toEqual({
      lat: 40.4168,
      lon: -3.7038,
    });
    expect(parseCoordinateInput('28.1235 -15.4363')).toEqual({
      lat: 28.1235,
      lon: -15.4363,
    });
    expect(parseCoordinateInput('40,4168; -3,7038')).toEqual({
      lat: 40.4168,
      lon: -3.7038,
    });
  });

  it('rechaza búsquedas de texto o valores fuera de rango WGS84', () => {
    expect(parseCoordinateInput('Madrid Centro 28001')).toBeNull();
    expect(parseCoordinateInput('3600449')).toBeNull();
    expect(parseCoordinateInput('95.123, -3.7038')).toBeNull();
  });
});

describe('parseCustomAntenasJson e importAntenasJsonDataset', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('valida y devuelve intacto un dataset con el esquema JSON propio AntenasDataset', () => {
    const sample = createSampleCustomDataset();
    const parsed = parseCustomAntenasJson(sample);
    expect(parsed).toEqual(sample);
    expect(parsed.antenas).toHaveLength(3);
    expect(parsed.antenas[0].gid).toBe('2800001');
  });

  it('rechaza explícitamente una FeatureCollection GeoJSON exigiendo el JSON propio de Redes Moviles España', () => {
    const rawGeoJson = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [-3.7038, 40.4168] },
          properties: {
            Gis_ID: '2800001',
            Operador: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          },
        },
      ],
    };

    expect(() => parseCustomAntenasJson(rawGeoJson)).toThrow(
      /Formato GeoJSON.*JSON propio/i,
    );
  });

  it('rechaza entidades GeoJSON infiltradas dentro del array antenas', () => {
    const sample = createSampleCustomDataset();
    const corrupted = {
      ...sample,
      antenas: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [-3.7038, 40.4168] },
          properties: {},
        },
      ],
    };

    expect(() => parseCustomAntenasJson(corrupted)).toThrow(
      /GeoJSON.*JSON propio/i,
    );
  });

  it('importAntenasJsonDataset solicita data/antenas.json y rechaza respuestas GeoJSON', async () => {
    const sample = createSampleCustomDataset();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify(sample), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ type: 'FeatureCollection', features: [] }),
          { status: 200, headers: { 'Content-Type': 'application/geo+json' } },
        ),
      );

    const loaded = await importAntenasJsonDataset();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toMatch(/data\/antenas\.json$/);
    expect(loaded.total).toBe(3);

    await expect(importAntenasJsonDataset()).rejects.toThrow(
      /Formato GeoJSON.*JSON propio/i,
    );
  });
});

describe('buildDerivedAntenasStructures y exportación en JSON propio', () => {
  it('construye índices rápidos por provincia, municipio, operador y Gis_ID', () => {
    const sample = createSampleCustomDataset();

    const derived = buildDerivedAntenasStructures(sample);
    expect(derived.totalUniqueMunicipalities).toBe(3);
    expect(derived.operatorCounts.movistar).toBe(2);
    expect(derived.operatorCounts.orange).toBe(1);
    expect(derived.byGid.get('2800002')?.mun).toBe('ALCALÁ DE HENARES');
    expect(derived.provincesByAlpha[0].provincia).toBe('ÁLAVA');
    expect(derived.municipalitiesByProvince.get('MADRID')).toHaveLength(2);
    expect(derived.searchIndex[1]).toContain('alcala de henares');
  });

  it('genera payload de exportación en esquema JSON propio con y sin radarPoint', () => {
    const sample = createSampleCustomDataset();

    const withoutRadar = buildCustomJsonExportPayload(sample.antenas);
    expect(withoutRadar.source).toBe('Redes Moviles España');
    expect(withoutRadar.total).toBe(3);
    expect(withoutRadar.radarPoint).toBeUndefined();
    expect(withoutRadar.antenas[0].fichaMinetur).toContain('detalleEstacion.do');
    expect(withoutRadar.antenas[0].distanciaMetros).toBeUndefined();

    const withRadar = buildCustomJsonExportPayload(sample.antenas, {
      lat: 40.4168,
      lon: -3.7038,
      radiusKm: 5,
    });
    expect(withRadar.radarPoint).toEqual({
      lat: 40.4168,
      lon: -3.7038,
      radiusKm: 5,
    });
    expect(withRadar.antenas[0].distanciaMetros).toBe(0);
    expect(typeof withRadar.antenas[1].acimutGrados).toBe('number');
    expect(withRadar.antenas[1].rumboCardinal).toBeTruthy();
  });

  it('acepta mergedGids opcional en parseCustomAntenasJson y rechaza tipos inválidos', () => {
    const sample = createSampleCustomDataset();
    sample.antenas[0] = {
      ...sample.antenas[0],
      mergedGids: ['2800001', '02800001'],
    };

    const parsed = parseCustomAntenasJson(sample);
    expect(parsed.antenas[0].mergedGids).toEqual(['2800001', '02800001']);

    const invalid = {
      ...sample,
      antenas: [{ ...sample.antenas[0], mergedGids: [12345] }],
    };
    expect(() => parseCustomAntenasJson(invalid)).toThrow(/mergedGids/i);
  });

  it('fusiona antenas de Vodafone a < 35 m en 1 sola antena, actualiza estadísticas e indexa mergedGids', () => {
    const base = createSampleCustomDataset();
    // Añadimos 3 declaraciones duplicadas de Vodafone en Madrid a < 35 m (~0 m y ~27.8 m)
    // y una Movistar co-ubicada a ~2 m que debe mantenerse intacta.
    const unfusedDataset: AntenasDataset = {
      ...base,
      total: 6,
      operators: {
        ...base.operators,
        vodafone: {
          key: 'vodafone',
          name: 'Vodafone España',
          count: 3,
          legalEntities: ['VODAFONE ESPAÑA, S.A.', 'VODAFONE ESPAÑA, S.A.U.'],
        },
      },
      provinces: [
        {
          provincia: 'MADRID',
          count: 5,
          byOperator: { movistar: 1, orange: 1, vodafone: 3 },
        },
        {
          provincia: 'ÁLAVA',
          count: 1,
          byOperator: { movistar: 1 },
        },
      ],
      antenas: [
        ...base.antenas,
        {
          id: 'VODAFONE ESPAÑA, S.A. - 00144693',
          gid: '00144693',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.',
          lat: 40.416802,
          lon: -3.703802,
          dir: 'GRAN VIA 28',
          mun: 'MADRID',
          prov: 'MADRID',
        },
        {
          id: 'VODAFONE ESPAÑA, S.A. - 0144693',
          gid: '0144693',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.',
          lat: 40.417052, // ~27.8 m (< 35 m)
          lon: -3.703802,
          dir: 'GRAN VIA 28',
          mun: 'MADRID',
          prov: 'MADRID',
        },
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - 144693',
          gid: '144693',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 40.416802,
          lon: -3.703802,
          dir: '',
          mun: 'MADRID',
          prov: 'MADRID',
        },
      ],
    };

    const derived = buildDerivedAntenasStructures(unfusedDataset);

    // 3 Vodafone fusionadas en 1 sola antena -> total = 3 (base) + 1 (Vodafone) = 4
    expect(derived.dataset.total).toBe(4);
    expect(derived.dataset.antenas).toHaveLength(4);
    expect(derived.operatorCounts.vodafone).toBe(1);
    expect(derived.operatorCounts.movistar).toBe(2);
    expect(derived.operatorCounts.orange).toBe(1);
    expect(derived.dataset.operators.vodafone.count).toBe(1);
    expect(derived.dataset.crawlStats.vodafoneFusedDuplicates).toBe(2);

    const madridSummary = derived.provincesByCount.find(
      (p) => p.provincia === 'MADRID',
    );
    expect(madridSummary?.count).toBe(3);
    expect(madridSummary?.byOperator.vodafone).toBe(1);
    expect(madridSummary?.byOperator.movistar).toBe(1);
    expect(madridSummary?.byOperator.orange).toBe(1);

    // Búsqueda O(1) en byGid y searchIndex por cualquiera de los GIDs integrados
    const canonicalVoda = derived.byGid.get('144693');
    expect(canonicalVoda).toBeDefined();
    expect(canonicalVoda?.gid).toBe('144693');
    expect(canonicalVoda?.dir).toBe('GRAN VIA 28');
    expect(canonicalVoda?.mergedGids).toEqual(['144693', '0144693', '00144693']);
    expect(derived.byGid.get('0144693')).toBe(canonicalVoda);
    expect(derived.byGid.get('00144693')).toBe(canonicalVoda);

    const vodaIdx = derived.dataset.antenas.findIndex(
      (a) => a.op === 'vodafone',
    );
    expect(derived.searchIndex[vodaIdx]).toContain('144693');
    expect(derived.searchIndex[vodaIdx]).toContain('0144693');
    expect(derived.searchIndex[vodaIdx]).toContain('00144693');

    // Idempotencia: un dataset ya fusionado no realiza fusiones adicionales
    const secondPass = fuseVodafoneAntennasInDataset(derived.dataset);
    expect(secondPass).toBe(derived.dataset);
  });

  it('mantiene separadas antenas de Vodafone situadas a >= 35 m', () => {
    const base = createSampleCustomDataset();
    const separateVodafone: AntenasDataset = {
      ...base,
      total: 5,
      antenas: [
        ...base.antenas,
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - 281001',
          gid: '281001',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 40.4168,
          lon: -3.7038,
          dir: 'SOL 1',
          mun: 'MADRID',
          prov: 'MADRID',
        },
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - 281002',
          gid: '281002',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 40.417145, // ~38.4 m (>= 35 m)
          lon: -3.7038,
          dir: 'SOL 3',
          mun: 'MADRID',
          prov: 'MADRID',
        },
      ],
    };

    const derived = buildDerivedAntenasStructures(separateVodafone);
    expect(derived.operatorCounts.vodafone).toBe(2);
    expect(derived.dataset.antenas).toHaveLength(5);
  });

  it('fusiona antenas de Telefónica (movistar) en la misma coordenada exacta (0 m) y nunca las fusiona cuando distan > 0 m (ej. 20 m)', () => {
    const base = createSampleCustomDataset();
    const telefonicaCloseDataset: AntenasDataset = {
      ...base,
      total: 7,
      operators: {
        ...base.operators,
        movistar: {
          ...base.operators.movistar,
          count: 4,
        },
        vodafone: {
          ...base.operators.vodafone,
          count: 2,
          legalEntities: ['VODAFONE ESPAÑA, S.A.U.'],
        },
      },
      provinces: [
        {
          provincia: 'MADRID',
          count: 6,
          byOperator: { movistar: 3, orange: 1, vodafone: 2 },
        },
        {
          provincia: 'ÁLAVA',
          count: 1,
          byOperator: { movistar: 1 },
        },
      ],
      antenas: [
        ...base.antenas,
        // Segunda antena de Telefónica en la misma coordenada exacta de 2800001 (40.4168, -3.7038) -> SÍ se fusiona
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800098',
          gid: '2800098',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 40.4168,
          lon: -3.7038,
          dir: 'GRAN VIA 28 BIS',
          mun: 'MADRID',
          prov: 'MADRID',
        },
        // Tercera antena de Telefónica a ~20 m (< 35 m, distinta coordenada) de 2800001 -> NO se fusiona
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800099',
          gid: '2800099',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 40.41698, // ~20.0 m
          lon: -3.7038,
          dir: 'GRAN VIA 30',
          mun: 'MADRID',
          prov: 'MADRID',
        },
        // Par de Vodafone a ~22 m (< 35 m) para forzar reconstrucción de conteos
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - 285001',
          gid: '285001',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 40.4168,
          lon: -3.7038,
          dir: 'GRAN VIA 28',
          mun: 'MADRID',
          prov: 'MADRID',
        },
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - 0285001',
          gid: '0285001',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 40.417, // ~22.2 m
          lon: -3.7038,
          dir: 'GRAN VIA 28',
          mun: 'MADRID',
          prov: 'MADRID',
        },
      ],
    };

    // El pase exclusivo de Vodafone solo fusiona Vodafone (< 35 m)
    const fusedOnly = fuseVodafoneAntennasInDataset(telefonicaCloseDataset);
    expect(fusedOnly.operators.movistar.count).toBe(4);
    expect(fusedOnly.operators.vodafone.count).toBe(1);
    expect(fusedOnly.total).toBe(6);

    // El pipeline completo fusiona también Telefónica en la misma coordenada exacta (2800001 + 2800098),
    // manteniendo estrictamente separada 2800099 (~20 m)
    const derived = buildDerivedAntenasStructures(telefonicaCloseDataset);
    expect(derived.operatorCounts.movistar).toBe(3);
    expect(derived.operatorCounts.vodafone).toBe(1);
    expect(derived.dataset.crawlStats.exactCoordFusedDuplicates).toBe(1);
    expect(derived.dataset.antenas.filter((a) => a.op === 'movistar')).toHaveLength(3);
    expect(derived.byGid.get('2800001')).toBe(derived.byGid.get('2800098'));
    expect(derived.byGid.get('2800001')?.mergedGids).toEqual(['2800001', '2800098']);
    expect(derived.byGid.get('2800001')).not.toBe(derived.byGid.get('2800099'));
    expect(derived.byGid.get('2800099')?.mergedGids).toBeUndefined();
    const madrid = derived.provincesByCount.find((p) => p.provincia === 'MADRID');
    expect(madrid?.byOperator.movistar).toBe(2);
    expect(madrid?.byOperator.vodafone).toBe(1);
  });
});

describe('bandas y frecuencias (MHz): validación, unión Vodafone < 35 m, filtrado y exportación', () => {
  it('valida bandas y frecuencias opcionales en parseCustomAntenasJson y rechaza valores inválidos', () => {
    const sample = createSampleCustomDataset();
    sample.antenas[0] = {
      ...sample.antenas[0],
      bandas: ['800 MHz', '1800 MHz', '3500 MHz'],
      frecuencias: [
        '801.00 - 811.00',
        '1825.00 - 1845.00',
        '3600.00 - 3700.00',
      ],
    };
    sample.antenas[1] = {
      ...sample.antenas[1],
      bandas: [],
      frecuencias: [],
    };
    // sample.antenas[2] mantiene bandas/frecuencias undefined (pendiente incremental)

    const parsed = parseCustomAntenasJson(sample);
    expect(parsed.antenas[0].bandas).toEqual([
      '800 MHz',
      '1800 MHz',
      '3500 MHz',
    ]);
    expect(parsed.antenas[1].bandas).toEqual([]);
    expect(parsed.antenas[2].bandas).toBeUndefined();

    expect(() =>
      parseCustomAntenasJson({
        ...sample,
        antenas: [{ ...sample.antenas[0], bandas: [3500] }],
      }),
    ).toThrow(/bandas/i);

    expect(() =>
      parseCustomAntenasJson({
        ...sample,
        antenas: [{ ...sample.antenas[0], frecuencias: ['935.10 - 949.90', null] }],
      }),
    ).toThrow(/frecuencias/i);
  });

  it('realiza la unión ordenada sin duplicados de bandas y frecuencias al fusionar Vodafone < 35 m', () => {
    const base = createSampleCustomDataset();
    const datasetWithBands: AntenasDataset = {
      ...base,
      total: 5,
      antenas: [
        {
          ...base.antenas[0],
          bandas: ['900 MHz', '3500 MHz'],
          frecuencias: ['935.10 - 949.90', '3600.00 - 3700.00'],
        },
        {
          ...base.antenas[1],
          bandas: [],
          frecuencias: [],
        },
        // base.antenas[2] sin bandas (undefined)
        base.antenas[2],
        // 2 registros de Vodafone a ~18 m (< 35 m) con bandas solapadas y desordenadas
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - 289001',
          gid: '289001',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 40.4168,
          lon: -3.7038,
          dir: 'GRAN VIA 28',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['2100 MHz', '800 MHz'],
          frecuencias: ['2155.00 - 2170.00', '791.00 - 801.00'],
        },
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - 0289001',
          gid: '0289001',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 40.41696, // ~17.8 m
          lon: -3.7038,
          dir: 'GRAN VIA 28',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['3500 MHz', '700 MHz', '800 MHz'],
          frecuencias: [
            '3400.00 - 3490.00',
            '791.00 - 801.00',
            '758.00 - 768.00',
          ],
        },
      ],
    };

    const derived = buildDerivedAntenasStructures(datasetWithBands);
    const fusedVoda = derived.byGid.get('289001');
    expect(fusedVoda).toBeDefined();
    expect(fusedVoda?.bandas).toEqual([
      '700 MHz',
      '800 MHz',
      '2100 MHz',
      '3500 MHz',
    ]);
    expect(fusedVoda?.frecuencias).toEqual([
      '758.00 - 768.00',
      '791.00 - 801.00',
      '2155.00 - 2170.00',
      '3400.00 - 3490.00',
    ]);

    // 3 de las 4 antenas resultantes tienen Array.isArray(ant.bandas) (incluyendo [])
    expect(derived.bandsPopulatedCount).toBe(3);

    // availableBands expone las 11 categorías canónicas de banda RF ordenadas ascendentemente
    expect(derived.availableBands).toEqual([
      { band: 'N28', count: 1 },
      { band: 'N28+', count: 0 },
      { band: 'B20', count: 1 },
      { band: 'G9', count: 1 },
      { band: 'B3', count: 0 },
      { band: 'B1', count: 1 },
      { band: 'B38', count: 0 },
      { band: 'B7', count: 0 },
      { band: 'B7+', count: 0 },
      { band: 'N78', count: 2 },
      { band: 'N258', count: 0 },
    ]);

    // Búsqueda textual instantánea por banda o rango exacto en MHz
    expect(
      filterAntenas({
        derived,
        searchQuery: '935.10',
        selectedProvince: '',
        selectedMunicipality: '',
        activeOperators: [...OPERATOR_ORDER],
      }).map((a) => a.gid),
    ).toEqual(['2800001']);

    expect(
      filterAntenas({
        derived,
        searchQuery: '700 MHz',
        selectedProvince: '',
        selectedMunicipality: '',
        activeOperators: [...OPERATOR_ORDER],
      }).map((a) => a.gid),
    ).toEqual(['289001']);

    // Filtrado dedicado por selectedBand (y a través del hook useFilteredAntenas)
    expect(
      filterAntenas({
        derived,
        searchQuery: '',
        selectedProvince: '',
        selectedMunicipality: '',
        activeOperators: [...OPERATOR_ORDER],
        selectedBand: '3500 MHz',
      }).map((a) => a.gid),
    ).toEqual(['2800001', '289001']);

    function HookProbe({ band }: { band: string }) {
      const items = useFilteredAntenas({
        derived,
        searchQuery: '',
        selectedProvince: '',
        selectedMunicipality: '',
        activeOperators: [...OPERATOR_ORDER],
        selectedBand: band,
      });
      return createElement('span', null, items.map((i) => i.gid).join(','));
    }

    expect(
      renderToStaticMarkup(createElement(HookProbe, { band: '2100 MHz' })),
    ).toBe('<span>289001</span>');
  });

  it('incluye bandas y frecuencias en exportaciones JSON, CSV y GeoJSON', () => {
    const sample = createSampleCustomDataset();
    sample.antenas[0] = {
      ...sample.antenas[0],
      bandas: ['700 MHz', '3500 MHz'],
      frecuencias: ['758.00 - 768.00', '3600.00 - 3700.00'],
    };

    const jsonExport = buildCustomJsonExportPayload(sample.antenas);
    expect(jsonExport.antenas[0].bandas).toEqual(['700 MHz', '3500 MHz']);
    expect(jsonExport.antenas[0].frecuencias).toEqual([
      '758.00 - 768.00',
      '3600.00 - 3700.00',
    ]);
    expect(jsonExport.antenas[1].bandas).toEqual([]);
    expect(jsonExport.antenas[1].frecuencias).toEqual([]);

    const csv = buildCsvExportContent(sample.antenas);
    const csvLines = csv.split('\n');
    expect(csvLines[0]).toContain('Bandas_MHz,Frecuencias_MHz');
    expect(csvLines[1]).toContain('"700 MHz; 3500 MHz"');
    expect(csvLines[1]).toContain('"758.00 - 768.00; 3600.00 - 3700.00"');

    const geojson = buildGeoJsonExportCollection(sample.antenas);
    expect(geojson.features[0]?.properties?.bandas).toEqual([
      '700 MHz',
      '3500 MHz',
    ]);
    expect(geojson.features[0]?.properties?.frecuencias).toEqual([
      '758.00 - 768.00',
      '3600.00 - 3700.00',
    ]);
  });
});

describe('concesiones, bandsScannedAt e índice exacto byId', () => {
  it('valida concesiones y bandsScannedAt opcionales en parseCustomAntenasJson y rechaza formatos inválidos', () => {
    const sample = createSampleCustomDataset();
    sample.antenas[0] = {
      ...sample.antenas[0],
      concesiones: [
        { ref: 'M M -2205199', freq: '3460.00 - 3600.00' },
        { ref: 'M M -1100234', freq: '935.10 - 949.90' },
      ],
      bandsScannedAt: '2026-11-15T17:04:27Z',
    };

    const parsed = parseCustomAntenasJson(sample);
    expect(parsed.antenas[0].concesiones).toEqual([
      { ref: 'M M -2205199', freq: '3460.00 - 3600.00' },
      { ref: 'M M -1100234', freq: '935.10 - 949.90' },
    ]);
    expect(parsed.antenas[0].bandsScannedAt).toBe('2026-11-15T17:04:27Z');

    expect(() =>
      parseCustomAntenasJson({
        ...sample,
        antenas: [
          { ...sample.antenas[0], concesiones: [{ ref: 123, freq: '800' }] },
        ],
      }),
    ).toThrow(/concesiones/i);

    expect(() =>
      parseCustomAntenasJson({
        ...sample,
        antenas: [{ ...sample.antenas[0], bandsScannedAt: 1700000000 }],
      }),
    ).toThrow(/bandsScannedAt/i);
  });

  it('une concesiones sin duplicados (ref|freq), conserva el último bandsScannedAt en Vodafone < 35 m y expone byId O(1)', () => {
    const base = createSampleCustomDataset();
    const sharedTowerDataset: AntenasDataset = {
      ...base,
      total: 6,
      antenas: [
        ...base.antenas,
        // Dos operadores distintos que comparten código numérico Gis_ID en emplazamiento compartido
        {
          id: 'DIGI SPAIN TELECOM, S.L.U. - 2800001',
          gid: '2800001',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          lat: 40.416805,
          lon: -3.703805,
          dir: 'GRAN VIA 28',
          mun: 'MADRID',
          prov: 'MADRID',
          concesiones: [{ ref: 'DG-9901', freq: '3400.00 - 3420.00' }],
          bandsScannedAt: '2026-11-15T17:05:10Z',
        },
        // Dos Vodafone a ~15 m (< 35 m) con concesiones solapadas y distintas marcas bandsScannedAt
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - 287700',
          gid: '287700',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 40.42,
          lon: -3.71,
          dir: 'PRINCESA 10',
          mun: 'MADRID',
          prov: 'MADRID',
          concesiones: [
            { ref: 'VF-3500-A', freq: '3710.00 - 3800.00' },
            { ref: 'VF-800-A', freq: '791.00 - 801.00' },
          ],
          bandsScannedAt: '2026-11-14T17:00:05Z',
        },
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - 0287700',
          gid: '0287700',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 40.42012, // ~13.3 m
          lon: -3.71,
          dir: 'PRINCESA 10',
          mun: 'MADRID',
          prov: 'MADRID',
          concesiones: [
            { ref: 'VF-800-A', freq: '791.00 - 801.00' },
            { ref: 'VF-700-B', freq: '758.00 - 768.00' },
          ],
          bandsScannedAt: '2026-11-15T17:04:59Z',
        },
      ],
    };

    const derived = buildDerivedAntenasStructures(sharedTowerDataset);

    // O(1) byId distingue con precisión operadores con idéntico Gis_ID ("2800001")
    const movistarShared = derived.byId.get(
      'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001',
    );
    const digiShared = derived.byId.get(
      'DIGI SPAIN TELECOM, S.L.U. - 2800001',
    );
    expect(movistarShared?.op).toBe('movistar');
    expect(digiShared?.op).toBe('digi');
    expect(movistarShared).not.toBe(digiShared);

    // Unión ordenada y deduplicada de concesiones + último bandsScannedAt en Vodafone < 35 m
    const fusedVoda = derived.byGid.get('287700');
    expect(fusedVoda?.concesiones).toEqual([
      { ref: 'VF-700-B', freq: '758.00 - 768.00' },
      { ref: 'VF-800-A', freq: '791.00 - 801.00' },
      { ref: 'VF-3500-A', freq: '3710.00 - 3800.00' },
    ]);
    expect(fusedVoda?.bandsScannedAt).toBe('2026-11-15T17:04:59Z');

    // Búsqueda por código de concesión en el buscador del mapa
    expect(
      filterAntenas({
        derived,
        searchQuery: 'DG-9901',
        selectedProvince: '',
        selectedMunicipality: '',
        activeOperators: [...OPERATOR_ORDER],
      }).map((a) => a.id),
    ).toEqual(['DIGI SPAIN TELECOM, S.L.U. - 2800001']);
  });
});

describe('Novedades: parseCustomNovedadesJson, formatScanDateTimeDmyHms, filtrado y tabla única', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function createSampleNovedadesDataset(): NovedadesDataset {
    return {
      updatedAt: '2026-11-15T17:04:27Z',
      scanId: 'daily-2026-11-15',
      previousScanAt: '2026-11-14T17:01:12Z',
      isBaselineScan: false,
      total: 2,
      antenasNuevas: 1,
      frecuenciasNuevas: 1,
      novedades: [
        {
          id: 'antena::DIGI SPAIN TELECOM, S.L.U. - 2809991',
          tipo: 'antena',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          codigo: '2809991',
          antennaId: 'DIGI SPAIN TELECOM, S.L.U. - 2809991',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'ALCALÁ DE HENARES',
          prov: 'MADRID',
          scannedAt: '2026-11-15T17:04:11Z',
          fecha: '15/11/2026 18:04:11',
        },
        {
          id: 'freq::TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001::M M -2205199::3460.00 - 3600.00 MHz',
          tipo: 'frecuencia',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          codigo: '2800001',
          antennaId: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001',
          codigoBanda: 'M M -2205199',
          frecuencia: '3460.00 - 3600.00 MHz',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scannedAt: '2026-11-15T17:04:27Z',
          fecha: '15/11/2026 18:04:27',
        },
      ],
    };
  }

  it('formatea fechas exactas en DD/MM/YYYY HH:MM:SS (Europe/Madrid) en invierno CET, verano CEST y medianoche', () => {
    // Respeta directamente preformattedFecha si ya cumple DD/MM/YYYY HH:MM:SS
    expect(
      formatScanDateTimeDmyHms(
        '2026-11-15T17:04:27Z',
        '15/11/2026 18:04:27',
      ),
    ).toBe('15/11/2026 18:04:27');

    // Invierno CET (UTC+1)
    expect(formatScanDateTimeDmyHms('2026-11-15T17:04:27Z')).toBe(
      '15/11/2026 18:04:27',
    );

    // Verano CEST (UTC+2)
    expect(formatScanDateTimeDmyHms('2026-07-15T16:04:05Z')).toBe(
      '15/07/2026 18:04:05',
    );

    // Medianoche en Madrid (00:05:09, nunca 24:05:09)
    expect(formatScanDateTimeDmyHms('2026-11-15T23:05:09Z')).toBe(
      '16/11/2026 00:05:09',
    );
  });

  it('valida el esquema NovedadesDataset (incluyendo escaneo baseline) y rechaza GeoJSON', async () => {
    const baseline: NovedadesDataset = {
      updatedAt: '2026-11-15T22:25:00Z',
      scanId: 'baseline-init',
      previousScanAt: null,
      isBaselineScan: true,
      total: 0,
      antenasNuevas: 0,
      frecuenciasNuevas: 0,
      novedades: [],
    };
    expect(parseCustomNovedadesJson(baseline)).toEqual(baseline);

    const sample = createSampleNovedadesDataset();
    expect(parseCustomNovedadesJson(sample)).toEqual(sample);

    expect(() =>
      parseCustomNovedadesJson({ type: 'FeatureCollection', features: [] }),
    ).toThrow(/GeoJSON/i);

    expect(() =>
      parseCustomNovedadesJson({
        ...sample,
        novedades: [{ ...sample.novedades[0], tipo: 'desconocido' }],
      }),
    ).toThrow(/NovedadRecord/i);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(sample), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const loaded = await importNovedadesJsonDataset();
    expect(String(fetchSpy.mock.calls[0]?.[0])).toMatch(
      /data\/novedades\.json$/,
    );
    expect(loaded.total).toBe(2);
  });

  it('calcula el color de fondo de cada fila en la tabla de Novedades según la operadora', () => {
    expect(NOVEDADES_OPERATOR_ROW_COLORS.orange.toLowerCase()).toBe('#f28430');
    expect(NOVEDADES_OPERATOR_ROW_COLORS.vodafone.toLowerCase()).toBe(
      '#ff5959',
    );
    expect(getOperatorRowBackground('movistar')).toBe(
      'rgba(83, 122, 162, 0.5)',
    );
    expect(getOperatorRowBackground('orange')).toBe(
      'rgba(242, 132, 48, 0.5)',
    );
    expect(getOperatorRowBackground('vodafone')).toBe(
      'rgba(255, 89, 89, 0.5)',
    );
    expect(getOperatorRowBackground('digi')).toBe(
      'rgba(129, 105, 171, 0.5)',
    );
    expect(getOperatorRowBackground('otros')).toBe(
      'rgba(113, 125, 142, 0.5)',
    );

    const hexSaturation = (hex: string): number => {
      const clean = hex.replace(/^#/, '');
      const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
      const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
      const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      if (max === min) return 0;
      const l = (max + min) / 2;
      const d = max - min;
      return l > 0.5 ? d / (2 - max - min) : d / (max + min);
    };

    for (const op of ['movistar', 'digi'] as const) {
      const rowSat = hexSaturation(NOVEDADES_OPERATOR_ROW_COLORS[op]);
      const brandSat = hexSaturation(OPERATOR_META[op].color);
      expect(rowSat).toBeLessThan(brandSat * 0.55);
      expect(rowSat).toBeLessThanOrEqual(0.4);
    }
  });

  it('filtra novedades por tipo, operadora, banda, ubicación, fecha y búsqueda instantánea sin tildes', () => {
    const { novedades } = createSampleNovedadesDataset();

    expect(classifyFrequencyBandMhz('3460.00 - 3600.00 MHz')).toBe('3500 MHz');
    expect(classifyFrequencyBandMhz('935.10 - 949.90 MHz')).toBe('900 MHz');
    expect(classifyFrequencyBandMhz('758.00 - 768.00 MHz')).toBe('700 MHz');

    expect(
      filterNovedades({
        novedades,
        tipoFilter: 'antena',
        operatorFilter: 'all',
        searchQuery: '',
      }).map((r) => r.codigo),
    ).toEqual(['2809991']);

    expect(
      filterNovedades({
        novedades,
        tipoFilter: 'all',
        operatorFilter: 'digi',
        searchQuery: '',
      }).map((r) => r.codigo),
    ).toEqual(['2809991']);

    expect(
      filterNovedades({
        novedades,
        tipoFilter: 'all',
        operatorFilter: 'movistar',
        searchQuery: '2205199',
      }).map((r) => r.codigo),
    ).toEqual(['2800001']);

    expect(
      filterNovedades({
        novedades,
        tipoFilter: 'all',
        operatorFilter: 'all',
        bandFilter: '3500 MHz',
        searchQuery: '',
      }).map((r) => r.codigo),
    ).toEqual(['2800001']);

    expect(
      filterNovedades({
        novedades,
        tipoFilter: 'all',
        operatorFilter: 'all',
        locationFilter: 'ALCALÁ DE HENARES',
        searchQuery: '',
      }).map((r) => r.codigo),
    ).toEqual(['2809991']);

    expect(
      filterNovedades({
        novedades,
        tipoFilter: 'all',
        operatorFilter: 'all',
        dateFilter: '15/11/2026',
        searchQuery: '',
      }).map((r) => r.codigo),
    ).toEqual(['2809991', '2800001']);

    expect(
      filterNovedades({
        novedades,
        tipoFilter: 'all',
        operatorFilter: 'all',
        searchQuery: 'alcala de henares',
      }).map((r) => r.codigo),
    ).toEqual(['2809991']);

    expect(
      filterNovedades({
        novedades,
        tipoFilter: 'frecuencia',
        operatorFilter: 'all',
        searchQuery: '3460.00 - 3600.00 MHz',
      }).map((r) => r.codigo),
    ).toEqual(['2800001']);
  });

  it('renderiza 1 única tabla #novedades-table con las 6 columnas, filtros (incluida Operadora) y fondo 50% transparente por operadora', async () => {
    async function renderNovedadesWithDataset(
      dataset: NovedadesDataset,
      scanStatus: ScanStatusPayload | null = null,
    ) {
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      queryClient.setQueryData(['novedades-dataset'], dataset);
      queryClient.setQueryData(['antenas-dataset'], createSampleCustomDataset());
      queryClient.setQueryData(['scan-status'], scanStatus);

      const testRoot = createRootRoute({ component: Outlet });
      const testMap = createRoute({
        getParentRoute: () => testRoot,
        path: '/',
        component: () => createElement('div', null, 'Mapa'),
      });
      const testNov = createRoute({
        getParentRoute: () => testRoot,
        path: '/novedades',
        component: NovedadesView,
      });
      const testRouter = createRouter({
        routeTree: testRoot.addChildren([testMap, testNov]),
        history: createMemoryHistory({ initialEntries: ['/novedades'] }),
      });
      await testRouter.load();

      return renderToStaticMarkup(
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(RouterProvider, { router: testRouter }),
        ),
      );
    }

    const baselineHtml = await renderNovedadesWithDataset({
      updatedAt: '2026-11-15T22:25:00Z',
      scanId: 'baseline-init',
      previousScanAt: null,
      isBaselineScan: true,
      total: 0,
      antenasNuevas: 0,
      frecuenciasNuevas: 0,
      novedades: [],
    });

    expect(baselineHtml.match(/<table\b/g)).toHaveLength(1);
    const baselineHeaders = Array.from(
      baselineHtml.matchAll(/<th\b[^>]*>(.*?)<\/th>/g),
      (m) => m[1],
    );
    expect(baselineHeaders).toEqual([
      'Novedad',
      'Código',
      'Código Banda',
      'Frecuencia',
      'Ubicación',
      'Fecha',
    ]);
    // "Total novedades" ha sido sustituido por #novedades-scan-monitor,
    // mientras que "Antenas nuevas" y "Frecuencias nuevas" se conservan intactas:
    expect(baselineHtml).not.toContain('Total novedades');
    expect(baselineHtml).toContain('id="novedades-scan-monitor"');
    expect(baselineHtml).toContain('Escaneo en vivo');
    expect(baselineHtml).toContain(
      '<span class="metric-label">Antenas nuevas</span>',
    );
    expect(baselineHtml).toContain(
      '<span class="metric-label">Frecuencias nuevas</span>',
    );
    expect(baselineHtml).not.toContain('id="novedades-operator-filter"');
    expect(baselineHtml).not.toContain('id="novedades-location-filter"');
    expect(baselineHtml).toContain('id="novedades-op-chip-digi"');
    expect(baselineHtml).toContain('id="novedades-band-filter"');
    expect(baselineHtml).toContain('id="novedades-date-filter"');
    expect(baselineHtml).toContain('id="novedades-ccaa-filter"');
    expect(baselineHtml).toContain('id="novedades-province-filter"');
    expect(baselineHtml).toContain('00:05 h');

    const populatedHtml = await renderNovedadesWithDataset(
      createSampleNovedadesDataset(),
    );
    expect(populatedHtml.match(/<table\b/g)).toHaveLength(1);
    expect(populatedHtml).toContain('rgba(129, 105, 171, 0.5)');
    expect(populatedHtml).toContain('rgba(83, 122, 162, 0.5)');
    expect(populatedHtml).not.toContain('rgba(124, 58, 237, 0.5)');
    expect(populatedHtml).not.toContain('rgba(0, 102, 204, 0.5)');
    expect(populatedHtml).toContain('id="novedades-date-filter"');
    expect(populatedHtml).toContain('<span>Antena</span>');
    expect(populatedHtml).toContain(
      '<span class="novedades-operator-name">DIGI</span>',
    );
    expect(populatedHtml).toContain('<span>Frecuencia</span>');
    expect(populatedHtml).toContain(
      '<span class="novedades-operator-name">Telefonica</span>',
    );
    expect(populatedHtml).not.toContain('novedades-row-op-dot');
    expect(populatedHtml).toContain('2809991');
    expect(populatedHtml).toContain('M M -2205199');
    expect(populatedHtml).toContain('3460.00 - 3600.00 MHz');
    expect(populatedHtml).toContain('ALCALÁ DE HENARES');
    expect(populatedHtml).toContain('15/11/2026 18:04:27');
    expect(populatedHtml).toMatch(/href="\/\?gid=.*2800001.*id=TELEFONICA/);

    // Escaneo forzado activo (workflow_dispatch) mostrando porcentaje en vivo
    const nowIso = new Date().toISOString();
    const forcedScanHtml = await renderNovedadesWithDataset(
      createSampleNovedadesDataset(),
      {
        schemaVersion: 1,
        state: 'running',
        scanId: 'forced-run-1',
        trigger: 'workflow_dispatch',
        recordNovedades: false,
        part: '2/4',
        phase: 'frecuencias',
        startedAt: nowIso,
        updatedAt: nowIso,
        censusBoxesVisited: 239,
        estimatedCensusBoxes: 239,
        discoveredAntennas: 62230,
        scannedAntennas: 21631,
        totalAntennas: 62230,
        percent: 34.76,
      },
    );
    expect(forcedScanHtml).not.toContain('Total novedades');
    expect(forcedScanHtml).toContain('Forzado');
    expect(forcedScanHtml).toMatch(/34,76\s*%/);
    expect(forcedScanHtml).toContain('Parte 2/4');
    expect(forcedScanHtml).toContain(
      '<span class="metric-label">Antenas nuevas</span>',
    );
    expect(forcedScanHtml).toContain(
      '<span class="metric-label">Frecuencias nuevas</span>',
    );

    // Escaneo diario 00:05 activo (schedule) mostrando porcentaje en vivo
    const dailyScanHtml = await renderNovedadesWithDataset(
      createSampleNovedadesDataset(),
      {
        schemaVersion: 1,
        state: 'running',
        scanId: 'daily-run-2',
        trigger: 'schedule',
        recordNovedades: true,
        part: '3/4',
        phase: 'frecuencias',
        startedAt: nowIso,
        updatedAt: nowIso,
        censusBoxesVisited: 239,
        estimatedCensusBoxes: 239,
        discoveredAntennas: 62230,
        scannedAntennas: 42391,
        totalAntennas: 62230,
        percent: 68.12,
      },
    );
    expect(dailyScanHtml).toContain('Diario · 00:05');
    expect(dailyScanHtml).toMatch(/68,12\s*%/);
    expect(dailyScanHtml).toContain('Parte 3/4');

    // Controles de paginación: selector exacto 10, 25, 50 y 100 + selector de página concreta
    expect(baselineHtml).toContain('id="novedades-pagination-bar"');
    const pageSizeSelectMatch = baselineHtml.match(
      /<select[^>]*id="novedades-page-size-select"[^>]*>([\s\S]*?)<\/select>/,
    );
    expect(pageSizeSelectMatch).not.toBeNull();
    const pageSizeOptions = Array.from(
      (pageSizeSelectMatch?.[1] ?? '').matchAll(
        /<option[^>]*value="(\d+)"[^>]*>(\d+)<\/option>/g,
      ),
      (m) => Number(m[1]),
    );
    expect(pageSizeOptions).toEqual([10, 25, 50, 100]);
    expect(baselineHtml).toContain('id="novedades-page-input"');
    expect(baselineHtml).toContain('id="novedades-page-jump-btn"');

    // Dataset multipágina (65 filas -> 3 páginas con el tamaño por defecto de 25 filas/página)
    const baseSample = createSampleNovedadesDataset();
    const sixtyFiveRows = Array.from({ length: 65 }, (_, idx) => {
      const code = String(2810000 + idx);
      return {
        ...baseSample.novedades[idx % 2],
        id: `nov-row-${idx + 1}`,
        codigo: code,
        antennaId: `DIGI SPAIN TELECOM, S.L.U. - ${code}`,
      };
    });
    const multiPageHtml = await renderNovedadesWithDataset({
      ...baseSample,
      total: 65,
      antenasNuevas: 33,
      frecuenciasNuevas: 32,
      novedades: sixtyFiveRows,
    });
    expect(multiPageHtml.match(/class="novedades-row"/g)).toHaveLength(25);
    expect(multiPageHtml).toContain('1–25');
    expect(multiPageHtml).toContain('aria-label="Ir a la página 1"');
    expect(multiPageHtml).toContain('aria-label="Ir a la página 2"');
    expect(multiPageHtml).toContain('aria-label="Ir a la página 3"');
    expect(multiPageHtml).toContain('aria-current="page"');
    expect(multiPageHtml).toContain(
      'aria-label="Seleccionar página concreta (1 a 3)"',
    );
  });

  it('pagina correctamente con opciones 10, 25, 50 y 100 filas y construye numeración de páginas concretas', () => {
    expect(NOVEDADES_PAGE_SIZE_OPTIONS).toEqual([10, 25, 50, 100]);
    expect(isValidNovedadesPageSize(10)).toBe(true);
    expect(isValidNovedadesPageSize(25)).toBe(true);
    expect(isValidNovedadesPageSize(50)).toBe(true);
    expect(isValidNovedadesPageSize(100)).toBe(true);
    expect(isValidNovedadesPageSize(20)).toBe(false);
    expect(isValidNovedadesPageSize(300)).toBe(false);

    // Dataset vacío (0 filas)
    const emptySlice = paginateNovedades([], 1, 25);
    expect(emptySlice).toEqual({
      items: [],
      currentPage: 1,
      pageSize: 25,
      totalItems: 0,
      totalPages: 1,
      startRow: 0,
      endRow: 0,
    });

    // Dataset con 137 filas probado con 10, 25, 50 y 100 filas/página y salto a página concreta
    const rows = Array.from({ length: 137 }, (_, i) => i + 1);

    const p10Page9 = paginateNovedades(rows, 9, 10);
    expect(p10Page9.totalPages).toBe(14);
    expect(p10Page9.currentPage).toBe(9);
    expect(p10Page9.startRow).toBe(81);
    expect(p10Page9.endRow).toBe(90);
    expect(p10Page9.items).toEqual([81, 82, 83, 84, 85, 86, 87, 88, 89, 90]);

    const p25Last = paginateNovedades(rows, 999, 25);
    expect(p25Last.totalPages).toBe(6);
    expect(p25Last.currentPage).toBe(6);
    expect(p25Last.startRow).toBe(126);
    expect(p25Last.endRow).toBe(137);
    expect(p25Last.items).toHaveLength(12);

    const p50FirstClamp = paginateNovedades(rows, 0, 50);
    expect(p50FirstClamp.totalPages).toBe(3);
    expect(p50FirstClamp.currentPage).toBe(1);
    expect(p50FirstClamp.startRow).toBe(1);
    expect(p50FirstClamp.endRow).toBe(50);

    const p100Page2 = paginateNovedades(rows, 2, 100);
    expect(p100Page2.totalPages).toBe(2);
    expect(p100Page2.currentPage).toBe(2);
    expect(p100Page2.startRow).toBe(101);
    expect(p100Page2.endRow).toBe(137);
    expect(p100Page2.items).toHaveLength(37);

    // Tokens de paginación estables (sin salto de anchura cuando totalPages > 7)
    expect(buildPaginationTokens(1, 1)).toEqual([1]);
    expect(buildPaginationTokens(3, 6)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(buildPaginationTokens(2, 14)).toEqual([
      1,
      2,
      3,
      4,
      5,
      'ellipsis-end',
      14,
    ]);
    expect(buildPaginationTokens(8, 14)).toEqual([
      1,
      'ellipsis-start',
      7,
      8,
      9,
      'ellipsis-end',
      14,
    ]);
    expect(buildPaginationTokens(13, 14)).toEqual([
      1,
      'ellipsis-start',
      10,
      11,
      12,
      13,
      14,
    ]);
  });

  it('parsea scan-status.json (directo y Base64 Contents API) e interpola avance en tiempo real', () => {
    const rawPayload: ScanStatusPayload = {
      schemaVersion: 1,
      state: 'running',
      scanId: 'run-999',
      trigger: 'schedule',
      recordNovedades: true,
      part: '1/4',
      phase: 'frecuencias',
      startedAt: '2026-11-15T17:00:00Z',
      updatedAt: '2026-11-15T17:10:00Z',
      censusBoxesVisited: 239,
      estimatedCensusBoxes: 239,
      discoveredAntennas: 62230,
      scannedAntennas: 500,
      totalAntennas: 62230,
      percent: 0.8,
    };

    expect(parseScanStatusPayload(rawPayload)).toEqual(rawPayload);

    const b64 = btoa(JSON.stringify(rawPayload));
    expect(
      parseScanStatusPayload({
        content: `${b64.slice(0, 20)}\n${b64.slice(20)}`,
        encoding: 'base64',
      }),
    ).toEqual(rawPayload);

    expect(formatScanPercentEs(34.76)).toMatch(/^34,76\s%$/);

    // 20 segundos después del último latido -> interpola ~18 antenas más de forma monótona
    const t0 = Date.parse('2026-11-15T17:10:00Z');
    const m20 = computeInterpolatedScanMetrics(rawPayload, t0 + 20_000, 62230);
    expect(m20.isScanning).toBe(true);
    expect(m20.scannedAntennas).toBe(518);
    expect(m20.percent).toBeGreaterThanOrEqual(0.83);
  });

  it('renderiza en MapaView un único control de medición (#map-toggle-radar-btn) sin botón flotante duplicado (#mobile-radar-mode-btn)', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['antenas-dataset'], createSampleCustomDataset());
    queryClient.setQueryData(['scan-status'], null);

    const testRoot = createRootRoute({ component: Outlet });
    const testMap = createRoute({
      getParentRoute: () => testRoot,
      path: '/',
      validateSearch: (s: Record<string, unknown>) => ({
        gid: typeof s.gid === 'string' ? s.gid : undefined,
        id: typeof s.id === 'string' ? s.id : undefined,
      }),
      component: MapaView,
    });
    const testRouter = createRouter({
      routeTree: testRoot.addChildren([testMap]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
    await testRouter.load();

    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          WorkspaceProvider,
          null,
          createElement(RouterProvider, { router: testRouter }),
        ),
      ),
    );

    expect(html).not.toContain('mobile-radar-mode-btn');
    expect(html).toContain('id="mobile-open-filters-btn"');
    expect(html).toContain('id="map-locate-gps-btn"');
    expect(html).toContain('id="map-toggle-radar-btn"');
    expect(html).toContain('id="map-style-switcher-btn"');
    expect(html.match(/id="map-toggle-radar-btn"/g)).toHaveLength(1);
  });
});

describe('Iconos planos sin bordes ni separadores blancos (createMultiOperatorSprite y capas WebGL)', () => {
  interface RecordedArcCall {
    x: number;
    y: number;
    radius: number;
    startAngle: number;
    endAngle: number;
  }

  class PolyfillImageData {
    readonly width: number;
    readonly height: number;
    readonly data: Uint8ClampedArray<ArrayBuffer>;
    readonly colorSpace = 'srgb' as const;

    constructor(
      dataOrWidth: Uint8ClampedArray<ArrayBuffer> | number,
      widthOrHeight: number,
      maybeHeight?: number,
    ) {
      if (typeof dataOrWidth === 'number') {
        this.width = dataOrWidth;
        this.height = widthOrHeight;
        this.data = new Uint8ClampedArray(this.width * this.height * 4);
      } else {
        this.data = dataOrWidth;
        this.width = widthOrHeight;
        this.height = maybeHeight ?? 0;
      }
    }
  }

  function parseHexRgb(color: string): [number, number, number] {
    const cleaned = color.trim().replace(/^#/, '');
    if (cleaned.length === 6) {
      return [
        Number.parseInt(cleaned.slice(0, 2), 16),
        Number.parseInt(cleaned.slice(2, 4), 16),
        Number.parseInt(cleaned.slice(4, 6), 16),
      ];
    }
    return [0, 0, 0];
  }

  function extractCreateMultiOperatorSpriteSource(source: string): string {
    const marker = 'function createMultiOperatorSprite';
    const fnStart = source.indexOf(marker);
    if (fnStart < 0) {
      throw new Error(
        'No se encontró createMultiOperatorSprite en src/components/map/AntenasMap.tsx',
      );
    }
    const openBrace = source.indexOf('{', fnStart);
    let depth = 0;
    for (let i = openBrace; i < source.length; i++) {
      const ch = source[i];
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          return source.slice(fnStart, i + 1);
        }
      }
    }
    throw new Error('Bloque createMultiOperatorSprite sin cierre balanceado');
  }

  it('createMultiOperatorSprite(["movistar", "vodafone", "digi"]) dibuja sectores sólidos con bordeado fino amarillo y separadores radiales amarillos sin blanco ni sombra', () => {
    const antenasMapSource = antenasMapRawSource;
    const spriteFnSource =
      extractCreateMultiOperatorSpriteSource(antenasMapSource);

    // Verificación estructural del código fuente de AntenasMap.tsx:
    // bordeado fino amarillo (#FACC15) en antenas de 1 operadora y multioperador, sin trazos blancos ni en clústeres
    expect(spriteFnSource).not.toMatch(/#ffffff|#fff\b/i);
    expect(spriteFnSource).toContain('#FACC15');
    expect(spriteFnSource).toContain('.stroke(');
    expect(spriteFnSource).toContain('strokeStyle');
    expect(spriteFnSource).not.toContain('shadowBlur');
    expect(antenasMapSource).not.toContain('LAYER_CLUSTERS_HALO');
    expect(antenasMapSource).toContain("const ANTENNA_BORDER_COLOR = '#FACC15';");
    expect(antenasMapSource).toMatch(
      /id:\s*LAYER_UNCLUSTERED[\s\S]*?'circle-stroke-width':\s*buildUnclusteredCircleStrokeWidthExpr\([\s\S]*?'circle-stroke-color':\s*ANTENNA_BORDER_COLOR/,
    );
    expect(antenasMapSource).toMatch(
      /id:\s*LAYER_CLUSTERS[\s\S]*?'circle-stroke-width':\s*0/,
    );

    // Mock instrumentado de CanvasRenderingContext2D con rasterizador real sobre Uint8ClampedArray
    const fillStylesAssigned: string[] = [];
    const strokeStylesAssigned: string[] = [];
    const shadowBlursAssigned: number[] = [];
    const arcCalls: RecordedArcCall[] = [];
    let strokeCallCount = 0;
    let fillCallCount = 0;
    let lineToCallCount = 0;

    let canvasWidth = 64;
    let canvasHeight = 64;
    let pixelBuffer = new Uint8ClampedArray(canvasWidth * canvasHeight * 4);
    let currentFillStyle = '#000000';
    let currentStrokeStyle = '#000000';
    let currentShadowBlur = 0;
    let currentMoveToCenter = false;
    let currentMovePoint = { x: 0, y: 0 };
    let currentLinePoint: { x: number; y: number } | null = null;
    let currentArc: RecordedArcCall | null = null;

    const mockCtx = {
      get fillStyle(): string {
        return currentFillStyle;
      },
      set fillStyle(val: string) {
        currentFillStyle = String(val);
        fillStylesAssigned.push(currentFillStyle);
      },
      get strokeStyle(): string {
        return currentStrokeStyle;
      },
      set strokeStyle(val: string) {
        currentStrokeStyle = String(val);
        strokeStylesAssigned.push(currentStrokeStyle);
      },
      get shadowBlur(): number {
        return currentShadowBlur;
      },
      set shadowBlur(val: number) {
        currentShadowBlur = Number(val);
        shadowBlursAssigned.push(currentShadowBlur);
      },
      lineWidth: 1,
      lineCap: 'butt',
      save(): void {},
      restore(): void {},
      beginPath(): void {
        currentMoveToCenter = false;
        currentLinePoint = null;
        currentArc = null;
      },
      closePath(): void {},
      moveTo(x: number, y: number): void {
        currentMovePoint = { x, y };
        if (
          Math.abs(x - canvasWidth / 2) < 0.01 &&
          Math.abs(y - canvasHeight / 2) < 0.01
        ) {
          currentMoveToCenter = true;
        }
      },
      lineTo(x: number, y: number): void {
        lineToCallCount += 1;
        currentLinePoint = { x, y };
      },
      arc(
        x: number,
        y: number,
        radius: number,
        startAngle: number,
        endAngle: number,
      ): void {
        const rec: RecordedArcCall = { x, y, radius, startAngle, endAngle };
        arcCalls.push(rec);
        currentArc = rec;
      },
      stroke(): void {
        strokeCallCount += 1;
        const [rCol, gCol, bCol] = parseHexRgb(currentStrokeStyle);
        const halfWidth = mockCtx.lineWidth / 2;

        if (currentArc) {
          for (let py = 0; py < canvasHeight; py++) {
            for (let px = 0; px < canvasWidth; px++) {
              const dist = Math.hypot(
                px + 0.5 - currentArc.x,
                py + 0.5 - currentArc.y,
              );
              if (Math.abs(dist - currentArc.radius) <= halfWidth) {
                const offset = (py * canvasWidth + px) * 4;
                pixelBuffer[offset] = rCol;
                pixelBuffer[offset + 1] = gCol;
                pixelBuffer[offset + 2] = bCol;
                pixelBuffer[offset + 3] = 255;
              }
            }
          }
          return;
        }

        if (currentLinePoint) {
          const x1 = currentMovePoint.x;
          const y1 = currentMovePoint.y;
          const x2 = currentLinePoint.x;
          const y2 = currentLinePoint.y;
          const segDx = x2 - x1;
          const segDy = y2 - y1;
          const segLenSq = segDx * segDx + segDy * segDy;
          for (let py = 0; py < canvasHeight; py++) {
            for (let px = 0; px < canvasWidth; px++) {
              const cxPx = px + 0.5;
              const cyPx = py + 0.5;
              const t =
                segLenSq > 0
                  ? Math.max(
                      0,
                      Math.min(
                        1,
                        ((cxPx - x1) * segDx + (cyPx - y1) * segDy) / segLenSq,
                      ),
                    )
                  : 0;
              const projX = x1 + t * segDx;
              const projY = y1 + t * segDy;
              if (Math.hypot(cxPx - projX, cyPx - projY) <= halfWidth) {
                const offset = (py * canvasWidth + px) * 4;
                pixelBuffer[offset] = rCol;
                pixelBuffer[offset + 1] = gCol;
                pixelBuffer[offset + 2] = bCol;
                pixelBuffer[offset + 3] = 255;
              }
            }
          }
        }
      },
      fill(): void {
        fillCallCount += 1;
        if (!currentArc) return;
        const [rCol, gCol, bCol] = parseHexRgb(currentFillStyle);
        const span = currentArc.endAngle - currentArc.startAngle;
        const isFullCircle =
          !currentMoveToCenter && span >= Math.PI * 2 - 1e-6;
        const twoPi = Math.PI * 2;

        for (let py = 0; py < canvasHeight; py++) {
          for (let px = 0; px < canvasWidth; px++) {
            const dx = px + 0.5 - currentArc.x;
            const dy = py + 0.5 - currentArc.y;
            if (Math.hypot(dx, dy) > currentArc.radius) continue;

            let inside = isFullCircle;
            if (!inside) {
              const rawAngle = Math.atan2(dy, dx);
              const rel =
                (((rawAngle - currentArc.startAngle) % twoPi) + twoPi) % twoPi;
              inside = rel <= span + 1e-9;
            }
            if (inside) {
              const offset = (py * canvasWidth + px) * 4;
              pixelBuffer[offset] = rCol;
              pixelBuffer[offset + 1] = gCol;
              pixelBuffer[offset + 2] = bCol;
              pixelBuffer[offset + 3] = 255;
            }
          }
        }
      },
      getImageData(
        _sx: number,
        _sy: number,
        sw: number,
        sh: number,
      ): ImageData {
        return new PolyfillImageData(
          new Uint8ClampedArray(pixelBuffer),
          sw,
          sh,
        ) as unknown as ImageData;
      },
    };

    const mockDocument = {
      createElement(tag: string) {
        if (tag !== 'canvas') {
          throw new Error(`Elemento inesperado en test de sprite: ${tag}`);
        }
        return {
          get width(): number {
            return canvasWidth;
          },
          set width(w: number) {
            canvasWidth = w;
            pixelBuffer = new Uint8ClampedArray(canvasWidth * canvasHeight * 4);
          },
          get height(): number {
            return canvasHeight;
          },
          set height(h: number) {
            canvasHeight = h;
            pixelBuffer = new Uint8ClampedArray(canvasWidth * canvasHeight * 4);
          },
          getContext(kind: string) {
            return kind === '2d' ? mockCtx : null;
          },
        };
      },
    };

    const maybeExported = (
      AntenasMapModule as Record<string, unknown>
    ).createMultiOperatorSprite;

    let spriteImage: ImageData;
    if (typeof maybeExported === 'function') {
      const prevDoc = globalThis.document;
      const prevImgData = globalThis.ImageData;
      Object.defineProperty(globalThis, 'document', {
        value: mockDocument,
        configurable: true,
        writable: true,
      });
      Object.defineProperty(globalThis, 'ImageData', {
        value: PolyfillImageData,
        configurable: true,
        writable: true,
      });
      try {
        spriteImage = (
          maybeExported as (ops: OperatorKey[]) => ImageData
        )(['movistar', 'vodafone', 'digi']);
      } finally {
        Object.defineProperty(globalThis, 'document', {
          value: prevDoc,
          configurable: true,
          writable: true,
        });
        Object.defineProperty(globalThis, 'ImageData', {
          value: prevImgData,
          configurable: true,
          writable: true,
        });
      }
    } else {
      const strippedJs = spriteFnSource
        .replace(/:\s*OperatorKey\[\]/g, '')
        .replace(/\):\s*ImageData\s*\{/, ') {')
        .replace(/:\s*boolean/g, '');
      const buildSpriteFn = globalThis.Function(
        'document',
        'ImageData',
        'OPERATOR_META',
        'Math',
        `${strippedJs}\nreturn createMultiOperatorSprite;`,
      ) as (
        doc: typeof mockDocument,
        imgCtor: typeof PolyfillImageData,
        opMeta: typeof OPERATOR_META,
        mathObj: Math,
      ) => (ops: OperatorKey[]) => ImageData;
      const compiledFn = buildSpriteFn(
        mockDocument,
        PolyfillImageData,
        OPERATOR_META,
        Math,
      );
      spriteImage = compiledFn(['movistar', 'vodafone', 'digi']);
    }

    expect(spriteImage.width).toBe(64);
    expect(spriteImage.height).toBe(64);

    // 3 separadores radiales + 1 borde exterior, todos en amarillo #FACC15, sin blanco ni sombras
    expect(lineToCallCount).toBe(3);
    expect(strokeCallCount).toBe(4);
    expect(strokeStylesAssigned.length).toBeGreaterThanOrEqual(2);
    for (const style of strokeStylesAssigned) {
      expect(style.toUpperCase()).toBe('#FACC15');
    }
    expect(shadowBlursAssigned.every((v) => v <= 0)).toBe(true);
    for (const style of fillStylesAssigned) {
      expect(style.toUpperCase()).not.toBe('#FFFFFF');
      expect(style.toUpperCase()).not.toBe('#FFF');
      expect(style.toLowerCase()).not.toBe('white');
    }

    // Todos los rellenos usan únicamente los colores planos oficiales de los 3 operadores
    const allowedOperatorColors = new Set<string>([
      OPERATOR_META.movistar.color,
      OPERATOR_META.vodafone.color,
      OPERATOR_META.digi.color,
    ]);
    expect(fillCallCount).toBeGreaterThanOrEqual(4);
    for (const style of fillStylesAssigned) {
      expect(allowedOperatorColors.has(style)).toBe(true);
    }

    // Todos los arcos corresponden al relleno exterior (27) o al borde fino amarillo exterior (28.2)
    expect(arcCalls.length).toBeGreaterThanOrEqual(5);
    for (const call of arcCalls) {
      expect([27, 28.2]).toContain(call.radius);
    }

    // Verificación pixel a pixel en el ImageData resultante: cero píxeles blancos, sectores exactos y borde/separadores amarillos
    const rgba = spriteImage.data;
    let opaquePixels = 0;
    let yellowPixels = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      const a = rgba[i + 3];
      if (a > 0) {
        opaquePixels += 1;
        const isWhite =
          rgba[i] === 255 && rgba[i + 1] === 255 && rgba[i + 2] === 255;
        expect(isWhite).toBe(false);
        if (rgba[i] === 0xfa && rgba[i + 1] === 0xcc && rgba[i + 2] === 0x15) {
          yellowPixels += 1;
        }
      }
    }
    expect(opaquePixels).toBeGreaterThan(2200);
    expect(yellowPixels).toBeGreaterThan(350);

    const readPixelHex = (px: number, py: number): string => {
      const idx = (py * 64 + px) * 4;
      const hex = (n: number) => n.toString(16).padStart(2, '0').toUpperCase();
      return `#${hex(rgba[idx])}${hex(rgba[idx + 1])}${hex(rgba[idx + 2])}`;
    };

    // Sector superior derecho (-30°): Movistar (#0066CC)
    expect(readPixelHex(44, 25)).toBe(OPERATOR_META.movistar.color);
    // Sector inferior (+90°): Vodafone (#DC2626)
    expect(readPixelHex(32, 46)).toBe(OPERATOR_META.vodafone.color);
    // Sector superior izquierdo (+210°): DIGI (#7C3AED)
    expect(readPixelHex(20, 25)).toBe(OPERATOR_META.digi.color);
    // Separador radial superior (-90°, entre DIGI y Movistar): amarillo #FACC15
    expect(readPixelHex(32, 16)).toBe('#FACC15');
    // Bordeado fino exterior superior (radio ~28.5 px): amarillo #FACC15
    expect(readPixelHex(32, 3)).toBe('#FACC15');
    // Sin núcleo blanco (#FFFFFF) ni punto oscuro (#0F172A)
    expect(readPixelHex(32, 32)).not.toBe('#FFFFFF');
    expect(readPixelHex(32, 32)).not.toBe('#0F172A');
  });
});

describe('Filtro territorial de 2 desplegables (Comunidad Autónoma + Provincia) y eliminación de presets', () => {
  it('mapea con exactitud las 19 Comunidades y Ciudades Autónomas españolas incluyendo variantes cooficiales y sin tildes', () => {
    // Variantes explícitas requeridas (cooficiales, insulares, ciudades autónomas y con/sin tilde)
    expect(getComunidadAutonomaByProvince('A CORUÑA')).toBe('Galicia');
    expect(getComunidadAutonomaByProvince('LA CORUÑA')).toBe('Galicia');
    expect(getComunidadAutonomaByProvince('OURENSE')).toBe('Galicia');
    expect(getComunidadAutonomaByProvince('ORENSE')).toBe('Galicia');
    expect(getComunidadAutonomaByProvince('LUGO')).toBe('Galicia');
    expect(getComunidadAutonomaByProvince('PONTEVEDRA')).toBe('Galicia');
    expect(getComunidadAutonomaByProvince('ILLES BALEARS')).toBe(
      'Illes Balears',
    );
    expect(getComunidadAutonomaByProvince('ISLAS BALEARES')).toBe(
      'Illes Balears',
    );
    expect(getComunidadAutonomaByProvince('BIZKAIA')).toBe('País Vasco');
    expect(getComunidadAutonomaByProvince('GIPUZKOA')).toBe('País Vasco');
    expect(getComunidadAutonomaByProvince('ÁLAVA')).toBe('País Vasco');
    expect(getComunidadAutonomaByProvince('ARABA/ÁLAVA')).toBe('País Vasco');
    expect(getComunidadAutonomaByProvince('LAS PALMAS')).toBe('Canarias');
    expect(getComunidadAutonomaByProvince('SANTA CRUZ DE TENERIFE')).toBe(
      'Canarias',
    );
    expect(getComunidadAutonomaByProvince('CEUTA')).toBe('Ceuta');
    expect(getComunidadAutonomaByProvince('MELILLA')).toBe('Melilla');

    // Cobertura completa de las 19 Comunidades / Ciudades Autónomas oficiales de España
    const representativeProvinces: ReadonlyArray<
      readonly [prov: string, expectedCcaa: string]
    > = [
      ['SEVILLA', 'Andalucía'],
      ['ZARAGOZA', 'Aragón'],
      ['ASTURIAS', 'Principado de Asturias'],
      ['ILLES BALEARS', 'Illes Balears'],
      ['LAS PALMAS', 'Canarias'],
      ['CANTABRIA', 'Cantabria'],
      ['TOLEDO', 'Castilla-La Mancha'],
      ['VALLADOLID', 'Castilla y León'],
      ['BARCELONA', 'Cataluña'],
      ['VALÈNCIA', 'Comunidad Valenciana'],
      ['CÁCERES', 'Extremadura'],
      ['A CORUÑA', 'Galicia'],
      ['MADRID', 'Comunidad de Madrid'],
      ['MURCIA', 'Región de Murcia'],
      ['NAVARRA', 'Comunidad Foral de Navarra'],
      ['BIZKAIA', 'País Vasco'],
      ['LA RIOJA', 'La Rioja'],
      ['CEUTA', 'Ceuta'],
      ['MELILLA', 'Melilla'],
    ];

    const resolvedComunidades = new Set<string>();
    for (const [prov, expectedCcaa] of representativeProvinces) {
      const ccaa = getComunidadAutonomaByProvince(prov);
      expect(ccaa).toBe(expectedCcaa);
      // También funciona en minúsculas y sin tildes
      expect(getComunidadAutonomaByProvince(normalizeSearchText(prov))).toBe(
        expectedCcaa,
      );
      resolvedComunidades.add(ccaa);
    }
    expect(resolvedComunidades.size).toBe(19);
    expect(getComunidadAutonomaByProvince('')).toBe('');
    expect(getComunidadAutonomaByProvince('SIN PROVINCIA')).toBe('');
  });

  it('puebla comunidadesByAlpha, provincesByComunidad y comunidadCentroids y filtra por selectedComunidad y selectedProvince', () => {
    const base = createSampleCustomDataset();
    const multiCcaaDataset: AntenasDataset = {
      ...base,
      total: 7,
      provinces: [
        { provincia: 'MADRID', count: 2, byOperator: { movistar: 1, orange: 1 } },
        { provincia: 'ÁLAVA', count: 1, byOperator: { movistar: 1 } },
        { provincia: 'A CORUÑA', count: 1, byOperator: { movistar: 1 } },
        { provincia: 'LUGO', count: 1, byOperator: { orange: 1 } },
        { provincia: 'OURENSE', count: 1, byOperator: { digi: 1 } },
        { provincia: 'PONTEVEDRA', count: 1, byOperator: { orange: 1 } },
      ],
      antenas: [
        ...base.antenas,
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 1500001',
          gid: '1500001',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 43.3623,
          lon: -8.4115,
          dir: 'CANTÓN GRANDE 1',
          mun: 'A CORUÑA',
          prov: 'A CORUÑA',
        },
        {
          id: 'ORANGE ESPAGNE, S.A.U. - 2700001',
          gid: '2700001',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 43.0097,
          lon: -7.5568,
          dir: 'PRAZA MAIOR 1',
          mun: 'LUGO',
          prov: 'LUGO',
        },
        {
          id: 'DIGI SPAIN TELECOM, S.L.U. - 3200001',
          gid: '3200001',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          lat: 42.3358,
          lon: -7.8639,
          dir: 'RÚA DO PASEO 10',
          mun: 'OURENSE',
          prov: 'OURENSE',
        },
        {
          id: 'XFERA MOVILES, S.A.U. - 3600001',
          gid: '3600001',
          op: 'orange',
          opRaw: 'XFERA MOVILES, S.A.U.',
          lat: 42.2406,
          lon: -8.7207,
          dir: 'PORTA DO SOL 5',
          mun: 'VIGO',
          prov: 'PONTEVEDRA',
        },
      ],
    };

    const derived = buildDerivedAntenasStructures(multiCcaaDataset);

    expect(derived.comunidadesByAlpha.map((c) => c.comunidad)).toEqual([
      'Comunidad de Madrid',
      'Galicia',
      'País Vasco',
    ]);

    const galiciaSummary = derived.comunidadesByAlpha.find(
      (c) => c.comunidad === 'Galicia',
    );
    expect(galiciaSummary?.count).toBe(4);
    expect(
      derived.provincesByComunidad.get('Galicia')?.map((p) => p.provincia),
    ).toEqual(['A CORUÑA', 'LUGO', 'OURENSE', 'PONTEVEDRA']);

    const galiciaCentroid = derived.comunidadCentroids.get('Galicia');
    expect(galiciaCentroid).toBeDefined();
    expect(galiciaCentroid?.lat).toBeCloseTo(
      (43.3623 + 43.0097 + 42.3358 + 42.2406) / 4,
      4,
    );
    expect(galiciaCentroid?.lon).toBeCloseTo(
      (-8.4115 - 7.5568 - 7.8639 - 8.7207) / 4,
      4,
    );

    // Filtrado exclusivo por Comunidad Autónoma ('Galicia') -> devuelve las 4 provincias gallegas
    expect(
      filterAntenas({
        derived,
        searchQuery: '',
        selectedComunidad: 'Galicia',
        selectedProvince: '',
        activeOperators: [...OPERATOR_ORDER],
      }).map((a) => a.gid),
    ).toEqual(['1500001', '2700001', '3200001', '3600001']);

    // Combinado selectedComunidad + selectedProvince
    expect(
      filterAntenas({
        derived,
        searchQuery: '',
        selectedComunidad: 'Galicia',
        selectedProvince: 'OURENSE',
        activeOperators: [...OPERATOR_ORDER],
      }).map((a) => a.gid),
    ).toEqual(['3200001']);

    // Provincia ajena a la Comunidad Autónoma seleccionada -> vacío
    expect(
      filterAntenas({
        derived,
        searchQuery: '',
        selectedComunidad: 'Galicia',
        selectedProvince: 'MADRID',
        activeOperators: [...OPERATOR_ORDER],
      }),
    ).toEqual([]);
  });

  it('renderiza en SSR el botón unificado #map-region-filter-btn ("Región") sin #map-ccaa-select, #map-province-select, #map-municipality-select ni .region-presets-row / preset-chip', async () => {
    const sample = createSampleCustomDataset();
    const derived = buildDerivedAntenasStructures(sample);

    const filterPanelHtml = renderToStaticMarkup(
      createElement(FilterPanel, {
        derived,
        filteredAntenas: derived.dataset.antenas,
        collapsed: false,
        mobileOpen: false,
        onCollapseDesktop: () => {},
        onCloseMobile: () => {},
        searchQuery: '',
        onSearchChange: () => {},
        selectedComunidad: 'País Vasco',
        onComunidadChange: () => {},
        selectedProvince: '',
        onProvinceChange: () => {},
        selectedBands: [],
        onToggleBand: () => {},
        onClearBands: () => {},
        exclusiveBands: false,
        onExclusiveBandsChange: () => {},
        activeOperators: [...OPERATOR_ORDER],
        onToggleOperator: () => {},
        onSelectAllOperators: () => {},
        onClearAllOperators: () => {},
        hasActiveFilters: true,
        onResetFilters: () => {},
        onFlyTo: () => {},
      }),
    );

    expect(filterPanelHtml).toContain('id="map-region-filter-btn"');
    expect(filterPanelHtml).toContain('>Región<');
    expect(filterPanelHtml).toContain('<span class="region-filter-trigger-text">País Vasco</span>');
    expect(filterPanelHtml).not.toContain('id="map-ccaa-select"');
    expect(filterPanelHtml).not.toContain('id="map-province-select"');
    expect(filterPanelHtml).not.toContain('map-municipality-select');
    expect(filterPanelHtml).not.toContain('region-presets-row');
    expect(filterPanelHtml).not.toContain('preset-chip');

    // Verificación completa también sobre MapaView montado con Router y WorkspaceProvider
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['antenas-dataset'], sample);
    queryClient.setQueryData(['scan-status'], null);

    const testRoot = createRootRoute({ component: Outlet });
    const testMap = createRoute({
      getParentRoute: () => testRoot,
      path: '/',
      validateSearch: (s: Record<string, unknown>) => ({
        gid: typeof s.gid === 'string' ? s.gid : undefined,
        id: typeof s.id === 'string' ? s.id : undefined,
      }),
      component: MapaView,
    });
    const testRouter = createRouter({
      routeTree: testRoot.addChildren([testMap]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
    await testRouter.load();

    const mapaViewHtml = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          WorkspaceProvider,
          null,
          createElement(RouterProvider, { router: testRouter }),
        ),
      ),
    );

    expect(mapaViewHtml).toContain('id="map-search-input"');
    expect(mapaViewHtml).toContain('id="map-region-filter-btn"');
    expect(mapaViewHtml).not.toContain('id="map-ccaa-select"');
    expect(mapaViewHtml).not.toContain('id="map-province-select"');
    expect(mapaViewHtml).not.toContain('map-municipality-select');
    expect(mapaViewHtml).not.toContain('region-presets-row');
    expect(mapaViewHtml).not.toContain('preset-chip');
  });
});

describe('Filtro multifrecuencia ilimitado y casilla "Exclusivamente"', () => {
  function createMultiBandTestDataset(): AntenasDataset {
    const base = createSampleCustomDataset();
    return {
      ...base,
      total: 6,
      antenas: [
        {
          ...base.antenas[0],
          gid: '2801001',
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2801001',
          bandas: ['3500 MHz'],
        },
        {
          ...base.antenas[1],
          gid: '2801002',
          id: 'ORANGE ESPAGNE, S.A.U. - 2801002',
          bandas: ['900 MHz', '3500 MHz'],
        },
        {
          ...base.antenas[2],
          gid: '0101003',
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 0101003',
          // Mismas 3 bandas exactas pero en distinto orden
          bandas: ['3500 MHz', '800 MHz', '1800 MHz'],
        },
        {
          id: 'DIGI SPAIN TELECOM, S.L.U. - 2801004',
          gid: '2801004',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          lat: 40.43,
          lon: -3.69,
          dir: 'CASTELLANA 100',
          mun: 'MADRID',
          prov: 'MADRID',
          // Subconjunto ("ni menos")
          bandas: ['800 MHz', '1800 MHz'],
        },
        {
          id: 'XFERA MOVILES, S.A.U. - 2801005',
          gid: '2801005',
          op: 'orange',
          opRaw: 'XFERA MOVILES, S.A.U.',
          lat: 40.44,
          lon: -3.68,
          dir: 'CASTELLANA 200',
          mun: 'MADRID',
          prov: 'MADRID',
          // Superconjunto ("ni más")
          bandas: ['700 MHz', '800 MHz', '1800 MHz', '3500 MHz'],
        },
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - 2801006',
          gid: '2801006',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 40.45,
          lon: -3.67,
          dir: 'ALCALÁ 300',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: undefined,
        },
      ],
    };
  }

  it('modo unión/OR por defecto (exclusiveBands: false): admite 3+ bandas simultáneas y devuelve antenas con al menos 1 de ellas', () => {
    const selected = ['700 MHz', '2100 MHz', '3500 MHz'];

    expect(
      matchesAntennaBandsFilter(['800 MHz', '900 MHz', '3500 MHz'], selected, false),
    ).toBe(true);
    expect(
      matchesAntennaBandsFilter(['700 MHz', '900 MHz'], selected, false),
    ).toBe(true);
    expect(
      matchesAntennaBandsFilter(['800 MHz', '900 MHz', '1800 MHz'], selected, false),
    ).toBe(false);
    expect(matchesAntennaBandsFilter([], selected, false)).toBe(false);
    expect(matchesAntennaBandsFilter(undefined, selected, false)).toBe(false);

    const derived = buildDerivedAntenasStructures(createMultiBandTestDataset());
    expect(
      filterAntenas({
        derived,
        searchQuery: '',
        selectedComunidad: '',
        selectedProvince: '',
        activeOperators: [...OPERATOR_ORDER],
        selectedBands: selected,
        exclusiveBands: false,
      }).map((a) => a.gid),
    ).toEqual(['2801001', '2801002', '0101003', '2801005']);
  });

  it('modo "Exclusivamente" (exclusiveBands: true) con 1 frecuencia rechaza antenas con bandas adicionales, vacías o undefined', () => {
    expect(matchesAntennaBandsFilter(['3500 MHz'], ['3500 MHz'], true)).toBe(
      true,
    );
    expect(
      matchesAntennaBandsFilter(['900 MHz', '3500 MHz'], ['3500 MHz'], true),
    ).toBe(false);
    expect(matchesAntennaBandsFilter([], ['3500 MHz'], true)).toBe(false);
    expect(matchesAntennaBandsFilter(undefined, ['3500 MHz'], true)).toBe(
      false,
    );

    const derived = buildDerivedAntenasStructures(createMultiBandTestDataset());
    expect(
      filterAntenas({
        derived,
        searchQuery: '',
        selectedComunidad: '',
        selectedProvince: '',
        activeOperators: [...OPERATOR_ORDER],
        selectedBands: ['3500 MHz'],
        exclusiveBands: true,
      }).map((a) => a.gid),
    ).toEqual(['2801001']);
  });

  it('modo "Exclusivamente" (exclusiveBands: true) con múltiples frecuencias exige igualdad exacta de conjunto ("ni más ni menos") sin importar el orden', () => {
    const targetThree = ['800 MHz', '1800 MHz', '3500 MHz'];

    // Igualdad exacta de conjunto independientemente del orden
    expect(
      matchesAntennaBandsFilter(
        ['3500 MHz', '800 MHz', '1800 MHz'],
        targetThree,
        true,
      ),
    ).toBe(true);
    // Subconjunto ("ni menos") -> rechazado
    expect(
      matchesAntennaBandsFilter(['800 MHz', '1800 MHz'], targetThree, true),
    ).toBe(false);
    // Superconjunto ("ni más") -> rechazado
    expect(
      matchesAntennaBandsFilter(
        ['700 MHz', '800 MHz', '1800 MHz', '3500 MHz'],
        targetThree,
        true,
      ),
    ).toBe(false);
    // Selección de 4 frecuencias exactas sin límite superior artificial
    expect(
      matchesAntennaBandsFilter(
        ['3500 MHz', '700 MHz', '1800 MHz', '800 MHz'],
        ['700 MHz', '800 MHz', '1800 MHz', '3500 MHz'],
        true,
      ),
    ).toBe(true);

    const derived = buildDerivedAntenasStructures(createMultiBandTestDataset());
    expect(
      filterAntenas({
        derived,
        searchQuery: '',
        selectedComunidad: '',
        selectedProvince: '',
        activeOperators: [...OPERATOR_ORDER],
        selectedBands: targetThree,
        exclusiveBands: true,
      }).map((a) => a.gid),
    ).toEqual(['0101003']);
  });

  it('renderiza en FilterPanel SSR las píldoras multifrecuencia activas simultáneamente y el checkbox #filter-bands-exclusive-checkbox ("Exclusivamente")', () => {
    const derived = buildDerivedAntenasStructures(createMultiBandTestDataset());

    const html = renderToStaticMarkup(
      createElement(FilterPanel, {
        derived,
        filteredAntenas: [derived.dataset.antenas[2]],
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
        selectedBands: ['B20', 'B3', 'N78'],
        onToggleBand: () => {},
        onClearBands: () => {},
        exclusiveBands: true,
        onExclusiveBandsChange: () => {},
        activeOperators: [...OPERATOR_ORDER],
        onToggleOperator: () => {},
        onSelectAllOperators: () => {},
        onClearAllOperators: () => {},
        hasActiveFilters: true,
        onResetFilters: () => {},
        onFlyTo: () => {},
      }),
    );

    expect(html).toContain('id="filter-band-b20"');
    expect(html).toContain('id="filter-band-b3"');
    expect(html).toContain('id="filter-band-n78"');
    expect(html).toContain(
      '<div class="field-label bands-field-label"><span>Bandas</span></div>',
    );
    expect(html).not.toContain('Bandas ·');
    expect(html.match(/class="band-filter-pill is-active"/g)).toHaveLength(3);
    expect(html).not.toContain('id="bands-select-all-btn"');
    expect(html).not.toContain('>Limpiar<');
    expect(html).toContain('id="filter-bands-exclusive-checkbox"');
    expect(html).toContain('bands-exclusive-compact');
    expect(html).toContain('Exclusivamente');
    expect(html).not.toContain('Por defecto:');
    expect(html).not.toContain('bands-exclusive-hint');
    expect(html).toContain('checked=""');
  });
});

describe('Streaming de deltas en tiempo real (parseLiveScanDeltaChunk, accumulateLiveDeltaChunks, mergeLiveDeltaIntoAntenasDataset y mergeLiveDeltaIntoNovedadesDataset)', () => {
  it('parseLiveScanDeltaChunk valida el esquema JSON propio (directo y Base64) y rechaza explícitamente GeoJSON (FeatureCollection / Feature)', () => {
    // Rechaza raíz FeatureCollection y Feature
    expect(() =>
      parseLiveScanDeltaChunk({
        type: 'FeatureCollection',
        features: [],
      }),
    ).toThrow(/GeoJSON/i);

    expect(() =>
      parseLiveScanDeltaChunk({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [-3.7038, 40.4168] },
        properties: { Gis_ID: '2800001' },
      }),
    ).toThrow(/GeoJSON/i);

    // Rechaza entidades GeoJSON infiltradas dentro de newAntennas, bandPatches o envoltorio Base64
    expect(() =>
      parseLiveScanDeltaChunk({
        schemaVersion: 2,
        scanId: 'scan-live-1',
        seq: 1,
        chunkIndex: 0,
        isTail: true,
        updatedAt: '2026-11-15T18:01:00Z',
        recordNovedades: true,
        previousScanAt: '2026-11-14T18:00:00Z',
        newAntennas: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [-3.7038, 40.4168] },
            properties: {},
          },
        ],
        bandPatches: [],
        novedades: [],
      }),
    ).toThrow(/GeoJSON/i);

    const b64GeoJson = btoa(
      JSON.stringify({ type: 'FeatureCollection', features: [] }),
    );
    expect(() =>
      parseLiveScanDeltaChunk({
        content: b64GeoJson,
        encoding: 'base64',
      }),
    ).toThrow(/GeoJSON/i);

    // Entradas inválidas o no-objeto devuelven null sin lanzar excepción
    expect(parseLiveScanDeltaChunk(null)).toBeNull();
    expect(parseLiveScanDeltaChunk({ scanId: '' })).toBeNull();
    expect(
      parseLiveScanDeltaChunk({ scanId: 'scan-bad', newAntennas: 'invalid' }),
    ).toBeNull();

    // Valida chunk válido tanto directo como envuelto en Base64 de GitHub Contents API
    const validChunk: LiveScanDeltaChunk = {
      schemaVersion: 2,
      scanId: 'daily-2026-11-15',
      seq: 2,
      chunkIndex: 0,
      isTail: false,
      updatedAt: '2026-11-15T18:02:10Z',
      recordNovedades: true,
      previousScanAt: '2026-11-14T18:00:00Z',
      replacesNewAntennas: false,
      newAntennas: [
        {
          id: 'DIGI SPAIN TELECOM, S.L.U. - 2808801',
          gid: '2808801',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          lat: 40.421,
          lon: -3.701,
          dir: 'FUENCARRAL 45',
          mun: 'MADRID',
          prov: 'MADRID',
        },
      ],
      bandPatches: [
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001',
          gid: '2800001',
          bandas: ['800 MHz', '3500 MHz'],
          frecuencias: ['801.00 - 811.00', '3460.00 - 3600.00'],
          concesiones: [{ ref: 'M M -2205199', freq: '3460.00 - 3600.00' }],
          bandsScannedAt: '2026-11-15T18:02:09Z',
        },
      ],
      novedades: [
        {
          id: 'antena::DIGI SPAIN TELECOM, S.L.U. - 2808801',
          tipo: 'antena',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          codigo: '2808801',
          antennaId: 'DIGI SPAIN TELECOM, S.L.U. - 2808801',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scannedAt: '2026-11-15T18:02:05Z',
          fecha: '15/11/2026 19:02:05',
        },
      ],
    };

    expect(parseLiveScanDeltaChunk(validChunk)).toEqual(validChunk);

    const b64Valid = btoa(
      String.fromCharCode(...new TextEncoder().encode(JSON.stringify(validChunk))),
    );
    expect(
      parseLiveScanDeltaChunk({
        content: `${b64Valid.slice(0, 32)}\n${b64Valid.slice(32)}`,
        encoding: 'base64',
      }),
    ).toEqual(validChunk);
  });

  it('accumulateLiveDeltaChunks acumula múltiples chunks + tail, aplica replacesNewAntennas tras la fusión de Vodafone y enriquece bandas al instante', () => {
    // Chunk 0: descubrimiento provisional en fase de censo (con 2 Vodafone aún sin fusionar)
    const chunk0: LiveScanDeltaChunk = {
      schemaVersion: 2,
      scanId: 'scan-stream-100',
      seq: 1,
      chunkIndex: 0,
      isTail: false,
      updatedAt: '2026-11-15T18:01:00Z',
      recordNovedades: true,
      previousScanAt: '2026-11-14T18:00:00Z',
      newAntennas: [
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - 0289900',
          gid: '0289900',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 40.425,
          lon: -3.695,
          dir: 'SERRANO 50',
          mun: 'MADRID',
          prov: 'MADRID',
        },
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - 289900',
          gid: '289900',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 40.42508, // ~8.9 m (< 35 m)
          lon: -3.695,
          dir: 'SERRANO 50',
          mun: 'MADRID',
          prov: 'MADRID',
        },
      ],
      bandPatches: [],
      novedades: [
        {
          id: 'antena::VODAFONE ESPAÑA, S.A.U. - 0289900',
          tipo: 'antena',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          codigo: '0289900',
          antennaId: 'VODAFONE ESPAÑA, S.A.U. - 0289900',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scannedAt: '2026-11-15T18:00:55Z',
          fecha: '15/11/2026 19:00:55',
        },
        {
          id: 'antena::VODAFONE ESPAÑA, S.A.U. - 289900',
          tipo: 'antena',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          codigo: '289900',
          antennaId: 'VODAFONE ESPAÑA, S.A.U. - 289900',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scannedAt: '2026-11-15T18:00:56Z',
          fecha: '15/11/2026 19:00:56',
        },
      ],
    };

    // Chunk 1: fin del censo con replacesNewAntennas: true (Vodafone ya fusionada en estación canónica + nueva DIGI)
    const chunk1: LiveScanDeltaChunk = {
      schemaVersion: 2,
      scanId: 'scan-stream-100',
      seq: 2,
      chunkIndex: 1,
      isTail: false,
      updatedAt: '2026-11-15T18:02:00Z',
      recordNovedades: true,
      previousScanAt: '2026-11-14T18:00:00Z',
      replacesNewAntennas: true,
      newAntennas: [
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - 289900',
          gid: '289900',
          mergedGids: ['289900', '0289900'],
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 40.42508,
          lon: -3.695,
          dir: 'SERRANO 50',
          mun: 'MADRID',
          prov: 'MADRID',
        },
        {
          id: 'DIGI SPAIN TELECOM, S.L.U. - 2808801',
          gid: '2808801',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          lat: 40.421,
          lon: -3.701,
          dir: 'FUENCARRAL 45',
          mun: 'MADRID',
          prov: 'MADRID',
        },
      ],
      bandPatches: [],
      novedades: [
        {
          id: 'antena::VODAFONE ESPAÑA, S.A.U. - 289900',
          tipo: 'antena',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          codigo: '289900',
          antennaId: 'VODAFONE ESPAÑA, S.A.U. - 289900',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scannedAt: '2026-11-15T18:01:58Z',
          fecha: '15/11/2026 19:01:58',
        },
        {
          id: 'antena::DIGI SPAIN TELECOM, S.L.U. - 2808801',
          tipo: 'antena',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          codigo: '2808801',
          antennaId: 'DIGI SPAIN TELECOM, S.L.U. - 2808801',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scannedAt: '2026-11-15T18:01:59Z',
          fecha: '15/11/2026 19:01:59',
        },
      ],
    };

    // Tail: fase de frecuencias con bandPatches sobre antena existente y sobre nuevas antenas + novedad de frecuencia
    const tailChunk: LiveScanDeltaChunk = {
      schemaVersion: 2,
      scanId: 'scan-stream-100',
      seq: 3,
      chunkIndex: 2,
      isTail: true,
      updatedAt: '2026-11-15T18:03:30Z',
      recordNovedades: true,
      previousScanAt: '2026-11-14T18:00:00Z',
      newAntennas: [],
      bandPatches: [
        {
          id: 'DIGI SPAIN TELECOM, S.L.U. - 2808801',
          gid: '2808801',
          bandas: ['700 MHz', '3500 MHz'],
          frecuencias: ['758.00 - 768.00', '3400.00 - 3420.00'],
          concesiones: [{ ref: 'DG-700-1', freq: '758.00 - 768.00' }],
          bandsScannedAt: '2026-11-15T18:03:10Z',
        },
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - 289900',
          gid: '289900',
          mergedGids: ['289900', '0289900'],
          bandas: ['800 MHz', '2100 MHz'],
          frecuencias: ['791.00 - 801.00', '2155.00 - 2170.00'],
          concesiones: [{ ref: 'VF-800-1', freq: '791.00 - 801.00' }],
          bandsScannedAt: '2026-11-15T18:03:20Z',
        },
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001',
          gid: '2800001',
          bandas: ['800 MHz', '2600 MHz', '3500 MHz'],
          frecuencias: [
            '801.00 - 811.00',
            '2620.00 - 2640.00',
            '3460.00 - 3600.00',
          ],
          concesiones: [{ ref: 'M M -2205199', freq: '3460.00 - 3600.00' }],
          bandsScannedAt: '2026-11-15T18:03:29Z',
        },
      ],
      novedades: [
        {
          id: 'freq::TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001::M M -2205199::3460.00 - 3600.00 MHz',
          tipo: 'frecuencia',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          codigo: '2800001',
          antennaId: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001',
          codigoBanda: 'M M -2205199',
          frecuencia: '3460.00 - 3600.00 MHz',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scannedAt: '2026-11-15T18:03:29Z',
          fecha: '15/11/2026 19:03:29',
        },
      ],
    };

    // Un chunk huérfano de otro scanId debe ser ignorado por completo
    const staleOtherScanChunk: LiveScanDeltaChunk = {
      ...tailChunk,
      scanId: 'scan-other-old',
      seq: 99,
    };

    const accumulated = accumulateLiveDeltaChunks(
      [chunk0, chunk1, tailChunk, staleOtherScanChunk],
      'scan-stream-100',
    );

    expect(accumulated.scanId).toBe('scan-stream-100');
    expect(accumulated.deltaSeq).toBe(3);
    expect(accumulated.recordNovedades).toBe(true);
    expect(accumulated.previousScanAt).toBe('2026-11-14T18:00:00Z');
    expect(accumulated.updatedAt).toBe('2026-11-15T18:03:30Z');

    // Las antenas provisionales de chunk0 fueron sustituidas por las canónicas de chunk1 y enriquecidas por tailChunk
    expect(accumulated.newAntennas).toHaveLength(2);
    expect(accumulated.newAntennas.map((a) => a.gid)).toEqual([
      '289900',
      '2808801',
    ]);
    expect(accumulated.newAntennas[0]?.mergedGids).toEqual([
      '289900',
      '0289900',
    ]);
    expect(accumulated.newAntennas[0]?.bandas).toEqual(['800 MHz', '2100 MHz']);
    expect(accumulated.newAntennas[1]?.bandas).toEqual(['700 MHz', '3500 MHz']);

    // Índice de parches por GID incluye tanto gid primario como mergedGids
    expect(accumulated.bandPatchesByGid.get('0289900')?.bandas).toEqual([
      '800 MHz',
      '2100 MHz',
    ]);

    // Novedad provisional 0289900 eliminada tras replacesNewAntennas; ordenadas de más reciente a más antigua
    expect(accumulated.novedades.map((n) => n.codigo)).toEqual([
      '2800001',
      '2808801',
      '289900',
    ]);
  });

  it('mergeLiveDeltaIntoAntenasDataset incorpora antenas nuevas (sin fusionar Movistar < 35 m), actualiza bandas/frecuencias/concesiones al instante y hace no-op sin copia al completarse', () => {
    const base = createSampleCustomDataset();

    const liveChunk: LiveScanDeltaChunk = {
      schemaVersion: 2,
      scanId: 'scan-live-antenas',
      seq: 5,
      chunkIndex: 0,
      isTail: true,
      updatedAt: '2026-11-15T18:10:00Z',
      recordNovedades: true,
      previousScanAt: '2026-11-15T04:00:00Z',
      newAntennas: [
        // Nueva DIGI en Madrid con 700 MHz + 3500 MHz
        {
          id: 'DIGI SPAIN TELECOM, S.L.U. - 2808801',
          gid: '2808801',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          lat: 40.421,
          lon: -3.701,
          dir: 'FUENCARRAL 45',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['700 MHz', '3500 MHz'],
          frecuencias: ['758.00 - 768.00', '3400.00 - 3420.00'],
          concesiones: [{ ref: 'DG-700-1', freq: '758.00 - 768.00' }],
          bandsScannedAt: '2026-11-15T18:09:40Z',
        },
        // Nueva Movistar a ~8.9 m (< 35 m) de la Movistar existente 2800001 (40.4168, -3.7038):
        // ¡JAMÁS debe fusionarse consigo misma!
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800097',
          gid: '2800097',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 40.41688,
          lon: -3.7038,
          dir: 'GRAN VIA 28 DUP',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['1800 MHz'],
          frecuencias: ['1825.00 - 1845.00'],
          concesiones: [{ ref: 'M M -1800097', freq: '1825.00 - 1845.00' }],
          bandsScannedAt: '2026-11-15T18:09:50Z',
        },
        // Par de nuevas Vodafone a ~11 m (< 35 m) entre sí: sí se fusionan en 1 sola antena Vodafone
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - 289900',
          gid: '289900',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 40.43,
          lon: -3.69,
          dir: 'CASTELLANA 80',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['800 MHz'],
        },
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - 0289900',
          gid: '0289900',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 40.4301,
          lon: -3.69,
          dir: 'CASTELLANA 80',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['2100 MHz'],
        },
      ],
      bandPatches: [
        // Parche en vivo sobre la antena existente TELEFONICA - 2800001
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001',
          gid: '2800001',
          bandas: ['800 MHz', '2600 MHz', '3500 MHz'],
          frecuencias: [
            '801.00 - 811.00',
            '2620.00 - 2640.00',
            '3460.00 - 3600.00',
          ],
          concesiones: [{ ref: 'M M -2205199', freq: '3460.00 - 3600.00' }],
          bandsScannedAt: '2026-11-15T18:09:59Z',
        },
      ],
      novedades: [],
    };

    const delta = accumulateLiveDeltaChunks([liveChunk], 'scan-live-antenas');
    const mergedDataset = mergeLiveDeltaIntoAntenasDataset(base, delta);

    // 3 base + 1 DIGI + 1 Movistar (< 35 m, NO fusionada) + 1 Vodafone (2 fusionadas) = 6 antenas
    expect(mergedDataset.total).toBe(6);
    expect(mergedDataset.operators.movistar.count).toBe(3);
    expect(mergedDataset.operators.digi.count).toBe(1);
    expect(mergedDataset.operators.vodafone.count).toBe(1);

    const derived = buildDerivedAntenasStructures(mergedDataset);

    // Movistar 2800001 y Movistar 2800097 (< 35 m) se mantienen estrictamente separadas
    const movExisting = derived.byGid.get('2800001');
    const movNewClose = derived.byGid.get('2800097');
    expect(movExisting).toBeDefined();
    expect(movNewClose).toBeDefined();
    expect(movExisting).not.toBe(movNewClose);
    expect(movExisting?.mergedGids).toBeUndefined();
    expect(movNewClose?.mergedGids).toBeUndefined();

    // La antena existente 2800001 refleja de inmediato sus bandas, frecuencias y concesiones
    expect(movExisting?.bandas).toEqual(['800 MHz', '2600 MHz', '3500 MHz']);
    expect(movExisting?.frecuencias).toEqual([
      '801.00 - 811.00',
      '2620.00 - 2640.00',
      '3460.00 - 3600.00',
    ]);
    expect(movExisting?.concesiones).toEqual([
      { ref: 'M M -2205199', freq: '3460.00 - 3600.00' },
    ]);

    // availableBands y filterAntenas reconocen de inmediato las nuevas bandas en vivo
    expect(derived.availableBands.map((b) => b.band)).toEqual([
      ...ALL_RF_BAND_CODES,
    ]);
    expect(
      derived.availableBands.filter((b) => b.count > 0).map((b) => b.band),
    ).toEqual(['N28', 'B20', 'B3', 'B1', 'B7', 'N78']);

    expect(
      filterAntenas({
        derived,
        searchQuery: '',
        selectedComunidad: '',
        selectedProvince: '',
        activeOperators: [...OPERATOR_ORDER],
        selectedBands: ['B7'],
        exclusiveBands: false,
      }).map((a) => a.gid),
    ).toEqual(['2800001']);

    expect(
      filterAntenas({
        derived,
        searchQuery: '',
        selectedComunidad: '',
        selectedProvince: '',
        activeOperators: [...OPERATOR_ORDER],
        selectedBands: ['700 MHz', '3500 MHz'],
        exclusiveBands: true,
      }).map((a) => a.gid),
    ).toEqual(['2808801']);

    // Zero-copy no-op cuando delta es null/undefined o cuando baseDataset.updatedAt >= delta.completedDatasetUpdatedAt
    expect(mergeLiveDeltaIntoAntenasDataset(base, null)).toBe(base);
    expect(mergeLiveDeltaIntoAntenasDataset(base, undefined)).toBe(base);

    const completedStaticDataset: AntenasDataset = {
      ...mergedDataset,
      updatedAt: '2026-11-15T18:25:00Z',
    };
    const deltaCompletedEqual: LiveScanMergedDelta = {
      ...delta,
      completedDatasetUpdatedAt: '2026-11-15T18:25:00Z',
    };
    const deltaCompletedOlder: LiveScanMergedDelta = {
      ...delta,
      completedDatasetUpdatedAt: '2026-11-15T18:20:00Z',
    };

    expect(
      mergeLiveDeltaIntoAntenasDataset(
        completedStaticDataset,
        deltaCompletedEqual,
      ),
    ).toBe(completedStaticDataset);
    expect(
      mergeLiveDeltaIntoAntenasDataset(
        completedStaticDataset,
        deltaCompletedOlder,
      ),
    ).toBe(completedStaticDataset);
  });

  it('mergeLiveDeltaIntoNovedadesDataset incorpora antenas y frecuencias nuevas con recordNovedades === true y deja intacto NovedadesDataset con recordNovedades === false', () => {
    const baseNovedades: NovedadesDataset = {
      updatedAt: '2026-11-14T18:20:00Z',
      scanId: 'daily-2026-11-14',
      previousScanAt: '2026-11-13T18:19:00Z',
      isBaselineScan: false,
      total: 1,
      antenasNuevas: 1,
      frecuenciasNuevas: 0,
      novedades: [
        {
          id: 'antena::ORANGE ESPAGNE, S.A.U. - 2800002',
          tipo: 'antena',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          codigo: '2800002',
          antennaId: 'ORANGE ESPAGNE, S.A.U. - 2800002',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'ALCALÁ DE HENARES',
          prov: 'MADRID',
          scannedAt: '2026-11-14T18:15:00Z',
          fecha: '14/11/2026 19:15:00',
        },
      ],
    };

    const dailyChunk: LiveScanDeltaChunk = {
      schemaVersion: 2,
      scanId: 'daily-2026-11-15',
      seq: 4,
      chunkIndex: 0,
      isTail: true,
      updatedAt: '2026-11-15T18:06:00Z',
      recordNovedades: true,
      previousScanAt: '2026-11-14T18:20:00Z',
      newAntennas: [],
      bandPatches: [],
      novedades: [
        {
          id: 'antena::DIGI SPAIN TELECOM, S.L.U. - 2808801',
          tipo: 'antena',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          codigo: '2808801',
          antennaId: 'DIGI SPAIN TELECOM, S.L.U. - 2808801',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scannedAt: '2026-11-15T18:05:10Z',
          fecha: '15/11/2026 19:05:10',
        },
        {
          id: 'freq::TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001::M M -2205199::3460.00 - 3600.00 MHz',
          tipo: 'frecuencia',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          codigo: '2800001',
          antennaId: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001',
          codigoBanda: 'M M -2205199',
          frecuencia: '3460.00 - 3600.00 MHz',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scannedAt: '2026-11-15T18:05:50Z',
          fecha: '15/11/2026 19:05:50',
        },
        {
          id: 'freq::TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001::M M -1100800::801.00 - 811.00 MHz',
          tipo: 'frecuencia',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          codigo: '2800001',
          antennaId: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001',
          codigoBanda: 'M M -1100800',
          frecuencia: '801.00 - 811.00 MHz',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scannedAt: '2026-11-15T18:05:55Z',
          fecha: '15/11/2026 19:05:55',
        },
      ],
    };

    const dailyDelta = accumulateLiveDeltaChunks(
      [dailyChunk],
      'daily-2026-11-15',
    );
    const mergedDaily = mergeLiveDeltaIntoNovedadesDataset(
      baseNovedades,
      dailyDelta,
    );

    expect(mergedDaily.scanId).toBe('daily-2026-11-15');
    expect(mergedDaily.previousScanAt).toBe('2026-11-14T18:20:00Z');
    expect(mergedDaily.isBaselineScan).toBe(false);
    expect(mergedDaily.antenasNuevas).toBe(2);
    expect(mergedDaily.frecuenciasNuevas).toBe(2);
    expect(mergedDaily.total).toBe(4);
    expect(mergedDaily.novedades.map((n) => n.id)).toEqual([
      'antena::DIGI SPAIN TELECOM, S.L.U. - 2808801',
      'freq::TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001::M M -1100800::801.00 - 811.00 MHz',
      'freq::TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001::M M -2205199::3460.00 - 3600.00 MHz',
      'antena::ORANGE ESPAGNE, S.A.U. - 2800002',
    ]);

    // Escaneo forzado de línea base (recordNovedades === false): deja NovedadesDataset intacto (misma referencia)
    const forcedBaselineChunk: LiveScanDeltaChunk = {
      ...dailyChunk,
      scanId: 'forced-baseline-2026-11-15',
      recordNovedades: false,
    };
    const forcedDelta = accumulateLiveDeltaChunks(
      [forcedBaselineChunk],
      'forced-baseline-2026-11-15',
    );
    expect(forcedDelta.recordNovedades).toBe(false);
    expect(mergeLiveDeltaIntoNovedadesDataset(baseNovedades, forcedDelta)).toBe(
      baseNovedades,
    );
    expect(mergeLiveDeltaIntoNovedadesDataset(baseNovedades, null)).toBe(
      baseNovedades,
    );

    // Zero-copy no-op cuando el dataset estático ya incluye el escaneo completado
    const completedNov: NovedadesDataset = {
      ...mergedDaily,
      updatedAt: '2026-11-15T18:30:00Z',
    };
    expect(
      mergeLiveDeltaIntoNovedadesDataset(completedNov, {
        ...dailyDelta,
        completedDatasetUpdatedAt: '2026-11-15T18:30:00Z',
      }),
    ).toBe(completedNov);
  });

  it('renderiza en SSR en tiempo real las antenas, frecuencias y novedades en vivo desde la caché de live-scan-delta', async () => {
    const baseAntenas = createSampleCustomDataset();
    const baseNovedades: NovedadesDataset = {
      updatedAt: '2026-11-14T18:20:00Z',
      scanId: 'daily-2026-11-14',
      previousScanAt: null,
      isBaselineScan: true,
      total: 0,
      antenasNuevas: 0,
      frecuenciasNuevas: 0,
      novedades: [],
    };

    const liveScanStatus: ScanStatusPayload = {
      schemaVersion: 2,
      state: 'running',
      scanId: 'live-ssr-77',
      trigger: 'schedule',
      recordNovedades: true,
      part: '1/1',
      phase: 'frecuencias',
      startedAt: '2026-11-15T18:00:00Z',
      updatedAt: '2026-11-15T18:05:00Z',
      censusBoxesVisited: 239,
      estimatedCensusBoxes: 239,
      discoveredAntennas: 4,
      scannedAntennas: 2,
      totalAntennas: 4,
      percent: 50,
      deltaSeq: 2,
      chunkCount: 1,
    };

    const liveDelta = accumulateLiveDeltaChunks(
      [
        {
          schemaVersion: 2,
          scanId: 'live-ssr-77',
          seq: 2,
          chunkIndex: 0,
          isTail: true,
          updatedAt: '2026-11-15T18:05:00Z',
          recordNovedades: true,
          previousScanAt: '2026-11-14T18:20:00Z',
          newAntennas: [
            {
              id: 'DIGI SPAIN TELECOM, S.L.U. - 2809955',
              gid: '2809955',
              op: 'digi',
              opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
              lat: 40.422,
              lon: -3.702,
              dir: 'HORTALEZA 10',
              mun: 'MADRID',
              prov: 'MADRID',
              bandas: ['2600 MHz'],
              frecuencias: ['2620.00 - 2640.00'],
              concesiones: [{ ref: 'DG-2600-SSR', freq: '2620.00 - 2640.00' }],
              bandsScannedAt: '2026-11-15T18:04:55Z',
            },
          ],
          bandPatches: [],
          novedades: [
            {
              id: 'antena::DIGI SPAIN TELECOM, S.L.U. - 2809955',
              tipo: 'antena',
              op: 'digi',
              opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
              codigo: '2809955',
              antennaId: 'DIGI SPAIN TELECOM, S.L.U. - 2809955',
              codigoBanda: '',
              frecuencia: '',
              ubicacion: 'MADRID',
              prov: 'MADRID',
              scannedAt: '2026-11-15T18:04:55Z',
              fecha: '15/11/2026 19:04:55',
            },
          ],
        },
      ],
      'live-ssr-77',
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['antenas-dataset'], baseAntenas);
    queryClient.setQueryData(['novedades-dataset'], baseNovedades);
    queryClient.setQueryData(['scan-status'], liveScanStatus);
    queryClient.setQueryData(
      ['live-scan-delta', 'live-ssr-77', 2, 1, ''],
      liveDelta,
    );

    const testRoot = createRootRoute({ component: Outlet });
    const testMap = createRoute({
      getParentRoute: () => testRoot,
      path: '/',
      validateSearch: (s: Record<string, unknown>) => ({
        gid: typeof s.gid === 'string' ? s.gid : undefined,
        id: typeof s.id === 'string' ? s.id : undefined,
      }),
      component: MapaView,
    });
    const testNov = createRoute({
      getParentRoute: () => testRoot,
      path: '/novedades',
      component: NovedadesView,
    });

    const mapRouter = createRouter({
      routeTree: testRoot.addChildren([testMap, testNov]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
    await mapRouter.load();

    const mapHtml = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          WorkspaceProvider,
          null,
          createElement(RouterProvider, { router: mapRouter }),
        ),
      ),
    );
    // El mapa muestra ya 4 estaciones (3 base + 1 DIGI en vivo) y expone las píldoras de banda RF (B7, B38, B7+)
    expect(mapHtml).toContain('id="filter-band-b7"');
    expect(mapHtml).toContain('id="filter-band-b38"');
    expect(mapHtml).toContain('id="filter-band-b7-plus"');
    expect(mapHtml).toContain('>4<');

    const novRouter = createRouter({
      routeTree: testRoot.addChildren([testMap, testNov]),
      history: createMemoryHistory({ initialEntries: ['/novedades'] }),
    });
    await novRouter.load();

    const novHtml = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(RouterProvider, { router: novRouter }),
      ),
    );
    expect(novHtml).toContain('2809955');
    expect(novHtml).toContain('15/11/2026 19:04:55');
  });
});

describe('Búsqueda por códigos de banda RF (N258, N78, B7, B38, B1, B3, G9, B20, N28) y textos de MapOverlays', () => {
  function createBandCodesDataset(): AntenasDataset {
    const base = createSampleCustomDataset();
    return {
      ...base,
      total: 8,
      antenas: [
        // 1. Solo TDD 2600 (B38: rangos dentro de [2570, 2620]) aunque bandas diga '2600 MHz' -> SOLO B38, NUNCA B7
        {
          id: 'ORANGE ESPAGNE, S.A.U. - MADR0038B',
          gid: 'MADR0038B',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 40.4168,
          lon: -3.7038,
          dir: 'GRAN VIA 10',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['2600 MHz'],
          frecuencias: [
            '2575.00 - 2595.00',
            '2595.00 - 2605.00',
            '2605.00 - 2615.00',
          ],
        },
        // 2. Solo FDD 2600 (B7: 2620-2640 y 2660-2680) -> SOLO B7, NUNCA B38
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - MADR0007B',
          gid: 'MADR0007B',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 40.42,
          lon: -3.71,
          dir: 'ALCALA 20',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['2600 MHz'],
          frecuencias: ['2620.00 - 2640.00', '2660.00 - 2680.00'],
        },
        // 3. Ambos TDD 2600 (2570-2620) + FDD 2600 (2640-2660) + 3500 (N78) -> B7 + B38 + N78
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - MADR0738A',
          gid: 'MADR0738A',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 40.43,
          lon: -3.69,
          dir: 'CASTELLANA 50',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['2600 MHz', '3500 MHz'],
          frecuencias: [
            '2570.00 - 2620.00',
            '2640.00 - 2660.00',
            '3460.00 - 3600.00',
          ],
        },
        // 4. Fallback '2600 MHz' sin rangos 2490..2700 en frecuencias/concesiones -> B7
        {
          id: 'XFERA MOVILES, S.A.U. - MADR2600F',
          gid: 'MADR2600F',
          op: 'orange',
          opRaw: 'XFERA MOVILES, S.A.U.',
          lat: 40.44,
          lon: -3.68,
          dir: 'GOYA 12',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['2600 MHz'],
        },
        // 5. mmWave 26 GHz con bug GHz-como-MHz de MINETUR (26.50 - 27.30 y '26 MHz') + N78 -> N258 + N78
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - MADR0258M',
          gid: 'MADR0258M',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 40.45,
          lon: -3.67,
          dir: 'AZCA 1',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['26 MHz', '3500 MHz'],
          frecuencias: ['26.50 - 27.30', '3600.00 - 3700.00'],
        },
        // 6. mmWave 26 GHz en MHz reales (24000..29500 en concesiones) + 2100 (B1) + 1800 (B3)
        {
          id: 'DIGI SPAIN TELECOM, S.L.U. - BARC0258D',
          gid: 'BARC0258D',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          lat: 41.3874,
          lon: 2.1686,
          dir: 'DIAGONAL 100',
          mun: 'BARCELONA',
          prov: 'BARCELONA',
          bandas: ['1800 MHz', '2100 MHz', '26 GHz'],
          frecuencias: ['1825.00 - 1845.00', '2155.00 - 2170.00'],
          concesiones: [{ ref: 'MM-26G-BCN', freq: '26500.00 - 27300.00' }],
        },
        // 7. Estación con GID trampa 'GALR0453B1' que SOLO emite 800 MHz (B20) y 900 MHz (G9) (NO tiene B1)
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - GALR0453B1',
          gid: 'GALR0453B1',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 43.3623,
          lon: -8.4115,
          dir: 'MARINA 4',
          mun: 'A CORUÑA',
          prov: 'A CORUÑA',
          bandas: ['800 MHz', '900 MHz'],
          frecuencias: ['801.00 - 811.00', '935.10 - 949.90'],
        },
        // 8. Estación con GID trampa 'B10023' que SOLO emite 700 MHz (N28) (NO tiene B1)
        {
          id: 'ORANGE ESPAGNE, S.A.U. - B10023',
          gid: 'B10023',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 37.3891,
          lon: -5.9845,
          dir: 'SIERPES 8',
          mun: 'SEVILLA',
          prov: 'SEVILLA',
          bandas: ['700 MHz'],
          concesiones: [{ ref: 'OR-700-SVQ', freq: '758.00 - 768.00' }],
        },
      ],
    };
  }

  it('separa estrictamente B38 (2570-2620 TDD) de B7 (resto 2490-2700 y fallback 2600 MHz) en el buscador', () => {
    const derived = buildDerivedAntenasStructures(createBandCodesDataset());
    const search = (q: string) =>
      filterAntenas({
        derived,
        searchQuery: q,
        selectedProvince: '',
        selectedMunicipality: '',
        activeOperators: [...OPERATOR_ORDER],
      }).map((a) => a.gid);

    // B38 devuelve la estación solo-TDD y la mixta TDD+FDD, nunca las solo-FDD ni el fallback
    expect(search('B38')).toEqual(['MADR0038B', 'MADR0738A']);
    expect(search('b38')).toEqual(['MADR0038B', 'MADR0738A']);

    // B7 devuelve la solo-FDD, la mixta TDD+FDD y el fallback '2600 MHz' sin rangos, NUNCA MADR0038B
    expect(search('B7')).toEqual(['MADR0007B', 'MADR0738A', 'MADR2600F']);

    // Consulta combinada B7 + B38 devuelve únicamente la estación que tiene ambos rangos
    expect(search('B7 B38')).toEqual(['MADR0738A']);
  });

  it('indexa N258, N78, B1, B3, G9, B20 y N28 sin falsos positivos por subcadena en GIDs como GALR0453B1 o B10023', () => {
    const derived = buildDerivedAntenasStructures(createBandCodesDataset());
    const search = (q: string) =>
      filterAntenas({
        derived,
        searchQuery: q,
        selectedProvince: '',
        selectedMunicipality: '',
        activeOperators: [...OPERATOR_ORDER],
      }).map((a) => a.gid);

    // N258 reconoce tanto el bug GHz-como-MHz (26.50 - 27.30 / 26 MHz) como 24000..29500 / 26 GHz
    expect(search('N258')).toEqual(['MADR0258M', 'BARC0258D']);
    expect(search('n258')).toEqual(['MADR0258M', 'BARC0258D']);

    // N78 (3500 MHz / 3300..3900)
    expect(search('N78')).toEqual(['MADR0738A', 'MADR0258M']);
    expect(search('N78, N258')).toEqual(['MADR0258M']);

    // B1 coincide SOLO con la estación 2100 MHz (BARC0258D), jamás por subcadena con GALR0453B1 ni B10023
    expect(search('B1')).toEqual(['BARC0258D']);
    expect(search('b1')).toEqual(['BARC0258D']);

    // Pero buscar el GID completo o parcial sigue encontrando GALR0453B1 y B10023 con normalidad
    expect(search('GALR0453B1')).toEqual(['GALR0453B1']);
    expect(search('GALR0453')).toEqual(['GALR0453B1']);
    expect(search('B10023')).toEqual(['B10023']);

    // B3 coincide SOLO con 1800 MHz (BARC0258D), nunca con B38 (MADR0038B / MADR0738A)
    expect(search('B3')).toEqual(['BARC0258D']);

    // G9 (900 MHz), B20 (800 MHz) y N28 (700 MHz)
    expect(search('G9')).toEqual(['GALR0453B1']);
    expect(search('B20')).toEqual(['GALR0453B1']);
    expect(search('N28')).toEqual(['B10023']);

    // Separa B38 (2) de B7 (3) y unifica '26 MHz' y '26 GHz' en 'N258' (2) dentro de las 11 bandas RF
    expect(derived.availableBands).toEqual([
      { band: 'N28', count: 1 },
      { band: 'N28+', count: 0 },
      { band: 'B20', count: 1 },
      { band: 'G9', count: 1 },
      { band: 'B3', count: 1 },
      { band: 'B1', count: 1 },
      { band: 'B38', count: 2 },
      { band: 'B7', count: 3 },
      { band: 'B7+', count: 0 },
      { band: 'N78', count: 2 },
      { band: 'N258', count: 2 },
    ]);
    expect(
      matchesAntennaBandsFilter(['2600 MHz'], ['2600 MHz'], true),
    ).toBe(true);
  });

  it('mantiene #map-toggle-bands-btn en la barra superior de MapOverlays y reemplaza #map-show-bands-option y #map-disable-clustering-option por el selector de 4 niveles #map-clustering-level-control en el selector de estilos', () => {
    const inactiveHtml = renderToStaticMarkup(
      createElement(MapOverlays, {
        styleId: 'liberty',
        onStyleChange: () => {},
        showBandsOnMap: false,
        onToggleShowBandsOnMap: () => {},
        clusteringLevel: 'normal',
        onClusteringLevelChange: () => {},
        onFlyToRegion: () => {},
      }),
    );
    expect(inactiveHtml).toContain('id="map-toggle-bands-btn"');
    expect(inactiveHtml).toContain('>Mostrar bandas<');
    expect(inactiveHtml).toContain(
      'title="Mostrar directamente los códigos de banda que emite cada antena sin hacer clic"',
    );
    expect(inactiveHtml).not.toContain('map-show-bands-option');

    const activeHtml = renderToStaticMarkup(
      createElement(MapOverlays, {
        styleId: 'liberty',
        onStyleChange: () => {},
        showBandsOnMap: true,
        onToggleShowBandsOnMap: () => {},
        clusteringLevel: 'none',
        onClusteringLevelChange: () => {},
        onFlyToRegion: () => {},
      }),
    );
    expect(activeHtml).toContain(
      'title="Ocultar las tarjetas de códigos de banda en el mapa"',
    );
    expect(activeHtml).not.toContain('map-show-bands-option');

    // En el desplegable de estilos (.map-style-popover) ya no figura "Mostrar bandas en antenas" ni el conmutador binario "Eliminar clustering", sino el selector de 4 niveles
    expect(mapOverlaysRawSource).not.toContain('map-show-bands-option');
    expect(mapOverlaysRawSource).not.toContain('Mostrar bandas en antenas');
    expect(mapOverlaysRawSource).not.toContain('map-disable-clustering-option');
    expect(mapOverlaysRawSource).not.toContain('Eliminar clustering');
    expect(mapOverlaysRawSource).toContain('id="map-clustering-level-control"');
    expect(mapOverlaysRawSource).toContain('Nivel de clustering');
    expect(mapOverlaysRawSource).toContain('CLUSTERING_LEVEL_OPTIONS');
    expect(mapOverlaysRawSource).toContain(
      'id={`map-clustering-level-${option.id}`}',
    );
  });
});

describe('Unificación integral de 26MHz / 27MHz en 26 GHz en toda la web', () => {
  it('normaliza etiquetas comerciales y listas de bandas deduplicando 26 MHz y 27 MHz en 26 GHz tras 3500 MHz', () => {
    expect(normalizeCommercialBandLabel('26MHz')).toBe('26 GHz');
    expect(normalizeCommercialBandLabel('27MHz')).toBe('26 GHz');
    expect(normalizeCommercialBandLabel('26 MHz')).toBe('26 GHz');
    expect(normalizeCommercialBandLabel('27 MHz')).toBe('26 GHz');
    expect(normalizeCommercialBandLabel('26,5 MHz')).toBe('26 GHz');
    expect(normalizeCommercialBandLabel('26GHz')).toBe('26 GHz');
    expect(normalizeCommercialBandLabel('26 ghz')).toBe('26 GHz');
    expect(normalizeCommercialBandLabel('27 GHz')).toBe('26 GHz');
    expect(normalizeCommercialBandLabel('700mhz')).toBe('700 MHz');
    expect(normalizeCommercialBandLabel('2600 MHz')).toBe('2600 MHz');
    expect(normalizeCommercialBandLabel('3500 MHz')).toBe('3500 MHz');

    expect(
      normalizeAntennaBandsList([
        '27 MHz',
        '3500 MHz',
        '26 MHz',
        '700mhz',
        '26GHz',
      ]),
    ).toEqual(['700 MHz', '3500 MHz', '26 GHz']);
  });

  it('unifica 26 MHz y 27 MHz (en estaciones distintas, en la misma estación, en parseCustomAntenasJson, fusión Vodafone y live-scan-delta) en una sola banda 26 GHz con conteo deduplicado tras 3500 MHz', () => {
    const base = createSampleCustomDataset();
    const rawPayload = {
      ...base,
      total: 5,
      antenas: [
        // 1. Estación con solo 26 MHz
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - MMW001',
          gid: 'MMW001',
          op: 'movistar' as const,
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 40.4168,
          lon: -3.7038,
          dir: 'GRAN VIA 1',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['26 MHz', '3500 MHz'],
          frecuencias: ['25.70 - 26.70', '3500.00 - 3600.00'],
        },
        // 2. Estación con solo 27 MHz
        {
          id: 'ORANGE ESPAGNE, S.A.U. - MMW002',
          gid: 'MMW002',
          op: 'orange' as const,
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 41.3874,
          lon: 2.1686,
          dir: 'DIAGONAL 20',
          mun: 'BARCELONA',
          prov: 'BARCELONA',
          bandas: ['27 MHz', '700 MHz'],
          frecuencias: ['26.70 - 27.10', '768.00 - 778.00'],
        },
        // 3. Estación con AMBAS 26 MHz y 27 MHz -> debe contar 1 sola vez en 26 GHz
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - MMW003',
          gid: 'MMW003',
          op: 'movistar' as const,
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 37.3891,
          lon: -5.9845,
          dir: 'SIERPES 10',
          mun: 'SEVILLA',
          prov: 'SEVILLA',
          bandas: ['26 MHz', '27 MHz', '2600 MHz'],
          frecuencias: ['25.70 - 26.70', '26.70 - 27.10', '2620.00 - 2640.00'],
        },
        // 4 y 5. Dos registros Vodafone a < 35 m (uno con 26 MHz y otro con 27 MHz) -> fusionan en 1 estación con ['26 GHz']
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - 0287700',
          gid: '0287700',
          op: 'vodafone' as const,
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 39.4699,
          lon: -0.3763,
          dir: 'COLON 15',
          mun: 'VALENCIA',
          prov: 'VALENCIA',
          bandas: ['26 MHz'],
          frecuencias: ['25.30 - 25.70'],
        },
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - 287700',
          gid: '287700',
          op: 'vodafone' as const,
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 39.46995,
          lon: -0.3763,
          dir: 'COLON 15',
          mun: 'VALENCIA',
          prov: 'VALENCIA',
          bandas: ['27 MHz'],
          frecuencias: ['27.10 - 27.50'],
        },
      ],
    };

    const parsed = parseCustomAntenasJson(rawPayload);
    expect(parsed.antenas.find((a) => a.gid === 'MMW003')?.bandas).toEqual([
      '2600 MHz',
      '26 GHz',
    ]);
    expect(parsed.antenas.find((a) => a.gid === '287700')?.bandas).toEqual([
      '26 GHz',
    ]);

    // También probar entradas legacy en memoria sin pasar antes por parseCustomAntenasJson + mergeLiveDeltaIntoAntenasDataset
    const unnormalizedDataset: AntenasDataset = {
      ...base,
      total: 3,
      antenas: [
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - MMW001',
          gid: 'MMW001',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 40.4168,
          lon: -3.7038,
          dir: 'GRAN VIA 1',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['26 MHz', '3500 MHz'],
        },
        {
          id: 'ORANGE ESPAGNE, S.A.U. - MMW002',
          gid: 'MMW002',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 41.3874,
          lon: 2.1686,
          dir: 'DIAGONAL 20',
          mun: 'BARCELONA',
          prov: 'BARCELONA',
          bandas: ['27 MHz', '700 MHz'],
        },
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - MMW003',
          gid: 'MMW003',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 37.3891,
          lon: -5.9845,
          dir: 'SIERPES 10',
          mun: 'SEVILLA',
          prov: 'SEVILLA',
          bandas: ['26 MHz', '27 MHz', '2600 MHz'],
        },
      ],
    };

    const accumulatedMmwDelta = accumulateLiveDeltaChunks(
      [
        {
          schemaVersion: 2,
          scanId: 'scan-mmw-delta',
          seq: 1,
          chunkIndex: 0,
          isTail: true,
          updatedAt: '2026-11-16T10:00:00Z',
          recordNovedades: true,
          previousScanAt: '2026-11-15T10:00:00Z',
          replacesNewAntennas: false,
          newAntennas: [
            {
              id: 'DIGI SPAIN TELECOM, S.L.U. - MMW004',
              gid: 'MMW004',
              op: 'digi',
              opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
              lat: 43.263,
              lon: -2.935,
              dir: 'GRAN VIA 40',
              mun: 'BILBAO',
              prov: 'BIZKAIA',
              bandas: ['26MHz', '27MHz'],
            },
          ],
          bandPatches: [
            {
              id: 'ORANGE ESPAGNE, S.A.U. - MMW002',
              gid: 'MMW002',
              bandas: ['700 MHz', '26 MHz', '27 MHz'],
              frecuencias: ['768.00 - 778.00', '26.70 - 27.10'],
              concesiones: [{ ref: 'OR-26G-BCN', freq: '26.70 - 27.10' }],
              bandsScannedAt: '2026-11-16T10:00:00Z',
            },
          ],
          novedades: [],
        },
      ],
      'scan-mmw-delta',
    );

    const withLiveDelta = mergeLiveDeltaIntoAntenasDataset(
      unnormalizedDataset,
      accumulatedMmwDelta,
    );

    const derived = buildDerivedAntenasStructures(withLiveDelta);
    expect(derived.availableBands).toEqual([
      { band: 'N28', count: 1 },
      { band: 'N28+', count: 0 },
      { band: 'B20', count: 0 },
      { band: 'G9', count: 0 },
      { band: 'B3', count: 0 },
      { band: 'B1', count: 0 },
      { band: 'B38', count: 0 },
      { band: 'B7', count: 1 },
      { band: 'B7+', count: 0 },
      { band: 'N78', count: 1 },
      { band: 'N258', count: 4 },
    ]);
    expect(
      derived.dataset.antenas.find((a) => a.gid === 'MMW004')?.bandas,
    ).toEqual(['26 GHz']);
    expect(
      derived.dataset.antenas.find((a) => a.gid === 'MMW002')?.bandas,
    ).toEqual(['700 MHz', '26 GHz']);
  });

  it('matchesAntennaBandsFilter y filterAntenas unifican 26 MHz, 27 MHz, 26GHz y 26 GHz en modo unión y en exclusiveBands = true', () => {
    // Modo unión (exclusiveBands = false)
    expect(matchesAntennaBandsFilter(['26 MHz'], ['26 GHz'], false)).toBe(true);
    expect(matchesAntennaBandsFilter(['27 MHz'], ['26 GHz'], false)).toBe(true);
    expect(matchesAntennaBandsFilter(['26 MHz'], ['26GHz'], false)).toBe(true);
    expect(matchesAntennaBandsFilter(['26 GHz'], ['27MHz'], false)).toBe(true);
    expect(
      matchesAntennaBandsFilter(['26 MHz', '3500 MHz'], ['26 GHz'], false),
    ).toBe(true);
    expect(matchesAntennaBandsFilter(['2600 MHz'], ['26 GHz'], false)).toBe(
      false,
    );

    // Modo exclusivo (exclusiveBands = true): ['26 MHz', '27 MHz'] se deduplica a {'26 GHz'} y coincide exactamente con ['26 GHz'] o ['26GHz']
    expect(
      matchesAntennaBandsFilter(['26 MHz', '27 MHz'], ['26 GHz'], true),
    ).toBe(true);
    expect(
      matchesAntennaBandsFilter(['26 MHz', '27 MHz'], ['26GHz'], true),
    ).toBe(true);
    expect(matchesAntennaBandsFilter(['27 MHz'], ['26 GHz'], true)).toBe(true);
    expect(
      matchesAntennaBandsFilter(['26 MHz', '3500 MHz'], ['26 GHz'], true),
    ).toBe(false);
    expect(
      matchesAntennaBandsFilter(
        ['26 MHz', '27 MHz', '3500 MHz'],
        ['26GHz', '3500 MHz'],
        true,
      ),
    ).toBe(true);

    // También a través de filterAntenas
    const base = createSampleCustomDataset();
    const derived = buildDerivedAntenasStructures({
      ...base,
      total: 3,
      antenas: [
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - ONLY26G',
          gid: 'ONLY26G',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 40.41,
          lon: -3.7,
          dir: 'SOL 1',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['26 MHz', '27 MHz'],
        },
        {
          id: 'ORANGE ESPAGNE, S.A.U. - MIX26G',
          gid: 'MIX26G',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 40.42,
          lon: -3.71,
          dir: 'ALCALA 2',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['27 MHz', '3500 MHz'],
        },
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - ONLY2600',
          gid: 'ONLY2600',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 40.43,
          lon: -3.72,
          dir: 'GOYA 3',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['2600 MHz'],
        },
      ],
    });

    for (const bandQuery of ['26 GHz', '26GHz', '26 MHz', '27 MHz']) {
      expect(
        filterAntenas({
          derived,
          searchQuery: '',
          selectedProvince: '',
          selectedMunicipality: '',
          selectedBands: [bandQuery],
          exclusiveBands: false,
          activeOperators: [...OPERATOR_ORDER],
        }).map((a) => a.gid),
      ).toEqual(['ONLY26G', 'MIX26G']);

      expect(
        filterAntenas({
          derived,
          searchQuery: '',
          selectedProvince: '',
          selectedMunicipality: '',
          selectedBands: [bandQuery],
          exclusiveBands: true,
          activeOperators: [...OPERATOR_ORDER],
        }).map((a) => a.gid),
      ).toEqual(['ONLY26G']);
    }
  });

  it('buscar 26GHz, 26 GHz, 26MHz, 26 MHz, 27MHz y 27 MHz en filterAntenas devuelve todas las estaciones unificadas de 26 GHz sin confundir 2600 MHz', () => {
    const base = createSampleCustomDataset();
    const derived = buildDerivedAntenasStructures({
      ...base,
      total: 4,
      antenas: [
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - S26M',
          gid: 'S26M',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 40.41,
          lon: -3.7,
          dir: 'CASTELLANA 1',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['26 MHz'],
          frecuencias: ['25.70 - 26.70'],
        },
        {
          id: 'ORANGE ESPAGNE, S.A.U. - S27M',
          gid: 'S27M',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 40.42,
          lon: -3.71,
          dir: 'CASTELLANA 2',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['27 MHz'],
          frecuencias: ['26.70 - 27.10'],
        },
        {
          id: 'DIGI SPAIN TELECOM, S.L.U. - S26G',
          gid: 'S26G',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          lat: 40.43,
          lon: -3.72,
          dir: 'CASTELLANA 3',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['26 GHz'],
        },
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - S2600',
          gid: 'S2600',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 40.44,
          lon: -3.73,
          dir: 'CASTELLANA 4',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['2600 MHz'],
          frecuencias: ['2620.00 - 2640.00'],
        },
      ],
    });

    for (const q of ['26GHz', '26 GHz', '26MHz', '26 MHz', '27MHz', '27 MHz']) {
      expect(
        filterAntenas({
          derived,
          searchQuery: q,
          selectedProvince: '',
          selectedMunicipality: '',
          activeOperators: [...OPERATOR_ORDER],
        }).map((a) => a.gid),
      ).toEqual(['S26M', 'S27M', 'S26G']);
    }
  });

  it('compareFrequencyRanges ordena los rangos milimétricos 25.70 - 26.70 y 26.70 - 27.10 después de 3460.00 - 3600.00', () => {
    expect(compareFrequencyRanges('25.70 - 26.70', '3460.00 - 3600.00')).toBeGreaterThan(0);
    expect(compareFrequencyRanges('3460.00 - 3600.00', '25.70 - 26.70')).toBeLessThan(0);

    const sorted = [
      '26.70 - 27.10',
      '3460.00 - 3600.00',
      '25.70 - 26.70',
      '758.00 - 768.00',
      '2620.00 - 2640.00',
    ].sort(compareFrequencyRanges);

    expect(sorted).toEqual([
      '758.00 - 768.00',
      '2620.00 - 2640.00',
      '3460.00 - 3600.00',
      '25.70 - 26.70',
      '26.70 - 27.10',
    ]);
  });

  it('clasifica rangos 26/27 en Novedades como 26 GHz y actualiza UI en FilterPanel, AntennaInfoCard y AntenasMap', () => {
    expect(classifyFrequencyBandMhz('25.70 - 26.70 MHz')).toBe('26 GHz');
    expect(classifyFrequencyBandMhz('26.70 - 27.10 MHz')).toBe('26 GHz');
    expect(classifyFrequencyBandMhz('25.70 - 26.70 GHz')).toBe('26 GHz');
    expect(classifyFrequencyBandMhz('26 MHz')).toBe('26 GHz');
    expect(classifyFrequencyBandMhz('27 MHz')).toBe('26 GHz');
    expect(classifyFrequencyBandMhz('26 GHz')).toBe('26 GHz');

    const mmwNovItems = filterNovedades({
      novedades: [
        {
          id: 'freq::MMW::1',
          tipo: 'frecuencia',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          codigo: '2800258',
          antennaId: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800258',
          codigoBanda: 'MM-26G',
          frecuencia: '25.70 - 26.70 MHz',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scannedAt: '2026-11-16T10:00:00Z',
          fecha: '16/11/2026 11:00:00',
        },
      ],
      tipoFilter: 'all',
      operatorFilter: 'all',
      bandFilter: '26 GHz',
      searchQuery: '26GHz',
    });
    expect(mmwNovItems).toHaveLength(1);

    // AntenasMap exporta el componente principal y los helpers puros de conteo exacto en clústeres y medición
    expect(AntenasMapModule.AntenasMap).toBeTypeOf('function');
    expect(Object.keys(AntenasMapModule).sort()).toEqual([
      'AntenasMap',
      'MAX_MEASURE_POINTS',
      'appendMeasurePointWithLimit',
      'buildClusterCircleRadiusExpr',
      'buildClusterCountTextFieldExpr',
      'buildClusterCountTextSizeExpr',
      'buildClusterExactCountExpr',
      'buildMeasureGeoJson',
      'evaluateClusterCountLabel',
    ]);
    expect(antenasMapRawSource).toContain('buildSiteBandCardKey');

    const base = createSampleCustomDataset();
    const mmwAntenna = {
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800258',
      gid: '2800258',
      op: 'movistar' as const,
      opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
      lat: 40.45,
      lon: -3.69,
      dir: 'PASEO DE LA CASTELLANA 100',
      mun: 'MADRID',
      prov: 'MADRID',
      bandas: ['26 MHz', '27 MHz', '3500 MHz'],
      frecuencias: ['25.70 - 26.70', '26.70 - 27.10', '3460.00 - 3600.00'],
      concesiones: [
        { ref: 'MM-26G-1', freq: '25.70 - 26.70' },
        { ref: 'MM-26G-2', freq: '26.70 - 27.10' },
        { ref: 'MM-3500', freq: '3460.00 - 3600.00' },
      ],
    };
    const datasetWithMmw: AntenasDataset = {
      ...base,
      total: base.antenas.length + 1,
      antenas: [...base.antenas, mmwAntenna],
    };
    const derived = buildDerivedAntenasStructures(datasetWithMmw);

    // FilterPanel muestra "Bandas" y aria-label "Filtrar por bandas" + píldora N258
    const filterHtml = renderToStaticMarkup(
      createElement(FilterPanel, {
        derived,
        filteredAntenas: derived.dataset.antenas,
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
        activeOperators: [...OPERATOR_ORDER],
        onToggleOperator: () => {},
        onSelectAllOperators: () => {},
        onClearAllOperators: () => {},
        hasActiveFilters: false,
        onResetFilters: () => {},
        onFlyTo: () => {},
      }),
    );
    expect(filterHtml).toContain('aria-label="Filtrar por bandas"');
    expect(filterHtml).toContain('>Bandas<');
    expect(filterHtml).not.toContain('Frecuencias (MHz)');
    expect(filterHtml).toContain('id="filter-band-n258"');

    // AntennaInfoCard muestra rangos 26 GHz con sufijo explícito "GHz" (sin chips comerciales ni columna Bloque)
    const cardHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: mmwAntenna,
        allAntenas: derived.dataset.antenas,
        onClose: () => {},
      }),
    );
    expect(cardHtml).toContain('data-testid="antenna-info-card"');
    expect(cardHtml).toContain('data-testid="frequency-table"');
    expect(cardHtml).toContain('Frecuencia (MHz)');
    expect(cardHtml).toContain('25.70 - 26.70 GHz');
    expect(cardHtml).toContain('26.70 - 27.10 GHz');
    expect(cardHtml).toContain('3460.00 - 3600.00');
    expect(cardHtml).not.toContain('25.70 - 26.70 MHz');
    expect(cardHtml).not.toContain('26.70 - 27.10 MHz');
    expect(cardHtml).not.toContain('>26 MHz<');
    expect(cardHtml).not.toContain('>27 MHz<');
    expect(cardHtml).not.toContain('>N258<');
    expect(cardHtml).not.toContain('>N78<');
    expect(cardHtml).not.toContain('station-drawer');
  });
});

describe('Botón flotante "Secciones", cajón deslizable y paneles móviles a pantalla completa (100vw × 100dvh)', () => {
  it('elimina la cabecera superior grande y muestra el botón flotante "Secciones" encima de "Filtros" en MapaView y en rutas secundarias', async () => {
    const sample = createSampleCustomDataset();
    const sampleNovedades: NovedadesDataset = {
      updatedAt: '2026-11-16T06:00:00Z',
      scanId: 'scan-2026-11-16',
      previousScanAt: '2026-11-15T06:00:00Z',
      total: 7,
      antenasNuevas: 4,
      frecuenciasNuevas: 3,
      novedades: [],
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['antenas-dataset'], sample);
    queryClient.setQueryData(['novedades-dataset'], sampleNovedades);
    queryClient.setQueryData(['scan-status'], null);

    const buildAppRouter = (initialPath: string) => {
      const root = createRootRoute({ component: RootLayout });
      const mapR = createRoute({
        getParentRoute: () => root,
        path: '/',
        validateSearch: (s: Record<string, unknown>) => ({
          gid: typeof s.gid === 'string' ? s.gid : undefined,
          id: typeof s.id === 'string' ? s.id : undefined,
        }),
        component: MapaView,
      });
      const novR = createRoute({
        getParentRoute: () => root,
        path: '/novedades',
        component: NovedadesView,
      });
      return createRouter({
        routeTree: root.addChildren([mapR, novR]),
        history: createMemoryHistory({ initialEntries: [initialPath] }),
      });
    };

    // 1. En "/" (MapaView): no existe cabecera .app-header, "Secciones" se apila encima de "Filtros"
    const mapRouter = buildAppRouter('/');
    await mapRouter.load();
    const mapHtml = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          WorkspaceProvider,
          null,
          createElement(RouterProvider, { router: mapRouter }),
        ),
      ),
    );

    expect(mapHtml).not.toContain('class="app-header"');
    expect(mapHtml).not.toContain('id="page-open-sections-btn"');
    expect(mapHtml).toContain('id="desktop-open-sections-btn"');
    expect(mapHtml).toContain('id="mobile-open-sections-btn"');
    expect(mapHtml).toContain('id="mobile-open-filters-btn"');
    expect(
      mapHtml.indexOf('id="mobile-open-sections-btn"'),
    ).toBeLessThan(mapHtml.indexOf('id="mobile-open-filters-btn"'));

    // El cajón #sections-drawer contiene las secciones vigentes (sin Datos y Estadísticas),
    // el selector de modo oscuro/claro, el censo y la X roja de cierre abajo
    expect(mapHtml).toContain('id="sections-drawer"');
    expect(mapHtml).toContain('id="sections-drawer-close-btn"');
    expect(mapHtml).toContain('id="nav-tab-mapa"');
    expect(mapHtml).toContain('id="nav-tab-novedades"');
    expect(mapHtml).toContain('id="nav-tab-eliminaciones"');
    expect(mapHtml).toContain('id="nav-tab-grandes-subvenciones"');
    expect(mapHtml).not.toContain('id="nav-grandes-subvenciones-submenu"');
    expect(mapHtml).not.toContain('id="nav-tab-unico-5g"');
    expect(mapHtml).not.toContain('id="nav-tab-estadisticas"');
    expect(mapHtml).not.toContain('Datos y Estadísticas');
    expect(mapHtml).toContain('id="theme-toggle-btn"');
    expect(mapHtml).toContain('Modo oscuro');
    expect(mapHtml).toContain('>7<');

    // 2. En "/novedades": aparece el botón flotante compacto #page-open-sections-btn
    const novRouter = buildAppRouter('/novedades');
    await novRouter.load();
    const novHtml = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          WorkspaceProvider,
          null,
          createElement(RouterProvider, { router: novRouter }),
        ),
      ),
    );
    expect(novHtml).not.toContain('class="app-header"');
    expect(novHtml).toContain('id="page-open-sections-btn"');
    expect(novHtml).toContain('>Secciones<');
    expect(novHtml).toContain('id="sections-drawer"');
  });

  it('renderiza FilterPanel con clase is-mobile-open, botón #sidebar-collapse-btn intuitivo y reglas CSS 100vw × 100dvh sin huecos en móvil', async () => {
    const derived = buildDerivedAntenasStructures(createSampleCustomDataset());
    const mobileFilterHtml = renderToStaticMarkup(
      createElement(FilterPanel, {
        derived,
        filteredAntenas: derived.dataset.antenas,
        collapsed: false,
        mobileOpen: true,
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
        activeOperators: [...OPERATOR_ORDER],
        onToggleOperator: () => {},
        onSelectAllOperators: () => {},
        onClearAllOperators: () => {},
        hasActiveFilters: false,
        onResetFilters: () => {},
        onFlyTo: () => {},
      }),
    );

    expect(mobileFilterHtml).toContain('is-mobile-open');
    expect(mobileFilterHtml).toContain('id="sidebar-collapse-btn"');
    expect(mobileFilterHtml).toContain('class="filter-close-btn"');
    expect(mobileFilterHtml).toContain('aria-label="Cerrar panel de filtros"');
    expect(mobileFilterHtml).toContain('lucide-x');
    expect(mobileFilterHtml).toContain('id="map-reset-filters-btn"');

    // En ruta desconocida (NotFoundView bajo RootLayout) también se muestra el botón flotante #page-open-sections-btn
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['antenas-dataset'], derived.dataset);
    queryClient.setQueryData(['scan-status'], null);
    const nfRoot = createRootRoute({
      component: RootLayout,
      notFoundComponent: NotFoundView,
    });
    const nfMap = createRoute({
      getParentRoute: () => nfRoot,
      path: '/',
      component: MapaView,
    });
    const nfRouter = createRouter({
      routeTree: nfRoot.addChildren([nfMap]),
      history: createMemoryHistory({ initialEntries: ['/ruta-inexistente'] }),
    });
    await nfRouter.load();
    const nfHtml = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          WorkspaceProvider,
          null,
          createElement(RouterProvider, { router: nfRouter }),
        ),
      ),
    );
    expect(nfHtml).toContain('id="page-open-sections-btn"');
    expect(nfHtml).toContain('Ruta no encontrada');

    // Verificación de las reglas CSS de pantalla completa (100vw × 100dvh) sin el antiguo min(92vw, 380px)
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const indexCssSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );
    expect(indexCssSource).toContain('--header-height: 0px;');
    expect(indexCssSource).not.toContain('min(92vw, 380px)');
    expect(indexCssSource).toContain('width: 100vw;');
    expect(indexCssSource).toContain('height: 100dvh;');
  });

  it('iguala exactamente el radio CSS de las antenas de 1 operadora con el de los iconos multi-operadora en todos los niveles de zoom', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const mapSource = readFileSync(
      new URL('../components/map/AntenasMap.tsx', import.meta.url),
      'utf-8',
    );

    expect(mapSource).toContain('const MULTI_SPRITE_RADIUS_PX = 27;');
    expect(mapSource).toContain('const MULTI_SPRITE_PIXEL_RATIO = 2;');
    expect(mapSource).toContain(
      'MULTI_SPRITE_RADIUS_PX / MULTI_SPRITE_PIXEL_RATIO',
    );
    expect(mapSource).toContain(
      'Number((MULTI_SPRITE_BASE_CSS_RADIUS * iconScale).toFixed(4))',
    );
    expect(mapSource).toContain("'circle-pitch-scale': 'viewport'");
  });
});

describe('Control circular discreto en esquina inferior de NovedadesView y triggerForcedAntennasScan', () => {
  const origLocalStorageDesc = Object.getOwnPropertyDescriptor(
    globalThis,
    'localStorage',
  );
  const origWindowDesc = Object.getOwnPropertyDescriptor(globalThis, 'window');

  function installMockLocalStorage() {
    const map = new Map<string, string>();
    const storageMock: Storage = {
      get length() {
        return map.size;
      },
      clear() {
        map.clear();
      },
      getItem(key: string) {
        return map.has(key) ? (map.get(key) ?? null) : null;
      },
      key(index: number) {
        return Array.from(map.keys())[index] ?? null;
      },
      removeItem(key: string) {
        map.delete(key);
      },
      setItem(key: string, value: string) {
        map.set(key, String(value));
      },
    };

    Object.defineProperty(globalThis, 'localStorage', {
      value: storageMock,
      configurable: true,
      writable: true,
    });

    if (typeof globalThis.window === 'undefined') {
      Object.defineProperty(globalThis, 'window', {
        value: { localStorage: storageMock },
        configurable: true,
        writable: true,
      });
    }

    return { map, storageMock };
  }

  afterEach(() => {
    clearStoredScanDispatchToken();
    resetScanProgressInternalCacheForTests();
    vi.restoreAllMocks();

    if (origLocalStorageDesc) {
      Object.defineProperty(globalThis, 'localStorage', origLocalStorageDesc);
    } else {
      Reflect.deleteProperty(globalThis, 'localStorage');
    }

    if (origWindowDesc) {
      Object.defineProperty(globalThis, 'window', origWindowDesc);
    } else {
      Reflect.deleteProperty(globalThis, 'window');
    }
  });

  it('renderiza #novedades-corner-scan-btn en la esquina inferior derecha sin texto visible ni atributo title', async () => {
    const sample = createSampleCustomDataset();
    const sampleNovedades: NovedadesDataset = {
      updatedAt: '2026-11-16T06:00:00Z',
      scanId: 'scan-2026-11-16',
      previousScanAt: '2026-11-15T06:00:00Z',
      total: 0,
      antenasNuevas: 0,
      frecuenciasNuevas: 0,
      novedades: [],
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['antenas-dataset'], sample);
    queryClient.setQueryData(['novedades-dataset'], sampleNovedades);
    queryClient.setQueryData(['scan-status'], null);

    const buildNovRouter = () => {
      const root = createRootRoute({ component: Outlet });
      const novR = createRoute({
        getParentRoute: () => root,
        path: '/novedades',
        component: NovedadesView,
      });
      return createRouter({
        routeTree: root.addChildren([novR]),
        history: createMemoryHistory({ initialEntries: ['/novedades'] }),
      });
    };

    const router = buildNovRouter();
    await router.load();

    const novHtml = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          WorkspaceProvider,
          null,
          createElement(RouterProvider, { router }),
        ),
      ),
    );

    const paginationIdx = novHtml.indexOf('id="novedades-pagination-bar"');
    const cornerWrapIdx = novHtml.indexOf('class="novedades-corner-wrap"');
    const btnIdIdx = novHtml.indexOf('id="novedades-corner-scan-btn"');
    const mainEndIdx = novHtml.lastIndexOf('</main>');

    expect(paginationIdx).toBeGreaterThan(0);
    expect(cornerWrapIdx).toBeGreaterThan(paginationIdx);
    expect(btnIdIdx).toBeGreaterThan(cornerWrapIdx);
    expect(btnIdIdx).toBeLessThan(mainEndIdx);

    // El popover de token permanece oculto por defecto
    expect(novHtml).not.toContain('id="novedades-corner-key-popover"');

    const btnStart = novHtml.lastIndexOf('<button', btnIdIdx);
    const btnEnd = novHtml.indexOf('</button>', btnIdIdx) + '</button>'.length;
    const btnSegment = novHtml.slice(btnStart, btnEnd);

    expect(btnSegment).toContain('id="novedades-corner-scan-btn"');
    expect(btnSegment).toContain('class="novedades-corner-scan-btn"');
    expect(btnSegment).toContain('aria-label="Control"');
    expect(btnSegment).not.toContain('title=');
    // Sin ningún texto visible dentro del botón (solo icono SVG)
    expect(btnSegment.replace(/<[^>]+>/g, '').trim()).toBe('');
    expect(btnSegment).toContain('<svg');

    // Tampoco existe texto visible en todo el contenedor de esquina inferior
    const cornerWrapStart = novHtml.lastIndexOf('<div', cornerWrapIdx);
    const cornerWrapSegment = novHtml.slice(cornerWrapStart, mainEndIdx);
    expect(cornerWrapSegment.replace(/<[^>]+>/g, '').trim()).toBe('');

    // Cuando hay un escaneo forzado activo, el icono añade clase is-scanning y el monitor muestra "Forzado"
    const forcedRunning: ScanStatusPayload = {
      schemaVersion: 2,
      state: 'running',
      scanId: 'forced-2026-11-16',
      trigger: 'workflow_dispatch',
      recordNovedades: true,
      part: '1/1',
      phase: 'censo',
      startedAt: '2026-11-16T14:30:00Z',
      updatedAt: '2026-11-16T14:30:02Z',
      censusBoxesVisited: 12,
      estimatedCensusBoxes: 239,
      discoveredAntennas: 0,
      scannedAntennas: 0,
      totalAntennas: 62230,
      percent: 0.02,
    };
    queryClient.setQueryData(['scan-status'], forcedRunning);

    const scanningHtml = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          WorkspaceProvider,
          null,
          createElement(RouterProvider, { router }),
        ),
      ),
    );

    const activeBtnIdIdx = scanningHtml.indexOf(
      'id="novedades-corner-scan-btn"',
    );
    const activeBtnStart = scanningHtml.lastIndexOf('<button', activeBtnIdIdx);
    const activeBtnEnd =
      scanningHtml.indexOf('</button>', activeBtnIdIdx) + '</button>'.length;
    const activeBtnSegment = scanningHtml.slice(activeBtnStart, activeBtnEnd);

    expect(activeBtnSegment).toContain(
      'class="novedades-corner-scan-btn is-scanning"',
    );
    expect(activeBtnSegment).not.toContain('title=');
    expect(scanningHtml).toContain('>Forzado<');

    // Verificación de las reglas CSS discretas en index.css
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const indexCssSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );
    expect(indexCssSource).toContain('.novedades-corner-wrap');
    expect(indexCssSource).toContain('.novedades-corner-scan-btn');
    expect(indexCssSource).toContain('@keyframes novedadesCornerSpin');
    expect(indexCssSource).toContain('.novedades-corner-key-popover');
    expect(indexCssSource).toContain('.novedades-corner-key-input');
    expect(indexCssSource).toContain('.novedades-corner-key-submit');
  });

  it('triggerForcedAntennasScan gestiona already_scanning, needs_token, POST workflow_dispatch (204 + estado optimista en QueryClient) y limpieza de token en 401', async () => {
    const { map: storageMap } = installMockLocalStorage();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    // 1. Si ya hay un escaneo activo (isCurrentlyScanning: true), devuelve already_scanning sin disparar red
    const alreadyRes = await triggerForcedAntennasScan({
      isCurrentlyScanning: true,
    });
    expect(alreadyRes).toEqual({ status: 'already_scanning' });
    expect(fetchSpy).not.toHaveBeenCalled();

    // 2. Sin token guardado ni suministrado, devuelve needs_token sin disparar red
    expect(getStoredScanDispatchToken()).toBe('');
    const needsTokenRes = await triggerForcedAntennasScan();
    expect(needsTokenRes).toEqual({ status: 'needs_token' });
    expect(fetchSpy).not.toHaveBeenCalled();

    // 3. Con token válido: envía POST a dispatches con Authorization Bearer y { ref: 'main' },
    //    guarda el token en localStorage, devuelve { status: 'dispatched', httpStatus: 204 }
    //    y actualiza inmediatamente ['scan-status'] en QueryClient
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const dispatchedRes = await triggerForcedAntennasScan({
      token: 'ghp_valid_token_abc123',
      totalAntennas: 62450,
      queryClient,
    });

    expect(dispatchedRes).toEqual({ status: 'dispatched', httpStatus: 204 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const [dispatchUrl, dispatchInit] = fetchSpy.mock.calls[0] ?? [];
    expect(String(dispatchUrl)).toContain(
      '/repos/lodix12/WEB-DE-ANTENAS/actions/workflows/update-and-deploy.yml/dispatches',
    );
    expect(dispatchInit?.method).toBe('POST');
    const sentHeaders = new Headers(dispatchInit?.headers);
    expect(sentHeaders.get('authorization')).toBe(
      'Bearer ghp_valid_token_abc123',
    );
    const sentBody = JSON.parse(String(dispatchInit?.body)) as Record<
      string,
      unknown
    >;
    expect(sentBody.ref).toBe('main');

    // Token persistido en localStorage y accesible para siguientes disparos sin reescribirlo
    expect(getStoredScanDispatchToken()).toBe('ghp_valid_token_abc123');
    expect(Array.from(storageMap.values())).toContain('ghp_valid_token_abc123');

    const optimisticStatus = queryClient.getQueryData<ScanStatusPayload>([
      'scan-status',
    ]);
    expect(optimisticStatus).toBeDefined();
    expect(optimisticStatus).toMatchObject({
      state: 'running',
      trigger: 'workflow_dispatch',
      phase: 'censo',
      recordNovedades: true,
    });
    expect(optimisticStatus?.totalAntennas).toBe(62450);

    // Mientras la ventana optimista sigue activa, evita disparar un segundo job duplicado
    const duplicateGuardRes = await triggerForcedAntennasScan({ queryClient });
    expect(duplicateGuardRes).toEqual({ status: 'already_scanning' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // 4. Ante HTTP 401 (con estado en reposo), limpia el token almacenado inválido y devuelve { status: 'unauthorized', httpStatus: 401 }
    resetScanProgressInternalCacheForTests();
    const idleQueryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    setStoredScanDispatchToken('ghp_expired_or_invalid_token');
    expect(getStoredScanDispatchToken()).toBe('ghp_expired_or_invalid_token');

    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'Bad credentials' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const unauthRes = await triggerForcedAntennasScan({
      queryClient: idleQueryClient,
    });
    expect(unauthRes).toEqual({ status: 'unauthorized', httpStatus: 401 });
    expect(getStoredScanDispatchToken()).toBe('');
    expect(storageMap.size).toBe(0);
  });

  it('mantiene ESCANEO EN VIVO sin cortes durante el arranque del runner, envía Bearer en lecturas API (5.000 req/h), filtra runs zombie en cola y bloquea retrocesos de caché CDN', async () => {
    installMockLocalStorage();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const baseNowMs = Date.now();
    const prevStartedIso = new Date(baseNowMs - 45 * 60_000).toISOString();
    const prevUpdatedIso = new Date(baseNowMs - 25 * 60_000).toISOString();
    const zombieQueuedIso = new Date(baseNowMs - 120 * 60_000).toISOString();
    const liveStartedIso = new Date(baseNowMs - 60_000).toISOString();
    const liveUpdatedIso = new Date(baseNowMs - 5_000).toISOString();

    const prevCompletedDoc: ScanStatusPayload = {
      schemaVersion: 2,
      state: 'completed',
      scanId: 'prev-scan-100',
      trigger: 'workflow_dispatch',
      recordNovedades: true,
      part: '1/2',
      phase: 'frecuencias',
      startedAt: prevStartedIso,
      updatedAt: prevUpdatedIso,
      censusBoxesVisited: 239,
      estimatedCensusBoxes: 239,
      discoveredAntennas: 62238,
      scannedAntennas: 62238,
      totalAntennas: 62238,
      percent: 100,
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['scan-status'], prevCompletedDoc);

    // 1. Disparo forzado exitoso
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const disp = await triggerForcedAntennasScan({
      token: 'Bearer github_pat_owner_token_5000',
      totalAntennas: 62238,
      queryClient,
    });
    expect(disp.status).toBe('dispatched');
    // Prefijo accidental "Bearer " eliminado al normalizar
    expect(getStoredScanDispatchToken()).toBe('github_pat_owner_token_5000');

    // 2. Sondeo #1 (T = +4 s): scan-status.json aún contiene prev-scan-100 (completed),
    //    pero /actions/runs muestra el nuevo run 900200 en progreso.
    //    Debe autenticar con Bearer y NO vaciar optimisticDispatchState prematuramente.
    let currentSha = 'sha-old-completed';
    let currentStatusDoc: ScanStatusPayload = prevCompletedDoc;
    const seenAuthHeaders: string[] = [];

    fetchSpy.mockImplementation(async (input, init) => {
      const url = String(input);
      const h = new Headers(init?.headers);
      if (url.includes('api.github.com')) {
        seenAuthHeaders.push(h.get('authorization') ?? '');
      }
      if (url.includes('/git/ref/heads/scan-status')) {
        return new Response(JSON.stringify({ object: { sha: currentSha } }), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            ETag: `"etag-${currentSha}"`,
            'X-RateLimit-Remaining': '4998',
          },
        });
      }
      if (url.includes(`/${currentSha}/scan-status.json`)) {
        return new Response(JSON.stringify(currentStatusDoc), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/actions/workflows/update-and-deploy.yml/runs')) {
        return new Response(
          JSON.stringify({
            workflow_runs: [
              {
                id: 900200,
                event: 'workflow_dispatch',
                status: 'in_progress',
                conclusion: null,
                created_at: new Date().toISOString(),
                run_started_at: new Date().toISOString(),
              },
              {
                id: 900001,
                event: 'workflow_dispatch',
                status: 'queued',
                conclusion: null,
                created_at: zombieQueuedIso,
              },
            ],
          }),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              'X-RateLimit-Remaining': '4997',
            },
          },
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const poll1 = await fetchLiveScanStatus();
    expect(poll1?.state).toBe('running');
    expect(seenAuthHeaders.every((a) => a === 'Bearer github_pat_owner_token_5000')).toBe(
      true,
    );

    // 3. Sondeo #2 (T = +10 s): scan-status.json SIGUE en prev-scan-100 mientras arranca Python,
    //    y /actions/runs está en enfriamiento (< 15 s). NO debe caer a "completed" ("En espera")!
    const poll2 = await fetchLiveScanStatus();
    expect(poll2?.state).toBe('running');
    expect(poll2?.scanId).not.toBe('prev-scan-100');

    // 4. Sondeo #3: Python publica el primer latido real del nuevo escaneo 900200 -> relevo limpio
    currentSha = 'sha-live-900200-1';
    currentStatusDoc = {
      schemaVersion: 2,
      state: 'running',
      scanId: '900200',
      trigger: 'workflow_dispatch',
      recordNovedades: true,
      part: '1/2',
      phase: 'frecuencias',
      startedAt: liveStartedIso,
      updatedAt: liveUpdatedIso,
      censusBoxesVisited: 239,
      estimatedCensusBoxes: 239,
      discoveredAntennas: 62238,
      scannedAntennas: 31119,
      totalAntennas: 62238,
      percent: 50,
      requestsPerSecond: 80,
    };

    const poll3 = await fetchLiveScanStatus();
    expect(poll3).toMatchObject({
      state: 'running',
      scanId: '900200',
      percent: 50,
    });

    // 5. Si por límite de cuota (403 + X-RateLimit-Remaining: 0) cae al respaldo CDN de raw.githubusercontent.com
    //    y Fastly devuelve una copia antigua (prev-scan-100 con updatedAt anterior), NO retrocede a completed!
    fetchSpy.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/git/ref/heads/scan-status')) {
        return new Response(JSON.stringify({ message: 'rate limit' }), {
          status: 403,
          headers: { 'X-RateLimit-Remaining': '0' },
        });
      }
      if (url.includes('/scan-status/scan-status.json')) {
        // Copia antigua cacheada por CDN (15:34 < 16:05)
        return new Response(JSON.stringify(prevCompletedDoc), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('Not found', { status: 404 });
    });

    const poll4 = await fetchLiveScanStatus();
    expect(poll4).toMatchObject({
      state: 'running',
      scanId: '900200',
      percent: 50,
    });

    // 6. En estado reposo, fetchLiveScanStatus consulta raw.githubusercontent.com sin llamar a api.github.com (/git/ref ni /actions/runs)
    resetScanProgressInternalCacheForTests();
    const idleRequestedUrls: string[] = [];
    fetchSpy.mockImplementation(async (input) => {
      const url = String(input);
      idleRequestedUrls.push(url);
      if (url.includes('/scan-status/scan-status.json')) {
        return new Response(JSON.stringify(prevCompletedDoc), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('Not found', { status: 404 });
    });

    const idlePoll = await fetchLiveScanStatus();
    expect(idlePoll?.state).toBe('completed');
    expect(idleRequestedUrls).toEqual([
      'https://raw.githubusercontent.com/lodix12/WEB-DE-ANTENAS/scan-status/scan-status.json',
    ]);
    expect(idleRequestedUrls.some((u) => u.includes('api.github.com'))).toBe(false);
  });

  it('ignora comprobaciones fugaces de schedule antes de las 00:05 o tras completar hoy y no oculta un escaneo activo debajo de un schedule omitido (<60s)', async () => {
    // 22:05 UTC en invierno (23:05 CET del día anterior) -> siempre se ignora un schedule de invierno previo a medianoche
    expect(
      shouldIgnoreScheduleWorkflowRun(
        Date.parse('2026-11-16T22:05:10Z'),
        null,
      ),
    ).toBe(true);

    // 23:03 UTC en invierno (00:03 CET, antes de las 00:05) -> también se ignora
    expect(
      shouldIgnoreScheduleWorkflowRun(
        Date.parse('2026-11-16T23:03:10Z'),
        null,
      ),
    ).toBe(true);

    // 23:05 UTC en invierno (00:05 CET del 17/11) sin escaneo de hoy >= 00:05 -> NO se ignora (es el escaneo diario real)
    const before0005Doc: ScanStatusPayload = {
      schemaVersion: 2,
      state: 'completed',
      scanId: 'manual-previous-evening',
      trigger: 'workflow_dispatch',
      recordNovedades: true,
      part: '1/2',
      phase: 'frecuencias',
      startedAt: '2026-11-16T22:38:51Z',
      updatedAt: '2026-11-16T22:54:40Z',
      censusBoxesVisited: 239,
      estimatedCensusBoxes: 239,
      discoveredAntennas: 62238,
      scannedAntennas: 62238,
      totalAntennas: 62238,
      percent: 100,
    };
    expect(
      shouldIgnoreScheduleWorkflowRun(
        Date.parse('2026-11-16T23:05:10Z'),
        before0005Doc,
      ),
    ).toBe(false);

    // 23:43 UTC (00:43 CET del 17/11) cuando el escaneo de las 23:05 UTC (00:05 CET) YA completó -> se ignora respaldo
    const done0005Doc: ScanStatusPayload = {
      ...before0005Doc,
      scanId: 'daily-0005',
      trigger: 'schedule',
      startedAt: '2026-11-16T23:05:05Z',
      updatedAt: '2026-11-16T23:20:00Z',
    };
    expect(
      shouldIgnoreScheduleWorkflowRun(
        Date.parse('2026-11-16T23:43:10Z'),
        done0005Doc,
      ),
    ).toBe(true);

    // Verano CEST (UTC+2): 22:05 UTC = 00:05 CEST del 15/07 -> NO se ignora si no hay escaneo hoy
    expect(
      shouldIgnoreScheduleWorkflowRun(
        Date.parse('2026-07-14T22:05:10Z'),
        null,
      ),
    ).toBe(false);

    // Verano CEST: 23:23 UTC (01:23 CEST) cuando el de las 22:05 UTC (00:05 CEST) YA completó -> se ignora respaldo
    const doneSummer0005Doc: ScanStatusPayload = {
      ...done0005Doc,
      scanId: 'daily-summer-0005',
      startedAt: '2026-07-14T22:05:05Z',
      updatedAt: '2026-07-14T22:22:00Z',
    };
    expect(
      shouldIgnoreScheduleWorkflowRun(
        Date.parse('2026-07-14T23:23:10Z'),
        doneSummer0005Doc,
      ),
    ).toBe(true);

    // Bajo optimisticDispatchState, si un respaldo `schedule` fugaz (<60s) terminó encima de un escaneo `in_progress`, sigue adoptando el activo 950001
    installMockLocalStorage();
    resetScanProgressInternalCacheForTests();
    const nowIso = new Date().toISOString();
    const fiveSecAgoIso = new Date(Date.now() - 5_000).toISOString();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const dispatched = await triggerForcedAntennasScan({
      token: 'ghp_test_optimistic_schedule_guard',
      totalAntennas: 62238,
    });
    expect(dispatched.status).toBe('dispatched');

    fetchSpy.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/git/ref/heads/scan-status')) {
        return new Response(JSON.stringify({ object: { sha: 'sha-old' } }), {
          status: 200,
          headers: { 'X-RateLimit-Remaining': '58' },
        });
      }
      if (url.includes('/sha-old/scan-status.json')) {
        return new Response(JSON.stringify(before0005Doc), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/actions/workflows/update-and-deploy.yml/runs')) {
        return new Response(
          JSON.stringify({
            workflow_runs: [
              {
                id: 950002,
                event: 'schedule',
                status: 'completed',
                conclusion: 'success',
                created_at: fiveSecAgoIso,
                updated_at: nowIso,
              },
              {
                id: 950001,
                event: 'workflow_dispatch',
                status: 'in_progress',
                conclusion: null,
                created_at: fiveSecAgoIso,
                run_started_at: fiveSecAgoIso,
              },
            ],
          }),
          {
            status: 200,
            headers: { 'X-RateLimit-Remaining': '57' },
          },
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const detected = await fetchLiveScanStatus();
    expect(detected?.state).toBe('running');
    expect(detected?.scanId).toBe('950001');
    fetchSpy.mockRestore();
  });

  it('Cambio #5 y #4c: 0 llamadas a api.github.com en reposo, raw sin ?t= (cache: no-cache), refetchInterval=false con/sin PAT, escalado inmediato en running, fallback ante fallo de raw, latido estancado > 6 min y topes de interpolación 25 s / 60 s', async () => {
    installMockLocalStorage();
    resetScanProgressInternalCacheForTests();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const baseNowMs = Date.now();
    const completedDoc: ScanStatusPayload = {
      schemaVersion: 2,
      state: 'completed',
      scanId: 'scan-idle-1',
      trigger: 'workflow_dispatch',
      recordNovedades: true,
      part: '1/2',
      phase: 'frecuencias',
      startedAt: new Date(baseNowMs - 40 * 60_000).toISOString(),
      updatedAt: new Date(baseNowMs - 20 * 60_000).toISOString(),
      censusBoxesVisited: 239,
      estimatedCensusBoxes: 239,
      discoveredAntennas: 61170,
      scannedAntennas: 61170,
      totalAntennas: 61170,
      percent: 100,
    };

    // 1. refetchInterval === false en reposo tanto SIN PAT como CON PAT (decisión 5a-C)
    clearStoredScanDispatchToken();
    expect(computeScanStatusRefetchInterval(null)).toBe(false);
    expect(computeScanStatusRefetchInterval(completedDoc)).toBe(false);
    expect(
      computeScanStatusRefetchInterval({ ...completedDoc, state: 'stopped' }),
    ).toBe(false);
    expect(
      computeScanStatusRefetchInterval({ ...completedDoc, state: 'idle' }),
    ).toBe(false);
    expect(
      computeScanStatusRefetchInterval({ ...completedDoc, state: 'running' }),
    ).toBe(15_000);

    setStoredScanDispatchToken('ghp_saved_owner_pat');
    expect(computeScanStatusRefetchInterval(null)).toBe(false);
    expect(computeScanStatusRefetchInterval(completedDoc)).toBe(false);
    expect(
      computeScanStatusRefetchInterval({ ...completedDoc, state: 'running' }),
    ).toBe(8_000);
    expect(
      computeScanStatusRefetchInterval({ ...completedDoc, state: 'handoff' }),
    ).toBe(8_000);
    clearStoredScanDispatchToken();

    // 2. Arranque en frío / reposo: llama a raw SIN ?t= y con cache: 'no-cache'; 0 llamadas a api.github.com
    const seenCalls: Array<{ url: string; cache?: RequestCache }> = [];
    fetchSpy.mockImplementation(async (input, init) => {
      const url = String(input);
      seenCalls.push({ url, cache: init?.cache });
      if (
        url ===
        'https://raw.githubusercontent.com/lodix12/WEB-DE-ANTENAS/scan-status/scan-status.json'
      ) {
        return new Response(JSON.stringify(completedDoc), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('Unexpected call', { status: 500 });
    });

    const firstIdle = await fetchLiveScanStatus();
    expect(firstIdle).toEqual(completedDoc);
    expect(seenCalls).toEqual([
      {
        url: 'https://raw.githubusercontent.com/lodix12/WEB-DE-ANTENAS/scan-status/scan-status.json',
        cache: 'no-cache',
      },
    ]);
    expect(seenCalls.some((c) => c.url.includes('?t='))).toBe(false);
    expect(seenCalls.some((c) => c.url.includes('api.github.com'))).toBe(false);

    // 3. Si raw en reposo descubre state='running', escala de inmediato en la misma llamada a git/ref + raw/${sha}
    const rawRunningDoc: ScanStatusPayload = {
      ...completedDoc,
      state: 'running',
      scanId: 'scan-live-2',
      phase: 'frecuencias',
      startedAt: new Date(baseNowMs - 60_000).toISOString(),
      updatedAt: new Date(baseNowMs - 20_000).toISOString(),
      scannedAntennas: 10_000,
      percent: 16.35,
      requestsPerSecond: 60,
    };
    const pinnedNewerDoc: ScanStatusPayload = {
      ...rawRunningDoc,
      updatedAt: new Date(baseNowMs - 2_000).toISOString(),
      scannedAntennas: 15_000,
      percent: 24.52,
    };

    const upgradeUrls: string[] = [];
    fetchSpy.mockImplementation(async (input) => {
      const url = String(input);
      upgradeUrls.push(url);
      if (
        url ===
        'https://raw.githubusercontent.com/lodix12/WEB-DE-ANTENAS/scan-status/scan-status.json'
      ) {
        return new Response(JSON.stringify(rawRunningDoc), { status: 200 });
      }
      if (url.includes('/git/ref/heads/scan-status')) {
        return new Response(
          JSON.stringify({ object: { sha: 'sha-live-upgrade' } }),
          {
            status: 200,
            headers: { 'X-RateLimit-Remaining': '59' },
          },
        );
      }
      if (url.includes('/sha-live-upgrade/scan-status.json')) {
        return new Response(JSON.stringify(pinnedNewerDoc), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    const upgraded = await fetchLiveScanStatus();
    expect(upgraded).toEqual(pinnedNewerDoc);
    expect(upgradeUrls).toEqual([
      'https://raw.githubusercontent.com/lodix12/WEB-DE-ANTENAS/scan-status/scan-status.json',
      'https://api.github.com/repos/lodix12/WEB-DE-ANTENAS/git/ref/heads/scan-status',
      'https://raw.githubusercontent.com/lodix12/WEB-DE-ANTENAS/sha-live-upgrade/scan-status.json',
    ]);

    // 4. Transición running -> completed vuelve a modo reposo (0 llamadas a api.github.com) y rechaza copias viejas CDN
    const completedNewDoc: ScanStatusPayload = {
      ...pinnedNewerDoc,
      state: 'completed',
      updatedAt: new Date(baseNowMs + 5_000).toISOString(),
      scannedAntennas: 61170,
      percent: 100,
    };
    fetchSpy.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/git/ref/heads/scan-status')) {
        return new Response(
          JSON.stringify({ object: { sha: 'sha-completed-2' } }),
          { status: 200, headers: { 'X-RateLimit-Remaining': '58' } },
        );
      }
      if (url.includes('/sha-completed-2/scan-status.json')) {
        return new Response(JSON.stringify(completedNewDoc), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });
    const completedTransition = await fetchLiveScanStatus();
    expect(completedTransition?.state).toBe('completed');

    // Siguiente poll en reposo: aunque Fastly devuelva rawRunningDoc más antiguo, pickFresherScanPayload mantiene completedNewDoc con 0 api.github.com
    const postCompleteUrls: string[] = [];
    fetchSpy.mockImplementation(async (input) => {
      const url = String(input);
      postCompleteUrls.push(url);
      if (url.includes('/scan-status/scan-status.json')) {
        return new Response(JSON.stringify(rawRunningDoc), { status: 200 });
      }
      return new Response('Unexpected', { status: 500 });
    });
    const postCompleteIdle = await fetchLiveScanStatus();
    expect(postCompleteIdle?.state).toBe('completed');
    expect(postCompleteIdle?.scanId).toBe('scan-live-2');
    expect(postCompleteUrls.some((u) => u.includes('api.github.com'))).toBe(
      false,
    );

    // 5. Fallback a api.github.com SOLO cuando falla raw.githubusercontent.com en reposo (decisión 5b-A)
    resetScanProgressInternalCacheForTests();
    const fallbackUrls: string[] = [];
    fetchSpy.mockImplementation(async (input) => {
      const url = String(input);
      fallbackUrls.push(url);
      if (url.includes('/scan-status/scan-status.json')) {
        return new Response('CDN Error', { status: 503 });
      }
      if (url.includes('/git/ref/heads/scan-status')) {
        return new Response(
          JSON.stringify({ object: { sha: 'sha-fallback-ok' } }),
          { status: 200, headers: { 'X-RateLimit-Remaining': '57' } },
        );
      }
      if (url.includes('/sha-fallback-ok/scan-status.json')) {
        return new Response(JSON.stringify(completedDoc), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });
    const recoveredFromRawFailure = await fetchLiveScanStatus();
    expect(recoveredFromRawFailure).toEqual(completedDoc);
    expect(fallbackUrls).toEqual([
      'https://raw.githubusercontent.com/lodix12/WEB-DE-ANTENAS/scan-status/scan-status.json',
      'https://api.github.com/repos/lodix12/WEB-DE-ANTENAS/git/ref/heads/scan-status',
      'https://raw.githubusercontent.com/lodix12/WEB-DE-ANTENAS/sha-fallback-ok/scan-status.json',
    ]);

    // 6. Latido estancado (> 6 min) en running sigue consultando /actions/runs y pasa a 'stopped' si ya no hay run activo
    resetScanProgressInternalCacheForTests();
    const staleRunningDoc: ScanStatusPayload = {
      ...rawRunningDoc,
      scanId: 'scan-stale-3',
      updatedAt: new Date(Date.now() - 8 * 60_000).toISOString(),
    };
    const staleUrls: string[] = [];
    fetchSpy.mockImplementation(async (input) => {
      const url = String(input);
      staleUrls.push(url);
      if (url.includes('/scan-status/scan-status.json')) {
        return new Response(JSON.stringify(staleRunningDoc), { status: 200 });
      }
      if (url.includes('/git/ref/heads/scan-status')) {
        return new Response(JSON.stringify({ object: { sha: 'sha-stale' } }), {
          status: 200,
          headers: { 'X-RateLimit-Remaining': '56' },
        });
      }
      if (url.includes('/sha-stale/scan-status.json')) {
        return new Response(JSON.stringify(staleRunningDoc), { status: 200 });
      }
      if (url.includes('/actions/workflows/update-and-deploy.yml/runs')) {
        return new Response(JSON.stringify({ workflow_runs: [] }), {
          status: 200,
          headers: { 'X-RateLimit-Remaining': '55' },
        });
      }
      return new Response('Not found', { status: 404 });
    });
    const staleChecked = await fetchLiveScanStatus();
    expect(staleChecked?.state).toBe('stopped');
    expect(staleUrls.some((u) => u.includes('/actions/workflows/'))).toBe(true);

    // 6b. Reenfocar dentro del cooldown de 2 min con el mismo updatedAt/scanId conserva 'stopped' y hace 0 llamadas a api.github.com
    staleUrls.length = 0;
    const refocusedStopped = await fetchLiveScanStatus();
    expect(refocusedStopped?.state).toBe('stopped');
    expect(refocusedStopped?.scanId).toBe('scan-stale-3');
    expect(staleUrls).toEqual([
      'https://raw.githubusercontent.com/lodix12/WEB-DE-ANTENAS/scan-status/scan-status.json',
    ]);
    expect(staleUrls.some((u) => u.includes('api.github.com'))).toBe(false);
    expect(computeScanStatusRefetchInterval(refocusedStopped)).toBe(false);

    // 7. Topes de interpolación a 1 Hz ampliados a 25 s (censo, schemaVersion >= 2) y 60 s (frecuencias, requestsPerSecond > 0)
    const t0 = Date.parse('2026-11-30T10:00:00Z');
    const censoV2Doc: ScanStatusPayload = {
      schemaVersion: 2,
      state: 'running',
      scanId: 'scan-interp-censo',
      trigger: 'workflow_dispatch',
      recordNovedades: true,
      part: '1/2',
      phase: 'censo',
      startedAt: '2026-11-30T09:59:50Z',
      updatedAt: '2026-11-30T10:00:00Z',
      censusBoxesVisited: 10,
      estimatedCensusBoxes: 239,
      discoveredAntennas: 0,
      scannedAntennas: 0,
      totalAntennas: 61170,
      percent: 0.01,
      requestsPerSecond: 4,
    };
    const censoAt20 = computeInterpolatedScanMetrics(censoV2Doc, t0 + 20_000, 61170);
    const censoAt25 = computeInterpolatedScanMetrics(censoV2Doc, t0 + 25_000, 61170);
    const censoAt40 = computeInterpolatedScanMetrics(censoV2Doc, t0 + 40_000, 61170);
    expect(censoAt20.censusBoxesVisited).toBe(90); // 10 + 20 * 4
    expect(censoAt25.censusBoxesVisited).toBe(110); // 10 + 25 * 4
    expect(censoAt40.censusBoxesVisited).toBe(110); // Tope estricto en 25 s

    const freqFastDoc: ScanStatusPayload = {
      ...censoV2Doc,
      phase: 'frecuencias',
      censusBoxesVisited: 239,
      scannedAntennas: 1000,
      percent: 1.63,
      requestsPerSecond: 100, // 100 * 0.9 = 90 antenas/s
    };
    const freqAt25 = computeInterpolatedScanMetrics(freqFastDoc, t0 + 25_000, 61170);
    const freqAt60 = computeInterpolatedScanMetrics(freqFastDoc, t0 + 60_000, 61170);
    const freqAt75 = computeInterpolatedScanMetrics(freqFastDoc, t0 + 75_000, 61170);
    expect(freqAt25.scannedAntennas).toBe(3250); // 1000 + 25 * 90
    expect(freqAt60.scannedAntennas).toBe(6400); // 1000 + 60 * 90
    expect(freqAt75.scannedAntennas).toBe(6400); // Tope estricto en 60 s

    fetchSpy.mockRestore();
  });
});

describe('Conteo exacto hasta la unidad en clústeres del mapa sin redondeo', () => {
  function flattenExpressionTokens(expr: unknown): (string | number | boolean)[] {
    if (Array.isArray(expr)) {
      const acc: (string | number | boolean)[] = [];
      for (let i = 0; i < expr.length; i++) {
        acc.push(...flattenExpressionTokens(expr[i]));
      }
      return acc;
    }
    if (
      typeof expr === 'string' ||
      typeof expr === 'number' ||
      typeof expr === 'boolean'
    ) {
      return [expr];
    }
    return [];
  }

  function evaluateNumericStepExpr(expr: unknown, countValue: number): number {
    if (!Array.isArray(expr) || expr[0] !== 'step' || expr.length < 3) {
      throw new Error('Se esperaba una expresión MapLibre ["step", input, default, ...]');
    }
    let result = Number(expr[2]);
    for (let i = 3; i + 1 < expr.length; i += 2) {
      const stopThreshold = Number(expr[i]);
      const stopOutput = Number(expr[i + 1]);
      if (countValue >= stopThreshold) {
        result = stopOutput;
      } else {
        break;
      }
    }
    return result;
  }

  it('construye la expresión WebGL exacta hasta la unidad sin step, concat, sufijo k ni divisiones por 100 o 1000', () => {
    const exactCountExpr = AntenasMapModule.buildClusterExactCountExpr();
    expect(exactCountExpr).toEqual([
      'round',
      ['coalesce', ['get', 'stationSum'], ['get', 'point_count']],
    ]);

    const textFieldExpr = AntenasMapModule.buildClusterCountTextFieldExpr();
    expect(textFieldExpr).toEqual([
      'to-string',
      ['round', ['coalesce', ['get', 'stationSum'], ['get', 'point_count']]],
    ]);

    const tokens = flattenExpressionTokens(textFieldExpr);
    expect(tokens).not.toContain('step');
    expect(tokens).not.toContain('concat');
    expect(tokens).not.toContain('number-format');
    expect(tokens).not.toContain('k');
    expect(tokens).not.toContain('K');
    expect(tokens).not.toContain('/');
    expect(tokens).not.toContain(100);
    expect(tokens).not.toContain(1000);
  });

  it('configura stationSum en clusterProperties y conecta LAYER_CLUSTER_COUNT sin redondeo k en AntenasMap.tsx', () => {
    expect(antenasMapRawSource).toContain('stationCount: site.members.length');
    expect(antenasMapRawSource).toMatch(
      /clusterProperties:\s*\{\s*stationSum:\s*\['\+',\s*\['get',\s*'stationCount'\]\]/,
    );

    expect(antenasMapRawSource).toMatch(
      /id:\s*LAYER_CLUSTERS[\s\S]*?'circle-radius':\s*buildClusterCircleRadiusExpr\(\)/,
    );

    const clusterCountLayerMatch = antenasMapRawSource.match(
      /id:\s*LAYER_CLUSTER_COUNT[\s\S]*?paint:\s*\{[\s\S]*?\}/,
    );
    expect(clusterCountLayerMatch).not.toBeNull();
    const clusterCountLayerBlock = clusterCountLayerMatch?.[0] ?? '';

    expect(clusterCountLayerBlock).toContain(
      "'text-field': buildClusterCountTextFieldExpr()",
    );
    expect(clusterCountLayerBlock).toContain(
      "'text-size': buildClusterCountTextSizeExpr()",
    );
    expect(clusterCountLayerBlock).toMatch(/'text-allow-overlap':\s*true/);
    expect(clusterCountLayerBlock).toMatch(/'text-ignore-placement':\s*true/);

    // Regresión estructural: prohibido truncar o abreviar miles con 'k' o dividir entre 100
    expect(antenasMapRawSource).not.toContain("['/', clusterCountExpr, 100]");
    expect(antenasMapRawSource).not.toContain('point_count_abbreviated');
    expect(clusterCountLayerBlock).not.toContain("'concat'");
    expect(clusterCountLayerBlock).not.toMatch(/['"]k['"]/i);
  });

  it('evaluateClusterCountLabel devuelve cadenas enteras exactas hasta la unidad con stationSum (incluyendo emplazamientos < 18 m) y con fallback a point_count', () => {
    const exactUnitCounts = [2, 49, 999, 1000, 1247, 5893, 15482, 62238];

    for (const exactCount of exactUnitCounts) {
      const reducedPointCount = Math.max(1, Math.floor(exactCount * 0.78));
      const withStationSum = AntenasMapModule.evaluateClusterCountLabel({
        stationSum: exactCount,
        point_count: reducedPointCount,
      });
      expect(withStationSum).toBe(String(exactCount));
      expect(withStationSum).toMatch(/^\d+$/);
      expect(withStationSum).not.toContain('k');
      expect(withStationSum).not.toContain('.');
      expect(withStationSum).not.toContain(',');

      const fallbackPointCount = AntenasMapModule.evaluateClusterCountLabel({
        point_count: exactCount,
      });
      expect(fallbackPointCount).toBe(String(exactCount));
    }

    // Caso representativo de emplazamientos compartidos (< 18 m) donde stationSum > point_count
    expect(
      AntenasMapModule.evaluateClusterCountLabel({
        stationSum: 1247,
        point_count: 983,
      }),
    ).toBe('1247');

    // Redondeo defensivo ante posible ruido en coma flotante de WebGL y valores ausentes/no finitos
    expect(
      AntenasMapModule.evaluateClusterCountLabel({
        stationSum: 1246.9999999,
        point_count: 983,
      }),
    ).toBe('1247');
    expect(
      AntenasMapModule.evaluateClusterCountLabel({
        stationSum: Number.NaN,
        point_count: 15482,
      }),
    ).toBe('15482');
    expect(AntenasMapModule.evaluateClusterCountLabel({})).toBe('0');
    expect(
      AntenasMapModule.evaluateClusterCountLabel({ stationSum: -4 }),
    ).toBe('0');
  });

  it('groupColocatedAntennasForMap conserva la suma exacta de antenas hasta la unidad (stationCount) en datasets mixtos con emplazamientos compartidos < 18 m y estaciones individuales', () => {
    const makeStation = (
      id: string,
      gid: string,
      op: OperatorKey,
      lat: number,
      lon: number,
    ): AntennaRecord => ({
      id,
      gid,
      op,
      opRaw: OPERATOR_META[op].name,
      lat,
      lon,
      dir: 'CALLE PRUEBA 1',
      mun: 'MADRID',
      prov: 'MADRID',
    });

    const mixedAntenas: AntennaRecord[] = [];

    // 1. 120 emplazamientos tri-operador (< 18 m: ~10 m de separación) => 360 antenas reales en 120 puntos GeoJSON
    for (let i = 0; i < 120; i++) {
      const baseLat = 40.0 + i * 0.01;
      const baseLon = -3.9 + (i % 10) * 0.01;
      mixedAntenas.push(
        makeStation(`TRI-MOV-${i}`, `2801${i}`, 'movistar', baseLat, baseLon),
        makeStation(
          `TRI-ORA-${i}`,
          `2802${i}`,
          'orange',
          baseLat + 0.00005,
          baseLon + 0.00004,
        ),
        makeStation(
          `TRI-DIG-${i}`,
          `2803${i}`,
          'digi',
          baseLat - 0.00004,
          baseLon + 0.00005,
        ),
      );
    }

    // 2. 24 emplazamientos bi-operador (< 18 m: ~6 m de separación) => 48 antenas reales en 24 puntos GeoJSON
    for (let i = 0; i < 24; i++) {
      const baseLat = 41.5 + i * 0.01;
      const baseLon = 2.0 + (i % 8) * 0.01;
      mixedAntenas.push(
        makeStation(`BI-VOD-${i}`, `0801${i}`, 'vodafone', baseLat, baseLon),
        makeStation(
          `BI-ORA-${i}`,
          `0802${i}`,
          'orange',
          baseLat + 0.00004,
          baseLon - 0.00004,
        ),
      );
    }

    // 3. Pareja de Telefónica/Movistar a < 18 m (~11 m): NUNCA se fusionan entre sí => 2 antenas en 2 puntos
    mixedAntenas.push(
      makeStation('MOV-PAIR-A', '460001', 'movistar', 39.4699, -0.3763),
      makeStation('MOV-PAIR-B', '460002', 'movistar', 39.47, -0.3763),
    );

    // 4. 837 estaciones individuales aisladas (> 1 km entre sí) => 837 antenas en 837 puntos GeoJSON
    // Total exacto = 360 + 48 + 2 + 837 = 1247 antenas reales en 120 + 24 + 2 + 837 = 983 puntos GeoJSON
    const singleOps: OperatorKey[] = [
      'movistar',
      'orange',
      'vodafone',
      'digi',
      'otros',
    ];
    for (let i = 0; i < 837; i++) {
      const op = singleOps[i % singleOps.length];
      const lat = 36.5 + Math.floor(i / 30) * 0.05;
      const lon = -6.0 + (i % 30) * 0.05;
      mixedAntenas.push(makeStation(`SINGLE-${i}`, `419${i}`, op, lat, lon));
    }

    expect(mixedAntenas).toHaveLength(1247);

    const groupedSites = groupColocatedAntennasForMap(
      mixedAntenas,
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
    );
    expect(groupedSites).toHaveLength(983);

    const multiOpSites = groupedSites.filter((s) => s.isMultiOperator);
    expect(multiOpSites).toHaveLength(144);

    // Suma exacta de `stationCount` (`site.members.length`) agregada en `stationSum` por MapLibre
    const stationSumAcrossSites = groupedSites.reduce(
      (sum, site) => sum + site.members.length,
      0,
    );
    expect(stationSumAcrossSites).toBe(1247);
    expect(stationSumAcrossSites).toBe(mixedAntenas.length);

    expect(
      AntenasMapModule.evaluateClusterCountLabel({
        stationSum: stationSumAcrossSites,
        point_count: groupedSites.length,
      }),
    ).toBe('1247');
  });

  it('escala limpiamente circle-radius y text-size hasta conteos exactos de 4 y 5 cifras (10000 -> radio 34 / diámetro 68 px vs text-size 11.5 px)', () => {
    const exactCountExpr = AntenasMapModule.buildClusterExactCountExpr();
    const radiusExpr = AntenasMapModule.buildClusterCircleRadiusExpr();
    const textSizeExpr = AntenasMapModule.buildClusterCountTextSizeExpr();

    expect(radiusExpr).toEqual([
      'step',
      exactCountExpr,
      15.5,
      50,
      19,
      250,
      23,
      1000,
      27.5,
      5000,
      31,
      10000,
      34,
    ]);

    expect(textSizeExpr).toEqual([
      'step',
      exactCountExpr,
      11,
      250,
      11.5,
    ]);

    const expectedScale: {
      count: number;
      radius: number;
      textSize: number;
    }[] = [
      { count: 2, radius: 15.5, textSize: 11 },
      { count: 49, radius: 15.5, textSize: 11 },
      { count: 50, radius: 19, textSize: 11 },
      { count: 249, radius: 19, textSize: 11 },
      { count: 250, radius: 23, textSize: 11.5 },
      { count: 999, radius: 23, textSize: 11.5 },
      { count: 1000, radius: 27.5, textSize: 11.5 },
      { count: 1247, radius: 27.5, textSize: 11.5 },
      { count: 4999, radius: 27.5, textSize: 11.5 },
      { count: 5000, radius: 31, textSize: 11.5 },
      { count: 5893, radius: 31, textSize: 11.5 },
      { count: 9999, radius: 31, textSize: 11.5 },
      { count: 10000, radius: 34, textSize: 11.5 },
      { count: 15482, radius: 34, textSize: 11.5 },
      { count: 62238, radius: 34, textSize: 11.5 },
    ];

    for (const { count, radius, textSize } of expectedScale) {
      const actualRadius = evaluateNumericStepExpr(radiusExpr, count);
      const actualTextSize = evaluateNumericStepExpr(textSizeExpr, count);
      expect(actualRadius).toBe(radius);
      expect(actualTextSize).toBe(textSize);

      const label = AntenasMapModule.evaluateClusterCountLabel({
        stationSum: count,
      });
      const diameterPx = actualRadius * 2;
      // Ancho estimado conservador de dígitos tabulares en Noto Sans Regular (~0.62 * fontSize por dígito)
      const estimatedLabelWidthPx = label.length * actualTextSize * 0.62;
      expect(diameterPx - estimatedLabelWidthPx).toBeGreaterThanOrEqual(14);
    }

    // Verificación explícita de 5 dígitos (10000+): radio 34 px -> diámetro 68 px frente a text-size 11.5 px
    expect(evaluateNumericStepExpr(radiusExpr, 10000) * 2).toBe(68);
    expect(evaluateNumericStepExpr(textSizeExpr, 10000)).toBe(11.5);
  });
});

describe('Tabla Novedades compacta, frecuencia inicio/fin en dos líneas, divisores verticales y agrupación antena nueva + frecuencias', () => {
  it('splitFrequencyRangeLines y splitScanDateTimeLines dividen rangos MHz/GHz y fecha/hora en dos líneas compactas', () => {
    expect(splitFrequencyRangeLines('3460.00 - 3600.00 MHz')).toEqual({
      start: '3460.00 MHz',
      end: '3600.00 MHz',
    });

    expect(splitFrequencyRangeLines('26.50 - 27.50 GHz')).toEqual({
      start: '26.50 GHz',
      end: '27.50 GHz',
    });

    expect(splitFrequencyRangeLines('26.50 – 27.50 ghz')).toEqual({
      start: '26.50 GHz',
      end: '27.50 GHz',
    });

    expect(splitFrequencyRangeLines('758.00 - 768.00')).toEqual({
      start: '758.00 MHz',
      end: '768.00 MHz',
    });

    expect(splitFrequencyRangeLines('26 GHz')).toEqual({
      start: '26 GHz',
      end: null,
    });

    expect(splitFrequencyRangeLines('')).toEqual({
      start: '—',
      end: null,
    });
    expect(splitFrequencyRangeLines('   ')).toEqual({
      start: '—',
      end: null,
    });

    expect(splitScanDateTimeLines('15/11/2026 18:04:27')).toEqual({
      datePart: '15/11/2026',
      timePart: '18:04:27',
    });
    expect(splitScanDateTimeLines('15/11/2026')).toEqual({
      datePart: '15/11/2026',
      timePart: null,
    });
    expect(splitScanDateTimeLines('')).toEqual({
      datePart: '—',
      timePart: null,
    });

    expect(
      getNovedadAntennaGroupKey({
        antennaId: 'DIGI SPAIN TELECOM, S.L.U. - 2809001',
        op: 'digi',
        codigo: '2809001',
      }),
    ).toBe('DIGI SPAIN TELECOM, S.L.U. - 2809001');
    expect(
      getNovedadAntennaGroupKey({
        antennaId: '   ',
        op: 'digi',
        codigo: '2809001',
      }),
    ).toBe('digi::2809001');
  });

  it('orderNovedadesGroupedByNewAntenna intercala cada antena nueva seguida inmediatamente por sus frecuencias asociadas y deja al final las frecuencias de antenas ya existentes', () => {
    const scrambledInput: NovedadRecord[] = [
      // Frecuencia de antena existente (Vodafone) puesta primero en la entrada desordenada
      {
        id: 'freq::VOD-EXIST-0800100::3500',
        tipo: 'frecuencia',
        op: 'vodafone',
        opRaw: 'VODAFONE ESPAÑA, S.A.U.',
        codigo: '0800100',
        antennaId: 'VODAFONE ESPAÑA, S.A.U. - 0800100',
        codigoBanda: 'B-VOD-3500',
        frecuencia: '3710.00 - 3800.00 MHz',
        ubicacion: 'BARCELONA',
        prov: 'BARCELONA',
        scannedAt: '2026-11-16T18:09:00Z',
        fecha: '16/11/2026 19:09:00',
      },
      // Antena nueva 2 (Orange, escaneada antes que Antena nueva 1)
      {
        id: 'antena::ORA-NEW-4600200',
        tipo: 'antena',
        op: 'orange',
        opRaw: 'ORANGE ESPAGNE, S.A.U.',
        codigo: '4600200',
        antennaId: 'ORANGE ESPAGNE, S.A.U. - 4600200',
        codigoBanda: '',
        frecuencia: '',
        ubicacion: 'VALENCIA',
        prov: 'VALENCIA',
        scannedAt: '2026-11-16T18:03:00Z',
        fecha: '16/11/2026 19:03:00',
      },
      // Antena nueva 1 (DIGI, más reciente)
      {
        id: 'antena::DIGI-NEW-2809500',
        tipo: 'antena',
        op: 'digi',
        opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
        codigo: '2809500',
        antennaId: 'DIGI SPAIN TELECOM, S.L.U. - 2809500',
        codigoBanda: '',
        frecuencia: '',
        ubicacion: 'MADRID',
        prov: 'MADRID',
        scannedAt: '2026-11-16T18:06:00Z',
        fecha: '16/11/2026 19:06:00',
      },
      // Frecuencias asociadas a Antena nueva 1 en orden inverso de banda (2600 antes de 1800)
      {
        id: 'freq::DIGI-NEW-2809500::2600',
        tipo: 'frecuencia',
        op: 'digi',
        opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
        codigo: '2809500',
        antennaId: 'DIGI SPAIN TELECOM, S.L.U. - 2809500',
        codigoBanda: 'DG-2600',
        frecuencia: '2620.00 - 2640.00 MHz',
        ubicacion: 'MADRID',
        prov: 'MADRID',
        scannedAt: '2026-11-16T18:06:02Z',
        fecha: '16/11/2026 19:06:02',
      },
      // Frecuencia de otra antena existente (Movistar)
      {
        id: 'freq::MOV-EXIST-2800001::700',
        tipo: 'frecuencia',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        codigo: '2800001',
        antennaId: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001',
        codigoBanda: 'M-700',
        frecuencia: '758.00 - 768.00 MHz',
        ubicacion: 'MADRID',
        prov: 'MADRID',
        scannedAt: '2026-11-16T18:08:00Z',
        fecha: '16/11/2026 19:08:00',
      },
      // Frecuencias asociadas a Antena nueva 2 (26 GHz y 800 MHz mezcladas)
      {
        id: 'freq::ORA-NEW-4600200::26GHZ',
        tipo: 'frecuencia',
        op: 'orange',
        opRaw: 'ORANGE ESPAGNE, S.A.U.',
        codigo: '4600200',
        antennaId: 'ORANGE ESPAGNE, S.A.U. - 4600200',
        codigoBanda: 'OR-26G',
        frecuencia: '26.50 - 27.50 GHz',
        ubicacion: 'VALENCIA',
        prov: 'VALENCIA',
        scannedAt: '2026-11-16T18:03:05Z',
        fecha: '16/11/2026 19:03:05',
      },
      {
        id: 'freq::DIGI-NEW-2809500::1800',
        tipo: 'frecuencia',
        op: 'digi',
        opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
        codigo: '2809500',
        antennaId: 'DIGI SPAIN TELECOM, S.L.U. - 2809500',
        codigoBanda: 'DG-1800',
        frecuencia: '1805.00 - 1825.00 MHz',
        ubicacion: 'MADRID',
        prov: 'MADRID',
        scannedAt: '2026-11-16T18:06:01Z',
        fecha: '16/11/2026 19:06:01',
      },
      {
        id: 'freq::ORA-NEW-4600200::800',
        tipo: 'frecuencia',
        op: 'orange',
        opRaw: 'ORANGE ESPAGNE, S.A.U.',
        codigo: '4600200',
        antennaId: 'ORANGE ESPAGNE, S.A.U. - 4600200',
        codigoBanda: 'OR-800',
        frecuencia: '791.00 - 801.00 MHz',
        ubicacion: 'VALENCIA',
        prov: 'VALENCIA',
        scannedAt: '2026-11-16T18:03:04Z',
        fecha: '16/11/2026 19:03:04',
      },
      //Segunda frecuencia de la antena existente Vodafone (700 MHz debe ir antes de 3500 MHz dentro del grupo Vodafone)
      {
        id: 'freq::VOD-EXIST-0800100::700',
        tipo: 'frecuencia',
        op: 'vodafone',
        opRaw: 'VODAFONE ESPAÑA, S.A.U.',
        codigo: '0800100',
        antennaId: 'VODAFONE ESPAÑA, S.A.U. - 0800100',
        codigoBanda: 'B-VOD-700',
        frecuencia: '768.00 - 778.00 MHz',
        ubicacion: 'BARCELONA',
        prov: 'BARCELONA',
        scannedAt: '2026-11-16T18:08:50Z',
        fecha: '16/11/2026 19:08:50',
      },
    ];

    const expectedIds = [
      // Antena nueva 1 + sus frecuencias asociadas en orden ascendente de MHz
      'antena::DIGI-NEW-2809500',
      'freq::DIGI-NEW-2809500::1800',
      'freq::DIGI-NEW-2809500::2600',
      // Antena nueva 2 + sus frecuencias asociadas en orden ascendente (800 MHz -> 26.50 GHz)
      'antena::ORA-NEW-4600200',
      'freq::ORA-NEW-4600200::800',
      'freq::ORA-NEW-4600200::26GHZ',
      // Después todas las frecuencias nuevas de antenas ya existentes agrupadas por antena
      'freq::VOD-EXIST-0800100::700',
      'freq::VOD-EXIST-0800100::3500',
      'freq::MOV-EXIST-2800001::700',
    ];

    const ordered = orderNovedadesGroupedByNewAntenna(scrambledInput);
    expect(ordered.map((r) => r.id)).toEqual(expectedIds);

    const parsedDataset = parseCustomNovedadesJson({
      updatedAt: '2026-11-16T18:10:00Z',
      scanId: 'daily-2026-11-16',
      previousScanAt: '2026-11-15T18:10:00Z',
      isBaselineScan: false,
      total: scrambledInput.length,
      antenasNuevas: 2,
      frecuenciasNuevas: 7,
      novedades: scrambledInput,
    });
    expect(parsedDataset.novedades.map((r) => r.id)).toEqual(expectedIds);
  });

  it('renderiza en SSR frecuencias apiladas inicio/fin, orden agrupado antena+frecuencias y CSS compacto con líneas verticales entre columnas', async () => {
    const dataset: NovedadesDataset = {
      updatedAt: '2026-11-16T18:10:00Z',
      scanId: 'daily-2026-11-16',
      previousScanAt: '2026-11-15T18:10:00Z',
      isBaselineScan: false,
      total: 4,
      antenasNuevas: 1,
      frecuenciasNuevas: 3,
      // Entrada deliberadamente desordenada: primero todas las antenas o frecuencias sueltas
      novedades: [
        {
          id: 'freq::MOV-EXIST-2800001::3500',
          tipo: 'frecuencia',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          codigo: '2800001',
          antennaId: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001',
          codigoBanda: 'M M -2205199',
          frecuencia: '3460.00 - 3600.00 MHz',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scannedAt: '2026-11-16T18:09:00Z',
          fecha: '16/11/2026 19:09:00',
        },
        {
          id: 'antena::DIGI-NEW-2809991',
          tipo: 'antena',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          codigo: '2809991',
          antennaId: 'DIGI SPAIN TELECOM, S.L.U. - 2809991',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'ALCALÁ DE HENARES',
          prov: 'MADRID',
          scannedAt: '2026-11-16T18:04:11Z',
          fecha: '16/11/2026 19:04:11',
        },
        {
          id: 'freq::DIGI-NEW-2809991::2600',
          tipo: 'frecuencia',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          codigo: '2809991',
          antennaId: 'DIGI SPAIN TELECOM, S.L.U. - 2809991',
          codigoBanda: 'DG-2600',
          frecuencia: '2620.00 - 2640.00 MHz',
          ubicacion: 'ALCALÁ DE HENARES',
          prov: 'MADRID',
          scannedAt: '2026-11-16T18:04:13Z',
          fecha: '16/11/2026 19:04:13',
        },
        {
          id: 'freq::DIGI-NEW-2809991::1800',
          tipo: 'frecuencia',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          codigo: '2809991',
          antennaId: 'DIGI SPAIN TELECOM, S.L.U. - 2809991',
          codigoBanda: 'DG-1800',
          frecuencia: '1805.00 - 1825.00 MHz',
          ubicacion: 'ALCALÁ DE HENARES',
          prov: 'MADRID',
          scannedAt: '2026-11-16T18:04:12Z',
          fecha: '16/11/2026 19:04:12',
        },
      ],
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['novedades-dataset'], dataset);
    queryClient.setQueryData(['antenas-dataset'], createSampleCustomDataset());
    queryClient.setQueryData(['scan-status'], null);

    const testRoot = createRootRoute({ component: Outlet });
    const testMap = createRoute({
      getParentRoute: () => testRoot,
      path: '/',
      component: () => createElement('div', null, 'Mapa'),
    });
    const testNov = createRoute({
      getParentRoute: () => testRoot,
      path: '/novedades',
      component: NovedadesView,
    });
    const testRouter = createRouter({
      routeTree: testRoot.addChildren([testMap, testNov]),
      history: createMemoryHistory({ initialEntries: ['/novedades'] }),
    });
    await testRouter.load();

    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(RouterProvider, { router: testRouter }),
      ),
    );

    // 1. Frecuencias en dos líneas: inicio arriba (.novedades-freq-start) y final abajo (.novedades-freq-end)
    expect(html).toContain(
      '<span class="novedades-freq-line novedades-freq-start">3460.00 MHz</span>',
    );
    expect(html).toContain(
      '<span class="novedades-freq-line novedades-freq-end">3600.00 MHz</span>',
    );
    expect(html).toContain(
      '<span class="novedades-freq-line novedades-freq-start">1805.00 MHz</span>',
    );
    expect(html).toContain(
      '<span class="novedades-freq-line novedades-freq-end">1825.00 MHz</span>',
    );
    expect(html).toContain('<span class="novedades-date-day">16/11/2026</span>');
    expect(html).toContain('<span class="novedades-date-time">19:09:00</span>');

    // 2. Orden exacto de filas en el DOM de #novedades-table:
    //    Fila 1: Antena nueva DIGI (2809991)
    //    Fila 2: Frecuencia asociada DIGI 1800 MHz (.is-associated-freq)
    //    Fila 3: Frecuencia asociada DIGI 2600 MHz (.is-associated-freq)
    //    Fila 4: Frecuencia de antena existente Movistar 3500 MHz (sin .is-associated-freq)
    const rowMatches = Array.from(
      html.matchAll(/<tr\b[^>]*class="([^"]*novedades-row[^"]*)"[^>]*>([\s\S]*?)<\/tr>/g),
    );
    expect(rowMatches).toHaveLength(4);
    expect(rowMatches[0]?.[1]).toBe('novedades-row');
    expect(rowMatches[0]?.[2]).toContain('<span>Antena</span>');
    expect(rowMatches[0]?.[2]).toContain('2809991');

    expect(rowMatches[1]?.[1]).toContain('is-associated-freq');
    expect(rowMatches[1]?.[2]).toContain('<span>Frecuencia</span>');
    expect(rowMatches[1]?.[2]).toContain('DG-1800');

    expect(rowMatches[2]?.[1]).toContain('is-associated-freq');
    expect(rowMatches[2]?.[2]).toContain('<span>Frecuencia</span>');
    expect(rowMatches[2]?.[2]).toContain('DG-2600');

    expect(rowMatches[3]?.[1]).toBe('novedades-row');
    expect(rowMatches[3]?.[2]).toContain('<span>Frecuencia</span>');
    expect(rowMatches[3]?.[2]).toContain('M M -2205199');

    // 3. Verificación CSS: anchura compacta min-width: 460px y líneas verticales separadoras entre columnas
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const indexCssSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );
    expect(indexCssSource).toMatch(
      /\.novedades-table\s*\{[^}]*min-width:\s*460px;/,
    );
    expect(indexCssSource).not.toMatch(
      /\.novedades-table\s*\{[^}]*min-width:\s*880px;/,
    );
    expect(indexCssSource).toMatch(
      /\.novedades-table thead th:not\(:last-child\)\s*\{[^}]*border-right:\s*1px solid/,
    );
    expect(indexCssSource).toMatch(
      /\.novedades-table tbody td:not\(:last-child\)\s*\{[^}]*border-right:\s*1px solid/,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.novedades-table tbody td:not\(:last-child\)\s*\{[^}]*border-right-color:/,
    );
    expect(indexCssSource).toMatch(
      /\.novedades-freq-stack\s*\{[^}]*flex-direction:\s*column;/,
    );
    expect(indexCssSource).toMatch(
      /\.novedades-cell-novedad\s*\{[^}]*flex-direction:\s*column;/,
    );
  });
});

describe('Rango de fusión multioperador en mapa y AntennaInfoCard (< 18 m)', () => {
  it('fija MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS en 18 m en AntenasMap y AntennaInfoCard (fusionando a ~16.7 m y separando a ~20 m)', () => {
    expect(MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS).toBe(18);
    expect(antenasMapRawSource).toMatch(
      /groupColocatedAntennasForMap\(\s*antenas,\s*MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS(?:\s*,\s*colocatedSiteIndex)?,?\s*\)/,
    );
    expect(antenasMapRawSource).not.toMatch(
      /groupColocatedAntennasForMap\(\s*antenas,\s*(?:15|30|35)\b/,
    );

    const baseLat = 40.4168;
    const baseLon = -3.7038;
    const movistarBase: AntennaRecord = {
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2807701',
      gid: '2807701',
      op: 'movistar',
      opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
      lat: baseLat,
      lon: baseLon,
      dir: 'C/ Gran Vía, 28',
      mun: 'Madrid',
      prov: 'Madrid',
    };
    const orange16_7m: AntennaRecord = {
      id: 'ORANGE ESPAGNE, S.A.U. - 2807702',
      gid: '2807702',
      op: 'orange',
      opRaw: 'ORANGE ESPAGNE, S.A.U.',
      lat: baseLat + 0.00015, // ~16.7 m (>= 15 m y < 18 m)
      lon: baseLon,
      dir: 'C/ Gran Vía, 28',
      mun: 'Madrid',
      prov: 'Madrid',
    };
    const digi20m: AntennaRecord = {
      id: 'DIGI SPAIN TELECOM, S.L.U. - 2807703',
      gid: '2807703',
      op: 'digi',
      opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
      lat: baseLat + 0.00018, // ~20.0 m (>= 18 m, antes < 30 m)
      lon: baseLon,
      dir: 'C/ Gran Vía, 30',
      mun: 'Madrid',
      prov: 'Madrid',
    };

    const htmlUnder18m = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: movistarBase,
        allAntenas: [movistarBase, orange16_7m],
        onClose: () => {},
      }),
    );
    expect(
      (htmlUnder18m.match(/data-testid="operator-section"/g) ?? []).length,
    ).toBe(2);
    expect(htmlUnder18m).toContain('id="operator-section-movistar"');
    expect(htmlUnder18m).toContain('id="operator-section-orange"');
    expect(htmlUnder18m.indexOf('id="operator-section-movistar"')).toBeLessThan(
      htmlUnder18m.indexOf('id="operator-section-orange"'),
    );
    expect(htmlUnder18m).toContain('2807701');
    expect(htmlUnder18m).toContain('2807702');

    const htmlOver18m = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: movistarBase,
        allAntenas: [movistarBase, digi20m],
        onClose: () => {},
      }),
    );
    expect(
      (htmlOver18m.match(/data-testid="operator-section"/g) ?? []).length,
    ).toBe(1);
    expect(htmlOver18m).toContain('id="operator-section-movistar"');
    expect(htmlOver18m).not.toContain('id="operator-section-digi"');
    expect(htmlOver18m).not.toContain('2807703');
  });
});

describe('Listado permanente y acumulativo de Novedades entre múltiples escaneos', () => {
  it('conserva el 100 % de las novedades históricas cuando arranca un nuevo escaneo con 0 novedades nuevas (deltaSeq > 0, novedades: [])', () => {
    const scan1Dataset: NovedadesDataset = {
      updatedAt: '2026-11-15T18:20:00Z',
      scanId: 'daily-2026-11-15',
      previousScanAt: '2026-11-14T18:20:00Z',
      isBaselineScan: false,
      total: 3,
      antenasNuevas: 1,
      frecuenciasNuevas: 2,
      novedades: [
        {
          id: 'antena::DIGI-SCAN1-2809100',
          tipo: 'antena',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          codigo: '2809100',
          antennaId: 'DIGI SPAIN TELECOM, S.L.U. - 2809100',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scanId: 'daily-2026-11-15',
          scannedAt: '2026-11-15T18:05:10Z',
          fecha: '15/11/2026 19:05:10',
        },
        {
          id: 'freq::DIGI-SCAN1-2809100::1800',
          tipo: 'frecuencia',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          codigo: '2809100',
          antennaId: 'DIGI SPAIN TELECOM, S.L.U. - 2809100',
          codigoBanda: 'DG-1800',
          frecuencia: '1805.00 - 1825.00 MHz',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scanId: 'daily-2026-11-15',
          scannedAt: '2026-11-15T18:05:11Z',
          fecha: '15/11/2026 19:05:11',
        },
        {
          id: 'freq::MOV-SCAN1-2800001::3500',
          tipo: 'frecuencia',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          codigo: '2800001',
          antennaId: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001',
          codigoBanda: 'M M -2205199',
          frecuencia: '3460.00 - 3600.00 MHz',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scanId: 'daily-2026-11-15',
          scannedAt: '2026-11-15T18:09:00Z',
          fecha: '15/11/2026 19:09:00',
        },
      ],
    };

    const emptyScan2Chunk: LiveScanDeltaChunk = {
      schemaVersion: 2,
      scanId: 'daily-2026-11-16',
      seq: 3,
      chunkIndex: 0,
      isTail: true,
      updatedAt: '2026-11-16T18:02:00Z',
      recordNovedades: true,
      previousScanAt: '2026-11-15T18:20:00Z',
      newAntennas: [],
      bandPatches: [
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001',
          gid: '2800001',
          bandas: ['3500 MHz'],
          frecuencias: ['3460.00 - 3600.00'],
          concesiones: [{ ref: 'M M -2205199', freq: '3460.00 - 3600.00' }],
          bandsScannedAt: '2026-11-16T18:01:58Z',
        },
      ],
      novedades: [],
    };

    const emptyScan2Delta = accumulateLiveDeltaChunks(
      [emptyScan2Chunk],
      'daily-2026-11-16',
    );
    expect(emptyScan2Delta.deltaSeq).toBe(3);
    expect(emptyScan2Delta.novedades).toEqual([]);

    const merged = mergeLiveDeltaIntoNovedadesDataset(
      scan1Dataset,
      emptyScan2Delta,
    );

    expect(merged.scanId).toBe('daily-2026-11-16');
    expect(merged.total).toBe(3);
    expect(merged.antenasNuevas).toBe(1);
    expect(merged.frecuenciasNuevas).toBe(2);
    expect(merged.novedades.map((n) => n.id)).toEqual([
      'antena::DIGI-SCAN1-2809100',
      'freq::DIGI-SCAN1-2809100::1800',
      'freq::MOV-SCAN1-2800001::3500',
    ]);
  });

  it('acumula Scan 1 -> Scan 2 -> Scan 3 manteniendo cada lote agrupado en orden cronológico inverso y sin enterrar frecuencias nuevas debajo de antenas antiguas', async () => {
    // Validación de getNovedadScanBatchKey y scanId opcional en parseadores
    expect(
      getNovedadScanBatchKey({
        scanId: 'daily-2026-11-15',
        fecha: '15/11/2026 19:05:10',
        scannedAt: '2026-11-15T18:05:10Z',
      }),
    ).toBe('scan:daily-2026-11-15');
    expect(
      getNovedadScanBatchKey({
        fecha: '15/11/2026 19:05:10',
        scannedAt: '2026-11-15T18:05:10Z',
      }),
    ).toBe('day:2026-11-15');
    expect(
      getNovedadScanBatchKey({
        fecha: '',
        scannedAt: '2026-11-15T18:05:10Z',
      }),
    ).toBe('day:2026-11-15');
    expect(
      getNovedadScanBatchKey({
        fecha: '',
        scannedAt: '',
      }),
    ).toBe('day:unknown');

    expect(
      parseLiveScanDeltaChunk({
        schemaVersion: 2,
        scanId: 'scan-bad-item',
        seq: 1,
        chunkIndex: 0,
        isTail: true,
        updatedAt: '2026-11-15T18:00:00Z',
        recordNovedades: true,
        previousScanAt: null,
        newAntennas: [],
        bandPatches: [],
        novedades: [
          {
            id: 'antena::BAD',
            tipo: 'antena',
            op: 'digi',
            opRaw: 'DIGI',
            codigo: '28001',
            antennaId: 'DIGI - 28001',
            codigoBanda: '',
            frecuencia: '',
            ubicacion: 'MADRID',
            scanId: 999,
            scannedAt: '2026-11-15T18:00:00Z',
            fecha: '15/11/2026 19:00:00',
          },
        ],
      }),
    ).toBeNull();

    // Scan 1 (15/11/2026): 1 antena nueva DIGI (2809100) + su frecuencia 1800 MHz + 1 frecuencia existente Vodafone
    const scan1Dataset: NovedadesDataset = parseCustomNovedadesJson({
      updatedAt: '2026-11-15T18:20:00Z',
      scanId: 'scan-1',
      previousScanAt: '2026-11-14T18:20:00Z',
      isBaselineScan: false,
      total: 3,
      antenasNuevas: 1,
      frecuenciasNuevas: 2,
      novedades: [
        {
          id: 'freq::VOD-EXIST-0800100::800',
          tipo: 'frecuencia',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          codigo: '0800100',
          antennaId: 'VODAFONE ESPAÑA, S.A.U. - 0800100',
          codigoBanda: 'VF-800',
          frecuencia: '791.00 - 801.00 MHz',
          ubicacion: 'BARCELONA',
          prov: 'BARCELONA',
          scanId: 'scan-1',
          scannedAt: '2026-11-15T18:08:00Z',
          fecha: '15/11/2026 19:08:00',
        },
        {
          id: 'antena::DIGI-SCAN1-2809100',
          tipo: 'antena',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          codigo: '2809100',
          antennaId: 'DIGI SPAIN TELECOM, S.L.U. - 2809100',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scanId: 'scan-1',
          scannedAt: '2026-11-15T18:04:00Z',
          fecha: '15/11/2026 19:04:00',
        },
        {
          id: 'freq::DIGI-SCAN1-2809100::1800',
          tipo: 'frecuencia',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          codigo: '2809100',
          antennaId: 'DIGI SPAIN TELECOM, S.L.U. - 2809100',
          codigoBanda: 'DG-1800',
          frecuencia: '1805.00 - 1825.00 MHz',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scanId: 'scan-1',
          scannedAt: '2026-11-15T18:04:02Z',
          fecha: '15/11/2026 19:04:02',
        },
      ],
    });

    // Scan 2 (16/11/2026): 1 antena nueva Orange + sus 2 frecuencias (2600 y 700) + 1 frecuencia existente Movistar
    // También incluye un ID duplicado histórico ('antena::DIGI-SCAN1-2809100') para verificar que conserva la fecha de Scan 1
    const scan2Delta = accumulateLiveDeltaChunks(
      [
        {
          schemaVersion: 2,
          scanId: 'scan-2',
          seq: 2,
          chunkIndex: 0,
          isTail: true,
          updatedAt: '2026-11-16T18:10:00Z',
          recordNovedades: true,
          previousScanAt: '2026-11-15T18:20:00Z',
          newAntennas: [],
          bandPatches: [],
          novedades: [
            {
              id: 'freq::MOV-EXIST-2800001::900',
              tipo: 'frecuencia',
              op: 'movistar',
              opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
              codigo: '2800001',
              antennaId: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001',
              codigoBanda: 'M-900',
              frecuencia: '935.10 - 949.90 MHz',
              ubicacion: 'MADRID',
              prov: 'MADRID',
              scannedAt: '2026-11-16T18:09:00Z',
              fecha: '16/11/2026 19:09:00',
            },
            {
              id: 'freq::ORA-SCAN2-4600500::2600',
              tipo: 'frecuencia',
              op: 'orange',
              opRaw: 'ORANGE ESPAGNE, S.A.U.',
              codigo: '4600500',
              antennaId: 'ORANGE ESPAGNE, S.A.U. - 4600500',
              codigoBanda: 'OR-2600',
              frecuencia: '2620.00 - 2640.00 MHz',
              ubicacion: 'VALENCIA',
              prov: 'VALENCIA',
              scannedAt: '2026-11-16T18:05:03Z',
              fecha: '16/11/2026 19:05:03',
            },
            {
              id: 'antena::ORA-SCAN2-4600500',
              tipo: 'antena',
              op: 'orange',
              opRaw: 'ORANGE ESPAGNE, S.A.U.',
              codigo: '4600500',
              antennaId: 'ORANGE ESPAGNE, S.A.U. - 4600500',
              codigoBanda: '',
              frecuencia: '',
              ubicacion: 'VALENCIA',
              prov: 'VALENCIA',
              scannedAt: '2026-11-16T18:05:00Z',
              fecha: '16/11/2026 19:05:00',
            },
            {
              id: 'freq::ORA-SCAN2-4600500::700',
              tipo: 'frecuencia',
              op: 'orange',
              opRaw: 'ORANGE ESPAGNE, S.A.U.',
              codigo: '4600500',
              antennaId: 'ORANGE ESPAGNE, S.A.U. - 4600500',
              codigoBanda: 'OR-700',
              frecuencia: '768.00 - 778.00 MHz',
              ubicacion: 'VALENCIA',
              prov: 'VALENCIA',
              scannedAt: '2026-11-16T18:05:02Z',
              fecha: '16/11/2026 19:05:02',
            },
            {
              id: 'antena::DIGI-SCAN1-2809100',
              tipo: 'antena',
              op: 'digi',
              opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
              codigo: '2809100',
              antennaId: 'DIGI SPAIN TELECOM, S.L.U. - 2809100',
              codigoBanda: '',
              frecuencia: '',
              ubicacion: 'MADRID',
              prov: 'MADRID',
              scannedAt: '2026-11-16T18:06:00Z',
              fecha: '16/11/2026 19:06:00',
            },
          ],
        },
      ],
      'scan-2',
    );

    const afterScan2 = mergeLiveDeltaIntoNovedadesDataset(
      scan1Dataset,
      scan2Delta,
    );

    expect(afterScan2.total).toBe(7);
    expect(afterScan2.antenasNuevas).toBe(2);
    expect(afterScan2.frecuenciasNuevas).toBe(5);
    expect(afterScan2.novedades.map((r) => r.id)).toEqual([
      // Lote Scan 2 arriba (Antena nueva Orange + 700 + 2600 -> Frecuencia existente Movistar)
      'antena::ORA-SCAN2-4600500',
      'freq::ORA-SCAN2-4600500::700',
      'freq::ORA-SCAN2-4600500::2600',
      'freq::MOV-EXIST-2800001::900',
      // Lote Scan 1 íntegro justo debajo (con su fecha original del 15/11/2026 intacta)
      'antena::DIGI-SCAN1-2809100',
      'freq::DIGI-SCAN1-2809100::1800',
      'freq::VOD-EXIST-0800100::800',
    ]);
    expect(
      afterScan2.novedades.find((r) => r.id === 'antena::DIGI-SCAN1-2809100')
        ?.fecha,
    ).toBe('15/11/2026 19:04:00');

    // Scan 3 (17/11/2026): SOLO descubre frecuencias nuevas en antenas ya existentes (0 antenas nuevas),
    // incluyendo una nueva banda 3500 MHz sobre DIGI 2809100 (que había sido Antena nueva en Scan 1).
    // Debe situarse ARRIBA DEL TODO en el lote Scan 3 (nunca enterrada bajo antenas antiguas ni arrastrada a Scan 1).
    const scan3Delta = accumulateLiveDeltaChunks(
      [
        {
          schemaVersion: 2,
          scanId: 'scan-3',
          seq: 1,
          chunkIndex: 0,
          isTail: true,
          updatedAt: '2026-11-17T18:07:00Z',
          recordNovedades: true,
          previousScanAt: '2026-11-16T18:10:00Z',
          newAntennas: [],
          bandPatches: [],
          novedades: [
            {
              id: 'freq::DIGI-SCAN1-2809100::3500-LATER',
              tipo: 'frecuencia',
              op: 'digi',
              opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
              codigo: '2809100',
              antennaId: 'DIGI SPAIN TELECOM, S.L.U. - 2809100',
              codigoBanda: 'DG-3500-S3',
              frecuencia: '3400.00 - 3420.00 MHz',
              ubicacion: 'MADRID',
              prov: 'MADRID',
              scannedAt: '2026-11-17T18:06:30Z',
              fecha: '17/11/2026 19:06:30',
            },
          ],
        },
      ],
      'scan-3',
    );

    const afterScan3 = mergeLiveDeltaIntoNovedadesDataset(
      afterScan2,
      scan3Delta,
    );

    expect(afterScan3.total).toBe(8);
    expect(afterScan3.antenasNuevas).toBe(2);
    expect(afterScan3.frecuenciasNuevas).toBe(6);
    expect(afterScan3.novedades.map((r) => r.id)).toEqual([
      // Scan 3 arriba del todo (página 1, fila 1) aunque tenga 0 antenas nuevas
      'freq::DIGI-SCAN1-2809100::3500-LATER',
      // Debajo Scan 2
      'antena::ORA-SCAN2-4600500',
      'freq::ORA-SCAN2-4600500::700',
      'freq::ORA-SCAN2-4600500::2600',
      'freq::MOV-EXIST-2800001::900',
      // Debajo Scan 1
      'antena::DIGI-SCAN1-2809100',
      'freq::DIGI-SCAN1-2809100::1800',
      'freq::VOD-EXIST-0800100::800',
    ]);

    // Verificación SSR en NovedadesView: .is-associated-freq se acota al mismo lote de escaneo
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['novedades-dataset'], afterScan3);
    queryClient.setQueryData(['antenas-dataset'], createSampleCustomDataset());
    queryClient.setQueryData(['scan-status'], null);

    const testRoot = createRootRoute({ component: Outlet });
    const testMap = createRoute({
      getParentRoute: () => testRoot,
      path: '/',
      component: () => createElement('div', null, 'Mapa'),
    });
    const testNov = createRoute({
      getParentRoute: () => testRoot,
      path: '/novedades',
      component: NovedadesView,
    });
    const testRouter = createRouter({
      routeTree: testRoot.addChildren([testMap, testNov]),
      history: createMemoryHistory({ initialEntries: ['/novedades'] }),
    });
    await testRouter.load();

    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(RouterProvider, { router: testRouter }),
      ),
    );

    const rowMatches = Array.from(
      html.matchAll(
        /<tr\b[^>]*class="([^"]*novedades-row[^"]*)"[^>]*>([\s\S]*?)<\/tr>/g,
      ),
    );
    expect(rowMatches).toHaveLength(8);
    // Fila 0 (Scan 3, DG-3500-S3 sobre antena 2809100 creada en Scan 1): NO es .is-associated-freq en Scan 3
    expect(rowMatches[0]?.[2]).toContain('DG-3500-S3');
    expect(rowMatches[0]?.[1]).toBe('novedades-row');
    // Filas 2 y 3 (Scan 2, asociadas a Antena nueva ORA 4600500): SÍ tienen .is-associated-freq
    expect(rowMatches[2]?.[2]).toContain('OR-700');
    expect(rowMatches[2]?.[1]).toContain('is-associated-freq');
    expect(rowMatches[3]?.[2]).toContain('OR-2600');
    expect(rowMatches[3]?.[1]).toContain('is-associated-freq');
    // Fila 6 (Scan 1, asociada originalmente a Antena nueva DIGI 2809100): SÍ conserva .is-associated-freq
    expect(rowMatches[6]?.[2]).toContain('DG-1800');
    expect(rowMatches[6]?.[1]).toContain('is-associated-freq');
  });

  it('mantiene lotes separados en dos escaneos forzados el mismo día natural (forced-2 encima de forced-1)', () => {
    const forced1Dataset: NovedadesDataset = {
      updatedAt: '2026-11-16T10:15:00Z',
      scanId: 'forced-1',
      previousScanAt: '2026-11-15T18:20:00Z',
      isBaselineScan: false,
      total: 2,
      antenasNuevas: 1,
      frecuenciasNuevas: 1,
      novedades: [
        {
          id: 'antena::FORCED1-DIGI-2801111',
          tipo: 'antena',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          codigo: '2801111',
          antennaId: 'DIGI SPAIN TELECOM, S.L.U. - 2801111',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          // Incluso sin scanId explícito en la fila base, forced-1 se sella al fusionar forced-2
          scannedAt: '2026-11-16T10:10:00Z',
          fecha: '16/11/2026 11:10:00',
        },
        {
          id: 'freq::FORCED1-MOV-2800001::800',
          tipo: 'frecuencia',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          codigo: '2800001',
          antennaId: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001',
          codigoBanda: 'M-800-F1',
          frecuencia: '801.00 - 811.00 MHz',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scannedAt: '2026-11-16T10:12:00Z',
          fecha: '16/11/2026 11:12:00',
        },
      ],
    };

    // Segundo escaneo forzado el MISMO día 16/11/2026 por la tarde con solo una frecuencia nueva en antena existente
    const forced2Delta = accumulateLiveDeltaChunks(
      [
        {
          schemaVersion: 2,
          scanId: 'forced-2',
          seq: 2,
          chunkIndex: 0,
          isTail: true,
          updatedAt: '2026-11-16T15:30:00Z',
          recordNovedades: true,
          previousScanAt: '2026-11-16T10:15:00Z',
          newAntennas: [],
          bandPatches: [],
          novedades: [
            {
              id: 'freq::FORCED2-ORA-2800002::3500',
              tipo: 'frecuencia',
              op: 'orange',
              opRaw: 'ORANGE ESPAGNE, S.A.U.',
              codigo: '2800002',
              antennaId: 'ORANGE ESPAGNE, S.A.U. - 2800002',
              codigoBanda: 'OR-3500-F2',
              frecuencia: '3600.00 - 3710.00 MHz',
              ubicacion: 'ALCALÁ DE HENARES',
              prov: 'MADRID',
              scannedAt: '2026-11-16T15:28:00Z',
              fecha: '16/11/2026 16:28:00',
            },
          ],
        },
      ],
      'forced-2',
    );

    const mergedSameDay = mergeLiveDeltaIntoNovedadesDataset(
      forced1Dataset,
      forced2Delta,
    );

    expect(mergedSameDay.scanId).toBe('forced-2');
    expect(mergedSameDay.total).toBe(3);
    expect(mergedSameDay.novedades.map((n) => n.id)).toEqual([
      // forced-2 arriba del todo aunque sea frecuencia de antena existente y mismo día 16/11/2026
      'freq::FORCED2-ORA-2800002::3500',
      // forced-1 conservado debajo en su propio bloque
      'antena::FORCED1-DIGI-2801111',
      'freq::FORCED1-MOV-2800001::800',
    ]);
  });
});

describe('Tabla Novedades estrecha, etiquetas simplificadas sin punto de operadora y filtros en paralelo (Frecuencia+Fecha y CCAA+Provincia)', () => {
  it('simplifica nombres de operadora (Telefonica, Vodafone, Orange, DIGI) y filtra por Comunidad Autónoma y Provincia', () => {
    expect(getNovedadesOperatorLabel('movistar')).toBe('Telefonica');
    expect(getNovedadesOperatorLabel('vodafone')).toBe('Vodafone');
    expect(getNovedadesOperatorLabel('orange')).toBe('Orange');
    expect(getNovedadesOperatorLabel('orange', 'XFERA MÓVILES, S.A.U.')).toBe(
      'Orange',
    );
    expect(getNovedadesOperatorLabel('digi')).toBe('DIGI');
    expect(getNovedadesOperatorLabel('otros', 'EUSKALTEL, S.A.')).toBe(
      'EUSKALTEL, S.A.',
    );

    expect(NOVEDADES_SPANISH_COMUNIDADES).toHaveLength(19);
    expect(getNovedadesProvincesForComunidad('all')).toHaveLength(52);
    expect(getNovedadesProvincesForComunidad('Galicia')).toEqual([
      'A CORUÑA',
      'LUGO',
      'OURENSE',
      'PONTEVEDRA',
    ]);
    expect(getNovedadesProvincesForComunidad('Comunidad Valenciana')).toEqual([
      'ALICANTE',
      'CASTELLÓN',
      'VALENCIA',
    ]);

    expect(getCanonicalSpanishProvince('LA CORUÑA')).toBe('A CORUÑA');
    expect(getCanonicalSpanishProvince('VALÈNCIA')).toBe('VALENCIA');
    expect(getCanonicalSpanishProvince('ARABA/ÁLAVA')).toBe('ÁLAVA');
    expect(getCanonicalSpanishProvince('ISLAS BALEARES')).toBe('ILLES BALEARS');

    const rows: NovedadRecord[] = [
      {
        id: 'ant:mov:1500001',
        tipo: 'antena',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        codigo: '1500001',
        antennaId: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 1500001',
        codigoBanda: '',
        frecuencia: '',
        ubicacion: 'SANTIAGO DE COMPOSTELA',
        prov: 'LA CORUÑA',
        scannedAt: '2026-11-17T06:10:00Z',
        fecha: '17/11/2026 07:10:00',
      },
      {
        id: 'freq:vod:3600002',
        tipo: 'frecuencia',
        op: 'vodafone',
        opRaw: 'VODAFONE ESPAÑA, S.A.U.',
        codigo: '3600002',
        antennaId: 'VODAFONE ESPAÑA, S.A.U. - 3600002',
        codigoBanda: 'PO-3500',
        frecuencia: '3710.00 - 3800.00 MHz',
        ubicacion: 'VIGO',
        prov: 'PONTEVEDRA',
        scannedAt: '2026-11-17T06:11:00Z',
        fecha: '17/11/2026 07:11:00',
      },
      {
        id: 'freq:ora:4600003',
        tipo: 'frecuencia',
        op: 'orange',
        opRaw: 'ORANGE ESPAGNE, S.A.U.',
        codigo: '4600003',
        antennaId: 'ORANGE ESPAGNE, S.A.U. - 4600003',
        codigoBanda: 'V-700',
        frecuencia: '758.00 - 768.00 MHz',
        ubicacion: 'GANDIA',
        prov: 'VALÈNCIA',
        scannedAt: '2026-11-16T17:10:00Z',
        fecha: '16/11/2026 18:10:00',
      },
      {
        id: 'ant:digi:2800004',
        tipo: 'antena',
        op: 'digi',
        opRaw: 'DS MOBILE NETWORKS, S.L.',
        codigo: '2800004',
        antennaId: 'DS MOBILE NETWORKS, S.L. - 2800004',
        codigoBanda: '',
        frecuencia: '',
        ubicacion: 'GETAFE',
        prov: 'MADRID',
        scannedAt: '2026-11-16T17:12:00Z',
        fecha: '16/11/2026 18:12:00',
      },
    ];

    expect(resolveNovedadProvince(rows[0])).toBe('A CORUÑA');
    expect(resolveNovedadComunidad(rows[0])).toBe('Galicia');
    expect(resolveNovedadProvince(rows[2])).toBe('VALENCIA');
    expect(resolveNovedadComunidad(rows[2])).toBe('Comunidad Valenciana');

    // Filtro por Comunidad Autónoma
    expect(
      filterNovedades({
        novedades: rows,
        tipoFilter: 'all',
        operatorFilter: 'all',
        comunidadFilter: 'Galicia',
        searchQuery: '',
      }).map((r) => r.codigo),
    ).toEqual(['1500001', '3600002']);

    // Filtro combinado Comunidad Autónoma + Provincia (normalizando LA CORUÑA -> A CORUÑA)
    expect(
      filterNovedades({
        novedades: rows,
        tipoFilter: 'all',
        operatorFilter: 'all',
        comunidadFilter: 'Galicia',
        provinceFilter: 'A CORUÑA',
        searchQuery: '',
      }).map((r) => r.codigo),
    ).toEqual(['1500001']);

    // Filtro directo por provincia canónica sobre variante cooficial VALÈNCIA
    expect(
      filterNovedades({
        novedades: rows,
        tipoFilter: 'all',
        operatorFilter: 'all',
        provinceFilter: 'VALENCIA',
        searchQuery: '',
      }).map((r) => r.codigo),
    ).toEqual(['4600003']);

    // Búsqueda libre por "telefonica" o por nombre de Comunidad Autónoma ("galicia")
    expect(
      filterNovedades({
        novedades: rows,
        tipoFilter: 'all',
        operatorFilter: 'all',
        searchQuery: 'telefonica galicia',
      }).map((r) => r.codigo),
    ).toEqual(['1500001']);
  });

  it('renderiza en SSR etiquetas "Antena"/"Frecuencia" sin "nueva", operadoras "Telefonica"/"Vodafone"/"Orange"/"DIGI" sin icono circular, columna Código 20% más estrecha y filtros en paralelo', async () => {
    const dataset: NovedadesDataset = {
      updatedAt: '2026-11-17T06:20:00Z',
      scanId: 'scan-compact-ui',
      previousScanAt: '2026-11-16T18:00:00Z',
      isBaselineScan: false,
      total: 4,
      antenasNuevas: 2,
      frecuenciasNuevas: 2,
      novedades: [
        {
          id: 'ant:mov:2800001',
          tipo: 'antena',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          codigo: '2800001',
          antennaId: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scannedAt: '2026-11-17T06:18:00Z',
          fecha: '17/11/2026 07:18:00',
        },
        {
          id: 'freq:vod:0800002',
          tipo: 'frecuencia',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          codigo: '0800002',
          antennaId: 'VODAFONE ESPAÑA, S.A.U. - 0800002',
          codigoBanda: 'B-3500',
          frecuencia: '3710.00 - 3800.00 MHz',
          ubicacion: 'BARCELONA',
          prov: 'BARCELONA',
          scannedAt: '2026-11-17T06:17:00Z',
          fecha: '17/11/2026 07:17:00',
        },
        {
          id: 'freq:ora:4600003',
          tipo: 'frecuencia',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          codigo: 'GALR0453B',
          antennaId: 'ORANGE ESPAGNE, S.A.U. - GALR0453B',
          codigoBanda: 'V-700',
          frecuencia: '758.00 - 768.00 MHz',
          ubicacion: 'VALENCIA',
          prov: 'VALENCIA',
          scannedAt: '2026-11-17T06:16:00Z',
          fecha: '17/11/2026 07:16:00',
        },
        {
          id: 'ant:digi:4100004',
          tipo: 'antena',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          codigo: '4100004',
          antennaId: 'DIGI SPAIN TELECOM, S.L.U. - 4100004',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'SEVILLA',
          prov: 'SEVILLA',
          scannedAt: '2026-11-17T06:15:00Z',
          fecha: '17/11/2026 07:15:00',
        },
      ],
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['novedades-dataset'], dataset);
    queryClient.setQueryData(['antenas-dataset'], createSampleCustomDataset());
    queryClient.setQueryData(['scan-status'], null);

    const testRoot = createRootRoute({ component: Outlet });
    const testMap = createRoute({
      getParentRoute: () => testRoot,
      path: '/',
      component: () => createElement('div', null, 'Mapa'),
    });
    const testNov = createRoute({
      getParentRoute: () => testRoot,
      path: '/novedades',
      component: NovedadesView,
    });
    const testRouter = createRouter({
      routeTree: testRoot.addChildren([testMap, testNov]),
      history: createMemoryHistory({ initialEntries: ['/novedades'] }),
    });
    await testRouter.load();

    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(RouterProvider, { router: testRouter }),
      ),
    );

    // 1. Sin desplegable de operadora ni desplegable antiguo de ubicación única
    expect(html).not.toContain('id="novedades-operator-filter"');
    expect(html).not.toContain('id="novedades-location-filter"');
    // Se conserva la selección superior de operadora
    expect(html).toContain('class="novedades-operator-chips"');

    // 2. Dos pares en paralelo (.novedades-filter-pair): [Frecuencia + Fecha] y [Comunidad Autónoma + Provincia]
    expect(html.match(/class="novedades-filter-pair"/g)).toHaveLength(2);
    const freqDatePairMatch = html.match(
      /<div[^>]*class="novedades-filter-pair"[^>]*aria-label="Filtros de frecuencia y fecha"[^>]*>([\s\S]*?)<div[^>]*class="novedades-filter-pair"/,
    );
    expect(freqDatePairMatch).not.toBeNull();
    expect(freqDatePairMatch?.[1]).toContain('id="novedades-band-filter"');
    expect(freqDatePairMatch?.[1]).toContain('id="novedades-date-filter"');

    const ccaaProvPairMatch = html.match(
      /<div[^>]*class="novedades-filter-pair"[^>]*aria-label="Filtros de ubicación por comunidad autónoma y provincia"[^>]*>([\s\S]*?)<\/div>\s*<\/div>\s*<\/div>/,
    );
    expect(ccaaProvPairMatch).not.toBeNull();
    expect(ccaaProvPairMatch?.[1]).toContain('id="novedades-ccaa-filter"');
    expect(ccaaProvPairMatch?.[1]).toContain('id="novedades-province-filter"');

    // 3. Dentro de #novedades-table: "Antena" / "Frecuencia" sin "nueva", "Telefonica"/"Vodafone"/"Orange"/"DIGI" y cero iconos circulares (.operator-dot)
    const tableMatch = html.match(
      /<table[^>]*id="novedades-table"[^>]*>([\s\S]*?)<\/table>/,
    );
    expect(tableMatch).not.toBeNull();
    const tableHtml = tableMatch?.[1] ?? '';
    expect(tableHtml).toContain('<span>Antena</span>');
    expect(tableHtml).toContain('<span>Frecuencia</span>');
    expect(tableHtml).not.toContain('Antena nueva');
    expect(tableHtml).not.toContain('Frecuencia nueva');
    expect(tableHtml).not.toContain('operator-dot');
    expect(tableHtml).toContain(
      '<span class="novedades-operator-name">Telefonica</span>',
    );
    expect(tableHtml).toContain(
      '<span class="novedades-operator-name">Vodafone</span>',
    );
    expect(tableHtml).toContain('rgba(255, 89, 89, 0.5)');
    expect(tableHtml).not.toContain('rgba(172, 93, 93, 0.5)');
    expect(tableHtml).toContain(
      '<span class="novedades-operator-name">Orange</span>',
    );
    expect(tableHtml).toContain('rgba(242, 132, 48, 0.5)');
    expect(tableHtml).not.toContain('rgba(177, 121, 89, 0.5)');
    expect(tableHtml).toContain(
      '<span class="novedades-operator-name">DIGI</span>',
    );
    expect(tableHtml).not.toContain('novedades-col-codigo');
    expect(tableHtml).toContain('class="novedades-col-novedad"');

    // 4. Verificación CSS: contenedor y tabla compactos, fondo blanco de la tabla bajo las filas semitransparentes, columna Código devuelta a su tamaño original, columna Novedad estrechada y pares 50%/50%
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const indexCssSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );
    expect(indexCssSource).toMatch(
      /\.page-container\.novedades-page\s*\{[^}]*max-width:\s*1020px;/,
    );
    expect(indexCssSource).toMatch(
      /\.novedades-table-wrap\s*\{[^}]*background:\s*#ffffff;/,
    );
    expect(indexCssSource).toMatch(
      /\.novedades-table\s*\{[^}]*min-width:\s*460px;[^}]*background:\s*#ffffff;/,
    );
    expect(indexCssSource).toMatch(
      /\.novedades-table tbody\s*\{[^}]*background:\s*#ffffff;/,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.novedades-table tbody td\s*\{[^}]*color:\s*#0b1120;/,
    );
    expect(indexCssSource).not.toContain('novedades-col-codigo');
    expect(indexCssSource).toMatch(
      /\.novedades-code-link\s*\{[^}]*padding:\s*2px 6px;[^}]*font-size:\s*11\.5px;/,
    );
    expect(indexCssSource).toMatch(
      /\.novedades-table td\.novedades-col-novedad\s*\{[^}]*width:\s*74px;[^}]*max-width:\s*82px;/,
    );
    expect(indexCssSource).toMatch(
      /\.novedades-filter-pair\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/,
    );
  });
});

describe('Novedades — Contadores del último escaneo, encabezado simplificado, 2 bloques de filtro en paralelo, badge Frecuencia sin icono y tabla móvil a ancho completo', () => {
  it('computeLatestScanNovedadesCounts e isLatestScanNovedad cuentan únicamente las novedades del último escaneo realizado y nunca el acumulado histórico', () => {
    const emptyLatestScanDataset: NovedadesDataset = {
      updatedAt: '2026-11-17T07:53:33Z',
      previousScanAt: '2026-11-17T06:06:16Z',
      scanId: '44039933369',
      isBaselineScan: false,
      total: 3,
      antenasNuevas: 1,
      frecuenciasNuevas: 2,
      novedades: [
        {
          id: 'ant:digi:2809991',
          tipo: 'antena',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          codigo: '2809991',
          antennaId: 'DIGI SPAIN TELECOM, S.L.U. - 2809991',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'ALCALÁ DE HENARES',
          prov: 'MADRID',
          scannedAt: '2026-11-17T06:06:16Z',
          fecha: '17/11/2026 07:06:16',
          scanId: '43978102518',
        },
        {
          id: 'freq:mov:2800001:3500',
          tipo: 'frecuencia',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          codigo: '2800001',
          antennaId: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001',
          codigoBanda: 'M M -2205199',
          frecuencia: '3460.00 - 3600.00 MHz',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scannedAt: '2026-11-17T06:06:16Z',
          fecha: '17/11/2026 07:06:16',
          scanId: '43978102518',
        },
        {
          id: 'freq:vod:0800002:3500',
          tipo: 'frecuencia',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          codigo: '0800002',
          antennaId: 'VODAFONE ESPAÑA, S.A.U. - 0800002',
          codigoBanda: 'B-3500',
          frecuencia: '3710.00 - 3800.00 MHz',
          ubicacion: 'BARCELONA',
          prov: 'BARCELONA',
          scannedAt: '2026-11-17T06:06:16Z',
          fecha: '17/11/2026 07:06:16',
          scanId: '43978102518',
        },
      ],
    };

    expect(
      isLatestScanNovedad(
        emptyLatestScanDataset.novedades[0]!,
        emptyLatestScanDataset,
      ),
    ).toBe(false);
    expect(computeLatestScanNovedadesCounts(emptyLatestScanDataset)).toEqual({
      total: 0,
      antena: 0,
      frecuencia: 0,
      byOp: {
        movistar: 0,
        orange: 0,
        vodafone: 0,
        digi: 0,
        otros: 0,
      },
    });

    const mixedScanDataset: NovedadesDataset = {
      ...emptyLatestScanDataset,
      updatedAt: '2026-11-17T18:05:00Z',
      previousScanAt: '2026-11-17T07:53:33Z',
      scanId: 'scan-latest-99',
      total: 5,
      antenasNuevas: 2,
      frecuenciasNuevas: 3,
      novedades: [
        {
          id: 'ant:ora:4609001',
          tipo: 'antena',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          codigo: '4609001',
          antennaId: 'ORANGE ESPAGNE, S.A.U. - 4609001',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'VALENCIA',
          prov: 'VALENCIA',
          scannedAt: '2026-11-17T18:04:00Z',
          fecha: '17/11/2026 19:04:00',
          scanId: 'scan-latest-99',
        },
        {
          id: 'freq:ora:4609001:700',
          tipo: 'frecuencia',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          codigo: '4609001',
          antennaId: 'ORANGE ESPAGNE, S.A.U. - 4609001',
          codigoBanda: 'V-700',
          frecuencia: '758.00 - 768.00 MHz',
          ubicacion: 'VALENCIA',
          prov: 'VALENCIA',
          scannedAt: '2026-11-17T18:04:00Z',
          fecha: '17/11/2026 19:04:00',
          scanId: 'scan-latest-99',
        },
        ...emptyLatestScanDataset.novedades,
      ],
    };

    expect(
      isLatestScanNovedad(mixedScanDataset.novedades[0]!, mixedScanDataset),
    ).toBe(true);
    expect(
      isLatestScanNovedad(mixedScanDataset.novedades[2]!, mixedScanDataset),
    ).toBe(false);
    expect(computeLatestScanNovedadesCounts(mixedScanDataset)).toEqual({
      total: 2,
      antena: 1,
      frecuencia: 1,
      byOp: {
        movistar: 0,
        orange: 2,
        vodafone: 0,
        digi: 0,
        otros: 0,
      },
    });
  });

  it('renderiza encabezado solo con "Novedades", métricas sin frases descriptivas, 2 bloques paralelos de tipo, contadores solo del último escaneo, badge Frecuencia sin icono y tabla móvil sin bordes laterales', async () => {
    const dataset: NovedadesDataset = {
      updatedAt: '2026-11-17T18:05:00Z',
      previousScanAt: '2026-11-17T07:53:33Z',
      scanId: 'scan-latest-99',
      isBaselineScan: false,
      total: 4,
      antenasNuevas: 2,
      frecuenciasNuevas: 2,
      novedades: [
        {
          id: 'ant:ora:4609001',
          tipo: 'antena',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          codigo: '4609001',
          antennaId: 'ORANGE ESPAGNE, S.A.U. - 4609001',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'VALENCIA',
          prov: 'VALENCIA',
          scannedAt: '2026-11-17T18:04:00Z',
          fecha: '17/11/2026 19:04:00',
          scanId: 'scan-latest-99',
        },
        {
          id: 'freq:mov:2800001:3500',
          tipo: 'frecuencia',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          codigo: '2800001',
          antennaId: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001',
          codigoBanda: 'M M -2205199',
          frecuencia: '3460.00 - 3600.00 MHz',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scannedAt: '2026-11-17T18:04:00Z',
          fecha: '17/11/2026 19:04:00',
          scanId: 'scan-latest-99',
        },
        // Filas históricas de un escaneo anterior (permanecen en la tabla pero NO suman a los contadores)
        {
          id: 'ant:digi:2809991',
          tipo: 'antena',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          codigo: '2809991',
          antennaId: 'DIGI SPAIN TELECOM, S.L.U. - 2809991',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'ALCALÁ DE HENARES',
          prov: 'MADRID',
          scannedAt: '2026-11-17T06:06:16Z',
          fecha: '17/11/2026 07:06:16',
          scanId: 'scan-older-01',
        },
        {
          id: 'freq:vod:0800002:3500',
          tipo: 'frecuencia',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          codigo: '0800002',
          antennaId: 'VODAFONE ESPAÑA, S.A.U. - 0800002',
          codigoBanda: 'B-3500',
          frecuencia: '3710.00 - 3800.00 MHz',
          ubicacion: 'BARCELONA',
          prov: 'BARCELONA',
          scannedAt: '2026-11-17T06:06:16Z',
          fecha: '17/11/2026 07:06:16',
          scanId: 'scan-older-01',
        },
      ],
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['novedades-dataset'], dataset);
    queryClient.setQueryData(['antenas-dataset'], createSampleCustomDataset());
    queryClient.setQueryData(['scan-status'], null);

    const testRoot = createRootRoute({
      component: () =>
        createElement(
          WorkspaceProvider,
          null,
          createElement(AppHeader),
          createElement(Outlet),
        ),
    });
    const testMap = createRoute({
      getParentRoute: () => testRoot,
      path: '/',
      component: () => createElement('div', null, 'Mapa'),
    });
    const testNov = createRoute({
      getParentRoute: () => testRoot,
      path: '/novedades',
      component: NovedadesView,
    });
    const testRouter = createRouter({
      routeTree: testRoot.addChildren([testMap, testNov]),
      history: createMemoryHistory({ initialEntries: ['/novedades'] }),
    });
    await testRouter.load();

    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(RouterProvider, { router: testRouter }),
      ),
    );

    // 1. Encabezado superior: únicamente <h1 class="page-h1">Novedades</h1> sin .page-eyebrow ni .page-lead
    const heroMatch = html.match(
      /<header[^>]*class="page-hero novedades-hero"[^>]*>([\s\S]*?)<\/header>/,
    );
    expect(heroMatch).not.toBeNull();
    expect(heroMatch?.[1]?.trim()).toBe('<h1 class="page-h1">Novedades</h1>');
    expect(html).not.toContain('page-eyebrow');
    expect(html).not.toContain('page-lead');

    // 2. Zona de escaneo: contadores del último escaneo (1 antena nueva, 1 frecuencia nueva, no 2 y 2 acumulados) y sin frases descriptivas debajo
    expect(html).not.toContain('Nuevos emplazamientos incorporados al censo');
    expect(html).not.toContain(
      'Nuevas concesiones de banda asignadas en MINETUR',
    );
    expect(html).toContain(
      '<div class="metric-cell"><span class="metric-label">Antenas nuevas</span><span class="metric-value">1</span></div>',
    );
    expect(html).toContain(
      '<div class="metric-cell"><span class="metric-label">Frecuencias nuevas</span><span class="metric-value">1</span></div>',
    );

    // 3. Dos bloques en paralelo ("Antenas Nuevas" y "Frecuencias Nuevas") sin bloque "Todas" y contando solo el último escaneo
    expect(html).not.toContain('id="novedades-filter-all"');
    const typePillsMatch = html.match(
      /<div[^>]*class="novedades-type-pills"[^>]*>([\s\S]*?)<\/div>/,
    );
    expect(typePillsMatch).not.toBeNull();
    expect(typePillsMatch?.[1]).toContain('id="novedades-filter-antenas"');
    expect(typePillsMatch?.[1]).toContain('<span>Antenas Nuevas</span>');
    expect(typePillsMatch?.[1]).toContain('id="novedades-filter-frecuencias"');
    expect(typePillsMatch?.[1]).toContain('<span>Frecuencias Nuevas</span>');
    expect(
      typePillsMatch?.[1]?.match(/class="novedades-filter-pill"/g),
    ).toHaveLength(2);
    expect(typePillsMatch?.[1]?.match(/>1<\/span>/g)).toHaveLength(2);

    // Chips de operadora y badge del menú lateral cuentan solo el último escaneo (total = 2, DIGI histórico = 0 sin contador)
    const digiChipMatch = html.match(
      /<button[^>]*id="novedades-op-chip-digi"[^>]*>([\s\S]*?)<\/button>/,
    );
    expect(digiChipMatch?.[1]).not.toContain('novedades-pill-count');
    const navBadgeMatch = html.match(
      /<a[^>]*id="nav-tab-novedades"[^>]*>([\s\S]*?)<\/a>/,
    );
    expect(navBadgeMatch?.[1]).toMatch(
      /<span class="nav-tab-badge mono"[^>]*>2<\/span>/,
    );

    // 4. La tabla mantiene las 4 filas permanentes pero los badges de "Frecuencia" NO tienen icono de ondas (<svg)
    const freqBadges = Array.from(
      html.matchAll(
        /<span class="novedades-badge is-frecuencia">([\s\S]*?)<\/span>\s*<span class="novedades-operator-tag"/g,
      ),
      (m) => m[1],
    );
    expect(freqBadges).toHaveLength(2);
    for (const badgeInner of freqBadges) {
      expect(badgeInner).not.toContain('<svg');
      expect(badgeInner).toContain('<span>Frecuencia</span>');
    }
    const antBadges = Array.from(
      html.matchAll(
        /<span class="novedades-badge is-antena">([\s\S]*?)<\/span>\s*<span class="novedades-operator-tag"/g,
      ),
      (m) => m[1],
    );
    expect(antBadges).toHaveLength(2);
    for (const badgeInner of antBadges) {
      expect(badgeInner).toContain('<svg');
      expect(badgeInner).toContain('<span>Antena</span>');
    }

    // En cada una de las 2 filas de antena nueva:
    // - "Código" mantiene su enlace clicable (.novedades-code-link) con 4609001 y 2809991
    // - "Código Banda" y "Frecuencia" muestran el icono de antena (.novedades-antena-cell-icon con lucide-radio-tower) en vez de "—"
    expect(html).toContain('>4609001</a>');
    expect(html).toContain('>2809991</a>');
    expect(html).not.toContain('No aplica para antena nueva');
    const antCellIcons = Array.from(
      html.matchAll(
        /<td class="is-antena-placeholder"><span class="novedades-antena-cell-icon"[^>]*>([\s\S]*?)<\/span><\/td>/g,
      ),
      (m) => m[1],
    );
    expect(antCellIcons).toHaveLength(4);
    for (const iconInner of antCellIcons) {
      expect(iconInner).toContain('lucide-radio-tower');
    }

    // 5. CSS: 2 bloques en paralelo y tabla móvil a todo el ancho sin bordes laterales
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const indexCssSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );
    expect(indexCssSource).toMatch(
      /\.novedades-type-pills\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/,
    );
    expect(indexCssSource).toMatch(
      /@media\s*\(max-width:\s*860px\)\s*\{[\s\S]*?\.novedades-table-section\s*\{[^}]*margin-left:\s*-14px;[^}]*margin-right:\s*-14px;[^}]*width:\s*calc\(100%\s*\+\s*28px\);[^}]*border-left:\s*none;[^}]*border-right:\s*none;[^}]*border-radius:\s*0;/,
    );
  });
});

describe('Unificación total de XFERA MÓVILES, S.A.U. (Yoigo y MásMóvil) dentro de Orange', () => {
  it('elimina masmovil de OPERATOR_ORDER y OPERATOR_META y normaliza cualquier entidad Xfera/Yoigo/MásMóvil a orange', () => {
    expect(OPERATOR_ORDER).toEqual([
      'movistar',
      'orange',
      'vodafone',
      'digi',
      'otros',
    ]);
    expect('masmovil' in OPERATOR_META).toBe(false);
    expect(OPERATOR_META.orange.description).toContain('Xfera Móviles');

    expect(isXferaLegalEntity('XFERA MÓVILES, S.A.U.')).toBe(true);
    expect(isXferaLegalEntity('XFERA MOVILES, S.A.')).toBe(true);
    expect(isXferaLegalEntity('YOIGO')).toBe(true);
    expect(isXferaLegalEntity('MASMOVIL IBERCOM, S.A.')).toBe(true);
    expect(isXferaLegalEntity('EUSKALTEL, S.A.')).toBe(true);
    expect(isXferaLegalEntity('R CABLE Y TELECABLE TELECOMUNICACIONES')).toBe(
      true,
    );
    expect(isXferaLegalEntity('ORANGE ESPAGNE, S.A.U.')).toBe(false);
    expect(isXferaLegalEntity('VODAFONE ESPAÑA, S.A.U.')).toBe(false);

    expect(normalizeOperatorKeyInput('masmovil')).toBe('orange');
    expect(
      normalizeOperatorKeyInput('otros', 'XFERA MÓVILES, S.A.U.'),
    ).toBe('orange');
    expect(
      normalizeOperatorKeyInput(undefined, 'XFERA MOVILES, S.A.'),
    ).toBe('orange');
    expect(normalizeOperatorKeyInput('orange', 'ORANGE ESPAGNE, S.A.U.')).toBe(
      'orange',
    );
    expect(normalizeOperatorKeyInput('invalid-op', 'DESCONOCIDA SL')).toBeNull();
  });

  it('fusiona Xfera en Orange por mismo GID y a < 30 m sin fusionar jamás dos estaciones nativas ORANGE ESPAGNE distintas y contabiliza Xfera aisladas en Orange', () => {
    const legacyRawPayload = {
      updatedAt: '2026-11-17T07:53:32Z',
      sourceUrl: 'https://geoportal.minetur.gob.es/VCTEL/vcne.do',
      total: 9,
      crawlStats: {
        requestsCount: 10,
        durationSeconds: 1,
        gridBoxesVisited: 2,
        subdividedBoxes: 0,
        zoomParam: 7,
        delaySeconds: 0.02,
      },
      operators: {
        movistar: {
          key: 'movistar',
          name: 'Movistar (Telefónica)',
          count: 1,
          legalEntities: ['TELEFONICA MOVILES ESPAÑA, S.A.U.'],
        },
        orange: {
          key: 'orange',
          name: 'Orange (MasOrange)',
          count: 4,
          legalEntities: ['ORANGE ESPAGNE, S.A.U.'],
        },
        vodafone: {
          key: 'vodafone',
          name: 'Vodafone España',
          count: 0,
          legalEntities: [],
        },
        masmovil: {
          key: 'masmovil',
          name: 'Yoigo / Grupo MásMóvil',
          count: 4,
          legalEntities: ['XFERA MÓVILES, S.A.U.', 'XFERA MOVILES, S.A.'],
        },
        digi: {
          key: 'digi',
          name: 'DIGI Spain',
          count: 0,
          legalEntities: [],
        },
        otros: {
          key: 'otros',
          name: 'Otros Operadores',
          count: 0,
          legalEntities: [],
        },
      },
      provinces: [
        {
          provincia: 'SEVILLA',
          count: 2,
          byOperator: { orange: 1, masmovil: 1 },
        },
        {
          provincia: 'BADAJOZ',
          count: 3,
          byOperator: { orange: 1, masmovil: 2 },
        },
        {
          provincia: 'MADRID',
          count: 4,
          byOperator: { movistar: 1, orange: 2, masmovil: 1 },
        },
      ],
      antenas: [
        // 1. Mismo GID exacto (ANDR9085A): Orange + Xfera -> 1 estación Orange con las 6 bandas y 0 mergedGids redundantes
        {
          id: 'ORANGE ESPAGNE, S.A.U. - ANDR9085A',
          gid: 'ANDR9085A',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 37.3891,
          lon: -5.9845,
          dir: 'AV CONSTITUCION 10',
          mun: 'SEVILLA',
          prov: 'SEVILLA',
          bandas: ['800 MHz', '900 MHz', '1800 MHz', '2100 MHz'],
          frecuencias: ['801.00 - 811.00', '935.10 - 949.90'],
          concesiones: [
            { ref: 'ORA-800', freq: '801.00 - 811.00' },
            { ref: 'ORA-900', freq: '935.10 - 949.90' },
          ],
          bandsScannedAt: '2026-11-16T18:00:00Z',
        },
        {
          id: 'XFERA MÓVILES, S.A.U. - ANDR9085A',
          gid: 'ANDR9085A',
          op: 'masmovil',
          opRaw: 'XFERA MÓVILES, S.A.U.',
          lat: 37.3891,
          lon: -5.9845,
          dir: 'AV CONSTITUCION 10',
          mun: 'SEVILLA',
          prov: 'SEVILLA',
          bandas: ['700 MHz', '1800 MHz', '3500 MHz'],
          frecuencias: [
            '758.00 - 768.00',
            '1805.00 - 1825.00',
            '3400.00 - 3480.00',
          ],
          concesiones: [
            { ref: 'XFE-700', freq: '758.00 - 768.00' },
            { ref: 'XFE-3500', freq: '3400.00 - 3480.00' },
          ],
          bandsScannedAt: '2026-11-17T06:00:00Z',
        },
        // 2. Co-ubicadas a < 30 m (~4.5 m) con GID hermano (EXTR6353E + EXTR6353A) -> 1 estación Orange con mergedGids
        {
          id: 'ORANGE ESPAGNE, S.A.U. - EXTR6353E',
          gid: 'EXTR6353E',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 38.8794,
          lon: -6.9707,
          dir: 'AV COLON 5',
          mun: 'BADAJOZ',
          prov: 'BADAJOZ',
          bandas: ['800 MHz', '900 MHz', '1800 MHz', '2100 MHz'],
          frecuencias: ['801.00 - 811.00'],
          concesiones: [{ ref: 'ORA-EXT-800', freq: '801.00 - 811.00' }],
        },
        {
          id: 'XFERA MÓVILES, S.A.U. - EXTR6353A',
          gid: 'EXTR6353A',
          op: 'masmovil',
          opRaw: 'XFERA MÓVILES, S.A.U.',
          lat: 38.87944,
          lon: -6.9707,
          dir: 'AV COLON 5',
          mun: 'BADAJOZ',
          prov: 'BADAJOZ',
          bandas: ['700 MHz', '3500 MHz'],
          frecuencias: ['758.00 - 768.00', '3400.00 - 3480.00'],
          concesiones: [{ ref: 'XFE-EXT-3500', freq: '3400.00 - 3480.00' }],
        },
        // 3. Estación Xfera aislada (>= 30 m: > 5 km) -> se mantiene como emplazamiento independiente bajo op: 'orange'
        {
          id: 'XFERA MOVILES, S.A. - EXTR6566A',
          gid: 'EXTR6566A',
          op: 'masmovil',
          opRaw: 'XFERA MOVILES, S.A.',
          lat: 38.94,
          lon: -7.02,
          dir: 'POLIGONO EL NEVERO 12',
          mun: 'BADAJOZ',
          prov: 'BADAJOZ',
          bandas: ['1800 MHz', '2100 MHz', '2600 MHz'],
          frecuencias: ['2595.00 - 2605.00'],
          concesiones: [{ ref: 'XFE-B38', freq: '2595.00 - 2605.00' }],
        },
        // 4. Guardia nativa Orange (18–30 m): dos ORANGE ESPAGNE con GID distinto a ~22.2 m (>= 18 m y < 30 m)
        //    con un Xfera intermedio a ~10 m / ~12.2 m -> ORA-NAT-1 absorbe XFE-BRIDGE, y ORA-NAT-2 NO se fusiona con ORA-NAT-1
        {
          id: 'ORANGE ESPAGNE, S.A.U. - ORA-NAT-1',
          gid: 'ORA-NAT-1',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 40.42,
          lon: -3.7,
          dir: 'FUENCARRAL 10',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['800 MHz'],
        },
        {
          id: 'XFERA MÓVILES, S.A.U. - XFE-BRIDGE',
          gid: 'XFE-BRIDGE',
          op: 'masmovil',
          opRaw: 'XFERA MÓVILES, S.A.U.',
          lat: 40.42009,
          lon: -3.7,
          dir: 'FUENCARRAL 10',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['3500 MHz'],
        },
        {
          id: 'ORANGE ESPAGNE, S.A.U. - ORA-NAT-2',
          gid: 'ORA-NAT-2',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 40.4202,
          lon: -3.7,
          dir: 'FUENCARRAL 12',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['2100 MHz'],
        },
        // 5. Testigo Movistar
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800099',
          gid: '2800099',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 40.45,
          lon: -3.69,
          dir: 'CASTELLANA 99',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['700 MHz'],
        },
      ],
    };

    const parsed = parseCustomAntenasJson(legacyRawPayload);
    expect('masmovil' in parsed.operators).toBe(false);
    expect(Object.keys(parsed.operators)).toEqual([
      'movistar',
      'orange',
      'vodafone',
      'digi',
      'otros',
    ]);
    // De 9 registros iniciales: 3 declaraciones Xfera co-ubicadas fusionadas -> 6 estaciones totales (1 movistar + 5 orange)
    expect(parsed.total).toBe(6);
    expect(parsed.antenas).toHaveLength(6);
    expect(parsed.operators.movistar.count).toBe(1);
    expect(parsed.operators.orange.count).toBe(5);
    expect(parsed.operators.orange.legalEntities).toEqual([
      'ORANGE ESPAGNE, S.A.U.',
      'XFERA MOVILES, S.A.',
      'XFERA MÓVILES, S.A.U.',
    ]);
    expect(parsed.crawlStats.xferaFusedIntoOrange).toBe(3);

    // Idempotencia al volver a ejecutar fuseXferaIntoOrangeInDataset
    expect(fuseXferaIntoOrangeInDataset(parsed)).toBe(parsed);

    const byGid = new Map(parsed.antenas.map((a) => [a.gid, a]));
    const andr = byGid.get('ANDR9085A');
    expect(andr?.op).toBe('orange');
    expect(andr?.id).toBe('ORANGE ESPAGNE, S.A.U. - ANDR9085A');
    expect(andr?.mergedGids).toBeUndefined();
    expect(andr?.bandas).toEqual([
      '700 MHz',
      '800 MHz',
      '900 MHz',
      '1800 MHz',
      '2100 MHz',
      '3500 MHz',
    ]);
    expect(andr?.concesiones).toHaveLength(4);
    expect(andr?.bandsScannedAt).toBe('2026-11-17T06:00:00Z');

    const extrFused = byGid.get('EXTR6353E');
    expect(extrFused?.op).toBe('orange');
    expect(extrFused?.mergedGids).toEqual(['EXTR6353E', 'EXTR6353A']);
    expect(extrFused?.bandas).toEqual([
      '700 MHz',
      '800 MHz',
      '900 MHz',
      '1800 MHz',
      '2100 MHz',
      '3500 MHz',
    ]);
    expect(byGid.has('EXTR6353A')).toBe(false);

    const extrStandalone = byGid.get('EXTR6566A');
    expect(extrStandalone?.op).toBe('orange');
    expect(extrStandalone?.opRaw).toBe('XFERA MOVILES, S.A.');
    expect(extrStandalone?.bandas).toEqual([
      '1800 MHz',
      '2100 MHz',
      '2600 MHz',
    ]);

    expect(byGid.get('ORA-NAT-1')?.bandas).toEqual(['800 MHz', '3500 MHz']);
    expect(byGid.get('ORA-NAT-1')?.mergedGids).toEqual([
      'ORA-NAT-1',
      'XFE-BRIDGE',
    ]);
    expect(byGid.get('ORA-NAT-2')?.bandas).toEqual(['2100 MHz']);
    expect(byGid.get('ORA-NAT-2')?.mergedGids).toBeUndefined();

    // Estructuras derivadas indexan GIDs absorbidos (EXTR6353A y XFE-BRIDGE) tanto en byGid como en el buscador
    const derived = buildDerivedAntenasStructures(parsed);
    expect(derived.byGid.get('EXTR6353A')?.gid).toBe('EXTR6353E');
    expect(
      filterAntenas({
        derived,
        searchQuery: 'EXTR6353A',
        selectedComunidad: '',
        selectedProvince: '',
        activeOperators: [...OPERATOR_ORDER],
      }).map((a) => a.gid),
    ).toEqual(['EXTR6353E']);
  });

  it('normaliza novedades heredadas de Xfera a Orange, verifica las vistas SSR sin rastro separado de MásMóvil/Yoigo y valida public/data/antenas.json', async () => {
    const legacyNov = parseCustomNovedadesJson({
      updatedAt: '2026-11-17T18:00:00Z',
      previousScanAt: '2026-11-16T18:00:00Z',
      scanId: 'scan-xfera-test',
      isBaselineScan: false,
      total: 1,
      antenasNuevas: 0,
      frecuenciasNuevas: 1,
      novedades: [
        {
          id: 'freq:xfe:EXTR6566A:3500',
          tipo: 'frecuencia',
          op: 'masmovil',
          opRaw: 'XFERA MÓVILES, S.A.U.',
          codigo: 'EXTR6566A',
          antennaId: 'XFERA MÓVILES, S.A.U. - EXTR6566A',
          codigoBanda: 'X-3500',
          frecuencia: '3400.00 - 3480.00 MHz',
          ubicacion: 'BADAJOZ (BADAJOZ)',
          prov: 'BADAJOZ',
          scannedAt: '2026-11-17T18:00:00Z',
          fecha: '17/11/2026 19:00:00',
          scanId: 'scan-xfera-test',
        },
      ],
    });
    expect(legacyNov.novedades[0]?.op).toBe('orange');

    const sampleAntenas = createSampleCustomDataset();
    const derived = buildDerivedAntenasStructures(sampleAntenas);

    const filterHtml = renderToStaticMarkup(
      createElement(FilterPanel, {
        derived,
        filteredAntenas: derived.dataset.antenas,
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
        activeOperators: [...OPERATOR_ORDER],
        onToggleOperator: () => {},
        onSelectAllOperators: () => {},
        onClearAllOperators: () => {},
        hasActiveFilters: false,
        onResetFilters: () => {},
        onFlyTo: () => {},
      }),
    );
    expect(filterHtml).not.toContain('MásMóvil');
    expect(filterHtml).not.toContain('Yoigo');
    expect(filterHtml).toContain('Orange');

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['antenas-dataset'], sampleAntenas);
    queryClient.setQueryData(['novedades-dataset'], legacyNov);
    queryClient.setQueryData(['scan-status'], null);

    const root = createRootRoute({
      component: () =>
        createElement(WorkspaceProvider, null, createElement(Outlet)),
    });
    const novR = createRoute({
      getParentRoute: () => root,
      path: '/novedades',
      component: NovedadesView,
    });
    const novRouter = createRouter({
      routeTree: root.addChildren([novR]),
      history: createMemoryHistory({ initialEntries: ['/novedades'] }),
    });
    await novRouter.load();
    const novHtml = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(RouterProvider, { router: novRouter }),
      ),
    );
    expect(novHtml).not.toContain('novedades-op-chip-masmovil');
    expect(novHtml).not.toContain('MásMóvil');
    expect(novHtml).toContain('id="novedades-op-chip-orange"');
    expect(novHtml).toContain('>Orange</span>');

    // Verificación directa del dataset real public/data/antenas.json
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const rawStaticAntenas = JSON.parse(
      readFileSync(
        new URL('../../public/data/antenas.json', import.meta.url),
        'utf-8',
      ),
    ) as AntenasDataset & { operators: Record<string, unknown> };
    expect('masmovil' in rawStaticAntenas.operators).toBe(false);
    expect(Object.keys(rawStaticAntenas.operators)).toEqual([
      'movistar',
      'orange',
      'vodafone',
      'digi',
      'otros',
    ]);
    expect(rawStaticAntenas.total).toBe(rawStaticAntenas.antenas.length);

    const actualCountsByOp = rawStaticAntenas.antenas.reduce<
      Record<string, number>
    >((acc, a) => {
      acc[a.op] = (acc[a.op] ?? 0) + 1;
      return acc;
    }, {});
    for (const opKey of OPERATOR_ORDER) {
      expect(rawStaticAntenas.operators[opKey].count).toBe(
        actualCountsByOp[opKey] ?? 0,
      );
    }
    expect(
      OPERATOR_ORDER.reduce(
        (sum, opKey) => sum + rawStaticAntenas.operators[opKey].count,
        0,
      ),
    ).toBe(rawStaticAntenas.total);
    expect(rawStaticAntenas.operators.orange.count).toBeGreaterThan(0);
    expect(
      rawStaticAntenas.antenas.some(
        (a) => isXferaLegalEntity(a.opRaw) && a.op !== 'orange',
      ),
    ).toBe(false);
    expect(
      rawStaticAntenas.antenas.some(
        (a) => (a as unknown as { op: string }).op === 'masmovil',
      ),
    ).toBe(false);
    expect(
      rawStaticAntenas.provinces.some(
        (p) => 'masmovil' in (p.byOperator as Record<string, unknown>),
      ),
    ).toBe(false);
  });
});

describe('Mapa — Controles flotantes inferiores, Filtros a la derecha de Secciones, botón de opciones compacto sin flecha, icono "i" reducido y medición persistente de hasta 10 puntos', () => {
  it('permite seleccionar hasta 10 puntos en modo medir y mantiene las mediciones intactas al tocar de nuevo tras llegar al límite', async () => {
    expect(AntenasMapModule.MAX_MEASURE_POINTS).toBe(10);

    const routeCoords = [
      { lat: 40.4168, lon: -3.7038, label: 'Punto 1 · Madrid' },
      { lat: 40.6337, lon: -3.1674, label: 'Punto 2 · Guadalajara' },
      { lat: 41.6488, lon: -0.8891, label: 'Punto 3 · Zaragoza' },
      { lat: 41.6176, lon: 0.62, label: 'Punto 4 · Lleida' },
      { lat: 41.3874, lon: 2.1686, label: 'Punto 5 · Barcelona' },
      { lat: 41.1189, lon: 1.2445, label: 'Punto 6 · Tarragona' },
      { lat: 39.9864, lon: -0.0513, label: 'Punto 7 · Castellón' },
      { lat: 39.4699, lon: -0.3763, label: 'Punto 8 · Valencia' },
      { lat: 38.9943, lon: -1.8585, label: 'Punto 9 · Albacete' },
      { lat: 40.0704, lon: -2.1374, label: 'Punto 10 · Cuenca' },
    ];

    let currentPoints: { lat: number; lon: number; label?: string }[] = [];
    for (let i = 0; i < routeCoords.length; i++) {
      currentPoints = AntenasMapModule.appendMeasurePointWithLimit(
        currentPoints,
        routeCoords[i],
      );
      expect(currentPoints).toHaveLength(i + 1);
      expect(currentPoints[i]).toEqual(routeCoords[i]);
    }

    expect(currentPoints).toHaveLength(10);

    // Tocar de nuevo la pantalla una vez alcanzado el límite de 10 puntos NO borra ni reinicia la medición
    const extraTap1 = AntenasMapModule.appendMeasurePointWithLimit(
      currentPoints,
      { lat: 37.3891, lon: -5.9845, label: 'Toque extra 11 · Sevilla' },
    );
    const extraTap2 = AntenasMapModule.appendMeasurePointWithLimit(extraTap1, {
      lat: 43.263,
      lon: -2.935,
      label: 'Toque extra 12 · Bilbao',
    });
    expect(extraTap1).toBe(currentPoints);
    expect(extraTap2).toBe(currentPoints);
    expect(extraTap2).toHaveLength(10);
    expect(extraTap2).toEqual(routeCoords);

    // Geometría GeoJSON completa para los 10 puntos (1 polilínea continua, 9 tramos intermedios, 1 total acumulado y 10 vértices numerados)
    const geojson10 = AntenasMapModule.buildMeasureGeoJson(currentPoints);
    const lineFeatures = geojson10.features.filter(
      (f) => f.properties.kind === 'measure-line',
    );
    const midpointFeatures = geojson10.features.filter(
      (f) => f.properties.kind === 'measure-midpoint',
    );
    const totalFeatures = geojson10.features.filter(
      (f) => f.properties.kind === 'measure-total',
    );
    const pointFeatures = geojson10.features.filter(
      (f) => f.properties.kind === 'measure-point',
    );

    expect(lineFeatures).toHaveLength(1);
    if (lineFeatures[0].geometry.type === 'LineString') {
      expect(lineFeatures[0].geometry.coordinates).toHaveLength(10);
    }
    expect(midpointFeatures).toHaveLength(9);
    expect(midpointFeatures.map((f) => f.properties.segmentIndex)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9,
    ]);
    expect(totalFeatures).toHaveLength(1);
    expect(totalFeatures[0].properties.distanceLabel).toMatch(/^Total:\s+/);
    expect(pointFeatures).toHaveLength(10);
    expect(pointFeatures.map((f) => f.properties.pointTag)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '10',
    ]);

    // Con 2 puntos exactos no duplica etiqueta total sobre el único tramo
    const geojson2 = AntenasMapModule.buildMeasureGeoJson(
      currentPoints.slice(0, 2),
    );
    expect(
      geojson2.features.filter((f) => f.properties.kind === 'measure-midpoint'),
    ).toHaveLength(1);
    expect(
      geojson2.features.filter((f) => f.properties.kind === 'measure-total'),
    ).toHaveLength(0);

    // Guarda explícita en handleMapClick: al llegar a MAX_MEASURE_POINTS ignora clics en el mapa sin vaciar ni sobrescribir
    expect(antenasMapRawSource).toMatch(
      /if\s*\(\s*measureModeActiveRef\.current\s*\)\s*\{[\s\S]*?if\s*\(\s*currentPts\.length\s*>=\s*MAX_MEASURE_POINTS\s*\)\s*\{\s*return;\s*\}/,
    );

    // WorkspaceProvider solo limpia las mediciones al cambiar/desactivar el modo de medición
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const workspaceSource = readFileSync(
      new URL('./WorkspaceProvider.tsx', import.meta.url),
      'utf-8',
    );
    expect(workspaceSource).not.toContain('pts.length >= 2');
  });

  it('sitúa todas las ventanas flotantes del mapa abajo del todo, coloca Filtros a la derecha de Secciones, estrecha el botón de opciones sin flecha hacia abajo y reduce el icono "i"', async () => {
    // 1. El botón de opciones del mapa (#map-style-switcher-btn) no importa ni renderiza flecha hacia abajo (ChevronDown)
    expect(mapOverlaysRawSource).not.toContain('ChevronDown');
    const overlaysHtml = renderToStaticMarkup(
      createElement(MapOverlays, {
        styleId: 'liberty',
        onStyleChange: () => {},
        onFlyToRegion: () => {},
        measurePoints: [],
        onMeasurePointsChange: () => {},
        measureModeActive: false,
        onToggleMeasureMode: () => {},
        lock3dPitch: true,
        onToggleLock3dPitch: () => {},
        clusteringLevel: 'normal',
        onClusteringLevelChange: () => {},
        showBandsOnMap: false,
        onToggleShowBandsOnMap: () => {},
      }),
    );

    expect(overlaysHtml).toContain('id="map-style-switcher-btn"');
    expect(overlaysHtml).toContain('map-style-switcher-btn');
    expect(overlaysHtml).not.toContain('lucide-chevron-down');
    expect(overlaysHtml).toContain(
      'Medir distancia seleccionando hasta 10 puntos en el mapa',
    );

    // 2. En MapaView, tanto en escritorio como en móvil "Secciones" precede a "Filtros" dentro de contenedores horizontales (flex-direction: row)
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const mapaViewSource = readFileSync(
      new URL('../views/MapaView.tsx', import.meta.url),
      'utf-8',
    );
    expect(
      mapaViewSource.indexOf('id="desktop-open-sections-btn"'),
    ).toBeLessThan(mapaViewSource.indexOf('id="sidebar-reopen-btn"'));
    expect(
      mapaViewSource.indexOf('id="mobile-open-sections-btn"'),
    ).toBeLessThan(mapaViewSource.indexOf('id="mobile-open-filters-btn"'));

    // 3. Verificación estructural de reglas CSS en index.css y map.css
    const indexCssSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );
    const mapCssSource = readFileSync(
      new URL('../styles/map.css', import.meta.url),
      'utf-8',
    );

    // Controles flotantes izquierdos del mapa abajo del todo y en fila (Filtros a la derecha de Secciones)
    expect(indexCssSource).toMatch(
      /\.desktop-floating-controls\s*\{[\s\S]*?top:\s*auto;[\s\S]*?bottom:\s*calc\(12px\s*\+\s*env\(safe-area-inset-bottom,\s*0px\)\);[\s\S]*?flex-direction:\s*row;/,
    );
    expect(indexCssSource).toMatch(
      /\.mobile-controls-bar\s*\{[\s\S]*?top:\s*auto;[\s\S]*?bottom:\s*calc\(12px\s*\+\s*env\(safe-area-inset-bottom,\s*0px\)\);[\s\S]*?flex-direction:\s*row;/,
    );

    // Herramientas flotantes derechas abajo del todo y menú desplegable abriendo hacia arriba
    expect(mapCssSource).toMatch(
      /\.map-overlay-top-stack\s*\{[\s\S]*?top:\s*auto;[\s\S]*?bottom:\s*calc\(12px\s*\+\s*env\(safe-area-inset-bottom,\s*0px\)\);[\s\S]*?flex-direction:\s*column-reverse;/,
    );
    expect(mapCssSource).toMatch(
      /\.map-style-popover\s*\{[\s\S]*?top:\s*auto;[\s\S]*?bottom:\s*calc\(100%\s*\+\s*8px\);/,
    );

    // Botón de opciones del mapa más estrecho
    expect(mapCssSource).toMatch(
      /\.map-tool-btn\.map-style-switcher-btn\s*\{[\s\S]*?padding:\s*0\s+7px;/,
    );

    // Controles nativos inferiores derechos elevados sobre la barra inferior y sin control flotante de atribución
    expect(mapCssSource).toMatch(
      /\.antenas-map-root\s+\.maplibregl-ctrl-bottom-right,[\s\S]*?bottom:\s*calc\(46px\s*\+\s*env\(safe-area-inset-bottom,\s*0px\)\);/,
    );
    const antenasMapSource = readFileSync(
      new URL('../components/map/AntenasMap.tsx', import.meta.url),
      'utf-8',
    );
    expect(antenasMapSource).not.toContain('AttributionControl');
    expect(mapCssSource).not.toContain('maplibregl-ctrl-attrib');
  });
});

describe('Bandas RF en Filtros y Estadísticas (N28, N28+, B20, G9, B3, B1, B38, B7, B7+, N78, N258) y mini separador en carteles del mapa', () => {
  function createFull11BandsFixture(): AntenasDataset {
    const base = createSampleCustomDataset();
    return {
      ...base,
      total: 8,
      antenas: [
        // 1. N28 normal (10 MHz: 778.00 - 788.00) + B20 + G9 + B3
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - BAND01',
          gid: 'BAND01',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 40.41,
          lon: -3.7,
          dir: 'GRAN VIA 1',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['700 MHz', '800 MHz', '900 MHz', '1800 MHz'],
          frecuencias: [
            '778.00 - 788.00',
            '801.00 - 811.00',
            '935.10 - 949.90',
            '1805.00 - 1825.00',
          ],
        },
        // 2. N28+ bloque completo de 30 MHz ("758.00 -788.00" sin espacio tras guion) -> SOLO N28+, NUNCA N28
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - BAND02',
          gid: 'BAND02',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 40.42,
          lon: -3.71,
          dir: 'ALCALA 10',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['700 MHz'],
          frecuencias: ['758.00 -788.00'],
        },
        // 3. N28+ bloque completo ("758.00 - 788.00") + sub-rango 758-768 + B1 -> N28+ absorbe el sub-rango 700 MHz
        {
          id: 'ORANGE ESPAGNE, S.A.U. - BAND03',
          gid: 'BAND03',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 40.43,
          lon: -3.72,
          dir: 'CASTELLANA 20',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['700 MHz', '2100 MHz'],
          frecuencias: [
            '758.00 - 768.00',
            '758.00 - 788.00',
            '2110.00 - 2130.00',
          ],
        },
        // 4. Solo B7+ ("2680.00 - 2690.00") aunque bandas diga '2600 MHz' -> SOLO B7+, NUNCA B7 ni B38
        {
          id: 'ORANGE ESPAGNE, S.A.U. - BAND04',
          gid: 'BAND04',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 40.44,
          lon: -3.73,
          dir: 'GOYA 30',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['2600 MHz'],
          frecuencias: ['2680.00 - 2690.00'],
        },
        // 5. Dual B7 ("2640.00 - 2660.00") + B7+ ("2680.00 - 2690.00") + N78 -> B7 + B7+ + N78
        {
          id: 'ORANGE ESPAGNE, S.A.U. - BAND05',
          gid: 'BAND05',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 40.45,
          lon: -3.74,
          dir: 'SERRANO 40',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['2600 MHz', '3500 MHz'],
          frecuencias: [
            '2640.00 - 2660.00',
            '2680.00 - 2690.00',
            '3600.00 - 3710.00',
          ],
        },
        // 6. Solo B7 normal ("2620.00 - 2640.00") -> SOLO B7, NUNCA B7+ ni B38
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - BAND06',
          gid: 'BAND06',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 40.46,
          lon: -3.75,
          dir: 'PRINCESA 50',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['2600 MHz'],
          frecuencias: ['2620.00 - 2640.00'],
        },
        // 7. Solo B38 TDD ("2595.00 - 2615.00") -> SOLO B38, NUNCA B7 ni B7+
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - BAND07',
          gid: 'BAND07',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 40.47,
          lon: -3.76,
          dir: 'ATOCHA 60',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['2600 MHz'],
          frecuencias: ['2595.00 - 2615.00'],
        },
        // 8. N258 mmWave ("25.70 - 26.70") + B3 ("1845.00 - 1865.00")
        {
          id: 'DIGI SPAIN TELECOM, S.L.U. - BAND08',
          gid: 'BAND08',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          lat: 40.48,
          lon: -3.77,
          dir: 'CASTELLANA 200',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['1800 MHz', '26 GHz'],
          frecuencias: ['1845.00 - 1865.00', '25.70 - 26.70'],
        },
      ],
    };
  }

  it('separa estrictamente B7+ (2680.00 - 2690.00) de B7 y B38, y N28+ (758.00 - 788.00) de N28 en filtros, búsqueda y carteles', () => {
    expect(ALL_RF_BAND_CODES).toEqual([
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
    expect(ALL_BAND_CODES_ASC).toEqual(ALL_RF_BAND_CODES);
    expect(bandCodeToDomId('B3')).toBe('filter-band-b3');
    expect(bandCodeToDomId('B38')).toBe('filter-band-b38');
    expect(bandCodeToDomId('B7+')).toBe('filter-band-b7-plus');
    expect(bandCodeToDomId('N28+')).toBe('filter-band-n28-plus');

    const derived = buildDerivedAntenasStructures(createFull11BandsFixture());
    expect(derived.availableBands).toEqual([
      { band: 'N28', count: 3 },
      { band: 'N28+', count: 2 },
      { band: 'B20', count: 1 },
      { band: 'G9', count: 1 },
      { band: 'B3', count: 2 },
      { band: 'B1', count: 1 },
      { band: 'B38', count: 1 },
      { band: 'B7', count: 2 },
      { band: 'B7+', count: 2 },
      { band: 'N78', count: 1 },
      { band: 'N258', count: 1 },
    ]);

    // Consistencia total entre resolveAntennaRfBandCodes (ascendente) y extractAntennaBandCodes (descendente)
    for (const ant of derived.dataset.antenas) {
      const asc = resolveAntennaRfBandCodes(ant);
      const desc = extractAntennaBandCodes(ant);
      expect([...desc].reverse()).toEqual(asc);
      expect(computeAntennaRfBandMask(ant)).toBeGreaterThan(0);
    }

    const byBand = (bands: string[], exclusive = false) =>
      filterAntenas({
        derived,
        searchQuery: '',
        selectedProvince: '',
        activeOperators: [...OPERATOR_ORDER],
        selectedBands: bands,
        exclusiveBands: exclusive,
      }).map((a) => a.gid);

    // Filtros de banda individuales y modo "Exclusivamente" (N28 incluye también N28+, mientras que N28+ es estricto)
    expect(byBand(['N28'])).toEqual(['BAND01', 'BAND02', 'BAND03']);
    expect(byBand(['N28'], true)).toEqual(['BAND02']);
    expect(byBand(['N28', 'B1'], true)).toEqual(['BAND03']);
    expect(byBand(['N28', 'B20', 'G9', 'B3'], true)).toEqual(['BAND01']);
    expect(byBand(['N28+'])).toEqual(['BAND02', 'BAND03']);
    expect(byBand(['N28+'], true)).toEqual(['BAND02']);
    expect(byBand(['N28+', 'B1'], true)).toEqual(['BAND03']);
    expect(byBand(['B7+'])).toEqual(['BAND04', 'BAND05']);
    expect(byBand(['B7+'], true)).toEqual(['BAND04']);
    expect(byBand(['B7'])).toEqual(['BAND05', 'BAND06']);
    expect(byBand(['B7'], true)).toEqual(['BAND06']);
    expect(byBand(['B7', 'B7+', 'N78'], true)).toEqual(['BAND05']);
    expect(byBand(['B38'])).toEqual(['BAND07']);
    expect(byBand(['B38'], true)).toEqual(['BAND07']);
    expect(byBand(['B3'])).toEqual(['BAND01', 'BAND08']);
    expect(byBand(['N258'])).toEqual(['BAND08']);

    // Búsqueda textual exacta por B7+, N28+, B38 y B3 sin colisiones
    const byQuery = (q: string) =>
      filterAntenas({
        derived,
        searchQuery: q,
        selectedProvince: '',
        activeOperators: [...OPERATOR_ORDER],
      }).map((a) => a.gid);

    expect(byQuery('B7+')).toEqual(['BAND04', 'BAND05']);
    expect(byQuery('b7+')).toEqual(['BAND04', 'BAND05']);
    expect(byQuery('B7')).toEqual(['BAND05', 'BAND06']);
    expect(byQuery('N28+')).toEqual(['BAND02', 'BAND03']);
    expect(byQuery('n28+')).toEqual(['BAND02', 'BAND03']);
    expect(byQuery('N28')).toEqual(['BAND01']);
    expect(byQuery('B38')).toEqual(['BAND07']);
    expect(byQuery('B3')).toEqual(['BAND01', 'BAND08']);
  });

  it('renderiza Bandas (y no Frecuencias) con las 11 categorías en FilterPanel', () => {
    const dataset = createFull11BandsFixture();
    const derived = buildDerivedAntenasStructures(dataset);

    const filterHtml = renderToStaticMarkup(
      createElement(FilterPanel, {
        derived,
        filteredAntenas: derived.dataset.antenas,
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
        selectedBands: ['B3', 'B7+', 'N28+'],
        onToggleBand: () => {},
        onClearBands: () => {},
        exclusiveBands: true,
        onExclusiveBandsChange: () => {},
        activeOperators: [...OPERATOR_ORDER],
        onToggleOperator: () => {},
        onSelectAllOperators: () => {},
        onClearAllOperators: () => {},
        hasActiveFilters: true,
        onResetFilters: () => {},
        onFlyTo: () => {},
      }),
    );

    expect(filterHtml).toContain('aria-label="Filtrar por bandas"');
    expect(filterHtml).toContain(
      '<div class="field-label bands-field-label"><span>Bandas</span></div>',
    );
    expect(filterHtml).not.toContain('Bandas ·');
    expect(filterHtml).not.toContain('id="bands-select-all-btn"');
    expect(filterHtml).not.toContain('>Frecuencias');
    for (const code of ALL_RF_BAND_CODES) {
      expect(filterHtml).toContain(`id="${bandCodeToDomId(code)}"`);
      if (code.endsWith('+')) {
        expect(filterHtml).toContain(
          `>${code.slice(0, -1)}<span class="band-filter-pill-plus">+</span><`,
        );
      } else {
        expect(filterHtml).toContain(`>${code}<`);
      }
    }
    expect(filterHtml).not.toContain('>1800 MHz<');
    expect(filterHtml).not.toContain('>2600 MHz<');
    expect(filterHtml).toContain('bands-exclusive-compact');
    expect(filterHtml).toContain('id="filter-bands-exclusive-checkbox"');
    expect(filterHtml).toContain('>U<');
    expect(filterHtml).toContain('>\u2209<');
    expect(filterHtml).toContain('>Y<');
    expect(filterHtml).not.toContain('Por defecto:');
  });

  it('verifica en public/data/antenas.json real la partición exacta de N28/N28+ y B7/B7+/B38 y el mini separador en carteles del mapa', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const rawDataset = JSON.parse(
      readFileSync(
        new URL('../../public/data/antenas.json', import.meta.url),
        'utf-8',
      ),
    ) as unknown;
    const dataset = parseCustomAntenasJson(rawDataset);
    const derived = buildDerivedAntenasStructures(dataset);

    expect(derived.availableBands.map((b) => b.band)).toEqual([
      ...ALL_RF_BAND_CODES,
    ]);
    const countsByBand = Object.fromEntries(
      derived.availableBands.map((b) => [b.band, b.count]),
    );
    const maskBandCounts = new Uint32Array(ALL_RF_BAND_CODES.length);

    // Ninguna estación del censo real tiene N28 y N28+ simultáneamente (partición disjunta exacta de 700 MHz)
    for (let i = 0; i < derived.dataset.antenas.length; i++) {
      const mask = derived.bandCodeMasks[i];
      expect((mask & 0b11) === 0b11).toBe(false);
      for (let b = 0; b < ALL_RF_BAND_CODES.length; b++) {
        if ((mask & (1 << b)) !== 0) {
          maskBandCounts[b] += 1;
        }
      }
    }

    ALL_RF_BAND_CODES.forEach((band, idx) => {
      expect(Number.isInteger(countsByBand[band])).toBe(true);
      const expectedCount =
        band === 'N28'
          ? maskBandCounts[0] + maskBandCounts[1]
          : maskBandCounts[idx];
      expect(countsByBand[band]).toBe(expectedCount);
      expect(countsByBand[band]).toBeGreaterThanOrEqual(0);
      expect(countsByBand[band]).toBeLessThanOrEqual(
        derived.dataset.antenas.length,
      );
    });
    expect(
      filterAntenas({
        derived,
        searchQuery: '',
        selectedProvince: '',
        activeOperators: [...OPERATOR_ORDER],
        selectedBands: ['N28'],
      }).length,
    ).toBe(countsByBand['N28']);
    expect(
      filterAntenas({
        derived,
        searchQuery: '',
        selectedProvince: '',
        activeOperators: [...OPERATOR_ORDER],
        selectedBands: ['N28+'],
      }).length,
    ).toBe(countsByBand['N28+']);
    expect(countsByBand['N28']).toBeGreaterThan(countsByBand['N28+']);
    expect(countsByBand['N28+']).toBeGreaterThan(0);
    expect(countsByBand['B7']).toBeGreaterThan(0);
    expect(countsByBand['B7+']).toBeGreaterThan(0);

    // Mini separador discreto (#1E293B) entre bandas adyacentes en los carteles del mapa
    const fillOps: Array<{ text?: string; isDot?: boolean; fillStyle: string }> =
      [];
    const fakeCtx = {
      font: '',
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      shadowColor: '',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      textAlign: 'left',
      textBaseline: 'middle',
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      closePath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      quadraticCurveTo: () => {},
      arc: () => {
        fillOps.push({ isDot: true, fillStyle: '' });
      },
      fill: function (this: { fillStyle: string }) {
        const last = fillOps[fillOps.length - 1];
        if (last && last.isDot && !last.fillStyle) {
          last.fillStyle = this.fillStyle;
        }
      },
      stroke: () => {},
      measureText: (txt: string) => ({ width: txt.length * 12 }),
      fillText: function (this: { fillStyle: string }, txt: string) {
        fillOps.push({ text: txt, fillStyle: this.fillStyle });
      },
      getImageData: (_x: number, _y: number, w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4),
      }),
    };

    const prevDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => fakeCtx,
      }),
    };
    try {
      renderBandCardSprite([
        { op: 'orange', color: '#FF7900', text: 'N78 B7+ B7 N28+' },
        { op: 'digi', color: '#0055A4', text: 'B3' },
      ]);
    } finally {
      if (prevDoc === undefined) {
        delete (globalThis as { document?: unknown }).document;
      } else {
        (globalThis as { document?: unknown }).document = prevDoc;
      }
    }

    const drawnTokens = fillOps.filter((op) => op.text !== undefined);
    const drawnDots = fillOps.filter((op) => op.isDot);
    expect(drawnTokens.map((t) => t.text)).toEqual([
      'N78',
      'B7+',
      'B7',
      'N28+',
      'B3',
    ]);
    // 4 bandas en la fila de Orange -> 3 puntos separadores; 1 banda en la fila de DIGI -> 0 puntos separadores
    expect(drawnDots).toHaveLength(3);
    for (const dot of drawnDots) {
      expect(dot.fillStyle).toBe(BAND_SEPARATOR_DOT_COLOR);
    }
  }, 15_000);
});

describe('Mapa — Capa cartográfica de teselas OpenStreetMap en modo Retina (4×)', () => {
  it('incluye OSM Retina ("osm") junto con los otros 3 estilos vectoriales con identificadores únicos y constantes oficiales sincronizadas', () => {
    const ids = OPENFREEMAP_STYLES.map((style) => style.id);
    expect(new Set(ids).size).toBe(OPENFREEMAP_STYLES.length);
    expect(ids).toContain('osm');
    expect(ids).toContain('google-standard');
    expect(ids).toContain('google-hybrid');
    expect(ids).toContain('liberty');
    expect(ids).not.toContain('positron');
    expect(ids).not.toContain('bright');
    expect(ids).toContain('dark');
    expect(ids).toContain('fiord');
    expect(OPENFREEMAP_STYLES).toHaveLength(6);

    const osmStyle = OPENFREEMAP_STYLES.find((style) => style.id === 'osm');
    expect(osmStyle).toBeDefined();
    expect(OPENFREEMAP_STYLES[0]).toEqual(osmStyle);
    expect(osmStyle?.label).toBe('OSM Retina');
    expect(osmStyle?.description).toBe(
      'OpenStreetMap en modo Retina (teselas 4×)',
    );
    expect(osmStyle?.isDark).toBe(false);
    expect(osmStyle?.url).toBe('https://tile.openstreetmap.org/{z}/{x}/{y}.png');
    expect(osmStyle?.url).toBe(OSM_RETINA_TILE_URL);
    expect(OSM_STANDARD_TILE_URL).toBe(OSM_RETINA_TILE_URL);
    expect(OSM_RETINA_TILE_SIZE).toBe(64);
    expect(OSM_RETINA_MAX_NATIVE_ZOOM).toBe(19);
    expect(OSM_STANDARD_ATTRIBUTION).toBe(OSM_RETINA_ATTRIBUTION);
    expect(OSM_RETINA_ATTRIBUTION).toBe(
      '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
    );
  });

  it('construye un StyleSpecification MapLibre GL v8 en modo Retina (tileSize 64) mediante buildOsmRetinaStyleSpec y su alias buildOsmStandardStyleSpec', () => {
    expect(buildOsmStandardStyleSpec).toBe(buildOsmRetinaStyleSpec);

    const spec = buildOsmRetinaStyleSpec();
    const specFromAlias = buildOsmStandardStyleSpec();
    expect(specFromAlias).toEqual(spec);
    expect(specFromAlias).not.toBe(spec);

    expect(spec.version).toBe(8);
    expect(spec.name).toBe('OpenStreetMap Retina (Teselas 4×)');
    expect(spec.glyphs).toBe(OPENFREEMAP_GLYPHS_URL);
    expect(spec.glyphs).toBe(
      'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    );

    const sourceKeys = Object.keys(spec.sources);
    expect(sourceKeys).toEqual(['osm-retina-raster']);

    const rasterSource = spec.sources['osm-retina-raster'];
    expect(rasterSource).toEqual({
      type: 'raster',
      tiles: [OSM_RETINA_TILE_URL],
      tileSize: OSM_RETINA_TILE_SIZE,
      minzoom: 0,
      maxzoom: OSM_RETINA_MAX_NATIVE_ZOOM,
      attribution: OSM_RETINA_ATTRIBUTION,
    });

    if (!rasterSource || rasterSource.type !== 'raster') {
      throw new Error(
        'La fuente osm-retina-raster debe ser una fuente raster válida',
      );
    }
    expect(rasterSource.tileSize).toBe(64);
    expect(rasterSource.minzoom).toBe(0);
    expect(rasterSource.maxzoom).toBe(19);
    expect(rasterSource.attribution).toBe(OSM_RETINA_ATTRIBUTION);
    expect(rasterSource.attribution).toBe(OSM_STANDARD_ATTRIBUTION);
    expect(rasterSource.attribution).toContain('OpenStreetMap');
    expect(rasterSource.attribution).toContain(
      'https://www.openstreetmap.org/copyright',
    );

    expect(spec.layers).toHaveLength(2);
    expect(spec.layers[0]).toEqual({
      id: 'osm-retina-background',
      type: 'background',
      paint: {
        'background-color': '#f2efe9',
      },
    });

    const rasterLayer = spec.layers[1];
    expect(rasterLayer).toEqual({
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
    });

    if (!rasterLayer || rasterLayer.type !== 'raster') {
      throw new Error('osm-retina-layer debe ser una capa de tipo raster');
    }
    expect(rasterLayer.paint?.resampling).toBe('linear');
    expect(rasterLayer.paint?.['raster-contrast']).toBe(0.03);
    expect(rasterLayer.paint?.['raster-fade-duration']).toBe(150);
    expect('raster-resampling' in (rasterLayer.paint ?? {})).toBe(false);
  });

  it('supera la validación estricta de @maplibre/maplibre-gl-style-spec (validateStyleMin) sin ningún error', async () => {
    const spec = buildOsmRetinaStyleSpec();
    const styleSpecModuleId = '@maplibre/maplibre-gl-style-spec';
    const { validateStyleMin } = (await import(
      /* @vite-ignore */ styleSpecModuleId
    )) as {
      validateStyleMin: (style: unknown) => Array<{ message: string }>;
    };

    const validationErrors = validateStyleMin(spec);
    expect(validationErrors).toEqual([]);
  });

  it('solicita teselas z + 3 con tileSize 64 sobre la cuadrícula de 512 px (densidad Retina 4× exacta, +1 zoom respecto a 128 y +2 respecto a 256) y fija el tope seguro en maxzoom 19', () => {
    const spec = buildOsmRetinaStyleSpec();
    const rasterSource = spec.sources['osm-retina-raster'];
    const rasterLayer = spec.layers[1];

    if (!rasterSource || rasterSource.type !== 'raster') {
      throw new Error('Falta la fuente raster osm-retina-raster');
    }
    if (!rasterLayer || rasterLayer.type !== 'raster') {
      throw new Error('Falta la capa raster osm-retina-layer');
    }

    const worldTileSize = 512;
    const osmNativeTileImagePx = 256;
    const retinaTileSize = rasterSource.tileSize ?? 0;
    const maxNativeZoom = rasterSource.maxzoom ?? 0;

    expect(retinaTileSize).toBe(64);
    expect(maxNativeZoom).toBe(19);
    expect(rasterLayer.maxzoom).toBe(24);
    // 256 px nativos de imagen OSM comprimidos en 64 CSS px => densidad física exacta 4× Retina
    expect(osmNativeTileImagePx / retinaTileSize).toBe(4);
    expect(Math.log2(worldTileSize / retinaTileSize)).toBe(3);
    expect(Math.log2(worldTileSize / 128)).toBe(2);
    expect(Math.log2(worldTileSize / 256)).toBe(1);

    const computeRequestedTileZoom = (
      cameraZoom: number,
      tileSize: number,
      maxzoom: number,
    ): number =>
      Math.min(
        Math.max(
          0,
          Math.round(cameraZoom + Math.log2(worldTileSize / tileSize)),
        ),
        maxzoom,
      );

    for (let cameraZoom = 0; cameraZoom <= 16; cameraZoom += 1) {
      const retinaZ = computeRequestedTileZoom(
        cameraZoom,
        retinaTileSize,
        maxNativeZoom,
      );
      const retina128Z = computeRequestedTileZoom(
        cameraZoom,
        128,
        maxNativeZoom,
      );
      const standard256Z = computeRequestedTileZoom(
        cameraZoom,
        256,
        maxNativeZoom,
      );
      expect(retinaZ).toBe(cameraZoom + 3);
      expect(retina128Z).toBe(cameraZoom + 2);
      expect(standard256Z).toBe(cameraZoom + 1);
      expect(retinaZ - retina128Z).toBe(1);
      expect(retinaZ - standard256Z).toBe(2);
    }

    for (let cameraZoom = 16; cameraZoom <= 22; cameraZoom += 1) {
      expect(
        computeRequestedTileZoom(cameraZoom, retinaTileSize, maxNativeZoom),
      ).toBe(19);
    }
  });

  it('resolveMapStyleInput devuelve un StyleSpecification Retina nuevo para "osm" y la URL directa de OpenFreeMap para los 3 estilos vectoriales', () => {
    const osmOption = OPENFREEMAP_STYLES.find((opt) => opt.id === 'osm');
    if (!osmOption) {
      throw new Error('No se encontró la opción "osm" en OPENFREEMAP_STYLES');
    }

    const specA = resolveMapStyleInput(osmOption);
    const specB = resolveMapStyleInput(osmOption);
    expect(typeof specA).toBe('object');
    expect(specA).not.toBe(specB);
    expect(specA).toEqual(buildOsmRetinaStyleSpec());
    expect(specA).toEqual(buildOsmStandardStyleSpec());

    const vectorIds = ['liberty', 'dark', 'fiord'] as const;
    for (const vectorId of vectorIds) {
      const option = OPENFREEMAP_STYLES.find((opt) => opt.id === vectorId);
      expect(option).toBeDefined();
      if (option) {
        const resolved = resolveMapStyleInput(option);
        expect(typeof resolved).toBe('string');
        expect(resolved).toBe(option.url);
        expect(resolved).toMatch(/^https:\/\/tiles\.openfreemap\.org\/styles\//);
      }
    }
  });

  it('computeHighQualityMapPixelRatio aplica supermuestreo 2× SSAA en pantallas estándar/inválidas y preserva HiDPI nativo hasta 3×', () => {
    expect(computeHighQualityMapPixelRatio(1)).toBe(2);
    expect(computeHighQualityMapPixelRatio(1.25)).toBe(2);
    expect(computeHighQualityMapPixelRatio(undefined)).toBe(2);
    expect(computeHighQualityMapPixelRatio(Number.NaN)).toBe(2);
    expect(computeHighQualityMapPixelRatio(Number.POSITIVE_INFINITY)).toBe(2);
    expect(computeHighQualityMapPixelRatio(0)).toBe(2);
    expect(computeHighQualityMapPixelRatio(-1)).toBe(2);

    expect(computeHighQualityMapPixelRatio(2)).toBe(2);
    expect(computeHighQualityMapPixelRatio(2.5)).toBe(2.5);
    expect(computeHighQualityMapPixelRatio(3)).toBe(3);
    expect(computeHighQualityMapPixelRatio(4)).toBe(3);
  });

  it('conecta resolveMapStyleInput, computeHighQualityMapPixelRatio, filtrado anisotrópico desde 0°, maxCanvasSize 8192 y antialias en AntenasMap.tsx', () => {
    expect(antenasMapRawSource).toMatch(
      /new\s+maplibregl\.Map\(\{[\s\S]*?style:\s*resolveMapStyleInput\(/,
    );
    expect(antenasMapRawSource).toMatch(
      /anisotropicFilterPitch:\s*0\b/,
    );
    expect(antenasMapRawSource).toMatch(
      /pixelRatio:\s*computeHighQualityMapPixelRatio\(/,
    );
    expect(antenasMapRawSource).toMatch(
      /maxCanvasSize:\s*\[\s*8192\s*,\s*8192\s*\]/,
    );
    expect(antenasMapRawSource).toMatch(
      /canvasContextAttributes:\s*\{[\s\S]*?antialias:\s*true[\s\S]*?\}/,
    );
    expect(antenasMapRawSource).toMatch(
      /map\.setStyle\(\s*resolveMapStyleInput\(/,
    );
  });

  it('renderiza "OSM Retina" en #map-style-switcher-btn de MapOverlays (SSR) y define la muestra cromática .map-style-swatch[data-style="osm"] en map.css', async () => {
    const overlaysHtml = renderToStaticMarkup(
      createElement(MapOverlays, {
        styleId: 'osm',
        onStyleChange: () => {},
        onFlyToRegion: () => {},
        measurePoints: [],
        onMeasurePointsChange: () => {},
        measureModeActive: false,
        onToggleMeasureMode: () => {},
        lock3dPitch: true,
        onToggleLock3dPitch: () => {},
        clusteringLevel: 'normal',
        onClusteringLevelChange: () => {},
        showBandsOnMap: false,
        onToggleShowBandsOnMap: () => {},
      }),
    );

    expect(overlaysHtml).toContain('id="map-style-switcher-btn"');
    expect(overlaysHtml).toContain('>OSM Retina<');

    expect(mapOverlaysRawSource).toContain('Capas cartográficas');
    expect(mapOverlaysRawSource).toContain(
      'aria-label="Capas cartográficas del mapa"',
    );
    expect(mapOverlaysRawSource).toContain('id={`map-style-option-${option.id}`}');
    expect(mapOverlaysRawSource).toContain('id="map-clustering-level-control"');
    expect(mapOverlaysRawSource).toContain('id="map-lock-3d-option"');

    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const mapCssSource = readFileSync(
      new URL('../styles/map.css', import.meta.url),
      'utf-8',
    );
    expect(mapCssSource).toContain(".map-style-swatch[data-style='osm']");
    expect(mapCssSource).toMatch(
      /\.map-style-swatch\[data-style='osm'\]\s*\{[\s\S]*?#f2efe9[\s\S]*?#add19e[\s\S]*?#f9b29c[\s\S]*?#aad3df[\s\S]*?\}/i,
    );
  });
});

describe('Fusión de declaraciones de la misma operadora en la misma coordenada exacta (incluido Orange y Telefónica)', () => {
  it('fusiona Orange, Telefónica, DIGI y Otros (misma razón social) en la misma coordenada exacta, preserva coordenadas distintas y actualiza live deltas y UI', async () => {
    const base = createSampleCustomDataset();
    const rawDataset: AntenasDataset = {
      ...base,
      total: 8,
      antenas: [
        // Telefónica par exacto (0600001 + 600001 -> 0600001 con bandas unidas)
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 600001',
          gid: '600001',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 38.873417,
          lon: -6.973722,
          dir: 'CL ENRIQUE SEGURA OTAÑO, 7',
          mun: 'BADAJOZ',
          prov: 'BADAJOZ',
          bandas: ['3500 MHz'],
          frecuencias: ['3460.00 - 3600.00'],
          concesiones: [{ ref: 'MV-3500', freq: '3460.00 - 3600.00' }],
          bandsScannedAt: '2026-11-23T23:51:38Z',
        },
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 0600001',
          gid: '0600001',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 38.873417,
          lon: -6.973722,
          dir: 'CL Enrique Segura Otaño, 7',
          mun: 'BADAJOZ',
          prov: 'BADAJOZ',
          bandas: ['700 MHz', '800 MHz'],
          frecuencias: ['778.00 - 788.00', '852.00 - 862.00'],
          concesiones: [
            { ref: 'MV-700', freq: '778.00 - 788.00' },
            { ref: 'MV-800', freq: '852.00 - 862.00' },
          ],
          bandsScannedAt: '2026-11-23T23:59:28Z',
        },
        // Orange nativo par exacto (GALR0044A + GALR0044C) + Orange cercana distinta (~0.33 m)
        {
          id: 'ORANGE ESPAGNE, S.A.U. - GALR0044C',
          gid: 'GALR0044C',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 43.353278,
          lon: -8.423861,
          dir: 'CL COPÉRNICO, 6',
          mun: 'A CORUÑA',
          prov: 'A CORUÑA',
          bandas: ['800 MHz', '900 MHz'],
          frecuencias: ['832.00 - 842.00', '925.10 - 935.10'],
          concesiones: [{ ref: 'OR-800', freq: '832.00 - 842.00' }],
          bandsScannedAt: '2026-11-23T23:48:03Z',
        },
        {
          id: 'ORANGE ESPAGNE, S.A.U. - GALR0044A',
          gid: 'GALR0044A',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 43.353278,
          lon: -8.423861,
          dir: 'CL COPERNICO, 6',
          mun: 'A CORUÑA',
          prov: 'A CORUÑA',
          bandas: ['700 MHz', '900 MHz'],
          frecuencias: ['758.00 - 768.00', '925.10 - 935.10'],
          concesiones: [{ ref: 'OR-700', freq: '758.00 - 768.00' }],
          bandsScannedAt: '2026-11-23T23:48:05Z',
        },
        {
          id: 'ORANGE ESPAGNE, S.A.U. - GALR0044Z',
          gid: 'GALR0044Z',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 43.35346, // ~20.2 m (>= 18 m) -> NO fusiona
          lon: -8.423861,
          dir: 'CL COPERNICO, 8',
          mun: 'A CORUÑA',
          prov: 'A CORUÑA',
          bandas: ['1800 MHz'],
        },
        // Otros: misma razón social fusiona, distinta razón social se conserva separada
        {
          id: 'TELE CARAVACA, S.L - R1',
          gid: 'R1',
          op: 'otros',
          opRaw: 'TELE CARAVACA, S.L',
          lat: 41.39,
          lon: 2.16,
          dir: 'TORRE',
          mun: 'BARCELONA',
          prov: 'BARCELONA',
          bandas: ['900 MHz'],
        },
        {
          id: 'TELE CARAVACA, S.L - R2',
          gid: 'R2',
          op: 'otros',
          opRaw: 'TELE CARÁVACA, S.L',
          lat: 41.39,
          lon: 2.16,
          dir: 'TORRE',
          mun: 'BARCELONA',
          prov: 'BARCELONA',
          bandas: ['1800 MHz'],
        },
        {
          id: 'TELEAST DIGITAL, SL - T1',
          gid: 'T1',
          op: 'otros',
          opRaw: 'TELEAST DIGITAL, SL',
          lat: 41.39,
          lon: 2.16,
          dir: 'TORRE',
          mun: 'BARCELONA',
          prov: 'BARCELONA',
          bandas: ['2600 MHz'],
        },
      ],
    };

    const fused = fuseSameOperatorExactCoordsInDataset(rawDataset);
    expect(fused.total).toBe(5);
    expect(fused.crawlStats.exactCoordFusedDuplicates).toBe(3);
    expect(fused.operators.movistar.count).toBe(1);
    expect(fused.operators.orange.count).toBe(2);
    expect(fused.operators.otros.count).toBe(2);
    // Idempotencia: segunda llamada devuelve la misma referencia exacta
    expect(fuseSameOperatorExactCoordsInDataset(fused)).toBe(fused);

    const derived = buildDerivedAntenasStructures(rawDataset);
    const mov = derived.byGid.get('0600001');
    expect(mov).toBeDefined();
    expect(derived.byGid.get('600001')).toBe(mov);
    expect(mov?.mergedGids).toEqual(['0600001', '600001']);
    expect(mov?.bandas).toEqual(['700 MHz', '800 MHz', '3500 MHz']);

    const ora = derived.byGid.get('GALR0044A');
    expect(ora).toBeDefined();
    expect(derived.byGid.get('GALR0044C')).toBe(ora);
    expect(ora?.mergedGids).toEqual(['GALR0044A', 'GALR0044C']);
    expect(ora?.bandas).toEqual(['700 MHz', '800 MHz', '900 MHz']);
    expect(derived.byGid.get('GALR0044Z')?.mergedGids).toBeUndefined();

    // Live delta: una nueva Telefónica en la misma coord exacta se fusiona; y un bandPatch dirigido al GID secundario (600001) actualiza la estación fusionada
    const liveMergedDelta = accumulateLiveDeltaChunks(
      [
        {
          schemaVersion: 2,
          scanId: 'scan-exact-1',
          seq: 1,
          chunkIndex: 0,
          isTail: true,
          updatedAt: '2026-11-24T10:00:00Z',
          recordNovedades: true,
          previousScanAt: '2026-11-23T23:59:28Z',
          newAntennas: [
            {
              id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 0600001_BIS',
              gid: '0600001_BIS',
              op: 'movistar',
              opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
              lat: 38.873417,
              lon: -6.973722,
              dir: 'CL Enrique Segura Otaño, 7',
              mun: 'BADAJOZ',
              prov: 'BADAJOZ',
              bandas: ['2600 MHz'],
              frecuencias: ['2620.00 - 2640.00'],
            },
          ],
          bandPatches: [
            {
              id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 600001',
              gid: '600001',
              mergedGids: ['0600001', '600001'],
              bandas: ['700 MHz', '800 MHz', '2100 MHz', '3500 MHz'],
              frecuencias: [
                '778.00 - 788.00',
                '852.00 - 862.00',
                '2155.00 - 2170.00',
                '3460.00 - 3600.00',
              ],
              concesiones: [],
              bandsScannedAt: '2026-11-24T10:00:00Z',
            },
          ],
          novedades: [],
        },
      ],
      'scan-exact-1',
    );
    const liveResult = mergeLiveDeltaIntoAntenasDataset(fused, liveMergedDelta);
    expect(liveResult.total).toBe(5);
    expect(liveResult.operators.movistar.count).toBe(1);
    const movLive = liveResult.antenas.find((a) => a.gid === '0600001');
    expect(movLive?.mergedGids).toEqual(['0600001', '600001', '0600001_BIS']);
    expect(movLive?.bandas).toEqual([
      '700 MHz',
      '800 MHz',
      '2100 MHz',
      '2600 MHz',
      '3500 MHz',
    ]);

    // SSR de AntennaInfoCard expone todos los códigos fusionados como enlaces directos a MINETUR
    const movCardHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: mov!,
        allAntenas: derived.dataset.antenas,
        onClose: () => {},
      }),
    );
    expect(movCardHtml).toContain('data-testid="station-codes"');
    expect(movCardHtml).toContain('emplazamiento=0600001');
    expect(movCardHtml).toContain('emplazamiento=600001');
    expect(
      (movCardHtml.match(/data-testid="station-code-link"/g) ?? []).length,
    ).toBe(2);

    const oraCardHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: ora!,
        allAntenas: derived.dataset.antenas,
        onClose: () => {},
      }),
    );
    expect(oraCardHtml).toContain('emplazamiento=GALR0044A');
    expect(oraCardHtml).toContain('emplazamiento=GALR0044C');
    expect(
      (oraCardHtml.match(/data-testid="station-code-link"/g) ?? []).length,
    ).toBe(2);

    // Verificación directa sobre public/data/antenas.json real en disco: 0 duplicados de misma operadora en misma coordenada exacta
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const staticDataset = JSON.parse(
      readFileSync(
        new URL('../../public/data/antenas.json', import.meta.url),
        'utf-8',
      ),
    ) as AntenasDataset;
    expect(fuseSameOperatorExactCoordsInDataset(staticDataset)).toBe(
      staticDataset,
    );
    expect(staticDataset.crawlStats.exactCoordFusedDuplicates).toBeGreaterThan(
      0,
    );
  });

  it('NO fusiona dos antenas de Telefónica en la misma coordenada exacta si ambas tienen banda N78 (3500 MHz), pero sí fusiona Orange/DIGI o Telefónica con N78 en una sola', async () => {
    expect(antennaHasN78Band({ bandas: ['3500 MHz'] })).toBe(true);
    expect(antennaHasN78Band({ bandas: ['N78'] })).toBe(true);
    expect(antennaHasN78Band({ bandas: ['3.5 GHz'] })).toBe(true);
    expect(antennaHasN78Band({ frecuencias: ['3460.00 - 3600.00'] })).toBe(true);
    expect(
      antennaHasN78Band({
        concesiones: [{ ref: 'M M -1', freq: '3500.00 - 3600.00' }],
      }),
    ).toBe(true);
    expect(antennaHasN78Band({ bandas: ['700 MHz', '2600 MHz', '26 GHz'] })).toBe(
      false,
    );
    expect(antennaHasN78Band({})).toBe(false);

    const movN78A: AntennaRecord = {
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2811896',
      gid: '2811896',
      op: 'movistar',
      opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
      lat: 40.419803,
      lon: -3.706108,
      dir: 'PZ Callao, 00001',
      mun: 'MADRID',
      prov: 'MADRID',
      bandas: ['2600 MHz', '3500 MHz'],
      frecuencias: ['2620.00 - 2640.00', '3460.00 - 3600.00'],
      concesiones: [
        { ref: 'M M -2503308', freq: '2620.00 - 2640.00' },
        { ref: 'M M -2503307', freq: '3460.00 - 3600.00' },
      ],
      bandsScannedAt: '2026-11-25T12:00:00Z',
    };
    const movN78B: AntennaRecord = {
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2811897',
      gid: '2811897',
      op: 'movistar',
      opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
      lat: 40.419803,
      lon: -3.706108,
      dir: 'CL Preciados, 00032',
      mun: 'MADRID',
      prov: 'MADRID',
      bandas: ['2600 MHz', '3500 MHz'],
      frecuencias: ['2620.00 - 2640.00', '3460.00 - 3600.00'],
      concesiones: [
        { ref: 'M M -2600525', freq: '2620.00 - 2640.00' },
        { ref: 'M M -2600524', freq: '3460.00 - 3600.00' },
      ],
      bandsScannedAt: '2026-11-25T12:00:00Z',
    };
    const oraN78A: AntennaRecord = {
      id: 'ORANGE ESPAGNE, S.A.U. - MADR1001A',
      gid: 'MADR1001A',
      op: 'orange',
      opRaw: 'ORANGE ESPAGNE, S.A.U.',
      lat: 40.425,
      lon: -3.705,
      dir: 'CL GRAN VIA 1',
      mun: 'MADRID',
      prov: 'MADRID',
      bandas: ['3500 MHz'],
      frecuencias: ['3600.00 - 3700.00'],
      concesiones: [{ ref: 'OR-1', freq: '3600.00 - 3700.00' }],
      bandsScannedAt: '2026-11-25T12:00:00Z',
    };
    const oraN78B: AntennaRecord = {
      id: 'ORANGE ESPAGNE, S.A.U. - MADR1001B',
      gid: 'MADR1001B',
      op: 'orange',
      opRaw: 'ORANGE ESPAGNE, S.A.U.',
      lat: 40.425,
      lon: -3.705,
      dir: 'CL GRAN VIA 1',
      mun: 'MADRID',
      prov: 'MADRID',
      bandas: ['3500 MHz'],
      frecuencias: ['3600.00 - 3700.00'],
      concesiones: [{ ref: 'OR-2', freq: '3600.00 - 3700.00' }],
      bandsScannedAt: '2026-11-25T12:00:00Z',
    };

    expect(shouldSkipExactCoordSameOperatorFusion([movN78A, movN78B])).toBe(true);
    expect(shouldSkipExactCoordSameOperatorFusion([oraN78A, oraN78B])).toBe(false);

    // Dataset que solo tiene la pareja Telefónica N78: devuelve exactamente la misma referencia sin fusionar
    const movOnlyDataset: AntenasDataset = {
      updatedAt: '2026-11-25T12:14:20Z',
      sourceUrl: 'https://geoportal.minetur.gob.es/VCTEL/vcne.do',
      total: 2,
      crawlStats: {
        requestsCount: 1,
        durationSeconds: 0.1,
        gridBoxesVisited: 1,
        subdividedBoxes: 0,
        zoomParam: 7,
        delaySeconds: 0,
        exactCoordFusedDuplicates: 0,
        bandsPopulatedCount: 2,
      },
      operators: {
        movistar: { key: 'movistar', name: OPERATOR_META.movistar.name, count: 2, legalEntities: ['TELEFONICA MOVILES ESPAÑA, S.A.U.'] },
        orange: { key: 'orange', name: OPERATOR_META.orange.name, count: 0, legalEntities: [] },
        vodafone: { key: 'vodafone', name: OPERATOR_META.vodafone.name, count: 0, legalEntities: [] },
        digi: { key: 'digi', name: OPERATOR_META.digi.name, count: 0, legalEntities: [] },
        otros: { key: 'otros', name: OPERATOR_META.otros.name, count: 0, legalEntities: [] },
      },
      provinces: [{ provincia: 'MADRID', count: 2, byOperator: { movistar: 2 } }],
      antenas: [movN78A, movN78B],
    };
    expect(fuseSameOperatorExactCoordsInDataset(movOnlyDataset)).toBe(
      movOnlyDataset,
    );

    // Dataset mixto: Telefónica N78 permanece separada (2), Orange N78 sí se fusiona (2 -> 1)
    const mixedDataset: AntenasDataset = {
      ...movOnlyDataset,
      total: 4,
      antenas: [movN78A, movN78B, oraN78A, oraN78B],
    };
    const fusedMixed = fuseSameOperatorExactCoordsInDataset(mixedDataset);
    expect(fusedMixed.total).toBe(3);
    expect(fusedMixed.crawlStats.exactCoordFusedDuplicates).toBe(1);
    expect(fusedMixed.operators.movistar.count).toBe(2);
    expect(fusedMixed.operators.orange.count).toBe(1);
    expect(fusedMixed.antenas.filter((a) => a.op === 'movistar')).toHaveLength(2);
    expect(
      fusedMixed.antenas.find((a) => a.op === 'orange')?.mergedGids,
    ).toEqual(['MADR1001A', 'MADR1001B']);

    // Flujo en vivo: si una Telefónica fusionada se desfusiona en un delta (`mergedGids: []` + hermana en `newAntennas`), ambas quedan separadas
    const liveBaseDataset: AntenasDataset = {
      ...movOnlyDataset,
      total: 1,
      antenas: [
        {
          ...movN78A,
          mergedGids: ['2811896', '2811897'],
          bandsScannedAt: '2026-11-25T10:00:00Z',
        },
      ],
    };
    const liveSplitMerged = mergeLiveDeltaIntoAntenasDataset(liveBaseDataset, {
      scanId: 'scan-split-test',
      deltaSeq: 1,
      recordNovedades: false,
      previousScanAt: '2026-11-25T10:00:00Z',
      updatedAt: '2026-11-25T12:30:00Z',
      completedDatasetUpdatedAt: '',
      newAntennas: [{ ...movN78B, bandsScannedAt: '2026-11-25T12:30:00Z' }],
      bandPatchesById: new Map([
        [
          movN78A.id,
          {
            id: movN78A.id,
            gid: movN78A.gid,
            mergedGids: [],
            bandas: movN78A.bandas!,
            frecuencias: movN78A.frecuencias!,
            concesiones: movN78A.concesiones!,
            bandsScannedAt: '2026-11-25T12:30:00Z',
          },
        ],
      ]),
      bandPatchesByGid: new Map(),
      novedades: [],
      removedAntennaIds: new Set(),
      eliminaciones: [],
    });
    expect(liveSplitMerged.total).toBe(2);
    expect(liveSplitMerged.antenas.map((a) => a.gid).sort()).toEqual([
      '2811896',
      '2811897',
    ]);
    expect(
      liveSplitMerged.antenas.every((a) => a.mergedGids === undefined),
    ).toBe(true);

    // Verificación directa sobre public/data/antenas.json real: las 10 parejas Telefónica N78 existen separadas
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const staticDataset = JSON.parse(
      readFileSync(
        new URL('../../public/data/antenas.json', import.meta.url),
        'utf-8',
      ),
    ) as AntenasDataset;
    const movByGid = new Map(
      staticDataset.antenas
        .filter((a) => a.op === 'movistar')
        .map((a) => [a.gid, a]),
    );
    for (const [g1, g2] of [
      ['0600001', '600001'],
      ['0800220', '800220'],
      ['3900821', '3900906'],
      ['0701562', '0701969'],
      ['2804649', '2811597'],
      ['2806035', '2812180'],
      ['2806353', '2811923'],
      ['2811896', '2811897'],
      ['2800039', '2812329'],
      ['2903405', '2903406'],
    ]) {
      const a1 = movByGid.get(g1);
      const a2 = movByGid.get(g2);
      expect(a1).toBeDefined();
      expect(a2).toBeDefined();
      expect(a1?.mergedGids).toBeUndefined();
      expect(a2?.mergedGids).toBeUndefined();
      expect(antennaHasN78Band(a1!)).toBe(true);
      expect(antennaHasN78Band(a2!)).toBe(true);
    }
  });

  it('trata como 1 sola entidad las antenas fusionadas de una misma operadora (< 18 m no-Telefónica y misma coordenada en Telefónica): filtros completos, 1 sola fila en mapa, facetas exactas y ficha única', async () => {
    const base = createSampleCustomDataset();
    // 1) Orange ASTR0075A (B20 G9 B1) + ASTR0075B (N28 B3 N78) a ~11.5 m (< 18 m) junto a Movistar y Vodafone
    // 2) Telefónica en la MISMA coordenada exacta (una con B20 G9 B3 y otra con N78) -> se fusionan como 1 sola entidad
    // 3) Telefónica a ~10 m (distinta coordenada) -> NO se fusiona
    // 4) DIGI pareja a ~8 m (< 18 m, una con B3 y otra con N78) -> se fusionan como 1 sola entidad
    // 5) Otros distinta razón social a ~5 m -> NO se fusionan
    const rawDataset: AntenasDataset = {
      ...base,
      total: 10,
      antenas: [
        {
          id: 'ORANGE ESPAGNE, S.A.U. - ASTR0075B',
          gid: 'ASTR0075B',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 43.536806,
          lon: -5.673917,
          dir: 'CL GIJON, 1',
          mun: 'GIJÓN',
          prov: 'ASTURIAS',
          bandas: ['700 MHz', '1800 MHz', '3500 MHz'],
          frecuencias: ['758.00 - 768.00', '1855.10 - 1879.90', '3600.00 - 3700.00'],
          concesiones: [
            { ref: 'OR-700', freq: '758.00 - 768.00' },
            { ref: 'OR-1800', freq: '1855.10 - 1879.90' },
            { ref: 'OR-3500', freq: '3600.00 - 3700.00' },
          ],
          bandsScannedAt: '2026-11-28T10:00:00Z',
        },
        {
          id: 'ORANGE ESPAGNE, S.A.U. - ASTR0075A',
          gid: 'ASTR0075A',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 43.536706,
          lon: -5.673956,
          dir: 'CL GIJON, 1',
          mun: 'GIJÓN',
          prov: 'ASTURIAS',
          bandas: ['800 MHz', '900 MHz', '2100 MHz'],
          frecuencias: ['832.00 - 842.00', '925.10 - 935.10', '2120.00 - 2140.00'],
          concesiones: [
            { ref: 'OR-800', freq: '832.00 - 842.00' },
            { ref: 'OR-900', freq: '925.10 - 935.10' },
            { ref: 'OR-2100', freq: '2120.00 - 2140.00' },
          ],
          bandsScannedAt: '2026-11-28T12:00:00Z',
        },
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - 180978',
          gid: '180978',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 43.536806,
          lon: -5.673917,
          dir: 'CL GIJON, 1',
          mun: 'GIJÓN',
          prov: 'ASTURIAS',
          bandas: ['800 MHz', '900 MHz'],
          frecuencias: ['791.00 - 801.00', '935.10 - 949.90'],
        },
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 3300089',
          gid: '3300089',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 43.536806,
          lon: -5.673917,
          dir: 'CL GIJON, 1',
          mun: 'GIJÓN',
          prov: 'ASTURIAS',
          bandas: ['800 MHz', '900 MHz', '1800 MHz'],
          frecuencias: ['852.00 - 862.00', '935.10 - 949.90', '1805.10 - 1825.10'],
        },
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 3300089B',
          gid: '3300089B',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 43.536806, // Misma coordenada exacta (solo 1 tiene N78 -> SÍ fusiona como 1 sola entidad)
          lon: -5.673917,
          dir: 'CL GIJON, 1',
          mun: 'GIJÓN',
          prov: 'ASTURIAS',
          bandas: ['3500 MHz'],
          frecuencias: ['3460.00 - 3600.00'],
        },
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 3300099',
          gid: '3300099',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 43.536896, // ~10 m (distinta coordenada -> Telefónica NUNCA fusiona)
          lon: -5.673917,
          dir: 'CL GIJON, 3',
          mun: 'GIJÓN',
          prov: 'ASTURIAS',
          bandas: ['900 MHz'],
          frecuencias: ['935.10 - 949.90'],
        },
        {
          id: 'DS MOBILE NETWORKS, S.L. - DIGI100A',
          gid: 'DIGI100A',
          op: 'digi',
          opRaw: 'DS MOBILE NETWORKS, S.L.',
          lat: 40.42,
          lon: -3.7,
          dir: 'CL MADRID, 1',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['1800 MHz'],
          frecuencias: ['1840.00 - 1850.00'],
        },
        {
          id: 'DS MOBILE NETWORKS, S.L. - DIGI100B',
          gid: 'DIGI100B',
          op: 'digi',
          opRaw: 'DS MOBILE NETWORKS, S.L.',
          lat: 40.42007, // ~7.8 m (< 18 m -> fusiona como 1 sola entidad)
          lon: -3.7,
          dir: 'CL MADRID, 1',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['3500 MHz'],
          frecuencias: ['3500.00 - 3520.00'],
        },
        {
          id: 'TELE CARAVACA, S.L - R50',
          gid: 'R50',
          op: 'otros',
          opRaw: 'TELE CARAVACA, S.L',
          lat: 41.4,
          lon: 2.15,
          dir: 'TORRE',
          mun: 'BARCELONA',
          prov: 'BARCELONA',
          bandas: ['900 MHz'],
        },
        {
          id: 'TELEAST DIGITAL, SL - T50',
          gid: 'T50',
          op: 'otros',
          opRaw: 'TELEAST DIGITAL, SL',
          lat: 41.40004, // ~4.4 m pero distinta razón social -> NO se fusiona
          lon: 2.15,
          dir: 'TORRE',
          mun: 'BARCELONA',
          prov: 'BARCELONA',
          bandas: ['2600 MHz'],
        },
      ],
    };

    const derived = buildDerivedAntenasStructures(rawDataset);
    // 10 originales -> 1 Orange + 1 Vodafone + 2 Movistar (1 fusionada exacta + 1 a 10 m) + 1 DIGI + 2 Otros = 7
    expect(derived.dataset.total).toBe(7);
    expect(derived.operatorCounts.orange).toBe(1);
    expect(derived.operatorCounts.movistar).toBe(2);
    expect(derived.operatorCounts.digi).toBe(1);
    expect(derived.operatorCounts.otros).toBe(2);
    expect(derived.dataset.crawlStats.exactCoordFusedDuplicates).toBe(1);
    expect(derived.dataset.crawlStats.sameOperatorNearbyFusedDuplicates).toBe(2);
    // Idempotencia de fuseSameOperatorNearbyInDataset
    expect(fuseSameOperatorNearbyInDataset(derived.dataset)).toBe(derived.dataset);

    // 1. Entidad única de Orange con TODAS sus bandas y ambos expedientes en byGid / buscador por código
    const orangeUnified = derived.byGid.get('ASTR0075A');
    expect(orangeUnified).toBeDefined();
    expect(derived.byGid.get('ASTR0075B')).toBe(orangeUnified);
    expect(orangeUnified?.mergedGids).toEqual(['ASTR0075A', 'ASTR0075B']);
    expect(orangeUnified?.bandas).toEqual([
      '700 MHz',
      '800 MHz',
      '900 MHz',
      '1800 MHz',
      '2100 MHz',
      '3500 MHz',
    ]);
    expect(findAntennasByCode(derived, 'ASTR0075B')[0]?.antenna).toBe(orangeUnified);

    // 2. Entidad única de Telefónica en misma coordenada con TODAS sus bandas
    const movUnified = derived.byGid.get('3300089');
    expect(movUnified).toBeDefined();
    expect(derived.byGid.get('3300089B')).toBe(movUnified);
    expect(movUnified?.mergedGids).toEqual(['3300089', '3300089B']);
    expect(movUnified?.bandas).toEqual(['800 MHz', '900 MHz', '1800 MHz', '3500 MHz']);

    // 3. Filtros por banda: filtrar por N78 o por B20 devuelve la entidad completa con TODAS sus bandas (jamás solo la mitad)
    const filteredN78 = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvince: 'ASTURIAS',
      activeOperators: ['movistar', 'orange'],
      selectedBands: ['N78'],
    });
    expect(filteredN78).toHaveLength(2);
    const filteredOrangeN78 = filteredN78.find((a) => a.op === 'orange');
    const filteredMovN78 = filteredN78.find((a) => a.op === 'movistar');
    expect(filteredOrangeN78?.bandas).toEqual([
      '700 MHz',
      '800 MHz',
      '900 MHz',
      '1800 MHz',
      '2100 MHz',
      '3500 MHz',
    ]);
    expect(filteredMovN78?.bandas).toEqual([
      '800 MHz',
      '900 MHz',
      '1800 MHz',
      '3500 MHz',
    ]);

    // En el mapa tras filtrar por N78: 1 sola fila por operadora con TODAS las bandas de la antena unificada
    const filteredSitesN78 = groupColocatedAntennasForMap(filteredN78);
    expect(filteredSitesN78).toHaveLength(1);
    expect(buildSiteBandCardRows(filteredSitesN78[0])).toEqual([
      { op: 'movistar', color: OPERATOR_META.movistar.color, text: 'N78 B3 G9 B20' },
      { op: 'orange', color: OPERATOR_META.orange.color, text: 'N78 B1 B3 G9 B20 N28' },
    ]);

    // Filtrar solo por Orange mantiene la entidad unificada (no se divide en 2 antenas)
    const onlyOrange = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvince: 'ASTURIAS',
      activeOperators: ['orange'],
    });
    expect(onlyOrange).toHaveLength(1);
    expect(onlyOrange[0]).toBe(orangeUnified);

    // Modo "Exclusivamente": evalúa el conjunto COMPLETO de bandas de la entidad unificada (rechaza subconjuntos parciales)
    expect(
      filterAntenas({
        derived,
        searchQuery: '',
        selectedProvince: 'ASTURIAS',
        activeOperators: ['orange'],
        selectedBands: ['N78', 'B3', 'N28'],
        exclusiveBands: true,
      }),
    ).toHaveLength(0);
    expect(
      filterAntenas({
        derived,
        searchQuery: '',
        selectedProvince: 'ASTURIAS',
        activeOperators: ['orange'],
        selectedBands: ['N78', 'B1', 'B3', 'G9', 'B20', 'N28'],
        exclusiveBands: true,
      }),
    ).toEqual([orangeUnified]);
    expect(
      filterAntenas({
        derived,
        searchQuery: '',
        selectedProvince: 'ASTURIAS',
        activeOperators: ['movistar'],
        selectedBands: ['N78'],
        exclusiveBands: true,
      }),
    ).toHaveLength(0);
    expect(
      filterAntenas({
        derived,
        searchQuery: '',
        selectedProvince: 'ASTURIAS',
        activeOperators: ['movistar'],
        selectedBands: ['N78', 'B3', 'G9', 'B20'],
        exclusiveBands: true,
      }),
    ).toEqual([movUnified]);

    // Contadores dinámicos (facetas): cada entidad fusionada cuenta exactamente como 1 sola antena
    const asturiasFacets = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      selectedProvince: 'ASTURIAS',
      activeOperators: ['orange'],
    });
    expect(asturiasFacets.operatorCounts.orange).toBe(1);
    const facetByBand = Object.fromEntries(
      asturiasFacets.availableBands.map((b) => [b.band, b.count]),
    );
    expect(facetByBand.N78).toBe(1);
    expect(facetByBand.B20).toBe(1);
    expect(facetByBand.N28).toBe(1);

    // AntennaInfoCard SSR: 1 sola sección por operadora integrada en orden fijo (jamás 2 Orange) y ambos GIDs fusionados
    const cardHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: orangeUnified!,
        allAntenas: derived.dataset.antenas,
        onClose: () => {},
      }),
    );
    expect(cardHtml).toContain('emplazamiento=ASTR0075A');
    expect(cardHtml).toContain('emplazamiento=ASTR0075B');
    expect((cardHtml.match(/data-testid="operator-section"/g) ?? []).length).toBe(
      3,
    ); // Movistar, Orange, Vodafone (jamás 2 Orange)
    expect(cardHtml.indexOf('id="operator-section-movistar"')).toBeLessThan(
      cardHtml.indexOf('id="operator-section-orange"'),
    );
    expect(cardHtml.indexOf('id="operator-section-orange"')).toBeLessThan(
      cardHtml.indexOf('id="operator-section-vodafone"'),
    );
    expect(cardHtml).toContain('data-testid="antenna-card-operator-jump"');

    // Live delta: si llega una antena DIGI nueva a < 18 m de una DIGI existente, se fusiona en 1 sola entidad
    const liveNearby = mergeLiveDeltaIntoAntenasDataset(derived.dataset, {
      scanId: 'scan-nearby-1',
      deltaSeq: 1,
      recordNovedades: false,
      previousScanAt: '2026-11-28T10:00:00Z',
      updatedAt: '2026-11-28T13:00:00Z',
      completedDatasetUpdatedAt: '',
      newAntennas: [
        {
          id: 'DS MOBILE NETWORKS, S.L. - DIGI100C',
          gid: 'DIGI100C',
          op: 'digi',
          opRaw: 'DS MOBILE NETWORKS, S.L.',
          lat: 40.42003,
          lon: -3.7,
          dir: 'CL MADRID, 1',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['2100 MHz'],
        },
      ],
      bandPatchesById: new Map(),
      bandPatchesByGid: new Map(),
      novedades: [],
      removedAntennaIds: new Set(),
      eliminaciones: [],
    });
    expect(liveNearby.operators.digi.count).toBe(1);
    const digiLive = liveNearby.antenas.find((a) => a.op === 'digi');
    expect(digiLive?.mergedGids).toEqual(['DIGI100A', 'DIGI100B', 'DIGI100C']);
    expect(digiLive?.bandas).toEqual(['1800 MHz', '2100 MHz', '3500 MHz']);

    // Verificación integral sobre public/data/antenas.json real:
    // 0 pares no-Telefónica < 18 m sin fusionar, 0 sitios multioperador con >= 2 miembros de la misma operadora y 0 carteles con filas duplicadas
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const staticDataset = JSON.parse(
      readFileSync(
        new URL('../../public/data/antenas.json', import.meta.url),
        'utf-8',
      ),
    ) as AntenasDataset;
    expect(fuseSameOperatorNearbyInDataset(staticDataset)).toBe(staticDataset);
    expect(
      staticDataset.crawlStats.sameOperatorNearbyFusedDuplicates,
    ).toBeGreaterThan(0);

    const realDerived = buildDerivedAntenasStructures(staticDataset);
    const realAstr = realDerived.byGid.get('ASTR0075A');
    expect(realAstr).toBeDefined();
    expect(realDerived.byGid.get('ASTR0075B')).toBe(realAstr);
    expect(realAstr?.mergedGids).toContain('ASTR0075A');
    expect(realAstr?.mergedGids).toContain('ASTR0075B');
    expect(realAstr?.bandas).toEqual([
      '700 MHz',
      '800 MHz',
      '900 MHz',
      '1800 MHz',
      '2100 MHz',
      '3500 MHz',
    ]);

    const realClmr = realDerived.byGid.get('CLMR8321A');
    expect(realClmr).toBeDefined();
    expect(realDerived.byGid.get('CLMR8321B')).toBe(realClmr);
    expect(realDerived.byGid.get('CLMR8321C')).toBe(realClmr);
    expect(realClmr?.bandas).toEqual(['800 MHz', '900 MHz', '1800 MHz']);

    const realSites = groupColocatedAntennasForMap(realDerived.dataset.antenas);
    for (let i = 0; i < realSites.length; i++) {
      const site = realSites[i];
      expect(site.members.length).toBe(site.operators.length);
      const rows = buildSiteBandCardRows(site);
      const rowOps = new Set(rows.map((r) => r.op));
      expect(rowOps.size).toBe(rows.length);
    }
  }, 15000);
});

describe('Mapa — Selector de 4 niveles de clustering (Máximo por defecto) y capas cartográficas en 2 columnas sin descripciones', () => {
  it('define los 4 niveles (none, normal, high, max) con parámetros crecientes de clustering y max por defecto', () => {
    expect(DEFAULT_CLUSTERING_LEVEL).toBe('max');
    expect(CLUSTERING_LEVEL_OPTIONS.map((opt) => opt.id)).toEqual([
      'none',
      'normal',
      'high',
      'max',
    ]);
    expect(CLUSTERING_LEVEL_OPTIONS.map((opt) => opt.label)).toEqual([
      'Ninguno',
      'Normal',
      'Alto',
      'Máximo',
    ]);

    const noneCfg = getClusteringLevelConfig('none');
    const normalCfg = getClusteringLevelConfig('normal');
    const highCfg = getClusteringLevelConfig('high');
    const maxCfg = getClusteringLevelConfig('max');

    // Nivel 1: sin clustering
    expect(noneCfg.cluster).toBe(false);

    // Nivel 2: clustering estándar
    expect(normalCfg.cluster).toBe(true);
    expect(normalCfg.clusterMaxZoom).toBe(12);
    expect(normalCfg.clusterRadius).toBe(46);

    // Nivel 3: clustering alto
    expect(highCfg.cluster).toBe(true);
    expect(highCfg.clusterRadius).toBeGreaterThan(normalCfg.clusterRadius);
    expect(highCfg.clusterMaxZoom).toBeGreaterThanOrEqual(
      normalCfg.clusterMaxZoom,
    );
    expect(highCfg.clusterRadius).toBe(68);
    expect(highCfg.clusterMaxZoom).toBe(13);

    // Nivel 4: clustering máximo (por defecto al abrir la web)
    expect(maxCfg.cluster).toBe(true);
    expect(maxCfg.clusterRadius).toBeGreaterThan(highCfg.clusterRadius);
    expect(maxCfg.clusterMaxZoom).toBeGreaterThanOrEqual(highCfg.clusterMaxZoom);
    expect(maxCfg.clusterRadius).toBe(100);
    expect(maxCfg.clusterMaxZoom).toBe(14);

    // Fallback seguro ante valor inválido -> nivel por defecto ('max')
    expect(
      getClusteringLevelConfig('invalid' as ClusteringLevel).id,
    ).toBe('max');
  });

  it('conecta los 4 niveles en MapOverlays, AntenasMap, WorkspaceProvider, MapaView y renderiza las capas cartográficas en 2 columnas sin descripciones manteniendo sus nombres', async () => {
    const levels: ClusteringLevel[] = ['none', 'normal', 'high', 'max'];
    for (const level of levels) {
      const html = renderToStaticMarkup(
        createElement(MapOverlays, {
          styleId: 'osm',
          onStyleChange: () => {},
          clusteringLevel: level,
          onClusteringLevelChange: () => {},
          onFlyToRegion: () => {},
        }),
      );
      expect(html).toContain('id="map-style-switcher-btn"');
    }

    // MapOverlays: radiogroup accesible con los 4 botones y sin el antiguo "Eliminar clustering"
    expect(mapOverlaysRawSource).toContain('id="map-clustering-level-control"');
    expect(mapOverlaysRawSource).toContain('role="radiogroup"');
    expect(mapOverlaysRawSource).toContain('role="radio"');
    expect(mapOverlaysRawSource).toContain('Nivel de clustering');
    expect(mapOverlaysRawSource).not.toContain('Eliminar clustering');
    expect(mapOverlaysRawSource).not.toContain('map-disable-clustering-option');

    // Capas cartográficas: mantiene los nombres ({option.label}) y elimina sus descripciones ({option.description})
    const styleOptionsBlockMatch = mapOverlaysRawSource.match(
      /className="map-style-options-list"[\s\S]*?id="map-unico-5g-section"/,
    );
    expect(styleOptionsBlockMatch).not.toBeNull();
    const styleOptionsBlock = styleOptionsBlockMatch?.[0] ?? '';
    expect(styleOptionsBlock).toContain('{option.label}');
    expect(styleOptionsBlock).not.toContain('{option.description}');
    expect(styleOptionsBlock).not.toContain('map-style-option-desc');

    // AntenasMap: aplica cluster, clusterMaxZoom y clusterRadius dinámicamente vía setClusterOptions y verifica los 3 al recargar estilo
    expect(antenasMapRawSource).toContain('buildSourceClusterOptions');
    expect(antenasMapRawSource).toContain('hasMatchingClusterOptions');
    expect(antenasMapRawSource).toContain('source.setClusterOptions(clusterOptions)');
    expect(antenasMapRawSource).toContain('clusteringLevel={effectiveClusteringLevel}');
    expect(antenasMapRawSource).toContain(
      'onClusteringLevelChange={handleClusteringLevelChange}',
    );
    expect(antenasMapRawSource).not.toContain('disableClusteringRef');

    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const [workspaceProviderSource, useWorkspaceSource, mapaViewSource, mapCssSource] = [
      readFileSync(new URL('./WorkspaceProvider.tsx', import.meta.url), 'utf-8'),
      readFileSync(new URL('./useWorkspace.ts', import.meta.url), 'utf-8'),
      readFileSync(new URL('../views/MapaView.tsx', import.meta.url), 'utf-8'),
      readFileSync(new URL('../styles/map.css', import.meta.url), 'utf-8'),
    ];

    expect(useWorkspaceSource).toContain('clusteringLevel: ClusteringLevel;');
    expect(useWorkspaceSource).toContain(
      'setClusteringLevel: (level: ClusteringLevel) => void;',
    );
    expect(workspaceProviderSource).toContain('DEFAULT_CLUSTERING_LEVEL');
    expect(workspaceProviderSource).toContain(
      'const [clusteringLevel, setClusteringLevel] = useState<ClusteringLevel>(',
    );
    expect(mapaViewSource).toContain('clusteringLevel={clusteringLevel}');
    expect(mapaViewSource).toContain('onClusteringLevelChange={setClusteringLevel}');

    // CSS: 2 columnas en .map-style-options-list y 4 columnas en .map-clustering-segmented
    expect(mapCssSource).toMatch(
      /\.map-style-options-list\s*\{[\s\S]*?display:\s*grid;[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/,
    );
    expect(mapCssSource).toMatch(
      /\.map-clustering-segmented\s*\{[\s\S]*?grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\);/,
    );
    expect(mapCssSource).toContain('.map-clustering-control');
    expect(mapCssSource).toContain('.map-clustering-segment');
    expect(mapCssSource).toContain('.map-clustering-segment.is-selected');
  });
});

describe('Mapa — Capas cartográficas de Google Maps Estándar y Satélite/Híbrido (HD 8×)', () => {
  it('registra Google Estándar ("google-standard") y Google Satélite ("google-hybrid") con constantes oficiales 8× y isDark adaptado al fondo', () => {
    const standard = OPENFREEMAP_STYLES.find(
      (style) => style.id === 'google-standard',
    );
    const hybrid = OPENFREEMAP_STYLES.find(
      (style) => style.id === 'google-hybrid',
    );

    expect(standard).toBeDefined();
    expect(hybrid).toBeDefined();
    expect(OPENFREEMAP_STYLES[1]).toEqual(standard);
    expect(OPENFREEMAP_STYLES[2]).toEqual(hybrid);

    expect(standard?.label).toBe('Google');
    expect(standard?.label).not.toBe('Google Estándar');
    expect(standard?.description).toBe(
      'Callejero estándar de Google Maps HD (teselas 8×)',
    );
    expect(standard?.isDark).toBe(false);
    expect(standard?.url).toBe(GOOGLE_MAPS_STANDARD_TILE_URL);

    expect(hybrid?.label).toBe('Google Satélite');
    expect(hybrid?.description).toBe(
      'Vista aérea satélite híbrida de Google Maps HD (teselas 8×)',
    );
    expect(hybrid?.isDark).toBe(true);
    expect(hybrid?.url).toBe(GOOGLE_MAPS_HYBRID_TILE_URL);

    expect(GOOGLE_MAPS_TILE_SCALE).toBe(4);
    expect(GOOGLE_MAPS_NATIVE_TILE_PX).toBe(1024);
    expect(GOOGLE_MAPS_TILE_SIZE).toBe(128);
    expect(GOOGLE_MAPS_NATIVE_TILE_PX / GOOGLE_MAPS_TILE_SIZE).toBe(8);
    expect(Math.log2(512 / GOOGLE_MAPS_TILE_SIZE)).toBe(2);
    expect(GOOGLE_MAPS_MAX_NATIVE_ZOOM).toBe(21);
    expect(GOOGLE_MAPS_HYBRID_MAX_NATIVE_ZOOM).toBe(20);
    expect(GOOGLE_MAPS_STANDARD_TILE_URLS).toHaveLength(4);
    expect(GOOGLE_MAPS_HYBRID_TILE_URLS).toHaveLength(4);
    expect(GOOGLE_MAPS_STANDARD_TILE_URLS[0]).toBe(
      GOOGLE_MAPS_STANDARD_TILE_URL,
    );
    expect(GOOGLE_MAPS_HYBRID_TILE_URLS[0]).toBe(GOOGLE_MAPS_HYBRID_TILE_URL);

    for (let i = 0; i < 4; i += 1) {
      expect(GOOGLE_MAPS_STANDARD_TILE_URLS[i]).toBe(
        `https://mt${i}.google.com/vt/lyrs=m&hl=es&x={x}&y={y}&z={z}&scale=4`,
      );
      expect(GOOGLE_MAPS_HYBRID_TILE_URLS[i]).toBe(
        `https://mt${i}.google.com/vt/lyrs=y&hl=es&x={x}&y={y}&z={z}&scale=4`,
      );
    }

    expect(GOOGLE_MAPS_ATTRIBUTION).toContain('Google Maps');
    expect(GOOGLE_MAPS_ATTRIBUTION).toContain('https://www.google.com/maps');
  });

  it('construye especificaciones MapLibre GL v8 válidas (tileSize 128 HD 8×, scale=4 1024px, z+2, maxzoom 21 Estándar / 20 Satélite, glyphs OpenFreeMap y 4 nodos mt0-mt3)', () => {
    const stdSpecA = buildGoogleStandardStyleSpec();
    const stdSpecB = buildGoogleStandardStyleSpec();
    expect(stdSpecA).toEqual(stdSpecB);
    expect(stdSpecA).not.toBe(stdSpecB);

    expect(stdSpecA.version).toBe(8);
    expect(stdSpecA.name).toBe('Google Maps Estándar (HD 8×)');
    expect(stdSpecA.glyphs).toBe(OPENFREEMAP_GLYPHS_URL);
    expect(Object.keys(stdSpecA.sources)).toEqual(['google-standard-raster']);
    expect(stdSpecA.sources['google-standard-raster']).toEqual({
      type: 'raster',
      tiles: [...GOOGLE_MAPS_STANDARD_TILE_URLS],
      tileSize: GOOGLE_MAPS_TILE_SIZE,
      minzoom: 0,
      maxzoom: GOOGLE_MAPS_MAX_NATIVE_ZOOM,
      attribution: GOOGLE_MAPS_ATTRIBUTION,
    });
    expect(stdSpecA.layers).toEqual([
      {
        id: 'google-standard-background',
        type: 'background',
        paint: {
          'background-color': '#e5e3df',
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
    ]);

    const hybSpecA = buildGoogleHybridStyleSpec();
    const hybSpecB = buildGoogleHybridStyleSpec();
    expect(hybSpecA).toEqual(hybSpecB);
    expect(hybSpecA).not.toBe(hybSpecB);

    expect(hybSpecA.version).toBe(8);
    expect(hybSpecA.name).toBe('Google Maps Satélite / Híbrido (HD 8×)');
    expect(hybSpecA.glyphs).toBe(OPENFREEMAP_GLYPHS_URL);
    expect(Object.keys(hybSpecA.sources)).toEqual(['google-hybrid-raster']);
    expect(hybSpecA.sources['google-hybrid-raster']).toEqual({
      type: 'raster',
      tiles: [...GOOGLE_MAPS_HYBRID_TILE_URLS],
      tileSize: GOOGLE_MAPS_TILE_SIZE,
      minzoom: 0,
      maxzoom: GOOGLE_MAPS_HYBRID_MAX_NATIVE_ZOOM,
      attribution: GOOGLE_MAPS_ATTRIBUTION,
    });
    // Con scale=4 (1024px) en tileSize=128 (densidad 8×), MapLibre solicita z + 2 y acota Satélite en z=20 (resolución nativa z=22 sin teselas negras)
    expect(GOOGLE_MAPS_NATIVE_TILE_PX * 2 ** GOOGLE_MAPS_HYBRID_MAX_NATIVE_ZOOM).toBe(
      256 * 2 ** 22,
    );
    const computeRequestedZoom = (cameraZoom: number, maxzoom: number) =>
      Math.min(
        Math.round(cameraZoom + Math.log2(512 / GOOGLE_MAPS_TILE_SIZE)),
        maxzoom,
      );
    for (let cameraZoom = 0; cameraZoom <= 18; cameraZoom += 1) {
      expect(computeRequestedZoom(cameraZoom, GOOGLE_MAPS_MAX_NATIVE_ZOOM)).toBe(
        cameraZoom + 2,
      );
      expect(
        computeRequestedZoom(cameraZoom, GOOGLE_MAPS_HYBRID_MAX_NATIVE_ZOOM),
      ).toBe(cameraZoom + 2);
    }
    expect(computeRequestedZoom(19, GOOGLE_MAPS_MAX_NATIVE_ZOOM)).toBe(21);
    expect(computeRequestedZoom(22, GOOGLE_MAPS_MAX_NATIVE_ZOOM)).toBe(21);
    expect(computeRequestedZoom(19, GOOGLE_MAPS_HYBRID_MAX_NATIVE_ZOOM)).toBe(20);
    expect(computeRequestedZoom(22, GOOGLE_MAPS_HYBRID_MAX_NATIVE_ZOOM)).toBe(20);
    expect(hybSpecA.layers).toEqual([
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
    ]);
  });

  it('supera la validación estricta de @maplibre/maplibre-gl-style-spec (validateStyleMin) en ambos estilos de Google Maps', async () => {
    const styleSpecModuleId = '@maplibre/maplibre-gl-style-spec';
    const { validateStyleMin } = (await import(
      /* @vite-ignore */ styleSpecModuleId
    )) as {
      validateStyleMin: (style: unknown) => Array<{ message: string }>;
    };

    expect(validateStyleMin(buildGoogleStandardStyleSpec())).toEqual([]);
    expect(validateStyleMin(buildGoogleHybridStyleSpec())).toEqual([]);
  });

  it('resuelve ambos estilos mediante resolveMapStyleInput devolviendo instancias nuevas', () => {
    const stdOpt = OPENFREEMAP_STYLES.find(
      (opt) => opt.id === 'google-standard',
    );
    const hybOpt = OPENFREEMAP_STYLES.find((opt) => opt.id === 'google-hybrid');
    if (!stdOpt || !hybOpt) {
      throw new Error('Faltan las capas de Google Maps en OPENFREEMAP_STYLES');
    }

    const stdA = resolveMapStyleInput(stdOpt);
    const stdB = resolveMapStyleInput(stdOpt);
    expect(typeof stdA).toBe('object');
    expect(stdA).not.toBe(stdB);
    expect(stdA).toEqual(buildGoogleStandardStyleSpec());

    const hybA = resolveMapStyleInput(hybOpt);
    const hybB = resolveMapStyleInput(hybOpt);
    expect(typeof hybA).toBe('object');
    expect(hybA).not.toBe(hybB);
    expect(hybA).toEqual(buildGoogleHybridStyleSpec());
  });

  it('renderiza "Google Estándar" y "Google Satélite" en MapOverlays (SSR) y define sus muestras cromáticas en map.css', async () => {
    const stdHtml = renderToStaticMarkup(
      createElement(MapOverlays, {
        styleId: 'google-standard',
        onStyleChange: () => {},
        onFlyToRegion: () => {},
      }),
    );
    expect(stdHtml).toContain('id="map-style-switcher-btn"');
    expect(stdHtml).toContain('>Google<');
    expect(stdHtml).not.toContain('>Google Estándar<');

    const hybHtml = renderToStaticMarkup(
      createElement(MapOverlays, {
        styleId: 'google-hybrid',
        onStyleChange: () => {},
        onFlyToRegion: () => {},
      }),
    );
    expect(hybHtml).toContain('id="map-style-switcher-btn"');
    expect(hybHtml).toContain('>Google Satélite<');

    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const mapCssSource = readFileSync(
      new URL('../styles/map.css', import.meta.url),
      'utf-8',
    );
    expect(mapCssSource).toContain(
      ".map-style-swatch[data-style='google-standard']",
    );
    expect(mapCssSource).toContain(
      ".map-style-swatch[data-style='google-hybrid']",
    );
  });

  it('carga por defecto la capa Google Estándar ("google-standard") en WorkspaceProvider, MapaView, AntenasMap y MapOverlays con independencia del tema claro/oscuro', async () => {
    expect(DEFAULT_MAP_STYLE_ID).toBe('google-standard');

    // getMapStyleOption resuelve cualquier estilo válido y recae siempre en google-standard ante valores ausentes o desconocidos
    expect(getMapStyleOption(undefined).id).toBe('google-standard');
    expect(getMapStyleOption(null).id).toBe('google-standard');
    expect(getMapStyleOption('').id).toBe('google-standard');
    expect(getMapStyleOption('estilo-inexistente').id).toBe('google-standard');
    expect(getMapStyleOption('positron').id).toBe('google-standard');
    expect(getMapStyleOption('bright').id).toBe('google-standard');
    for (const option of OPENFREEMAP_STYLES) {
      expect(getMapStyleOption(option.id)).toEqual(option);
    }

    // resolveInitialMapStyleId devuelve google-standard sin preferencia guardada o inválida, y respeta elecciones válidas previas
    expect(resolveInitialMapStyleId(null)).toBe('google-standard');
    expect(resolveInitialMapStyleId(undefined)).toBe('google-standard');
    expect(resolveInitialMapStyleId('')).toBe('google-standard');
    expect(resolveInitialMapStyleId('desconocido')).toBe('google-standard');
    expect(resolveInitialMapStyleId('positron')).toBe('google-standard');
    expect(resolveInitialMapStyleId('bright')).toBe('google-standard');
    expect(resolveInitialMapStyleId('google-hybrid')).toBe('google-hybrid');
    expect(resolveInitialMapStyleId('osm')).toBe('osm');
    expect(resolveInitialMapStyleId('dark')).toBe('dark');
    expect(resolveInitialMapStyleId('liberty')).toBe('liberty');

    // WorkspaceProvider (SSR sin window) expone google-standard por defecto
    function StyleProbe() {
      const { styleId, theme } = useWorkspace();
      return createElement('div', {
        'data-probe-style': styleId,
        'data-probe-theme': theme,
      });
    }

    const ssrProbeHtml = renderToStaticMarkup(
      createElement(WorkspaceProvider, null, createElement(StyleProbe)),
    );
    expect(ssrProbeHtml).toContain('data-probe-style="google-standard"');
    expect(ssrProbeHtml).toContain('data-probe-theme="dark"');

    // Simulación con window + localStorage en modo claro, modo oscuro y con capa guardada por el usuario
    const originalWindow = globalThis.window;
    const createMockWindow = (
      storageEntries: Record<string, string>,
      prefersDark: boolean,
    ) => {
      const store = new Map<string, string>(Object.entries(storageEntries));
      return {
        localStorage: {
          getItem: (key: string) => store.get(key) ?? null,
          setItem: (key: string, value: string) => {
            store.set(key, value);
          },
          removeItem: (key: string) => {
            store.delete(key);
          },
        },
        matchMedia: () => ({ matches: prefersDark }),
      };
    };

    try {
      vi.stubGlobal('window', createMockWindow({}, true));
      const darkDefaultHtml = renderToStaticMarkup(
        createElement(WorkspaceProvider, null, createElement(StyleProbe)),
      );
      expect(darkDefaultHtml).toContain('data-probe-style="google-standard"');
      expect(darkDefaultHtml).toContain('data-probe-theme="dark"');

      vi.stubGlobal('window', createMockWindow({}, false));
      const lightDefaultHtml = renderToStaticMarkup(
        createElement(WorkspaceProvider, null, createElement(StyleProbe)),
      );
      expect(lightDefaultHtml).toContain('data-probe-style="google-standard"');
      expect(lightDefaultHtml).toContain('data-probe-theme="light"');

      vi.stubGlobal(
        'window',
        createMockWindow({ 'radiomapa-map-style': 'google-hybrid' }, true),
      );
      const savedChoiceHtml = renderToStaticMarkup(
        createElement(WorkspaceProvider, null, createElement(StyleProbe)),
      );
      expect(savedChoiceHtml).toContain('data-probe-style="google-hybrid"');
    } finally {
      if (originalWindow === undefined) {
        vi.unstubAllGlobals();
      } else {
        vi.stubGlobal('window', originalWindow);
      }
    }

    // MapaView completo montado con WorkspaceProvider carga el botón con "Google Estándar" y data-map-dark="false"
    const sample = createSampleCustomDataset();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['antenas-dataset'], sample);
    queryClient.setQueryData(['scan-status'], null);

    const testRoot = createRootRoute();
    const testMap = createRoute({
      getParentRoute: () => testRoot,
      path: '/',
      validateSearch: (s: Record<string, unknown>) => ({
        gid: typeof s.gid === 'string' ? s.gid : undefined,
        id: typeof s.id === 'string' ? s.id : undefined,
      }),
      component: MapaView,
    });
    const testRouter = createRouter({
      routeTree: testRoot.addChildren([testMap]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
    await testRouter.load();

    const mapaViewHtml = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          WorkspaceProvider,
          null,
          createElement(RouterProvider, { router: testRouter }),
        ),
      ),
    );
    expect(mapaViewHtml).toContain('data-map-dark="false"');
    expect(mapaViewHtml).toContain('id="map-style-switcher-btn"');
    expect(mapaViewHtml).toContain('>Google<');

    // Verificación en código fuente: WorkspaceProvider no sobreescribe google-standard al cambiar tema y AntenasMap/MapOverlays usan getMapStyleOption
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const workspaceProviderSource = readFileSync(
      new URL('./WorkspaceProvider.tsx', import.meta.url),
      'utf-8',
    );
    expect(workspaceProviderSource).toContain('DEFAULT_MAP_STYLE_ID');
    expect(workspaceProviderSource).toContain('resolveInitialMapStyleId');
    expect(workspaceProviderSource).not.toContain('userPickedCustomStyle');
    expect(antenasMapRawSource).toContain('getMapStyleOption(');
    expect(mapOverlaysRawSource).toContain('getMapStyleOption(');
  });
});

describe('Mapa — Capa oficial de transporte público en Google Maps (Metro, Metro Ligero y Renfe Cercanías)', () => {
  it('define constantes oficiales lyrs=m,transit y lyrs=y,transit (4 nodos mt0-mt3), DEFAULT_GOOGLE_TRANSIT_ENABLED=true y helpers de Google Maps transit', () => {
    expect(DEFAULT_GOOGLE_TRANSIT_ENABLED).toBe(true);

    expect(GOOGLE_MAPS_STANDARD_TRANSIT_TILE_URL).toBe(
      'https://mt0.google.com/vt/lyrs=m,transit&hl=es&x={x}&y={y}&z={z}&scale=4',
    );
    expect(GOOGLE_MAPS_STANDARD_TRANSIT_TILE_URLS).toHaveLength(4);
    expect(GOOGLE_MAPS_STANDARD_TRANSIT_TILE_URLS[0]).toBe(
      GOOGLE_MAPS_STANDARD_TRANSIT_TILE_URL,
    );

    expect(GOOGLE_MAPS_HYBRID_TRANSIT_TILE_URL).toBe(
      'https://mt0.google.com/vt/lyrs=y,transit&hl=es&x={x}&y={y}&z={z}&scale=4',
    );
    expect(GOOGLE_MAPS_HYBRID_TRANSIT_TILE_URLS).toHaveLength(4);
    expect(GOOGLE_MAPS_HYBRID_TRANSIT_TILE_URLS[0]).toBe(
      GOOGLE_MAPS_HYBRID_TRANSIT_TILE_URL,
    );

    for (let i = 0; i < 4; i += 1) {
      expect(GOOGLE_MAPS_STANDARD_TRANSIT_TILE_URLS[i]).toBe(
        `https://mt${i}.google.com/vt/lyrs=m,transit&hl=es&x={x}&y={y}&z={z}&scale=4`,
      );
      expect(GOOGLE_MAPS_HYBRID_TRANSIT_TILE_URLS[i]).toBe(
        `https://mt${i}.google.com/vt/lyrs=y,transit&hl=es&x={x}&y={y}&z={z}&scale=4`,
      );
    }

    // isGoogleMapsStyleId solo devuelve true para google-standard y google-hybrid
    expect(isGoogleMapsStyleId('google-standard')).toBe(true);
    expect(isGoogleMapsStyleId('google-hybrid')).toBe(true);
    expect(
      OPENFREEMAP_STYLES.filter((style) => isGoogleMapsStyleId(style.id)).map(
        (style) => style.id,
      ),
    ).toEqual(['google-standard', 'google-hybrid']);

    for (const nonGoogleId of [
      'osm',
      'liberty',
      'dark',
      'fiord',
      '',
      'google',
      'google-transit',
      null,
      undefined,
    ]) {
      expect(isGoogleMapsStyleId(nonGoogleId)).toBe(false);
    }

    // getGoogleMapsSourceId devuelve la fuente raster exacta por capa de Google Maps
    expect(getGoogleMapsSourceId('google-standard')).toBe(
      'google-standard-raster',
    );
    expect(getGoogleMapsSourceId('google-hybrid')).toBe('google-hybrid-raster');

    // getGoogleMapsTileUrls selecciona las 4 URLs con o sin transporte público
    expect(getGoogleMapsTileUrls('google-standard', true)).toEqual(
      GOOGLE_MAPS_STANDARD_TRANSIT_TILE_URLS,
    );
    expect(getGoogleMapsTileUrls('google-standard', false)).toEqual(
      GOOGLE_MAPS_STANDARD_TILE_URLS,
    );
    expect(getGoogleMapsTileUrls('google-hybrid', true)).toEqual(
      GOOGLE_MAPS_HYBRID_TRANSIT_TILE_URLS,
    );
    expect(getGoogleMapsTileUrls('google-hybrid', false)).toEqual(
      GOOGLE_MAPS_HYBRID_TILE_URLS,
    );

    // resolveInitialGoogleTransit: activo por defecto (true), 'false'/'0' -> false, 'true'/'1' -> true, otros -> true
    expect(resolveInitialGoogleTransit()).toBe(true);
    expect(resolveInitialGoogleTransit(undefined)).toBe(true);
    expect(resolveInitialGoogleTransit(null)).toBe(true);
    expect(resolveInitialGoogleTransit('')).toBe(true);
    expect(resolveInitialGoogleTransit('false')).toBe(false);
    expect(resolveInitialGoogleTransit('0')).toBe(false);
    expect(resolveInitialGoogleTransit('true')).toBe(true);
    expect(resolveInitialGoogleTransit('1')).toBe(true);
    expect(resolveInitialGoogleTransit('invalido')).toBe(true);
    expect(resolveInitialGoogleTransit('no')).toBe(true);
    expect(resolveInitialGoogleTransit('off')).toBe(true);
    expect(resolveInitialGoogleTransit('FALSE')).toBe(true);
    expect(resolveInitialGoogleTransit('2')).toBe(true);
  });

  it('construye especificaciones MapLibre GL v8 válidas con { googleTransit: true | false } en buildGoogleStandardStyleSpec, buildGoogleHybridStyleSpec y resolveMapStyleInput y supera validateStyleMin', async () => {
    const stdTransitA = buildGoogleStandardStyleSpec({ googleTransit: true });
    const stdTransitB = buildGoogleStandardStyleSpec({ googleTransit: true });
    const stdPlain = buildGoogleStandardStyleSpec({ googleTransit: false });

    expect(stdTransitA).toEqual(stdTransitB);
    expect(stdTransitA).not.toBe(stdTransitB);
    expect(stdPlain).toEqual(buildGoogleStandardStyleSpec());

    expect(stdTransitA.version).toBe(8);
    expect(stdTransitA.name).toBe('Google Maps Estándar + Transporte (HD 8×)');
    expect(stdTransitA.glyphs).toBe(OPENFREEMAP_GLYPHS_URL);
    expect(Object.keys(stdTransitA.sources)).toEqual([
      'google-standard-raster',
    ]);
    expect(stdTransitA.sources['google-standard-raster']).toEqual({
      type: 'raster',
      tiles: [...GOOGLE_MAPS_STANDARD_TRANSIT_TILE_URLS],
      tileSize: GOOGLE_MAPS_TILE_SIZE,
      minzoom: 0,
      maxzoom: GOOGLE_MAPS_MAX_NATIVE_ZOOM,
      attribution: GOOGLE_MAPS_ATTRIBUTION,
    });
    expect(stdTransitA.layers).toEqual(stdPlain.layers);
    expect(stdPlain.name).toBe('Google Maps Estándar (HD 8×)');
    expect(stdPlain.sources['google-standard-raster']).toEqual({
      type: 'raster',
      tiles: [...GOOGLE_MAPS_STANDARD_TILE_URLS],
      tileSize: GOOGLE_MAPS_TILE_SIZE,
      minzoom: 0,
      maxzoom: GOOGLE_MAPS_MAX_NATIVE_ZOOM,
      attribution: GOOGLE_MAPS_ATTRIBUTION,
    });

    const hybTransitA = buildGoogleHybridStyleSpec({ googleTransit: true });
    const hybTransitB = buildGoogleHybridStyleSpec({ googleTransit: true });
    const hybPlain = buildGoogleHybridStyleSpec({ googleTransit: false });

    expect(hybTransitA).toEqual(hybTransitB);
    expect(hybTransitA).not.toBe(hybTransitB);
    expect(hybPlain).toEqual(buildGoogleHybridStyleSpec());

    expect(hybTransitA.version).toBe(8);
    expect(hybTransitA.name).toBe(
      'Google Maps Satélite / Híbrido + Transporte (HD 8×)',
    );
    expect(hybTransitA.glyphs).toBe(OPENFREEMAP_GLYPHS_URL);
    expect(Object.keys(hybTransitA.sources)).toEqual(['google-hybrid-raster']);
    expect(hybTransitA.sources['google-hybrid-raster']).toEqual({
      type: 'raster',
      tiles: [...GOOGLE_MAPS_HYBRID_TRANSIT_TILE_URLS],
      tileSize: GOOGLE_MAPS_TILE_SIZE,
      minzoom: 0,
      maxzoom: GOOGLE_MAPS_HYBRID_MAX_NATIVE_ZOOM,
      attribution: GOOGLE_MAPS_ATTRIBUTION,
    });
    expect(hybTransitA.layers).toEqual(hybPlain.layers);
    expect(hybPlain.name).toBe('Google Maps Satélite / Híbrido (HD 8×)');
    expect(hybPlain.sources['google-hybrid-raster']).toEqual({
      type: 'raster',
      tiles: [...GOOGLE_MAPS_HYBRID_TILE_URLS],
      tileSize: GOOGLE_MAPS_TILE_SIZE,
      minzoom: 0,
      maxzoom: GOOGLE_MAPS_HYBRID_MAX_NATIVE_ZOOM,
      attribution: GOOGLE_MAPS_ATTRIBUTION,
    });

    // resolveMapStyleInput propaga googleTransit solo a Google Estándar y Google Satélite y devuelve instancias nuevas
    const stdOpt = OPENFREEMAP_STYLES.find(
      (opt) => opt.id === 'google-standard',
    );
    const hybOpt = OPENFREEMAP_STYLES.find((opt) => opt.id === 'google-hybrid');
    const osmOpt = OPENFREEMAP_STYLES.find((opt) => opt.id === 'osm');
    const libertyOpt = OPENFREEMAP_STYLES.find((opt) => opt.id === 'liberty');
    if (!stdOpt || !hybOpt || !osmOpt || !libertyOpt) {
      throw new Error('Faltan estilos base esperados en OPENFREEMAP_STYLES');
    }

    const resolvedStdOnA = resolveMapStyleInput(stdOpt, {
      googleTransit: true,
    });
    const resolvedStdOnB = resolveMapStyleInput(stdOpt, {
      googleTransit: true,
    });
    const resolvedStdOff = resolveMapStyleInput(stdOpt, {
      googleTransit: false,
    });
    expect(resolvedStdOnA).not.toBe(resolvedStdOnB);
    expect(resolvedStdOnA).toEqual(stdTransitA);
    expect(resolvedStdOff).toEqual(stdPlain);

    const resolvedHybOnA = resolveMapStyleInput(hybOpt, {
      googleTransit: true,
    });
    const resolvedHybOnB = resolveMapStyleInput(hybOpt, {
      googleTransit: true,
    });
    const resolvedHybOff = resolveMapStyleInput(hybOpt, {
      googleTransit: false,
    });
    expect(resolvedHybOnA).not.toBe(resolvedHybOnB);
    expect(resolvedHybOnA).toEqual(hybTransitA);
    expect(resolvedHybOff).toEqual(hybPlain);

    // Estilos ajenos a Google Maps no se ven alterados por { googleTransit: true }
    expect(resolveMapStyleInput(osmOpt, { googleTransit: true })).toEqual(
      buildOsmRetinaStyleSpec(),
    );
    expect(resolveMapStyleInput(libertyOpt, { googleTransit: true })).toBe(
      libertyOpt.url,
    );

    // Validación estricta oficial de MapLibre Style Spec (validateStyleMin)
    const styleSpecModuleId = '@maplibre/maplibre-gl-style-spec';
    const { validateStyleMin } = (await import(
      /* @vite-ignore */ styleSpecModuleId
    )) as {
      validateStyleMin: (style: unknown) => Array<{ message: string }>;
    };

    expect(validateStyleMin(stdTransitA)).toEqual([]);
    expect(validateStyleMin(stdPlain)).toEqual([]);
    expect(validateStyleMin(hybTransitA)).toEqual([]);
    expect(validateStyleMin(hybPlain)).toEqual([]);
    expect(validateStyleMin(resolvedStdOnA)).toEqual([]);
    expect(validateStyleMin(resolvedHybOnA)).toEqual([]);
  });

  it('inicializa showGoogleTransit=true por defecto en WorkspaceProvider (SSR y localStorage radiomapa-google-transit), respeta false/0 y recae a true si falta, es inválido o falla storage', async () => {
    function TransitProbe() {
      const { showGoogleTransit, toggleShowGoogleTransit } = useWorkspace();
      return createElement('div', {
        'data-probe-transit': String(showGoogleTransit),
        'data-probe-has-toggle': String(
          typeof toggleShowGoogleTransit === 'function',
        ),
      });
    }

    // 1. SSR sin window: activo por defecto (true) y función toggle expuesta
    const ssrHtml = renderToStaticMarkup(
      createElement(WorkspaceProvider, null, createElement(TransitProbe)),
    );
    expect(ssrHtml).toContain('data-probe-transit="true"');
    expect(ssrHtml).toContain('data-probe-has-toggle="true"');

    // 2. Mock de window.localStorage usando radiomapa-google-transit
    const originalWindow = globalThis.window;
    const createMockWindow = (
      storageEntries: Record<string, string>,
      throwOnTransitKey = false,
    ) => {
      const store = new Map<string, string>(Object.entries(storageEntries));
      return {
        localStorage: {
          getItem: (key: string) => {
            if (throwOnTransitKey && key === 'radiomapa-google-transit') {
              throw new Error('localStorage unavailable');
            }
            return store.get(key) ?? null;
          },
          setItem: (key: string, value: string) => {
            store.set(key, value);
          },
          removeItem: (key: string) => {
            store.delete(key);
          },
        },
        matchMedia: () => ({ matches: true }),
      };
    };

    try {
      // Sin clave guardada -> true
      vi.stubGlobal('window', createMockWindow({}));
      expect(
        renderToStaticMarkup(
          createElement(WorkspaceProvider, null, createElement(TransitProbe)),
        ),
      ).toContain('data-probe-transit="true"');

      // Guardado 'false' -> false
      vi.stubGlobal(
        'window',
        createMockWindow({ 'radiomapa-google-transit': 'false' }),
      );
      expect(
        renderToStaticMarkup(
          createElement(WorkspaceProvider, null, createElement(TransitProbe)),
        ),
      ).toContain('data-probe-transit="false"');

      // Guardado '0' -> false
      vi.stubGlobal(
        'window',
        createMockWindow({ 'radiomapa-google-transit': '0' }),
      );
      expect(
        renderToStaticMarkup(
          createElement(WorkspaceProvider, null, createElement(TransitProbe)),
        ),
      ).toContain('data-probe-transit="false"');

      // Guardado 'true' y '1' -> true
      for (const truthySaved of ['true', '1']) {
        vi.stubGlobal(
          'window',
          createMockWindow({ 'radiomapa-google-transit': truthySaved }),
        );
        expect(
          renderToStaticMarkup(
            createElement(WorkspaceProvider, null, createElement(TransitProbe)),
          ),
        ).toContain('data-probe-transit="true"');
      }

      // Valores vacíos o inválidos -> recae en true
      for (const invalidSaved of ['', 'invalido', 'FALSE', 'off']) {
        vi.stubGlobal(
          'window',
          createMockWindow({ 'radiomapa-google-transit': invalidSaved }),
        );
        expect(
          renderToStaticMarkup(
            createElement(WorkspaceProvider, null, createElement(TransitProbe)),
          ),
        ).toContain('data-probe-transit="true"');
      }

      // Error de lectura en localStorage -> fallback seguro a true
      vi.stubGlobal('window', createMockWindow({}, true));
      expect(
        renderToStaticMarkup(
          createElement(WorkspaceProvider, null, createElement(TransitProbe)),
        ),
      ).toContain('data-probe-transit="true"');
    } finally {
      if (originalWindow === undefined) {
        vi.unstubAllGlobals();
      } else {
        vi.stubGlobal('window', originalWindow);
      }
    }

    // 3. Verificación de persistencia y contrato de contexto en código fuente
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const workspaceProviderSource = readFileSync(
      new URL('./WorkspaceProvider.tsx', import.meta.url),
      'utf-8',
    );
    const useWorkspaceSource = readFileSync(
      new URL('./useWorkspace.ts', import.meta.url),
      'utf-8',
    );

    expect(useWorkspaceSource).toContain('showGoogleTransit: boolean;');
    expect(useWorkspaceSource).toContain('toggleShowGoogleTransit: () => void;');
    expect(workspaceProviderSource).toContain(
      "const GOOGLE_TRANSIT_STORAGE_KEY = 'radiomapa-google-transit';",
    );
    expect(workspaceProviderSource).toContain('DEFAULT_GOOGLE_TRANSIT_ENABLED');
    expect(workspaceProviderSource).toContain('resolveInitialGoogleTransit(saved)');
    expect(workspaceProviderSource).toContain(
      'window.localStorage.setItem(GOOGLE_TRANSIT_STORAGE_KEY, String(next));',
    );
  });

  it('integra showGoogleTransit en MapaView, AntenasMap (init, setStyle y setTiles sin parpadeos), MapOverlays (interruptor TrainFront solo en Google Estándar y Satélite) y map.css', async () => {
    // 1. SSR de MapOverlays con showGoogleTransit true, false y omitido en ambas capas Google Maps
    for (const styleId of ['google-standard', 'google-hybrid'] as const) {
      for (const showGoogleTransit of [undefined, true, false]) {
        const html = renderToStaticMarkup(
          createElement(MapOverlays, {
            styleId,
            onStyleChange: () => {},
            showGoogleTransit,
            onToggleShowGoogleTransit: () => {},
            onFlyToRegion: () => {},
          }),
        );
        expect(html).toContain('id="map-style-switcher-btn"');
        expect(html).toContain(
          styleId === 'google-standard'
            ? '>Google<'
            : '>Google Satélite<',
        );
      }
    }

    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const [mapaViewSource, mapTypesSource, mapCssSource] = [
      readFileSync(new URL('../views/MapaView.tsx', import.meta.url), 'utf-8'),
      readFileSync(new URL('../types/map.ts', import.meta.url), 'utf-8'),
      readFileSync(new URL('../styles/map.css', import.meta.url), 'utf-8'),
    ];

    // 2. Contrato de tipos en src/types/map.ts y cableado en src/views/MapaView.tsx
    expect(mapTypesSource).toContain('showGoogleTransit?: boolean;');
    expect(mapTypesSource).toContain('onToggleShowGoogleTransit?: () => void;');
    expect(mapaViewSource).toContain('showGoogleTransit,');
    expect(mapaViewSource).toContain('toggleShowGoogleTransit,');
    expect(mapaViewSource).toContain('showGoogleTransit={showGoogleTransit}');
    expect(mapaViewSource).toContain(
      'onToggleShowGoogleTransit={toggleShowGoogleTransit}',
    );

    // 3. AntenasMap.tsx: inicialización en new maplibregl.Map, setStyle y cambio instantáneo vía setTiles
    expect(antenasMapRawSource).toContain('DEFAULT_GOOGLE_TRANSIT_ENABLED');
    expect(antenasMapRawSource).toContain(
      'const effectiveShowGoogleTransit =\n    showGoogleTransit ?? internalShowGoogleTransit;',
    );
    expect(antenasMapRawSource).toMatch(
      /new maplibregl\.Map\(\{[\s\S]*?style:\s*resolveMapStyleInput\(initialStyle,\s*\{\s*googleTransit:\s*showGoogleTransitRef\.current,\s*googleDark:\s*googleDarkModeRef\.current,\s*\}\)/,
    );
    expect(antenasMapRawSource).toMatch(
      /map\.setStyle\(\s*resolveMapStyleInput\(currentStyleOption,\s*\{\s*googleTransit:\s*effectiveShowGoogleTransit,\s*googleDark:\s*effectiveGoogleDarkMode,\s*\}\),\s*\{\s*diff:\s*false\s*\},?\s*\)/,
    );
    expect(antenasMapRawSource).toContain('const activeStyleId = currentStyleOption.id;');
    expect(antenasMapRawSource).toContain('isGoogleMapsStyleId(activeStyleId)');
    expect(antenasMapRawSource).toContain(
      'const sourceId = getGoogleMapsSourceId(activeStyleId);',
    );
    expect(antenasMapRawSource).toContain(
      "typeof rasterSource.setTiles === 'function'",
    );
    expect(antenasMapRawSource).toMatch(
      /rasterSource\.setTiles\(\[\s*\.\.\.getGoogleMapsTileUrls\(\s*activeStyleId,\s*effectiveShowGoogleTransit,\s*effectiveGoogleDarkMode,\s*\),\s*\]\)/,
    );
    expect(antenasMapRawSource).toContain(
      'showGoogleTransit={effectiveShowGoogleTransit}',
    );
    expect(antenasMapRawSource).toContain(
      'onToggleShowGoogleTransit={handleToggleShowGoogleTransit}',
    );

    // 4. MapOverlays.tsx: botón switch con TrainFront exclusivamente en las dos tarjetas de Google Maps (sin botones anidados y con ARIA válido)
    expect(mapOverlaysRawSource).toContain('TrainFront');
    expect(mapOverlaysRawSource).toContain(
      'showGoogleTransit = DEFAULT_GOOGLE_TRANSIT_ENABLED,',
    );

    const styleOptionsBlockMatch = mapOverlaysRawSource.match(
      /className="map-style-options-list"[\s\S]*?id="map-unico-5g-section"/,
    );
    expect(styleOptionsBlockMatch).not.toBeNull();
    const styleOptionsBlock = styleOptionsBlockMatch?.[0] ?? '';
    expect(styleOptionsBlock).toContain('role="group"');
    expect(styleOptionsBlock).toContain('aria-pressed={selected}');
    expect(styleOptionsBlock).not.toContain('role="listbox"');

    // Exactamente 2 estilos generan los IDs map-google-transit-toggle-google-standard y map-google-transit-toggle-google-hybrid
    const transitToggleIds = OPENFREEMAP_STYLES.filter((option) =>
      isGoogleMapsStyleId(option.id),
    ).map((option) => `map-google-transit-toggle-${option.id}`);
    expect(transitToggleIds).toEqual([
      'map-google-transit-toggle-google-standard',
      'map-google-transit-toggle-google-hybrid',
    ]);

    expect(styleOptionsBlock).toMatch(
      /const supportsGoogleTransit = isGoogleMapsStyleId\(\s*option\.id,?\s*\);/,
    );
    expect(styleOptionsBlock).toMatch(
      /hasCardActions\s*\?\s*'map-style-option-trigger'\s*:\s*`map-style-option\$\{selected \? ' is-selected' : ''\}`/,
    );
    expect(styleOptionsBlock).toMatch(
      /if\s*\(!hasCardActions\)\s*\{\s*return styleButton;\s*\}/,
    );

    // El bloque posterior a `if (!hasCardActions)` envuelve styleButton + botones hermanos switch dentro de .map-style-option-card
    const googleCardBranch =
      styleOptionsBlock.split('if (!hasCardActions)')[1] ?? '';
    expect(googleCardBranch).toContain(
      "className={`map-style-option-card${selected ? ' is-selected' : ''}`}",
    );
    expect(googleCardBranch).toContain('{styleButton}');
    expect(googleCardBranch).toContain(
      'id={`map-google-transit-toggle-${option.id}`}',
    );
    expect(googleCardBranch).toContain('role="switch"');
    expect(googleCardBranch).toContain('aria-checked={showGoogleTransit}');
    expect(googleCardBranch).toContain(
      'aria-label={`Líneas de Metro y Renfe Cercanías en ${option.label}`}',
    );
    expect(googleCardBranch).toContain(
      "className={`map-style-transit-btn${showGoogleTransit ? ' is-active' : ''}`}",
    );
    expect(googleCardBranch).toContain('event.stopPropagation();');
    expect(googleCardBranch).toContain('onToggleShowGoogleTransit?.();');
    expect(googleCardBranch).toContain('<TrainFront');
    // Verifica que styleButton no contiene ningún botón de transporte anidado
    const styleButtonDef =
      styleOptionsBlock.split('if (!hasCardActions)')[0] ?? '';
    expect(styleButtonDef).not.toContain('map-google-transit-toggle-');
    expect(styleButtonDef).not.toContain('TrainFront');

    // 5. Reglas CSS en src/styles/map.css (contraste WCAG AA y área táctil >= 24px / 26px en táctil)
    expect(mapCssSource).toMatch(
      /\.map-style-popover\s*\{[^}]*left:\s*0;[^}]*right:\s*0;[^}]*width:\s*100%;[^}]*max-width:\s*100%;[^}]*pointer-events:\s*auto;/s,
    );
    expect(mapCssSource).toMatch(
      /\.map-dual-layer-row\s+\.map-clustering-segmented\s*\{[^}]*grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\);/s,
    );
    expect(mapCssSource).toMatch(
      /\.map-dual-layer-row\s+\.map-micros-segmented,\s*\.map-dual-layer-row\s+\.map-carteles-5g-segmented\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/s,
    );
    expect(mapCssSource).toMatch(
      /\.map-style-option-card\s*\{[^}]*display:\s*flex;[^}]*align-items:\s*center;/s,
    );
    expect(mapCssSource).toMatch(
      /\.map-style-option-card\.is-selected\s*\{[^}]*background:\s*var\(--map-accent-soft\);[^}]*border-color:\s*var\(--map-accent-border\);/s,
    );
    expect(mapCssSource).toMatch(
      /\.map-style-option-trigger\s*\{[^}]*flex:\s*1;[^}]*min-width:\s*0;[^}]*display:\s*flex;[^}]*align-items:\s*center;/s,
    );
    expect(mapCssSource).toMatch(
      /\.map-style-transit-btn\s*\{[^}]*width:\s*24px;[^}]*height:\s*24px;[^}]*flex-shrink:\s*0;[^}]*display:\s*inline-flex;/s,
    );
    expect(mapCssSource).toMatch(
      /\.map-style-transit-btn\.is-active\s*\{[^}]*background:\s*var\(--map-accent\);[^}]*color:\s*#ffffff;/s,
    );
    expect(mapCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.antenas-map-root\s+\.map-style-transit-btn\.is-active\s*\{[^}]*background:\s*var\(--map-accent\);[^}]*color:\s*#082f49;/s,
    );
    expect(mapCssSource).toContain(
      '.map-style-option-card.is-selected .map-style-swatch',
    );
    expect(mapCssSource).toContain(
      '.map-style-option-trigger .map-style-option-title',
    );
  });
});

describe('Mapa — FilterPanel: fila compacta "Exclusivamente" + Reset permanente + X roja y Ámbito Territorial en paralelo marrón clarito', () => {
  it('elimina la descripción de "Exclusivamente", coloca Reset permanente y X roja en la misma fila (quitándolos de arriba) y usa selects territoriales en paralelo marrón clarito', async () => {
    const sample = createSampleCustomDataset();
    sample.antenas[0] = { ...sample.antenas[0], bandas: ['1800 MHz', '3500 MHz'] };
    const derived = buildDerivedAntenasStructures(sample);

    const renderPanel = (hasActiveFilters: boolean, exclusiveBands: boolean) =>
      renderToStaticMarkup(
        createElement(FilterPanel, {
          derived,
          filteredAntenas: derived.dataset.antenas,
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
          selectedBands: hasActiveFilters ? ['B3'] : [],
          onToggleBand: () => {},
          onClearBands: () => {},
          exclusiveBands,
          onExclusiveBandsChange: () => {},
          activeOperators: [...OPERATOR_ORDER],
          onToggleOperator: () => {},
          onSelectAllOperators: () => {},
          onClearAllOperators: () => {},
          hasActiveFilters,
          onResetFilters: () => {},
          onFlyTo: () => {},
        }),
      );

    // 1. Sin filtros activos: Reset sigue visible de forma permanente y la X roja está en .bands-actions-row
    const idleHtml = renderPanel(false, false);
    const headerPart = idleHtml.split('<div class="sidebar-scroll">')[0] ?? '';
    const searchSection =
      idleHtml.split('<div class="sidebar-scroll">')[1]?.split('</section>')[0] ?? '';
    const bandsActionsPart = idleHtml.split('class="bands-actions-row"')[1] ?? '';

    expect(headerPart).not.toContain('id="sidebar-collapse-btn"');
    expect(searchSection).toContain('id="map-search-input"');
    expect(searchSection).not.toContain('id="map-reset-filters-btn"');
    expect(searchSection).not.toContain('Restablecer');

    expect(bandsActionsPart).toContain('id="filter-bands-exclusive-checkbox"');
    expect(bandsActionsPart).toContain('>U<');
    expect(bandsActionsPart).not.toContain('Por defecto:');
    expect(bandsActionsPart).not.toContain('bands-exclusive-hint');
    expect(bandsActionsPart).toContain('id="map-reset-filters-btn"');
    expect(bandsActionsPart).toContain('aria-label="Restablecer filtros"');
    expect(bandsActionsPart).toContain('lucide-rotate-ccw');
    expect(bandsActionsPart).not.toContain('>Reset<');
    expect(bandsActionsPart).toContain('id="sidebar-collapse-btn"');
    expect(bandsActionsPart).toContain('class="filter-close-btn"');
    expect(bandsActionsPart).toContain('lucide-x');

    // 2. Con filtros activos: NO aparece ningún botón Reset arriba en búsqueda; solo el único permanente en la fila de Exclusivamente
    const activeHtml = renderPanel(true, true);
    const activeSearchSection =
      activeHtml.split('<div class="sidebar-scroll">')[1]?.split('</section>')[0] ?? '';
    expect(activeSearchSection).toContain('id="map-search-input"');
    expect(activeSearchSection).not.toContain('id="map-reset-filters-btn"');
    expect(activeSearchSection).not.toContain('Restablecer');
    expect(activeHtml.match(/id="map-reset-filters-btn"/g)).toHaveLength(1);
    expect(activeHtml.match(/id="sidebar-collapse-btn"/g)).toHaveLength(1);
    expect(activeHtml).toContain('filter-reset-btn has-active-filters');
    expect(activeHtml).not.toContain('Por defecto:');

    // 3. Botón unificado de Región con clase marrón clarito dentro de la columna izquierda de .territorial-selects-stack
    expect(idleHtml).toContain('class="territorial-selects-stack"');
    expect(idleHtml).toContain(
      'id="map-region-filter-btn" class="select-control territorial-select-control region-filter-trigger"',
    );
    expect(idleHtml).toContain('<span class="region-filter-trigger-text">Todas</span>');
    expect(idleHtml).not.toContain('id="map-ccaa-select"');
    expect(idleHtml).not.toContain('id="map-province-select"');

    // 4. Reglas CSS: grid en paralelo de 2 columnas, fondo marrón clarito y botón X en color rojo
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const indexCssSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );
    expect(indexCssSource).toMatch(
      /\.territorial-selects-stack\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/s,
    );
    expect(indexCssSource).toMatch(
      /\.territorial-select-control\s*\{[^}]*background-color:\s*#e8d5c0;/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\][^{]*\.territorial-select-control\s*\{[^}]*background-color:\s*#4a3a2d;/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-close-btn\s*\{[^}]*color:\s*#dc2626;/s,
    );
    expect(indexCssSource).toMatch(
      /\.bands-actions-row\s*\{[^}]*display:\s*flex;/s,
    );
  });
});

describe('Eliminación de Datos y Estadísticas y botón X rojo abajo en menú de Secciones', () => {
  it('elimina la sección Datos y Estadísticas de la app y coloca la X roja en la parte inferior del menú de Secciones igual que en Filtros', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['antenas-dataset'], createSampleCustomDataset());
    queryClient.setQueryData(['novedades-dataset'], {
      updatedAt: '2026-11-16T06:00:00Z',
      scanId: 'scan-2026-11-16',
      previousScanAt: '2026-11-15T06:00:00Z',
      total: 0,
      antenasNuevas: 0,
      frecuenciasNuevas: 0,
      novedades: [],
    });
    queryClient.setQueryData(['scan-status'], null);

    const root = createRootRoute({
      component: RootLayout,
      notFoundComponent: NotFoundView,
    });
    const mapRoute = createRoute({
      getParentRoute: () => root,
      path: '/',
      component: MapaView,
    });
    const testRouter = createRouter({
      routeTree: root.addChildren([mapRoute]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
    await testRouter.load();

    const fullHtml = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          WorkspaceProvider,
          null,
          createElement(RouterProvider, { router: testRouter }),
        ),
      ),
    );

    const drawerStart = fullHtml.indexOf('id="sections-drawer"');
    expect(drawerStart).toBeGreaterThan(-1);
    const drawerEnd = fullHtml.indexOf('</aside>', drawerStart);
    expect(drawerEnd).toBeGreaterThan(drawerStart);
    const drawerHtml = fullHtml.slice(drawerStart, drawerEnd);

    // 1. La sección "Datos y Estadísticas" ya no existe en el menú de Secciones
    expect(drawerHtml).not.toContain('id="nav-tab-estadisticas"');
    expect(drawerHtml).not.toContain('Datos y Estadísticas');
    expect(drawerHtml).not.toContain('/estadisticas');
    expect(drawerHtml).toContain('id="nav-tab-mapa"');
    expect(drawerHtml).toContain('id="nav-tab-novedades"');
    expect(drawerHtml).toContain('id="nav-tab-eliminaciones"');
    expect(drawerHtml).toContain('id="nav-tab-grandes-subvenciones"');
    expect(drawerHtml).not.toContain('id="nav-grandes-subvenciones-submenu"');
    expect(drawerHtml).not.toContain('id="nav-tab-unico-5g"');

    // Estado del censo oficial sin abreviatura ("estaciones registradas" en lugar de "est. registradas")
    expect(drawerHtml).toContain('estaciones registradas');
    expect(drawerHtml).not.toContain('est. registradas');

    // 2. El botón X de cierre ya no está arriba en .sidebar-header sino justo debajo del estado del censo oficial (.sections-close-row) con clase .filter-close-btn (roja)
    const drawerHeaderPart = drawerHtml.split('<div class="sidebar-scroll">')[0] ?? '';
    const censusBadgePos = drawerHtml.indexOf('sections-dataset-badge');
    const closeRowStart = drawerHtml.indexOf('class="sections-close-row"');
    expect(drawerHeaderPart).not.toContain('id="sections-drawer-close-btn"');
    expect(censusBadgePos).toBeGreaterThan(-1);
    expect(closeRowStart).toBeGreaterThan(censusBadgePos);

    const closeRowPart = drawerHtml.slice(closeRowStart);
    expect(closeRowPart).toContain('id="sections-drawer-close-btn"');
    expect(closeRowPart).toContain('class="filter-close-btn"');
    expect(closeRowPart).toContain('aria-label="Cerrar menú de secciones"');
    expect(closeRowPart).toContain('lucide-x');
    expect(closeRowPart).toContain('stroke-width="2.25"');
    expect(drawerHtml.match(/id="sections-drawer-close-btn"/g)).toHaveLength(1);

    // 3. Verificación en código fuente: sin EstadisticasView.tsx, sin ruta /estadisticas y sin restos CSS obsoletos
    const fsSpecifier = 'node:fs';
    const { existsSync, readFileSync } = (await import(
      /* @vite-ignore */ fsSpecifier
    )) as {
      existsSync: (path: URL) => boolean;
      readFileSync: (path: URL, encoding: string) => string;
    };

    expect(
      existsSync(new URL('../views/EstadisticasView.tsx', import.meta.url)),
    ).toBe(false);

    const routerSource = readFileSync(
      new URL('../router.tsx', import.meta.url),
      'utf-8',
    );
    expect(routerSource).not.toContain('/estadisticas');
    expect(routerSource).not.toContain('EstadisticasView');

    const manifestSource = readFileSync(
      new URL('../../public/manifest.webmanifest', import.meta.url),
      'utf-8',
    );
    expect(manifestSource).not.toContain('/estadisticas');
    expect(manifestSource).not.toContain('Datos y Estadísticas');

    const indexCssSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );
    expect(indexCssSource).not.toContain('.estadisticas-blank-page');
    expect(indexCssSource).not.toContain('.operator-bars-list');
    expect(indexCssSource).not.toContain('.spectrum-bands-list');
    expect(indexCssSource).not.toContain('.province-table-wrap');
    expect(indexCssSource).not.toContain('.clean-table');
    expect(indexCssSource).not.toContain('.stacked-bar');
    expect(indexCssSource).not.toContain('.two-col-editorial');
    expect(indexCssSource).toMatch(
      /\.sections-close-row\s*\{[^}]*margin-top:\s*10px;[^}]*display:\s*grid;[^}]*grid-template-columns:\s*1fr\s+auto\s+1fr;/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-close-btn\s*\{[^}]*color:\s*#dc2626;/s,
    );
  });
});

describe('Mapa — FilterPanel: cabecera rediseñada (Opción A) sin Exportar ni "Control Cartográfico" con tarjeta protagonista ampliada', () => {
  it('elimina Exportar y "Control Cartográfico", agranda la tarjeta casi hasta los bordes y aplica número filtrado morado, totales en negrita y barra verde', async () => {
    const sample = createSampleCustomDataset();
    const derived = buildDerivedAntenasStructures(sample);
    const totalCount = derived.dataset.total;
    const totalFormatted = totalCount.toLocaleString('es-ES');

    const renderHeaderPanel = (opts: {
      derivedArg: ReturnType<typeof buildDerivedAntenasStructures> | null;
      filteredAntenas: typeof derived.dataset.antenas;
      hasActiveFilters: boolean;
    }) =>
      renderToStaticMarkup(
        createElement(FilterPanel, {
          derived: opts.derivedArg,
          filteredAntenas: opts.filteredAntenas,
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
          activeOperators: [...OPERATOR_ORDER],
          onToggleOperator: () => {},
          onSelectAllOperators: () => {},
          onClearAllOperators: () => {},
          hasActiveFilters: opts.hasActiveFilters,
          onResetFilters: () => {},
          onFlyTo: () => {},
        }),
      );

    // 1. Estado completo sin filtros: sin Exportar ni "Control Cartográfico", tarjeta protagonista con totales en <strong>
    const fullHtml = renderHeaderPanel({
      derivedArg: derived,
      filteredAntenas: derived.dataset.antenas,
      hasActiveFilters: false,
    });
    const fullHeader = fullHtml.split('<div class="sidebar-scroll">')[0] ?? '';

    expect(fullHtml).not.toContain('Exportar');
    expect(fullHtml).not.toContain('map-sidebar-export');
    expect(fullHtml).not.toContain('export-menu-wrap');
    expect(fullHtml).not.toContain('Control Cartográfico');

    expect(fullHeader).toContain('sidebar-header filter-sidebar-header');
    expect(fullHeader).toContain('id="map-filter-antennas-summary"');
    expect(fullHeader).toContain('role="status"');
    expect(fullHeader).toContain('Mostrando');
    expect(fullHeader).toContain(
      `class="filter-count-current mono">${totalFormatted}</strong>`,
    );
    expect(fullHeader).toContain('>antenas</span>');
    expect(fullHeader).toContain('>de</span>');
    expect(fullHeader).toContain(
      `class="filter-count-total mono">${totalFormatted}</strong>`,
    );
    expect(fullHeader).toContain('>100%</span>');
    expect(fullHeader).toContain('width:100%');
    expect(fullHeader).not.toContain('is-filtered');
    expect(fullHeader).not.toContain('is-empty');

    // 2. Estado filtrado con 1 antena: singular "antena", clase is-filtered y porcentaje exacto
    const singleHtml = renderHeaderPanel({
      derivedArg: derived,
      filteredAntenas: derived.dataset.antenas.slice(0, 1),
      hasActiveFilters: true,
    });
    const singleHeader = singleHtml.split('<div class="sidebar-scroll">')[0] ?? '';

    expect(singleHeader).toContain('filter-count-showcase is-filtered');
    expect(singleHeader).toContain('class="filter-count-current mono">1</strong>');
    expect(singleHeader).toContain('>antena</span>');
    expect(singleHeader).toContain(
      `class="filter-count-total mono">${totalFormatted}</strong>`,
    );
    expect(singleHeader).not.toContain('100%');
    expect(singleHeader).not.toContain('Exportar');
    expect(singleHeader).not.toContain('Control Cartográfico');

    // 3. Estado sin resultados (0 antenas): clase is-empty, "0%", barra al 0%
    const emptyHtml = renderHeaderPanel({
      derivedArg: derived,
      filteredAntenas: [],
      hasActiveFilters: true,
    });
    const emptyHeader = emptyHtml.split('<div class="sidebar-scroll">')[0] ?? '';

    expect(emptyHeader).toContain('filter-count-showcase is-empty');
    expect(emptyHeader).toContain('class="filter-count-current mono">0</strong>');
    expect(emptyHeader).toContain('>antenas</span>');
    expect(emptyHeader).toContain('>0%</span>');
    expect(emptyHeader).toContain('width:0%');

    // 4. Estado de carga inicial (derived === null): guion "—" sin NaN y barra en 0%
    const loadingHtml = renderHeaderPanel({
      derivedArg: null,
      filteredAntenas: [],
      hasActiveFilters: false,
    });
    const loadingHeader = loadingHtml.split('<div class="sidebar-scroll">')[0] ?? '';

    expect(loadingHeader).toContain('>—</span>');
    expect(loadingHeader).not.toContain('NaN');
    expect(loadingHeader).toContain('width:0%');

    // 5. Subconjunto ínfimo (< 0,1%) sobre un total sintético grande
    const largeDerived = {
      ...derived,
      dataset: {
        ...derived.dataset,
        total: 61370,
      },
    };
    const tinySubsetHeader =
      renderHeaderPanel({
        derivedArg: largeDerived,
        filteredAntenas: derived.dataset.antenas.slice(0, 1),
        hasActiveFilters: true,
      }).split('<div class="sidebar-scroll">')[0] ?? '';
    expect(tinySubsetHeader).toContain('&lt; 0,1%');
    expect(tinySubsetHeader).toContain('width:2%');
    expect(tinySubsetHeader).toContain(
      'class="filter-count-total mono">61.370</strong>',
    );

    // 6. Verificación de archivos fuente y CSS: sin ExportMenu ni Control Cartográfico, tarjeta casi a bordes, morado, negrita y barra verde
    const fsSpecifier = 'node:fs';
    const { existsSync, readFileSync } = (await import(
      /* @vite-ignore */ fsSpecifier
    )) as {
      existsSync: (path: URL) => boolean;
      readFileSync: (path: URL, encoding: string) => string;
    };
    expect(
      existsSync(new URL('../components/ui/ExportMenu.tsx', import.meta.url)),
    ).toBe(false);

    const filterPanelSource = readFileSync(
      new URL('../components/ui/FilterPanel.tsx', import.meta.url),
      'utf-8',
    );
    expect(filterPanelSource).not.toContain('ExportMenu');
    expect(filterPanelSource).not.toContain('map-sidebar-export');
    expect(filterPanelSource).not.toContain('Control Cartográfico');

    const indexCssSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );
    expect(indexCssSource).toMatch(
      /\.sidebar-header\.filter-sidebar-header\s*\{[^}]*padding:\s*6px\s+6px\s+6px;[^}]*border-bottom:\s*none;/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-count-showcase\s*\{[^}]*padding:\s*14px\s+15px\s+15px;[^}]*border:\s*2px\s+solid\s+#000000;/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-count-current\s*\{[^}]*font-size:\s*34px;[^}]*color:\s*#7c3aed;/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.filter-count-current\s*\{[^}]*color:\s*#c084fc;/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-count-total\s*\{[^}]*font-size:\s*16px;[^}]*font-weight:\s*700;/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-count-meter-fill\s*\{[^}]*#16a34a[^}]*#22c55e/s,
    );
    expect(indexCssSource).not.toContain('.export-menu-wrap');
    expect(indexCssSource).not.toContain('.sections-drawer .sidebar-header');
    expect(indexCssSource).toContain('.sections-drawer .sidebar-scroll');
  });
});

describe('Mapa — Buscador específico por código de antena en la misma fila + desplazamiento y resaltado de 10 segundos sin ocultar las demás', () => {
  it('normaliza y busca antenas por código exacto, códigos compartidos entre operadoras, mergedGids, prefijos y subcadenas sin alterar el filtro general', () => {
    expect(normalizeAntennaCodeInput('  #galr0453b  ')).toBe('GALR0453B');
    expect(normalizeAntennaCodeInput('##3600449')).toBe('3600449');
    expect(normalizeAntennaCodeInput('   ')).toBe('');

    const base = createSampleCustomDataset();
    const dataset: AntenasDataset = {
      ...base,
      total: 5,
      antenas: [
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 1500042',
          gid: '1500042',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 43.3042,
          lon: -8.5081,
          dir: 'AV. ARTEIXO 10',
          mun: 'ARTEIXO',
          prov: 'A CORUÑA',
          bandas: ['800 MHz', '1800 MHz'],
        },
        {
          id: 'DIGI SPAIN TELECOM, S.L.U. - 1500042',
          gid: '1500042',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          lat: 43.30422,
          lon: -8.50812,
          dir: 'AV. ARTEIXO 10',
          mun: 'ARTEIXO',
          prov: 'A CORUÑA',
          bandas: ['1800 MHz', '3500 MHz'],
        },
        {
          id: 'ORANGE ESPAGNE, S.A.U. - GALR0453B',
          gid: 'GALR0453B',
          mergedGids: ['GALR0453B', 'GALR0453A'],
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 43.2265,
          lon: -8.2889,
          dir: 'CTRA. ABEGONDO KM 2',
          mun: 'ABEGONDO',
          prov: 'A CORUÑA',
          bandas: ['700 MHz', '3500 MHz'],
        },
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - 1500999',
          gid: '1500999',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 43.3623,
          lon: -8.4115,
          dir: 'C/ REAL 5',
          mun: 'A CORUÑA',
          prov: 'A CORUÑA',
        },
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2804531',
          gid: '2804531',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 40.4168,
          lon: -3.7038,
          dir: 'PUERTA DEL SOL 1',
          mun: 'MADRID',
          prov: 'MADRID',
        },
      ],
    };

    const derived = buildDerivedAntenasStructures(dataset);

    // 1. Código compartido exacto devuelve ambos operadores ordenados canónicamente (Movistar -> DIGI)
    const sharedMatches = findAntennasByCode(derived, '#1500042');
    expect(sharedMatches).toHaveLength(2);
    expect(sharedMatches[0]).toMatchObject({
      matchedCode: '1500042',
      matchType: 'exact',
      isMergedCode: false,
    });
    expect(sharedMatches[0].antenna.op).toBe('movistar');
    expect(sharedMatches[1].antenna.op).toBe('digi');

    // 2. preferredIds prioriza la operadora visible en el mapa cuando comparten código
    const preferredDigi = findAntennasByCode(derived, '1500042', {
      preferredIds: new Set(['DIGI SPAIN TELECOM, S.L.U. - 1500042']),
    });
    expect(preferredDigi[0].antenna.op).toBe('digi');
    expect(preferredDigi[1].antenna.op).toBe('movistar');

    // 3. Código absorbido en mergedGids y case-insensitive
    const mergedMatches = findAntennasByCode(derived, 'galr0453a');
    expect(mergedMatches).toHaveLength(1);
    expect(mergedMatches[0]).toMatchObject({
      matchedCode: 'GALR0453A',
      matchType: 'exact',
      isMergedCode: true,
    });
    expect(mergedMatches[0].antenna.gid).toBe('GALR0453B');

    // 4. Prefijo priorizado frente a subcadena (y subcadena habilitada desde >= 3 caracteres)
    const prefixMatches = findAntennasByCode(derived, '1500');
    expect(prefixMatches.map((m) => m.antenna.gid)).toEqual([
      '1500042',
      '1500042',
      '1500999',
    ]);
    expect(prefixMatches.every((m) => m.matchType === 'prefix')).toBe(true);

    const substringMatches = findAntennasByCode(derived, '0453');
    expect(substringMatches.map((m) => m.antenna.gid)).toEqual([
      '2804531',
      'GALR0453B',
    ]);
    expect(substringMatches.every((m) => m.matchType === 'contains')).toBe(true);

    // 5. Pegar el id oficial completo también localiza la antena exacta
    const byFullId = findAntennasByCode(
      derived,
      'ORANGE ESPAGNE, S.A.U. - GALR0453B',
    );
    expect(byFullId).toHaveLength(1);
    expect(byFullId[0].antenna.gid).toBe('GALR0453B');

    // 6. Buscar por código NO altera filterAntenas: todas las demás antenas siguen visibles
    const allVisible = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
    });
    expect(allVisible).toHaveLength(5);
  });

  it('construye el GeoJSON y los fotogramas del resaltado de 10 segundos con alineación a torres compartidas y soporte reduced-motion', () => {
    expect(CODE_HIGHLIGHT_DURATION_MS).toBe(10_000);

    const sample = createSampleCustomDataset();
    const targetAnt = sample.antenas[0];
    const target: HighlightedAntennaTarget = {
      antenna: targetAnt,
      matchedCode: targetAnt.gid,
      token: 'hl-1',
      startedAt: 100_000,
      expiresAt: 110_000,
    };

    expect(buildCodeHighlightGeoJson(null).features).toHaveLength(0);

    const directGeo = buildCodeHighlightGeoJson(target);
    expect(directGeo.features).toHaveLength(1);
    expect(directGeo.features[0].geometry.coordinates).toEqual([
      targetAnt.lon,
      targetAnt.lat,
    ]);
    expect(directGeo.features[0].properties.label).toBe(`#${targetAnt.gid}`);

    // Cuando pertenece a un emplazamiento compartido (< 18 m), alinea el resaltado al centroide del icono
    const sharedGeo = buildCodeHighlightGeoJson(target, {
      lat: 40.5,
      lon: -3.6,
    });
    expect(sharedGeo.features[0].geometry.coordinates).toEqual([-3.6, 40.5]);

    const startFrame = computeCodeHighlightAnimationFrame(
      0,
      CODE_HIGHLIGHT_DURATION_MS,
      false,
    );
    expect(startFrame.fade).toBe(1);
    expect(startFrame.labelOpacity).toBe(1);
    expect(startFrame.pulse1StrokeOpacity).toBeGreaterThan(0.8);

    const midFrame = computeCodeHighlightAnimationFrame(
      5_000,
      CODE_HIGHLIGHT_DURATION_MS,
      false,
    );
    expect(midFrame.fade).toBe(1);
    expect(midFrame.pulse1Radius).toBeGreaterThan(15);

    const fadeFrame = computeCodeHighlightAnimationFrame(
      9_500,
      CODE_HIGHLIGHT_DURATION_MS,
      false,
    );
    expect(fadeFrame.fade).toBeCloseTo(0.5, 4);
    expect(fadeFrame.labelOpacity).toBeCloseTo(0.5, 4);

    const endFrame = computeCodeHighlightAnimationFrame(
      10_000,
      CODE_HIGHLIGHT_DURATION_MS,
      false,
    );
    expect(endFrame.fade).toBe(0);
    expect(endFrame.labelOpacity).toBe(0);
    expect(endFrame.ringStrokeOpacity).toBe(0);

    const reducedFrameA = computeCodeHighlightAnimationFrame(
      1_200,
      CODE_HIGHLIGHT_DURATION_MS,
      true,
    );
    const reducedFrameB = computeCodeHighlightAnimationFrame(
      4_700,
      CODE_HIGHLIGHT_DURATION_MS,
      true,
    );
    expect(reducedFrameA.pulse1Radius).toBe(reducedFrameB.pulse1Radius);
    expect(reducedFrameA.pulse2StrokeOpacity).toBe(0);
  });

  it('renderiza ambos buscadores en la misma fila en FilterPanel, muestra el banner de 10 s y conecta MapaView, AntenasMap e index.css', async () => {
    const sample = createSampleCustomDataset();
    const derived = buildDerivedAntenasStructures(sample);
    const ant = derived.dataset.antenas[0];
    const activeHighlight: HighlightedAntennaTarget = {
      antenna: ant,
      matchedCode: ant.gid,
      token: 'tok-10s',
      startedAt: 1_000,
      expiresAt: 1_000 + CODE_HIGHLIGHT_DURATION_MS,
    };

    const html = renderToStaticMarkup(
      createElement(FilterPanel, {
        derived,
        filteredAntenas: derived.dataset.antenas,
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
        activeOperators: [...OPERATOR_ORDER],
        onToggleOperator: () => {},
        onSelectAllOperators: () => {},
        onClearAllOperators: () => {},
        hasActiveFilters: false,
        onResetFilters: () => {},
        onFlyTo: () => {},
        onLocateAntennaByCode: () => {},
        highlightedAntenna: activeHighlight,
        onClearHighlightedAntenna: () => {},
      }),
    );

    // 1. Misma fila (.search-inputs-row): buscador general a la izquierda y buscador por código a la derecha
    expect(html).toContain('class="search-inputs-row"');
    const rowSlice = html.split('class="search-inputs-row"')[1]?.split('</section>')[0] ?? '';
    const generalIdx = rowSlice.indexOf('id="map-search-input"');
    const codeIdx = rowSlice.indexOf('id="map-code-search-input"');
    const submitIdx = rowSlice.indexOf('id="map-code-search-submit-btn"');
    expect(generalIdx).toBeGreaterThan(-1);
    expect(codeIdx).toBeGreaterThan(generalIdx);
    expect(submitIdx).toBeGreaterThan(codeIdx);
    expect(rowSlice).toContain('>Buscador general<');
    expect(rowSlice).toContain('>Código antena<');

    // 2. Banner de resaltado temporal de 10 s con código, cuenta atrás y botón de cierre
    expect(html).toContain('id="map-code-highlight-banner"');
    expect(html).toContain(`#${ant.gid}`);
    expect(html).toContain('>10 s<');
    expect(html).toContain('id="map-code-highlight-dismiss-btn"');

    // 3. Verificación de código fuente en MapaView, AntenasMap y CSS
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const mapaViewSource = readFileSync(
      new URL('../views/MapaView.tsx', import.meta.url),
      'utf-8',
    );
    const indexCssSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );

    expect(mapaViewSource).toContain('CODE_HIGHLIGHT_DURATION_MS');
    expect(mapaViewSource).toContain('handleLocateAntennaByCode');
    expect(mapaViewSource).toContain('triggerFlyTo(antenna.lat, antenna.lon, 16)');
    expect(mapaViewSource).toContain('onLocateAntennaByCode={handleLocateAntennaByCode}');
    expect(mapaViewSource).toContain('highlightedAntenna={highlightedAntenna}');

    expect(antenasMapRawSource).toContain("const CODE_HIGHLIGHT_SOURCE_ID = 'code-highlight-source';");
    expect(antenasMapRawSource).toContain("const LAYER_CODE_HIGHLIGHT_PULSE = 'antenas-code-highlight-pulse';");
    expect(antenasMapRawSource).toContain('LAYER_CODE_HIGHLIGHT_PULSE_SECONDARY');
    expect(antenasMapRawSource).not.toContain('LAYER_CODE_HIGHLIGHT_RING_CASING');
    expect(antenasMapRawSource).not.toContain('LAYER_CODE_HIGHLIGHT_RING');
    expect(antenasMapRawSource).toContain('LAYER_CODE_HIGHLIGHT_LABEL');
    expect(
      antenasMapRawSource.indexOf('id: LAYER_SELECTED_RING,'),
    ).toBeLessThan(antenasMapRawSource.indexOf('id: LAYER_CODE_HIGHLIGHT_PULSE,'));
    expect(antenasMapRawSource).toContain('requestAnimationFrame');

    expect(indexCssSource).toMatch(
      /\.search-inputs-row\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);[^}]*gap:\s*8px;/s,
    );
    expect(indexCssSource).toContain('.search-code-input');
    expect(indexCssSource).toContain('.code-highlight-banner');
  });
});

describe('Mapa — Eliminación de tarjetas flotantes en antenas conservando popups de coordenadas oficiales UNICO 5G', () => {
  it('elimina el popup flotante en hover sobre antenas y mantiene intactos el clic en antenas y los popups de coordenadas oficiales UNICO 5G', () => {
    // 1. Sin tarjetas flotantes en antenas (ni buildPopupHtml ni texto "Clic para inspeccionar ficha técnica")
    expect(antenasMapRawSource).not.toContain('function buildPopupHtml');
    expect(antenasMapRawSource).not.toContain('buildPopupHtml(');
    expect(antenasMapRawSource).not.toContain(
      'Clic para inspeccionar ficha técnica',
    );
    expect(antenasMapRawSource).not.toContain(
      'Clic para inspeccionar operadores integrados',
    );

    // 2. Se mantienen intactas la selección por clic en antenas y los popups de coordenadas oficiales UNICO 5G y 5G Redes Muy Rurales,
    // usando exactamente la misma tarjeta interactiva tanto al pasar el ratón encima (hover) como al hacer clic
    expect(antenasMapRawSource).toContain('onSelectAntennaRef.current(resolvedStation)');
    expect(antenasMapRawSource).toContain('openPinnedCoordPopup(coordGroup, fallbackStation)');
    expect(antenasMapRawSource).toContain('openPinnedCoordPopup(coordGroup, fallbackStation, {');
    expect(antenasMapRawSource).toContain('pinned: false,');
    expect(antenasMapRawSource).toContain('buildUnicoProjectsPopupHtml(group.projects, {');
    expect(antenasMapRawSource).toContain('buildRmrProjectsPopupHtml(group.projects, {');
    expect(antenasMapRawSource).toContain('interactive: true,');
    expect(antenasMapRawSource).not.toContain('interactive: false');
    expect(antenasMapRawSource).toContain('antenas-map-popup-interactive');
  });
});

describe('Mapa — Tamaño uniforme en los 4 botones inferiores derechos (GPS, Medir, Mostrar bandas y Capa cartográfica)', () => {
  it('iguala el ancho y alto de los 4 controles de .map-tools-cluster al de Mostrar bandas tanto en escritorio como en modo compacto/móvil', async () => {
    const overlaysHtml = renderToStaticMarkup(
      createElement(MapOverlays, {
        styleId: 'google-standard',
        onStyleChange: () => {},
        onFlyToRegion: () => {},
        measurePoints: [],
        onMeasurePointsChange: () => {},
        measureModeActive: false,
        onToggleMeasureMode: () => {},
        lock3dPitch: true,
        onToggleLock3dPitch: () => {},
        clusteringLevel: 'max',
        onClusteringLevelChange: () => {},
        showBandsOnMap: false,
        onToggleShowBandsOnMap: () => {},
      }),
    );

    expect(overlaysHtml).toContain('id="map-locate-gps-btn"');
    expect(overlaysHtml).toContain('class="map-tool-btn map-locate-btn"');
    expect(overlaysHtml).toContain('id="map-toggle-radar-btn"');
    expect(overlaysHtml).toContain('id="map-toggle-bands-btn"');
    expect(overlaysHtml).toContain('id="map-style-switcher-btn"');

    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const mapCssSource = readFileSync(
      new URL('../styles/map.css', import.meta.url),
      'utf-8',
    );

    const indexCssSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );

    // 1. Contenedor .map-tools-cluster en grid de columnas idénticas en escritorio y botones centrados al 100% de su celda
    expect(mapCssSource).toMatch(
      /\.map-tools-cluster\s*\{[\s\S]*?display:\s*grid;[\s\S]*?grid-auto-flow:\s*column;[\s\S]*?grid-auto-columns:\s*minmax\(0,\s*1fr\);/,
    );
    expect(mapCssSource).toMatch(
      /\.map-tool-btn\s*\{[\s\S]*?justify-content:\s*center;[\s\S]*?width:\s*100%;[\s\S]*?height:\s*32px;/,
    );
    expect(mapCssSource).toMatch(
      /\.map-style-switcher-wrap\s*\{[\s\S]*?position:\s*relative;[\s\S]*?width:\s*100%;[\s\S]*?min-width:\s*0;/,
    );

    // 2. El estado activo no altera font-weight para evitar saltos de ancho entre los 4 botones
    const activeRuleMatch = mapCssSource.match(/\.map-tool-btn\.is-active\s*\{[^}]*\}/);
    expect(activeRuleMatch).not.toBeNull();
    expect(activeRuleMatch?.[0]).not.toContain('font-weight');

    // 3. En los breakpoints de solo icono (móvil y compacto), el botón de ubicación (.map-locate-btn)
    // conserva exactamente su ancho original (34 / 35 / 32 / 30 px) y los otros 3 crecen un 20%
    // (40.8 / 42 / 38.4 / 36 px) con grid-auto-columns: auto para que cada uno mantenga su ancho real
    expect(mapCssSource).toMatch(
      /@container\s+map-canvas\s*\(max-width:\s*620px\)\s*\{\s*\.map-tools-cluster\s*\{\s*grid-auto-columns:\s*auto;\s*\}[\s\S]*?\.map-tool-btn,\s*\.map-tool-btn\.map-style-switcher-btn\s*\{\s*padding:\s*0\s+11\.9px;[\s\S]*?\.map-tool-btn\.map-locate-btn\s*\{\s*padding:\s*0\s+8\.5px;/,
    );
    expect(mapCssSource).toMatch(
      /@media\s*\(max-width:\s*680px\)\s*\{\s*\.map-tools-cluster\s*\{\s*grid-auto-columns:\s*auto;\s*\}[\s\S]*?\.map-tool-btn,\s*\.map-tool-btn\.map-style-switcher-btn\s*\{\s*padding:\s*0\s+12\.5px;[\s\S]*?\.map-tool-btn\.map-locate-btn\s*\{\s*padding:\s*0\s+9px;/,
    );
    expect(mapCssSource).toMatch(
      /@media\s*\(max-width:\s*480px\)\s*\{\s*\.map-tools-cluster\s*\{\s*gap:\s*4px;\s*\}\s*\.map-tool-btn,\s*\.map-tool-btn\.map-style-switcher-btn\s*\{\s*padding:\s*0\s+10\.7px;\s*\}\s*\.map-tool-btn\.map-locate-btn\s*\{\s*padding:\s*0\s+7\.5px;/,
    );
    expect(mapCssSource).toMatch(
      /@media\s*\(max-width:\s*375px\)\s*\{\s*\.map-tool-btn,\s*\.map-tool-btn\.map-style-switcher-btn\s*\{\s*padding:\s*0\s+9\.5px;\s*\}\s*\.map-tool-btn\.map-locate-btn\s*\{\s*padding:\s*0\s+6\.5px;/,
    );

    // 4. Paridad en modo móvil forzado (data-view-mode='mobile'), compacto escritorio (<= 620px) e index.css (<= 988px)
    expect(mapCssSource).toMatch(
      /html\[data-view-mode='mobile'\]\s+\.map-tools-cluster\s*\{\s*grid-auto-columns:\s*auto;\s*\}[\s\S]*?html\[data-view-mode='mobile'\]\s+\.map-tool-btn,\s*html\[data-view-mode='mobile'\]\s+\.map-tool-btn\.map-style-switcher-btn\s*\{\s*padding:\s*0\s+12\.5px;[\s\S]*?html\[data-view-mode='mobile'\]\s+\.map-tool-btn\.map-locate-btn\s*\{\s*padding:\s*0\s+9px;/,
    );
    expect(mapCssSource).toMatch(
      /@media\s*\(max-width:\s*480px\)\s*\{\s*html\[data-view-mode='mobile'\]\s+\.map-tools-cluster\s*\{\s*gap:\s*4px;\s*\}\s*html\[data-view-mode='mobile'\]\s+\.map-tool-btn,\s*html\[data-view-mode='mobile'\]\s+\.map-tool-btn\.map-style-switcher-btn\s*\{\s*padding:\s*0\s+10\.7px;\s*\}\s*html\[data-view-mode='mobile'\]\s+\.map-tool-btn\.map-locate-btn\s*\{\s*padding:\s*0\s+7\.5px;/,
    );
    expect(mapCssSource).toMatch(
      /@media\s*\(max-width:\s*375px\)\s*\{\s*html\[data-view-mode='mobile'\]\s+\.map-tool-btn,\s*html\[data-view-mode='mobile'\]\s+\.map-tool-btn\.map-style-switcher-btn\s*\{\s*padding:\s*0\s+9\.5px;\s*\}\s*html\[data-view-mode='mobile'\]\s+\.map-tool-btn\.map-locate-btn\s*\{\s*padding:\s*0\s+6\.5px;/,
    );
    expect(mapCssSource).toMatch(
      /@container\s+map-canvas\s*\(max-width:\s*620px\)\s*\{\s*html\[data-view-mode='desktop'\]\s+\.map-tools-cluster\s*\{\s*grid-auto-columns:\s*auto;\s*\}[\s\S]*?padding:\s*0\s+11\.9px;[\s\S]*?\.map-tool-btn\.map-locate-btn\s*\{\s*padding:\s*0\s+8\.5px;/,
    );
    expect(indexCssSource).toMatch(
      /@container\s+map-canvas\s*\(max-width:\s*988px\)\s*\{[\s\S]*?grid-auto-columns:\s*auto;[\s\S]*?padding:\s*0\s+11\.9px;[\s\S]*?\.map-tool-btn\.map-locate-btn\s*\{\s*padding:\s*0\s+8\.5px;/,
    );
  });
});

describe('Mapa — Selección exclusiva de 1 operadora por defecto y contadores dinámicos facetados en filtros', () => {
  function createFacetFilterDataset(): AntenasDataset {
    const base = createSampleCustomDataset();
    return {
      ...base,
      total: 7,
      operators: {
        movistar: {
          key: 'movistar',
          name: 'Movistar (Telefónica)',
          count: 3,
          legalEntities: ['TELEFONICA MOVILES ESPAÑA, S.A.U.'],
        },
        orange: {
          key: 'orange',
          name: 'Orange (MasOrange)',
          count: 2,
          legalEntities: ['ORANGE ESPAGNE, S.A.U.'],
        },
        vodafone: {
          key: 'vodafone',
          name: 'Vodafone España',
          count: 1,
          legalEntities: ['VODAFONE ESPAÑA, S.A.U.'],
        },
        digi: {
          key: 'digi',
          name: 'DIGI Spain',
          count: 1,
          legalEntities: ['DIGI SPAIN TELECOM, S.L.U.'],
        },
        otros: {
          key: 'otros',
          name: 'Otros Operadores',
          count: 0,
          legalEntities: [],
        },
      },
      provinces: [
        {
          provincia: 'MADRID',
          count: 4,
          byOperator: { movistar: 2, orange: 1, digi: 1 },
        },
        {
          provincia: 'PONTEVEDRA',
          count: 2,
          byOperator: { movistar: 1, vodafone: 1 },
        },
        {
          provincia: 'A CORUÑA',
          count: 1,
          byOperator: { orange: 1 },
        },
      ],
      antenas: [
        // 1. Movistar · MADRID · N28 (estándar) + N78
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - FACET01',
          gid: 'FACET01',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 40.4168,
          lon: -3.7038,
          dir: 'GRAN VIA 1',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['700 MHz', '3500 MHz'],
          frecuencias: ['758.00 - 768.00', '3500.00 - 3600.00'],
        },
        // 2. Movistar · MADRID · solo N78
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - FACET02',
          gid: 'FACET02',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 40.425,
          lon: -3.71,
          dir: 'CASTELLANA 50',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['3500 MHz'],
          frecuencias: ['3500.00 - 3600.00'],
        },
        // 3. Orange · MADRID · N28+ (SDL) + B3
        {
          id: 'ORANGE ESPAGNE, S.A.U. - FACET03',
          gid: 'FACET03',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 40.48,
          lon: -3.36,
          dir: 'PLAZA CERVANTES 1',
          mun: 'ALCALÁ DE HENARES',
          prov: 'MADRID',
          bandas: ['700 MHz', '1800 MHz'],
          frecuencias: ['748.00 - 753.00', '1805.00 - 1825.00'],
        },
        // 4. DIGI · MADRID · B3 + N78
        {
          id: 'DIGI SPAIN TELECOM, S.L.U. - FACET04',
          gid: 'FACET04',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          lat: 40.43,
          lon: -3.69,
          dir: 'PRINCESA 20',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['1800 MHz', '3500 MHz'],
          frecuencias: ['1845.00 - 1855.00', '3600.00 - 3650.00'],
        },
        // 5. Movistar · PONTEVEDRA (Galicia) · B20 + N78
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - FACET05',
          gid: 'FACET05',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 42.2406,
          lon: -8.7207,
          dir: 'URZAIZ 10',
          mun: 'VIGO',
          prov: 'PONTEVEDRA',
          bandas: ['800 MHz', '3500 MHz'],
          frecuencias: ['811.00 - 821.00', '3500.00 - 3600.00'],
        },
        // 6. Vodafone · PONTEVEDRA (Galicia) · solo N78
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - FACET06',
          gid: 'FACET06',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 42.235,
          lon: -8.725,
          dir: 'GRAN VIA VIGO 5',
          mun: 'VIGO',
          prov: 'PONTEVEDRA',
          bandas: ['3500 MHz'],
          frecuencias: ['3400.00 - 3490.00'],
        },
        // 7. Orange · A CORUÑA (Galicia) · B20 + G9
        {
          id: 'ORANGE ESPAGNE, S.A.U. - FACET07',
          gid: 'FACET07',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 43.3623,
          lon: -8.4115,
          dir: 'CANTÓN GRANDE 1',
          mun: 'A CORUÑA',
          prov: 'A CORUÑA',
          bandas: ['800 MHz', '900 MHz'],
          frecuencias: ['791.00 - 801.00', '925.00 - 935.00'],
        },
      ],
    };
  }

  it('por defecto (todas activas), marcar 1 operadora la selecciona eliminando a las demás; permite acumular varias y desmarcar la última restaura todas', () => {
    // 1. Estado inicial por defecto: las 5 operadoras activas
    const initial = [...OPERATOR_ORDER];

    // Marcar Movistar selecciona SOLO Movistar (elimina Orange, Vodafone, DIGI y Otros)
    const onlyMovistar = computeNextActiveOperators(initial, 'movistar');
    expect(onlyMovistar).toEqual(['movistar']);

    // Marcar DIGI desde todas activas selecciona SOLO DIGI
    expect(computeNextActiveOperators(initial, 'digi')).toEqual(['digi']);

    // 2. Desde un subconjunto, marcar otra operadora la añade manteniendo el orden canónico
    const movistarAndVodafone = computeNextActiveOperators(onlyMovistar, 'vodafone');
    expect(movistarAndVodafone).toEqual(['movistar', 'vodafone']);

    const withOrange = computeNextActiveOperators(movistarAndVodafone, 'orange');
    expect(withOrange).toEqual(['movistar', 'orange', 'vodafone']);

    // 3. Quitar una de varias operadoras seleccionadas solo quita esa
    const withoutMovistar = computeNextActiveOperators(withOrange, 'movistar');
    expect(withoutMovistar).toEqual(['orange', 'vodafone']);

    // 4. Desmarcar la última operadora seleccionada restaura todas las operadoras
    const onlyVodafone = computeNextActiveOperators(withoutMovistar, 'orange');
    expect(onlyVodafone).toEqual(['vodafone']);
    const restoredAll = computeNextActiveOperators(onlyVodafone, 'vodafone');
    expect(restoredAll).toEqual([...OPERATOR_ORDER]);

    // 5. Desde "Ninguno" ([]), marcar 1 operadora la selecciona
    expect(computeNextActiveOperators([], 'orange')).toEqual(['orange']);

    // 6. Completar las 5 operadoras vuelve al estado completo donde el siguiente clic vuelve a aislar 1
    let step: OperatorKey[] = ['digi'];
    step = computeNextActiveOperators(step, 'movistar');
    step = computeNextActiveOperators(step, 'orange');
    step = computeNextActiveOperators(step, 'vodafone');
    step = computeNextActiveOperators(step, 'otros');
    expect(step).toEqual([...OPERATOR_ORDER]);
    expect(computeNextActiveOperators(step, 'orange')).toEqual(['orange']);
  });

  it('actualiza dinámicamente los contadores de operadoras, bandas y territorio según los filtros activos (CCAA, provincia, bandas, Exclusivamente, búsqueda, UNICO 5G y operadoras)', () => {
    const derived = buildDerivedAntenasStructures(createFacetFilterDataset());
    const bandCountMap = (bands: { band: string; count: number }[]) =>
      Object.fromEntries(bands.map((b) => [b.band, b.count]));

    // 1. Sin filtros: coincide exactamente con los totales globales
    const baseline = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      selectedComunidad: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: [],
      exclusiveBands: false,
    });
    expect(baseline.operatorCounts).toEqual(derived.operatorCounts);
    expect(baseline.availableBands).toEqual(derived.availableBands);
    expect(baseline.comunidadCounts.get('Galicia')).toBe(3);
    expect(baseline.comunidadCounts.get('Comunidad de Madrid')).toBe(4);
    expect(baseline.provinceCounts.get('PONTEVEDRA')).toBe(2);

    // 2. Filtro por Comunidad Autónoma (Galicia): actualiza operadoras y bandas
    const galiciaFacets = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      selectedComunidad: 'Galicia',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: [],
      exclusiveBands: false,
    });
    expect(galiciaFacets.operatorCounts).toEqual({
      movistar: 1,
      orange: 1,
      vodafone: 1,
      digi: 0,
      otros: 0,
    });
    const galiciaBands = bandCountMap(galiciaFacets.availableBands);
    expect(galiciaBands.N78).toBe(2);
    expect(galiciaBands.B20).toBe(2);
    expect(galiciaBands.G9).toBe(1);
    expect(galiciaBands.B3).toBe(0);
    expect(galiciaBands.N28).toBe(0);

    // 3. Filtro por Provincia (PONTEVEDRA) + Banda (N78) + Exclusivamente
    const pontevedraN78Excl = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      selectedComunidad: 'Galicia',
      selectedProvince: 'PONTEVEDRA',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: ['N78'],
      exclusiveBands: true,
    });
    expect(pontevedraN78Excl.operatorCounts).toEqual({
      movistar: 0, // FACET05 tiene B20 + N78 -> excluida en modo Exclusivamente
      orange: 0,
      vodafone: 1, // FACET06 tiene exclusivamente N78
      digi: 0,
      otros: 0,
    });
    // Conteos territoriales bajo N78 Exclusivamente (FACET02 en MADRID y FACET06 en PONTEVEDRA)
    expect(pontevedraN78Excl.comunidadCounts.get('Comunidad de Madrid')).toBe(1);
    expect(pontevedraN78Excl.comunidadCounts.get('Galicia')).toBe(1);
    expect(pontevedraN78Excl.provinceCounts.get('MADRID')).toBe(1);
    expect(pontevedraN78Excl.provinceCounts.get('PONTEVEDRA')).toBe(1);
    expect(pontevedraN78Excl.provinceCounts.get('A CORUÑA')).toBeUndefined();

    // 4. Filtro por banda N28 (debe incluir N28+ igual que filterAntenas)
    const n28Facets = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      selectedComunidad: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: ['N28'],
      exclusiveBands: false,
    });
    expect(n28Facets.operatorCounts).toEqual({
      movistar: 1, // FACET01 (N28)
      orange: 1, // FACET03 (N28+ incluido en N28)
      vodafone: 0,
      digi: 0,
      otros: 0,
    });

    // 5. Seleccionar 1 operadora (DIGI): actualiza bandas y territorio a DIGI, manteniendo conteos facetados de operadoras
    const digiFacets = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      selectedComunidad: '',
      selectedProvince: '',
      activeOperators: ['digi'],
      selectedBands: [],
      exclusiveBands: false,
    });
    const digiBands = bandCountMap(digiFacets.availableBands);
    expect(digiBands.B3).toBe(1);
    expect(digiBands.N78).toBe(1);
    expect(digiBands.N28).toBe(0);
    expect(digiBands.B20).toBe(0);
    expect(digiBands.G9).toBe(0);
    expect(digiFacets.comunidadCounts.get('Comunidad de Madrid')).toBe(1);
    expect(digiFacets.comunidadCounts.get('Galicia')).toBeUndefined();
    expect(digiFacets.operatorCounts).toEqual(derived.operatorCounts);

    // 6. Seleccionar Movistar + Provincia MADRID: bandas solo de Movistar en Madrid, operadoras de Madrid
    const movistarMadrid = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      selectedComunidad: '',
      selectedProvince: 'MADRID',
      activeOperators: ['movistar'],
      selectedBands: [],
      exclusiveBands: false,
    });
    expect(movistarMadrid.operatorCounts).toEqual({
      movistar: 2,
      orange: 1,
      vodafone: 0,
      digi: 1,
      otros: 0,
    });
    const movistarMadridBands = bandCountMap(movistarMadrid.availableBands);
    expect(movistarMadridBands.N78).toBe(2);
    expect(movistarMadridBands.N28).toBe(1);
    expect(movistarMadridBands.N28_PLUS).toBeUndefined();
    expect(movistarMadridBands['N28+']).toBe(0);
    expect(movistarMadridBands.B3).toBe(0);

    // 7. Búsqueda textual ("Vigo") vs coordenadas WGS84 (no filtran)
    const vigoFacets = computeMapFilterFacetCounts({
      derived,
      searchQuery: 'Vigo',
      selectedComunidad: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: [],
      exclusiveBands: false,
    });
    expect(vigoFacets.operatorCounts).toEqual({
      movistar: 1,
      orange: 0,
      vodafone: 1,
      digi: 0,
      otros: 0,
    });
    expect(bandCountMap(vigoFacets.availableBands).N78).toBe(2);
    expect(bandCountMap(vigoFacets.availableBands).B20).toBe(1);

    const coordsFacets = computeMapFilterFacetCounts({
      derived,
      searchQuery: '40.4168, -3.7038',
      selectedComunidad: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: [],
      exclusiveBands: false,
    });
    expect(coordsFacets.operatorCounts).toEqual(derived.operatorCounts);

    // 8. Filtro "Solo declaradas UNICO 5G" actualiza operadoras, bandas y territorio
    const unicoIds = new Set<string>([
      'TELEFONICA MOVILES ESPAÑA, S.A.U. - FACET01',
      'VODAFONE ESPAÑA, S.A.U. - FACET06',
    ]);
    const unicoFacets = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      selectedComunidad: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: [],
      exclusiveBands: false,
      onlyUnicoDeclared: true,
      unicoDeclaredIds: unicoIds,
    });
    expect(unicoFacets.operatorCounts).toEqual({
      movistar: 1,
      orange: 0,
      vodafone: 1,
      digi: 0,
      otros: 0,
    });
    expect(bandCountMap(unicoFacets.availableBands).N78).toBe(2);
    expect(bandCountMap(unicoFacets.availableBands).N28).toBe(1);
    expect(bandCountMap(unicoFacets.availableBands).B3).toBe(0);
    expect(unicoFacets.provinceCounts.get('MADRID')).toBe(1);
    expect(unicoFacets.provinceCounts.get('PONTEVEDRA')).toBe(1);

    // 9. Estado "Ninguno" (activeOperators = []): bandas y territorio pasan a 0, operadoras mantienen sus conteos
    const noneOpsFacets = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      selectedComunidad: 'Galicia',
      selectedProvince: '',
      activeOperators: [],
      selectedBands: [],
      exclusiveBands: false,
    });
    expect(noneOpsFacets.operatorCounts).toEqual({
      movistar: 1,
      orange: 1,
      vodafone: 1,
      digi: 0,
      otros: 0,
    });
    expect(noneOpsFacets.availableBands.every((b) => b.count === 0)).toBe(true);
    expect(noneOpsFacets.comunidadCounts.size).toBe(0);
    expect(noneOpsFacets.provinceCounts.size).toBe(0);

    // 10. Invariante matemática: la suma de conteos de operadoras activas === filteredAntenas.length
    const comboOps: OperatorKey[] = ['movistar', 'digi'];
    const comboFiltered = filterAntenas({
      derived,
      searchQuery: '',
      selectedComunidad: '',
      selectedProvince: 'MADRID',
      activeOperators: comboOps,
      selectedBands: ['N78'],
      exclusiveBands: false,
    });
    const comboFacets = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      selectedComunidad: '',
      selectedProvince: 'MADRID',
      activeOperators: comboOps,
      selectedBands: ['N78'],
      exclusiveBands: false,
    });
    const activeSum = comboOps.reduce(
      (sum, op) => sum + comboFacets.operatorCounts[op],
      0,
    );
    expect(activeSum).toBe(comboFiltered.length);
  });

  it('renderiza en FilterPanel SSR las clases is-selected / is-inactive y los contadores dinámicos actualizados, y verifica la conexión en WorkspaceProvider, MapaView e index.css', async () => {
    const derived = buildDerivedAntenasStructures(createFacetFilterDataset());

    // 1. Estado por defecto (todas activas): ninguna pill tiene is-selected y cada una indica "Seleccionar solo ..."
    const defaultHtml = renderToStaticMarkup(
      createElement(FilterPanel, {
        derived,
        filteredAntenas: derived.dataset.antenas,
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
        activeOperators: [...OPERATOR_ORDER],
        onToggleOperator: () => {},
        onSelectAllOperators: () => {},
        onClearAllOperators: () => {},
        hasActiveFilters: false,
        onResetFilters: () => {},
        onFlyTo: () => {},
      }),
    );
    expect(defaultHtml).not.toContain('operator-pill is-active is-selected');
    expect(defaultHtml).not.toContain('otros-filter-card is-active is-selected');
    expect(defaultHtml.match(/class="operator-pill is-active"/g)).toHaveLength(4);
    expect(defaultHtml).toContain(
      'id="filter-op-otros" class="bands-exclusive-row bands-exclusive-compact otros-filter-card is-active"',
    );
    expect(defaultHtml).toContain('title="Seleccionar solo Movistar"');
    expect(defaultHtml).toContain('title="Seleccionar solo Otros"');

    // 2. Estado filtrado (solo Movistar + Provincia MADRID + N78):
    // Movistar resaltada con is-selected y el resto eliminadas con is-inactive;
    // los números de operadoras reflejan Madrid+N78 (Movistar 2, DIGI 1, Orange 0, Vodafone 0, Otros 0)
    // y los números de bandas reflejan Movistar en Madrid (N78: 2, N28: 1, B3: 0)
    const filteredList = filterAntenas({
      derived,
      searchQuery: '',
      selectedComunidad: '',
      selectedProvince: 'MADRID',
      activeOperators: ['movistar'],
      selectedBands: ['N78'],
      exclusiveBands: false,
    });
    const filteredHtml = renderToStaticMarkup(
      createElement(FilterPanel, {
        derived,
        filteredAntenas: filteredList,
        collapsed: false,
        mobileOpen: false,
        onCollapseDesktop: () => {},
        onCloseMobile: () => {},
        searchQuery: '',
        onSearchChange: () => {},
        selectedComunidad: '',
        onComunidadChange: () => {},
        selectedProvince: 'MADRID',
        onProvinceChange: () => {},
        selectedBands: ['N78'],
        onToggleBand: () => {},
        onClearBands: () => {},
        exclusiveBands: false,
        onExclusiveBandsChange: () => {},
        activeOperators: ['movistar'],
        onToggleOperator: () => {},
        onSelectAllOperators: () => {},
        onClearAllOperators: () => {},
        hasActiveFilters: true,
        onResetFilters: () => {},
        onFlyTo: () => {},
      }),
    );

    expect(filteredHtml).toContain(
      'id="filter-op-movistar" class="operator-pill is-active is-selected"',
    );
    expect(filteredHtml).toContain(
      'id="filter-op-orange" class="operator-pill is-inactive"',
    );
    expect(filteredHtml).toContain(
      'id="filter-op-digi" class="operator-pill is-inactive"',
    );
    expect(filteredHtml).toContain(
      'id="filter-op-otros" class="bands-exclusive-row bands-exclusive-compact otros-filter-card is-inactive"',
    );
    expect(filteredHtml).toContain('title="Mostrar todos los operadores"');
    expect(filteredHtml).toContain('title="Añadir Orange"');
    expect(filteredHtml).toContain('title="Añadir Otros"');

    const opCountFromHtml = (op: OperatorKey) => {
      const m = new RegExp(
        `id="filter-op-${op}"[\\s\\S]*?class="operator-pill-count(?:\\s+[^"]*)?">([^<]+)<`,
      ).exec(filteredHtml);
      return m?.[1];
    };
    expect(opCountFromHtml('movistar')).toBe('2');
    expect(opCountFromHtml('digi')).toBe('1');
    expect(opCountFromHtml('orange')).toBe('0');
    expect(opCountFromHtml('vodafone')).toBe('0');
    expect(opCountFromHtml('otros')).toBe('0');

    const bandCountFromHtml = (bandCode: string) => {
      const m = new RegExp(
        `id="${bandCodeToDomId(bandCode)}"[\\s\\S]*?class="band-filter-pill-count mono">([^<]+)<`,
      ).exec(filteredHtml);
      return m?.[1];
    };
    expect(bandCountFromHtml('N78')).toBe('2');
    expect(bandCountFromHtml('N28')).toBe('1');
    expect(bandCountFromHtml('B3')).toBe('0');
    expect(bandCountFromHtml('B20')).toBe('0');

    // En el selector unificado Región (modal abierto) bajo Movistar + N78:
    // Por Provincia: MADRID (2), PONTEVEDRA (1), A CORUÑA (0); Por Comunidad: Comunidad de Madrid (2), Galicia (1)
    expect(filteredHtml).toContain(
      '<span class="region-filter-trigger-text">MADRID</span>',
    );
    const filteredFacets = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      selectedComunidad: '',
      selectedProvince: 'MADRID',
      activeOperators: ['movistar'],
      selectedBands: ['N78'],
      exclusiveBands: false,
    });
    const filteredModalProvHtml = renderToStaticMarkup(
      createElement(FilterPanel, {
        derived,
        filteredAntenas: filteredList,
        collapsed: false,
        mobileOpen: false,
        onCollapseDesktop: () => {},
        onCloseMobile: () => {},
        searchQuery: '',
        onSearchChange: () => {},
        selectedComunidad: '',
        onComunidadChange: () => {},
        selectedProvince: 'MADRID',
        onProvinceChange: () => {},
        regionModalOpen: true,
        selectedBands: ['N78'],
        onToggleBand: () => {},
        onClearBands: () => {},
        exclusiveBands: false,
        onExclusiveBandsChange: () => {},
        activeOperators: ['movistar'],
        onToggleOperator: () => {},
        onSelectAllOperators: () => {},
        onClearAllOperators: () => {},
        hasActiveFilters: true,
        onResetFilters: () => {},
        onFlyTo: () => {},
      }),
    );
    expect(filteredModalProvHtml).toContain(
      '<span class="region-modal-option-name">MADRID <span class="region-modal-option-count mono">(2)</span></span>',
    );
    expect(filteredModalProvHtml).toContain(
      '<span class="region-modal-option-name">PONTEVEDRA <span class="region-modal-option-count mono">(1)</span></span>',
    );
    expect(filteredModalProvHtml).toContain(
      '<span class="region-modal-option-name">A CORUÑA <span class="region-modal-option-count mono">(0)</span></span>',
    );

    const filteredModalCcaaHtml = renderToStaticMarkup(
      createElement(RegionFilterModal, {
        isOpen: true,
        onClose: () => {},
        provinces: derived.provincesByAlpha,
        comunidades: derived.comunidadesByAlpha,
        provinceCounts: filteredFacets.provinceCounts,
        comunidadCounts: filteredFacets.comunidadCounts,
        selectedProvinces: ['MADRID'],
        selectedComunidades: [],
        onToggleProvince: () => {},
        onToggleComunidad: () => {},
        onClearProvinces: () => {},
        onClearComunidades: () => {},
        initialTab: 'comunidad',
      }),
    );
    expect(filteredModalCcaaHtml).toContain(
      '<span class="region-modal-option-name">Comunidad de Madrid <span class="region-modal-option-count mono">(2)</span></span>',
    );
    expect(filteredModalCcaaHtml).toContain(
      '<span class="region-modal-option-name">Galicia <span class="region-modal-option-count mono">(1)</span></span>',
    );

    // 3. Verificación de integración en código fuente
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const workspaceProviderSource = readFileSync(
      new URL('./WorkspaceProvider.tsx', import.meta.url),
      'utf-8',
    );
    const mapaViewSource = readFileSync(
      new URL('../views/MapaView.tsx', import.meta.url),
      'utf-8',
    );
    const indexCssSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );

    expect(workspaceProviderSource).toContain('computeNextActiveOperators(prev, op)');
    expect(mapaViewSource).toContain('useMapFilterFacetCounts');
    expect(mapaViewSource).toContain('facetCounts={facetCounts}');
    expect(indexCssSource).toMatch(
      /\.operator-pill\.is-selected\s*\{[^}]*background:\s*var\(--accent-soft\);[^}]*border-color:\s*var\(--accent-primary\);/s,
    );
  });

  it(
    'mantiene paridad exacta entre computeMapFilterFacetCounts y filterAntenas sobre el censo real public/data/antenas.json',
    { timeout: 15_000 },
    async () => {
      const fsSpecifier = 'node:fs';
      const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
        readFileSync: (path: URL, encoding: string) => string;
      };
      const rawDataset = JSON.parse(
        readFileSync(
          new URL('../../public/data/antenas.json', import.meta.url),
          'utf-8',
        ),
      ) as unknown;
      const derived = buildDerivedAntenasStructures(
        parseCustomAntenasJson(rawDataset),
      );

      const facets = computeMapFilterFacetCounts({
        derived,
        searchQuery: '',
        selectedComunidad: 'Galicia',
        selectedProvince: '',
        activeOperators: ['movistar'],
        selectedBands: ['N78'],
        exclusiveBands: false,
      });

      // Cada operadora coincide exactamente con filterAntenas(Galicia + N78 + [op])
      for (const op of OPERATOR_ORDER) {
        const expected = filterAntenas({
          derived,
          searchQuery: '',
          selectedComunidad: 'Galicia',
          selectedProvince: '',
          activeOperators: [op],
          selectedBands: ['N78'],
          exclusiveBands: false,
        }).length;
        expect(facets.operatorCounts[op]).toBe(expected);
      }

      // Cada banda coincide exactamente con filterAntenas(Galicia + movistar + [band])
      for (const bandItem of facets.availableBands) {
        const expected = filterAntenas({
          derived,
          searchQuery: '',
          selectedComunidad: 'Galicia',
          selectedProvince: '',
          activeOperators: ['movistar'],
          selectedBands: [bandItem.band],
          exclusiveBands: false,
        }).length;
        expect(bandItem.count).toBe(expected);
      }
    },
  );
});

describe('Mapa — FilterPanel: filtro UNICO 5G compacto a la derecha de "Exclusivamente" y botón Reset del mismo tamaño que "X"', () => {
  it('coloca la caja compacta UNICO 5G (solo título + número actual de declaradas) a la derecha de "Exclusivamente" e iguala el tamaño del botón Reset al de la X', async () => {
    const sample = createSampleCustomDataset();
    sample.antenas[0] = { ...sample.antenas[0], bandas: ['700 MHz', '3500 MHz'] };
    const derived = buildDerivedAntenasStructures(sample);

    const renderPanel = (overrides: Partial<Parameters<typeof FilterPanel>[0]> = {}) =>
      renderToStaticMarkup(
        createElement(FilterPanel, {
          derived,
          filteredAntenas: derived.dataset.antenas,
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
          unicoDeclaredCount: 7164,
          unicoStatus: 'ready',
          activeOperators: [...OPERATOR_ORDER],
          onToggleOperator: () => {},
          onSelectAllOperators: () => {},
          onClearAllOperators: () => {},
          hasActiveFilters: false,
          onResetFilters: () => {},
          onFlyTo: () => {},
          ...overrides,
        }),
      );

    // 1. Estado por defecto: orden exacto Exclusivamente -> UNICO 5G -> Reset -> X dentro de .bands-actions-row
    const html = renderPanel();
    const afterRow = html.split('class="bands-actions-row"')[1] ?? '';
    const rowHtml = afterRow.split('</section>')[0] ?? '';
    const afterBandasSection = afterRow.split('</section>')[1] ?? '';

    expect(rowHtml).toContain('id="filter-bands-exclusive-checkbox"');
    expect(rowHtml).toContain('id="filter-unico-declared-checkbox"');
    expect(rowHtml).toContain('unico-filter-compact');
    expect(rowHtml).toContain('>UNICO 5G<');
    expect(rowHtml).toContain('class="unico-filter-eu-flag"');
    expect(rowHtml).toContain('aria-label="Unión Europea"');
    expect(rowHtml).toContain(
      '<strong class="unico-filter-count-number mono">7.164</strong> <span class="unico-filter-count-label">Declarados</span>',
    );
    expect(rowHtml).toContain('id="map-reset-filters-btn"');
    expect(rowHtml).toContain('lucide-rotate-ccw');
    expect(rowHtml).not.toContain('>Reset<');
    expect(rowHtml).toContain('id="sidebar-collapse-btn"');

    // 1. Estado por defecto: UNICO 5G -> Reset -> X dentro de .bands-actions-row, y U en la fila inferior (.bands-exclude-actions-row)
    const idxUnico = rowHtml.indexOf('id="filter-unico-declared-checkbox"');
    const idxUnicoTitle = rowHtml.indexOf('>UNICO 5G<');
    const idxEuFlagLeft = rowHtml.indexOf('class="unico-filter-eu-flag"');
    const idxEuFlagRight = rowHtml.lastIndexOf('class="unico-filter-eu-flag"');
    const idxReset = rowHtml.indexOf('id="map-reset-filters-btn"');
    const idxClose = rowHtml.indexOf('id="sidebar-collapse-btn"');
    const idxExcl = rowHtml.indexOf('id="filter-bands-exclusive-checkbox"');
    expect(idxUnico).toBeGreaterThan(-1);
    expect(idxUnico).toBeLessThan(idxEuFlagLeft);
    expect(idxEuFlagLeft).toBeLessThan(idxUnicoTitle);
    expect(idxUnicoTitle).toBeLessThan(idxEuFlagRight);
    expect(idxEuFlagRight).toBeLessThan(idxReset);
    expect(idxReset).toBeLessThan(idxClose);
    expect(idxClose).toBeLessThan(idxExcl);

    // Sin sección separada debajo ni descripciones/etiquetas extra dentro de la caja UNICO 5G
    expect(afterBandasSection).not.toContain('<section');
    expect(html).not.toContain('Solo declaradas UNICO 5G');
    expect(html).not.toContain('Proyectos declaradas.');
    expect(html).not.toContain('unico-filter-legend-swatch');
    expect(html).not.toContain('bands-exclusive-hint');

    // 2. Estado activo con conteo dinámico actualizado (p. ej. tras filtrar por operadora/provincia)
    const activeHtml = renderPanel({
      onlyUnicoDeclared: true,
      unicoDeclaredCount: 42,
      hasActiveFilters: true,
    });
    expect(activeHtml).toContain('unico-filter-compact is-active');
    expect(activeHtml).toContain(
      '<strong class="unico-filter-count-number mono">42</strong> <span class="unico-filter-count-label">Declarados</span>',
    );
    expect(activeHtml).toContain('filter-reset-btn has-active-filters');

    // 3. Fallback sin bandas disponibles: mantiene UNICO 5G + Reset + X en la misma fila
    const fallbackHtml = renderPanel({ derived: null, filteredAntenas: [] });
    expect(fallbackHtml).toContain('class="bands-actions-row bands-actions-fallback"');
    expect(fallbackHtml).toContain('id="filter-unico-declared-checkbox"');
    expect(fallbackHtml).toContain('id="map-reset-filters-btn"');
    expect(fallbackHtml).toContain('id="sidebar-collapse-btn"');

    // 4. Reglas CSS: Reset y X del panel de filtros un 40% más anchos (48px × 34px base/sobremesa y 45px × 32px en <=355px), X de Secciones intacta (34px) y caja UNICO compacta flexible sin desbordamiento
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const indexCssSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );
    expect(indexCssSource).toMatch(
      /\.filter-reset-btn\s*\{[^}]*width:\s*58px;[^}]*min-height:\s*41px;[^}]*padding:\s*0;/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-close-btn\s*\{[^}]*width:\s*34px;[^}]*min-height:\s*41px;[^}]*padding:\s*0;/s,
    );
    expect(indexCssSource).toMatch(
      /\.bands-actions-buttons\s+\.filter-reset-btn,\s*\.bands-actions-buttons\s+\.filter-close-btn\s*\{[^}]*width:\s*58px;/s,
    );
    expect(indexCssSource).toMatch(
      /@media\s*\(min-width:\s*400px\)\s*\{\s*\.bands-actions-buttons\s+\.filter-reset-btn,\s*\.bands-actions-buttons\s+\.filter-close-btn\s*\{[^}]*width:\s*64px;/s,
    );
    expect(indexCssSource).toMatch(
      /@media\s*\(min-width:\s*400px\)\s*\{\s*html\[data-view-mode='mobile'\]\s+\.bands-actions-buttons\s+\.filter-reset-btn,\s*html\[data-view-mode='mobile'\]\s+\.bands-actions-buttons\s+\.filter-close-btn\s*\{[^}]*width:\s*64px;/s,
    );
    expect(indexCssSource).toMatch(
      /\.bands-actions-buttons\s+\.filter-reset-btn,\s*\.bands-actions-buttons\s+\.filter-close-btn\s*\{[^}]*width:\s*54px;[^}]*min-height:\s*38px;/s,
    );
    expect(indexCssSource).toMatch(
      /html\[data-view-mode='desktop'\]\s+\.bands-actions-buttons\s+\.filter-reset-btn,\s*html\[data-view-mode='desktop'\]\s+\.bands-actions-buttons\s+\.filter-close-btn\s*\{[^}]*width:\s*58px;[^}]*min-height:\s*41px;/s,
    );
    expect(indexCssSource).toMatch(
      /\.bands-exclusive-row\.unico-filter-compact\s*\{[^}]*flex:\s*1\s+1\s+0%;[^}]*flex-direction:\s*row;[^}]*align-items:\s*center;/s,
    );
    expect(indexCssSource).toMatch(
      /\.unico-filter-count-badge\s*\{[^}]*display:\s*inline-flex;[^}]*flex-wrap:\s*nowrap;[^}]*gap:\s*1\.5px;[^}]*row-gap:\s*0;/s,
    );
    expect(indexCssSource).toMatch(
      /\.unico-filter-count-number\s*\{[^}]*font-weight:\s*800;/s,
    );
    expect(indexCssSource).toMatch(
      /\.bands-exclusive-row\.bands-exclusive-compact\s*\{[^}]*flex:\s*0\s+0\s+auto;/s,
    );
    expect(indexCssSource).toMatch(
      /\.bands-exclusive-row\.bands-exclusive-compact\s+\.bands-exclusive-checkbox\s*\{[^}]*margin:\s*0;/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-sidebar\s+\.sidebar-scroll\s*\{[^}]*scrollbar-width:\s*none;[^}]*-ms-overflow-style:\s*none;/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-sidebar\s+\.sidebar-scroll::-webkit-scrollbar\s*\{[^}]*display:\s*none;/s,
    );
    expect(indexCssSource).toMatch(
      /\.operator-pill-count\s*\{[^}]*font-weight:\s*700;/s,
    );
    expect(indexCssSource).toMatch(
      /\.band-filter-pill-count\s*\{[^}]*font-weight:\s*700;/s,
    );
  });
});

describe('Mapa — FilterPanel: eliminación de títulos "Búsqueda o Coordenadas WGS84" y "Ámbito Territorial", bloque unificado sin separación y subtítulos subrayados', () => {
  it('elimina ambos títulos, une búsqueda y territorio ("Región") en la misma sección sin separador y subraya los 3 subtítulos .sub-field-label', async () => {
    const sample = createSampleCustomDataset();
    const derived = buildDerivedAntenasStructures(sample);

    const html = renderToStaticMarkup(
      createElement(FilterPanel, {
        derived,
        filteredAntenas: derived.dataset.antenas,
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
        activeOperators: [...OPERATOR_ORDER],
        onToggleOperator: () => {},
        onSelectAllOperators: () => {},
        onClearAllOperators: () => {},
        hasActiveFilters: false,
        onResetFilters: () => {},
        onFlyTo: () => {},
      }),
    );

    // 1. Títulos eliminados
    expect(html).not.toContain('Búsqueda o Coordenadas WGS84');
    expect(html).not.toContain('Ámbito Territorial');

    // 2. Ambos tipos de filtros en una única sección .filter-search-territorial-section sin </section> intermedio
    expect(html).toContain('class="panel-section filter-search-territorial-section"');
    const unifiedSection =
      html.split('class="panel-section filter-search-territorial-section"')[1]?.split('</section>')[0] ??
      '';
    expect(unifiedSection).toContain('class="search-inputs-row"');
    expect(unifiedSection).toContain('class="territorial-selects-stack"');
    expect(unifiedSection).toContain('id="map-search-input"');
    expect(unifiedSection).toContain('id="map-code-search-input"');
    expect(unifiedSection).toContain('id="map-region-filter-btn"');
    expect(unifiedSection).not.toContain('id="map-ccaa-select"');
    expect(unifiedSection).not.toContain('id="map-province-select"');
    expect(unifiedSection).not.toContain('class="field-label"');

    // 3. Los 3 subtítulos presentes con la clase .sub-field-label (columna derecha de .territorial-selects-stack reservada vacía)
    const subLabelMatches = unifiedSection.match(/class="sub-field-label"/g) ?? [];
    expect(subLabelMatches).toHaveLength(3);
    expect(unifiedSection).toContain('for="map-search-input" class="sub-field-label">Buscador general</label>');
    expect(unifiedSection).toContain('for="map-code-search-input" class="sub-field-label">Código antena</label>');
    expect(unifiedSection).toContain('for="map-region-filter-btn" class="sub-field-label">Región</label>');

    // 4. Reglas CSS: cuadrícula simétrica 2×2 (mismo ancho, alto 34px y gap 8px) y subrayado en .sub-field-label
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const indexCssSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );
    expect(indexCssSource).toMatch(
      /\.filter-search-territorial-section\s*\{[^}]*gap:\s*8px;/s,
    );
    expect(indexCssSource).toMatch(
      /\.search-inputs-row\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);[^}]*gap:\s*8px;/s,
    );
    expect(indexCssSource).toMatch(
      /\.territorial-selects-stack\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);[^}]*gap:\s*8px;/s,
    );
    expect(indexCssSource).toMatch(
      /\.search-input-compact\s*\{[^}]*height:\s*34px;/s,
    );
    expect(indexCssSource).toMatch(
      /\.territorial-select-control\s*\{[^}]*height:\s*34px;/s,
    );
    expect(indexCssSource).toMatch(
      /\.sub-field-label\s*\{[^}]*text-decoration:\s*underline;/s,
    );
  });
});

describe('Paquetes C y D — Máscaras RF (788.5 MHz + bandCodeMasksById), colocatedSiteIndex perezoso e invariantes MapLibre', () => {
  it('clasifica 758.00 - 788.40 como N28+ y 788.40 MHz como N28 en computeAntennaRfBandMask', () => {
    expect(
      resolveAntennaRfBandCodes({ frecuencias: ['758.00 - 788.40'] }),
    ).toEqual(['N28+']);
    expect(
      resolveAntennaRfBandCodes({ bandas: ['788.40 MHz'] }),
    ).toEqual(['N28']);
    expect(
      computeAntennaRfBandMask({ frecuencias: ['758.00 - 788.40'] }),
    ).toBe(1 << ALL_RF_BAND_CODES.indexOf('N28+'));
  });

  it('expone bandCodeMasksById alineado con bandCodeMasks omitiendo bandas comerciales desconocidas y construye colocatedSiteIndex perezoso que se invalida con liveDelta', () => {
    const canonicalAnt: AntennaRecord = {
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2890001',
      gid: '2890001',
      op: 'movistar',
      opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
      lat: 40.4168,
      lon: -3.7038,
      dir: 'C/ Alcalá, 1',
      mun: 'MADRID',
      prov: 'MADRID',
      bandas: ['700 MHz', '3500 MHz'],
      frecuencias: ['758.00 - 788.40', '3460.00 - 3600.00'],
    };
    const unknownBandAnt: AntennaRecord = {
      id: 'ORANGE ESPAGNE, S.A.U. - 2890002',
      gid: '2890002',
      op: 'orange',
      opRaw: 'ORANGE ESPAGNE, S.A.U.',
      lat: 40.41682,
      lon: -3.7038,
      dir: 'C/ Alcalá, 3',
      mun: 'MADRID',
      prov: 'MADRID',
      bandas: ['1500 MHz', '1800 MHz'],
      frecuencias: ['1805.10 - 1825.10'],
    };

    const baseDataset: AntenasDataset = {
      updatedAt: '2026-04-01T00:00:00Z',
      sourceUrl: 'https://geoportal.minetur.gob.es/VCTEL/vcne.do',
      total: 2,
      crawlStats: {
        requestsCount: 1,
        durationSeconds: 1,
        gridBoxesVisited: 1,
        subdividedBoxes: 0,
        zoomParam: 10,
        delaySeconds: 0,
      },
      operators: {
        movistar: { key: 'movistar', name: 'Movistar', count: 1, legalEntities: [] },
        orange: { key: 'orange', name: 'Orange', count: 1, legalEntities: [] },
        vodafone: { key: 'vodafone', name: 'Vodafone', count: 0, legalEntities: [] },
        digi: { key: 'digi', name: 'DIGI', count: 0, legalEntities: [] },
        otros: { key: 'otros', name: 'Otros', count: 0, legalEntities: [] },
      },
      provinces: [],
      antenas: [canonicalAnt, unknownBandAnt],
    };

    const derived = buildDerivedAntenasStructures(baseDataset);
    expect(derived.bandCodeMasksById.get(canonicalAnt.id)).toBe(
      derived.bandCodeMasks[0],
    );
    expect(derived.bandCodeMasksById.has(unknownBandAnt.id)).toBe(false);

    // Acceso perezoso y memoizado para la misma referencia de dataset.antenas
    const idx1 = derived.colocatedSiteIndex;
    const idx2 = derived.colocatedSiteIndex;
    expect(idx1).toBe(idx2);
    expect(idx1.baseAntenas).toBe(derived.dataset.antenas);
    expect(
      groupColocatedAntennasForMap(
        derived.dataset.antenas,
        MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
        idx1,
      ),
    ).toEqual(
      groupColocatedAntennasForMap(
        derived.dataset.antenas,
        MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
      ),
    );

    // Invalidación automática al recibir un liveDelta que modifica dataset.antenas
    const bandPatch = {
      id: canonicalAnt.id,
      gid: canonicalAnt.gid,
      bandas: ['700 MHz', '1800 MHz', '3500 MHz'],
      frecuencias: [
        '758.00 - 788.40',
        '1805.10 - 1825.10',
        '3460.00 - 3600.00',
      ],
      concesiones: [],
      bandsScannedAt: '2026-04-02T00:00:00Z',
    };
    const mergedWithDelta = mergeLiveDeltaIntoAntenasDataset(baseDataset, {
      scanId: 'scan-test-1',
      deltaSeq: 1,
      recordNovedades: false,
      previousScanAt: '2026-04-01T00:00:00Z',
      updatedAt: '2026-04-02T00:00:00Z',
      completedDatasetUpdatedAt: '',
      newAntennas: [],
      bandPatchesById: new Map([[canonicalAnt.id, bandPatch]]),
      bandPatchesByGid: new Map([[canonicalAnt.gid, bandPatch]]),
      novedades: [],
      removedAntennaIds: new Set<string>(),
      eliminaciones: [],
    });
    const derivedAfterDelta = buildDerivedAntenasStructures(mergedWithDelta);
    expect(derivedAfterDelta.colocatedSiteIndex).not.toBe(idx1);
    expect(derivedAfterDelta.colocatedSiteIndex.baseAntenas).toBe(
      derivedAfterDelta.dataset.antenas,
    );
    expect(derivedAfterDelta.bandCodeMasksById.get(canonicalAnt.id)).toBe(
      derivedAfterDelta.bandCodeMasks[0],
    );
    expect(derivedAfterDelta.bandCodeMasksById.get(canonicalAnt.id)).not.toBe(
      derived.bandCodeMasksById.get(canonicalAnt.id),
    );
  });

  it('mantiene las garantías estáticas de Paquete D en AntenasMap.tsx (sin getStyle/isStyleLoaded/styleimagemissing/load duplicado, bandas visibles a cualquier zoom, sin clustering en UNICO y selección con memberIdsPipe)', () => {
    expect(antenasMapRawSource).not.toMatch(/\bgetStyle\(/);
    expect(antenasMapRawSource).not.toMatch(/\bisStyleLoaded\(/);
    expect(antenasMapRawSource).not.toContain('styleimagemissing');
    expect(antenasMapRawSource).not.toMatch(/map\.on\(\s*['"]load['"]/);
    const bandLayerMatch = antenasMapRawSource.match(
      /map\.addLayer\(\{\s*id:\s*LAYER_UNCLUSTERED_BANDS,[\s\S]*?\}\);/,
    );
    expect(bandLayerMatch).not.toBeNull();
    expect(bandLayerMatch?.[0]).not.toMatch(/\bminzoom\s*:/);
    expect(bandLayerMatch?.[0]).not.toMatch(/\bmaxzoom\s*:/);
    expect(bandLayerMatch?.[0]).toMatch(/'icon-allow-overlap':\s*true/);
    expect(bandLayerMatch?.[0]).toMatch(/'icon-ignore-placement':\s*true/);
    expect(antenasMapRawSource).toMatch(
      /map\.addSource\(UNICO_PROJECTS_SOURCE_ID,\s*\{[\s\S]*?cluster:\s*false,/,
    );
    expect(antenasMapRawSource).toMatch(
      /map\.addSource\(UNICO_BACKHAUL_SOURCE_ID,\s*\{[\s\S]*?cluster:\s*false,/,
    );
    expect(antenasMapRawSource).toContain('memberIdsPipe');
  });

  it('coloca @media (prefers-reduced-motion: reduce) para .filter-sidebar y .desktop-floating-controls estrictamente después de todas sus reglas transition en src/styles/index.css', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const indexCssSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );

    const reducedMotionMatches = Array.from(
      indexCssSource.matchAll(
        /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)\s*\{(?:[^{}]|\{[^{}]*\})*\.filter-sidebar\s*,\s*\.desktop-floating-controls(?:\s*,\s*[^{]+)?\s*\{[^{}]*transition:\s*none;[^{}]*\}(?:[^{}]|\{[^{}]*\})*\}/g,
      ),
    );
    expect(reducedMotionMatches.length).toBeGreaterThanOrEqual(1);
    const lastReducedMotionMatch =
      reducedMotionMatches[reducedMotionMatches.length - 1];
    const reducedMotionIndex = lastReducedMotionMatch.index ?? -1;
    expect(reducedMotionIndex).toBeGreaterThan(0);

    const sidebarTransitionMatches = Array.from(
      indexCssSource.matchAll(
        /(?:^|[}\s,])\.filter-sidebar(?:[.:][^{,\s]+)*\s*\{[^{}]*transition:(?!\s*none\b)[^;]+;/g,
      ),
    );
    const floatingControlsTransitionMatches = Array.from(
      indexCssSource.matchAll(
        /(?:^|[}\s,])\.desktop-floating-controls(?:[.:][^{,\s]+)*\s*\{[^{}]*transition:(?!\s*none\b)[^;]+;/g,
      ),
    );

    expect(sidebarTransitionMatches.length).toBeGreaterThanOrEqual(2);
    expect(floatingControlsTransitionMatches.length).toBeGreaterThanOrEqual(1);

    const lastSidebarTransitionIndex =
      sidebarTransitionMatches[sidebarTransitionMatches.length - 1].index ?? -1;
    const lastFloatingControlsTransitionIndex =
      floatingControlsTransitionMatches[
        floatingControlsTransitionMatches.length - 1
      ].index ?? -1;

    expect(reducedMotionIndex).toBeGreaterThan(lastSidebarTransitionIndex);
    expect(reducedMotionIndex).toBeGreaterThan(
      lastFloatingControlsTransitionIndex,
    );

    const cssAfterReducedMotion = indexCssSource.slice(
      reducedMotionIndex + lastReducedMotionMatch[0].length,
    );
    expect(cssAfterReducedMotion).not.toMatch(
      /\.(?:filter-sidebar|desktop-floating-controls)\b[^{]*\{[^{}]*transition:/,
    );
  });
});

describe('Paquete B — Caché compartida (baseData, liveDelta), searchIndex perezoso estricto, omisión concesiones y blindaje compareBandLabels', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('comparte referencias idénticas de mergedData y derived entre múltiples consumidores y deltas no-op, y desactiva cálculos/fetch con enabled: false', () => {
    const base = parseCustomAntenasJson(createSampleCustomDataset());
    const noDeltaA = getSharedMergedAndDerivedForBaseAndDelta(base, null);
    const noDeltaB = getSharedMergedAndDerivedForBaseAndDelta(base, undefined);

    expect(Object.is(noDeltaA, noDeltaB)).toBe(true);
    expect(Object.is(noDeltaA.mergedData, noDeltaB.mergedData)).toBe(true);
    expect(Object.is(noDeltaA.derived, noDeltaB.derived)).toBe(true);

    const noOpDelta = accumulateLiveDeltaChunks(
      [
        {
          schemaVersion: 2,
          scanId: 'scan-noop-cache',
          seq: 1,
          chunkIndex: 0,
          isTail: true,
          updatedAt: base.updatedAt,
          recordNovedades: false,
          previousScanAt: base.updatedAt,
          replacesNewAntennas: false,
          newAntennas: [],
          bandPatches: [],
          novedades: [],
        },
      ],
      'scan-noop-cache',
    );
    const noOpRes = getSharedMergedAndDerivedForBaseAndDelta(base, noOpDelta);
    expect(Object.is(noOpRes.mergedData, noDeltaA.mergedData)).toBe(true);
    expect(Object.is(noOpRes.derived, noDeltaA.derived)).toBe(true);

    const activeDelta = accumulateLiveDeltaChunks(
      [
        {
          schemaVersion: 2,
          scanId: 'scan-active-cache',
          seq: 2,
          chunkIndex: 0,
          isTail: true,
          updatedAt: '2026-11-30T12:00:00Z',
          recordNovedades: true,
          previousScanAt: base.updatedAt,
          replacesNewAntennas: false,
          newAntennas: [
            {
              id: 'DIGI SPAIN TELECOM, S.L.U. - 998877',
              gid: '998877',
              op: 'digi',
              opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
              lat: 40.42,
              lon: -3.71,
              dir: 'CALLE CACHE 1',
              mun: 'MADRID',
              prov: 'MADRID',
              bandas: ['3500 MHz'],
            },
          ],
          bandPatches: [],
          novedades: [],
        },
      ],
      'scan-active-cache',
    );
    const activeA = getSharedMergedAndDerivedForBaseAndDelta(base, activeDelta);
    const activeB = getSharedMergedAndDerivedForBaseAndDelta(base, activeDelta);
    expect(Object.is(activeA, activeB)).toBe(true);
    expect(Object.is(activeA.mergedData, activeB.mergedData)).toBe(true);
    expect(Object.is(activeA.derived, activeB.derived)).toBe(true);
    expect(activeA.derived).not.toBe(noDeltaA.derived);
    expect(activeA.mergedData.total).toBe(base.total + 1);

    // Múltiples componentes llamando a useAntenasData() reciben exactamente la misma referencia en memoria
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    queryClient.setQueryData(['antenas-dataset'], base);

    const captured: Array<ReturnType<typeof useAntenasData>> = [];
    function HookReader(props: { enabled?: boolean }) {
      captured.push(useAntenasData({ enabled: props.enabled }));
      return createElement('div', null, 'ok');
    }

    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          'div',
          null,
          createElement(HookReader, { enabled: true }),
          createElement(HookReader, { enabled: true }),
          createElement(HookReader, { enabled: false }),
        ),
      ),
    );

    expect(captured).toHaveLength(3);
    expect(Object.is(captured[0].data, captured[1].data)).toBe(true);
    expect(Object.is(captured[0].derived, captured[1].derived)).toBe(true);
    expect(captured[2].data).toBeUndefined();
    expect(captured[2].derived).toBeNull();
    expect(captured[2].isLoading).toBe(false);

    // Sin caché previa y con enabled: false -> 0 peticiones fetch a antenas.json
    const emptyClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    const disabledCaptured: Array<ReturnType<typeof useAntenasData>> = [];
    function DisabledReader() {
      disabledCaptured.push(useAntenasData({ enabled: false }));
      return createElement('div', null, 'disabled');
    }
    renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: emptyClient },
        createElement(DisabledReader),
      ),
    );
    expect(disabledCaptured).toHaveLength(1);
    expect(disabledCaptured[0].data).toBeUndefined();
    expect(disabledCaptured[0].derived).toBeNull();
    expect(disabledCaptured[0].isLoading).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('construye derived.searchIndex de forma estrictamente perezosa y nunca dispara el getter sin texto de búsqueda', () => {
    const dataset = parseCustomAntenasJson(createSampleCustomDataset());
    const derived = buildDerivedAntenasStructures(dataset);

    const descriptor = Object.getOwnPropertyDescriptor(derived, 'searchIndex');
    expect(typeof descriptor?.get).toBe('function');

    let getterCalls = 0;
    const originalGet = descriptor!.get!;
    Object.defineProperty(derived, 'searchIndex', {
      configurable: true,
      enumerable: true,
      get() {
        getterCalls += 1;
        return originalGet.call(this);
      },
    });

    // Filtros sin texto (vacío, espacios o coordenadas WGS84) no deben disparar el getter
    const filteredByOp = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: ['movistar'],
    });
    expect(filteredByOp.length).toBeGreaterThan(0);

    filterAntenas({
      derived,
      searchQuery: '   ',
      selectedProvince: 'MADRID',
      activeOperators: [...OPERATOR_ORDER],
    });
    filterAntenas({
      derived,
      searchQuery: '40.4168, -3.7038',
      selectedProvince: 'MADRID',
      activeOperators: [...OPERATOR_ORDER],
    });

    computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      selectedProvince: 'MADRID',
      activeOperators: ['movistar'],
    });
    computeMapFilterFacetCounts({
      derived,
      searchQuery: '40.4168, -3.7038',
      selectedProvince: '',
      activeOperators: ['movistar'],
    });
    expect(getterCalls).toBe(0);

    // Primera búsqueda textual real: dispara el getter una sola vez y cachea el índice
    const textMatches = filterAntenas({
      derived,
      searchQuery: 'alcala de henares',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
    });
    expect(textMatches.length).toBe(1);
    expect(getterCalls).toBe(1);

    const facetMatches = computeMapFilterFacetCounts({
      derived,
      searchQuery: 'alcala de henares',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
    });
    expect(facetMatches.operatorCounts.orange).toBe(1);
    expect(getterCalls).toBe(2);

    // En una instancia nueva, lecturas sucesivas de derived.searchIndex devuelven el mismo array cacheado
    const freshDerived = buildDerivedAntenasStructures(dataset);
    const firstIndex = freshDerived.searchIndex;
    const secondIndex = freshDerived.searchIndex;
    expect(Object.is(firstIndex, secondIndex)).toBe(true);
    expect(firstIndex.length).toBe(freshDerived.dataset.antenas.length);
  });

  it('omite concesiones en computeAntennaRfBandMask cuando frecuencias.length > 0 y conserva el respaldo de concesiones cuando frecuencias falta o está vacío', () => {
    const maskFromFrecuenciasOnly = computeAntennaRfBandMask({
      frecuencias: ['758.00 - 768.00'],
      concesiones: [{ ref: 'CONC-3500', freq: '3500.00 - 3600.00' }],
    });
    const maskExpectedN28 = computeAntennaRfBandMask({
      frecuencias: ['758.00 - 768.00'],
    });
    expect(maskFromFrecuenciasOnly).toBe(maskExpectedN28);
    expect(
      resolveAntennaRfBandCodes({
        frecuencias: ['758.00 - 768.00'],
        concesiones: [{ ref: 'CONC-3500', freq: '3500.00 - 3600.00' }],
      }),
    ).toEqual(['N28']);

    const maskFromEmptyFrecuencias = computeAntennaRfBandMask({
      frecuencias: [],
      concesiones: [{ ref: 'CONC-3500', freq: '3500.00 - 3600.00' }],
    });
    const maskFromMissingFrecuencias = computeAntennaRfBandMask({
      concesiones: [{ ref: 'CONC-3500', freq: '3500.00 - 3600.00' }],
    });
    expect(maskFromEmptyFrecuencias).toBeGreaterThan(0);
    expect(maskFromEmptyFrecuencias).toBe(maskFromMissingFrecuencias);
    expect(
      resolveAntennaRfBandCodes({
        frecuencias: [],
        concesiones: [{ ref: 'CONC-3500', freq: '3500.00 - 3600.00' }],
      }),
    ).toEqual(['N78']);
  });

  it('mantiene ordenación determinista sin NaN en compareBandLabels con etiquetas no numéricas duplicadas y acelera isXferaLegalEntity / colocatedSiteIndex sin romper defensas', () => {
    const sameNonNumeric = compareBandLabels('Unknown Band', 'Unknown Band');
    expect(Number.isNaN(sameNonNumeric)).toBe(false);
    expect(sameNonNumeric).toBe(0);
    expect(compareBandLabels('Alpha Band', 'Zeta Band')).toBeLessThan(0);
    expect(compareBandLabels('Zeta Band', 'Alpha Band')).toBeGreaterThan(0);

    const sorted = [
      'Unknown Band',
      '3500 MHz',
      'Unknown Band',
      '700 MHz',
      'Alpha Band',
    ].sort(compareBandLabels);
    expect(sorted).toEqual([
      '700 MHz',
      '3500 MHz',
      'Alpha Band',
      'Unknown Band',
      'Unknown Band',
    ]);

    // Caché isXferaLegalEntity devuelve resultados consistentes en llamadas repetidas
    expect(isXferaLegalEntity('XFERA MÓVILES, S.A.U.')).toBe(true);
    expect(isXferaLegalEntity('XFERA MÓVILES, S.A.U.')).toBe(true);
    expect(isXferaLegalEntity('ORANGE ESPAGNE, S.A.U.')).toBe(false);
    expect(isXferaLegalEntity('ORANGE ESPAGNE, S.A.U.')).toBe(false);

    // parseCustomAntenasJson + rama rebuildDatasetSummariesWithAntenas y colocatedSiteIndex fast path
    const legacyRaw = createSampleCustomDataset();
    legacyRaw.antenas = [
      {
        ...legacyRaw.antenas[0],
        id: 'XFERA MOVILES, S.A.U. - 555001',
        gid: '555001',
        op: 'masmovil' as unknown as OperatorKey,
        opRaw: 'XFERA MOVILES, S.A.U.',
        bandas: ['26 MHz', '3500 MHz'],
      },
      {
        ...legacyRaw.antenas[1],
        id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 555002',
        gid: '555002',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        bandas: ['700 MHz'],
      },
    ];
    const parsedLegacy = parseCustomAntenasJson(legacyRaw);
    expect(parsedLegacy.antenas[0].op).toBe('orange');
    expect(parsedLegacy.antenas[0].bandas).toEqual(['3500 MHz', '26 GHz']);
    const derivedLegacy = buildDerivedAntenasStructures(parsedLegacy);
    expect(derivedLegacy.colocatedSiteIndex.hasSubsetDefensiveFusionRisk).toBe(
      false,
    );

    // buildColocatedSiteIndex con assumeSubsetDefensiveFusionFree: true sigue protegiendo referencias duplicadas
    const dupAnt = parsedLegacy.antenas[0];
    const dupIndex = buildColocatedSiteIndex(
      [dupAnt, dupAnt],
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
      { assumeSubsetDefensiveFusionFree: true },
    );
    expect(dupIndex.hasSubsetDefensiveFusionRisk).toBe(true);
  });
});

describe('Mapa — FilterPanel: opción "Excluir" debajo de "Exclusivamente" (lógica RF, contadores dinámicos, UI roja y estado)', () => {
  function createExcludeBandsDataset(): AntenasDataset {
    const base = createSampleCustomDataset();
    return {
      ...base,
      total: 10,
      antenas: [
        // 1. Movistar: N78 + B7 (conjunto exacto {N78, B7})
        {
          ...base.antenas[0],
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - EX01',
          gid: 'EX01',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          prov: 'Madrid',
          lat: 40.41,
          lon: -3.70,
          bandas: ['2600 MHz', '3500 MHz'],
          frecuencias: ['2620.00 - 2640.00', '3500.00 - 3600.00'],
        },
        // 2. Movistar: N78 + B7 + B3 (contiene N78 y B7, pero además tiene B3)
        {
          ...base.antenas[0],
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - EX02',
          gid: 'EX02',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          prov: 'Madrid',
          lat: 40.42,
          lon: -3.71,
          bandas: ['1800 MHz', '2600 MHz', '3500 MHz'],
          frecuencias: [
            '1805.00 - 1825.00',
            '2620.00 - 2640.00',
            '3500.00 - 3600.00',
          ],
        },
        // 3. Orange: solo N78
        {
          ...base.antenas[1],
          id: 'ORANGE ESPAGNE, S.A.U. - EX03',
          gid: 'EX03',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          prov: 'Barcelona',
          lat: 41.38,
          lon: 2.17,
          bandas: ['3500 MHz'],
          frecuencias: ['3500.00 - 3600.00'],
        },
        // 4. Orange: solo B7
        {
          ...base.antenas[1],
          id: 'ORANGE ESPAGNE, S.A.U. - EX04',
          gid: 'EX04',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          prov: 'Barcelona',
          lat: 41.39,
          lon: 2.18,
          bandas: ['2600 MHz'],
          frecuencias: ['2620.00 - 2640.00'],
        },
        // 5. Vodafone: solo G9
        {
          ...base.antenas[2],
          id: 'VODAFONE ESPAÑA, S.A.U. - EX05',
          gid: 'EX05',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          prov: 'Sevilla',
          lat: 37.38,
          lon: -5.98,
          bandas: ['900 MHz'],
          frecuencias: ['925.00 - 935.00'],
        },
        // 6. Vodafone: G9 + B20
        {
          ...base.antenas[2],
          id: 'VODAFONE ESPAÑA, S.A.U. - EX06',
          gid: 'EX06',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          prov: 'Sevilla',
          lat: 37.39,
          lon: -5.99,
          bandas: ['800 MHz', '900 MHz'],
          frecuencias: ['791.00 - 801.00', '925.00 - 935.00'],
        },
        // 7. Movistar: solo N28 (estándar 10 MHz)
        {
          ...base.antenas[0],
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - EX07',
          gid: 'EX07',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          prov: 'Madrid',
          lat: 40.43,
          lon: -3.72,
          bandas: ['700 MHz'],
          frecuencias: ['758.00 - 768.00'],
        },
        // 8. Orange: solo N28+ (bloque completo 30 MHz)
        {
          ...base.antenas[1],
          id: 'ORANGE ESPAGNE, S.A.U. - EX08',
          gid: 'EX08',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          prov: 'Barcelona',
          lat: 41.40,
          lon: 2.19,
          bandas: ['700 MHz'],
          frecuencias: ['758.00 - 788.00'],
        },
        // 9. Digi: N28+ + B1
        {
          ...base.antenas[2],
          id: 'DIGI SPAIN TELECOM, S.L. - EX09',
          gid: 'EX09',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.',
          prov: 'Valencia',
          lat: 39.47,
          lon: -0.37,
          bandas: ['700 MHz', '2100 MHz'],
          frecuencias: ['758.00 - 788.00', '2110.00 - 2130.00'],
        },
        // 10. Movistar: sin bandas RF registradas (antMask === 0)
        {
          ...base.antenas[0],
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - EX10',
          gid: 'EX10',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          prov: 'Madrid',
          lat: 40.44,
          lon: -3.73,
          bandas: [],
          frecuencias: [],
          concesiones: [],
        },
      ],
    };
  }

  it('aplica OR negado con Excluir solo, conjunto exacto negado con Excluir + Exclusivamente, oculta antenas sin bandas y preserva la simetría N28/N28+', () => {
    const derived = buildDerivedAntenasStructures(createExcludeBandsDataset());

    const queryGids = (
      selectedBands: string[],
      exclusiveBands: boolean,
      excludeBands: boolean,
      activeOperators: OperatorKey[] = [...OPERATOR_ORDER],
    ) =>
      filterAntenas({
        derived,
        searchQuery: '',
        selectedProvince: '',
        activeOperators,
        selectedBands,
        exclusiveBands,
        excludeBands,
      }).map((a) => a.gid);

    // 1. Sin bandas seleccionadas, Excluir = true no filtra ni oculta antenas sin bandas
    expect(queryGids([], false, true)).toEqual([
      'EX01',
      'EX02',
      'EX03',
      'EX04',
      'EX05',
      'EX06',
      'EX07',
      'EX08',
      'EX09',
      'EX10',
    ]);
    expect(matchesRfBandMask(0, 0, false, true)).toBe(true);
    expect(matchesRfBandMask(0, 1 << 9, false, true)).toBe(false);
    expect(matchesRfBandMask(0, 1 << 9, true, true)).toBe(false);

    // 2. Excluir solo (OR negado): marcar N78 y B7 quita EX01 (N78+B7), EX02 (N78+B7+B3), EX03 (N78), EX04 (B7) y EX10 (sin bandas)
    expect(queryGids(['N78', 'B7'], false, true)).toEqual([
      'EX05',
      'EX06',
      'EX07',
      'EX08',
      'EX09',
    ]);

    // 3. Excluir + Exclusivamente (conjunto exacto negado):
    //    - N78 + B7 oculta EX01 (exactamente N78+B7) y EX10 (sin bandas), pero mantiene EX02 (N78+B7+B3), EX03 (solo N78), EX04 (solo B7), etc.
    expect(queryGids(['N78', 'B7'], true, true)).toEqual([
      'EX02',
      'EX03',
      'EX04',
      'EX05',
      'EX06',
      'EX07',
      'EX08',
      'EX09',
    ]);
    //    - Solo G9 oculta EX05 (solo G9) y EX10 (sin bandas), pero mantiene EX06 (G9+B20)
    expect(queryGids(['G9'], true, true)).toEqual([
      'EX01',
      'EX02',
      'EX03',
      'EX04',
      'EX06',
      'EX07',
      'EX08',
      'EX09',
    ]);

    // 4. Simetría N28 / N28+ al excluir:
    //    - N28 sin Exclusivamente excluye tanto N28 (EX07) como N28+ (EX08, EX09) y sin bandas (EX10)
    expect(queryGids(['N28'], false, true)).toEqual([
      'EX01',
      'EX02',
      'EX03',
      'EX04',
      'EX05',
      'EX06',
    ]);
    //    - N28+ sin Exclusivamente excluye solo N28+ (EX08, EX09) y sin bandas (EX10), manteniendo N28 estándar (EX07)
    expect(queryGids(['N28+'], false, true)).toEqual([
      'EX01',
      'EX02',
      'EX03',
      'EX04',
      'EX05',
      'EX06',
      'EX07',
    ]);
    //    - N28 + Exclusivamente + Excluir oculta solo N28 (EX07), solo N28+ (EX08) y sin bandas (EX10), manteniendo N28+ + B1 (EX09)
    expect(queryGids(['N28'], true, true)).toEqual([
      'EX01',
      'EX02',
      'EX03',
      'EX04',
      'EX05',
      'EX06',
      'EX09',
    ]);
    //    - N28+ + Exclusivamente + Excluir oculta solo N28+ (EX08) y sin bandas (EX10), manteniendo solo N28 (EX07) y N28+ + B1 (EX09)
    expect(queryGids(['N28+'], true, true)).toEqual([
      'EX01',
      'EX02',
      'EX03',
      'EX04',
      'EX05',
      'EX06',
      'EX07',
      'EX09',
    ]);
    //    - N28 y N28+ juntos + Exclusivamente + Excluir oculta solo N28+ (EX08) y sin bandas (EX10)
    expect(queryGids(['N28', 'N28+'], true, true)).toEqual([
      'EX01',
      'EX02',
      'EX03',
      'EX04',
      'EX05',
      'EX06',
      'EX07',
      'EX09',
    ]);

    // 5. Combinación con filtro de operadoras: excluir N78 en Movistar deja únicamente EX07 (N28)
    expect(queryGids(['N78'], false, true, ['movistar'])).toEqual(['EX07']);

    // 6. matchesAntennaBandsFilter directo (tanto con array de bandas como con AntennaRecord)
    expect(
      matchesAntennaBandsFilter(['3500 MHz', '2600 MHz'], ['N78', 'B7'], false, true),
    ).toBe(false);
    expect(
      matchesAntennaBandsFilter(['3500 MHz', '2600 MHz', '1800 MHz'], ['N78', 'B7'], true, true),
    ).toBe(true);
    expect(
      matchesAntennaBandsFilter([], ['N78'], false, true),
    ).toBe(false);
    expect(
      matchesAntennaBandsFilter(derived.dataset.antenas[7], ['N28'], false, true),
    ).toBe(false);
    expect(
      matchesAntennaBandsFilter(derived.dataset.antenas[6], ['N28+'], false, true),
    ).toBe(true);
  });

  it('actualiza los contadores dinámicos (operadoras, comunidades y provincias) en computeMapFilterFacetCounts con excludeBands activo', () => {
    const derived = buildDerivedAntenasStructures(createExcludeBandsDataset());

    // Excluir N78 y B7 (OR negado): quedan EX05 (VF Sevilla), EX06 (VF Sevilla), EX07 (Movistar Madrid), EX08 (Orange Barcelona), EX09 (Digi Valencia)
    const facetsExcludeOr = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: ['N78', 'B7'],
      exclusiveBands: false,
      excludeBands: true,
    });
    expect(facetsExcludeOr.operatorCounts).toEqual({
      movistar: 1,
      orange: 1,
      vodafone: 2,
      digi: 1,
      otros: 0,
    });
    expect(facetsExcludeOr.provinceCounts.get('Madrid')).toBe(1);
    expect(facetsExcludeOr.provinceCounts.get('Barcelona')).toBe(1);
    expect(facetsExcludeOr.provinceCounts.get('Sevilla')).toBe(2);
    expect(facetsExcludeOr.provinceCounts.get('Valencia')).toBe(1);
    expect(facetsExcludeOr.comunidadCounts.get('Comunidad de Madrid')).toBe(1);
    expect(facetsExcludeOr.comunidadCounts.get('Cataluña')).toBe(1);
    expect(facetsExcludeOr.comunidadCounts.get('Andalucía')).toBe(2);
    expect(facetsExcludeOr.comunidadCounts.get('Comunidad Valenciana')).toBe(1);
    // Los conteos por banda muestran el total disponible en las operadoras/territorio seleccionados
    const n78Facet = facetsExcludeOr.availableBands.find((b) => b.band === 'N78');
    expect(n78Facet?.count).toBe(3);

    // Excluir + Exclusivamente con N78 y B7: solo se ocultan EX01 (Movistar Madrid) y EX10 (sin bandas)
    const facetsExcludeExact = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: ['N78', 'B7'],
      exclusiveBands: true,
      excludeBands: true,
    });
    expect(facetsExcludeExact.operatorCounts).toEqual({
      movistar: 2,
      orange: 3,
      vodafone: 2,
      digi: 1,
      otros: 0,
    });
    expect(facetsExcludeExact.provinceCounts.get('Madrid')).toBe(2);
    expect(facetsExcludeExact.provinceCounts.get('Barcelona')).toBe(3);
  });

  it('renderiza la fila de "Excluir" debajo de "Exclusivamente" en FilterPanel SSR con acento rojo en la casilla y píldoras seleccionadas, y verifica CSS, WorkspaceProvider y MapaView', async () => {
    const derived = buildDerivedAntenasStructures(createExcludeBandsDataset());

    const renderPanel = (overrides: Partial<Parameters<typeof FilterPanel>[0]> = {}) =>
      renderToStaticMarkup(
        createElement(FilterPanel, {
          derived,
          filteredAntenas: derived.dataset.antenas,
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
          selectedBands: ['N78', 'B7'],
          onToggleBand: () => {},
          onClearBands: () => {},
          exclusiveBands: false,
          onExclusiveBandsChange: () => {},
          excludeBands: false,
          onExcludeBandsChange: () => {},
          onlyUnicoDeclared: false,
          onOnlyUnicoDeclaredChange: () => {},
          unicoDeclaredCount: 10,
          unicoStatus: 'ready',
          activeOperators: [...OPERATOR_ORDER],
          onToggleOperator: () => {},
          onSelectAllOperators: () => {},
          onClearAllOperators: () => {},
          hasActiveFilters: true,
          onResetFilters: () => {},
          onFlyTo: () => {},
          ...overrides,
        }),
      );

    // 1. Modo normal (excludeBands = false): fila nueva .bands-exclude-actions-row con grupo U | ∉ | Y, píldoras en azul sin is-exclude
    const normalHtml = renderPanel({ excludeBands: false });
    const afterActionsRow = normalHtml.split('class="bands-actions-row"')[1] ?? '';
    const bandsSectionRest = afterActionsRow.split('</section>')[0] ?? '';
    const afterBandsSection = afterActionsRow.split('</section>')[1] ?? '';

    expect(bandsSectionRest).toContain('class="bands-exclude-actions-row"');
    expect(bandsSectionRest).toContain('class="band-mode-toggles-group"');
    expect(bandsSectionRest).toContain('id="filter-bands-exclusive-checkbox"');
    expect(bandsSectionRest).toContain('id="filter-bands-exclude-checkbox"');
    expect(bandsSectionRest).toContain('id="filter-bands-match-all-checkbox"');
    expect(bandsSectionRest).toContain('>U<');
    expect(bandsSectionRest).toContain('>\u2209<');
    expect(bandsSectionRest).toContain('>Y<');
    expect(bandsSectionRest.indexOf('class="bands-exclude-actions-row"')).toBeLessThan(
      bandsSectionRest.indexOf('id="filter-bands-exclusive-checkbox"'),
    );
    expect(bandsSectionRest.indexOf('id="filter-bands-exclusive-checkbox"')).toBeLessThan(
      bandsSectionRest.indexOf('id="filter-bands-exclude-checkbox"'),
    );
    expect(bandsSectionRest.indexOf('id="filter-bands-exclude-checkbox"')).toBeLessThan(
      bandsSectionRest.indexOf('id="filter-bands-match-all-checkbox"'),
    );
    expect(bandsSectionRest.indexOf('id="sidebar-collapse-btn"')).toBeLessThan(
      bandsSectionRest.indexOf('id="filter-bands-exclude-checkbox"'),
    );
    expect(afterBandsSection).not.toContain('<section');
    expect(normalHtml).toContain('id="filter-band-n78" class="band-filter-pill is-active"');
    expect(normalHtml).not.toContain('band-filter-pill is-active is-exclude');
    expect(normalHtml).not.toContain('bands-exclude-row is-active');

    // 2. Modo excluir activo (excludeBands = true): casilla Excluir y píldoras seleccionadas en rojo (is-exclude), píldoras no seleccionadas sin is-exclude
    const excludeFiltered = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: ['N78', 'B7'],
      exclusiveBands: false,
      excludeBands: true,
    });
    const excludeHtml = renderPanel({
      filteredAntenas: excludeFiltered,
      excludeBands: true,
    });
    expect(excludeHtml).toContain('bands-exclude-row band-mode-toggle-btn band-mode-toggle-exclude is-active');
    expect(excludeHtml).toMatch(
      /id="filter-bands-exclude-checkbox" type="checkbox" class="bands-exclusive-checkbox bands-exclude-checkbox band-mode-toggle-checkbox"[^>]*checked=""/,
    );
    expect(excludeHtml).toContain('id="filter-band-n78" class="band-filter-pill is-active is-exclude"');
    expect(excludeHtml).toContain('id="filter-band-b7" class="band-filter-pill is-active is-exclude"');
    expect(excludeHtml).toContain('id="filter-band-g9" class="band-filter-pill"');
    // Fallback facet counts en FilterPanel reflejan la exclusión: Movistar baja a 1 antena
    const movistarPillHtml = excludeHtml.split('id="filter-op-movistar"')[1]?.split('</button>')[0] ?? '';
    expect(movistarPillHtml).toContain('<span class="operator-pill-count">1</span>');

    // 3. Combinación Excluir + Exclusivamente ambos marcados a la vez
    const bothHtml = renderPanel({
      exclusiveBands: true,
      excludeBands: true,
    });
    expect(bothHtml).toContain('band-mode-toggle-exclusive is-active');
    expect(bothHtml).toContain('band-mode-toggle-exclude is-active');
    expect(bothHtml).toContain('ocultar solo antenas con exactamente las bandas marcadas');

    // 4. Verificación de estilos rojos (claro y oscuro) y conexión en WorkspaceProvider, useWorkspace y MapaView
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const indexCssSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );
    const workspaceProviderSource = readFileSync(
      new URL('./WorkspaceProvider.tsx', import.meta.url),
      'utf-8',
    );
    const useWorkspaceSource = readFileSync(
      new URL('./useWorkspace.ts', import.meta.url),
      'utf-8',
    );
    const mapaViewSource = readFileSync(
      new URL('../views/MapaView.tsx', import.meta.url),
      'utf-8',
    );

    expect(indexCssSource).toMatch(/\.band-filter-pill\.is-active\.is-exclude\s*\{[^}]*#dc2626/s);
    expect(indexCssSource).toMatch(/\[data-theme='dark'\]\s+\.band-filter-pill\.is-active\.is-exclude\s*\{[^}]*#f87171/s);
    expect(indexCssSource).toMatch(/\.bands-exclude-actions-row\s*\{[^}]*display:\s*flex;/s);
    expect(indexCssSource).toMatch(/\.bands-exclude-checkbox\s*\{[^}]*accent-color:\s*#dc2626;/s);
    expect(indexCssSource).toMatch(/\.bands-exclusive-row\.bands-exclude-row\.is-active\s*\{[^}]*border-color:\s*#dc2626;/s);
    expect(indexCssSource).toMatch(/\[data-theme='dark'\]\s+\.bands-exclusive-row\.bands-exclude-row\.is-active\s*\{[^}]*border-color:\s*#ef4444;/s);

    expect(useWorkspaceSource).toContain('excludeBands: boolean;');
    expect(useWorkspaceSource).toContain('setExcludeBands: (exclude: boolean) => void;');
    expect(workspaceProviderSource).toContain('const [excludeBands, setExcludeBands] = useState<boolean>(false);');
    expect(workspaceProviderSource).toContain('setExcludeBands(false);');
    expect(workspaceProviderSource).toContain('excludeBands ||');
    expect(mapaViewSource).toContain('excludeBands={excludeBands}');
    expect(mapaViewSource).toContain('onExcludeBandsChange={setExcludeBands}');
  });

  it('modo "Y" (matchAllBands): evalúa 0/1/múltiples bandas, combina con Excluir, respeta precedencia con Exclusivamente, simetría N28/N28+, alcances temporales, facetas y cableado', async () => {
    const derived = buildDerivedAntenasStructures(createExcludeBandsDataset());

    const queryGids = (
      selectedBands: string[],
      options: {
        exclusiveBands?: boolean;
        matchAllBands?: boolean;
        excludeBands?: boolean;
        activeOperators?: OperatorKey[];
        onlyNovedades?: boolean;
        novedadesMatchedIds?: ReadonlySet<string>;
        novedadBandMaskById?: ReadonlyMap<string, number>;
        yearMatchedIds?: ReadonlySet<string>;
        yearBandMaskById?: ReadonlyMap<string, number>;
      } = {},
    ) =>
      filterAntenas({
        derived,
        searchQuery: '',
        selectedProvince: '',
        activeOperators: options.activeOperators ?? [...OPERATOR_ORDER],
        selectedBands,
        exclusiveBands: options.exclusiveBands ?? false,
        matchAllBands: options.matchAllBands ?? false,
        excludeBands: options.excludeBands ?? false,
        onlyNovedades: options.onlyNovedades,
        novedadesMatchedIds: options.novedadesMatchedIds,
        novedadBandMaskById: options.novedadBandMaskById,
        yearMatchedIds: options.yearMatchedIds,
        yearBandMaskById: options.yearBandMaskById,
      }).map((a) => a.gid);

    // 1. 0 bandas seleccionadas: no aplica filtro (incluye EX10 sin bandas)
    expect(queryGids([], { matchAllBands: true })).toEqual([
      'EX01',
      'EX02',
      'EX03',
      'EX04',
      'EX05',
      'EX06',
      'EX07',
      'EX08',
      'EX09',
      'EX10',
    ]);
    expect(queryGids([], { matchAllBands: true, excludeBands: true })).toEqual(
      queryGids([], { matchAllBands: true }),
    );
    expect(matchesRfBandMask(0, 0, false, false, true)).toBe(true);
    expect(matchesRfBandMask(0, 0, false, true, true)).toBe(true);

    // 2. 1 banda seleccionada: equivale a OR (contiene esa banda aunque tenga otras)
    expect(queryGids(['N78'], { matchAllBands: true })).toEqual([
      'EX01',
      'EX02',
      'EX03',
    ]);
    expect(queryGids(['N28'], { matchAllBands: true })).toEqual([
      'EX07',
      'EX08',
      'EX09',
    ]);
    expect(queryGids(['N28+'], { matchAllBands: true })).toEqual([
      'EX08',
      'EX09',
    ]);

    // 3. Múltiples bandas: exige TODAS las seleccionadas, permitiendo bandas adicionales
    //    EX01 (N78+B7) y EX02 (N78+B7+B3) cumplen; EX03 (solo N78) y EX04 (solo B7) no
    expect(queryGids(['N78', 'B7'], { matchAllBands: true })).toEqual([
      'EX01',
      'EX02',
    ]);
    expect(queryGids(['N78', 'B7', 'B3'], { matchAllBands: true })).toEqual([
      'EX02',
    ]);
    expect(queryGids(['N78', 'G9'], { matchAllBands: true })).toEqual([]);

    // 4. Simetría N28 / N28+ con matchAllBands
    expect(queryGids(['N28', 'B1'], { matchAllBands: true })).toEqual(['EX09']);
    expect(queryGids(['N28+', 'B1'], { matchAllBands: true })).toEqual(['EX09']);
    expect(queryGids(['N28', 'N28+'], { matchAllBands: true })).toEqual([
      'EX08',
      'EX09',
    ]);
    expect(queryGids(['N28', 'N28+', 'B1'], { matchAllBands: true })).toEqual([
      'EX09',
    ]);

    // 5. matchAllBands + excludeBands: oculta las que tienen TODAS (y EX10 sin bandas),
    //    mantiene las que solo tienen un subconjunto o bandas distintas
    expect(
      queryGids(['N78', 'B7'], { matchAllBands: true, excludeBands: true }),
    ).toEqual(['EX03', 'EX04', 'EX05', 'EX06', 'EX07', 'EX08', 'EX09']);
    expect(
      queryGids(['N28', 'B1'], { matchAllBands: true, excludeBands: true }),
    ).toEqual(['EX01', 'EX02', 'EX03', 'EX04', 'EX05', 'EX06', 'EX07', 'EX08']);
    expect(matchesRfBandMask(0, 1 << 9, false, false, true)).toBe(false);
    expect(matchesRfBandMask(0, 1 << 9, false, true, true)).toBe(false);

    // 6. Precedencia determinista si exclusiveBands y matchAllBands llegan ambos a true:
    //    prevalece exclusiveBands (igualdad exacta es más estricta que "Y")
    expect(
      queryGids(['N78', 'B7'], { exclusiveBands: true, matchAllBands: true }),
    ).toEqual(['EX01']);
    expect(
      queryGids(['N78', 'B7'], {
        exclusiveBands: true,
        matchAllBands: true,
        excludeBands: true,
      }),
    ).toEqual(['EX02', 'EX03', 'EX04', 'EX05', 'EX06', 'EX07', 'EX08', 'EX09']);

    // 7. matchesAntennaBandsFilter directo con matchAllBands
    expect(
      matchesAntennaBandsFilter(
        ['3500 MHz', '2600 MHz', '1800 MHz'],
        ['N78', 'B7'],
        false,
        false,
        false,
        undefined,
        true,
      ),
    ).toBe(true);
    expect(
      matchesAntennaBandsFilter(
        ['3500 MHz'],
        ['N78', 'B7'],
        false,
        false,
        false,
        undefined,
        true,
      ),
    ).toBe(false);
    expect(
      matchesAntennaBandsFilter(
        ['3500 MHz', '2600 MHz', '1800 MHz'],
        ['N78', 'B7'],
        false,
        true,
        false,
        undefined,
        true,
      ),
    ).toBe(false);
    expect(
      matchesAntennaBandsFilter(
        ['3500 MHz'],
        ['N78', 'B7'],
        false,
        true,
        false,
        undefined,
        true,
      ),
    ).toBe(true);

    // 8. Alcances temporales (novedadBandMaskById y yearBandMaskById)
    const ex01Id = derived.dataset.antenas[0].id;
    const ex02Id = derived.dataset.antenas[1].id;
    const ex03Id = derived.dataset.antenas[2].id;
    const n78Mask = computeAntennaRfBandMask({ bandas: ['3500 MHz'] });
    const n78B7Mask = computeAntennaRfBandMask({ bandas: ['3500 MHz', '2600 MHz'] });
    const n78B7B3Mask = computeAntennaRfBandMask({
      bandas: ['3500 MHz', '2600 MHz', '1800 MHz'],
    });
    const scopedIds = new Set([ex01Id, ex02Id, ex03Id]);
    const novMaskById = new Map<string, number>([
      [ex01Id, n78Mask], // solo N78 en novedades (aunque tenga B7 en total)
      [ex02Id, n78B7B3Mask], // N78 + B7 + B3 en novedades
      [ex03Id, n78Mask], // solo N78
    ]);
    expect(
      queryGids(['N78', 'B7'], {
        matchAllBands: true,
        onlyNovedades: true,
        novedadesMatchedIds: scopedIds,
        novedadBandMaskById: novMaskById,
      }),
    ).toEqual(['EX02']);
    expect(
      queryGids(['N78', 'B7'], {
        matchAllBands: true,
        excludeBands: true,
        onlyNovedades: true,
        novedadesMatchedIds: scopedIds,
        novedadBandMaskById: novMaskById,
      }),
    ).toEqual(['EX01', 'EX03']);

    const yearMaskById = new Map<string, number>([
      [ex01Id, n78B7Mask],
      [ex02Id, n78Mask],
      [ex03Id, 0],
    ]);
    expect(
      queryGids(['N78', 'B7'], {
        matchAllBands: true,
        yearMatchedIds: scopedIds,
        yearBandMaskById: yearMaskById,
      }),
    ).toEqual(['EX01']);
    expect(
      queryGids(['N78', 'B7'], {
        matchAllBands: true,
        excludeBands: true,
        yearMatchedIds: scopedIds,
        yearBandMaskById: yearMaskById,
      }),
      // EX03 tiene fullAntMask !== 0 y scopedAntMask === 0, por lo que no cumple N78+B7 en el rango al excluir.
    ).toEqual(['EX02', 'EX03']);
    expect(
      matchesScopedAntennaBandsFilter(
        n78B7Mask,
        n78Mask,
        buildSelectedRfBandsMask(['N78', 'B7']),
        false,
        false,
        true,
      ),
    ).toBe(false);
    expect(
      matchesScopedAntennaBandsFilter(
        n78B7Mask,
        n78Mask,
        buildSelectedRfBandsMask(['N78', 'B7']),
        false,
        true,
        true,
      ),
    ).toBe(true);
    // Con exclusiveBands + matchAllBands en alcance temporal, prevalece exclusiveBands
    expect(
      matchesScopedAntennaBandsFilter(
        n78B7Mask,
        n78Mask,
        buildSelectedRfBandsMask(['N78', 'B7']),
        true,
        false,
        true,
      ),
    ).toBe(true);

    // 9. Contadores dinámicos (computeMapFilterFacetCounts) bajo matchAllBands y matchAllBands + excludeBands
    const facetsMatchAll = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: ['N78', 'B7'],
      exclusiveBands: false,
      matchAllBands: true,
      excludeBands: false,
    });
    expect(facetsMatchAll.operatorCounts).toEqual({
      movistar: 2,
      orange: 0,
      vodafone: 0,
      digi: 0,
      otros: 0,
    });
    expect(facetsMatchAll.provinceCounts.get('Madrid')).toBe(2);
    expect(facetsMatchAll.provinceCounts.get('Barcelona')).toBeUndefined();
    expect(facetsMatchAll.comunidadCounts.get('Comunidad de Madrid')).toBe(2);
    // Los conteos por banda siguen reflejando el total del ámbito de operadoras/territorio
    expect(
      facetsMatchAll.availableBands.find((b) => b.band === 'N78')?.count,
    ).toBe(3);

    const facetsMatchAllExclude = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: ['N78', 'B7'],
      exclusiveBands: false,
      matchAllBands: true,
      excludeBands: true,
    });
    expect(facetsMatchAllExclude.operatorCounts).toEqual({
      movistar: 1,
      orange: 3,
      vodafone: 2,
      digi: 1,
      otros: 0,
    });
    expect(facetsMatchAllExclude.provinceCounts.get('Madrid')).toBe(1);
    expect(facetsMatchAllExclude.provinceCounts.get('Barcelona')).toBe(3);
    expect(facetsMatchAllExclude.provinceCounts.get('Sevilla')).toBe(2);
    expect(facetsMatchAllExclude.provinceCounts.get('Valencia')).toBe(1);
    expect(
      facetsMatchAllExclude.comunidadCounts.get('Comunidad de Madrid'),
    ).toBe(1);
    expect(facetsMatchAllExclude.comunidadCounts.get('Cataluña')).toBe(3);

    // 10. Cableado y exclusión mutua en useWorkspace, WorkspaceProvider y MapaView
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const useWorkspaceSource = readFileSync(
      new URL('./useWorkspace.ts', import.meta.url),
      'utf-8',
    );
    const workspaceProviderSource = readFileSync(
      new URL('./WorkspaceProvider.tsx', import.meta.url),
      'utf-8',
    );
    const mapaViewSource = readFileSync(
      new URL('../views/MapaView.tsx', import.meta.url),
      'utf-8',
    );

    expect(useWorkspaceSource).toContain('matchAllBands?: boolean;');
    expect(useWorkspaceSource).toContain(
      'setMatchAllBands?: (matchAll: boolean) => void;',
    );
    expect(workspaceProviderSource).toContain(
      'const [matchAllBands, setMatchAllBandsState] = useState<boolean>(false);',
    );
    expect(workspaceProviderSource).toContain('if (exclusive) {');
    expect(workspaceProviderSource).toContain('setMatchAllBandsState(false);');
    expect(workspaceProviderSource).toContain('if (matchAll) {');
    expect(workspaceProviderSource).toContain('setExclusiveBandsState(false);');
    expect(workspaceProviderSource).toContain('matchAllBands ||');
    expect(mapaViewSource).toContain('matchAllBands={matchAllBands}');
    expect(mapaViewSource).toContain('onMatchAllBandsChange={setMatchAllBands}');
  });
});

describe('Bloques 1A y 5B-hooks — Esquema compacto v2, hidratación copy-on-write, paridad real 61.203, live deltas y scanMode/196/60s', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    resetScanProgressInternalCacheForTests();
  });

  it('clasifica rangos comerciales con paridad Python (incluyendo invertidos, 26 GHz, 1500 MHz pasivo sin tocar ALL_RF_BAND_CODES y rechazo de legado ;) y re-exporta los 5 comparadores puros', () => {
    // Re-exportaciones desde useAntenasData.ts intactas
    expect(parseBandMhzSortValue('3500 MHz')).toBe(3500);
    expect(parseBandMhzSortValue('26 GHz')).toBe(26000);
    expect(parseFrequencyRangeSortBounds('25.70 - 26.70')).toEqual([
      25700, 26700,
    ]);
    expect(compareBandLabels('3500 MHz', '26 GHz')).toBeLessThan(0);
    expect(
      compareFrequencyRanges('3460.00 - 3600.00', '25.70 - 26.70'),
    ).toBeLessThan(0);

    // Paridad exacta de classifyCommercialBandFromFrequencyRange con scripts/fetch_antenas.py
    expect(classifyCommercialBandFromFrequencyRange('758.00 - 788.00')).toBe(
      '700 MHz',
    );
    expect(classifyCommercialBandFromFrequencyRange('842.00 - 832.00')).toBe(
      '800 MHz',
    ); // normalización defensiva lo <= hi
    expect(classifyCommercialBandFromFrequencyRange('925.10 - 935.10')).toBe(
      '900 MHz',
    );
    expect(classifyCommercialBandFromFrequencyRange('1452.00 - 1492.00')).toBe(
      '1500 MHz',
    );
    expect(classifyCommercialBandFromFrequencyRange('1805.10 - 1825.10')).toBe(
      '1800 MHz',
    );
    expect(classifyCommercialBandFromFrequencyRange('2110.00 - 2140.00')).toBe(
      '2100 MHz',
    );
    expect(classifyCommercialBandFromFrequencyRange('2575.00 - 2595.00')).toBe(
      '2600 MHz',
    );
    expect(classifyCommercialBandFromFrequencyRange('3460.00 - 3600.00')).toBe(
      '3500 MHz',
    );
    expect(classifyCommercialBandFromFrequencyRange('26.70 - 25.70')).toBe(
      '26 GHz',
    );
    expect(classifyCommercialBandFromFrequencyRange('2300.00 - 2350.00')).toBe(
      '2325 MHz',
    );
    // Decisión Q3: concesiones legacy separadas por ';' se rechazan y 1500 MHz NO entra en ALL_RF_BAND_CODES ni máscara RF
    expect(classifyCommercialBandFromFrequencyRange('900;1800')).toBeNull();
    expect(ALL_RF_BAND_CODES).toHaveLength(11);
    expect(ALL_RF_BAND_CODES as readonly string[]).not.toContain('B32');
    expect(
      computeAntennaRfBandMask({
        bandas: ['1500 MHz'],
        frecuencias: ['1452.00 - 1492.00'],
      }),
    ).toBe(0);

    // deriveBandasAndFrecuenciasFromConcesiones ordena 26 GHz al final y deduplica
    expect(deriveBandasAndFrecuenciasFromConcesiones([])).toEqual({
      bandas: [],
      frecuencias: [],
    });
    const derived = deriveBandasAndFrecuenciasFromConcesiones([
      { ref: 'R-26', freq: '25.70 - 26.70' },
      { ref: 'R-N78', freq: '3460.00 - 3600.00' },
      { ref: 'R-N78-DUP', freq: '3460.00 - 3600.00' },
      { ref: 'R-B20', freq: '832.00 - 842.00' },
      { ref: 'R-1500', freq: '1452.00 - 1492.00' },
    ]);
    expect(derived.bandas).toEqual([
      '800 MHz',
      '1500 MHz',
      '3500 MHz',
      '26 GHz',
    ]);
    expect(derived.frecuencias).toEqual([
      '832.00 - 842.00',
      '1452.00 - 1492.00',
      '3460.00 - 3600.00',
      '25.70 - 26.70',
    ]);

    // hydrateAntennaRecordBands: copy-on-write sobre congelado, vacío [], nunca escaneada undefined, y v1 explícito
    const baseRec = createSampleCustomDataset().antenas[0];
    const frozenV2: AntennaRecord = Object.freeze({
      ...baseRec,
      concesiones: Object.freeze([
        Object.freeze({ ref: 'M-1', freq: '25.70 - 26.70' }),
        Object.freeze({ ref: 'M-2', freq: '3500.00 - 3600.00' }),
      ]) as unknown as AntennaRecord['concesiones'],
    });
    const hydratedV2 = hydrateAntennaRecordBands(frozenV2);
    expect(hydratedV2).not.toBe(frozenV2);
    expect(frozenV2.bandas).toBeUndefined();
    expect(hydratedV2.bandas).toEqual(['3500 MHz', '26 GHz']);
    expect(hydratedV2.frecuencias).toEqual([
      '3500.00 - 3600.00',
      '25.70 - 26.70',
    ]);

    const emptyLegacy = Object.freeze({ ...baseRec, concesiones: [] });
    const hydratedEmpty = hydrateAntennaRecordBands(emptyLegacy);
    expect(hydratedEmpty.bandas).toEqual([]);
    expect(hydratedEmpty.frecuencias).toEqual([]);

    const neverScanned = Object.freeze({ ...baseRec });
    expect(hydrateAntennaRecordBands(neverScanned)).toBe(neverScanned);
    expect(hydrateAntennaRecordBands(neverScanned).bandas).toBeUndefined();

    const explicitV1Unnormalized: AntennaRecord = Object.freeze({
      ...baseRec,
      bandas: ['26 MHz', '3500 MHz'],
      frecuencias: ['3500.00 - 3600.00', '25.70 - 26.70'],
    });
    const hydratedV1 = hydrateAntennaRecordBands(explicitV1Unnormalized);
    expect(hydratedV1.bandas).toEqual(['3500 MHz', '26 GHz']);
    expect(hydratedV1.frecuencias).toEqual([
      '3500.00 - 3600.00',
      '25.70 - 26.70',
    ]);
  });

  it('hidrata v2 copy-on-write en parseCustomAntenasJson y buildDerivedAntenasStructures directa (Object.freeze, fusión previa, bandsPopulatedCount, AntennaInfoCard y exportaciones CSV/GeoJSON/JSON)', () => {
    const sample = createSampleCustomDataset();
    const rawV2: AntenasDataset = {
      ...sample,
      schemaVersion: 2,
      total: 4,
      crawlStats: {
        ...sample.crawlStats,
        cappedAtMaxDepthBoxes: 0,
        failedGids: [],
        stopReason: 'completed',
      },
      antenas: [
        // 0 & 1: dos Vodafone a < 35 m que deben fusionarse conservando bandas hidratadas ANTES de la fusión
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - 700001',
          gid: '700001',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 40.4168,
          lon: -3.7038,
          dir: 'SOL 1',
          mun: 'MADRID',
          prov: 'MADRID',
          concesiones: [{ ref: 'VF-1', freq: '25.70 - 26.70' }],
        },
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - 700002',
          gid: '700002',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 40.41685,
          lon: -3.70382,
          dir: 'SOL 1B',
          mun: 'MADRID',
          prov: 'MADRID',
          concesiones: [{ ref: 'VF-2', freq: '3500.00 - 3600.00' }],
        },
        // 2: estación vacía legacy (concesiones: []) -> "Sin detalle"
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 700003',
          gid: '700003',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          lat: 41.3874,
          lon: 2.1686,
          dir: 'CATALUNYA 1',
          mun: 'BARCELONA',
          prov: 'BARCELONA',
          concesiones: [],
        },
        // 3: estación nunca escaneada (sin concesiones) -> "Sinc. incremental"
        {
          id: 'ORANGE ESPAGNE, S.A.U. - 700004',
          gid: '700004',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 39.4699,
          lon: -0.3763,
          dir: 'AYUNTAMIENTO 1',
          mun: 'VALENCIA',
          prov: 'VALENCIA',
        },
      ],
    };

    // Validación de schemaVersion en parseCustomAntenasJson
    expect(() =>
      parseCustomAntenasJson({ ...rawV2, schemaVersion: 3 }),
    ).toThrow(/schemaVersion/i);
    expect(() =>
      parseCustomAntenasJson({ ...rawV2, schemaVersion: '2' }),
    ).toThrow(/schemaVersion/i);

    // Congelar profundamente rawV2 para demostrar copy-on-write estricto (0 mutaciones in-place)
    const frozenV2: AntenasDataset = Object.freeze({
      ...rawV2,
      crawlStats: Object.freeze({ ...rawV2.crawlStats }),
      operators: Object.freeze({ ...rawV2.operators }),
      provinces: Object.freeze([
        ...rawV2.provinces,
      ]) as unknown as AntenasDataset['provinces'],
      antenas: Object.freeze(
        rawV2.antenas.map((a) =>
          Object.freeze({
            ...a,
            ...(a.concesiones
              ? {
                  concesiones: Object.freeze(
                    a.concesiones.map((c) => Object.freeze({ ...c })),
                  ) as unknown as AntennaRecord['concesiones'],
                }
              : {}),
          }),
        ),
      ) as unknown as AntennaRecord[],
    });

    // 1. Camino directo buildDerivedAntenasStructures(frozenV2) sin parseCustomAntenasJson
    const directDerived = buildDerivedAntenasStructures(frozenV2);
    expect(directDerived.dataset.schemaVersion).toBe(2);
    expect(directDerived.dataset.total).toBe(3); // 2 Vodafone fusionadas + 1 Movistar + 1 Orange
    expect(directDerived.bandsPopulatedCount).toBe(2); // Vodafone fusionada + Movistar vacía []
    expect(directDerived.dataset.crawlStats.bandsPopulatedCount).toBe(2);
    // Input congelado permanece 100 % inalterado
    expect(frozenV2.antenas[0].bandas).toBeUndefined();
    expect(frozenV2.antenas[2].bandas).toBeUndefined();

    const fusedVf = directDerived.byGid.get('700001');
    expect(fusedVf?.mergedGids).toEqual(['700001', '700002']);
    expect(fusedVf?.bandas).toEqual(['3500 MHz', '26 GHz']);
    expect(fusedVf?.frecuencias).toEqual([
      '3500.00 - 3600.00',
      '25.70 - 26.70',
    ]);

    const emptyMov = directDerived.byGid.get('700003');
    expect(emptyMov?.bandas).toEqual([]);
    expect(emptyMov?.frecuencias).toEqual([]);

    const unscannedOra = directDerived.byGid.get('700004');
    expect(unscannedOra?.bandas).toBeUndefined();
    expect(unscannedOra?.frecuencias).toBeUndefined();

    // getSharedMergedAndDerivedForBaseAndDelta expone mergedData === derived.dataset hidratado
    const sharedEntry = getSharedMergedAndDerivedForBaseAndDelta(
      frozenV2,
      null,
    );
    expect(sharedEntry.mergedData).toBe(sharedEntry.derived.dataset);
    expect(sharedEntry.mergedData.antenas[0].bandas).toEqual([
      '3500 MHz',
      '26 GHz',
    ]);

    // 2. Camino parseCustomAntenasJson(frozenV2) preserva schemaVersion y produce idéntico resultado
    const parsedV2 = parseCustomAntenasJson(frozenV2);
    expect(parsedV2.schemaVersion).toBe(2);
    expect(parsedV2.antenas[0].bandas).toEqual(['3500 MHz', '26 GHz']);
    expect(parsedV2.antenas[1].bandas).toEqual([]);
    expect(parsedV2.antenas[2].bandas).toBeUndefined();

    // 3. Renderizado SSR de AntennaInfoCard en los 3 estados (poblada 26 GHz, vacía [], nunca escaneada)
    const renderCard = (ant: AntennaRecord) =>
      renderToStaticMarkup(
        createElement(AntennaInfoCard, {
          antenna: ant,
          allAntenas: directDerived.dataset.antenas,
          onClose: () => {},
        }),
      );
    const vfCardHtml = renderCard(fusedVf!);
    expect(vfCardHtml).toContain('emplazamiento=700001');
    expect(vfCardHtml).toContain('emplazamiento=700002');
    expect(vfCardHtml).toContain('3500.00 - 3600.00');
    expect(vfCardHtml).toContain('25.70 - 26.70 GHz');
    expect(vfCardHtml.indexOf('3500.00 - 3600.00')).toBeLessThan(
      vfCardHtml.indexOf('25.70 - 26.70 GHz'),
    );
    expect(renderCard(emptyMov!)).toContain(
      'Sin concesiones de frecuencia detalladas en la ficha oficial MINETUR.',
    );
    expect(renderCard(unscannedOra!)).toContain(
      'Frecuencias pendientes de sincronización incremental desde MINETUR.',
    );

    // 4. Exportaciones JSON, GeoJSON y CSV contienen bandas y frecuencias hidratadas
    const jsonExport = buildCustomJsonExportPayload(
      directDerived.dataset.antenas,
    );
    expect(jsonExport.antenas[0].bandas).toEqual(['3500 MHz', '26 GHz']);
    expect(jsonExport.antenas[0].frecuencias).toEqual([
      '3500.00 - 3600.00',
      '25.70 - 26.70',
    ]);
    const geoExport = buildGeoJsonExportCollection(
      directDerived.dataset.antenas,
    );
    expect(geoExport.features[0].properties?.bandas).toEqual([
      '3500 MHz',
      '26 GHz',
    ]);
    expect(geoExport.features[0].properties?.frecuencias).toEqual([
      '3500.00 - 3600.00',
      '25.70 - 26.70',
    ]);
    const csvExport = buildCsvExportContent(directDerived.dataset.antenas);
    expect(csvExport).toContain('"3500 MHz; 26 GHz"');
    expect(csvExport).toContain('"3500.00 - 3600.00; 25.70 - 26.70"');
  });

  it('mantiene paridad 100 % en memoria al despojar bandas/frecuencias/bandsScannedAt sobre las 61.203 estaciones reales de public/data/antenas.json (bandas, frecuencias, bandCodeMasks, AntennaInfoCard y UNICO 5G)', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const rawV1 = JSON.parse(
      readFileSync(
        new URL('../../public/data/antenas.json', import.meta.url),
        'utf-8',
      ),
    ) as AntenasDataset;
    const rawUnico = parseCustomUnico5gJson(
      JSON.parse(
        readFileSync(
          new URL('../../public/data/unico-5g.json', import.meta.url),
          'utf-8',
        ),
      ),
    );

    // Construir copia v2 estrictamente en memoria (sin modificar el disco)
    const strippedV2: AntenasDataset = {
      ...rawV1,
      schemaVersion: 2,
      antenas: rawV1.antenas.map((ant) => {
        const {
          bandas: _b,
          frecuencias: _f,
          bandsScannedAt: _s,
          ...rest
        } = ant;
        return rest;
      }),
    };
    expect(strippedV2.antenas).toHaveLength(rawV1.antenas.length);
    expect(strippedV2.antenas[0].bandas).toBeUndefined();
    expect(strippedV2.antenas[0].frecuencias).toBeUndefined();
    expect(strippedV2.antenas[0].bandsScannedAt).toBeUndefined();

    const derivedV1 = buildDerivedAntenasStructures(parseCustomAntenasJson(rawV1));
    const derivedV2Parsed = buildDerivedAntenasStructures(
      parseCustomAntenasJson(strippedV2),
    );
    const derivedV2Direct = buildDerivedAntenasStructures(strippedV2);

    expect(derivedV2Parsed.dataset.antenas).toHaveLength(
      derivedV1.dataset.antenas.length,
    );
    expect(derivedV2Direct.dataset.antenas).toHaveLength(
      derivedV1.dataset.antenas.length,
    );
    expect(derivedV2Parsed.availableBands).toEqual(derivedV1.availableBands);
    expect(derivedV2Direct.availableBands).toEqual(derivedV1.availableBands);
    expect(derivedV2Parsed.bandsPopulatedCount).toBe(
      derivedV1.bandsPopulatedCount,
    );
    expect(derivedV2Direct.bandsPopulatedCount).toBe(
      derivedV1.bandsPopulatedCount,
    );

    let bandDiffs = 0;
    let freqSetDiffs = 0;
    let maskDiffs = 0;
    for (let i = 0; i < derivedV1.dataset.antenas.length; i++) {
      const a1 = derivedV1.dataset.antenas[i];
      const a2 = derivedV2Parsed.dataset.antenas[i];
      const a3 = derivedV2Direct.dataset.antenas[i];

      const b1 = a1.bandas ?? [];
      const b2 = a2.bandas ?? [];
      const b3 = a3.bandas ?? [];
      if (
        b1.length !== b2.length ||
        b1.length !== b3.length ||
        b1.some((val, idx) => val !== b2[idx] || val !== b3[idx])
      ) {
        bandDiffs += 1;
      }

      const f1 = [...(a1.frecuencias ?? [])].sort(compareFrequencyRanges);
      const f2 = a2.frecuencias ?? [];
      const f3 = a3.frecuencias ?? [];
      if (
        f1.length !== f2.length ||
        f1.length !== f3.length ||
        f1.some((val, idx) => val !== f2[idx] || val !== f3[idx])
      ) {
        freqSetDiffs += 1;
      }

      if (
        derivedV1.bandCodeMasks[i] !== derivedV2Parsed.bandCodeMasks[i] ||
        derivedV1.bandCodeMasks[i] !== derivedV2Direct.bandCodeMasks[i]
      ) {
        maskDiffs += 1;
      }
    }

    expect(bandDiffs).toBe(0);
    expect(freqSetDiffs).toBe(0);
    expect(maskDiffs).toBe(0);

    // Paridad exacta de AntennaInfoCard en estaciones reales (26 GHz, multibanda y vacía [])
    const real26Idx = derivedV1.dataset.antenas.findIndex((a) =>
      a.bandas?.includes('26 GHz'),
    );
    const realEmptyIdx = derivedV1.dataset.antenas.findIndex(
      (a) => Array.isArray(a.concesiones) && a.concesiones.length === 0,
    );
    expect(real26Idx).toBeGreaterThanOrEqual(0);
    expect(realEmptyIdx).toBeGreaterThanOrEqual(0);
    for (const idx of [0, real26Idx, realEmptyIdx]) {
      const htmlV1 = renderToStaticMarkup(
        createElement(AntennaInfoCard, {
          antenna: derivedV1.dataset.antenas[idx],
          allAntenas: derivedV1.dataset.antenas,
          onClose: () => {},
        }),
      );
      const htmlV2 = renderToStaticMarkup(
        createElement(AntennaInfoCard, {
          antenna: derivedV2Parsed.dataset.antenas[idx],
          allAntenas: derivedV2Parsed.dataset.antenas,
          onClose: () => {},
        }),
      );
      expect(htmlV2).toBe(htmlV1);
    }

    // Paridad exacta bit a bit de UNICO 5G declaredMasks sobre dataset v2 hidratado
    const liveUnicoMasksV2 = matchUnicoDeclaredAntennasMasks(
      rawUnico.antenas,
      derivedV2Parsed.dataset.antenas,
      derivedV2Parsed.bandCodeMasks,
    );
    expect(Array.from(liveUnicoMasksV2)).toEqual(rawUnico.declaredMasks);
  }, 20_000);

  it('protege mergeLiveDeltaIntoAntenasDataset con fallback baseDataset.updatedAt en ambos puntos (conservando antenas al rechazar parches obsoletos) y tolera parches/antenas live en formato v2', () => {
    // 1. parseLiveScanDeltaChunk tolera bandPatches y newAntennas v2 (sin bandas/frecuencias pero con concesiones)
    const parsedV2Chunk = parseLiveScanDeltaChunk({
      schemaVersion: 2,
      scanId: 'scan-v2-live',
      seq: 1,
      chunkIndex: 0,
      isTail: true,
      updatedAt: '2026-12-02T01:00:00Z',
      recordNovedades: true,
      previousScanAt: '2026-12-01T23:24:46Z',
      newAntennas: [
        {
          id: 'DIGI SPAIN TELECOM, S.L.U. - 990001',
          gid: '990001',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          lat: 40.42,
          lon: -3.7,
          dir: 'NUEVA V2',
          mun: 'MADRID',
          prov: 'MADRID',
          concesiones: [{ ref: 'DG-1', freq: '3500.00 - 3600.00' }],
          bandsScannedAt: '2026-12-02T01:00:00Z',
        },
      ],
      bandPatches: [
        {
          id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001',
          gid: '2800001',
          concesiones: [{ ref: 'MV-NEW', freq: '758.00 - 768.00' }],
          bandsScannedAt: '2026-12-02T01:00:00Z',
        },
        {
          id: 'ORANGE ESPAGNE, S.A.U. - 2800002',
          gid: '2800002',
          concesiones: [],
          bandsScannedAt: '2026-12-02T01:00:00Z',
        },
      ],
      novedades: [],
    });
    expect(parsedV2Chunk).not.toBeNull();
    expect(parsedV2Chunk?.newAntennas[0].bandas).toEqual(['3500 MHz']);
    expect(parsedV2Chunk?.newAntennas[0].frecuencias).toEqual([
      '3500.00 - 3600.00',
    ]);
    expect(parsedV2Chunk?.bandPatches[0].bandas).toEqual(['700 MHz']);
    expect(parsedV2Chunk?.bandPatches[0].frecuencias).toEqual([
      '758.00 - 768.00',
    ]);
    expect(parsedV2Chunk?.bandPatches[1].bandas).toEqual([]);
    expect(parsedV2Chunk?.bandPatches[1].frecuencias).toEqual([]);

    // Rechaza parche sin bandas NI concesiones
    expect(
      parseLiveScanDeltaChunk({
        schemaVersion: 2,
        scanId: 'scan-v2-bad',
        seq: 1,
        bandPatches: [{ id: 'X', gid: '1', bandsScannedAt: '2026-12-02T00:00:00Z' }],
      }),
    ).toBeNull();

    // 2. Fallback baseDataset.updatedAt en :2526 (bandPatches) y :2637 (newAntennas existentes)
    const sample = createSampleCustomDataset();
    const baseV2 = parseCustomAntenasJson({
      ...sample,
      schemaVersion: 2,
      updatedAt: '2026-12-01T23:24:46Z',
      antenas: [
        // ant[0]: escaneada v2 (sin bandsScannedAt) -> protegida contra parches < 2026-12-01T23:24:46Z
        {
          ...sample.antenas[0],
          concesiones: [{ ref: 'OLD-KEEP', freq: '3500.00 - 3600.00' }],
        },
        // ant[1]: escaneada v2 (sin bandsScannedAt) -> recibirá un newAntennas obsoleto (debe rechazarse)
        {
          ...sample.antenas[1],
          concesiones: [{ ref: 'ORA-KEEP', freq: '1805.10 - 1825.10' }],
        },
        // ant[2]: nunca escaneada (bandas/concesiones undefined) -> acepta cualquier parche
        {
          ...sample.antenas[2],
        },
      ],
    });
    expect(baseV2.antenas[0].bandsScannedAt).toBeUndefined();
    expect(baseV2.antenas[1].bandsScannedAt).toBeUndefined();

    const staleAndMixedDelta = accumulateLiveDeltaChunks(
      [
        {
          schemaVersion: 2,
          scanId: 'scan-stale-guard',
          seq: 2,
          chunkIndex: 0,
          isTail: true,
          updatedAt: '2026-12-02T00:10:00Z',
          recordNovedades: false,
          previousScanAt: '2026-11-30T00:00:00Z',
          newAntennas: [
            // Intento obsoleto de sobrescribir ant[1] vía newAntennas (:2637)
            {
              ...sample.antenas[1],
              bandas: ['900 MHz'],
              frecuencias: ['925.10 - 935.10'],
              concesiones: [{ ref: 'STALE-NEW', freq: '925.10 - 935.10' }],
              bandsScannedAt: '2026-11-30T12:00:00Z',
            },
            // Alta nueva pura en formato v2 (sin bandas/frecuencias) que mergeLiveDelta debe hidratar (:2576)
            {
              id: 'DIGI SPAIN TELECOM, S.L.U. - 990099',
              gid: '990099',
              op: 'digi',
              opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
              lat: 40.5,
              lon: -3.6,
              dir: 'ALTA V2',
              mun: 'MADRID',
              prov: 'MADRID',
              concesiones: [{ ref: 'DG-V2', freq: '2110.00 - 2120.00' }],
              bandsScannedAt: '2026-12-02T00:10:00Z',
            },
          ],
          bandPatches: [
            // Parche obsoleto para ant[0] (:2526) -> debe rechazarse SIN eliminar ant[0]
            {
              id: sample.antenas[0].id,
              gid: sample.antenas[0].gid,
              bandas: ['900 MHz'],
              frecuencias: ['925.10 - 935.10'],
              concesiones: [{ ref: 'STALE-PATCH', freq: '925.10 - 935.10' }],
              bandsScannedAt: '2026-11-30T10:00:00Z',
            },
            // Parche para ant[2] (nunca escaneada) -> debe aplicarse aunque sea anterior
            {
              id: sample.antenas[2].id,
              gid: sample.antenas[2].gid,
              bandas: ['800 MHz'],
              frecuencias: ['832.00 - 842.00'],
              concesiones: [{ ref: 'UNSCANNED-OK', freq: '832.00 - 842.00' }],
              bandsScannedAt: '2026-11-30T10:00:00Z',
            },
          ],
          novedades: [],
        },
      ],
      'scan-stale-guard',
    );

    const merged = mergeLiveDeltaIntoAntenasDataset(baseV2, staleAndMixedDelta);
    // Todas las 3 antenas base se conservan + 1 alta nueva = 4 (ninguna descartada por parche obsoleto!)
    expect(merged.antenas).toHaveLength(4);
    const merged0 = merged.antenas.find((a) => a.id === sample.antenas[0].id);
    expect(merged0?.bandas).toEqual(['3500 MHz']); // conservó datos frescos v2
    const merged1 = merged.antenas.find((a) => a.id === sample.antenas[1].id);
    expect(merged1?.bandas).toEqual(['1800 MHz']); // rechazó newAntennas obsoleto en :2637
    const merged2 = merged.antenas.find((a) => a.id === sample.antenas[2].id);
    expect(merged2?.bandas).toEqual(['800 MHz']); // aplicó sobre nunca escaneada
    const mergedNewV2 = merged.antenas.find((a) => a.gid === '990099');
    expect(mergedNewV2?.bandas).toEqual(['2100 MHz']); // hidrató rawNew v2
    expect(mergedNewV2?.frecuencias).toEqual(['2110.00 - 2120.00']);

    // Parche más reciente (>= baseDataset.updatedAt) SÍ sobrescribe ant[0] y newAntennas más reciente SÍ sobrescribe ant[1]
    const freshDelta = accumulateLiveDeltaChunks(
      [
        {
          schemaVersion: 2,
          scanId: 'scan-fresh-ok',
          seq: 3,
          chunkIndex: 0,
          isTail: true,
          updatedAt: '2026-12-02T02:00:00Z',
          recordNovedades: true,
          previousScanAt: '2026-12-01T23:24:46Z',
          newAntennas: [
            {
              ...sample.antenas[1],
              concesiones: [{ ref: 'ORA-FRESH', freq: '3500.00 - 3600.00' }],
              bandsScannedAt: '2026-12-02T02:00:00Z',
            },
          ],
          bandPatches: [
            {
              id: sample.antenas[0].id,
              gid: sample.antenas[0].gid,
              bandas: ['700 MHz', '3500 MHz'],
              frecuencias: ['758.00 - 768.00', '3500.00 - 3600.00'],
              concesiones: [
                { ref: 'MV-700', freq: '758.00 - 768.00' },
                { ref: 'MV-N78', freq: '3500.00 - 3600.00' },
              ],
              bandsScannedAt: '2026-12-02T02:00:00Z',
            },
          ],
          novedades: [],
        },
      ],
      'scan-fresh-ok',
    );
    const mergedFresh = mergeLiveDeltaIntoAntenasDataset(baseV2, freshDelta);
    expect(
      mergedFresh.antenas.find((a) => a.id === sample.antenas[0].id)?.bandas,
    ).toEqual(['700 MHz', '3500 MHz']);
    expect(
      mergedFresh.antenas.find((a) => a.id === sample.antenas[1].id)?.bandas,
    ).toEqual(['3500 MHz']);
  });

  it('soporta scanMode (rapido/completo/omitido) en triggerForcedAntennasScan, parsea nuevos campos en parseScanStatusPayload y usa 196 cuadrículas sin clamping a 239 + topes 60 s / 65 s', async () => {
    const storageMap = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => storageMap.get(key) ?? null,
        setItem: (key: string, val: string) => {
          storageMap.set(key, String(val));
        },
        removeItem: (key: string) => {
          storageMap.delete(key);
        },
      },
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    // 1. parseScanStatusPayload con nuevos campos opcionales y default 196 cuadrículas
    const parsedStatus = parseScanStatusPayload({
      schemaVersion: 2,
      state: 'completed',
      scanId: 'scan-5b-1',
      trigger: 'workflow_dispatch',
      recordNovedades: true,
      part: '1/2',
      phase: 'frecuencias',
      startedAt: '2026-12-02T10:00:00Z',
      updatedAt: '2026-12-02T10:01:20Z',
      censusBoxesVisited: 196,
      discoveredAntennas: 61203,
      scannedAntennas: 61203,
      totalAntennas: 61203,
      percent: 100,
      scanMode: 'rapido',
      noChanges: true,
      checkedAt: '2026-12-02T10:01:20Z',
      failedGidsCount: 2,
      stopReason: 'partial_isolated_failures',
    });
    expect(parsedStatus).toMatchObject({
      state: 'completed',
      estimatedCensusBoxes: 196,
      scanMode: 'rapido',
      noChanges: true,
      checkedAt: '2026-12-02T10:01:20Z',
      failedGidsCount: 2,
      stopReason: 'partial_isolated_failures',
    });

    // Rechaza valores inválidos en scanMode pero conserva resto válido
    const parsedInvalidMode = parseScanStatusPayload({
      state: 'completed',
      scanId: 'scan-5b-2',
      scanMode: 'rotativo',
      failedGidsCount: -5,
    });
    expect(parsedInvalidMode?.scanMode).toBeUndefined();
    expect(parsedInvalidMode?.failedGidsCount).toBeUndefined();
    expect(parsedInvalidMode?.estimatedCensusBoxes).toBe(196);

    // 2. computeInterpolatedScanMetrics con 196 cajas (sin clamping a 239) y topes 60 s / 65 s
    expect(computeInterpolatedScanMetrics(null, Date.now()).estimatedCensusBoxes).toBe(
      196,
    );
    const t0 = Date.parse('2026-12-02T10:00:00Z');
    const censo196 = computeInterpolatedScanMetrics(
      {
        schemaVersion: 2,
        state: 'running',
        scanId: 'scan-196',
        trigger: 'workflow_dispatch',
        recordNovedades: true,
        part: '1/2',
        phase: 'censo',
        startedAt: '2026-12-02T09:59:50Z',
        updatedAt: '2026-12-02T10:00:00Z',
        censusBoxesVisited: 156,
        estimatedCensusBoxes: 196,
        discoveredAntennas: 40000,
        scannedAntennas: 0,
        totalAntennas: 61203,
        percent: 0.3,
        requestsPerSecond: 10,
      },
      t0 + 5_000,
      61203,
    );
    expect(censo196.estimatedCensusBoxes).toBe(196);
    expect(censo196.censusBoxesVisited).toBe(196);
    expect(censo196.percent).toBe(0.39);

    const slowFreqDoc: ScanStatusPayload = {
      schemaVersion: 1,
      state: 'running',
      scanId: 'scan-slow-cap',
      trigger: 'schedule',
      recordNovedades: true,
      part: '1/2',
      phase: 'frecuencias',
      startedAt: '2026-12-02T09:59:00Z',
      updatedAt: '2026-12-02T10:00:00Z',
      censusBoxesVisited: 196,
      estimatedCensusBoxes: 196,
      discoveredAntennas: 61203,
      scannedAntennas: 1000,
      totalAntennas: 61203,
      percent: 1.63,
    };
    const slowAt65 = computeInterpolatedScanMetrics(
      slowFreqDoc,
      t0 + 65_000,
      61203,
    );
    const slowAt90 = computeInterpolatedScanMetrics(
      slowFreqDoc,
      t0 + 90_000,
      61203,
    );
    expect(slowAt65.scannedAntennas).toBe(1000 + Math.floor(65 * 0.9));
    expect(slowAt90.scannedAntennas).toBe(slowAt65.scannedAntennas);

    // 3. triggerForcedAntennasScan con scanMode: 'rapido', 'completo' y omitido
    for (const mode of ['rapido', 'completo', undefined] as const) {
      resetScanProgressInternalCacheForTests();
      fetchSpy.mockResolvedValueOnce(new Response(null, { status: 204 }));
      const qc = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      const res = await triggerForcedAntennasScan({
        token: 'ghp_mode_test_token',
        scanMode: mode,
        totalAntennas: 61203,
        queryClient: qc,
      });
      expect(res).toEqual({ status: 'dispatched', httpStatus: 204 });
      const lastCall = fetchSpy.mock.calls.at(-1);
      const sentBody = JSON.parse(String(lastCall?.[1]?.body)) as Record<
        string,
        unknown
      >;
      if (mode === undefined) {
        expect(sentBody).toEqual({ ref: 'main' });
      } else {
        expect(sentBody).toEqual({
          ref: 'main',
          inputs: { scan_mode: mode },
        });
      }
      const optimistic = qc.getQueryData<ScanStatusPayload>(['scan-status']);
      expect(optimistic?.estimatedCensusBoxes).toBe(196);
      expect(optimistic?.scanMode).toBe(mode);
    }
  });
});

describe('Bloque 5B-UI — Opción B en NovedadesView, monitor 0 cambios y EliminacionesView', () => {
  afterEach(() => {
    resetScanProgressInternalCacheForTests();
    vi.restoreAllMocks();
  });

  it('mantiene estado stealth en reposo (ambos popovers desmontados) y verifica contratos Opción B y CSS responsive', async () => {
    const sample = createSampleCustomDataset();
    const sampleNovedades: NovedadesDataset = {
      updatedAt: '2026-12-01T23:24:46Z',
      scanId: 'scan-2026-12-01',
      previousScanAt: '2026-12-01T01:48:32Z',
      isBaselineScan: false,
      total: 0,
      antenasNuevas: 0,
      frecuenciasNuevas: 0,
      novedades: [],
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['antenas-dataset'], sample);
    queryClient.setQueryData(['novedades-dataset'], sampleNovedades);
    queryClient.setQueryData(['scan-status'], null);

    const root = createRootRoute({ component: Outlet });
    const novR = createRoute({
      getParentRoute: () => root,
      path: '/novedades',
      component: NovedadesView,
    });
    const router = createRouter({
      routeTree: root.addChildren([novR]),
      history: createMemoryHistory({ initialEntries: ['/novedades'] }),
    });
    await router.load();

    const idleHtml = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          WorkspaceProvider,
          null,
          createElement(RouterProvider, { router }),
        ),
      ),
    );

    // En reposo: 1 único botón stealth sin texto ni title=, y AMBOS popovers desmontados
    expect(idleHtml).toContain('id="novedades-corner-scan-btn"');
    expect(idleHtml).not.toContain('id="novedades-corner-mode-popover"');
    expect(idleHtml).not.toContain('id="novedades-corner-mode-rps-select"');
    expect(idleHtml).not.toContain('id="novedades-corner-key-popover"');
    expect(idleHtml).not.toContain('Rápido (~1m)');
    expect(idleHtml).not.toContain('Completo (~10m)');
    expect(idleHtml).not.toContain('Completo (~14m)');

    const cornerWrapIdx = idleHtml.indexOf('class="novedades-corner-wrap"');
    const mainEndIdx = idleHtml.lastIndexOf('</main>');
    const cornerWrapStart = idleHtml.lastIndexOf('<div', cornerWrapIdx);
    const cornerSegment = idleHtml.slice(cornerWrapStart, mainEndIdx);
    expect(cornerSegment.replace(/<[^>]+>/g, '').trim()).toBe('');
    expect(cornerSegment).toContain('aria-label="Control"');
    expect(cornerSegment).not.toContain('title=');

    // Contratos de código de Opción B en NovedadesView.tsx y reglas CSS en index.css
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const novedadesSrc = readFileSync(
      new URL('../views/NovedadesView.tsx', import.meta.url),
      'utf-8',
    );
    const indexCssSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );

    expect(novedadesSrc).toContain('KeyRound');
    expect(novedadesSrc).toContain('Zap');
    expect(novedadesSrc).not.toContain('getStoredScanDispatchToken');
    expect(novedadesSrc).toContain('isModePopoverVisible');
    expect(novedadesSrc).toContain('dispatchInFlightRef');
    expect(novedadesSrc).toContain('tokenDraft.trim().length > 0');
    expect(novedadesSrc).toContain('id="novedades-corner-mode-popover"');
    expect(novedadesSrc).toContain('id="novedades-corner-mode-rps-select"');
    expect(novedadesSrc).toContain('Rápido (~1m)');
    expect(novedadesSrc).toContain('Completo ({fullScanEstimate})');
    expect(novedadesSrc).toContain('aria-label="Configurar clave"');
    expect(novedadesSrc).toContain('pendingScanMode');
    expect(novedadesSrc).toContain('setPendingScanMode');
    expect(novedadesSrc).toContain("pendingScanMode ?? 'rapido'");
    expect(novedadesSrc).toContain('event.shiftKey || event.altKey');
    expect(novedadesSrc).toContain("event.key === 'Escape'");
    expect(novedadesSrc).toContain('!wrapEl.contains(event.target)');
    expect(novedadesSrc).toMatch(
      /scanProgress\.forceScan\(\s*tokenOverride,\s*effectiveMode,\s*selectedMaxBandRps,?\s*\)/,
    );
    expect(novedadesSrc).not.toMatch(/useAntenasData/);

    // Preserva los 6 selectores/keyframes históricos + añade estilos Opción B y responsive móvil
    expect(indexCssSource).toContain('.novedades-corner-wrap');
    expect(indexCssSource).toContain('.novedades-corner-scan-btn');
    expect(indexCssSource).toContain('@keyframes novedadesCornerSpin');
    expect(indexCssSource).toContain('.novedades-corner-key-popover');
    expect(indexCssSource).toContain('.novedades-corner-key-input');
    expect(indexCssSource).toContain('.novedades-corner-key-submit');
    expect(indexCssSource).toContain('.novedades-corner-mode-popover');
    expect(indexCssSource).toContain(
      "[data-theme='dark'] .novedades-corner-mode-popover",
    );
    expect(indexCssSource).toContain('.novedades-corner-mode-btn');
    expect(indexCssSource).toContain('.novedades-corner-mode-key-btn');
    expect(indexCssSource).toContain(
      '.novedades-corner-mode-btn:focus-visible',
    );
    expect(indexCssSource).toContain(
      "html[data-view-mode='mobile'] .novedades-corner-mode-popover",
    );
    expect(indexCssSource).toMatch(
      /@media\s*\(max-width:\s*520px\)\s*\{[\s\S]*?\.novedades-corner-mode-popover/,
    );
  });

  it('renderiza en SSR NovedadesView y EliminacionesView con estado completed + noChanges (rapido/completo), fallback updatedAt, estado normal y badge >Forzado< intacto', async () => {
    const sample = createSampleCustomDataset();
    const datasetUpdatedAt = '2026-12-01T23:24:46Z';
    const expectedDatasetFormatted = formatScanDateTimeDmyHms(datasetUpdatedAt);
    const checkedIso = '2026-12-02T10:05:30Z';
    const expectedCheckedFormatted = formatScanDateTimeDmyHms(checkedIso);
    const fallbackUpdatedIso = '2026-12-02T11:30:00Z';
    const expectedFallbackFormatted =
      formatScanDateTimeDmyHms(fallbackUpdatedIso);

    const makeNovedadesDoc = (
      overrides: Partial<NovedadesDataset> = {},
    ): NovedadesDataset => ({
      updatedAt: datasetUpdatedAt,
      scanId: 'scan-2026-12-01',
      previousScanAt: '2026-12-01T01:48:32Z',
      isBaselineScan: false,
      total: 0,
      antenasNuevas: 0,
      frecuenciasNuevas: 0,
      novedades: [],
      ...overrides,
    });

    const makeEliminacionesDoc = (
      overrides: Partial<EliminacionesDataset> = {},
    ): EliminacionesDataset => ({
      updatedAt: datasetUpdatedAt,
      scanId: 'scan-2026-12-01',
      previousScanAt: '2026-12-01T01:48:32Z',
      isBaselineScan: false,
      total: 0,
      antenasEliminadas: 0,
      frecuenciasEliminadas: 0,
      eliminaciones: [],
      ...overrides,
    });

    async function renderBothViews(
      scanStatus: ScanStatusPayload | null,
      isBaselineScan = false,
    ): Promise<{ novHtml: string; elimHtml: string }> {
      const qc = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      qc.setQueryData(['antenas-dataset'], sample);
      qc.setQueryData(
        ['novedades-dataset'],
        makeNovedadesDoc({ isBaselineScan }),
      );
      qc.setQueryData(
        ['eliminaciones-dataset'],
        makeEliminacionesDoc({ isBaselineScan }),
      );
      qc.setQueryData(['scan-status'], scanStatus);

      const renderPath = async (
        path: '/novedades' | '/eliminaciones',
      ): Promise<string> => {
        const root = createRootRoute({ component: Outlet });
        const novRoute = createRoute({
          getParentRoute: () => root,
          path: '/novedades',
          component: NovedadesView,
        });
        const elimRoute = createRoute({
          getParentRoute: () => root,
          path: '/eliminaciones',
          component: EliminacionesView,
        });
        const router = createRouter({
          routeTree: root.addChildren([novRoute, elimRoute]),
          history: createMemoryHistory({ initialEntries: [path] }),
        });
        await router.load();
        return renderToStaticMarkup(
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
      };

      const [novHtml, elimHtml] = await Promise.all([
        renderPath('/novedades'),
        renderPath('/eliminaciones'),
      ]);
      return { novHtml, elimHtml };
    }

    const baseStatus: ScanStatusPayload = {
      schemaVersion: 2,
      state: 'completed',
      scanId: 'scan-no-changes-ui',
      trigger: 'workflow_dispatch',
      recordNovedades: true,
      part: '1/2',
      phase: 'frecuencias',
      startedAt: '2026-12-02T10:04:00Z',
      updatedAt: checkedIso,
      checkedAt: checkedIso,
      censusBoxesVisited: 196,
      estimatedCensusBoxes: 196,
      discoveredAntennas: 61203,
      scannedAntennas: 61203,
      totalAntennas: 61203,
      percent: 100,
      scanMode: 'rapido',
      noChanges: true,
      completedDatasetUpdatedAt: datasetUpdatedAt,
    };

    // 1. completed + noChanges: true + scanMode: 'rapido' + checkedAt más reciente
    const rapidoRes = await renderBothViews(baseStatus);
    for (const html of [rapidoRes.novHtml, rapidoRes.elimHtml]) {
      expect(html).toContain(
        'Último escaneo completado · Sin cambios (Rápido)',
      );
      expect(html).toContain(expectedDatasetFormatted);
      expect(html).toContain(
        `Datos sin cambios · Comprobado el ${expectedCheckedFormatted}`,
      );
    }

    // 2. completed + noChanges: true + scanMode: 'completo' sin checkedAt (usa fallback updatedAt)
    const completoFallbackRes = await renderBothViews({
      ...baseStatus,
      scanMode: 'completo',
      checkedAt: undefined,
      updatedAt: fallbackUpdatedIso,
    });
    for (const html of [
      completoFallbackRes.novHtml,
      completoFallbackRes.elimHtml,
    ]) {
      expect(html).toContain(
        'Último escaneo completado · Sin cambios (Completo)',
      );
      expect(html).toContain(
        `Datos sin cambios · Comprobado el ${expectedFallbackFormatted}`,
      );
    }

    // 3. Si checkedAt <= dataset.updatedAt, NO muestra subtítulo "Datos sin cambios · Comprobado el"
    const staleCheckedRes = await renderBothViews({
      ...baseStatus,
      checkedAt: '2026-12-01T20:00:00Z',
      updatedAt: '2026-12-01T20:00:00Z',
    });
    for (const html of [staleCheckedRes.novHtml, staleCheckedRes.elimHtml]) {
      expect(html).not.toContain('Datos sin cambios · Comprobado el');
      expect(html).toContain('Día/Mes/Año y hora exacta (Europe/Madrid)');
    }

    // 4. Escaneo completado normal (noChanges: false) con scanMode: 'completo'
    const normalForcedRes = await renderBothViews({
      ...baseStatus,
      noChanges: false,
      scanMode: 'completo',
    });
    for (const html of [normalForcedRes.novHtml, normalForcedRes.elimHtml]) {
      expect(html).toContain(
        'Último escaneo forzado completado (100 %) · Completo',
      );
      expect(html).not.toContain('Sin cambios');
      expect(html).toContain('Día/Mes/Año y hora exacta (Europe/Madrid)');
    }

    // 5. Escaneo completado diario legado (sin noChanges ni scanMode) conserva texto exacto
    const legacyDailyRes = await renderBothViews({
      ...baseStatus,
      trigger: 'schedule',
      noChanges: undefined,
      scanMode: undefined,
      checkedAt: undefined,
    });
    for (const html of [legacyDailyRes.novHtml, legacyDailyRes.elimHtml]) {
      expect(html).toContain(
        'Último escaneo completado (100 %) · Diario 00:05 h',
      );
      expect(html).not.toContain('Sin cambios');
    }

    // 6. En ejecución (forzado + rapido): badge literal >Forzado< intacto y modo en .scan-monitor-sub
    const liveNowIso = new Date().toISOString();
    const runningForcedRes = await renderBothViews({
      ...baseStatus,
      state: 'running',
      startedAt: liveNowIso,
      updatedAt: liveNowIso,
      checkedAt: undefined,
      phase: 'censo',
      censusBoxesVisited: 24,
      estimatedCensusBoxes: 196,
      scannedAntennas: 0,
      percent: 0.1,
      noChanges: undefined,
      scanMode: 'rapido',
    });
    for (const html of [runningForcedRes.novHtml, runningForcedRes.elimHtml]) {
      expect(html).toContain('>Forzado<');
      expect(html).toContain(
        'Barrido inicial del censo (24/196 cuadrículas) · Rápido',
      );
    }

    const runningCompletoFreqRes = await renderBothViews({
      ...baseStatus,
      state: 'running',
      startedAt: liveNowIso,
      updatedAt: liveNowIso,
      checkedAt: undefined,
      phase: 'frecuencias',
      part: '1/2',
      censusBoxesVisited: 196,
      estimatedCensusBoxes: 196,
      scannedAntennas: 12000,
      totalAntennas: 61203,
      percent: 19.61,
      noChanges: undefined,
      scanMode: 'completo',
    });
    for (const html of [
      runningCompletoFreqRes.novHtml,
      runningCompletoFreqRes.elimHtml,
    ]) {
      expect(html).toContain('>Forzado<');
      expect(html).toContain('· Parte 1/2 · Completo');
    }

    // 7. En línea base (isBaselineScan: true) no sobrescribe el subtítulo de línea base
    const baselineRes = await renderBothViews(baseStatus, true);
    for (const html of [baselineRes.novHtml, baselineRes.elimHtml]) {
      expect(html).toContain('Línea base inicial');
      expect(html).not.toContain('Datos sin cambios · Comprobado el');
    }
  });
});

describe('Selector max_band_rps en NovedadesView, useScanProgress y workflow_dispatch', () => {
  afterEach(() => {
    resetScanProgressInternalCacheForTests();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sincroniza exactamente las 8 opciones y el default de max_band_rps con .github/workflows/update-and-deploy.yml y calcula estimaciones', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const workflowSrc = readFileSync(
      new URL('../../.github/workflows/update-and-deploy.yml', import.meta.url),
      'utf-8',
    );

    const maxBandRpsBlockMatch = workflowSrc.match(
      /^ {6}max_band_rps:\r?\n((?: {8}[^\n]*\r?\n?)+)/m,
    );
    expect(maxBandRpsBlockMatch).not.toBeNull();
    const block = maxBandRpsBlockMatch?.[1] ?? '';

    const defaultMatch = block.match(/^ {8}default:\s*['"]?([^'"\s]+)['"]?/m);
    expect(defaultMatch?.[1]).toBe('auto');

    const optionsMatch = block.match(
      /^ {8}options:\r?\n((?: {10}-\s+[^\r\n]+\r?\n?)+)/m,
    );
    expect(optionsMatch).not.toBeNull();
    const workflowChoices = (optionsMatch?.[1] ?? '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.startsWith('-'))
      .map((line) => line.replace(/^-\s*/, '').replace(/^['"]|['"]$/g, ''));

    expect(workflowChoices).toEqual([
      'auto',
      '140',
      '130',
      '110',
      '90',
      '85',
      '75',
      '60',
    ]);
    expect(MAX_BAND_RPS_OPTIONS.map((option) => option.value)).toEqual(
      workflowChoices,
    );

    for (const option of MAX_BAND_RPS_OPTIONS) {
      expect(option.label.trim().length).toBeGreaterThan(0);
      expect(option.fullScanEstimate).toMatch(/^~\d+m$/);
      expect(isValidMaxBandRps(option.value)).toBe(true);
    }

    for (const invalid of ['', '120', '999', 'AUTO', '60 ', 140, null, undefined]) {
      expect(isValidMaxBandRps(invalid)).toBe(false);
    }

    expect(getFullScanEstimateLabel('auto')).toBe('~10m');
    expect(getFullScanEstimateLabel('140')).toBe('~9m');
    expect(getFullScanEstimateLabel('130')).toBe('~9m');
    expect(getFullScanEstimateLabel('110')).toBe('~11m');
    expect(getFullScanEstimateLabel('90')).toBe('~13m');
    expect(getFullScanEstimateLabel('85')).toBe('~14m');
    expect(getFullScanEstimateLabel('75')).toBe('~16m');
    expect(getFullScanEstimateLabel('60')).toBe('~20m');
    expect(getFullScanEstimateLabel('invalid' as MaxBandRpsOption)).toBe('~10m');
  });

  it('envía max_band_rps en triggerForcedAntennasScan y useScanProgress.forceScan, mantiene retrocompatibilidad y omite valores inválidos (sin HTTP 422)', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    // 1. Todas las combinaciones válidas con 'rapido' y 'completo'
    for (const scanMode of ['rapido', 'completo'] as const) {
      for (const rps of ['auto', '140', '130', '110', '90', '85', '75', '60'] as const) {
        resetScanProgressInternalCacheForTests();
        fetchSpy.mockResolvedValueOnce(new Response(null, { status: 204 }));
        const res = await triggerForcedAntennasScan({
          token: 'ghp_rps_test_token',
          scanMode,
          maxBandRps: rps,
        });
        expect(res).toEqual({ status: 'dispatched', httpStatus: 204 });
        const sentBody = JSON.parse(
          String(fetchSpy.mock.calls.at(-1)?.[1]?.body),
        ) as Record<string, unknown>;
        expect(sentBody).toEqual({
          ref: 'main',
          inputs: { scan_mode: scanMode, max_band_rps: rps },
        });
      }
    }

    // 2. maxBandRps solo (sin scanMode)
    resetScanProgressInternalCacheForTests();
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await triggerForcedAntennasScan({
      token: 'ghp_rps_only_token',
      maxBandRps: '60',
    });
    expect(
      JSON.parse(String(fetchSpy.mock.calls.at(-1)?.[1]?.body)),
    ).toEqual({
      ref: 'main',
      inputs: { max_band_rps: '60' },
    });

    // 3. Omitido conserva { ref: 'main', inputs: { scan_mode } } y { ref: 'main' }
    resetScanProgressInternalCacheForTests();
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await triggerForcedAntennasScan({
      token: 'ghp_compat_token',
      scanMode: 'completo',
    });
    expect(
      JSON.parse(String(fetchSpy.mock.calls.at(-1)?.[1]?.body)),
    ).toEqual({
      ref: 'main',
      inputs: { scan_mode: 'completo' },
    });

    resetScanProgressInternalCacheForTests();
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await triggerForcedAntennasScan({ token: 'ghp_compat_token' });
    expect(
      JSON.parse(String(fetchSpy.mock.calls.at(-1)?.[1]?.body)),
    ).toEqual({
      ref: 'main',
    });

    // 4. Valores inválidos en tiempo de ejecución se omiten de forma segura (evita HTTP 422)
    for (const badValue of ['999', '120', '', 'AUTO'] as const) {
      resetScanProgressInternalCacheForTests();
      fetchSpy.mockResolvedValueOnce(new Response(null, { status: 204 }));
      await triggerForcedAntennasScan({
        token: 'ghp_invalid_rps_token',
        scanMode: 'rapido',
        maxBandRps: badValue as MaxBandRpsOption,
      });
      expect(
        JSON.parse(String(fetchSpy.mock.calls.at(-1)?.[1]?.body)),
      ).toEqual({
        ref: 'main',
        inputs: { scan_mode: 'rapido' },
      });

      resetScanProgressInternalCacheForTests();
      fetchSpy.mockResolvedValueOnce(new Response(null, { status: 204 }));
      await triggerForcedAntennasScan({
        token: 'ghp_invalid_rps_token',
        maxBandRps: badValue as MaxBandRpsOption,
      });
      expect(
        JSON.parse(String(fetchSpy.mock.calls.at(-1)?.[1]?.body)),
      ).toEqual({
        ref: 'main',
      });
    }

    // 5. useScanProgress.forceScan reenvía el tercer argumento maxBandRps
    resetScanProgressInternalCacheForTests();
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    qc.setQueryData(['scan-status'], null);
    let capturedForceScan: ReturnType<typeof useScanProgress>['forceScan'] | null =
      null;
    function ScanProgressProbe() {
      capturedForceScan = useScanProgress(62230).forceScan;
      return null;
    }
    renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: qc },
        createElement(ScanProgressProbe),
      ),
    );
    expect(capturedForceScan).not.toBeNull();
    const hookRes = await capturedForceScan!(
      'ghp_hook_rps_token',
      'completo',
      '140',
    );
    expect(hookRes).toEqual({ status: 'dispatched', httpStatus: 204 });
    expect(
      JSON.parse(String(fetchSpy.mock.calls.at(-1)?.[1]?.body)),
    ).toEqual({
      ref: 'main',
      inputs: { scan_mode: 'completo', max_band_rps: '140' },
    });
  });

  it('verifica contrato de estado, accesibilidad, propagación, CSS responsive y aislamiento en NovedadesView', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const novedadesSrc = readFileSync(
      new URL('../views/NovedadesView.tsx', import.meta.url),
      'utf-8',
    );
    const eliminacionesSrc = readFileSync(
      new URL('../views/EliminacionesView.tsx', import.meta.url),
      'utf-8',
    );
    const indexCssSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );

    // Estado local por defecto en 'auto' (sin persistencia en localStorage)
    expect(novedadesSrc).toMatch(
      /const \[selectedMaxBandRps,\s*setSelectedMaxBandRps\]\s*=\s*useState<MaxBandRpsOption>\('auto'\);/,
    );
    expect(novedadesSrc).not.toContain('localStorage');

    // Render del <select> accesible con las 8 opciones y validación en onChange
    expect(novedadesSrc).toContain(
      'htmlFor="novedades-corner-mode-rps-select"',
    );
    expect(novedadesSrc).toContain('id="novedades-corner-mode-rps-select"');
    expect(novedadesSrc).toContain('aria-label="Límite RPS hacia MINETUR"');
    expect(novedadesSrc).toContain('value={selectedMaxBandRps}');
    expect(novedadesSrc).toContain('MAX_BAND_RPS_OPTIONS.map(');
    expect(novedadesSrc).toContain('if (isValidMaxBandRps(nextValue))');
    expect(novedadesSrc).toContain(
      'const fullScanEstimate = getFullScanEstimateLabel(selectedMaxBandRps);',
    );
    expect(novedadesSrc).toContain('Completo ({fullScanEstimate})');
    expect(novedadesSrc).toMatch(
      /scanProgress\.forceScan\(\s*tokenOverride,\s*effectiveMode,\s*selectedMaxBandRps,?\s*\)/,
    );

    // Protección frente a cierre accidental al interactuar con el <select> nativo
    expect(novedadesSrc).toContain('onMouseDown={(event) => event.stopPropagation()}');
    expect(novedadesSrc).toContain('onPointerDown={(event) => event.stopPropagation()}');
    expect(novedadesSrc).toContain('onClick={(event) => event.stopPropagation()}');
    expect(novedadesSrc).toContain("event.key === 'ArrowUp'");
    expect(novedadesSrc).toContain("event.key === 'ArrowDown'");
    expect(novedadesSrc).toContain('event.currentTarget.blur();');
    expect(novedadesSrc).toContain('event.target instanceof HTMLSelectElement');
    expect(novedadesSrc).toContain('event.target instanceof HTMLOptionElement');

    // Render SSR del selector con 'auto' seleccionado por defecto y las 8 opciones
    const selectMarkup = renderToStaticMarkup(
      createElement(
        'select',
        {
          id: 'novedades-corner-mode-rps-select',
          defaultValue: 'auto',
          'aria-label': 'Límite RPS hacia MINETUR',
        },
        MAX_BAND_RPS_OPTIONS.map((option) =>
          createElement('option', { key: option.value, value: option.value }, option.label),
        ),
      ),
    );
    expect(selectMarkup).toContain('<option value="auto" selected="">');
    for (const option of MAX_BAND_RPS_OPTIONS) {
      expect(selectMarkup).toContain(`value="${option.value}"`);
    }

    // EliminacionesView sigue siendo monitor de solo lectura sin disparador manual
    expect(eliminacionesSrc).not.toContain('forceScan');
    expect(eliminacionesSrc).not.toContain('novedades-corner-mode-popover');

    // Reglas CSS de claro/oscuro y móvil
    expect(indexCssSource).toContain('.novedades-corner-mode-rps');
    expect(indexCssSource).toContain('.novedades-corner-mode-rps-label');
    expect(indexCssSource).toContain('.novedades-corner-mode-rps-select');
    expect(indexCssSource).toContain(
      '.novedades-corner-mode-rps-select:focus-visible',
    );
    expect(indexCssSource).toContain(
      "[data-theme='dark'] .novedades-corner-mode-rps-select option",
    );
    expect(indexCssSource).toContain('.novedades-corner-mode-actions');
    expect(indexCssSource).toMatch(
      /@media\s*\(max-width:\s*520px\)\s*\{[\s\S]*?\.novedades-corner-mode-rps-select/,
    );
    expect(indexCssSource).toContain(
      "html[data-view-mode='mobile'] .novedades-corner-mode-rps-select",
    );
  });
});

describe('M6 R2 — Regresiones Opción B (Findings 1-3), relevo rápido optimista (Finding 4) y newAntennas v2 sin bandsScannedAt (Challenge 4)', () => {
  afterEach(() => {
    resetScanProgressInternalCacheForTests();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('NovedadesView aplica correcciones de máquina de estados Opción B (Findings 1, 2 y 3) sin exportar símbolos no-componente', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const novedadesSrc = readFileSync(
      new URL('../views/NovedadesView.tsx', import.meta.url),
      'utf-8',
    );

    // Finding 1: isModePopoverVisible unificado + reset de modePopoverOpen cuando arranca un escaneo
    expect(novedadesSrc).toMatch(
      /const isModePopoverVisible\s*=\s*modePopoverOpen\s*&&\s*!scanProgress\.isScanning\s*&&\s*!isDispatching;/,
    );
    expect(novedadesSrc).toMatch(
      /if\s*\(prevIsScanning\s*!==\s*scanProgress\.isScanning\)\s*\{\s*setPrevIsScanning\(scanProgress\.isScanning\);\s*if\s*\(scanProgress\.isScanning\s*&&\s*modePopoverOpen\)\s*\{\s*setModePopoverOpen\(false\);\s*\}\s*\}/,
    );
    expect(novedadesSrc).toContain(
      'if (!keyPopoverOpen && !isModePopoverVisible)',
    );
    expect(novedadesSrc).toContain('}, [keyPopoverOpen, isModePopoverVisible]);');
    expect(novedadesSrc).toContain('{isModePopoverVisible && (');
    expect(novedadesSrc).toContain("isModePopoverVisible ? ' is-open' : ''");
    expect(novedadesSrc).toContain(
      'aria-expanded={isModePopoverVisible || keyPopoverOpen}',
    );

    // Finding 2: error transitorio mantiene pendingScanMode si #novedades-corner-key-popover sigue abierto
    expect(novedadesSrc).toContain('const keyPopoverOpenRef = useRef(keyPopoverOpen);');
    expect(novedadesSrc).toMatch(
      /useEffect\(\(\)\s*=>\s*\{\s*keyPopoverOpenRef\.current\s*=\s*keyPopoverOpen;\s*\},\s*\[keyPopoverOpen\]\);/,
    );
    expect(novedadesSrc).toMatch(
      /if\s*\(!keyPopoverOpenRef\.current\)\s*\{\s*setPendingScanMode\(null\);\s*\}\s*showCornerFeedback\('err',\s*3000\);/,
    );

    // Finding 3: guardia síncrona dispatchInFlightRef + envío estricto con tokenDraft no vacío
    expect(novedadesSrc).toContain('const dispatchInFlightRef = useRef(false);');
    expect(novedadesSrc).toMatch(
      /if\s*\(dispatchInFlightRef\.current\)\s*\{\s*return;\s*\}\s*dispatchInFlightRef\.current\s*=\s*true;/,
    );
    expect(novedadesSrc).toMatch(
      /finally\s*\{\s*dispatchInFlightRef\.current\s*=\s*false;\s*setIsDispatching\(false\);\s*\}/,
    );
    expect(novedadesSrc).toContain(
      'const canSubmitKeyPopover = tokenDraft.trim().length > 0 && !isDispatching;',
    );
    expect(novedadesSrc).toContain(
      "void runForcedScanDispatch(trimmed, pendingScanMode ?? 'rapido');",
    );
    expect(novedadesSrc).not.toContain('getStoredScanDispatchToken');
    expect(novedadesSrc).not.toContain('canUseStoredToken');

    // Garantizar que NovedadesView.tsx solo exporta el componente (sin avisos react/only-export-components)
    const exportedDecls = novedadesSrc.match(/^export\s+/gm) ?? [];
    expect(exportedDecls).toHaveLength(1);
    expect(novedadesSrc).toContain('export function NovedadesView()');

    // SSR durante escaneo activo: botón sin .is-open, aria-expanded="false" y popover desmontado
    const sample = createSampleCustomDataset();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['antenas-dataset'], sample);
    queryClient.setQueryData<NovedadesDataset>(['novedades-dataset'], {
      updatedAt: '2026-12-01T23:24:46Z',
      scanId: 'scan-r2-base',
      previousScanAt: '2026-12-01T01:48:32Z',
      isBaselineScan: false,
      total: 0,
      antenasNuevas: 0,
      frecuenciasNuevas: 0,
      novedades: [],
    });
    const nowIso = new Date().toISOString();
    queryClient.setQueryData<ScanStatusPayload>(['scan-status'], {
      schemaVersion: 2,
      state: 'running',
      scanId: 'scan-r2-active',
      trigger: 'workflow_dispatch',
      recordNovedades: true,
      part: '1/2',
      phase: 'censo',
      startedAt: nowIso,
      updatedAt: nowIso,
      censusBoxesVisited: 10,
      estimatedCensusBoxes: 196,
      discoveredAntennas: 0,
      scannedAntennas: 0,
      totalAntennas: 61203,
      percent: 0.05,
      scanMode: 'rapido',
    });

    const root = createRootRoute({ component: Outlet });
    const novR = createRoute({
      getParentRoute: () => root,
      path: '/novedades',
      component: NovedadesView,
    });
    const router = createRouter({
      routeTree: root.addChildren([novR]),
      history: createMemoryHistory({ initialEntries: ['/novedades'] }),
    });
    await router.load();
    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          WorkspaceProvider,
          null,
          createElement(RouterProvider, { router }),
        ),
      ),
    );

    expect(html).not.toContain('id="novedades-corner-mode-popover"');
    const btnIdIdx = html.indexOf('id="novedades-corner-scan-btn"');
    const btnStart = html.lastIndexOf('<button', btnIdIdx);
    const btnEnd = html.indexOf('</button>', btnIdIdx) + '</button>'.length;
    const btnSegment = html.slice(btnStart, btnEnd);
    expect(btnSegment).toContain('class="novedades-corner-scan-btn is-scanning"');
    expect(btnSegment).not.toContain('is-open');
    expect(btnSegment).toContain('aria-expanded="false"');
  });

  it('shouldAdoptCompletedOptimisticScan y fetchLiveScanStatus relevan de inmediato un escaneo rapido completado/detenido <35 s y rechazan históricos obsoletos', async () => {
    const dispatchedAtMs = Date.parse('2026-12-02T12:00:00Z');
    const baseOptimistic = {
      baselineScanId: 'scan-prev-100',
      adoptedRunId: '',
      dispatchedAtMs,
    };

    const makePayload = (
      overrides: Partial<ScanStatusPayload>,
    ): ScanStatusPayload => ({
      schemaVersion: 2,
      state: 'completed',
      scanId: 'scan-fast-200',
      trigger: 'workflow_dispatch',
      recordNovedades: true,
      part: '1/1',
      phase: 'frecuencias',
      startedAt: '2026-12-02T12:00:02Z',
      updatedAt: '2026-12-02T12:00:25Z',
      censusBoxesVisited: 196,
      estimatedCensusBoxes: 196,
      discoveredAntennas: 61203,
      scannedAntennas: 61203,
      totalAntennas: 61203,
      percent: 100,
      scanMode: 'rapido',
      noChanges: true,
      ...overrides,
    });

    // 1. Pruebas unitarias puras de shouldAdoptCompletedOptimisticScan
    expect(
      shouldAdoptCompletedOptimisticScan(
        makePayload({ state: 'completed', startedAt: '2026-12-02T12:00:02Z' }),
        baseOptimistic,
      ),
    ).toBe(true);
    expect(
      shouldAdoptCompletedOptimisticScan(
        makePayload({ state: 'stopped', startedAt: '2026-12-02T11:59:30Z' }), // límite exacto -30_000 ms
        baseOptimistic,
      ),
    ).toBe(true);
    // Rechaza histórico obsoleto (< dispatchedAtMs - 30_000), incluso si baselineScanId estaba vacío
    expect(
      shouldAdoptCompletedOptimisticScan(
        makePayload({
          state: 'completed',
          scanId: 'scan-old-050',
          startedAt: new Date(dispatchedAtMs - 30_001).toISOString(),
        }),
        { ...baseOptimistic, baselineScanId: '' },
      ),
    ).toBe(false);
    expect(
      shouldAdoptCompletedOptimisticScan(
        makePayload({
          state: 'stopped',
          scanId: 'scan-old-049',
          startedAt: '2026-12-02T11:50:00Z',
        }),
        { ...baseOptimistic, baselineScanId: '' },
      ),
    ).toBe(false);
    // Rechaza mismo baselineScanId, startedAt inválido, estado running/idle y null
    expect(
      shouldAdoptCompletedOptimisticScan(
        makePayload({ scanId: 'scan-prev-100' }),
        baseOptimistic,
      ),
    ).toBe(false);
    expect(
      shouldAdoptCompletedOptimisticScan(
        makePayload({ startedAt: '' }),
        baseOptimistic,
      ),
    ).toBe(false);
    expect(
      shouldAdoptCompletedOptimisticScan(
        makePayload({ state: 'running' }),
        baseOptimistic,
      ),
    ).toBe(false);
    expect(shouldAdoptCompletedOptimisticScan(null, baseOptimistic)).toBe(
      false,
    );
    // Mantiene adopción explícita por adoptedRunId
    expect(
      shouldAdoptCompletedOptimisticScan(
        makePayload({
          scanId: 'run-adopted-777',
          startedAt: '2026-12-02T11:00:00Z',
        }),
        { ...baseOptimistic, adoptedRunId: 'run-adopted-777' },
      ),
    ).toBe(true);

    // 2. End-to-end con triggerForcedAntennasScan + fetchLiveScanStatus (<35 s, sin adoptedRunId)
    const storageMap = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => storageMap.get(key) ?? null,
        setItem: (key: string, val: string) => {
          storageMap.set(key, String(val));
        },
        removeItem: (key: string) => {
          storageMap.delete(key);
        },
      },
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const nowMs = Date.now();
    const fastCompletedDoc = makePayload({
      scanId: 'scan-rapido-fast-901',
      state: 'completed',
      startedAt: new Date(nowMs - 2_000).toISOString(),
      updatedAt: new Date(nowMs + 12_000).toISOString(),
      checkedAt: new Date(nowMs + 12_000).toISOString(),
    });
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    qc.setQueryData<ScanStatusPayload>(
      ['scan-status'],
      makePayload({
        scanId: 'scan-baseline-900',
        startedAt: new Date(nowMs - 600_000).toISOString(),
        updatedAt: new Date(nowMs - 540_000).toISOString(),
      }),
    );

    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const dispRes = await triggerForcedAntennasScan({
      token: 'ghp_fast_handoff_test',
      scanMode: 'rapido',
      totalAntennas: 61203,
      queryClient: qc,
    });
    expect(dispRes.status).toBe('dispatched');

    const seenUrls: string[] = [];
    fetchSpy.mockImplementation(async (input) => {
      const url = String(input);
      seenUrls.push(url);
      if (url.includes('/git/ref/heads/scan-status')) {
        return new Response(
          JSON.stringify({ object: { sha: 'sha-fast-901' } }),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              ETag: '"etag-fast-901"',
              'X-RateLimit-Remaining': '4999',
            },
          },
        );
      }
      if (url.includes('/sha-fast-901/scan-status.json')) {
        return new Response(JSON.stringify(fastCompletedDoc), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('Not found', { status: 404 });
    });

    const adoptedFast = await fetchLiveScanStatus();
    expect(adoptedFast).toMatchObject({
      state: 'completed',
      scanId: 'scan-rapido-fast-901',
      scanMode: 'rapido',
      noChanges: true,
    });
    // Relevo inmediato sin tener que esperar ni sondear /actions/runs
    expect(seenUrls.some((u) => u.includes('/actions/workflows/'))).toBe(false);

    // 3. Si baselineScanId estaba vacío y scan-status.json trae un histórico completed antiguo (>30 s antes), NO sale del estado optimista
    resetScanProgressInternalCacheForTests();
    fetchSpy.mockReset();
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const dispNoBaseline = await triggerForcedAntennasScan({
      token: 'ghp_fast_handoff_test',
      scanMode: 'rapido',
      totalAntennas: 61203,
    });
    expect(dispNoBaseline.status).toBe('dispatched');

    const staleHistoricalDoc = makePayload({
      scanId: 'scan-ancient-001',
      state: 'completed',
      startedAt: new Date(Date.now() - 600_000).toISOString(),
      updatedAt: new Date(Date.now() - 580_000).toISOString(),
    });
    fetchSpy.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/git/ref/heads/scan-status')) {
        return new Response(
          JSON.stringify({ object: { sha: 'sha-ancient-001' } }),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              ETag: '"etag-ancient-001"',
              'X-RateLimit-Remaining': '4998',
            },
          },
        );
      }
      if (url.includes('/sha-ancient-001/scan-status.json')) {
        return new Response(JSON.stringify(staleHistoricalDoc), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/actions/workflows/update-and-deploy.yml/runs')) {
        return new Response(JSON.stringify({ workflow_runs: [] }), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'X-RateLimit-Remaining': '4997',
          },
        });
      }
      return new Response('Not found', { status: 404 });
    });

    const stillOptimistic = await fetchLiveScanStatus();
    expect(stillOptimistic?.state).toBe('running');
    expect(stillOptimistic?.scanId).not.toBe('scan-ancient-001');
  });

  it('mergeLiveDeltaIntoAntenasDataset rechaza newAntennas v2 sin bandsScannedAt cuando delta.updatedAt < baseDataset.updatedAt y acepta cuando >=', () => {
    const sample = createSampleCustomDataset();
    const baseUpdatedAt = '2026-12-01T23:24:46Z';
    const baseV2: AntenasDataset = {
      ...sample,
      schemaVersion: 2,
      updatedAt: baseUpdatedAt,
      antenas: [
        {
          ...sample.antenas[1],
          bandas: ['1800 MHz'],
          frecuencias: ['1805.10 - 1825.10'],
          concesiones: [{ ref: 'ORA-FRESH-V2', freq: '1805.10 - 1825.10' }],
          bandsScannedAt: undefined,
        },
      ],
    };

    // 1. Delta obsoleto (delta.updatedAt < baseDataset.updatedAt) con newAntennas v2 sin bandsScannedAt coincidiendo por (op, gid)
    const staleDeltaWithoutScannedAt = accumulateLiveDeltaChunks(
      [
        {
          schemaVersion: 2,
          scanId: 'scan-stale-v2-new',
          seq: 1,
          chunkIndex: 0,
          isTail: true,
          updatedAt: '2026-11-30T12:00:00Z',
          recordNovedades: false,
          previousScanAt: '2026-11-29T00:00:00Z',
          newAntennas: [
            {
              ...sample.antenas[1],
              id: 'ORANGE ESPAGNE, S.A.U. - ALIAS-SAME-GID',
              bandas: undefined,
              frecuencias: undefined,
              concesiones: [{ ref: 'ORA-STALE-V2', freq: '925.10 - 935.10' }],
              bandsScannedAt: undefined,
            },
          ],
          bandPatches: [],
          novedades: [],
        },
      ],
      'scan-stale-v2-new',
    );

    const mergedStale = mergeLiveDeltaIntoAntenasDataset(
      baseV2,
      staleDeltaWithoutScannedAt,
    );
    expect(mergedStale).toBe(baseV2);
    expect(mergedStale.antenas).toHaveLength(1);
    expect(mergedStale.antenas[0].bandas).toEqual(['1800 MHz']);
    expect(mergedStale.antenas[0].concesiones).toEqual([
      { ref: 'ORA-FRESH-V2', freq: '1805.10 - 1825.10' },
    ]);

    // 2. Delta más reciente (delta.updatedAt > baseDataset.updatedAt) con newAntennas v2 sin bandsScannedAt -> SÍ aplica e hidrata
    const freshDeltaWithoutScannedAt = accumulateLiveDeltaChunks(
      [
        {
          schemaVersion: 2,
          scanId: 'scan-fresh-v2-new',
          seq: 2,
          chunkIndex: 0,
          isTail: true,
          updatedAt: '2026-12-02T03:00:00Z',
          recordNovedades: true,
          previousScanAt: baseUpdatedAt,
          newAntennas: [
            {
              ...sample.antenas[1],
              id: 'ORANGE ESPAGNE, S.A.U. - ALIAS-SAME-GID',
              bandas: undefined,
              frecuencias: undefined,
              concesiones: [
                { ref: 'ORA-700', freq: '758.00 - 768.00' },
                { ref: 'ORA-3500', freq: '3500.00 - 3600.00' },
              ],
              bandsScannedAt: undefined,
            },
          ],
          bandPatches: [],
          novedades: [],
        },
      ],
      'scan-fresh-v2-new',
    );

    const mergedFresh = mergeLiveDeltaIntoAntenasDataset(
      baseV2,
      freshDeltaWithoutScannedAt,
    );
    expect(mergedFresh.antenas).toHaveLength(1);
    expect(mergedFresh.antenas[0].bandas).toEqual(['700 MHz', '3500 MHz']);
    expect(mergedFresh.antenas[0].frecuencias).toEqual([
      '758.00 - 768.00',
      '3500.00 - 3600.00',
    ]);
    expect(mergedFresh.antenas[0].concesiones).toEqual([
      { ref: 'ORA-700', freq: '758.00 - 768.00' },
      { ref: 'ORA-3500', freq: '3500.00 - 3600.00' },
    ]);

    // 3. Límite exacto (delta.updatedAt === baseDataset.updatedAt) -> SÍ acepta (isPatchNewerOrEqual)
    const equalDeltaWithoutScannedAt = accumulateLiveDeltaChunks(
      [
        {
          schemaVersion: 2,
          scanId: 'scan-equal-v2-new',
          seq: 3,
          chunkIndex: 0,
          isTail: true,
          updatedAt: baseUpdatedAt,
          recordNovedades: false,
          previousScanAt: '2026-11-30T00:00:00Z',
          newAntennas: [
            {
              ...sample.antenas[1],
              id: 'ORANGE ESPAGNE, S.A.U. - ALIAS-SAME-GID',
              bandas: undefined,
              frecuencias: undefined,
              concesiones: [{ ref: 'ORA-EQUAL', freq: '2110.00 - 2120.00' }],
              bandsScannedAt: undefined,
            },
          ],
          bandPatches: [],
          novedades: [],
        },
      ],
      'scan-equal-v2-new',
    );

    const mergedEqual = mergeLiveDeltaIntoAntenasDataset(
      baseV2,
      equalDeltaWithoutScannedAt,
    );
    expect(mergedEqual.antenas).toHaveLength(1);
    expect(mergedEqual.antenas[0].bandas).toEqual(['2100 MHz']);
  });
});

describe('Mapa — Modo oscuro sincronizado en opciones flotantes (GPS, medir, bandas, capas y controles MapLibre)', () => {
  it('aplica los tokens y reglas oscuras de src/styles/map.css con [data-theme="dark"] independientemente de la capa base (p. ej. Google Estándar)', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const mapCssSource = readFileSync(
      new URL('../styles/map.css', import.meta.url),
      'utf-8',
    );

    // 1. Los tokens de superficie/texto/acento oscuro de las herramientas flotantes dependen de [data-theme='dark'] y son totalmente opacos
    expect(mapCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.antenas-map-root\s*\{[\s\S]*?--map-surface:\s*#0f172a;[\s\S]*?--map-text:\s*#f8fafc;[\s\S]*?--map-accent-surface:\s*#0f2942;/,
    );
    expect(mapCssSource).not.toContain('backdrop-filter');

    // 2. El botón activo usa superficie opaca --map-accent-surface para mantenerse oscuro y legible sobre capas claras
    expect(mapCssSource).toMatch(
      /\.map-tool-btn\.is-active\s*\{[\s\S]*?background:\s*var\(--map-accent-surface\);/,
    );

    // 3. Ninguna regla de controles flotantes, desplegable de capas o controles MapLibre queda atada solo a data-map-dark
    const dataMapDarkMatches =
      mapCssSource.match(/\.antenas-map-root\[data-map-dark='true'\]/g) ?? [];
    expect(dataMapDarkMatches).toHaveLength(1);
    expect(mapCssSource).toMatch(
      /\.antenas-map-root\[data-map-dark='true'\],\s*\[data-theme='dark'\]\s+\.antenas-map-root\s*\{\s*background-color:\s*#0b1120;\s*\}/,
    );

    // 4. Los subcontroles internos del desplegable y controles nativos MapLibre responden a [data-theme='dark']
    expect(mapCssSource).toContain(
      "[data-theme='dark'] .antenas-map-root .map-clustering-segment.is-selected",
    );
    expect(mapCssSource).toContain(
      "[data-theme='dark'] .antenas-map-root .map-unico-action-btn.is-unico-active",
    );
    expect(mapCssSource).toContain(
      "[data-theme='dark'] .antenas-map-root .map-unico-action-btn.is-rmr-active",
    );
    expect(mapCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.antenas-map-root\s+\.map-carteles-5g-segment\[data-mode='show'\]\.is-selected/,
    );
    expect(mapCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.antenas-map-root\s+\.maplibregl-ctrl-group\s+button\s+\.maplibregl-ctrl-icon/,
    );
    expect(mapCssSource).not.toContain('maplibregl-ctrl-attrib');
  });
});

describe('Menú de secciones — Sin cabecera superior ni separadores, espaciado compacto, botón X +50% y "Versión 1.2.4" centrado abajo', () => {
  it('elimina la cabecera superior, quita barras separadoras y acorta distancias verticales, amplía la X un 50% y muestra "Versión 1.2.4" centrado al fondo', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['antenas-dataset'], createSampleCustomDataset());
    queryClient.setQueryData(['scan-status'], null);

    const root = createRootRoute({
      component: RootLayout,
      notFoundComponent: NotFoundView,
    });
    const mapRoute = createRoute({
      getParentRoute: () => root,
      path: '/',
      component: MapaView,
    });
    const testRouter = createRouter({
      routeTree: root.addChildren([mapRoute]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
    await testRouter.load();

    const fullHtml = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          WorkspaceProvider,
          null,
          createElement(RouterProvider, { router: testRouter }),
        ),
      ),
    );

    const drawerStart = fullHtml.indexOf('id="sections-drawer"');
    expect(drawerStart).toBeGreaterThan(-1);
    const drawerEnd = fullHtml.indexOf('</aside>', drawerStart);
    expect(drawerEnd).toBeGreaterThan(drawerStart);
    const drawerHtml = fullHtml.slice(drawerStart, drawerEnd);

    // 1. La cabecera superior ("Secciones · Navegación y apariencia · Redes Moviles España") se elimina y el contenido sube directamente al inicio del cajón
    expect(drawerHtml).not.toContain('class="sidebar-header"');
    expect(drawerHtml).not.toContain('sidebar-header-title');
    expect(drawerHtml).not.toContain('sidebar-header-sub');
    expect(drawerHtml).not.toContain('Navegación y apariencia');
    expect(drawerHtml).toMatch(
      /^id="sections-drawer"[^>]*><div class="sidebar-scroll"><section class="panel-section">/,
    );

    // 2. El botón X del menú de secciones mantiene id/clases y amplía el icono SVG un 50% (16 -> 24)
    const closeRowIdx = drawerHtml.indexOf('class="sections-close-row"');
    expect(closeRowIdx).toBeGreaterThan(-1);
    const versionIdx = drawerHtml.indexOf('class="sections-version-footer"');
    expect(versionIdx).toBeGreaterThan(closeRowIdx);

    const closeRowMarkup = drawerHtml.slice(closeRowIdx, versionIdx);
    expect(closeRowMarkup).toContain('id="sections-drawer-close-btn"');
    expect(closeRowMarkup).toContain('class="filter-close-btn"');
    expect(closeRowMarkup).toContain('width="24"');
    expect(closeRowMarkup).toContain('height="24"');

    // 3. Pie centrado abajo con la versión exacta solicitada y atribución cartográfica mínima debajo
    const versionMarkup = drawerHtml.slice(versionIdx);
    expect(versionMarkup).toContain('class="sections-version-badge"');
    expect(versionMarkup).not.toContain('sections-version-dot');
    expect(versionMarkup).toContain('class="sections-version-text">Versión 1.2.4</span>');
    const attributionIdx = drawerHtml.indexOf('class="sections-map-attribution"');
    expect(attributionIdx).toBeGreaterThan(versionIdx);
    const attributionMarkup = drawerHtml.slice(attributionIdx);
    expect(attributionMarkup).toContain('OpenFreeMap');
    expect(attributionMarkup).toContain('© OpenStreetMap');
    expect(attributionMarkup).toContain('© Google');

    // 4. Reglas CSS en src/styles/index.css: sin separadores, distancias verticales reducidas, X +50% (51px base/sobremesa y 48px en <=355px) y pie centrado
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const indexCssSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );

    expect(indexCssSource).not.toContain('.sections-drawer .sidebar-header');
    expect(indexCssSource).toMatch(
      /\.sections-drawer\s+\.sidebar-scroll\s*\{[^}]*padding:\s*10px\s+16px\s+14px;[^}]*gap:\s*10px;/s,
    );
    expect(indexCssSource).toMatch(
      /\.sections-drawer\s+\.panel-section\s*\{[^}]*padding-bottom:\s*0;[^}]*border-bottom:\s*none;/s,
    );
    expect(indexCssSource).toMatch(
      /\.sections-drawer\s+\.field-label\s*\{[^}]*margin-bottom:\s*5px;/s,
    );
    expect(indexCssSource).toMatch(
      /\.sections-close-row\s+\.filter-close-btn\s*\{[^}]*width:\s*51px;[^}]*min-height:\s*51px;/s,
    );
    expect(indexCssSource).toMatch(
      /\.sections-close-row\s+\.filter-close-btn\s*\{[^}]*width:\s*48px;[^}]*min-height:\s*48px;/s,
    );
    expect(indexCssSource).toMatch(
      /html\[data-view-mode='desktop'\]\s+\.sections-close-row\s+\.filter-close-btn\s*\{[^}]*width:\s*51px;[^}]*min-height:\s*51px;/s,
    );
    expect(indexCssSource).toMatch(
      /\.sections-version-footer\s*\{[^}]*margin-top:\s*0;[^}]*text-align:\s*center;[^}]*grid-column:\s*2;[^}]*grid-row:\s*1;/s,
    );
    expect(indexCssSource).toMatch(
      /\.sections-close-row\s+\.filter-close-btn\s*\{[^}]*grid-column:\s*3;[^}]*grid-row:\s*1;[^}]*justify-self:\s*end;/s,
    );
  });
});

describe('Mapa — FilterPanel: resaltado visual de tarjetas de bandas igualado al de operadoras', () => {
  it('aplica a .band-filter-pill el mismo fondo, borde y color que .operator-pill.is-active y mantiene los estados activo/hover/excluir', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const indexCssSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );

    expect(indexCssSource).toMatch(
      /\.band-filter-pill\s*\{[^}]*border:\s*1\.5px\s+solid\s+#7c3aed;[^}]*background:\s*var\(--bg-surface-subtle\);[^}]*color:\s*var\(--text-primary\);/s,
    );
    expect(indexCssSource).toMatch(
      /\.band-filter-pill:hover\s*\{[^}]*border-color:\s*#6d28d9;[^}]*background:\s*var\(--bg-surface-hover\);[^}]*color:\s*var\(--text-primary\);/s,
    );
    expect(indexCssSource).toMatch(
      /\.band-filter-pill\.is-active\s*\{[^}]*background:\s*var\(--accent-soft\);[^}]*border-color:\s*var\(--accent-primary\);[^}]*color:\s*var\(--accent-primary\);/s,
    );
    expect(indexCssSource).toMatch(
      /\.band-filter-pill\.is-active:hover\s*\{[^}]*background:\s*var\(--accent-soft-strong\);[^}]*border-color:\s*var\(--accent-primary\);/s,
    );
  });
});

describe('Mapa — Capas cartográficas: tarjeta de clustering, bordes neón azul verdoso y separación compacta sin divisores', () => {
  it('envuelve el selector de clustering en .map-layer-group-card, elimina todos los divisores del desplegable y aplica bordes neón azul verdoso en modo claro y oscuro', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const [mapOverlaysSource, mapCssSource] = [
      readFileSync(
        new URL('../components/map/MapOverlays.tsx', import.meta.url),
        'utf-8',
      ),
      readFileSync(new URL('../styles/map.css', import.meta.url), 'utf-8'),
    ];

    const idxStyles = mapOverlaysSource.indexOf(
      'className="map-style-options-list"',
    );
    const idxUnico = mapOverlaysSource.indexOf('id="map-unico-5g-section"');
    const idxRmr = mapOverlaysSource.indexOf('id="map-rmr-5g-section"');
    const idxDualRow1 = mapOverlaysSource.indexOf(
      'className={`map-dual-layer-row map-clustering-backhaul-row',
    );
    const idxClustering = mapOverlaysSource.indexOf(
      'id="map-clustering-level-control"',
    );
    const idxBackhaul = mapOverlaysSource.indexOf('id="map-backhaul-section"');
    const idxDualRow2 = mapOverlaysSource.indexOf(
      'className="map-dual-layer-row map-small-cells-row"',
    );
    const idxMicros = mapOverlaysSource.indexOf('id="map-micros-control"');
    const idxCarteles = mapOverlaysSource.indexOf(
      'id="map-carteles-5g-control"',
    );
    const idxLock3d = mapOverlaysSource.indexOf('id="map-lock-3d-option"');

    expect(idxStyles).toBeGreaterThan(-1);
    expect(idxUnico).toBeGreaterThan(idxStyles);
    expect(idxRmr).toBeGreaterThan(idxUnico);
    expect(idxDualRow1).toBeGreaterThan(idxRmr);
    expect(idxClustering).toBeGreaterThan(idxDualRow1);
    expect(idxBackhaul).toBeGreaterThan(idxClustering);
    expect(idxDualRow2).toBeGreaterThan(idxBackhaul);
    expect(idxMicros).toBeGreaterThan(idxDualRow2);
    expect(idxCarteles).toBeGreaterThan(idxMicros);
    expect(idxLock3d).toBeGreaterThan(idxCarteles);

    // Clustering dentro de su propia tarjeta .map-layer-group-card dentro de la 1.ª fila doble
    const clusteringBlock = mapOverlaysSource.slice(idxClustering, idxBackhaul);
    expect(clusteringBlock).toContain(
      'className="map-layer-group-card map-clustering-control map-clustering-card"',
    );

    // Sin divisores intermedios entre las tarjetas para reducir ~80% el hueco (de 14px a 3px)
    const cardsBlock = mapOverlaysSource.slice(idxUnico, idxLock3d);
    expect(cardsBlock).not.toContain('map-style-popover-divider');

    // Sin divisores entre las tarjetas dobles ni antes de "Bloquear vista 3D / vertical"
    const afterMicrosBlock = mapOverlaysSource.slice(idxMicros, idxLock3d);
    expect(afterMicrosBlock).not.toContain('map-style-popover-divider');
    expect(mapOverlaysSource).not.toContain('map-style-popover-divider');
    expect(mapCssSource).not.toContain('.map-style-popover-divider');

    // Bordes azul verdoso con efecto neón en modo claro y modo oscuro aplicados a todas las tarjetas
    expect(mapCssSource).toMatch(
      /\.antenas-map-root\s*\{[^}]*--map-card-border:\s*#14b8a6;/s,
    );
    expect(mapCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.antenas-map-root\s*\{[^}]*--map-card-border:\s*#2dd4bf;/s,
    );
    expect(mapCssSource).toMatch(
      /\.map-layer-group-card\s*\{[^}]*border:\s*1\.5px\s+solid\s+var\(--map-card-border\);/s,
    );
    expect(mapCssSource).toMatch(
      /\.map-layer-group-card\s*\{[^}]*box-shadow:[^}]*var\(--map-card-glow\)[^}]*inset[^}]*var\(--map-card-glow-inset\)/s,
    );
    expect(mapCssSource).toMatch(
      /\.map-clustering-segmented\s*\{[^}]*background:\s*var\(--map-surface\);[^}]*border:\s*1px\s+solid\s+var\(--map-border-strong\);/s,
    );
  });
});


describe('Menú de secciones — tarjetas y botón de cierre con bordes neón de 3 px', () => {
  it('aplica borde neón azul verdoso de 3 px a navegación, apariencia y estado del censo, neón rojo al cierre y no toca la insignia de versión', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const indexCss = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );

    // Variables neón en modo claro y oscuro
    expect(indexCss).toMatch(
      /\.sections-drawer\s*\{[^}]*--sections-neon-border:\s*#14b8a6;[^}]*--sections-neon-red-border:\s*#ef4444;/s,
    );
    expect(indexCss).toMatch(
      /\[data-theme='dark'\]\s+\.sections-drawer\s*\{[^}]*--sections-neon-border:\s*#2dd4bf;[^}]*--sections-neon-red-border:\s*#f87171;/s,
    );

    // Tarjetas: navegación, apariencia/instalar app y estado del censo con borde 2,4 px (20 % más fino que el botón de cierre) y resplandor
    expect(indexCss).toMatch(
      /\.sections-drawer \.sections-nav-item,\s*\.sections-drawer \.sections-theme-toggle,\s*\.sections-drawer \.sections-dataset-badge\s*\{[^}]*border:\s*2\.4px\s+solid\s+var\(--sections-neon-border\);[^}]*box-shadow:[^}]*var\(--sections-neon-glow\)[^}]*inset[^}]*var\(--sections-neon-glow-inset\)/s,
    );

    // Botón de cierre del menú en neón rojo con borde de 3 px e icono luminoso
    expect(indexCss).toMatch(
      /\.sections-drawer \.sections-close-row \.filter-close-btn\s*\{[^}]*border:\s*3px\s+solid\s+var\(--sections-neon-red-border\);[^}]*box-shadow:[^}]*var\(--sections-neon-red-glow\)/s,
    );
    expect(indexCss).toMatch(
      /\.sections-drawer \.sections-close-row \.filter-close-btn svg\s*\{[^}]*filter:\s*drop-shadow/s,
    );

    // El botón de cierre de FilterPanel tiene borde neón rojo y la insignia de versión no recibe neón
    expect(indexCss).toMatch(
      /\.filter-close-btn\s*\{[^}]*border:\s*2px\s+solid\s+#ef4444;[^}]*box-shadow:/s,
    );
    expect(indexCss).not.toMatch(/sections-version[^{]*\{[^}]*--sections-neon/s);
    expect(indexCss).not.toMatch(/\.sections-version-badge\s*\{[^}]*sections-neon/s);
  });
});

describe('Filtro virtual "N78+" (Movistar N78 y DIGI en emplazamiento compartido < 18 m)', () => {
  const MOV_PLUS_ID = 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2878001';
  const DIGI_A_ID = 'DIGI SPAIN TELECOM, S.L.U. - 2878002';
  const MOV_LONE_ID = 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 0178003';
  const ORANGE_ID = 'ORANGE ESPAGNE, S.A.U. - 2878004';
  const DIGI_C_ID = 'DIGI SPAIN TELECOM, S.L.U. - 2878005';
  const MOV_NO_N78_ID = 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 0878006';
  const DIGI_E_ID = 'DIGI SPAIN TELECOM, S.L.U. - 0878007';

  function createN78PlusDataset(): AntenasDataset {
    const base = createSampleCustomDataset();
    // Todas con conjuntos de bandas "Macro" (ni Micro ni Cartel 5G N78+B3, que jamás se fusionan con Macro)
    const antenas: AntennaRecord[] = [
      {
        // Sitio A: Movistar N78 + DIGI a ~1 m -> ambos N78+ (DIGI comparte la N78 de Telefónica)
        id: MOV_PLUS_ID,
        gid: '2878001',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        lat: 40.4168,
        lon: -3.7038,
        dir: 'GRAN VIA 28',
        mun: 'MADRID',
        prov: 'MADRID',
        bandas: ['3500 MHz', '1800 MHz', '800 MHz'],
      },
      {
        id: DIGI_A_ID,
        gid: '2878002',
        op: 'digi',
        opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
        lat: 40.41681,
        lon: -3.70379,
        dir: 'GRAN VIA 28',
        mun: 'MADRID',
        prov: 'MADRID',
        bandas: ['1800 MHz', '800 MHz'],
      },
      {
        // Movistar N78 aislada (lejos de cualquier DIGI) -> no es N78+
        id: MOV_LONE_ID,
        gid: '0178003',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        lat: 42.8467,
        lon: -2.6716,
        dir: 'CALLE DATO 5',
        mun: 'VITORIA-GASTEIZ',
        prov: 'ÁLAVA',
        bandas: ['3500 MHz', '800 MHz'],
      },
      {
        // Sitio C: Orange N78 + DIGI N78 -> ninguna es N78+ (solo compartido con Movistar N78)
        id: ORANGE_ID,
        gid: '2878004',
        op: 'orange',
        opRaw: 'ORANGE ESPAGNE, S.A.U.',
        lat: 40.48,
        lon: -3.36,
        dir: 'PLAZA CERVANTES 1',
        mun: 'ALCALÁ DE HENARES',
        prov: 'MADRID',
        bandas: ['3500 MHz', '800 MHz'],
      },
      {
        id: DIGI_C_ID,
        gid: '2878005',
        op: 'digi',
        opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
        lat: 40.48001,
        lon: -3.36001,
        dir: 'PLAZA CERVANTES 1',
        mun: 'ALCALÁ DE HENARES',
        prov: 'MADRID',
        bandas: ['3500 MHz', '800 MHz'],
      },
      {
        // Sitio E: Movistar sin N78 + DIGI -> ninguna es N78+
        id: MOV_NO_N78_ID,
        gid: '0878006',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        lat: 41.3851,
        lon: 2.1734,
        dir: 'PASSEIG DE GRACIA 1',
        mun: 'BARCELONA',
        prov: 'BARCELONA',
        bandas: ['1800 MHz', '800 MHz'],
      },
      {
        id: DIGI_E_ID,
        gid: '0878007',
        op: 'digi',
        opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
        lat: 41.38511,
        lon: 2.17341,
        dir: 'PASSEIG DE GRACIA 1',
        mun: 'BARCELONA',
        prov: 'BARCELONA',
        bandas: ['3500 MHz', '800 MHz'],
      },
    ];
    return { ...base, total: antenas.length, provinces: [], antenas };
  }

  const baseFilter = {
    searchQuery: '',
    selectedComunidad: '',
    selectedProvince: '',
    activeOperators: [...OPERATOR_ORDER],
  };

  it('buildSelectedRfBandsMask y applyN78PlusFilterBit: "N78+" es un bit virtual fuera de las 11 bandas RF e inyecta N78 para DIGI cuando injectSharedN78=true', () => {
    expect(N78_PLUS_FILTER_BAND).toBe('N78+');
    expect(BIT_N78_PLUS_FILTER).toBe(1 << 16);
    expect(buildSelectedRfBandsMask(['N78+'])).toBe(BIT_N78_PLUS_FILTER);
    expect(buildSelectedRfBandsMask([' n78+ '])).toBe(BIT_N78_PLUS_FILTER);
    expect(buildSelectedRfBandsMask(['N78', 'N78+'])).toBe(
      BIT_N78 | BIT_N78_PLUS_FILTER,
    );
    expect(buildSelectedRfBandsMask(['N78'])).toBe(BIT_N78);
    expect(buildSelectedRfBandsMask(['N78']) & BIT_N78_PLUS_FILTER).toBe(0);
    expect(ALL_RF_BAND_CODES).not.toContain('N78+');

    expect(applyN78PlusFilterBit(BIT_N78 | BIT_B3, true)).toBe(
      BIT_N78 | BIT_B3 | BIT_N78_PLUS_FILTER,
    );
    expect(applyN78PlusFilterBit(BIT_N78 | BIT_B3, false)).toBe(BIT_N78 | BIT_B3);
    expect(applyN78PlusFilterBit(BIT_N78, undefined)).toBe(BIT_N78);
    // Sin N78 y sin injectSharedN78 no se marca como N78+
    expect(applyN78PlusFilterBit(BIT_B3, true)).toBe(BIT_B3);
    expect(applyN78PlusFilterBit(0, true)).toBe(0);
    // Con injectSharedN78=true (DIGI compartiendo N78 de Telefónica) inyecta BIT_N78 | BIT_N78_PLUS_FILTER
    expect(applyN78PlusFilterBit(BIT_B3, true, true)).toBe(
      BIT_B3 | BIT_N78 | BIT_N78_PLUS_FILTER,
    );
    expect(applyN78PlusFilterBit(0, true, true)).toBe(
      BIT_N78 | BIT_N78_PLUS_FILTER,
    );
    expect(applyN78PlusFilterBit(BIT_B3, false, true)).toBe(BIT_B3);
  });

  it('matchesRfBandMask modo OR: "N78" incluye N78+ y "N78+" solo casa con el bit virtual', () => {
    const plus = BIT_N78 | BIT_B3 | BIT_N78_PLUS_FILTER;
    const plain = BIT_N78 | BIT_B3;
    const n78Sel = buildSelectedRfBandsMask(['N78']);
    const plusSel = buildSelectedRfBandsMask(['N78+']);
    const plusB3Sel = buildSelectedRfBandsMask(['N78+', 'B3']);

    expect(matchesRfBandMask(plus, n78Sel, false)).toBe(true);
    expect(matchesRfBandMask(plain, n78Sel, false)).toBe(true);

    expect(matchesRfBandMask(plus, plusSel, false)).toBe(true);
    expect(matchesRfBandMask(plain, plusSel, false)).toBe(false);
    expect(matchesRfBandMask(BIT_B3, plusSel, false)).toBe(false);

    expect(matchesRfBandMask(plain, plusB3Sel, false)).toBe(true);
    expect(matchesRfBandMask(BIT_N78, plusB3Sel, false)).toBe(false);
    expect(matchesRfBandMask(BIT_N28, plusB3Sel, false)).toBe(false);
  });

  it('matchesRfBandMask modo "Exclusivamente": N78+ exige el bit virtual y RF = seleccionadas | N78 (reglas N28/N28+ intactas)', () => {
    const plusSel = buildSelectedRfBandsMask(['N78+']);
    // Solo N78+: la antena debe tener exactamente N78
    expect(matchesRfBandMask(BIT_N78 | BIT_N78_PLUS_FILTER, plusSel, true)).toBe(true);
    expect(
      matchesRfBandMask(BIT_N78 | BIT_B3 | BIT_N78_PLUS_FILTER, plusSel, true),
    ).toBe(false);
    expect(matchesRfBandMask(BIT_N78, plusSel, true)).toBe(false);

    // N78+ + B3
    const plusB3Sel = buildSelectedRfBandsMask(['N78+', 'B3']);
    expect(
      matchesRfBandMask(BIT_N78 | BIT_B3 | BIT_N78_PLUS_FILTER, plusB3Sel, true),
    ).toBe(true);
    expect(matchesRfBandMask(BIT_N78 | BIT_B3, plusB3Sel, true)).toBe(false);
    expect(
      matchesRfBandMask(BIT_N78 | BIT_N78_PLUS_FILTER, plusB3Sel, true),
    ).toBe(false);
    expect(
      matchesRfBandMask(
        BIT_N78 | BIT_B3 | BIT_N28 | BIT_N78_PLUS_FILTER,
        plusB3Sel,
        true,
      ),
    ).toBe(false);

    // N78 + N78+ marcadas juntas: la N78+ satisface ambas, la N78 normal no
    const bothSel = buildSelectedRfBandsMask(['N78', 'N78+']);
    expect(matchesRfBandMask(BIT_N78 | BIT_N78_PLUS_FILTER, bothSel, true)).toBe(true);
    expect(matchesRfBandMask(BIT_N78, bothSel, true)).toBe(false);

    // Solo N78 en "Exclusivamente" sigue incluyendo la N78+ con exactamente N78
    const n78Sel = buildSelectedRfBandsMask(['N78']);
    expect(matchesRfBandMask(BIT_N78 | BIT_N78_PLUS_FILTER, n78Sel, true)).toBe(true);
    expect(matchesRfBandMask(BIT_N78, n78Sel, true)).toBe(true);
    expect(
      matchesRfBandMask(BIT_N78 | BIT_B3 | BIT_N78_PLUS_FILTER, n78Sel, true),
    ).toBe(false);

    // N78+ + N28: N28+ satisface N28; con N28 + N28+ marcadas se exige N28+
    const plusN28Sel = buildSelectedRfBandsMask(['N78+', 'N28']);
    expect(
      matchesRfBandMask(BIT_N78 | BIT_N28 | BIT_N78_PLUS_FILTER, plusN28Sel, true),
    ).toBe(true);
    expect(
      matchesRfBandMask(
        BIT_N78 | BIT_N28_PLUS | BIT_N78_PLUS_FILTER,
        plusN28Sel,
        true,
      ),
    ).toBe(true);
    expect(matchesRfBandMask(BIT_N78 | BIT_N28, plusN28Sel, true)).toBe(false);
    const plusN28BothSel = buildSelectedRfBandsMask(['N78+', 'N28', 'N28+']);
    expect(
      matchesRfBandMask(
        BIT_N78 | BIT_N28_PLUS | BIT_N78_PLUS_FILTER,
        plusN28BothSel,
        true,
      ),
    ).toBe(true);
    expect(
      matchesRfBandMask(
        BIT_N78 | BIT_N28 | BIT_N78_PLUS_FILTER,
        plusN28BothSel,
        true,
      ),
    ).toBe(false);
  });

  it('matchesRfBandMask modo "Excluir" niega OR y "Exclusivamente" con N78+', () => {
    const plusSel = buildSelectedRfBandsMask(['N78+']);
    const plus = BIT_N78 | BIT_B3 | BIT_N78_PLUS_FILTER;
    // Excluir + OR: oculta solo las N78+
    expect(matchesRfBandMask(plus, plusSel, false, true)).toBe(false);
    expect(matchesRfBandMask(BIT_N78 | BIT_B3, plusSel, false, true)).toBe(true);
    expect(matchesRfBandMask(BIT_B3, plusSel, false, true)).toBe(true);
    // Excluir + Exclusivamente: oculta solo las N78+ con exactamente N78
    expect(
      matchesRfBandMask(BIT_N78 | BIT_N78_PLUS_FILTER, plusSel, true, true),
    ).toBe(false);
    expect(matchesRfBandMask(plus, plusSel, true, true)).toBe(true);
    expect(matchesRfBandMask(BIT_N78, plusSel, true, true)).toBe(true);
    // Excluir "N78" sigue ocultando también las N78+
    expect(
      matchesRfBandMask(plus, buildSelectedRfBandsMask(['N78']), false, true),
    ).toBe(false);
  });

  it('matchesAntennaBandsFilter evalúa "N78+" con isN78PlusAntenna e inyección virtual para DIGI', () => {
    const bands = ['3500 MHz', '1800 MHz'];
    expect(matchesAntennaBandsFilter(bands, ['N78+'], false, false, true)).toBe(true);
    expect(matchesAntennaBandsFilter(bands, ['N78+'], false, false, false)).toBe(false);
    expect(matchesAntennaBandsFilter(bands, ['N78+'], false)).toBe(false);
    expect(matchesAntennaBandsFilter(bands, ['N78'], false, false, false)).toBe(true);
    expect(matchesAntennaBandsFilter(['1800 MHz'], ['N78+'], false, false, true)).toBe(
      false,
    );
    expect(
      matchesAntennaBandsFilter(
        { bandas: bands },
        ['N78+', 'B3'],
        true,
        false,
        true,
      ),
    ).toBe(true);
    expect(matchesAntennaBandsFilter(bands, ['N78+'], false, true, true)).toBe(false);
    expect(matchesAntennaBandsFilter(bands, ['N78+'], false, true, false)).toBe(true);

    // DIGI con B1+B3 compartiendo N78 de Telefónica (inferido automáticamente por op === 'digi')
    const digiObj = { op: 'digi' as const, bandas: ['1800 MHz', '2100 MHz'] };
    expect(matchesAntennaBandsFilter(digiObj, ['N78'], false, false, true)).toBe(true);
    expect(matchesAntennaBandsFilter(digiObj, ['N78+'], false, false, true)).toBe(true);
    expect(matchesAntennaBandsFilter(digiObj, ['N78'], false, false, false)).toBe(false);
    expect(
      matchesAntennaBandsFilter(digiObj, ['N78+', 'B1', 'B3'], true, false, true),
    ).toBe(true);
    expect(
      matchesAntennaBandsFilter(digiObj, ['B1', 'B3'], true, false, true),
    ).toBe(false);
    expect(matchesAntennaBandsFilter([], ['N78+'], false, false, true, true)).toBe(
      true,
    );
    expect(matchesAntennaBandsFilter([], ['N78+'], false, false, true, false)).toBe(
      false,
    );
  });

  it('getN78PlusAntennaIds: incluye Movistar con N78 y DIGI co-ubicada (< 18 m), cacheado por array', () => {
    const derived = buildDerivedAntenasStructures(createN78PlusDataset());
    const ids = getN78PlusAntennaIds(derived);
    expect([...ids].sort()).toEqual([DIGI_A_ID, MOV_PLUS_ID].sort());
    expect(getN78PlusAntennaIds(derived)).toBe(ids);

    // Sin índice de sitios ni máscaras precalculadas: mismo resultado
    expect(
      [...getN78PlusAntennaIds({ dataset: createN78PlusDataset() })].sort(),
    ).toEqual([DIGI_A_ID, MOV_PLUS_ID].sort());

    expect(getN78PlusAntennaIds(null).size).toBe(0);
    expect(getN78PlusAntennaIds(undefined).size).toBe(0);

    // Sin DIGI en el dataset -> vacío
    const noDigi = createN78PlusDataset();
    noDigi.antenas = noDigi.antenas.filter((a) => a.op !== 'digi');
    expect(getN78PlusAntennaIds({ dataset: noDigi }).size).toBe(0);

    // Un "Cartel 5G" de Movistar (solo N78 + B3) jamás se fusiona con otras operadoras -> no es N78+
    const cartel = createN78PlusDataset();
    cartel.antenas = cartel.antenas.map((a) =>
      a.id === MOV_PLUS_ID ? { ...a, bandas: ['3500 MHz', '1800 MHz'] } : a,
    );
    expect(getN78PlusAntennaIds({ dataset: cartel }).size).toBe(0);
  });

  it('filterAntenas con "N78" y "N78+": incluye Movistar y DIGI compartidas y excluye DIGI sin Movistar N78', () => {
    const derived = buildDerivedAntenasStructures(createN78PlusDataset());
    const ids = (selectedBands: string[], extra: Record<string, unknown> = {}) =>
      filterAntenas({ derived, ...baseFilter, selectedBands, ...extra })
        .map((a) => a.id)
        .sort();

    expect(ids(['N78+'])).toEqual([DIGI_A_ID, MOV_PLUS_ID].sort());
    expect(ids(['N78'])).toEqual(
      [MOV_PLUS_ID, DIGI_A_ID, MOV_LONE_ID, ORANGE_ID, DIGI_C_ID, DIGI_E_ID].sort(),
    );
    expect(ids(['N78', 'N78+'])).toEqual(ids(['N78']));
    expect(ids(['N78+', 'B3'])).toEqual(
      [MOV_PLUS_ID, DIGI_A_ID, MOV_NO_N78_ID].sort(),
    );

    // Exclusivamente (tanto MOV_PLUS_ID como DIGI_A_ID tienen efectivamente N78+ B3 B20)
    expect(ids(['N78+'], { exclusiveBands: true })).toEqual([]);
    expect(ids(['N78+', 'B3'], { exclusiveBands: true })).toEqual([]);
    expect(ids(['N78+', 'B3', 'B20'], { exclusiveBands: true })).toEqual(
      [DIGI_A_ID, MOV_PLUS_ID].sort(),
    );
    expect(
      ids(['N78', 'N78+', 'B3', 'B20'], { exclusiveBands: true }),
    ).toEqual([DIGI_A_ID, MOV_PLUS_ID].sort());
    // "N78" exclusivo incluye también las N78+ con el mismo conjunto exacto
    expect(ids(['N78', 'B3', 'B20'], { exclusiveBands: true })).toEqual(
      [DIGI_A_ID, MOV_PLUS_ID].sort(),
    );
    // B3+B20 exclusivo solo devuelve MOV_NO_N78_ID (DIGI_A_ID tiene N78+ virtual)
    expect(ids(['B3', 'B20'], { exclusiveBands: true })).toEqual([
      MOV_NO_N78_ID,
    ]);
    expect(ids(['N78', 'B20'], { exclusiveBands: true })).toEqual(
      [MOV_LONE_ID, ORANGE_ID, DIGI_C_ID, DIGI_E_ID].sort(),
    );
    expect(ids(['N78+', 'B20'], { exclusiveBands: true })).toEqual([]);

    // Excluir
    expect(ids(['N78+'], { excludeBands: true })).toEqual(
      [MOV_LONE_ID, ORANGE_ID, DIGI_C_ID, MOV_NO_N78_ID, DIGI_E_ID].sort(),
    );

    // Modo "Y" (matchAllBands) con N78+ (incluye Movistar N78+ y DIGI co-ubicada virtual)
    expect(ids(['N78+'], { matchAllBands: true })).toEqual(
      [DIGI_A_ID, MOV_PLUS_ID].sort(),
    );
    expect(ids(['N78+', 'B3'], { matchAllBands: true })).toEqual(
      [DIGI_A_ID, MOV_PLUS_ID].sort(),
    );
    expect(ids(['N78+', 'B3', 'B20'], { matchAllBands: true })).toEqual(
      [DIGI_A_ID, MOV_PLUS_ID].sort(),
    );
    expect(ids(['N78', 'N78+', 'B3'], { matchAllBands: true })).toEqual(
      [DIGI_A_ID, MOV_PLUS_ID].sort(),
    );
    expect(ids(['N78+', 'B20'], { matchAllBands: true })).toEqual(
      [DIGI_A_ID, MOV_PLUS_ID].sort(),
    );
    expect(ids(['N78+', 'G9'], { matchAllBands: true })).toEqual([]);
    expect(
      ids(['N78+', 'B3'], { matchAllBands: true, excludeBands: true }),
    ).toEqual(
      [MOV_LONE_ID, ORANGE_ID, DIGI_C_ID, MOV_NO_N78_ID, DIGI_E_ID].sort(),
    );
    expect(
      ids(['N78', 'B20'], { matchAllBands: true, excludeBands: true }),
    ).toEqual([MOV_NO_N78_ID]);

    // Combinado con otros filtros
    expect(ids(['N78+'], { activeOperators: ['orange', 'digi'] })).toEqual([
      DIGI_A_ID,
    ]);
    expect(ids(['N78+'], { activeOperators: ['digi'] })).toEqual([DIGI_A_ID]);
    expect(ids(['N78'], { activeOperators: ['digi'] })).toEqual(
      [DIGI_A_ID, DIGI_C_ID, DIGI_E_ID].sort(),
    );
    expect(ids(['N78+'], { activeOperators: ['orange'] })).toEqual([]);
    expect(ids(['N78+'], { activeOperators: ['movistar'] })).toEqual([MOV_PLUS_ID]);
    expect(ids(['N78+'], { selectedProvince: 'ÁLAVA' })).toEqual([]);

    // Alcances temporales (NOVEDADES / AÑO): NO inventan N78/N78+ para DIGI si sus concesiones del periodo no tienen N78
    const b3Mask = computeAntennaRfBandMask({ bandas: ['1800 MHz'] });
    const digiScopedIds = new Set([DIGI_A_ID]);
    const digiScopedMasks = new Map([[DIGI_A_ID, b3Mask]]);
    expect(
      ids(['N78'], {
        activeOperators: ['digi'],
        onlyNovedades: true,
        novedadesMatchedIds: digiScopedIds,
        novedadBandMaskById: digiScopedMasks,
      }),
    ).toEqual([]);
    expect(
      ids(['N78+'], {
        activeOperators: ['digi'],
        onlyNovedades: true,
        novedadesMatchedIds: digiScopedIds,
        novedadBandMaskById: digiScopedMasks,
      }),
    ).toEqual([]);
    expect(
      ids(['N78'], {
        activeOperators: ['digi'],
        yearMatchedIds: digiScopedIds,
        yearBandMaskById: digiScopedMasks,
      }),
    ).toEqual([]);
    expect(
      ids(['N78+'], {
        activeOperators: ['digi'],
        yearMatchedIds: digiScopedIds,
        yearBandMaskById: digiScopedMasks,
      }),
    ).toEqual([]);
    expect(
      ids(['B3'], {
        activeOperators: ['digi'],
        yearMatchedIds: digiScopedIds,
        yearBandMaskById: digiScopedMasks,
      }),
    ).toEqual([DIGI_A_ID]);
  });

  it('computeMapFilterFacetCounts devuelve n78PlusCount y N78 con DIGI virtual y withN78PlusBandOption lo inserta tras N78', () => {
    const derived = buildDerivedAntenasStructures(createN78PlusDataset());

    const all = computeMapFilterFacetCounts({ derived, ...baseFilter });
    expect(all.n78PlusCount).toBe(2);
    const allByBand = Object.fromEntries(
      all.availableBands.map((b) => [b.band, b.count]),
    );
    expect(allByBand.N78).toBe(6);
    expect(allByBand['N78+']).toBeUndefined();
    expect(getAvailableBandsWithVirtualN78(derived)).toBe(all.availableBands);

    // Filtros no de banda: el conteo N78+ respeta territorio y operadora
    expect(
      computeMapFilterFacetCounts({ derived, ...baseFilter, selectedProvince: 'MADRID' })
        .n78PlusCount,
    ).toBe(2);
    expect(
      computeMapFilterFacetCounts({ derived, ...baseFilter, selectedProvince: 'ÁLAVA' })
        .n78PlusCount,
    ).toBe(0);
    expect(
      computeMapFilterFacetCounts({ derived, ...baseFilter, activeOperators: ['orange'] })
        .n78PlusCount,
    ).toBe(0);
    const movFacets = computeMapFilterFacetCounts({
      derived,
      ...baseFilter,
      activeOperators: ['movistar'],
    });
    expect(movFacets.n78PlusCount).toBe(1);
    const movByBand = Object.fromEntries(
      movFacets.availableBands.map((b) => [b.band, b.count]),
    );
    expect(movByBand.N78).toBe(2);

    const digiFacets = computeMapFilterFacetCounts({
      derived,
      ...baseFilter,
      activeOperators: ['digi'],
    });
    expect(digiFacets.n78PlusCount).toBe(1);
    const digiByBand = Object.fromEntries(
      digiFacets.availableBands.map((b) => [b.band, b.count]),
    );
    expect(digiByBand.N78).toBe(3);

    // En alcance AÑO/NOVEDADES para DIGI solo con B3, N78 y N78+ quedan en 0
    const b3Mask = computeAntennaRfBandMask({ bandas: ['1800 MHz'] });
    const digiYearFacets = computeMapFilterFacetCounts({
      derived,
      ...baseFilter,
      activeOperators: ['digi'],
      yearMatchedIds: new Set([DIGI_A_ID]),
      yearBandMaskById: new Map([[DIGI_A_ID, b3Mask]]),
    });
    expect(digiYearFacets.n78PlusCount).toBe(0);
    expect(
      digiYearFacets.availableBands.find((b) => b.band === 'N78')?.count,
    ).toBe(0);

    // Con "N78+" seleccionado, los contadores de operadora cuentan Movistar y DIGI compartidas
    const plusFacets = computeMapFilterFacetCounts({
      derived,
      ...baseFilter,
      selectedBands: ['N78+'],
    });
    expect(plusFacets.operatorCounts).toMatchObject({
      movistar: 1,
      orange: 0,
      digi: 1,
      vodafone: 0,
    });
    expect(plusFacets.n78PlusCount).toBe(2);
    expect(
      plusFacets.availableBands.find((b) => b.band === 'N78')?.count,
    ).toBe(6);

    // Sin derived -> 0
    expect(
      computeMapFilterFacetCounts({ derived: null, ...baseFilter }).n78PlusCount,
    ).toBe(0);

    // withN78PlusBandOption: N78+ justo después de N78 (antes de N258)
    const withPlus = withN78PlusBandOption(all.availableBands, all.n78PlusCount);
    const order = withPlus.map((b) => b.band);
    expect(order).toEqual([
      ...ALL_RF_BAND_CODES.slice(0, ALL_RF_BAND_CODES.indexOf('N78') + 1),
      'N78+',
      'N258',
    ]);
    expect(withPlus.find((b) => b.band === 'N78+')).toEqual({ band: 'N78+', count: 2 });
    expect(all.availableBands.map((b) => b.band)).not.toContain('N78+');

    // Idempotente: no duplica una opción N78+ previa y actualiza su conteo
    const again = withN78PlusBandOption(withPlus, 7);
    expect(again.filter((b) => b.band === 'N78+')).toEqual([{ band: 'N78+', count: 7 }]);
    expect(again).toHaveLength(withPlus.length);

    // Sin N78 en la lista: se añade al final; lista vacía -> []
    expect(
      withN78PlusBandOption([{ band: 'B3', count: 2 }], 0).map((b) => b.band),
    ).toEqual(['B3', 'N78+']);
    expect(withN78PlusBandOption([], 3)).toEqual([]);
  });

  it('verifica en public/data/antenas.json real DIGI + N78/N78+, Exclusivamente/EXCLUIR, contadores facetados y alcances NOVEDADES/AÑO', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const rawDataset = JSON.parse(
      readFileSync(
        new URL('../../public/data/antenas.json', import.meta.url),
        'utf-8',
      ),
    ) as AntenasDataset;
    const derived = buildDerivedAntenasStructures(rawDataset);

    const n78PlusIds = getN78PlusAntennaIds(derived);
    expect(n78PlusIds.size).toBe(4286);

    const digiN78 = filterAntenas({
      derived,
      ...baseFilter,
      activeOperators: ['digi'],
      selectedBands: ['N78'],
    });
    const digiN78Plus = filterAntenas({
      derived,
      ...baseFilter,
      activeOperators: ['digi'],
      selectedBands: ['N78+'],
    });
    expect(digiN78).toHaveLength(2143);
    expect(digiN78Plus).toHaveLength(2143);
    expect(digiN78.every((a) => a.op === 'digi')).toBe(true);
    expect(digiN78.map((a) => a.id)).toEqual(digiN78Plus.map((a) => a.id));

    // Las 10 DIGI sin Movistar N78 (3 aisladas + 7 con Movistar sin N78) quedan fuera de N78/N78+
    const digiExcludedN78 = filterAntenas({
      derived,
      ...baseFilter,
      activeOperators: ['digi'],
      selectedBands: ['N78'],
      excludeBands: true,
    });
    const digiExcludedN78Plus = filterAntenas({
      derived,
      ...baseFilter,
      activeOperators: ['digi'],
      selectedBands: ['N78+'],
      excludeBands: true,
    });
    expect(digiExcludedN78).toHaveLength(10);
    expect(digiExcludedN78Plus).toHaveLength(10);

    // Exclusivamente con DIGI: B1+B3 -> solo las 7 con Movistar sin N78; N78+/N78 + B1 + B3 -> 2.140
    const digiOnlyB1B3 = filterAntenas({
      derived,
      ...baseFilter,
      activeOperators: ['digi'],
      selectedBands: ['B1', 'B3'],
      exclusiveBands: true,
    });
    const digiExclN78PlusB1B3 = filterAntenas({
      derived,
      ...baseFilter,
      activeOperators: ['digi'],
      selectedBands: ['N78+', 'B1', 'B3'],
      exclusiveBands: true,
    });
    const digiExclN78B1B3 = filterAntenas({
      derived,
      ...baseFilter,
      activeOperators: ['digi'],
      selectedBands: ['N78', 'B1', 'B3'],
      exclusiveBands: true,
    });
    expect(digiOnlyB1B3).toHaveLength(7);
    expect(digiExclN78PlusB1B3).toHaveLength(2140);
    expect(digiExclN78B1B3).toHaveLength(2140);

    // Todas las operadoras: N78+ = 4.286 (2.143 Movistar + 2.143 DIGI), N78 = 22.108 (19.965 + 2.143)
    const allN78Plus = filterAntenas({
      derived,
      ...baseFilter,
      selectedBands: ['N78+'],
    });
    const allN78 = filterAntenas({
      derived,
      ...baseFilter,
      selectedBands: ['N78'],
    });
    expect(allN78Plus).toHaveLength(4286);
    expect(allN78).toHaveLength(22108);

    // Fast-path sin filtros de computeMapFilterFacetCounts coincide con el cálculo filtrado
    const unfilteredFacets = computeMapFilterFacetCounts({
      derived,
      ...baseFilter,
    });
    expect(unfilteredFacets.n78PlusCount).toBe(4286);
    expect(
      unfilteredFacets.availableBands.find((b) => b.band === 'N78')?.count,
    ).toBe(22108);

    const n78PlusSelectedFacets = computeMapFilterFacetCounts({
      derived,
      ...baseFilter,
      selectedBands: ['N78+'],
    });
    expect(n78PlusSelectedFacets.operatorCounts).toMatchObject({
      movistar: 2143,
      digi: 2143,
      orange: 0,
      vodafone: 0,
      otros: 0,
    });
    expect(
      n78PlusSelectedFacets.availableBands.find((b) => b.band === 'N78')?.count,
    ).toBe(22108);

    const digiOnlyFacets = computeMapFilterFacetCounts({
      derived,
      ...baseFilter,
      activeOperators: ['digi'],
    });
    expect(digiOnlyFacets.n78PlusCount).toBe(2143);
    expect(
      digiOnlyFacets.availableBands.find((b) => b.band === 'N78')?.count,
    ).toBe(2143);

    // Alcances NOVEDADES y AÑO con DIGI + N78 / N78+ devuelven 0 resultados (sin fechas inventadas)
    const sampleDigi = digiN78[0];
    const sampleDigiRealMask = computeAntennaRfBandMask(sampleDigi);
    const sampleSet = new Set([sampleDigi.id]);
    const sampleMaskMap = new Map([[sampleDigi.id, sampleDigiRealMask]]);
    expect(
      filterAntenas({
        derived,
        ...baseFilter,
        activeOperators: ['digi'],
        selectedBands: ['N78'],
        onlyNovedades: true,
        novedadesMatchedIds: sampleSet,
        novedadBandMaskById: sampleMaskMap,
      }),
    ).toHaveLength(0);
    expect(
      filterAntenas({
        derived,
        ...baseFilter,
        activeOperators: ['digi'],
        selectedBands: ['N78+'],
        yearMatchedIds: sampleSet,
        yearBandMaskById: sampleMaskMap,
      }),
    ).toHaveLength(0);
  });

  it('normaliza y fusiona RETEVISION MOVIL SA en Orange conservando RETEVISION I, S.A.U. en otros', () => {
    expect(isXferaLegalEntity('RETEVISION MOVIL SA')).toBe(true);
    expect(isXferaLegalEntity('RETEVISIÓN MÓVIL, S.A.')).toBe(true);
    expect(isXferaLegalEntity('RETEVISION I, S.A.U.')).toBe(false);
    expect(normalizeOperatorKeyInput('otros', 'RETEVISION MOVIL SA')).toBe(
      'orange',
    );
    expect(normalizeOperatorKeyInput('otros', 'RETEVISION I, S.A.U.')).toBe(
      'otros',
    );

    const base = createSampleCustomDataset();
    const dataset: AntenasDataset = {
      ...base,
      total: 4,
      provinces: [],
      antenas: [
        {
          id: 'ORANGE ESPAGNE, S.A.U. - ANDR0133B',
          gid: 'ANDR0133B',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          lat: 37.376525,
          lon: -5.959969,
          dir: 'RD TAMARGUILLO, 1',
          mun: 'SEVILLA',
          prov: 'SEVILLA',
          bandas: ['1800 MHz'],
          frecuencias: ['1855.10 - 1879.90'],
        },
        {
          id: 'RETEVISION MOVIL SA - ANDR0133B',
          gid: 'ANDR0133B',
          op: 'otros',
          opRaw: 'RETEVISION MOVIL SA',
          lat: 37.376525,
          lon: -5.959969,
          dir: 'RD TAMARGUILLO, 1',
          mun: 'SEVILLA',
          prov: 'SEVILLA',
          bandas: ['2100 MHz'],
          frecuencias: ['2125.00 - 2140.00'],
        },
        {
          id: 'RETEVISION MOVIL SA - ARAR0632A',
          gid: 'ARAR0632A',
          op: 'otros',
          opRaw: 'RETEVISION MOVIL SA',
          lat: 41.125306,
          lon: -0.920319,
          dir: 'VP POLIGONO 17 PARCELA 64, S/N',
          mun: 'MOYUELA',
          prov: 'ZARAGOZA',
          bandas: ['1800 MHz'],
          frecuencias: ['1859.90 - 1879.90'],
        },
        {
          id: 'RETEVISION I, S.A.U. - CELL01',
          gid: 'CELL01',
          op: 'otros',
          opRaw: 'RETEVISION I, S.A.U.',
          lat: 40.42,
          lon: -3.7,
          dir: 'TORRESPAÑA',
          mun: 'MADRID',
          prov: 'MADRID',
          bandas: ['900 MHz'],
        },
      ],
    };

    const derived = buildDerivedAntenasStructures(dataset);
    expect(derived.dataset.total).toBe(3);
    expect(derived.operatorCounts.orange).toBe(2);
    expect(derived.operatorCounts.otros).toBe(1);

    const fusedOrange = derived.byGid.get('ANDR0133B');
    expect(fusedOrange?.op).toBe('orange');
    expect(fusedOrange?.opRaw).toBe('ORANGE ESPAGNE, S.A.U.');
    expect(fusedOrange?.bandas).toEqual(['1800 MHz', '2100 MHz']);

    const standaloneRetevision = derived.byGid.get('ARAR0632A');
    expect(standaloneRetevision?.op).toBe('orange');
    expect(standaloneRetevision?.opRaw).toBe('RETEVISION MOVIL SA');

    const cellnex = derived.byGid.get('CELL01');
    expect(cellnex?.op).toBe('otros');
    expect(cellnex?.opRaw).toBe('RETEVISION I, S.A.U.');
  });
});

describe('Mapa — FilterPanel: títulos centrados, 5G RMR ampliado, contadores sin neón (verde fosforito en UNICO/RMR y 13.5px en bandas/operadoras), TELEFONICA + logos y "+" amarillo', () => {
  it('renderiza Declarados, EXCLUIR, operadoras en mayúsculas (TELEFONICA) con OperatorLogo a la derecha y "+" en .band-filter-pill-plus, y verifica reglas CSS en index.css', async () => {
    const sample = createSampleCustomDataset();
    sample.antenas[0] = {
      ...sample.antenas[0],
      bandas: ['700 MHz', '2600 MHz', '3500 MHz'],
      frecuencias: ['758.00 - 788.00', '2680.00 - 2690.00', '3500.00 - 3600.00'],
    };
    const derived = buildDerivedAntenasStructures(sample);

    const html = renderToStaticMarkup(
      createElement(FilterPanel, {
        derived,
        filteredAntenas: derived.dataset.antenas,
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
        excludeBands: false,
        onExcludeBandsChange: () => {},
        onlyUnicoDeclared: false,
        onOnlyUnicoDeclaredChange: () => {},
        unicoDeclaredCount: 7164,
        unicoStatus: 'ready',
        onlyRedesMuyRuralesDeclared: false,
        onOnlyRedesMuyRuralesDeclaredChange: () => {},
        rmrDeclaredCount: 129,
        rmrStatus: 'ready',
        activeOperators: [...OPERATOR_ORDER],
        onToggleOperator: () => {},
        onSelectAllOperators: () => {},
        onClearAllOperators: () => {},
        hasActiveFilters: false,
        onResetFilters: () => {},
        onFlyTo: () => {},
      }),
    );

    expect(html).toContain(
      '<strong class="unico-filter-count-number mono">7.164</strong> <span class="unico-filter-count-label">Declarados</span>',
    );
    expect(html).toContain(
      '<strong class="unico-filter-count-number rmr-filter-count-number mono">129</strong> <span class="unico-filter-count-label">Declarados</span>',
    );
    expect(html).not.toContain('Proyectos declarados.');
    expect(html).toContain('class="band-mode-toggles-group"');
    expect(html).toContain('>U<');
    expect(html).toContain('>\u2209<');
    expect(html).toContain('>Y<');
    expect(html).not.toContain('>Excluir<');
    expect(html).not.toContain('>EXCLUIR<');

    // Operadoras principales (4 en .operator-pills-grid, Movistar -> TELEFONICA) con OperatorLogo a la derecha, sin mutar OPERATOR_META global ni incluir "otros" en la cuadrícula
    expect(OPERATOR_META.movistar.shortName).toBe('Movistar');
    expect(html).not.toContain('>Movistar<');
    const operatorGridHtml =
      html.split('class="operator-pills-grid"')[1]?.split('</section>')[0] ?? '';
    expect(operatorGridHtml.match(/class="operator-pill is-active"/g)).toHaveLength(4);
    expect(operatorGridHtml).not.toContain('id="filter-op-otros"');
    const mainOpLabels: Record<Exclude<OperatorKey, 'otros'>, string> = {
      movistar: 'TELEFONICA',
      orange: 'ORANGE',
      vodafone: 'VODAFONE',
      digi: 'DIGI',
    };
    for (const opKey of ['movistar', 'orange', 'vodafone', 'digi'] as const) {
      const pillHtml =
        operatorGridHtml.split(`id="filter-op-${opKey}"`)[1]?.split('</button>')[0] ?? '';
      const nameMarkup = `<span class="operator-pill-name">${mainOpLabels[opKey]}</span>`;
      expect(pillHtml).toContain(nameMarkup);
      expect(pillHtml).toContain('operator-pill-logo');
      expect(pillHtml).toContain(`data-operator="${opKey}"`);
      expect(pillHtml.indexOf(nameMarkup)).toBeLessThan(
        pillHtml.indexOf('operator-pill-logo'),
      );
    }

    // Cabecera "Bandas" centrada sin contador " · N" ni botón "Limpiar" incluso con bandas seleccionadas, y tarjeta "OTROS" debajo de .bands-exclude-actions-row
    const renderWave3Panel = (
      overrides: Partial<Parameters<typeof FilterPanel>[0]> = {},
    ) =>
      renderToStaticMarkup(
        createElement(FilterPanel, {
          derived,
          filteredAntenas: derived.dataset.antenas,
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
          selectedBands: ['N28+', 'B7+'],
          onToggleBand: () => {},
          onClearBands: () => {},
          exclusiveBands: false,
          onExclusiveBandsChange: () => {},
          excludeBands: false,
          onExcludeBandsChange: () => {},
          onlyUnicoDeclared: false,
          onOnlyUnicoDeclaredChange: () => {},
          unicoDeclaredCount: 7164,
          unicoStatus: 'ready',
          onlyRedesMuyRuralesDeclared: false,
          onOnlyRedesMuyRuralesDeclaredChange: () => {},
          rmrDeclaredCount: 129,
          rmrStatus: 'ready',
          activeOperators: [...OPERATOR_ORDER],
          onToggleOperator: () => {},
          onSelectAllOperators: () => {},
          onClearAllOperators: () => {},
          hasActiveFilters: true,
          onResetFilters: () => {},
          onFlyTo: () => {},
          ...overrides,
        }),
      );

    const selectedBandsHtml = renderWave3Panel();
    expect(selectedBandsHtml).toContain(
      '<div class="field-label bands-field-label"><span>Bandas</span></div>',
    );
    expect(selectedBandsHtml).not.toContain('Bandas ·');
    expect(selectedBandsHtml).not.toContain('id="bands-select-all-btn"');
    expect(selectedBandsHtml).not.toContain('>Limpiar<');

    const idxExcludeRow = selectedBandsHtml.indexOf('class="bands-exclude-actions-row"');
    const idxOtrosRow = selectedBandsHtml.indexOf('class="bands-otros-actions-row"');
    expect(idxExcludeRow).toBeGreaterThan(-1);
    expect(idxOtrosRow).toBeGreaterThan(idxExcludeRow);

    const otrosCardHtml =
      selectedBandsHtml.split('id="filter-op-otros"')[1]?.split('</button>')[0] ?? '';
    expect(otrosCardHtml).toContain(
      'class="bands-exclusive-row bands-exclusive-compact otros-filter-card is-active"',
    );
    expect(otrosCardHtml).toContain(
      '<span class="bands-exclusive-title otros-filter-name">OTROS</span>',
    );
    expect(otrosCardHtml).toContain(
      '<span class="operator-pill-count otros-filter-count mono">',
    );
    expect(otrosCardHtml).not.toContain('operator-dot');
    expect(otrosCardHtml).not.toContain('operator-pill-logo');

    const otrosSelectedHtml = renderWave3Panel({ activeOperators: ['otros'] });
    expect(otrosSelectedHtml).toContain(
      'id="filter-op-otros" class="bands-exclusive-row bands-exclusive-compact otros-filter-card is-active is-selected"',
    );
    expect(otrosSelectedHtml).toContain('aria-pressed="true"');

    const otrosInactiveHtml = renderWave3Panel({ activeOperators: ['movistar'] });
    expect(otrosInactiveHtml).toContain(
      'id="filter-op-otros" class="bands-exclusive-row bands-exclusive-compact otros-filter-card is-inactive"',
    );
    expect(otrosInactiveHtml).toContain('aria-pressed="false"');

    const fallbackOtrosHtml = renderWave3Panel({
      derived: null,
      filteredAntenas: [],
      selectedBands: [],
    });
    expect(fallbackOtrosHtml).toContain('class="bands-actions-row bands-actions-fallback"');
    expect(fallbackOtrosHtml).toContain('class="bands-otros-actions-row"');
    expect(fallbackOtrosHtml).toContain('id="filter-op-otros"');

    // Símbolo "+" de N28+, B7+ y N78+ envuelto en .band-filter-pill-plus
    expect(html).toContain(
      '<span class="band-filter-pill-label mono">N28<span class="band-filter-pill-plus">+</span></span>',
    );
    expect(html).toContain(
      '<span class="band-filter-pill-label mono">B7<span class="band-filter-pill-plus">+</span></span>',
    );
    expect(html).toContain(
      '<span class="band-filter-pill-label mono">N78<span class="band-filter-pill-plus">+</span></span>',
    );

    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const indexCssSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );

    // 1. Títulos + iconos centrados en UNICO 5G, 5G MUY RURAL y controles de exclusión, y "Declarados" en negrita centrado
    expect(indexCssSource).toMatch(
      /\.bands-exclusive-row\.unico-filter-compact\s*\{[^}]*justify-content:\s*center;/s,
    );
    expect(indexCssSource).toMatch(
      /\.unico-filter-compact-copy\s*\{[^}]*align-items:\s*center;[^}]*width:\s*100%;/s,
    );
    expect(indexCssSource).toMatch(
      /\.unico-filter-compact-head\s*\{[^}]*justify-content:\s*center;[^}]*width:\s*100%;/s,
    );
    expect(indexCssSource).toMatch(
      /\.bands-exclusive-row\.bands-exclude-row:not\(\.band-mode-toggle-btn\)\s*\{[^}]*justify-content:\s*center;/s,
    );
    expect(indexCssSource).toMatch(
      /html\[data-view-mode='desktop'\]\s+\.bands-exclusive-row\.bands-exclude-row:not\(\.band-mode-toggle-btn\)\s*\{[^}]*justify-content:\s*center;/s,
    );
    expect(indexCssSource).toMatch(
      /\.unico-filter-count-badge\s*\{[^}]*justify-content:\s*center;[^}]*width:\s*100%;[^}]*text-align:\s*center;[^}]*font-weight:\s*700;/s,
    );
    expect(indexCssSource).toMatch(
      /\.unico-filter-count-label\s*\{[^}]*font-weight:\s*700;/s,
    );

    // 2. Tamaño de fuente compactado para "5G MUY RURAL" en la ranura 1 (base/escritorio 10px, <=375px 9.8px, <=355px 8.8px)
    expect(indexCssSource).toMatch(
      /\.bands-exclusive-row\.unico-filter-compact\.rmr-filter-row\s+\.rmr-filter-compact-title\s*\{[^}]*font-size:\s*10px;/s,
    );
    expect(indexCssSource).toMatch(
      /html\[data-view-mode='desktop'\]\s+\.bands-exclusive-row\.unico-filter-compact\.rmr-filter-row\s+\.rmr-filter-compact-title\s*\{[^}]*font-size:\s*10px;/s,
    );
    expect(indexCssSource).toMatch(
      /@media\s*\(max-width:\s*375px\)\s*\{[\s\S]*?\.bands-exclusive-row\.unico-filter-compact\.rmr-filter-row\s+\.rmr-filter-compact-title\s*\{[^}]*font-size:\s*9\.8px;/s,
    );
    expect(indexCssSource).toMatch(
      /@media\s*\(max-width:\s*355px\)\s*\{[\s\S]*?\.bands-exclusive-row\.unico-filter-compact\.rmr-filter-row\s+\.rmr-filter-compact-title\s*\{[^}]*font-size:\s*8\.8px;/s,
    );

    // 3. Sin text-shadow en contadores dinámicos; cian 13.5px en operadoras/bandas/OTROS (= .band-filter-pill-label) y verde fosforito en UNICO/RMR
    expect(indexCssSource).toMatch(
      /\.operator-pill-count\s*\{[^}]*font-size:\s*13\.5px;[^}]*color:\s*#0891b2;/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.operator-pill-count\s*\{[^}]*color:\s*#67e8f9;/s,
    );
    expect(indexCssSource).toMatch(
      /\.band-filter-pill-label\s*\{[^}]*font-size:\s*13\.5px;/s,
    );
    expect(indexCssSource).toMatch(
      /\.band-filter-pill-count\s*\{[^}]*font-size:\s*13\.5px;[^}]*color:\s*#0891b2;/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.band-filter-pill-count\s*\{[^}]*color:\s*#67e8f9;/s,
    );
    expect(indexCssSource).toMatch(
      /\.unico-filter-count-number\s*\{[^}]*color:\s*#16c60c;/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.unico-filter-count-number\s*\{[^}]*color:\s*#39ff14;/s,
    );
    expect(indexCssSource).toMatch(
      /\.unico-filter-count-number\.rmr-filter-count-number\s*\{[^}]*color:\s*#16c60c;/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.unico-filter-count-number\.rmr-filter-count-number\s*\{[^}]*color:\s*#39ff14;/s,
    );
    expect(indexCssSource).not.toMatch(
      /(?:\.operator-pill-count|\.band-filter-pill-count|\.otros-filter-count|\.unico-filter-count-number|\.rmr-filter-count-number)\s*\{[^}]*text-shadow:/s,
    );

    // 4. Logo de operadora en píldoras (15px sobrescribiendo los 36px de ficha) y "+" amarillo en bandas (claro y oscuro)
    expect(indexCssSource).toMatch(
      /\.operator-pill-logo,\s*\.antenna-card-operator-logo\.operator-pill-logo\s*\{[^}]*width:\s*15px;[^}]*height:\s*15px;/s,
    );
    expect(indexCssSource).toMatch(
      /\.band-filter-pill-plus,\s*\.band-filter-pill\.is-active\s+\.band-filter-pill-plus,\s*\.band-filter-pill\.is-active:hover\s+\.band-filter-pill-plus\s*\{[^}]*color:\s*#eab308;[^}]*font-weight:\s*800;/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.band-filter-pill-plus,\s*\[data-theme='dark'\]\s+\.band-filter-pill\.is-active\s+\.band-filter-pill-plus,\s*\[data-theme='dark'\]\s+\.band-filter-pill\.is-active:hover\s+\.band-filter-pill-plus\s*\{[^}]*color:\s*#facc15;/s,
    );

    // 5. Sin separadores horizontales y espaciado vertical acortado ~20% solo dentro de .filter-sidebar (sin alterar .sections-drawer)
    expect(indexCssSource).toMatch(
      /\.sidebar-header\.filter-sidebar-header\s*\{[^}]*padding:\s*6px\s+6px\s+6px;[^}]*border-bottom:\s*none;/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-sidebar\s+\.sidebar-scroll\s*\{[^}]*padding-top:\s*5\.5px;[^}]*gap:\s*6px;/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-sidebar\s+\.panel-section\s*\{[^}]*padding-bottom:\s*6px;[^}]*border-bottom:\s*none;/s,
    );
    expect(indexCssSource).toMatch(
      /html\[data-view-mode='desktop'\]\s+\.filter-sidebar\s+\.sidebar-scroll\s*\{[^}]*padding:\s*5\.5px\s+12px\s+24px;/s,
    );

    // 6. Grosor de borde +50% (1.5px), contraste extremo en buscadores y títulos de sección, y "BANDAS" centrado
    expect(indexCssSource).toMatch(
      /\.filter-sidebar\s+\.search-input\s*\{[^}]*border-width:\s*1\.5px;[^}]*border-color:\s*#000000;/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.filter-sidebar\s+\.search-input,\s*\[data-theme='dark'\]\s+\.filter-sidebar\s+\.search-input:hover\s*\{[^}]*border-color:\s*#ffffff;/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-sidebar\s+\.field-label\s*\{[^}]*color:\s*#000000;/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.filter-sidebar\s+\.field-label\s*\{[^}]*color:\s*#ffffff;/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-sidebar\s+\.field-label\.bands-field-label,\s*\.filter-sidebar\s+\.field-label\.operators-field-label\s*\{[^}]*justify-content:\s*center;[^}]*text-align:\s*center;/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-sidebar\s+\.select-control\s*\{[^}]*border-width:\s*1\.5px;/s,
    );
    expect(indexCssSource).toMatch(
      /\.territorial-select-control\s*\{[^}]*border-width:\s*1\.5px;/s,
    );
    expect(indexCssSource).toMatch(
      /\.operator-pill\s*\{[^}]*border:\s*1\.5px\s+solid\s+#7c3aed;/s,
    );
    expect(indexCssSource).toMatch(
      /\.band-filter-pill\s*\{[^}]*border:\s*1\.5px\s+solid\s+#7c3aed;/s,
    );
    expect(indexCssSource).toMatch(
      /\.bands-exclusive-row\s*\{[^}]*border:\s*1\.5px\s+solid\s+#f97316;/s,
    );
    expect(indexCssSource).toMatch(
      /\.novedades-calendar-trigger-btn\s*\{[^}]*border:\s*1\.5px\s+solid\s+rgba\(202,\s*138,\s*4,\s*0\.36\);/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-reset-btn\s*\{[^}]*border:\s*2px\s+solid\s+var\(--border-default\);[^}]*box-shadow:\s*none;/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-reset-btn\.has-active-filters\s*\{[^}]*border:\s*2px\s+solid\s+#06b6d4;/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-close-btn\s*\{[^}]*border:\s*2px\s+solid\s+#ef4444;/s,
    );

    // 7. Tarjeta OTROS debajo de EXCLUIR: borde gris, anulación del naranja de .is-active, estados selected/inactive, contador cian y responsivo
    expect(indexCssSource).toMatch(
      /\.bands-otros-actions-row\s*\{[^}]*margin-top:\s*6px;[^}]*display:\s*flex;/s,
    );
    expect(indexCssSource).toMatch(
      /\.bands-exclusive-row\.otros-filter-card\s*\{[^}]*min-width:\s*0;[^}]*padding:\s*0\s+4\.5px;[^}]*justify-content:\s*center;[^}]*gap:\s*4px;[^}]*border:\s*1\.5px\s+solid\s+#64748b;/s,
    );
    expect(indexCssSource).toMatch(
      /\.bands-exclusive-row\.otros-filter-card\.is-active\s*\{[^}]*background:\s*var\(--bg-surface-subtle\);[^}]*border-color:\s*#64748b;/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.bands-exclusive-row\.otros-filter-card,\s*\[data-theme='dark'\]\s+\.bands-exclusive-row\.otros-filter-card\.is-active\s*\{[^}]*border-color:\s*#94a3b8;/s,
    );
    expect(indexCssSource).toMatch(
      /\.bands-exclusive-row\.otros-filter-card\.is-selected,\s*\[data-theme='dark'\]\s+\.bands-exclusive-row\.otros-filter-card\.is-selected\s*\{[^}]*background:\s*var\(--accent-soft\);[^}]*border-color:\s*var\(--accent-primary\);/s,
    );
    expect(indexCssSource).toMatch(
      /\.bands-exclusive-row\.otros-filter-card\.is-inactive\s*\{[^}]*opacity:\s*0\.46;/s,
    );
    expect(indexCssSource).toMatch(
      /\.otros-filter-card\s+\.otros-filter-count,\s*\.otros-filter-card\.is-selected\s+\.otros-filter-count\s*\{[^}]*color:\s*#0891b2;[^}]*font-size:\s*13\.5px;/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.otros-filter-card\s+\.otros-filter-count,\s*\[data-theme='dark'\]\s+\.otros-filter-card\.is-selected\s+\.otros-filter-count\s*\{[^}]*color:\s*#67e8f9;/s,
    );
    expect(indexCssSource).toMatch(
      /@media\s*\(max-width:\s*355px\)\s*\{[\s\S]*?\.bands-exclusive-row\.otros-filter-card\s*\{[^}]*min-width:\s*0;[^}]*padding:\s*0\s+3\.5px;[^}]*gap:\s*3\.5px;/s,
    );
    expect(indexCssSource).toMatch(
      /html\[data-view-mode='desktop'\]\s+\.bands-exclusive-row\.otros-filter-card\s*\{[^}]*min-width:\s*0;[^}]*padding:\s*0\s+4\.5px;[^}]*justify-content:\s*center;[^}]*gap:\s*4px;/s,
    );
  });
});

describe('Mapa — FilterPanel & RegionFilterModal: filtro unificado "Región" (multiselección), alto contraste #000000/#ffffff y modal móvil compacto', () => {
  it('soporta multiselección selectedProvinces / selectedComunidades en filterAntenas y computeMapFilterFacetCounts manteniendo compatibilidad con props simples', () => {
    const base = createSampleCustomDataset();
    const dataset: AntenasDataset = {
      ...base,
      total: 4,
      antenas: [
        { ...base.antenas[0], bandas: ['3500 MHz'] }, // 2800001: MADRID (Comunidad de Madrid), movistar, N78
        { ...base.antenas[1], bandas: ['1800 MHz'] }, // 2800002: MADRID (Comunidad de Madrid), orange, B3
        { ...base.antenas[2], bandas: ['3500 MHz'] }, // 0100001: ÁLAVA (País Vasco), movistar, N78
        {
          id: 'VODAFONE ESPAÑA, S.A.U. - 4100001',
          gid: '4100001',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          lat: 37.3891,
          lon: -5.9845,
          dir: 'AVENIDA CONSTITUCION 10',
          mun: 'SEVILLA',
          prov: 'SEVILLA',
          bandas: ['3500 MHz'],
        },
      ],
    };
    const derived = buildDerivedAntenasStructures(dataset);

    // 1. Multiselección de provincias (MADRID + SEVILLA -> 3 antenas; excluye ÁLAVA)
    const twoProvs = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvinces: ['MADRID', 'SEVILLA'],
      activeOperators: [...OPERATOR_ORDER],
    });
    expect(twoProvs.map((a) => a.gid)).toEqual(['2800001', '2800002', '4100001']);

    // 2. Multiselección de comunidades (País Vasco + Andalucía -> 2 antenas; excluye Comunidad de Madrid)
    const twoCcaas = filterAntenas({
      derived,
      searchQuery: '',
      selectedComunidades: ['País Vasco', 'Andalucía'],
      activeOperators: [...OPERATOR_ORDER],
    });
    expect(twoCcaas.map((a) => a.gid)).toEqual(['0100001', '4100001']);

    // 3. Compatibilidad hacia atrás con selectedProvince / selectedComunidad simples
    expect(
      filterAntenas({
        derived,
        searchQuery: '',
        selectedProvince: 'ÁLAVA',
        activeOperators: [...OPERATOR_ORDER],
      }).map((a) => a.gid),
    ).toEqual(['0100001']);
    expect(
      filterAntenas({
        derived,
        searchQuery: '',
        selectedComunidad: 'Andalucía',
        activeOperators: [...OPERATOR_ORDER],
      }).map((a) => a.gid),
    ).toEqual(['4100001']);

    // 4. computeMapFilterFacetCounts con multiselección:
    //    operatorCounts / availableBands reflejan las provincias seleccionadas (ÁLAVA + SEVILLA),
    //    mientras provinceCounts / comunidadCounts muestran los conteos dinámicos de TODAS las regiones bajo los filtros no territoriales (N78)
    const multiFacets = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      selectedProvinces: ['ÁLAVA', 'SEVILLA'],
      selectedBands: ['N78'],
      activeOperators: [...OPERATOR_ORDER],
    });
    expect(multiFacets.operatorCounts).toEqual({
      movistar: 1,
      orange: 0,
      vodafone: 1,
      digi: 0,
      otros: 0,
    });
    expect(multiFacets.provinceCounts.get('MADRID')).toBe(1); // 2800001 tiene N78
    expect(multiFacets.provinceCounts.get('ÁLAVA')).toBe(1);
    expect(multiFacets.provinceCounts.get('SEVILLA')).toBe(1);
    expect(multiFacets.comunidadCounts.get('Comunidad de Madrid')).toBe(1);
    expect(multiFacets.comunidadCounts.get('País Vasco')).toBe(1);
    expect(multiFacets.comunidadCounts.get('Andalucía')).toBe(1);
  });

  it('renderiza la tarjeta unificada "Región" en FilterPanel y el modal RegionFilterModal (Por Provincia / Por Comunidad, sin Fases, contadores cian y botón X)', async () => {
    const base = createSampleCustomDataset();
    const derived = buildDerivedAntenasStructures(base);
    const facets = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      activeOperators: ['movistar'],
      selectedBands: [],
    });

    const renderPanel = (overrides: Partial<Parameters<typeof FilterPanel>[0]> = {}) =>
      renderToStaticMarkup(
        createElement(FilterPanel, {
          derived,
          filteredAntenas: derived.dataset.antenas,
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
          activeOperators: [...OPERATOR_ORDER],
          onToggleOperator: () => {},
          onSelectAllOperators: () => {},
          onClearAllOperators: () => {},
          hasActiveFilters: false,
          onResetFilters: () => {},
          onFlyTo: () => {},
          ...overrides,
        }),
      );

    // 1. Disparador unificado "Región" en columna izquierda sin selects antiguos
    const idleHtml = renderPanel();
    expect(idleHtml).toContain('for="map-region-filter-btn" class="sub-field-label">Región</label>');
    expect(idleHtml).toContain('id="map-region-filter-btn"');
    expect(idleHtml).toContain('<span class="region-filter-trigger-text">Todas</span>');
    expect(idleHtml).not.toContain('id="map-ccaa-select"');
    expect(idleHtml).not.toContain('id="map-province-select"');
    expect(idleHtml).not.toContain('id="map-region-filter-modal"');

    const multiProvHtml = renderPanel({
      selectedProvinces: ['MADRID', 'ÁLAVA'],
      hasActiveFilters: true,
    });
    expect(multiProvHtml).toContain('region-filter-trigger is-filtered has-selection');
    expect(multiProvHtml).toContain('<span class="region-filter-trigger-text">2 provincias</span>');

    const multiCcaaHtml = renderPanel({
      selectedComunidades: ['Comunidad de Madrid', 'País Vasco'],
      hasActiveFilters: true,
    });
    expect(multiCcaaHtml).toContain('<span class="region-filter-trigger-text">2 comunidades</span>');

    // 2. RegionFilterModal SSR en pestaña Por Provincia (predeterminada) + móvil (.is-mobile)
    const modalProvHtml = renderToStaticMarkup(
      createElement(RegionFilterModal, {
        isOpen: true,
        onClose: () => {},
        provinces: derived.provincesByAlpha,
        comunidades: derived.comunidadesByAlpha,
        provinceCounts: facets.provinceCounts,
        comunidadCounts: facets.comunidadCounts,
        selectedProvinces: ['MADRID'],
        selectedComunidades: [],
        onToggleProvince: () => {},
        onToggleComunidad: () => {},
        onClearProvinces: () => {},
        onClearComunidades: () => {},
        isMobileView: true,
      }),
    );
    expect(modalProvHtml).toContain('id="map-region-filter-backdrop" class="region-modal-backdrop is-mobile"');
    expect(modalProvHtml).toContain('id="map-region-filter-modal"');
    expect(modalProvHtml).toContain('id="region-modal-tab-provincia" class="region-modal-tab is-active"');
    expect(modalProvHtml).toContain('<span>Por Provincia</span>');
    expect(modalProvHtml).toContain('<span>Por Comunidad</span>');
    expect(modalProvHtml).toContain('id="region-modal-close-btn" class="region-modal-close-btn"');
    expect(modalProvHtml).toContain('lucide-x');
    expect(modalProvHtml).toContain('Todas las provincias');
    expect(modalProvHtml).toContain(
      '<span class="region-modal-option-name">MADRID <span class="region-modal-option-count mono">(1)</span></span>',
    );
    expect(modalProvHtml).toContain(
      '<span class="region-modal-option-name">ÁLAVA <span class="region-modal-option-count mono">(1)</span></span>',
    );
    expect(modalProvHtml).not.toMatch(/fases?/i);

    // 3. Auto-apertura en pestaña Por Comunidad cuando solo hay comunidades seleccionadas
    const modalCcaaHtml = renderToStaticMarkup(
      createElement(RegionFilterModal, {
        isOpen: true,
        onClose: () => {},
        provinces: derived.provincesByAlpha,
        comunidades: derived.comunidadesByAlpha,
        provinceCounts: facets.provinceCounts,
        comunidadCounts: facets.comunidadCounts,
        selectedProvinces: [],
        selectedComunidades: ['País Vasco'],
        onToggleProvince: () => {},
        onToggleComunidad: () => {},
        onClearProvinces: () => {},
        onClearComunidades: () => {},
      }),
    );
    expect(modalCcaaHtml).toContain('id="region-modal-tab-comunidad" class="region-modal-tab is-active"');
    expect(modalCcaaHtml).toContain('Todas las comunidades');
    expect(modalCcaaHtml).toContain(
      '<span class="region-modal-option-name">Comunidad de Madrid <span class="region-modal-option-count mono">(1)</span></span>',
    );
    expect(modalCcaaHtml).toContain(
      '<span class="region-modal-option-name">País Vasco <span class="region-modal-option-count mono">(1)</span></span>',
    );
    expect(modalCcaaHtml).not.toMatch(/fases?/i);

    // 4. Reglas CSS en src/styles/index.css (alto contraste #000000/#ffffff y modal Región móvil 100vw × 100dvh)
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const indexCssSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );
    const workspaceProviderSource = readFileSync(
      new URL('./WorkspaceProvider.tsx', import.meta.url),
      'utf-8',
    );
    const mapaViewSource = readFileSync(
      new URL('../views/MapaView.tsx', import.meta.url),
      'utf-8',
    );

    // Alto contraste #000000 (claro) / #ffffff (oscuro) en textos y números neutros de .filter-sidebar
    expect(indexCssSource).toMatch(
      /\.filter-sidebar\s+\.search-input\s*\{[^}]*color:\s*#000000;/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.filter-sidebar\s+\.search-input,\s*\[data-theme='dark'\]\s+\.filter-sidebar\s+\.search-input:hover\s*\{[^}]*color:\s*#ffffff;/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-count-prefix\s*\{[^}]*color:\s*#000000;/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.filter-count-prefix\s*\{[^}]*color:\s*#ffffff;/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-count-total\s*\{[^}]*color:\s*#000000;/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.filter-count-unit,\s*\[data-theme='dark'\]\s+\.filter-count-of,\s*\[data-theme='dark'\]\s+\.filter-count-total\s*\{[^}]*color:\s*#ffffff;/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-sidebar\s+\.sub-field-label,[\s\S]*?\.filter-sidebar\s+\.operator-pill:not\(\.is-selected\),[\s\S]*?\.filter-sidebar\s+\.band-filter-pill:not\(\.is-active\),[\s\S]*?color:\s*#000000;/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.filter-sidebar\s+\.sub-field-label,[\s\S]*?\[data-theme='dark'\]\s+\.filter-sidebar\s+\.operator-pill:not\(\.is-selected\),[\s\S]*?\[data-theme='dark'\]\s+\.filter-sidebar\s+\.band-filter-pill:not\(\.is-active\),[\s\S]*?color:\s*#ffffff;/s,
    );

    // Disparador "Región" + contador cian del modal sin text-shadow + móvil pantalla completa 100vw × 100dvh
    expect(indexCssSource).toMatch(
      /\.filter-sidebar\s+\.region-filter-trigger,\s*\.region-filter-trigger\s*\{[^}]*height:\s*34px;[^}]*border-width:\s*1\.5px;[^}]*color:\s*#000000;/s,
    );
    expect(indexCssSource).toMatch(
      /\.region-modal-option-count\s*\{[^}]*font-weight:\s*700;[^}]*color:\s*#0891b2;/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.region-modal-option-count\s*\{[^}]*color:\s*#67e8f9;/s,
    );
    expect(indexCssSource).not.toMatch(
      /\.region-modal-option-count\s*\{[^}]*text-shadow:/s,
    );
    expect(indexCssSource).toMatch(
      /\.region-modal-backdrop\.is-mobile\s*\{[^}]*width:\s*100vw;[^}]*height:\s*100dvh;[^}]*z-index:\s*120;/s,
    );
    expect(indexCssSource).toMatch(
      /\.region-modal-backdrop\.is-mobile\s+\.region-modal-grid\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/s,
    );
    expect(indexCssSource).toMatch(
      /@media\s*\(max-width:\s*860px\)\s*\{[\s\S]*?\.region-modal-dialog\s*\{[^}]*width:\s*100vw;[^}]*height:\s*100dvh;/s,
    );
    expect(indexCssSource).toMatch(
      /html\[data-view-mode='mobile'\]\s+\.region-modal-dialog\s*\{[^}]*width:\s*100vw;[^}]*height:\s*100dvh;/s,
    );
    expect(indexCssSource).toMatch(
      /html\[data-view-mode='desktop'\]\s+\.region-modal-dialog\s*\{[^}]*max-width:\s*560px;/s,
    );

    // Cableado de estado multiselección e historial Atrás en WorkspaceProvider y MapaView
    expect(workspaceProviderSource).toContain('selectedComunidades');
    expect(workspaceProviderSource).toContain('selectedProvinces');
    expect(workspaceProviderSource).toContain('syncRegionModalHistory');
    expect(mapaViewSource).toContain('onToggleComunidad={toggleComunidad}');
    expect(mapaViewSource).toContain('onToggleProvince={toggleProvince}');
    expect(mapaViewSource).toContain('onRegionModalOpenChange={handleRegionModalOpenChange}');
  });
});

describe('Mapa — Mejoras UI de filtros (Modal Región 2 líneas/fuente móvil, Reset neón solo con estado reseteable, contador verde flotante y BANDAS subrayado)', () => {
  it('aplica .has-active-filters en #map-reset-filters-btn únicamente cuando hay filtros, búsqueda o antena resaltada reseteables', async () => {
    const base = createSampleCustomDataset();
    const derived = buildDerivedAntenasStructures(base);
    const sampleAntenna = derived.dataset.antenas[0];

    const renderPanel = (overrides: Partial<Parameters<typeof FilterPanel>[0]> = {}) =>
      renderToStaticMarkup(
        createElement(FilterPanel, {
          derived,
          filteredAntenas: derived.dataset.antenas,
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
          activeOperators: [...OPERATOR_ORDER],
          onToggleOperator: () => {},
          onSelectAllOperators: () => {},
          onClearAllOperators: () => {},
          hasActiveFilters: false,
          onResetFilters: () => {},
          onFlyTo: () => {},
          ...overrides,
        }),
      );

    // 1. En reposo (sin filtros ni búsqueda ni antena resaltada): sin clase .has-active-filters
    const idleHtml = renderPanel();
    expect(idleHtml).toContain('id="map-reset-filters-btn" class="filter-reset-btn"');
    expect(idleHtml).not.toContain('filter-reset-btn has-active-filters');

    // Espacios en blanco en búsqueda tampoco deben encender el neón
    const whitespaceSearchHtml = renderPanel({ searchQuery: '   ' });
    expect(whitespaceSearchHtml).toContain('id="map-reset-filters-btn" class="filter-reset-btn"');
    expect(whitespaceSearchHtml).not.toContain('filter-reset-btn has-active-filters');

    // 2. Activo por hasActiveFilters
    const activeFiltersHtml = renderPanel({ hasActiveFilters: true });
    expect(activeFiltersHtml).toContain(
      'id="map-reset-filters-btn" class="filter-reset-btn has-active-filters"',
    );

    // 3. Activo por texto en buscador (localSearchInput)
    const searchActiveHtml = renderPanel({ searchQuery: 'Madrid' });
    expect(searchActiveHtml).toContain(
      'id="map-reset-filters-btn" class="filter-reset-btn has-active-filters"',
    );

    // 4. Activo por antena resaltada (highlightedAntenna !== null)
    const highlightedHtml = renderPanel({
      highlightedAntenna: {
        antenna: sampleAntenna,
        matchedCode: sampleAntenna.gid,
        token: 'test-highlight-token',
        startedAt: 1000,
        expiresAt: null,
      },
    });
    expect(highlightedHtml).toContain(
      'id="map-reset-filters-btn" class="filter-reset-btn has-active-filters"',
    );

    // 5. Verificar en el código fuente de FilterPanel que contempla los 4 estados de handleResetAll (incluido codeQuery)
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const filterPanelSource = readFileSync(
      new URL('../components/ui/FilterPanel.tsx', import.meta.url),
      'utf-8',
    );
    expect(filterPanelSource).toMatch(
      /hasActiveFilters\s*\|\|\s*localSearchInput\.trim\(\)\.length\s*>\s*0\s*\|\|\s*codeQuery\.trim\(\)\.length\s*>\s*0\s*\|\|\s*highlightedAntenna\s*!==\s*null/s,
    );
  });

  it('mantiene nombre y contador como elementos hermanos separados en RegionFilterModal incluso para nombres largos', () => {
    const longProvHtml = renderToStaticMarkup(
      createElement(RegionFilterModal, {
        isOpen: true,
        onClose: () => {},
        provinces: [
          { provincia: 'SANTA CRUZ DE TENERIFE', count: 1301 },
          { provincia: 'MADRID', count: 5200 },
        ],
        comunidades: [
          { comunidad: 'CASTILLA-LA MANCHA', count: 2450 },
          { comunidad: 'COMUNIDAD FORAL DE NAVARRA', count: 810 },
        ],
        selectedProvinces: [],
        selectedComunidades: [],
        onToggleProvince: () => {},
        onToggleComunidad: () => {},
        onClearProvinces: () => {},
        onClearComunidades: () => {},
        isMobileView: true,
      }),
    );

    expect(longProvHtml).toContain(
      `<span class="region-modal-option-name">SANTA CRUZ DE TENERIFE <span class="region-modal-option-count mono">(${(1301).toLocaleString('es-ES')})</span></span>`,
    );

    const longCcaaHtml = renderToStaticMarkup(
      createElement(RegionFilterModal, {
        isOpen: true,
        onClose: () => {},
        provinces: [],
        comunidades: [
          { comunidad: 'CASTILLA-LA MANCHA', count: 2450 },
          { comunidad: 'COMUNIDAD FORAL DE NAVARRA', count: 810 },
        ],
        selectedProvinces: [],
        selectedComunidades: ['CASTILLA-LA MANCHA'],
        onToggleProvince: () => {},
        onToggleComunidad: () => {},
        onClearProvinces: () => {},
        onClearComunidades: () => {},
        isMobileView: true,
      }),
    );

    expect(longCcaaHtml).toContain(
      `<span class="region-modal-option-name">CASTILLA-LA MANCHA <span class="region-modal-option-count mono">(${(2450).toLocaleString('es-ES')})</span></span>`,
    );
    expect(longCcaaHtml).toContain(
      '<span class="region-modal-option-name">COMUNIDAD FORAL DE NAVARRA <span class="region-modal-option-count mono">(810)</span></span>',
    );
  });

  it('verifica en src/styles/index.css las reglas CSS de las 4 mejoras (Modal Región, Reset neutro/neón, contador verde en Filtros y BANDAS subrayado)', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const indexCssSource = readFileSync(
      new URL('../styles/index.css', import.meta.url),
      'utf-8',
    );

    // 1. Modal Región: nombres blanco/negro puro en varias líneas, contador inline pegado al final del texto y fuentes móviles ampliadas
    expect(indexCssSource).toMatch(
      /\.region-modal-option\s*\{[^}]*display:\s*flex;[^}]*align-items:\s*center;/s,
    );
    expect(indexCssSource).toMatch(
      /\.region-modal-option-name\s*\{[^}]*white-space:\s*normal;[^}]*overflow-wrap:\s*break-word;[^}]*color:\s*#000000;/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.region-modal-option-name\s*\{[^}]*color:\s*#ffffff;/s,
    );
    expect(indexCssSource).not.toMatch(
      /\.region-modal-option-name\s*\{[^}]*white-space:\s*nowrap;/s,
    );
    expect(indexCssSource).toMatch(
      /\.region-modal-option-count\s*\{[^}]*display:\s*inline;[^}]*white-space:\s*nowrap;/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-sidebar\s*\{[^}]*color:\s*#000000;/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.filter-sidebar\s*\{[^}]*color:\s*#ffffff;/s,
    );
    expect(indexCssSource).toMatch(
      /\.region-modal-backdrop\.is-mobile\s+\.region-modal-option\s*\{[^}]*font-size:\s*12\.5px;/s,
    );
    expect(indexCssSource).toMatch(
      /\.region-modal-backdrop\.is-mobile\s+\.region-modal-grid\.is-comunidades\s+\.region-modal-option\s*\{[^}]*font-size:\s*13\.5px;/s,
    );
    expect(indexCssSource).toMatch(
      /\.region-modal-backdrop\.is-mobile\s+\.region-modal-option-count\s*\{[^}]*font-size:\s*11\.5px;/s,
    );
    expect(indexCssSource).toMatch(
      /@media\s*\(max-width:\s*860px\)\s*\{[\s\S]*?\.region-modal-option\s*\{[^}]*font-size:\s*12\.5px;[\s\S]*?\.region-modal-grid\.is-comunidades\s+\.region-modal-option\s*\{[^}]*font-size:\s*13\.5px;[\s\S]*?\.region-modal-option-count\s*\{[^}]*font-size:\s*11\.5px;/s,
    );
    expect(indexCssSource).toMatch(
      /html\[data-view-mode='mobile'\]\s+\.region-modal-option\s*\{[^}]*font-size:\s*12\.5px;[\s\S]*?html\[data-view-mode='mobile'\]\s+\.region-modal-grid\.is-comunidades\s+\.region-modal-option\s*\{[^}]*font-size:\s*13\.5px;[\s\S]*?html\[data-view-mode='mobile'\]\s+\.region-modal-option-count\s*\{[^}]*font-size:\s*11\.5px;/s,
    );
    expect(indexCssSource).toMatch(
      /@media\s*\(max-width:\s*375px\)\s*\{[\s\S]*?\.region-modal-option,\s*\.region-modal-backdrop\.is-mobile\s+\.region-modal-option\s*\{[^}]*font-size:\s*11\.5px;[\s\S]*?\.region-modal-option-count,\s*\.region-modal-backdrop\.is-mobile\s+\.region-modal-option-count\s*\{[^}]*font-size:\s*11px;/s,
    );
    expect(indexCssSource).toMatch(
      /@media\s*\(max-width:\s*355px\)\s*\{[\s\S]*?\.region-modal-option,\s*\.region-modal-backdrop\.is-mobile\s+\.region-modal-option\s*\{[^}]*font-size:\s*11px;[\s\S]*?\.region-modal-option-count,\s*\.region-modal-backdrop\.is-mobile\s+\.region-modal-option-count\s*\{[^}]*font-size:\s*10\.5px;/s,
    );

    // 2. Botón Reset: neutro en reposo (sin neón ni drop-shadow) y neón cian únicamente con .has-active-filters (claro y oscuro)
    expect(indexCssSource).toMatch(
      /\.filter-reset-btn\s*\{[^}]*border:\s*2px\s+solid\s+var\(--border-default\);[^}]*background:\s*var\(--bg-surface-subtle\);[^}]*color:\s*var\(--text-muted\);[^}]*box-shadow:\s*none;/s,
    );
    expect(indexCssSource).toMatch(/\.filter-reset-btn\s+svg\s*\{\s*filter:\s*none;\s*\}/s);
    expect(indexCssSource).toMatch(
      /\.filter-reset-btn:hover\s*\{[^}]*background:\s*var\(--bg-surface-hover\);[^}]*box-shadow:\s*none;/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-reset-btn\.has-active-filters\s*\{[^}]*border:\s*2px\s+solid\s+#06b6d4;[^}]*box-shadow:[^}]*rgba\(34,\s*211,\s*238/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-reset-btn\.has-active-filters\s+svg\s*\{[^}]*filter:\s*drop-shadow\(/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.filter-reset-btn\s*\{[^}]*border-color:\s*var\(--border-default\);[^}]*box-shadow:\s*none;/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.filter-reset-btn\s+svg\s*\{\s*filter:\s*none;\s*\}/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.filter-reset-btn:hover\s*\{[^}]*box-shadow:\s*none;/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.filter-reset-btn\.has-active-filters\s*\{[^}]*border-color:\s*#22d3ee;[^}]*box-shadow:[^}]*rgba\(34,\s*211,\s*238/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.filter-reset-btn\.has-active-filters\s+svg\s*\{[^}]*filter:\s*drop-shadow\(/s,
    );

    // 3. Número dinámico del botón flotante de Filtros en Mapa (#mobile-open-filters-btn .mono y #sidebar-reopen-btn .mono)
    expect(indexCssSource).toMatch(
      /#mobile-open-filters-btn\s+\.mono,\s*#sidebar-reopen-btn\s+\.mono\s*\{[^}]*color:\s*#16c60c;[^}]*font-weight:\s*800;/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+#mobile-open-filters-btn\s+\.mono,\s*\[data-theme='dark'\]\s+#sidebar-reopen-btn\s+\.mono\s*\{[^}]*color:\s*#39ff14;/s,
    );
    expect(indexCssSource).not.toMatch(
      /#mobile-open-filters-btn\s+\.mono,\s*#sidebar-reopen-btn\s+\.mono\s*\{[^}]*text-shadow:/s,
    );

    // 4. Títulos BANDAS y OPERADORAS: misma fuente algo mayor sin aumentar separación vertical y subrayado amarillo en claro y oscuro
    expect(indexCssSource).toMatch(
      /\.filter-sidebar\s+\.field-label\.bands-field-label,\s*\.filter-sidebar\s+\.field-label\.operators-field-label\s*\{[^}]*justify-content:\s*center;[^}]*text-align:\s*center;[^}]*font-size:\s*13px;[^}]*line-height:\s*1\.15;[^}]*margin-bottom:\s*5px;/s,
    );
    expect(indexCssSource).toMatch(
      /\.filter-sidebar\s+\.field-label\.bands-field-label\s*>\s*span,\s*\.filter-sidebar\s+\.field-label\.operators-field-label\s*>\s*\.operators-field-title\s*\{[^}]*display:\s*inline-block;[^}]*border-bottom:\s*2px\s+solid\s+#eab308;/s,
    );
    expect(indexCssSource).toMatch(
      /\[data-theme='dark'\]\s+\.filter-sidebar\s+\.field-label\.bands-field-label\s*>\s*span,\s*\[data-theme='dark'\]\s+\.filter-sidebar\s+\.field-label\.operators-field-label\s*>\s*\.operators-field-title\s*\{[^}]*border-bottom-color:\s*#facc15;/s,
    );
  });
});

describe('Novedades — Contadores a 0 durante un escaneo activo sin novedades detectadas todavía', () => {
  it('pone a 0 computeLatestScanNovedadesCounts y todos los contadores visibles de NovedadesView y AppHeader mientras corre un nuevo escaneo sin novedades propias, y actualiza en vivo al detectar novedades o restaura al finalizar sin cambios', async () => {
    const prevScanDataset: NovedadesDataset = {
      updatedAt: '2026-12-16T23:22:53Z',
      previousScanAt: '2026-12-16T00:03:54Z',
      scanId: '49928700860',
      isBaselineScan: false,
      total: 3,
      antenasNuevas: 1,
      frecuenciasNuevas: 2,
      novedades: [
        {
          id: 'freq:ora:ASTR0311E:2100',
          tipo: 'frecuencia',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          codigo: 'ASTR0311E',
          antennaId: 'ORANGE ESPAGNE, S.A.U. - ASTR0311E',
          codigoBanda: 'O O -0700239',
          frecuencia: '2125.00 - 2140.00 MHz',
          ubicacion: 'AVILÉS',
          prov: 'ASTURIAS',
          scannedAt: '2026-12-16T23:14:39Z',
          fecha: '17/12/2026 00:14:39',
          scanId: '49928700860',
        },
        {
          id: 'freq:ora:VALR5505E:2100',
          tipo: 'frecuencia',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          codigo: 'VALR5505E',
          antennaId: 'ORANGE ESPAGNE, S.A.U. - VALR5505E',
          codigoBanda: 'A A -0600231',
          frecuencia: '2125.00 - 2140.00 MHz',
          ubicacion: 'SANTA POLA',
          prov: 'ALICANTE',
          scannedAt: '2026-12-16T23:13:15Z',
          fecha: '17/12/2026 00:13:15',
          scanId: '49928700860',
        },
        {
          id: 'ant:digi:2809991',
          tipo: 'antena',
          op: 'digi',
          opRaw: 'DIGI SPAIN TELECOM, S.L.U.',
          codigo: '2809991',
          antennaId: 'DIGI SPAIN TELECOM, S.L.U. - 2809991',
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scannedAt: '2026-12-15T23:20:47Z',
          fecha: '16/12/2026 00:20:47',
          scanId: '49671066312',
        },
      ],
    };

    const zeroCounts = {
      total: 0,
      antena: 0,
      frecuencia: 0,
      byOp: {
        movistar: 0,
        orange: 0,
        vodafone: 0,
        digi: 0,
        otros: 0,
      },
    };
    const prevCounts = {
      total: 2,
      antena: 0,
      frecuencia: 2,
      byOp: {
        movistar: 0,
        orange: 2,
        vodafone: 0,
        digi: 0,
        otros: 0,
      },
    };

    const runningNoNovStatus: ScanStatusPayload = {
      schemaVersion: 2,
      state: 'running',
      scanId: '50100000001',
      trigger: 'workflow_dispatch',
      recordNovedades: true,
      part: '1/2',
      phase: 'frecuencias',
      startedAt: '2026-12-18T00:05:00Z',
      updatedAt: '2026-12-18T00:17:42Z',
      censusBoxesVisited: 196,
      estimatedCensusBoxes: 196,
      discoveredAntennas: 61225,
      scannedAntennas: 17885,
      totalAntennas: 61225,
      percent: 29.21,
      deltaSeq: 0,
      chunkCount: 0,
      liveNewAntennasCount: 0,
      liveUpdatedAntennasCount: 0,
      liveNovedadesCount: 0,
      scanMode: 'completo',
    };

    // 1. Pruebas unitarias de computeLatestScanNovedadesCounts
    expect(computeLatestScanNovedadesCounts(prevScanDataset, null)).toEqual(
      prevCounts,
    );
    expect(
      computeLatestScanNovedadesCounts(prevScanDataset, runningNoNovStatus),
    ).toEqual(zeroCounts);
    expect(
      computeLatestScanNovedadesCounts(prevScanDataset, {
        ...runningNoNovStatus,
        state: 'handoff',
      }),
    ).toEqual(zeroCounts);
    // Disparo optimista (forced-...) antes del primer scan-status del runner
    const optimisticForcedStatus: ScanStatusPayload = {
      ...runningNoNovStatus,
      scanId: 'forced-1766017000000',
      phase: 'censo',
      deltaSeq: undefined,
      liveNovedadesCount: undefined,
    };
    expect(
      computeLatestScanNovedadesCounts(prevScanDataset, optimisticForcedStatus),
    ).toEqual(zeroCounts);
    // Escaneo de línea base (recordNovedades: false): no altera contadores existentes
    expect(
      computeLatestScanNovedadesCounts(prevScanDataset, {
        ...runningNoNovStatus,
        recordNovedades: false,
      }),
    ).toEqual(prevCounts);
    // Escaneo completado sin cambios o detenido: vuelve a reflejar el último dataset
    const completedNoChangesStatus: ScanStatusPayload = {
      ...runningNoNovStatus,
      state: 'completed',
      noChanges: true,
    };
    expect(
      computeLatestScanNovedadesCounts(
        prevScanDataset,
        completedNoChangesStatus,
      ),
    ).toEqual(prevCounts);
    expect(
      computeLatestScanNovedadesCounts(prevScanDataset, {
        ...runningNoNovStatus,
        state: 'stopped',
      }),
    ).toEqual(prevCounts);
    // Parte 2/2 en curso del MISMO scanId que ya incorporó novedades en Parte 1/2: conserva sus cifras
    const part2SameScanStatus: ScanStatusPayload = {
      ...runningNoNovStatus,
      scanId: prevScanDataset.scanId,
      part: '2/2',
    };
    expect(
      computeLatestScanNovedadesCounts(prevScanDataset, part2SameScanStatus),
    ).toEqual(prevCounts);

    // 2. Renderizado SSR de NovedadesView + AppHeader durante escaneo en vivo sin novedades todavía
    const renderNovedadesWithScan = async (
      status: ScanStatusPayload | null,
      deltaEntry?: {
        key: readonly unknown[];
        delta: ReturnType<typeof accumulateLiveDeltaChunks>;
      },
    ): Promise<string> => {
      const qc = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      qc.setQueryData(['novedades-dataset'], prevScanDataset);
      qc.setQueryData(['antenas-dataset'], createSampleCustomDataset());
      qc.setQueryData(['scan-status'], status);
      if (deltaEntry) {
        qc.setQueryData(deltaEntry.key, deltaEntry.delta);
      }

      const root = createRootRoute({
        component: () =>
          createElement(
            WorkspaceProvider,
            null,
            createElement(AppHeader),
            createElement(Outlet),
          ),
      });
      const mapRoute = createRoute({
        getParentRoute: () => root,
        path: '/',
        component: () => createElement('div', null, 'Mapa'),
      });
      const novRoute = createRoute({
        getParentRoute: () => root,
        path: '/novedades',
        component: NovedadesView,
      });
      const router = createRouter({
        routeTree: root.addChildren([mapRoute, novRoute]),
        history: createMemoryHistory({ initialEntries: ['/novedades'] }),
      });
      await router.load();

      return renderToStaticMarkup(
        createElement(
          QueryClientProvider,
          { client: qc },
          createElement(RouterProvider, { router }),
        ),
      );
    };

    const htmlWhileScanningNoNov =
      await renderNovedadesWithScan(runningNoNovStatus);
    expect(htmlWhileScanningNoNov).toContain(
      '<div class="metric-cell"><span class="metric-label">Antenas nuevas</span><span class="metric-value">0</span></div>',
    );
    expect(htmlWhileScanningNoNov).toContain(
      '<div class="metric-cell"><span class="metric-label">Frecuencias nuevas</span><span class="metric-value">0</span></div>',
    );
    const scanningTypePills = htmlWhileScanningNoNov.match(
      /<div[^>]*class="novedades-type-pills"[^>]*>([\s\S]*?)<\/div>/,
    );
    expect(scanningTypePills?.[1]?.match(/>0<\/span>/g)).toHaveLength(2);
    const orangeChipWhileScanning = htmlWhileScanningNoNov.match(
      /<button[^>]*id="novedades-op-chip-orange"[^>]*>([\s\S]*?)<\/button>/,
    );
    expect(orangeChipWhileScanning?.[1]).not.toContain('novedades-pill-count');
    const navBadgeWhileScanning = htmlWhileScanningNoNov.match(
      /<a[^>]*id="nav-tab-novedades"[^>]*>([\s\S]*?)<\/a>/,
    );
    expect(navBadgeWhileScanning?.[1]).not.toContain('nav-tab-badge');
    // La tabla histórica y la fecha de último escaneo siguen intactas
    expect(htmlWhileScanningNoNov).toContain('ASTR0311E');
    expect(htmlWhileScanningNoNov).toContain('17/12/2026 00:22:53');

    // 3. Cuando el escaneo en curso emite delta (deltaSeq >= 1) pero aún con 0 novedades (ej. solo bandPatches)
    const emptyNovDelta = accumulateLiveDeltaChunks(
      [
        {
          schemaVersion: 2,
          scanId: runningNoNovStatus.scanId,
          seq: 1,
          chunkIndex: 0,
          isTail: true,
          updatedAt: '2026-12-18T00:18:10Z',
          recordNovedades: true,
          previousScanAt: prevScanDataset.updatedAt,
          newAntennas: [],
          bandPatches: [],
          novedades: [],
        },
      ],
      runningNoNovStatus.scanId,
    );
    const htmlWithEmptyDelta = await renderNovedadesWithScan(
      { ...runningNoNovStatus, deltaSeq: 1, liveNovedadesCount: 0 },
      {
        key: ['live-scan-delta', runningNoNovStatus.scanId, 1, 0, ''],
        delta: emptyNovDelta,
      },
    );
    expect(htmlWithEmptyDelta).toContain(
      '<div class="metric-cell"><span class="metric-label">Antenas nuevas</span><span class="metric-value">0</span></div>',
    );
    expect(htmlWithEmptyDelta).toContain(
      '<div class="metric-cell"><span class="metric-label">Frecuencias nuevas</span><span class="metric-value">0</span></div>',
    );

    // 4. En cuanto el escaneo en curso detecta 1 antena nueva y 1 frecuencia nueva, los contadores muestran 1 y 1
    const liveDetectedDelta = accumulateLiveDeltaChunks(
      [
        {
          schemaVersion: 2,
          scanId: runningNoNovStatus.scanId,
          seq: 2,
          chunkIndex: 0,
          isTail: true,
          updatedAt: '2026-12-18T00:19:00Z',
          recordNovedades: true,
          previousScanAt: prevScanDataset.updatedAt,
          newAntennas: [],
          bandPatches: [],
          novedades: [
            {
              id: 'ant:mov:2899001',
              tipo: 'antena',
              op: 'movistar',
              opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
              codigo: '2899001',
              antennaId: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2899001',
              codigoBanda: '',
              frecuencia: '',
              ubicacion: 'MADRID',
              prov: 'MADRID',
              scannedAt: '2026-12-18T00:18:55Z',
              fecha: '18/12/2026 01:18:55',
              scanId: runningNoNovStatus.scanId,
            },
            {
              id: 'freq:mov:2899001:3500',
              tipo: 'frecuencia',
              op: 'movistar',
              opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
              codigo: '2899001',
              antennaId: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2899001',
              codigoBanda: 'M M -2600001',
              frecuencia: '3460.00 - 3600.00 MHz',
              ubicacion: 'MADRID',
              prov: 'MADRID',
              scannedAt: '2026-12-18T00:18:56Z',
              fecha: '18/12/2026 01:18:56',
              scanId: runningNoNovStatus.scanId,
            },
          ],
        },
      ],
      runningNoNovStatus.scanId,
    );
    const htmlAfterDetection = await renderNovedadesWithScan(
      { ...runningNoNovStatus, deltaSeq: 2, liveNovedadesCount: 2 },
      {
        key: ['live-scan-delta', runningNoNovStatus.scanId, 2, 0, ''],
        delta: liveDetectedDelta,
      },
    );
    expect(htmlAfterDetection).toContain(
      '<div class="metric-cell"><span class="metric-label">Antenas nuevas</span><span class="metric-value">1</span></div>',
    );
    expect(htmlAfterDetection).toContain(
      '<div class="metric-cell"><span class="metric-label">Frecuencias nuevas</span><span class="metric-value">1</span></div>',
    );
    const movistarChipLive = htmlAfterDetection.match(
      /<button[^>]*id="novedades-op-chip-movistar"[^>]*>([\s\S]*?)<\/button>/,
    );
    expect(movistarChipLive?.[1]).toContain('>2</span>');
    const orangeChipLive = htmlAfterDetection.match(
      /<button[^>]*id="novedades-op-chip-orange"[^>]*>([\s\S]*?)<\/button>/,
    );
    expect(orangeChipLive?.[1]).not.toContain('novedades-pill-count');

    // 5. Al completarse sin cambios, vuelve a mostrar los contadores del último escaneo registrado (0 / 2)
    const htmlAfterNoChanges = await renderNovedadesWithScan({
      ...runningNoNovStatus,
      state: 'completed',
      noChanges: true,
      percent: 100,
      scannedAntennas: 61225,
      checkedAt: '2026-12-18T00:25:00Z',
      updatedAt: '2026-12-18T00:25:00Z',
    });
    expect(htmlAfterNoChanges).toContain(
      '<div class="metric-cell"><span class="metric-label">Antenas nuevas</span><span class="metric-value">0</span></div>',
    );
    expect(htmlAfterNoChanges).toContain(
      '<div class="metric-cell"><span class="metric-label">Frecuencias nuevas</span><span class="metric-value">2</span></div>',
    );
  });
});



