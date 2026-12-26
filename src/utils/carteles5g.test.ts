import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FilterPanel } from '../components/ui/FilterPanel';
import {
  buildDerivedAntenasStructures,
  computeMapFilterFacetCounts,
  filterAntenas,
  fuseSameOperatorExactCoordsInDataset,
  mergeLiveDeltaIntoAntenasDataset,
} from '../hooks/useAntenasData';
import {
  OPERATOR_META,
  OPERATOR_ORDER,
  type AntenasDataset,
  type AntennaRecord,
} from '../types/antena';
import {
  MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
  buildColocatedSiteIndex,
  groupColocatedAntennasForMap,
} from './geo';
import {
  CARTEL_5G_MASK_N78_B3,
  CARTEL_5G_MASK_N78_B7,
  computeAntennaRfBandMaskRaw,
  hasSubsetExactCoordFusionRisk,
  isCartel5gAntenna,
  isCartel5gBandMask,
  partitionExactCoordSameOperatorGroup,
} from './rfBands';

function makeAntenna(
  gid: string,
  op: AntennaRecord['op'],
  lat: number,
  lon: number,
  overrides: Partial<AntennaRecord> = {},
): AntennaRecord {
  const opRaw =
    overrides.opRaw ??
    (op === 'movistar'
      ? 'TELEFONICA MOVILES ESPAÑA, S.A.U.'
      : op === 'orange'
        ? 'ORANGE ESPAGNE, S.A.U.'
        : op === 'vodafone'
          ? 'VODAFONE ESPAÑA, S.A.U.'
          : op === 'digi'
            ? 'DS MOBILE NETWORKS, S.L.'
            : 'OTRO OPERADOR, S.A.');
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
    ...overrides,
  };
}

function makeDataset(antenas: AntennaRecord[]): AntenasDataset {
  const counts: Record<AntennaRecord['op'], number> = {
    movistar: 0,
    orange: 0,
    vodafone: 0,
    digi: 0,
    otros: 0,
  };
  for (const a of antenas) {
    counts[a.op] += 1;
  }
  return {
    schemaVersion: 2,
    updatedAt: '2026-12-03T10:00:00Z',
    sourceUrl: 'https://geoportal.minetur.gob.es/VCTEL/vcne.do',
    total: antenas.length,
    crawlStats: {
      requestsCount: 1,
      durationSeconds: 0.1,
      gridBoxesVisited: 1,
      subdividedBoxes: 0,
      zoomParam: 7,
      delaySeconds: 0,
    },
    operators: {
      movistar: {
        key: 'movistar',
        name: OPERATOR_META.movistar.name,
        count: counts.movistar,
        legalEntities: counts.movistar
          ? ['TELEFONICA MOVILES ESPAÑA, S.A.U.']
          : [],
      },
      orange: {
        key: 'orange',
        name: OPERATOR_META.orange.name,
        count: counts.orange,
        legalEntities: counts.orange ? ['ORANGE ESPAGNE, S.A.U.'] : [],
      },
      vodafone: {
        key: 'vodafone',
        name: OPERATOR_META.vodafone.name,
        count: counts.vodafone,
        legalEntities: counts.vodafone ? ['VODAFONE ESPAÑA, S.A.U.'] : [],
      },
      digi: {
        key: 'digi',
        name: OPERATOR_META.digi.name,
        count: counts.digi,
        legalEntities: counts.digi ? ['DS MOBILE NETWORKS, S.L.'] : [],
      },
      otros: {
        key: 'otros',
        name: OPERATOR_META.otros.name,
        count: counts.otros,
        legalEntities: counts.otros ? ['OTRO OPERADOR, S.A.'] : [],
      },
    },
    provinces: [],
    antenas,
  };
}

describe('Carteles 5G — clasificación, no fusión, filtrado y panel del mapa', () => {
  it('identifica exclusivamente antenas de Telefónica con {N78, B3} o {N78, B7}', () => {
    expect(isCartel5gBandMask(CARTEL_5G_MASK_N78_B3)).toBe(true);
    expect(isCartel5gBandMask(CARTEL_5G_MASK_N78_B7)).toBe(true);
    expect(isCartel5gBandMask(CARTEL_5G_MASK_N78_B3 | CARTEL_5G_MASK_N78_B7)).toBe(false);

    // Positivos: Telefónica con concesiones v2 sin hidratar, frecuencias hidratadas o códigos directos
    const cartelN78B7 = makeAntenna('C1', 'movistar', 40.42, -3.7, {
      concesiones: [
        { ref: 'R1', freq: '2620.00 - 2640.00' },
        { ref: 'R2', freq: '3500.00 - 3600.00' },
      ],
    });
    const cartelN78B3 = makeAntenna('C2', 'movistar', 40.42, -3.7, {
      concesiones: [
        { ref: 'R3', freq: '1805.10 - 1825.10' },
        { ref: 'R4', freq: '3460.00 - 3600.00' },
      ],
      bandas: ['1800 MHz', '3500 MHz'],
      frecuencias: ['1805.10 - 1825.10', '3460.00 - 3600.00'],
    });
    const cartelDirectCodes = makeAntenna('C3', 'movistar', 40.42, -3.7, {
      bandas: ['N78', 'B7'],
    });
    expect(isCartel5gAntenna(cartelN78B7)).toBe(true);
    expect(isCartel5gAntenna(cartelN78B3)).toBe(true);
    expect(isCartel5gAntenna(cartelDirectCodes)).toBe(true);

    // Negativos: otros operadores con N78+B7 o N78+B3
    expect(
      isCartel5gAntenna(
        makeAntenna('O1', 'orange', 40.42, -3.7, {
          concesiones: [
            { ref: 'OR1', freq: '2620.00 - 2640.00' },
            { ref: 'OR2', freq: '3600.00 - 3700.00' },
          ],
        }),
      ),
    ).toBe(false);
    expect(
      isCartel5gAntenna(
        makeAntenna('D1', 'digi', 40.42, -3.7, { bandas: ['N78', 'B3'] }),
      ),
    ).toBe(false);
    expect(
      isCartel5gAntenna(
        makeAntenna('V1', 'vodafone', 40.42, -3.7, { bandas: ['N78', 'B7'] }),
      ),
    ).toBe(false);

    // Negativos: Telefónica con combinaciones distintas o bandas adicionales (conocidas o desconocidas)
    expect(
      isCartel5gAntenna(
        makeAntenna('M-BOTH', 'movistar', 40.42, -3.7, {
          bandas: ['1800 MHz', '2600 MHz', '3500 MHz'],
        }),
      ),
    ).toBe(false);
    expect(
      isCartel5gAntenna(
        makeAntenna('M-ONLY-N78', 'movistar', 40.42, -3.7, {
          bandas: ['3500 MHz'],
        }),
      ),
    ).toBe(false);
    expect(
      isCartel5gAntenna(
        makeAntenna('M-EXTRA-G9', 'movistar', 40.42, -3.7, {
          bandas: ['900 MHz', '2600 MHz', '3500 MHz'],
        }),
      ),
    ).toBe(false);
    expect(
      isCartel5gAntenna(
        makeAntenna('M-B7PLUS', 'movistar', 40.42, -3.7, {
          concesiones: [
            { ref: 'R1', freq: '2680.00 - 2690.00' }, // B7+
            { ref: 'R2', freq: '3500.00 - 3600.00' }, // N78
          ],
        }),
      ),
    ).toBe(false);
    expect(
      isCartel5gAntenna(
        makeAntenna('M-B38', 'movistar', 40.42, -3.7, {
          concesiones: [
            { ref: 'R1', freq: '2570.00 - 2620.00' }, // B38
            { ref: 'R2', freq: '3500.00 - 3600.00' }, // N78
          ],
        }),
      ),
    ).toBe(false);
    // Banda no canónica (1500 MHz) presente solo en concesiones (sin bandas hidratadas) tampoco es Cartel 5G
    const withUnknown1500 = makeAntenna('M-1500', 'movistar', 40.42, -3.7, {
      concesiones: [
        { ref: 'R1', freq: '1452.00 - 1492.00' },
        { ref: 'R2', freq: '1805.10 - 1825.10' },
        { ref: 'R3', freq: '3500.00 - 3600.00' },
      ],
    });
    expect(isCartel5gBandMask(computeAntennaRfBandMaskRaw(withUnknown1500))).toBe(false);
    expect(isCartel5gAntenna(withUnknown1500)).toBe(false);
    // Sin bandas escaneadas
    expect(isCartel5gAntenna(makeAntenna('M-EMPTY', 'movistar', 40.42, -3.7))).toBe(false);
  });

  it('nunca fusiona Carteles 5G ni con Telefónica en la misma coordenada exacta ni con otros operadores a < 18 m', () => {
    const lat = 40.419803;
    const lon = -3.706108;

    // 1. Exact-coord: Cartel 5G (N78+B7) + Telefónica SIN N78 (B20+G9) -> JAMÁS se fusionan
    const cartel = makeAntenna('2811896', 'movistar', lat, lon, {
      concesiones: [
        { ref: 'M1', freq: '2620.00 - 2640.00' },
        { ref: 'M2', freq: '3460.00 - 3600.00' },
      ],
    });
    const movLegacyA = makeAntenna('2800010', 'movistar', lat, lon, {
      concesiones: [{ ref: 'L1', freq: '852.00 - 862.00' }],
    });
    const movLegacyB = makeAntenna('2800011', 'movistar', lat, lon, {
      concesiones: [{ ref: 'L2', freq: '935.10 - 949.90' }],
    });

    // Par Cartel 5G + Legacy sin N78 -> ambos independientes, sin riesgo de fusión en subconjuntos
    expect(partitionExactCoordSameOperatorGroup([cartel, movLegacyA]).fusibleIndices).toEqual([]);
    expect(hasSubsetExactCoordFusionRisk([cartel, movLegacyA])).toBe(false);
    const pairDataset = makeDataset([cartel, movLegacyA]);
    expect(fuseSameOperatorExactCoordsInDataset(pairDataset)).toBe(pairDataset);

    // Trío Cartel 5G + 2 Legacy sin N78 -> Cartel 5G queda intacto, los 2 Legacy SÍ se fusionan entre sí
    const trioPartition = partitionExactCoordSameOperatorGroup([
      cartel,
      movLegacyA,
      movLegacyB,
    ]);
    expect(trioPartition.standaloneIndices).toEqual([0]);
    expect(trioPartition.fusibleIndices).toEqual([1, 2]);
    const fusedTrio = fuseSameOperatorExactCoordsInDataset(
      makeDataset([cartel, movLegacyA, movLegacyB]),
    );
    expect(fusedTrio.total).toBe(2);
    expect(fusedTrio.crawlStats.exactCoordFusedDuplicates).toBe(1);
    const survivingCartel = fusedTrio.antenas.find((a) => a.gid === '2811896');
    const fusedLegacy = fusedTrio.antenas.find((a) => a.gid === '2800010');
    expect(survivingCartel?.mergedGids).toBeUndefined();
    expect(fusedLegacy?.mergedGids).toEqual(['2800010', '2800011']);

    // 2. Multi-operador < 18 m: Cartel 5G a 0–5 m de Orange y Vodafone ->
    //    Orange + Vodafone SÍ forman icono compartido, el Cartel 5G permanece separado con isCartel5g=true
    const orangeNear = makeAntenna('OR1', 'orange', lat + 0.00003, lon, {
      concesiones: [
        { ref: 'O0', freq: '791.00 - 801.00' },
        { ref: 'O1', freq: '3600.00 - 3700.00' },
      ],
    });
    const vodafoneNear = makeAntenna('VF1', 'vodafone', lat + 0.00005, lon, {
      concesiones: [
        { ref: 'V0', freq: '801.00 - 811.00' },
        { ref: 'V1', freq: '3700.00 - 3800.00' },
      ],
    });
    const cartelB3 = makeAntenna('2811899', 'movistar', lat + 0.00002, lon, {
      concesiones: [
        { ref: 'MB3', freq: '1805.10 - 1825.10' },
        { ref: 'MN78', freq: '3500.00 - 3600.00' },
      ],
    });
    const allNearby = [cartel, cartelB3, orangeNear, vodafoneNear];

    const unindexedSites = groupColocatedAntennasForMap(
      allNearby,
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
    );
    const colocatedIndex = buildColocatedSiteIndex(
      allNearby,
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
    );
    const indexedSites = groupColocatedAntennasForMap(
      allNearby,
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
      colocatedIndex,
    );

    expect(indexedSites).toEqual(unindexedSites);
    expect(unindexedSites).toHaveLength(3);

    const multiSites = unindexedSites.filter((s) => s.isMultiOperator);
    const cartelSites = unindexedSites.filter((s) => s.isCartel5g);
    expect(multiSites).toHaveLength(1);
    expect(multiSites[0].operators).toEqual(['orange', 'vodafone']);
    expect(multiSites[0].iconKey).toBe('multi:orange|vodafone');
    expect(cartelSites).toHaveLength(2);
    expect(cartelSites.every((s) => !s.isMultiOperator)).toBe(true);
    expect(cartelSites.every((s) => s.iconKey === 'cartel5g:movistar')).toBe(true);

    // Paridad exacta entre índice y sin índice sobre subconjuntos
    for (const subset of [
      [cartel, orangeNear],
      [cartelB3, vodafoneNear, orangeNear],
      [vodafoneNear, cartel, orangeNear, cartelB3],
    ]) {
      expect(
        groupColocatedAntennasForMap(
          subset,
          MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
          colocatedIndex,
        ),
      ).toEqual(
        groupColocatedAntennasForMap(
          subset,
          MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
        ),
      );
    }

    // 3. Defensa en groupColocatedAntennasForMap sobre entrada cruda con Cartel 5G + Movistar sin N78 en misma coordenada
    const rawExactSites = groupColocatedAntennasForMap(
      [cartel, movLegacyA, movLegacyB, orangeNear],
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
    );
    // Cartel 5G solo + icono compartido (Movistar fusionado LegacyA+B con Orange) = 2 marcadores
    expect(rawExactSites).toHaveLength(2);
    expect(rawExactSites.filter((s) => s.isCartel5g)).toHaveLength(1);
    const sharedWithLegacy = rawExactSites.find((s) => s.isMultiOperator);
    expect(sharedWithLegacy?.operators).toEqual(['movistar', 'orange']);
    expect(sharedWithLegacy?.memberIds).toContain(movLegacyA.id);
    expect(sharedWithLegacy?.memberIds).toContain(movLegacyB.id);
    expect(sharedWithLegacy?.memberIds).not.toContain(cartel.id);
  });

  it('trata Carteles 5G como antenas normales en estadísticas y soporta modos show/hide/exclusive actualizando facetas', () => {
    const cartelB7 = makeAntenna('C-B7', 'movistar', 40.42, -3.7, {
      prov: 'MADRID',
      concesiones: [
        { ref: 'C1', freq: '2620.00 - 2640.00' },
        { ref: 'C2', freq: '3460.00 - 3600.00' },
      ],
    });
    const cartelB3 = makeAntenna('C-B3', 'movistar', 41.38, 2.17, {
      mun: 'BARCELONA',
      prov: 'BARCELONA',
      concesiones: [
        { ref: 'C3', freq: '1805.10 - 1825.10' },
        { ref: 'C4', freq: '3460.00 - 3600.00' },
      ],
    });
    const macroMov = makeAntenna('M-MACRO', 'movistar', 40.45, -3.69, {
      prov: 'MADRID',
      concesiones: [
        { ref: 'M1', freq: '1805.10 - 1825.10' },
        { ref: 'M2', freq: '2620.00 - 2640.00' },
        { ref: 'M3', freq: '3460.00 - 3600.00' },
      ],
    });
    const orangeN78B7 = makeAntenna('O-N78B7', 'orange', 40.46, -3.68, {
      prov: 'MADRID',
      concesiones: [
        { ref: 'O1', freq: '2640.00 - 2660.00' },
        { ref: 'O2', freq: '3600.00 - 3700.00' },
      ],
    });

    const derived = buildDerivedAntenasStructures(
      makeDataset([cartelB7, cartelB3, macroMov, orangeN78B7]),
    );

    // En el dataset base y estadísticas generales cuentan como antenas normales
    expect(derived.dataset.total).toBe(4);
    expect(derived.operatorCounts.movistar).toBe(3);
    expect(derived.operatorCounts.orange).toBe(1);
    expect(Array.from(derived.cartel5gMask)).toEqual([1, 1, 0, 0]);

    // Con carteles5gMode='show' (por defecto) salen todas
    const visibleAll = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      carteles5gMode: 'show',
    });
    expect(visibleAll).toHaveLength(4);

    // Con carteles5gMode='hide' se ocultan únicamente los 2 Carteles 5G de Telefónica
    const visibleWithoutCarteles = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      carteles5gMode: 'hide',
    });
    expect(visibleWithoutCarteles.map((a) => a.gid)).toEqual([
      'M-MACRO',
      'O-N78B7',
    ]);

    // Con carteles5gMode='exclusive' se muestran únicamente los 2 Carteles 5G y se quita todo lo demás
    const visibleOnlyCarteles = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      carteles5gMode: 'exclusive',
    });
    expect(visibleOnlyCarteles.map((a) => a.gid)).toEqual(['C-B7', 'C-B3']);

    // En modo exclusivo sigue respetando los demás filtros activos (provincia, bandas, operadores)
    const exclusiveMadrid = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvince: 'MADRID',
      activeOperators: [...OPERATOR_ORDER],
      carteles5gMode: 'exclusive',
    });
    expect(exclusiveMadrid.map((a) => a.gid)).toEqual(['C-B7']);

    const exclusiveB3 = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: ['B3'],
      carteles5gMode: 'exclusive',
    });
    expect(exclusiveB3.map((a) => a.gid)).toEqual(['C-B3']);

    const exclusiveOrange = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: ['orange'],
      carteles5gMode: 'exclusive',
    });
    expect(exclusiveOrange).toHaveLength(0);

    // Facetas dinámicas coinciden exactamente al ocultar Carteles 5G
    const facetsHidden = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      carteles5gMode: 'hide',
    });
    expect(facetsHidden.operatorCounts.movistar).toBe(1);
    expect(facetsHidden.operatorCounts.orange).toBe(1);
    expect(facetsHidden.provinceCounts.get('MADRID')).toBe(2);
    expect(facetsHidden.provinceCounts.get('BARCELONA')).toBeUndefined();
    expect(facetsHidden.comunidadCounts.get('Comunidad de Madrid')).toBe(2);
    expect(facetsHidden.comunidadCounts.get('Cataluña')).toBeUndefined();
    const bandCounts = Object.fromEntries(
      facetsHidden.availableBands.map((b) => [b.band, b.count]),
    );
    expect(bandCounts.N78).toBe(2);
    expect(bandCounts.B7).toBe(2);
    expect(bandCounts.B3).toBe(1);

    // Facetas dinámicas coinciden exactamente en modo exclusivo de Carteles 5G
    const facetsExclusive = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      carteles5gMode: 'exclusive',
    });
    expect(facetsExclusive.operatorCounts.movistar).toBe(2);
    expect(facetsExclusive.operatorCounts.orange).toBe(0);
    expect(facetsExclusive.operatorCounts.vodafone).toBe(0);
    expect(facetsExclusive.operatorCounts.digi).toBe(0);
    expect(facetsExclusive.provinceCounts.get('MADRID')).toBe(1);
    expect(facetsExclusive.provinceCounts.get('BARCELONA')).toBe(1);
    expect(facetsExclusive.comunidadCounts.get('Comunidad de Madrid')).toBe(1);
    expect(facetsExclusive.comunidadCounts.get('Cataluña')).toBe(1);
    const exclusiveBandCounts = Object.fromEntries(
      facetsExclusive.availableBands.map((b) => [b.band, b.count]),
    );
    expect(exclusiveBandCounts.N78).toBe(2);
    expect(exclusiveBandCounts.B7).toBe(1);
    expect(exclusiveBandCounts.B3).toBe(1);
    expect(exclusiveBandCounts.B20).toBe(0);

    // Render SSR de FilterPanel ya NO contiene el antiguo checkbox de Carteles 5G (se movió a Capas cartográficas)
    const htmlPanel = renderToStaticMarkup(
      createElement(FilterPanel, {
        derived,
        filteredAntenas: visibleOnlyCarteles,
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
        onlyNovedades: false,
        onOnlyNovedadesChange: () => {},
        carteles5gMode: 'exclusive',
        activeOperators: [...OPERATOR_ORDER],
        onToggleOperator: () => {},
        onSelectAllOperators: () => {},
        onClearAllOperators: () => {},
        hasActiveFilters: true,
        onResetFilters: () => {},
        onFlyTo: () => {},
      }),
    );
    expect(htmlPanel).toContain('id="filter-novedades-checkbox"');
    expect(htmlPanel).not.toContain('id="filter-carteles-5g-checkbox"');
    expect(htmlPanel).not.toContain('carteles-5g-filter-row');
    expect(htmlPanel).not.toContain('>Carteles 5G<');

    // Delta en vivo: si un Cartel 5G en misma coordenada que otra Movistar sin N78 recibe parche de bandas,
    // sigue protegido mientras sea Cartel 5G; si pierde N78/Cartel 5G, la protección se reevalúa
    const baseLive = buildDerivedAntenasStructures(
      makeDataset([
        cartelB7,
        makeAntenna('M-LEGACY', 'movistar', cartelB7.lat, cartelB7.lon, {
          prov: 'MADRID',
          concesiones: [{ ref: 'L1', freq: '935.10 - 949.90' }],
        }),
      ]),
    ).dataset;
    expect(baseLive.total).toBe(2);
    const afterDelta = mergeLiveDeltaIntoAntenasDataset(baseLive, {
      scanId: 'scan-cartel-test',
      deltaSeq: 1,
      recordNovedades: false,
      previousScanAt: '2026-12-03T10:00:00Z',
      updatedAt: '2026-12-03T11:00:00Z',
      completedDatasetUpdatedAt: '',
      newAntennas: [],
      bandPatchesById: new Map([
        [
          cartelB7.id,
          {
            id: cartelB7.id,
            gid: cartelB7.gid,
            bandas: ['1800 MHz'],
            frecuencias: ['1805.10 - 1825.10'],
            concesiones: [{ ref: 'NEW-B3', freq: '1805.10 - 1825.10' }],
            bandsScannedAt: '2026-12-03T11:00:00Z',
          },
        ],
      ]),
      bandPatchesByGid: new Map(),
      novedades: [],
      removedAntennaIds: new Set(),
      eliminaciones: [],
    });
    // Al perder condición de Cartel 5G (ahora solo B3) y quedar junto a otra Movistar sin N78 en misma coordenada exacta,
    // fuseSameOperatorExactCoordsInDataset ya puede fusionarlas
    const refusionAfterLoss = fuseSameOperatorExactCoordsInDataset(afterDelta);
    expect(refusionAfterLoss.total).toBe(1);
  });

  it('verifica sobre public/data/antenas.json real que ningún Cartel 5G se fusiona en el mapa y los modos ocultar/exclusivo actualizan los contadores exactamente', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const raw = JSON.parse(
      readFileSync(
        new URL('../../public/data/antenas.json', import.meta.url),
        'utf-8',
      ),
    ) as AntenasDataset;

    const derived = buildDerivedAntenasStructures(raw);
    let cartelCount = 0;
    for (let i = 0; i < derived.cartel5gMask.length; i++) {
      if (derived.cartel5gMask[i] === 1) {
        cartelCount += 1;
      }
    }
    expect(cartelCount).toBeGreaterThan(500);

    // Ningún Cartel 5G puede aparecer dentro de un emplazamiento multi-operador
    const sites = groupColocatedAntennasForMap(
      derived.dataset.antenas,
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
      derived.colocatedSiteIndex,
    );
    const cartelSites = sites.filter((s) => s.isCartel5g);
    expect(cartelSites).toHaveLength(cartelCount);
    for (const site of sites) {
      if (site.isMultiOperator) {
        expect(site.members.every((m) => !isCartel5gAntenna(m))).toBe(true);
      }
    }

    // Ocultar Carteles 5G reduce exactamente cartelCount antenas de Movistar
    const withoutCarteles = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      carteles5gMode: 'hide',
    });
    expect(withoutCarteles.length).toBe(derived.dataset.total - cartelCount);

    const facetsHidden = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      carteles5gMode: 'hide',
    });
    expect(facetsHidden.operatorCounts.movistar).toBe(
      derived.operatorCounts.movistar - cartelCount,
    );
    expect(facetsHidden.operatorCounts.orange).toBe(derived.operatorCounts.orange);
    expect(facetsHidden.operatorCounts.vodafone).toBe(
      derived.operatorCounts.vodafone,
    );
    expect(facetsHidden.operatorCounts.digi).toBe(derived.operatorCounts.digi);
    expect(facetsHidden.operatorCounts.otros).toBe(derived.operatorCounts.otros);

    // Modo exclusivo deja únicamente cartelCount antenas de Movistar y 0 del resto de operadoras
    const onlyCarteles = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      carteles5gMode: 'exclusive',
    });
    expect(onlyCarteles.length).toBe(cartelCount);
    expect(onlyCarteles.every((ant) => isCartel5gAntenna(ant))).toBe(true);

    const facetsExclusive = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      carteles5gMode: 'exclusive',
    });
    expect(facetsExclusive.operatorCounts.movistar).toBe(cartelCount);
    expect(facetsExclusive.operatorCounts.orange).toBe(0);
    expect(facetsExclusive.operatorCounts.vodafone).toBe(0);
    expect(facetsExclusive.operatorCounts.digi).toBe(0);
    expect(facetsExclusive.operatorCounts.otros).toBe(0);
  }, 15_000);

  it('reforma el menú de Capas cartográficas con UNICO 5G unificado (bandera UE delante y detrás, RESALTAR, chincheta solo icono y FALTAN sin descripciones) y CARTELES 5G con iconos simétricos hacia fuera y selector Ocultar/Mostrar/Exclusivo', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const [
      mapOverlaysSource,
      mapLayerIconsSource,
      mapCssSource,
      workspaceProviderSource,
      mapaViewSource,
    ] = [
      readFileSync(
        new URL('../components/map/MapOverlays.tsx', import.meta.url),
        'utf-8',
      ),
      readFileSync(
        new URL('../components/map/MapLayerIcons.tsx', import.meta.url),
        'utf-8',
      ),
      readFileSync(new URL('../styles/map.css', import.meta.url), 'utf-8'),
      readFileSync(
        new URL('../hooks/WorkspaceProvider.tsx', import.meta.url),
        'utf-8',
      ),
      readFileSync(new URL('../views/MapaView.tsx', import.meta.url), 'utf-8'),
    ];

    // 1. Orden vertical en el desplegable: estilos -> fila doble 0 (5G MUY RURAL | UNICO 5G) -> fila doble 1 (clustering | UNICO BACKHAUL) -> fila doble 2 (MICROS | CARTELES 5G) -> Bloqueo 3D
    const idxStyles = mapOverlaysSource.indexOf('className="map-style-options-list"');
    const idxSubsidiesRow = mapOverlaysSource.indexOf(
      'className={`map-dual-layer-row map-subsidies-row',
    );
    const idxRmr = mapOverlaysSource.indexOf('id="map-rmr-5g-section"');
    const idxUnico = mapOverlaysSource.indexOf('id="map-unico-5g-section"');
    const idxDualRow1 = mapOverlaysSource.indexOf(
      'className={`map-dual-layer-row map-clustering-backhaul-row',
    );
    const idxClustering = mapOverlaysSource.indexOf('id="map-clustering-level-control"');
    const idxBackhaul = mapOverlaysSource.indexOf('id="map-backhaul-section"');
    const idxDualRow2 = mapOverlaysSource.indexOf(
      'className="map-dual-layer-row map-small-cells-row"',
    );
    const idxMicros = mapOverlaysSource.indexOf('id="map-micros-control"');
    const idxCarteles = mapOverlaysSource.indexOf('id="map-carteles-5g-control"');
    const idxLock3d = mapOverlaysSource.indexOf('id="map-lock-3d-option"');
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
    expect(idxLock3d).toBeGreaterThan(idxCarteles);

    // 2. Bloque UNICO 5G unificado: bandera UE delante y detrás del título, 3 botones [RESALTAR] [📍 solo icono] [FALTAN] sin descripciones
    const unicoBlock = mapOverlaysSource.slice(idxUnico, idxDualRow1);
    expect(unicoBlock.match(/<EuFlagIcon\b/g)).toHaveLength(2);
    expect(unicoBlock).toMatch(/>\s*UNICO 5G\s*</);
    expect(unicoBlock).toContain('RESALTAR');
    expect(unicoBlock).not.toContain('COORDENADAS');
    expect(unicoBlock).toContain('is-icon-only');
    expect(unicoBlock).toContain('FALTAN');
    expect(unicoBlock).toContain('id="map-unico-missing-option"');
    expect(unicoBlock).toContain('<RadioTower');
    expect(unicoBlock).toContain('<MapPin');
    expect(unicoBlock).not.toContain('map-style-option-desc');
    expect(unicoBlock).not.toContain('map-switch-pill');

    // 3. Bloque CARTELES 5G: iconos simétricos hacia fuera delante y detrás + switch de 3 opciones
    const cartelesBlock = mapOverlaysSource.slice(idxCarteles, idxLock3d);
    expect(cartelesBlock).toContain('side="left"');
    expect(cartelesBlock).toContain('side="right"');
    expect(cartelesBlock).toMatch(/>\s*CARTELES 5G\s*</);
    expect(cartelesBlock).toContain('CARTELES_5G_MODE_OPTIONS');
    expect(cartelesBlock).toContain('id={`map-carteles-5g-${option.id}`}');
    expect(cartelesBlock).toContain('role="radiogroup"');
    expect(cartelesBlock).toContain('role="radio"');

    // Iconos SVG: "5G" siempre al derecho (sin scaleX(-1) sobre el rótulo), ondas hacia fuera en ambos lados
    expect(mapLayerIconsSource).toContain('data-cartel-icon-side={side}');
    expect(mapLayerIconsSource).not.toContain('scale(-1');
    expect(mapLayerIconsSource).toContain('transform={isLeft ? \'translate(5 0)\' : undefined}');

    // CSS: colores específicos para cada estado de Carteles 5G y para UNICO 5G (RESALTAR, chincheta y FALTAN)
    expect(mapCssSource).toContain('.map-unico-action-btn.is-unico-active');
    expect(mapCssSource).toContain('.map-unico-action-btn.is-unico-coords-active');
    expect(mapCssSource).toContain('.map-unico-action-btn.is-unico-missing-active');
    expect(mapCssSource).toContain(".map-carteles-5g-segment[data-mode='hide'].is-selected");
    expect(mapCssSource).toContain(".map-carteles-5g-segment[data-mode='show'].is-selected");
    expect(mapCssSource).toContain(".map-carteles-5g-segment[data-mode='exclusive'].is-selected");

    // 4. WorkspaceProvider y MapaView: resetAllFilters vuelve a 'show', hasActiveFilters detecta hide/exclusive y localizar antena relaja ambos modos
    expect(workspaceProviderSource).toContain(
      'setCarteles5gMode(DEFAULT_CARTELES_5G_MODE);',
    );
    expect(workspaceProviderSource).toContain(
      'setMicrosMode(DEFAULT_MICROS_MODE);',
    );
    expect(workspaceProviderSource).toContain(
      'carteles5gMode !== DEFAULT_CARTELES_5G_MODE',
    );
    expect(workspaceProviderSource).toContain(
      'microsMode !== DEFAULT_MICROS_MODE',
    );
    expect(workspaceProviderSource).toContain('relaxSmallCellModesForAntenna(');
    expect(mapaViewSource).toContain('carteles5gMode={carteles5gMode}');
    expect(mapaViewSource).toContain('onCarteles5gModeChange={setCarteles5gMode}');
    expect(mapaViewSource).toContain('microsMode={microsMode}');
    expect(mapaViewSource).toContain('onMicrosModeChange={setMicrosMode}');
    expect(
      mapaViewSource.match(/relaxSmallCellModesForAntenna\(/g),
    ).toHaveLength(2);
    expect(mapaViewSource).toContain('foundIsCartel5g');
    expect(mapaViewSource).toContain('foundIsMicro');
    expect(mapaViewSource).toContain('antennaIsCartel5g');
    expect(mapaViewSource).toContain('antennaIsMicro');
  });

  it('renderiza el sprite cuadrado de Carteles 5G a escala 0.5x respecto a una antena normal con bordeado marrón de 4.8 px (+50 %)', async () => {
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

    const normalRadius = readNumericConst('MULTI_SPRITE_RADIUS_PX');
    const normalBorder = readNumericConst('MULTI_SPRITE_BORDER_WIDTH_PX');
    const cartelScale = readNumericConst('CARTEL_5G_SIZE_SCALE');
    const cartelCanvasPx = readNumericConst('CARTEL_5G_SPRITE_CANVAS_PX');
    const cartelBorderWidth = readNumericConst('CARTEL_5G_BORDER_WIDTH_PX');

    expect(mapSource).toContain("const CARTEL_5G_BORDER_COLOR = '#5C2D0C';");
    expect(cartelScale).toBe(0.5);
    expect(cartelBorderWidth).toBeCloseTo(3.2 * 1.5, 6);

    const normalOuterDiameterPx = 2 * (normalRadius + normalBorder);
    const expectedOuterSidePx = normalOuterDiameterPx * 0.5;
    expect(expectedOuterSidePx).toBeCloseTo(29.4, 6);

    // Extrae y ejecuta createCartel5gSquareSprite sobre un Canvas 2D instrumentado
    const fnStart = mapSource.indexOf('function createCartel5gSquareSprite');
    expect(fnStart).toBeGreaterThan(-1);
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

    const fnSource = mapSource
      .slice(fnStart, fnEnd)
      .replace(/\):\s*ImageData\s*\{/, ') {');

    const fillRectCalls: Array<[number, number, number, number]> = [];
    const strokeRectCalls: Array<[number, number, number, number]> = [];
    const ctxState = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 0,
      lineJoin: '',
    };

    const mockDocument = {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({
          set fillStyle(v: string) {
            ctxState.fillStyle = v;
          },
          set strokeStyle(v: string) {
            ctxState.strokeStyle = v;
          },
          set lineWidth(v: number) {
            ctxState.lineWidth = v;
          },
          set lineJoin(v: string) {
            ctxState.lineJoin = v;
          },
          fillRect: (x: number, y: number, w: number, h: number) => {
            fillRectCalls.push([x, y, w, h]);
          },
          strokeRect: (x: number, y: number, w: number, h: number) => {
            strokeRectCalls.push([x, y, w, h]);
          },
          getImageData: (_x: number, _y: number, w: number, h: number) => ({
            width: w,
            height: h,
            data: new Uint8ClampedArray(w * h * 4),
          }),
        }),
      }),
    };

    const createSprite = new Function(
      'document',
      'OPERATOR_META',
      'CARTEL_5G_SPRITE_CANVAS_PX',
      'CARTEL_5G_OUTER_SIDE_PX',
      'CARTEL_5G_BORDER_WIDTH_PX',
      'CARTEL_5G_BORDER_COLOR',
      `${fnSource}\nreturn createCartel5gSquareSprite;`,
    )(
      mockDocument,
      OPERATOR_META,
      cartelCanvasPx,
      expectedOuterSidePx,
      cartelBorderWidth,
      '#5C2D0C',
    ) as () => { width: number; height: number };

    const imageData = createSprite();
    expect(imageData.width).toBe(cartelCanvasPx);
    expect(imageData.height).toBe(cartelCanvasPx);
    expect(ctxState.fillStyle).toBe(OPERATOR_META.movistar.color);
    expect(ctxState.strokeStyle).toBe('#5C2D0C');
    expect(ctxState.lineWidth).toBeCloseTo(4.8, 6);
    expect(ctxState.lineJoin).toBe('miter');
    expect(fillRectCalls).toHaveLength(1);
    expect(strokeRectCalls).toHaveLength(1);

    const [sx, sy, sw, sh] = strokeRectCalls[0];
    expect(sw).toBeCloseTo(sh, 6);
    expect(sx).toBeCloseTo(sy, 6);

    // El borde exterior total del cuadrado debe medir exactamente 0.5x el diámetro total de una antena normal
    const actualOuterSidePx = sw + ctxState.lineWidth;
    expect(actualOuterSidePx).toBeCloseTo(normalOuterDiameterPx * 0.5, 6);

    // Centrado simétrico con margen transparente positivo en los 4 lados y núcleo azul visible
    const outerMin = sx - ctxState.lineWidth / 2;
    const outerMax = sx + sw + ctxState.lineWidth / 2;
    expect(outerMin).toBeGreaterThan(2);
    expect(cartelCanvasPx - outerMax).toBeCloseTo(outerMin, 6);
    const innerBlueSidePx = sw - ctxState.lineWidth;
    expect(innerBlueSidePx).toBeGreaterThan(15);
  });

  it('ajusta el icon-offset de la capa de bandas de Carteles 5G para acercar la tarjeta al cuadrado (y mantiene el de antenas normales)', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const mapSource = readFileSync(
      new URL('../components/map/AntenasMap.tsx', import.meta.url),
      'utf-8',
    );

    const cartelBandLayerMatch = mapSource.match(
      /map\.addLayer\(\{\s*id:\s*LAYER_UNCLUSTERED_CARTEL_5G_BANDS,[\s\S]*?\}\);/,
    );
    expect(cartelBandLayerMatch).not.toBeNull();
    const cartelBandLayerBlock = cartelBandLayerMatch![0];
    expect(cartelBandLayerBlock).toContain("['==', ['get', 'isCartel5g'], true]");
    expect(cartelBandLayerBlock).toMatch(
      /5,\s*\['literal',\s*\[0,\s*4\]\],\s*11,\s*\['literal',\s*\[0,\s*6\.25\]\],\s*14,\s*\['literal',\s*\[0,\s*8\.125\]\],\s*17,\s*\['literal',\s*\[0,\s*10\.625\]\]/,
    );
    expect(cartelBandLayerBlock).toMatch(/6,\s*0\.624,\s*12,\s*0\.72,\s*15,\s*0\.8/);

    const bandLayerMatch = mapSource.match(
      /map\.addLayer\(\{\s*id:\s*LAYER_UNCLUSTERED_BANDS,[\s\S]*?\}\);/,
    );
    expect(bandLayerMatch).not.toBeNull();
    const bandLayerBlock = bandLayerMatch![0];
    expect(bandLayerBlock).toContain("['!=', ['get', 'isCartel5g'], true]");
    expect(bandLayerBlock).toMatch(
      /5,\s*\['literal',\s*\[0,\s*7\]\],\s*11,\s*\['literal',\s*\[0,\s*10\.5\]\],\s*14,\s*\['literal',\s*\[0,\s*13\.5\]\],\s*17,\s*\['literal',\s*\[0,\s*17\]\]/,
    );
    expect(bandLayerBlock).toMatch(/6,\s*0\.624,\s*12,\s*0\.72,\s*15,\s*0\.8/);

    const cartelLayerMatch = mapSource.match(
      /map\.addLayer\(\{\s*id:\s*LAYER_UNCLUSTERED_CARTEL_5G,[\s\S]*?\}\);/,
    );
    expect(cartelLayerMatch).not.toBeNull();
    expect(cartelLayerMatch![0]).toContain(
      'buildUnclusteredSmallCellIconSizeExpr(',
    );
  });
});
